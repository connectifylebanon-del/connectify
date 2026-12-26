/* A2: with no approved review nothing on the site hints at a rating, and customers are asked to write the first one */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const PAGES = ["/", "/shop-iphone", "/used-iphone", "/accessories-all", "/gift-box", "/trade-in", "/how-to-order", "/bag"];
test("A2: no stars, rating or count anywhere", withStore({db: {reviews: []}}, async ({page, go, nav}) => {
  await go("/how-to-order"); await page.waitForTimeout(900);
  const box = await page.locator("#reviews").innerText(); assert.match(box, /Write the first review/); assert.match(box, /Write a review/); assert.doesNotMatch(box, /[★☆⭐\d]/); assert.equal(await page.locator("#reviews .stars").count(), 0);
  for (const u of PAGES) { await nav(u); const t = await page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll("[aria-label]")].filter(e => e.getClientRects().length).map(e => e.getAttribute("aria-label"))].join("\n")); assert.doesNotMatch(t, /[★☆⭐]|\d(\.\d)? out of 5|\b\d+ reviews?\b|\b5\.0 *(★|out|from|\/)/, u); }
  await nav("/how-to-order"); await page.click("#revOpen"); assert.ok(await page.locator("#revStars label").first().isVisible(), "the form still lets a customer pick stars");
}));
test("A2: nothing about ratings or reviews in what Google and link previews read", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8"); assert.doesNotMatch(html, /aggregateRating|ratingValue|reviewCount|itemprop="(rating|review)/i);
  for (const m of html.matchAll(/<meta[^>]*content="([^"]*)"/g)) assert.doesNotMatch(m[1], /review|rating|★/i);
  assert.doesNotMatch(html.match(/const SECTIONS=\{[\s\S]*?\};/)[0], /review|rating/i);
  for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, "api/_cards.json"), "utf8")))) if (!k.startsWith("/p-")) assert.doesNotMatch(v.join(" "), /review|rating/i, k);
});
