/* 38: a first visit downloads less: descriptions come when a product is opened, the 3D box only on the home page, and no picture is loaded for nothing */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs"; import {readCatalogue} from "../../scripts/split-descriptions.mjs";
const watch = page => { const l = [], w = []; page.on("request", r => { const u = new URL(r.url()); if (u.hostname === "127.0.0.1") l.push(u.pathname); }); page.on("console", m => { if (/preloaded using link preload but not used/.test(m.text()) && /127\.0\.0\.1/.test(m.text())) w.push(m.text()); }); return {l, w}; };
test("38: the product list is less than half its old size, with no description lost", () => {
  assert.ok(zlib.brotliCompressSync(fs.readFileSync(path.join(ROOT, "js/catalog.js")), {params: {[zlib.constants.BROTLI_PARAM_QUALITY]: 9}}).length < 260000);
  const all = readCatalogue(ROOT); assert.ok(all.length > 1550); assert.ok(all.every(x => typeof x[6] === "string"), "every product's text is found"); assert.ok(all.filter(x => x[6].length > 100).length > 1500);
  for (const f of fs.readdirSync(path.join(ROOT, "js/text"))) assert.ok(all.some(x => x[0] in JSON.parse(fs.readFileSync(path.join(ROOT, "js/text", f)))), f);
});
test("38: home gets the 3D box, other pages don't until you go home, and nothing is preloaded for nothing", withStore({}, async ({page, go, nav}) => {
  const {l, w} = watch(page); await go("/buy-iphone-13"); await page.waitForTimeout(4000); assert.deepEqual(l.filter(u => /hero3d|\.glb|poster-boxc|js\/text/.test(u)), []);
  await nav("/"); await page.waitForTimeout(5000); assert.equal(l.filter(u => /hero3d/.test(u)).length, 1); assert.ok(l.some(u => /gift-box\.glb/.test(u))); assert.equal(await page.evaluate(() => !!window.HERO3), true); assert.deepEqual(w, []);
}));
test("38: a product page brings its own text, once", withStore({}, async ({page, go, nav, text}) => {
  const {l} = watch(page); await go("/"); const [a, b] = await page.evaluate(() => PHI.filter(p => p.far === 3 && !phHidden(p)).slice(0, 2).map(p => p.h));
  await nav("/p-" + a); await page.waitForFunction(() => document.querySelector(".pp-sec .pd li,.pp-sec .pd p"), null, {timeout: 5000}); assert.doesNotMatch(await text(), /Loading the details/); await nav("/p-" + b); assert.ok(await page.locator(".pp-sec .pd li,.pp-sec .pd p").count() > 0); assert.deepEqual(l.filter(u => /js\/text/.test(u)), ["/js/text/3.json"]);
  assert.ok((await page.evaluate(() => document.querySelector('meta[name="description"]').content)).length > 60);
}));
test("38: if the text can't load, the page says so and tries again", withStore({}, async ({page, go, text}) => {
  let fail = true; await page.route("**/js/text/**", r => fail ? r.abort() : r.fallback()); await go("/"); const h = await page.evaluate(() => PHI.find(p => p.far === 5 && !phHidden(p)).h); await go("/p-" + h); await page.waitForTimeout(500); assert.match(await text(), /The details didn.t load/);
  fail = false; await page.click("[data-textagain]"); await page.waitForFunction(() => document.querySelector(".pp-sec .pd li,.pp-sec .pd p"), null, {timeout: 5000}); assert.doesNotMatch(await text(), /didn.t load/);
}));
test("38: staff see every description in the admin, and an unloaded one can't be wiped by mistake", withStore({}, async ({page, go}) => {
  const hold = []; let open = false; await page.route("**/js/text/**", r => open ? r.fallback() : hold.push(r)); await go("/"); await page.evaluate(() => { LIVE.staff = true; setAdmin(true); window.go("cat"); cadm.open.add(PHI.find(p => !isTablet(p) && !phDel(p)).id); renderCatalog(); }); await page.waitForTimeout(300);
  assert.ok(await page.locator("[data-cdesc]").count() > 0); assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[data-cdesc]")].filter(t => !t.disabled && PHmap.get(t.closest("[data-c]").dataset.c).far != null).length), 0);
  await page.evaluate(() => { const t = document.querySelector("[data-cdesc][disabled]"); t.disabled = false; t.value = ""; t.dispatchEvent(new Event("change", {bubbles: true})); }); assert.equal(await page.evaluate(() => Object.values(DB.ph || {}).some(o => o.desc != null)), false);
  open = true; for (const r of hold) await r.fallback(); await page.waitForFunction(() => !PHI.some(p => p.far != null), null, {timeout: 10000}); await page.evaluate(() => { document.activeElement.blur(); renderCatalog(); }); assert.equal(await page.locator("[data-cdesc][disabled]").count(), 0); assert.equal(await page.evaluate(() => [...document.querySelectorAll("[data-cdesc]")].every(t => t.value === (PHmap.get(t.closest("[data-c]").dataset.c).desc || ""))), true);
}));
