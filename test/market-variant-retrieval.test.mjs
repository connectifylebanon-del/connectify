import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {listingEvidence} from "../market/engine.mjs";
import {runCoverage} from "../market/coverage.mjs";

const shop = {id: "shop", name: "Example Shop", kind: "shopify", origin: "https://shop.example", endpoint: "https://shop.example/products.json", currency: "USD"};
const woo = {id: "woo", name: "Example Woo", kind: "woo", origin: "https://woo.example", endpoint: "https://woo.example/wp-json/wc/store/v1/products", currency: "USD"};

function headers(map) {
  return {get: name => map[String(name).toLowerCase()] || null};
}

function jsonResponse(body, extra = {}) {
  return {
    ok: extra.status ? extra.status >= 200 && extra.status < 300 : true,
    status: extra.status || 200,
    headers: headers(Object.assign({"content-type": extra.type || "application/json"}, extra.headers || {})),
    json: async () => body
  };
}

function variationParent(url) {
  const current = new URL(String(url));
  if (current.searchParams.get("type") !== "variation") return "";
  return current.searchParams.get("parent") || "";
}

function assertLocal(calls) {
  for (const call of calls) {
    const host = new URL(call).host;
    assert.equal(host === "shop.example" || host === "woo.example", true, call);
    assert.equal(/supabase|classcellulars|phonefinity|abedtahan|najem|gadgetlb|bmsmena/i.test(call), false, call);
  }
}

async function offline(run) {
  const previous = globalThis.fetch;
  let live = 0;
  globalThis.fetch = async () => {
    live += 1;
    throw new Error("live fetch");
  };
  try {
    const result = await run();
    assert.equal(live, 0);
    return result;
  } finally {
    globalThis.fetch = previous;
  }
}

test("every HTTP attempt, including a retry, counts toward the request cap", async () => {
  const calls = [];
  const failing = async (url) => {
    calls.push(String(url));
    return jsonResponse({}, {status: 500});
  };
  const capped = await offline(() => runCoverage({
    fetchImpl: failing, sleep: async () => {}, delayMs: 0, retries: 1, maxRequests: 1, maxPages: 1,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  assert.equal(calls.length, 1);
  assert.equal(capped.requests, 1);
  assert.equal(capped.errors[0].error, "HTTP 500");
  calls.length = 0;
  const retried = await offline(() => runCoverage({
    fetchImpl: failing, sleep: async () => {}, delayMs: 0, retries: 1, maxRequests: 3, maxPages: 1,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  assert.equal(calls.length, 2);
  assert.equal(retried.requests, 2);
  let attempts = 0;
  const recovered = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      attempts += 1;
      calls.push(String(url));
      if (attempts === 1) return jsonResponse({}, {status: 500});
      return jsonResponse([{name: "iPhone 17 Pro Max", type: "simple", permalink: "https://woo.example/p", is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}}]);
    },
    sleep: async () => {}, delayMs: 0, retries: 1, maxRequests: 4, maxPages: 1,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  assert.equal(recovered.requests, 2);
  assert.equal(recovered.observations[0].price, 1515);
  assertLocal(calls);
});

test("variant detail retrieval stays off unless a caller opts in", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("suggest.json")) {
      return jsonResponse({resources: {results: {products: [
        {title: "iPhone 17 Pro Max", handle: "iphone-17", price_min: "1515.00", price_max: "1515.00", available: true, vendor: "Apple"},
        {title: "iPhone 17 Pro Max Range", handle: "ranged", price_min: "1400.00", price_max: "1800.00", available: true, vendor: "Apple"}
      ]}}});
    }
    if (String(url).endsWith(".js")) {
      return jsonResponse({title: "iPhone 17 Pro Max Range", handle: "ranged", vendor: "Apple", variants: [{id: 9, title: "256GB", price: 210000, available: true, option1: "256GB"}]}, {type: "text/javascript"});
    }
    return jsonResponse([{
      id: 5, name: "iPhone 17 Pro Max", type: "variable", permalink: "https://woo.example/p", variations: [11],
      prices: {price: "150000", currency_code: "USD", currency_minor_unit: 2, price_range: {min_amount: "150000", max_amount: "180000"}}
    }]);
  };
  const quiet = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, maxRequests: 10,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo, shop]
  }));
  assert.equal(calls.some(url => url.includes("/variations") || url.includes("type=variation")), false);
  assert.equal(calls.filter(url => url.endsWith(".js")).length, 1);
  assert.equal(quiet.observations.some(row => row.store === "Example Shop" && row.price === 1515), true);
  assert.equal(quiet.observations.some(row => row.price === 1500 || row.price === 1400 || row.price === 1800), false);
  assert.equal(quiet.detailRequests, 1);
  for (const file of ["../supabase/functions/market-check/index.ts", "../market/fetch-public.mjs", "../test/staging-collector-check.mjs"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.equal(/variantDetails\s*:/.test(source), false, file);
  }
  assertLocal(calls);
});

test("opt-in Shopify detail uses each variant price, stock flag, and URL", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    assert.equal(init.redirect, "manual");
    if (String(url).includes("suggest.json")) {
      return jsonResponse({resources: {results: {products: [
        {title: "iPhone 17 Pro Max A", handle: "iphone-a", price_min: "1515.00", price_max: "1515.00", available: true, vendor: "Apple"},
        {title: "iPhone 17 Pro Max B", handle: "iphone-b", price_min: "1600.00", price_max: "1600.00", available: true, vendor: "Apple"},
        {title: "iPhone 17 Pro Max C", handle: "iphone-c", price_min: "1700.00", price_max: "1700.00", available: true, vendor: "Apple"}
      ]}}});
    }
    if (String(url).endsWith("/products/iphone-a.js")) {
      return jsonResponse({title: "iPhone 17 Pro Max A", handle: "iphone-a", vendor: "Apple", options: [{name: "Storage"}], variants: [
        {id: 9, title: "256GB", price: 210000, available: true, option1: "256GB"},
        {id: 10, title: "512GB", price: 230000, available: false, option1: "512GB"}
      ]}, {type: "text/javascript"});
    }
    if (String(url).endsWith("/products/iphone-b.js")) {
      return jsonResponse({title: "iPhone 17 Pro Max B", handle: "iphone-b", vendor: "Apple", variants: [{id: 11, title: "Silver", price: 220000, available: true, option1: "Silver"}]}, {type: "text/javascript"});
    }
    throw new Error("unexpected " + url);
  };
  const result = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 10, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [shop]
  }));
  assert.equal(calls.filter(url => url.endsWith(".js")).length, 2);
  assert.equal(calls.some(url => url.endsWith("/products/iphone-c.js")), false);
  const first = result.observations.find(row => row.url.endsWith("?variant=9"));
  const second = result.observations.find(row => row.url.endsWith("?variant=10"));
  const third = result.observations.find(row => row.url.endsWith("?variant=11"));
  const skipped = result.observations.find(row => row.name === "iPhone 17 Pro Max C");
  assert.equal(first.price, 2100);
  assert.equal(first.available, true);
  assert.equal(second.price, 2300);
  assert.equal(second.status, "out_of_stock");
  assert.equal(third.price, 2200);
  assert.equal(skipped.price, null);
  assert.equal(skipped.error, "needs_variant");
  assert.equal(result.skipped.some(row => row.reason === "variant_limit"), true);
  assert.equal(result.observations.some(row => row.price === 1515 || row.price === 1600 || row.price === 1700), false);
  assertLocal(calls);
});

test("opt-in Woo variations keep their own price and fail closed without a proven payload", async () => {
  const calls = [];
  const parent = {
    id: 44, name: "iPhone 17 Pro Max", type: "variable", permalink: "https://woo.example/p", is_in_stock: true, variations: [11, 12],
    prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2, price_range: {min_amount: "140000", max_amount: "180000"}}
  };
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (variationParent(url)) {
      return jsonResponse([
        {id: 11, permalink: "https://woo.example/p?variation=11", is_in_stock: true, prices: {price: "151000", currency_code: "USD", currency_minor_unit: 2}, attributes: [{name: "Storage", value: "256GB"}]},
        {id: 12, permalink: "https://evil.example/stolen", is_in_stock: null, price: "1600", attributes: [{name: "Storage", value: "256GB"}]},
        {id: 13, permalink: "https://woo.example/p?variation=13", is_in_stock: true, attributes: [{name: "Storage", value: "512GB"}]}
      ]);
    }
    return jsonResponse([
      parent,
      {id: 8, name: "iPhone 17 Pro Max Simple", type: "simple", permalink: "https://woo.example/simple", is_in_stock: true, prices: {price: "151500", currency_code: "USD", currency_minor_unit: 2}},
      {id: 45, name: "Second parent", type: "variable", variations: [21], prices: {price: "100000", currency_minor_unit: 2, currency_code: "USD"}},
      {id: 46, name: "Third parent", type: "variable", variations: [31], prices: {price: "100000", currency_minor_unit: 2, currency_code: "USD"}}
    ]);
  };
  const result = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, perPage: 20, maxRequests: 10, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  const priced = result.observations.filter(row => row.price != null).map(row => row.price);
  assert.equal(priced.includes(1400) || priced.includes(1800) || priced.includes(1000), false);
  assert.equal(result.observations.some(row => row.price === 1510 && row.url === "https://woo.example/p?variation=11" && row.available === true), true);
  const unstocked = result.observations.find(row => row.price === 1600);
  assert.equal(unstocked.status, "unverified_stock");
  assert.equal(unstocked.url, "");
  assert.equal(listingEvidence(unstocked).ok, false);
  assert.equal(result.observations.some(row => row.price === 1515 && row.url === "https://woo.example/simple"), true);
  assert.equal(result.observations.some(row => row.name === "Third parent" && row.price == null && row.error === "needs_variant"), true);
  assert.equal(calls.filter(url => variationParent(url) === "44").length, 1);
  assert.equal(calls.filter(url => variationParent(url) === "45").length, 1);
  assert.equal(calls.some(url => variationParent(url) === "46"), false);
  assert.equal(calls.some(url => url.includes("/variations")), false);
  assert.equal(calls.filter(url => variationParent(url)).every(url => new URL(url).pathname === "/wp-json/wc/store/v1/products"), true);
  assert.equal(calls.some(url => url.includes("evil.example")), false);
  assertLocal(calls);
});

test("unknown, id-only, hostile, redirected, and timed-out detail payloads stay unpriced", async () => {
  const calls = [];
  const modes = new Map();
  const fetchImpl = async (url, init) => {
    calls.push(String(url));
    assert.equal(init.redirect, "manual");
    const mode = modes.get("mode");
    if (mode === "redirect") {
      return {ok: false, status: 302, headers: headers({location: "https://evil.example/steal", "content-type": "text/html"}), json: async () => ({})};
    }
    if (mode === "timeout" && variationParent(url)) {
      return await new Promise((_, reject) => {
        const fail = () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        };
        if (init.signal.aborted) fail();
        else init.signal.addEventListener("abort", fail, {once: true});
      });
    }
    if (String(url).includes("suggest.json")) {
      return jsonResponse({resources: {results: {products: [
        {title: "iPhone 17 Pro Max", handle: "../evil.example", price_min: "1515.00", price_max: "1515.00", available: true},
        {title: "iPhone 17 Pro Max Hostile", handle: "https://evil.example/x", price_min: "1515.00", price_max: "1515.00", available: true},
        {title: "iPhone 17 Pro Max Broken", handle: "broken-phone", price_min: "1515.00", price_max: "1515.00", available: true}
      ]}}});
    }
    if (String(url).endsWith(".js")) return jsonResponse({title: "iPhone 17 Pro Max Broken"}, {type: "text/javascript"});
    if (variationParent(url) && mode === "ids") return jsonResponse([11, 12]);
    if (variationParent(url) && mode === "object") return jsonResponse({variations: [{id: 1, price: "10"}]});
    if (variationParent(url) && mode === "html") return jsonResponse("<html>", {type: "text/html", status: 200});
    return jsonResponse([{id: 44, name: "iPhone 17 Pro Max", type: "variable", variations: [11, 12], prices: {price: "140000", currency_minor_unit: 2, currency_code: "USD", price_range: {min_amount: "140000", max_amount: "180000"}}}]);
  };
  const run = (mode, source, extra = {}) => offline(() => {
    modes.set("mode", mode);
    return runCoverage(Object.assign({
      fetchImpl, sleep: async () => {}, delayMs: 0, retries: extra.retries || 0, maxPages: 1, maxRequests: extra.maxRequests || 6,
      timeoutMs: extra.timeoutMs || 1000, variantDetails: true,
      queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
      sources: [source]
    }, extra.options || {}));
  });
  const ids = await run("ids", woo);
  assert.equal(ids.observations[0].price, null);
  assert.equal(ids.observations[0].error, "needs_variant");
  const unknown = await run("object", woo);
  assert.equal(unknown.observations[0].price, null);
  assert.equal(unknown.observations[0].error, "unrecognized_variant_payload");
  const html = await run("html", woo);
  assert.equal(html.observations[0].price, null);
  assert.equal(html.observations[0].error, "needs_variant");
  const hostile = await run("hostile", shop);
  assert.equal(hostile.observations.every(row => row.price == null), true);
  assert.equal(hostile.observations.some(row => row.error === "untrusted_url"), true);
  assert.equal(hostile.observations.some(row => row.error === "unrecognized_variant_payload"), true);
  assert.equal(calls.some(url => url.includes("evil.example") || url.includes("..")), false);
  const mismatch = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 2, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [{id: "woo", name: "Example Woo", kind: "woo", origin: "https://woo.example", endpoint: "https://evil.example/wp-json/wc/store/v1/products", currency: "USD"}]
  }));
  assert.equal(mismatch.requests, 0);
  assert.equal(mismatch.errors[0].error, "untrusted_url");
  const beforeRedirect = calls.length;
  const redirected = await run("redirect", woo, {retries: 1, maxRequests: 4});
  assert.equal(calls.length - beforeRedirect, 2);
  assert.equal(redirected.requests, 2);
  assert.equal(redirected.errors[0].error, "blocked");
  assert.equal(calls.slice(beforeRedirect).every(url => url.startsWith("https://woo.example/")), true);
  const beforeTimeout = calls.length;
  const timed = await run("timeout", woo, {timeoutMs: 30, maxRequests: 4});
  assert.equal(timed.requests, calls.length - beforeTimeout);
  assert.equal(timed.errors.some(row => row.error === "timeout"), true);
  assert.equal(timed.observations[0].price, null);
  assertLocal(calls.filter(url => {
    try { return new URL(url).protocol === "https:"; } catch { return false; }
  }));
});

test("detail calls stop at eight and at the overall request cap", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const current = new URL(url);
    if (current.pathname === "/search/suggest.json") {
      const query = current.searchParams.get("q") || "q";
      return jsonResponse({resources: {results: {products: [
        {title: query + " A", handle: query.toLowerCase().replace(/[^a-z0-9]+/g, "") + "-a", price_min: "10.00", price_max: "10.00", available: true, vendor: "Apple"},
        {title: query + " B", handle: query.toLowerCase().replace(/[^a-z0-9]+/g, "") + "-b", price_min: "11.00", price_max: "11.00", available: true, vendor: "Apple"}
      ]}}});
    }
    return jsonResponse({title: "iPhone 17 Pro Max", handle: "phone", vendor: "Apple", variants: [{id: 1, title: "Silver", price: 100000, available: true, option1: "Silver"}]}, {type: "text/javascript"});
  };
  const queries = [1, 2, 3, 4, 5].map(n => ({text: "iPhone 17 Pro Max " + n, kind: "phone"}));
  const capped = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 40, variantDetails: true,
    queries, sources: [shop]
  }));
  assert.equal(capped.detailRequests, 8);
  assert.equal(calls.filter(url => url.endsWith(".js")).length, 8);
  assert.equal(capped.skipped.some(row => row.reason === "detail_cap"), true);
  assert.equal(capped.observations.some(row => row.error === "needs_variant" && row.price == null), true);
  const limitedCalls = [];
  const limited = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      limitedCalls.push(String(url));
      return fetchImpl(url);
    },
    sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 2, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [shop]
  }));
  assert.equal(limited.requests, 2);
  assert.equal(limitedCalls.filter(url => url.endsWith(".js")).length, 1);
  assert.equal(limited.skipped.some(row => row.reason === "request_cap"), true);
  assert.equal(limited.observations.some(row => row.price == null && row.error === "needs_variant"), true);
  assertLocal(calls.concat(limitedCalls));
});

test("detail retries, ports, credentials, and unproven permalinks stay inside the safety limits", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const current = new URL(url);
    if (current.pathname === "/search/suggest.json") {
      const name = current.searchParams.get("q") || "iPhone 17 Pro Max";
      return jsonResponse({resources: {results: {products: [
        {title: name, handle: "iphone-a", price_min: "1515.00", price_max: "1515.00", available: true, vendor: "Apple"}
      ]}}});
    }
    if (current.pathname.endsWith(".js")) {
      return jsonResponse({title: "iPhone 17 Pro Max", handle: "other-product", vendor: "Apple", options: [{name: "Storage"}], variants: [
        {id: 9, title: "256GB", price: 210000, available: true, option1: "256GB"},
        {id: 10, title: "512GB", price: "", available: null, option1: "512GB"}
      ]}, {type: "text/javascript"});
    }
    if (variationParent(url)) {
      return jsonResponse([
        {id: 11, is_in_stock: true, permalink: "https://evil.example/p?variation=11", prices: {price: "151000", currency_code: "USD", currency_minor_unit: 2}, attributes: [{name: "Storage", value: "256GB"}]},
        {id: 12, is_in_stock: true, prices: {price: "1600", currency_code: "USD"}, attributes: [{name: "Storage", value: "512GB"}]}
      ]);
    }
    return jsonResponse([{
      id: "44abc", name: "iPhone 17 Pro Max", type: "variable", permalink: "https://woo.example/p", variations: [11],
      prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2, price_range: {min_amount: "140000", max_amount: "180000"}}
    }]);
  };
  const disabled = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 4, variantDetails: "true",
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [shop]
  }));
  assert.equal(calls.some(url => url.endsWith(".js")), false);
  assert.equal(disabled.observations[0].price, 1515);
  calls.length = 0;
  const ported = {id: "shop", name: "Example Shop", kind: "shopify", origin: "https://shop.example:8443", endpoint: "https://shop.example:8443/products.json", currency: "USD"};
  const detailed = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 4, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [ported]
  }));
  assert.equal(calls.every(url => new URL(url).host === "shop.example:8443"), true);
  const kept = detailed.observations.find(row => row.url.includes("variant=9"));
  const missing = detailed.observations.find(row => String(row.url).includes("variant=10"));
  assert.equal(kept.price, 2100);
  assert.equal(kept.url, "https://shop.example:8443/products/iphone-a?variant=9");
  assert.equal(missing.price, null);
  assert.equal(missing.status, "incomplete");
  assert.equal(detailed.observations.some(row => row.url.includes("other-product") || row.price === 1515), false);
  calls.length = 0;
  const secret = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 2, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [{id: "woo", name: "Example Woo", kind: "woo", origin: "https://user:pass@woo.example", endpoint: "https://user:pass@woo.example/wp-json/wc/store/v1/products", currency: "USD"}]
  }));
  assert.equal(calls.length, 0);
  assert.equal(secret.requests, 0);
  assert.equal(secret.errors[0].error, "untrusted_url");
  const bareId = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, maxRequests: 4, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  assert.equal(calls.some(url => url.includes("/variations") || url.includes("type=variation")), false);
  assert.equal(bareId.observations[0].price, null);
  assert.equal(bareId.observations.some(row => row.price === 1400), false);
  const proofCalls = [];
  const proved = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      proofCalls.push(String(url));
      if (variationParent(url)) {
        return jsonResponse([
          {id: 11, is_in_stock: true, permalink: "https://evil.example/p?variation=11", prices: {price: "151000", currency_code: "USD", currency_minor_unit: 2}, attributes: [{name: "Storage", value: "256GB"}]},
          {id: 12, is_in_stock: true, prices: {price: "1600"}, attributes: [{name: "Storage", value: "512GB"}]}
        ]);
      }
      return jsonResponse([{
        id: 44, name: "iPhone 17 Pro Max", type: "variable", permalink: "https://woo.example/p", variations: [11, 12],
        prices: {price: "140000", currency_code: "USD", currency_minor_unit: 2, price_range: {min_amount: "140000", max_amount: "180000"}}
      }]);
    },
    sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, maxRequests: 4, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  assert.equal(proved.observations.length, 2);
  assert.equal(proved.observations.every(row => row.price > 0 && row.url === "" && listingEvidence(row).ok === false), true);
  assert.equal(proved.observations.some(row => row.price === 1400), false);
  assert.equal(proofCalls.some(url => url.includes("evil.example")), false);
  const retryCalls = [];
  const retried = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      retryCalls.push(String(url));
      const current = new URL(url);
      if (current.pathname === "/search/suggest.json") {
        const n = (current.searchParams.get("q") || "").match(/(\d+)\s*$/);
        return jsonResponse({resources: {results: {products: [
          {title: "iPhone 17 Pro Max", handle: "phone-" + (n ? n[1] : "0"), price_min: "1515.00", price_max: "1515.00", available: true, vendor: "Apple"}
        ]}}});
      }
      return jsonResponse({}, {status: 500, type: "text/javascript"});
    },
    sleep: async () => {}, delayMs: 0, retries: 1, maxRequests: 30, variantDetails: true,
    queries: [1, 2, 3, 4, 5].map(n => ({text: "iPhone 17 Pro Max " + n, kind: "phone"})),
    sources: [shop]
  }));
  assert.equal(retried.detailRequests, 8);
  assert.equal(retryCalls.filter(url => url.endsWith(".js")).length, 8);
  assert.equal(retryCalls.some(url => url.endsWith("/products/phone-5.js")), false);
  assert.equal(retryCalls.filter(url => url.endsWith("/products/phone-1.js")).length, 2);
  assert.equal(retried.observations.every(row => row.price == null), true);
  const stopped = [];
  const globalStop = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      stopped.push(String(url));
      if (String(url).includes("suggest.json")) {
        return jsonResponse({resources: {results: {products: [
          {title: "iPhone 17 Pro Max", handle: "iphone-a", price_min: "1400.00", price_max: "1800.00", available: true, vendor: "Apple"}
        ]}}});
      }
      return jsonResponse({}, {status: 500, type: "text/javascript"});
    },
    sleep: async () => {}, delayMs: 0, retries: 1, maxRequests: 2,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [shop]
  }));
  assert.equal(stopped.filter(url => url.endsWith(".js")).length, 1);
  assert.equal(globalStop.requests, 2);
  assert.equal(globalStop.detailRequests, 1);
  assert.equal(globalStop.observations.every(row => row.price == null), true);
  assertLocal(calls.concat(proofCalls, retryCalls, stopped));
});

test("an HTML challenge is blocked and creates no price", async () => {
  const calls = [];
  const blocked = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      calls.push(String(url));
      return jsonResponse({price: "10"}, {status: 202, type: "application/json"});
    },
    sleep: async () => {}, delayMs: 0, retries: 1, maxRequests: 4, maxPages: 1,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  assert.equal(blocked.requests, 2);
  assert.equal(blocked.errors[0].error, "blocked");
  assert.equal(blocked.observations.length, 0);
  assert.equal(calls.some(url => url.includes("/variations") || url.includes("type=variation")), false);
  assertLocal(calls);
});

test("verified Phonefinity variation products keep their own price and only a single option label", async () => {
  const parent = JSON.parse(readFileSync(new URL("./fixtures/market-variants/phonefinity-parent.json", import.meta.url), "utf8"));
  const variations = JSON.parse(readFileSync(new URL("./fixtures/market-variants/phonefinity-variations.json", import.meta.url), "utf8")).map(item => Object.assign({}, item, {
    permalink: String(item.permalink).replace("https://phonefinity.net", "https://woo.example")
  }));
  parent.permalink = String(parent.permalink).replace("https://phonefinity.net", "https://woo.example");
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (variationParent(url)) return jsonResponse(variations);
    return jsonResponse([parent]);
  };
  const quiet = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, maxRequests: 4,
    queries: [{text: "silicone case", kind: "accessory"}],
    sources: [woo]
  }));
  assert.equal(quiet.observations.length, 1);
  assert.equal(quiet.observations[0].price, null);
  assert.equal(quiet.observations[0].error, "conflicting_variant");
  assert.equal(calls.some(url => variationParent(url) || url.includes("/variations")), false);
  calls.length = 0;
  const detailed = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      calls.push(String(url));
      if (variationParent(url)) return jsonResponse(variations);
      const altered = JSON.parse(JSON.stringify(parent));
      altered.prices = Object.assign({}, parent.prices, {price: "999", price_range: {min_amount: "100", max_amount: "999"}});
      return jsonResponse([altered]);
    },
    sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, maxRequests: 4, variantDetails: true,
    queries: [{text: "silicone case", kind: "accessory"}],
    sources: [woo]
  }));
  assert.equal(calls.filter(url => variationParent(url) === "84588").length, 1);
  assert.equal(new URL(calls.find(url => variationParent(url))).searchParams.get("per_page"), "20");
  assert.equal(calls.some(url => url.includes("/variations")), false);
  const olive = detailed.observations.find(row => row.url.includes("attribute_pa_color=olive"));
  const navy = detailed.observations.find(row => row.url.includes("attribute_pa_color=navy-blue"));
  assert.equal(olive.price, 77);
  assert.equal(olive.available, true);
  // Task 4I: an explicit option value is a stated colour, kept as written. "Navy Blue" is its
  // own colour name, not plain "blue", so it can never match a "blue" unit by accident.
  assert.equal(olive.specs.color, "olive");
  assert.equal(navy.price, 77);
  assert.equal(navy.specs.color, "navy blue");
  assert.equal(detailed.observations.some(row => row.price === 999 || row.price === 100), false);
  assert.equal(detailed.detailRequests, 1);
  const ambiguous = await offline(() => runCoverage({
    fetchImpl: async (url) => {
      if (!variationParent(url)) return jsonResponse([{id: 7, name: "iPhone 17 Pro Max", type: "variable", variations: [1], prices: {price: "500", currency_minor_unit: 0, currency_code: "USD"}}]);
      return jsonResponse([{
        id: 1, name: "iPhone 17 Pro Max", type: "variation", variation: "Color: Silver: Extra",
        permalink: "https://woo.example/p?variation=1", is_in_stock: true, attributes: [],
        prices: {price: "80", currency_code: "USD", currency_minor_unit: 0}
      }]);
    },
    sleep: async () => {}, delayMs: 0, retries: 0, maxPages: 1, maxRequests: 4, variantDetails: true,
    queries: [{text: "iPhone 17 Pro Max", kind: "phone"}],
    sources: [woo]
  }));
  assert.equal(ambiguous.observations[0].price, 80);
  assert.equal(ambiguous.observations[0].specs.color, null);
  assertLocal(calls);
});

test("verified Abed Tahan product.js is a single variant and does not invent option prices", async () => {
  const suggest = JSON.parse(readFileSync(new URL("./fixtures/market-variants/abedtahan-suggest.json", import.meta.url), "utf8"));
  const product = JSON.parse(readFileSync(new URL("./fixtures/market-variants/abedtahan-product.json", import.meta.url), "utf8"));
  const products = suggest.resources.results.products;
  assert.equal(products.every(item => Array.isArray(item.variants) && item.variants.length === 0 && item.price_min === item.price_max), true);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("suggest.json")) return jsonResponse(suggest);
    if (String(url).endsWith("/products/iphone-18-pro-256gb-sim-esim-active-burgundy.js")) return jsonResponse(product, {type: "text/javascript"});
    return jsonResponse({title: "unfetched"}, {type: "text/javascript"});
  };
  const quiet = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 8,
    queries: [{text: "iPhone 18 Pro", kind: "phone"}],
    sources: [shop]
  }));
  assert.equal(calls.some(url => url.endsWith(".js")), false);
  const listed = quiet.observations.find(row => row.name.includes("Burgundy") && row.name.includes("Sim+eSim"));
  assert.equal(listed.price, 1685);
  assert.equal(listed.specs.storage, 256);
  assert.equal(listed.specs.color, null);
  calls.length = 0;
  const detailed = await offline(() => runCoverage({
    fetchImpl, sleep: async () => {}, delayMs: 0, retries: 0, maxRequests: 8, variantDetails: true,
    queries: [{text: "iPhone 18 Pro", kind: "phone"}],
    sources: [shop]
  }));
  const exact = detailed.observations.find(row => row.url.endsWith("?variant=45997207322803"));
  assert.equal(exact.price, 1685);
  assert.equal(exact.available, true);
  assert.equal(exact.specs.storage, 256);
  assert.equal(exact.specs.sim, "psim");
  assert.equal(exact.specs.activation, "active");
  assert.equal(exact.specs.color, null);
  assert.equal(exact.specs.condition, null);
  assert.equal(detailed.observations.some(row => row.price === 2495 || row.price === 1699 || row.price === 8 || row.price === 10), false);
  assert.equal(detailed.observations.some(row => row.name.includes("1TB") && row.price == null && row.error === "needs_variant"), true);
  assert.equal(calls.filter(url => url.endsWith(".js")).length, 2);
  assertLocal(calls);
});
