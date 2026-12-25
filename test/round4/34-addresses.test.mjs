/* 34: an address ending in / goes to the same page, and a product we don't have says so instead of showing the home page */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
test("34: the hosting drops an ending /", () => { assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8")).trailingSlash, false); });
for (const width of [1280, 360]) test("34: unknown product and phone at " + width, withStore({width}, async ({page, go, nav, text}) => {
  for (const u of ["/p-this-product-does-not-exist", "/buy-iphone-99"]) { await go(u); const t = await text(); assert.match(t, /We couldn't find this/, u); assert.equal(await page.evaluate(() => document.body.classList.contains("home") || !!document.querySelector("#cxHome:not([hidden])")), false); assert.equal(new URL(page.url()).pathname, u, "the address stays");
    assert.match(await page.title(), /not found/i); assert.equal(await page.evaluate(() => document.querySelector('meta[name="robots"]')?.content), "noindex"); const wa = new URL(await page.locator('.cxpage:not([hidden]) a[href*="wa.me"]').getAttribute("href")); assert.equal(wa.pathname, "/96171062768"); assert.ok(wa.searchParams.get("text").includes(u)); }
  await nav("/shop-iphone"); assert.doesNotMatch(await text(), /couldn't find/); assert.equal(await page.evaluate(() => document.querySelector('meta[name="robots"]')), null, "other pages stay visible to search engines"); await page.goBack(); await page.waitForTimeout(200); assert.match(await text(), /couldn't find/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
}));
test("34: known addresses, with or without an ending /, open their page", withStore({}, async ({page, go, text}) => { await go("/buy-iphone-13"); assert.match(await text(), /Buy iPhone 13/); await go("/"); assert.equal(await page.locator("#lp-trade").count(), 1); }));
const NEWP = [{key: "newp", updated_at: "2026-12-01T00:00:00Z", data: [{id: "nptest1", name: "Test Tablet Z", brand: "Lenovo", dept: "ipad", sub: "iPads", tab: 1, desc: "A tablet.", c: "2026-12-01", vars: [{t: "Black", p: 100, cp: 0, q: 1}]}]}];
test("34: a product staff added opens from its link, even though it arrives after the page", withStore({db: {store_state: NEWP}}, async ({page, go}) => {
  await go("/p-test-tablet-z-nptest1"); await page.waitForFunction(() => /Test Tablet Z/.test((document.querySelector(".cxpage:not([hidden]) .pp-grid") || {}).innerText || ""), null, {timeout: 8000}); assert.equal(await page.evaluate(() => document.querySelector('meta[name="robots"]')), null);
}));
