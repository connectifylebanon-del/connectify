/* 51: the four security headers are sent and nothing the site needs is blocked by them */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const all = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")).headers.find(h => h.source === "/(.*)").headers, H = Object.fromEntries(all.map(h => [h.key, h.value]));
const listen = page => { const l = []; page.on("console", m => { if (/Content Security Policy|violates|MIME type/i.test(m.text())) l.push(m.text().slice(0, 240)); }); return l; };
test("51: four headers, on every address", () => {
  assert.equal(H["X-Frame-Options"], "SAMEORIGIN"); assert.equal(H["X-Content-Type-Options"], "nosniff"); assert.equal(H["Referrer-Policy"], "strict-origin-when-cross-origin");
  const p = H["Content-Security-Policy"]; for (const d of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'"]) assert.ok(p.includes(d), d); assert.doesNotMatch(p, /'unsafe-eval'| \*|script-src[^;]* https:( |;)/);
});
test("51: every address the site is written to load from is allowed", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), p = H["Content-Security-Policy"];
  for (const m of html.matchAll(/\.src="(https:\/\/[^/"]+)[^"]*\.js"/g)) assert.ok(p.match(/script-src[^;]*/)[0].includes(m[1]), m[1]);
  for (const m of html.matchAll(/url\(["']?(https:\/\/[^/"')]+)[^)]*\) format/g)) assert.ok(p.match(/font-src[^;]*/)[0].includes(m[1]), m[1]);
  assert.ok(p.match(/connect-src[^;]*/)[0].includes(html.match(/https:\/\/\w+\.supabase\.co/)[0]));
});
for (const width of [1280, 390]) test("51: no page has anything blocked, at " + width, withStore({width}, async ({page, go, nav, errors}) => {
  const bad = listen(page); await go("/"); await page.waitForTimeout(2500); assert.equal(await page.evaluate(() => !!window.HERO3), true);
  for (const u of ["/buy-iphone-17", "/shop-iphone", "/used-iphone", "/used-samsung", "/apple-accessories", "/accessories-all", "/gift-box", "/trade-in", "/how-to-order", "/bag", "/checkout", "/"]) { await nav(u); await page.waitForTimeout(400); }
  await nav("/p-" + await page.evaluate(() => PHI.find(p => !phHidden(p) && p.far != null).h)); await page.waitForTimeout(500);
  assert.deepEqual(bad, []); assert.deepEqual(errors, []);
}));
test("51: outside pictures, fonts, the database and the stock-import tool get through; a stranger's script doesn't", withStore({}, async ({page, go}) => {
  const bad = listen(page), seen = []; await page.route(/^https:\/\//, r => { const u = r.request().url(); seen.push(u); const cors = {"access-control-allow-origin": "*"}; return /\.js$/.test(u) ? r.fulfill({status: 200, headers: cors, contentType: "text/javascript", body: "window.LOADED=(window.LOADED||0)+1;window.XLSX=window.XLSX||{}"}) : r.fulfill({status: 200, headers: cors, contentType: "application/json", body: "[]"}); });
  await go("/"); await page.evaluate(async () => { await loadXLSX(); for (const u of ["https://cdn.shopify.com/a.webp", "https://m.media-amazon.com/a.jpg", "https://store.storeimages.cdn-apple.com/a.png", "https://any-shop.example/photo.jpg"]) new Image().src = u; await fetch(document.documentElement.innerHTML.match(/https:\/\/\w+\.supabase\.co/)[0] + "/rest/v1/x"); await (await fetch("data:image/png;base64,AAAA")).blob(); await new Promise(ok => { const w = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"]))); w.onmessage = ok; }); });
  await page.waitForTimeout(400); assert.deepEqual(bad, []); assert.equal(await page.evaluate(() => window.LOADED), 1); for (const h of ["cdn.shopify.com", "m.media-amazon.com", "store.storeimages.cdn-apple.com", "any-shop.example", "supabase.co", "fonts.gstatic.com"]) assert.ok(seen.some(u => u.includes(h)), h);
  await page.evaluate(() => new Promise(done => { const s = document.createElement("script"); s.src = "https://stranger.example/x.js"; s.onerror = done; s.onload = done; document.head.appendChild(s); })); assert.equal(await page.evaluate(() => window.LOADED), 1); assert.equal(bad.length, 1);
}));
test("51: staff can open every admin page", withStore({}, async ({page, go, errors}) => {
  const bad = listen(page); await go("/"); await page.evaluate(() => { LIVE.staff = true; setAdmin(true); }); const pages = await page.evaluate(() => [...document.querySelectorAll("[id^=ap-]")].map(e => e.id.slice(3))); assert.ok(pages.length > 3);
  for (const p of pages) { await page.evaluate(p => go(p), p); await page.waitForTimeout(400); } assert.deepEqual(bad, []); assert.deepEqual(errors, []);
}));
