/* "watch 7" typed without a brand. In Samsung accessories it is a Galaxy Watch, in Apple accessories an Apple Watch.
   In the main search it can be either, so the page never answers "Apple Watch 41mm, 45mm" to somebody who didn't write Apple */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const box = {}; box.globalThis = box; vm.createContext(box); vm.runInContext(fs.readFileSync(path.join(ROOT, "js/fit.js"), "utf8"), box);
const ask = (q, shelf) => { const r = box.CXFit.query(q, null, null, shelf); return r.label + (r.rest ? " | " + r.rest : ""); };
const PHONE = {width: 390, height: 844}, TYPED = {"watch 7": "Galaxy Watch 7", "watch 8": "Galaxy Watch 8", "watch 9": "Galaxy Watch 9", "watch ultra": "Galaxy Watch Ultra"};
const shelf = page => page.evaluate(() => { const c = document.querySelector(".cxpage:not([hidden])"), e = c.querySelector(".ap-empty"); return {names: [...c.querySelectorAll(".ap-card h3")].map(x => x.innerText), empty: e ? e.innerText : "", wa: e && e.querySelector("a") ? decodeURIComponent(e.querySelector("a").href) : ""}; });
const header = page => page.evaluate(() => { const r = document.querySelector("#hsRes"), n = r.querySelector(".hsnone"); return {rows: [...r.querySelectorAll(".hsi")].map(b => ({i: b.dataset.i, name: b.querySelector("b").textContent, note: b.querySelector("small").textContent})), none: n ? n.innerText : "", wa: n ? decodeURIComponent(n.querySelector("a").href) : ""}; });

test("the reader: the shelf decides, and a brand that was typed always wins", () => {
  for (const [q, want] of Object.entries(TYPED)) { assert.equal(ask(q, "samsung"), want); assert.equal(ask(q + " band", "samsung"), want + " | band"); assert.equal(ask(q, "apple"), ask("apple " + q)); assert.match(ask(q, "apple"), /^Apple Watch/); }
  for (const s of ["samsung", "apple", "others", undefined]) { assert.equal(ask("apple watch 7", s), "Apple Watch 41mm, 45mm"); assert.equal(ask("galaxy watch 7", s), "Galaxy Watch 7"); assert.equal(ask("samsung watch ultra band", s), "Galaxy Watch Ultra | band"); }
  assert.equal(ask("samsung band watch 8"), "Galaxy Watch 8 | band"); assert.equal(ask("watch 7 44mm", "samsung"), "Galaxy Watch 7 | 44mm");
});
test("the reader: a size is never read as a Galaxy Watch number", () => { for (const q of ["galaxy watch 44mm", "watch 44mm", "watch 40 mm band", "45mm band"]) { const r = box.CXFit.query(q, null, null, "samsung"); assert.deepEqual([...r.keys], [], q); } });
test("the reader: without a brand and outside those two shelves the name stays open", () => {
  for (const [q, want] of Object.entries({"watch 7": "Watch 7", "watch 9 band": "Watch 9 | band", "watch ultra": "Watch Ultra", "watch series 7 band": "Watch Series 7 | band", "watch se": "Watch SE", "watch 45mm": "Watch 45mm", "watch 7 45mm": "Watch 7 45mm"})) assert.equal(ask(q), want, q);
  const r = box.CXFit.query("watch 7"); assert.ok(r.has("watch:41") && r.has("watch:45") && r.has("gwatch:7") && !r.has("gwatch:8"));
});
for (const [device, size] of Object.entries({phone: PHONE, laptop: {}})) test(`${device}: Samsung accessories read "watch 7", 8, 9 and Ultra as a Galaxy Watch`, withStore(size, async ({page, go, nav, text}) => {
  await go("/"); const made = (n, band) => page.evaluate(([k, b]) => PHI.filter(p => !phHidden(p) && fitOf(p).keys.includes("gwatch:" + k) && (!b || /band/i.test(p.name + p.sub))).map(p => p.name).sort(), [n, band]);
  assert.ok((await made("8", true)).length >= 3 && (await made("9", true)).length >= 3 && (await made("ultra", true)).length >= 1);
  for (const [q, name] of Object.entries(TYPED)) for (const more of ["", " band"]) { await nav("/samsung-accessories-all?q=" + encodeURIComponent(q + more)); const r = await shelf(page); assert.doesNotMatch(await text(), /Apple Watch \d|4[0-9]mm/, q + more);
    const want = await made(q.slice(6), more); assert.deepEqual(r.names.sort(), want, q + more); if (!want.length) { assert.ok(r.empty.startsWith(`We have nothing for the ${name} `), r.empty); assert.match(r.wa, new RegExp("for the " + name + "\\?")); } }
  await nav("/samsung-accessories-all?q=apple+watch+7"); assert.match((await shelf(page)).empty, /Apple Watch 41mm, 45mm/, "written, so it is answered");
}));
test("Apple accessories stay as they were: an Apple Watch, in the same sizes and order", withStore({}, async ({page, go, nav}) => {
  await go("/"); for (const q of [...Object.keys(TYPED), "watch 8 band", "watch 7 charger", "watch 44mm"]) { await nav("/apple-accessories-all?q=" + encodeURIComponent(q)); const a = await shelf(page); await nav("/apple-accessories-all?q=" + encodeURIComponent("apple " + q)); const b = await shelf(page);
    assert.ok(a.names.length > 3, q); assert.deepEqual(a.names, b.names, q); assert.ok(!a.names.some(n => /for Samsung Galaxy Watch/.test(n)), q); }
  await nav("/apple-accessories-all?q=watch+7+zzkw"); assert.match((await shelf(page)).empty, /Apple Watch 41mm, 45mm/);
}));
for (const [device, size] of Object.entries({phone: PHONE, laptop: {}})) test(`${device}: the main search shows both makers and doesn't decide for the customer`, withStore(size, async ({page, go, search}) => {
  await go("/"); for (const q of ["watch 8", "watch 9 band"]) { const r = await search(q); assert.ok(r.some(x => /Samsung Galaxy Watch 8 & 9/.test(x.name)), q); assert.ok(r.some(x => /Apple Watch/.test(x.name + x.note)), q); }
  for (const q of ["watch 7", "watch 8", "watch 9", "watch ultra"]) { await search(q + " zzkw"); const r = await header(page); assert.doesNotMatch(r.none + r.wa, /Apple|Galaxy|4[0-9]mm/, r.none); assert.ok(r.none.startsWith("We have nothing for the W" + q.slice(1).replace("ultra", "Ultra")), r.none); }
  await search("apple watch 7 zzkw"); assert.match((await header(page)).none, /Apple Watch 41mm, 45mm/); await search("galaxy watch 8 band"); assert.ok((await header(page)).rows.every(x => !/Apple Watch/.test(x.name + x.note)));
}));
test("a band opened from \"watch 7\" has no size chosen; from \"apple watch 45mm\" it has", withStore({}, async ({page, go, search}) => {
  const chosen = () => page.evaluate(() => { const F = fitOf(PHI.find(p => cxProductPath(p) === location.pathname)); return [...document.querySelectorAll(`.pp-opt [data-ppo="${F.k}"][aria-pressed="true"]`)].map(b => b.dataset.v); });
  for (const [q, want] of [["watch 7 lito clear case", []], ["apple watch 45mm lito clear case", ["45mm"]]]) { await go("/"); const row = (await search(q)).find(r => /Lito Watch Clear Case/.test(r.name)); assert.ok(row, q); await page.click(`#hsRes [data-i="${row.i}"]`); await page.waitForTimeout(150); assert.deepEqual(await chosen(), want, q); }
}));
test("chargers: \"watch 7 charger\" finds those for either maker, under \"Not made for one model\"", withStore({}, async ({page, go}) => {
  await go("/"); const n = await page.evaluate(() => { const f = q => storeItems().filter(x => x.p && siteGen(x, q)).map(x => x.id); return {any: f("watch 7 charger"), a: f("apple watch 7 charger"), g: f("galaxy watch 7 charger")}; });
  assert.ok(n.a.length && n.g.length); assert.deepEqual([...n.any].sort(), [...new Set([...n.a, ...n.g])].sort());
}));
