/* the JBL AAA B57 speaker has no photo yet: hidden from customers, with its price and text kept, and the owner can unhide it in the admin */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs";
const ID = "ph7644381937731", PAGE = "/p-wireless-speaker-40w-portable-outdoor-dj-jbl-aaa-b57";
test("customers don't see it: not in the shop, the searches, the lists or the gift box, and its old link says so", withStore({}, async ({page, go, search, nav}) => {
  await go("/"); assert.equal(await page.evaluate(i => storeItems().some(x => x.id === i), ID), false); for (const q of ["jbl b57", "wireless speaker 40w"]) assert.ok(!(await search(q)).some(r => /B57/.test(r.name)), q);
  const listed = sel => page.evaluate(s => [...document.querySelectorAll(s)].filter(e => /JBL AAA B57/.test(e.textContent)).length, sel); await nav("/accessories-all?q=jbl"); assert.ok(await page.locator(".ap-card").count() > 0); assert.equal(await listed(".ap-card"), 0); await nav("/gift-box"); await page.fill("#gpQ", "jbl"); await page.waitForTimeout(300); assert.equal(await listed(".gp-item"), 0);
  await nav(PAGE); assert.match(await page.evaluate(() => document.querySelector(".cxpage").innerText), /We couldn't find this product/);
}));
test("its price and text are kept, and unhiding it in the admin brings it back as it was", withStore({}, async ({page, go, nav}) => {
  await go("/"); assert.deepEqual(await page.evaluate(i => { const p = PHI.find(p => p.id === i); return [phHidden(p), phV(p, 0).p, phV(p, 0).cp, p.name]; }, ID), [true, 50, 60, "Wireless Speaker – 40W Portable Outdoor DJ JBL AAA B57"]);
  assert.ok(fs.readdirSync(path.join(ROOT, "js/text")).some(f => (JSON.parse(fs.readFileSync(path.join(ROOT, "js/text", f), "utf8"))[ID.slice(2)] || "").includes("JBL B57")));
  await page.evaluate(i => { DB.ph[i] = {hide: false}; }, ID); assert.equal(await page.evaluate(i => storeItems().some(x => x.id === i && x.ok), ID), true); await nav(PAGE); assert.match(await page.evaluate(() => document.querySelector(".cxpage").innerText), /B57[\s\S]*\$50/);
}));
