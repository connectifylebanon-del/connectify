/* 13: review text and stars can be read in both themes (4.5 to 1 for text, 3 to 1 for stars) */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
for (const theme of ["light", "dark"]) test("13: reviews are readable in " + theme, withStore({}, async ({page, go}) => {
  await go("/how-to-order?theme=" + theme);
  const r = await page.evaluate(() => {
    document.getElementById("revList").innerHTML = '<article class="rev"><div class="rh"><b>A</b><span class="stars">★★★★★</span></div><p>Great shop</p><small>9 Oct</small></article>';
    const nums = c => c.match(/[\d.]+/g).map(Number), over = (a, b) => { const k = a[3] ?? 1; return [0, 1, 2].map(i => a[i] * k + b[i] * (1 - k)); };
    const back = e => { const list = []; for (let n = e; n; n = n.parentElement) { const c = nums(getComputedStyle(n).backgroundColor); if ((c[3] ?? 1) > 0) list.push(c); if ((c[3] ?? 1) === 1) break; } return list.reverse().reduce((b, c) => over(c, b), [255, 255, 255]); };
    const lum = c => { const a = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * a[0] + .7152 * a[1] + .0722 * a[2]; };
    const ratio = e => { const b = back(e), f = over(nums(getComputedStyle(e).color), b), x = lum(f), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    const rev = document.querySelector(".rev"), stars = rev.querySelector(".stars");
    return {text: ratio(rev.querySelector("p")), stars: ratio(stars), size: getComputedStyle(rev.querySelector("p")).fontSize};
  });
  assert.ok(r.text >= 4.5, theme + " text " + r.text.toFixed(2)); assert.ok(r.stars >= 3, theme + " stars " + r.stars.toFixed(2));
  assert.ok(["13px", "21px"].includes(r.size), "on the type scale");
}));
