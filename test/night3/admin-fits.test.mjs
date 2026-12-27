/* No admin page can be pushed sideways on a phone. Safari also lets the text of a menu stick out of it, so every menu must cut its own text. */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs"; import {PAGES, db, openAdmin, openPage} from "./admin-pages.mjs";
for (const width of [320, 375, 390, 440]) test("admin: every page fits a phone of " + width, withStore({width, height: 800, db}, async ({page, go}) => {
  await go("/"); await openAdmin(page, "light"); const wide = [];
  for (const p of PAGES) { await openPage(page, p); const r = await page.evaluate(n => { const m = document.getElementById("admin"), P = document.getElementById("ap-" + n);
      return {by: m.scrollWidth - m.clientWidth, menus: [...P.querySelectorAll("select")].filter(e => e.checkVisibility() && (getComputedStyle(e).overflowX === "visible" || e.getBoundingClientRect().right > m.clientWidth)).map(e => e.id || e.name || "a menu")}; }, p); if (r.by > 0 || r.menus.length) wide.push([p, r]); }
  assert.deepEqual(wide, []);
}));
