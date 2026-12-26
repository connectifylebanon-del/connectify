/* D: at the very end of a page the floating Back button doesn't cover the last line */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
for (const width of [390, 1366]) test("D: Back leaves the last line of the page readable, screen of " + width, withStore({width}, async ({page, go, nav}) => {
  await go("/"); for (const u of ["/how-to-order", "/trade-in", "/used-iphone", "/gift-box", "/accessories-all"]) { await nav(u); await page.waitForTimeout(300);
    const r = await page.evaluate(async () => { for (let i = 0; i < 4; i++) { scrollTo({top: document.documentElement.scrollHeight, behavior: "instant"}); await new Promise(r => setTimeout(r, 350)); }
      const b = document.getElementById("cxBackFl").getBoundingClientRect(), c = document.querySelector("footer .concept span").getBoundingClientRect(), on = getComputedStyle(document.getElementById("cxBackFl")).visibility === "visible";
      return {on, over: on && b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top, b: [b.left, b.top, b.bottom], c: [c.left, c.top, c.bottom], h: innerHeight}; });
    assert.equal(r.over, false, u + " " + JSON.stringify(r)); }
}));
