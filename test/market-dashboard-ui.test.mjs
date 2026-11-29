/* Market Pricing dashboard redesign: UI regression tests for the pure HTML builders.
   Node only, no network. The candidate rows are shaped like real market-quotes answers. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {ROOT} from "./env.mjs";
import {
  comparisonHtml, DASHBOARD_CSS, errorHtml, heroHtml, idleHtml, legacySummaryHtml, loadingHtml, priceDifference, resultsHtml, summaryHtml
} from "../market/dashboard-ui.mjs";
import {SOURCES} from "../market/sources.mjs";

const HOSTS = SOURCES.map(source => new URL(source.origin).host);
const NOW = "2026-11-02T10:00:00.000Z";

function listing(tier, extra = {}) {
  const base = {
    tier, store: "Abed Tahan", storeId: "abedtahan", name: "iPhone 17 Pro Max 256GB Silver", price: 1489, currency: "USD", priceKind: "variant",
    priceNote: tier === "exact" ? "Verified listing price" : (tier === "possible" ? "Unverified market information" : "Not usable"),
    listed: null, url: "https://abedtahan.com/products/iphone-17-pro-max-256gb-silver", checkedAt: NOW, stock: "in_stock",
    verified: [{field: "storage", value: 256}, {field: "color", value: "silver"}], stated: [], missing: [], ours: [], conflicts: [], status: "ok",
    reason: tier === "exact" ? "Exact verified match." : "Not an exact match: the listing does not state warranty length."
  };
  return Object.assign(base, extra);
}

function product(extra = {}) {
  return Object.assign({
    sku: "unit:u1", title: "iPhone 17 Pro Max", detail: "256GB, Silver, new, psim", current: 1542, outcome: "review", summary: "",
    recommendation: null, exact: [], possible: [], rejected: [], more: {exact: 0, possible: 0, rejected: 0}
  }, extra);
}

const rowsOf = html => [...html.matchAll(/<tr class="mpd-row t-(\w+)[^"]*" data-tier="(\w+)"/g)].map(match => match[2]);
const mainTable = html => html.split('id="marketRejected"')[0];
const rejectedPart = html => html.split('id="marketRejected"')[1] || "";

test("price difference is plain, USD only, and never guessed", () => {
  assert.deepEqual(priceDifference(1542, 1489, "USD"), {gap: 53, text: "We're $53 higher"});
  assert.deepEqual(priceDifference(1385, 1899, "USD"), {gap: -514, text: "We're $514 lower"});
  assert.deepEqual(priceDifference(1000, 1000, "USD"), {gap: 0, text: "Same price"});
  assert.equal(priceDifference(1542, 1489000, "LBP"), null);
  assert.equal(priceDifference(null, 1489, "USD"), null);
  assert.equal(priceDifference(1542, 0, "USD"), null);
});

test("green, amber and red rows: exact stays green only with full evidence, rejected goes to the collapsed table", () => {
  const row = product({
    outcome: "exact",
    exact: [listing("exact")],
    possible: [listing("possible", {store: "Gadgetlb", storeId: "gadgetlb", url: "https://gadgetlb.com/products/apple-iphone-17-pro-max?variant=1", price: 1449, missing: ["warrantyYears", "sim", "region", "activation", "condition"], ours: ["region"]})],
    rejected: [listing("rejected", {store: "Phonefinity", storeId: "phonefinity", url: "https://phonefinity.net/products/x/", price: 1899, conflicts: [{field: "storage", ours: 256, theirs: 512}]})]
  });
  const html = comparisonHtml([row], HOSTS);
  assert.deepEqual(rowsOf(mainTable(html)), ["exact", "possible"]);
  assert.deepEqual(rowsOf(rejectedPart(html)), ["rejected"]);
  assert.match(html, /<details class="mpd-rejected" id="marketRejected" data-keep="rejected">/, "rejected starts collapsed");
  assert.match(mainTable(html), /Exact match/);
  assert.match(mainTable(html), /We&#39;re \$53 higher/);
  assert.match(mainTable(html), /We&#39;re \$93 higher<\/span><span class="mpd-tag warn">Unverified/);
  assert.match(mainTable(html), /\$1,449<\/b><span class="mpd-tag warn">Unverified/);
  assert.doesNotMatch(rejectedPart(html), /We&#39;re/, "a rejected listing never gets a difference");
  assert.match(rejectedPart(html), /Storage: ours 256 GB, listing 512 GB/);
  // An "exact" listing without stock evidence is never shown green.
  const weak = comparisonHtml([product({outcome: "exact", exact: [listing("exact", {stock: "not_stated"})]})], HOSTS);
  assert.deepEqual(rowsOf(weak), ["possible"]);
  assert.doesNotMatch(weak, /t-exact|Exact match<\/span>\s*<details/);
});

test("missing warranty, SIM, region, activation and condition are listed in the expandable details", () => {
  const html = comparisonHtml([product({possible: [listing("possible", {missing: ["condition", "activation", "region", "sim", "warrantyYears", "warrantyProvider"], ours: ["warrantyYears", "region"]})]})], HOSTS);
  const details = html.match(/<details class="mpd-more"[\s\S]*?<\/details>/)[0];
  assert.doesNotMatch(details, /<details class="mpd-more"[^>]* open/, "details start closed");
  assert.match(details, /6 missing/);
  const missing = details.match(/Listing doesn't state<\/span><p>([\s\S]*?)<\/p>/)[1];
  assert.deepEqual([...missing.matchAll(/>([^<]+)<\/span>/g)].map(match => match[1]), ["Warranty", "Warranty provider", "SIM", "Region", "Activation", "Condition"]);
  assert.match(details, /Our record lacks<\/span><p><span class="mpd-chip muted">Warranty<\/span><span class="mpd-chip muted">Region<\/span>/);
  const opened = comparisonHtml([product({possible: [listing("possible")]})], HOSTS, {isOpen: key => key.startsWith("row:")});
  assert.match(opened, /<details class="mpd-more" data-keep="row:unit:u1\|abedtahan\|iPhone 17 Pro Max 256GB Silver" open>/);
});

test("listing text is escaped and links only open the competitor's own pages", () => {
  const hostile = listing("possible", {name: "<img src=x onerror=alert(1)>", store: "Abed <b>Tahan</b>", url: "javascript:alert(1)"});
  const foreign = listing("possible", {url: "https://evil.example/x", name: "foreign"});
  const html = comparisonHtml([product({title: "<script>x</script>", detail: "\"onmouseover=\"x", possible: [hostile, foreign]})], HOSTS);
  for (const raw of ["<img", "<script", "<b>Tahan", "javascript:", "evil.example", "\" onmouseover"]) assert.equal(html.includes(raw), false, raw);
  assert.equal((html.match(/href="/g) || []).length, 0);
  assert.equal((html.match(/No safe link/g) || []).length, 2);
  const good = comparisonHtml([product({possible: [listing("possible")]})], HOSTS);
  assert.match(good, /href="https:\/\/abedtahan\.com\/products\/iphone-17-pro-max-256gb-silver" target="_blank" rel="noopener noreferrer" aria-label="Open the Abed Tahan listing in a new tab"/);
});

test("a product with nothing relevant says so, and whole-product prices are labelled", () => {
  const html = comparisonHtml([
    product({sku: "unit:u2", detail: "2TB, Cosmic Orange", outcome: "none"}),
    product({possible: [listing("possible", {price: null, priceKind: "listed_range", listed: {min: 1399, max: 1899, currency: "USD"}})]})
  ], HOSTS);
  assert.match(html, /data-tier="none"[\s\S]*No relevant listing was verified/);
  assert.match(html, /\$1,399–\$1,899<\/b><span class="mpd-tag warn">Range, not a variant price/);
  assert.match(comparisonHtml([], HOSTS), /No relevant listing was verified/);
});

test("summary tiles count what is shown, never promoting a weak exact", () => {
  const report = {
    coverage: {requestsUsed: 7, requestCap: 12, stores: []},
    candidates: [product({exact: [listing("exact"), listing("exact", {stock: "not_stated", url: "https://abedtahan.com/products/b"})], possible: [listing("possible")], rejected: [listing("rejected")], more: {exact: 0, possible: 0, rejected: 4}})]
  };
  const tiles = [...summaryHtml(report, HOSTS).matchAll(/<b>([^<]+)<\/b><span>([^<]+)<\/span>/g)].map(match => match[2] + "=" + match[1]);
  assert.deepEqual(tiles, ["Exact matches=1", "Need review=2", "Rejected=5", "Store requests=7 / 12"]);
});

test("results keep the ids staff tools and tests rely on, and recommendations link only to competitors", () => {
  const report = {
    checkedAt: NOW, models: ["iPhone 17 Pro Max"],
    coverage: {requestsUsed: 7, requestCap: 12, stores: [{id: "najem", name: "Najem Starcall", status: "blocked", reason: "HTTP 403", requests: 1, listings: 0}]},
    candidates: [product({possible: [listing("possible")]})],
    recommendations: {rows: [{sku: "unit:u1", title: "iPhone 17 Pro Max", current: 1542, url: "https://evil.example/x", store: "Evil", observed: null, target: null, eligibility: "Insufficient product specifications", reason: "missing_region"}]},
    unmatched: [{sku: "unit:u1", title: "iPhone 17 Pro Max", reason: "Needs review: missing_color", url: "https://evil.example/y", store: "Evil"}]
  };
  const html = resultsHtml(report, HOSTS);
  for (const id of ["marketQuoteStamp", "marketQuoteStores", "marketQuoteResults", "marketCandidates", "marketCompare", "marketRejected", "marketUnmatched"]) assert.match(html, new RegExp('id="' + id + '"'), id);
  assert.match(html, /No price, stock, or order was changed/);
  assert.match(html, /Najem Starcall<\/b>: Blocked \(HTTP 403\) · 1 request/);
  assert.equal(html.includes("evil.example"), false);
  assert.match(html, /region not stated/);
  assert.match(html, /colour not stated/);
  assert.match(html, /Simulation only — nothing is changed/);
});

test("idle, loading, and error states are clear and accessible", () => {
  assert.match(idleHtml(), /id="marketQuoteIdle"[\s\S]*No check yet/);
  const loading = loadingHtml(["iPhone 17 Pro Max", "Galaxy <S26>"]);
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /id="marketQuoteStatus" role="status" aria-live="polite"/);
  assert.match(loading, /Checking iPhone 17 Pro Max and Galaxy &lt;S26&gt;/);
  const error = errorHtml("The competitor check service failed. Try again.");
  assert.match(error, /id="marketQuoteError" role="alert"/);
  assert.equal((error.match(/try again/gi) || []).length, 1, "no doubled retry hint");
  assert.match(errorHtml("Only staff can run the competitor check."), /No price, stock, or order was changed\. You can try again\./);
});

test("the header keeps the read-only button, the model picker, and the status note first", () => {
  const html = heroHtml({models: ["iPhone 17 Pro Max", "<x>"], selection: "iPhone 17 Pro Max", maxModels: 2, note: "Market pricing is not installed on this database."});
  assert.match(html, /<button class="btn btn-main mpd-go" type="button" id="marketCheckPrices">Check competitor prices — Read only<\/button>/);
  assert.match(html, /<option value="iPhone 17 Pro Max" selected>/);
  assert.match(html, /<option value="&lt;x&gt;">/);
  assert.match(html, /<label class="mpd-field" for="marketQuoteModel">/);
  assert.match(html, /<p class="mktnote mpd-note">Market pricing is not installed on this database\.<\/p>/);
  assert.equal(html.indexOf("mktnote"), html.lastIndexOf("mktnote"), "the status note is the only (so the first) note in the header");
  assert.match(heroHtml({running: true}), /id="marketQuoteModel" disabled[\s\S]*id="marketCheckPrices" disabled>Checking…/);
  assert.match(heroHtml({locked: true}), /id="marketCheckPrices" disabled>/);
});

test("database tools are labelled by install state and never claim to be available when they are not", () => {
  assert.match(legacySummaryHtml(false, false), /Not installed on this database[\s\S]*every action here stays off/);
  assert.match(legacySummaryHtml(null, false), /Checking the database…/);
  assert.match(legacySummaryHtml(true, false), /mpd-chip ok">Connected/);
  assert.doesNotMatch(legacySummaryHtml(true, false), /stays off/);
  assert.match(legacySummaryHtml(true, true), /Read-only staging preview/);
});

test("dashboard styles are scoped to the Market Pricing page", () => {
  const rules = DASHBOARD_CSS.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g, "").replace(/@media[^{]+\{/g, "").split("}").map(part => part.split("{")[0].trim()).filter(Boolean);
  assert.equal(rules.length > 50, true);
  for (const selector of rules) {
    for (const piece of selector.split(",")) assert.match(piece.trim(), /^#marketRoot /, piece);
  }
});

test("the database-backed controls are kept, not removed or enabled", () => {
  const admin = fs.readFileSync(ROOT + "/market/admin.js", "utf8");
  for (const id of ["marketRefresh", "marketApprove", "marketReject", "marketApply", "marketSaveSettings", "marketSaveFacts", "marketImport", "marketCsv", "marketMargin", "marketLbp"]) {
    assert.match(admin, new RegExp('id="' + id + '"'), id);
  }
  assert.match(admin, /<input id="marketAuto" type="checkbox" disabled>/, "automatic pricing stays disabled");
  assert.match(admin, /const dbOff = held \|\| !dbReady\(\) \? " disabled" : "";/);
  assert.match(admin, /uiOpen\("legacy", state\.install === true \|\| locked\)/, "open only where the pricing tables exist");
});

test("the scheduler pill follows the real switch instead of always saying off", () => {
  const off = heroHtml({models: ["iPhone 17 Pro Max"], maxModels: 2});
  const on = heroHtml({models: ["iPhone 17 Pro Max"], maxModels: 2, schedulerOn: true});
  assert.match(off, /<span>Scheduler off<\/span>/);
  assert.match(on, /<span>Scan scheduler on — never changes prices<\/span>/);
  assert.doesNotMatch(on, /Scheduler off/);
});
