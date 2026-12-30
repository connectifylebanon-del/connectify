/* "iPad Air 11 pencil" said we had nothing, although we sell pens. They are shown under "Not made for one model", never as made for that iPad,
   without the pens whose own description rules it out. test/fixtures/pens.json says what each description states, checked by eye. */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const PENS = JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/pens.json"), "utf8")), LINE = "Not made for one model", PHONE = {width: 390, height: 844};
const by = (...w) => Object.keys(PENS).filter(id => w.includes(PENS[id].works)).sort(), ANY = "any touchscreen", Y18 = "iPads from 2018", TEN = "iPad 10 and above", OLD = "iPads from 2018 to 2021";
const found = (page, q) => page.evaluate(t => storeItems().filter(x => x.p && siteMatch(x, t)).map(x => x.id).sort(), q);
const box = page => page.evaluate(() => { const e = document.querySelector("#hsRes"); return {heads: [...e.querySelectorAll(".hsh")].map(h => h.textContent), text: e.innerText}; });

for (const [device, size] of Object.entries({phone: PHONE, laptop: {}})) test(`${device}: "iPad Air 11 pencil" and "iPad Pro 13 stylus" show our pens under one clear line`, withStore(size, async ({page, go, search}) => {
  await go("/"); for (const q of ["iPad Air 11 pencil", "iPad Pro 13 stylus", "قلم ايباد اير 11"]) { const rows = await search(q), b = await box(page); assert.ok(rows.length >= 8, `${q}: ${rows.length}`); assert.deepEqual(b.heads, [LINE], q); assert.doesNotMatch(b.text, /We have nothing|Fits/, q); assert.deepEqual(await found(page, q), by(ANY, Y18, TEN), q); }
}));
test("a pen whose description rules that iPad out is left out", withStore({}, async ({page, go}) => {
  await go("/"); for (const [q, want] of [["ipad 11 pencil", [ANY, Y18, TEN]], ["ipad 10th gen pen", [ANY, Y18, TEN]], ["ipad air 13 stylus pen", [ANY, Y18, TEN]], ["ipad mini 7 pencil", [ANY, Y18, TEN]], ["ipad 9 pencil", [ANY, Y18, OLD]], ["ipad 6th gen stylus", [ANY, Y18, OLD]], ["ipad mini 6 pen", [ANY, Y18, OLD]], ["ipad mini 5 pen", [ANY, Y18, OLD]], ["ipad air 3 pencil", [ANY, Y18, OLD]],
    ["ipad 5th gen pencil", [ANY]], ["ipad mini 4 pencil", [ANY]], ["ipad air 2 pencil", [ANY]], ["ipad pro 10.5 pencil", [ANY]],
    ["ipad pro 11 pencil", [ANY, Y18]], ["ipad air 5 pencil", [ANY, Y18]], ["ipad pro 12.9 pencil", [ANY]], ["ipad air pencil", [ANY]],   // one name for several years: only what suits every one of them
    ["tab s9 pen", [ANY]], ["iphone 13 stylus", [ANY]]]) assert.deepEqual(await found(page, q), by(...want), q);
}));
test("other ways to write it: a chip, a year, a brand, \"apple pencil\", French", withStore({}, async ({page, go}) => {
  await go("/"); for (const q of ["ipad air 11 m3 pencil", "ipad pro 13 2024 pencil", "ipad pro 13 apple pencil", "stylet ipad air 11", "ipad air 11 pens", "ipad pro 13 stylus pen"]) assert.deepEqual(await found(page, q), by(ANY, Y18, TEN), q);
  const names = await page.evaluate(() => storeItems().filter(x => x.p && siteMatch(x, "ipad air 11 hoco pen")).map(x => x.name)); assert.ok(names.length === 3 && names.every(n => /hoco/i.test(n)), names.join());
}));
test("cases stay strict, also one with a pen holder, and pens don't slip into other searches", withStore({}, async ({page, go, search}) => {
  await go("/"); const gen = q => page.evaluate(t => storeItems().filter(x => x.p && siteGen(x, t)).map(x => x.id), q);
  for (const q of ["ipad air 11 case", "ipad air 11 case with pen holder", "ipad air 11 pen holder", "ipad pro 13 glass", "ipad air 11"]) assert.deepEqual(await gen(q), [], q);
  const rows = await search("ipad air 11 pen holder"); assert.ok(rows.length && rows.every(r => /^Fits: .*Air 11/.test(r.note)));
  for (const q of ["ipad air 11 charger", "ipad air 11 stand", "iphone 13 holder"]) { const g = await gen(q); assert.ok(g.length > 5, q); assert.deepEqual(g.filter(id => PENS[id]), [], q); }
}));
test("the accessories list and the gift box show them too, and no page says a pen fits", withStore(PHONE, async ({page, go, nav}) => {
  await go("/"); for (const u of ["/apple-accessories-all", "/accessories-all"]) { await nav(u + "?q=" + encodeURIComponent("ipad air 11 pencil")); const r = await page.evaluate(() => ({first: document.querySelector("#apList .ap-grid").firstElementChild.textContent, cards: document.querySelectorAll(".ap-card").length, fits: document.querySelectorAll(".ap-fits").length})); assert.deepEqual([r.first, r.fits], [LINE, 0], u); if (u[1] === "a" && /^\/apple/.test(u)) assert.equal(r.cards, by(ANY, Y18, TEN).length); }
  await nav("/gift-box"); await page.fill("#gpQ", "ipad pro 13 stylus"); await page.waitForTimeout(300); assert.deepEqual(await page.evaluate(() => [document.querySelectorAll("#gpGrid .gen-h").length, document.querySelectorAll(".gp-item").length > 4]), [1, true]);
  await nav("/"); await nav(await page.evaluate(() => cxProductPath(PHI.find(p => p.id === "ph7497381249091")))); assert.equal(await page.locator(".pp-fits").count(), 0);
}));
test("the other words of an iPad search count, before or after it", withStore({}, async ({page, go}) => {
  await go("/"); const rest = q => page.evaluate(t => fitQuery(t).rest, q); for (const [q, want] of [["case ipad air 11", "case"], ["ipad air 11 inch case", "case"], ["ipad air 11 black case", "black case"], ["ipad pro 13 m4 pencil", "pencil"], ["ipad 10th gen case", "case"], ["ipad 11 a16 case", "case"], ["ipad mini 6", ""]]) assert.equal(await rest(q), want, q);
  const cases = await found(page, "ipad air 11 case"); assert.ok(cases.length > 2); assert.deepEqual(await found(page, "case ipad air 11"), cases);
}));
test("every pen in the shop has its line in the list checked by eye", withStore({}, async ({page, go}) => {
  await go("/"); const pens = await page.evaluate(() => PHI.filter(p => !phHidden(p) && /\b(pens?|pencils?|stylus)\b/i.test(p.name) && !/case|cover/i.test(p.name)).map(p => p.id).sort()); assert.deepEqual(pens, Object.keys(PENS).sort());
}));
