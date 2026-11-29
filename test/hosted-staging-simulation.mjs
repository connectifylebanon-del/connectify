/* Read-only staging pricing simulation.

   Accepts only https://akgilfixljswqljmedmg.supabase.co.
   Refuses the production project yxkzjwcmmtiljakttyfh.
   Signs in as staging staff, then only GETs public and staff rows.
   The only POSTs are the password grant and is_staff.
   It never calls market_commit_price, market_decide, market-check, or any write.

   Scenario A replays the rows that are stored now.
   Scenario B clones those facts in memory and adds labeled hypothetical quotes.
   Nothing in scenario B is saved.

   Windows PowerShell, from the Connectify repo:

     git checkout cursor/market-pricing-7fc1
     $env:STAGING_SUPABASE_URL='https://akgilfixljswqljmedmg.supabase.co'
     $env:STAGING_ANON_KEY='the anon or publishable key'
     $env:STAGING_STAFF_EMAIL='the staging staff email'
     $env:STAGING_STAFF_PASSWORD='the staging staff password'
     node test/hosted-staging-simulation.mjs

   Do not set STAGING_SYNTHETIC_WRITE_CHECK. Do not paste the key or password into chat.
*/

import {pathToFileURL} from "node:url";
import {dryRun} from "../market/dry-run.mjs";
import {UPGRADED_FACT_COLUMNS, factsFromRow, missingFactColumn} from "../market/facts.mjs";
import {catalogFromUnits} from "./staging-collector-check.mjs";
import {
  BLUE, PHONE, PRODUCTION_REF, SILVER, STAGING_HOST, STAGING_ORIGIN,
  assertPhone, assertPublishableKey, assertReadyTarget, assertStaffEmail, redact, sameUnit
} from "./hosted-migration-readiness.mjs";

const ALLOWED = new Set([
  "GET /rest/v1/store_state",
  "GET /rest/v1/orders",
  "GET /rest/v1/market_settings",
  "GET /rest/v1/market_query_config",
  "GET /rest/v1/market_sku_facts",
  "GET /rest/v1/market_observations",
  "POST /auth/v1/token",
  "POST /rest/v1/rpc/is_staff"
]);

const FACT_SKU = "unit:u-stage-1";

function fail(message) {
  const error = new Error(message);
  error.code = "STAGING_SIMULATION";
  return error;
}

function stamp(value) {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) throw fail("simulation clock is not a timestamp");
  return new Date(parsed).toISOString();
}

function hoursBefore(iso, hours) {
  return new Date(Date.parse(iso) - hours * 60 * 60 * 1000).toISOString();
}

export function simulationConfig(env) {
  const source = env || {};
  if (source.STAGING_SYNTHETIC_WRITE_CHECK != null && source.STAGING_SYNTHETIC_WRITE_CHECK !== "") {
    throw fail("refusing to run while STAGING_SYNTHETIC_WRITE_CHECK is set");
  }
  const origin = assertReadyTarget(source.STAGING_SUPABASE_URL);
  const anon = assertPublishableKey(source.STAGING_ANON_KEY);
  const email = assertStaffEmail(source.STAGING_STAFF_EMAIL);
  const password = String(source.STAGING_STAFF_PASSWORD || "");
  if (!password) throw fail("missing STAGING_STAFF_PASSWORD");
  return {origin, anon, email, password};
}

function assertAllowed(method, url, body) {
  let parsed;
  try { parsed = new URL(url); } catch { throw fail("refusing a request that is not the hosted staging project"); }
  if (parsed.protocol !== "https:" || parsed.host !== STAGING_HOST || parsed.host.includes(PRODUCTION_REF)) {
    throw fail("refusing a request that is not the hosted staging project");
  }
  const verb = String(method || "GET").toUpperCase();
  const key = verb + " " + parsed.pathname;
  if (parsed.pathname.includes("market_commit_price") || parsed.pathname.includes("market_decide") || parsed.pathname.includes("market-check")) {
    throw fail("refusing " + key);
  }
  if (verb !== "GET" && verb !== "POST") throw fail("refusing " + key);
  if (!ALLOWED.has(key)) throw fail("refusing " + key);
  if (key === "POST /auth/v1/token" && parsed.searchParams.get("grant_type") !== "password") {
    throw fail("refusing an authentication request that is not the password grant");
  }
  if (key === "POST /rest/v1/rpc/is_staff" && body != null && Object.keys(body).length !== 0) {
    throw fail("refusing an is_staff call with arguments");
  }
}

function credentialFor(ctx, audience) {
  if (audience === "session" || audience === "staff") {
    if (!ctx.token) throw fail("refusing a staff request before sign-in");
    if (audience === "staff" && ctx.staffVerified !== true) throw fail("refusing a staff read before is_staff is true");
    return ctx.token;
  }
  return ctx.cfg.anon;
}

async function request(ctx, method, path, body, audience) {
  const url = ctx.cfg.origin + path;
  assertAllowed(method, url, body);
  ctx.calls.push(String(method || "GET").toUpperCase() + " " + new URL(url).pathname);
  const response = await ctx.fetchImpl(url, {
    method,
    headers: {
      apikey: ctx.cfg.anon,
      authorization: "Bearer " + credentialFor(ctx, audience),
      accept: "application/json",
      "content-type": "application/json"
    },
    body: body == null ? undefined : JSON.stringify(body)
  });
  const text = await response.text();
  let parsed = null;
  if (text) {
    try { parsed = JSON.parse(text); } catch { parsed = text; }
  }
  return {status: response.status, body: parsed};
}

function query(table, params) {
  return "/rest/v1/" + table + "?" + new URLSearchParams(params).toString();
}

function unit(data, id) {
  return (Array.isArray(data) ? data : []).find(item => item && item.id === id) || null;
}

function assertOriginalUnits(data) {
  if (!Array.isArray(data) || data.length !== 2 || !sameUnit(unit(data, "u-stage-1"), SILVER) || !sameUnit(unit(data, "u-stage-2"), BLUE)) {
    throw fail("synthetic inventory is not the expected fixture");
  }
}

function assertOrders(rows) {
  if (!Array.isArray(rows) || rows.length !== 2) throw fail("synthetic orders are not the expected fixture");
  const confirmed = rows.find(row => row && row.code === "C-STAGE-CONF");
  const fresh = rows.find(row => row && row.code === "C-STAGE-NEW");
  if (!confirmed || confirmed.status !== "confirmed" || confirmed.stock_applied !== true) throw fail("synthetic orders are not the expected fixture");
  if (!fresh || fresh.status !== "new" || fresh.stock_applied !== false) throw fail("synthetic orders are not the expected fixture");
}

function assertFlags(settings, config) {
  const setting = Array.isArray(settings) ? settings[0] : null;
  const queryRow = Array.isArray(config) ? config[0] : null;
  if (!setting || settings.length !== 1 || setting.automation_enabled !== false || setting.writes_enabled !== false) {
    throw fail("automatic pricing or writes are enabled");
  }
  if (!queryRow || config.length !== 1 || queryRow.enabled !== false) throw fail("the scheduler is enabled");
}

function rowsOf(result, label) {
  if (!result || result.status !== 200 || !Array.isArray(result.body)) throw fail(label + " read failed (" + (result && result.status) + ")");
  return result.body;
}

function oneRow(result, label) {
  const rows = rowsOf(result, label);
  if (rows.length !== 1 || !rows[0]) throw fail(label + " read failed");
  return rows[0];
}

// Same fields as observationFromRow in market/admin.js. That function is not exported.
export function observationFromStoredRow(row) {
  return {
    store: row.store,
    name: row.name,
    price: row.price == null ? null : Number(row.price),
    currency: row.currency,
    url: row.url,
    available: row.available === true,
    checkedAt: row.checked_at,
    specs: row.specs || {},
    status: row.status,
    error: row.error || ""
  };
}

function settingsFromRow(row) {
  return {
    automationEnabled: false,
    writesEnabled: false,
    minMarginPct: row.min_margin_pct == null ? null : Number(row.min_margin_pct),
    lbpPerUsd: row.lbp_per_usd == null ? null : Number(row.lbp_per_usd),
    lbpRateVerified: row.lbp_rate_verified === true
  };
}

function catalogFromStaging(units, priv) {
  const costs = priv && priv.u && typeof priv.u === "object" ? priv.u : {};
  return catalogFromUnits(units).map(item => {
    const id = String(item.sku || "").replace(/^unit:/, "");
    const cost = costs[id] && Number(costs[id].cost);
    return Object.assign({}, item, {cost: cost > 0 ? cost : null});
  });
}

function factsBySku(rows) {
  const facts = {};
  for (const row of rows || []) {
    if (!row || !row.sku) continue;
    facts[row.sku] = factsFromRow(row);
  }
  return facts;
}

function publicFacts(rows) {
  return (rows || []).map(row => ({
    sku: row.sku,
    verified: row.verified === true,
    warrantyProvider: row.warranty_provider == null ? null : row.warranty_provider,
    activation: row.activation == null ? null : row.activation
  }));
}

function assertSilverFactsNull(rows) {
  const row = (rows || []).find(item => item && item.sku === FACT_SKU);
  if (!row) throw fail("unit:u-stage-1 has no market_sku_facts row");
  if (row.warranty_provider != null || row.activation != null) {
    throw fail("unit:u-stage-1 warranty_provider or activation is no longer null");
  }
}

function storedQuoteSummary(rows) {
  return (rows || []).map(row => ({
    source: "stored-staging-observation",
    store: row.store || "",
    price: row.price == null ? null : Number(row.price),
    currency: row.currency || "",
    checkedAt: row.checked_at || "",
    status: row.status || ""
  }));
}

function proposalSummary(report) {
  return {
    ok: report.ok === true,
    eligibleForReview: report.eligibleForReview,
    blocked: report.blocked,
    reasonCounts: report.reasonCounts,
    proposals: (report.proposals || []).map(row => ({
      sku: row.sku,
      category: row.category,
      eligibility: row.eligibility,
      eligible: row.eligible === true,
      reason: row.reason || "",
      current: row.current,
      observed: row.observed,
      target: row.target,
      difference: row.difference,
      store: row.store || "",
      url: row.url || "",
      excluded: row.excluded || []
    }))
  };
}

function hypotheticalQuote(now, extra) {
  return {
    store: extra.store,
    name: "Hypothetical fixture, not a stored market listing",
    price: extra.price,
    currency: "USD",
    url: extra.url,
    available: true,
    checkedAt: extra.checkedAt,
    status: "ok",
    error: "",
    specs: {
      brand: "apple",
      model: "17promax",
      storage: 256,
      ram: null,
      condition: "new",
      sim: "psim",
      color: extra.color,
      warrantyYears: 1,
      warrantyProvider: extra.warrantyProvider || "apple",
      region: "us",
      activation: extra.activation || "inactive"
    }
  };
}

function verifiedPatch(current, patch) {
  return Object.assign({}, current || {}, patch, {verified: true});
}

export function hypotheticalSimulations(input) {
  const source = input || {};
  const now = stamp(source.now);
  const catalog = source.catalog || [];
  const settings = source.settings || {};
  const storedFacts = source.facts || {};
  const fresh = hoursBefore(now, 1);
  const stale = hoursBefore(now, 96);
  const agreed = Object.assign({}, storedFacts, {
    "unit:u-stage-1": verifiedPatch(storedFacts["unit:u-stage-1"], {
      warrantyYears: 1, warrantyProvider: "apple", region: "us", sim: "psim", condition: "new", activation: "inactive"
    })
  });
  const seller = Object.assign({}, agreed, {
    "unit:u-stage-1": verifiedPatch(agreed["unit:u-stage-1"], {warrantyProvider: "seller"})
  });
  const active = Object.assign({}, agreed, {
    "unit:u-stage-1": verifiedPatch(agreed["unit:u-stage-1"], {activation: "active"})
  });
  const freshSilver = hypotheticalQuote(now, {
    store: "Hypothetical Fresh", price: 905, color: "silver", checkedAt: fresh,
    url: "https://hypothetical.example/silver-match"
  });
  const staleSilver = hypotheticalQuote(now, {
    store: "Hypothetical Stale", price: 890, color: "silver", checkedAt: stale,
    url: "https://hypothetical.example/silver-stale"
  });
  const sellerSilver = hypotheticalQuote(now, {
    store: "Hypothetical Seller", price: 880, color: "silver", checkedAt: fresh,
    warrantyProvider: "seller", url: "https://hypothetical.example/silver-seller"
  });
  const activeSilver = hypotheticalQuote(now, {
    store: "Hypothetical Active", price: 870, color: "silver", checkedAt: fresh,
    activation: "active", url: "https://hypothetical.example/silver-active"
  });
  const freshBlue = hypotheticalQuote(now, {
    store: "Hypothetical Blue", price: 915, color: "deep blue", checkedAt: fresh,
    url: "https://hypothetical.example/blue-match"
  });
  function run(name, facts, observations) {
    const report = dryRun({
      snapshotAt: now,
      executedAt: now,
      settings,
      catalog,
      observations,
      facts
    });
    return Object.assign({
      name,
      source: "hypothetical-fixture",
      stored: false,
      notice: "In-memory fixture. Not a stored market price and not written to Supabase."
    }, proposalSummary(report));
  }
  return [
    run("matching provider and activation, with a stale quote and cheaper mismatches", agreed, [staleSilver, sellerSilver, activeSilver, freshSilver, freshBlue]),
    run("verified warranty provider differs", seller, [freshSilver, freshBlue]),
    run("verified activation differs", active, [freshSilver, freshBlue]),
    run("stored facts stay unverified", storedFacts, [freshSilver, freshBlue]),
    run("only a stale exact quote", agreed, [staleSilver])
  ];
}

function simulateStored(snapshot, now) {
  const report = dryRun({
    snapshotAt: now,
    executedAt: now,
    settings: snapshot.settings,
    catalog: snapshot.catalog,
    observations: snapshot.observations,
    facts: snapshot.facts
  });
  return Object.assign({
    source: "stored-staging",
    notice: "Uses the rows read from staging. Missing verified facts were not filled in.",
    observationCount: snapshot.observations.length,
    observationsTruncated: snapshot.observationsTruncated === true,
    storedObservations: storedQuoteSummary(snapshot.storedObservationRows),
    facts: publicFacts(snapshot.factRows)
  }, proposalSummary(report));
}

function publicPrice(data, id) {
  const found = unit(data, id);
  return found ? {id: found.id, color: found.c, price: found.p, qty: found.qty} : null;
}

function integrity(before, after) {
  const mismatches = [];
  if (JSON.stringify(before.units) !== JSON.stringify(after.units)) mismatches.push("units");
  if (JSON.stringify(before.phone) !== JSON.stringify(after.phone)) mismatches.push("phone");
  if (JSON.stringify(before.orders) !== JSON.stringify(after.orders)) mismatches.push("orders");
  if (JSON.stringify(before.factRows) !== JSON.stringify(after.factRows)) mismatches.push("market_sku_facts");
  if (JSON.stringify(before.settingsRow) !== JSON.stringify(after.settingsRow)) mismatches.push("market_settings");
  if (JSON.stringify(before.configRow) !== JSON.stringify(after.configRow)) mismatches.push("market_query_config");
  try { assertOriginalUnits(before.units); assertOriginalUnits(after.units); } catch { mismatches.push("expected unit prices"); }
  try { assertPhone(before.phone); assertPhone(after.phone); } catch { mismatches.push("expected phone fixture"); }
  try { assertOrders(before.orders); assertOrders(after.orders); } catch { mismatches.push("expected orders"); }
  try { assertFlags([before.settingsRow], [before.configRow]); assertFlags([after.settingsRow], [after.configRow]); } catch { mismatches.push("expected disabled flags"); }
  try { assertSilverFactsNull(before.factRows); assertSilverFactsNull(after.factRows); } catch { mismatches.push("expected null warranty_provider and activation"); }
  const silverFacts = (after.factRows || []).find(row => row && row.sku === FACT_SKU) || null;
  return {
    ok: mismatches.length === 0,
    mismatches: [...new Set(mismatches)],
    silver: publicPrice(after.units, "u-stage-1"),
    blue: publicPrice(after.units, "u-stage-2"),
    warrantyProvider: silverFacts ? silverFacts.warranty_provider : null,
    activation: silverFacts ? silverFacts.activation : null,
    automationEnabled: after.settingsRow.automation_enabled === true,
    writesEnabled: after.settingsRow.writes_enabled === true,
    schedulerEnabled: after.configRow.enabled === true
  };
}

async function anonymousPreflight(ctx) {
  const units = oneRow(await request(ctx, "GET", query("store_state", {key: "eq.units", select: "key,data"}), null, "anon"), "units");
  assertOriginalUnits(units.data);
  const phone = oneRow(await request(ctx, "GET", query("store_state", {key: "eq.ph", select: "key,data"}), null, "anon"), "phone");
  assertPhone(phone.data);
  const priv = await request(ctx, "GET", query("store_state", {key: "eq.priv", select: "key"}), null, "anon");
  if (!(priv.status === 401 || priv.status === 403 || (priv.status === 200 && Array.isArray(priv.body) && priv.body.length === 0))) {
    throw fail("anonymous client can see private costs");
  }
  const staff = await request(ctx, "POST", "/rest/v1/rpc/is_staff", {}, "anon");
  if (staff.body === true) throw fail("anonymous client is staff");
  if (staff.status < 400 && staff.body !== false) throw fail("anonymous staff check was not rejected");
}

async function signIn(ctx) {
  const signInResult = await request(ctx, "POST", "/auth/v1/token?grant_type=password", {
    email: ctx.cfg.email,
    password: ctx.cfg.password
  }, "anon");
  if (signInResult.status !== 200 || !signInResult.body || !signInResult.body.access_token) {
    throw fail("staff sign-in was rejected (" + signInResult.status + ")");
  }
  ctx.token = signInResult.body.access_token;
  ctx.staffVerified = false;
  const staff = await request(ctx, "POST", "/rest/v1/rpc/is_staff", {}, "session");
  if (staff.body !== true) {
    ctx.token = "";
    throw fail("staff authorization was rejected");
  }
  ctx.staffVerified = true;
}

async function readSnapshot(ctx) {
  const settings = oneRow(await request(ctx, "GET", query("market_settings", {
    id: "eq.1",
    select: "automation_enabled,writes_enabled,min_margin_pct,lbp_per_usd,lbp_rate_verified"
  }), null, "staff"), "settings");
  const config = oneRow(await request(ctx, "GET", query("market_query_config", {id: "eq.1", select: "enabled"}), null, "staff"), "scheduler");
  assertFlags([settings], [config]);
  const units = oneRow(await request(ctx, "GET", query("store_state", {key: "eq.units", select: "key,data"}), null, "staff"), "units");
  assertOriginalUnits(units.data);
  const phone = oneRow(await request(ctx, "GET", query("store_state", {key: "eq.ph", select: "key,data"}), null, "staff"), "phone");
  assertPhone(phone.data);
  const orders = rowsOf(await request(ctx, "GET", query("orders", {select: "code,status,stock_applied", order: "code.asc"}), null, "staff"), "orders");
  assertOrders(orders);
  const factsResult = await request(ctx, "GET", query("market_sku_facts", {select: UPGRADED_FACT_COLUMNS, order: "sku.asc"}), null, "staff");
  if (missingFactColumn(factsResult.body)) throw fail("migration 12 columns are not visible");
  const factRows = rowsOf(factsResult, "facts");
  assertSilverFactsNull(factRows);
  const observationResult = await request(ctx, "GET", query("market_observations", {
    select: "store,name,price,currency,url,available,checked_at,specs,status,error",
    order: "checked_at.desc",
    limit: "1000"
  }), null, "staff");
  const storedObservationRows = rowsOf(observationResult, "observations");
  const priv = await request(ctx, "GET", query("store_state", {key: "eq.priv", select: "data"}), null, "staff");
  const privRow = priv.status === 200 && Array.isArray(priv.body) ? priv.body[0] : null;
  return {
    units: units.data,
    phone: phone.data,
    orders,
    factRows,
    facts: factsBySku(factRows),
    storedObservationRows,
    observations: storedObservationRows.map(observationFromStoredRow),
    observationsTruncated: storedObservationRows.length >= 1000,
    settingsRow: settings,
    configRow: config,
    settings: settingsFromRow(settings),
    catalog: catalogFromStaging(units.data, privRow && privRow.data),
    purchaseCostRead: !!(privRow && privRow.data)
  };
}

async function reread(ctx) {
  const units = oneRow(await request(ctx, "GET", query("store_state", {key: "eq.units", select: "key,data"}), null, "staff"), "units");
  const phone = oneRow(await request(ctx, "GET", query("store_state", {key: "eq.ph", select: "key,data"}), null, "staff"), "phone");
  const orders = rowsOf(await request(ctx, "GET", query("orders", {select: "code,status,stock_applied", order: "code.asc"}), null, "staff"), "orders");
  const factsResult = await request(ctx, "GET", query("market_sku_facts", {select: UPGRADED_FACT_COLUMNS, order: "sku.asc"}), null, "staff");
  if (missingFactColumn(factsResult.body)) throw fail("migration 12 columns are not visible");
  const factRows = rowsOf(factsResult, "facts");
  const settings = oneRow(await request(ctx, "GET", query("market_settings", {
    id: "eq.1",
    select: "automation_enabled,writes_enabled,min_margin_pct,lbp_per_usd,lbp_rate_verified"
  }), null, "staff"), "settings");
  const config = oneRow(await request(ctx, "GET", query("market_query_config", {id: "eq.1", select: "enabled"}), null, "staff"), "scheduler");
  return {units: units.data, phone: phone.data, orders, factRows, settingsRow: settings, configRow: config};
}

export async function runStagingSimulation(env, options = {}) {
  const cfg = simulationConfig(env || {});
  const now = stamp(options.now || new Date().toISOString());
  const ctx = {cfg, fetchImpl: options.fetchImpl || globalThis.fetch, token: "", staffVerified: false, calls: []};
  await anonymousPreflight(ctx);
  await signIn(ctx);
  const before = await readSnapshot(ctx);
  const scenarioA = simulateStored(before, now);
  const scenarioB = hypotheticalSimulations({
    now,
    catalog: before.catalog,
    settings: before.settings,
    facts: before.facts
  });
  const afterCalls = ctx.calls.length;
  const after = await reread(ctx);
  if (ctx.calls.length === afterCalls) throw fail("integrity reread did not run");
  const check = integrity(before, after);
  return {
    ok: check.ok && scenarioA.ok === true && scenarioB.every(item => item.ok === true),
    mode: "read-only-staging-simulation",
    host: STAGING_HOST,
    databaseWrites: 0,
    priceChanges: 0,
    schedulerTested: false,
    productionTested: false,
    httpRequests: ctx.calls.length,
    requestPaths: [...new Set(ctx.calls)],
    purchaseCostRead: before.purchaseCostRead === true,
    scenarioA,
    scenarioB,
    integrity: check
  };
}

export function formatStagingSimulation(report) {
  const lines = [];
  lines.push("Connectify read-only staging pricing simulation");
  lines.push("Host: " + (report && report.host || ""));
  lines.push("Database writes: " + (report && report.databaseWrites));
  lines.push("Price changes: " + (report && report.priceChanges));
  lines.push("Scheduler tested: no. Production pipeline tested: no.");
  const stored = report && report.scenarioA;
  lines.push("");
  lines.push("Scenario A — stored staging rows");
  if (stored) {
    lines.push(stored.notice || "");
    lines.push("Stored observations: " + stored.observationCount);
    for (const row of stored.proposals || []) {
      const target = row.target == null ? "no target" : "target " + row.target;
      lines.push(row.sku + " — " + row.eligibility + " — " + target + (row.reason ? " — " + row.reason : ""));
    }
  }
  lines.push("");
  lines.push("Scenario B — hypothetical fixtures, not stored market prices");
  for (const item of report && report.scenarioB || []) {
    lines.push(item.name + " — " + item.notice);
    for (const row of item.proposals || []) {
      const target = row.target == null ? "no target" : "target " + row.target;
      const observed = row.observed == null ? "" : " observed " + row.observed;
      lines.push(row.sku + " — " + row.eligibility + " — " + target + observed + (row.store ? " — " + row.store : ""));
    }
  }
  const check = report && report.integrity;
  lines.push("");
  lines.push(check && check.ok ? "Staging integrity: unchanged" : "Staging integrity: mismatch");
  if (check) {
    lines.push("Silver: $" + (check.silver && check.silver.price) + " quantity " + (check.silver && check.silver.qty));
    lines.push("Deep Blue: $" + (check.blue && check.blue.price) + " quantity " + (check.blue && check.blue.qty));
    lines.push("warranty_provider: " + check.warrantyProvider + ". activation: " + check.activation + ".");
    lines.push("Automation: " + check.automationEnabled + ". Writes: " + check.writesEnabled + ". Scheduler: " + check.schedulerEnabled + ".");
    if (check.mismatches && check.mismatches.length) lines.push("Mismatches: " + check.mismatches.join(", "));
  }
  lines.push("No repair was attempted.");
  return lines.join("\n");
}

async function main() {
  const secrets = [process.env.STAGING_ANON_KEY, process.env.STAGING_STAFF_PASSWORD].filter(Boolean);
  try {
    const report = await runStagingSimulation(process.env);
    const text = formatStagingSimulation(report);
    console.log(redact(text, secrets));
    if (!report.ok) process.exitCode = 1;
  } catch (error) {
    const text = error && error.message ? error.message : String(error);
    console.error(redact(text, secrets));
    process.exitCode = 1;
  }
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) main();
