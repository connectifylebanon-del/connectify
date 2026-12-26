/* 35: customers never download the staff price tool, internal files are not published, and the admin still gets everything it needs */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import {ROOT} from "../env.mjs"; import {withStore} from "../round1/store.mjs";
const INTERNAL = /\/(market|supabase)\/|\/api\/staff-tool/;
const watch = page => { const seen = []; page.on("request", r => { const u = new URL(r.url()); if (INTERNAL.test(u.pathname) && u.hostname === "127.0.0.1") seen.push(u.pathname); }); return seen; };
test("35: a customer's visit downloads none of the internal files", withStore({}, async ({page, go, nav}) => {
  const seen = watch(page); await go("/"); await nav("/shop-iphone"); await nav("/used-iphone"); await nav("/checkout"); await page.waitForTimeout(800); assert.deepEqual(seen, []);
  await page.evaluate(() => setAdmin(true)); await page.waitForTimeout(500); assert.deepEqual(seen, [], "nor does opening the sign-in screen");
}));
test("35: a signed-in member of staff gets the price tool, also when it is the first page opened", withStore({}, async ({page, go, errors}) => {
  const seen = watch(page); await go("/");
  await page.evaluate(() => { LIVE.staff = true; setAdmin(true); go("market"); });
  await page.waitForFunction(() => document.getElementById("marketRoot").children.length > 0 && window.CX_MARKET_PARSE, null, {timeout: 15000});
  assert.equal(await page.locator("#aTitle").innerText(), "Market pricing"); assert.deepEqual(seen, ["/api/staff-tool"], "in one answer from the staff check, never as files");
  for (const p of ["dash", "orders", "stock", "acc", "trade", "front", "cat", "tabs", "reviews", "market"]) { await page.evaluate(x => go(x), p); await page.waitForTimeout(40); assert.equal(await page.locator("#ap-" + p).isVisible(), true, p); }
  assert.deepEqual(errors, []);
}));
test("35: the internal files are not published, and everything the site needs is", () => {
  const list = fs.readFileSync(path.join(ROOT, ".vercelignore"), "utf8").split("\n").map(l => l.trim()).filter(l => l && !l.startsWith("#")).map(l => new RegExp("^" + l.slice(1).replace(/\./g, "\\.").replace(/\*/g, "[^/]*") + "(/|$)"));
  const used = new Set(), walk = f => { if (used.has(f)) return; used.add(f); for (const m of fs.readFileSync(path.join(ROOT, f), "utf8").matchAll(/(?:from|import)\s*\(?["'](\.[^"']+)["']/g)) walk(path.posix.normalize(path.posix.join(path.posix.dirname(f), m[1]))); };
  walk("market/admin.js"); assert.equal(used.size, 14);
  for (const f of ["index.html", "js/catalog.js", "js/text/0.json", "js/hero3d.js", "api/staff-tool.mjs", "api/_staff-tool.json", "api/card.mjs", "api/_cards.json", "site.webmanifest", "vercel.json", "og.jpg", "favicon.ico"]) { assert.ok(fs.existsSync(path.join(ROOT, f)), f); assert.ok(!list.some(r => r.test(f)), f + " must be published"); }
  for (const f of [...used, "supabase/connectify-setup.sql", "supabase/08-order-checks.sql", "supabase/functions/market-check/index.ts", "market/staging-preview.mjs", "test/env.mjs", "README.md", "scripts/make-staff-tool.mjs"]) { assert.ok(fs.existsSync(path.join(ROOT, f)), f); assert.ok(list.some(r => r.test(f)), f + " must not be published"); }
});
