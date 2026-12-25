/* 52: checkout takes a real name and a real phone number, Lebanese or foreign, and refuses the rest */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const CASE = {key: "ph:ph7374361722947:0", kind: "ph", id: "ph7374361722947", vi: 0, title: "Cleaning kit", detail: "Generic", price: 5, dept: "home"};
const GOOD = {"70 123 456": "96170123456", "03 123 456": "9613123456", "3123456": "9613123456", "71-123-456": "96171123456", "81123456": "96181123456", "01 345 678": "9611345678", "09 912 345": "9619912345", "+961 70 123 456": "96170123456",
  "00961 3 123 456": "9613123456", "961 71 123 456": "96171123456", "+961 03 123 456": "9613123456", "٧٠١٢٣٤٥٦": "96170123456", "+33 6 12 34 56 78": "33612345678", "0033612345678": "33612345678", "+1 (212) 555-0123": "12125550123", "+971 50 123 4567": "971501234567", "+966501234567": "966501234567"};
const BAD = ["", "1234567", "0000000", "7012345", "70 123 4567", "12 345 678", "+961 12 345", "+123", "+0 123 456 789", "abc", "2125550123", "+961 50 123 456", "701234567012345678"];
test("52: numbers", withStore({}, async ({page, go}) => {
  await go("/"); const r = await page.evaluate(l => l.map(x => cxPhone(x)), [...Object.keys(GOOD), ...BAD]);
  Object.entries(GOOD).forEach(([k, v], i) => assert.equal(r[i], v, k)); BAD.forEach((b, i) => assert.equal(r[Object.keys(GOOD).length + i], "", b));
  assert.deepEqual(await page.evaluate(() => ["70 123 456", "+33 6 12 34 56 78", "1234567"].map(waLink)), ["https://wa.me/96170123456", "https://wa.me/33612345678", "https://wa.me/9611234567"], "staff's WhatsApp button, old saved numbers included");
}));
test("52: checkout refuses a one-letter name and a made-up number, and takes real ones", withStore({storage: {"cx-bag": JSON.stringify([CASE])}}, async ({page, go, writes}) => {
  await go("/checkout"); await page.waitForTimeout(300); const orders = () => writes.filter(w => /orders/.test(w.url)); await page.selectOption("#oArea", "Beirut"); await page.fill("#oAddr", "Main street");
  await page.fill("#oName", "K"); await page.fill("#oPhone", "1234567"); await page.click("#checkout"); await page.waitForTimeout(300);
  assert.match(await page.locator("#oNameErr").innerText(), /name/i); assert.match(await page.locator("#oPhoneErr").innerText(), /70 123 456.*\+/); assert.equal(orders().length, 0);
  await page.fill("#oName", "Zé"); await page.fill("#oPhone", "+33 6 12 34 56 78"); await page.click("#checkout"); await page.waitForTimeout(700);
  assert.equal([].concat(JSON.parse(orders()[0].body))[0].phone, "+33 6 12 34 56 78");
}));
test("52: Arabic name and digits work, and are saved in digits staff can call", withStore({storage: {"cx-bag": JSON.stringify([CASE])}}, async ({page, go, nav, writes}) => {
  await go("/checkout"); await page.waitForTimeout(300); await page.fill("#oName", "كريم"); await page.fill("#oPhone", "٧٠ ١٢٣ ٤٥٦"); await page.selectOption("#oArea", "Beirut"); await page.fill("#oAddr", "Main street"); await page.click("#checkout"); await page.waitForTimeout(700);
  const row = [].concat(JSON.parse(writes.find(w => /orders/.test(w.url)).body))[0]; assert.deepEqual([row.name, row.phone], ["كريم", "70 123 456"]);
}));
test("52: the trade-in form follows the same rule", withStore({}, async ({page, go, writes}) => {
  await go("/trade-in"); await page.click("#tReqOpen"); await page.fill("#tName", "K"); await page.fill("#tPhone", "1234567"); await page.click('#tReq .btn-main'); await page.waitForTimeout(400);
  assert.match(await page.locator("#tPhoneErr").innerText(), /70 123 456/); assert.match(await page.locator("#tNameErr").innerText(), /name/); assert.equal(writes.filter(w => /orders/.test(w.url)).length, 0);
  await page.fill("#tName", "Karim"); await page.fill("#tPhone", "+971 50 123 4567"); await page.click('#tReq .btn-main'); await page.waitForTimeout(700); assert.equal([].concat(JSON.parse(writes.find(w => /orders/.test(w.url)).body))[0].phone, "+971 50 123 4567");
}));
