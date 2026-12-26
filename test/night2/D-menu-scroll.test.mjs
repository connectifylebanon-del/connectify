/* D: a late "scroll" report doesn't close the header menu; really scrolling does */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("D: the header menu closes when the page really moves, not on a late scroll report", withStore({}, async ({page, go}) => {
  await go("/"); const open = () => page.evaluate(() => !document.getElementById("megaMenu").hidden);
  await page.locator("#catbar .cb").first().focus(); await page.keyboard.press("Enter"); assert.equal(await open(), true);
  await page.evaluate(() => dispatchEvent(new Event("scroll"))); assert.equal(await open(), true, "nothing moved");
  await page.evaluate(() => scrollTo({top: 200, behavior: "instant"})); await page.waitForTimeout(200); assert.equal(await open(), false, "the page moved");
}));
