/* Shared page for the round-1 checks: the real site from this folder, no database, no outside sites.
   The site then uses its built-in list of phones. Every write to the database is recorded and blocked. */
import {CHROME, ROOT, loadPlaywright, staffTool} from "../env.mjs";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
const {chromium} = loadPlaywright();
const TYPES = {html: "text/html", js: "text/javascript", mjs: "text/javascript", webp: "image/webp", png: "image/png", svg: "image/svg+xml", json: "application/json", css: "text/css", glb: "model/gltf-binary"};
const VERCEL = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
/* the page is served with the same security headers as on Vercel, so anything they would block fails here too */
const SAFE = Object.fromEntries((VERCEL.headers.find(h => h.source === "/(.*)") || {headers: []}).headers.map(h => [h.key, h.value]));
const PAGES = VERCEL.rewrites.map(r => new RegExp("^" + r.source.replace(/:page\(/, "(") + "$"));

export async function openStore({width = 1280, height = 860, storage = null, slow = 0, db = null} = {}) {
  /* slow: the page arrives in two parts with a pause just before the database code, like a first visit on a slow line.
     db: answers for reads, e.g. {reviews: [...]}; a function can count calls or return null for a failed read */
  const server = http.createServer((req, res) => {
    if (staffTool(req, res)) return;
    let name = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (name === "/" || PAGES.some(r => r.test(name))) name = "/index.html";
    const file = path.join(ROOT, name);
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (error, data) => {
      if (error) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, {...SAFE, "content-type": TYPES[file.split(".").pop()] || "application/octet-stream"});
      const cut = slow && name === "/index.html" ? data.indexOf("<script data-cx-live") : -1;
      if (cut < 0) return res.end(data);
      res.write(data.subarray(0, cut)); setTimeout(() => res.end(data.subarray(cut)), slow);
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"]});
  const context = await browser.newContext({viewport: {width, height}});
  await context.addInitScript(saved => {
    sessionStorage.setItem("cx-splash", "1");
    if (saved && !sessionStorage.getItem("r1-seeded")) { sessionStorage.setItem("r1-seeded", "1"); for (const [k, v] of Object.entries(saved)) localStorage.setItem(k, v); }
    window.open = () => null;
  }, storage);
  const page = await context.newPage(), writes = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = route.request().url(), method = route.request().method();
    if (url.startsWith(base) || url.startsWith("data:") || url.startsWith("blob:")) return route.continue();
    if (url.includes("supabase.co") && method !== "GET" && method !== "HEAD") writes.push({method, url, body: route.request().postData()});
    const table = (url.match(/supabase\.co\/rest\/v1\/(\w+)/) || [])[1];
    if (db && method === "GET" && table in db) { const rows = typeof db[table] === "function" ? db[table](url) : db[table];
      return rows ? route.fulfill({status: 200, headers: {"access-control-allow-origin": "*"}, contentType: "application/json", body: JSON.stringify(rows)}) : route.fulfill({status: 500, headers: {"access-control-allow-origin": "*"}, contentType: "application/json", body: "{}"}); }
    return route.abort();
  });
  const go = async address => {
    await page.goto(base + address, {waitUntil: "domcontentloaded", timeout: 60000});
    await page.waitForFunction(() => typeof cxNav === "function" && typeof DB !== "undefined" && DB && DB.units, null, {timeout: 60000});
    await page.evaluate(() => { const s = document.querySelector("#splash"); if (s) s.remove(); });
    // the page's own "is anyone signed in?" check answers first; a test that acts as staff before it would be signed out again
    await page.evaluate(async () => { if (window.LIVE && LIVE.sb) { await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); } });
    await page.waitForTimeout(250);
  };
  const nav = async address => { await page.evaluate(u => cxNav(u), address); await page.waitForTimeout(120); };
  const text = selector => page.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, " ").trim() : ""; }, selector || ".cxpage:not([hidden])");
  const search = async words => {
    if (!await page.locator("#hsQ").isVisible()) await page.click("#hsOpen");
    await page.fill("#hsQ", words); await page.waitForTimeout(150);
    return page.evaluate(() => [...document.querySelectorAll("#hsRes .hsi")].map(b => ({i: b.dataset.i, name: b.querySelector("b").textContent, note: b.querySelector("small").textContent, price: (b.querySelector(".hspr") || {textContent: ""}).textContent})));
  };
  return {page, base, go, nav, text, search, writes, errors, close: async () => { await browser.close(); server.close(); }};
}
/* one store per test, always closed */
export const withStore = (options, run) => async () => { const s = await openStore(options); try { await run(s); } finally { await s.close(); } };
