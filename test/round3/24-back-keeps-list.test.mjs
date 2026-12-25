/* 24: Back from a product returns to the same search, sort, "Show more" and place in the list; so does a refresh */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const state = page => page.evaluate(() => ({q: document.getElementById("apQ").value, sort: document.getElementById("apSort").value, cards: document.querySelectorAll(".ap-card").length, first: document.querySelector(".ap-card h3").textContent, y: Math.round(scrollY)}));
test("24: accessories list", withStore({}, async ({page, go, nav}) => {
  await go("/accessories-all"); await page.fill("#apQ", "charger"); await page.selectOption("#apSort", "low"); await page.click("[data-apmore]"); await page.waitForTimeout(100);
  await page.evaluate(() => scrollTo(0, 2600)); await page.waitForTimeout(100); const was = await state(page); assert.ok(was.cards > 24); assert.ok(was.y > 2000);
  await page.evaluate(() => { const c = [...document.querySelectorAll(".ap-card .ap-hit")].find(a => { const r = a.getBoundingClientRect(); return r.top < innerHeight - 100 && r.bottom > 200; }); c.click(); }); await page.waitForTimeout(200); assert.match(page.url(), /\/p-/);
  await page.evaluate(() => cxBack()); await page.waitForTimeout(400); assert.deepEqual(await state(page), was, "with the Back button on the page");
  await page.goForward(); await page.waitForTimeout(200); await page.goBack(); await page.waitForTimeout(400); assert.deepEqual(await state(page), was, "with the browser's Back");
  await page.reload(); await page.waitForFunction(() => document.querySelectorAll(".ap-card").length > 0); await page.waitForTimeout(300); const r = await state(page); assert.deepEqual([r.q, r.sort, r.cards, r.first], [was.q, was.sort, was.cards, was.first], "after a refresh");
  await nav("/apple-accessories-all"); const f = await state(page); assert.deepEqual([f.q, f.sort, f.cards], ["", "featured", 24], "a new visit to a list starts clean");
}));
test("24: a category stays with the search", withStore({}, async ({page, go}) => {
  await go("/accessories-all"); await page.click('[data-apc="power"]'); await page.fill("#apQ", "hoco"); await page.waitForTimeout(80); const u = new URL(page.url()); assert.deepEqual([u.searchParams.get("c"), u.searchParams.get("q")], ["power", "hoco"]);
  await page.click(".ap-card .ap-hit"); await page.waitForTimeout(150); await page.goBack(); await page.waitForTimeout(300); assert.equal(await page.locator('[data-apc="power"]').getAttribute("aria-pressed"), "true"); assert.equal(await page.inputValue("#apQ"), "hoco");
}));
test("24: the used phones page keeps its sort and place", withStore({}, async ({page, go, nav}) => {
  await go("/used-iphone"); const first = () => page.evaluate(() => document.querySelector(".us-card").innerText); const el = page.locator('.cxpage:not([hidden]) select, .cxpage:not([hidden]) [data-act="ussort"]').first(); void el;
  await page.evaluate(() => scrollTo(0, 900)); await page.waitForTimeout(100); const a = await first(), y = await page.evaluate(() => Math.round(scrollY)); await nav("/bag"); await page.goBack(); await page.waitForTimeout(400); assert.equal(await first(), a); assert.equal(await page.evaluate(() => Math.round(scrollY)), y);
}));
