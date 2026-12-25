/* A: approved reviews show on a slow first visit, when the page arrives before the database code */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const ROWS = [1, 2].map(i => ({id: i, created_at: "2026-10-09T10:00:00Z", name: "Customer " + i, rating: 5, body: "Great", verified: false}));
const sum = page => page.evaluate(() => document.getElementById("revSum").innerText.replace(/\s+/g, " ").trim());
for (const slow of [0, 3500]) test(`A: reviews show when the database code comes ${slow} ms late`, withStore({slow, db: {reviews: ROWS}}, async ({page, go}) => {
  await go("/how-to-order"); await page.waitForTimeout(1200);
  assert.equal(await page.locator("#revList .rev").count(), 2); assert.match(await sum(page), /5\.0 .*2 reviews/);
}));
let calls = 0;
test("A: a failed read is tried again and never says there are no reviews", withStore({db: {reviews: () => ++calls < 2 ? null : ROWS}}, async ({page, go}) => {
  await go("/how-to-order"); await page.waitForTimeout(900); assert.doesNotMatch(await sum(page), /Write the first review/);
  await page.waitForFunction(() => document.querySelectorAll("#revList .rev").length === 2, null, {timeout: 9000});
}));
test("A: with no approved review it still invites the first one", withStore({db: {reviews: []}}, async ({page, go}) => { await go("/how-to-order"); await page.waitForTimeout(900); assert.match(await sum(page), /Write the first review/); }));
