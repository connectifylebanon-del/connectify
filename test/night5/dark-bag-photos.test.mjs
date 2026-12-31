/* dark mode: Apple's colour photos of the iPhones are wide pictures with the phone small in the middle. In the bag, the checkout and "Added to bag"
   the phone fills its frame like the other photos. Measured on the screen itself. Light mode and every other photo keep their own drawing */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const theme = (page, t) => page.evaluate(t => { if ((document.documentElement.dataset.theme || "dark") !== t) document.querySelector("#themeBtn").click(); }, t);
/* one used phone per picture asked for */
const fill = (page, wide) => page.evaluate(wide => { const seen = new Set(), was = document.documentElement.dataset.theme; document.documentElement.dataset.theme = "dark"; cart.length = 0;
  for (const m of allModels()) for (const [c, hex] of m.colors) { const src = (colourPic(m, c) || {u: ""}).u, w = /phd\/ext\/apl_iphone(?!-duo)/.test(src); if (w !== wide || seen.has(m.id)) continue; seen.add(m.id);
    const id = "t-" + m.id; DB.units = DB.units.filter(u => u.id !== id); DB.units.push({id, m: m.id, c, st: m.st[0], cond: "used", sim: Object.keys(SIMS)[0], qty: 1, p: 100, bat: 0}); cart.push({key: [m.id, c, m.st[0], "used", "x"].join("|"), kind: "phone", id: m.id, unit: id, price: 100, title: m.name, hex, detail: c, cond: "used"}); }
  if (was) document.documentElement.dataset.theme = was; else delete document.documentElement.dataset.theme; renderCart(); return cart.length; }, wide);
const TILES = {"/bag": ".cxpage:not([hidden]) .ck-line .ck-pic", "/checkout": ".cxpage:not([hidden]) .ck-mini .ck-pic"};
async function settle(page, sel) { await page.evaluate(async s => { for (const e of document.querySelectorAll(s)) { const i = e.querySelector("img"); if (!i) continue; i.loading = "eager"; if (!i.complete) await new Promise(r => { i.onload = i.onerror = r; }); await i.decode().catch(() => {}); } }, sel); await page.waitForTimeout(150); }
/* only the page itself: the floating Back button may lie over a photo */
const bare = page => page.addStyleTag({content: "#cxBackFl{visibility:hidden!important}"});
/* the part of the tile that isn't its backdrop, as fractions of the frame a photo gets (70% wide, 86% high) */
async function seen(page, tile) { const png = (await tile.screenshot()).toString("base64"); return page.evaluate(async b => { const i = new Image(); i.src = "data:image/png;base64," + b; await i.decode(); const c = document.createElement("canvas"), W = c.width = i.width, H = c.height = i.height, x = c.getContext("2d"); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, W, H).data;
  let l = W, r = 0, t = H, m = 0; for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) { const k = (yy * W + xx) * 4; if (Math.max(d[k], d[k + 1], d[k + 2]) > 40) { l = Math.min(l, xx); r = Math.max(r, xx + 1); t = Math.min(t, yy); m = Math.max(m, yy + 1); } }
  return {w: (r - l) / W / .7, h: (m - t) / H / .86, dx: (l + r) / 2 / W - .5, dy: (t + m) / 2 / H - .5}; }, png); }
const good = (s, px, what) => { const e = 2.5 / px; assert.ok(Math.max(s.w, s.h) > .92 - e, what + " fills its frame: " + JSON.stringify(s)); assert.ok(s.w <= 1.01 + e && s.h <= 1.01 + e, what + " is not cut: " + JSON.stringify(s)); assert.ok(Math.abs(s.dx) < .02 + e && Math.abs(s.dy) < .02 + e, what + " in the middle: " + JSON.stringify(s)); };
for (const [device, size] of Object.entries({phone: {width: 390, height: 844}, laptop: {}})) test(`${device}: every iPhone fills its frame in the dark bag and checkout`, withStore(size, async ({page, go, nav}) => {
  await go("/"); await theme(page, "dark"); await bare(page); const n = await fill(page, true); assert.ok(n > 15, String(n));
  for (const [at, sel] of Object.entries(TILES)) { await nav(at); await settle(page, sel); const ts = await page.locator(sel).all(); assert.equal(ts.length, n); const names = await page.evaluate(() => cart.map(i => i.title));
    for (let i = 0; i < n; i++) good(await seen(page, ts[i]), (await ts[i].boundingBox()).width, at + " " + names[i]); }
}));
for (const [device, size] of Object.entries({phone: {width: 390, height: 844}, laptop: {}})) test(`${device}: and in "Added to bag"`, withStore(size, async ({page, go}) => {
  await go("/"); await theme(page, "dark"); await bare(page); const n = await fill(page, true); const all = await page.evaluate(() => cart.splice(0));
  for (const k of [0, 4, 9, n - 1]) { await page.evaluate(it => { cart.push(it); renderCart(); openCart(true); }, all[k]); const sel = ".ck-pop.on .ck-pic"; await page.waitForSelector(sel); await settle(page, sel); await page.waitForTimeout(400); const t = page.locator(sel); good(await seen(page, t), 56, all[k].title); }
}));
test("light mode, and every photo that isn't one of these, are drawn as before", withStore({width: 390, height: 844}, async ({page, go, nav}) => {
  const how = sel => page.evaluate(s => [...document.querySelectorAll(s + " img")].map(i => { const c = getComputedStyle(i); return [c.objectFit, c.transform].join(); }), sel);
  // Apple's own server is blocked in the tests: a picture of ours answers in its place, so the light photo loads and is swapped when the theme changes
  const own = fs.readFileSync(path.join(ROOT, "img/phones/13.webp")); await page.route("**/as-images.apple.com/**", r => r.fulfill({status: 200, contentType: "image/webp", body: own}));
  await go("/"); await fill(page, true); await theme(page, "light"); for (const [at, sel] of Object.entries(TILES)) { await nav(at); const h = await how(sel); assert.ok(h.length > 15); assert.deepEqual([...new Set(h)], ["contain,none"], at + " light"); }
  await nav("/bag"); await theme(page, "dark"); assert.ok(!(await how(TILES["/bag"])).includes("contain,none"), "switched while the bag is open"); await theme(page, "light"); assert.deepEqual([...new Set(await how(TILES["/bag"]))], ["contain,none"], "and back");
  await theme(page, "dark"); await fill(page, false); await page.evaluate(() => { const p = PHI.find(p => !phHidden(p) && p.vars.length === 1 && phV(p, 0).ok); cart.push({key: "ph:" + p.id + ":0", kind: "ph", id: p.id, vi: 0, title: p.name, detail: "", price: 5, dept: p.dept});
    const u = DB.units.find(u => u.id === "t-" + cart[0].id), m = allModels().find(m => m.colors.some(c => /ext\/apl_iphone(?!-duo)/.test((colourPic(m, c[0]) || {u: ""}).u))); DB.units.push({...u, id: "t-own", m: m.id, c: m.colors[0][0], photos: ["img/phones/13.webp"]}); cart.push({key: "own", kind: "phone", id: m.id, unit: "t-own", price: 1, title: "own photo", hex: "#000", detail: "", cond: "used"}); renderCart(); });
  for (const [at, sel] of Object.entries(TILES)) { await nav(at); const h = await how(sel); assert.ok(h.length > 10); assert.deepEqual([...new Set(h)], ["contain,none"], at + " other photos"); }
}));
