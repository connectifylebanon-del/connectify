/* 55: the gift box is wrapping, not a product: four products in it count as four */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("55: a gift box with four products counts four", withStore({}, async ({page, go, nav}) => {
  await go("/");
  await page.evaluate(() => { const used = new Set(); for (const w of [40, 20, 5, 14]) { const x = giftCatalog().find(x => x.p.id.startsWith("ph") && !used.has(x.p.id) && x.vs.some(v => v.v.p === w)); used.add(x.p.id); GB.sel.push({p: x.p, vi: x.vs.find(v => v.v.p === w).i}); } gbCheckout("", ""); });
  const n = () => page.evaluate(() => document.getElementById("count").textContent); assert.equal(await n(), "4"); assert.equal(await page.evaluate(() => cart.length), 5, "the order still carries the box");
  await nav("/used-iphone"); await page.click('[data-act="uadd"][data-u="u5"]'); await page.waitForTimeout(100); assert.equal(await n(), "5"); assert.match(await page.locator(".ck-pop").innerText(), /Review bag \(5\)/);
  await page.reload(); await page.waitForFunction(() => typeof cart !== "undefined" && cart.length === 6, null, {timeout: 20000}); assert.equal(await n(), "5", "also after a refresh");
}));
