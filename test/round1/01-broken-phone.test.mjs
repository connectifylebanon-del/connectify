/* 1: a phone with a broken screen says so beside its price, is sold on WhatsApp only, and checkout refuses it */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
const OLD_ROW = {key: "s25ultra|Titanium Black|256|used|psim", kind: "phone", id: "s25ultra", unit: "u20", price: 796, title: "Galaxy S25 Ultra", hex: "#2E3033", detail: "256GB, Titanium Black, Used, Nano-SIM + eSIM", cond: "used"};
const CASE = {key: "ph:ph7374361722947:0", kind: "ph", id: "ph7374361722947", vi: 0, title: "Cleaning kit", detail: "Generic", price: 5, dept: "home"};
const wa = u => { const x = new URL(u); assert.equal(x.origin + x.pathname, "https://wa.me/96171062768"); return x.searchParams.get("text"); };
const exact = t => { for (const w of [/Galaxy S25 Ultra/, /Titanium Black/, /256GB/, /Used/, /Broken screen/, /\$796/, /unit=u20/]) assert.match(t, w); };

test("1: the used page shows the fault and sells it on WhatsApp only", withStore({}, async ({page, go, nav, text}) => {
  await go("/used-samsung");
  const card = page.locator(".us-card", {hasText: "Galaxy S25 Ultra"});
  assert.match((await card.locator(".us-price").innerText()).replace(/\s+/g, " "), /^\$796 Broken screen$/);
  assert.equal(await card.getByText("Add to bag").count(), 0);
  exact(wa(await card.locator(".us-acts a").first().getAttribute("href")));
  assert.equal(await page.locator(".us-card", {hasText: "Galaxy Z Fold7"}).first().getByText("Add to bag").count(), 1, "other phones still go in the bag");
  await nav("/used-iphone"); assert.equal(await page.locator(".us-card", {hasText: "Screen replaced"}).first().getByText("Add to bag").count(), 1, "a repaired phone is not a broken one");
  await nav("/gift-box"); await page.click('[data-act="gp-eco"][data-v="used"]'); await page.waitForTimeout(100);
  assert.match(await page.locator(".gp-used", {hasText: "Galaxy S25 Ultra"}).innerText(), /\$796 Broken screen/);
}));
test("1: its link from an order message does not offer the bag either", withStore({}, async ({page, go}) => {
  await go("/?p=phone&id=s25ultra&unit=u20&color=Titanium%20Black&st=256&cond=used&sim=psim");
  await page.waitForFunction(() => document.getElementById("pvModal").classList.contains("on"), null, {timeout: 15000});
  assert.equal(await page.locator("#pvAdd").count(), 0); assert.match((await page.locator("#pvBody .verdict").innerText()).replace(/\s+/g, " "), /\$796 Broken screen/);
  exact(wa(await page.locator("#pvAsk").getAttribute("href")));
}));
test("1: checkout refuses one that is already in a bag, and takes the rest once it is removed", withStore({storage: {"cx-bag": JSON.stringify([OLD_ROW, CASE])}}, async ({page, go, nav, text, writes}) => {
  await go("/bag"); await page.waitForTimeout(300);
  assert.match(await text(), /Broken screen/);
  await nav("/checkout");
  const off = () => page.evaluate(() => document.getElementById("checkout").disabled);
  assert.equal(await off(), true); assert.match(await text("#ckFormSlot"), /broken screen is sold on WhatsApp only/i); assert.match(await text("#ckSide"), /Broken screen/);
  exact(wa(await page.locator("#ckStop a").first().getAttribute("href")));
  await page.fill("#oName", "Test"); await page.fill("#oPhone", "70000000"); await page.selectOption("#oArea", "Beirut"); await page.fill("#oAddr", "Test");
  await page.evaluate(() => window.CX_CHECKOUT()); await page.waitForTimeout(400);   // even when the button is bypassed
  assert.equal(writes.filter(w => /orders/.test(w.url)).length, 0, "nothing is sent");
  await nav("/bag"); await page.locator(".ck-line", {hasText: "Galaxy S25 Ultra"}).locator(".ck-rm").click(); await page.waitForTimeout(150);
  await nav("/checkout"); assert.equal(await off(), false);
  await page.click("#checkout"); await page.waitForTimeout(600); assert.equal(writes.filter(w => /orders/.test(w.url)).length > 0, true, "the rest of the bag can be ordered");
}));
