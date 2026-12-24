/* 5: product links in order and WhatsApp messages open connectifylb.com, and land on the same product */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("5: order links open connectifylb.com", withStore({}, async ({page, go, base}) => {
  await go("/");
  const urls = await page.evaluate(() => [cxProductURL({kind: "phone", id: "13", unit: "u5", key: "13|Pink|128|used|psim"}), cxProductURL({kind: "ph", id: "ph7374361722947", vi: 0})]);
  for (const u of urls) assert.equal(new URL(u).origin, "https://www.connectifylb.com");
  const ask = await page.evaluate(() => availInquiry(["iPhone 13"], {kind: "phone", id: "13", key: "13|Pink|128|used|psim"}));
  assert.match(ask, /Product link: https:\/\/www\.connectifylb\.com\/\?p=phone&id=13/);
  await go("/" + new URL(urls[0]).search);
  await page.waitForFunction(() => document.getElementById("pvModal").classList.contains("on"), null, {timeout: 15000});
  assert.match(await page.locator("#pvBody").innerText(), /iPhone 13[\s\S]*128GB, Pink, Used/);
}));
