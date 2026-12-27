/* Opens every page of the admin with example data and measures how readable each text is. No real order or customer. */
export const PAGES = ["dash", "orders", "stock", "acc", "cat", "tabs", "reviews", "trade", "front", "add", "market"];
const at = h => new Date(Date.now() - h * 36e5).toISOString();
export const db = {
  market_settings: {automation_enabled: false, writes_enabled: false, min_margin_pct: 5, lbp_per_usd: null, lbp_rate_verified: false}, market_observations: [], market_runs: [], market_decisions: [], market_product_flags: [], market_query_config: [], market_sku_facts: [], market_sku_locks: [],
  store_state: [], staff: [{user_id: "x"}], events: [],
  reviews: [{id: 1, created_at: at(5), name: "Example One", rating: 5, body: "Example review", order_code: "CX-EXAMPLE5", status: "pending"}, {id: 2, created_at: at(9), name: "Example Two", rating: 3, body: "Example review", verified: true, status: "approved"}, {id: 3, created_at: at(9), name: "Example Three", rating: 2, body: "", status: "hidden"}]
};
export async function openAdmin(page, theme) {
  await page.evaluate(async t => { if ((document.documentElement.dataset.theme === "light" ? "light" : "dark") !== t) document.querySelector('[aria-label^="Switch to"]').click();
    await LIVE.sb.auth.getSession(); await new Promise(r => setTimeout(r)); LIVE.staff = true;
    const used = DB.units.filter(u => u.cond === "used").slice(0, 2), mk = (n, u, status) => ({id: "CX-EXAMPLE" + n, type: "order", t: Date.now() - n * 6e5, name: "Example " + n, phone: "70000000", area: "Beirut", address: "Example street", status, items: [{kind: "phone", id: u.m, unit: u.id, title: modelById(u.m).name, detail: u.c + ", " + fmtGB(u.st), price: u.p}], remote: 0});
    DB.orders = [mk(1, used[0], "new"), mk(2, used[0], "new"), mk(3, used[1], "confirmed"), mk(4, used[1], "new"), mk(5, used[0], "delivered"), mk(6, used[0], "cancelled"),
      {id: "TR-EXAMPLE7", type: "tradein", t: Date.now(), name: "Example 7", phone: "70000000", area: "Metn", status: "new", items: [], trade: {model: "iPhone 13", st: 128, screen: "good", est: 200}, remote: 0}];
    DB.logs.views = {air: 3, 13: 2}; DB.logs.wants = {"iPhone 18": 2}; DB.logs.misses = {"example search": 2}; setAdmin(true); showAdmin(); }, theme);
  await page.waitForTimeout(600);
}
/* a page with its forms, rows and details open */
export async function openPage(page, name) {
  await page.evaluate(n => { go(n); const P = document.getElementById("ap-" + n); for (const id of ["ciOpen", "accNewOpen", "tAddOpen"]) { const b = document.getElementById(id); if (b && P.contains(b) && !b.hidden) b.click(); }
    const row = P.querySelector(".arow:not(.open) button"); if (row) row.click(); const all = P.querySelector('[data-rv="all"]'); if (all) all.click(); }, name);
  await page.waitForTimeout(name === "market" ? 1500 : 400);
  await page.evaluate(n => document.querySelectorAll("#ap-" + n + " details").forEach((d, i) => { if (i < 12) d.open = true; }), name); await page.waitForTimeout(100);
}
/* an Excel import, read and shown but never applied: one good row and two with problems; then a file that can't be read */
export async function openImport(page, csv = "Type,Model,Color,Storage,Condition,SIM,Battery,Quantity,Note\nPhone,iPhone 13,Pink,128GB,Used,,88,1,\nPhone,iPhone 99,Pink,128GB,Used,,88,1,\nPhone,iPhone 13,Pink,128GB,renewed,,88,1,\n") {
  await openPage(page, "stock"); await page.setInputFiles("#impFile", {name: "stock.csv", mimeType: "text/csv", buffer: Buffer.from(csv)}); await page.waitForFunction(() => !document.getElementById("impPanel").hidden && document.getElementById("impPanel").innerText.length > 20); await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelectorAll("#impPanel details").forEach(d => d.open = true));
}
/* the price check with one answer of each kind; nothing leaves the test */
const T = "2026-10-31T08:00:00.000Z", U = "https://phonefinity.net/products/example/";
const seen = (tier, status, reason) => ({tier, store: "Phonefinity", storeId: "phonefinity", name: "Example phone", price: 999, currency: "USD", priceKind: "variant", priceNote: tier === "exact" ? "Verified listing price" : "Listing price", listed: null, url: U, checkedAt: T, stock: "in_stock", verified: [{field: "storage", value: 256}], stated: [{field: "color", value: "silver"}], missing: tier === "exact" ? [] : ["sim"], ours: [], conflicts: tier === "rejected" ? [{field: "storage", ours: 256, theirs: 512}] : [], status, reason});
const entry = (sku, o, found) => ({sku, title: "iPhone 17 Pro Max", detail: "256GB, Silver", current: 1462, outcome: o, summary: "Example summary.", recommendation: null, exact: [], possible: [], rejected: [], more: {exact: 0, possible: 2, rejected: 0}, ...found});
const REPORT = {checkedAt: T, models: ["iPhone 17 Pro Max"], requests: 3, requestCap: 12, coverage: {requestsUsed: 3, requestCap: 12, stores: [{id: "class", name: "Class Cellulars", status: "blocked", requests: 1, observations: 0, reason: "answered with a non-catalog page"}, {id: "phonefinity", name: "Phonefinity", status: "checked", requests: 1, observations: 1, reason: ""}, {id: "bms", name: "BMS", status: "skipped", requests: 0, observations: 0, reason: "brand_not_sold"}]},
  observations: [], errors: [], skipped: [], checked: [], unmatched: [], recommendations: {rows: [{sku: "unit:u1", title: "iPhone 17 Pro Max", detail: "256GB, Silver", current: 1462, store: "Phonefinity", url: U, observed: 999, target: 997, eligibility: "Simulation only", reason: "manual check"}]},
  candidates: [entry("unit:u1", "exact", {exact: [seen("exact", "ok", "Every detail matches.")]}), entry("unit:u2", "review", {possible: [seen("possible", "ok", "Some details are missing.")], rejected: [seen("rejected", "conflict", "Different storage.")]}), entry("unit:u3", "none", {})], written: false, pricesChanged: 0, automationEnabled: false, writesEnabled: false, schedulerEnabled: false};
export async function openResults(page) {
  await page.route("**/functions/v1/market-quotes*", route => route.fulfill({status: route.request().method() === "OPTIONS" ? 204 : 200, headers: {"access-control-allow-origin": "*", "access-control-allow-headers": "*"}, contentType: "application/json", body: route.request().method() === "OPTIONS" ? "" : JSON.stringify(REPORT)}));
  await openPage(page, "market"); await page.waitForTimeout(1500); await page.waitForFunction(() => { const b = document.querySelector("#marketCheckPrices"); return b && !b.disabled; }); await page.click("#marketCheckPrices"); await page.waitForTimeout(900);
  await page.evaluate(() => document.querySelectorAll("#ap-market details").forEach(d => d.open = true)); await page.waitForTimeout(300);
}
export const openLogin = page => page.evaluate(() => { document.getElementById("aLogin").hidden = false; document.getElementById("aShell").hidden = true; document.getElementById("lErr").textContent = "Example message"; document.getElementById("lUser").value = "example"; });
/* every visible text in the admin, with its contrast against what is really behind it */
export const hardToRead = page => page.evaluate(() => {
  const rgba = v => { const m = v.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m[3] ?? 1]; }, over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const [r, g, b] = c.map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const behind = e => { const stack = []; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n), c = rgba(s.backgroundColor); if (/gradient|url/.test(s.backgroundImage) && c[3] < 1) { const g = s.backgroundImage.match(/rgba?\([^)]+\)/); if (g) stack.push(rgba(g[0])); } if (c[3]) stack.push(c); if (c[3] === 1) break; } return stack.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]); };
  const out = new Map(), seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility === "visible" && (!e.checkVisibility || e.checkVisibility()); };
  const add = (e, text, color, kind) => { let a = 1; for (let n = e; n && n.id !== "admin"; n = n.parentElement) a *= +getComputedStyle(n).opacity; if (!a) return; const bg = behind(e), c = rgba(color); c[3] *= a; const x = lum(over(c, bg)), y = lum(bg), ratio = (Math.max(x, y) + .05) / (Math.min(x, y) + .05), s = getComputedStyle(e), px = parseFloat(s.fontSize), big = px >= 24 || px >= 18.66 && +s.fontWeight >= 700;
    if (ratio < (big ? 3 : 4.5)) { const k = [kind, e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).join(".") : ""), color, bg.slice(0, 3).map(Math.round).join()].join(" | "); if (!out.has(k)) out.set(k, {k, ratio: +ratio.toFixed(2), text: text.trim().slice(0, 40)}); } };
  const w = document.createTreeWalker(document.getElementById("admin"), NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const t = w.currentNode, e = t.parentElement; if (!t.data.trim() || !/[\p{L}\p{N}]/u.test(t.data) || /^(SCRIPT|STYLE|OPTION|TEXTAREA)$/.test(e.tagName) || e.closest("svg") || !seen(e) || e.closest(":disabled,[aria-disabled=true]")) continue; add(e, t.data, getComputedStyle(e).color, "text"); }
  for (const e of document.querySelectorAll("#admin input,#admin textarea,#admin select")) { if (!seen(e) || e.disabled || /checkbox|radio|file|color|range/.test(e.type)) continue; if (e.value) add(e, e.value, getComputedStyle(e).color, "field"); if (e.placeholder && !e.value) { const s = getComputedStyle(e, "::placeholder"), c = rgba(s.color); add(e, e.placeholder, `rgba(${c[0]},${c[1]},${c[2]},${c[3] * s.opacity})`, "placeholder"); } }
  return [...out.values()];
});
