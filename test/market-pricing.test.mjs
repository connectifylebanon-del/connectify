import test from "node:test";
import assert from "node:assert/strict";
import {execSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {ROOT} from "./env.mjs";
import {
  DEFAULT_SETTINGS, undercut, toUsd, parseSpecs, observationsFromWoo, observationsFromShopify,
  observationsFromShopifySuggest, observationsFromShopifyJs, coverageQueries, coverageUrl,
  decideRecord, parseManualCsv, matchPair, evaluate, canApply, canRestore, applyVerifiedFacts,
  inspectStored, confirmReadback, schedulerDecision, selectCoverageBatch, simulatePrices
} from "../market/engine.mjs";
import {runCoverage} from "../market/coverage.mjs";

const phone = {
  sku: "unit:u12", kind: "phone", ref: {unit: "u12"}, title: "iPhone 17 Pro Max",
  detail: "256GB, Silver, new, psim", price: 1542, cost: 1400,
  specs: {brand: "apple", model: "17promax", storage: 256, ram: null, condition: "new", sim: "psim", color: "silver", warrantyYears: null, region: null}
};

function quote(overrides) {
  const specs = Object.assign({
    brand: "apple", model: "17promax", storage: 256, ram: null, condition: "new", sim: "psim", color: "silver", warrantyYears: null, region: null
  }, overrides.specs || {});
  return Object.assign({
    store: "Najem Starcall", name: "iPhone 17 Pro Max 256GB Silver 1 SIM New", price: 1515, currency: "USD",
    url: "https://najemstarcall.com/product/iphone-17-pro-max", available: true, checkedAt: "2026-10-15T09:00:00Z",
    status: "ok", error: "", specs
  }, overrides, {specs});
}

const identity = {warrantyYears: 1, warrantyProvider: "apple", region: "us", activation: "inactive"};
function withIdentity(item, extra = {}) {
  return Object.assign({}, item, extra, {specs: Object.assign({}, item.specs, identity, extra.specs || {})});
}
function readyQuote(overrides = {}) {
  return quote(Object.assign({}, overrides, {specs: Object.assign({}, identity, overrides.specs || {})}));
}

test("price tiers use one band and never invent a missing price", () => {
  assert.equal(undercut(80).target, 78.4);
  assert.equal(undercut(100).rate, 0.02);
  assert.equal(undercut(100.01).rate, 0.01);
  assert.equal(undercut(500).rate, 0.01);
  assert.equal(undercut(500).target, 495);
  assert.equal(undercut(500.01).rate, 0.005);
  assert.equal(undercut(1000).rate, 0.005);
  assert.equal(undercut(1000).target, 995);
  assert.equal(undercut(99.99).rate, 0.02);
  assert.equal(undercut(1542).rate, 0.002);
  assert.equal(undercut(1542).target, 1538.92);
  assert.equal(undercut(1000.01).rate, 0.002);
  assert.equal(undercut(0).ok, false);
  assert.equal(undercut(null).ok, false);
  assert.equal(DEFAULT_SETTINGS.automationEnabled, false);
  assert.equal(DEFAULT_SETTINGS.writesEnabled, false);
});

test("an eSIM-only listing does not match a physical SIM unit", () => {
  const esim = quote({name: "iPhone 17 Pro Max 256GB Silver eSIM only New", specs: {sim: "esim"}});
  assert.equal(matchPair(phone, esim).level, "reject");
  assert.equal(matchPair(phone, esim).reasons.includes("conflict_sim"), true);
  const otherStorage = quote({specs: {storage: 512}});
  assert.equal(matchPair(phone, otherStorage).reasons.includes("conflict_storage"), true);
  const used = quote({specs: {condition: "used"}});
  assert.equal(matchPair(phone, used).level, "reject");
  const missingSim = quote({specs: {sim: null}});
  assert.equal(matchPair(phone, missingSim).level, "review");
  const exact = quote({});
  assert.equal(matchPair(phone, exact).level, "review");
  assert.equal(matchPair(phone, exact).reasons.includes("missing_warrantyYears"), true);
  assert.equal(matchPair(phone, exact).reasons.includes("missing_region"), true);
  assert.equal(matchPair(phone, exact).reasons.includes("missing_activation"), true);
  const ready = quote({specs: {warrantyYears: 1, warrantyProvider: "apple", region: "us", activation: "inactive"}});
  const readyPhone = Object.assign({}, phone, {specs: Object.assign({}, phone.specs, ready.specs)});
  assert.equal(matchPair(readyPhone, ready).level, "high");
});

test("names are parsed without treating a different variant as the same phone", () => {
  const parsed = parseSpecs("Apple iPhone 17 Pro Max 256GB 1 SIM UK Apple warranty (2 Years Warranty) Silver New Not Active");
  assert.equal(parsed.model, "17promax");
  assert.equal(parsed.storage, 256);
  assert.equal(parsed.sim, "psim");
  assert.equal(parsed.region, "uk");
  assert.equal(parsed.warrantyYears, 2);
  assert.equal(parsed.warrantyProvider, "apple");
  assert.equal(parsed.activation, "inactive");
  assert.equal(parsed.condition, "new");
  assert.equal(parsed.color, "silver");
  assert.equal(parseSpecs("iPhone 17 Pro Max 256GB Space Black").color, "space black");
  assert.equal(parseSpecs("Refurbished iPhone 13 128GB").color, null);
  assert.equal(parseSpecs("Refurbished iPhone 13 128GB").condition, "refurb");
  assert.equal(matchPair(phone, {specs: parsed}).level, "review");
  assert.equal(matchPair(phone, {specs: parsed}).reasons.includes("missing_region"), true);
  assert.equal(matchPair(phone, {specs: parsed}).reasons.includes("missing_warrantyYears"), true);
  const stated = parseSpecs("iPhone 17 Pro Max 256GB Silver 1 SIM New");
  assert.equal(matchPair(phone, {specs: stated}).level, "review");
  assert.equal(matchPair(phone, {specs: stated}).reasons.includes("missing_warrantyYears"), true);
  const unverified = applyVerifiedFacts(phone, {verified: false, warrantyYears: 2, region: "uk"});
  assert.equal(unverified.specs.warrantyYears, null);
  assert.equal(unverified.price, 1542);
  const verified = applyVerifiedFacts(phone, {verified: true, warrantyYears: 2, warrantyProvider: "apple", region: "uk", activation: "inactive", sim: "esim"});
  assert.equal(verified.specs.warrantyYears, 2);
  assert.equal(verified.specs.region, "uk");
  assert.equal(verified.specs.sim, "psim");
  assert.equal(verified.price, 1542);
  assert.equal(matchPair(verified, {specs: parsed}).level, "high");
  const ram = parseSpecs("Samsung Galaxy A56 8/256GB");
  assert.equal(ram.ram, 8);
  assert.equal(ram.storage, 256);
  assert.equal(ram.model, "a56");
  const esim = parseSpecs("iPhone 17 Pro Max 256GB eSIM only");
  assert.equal(esim.sim, "esim");
  assert.equal(parseSpecs("iPhone 17 Pro Max Clear Case").model, null);
  assert.equal(parseSpecs("iPhone 17 Pro Max Clear Case").listing, "accessory");
  assert.equal(parseSpecs("Privacy glass for iPhone 17 Pro Max").listing, "accessory");
  assert.equal(parseSpecs("iPhone 17 Pro Max 256GB (Sim + Esim) Silver").sim, "psim");
  assert.equal(parseSpecs("iPhone 17 Pro Max 256GB eSIM only Silver").sim, "esim");
  assert.equal(parseSpecs("Apple iPhone 17 Pro Max 256GB 1SIM / E-SIM").sim, "psim");
  const unstated = parseSpecs("iPhone 17 Pro Max 256GB Silver 1 SIM");
  assert.equal(unstated.condition, null);
  assert.equal(matchPair(phone, {name: "iPhone 17 Pro Max 256GB Silver 1 SIM", specs: unstated}).level, "review");
  assert.equal(matchPair(phone, {name: "iPhone 17 Pro Max 256GB Silver 1 SIM", specs: unstated}).reasons.includes("missing_condition"), true);
  const active = parseSpecs("iPhone 17 Pro Max 256GB Silver eSIM Active");
  assert.equal(active.condition, null);
  assert.equal(active.activation, "active");
  assert.equal(active.sim, "esim");
  assert.equal(parseSpecs("iPhone 17 Pro Max 256GB Silver Not Active").activation, "inactive");
  assert.notEqual(parseSpecs("iPhone 17 Pro Max 256GB Silver Not Active").condition, "new");
  const accessory = parseSpecs("Clear Case for iPhone 17 Pro Max");
  assert.equal(matchPair(phone, {name: "Clear Case for iPhone 17 Pro Max", specs: accessory}).reasons[0], "accessory");
  assert.equal(parseSpecs("Samsung 25W USB-C Charger").model, null);
  assert.equal(parseSpecs("10-in-1 Protection Kit for iPhone 17 Pro Max").model, null);
});

test("the lowest verified in-stock quote sets the recommendation", () => {
  const high = readyQuote({store: "Class Cellulars", price: 1600, url: "https://classcellulars.com/p/1"});
  const lower = readyQuote({store: "Gadgetlb", price: 1500, url: "https://gadgetlb.com/p/1"});
  const soldOut = readyQuote({store: "Phonefinity", price: 1400, url: "https://phonefinity.net/p/1", available: false, status: "out_of_stock"});
  const ambiguous = readyQuote({store: "Abed Tahan", price: 1300, url: "https://abedtahan.com/p/1", specs: {sim: null}});
  const failed = {store: "BMS", name: "Galaxy", price: null, currency: "USD", url: "", available: null, status: "failed", error: "timeout", specs: {}};
  const result = evaluate([withIdentity(phone)], [high, lower, soldOut, ambiguous, failed], {minMarginPct: 2}, []);
  const proposal = result.proposals[0];
  assert.equal(proposal.competitor, 1500);
  assert.equal(proposal.store, "Gadgetlb");
  assert.equal(proposal.target, 1497);
  assert.equal(proposal.confidence, "high");
  assert.equal(proposal.block, null);
  assert.equal(proposal.sources.some(source => source.price === 1400), false);
  assert.equal(result.matches.some(match => match.level === "exclude" && match.reasons.includes("out_of_stock")), true);
  assert.equal(result.matches.some(match => match.obs.store === "Abed Tahan" && match.level === "review"), true);
  const twin = withIdentity(phone, {sku: "unit:u13", ref: {unit: "u13"}});
  const both = evaluate([withIdentity(phone), twin], [readyQuote({price: 1515})], {minMarginPct: 2}, []);
  assert.equal(both.proposals.every(row => row.competitor === 1515 && row.target === 1511.97), true);
});

test("missing cost, a thin margin, a jump, or a currency without a rate blocks the change", () => {
  const row = readyQuote({price: 1515});
  const noCost = evaluate([withIdentity(phone, {cost: null})], [row], {minMarginPct: 5}, []);
  assert.equal(noCost.proposals[0].block, "missing_cost");
  const tight = evaluate([withIdentity(phone, {cost: 1490})], [row], {minMarginPct: 5}, []);
  assert.equal(tight.proposals[0].block, "below_margin");
  assert.equal(tight.proposals[0].explanation.includes("minimum margin"), true);
  const loss = evaluate([withIdentity(phone, {cost: 1600})], [row], {minMarginPct: 2}, []);
  assert.equal(loss.proposals[0].block, "negative_profit");
  assert.equal(loss.proposals[0].target > 0, true);
  const caseQuote = quote({name: "Clear Case for iPhone 17 Pro Max", price: 25, url: "https://gadgetlb.com/case", specs: parseSpecs("Clear Case for iPhone 17 Pro Max")});
  const ignored = evaluate([phone], [caseQuote], {minMarginPct: 2}, []);
  assert.equal(ignored.proposals[0].confidence, "none");
  assert.equal(ignored.proposals[0].target, null);
  const reviewOnly = evaluate([phone], [quote({specs: {condition: null}})], {minMarginPct: 2}, []);
  assert.equal(reviewOnly.proposals[0].confidence, "review");
  assert.equal(reviewOnly.proposals[0].target, null);
  assert.equal(reviewOnly.proposals[0].reviewPrice, 1515);
  assert.equal(reviewOnly.proposals[0].reasons.includes("missing_condition"), true);
  const sudden = evaluate([withIdentity(phone)], [row], {minMarginPct: 2}, [{store: row.store, url: row.url, currency: "USD", price: 1000, checkedAt: "2026-10-14T09:00:00Z"}]);
  assert.equal(sudden.proposals[0].block, "no_verified_price");
  assert.equal(sudden.proposals[0].notes.includes("sudden_change"), true);
  const older = readyQuote({price: 1000, checkedAt: "2026-10-14T09:00:00Z"});
  const newer = readyQuote({price: 1515, checkedAt: "2026-10-15T09:00:00Z"});
  const stale = evaluate([withIdentity(phone)], [older, newer], {minMarginPct: 2}, [older, newer]);
  assert.equal(stale.proposals[0].block, "no_verified_price");
  assert.equal(stale.proposals[0].competitor, null);
  const lbp = readyQuote({price: 135000000, currency: "LBP"});
  assert.equal(evaluate([withIdentity(phone)], [lbp], {minMarginPct: 2}, []).proposals[0].block, "no_verified_price");
  const converted = evaluate([withIdentity(phone)], [lbp], {minMarginPct: 2, lbpPerUsd: 90000, lbpRateVerified: true}, []);
  assert.equal(converted.proposals[0].competitor, 1500);
  assert.equal(toUsd(100, "EUR", {}).reason, "unsupported_currency");
});

test("manual approval does not require scheduled automation, and automatic updates stay off", () => {
  const proposal = evaluate([withIdentity(phone)], [readyQuote({price: 1515})], {minMarginPct: 2}, []).proposals[0];
  const manual = canApply(proposal, DEFAULT_SETTINGS, "approved", "manual");
  assert.equal(manual.ok, true);
  assert.equal(manual.mode, "manual");
  assert.equal(manual.price, proposal.target);
  assert.equal(Object.hasOwn(manual, "qty"), false);
  assert.equal(JSON.stringify(manual).includes("C-"), false);
  assert.equal(canApply(proposal, DEFAULT_SETTINGS, "approved", "automatic").reason, "automation_disabled");
  const open = Object.assign({}, DEFAULT_SETTINGS, {automationEnabled: true, writesEnabled: true, minMarginPct: 2, productAuto: {}});
  assert.equal(canApply(proposal, open, "approved", "automatic").reason, "product_disabled");
  open.productAuto = {"unit:u12": true};
  assert.equal(canApply(proposal, open, "approved", "automatic").ok, true);
  open.appliedKeys = [manual.key];
  assert.equal(canApply(proposal, open, "approved", "manual").reason, "already_applied");
  assert.equal(canRestore({sku: phone.sku, previous: 1542, ref: phone.ref, kind: "phone"}).price, 1542);
  assert.equal(canRestore({sku: phone.sku}).reason, "no_previous_price");
});

test("approved and rejected decisions survive a second session, and a manual apply is refused without approval", () => {
  const audit = {settings: {automation_enabled: false, writes_enabled: false}, flags: {}, decisions: []};
  assert.equal(decideRecord(audit, {staff: false, status: "approved", sku: "unit:u12", target: 1511.97}).reason, "staff only");
  const approved = decideRecord(audit, {staff: true, status: "approved", sku: "unit:u12", target: 1511.97, previous: 1542, now: "2026-10-15T10:00:00Z"});
  assert.equal(approved.ok, true);
  const second = {settings: audit.settings, flags: audit.flags, decisions: audit.decisions};
  assert.equal(decideRecord(second, {staff: true, status: "applied", sku: "unit:u12", target: 1511.97, previous: 1542, applyKey: "k1", mode: "manual"}).reason, "price changes use market_commit_price");
  assert.equal(decideRecord(second, {staff: true, status: "restored", sku: "unit:u12", target: 1542, previous: 1511.97, mode: "manual"}).reason, "price changes use market_commit_price");
  assert.equal(decideRecord(second, {staff: true, status: "applied", sku: "unit:u13", target: 900, previous: 1000, applyKey: "k2", mode: "automatic"}).reason, "price changes use market_commit_price");
  assert.equal(second.decisions.filter(row => row.status === "applied" || row.status === "restored").length, 0);
  assert.equal(decideRecord(second, {staff: true, status: "rejected", sku: "unit:u12", target: 1511.97, mode: "manual"}).ok, true);
  assert.equal(decideRecord(second, {staff: true, status: "approved", sku: "unit:u12", target: 1511.97, previous: 1542, mode: "manual"}).ok, true);
  const rejected = decideRecord(second, {staff: true, status: "rejected", sku: "unit:u13", target: 900, now: "2026-10-15T10:05:00Z"});
  assert.equal(rejected.ok, true);
  assert.equal(second.decisions.filter(row => row.status === "approved").length, 2);
  assert.equal(second.decisions.filter(row => row.status === "rejected").length, 2);
  assert.equal(second.decisions.filter(row => row.status === "applied").length, 0);
});

test("public catalog records keep only a real variant price", () => {
  const woo = observationsFromWoo(
    {id: "class", name: "Class Cellulars", currency: "USD"},
    {name: "iPhone 17 Pro Max", type: "simple", permalink: "https://classcellulars.com/product/iphone", is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(woo[0].price, 1515);
  assert.equal(woo[0].available, true);
  const ranged = observationsFromWoo(
    {id: "najem", name: "Najem Starcall", currency: "USD"},
    {name: "iPhone 17 Pro Max", type: "variable", permalink: "https://najemstarcall.com/p", variations: [11, 12], prices: {price: "150000", currency_minor_unit: 2, currency_code: "USD", price_range: {min_amount: "150000", max_amount: "180000"}}},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(ranged[0].price, null);
  assert.equal(ranged[0].status, "incomplete");
  const named = observationsFromWoo(
    {id: "najem", name: "Najem Starcall", currency: "USD"},
    {name: "Apple iPhone 17 Pro Max 256GB 1 SIM Silver New", type: "variable", permalink: "https://najemstarcall.com/p", is_in_stock: true, variations: [{id: 3, attributes: [{name: "color", value: "silver"}]}], prices: {price: "1510", currency_code: "USD", currency_minor_unit: 0}},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(named[0].price, null);
  assert.equal(named[0].status, "incomplete");
  assert.equal(named[0].error, "needs_variant");
  const shared = observationsFromWoo(
    {id: "najem", name: "Najem Starcall", currency: "USD"},
    {name: "iPhone 17 Pro Max", type: "variable", permalink: "https://najemstarcall.com/p", is_in_stock: true, variations: [
      {id: 1, attributes: [{name: "Storage", value: "256GB"}, {name: "SIM", value: "nano-sim-esim"}, {name: "Color", value: "Silver"}]},
      {id: 2, attributes: [{name: "Storage", value: "256GB"}, {name: "SIM", value: "nano-sim-esim"}, {name: "Color", value: "Silver"}]}
    ], prices: {price: "1510", currency_code: "USD", currency_minor_unit: 0}},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(shared[0].price, null);
  assert.equal(shared[0].status, "incomplete");
  assert.equal(shared[0].error, "needs_variant");
  assert.equal(shared[0].specs.storage, 256);
  assert.equal(shared[0].specs.sim, "psim");
  assert.equal(shared[0].specs.color, "silver");
  const mixed = observationsFromWoo(
    {id: "najem", name: "Najem Starcall", currency: "USD"},
    {name: "iPhone 17 Pro Max", type: "variable", permalink: "https://najemstarcall.com/p", is_in_stock: true, variations: [
      {id: 1, attributes: [{name: "Storage", value: "256GB"}, {name: "Color", value: "Silver"}]},
      {id: 2, attributes: [{name: "Storage", value: "1terra"}, {name: "Color", value: "Deep Blue"}]}
    ], prices: {price: "1510", currency_code: "USD", currency_minor_unit: 0}},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(mixed[0].specs.storage, null);
  assert.equal(mixed[0].specs.color, null);
  assert.equal(mixed[0].price, null);
  assert.equal(mixed[0].status, "incomplete");
  assert.equal(mixed[0].error, "conflicting_variant");
  const suggest = observationsFromShopifySuggest(
    {id: "abedtahan", name: "Abed Tahan", origin: "https://abedtahan.com", currency: "USD"},
    {resources: {results: {products: [
      {title: "iPhone 17 Pro Max 256GB Nano SIM Silver", handle: "iphone-17", price_min: "1515.00", price_max: "1515.00", available: true, vendor: "APPLE"},
      {title: "iPhone 17 Pro Max", handle: "range", price_min: "1400.00", price_max: "1800.00", available: true, vendor: "APPLE"}
    ]}}},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(suggest[0].price, 1515);
  assert.equal(suggest[1].price, null);
  const js = observationsFromShopifyJs(
    {id: "abedtahan", name: "Abed Tahan", origin: "https://abedtahan.com", currency: "USD"},
    {title: "iPhone 17 Pro Max 256GB", handle: "iphone-17", vendor: "APPLE", variants: [{id: 9, title: "Silver", price: 151500, available: true, option1: "Silver"}]},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(js[0].price, 1515);
  const shop = observationsFromShopify(
    {id: "bms", name: "BMS", origin: "https://lb.bmsmena.com", currency: "USD", brandAllow: ["samsung"]},
    {title: "Samsung Galaxy S26 Ultra", handle: "s26", vendor: "BMS Samsung Lebanon", options: [{name: "Color"}, {name: "Storage"}], variants: [
      {id: 1, title: "Black", price: "1180.00", available: true, option1: "Black", option2: "256GB"},
      {id: 2, title: "Silver", price: "0.00", available: true, option1: "Silver", option2: "256GB"}
    ]},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(shop.filter(row => row.price > 0).length, 1);
  assert.equal(shop.find(row => row.price > 0).price, 1180);
  assert.equal(shop.find(row => !(row.price > 0)).status, "incomplete");
  const other = observationsFromShopify(
    {id: "bms", name: "BMS", origin: "https://lb.bmsmena.com", currency: "USD", brandAllow: ["samsung"]},
    {title: "LG Oven", handle: "oven", vendor: "LG", variants: [{id: 3, title: "Default Title", price: "400.00", available: true}]},
    "2026-10-15T09:00:00Z"
  );
  assert.equal(other.length, 0);
  const csv = parseManualCsv("store,name,price,currency,url,available\nNajem,iPhone,,USD,https://najemstarcall.com/x,in_stock\n", "2026-10-15T09:00:00Z");
  assert.equal(csv[0].price, null);
  assert.equal(csv[0].status, "incomplete");
});

test("explicit variant options fill known specs and do not invent the rest", () => {
  const when = "2026-10-18T12:00:00Z";
  const shop = observationsFromShopify(
    {id: "abedtahan", name: "Abed Tahan", origin: "https://abedtahan.com", currency: "USD"},
    {title: "iPhone 17 Pro Max", handle: "iphone-17-pro-max", vendor: "Apple", options: [
      {name: "Storage"}, {name: "Color"}, {name: "Condition"}, {name: "Warranty"}, {name: "Region"}, {name: "Activation"}, {name: "SIM"}
    ], variants: [{
      id: 9, title: "1TB / Silver", price: "2100.00", available: true,
      option1: "1TB", option2: "Silver", option3: "New", option4: "Apple warranty 1 year",
      option5: "US", option6: "Not Active", option7: "Nano SIM"
    }, {
      id: 10, title: "256GB / Silver", price: "1515.00", available: true,
      option1: "256GB", option2: "Silver", option3: "", option4: "", option5: "", option6: "", option7: ""
    }]},
    when
  );
  assert.equal(shop[0].status, "ok");
  assert.equal(shop[0].price, 2100);
  assert.equal(shop[0].url, "https://abedtahan.com/products/iphone-17-pro-max?variant=9");
  assert.equal(shop[0].specs.storage, 1024);
  assert.equal(shop[0].specs.color, "silver");
  assert.equal(shop[0].specs.condition, "new");
  assert.equal(shop[0].specs.warrantyYears, 1);
  assert.equal(shop[0].specs.warrantyProvider, "apple");
  assert.equal(shop[0].specs.region, "us");
  assert.equal(shop[0].specs.activation, "inactive");
  assert.equal(shop[0].specs.sim, "psim");
  assert.equal(shop[1].status, "ok");
  assert.equal(shop[1].specs.storage, 256);
  assert.equal(shop[1].specs.condition, null);
  assert.equal(shop[1].specs.warrantyProvider, null);
  assert.equal(shop[1].specs.activation, null);
  const conflicted = observationsFromShopify(
    {id: "abedtahan", name: "Abed Tahan", origin: "https://abedtahan.com", currency: "USD"},
    {title: "iPhone 17 Pro Max", handle: "iphone-17-pro-max", options: [{name: "Storage"}, {name: "Capacity"}], variants: [
      {id: 11, title: "256GB", price: "1515.00", available: true, option1: "256GB", option2: "1TB"}
    ]},
    when
  );
  assert.equal(conflicted[0].status, "ok");
  assert.equal(conflicted[0].price, 1515);
  assert.equal(conflicted[0].specs.storage, null);
  const woo = observationsFromWoo(
    {id: "phonefinity", name: "Phonefinity", currency: "USD"},
    {name: "iPhone 17 Pro Max", type: "variable", permalink: "https://phonefinity.net/p", variations: [{
      id: 5, permalink: "https://phonefinity.net/p?variation=5", is_in_stock: true,
      prices: {price: "210000", currency_code: "USD", currency_minor_unit: 2},
      attributes: [
        {name: "Storage", value: "1TB"},
        {name: "Color", value: "Silver"},
        {name: "Condition", value: "New"},
        {name: "Warranty", value: "Apple warranty 1 year"},
        {name: "Region", value: "US"},
        {name: "Activation", value: "Not Active"},
        {name: "SIM", value: "Nano SIM"}
      ]
    }]},
    when
  );
  assert.equal(woo[0].status, "ok");
  assert.equal(woo[0].price, 2100);
  assert.equal(woo[0].url, "https://phonefinity.net/p?variation=5");
  assert.equal(woo[0].specs.storage, 1024);
  assert.equal(woo[0].specs.condition, "new");
  assert.equal(woo[0].specs.warrantyYears, 1);
  assert.equal(woo[0].specs.warrantyProvider, "apple");
  assert.equal(woo[0].specs.region, "us");
  assert.equal(woo[0].specs.activation, "inactive");
  assert.equal(woo[0].specs.sim, "psim");
  const blank = observationsFromWoo(
    {id: "class", name: "Class Cellulars", currency: "USD"},
    {name: "iPhone 17 Pro Max", type: "simple", permalink: "https://classcellulars.com/p", is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}},
    when
  );
  assert.equal(blank[0].status, "ok");
  assert.equal(blank[0].specs.condition, null);
  assert.equal(blank[0].specs.warrantyProvider, null);
  assert.equal(blank[0].specs.warrantyYears, null);
  assert.equal(blank[0].specs.activation, null);
  assert.equal(blank[0].specs.region, null);
  const idsOnly = observationsFromWoo(
    {id: "class", name: "Class Cellulars", currency: "USD"},
    {name: "iPhone 17 Pro Max", type: "variable", permalink: "https://classcellulars.com/p", variations: [11, 12], is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}},
    when
  );
  assert.equal(idsOnly[0].price, null);
  assert.equal(idsOnly[0].status, "incomplete");
  assert.equal(idsOnly[0].error, "needs_variant");
  const terra = parseSpecs("iPhone 17 Pro Max 1 Terra (SIM + eSIM) Silver");
  assert.equal(terra.storage, 1024);
  assert.equal(terra.sim, "psim");
  assert.equal(matchPair(withIdentity(phone), {specs: terra}).reasons[0], "conflict_storage");
  const seller = observationsFromShopify(
    {id: "abedtahan", name: "Abed Tahan", origin: "https://abedtahan.com", currency: "USD"},
    {title: "iPhone 17 Pro Max 256GB Silver Nano SIM", handle: "seller", options: [{name: "Warranty"}, {name: "Activation"}], variants: [
      {id: 12, title: "Seller", price: "1500.00", available: true, option1: "Seller warranty 1 year", option2: "Active"}
    ]},
    when
  );
  const compared = withIdentity(phone);
  assert.equal(seller[0].specs.warrantyProvider, "seller");
  assert.equal(seller[0].specs.activation, "active");
  assert.equal(matchPair(compared, seller[0]).reasons[0], "conflict_warrantyProvider");
  assert.equal(matchPair(compared, {specs: Object.assign({}, seller[0].specs, {warrantyProvider: "apple"})}).reasons[0], "conflict_activation");
  const simulated = simulatePrices({catalog: [compared], observations: seller, settings: {minMarginPct: 2}, now: when});
  assert.equal(simulated.rows[0].eligible, false);
  assert.equal(simulated.rows[0].target, null);
});

test("parent product prices are not assigned to an unproven variant", () => {
  const when = "2026-10-18T12:00:00Z";
  const woo = {id: "phonefinity", name: "Phonefinity", currency: "USD"};
  const same = [
    {name: "Storage", value: "256GB"},
    {name: "SIM", value: "Nano SIM"},
    {name: "Color", value: "Silver"},
    {name: "Condition", value: "New"}
  ];
  const split = observationsFromWoo(woo, {
    name: "iPhone 17 Pro Max", type: "variable", permalink: "https://phonefinity.net/p", is_in_stock: true,
    prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2},
    variations: [
      {id: 1, permalink: "https://phonefinity.net/p?variation=1", is_in_stock: true, price: "1510", attributes: same},
      {id: 2, permalink: "https://phonefinity.net/p?variation=2", is_in_stock: false, price: "1600", attributes: same}
    ]
  }, when);
  assert.equal(split.length, 2);
  assert.deepEqual(split.map(row => row.price), [1510, 1600]);
  assert.deepEqual(split.map(row => row.available), [true, false]);
  assert.deepEqual(split.map(row => row.status), ["ok", "out_of_stock"]);
  assert.equal(split.every(row => row.specs.storage === 256 && row.specs.color === "silver"), true);
  assert.equal(split[0].url, "https://phonefinity.net/p?variation=1");
  const missing = observationsFromWoo(woo, {
    name: "iPhone 17 Pro Max", type: "variable", permalink: "https://phonefinity.net/p", is_in_stock: true,
    prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2},
    attributes: [{name: "Storage", value: "256GB"}],
    variations: [
      {id: 3, permalink: "https://phonefinity.net/p?variation=3", is_in_stock: true, prices: {price: "151000", currency_code: "USD", currency_minor_unit: 2}, attributes: [{name: "Storage", value: "256GB"}]},
      {id: 4, permalink: "https://phonefinity.net/p?variation=4", is_in_stock: true, attributes: [{name: "Storage", value: "256GB"}]}
    ]
  }, when);
  assert.equal(missing.length, 1);
  assert.equal(missing[0].price, 1510);
  assert.equal(missing[0].url, "https://phonefinity.net/p?variation=3");
  const bare = observationsFromWoo(woo, {
    name: "iPhone 17 Pro Max 256GB", type: "variable", permalink: "https://phonefinity.net/p", is_in_stock: true,
    prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2},
    attributes: [{name: "Storage", value: "1TB"}],
    variations: [{id: 6, permalink: "https://phonefinity.net/p?variation=6", is_in_stock: true, price: "1600"}]
  }, when);
  assert.equal(bare[0].price, 1600);
  assert.equal(bare[0].status, "ok");
  assert.equal(bare[0].specs.storage, null);
  const storageConflict = observationsFromWoo(woo, {
    name: "iPhone 17 Pro Max 1TB", type: "variable", permalink: "https://phonefinity.net/p", is_in_stock: true,
    prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2},
    variations: [{
      id: 7, permalink: "https://phonefinity.net/p?variation=7", is_in_stock: true, price: "2100",
      attributes: [{name: "Storage", value: "256GB"}, {name: "Condition", value: "New"}]
    }]
  }, when);
  assert.equal(storageConflict[0].status, "ok");
  assert.equal(storageConflict[0].price, 2100);
  assert.equal(storageConflict[0].specs.storage, null);
  assert.equal(storageConflict[0].specs.condition, "new");
  assert.equal(matchPair(withIdentity(phone), storageConflict[0]).level, "review");
  const conditionConflict = observationsFromWoo(woo, {
    name: "New iPhone 17 Pro Max 256GB", type: "variable", permalink: "https://phonefinity.net/p",
    variations: [{
      id: 8, permalink: "https://phonefinity.net/p?variation=8", is_in_stock: true, price: "1490",
      attributes: [{name: "Storage", value: "256GB"}, {name: "Condition", value: "Used"}]
    }]
  }, when);
  assert.equal(conditionConflict[0].status, "ok");
  assert.equal(conditionConflict[0].price, 1490);
  assert.equal(conditionConflict[0].specs.condition, null);
  assert.equal(conditionConflict[0].specs.storage, 256);
  const ambiguous = observationsFromWoo(woo, {
    name: "iPhone 17 Pro Max", type: "variable", permalink: "https://phonefinity.net/p",
    variations: [{
      id: 9, permalink: "https://phonefinity.net/p?variation=9", is_in_stock: true, price: "1700",
      attributes: [{name: "Storage", value: ["256GB", "1TB"]}, {name: "Condition", value: "New / Used"}]
    }]
  }, when);
  assert.equal(ambiguous[0].status, "ok");
  assert.equal(ambiguous[0].price, 1700);
  assert.equal(ambiguous[0].specs.storage, null);
  assert.equal(ambiguous[0].specs.condition, null);
  const simple = observationsFromWoo(
    {id: "class", name: "Class Cellulars", currency: "USD"},
    {name: "iPhone 17 Pro Max 256GB Silver", type: "simple", permalink: "https://classcellulars.com/p", is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}},
    when
  );
  assert.equal(simple[0].price, 1515);
  assert.equal(simple[0].status, "ok");
  assert.equal(simple[0].specs.storage, 256);
  const shop = observationsFromShopify(
    {id: "abedtahan", name: "Abed Tahan", origin: "https://abedtahan.com", currency: "USD"},
    {title: "iPhone 17 Pro Max 1TB", handle: "iphone-17-pro-max", options: [{name: "Storage"}, {name: "Color"}], variants: [
      {id: 21, title: "256GB / Silver", price: "2100.00", available: true, option1: "256GB", option2: "Silver"},
      {id: 22, title: "Silver", price: "1800.00", available: false, option1: "256GB", option2: "Silver"}
    ]},
    when
  );
  assert.equal(shop[0].status, "ok");
  assert.equal(shop[0].price, 2100);
  assert.equal(shop[0].url, "https://abedtahan.com/products/iphone-17-pro-max?variant=21");
  assert.equal(shop[0].available, true);
  assert.equal(shop[0].specs.storage, null);
  assert.equal(shop[1].price, 1800);
  assert.equal(shop[1].status, "out_of_stock");
  assert.equal(shop[1].url, "https://abedtahan.com/products/iphone-17-pro-max?variant=22");
  assert.equal(shop[1].specs.storage, null);
  const untitled = observationsFromShopify(
    {id: "abedtahan", name: "Abed Tahan", origin: "https://abedtahan.com", currency: "USD"},
    {title: "iPhone 17 Pro Max 1TB", handle: "iphone-17-pro-max", options: [{name: "Color"}], variants: [
      {id: 31, title: "Silver", price: "2100.00", available: true, option1: "Silver"},
      {id: 32, title: "Blue", price: "2050.00", available: true, option1: "Blue"}
    ]},
    when
  );
  assert.deepEqual(untitled.map(row => row.price), [2100, 2050]);
  assert.equal(untitled.every(row => row.specs.storage == null && row.status === "ok"), true);
  const reviewed = simulatePrices({catalog: [withIdentity(phone)], observations: storageConflict, settings: {minMarginPct: 2}, now: when});
  assert.equal(storageConflict[0].status, "ok");
  assert.equal(reviewed.rows[0].eligible, false);
  assert.equal(reviewed.rows[0].target, null);
});

test("targeted coverage pages through search results and stops at the request cap", async () => {
  const calls = [];
  const headers = (map) => ({get: name => map[String(name).toLowerCase()] || null});
  const fetchImpl = async (url) => {
    calls.push(url);
    if (String(url).includes("captcha")) return {ok: false, status: 202, headers: headers({"content-type": "text/html"}), json: async () => ({})};
    if (String(url).endsWith(".js")) {
      return {ok: true, status: 200, headers: headers({"content-type": "text/javascript"}), json: async () => ({title: "Galaxy S26 Ultra", handle: "s26", vendor: "Samsung", variants: [{id: 1, title: "Black", price: 118000, available: true, option1: "Black"}]})};
    }
    if (String(url).includes("suggest.json")) {
      return {ok: true, status: 200, headers: headers({"content-type": "application/json"}), json: async () => ({resources: {results: {products: [{title: "Galaxy S26 Ultra", handle: "s26", price_min: "1000.00", price_max: "1400.00", available: true, vendor: "Samsung"}]}}})};
    }
    const page = Number(new URL(url).searchParams.get("page") || "1");
    return {ok: true, status: 200, headers: headers({"content-type": "application/json", "x-wp-totalpages": "2"}), json: async () => page === 1 ? [{name: "iPhone 17 Pro Max 256GB Silver 1 SIM New", type: "simple", permalink: "https://classcellulars.com/p/" + page, is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}}] : []};
  };
  const catalog = [
    phone,
    {sku: "unit:s26", kind: "phone", title: "Galaxy S26 Ultra", specs: {brand: "samsung", model: "s26ultra"}}
  ];
  const result = await runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 2, perPage: 20, maxRequests: 3,
    queries: coverageQueries(catalog),
    sources: [
      {id: "class", name: "Class Cellulars", kind: "woo", origin: "https://classcellulars.com", endpoint: "https://classcellulars.com/wp-json/wc/store/v1/products", currency: "USD"},
      {id: "bms", name: "BMS", kind: "shopify", origin: "https://lb.bmsmena.com", endpoint: "https://lb.bmsmena.com/products.json", currency: "USD", brandAllow: ["samsung"]}
    ]
  });
  assert.equal(result.requests <= 3, true);
  assert.equal(calls.some(url => url.includes("search=iPhone+17+Pro+Max") || url.includes("search=iPhone%2017%20Pro%20Max")), true);
  assert.equal(calls.some(url => url.includes("type=variation")), false);
  assert.equal(result.observations.some(row => row.price === 1515), true);
  assert.equal(coverageUrl({kind: "woo", endpoint: "https://phonefinity.net/wp-json/wc/store/v1/products"}, "iPhone 17", 1, 20).includes("/?rest_route="), false);
  assert.equal(result.skipped.some(row => row.reason === "brand_not_sold" && row.storeId === "bms"), true);
  assert.equal(result.checked.some(row => row.query === "iPhone 17 Pro Max"), true);
  assert.equal(result.requests <= 3, true);
});

test("phone searches drop accessories, keep a second page, and continue after a 403", async () => {
  const calls = [];
  const headers = (map) => ({get: name => map[String(name).toLowerCase()] || null});
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("najemstarcall.com")) return {ok: false, status: 403, headers: headers({"content-type": "application/json"}), json: async () => ({})};
    const page = Number(new URL(url).searchParams.get("page") || "1");
    const products = page === 1 ? [
      {name: "Clear Case for iPhone 17 Pro Max", type: "simple", permalink: "https://classcellulars.com/case", is_in_stock: true, prices: {price: "2500", currency_code: "USD", currency_minor_unit: 2}},
      {name: "iPhone 17 Pro Max 256GB Silver 1 SIM New", type: "simple", permalink: "https://classcellulars.com/phone", is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}}
    ] : [
      {name: "iPhone 17 Pro Max 256GB Silver 1 SIM New", type: "simple", permalink: "https://classcellulars.com/phone-2", is_in_stock: true, prices: {price: "150000", currency_code: "USD", currency_minor_unit: 2}}
    ];
    return {ok: true, status: 200, headers: headers({"content-type": "application/json", "x-wp-totalpages": "2"}), json: async () => products};
  };
  const result = await runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 2, perPage: 2, maxRequests: 6,
    queries: [{text: "iPhone 17 Pro Max", brand: "apple", kind: "phone"}],
    sources: [
      {id: "najem", name: "Najem Starcall", kind: "woo", origin: "https://najemstarcall.com", endpoint: "https://najemstarcall.com/wp-json/wc/store/v1/products", currency: "USD"},
      {id: "class", name: "Class Cellulars", kind: "woo", origin: "https://classcellulars.com", endpoint: "https://classcellulars.com/wp-json/wc/store/v1/products", currency: "USD"}
    ]
  });
  assert.equal(result.errors.some(row => row.store === "Najem Starcall" && row.error === "unavailable HTTP 403"), true);
  assert.equal(result.observations.some(row => /case/i.test(row.name)), false);
  assert.equal(result.observations.some(row => row.price === 1515), true);
  assert.equal(result.observations.some(row => row.price === 1500), true);
  assert.equal(result.skipped.some(row => row.reason === "accessory" && row.count === 1), true);
  assert.equal(calls.some(url => url.includes("page=2")), true);
  const kept = await runCoverage({
    fetchImpl: async () => ({ok: true, status: 200, headers: headers({"content-type": "application/json", "x-wp-totalpages": "1"}), json: async () => [{name: "Clear Case for iPhone 17 Pro Max", type: "simple", permalink: "https://classcellulars.com/case", is_in_stock: true, prices: {price: "2500", currency_code: "USD", currency_minor_unit: 2}}]}),
    sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, perPage: 20, maxRequests: 2,
    queries: [{text: "Clear Case", kind: "accessory"}],
    sources: [{id: "class", name: "Class Cellulars", kind: "woo", origin: "https://classcellulars.com", endpoint: "https://classcellulars.com/wp-json/wc/store/v1/products", currency: "USD"}]
  });
  assert.equal(kept.observations.some(row => row.specs.listing === "accessory"), true);
});

test("a fresh read confirms the exact variant and a disabled scheduler cannot start", () => {
  const record = {key: "units", data: [{id: "u12", c: "Silver", st: 256, sim: "psim", cond: "new", qty: 2, p: 1542}]};
  const gate = {kind: "phone", ref: {unit: "u12"}, price: 1511.97};
  const expected = {color: "Silver", storage: 256, sim: "psim", cond: "new"};
  const before = inspectStored(record, gate, expected);
  assert.equal(before.ok, true);
  assert.equal(before.priceMatches, false);
  assert.equal(before.qty, 2);
  const changed = {key: "units", data: [{id: "u12", c: "Gold", st: 256, sim: "psim", cond: "new", qty: 4, p: 1511.97}]};
  assert.equal(inspectStored(changed, gate, expected).reason, "variant_changed");
  const saved = {key: "units", data: [{id: "u12", c: "Silver", st: 256, sim: "psim", cond: "new", qty: 4, p: 1511.97}]};
  const confirmed = confirmReadback(saved, gate, expected);
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.offer.qty, 4);
  const missed = {key: "units", data: [{id: "u12", c: "Silver", st: 256, sim: "psim", cond: "new", qty: 4, p: 1542}]};
  assert.equal(confirmReadback(missed, gate, expected).reason, "price_mismatch");
  assert.equal(confirmReadback(null, gate, expected).reason, "no_readback");
  assert.equal(schedulerDecision({}, "secret", {enabled: true}).reason, "scheduler secret is not configured");
  assert.equal(schedulerDecision({MARKET_SCHEDULER_SECRET: "secret"}, "nope", {enabled: true}).reason, "scheduler unauthorized");
  assert.equal(schedulerDecision({MARKET_SCHEDULER_SECRET: "secret"}, "secret", {enabled: false}).reason, "scheduler disabled");
  const sources = [
    {id: "class", brandAllow: null},
    {id: "bms", brandAllow: ["samsung"]}
  ];
  const batch = selectCoverageBatch([
    {text: "iPhone 17 Pro Max", brand: "apple"},
    {text: "Galaxy S26 Ultra", brand: "samsung"}
  ], sources, {max_requests: 1, next_offset: 0});
  assert.equal(batch.selected.length, 1);
  assert.equal(batch.skipped.some(row => row.reason === "brand_not_sold"), true);
  assert.equal(batch.skipped.some(row => row.reason === "request_cap"), true);
  assert.equal(batch.nextOffset, 1);
});

test("the storefront diff does not rewrite checkout or availability markup", () => {
  // main has checkout and WhatsApp commits that landed after this branch forked.
  // The protected check is this PR versus that fork, including uncommitted edits.
  const base = execSync("git merge-base HEAD main", {encoding: "utf8"}).trim();
  assert.match(base, /^[0-9a-f]{40}$/);
  execSync("git merge-base --is-ancestor " + base + " HEAD", {stdio: "ignore"});
  execSync("git merge-base --is-ancestor " + base + " main", {stdio: "ignore"});
  const diff = execSync("git diff -U0 " + base + " -- index.html", {maxBuffer: 256 * 1024 * 1024, encoding: "utf8"});
  const changed = diff.split("\n").filter(line => /^[+-]/.test(line) && !line.startsWith("+++") && !line.startsWith("---"));
  const needles = [
    "cardPill", "phoneActsHTML", "applyStock", "Ask for availability", "availText", "availInquiry",
    "cxOrderMessage", "CX_UPRICE", "stock_applied", "stockApplied", "waURL"
  ];
  for (const needle of needles) assert.equal(changed.some(line => line.includes(needle)), false, needle);
  // PR #5 is merged, so its Market Pricing markup is now part of main and no longer appears in a
  // later branch's diff. Check that it is still wired into the current storefront instead, and that
  // every protected checkout and availability marker is still present (not only unchanged in the diff).
  const page = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.match(page, /data-go="market"/);
  // since the internal files are for staff only, the page asks the server for the tool; market/admin.js comes last, as the file that starts it
  assert.match(page, /fetch\("\/api\/staff-tool"/);
  assert.match(page, /PAGES\.market=\["Market pricing"/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, "api/_staff-tool.json"), "utf8")).files.at(-1).name.replace(/^\//, ""), "market/admin.js");
  for (const needle of needles) assert.equal(page.includes(needle), true, needle + " is still in index.html");
});
