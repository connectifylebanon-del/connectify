/* The admin's top menu stays in place on a phone while the page moves under it. Nothing may show through it, in light or dark mode. */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs"; import {db, openAdmin, openPage} from "./admin-pages.mjs";
for (const theme of ["dark", "light"]) test("admin: nothing shows through the top menu, " + theme, withStore({width: 390, height: 760, db}, async ({page, go}) => {
  await go("/"); await openAdmin(page, theme); await openPage(page, "orders");
  const at = await page.evaluate(() => { const A = document.getElementById("admin"), T = document.getElementById("aTitle"), N = document.querySelector(".aside"); A.scrollTop = 0;
    const n = N.getBoundingClientRect(), t = T.getBoundingClientRect(); A.scrollTop = t.top - n.top - (n.height - t.height) / 2;   // the page title is now right behind the menu
    const a = N.getBoundingClientRect(), b = T.getBoundingClientRect(); return {behind: b.top >= a.top && b.bottom <= a.bottom, clip: {x: 0, y: Math.ceil(a.top), width: 390, height: Math.floor(a.height) - 2}, color: getComputedStyle(N).backgroundColor}; });
  assert.equal(at.behind, true, "the title is behind the menu"); assert.match(at.color, /^rgb\(/, "the menu's color is solid");
  await page.waitForTimeout(300); const withTitle = await page.screenshot({clip: at.clip}); await page.evaluate(() => { document.getElementById("aTitle").style.visibility = "hidden"; }); const without = await page.screenshot({clip: at.clip});
  assert.ok(withTitle.equals(without), "the menu looks the same with and without the title behind it");
}));
