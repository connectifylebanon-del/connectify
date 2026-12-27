/* Task 4H browser regression tests for the admin side of the read-only competitor check.
   They load the real index.html with the full Connectify catalog. Supabase is mocked; nothing leaves the machine. */
import {CHROME, ROOT, loadPlaywright, staffTool} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {MAX_BODY_BYTES} from "../supabase/functions/_shared/market-quotes.mjs";

const {chromium} = loadPlaywright();

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
    if (staffTool(req, res)) return;
      const url = new URL(req.url, "http://127.0.0.1");
      const name = decodeURIComponent(url.pathname);
      const file = name === "/" ? path.join(ROOT, "index.html") : path.join(ROOT, name);
      if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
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

/* A complete Task 4I review entry. With an exact candidate when the row carries a target. */
function reviewEntry(sku, title, exactPrice) {
  const exact = exactPrice ? [{
    tier: "exact", store: "Phonefinity", storeId: "phonefinity", name: title, price: exactPrice, currency: "USD", priceKind: "variant",
    priceNote: "Verified listing price", listed: null, url: "https://phonefinity.net/products/apple-iphone-17-pro-max/", checkedAt: "2026-10-31T08:00:00.000Z",
    stock: "in_stock", verified: [], stated: [], missing: [], ours: [], conflicts: [], status: "ok",
    reason: "Exact verified match: every required detail is stated and equal, it is in stock, and the link is the store's own product page."
  }] : [];
  return {sku, title, detail: "", current: null, outcome: exact.length ? "exact" : "none", summary: exact.length ? "An exact verified match was found." : "No relevant listing was verified.",
    recommendation: null, exact, possible: [], rejected: [], more: {exact: 0, possible: 0, rejected: 0}};
}

function report(overrides = {}) {
  const rows = overrides.recommendations ? overrides.recommendations.rows : null;
  if (rows && !overrides.candidates) overrides = Object.assign({}, overrides, {candidates: rows.map(row => reviewEntry(row.sku, row.title, row.target != null ? row.observed : 0))});
  return Object.assign({
    checkedAt: "2026-10-31T08:00:00.000Z", models: ["iPhone 17 Pro Max"], requests: 3, requestCap: 12,
    coverage: {requestsUsed: 3, requestCap: 12, stores: [
      {id: "class", name: "Class Cellulars", status: "blocked", requests: 1, observations: 0, reason: "answered with a non-catalog page"},
      {id: "phonefinity", name: "Phonefinity", status: "checked", requests: 1, observations: 1, reason: ""},
      {id: "bms", name: "BMS", status: "skipped", requests: 0, observations: 0, reason: "brand_not_sold"}
    ]},
    observations: [{store: "Phonefinity", name: "Apple iPhone 17 Pro Max", price: 999, currency: "USD", url: "https://phonefinity.net/products/apple-iphone-17-pro-max/", available: true, checkedAt: "2026-10-31T08:00:00.000Z", specs: {}}],
    errors: [], skipped: [], checked: [], unmatched: [],
    recommendations: {rows: [{sku: "unit:u1", title: "iPhone 17 Pro Max", detail: "256GB, Silver", current: 1462, store: "Phonefinity", url: "https://phonefinity.net/products/apple-iphone-17-pro-max/", observed: 999, target: 997, eligibility: "Simulation only", reason: "manual check"}]},
    candidates: [reviewEntry("unit:u1", "iPhone 17 Pro Max", 999)],
    written: false, pricesChanged: 0, automationEnabled: false, writesEnabled: false, schedulerEnabled: false
  }, overrides);
}

async function openAdmin({installed, settingsDelayMs = 0, quoteHandler}) {
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]});
  const context = await browser.newContext();
  const calls = [];
  const quoteBodies = [];
  await context.addInitScript(() => {
    sessionStorage.setItem("cx-splash", "1");
    const realNow = Date.now.bind(Date);
    let skew = 0;
    Date.now = () => realNow() + skew;
    window.__skewClock = ms => { skew += ms; };
  });
  await context.route(/fonts\.googleapis|fonts\.gstatic|cdn\.shopify|google\.com/, route => route.abort());
  await context.route("**/*supabase.co/**", async route => {
    const req = route.request();
    const url = req.url();
    if (req.method() === "OPTIONS") return route.fulfill({status: 204, headers: cors(req), body: ""});
    calls.push(req.method() + " " + url);
    if (url.includes("/functions/v1/market-quotes")) {
      const text = req.postData() || "";
      quoteBodies.push(text);
      return quoteHandler(route, req, JSON.parse(text || "{}"), quoteBodies.length);
    }
    if (url.includes("/store_state")) {
      const select = new URL(url).searchParams.get("select") || "";
      if (req.method() === "GET" && select.includes("revision")) return route.fulfill({status: 400, headers: cors(req), body: JSON.stringify({code: "42703", message: "column store_state.revision does not exist"})});
      if (req.method() === "GET") return route.fulfill({status: 200, headers: cors(req), body: "[]"});
      return route.fulfill({status: 409, headers: cors(req), body: JSON.stringify({message: "write refused in test"})});
    }
    if (url.includes("/market_") || url.includes("/rpc/")) {
      if (!installed) return route.fulfill({status: 404, headers: cors(req), body: JSON.stringify({code: "PGRST205", message: "Could not find the table 'public.market_settings' in the schema cache"})});
      if (req.method() !== "GET") return route.fulfill({status: 403, headers: cors(req), body: JSON.stringify({message: "writes are not allowed in this test"})});
      if (url.includes("/market_settings")) {
        if (settingsDelayMs) await new Promise(resolve => setTimeout(resolve, settingsDelayMs));
        return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify({automation_enabled: false, writes_enabled: false, min_margin_pct: 5, lbp_per_usd: null, lbp_rate_verified: false})});
      }
      if (url.includes("/market_observations")) {
        return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify([{store: "Abed Tahan", name: "iPhone 17 Pro Max 256GB (Sim + Esim) Silver", price: 1549, currency: "USD", url: "https://abedtahan.com/products/iphone-17-pro-max-256gb-sim-esim-silver", available: true, checked_at: "2026-10-30T08:00:00.000Z", specs: {}, status: "ok", error: ""}])});
      }
      return route.fulfill({status: 200, headers: cors(req), body: "[]"});
    }
    return route.fulfill({status: 200, headers: cors(req), body: req.method() === "GET" ? "[]" : "{}"});
  });
  const page = await context.newPage({viewport: {width: 1280, height: 900}});
  await page.goto("http://127.0.0.1:" + server.address().port + "/", {waitUntil: "domcontentloaded", timeout: 60000});
  await page.waitForFunction(() => window.LIVE && LIVE.ready && DB.units.length > 0, null, {timeout: 60000});
  await page.evaluate(async () => { const splash = document.querySelector("#splash"); if (splash) splash.remove(); await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true; setAdmin(true); go("market"); });
  await page.waitForFunction(() => typeof window.CX_MARKET_MANUAL_REQUEST === "function", null, {timeout: 60000});   // the tool is fetched once staff sign in
  async function close() {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
  return {page, calls, quoteBodies, close};
}

/* the shop asks which used phones a confirmed order holds: one plain read, not a price tool action */
const heldRead = call => /^GET .*\/rpc\/held_phones$/.test(call), toolRpc = call => call.includes("/rpc/") && !heldRead(call);
const writeCall = call => toolRpc(call) || (call.includes("/market_") && !call.startsWith("GET")) || (call.includes("/store_state") && !call.startsWith("GET")) || call.startsWith("PATCH") || call.startsWith("DELETE");

test("the real catalog produces a compact request far below the server limit", async () => {
  const run = await openAdmin({installed: false, quoteHandler: (route, req) => route.fulfill({status: 200, headers: cors(req), body: JSON.stringify(report())})});
  try {
    const fallback = await run.page.evaluate(() => {
      let variants = 0;
      const full = [];
      DB.units.forEach(unit => full.push({sku: "unit:" + unit.id, kind: "phone", title: unit.m, detail: [unit.st, unit.c, unit.cond, unit.sim].join(", "), price: unit.p, cost: null, specs: {}}));
      PHI.forEach(product => (product.vars || []).forEach((variant, index) => { variants += 1; full.push({sku: "ph:" + product.id + ":" + index, kind: "ph", title: product.name, detail: variant.t || "", price: variant.p || null, cost: null, specs: {}}); }));
      return {variants, units: DB.units.length, inStock: DB.units.filter(unit => unit.qty > 0).length, fullBytes: new TextEncoder().encode(JSON.stringify({queries: [], catalog: full, settings: {}})).length};
    });
    assert.equal(fallback.variants > 5000, true);
    assert.equal(fallback.fullBytes > MAX_BODY_BYTES, true);
    const built = await run.page.evaluate(() => window.CX_MARKET_MANUAL_REQUEST(""));
    assert.equal(built.ok, true);
    assert.equal(built.bytes < MAX_BODY_BYTES, true);
    console.log("# full catalog bytes " + fallback.fullBytes + " (" + fallback.variants + " variants + " + fallback.units + " units); manual request bytes " + built.bytes + " for " + built.models.join(" + "));
    await run.page.waitForFunction(() => document.querySelector("#marketCheckPrices") && !document.querySelector("#marketCheckPrices").disabled, null, {timeout: 20000});
    assert.equal(await run.page.locator("#marketApprove").isDisabled(), true);
    assert.equal(await run.page.locator("#marketApply").isDisabled(), true);
    await run.page.click("#marketCheckPrices");
    await run.page.waitForSelector("#marketQuoteResults");
    assert.equal(run.quoteBodies.length, 1);
    const sent = run.quoteBodies[0];
    assert.equal(Buffer.byteLength(sent) < MAX_BODY_BYTES, true);
    const body = JSON.parse(sent);
    assert.equal(body.queries.length >= 1 && body.queries.length <= 2, true);
    const titles = body.queries.map(query => query.text);
    assert.equal(body.catalog.length > 0, true);
    assert.equal(body.catalog.every(row => titles.includes(row.title)), true);
    const stock = await run.page.evaluate(() => DB.units.map(unit => ({sku: "unit:" + unit.id, qty: unit.qty, p: unit.p})));
    for (const row of body.catalog.filter(row => row.kind === "phone")) {
      const unit = stock.find(item => item.sku === row.sku);
      assert.equal(!!unit && unit.qty > 0 && unit.p > 0, true, row.sku);
    }
    assert.deepEqual(Object.keys(body).sort(), ["catalog", "queries", "settings"]);
    assert.equal(body.settings.automationEnabled, false);
    assert.equal(body.settings.writesEnabled, false);
    const stores = await run.page.locator("#marketQuoteStores").innerText();
    assert.match(stores, /Class Cellulars: Blocked/);
    assert.match(stores, /Phonefinity: Checked/);
    assert.match(stores, /BMS: Skipped/);
    assert.equal(run.calls.some(writeCall), false);
  } finally {
    await run.close();
  }
});

test("manual results never feed Approve, Apply, or Restore, and DB actions wait for a confirmed install", async () => {
  const run = await openAdmin({installed: true, settingsDelayMs: 4000, quoteHandler: (route, req) => route.fulfill({status: 200, headers: cors(req), body: JSON.stringify(report())})});
  try {
    // The DB controls sit in the collapsed "Database pricing tools" section until the install is
    // confirmed, so wait for them to exist, not to be visible.
    await run.page.waitForSelector("#marketApprove", {state: "attached", timeout: 20000});
    assert.equal(await run.page.locator("#marketApprove").isDisabled(), true);
    assert.equal(await run.page.locator("#marketRefresh").isDisabled(), true);
    assert.equal(await run.page.locator("#marketApply").isDisabled(), true);
    await run.page.evaluate(() => { document.querySelector("#marketApprove").disabled = false; document.querySelector("#marketApprove").click(); });
    assert.equal(run.calls.some(toolRpc), false);
    await run.page.waitForFunction(() => /Loaded saved decisions/.test(document.body.innerText), null, {timeout: 20000});
    assert.equal(await run.page.locator("#marketApprove").isDisabled(), false);
    const mainTable = () => run.page.evaluate(() => [...document.querySelectorAll(".mktable")].filter(table => table.id !== "marketQuoteResults").map(table => table.innerText).join("\n"));
    const before = await mainTable();
    assert.match(before, /iPhone 17 Pro Max/);
    await run.page.click("#marketCheckPrices");
    await run.page.waitForSelector("#marketQuoteResults");
    assert.match(await run.page.locator("#marketQuoteResults").innerText(), /\$999/);
    const after = await mainTable();
    assert.equal(after, before);
    assert.equal(after.includes("$999"), false);
    await run.page.evaluate(() => document.querySelectorAll("input[type=checkbox][data-sku]").forEach(box => { box.checked = true; box.dispatchEvent(new Event("change", {bubbles: true})); }));
    assert.equal(run.calls.some(writeCall), false);
    assert.match(await run.page.locator("#marketQuoteStamp").innerText(), /No price, stock, or order was changed/);
  } finally {
    await run.close();
  }
});

test("errors clear old results, explain themselves, and let staff retry", async () => {
  const plan = ["ok", "http500", "ok", "malformed", "network", "ok"];
  const run = await openAdmin({installed: false, quoteHandler: (route, req, body, count) => {
    const step = plan[count - 1] || "ok";
    if (step === "http500") return route.fulfill({status: 500, headers: cors(req), body: JSON.stringify({error: "boom"})});
    if (step === "malformed") return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify({written: false})});
    if (step === "network") return route.abort("failed");
    return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify(report({observations: [], recommendations: {rows: [{sku: "unit:x", title: "Run " + count, current: 1, observed: 900 + count, target: null, eligibility: "Simulation only", reason: "run " + count}]}}))});
  }});
  const click = async () => {
    await run.page.evaluate(() => window.__skewClock(25000));
    await run.page.waitForFunction(() => !document.querySelector("#marketCheckPrices").disabled, null, {timeout: 20000});
    await run.page.click("#marketCheckPrices");
    await run.page.waitForFunction(() => !document.querySelector("#marketCheckPrices").disabled && (document.querySelector("#marketQuoteResults") || document.querySelector("#marketQuoteError")), null, {timeout: 30000});
  };
  try {
    await run.page.waitForSelector("#marketCheckPrices", {timeout: 20000});
    await click();
    assert.match(await run.page.locator("#marketQuoteResults").innerText(), /\$901/);
    await click();
    assert.equal(await run.page.locator("#marketQuoteResults").count(), 0);
    assert.match(await run.page.locator("#marketQuoteError").innerText(), /service failed/);
    assert.equal(await run.page.locator("#marketCheckPrices").innerText(), "Check competitor prices — Read only");
    await click();
    assert.match(await run.page.locator("#marketQuoteResults").innerText(), /\$903/);
    await click();
    assert.equal(await run.page.locator("#marketQuoteResults").count(), 0);
    assert.match(await run.page.locator("#marketQuoteError").innerText(), /read-only|incomplete|not shown|no check time/);
    await click();
    assert.equal(await run.page.locator("#marketQuoteResults").count(), 0);
    assert.match(await run.page.locator("#marketQuoteError").innerText(), /could not be reached/);
    await click();
    assert.match(await run.page.locator("#marketQuoteResults").innerText(), /\$906/);
    assert.equal(await run.page.locator("#marketQuoteResults").innerText().then(text => text.includes("$903")), false);
    await run.page.click("#marketCheckPrices");
    await run.page.waitForFunction(() => /Please wait \d+ seconds/.test(document.body.innerText), null, {timeout: 10000});
    assert.match(await run.page.locator("#marketQuoteResults").innerText(), /\$906/);
    assert.equal(run.quoteBodies.length, 6);
    assert.equal(run.calls.some(writeCall), false);
  } finally {
    await run.close();
  }
});

/* Task 4I: the review list. The answer is produced by the real Edge Function handler from the
   synthetic Gate 4 fixtures (test/fixtures/market-4i), then one listing name is made hostile. */
async function fixtureReport() {
  const {handleManualQuotes} = await import("../supabase/functions/_shared/market-quotes.mjs");
  const fx = name => JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/market-4i", name), "utf8"));
  const answer = (body, status = 200) => new Response(JSON.stringify(body), {status, headers: {"content-type": "application/json"}});
  const fetchImpl = async url => {
    const u = new URL(url);
    if (u.host === "najemstarcall.com") return new Response("denied", {status: 403, headers: {"content-type": "text/html"}});
    if (u.host === "classcellulars.com") return answer(fx("class-search.json"));
    if (u.host === "phonefinity.net") return answer(u.searchParams.get("type") === "variation" ? fx("phonefinity-variations.json") : fx("phonefinity-search.json"));
    if (u.host === "abedtahan.com") {
      const body = fx("abedtahan-suggest.json");
      body.resources.results.products[0].title = "iPhone 17 Pro Max 256GB Sim+eSim Silver <img src=x onerror=window.__pwned=1>";
      return answer(body);
    }
    if (u.host === "gadgetlb.com") return answer(u.pathname.endsWith(".js") ? fx("gadgetlb-product.json") : fx("gadgetlb-suggest.json"));
    return answer({resources: {results: {products: []}}});
  };
  const catalog = [
    {sku: "unit:u1", kind: "phone", title: "iPhone 17 Pro Max", detail: "256GB, Silver, new, psim", price: 1500, cost: 1300,
      specs: {brand: "apple", model: "17promax", storage: 256, condition: "new", sim: "psim", color: "silver"}},
    {sku: "unit:u2", kind: "phone", title: "iPhone 17 Pro Max", detail: "2TB, Cosmic Orange, new, esim", price: 2400, cost: 2100,
      specs: {brand: "apple", model: "17promax", storage: 2048, condition: "new", sim: "esim", color: "cosmic orange"}}
  ];
  const response = await handleManualQuotes(new Request("https://quotes.test/market-quotes", {
    method: "POST", headers: {"content-type": "application/json", authorization: "Bearer a.b.c"},
    body: JSON.stringify({queries: [{text: "iPhone 17 Pro Max", brand: "apple"}], catalog, settings: {}})
  }), {verifyStaff: async () => true, fetchImpl, limiter: new Map(), now: () => "2026-10-31T08:00:00.000Z", sleep: async () => {}});
  return response.json();
}

test("the review list shows tiers, unverified prices, store counts, and safe links on desktop and phone", async () => {
  const data = await fixtureReport();
  assert.equal(data.candidates[0].outcome, "review");
  const run = await openAdmin({installed: false, quoteHandler: (route, req) => route.fulfill({status: 200, headers: cors(req), body: JSON.stringify(data)})});
  try {
    await run.page.waitForFunction(() => document.querySelector("#marketCheckPrices") && !document.querySelector("#marketCheckPrices").disabled, null, {timeout: 20000});
    await run.page.click("#marketCheckPrices");
    await run.page.waitForSelector("#marketCandidates");
    const view = await run.page.evaluate(() => {
      const root = document.querySelector("#marketCandidates");
      const shown = [...document.querySelectorAll("#marketCompare .mpd-row")];
      return {
        text: root.innerText,
        note: document.querySelector("#marketCompareNote").innerText,
        tiers: shown.map(row => row.dataset.tier),
        amberTags: shown.filter(row => row.dataset.tier === "possible").every(row => /Unverified/.test(row.querySelector(".mpd-price").innerText)),
        links: [...root.querySelectorAll("a")].map(a => ({href: a.href, target: a.target, rel: a.rel, label: a.getAttribute("aria-label")})),
        injected: !!root.querySelector("img") || window.__pwned === 1,
        rejectedOpen: document.querySelector("#marketRejected").open,
        rejectedRows: document.querySelectorAll("#marketRejected .mpd-row[data-tier=rejected]").length,
        legacyOpen: document.querySelector("#marketLegacy").open,
        stores: document.querySelector("#marketQuoteStores").innerText,
        exactLine: document.body.innerText.includes("No store produced an exact verified match in this check.")
      };
    });
    assert.equal(view.injected, false);
    assert.equal(view.tiers.includes("exact"), false);
    assert.equal(view.tiers.includes("possible"), true);
    assert.equal(view.amberTags, true, "every amber price is labelled Unverified");
    assert.match(view.text, /Needs review/);
    assert.match(view.note, /Amber prices are unverified market information — not a verified comparable price/);
    assert.match(view.text, /iPhone 17 Pro Max[\s\S]*2TB, Cosmic Orange, new, esim[\s\S]*\$2,400[\s\S]*No relevant listing was verified/);
    assert.equal(view.rejectedOpen, false, "rejected listings start collapsed");
    assert.equal(view.rejectedRows > 0, true);
    assert.equal(view.legacyOpen, false, "database tools start collapsed when the install is not confirmed");
    await run.page.click("#marketCompare .mpd-row[data-tier=possible] .mpd-more summary");
    const detail = await run.page.locator("#marketCompare .mpd-row[data-tier=possible] .mpd-more[open] .mpd-detail").first().innerText();
    assert.match(detail, /Listing doesn't state[\s\S]*Warranty/i);
    assert.match(detail, /Our record lacks[\s\S]*Region/i);
    console.log("# comparison table text (desktop):\n# " + view.text.split("\n").filter(Boolean).slice(0, 30).join("\n# "));
    assert.equal(view.links.length > 0, true);
    for (const link of view.links) {
      assert.match(link.href, /^https:\/\/(classcellulars\.com|phonefinity\.net|abedtahan\.com|gadgetlb\.com)\//);
      assert.equal(link.target, "_blank");
      assert.equal(link.rel, "noopener noreferrer");
      assert.match(link.label, /^Open the .+ listing in a new tab$/);
    }
    assert.match(view.stores, /Najem Starcall: Blocked \(HTTP 403\) · 1 request/);
    assert.match(view.stores, /Phonefinity: Checked · 2 requests/);
    assert.match(view.stores, /Gadgetlb: Checked · 2 requests · \d+ listings/);
    assert.match(view.stores, /BMS: Skipped/);
    assert.equal(view.exactLine, true);
    assert.equal(await run.page.locator("#marketQuoteResults").innerText().then(text => /\$1,?4\d\d/.test(text)), false, "no unverified price reaches the recommendation table");
    assert.equal(await run.page.locator("#marketApprove").isDisabled(), true, "DB actions stay locked while the install is unconfirmed");
    assert.equal(await run.page.locator("#marketApply").isDisabled(), true);
    await run.page.setViewportSize({width: 390, height: 844});
    const overflow = await run.page.evaluate(() => {
      const root = document.querySelector("#marketCandidates");
      const box = root.getBoundingClientRect();
      return {page: document.documentElement.scrollWidth - window.innerWidth, right: Math.round(box.right - window.innerWidth), visible: box.width > 200};
    });
    assert.equal(overflow.page <= 1, true, "no sideways scroll on a phone: " + overflow.page);
    assert.equal(overflow.right <= 1, true);
    assert.equal(overflow.visible, true);
    assert.equal(run.calls.some(writeCall), false);
  } finally {
    await run.close();
  }
});

test("the admin refuses a Task 4H answer and any price advice without an exact verified match", async () => {
  const noList = report();
  delete noList.candidates;
  const advice = report();
  advice.candidates = [reviewEntry("unit:u1", "iPhone 17 Pro Max", 0)];
  const plan = [noList, advice, report()];
  const run = await openAdmin({installed: false, quoteHandler: (route, req, body, count) => route.fulfill({status: 200, headers: cors(req), body: JSON.stringify(plan[count - 1] || report())})});
  const click = async () => {
    await run.page.evaluate(() => window.__skewClock(25000));
    await run.page.waitForFunction(() => !document.querySelector("#marketCheckPrices").disabled, null, {timeout: 20000});
    await run.page.click("#marketCheckPrices");
    await run.page.waitForFunction(() => !document.querySelector("#marketCheckPrices").disabled && (document.querySelector("#marketQuoteResults") || document.querySelector("#marketQuoteError")), null, {timeout: 30000});
  };
  try {
    await run.page.waitForSelector("#marketCheckPrices", {timeout: 20000});
    await click();
    assert.equal(await run.page.locator("#marketQuoteResults").count(), 0);
    assert.match(await run.page.locator("#marketQuoteError").innerText(), /review-list check \(no review list\)/);
    await click();
    assert.equal(await run.page.locator("#marketQuoteResults").count(), 0);
    assert.match(await run.page.locator("#marketQuoteError").innerText(), /price recommendation without an exact verified match/);
    assert.equal(await run.page.evaluate(() => document.body.innerText.includes("$997")), false);
    await click();
    assert.match(await run.page.locator("#marketQuoteResults").innerText(), /\$997/);
    assert.equal(await run.page.locator("#marketCandidates [data-tier='exact']").count(), 1);
    assert.equal(run.calls.some(writeCall), false);
  } finally {
    await run.close();
  }
});

test("dashboard: idle state, sections stay as staff left them, and DB tools open only where installed", async () => {
  const run = await openAdmin({installed: false, quoteHandler: (route, req) => route.fulfill({status: 200, headers: cors(req), body: JSON.stringify(report())})});
  try {
    await run.page.waitForFunction(() => document.querySelector("#marketCheckPrices") && !document.querySelector("#marketCheckPrices").disabled, null, {timeout: 20000});
    assert.equal(await run.page.locator("#marketQuoteIdle").isVisible(), true);
    assert.equal(await run.page.evaluate(() => document.querySelector("#marketLegacy").open), false);
    assert.equal(await run.page.locator("#marketApprove").isVisible(), false, "unavailable DB controls are tucked away");
    await run.page.click("#marketCheckPrices");
    await run.page.waitForSelector("#marketCompare");
    assert.equal(await run.page.locator("#marketCompare .mpd-row[data-tier=exact]").count(), 1);
    await run.page.click("#marketRejected > summary");
    await run.page.click("#marketCompare .mpd-row[data-tier=exact] .mpd-more summary");
    await run.page.click("#marketCheckPrices");
    await run.page.waitForFunction(() => /Please wait \d+ seconds/.test(document.querySelector(".mpd-note").innerText), null, {timeout: 10000});
    assert.equal(await run.page.locator(".mpd-note").isVisible(), true, "the cooldown message shows in the header, not in the collapsed tools");
    assert.equal(await run.page.evaluate(() => document.querySelector("#marketRejected").open), true, "an opened section stays open after a re-render");
    assert.equal(await run.page.evaluate(() => document.querySelector("#marketCompare .mpd-row[data-tier=exact] .mpd-more").open), true);
    assert.equal(run.quoteBodies.length, 1);
    assert.equal(run.calls.some(writeCall), false);
  } finally {
    await run.close();
  }
  const installed = await openAdmin({installed: true, quoteHandler: (route, req) => route.fulfill({status: 200, headers: cors(req), body: JSON.stringify(report())})});
  try {
    await installed.page.waitForFunction(() => /Loaded saved decisions/.test(document.body.innerText), null, {timeout: 20000});
    assert.equal(await installed.page.evaluate(() => document.querySelector("#marketLegacy").open), true, "open where the pricing tables exist");
    assert.match(await installed.page.locator("#marketLegacy > summary").innerText(), /Connected/);
    assert.equal(await installed.page.locator("#marketApprove").isVisible(), true);
  } finally {
    await installed.close();
  }
});
