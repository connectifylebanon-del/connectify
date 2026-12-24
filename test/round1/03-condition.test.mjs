/* 3: three conditions (Brand new, Open box, Used), always the real one from the stock list.
   "New and sealed" only for a phone we have brand new; otherwise "Ask us about condition". */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("3: buy pages tell the real condition", withStore({}, async ({page, go, nav, text}) => {
  await go("/buy-iphone-18-pro-max?color=Black");
  assert.match(await text(".bp-sub"), /^New and sealed in the box\./); assert.match(await text(".bp-box"), /Sealed box/);
  await page.click('[data-act="color"][data-v="Burgundy"]');
  assert.match(await text(".bp-sub"), /^Ask us about condition\./); assert.doesNotMatch(await text(), /sealed/i);
  const all = await page.evaluate(() => allModels().filter(m => !m.custom).map(m => ({id: m.id, apple: m.brand !== "samsung", url: "/buy-" + m.name.toLowerCase().replace(/\+/g, " plus").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), isNew: DB.units.some(u => u.m === m.id && u.cond === "new" && u.qty > 0)})));
  assert.ok(all.length >= 49);
  for (const m of all) { await nav(m.url); const t = await text(), d = await page.evaluate(() => document.querySelector('meta[name="description"]').content);
    if (m.isNew) assert.match(t, /sealed/i, m.id + " is in stock brand new"); else { assert.doesNotMatch(t + d, /sealed/i, m.id); assert.match(t, /Ask us about condition/, m.id); } }
  await nav("/buy-iphone-13"); await page.click('.cxpage [data-act="wa"]');
  const msg = await page.locator("#waModal").textContent(); assert.match(msg, /iPhone 13/); assert.match(msg, /condition/); assert.doesNotMatch(msg, /Brand new|, New,/);
}));
test("3: a buy page points to the same phone used, never to a broken one", withStore({}, async ({page, go, nav, text}) => {
  await go("/buy-iphone-13"); assert.match(await text(".bp-used"), /Used from \$321/);
  await page.click(".bp-used a"); await page.waitForTimeout(150); assert.match(await text(), /iPhone 13 Pink \| 128GB/); assert.doesNotMatch(await text(".us-grid"), /iPhone 14/);
  await nav("/buy-galaxy-s25-ultra"); assert.equal(await page.locator(".bp-used").count(), 0);
}));
test("3: only the three conditions can be picked, and the gift box and phones sold as products follow the same rule", withStore({}, async ({page, go, nav, text}) => {
  await go("/?p=phone&id=18promax&unit=u18&color=Black&st=256&cond=new&sim=psim");
  await page.waitForFunction(() => document.getElementById("pvModal").classList.contains("on"), null, {timeout: 15000});
  assert.deepEqual(await page.locator('#pvBody [data-k="cond"]').allInnerTexts(), ["Brand new", "Open box", "Used"]);
  await go("/gift-box");
  const rows = await page.evaluate(() => { const x = giftCatalog().find(x => x.p.gph && x.p.m.id === "18promax"), i = t => x.vs.find(v => v.v.t === t).i, out = [];
    for (const t of ["256GB · Black", "256GB · Burgundy"]) { cart.length = 0; GB.sel.length = 0; GB.sel.push({p: x.p, vi: i(t)}); gbCheckout("", ""); out.push(cart.find(r => r.kind === "phone")); } cart.length = 0; renderCart(); return out; });
  assert.match(rows[0].detail, /Brand new/); assert.equal(rows[0].cond, "new");
  assert.match(rows[1].detail, /Ask us about condition/); assert.equal(rows[1].cond, undefined); assert.doesNotMatch(rows[1].key, /\|new\|/);
  for (const [u, want] of [["/p-galaxy-a16-cx93", /Condition: Used/], ["/p-galaxy-a54-cx1", /Ask us about condition/], ["/p-galaxy-a17-cx58", /Ask us about condition/]]) { await nav(u); assert.match(await text(".pp-cond"), want, u); }
  await nav("/p-lito-crown-halo-camera-lens-protector-iphone-18-pro"); assert.equal(await page.locator(".pp-cond").count(), 0, "accessories don't show it");
}));
