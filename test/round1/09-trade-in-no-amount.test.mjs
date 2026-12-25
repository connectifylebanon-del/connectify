/* 9: no page promises a trade-in amount ("up to $..."); it invites people to get an estimate. The calculator still gives one */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
const none = (where, t) => { assert.doesNotMatch(t, /up to\s*\$/i, where); };
test("9: no trade-in amount on any page, only an invitation to get an estimate", withStore({}, async ({page, go, nav, text}) => {
  await go("/");
  const home = await text("#lp-trade"); assert.doesNotMatch(home, /\$/); assert.match(home, /estimate/i); assert.equal(await page.locator('#lp-trade a[href="/trade-in"]').count(), 1);
  const buy = await page.evaluate(() => allModels().filter(m => !m.custom).map(m => ({samsung: m.brand === "samsung", u: "/buy-" + m.name.toLowerCase().replace(/\+/g, " plus").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")})));
  assert.ok(buy.length >= 49);
  for (const {u, samsung} of buy) { await nav(u); none(u, await text());
    if (samsung) { for (const s of [".bs-deal", '[data-act="trade-on"]']) { const t = await text(s); assert.doesNotMatch(t, /\$/, u); assert.match(t, /estimate/i, u); } } }
  for (const u of ["/", "/trade-in", "/how-to-order", "/shop", "/shop-iphone", "/used-iphone", "/used-samsung", "/gift-box", "/accessories", "/bag", "/checkout"]) { await nav(u); none(u, await page.evaluate(() => document.body.innerText)); }
}));
test("9: the calculator still gives its estimate on its own page and on a buy page", withStore({}, async ({page, go, nav, text}) => {
  await go("/trade-in"); await page.selectOption("#tModel", "17promax");
  const want = await page.evaluate(() => { const v = DB.trade["17promax"][modelById("17promax").st[0]]; return `${fmt$(round5(v * .95))} – ${fmt$(round5(v * 1.03))}`; });
  assert.equal(await text("#tOut"), want);
  await page.click('#tCd [data-v=".6"]'); assert.notEqual(await text("#tOut"), want);
  await nav("/buy-galaxy-s26"); await page.click('[data-act="trade-on"]'); await page.selectOption('[data-tr="m"]', "17promax"); assert.ok((await text(".tq-out")).includes(want));
}));
