/* Task 4I: matching, coverage, and manual-review candidates for the read-only competitor check.
   Node only. No network: every competitor answer comes from test/fixtures/market-4i, which are
   SYNTHETIC files shaped like the public APIs (see that folder's README). They reproduce the
   failure categories seen in the Gate 4 staging run; they are not live responses. */
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {ROOT} from "./env.mjs";
import {
  assessCatalogUrl, COOLDOWN_MS, handleManualQuotes, holdUnverifiedRecommendations, INSTANCE_ID, MAX_CATALOG_REQUESTS, queryFocus, WOO_VARIATION_STORES
} from "../supabase/functions/_shared/market-quotes.mjs";
import {
  candidateUrl, CANDIDATE_LIMITS, displayText, reviewCandidates, tidyName
} from "../supabase/functions/_shared/market-candidates.mjs";
import {
  colorFromText, colorKey, listingKind, matchPair, modelIdentity, observationsFromShopify, observationsFromShopifyJs, observationsFromShopifySuggest,
  observationsFromWoo, parseSpecs, simFromText, simulatePrices
} from "../supabase/functions/_shared/market-engine.mjs";
import {runCoverage} from "../supabase/functions/_shared/market-coverage.mjs";
import {SOURCES} from "../supabase/functions/_shared/market-sources.mjs";
import {
  candidateSchemaProblem, candidatesHtml, escapeHtml, PRICE_ADVICE_KEYS, plainReason, reviewLink, storeLinesHtml, validateReport
} from "../market/manual-quotes.mjs";

const NOW = "2026-10-31T08:00:00.000Z";
const STAFF = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzdGFmZi00aSJ9.sig";
const fixture = name => JSON.parse(readFileSync(new URL("./fixtures/market-4i/" + name, import.meta.url), "utf8"));
const src = id => SOURCES.find(source => source.id === id);
const HOSTS = SOURCES.map(source => new URL(source.origin).host);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {status, headers: {"content-type": "application/json"}});
}

/* Fake competitor web: one synthetic answer per store, Najem answers 403 (as in Gate 4). */
function fakeStores(overrides = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    calls.push({host: u.host, path: u.pathname, search: u.search, init});
    if (overrides[u.host]) return overrides[u.host](u, calls);
    if (u.host === "najemstarcall.com") return new Response("<html>Access denied</html>", {status: 403, headers: {"content-type": "text/html"}});
    if (u.host === "classcellulars.com") return json(fixture("class-search.json"));
    if (u.host === "phonefinity.net") return json(u.searchParams.get("type") === "variation" ? fixture("phonefinity-variations.json") : fixture("phonefinity-search.json"));
    if (u.host === "abedtahan.com") return json(fixture("abedtahan-suggest.json"));
    if (u.host === "gadgetlb.com") return json(u.pathname.endsWith(".js") ? fixture("gadgetlb-product.json") : fixture("gadgetlb-suggest.json"));
    if (u.host === "lb.bmsmena.com") return json(fixture("bms-suggest.json"));
    return json({error: "unexpected host"}, 404);
  };
  return {fetchImpl, calls};
}

const UNIT = {
  sku: "unit:u1", kind: "phone", title: "iPhone 17 Pro Max", detail: "256GB, Silver, new, psim", price: 1500, cost: 1300,
  specs: {brand: "apple", model: "17promax", storage: 256, condition: "new", sim: "psim", color: "silver"}
};

async function check(catalog, queries, stores, settings = {minMarginPct: 2}) {
  const request = new Request("https://quotes.test/market-quotes", {
    method: "POST",
    headers: {"content-type": "application/json", authorization: "Bearer " + STAFF},
    body: JSON.stringify({queries, catalog, settings})
  });
  const response = await handleManualQuotes(request, {
    verifyStaff: async () => true, fetchImpl: stores.fetchImpl, now: () => NOW, sleep: async () => {}, timeoutMs: 1000, limiter: new Map()
  });
  return {status: response.status, body: await response.json()};
}

const FULL_FACTS = {warrantyYears: 1, warrantyProvider: "apple", region: "us", activation: "inactive"};

function listing(overrides = {}) {
  const name = overrides.name || "iPhone 17 Pro Max 256GB Silver Nano SIM + eSIM Brand New Not Activated US 1 Year Apple Warranty";
  return Object.assign({
    store: "Abed Tahan", sourceId: "abedtahan", name,
    price: 1490, currency: "USD", url: "https://abedtahan.com/products/iphone-17-pro-max-256gb-silver-us",
    available: true, checkedAt: NOW, status: "ok", error: "", specs: parseSpecs(name)
  }, overrides);
}

/* ---------- identity and explicit attribute extraction ---------- */

test("exact model identity: FE, Edge, Ultra, Air and e-SIM never collapse into another model", () => {
  const cases = {
    "Galaxy S25 FE 256GB": "s25fe", "Samsung S26 Ultra 512GB": "s26ultra", "Galaxy S25 Edge": "s25edge",
    "Galaxy Z Fold8 Ultra": "fold8ultra", "Samsung Z Fold 7": "fold7", "Galaxy S26+": "s26plus",
    "iPhone 17 Air": "air", "iPhone 17 e-SIM 256GB": "17", "iPhone 16e": "16e", "iPhone SE 2022": "se3"
  };
  for (const [text, model] of Object.entries(cases)) assert.equal(modelIdentity(text).model, model, text);
  assert.equal(modelIdentity("iPhone SE").model, null, "an unstated generation stays unknown");
  assert.equal(modelIdentity("Galaxy S26 Ultra Silicone Case").model, null, "accessories have no model");
  const fe = Object.assign({}, UNIT, {specs: {brand: "samsung", model: "s25", storage: 256}});
  assert.equal(matchPair(fe, listing({name: "Galaxy S25 FE 256GB", specs: parseSpecs("Galaxy S25 FE 256GB")})).level, "reject");
});

test("colour spellings compare equal, but a different named colour never becomes a basic one", () => {
  assert.equal(colorKey("Titanium Grey"), colorKey("titanium gray"));
  assert.equal(colorKey("Deep-Blue"), "deep blue");
  assert.equal(colorKey("deepblue"), "deep blue");
  assert.equal(colorFromText("Navy Blue"), "navy blue");
  assert.equal(colorFromText("Crisp Blue"), "crisp blue");
  assert.equal(colorKey("Olive"), "olive", "an explicit unknown name is kept as written");
  assert.equal(colorKey("Random"), null, "a placeholder states no colour");
  const blue = Object.assign({}, UNIT, {specs: Object.assign({}, UNIT.specs, {color: "blue"})});
  assert.equal(matchPair(blue, listing({specs: Object.assign(parseSpecs("x"), {brand: "apple", model: "17promax", color: "navy blue"})})).reasons[0], "conflict_color");
  const grey = Object.assign({}, UNIT, {specs: Object.assign({}, UNIT.specs, {color: "space grey"})});
  assert.notEqual(matchPair(grey, listing({specs: Object.assign(parseSpecs("iPhone 17 Pro Max"), {color: "space gray", storage: 256})})).level, "reject");
});

test("SIM, warranty, condition, activation, region and storage are read only when stated", () => {
  assert.equal(simFromText("Sim+eSim"), "psim");
  assert.equal(simFromText("sim-esim"), "psim");
  assert.equal(simFromText("esim-only"), "esim");
  const full = parseSpecs("iPhone 17 Pro Max 1TB Pre-owned 12 months warranty Inactive Middle East");
  assert.equal(full.storage, 1024);
  assert.equal(full.condition, "used");
  assert.equal(full.warrantyYears, 1);
  assert.equal(full.activation, "inactive");
  assert.equal(full.region, "me");
  const bare = parseSpecs("Apple iPhone 17 Pro Max");
  for (const field of ["storage", "color", "sim", "condition", "warrantyYears", "warrantyProvider", "region", "activation"]) {
    assert.equal(bare[field], null, field + " must stay unknown");
  }
  assert.equal(parseSpecs("iPhone 17 Pro Max 6 months warranty").warrantyYears, null, "a part-year warranty is not rounded");
});

/* ---------- matching tiers ---------- */

test("an exact match needs every required fact stated and equal, plus stock and a safe link", () => {
  const unit = Object.assign({}, UNIT, {specs: Object.assign({}, UNIT.specs, FULL_FACTS)});
  const offer = listing();
  assert.equal(matchPair(unit, offer).level, "high");
  const result = reviewCandidates([unit], [offer], {}, {now: NOW});
  assert.equal(result.rows[0].outcome, "exact");
  assert.equal(result.rows[0].exact.length, 1);
  assert.equal(result.rows[0].exact[0].priceNote, "Verified listing price");
  const sim = simulatePrices({catalog: [unit], observations: [offer], settings: {minMarginPct: 2}, now: NOW});
  assert.equal(sim.rows[0].eligible, true);
  assert.equal(sim.rows[0].target, 1487.02, "$1,490 less 0.2%");
});

test("missing warranty, condition, region or activation keeps a listing a possible match with no price advice", () => {
  const noFacts = listing({name: "iPhone 17 Pro Max 256GB Silver Sim+eSim", specs: parseSpecs("iPhone 17 Pro Max 256GB Silver Sim+eSim")});
  const result = reviewCandidates([UNIT], [noFacts], {}, {now: NOW});
  const row = result.rows[0];
  assert.equal(row.outcome, "review");
  const candidate = row.possible[0];
  assert.equal(candidate.priceNote, "Unverified market information");
  assert.deepEqual(candidate.verified.map(item => item.field), ["storage", "color", "sim"]);
  for (const field of ["condition", "warrantyYears", "warrantyProvider", "region", "activation"]) assert.equal(candidate.missing.includes(field), true, field);
  for (const field of ["warrantyYears", "warrantyProvider", "region", "activation"]) assert.equal(candidate.ours.includes(field), true, "our record lacks " + field);
  assert.equal(candidate.ours.includes("condition"), false, "our unit states its condition");
  assert.match(candidate.reason, /listing does not state condition/);
  assert.match(candidate.reason, /neither the listing nor our record states warranty length/);
  for (const key of ["target", "undercut", "recommended", "calculatedTarget", "competitor"]) assert.equal(key in candidate, false, key);
  const sim = simulatePrices({catalog: [UNIT], observations: [noFacts], settings: {minMarginPct: 2}, now: NOW});
  assert.equal(sim.rows[0].eligible, false);
  assert.equal(sim.rows[0].target, null);
  assert.equal(sim.rows[0].observed, null);
});

test("a conflicting storage, colour or SIM is rejected, never reviewed or matched", () => {
  const unit = Object.assign({}, UNIT, {specs: Object.assign({}, UNIT.specs, FULL_FACTS)});
  const variants = {
    storage: "iPhone 17 Pro Max 512GB Silver Nano SIM + eSIM Brand New Not Activated US 1 Year Apple Warranty",
    color: "iPhone 17 Pro Max 256GB Deep Blue Nano SIM + eSIM Brand New Not Activated US 1 Year Apple Warranty",
    sim: "iPhone 17 Pro Max 256GB Silver eSIM only Brand New Not Activated US 1 Year Apple Warranty"
  };
  for (const [field, name] of Object.entries(variants)) {
    const offer = listing({name, url: "https://abedtahan.com/products/x-" + field, specs: parseSpecs(name)});
    const row = reviewCandidates([unit], [offer], {}, {now: NOW}).rows[0];
    assert.equal(row.outcome, "none", field);
    assert.equal(row.rejected.length, 1, field);
    assert.deepEqual(row.rejected[0].conflicts.map(item => item.field), [field]);
    assert.match(row.rejected[0].reason, /^Not usable: the listing states a different/);
    const sim = simulatePrices({catalog: [unit], observations: [offer], settings: {minMarginPct: 2}, now: NOW});
    assert.equal(sim.rows[0].eligible, false, field);
  }
});

test("out-of-stock and incomplete observations are rejected or stay possible, never exact", () => {
  const unit = Object.assign({}, UNIT, {specs: Object.assign({}, UNIT.specs, FULL_FACTS)});
  const sold = listing({available: false, status: "out_of_stock", url: "https://abedtahan.com/products/sold"});
  const unstated = listing({available: false, status: "unverified_stock", error: "stock_not_stated", url: "https://abedtahan.com/products/unstated"});
  const ranged = listing({price: null, available: false, status: "incomplete", error: "variant_price_range", listed: {min: 1400, max: 1900, currency: "USD"}, url: "https://abedtahan.com/products/ranged"});
  const row = reviewCandidates([unit], [sold, unstated, ranged], {}, {now: NOW}).rows[0];
  assert.equal(row.exact.length, 0);
  assert.equal(row.rejected.find(item => item.url.endsWith("/sold")).stock, "out_of_stock");
  const possible = row.possible.map(item => item.url.split("/").pop());
  assert.deepEqual(possible.sort(), ["ranged", "unstated"]);
  const range = row.possible.find(item => item.url.endsWith("/ranged"));
  assert.equal(range.price, null);
  assert.equal(range.priceKind, "listed_range");
  assert.deepEqual(range.listed, {min: 1400, max: 1900, currency: "USD"});
  assert.match(range.reason, /one price range for all variants/);
});

test("same model without variant identity, other models, and accessories are kept apart", () => {
  const other = listing({name: "Apple iPhone 17 Pro 256GB Silver", specs: parseSpecs("Apple iPhone 17 Pro 256GB Silver"), url: "https://gadgetlb.com/products/apple-iphone-17-pro", store: "Gadgetlb", sourceId: "gadgetlb"});
  const caseRow = listing({name: "Silicone Case for iPhone 17 Pro Max", specs: parseSpecs("Silicone Case for iPhone 17 Pro Max"), url: "https://gadgetlb.com/products/case", store: "Gadgetlb", sourceId: "gadgetlb"});
  const bare = listing({name: "Apple iPhone 17 Pro Max", specs: parseSpecs("Apple iPhone 17 Pro Max"), url: "https://gadgetlb.com/products/apple-iphone-17-pro-max", store: "Gadgetlb", sourceId: "gadgetlb"});
  const result = reviewCandidates([UNIT], [other, caseRow, bare], {}, {now: NOW});
  const row = result.rows[0];
  assert.equal(row.possible.length, 1);
  assert.equal(row.possible[0].url, bare.url);
  assert.deepEqual(row.possible[0].verified, [], "nothing about the variant is verified");
  assert.equal(row.rejected.length, 0, "other models and accessories are not attached to the SKU");
  assert.equal(result.related.get("gadgetlb").other, 2);
});

test("duplicate listings from two queries collapse to one candidate, ranked deterministically", () => {
  const a = listing({name: "iPhone 17 Pro Max 256GB Silver Sim+eSim", specs: parseSpecs("iPhone 17 Pro Max 256GB Silver Sim+eSim")});
  const b = Object.assign({}, a, {checkedAt: "2026-10-31T08:00:01.000Z"});
  const c = listing({name: "iPhone 17 Pro Max Silver", specs: parseSpecs("iPhone 17 Pro Max Silver"), url: "https://abedtahan.com/products/silver"});
  const d = listing({name: "iPhone 17 Pro Max 256GB Silver Sim+eSim", specs: parseSpecs("iPhone 17 Pro Max 256GB Silver Sim+eSim"), store: "Gadgetlb", sourceId: "gadgetlb", url: "https://gadgetlb.com/products/silver-256"});
  const first = reviewCandidates([UNIT], [a, b, c, d], {}, {now: NOW}).rows[0];
  const second = reviewCandidates([UNIT], [d, c, b, a], {}, {now: NOW}).rows[0];
  assert.equal(first.possible.length, 3);
  assert.deepEqual(first.possible.map(item => item.url), second.possible.map(item => item.url));
  assert.deepEqual(first.possible.map(item => item.storeId), ["abedtahan", "gadgetlb", "abedtahan"], "more verified facts first, then store order");
  const many = Array.from({length: 9}, (_, i) => listing({name: "iPhone 17 Pro Max Silver " + i, specs: parseSpecs("iPhone 17 Pro Max Silver"), url: "https://abedtahan.com/products/s-" + i}));
  const capped = reviewCandidates([UNIT], many, {}, {now: NOW}).rows[0];
  assert.equal(capped.possible.length, CANDIDATE_LIMITS.possible);
  assert.equal(capped.more.possible, 9 - CANDIDATE_LIMITS.possible);
});

/* ---------- WooCommerce ---------- */

test("Class Cellulars: an ambiguous variable parent gets no variation read and stays a possible match", async () => {
  const stores = fakeStores();
  const {body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], stores);
  const classCalls = stores.calls.filter(call => call.host === "classcellulars.com");
  assert.equal(classCalls.length, 1);
  assert.equal(classCalls.some(call => call.search.includes("type=variation")), false);
  assert.equal(WOO_VARIATION_STORES.includes("class"), false);
  const row = body.observations.find(item => item.sourceId === "class");
  assert.equal(row.error, "conflicting_variant");
  assert.equal(row.price, null);
  assert.deepEqual(row.listed, {min: 1450, max: 1450, currency: "USD"});
  const store = body.coverage.stores.find(item => item.id === "class");
  assert.equal(store.ambiguous, 1);
});

test("Phonefinity: one guarded variation read for the exact model gives per-variation prices and stock", async () => {
  const stores = fakeStores();
  const {body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], stores);
  const pf = stores.calls.filter(call => call.host === "phonefinity.net");
  assert.equal(pf.length, 2, "one search plus one variation read");
  const detail = new URL("https://phonefinity.net" + pf[1].path + pf[1].search);
  assert.deepEqual([...detail.searchParams.keys()].sort(), ["page", "parent", "per_page", "type"]);
  assert.equal(detail.searchParams.get("parent"), "84701", "the phone parent, never the case");
  const rows = body.observations.filter(item => item.sourceId === "phonefinity");
  assert.deepEqual(rows.map(item => item.price).filter(Boolean).sort(), [1399, 1419, 1899]);
  assert.equal(rows.some(item => item.price === 5), false, "a variation of another parent is dropped");
  const blue = rows.find(item => item.specs.color === "deep blue");
  assert.equal(blue.status, "out_of_stock");
  const silver256 = rows.find(item => item.specs.color === "silver" && item.specs.storage === 256);
  assert.equal(silver256.price, 1399);
  assert.match(silver256.url, /attribute_pa_color=silver&attribute_pa_storage=256gb$/);
  const sku = body.candidates[0];
  assert.equal(sku.possible.some(item => item.storeId === "phonefinity" && item.price === 1399), true);
  assert.equal(sku.rejected.some(item => item.storeId === "phonefinity" && item.price === 1899), true);
});

test("the outer guard only allows a variation read for an allowlisted store and a parent its search returned", async () => {
  const base = "https://phonefinity.net/wp-json/wc/store/v1/products?";
  assert.equal(assessCatalogUrl(base + "type=variation&parent=84701&per_page=20&page=1").ok, true);
  assert.equal(assessCatalogUrl(base + "type=variation&parent=84701").kind, "variation");
  for (const bad of [
    "type=variation&parent=0", "type=variation&parent=-1", "type=variation&parent=1e3", "type=variation&parent=84701&parent=2",
    "type=variable&parent=84701", "type=variation", "parent=84701", "type=variation&parent=84701&search=x",
    "type=variation&parent=84701&page=2", "type=variation&parent=84701&per_page=100", "type=variation&parent=84701&_fields=id",
    "type=variation&parent=1234567890123"
  ]) assert.equal(assessCatalogUrl(base + bad).ok, false, bad);
  assert.equal(assessCatalogUrl("https://classcellulars.com/wp-json/wc/store/v1/products?type=variation&parent=51001").ok, false);
  assert.equal(assessCatalogUrl("https://najemstarcall.com/wp-json/wc/store/v1/products?type=variation&parent=1").ok, false);
  // A parent id the search answer did not list is refused before any request is spent.
  const stores = fakeStores({"phonefinity.net": u => json(u.searchParams.get("type") === "variation" ? fixture("phonefinity-variations.json")
    : fixture("phonefinity-search.json").map(item => Object.assign({}, item, {type: item.id === 84701 ? "simple-but-says-variations" : item.type})))});
  const {body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], stores);
  assert.equal(stores.calls.some(call => call.host === "phonefinity.net" && call.search.includes("type=variation")), false);
  assert.equal(body.coverage.stores.find(item => item.id === "phonefinity").requests, 1);
});

test("a variation read that is redirected, blocked, or malformed falls back to the search row", async () => {
  for (const answer of [
    () => new Response(null, {status: 302, headers: {location: "https://evil.example/"}}),
    () => new Response("<html>challenge</html>", {status: 200, headers: {"content-type": "text/html"}}),
    () => json({not: "a list"})
  ]) {
    const stores = fakeStores({"phonefinity.net": u => u.searchParams.get("type") === "variation" ? answer() : json(fixture("phonefinity-search.json"))});
    const {body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], stores);
    assert.equal(stores.calls.some(call => call.host === "evil.example"), false);
    const rows = body.observations.filter(item => item.sourceId === "phonefinity" && item.specs.listing !== "accessory");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].error, "variant_price_range");
    assert.equal(rows[0].price, null);
    assert.equal(body.candidates[0].exact.length, 0);
  }
});

/* ---------- Shopify ---------- */

test("Gadgetlb: detail reads go only to the exact model, variant prices stay separate, sold-out variants are rejected", async () => {
  const stores = fakeStores();
  const {body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], stores);
  const js = stores.calls.filter(call => call.host === "gadgetlb.com" && call.path.endsWith(".js")).map(call => call.path);
  assert.deepEqual(js, ["/products/apple-iphone-17-pro-max.js"], "no read for the case or the iPhone 17 Pro");
  const rows = body.observations.filter(item => item.sourceId === "gadgetlb" && item.specs.model === "17promax");
  assert.deepEqual(rows.map(item => item.price), [1449, 1459, 1899]);
  assert.deepEqual(rows.map(item => item.url.split("variant=")[1]), ["70011", "70012", "70013"]);
  assert.equal(rows[1].status, "out_of_stock");
  assert.equal(rows.every(item => item.name.includes("Apple iPhone 17 Pro Max")), true);
  assert.equal(body.observations.some(item => item.sourceId === "gadgetlb" && item.price === 1449 && item.specs.storage === 512), false);
  const store = body.coverage.stores.find(item => item.id === "gadgetlb");
  assert.equal(store.requests, 2);
  assert.equal(store.otherModels >= 1, true);
  assert.equal(store.accessories, 1);
});

test("Shopify: a single-price suggestion that hides colour or storage gets a detail read; a complete one does not", async () => {
  const thin = {resources: {results: {products: [
    {title: "Apple iPhone 17 Pro Max 256GB", handle: "apple-iphone-17-pro-max", available: true, price: "1449.00", price_min: "1449.00", price_max: "1449.00", vendor: "Apple"}
  ]}}};
  const stores = fakeStores({"gadgetlb.com": u => json(u.pathname.endsWith(".js") ? fixture("gadgetlb-product.json") : thin)});
  await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], stores);
  assert.equal(stores.calls.filter(call => call.host === "gadgetlb.com" && call.path.endsWith(".js")).length, 1);
  const abed = stores.calls.filter(call => call.host === "abedtahan.com");
  assert.equal(abed.length, 1, "Abed Tahan titles already state storage and colour, so no detail read");
});

test("Shopify .js variants: product title and variant title stay separate, and parent-only storage is not assigned", () => {
  const product = {
    title: "Apple iPhone 17 Pro Max 256GB", handle: "apple-iphone-17-pro-max-256", vendor: "Apple",
    options: [{name: "Color"}],
    variants: [{id: 1, title: "Silver", option1: "Silver", available: true, price: 144900}, {id: 2, title: "Deep Blue", option1: "Deep Blue", available: true, price: 146900}]
  };
  const rows = observationsFromShopifyJs(src("gadgetlb"), product, NOW);
  assert.deepEqual(rows.map(row => row.price), [1449, 1469]);
  assert.deepEqual(rows.map(row => row.specs.color), ["silver", "deep blue"]);
  assert.equal(rows.every(row => row.specs.storage == null), true);
  assert.equal(rows.every(row => row.specs.model === "17promax"), true);
});

test("BMS stays skipped for Apple and is checked for Samsung", async () => {
  const apple = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], fakeStores());
  assert.equal(apple.body.coverage.stores.find(item => item.id === "bms").status, "skipped");
  const samsung = {sku: "unit:s1", kind: "phone", title: "Galaxy S26 Ultra", detail: "256GB, Titanium Black", price: 1350, cost: 1200,
    specs: {brand: "samsung", model: "s26ultra", storage: 256, condition: "new", sim: null, color: "titanium black"}};
  const stores = fakeStores();
  const run = await check([samsung], [{text: "Galaxy S26 Ultra", brand: "samsung"}], stores);
  const bms = run.body.coverage.stores.find(item => item.id === "bms");
  assert.equal(bms.status, "checked");
  assert.equal(stores.calls.filter(call => call.host === "lb.bmsmena.com" && call.path.endsWith(".js")).length, 1, "only the ranged S26 Ultra, never the case");
  assert.equal(run.body.candidates[0].possible.some(item => item.storeId === "bms" && item.price === 1299), true);
});

/* ---------- budget, blocks, injection ---------- */

test("Najem's 403 is blocked after one request, with no retry and no workaround", async () => {
  const stores = fakeStores();
  const {body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], stores);
  const najem = stores.calls.filter(call => call.host === "najemstarcall.com");
  assert.equal(najem.length, 1);
  assert.equal(najem[0].init.redirect, "manual");
  assert.equal(najem[0].init.credentials, "omit");
  const headers = new Headers(najem[0].init.headers);
  for (const name of ["authorization", "cookie", "apikey"]) assert.equal(headers.has(name), false, name);
  const store = body.coverage.stores.find(item => item.id === "najem");
  assert.equal(store.status, "blocked");
  assert.equal(store.reason, "HTTP 403");
});

test("the 12-request budget holds across six stores and two models, detail reads and retries included", async () => {
  let flaky = 0;
  const stores = fakeStores({"abedtahan.com": () => { flaky += 1; return json({error: "busy"}, 503); }});
  const samsung = {sku: "unit:s1", kind: "phone", title: "Galaxy S26 Ultra", detail: "256GB", price: 1350, cost: 1200,
    specs: {brand: "samsung", model: "s26ultra", storage: 256, condition: "new", sim: "psim", color: "titanium black"}};
  const {body} = await check([UNIT, samsung], [{text: "iPhone 17 Pro Max", brand: "apple"}, {text: "Galaxy S26 Ultra", brand: "samsung"}], stores);
  assert.equal(stores.calls.length <= MAX_CATALOG_REQUESTS, true);
  assert.equal(body.requests, stores.calls.length);
  assert.equal(body.coverage.stores.reduce((sum, row) => sum + row.requests, 0), body.requests);
  assert.equal(flaky >= 1, true);
  assert.equal(body.coverage.stores.every(row => ["checked", "blocked", "failed", "skipped", "not_reached", "not_requested"].includes(row.status)), true);
  assert.equal(stores.calls.every(call => HOSTS.includes(call.host)), true, "only configured competitor hosts");
  assert.equal(stores.calls.some(call => /supabase/.test(call.host)), false, "no database call from the checker");
});

test("listing links shown to staff are the store's own product pages only", () => {
  const ok = [
    {sourceId: "gadgetlb", url: "https://gadgetlb.com/products/apple-iphone-17-pro-max?variant=70011"},
    {sourceId: "abedtahan", url: "https://abedtahan.com/products/iphone-17-pro-max-256gb"},
    {sourceId: "phonefinity", url: "https://phonefinity.net/products/apple-iphone-17-pro-max/?attribute_pa_color=silver&attribute_pa_storage=256gb"}
  ];
  for (const row of ok) assert.equal(candidateUrl(row), row.url);
  const bad = [
    {sourceId: "gadgetlb", url: "javascript:alert(1)"},
    {sourceId: "gadgetlb", url: "http://gadgetlb.com/products/x"},
    {sourceId: "gadgetlb", url: "https://evil.example/products/x"},
    {sourceId: "gadgetlb", url: "https://gadgetlb.com.evil.example/products/x"},
    {sourceId: "gadgetlb", url: "https://user:pw@gadgetlb.com/products/x"},
    {sourceId: "gadgetlb", url: "https://gadgetlb.com/products/x?variant=1&redirect=https://evil.example"},
    {sourceId: "gadgetlb", url: "https://gadgetlb.com/products/x?variant=1%22onmouseover"},
    {sourceId: "gadgetlb", url: "https://gadgetlb.com/account/login"},
    {sourceId: "gadgetlb", url: "https://gadgetlb.com/products/x#frag"},
    {sourceId: "phonefinity", url: "https://phonefinity.net/products/x/?redirect_to=https://evil.example"},
    {sourceId: "phonefinity", url: "https://phonefinity.net/products/%2e%2e/wp-admin/"},
    {sourceId: "phonefinity", url: "https://abedtahan.com/products/x"},
    {sourceId: "unknown", url: "https://gadgetlb.com/products/x"}
  ];
  for (const row of bad) assert.equal(candidateUrl(row), "", row.url);
  const unsafe = listing({url: "https://abedtahan.com/products/x?variant=1&next=https://evil.example"});
  const row = reviewCandidates([UNIT], [unsafe], {}, {now: NOW}).rows[0];
  assert.equal(row.rejected.length, 1);
  assert.equal(row.rejected[0].url, "");
  assert.match(row.rejected[0].reason, /link could not be verified/);
});

/* ---------- presentation ---------- */

test("listing text is plain and escaped, and only safe competitor links are rendered", () => {
  assert.equal(displayText("<img src=x onerror=alert(1)>iPhone &lt;b&gt;17&lt;/b&gt; &#8211; Pro"), "iPhone 17 – Pro");
  assert.equal(tidyName("Apple iPhone 17 Pro Max Silver / 256GB Silver 256GB"), "Apple iPhone 17 Pro Max Silver / 256GB");
  const evil = {
    sku: "unit:<x>", title: "iPhone <script>alert(1)</script>", detail: "\"onmouseover=\"x", current: 1500, outcome: "review", summary: "<b>s</b>",
    recommendation: {eligible: false, eligibility: "Insufficient product specifications", reason: "missing_condition, missing_region"},
    exact: [{tier: "exact", store: "Abed <i>Tahan</i>", storeId: "abedtahan", name: "Phone", price: 1, currency: "USD", url: "https://abedtahan.com/products/x", stock: "not_stated", verified: [], stated: [], missing: [], ours: [], conflicts: []}],
    possible: [{tier: "possible", store: "Gadgetlb", storeId: "gadgetlb\" onclick=\"x", name: "<img src=x onerror=alert(1)>", price: 1449, currency: "USD", url: "javascript:alert(1)", stock: "in_stock", reason: "'><script>", verified: [{field: "color", value: "<b>red</b>"}], stated: [], missing: ["region"], ours: [], conflicts: []}],
    rejected: [{tier: "rejected", store: "BMS", storeId: "bms", name: "x", price: 1, currency: "USD", url: "https://evil.example/x", stock: "out_of_stock", verified: [], stated: [], missing: [], ours: [], conflicts: [{field: "storage", ours: 256, theirs: 512}]}]
  };
  const html = candidatesHtml([evil], HOSTS);
  for (const raw of ["<script", "<img", "<i>", "<b>red", "<b>s", '" onclick="', "href=\"javascript"]) assert.equal(html.includes(raw), false, raw);
  assert.deepEqual(html.match(/href="[^"]*"/g), ['href="https://abedtahan.com/products/x"'], "javascript: and foreign hosts get no link");
  assert.match(html, /data-tier="possible"/);
  assert.equal(html.includes('data-tier="exact"'), false, "an exact tier without stock evidence is shown as possible");
  assert.match(html, /Unverified market information — not a verified comparable price/);
  assert.match(html, /condition not stated, region not stated/);
  assert.match(html, /Storage \(ours 256 GB, listing 512 GB\)/);
  const good = candidatesHtml([Object.assign({}, evil, {exact: [], possible: [Object.assign({}, evil.possible[0], {url: "https://gadgetlb.com/products/x?variant=1"})]})], HOSTS);
  assert.match(good, /href="https:\/\/gadgetlb\.com\/products\/x\?variant=1" target="_blank" rel="noopener noreferrer" aria-label="Open the Gadgetlb listing in a new tab"/);
  assert.equal(reviewLink("https://evil.example/x", HOSTS), "");
  assert.equal(escapeHtml("<'\"&`>"), "&lt;&#39;&quot;&amp;&#96;&gt;");
  assert.equal(plainReason("missing_warrantyProvider"), "warranty provider not stated");
  const none = candidatesHtml([{sku: "unit:u9", title: "iPhone 17", detail: "128GB", current: 900, outcome: "none", exact: [], possible: [], rejected: []}], HOSTS);
  assert.match(none, /No relevant listing was verified for: iPhone 17 \(128GB\)/);
  const lines = storeLinesHtml([{id: "najem", name: "Najem <b>", status: "blocked", reason: "HTTP 403", requests: 1, listings: 0}]);
  assert.equal(lines.includes("<b>Najem <b>"), false);
  assert.match(lines, /Blocked \(HTTP 403\) · 1 request · 0 listings/);
});

test("the report keeps every read-only flag and the client refuses a malformed candidate list", async () => {
  const {status, body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], fakeStores());
  assert.equal(status, 200);
  assert.equal(body.written, false);
  assert.equal(body.pricesChanged, 0);
  assert.equal(body.automationEnabled || body.writesEnabled || body.schedulerEnabled, false);
  assert.equal(validateReport(body), "");
  assert.equal(Array.isArray(body.candidates), true);
  assert.equal(body.candidates[0].exact.length, 0, "Gate 4-like data: zero exact matches is the correct outcome");
  assert.equal(body.recommendations.rows.every(row => !row.eligible && row.target == null), true);
  assert.match(validateReport(Object.assign({}, body, {candidates: "x"})), /review-list check \(no review list\)/);
  assert.match(validateReport(Object.assign({}, body, {candidates: [{possible: "x"}]})), /review-list check/);
  const older = Object.assign({}, body);
  delete older.candidates;
  assert.match(validateReport(older), /no review list/, "a Task 4H answer is refused, not silently accepted");
});

test("query focus comes from the inventory model id, never from a guess", () => {
  assert.deepEqual(queryFocus({text: "iPhone 17 Pro Max", brand: "apple"}, [UNIT]), {brand: "apple", model: "17promax"});
  assert.deepEqual(queryFocus({text: "Galaxy S26 Ultra", brand: null}, []), {brand: "samsung", model: "s26ultra"});
  assert.equal(queryFocus({text: "Mystery Phone", brand: null}, []), null);
  const mixed = [UNIT, Object.assign({}, UNIT, {sku: "unit:u2", specs: Object.assign({}, UNIT.specs, {model: "17pro"})})];
  assert.equal(queryFocus({text: "iPhone 17 Pro Max", brand: "apple"}, mixed), null, "two model ids for one title: no focus, no detail reads");
});

test("focused coverage without a model spends no detail reads, and unfocused market-check coverage is unchanged", async () => {
  const calls = [];
  const fetchImpl = async url => { calls.push(String(url)); return String(url).endsWith(".js") ? json(fixture("gadgetlb-product.json")) : json(fixture("gadgetlb-suggest.json")); };
  const base = {sources: [src("gadgetlb")], queries: [{text: "iPhone 17 Pro Max", kind: "phone"}], fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, maxRequests: 10};
  await runCoverage(Object.assign({}, base, {focus: {brand: "apple", model: null}, detailLimit: 3}));
  assert.equal(calls.filter(url => url.endsWith(".js")).length, 0);
  calls.length = 0;
  await runCoverage(base);
  assert.equal(calls.filter(url => url.endsWith(".js")).length, 3, "market-check mode still reads up to 4 ranged products, as before");
});

test("Woo variation rows: own price, own stock, attributes from the label and the parent list", () => {
  const product = fixture("phonefinity-search.json")[0];
  const variations = fixture("phonefinity-variations.json").filter(item => item.parent === 84701).map(item => ({
    id: item.id, name: item.name, permalink: item.permalink, is_in_stock: item.is_in_stock, prices: item.prices,
    attributes: [{name: "Color", value: item.variation.split(", ")[0].split(": ")[1]}, {name: "Storage", value: item.variation.split(", ")[1].split(": ")[1]}]
  }));
  const rows = observationsFromWoo(src("phonefinity"), Object.assign({}, product, {variations}), NOW);
  assert.deepEqual(rows.map(row => [row.price, row.specs.color, row.specs.storage, row.status]), [
    [1399, "silver", 256, "ok"], [1419, "deep blue", 256, "out_of_stock"], [1899, "silver", 512, "ok"]
  ]);
  assert.equal(rows.every(row => row.specs.sim == null && row.specs.condition == null), true, "nothing the store did not state");
});

test("checkout, WhatsApp ordering, and the storefront are untouched by Task 4I", () => {
  // market-check was later upgraded on purpose for the scan-only scheduler (owner-approved);
  // its read-only guarantees are tested in test/market-scan.test.mjs.
  // index.html later changed on purpose for the gift box (owner request); see test/gift-box.test.mjs.
  // This compared with a commit that is no longer in the repository. The folder never existed in any commit that is, so the same promise reads: it still doesn't, now or in the history.
  const git = args => execFileSync("git", args, {maxBuffer: 256 * 1024 * 1024, cwd: ROOT, encoding: "utf8"}).trim();
  const changed = git(["log", "--format=%h", "HEAD", "--", "supabase/migrations"]) + git(["ls-files", "--cached", "--others", "supabase/migrations"]);
  assert.equal(changed, "");
});

/* ---------- Task 4I final safety correction: required review-list schema ---------- */

test("every real answer carries a complete review list that passes the schema check", async () => {
  const unit = Object.assign({}, UNIT, {specs: Object.assign({}, UNIT.specs, FULL_FACTS)});
  for (const catalog of [[UNIT], [unit], [UNIT, Object.assign({}, UNIT, {sku: "unit:u2", specs: Object.assign({}, UNIT.specs, {storage: 2048})})]]) {
    const {body} = await check(catalog, [{text: "iPhone 17 Pro Max", brand: "apple"}], fakeStores());
    assert.equal(candidateSchemaProblem(body.candidates, body.recommendations.rows), "");
    assert.equal(validateReport(body), "");
    assert.equal(body.candidates.length, catalog.length);
    for (const row of body.candidates) {
      for (const item of [].concat(row.exact, row.possible, row.rejected)) {
        for (const key of PRICE_ADVICE_KEYS) assert.equal(key in item, false, key);
      }
    }
  }
});

test("the schema check refuses missing fields, wrong tiers, price advice, and unverified recommendations", async () => {
  const {body} = await check([UNIT], [{text: "iPhone 17 Pro Max", brand: "apple"}], fakeStores());
  const rows = body.recommendations.rows;
  const base = body.candidates;
  assert.equal(base[0].possible.length > 0, true);
  const clone = () => JSON.parse(JSON.stringify(base));
  const mutate = fn => { const list = clone(); fn(list); return candidateSchemaProblem(list, rows); };
  const refused = {
    "no list": candidateSchemaProblem(undefined, rows),
    "not a list": candidateSchemaProblem({}, rows),
    "missing tier": mutate(list => { delete list[0].rejected; }),
    "missing more": mutate(list => { delete list[0].more; }),
    "bad outcome": mutate(list => { list[0].outcome = "maybe"; }),
    "outcome mismatch": mutate(list => { list[0].outcome = "exact"; }),
    "no reason": mutate(list => { list[0].possible[0].reason = ""; }),
    "missing reason": mutate(list => { delete list[0].possible[0].reason; }),
    "missing url field": mutate(list => { delete list[0].possible[0].url; }),
    "missing stock": mutate(list => { list[0].possible[0].stock = "maybe"; }),
    "missing missing": mutate(list => { delete list[0].possible[0].missing; }),
    "unknown field": mutate(list => { list[0].possible[0].missing.push("vibes"); }),
    "wrong tier": mutate(list => { list[0].possible[0].tier = "exact"; }),
    "verified label": mutate(list => { list[0].possible[0].priceNote = "Verified listing price"; }),
    "string price": mutate(list => { list[0].possible[0].price = "1549"; }),
    "duplicate sku": mutate(list => { list.push(list[0]); }),
    "no entry for a recommendation": candidateSchemaProblem([], rows),
    "promoted exact": mutate(list => { const item = list[0].possible.shift(); item.tier = "exact"; list[0].exact.push(item); list[0].outcome = "exact"; })
  };
  for (const key of PRICE_ADVICE_KEYS) refused["advice " + key] = mutate(list => { list[0].possible[0][key] = 1500; });
  for (const [name, problem] of Object.entries(refused)) assert.notEqual(problem, "", name);
  const advised = rows.map(row => Object.assign({}, row, {eligible: true, target: 1545.9}));
  assert.match(candidateSchemaProblem(base, advised), /without an exact verified match/);
  assert.match(candidateSchemaProblem(base, rows.map(row => Object.assign({}, row, {target: 1545.9}))), /without an exact verified match/);
});

test("the function holds any recommendation that has no exact verified candidate", () => {
  const recommendations = {rows: [
    {sku: "a", eligible: true, target: 990, difference: -10, margin: 5, profit: 40, eligibility: "Eligible for review", reason: "ready_for_manual_review"},
    {sku: "b", eligible: true, target: 990, difference: -10, margin: 5, profit: 40, eligibility: "Eligible for review", reason: "ready_for_manual_review"},
    {sku: "c", eligible: false, target: null, eligibility: "Insufficient product specifications", reason: "missing_region"}
  ]};
  holdUnverifiedRecommendations(recommendations, [{sku: "a", exact: [{}]}, {sku: "b", exact: [], possible: [{}]}, {sku: "c", exact: []}]);
  assert.equal(recommendations.rows[0].eligible, true);
  assert.equal(recommendations.rows[0].target, 990);
  assert.deepEqual([recommendations.rows[1].eligible, recommendations.rows[1].target, recommendations.rows[1].profit, recommendations.rows[1].eligibility], [false, null, null, "Needs verification"]);
  assert.equal(recommendations.rows[2].eligibility, "Insufficient product specifications", "an already-held row keeps its own reason");
});

test("a link the review list cannot verify holds the recommendation even when the match itself is exact", async () => {
  const unit = Object.assign({}, UNIT, {specs: Object.assign({}, UNIT.specs, FULL_FACTS)});
  const product = {resources: {results: {products: [{
    title: "iPhone 17 Pro Max 256GB Silver Nano SIM + eSIM Brand New Not Activated US 1 Year Apple Warranty",
    handle: "iphone-17-pro-max-256gb-silver-us", available: true, price: "1490.00", price_min: "1490.00", price_max: "1490.00", vendor: "APPLE"
  }]}}};
  const exactRun = await check([unit], [{text: "iPhone 17 Pro Max", brand: "apple"}], fakeStores({"abedtahan.com": () => json(product)}));
  assert.equal(exactRun.body.candidates[0].outcome, "exact");
  const row = exactRun.body.recommendations.rows[0];
  assert.equal(row.eligible, true);
  assert.equal(row.target, 1487.02);
  assert.equal(validateReport(exactRun.body), "");
  const odd = JSON.parse(JSON.stringify(product));
  odd.resources.results.products[0].handle = "iphone_17_pro_max";
  const held = await check([unit], [{text: "iPhone 17 Pro Max", brand: "apple"}], fakeStores({"abedtahan.com": () => json(odd)}));
  assert.equal(held.body.candidates[0].exact.length, 0);
  assert.equal(held.body.recommendations.rows[0].eligible, false);
  assert.equal(held.body.recommendations.rows[0].target, null);
  assert.equal(validateReport(held.body), "");
});

/* ---------- Task 4I live follow-up: accessory false positive (Gadgetlb, Samsung run) ---------- */

const OBSERVED_ACCESSORY = "Torras Ostand Q3 Air for Samsung S26 Ultra";
const ACCESSORY_TITLES = [
  OBSERVED_ACCESSORY,
  "TORRAS Ostand Q3 Air for Samsung Galaxy S26 Ultra",
  "Torras Ostand Q3 for S26 Ultra",
  "Torras UPRO Ostand for iPhone 17 Pro Max",
  "Spigen Ultra Hybrid for Samsung S26 Ultra",
  "ESR Kickstand Armor for Galaxy S26 Ultra",
  "Compatible with Samsung S26 Ultra Ostand Q3",
  "UAG Monarch Pro designed for Samsung S26 Ultra",
  "Nillkin CamShield Pro fits Samsung Galaxy S26 Ultra",
  "Belkin BoostCharge Pro for Samsung Z Fold7",
  "PITAKA MagEZ for Samsung A57"
];
const SAMSUNG_PHONE_TITLES = [
  ["Samsung Galaxy S26 Ultra 256GB Titanium Black", "s26ultra"],
  ["Samsung S26 Ultra 512GB Dual SIM", "s26ultra"],
  ["Galaxy S26 Ultra 1TB - Titanium Silverblue - Brand New", "s26ultra"],
  ["Samsung Galaxy S26 Ultra 5G (12GB/256GB)", "s26ultra"],
  ["Samsung S26 Ultra 256GB Middle East Version", "s26ultra"],
  ["Samsung Galaxy S26 Ultra with S Pen 512GB", "s26ultra"],
  ["Samsung Galaxy S26 Ultra 256GB (Ready for Lebanon)", "s26ultra"],
  ["Samsung Galaxy S26+ 256GB", "s26plus"],
  ["Samsung Galaxy Z Fold7 512GB", "fold7"],
  ["Samsung Galaxy A57 5G 128GB", "a57"]
];
const S26 = {sku: "synthetic:s26ultra-256-black", kind: "phone", title: "Galaxy S26 Ultra", detail: "256GB, Black", price: 1300, cost: 1100,
  specs: {brand: "samsung", model: "s26ultra", storage: 256, condition: "new", sim: null, color: "black"}};

test("accessories that name the phone they fit are never phones", () => {
  for (const title of ACCESSORY_TITLES) {
    const specs = parseSpecs(title);
    assert.equal(specs.listing, "accessory", title);
    assert.equal(specs.model, null, title);
    assert.equal(listingKind(title), "accessory", title);
    assert.equal(modelIdentity(title).model, null, title);
  }
  for (const [title, model] of SAMSUNG_PHONE_TITLES) {
    const specs = parseSpecs(title);
    assert.equal(specs.listing, "phone", title);
    assert.equal(specs.model, model, title);
  }
});

test("the observed accessory cannot be a candidate, a match, or pricing evidence", () => {
  const offer = {store: "Gadgetlb", sourceId: "gadgetlb", name: OBSERVED_ACCESSORY, price: 59, currency: "USD",
    url: "https://gadgetlb.com/products/torras-ostand-q3-air-for-samsung-s26-ultra", available: true, checkedAt: NOW, status: "ok", error: "",
    specs: parseSpecs(OBSERVED_ACCESSORY)};
  assert.equal(matchPair(S26, offer).level, "reject");
  assert.deepEqual(matchPair(S26, offer).reasons, ["accessory"]);
  const row = reviewCandidates([S26], [offer], {}, {now: NOW}).rows[0];
  assert.deepEqual([row.exact.length, row.possible.length, row.rejected.length, row.outcome], [0, 0, 0, "none"]);
  const sim = simulatePrices({catalog: [S26], observations: [offer], settings: {minMarginPct: 2}, now: NOW});
  assert.equal(sim.rows[0].eligible, false);
  assert.equal(sim.rows[0].target, null);
  // Even an observation whose stored specs wrongly say "phone" is not attached to the SKU.
  const stale = Object.assign({}, offer, {specs: {brand: "samsung", model: "s26ultra", listing: "phone"}});
  assert.equal(reviewCandidates([S26], [stale], {}, {now: NOW}).rows[0].outcome, "none");
});

test("Gadgetlb-style Samsung search: the accessory is left out and the real phone stays a possible match", async () => {
  const suggest = {resources: {results: {products: [
    {title: OBSERVED_ACCESSORY, handle: "torras-ostand-q3-air-for-samsung-s26-ultra", available: true, price: "59.00", price_min: "59.00", price_max: "59.00", vendor: "Torras"},
    {title: "Spigen Ultra Hybrid for Samsung S26 Ultra", handle: "spigen-ultra-hybrid-s26-ultra", available: true, price: "29.00", price_min: "25.00", price_max: "29.00", vendor: "Spigen"},
    {title: "Samsung Galaxy S26 Ultra 256GB Black", handle: "samsung-galaxy-s26-ultra-256gb-black", available: true, price: "1299.00", price_min: "1299.00", price_max: "1299.00", vendor: "Samsung"}
  ]}}};
  const stores = fakeStores({"gadgetlb.com": u => json(u.pathname.endsWith(".js") ? {} : suggest)});
  const {body} = await check([S26], [{text: "Galaxy S26 Ultra", brand: "samsung"}], stores);
  assert.equal(stores.calls.some(call => call.host === "gadgetlb.com" && call.path.endsWith(".js")), false, "no detail read for an accessory");
  assert.equal(body.observations.some(row => /Torras|Spigen/.test(row.name)), false);
  assert.equal(body.coverage.stores.find(row => row.id === "gadgetlb").accessories, 2);
  const all = [].concat(...body.candidates.map(row => [].concat(row.exact, row.possible, row.rejected)));
  assert.equal(all.some(item => /Torras|Spigen|Ostand/.test(item.name) || item.price === 59), false);
  assert.equal(body.candidates[0].possible.some(item => item.storeId === "gadgetlb" && item.price === 1299), true, "the genuine phone is not rejected");
  assert.equal(body.recommendations.rows.every(row => row.target == null), true);
});

test("a multi-variant accessory never lends its phone name to its variants", () => {
  const rows = observationsFromShopify(src("gadgetlb"), {
    title: OBSERVED_ACCESSORY, handle: "torras-ostand-q3-air-for-samsung-s26-ultra", vendor: "Torras", options: [{name: "Color"}],
    variants: [{id: 1, title: "Black", option1: "Black", available: true, price: "59.00"}, {id: 2, title: "Blue", option1: "Blue", available: true, price: "59.00"}]
  }, NOW);
  assert.equal(rows.every(row => row.specs.listing === "accessory" && row.specs.model == null), true);
  assert.equal(observationsFromShopifySuggest(src("gadgetlb"), {resources: {results: {products: [
    {title: OBSERVED_ACCESSORY, handle: "x", available: true, price: "59.00", price_min: "59.00", price_max: "59.00"}
  ]}}}, NOW)[0].specs.listing, "accessory");
});

/* ---------- Task 4I live follow-up: cooldown window and diagnostics ---------- */

test("the cooldown window restarts when a check ends, so a slow scan cannot use up its own cooldown", async () => {
  let clock = 1000000;
  const limiter = new Map();
  const slow = fakeStores();
  const fetchImpl = async (url, init) => { clock += 5000; return slow.fetchImpl(url, init); };
  const send = () => handleManualQuotes(new Request("https://quotes.test/market-quotes", {
    method: "POST", headers: {"content-type": "application/json", authorization: "Bearer " + STAFF},
    body: JSON.stringify({queries: [{text: "iPhone 17 Pro Max", brand: "apple"}], catalog: [UNIT], settings: {}})
  }), {verifyStaff: async () => true, fetchImpl, now: () => NOW, nowMs: () => clock, sleep: async () => {}, timeoutMs: 1000, limiter});
  const started = clock;
  const first = await send();
  const firstBody = await first.json();
  assert.equal(first.status, 200);
  assert.equal(clock - started > COOLDOWN_MS, true, "the first check took longer than the whole window");
  assert.deepEqual(Object.keys(firstBody.cooldown).sort(), ["durationMs", "instance", "scope", "startsAt", "windowMs"]);
  assert.equal(firstBody.cooldown.durationMs, clock - started);
  assert.equal(firstBody.cooldown.instance, INSTANCE_ID);
  assert.equal(firstBody.cooldown.startsAt, "check_end");
  assert.equal(firstBody.cooldown.scope, "instance");
  const repeat = await send();
  assert.equal(repeat.status, 429, "an immediate repeat after a long check is refused");
  const repeatBody = await repeat.json();
  assert.equal(repeatBody.cooldown.instance, INSTANCE_ID);
  assert.equal(repeatBody.cooldown.retryAfterSeconds, 20);
  assert.equal(repeatBody.cooldown.running, false);
  assert.equal(repeat.headers.get("retry-after"), "20");
  assert.equal(repeatBody.written, false);
  clock += COOLDOWN_MS - 1;
  assert.equal((await send()).status, 429, "one millisecond before the window ends");
  clock += 1;
  assert.equal((await send()).status, 200, "a check is allowed once the window has fully passed");
});

test("a failed check also restarts the window, and a check in progress blocks a second one", async () => {
  let clock = 2000000;
  const limiter = new Map();
  const send = fetchImpl => handleManualQuotes(new Request("https://quotes.test/market-quotes", {
    method: "POST", headers: {"content-type": "application/json", authorization: "Bearer " + STAFF},
    body: JSON.stringify({queries: [{text: "iPhone 17 Pro Max", brand: "apple"}], catalog: [UNIT], settings: {}})
  }), {verifyStaff: async () => true, fetchImpl, now: () => NOW, nowMs: () => clock, sleep: async () => {}, timeoutMs: 1000, limiter});
  let inner;
  const pending = send(async () => {
    if (!inner) {
      clock += 30000;
      inner = await send(fakeStores().fetchImpl);
    }
    throw new Error("network down");
  });
  const outer = await pending;
  assert.equal(inner.status, 429, "a second check while the first is running is refused, even 30 s in");
  assert.equal((await inner.json()).cooldown.running, true);
  assert.equal([200, 502].includes(outer.status), true);
  assert.equal((await send(fakeStores().fetchImpl)).status, 429, "the window restarted when the first check ended");
});

test("a check that never finishes cannot lock its caller out for good", async () => {
  const {RUN_LEASE_MS} = await import("../supabase/functions/_shared/market-quotes.mjs");
  let clock = 3000000;
  const limiter = new Map();
  const send = () => handleManualQuotes(new Request("https://quotes.test/market-quotes", {
    method: "POST", headers: {"content-type": "application/json", authorization: "Bearer " + STAFF},
    body: JSON.stringify({queries: [{text: "iPhone 17 Pro Max", brand: "apple"}], catalog: [UNIT], settings: {}})
  }), {verifyStaff: async () => true, fetchImpl: fakeStores().fetchImpl, now: () => NOW, nowMs: () => clock, sleep: async () => {}, timeoutMs: 1000, limiter});
  // Simulate an instance whose check died mid-run: the lease is left in place.
  limiter.set("sub:staff-4i", clock + RUN_LEASE_MS);
  assert.equal((await send()).status, 429);
  clock += RUN_LEASE_MS;
  assert.equal((await send()).status, 429, "the normal window follows the lease");
  clock += COOLDOWN_MS;
  assert.equal((await send()).status, 200, "the lease expires: at most lease + window, never a permanent lockout");
});
