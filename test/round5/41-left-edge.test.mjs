/* 41: the line under a heading starts at the heading's left edge */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
for (const width of [1440, 768, 360]) test("41: heading and line share one left edge at " + width, withStore({width}, async ({page, go, nav}) => {
  const edges = () => page.evaluate(() => [...document.querySelectorAll(".ck-head,.lp-used")].filter(e => e.getClientRects().length).map(e => { const l = q => Math.round(e.querySelector(q).getBoundingClientRect().left); return l("h1,h3") === l(":scope>p"); }));
  await go("/"); assert.deepEqual(await edges(), [true, true]);
  for (const u of ["/bag", "/checkout", "/p-nothing-here"]) { await nav(u); assert.deepEqual(await edges(), [true], u); }
  await page.evaluate(() => { const p = PHI.find(p => !phHidden(p) && p.vars.some((v, i) => phV(p, i).p && phV(p, i).ok)); addPH(p, p.vars.findIndex((v, i) => phV(p, i).p && phV(p, i).ok)); });
  for (const u of ["/bag", "/checkout"]) { await nav(u); assert.deepEqual(await edges(), [true], u + " with an item"); }
}));
