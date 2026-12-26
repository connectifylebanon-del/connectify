/* 48: in dark mode black products stand out from the card; the product and the card stay as they were */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("48: a soft light behind black products, fading out before the edge of the photo", withStore({}, async ({page, go}) => {
  await go("/"); const r = await page.evaluate(async () => {
    const out = []; for (const k of [...PHD_LIT].filter((_, i) => i % 14 === 0)) { const im = new Image(); im.src = "/" + phdV("img/phd/" + k + ".webp"); await im.decode();
      const c = document.createElement("canvas"), w = c.width = im.naturalWidth, h = c.height = im.naturalHeight, g = c.getContext("2d"); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, w, h).data;
      let rim = 0, n = 0, lit = 0; for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const i = (y * w + x) * 4, v = d[i + 1], flat = Math.abs(d[i] - v) < 5 && Math.abs(d[i + 2] - v) < 5; if (!y || !x) { n++; if (Math.abs(v - 22) < 6) rim++; } if (flat && v > 36 && v < 66) lit++; }
      out.push([k, rim / n, lit / (w * h / 9), im.src]); } return out; });
  assert.ok(r.length > 25); for (const [k, rim, lit, src] of r) { assert.match(src, /\?v=3$/); assert.ok(rim > .6, k + " keeps the card's grey at its edge: " + rim.toFixed(2)); assert.ok(lit > .03, k + " has light behind it: " + lit.toFixed(3)); }
}));
test("48: light mode keeps its own photos, and other dark photos keep their address", withStore({}, async ({page, go}) => {
  await go("/"); const r = await page.evaluate(() => { cxSetTheme("light"); const l = phImg(5270, 600); cxSetTheme("dark"); return {l, d: phImg(5270, 600), other: phImg(1, 600), v2: phdV("img/phd/1241.webp")}; });
  assert.doesNotMatch(r.l, /phd/); assert.equal(r.d, "img/phd/5270.webp?v=3"); assert.equal(r.other, "img/phd/1.webp"); assert.equal(r.v2, "img/phd/1241.webp?v=2");
}));
