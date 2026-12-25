/* 21: the accessories page finds products whatever the order of the words, like the header search */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("21: words in any order, and one-word spellings", withStore({}, async ({page, go, nav}) => {
  await go("/apple-accessories-all"); const find = async q => { await page.locator(".cxpage:not([hidden]) input[type=search], .cxpage:not([hidden]) #apQ").first().fill(q); await page.waitForTimeout(350); return page.evaluate(() => [...document.querySelectorAll(".cxpage:not([hidden]) .ap-card h3")].map(h => h.textContent)); };
  for (const q of ["iphone 13 case", "case iphone 13", "case for iphone 13"]) { const l = await find(q); assert.ok(l.length > 3, q); }
  assert.deepEqual((await find("iphone 13 case")).slice().sort(), (await find("case iphone 13")).slice().sort());
  const pb = await find("powerbank"); assert.ok(pb.length > 5); assert.ok(pb.every(n => /power\s?bank|mah/i.test(n)), JSON.stringify(pb));
  assert.equal((await find("zzzz qqqq")).length, 0); assert.ok((await find("")).length > 10);
}));
