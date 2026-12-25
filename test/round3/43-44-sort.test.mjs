/* 43: the used-phone sort button says the sort that is on. 44: Newest lists the newest arrivals first, Featured keeps its own order */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
for (const u of ["/used-iphone", "/used-samsung"]) test("43: " + u, withStore({}, async ({page, go}) => {
  await go(u); const s = page.locator('.cxpage:not([hidden]) select[data-act="ssort"], .cxpage:not([hidden]) select[data-act="usort"]').first();
  for (const [v, t] of [["new", "Newest"], ["high", "Price: High to Low"], ["low", "Price: Low to High"]]) { await s.selectOption(v); await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => document.querySelector('.cxpage:not([hidden]) select[data-act="ssort"], .cxpage:not([hidden]) select[data-act="usort"]').parentElement.querySelector(".us-pl").textContent), t); }
}));
test("44: Newest is by arrival date; Featured puts badges and discounts first, the store's own rule", withStore({}, async ({page, go, nav}) => {
  await go("/");
  for (const u of ["/apple-accessories-all", "/samsung-accessories-all", "/accessories-all"]) { await nav(u);
    const list = s => page.evaluate(s => { const e = document.getElementById("apSort"); e.value = s; e.dispatchEvent(new Event("change", {bubbles: true})); return [...document.querySelectorAll(".ap-card .ap-hit")].map(a => a.getAttribute("href").replace(/\?.*/, "")); }, s);
    const f = await list("featured"), n = await list("new"); assert.notDeepEqual(f, n, u);
    const d = await page.evaluate(l => l.map(h => PHI.find(p => p.h && "/p-" + p.h === h || h.endsWith(String(p.id).toLowerCase()))?.c).filter(Boolean), n); assert.ok(d.length > 15); assert.deepEqual(d, [...d].sort().reverse(), u + " newest first");
    const off = await page.evaluate(l => l.map(h => { const p = PHI.find(p => p.h && "/p-" + p.h === h || h.endsWith(String(p.id).toLowerCase())); return p ? phOff(p) : null; }).filter(x => x != null), f); assert.deepEqual(off, [...off].sort((a, b) => b - a), u + " discounts first"); }
}));
