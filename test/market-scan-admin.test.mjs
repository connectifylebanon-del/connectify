/* Browser test for the "Automatic scans" card and the accessory picker, on the real index.html
   with the full catalog. Supabase is mocked; nothing leaves the machine. */
import {CHROME, ROOT, loadPlaywright, staffTool} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const {chromium} = loadPlaywright();

function startServer() {
  return new Promise(resolve => {
    const server = http.createServer((req, res) => {
    if (staffTool(req, res)) return;
      const name = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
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

test("automatic scans: status, runs, saved listings, and a scan list that writes nothing else", async () => {
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]});
  const context = await browser.newContext();
  const writes = [];
  const now = new Date().toISOString();
  await context.addInitScript(() => sessionStorage.setItem("cx-splash", "1"));
  await context.route(/fonts\.googleapis|fonts\.gstatic|cdn\.shopify|google\.com/, route => route.abort());
  await context.route("**/*supabase.co/**", async route => {
    const req = route.request();
    const url = req.url();
    if (req.method() === "OPTIONS") return route.fulfill({status: 204, headers: cors(req), body: ""});
    if (req.method() !== "GET") {
      writes.push({method: req.method(), url, body: req.postData() || ""});
      if (url.includes("/market_query_config")) return route.fulfill({status: 204, headers: cors(req), body: ""});
      return route.fulfill({status: 403, headers: cors(req), body: JSON.stringify({message: "writes are not allowed in this test"})});
    }
    if (url.includes("/store_state")) return route.fulfill({status: 200, headers: cors(req), body: "[]"});
    if (url.includes("/market_settings")) return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify({automation_enabled: false, writes_enabled: false, min_margin_pct: 2, lbp_per_usd: null, lbp_rate_verified: false})});
    if (url.includes("/market_query_config")) return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify({enabled: true, mode: "scan_only", queries: [{text: "iPhone 17 Pro Max", kind: "phone"}, {text: "Apple iPad Air M4", kind: "accessory"}], batch_size: 4, max_requests: 24, next_offset: 1, updated_at: now})});
    if (url.includes("/market_runs")) return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify([{status: "ok", error: null, started_at: now, finished_at: now, source: "scheduler", requests: 17, queries: ["iPhone 17 Pro Max", "Apple iPad Air M4"]}])});
    if (url.includes("/market_observations")) {
      return route.fulfill({status: 200, headers: cors(req), body: JSON.stringify([
        {store: "Abed Tahan", name: "Apple iPad Air 11 M4 128GB Space Gray <img src=x onerror=alert(1)>", price: 599, currency: "USD", url: "https://abedtahan.com/products/ipad-air-m4", available: true, checked_at: now, specs: {}, status: "ok", error: ""},
        {store: "Abed Tahan", name: "Apple AirPods Pro 3", price: 239, currency: "USD", url: "https://abedtahan.com/products/airpods-pro-3", available: true, checked_at: now, specs: {}, status: "ok", error: ""},
        {store: "Gadgetlb", name: "Spigen Ultra Hybrid Case for iPhone 17 Pro Max", price: 25, currency: "USD", url: "https://gadgetlb.com/products/spigen-17pm", available: true, checked_at: now, specs: {}, status: "ok", error: ""}
      ])});
    }
    return route.fulfill({status: 200, headers: cors(req), body: "[]"});
  });
  const page = await context.newPage({viewport: {width: 1280, height: 900}});
  page.on("dialog", dialog => dialog.dismiss());
  try {
    await page.goto("http://127.0.0.1:" + server.address().port + "/", {waitUntil: "domcontentloaded", timeout: 60000});
    await page.waitForFunction(() => window.LIVE && LIVE.ready && DB.units.length > 0, null, {timeout: 60000});
    // Built-in tablets and laptops are "Ask for price". Give the iPad Air a live price and stock,
    // as the owner would in the admin, so it is eligible for scans.
    await page.evaluate(() => {
      const original = phV;
      window.phV = (product, index) => {
        const live = original(product, index);
        return product && product.name === "iPad Air M4" ? Object.assign({}, live, {ok: true, p: 649}) : live;
      };
    });
    await page.evaluate(async () => { const splash = document.querySelector("#splash"); if (splash) splash.remove(); await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true; setAdmin(true); go("market"); });
  await page.waitForFunction(() => typeof window.CX_MARKET_MANUAL_REQUEST === "function", null, {timeout: 60000});   // the tool is fetched once staff sign in
    await page.waitForFunction(() => document.querySelector("#marketScanStatus") && /on|off/i.test(document.querySelector("#marketScanStatus").innerText), null, {timeout: 30000});

    const card = await page.locator("#marketScan").innerText();
    assert.match(card, /scan only|Scan only/i);
    assert.match(card, /never changes? a price|No price is changed|prices stay/i);
    assert.match(await page.locator("#marketScanRuns").innerText(), /17/);

    const picker = await page.evaluate(() => {
      const select = document.querySelector("#marketQuoteModel");
      return select ? {groups: [...select.querySelectorAll("optgroup")].map(group => group.label), options: [...select.options].map(option => option.value + "|" + option.textContent)} : null;
    });
    assert.ok(picker, "the manual check has a picker: " + await page.evaluate(() => [...document.querySelectorAll("#marketRoot [id]")].map(node => node.id).join(",")));
    assert.deepEqual(picker.groups, ["Phones", "iPads, tablets & laptops"]);
    const offered = picker.options.map(option => option.split("|")[1]).join(" / ");
    assert.doesNotMatch(offered, /\b(case|cover|glass|protector|charger|adapter|cable|airpods|watch|power bank|buds)\b/i, offered);
    assert.ok(picker.options.some(option => option.startsWith("__accessories|")), picker.options.slice(0, 4).join(" / "));

    await page.waitForSelector("#marketScanResults", {timeout: 30000});
    const results = await page.locator("#marketScanResults").innerText();
    assert.match(results, /iPad Air/, results.slice(0, 600));
    assert.doesNotMatch(results, /AirPods|Spigen/, "accessories are not compared");
    assert.equal(await page.locator("#marketScanResults img").count(), 0, "listing text is escaped");
    for (const href of await page.locator("#marketScan a[href]").evaluateAll(links => links.map(link => link.href))) {
      assert.match(new URL(href).host, /^(classcellulars\.com|najemstarcall\.com|phonefinity\.net|abedtahan\.com|gadgetlb\.com|lb\.bmsmena\.com)$/, href);
    }

    await page.click("#marketScanUpdate");
    await page.waitForFunction(() => /Scan list saved/.test(document.querySelector("#marketScan").innerText), null, {timeout: 20000});
    assert.equal(writes.length, 1, writes.map(write => write.method + " " + write.url).join("\n"));
    const write = writes[0];
    assert.equal(write.method, "PATCH");
    assert.match(write.url, /\/market_query_config\?id=eq\.1/);
    const body = JSON.parse(write.body);
    assert.deepEqual(Object.keys(body).sort(), ["next_offset", "queries", "updated_at"]);
    assert.equal(body.next_offset, 0);
    assert.ok(body.queries.length > 0 && body.queries.length <= 200);
    assert.ok(body.queries.some(query => query.kind === "phone"));
    assert.ok(body.queries.some(query => query.kind === "accessory"));
    for (const query of body.queries.filter(query => query.kind === "accessory")) assert.match(query.text, /ipad|galaxy tab|macbook|lenovo|laptop/i, query.text);
    for (const query of body.queries) {
      assert.ok(query.text.length <= 80);
      assert.equal("price" in query, false);
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
