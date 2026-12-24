/* 18: the bag, the checkout and "Added to bag" show the colour that was chosen */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
test("18: the bag shows the chosen colour", withStore({}, async ({page, go, nav}) => {
  const asked = []; page.on("request", r => asked.push(r.url()));
  await go("/buy-iphone-18-pro-max?color=Black");
  const want = await page.evaluate(() => colourPic(modelById("18promax"), "Black").u);
  await page.click('.cxb-main[data-act="add"]'); await page.waitForTimeout(200);
  for (const [where, sel] of [["popup", ".ck-pop img"], ["/bag", ".ck-line img"], ["/checkout", "#ckSide .ck-mini img"]]) {
    if (where[0] === "/") { asked.length = 0; await nav(where); await page.waitForTimeout(200); }
    const i = await page.evaluate(q => { const e = document.querySelector(q); return e && {alt: e.alt, fb: e.dataset.fb, vis: getComputedStyle(e).visibility}; }, sel);
    assert.ok(i, where + " has a picture"); assert.equal(i.alt, "iPhone 18 Pro Max in Black", where);
    assert.ok(i.fb, where + " keeps our own photo in case Apple's can't load"); assert.equal(i.vis, "visible", where + " shows the stand-in photo");
  }
  assert.equal(await page.evaluate(() => { const d = document.createElement("template"); d.innerHTML = cxCartPic(cart[0]); return d.content.querySelector("img").getAttribute("src"); }), want);
}));
