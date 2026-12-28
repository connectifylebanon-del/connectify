import {ROOT, CHROME, loadPlaywright, staffTool} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {createRequire} from "node:module";

const {chromium} = loadPlaywright();
const root = ROOT;
const units = [{id: "u-stage-1", m: "17promax", c: "Silver", st: 256, cond: "new", sim: "psim", qty: 2, p: 900, bat: 0, note: "staging-synthetic", photos: []}];
const phone = {"stage-ph": {v: {"0": {p: 25, q: 4}}}};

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

function selectedColumns(url) {
  return String(new URL(url).searchParams.get("select") || "").split(",").filter(Boolean);
}

function json(route, req, status, body) {
  return route.fulfill({status, headers: cors(req), body: JSON.stringify(body)});
}

async function openPage(context, port) {
  const page = await context.newPage({viewport: {width: 1280, height: 900}});
  await page.goto("http://127.0.0.1:" + port + "/", {waitUntil: "domcontentloaded", timeout: 60000});
  await page.waitForFunction(() => window.LIVE && LIVE.ready && typeof openPhone === "function", null, {timeout: 60000});
  await page.evaluate(() => { const splash = document.querySelector("#splash"); if (splash) splash.remove(); });
  return page;
}

test("legacy production schema loads prices, accepts staff edits, and checks out", async () => {
  const store = {units: JSON.parse(JSON.stringify(units)), ph: JSON.parse(JSON.stringify(phone)), at: {units: "2026-12-01T00:00:00.5+00:00", ph: "2026-12-01T00:00:00.5+00:00"}};
  const calls = [];
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]});
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => sessionStorage.setItem("cx-splash", "1"));
    await context.route("**/*supabase.co/**", async route => {
      const req = route.request();
      const url = req.url();
      const headers = cors(req);
      if (req.method() === "OPTIONS") return route.fulfill({status: 204, headers, body: ""});
      calls.push(req.method() + " " + url);
      if (url.includes("/store_state")) {
        const columns = selectedColumns(url);
        if (req.method() === "GET" && columns.includes("revision")) {
          return json(route, req, 400, {code: "42703", message: "column store_state.revision does not exist", details: null, hint: null});
        }
        if (req.method() === "GET") {
          return json(route, req, 200, [
            {key: "units", data: store.units, updated_at: store.at.units},
            {key: "ph", data: store.ph, updated_at: store.at.ph}
          ]);
        }
        if (req.method() === "POST") {
          const body = JSON.parse(req.postData() || "[]");
          const rows = Array.isArray(body) ? body : [body];
          assert.equal(rows.some(row => Object.prototype.hasOwnProperty.call(row, "revision")), false);
          for (const row of rows) {
            if (row.key === "units" || row.key === "ph") store[row.key] = row.data;
          }
          return json(route, req, 201, []);
        }
        const q = new URL(url).searchParams, row = JSON.parse(req.postData() || "{}"), key = String(q.get("key")).slice(3);
        if ("revision" in row || q.has("revision")) return json(route, req, 409, {message: "legacy schema refused a revision write", code: "42703"});
        assert.ok(q.has("updated_at"), "never a blind overwrite");
        if (q.get("updated_at") !== "eq." + store.at[key]) return json(route, req, 200, []);
        store[key] = row.data; store.at[key] = row.updated_at;
        return json(route, req, 200, [{key, updated_at: row.updated_at}]);
      }
      if (req.method() === "POST" && url.includes("/orders")) return json(route, req, 201, []);
      if (url.includes("/market_") || url.includes("/rpc/")) {
        return json(route, req, 404, {code: "PGRST205", message: "Could not find the table 'public.market_settings' in the schema cache"});
      }
      return json(route, req, 200, req.method() === "GET" ? [] : {});
    });
    const page = await openPage(context, server.address().port);
    await page.waitForFunction(() => DB.units.some(unit => unit.id === "u-stage-1" && unit.p === 900), null, {timeout: 60000});
    await page.evaluate(() => openPhone("17promax", "Silver"));
    await page.waitForSelector("#pvTitle");
    const stocked = await page.evaluate(() => document.querySelector("#pvBody .pvprice").innerText);
    assert.match(stocked, /\$900/);
    await page.evaluate(() => openPhone("11", null));
    const missing = await page.evaluate(() => ({
      price: document.querySelector("#pvBody .pvprice") ? document.querySelector("#pvBody .pvprice").innerText : "",
      ask: document.querySelector("#pvAsk") ? document.querySelector("#pvAsk").textContent : ""
    }));
    assert.equal(missing.price, "");
    assert.match(missing.ask, /Ask for availability/);

    await page.evaluate(() => {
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
    assert.match(receipt, /iPhone 17 Pro Max/);
    assert.match(receipt, /\$900/);
    assert.match(receipt, /CONNECTIFY — NEW ORDER/);
    assert.equal(calls.filter(call => call.startsWith("POST") && call.includes("/orders")).length, 1);

    const saved = await page.evaluate(async () => {
      await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true;
      DB.units.find(unit => unit.id === "u-stage-1").qty = 6;
      return CX_STAFF_SAVE();
    });
    assert.equal(saved, true);
    assert.equal(store.units.find(unit => unit.id === "u-stage-1").qty, 6);
    assert.equal(store.units.find(unit => unit.id === "u-stage-1").p, 900);
    assert.equal(calls.some(call => call.startsWith("POST") && call.includes("/store_state")), false, "never a blind overwrite");

    await page.evaluate(async () => { await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true; setAdmin(true); go("market"); });
    await page.waitForFunction(() => { const note = document.querySelector(".mktnote"); return note && /not installed/.test(note.textContent); }, null, {timeout: 20000});
    const beforeMarket = calls.length;
    // On a database without the pricing tables, those tools start collapsed; staff can still open them.
    assert.equal(await page.evaluate(() => document.querySelector("#marketLegacy").open), false);
    await page.click("#marketLegacy > summary");
    await page.click("#marketSaveSettings");
    await page.waitForTimeout(300);
    assert.match(await page.locator(".mktnote").first().innerText(), /not installed/);
    assert.equal(calls.slice(beforeMarket).some(call => (call.includes("/rpc/") && !/^GET .*\/rpc\/held_phones$/.test(call)) || (call.startsWith("POST") && call.includes("/store_state")) || call.startsWith("PATCH")), false);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test("an unrelated store read error does not fall back or write inventory", async () => {
  const calls = [];
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]});
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => sessionStorage.setItem("cx-splash", "1"));
    await context.route("**/*supabase.co/**", async route => {
      const req = route.request();
      if (req.method() === "OPTIONS") return route.fulfill({status: 204, headers: cors(req), body: ""});
      calls.push(req.method() + " " + req.url());
      if (req.url().includes("/store_state")) return json(route, req, 500, {code: "XX000", message: "database unavailable"});
      return json(route, req, 200, req.method() === "GET" ? [] : {});
    });
    const page = await openPage(context, server.address().port);
    await page.evaluate(() => openPhone("17promax", "Silver"));
    const price = await page.evaluate(() => document.querySelector("#pvBody .pvprice").innerText);
    assert.match(price, /\$1,542/);
    const storeCalls = calls.filter(call => call.includes("/store_state"));
    assert.equal(storeCalls.every(call => call.startsWith("GET") && selectedColumns(call.split(" ").slice(1).join(" ")).join() === "*"), true, "only the ordinary read, never a second kind of read");
    const saved = await page.evaluate(async () => {
      await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true;
      const unit = DB.units.find(item => item.m === "17promax" && item.p === 1542);
      unit.p = 1111;
      return CX_STAFF_SAVE();
    });
    assert.equal(saved, false);
    await page.waitForTimeout(400);
    assert.equal(calls.some(call => (call.startsWith("POST") || call.startsWith("PATCH")) && call.includes("/store_state")), false);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test("upgraded staging keeps revision protection and does not fall back after a conflict", async () => {
  const store = {
    units: {data: JSON.parse(JSON.stringify(units)), revision: 1},
    ph: {data: JSON.parse(JSON.stringify(phone)), revision: 1}
  };
  const calls = [];
  let failPhoneWrite = false;
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]});
  const context = await browser.newContext();
  try {
    await context.addInitScript(() => sessionStorage.setItem("cx-splash", "1"));
    await context.route("**/*supabase.co/**", async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.method() === "OPTIONS") return route.fulfill({status: 204, headers: cors(req), body: ""});
      calls.push(req.method() + " " + req.url());
      if (!url.pathname.includes("/store_state")) {
        if (url.pathname.includes("/market_settings")) {
          return json(route, req, 200, {id: 1, automation_enabled: false, writes_enabled: false, min_margin_pct: null, lbp_per_usd: null, lbp_rate_verified: false});
        }
        if (url.pathname.includes("/market_")) return json(route, req, 200, []);
        return json(route, req, 200, req.method() === "GET" ? [] : {});
      }
      if (req.method() === "GET") {
        return json(route, req, 200, Object.entries(store).map(([key, row]) => ({key, data: row.data, revision: row.revision})));
      }
      if (req.method() === "POST") {
        const body = JSON.parse(req.postData() || "[]");
        const rows = Array.isArray(body) ? body : [body];
        const inventory = rows.some(row => row && (row.key === "units" || row.key === "ph" || Object.prototype.hasOwnProperty.call(row, "revision")));
        if (inventory) return json(route, req, 500, {message: "revision schema must not accept a blind upsert", code: "P0001"});
        return json(route, req, 201, []);
      }
      if (req.method() !== "PATCH") return json(route, req, 405, {message: "method"});
      const key = String(url.searchParams.get("key") || "").replace(/^eq\./, "");
      if (failPhoneWrite && key === "ph") {
        failPhoneWrite = false;
        return json(route, req, 500, {message: "timeout", code: "57014"});
      }
      const seen = Number(String(url.searchParams.get("revision") || "").replace(/^eq\./, ""));
      const body = JSON.parse(req.postData() || "{}");
      const current = store[key];
      if (!current || current.revision !== seen || Number(body.revision) !== seen + 1) {
        return json(route, req, 409, {message: "stale store save", code: "P0001"});
      }
      current.data = body.data;
      current.revision = seen + 1;
      return json(route, req, 200, [{key, revision: current.revision}]);
    });
    const page = await openPage(context, server.address().port);
    await page.waitForFunction(() => DB.units.some(unit => unit.id === "u-stage-1" && unit.p === 900), null, {timeout: 60000});
    assert.equal(await page.evaluate(async () => {
      await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true;
      DB.units.find(unit => unit.id === "u-stage-1").p = 890;
      return CX_STAFF_SAVE();
    }), true);
    assert.equal(store.units.revision, 2);
    assert.equal(store.units.data.find(unit => unit.id === "u-stage-1").p, 890);
    const beforeConflict = calls.length;
    store.units.revision += 1;   // someone else changed the same price
    store.units.data.find(unit => unit.id === "u-stage-1").p = 895;
    const stale = await page.evaluate(async () => {
      DB.units.find(unit => unit.id === "u-stage-1").p = 905;
      const saved = await CX_STAFF_SAVE();
      return {saved, note: document.querySelector("#unsaved").textContent, price: DB.units.find(unit => unit.id === "u-stage-1").p};
    });
    assert.equal(stale.saved, false);
    assert.equal(stale.price, 895);
    assert.match(stale.note, /\$890 → \$905In the shop now: \$895\. Someone changed it since/);
    assert.equal(store.units.data.find(unit => unit.id === "u-stage-1").p, 895);
    assert.equal(store.units.revision, 3);
    await page.waitForTimeout(400);
    assert.equal(calls.slice(beforeConflict).some(call => call.startsWith("POST")), false);

    const beforeError = calls.length;
    failPhoneWrite = true;
    assert.equal(await page.evaluate(async () => {
      DB.ph["stage-ph"].v["0"].p = 19;
      return CX_STAFF_SAVE();
    }), false);
    await page.waitForTimeout(400);
    assert.equal(store.ph.data["stage-ph"].v["0"].p, 25);
    assert.equal(calls.slice(beforeError).some(call => call.startsWith("POST") && call.includes("/store_state")), false);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
