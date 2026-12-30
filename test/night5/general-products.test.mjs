/* "iPhone 13 charger" said we had nothing, although we sell many. A search for a model plus a general product (charger, cable, power bank, holder, headphones...) shows them
   under "Not made for one model", never as made for it, and leaves out what has the wrong plug. Cases, protectors and bands stay strict. */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const PLUGS = JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/plugs.json"), "utf8")), LINE = "Not made for one model", PHONE = {width: 390, height: 844};
const box = page => page.evaluate(() => { const e = document.querySelector("#hsRes"); return {heads: [...e.querySelectorAll(".hsh")].map(h => h.textContent), text: e.innerText, wa: !!e.querySelector('a[href*="wa.me"]')}; });
/* every product a search gives in the whole shop, not only the rows shown: [id, made for the model?] */
const all = (page, q) => page.evaluate(t => storeItems().filter(x => x.p && siteMatch(x, t)).map(x => [x.id, siteGen(x, t) ? "general" : "made"]), q);
const has = (plug, x) => typeof plug === "string" ? plug.split("+").includes(x) : Object.values(plug).some(v => v.split("+").includes(x));
/* a plug is stated, and it isn't this one: only this may be left out, or something our data contradicts itself about */
const wrong = (id, port) => { const p = PLUGS[id]; return !!p && p.plug !== "none stated" && !has(p.plug, port); };

const FIVE = [["iPhone 13 charger", "lightning", /charger/i], ["iPhone 15 cable", "usbc", /cable/i], ["S25 Ultra charger", "usbc", /charger/i], ["iPhone 17 power bank", "usbc", /power ?bank|charger/i], ["شاحن ايفون 13", "lightning", /charger/i]];
for (const [device, size] of Object.entries({phone: PHONE, laptop: {}})) test(`${device}: the five searches that said "nothing" show what we sell, under one clear line`, withStore(size, async ({page, go, search}) => {
  await go("/"); for (const [q, port] of FIVE) { const rows = await search(q), b = await box(page); assert.ok(rows.length >= 8, `${q}: ${rows.length} rows`); assert.deepEqual(b.heads, [LINE], q); assert.doesNotMatch(b.text, /We have nothing/, q);
    for (const r of rows) assert.doesNotMatch(r.note + r.name, /^Fits/, `${q}: ${r.name}`);
    const list = await all(page, q); assert.ok(list.length > 15, `${q}: ${list.length}`); assert.ok(list.every(x => x[1] === "general"), q); assert.deepEqual(list.filter(([id]) => wrong(id, port)).map(([id]) => PLUGS[id].name), [], q); }
}));
test("what was asked for comes first: a cable for a cable, a wall charger for a charger", withStore({}, async ({page, go, search}) => {
  await go("/"); const subs = async q => (await search(q)).slice(0, 5).map(r => r.note.split(" · ").pop()); for (const [q, sub] of [["iphone 13 cable", "Cables"], ["iphone 15 cable", "Cables"], ["iphone 17 charger", "Chargers"], ["s25 ultra power bank", "Power banks"], ["iphone 13 car holder", "Car holders"], ["iphone 13 car charger", "Car chargers"]]) assert.deepEqual(await subs(q), Array(5).fill(sub), q);
}));
test("the plug: Lightning up to the iPhone 14 and SE, USB-C from the 15 on", withStore({}, async ({page, go}) => {
  await go("/"); const LIGHT = "ph7389317496899", USBC = "ph7386235699267", BOTH = "ph15559175209027", MICRO = "ph7374363689027", BRICK = "ph7374054031427", IPSET = "ph15584855523395", CSET = "ph7712088621123";   // Apple's two cables, a 3-in-1, a Micro-USB cable, a charger without a cable, and two with one
  for (const [m, l] of [["iphone 11", 1], ["iphone 12 mini", 1], ["iphone 13 pro max", 1], ["iphone 14", 1], ["iphone 14 plus", 1], ["iphone se", 1], ["iphone xr", 1], ["iphone x", 1], ["iphone 15", 0], ["iphone 15 pro", 0], ["iphone 16e", 0], ["iphone 17", 0], ["iphone air", 0], ["iphone 18 pro", 0], ["s25 ultra", 0], ["galaxy s24", 0], ["z fold 8", 0], ["galaxy a56", 0], ["ipad 9th gen", 1], ["ipad air 11", 0]]) {
    const cables = (await all(page, m + " cable")).map(x => x[0]), chargers = (await all(page, m + " charger")).map(x => x[0]);
    assert.deepEqual([LIGHT, USBC, BOTH, MICRO].map(id => cables.includes(id)), [!!l, !l, true, false], m + " cable"); assert.deepEqual([BRICK, IPSET, CSET].map(id => chargers.includes(id)), [true, !!l, !l], m + " charger"); }
}));
test("every phone we list finds chargers, cables, power banks, holders and headphones, and never one with the wrong plug", withStore({}, async ({page, go}) => {
  await go("/"); const models = await page.evaluate(() => allModels().map(m => m.name.replace(/[()]/g, ""))); assert.ok(models.length > 40);
  for (const m of models) { const port = await page.evaluate(n => CXFit.port(CXFit.read(n).keys[0]), m); assert.match(port, /^(lightning|usbc)$/, m); assert.equal(port, /^iPhone (1[1-4]|SE|X)/.test(m) ? "lightning" : "usbc", m);
    for (const [w, min] of [["charger", 40], ["cable", 15], ["power bank", 40], ["car holder", 30], ["headphones", 20]]) { const l = await all(page, `${m} ${w}`); assert.ok(l.length >= min, `${m} ${w}: ${l.length}`); assert.ok(l.every(x => x[1] === "general"), `${m} ${w}`); assert.deepEqual(l.filter(([id]) => wrong(id, port)).map(([id]) => PLUGS[id].name), [], `${m} ${w}`); } }
}));
test("cases, protectors and bands stay strict, whatever else is typed", withStore({}, async ({page, go, search}) => {
  await go("/"); for (const q of ["iPhone 13 mini case", "كفر ايفون 13 ميني", "iPhone 13 mini charging case", "iphone 13 mini phone holder case", "s21 ultra screen protector", "iphone 13 mini cover stand"]) { assert.equal((await all(page, q)).filter(x => x[1] === "general").length, 0, q); assert.ok(!(await search(q), await box(page)).heads.includes(LINE), q); }
  await search("iPhone 13 mini case"); assert.match((await box(page)).text, /We have nothing for the iPhone 13 mini/);
  const pro = await search("iPhone 13 Pro case"); assert.ok(pro.length && pro.every(r => /^Fits: .*13 Pro/.test(r.note))); assert.ok(!(await box(page)).heads.includes(LINE));
  for (const q of ["iphone 13", "iphone 13 pink", "apple watch 45mm band"]) assert.equal((await all(page, q)).filter(x => x[1] === "general").length, 0, q);
}));
test("a product made for the model comes first, under its own heading", withStore({}, async ({page, go, search}) => {
  await go("/"); const rows = await search("iphone 17 pro max stand"), b = await box(page); assert.equal(b.heads.length, 2); assert.match(b.heads[0], /^\d+ products?$/); assert.equal(b.heads[1], LINE);
  const n = +/^\d+/.exec(b.heads[0])[0]; assert.ok(rows.slice(0, Math.min(8, n)).every(r => /^Fits: .*17 Pro Max/.test(r.note))); assert.ok(rows.slice(Math.min(8, n)).every(r => !/^Fits/.test(r.note)));
}));
test("other ways to write it: typing slips, French, Arabic, a brand, a car", withStore({}, async ({page, go}) => {
  await go("/"); const n = async q => (await all(page, q)).length; for (const q of ["iphnoe 13 chargr", "chargeur iphone 13", "iphone 13 fast charger", "كابل ايفون 15", "سماعات ايفون 13", "حامل سياره ايفون 13", "شاحن سيارة ايفون 13", "iphone 13 car charger", "iphone 13 charging cable", "apple iphone 13 charger", "iphone 13 car phone holder", "iphone 13 earbuds", "iphone 13 tripod", "s25 ultra microphone", "pixel 9 charger", "airpods pro 2 charger"]) assert.ok(await n(q) > 2, q);
  const anker = await page.evaluate(() => storeItems().filter(x => x.p && siteMatch(x, "iphone 13 anker charger")).map(x => x.name)); assert.ok(anker.length > 2 && anker.every(x => /anker/i.test(x)));
  const names = await page.evaluate(() => ["iphone 13 charger", "iphone 13 holder", "iphone 13 stand", "iphone 13 car holder", "iphone 13 cable"].flatMap(q => storeItems().filter(x => x.p && siteMatch(x, q)).map(x => x.name))); assert.deepEqual([...new Set(names)].filter(x => /whoop|fitbit|router|tissue|passport|handgrip|extension pole|ethernet cable|hdmi 2|for apple watch series|galaxy watch/i.test(x)), []);
}));
test("wired headphones: the plug counts too, and a round jack is no plug for an iPhone", withStore({}, async ({page, go}) => {
  await go("/"); const ids = async q => (await all(page, q)).map(x => x[0]), L = "ph7504043606083", C = "ph7386235994179", J = "ph7826790940739", BT = "ph7383579033667";
  const a = await ids("iphone 13 headset"), b = await ids("iphone 16 headset"); assert.deepEqual([L, C, J, BT].map(x => a.includes(x)), [true, false, false, true]); assert.deepEqual([L, C, J, BT].map(x => b.includes(x)), [false, true, false, true]);
}));
test("one cable sold with either plug opens on the right one, and its price and link are that one's", withStore({}, async ({page, go, search}) => {
  for (const [q, want] of [["iphone 13 lito ld11 cable", "Lightning"], ["iphone 17 lito ld11 cable", "Type-C"], ["s25 ultra lito ld11 cable", "Type-C"]]) { await go("/"); const row = (await search(q)).find(r => /LD11/.test(r.name)); assert.ok(row, q); await page.click(`#hsRes [data-i="${row.i}"]`); await page.waitForTimeout(200);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.pp-opt [data-ppo][aria-pressed="true"]')].map(b => b.dataset.v)), [want], q); assert.equal(await page.evaluate(() => document.querySelectorAll(".pp-fits").length), 0, "nothing says it fits"); }
}));
test("the accessories list and the whole shop show the same, under the same line, on phone too", withStore(PHONE, async ({page, go, nav, search}) => {
  await go("/"); for (const [shelf, q] of [["apple", "iphone 13 charger"], ["samsung", "s25 ultra power bank"], ["samsung", "s25 ultra charger"], ["others", "iphone 17 power bank"], ["apple", "iphone 13 car holder"]]) {
    await nav((shelf === "others" ? "/accessories-all" : `/${shelf}-accessories-all`) + "?q=" + encodeURIComponent(q)); const r = await page.evaluate(() => { const g = document.querySelector("#apList .ap-grid"); return {first: g && g.firstElementChild.textContent, lines: document.querySelectorAll(".gen-h").length, cards: document.querySelectorAll(".ap-card").length, fits: document.querySelectorAll(".ap-fits").length}; });
    assert.deepEqual([r.first, r.lines, r.fits], [LINE, 1, 0], shelf + " " + q); assert.ok(r.cards > 8, shelf + " " + q + " " + r.cards); }
  await nav("/apple-accessories-all?q=" + encodeURIComponent("iphone 17 pro max stand")); const mixed = await page.evaluate(() => { const k = [...document.querySelector("#apList .ap-grid").children], at = k.findIndex(e => e.classList.contains("gen-h")); return {at, before: k.slice(0, at).every(c => c.querySelector(".ap-fits")), after: k.slice(at + 1).some(c => c.querySelector(".ap-fits"))}; });
  assert.ok(mixed.at > 0); assert.deepEqual([mixed.before, mixed.after], [true, false]);
  await nav("/apple-accessories-all?q=" + encodeURIComponent("iphone 13 mini case")); assert.equal(await page.locator(".ap-card").count(), 0); assert.match(await page.evaluate(() => document.querySelector("#apList").innerText), /We have nothing for the iPhone 13 mini/);
  await nav("/apple-accessories-all?q=" + encodeURIComponent("iphone 17 lito ld11 cable")); assert.match(await page.evaluate(() => document.querySelector(".ap-hit").getAttribute("href")), /[?&]v=1\b/);
}));
test("\"See all\" opens the list with the same products under the same line", withStore({}, async ({page, go, search}) => {
  for (const [q, path] of [["iphone 13 charger", "/apple-accessories-all"], ["s25 ultra cable", "/samsung-accessories-all"]]) { await go("/"); const top = (await search(q)).map(r => r.name); await page.locator("#hsRes .hsall").click(); await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({at: location.pathname, q: new URLSearchParams(location.search).get("q"), line: [...document.querySelectorAll("#apList .gen-h")].map(e => e.textContent), names: [...document.querySelectorAll(".ap-card h3")].map(e => e.textContent)})); assert.deepEqual([r.at, r.q, r.line], [path, q, [LINE]]); assert.ok(r.names.length > 12 && r.names.length > top.length, q); }
}));
test("the whole-shop page, when it is switched on, uses the same line", withStore({}, async ({page, go, search}) => {
  await page.addInitScript(() => { window.CX_SHOP_PAGE = true; }); await go("/"); await search("iphone 13 charger"); const n = (await all(page, "iphone 13 charger")).length, btn = page.locator("#hsRes .hsall"); assert.match(await btn.innerText(), new RegExp(`See all ${n} results`)); await btn.click(); await page.waitForTimeout(300);
  const r = await page.evaluate(() => ({line: [...document.querySelectorAll("#grid .gen-h")].map(e => e.textContent), first: document.querySelector("#grid").firstElementChild.className, count: document.querySelector("#countLine").textContent})); assert.deepEqual(r.line, [LINE]); assert.match(r.first, /gen-h/); assert.match(r.count, new RegExp(`^${n} results`));
}));
test("the gift box search shows them too, and a case there still needs its model", withStore({}, async ({page, go, nav}) => {
  await go("/"); await nav("/gift-box"); const find = async q => { await page.fill("#gpQ", q); await page.waitForTimeout(300); return page.evaluate(() => ({items: document.querySelectorAll(".gp-item").length, lines: [...document.querySelectorAll("#gpGrid .gen-h")].map(e => e.textContent), text: document.querySelector("#gpGrid").innerText})); };
  for (const q of ["iphone 13 charger", "iphone 17 power bank"]) { const r = await find(q); assert.ok(r.items > 5, q); assert.deepEqual(r.lines, [LINE], q); assert.doesNotMatch(r.text, /Fits:/, q); }
  const m = await find("iphone 13 mini case"); assert.equal(m.items, 0); assert.deepEqual(m.lines, []);
  await find("iphone 17 lito ld11 cable"); await page.click(".gp-item .gp-add"); await page.waitForTimeout(100); assert.match(await page.evaluate(() => GB.sel.map(s => s.p.vars[s.vi].t).join()), /^Type-C$/);
}));
test("the plugs we read are the ones checked by eye, for every cable, charger, power bank, microphone and pair of headphones", withStore({}, async ({page, go}) => {
  await go("/"); const got = await page.evaluate(() => PHI.filter(p => !phHidden(p) && /^(Cables|Chargers|Car chargers|Wireless chargers|Watch chargers|Power banks|Microphones|Earbuds|Headphones)$/.test(p.sub)).map(p => { const l = CXFit.plugs(p).map(x => x ? x.join("+") || "unclear" : "none stated"); return [p.id, new Set(l).size > 1 ? Object.fromEntries(l.map((x, i) => [p.vars[i].t, x])) : l[0]]; }));
  assert.deepEqual(Object.fromEntries(got), Object.fromEntries(Object.entries(PLUGS).map(([id, x]) => [id, x.plug])));
}));
