/* A search for one phone, tablet or watch never leads to another one: in the results, on the product page, in the bag, in the gift box and in the order.
   Cause of the bug: "iPhone 13 mini case" matched "13" from one option and "mini" from another, and the page then chose the first option in stock (iPhone X/Xs). */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {openStore, withStore} from "../round1/store.mjs"; import {fakeDb, STAFF_LOGIN} from "../night4/fake-db.mjs";
const MADE = JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/made-for.json"), "utf8"));
const CASE = "ph7380018987075", PHONE = {width: 390, height: 844}, LAPTOP = {width: 1280, height: 860};
const chosen = page => page.evaluate(() => [...document.querySelectorAll('.pp-opt [data-ppo][aria-pressed="true"]')].map(b => b.dataset.v));
const button = page => page.evaluate(() => document.querySelector(".pp-acts").innerText.trim());
const bag = page => page.evaluate(() => cart.map(i => i.title + " | " + i.detail));
const path_ = page => page.evaluate(() => location.pathname + location.search);
const slug = (page, id) => page.evaluate(x => cxProductPath(PHI.find(p => p.id === x)), id);
const pick = async (page, text) => { await page.locator(".pp-opt [data-ppo]", {hasText: new RegExp("^" + text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&") + "$")}).first().click(); await page.waitForTimeout(80); };
/* marks options sold out, as the admin does */
const soldOut = (page, id, rx) => page.evaluate(([x, r]) => { const p = PHI.find(q => q.id === x), all = DB.ph || (DB.ph = {}), o = all[x] = all[x] || {}; o.v = o.v || {}; p.vars.forEach((v, i) => { if (new RegExp(r).test(v.t)) o.v[i] = {ok: false, q: 0}; }); searchRefresh(); }, [id, rx]);

test("iPhone 13 mini case: nothing for another iPhone is shown, and WhatsApp is offered", withStore({}, async ({page, go, search}) => {
  await go("/"); for (const q of ["iPhone 13 mini case", "13 mini case", "كفر ايفون ١٣ ميني", "iphnoe 13 minni case", "coque iphone 13 mini"]) {
    assert.deepEqual(await search(q), [], q); const box = await page.evaluate(() => { const e = document.querySelector("#hsRes"); return {t: e.innerText, a: decodeURIComponent((e.querySelector('a[href*="wa.me"]') || {href: ""}).href)}; });
    assert.match(box.t, /iPhone 13 mini/, q); assert.match(box.t, /Ask us on WhatsApp/, q); assert.match(box.a, /iPhone 13 mini/, q); }
}));
test("the same case by its direct address: no model is chosen, and the bag stays empty until there is one", withStore({}, async ({page, nav, go}) => {
  await go("/"); await nav(await slug(page, CASE)); assert.deepEqual(await chosen(page), []); assert.match(await button(page), /Choose your model/); assert.doesNotMatch(await button(page), /Add to bag/);
  await page.click(".pp-acts button"); await page.waitForTimeout(100); assert.deepEqual(await bag(page), []); assert.match(await page.evaluate(() => document.activeElement.closest(".pp-opt").innerText), /iPhone 11/, "goes to the list of models");
  await pick(page, "iPhone 13"); assert.deepEqual(await chosen(page), ["iPhone 13"]); await page.click("[data-ppadd]"); await page.waitForTimeout(150); assert.deepEqual((await bag(page)).map(x => x.split(" | ").pop()), ["iPhone 13"]);
}));
for (const [device, size] of Object.entries({phone: PHONE, laptop: LAPTOP})) test(`${device}: a searched model is the one chosen, for 13, 13 Pro, 13 Pro Max and shared options`, withStore(size, async ({page, go, search}) => {
  for (const [q, want] of [["iPhone 13 rubber edge case", "iPhone 13"], ["13 pro rubber edge case", "iPhone 13 Pro"], ["13 promax rubber edge case", "iPhone 13 Pro Max"], ["iphone 12 pro rubber edge case", "iPhone 12 / 12 Pro"], ["iphone 12 rubber edge case", "iPhone 12 / 12 Pro"], ["iphone 12 mini rubber edge", "iPhone 12 Mini"], ["iphone 18 pro max rubber edge", "iPhone 17/18 Pro Max"], ["كفر ايفون 13 برو ماكس rubber edge", "iPhone 13 Pro Max"], ["iphone xr rubber edge", "iPhone XR"]]) {
    await go("/"); const row = (await search(q)).find(r => /Apple MagSafe Clear Case . Rubber Edge/.test(r.name)); assert.ok(row, q); await page.click(`#hsRes [data-i="${row.i}"]`); await page.waitForTimeout(200);
    assert.deepEqual(await chosen(page), [want], q); assert.match(await button(page), /Add to bag/, q);
    await page.click("[data-ppadd]"); await page.waitForTimeout(100); assert.deepEqual((await bag(page)).map(x => x.split(" | ").pop()), [want], q); await page.evaluate(() => { cart.length = 0; renderCart(); }); }
}));
test("a phone search shows that phone; \"series\" shows all of them", withStore({}, async ({go, search}) => {
  await go("/"); const phones = async q => [...new Set((await search(q)).filter(r => !/^Fits/.test(r.note)).map(r => r.name))].filter(n => /^iPhone \d+( Pro| Pro Max| Plus|e)?$/.test(n)).sort();
  assert.deepEqual(await phones("iphone 16"), ["iPhone 16"]); assert.deepEqual(await phones("iphone 16 pro max"), ["iPhone 16 Pro Max"]); assert.deepEqual(await phones("iphone 16 series"), ["iPhone 16", "iPhone 16 Plus", "iPhone 16 Pro", "iPhone 16 Pro Max", "iPhone 16e"]); assert.deepEqual(await phones("iphone 18"), ["iPhone 18 Pro", "iPhone 18 Pro Max"]);
}));
test("every model we list: every result fits it, and opens on it", withStore({}, async ({page, go}) => {
  await go("/"); const out = await page.evaluate(async made => { const bad = [], count = {}, inp = document.querySelector("#hsQ"), fits = (id, val, name) => { const l = made[id].models[val] ?? made[id].models[""] ?? "", all = []; let head = "";
      l.split(", ").forEach(x => { const m = /^(iPhone|Galaxy|Apple Watch|iPad) /.exec(x); if (m) head = m[1]; all.push(m ? x : head + " " + x); }); return all.includes(name); };
    /* the whole list, not only the eight rows shown: exactly the products made for the model, no more and no fewer */
    const name = m => m.name.replace(/[()]/g, ""); for (const m of allModels()) { const got = storeItems().filter(x => x.p && made[x.id] && siteMatch(x, name(m))).map(x => x.id).sort().join(), want = Object.keys(made).filter(id => Object.keys(made[id].models).some(v => fits(id, v, m.name))).sort().join(); if (got !== want) bad.push(m.name + " finds " + got + " instead of " + want); }
    for (const m of allModels()) { let n = 0; for (const word of ["case", "screen protector", "camera"]) { inp.value = m.name.replace(/[()]/g, "") + " " + word; inp.dispatchEvent(new Event("input"));
        const total = (/(\d+) products?/i.exec(document.querySelector("#hsRes").innerText) || [0, 0])[1]; n += +total;
        for (let i = 0; i < document.querySelectorAll('#hsRes .hsi').length; i++) { const b = document.querySelectorAll('#hsRes .hsi')[i], name = b.querySelector("b").textContent, p = PHI.filter(x => x.name === name && made[x.id]); if (!p.length) { bad.push(m.name + ": " + name); continue; }
          b.click(); await new Promise(r => setTimeout(r)); const id = PHI.find(x => cxProductPath(x) === location.pathname).id, k = made[id].k, sel = [...document.querySelectorAll(".pp-opt")].flatMap(o => [...o.querySelectorAll('[data-ppo][aria-pressed="true"]')]).find(x => +x.dataset.ppo === k);
          const vals = Object.keys(made[id].models); if (!fits(id, sel ? sel.dataset.v : vals.length === 1 ? vals[0] : "", m.name)) bad.push(`${m.name} ${word}: ${id} opened on ${sel ? sel.dataset.v : "nothing"}`); if (!/Add to bag/.test(document.querySelector(".pp-acts").innerText)) bad.push(`${m.name}: ${id} can't be added`);
          inp.value = m.name.replace(/[()]/g, "") + " " + word; inp.dispatchEvent(new Event("input")); } } count[m.name] = n; }
    return {bad, count}; }, MADE);
  assert.deepEqual(out.bad, []); assert.equal(Object.keys(out.count).length, 49);
  assert.ok(out.count["iPhone 13"] > 0); assert.equal(out.count["iPhone 13 mini"], 0);
}));
test("tablets and watches: the size that was typed is the size chosen", withStore({}, async ({page, go, search}) => {
  for (const [q, name, want] of [["uag ipad air 11 case", /UAG iPad Case/, "iPad Air 11"], ["uag ipad 10 case", /UAG iPad Case/, "iPad 10.9 / 11 a16"], ["uag ipad 9th gen case", /UAG iPad Case/, "iPad 7/8/9 (10.2)"], ["ipad pro 13 origami", /Origami/, "iPad Pro 12.9 / 13"], ["galaxy tab a9+ case", /Galaxy Tab Flip/, "A9+ / A11+"],
    ["apple watch 45mm clear case", /Lito Watch Clear Case/, "45mm"], ["apple watch series 10 42mm clear case", /Lito Watch Clear Case/, "42mm (s10/s11)"], ["apple watch 41mm ocean band", /Ocean Band/, "38/40/41 | series 10/11 42mm"], ["apple watch ultra ocean band", /Ocean Band/, "42/44/45/46/49 mm"]]) {
    await go("/"); const row = (await search(q)).find(r => name.test(r.name)); assert.ok(row, q); await page.click(`#hsRes [data-i="${row.i}"]`); await page.waitForTimeout(150); assert.equal((await chosen(page))[0], want, q); }
  await go("/"); const row = (await search("apple watch 42mm clear case")).find(r => /Lito Watch Clear/.test(r.name)); await page.click(`#hsRes [data-i="${row.i}"]`); await page.waitForTimeout(150); assert.deepEqual(await chosen(page), [], "42mm exists in two sizes: the customer chooses");
}));
test("changing the model, then refresh and Back, keeps the chosen one and never changes it alone", withStore(PHONE, async ({page, go, nav}) => {
  await go("/"); const id = "ph7565633880131"; await nav(await slug(page, id)); assert.deepEqual(await chosen(page), []);
  await pick(page, "Diamond Pink"); assert.deepEqual(await chosen(page), ["Diamond Pink"], "a colour alone doesn't choose a phone"); assert.match(await button(page), /Choose your model/);
  await pick(page, "iPhone 14"); assert.deepEqual(await chosen(page), ["iPhone 14", "Diamond Pink"]); await pick(page, "iPhone 15 Pro"); assert.deepEqual(await chosen(page), ["iPhone 15 Pro", "Diamond Pink"]);
  const at = await path_(page); assert.match(at, /[?&]v=\d+/); await page.reload(); await page.waitForFunction(() => document.querySelector(".pp-opt")); assert.deepEqual(await chosen(page), ["iPhone 15 Pro", "Diamond Pink"]);
  await nav("/bag"); await page.goBack(); await page.waitForTimeout(250); assert.equal(await path_(page), at); assert.deepEqual(await chosen(page), ["iPhone 15 Pro", "Diamond Pink"]);
}));
test("a colour that isn't made for the chosen model can't change the model", withStore({}, async ({page, go}) => {
  await go("/"); const bad = await page.evaluate(async made => { const out = [];
    for (const [id, x] of Object.entries(made)) { if (x.k < 0 || Object.keys(x.models).length < 2) continue; const p = PHI.find(q => q.id === id); for (const val of Object.keys(x.models)) { cxNav(cxProductPath(p)); const f = [...document.querySelectorAll(`[data-ppo="${x.k}"]`)].find(b => b.dataset.v === val); if (!f) { out.push(id + " no " + val); continue; } f.click();
        for (let i = 0; ; i++) { const others = [...document.querySelectorAll("[data-ppo]")].filter(b => +b.dataset.ppo !== x.k); if (i >= Math.min(others.length, 6)) break; others[i].click(); const now = document.querySelector(`[data-ppo="${x.k}"][aria-pressed="true"]`); if (!now || now.dataset.v !== val) { out.push(`${id}: ${val} became ${now && now.dataset.v}`); break; } } } }
    return out; }, MADE); assert.deepEqual(bad, []);
}));
test("a direct link to an option opens exactly that option, the first one included", withStore({}, async ({page, go}) => {
  await go("/"); const bad = await page.evaluate(ids => { const out = []; for (const id of ids) { const p = PHI.find(q => q.id === id); p.vars.forEach((v, i) => { if (p.vars.length < 2 || i > 60) return; cxNav(cxProductPath(p) + "?v=" + i); const got = [...document.querySelectorAll('[data-ppo][aria-pressed="true"]')].map(b => b.dataset.v).join(" / "); if (got !== v.t) out.push(id + " ?v=" + i + ": " + got + " instead of " + v.t); }); } return out; }, Object.keys(MADE));
  assert.deepEqual(bad, []);
}));
test("a sold-out model says so and stays the chosen one", withStore({}, async ({page, go, search}) => {
  await go("/"); await soldOut(page, CASE, "^iPhone 13$"); const row = (await search("iphone 13 rubber edge case")).find(r => /Rubber Edge/.test(r.name)); assert.ok(row); assert.match(row.price, /Sold out/); await page.click(`#hsRes [data-i="${row.i}"]`); await page.waitForTimeout(150);
  assert.deepEqual(await chosen(page), ["iPhone 13"]); const t = await page.evaluate(() => document.querySelector(".pp-info").innerText); assert.match(t, /Sold out for iPhone 13\b(?! )/); assert.match(await button(page), /Ask us on WhatsApp/); assert.equal(await page.locator("[data-ppadd]").count(), 0);
  await page.evaluate(() => { window.__wa = null; const f = showWA; showWA = (m, ...a) => { __wa = m; return f(m, ...a); }; }); await page.click(".pp-acts button"); assert.match(await page.evaluate(() => __wa), /iPhone 13\)/);
}));
test("a quick add on a card never chooses a model", withStore({}, async ({page, go, nav}) => {
  await go("/"); const bad = await page.evaluate(async made => { const out = []; for (const eco of ["apple", "samsung"]) { cxNav(`/${eco}-accessories-all?c=cases`); for (let i = 0; i < 12; i++) { const m = document.querySelector("[data-apmore]"); if (!m) break; m.click(); }
      for (const b of document.querySelectorAll("[data-apadd]")) { const x = made[b.dataset.apadd]; if (x && Object.keys(x.models).length > 1) out.push(b.dataset.apadd); } } return out; }, MADE); assert.deepEqual(bad, []);
  await nav("/apple-accessories-all?q=" + encodeURIComponent("iphone 13 pro rubber edge case")); await page.locator(".ap-card .ap-hit").first().click(); await page.waitForTimeout(150); assert.deepEqual(await chosen(page), ["iPhone 13 Pro"], "a card found by a search opens on the searched model");
  await nav("/apple-accessories-all?q=" + encodeURIComponent("iphone 13 mini case")); const t = await page.evaluate(() => document.querySelector("#apList").innerText); assert.equal(await page.locator(".ap-card").count(), 0); assert.match(t, /iPhone 13 mini/); assert.match(t, /Ask us on WhatsApp/);
}));
test("gift box: a case asks for the model first, and a search chooses it", withStore({}, async ({page, go, nav}) => {
  await go("/"); await nav("/gift-box"); const find = async q => { await page.fill("#gpQ", q); await page.waitForTimeout(300); }; const card = `.gp-item:has([data-v="${CASE}"])`;
  await find("rubber edge protection"); assert.match(await page.locator(card).innerText(), /Choose your model/); await page.click(`${card} .gp-add`); await page.waitForTimeout(100); assert.equal(await page.evaluate(() => GB.sel.length), 0);
  await page.selectOption(`${card} select`, {label: await page.evaluate(sel => [...document.querySelectorAll(sel)].find(o => /^iPhone 14 ·/.test(o.textContent)).textContent, `${card} option`)}); await page.waitForTimeout(100); assert.match(await page.evaluate(() => document.querySelector("#gpSel").innerText), /iPhone 14(?! P)/);
  await page.click("[data-act=gp-rm]"); await find("iphone 13 pro max rubber edge"); await page.click(`${card} .gp-add`); await page.waitForTimeout(100); assert.match(await page.evaluate(() => document.querySelector("#gpSel").innerText), /iPhone 13 Pro Max/);
  await find("iphone 13 mini case"); assert.equal(await page.locator(".gp-item").count(), 0);
}));
test("\"Fits:\" is on every case, protector and band, from our own product data; when it isn't clear it says to ask", withStore({}, async ({page, go}) => {
  await go("/"); const bad = await page.evaluate(made => { const out = []; for (const [id, x] of Object.entries(made)) { const p = PHI.find(q => q.id === id); cxNav(cxProductPath(p)); const l = document.querySelector(".pp-fits"), t = l ? l.innerText.replace(/\s+/g, " ").trim() : ""; const vals = Object.values(x.models);
      if (vals.some(v => !v)) { if (!/^Fits: Ask us on WhatsApp$/.test(t) || !l.querySelector('a[href*="wa.me"]')) out.push(id + ": " + t); continue; }
      if (/ \+\d+$/.test(t) && document.querySelector("[data-ppask]")) { const n = document.querySelectorAll("[data-ppmodel] button").length; if (n !== vals.length) out.push(id + ": " + n + " models to choose from, not " + vals.length); continue; }   // a long list is short here, and in full right below, as the options
      if (!t.startsWith("Fits: ") || !vals.every(v => t.includes(v.split(", ")[0].replace(/^(iPhone|Galaxy Tab|Galaxy|Apple Watch|iPad|AirPods|WHOOP) /, "")))) out.push(id + ": " + t + " / " + vals); } return out; }, MADE); assert.deepEqual(bad, []);
  const cards = await page.evaluate(() => { cxNav("/apple-accessories-all?c=cases"); return [...document.querySelectorAll(".ap-card")].map(c => c.innerText); }); assert.ok(cards.length > 10 && cards.filter(c => /Fits: (iPhone|iPad|Galaxy|AirPods|MacBook|Ask us)/.test(c)).length >= cards.length - 2);
}));
test("the model is in the bag, the checkout, the WhatsApp message and the order in the admin", async () => {
  let items; await withStore({}, async ({page, go, nav}) => { await go("/");
    for (const [id, val] of [[CASE, "iPhone 13 Pro"], ["ph7377199169603", "15pro"], ["ph7534867972163", null], ["ph7809568112707", null]]) { await nav(await slug(page, id)); if (val) await pick(page, val); await page.click("[data-ppadd]"); await page.waitForTimeout(80); }
    const lines = await bag(page), want = [/iPhone 13 Pro$/, /iPhone 15 Pro/, /iPhone Air/, /Model to confirm on WhatsApp/]; assert.equal(lines.length, 4); want.forEach((r, i) => assert.match(lines[i], r));
    for (const p of ["/bag", "/checkout"]) { await nav(p); const t = await page.evaluate(() => document.querySelector(".cxpage").innerText); want.slice(0, 3).forEach(r => assert.match(t, new RegExp(r.source.replace("$", "")), p)); }
    await nav("/bag"); assert.match(await page.evaluate(() => document.querySelector(".ck-line a").getAttribute("href")), /\?v=\d+$/, "the bag links to the chosen option");
    items = await page.evaluate(() => cart.map(i => ({kind: i.kind, id: i.id, vi: i.vi, key: i.key, title: i.title, detail: i.detail, price: i.price})));
    const msg = await page.evaluate(l => { const m = cxOrderMessage({id: "C-EXAMPLE1", name: "Example", phone: "", area: "", items: l}, fmt$); return m.msg || m; }, items); want.forEach(r => assert.match(msg, new RegExp(r.source.replace("$", ""), "m")));
  })();
  /* the same order, opened by staff in the admin (pretend database, example order) */
  const db = fakeDb({units: [], orders: [{items}]}), s = await openStore({width: 390, height: 844, storage: STAFF_LOGIN}); await db.join(s.page);
  try { await s.go("/"); await s.page.waitForFunction(() => LIVE.staff && DB.orders.some(o => o.remote), null, {timeout: 20000}); await s.page.evaluate(() => { setAdmin(true); go("orders"); }); await s.page.waitForTimeout(300);
    const t = await s.page.evaluate(() => document.querySelector(".oitems").innerText); for (const r of [/iPhone 13 Pro\b/, /iPhone 15 Pro/, /iPhone Air/, /Model to confirm on WhatsApp/]) assert.match(t, r, "admin order"); } finally { await s.close(); }
});
