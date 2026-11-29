/* Offline test of the staging check script. A fake staging project wraps the real handler;
   no network, no Supabase, no deploy. */
import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {ROOT} from "./env.mjs";
import {assertStagingConfig, classifyCooldown, confirmedOff, isDirectRun, jwtAlgorithm, parseExactCount, preflight, run, STAGING_HOST, summarizeRun} from "./staging-quotes-check.mjs";
import {pathToFileURL} from "node:url";
import {handleManualQuotes} from "../supabase/functions/_shared/market-quotes.mjs";
import {buildManualRequest} from "../market/manual-quotes.mjs";

const ENV = {
  STAGING_SUPABASE_URL: "https://" + STAGING_HOST,
  STAGING_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  STAGING_STAFF_EMAIL: "staging-staff@example.com",
  STAGING_STAFF_PASSWORD: "x",
  STAGING_VIEWER_EMAIL: "staging-viewer@example.com",
  STAGING_VIEWER_PASSWORD: "y"
};
const STAFF = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzdGFmZiJ9.s";
const VIEWER = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ2aWV3ZXIifQ.s";

/* Switches: brokenAuth makes one auth probe answer wrongly; settings/scheduler replace the
   safety-row answers; olderFunction strips the Task 4I review list from function answers. */
/* scanMs: fake time each competitor request takes. separateInstances: every function call lands on
   a fresh instance with its own memory (as a scaled-out deployment could). */
function fakeStaging({tamper = false, deployed = true, brokenAuth = "", settings, scheduler, tableStatus = 200, olderFunction = false, countAnswer, scanMs = 0, separateInstances = false} = {}) {
  const units = [
    {id: "u-stage-1", m: "17promax", c: "Silver", st: 256, cond: "new", sim: "psim", qty: 2, p: 900, note: "staging-synthetic"},
    {id: "u-stage-2", m: "17promax", c: "Deep Blue", st: 256, cond: "new", sim: "psim", qty: 1, p: 910, note: "staging-synthetic"}
  ];
  const competitorCalls = [];
  const competitor = async url => {
    competitorCalls.push(String(url));
    clock += scanMs;
    return new Response(String(url).includes("suggest.json") ? JSON.stringify({resources: {results: {products: []}}}) : "[]", {status: 200, headers: {"content-type": "application/json"}});
  };
  const functionBodies = [];
  const limiter = new Map();
  let clock = 5000000;
  let functionCalls = 0;
  const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), {status, headers: Object.assign({"content-type": "application/json"}, extra)});
  const fetch = async (url, options = {}) => {
    const u = new URL(url);
    assert.equal(u.host, STAGING_HOST);
    const auth = (options.headers && options.headers.authorization) || "";
    const token = auth.replace(/^Bearer /, "");
    if (u.pathname === "/auth/v1/health") return json({ok: true});
    if (u.pathname === "/auth/v1/token") {
      const body = JSON.parse(options.body);
      return json({access_token: body.email.includes("viewer") ? VIEWER : STAFF});
    }
    if (u.pathname === "/rest/v1/rpc/is_staff") return json(token === STAFF);
    if (u.pathname === "/rest/v1/store_state") return json([{key: "units", data: units}]);
    if (u.pathname === "/rest/v1/orders") return json([{code: "C-STAGE-NEW", status: "new", stock_applied: false, items: []}]);
    if (u.pathname === "/rest/v1/market_settings") return settings ? settings() : json([{id: 1, automation_enabled: false, writes_enabled: false}]);
    if (u.pathname === "/rest/v1/market_query_config") return scheduler ? scheduler() : json([{id: 1, enabled: false}]);
    if (u.pathname.startsWith("/rest/v1/market_")) {
      if (tableStatus !== 200) return json({message: "denied"}, tableStatus);
      if (countAnswer) return countAnswer(u.pathname.slice("/rest/v1/".length));
      // Realistic PostgREST answers: market_sku_facts empty, the others with three rows.
      return u.pathname.endsWith("market_sku_facts") ? json([], 200, {"content-range": "*/0"}) : json([{id: 1}], 206, {"content-range": "0-0/3"});
    }
    if (u.pathname === "/functions/v1/market-quotes") {
      if (!deployed) return json({message: "Requested function was not found"}, 404);
      functionCalls += 1;
      if (options.method !== "OPTIONS") functionBodies.push(String(options.body || ""));
      if (brokenAuth === "noToken" && options.method === "POST" && !auth) return json({ok: true});
      if (tamper && functionCalls === 3) units[0].p = 1;
      const request = new Request(url, {method: options.method, headers: options.headers, body: options.method === "OPTIONS" ? undefined : options.body});
      const response = await handleManualQuotes(request, {
        verifyStaff: async value => value === STAFF ? true : (value === VIEWER ? brokenAuth === "viewer" : "invalid"),
        allowedOrigins: brokenAuth === "origin" ? ["https://connectifystore.vercel.app", "https://evil.example"] : undefined,
        fetchImpl: competitor, limiter: separateInstances ? new Map() : limiter, nowMs: () => clock, sleep: async () => {}, timeoutMs: 1000
      });
      if (separateInstances && options.method === "POST") {
        const body = await response.clone().json();
        if (body.cooldown) body.cooldown.instance = "instance-" + functionCalls;
        return new Response(JSON.stringify(body), {status: response.status, headers: response.headers});
      }
      if (!olderFunction || response.status !== 200) return response;
      const body = await response.json();
      delete body.candidates;
      return json(body);
    }
    return json({message: "unexpected " + u.pathname}, 500);
  };
  return {fetch, advance: ms => { clock += ms; }, now: () => clock, competitorCalls, functionBodies};
}

test("the staging check refuses production, secret keys, and non-staging logins", () => {
  assert.throws(() => assertStagingConfig(Object.assign({}, ENV, {STAGING_SUPABASE_URL: "https://yxkzjwcmmtiljakttyfh.supabase.co"})), /production/);
  assert.throws(() => assertStagingConfig(Object.assign({}, ENV, {SUPABASE_URL: "https://yxkzjwcmmtiljakttyfh.supabase.co"})), /production/);
  assert.throws(() => assertStagingConfig(Object.assign({}, ENV, {STAGING_SUPABASE_URL: "https://other.supabase.co"})), /must be exactly/);
  assert.throws(() => assertStagingConfig(Object.assign({}, ENV, {STAGING_SUPABASE_PUBLISHABLE_KEY: "sb_secret_abc"})), /secret/);
  const serviceJwt = "x." + Buffer.from(JSON.stringify({role: "service_role"})).toString("base64url") + ".y";
  assert.throws(() => assertStagingConfig(Object.assign({}, ENV, {STAGING_SUPABASE_PUBLISHABLE_KEY: serviceJwt})), /service-role/);
  assert.throws(() => assertStagingConfig(Object.assign({}, ENV, {SUPABASE_SERVICE_ROLE_KEY: "x"})), /service-role/);
  assert.throws(() => assertStagingConfig(Object.assign({}, ENV, {STAGING_STAFF_EMAIL: "owner@example.com"})), /staging staff/);
  assert.equal(assertStagingConfig(ENV).base, "https://" + STAGING_HOST);
});

test("the deploy script refuses without approval, with arguments, or near production", () => {
  const runScript = (args, env) => {
    try {
      execFileSync("bash", ["supabase/staging/deploy-market-quotes.sh", ...args], {cwd: ROOT, encoding: "utf8", env: Object.assign({PATH: process.env.PATH}, env), stdio: "pipe"});
      return "ran";
    } catch (error) {
      return String(error.stderr);
    }
  };
  assert.match(runScript([], {}), /CONNECTIFY_APPROVED_STAGING_DEPLOY/);
  assert.match(runScript(["--project-ref", "yxkzjwcmmtiljakttyfh"], {CONNECTIFY_APPROVED_STAGING_DEPLOY: "market-quotes"}), /extra arguments/);
  assert.match(runScript([], {CONNECTIFY_APPROVED_STAGING_DEPLOY: "market-quotes", SUPABASE_URL: "https://yxkzjwcmmtiljakttyfh.supabase.co"}), /production/);
});

test("preflight reports an awake project, staff roles, safety flags, and function presence", async () => {
  const ctx = {base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fakeStaging({deployed: false}).fetch};
  const report = await preflight(ctx, ENV);
  assert.equal(report.ok, true);
  assert.equal(report.checks.staffIsStaff, true);
  assert.equal(report.checks.viewerIsNotStaff, true);
  assert.equal(report.checks.syntheticUnitsOnly, true);
  assert.equal(report.checks.functionDeployed, false);
  assert.equal(report.checks.jwtAlgorithm, "HS256");
  assert.equal(report.checks.jwtKeyType, "legacy shared secret");
  assert.equal(JSON.stringify(report).includes(STAFF), false);
  assert.equal(JSON.stringify(report).includes("sb_publishable_test"), false);
});

test("the script starts when run directly on Linux, macOS, or Windows paths", () => {
  const linux = "/home/me/connectify/test/staging-quotes-check.mjs";
  assert.equal(isDirectRun(pathToFileURL(linux).href, linux), true);
  assert.equal(isDirectRun(pathToFileURL(linux).href, "/home/me/other.mjs"), false);
  assert.equal(isDirectRun("file:///C:/Users/User/connectify/test/staging-quotes-check.mjs", "C:\\Users\\User\\connectify\\test\\staging-quotes-check.mjs"), process.platform === "win32");
  assert.equal(isDirectRun(pathToFileURL(linux).href, ""), false);
  assert.equal(jwtAlgorithm("eyJhbGciOiJFUzI1NiJ9.e30.s"), "ES256");
  assert.equal(jwtAlgorithm("garbage"), "unknown");
});

test("the full run checks auth, Apple and Samsung coverage, and proves nothing changed", async () => {
  const fake = fakeStaging();
  const ctx = {base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch};
  const report = await run(ctx, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.deepEqual(report.problems, []);
  assert.equal(report.ok, true);
  assert.deepEqual(report.auth, {staffIsStaff: true, noToken: 401, malformed: 401, foreignOrigin: 403, viewer: 403});
  assert.equal(report.competitorChecks, 2);
  assert.equal(report.cooldown.status, "enforced");
  assert.equal(report.cooldown.problem, false);
  const [apple, samsung] = report.runs;
  assert.deepEqual(apple.models, ["iPhone 17 Pro Max"]);
  assert.equal(apple.stores.find(row => row.store === "BMS").status, "skipped");
  assert.deepEqual(samsung.models, ["Galaxy S26 Ultra"]);
  assert.equal(samsung.stores.find(row => row.store === "BMS").status, "checked");
  assert.equal(report.unchanged, true);
  assert.equal(Array.isArray(apple.reviewList), true);
  assert.equal(apple.reviewList.every(row => ["exact", "review", "none"].includes(row.outcome)), true);
});

/* ---- Task 4I final safety correction ---- */

for (const broken of ["noToken", "origin", "viewer"]) {
  test("a wrong " + broken + " auth answer stops the run before any competitor request", async () => {
    const fake = fakeStaging({brokenAuth: broken});
    const ctx = {base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch};
    const report = await run(ctx, ENV, buildManualRequest, async ms => fake.advance(ms));
    assert.equal(report.ok, false);
    assert.equal(report.aborted, "authentication");
    assert.equal(fake.competitorCalls.length, 0, "zero competitor requests");
    assert.equal(report.competitorChecks, 0);
    assert.deepEqual(report.runs, []);
    assert.equal(fake.functionBodies.some(body => body.includes("queries")), false, "no probe or check carried a model query");
    assert.match(report.problems[0], /stopped before any competitor request/);
    const text = JSON.stringify(report);
    for (const secret of [STAFF, VIEWER, "sb_publishable_test", ENV.STAGING_STAFF_PASSWORD + "\"", "staging-staff@example.com"]) assert.equal(text.includes(secret), false, "report leaks a credential");
  });
}

test("a staff login that is_staff does not confirm stops the run before any competitor request", async () => {
  const fake = fakeStaging();
  const inner = fake.fetch;
  const ctx = {base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: async (url, options) => new URL(url).pathname === "/rest/v1/rpc/is_staff"
    ? new Response("false", {status: 200, headers: {"content-type": "application/json"}}) : inner(url, options)};
  const report = await run(ctx, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.equal(report.aborted, "authentication");
  assert.equal(fake.competitorCalls.length, 0);
});

test("the run refuses without the viewer login, so the non-staff check cannot be skipped", async () => {
  const fake = fakeStaging();
  const ctx = {base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch};
  const env = Object.assign({}, ENV, {STAGING_VIEWER_PASSWORD: ""});
  await assert.rejects(run(ctx, env, buildManualRequest, async ms => fake.advance(ms)), /viewer login/);
  assert.equal(fake.competitorCalls.length, 0);
});

test("safety flags count as off only when one readable row says false", () => {
  const ok = {status: 200, body: [{id: 1, automation_enabled: false, writes_enabled: false}]};
  assert.deepEqual(confirmedOff(ok, ["automation_enabled", "writes_enabled"]), {off: true, state: "off"});
  const cases = [
    [{status: 401, body: {message: "JWT expired"}}, /unreadable \(HTTP 401\)/],
    [{status: 200, body: []}, /configuration row missing/],
    [{status: 200, body: "oops"}, /unreadable answer/],
    [{status: 200, body: [{id: 1}]}, /not confirmed/],
    [{status: 200, body: [{id: 1, automation_enabled: null, writes_enabled: false}]}, /not confirmed/],
    [{status: 200, body: [{id: 1, automation_enabled: "false", writes_enabled: false}]}, /not confirmed/],
    [{status: 200, body: [{automation_enabled: false, writes_enabled: false}]}, /configuration row missing/],
    [{status: 200, body: [{id: 1, automation_enabled: false, writes_enabled: false}, {id: 2, automation_enabled: false, writes_enabled: false}]}, /unexpected rows/],
    [{status: 200, body: [{id: 1, automation_enabled: true, writes_enabled: false}]}, /is on/],
    [null, /unreadable/]
  ];
  for (const [result, state] of cases) {
    const verdict = confirmedOff(result, ["automation_enabled", "writes_enabled"]);
    assert.equal(verdict.off, false, JSON.stringify(result));
    assert.match(verdict.state, state);
  }
});

test("preflight fails when the safety settings are unreadable, empty, partial, or the market tables cannot be counted", async () => {
  const variants = [
    {settings: () => new Response(JSON.stringify({message: "permission denied"}), {status: 403, headers: {"content-type": "application/json"}})},
    {settings: () => new Response("[]", {status: 200, headers: {"content-type": "application/json"}})},
    {settings: () => new Response(JSON.stringify([{id: 1, automation_enabled: false}]), {status: 200, headers: {"content-type": "application/json"}})},
    {scheduler: () => new Response("[]", {status: 200, headers: {"content-type": "application/json"}})},
    {scheduler: () => new Response(JSON.stringify({message: "boom"}), {status: 500, headers: {"content-type": "application/json"}})},
    {tableStatus: 403}
  ];
  for (const variant of variants) {
    const fake = fakeStaging(Object.assign({deployed: false}, variant));
    const report = await preflight({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch}, ENV);
    assert.equal(report.ok, false, JSON.stringify(Object.keys(variant)));
    assert.equal(report.readyForRun, false);
  }
});

test("the run refuses before any competitor request when safety is unconfirmed or the function is not deployed", async () => {
  for (const variant of [
    {settings: () => new Response("[]", {status: 200, headers: {"content-type": "application/json"}})},
    {scheduler: () => new Response(JSON.stringify({message: "denied"}), {status: 401, headers: {"content-type": "application/json"}})},
    {tableStatus: 500},
    {deployed: false}
  ]) {
    const fake = fakeStaging(variant);
    const ctx = {base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch};
    await assert.rejects(run(ctx, ENV, buildManualRequest, async ms => fake.advance(ms)), /refusing: (safety state not confirmed|market-quotes is not confirmed deployed)/);
    assert.equal(fake.competitorCalls.length, 0, JSON.stringify(Object.keys(variant)));
  }
});

test("preflight before the deploy still passes with functionDeployed false, but is not ready for the run", async () => {
  const report = await preflight({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fakeStaging({deployed: false}).fetch}, ENV);
  assert.equal(report.ok, true);
  assert.equal(report.checks.functionDeployed, false);
  assert.equal(report.readyForRun, false);
  const deployed = await preflight({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fakeStaging().fetch}, ENV);
  assert.equal(deployed.readyForRun, true);
  assert.deepEqual(deployed.safetyState, {automation: "off", priceWrites: "off", scheduler: "off"});
});

test("a Task 4H function answer without the review list fails the Task 4I run", async () => {
  const fake = fakeStaging({olderFunction: true});
  const report = await run({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch}, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.equal(report.ok, false);
  assert.equal(report.problems.some(problem => /no Task 4I review list/.test(problem)), true);
  assert.equal(report.runs[0].reviewList, null);
});

/* ---- Task 4I: exact table counts ---- */

test("an exact table count is trusted only from a well-formed, consistent Content-Range", () => {
  const answer = (status, header, body) => ({status, body, headers: new Headers(header == null ? {} : {"content-range": header})});
  assert.deepEqual(parseExactCount(answer(200, "*/0", [])), {ok: true, rows: 0}, "a valid empty table");
  assert.deepEqual(parseExactCount(answer(206, "0-0/3", [{id: 1}])), {ok: true, rows: 3});
  assert.deepEqual(parseExactCount(answer(200, "0-0/1", [{id: 1}])), {ok: true, rows: 1});
  const refused = {
    "missing header": answer(200, null, []),
    "empty header": answer(200, "", []),
    "count not computed": answer(206, "0-0/*", [{id: 1}]),
    "empty, count not computed": answer(200, "*/*", []),
    "no total": answer(200, "0-0", [{id: 1}]),
    "non-numeric": answer(206, "0-0/three", [{id: 1}]),
    "negative": answer(206, "0-0/-3", [{id: 1}]),
    "decimal": answer(206, "0-0/3.5", [{id: 1}]),
    "hex": answer(206, "0-0/0x3", [{id: 1}]),
    "exponent": answer(206, "0-0/1e3", [{id: 1}]),
    "unit prefix": answer(206, "items 0-0/3", [{id: 1}]),
    "trailing junk": answer(206, "0-0/3; x", [{id: 1}]),
    "too many digits": answer(206, "0-0/9999999999999999", [{id: 1}]),
    "range past row 0": answer(206, "0-4/9", [{id: 1}]),
    "range not from 0": answer(206, "1-1/3", [{id: 1}]),
    "zero with a range": answer(200, "0-0/0", [{id: 1}]),
    "rows but empty body": answer(206, "0-0/3", []),
    "empty count but a row": answer(200, "*/0", [{id: 1}]),
    "star with rows": answer(200, "*/3", []),
    "body not a list": answer(206, "0-0/3", {id: 1}),
    "body is an error text": answer(200, "*/0", "oops"),
    "HTTP 401": answer(401, "*/0", []),
    "HTTP 500": answer(500, "*/0", []),
    "HTTP 204": answer(204, "*/0", []),
    "no answer": null
  };
  for (const [name, result] of Object.entries(refused)) assert.equal(parseExactCount(result).ok, false, name);
});

test("an untrustworthy table count fails the preflight and stops the run before any competitor request", async () => {
  const bad = [
    () => new Response("[]", {status: 200, headers: {"content-type": "application/json"}}),
    () => new Response("[]", {status: 200, headers: {"content-type": "application/json", "content-range": "0-0/*"}}),
    () => new Response("[]", {status: 200, headers: {"content-type": "application/json", "content-range": "garbage"}}),
    () => new Response("[]", {status: 206, headers: {"content-type": "application/json", "content-range": "0-0/5"}})
  ];
  for (const countAnswer of bad) {
    const pre = await preflight({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fakeStaging({countAnswer}).fetch}, ENV);
    assert.equal(pre.checks.marketTablesReadable, false);
    assert.equal(pre.ok, false);
    assert.equal(pre.readyForRun, false);
    assert.equal(pre.unreadableTables.length, 4);
    const fake = fakeStaging({countAnswer});
    await assert.rejects(run({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch}, ENV, buildManualRequest, async ms => fake.advance(ms)), /market tables unreadable/);
    assert.equal(fake.competitorCalls.length, 0);
  }
});

test("a table count that turns unreadable after the run fails the unchanged check", async () => {
  let snapshots = 0;
  const fake = fakeStaging({countAnswer: table => {
    if (table === "market_observations") snapshots += 1;
    return snapshots > 1 ? new Response("[]", {status: 200, headers: {"content-type": "application/json"}})
      : new Response("[]", {status: 200, headers: {"content-type": "application/json", "content-range": "*/0"}});
  }});
  const report = await run({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch}, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.equal(report.ok, false);
  assert.equal(report.unchanged, false);
  assert.equal(report.problems.some(problem => /market table counts could not be read afterwards/.test(problem)), true);
});

test("the run summary flags price advice on an unverified candidate (Task 4I)", () => {
  const stores = ["class", "najem", "phonefinity", "abedtahan", "gadgetlb", "bms"].map(id => ({id, name: id, status: "checked", requests: 1}));
  const body = {
    written: false, pricesChanged: 0, automationEnabled: false, writesEnabled: false, schedulerEnabled: false,
    requests: 6, coverage: {stores}, observations: [],
    recommendations: {rows: [{sku: "unit:u1", confidence: "review", eligible: true, target: 1}]},
    candidates: [{sku: "unit:u1", outcome: "review", exact: [], possible: [{store: "x", price: 1, target: 0.99}], rejected: []}]
  };
  const {problems} = summarizeRun("Apple", {status: 200, body}, false);
  assert.equal(problems.some(problem => /carries price advice/.test(problem)), true);
  assert.equal(problems.some(problem => /recommendation without an exact verified match/.test(problem)), true);
  assert.equal(problems.some(problem => /review list check failed/.test(problem)), true);
});

test("the run fails loudly if a price changes during the check", async () => {
  const fake = fakeStaging({tamper: true});
  const ctx = {base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch};
  const report = await run(ctx, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.equal(report.ok, false);
  assert.equal(report.problems.some(problem => /store_state/.test(problem)), true);
});

/* ---- Task 4I live follow-up: cooldown diagnostics ---- */

test("a slow first scan no longer uses up its own cooldown: the immediate repeat is refused", async () => {
  const fake = fakeStaging({scanMs: 4000});
  const report = await run({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch, now: fake.now}, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.equal(report.ok, true, JSON.stringify(report.problems));
  assert.equal(report.cooldown.status, "enforced");
  assert.equal(report.cooldown.firstScanMs >= 20000, true, "the first scan took " + report.cooldown.firstScanMs + " ms of fake time");
  assert.equal(report.cooldown.firstFunctionMs, report.cooldown.firstScanMs);
  assert.equal(report.cooldown.windowStartsAt, "check_end");
  assert.equal(report.cooldown.firstInstance, report.cooldown.repeatInstance);
});

test("a repeat answered by another instance is reported as the per-instance limit, not as enforced or as a failure", async () => {
  const fake = fakeStaging({separateInstances: true});
  const report = await run({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch: fake.fetch, now: fake.now}, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.equal(report.cooldown.status, "other_instance");
  assert.equal(report.cooldown.problem, false);
  assert.notEqual(report.cooldown.firstInstance, report.cooldown.repeatInstance);
  assert.equal(report.problems.some(problem => /cooldown/.test(problem)), false);
});

test("an older function's 200 repeat after a long scan is unverified, with the likely expiry spelled out", async () => {
  const fake = fakeStaging({scanMs: 4000});
  const inner = fake.fetch;
  const fetch = async (url, options) => {
    const response = await inner(url, options);
    if (!String(url).includes("/functions/v1/market-quotes") || options.method !== "POST" || response.status !== 429) {
      if (!String(url).includes("/functions/v1/market-quotes") || options.method !== "POST") return response;
      const body = await response.json();
      delete body.cooldown;
      return new Response(JSON.stringify(body), {status: response.status, headers: response.headers});
    }
    // Simulate the older function: its window had already run out, so the repeat ran.
    return new Response(JSON.stringify({ok: "repeat ran"}), {status: 200, headers: {"content-type": "application/json"}});
  };
  const report = await run({base: "https://" + STAGING_HOST, key: "sb_publishable_test", fetch, now: fake.now}, ENV, buildManualRequest, async ms => fake.advance(ms));
  assert.equal(report.cooldown.status, "unverified");
  assert.match(report.cooldown.detail, /no instance id/);
  assert.match(report.cooldown.detail, /most likely run out/);
  assert.equal(report.cooldown.windowStartsAt, "first check arrival (older function)");
  assert.equal(report.ok, false, "an unexplained cooldown result is never reported as fine");
});

test("cooldown verdicts follow the timing bounds and the instance ids, never a guess", () => {
  const ok = (instance, durationMs) => ({status: 200, body: {cooldown: {instance, startsAt: "check_end", durationMs}}});
  const t = {firstSentAt: 0, firstDoneAt: 15000, repeatSentAt: 15100};
  const v = (first, repeat, times) => classifyCooldown(Object.assign({first, repeat, windowMs: 20000}, t, times));
  assert.equal(v(ok("a", 14000), {status: 429, body: {cooldown: {instance: "a"}}}, {repeatDoneAt: 15200}).status, "enforced");
  const expired = v(ok("a", 14000), ok("a", 9000), {repeatSentAt: 36000, repeatDoneAt: 45500});
  assert.equal(expired.status, "window_expired");
  assert.equal(expired.problem, false);
  assert.equal(expired.windowElapsedAtRepeatMs.atLeast >= 20000, true);
  const failed = v(ok("a", 14000), ok("a", 9000), {repeatDoneAt: 24400});
  assert.equal(failed.status, "not_enforced");
  assert.equal(failed.problem, true);
  assert.equal(failed.windowElapsedAtRepeatMs.atMost < 20000, true);
  assert.equal(v(ok("a", 14000), ok("b", 9000), {repeatDoneAt: 24400}).status, "other_instance");
  const edge = v(ok("a", 14000), ok("a", 1000), {repeatSentAt: 15100, repeatDoneAt: 37000});
  assert.equal(edge.status, "unverified", "an upper bound past the window is too close to call");
  assert.match(edge.detail, /too close/);
  assert.equal(v(ok("a", 14000), {status: 500, body: {}}, {repeatDoneAt: 15300}).status, "unverified");
  assert.equal(v(ok("a", 14000), ok("a", 9000), {repeatDoneAt: undefined}).status, "unverified");
  for (const verdict of [expired, failed, edge]) assert.notEqual(verdict.status, "enforced");
});
