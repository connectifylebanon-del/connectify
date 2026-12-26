/* D: products that match equally well come in the same order in every browser */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("D: the search puts equal matches in the store's own order, whatever the browser's way of sorting", withStore({}, async ({page, go}) => {
  await go("/"); const ask = q => page.evaluate(async q => { const i = document.getElementById("hsInp") || document.querySelector("#hsBox input,[role=combobox]"); i.value = q; i.dispatchEvent(new Event("input", {bubbles: true})); await new Promise(r => setTimeout(r, 400)); return [...document.querySelectorAll("#hsRes .hsi b")].map(b => b.textContent); }, q);
  const qs = ["charger", "13 pro max", "airpods pro 2"], a = []; for (const q of qs) a.push(await ask(q));
  // another browser compares each pair the other way round: a sound rule gives the same order
  await page.evaluate(() => { const s = Array.prototype.sort; Array.prototype.sort = function (f) { return f ? s.call(this, (x, y) => -f(y, x)) : s.call(this); }; });
  for (let i = 0; i < qs.length; i++) { assert.ok(a[i].length > 4, qs[i]); assert.deepEqual(await ask(qs[i]), a[i], qs[i]); }
}));
