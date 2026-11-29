// Competitor observation collector ("scan only") for the two Connectify projects: staging and
// the live store (owner decision, Nov 2026). It refuses every other project before any fetch or write.
// It saves competitor observations only. It never changes selling prices, stock, or orders.
// A scheduled run needs the server secret AND the database switch in scan-only mode
// (supabase/staging/13-scan-only-scheduler.sql). A staff run needs a staff session.
// Outbound reads go through the same hardened gate as the manual check: exact host/path/query
// allowlist, no redirects followed, no credentials, every attempt counted against a hard budget.
import {createClient, type SupabaseClient} from "npm:@supabase/supabase-js@2.118.0";
import {assertScanTarget, commercialDrift, schedulerDecision} from "../_shared/market-engine.mjs";
import {
  cleanScanQueries, observationRows, runScan, selectQueryBatch, SCAN_DEFAULT_REQUESTS, SCAN_MAX_QUERIES_PER_RUN, SCAN_MAX_REQUESTS
} from "../_shared/market-scan.mjs";

// No generated database types in this repo: the client is untyped on purpose.
// deno-lint-ignore no-explicit-any
type Client = SupabaseClient<any, "public", "public", any, any>;

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readCommercial(supabase: Client) {
  const units = await supabase.from("store_state").select("data").eq("key", "units").maybeSingle();
  const orders = await supabase.from("orders").select("id,code,status,stock_applied,items").order("id");
  if (units.error) throw new Error(units.error.message);
  if (orders.error) throw new Error(orders.error.message);
  return {
    units: units.data && Array.isArray(units.data.data) ? units.data.data : [],
    orders: Array.isArray(orders.data) ? orders.data : []
  };
}

function finish(supabase: Client, runId: string | number, fields: Record<string, unknown>) {
  return supabase.from("market_runs").update(Object.assign({finished_at: new Date().toISOString()}, fields)).eq("id", runId);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", {status: 405});
  // Deployed with --no-verify-jwt: the gateway does not check callers, this function does. Every
  // request needs either the scheduler secret (cron) or a signed-in staff user's token.
  const target = assertScanTarget(Deno.env.get("SUPABASE_URL") || "");
  if (!target.ok) return new Response(target.reason, {status: target.status});
  const schedulerHeader = req.headers.get("x-connectify-market-scheduler");
  const supabase = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "", {auth: {persistSession: false}});
  let batch: Array<{text: string, brand: string | null, kind: string}> = [];
  let maxRequests = SCAN_DEFAULT_REQUESTS;
  let scheduler = false;
  let nextOffset: number | null = null;
  if (schedulerHeader !== null) {
    const secret = Deno.env.get("MARKET_SCHEDULER_SECRET") || "";
    const headerGate = schedulerDecision({MARKET_SCHEDULER_SECRET: secret}, schedulerHeader, {enabled: true});
    if (!headerGate.ok) return new Response(headerGate.reason, {status: headerGate.status});
    const {data: config, error: configError} = await supabase.from("market_query_config").select("enabled,mode,queries,batch_size,max_requests,next_offset").eq("id", 1).maybeSingle();
    if (configError || !config) return new Response("scheduler disabled", {status: 403});
    const gate = schedulerDecision({MARKET_SCHEDULER_SECRET: secret}, schedulerHeader, config);
    if (!gate.ok) return new Response(gate.reason, {status: gate.status});
    if (config.mode !== "scan_only") return new Response("scheduler disabled", {status: 403});
    const {data: settings} = await supabase.from("market_settings").select("automation_enabled,writes_enabled").eq("id", 1).maybeSingle();
    if (!settings || settings.automation_enabled !== false || settings.writes_enabled !== false) return new Response("scheduler disabled", {status: 403});
    scheduler = true;
    const picked = selectQueryBatch(cleanScanQueries(config.queries), Number(config.batch_size) || 4, Number(config.next_offset) || 0);
    batch = picked.batch;
    nextOffset = picked.nextOffset;
    maxRequests = Math.min(SCAN_MAX_REQUESTS, Math.max(1, Number(config.max_requests) || SCAN_DEFAULT_REQUESTS));
    if (!batch.length) return Response.json({observations: 0, errors: [{error: "the scan list is empty"}], pricesChanged: 0, stockChanged: 0, ordersChanged: 0}, {status: 400});
  }
  if (!scheduler) {
    const auth = req.headers.get("authorization") || "";
    if (!auth.toLowerCase().startsWith("bearer ")) return new Response("Sign in required", {status: 401});
    const userClient = createClient(Deno.env.get("SUPABASE_URL") || "", Deno.env.get("SUPABASE_ANON_KEY") || "", {global: {headers: {authorization: auth}}});
    const {data: staff, error: staffError} = await userClient.rpc("is_staff");
    if (staffError || staff !== true) return new Response("Staff only", {status: 403});
    let payload: {queries?: unknown} = {};
    try { payload = await req.json(); } catch { payload = {}; }
    batch = cleanScanQueries(payload.queries, SCAN_MAX_QUERIES_PER_RUN);
    if (!batch.length) return Response.json({observations: 0, errors: [{error: "no queries"}], pricesChanged: 0, stockChanged: 0, ordersChanged: 0}, {status: 400});
  }
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  await supabase.from("market_runs").update({status: "failed", finished_at: new Date().toISOString(), error: "timed out"}).eq("status", "running").lt("started_at", staleBefore);
  const {data: running} = await supabase.from("market_runs").select("id").eq("status", "running").limit(1);
  if (running && running.length) return new Response("A check is already running", {status: 409});
  const {data: run, error: runError} = await supabase.from("market_runs").insert({status: "running"}).select("id").single();
  if (runError) return new Response(runError.message, {status: 409});
  // Best effort: these columns exist once migration 13 is installed.
  await supabase.from("market_runs").update({source: scheduler ? "scheduler" : "staff", queries: batch.map(query => query.text)}).eq("id", run.id);
  let before;
  try {
    before = await readCommercial(supabase);
  } catch (error) {
    await finish(supabase, run.id, {status: "failed", error: errorText(error)});
    return new Response(errorText(error), {status: 502});
  }
  try {
    const result = await runScan({queries: batch, fetchImpl: fetch, maxRequests});
    const rows = observationRows(run.id, result.observations);
    if (rows.length) {
      const {error} = await supabase.from("market_observations").insert(rows);
      if (error) throw new Error(error.message);
    }
    const after = await readCommercial(supabase);
    const drift = commercialDrift(before.units, before.orders, after.units, after.orders);
    const summary = {runId: run.id, source: scheduler ? "scheduler" : "staff", observations: rows.length, requests: result.requests, requestCap: result.requestCap, errors: result.errors, skipped: result.skipped, checked: result.checked, stores: result.stores};
    // On staging nothing else writes, so any change means something is wrong: fail the run.
    // On the live store, customers order and staff edit at any time. This function never writes
    // store_state or orders (enforced by tests), so a change there is reported, not a failure.
    if (!target.production && (drift.pricesChanged || drift.stockChanged || drift.ordersChanged)) {
      await finish(supabase, run.id, {status: "failed", error: "selling prices, stock, or orders changed during collection"});
      return Response.json(Object.assign(summary, drift), {status: 500});
    }
    if (scheduler && nextOffset != null) {
      await supabase.from("market_query_config").update({next_offset: nextOffset, updated_at: new Date().toISOString()}).eq("id", 1);
    }
    await finish(supabase, run.id, {status: "ok", error: result.errors.length ? JSON.stringify(result.errors).slice(0, 2000) : null});
    await supabase.from("market_runs").update({requests: result.requests}).eq("id", run.id);
    return Response.json(Object.assign(summary, drift));
  } catch (error) {
    await finish(supabase, run.id, {status: "failed", error: errorText(error)});
    return new Response(errorText(error), {status: 502});
  }
});
