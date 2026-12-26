/* B: the price tool's files reach only a signed-in member of staff; the admin works with the packed copy */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import http from "node:http"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs"; import handler from "../../api/staff-tool.mjs"; import {build} from "../../scripts/make-staff-tool.mjs";
const JWT = "aaa.bbb.ccc";
async function ask(headers, supabase, method = "GET") {   // the real function, with Supabase's answer played by the test
  const asked = [], real = globalThis.fetch; const srv = http.createServer(handler); await new Promise(r => srv.listen(0, "127.0.0.1", r));
  globalThis.fetch = async (u, o) => { if (!String(u).includes("supabase.co")) return real(u, o); asked.push([String(u), o.headers.authorization]); return supabase(); }; const quiet = console.error; console.error = () => {};
  try { const r = await real(`http://127.0.0.1:${srv.address().port}/api/staff-tool`, {headers, method}); return {status: r.status, text: await r.text(), cache: r.headers.get("cache-control"), robots: r.headers.get("x-robots-tag"), asked}; } finally { globalThis.fetch = real; console.error = quiet; srv.close(); }
}
const says = (status, body) => () => new Response(JSON.stringify(body), {status, headers: {"content-type": "application/json"}}), leak = /market|Najem|competitor|import|function/i;
test("B: nobody gets the files without a staff sign-in", async () => {
  let r = await ask({}, says(200, true)); assert.equal(r.status, 401); assert.deepEqual(r.asked, [], "no sign-in: Supabase isn't even asked"); assert.doesNotMatch(r.text, leak);
  for (const h of ["Bearer ", "Bearer x", "Basic aaa.bbb.ccc", "aaa.bbb.ccc", "Bearer a.b.c d", "Bearer a.b"]) { r = await ask({authorization: h}, says(200, true)); assert.equal(r.status, 401, h); }
  for (const [name, answer, status] of [["a customer's own account", says(200, false), 403], ["a forged or expired sign-in", says(401, {message: "JWT expired"}), 403], ["an odd answer", says(200, "true"), 403], ["an empty answer", says(200, null), 403], ["Supabase is down", says(500, {}), 503], ["no connection", () => { throw new Error("offline"); }, 503]]) {
    r = await ask({authorization: "Bearer " + JWT}, answer); assert.equal(r.status, status, name); assert.doesNotMatch(r.text, leak, name); assert.match(r.cache, /no-store/); }
  assert.equal((await ask({authorization: "Bearer " + JWT}, says(200, true), "POST")).status, 405);
});
test("B: staff get them, checked with their own sign-in every time, and nothing on the way may keep a copy", async () => {
  const r = await ask({authorization: "Bearer " + JWT}, says(200, true)); assert.equal(r.status, 200); assert.deepEqual(r.asked, [["https://yxkzjwcmmtiljakttyfh.supabase.co/rest/v1/rpc/is_staff", "Bearer " + JWT]]); assert.equal(JSON.parse(r.text).files.length, 14); assert.match(r.cache, /private, no-store/); assert.equal(r.robots, "noindex");
});
test("B: the packed copy is up to date (node scripts/make-staff-tool.mjs)", () => assert.equal(fs.readFileSync(path.join(ROOT, "api/_staff-tool.json"), "utf8"), build()));
test("B: the function talks to the same Supabase project as the page", () => { const f = fs.readFileSync(path.join(ROOT, "api/staff-tool.mjs"), "utf8"), page = fs.readFileSync(path.join(ROOT, "index.html"), "utf8").match(/createClient\("([^"]+)","([^"]+)"/); assert.ok(f.includes(`"${page[1]}"`)); assert.ok(f.includes(`"${page[2]}"`)); });
test("B: the page sends the staff member's sign-in, and says so when the tool can't come", withStore({}, async ({page, go, errors}) => {
  const got = []; let status = 403; await page.route("**/api/staff-tool", r => { got.push(r.request().headers().authorization); return status === 200 ? r.fallback() : r.fulfill({status, body: "Staff only"}); });
  await go("/"); await page.evaluate(() => { LIVE.sb.auth.getSession = async () => ({data: {session: {access_token: "aaa.bbb.ccc"}}}); LIVE.staff = true; setAdmin(true); go("market"); });
  await page.waitForFunction(() => /didn't load/.test(document.getElementById("marketRoot").textContent), null, {timeout: 8000}); assert.equal(got[0], "Bearer aaa.bbb.ccc");
  status = 200; await page.evaluate(() => { go("dash"); go("market"); }); await page.waitForFunction(() => window.CX_MARKET_PARSE && document.getElementById("marketRoot").children.length > 0, null, {timeout: 15000}); assert.deepEqual(errors, []);
}));
