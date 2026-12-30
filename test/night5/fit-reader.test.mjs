/* js/fit.js reads which phone, tablet or watch a text is about. "13", "13 mini", "13 Pro" and "13 Pro Max" are four models */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import {createHash} from "node:crypto"; import {ROOT} from "../env.mjs";
const src = fs.readFileSync(path.join(ROOT, "js/fit.js"), "utf8"), box = {}; box.globalThis = box; vm.createContext(box); vm.runInContext(src, box); const F = box.CXFit;
const list = t => F.list(F.read(t).keys), ask = (q, all) => { const r = F.query(q, null, all && new Set(all)); return r.label + (r.rest ? " | " + r.rest : ""); };
test("each model is read as itself", () => {
  for (const [t, want] of Object.entries({"iPhone 13": "iPhone 13", "iPhone 13 mini": "iPhone 13 mini", "iPhone 13 Pro": "iPhone 13 Pro", "iPhone 13 Pro Max": "iPhone 13 Pro Max", "iPhone 13promax": "iPhone 13 Pro Max", "iPhone 16e": "iPhone 16e",
    "iPhone 17 Air": "iPhone Air", "iPhone SE (3rd gen)": "iPhone SE (3rd gen)", "Galaxy S26": "Galaxy S26", "Galaxy S26+": "Galaxy S26+", "Samsung S25ultra": "Galaxy S25 Ultra", "Galaxy Z Fold8 Ultra": "Galaxy Z Fold8 Ultra", "Z Fold 8": "Galaxy Z Fold8"})) assert.equal(list(t), want, t);
});
test("shared options give every model they are for, and no other", () => {
  for (const [t, want] of Object.entries({"iPhone 12 / 12 Pro": "iPhone 12, 12 Pro", "iPhone 12/12Pro": "iPhone 12, 12 Pro", "iPhone 12 / Pro": "iPhone 12, 12 Pro", "iPhone 17/18 Pro Max": "iPhone 17 Pro Max, 18 Pro Max", "iPhone 17/18 Pro": "iPhone 17 Pro, 18 Pro", "iPhone 7/8 Plus": "iPhone 7 Plus, 8 Plus",
    "iPhone 13 / 14 / 13 Pro / 16e": "iPhone 13, 14, 13 Pro, 16e", "iPhone 13 Pro Max / 14 Plus": "iPhone 13 Pro Max, 14 Plus", "iPhone 16 / 16 Plus": "iPhone 16, 16 Plus", "iPhone 18 Pro / Pro Max": "iPhone 18 Pro, 18 Pro Max", "Case for iPhone 17/18 Pro & Pro Max": "iPhone 17 Pro, 18 Pro, 17 Pro Max, 18 Pro Max"})) assert.equal(list(t), want, t);
});
test("a size, a power or a count is not a model", () => { for (const t of ["20W charger 13 pcs", "Power bank 10000mAh", "1.73\" watch 46mm", "3-in-1 cable 15W", "JBL Flip 7 speaker", "Rated 14 of 15"]) assert.equal(list(t), "", t); });
test("a name that could mean two things is left open instead of guessed", () => { assert.ok(F.read("Samsung Galaxy S25 & S26 Ultra Case").unsure); assert.ok(F.read("Case for iPhone 17 Series").series); assert.ok(F.read("Case for iPhone 13-17").unsure); });
test("what customers type, with short forms and slips", () => {
  for (const [q, want] of Object.entries({"iPhone 13 mini case": "iPhone 13 mini | case", "13mini case": "iPhone 13 mini | case", "iphone 13 minni case": "iPhone 13 mini | case", "13 por max": "iPhone 13 Pro Max", "13pm case": "iPhone 13 Pro Max | case", "case 13": "iPhone 13 | case", "iphone 13 max": "iPhone 13 Pro Max", "17/18 pro max": "iPhone 17 Pro Max, 18 Pro Max",
    "xs max case": "iPhone XS Max | case", "s26 ultra glass": "Galaxy S26 Ultra | glass", "s26+": "Galaxy S26+", "fold7 case": "Galaxy Z Fold7 | case", "a57 case": "Galaxy A57 | case", "ipad air 11 case": "iPad Air 11 | case", "ipad 10th gen case": "iPad 10.9 (10th gen) | case", "tab a9+ case": "Galaxy Tab A9+ | case",
    "apple watch 45mm band": "Apple Watch 45mm | band", "apple watch series 10 42mm band": "Apple Watch 42mm (Series 10/11) | band", "apple watch ultra band": "Apple Watch 49mm | band", "airpods pro 2 case": "AirPods Pro 2 | case", "20w charger": " | 20w charger".trim(), "ps5": "| ps5", "iphone case": "| iphone case"})) assert.equal(ask(q).trim(), want, q);
});
test("a typed colour that looks like a model word stays a colour", () => assert.equal(F.query("iphone 13 mint case", w => w === "mint").label, "iPhone 13"));
test("\"iPhone 18\" when only the 18 Pro and Pro Max exist: any of the two, the customer picks", () => { const r = F.query("iphone 18 case", null, new Set(["iphone:18pro", "iphone:18promax", "iphone:17"])); assert.equal(r.exact, false); assert.ok(r.has("iphone:18pro") && r.has("iphone:18promax") && !r.has("iphone:17")); });
/* the list below was read product by product: every option of every case, protector, band and tablet cover, and the models it is for */
const MADE = JSON.parse(fs.readFileSync(path.join(ROOT, "test/fixtures/made-for.json"), "utf8"));
test("every product made for one model is read exactly as checked by hand", () => {
  const c = {window: {}}; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(ROOT, "js/catalog.js"), "utf8") + ";globalThis.P=PH", c); let n = 0;
  for (const a of c.P.items) { const p = {id: "ph" + a[0], name: a[2], sub: a[5], opts: a[9], vars: a[10].map(v => ({t: v[0]}))}, f = F.product(p), want = MADE[p.id]; if (!want) { assert.ok(!f.spec || /Replica/.test(p.name), p.id + " " + p.name + " is made for one model and isn't in the checked list"); continue; }
    n++; const got = {}; f.parts.forEach((x, i) => { got[f.k >= 0 ? x[f.k] : ""] = F.list(f.v[i]); }); assert.deepEqual(got, want.models, p.id + " " + p.name); }
  assert.equal(n, Object.keys(MADE).length);
});
test("the page asks for this exact version of the reader", () => { const v = /src="js\/fit\.js\?v=([0-9a-f]+)"/.exec(fs.readFileSync(path.join(ROOT, "index.html"), "utf8")); assert.ok(v, "index.html loads js/fit.js"); assert.equal(v[1], createHash("sha1").update(src).digest("hex").slice(0, 10), "js/fit.js changed: write its new ?v= in index.html"); });
