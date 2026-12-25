/* 10: a trade-in worth more than the new phone says we confirm the difference on WhatsApp, and promises nothing */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
const LINE = /We'll confirm the difference on WhatsApp/;
const trade = async (page, model, st) => { await page.click('[data-act="trade-on"]'); await page.selectOption('[data-tr="m"]', model); await page.click(`[data-tr="st"][data-v="${st}"]`); await page.waitForTimeout(80); };
test("10: a bigger trade-in is confirmed on WhatsApp", withStore({}, async ({page, go, nav, text}) => {
  await go("/buy-galaxy-s26-ultra");
  await trade(page, "18promax", 2048); assert.match(await text(".tq-out"), LINE);
  await page.click('[data-act="trade-use"]'); assert.match(await text("#bpSum"), LINE);
  await page.click('[data-act="add"]');
  await nav("/bag"); assert.match(await text(".ck-line"), LINE);
  await nav("/checkout"); assert.match(await text("#ckSide"), LINE);
  assert.doesNotMatch(await text("#ckSide"), /cash|store credit|refund|pay you/i);
  const msg = await page.evaluate(() => cxOrderMessage({id: "C-T", cart, form: {}}, money, "n").msg); assert.match(msg, LINE); assert.match(msg, /Price: \$1,356/);
  await nav("/buy-galaxy-a36"); await trade(page, "18promax", 256); await page.click('[data-act="trade-use"]'); await page.click('[data-act="wa"]');
  assert.match(await page.locator("#waModal").textContent(), LINE);
}));
test("10: a smaller trade-in shows no such line, also when the phone changes", withStore({}, async ({page, go, nav, text}) => {
  await go("/buy-galaxy-s26-ultra");
  await trade(page, "13", 128); assert.doesNotMatch(await text(".tq-out"), LINE);
  await page.click('[data-act="trade-use"]'); assert.doesNotMatch(await text("#bpSum"), LINE);
  await page.click('[data-act="add"]'); await nav("/checkout"); assert.doesNotMatch(await text("#ckSide"), LINE);
  await go("/buy-iphone-18-pro-max?color=Black"); await trade(page, "18promax", 2048); await page.click('[data-act="trade-use"]');
  assert.doesNotMatch(await text("#bpSum"), LINE, "$1,485 against $1,856");
}));
