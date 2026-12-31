/* used phones say, word for word, that a warranty is included and to ask on WhatsApp. Never how long or what it covers; never on a phone with a stated fault, a new or an open box phone */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs";
const LINE = "Warranty included. Ask us on WhatsApp for the details.", count = (t, s) => t.split(s).length - 1;
const LENGTH = /warranty[^.]{0,40}\b(\d+|one|two|three|six|twelve)[- ]?(day|week|month|year)|\b(\d+|one|two|three|six|twelve)[- ]?(day|week|month|year)s?[^.]{0,25}warranty|warranty (covers|for)|covered/i;
/* two more phones in stock, so every case is there: one open box and one whose condition nobody wrote */
const more = page => page.evaluate(() => { const u = DB.units.find(u => u.cond === "used" && u.qty > 0 && !unitFault(u)); DB.units.push(Object.assign({}, u, {id: "t-open", cond: "open", note: ""}), Object.assign({}, u, {id: "t-ask", cond: "ask", note: ""})); });
for (const [device, size] of Object.entries({phone: {width: 390, height: 844}, laptop: {}})) for (const theme of ["dark", "light"]) test(`${device}, ${theme}: each used phone in the list says it once, and one with a fault or an open box doesn't`, withStore(size, async ({page, go, nav}) => {
  await go("/"); await page.evaluate(t => { if ((document.documentElement.dataset.theme || "dark") !== t) document.querySelector("#themeBtn").click(); }, theme); await more(page); let used = 0, fault = 0, open = 0;
  for (const u of ["/used-iphone", "/used-samsung"]) { await nav(u); for (const c of await page.evaluate(line => [...document.querySelectorAll(".us-card")].map(c => { const u = DB.units.find(u => u.id == c.querySelector("[data-u]").dataset.u), p = [...c.querySelectorAll("p")].find(p => p.textContent === line), r = p && p.getBoundingClientRect(), k = c.getBoundingClientRect(); return {id: u.id, cond: u.cond, fault: unitFault(u), text: c.innerText, fits: !p || r.left >= k.left && r.right <= k.right && r.height > 0 && p.scrollWidth <= p.clientWidth + 1}; }), LINE)) {
    const want = c.fault || c.cond === "open" ? 0 : 1; c.fault ? fault++ : want ? used++ : open++; assert.equal(count(c.text, LINE), want, c.id); assert.equal(c.fits, true, c.id); assert.doesNotMatch(c.text, LENGTH, c.id); } }
  assert.ok(used > 5 && fault === 1 && open === 1, JSON.stringify({used, fault, open}));
}));
test("the phone's own window says it for the used phone it shows, and for no other choice", withStore({width: 390, height: 844}, async ({page, go}) => {
  await go("/"); await more(page); const r = await page.evaluate(line => DB.units.filter(u => u.qty > 0).map(u => { openPhone(u.m); Object.assign(pvs, {color: u.c, st: u.st, cond: u.cond, sim: u.sim}); renderPV(); const t = document.querySelector("#pvBody").innerText; return {id: u.id, cond: u.cond, fault: !!unitFault(u), n: t.split(line).length - 1, t}; }), LINE);
  for (const x of r) { assert.equal(x.n, x.cond === "used" && !x.fault ? 1 : 0, x.id + " " + x.cond); if (x.cond === "used") assert.doesNotMatch(x.t, LENGTH, x.id); } for (const c of ["used", "new", "open", "ask"]) assert.ok(r.some(x => x.cond === c), c); assert.ok(r.some(x => x.fault));
  const none = await page.evaluate(line => { const m = allModels().find(m => !DB.units.some(u => u.m === m.id)); openPhone(m.id); pvs.cond = "used"; renderPV(); return document.querySelector("#pvBody").innerText.includes(line); }, LINE); assert.equal(none, false, "a used phone we don't have promises nothing");
}));
test("the gift box says it on used phones, not on the one with a fault or an open box", withStore({width: 390, height: 844}, async ({page, go, nav}) => {
  await go("/"); await more(page); await nav("/gift-box"); await page.click('[data-act="gp-eco"][data-v="used"]'); await page.waitForTimeout(150); while (await page.locator('.cxpage [data-act="gp-more"]:visible').count()) await page.click('.cxpage [data-act="gp-more"]');
  const r = await page.evaluate(line => [...document.querySelectorAll(".gp-used")].map(c => ({cond: c.querySelector(".gp-brand").textContent, fault: !!c.querySelector(".us-fault"), name: c.querySelector("h3").textContent, n: c.textContent.split(line).length - 1, over: [...c.querySelectorAll("p")].some(p => p.scrollWidth > p.clientWidth + 1)})), LINE);
  for (const x of r) assert.deepEqual([x.n, x.over], [x.cond === "Used" && !x.fault ? 1 : 0, false], x.name + " " + x.cond); assert.ok(r.filter(x => x.n).length > 5 && r.some(x => x.fault) && r.some(x => x.cond === "Open box"), JSON.stringify(r.map(x => [x.name, x.cond, x.fault])));
}));
test("the site has one warranty sentence, and the rules say when to use it", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"), rules = fs.readFileSync(path.join(ROOT, "CLAUDE.md"), "utf8"); assert.equal(count(html, LINE), 1, "written once, used everywhere");
  assert.ok(rules.includes(`"${LINE}"`)); assert.match(rules, /never[^\n]*how long[^\n]*what it covers/i); assert.match(rules, /stated fault/i); assert.doesNotMatch(rules, /^- No warranty promises, and/m);
});
