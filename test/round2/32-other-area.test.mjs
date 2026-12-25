/* 32: an area that isn't on the list: "Other" opens a box, and what is written there is the order's area */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const CASE = {key: "ph:ph7374361722947:0", kind: "ph", id: "ph7374361722947", vi: 0, title: "Cleaning kit", detail: "Generic", price: 5, dept: "home"};
test("32: Other asks for the area and the order carries it", withStore({storage: {"cx-bag": JSON.stringify([CASE])}}, async ({page, go, nav, writes}) => {
  await go("/checkout"); await page.waitForTimeout(300); const box = page.locator("#oAreaOther");
  assert.equal(await box.isVisible(), false); await page.selectOption("#oArea", "Other"); assert.equal(await box.isVisible(), true);
  await page.fill("#oName", "Test"); await page.fill("#oPhone", "70 123 456"); await page.fill("#oAddr", "Main street"); await page.click("#checkout"); await page.waitForTimeout(300);
  assert.match(await page.locator("#oAreaErr").innerText(), /town or area/); assert.equal(writes.filter(w => /orders/.test(w.url)).length, 0);
  await box.fill("  Jezzine  "); await nav("/bag"); await nav("/checkout"); assert.equal(await box.inputValue(), "  Jezzine  ", "kept when coming back"); assert.equal(await box.isVisible(), true);
  await page.click("#checkout"); await page.waitForTimeout(700);
  const row = [].concat(JSON.parse(writes.find(w => /orders/.test(w.url)).body))[0]; assert.equal(row.area, "Jezzine");
}));
test("32: a listed area still works, the box goes away, and it fits a small phone", withStore({width: 320, storage: {"cx-bag": JSON.stringify([CASE])}}, async ({page, go, writes}) => {
  await go("/checkout"); await page.waitForTimeout(300); await page.selectOption("#oArea", "Other"); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
  await page.fill("#oAreaOther", "Jezzine"); await page.selectOption("#oArea", "Zahle"); assert.equal(await page.locator("#oAreaOther").isVisible(), false);
  await page.fill("#oName", "Test"); await page.fill("#oPhone", "70 123 456"); await page.fill("#oAddr", "Main street"); await page.click("#checkout"); await page.waitForTimeout(700);
  assert.equal([].concat(JSON.parse(writes.find(w => /orders/.test(w.url)).body))[0].area, "Zahle");
}));
