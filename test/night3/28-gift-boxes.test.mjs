/* 28: three ready-made gift boxes of $79 or more, made of products we sell, at their own prices */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const WANT = {"iPhone essentials": 90, "Galaxy set": 83, "Power up": 91};
const boxes = page => page.evaluate(() => [...document.querySelectorAll(".gp-starter")].map(e => ({n: e.querySelector("h3").innerText, total: +e.querySelector(".gp-sfoot b").innerText.replace(/[^\d.]/g, ""), names: e.querySelector(".gp-list").innerText.split(" · ")})));
test("28: the three boxes show, each at the sum of its products' prices and at least $79", withStore({}, async ({page, go}) => {
  await go("/gift-box"); const r = await boxes(page); assert.deepEqual(Object.fromEntries(r.map(x => [x.n, x.total])), WANT);
  for (const x of r) { const sum = await page.evaluate(ns => ns.reduce((t, n) => { const p = PHI.find(p => p.name === n && !phHidden(p) && phOK(p)); return t + phVars(p).find(v => v.ok).p; }, 0), x.names); assert.equal(x.total, sum, x.n); assert.ok(x.total >= 79); }
}));
test("28: choosing a box fills the gift box and it can go to the bag", withStore({}, async ({page, go, writes}) => {
  for (const [i, [n, p]] of Object.entries(WANT).entries()) { await go("/gift-box"); await page.locator('.gp-starter [data-act="gp-starter"]').nth(i).click(); await page.waitForTimeout(300);
    assert.match(await page.evaluate(() => document.getElementById("gpTotal").innerText), new RegExp("\\$" + p + "\\b"), n); }
  assert.equal(writes.filter(w => /orders/.test(w.url)).length, 0);
}));
test("28: a box disappears when staff take one of its products off the shop", withStore({}, async ({page, go, nav}) => {
  await go("/"); await page.evaluate(() => { DB.ph = {...DB.ph, ph7779431972931: {hide: true, hidden: true, off: true, del: true}}; }); await nav("/gift-box");
  assert.deepEqual((await boxes(page)).map(x => x.n), ["iPhone essentials", "Power up"]);
}));
for (const width of [390, 820, 1366]) test("28: the boxes fit a screen of " + width, withStore({width}, async ({page, go}) => {
  await go("/gift-box"); const r = await page.evaluate(() => [document.documentElement.scrollWidth - innerWidth, [...document.querySelectorAll(".gp-starter,.gp-starter *")].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length]); assert.deepEqual([Math.max(0, r[0]), r[1]], [0, 0]);
}));
