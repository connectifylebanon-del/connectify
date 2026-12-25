/* 26: descriptions show their own headings, lists and facts; no stray "…", no cut-off sentences, and not one word lost */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("26: every description, whole and in order", withStore({}, async ({page, go}) => {
  await go("/"); await page.evaluate(() => cxText());
  const r = await page.evaluate(() => { const words = s => s.replace(/[•\s]+/g, "").trim(), bad = [], cut = [], d = document.createElement("div"); let ul = 0, dl = 0, h = 0;
    for (const p of PHI) { if (!p.desc) continue; d.innerHTML = descHTML(p.desc); if (words(d.textContent) !== words(p.desc)) bad.push(p.name); ul += d.querySelectorAll("ul").length > 0; dl += d.querySelectorAll("dl").length > 0; h += d.querySelectorAll("h3").length > 0;
      if (/…/.test(d.textContent) || p.desc.split("\n").some(l => l.trim().length > 25 && /\bwith$/.test(l.trim()))) cut.push(p.name);
      for (const e of d.querySelectorAll("ul,dl")) if (!e.children.length) bad.push("empty " + p.name); }
    return {bad, cut, ul, dl, h}; });
  assert.deepEqual(r.bad, []); assert.deepEqual(r.cut, []); assert.ok(r.ul > 1300 && r.dl > 1000 && r.h > 1300, JSON.stringify(r));
}));
test("26: on the page, in both themes and on a small phone, and safe with odd text", withStore({width: 360}, async ({page, go, nav, text}) => {
  await go("/"); const h = await page.evaluate(() => PHI.find(p => /EQ37/.test(p.name)).h);
  await nav("/p-" + h); await page.waitForTimeout(300); const s = await text(".pp-sec"); assert.match(s, /^About this product/); assert.doesNotMatch(s, /…|•/); assert.equal(await page.locator(".pp-sec h3", {hasText: "Specifications"}).count(), 1); assert.ok(await page.locator(".pp-sec li").count() >= 7);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true); assert.equal(await page.evaluate(() => [...document.querySelectorAll(".pp-sec h2,.pp-sec h3,.pp-sec p,.pp-sec li,.pp-sec dt,.pp-sec dd")].every(e => ["13px", "21px", "34px"].includes(getComputedStyle(e).fontSize))), true, "on the type scale");
  assert.equal(await page.evaluate(() => descHTML("<img src=x onerror=1> & more")), "<p>&lt;img src=x onerror=1&gt; &amp; more</p>"); assert.equal(await page.evaluate(() => descHTML("")), "");
}));
test("26: a product made for iPhone and Galaxy keeps its lists when only one brand's lines are shown", withStore({}, async ({page, go, nav}) => {
  await go("/"); await page.evaluate(() => cxText()); const l = await page.evaluate(() => PHI.filter(p => isMix(p) && /\n•\n/.test(p.desc) && !phHidden(p)).slice(0, 12).flatMap(p => [...mixFams(p)].filter(f => f !== "other").slice(0, 2).map(f => "/p-" + p.h + "?for=" + f))); assert.ok(l.length >= 6);
  for (const u of l) { await nav(u); const r = await page.evaluate(() => { const d = document.querySelector(".pp-sec .pd"); return {li: d.querySelectorAll("li").length, bullets: /•/.test(d.textContent), empty: [...d.querySelectorAll("li,p,dd,dt")].some(e => !e.textContent.trim())}; }); assert.ok(r.li > 0, u); assert.equal(r.bullets, false, u); assert.equal(r.empty, false, u); }
}));
