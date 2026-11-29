/* The scan-only scheduler's logic (market-scan.mjs) and the guarantees of market-check:
   bounded batches, a hard request cap, a deadline, and no price writes. No network. */
import {ROOT} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  cleanScanQueries, deadlineFetch, observationRows, runScan, scanListFromItems, selectQueryBatch,
  SCAN_MAX_LIST, SCAN_MAX_REQUESTS
} from "../supabase/functions/_shared/market-scan.mjs";

const json = body => new Response(JSON.stringify(body), {status: 200, headers: {"content-type": "application/json"}});

function fakeStores(log) {
  return async (url, init) => {
    log.push(String(url));
    const u = new URL(url);
    if (u.pathname.includes("wp-json")) return json([]);
    if (u.host === "gadgetlb.com" && u.pathname === "/search/suggest.json") {
      return json({resources: {results: {products: [{title: "Apple iPhone 17 Pro Max 256GB Silver", handle: "iphone-17-pro-max", available: true, price: "1449.00", price_min: "1449.00", price_max: "1449.00"}]}}});
    }
    return json({resources: {results: {products: []}}, products: []});
  };
}

test("the scan list is cleaned: trimmed, de-duplicated, capped, kinds and focus checked", () => {
  const list = cleanScanQueries([
    {text: "  iPhone 17   Pro Max ", brand: "Apple", kind: "phone", focus: {brand: "apple", model: "17promax"}},
    {text: "iphone 17 pro max"},
    {text: "iPad Air M4", kind: "accessory", focus: {model: "x"}},
    {text: "x".repeat(200), kind: "robot"},
    {text: ""}, null, "string", {text: "bad brand", brand: "<script>"}
  ]);
  assert.equal(list.length, 4);
  assert.deepEqual(list[0], {text: "iPhone 17 Pro Max", brand: "apple", kind: "phone", focus: {brand: "apple", model: "17promax"}});
  assert.equal(list[1].kind, "accessory");
  assert.equal(list[1].focus, undefined, "accessories have no phone focus");
  assert.equal(list[2].text.length, 80);
  assert.equal(list[2].kind, "phone");
  assert.equal(list[3].brand, null);
  const many = cleanScanQueries(Array.from({length: 500}, (_, n) => ({text: "q" + n})));
  assert.equal(many.length, SCAN_MAX_LIST);
});

test("batches rotate through the list and wrap around", () => {
  const list = ["a", "b", "c", "d", "e"].map(text => ({text}));
  assert.deepEqual(selectQueryBatch(list, 2, 0), {batch: [list[0], list[1]], nextOffset: 2});
  assert.deepEqual(selectQueryBatch(list, 2, 4), {batch: [list[4], list[0]], nextOffset: 1});
  assert.equal(selectQueryBatch(list, 99, 0).batch.length, 5, "never more than the list");
  assert.equal(selectQueryBatch(Array.from({length: 50}, (_, n) => ({text: "q" + n})), 99, 0).batch.length, 12, "never more than 12 per run");
  assert.deepEqual(selectQueryBatch([], 4, 3), {batch: [], nextOffset: 0});
  assert.equal(selectQueryBatch(list, 2, 17).batch[0], list[2]);
});

test("nothing is sent after the deadline", async () => {
  let now = 1000;
  let sent = 0;
  const guarded = deadlineFetch(async () => { sent++; return json({}); }, 2000, () => now);
  await guarded("https://gadgetlb.com/products.json");
  now = 2000;
  await assert.rejects(() => guarded("https://gadgetlb.com/products.json"), error => error.code === "deadline");
  assert.equal(sent, 1);
});

test("a scan stays inside its request cap, even when asked for more than 40", async () => {
  const log = [];
  const queries = Array.from({length: 12}, (_, n) => ({text: "iPhone " + n, brand: "apple", kind: "phone"}));
  const result = await runScan({queries, fetchImpl: fakeStores(log), maxRequests: 500, sleep: async () => {}});
  assert.equal(result.requestCap, SCAN_MAX_REQUESTS);
  assert.ok(result.requests <= SCAN_MAX_REQUESTS, String(result.requests));
  assert.ok(log.length <= SCAN_MAX_REQUESTS);
  const small = await runScan({queries, fetchImpl: fakeStores([]), maxRequests: 5, sleep: async () => {}});
  assert.ok(small.requests <= 5);
  for (const url of log) assert.match(new URL(url).host, /^(classcellulars\.com|najemstarcall\.com|phonefinity\.net|abedtahan\.com|gadgetlb\.com|lb\.bmsmena\.com)$/);
});

test("a scan returns listings to save, and rows keep the stored column shapes", async () => {
  const result = await runScan({queries: [{text: "iPhone 17 Pro Max", brand: "apple", kind: "phone"}], fetchImpl: fakeStores([]), maxRequests: 24, sleep: async () => {}, checkedAt: "2026-11-29T01:05:00.000Z"});
  assert.equal(result.checkedAt, "2026-11-29T01:05:00.000Z");
  assert.equal(result.stores.length, 6);
  const rows = observationRows(7, [...result.observations, {store: "x".repeat(200), name: "n", price: -3, checkedAt: "t", specs: "nope", available: "yes"}]);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), ["available", "checked_at", "currency", "error", "name", "price", "run_id", "specs", "status", "store", "url"]);
    assert.equal(row.run_id, 7);
  }
  const odd = rows[rows.length - 1];
  assert.equal(odd.store.length, 80);
  assert.equal(odd.price, null);
  assert.deepEqual(odd.specs, {});
  assert.equal(odd.available, null);
});

test("the stored scan list comes from in-stock phones, tablets and laptops only", () => {
  const list = scanListFromItems([
    {kind: "phone", title: "iPhone 17 Pro Max", available: true, specs: {brand: "apple", model: "17promax"}},
    {kind: "phone", title: "iPhone 16", available: false, specs: {brand: "apple", model: "16"}},
    {kind: "acc", title: "Transparent Case", search: "iPhone 17 Pro Max case", available: true, specs: {category: "case", brand: null, generic: true}},
    {kind: "acc", title: "AirPods Pro 3", search: "Apple AirPods Pro 3", available: true, specs: {category: "earbuds", brand: "apple"}},
    {kind: "acc", title: "iPad Air M4", search: "Apple iPad Air M4", available: true, specs: {category: "tablet", brand: "apple"}},
    {kind: "acc", title: "Galaxy Tab A11", search: "Galaxy Tab A11", available: true, specs: {category: "tablet", brand: "connectify", generic: true}}
  ]);
  assert.deepEqual(list, [
    {text: "iPhone 17 Pro Max", brand: "apple", kind: "phone", focus: {brand: "apple", model: "17promax"}},
    {text: "Apple iPad Air M4", brand: "apple", kind: "accessory"},
    {text: "Galaxy Tab A11", brand: null, kind: "accessory"}
  ]);
});

test("market-check saves listings only: no price writes, no settings writes, staging-only", () => {
  const source = fs.readFileSync(ROOT + "/supabase/functions/market-check/index.ts", "utf8");
  assert.match(source, /assertScanTarget/);
  assert.match(source, /schedulerDecision/);
  assert.match(source, /mode !== "scan_only"|mode === "scan_only"/);
  // store_state and orders are only READ (the before/after drift snapshot); decisions are never touched.
  assert.equal(source.includes('from("market_decisions")'), false);
  for (const table of ["store_state", "orders"]) {
    for (const match of source.matchAll(new RegExp('from\\("' + table + '"\\)\\.(\\w+)', "g"))) assert.equal(match[1], "select", table + "." + match[1]);
  }
  assert.equal(/from\("market_settings"\)\s*\.(update|insert|upsert)/.test(source), false, "settings are read, never written");
  assert.equal(/from\("market_query_config"\)[\s\S]{0,80}\.update\(\{[^}]*enabled/.test(source), false, "the function never switches itself on");
});
