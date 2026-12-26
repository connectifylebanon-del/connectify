/* Stock import: a row with no condition is "Ask us about condition", never brand new.
   Runs on a local copy of the site: the database is blocked and any attempt to write to it is recorded. */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
const HEAD = "Type,Model,Color,Storage,Condition,SIM,Battery,Quantity,Note\n";
const pick = (page, csv, name = "stock.csv") => page.setInputFiles("#impFile", {name, mimeType: "text/csv", buffer: Buffer.from(csv)});
const load = async (page, csv, mode) => { await pick(page, csv); await page.waitForFunction(() => IMP); const I = await page.evaluate(() => JSON.parse(JSON.stringify(IMP))); if (mode) await page.evaluate(m => applyImport(m), mode); return I; };
const ROWS = HEAD + ["Phone,iPhone 16 Pro,Black Titanium,256GB,,,,1,", "Phone,iPhone 16 Pro,Black Titanium,256GB,   ,,,2,", "Phone,iPhone 15,Black,128GB,New,,,1,", "Phone,iPhone 15,Black,128GB,Used,,88,1,", "Phone,iPhone 15,Black,128GB,Open box,,,1,",
  "Cover,Test case A,Red,,,,,3,", "Cover,Test case B,Red,,New,,,3,"].join("\n");

test("import: a blank condition is never read as brand new", withStore({}, async ({page, go, writes}) => {
  await go("/");
  const I = await load(page, ROWS); assert.deepEqual(I.probs, []);
  assert.deepEqual(I.phones.map(p => p.cond), ["ask", "ask", "new", "used", "open"]); assert.deepEqual(I.accs.map(a => a.cond), ["ask", "new"]);
  assert.deepEqual(I.phones.slice(0, 2).map(p => p.bat), [0, 0], "no battery figure is made up");
  assert.match(await page.locator("#impPanel").textContent(), /3 rows have no clear condition/);
  const none = await load(page, "Model,Color,Storage\niPhone 16 Pro,Black Titanium,256GB\n"); assert.deepEqual(none.phones.map(p => p.cond), ["ask"], "no Condition column at all");
  const words = await page.evaluate(() => ["", " ", "\u00a0", null, undefined, "New", "sealed", "Brand new", "Used", "like new", "Open box", "Ask us about condition", "???"].map(impCond));
  assert.deepEqual(words, ["ask", "ask", "ask", "ask", "ask", "new", "new", "new", "used", "used", "open", "ask", null]);
  assert.deepEqual(writes, []);
}));
test("import: customers read Ask us about condition, with no price, no bag and no brand new or used claim", withStore({}, async ({page, go, nav, text, search}) => {
  await go("/"); await load(page, ROWS, "replace");
  const at = await page.evaluate(() => { const u = DB.units.filter(u => u.m === "16pro"); u.forEach(x => x.p = 777); renderGrid(); return u.map(x => [x.cond, x.qty]); });
  assert.deepEqual(at, [["ask", 3]]);
  await nav("/buy-iphone-16-pro?color=Black%20Titanium&st=256"); const t = await text();
  assert.match(t, /Ask us about condition/); assert.doesNotMatch(t, /sealed|Brand new|777/i); assert.equal(await page.locator('.cxpage:not([hidden]) [data-act="bag"]').count(), 0);
  await nav("/used-iphone"); assert.doesNotMatch(await text(".us-grid"), /iPhone 16 Pro/); assert.match(await text(".us-grid"), /iPhone 15/);
  await nav("/gift-box"); await page.click('[data-act="gp-eco"][data-v="used"]'); await page.waitForTimeout(100); assert.equal(await page.locator(".gp-used", {hasText: "iPhone 16 Pro"}).count(), 0);
  const rows = (await search("iphone 16 pro")).filter(r => r.name === "iPhone 16 Pro"); assert.ok(rows.length); for (const r of rows) { assert.match(r.note, /Ask us about condition/); assert.equal(r.price, ""); }
  await page.evaluate(() => openPhone("16pro", "Black Titanium", null)); await page.waitForTimeout(150);
  const v = (await page.locator("#pvBody").innerText()).replace(/\s+/g, " "); assert.match(v, /Ask us about condition/); assert.doesNotMatch(v, /undefined|777|Sealed box|Add to bag/); assert.equal(await page.locator("#pvAdd").count(), 0);
  const msg = new URL(await page.locator("#pvAsk").getAttribute("href")).searchParams.get("text"); assert.match(msg, /iPhone 16 Pro/); assert.doesNotMatch(msg, /Brand new|Used|Ask us/);
}));
test("import: a blank row never joins brand new stock, and staff see and can set the condition", withStore({}, async ({page, go}) => {
  await go("/"); await load(page, ROWS, "replace");
  await load(page, HEAD + "Phone,iPhone 15,Black,128GB,,,,5,\nCover,Test case B,Red,,,,,4,", "add");
  const r = await page.evaluate(() => ({u: DB.units.filter(u => u.m === "15").map(u => u.cond + ":" + u.qty).sort(), a: DB.accs.filter(a => a.name === "Test case B").map(a => a.cond + ":" + a.qty).sort(), label: unitLabel(DB.units.find(u => u.cond === "ask")),
    block: colorBlock(modelById("16pro"), "Black Titanium", "#000")}));
  assert.deepEqual(r.u, ["ask:5", "new:1", "open:1", "used:1"]); assert.deepEqual(r.a, ["ask:4", "new:3"]); assert.match(r.label, /Ask us about condition/);
  assert.match(r.block, /<option value="ask" selected>Ask us about condition/); assert.match(r.block, /<option value="used" >Used/);
  const csv = await page.evaluate(() => { let out = ""; const d = download; download = (n, t) => { out = t; }; $("expBtn").click(); download = d; return out; });
  await load(page, csv, "replace"); assert.deepEqual(await page.evaluate(() => DB.units.filter(u => u.m === "15").map(u => u.cond + ":" + u.qty).sort()), r.u, "exporting and importing again keeps it");
}));
