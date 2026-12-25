/* 7: clicking a header menu that the mouse already opened keeps it open */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("7: a click never closes a header menu", withStore({}, async ({page, go}) => {
  await go("/");
  const open = () => page.evaluate(() => !document.getElementById("megaMenu").hidden);
  for (const name of ["Apple", "Samsung", "Used", "Accessories"]) {
    const b = page.locator("#catbar .cb", {hasText: name}).first();
    await b.hover(); await page.waitForTimeout(120); assert.equal(await open(), true, name + " opens on hover");
    await b.click(); await page.waitForTimeout(120); assert.equal(await open(), true, name + " stays open after a click");
    await b.click(); await page.waitForTimeout(120); assert.equal(await open(), true, name + " stays open after a second click");
    assert.equal(await b.getAttribute("aria-expanded"), "true");
    await page.mouse.move(640, 780); await page.waitForTimeout(400); assert.equal(await open(), false, name + " closes when the mouse leaves");
  }
  await page.locator("#catbar .cb").first().focus();
  await page.keyboard.press("Enter"); assert.equal(await open(), true, "Enter opens it");
  await page.keyboard.press("Escape"); assert.equal(await open(), false, "Escape closes it");
}));
