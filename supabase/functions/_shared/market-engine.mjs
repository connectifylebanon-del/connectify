/* Connectify market pricing. Pure functions only: no network, no database, no stock changes. */
import {accessoryMatch} from "./market-accessories.mjs";

export const DEFAULT_SETTINGS = {
  automationEnabled: false,
  writesEnabled: false,
  minMarginPct: null,
  lbpPerUsd: null,
  lbpRateVerified: false,
  productAuto: {},
  appliedKeys: []
};

export function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function undercut(competitorUsd) {
  const price = Number(competitorUsd);
  if (!Number.isFinite(price) || price <= 0) return {ok: false, reason: "missing_price"};
  // The upper edge stays in the lower band: $100 is 2%, $500 is 1%, $1000 is 0.5%.
  // The next cent starts the next band. Above $1000 is 0.2%.
  let rate;
  if (price <= 100) rate = 0.02;
  else if (price <= 500) rate = 0.01;
  else if (price <= 1000) rate = 0.005;
  else rate = 0.002;
  return {ok: true, rate, target: round2(price * (1 - rate))};
}

export function toUsd(amount, currency, settings) {
  const value = Number(amount);
  const code = String(currency || "").toUpperCase();
  if (!Number.isFinite(value) || value <= 0) return {ok: false, reason: "missing_price"};
  if (code === "USD") return {ok: true, usd: round2(value)};
  if (code === "LBP") {
    const rate = Number(settings && settings.lbpPerUsd);
    if (!(settings && settings.lbpRateVerified) || !(rate > 0)) return {ok: false, reason: "unverified_exchange_rate"};
    return {ok: true, usd: round2(value / rate)};
  }
  return {ok: false, reason: "unsupported_currency"};
}

function clean(text) {
  return String(text || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

/* A listing made for a phone ("... for Samsung S26 Ultra", "compatible with iPhone 17") is an
   accessory, whatever its product name ("Ostand", "Q3 Air"). The phone it names is the one it
   fits, not the item being sold. */
const COMPATIBLE_WITH = /\b(?:for|compatible\s+with|fits|designed\s+for|made\s+for|works\s+with)\s+(?:the\s+)?(?:new\s+)?(?:apple\s+|samsung\s+(?:galaxy\s+)?)?(?:iphone|ipad|galaxy|(?:z\s*)?(?:fold|flip)\s*\d|s\s*\d{2}\b|a\s*\d{2}\b)/i;

function isAccessory(text) {
  return /\b(cases?|covers?|chargers?|cables?|protectors?|protection|tempered|magsafe|holders?|earbuds?|earphones?|headphones?|adapters?|power\s*banks?|screen\s*guards?|films?|lenses|lens|mounts?|kits?|skins?|bumpers?|pouches|straps?|glass|stands?|kickstands?|sleeves?|wallets?|folios?|holsters?|grips?|shields?)\b/i.test(text)
    || COMPATIBLE_WITH.test(text);
}

export function listingKind(text) {
  const s = clean(text);
  if (!s) return "other";
  if (isAccessory(s)) return "accessory";
  if (modelFrom(s).model) return "phone";
  return "other";
}

/* Colour names as stores write them. Canonical values compare equal whatever the spacing,
   hyphens, or grey/gray spelling. A colour is only read when the listing states it. */
const COLOR_PHRASES = [
  ["cosmic orange", "cosmic orange"],
  ["deep blue", "deep blue"],
  ["mist blue", "mist blue"],
  ["sky blue", "sky blue"],
  ["light blue", "light blue"],
  ["space black", "space black"],
  ["space gray", "space gray"],
  ["space grey", "space gray"],
  ["rose gold", "rose gold"],
  ["deep purple", "deep purple"],
  ["natural titanium", "natural titanium"],
  ["black titanium", "black titanium"],
  ["white titanium", "white titanium"],
  ["blue titanium", "blue titanium"],
  ["desert titanium", "desert titanium"],
  ["pacific blue", "pacific blue"],
  ["sierra blue", "sierra blue"],
  ["alpine green", "alpine green"],
  ["phantom black", "phantom black"],
  ["titanium silverblue", "titanium silverblue"],
  ["titanium silver blue", "titanium silverblue"],
  ["titanium whitesilver", "titanium whitesilver"],
  ["titanium white silver", "titanium whitesilver"],
  ["titanium jetblack", "titanium jetblack"],
  ["titanium jet black", "titanium jetblack"],
  ["titanium jadegreen", "titanium jadegreen"],
  ["titanium pinkgold", "titanium pinkgold"],
  ["titanium black", "titanium black"],
  ["titanium gray", "titanium gray"],
  ["titanium grey", "titanium gray"],
  ["titanium violet", "titanium violet"],
  ["titanium blue", "titanium blue"],
  ["titanium green", "titanium green"],
  ["titanium yellow", "titanium yellow"],
  ["titanium orange", "titanium orange"],
  ["cobalt violet", "cobalt violet"],
  ["awesome navy", "awesome navy"],
  ["awesome lightgray", "awesome lightgray"],
  ["jet black", "jetblack"],
  ["jetblack", "jetblack"],
  ["icy blue", "icyblue"],
  ["icyblue", "icyblue"],
  ["product red", "product red"],
  ["midnight", "midnight"],
  ["starlight", "starlight"],
  ["graphite", "graphite"],
  ["ultramarine", "ultramarine"],
  ["lavender", "lavender"],
  ["silver", "silver"],
  ["black", "black"],
  ["white", "white"],
  ["blue", "blue"],
  ["green", "green"],
  ["gold", "gold"],
  ["pink", "pink"],
  ["purple", "purple"],
  ["yellow", "yellow"],
  ["orange", "orange"],
  ["coral", "coral"],
  ["cream", "cream"],
  ["navy", "navy"],
  ["gray", "gray"],
  ["grey", "gray"],
  ["beige", "beige"],
  ["red", "red"]
].sort((a, b) => b[0].length - a[0].length);

const COLOR_PATTERNS = COLOR_PHRASES.map(([phrase, canon]) => [new RegExp("\\b" + phrase.split(/\s+/).join("\\s*") + "\\b", "i"), canon]);

function colorText(text) {
  return clean(text).toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

/* Words that turn a basic colour into a different named colour ("Crisp Blue" is not "Blue"). */
const COLOR_MODIFIERS = new Set([
  "light", "dark", "deep", "sky", "crisp", "pale", "ice", "icy", "mist", "navy", "sierra", "pacific", "alpine",
  "ocean", "royal", "baby", "mint", "sage", "rose", "space", "cosmic", "phantom", "awesome", "cobalt", "jade",
  "glacier", "lime", "olive", "teal", "sand", "desert", "storm", "silver", "sunset", "coral", "blush", "lemon",
  "forest", "emerald", "burgundy", "midnight", "titanium", "natural", "starlight", "pearl", "frost", "arctic"
]);

export function colorFromText(text) {
  const s = colorText(text);
  if (!s) return null;
  for (const [pattern, canon] of COLOR_PATTERNS) {
    const found = pattern.exec(s);
    if (!found) continue;
    if (!/\s/.test(found[0])) {
      const before = /([a-z]+)\s*$/.exec(s.slice(0, found.index));
      if (before && COLOR_MODIFIERS.has(before[1]) && before[1] !== canon) return before[1] + " " + canon;
    }
    return canon;
  }
  return null;
}

/* Comparison key for a colour from either side. Unknown names compare as written. */
export function colorKey(value) {
  if (value == null || value === "") return null;
  const s = colorText(value);
  if (!s || NOT_A_COLOR.test(s)) return null;
  return colorFromText(s) || s.replace(/\bgrey\b/g, "gray");
}

/* Placeholder values some stores put in a colour option. They state nothing. */
const NOT_A_COLOR = /^(?:random|assorted|as shown|default|default title|mixed|multi ?colou?r|n\/?a|none|any|other|standard|\W+)$/;

export function storageFromText(text) {
  const s = clean(text).toLowerCase();
  if (!s) return null;
  const terra = s.match(/(\d+(?:\.\d+)?)\s*terra\b/);
  if (terra) return Number(terra[1]) * 1024;
  const tb = s.match(/(\d+(?:\.\d+)?)\s*tb\b/);
  if (tb) return Number(tb[1]) * 1024;
  const gb = s.match(/(\d+(?:\.\d+)?)\s*gb\b/);
  if (gb) return Number(gb[1]);
  if (/^\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return null;
}

export function simFromText(text) {
  const s = clean(text);
  if (!s) return null;
  if (/e-?\s*sim[\s-]*only/i.test(s)) return "esim";
  if (/(nano|physical|1|single)?\s*-?\s*sim\s*(\+|\/|,|&|-|and)\s*e-?\s*sim/i.test(s)) return "psim";
  if (/e-?\s*sim\s*(\+|\/|,|&|-|and)\s*(nano|physical|1|single)?\s*-?\s*sim/i.test(s)) return "psim";
  if (/\bdual\b/i.test(s)) return "dual";
  if (/nano|physical|1\s*sim|single\s*sim|\b1sim\b/i.test(s)) return "psim";
  if (/\besim\b|e-sim/i.test(s)) return "esim";
  return null;
}

export function activationFromText(text) {
  const s = clean(text);
  if (!s) return null;
  if (/\b(not|non|un)[-\s]*activ/i.test(s) || /\binactive\b/i.test(s)) return "inactive";
  if (/\bactivat(?:ed|ion)\b/i.test(s) || /\bactive\b/i.test(s)) return "active";
  return null;
}

export function warrantyProviderFromText(text) {
  const s = clean(text).toLowerCase();
  if (!s) return null;
  if (/apple\s*care|\bapple\s+warrant/.test(s)) return "apple";
  if (/\bsamsung\s+warrant/.test(s)) return "samsung";
  if (/\b(seller|shop|store|dealer)\s+warrant/.test(s)) return "seller";
  if (/\binternational\s+warrant/.test(s)) return "international";
  if (/\blocal\s+warrant/.test(s)) return "local";
  return null;
}

/* Warranty length only when the listing states it: "1 year", "2 years warranty",
   "12 months warranty" (whole years only), or "no warranty". */
function warrantyYearsFromText(text) {
  const s = clean(text);
  if (!s) return null;
  if (/\b(no|without)\s+warrant/i.test(s)) return 0;
  const years = s.match(/(\d+)\s*-?\s*years?\b/i);
  if (years) return Number(years[1]);
  const months = s.match(/(\d+)\s*-?\s*months?\s*(?:of\s*)?warrant/i);
  if (months && Number(months[1]) > 0 && Number(months[1]) % 12 === 0) return Number(months[1]) / 12;
  return null;
}

export const PROPOSED_QUOTE_MAX_AGE_HOURS = 72;

export function safeListingUrl(value) {
  try {
    const url = new URL(String(value || "").trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    if (url.username || url.password) return "";
    return url.toString();
  } catch {
    return "";
  }
}

export function quoteAgeHours(checkedAt, now) {
  const at = Date.parse(checkedAt || "");
  const clock = Date.parse(now || "");
  if (!Number.isFinite(at) || !Number.isFinite(clock)) return null;
  return (clock - at) / 36e5;
}

export function listingEvidence(obs) {
  if (!obs) return {ok: false, reason: "missing_quote"};
  if (clean(obs.store).length < 2) return {ok: false, reason: "missing_store"};
  const rawUrl = String(obs.url || "").trim();
  if (!rawUrl) return {ok: false, reason: "missing_url"};
  if (!safeListingUrl(rawUrl)) return {ok: false, reason: "unsafe_url"};
  if (!(Number(obs.price) > 0)) return {ok: false, reason: "missing_price"};
  const code = String(obs.currency || "").toUpperCase();
  if (code !== "USD" && code !== "LBP") return {ok: false, reason: "unsupported_currency"};
  if (obs.status === "failed") return {ok: false, reason: obs.error || "failed"};
  if (obs.status === "out_of_stock" || obs.available === false) return {ok: false, reason: "out_of_stock"};
  if (obs.status === "incomplete" || obs.status === "unverified_stock" || obs.available !== true) return {ok: false, reason: obs.error || "unverified_stock"};
  if (!Number.isFinite(Date.parse(obs.checkedAt || ""))) return {ok: false, reason: "missing_checked_at"};
  return {ok: true};
}

/* Exact model identity. Order matters: the more specific name (FE, Edge, Ultra, Air) is tried
   before the plain number, so "Galaxy S25 FE" never reads as "Galaxy S25". A generation that
   is not stated ("iPhone SE") gives no model at all. */
const SAMSUNG_PREFIX = "(?:galaxy\\s*|samsung\\s*(?:galaxy\\s*)?)";
const SAMSUNG_S = "(?:galaxy\\s*(?:s\\s*)?|samsung\\s*(?:galaxy\\s*)?s\\s*)";
const MODEL_RULES = [
  [/iphone\s*(?:\d+\s*)?air\b/i, "apple", () => "air"],
  [/iphone\s*duo\b/i, "apple", () => "duo"],
  [/iphone\s*se\b\s*(?:\(\s*)?(?:3\b|3rd|third|2022)/i, "apple", () => "se3"],
  [/iphone\s*se\b\s*(?:\(\s*)?(?:2\b|2nd|second|2020)/i, "apple", () => "se2"],
  [/iphone\s*se\b/i, "apple", () => null],
  [/iphone\s*(\d+)\s*pro\s*max/i, "apple", m => m[1] + "promax"],
  [/iphone\s*(\d+)\s*pro\b/i, "apple", m => m[1] + "pro"],
  [/iphone\s*(\d+)\s*plus/i, "apple", m => m[1] + "plus"],
  [/iphone\s*(\d+)\s*(mini|e)\b(?!\s*-?\s*sim)/i, "apple", m => m[1] + m[2].toLowerCase()],
  [/iphone\s*(\d+)\b/i, "apple", m => m[1]],
  [new RegExp(SAMSUNG_PREFIX + "(?:z\\s*)?fold\\s*(\\d+)\\s*ultra", "i"), "samsung", m => "fold" + m[1] + "ultra"],
  [new RegExp(SAMSUNG_PREFIX + "(?:z\\s*)?fold\\s*(\\d+)", "i"), "samsung", m => "fold" + m[1]],
  [new RegExp(SAMSUNG_PREFIX + "(?:z\\s*)?flip\\s*(\\d+)\\s*fe\\b", "i"), "samsung", m => "flip" + m[1] + "fe"],
  [new RegExp(SAMSUNG_PREFIX + "(?:z\\s*)?flip\\s*(\\d+)", "i"), "samsung", m => "flip" + m[1]],
  [new RegExp(SAMSUNG_PREFIX + "tab\\s*([a-z0-9]+)", "i"), "samsung", m => "tab" + m[1].toLowerCase()],
  [new RegExp(SAMSUNG_S + "(\\d+)\\s*ultra", "i"), "samsung", m => "s" + m[1] + "ultra"],
  [new RegExp(SAMSUNG_S + "(\\d+)\\s*fe\\b", "i"), "samsung", m => "s" + m[1] + "fe"],
  [new RegExp(SAMSUNG_S + "(\\d+)\\s*edge\\b", "i"), "samsung", m => "s" + m[1] + "edge"],
  [new RegExp(SAMSUNG_S + "(\\d+)\\s*(?:plus\\b|\\+)", "i"), "samsung", m => "s" + m[1] + "plus"],
  [new RegExp("(?:galaxy\\s*|samsung\\s*(?:galaxy\\s*)?)s\\s*(\\d+)\\b", "i"), "samsung", m => "s" + m[1]],
  [new RegExp(SAMSUNG_PREFIX + "a\\s*(\\d+)\\b", "i"), "samsung", m => "a" + m[1]],
  [/redmi\s*note\s*(\d+)\s*pro\s*\+/i, "xiaomi", m => "redminote" + m[1] + "proplus"],
  [/redmi\s*note\s*(\d+)\s*pro/i, "xiaomi", m => "redminote" + m[1] + "pro"],
  [/redmi\s*note\s*(\d+)/i, "xiaomi", m => "redminote" + m[1]],
  [/poco\s*([a-z]\d+)/i, "xiaomi", m => "poco" + m[1].toLowerCase()],
  [/ipad\s*pro\b/i, "apple", () => "ipadpro"],
  [/ipad\s*air\b/i, "apple", () => "ipadair"],
  [/ipad\b/i, "apple", () => "ipad"]
];

function modelFrom(text) {
  const s = clean(text);
  const rules = MODEL_RULES;
  for (const [re, brand, model] of rules) {
    const found = s.match(re);
    if (found) return {brand, model: isAccessory(s) ? null : model(found)};
  }
  const brand = /samsung|galaxy/i.test(s) ? "samsung"
    : /apple|iphone|ipad/i.test(s) ? "apple"
    : /xiaomi|redmi|poco/i.test(s) ? "xiaomi"
    : /infinix/i.test(s) ? "infinix"
    : /tecno/i.test(s) ? "tecno"
    : /honor/i.test(s) ? "honor"
    : null;
  return {brand, model: null};
}

export function parseSpecs(text, hints) {
  const s = clean(text);
  const extra = hints || {};
  const identity = modelFrom(s + " " + (extra.name || ""));
  let storage = null;
  let ram = null;
  const ramWord = s.match(/(\d+(?:\.\d+)?)\s*gb\s*ram\b/i);
  if (ramWord) ram = Number(ramWord[1]);
  const pair = s.match(/(\d+(?:\.\d+)?)\s*gb\s*\/\s*(\d+(?:\.\d+)?)\s*(gb|tb)\b/i)
    || s.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(gb|tb)\b/i);
  if (pair) {
    ram = ram == null ? Number(pair[1]) : ram;
    storage = pair[3].toLowerCase() === "tb" ? Number(pair[2]) * 1024 : Number(pair[2]);
  }
  if (storage == null) {
    const terra = s.match(/(\d+(?:\.\d+)?)\s*terra\b/i);
    if (terra) storage = Number(terra[1]) * 1024;
  }
  if (storage == null) {
    const sizes = [];
    const re = /(\d+(?:\.\d+)?)\s*(tb|gb)\b/ig;
    let m;
    while ((m = re.exec(s))) {
      if (/mah/i.test(s.slice(Math.max(0, m.index - 6), m.index + m[0].length + 4))) continue;
      const gb = m[2].toLowerCase() === "tb" ? Number(m[1]) * 1024 : Number(m[1]);
      if (ram != null && gb === ram) continue;
      sizes.push(gb);
    }
    if (sizes.length) storage = Math.max(...sizes);
  }
  let condition = null;
  if (/like[\s-]*new/i.test(s)) condition = "likenew";
  else if (/open[\s-]*box/i.test(s)) condition = "open";
  else if (/refurb|\brenewed\b/i.test(s)) condition = "refurb";
  else if (/\bused\b|\bpre[\s-]*owned\b/i.test(s)) condition = "used";
  else if (/\bnew\b/i.test(s)) condition = "new";
  const sim = simFromText(s);
  const warrantyYears = warrantyYearsFromText(s);
  let region = null;
  const regionMatch = s.match(/\b(uk|usa|us|hong kong|hk|eu|uae|ae|japan|china|middle east)\b/i);
  if (regionMatch) region = regionMatch[1].toLowerCase().replace("usa", "us").replace("hong kong", "hk").replace("uae", "ae").replace("middle east", "me");
  const hintedStorage = extra.storage != null && extra.storage !== "" ? storageFromText(extra.storage) : null;
  const specs = {
    brand: identity.brand || extra.brand || null,
    model: isAccessory(s) ? null : (extra.model || identity.model),
    storage: hintedStorage != null ? hintedStorage : storage,
    ram: extra.ram != null && extra.ram !== "" ? Number(extra.ram) : ram,
    condition: extra.condition || condition,
    sim: extra.sim || sim,
    color: extra.color ? (colorFromText(extra.color) || String(extra.color).toLowerCase()) : colorFromText(s),
    warrantyYears: extra.warrantyYears != null && extra.warrantyYears !== "" ? Number(extra.warrantyYears) : warrantyYears,
    warrantyProvider: extra.warrantyProvider || warrantyProviderFromText(s),
    region: extra.region || region,
    activation: extra.activation || activationFromText(s),
    listing: isAccessory(s) ? "accessory" : (identity.model || extra.model ? "phone" : "other")
  };
  return specs;
}

function wooAmount(prices) {
  if (!prices || prices.price == null || prices.price === "") return {ok: false, reason: "missing_price"};
  const raw = Number(prices.price);
  const minor = Number(prices.currency_minor_unit ?? 2);
  if (!Number.isFinite(raw) || raw <= 0) return {ok: false, reason: "missing_price"};
  const range = prices.price_range;
  if (range && range.min_amount != null && range.max_amount != null && String(range.min_amount) !== String(range.max_amount)) {
    return {ok: false, reason: "variant_price_range"};
  }
  return {ok: true, amount: round2(raw / (10 ** minor)), currency: prices.currency_code || ""};
}

/* Price the store lists for a whole variable product (one price or a min-max range).
   Shown to staff as unverified context only; it is never a variant price. */
function listedRange(min, max, currency) {
  const low = Number(min);
  const high = Number(max);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high < low) return null;
  return {min: round2(low), max: round2(high), currency: String(currency || "").toUpperCase().slice(0, 3)};
}

function wooListed(prices, fallbackCurrency) {
  if (!prices || typeof prices !== "object") return null;
  const minor = Number(prices.currency_minor_unit ?? 2);
  if (!Number.isInteger(minor) || minor < 0 || minor > 4) return null;
  const scale = 10 ** minor;
  const currency = prices.currency_code || fallbackCurrency;
  const range = prices.price_range;
  if (range && range.min_amount != null && range.max_amount != null) return listedRange(Number(range.min_amount) / scale, Number(range.max_amount) / scale, currency);
  if (prices.price != null && prices.price !== "") return listedRange(Number(prices.price) / scale, Number(prices.price) / scale, currency);
  return null;
}

const SPEC_FIELDS = ["color", "storage", "sim", "condition", "warrantyYears", "warrantyProvider", "region", "activation"];
const ATTR_FIELDS = [
  ["color", ["color", "colour"]],
  ["storage", ["storage", "storagecapacity", "capacity"]],
  ["sim", ["sim", "simtype"]],
  ["condition", ["condition"]],
  ["warranty", ["warranty", "warrantytype", "warrantyprovider"]],
  ["region", ["region"]],
  ["activation", ["activation", "activationstatus"]]
];

function attrKey(name) {
  return clean(name).toLowerCase().replace(/^pa_/, "").replace(/[^a-z0-9]+/g, "");
}

function fieldForAttr(name) {
  const key = attrKey(name);
  if (!key) return "";
  for (const [field, names] of ATTR_FIELDS) {
    if (names.includes(key)) return field;
  }
  return "";
}

function attributeValues(attr) {
  let values = (attr && (attr.terms || attr.options) || []).map(term => clean(term && (term.name || term.value) || term)).filter(Boolean);
  if (!values.length && attr && attr.value != null && attr.value !== "") {
    const raw = Array.isArray(attr.value) ? attr.value : [attr.value];
    values = raw.map(item => clean(item)).filter(Boolean);
  }
  return values;
}

function explicitPiece(field, value) {
  const raw = clean(value);
  const text = field !== "sim" && /^[a-z0-9]+(?:-[a-z0-9]+)+$/i.test(raw) ? raw.replace(/-/g, " ") : raw;
  if (!text) return {};
  if (field === "color") {
    const color = colorKey(text);
    return color ? {color} : {};
  }
  if (field === "storage") {
    const storage = storageFromText(text);
    return storage != null ? {storage} : {};
  }
  if (field === "sim") {
    const sim = simFromText(text);
    return sim ? {sim} : {};
  }
  if (field === "activation") {
    const activation = activationFromText(text);
    return activation ? {activation} : {};
  }
  const parsed = parseSpecs(text);
  if (field === "condition") return parsed.condition ? {condition: parsed.condition} : {};
  if (field === "region") return parsed.region ? {region: parsed.region} : {};
  if (field === "warranty") {
    const piece = {};
    if (parsed.warrantyYears != null) piece.warrantyYears = parsed.warrantyYears;
    if (parsed.warrantyProvider) piece.warrantyProvider = parsed.warrantyProvider;
    return piece;
  }
  return {};
}

function blankExplicit() {
  return {specs: {}, conflicts: new Set(), display: []};
}

function addConflict(explicit, field) {
  if (field === "warranty") {
    explicit.conflicts.add("warrantyYears");
    explicit.conflicts.add("warrantyProvider");
  } else if (field) explicit.conflicts.add(field);
}

function mergePiece(explicit, piece) {
  for (const [key, value] of Object.entries(piece || {})) {
    if (value == null || value === "") continue;
    if (explicit.specs[key] == null) explicit.specs[key] = value;
    else if (String(explicit.specs[key]).toLowerCase() !== String(value).toLowerCase()) explicit.conflicts.add(key);
  }
}

function explicitFromAttributes(attributes) {
  const explicit = blankExplicit();
  for (const attr of attributes || []) {
    const field = fieldForAttr(attr && (attr.name || attr.taxonomy));
    if (!field) continue;
    const values = attributeValues(attr);
    if (values.length !== 1 || ambiguousValue(field, values[0])) {
      addConflict(explicit, field);
      continue;
    }
    mergePiece(explicit, explicitPiece(field, values[0]));
    explicit.display.push(values[0]);
  }
  for (const key of explicit.conflicts) explicit.specs[key] = null;
  return explicit;
}

function explicitFromShopify(product, variant) {
  const explicit = blankExplicit();
  (product && product.options || []).forEach((opt, index) => {
    const raw = variant && variant["option" + (index + 1)];
    if (!raw || raw === "Default Title") return;
    const field = fieldForAttr(optionName(opt));
    if (!field) return;
    if (ambiguousValue(field, raw)) {
      addConflict(explicit, field);
      explicit.display.push(clean(raw));
      return;
    }
    mergePiece(explicit, explicitPiece(field, raw));
    explicit.display.push(clean(raw));
  });
  for (const key of explicit.conflicts) explicit.specs[key] = null;
  return explicit;
}

function sharedExplicit(variations) {
  const objects = (variations || []).filter(item => item && typeof item === "object");
  const explicit = blankExplicit();
  if (!objects.length) return explicit;
  const parsed = objects.map(item => explicitFromAttributes(item.attributes));
  for (const field of SPEC_FIELDS) {
    const values = parsed.map(item => item.specs[field]).filter(value => value != null && value !== "");
    if (!values.length) continue;
    const agreed = values.length === parsed.length && new Set(values.map(value => String(value).toLowerCase())).size === 1;
    if (!agreed) explicit.conflicts.add(field);
    else explicit.specs[field] = values[0];
  }
  if (!explicit.conflicts.size) explicit.display = parsed[0].display.slice();
  for (const key of explicit.conflicts) explicit.specs[key] = null;
  return explicit;
}

function storageChoices(text) {
  const s = clean(text).toLowerCase();
  if (!s) return [];
  const pair = s.match(/(\d+(?:\.\d+)?)\s*gb\s*\/\s*(\d+(?:\.\d+)?)\s*(gb|tb)\b/)
    || s.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*(gb|tb)\b/);
  if (pair) return [pair[3] === "tb" ? Number(pair[2]) * 1024 : Number(pair[2])];
  const ramWord = s.match(/(\d+(?:\.\d+)?)\s*gb\s*ram\b/);
  const found = [];
  const re = /(\d+(?:\.\d+)?)\s*(terra|tb|gb)\b/g;
  let match;
  while ((match = re.exec(s))) {
    if (/mah/.test(s.slice(Math.max(0, match.index - 6), match.index + match[0].length + 4))) continue;
    const gb = match[2] === "gb" ? Number(match[1]) : Number(match[1]) * 1024;
    if (ramWord && gb === Number(ramWord[1])) continue;
    found.push(gb);
  }
  return [...new Set(found)];
}

function conditionChoices(text) {
  const s = clean(text);
  if (!s) return [];
  const found = [];
  if (/like[\s-]*new/i.test(s)) found.push("likenew");
  if (/open[\s-]*box/i.test(s)) found.push("open");
  if (/refurb|\brenewed\b/i.test(s)) found.push("refurb");
  if (/\bused\b|\bpre[\s-]*owned\b/i.test(s)) found.push("used");
  if (/\bnew\b/i.test(s) && !/like[\s-]*new/i.test(s)) found.push("new");
  return [...new Set(found)];
}

function ambiguousValue(field, value) {
  if (field === "storage") return storageChoices(value).length > 1;
  if (field === "condition") return conditionChoices(value).length > 1;
  return false;
}

function ownWooPrice(variation) {
  if (!variation || typeof variation !== "object") return null;
  if (variation.prices && variation.prices.price != null && variation.prices.price !== "") return wooAmount(variation.prices);
  if (variation.price != null && variation.price !== "") {
    const amount = Number(variation.price);
    if (!Number.isFinite(amount) || amount <= 0) return {ok: false, reason: "missing_price"};
    return {ok: true, amount: round2(amount), currency: variation.currency || ""};
  }
  return null;
}

function optionName(option) {
  if (typeof option === "string") return option;
  return option && (option.name || option.taxonomy) || "";
}

function withExplicit(texts, explicit, extra, conflictOnly) {
  const list = (Array.isArray(texts) ? texts : [texts]).map(text => clean(text)).filter(Boolean);
  const parents = (Array.isArray(conflictOnly) ? conflictOnly : (conflictOnly ? [conflictOnly] : [])).map(text => clean(text)).filter(Boolean);
  const specs = explicit && explicit.specs || {};
  const conflicts = explicit && explicit.conflicts || new Set();
  const parsed = parseSpecs(list.join(" "), Object.assign({}, extra || {}, {
    color: specs.color || null,
    storage: specs.storage,
    sim: specs.sim,
    condition: specs.condition || null,
    warrantyYears: specs.warrantyYears,
    warrantyProvider: specs.warrantyProvider || null,
    region: specs.region || null,
    activation: specs.activation || null
  }));
  const textSpecs = list.map(text => parseSpecs(text, extra || {}));
  const parentSpecs = parents.map(text => parseSpecs(text, extra || {}));
  const textConflicts = new Set();
  for (const text of list.concat(parents)) {
    if (storageChoices(text).length > 1) textConflicts.add("storage");
    if (conditionChoices(text).length > 1) textConflicts.add("condition");
  }
  for (const key of SPEC_FIELDS) {
    if (conflicts.has(key) || textConflicts.has(key)) {
      parsed[key] = null;
      continue;
    }
    const values = [];
    if (specs[key] != null && specs[key] !== "") values.push(specs[key]);
    for (const spec of textSpecs) {
      if (spec[key] != null && spec[key] !== "") values.push(spec[key]);
    }
    const unique = new Set(values.map(value => String(value).toLowerCase()));
    if (unique.size > 1) parsed[key] = null;
    else if (unique.size === 1) parsed[key] = values[0];
    const foreign = parentSpecs.map(spec => spec[key]).filter(value => value != null && value !== "");
    const foreignUnique = new Set(foreign.map(value => String(value).toLowerCase()));
    if (foreignUnique.size > 1) parsed[key] = null;
    else if (foreignUnique.size === 1 && (parsed[key] == null || parsed[key] === "" || String(parsed[key]).toLowerCase() !== String(foreign[0]).toLowerCase())) parsed[key] = null;
  }
  const parentIdentity = parents.length ? parseSpecs(parents.join(" "), extra || {}) : null;
  if (parentIdentity && parentIdentity.listing === "accessory") {
    parsed.listing = "accessory";
    parsed.model = null;
  } else if (parentIdentity && parsed.listing !== "accessory") {
    if (!parsed.brand && parentIdentity.brand) parsed.brand = parentIdentity.brand;
    if (!parsed.model && parentIdentity.model) parsed.model = parentIdentity.model;
    if (parsed.model) parsed.listing = "phone";
  }
  return parsed;
}

export function observationsFromWoo(store, product, checkedAt) {
  const name = clean(product && product.name);
  const when = checkedAt || null;
  const base = {
    store: store.name,
    sourceId: store.id,
    url: product && product.permalink || "",
    checkedAt: when,
    currency: store.currency || "USD"
  };
  if (!product || !name) return [{...base, name: name || "", price: null, available: null, status: "failed", error: "missing_product", specs: parseSpecs("")}];
  const variations = Array.isArray(product.variations) ? product.variations : [];
  const objects = variations.filter(item => item && typeof item === "object");
  const idOnly = variations.length > 0 && objects.length === 0;
  const detailed = objects.filter(item => ownWooPrice(item));
  const parentRange = product.prices && product.prices.price_range;
  const parentRanged = parentRange && parentRange.min_amount != null && parentRange.max_amount != null && String(parentRange.min_amount) !== String(parentRange.max_amount);
  const variable = product.type === "variable" || (variations.length > 0 && product.type !== "variation");
  const shared = sharedExplicit(objects);
  if (!variable) {
    const explicit = explicitFromAttributes(product.attributes);
    const money = wooAmount(product.prices);
    const label = [name, ...explicit.display].filter(Boolean).join(" ");
    const available = product.is_in_stock != null ? !!product.is_in_stock : null;
    const specs = withExplicit([name], explicit);
    let status = "ok";
    let error = "";
    if (!money.ok) { status = "incomplete"; error = money.reason; }
    else if (available == null) { status = "unverified_stock"; error = "stock_not_stated"; }
    else if (!available) { status = "out_of_stock"; }
    if (/pre-?\s*order/i.test(label)) { status = "incomplete"; error = "preorder"; }
    return [{
      ...base,
      name: clean(label),
      price: money.ok ? money.amount : null,
      currency: money.ok ? (money.currency || base.currency) : base.currency,
      available: available === true,
      status, error, specs
    }].filter(row => !store.brandAllow || (row.specs.brand && store.brandAllow.includes(row.specs.brand)));
  }
  if (!detailed.length) {
    return [{
      ...base, name, price: null, available: null, status: "incomplete",
      error: parentRanged ? "variant_price_range" : (idOnly ? "needs_variant" : (shared.conflicts.size ? "conflicting_variant" : "needs_variant")),
      listed: wooListed(product.prices, base.currency),
      specs: withExplicit([name], idOnly ? blankExplicit() : shared)
    }];
  }
  return detailed.map(row => {
    const money = ownWooPrice(row);
    const explicit = explicitFromAttributes(row.attributes);
    const variantName = clean(row.name && row.name !== name ? row.name : "");
    const label = [name, variantName, ...explicit.display].filter(Boolean).join(" ");
    const available = row.is_in_stock == null ? null : !!row.is_in_stock;
    const specs = withExplicit(variantName ? [variantName] : [], explicit, undefined, [name]);
    let status = "ok";
    let error = "";
    if (!money.ok) { status = "incomplete"; error = money.reason; }
    else if (available == null) { status = "unverified_stock"; error = "stock_not_stated"; }
    else if (!available) { status = "out_of_stock"; }
    if (/pre-?\s*order/i.test(label)) { status = "incomplete"; error = "preorder"; }
    return {
      ...base,
      name: clean(label),
      url: Object.hasOwn(row, "permalink") ? (row.permalink || "") : (base.url || ""),
      price: money.ok ? money.amount : null,
      currency: money.ok ? (money.currency || base.currency) : base.currency,
      available: available === true,
      status, error, specs
    };
  }).filter(row => !store.brandAllow || (row.specs.brand && store.brandAllow.includes(row.specs.brand)));
}

export function observationsFromShopify(store, product, checkedAt) {
  const title = clean(product && product.title);
  const handle = product && product.handle;
  const when = checkedAt || null;
  if (!product || !title) return [];
  const brandHint = clean(product.vendor);
  return (product.variants || []).map(variant => {
    const explicit = explicitFromShopify(product, variant);
    const variantTitle = variant.title && variant.title !== "Default Title" ? variant.title : "";
    const many = (product.variants || []).length > 1;
    const bits = [title, variantTitle, ...explicit.display].filter(Boolean);
    const label = clean(bits.join(" "));
    const price = variant.price == null || variant.price === "" ? null : Number(variant.price);
    const available = variant.available;
    const identity = {brand: /samsung/i.test(brandHint) && !identityBrand(title) ? "samsung" : null};
    const texts = many ? [variantTitle].filter(Boolean) : [title, variantTitle].filter(Boolean);
    const specs = withExplicit(texts, explicit, identity, many ? [title] : undefined);
    let status = "ok";
    let error = "";
    if (!Number.isFinite(price) || price <= 0) { status = "incomplete"; error = "missing_price"; }
    else if (available == null) { status = "unverified_stock"; error = "stock_not_stated"; }
    else if (!available) status = "out_of_stock";
    if (/pre-?\s*order/i.test(label)) { status = "incomplete"; error = "preorder"; }
    return {
      store: store.name,
      sourceId: store.id,
      name: label,
      price: Number.isFinite(price) && price > 0 ? round2(price) : null,
      currency: store.currency || "USD",
      url: handle ? store.origin + "/products/" + handle + (variant.id ? "?variant=" + variant.id : "") : "",
      available: available === true,
      checkedAt: when,
      status, error, specs
    };
  }).filter(row => !store.brandAllow || (row.specs.brand && store.brandAllow.includes(row.specs.brand)));
}

export function observationsFromShopifySuggest(store, payload, checkedAt) {
  const products = ((((payload || {}).resources || {}).results || {}).products) || [];
  const when = checkedAt || null;
  return products.flatMap(product => {
    const title = clean(product && product.title);
    if (!title) return [];
    const min = Number(product.price_min != null ? product.price_min : product.price);
    const max = Number(product.price_max != null ? product.price_max : product.price);
    const handle = product.handle || "";
    const specs = parseSpecs(title, {brand: /samsung/i.test(product.vendor || "") ? "samsung" : null});
    const url = handle ? store.origin + "/products/" + handle : "";
    const single = Number.isFinite(min) && Number.isFinite(max) && min > 0 && min === max;
    let status = "ok";
    let error = "";
    if (!single) { status = "incomplete"; error = "variant_price_range"; }
    else if (product.available == null) { status = "unverified_stock"; error = "stock_not_stated"; }
    else if (!product.available) status = "out_of_stock";
    if (/pre-?\s*order/i.test(title)) { status = "incomplete"; error = "preorder"; }
    return [{
      store: store.name, sourceId: store.id, name: title, handle,
      listed: !single && status === "incomplete" ? listedRange(min, max, store.currency || "USD") : null,
      price: single && status !== "incomplete" ? round2(min) : null,
      currency: store.currency || "USD", url, available: product.available === true,
      checkedAt: when, status, error, specs
    }];
  }).filter(row => !store.brandAllow || (row.specs.brand && store.brandAllow.includes(row.specs.brand)));
}

export function observationsFromShopifyJs(store, product, checkedAt) {
  const variants = ((product && product.variants) || []).map(variant => Object.assign({}, variant, {
    price: Number.isFinite(Number(variant.price)) ? (Number(variant.price) / 100).toFixed(2) : ""
  }));
  return observationsFromShopify(store, Object.assign({}, product, {variants}), checkedAt);
}

export function coverageQueries(catalog) {
  const seen = new Set();
  const queries = [];
  for (const sku of catalog || []) {
    if (!sku || sku.kind !== "phone" || !sku.title) continue;
    const key = sku.title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    queries.push({text: sku.title, brand: (sku.specs && sku.specs.brand) || null, kind: "phone"});
  }
  return queries;
}

export function coverageUrl(source, query, page, perPage) {
  if (source.kind === "woo") {
    const url = new URL(source.endpoint);
    url.searchParams.set("search", query);
    url.searchParams.set("per_page", String(perPage));
    url.searchParams.set("page", String(page));
    return url.toString();
  }
  const url = new URL("/search/suggest.json", source.origin);
  url.searchParams.set("q", query);
  url.searchParams.set("resources[type]", "product");
  url.searchParams.set("resources[limit]", String(Math.min(10, perPage)));
  return url.toString();
}

export function matchReport(catalog, observations, settings) {
  const result = evaluate(catalog, observations, settings, observations);
  const phones = (catalog || []).filter(sku => sku.kind === "phone");
  const bySku = new Map(result.proposals.map(row => [row.sku, row]));
  const high = [];
  const review = [];
  const unmatched = [];
  for (const sku of phones) {
    const row = bySku.get(sku.sku);
    const reviews = result.matches.filter(match => match.sku && match.sku.sku === sku.sku && match.level === "review")
      .sort((a, b) => (a.reasons || []).length - (b.reasons || []).length);
    const closest = reviews[0] || null;
    const entry = {
      sku: sku.sku, title: sku.title, detail: sku.detail || "",
      store: row && row.confidence === "high" ? row.store : (closest && closest.obs ? closest.obs.store : ""),
      competitor: row ? row.competitor : null,
      block: row ? row.block : "no_verified_price",
      confidence: row ? row.confidence : "none",
      reasons: row && row.confidence === "high" ? [] : (closest ? closest.reasons : [])
    };
    if (row && row.confidence === "high") high.push(entry);
    else if (row && row.confidence === "review") review.push(entry);
    else unmatched.push(entry);
  }
  return {relevant: phones.length, high: high.length, review: review.length, unmatched: unmatched.length, highSkus: high, reviewSkus: review, unmatchedSkus: unmatched};
}

const FACT_FIELDS = ["warrantyYears", "warrantyProvider", "region", "sim", "condition", "activation"];

export function applyVerifiedFacts(sku, facts) {
  if (!sku || !facts || facts.verified !== true) return sku;
  const specs = Object.assign({}, sku.specs);
  for (const field of FACT_FIELDS) {
    const value = facts[field];
    if (value == null || value === "") continue;
    if (specs[field] != null && specs[field] !== "") continue;
    specs[field] = field === "warrantyYears" ? Number(value) : value;
  }
  return Object.assign({}, sku, {specs, factsVerified: true});
}

export function readStoredOffer(record, gate) {
  if (!record || record.key == null) return {ok: false, reason: "no_readback"};
  if (!gate || !gate.ref) return {ok: false, reason: "missing_sku"};
  if (gate.kind === "phone") {
    if (record.key !== "units") return {ok: false, reason: "wrong_key"};
    const units = Array.isArray(record.data) ? record.data : [];
    const unit = units.find(item => item && item.id === gate.ref.unit);
    if (!unit) return {ok: false, reason: "missing_sku"};
    return {ok: true, price: unit.p, qty: unit.qty, color: unit.c, storage: unit.st, sim: unit.sim, cond: unit.cond};
  }
  if (gate.kind === "ph") {
    if (record.key !== "ph") return {ok: false, reason: "wrong_key"};
    const data = record.data && typeof record.data === "object" ? record.data : {};
    const box = data[gate.ref.id];
    const variants = box && box.v && typeof box.v === "object" ? box.v : {};
    const ov = variants[gate.ref.vi] || variants[String(gate.ref.vi)] || null;
    return {ok: true, price: ov && ov.p != null ? Number(ov.p) : null, qty: ov && ov.q != null ? ov.q : null, variant: gate.ref.vi};
  }
  return {ok: false, reason: "unknown_kind"};
}

export function inspectStored(record, gate, expected) {
  const offer = readStoredOffer(record, gate);
  if (!offer.ok) return offer;
  const wanted = expected || {};
  if (gate.kind === "phone") {
    for (const field of ["color", "storage", "sim", "cond"]) {
      if (wanted[field] != null && String(offer[field]) !== String(wanted[field])) {
        return {ok: false, reason: "variant_changed", offer};
      }
    }
  }
  const price = offer.price != null ? offer.price : (wanted.catalogPrice != null ? wanted.catalogPrice : null);
  return {ok: true, offer: Object.assign({}, offer, {price}), priceMatches: Number(price) === Number(gate.price), qty: offer.qty};
}

export function confirmReadback(record, gate, expected) {
  const inspected = inspectStored(record, gate, expected);
  if (!inspected.ok) return inspected;
  if (!inspected.priceMatches) return {ok: false, reason: "price_mismatch", offer: inspected.offer};
  return {ok: true, offer: inspected.offer};
}

export const COLLECTOR_STAGING_HOST = "akgilfixljswqljmedmg.supabase.co";
export const COLLECTOR_PRODUCTION_HOST = "yxkzjwcmmtiljakttyfh.supabase.co";

export function assertCollectorTarget(url) {
  let parsed;
  try { parsed = new URL(String(url || "")); }
  catch { return {ok: false, status: 403, reason: "refusing unset project"}; }
  if (parsed.protocol !== "https:") return {ok: false, status: 403, reason: "refusing non-https project"};
  if (parsed.host === COLLECTOR_PRODUCTION_HOST) return {ok: false, status: 403, reason: "refusing production project"};
  if (parsed.host !== COLLECTOR_STAGING_HOST) return {ok: false, status: 403, reason: "market-check is limited to the staging project"};
  return {ok: true, status: 200, host: parsed.host};
}

/* Where the scan-only collector (market-check) may run: the staging project, and, by owner decision
   (Nov 2026), the live project. Every other host is refused. assertCollectorTarget above stays
   staging-only for the staging test tools. */
export const SCAN_TARGET_HOSTS = Object.freeze([COLLECTOR_STAGING_HOST, COLLECTOR_PRODUCTION_HOST]);

export function assertScanTarget(url) {
  let parsed;
  try { parsed = new URL(String(url || "")); }
  catch { return {ok: false, status: 403, reason: "refusing unset project"}; }
  if (parsed.protocol !== "https:") return {ok: false, status: 403, reason: "refusing non-https project"};
  if (!SCAN_TARGET_HOSTS.includes(parsed.host) || parsed.pathname.replace(/\/+$/, "") !== "" || parsed.search || parsed.username) {
    return {ok: false, status: 403, reason: "market-check runs only on the Connectify projects"};
  }
  return {ok: true, status: 200, host: parsed.host, production: parsed.host === COLLECTOR_PRODUCTION_HOST};
}

/* Same answer for every wrong guess, whatever its length or how much of it matches. */
export function sameSecret(given, expected) {
  const a = String(given == null ? "" : given);
  const b = String(expected == null ? "" : expected);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0 && b.length > 0;
}

export function commercialDrift(beforeUnits, beforeOrders, afterUnits, afterOrders) {
  const beforeU = new Map((beforeUnits || []).map(unit => [unit && unit.id, unit]));
  const afterU = new Map((afterUnits || []).map(unit => [unit && unit.id, unit]));
  let pricesChanged = 0;
  let stockChanged = 0;
  for (const id of new Set([...beforeU.keys(), ...afterU.keys()])) {
    const before = beforeU.get(id);
    const after = afterU.get(id);
    if (!before || !after || Number(before.p) !== Number(after.p)) pricesChanged += 1;
    if (!before || !after || Number(before.qty) !== Number(after.qty)) stockChanged += 1;
  }
  const beforeO = new Map((beforeOrders || []).map(order => [order && order.id, order]));
  const afterO = new Map((afterOrders || []).map(order => [order && order.id, order]));
  let ordersChanged = 0;
  for (const id of new Set([...beforeO.keys(), ...afterO.keys()])) {
    const before = beforeO.get(id);
    const after = afterO.get(id);
    const sameItems = before && after && JSON.stringify(before.items || []) === JSON.stringify(after.items || []);
    if (!before || !after || before.status !== after.status || before.stock_applied !== after.stock_applied || before.code !== after.code || !sameItems) ordersChanged += 1;
  }
  return {pricesChanged, stockChanged, ordersChanged};
}

export function schedulerDecision(env, header, config) {
  const secret = env && String(env.MARKET_SCHEDULER_SECRET || "");
  if (!secret) return {ok: false, status: 403, reason: "scheduler secret is not configured"};
  if (!header || !sameSecret(header, secret)) return {ok: false, status: 403, reason: "scheduler unauthorized"};
  if (!config || config.enabled !== true) return {ok: false, status: 403, reason: "scheduler disabled"};
  return {ok: true, status: 200, reason: "ok"};
}

export function selectCoverageBatch(queries, sources, config) {
  const maxRequests = Math.min(40, Math.max(1, Number(config && config.max_requests) || 24));
  const offset = Math.max(0, Number(config && config.next_offset) || 0);
  const pairs = [];
  const skipped = [];
  for (const query of queries || []) {
    for (const source of sources || []) {
      if (source.brandAllow && query.brand && !source.brandAllow.includes(query.brand)) {
        skipped.push({store: source.id, query: query.text, reason: "brand_not_sold"});
        continue;
      }
      pairs.push({store: source.id, query: query.text, brand: query.brand || null});
    }
  }
  const selected = pairs.slice(offset, offset + maxRequests);
  const deferred = pairs.slice(0, offset).concat(pairs.slice(offset + maxRequests)).map(pair => ({store: pair.store, query: pair.query, reason: "request_cap"}));
  const nextOffset = !pairs.length || offset + selected.length >= pairs.length ? 0 : offset + selected.length;
  return {selected, skipped: skipped.concat(deferred), nextOffset, eligible: pairs.length};
}

export function decideRecord(state, input) {
  const box = state || {};
  const decisions = box.decisions || (box.decisions = []);
  if (!input || input.staff !== true) return {ok: false, reason: "staff only"};
  const status = input.status;
  if (!["approved", "rejected", "applied", "restored"].includes(status)) return {ok: false, reason: "bad status"};
  if (status === "applied" || status === "restored") return {ok: false, reason: "price changes use market_commit_price"};
  const row = {
    id: "d" + (decisions.length + 1),
    sku: input.sku,
    status,
    target_price: input.target == null ? null : Number(input.target),
    previous_price: input.previous == null ? null : Number(input.previous),
    apply_key: status === "applied" ? input.applyKey : null,
    proposal: input.proposal || {},
    created_at: input.now || new Date().toISOString()
  };
  decisions.push(row);
  return {ok: true, id: row.id, row};
}

export function parseManualCsv(text, checkedAt) {
  const lines = String(text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const header = lines[0].split(",").map(s => s.trim().toLowerCase());
  const idx = name => header.indexOf(name);
  const start = header.includes("store") ? 1 : 0;
  const cols = start ? header : ["store", "name", "price", "currency", "url", "available"];
  return lines.slice(start).map(line => {
    const cells = line.split(",").map(s => s.trim());
    const get = name => {
      const at = cols.indexOf(name);
      return at >= 0 ? cells[at] || "" : "";
    };
    const price = get("price") === "" ? null : Number(get("price"));
    const availableWord = get("available").toLowerCase();
    const available = availableWord === "in_stock" || availableWord === "true" || availableWord === "yes" ? true
      : availableWord === "out_of_stock" || availableWord === "false" || availableWord === "no" ? false : null;
    const specs = parseSpecs(get("name"), {
      brand: get("brand") || null,
      model: get("model") || null,
      storage: get("storage") || null,
      ram: get("ram") || null,
      condition: get("condition") || null,
      sim: get("sim") || null,
      color: get("color") || null,
      warrantyYears: get("warranty") || null,
      region: get("region") || null,
      activation: get("activation") || null,
      warrantyProvider: get("warranty_provider") || get("warrantyprovider") || null
    });
    let status = "ok";
    let error = "";
    if (!get("store") || !get("name")) { status = "failed"; error = "missing_identity"; }
    else if (!Number.isFinite(price) || price <= 0) { status = "incomplete"; error = "missing_price"; }
    else if (available == null) { status = "unverified_stock"; error = "stock_not_stated"; }
    else if (!available) status = "out_of_stock";
    return {
      store: get("store"),
      sourceId: "manual",
      name: get("name"),
      price: Number.isFinite(price) && price > 0 ? round2(price) : null,
      currency: (get("currency") || "USD").toUpperCase(),
      url: get("url"),
      available: available === true,
      checkedAt: get("checked_at") || checkedAt || null,
      status, error, specs
    };
  });
}

function same(a, b) {
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return String(a).toLowerCase() === String(b).toLowerCase();
}

const PHONE_MUST_STATE = new Set(["storage", "color", "condition", "sim", "warrantyYears", "warrantyProvider", "region", "activation"]);

export function matchPair(sku, obs) {
  if (sku && sku.kind === "acc") return accessoryMatch(sku, obs);
  const a = sku.specs || {};
  const b = (obs && obs.specs) || {};
  const observedKind = b.listing || listingKind((obs && obs.name) || "");
  if ((sku.kind === "phone" && observedKind === "accessory") || (sku.kind === "accessory" && observedKind === "phone")) {
    return {level: "reject", reasons: ["accessory"]};
  }
  if (!a.brand || !b.brand || !same(a.brand, b.brand)) return {level: "reject", reasons: ["brand"]};
  if (!a.model || !b.model || !same(a.model, b.model)) return {level: "reject", reasons: ["model"]};
  const reasons = [];
  let uncertain = false;
  for (const field of ["storage", "ram", "condition", "sim", "color", "warrantyYears", "warrantyProvider", "region", "activation"]) {
    const left = a[field];
    const right = b[field];
    const leftMissing = left == null || left === "";
    const rightMissing = right == null || right === "";
    if (leftMissing && rightMissing) {
      if (sku.kind === "phone" && PHONE_MUST_STATE.has(field)) {
        uncertain = true;
        reasons.push("missing_" + field);
      }
      continue;
    }
    if (leftMissing || rightMissing) { uncertain = true; reasons.push("missing_" + field); continue; }
    if (field === "color" ? colorKey(left) !== colorKey(right) : !same(left, right)) return {level: "reject", reasons: ["conflict_" + field]};
  }
  if (uncertain) return {level: "review", reasons};
  return {level: "high", reasons: []};
}

/* The device a text names, even inside an accessory title ("Clear case iPhone 17 Pro Max" ->
   17promax). For what an accessory FITS only; never use it to call a listing a phone. */
export function deviceModel(text) {
  const s = clean(text);
  for (const [re, brand, model] of MODEL_RULES) {
    const found = s.match(re);
    if (found) return {brand, model: model(found)};
  }
  return {brand: null, model: null};
}

/* Brand and exact model stated by a text, or nulls. Accessories have no model. */
export function modelIdentity(text) {
  const found = modelFrom(text);
  return {brand: found.brand || null, model: found.model || null};
}

function identityBrand(text) {
  return modelFrom(text).brand;
}

function latestObservations(observations) {
  const best = new Map();
  for (const obs of observations || []) {
    const key = [obs && obs.store, obs && obs.url, obs && obs.name, obs && obs.currency].join("|");
    const prev = best.get(key);
    if (!prev || String(obs.checkedAt || "") > String(prev.checkedAt || "")) best.set(key, obs);
  }
  return [...best.values()];
}

function jumped(obs, history) {
  const prior = (history || []).filter(row => row.store === obs.store && row.url === obs.url && row.currency === obs.currency && (!row.name || !obs.name || row.name === obs.name) && row.price > 0 && row.checkedAt && obs.checkedAt && row.checkedAt < obs.checkedAt)
    .sort((a, b) => a.checkedAt < b.checkedAt ? 1 : -1)[0];
  if (!prior) return false;
  return Math.abs(obs.price - prior.price) / prior.price > 0.2;
}

export function evaluate(catalog, observations, settings, history) {
  const cfg = Object.assign({}, DEFAULT_SETTINGS, settings || {});
  const matches = [];
  for (const obs of latestObservations(observations)) {
    if (!obs || obs.status === "failed") {
      matches.push({obs, sku: null, level: "reject", reasons: [obs && obs.error || "failed"]});
      continue;
    }
    if (obs.status === "out_of_stock" || obs.available === false) {
      matches.push({obs, sku: null, level: "exclude", reasons: ["out_of_stock"]});
      continue;
    }
    if (!(obs.price > 0) || obs.status === "incomplete" || obs.status === "unverified_stock") {
      matches.push({obs, sku: null, level: "exclude", reasons: [obs.error || obs.status || "unusable"]});
      continue;
    }
    const hits = [];
    let rejectReasons = ["no_catalog"];
    for (const sku of catalog || []) {
      const result = matchPair(sku, obs);
      if (result.level === "reject") { rejectReasons = result.reasons; continue; }
      if (result.level === "high") {
        const evidence = listingEvidence(obs);
        if (!evidence.ok) {
          hits.push({obs, sku, level: "review", reasons: [evidence.reason]});
          continue;
        }
      }
      hits.push({obs, sku, level: result.level, reasons: result.reasons});
    }
    if (!hits.length) matches.push({obs, sku: null, level: "reject", reasons: rejectReasons});
    else matches.push(...hits);
  }
  const proposals = (catalog || []).map(sku => {
    const related = matches.filter(m => m.sku && m.sku.sku === sku.sku);
    const usable = [];
    const notes = [];
    for (const match of related) {
      if (match.level !== "high") { notes.push(match.level); continue; }
      const money = toUsd(match.obs.price, match.obs.currency, cfg);
      if (!money.ok) { notes.push(money.reason); continue; }
      if (jumped(match.obs, history)) { notes.push("sudden_change"); continue; }
      usable.push({match, usd: money.usd});
    }
    usable.sort((a, b) => a.usd - b.usd);
    const best = usable[0] || null;
    const reviews = related.filter(match => match.level === "review" && match.obs && match.obs.price > 0)
      .sort((a, b) => (a.reasons || []).length - (b.reasons || []).length);
    const closest = reviews[0] || null;
    const cut = best ? undercut(best.usd) : {ok: false};
    let block = null;
    if (!best || !cut.ok) block = "no_verified_price";
    else if (cfg.minMarginPct == null || cfg.minMarginPct === "") block = "margin_not_configured";
    else if (!(Number(sku.cost) > 0)) block = "missing_cost";
    else if (cut.target < Number(sku.cost)) block = "negative_profit";
    else if (cut.target < round2(Number(sku.cost) * (1 + Number(cfg.minMarginPct) / 100))) block = "below_margin";
    else if (sku.price > 0 && (Math.abs(cut.target - sku.price) / sku.price > 0.15 || Math.abs(cut.target - sku.price) > 150)) block = "unusual_change";
    const target = cut.ok ? cut.target : null;
    const reasons = best ? [] : (closest ? closest.reasons : []);
    const confidence = best ? "high" : (closest ? "review" : "none");
    return {
      sku: sku.sku,
      kind: sku.kind,
      ref: sku.ref || null,
      title: sku.title,
      detail: sku.detail || "",
      current: sku.price == null ? null : sku.price,
      cost: Number(sku.cost) > 0 ? Number(sku.cost) : null,
      competitor: best ? best.usd : null,
      store: best ? best.match.obs.store : "",
      url: best ? best.match.obs.url : "",
      checkedAt: best ? best.match.obs.checkedAt : "",
      confidence,
      reviewStore: !best && closest ? closest.obs.store : "",
      reviewPrice: !best && closest ? closest.obs.price : null,
      reviewUrl: !best && closest ? closest.obs.url : "",
      reviewCheckedAt: !best && closest ? closest.obs.checkedAt : "",
      reasons,
      explanation: proposalExplanation(block, reasons, confidence),
      rate: cut.ok ? cut.rate : null,
      target,
      profit: target != null && Number(sku.cost) > 0 ? round2(target - Number(sku.cost)) : null,
      margin: target != null && Number(sku.cost) > 0 ? round2((target - Number(sku.cost)) / Number(sku.cost) * 100) : null,
      sources: usable.map(row => ({store: row.match.obs.store, price: row.usd, url: row.match.obs.url})),
      block,
      status: block ? "blocked" : "proposed",
      notes
    };
  });
  return {matches, proposals};
}

function proposalExplanation(block, reasons, confidence) {
  if (confidence === "high" && !block) return "Verified in-stock offer. The recommendation undercuts it and stays above the recorded cost and minimum margin.";
  if (block === "negative_profit") return "Blocked: the undercut is below the recorded purchase cost.";
  if (block === "below_margin") return "Blocked: the undercut misses the minimum margin.";
  if (block === "missing_cost") return "Blocked: no purchase cost is recorded, so profit cannot be checked.";
  if (block === "margin_not_configured") return "Blocked: no minimum margin is configured.";
  if (block === "unusual_change") return "Blocked: the change is larger than the safety limit.";
  if (block === "no_verified_price" && reasons.length) return "Needs review: " + reasons.join(", ") + ". Missing details are not assumed.";
  if (block === "no_verified_price") return "No verified in-stock offer.";
  return block || "";
}

export function applyKey(proposal) {
  return [proposal.sku, proposal.target, proposal.url, proposal.competitor].join("|");
}

export function canApply(proposal, settings, decision, mode) {
  const cfg = Object.assign({}, DEFAULT_SETTINGS, settings || {});
  const path = mode || "manual";
  if (path === "automatic") {
    if (!cfg.automationEnabled || !cfg.writesEnabled) return {ok: false, reason: "automation_disabled"};
    if (!cfg.productAuto || !cfg.productAuto[proposal.sku]) return {ok: false, reason: "product_disabled"};
  } else if (path !== "manual") return {ok: false, reason: "bad_mode"};
  if (decision !== "approved") return {ok: false, reason: "not_approved"};
  if (!proposal || proposal.block || !(proposal.target > 0)) return {ok: false, reason: (proposal && proposal.block) || "no_verified_price"};
  const key = applyKey(proposal);
  if ((cfg.appliedKeys || []).includes(key)) return {ok: false, reason: "already_applied"};
  return {ok: true, reason: "ok", price: proposal.target, previous: proposal.current, key, sku: proposal.sku, ref: proposal.ref, kind: proposal.kind, mode: path};
}

export function canRestore(entry) {
  if (!entry || !(entry.previous > 0) || !entry.sku) return {ok: false, reason: "no_previous_price"};
  return {ok: true, price: entry.previous, sku: entry.sku, ref: entry.ref, kind: entry.kind};
}

function simulationEligibility(proposal, now) {
  const notes = proposal.notes || [];
  const reasons = proposal.reasons || [];
  const age = quoteAgeHours(proposal.checkedAt, now);
  if (proposal.confidence === "high" && proposal.checkedAt && now && age != null && age < 0) {
    return {eligibility: "Needs verification", reason: "quote_in_future", eligible: false};
  }
  if (proposal.confidence === "high" && proposal.checkedAt && now && age != null && age > PROPOSED_QUOTE_MAX_AGE_HOURS) {
    return {eligibility: "Stale quote", reason: "quote_older_than_" + PROPOSED_QUOTE_MAX_AGE_HOURS + "h", eligible: false};
  }
  if (proposal.confidence !== "high") {
    if (notes.includes("unsupported_currency") || notes.includes("unverified_exchange_rate") || notes.includes("sudden_change")) {
      return {eligibility: "Needs verification", reason: notes.find(note => note === "unsupported_currency" || note === "unverified_exchange_rate" || note === "sudden_change"), eligible: false};
    }
    if (reasons.some(reason => String(reason).startsWith("missing_") || reason === "unsafe_url" || reason === "missing_url" || reason === "missing_store" || reason === "missing_checked_at" || reason === "unverified_stock")) {
      return {eligibility: reasons.some(reason => String(reason).startsWith("missing_") && !["missing_url", "missing_store", "missing_checked_at", "missing_price"].includes(reason)) ? "Insufficient product specifications" : "Needs verification", reason: reasons.join(", "), eligible: false};
    }
    if (proposal.confidence === "review") return {eligibility: "Needs verification", reason: reasons.join(", ") || proposal.block || "needs_review", eligible: false};
    return {eligibility: "No reliable competitor match", reason: proposal.block || "no_verified_price", eligible: false};
  }
  if (proposal.block === "below_margin" || proposal.block === "negative_profit") {
    return {eligibility: "Blocked by margin", reason: proposal.block, eligible: false};
  }
  if (proposal.block) return {eligibility: "Needs verification", reason: proposal.block, eligible: false};
  if (!now) return {eligibility: "Needs verification", reason: "quote_age_not_checked", eligible: false};
  return {eligibility: "Eligible for review", reason: "ready_for_manual_review", eligible: true};
}

function usableExceptAge(sku, obs, settings, history) {
  if (!sku || !obs || matchPair(sku, obs).level !== "high" || !listingEvidence(obs).ok) return null;
  const money = toUsd(obs.price, obs.currency, settings);
  if (!money.ok || jumped(obs, history)) return null;
  return money;
}

function ageExclusionReason(age) {
  if (age != null && age < 0) return "quote_in_future";
  if (age != null && age > PROPOSED_QUOTE_MAX_AGE_HOURS) return "quote_older_than_" + PROPOSED_QUOTE_MAX_AGE_HOURS + "h";
  return "";
}

function exclusionText(excluded) {
  return "Excluded: " + excluded.map(row => row.store + " $" + row.price + " (" + row.reason + ")").join("; ");
}

function simulationCandidates(catalog, observations, settings, history, now) {
  const excludedBySku = new Map((catalog || []).map(sku => [sku.sku, []]));
  if (!now) return {considered: observations || [], excludedBySku};
  const considered = [];
  for (const obs of latestObservations(observations)) {
    const reason = ageExclusionReason(quoteAgeHours(obs && obs.checkedAt, now));
    if (!reason) {
      considered.push(obs);
      continue;
    }
    let held = false;
    for (const sku of catalog || []) {
      const money = usableExceptAge(sku, obs, settings, history);
      if (!money) continue;
      held = true;
      excludedBySku.get(sku.sku).push({store: obs.store || "", price: money.usd, reason});
    }
    if (!held) considered.push(obs);
  }
  return {considered, excludedBySku};
}

function quoteProblem(sku, observations) {
  let failed = false;
  for (const obs of observations || []) {
    if (!obs) continue;
    if (obs.status === "failed") { failed = true; continue; }
    if (obs.available === false || obs.status === "out_of_stock") {
      const pair = matchPair(sku, obs);
      if (pair.level !== "reject") return "out_of_stock";
    }
    if (obs.status === "unverified_stock" || obs.status === "incomplete" || obs.available == null) {
      const pair = matchPair(sku, obs);
      if (pair.level !== "reject") return obs.error || obs.status || "unverified_stock";
    }
  }
  return failed ? "failed_collector" : "";
}

export function simulatePrices(input) {
  const source = input || {};
  const settings = Object.assign({}, DEFAULT_SETTINGS, source.settings || {});
  const facts = source.facts || {};
  const catalog = (source.catalog || []).map(sku => applyVerifiedFacts(sku, facts[sku.sku]));
  const observations = source.observations || [];
  const history = source.history || [];
  const now = source.now || null;
  const candidates = simulationCandidates(catalog, observations, settings, history, now);
  const result = evaluate(catalog, candidates.considered, settings, history);
  const bySku = new Map(catalog.map(sku => [sku.sku, sku]));
  const rows = result.proposals.map(proposal => {
    const excluded = candidates.excludedBySku.get(proposal.sku) || [];
    const decision = simulationEligibility(proposal, now);
    const problem = quoteProblem(bySku.get(proposal.sku), observations);
    if (!decision.eligible && decision.eligibility === "No reliable competitor match" && problem && !excluded.length) {
      decision.eligibility = problem === "out_of_stock" ? "Needs verification" : "No reliable competitor match";
      decision.reason = problem;
    }
    if (excluded.length && proposal.confidence !== "high") {
      decision.eligibility = excluded.some(row => row.reason !== "quote_in_future") ? "Stale quote" : "Needs verification";
      decision.reason = exclusionText(excluded);
      decision.eligible = false;
    } else if (excluded.length) {
      decision.reason = decision.reason + ". " + exclusionText(excluded);
    }
    const observed = proposal.competitor;
    const calculatedTarget = proposal.target;
    const target = decision.eligible ? calculatedTarget : null;
    const current = proposal.current;
    return {
      sku: proposal.sku,
      title: proposal.title,
      detail: proposal.detail || "",
      current,
      store: decision.eligible || proposal.confidence === "high" ? proposal.store : "",
      url: safeListingUrl(proposal.url),
      observed: proposal.confidence === "high" ? observed : null,
      target,
      calculatedTarget: proposal.confidence === "high" ? calculatedTarget : null,
      difference: target != null && current > 0 ? round2(target - current) : null,
      margin: decision.eligible ? proposal.margin : null,
      profit: decision.eligible ? proposal.profit : null,
      confidence: proposal.confidence,
      ageHours: quoteAgeHours(proposal.checkedAt, now),
      eligibility: decision.eligibility,
      eligible: decision.eligible,
      reason: decision.reason,
      block: proposal.block,
      excluded
    };
  });
  return {
    mode: "simulation",
    written: false,
    pricesChanged: false,
    approved: false,
    automationEnabled: false,
    writesEnabled: false,
    schedulerEnabled: false,
    proposedMaxAgeHours: PROPOSED_QUOTE_MAX_AGE_HOURS,
    rows
  };
}
