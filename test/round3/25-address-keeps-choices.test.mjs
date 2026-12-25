/* 25: a phone page's address carries the storage, colour, SIM and model that were picked, so a refresh or a shared link opens the same phone */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const picked = page => page.evaluate(() => { const on = a => [...document.querySelectorAll(`.cxpage:not([hidden]) [data-act="${a}"][aria-pressed="true"]`)].map(b => b.dataset.v)[0]; return {h: document.querySelector(".cxpage:not([hidden]) h1").textContent, color: on("color"), st: on("st"), sim: on("sim"), sum: document.getElementById("bpSum").innerText.replace(/\s+/g, " ")}; });
const ready = page => page.waitForFunction(() => document.querySelector('.cxpage:not([hidden]) [data-act="st"]'), null, {timeout: 20000});
for (const [url, model] of [["/buy-iphone-18-pro", "18promax"], ["/buy-galaxy-s26-ultra", null], ["/buy-iphone-14", null]]) test("25: " + url, withStore({}, async ({page, go, nav}) => {
  await go(url); const clean = page.url(); assert.doesNotMatch(clean, /\?/, "nothing is added before a choice");
  if (model) await page.click(`[data-act="model"][data-v="${model}"]`);
  for (const a of ["color", "st", "sim"]) await page.evaluate(a => { const l = [...document.querySelectorAll(`.cxpage:not([hidden]) [data-act="${a}"]`)]; l[l.length - 1].click(); }, a);
  await page.waitForTimeout(80); const was = await picked(page), at = page.url(); assert.match(at, /st=/); assert.match(at, /color=/); assert.match(at, /sim=/);
  await page.reload(); await ready(page); await page.waitForTimeout(300); assert.deepEqual(await picked(page), was, "after a refresh");
  await nav("/bag"); await page.goBack(); await page.waitForTimeout(300); assert.deepEqual(await picked(page), was, "after going back"); assert.equal(page.url(), at);
}));
test("25: browser history isn't filled with every tap, and a trade-in survives a colour change", withStore({}, async ({page, go, nav}) => {
  await go("/"); await nav("/buy-galaxy-s26-ultra"); const n = await page.evaluate(() => history.length);
  await page.click('[data-act="trade-on"]'); await page.selectOption('[data-tr="m"]', "13"); await page.click('[data-act="trade-use"]'); await page.evaluate(() => { const l = document.querySelectorAll('.cxpage [data-act="color"]'); l[l.length - 1].click(); }); await page.waitForTimeout(80);
  assert.equal(await page.evaluate(() => history.length), n); assert.match(await page.locator(".cxpage:not([hidden])").innerText(), /Trade-in added: iPhone 13/); await page.goBack(); await page.waitForTimeout(200); assert.equal(new URL(page.url()).pathname, "/");
}));
