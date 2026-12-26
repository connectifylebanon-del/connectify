/* the shop opened at its real address, but served from this folder: nothing reaches the real site or the database */
import {CHROME, ROOT, loadPlaywright} from "../env.mjs"; import fs from "node:fs"; import path from "node:path";
const {chromium} = loadPlaywright(), TYPES = {html: "text/html", js: "text/javascript", mjs: "text/javascript", webp: "image/webp", png: "image/png", svg: "image/svg+xml", json: "application/json", css: "text/css", glb: "model/gltf-binary"};
const V = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")), PAGES = V.rewrites.map(r => new RegExp("^" + r.source.replace(/:page\(/, "(") + "$"));
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
export const withLive = (opt, fn) => async () => {
  const {host = "www.connectifylb.com", ua = UA, robot = false, orders = 201, events = 201} = opt, base = "https://" + host;
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--no-proxy-server", "--host-resolver-rules=MAP * ~NOTFOUND"]});
  try {
    const context = await browser.newContext({viewport: {width: 1280, height: 860}, userAgent: ua, serviceWorkers: "block"});
    await context.addInitScript(r => { sessionStorage.setItem("cx-splash", "1"); window.open = () => null; if (!r) Object.defineProperty(Navigator.prototype, "webdriver", {get: () => false}); }, robot);
    const page = await context.newPage(), sent = [], errors = []; page.on("pageerror", e => errors.push(e.message));
    const seen = {events, orders};
    await context.route("**/*", route => {
      const q = route.request(), u = new URL(q.url()), cors = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"};
      if (u.host === host) { let n = decodeURIComponent(u.pathname); if (n === "/" || PAGES.some(r => r.test(n))) n = "/index.html"; const f = path.join(ROOT, n);
        return fs.existsSync(f) && fs.statSync(f).isFile() ? route.fulfill({status: 200, contentType: TYPES[f.split(".").pop()] || "application/octet-stream", body: fs.readFileSync(f)}) : route.fulfill({status: 404, body: ""}); }
      if (u.host.endsWith("supabase.co")) { if (q.method() === "OPTIONS") return route.fulfill({status: 200, headers: cors});
        const table = (u.pathname.match(/rest\/v1\/(\w+)/) || [])[1];
        if (q.method() === "POST") { const body = q.postDataJSON(); if (seen[table] === "lost") return; /* never arrives: the customer has left */ sent.push({table, rows: Array.isArray(body) ? body : [body]}); const st = seen[table] || 201; return route.fulfill({status: st, headers: cors, contentType: "application/json", body: st < 300 ? "" : '{"code":"23514","message":"refused"}'}); }
        return route.fulfill({status: 200, headers: cors, contentType: "application/json", body: "[]"}); }
      return route.abort();
    });
    const go = async a => { await page.goto(base + a, {waitUntil: "domcontentloaded"}); await page.waitForFunction(() => typeof cxNav === "function" && DB && DB.units && window.LIVE && LIVE.ready); await page.waitForTimeout(500); };
    const steps = () => sent.filter(x => x.table === "events").flatMap(x => x.rows).filter(r => ["visit", "bag", "checkout", "order"].includes(r.kind));
    await fn({page, context, go, sent, seen, steps, nav: async a => { await page.evaluate(x => cxNav(x), a); await page.waitForTimeout(250); }, kinds: () => steps().map(r => r.kind).filter((k, i, a) => k !== a[i - 1]).join(" ")});
    if (errors.length) throw new Error(errors.join(" | "));
  } finally { await browser.close(); }
};
