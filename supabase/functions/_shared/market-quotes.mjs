/* Manual competitor check. Read-only: no market table writes, no selling-price changes.
   Callers cannot choose hosts, paths, or sources. Every outbound request passes an exact
   allowlist of the documented public catalog endpoints before it is sent.

   Budget: at most MAX_CATALOG_REQUESTS real HTTP attempts per invocation, retries included.
   The budget is shared fairly across every store/model pair, so one store cannot use it up. */
import {runCoverage} from "./market-coverage.mjs";
import {evaluate, modelIdentity, safeListingUrl, simulatePrices} from "./market-engine.mjs";
import {reviewCandidates, storeSummary} from "./market-candidates.mjs";
import {SOURCES} from "./market-sources.mjs";
import {accessoryCategory, isCheckedDevice} from "./market-accessories.mjs";

export const QUOTE_SOURCES = SOURCES;
export const MAX_CATALOG_REQUESTS = 12;
export const MAX_MODELS = 2;
export const MAX_CATALOG_ROWS = 120;
export const MAX_BODY_BYTES = 200000;
export const REQUEST_TIMEOUT_MS = 6000;
export const COOLDOWN_MS = 20000;
export const DEFAULT_ALLOWED_ORIGINS = Object.freeze(["https://connectifystore.vercel.app"]);

const SPEC_KEYS = ["brand", "model", "storage", "ram", "condition", "sim", "color", "warrantyYears", "warrantyProvider", "region", "activation"];
/* Extra details an accessory row may carry (kind "acc"). */
const ACC_SPEC_KEYS = ["listing", "category", "generic", "watts", "connector", "lengthM", "sizeMm", "capacityMah", "fits", "chip", "ramGb", "screenIn", "year"];
const PAYLOAD_KEYS = new Set(["queries", "catalog", "settings"]);
const HANDLE = /^[a-z0-9][a-z0-9-]{0,200}$/i;
const WOO_PARAMS = {search: "text", per_page: "int:1:20", page: "int:1:3"};
const WOO_VARIATION_PARAMS = {type: "variation", parent: "id", per_page: "int:1:20", page: "int:1:1"};

/* Stores whose public Store API answered ?type=variation&parent=<id> with variation JSON
   (Phonefinity). Class Cellulars answered that read with an HTML challenge and Najem Starcall
   answers 403, so neither is sent a variation read. A variation read is also refused unless
   the parent id came from that store's own search answer earlier in the same check. */
export const WOO_VARIATION_STORES = Object.freeze(["phonefinity"]);
export const MAX_DETAIL_READS_PER_PAIR = 2;
const SUGGEST_PARAMS = {"q": "text", "resources[type]": "product", "resources[limit]": "int:1:10"};
const STAFF_STATES = new Set([true, false, "invalid", "unavailable"]);

function sourceHost(source) {
  try {
    const origin = new URL(source.origin);
    if (origin.protocol !== "https:" || origin.port || origin.username || origin.password) return "";
    return origin.host;
  } catch {
    return "";
  }
}

function sourceForHost(host) {
  return QUOTE_SOURCES.find(source => sourceHost(source) === host) || null;
}

function rawPath(value) {
  const match = /^https:\/\/[^/?#]+(\/[^?#]*)?/i.exec(value);
  return match ? (match[1] || "/") : null;
}

function paramsOk(url, spec, required) {
  const keys = [...url.searchParams.keys()];
  if (new Set(keys).size !== keys.length) return false;
  for (const key of keys) {
    const rule = spec[key];
    if (!rule) return false;
    const value = url.searchParams.get(key);
    if (rule === "text") {
      if (!value || value.length > 80 || /[\u0000-\u001f]/.test(value)) return false;
    } else if (rule === "id") {
      if (!/^[1-9][0-9]{0,11}$/.test(value)) return false;
    } else if (rule.startsWith("int:")) {
      const [, lo, hi] = rule.split(":").map(Number);
      if (!/^\d{1,3}$/.test(value) || Number(value) < lo || Number(value) > hi) return false;
    } else if (value !== rule) {
      return false;
    }
  }
  const must = required || Object.keys(spec).filter(key => spec[key] === "text");
  return must.every(key => url.searchParams.has(key));
}

/* Exact allowlist for the outer guard. It does not trust the collector's own checks.
   Allowed: each Woo store's Store API products endpoint with search, per_page, and page;
   for WOO_VARIATION_STORES only, the same endpoint with exactly type=variation, a numeric
   parent, per_page, and page=1 (the guard also checks the parent id was seen in a search answer);
   each Shopify store's /search/suggest.json with q, resources[type]=product, and resources[limit];
   each Shopify store's /products/<handle>.js with no query. Nothing else. */
export function assessCatalogUrl(value) {
  const refuse = {ok: false, reason: "unsupported_source"};
  if (typeof value !== "string" && !(value instanceof URL)) return refuse;
  const raw = String(value);
  if (!raw || raw.length > 2048) return refuse;
  let url;
  try { url = new URL(raw); } catch { return refuse; }
  if (url.protocol !== "https:" || url.username || url.password || url.port !== "" || url.hash || raw.includes("#")) return refuse;
  const source = sourceForHost(url.host);
  if (!source) return refuse;
  const path = rawPath(raw);
  if (path == null || path !== url.pathname || path.includes("%") || path.includes("//") || path.includes("\\")) return refuse;
  if (source.kind === "woo") {
    let endpoint;
    try { endpoint = new URL(source.endpoint); } catch { return refuse; }
    if (endpoint.host !== url.host || url.pathname !== endpoint.pathname) return refuse;
    if (url.searchParams.has("type") || url.searchParams.has("parent")) {
      if (!WOO_VARIATION_STORES.includes(source.id)) return refuse;
      if (!paramsOk(url, WOO_VARIATION_PARAMS, ["type", "parent"])) return refuse;
      return {ok: true, url: url.toString(), host: url.host, store: source.id, kind: "variation", parent: url.searchParams.get("parent")};
    }
    if (!paramsOk(url, WOO_PARAMS)) return refuse;
    return {ok: true, url: url.toString(), host: url.host, store: source.id, kind: "search"};
  }
  if (source.kind === "shopify") {
    if (url.pathname === "/search/suggest.json") {
      if (!paramsOk(url, SUGGEST_PARAMS)) return refuse;
      return {ok: true, url: url.toString(), host: url.host, store: source.id, kind: "search"};
    }
    const detail = /^\/products\/([^/]+)\.js$/.exec(url.pathname);
    if (detail && HANDLE.test(detail[1]) && url.search === "") {
      return {ok: true, url: url.toString(), host: url.host, store: source.id, kind: "detail"};
    }
  }
  return refuse;
}

/* Listing links shown to staff (product pages). Only the configured store hosts over plain HTTPS.
   These are never fetched by the Edge Function. */
export function assessListingUrl(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { return {ok: false}; }
  if (url.protocol !== "https:" || url.username || url.password || url.port !== "") return {ok: false};
  return sourceForHost(url.host) ? {ok: true, url: url.toString()} : {ok: false};
}

export function corsHeaders(origin, allowedOrigins) {
  const allowed = Array.isArray(allowedOrigins) ? allowedOrigins : DEFAULT_ALLOWED_ORIGINS;
  const headers = {
    "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-max-age": "600",
    "vary": "Origin"
  };
  if (origin && allowed.includes(origin)) headers["access-control-allow-origin"] = origin;
  return headers;
}

function json(status, body, cors, extra) {
  return new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({"content-type": "application/json", "cache-control": "no-store"}, cors || {}, extra || {})
  });
}

function emptyReport() {
  return {
    observations: [],
    errors: [],
    skipped: [],
    checked: [],
    unmatched: [],
    candidates: [],
    coverage: null,
    recommendations: null,
    requests: 0,
    written: false,
    pricesChanged: 0,
    automationEnabled: false,
    writesEnabled: false,
    schedulerEnabled: false
  };
}

function refused(status, error, cors, extra) {
  return json(status, Object.assign({error}, emptyReport()), cors, extra);
}

function bearer(request) {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  return match ? match[1] : "";
}

function jwtShape(token) {
  return typeof token === "string" && token.length < 8192 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token);
}

/* Only used to key the cooldown after the staff check passed. Never used for authorization. */
function callerKey(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(part + "===".slice((part.length + 3) % 4)));
    if (claims && typeof claims.sub === "string" && claims.sub) return "sub:" + claims.sub.slice(0, 80);
  } catch { /* fall through */ }
  return "token:" + token.slice(-24);
}

/* The cooldown lives in this instance's memory only. Supabase may run several instances of the
   function, and a request that reaches another instance has no record of the last check. A
   cooldown shared across instances needs shared storage, which this read-only function does not
   have by design. The random id below lets a caller see which instance answered. */
const defaultLimiter = new Map();
export const INSTANCE_ID = randomId();

function randomId() {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function cooldownInfo(windowMs, extra) {
  return Object.assign({instance: INSTANCE_ID, scope: "instance", windowMs, startsAt: "check_end"}, extra || {});
}

/* While a check runs, its entry is held in the future (a lease), so a second check cannot start
   beside it however long the first takes. The lease is bounded, so a check that dies without
   finishing cannot lock its caller out for good. When the check ends, the entry becomes its end
   time and the normal window follows. */
export const RUN_LEASE_MS = 180000;

function cooldown(limiter, key, nowMs, windowMs) {
  for (const [name, at] of limiter) if (nowMs - at > windowMs * 4) limiter.delete(name);
  const last = limiter.get(key);
  if (last != null && last > nowMs) return {wait: Math.ceil(windowMs / 1000), running: true};
  if (last != null && nowMs - last < windowMs) return {wait: Math.ceil((windowMs - (nowMs - last)) / 1000), running: false};
  limiter.set(key, nowMs + RUN_LEASE_MS);
  return null;
}

async function readBody(request, limit) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > limit) return {tooLarge: true};
  if (!request.body) return {text: ""};
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      try { await reader.cancel(); } catch { /* ignore */ }
      return {tooLarge: true};
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return {text: new TextDecoder().decode(bytes)};
}

export function cleanQueries(input) {
  const rows = Array.isArray(input) ? input : [];
  const out = [];
  const seen = new Set();
  for (const item of rows) {
    const text = String(item && item.text || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!text || seen.has(text.toLowerCase())) continue;
    const kind = item && item.kind === "accessory" ? "accessory" : "phone";
    // Besides phones, only tablets and laptops are checked.
    if (kind === "accessory" && !isCheckedDevice(accessoryCategory(text))) continue;
    seen.add(text.toLowerCase());
    const brand = item && item.brand ? String(item.brand).toLowerCase().slice(0, 40) : null;
    out.push({text, brand, kind});
    if (out.length >= MAX_MODELS) break;
  }
  return out;
}

function cleanSpec(value) {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.slice(0, 40);
  return null;
}

export function cleanCatalog(input) {
  const rows = Array.isArray(input) ? input.slice(0, MAX_CATALOG_ROWS) : [];
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const specs = {};
    const raw = row.specs && typeof row.specs === "object" ? row.specs : {};
    for (const key of SPEC_KEYS) specs[key] = cleanSpec(raw[key]);
    const acc = row.kind === "acc";
    if (acc) {
      for (const key of ACC_SPEC_KEYS) specs[key] = cleanSpec(raw[key]);
      specs.listing = "accessory";
      // Besides phones, only tablets and laptops are compared. Any other accessory is dropped here.
      if (!isCheckedDevice(specs.category)) continue;
      specs.generic = specs.generic === true;
    }
    const sku = String(row.sku || "").slice(0, 80);
    const title = String(row.title || "").slice(0, 120);
    if (!sku || !title) continue;
    out.push({
      sku,
      kind: acc ? "acc" : (row.kind === "ph" ? "ph" : "phone"),
      title,
      detail: String(row.detail || "").slice(0, 160),
      price: Number(row.price) > 0 ? Number(row.price) : null,
      cost: Number(row.cost) > 0 ? Number(row.cost) : null,
      ref: null,
      specs
    });
  }
  return out;
}

function cleanSettings(input) {
  const source = input && typeof input === "object" ? input : {};
  const margin = source.minMarginPct;
  const lbp = source.lbpPerUsd;
  return {
    automationEnabled: false,
    writesEnabled: false,
    minMarginPct: margin == null || margin === "" || !Number.isFinite(Number(margin)) ? null : Math.min(90, Math.max(0, Number(margin))),
    lbpPerUsd: Number(lbp) > 0 ? Number(lbp) : null,
    lbpRateVerified: source.lbpRateVerified === true,
    productAuto: {},
    appliedKeys: []
  };
}

function unmatchedRows(evaluated) {
  const out = [];
  for (const row of (evaluated && evaluated.proposals) || []) {
    if (row.confidence === "high") continue;
    const reasons = Array.isArray(row.reasons) && row.reasons.length ? row.reasons.join(", ") : "";
    out.push({
      sku: row.sku,
      title: row.title,
      detail: row.detail || "",
      store: row.reviewStore || "",
      url: safeListingUrl(row.reviewUrl || ""),
      reason: row.explanation || reasons || row.block || "No exact match."
    });
  }
  return out;
}

/* A simulated recommendation stays actionable only when the review list shows an exact verified
   match for that product (same evidence, plus the stricter store-link check). Anything else is
   held with no target, so an unverified listing can never reach staff as price advice. */
export function holdUnverifiedRecommendations(recommendations, candidateRows) {
  const exact = new Set((candidateRows || []).filter(row => row && Array.isArray(row.exact) && row.exact.length).map(row => row.sku));
  for (const row of (recommendations && recommendations.rows) || []) {
    if (exact.has(row.sku)) continue;
    if (row.eligible === true || row.target != null) {
      row.eligible = false;
      row.eligibility = "Needs verification";
      row.reason = "no exact verified listing in the review list";
    }
    row.target = null;
    row.difference = null;
    row.margin = null;
    row.profit = null;
  }
  return recommendations;
}

function guardError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

/* Outer guard around every outbound request. It counts every real attempt (retries and
   detail reads included), strips credentials, refuses redirects, and records the outcome
   per store for the coverage report. */
export function guardedFetch(fetchImpl, budget) {
  return async (url, init) => {
    const checked = assessCatalogUrl(url);
    if (!checked.ok) {
      budget.refused.push({url: String(url || "").slice(0, 200), reason: checked.reason});
      throw guardError(checked.reason);
    }
    if (checked.kind === "variation" && !(budget.wooParents && budget.wooParents.has(checked.store + ":" + checked.parent))) {
      budget.refused.push({url: String(url || "").slice(0, 200), reason: "unknown_parent"});
      throw guardError("unknown_parent");
    }
    if (budget.used >= budget.max) throw guardError("request cap");
    budget.used += 1;
    const attempt = {store: checked.store, kind: checked.kind, status: null, json: false, error: ""};
    budget.attempts.push(attempt);
    const headers = new Headers(init && init.headers || {});
    for (const name of ["authorization", "apikey", "cookie", "x-connectify-market-scheduler"]) headers.delete(name);
    let response;
    try {
      response = await fetchImpl(checked.url, Object.assign({}, init, {redirect: "manual", credentials: "omit", headers}));
    } catch (error) {
      attempt.error = error && error.name === "AbortError" ? "timeout" : "network";
      throw error;
    }
    attempt.status = response.status;
    const type = String(response.headers.get("content-type") || "").toLowerCase();
    attempt.json = type.includes("json") || type.includes("javascript");
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      attempt.error = "redirect_blocked";
      throw guardError("blocked");
    }
    if (checked.kind === "search" && WOO_VARIATION_STORES.includes(checked.store) && response.status === 200 && attempt.json) {
      await rememberWooParents(response, checked.store, budget);
    }
    return response;
  };
}

/* Records the variable-product ids a Woo store's own search answer listed. A variation read
   for any other id is refused before it is sent. Reads a copy; the caller gets the original. */
async function rememberWooParents(response, store, budget) {
  if (!budget.wooParents) budget.wooParents = new Set();
  let rows;
  try {
    const text = await response.clone().text();
    if (text.length > 2000000) return;
    rows = JSON.parse(text);
  } catch {
    return;
  }
  if (!Array.isArray(rows)) return;
  for (const row of rows.slice(0, 20)) {
    if (!row || typeof row !== "object" || row.type !== "variable") continue;
    const id = typeof row.id === "number" && Number.isInteger(row.id) ? String(row.id) : (typeof row.id === "string" ? row.id : "");
    if (/^[1-9][0-9]{0,11}$/.test(id)) budget.wooParents.add(store + ":" + id);
  }
}

function storeStatus(source, pairs, budget) {
  const mine = pairs.filter(pair => pair.source.id === source.id);
  const attempts = budget.attempts.filter(item => item.store === source.id);
  const entry = {id: source.id, name: source.name, status: "not_reached", requests: attempts.length, observations: 0, reason: ""};
  if (!mine.length) return Object.assign(entry, {status: "not_requested", reason: "no matching model"});
  if (mine.every(pair => pair.skip)) return Object.assign(entry, {status: "skipped", reason: mine[0].skip});
  entry.observations = mine.reduce((sum, pair) => sum + pair.observations, 0);
  if (!attempts.length) return Object.assign(entry, {reason: "request budget used before this store was reached"});
  if (attempts.some(item => item.status >= 200 && item.status < 300 && item.json)) return Object.assign(entry, {status: "checked"});
  const blocked = attempts.find(item => item.error === "redirect_blocked" || item.status === 401 || item.status === 403 || item.status === 429 || item.status === 202 || (item.status >= 200 && item.status < 300 && !item.json));
  if (blocked) {
    return Object.assign(entry, {
      status: "blocked",
      reason: blocked.error === "redirect_blocked" ? "redirect refused" : (blocked.status >= 200 && blocked.status < 300 ? "answered with a non-catalog page" : "HTTP " + blocked.status)
    });
  }
  const last = attempts[attempts.length - 1];
  return Object.assign(entry, {status: "failed", reason: last.error || (last.status ? "HTTP " + last.status : "failed")});
}

/* The exact model a query is about: the one model id every catalog row with that title
   states, else the model the title itself names. Nothing else is guessed. */
export function queryFocus(query, catalog) {
  // Accessories get no detail reads: their relevance cannot be proven from a phone model.
  if (query && query.kind === "accessory") return null;
  if (query && query.focus && typeof query.focus === "object" && typeof query.focus.model === "string" && /^[a-z0-9-]{1,40}$/.test(query.focus.model)) {
    return {brand: typeof query.focus.brand === "string" ? query.focus.brand.slice(0, 40) : null, model: query.focus.model};
  }
  const models = new Set();
  let brand = query.brand || null;
  for (const row of catalog || []) {
    if (!row || row.title !== query.text || !row.specs || !row.specs.model) continue;
    models.add(String(row.specs.model).toLowerCase());
    if (!brand && row.specs.brand) brand = String(row.specs.brand).toLowerCase();
  }
  if (models.size === 1) return {brand, model: [...models][0]};
  if (models.size > 1) return null;
  const named = modelIdentity(query.text);
  return named.model ? {brand: brand || named.brand, model: named.model} : null;
}

/* One bounded coverage call per store/model pair. Each pair gets a fair share of what is
   left of the shared budget, so later stores are still reached. Inside its share a pair may
   spend up to MAX_DETAIL_READS_PER_PAIR detail reads, only on listings of the exact model. */
export async function fairCoverage(queries, fetchImpl, budget, options) {
  const pairs = [];
  for (const query of queries) {
    for (const source of QUOTE_SOURCES) {
      const skip = source.brandAllow && (!query.brand || !source.brandAllow.includes(query.brand)) ? "brand_not_sold" : "";
      pairs.push({source, query, skip, observations: 0});
    }
  }
  const active = pairs.filter(pair => !pair.skip);
  const merged = {observations: [], errors: [], skipped: [], checked: []};
  for (const pair of pairs) {
    if (pair.skip) merged.skipped.push({store: pair.source.name, storeId: pair.source.id, query: pair.query.text, reason: pair.skip});
  }
  for (let index = 0; index < active.length; index++) {
    const pair = active[index];
    const left = budget.max - budget.used;
    const share = Math.floor(left / (active.length - index));
    if (share < 1) {
      merged.skipped.push({store: pair.source.name, storeId: pair.source.id, query: pair.query.text, reason: "request_cap"});
      continue;
    }
    const focus = queryFocus(pair.query, options.catalog) || {brand: null, model: null};
    const result = await runCoverage({
      sources: [pair.source],
      queries: [pair.query],
      pairs: [{store: pair.source.id, query: pair.query.text}],
      fetchImpl,
      checkedAt: options.checkedAt,
      perPage: 10,
      maxPages: 1,
      delayMs: 0,
      timeoutMs: options.timeoutMs,
      retries: 1,
      retryBlocked: false,
      focus,
      detailLimit: focus.model ? Math.max(0, Math.min(MAX_DETAIL_READS_PER_PAIR, share - 1)) : 0,
      wooVariations: WOO_VARIATION_STORES.includes(pair.source.id),
      maxRequests: share,
      sleep: options.sleep
    });
    const rows = Array.isArray(result.observations) ? result.observations : [];
    pair.observations = rows.filter(row => row && row.price != null && !row.error).length;
    pair.listings = rows.length;
    merged.observations.push(...rows);
    merged.errors.push(...(result.errors || []));
    merged.skipped.push(...(result.skipped || []));
    merged.checked.push(...(result.checked || []));
  }
  return {pairs, merged};
}

export async function handleManualQuotes(request, deps) {
  const options = deps || {};
  const origin = request && request.headers ? request.headers.get("origin") || "" : "";
  const cors = corsHeaders(origin, options.allowedOrigins);
  if (origin && !cors["access-control-allow-origin"]) return refused(403, "Origin not allowed", cors);
  if (!request || request.method === "OPTIONS") return new Response(null, {status: 204, headers: cors});
  if (request.method !== "POST") return refused(405, "POST only", cors);
  const type = String(request.headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("application/json")) return refused(415, "JSON only", cors);
  const token = bearer(request);
  if (!jwtShape(token)) return refused(401, "Sign in required", cors);
  if (typeof options.verifyStaff !== "function") return refused(401, "Sign in required", cors);
  let staff;
  try {
    staff = await options.verifyStaff(token);
  } catch {
    staff = "unavailable";
  }
  if (!STAFF_STATES.has(staff)) staff = false;
  if (staff === "invalid") return refused(401, "Sign in required", cors);
  if (staff === "unavailable") return refused(503, "Staff check unavailable. Try again shortly.", cors);
  if (staff !== true) return refused(403, "Staff only", cors);

  let body;
  try {
    body = await readBody(request, MAX_BODY_BYTES);
  } catch {
    return refused(400, "invalid request", cors);
  }
  if (body.tooLarge) return refused(413, "Request too large", cors);
  let payload;
  try {
    payload = body.text ? JSON.parse(body.text) : {};
  } catch {
    return refused(400, "invalid request", cors);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return refused(400, "invalid request", cors);
  for (const key of Object.keys(payload)) {
    if (!PAYLOAD_KEYS.has(key)) return refused(400, "invalid request", cors);
  }
  if (Array.isArray(payload.catalog) && payload.catalog.length > MAX_CATALOG_ROWS) return refused(413, "Too many catalog rows", cors);
  const queries = cleanQueries(payload.queries);
  if (!queries.length) return refused(400, "no queries", cors);

  const clock = typeof options.nowMs === "function" ? options.nowMs : Date.now;
  const limiter = options.limiter || defaultLimiter;
  const caller = callerKey(token);
  const windowMs = options.cooldownMs == null ? COOLDOWN_MS : options.cooldownMs;
  const receivedMs = clock();
  const held = cooldown(limiter, caller, receivedMs, windowMs);
  if (held) {
    const message = held.running ? "A competitor check is still running. Try again when it finishes." : "Please wait " + held.wait + " seconds before the next check.";
    return json(429, Object.assign({error: message}, emptyReport(), {cooldown: cooldownInfo(windowMs, {retryAfterSeconds: held.wait, running: held.running})}), cors, {"retry-after": String(held.wait)});
  }
  // The window restarts when this check ends (success or failure), so a long check cannot use
  // up its own cooldown. The lease set above blocks a second check while this one runs.
  const endWindow = () => {
    const endMs = clock();
    limiter.set(caller, endMs);
    return endMs - receivedMs;
  };

  const catalog = cleanCatalog(payload.catalog);
  const settings = cleanSettings(payload.settings);
  const now = typeof options.now === "function" ? options.now() : new Date().toISOString();
  const budget = {used: 0, max: MAX_CATALOG_REQUESTS, attempts: [], refused: [], wooParents: new Set()};
  const fetchImpl = guardedFetch(options.fetchImpl || fetch, budget);
  let coverage;
  try {
    coverage = await fairCoverage(queries, fetchImpl, budget, {
      catalog,
      checkedAt: now,
      timeoutMs: options.timeoutMs || REQUEST_TIMEOUT_MS,
      sleep: options.sleep || (async () => {})
    });
  } catch {
    endWindow();
    return refused(502, "Competitor check failed", cors);
  }
  const observations = coverage.merged.observations;
  const evaluated = evaluate(catalog, observations, settings, observations);
  const recommendations = simulatePrices({catalog, observations, settings, facts: {}, history: observations, now});
  const candidates = reviewCandidates(catalog, observations, settings, {now, recommendations: recommendations.rows});
  holdUnverifiedRecommendations(recommendations, candidates.rows);
  const durationMs = endWindow();
  return json(200, {
    checkedAt: now,
    cooldown: cooldownInfo(windowMs, {durationMs}),
    models: queries.map(query => query.text),
    requests: budget.used,
    requestCap: MAX_CATALOG_REQUESTS,
    coverage: {
      stores: QUOTE_SOURCES.map(source => Object.assign(storeStatus(source, coverage.pairs, budget), storeSummary(source, coverage.pairs, coverage.merged, candidates))),
      requestsUsed: budget.used,
      requestCap: MAX_CATALOG_REQUESTS
    },
    observations,
    errors: coverage.merged.errors,
    skipped: coverage.merged.skipped,
    checked: coverage.merged.checked,
    unmatched: unmatchedRows(evaluated),
    candidates: candidates.rows,
    recommendations,
    written: false,
    pricesChanged: 0,
    automationEnabled: false,
    writesEnabled: false,
    schedulerEnabled: false
  }, cors);
}
