/* Manual-review candidates for the read-only competitor check. Pure functions: no network,
   no database. For each Connectify SKU they list the closest listings of the same brand and
   exact model in three tiers:

   - exact:    every required detail is stated and equal, the listing is in stock, priced in a
               supported currency, and its link is a safe product link on the store's own host.
   - possible: same model, but something is missing or unverified. Its price is unverified
               market information only. No target or undercut is ever computed for it.
   - rejected: same model, but a stated detail conflicts, it is out of stock, or the link or
               price cannot be used.

   Listings of other models and accessories are never attached to a SKU; they are only counted.

   Accessories (kind "acc") follow the same tiers with their own details (watts, connector,
   length, size, capacity, fitted phone). A "similar item" (own-brand or a category without a
   product identity, such as cases) can only ever be possible, never exact. */
import {colorFromText, colorKey, listingEvidence, listingKind, matchPair, toUsd} from "./market-engine.mjs";
import {accessoryCategory, isCheckedDevice, accessoryRequired, listingAccessory, sameAccessory, similarOnly} from "./market-accessories.mjs";
import {SOURCES} from "./market-sources.mjs";

export const CANDIDATE_LIMITS = Object.freeze({exact: 3, possible: 3, rejected: 2});

const FIELDS = ["storage", "color", "sim", "condition", "warrantyYears", "warrantyProvider", "region", "activation"];
const IDENTITY_FIELDS = new Set(["storage", "color", "sim"]);
const PHONE_REQUIRED = new Set(FIELDS);
const AMBIGUOUS = new Set(["variant_price_range", "needs_variant", "conflicting_variant"]);
const HANDLE_PATH = /^\/products\/[a-z0-9][a-z0-9-]{0,200}$/i;

const EVIDENCE_TEXT = {
  variant_price_range: "the store lists one price range for all variants, not a price for this variant",
  needs_variant: "the store does not list this variant's own price",
  conflicting_variant: "the variants differ and no single variant price is listed",
  stock_not_stated: "stock is not stated for this variant",
  unverified_stock: "stock is not confirmed",
  preorder: "it is a pre-order",
  missing_price: "no price is listed",
  missing_url: "there is no listing link",
  unsafe_url: "the listing link could not be verified",
  unsafe_link: "the listing link could not be verified",
  missing_store: "the store is unknown",
  missing_checked_at: "the check time is missing",
  unverified_exchange_rate: "the LBP rate is not verified",
  unsupported_currency: "the currency is not supported",
  out_of_stock: "it is out of stock",
  untrusted_url: "the listing link could not be verified"
};

const FIELD_TEXT = {
  storage: "storage", color: "colour", sim: "SIM", condition: "condition", warrantyYears: "warranty length",
  warrantyProvider: "warranty provider", region: "region", activation: "activation",
  model: "model", watts: "wattage", connector: "connector", lengthM: "length", sizeMm: "size", capacityMah: "capacity", fits: "fitted phone",
  chip: "chip", ramGb: "memory (RAM)", screenIn: "screen size", year: "year"
};
const ACC_FIELDS = ["model", "chip", "ramGb", "screenIn", "year", "watts", "connector", "lengthM", "sizeMm", "capacityMah", "fits", "storage", "color", "condition"];
const ACC_IDENTITY = new Set(["model", "chip", "ramGb", "screenIn", "year", "watts", "connector", "lengthM", "sizeMm", "capacityMah", "fits", "storage", "color"]);

function present(value) {
  return value != null && value !== "";
}

function sameValue(field, a, b) {
  if (field === "color") return colorKey(a) === colorKey(b);
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return String(a).toLowerCase() === String(b).toLowerCase();
}

/* Plain text for display: no markup, no control characters, common entities decoded. The
   admin page escapes it again before it reaches the DOM. */
export function displayText(value, limit) {
  let s = String(value == null ? "" : value);
  s = s.replace(/<[^>]*>/g, " ")
    .replace(/&#(\d{1,7});/g, (_, code) => safeChar(Number(code)))
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, code) => safeChar(parseInt(code, 16)))
    .replace(/&quot;/g, "\"").replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, " ")
    .replace(/\s+/g, " ").trim();
  const max = limit || 160;
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/* Listing names repeat option values ("Silver / 256GB Silver 256GB", "silver deep-blue").
   Drops a colour or storage word that already appeared; never drops anything else. */
export function tidyName(value) {
  const words = displayText(value, 400).split(" ");
  const norm = word => word.toLowerCase().replace(/[^a-z0-9]/g, "");
  const seen = new Set();
  const out = [];
  for (const word of words) {
    const key = norm(word);
    const color = colorFromText(word.replace(/-/g, " "));
    const specLike = /^\d+(?:gb|tb)$/.test(key) || (!!color && color.replace(/\s/g, "") === key);
    if (specLike && seen.has(key)) continue;
    if (key) seen.add(key);
    if (out.length) seen.add(norm(out[out.length - 1]) + key);
    out.push(word);
  }
  const text = out.join(" ");
  return text.length > 160 ? text.slice(0, 159).trimEnd() + "…" : text;
}

function safeChar(code) {
  if (!Number.isFinite(code) || code < 32 || (code >= 127 && code < 160) || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return " ";
  return String.fromCodePoint(code);
}

function sourceOf(obs) {
  if (!obs) return null;
  return SOURCES.find(source => source.id === obs.sourceId) || SOURCES.find(source => source.name === obs.store) || null;
}

/* A link staff may open: https on the store's own host, no credentials, port, or fragment.
   Shopify: /products/<handle> with at most ?variant=<digits>. Woo: a plain product path with
   at most attribute_* selectors. Anything else gives no link. */
export function candidateUrl(obs) {
  const source = sourceOf(obs);
  const raw = String(obs && obs.url || "").trim();
  if (!source || !raw || raw.length > 600) return "";
  let url;
  let origin;
  try {
    url = new URL(raw);
    origin = new URL(source.origin);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port !== "" || url.hash || raw.includes("#")) return "";
  const rawPath = /^https:\/\/[^/?#]+(\/[^?#]*)?/i.exec(raw);
  if (!rawPath || (rawPath[1] || "/") !== url.pathname) return "";
  if (url.host !== origin.host) return "";
  const keys = [...url.searchParams.keys()];
  if (new Set(keys).size !== keys.length) return "";
  if (source.kind === "shopify") {
    if (!HANDLE_PATH.test(url.pathname)) return "";
    if (keys.length > 1 || (keys.length === 1 && (keys[0] !== "variant" || !/^[0-9]{1,20}$/.test(url.searchParams.get("variant"))))) return "";
    return url.toString();
  }
  const path = url.pathname;
  if (!/^(?:\/(?:[a-z0-9._~-]|%[0-9a-f]{2})*)+$/i.test(path) || /%(?:2e|2f|5c|00)/i.test(path) || /\/\.{1,2}(?:\/|$)/.test(path) || path.includes("//")) return "";
  for (const key of keys) {
    if (!/^attribute_[a-z0-9_-]{1,60}$/i.test(key) || !/^[a-z0-9-]{0,80}$/i.test(url.searchParams.get(key))) return "";
  }
  return url.toString();
}

function sameIdentity(sku, obs) {
  if (sku && sku.kind === "acc") {
    // The phone reader also knows iPad and Galaxy Tab names, so a tablet listing can look like a
    // "phone". For our tablets and laptops, the device reader decides; never for a real phone.
    const name = obs && obs.name || "";
    return sameAccessory(sku, obs) && (listingKind(name) !== "phone" || isCheckedDevice(accessoryCategory(name)));
  }
  const a = sku && sku.specs || {};
  const b = obs && obs.specs || {};
  // The listing name is re-checked too, so an accessory can never be attached to a phone SKU
  // even if its stored specs say otherwise.
  if (b.listing === "accessory" || listingKind(obs && obs.name || "") === "accessory" || !a.brand || !a.model || !b.brand || !b.model) return false;
  return String(a.brand).toLowerCase() === String(b.brand).toLowerCase() && String(a.model).toLowerCase() === String(b.model).toLowerCase();
}

function stockState(obs) {
  if (obs.status === "out_of_stock" || obs.available === false && obs.status !== "incomplete" && obs.status !== "unverified_stock") return "out_of_stock";
  if (obs.available === true && obs.status !== "incomplete" && obs.status !== "unverified_stock") return "in_stock";
  return "not_stated";
}

function compare(sku, obs) {
  const acc = sku.kind === "acc";
  const a = sku.specs || {};
  const b = acc ? listingAccessory(obs) : (obs.specs || {});
  const phone = sku.kind === "phone";
  const required = acc ? new Set(accessoryRequired(a.category)) : PHONE_REQUIRED;
  const identity = acc ? ACC_IDENTITY : IDENTITY_FIELDS;
  const out = {verified: [], stated: [], missing: [], ours: [], conflicts: []};
  for (const field of acc ? ACC_FIELDS : FIELDS) {
    const left = a[field];
    const right = b[field];
    if (present(left) && present(right)) {
      if (!sameValue(field, left, right)) out.conflicts.push({field, ours: left, theirs: right});
      else if (identity.has(field)) out.verified.push({field, value: right});
      else out.stated.push({field, value: right, matches: true});
      continue;
    }
    if (present(right)) {
      out.stated.push({field, value: right, matches: false});
      out.ours.push(field);
      continue;
    }
    if (present(left)) { out.missing.push(field); continue; }
    if ((phone || acc) && required.has(field)) {
      out.missing.push(field);
      out.ours.push(field);
    }
  }
  return out;
}

function listText(fields) {
  return fields.map(field => FIELD_TEXT[field] || field).join(", ");
}

function reasonFor(tier, detail, evidenceReason, money, urlOk, similar) {
  if (tier === "exact") return "Exact verified match: every required detail is stated and equal, it is in stock, and the link is the store's own product page.";
  const parts = [];
  if (similar && tier !== "rejected") parts.push("this is a similar item, not the same product, so it can only be a reference price");
  if (detail.conflicts.length) parts.push("the listing states a different " + listText(detail.conflicts.map(row => row.field)));
  if (tier === "rejected" && evidenceReason === "out_of_stock") parts.push("it is out of stock");
  if (!urlOk) parts.push(EVIDENCE_TEXT.unsafe_link);
  const theirs = detail.missing.filter(field => !detail.ours.includes(field));
  const both = detail.missing.filter(field => detail.ours.includes(field));
  const oursOnly = detail.ours.filter(field => !detail.missing.includes(field));
  if (theirs.length) parts.push("the listing does not state " + listText(theirs));
  if (both.length) parts.push("neither the listing nor our record states " + listText(both));
  if (oursOnly.length) parts.push("our record does not state " + listText(oursOnly));
  if (evidenceReason && evidenceReason !== "out_of_stock" && EVIDENCE_TEXT[evidenceReason] && !parts.includes(EVIDENCE_TEXT[evidenceReason])) parts.push(EVIDENCE_TEXT[evidenceReason]);
  if (money && !money.ok && EVIDENCE_TEXT[money.reason] && !parts.includes(EVIDENCE_TEXT[money.reason])) parts.push(EVIDENCE_TEXT[money.reason]);
  if (!parts.length) parts.push("the match could not be verified");
  const lead = tier === "rejected" ? "Not usable: " : (similar ? "Similar item: " : "Not an exact match: ");
  return lead + parts.join("; ") + ".";
}

function candidateFor(sku, obs, settings) {
  const source = sourceOf(obs);
  const pair = matchPair(sku, obs);
  const detail = compare(sku, obs);
  const evidence = listingEvidence(obs);
  const url = candidateUrl(obs);
  const urlOk = !!url;
  const price = Number(obs.price) > 0 ? Number(obs.price) : null;
  const money = price != null ? toUsd(price, obs.currency, settings) : {ok: false, reason: "missing_price"};
  const stock = stockState(obs);
  const similar = sku.kind === "acc" && similarOnly(sku, obs);
  let tier;
  if (detail.conflicts.length || pair.level === "reject" || stock === "out_of_stock" || (!urlOk && String(obs.url || "").trim())) tier = "rejected";
  else if (pair.level === "high" && !similar && evidence.ok && money.ok && urlOk) tier = "exact";
  else if (!urlOk && price == null && !obs.listed) tier = "rejected";
  else tier = "possible";
  const evidenceReason = evidence.ok ? "" : (AMBIGUOUS.has(obs.error) ? obs.error : evidence.reason);
  const listed = obs.listed && typeof obs.listed === "object" && Number(obs.listed.min) > 0 && Number(obs.listed.max) >= Number(obs.listed.min)
    ? {min: Number(obs.listed.min), max: Number(obs.listed.max), currency: displayText(obs.listed.currency || obs.currency || "", 3).toUpperCase()}
    : null;
  return {
    tier,
    store: displayText(source ? source.name : obs.store, 60),
    storeId: source ? source.id : "",
    name: tidyName(obs.name),
    price,
    currency: displayText(obs.currency || "", 3).toUpperCase(),
    priceKind: price != null ? "variant" : (listed ? "listed_range" : "none"),
    priceNote: tier === "exact" ? "Verified listing price" : (tier === "possible" ? "Unverified market information" : "Not usable"),
    listed: price == null ? listed : null,
    url,
    checkedAt: typeof obs.checkedAt === "string" ? obs.checkedAt.slice(0, 40) : "",
    stock,
    verified: detail.verified,
    stated: detail.stated,
    missing: detail.missing,
    ours: detail.ours,
    conflicts: detail.conflicts,
    status: displayText(obs.error || obs.status || "", 40),
    similar,
    reason: reasonFor(tier, detail, evidenceReason || (stock === "out_of_stock" ? "out_of_stock" : ""), money, urlOk || !String(obs.url || "").trim(), similar)
  };
}

function storeIndex(storeId) {
  const index = SOURCES.findIndex(source => source.id === storeId);
  return index < 0 ? SOURCES.length : index;
}

function rank(a, b) {
  return a.conflicts.length - b.conflicts.length
    || b.verified.length - a.verified.length
    || a.missing.length - b.missing.length
    || (a.stock === "in_stock" ? 0 : 1) - (b.stock === "in_stock" ? 0 : 1)
    || ["variant", "listed_range", "none"].indexOf(a.priceKind) - ["variant", "listed_range", "none"].indexOf(b.priceKind)
    || storeIndex(a.storeId) - storeIndex(b.storeId)
    || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    || (a.url < b.url ? -1 : a.url > b.url ? 1 : 0)
    || (Number(a.price) || 0) - (Number(b.price) || 0);
}

function latest(observations) {
  const best = new Map();
  for (const obs of observations || []) {
    if (!obs || typeof obs !== "object") continue;
    const key = [obs.sourceId || obs.store, obs.url, obs.name, obs.price, obs.currency].join("|");
    const prev = best.get(key);
    if (!prev || String(obs.checkedAt || "") > String(prev.checkedAt || "")) best.set(key, obs);
  }
  return [...best.values()];
}

function outcomeText(outcome) {
  if (outcome === "exact") return "An exact verified match was found.";
  if (outcome === "review") return "No exact match. The closest listings below need a manual check; their prices are unverified market information.";
  return "No relevant listing was verified.";
}

/* Candidates per catalog SKU plus per-store counts. `recommendations` are the simulation rows,
   used only to repeat why no recommendation was possible. */
export function reviewCandidates(catalog, observations, settings, options) {
  const opts = options || {};
  const recs = new Map((opts.recommendations || []).map(row => [row.sku, row]));
  const rows = latest(observations);
  const byStore = new Map();
  const stat = id => {
    if (!byStore.has(id)) byStore.set(id, {exact: new Set(), review: new Set(), rejected: new Set(), related: new Set()});
    return byStore.get(id);
  };
  const out = [];
  for (const sku of catalog || []) {
    if (!sku || !sku.sku) continue;
    const tiers = {exact: [], possible: [], rejected: []};
    const seen = new Set();
    for (const obs of rows) {
      if (obs.status === "failed" || !sameIdentity(sku, obs)) continue;
      const candidate = candidateFor(sku, obs, settings || {});
      const key = [candidate.storeId, candidate.url || candidate.name, candidate.price, candidate.tier].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      tiers[candidate.tier].push(candidate);
      const counts = stat(candidate.storeId);
      const id = candidate.url || candidate.name;
      counts.related.add(id);
      (candidate.tier === "exact" ? counts.exact : candidate.tier === "possible" ? counts.review : counts.rejected).add(id);
    }
    for (const list of Object.values(tiers)) list.sort(rank);
    const outcome = tiers.exact.length ? "exact" : (tiers.possible.length ? "review" : "none");
    const rec = recs.get(sku.sku);
    out.push({
      sku: displayText(sku.sku, 80),
      title: displayText(sku.title, 120),
      detail: displayText(sku.detail || "", 160),
      current: Number(sku.price) > 0 ? Number(sku.price) : null,
      outcome,
      summary: outcomeText(outcome),
      recommendation: rec ? {eligible: rec.eligible === true, eligibility: displayText(rec.eligibility || "", 80), reason: displayText(rec.reason || "", 300)} : null,
      exact: tiers.exact.slice(0, CANDIDATE_LIMITS.exact),
      possible: tiers.possible.slice(0, CANDIDATE_LIMITS.possible),
      rejected: tiers.rejected.slice(0, CANDIDATE_LIMITS.rejected),
      more: {
        exact: Math.max(0, tiers.exact.length - CANDIDATE_LIMITS.exact),
        possible: Math.max(0, tiers.possible.length - CANDIDATE_LIMITS.possible),
        rejected: Math.max(0, tiers.rejected.length - CANDIDATE_LIMITS.rejected)
      }
    });
  }
  const related = new Map();
  for (const obs of rows) {
    const source = sourceOf(obs);
    if (!source) continue;
    if (!related.has(source.id)) related.set(source.id, {other: 0, ambiguous: 0, outOfStock: 0});
    const entry = related.get(source.id);
    if (AMBIGUOUS.has(obs.error)) entry.ambiguous += 1;
    if (obs.status === "out_of_stock") entry.outOfStock += 1;
    if (obs.status !== "failed" && !(catalog || []).some(sku => sameIdentity(sku, obs))) entry.other += 1;
  }
  return {rows: out, byStore, related};
}

/* Per-store counts added to the coverage report. */
export function storeSummary(source, pairs, merged, candidates) {
  const mine = (pairs || []).filter(pair => pair.source && pair.source.id === source.id);
  const counts = candidates && candidates.byStore && candidates.byStore.get(source.id);
  const related = candidates && candidates.related && candidates.related.get(source.id) || {other: 0, ambiguous: 0, outOfStock: 0};
  const accessories = ((merged && merged.skipped) || [])
    .filter(row => row && row.storeId === source.id && row.reason === "accessory")
    .reduce((sum, row) => sum + (Number(row.count) || 1), 0);
  return {
    listings: mine.reduce((sum, pair) => sum + (Number(pair.listings) || 0), 0),
    exact: counts ? counts.exact.size : 0,
    review: counts ? counts.review.size : 0,
    rejected: counts ? counts.rejected.size : 0,
    ambiguous: related.ambiguous,
    otherModels: related.other,
    outOfStock: related.outOfStock,
    accessories
  };
}
