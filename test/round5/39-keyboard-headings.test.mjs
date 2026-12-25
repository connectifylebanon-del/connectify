/* 39: the keyboard never lands on something hidden, every page has one main heading, Back says Back, and small buttons are easy to tap */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const add = page => page.evaluate(() => { const p = PHI.find(p => !phHidden(p) && p.vars.some((v, i) => phV(p, i).p && phV(p, i).ok)); addPH(p, p.vars.findIndex((v, i) => phV(p, i).p && phV(p, i).ok)); });
const PAGES = ["/", "/trade-in", "/how-to-order", "/bag", "/checkout", "/buy-iphone-17", "/shop-iphone", "/used-iphone", "/used-samsung", "/apple-accessories", "/accessories-all", "/gift-box"];
for (const width of [1280, 390]) test("39: nothing hidden can be reached with Tab, one heading a page, at " + width, withStore({width}, async ({page, go, nav}) => {
  await go("/"); await add(page);
  for (const u of PAGES) { await nav(u); await page.waitForTimeout(400);
    const r = await page.evaluate(() => { const bad = [], none = [];
      for (const e of document.querySelectorAll("a[href],button,input,select,textarea,[tabindex]")) { if (e.tabIndex < 0 || e.disabled || !e.getClientRects().length || getComputedStyle(e).visibility === "hidden") continue;
        for (let x = e; x; x = x.parentElement) if (+getComputedStyle(x).opacity < .05 && !e.closest(".us-pill,.gp-varw")) { bad.push(e.id || e.outerHTML.slice(0, 80)); break; }   // a pill's list is laid over the words it shows
        if (!(e.getAttribute("aria-label") || e.innerText || e.title || [...e.querySelectorAll("img[alt]")].map(i => i.alt).join("") || (e.labels && [...e.labels].map(l => l.textContent).join("")) || e.getAttribute("aria-labelledby") || "").trim()) none.push(e.outerHTML.slice(0, 80)); }
      return {bad, none, h: [...document.querySelectorAll("h1")].filter(e => e.getClientRects().length).length}; });
    assert.deepEqual(r, {bad: [], none: [], h: 1}, u); }
}));
test("39: windows still open, take the keyboard, and give the page back when closed", withStore({}, async ({page, go, nav}) => {
  await go("/shop-iphone"); await page.evaluate(() => openPhone(allModels()[0].id)); await page.waitForFunction(() => document.activeElement?.closest(".modal.on"), null, {timeout: 5000});
  const on = await page.evaluate(() => { const m = document.querySelector(".modal.on"); return m && {v: getComputedStyle(m).visibility, inside: m.contains(document.activeElement), id: m.id}; }); assert.equal(on?.v, "visible"); assert.equal(on.inside, true, on.id);
  await page.keyboard.press("Escape"); await page.waitForTimeout(500); assert.equal(await page.evaluate(() => [...document.querySelectorAll(".modal,.drawer")].every(m => getComputedStyle(m).visibility === "hidden")), true);
}));
test("39: Back is called Back and goes back; the headings look as they did", withStore({}, async ({page, go, nav}) => {
  await go("/shop-iphone"); await nav("/trade-in"); assert.equal(await page.evaluate(() => [...document.querySelectorAll("[data-back]")].every(a => !a.hasAttribute("aria-label") && a.textContent === "Back")), true);
  assert.deepEqual(await page.evaluate(() => { const c = getComputedStyle(document.querySelector("#trade h1")); return [c.fontSize, c.fontWeight]; }), ["34px", "700"]);
  await page.click("#cxBackTop [data-back]"); await page.waitForTimeout(400); assert.equal(new URL(page.url()).pathname, "/shop-iphone");
}));
test("39: on a phone, sorting is on the screen and Remove, Edit bag and ✕ have a thumb-sized area", withStore({width: 360}, async ({page, go, nav}) => {
  await go("/accessories-all"); const b = await page.locator("#apSort").boundingBox(); assert.ok(b.x >= 0 && b.x + b.width <= 360, JSON.stringify(b));
  await add(page); const area = s => page.evaluate(s => { const e = document.querySelector(s), r = e.getBoundingClientRect(), a = getComputedStyle(e, "::after"); return Math.round(Math.min(parseFloat(a.height), parseFloat(a.width))); }, s);
  await page.waitForTimeout(400); assert.ok(await area(".ck-pop-x") >= 44); await nav("/bag"); assert.ok(await area(".ck-rm") >= 44); await nav("/checkout"); assert.ok(await area(".ck-edit") >= 44);
}));
test("39: the home page has its main heading even where the browser can't draw the 3D box", withStore({}, async ({page, go}) => {
  await page.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  await go("/"); await page.waitForTimeout(1500); assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("h1")].filter(e => e.getClientRects().length).map(e => e.innerText)), ["Christmas Gift Box"]);
}));
