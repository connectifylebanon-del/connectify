/* 20: the header search understands storage and condition, in any order */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("20: iPhone 13 128GB, used iPhone 13 and iphone 13 used find the phone", withStore({}, async ({page, go, search}) => {
  await go("/"); const rows = async q => (await search(q)).filter(r => /^(iPhone|Galaxy) /.test(r.name) && / · |Ask us|Used|Brand new/.test(r.note) && !/·.*(cases|Chargers|protectors)/i.test(r.note));
  for (const q of ["iPhone 13 128GB", "iphone 13 128 gb", "128gb iphone 13", "iphone 13 128"]) { const l = await rows(q); assert.ok(l.some(r => r.name === "iPhone 13" && /Used · 128GB/.test(r.note) && r.price === "$321"), q + JSON.stringify(l)); assert.ok(l.every(r => !/256GB|512GB/.test(r.note)), q); }
  for (const q of ["used iPhone 13", "iphone 13 used", "second hand iphone 13"]) { const l = await rows(q); assert.ok(l.length && l[0].name === "iPhone 13", q); assert.ok(l.every(r => /^Used/.test(r.note)), q + JSON.stringify(l)); }
  for (const q of ["new iphone 18 pro max 512gb", "iphone 18 pro max 512 brand new"]) { const l = await rows(q); assert.match(l[0].note, /Brand new · 512GB/, q); }
  const none = await rows("iphone 18 pro max 1tb"); assert.match(none[0].note, /Ask us about condition/); await page.click(`#hsRes [data-i="${none[0].i}"]`); await page.waitForTimeout(150);
  assert.equal(await page.evaluate(() => document.querySelector('.cxpage [data-act="st"][aria-pressed="true"]').dataset.v), "1024", "opens on the storage that was typed");
}));
test("20: plain searches and tablets with a storage still work", withStore({}, async ({page, go, search}) => {
  await go("/"); assert.ok((await search("iphone 13")).length > 3); assert.ok((await search("ipad 128gb")).some(r => /ipad/i.test(r.name))); assert.ok((await search("used iphone")).filter(r => /^Used/.test(r.note)).length >= 5);
}));
