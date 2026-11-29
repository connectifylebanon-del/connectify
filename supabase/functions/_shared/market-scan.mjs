/* Scheduled competitor scan ("scan only"): the logic behind market-check, as pure functions so
   it can be tested without Deno, Supabase, or the network.

   What a scheduled run does:
   - takes the next small batch from the stored scan list (market_query_config.queries),
   - reads competitor catalogs through the same hardened outbound gate as the manual check
     (exact host/path/query allowlist, no redirects followed, no credentials, a hard request
     budget that counts every attempt, a wall-clock deadline),
   - returns observations to be SAVED. It never computes or writes a selling price; price
     suggestions are worked out later in the admin, and changing a price stays a staff action. */
import {fairCoverage, guardedFetch, QUOTE_SOURCES} from "./market-quotes.mjs";
import {accessoryCategory, isCheckedDevice} from "./market-accessories.mjs";

export const SCAN_MAX_REQUESTS = 40;
export const SCAN_DEFAULT_REQUESTS = 24;
export const SCAN_MAX_QUERIES_PER_RUN = 12;
export const SCAN_MAX_LIST = 200;
export const SCAN_DEADLINE_MS = 100000;
export const SCAN_TIMEOUT_MS = 6000;

const KINDS = new Set(["phone", "accessory"]);
const SLUG = /^[a-z0-9][a-z0-9 -]{0,39}$/;

/* The stored scan list, cleaned: text (max 80 chars), optional brand, kind, and an optional
   focus model id for phones. Duplicates and anything malformed are dropped. */
export function cleanScanQueries(input, limit) {
  const max = Math.max(1, Math.min(SCAN_MAX_LIST, Number(limit) || SCAN_MAX_LIST));
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(input) ? input : []) {
    if (!item || typeof item !== "object") continue;
    const text = String(item.text || "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!text || seen.has(text.toLowerCase())) continue;
    const kind = KINDS.has(item.kind) ? item.kind : "phone";
    // Non-phone entries ("accessory" kind, kept for stored lists) must read as a tablet or laptop.
    // Cases, chargers, earbuds, watches and the like are dropped even if an old list has them.
    if (kind === "accessory" && !isCheckedDevice(accessoryCategory(text))) continue;
    seen.add(text.toLowerCase());
    const brand = typeof item.brand === "string" && SLUG.test(item.brand.toLowerCase()) ? item.brand.toLowerCase() : null;
    const query = {text, brand, kind};
    const focus = item.focus && typeof item.focus === "object" ? item.focus : null;
    if (kind === "phone" && focus && typeof focus.model === "string" && /^[a-z0-9-]{1,40}$/.test(focus.model)) {
      query.focus = {brand: typeof focus.brand === "string" && SLUG.test(focus.brand) ? focus.brand : brand, model: focus.model};
    }
    out.push(query);
    if (out.length >= max) break;
  }
  return out;
}

/* The next `size` queries starting at `offset`, wrapping around the list. */
export function selectQueryBatch(queries, size, offset) {
  const list = Array.isArray(queries) ? queries : [];
  if (!list.length) return {batch: [], nextOffset: 0};
  const count = Math.max(1, Math.min(SCAN_MAX_QUERIES_PER_RUN, Number(size) || 4, list.length));
  const start = Math.max(0, Number(offset) || 0) % list.length;
  const batch = [];
  for (let step = 0; step < count; step++) batch.push(list[(start + step) % list.length]);
  return {batch, nextOffset: (start + count) % list.length};
}

/* Refuses every request after the deadline, before it reaches the budget or the network. */
export function deadlineFetch(fetchImpl, deadlineAt, nowMs) {
  const clock = typeof nowMs === "function" ? nowMs : Date.now;
  return async (url, init) => {
    if (clock() >= deadlineAt) {
      const error = new Error("deadline");
      error.code = "deadline";
      throw error;
    }
    return fetchImpl(url, init);
  };
}

/* One bounded scan. `maxRequests` is clamped to SCAN_MAX_REQUESTS; every attempt (retries and
   detail reads included) counts, and nothing is sent after the deadline. */
export async function runScan(options) {
  const opts = options || {};
  const clock = typeof opts.nowMs === "function" ? opts.nowMs : Date.now;
  const max = Math.max(1, Math.min(SCAN_MAX_REQUESTS, Number(opts.maxRequests) || SCAN_DEFAULT_REQUESTS));
  const budget = {used: 0, max, attempts: [], refused: [], wooParents: new Set()};
  const deadlineAt = clock() + (Number(opts.deadlineMs) || SCAN_DEADLINE_MS);
  const fetchImpl = guardedFetch(deadlineFetch(opts.fetchImpl, deadlineAt, clock), budget);
  const checkedAt = opts.checkedAt || new Date(clock()).toISOString();
  const coverage = await fairCoverage(opts.queries || [], fetchImpl, budget, {
    catalog: [],
    checkedAt,
    timeoutMs: Number(opts.timeoutMs) || SCAN_TIMEOUT_MS,
    sleep: opts.sleep
  });
  const stores = QUOTE_SOURCES.map(source => {
    const mine = coverage.pairs.filter(pair => pair.source.id === source.id);
    return {
      id: source.id,
      requests: budget.attempts.filter(attempt => attempt.store === source.id).length,
      listings: mine.reduce((sum, pair) => sum + (Number(pair.listings) || 0), 0),
      blocked: budget.attempts.some(attempt => attempt.store === source.id && (attempt.error === "redirect_blocked" || [401, 403, 429].includes(attempt.status)))
    };
  });
  return {
    checkedAt,
    requests: budget.used,
    requestCap: max,
    observations: coverage.merged.observations,
    errors: coverage.merged.errors,
    skipped: coverage.merged.skipped,
    checked: coverage.merged.checked,
    refused: budget.refused.length,
    stores
  };
}

/* Rows for public.market_observations, in the columns market-check has always written. */
export function observationRows(runId, observations) {
  return (Array.isArray(observations) ? observations : []).map(row => ({
    run_id: runId,
    store: String(row.store || "").slice(0, 80),
    name: String(row.name || "").slice(0, 300),
    price: Number(row.price) > 0 ? Number(row.price) : null,
    currency: row.currency ? String(row.currency).slice(0, 3) : null,
    url: row.url ? String(row.url).slice(0, 600) : null,
    available: typeof row.available === "boolean" ? row.available : null,
    checked_at: row.checkedAt,
    specs: row.specs && typeof row.specs === "object" ? row.specs : {},
    status: String(row.status || "unverified").slice(0, 40),
    error: row.error ? String(row.error).slice(0, 200) : null
  }));
}

/* What the admin stores as the scan list: one entry per in-stock phone model and per accessory
   search phrase, with the brand the inventory states and, for phones, the inventory model id. */
export function scanListFromItems(items) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || item.available !== true) continue;
    const accessory = item.kind === "acc";
    const text = String(accessory ? (item.search || item.title) : item.title || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    const specs = item.specs || {};
    const brand = specs.brand && specs.generic !== true ? String(specs.brand).toLowerCase() : null;
    const entry = {text, brand, kind: accessory ? "accessory" : "phone"};
    if (!accessory && specs.model) entry.focus = {brand, model: String(specs.model).toLowerCase()};
    out.push(entry);
    if (out.length >= SCAN_MAX_LIST) break;
  }
  return cleanScanQueries(out);
}
