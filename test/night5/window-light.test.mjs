/* the window a phone link opens is dark in both themes. In light mode its text took the light page's dark color and could hardly be read.
   Every text in it is measured against what is behind it: 4.5 to 1 or better (WCAG), for every kind of product that opens there, in both themes, on phone and laptop. */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const SIZES = {phone: {width: 390, height: 844}, laptop: {width: 1280, height: 860}};
/* the window is a little see-through. Behind it, in light mode, a white page under the grey veil: the worst case for light text. In dark mode the page is black, with a photo here and there */
const measure = (page, sel) => page.evaluate(sel => {
  const box = document.querySelector(sel); box.querySelectorAll("details").forEach(d => { d.open = true; });
  const parse = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return null; const a = m[1].split(/[ ,\/]+/).map(Number); return [a[0], a[1], a[2], a[3] ?? 1]; }, over = (t, b) => [0, 1, 2].map(i => t[i] * t[3] + b[i] * (1 - t[3]));
  const lum = c => { const f = c.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; }, ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const behind = el => { let backs = [document.documentElement.dataset.theme === "light" ? [150, 150, 150] : [70, 70, 70]]; const chain = []; for (let e = el; e && e !== box; e = e.parentElement) chain.unshift(e);
    for (const e of [box.querySelector(".mbox"), ...chain.filter(e => !e.matches(".mbox"))]) { const s = getComputedStyle(e), flat = parse(s.backgroundColor), stops = (s.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse); if (flat && flat[3]) backs = backs.map(b => over(flat, b)); if (stops.length && !/url\(/.test(s.backgroundImage)) backs = stops.flatMap(t => backs.map(b => over(t, b))).slice(0, 24); }
    return backs; };
  const bad = []; let n = 0; const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); for (let t; t = walk.nextNode();) { const say = t.textContent.trim(), el = t.parentElement; if (!say || !el.getClientRects().length || getComputedStyle(el).visibility === "hidden" || el.closest("svg") || el.closest(":disabled")) continue; n++;
    let o = 1; for (let e = el; e && e !== box; e = e.parentElement) o *= +getComputedStyle(e).opacity; const c = parse(getComputedStyle(el).color); c[3] *= o; const r = Math.min(...behind(el).map(b => ratio(over(c, b), b))); if (r < 4.5) bad.push(`${say.slice(0, 40)}: ${r.toFixed(1)}`); }
  return {n, bad: [...new Set(bad)]};
}, sel);
const theme = async (page, t) => { await page.addStyleTag({content: "*,*::before,*::after{animation:none!important;transition:none!important}"}); await page.evaluate(t => document.documentElement.setAttribute("data-theme", t), t); };   // measured at rest, not halfway through an animation

for (const [size, view] of Object.entries(SIZES)) for (const t of ["light", "dark"]) test(`${size}, ${t} mode: a used, new, faulty and unavailable phone, a foldable and an accessory can all be read in the window`, withStore(view, async ({page, go, errors}) => {
  await go("/"); await theme(page, t);
  const kinds = await page.evaluate(() => { const out = []; const unit = (say, f) => { const u = DB.units.find(u => modelById(u.m) && f(u, modelById(u.m))); if (u) out.push([say, "phone", u.m, {color: u.c, st: u.st, cond: u.cond, sim: u.sim}]); return !!u; };
    DB.units.filter(u => u.cond !== "new").forEach(u => out.push(["used " + u.id, "phone", u.m, {color: u.c, st: u.st, cond: u.cond, sim: u.sim}]));
    const x = DB.units.find(u => u.cond === "used" && u.qty > 0 && !unitFault(u)); const f = Object.assign({}, x, {id: "faulty1", m: "16pro", c: modelById("16pro").colors[0][0], st: modelById("16pro").st[0], sim: modelById("16pro").sims[0], note: "Face ID not working", qty: 1, photos: []}); DB.units.push(f); out.push(["faulty", "phone", f.m, {color: f.c, st: f.st, cond: f.cond, sim: f.sim}]);
    unit("new", u => u.cond === "new"); allModels().filter(m => m.fold).slice(0, 2).forEach(m => out.push(["foldable " + m.name, "phone", m.id, null])); allModels().filter(m => m.avail || m.soon).slice(0, 2).forEach(m => out.push(["not out yet " + m.name, "phone", m.id, null])); allModels().filter(m => !DB.units.some(u => u.m === m.id)).slice(0, 2).forEach(m => out.push(["not in the shop " + m.name, "phone", m.id, null]));
    if (!DB.accs.length) DB.accs.push({id: "exw", cat: "wear", name: "Example watch", spec: "44mm, Black", cond: "used", note: "A few scratches", art: "watch", c: "#2D2E33", qty: 1, fits: [], photos: []}, {id: "exn", cat: "cover", name: "Example case", spec: "Clear", cond: "new", note: "", art: "case", c: "#2D2E33", qty: 0, fits: ["16pro"], photos: []});
    const seen = new Set(); DB.accs.forEach(a => { const k = a.cat + a.cond + accOK(a); if (!seen.has(k)) { seen.add(k); out.push(["accessory " + a.name, "acc", a.id]); } }); return out; });
  assert.ok(kinds.length > 15, String(kinds.length)); const all = [];
  for (const [say, kind, id, spec] of kinds) { assert.equal(await page.evaluate(([k, i, s]) => k === "acc" ? openAcc(i) : openPhone(i, s && s.color, s), [kind, id, spec]), true, say); const r = await measure(page, "#pvModal"); assert.ok(r.n > 5, `${say}: ${r.n}`); if (r.bad.length) all.push([say, ...r.bad]); await page.evaluate(() => closeModals()); }
  assert.deepEqual(all, []); assert.deepEqual(errors.filter(e => !/net::|Failed to load/.test(e)), []);
}));
for (const t of ["light", "dark"]) test(`${t} mode: a catalogue product in this window (when the whole-shop page is on), and the WhatsApp message, can be read too`, withStore({}, async ({page, go}) => {
  await page.addInitScript(() => { window.CX_SHOP_PAGE = true; }); await go("/"); await theme(page, t);
  const ids = await page.evaluate(() => { const seen = new Set(); return PHI.filter(p => !phHidden(p)).filter(p => { const k = p.dept + (p.vars.length > 1) + phOK(p) + (fitOf(p).spec ? "m" : ""); if (seen.has(k)) return false; seen.add(k); return true; }).map(p => p.id); }); assert.ok(ids.length > 15); const all = [];
  for (const id of ids) { const on = await page.evaluate(i => { openPH(i); return document.querySelector("#pvModal").classList.contains("on"); }, id); assert.ok(on, id); const r = await measure(page, "#pvModal"); if (r.bad.length) all.push([id, ...r.bad]); await page.evaluate(() => closeModals()); }
  await page.evaluate(() => showWA("Hello Connectify! An example message.", "Send on WhatsApp")); const w = await measure(page, "#waModal"); if (w.bad.length) all.push(["whatsapp", ...w.bad]); assert.deepEqual(all, []);
}));
test("the window looks the same in light and dark mode, and its main button is the shop's blue", withStore({}, async ({page, go}) => {
  await go("/"); const look = {}; for (const t of ["light", "dark"]) { await theme(page, t); await page.evaluate(() => { const u = DB.units.find(u => u.cond === "used" && u.qty > 0 && !unitFault(u)); openPhone(u.m, u.c, {color: u.c, st: u.st, cond: u.cond, sim: u.sim}); });
    look[t] = await page.evaluate(() => Object.fromEntries(["#pvTitle", ".opt h4", ".opt h4 span", ".chips2 button[aria-pressed=true]", ".chips2 button.na", ".pvprice b", ".verdict span", "#pvAdd", "#pvPhotos", ".pvinfo summary", ".specs b"].map(s => { const e = document.querySelector("#pvBody " + s), c = getComputedStyle(e); return [s, [c.color, c.backgroundColor, c.borderColor]]; }))); await page.evaluate(() => closeModals()); }
  assert.deepEqual(look.light, look.dark); assert.deepEqual(look.light["#pvAdd"].slice(0, 2), ["rgb(255, 255, 255)", "rgb(0, 113, 227)"]);
}));
