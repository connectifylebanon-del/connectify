/* 15: every price is a whole number of dollars (rounded up, the owner's December rule) and is written one way: $1,234 */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const BAD = /\$\d+\.\d|\$\d{4,}/;
test("15: whole dollars, written one way", withStore({}, async ({page, go, nav, text}) => {
  await go("/");
  const r = await page.evaluate(() => { const bad = [], up = []; for (const p of PHI) p.vars.forEach((v, i) => { const x = phV(p, i); for (const k of ["p", "cp"]) if (x[k] && x[k] % 1) bad.push(p.name); if (v.p % 1 && x.p !== Math.ceil(v.p)) up.push([p.name, v.p, x.p]); });
    return {bad: [...new Set(bad)], up, m: [0, 5, 8.5, 1234, 2064.86, null].map(money), f: [5, 1234, 2064.86].map(fmt$), units: DB.units.filter(u => u.p % 1).length}; });
  assert.deepEqual(r.bad, []); assert.deepEqual(r.up, []); assert.equal(r.units, 0);
  assert.deepEqual(r.m, ["$0", "$5", "$9", "$1,234", "$2,065", "Price on WhatsApp"]); assert.deepEqual(r.f, ["$5", "$1,234", "$2,065"]);
  for (const u of ["/", "/shop-iphone", "/shop-ipad", "/shop-mac", "/shop-galaxy-tab", "/used-iphone", "/used-samsung", "/gift-box", "/trade-in", "/apple-accessories-all", "/accessories-all", "/buy-iphone-18-pro-max", "/buy-galaxy-s26-ultra"]) { await nav(u); assert.doesNotMatch(await page.evaluate(() => document.body.innerText), BAD, u); }
  await nav("/buy-iphone-18-pro-max?color=Black"); await page.click('.cxb-main[data-act="add"]'); await nav("/bag"); assert.doesNotMatch(await text(), BAD); assert.match(await text(), /\$1,856/);
  await nav("/checkout"); assert.doesNotMatch(await text("#ckSide"), BAD);
  assert.doesNotMatch(await page.evaluate(() => cxOrderMessage({id: "C-T", cart, form: {}}, money, "n").msg), BAD);
  await page.evaluate(() => openPhone("18promax", "Black", null)); await page.waitForTimeout(100); assert.doesNotMatch(await page.locator("#pvBody").innerText(), BAD);
}));
