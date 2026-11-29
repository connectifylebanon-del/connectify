/* Staging check for the read-only market-quotes Edge Function (Task 4H, tightened in Task 4I).

   Staging only: the URL must be exactly https://akgilfixljswqljmedmg.supabase.co. It refuses the
   production project, refuses a service-role or secret key, and never prints a key or token.
   It reads prices, stock, orders, and market tables before and after, and fails if anything changed.
   It never writes to the database and never deploys anything.

   Environment (staging values only):
     STAGING_SUPABASE_URL                 https://akgilfixljswqljmedmg.supabase.co
     STAGING_SUPABASE_PUBLISHABLE_KEY     the staging anon or publishable key
     STAGING_STAFF_EMAIL / STAGING_STAFF_PASSWORD
     STAGING_VIEWER_EMAIL / STAGING_VIEWER_PASSWORD   optional, for the non-staff check

   Usage:
     node test/staging-quotes-check.mjs --preflight   project awake, sign-in, is_staff, safety flags, function presence
     node test/staging-quotes-check.mjs --run         the full read-only function test (after the approved deploy) */

import path from "node:path";
import {pathToFileURL} from "node:url";
import {candidateSchemaProblem, PRICE_ADVICE_KEYS} from "../market/manual-quotes.mjs";

export const STAGING_HOST = "akgilfixljswqljmedmg.supabase.co";
export const PRODUCTION_REF = "yxkzjwcmmtiljakttyfh";
export const STOREFRONT_ORIGIN = "https://connectifystore.vercel.app";

const MODEL_NAMES = {"17promax": "iPhone 17 Pro Max", "17pro": "iPhone 17 Pro", "18promax": "iPhone 18 Pro Max", "18pro": "iPhone 18 Pro", "air": "iPhone Air", "17": "iPhone 17"};
/* Request-only Samsung row: it is sent to the function and never written anywhere. */
export const SYNTHETIC_SAMSUNG = {
  sku: "synthetic:s26ultra-256-black", kind: "phone", title: "Galaxy S26 Ultra", detail: "256GB, Black, new (request-only test row)",
  price: null, cost: null, available: true,
  specs: {brand: "samsung", model: "s26ultra", storage: 256, ram: null, condition: "new", sim: null, color: "black", warrantyYears: null, warrantyProvider: null, region: null, activation: null}
};

export function assertStagingConfig(env) {
  const source = env || {};
  for (const [name, value] of Object.entries(source)) {
    if (/^STAGING_|^SUPABASE_/.test(name) && String(value || "").includes(PRODUCTION_REF)) throw new Error("refusing: " + name + " points at the production project");
  }
  let url;
  try { url = new URL(String(source.STAGING_SUPABASE_URL || "")); } catch { throw new Error("STAGING_SUPABASE_URL is missing or not a URL"); }
  if (url.protocol !== "https:" || url.host !== STAGING_HOST || url.pathname !== "/" || url.search || url.username || url.password) {
    throw new Error("refusing: STAGING_SUPABASE_URL must be exactly https://" + STAGING_HOST);
  }
  const key = String(source.STAGING_SUPABASE_PUBLISHABLE_KEY || "");
  if (!key) throw new Error("missing STAGING_SUPABASE_PUBLISHABLE_KEY");
  if (/^sb_secret_/i.test(key) || /service_role/i.test(jwtRole(key))) throw new Error("refusing: that key is a secret or service-role key; use the publishable or anon key");
  if (source.SUPABASE_SERVICE_ROLE_KEY || source.STAGING_SERVICE_ROLE_KEY) throw new Error("refusing: unset the service-role key before running this check");
  for (const name of ["STAGING_STAFF_EMAIL", "STAGING_STAFF_PASSWORD"]) if (!source[name]) throw new Error("missing " + name);
  if (!/staging/i.test(source.STAGING_STAFF_EMAIL)) throw new Error("refusing: the staff email must be the staging staff login");
  return {base: "https://" + STAGING_HOST, key};
}

function jwtRole(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return String(JSON.parse(Buffer.from(part, "base64").toString("utf8")).role || "");
  } catch {
    return "";
  }
}

/* Reads only the token header (algorithm). The token itself is never printed or stored. */
export function jwtAlgorithm(token) {
  try {
    const header = JSON.parse(Buffer.from(String(token).split(".")[0], "base64url").toString("utf8"));
    return typeof header.alg === "string" ? header.alg.slice(0, 10) : "unknown";
  } catch {
    return "unknown";
  }
}

async function call(fetchImpl, url, options) {
  const response = await fetchImpl(url, options);
  const text = await response.text();
  let body = null;
  if (text) { try { body = JSON.parse(text); } catch { body = text.slice(0, 200); } }
  return {status: response.status, body, headers: response.headers};
}

function headers(key, token, extra) {
  return Object.assign({apikey: key, authorization: "Bearer " + (token || key), "content-type": "application/json"}, extra || {});
}

async function signIn(ctx, email, password) {
  const result = await call(ctx.fetch, ctx.base + "/auth/v1/token?grant_type=password", {
    method: "POST", headers: {apikey: ctx.key, "content-type": "application/json"}, body: JSON.stringify({email, password})
  });
  if (result.status !== 200 || !result.body || !result.body.access_token) throw new Error("sign-in failed (" + result.status + ")");
  return result.body.access_token;
}

async function rest(ctx, token, path, extra) {
  return call(ctx.fetch, ctx.base + path, {method: "GET", headers: headers(ctx.key, token, extra)});
}

async function rpc(ctx, token, name) {
  return call(ctx.fetch, ctx.base + "/rest/v1/rpc/" + name, {method: "POST", headers: headers(ctx.key, token), body: "{}"});
}

/* A safety flag counts as OFF only when the read succeeded, returned exactly the one
   configuration row (id 1), and every named flag is the boolean false. An error, an empty or
   partial answer, a missing row, or a null flag is "unconfirmed", never "off". */
export function confirmedOff(result, flags) {
  if (!result || result.status !== 200) return {off: false, state: "unreadable (HTTP " + (result ? result.status : "none") + ")"};
  const rows = result.body;
  if (!Array.isArray(rows)) return {off: false, state: "unreadable answer"};
  if (rows.length !== 1) return {off: false, state: rows.length ? "unexpected rows (" + rows.length + ")" : "configuration row missing"};
  const row = rows[0];
  if (!row || typeof row !== "object" || row.id !== 1) return {off: false, state: "configuration row missing"};
  for (const flag of flags) {
    if (row[flag] === true) return {off: false, state: flag + " is on"};
    if (row[flag] !== false) return {off: false, state: flag + " not confirmed"};
  }
  return {off: true, state: "off"};
}

/* Exact row count from a PostgREST answer to ?select=*&limit=1 with Prefer: count=exact and
   Range: 0-0. Trusted only when the read succeeded (200 or 206), the Content-Range header is
   exactly "*\/0" (empty table) or "0-0/N" with N >= 1, and the body agrees (no row for 0, one
   row otherwise). A missing, malformed, non-numeric, uncounted ("/*"), or inconsistent answer
   is unreadable, never a zero. */
export function parseExactCount(result) {
  const status = result ? result.status : null;
  if (status !== 200 && status !== 206) return {ok: false, reason: "HTTP " + status};
  const header = result.headers && typeof result.headers.get === "function" ? result.headers.get("content-range") : null;
  if (typeof header !== "string" || !header.trim()) return {ok: false, reason: "no Content-Range"};
  const match = /^(?:\*|(\d{1,15})-(\d{1,15}))\/(\d{1,15})$/.exec(header.trim());
  if (!match) return {ok: false, reason: "malformed Content-Range"};
  const total = Number(match[3]);
  if (!Number.isSafeInteger(total)) return {ok: false, reason: "count out of range"};
  if (!Array.isArray(result.body)) return {ok: false, reason: "body is not a row list"};
  if (match[1] === undefined) {
    if (total !== 0 || result.body.length !== 0) return {ok: false, reason: "inconsistent empty count"};
    return {ok: true, rows: 0};
  }
  if (Number(match[1]) !== 0 || Number(match[2]) !== 0 || total < 1 || result.body.length !== 1) return {ok: false, reason: "inconsistent count"};
  return {ok: true, rows: total};
}

async function count(ctx, token, table) {
  const result = await rest(ctx, token, "/rest/v1/" + table + "?select=*&limit=1", {Prefer: "count=exact", Range: "0-0"});
  const parsed = parseExactCount(result);
  if (!parsed.ok) return {table, available: false, status: result.status, reason: parsed.reason};
  return {table, available: true, rows: parsed.rows};
}

/* Everything the check must leave untouched. */
export async function snapshot(ctx, token) {
  const state = await rest(ctx, token, "/rest/v1/store_state?select=key,data&order=key");
  const orders = await rest(ctx, token, "/rest/v1/orders?select=code,status,stock_applied,items&order=code");
  const settings = await rest(ctx, token, "/rest/v1/market_settings?select=id,automation_enabled,writes_enabled&id=eq.1");
  const scheduler = await rest(ctx, token, "/rest/v1/market_query_config?select=id,enabled&id=eq.1");
  if (state.status !== 200 || orders.status !== 200 || !Array.isArray(state.body) || !Array.isArray(orders.body)) {
    throw new Error("could not read store_state or orders (" + state.status + "/" + orders.status + ")");
  }
  const unitsRow = state.body.find(row => row && row.key === "units");
  const tables = [];
  for (const table of ["market_observations", "market_runs", "market_decisions", "market_sku_facts"]) tables.push(await count(ctx, token, table));
  const automation = confirmedOff(settings, ["automation_enabled"]);
  const writes = confirmedOff(settings, ["writes_enabled"]);
  const schedule = confirmedOff(scheduler, ["enabled"]);
  return {
    store: JSON.stringify(state.body),
    orders: JSON.stringify(orders.body),
    automationOff: automation.off,
    writesOff: writes.off,
    schedulerOff: schedule.off,
    safetyState: {automation: automation.state, priceWrites: writes.state, scheduler: schedule.state},
    tablesReadable: tables.every(row => row.available === true),
    unreadableTables: tables.filter(row => row.available !== true).map(row => row.table + " (HTTP " + row.status + ", " + row.reason + ")"),
    tables: JSON.stringify(tables),
    unitsReadable: !!unitsRow && Array.isArray(unitsRow.data),
    units: unitsRow && Array.isArray(unitsRow.data) ? unitsRow.data : []
  };
}

function sameSnapshot(before, after) {
  const changes = [];
  if (before.store !== after.store) changes.push("store_state (prices, stock, or catalog) changed");
  if (before.orders !== after.orders) changes.push("orders changed");
  if (before.tables !== after.tables) changes.push("market table row counts changed");
  if (!after.tablesReadable) changes.push("market table counts could not be read afterwards: " + after.unreadableTables.join(", "));
  if (after.automationOff !== true) changes.push("automation not confirmed off afterwards: " + after.safetyState.automation);
  if (after.writesOff !== true) changes.push("price writes not confirmed off afterwards: " + after.safetyState.priceWrites);
  if (after.schedulerOff !== true) changes.push("scheduler not confirmed off afterwards: " + after.safetyState.scheduler);
  return changes;
}

export function appleRequest(units, buildManualRequest) {
  const items = (Array.isArray(units) ? units : [])
    .filter(unit => unit && MODEL_NAMES[unit.m] && Number(unit.qty) > 0 && Number(unit.p) > 0)
    .map(unit => ({
      sku: "unit:" + unit.id, kind: "phone", title: MODEL_NAMES[unit.m], detail: [unit.st + "GB", unit.c, unit.cond, unit.sim].join(", "),
      price: Number(unit.p), cost: null, available: true,
      specs: {brand: "apple", model: unit.m, storage: unit.st, ram: null, condition: unit.cond || null, sim: unit.sim || null, color: String(unit.c || "").toLowerCase() || null,
        warrantyYears: null, warrantyProvider: null, region: null, activation: null}
    }));
  return buildManualRequest(items, {selection: "iPhone 17 Pro Max"});
}

export function samsungRequest(buildManualRequest) {
  return buildManualRequest([SYNTHETIC_SAMSUNG], {selection: SYNTHETIC_SAMSUNG.title});
}

function invoke(ctx, token, body, extra) {
  return call(ctx.fetch, ctx.base + "/functions/v1/market-quotes", {method: "POST", headers: headers(ctx.key, token, extra), body: JSON.stringify(body)});
}

const LABELS = ["checked", "blocked", "failed", "skipped", "not_reached", "not_requested"];

export function summarizeRun(label, result, expectBms) {
  const problems = [];
  const body = result.body || {};
  if (result.status !== 200) problems.push(label + ": HTTP " + result.status + " " + (body.error || ""));
  if (body.written !== false || body.pricesChanged !== 0 || body.automationEnabled !== false || body.writesEnabled !== false || body.schedulerEnabled !== false) problems.push(label + ": answer did not confirm read-only");
  const stores = body.coverage && Array.isArray(body.coverage.stores) ? body.coverage.stores : [];
  if (stores.length !== 6 || !stores.every(row => LABELS.includes(row.status))) problems.push(label + ": coverage report incomplete");
  const used = stores.reduce((sum, row) => sum + (Number(row.requests) || 0), 0);
  if (!(Number(body.requests) <= 12) || used !== Number(body.requests)) problems.push(label + ": request count " + body.requests + " vs stores " + used);
  const bms = stores.find(row => row.id === "bms");
  if (bms && expectBms === false && bms.status !== "skipped") problems.push(label + ": BMS should be skipped for Apple");
  if (bms && expectBms === true && bms.status === "skipped") problems.push(label + ": BMS should be tried for Samsung");
  const rows = body.recommendations && Array.isArray(body.recommendations.rows) ? body.recommendations.rows : [];
  const reasons = {};
  for (const row of Array.isArray(body.observations) ? body.observations : []) {
    const key = (row.store || "?") + ":" + (row.error || row.status || "priced");
    reasons[key] = (reasons[key] || 0) + 1;
  }
  // Task 4I review list: required. A Task 4H answer (no list) fails this check. Unverified
  // candidates may never carry price advice, and a recommendation needs an exact verified match.
  const candidates = Array.isArray(body.candidates) ? body.candidates : null;
  if (!candidates) problems.push(label + ": answer has no Task 4I review list (is the Task 4I function deployed?)");
  else {
    for (const sku of candidates) {
      for (const item of [].concat(sku && sku.possible || [], sku && sku.rejected || [])) {
        if (item && PRICE_ADVICE_KEYS.some(key => key in item)) problems.push(label + ": review candidate for " + sku.sku + " carries price advice");
      }
      const rec = rows.find(row => row.sku === (sku && sku.sku));
      if (rec && (rec.eligible === true || rec.target != null) && !((sku && sku.exact) || []).length) problems.push(label + ": " + sku.sku + " has a recommendation without an exact verified match");
    }
    const schema = candidateSchemaProblem(candidates, rows);
    if (schema) problems.push(label + ": review list check failed: " + schema);
  }
  return {
    problems,
    summary: {
      label,
      models: body.models || [],
      requests: body.requests,
      stores: stores.map(row => ({
        store: row.name, status: row.status, requests: row.requests, observations: row.observations, reason: row.reason || "",
        listings: row.listings, exact: row.exact, review: row.review, ambiguous: row.ambiguous, otherModels: row.otherModels, accessories: row.accessories
      })),
      reviewList: candidates ? candidates.map(sku => ({
        sku: sku.sku, outcome: sku.outcome,
        exact: (sku.exact || []).length, possible: (sku.possible || []).length, rejected: (sku.rejected || []).length,
        closest: (sku.possible || []).slice(0, 3).map(item => ({store: item.store, price: item.price, listed: item.listed || null, stock: item.stock, missing: item.missing, ours: item.ours, url: item.url}))
      })) : null,
      exactMatches: rows.filter(row => row.confidence === "high").map(row => ({sku: row.sku, store: row.store, observed: row.observed, url: row.url})),
      notReady: rows.filter(row => row.confidence !== "high").map(row => ({sku: row.sku, eligibility: row.eligibility, reason: row.reason})),
      listingOutcomes: reasons
    }
  };
}

/* market-quotes answers the storefront's CORS preflight only when it is deployed. */
async function functionDeployed(ctx) {
  const options = await call(ctx.fetch, ctx.base + "/functions/v1/market-quotes", {method: "OPTIONS", headers: {origin: STOREFRONT_ORIGIN, "access-control-request-method": "POST"}});
  return options.status === 204 && options.headers.get("access-control-allow-origin") === STOREFRONT_ORIGIN;
}

/* Short, credential-free description of an auth probe answer. */
function probeDetail(result) {
  const said = result && result.body && typeof result.body === "object" && typeof result.body.error === "string" ? result.body.error : "";
  return String(result ? result.status : "no answer") + (said ? " (" + said.replace(/[^\w .,:'-]/g, "").slice(0, 80) + ")" : "");
}

export async function preflight(ctx, env) {
  const report = {step: "preflight", ok: false, checks: {}};
  const health = await call(ctx.fetch, ctx.base + "/auth/v1/health", {method: "GET", headers: {apikey: ctx.key}});
  report.checks.projectAwake = health.status === 200;
  if (!report.checks.projectAwake) { report.checks.projectStatus = health.status; return report; }
  const staff = await signIn(ctx, env.STAGING_STAFF_EMAIL, env.STAGING_STAFF_PASSWORD);
  const staffRole = await rpc(ctx, staff, "is_staff");
  report.checks.staffIsStaff = staffRole.status === 200 && staffRole.body === true;
  report.checks.jwtAlgorithm = jwtAlgorithm(staff);
  report.checks.jwtKeyType = /^HS/.test(report.checks.jwtAlgorithm) ? "legacy shared secret" : (/^(ES|RS|EdDSA)/.test(report.checks.jwtAlgorithm) ? "asymmetric signing keys" : "unknown");
  if (env.STAGING_VIEWER_EMAIL && env.STAGING_VIEWER_PASSWORD) {
    const viewer = await signIn(ctx, env.STAGING_VIEWER_EMAIL, env.STAGING_VIEWER_PASSWORD);
    const viewerRole = await rpc(ctx, viewer, "is_staff");
    report.checks.viewerIsNotStaff = viewerRole.status === 200 && viewerRole.body === false;
  }
  const snap = await snapshot(ctx, staff);
  report.checks.automationOff = snap.automationOff === true;
  report.checks.priceWritesOff = snap.writesOff === true;
  report.checks.schedulerOff = snap.schedulerOff === true;
  report.checks.marketTablesReadable = snap.tablesReadable === true;
  report.checks.unitsReadable = snap.unitsReadable === true;
  report.checks.syntheticUnitsOnly = snap.units.length > 0 && snap.units.every(unit => unit.note === "staging-synthetic");
  report.checks.appleUnitInStock = snap.units.some(unit => unit.m === "17promax" && unit.qty > 0 && unit.p > 0);
  report.safetyState = snap.safetyState;
  if (snap.unreadableTables.length) report.unreadableTables = snap.unreadableTables;
  report.checks.functionDeployed = await functionDeployed(ctx);
  // Before the approved deploy, functionDeployed: false is expected and does not fail the preflight.
  report.ok = Object.entries(report.checks).every(([name, value]) => ["functionDeployed", "jwtAlgorithm", "jwtKeyType"].includes(name) || value === true);
  report.readyForRun = report.ok && report.checks.functionDeployed === true;
  return report;
}

export const COOLDOWN_WINDOW_MS = 20000;

/* Reads the repeat-check result without overclaiming. The window lives in the memory of the
   instance that ran the check. The Task 4I function restarts it when a check ends and reports
   its instance id and run time; older versions start it on arrival and report neither.

   Our clock only brackets the server's: the server received the first check after we sent it,
   and the repeat after we sent that. So the time between the window start and the repeat
   arriving has a lower and an upper bound, and only a bound decides a verdict:
     enforced         the repeat answered 429
     window_expired   even the lower bound is past the window, so the cooldown was not tested
     other_instance   a different instance answered; per-instance memory is not shared (known limit)
     not_enforced     same instance and even the upper bound is inside the window: a real problem
     unverified       anything else (no instance ids, timing too close to call, odd status) */
export function classifyCooldown(input) {
  const first = input.first || {};
  const repeat = input.repeat || {};
  const windowMs = Number(input.windowMs) || COOLDOWN_WINDOW_MS;
  const info = result => result.body && typeof result.body === "object" && result.body.cooldown && typeof result.body.cooldown === "object" ? result.body.cooldown : null;
  const firstInfo = info(first);
  const repeatInfo = info(repeat);
  const ms = value => Number.isFinite(value) && value >= 0 ? value : null;
  const firstScanMs = ms(input.firstDoneAt - input.firstSentAt);
  const firstDurationMs = firstInfo ? ms(firstInfo.durationMs) : null;
  const repeatDurationMs = repeatInfo ? ms(repeatInfo.durationMs) : null;
  const firstInstance = firstInfo && typeof firstInfo.instance === "string" ? firstInfo.instance.slice(0, 24) : null;
  const repeatInstance = repeatInfo && typeof repeatInfo.instance === "string" ? repeatInfo.instance.slice(0, 24) : null;
  const fromEnd = !!firstInfo && firstInfo.startsAt === "check_end";
  // Lower bound: the repeat arrived after we sent it; the window started before we got the first answer.
  const lowerMs = ms(input.repeatSentAt - input.firstDoneAt);
  // Upper bound: the repeat arrived before its answer (less its own run time); the window started no
  // earlier than our first send (plus the first check's run time when it starts at the end).
  const upperMs = Number.isFinite(input.repeatDoneAt - input.firstSentAt)
    ? (input.repeatDoneAt - (repeatDurationMs || 0)) - (input.firstSentAt + (fromEnd ? (firstDurationMs || 0) : 0))
    : null;
  const timing = {
    windowMs, windowStartsAt: firstInfo ? String(firstInfo.startsAt || "unknown").slice(0, 20) : "first check arrival (older function)",
    firstScanMs, firstFunctionMs: firstDurationMs, gapBeforeRepeatMs: lowerMs,
    windowElapsedAtRepeatMs: {atLeast: lowerMs, atMost: upperMs},
    firstInstance, repeatInstance, repeatStatus: repeat.status
  };
  const verdict = (status, detail, problem) => Object.assign({status, detail, problem: !!problem}, timing);
  if (repeat.status === 429) return verdict("enforced", "the repeat check was refused with 429");
  if (repeat.status !== 200) return verdict("unverified", "the repeat answered HTTP " + repeat.status + ", not 200 or 429", true);
  if (lowerMs == null || upperMs == null) return verdict("unverified", "no timing was recorded, so the result proves nothing", true);
  if (lowerMs >= windowMs) return verdict("window_expired", "the repeat reached the function at least " + Math.round(lowerMs / 1000) + " s after the window started; the " + windowMs / 1000 + " s window had run out, so the cooldown was not tested");
  if (firstInstance && repeatInstance && firstInstance !== repeatInstance) {
    return verdict("other_instance", "a different function instance answered the repeat; the in-memory cooldown is per instance and is not shared (known limitation)");
  }
  if (!firstInstance || !repeatInstance) {
    const likely = !fromEnd && firstScanMs != null && firstScanMs >= windowMs
      ? "; the first check took " + Math.round(firstScanMs / 1000) + " s, so a window that starts on arrival had most likely run out" : "";
    return verdict("unverified", "the answers carry no instance id (older function), so a 200 cannot be explained" + likely, true);
  }
  if (upperMs < windowMs) return verdict("not_enforced", "the same instance ran a second check at most " + Math.round(upperMs / 1000) + " s into the " + windowMs / 1000 + " s window", true);
  return verdict("unverified", "same instance, but the repeat landed too close to the end of the window to judge; run the check again", true);
}

export const AUTH_EXPECTED = Object.freeze({noToken: 401, malformed: 401, foreignOrigin: 403, viewer: 403, staffIsStaff: true});

/* The full read-only run. Order matters: safety state, deployment, and every auth probe must
   pass before a single competitor request is triggered. The auth probes send an empty body, so
   even a function that wrongly let them through would answer "no queries" without fetching. */
export async function run(ctx, env, buildManualRequest, wait) {
  const pause = wait || (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const clock = typeof ctx.now === "function" ? ctx.now : Date.now;
  const problems = [];
  if (!env.STAGING_VIEWER_EMAIL || !env.STAGING_VIEWER_PASSWORD) throw new Error("refusing: the run needs the staging viewer login to prove non-staff users get 403");
  const staff = await signIn(ctx, env.STAGING_STAFF_EMAIL, env.STAGING_STAFF_PASSWORD);
  const before = await snapshot(ctx, staff);
  const unsafe = [];
  if (before.automationOff !== true) unsafe.push("automation: " + before.safetyState.automation);
  if (before.writesOff !== true) unsafe.push("price writes: " + before.safetyState.priceWrites);
  if (before.schedulerOff !== true) unsafe.push("scheduler: " + before.safetyState.scheduler);
  if (!before.tablesReadable) unsafe.push("market tables unreadable: " + before.unreadableTables.join(", "));
  if (!before.unitsReadable) unsafe.push("store_state has no readable units row");
  if (unsafe.length) throw new Error("refusing: safety state not confirmed (" + unsafe.join("; ") + ")");
  if (!(await functionDeployed(ctx))) throw new Error("refusing: market-quotes is not confirmed deployed on staging; run the approved deploy and the preflight first");

  const auth = {};
  const aborted = reason => ({
    ok: false, aborted: "authentication", problems: problems.concat(reason), auth,
    competitorChecks: 0, runs: [], cooldown: "not tested", unchanged: null
  });
  const staffRole = await rpc(ctx, staff, "is_staff");
  auth.staffIsStaff = staffRole.status === 200 && staffRole.body === true;
  if (!auth.staffIsStaff) return aborted("staff login is not confirmed staff (is_staff answered " + probeDetail(staffRole) + ")");
  const probes = [
    ["noToken", () => call(ctx.fetch, ctx.base + "/functions/v1/market-quotes", {method: "POST", headers: {apikey: ctx.key, "content-type": "application/json"}, body: "{}"})],
    ["malformed", () => call(ctx.fetch, ctx.base + "/functions/v1/market-quotes", {method: "POST", headers: {apikey: ctx.key, authorization: "Bearer not-a-jwt", "content-type": "application/json"}, body: "{}"})],
    ["foreignOrigin", () => invoke(ctx, staff, {}, {origin: "https://evil.example"})],
    ["viewer", async () => invoke(ctx, await signIn(ctx, env.STAGING_VIEWER_EMAIL, env.STAGING_VIEWER_PASSWORD), {})]
  ];
  for (const [name, probe] of probes) {
    const result = await probe();
    auth[name] = result.status;
    if (result.status !== AUTH_EXPECTED[name]) {
      return aborted(name + " answered " + probeDetail(result) + ", expected " + AUTH_EXPECTED[name] + "; stopped before any competitor request");
    }
  }

  const apple = appleRequest(before.units, buildManualRequest);
  if (!apple.ok) throw new Error("no in-stock staging iPhone 17 Pro Max unit to check");
  const firstSentAt = clock();
  const appleResult = await invoke(ctx, staff, apple.body);
  const firstDoneAt = clock();
  const appleRun = summarizeRun("apple", appleResult, false);
  problems.push(...appleRun.problems);
  const repeatSentAt = clock();
  const repeat = await invoke(ctx, staff, apple.body);
  const repeatDoneAt = clock();
  const cooldown = classifyCooldown({first: appleResult, repeat, firstSentAt, firstDoneAt, repeatSentAt, repeatDoneAt, windowMs: COOLDOWN_WINDOW_MS});
  if (cooldown.problem) problems.push("cooldown " + cooldown.status + ": " + cooldown.detail);
  await pause(22000);
  const samsung = samsungRequest(buildManualRequest);
  const samsungResult = await invoke(ctx, staff, samsung.body);
  const samsungRun = summarizeRun("samsung", samsungResult, true);
  problems.push(...samsungRun.problems);

  const after = await snapshot(ctx, staff);
  const changes = sameSnapshot(before, after);
  problems.push(...changes);
  return {ok: problems.length === 0, problems, auth, competitorChecks: 2, cooldown, runs: [appleRun.summary, samsungRun.summary], unchanged: changes.length === 0};
}

async function main() {
  const mode = process.argv[2];
  if (mode !== "--preflight" && mode !== "--run") {
    console.error("usage: node test/staging-quotes-check.mjs --preflight | --run");
    process.exit(2);
  }
  const config = assertStagingConfig(process.env);
  const ctx = {base: config.base, key: config.key, fetch: globalThis.fetch};
  const {buildManualRequest} = await import("../market/manual-quotes.mjs");
  const report = mode === "--preflight" ? await preflight(ctx, process.env) : await run(ctx, process.env, buildManualRequest);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

export function isDirectRun(moduleUrl, scriptPath) {
  if (!scriptPath) return false;
  try { return pathToFileURL(path.resolve(scriptPath)).href === moduleUrl; } catch { return false; }
}

if (isDirectRun(import.meta.url, process.argv[1])) {
  main().catch(error => {
    console.error(String(error && error.message || error));
    process.exit(1);
  });
}
