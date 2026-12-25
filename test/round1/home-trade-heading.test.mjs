/* The home page says what the trade-in page says: the old phone pays for part of the new one. It fits on a phone */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("home trade-in heading matches the trade-in page and fits small screens", withStore({}, async ({page, go}) => {
  await go("/");
  const t = await page.evaluate(() => [document.getElementById("lpTrade").textContent.trim(), document.querySelector("#trade h1").textContent.trim()]);
  assert.equal(t[0], "Your old phone pays for part of the new one"); assert.equal(t[0], t[1]);
  for (const w of [320, 360, 390, 430, 768, 1280]) {
    await page.setViewportSize({width: w, height: 844});
    const r = await page.evaluate(() => { const h = document.getElementById("lpTrade"), c = h.closest(".lp-card").getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(h); const b = g.getBoundingClientRect(), p = h.nextElementSibling.getBoundingClientRect();
      return {inside: b.left >= c.left && b.right <= c.right, clip: h.scrollWidth > h.clientWidth + 1, lines: Math.round(b.height / parseFloat(getComputedStyle(h).lineHeight)), gap: p.top - h.getBoundingClientRect().bottom}; });
    assert.ok(r.inside && !r.clip, `${w}px: ${JSON.stringify(r)}`); assert.ok(r.lines <= 3, `${w}px: ${r.lines} lines`); assert.ok(r.gap >= 8, `${w}px gap`);
  }
}));
