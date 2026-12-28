/* A pretend shop database for the saving tests. It answers like the real one: a change is made only to rows that match every filter, and the changed rows come back.
   It can be slow, unreachable, never answer, or save and lose the answer. Example orders only; nothing leaves the test. */
const at = m => new Date(Date.now() - m * 6e4).toISOString(), copy = x => JSON.parse(JSON.stringify(x));
export const STAFF_LOGIN = {"connectify-auth": JSON.stringify({access_token: "x." + Buffer.from(JSON.stringify({sub: "staff-1", exp: 4102444800, role: "authenticated"})).toString("base64url") + ".x", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: {id: "staff-1", aud: "authenticated"}})};
const micro = s => String(s).replace(/(Z|\+00:00)$/, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
export function fakeDb({units, ph = {}, orders = [], reviews = []}) {
  const t0 = "2026-12-20T08:00:00.123456+00:00";
  const db = {mode: "ok", delay: 0, log: [], refuse: null, only: null,
    tables: {store_state: Object.entries({units, ph, newp: [], custom: [], content: {}, trade: {}, priv: {u: {}, ph: {}}}).map(([key, data]) => ({key, data: copy(data), updated_at: t0})),
      orders: orders.map((o, i) => ({id: i + 1, code: "C-EXAMPLE" + (i + 1), type: "order", status: "new", name: "Example " + (i + 1), phone: "70000000", area: "Beirut", pay: "Payment confirmed on WhatsApp", items: [], trade: null, address: null, stock_applied: false, created_at: at(60 - i), ...o})),
      reviews: reviews.map((r, i) => ({id: i + 1, name: "Example " + (i + 1), rating: 5, body: "Example", verified: null, status: "pending", order_code: null, created_at: at(60 - i), ...r})), staff: [{user_id: "staff-1"}], events: []},
    key: k => db.tables.store_state.find(r => r.key === k).data, order: id => db.tables.orders.find(o => o.id === id), unit: id => db.key("units").find(u => u.id === id),
    /* what another member of staff saves meanwhile */
    other(k, fn) { const r = db.tables.store_state.find(x => x.key === k); r.data = copy(r.data); fn(r.data); r.updated_at = new Date().toISOString().replace("Z", "777+00:00"); },
    writes: () => db.log.filter(l => !l.startsWith("GET"))};
  /* one request; {status, body}, or null when the answer never comes */
  db.answer = async (method, url, body) => {
    const u = new URL(url), name = u.pathname.split("/rest/v1/")[1] || u.pathname, hit = !db.only || db.only.test(method + " " + name), mode = hit ? db.mode : "ok";
    if (hit && db.delay) await new Promise(r => setTimeout(r, db.delay));
    if (mode === "offline") return null; if (mode === "hang") return new Promise(() => {});
    db.log.push(method + " " + name + " " + decodeURIComponent(u.search)); const out = run(method, name, u.searchParams, body); return mode === "lost" && method !== "GET" ? null : out; };
  function run(method, name, q, body) {
    if (name === "rpc/held_phones") return {status: 200, body: []};
    const rows = db.tables[name]; if (!rows) return {status: 404, body: {code: "PGRST205", message: "no table " + name}};
    const test = r => [...q].every(([k, v]) => { if (/^(select|order|limit|offset|columns|on_conflict)$/.test(k)) return true; const [op, ...rest] = v.split("."), want = rest.join("."), have = r[k];
      if (op === "eq") return k === "updated_at" ? micro(have) === micro(want) : String(have) === want; if (op === "is") return String(have ?? null) === want; if (op === "in") return want.slice(1, -1).split(",").includes(String(have)); return true; });
    if (method === "GET") { const from = +(q.get("offset") || 0); let l = rows.filter(test); if (/desc/.test(q.get("order") || "")) l = l.slice().reverse(); return {status: 200, body: copy(l.slice(from, from + +(q.get("limit") || 1000)))}; }
    if (db.refuse) { const no = db.refuse(method, name, body); if (no) return {status: 409, body: no}; }
    const back = l => q.has("select") ? {status: method === "POST" ? 201 : 200, body: copy(l)} : {status: 204, body: null};
    if (method === "POST") { const l = [].concat(body); if (name === "store_state" && l.some(x => rows.some(r => r.key === x.key))) return {status: 409, body: {code: "23505", message: "duplicate key"}}; rows.push(...copy(l)); return back(l); }
    const l = rows.filter(test); if (method === "PATCH") l.forEach(r => Object.assign(r, copy(body))); else db.tables[name] = rows.filter(r => !l.includes(r)); return back(l); }
  /* for a page of the test browser */
  db.join = page => page.route("**supabase.co/**", async r => { const rq = r.request(), h = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"};
    if (rq.method() === "OPTIONS") return r.fulfill({status: 204, headers: h}); let b = null; try { b = rq.postDataJSON(); } catch {}
    const a = await db.answer(rq.method(), rq.url(), b); try { a ? await r.fulfill({status: a.status, headers: h, contentType: "application/json", body: a.body == null ? "" : JSON.stringify(a.body)}) : await r.abort(); } catch {} });
  return db;
}
