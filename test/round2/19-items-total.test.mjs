/* 19: the sum is called "Items total", and delivery is said to be confirmed on WhatsApp, in the bag, the checkout and the message */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("19: Items total, and delivery confirmed on WhatsApp", withStore({}, async ({page, go, nav, text}) => {
  await go("/buy-iphone-18-pro-max?color=Black"); await page.click('.cxb-main[data-act="add"]');
  await nav("/bag"); assert.match(await text(".ck-head h1"), /^Your items total \$1,856\.$/);
  for (const [u, s] of [["/bag", ".ck-sum"], ["/checkout", "#ckSide"]]) { await nav(u); const t = await text(s);
    assert.match(t, /Items total \$1,856 Delivery Confirmed on WhatsApp/, u); assert.doesNotMatch(t, /Subtotal|(^|[^s]) Total/, u); assert.equal(t.match(/\$1,856/g).length, u === "/bag" ? 1 : 2); }
  const m = a => page.evaluate(area => cxOrderMessage({id: "C-T", cart, form: {area}}, money, "n").msg, a);
  assert.match(await m("Zahle"), /Items total: \$1,856\nDelivery to Zahle: confirmed on WhatsApp\nPayment confirmed on WhatsApp/); assert.match(await m(""), /Items total: \$1,856\nDelivery: confirmed on WhatsApp\n/); assert.doesNotMatch(await m(""), /Subtotal/);
}));
