/* two watches and three speakers wait for the owner's check: hidden from customers like the JBL AAA B57, with prices and texts kept, and the owner can unhide them in the admin */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs";
const LIST = [
  ["ph7631618244675", "/p-samsung-galaxy-watch-7-40mm-smartwatch-with-advanced-health-fitness-tracking", "Samsung Galaxy Watch 7 40mm – Smartwatch with Advanced Health & Fitness Tracking", 35, "Galaxy Watch 7 is a premium smartwatch"],
  ["ph7465247113283", "/p-samsung-galaxy-watch-7-smartwatch-with-advanced-health-fitness-tracking", "Samsung Galaxy Watch 7 44mm – Smartwatch with Advanced Health & Fitness Tracking", 35, "The Samsung Galaxy Watch 7 44mm is"],
  ["ph15452881518659", "/p-jbl-flip-7-portable-bluetooth-speaker-a-version", "JBL Flip 7 Portable Bluetooth Speaker (A+ Version)", 35, "The JBL Flip 7 is a compact"],
  ["ph15452882731075", "/p-jbl-go-4-portable-bluetooth-speaker-a-version", "JBL Go 4 Portable Bluetooth Speaker (A+ Version)", 32, "The JBL Go 4 is"],
  ["ph7743254331459", "/p-jbl-charge-6-portable-bluetooth-speaker-a-version", "JBL Charge 6 Portable Bluetooth Speaker (A+ Version)", 45, "The JBL Charge 6 is a portable"]];
const IDS = LIST.map(x => x[0]), NAMES = LIST.map(x => x[2]);
for (const [device, size] of Object.entries({phone: {width: 390, height: 844}, laptop: {}})) test(`${device}: customers don't see the five: not in the shop, the searches, the lists or the gift box, and their old links say so`, withStore(size, async ({page, go, search, nav}) => {
  await go("/"); assert.deepEqual(await page.evaluate(ids => storeItems().filter(x => ids.includes(x.id)).map(x => x.id), IDS), []);
  for (const q of ["galaxy watch 7", "watch 7 44mm", "jbl flip 7", "jbl go 4", "jbl charge 6", "jbl"]) assert.deepEqual((await search(q)).filter(r => NAMES.includes(r.name)).map(r => r.name), [], q);
  await page.evaluate(() => document.activeElement.blur()); const shown = sel => page.evaluate(([s, names]) => [...document.querySelectorAll(s)].filter(e => names.some(n => e.textContent.includes(n))).length, [sel, NAMES]);
  for (const u of ["/accessories-all?q=jbl", "/accessories-all?c=audio", "/samsung-accessories-all?q=watch", "/samsung-accessories-all?c=wear", "/samsung-accessories"]) { await nav(u); assert.ok(await page.locator(".cxpage:not([hidden]) a").count() > 0, u); assert.equal(await shown(".cxpage:not([hidden]) article, .cxpage:not([hidden]) a"), 0, u); }
  await nav("/gift-box"); for (const q of ["jbl", "watch 7"]) { await page.fill("#gpQ", q); await page.waitForTimeout(300); assert.equal(await shown(".gp-item"), 0, q); }
  for (const [, link] of LIST) { await nav(link); assert.match(await page.evaluate(() => document.querySelector(".cxpage").innerText), /We couldn't find this product/, link); }
}));
test("a brand left with nothing to show is not offered as a filter, and no shared link or sitemap names the five", withStore({}, async ({page, go, nav}) => {
  await go("/"); await nav("/accessories-all?c=audio"); assert.equal(await page.evaluate(() => [...document.querySelectorAll(".cxpage:not([hidden]) option, .cxpage:not([hidden]) button")].filter(e => /^JBL\b(?! )/.test(e.textContent.trim())).length), 0);
  const cards = JSON.parse(fs.readFileSync(path.join(ROOT, "api/_cards.json"), "utf8")), map = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8"); for (const [, link] of LIST) { assert.equal(link in cards, false, link); assert.ok(!map.includes(link + "<"), link); }
}));
test("their prices and texts are kept, and unhiding one in the admin brings it back as it was", withStore({}, async ({page, go, nav}) => {
  await go("/"); const texts = fs.readdirSync(path.join(ROOT, "js/text")).map(f => JSON.parse(fs.readFileSync(path.join(ROOT, "js/text", f), "utf8")));
  for (const [id, link, name, price, words] of LIST) { assert.deepEqual(await page.evaluate(i => { const p = PHI.find(p => p.id === i); return [phHidden(p), p.name, ...new Set(p.vars.map((_, n) => phV(p, n).p))]; }, id), [true, name, price]); assert.ok(texts.some(t => (t[id.slice(2)] || "").includes(words)), name);
    await page.evaluate(i => { DB.ph[i] = {hide: false}; }, id); await nav(link); assert.ok((await page.evaluate(() => document.querySelector(".cxpage").innerText)).includes(name), name); assert.match(await page.evaluate(() => document.querySelector(".cxpage").innerText), new RegExp("\\$" + price + "\\b")); await page.evaluate(i => { delete DB.ph[i]; }, id); }
}));
