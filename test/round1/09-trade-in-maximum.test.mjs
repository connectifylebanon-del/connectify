/* 9: one trade-in maximum, worked out from the calculator, always with the phone it is for */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("9: one trade-in maximum everywhere", withStore({}, async ({page, go, nav, text}) => {
  await go("/trade-in");
  const best = await page.evaluate(() => { // press every phone and storage in the calculator, best condition
    const out = {p: 0, name: ""}, sel = document.getElementById("tModel");
    for (const o of [...sel.options]) { sel.value = o.value; sel.onchange();
      for (let i = 0; i < document.querySelectorAll("#tSt button").length; i++) { const b = document.querySelectorAll("#tSt button")[i]; b.click();
        const m = document.getElementById("tOut").textContent.match(/– \$([\d,]+)/), p = m ? +m[1].replace(/,/g, "") : 0; if (p > out.p) { out.p = p; out.name = o.textContent + " " + b.textContent; } } }
    return out; });
  const figure = "$" + best.p.toLocaleString("en-US"); assert.ok(best.p > 0);
  const check = (where, t) => { const all = t.match(/[Uu]p to \$[\d,]+/g) || []; assert.ok(all.length, where + " shows it"); for (const x of all) assert.equal(x.replace(/^u/, "U"), "Up to " + figure, where); assert.ok(t.includes(best.name), where + " names the " + best.name); };
  await nav("/"); check("home", await text("#lp-trade"));
  const galaxies = await page.evaluate(() => allModels().filter(m => m.brand === "samsung").map(m => "/buy-" + m.name.toLowerCase().replace(/\+/g, " plus").replace(/[^a-z0-9]+/g, "-")));
  assert.ok(galaxies.length >= 15);
  for (const u of galaxies) { await nav(u); check(u, await text(".bs-deal")); check(u, await text('[data-act="trade-on"]')); }
  // a new price in the calculator changes it everywhere, on its own
  await page.evaluate(() => { DB.trade["17promax"][256] = 2000; tradeCalc(); });
  await nav("/buy-galaxy-s26"); assert.match(await text(".bs-deal"), /up to \$2,060 for an iPhone 17 Pro Max 256GB/i);
  await nav("/"); assert.match(await text("#lp-trade"), /Up to \$2,060[\s\S]*iPhone 17 Pro Max 256GB/);
}));
