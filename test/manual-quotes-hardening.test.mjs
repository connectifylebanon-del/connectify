/* Task 4H regression tests for the read-only competitor check (Node only, no browser, no network). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {ROOT} from "./env.mjs";
import {
  assessCatalogUrl, assessListingUrl, corsHeaders, handleManualQuotes,
  MAX_BODY_BYTES, MAX_CATALOG_REQUESTS, MAX_CATALOG_ROWS, QUOTE_SOURCES
} from "../supabase/functions/_shared/market-quotes.mjs";
import {SOURCES as CANONICAL} from "../supabase/functions/_shared/market-sources.mjs";
import {SOURCES as BROWSER_SOURCES} from "../market/sources.mjs";
import {
  availablePhoneItems, buildManualRequest, describeFailure, quoteModels, validateReport
} from "../market/manual-quotes.mjs";

const STAFF = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzdGFmZi0xIn0.sig";
const OTHER_STAFF = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzdGFmZi0yIn0.sig";

function request(body, extra = {}) {
  const headers = Object.assign({"content-type": "application/json", authorization: "Bearer " + (extra.token || STAFF)}, extra.headers || {});
  return new Request("https://quotes.test/market-quotes", {method: extra.method || "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body)});
}

function deps(fetchImpl, extra = {}) {
  return Object.assign({
    verifyStaff: async () => true,
    fetchImpl,
    now: () => "2026-10-31T08:00:00.000Z",
    sleep: async () => {},
    timeoutMs: 1000,
    limiter: new Map()
  }, extra);
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {status, headers: Object.assign({"content-type": "application/json"}, headers)});
}

const okCatalogFetch = async (url) => String(url).includes("suggest.json")
  ? jsonResponse({resources: {results: {products: []}}})
  : jsonResponse([]);

const APPLE = [{text: "iPhone 17 Pro Max", brand: "apple"}, {text: "iPhone 18 Pro Max", brand: "apple"}];

test("outer guard allows only the documented catalog endpoints", () => {
  const allowed = [
    "https://classcellulars.com/wp-json/wc/store/v1/products?search=iPhone%2017%20Pro%20Max&per_page=10&page=1",
    "https://najemstarcall.com/wp-json/wc/store/v1/products?search=Galaxy%20S26",
    "https://phonefinity.net/wp-json/wc/store/v1/products?search=iPhone&per_page=20&page=3",
    "https://abedtahan.com/search/suggest.json?q=iPhone%2017&resources%5Btype%5D=product&resources%5Blimit%5D=10",
    "https://gadgetlb.com/search/suggest.json?q=iPhone",
    "https://lb.bmsmena.com/products/sm-s948b.js",
    "https://abedtahan.com/products/iphone-17-pro-max-256gb-esim-deep-blue.js"
  ];
  for (const url of allowed) assert.equal(assessCatalogUrl(url).ok, true, url);
  const refused = [
    "http://classcellulars.com/wp-json/wc/store/v1/products?search=x",
    "https://user:pass@classcellulars.com/wp-json/wc/store/v1/products?search=x",
    "https://classcellulars.com:8443/wp-json/wc/store/v1/products?search=x",
    "https://classcellulars.com.evil.example/wp-json/wc/store/v1/products?search=x",
    "https://evil.example/wp-json/wc/store/v1/products?search=x",
    "https://127.0.0.1/products/x.js",
    "https://classcellulars.com/wp-json/wc/store/v1/products",
    "https://classcellulars.com/wp-json/wc/store/v1/products/123?search=x",
    "https://classcellulars.com/wp-json/wc/store/v1/products?search=x&type=variation&parent=5",
    "https://classcellulars.com/wp-json/wc/store/v1/products?search=x&search=y",
    "https://classcellulars.com/wp-json/wc/store/v1/products?search=x&per_page=500",
    "https://classcellulars.com/wp-json/wc/store/v1/products?search=x#frag",
    "https://classcellulars.com/wp-admin/admin-ajax.php?search=x",
    "https://classcellulars.com/wp-json/wc/store/v1/../../wp/v2/users?search=x",
    "https://classcellulars.com/wp-json/wc/store/v1/%2e%2e/products?search=x",
    "https://classcellulars.com//wp-json/wc/store/v1/products?search=x",
    "https://abedtahan.com/products.json?limit=250",
    "https://abedtahan.com/search/suggest.json",
    "https://abedtahan.com/search/suggest.json?q=x&resources%5Btype%5D=article",
    "https://abedtahan.com/search/suggest.json?q=x&callback=steal",
    "https://abedtahan.com/products/bad_handle!.js",
    "https://abedtahan.com/products/-leading-dash.js",
    "https://abedtahan.com/products/.js",
    "https://abedtahan.com/products/iphone.js?view=raw",
    "https://abedtahan.com/products/iphone",
    "https://abedtahan.com/account/login",
    "https://phonefinity.net/products/iphone.js",
    "javascript:alert(1)",
    "data:text/plain,hi",
    "",
    null,
    {toString: () => "https://abedtahan.com/products/x.js"}
  ];
  for (const url of refused) assert.equal(assessCatalogUrl(url).ok, false, String(url));
  assert.equal(assessListingUrl("https://phonefinity.net/products/apple-iphone-17-pro-max/").ok, true);
  assert.equal(assessListingUrl("https://evil.example/products/x").ok, false);
  assert.equal(assessListingUrl("http://phonefinity.net/products/x").ok, false);
});

test("redirects are refused by the outer guard and reported as blocked", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, "manual");
    assert.equal(init.credentials, "omit");
    if (url.includes("classcellulars.com")) return new Response(null, {status: 302, headers: {location: "https://evil.example/"}});
    return okCatalogFetch(url);
  };
  const response = await handleManualQuotes(request({queries: [APPLE[0]]}), deps(fetchImpl));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(calls.some(url => url.includes("evil.example")), false);
  const store = body.coverage.stores.find(row => row.id === "class");
  assert.equal(store.status, "blocked");
  assert.equal(store.reason, "redirect refused");
  assert.equal(body.written, false);
});

test("the budget is shared fairly: every Apple store is reached for two models", async () => {
  const hosts = {};
  const fetchImpl = async (url) => {
    const host = new URL(url).host;
    hosts[host] = (hosts[host] || 0) + 1;
    return okCatalogFetch(url);
  };
  const response = await handleManualQuotes(request({queries: APPLE}), deps(fetchImpl));
  const body = await response.json();
  assert.equal(response.status, 200);
  const total = Object.values(hosts).reduce((a, b) => a + b, 0);
  assert.equal(total, body.requests);
  assert.equal(total <= MAX_CATALOG_REQUESTS, true);
  for (const id of ["class", "najem", "phonefinity", "abedtahan", "gadgetlb"]) {
    const store = body.coverage.stores.find(row => row.id === id);
    assert.equal(store.status, "checked", id);
    assert.equal(store.requests >= 2, true, id);
  }
  const bms = body.coverage.stores.find(row => row.id === "bms");
  assert.equal(bms.status, "skipped");
  assert.equal(bms.requests, 0);
  assert.deepEqual(body.models, ["iPhone 17 Pro Max", "iPhone 18 Pro Max"]);
});

test("a failing first store cannot use up the budget; retries count", async () => {
  const hosts = {};
  const fetchImpl = async (url) => {
    const host = new URL(url).host;
    hosts[host] = (hosts[host] || 0) + 1;
    if (host === "classcellulars.com") return new Response("<html>challenge</html>", {status: 200, headers: {"content-type": "text/html"}});
    return okCatalogFetch(url);
  };
  const response = await handleManualQuotes(request({queries: [APPLE[0], {text: "Galaxy S26 Ultra", brand: "samsung"}]}), deps(fetchImpl));
  const body = await response.json();
  const total = Object.values(hosts).reduce((a, b) => a + b, 0);
  assert.equal(total, body.requests);
  assert.equal(total <= MAX_CATALOG_REQUESTS, true);
  assert.equal(hosts["classcellulars.com"] <= 3, true);
  const status = Object.fromEntries(body.coverage.stores.map(row => [row.id, row.status]));
  assert.equal(status.class, "blocked");
  assert.equal(status.bms, "checked");
  for (const id of ["najem", "phonefinity", "abedtahan", "gadgetlb"]) assert.equal(status[id], "checked", id);
});

test("every HTTP attempt, retries included, stops at the cap; stores never tried are reported", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return jsonResponse({message: "busy"}, 500); };
  const response = await handleManualQuotes(request({queries: [...APPLE, {text: "iPhone Air", brand: "apple"}]}), deps(fetchImpl));
  const body = await response.json();
  assert.equal(calls, MAX_CATALOG_REQUESTS);
  assert.equal(body.requests, MAX_CATALOG_REQUESTS);
  assert.equal(body.models.length, 2);
  assert.equal(body.coverage.stores.every(row => ["failed", "skipped", "not_reached"].includes(row.status)), true);
  const timeouts = async (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), {name: "AbortError"})));
  });
  const slow = await handleManualQuotes(request({queries: [APPLE[0]]}), deps(timeouts, {timeoutMs: 5}));
  const slowBody = await slow.json();
  assert.equal(slowBody.requests <= MAX_CATALOG_REQUESTS, true);
  assert.equal(slowBody.coverage.stores.find(row => row.id === "class").reason, "timeout");
});

test("oversized bodies, too many rows, unknown keys, and wrong content types are refused before any catalog request", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return jsonResponse([]); };
  const huge = JSON.stringify({queries: [APPLE[0]], catalog: [{sku: "x", title: "y", detail: "z".repeat(MAX_BODY_BYTES)}]});
  assert.equal((await handleManualQuotes(request(huge), deps(fetchImpl))).status, 413);
  const lying = new Request("https://quotes.test/market-quotes", {method: "POST", headers: {"content-type": "application/json", authorization: "Bearer " + STAFF, "content-length": "10"}, body: huge});
  assert.equal((await handleManualQuotes(lying, deps(fetchImpl))).status, 413);
  const rows = Array.from({length: MAX_CATALOG_ROWS + 1}, (_, index) => ({sku: "unit:" + index, title: "iPhone 17 Pro Max"}));
  assert.equal((await handleManualQuotes(request({queries: [APPLE[0]], catalog: rows}), deps(fetchImpl))).status, 413);
  for (const key of ["sources", "endpoint", "url", "observations", "recommendations", "fetch", "maxRequests", "allowedOrigins"]) {
    assert.equal((await handleManualQuotes(request({queries: [APPLE[0]], [key]: 1}), deps(fetchImpl))).status, 400, key);
  }
  const text = new Request("https://quotes.test/market-quotes", {method: "POST", headers: {"content-type": "text/plain", authorization: "Bearer " + STAFF}, body: "{}"});
  assert.equal((await handleManualQuotes(text, deps(fetchImpl))).status, 415);
  assert.equal(calls, 0);
});

test("CORS answers only the storefront origin; staff check outages are 503, not 403", async () => {
  const allowed = corsHeaders("https://connectifystore.vercel.app");
  assert.equal(allowed["access-control-allow-origin"], "https://connectifystore.vercel.app");
  assert.equal(corsHeaders("https://evil.example")["access-control-allow-origin"], undefined);
  assert.equal(corsHeaders("")["access-control-allow-origin"], undefined);
  const evil = await handleManualQuotes(request({queries: [APPLE[0]]}, {headers: {origin: "https://evil.example"}}), deps(okCatalogFetch));
  assert.equal(evil.status, 403);
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
  const preflight = await handleManualQuotes(new Request("https://quotes.test/market-quotes", {method: "OPTIONS", headers: {origin: "https://connectifystore.vercel.app"}}), deps(okCatalogFetch));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://connectifystore.vercel.app");
  const own = await handleManualQuotes(request({queries: [APPLE[0]]}, {headers: {origin: "https://connectifystore.vercel.app"}}), deps(okCatalogFetch));
  assert.equal(own.status, 200);
  assert.equal(own.headers.get("access-control-allow-origin"), "https://connectifystore.vercel.app");
  const down = await handleManualQuotes(request({queries: [APPLE[0]]}), deps(okCatalogFetch, {verifyStaff: async () => "unavailable"}));
  assert.equal(down.status, 503);
  const thrown = await handleManualQuotes(request({queries: [APPLE[0]]}), deps(okCatalogFetch, {verifyStaff: async () => { throw new Error("db down"); }}));
  assert.equal(thrown.status, 503);
  const odd = await handleManualQuotes(request({queries: [APPLE[0]]}), deps(okCatalogFetch, {verifyStaff: async () => "yes"}));
  assert.equal(odd.status, 403);
});

test("each staff member has a short cooldown between checks", async () => {
  const limiter = new Map();
  let clock = 1000000;
  const box = deps(okCatalogFetch, {limiter, nowMs: () => clock});
  assert.equal((await handleManualQuotes(request({queries: [APPLE[0]]}), box)).status, 200);
  const again = await handleManualQuotes(request({queries: [APPLE[0]]}), box);
  assert.equal(again.status, 429);
  assert.equal(Number(again.headers.get("retry-after")) > 0, true);
  assert.equal((await handleManualQuotes(request({queries: [APPLE[0]]}, {token: OTHER_STAFF}), box)).status, 200);
  clock += 21000;
  assert.equal((await handleManualQuotes(request({queries: [APPLE[0]]}), box)).status, 200);
});

test("one canonical source list, bundled inside supabase/functions", () => {
  assert.deepEqual(BROWSER_SOURCES, CANONICAL);
  assert.deepEqual(QUOTE_SOURCES, CANONICAL);
  // market-check no longer keeps its own copy: it scans through the shared hardened pipeline.
  const checkSource = fs.readFileSync(path.join(ROOT, "supabase/functions/market-check/index.ts"), "utf8");
  assert.equal(/const SOURCES = \[/.test(checkSource), false, "no inline source list");
  assert.match(checkSource, /from "\.\.\/_shared\/market-scan\.mjs"/);
  const functionsDir = path.join(ROOT, "supabase/functions");
  const seen = new Set();
  const walk = file => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = fs.readFileSync(file, "utf8");
    for (const match of text.matchAll(/(?:import|export)\s[^;]*?from\s+["']([^"']+)["']/g)) {
      const spec = match[1];
      if (/^(npm:|https:\/\/esm\.sh\/)/.test(spec)) continue;
      assert.equal(spec.startsWith("."), true, file + " imports " + spec);
      const target = path.resolve(path.dirname(file), spec);
      assert.equal(target.startsWith(functionsDir + path.sep), true, file + " imports outside supabase/functions: " + spec);
      walk(target);
    }
  };
  walk(path.join(functionsDir, "market-quotes/index.ts"));
  walk(path.join(functionsDir, "market-check/index.ts"));
  assert.equal(seen.size >= 7, true);
  const edge = fs.readFileSync(path.join(functionsDir, "market-quotes/index.ts"), "utf8");
  assert.match(edge, /npm:@supabase\/supabase-js@\d+\.\d+\.\d+"/);
});

function bigCatalog() {
  const items = [];
  for (let index = 0; index < 23; index++) {
    items.push({sku: "unit:u" + index, kind: "phone", title: ["iPhone 17 Pro Max", "iPhone 18 Pro Max", "iPhone 14 Pro", "Galaxy S26 Ultra"][index % 4], detail: "256GB, Black, new, psim",
      price: 1000 + index, cost: 900, available: index !== 5, specs: {brand: index % 4 === 3 ? "samsung" : "apple", model: "x", storage: 256, ram: null, condition: "new", sim: "psim", color: "black"}});
  }
  for (let index = 0; index < 5111; index++) {
    items.push({sku: "ph:p" + index + ":0", kind: "ph", title: "Accessory " + index, detail: "Variant " + index, price: 20, cost: null, available: index % 7 === 0 && false, specs: {brand: null}});
  }
  items.push({sku: "ph:cx58:1", kind: "ph", title: "Galaxy A17", detail: "128gb, 6gb Ram, New, Black", price: 246, cost: null, available: true, specs: {brand: "samsung", storage: 128}});
  return items;
}

test("the manual request is compact, in-stock only, and never invents specifications", () => {
  const items = bigCatalog();
  const everything = JSON.stringify({queries: [], catalog: items.map(item => Object.assign({}, item, {available: undefined})), settings: {}});
  assert.equal(Buffer.byteLength(everything) > MAX_BODY_BYTES, true);
  assert.equal(availablePhoneItems(items).length, 23);
  assert.deepEqual(quoteModels(items).map(model => model.text), ["iPhone 17 Pro Max", "iPhone 18 Pro Max", "iPhone 14 Pro", "Galaxy S26 Ultra", "Galaxy A17"]);
  const first = buildManualRequest(items, {cursor: 0, settings: {minMarginPct: 5}});
  assert.equal(first.ok, true);
  assert.equal(first.bytes < MAX_BODY_BYTES, true);
  assert.equal(first.bytes < 10000, true);
  assert.deepEqual(first.models, ["iPhone 17 Pro Max", "iPhone 18 Pro Max"]);
  assert.equal(first.body.catalog.every(row => first.models.includes(row.title)), true);
  assert.equal(first.body.catalog.some(row => row.sku === "unit:u5"), false);
  assert.equal(first.body.catalog.every(row => row.ref === undefined && row.available === undefined), true);
  const row = first.body.catalog[0];
  assert.equal(row.specs.warrantyProvider, null);
  assert.equal(row.specs.activation, null);
  assert.equal(row.specs.region, null);
  assert.equal(first.body.settings.automationEnabled, false);
  assert.equal(first.body.settings.writesEnabled, false);
  const second = buildManualRequest(items, {cursor: first.nextCursor});
  assert.deepEqual(second.models, ["iPhone 14 Pro", "Galaxy S26 Ultra"]);
  const third = buildManualRequest(items, {cursor: second.nextCursor});
  assert.deepEqual(third.models, ["Galaxy A17", "iPhone 17 Pro Max"]);
  const picked = buildManualRequest(items, {selection: "Galaxy A17", cursor: 3});
  assert.deepEqual(picked.models, ["Galaxy A17"]);
  assert.equal(picked.nextCursor, 3);
  assert.equal(picked.body.queries[0].brand, "samsung");
  assert.equal(buildManualRequest([], {}).ok, false);
});

test("only a complete, read-only report is accepted; failures read plainly", () => {
  const good = {
    checkedAt: "2026-10-31T08:00:00.000Z", written: false, pricesChanged: 0, automationEnabled: false, writesEnabled: false, schedulerEnabled: false,
    observations: [], errors: [], skipped: [], checked: [], unmatched: [], recommendations: {rows: []},
    coverage: {stores: [{id: "class", status: "checked"}], requestsUsed: 1, requestCap: 12},
    candidates: []
  };
  assert.equal(validateReport(good), "");
  const taskFourH = Object.assign({}, good);
  delete taskFourH.candidates;
  assert.match(validateReport(taskFourH), /review-list check \(no review list\)/, "a Task 4H answer is refused");
  for (const broken of [null, [], "x", Object.assign({}, good, {written: true}), Object.assign({}, good, {pricesChanged: 1}), Object.assign({}, good, {checkedAt: ""}),
    Object.assign({}, good, {recommendations: null}), Object.assign({}, good, {coverage: null}), Object.assign({}, good, {observations: null}),
    Object.assign({}, good, {coverage: {stores: [{status: "weird"}]}}), Object.assign({}, good, {writesEnabled: true})]) {
    assert.notEqual(validateReport(broken), "");
  }
  assert.match(describeFailure({status: 401}), /sign-in/);
  assert.match(describeFailure({status: 403}), /Only staff/);
  assert.match(describeFailure({status: 429, body: {error: "Please wait 12 seconds before the next check."}}), /12 seconds/);
  assert.match(describeFailure({status: 404}), /not deployed/);
  assert.match(describeFailure({status: 502}), /failed/);
  assert.match(describeFailure({network: true}), /could not be reached/);
  assert.match(describeFailure({timeout: true}), /too long/);
});
