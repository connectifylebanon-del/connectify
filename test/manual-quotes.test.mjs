import {ROOT, CHROME, staffTool} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {execSync} from "node:child_process";
import {createRequire} from "node:module";
import {assessCatalogUrl, assessListingUrl, handleManualQuotes, MAX_CATALOG_REQUESTS} from "../supabase/functions/_shared/market-quotes.mjs";

const {chromium} = createRequire(import.meta.url)("playwright");
const root = ROOT;
const STAFF = "staff.token.value";
const catalog = [{
  sku: "unit:u1",
  kind: "phone",
  title: "iPhone 17 Pro Max",
  detail: "256GB, Silver, new, psim",
  price: 900,
  cost: 700,
  specs: {
    brand: "apple", model: "17promax", storage: 256, ram: null, condition: "new", sim: "psim", color: "silver",
    warrantyYears: 1, warrantyProvider: "apple", region: "us", activation: "inactive"
  }
}];

function staffRequest(body, token = STAFF, method = "POST") {
  return new Request("https://quotes.test/market-quotes", {
    method,
    headers: Object.assign({"content-type": "application/json"}, token ? {authorization: "Bearer " + token} : {}),
    body: method === "GET" || method === "OPTIONS" ? undefined : JSON.stringify(body)
  });
}

function deps(fetchImpl, verifyStaff = async () => true) {
  return {verifyStaff, fetchImpl, now: () => "2026-10-27T12:00:00.000Z", sleep: async () => {}, timeoutMs: 1000, limiter: new Map()};
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {status, headers: Object.assign({"content-type": "application/json"}, headers)});
}

test("the manual quote endpoint leaves the staging collector and checkout page untouched", () => {
  // market-check was later upgraded on purpose for the scan-only scheduler; its guarantees
  // (staging-only, listings only, no price writes) are tested in test/market-scan.test.mjs.
  // index.html later changed on purpose for the gift box hero and builder (owner request, Nov 2026);
  // its checkout guarantees are tested in test/gift-box.test.mjs and test/checkout-reliability.test.mjs.
  const edge = fs.readFileSync(root + "/supabase/functions/market-quotes/index.ts", "utf8");
  const logic = fs.readFileSync(root + "/supabase/functions/_shared/market-quotes.mjs", "utf8");
  assert.match(edge, /rpc\("is_staff"\)/);
  assert.equal(edge.includes("SERVICE_ROLE"), false);
  assert.equal(edge.includes("market_observations"), false);
  assert.equal(edge.includes(".insert("), false);
  assert.equal(edge.includes(".upsert("), false);
  assert.equal(edge.includes(".update("), false);
  assert.equal(logic.includes("createClient"), false);
  assert.equal(logic.includes(".insert("), false);
  assert.equal(logic.includes(".from("), false);
  assert.equal(logic.includes("variantDetails"), false);
  assert.match(fs.readFileSync(root + "/market/admin.js", "utf8") + fs.readFileSync(root + "/market/dashboard-ui.mjs", "utf8"), /Check competitor prices — Read only/);
});

test("anonymous, invalid, and non-staff callers are rejected before any catalog request", async () => {
  let fetches = 0;
  let checks = 0;
  const fetchImpl = async () => { fetches += 1; return jsonResponse([]); };
  const verifyStaff = async (token) => { checks += 1; return token === STAFF ? true : "invalid"; };
  const anonymous = await handleManualQuotes(staffRequest({queries: [{text: "iPhone 17 Pro Max"}]}, ""), deps(fetchImpl, verifyStaff));
  assert.equal(anonymous.status, 401);
  assert.equal(checks, 0);
  const malformed = await handleManualQuotes(staffRequest({queries: [{text: "iPhone 17 Pro Max"}]}, "not-a-jwt"), deps(fetchImpl, verifyStaff));
  assert.equal(malformed.status, 401);
  assert.equal(checks, 0);
  const outsider = await handleManualQuotes(staffRequest({queries: [{text: "iPhone 17 Pro Max"}]}, "other.token.value"), deps(fetchImpl, async () => false));
  assert.equal(outsider.status, 403);
  assert.equal(fetches, 0);
  const body = await outsider.json();
  assert.equal(body.written, false);
  assert.equal(body.requests, 0);
});

test("invalid requests and caller-supplied sources are refused", async () => {
  let fetches = 0;
  const fetchImpl = async () => { fetches += 1; return jsonResponse([]); };
  const box = deps(fetchImpl);
  assert.equal((await handleManualQuotes(new Request("https://quotes.test/market-quotes", {method: "GET"}), box)).status, 405);
  assert.equal((await handleManualQuotes(new Request("https://quotes.test/market-quotes", {method: "OPTIONS"}), box)).status, 204);
  const empty = await handleManualQuotes(staffRequest({}), box);
  assert.equal(empty.status, 400);
  const bad = await handleManualQuotes(staffRequest({queries: [], sources: [{endpoint: "https://evil.example/products.json"}]}), box);
  assert.equal(bad.status, 400);
  const injected = await handleManualQuotes(staffRequest({queries: [{text: "iPhone"}], observations: [{price: 1}]}), box);
  assert.equal(injected.status, 400);
  assert.equal(fetches, 0);
  assert.equal(assessCatalogUrl("http://classcellulars.com/wp-json/wc/store/v1/products").ok, false);
  assert.equal(assessCatalogUrl("https://user:pass@classcellulars.com/wp-json/wc/store/v1/products").ok, false);
  assert.equal(assessCatalogUrl("https://classcellulars.com.evil.example/products.json").ok, false);
  assert.equal(assessCatalogUrl("https://phonefinity.net/wp-json/wc/store/v1/products?search=iPhone%2017&per_page=10&page=1").ok, true);
  assert.equal(assessCatalogUrl("https://phonefinity.net/wp-json/wc/store/v1/products").ok, false);
});

test("catalog requests stay on the allowlist and stop at 12 including retries", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    assert.equal(init.redirect, "manual");
    assert.equal(new Headers(init.headers).get("authorization"), null);
    assert.equal(assessCatalogUrl(url).ok, true);
    return jsonResponse({message: "busy"}, 500);
  };
  const response = await handleManualQuotes(staffRequest({
    queries: Array.from({length: 12}, (_, index) => ({text: "iPhone 17 Pro Max " + index, brand: "apple"})),
    settings: {automationEnabled: true, writesEnabled: true, minMarginPct: 5}
  }), deps(fetchImpl));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(calls.length <= MAX_CATALOG_REQUESTS, true);
  assert.equal(calls.length, MAX_CATALOG_REQUESTS);
  assert.equal(body.requests <= MAX_CATALOG_REQUESTS, true);
  assert.equal(body.written, false);
  assert.equal(body.pricesChanged, 0);
  assert.equal(body.automationEnabled, false);
  assert.equal(body.writesEnabled, false);
  assert.equal(body.schedulerEnabled, false);
  assert.equal(body.recommendations.automationEnabled, false);
  assert.equal(body.coverage.requestsUsed, MAX_CATALOG_REQUESTS);
  assert.equal(body.coverage.stores.filter(row => row.status === "failed").length, 5);
});

test("missing competitor specifications are not invented and cannot become a verified price", async () => {
  const fetchImpl = async (url) => {
    const host = new URL(url).host;
    if (String(url).includes("suggest.json")) return jsonResponse({resources: {results: {products: []}}});
    return jsonResponse([{
      id: 7,
      name: "iPhone 17 Pro Max",
      type: "simple",
      permalink: "https://" + host + "/product/iphone-17-pro-max",
      is_in_stock: true,
      prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2}
    }]);
  };
  const response = await handleManualQuotes(staffRequest({
    queries: [{text: "iPhone 17 Pro Max", brand: "apple"}],
    catalog,
    settings: {minMarginPct: 5, automationEnabled: true, writesEnabled: true}
  }), deps(fetchImpl));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.observations.length > 0, true);
  for (const row of body.observations) {
    assert.equal(row.specs.color, null);
    assert.equal(row.specs.condition, null);
    assert.equal(row.specs.warrantyProvider, null);
    assert.equal(row.specs.activation, null);
    assert.equal(row.specs.region, null);
    if (row.url) assert.equal(assessListingUrl(row.url).ok, true);
  }
  const recommendation = body.recommendations.rows.find(row => row.sku === "unit:u1");
  assert.equal(recommendation.eligible, false);
  assert.match(recommendation.reason, /missing_/);
  assert.equal(recommendation.target, null);
  assert.equal(body.unmatched.some(row => row.sku === "unit:u1" && /missing_/.test(row.reason) && row.url.startsWith("https://")), true);
  assert.equal(body.skipped.some(row => row.reason === "brand_not_sold"), true);
  assert.equal(body.written, false);
});

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
    if (staffTool(req, res)) return;
      const url = new URL(req.url, "http://127.0.0.1");
      const name = decodeURIComponent(url.pathname);
      const file = name === "/" ? root + "/index.html" : path.join(root, name);
      if (!file.startsWith(root + "/") && file !== root + "/index.html") { res.writeHead(403); res.end(); return; }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, {"content-type": file.endsWith(".html") ? "text/html" : "text/javascript"});
        res.end(data);
      });
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function cors(req) {
  return {
    "access-control-allow-origin": req.headers().origin || "*",
    "access-control-allow-headers": req.headers()["access-control-request-headers"] || "*",
    "access-control-allow-methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
    "content-type": "application/json"
  };
}

test("legacy production schema can check competitor prices without writes and still check out", async () => {
  const units = [{id: "u-stage-1", m: "17promax", c: "Silver", st: 256, cond: "new", sim: "psim", qty: 2, p: 900, bat: 0, note: "staging-synthetic", photos: []}];
  const calls = [];
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]});
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => sessionStorage.setItem("cx-splash", "1"));
    await context.route("**/*supabase.co/**", async route => {
      const req = route.request();
      const url = req.url();
      if (req.method() === "OPTIONS") return route.fulfill({status: 204, headers: cors(req), body: ""});
      calls.push(req.method() + " " + url);
      if (url.includes("/functions/v1/market-quotes")) {
        assert.equal(req.method(), "POST");
        return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify({
          written: false, requests: 1, pricesChanged: 0, automationEnabled: false, writesEnabled: false, schedulerEnabled: false,
          checkedAt: "2026-10-27T12:00:00.000Z", models: ["iPhone 17 Pro Max"],
          coverage: {requestsUsed: 1, requestCap: 12, stores: [{id: "phonefinity", name: "Phonefinity", status: "checked", requests: 1, observations: 0, reason: ""}]},
          observations: [], errors: [], checked: [], skipped: [],
          recommendations: {rows: [{sku: "unit:u-stage-1", title: "iPhone 17 Pro Max", detail: "256GB, Silver", current: 900, store: "", url: "", observed: null, target: null, eligibility: "Needs verification", reason: "missing_color", confidence: "review"}]},
          unmatched: [{sku: "unit:u-stage-1", title: "iPhone 17 Pro Max", store: "Phonefinity", url: "https://phonefinity.net/product/iphone-17-pro-max", reason: "Needs review: missing_color, missing_condition. Missing details are not assumed."}],
          candidates: [{sku: "unit:u-stage-1", title: "iPhone 17 Pro Max", detail: "256GB, Silver", current: 900, outcome: "none", summary: "No relevant listing was verified.",
            recommendation: null, exact: [], possible: [], rejected: [], more: {exact: 0, possible: 0, rejected: 0}}]
        })});
      }
      if (url.includes("/store_state")) {
        const select = new URL(url).searchParams.get("select") || "";
        if (req.method() === "GET" && select.includes("revision")) {
          return route.fulfill({status: 400, headers: cors(req), body: JSON.stringify({code: "42703", message: "column store_state.revision does not exist"})});
        }
        if (req.method() === "GET") return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify([{key: "units", data: units}, {key: "ph", data: {}}])});
        return route.fulfill({status: 409, headers: cors(req), body: JSON.stringify({message: "legacy schema refused a revision write"})});
      }
      if (req.method() === "POST" && url.includes("/orders")) return route.fulfill({status: 201, headers: cors(req), body: "[]"});
      if (url.includes("/market_") || url.includes("/rpc/")) {
        return route.fulfill({status: 404, headers: cors(req), body: JSON.stringify({code: "PGRST205", message: "Could not find the table 'public.market_settings' in the schema cache"})});
      }
      return route.fulfill({status: 200, headers: cors(req), body: req.method() === "GET" ? "[]" : "{}"});
    });
    const page = await context.newPage({viewport: {width: 1280, height: 900}});
    await page.goto("http://127.0.0.1:" + server.address().port + "/", {waitUntil: "domcontentloaded", timeout: 60000});
    await page.waitForFunction(() => window.LIVE && LIVE.ready && DB.units.some(unit => unit.id === "u-stage-1" && unit.p === 900), null, {timeout: 60000});
    await page.evaluate(async () => { const splash = document.querySelector("#splash"); if (splash) splash.remove(); await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true; setAdmin(true); go("market"); });
    await page.waitForFunction(() => {
      const notes = [...document.querySelectorAll(".mktnote")].map(node => node.textContent).join("\n");
      const button = document.querySelector("#marketCheckPrices");
      return /not installed/.test(notes) && button && !button.disabled;
    }, null, {timeout: 20000});
    assert.equal(await page.locator("#marketApprove").isDisabled(), true);
    assert.equal(await page.locator("#marketApply").isDisabled(), true);
    assert.equal(await page.locator("#marketRefresh").isDisabled(), true);
    const before = calls.length;
    await page.click("#marketCheckPrices");
    await page.waitForSelector("#marketUnmatched a");
    const link = await page.locator("#marketUnmatched a").getAttribute("href");
    const reason = await page.locator("#marketUnmatched").innerText();
    assert.equal(link, "https://phonefinity.net/product/iphone-17-pro-max");
    assert.match(reason, /colour not stated/);
    assert.match(await page.locator("body").innerText(), /No price, stock, or order was changed/);
    assert.equal(calls.slice(before).some(call => call.includes("/functions/v1/market-quotes")), true);
    assert.equal(calls.slice(before).some(call => call.includes("/rpc/") || call.includes("/market_") || (call.startsWith("POST") && call.includes("/store_state")) || call.startsWith("PATCH")), false);
    assert.equal(await page.evaluate(() => DB.units.find(unit => unit.id === "u-stage-1").p), 900);

    await page.evaluate(() => {
      setAdmin(false);
      openPhone("17promax", "Silver");
      document.querySelector("#pvAdd").click();
      cxNav("/checkout");
      document.querySelector("#oName").value = "Karim";
      document.querySelector("#oPhone").value = "70 123 456";
      const area = document.querySelector("#oArea");
      if (![...area.options].some(option => option.value === "Beirut")) area.innerHTML = '<option value="Beirut">Beirut</option>';
      area.value = "Beirut";
      document.querySelector("#oAddr").value = "Hamra street building 4";
    });
    await page.click("#checkout");
    await page.waitForFunction(() => document.querySelector("#waModal").classList.contains("on"), null, {timeout: 20000});
    const receipt = await page.evaluate(() => document.querySelector("#bubble").textContent);
    assert.match(receipt, /\$900/);
    assert.match(receipt, /CONNECTIFY — NEW ORDER/);
    assert.equal(calls.filter(call => call.startsWith("POST") && call.includes("/orders")).length, 1);
    assert.equal(calls.some(call => call.startsWith("PATCH")), false);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
