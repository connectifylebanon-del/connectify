/* Rate-limited public catalog reads. No prices are written here.
   Variant detail fetches stay off unless options.variantDetails is exactly true.
   Woo variation reads use the documented Store API products collection
   (?type=variation&parent=), which Phonefinity answered with variation products.
   /products/{id}/variations is not a Store API route and is never requested.
   Class Cellulars answered the products collection with an HTML challenge, so that
   store has no verified variation payload and must fail closed. */
import {
  coverageUrl, listingKind, observationsFromShopifyJs, observationsFromShopifySuggest, observationsFromWoo, parseSpecs
} from "./market-engine.mjs";

/* Focused mode (options.focus, used by the manual check only) spends detail reads on listings
   that state the requested brand and exact model, never on accessories or other models.
   Without options.focus every path below behaves exactly as before. */

const DETAIL_CAP = 8;
const HANDLE = /^[a-z0-9][a-z0-9-]{0,200}$/i;

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function dedupe(rows) {
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    const key = [row.store, row.url, row.name, row.price].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

function originOf(source) {
  try {
    const origin = new URL(source && source.origin || "");
    if (origin.protocol !== "https:" || origin.username || origin.password) return null;
    return origin;
  } catch {
    return null;
  }
}

function trustedUrl(source, raw) {
  let url;
  try { url = new URL(String(raw || "")); } catch { return ""; }
  const origin = originOf(source);
  if (!origin || url.protocol !== "https:" || url.username || url.password || url.host !== origin.host) return "";
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (source.kind === "woo") {
    let endpoint;
    try { endpoint = new URL(source.endpoint); } catch { return ""; }
    if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.host !== origin.host) return "";
    const endpointPath = endpoint.pathname.replace(/\/+$/, "") || "/";
    if (path === endpointPath) return url.toString();
    return "";
  }
  if (path === "/search/suggest.json") return url.toString();
  if (/^\/products\/[a-z0-9][a-z0-9-]{0,200}\.js$/i.test(path)) return url.toString();
  return "";
}

function sameHostUrl(source, value) {
  let url;
  try { url = new URL(String(value || "")); } catch { return ""; }
  const origin = originOf(source);
  if (!origin || url.protocol !== "https:" || url.username || url.password || url.host !== origin.host) return "";
  return url.toString();
}

function shopifyProductJsUrl(source, handle) {
  if (typeof handle !== "string" || !HANDLE.test(handle)) return "";
  const origin = originOf(source);
  if (!origin) return "";
  return trustedUrl(source, new URL("/products/" + handle + ".js", origin).toString());
}

function wooVariationsUrl(source, id) {
  if (!/^[0-9]{1,12}$/.test(String(id || "")) || String(id) === "0") return "";
  let endpoint;
  try { endpoint = new URL(source.endpoint); } catch { return ""; }
  endpoint.searchParams.set("type", "variation");
  endpoint.searchParams.set("parent", String(id));
  endpoint.searchParams.set("per_page", "20");
  endpoint.searchParams.set("page", "1");
  return trustedUrl(source, endpoint.toString());
}

function attributeHasValue(attr) {
  if (!attr || typeof attr !== "object") return false;
  if (attr.value != null && String(attr.value).trim() !== "") return true;
  if (Array.isArray(attr.terms) && attr.terms.length) return true;
  if (Array.isArray(attr.options) && attr.options.length) return true;
  return false;
}

function verifiedAttributes(item) {
  const listed = Array.isArray(item && item.attributes) ? item.attributes.filter(attributeHasValue) : [];
  if (listed.length) return listed;
  const label = typeof (item && item.variation) === "string" ? item.variation.trim() : "";
  const match = /^([^:]{1,40}):\s*([^:]{1,80})$/.exec(label);
  if (!match) return [];
  const name = match[1].trim();
  const value = match[2].trim();
  if (!name || !value) return [];
  return [{name, value}];
}

/* Woo's variation label "Color: Deep Blue, Storage: 256GB". Every piece must be "Name: Value";
   anything else gives no attributes at all rather than a guess. */
function labelledAttributes(label) {
  const text = typeof label === "string" ? label.trim() : "";
  if (!text || text.length > 300) return [];
  const pieces = text.split(/,\s*(?=[^,:]{1,40}:)/);
  const out = [];
  for (const piece of pieces) {
    const match = /^([^:,]{1,40}):\s*([^:]{1,80})$/.exec(piece.trim());
    if (!match || !match[1].trim() || !match[2].trim()) return [];
    out.push({name: match[1].trim(), value: match[2].trim()});
  }
  return out;
}

function numericId(product) {
  const id = product && product.id;
  if (typeof id === "number" && Number.isInteger(id) && id > 0 && id < 1e12) return String(id);
  if (typeof id === "string" && /^[0-9]{1,12}$/.test(id) && id !== "0") return id;
  return "";
}

function isVariableParent(product) {
  if (!product || typeof product !== "object") return false;
  const variations = Array.isArray(product.variations) ? product.variations : [];
  return product.type === "variable" || (variations.length > 0 && product.type !== "variation");
}

function closedRow(source, name, error, checkedAt) {
  return {
    store: source.name,
    sourceId: source.id,
    name: name || "",
    price: null,
    currency: source.currency || "USD",
    url: "",
    available: null,
    checkedAt,
    status: "incomplete",
    error,
    specs: parseSpecs(name || "")
  };
}

function withTrustedHandle(body, handle) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  return Object.assign({}, body, {handle});
}

function shopifyDetailRows(source, body, label, handle, checkedAt) {
  if (!HANDLE.test(handle || "") || !body || typeof body !== "object" || Array.isArray(body) || !Array.isArray(body.variants)) {
    return [closedRow(source, label, "unrecognized_variant_payload", checkedAt)];
  }
  if (!body.variants.length) return [closedRow(source, label, "needs_variant", checkedAt)];
  const rows = observationsFromShopifyJs(source, withTrustedHandle(body, handle), checkedAt);
  return rows.length ? rows : [closedRow(source, label, "needs_variant", checkedAt)];
}

function wooDetailRows(source, product, body, checkedAt) {
  const label = product && product.name || "";
  if (!Array.isArray(body)) return [closedRow(source, label, "unrecognized_variant_payload", checkedAt)];
  const variations = body.filter(item => item && typeof item === "object" && !Array.isArray(item)).slice(0, 20).map(item => ({
    id: item.id,
    name: item.name,
    permalink: sameHostUrl(source, item.permalink),
    is_in_stock: item.is_in_stock,
    prices: item.prices && typeof item.prices === "object" ? item.prices : undefined,
    price: item.price,
    currency: item.currency,
    attributes: verifiedAttributes(item)
  }));
  if (!variations.length) return [closedRow(source, label, "needs_variant", checkedAt)];
  return observationsFromWoo(source, {
    name: label,
    type: "variable",
    permalink: sameHostUrl(source, product.permalink),
    variations
  }, checkedAt);
}

/* Variation rows for one Woo parent from a public ?type=variation&parent= read. Only rows
   that say they are variations of exactly this parent are used. Attributes come from the
   variation itself, its "Name: Value" label, and the parent's own variation list for the same id. */
function wooFocusedRows(source, product, body, checkedAt) {
  const id = numericId(product);
  if (!id || !Array.isArray(body)) return [];
  const fromParent = new Map((Array.isArray(product.variations) ? product.variations : [])
    .filter(item => item && typeof item === "object" && numericId(item))
    .map(item => [numericId(item), Array.isArray(item.attributes) ? item.attributes.filter(attributeHasValue) : []]));
  const variations = body
    .filter(item => item && typeof item === "object" && !Array.isArray(item) && item.type === "variation" && String(item.parent) === id && numericId(item))
    .slice(0, 20)
    .map(item => {
      const own = Array.isArray(item.attributes) ? item.attributes.filter(attributeHasValue) : [];
      const labelled = own.length ? [] : labelledAttributes(item.variation);
      return {
        id: item.id,
        name: item.name,
        permalink: sameHostUrl(source, item.permalink),
        is_in_stock: item.is_in_stock,
        prices: item.prices && typeof item.prices === "object" ? item.prices : undefined,
        attributes: own.concat(labelled, fromParent.get(numericId(item)) || [])
      };
    });
  if (!variations.length) return [];
  return observationsFromWoo(source, {
    name: product.name || "",
    type: "variable",
    permalink: sameHostUrl(source, product.permalink),
    attributes: Array.isArray(product.attributes) ? product.attributes : [],
    variations
  }, checkedAt);
}

function relevantTo(focus, specs) {
  if (!focus || !focus.model || !specs || specs.listing === "accessory" || !specs.model) return false;
  if (String(specs.model).toLowerCase() !== String(focus.model).toLowerCase()) return false;
  return !focus.brand || !specs.brand || String(specs.brand).toLowerCase() === String(focus.brand).toLowerCase();
}

/* Answers that will not change on a retry: blocks, challenges, refusals, and the budget. */
const NO_RETRY = /^(unavailable HTTP|blocked$|HTTP 2\d\d$|unsupported_source|unknown_parent|request cap)/;

export async function runCoverage(options) {
  const sources = options.sources || [];
  const queries = options.queries || [];
  const fetchImpl = options.fetchImpl || fetch;
  const checkedAt = options.checkedAt || new Date().toISOString();
  const perPage = Math.min(20, Math.max(1, options.perPage || 20));
  const maxPages = Math.min(3, Math.max(1, options.maxPages || 2));
  const delayMs = options.delayMs == null ? 1000 : options.delayMs;
  const timeoutMs = options.timeoutMs || 12000;
  const retries = options.retries == null ? 1 : options.retries;
  const maxRequests = options.maxRequests || 80;
  const variantDetails = options.variantDetails === true;
  const pause = options.sleep || sleep;
  const observations = [];
  const errors = [];
  const checked = [];
  const skipped = [];
  let requests = 0;
  let detailRequests = 0;
  const only = options.pairs || null;
  const focus = options.focus && typeof options.focus === "object" ? options.focus : null;
  const detailLimit = focus && focus.model ? Math.max(0, Math.min(DETAIL_CAP, Number.isInteger(options.detailLimit) ? options.detailLimit : 0)) : 0;
  const noRetryOnBlock = options.retryBlocked === false;

  async function one(source, raw, kind) {
    const safe = trustedUrl(source, raw);
    if (!safe) return {error: "untrusted_url"};
    let last = "failed";
    let fetched = false;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (requests >= maxRequests) return {error: fetched ? last : "request cap"};
      if (kind === "detail" && detailRequests >= DETAIL_CAP) return {error: fetched ? last : "detail cap"};
      requests += 1;
      if (kind === "detail") detailRequests += 1;
      fetched = true;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const response = await fetchImpl(safe, {
          signal: ctrl.signal,
          redirect: "manual",
          headers: {
            "accept": "application/json,text/javascript",
            "user-agent": "ConnectifyMarketFetch/1.0 (public catalog; rate limited)"
          }
        });
        const type = String(response.headers.get("content-type") || "").toLowerCase();
        if (response.status === 401 || response.status === 403 || response.status === 429) throw new Error("unavailable HTTP " + response.status);
        if (response.status === 202 || (response.status >= 300 && response.status < 400)) throw new Error("blocked");
        if (!response.ok || (!type.includes("json") && !type.includes("javascript"))) throw new Error("HTTP " + response.status);
        const body = await response.json();
        const pages = Number(response.headers.get("x-wp-totalpages") || 0);
        return {body, pages};
      } catch (error) {
        last = error && error.name === "AbortError" ? "timeout" : String((error && error.message) || error);
        const canRetry = attempt < retries && requests < maxRequests && (kind !== "detail" || detailRequests < DETAIL_CAP)
          && !(noRetryOnBlock && NO_RETRY.test(last));
        if (!canRetry) break;
        await pause(delayMs);
      } finally {
        clearTimeout(timer);
      }
    }
    return {error: last};
  }

  function phoneQuery(query) {
    if (!query || query.kind === "accessory" || listingKind(query.text) === "accessory") return false;
    return query.kind === "phone" || listingKind(query.text) === "phone";
  }

  function take(source, query, rows) {
    if (!rows || !rows.length) return;
    if (!phoneQuery(query)) {
      observations.push(...rows);
      return;
    }
    let accessories = 0;
    for (const row of rows) {
      if (row && row.specs && row.specs.listing === "accessory") accessories += 1;
      else observations.push(row);
    }
    if (accessories) skipped.push({store: source.name, storeId: source.id, query: query.text, reason: "accessory", count: accessories});
  }

  function skipDetail(source, query, reason) {
    skipped.push({store: source.name, storeId: source.id, query, reason});
  }

  async function shopifyHandle(source, query, row) {
    const label = row.name || "";
    if (requests >= maxRequests || detailRequests >= DETAIL_CAP) {
      skipDetail(source, row.handle, detailRequests >= DETAIL_CAP ? "detail_cap" : "request_cap");
      take(source, query, [closedRow(source, label, "needs_variant", checkedAt)]);
      return;
    }
    const jsUrl = shopifyProductJsUrl(source, row.handle);
    if (!jsUrl) {
      errors.push({store: source.name, query: row.handle, error: "untrusted_url"});
      take(source, query, [closedRow(source, label, "untrusted_url", checkedAt)]);
      return;
    }
    const js = await one(source, jsUrl, "detail");
    await pause(delayMs);
    if (!js || js.error) {
      errors.push({store: source.name, query: row.handle, error: js ? js.error : "failed"});
      take(source, query, [closedRow(source, label, "needs_variant", checkedAt)]);
      return;
    }
    take(source, query, shopifyDetailRows(source, js.body, label, row.handle, checkedAt));
  }

  async function wooParent(source, query, product) {
    const label = product && product.name || "";
    if (requests >= maxRequests || detailRequests >= DETAIL_CAP) {
      skipDetail(source, query.text, detailRequests >= DETAIL_CAP ? "detail_cap" : "request_cap");
      take(source, query, [closedRow(source, label, "needs_variant", checkedAt)]);
      return;
    }
    const id = numericId(product);
    const detailUrl = id ? wooVariationsUrl(source, id) : "";
    if (!detailUrl) {
      errors.push({store: source.name, query: query.text, error: "needs_variant"});
      take(source, query, [closedRow(source, label, "needs_variant", checkedAt)]);
      return;
    }
    const detail = await one(source, detailUrl, "detail");
    await pause(delayMs);
    if (!detail || detail.error) {
      errors.push({store: source.name, query: query.text, error: detail ? detail.error : "failed"});
      take(source, query, [closedRow(source, label, "needs_variant", checkedAt)]);
      return;
    }
    const rows = wooDetailRows(source, product, detail.body, checkedAt);
    take(source, query, rows.length ? rows : [closedRow(source, label, "needs_variant", checkedAt)]);
  }

  async function wooFocusedParent(source, query, product) {
    const searchRows = observationsFromWoo(source, product, checkedAt);
    const url = wooVariationsUrl(source, numericId(product));
    if (!url || requests >= maxRequests) {
      if (url) skipDetail(source, query.text, "request_cap");
      take(source, query, searchRows);
      return;
    }
    const detail = await one(source, url, "detail");
    await pause(delayMs);
    if (!detail || detail.error) {
      errors.push({store: source.name, query: query.text, error: detail ? detail.error : "failed"});
      take(source, query, searchRows);
      return;
    }
    const rows = wooFocusedRows(source, product, detail.body, checkedAt);
    take(source, query, rows.length ? rows : searchRows);
  }

  async function shopifyFocused(source, query, found) {
    const wanted = [];
    found.forEach((row, index) => {
      if (!row || !row.handle || !HANDLE.test(row.handle) || !relevantTo(focus, row.specs)) return;
      const ranged = row.error === "variant_price_range";
      const thin = !ranged && row.status !== "incomplete" && (row.specs.storage == null || row.specs.color == null);
      if (ranged || thin) wanted.push({row, index, rank: ranged ? 0 : 1});
    });
    wanted.sort((a, b) => a.rank - b.rank || a.index - b.index);
    const chosen = wanted.slice(0, detailLimit).map(item => item.row);
    if (wanted.length > chosen.length) skipped.push({store: source.name, storeId: source.id, query: query.text, reason: "detail_limit", count: wanted.length - chosen.length});
    take(source, query, found.filter(row => !chosen.includes(row)));
    for (const row of chosen) {
      const jsUrl = shopifyProductJsUrl(source, row.handle);
      if (!jsUrl || requests >= maxRequests) {
        if (jsUrl) skipDetail(source, row.handle, "request_cap");
        take(source, query, [row]);
        continue;
      }
      const js = await one(source, jsUrl, "detail");
      await pause(delayMs);
      if (!js || js.error) {
        errors.push({store: source.name, query: row.handle, error: js ? js.error : "failed"});
        take(source, query, [row]);
        continue;
      }
      const rows = observationsFromShopifyJs(source, withTrustedHandle(js.body, row.handle), checkedAt);
      take(source, query, rows.length ? rows : [row]);
    }
  }

  const work = [];
  if (only) {
    for (const source of sources) {
      for (const query of queries) {
        if (source.brandAllow && query.brand && !source.brandAllow.includes(query.brand)) {
          skipped.push({store: source.name, storeId: source.id, query: query.text, reason: "brand_not_sold"});
        }
      }
    }
    for (const pair of only) {
      const source = sources.find(item => item.id === pair.store);
      const query = queries.find(item => item.text === pair.query);
      if (!source || !query) continue;
      if (source.brandAllow && query.brand && !source.brandAllow.includes(query.brand)) continue;
      work.push({source, query});
    }
  } else {
    for (const source of sources) {
      for (const query of queries) {
        if (source.brandAllow && query.brand && !source.brandAllow.includes(query.brand)) {
          skipped.push({store: source.name, storeId: source.id, query: query.text, reason: "brand_not_sold"});
          continue;
        }
        work.push({source, query});
      }
    }
  }
  for (const item of work) {
    const source = item.source;
    const query = item.query;
    if (requests >= maxRequests) {
      skipped.push({store: source.name, storeId: source.id, query: query.text, reason: "request_cap"});
      continue;
    }
    if (source.kind === "woo") {
      let pagesSeen = 0;
      let lastPage = 0;
      let parentsDetailed = 0;
      for (let page = 1; page <= maxPages; page++) {
        if (requests >= maxRequests) {
          skipped.push({store: source.name, storeId: source.id, query: query.text, reason: "request_cap", page});
          break;
        }
        const result = await one(source, coverageUrl(source, query.text, page, perPage), "search");
        await pause(delayMs);
        if (!result || result.error) {
          errors.push({store: source.name, query: query.text, page, error: result ? result.error : "failed"});
          break;
        }
        pagesSeen = result.pages || pagesSeen;
        lastPage = page;
        const products = Array.isArray(result.body) ? result.body : [];
        const focusedParents = [];
        if (focus && options.wooVariations === true) {
          for (const product of products) {
            if (focusedParents.length >= detailLimit) break;
            if (!product || typeof product !== "object" || !isVariableParent(product) || !numericId(product)) continue;
            if (!relevantTo(focus, parseSpecs(product.name || ""))) continue;
            focusedParents.push(product);
          }
        }
        for (const product of products) {
          if (focusedParents.includes(product)) {
            await wooFocusedParent(source, query, product);
            continue;
          }
          if (!variantDetails || !isVariableParent(product)) {
            take(source, query, observationsFromWoo(source, product, checkedAt));
            continue;
          }
          if (parentsDetailed >= 2) {
            skipDetail(source, query.text, "variant_limit");
            take(source, query, [closedRow(source, product.name, "needs_variant", checkedAt)]);
            continue;
          }
          parentsDetailed += 1;
          await wooParent(source, query, product);
        }
        if (products.length < perPage) break;
        if (result.pages && page >= result.pages) break;
      }
      checked.push({store: source.name, storeId: source.id, query: query.text, pages: lastPage});
      if (pagesSeen > lastPage) skipped.push({store: source.name, storeId: source.id, query: query.text, reason: "further_pages_not_fetched", pages: pagesSeen});
    } else {
      const result = await one(source, coverageUrl(source, query.text, 1, perPage), "search");
      await pause(delayMs);
      if (!result || result.error) {
        errors.push({store: source.name, query: query.text, error: result ? result.error : "failed"});
        checked.push({store: source.name, storeId: source.id, query: query.text, pages: 0});
        continue;
      }
      checked.push({store: source.name, storeId: source.id, query: query.text, pages: 1});
      const found = observationsFromShopifySuggest(source, result.body, checkedAt);
      if (focus) {
        await shopifyFocused(source, query, found);
      } else if (!variantDetails) {
        const ranged = found.filter(row => row.error === "variant_price_range" && row.handle).slice(0, 4);
        take(source, query, found.filter(row => row.error !== "variant_price_range"));
        for (const product of ranged) {
          if (requests >= maxRequests || detailRequests >= DETAIL_CAP) {
            take(source, query, [product]);
            skipDetail(source, product.handle, detailRequests >= DETAIL_CAP ? "detail_cap" : "request_cap");
            continue;
          }
          const jsUrl = shopifyProductJsUrl(source, product.handle);
          if (!jsUrl) {
            take(source, query, [product]);
            errors.push({store: source.name, query: product.handle, error: "untrusted_url"});
            continue;
          }
          const js = await one(source, jsUrl, "detail");
          await pause(delayMs);
          if (!js || js.error) {
            take(source, query, [product]);
            errors.push({store: source.name, query: product.handle, error: js ? js.error : "failed"});
            continue;
          }
          take(source, query, observationsFromShopifyJs(source, withTrustedHandle(js.body, product.handle), checkedAt));
        }
      } else {
        const selected = [];
        const overflow = [];
        const seenHandles = new Set();
        for (const row of found) {
          const handle = row && row.handle || "";
          if (!handle || seenHandles.has(handle)) continue;
          seenHandles.add(handle);
          if (!HANDLE.test(handle)) {
            errors.push({store: source.name, query: handle, error: "untrusted_url"});
            take(source, query, [closedRow(source, row.name, "untrusted_url", checkedAt)]);
            continue;
          }
          if (selected.length < 2) selected.push(row);
          else overflow.push(row);
        }
        for (const row of overflow) {
          skipDetail(source, row.handle, "variant_limit");
          take(source, query, [closedRow(source, row.name, "needs_variant", checkedAt)]);
        }
        for (const row of selected) await shopifyHandle(source, query, row);
      }
    }
  }
  return {observations: dedupe(observations), errors, requests, detailRequests, checkedAt, checked, skipped};
}
