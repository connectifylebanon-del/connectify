/* 43: the used-phone sort button says the sort that is on. 44: Newest lists the newest arrivals first, Featured keeps its own order */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
for (const u of ["/used-iphone", "/used-samsung"]) test("43: " + u, withStore({}, async ({page, go}) => {
  await go(u); const s = page.locator('.cxpage:not([hidden]) select[data-act="ssort"], .cxpage:not([hidden]) select[data-act="usort"]').first();
  for (const [v, t] of [["new", "Newest"], ["high", "Price: High to Low"], ["low", "Price: Low to High"]]) { await s.selectOption(v); await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => document.querySelector('.cxpage:not([hidden]) select[data-act="ssort"], .cxpage:not([hidden]) select[data-act="usort"]').parentElement.querySelector(".us-pl").textContent), t); }
}));
