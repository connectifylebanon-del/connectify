/* 17: a Pro Max or Plus page carries its own name and price, and follows the model the buyer picks */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("17: every iPhone page is headed with its own name", withStore({}, async ({page, go, nav}) => {
  await go("/buy-iphone-18-pro-max");
  const list = await page.evaluate(() => allModels().filter(m => /^iPhone/.test(m.name)).map(m => [m.name, "/buy-" + m.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")]));
  assert.ok(list.length >= 34);
  for (const [name, url] of list) { await nav(url);
    const r = await page.evaluate(() => { const on = document.querySelector('.cxpage [data-act="model"][aria-pressed="true"] .bp-pr'); return {h: document.querySelector(".bp-head h1").textContent, from: document.querySelector(".bp-from").textContent.trim(), tile: on && on.textContent}; });
    assert.equal(r.h, "Buy " + name); if (r.tile) assert.ok(r.from.startsWith(r.tile), name + ": " + r.from + " / " + r.tile); }
  await nav("/buy-iphone-18-pro-max"); await page.click('[data-act="model"][data-v="18pro"]');
  assert.equal(await page.locator(".bp-head h1").textContent(), "Buy iPhone 18 Pro");
}));
