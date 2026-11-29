/* Browser-side helpers for the read-only competitor check.
   Pure functions: no DOM, no network, no database. admin.js wires them to the page. */
import {COOLDOWN_MS, MAX_BODY_BYTES, MAX_CATALOG_ROWS, MAX_MODELS} from "../supabase/functions/_shared/market-quotes.mjs";

export {COOLDOWN_MS, MAX_BODY_BYTES, MAX_CATALOG_ROWS, MAX_MODELS};

const SPEC_KEYS = ["brand", "model", "storage", "ram", "condition", "sim", "color", "warrantyYears", "warrantyProvider", "region", "activation"];
const ACC_SPEC_KEYS = ["listing", "category", "generic", "watts", "connector", "lengthM", "sizeMm", "capacityMah", "fits", "chip", "ramGb", "screenIn", "year"];
/* Picker values for the two rotations. */
export const ROTATE_PHONES = "";
export const ROTATE_ACCESSORIES = "__accessories";

function byteLength(text) {
  return new TextEncoder().encode(text).length;
}

/* Only phone rows the shop can actually sell right now. */
export function availablePhoneItems(items) {
  return (Array.isArray(items) ? items : []).filter(item =>
    item && (item.kind === "phone" || item.kind === "ph") && item.available === true && String(item.title || "").trim());
}

/* Accessories the shop can sell right now. admin.js gives each one a search phrase. */
export function availableAccessoryItems(items) {
  return (Array.isArray(items) ? items : []).filter(item =>
    item && item.kind === "acc" && item.available === true && String(item.search || item.title || "").trim());
}

function queryText(item) {
  return String(item.kind === "acc" ? (item.search || item.title) : item.title).replace(/\s+/g, " ").trim().slice(0, 80);
}

/* Distinct things to search for, in shop order, each with the brand the inventory states
   (never guessed). Phones first (one per model), then accessories (one per search phrase:
   several products, such as all iPhone 17 Pro Max cases, share one search). */
export function quoteModels(items) {
  const seen = new Map();
  const add = (item, kind) => {
    const text = queryText(item);
    if (!text || seen.has(text)) return;
    const brand = item.specs && item.specs.brand && item.specs.generic !== true ? String(item.specs.brand).toLowerCase() : null;
    seen.set(text, {text, brand, kind});
  };
  for (const item of availablePhoneItems(items)) add(item, "phone");
  for (const item of availableAccessoryItems(items)) add(item, "accessory");
  return [...seen.values()];
}

function compactRow(item) {
  const specs = {};
  const raw = item.specs || {};
  const acc = item.kind === "acc";
  for (const key of acc ? SPEC_KEYS.concat(ACC_SPEC_KEYS) : SPEC_KEYS) specs[key] = raw[key] == null || raw[key] === "" ? null : raw[key];
  return {
    sku: String(item.sku),
    kind: acc ? "acc" : (item.kind === "ph" ? "ph" : "phone"),
    title: String(item.title),
    detail: String(item.detail || ""),
    price: Number(item.price) > 0 ? Number(item.price) : null,
    cost: Number(item.cost) > 0 ? Number(item.cost) : null,
    specs
  };
}

/* Pick at most MAX_MODELS models: the staff choice, or the next ones in rotation.
   Send only the available variants of those models, with the fields matching and the
   margin check need. Missing specifications stay null. */
export function buildManualRequest(items, options) {
  const opts = options || {};
  const everything = quoteModels(items);
  const accessories = opts.selection === ROTATE_ACCESSORIES;
  // A rotation covers one kind: phones (the default) or accessories.
  const picked = opts.selection && !accessories ? everything.find(model => model.text === opts.selection) : null;
  const models = picked ? everything : everything.filter(model => model.kind === (accessories ? "accessory" : "phone"));
  if (!models.length) return {ok: false, reason: accessories ? "no_accessories" : "no_models", models: [], nextCursor: 0};
  let chosen;
  let nextCursor = Number.isInteger(opts.cursor) && opts.cursor >= 0 ? opts.cursor % models.length : 0;
  if (picked) {
    chosen = [picked];
  } else {
    chosen = [];
    for (let step = 0; step < Math.min(MAX_MODELS, models.length); step++) chosen.push(models[(nextCursor + step) % models.length]);
    nextCursor = (nextCursor + chosen.length) % models.length;
  }
  const titles = new Set(chosen.map(model => model.text));
  const catalog = availablePhoneItems(items).concat(availableAccessoryItems(items))
    .filter(item => titles.has(queryText(item))).map(compactRow).slice(0, MAX_CATALOG_ROWS);
  const settings = opts.settings || {};
  const body = {
    queries: chosen.map(model => ({text: model.text, brand: model.brand, kind: model.kind === "accessory" ? "accessory" : "phone"})),
    catalog,
    settings: {
      minMarginPct: settings.minMarginPct == null ? null : settings.minMarginPct,
      lbpPerUsd: settings.lbpPerUsd == null ? null : settings.lbpPerUsd,
      lbpRateVerified: settings.lbpRateVerified === true,
      automationEnabled: false,
      writesEnabled: false
    }
  };
  const bytes = byteLength(JSON.stringify(body));
  if (bytes > MAX_BODY_BYTES) return {ok: false, reason: "too_large", bytes, models: chosen.map(model => model.text), nextCursor};
  return {ok: true, body, bytes, models: chosen.map(model => model.text), nextCursor};
}

const STORE_STATUS = new Set(["checked", "blocked", "failed", "skipped", "not_reached", "not_requested"]);

/* A response is only shown when it proves it is a fresh read-only report. */
export function validateReport(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "The competitor check sent back an unreadable answer.";
  if (data.written !== false || data.pricesChanged !== 0 || data.automationEnabled !== false || data.writesEnabled !== false || data.schedulerEnabled !== false) {
    return "The competitor check answer did not confirm it was read-only, so it was not shown.";
  }
  if (typeof data.checkedAt !== "string" || !data.checkedAt) return "The competitor check answer had no check time, so it was not shown.";
  for (const key of ["observations", "errors", "skipped", "checked", "unmatched"]) {
    if (!Array.isArray(data[key])) return "The competitor check sent back an incomplete answer.";
  }
  if (!data.recommendations || !Array.isArray(data.recommendations.rows)) return "The competitor check sent back no recommendation list.";
  if (!data.coverage || !Array.isArray(data.coverage.stores) || !data.coverage.stores.every(row => row && STORE_STATUS.has(row.status))) {
    return "The competitor check sent back no store coverage report.";
  }
  const candidateProblem = candidateSchemaProblem(data.candidates, data.recommendations.rows);
  if (candidateProblem) return "The competitor check answer failed the review-list check (" + candidateProblem + "), so it was not shown.";
  return "";
}

/* ---- Task 4I review-list schema. Required: an answer without it (Task 4H) is refused. ---- */

const REVIEW_FIELDS = new Set(["storage", "color", "sim", "condition", "warrantyYears", "warrantyProvider", "region", "activation",
  "model", "watts", "connector", "lengthM", "sizeMm", "capacityMah", "fits", "chip", "ramGb", "screenIn", "year"]);
const TIERS = ["exact", "possible", "rejected"];
const OUTCOMES = new Set(["exact", "review", "none"]);
const STOCKS = new Set(["in_stock", "out_of_stock", "not_stated"]);
const PRICE_KINDS = new Set(["variant", "listed_range", "none"]);
/* Keys that would turn a listing into price advice. No candidate may carry any of them. */
export const PRICE_ADVICE_KEYS = Object.freeze(["target", "calculatedTarget", "undercut", "recommended", "recommendation", "competitor", "margin", "profit", "difference", "rate", "eligible"]);

const isText = value => typeof value === "string";
const isPrice = value => value === null || (typeof value === "number" && Number.isFinite(value) && value > 0);

function fieldRows(rows, needValue) {
  return Array.isArray(rows) && rows.every(row => row && typeof row === "object" && REVIEW_FIELDS.has(row.field) && (!needValue || "value" in row));
}

function candidateProblem(item, tier) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return "a listing is not an object";
  for (const key of PRICE_ADVICE_KEYS) if (key in item) return "a " + tier + " listing carries " + key;
  if (item.tier !== tier) return "a listing sits in the wrong tier";
  for (const key of ["store", "storeId", "name", "currency", "priceNote", "url", "checkedAt", "reason"]) if (!isText(item[key])) return "a listing has no " + key;
  if (!item.reason.trim()) return "a listing has no reason";
  if (!isPrice(item.price)) return "a listing price is not a number";
  if (!PRICE_KINDS.has(item.priceKind) || !STOCKS.has(item.stock)) return "a listing has an unknown price kind or stock state";
  if (item.listed !== null && item.listed !== undefined && !(item.listed && typeof item.listed === "object" && isPrice(item.listed.min) && isPrice(item.listed.max))) return "a listed range is malformed";
  if (!fieldRows(item.verified, true) || !fieldRows(item.stated, true) || !fieldRows(item.conflicts, false)) return "a listing has malformed detail rows";
  if (!Array.isArray(item.missing) || !item.missing.every(field => REVIEW_FIELDS.has(field))) return "a listing has malformed missing fields";
  if (!Array.isArray(item.ours) || !item.ours.every(field => REVIEW_FIELDS.has(field))) return "a listing has malformed record gaps";
  if (tier === "exact") {
    if (!(item.price > 0) || item.stock !== "in_stock" || !item.url || item.conflicts.length || item.missing.length || item.priceNote !== "Verified listing price") return "an exact listing lacks its evidence";
  } else if (item.priceNote === "Verified listing price") {
    return "an unverified listing is labelled as a verified price";
  }
  return "";
}

/* Returns "" when the list is complete and consistent, else a short reason. A product may only
   have an actionable recommendation when the same answer shows an exact verified match for it. */
export function candidateSchemaProblem(candidates, recommendationRows) {
  if (!Array.isArray(candidates)) return "no review list";
  const bySku = new Map();
  for (const row of candidates) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return "a product entry is not an object";
    if (!isText(row.sku) || !row.sku || !isText(row.title) || !isText(row.summary)) return "a product entry has no sku, title, or summary";
    if (!OUTCOMES.has(row.outcome)) return "a product entry has an unknown outcome";
    if (!TIERS.every(tier => Array.isArray(row[tier]))) return "a product entry is missing a tier list";
    if (!row.more || typeof row.more !== "object" || !TIERS.every(tier => Number.isInteger(row.more[tier]) && row.more[tier] >= 0)) return "a product entry has no hidden-listing counts";
    const expected = row.exact.length ? "exact" : (row.possible.length ? "review" : "none");
    if (row.outcome !== expected) return "a product outcome does not match its listings";
    for (const tier of TIERS) {
      for (const item of row[tier]) {
        const problem = candidateProblem(item, tier);
        if (problem) return problem;
      }
    }
    if (bySku.has(row.sku)) return "a product appears twice";
    bySku.set(row.sku, row);
  }
  for (const rec of Array.isArray(recommendationRows) ? recommendationRows : []) {
    if (!rec || typeof rec !== "object") return "a recommendation row is not an object";
    const entry = bySku.get(rec.sku);
    if (!entry) return "a recommended product has no review entry";
    const actionable = rec.eligible === true || (rec.target != null && rec.target !== "");
    if (actionable && !entry.exact.length) return "a product has a price recommendation without an exact verified match";
  }
  return "";
}

/* Plain-language message for a failed call. Status and body come from the Edge Function. */
export function describeFailure(input) {
  const info = input || {};
  const status = Number(info.status) || 0;
  const said = info.body && typeof info.body.error === "string" ? info.body.error.slice(0, 160) : "";
  if (info.timeout) return "The competitor check took too long and was stopped. Try again.";
  if (status === 401) return "Your staff sign-in has expired. Sign in again and retry.";
  if (status === 403) return said === "Origin not allowed" ? "This admin address is not allowed to run the competitor check." : "Only staff can run the competitor check.";
  if (status === 413) return "The check request was too large and was refused.";
  if (status === 429) return said || "Please wait a little before the next check.";
  if (status === 404) return "The competitor check service is not deployed yet.";
  if (status === 503) return said || "The staff check is unavailable right now. Try again shortly.";
  if (status >= 500) return "The competitor check service failed. Try again.";
  if (status >= 400) return said || "The competitor check request was refused.";
  if (info.network) return "The competitor check could not be reached. Check the connection and try again.";
  return said || (info.message ? String(info.message).slice(0, 160) : "The competitor check failed.");
}

export const STATUS_LABEL = {
  checked: "Checked",
  blocked: "Blocked",
  failed: "Failed",
  skipped: "Skipped",
  not_reached: "Not reached",
  not_requested: "Not requested"
};

/* ---- Task 4I: store coverage lines and manual-review candidates (pure HTML strings) ---- */

export function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"'`]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;", "`": "&#96;"}[c]));
}

/* Only https links to a configured competitor host, re-checked in the browser. */
export function reviewLink(value, hosts) {
  let url;
  try { url = new URL(String(value || "").trim()); } catch { return ""; }
  if (url.protocol !== "https:" || url.username || url.password || url.port !== "" || url.hash) return "";
  if (!Array.isArray(hosts) || !hosts.includes(url.host)) return "";
  return url.toString();
}

export const FIELD_LABEL = {
  storage: "Storage", color: "Colour", sim: "SIM", condition: "Condition", warrantyYears: "Warranty",
  warrantyProvider: "Warranty provider", region: "Region", activation: "Activation",
  model: "Model", watts: "Wattage", connector: "Connector", lengthM: "Length", sizeMm: "Size", capacityMah: "Capacity", fits: "Fits",
  chip: "Chip", ramGb: "Memory", screenIn: "Screen", year: "Year"
};

const CONNECTOR_LABEL = {"c-c": "USB-C to USB-C", "c-lightning": "USB-C to Lightning", "a-lightning": "USB-A to Lightning", "a-c": "USB-A to USB-C", "c-micro": "USB-C to Micro-USB", "a-micro": "USB-A to Micro-USB", c: "USB-C", lightning: "Lightning", micro: "Micro-USB", magsafe: "MagSafe"};

export function fieldValue(field, value) {
  if (value == null || value === "") return "—";
  if (field === "storage") {
    const gb = Number(value);
    if (!Number.isFinite(gb)) return String(value);
    return gb >= 1024 && gb % 1024 === 0 ? gb / 1024 + " TB" : gb + " GB";
  }
  if (field === "sim") return {psim: "Nano-SIM + eSIM", esim: "eSIM only", dual: "Dual SIM"}[value] || String(value);
  if (field === "warrantyYears") return Number(value) === 0 ? "None" : value + (Number(value) === 1 ? " year" : " years");
  if (field === "activation") return {active: "Activated", inactive: "Not activated"}[value] || String(value);
  if (field === "condition") return {new: "New", open: "Open box", likenew: "Like new", used: "Used", refurb: "Refurbished"}[value] || String(value);
  if (field === "warrantyProvider") return {apple: "Apple", samsung: "Samsung", seller: "Seller/store", international: "International", local: "Local"}[value] || String(value);
  if (field === "region") return String(value).toUpperCase();
  if (field === "color") return String(value).replace(/\b\w/g, c => c.toUpperCase());
  if (field === "watts") return value + "W";
  if (field === "lengthM") return Number(value) < 1 ? Math.round(Number(value) * 100) + " cm" : value + " m";
  if (field === "sizeMm") return value + " mm";
  if (field === "capacityMah") return Number(value).toLocaleString("en-US") + " mAh";
  if (field === "connector") return CONNECTOR_LABEL[value] || String(value);
  if (field === "ramGb") return value + " GB";
  if (field === "screenIn") return value + "\u2033";
  if (field === "chip") return /^i\d$/.test(String(value)) ? "Core " + value : String(value).replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
  if (field === "model" || field === "fits") {
    return String(value).replace(/-/g, " ").replace(/(\d+)(promax|pro|plus|ultra|fe|edge|e)\b/g, "$1 $2").replace(/\bpromax\b/g, "pro max")
      .replace(/\b\w/g, c => c.toUpperCase()).replace(/\bAirpods\b/g, "AirPods").replace(/\bEarpods\b/g, "EarPods").replace(/\bIpad/g, "iPad").replace(/\bMacbook\b/g, "MacBook").replace(/\bThinkpad\b/g, "ThinkPad").replace(/^(\d)/, "iPhone $1");
  }
  return String(value);
}

export function priceText(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return "—";
  const code = String(currency || "USD").toUpperCase();
  const shown = n.toLocaleString("en-US", {maximumFractionDigits: 2});
  return code === "USD" ? "$" + shown : shown + " " + code;
}

export function whenText(value) {
  const at = Date.parse(value || "");
  if (!Number.isFinite(at)) return "";
  try {
    return new Date(at).toLocaleString("en-US", {month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true});
  } catch {
    return String(value);
  }
}

const TIER_LABEL = {exact: "Exact verified match", possible: "Possible match — manual review", rejected: "Rejected / unusable"};
const TIER_BADGE = {exact: "verified", possible: "review", rejected: "blocked"};
const STOCK_LABEL = {in_stock: "In stock", out_of_stock: "Out of stock", not_stated: "Stock not stated"};

/* An exact tier is only shown as exact when the answer itself carries all of its evidence. */
export function shownTier(candidate, hosts) {
  const tier = candidate && TIER_LABEL[candidate.tier] ? candidate.tier : "rejected";
  if (tier !== "exact") return tier;
  const ok = Number(candidate.price) > 0 && candidate.stock === "in_stock" && reviewLink(candidate.url, hosts)
    && !(candidate.conflicts || []).length && !(candidate.missing || []).length;
  return ok ? "exact" : "possible";
}

function fieldList(rows, withValue) {
  return (Array.isArray(rows) ? rows : []).slice(0, 8).map(row => {
    if (typeof row === "string") return escapeHtml(FIELD_LABEL[row] || row);
    const label = escapeHtml(FIELD_LABEL[row.field] || row.field);
    return withValue ? label + " " + escapeHtml(fieldValue(row.field, row.value)) : label;
  }).join(", ");
}

function candidateHtml(candidate, hosts, index) {
  const tier = shownTier(candidate, hosts);
  const link = reviewLink(candidate.url, hosts);
  const store = escapeHtml(candidate.store || "Store");
  const name = escapeHtml(candidate.name || "Listing");
  let price;
  if (Number(candidate.price) > 0) {
    price = escapeHtml(priceText(candidate.price, candidate.currency));
  } else if (candidate.listed && Number(candidate.listed.min) > 0) {
    const low = priceText(candidate.listed.min, candidate.listed.currency || candidate.currency);
    const high = priceText(candidate.listed.max, candidate.listed.currency || candidate.currency);
    price = escapeHtml(low === high ? "Listed " + low + " for the whole product" : "Listed " + low + "–" + high + " across variants");
  } else {
    price = "No variant price";
  }
  const note = tier === "exact" ? "Verified listing price" : (tier === "possible" ? "Unverified market information — not a verified comparable price" : "Not usable for pricing");
  const conflicts = (Array.isArray(candidate.conflicts) ? candidate.conflicts : []).slice(0, 8)
    .map(row => escapeHtml((FIELD_LABEL[row.field] || row.field) + " (ours " + fieldValue(row.field, row.ours) + ", listing " + fieldValue(row.field, row.theirs) + ")")).join(", ");
  const stated = (Array.isArray(candidate.stated) ? candidate.stated : []);
  const lines = [
    candidate.verified && candidate.verified.length ? "<span>Matches: " + fieldList(candidate.verified, true) + "</span>" : "",
    stated.length ? "<span>Listing states: " + fieldList(stated, true) + "</span>" : "",
    conflicts ? "<span>Conflicts: " + conflicts + "</span>" : "",
    candidate.missing && candidate.missing.length ? "<span>Listing does not state: " + fieldList(candidate.missing) + "</span>" : "",
    candidate.ours && candidate.ours.length ? "<span>Our record does not state: " + fieldList(candidate.ours) + "</span>" : ""
  ].filter(Boolean).join("<br>");
  const when = whenText(candidate.checkedAt);
  const linkHtml = link
    ? `<a class="mkurl" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" aria-label="Open the ${store} listing in a new tab">Open listing</a>`
    : `<span class="mktnote">No safe link</span>`;
  return `<li class="drow mkcand" data-tier="${tier}" data-store="${escapeHtml(candidate.storeId || "")}" aria-label="${escapeHtml(TIER_LABEL[tier])}, ${store}">
    <span class="grow">
      <span class="mkbadge mk-${TIER_BADGE[tier]}">${escapeHtml(TIER_LABEL[tier])}</span> <strong>${store}</strong> · ${linkHtml}
      <br><span class="mkcand-name">${name}</span>
      <br><span>${price}</span> <span class="mktnote">(${note})</span>
      ${lines ? "<br><span class=\"mktnote\">" + lines + "</span>" : ""}
      <br><span class="mktnote">${escapeHtml(STOCK_LABEL[candidate.stock] || "Stock not stated")}${when ? " · checked " + escapeHtml(when) : ""}</span>
      <br><span class="mktnote">${escapeHtml(candidate.reason || "")}</span>
    </span>
  </li>`;
}

/* "missing_condition, missing_region" → "condition not stated, region not stated". */
export function plainReason(text) {
  return String(text || "").replace(/\bmissing_(storage|color|sim|condition|warrantyYears|warrantyProvider|region|activation)\b/g,
    (_, field) => (FIELD_LABEL[field] || field).toLowerCase() + " not stated").replace(/_/g, " ");
}

/* Compact per-SKU review view. SKUs with nothing relevant share one line. */
export function candidatesHtml(rows, hosts, options) {
  const opts = options || {};
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return `<p class="mktnote" id="marketCandidatesNone">No relevant listing was verified.</p>`;
  const maxSkus = opts.maxSkus || 30;
  const withListings = list.filter(row => row && ((row.exact || []).length || (row.possible || []).length || (row.rejected || []).length));
  const empty = list.filter(row => row && !withListings.includes(row));
  const sections = withListings.slice(0, maxSkus).map((row, index) => {
    const id = "mkqSku" + index;
    const shown = (row.exact || []).concat(row.possible || []).map((candidate, n) => candidateHtml(candidate, hosts, n)).join("");
    const rejected = (row.rejected || []).map((candidate, n) => candidateHtml(candidate, hosts, n)).join("");
    const rec = row.recommendation;
    const why = rec && !rec.eligible ? `<br><span class="mktnote">No recommendation: ${escapeHtml(rec.eligibility || "")}${rec.reason ? " — " + escapeHtml(plainReason(rec.reason)) : ""}</span>` : "";
    const more = row.more && (row.more.possible || row.more.exact) ? `<p class="mktnote">${escapeHtml(String((row.more.possible || 0) + (row.more.exact || 0)))} more similar listing(s) not shown.</p>` : "";
    return `<section class="mkq-sku" data-sku="${escapeHtml(row.sku)}" data-outcome="${escapeHtml(row.outcome)}" aria-labelledby="${id}">
      <h4 id="${id}">${escapeHtml(row.title)}${row.detail ? " · " + escapeHtml(row.detail) : ""} · Our price ${escapeHtml(row.current == null ? "—" : priceText(row.current, "USD"))}</h4>
      <p class="mktnote">${escapeHtml(row.summary || "")}${why}</p>
      ${shown ? `<ul class="olist mkcands" aria-label="Closest listings">${shown}</ul>` : `<p class="mktnote">No exact or possible match.</p>`}
      ${more}
      ${rejected ? `<details class="mkdiag"><summary>Rejected or unusable listings (${escapeHtml(String((row.rejected || []).length + ((row.more && row.more.rejected) || 0)))})</summary><ul class="olist">${rejected}</ul></details>` : ""}
    </section>`;
  }).join("");
  const hidden = withListings.length > maxSkus ? `<p class="mktnote">${escapeHtml(String(withListings.length - maxSkus))} more product(s) with listings are not shown.</p>` : "";
  const none = empty.length ? `<p class="mktnote" id="marketCandidatesNone">No relevant listing was verified for: ${empty.slice(0, 20).map(row => escapeHtml(row.title + (row.detail ? " (" + row.detail + ")" : ""))).join("; ")}${empty.length > 20 ? "; …" : ""}.</p>` : "";
  return sections + hidden + none;
}

const COUNT_WORDS = [
  ["listings", "listing", "listings"],
  ["exact", "exact match", "exact matches"],
  ["review", "to review", "to review"],
  ["ambiguous", "unclear variant price", "unclear variant prices"],
  ["otherModels", "other model", "other models"],
  ["accessories", "accessory left out", "accessories left out"]
];

export function storeLinesHtml(stores) {
  return (Array.isArray(stores) ? stores : []).map(row => {
    const counts = COUNT_WORDS
      .filter(([key]) => Number.isFinite(Number(row[key])) && (key === "listings" || Number(row[key]) > 0))
      .map(([key, one, many]) => escapeHtml(String(Number(row[key]))) + " " + (Number(row[key]) === 1 ? one : many));
    const requests = Number(row.requests) || 0;
    return `<li data-store="${escapeHtml(row.id)}" data-status="${escapeHtml(row.status)}"><b>${escapeHtml(row.name)}</b>: ${escapeHtml(STATUS_LABEL[row.status] || row.status)}${row.reason ? " (" + escapeHtml(row.reason) + ")" : ""} · ${escapeHtml(String(requests))} request${requests === 1 ? "" : "s"}${counts.length ? " · " + counts.join(" · ") : ""}</li>`;
  }).join("");
}

export function exactSourcesText(stores) {
  const exact = (Array.isArray(stores) ? stores : []).filter(row => Number(row.exact) > 0).map(row => row.name);
  return exact.length ? "Exact matches came from: " + exact.join(", ") + "." : "No store produced an exact verified match in this check.";
}
