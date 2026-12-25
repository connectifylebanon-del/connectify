/* Copies never carry our own name as their brand: no brand line on them at all */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
const COPIES = {ph15444016267331: "Whoop 5.0 Peak 1:1", ph7762306138179: "PS4 DualShock 4", ph7727288418371: "X-Sport Boyol Pop"};
test("copies show no brand, and nothing that calls itself a copy is branded Connectify", withStore({}, async ({page, go, nav}) => {
  await go("/"); await page.evaluate(() => cxText());
  const r = await page.evaluate(ids => ({brand: Object.fromEntries(ids.map(id => [id, PHmap.get(id).brand])), h: Object.fromEntries(ids.map(id => [id, PHmap.get(id).h])),
    wrong: PHI.filter(p => /connectify/i.test(p.brand) && /\b1:1|\bA\+|\bAAA\b|replica|\bcopy\b|\bstyle a17\b/i.test([p.name, p.desc].join("\n"))).map(p => p.name)}), Object.keys(COPIES));
  for (const [id, name] of Object.entries(COPIES)) assert.equal(r.brand[id], "", name);
  assert.deepEqual(r.wrong, []);
  for (const [id, name] of Object.entries(COPIES)) {
    await nav("/p-" + r.h[id]); const line = await page.locator(".cxpage:not([hidden]) .pp-brand").first().innerText();
    assert.ok(line.trim() && !/connectify|generic|·/i.test(line), `${name}: only the category shows, got "${line}"`);
    const card = await page.evaluate(i => phCard(PHmap.get(i), 0), id); assert.doesNotMatch(card, /pbrand">\s*(Connectify|Generic)/, name);
  }
  await page.evaluate(() => fillBrands()); assert.ok(!(await page.locator("#brandSel option").allInnerTexts()).some(t => /^\s*\(|undefined/.test(t)), "no empty name in the brand filter");
}));
