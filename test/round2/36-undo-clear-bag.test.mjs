/* 36: Clear bag can be undone, gift box included, and every Remove button names its product */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const fill = page => page.evaluate(() => { cart.length = 0; GB.sel.length = 0; const used = new Set();
  for (const w of [40, 20, 5, 14]) { const x = giftCatalog().find(x => x.p.id.startsWith("ph") && !used.has(x.p.id) && x.vs.some(v => v.v.p === w)); used.add(x.p.id); GB.sel.push({p: x.p, vi: x.vs.find(v => v.v.p === w).i}); }
  gbCheckout("Maya", "Happy birthday"); const u = DB.units.find(u => u.id === "u5"); cart.push({key: "13|Pink|128|used|psim", kind: "phone", id: "13", unit: "u5", price: u.p, title: "iPhone 13", hex: "#FAE0D8", detail: "128GB, Pink, Used", cond: "used"}); renderCart(); });
const bag = page => page.evaluate(() => JSON.stringify([cart, GB.sel.map(s => [s.p.id, s.vi])]));
test("36: Undo brings back the whole bag, with its gift box", withStore({}, async ({page, go, nav, text}) => {
  await go("/"); await fill(page); await nav("/bag"); const before = await bag(page), shown = await text(".ck-lines");
  await page.click("[data-ckclear]"); await page.waitForTimeout(100); assert.match(await text(), /Your bag is empty/); assert.match(await text(), /Bag cleared/);
  assert.equal(await page.evaluate(() => localStorage.getItem("cx-bag")), "[]"); assert.equal(await page.evaluate(() => document.activeElement.textContent), "Undo");
  await nav("/shop-iphone"); await nav("/bag"); assert.match(await text(), /Bag cleared/, "still there after looking around");
  await page.click("[data-ckundo]"); await page.waitForTimeout(100); assert.equal(await bag(page), before); assert.equal(await text(".ck-lines"), shown);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("cx-bag")).length), 6); await nav("/checkout"); assert.equal(await page.evaluate(() => document.getElementById("checkout").disabled), false);
}));
test("36: a new item ends the undo, and nothing is offered in a bag that was simply empty", withStore({}, async ({page, go, nav, text}) => {
  await go("/bag"); assert.doesNotMatch(await text(), /Undo/);
  await nav("/used-iphone"); await page.click('[data-act="uadd"][data-u="u5"]'); await nav("/bag"); await page.click("[data-ckclear]"); await nav("/used-iphone"); await page.click('[data-act="uadd"][data-u="u5"]');
  await nav("/bag"); await page.locator(".ck-rm").first().click(); await page.waitForTimeout(80); assert.doesNotMatch(await text(), /Undo/);
}));
test("36: Remove and quantity buttons say which product", withStore({}, async ({page, go, nav}) => {
  await go("/"); await fill(page); await nav("/bag");
  const r = await page.evaluate(() => [...document.querySelectorAll(".ck-line")].map(l => ({t: l.querySelector("h2").textContent, b: [...l.querySelectorAll("button")].map(b => b.getAttribute("aria-label") || "")})));
  assert.equal(r.length, 6); for (const x of r) for (const b of x.b) assert.ok(b.includes(x.t), `"${b}" names ${x.t}`);
}));
