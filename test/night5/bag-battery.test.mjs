/* the bag and the checkout say the battery health of a used phone, as its own window does. Not known: "Battery health: ask us". Nothing on new phones, open box phones and accessories */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const ASK = "Battery health: ask us";
const put = (page, ids) => page.evaluate(ids => { cart.length = 0; for (const id of ids) { const u = DB.units.find(u => u.id === id), m = modelById(u.m); cart.push({key: [u.m, u.c, u.st, u.cond, u.sim].join("|") + "|" + id, kind: "phone", id: m.id, unit: u.id, price: u.p || null, title: m.name, hex: hexOf(m, u.c), detail: `${fmtGB(u.st)}, ${u.c}, ${CONDS[u.cond].label}`, cond: u.cond}); } renderCart(); }, ids);
const lines = page => page.evaluate(() => [...document.querySelectorAll(".cxpage:not([hidden]) .ck-line, .cxpage:not([hidden]) .ck-mini li")].map(e => ({text: e.innerText.replace(/\s+/g, " "), fits: e.scrollWidth <= e.clientWidth + 1 && [...e.querySelectorAll("p, small")].every(x => x.scrollWidth <= x.clientWidth + 1)})));
const said = t => (t.match(/Battery health[^A-Z]*?(\d+%|ask us)/g) || []);
for (const [device, size] of Object.entries({phone: {width: 390, height: 844}, "small phone": {width: 320, height: 640}, laptop: {}})) for (const theme of ["dark", "light"]) test(`${device}, ${theme}: every used phone says it once in the bag and once in the checkout`, withStore(size, async ({page, go, nav}) => {
  await go("/"); await page.evaluate(t => { if ((document.documentElement.dataset.theme || "dark") !== t) document.querySelector("#themeBtn").click(); }, theme);
  const us = await page.evaluate(() => { const u = DB.units.find(u => u.cond === "used" && u.qty > 0 && !unitFault(u)); DB.units.push(Object.assign({}, u, {id: "t-85", bat: 85}), Object.assign({}, u, {id: "t-none", bat: 0}), Object.assign({}, u, {id: "t-open", cond: "open", bat: 97}), Object.assign({}, u, {id: "t-new", cond: "new", bat: 100}));
    return DB.units.filter(u => u.qty > 0 && u.cond !== "ask" && !unitFault(u)).map(u => ({id: u.id, bat: u.bat, used: u.cond === "used"})); });
  assert.ok(us.some(u => u.used && u.bat) && us.some(u => u.used && !u.bat)); await put(page, us.map(u => u.id));
  for (const at of ["/bag", "/checkout"]) { await nav(at); const ls = await lines(page); assert.equal(ls.length, us.length, at);
    ls.forEach((l, i) => { assert.deepEqual(said(l.text), !us[i].used ? [] : [us[i].bat ? `Battery health ${us[i].bat}%` : ASK], at + " " + us[i].id + ": " + l.text); assert.equal(l.fits, true, at + " " + l.text); }); }
}));
test("added with the real button, and still there after a refresh", withStore({width: 390, height: 844}, async ({page, go, nav}) => {
  await go("/"); await nav("/used-iphone"); const id = await page.evaluate(() => { const b = [...document.querySelectorAll('.us-card [data-act="uadd"]')].find(b => !b.disabled); b.click(); return b.dataset.u; }), bat = await page.evaluate(i => DB.units.find(u => u.id === i).bat, id);
  for (const at of ["/bag", "/checkout"]) { await nav(at); assert.deepEqual(said((await lines(page))[0].text), [bat ? `Battery health ${bat}%` : ASK], at); await go(at); assert.deepEqual(said((await lines(page))[0].text), [bat ? `Battery health ${bat}%` : ASK], at + " after a refresh"); }
}));
test("a used phone that is no longer in the stock list", withStore({}, async ({page, go, nav}) => {
  await go("/"); await page.evaluate(() => { const u = DB.units.find(u => u.cond === "used" && u.bat && !unitFault(u)), m = modelById(u.m); cart.length = 0; cart.push({key: [u.m, u.c, u.st, u.cond, u.sim].join("|"), kind: "phone", id: m.id, unit: "gone", price: 100, title: m.name, hex: "#000", detail: "x"}); renderCart(); });
  for (const at of ["/bag", "/checkout"]) { await nav(at); assert.deepEqual(said((await lines(page))[0].text), [ASK], at + ": never the battery of another phone"); }
}));
test("accessories and the gift box line say nothing about a battery, and the order itself is as before", withStore({}, async ({page, go, nav}) => {
  await go("/"); const id = await page.evaluate(() => DB.units.find(u => u.cond === "used" && u.bat && !unitFault(u)).id); await put(page, [id]); const detail = await page.evaluate(() => cart[0].detail);
  await page.evaluate(() => { const p = PHI.find(p => !phHidden(p) && p.vars.length === 1 && phV(p, 0).ok && phV(p, 0).p > 0); cart.push({key: "ph:" + p.id + ":0", kind: "ph", id: p.id, vi: 0, title: p.name, detail: fitDetail(p, 0), price: phV(p, 0).p, dept: p.dept}); renderCart(); });
  for (const at of ["/bag", "/checkout"]) { await nav(at); const ls = await lines(page); assert.equal(said(ls[0].text).length, 1); assert.equal(said(ls[1].text).length, 0); } assert.equal(await page.evaluate(() => cart[0].detail), detail);
}));
