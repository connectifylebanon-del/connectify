/* D: "How to order" was empty in Safari's engine: the drifting colour must sit under the words without a negative z-index */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("D: the words sit above the drifting colour in every glass section", withStore({}, async ({page, go, nav}) => {
  await go("/"); await nav("/how-to-order"); const r = await page.evaluate(() => [...document.querySelectorAll(".aura")].flatMap(s => [...s.children].map(e => [s.id, e.className, getComputedStyle(e).zIndex, getComputedStyle(e).position])));
  assert.ok(r.some(x => /blob/.test(x[1])) && r.some(x => x[1] === "wrap")); for (const [id, c, z, p] of r) { assert.equal(z, /blob/.test(c) ? "0" : "1", id + " " + c); assert.notEqual(p, "static"); }
}));
