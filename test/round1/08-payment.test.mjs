/* 8 and 30: no "cash on delivery" in the order message, in new orders, or on the site; payment is confirmed on WhatsApp */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("8 and 30: payment is confirmed on WhatsApp", withStore({}, async ({page, go, nav, writes, text}) => {
  await go("/used-iphone");
  await page.click('[data-act="uadd"][data-u="u5"]');
  await nav("/checkout");
  await page.fill("#oName", "Test"); await page.fill("#oPhone", "70000000"); await page.selectOption("#oArea", "Nabatieh"); await page.fill("#oAddr", "Test street");
  const msg = await page.evaluate(() => cxOrderMessage({id: "C-TEST", cart, form: {name: "Test", area: "Nabatieh", address: "x"}}, money, "n").msg);
  assert.doesNotMatch(msg, /cash/i); assert.match(msg, /Delivery to Nabatieh: confirmed on WhatsApp\nPayment confirmed on WhatsApp/);
  await page.click("#checkout"); await page.waitForTimeout(700);
  const order = writes.find(w => /\/orders/.test(w.url)); assert.ok(order, "the order was sent (and blocked here)");
  const row = [].concat(JSON.parse(order.body))[0];
  assert.equal(row.pay, "Payment confirmed on WhatsApp"); assert.ok(row.pay.length <= 40, "fits the database column");
  await go("/how-to-order");
  const how = await text('[data-route="how-to-order"]:not([hidden])');
  assert.match(how, /Payment Confirmed on WhatsApp/); assert.doesNotMatch(how, /cash/i);
}));
