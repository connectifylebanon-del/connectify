/* 42: Clear bag keeps its distance from the line above it */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
for (const width of [1280, 360]) test("42: a gap between the last product's line and Clear bag at " + width, withStore({width}, async ({page, go, nav}) => {
  await go("/"); await page.evaluate(() => { const p = PHI.find(p => !phHidden(p) && p.vars.some((v, i) => phV(p, i).p && phV(p, i).ok)); addPH(p, p.vars.findIndex((v, i) => phV(p, i).p && phV(p, i).ok)); }); await nav("/bag");
  const gap = await page.evaluate(() => document.querySelector("[data-ckclear]").getBoundingClientRect().top - document.querySelector(".ck-lines").getBoundingClientRect().bottom); assert.ok(gap >= 17 && gap <= 19, "gap " + gap);
}));
