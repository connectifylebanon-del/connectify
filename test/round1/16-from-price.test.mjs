/* 16: "From" is the lowest price of any colour and storage */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("16: From prices use the cheapest colour", withStore({}, async ({page, go, nav}) => {
  await go("/buy-iphone-18-pro-max");
  const lowest = () => page.evaluate(async () => { // press every colour and read the storage prices it offers
    let low = Infinity; const n = document.querySelectorAll('.cxpage [data-act="color"]').length;
    for (let i = 0; i < n; i++) { document.querySelectorAll('.cxpage [data-act="color"]')[i].click(); await new Promise(r => setTimeout(r, 20));
      document.querySelectorAll('.cxpage [data-act="st"]').forEach(b => { const m = b.textContent.match(/\$([\d,]+)/); if (m) low = Math.min(low, +m[1].replace(/,/g, "")); }); }
    return low; });
  const tile = () => page.evaluate(() => +document.querySelector('.cxpage [data-act="model"][aria-pressed="true"] .bp-pr').textContent.match(/\$([\d,]+)/)[1].replace(/,/g, ""));
  assert.equal(await tile(), 1826); assert.equal(await lowest(), 1826);
  await nav("/buy-iphone-17-pro-max"); assert.equal(await tile(), 1462); assert.equal(await lowest(), 1462);
  await nav("/buy-iphone-16-pro-max"); assert.equal(await tile(), await lowest());
}));
