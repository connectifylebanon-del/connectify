/* 11: under $79 of products in the gift box, Place order is off and the missing amount shows; at $79 it works again */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
const fill = (page, prices) => page.evaluate(want => { cart.length = 0; GB.sel.length = 0; const used = new Set();
  for (const w of want) { const x = giftCatalog().find(x => x.p.id.startsWith("ph") && !used.has(x.p.id) && x.vs.some(v => v.v.p === w)); used.add(x.p.id); GB.sel.push({p: x.p, vi: x.vs.find(v => v.v.p === w).i}); }
  cxNav("/gift-box"); }, prices);
test("11: Place order waits for the gift minimum", withStore({}, async ({page, go, nav, text, writes}) => {
  await go("/");
  await fill(page, [40, 20, 5, 14]); await page.click("#gpGo"); await page.waitForTimeout(200);
  const off = () => page.evaluate(() => document.getElementById("checkout").disabled);
  assert.equal(await off(), false, "$79 can be ordered"); assert.match(await text("#ckSide"), /Free gift wrapping/);
  await nav("/bag");
  const row = await page.evaluate(() => [...document.querySelectorAll(".ck-line")].findIndex(l => /^\$14/.test(l.querySelector(".ck-price").textContent)));
  await page.locator(".ck-line").nth(row).locator(".ck-rm").click(); await page.waitForTimeout(150);
  assert.match(await text(), /Add \$14 more/);
  await nav("/checkout"); assert.equal(await off(), true, "$65 can't be ordered");
  assert.match(await text("#ckFormSlot"), /Add \$14 more to your gift box to reach the \$79 minimum/); assert.doesNotMatch(await text("#ckSide"), /Free gift wrapping/);
  await page.fill("#oName", "Test"); await page.fill("#oPhone", "70000000"); await page.selectOption("#oArea", "Beirut"); await page.fill("#oAddr", "Test"); await page.press("#oName", "Enter"); await page.waitForTimeout(300);
  assert.equal(writes.filter(w => /orders/.test(w.url)).length, 0, "Enter doesn't send it either");
  await nav("/gift-box"); await page.evaluate(() => { const x = giftCatalog().find(x => x.p.id.startsWith("ph") && !GB.sel.some(s => s.p === x.p) && x.vs[0].v.p === 14); GB.sel.push({p: x.p, vi: x.vs[0].i}); cxNav("/"); cxNav("/gift-box"); });
  await page.click("#gpGo"); await page.waitForTimeout(200); assert.equal(await off(), false, "back at $79"); assert.match(await text("#ckSide"), /Free gift wrapping/);
}));
test("11: without the gift box, a small order still works", withStore({}, async ({page, go, nav}) => {
  await go("/"); await fill(page, [40, 20, 5, 14]); await page.click("#gpGo"); await page.waitForTimeout(150); await nav("/bag");
  await page.locator(".ck-line", {hasText: "Connectify gift box"}).locator(".ck-rm").click(); await page.waitForTimeout(150);
  await nav("/checkout"); assert.equal(await page.evaluate(() => document.getElementById("checkout").disabled), false);
}));
