import test from "node:test";
import assert from "node:assert/strict";
import {BLUE, PHONE, SILVER, STAGING_ORIGIN} from "./hosted-migration-readiness.mjs";
import {formatStagingSimulation, runStagingSimulation, simulationConfig} from "./hosted-staging-simulation.mjs";

const password = "staging-password-value";
const anon = "sb_publishable_stagingtestkey";
const email = "ready-staff@staging.example";
const now = "2026-10-18T12:00:00.000Z";

function env(overrides = {}) {
  return Object.assign({
    STAGING_SUPABASE_URL: STAGING_ORIGIN,
    STAGING_ANON_KEY: anon,
    STAGING_STAFF_EMAIL: email,
    STAGING_STAFF_PASSWORD: password
  }, overrides);
}

function json(status, body) {
  return {status, async text() { return body == null ? "" : JSON.stringify(body); }};
}

function storedQuote() {
  return {
    store: "Stored Shop",
    name: "iPhone 17 Pro Max 256GB Silver",
    price: 905,
    currency: "USD",
    url: "https://stored.example/silver",
    available: true,
    checked_at: "2026-10-18T11:00:00.000Z",
    specs: {
      brand: "apple", model: "17promax", storage: 256, ram: null, condition: "new", sim: "psim", color: "silver",
      warrantyYears: 1, warrantyProvider: "apple", region: "us", activation: "inactive"
    },
    status: "ok",
    error: ""
  };
}

function fixture(options = {}) {
  const state = {
    calls: [],
    units: JSON.parse(JSON.stringify([SILVER, BLUE])),
    phone: JSON.parse(JSON.stringify(PHONE)),
    orders: [
      {code: "C-STAGE-CONF", status: "confirmed", stock_applied: true},
      {code: "C-STAGE-NEW", status: "new", stock_applied: false}
    ],
    settings: {
      automation_enabled: options.automation === true,
      writes_enabled: options.writes === true,
      min_margin_pct: 2,
      lbp_per_usd: null,
      lbp_rate_verified: false
    },
    config: {enabled: options.scheduler === true},
    facts: [{
      sku: "unit:u-stage-1",
      warranty_years: null,
      region: null,
      sim: null,
      condition: null,
      verified: false,
      warranty_provider: null,
      activation: null
    }],
    observations: options.observations === false ? [] : [storedQuote()],
    priv: {u: {"u-stage-1": {cost: 700}, "u-stage-2": {cost: 720}}},
    staffUnitReads: 0,
    mutatePrice: options.mutatePrice === true,
    hideFactsColumns: options.hideFactsColumns === true,
    anonStaff: options.anonStaff === true,
    staff: options.staff !== false
  };
  state.fetchImpl = async (url, init) => {
    const parsed = new URL(url);
    const method = (init && init.method) || "GET";
    const authorization = init && init.headers ? init.headers.authorization || "" : "";
    const staffToken = authorization.endsWith("staff-token");
    state.calls.push(method + " " + parsed.pathname);
    if (parsed.host !== "akgilfixljswqljmedmg.supabase.co") return json(404, {message: "wrong host"});
    if (method === "POST" && parsed.pathname === "/auth/v1/token") {
      return json(200, {access_token: "staff-token"});
    }
    if (method === "POST" && parsed.pathname === "/rest/v1/rpc/is_staff") {
      return json(200, staffToken ? state.staff : state.anonStaff);
    }
    if (method !== "GET") return json(405, {message: "method refused by fixture"});
    if (parsed.pathname === "/rest/v1/store_state") {
      const key = parsed.searchParams.get("key");
      if (key === "eq.priv") {
        if (!staffToken) return json(200, []);
        return json(200, [{data: state.priv}]);
      }
      if (key === "eq.units") {
        let data = state.units;
        if (staffToken) {
          state.staffUnitReads += 1;
          if (state.mutatePrice && state.staffUnitReads >= 2) {
            data = JSON.parse(JSON.stringify(state.units));
            data[0].p = 901;
          }
        }
        return json(200, [{key: "units", data}]);
      }
      if (key === "eq.ph") return json(200, [{key: "ph", data: state.phone}]);
    }
    if (!staffToken) return json(401, {message: "staff only"});
    if (parsed.pathname === "/rest/v1/orders") return json(200, state.orders);
    if (parsed.pathname === "/rest/v1/market_settings") return json(200, [state.settings]);
    if (parsed.pathname === "/rest/v1/market_query_config") return json(200, [state.config]);
    if (parsed.pathname === "/rest/v1/market_sku_facts") {
      if (state.hideFactsColumns) return json(400, {code: "42703", message: "column warranty_provider does not exist"});
      return json(200, state.facts);
    }
    if (parsed.pathname === "/rest/v1/market_observations") return json(200, state.observations);
    return json(404, {message: "unexpected path"});
  };
  return state;
}

function row(report, sku) {
  return report.proposals.find(item => item.sku === sku);
}

test("the simulation refuses production, a secret key, and the write opt-in before any request", () => {
  const fetchImpl = async () => { throw new Error("fetch was called"); };
  assert.throws(() => simulationConfig({STAGING_SUPABASE_URL: "https://yxkzjwcmmtiljakttyfh.supabase.co", STAGING_ANON_KEY: anon, STAGING_STAFF_EMAIL: email, STAGING_STAFF_PASSWORD: password}), /production/);
  assert.throws(() => simulationConfig(env({STAGING_ANON_KEY: "sb_secret_staging"})), /secret|service-role/);
  assert.throws(() => simulationConfig(env({STAGING_SYNTHETIC_WRITE_CHECK: "apply-and-restore"})), /WRITE_CHECK/);
  return assert.rejects(runStagingSimulation(env({STAGING_SUPABASE_URL: "https://yxkzjwcmmtiljakttyfh.supabase.co"}), {fetchImpl, now}), /production/);
});

test("staff rejection stops before facts and observations are read", async () => {
  const state = fixture({staff: false});
  await assert.rejects(runStagingSimulation(env(), {fetchImpl: state.fetchImpl, now}), /staff authorization was rejected/);
  assert.equal(state.calls.includes("GET /rest/v1/market_sku_facts"), false);
  assert.equal(state.calls.includes("GET /rest/v1/market_observations"), false);
});

test("enabled automation or a missing facts column stops the read", async () => {
  const enabled = fixture({automation: true});
  await assert.rejects(runStagingSimulation(env(), {fetchImpl: enabled.fetchImpl, now}), /automatic pricing or writes are enabled/);
  assert.equal(enabled.calls.includes("GET /rest/v1/market_observations"), false);
  const scheduler = fixture({scheduler: true});
  await assert.rejects(runStagingSimulation(env(), {fetchImpl: scheduler.fetchImpl, now}), /scheduler is enabled/);
  const missing = fixture({hideFactsColumns: true});
  await assert.rejects(runStagingSimulation(env(), {fetchImpl: missing.fetchImpl, now}), /migration 12 columns are not visible/);
  assert.equal(missing.calls.includes("GET /rest/v1/market_observations"), false);
});

test("stored staging rows fail closed and hypothetical quotes stay in memory", async () => {
  const state = fixture();
  const report = await runStagingSimulation(env(), {fetchImpl: state.fetchImpl, now});
  assert.equal(report.ok, true);
  assert.equal(report.databaseWrites, 0);
  assert.equal(report.priceChanges, 0);
  assert.equal(report.schedulerTested, false);
  assert.equal(report.productionTested, false);
  assert.equal(report.host, "akgilfixljswqljmedmg.supabase.co");
  assert.equal(report.purchaseCostRead, true);
  for (const path of report.requestPaths) {
    assert.equal(path.includes("market_commit_price") || path.includes("market_decide") || path.includes("market-check"), false, path);
    assert.equal(path.startsWith("PATCH") || path.startsWith("DELETE") || path.startsWith("PUT"), false, path);
  }
  assert.equal(state.calls.some(call => call.startsWith("PATCH") || call.startsWith("POST /rest/v1/rpc/market")), false);
  const text = JSON.stringify(report);
  assert.equal(text.includes("700"), false);
  assert.equal(text.includes("720"), false);
  assert.equal(text.includes(password), false);
  assert.equal(text.includes("staff-token"), false);
  const silver = row(report.scenarioA, "unit:u-stage-1");
  const blue = row(report.scenarioA, "unit:u-stage-2");
  assert.equal(silver.eligible, false);
  assert.equal(silver.category, "insufficient_specifications");
  assert.match(silver.reason, /missing_warrantyProvider/);
  assert.match(silver.reason, /missing_activation/);
  assert.equal(silver.target, null);
  assert.equal(blue.eligible, false);
  assert.equal(report.scenarioA.facts[0].warrantyProvider, null);
  assert.equal(report.scenarioA.facts[0].activation, null);
  assert.equal(report.scenarioA.facts[0].verified, false);
  assert.equal(report.scenarioA.storedObservations[0].source, "stored-staging-observation");
  const matched = report.scenarioB[0];
  assert.equal(matched.stored, false);
  assert.match(matched.notice, /Not a stored market price/);
  const picked = row(matched, "unit:u-stage-1");
  assert.equal(picked.eligible, true);
  assert.equal(picked.store, "Hypothetical Fresh");
  assert.equal(picked.observed, 905);
  assert.equal(picked.target, 900.48);
  assert.equal(picked.excluded.some(item => item.store === "Hypothetical Stale" && item.reason === "quote_older_than_72h"), true);
  assert.equal(picked.store === "Hypothetical Seller" || picked.store === "Hypothetical Active", false);
  assert.equal(row(matched, "unit:u-stage-2").category, "insufficient_specifications");
  const provider = row(report.scenarioB[1], "unit:u-stage-1");
  assert.equal(provider.category, "no_reliable_match");
  assert.equal(provider.target, null);
  assert.equal(provider.observed, null);
  const activation = row(report.scenarioB[2], "unit:u-stage-1");
  assert.equal(activation.category, "no_reliable_match");
  assert.equal(activation.target, null);
  const missing = report.scenarioB[3];
  assert.match(row(missing, "unit:u-stage-1").reason, /missing_warrantyProvider/);
  assert.match(row(missing, "unit:u-stage-2").reason, /missing_activation/);
  const stale = row(report.scenarioB[4], "unit:u-stage-1");
  assert.equal(stale.category, "stale_competitor_price");
  assert.equal(stale.target, null);
  assert.equal(stale.observed, null);
  assert.equal(report.integrity.ok, true);
  assert.equal(report.integrity.silver.price, 900);
  assert.equal(report.integrity.silver.qty, 2);
  assert.equal(report.integrity.blue.price, 910);
  assert.equal(report.integrity.blue.qty, 1);
  assert.equal(report.integrity.warrantyProvider, null);
  assert.equal(report.integrity.activation, null);
  assert.equal(report.integrity.automationEnabled, false);
  assert.equal(report.integrity.writesEnabled, false);
  assert.equal(report.integrity.schedulerEnabled, false);
  const printed = formatStagingSimulation(report);
  assert.match(printed, /hypothetical fixtures, not stored market prices/);
  assert.match(printed, /Database writes: 0/);
  assert.match(printed, /Staging integrity: unchanged/);
  assert.equal(printed.includes("700"), false);
});

test("a changed synthetic price is reported and not repaired", async () => {
  const state = fixture({mutatePrice: true});
  const report = await runStagingSimulation(env(), {fetchImpl: state.fetchImpl, now});
  assert.equal(report.ok, false);
  assert.equal(report.integrity.ok, false);
  assert.equal(report.integrity.silver.price, 901);
  assert.equal(report.integrity.mismatches.includes("units"), true);
  assert.equal(state.calls.some(call => call.startsWith("PATCH") || call.includes("market_commit_price")), false);
  assert.match(formatStagingSimulation(report), /mismatch/);
  assert.match(formatStagingSimulation(report), /No repair was attempted/);
});
