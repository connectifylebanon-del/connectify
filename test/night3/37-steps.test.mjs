/* 37: from a visit to an order. Everything is served from this folder; orders and steps are caught before they leave */
import test from "node:test"; import assert from "node:assert/strict"; import {withLive} from "./steps-store.mjs";
const add = page => page.evaluate(() => { const p = PHI.find(p => p.h && !phHidden(p) && phOK(p) && p.vars.length === 1); addPH(p, 0); return p.name; });
const fill = async (page, name = "Rana Testname", phone = "71234567") => { await page.evaluate(([n, p]) => { document.getElementById("oName").value = n; document.getElementById("oPhone").value = p; setArea("Beirut"); document.getElementById("oAddr").value = "Secret Street 9"; }, [name, phone]); };
test("37: the four steps, each once, under one random code and nothing else", withLive({}, async ({page, go, nav, sent, steps, kinds}) => {
  await go("/"); assert.equal(kinds(), "visit");
  const name = await add(page); await add(page); await page.waitForTimeout(300); assert.equal(kinds(), "visit bag");
  await nav("/checkout"); assert.equal(kinds(), "visit bag checkout"); await nav("/bag"); await nav("/checkout"); assert.equal(kinds(), "visit bag checkout");
  await fill(page); await page.click("#checkout"); await page.waitForTimeout(900);
  assert.equal(sent.filter(x => x.table === "orders").length, 1, "one order, caught before it left"); assert.equal(kinds(), "visit bag checkout order");
  const rows = steps(); assert.equal(new Set(rows.map(r => r.visit)).size, 1); assert.match(rows[0].visit, /^[a-z0-9]{8,24}$/);
  for (const r of rows) { assert.deepEqual(Object.keys(r).sort(), ["key", "kind", "visit"]); assert.equal(r.key, "step"); }
  const all = JSON.stringify(rows); for (const x of ["Rana", "71234567", "Secret", name]) assert.ok(!all.includes(x));
  const order = sent.find(x => x.table === "orders"); assert.ok(!JSON.stringify(order).includes(rows[0].visit), "the order doesn't carry the code");
}));
test("37: an order that isn't saved doesn't count", withLive({orders: 400}, async ({page, go, nav, sent, kinds}) => {
  await go("/"); await add(page); await nav("/checkout"); await fill(page); await page.click("#checkout"); await page.waitForTimeout(1500);
  assert.ok(sent.some(x => x.table === "orders")); assert.equal(kinds(), "visit bag checkout");
}));
test("37: a refresh stays the same visit; 30 quiet minutes start a new one", withLive({}, async ({page, go, steps, kinds}) => {
  await go("/"); await go("/how-to-order"); assert.equal(kinds(), "visit"); await add(page); await go("/checkout"); assert.equal(kinds(), "visit bag checkout"); assert.equal(new Set(steps().map(r => r.visit)).size, 1);
  await page.evaluate(() => { const v = JSON.parse(sessionStorage.getItem("cx-visit")); v.at -= 31 * 60e3; sessionStorage.setItem("cx-visit", JSON.stringify(v)); }); await go("/");
  assert.equal(new Set(steps().map(r => r.visit)).size, 2);
}));
test("37: a step cut short by leaving the page is sent again, not lost", withLive({}, async ({page, go, seen, kinds, steps}) => {
  await go("/"); await page.waitForTimeout(300); assert.equal(kinds(), "visit");
  seen.events = "lost"; await add(page); await page.waitForTimeout(300); assert.equal(kinds(), "visit"); seen.events = 201;
  await go("/checkout"); await page.waitForTimeout(300); assert.equal(kinds(), "visit bag checkout"); assert.equal(new Set(steps().map(r => r.visit)).size, 1);
}));
test("37: searches and page views don't carry the visit's code", withLive({}, async ({page, go, sent}) => {
  await go("/"); await page.evaluate(() => { logView(allModels()[0]); }); await page.waitForTimeout(4600);
  const v = sent.filter(x => x.table === "events").flatMap(x => x.rows).filter(r => r.kind === "view"); assert.equal(v.length, 1); assert.ok(!("visit" in v[0]));
}));
test("37: if the database refuses the steps, page views still arrive", withLive({}, async ({page, go, sent, seen}) => {
  seen.events = 400; await go("/"); seen.events = 201; await page.evaluate(() => logView(allModels()[0])); await page.waitForTimeout(4600);
  assert.ok(sent.some(x => x.table === "events" && x.rows.length === 1 && x.rows[0].kind === "view"));
}));
for (const [what, opt] of [["a preview", {host: "connectify-git-x-connectify3.vercel.app"}], ["a robot", {ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"}], ["an automated browser", {robot: true}]])
  test("37: " + what + " records no steps", withLive(opt, async ({page, go, nav, kinds}) => { await go("/"); await add(page); await nav("/checkout"); await page.waitForTimeout(400); assert.equal(kinds(), ""); }));
test("37: signed-in staff record no steps", withLive({}, async ({page, go, nav, steps}) => {
  await go("/"); const n = steps().length; await page.evaluate(() => { LIVE.staff = true; }); await add(page); await nav("/checkout"); await page.waitForTimeout(400); assert.equal(steps().length, n);
}));
