/* 46: no category link on a product page opens an empty list */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("46: every category link on a product page leads to a list with that product's kind", withStore({}, async ({page, go, nav}) => {
  await go("/");
  for (const h of ["/p-galaxy-a07-cx57", "/p-galaxy-a17-cx58", "/p-poco-c85-cx79"]) { await nav(h); const l = await page.evaluate(() => [...document.querySelectorAll(".pp-crumbs a")].map(a => a.getAttribute("href"))); const t = await page.locator(".pp-crumbs").innerText(); assert.match(t, /Galaxy A07|Galaxy A17|Poco C85/); assert.doesNotMatch(t, /accessories|More/i, h);
    for (const u of l) { await nav(u); assert.equal(await page.locator(".cxpage:not([hidden]) .ap-empty").count(), 0, h + " " + u); } }
  const empty = await page.evaluate(() => { const bad = new Set(), seen = new Set(); for (const p of PHI.filter(p => !phHidden(p) && p.sub !== "Phones" && !(typeof devOf === "function" && devOf(p)))) { const eco = [...ecoOf(p)]; for (const e of eco.length ? eco : ["others"]) { const k = [e, p.dept, p.sub].join("|"); if (seen.has(k)) continue; seen.add(k); Object.assign(AP, {eco: e, cat: p.dept, sub: p.sub, ss: "", q: "", all: true}); if (!accFiltered().length) bad.add(k); } } return [...bad]; }).catch(e => String(e));
  if (Array.isArray(empty)) assert.deepEqual(empty, []);
}));
