import {ROOT} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {assertCollectorTarget, commercialDrift, COLLECTOR_PRODUCTION_HOST, COLLECTOR_STAGING_HOST} from "../market/engine.mjs";
import {assertScanTarget, sameSecret, schedulerDecision} from "../supabase/functions/_shared/market-engine.mjs";
import {collectionSummary} from "./staging-collector-check.mjs";

test("the collector accepts only the staging project", () => {
  assert.equal(assertCollectorTarget("https://" + COLLECTOR_STAGING_HOST).ok, true);
  assert.equal(assertCollectorTarget("https://" + COLLECTOR_PRODUCTION_HOST).reason, "refusing production project");
  assert.equal(assertCollectorTarget("https://otherexampleproject.supabase.co").ok, false);
  assert.equal(assertCollectorTarget("http://" + COLLECTOR_STAGING_HOST).ok, false);
  assert.equal(assertCollectorTarget("").ok, false);
});

test("quote collection drift counts price, stock, and order changes", () => {
  const units = [{id: "u-stage-1", p: 900, qty: 2}];
  const orders = [{id: 1, code: "C-STAGE-CONF", status: "confirmed", stock_applied: true, items: [{price: 900}]}];
  assert.deepEqual(commercialDrift(units, orders, units, orders), {pricesChanged: 0, stockChanged: 0, ordersChanged: 0});
  assert.equal(commercialDrift(units, orders, [{id: "u-stage-1", p: 890, qty: 2}], orders).pricesChanged, 1);
  assert.equal(commercialDrift(units, orders, [{id: "u-stage-1", p: 900, qty: 7}], orders).stockChanged, 1);
  assert.equal(commercialDrift(units, orders, units, [{id: 1, code: "C-STAGE-CONF", status: "new", stock_applied: true, items: [{price: 900}]}]).ordersChanged, 1);
});

test("the edge function refuses other projects before it creates a client and does not write commercial rows", () => {
  const source = readFileSync(new URL("../supabase/functions/market-check/index.ts", import.meta.url), "utf8");
  const deploy = readFileSync(new URL("../supabase/staging/deploy-market-check.sh", import.meta.url), "utf8");
  assert.ok(source.indexOf("const target = assertScanTarget") > 0);
  assert.ok(source.indexOf("const target = assertScanTarget") < source.indexOf("const supabase = createClient"));
  assert.equal(source.includes(COLLECTOR_PRODUCTION_HOST), false);
  assert.doesNotMatch(source, /from\("store_state"\)\.(update|insert|upsert|delete)/);
  assert.doesNotMatch(source, /from\("orders"\)\.(update|insert|upsert|delete)/);
  assert.match(source, /from\("store_state"\)\.select/);
  assert.match(deploy, /akgilfixljswqljmedmg/);
  // The database's scheduled call carries the scheduler secret, not a user JWT, so the gateway
  // check is off and the function checks every caller itself (secret or signed-in staff).
  assert.match(deploy, /--no-verify-jwt/);
  assert.match(source, /x-connectify-market-scheduler/);
  assert.match(source, /rpc\("is_staff"\)/);
  assert.throws(() => execFileSync("bash", ["supabase/staging/deploy-market-check.sh", COLLECTOR_PRODUCTION_HOST], {encoding: "utf8", cwd: ROOT}), error => {
    assert.match(String(error.stderr || error.message), /refusing extra arguments/);
    return true;
  });
});

test("the deploy script refuses the production project id in the environment", () => {
  assert.throws(() => execFileSync("bash", ["supabase/staging/deploy-market-check.sh"], {
    encoding: "utf8",
    cwd: ROOT,
    env: Object.assign({}, process.env, {SUPABASE_URL: "https://" + COLLECTOR_PRODUCTION_HOST})
  }), error => {
    assert.match(String(error.stderr || error.message), /production/);
    return true;
  });
});

test("a collection summary keeps exact matches separate from review rows", () => {
  const observations = [{
    store: "Class Cellulars", name: "iPhone 17 Pro Max 256GB Silver new nano-SIM", price: 880, currency: "USD",
    url: "https://classcellulars.com/example", available: true, checkedAt: "2026-10-15T00:00:00.000Z", status: "ok",
    specs: {brand: "apple", model: "17promax", storage: 256, condition: "new", sim: "psim", color: "silver", warrantyYears: 1, warrantyProvider: "apple", region: "us", activation: "inactive"}
  }];
  const summary = collectionSummary({observations, checked: [{store: "Class Cellulars"}], errors: [], skipped: [], requests: 1, checkedAt: observations[0].checkedAt}, [
    {id: "u-stage-1", m: "17promax", c: "Silver", st: 256, cond: "new", sim: "psim", p: 900, qty: 2, warrantyYears: 1, warrantyProvider: "apple", region: "us", activation: "inactive"}
  ], [], []);
  assert.equal(summary.exactMatches, 1);
  assert.equal(summary.pricesChanged, 0);
  assert.equal(summary.quotes[0].url, "https://classcellulars.com/example");
});

test("the scan collector runs on staging and the live project only", () => {
  assert.deepEqual(assertScanTarget("https://" + COLLECTOR_STAGING_HOST), {ok: true, status: 200, host: COLLECTOR_STAGING_HOST, production: false});
  assert.deepEqual(assertScanTarget("https://" + COLLECTOR_PRODUCTION_HOST), {ok: true, status: 200, host: COLLECTOR_PRODUCTION_HOST, production: true});
  for (const bad of ["", "nope", "http://" + COLLECTOR_PRODUCTION_HOST, "https://otherexampleproject.supabase.co", "https://" + COLLECTOR_PRODUCTION_HOST + ".evil.example",
    "https://evil.example/" + COLLECTOR_PRODUCTION_HOST, "https://user@" + COLLECTOR_PRODUCTION_HOST, "https://" + COLLECTOR_PRODUCTION_HOST + "/x", "https://" + COLLECTOR_PRODUCTION_HOST + "?a=1"]) {
    assert.equal(assertScanTarget(bad).ok, false, bad);
  }
  // The staging test tools keep refusing production.
  assert.equal(assertCollectorTarget("https://" + COLLECTOR_PRODUCTION_HOST).ok, false);
});

test("the scheduler secret is compared in full and an empty secret never passes", () => {
  const secret = "k".repeat(40);
  assert.equal(sameSecret(secret, secret), true);
  for (const guess of ["", "k", "k".repeat(39), "k".repeat(41), "j" + "k".repeat(39), null, undefined]) assert.equal(sameSecret(guess, secret), false, String(guess));
  assert.equal(sameSecret("", ""), false);
  assert.equal(schedulerDecision({MARKET_SCHEDULER_SECRET: secret}, "k".repeat(39), {enabled: true}).ok, false);
  assert.equal(schedulerDecision({MARKET_SCHEDULER_SECRET: secret}, secret, {enabled: true}).ok, true);
  assert.equal(schedulerDecision({MARKET_SCHEDULER_SECRET: ""}, "", {enabled: true}).ok, false);
});

test("on the live store, outside orders during a scan are reported, not a failed run", () => {
  const source = readFileSync(new URL("../supabase/functions/market-check/index.ts", import.meta.url), "utf8");
  assert.match(source, /if \(!target\.production && \(drift\.pricesChanged \|\| drift\.stockChanged \|\| drift\.ordersChanged\)\)/);
  assert.match(source, /Object\.assign\(summary, drift\)/, "the drift numbers are still returned");
});

test("the production deploy script deploys only market-check to the live project", () => {
  const script = readFileSync(new URL("../supabase/deploy-market-check-production.ps1", import.meta.url), "utf8");
  const commands = script.split(/\r?\n/).filter(line => /^\s*npx\b/.test(line));
  assert.deepEqual(commands, ["npx --yes supabase@2.122.0 functions deploy market-check --project-ref yxkzjwcmmtiljakttyfh --no-verify-jwt --use-api"]);
  assert.match(script, /\$args\.Count -ne 0/);
  assert.doesNotMatch(script, /secrets\s+set|sb_secret_|service_role/i);
});
