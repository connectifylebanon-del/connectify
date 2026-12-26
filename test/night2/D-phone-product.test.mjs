/* D: a product with many photos fits a phone: nothing runs past the right edge */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
for (const width of [390, 360, 320, 768]) test("D: a product page with many photos fits a screen of " + width, withStore({width}, async ({page, go, nav}) => {
  await go("/"); const hs = await page.evaluate(() => { const l = PHI.filter(p => p.h && !phHidden(p)); return [...l].sort((a, b) => b.imgs.length - a.imgs.length).slice(0, 3).concat(l.find(p => p.vars.length > 10)).map(p => p.h); });
  for (const h of hs) { await nav("/p-" + h); await page.waitForTimeout(250);
    const out = await page.evaluate(() => [...document.querySelectorAll(".pp-grid,.pp-gal,.pp-main,.pp-info,.pp-info h1,.pp-info .cxb,.pp-sec")].filter(e => e.getClientRects().length).filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.className + " " + Math.round(e.getBoundingClientRect().right)));
    assert.deepEqual(out, [], h); }
}));
for (const width of [390, 1366]) test("D: the price doesn't touch what comes after it, screen of " + width, withStore({width}, async ({page, go, nav}) => {
  await go("/"); const hs = await page.evaluate(() => { const l = PHI.filter(p => p.h && !phHidden(p)); return [l.find(p => p.vars.length == 1), l.find(p => p.vars.length > 3)].map(p => p.h); });
  for (const h of hs) { await nav("/p-" + h); const gap = await page.evaluate(() => { const p = document.querySelector(".pp-info .pp-price"); return p.nextElementSibling.getBoundingClientRect().top - p.getBoundingClientRect().bottom; }); assert.ok(gap >= 13 && gap <= 34, h + " " + gap); }
}));
