/* 4: the whole path in the shop and the admin, with the page talking to a private PostgreSQL that has the update. No real order, no real database. */
import test, {before, after} from "node:test"; import assert from "node:assert/strict"; import {openStore} from "../round1/store.mjs"; import {STAFF, file, privateDb} from "./one-phone-db.mjs";
const db = privateDb("cx_one_phone_shop"), {run, customer, staff} = db, q = v => v == null ? "null" : "$j$" + (typeof v === "object" ? JSON.stringify(v) : v) + "$j$";
let U, NAME;   // a used phone from the shop's own list
async function open({width = 1280, update = true} = {}) {
  const s = await openStore({width}), {page} = s, calls = [], h = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"};
  await page.route("**supabase.co/rest/v1/**", route => { const r = route.request(), m = r.method(), u = new URL(r.url()), t = u.pathname.split("/rest/v1/")[1], reply = (status, b) => route.fulfill({status, headers: h, contentType: "application/json", body: JSON.stringify(b)});
    if (m === "OPTIONS") return route.fulfill({status: 204, headers: h}); calls.push(m + " " + t);
    const who = async sql => (await page.evaluate(() => !!(window.LIVE && LIVE.staff)).catch(() => false)) ? staff(sql) : customer(sql);
    const act = async sql => { try { return reply(m === "GET" || t.startsWith("rpc/") ? 200 : 201, JSON.parse(run(await who(sql)) || "[]")); } catch (e) { const x = String(e.stderr); return reply(409, {code: (x.match(/ERROR:\s+(\w{5}):/) || [])[1], message: (x.match(/ERROR:\s+\w{5}: (.*)/) || [])[1], details: (x.match(/DETAIL:\s+(.*)/) || [])[1] || null}); } };
    if (t === "store_state" && m === "GET") return act("select coalesce(json_agg(s),'[]') from public.store_state s;");
    const only = [...u.searchParams].filter(([k]) => !/^(select|columns)$/.test(k)).map(([k, v]) => `${k}=${q(v.replace(/^eq\./, ""))}`).join(" and "), changed = (sql, back) => act(`with x as (${sql} where ${only} returning ${back}) select coalesce(json_agg(x),'[]') from x;`);   // only rows that still are what the page read
    if (t === "store_state" && m === "PATCH") { const b = r.postDataJSON(); return changed(`update public.store_state set data=${q(b.data)}::jsonb,updated_at=${q(b.updated_at)}`, "key,updated_at"); }
    if (t === "store_state") return act([].concat(r.postDataJSON()).map(x => `insert into public.store_state(key,data) values('${x.key}',${q(x.data)}::jsonb) on conflict(key) do update set data=excluded.data;`).join(""));
    if (t === "orders" && m === "GET") return u.searchParams.get("offset") > 0 ? reply(200, []) : act("select coalesce(json_agg(o order by id desc),'[]') from public.orders o;");
    if (t === "orders" && m === "POST") { const o = [].concat(r.postDataJSON())[0], k = Object.keys(o); return act(`insert into public.orders(${k.join()}) values(${k.map(x => q(o[x])).join()});`); }
    if (t === "orders" && m === "PATCH") { const o = r.postDataJSON(); return changed(`update public.orders set status='${o.status}',stock_applied=${o.stock_applied}`, "id"); }
    if (t === "rpc/held_phones") return update ? act("select coalesce(json_agg(h),'[]') from public.held_phones() h;") : reply(404, {code: "PGRST202", message: "Could not find the function"});
    return reply(200, []); });
  return {...s, calls, ready: async a => { await s.go(a); await page.waitForFunction(() => LIVE.ready); await page.waitForTimeout(500); },
    add: u => page.evaluate(id => { const u = DB.units.find(x => x.id == id); const b = document.createElement("button"); b.dataset.act = "uadd"; b.dataset.u = u.id; document.querySelector(".cxpage:not([hidden])").append(b); b.click(); b.remove(); return cart.length; }, u),
    order: async name => { await s.nav("/checkout"); await page.evaluate(n => { document.getElementById("oName").value = n; document.getElementById("oPhone").value = "71234567"; setArea("Beirut"); document.getElementById("oAddr").value = "Test Street 9"; }, name); await page.click("#checkout"); await page.waitForTimeout(900); },
    admin: async () => { await page.evaluate(async () => { LIVE.staff = true; setAdmin(true); showAdmin(); }); await page.waitForFunction(() => DB.orders.some(o => o.remote)); await page.evaluate(() => go("orders")); await page.waitForTimeout(300); },
    card: code => page.locator(".ocard", {has: page.locator("header b", {hasText: new RegExp("^" + code + "$")})}), press: async (code, st) => { await page.locator(`[data-oid="${code}"][data-st="${st}"]`).click(); await page.waitForTimeout(1500); }, toast: () => page.evaluate(() => document.getElementById("toast").textContent)};
}
const orders = () => JSON.parse(run("select coalesce(json_object_agg(name,json_build_object('code',code,'status',status)),'{}') from public.orders;")), units = () => JSON.parse(run("select data from public.store_state where key='units';")), listed = page => page.evaluate(n => [...document.querySelectorAll('[data-act="uadd"]')].some(b => b.dataset.u === n), U);
const using = (opt, fn) => async () => { const s = await open(opt); try { await fn(s); assert.deepEqual(s.errors, []); } finally { await s.close(); } };
before(async () => { const s = await openStore({}); try { await s.go("/used-iphone"); const list = await s.page.evaluate(() => DB.units); U = list.find(u => u.cond === "used" && u.qty === 1 && !/broken|damage/i.test(u.note || "") && u.m === "13").id; NAME = await s.page.evaluate(id => unitLabel(DB.units.find(u => u.id == id)), U); db.create(list); run(file("10-one-used-phone.sql")); } finally { await s.close(); } });
after(() => db.drop());

test("4: two customers can order the same used phone, and the admin says so", using({}, async s => {
  for (const n of ["Customer One", "Customer Two"]) { await s.ready("/used-iphone"); assert.equal(await listed(s.page), true); assert.equal(await s.add(U), 1); await s.order(n); }
  const o = orders(); assert.deepEqual(Object.keys(o).sort(), ["Customer One", "Customer Two"]); await s.ready("/"); await s.admin();
  for (const [me, other] of [["Customer One", "Customer Two"], ["Customer Two", "Customer One"]]) { const t = (await s.card(o[me].code).locator(".orival").innerText()); assert.ok(t.includes(NAME) && t.includes(o[other].code) && /The first order you confirm gets it/.test(t), t); }
  await s.page.evaluate(() => go("dash")); assert.equal(await s.page.locator("#dOrders .opwarn").count(), 2);
}));
test("4: the first one confirmed gets it; the other can't be confirmed or delivered", using({width: 390}, async s => {
  const o = orders(), one = o["Customer One"].code, two = o["Customer Two"].code; await s.ready("/"); await s.admin(); await s.press(two, "confirmed"); assert.equal(orders()["Customer Two"].status, "confirmed");
  assert.match(await s.card(two).locator(".orival").innerText(), new RegExp("is held for this order, but " + one + " also wants it")); assert.match(await s.card(one).locator(".orival.taken").innerText(), new RegExp("is taken: confirmed for " + two + "\\. Tell this customer, then cancel this order"));
  for (const st of ["confirmed", "delivered"]) { await s.press(one, st); assert.match(await s.toast(), new RegExp("already taken by " + two)); assert.equal(orders()["Customer One"].status, "new"); } assert.equal(units().find(u => u.id === U).qty, 1);
  assert.equal(await s.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
}));
test("4: customers no longer see it, and a late order is refused with a clear message", using({}, async s => {
  await s.ready("/used-iphone"); assert.equal(await listed(s.page), false); assert.equal(await s.add(U), 0, "can't be added");
  await s.page.evaluate(() => { HELD.clear(); const p = PHI.find(p => p.h && !phHidden(p) && phOK(p) && p.vars.length === 1); addPH(p, 0); }); assert.equal(await s.add(U), 2);   // a page left open since before
  await s.order("Customer Late"); assert.match(await s.toast(), /just reserved for another customer\. Nothing was ordered/); assert.equal("Customer Late" in orders(), false); assert.equal(await s.page.evaluate(() => cart.length), 2, "the bag is kept");
  assert.match(await s.text(), /was just reserved for another customer\. Remove it from your bag to order the rest/); const n = s.calls.filter(c => c === "POST orders").length;
  await s.page.evaluate(() => { if (!document.getElementById("checkout").disabled) document.getElementById("checkout").click(); }); await s.page.waitForTimeout(600); assert.equal(s.calls.filter(c => c === "POST orders").length, n, "not sent again");
  await s.page.evaluate(u => { cart.splice(cart.findIndex(i => i.unit == u), 1); renderCart(); }, U); await s.order("Customer Late"); assert.equal(orders()["Customer Late"].status, "new", "the rest can be ordered");
}));
test("4: two staff at the same moment: the second is told and nothing keeps retrying", using({}, async s => {
  const o = orders(), one = o["Customer One"].code, two = o["Customer Two"].code; run(staff(`update public.orders set status='new' where code='${two}';`)); await s.ready("/"); await s.admin();
  run(staff(`update public.orders set status='confirmed' where code='${two}';`)); const n = s.calls.length; await s.press(one, "confirmed"); assert.match(await s.toast(), new RegExp(one + " wasn't confirmed: another order already has this phone")); assert.equal(orders()["Customer One"].status, "new"); assert.equal(await s.card(one).locator(".orival.taken").count(), 1);
  await s.page.waitForTimeout(9000); assert.equal(s.calls.slice(n).filter(c => c === "PATCH orders").length, 1);
  await s.page.evaluate(([a, b]) => { const x = DB.orders.find(o => o.id == b); x.status = "new"; x._sig = "new|0"; }, [one, two]); await s.press(one, "delivered"); await s.page.waitForTimeout(2500);   // straight to Delivered: the stock number comes back too
  assert.equal(orders()["Customer One"].status, "new"); assert.equal(units().find(u => u.id === U).qty, 1);
}));
test("4: cancelling the confirmed order puts the phone back in the shop; delivering takes it out", using({}, async s => {
  const o = orders(), one = o["Customer One"].code, two = o["Customer Two"].code; await s.ready("/"); await s.admin(); await s.press(two, "cancelled"); assert.equal(await s.card(one).locator(".orival").count(), 0);
  await s.page.evaluate(() => { LIVE.staff = false; setAdmin(false); }); await s.ready("/used-iphone"); assert.equal(await listed(s.page), true); await s.ready("/"); await s.admin(); await s.press(one, "confirmed"); await s.press(one, "delivered"); assert.equal(orders()["Customer One"].status, "delivered"); assert.equal(units().find(u => u.id === U).qty, 0);
  await s.press(two, "confirmed"); assert.match(await s.toast(), new RegExp("already taken by " + one)); assert.equal(orders()["Customer Two"].status, "cancelled", "a cancelled order can't come back for a sold phone");
}));
test("4: before the database update the shop works as today", using({update: false}, async s => {
  run(file("10-one-used-phone-undo.sql")); run(`update public.store_state set data=(select jsonb_agg(case when x->>'id'='${U}' then x||'{"qty":1}' else x end) from jsonb_array_elements(data) x) where key='units';`);
  await s.ready("/used-iphone"); assert.equal(await listed(s.page), true); assert.equal(await s.add(U), 1); await s.order("Customer Before"); assert.equal(orders()["Customer Before"].status, "new");
}));
