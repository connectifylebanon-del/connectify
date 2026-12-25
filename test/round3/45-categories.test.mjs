/* 45: products sit in the category their own name says. */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const WANT = {15400151941187: "Phone holders & stands", 15481592315971: "Headphones", 7674333593667: "Headphones", 7534075609155: "Headphones", 7384822186051: "Headphones", 15567220506691: "Earbuds", 7625578479683: "Smart watches",
  7809472856131: "Headphones", 7809471873091: "Headphones", 7528580251715: "Earbuds", 7578286489667: "Watch bands", 7460096704579: "Microphones", 7460096507971: "Microphones", 15431700545603: "Lights", 7778823045187: "Lights", 7374265385027: "Car accessories"};
test("45: misplaced products", withStore({}, async ({page, go}) => {
  await go("/"); const r = await page.evaluate(ids => ids.map(i => { const p = PHmap.get("ph" + i); return [p.sub, PH.subs[p.dept].includes(p.sub), PH.depts.some(d => d[0] === p.dept)]; }), Object.keys(WANT));
  Object.entries(WANT).forEach(([id, sub], i) => assert.deepEqual(r[i], [sub, true, true], id));
  const bad = await page.evaluate(() => PHI.filter(p => p.sub === "Phone cases" && /earbuds|bracelet|headphones/i.test(p.name) || p.sub === "Earbuds" && /over-ear|headphones|wrist strap/i.test(p.name)).map(p => p.name)); assert.deepEqual(bad, []);
}));
