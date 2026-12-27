/* 4: the first order staff confirm gets the used phone. Private PostgreSQL only, with the live table's rules. */
import test, {before, after} from "node:test"; import assert from "node:assert/strict"; import {file, privateDb} from "./one-phone-db.mjs";
const db = privateDb("cx_one_phone_test"), {run, later, customer, staff} = db;
const tried = sql => { try { run(sql); return "ok"; } catch (e) { return (String(e.stderr).match(/ERROR:\s+(?:\w{5}: )?(.*)/) || [, String(e.stderr)])[1]; } };
const TAKEN = "used phone taken";
const item = u => ({kind: "phone", id: "13", unit: u, title: "iPhone 13", detail: "Pink", price: 321});
const order = (code, items, type = "order") => `insert into public.orders(code,type,name,phone,area,items,trade) values('${code}','${type}','Test','70000000','Beirut','${JSON.stringify(items)}'::jsonb,${type === "tradein" ? "'{}'::jsonb" : "null"});`;
const send = (code, ...units) => tried(customer(order(code, units.map(item)))), set = (code, status, applied = false) => staff(`update public.orders set status='${status}',stock_applied=${applied} where code='${code}';`), move = (...a) => tried(set(...a));
const qty = (u, n) => run(`update public.store_state set data=(select jsonb_agg(case when x->>'id'='${u}' then x||'{"qty":${n}}' else x end) from jsonb_array_elements(data) x) where key='units';`);
const held = () => run(customer("select coalesce(string_agg(h,',' order by h),'') from public.held_phones() h;"));
const snapshot = () => run("select md5(coalesce((select string_agg(o::text,'|' order by id) from public.orders o),'')||(select string_agg(s::text,'|' order by key) from public.store_state s));");
const shape = () => run("select string_agg(x,E'\\n' order by x) from (select 'f '||p.oid::regprocedure||md5(pg_get_functiondef(p.oid)) x from pg_proc p where pronamespace='public'::regnamespace union all select 't '||pg_get_triggerdef(oid) from pg_trigger where not tgisinternal union all select 'p '||tablename||policyname||cmd||coalesce(qual,'')||coalesce(with_check,'') from pg_policies union all select 'c '||conrelid::regclass||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace) q;");
let first;
before(() => {
  db.create([["u1", "used", 1], ["u2", "used", 1], ["o2", "open", 2], ["a1", "ask", 1], ["n1", "new", 1], ["r1", "used", 1], ["r2", "used", 1], ["r3", "used", 1], ["d1", "used", 1], ["d2", "used", 1], ["z1", "used", 1]].map(([id, cond, qty]) => ({id, m: "13", cond, qty, p: 321})));
  run(order("CX-OLD1", [item("u1")])); run(set("CX-OLD1", "cancelled")); first = shape(); const s = snapshot(); run(file("10-one-used-phone.sql")); run(file("10-one-used-phone.sql")); assert.equal(snapshot(), s, "running it changes no order, price or stock, and it can run twice");
});
after(() => db.drop());
test("4: everyone can order until staff confirm one; then the phone is taken, and cancelling frees it", () => {
  assert.equal(send("CX-A1", "u1"), "ok"); assert.equal(send("CX-A2", "u1"), "ok"); assert.equal(send("CX-A3", "u1"), "ok"); assert.equal(held(), "");
  assert.equal(move("CX-A2", "confirmed"), "ok"); assert.equal(held(), "u1");
  assert.equal(send("CX-A4", "u1"), TAKEN); assert.equal(send("CX-A5", "u1", "u2"), TAKEN); assert.equal(run("select count(*) from public.orders where code in ('CX-A4','CX-A5');"), "0", "a refused order leaves nothing behind");
  assert.equal(move("CX-A1", "confirmed"), TAKEN); assert.equal(run("select status from public.orders where code='CX-A1';"), "new"); qty("u1", 0); assert.equal(move("CX-A1", "delivered", true), TAKEN, "straight to Delivered is refused too"); qty("u1", 1); assert.equal(send("CX-A6", "u2"), "ok");
  assert.equal(move("CX-A1", "cancelled"), "ok"); assert.equal(held(), "u1", "cancelling another order frees nothing");
  assert.equal(move("CX-A2", "cancelled"), "ok"); assert.equal(held(), ""); assert.equal(send("CX-A4", "u1"), "ok"); assert.equal(move("CX-A3", "confirmed"), "ok"); assert.equal(held(), "u1");
  assert.equal(move("CX-A3", "new"), "ok"); assert.equal(held(), "", "back to New frees it too"); assert.equal(move("CX-A3", "confirmed"), "ok"); assert.equal(tried(staff("delete from public.orders where code='CX-A3';")), "ok"); assert.equal(held(), "");
});
test("4: delivering works as today: the admin takes the phone out of stock first, then saves the order", () => {
  assert.equal(send("CX-D1", "d1"), "ok"); assert.equal(send("CX-D2", "d1"), "ok"); assert.equal(move("CX-D1", "confirmed"), "ok"); qty("d1", 0); assert.equal(move("CX-D1", "delivered", true), "ok");
  assert.equal(held(), ""); assert.equal(send("CX-D3", "d1"), TAKEN, "sold"); assert.equal(move("CX-D2", "confirmed"), TAKEN, "sold to someone else");
  qty("d1", 1); assert.equal(move("CX-D1", "cancelled"), "ok"); assert.equal(send("CX-D3", "d1"), "ok", "returned: it can be ordered again"); assert.equal(move("CX-D2", "confirmed"), "ok");
  assert.equal(send("CX-D4", "d2"), "ok"); qty("d2", 0); assert.equal(move("CX-D4", "delivered", true), "ok", "delivered without Confirmed first"); qty("d2", 1); assert.equal(move("CX-D4", "confirmed"), "ok", "and back");
  assert.equal(send("CX-D5", "z1"), "ok"); qty("z1", 0); assert.equal(move("CX-D5", "confirmed"), "ok", "staff put the phone aside before confirming");
});
test("4: the rest stays as it is", () => {
  for (let k = 1; k < 4; k++) { assert.equal(send("CX-N" + k, "n1"), "ok"); assert.equal(move("CX-N" + k, "confirmed"), "ok"); }   // brand new
  assert.equal(send("CX-O1", "o2"), "ok"); assert.equal(send("CX-O2", "o2"), "ok"); assert.equal(send("CX-O3", "o2"), "ok"); assert.equal(move("CX-O1", "confirmed"), "ok"); assert.doesNotMatch(held(), /o2/); assert.equal(move("CX-O2", "confirmed"), "ok"); assert.match(held(), /o2/); assert.equal(move("CX-O3", "confirmed"), TAKEN);   // two of the same
  assert.equal(tried(customer(order("CX-P1", [{kind: "ph", id: "x", vi: 0, title: "Cable", price: 17}, {kind: "gift", title: "Box", price: 0}]))), "ok"); assert.equal(move("CX-P1", "confirmed"), "ok"); assert.equal(send("CX-P2", "gone-from-the-list"), "ok");
  assert.equal(tried(customer(order("TR-1", [item("u1")], "tradein"))), "ok"); assert.equal(move("TR-1", "confirmed"), "ok"); assert.doesNotMatch(held(), /u1/);
  assert.match(tried(customer("insert into public.orders(code,type,name,phone,items,status) values('CX-H1','order','x','70000000','[]','confirmed');")), /row-level security/); assert.match(tried(customer("select public.used_phone_stock('u1');")), /permission denied/);
  assert.equal(run(customer("select count(*) from public.orders;")), "0", "customers still can't read orders");
});
test("4: the same order sent twice is still recognised, also after staff confirmed it", () => {
  assert.equal(send("CX-S1", "a1"), "ok"); assert.equal(move("CX-S1", "confirmed"), "ok"); assert.match(send("CX-S1", "a1"), /orders_code_key/);
});
test("4: many people at the same moment: exactly one order gets the phone", async () => {
  for (const u of ["r1", "r2", "r3"]) { for (let k = 0; k < 8; k++) assert.equal(send(`${u}-${k}`, u), "ok");
    const r = await Promise.all([...Array(8)].map((_, k) => later("begin;" + set(`${u}-${k}`, "confirmed") + "select pg_sleep(.05);commit;"))); assert.deepEqual(r.filter(x => x === "ok").length, 1, r.join()); assert.equal(r.filter(x => x.includes(TAKEN)).length, 7);
    assert.equal(run(`select count(*) from public.orders where status='confirmed' and code like '${u}-%';`), "1"); }
});
test("4: the undo puts everything back and touches no order", () => {
  const s = snapshot(); run(file("10-one-used-phone-undo.sql")); assert.equal(snapshot(), s); assert.equal(shape(), first); assert.equal(send("CX-U1", "r1"), "ok");
});
