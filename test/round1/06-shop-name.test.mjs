/* 6: customers only ever read Connectify's name and number; real makers keep their own name */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "./store.mjs";
test("6: no other shop's name, number or address in the catalogue", withStore({}, async ({page, go, nav, text, search}) => {
  await go("/"); await page.evaluate(() => cxText());
  const r = await page.evaluate(() => { const all = PHI.map(p => ({id: p.id, name: p.name, brand: p.brand, t: [p.name, p.brand, p.desc, p.h, ...p.vars.map(v => v.t)].join("\n")}));
    return {n: all.length, bad: all.filter(p => /phone[\s-]?hub|71\s?555\s?017|hadath?\b/i.test(p.t)).map(p => p.name), numbers: [...new Set(all.flatMap(p => p.t.match(/\+961[\d ]{8,}/g) || []))].map(x => x.trim()),
      cut: PHI.filter(p => /Connectify[^\n]{0,40}\bwith\s*(\n|$)/.test(p.desc || "")).length, brands: Object.fromEntries(all.map(p => [p.id, p.brand]))}; });
  assert.equal(r.n, 1582, "no product was lost"); assert.deepEqual(r.bad, []); assert.deepEqual(r.numbers, ["+961 71 062 768"]); assert.equal(r.cut, 0);
  for (const [id, brand] of [["ph7721404989507", "ACEFAST"], ["ph7721386934339", "ACEFAST"], ["ph7721386836035", "ACEFAST"], ["ph7634422136899", "BERLIA"], ["ph7726418755651", "Winnes"], ["ph15503894937667", "Connectify"]]) assert.equal(r.brands[id], brand, id);
  const count = b => Object.values(r.brands).filter(x => x === b).length;
  assert.deepEqual([count("Apple"), count("Samsung"), count("HOCO"), count("Anker")], [22, 12, 411, 22], "real brands are untouched");
  await nav("/p-turbo-handheld-fan-air-blower-110-000rpm-45m-s-acefast-yf3"); await page.waitForTimeout(300); assert.match(await text(), /Available at Connectify, with delivery all over Lebanon\. Questions\? WhatsApp us at \+961 71 062 768\./);
  await nav("/p-silicone-magsafe-case-for-iphone-14pro-14promax-phonehub-lebanon"); assert.match(await text("h1") || await text(".pp-grid h1"), /./); assert.match(await text(".pp-grid"), /14/, "the old address still opens the product");
  assert.equal((await search("phonehub")).length, 0);
}));
test("6: the catalogue file changed in text only", () => { const s = fs.readFileSync(path.join(ROOT, "js/catalog.js"), "utf8"); assert.doesNotMatch(s.replace(/^\/\*[\s\S]*?\*\//, ""), /phone[\s-]?hub/i); });
