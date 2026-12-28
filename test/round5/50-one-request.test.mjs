/* 50: the store is read in one request that works with today's database, and with one that has the revision column */
import test from "node:test"; import assert from "node:assert/strict"; import {openStore} from "../round1/store.mjs";
async function run(revision) {
  const s = await openStore({}), {page} = s, calls = [], saved = {}; let rev = 1, read = "2026-12-01T00:00:00+00:00";
  const unit = {id: "u-t-1", m: "17promax", color: "Silver", st: "256", cond: "new", p: 900, qty: 5};
  await page.route("**/rest/v1/store_state**", async r => { const q = r.request(), u = new URL(q.url()), h = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"};
    if (q.method() === "OPTIONS") return r.fulfill({status: 204, headers: h}); calls.push(q.method() + " " + decodeURIComponent(u.search)); const reply = (status, b) => r.fulfill({status, headers: h, contentType: "application/json", body: JSON.stringify(b)});
    if (q.method() === "GET") { if (/revision/.test(u.search) && !revision) return reply(400, {code: "42703", message: "column store_state.revision does not exist"}); return reply(200, [["units", saved.units || [unit]], ["ph", saved.ph || {}]].map(([key, data]) => ({key, data, updated_at: read, ...(revision ? {revision: rev} : {})}))); }
    const b = [].concat(q.postDataJSON()); for (const x of b) if (x.data) saved[x.key || new URL(q.url()).searchParams.get("key").slice(3)] = x.data; if (q.method() === "PATCH") { if (revision) { rev = b[0].revision; return reply(200, [{key: "units", revision: rev}]); } read = b[0].updated_at; return reply(200, [{key: "units", updated_at: read}]); } return reply(201, []); });
  try { await s.go("/"); await page.waitForFunction(() => window.LIVE && LIVE.ready && DB.units.some(u => u.id === "u-t-1"), null, {timeout: 20000}); const first = calls.slice();
    const ok = await page.evaluate(async () => { LIVE.staff = true; DB.units.find(u => u.id === "u-t-1").qty = 6; return CX_STAFF_SAVE(); }); return {first, ok, calls, saved}; } finally { await s.close(); }
}
test("50: today's database: one request, none fails, and staff can save", async () => { const r = await run(false); assert.deepEqual(r.first, ["GET ?select=*"]); assert.equal(r.ok, true); assert.equal(r.saved.units[0].qty, 6); assert.ok(r.calls.some(c => /^PATCH .*key=eq\.units.*updated_at=eq\.2026-12-01T00:00:00\+00:00/.test(c)), "only if nobody saved it since: " + r.calls.join("\n")); });
test("50: a database with revisions: one request, and saves stay protected", async () => { const r = await run(true); assert.deepEqual(r.first, ["GET ?select=*"]); assert.equal(r.ok, true); assert.ok(r.calls.some(c => /^PATCH .*key=eq\.units.*revision=eq\.1/.test(c)), r.calls.join("\n")); });
