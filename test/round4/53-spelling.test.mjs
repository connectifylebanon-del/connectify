/* 53: "MacBook" is spelled the way Apple spells it, and the product addresses didn't change */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("53: MacBook", withStore({}, async ({page, go, text}) => {
  await go("/p-macbook-pro-cx53"); assert.match(await text(), /MacBook Pro/);
  await page.evaluate(() => cxText()); assert.deepEqual(await page.evaluate(() => PHI.filter(p => /Macbook|MACBOOK|macbook/.test(p.name + p.desc)).map(p => p.name)), []);
}));
