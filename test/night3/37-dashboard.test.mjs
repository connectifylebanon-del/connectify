/* 37: staff see how many visits reached each step; if the steps can't be read, the other statistics stay */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const V = (kind, ...codes) => codes.map(c => ({kind, visit: "abcdefgh" + c})), STEPS = [...V("visit", "1", "2", "3", "4", "4"), ...V("bag", "1", "2"), ...V("checkout", "1"), ...V("order", "1")];
const first = (url, rows) => /[?&]offset=0\b/.test(url) || !/[?&]offset=/.test(url) ? rows : [];
const open = async page => { await page.evaluate(async () => { LIVE.staff = true; setAdmin(true); showAdmin(); await LIVE.sb.auth.getSession(); }); };
for (const broken of [false, true]) test("37: the staff card " + (broken ? "stays quiet when the steps can't be read" : "counts each visit once per step"), withStore({db: {
  store_state: [], orders: [], staff: [{user_id: "x"}], reviews: [],
  events: url => /visit/.test(new URL(url).searchParams.get("select")) ? (broken ? null : first(url, STEPS)) : first(url, [{kind: "view", key: "air", created_at: new Date().toISOString()}])}}, async ({page, go}) => {
  await go("/"); await open(page);
  await page.waitForFunction(() => Object.keys(DB.logs.views).includes("air"), null, {timeout: 40000}); await page.waitForTimeout(500);
  const t = await page.evaluate(() => { renderDash(); return document.getElementById("dSteps").innerText.replace(/\s+/g, " ").trim(); });
  assert.equal(t, broken ? "No visits counted yet." : "Visits 4 With a bag 2 At checkout 1 Ordered 1");
  assert.match(await page.evaluate(() => document.getElementById("dViews").textContent), /iPhone Air/);
}));
