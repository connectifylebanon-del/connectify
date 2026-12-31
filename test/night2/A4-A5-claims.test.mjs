/* A4, A5: no page promises a warranty on every phone, and none says "graded honestly" (a note on one phone in stock is the owner's own, and so is the one sentence on used phones: test/night5/used-warranty) */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const USED = "Warranty included. Ask us on WhatsApp for the details.", USED_PAGES = ["/used-iphone", "/used-samsung", "/gift-box"];
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), cards = JSON.parse(fs.readFileSync(path.join(ROOT, "api/_cards.json"), "utf8"));
const PAGES = ["/", "/shop-iphone", "/shop-ipad", "/shop-mac", "/used-iphone", "/used-samsung", "/apple-accessories", "/samsung-accessories", "/accessories-all", "/gift-box", "/trade-in", "/how-to-order", "/buy-iphone-17", "/buy-galaxy-s26-ultra", "/buy-iphone-13", "/bag", "/checkout"];
test("A4: no general warranty promise", withStore({width: 1280}, async ({page, go, nav}) => {
  assert.doesNotMatch(html.replace(USED, ""), /covered by warranty|warranty included|comes with a warranty|delivery, warranty/i); for (const [k, v] of Object.entries(cards)) if (!k.startsWith("/p-")) assert.doesNotMatch(v.join(" "), /warrant/i, k);
  await go("/"); const notes = await page.evaluate(() => DB.units.map(u => u.note).filter(Boolean));
  for (const u of PAGES) { await nav(u); let t = await page.evaluate(() => document.body.innerText); for (const n of notes) t = t.replaceAll(n, ""); if (USED_PAGES.includes(u)) t = t.replaceAll(USED, ""); assert.doesNotMatch(t, /warrant|guarantee/i, u); }
  await nav("/how-to-order"); const tops = await page.evaluate(() => [...document.querySelectorAll("#how .step")].map(e => Math.round(e.getBoundingClientRect().top))); assert.equal(tops.length, 3); assert.equal(new Set(tops).size, 1, "three steps, one row");
}));
test("A5: graded honestly is gone, from the pages and from what a shared link shows", withStore({}, async ({page, go, nav}) => {
  assert.doesNotMatch(html, /graded honestly|honest/i); assert.doesNotMatch(JSON.stringify(cards), /graded honestly/i);
  await go("/"); for (const u of ["/", "/used-iphone", "/used-samsung"]) { await nav(u); assert.match(await page.evaluate(() => document.body.innerText), /checked by us[.,]/i, u); assert.match(await page.evaluate(() => document.querySelector('meta[name="description"]').content), /\S/); }
}));
