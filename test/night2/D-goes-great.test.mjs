/* D: "Goes great with" keeps its cards the same size when a phone has only one or two matching products */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
for (const width of [390, 820, 1366]) test("D: a single accessory card is not blown up, screen of " + width, withStore({width}, async ({page, go, nav}) => {
  await go("/"); let seen = 0; for (const u of ["/buy-galaxy-z-flip8", "/buy-galaxy-s26-ultra", "/buy-galaxy-z-fold7"]) { await nav(u); await page.waitForTimeout(250);
    const w = await page.evaluate(() => [...document.querySelectorAll(".bs-acccard")].map(e => Math.round(e.getBoundingClientRect().width))); seen += w.length;
    for (const x of w) assert.ok(x >= 199 && x <= 283, u + " " + w); }
  assert.ok(seen > 4);
}));
