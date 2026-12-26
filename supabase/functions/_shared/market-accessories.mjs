/* Accessory identity and matching for the competitor check. Pure functions: no network, no DB.

   Rules (the same honesty rules as phones):
   - A detail is read only when the text states it. Nothing is inferred from the store, the
     brand's usual specs, or "what it probably is".
   - Exact match only for a BRANDED item whose required details (per category) are stated on
     both sides and equal. Own-brand or unbranded items (for example "Connectify" cases) and
     whole categories without a product identity (cases, screen and lens protectors, bands,
     holders) are never exact: they can only be a "similar item" at review level.
   - A different item (other category, other brand, other fitted phone, other model) is not a
     match at all. Same item with a different variant (20W vs 25W, 1m vs 2m) is a conflict.

   Module note: this file and market-engine.mjs import each other. Neither calls the other
   at load time, only inside functions, so the import cycle is safe in Node, Deno and browsers. */
import {colorFromText, colorKey, deviceModel} from "./market-engine.mjs";

export const ACCESSORY_FIELDS = Object.freeze(["category", "brand", "model", "watts", "connector", "lengthM", "sizeMm", "capacityMah", "fits", "storage", "color", "condition", "chip", "ramGb", "screenIn", "year"]);

/* What the price checks cover besides phones: tablets and laptops only (owner decision,
   Nov 2026). Cases, chargers, cables, earbuds, watches and other accessories are left out of
   scans, comparisons and suggestions. The matcher below still understands them, but nothing
   feeds them in: the admin catalog and the server both drop every other category. */
export const DEVICE_CATEGORIES = Object.freeze(["tablet", "laptop"]);
export function isCheckedDevice(category) {
  return DEVICE_CATEGORIES.includes(category);
}

/* Laptop details that must agree when both sides state them. */
const LAPTOP_DETAILS = ["chip", "ramGb", "screenIn", "year"];

/* Categories without a reliable product identity: always "similar item" at best. */
const SIMILAR_ONLY = new Set(["case", "screen", "lens", "band", "watch_protection", "holder", "other"]);

/* Details that must be stated on both sides (and equal) for an exact match. */
const MUST_STATE = {
  earbuds: ["brand", "model", "condition"],
  headphones: ["brand", "model", "condition"],
  watch: ["brand", "model", "sizeMm", "condition", "color"],
  charger: ["brand", "watts"],
  car_charger: ["brand", "watts"],
  wireless_charger: ["brand", "model"],
  cable: ["brand", "connector", "lengthM"],
  powerbank: ["brand", "capacityMah"],
  tablet: ["brand", "model", "storage", "condition", "color"],
  laptop: ["brand", "model", "chip", "ramGb", "storage", "condition"]
};

/* Brands we recognise in listing text. Own brand and "generic" words mean no brand. */
/* Third-party brands are checked first. Apple and Samsung come last and only by their own words
   or by products only they make, so "case for Galaxy S26" is not read as a Samsung product. */
const BRANDS = [
  ["wiwu", /\bwiwu\b/i], ["anker", /\banker\b/i], ["baseus", /\bbaseus\b/i], ["belkin", /\bbelkin\b/i],
  ["ugreen", /\bugreen\b/i], ["spigen", /\bspigen\b/i], ["esr", /\besr\b/i], ["torras", /\btorras\b/i],
  ["nexacore", /\bnexacore\b/i], ["xiaomi", /\b(xiaomi|redmi)\b/i], ["huawei", /\bhuawei\b/i], ["jbl", /\bjbl\b/i],
  ["sony", /\bsony\b/i], ["green lion", /\bgreen\s*lion\b/i], ["porodo", /\bporodo\b/i], ["powerology", /\bpowerology\b/i],
  ["momax", /\bmomax\b/i], ["hoco", /\bhoco\b/i], ["joyroom", /\bjoyroom\b/i], ["ldnio", /\bldnio\b/i],
  ["borofone", /\bborofone\b/i], ["uag", /\b(uag|urban armor gear)\b/i], ["otterbox", /\botterbox\b/i],
  ["karl lagerfeld", /\bkarl\s*lagerfeld\b/i], ["guess", /\bguess\b/i], ["mophie", /\bmophie\b/i], ["oraimo", /\boraimo\b/i],
  ["nothing", /\b(nothing|cmf)\b/i], ["google", /\b(google|pixel)\b/i], ["tecno", /\btecno\b/i], ["infinix", /\binfinix\b/i],
  ["meta", /\b(meta|oculus)\s*quest\b/i], ["dji", /\bdji\b/i], ["gopro", /\bgopro\b/i], ["marshall", /\bmarshall\b/i],
  ["beats", /\bbeats\b/i], ["bose", /\bbose\b/i], ["lenovo", /\blenovo\b/i], ["honor", /\bhonor\b/i],
  ["hp", /\b(hp|hewlett[\s-]*packard)\b/i], ["dell", /\bdell\b/i], ["asus", /\basus\b/i], ["acer", /\bacer\b/i],
  ["msi", /\bmsi\b/i], ["microsoft", /\b(microsoft|surface)\b/i],
  ["apple", /\bapple\b/i],
  ["samsung", /\bsamsung\b/i]
];
/* Products only Apple or Samsung make. Used for the brand only in categories where the text
   names the product itself (earbuds, watches, chargers, tablets), never for cases or protectors. */
const OWN_PRODUCTS = [["apple", /\b(airpods|earpods|apple\s*watch|ipad|macbook)\b/i], ["samsung", /\b(galaxy\s*(buds|watch|tab|book))\b/i], ["lenovo", /\b(thinkpad|ideapad|thinkbook|legion)\b/i]];
const DEVICE_WORDS = /\b(?:for\s+)?(?:the\s+)?(?:apple\s+|samsung\s+)?(?:iphone|ipad|galaxy|airpods|apple\s*watch|pixel|redmi|tecno|infinix|camon|spark|pova)\b[^,|/]*/ig;
const GENERIC_BRANDS = /^(connectify|generic|unbranded|no\s*brand|oem|other|-)?$/i;

function clean(text) {
  return String(text == null ? "" : text).replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

export function accessoryCategory(text) {
  const s = clean(text).toLowerCase();
  if (!s) return "other";
  const watchy = /\b(watch|smartwatch)\b/.test(s);
  if (watchy && /\b(protector|protection|case|bumper|cover|glass|film)\b/.test(s)) return "watch_protection";
  if (watchy && /\b(band|strap|bracelet|loop)\b/.test(s)) return "band";
  if (/screen\s*protect|tempered\s*glass|privacy\s*(screen|glass|protector)|glass\s*protector|\bglass\s*screen\b|\bscreen\s*glass\b|\bscreen\s*guard|\bhydrogel\b|caseless\s*screen|\bog\s*screen/.test(s)) return "screen";
  if (/lens\s*protect|camera\s*(lens|protector|glass|ring)|lens\s*(glass|cover)/.test(s)) return "lens";
  if (/\b(case|cover|bumper|folio|sleeve|wallet\s*case)\b/.test(s)) return "case";
  if (/power\s*bank|powerbank|\b\d{4,5}\s*mah\b/.test(s) && !/\b(fan|speaker|light|lamp)\b/.test(s)) return "powerbank";
  if (/\b(hdmi|hdtv|aux|3\.5\s*mm|otg|card\s*reader|vga|ethernet|hub)\b/.test(s)) return "other";
  if (/\bcar\b/.test(s) && /\b(charger|adapter|charging)\b/.test(s)) return "car_charger";
  if (/(magsafe|wireless|qi)\s*(charger|charging\s*pad|pad|stand)|\bcharging\s*pad\b/.test(s)) return "wireless_charger";
  if (/\b(adapter|charger|charging\s*head|power\s*adapter|wall\s*plug|plug)\b/.test(s)) return "charger";
  if (/\b(cable|cord)\b|\b(usb-?c|type-?c|usb|lightning)\s*to\s*(usb-?c|type-?c|usb|lightning|c)\b|\bc\s*to\s*(c|lightning)\b/.test(s)) return "cable";
  if (/airpods\s*max|\bheadphones?\b|\bheadset\b|over[\s-]*ear\b/.test(s)) return "headphones";
  if (/\bairpods\b|\bearpods\b|\bear\s*buds?\b|\bearbuds?\b|\bbuds\s*\d|\bgalaxy\s*buds\b|\bearphones?\b|\bin[\s-]*ear\b/.test(s)) return "earbuds";
  if (watchy) return "watch";
  if (/\b(holder|stand|mount|grip|popsocket|ring\s*holder|tripod|selfie\s*stick)\b/.test(s)) return "holder";
  if (/^\s*[\w-]*\s*(lightning|usb-?c|type-?c|micro\s*usb)\s*$/.test(s.replace(/\b(apple|samsung|wiwu|anker|baseus|hoco|joyroom|ugreen|belkin)\b/g, "").trim())) return "cable";
  // Things made FOR a tablet or laptop are not the device itself.
  if (/\b(pencil|stylus|s\s*pen|keyboard|folio|trackpad|mouse|bag|backpack|cooling|dock|docking)\b/.test(s)) return "other";
  if (/\bipad\b|galaxy\s*tab\b|\btablet\b|\bmatepad\b|\bredmi\s*pad\b|\bxiaomi\s*pad\b/.test(s)) return "tablet";
  if (LAPTOP_WORDS.test(s)) return "laptop";
  return "other";
}

const LAPTOP_WORDS = /\bmacbook\b|\blaptops?\b|\bnotebook\s*pc\b|\bthinkpad\b|\bideapad\b|\bthinkbook\b|\bvivobook\b|\bzenbook\b|\bchromebook\b|\belitebook\b|\bprobook\b|\blatitude\s*\d|\binspiron\b|\bsurface\s*laptop\b|\bgalaxy\s*book\b|\blenovo\b.*\b(i[3579]|t\d{3}|ryzen)\b/;

/* Laptop facts read from text. Each is null unless stated. */
function laptopDetails(s) {
  const t = s.toLowerCase();
  let chip = null, m;
  if ((m = /\b(m[1-5])(?:\s*(pro|max|ultra))?\b/.exec(t))) chip = m[1] + (m[2] ? "-" + m[2] : "");
  else if ((m = /\b(?:core\s*)?(i[3579])(?:[\s-]*\d{4,5}[a-z]{0,2})?\b/.exec(t))) chip = m[1];
  else if ((m = /\bcore\s*ultra\s*([579])\b/.exec(t))) chip = "ultra-" + m[1];
  else if ((m = /\bryzen\s*([3579])\b/.exec(t))) chip = "ryzen-" + m[1];
  let ramGb = null, storage = null;
  // "8GB/256GB", "8GB 256GB", "16GB RAM, 512GB SSD": a small number then a big one is memory then storage.
  const pair = /\b(\d{1,2})\s*gb\b(?:\s*(?:of\s*)?(?:ram|memory|unified|ddr\d?|lpddr\d?x?))?[\s,|/+-]*(\d{3,4}|[1-8])\s*(gb|tb)\b/.exec(t);
  if (pair) { ramGb = Number(pair[1]); storage = pair[3] === "tb" ? Number(pair[2]) * 1024 : Number(pair[2]); }
  if (ramGb == null && (m = /\b(\d{1,2})\s*gb\s*(?:of\s*)?(?:ram|memory|unified|ddr\d?|lpddr\d?x?)\b/.exec(t))) ramGb = Number(m[1]);
  if (storage == null) {
    const rest = t.replace(/\b\d{1,2}\s*gb\s*(?:of\s*)?(?:ram|memory|unified|ddr\d?|lpddr\d?x?)\b/g, " ");
    if ((m = /\b([1-8])\s*(tb|terra|tera|terabytes?)\b/.exec(rest))) storage = Number(m[1]) * 1024;
    else if ((m = /\b(128|256|512|1024|2048)\s*gb\b/.exec(rest))) storage = Number(m[1]);
  }
  const size = /\b(1[1-7])(?:\.\d)?\s*(?:["\u201d]|-?\s*inch(?:es)?\b|in\b)/.exec(t) || /\bmacbook\s*(?:air|pro)?\s*(1[1-7])(?:\.\d)?\b/.exec(t);
  const year = /\b(20[12]\d)\b/.exec(t);
  return {chip, ramGb, storage, screenIn: size ? Number(size[1]) : null, year: year ? Number(year[1]) : null};
}

function tabletScreen(s) {
  const m = /\b(8\.3|10\.2|10\.9|11|12\.9|13)(?:\s*(?:["\u201d]|-?\s*inch(?:es)?\b|in\b)|(?=\s|,|$))/i.exec(s);
  return m ? Number(m[1]) : null;
}

function laptopModel(s) {
  let m;
  if ((m = /\bmacbook(?:\s*(air|pro))?\b/.exec(s))) return "macbook" + (m[1] ? "-" + m[1] : "");
  if (/\b(thinkpad|lenovo)\b/.test(s) && (m = /\b([tlxepw])\s?(\d{2,3}[a-z]?)\b/.exec(s.replace(/\bi[3579]\b/g, " ")))) return "thinkpad-" + m[1] + m[2];
  return modelCode(s);
}

export function accessoryBrand(text, hint, category) {
  const given = clean(hint).toLowerCase();
  if (given) {
    if (GENERIC_BRANDS.test(given)) return {brand: null, generic: true};
    const known = BRANDS.find(([name]) => name === given);
    return {brand: known ? known[0] : given.slice(0, 40), generic: false};
  }
  const full = clean(text);
  if (/\bconnectify\b/i.test(full)) return {brand: null, generic: true};
  // What the accessory fits is not its brand: drop "for iPhone 17 Pro Max" and the like first.
  const own = full.replace(DEVICE_WORDS, " ");
  for (const [name, pattern] of BRANDS) {
    if (pattern.test(own)) return {brand: name, generic: false};
  }
  if (!SIMILAR_ONLY.has(category)) {
    for (const [name, pattern] of OWN_PRODUCTS) if (pattern.test(full)) return {brand: name, generic: false};
  }
  return {brand: null, generic: false};
}

/* Exact product line for items that have one. Returns null when the generation is not stated. */
export function accessoryModel(text, category) {
  const s = clean(text).toLowerCase();
  let m;
  if (category === "headphones" && /airpods\s*max/.test(s)) return /\b(usb-?c|type-?c)\b/.test(s) ? "airpods-max-usbc" : "airpods-max";
  if (category === "earbuds") {
    if ((m = /airpods\s*pro\s*(\d)\b/.exec(s)) || (m = /airpods\s*pro\s*\(?\s*(\d)(?:st|nd|rd|th)?\s*gen/.exec(s))) return "airpods-pro-" + m[1];
    if ((m = /airpods\s*(\d)\b/.exec(s)) || (m = /airpods\s*\(?\s*(\d)(?:st|nd|rd|th)\s*gen/.exec(s))) return "airpods-" + m[1] + (/\b(anc|active\s*noise)\b/.test(s) ? "-anc" : "");
    if (/\bearpods\b/.test(s)) return "earpods";
    if ((m = /galaxy\s*buds\s*(\d)\s*(pro)?/.exec(s)) || (/\bsamsung\b/.test(s) && (m = /\bbuds\s*(\d)\s*(pro)?/.exec(s)))) return "galaxy-buds-" + m[1] + (m[2] ? "-pro" : "");
    if (/galaxy\s*buds\s*fe\b/.test(s) || (/\bsamsung\b/.test(s) && /\bbuds\s*fe\b/.test(s))) return "galaxy-buds-fe";
    return modelCode(s);
  }
  if (category === "watch") {
    if ((m = /watch\s*ultra\s*(\d)\b/.exec(s))) return "apple-watch-ultra-" + m[1];
    if ((m = /watch\s*se\s*(\d)\b/.exec(s)) || (m = /watch\s*se\s*\(?\s*(\d)(?:st|nd|rd|th)\s*gen/.exec(s))) return "apple-watch-se-" + m[1];
    if ((m = /apple\s*watch\s*(?:series\s*|s)(\d{1,2})\b/.exec(s)) || (m = /\bwatch\s*(?:series\s*|s)(\d{1,2})\b/.exec(s))) {
      if (!/galaxy/.test(s)) return "apple-watch-s" + m[1];
    }
    if ((m = /galaxy\s*watch\s*(\d)\s*(classic|ultra)?/.exec(s))) return "galaxy-watch-" + m[1] + (m[2] ? "-" + m[2] : "");
    if (/galaxy\s*watch\s*ultra/.test(s)) return "galaxy-watch-ultra";
    return null;
  }
  if (category === "wireless_charger" && /magsafe/.test(s) && /\bapple\b/.test(s)) return "magsafe-charger";
  if (["charger", "car_charger", "wireless_charger", "cable", "powerbank", "headphones", "holder"].includes(category)) return modelCode(s);
  if (category === "laptop") return laptopModel(s);
  if (category === "tablet") {
    if ((m = /galaxy\s*tab\s*([as]\d{1,2}(?:\s*(?:fe|ultra|plus|\+|lite))?)/.exec(s))) return "galaxy-tab-" + m[1].replace(/\s+/g, "").replace("+", "plus");
    const gen = /\b(\d{1,2})(?:st|nd|rd|th)\s*gen/.exec(s) || /\(\s*(a\d{2}|m\d)\s*\)/.exec(s) || /\b(m\d)\b/.exec(s) || /\b(a\d{2})\b/.exec(s);
    // Screen size is its own detail (screenIn), so "iPad Pro 11 M4" and "iPad M4 Pro" are one model.
    if (/ipad\s*pro|ipad\s*m\d\s*pro\b/.test(s)) return gen ? "ipad-pro-" + gen[1] : null;
    if (/ipad\s*air/.test(s)) return gen ? "ipad-air-" + gen[1] : null;
    if (/ipad\s*mini/.test(s)) return gen ? "ipad-mini-" + gen[1] : null;
    if (/\bipad\b/.test(s)) return gen ? "ipad-" + gen[1] : null;
    return null;
  }
  return null;
}

/* A maker's model code stated in the text, such as Nexacore "NC-PB44" or Baseus "BS-C15". */
function modelCode(lower) {
  const m = /\b([a-z]{1,4})-?([a-z]{0,3}\d{2,4}[a-z]?)\b/i.exec(String(lower).replace(/\b\d+(w|mah|mm|m|cm|gb|tb)\b/g, " "));
  if (!m || !/[a-z]/i.test(m[1]) || /^(usb|type|ios|qi|pd|gan)$/i.test(m[1])) return null;
  return (m[1] + "-" + m[2]).toLowerCase();
}

export function connectorFromText(text) {
  const s = clean(text).toLowerCase().replace(/type[\s-]*c|usb[\s-]*c/g, "usbc").replace(/usb[\s-]*a\b/g, "usba");
  const end = "(usbc|c|lightning|usba|usb|micro(?:\\s*usb)?)";
  const norm = value => value === "usbc" || value === "c" ? "c" : (value === "lightning" ? "lightning" : (/micro/.test(value) ? "micro" : "a"));
  const pairs = new Set([...s.matchAll(new RegExp("\\b" + end + "\\s*(?:to|-|/|>)\\s*" + end + "\\b", "g"))].map(m => norm(m[1]) + "-" + norm(m[2])));
  if (pairs.size > 1) return null; // two different connectors stated: unknown, not the first one
  if (pairs.size === 1) return [...pairs][0];
  if (/magsafe/.test(s)) return "magsafe";
  if (/\blightning\b/.test(s)) return "lightning";
  if (/\busbc\b/.test(s)) return "c";
  if (/\bmicro\s*usb\b/.test(s)) return "micro";
  return null;
}

function numberFrom(pattern, text, scale) {
  const m = pattern.exec(text);
  if (!m) return null;
  const value = Number(m[1]) * (scale || 1);
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

function conditionFrom(text) {
  const s = clean(text);
  if (/like[\s-]*new/i.test(s)) return "likenew";
  if (/open[\s-]*box/i.test(s)) return "open";
  if (/refurb|\brenewed\b/i.test(s)) return "refurb";
  if (/\bused\b|\bpre[\s-]*owned\b/i.test(s)) return "used";
  if (/\bnew\b/i.test(s)) return "new";
  return null;
}

/* Everything an accessory listing (or one of our products) states about itself. */
export function accessoryIdentity(text, hints) {
  const extra = hints || {};
  const s = clean([extra.name, text].filter(Boolean).join(" "));
  const category = extra.category && typeof extra.category === "string" ? extra.category : accessoryCategory(s);
  const {brand, generic} = accessoryBrand(s, extra.brand, category);
  const fits = SIMILAR_ONLY.has(category) ? (deviceModel(s).model || accessoryModel(s, "earbuds")) : null;
  let storage = null;
  const laptop = category === "laptop" ? laptopDetails(s) : null;
  if (laptop) storage = laptop.storage;
  if (category === "tablet") {
    const gb = /(\d{2,4})\s*(gb|tb)\b/i.exec(s.replace(/(\d+)\s*gb\s*ram\b/ig, " ").replace(/\b\d+\s*gb\s*\/\s*/ig, " "));
    if (gb) storage = gb[2].toLowerCase() === "tb" ? Number(gb[1]) * 1024 : Number(gb[1]);
  }
  return {
    listing: "accessory",
    category,
    brand,
    generic,
    model: accessoryModel(s, category),
    watts: /charger|cable|powerbank/.test(category) ? numberFrom(/(\d{1,3}(?:\.\d)?)\s*w\b/i, s) : null,
    connector: /cable|charger|earbuds/.test(category) ? connectorFromText(s) : null,
    lengthM: category === "cable" || category === "wireless_charger"
      ? (numberFrom(/(\d(?:\.\d)?)\s*m(?:eter|etre)?s?\b/i, s) || numberFrom(/(\d{2,3})\s*cm\b/i, s, 0.01)) : null,
    sizeMm: /watch|band/.test(category) ? numberFrom(/(\d{2})\s*mm\b/i, s) : null,
    capacityMah: category === "powerbank" ? numberFrom(/(\d{4,5})\s*mah\b/i, s) : null,
    fits,
    storage,
    color: colorFromText(s),
    condition: extra.condition || conditionFrom(s),
    chip: laptop ? laptop.chip : null,
    ramGb: laptop ? laptop.ramGb : null,
    screenIn: laptop ? laptop.screenIn : (category === "tablet" ? tabletScreen(s) : null),
    year: laptop ? laptop.year : null
  };
}

function present(value) {
  return value != null && value !== "";
}

function equalField(field, a, b) {
  if (field === "color") return colorKey(a) === colorKey(b);
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return String(a).toLowerCase() === String(b).toLowerCase();
}

/* The listing side, read from its own name (variant title included) plus stated specs.
   Cached per observation object: the admin matches hundreds of listings against every product. */
const READ_CACHE = new WeakMap();

export function listingAccessory(obs) {
  const stated = obs && obs.specs && obs.specs.category ? obs.specs : null;
  if (stated) return stated;
  if (obs && typeof obs === "object" && READ_CACHE.has(obs)) return READ_CACHE.get(obs);
  const read = readListing(obs);
  if (obs && typeof obs === "object") READ_CACHE.set(obs, read);
  return read;
}

function readListing(obs) {
  const base = accessoryIdentity(obs && obs.name || "");
  const specs = obs && obs.specs || {};
  if (!present(base.condition) && present(specs.condition)) base.condition = specs.condition;
  if (!present(base.color) && present(specs.color)) base.color = specs.color;
  return base;
}

/* Same product at all? Category, brand, fitted phone and exact model must not disagree. */
export function sameAccessory(sku, obs) {
  const a = sku && sku.specs || {};
  const b = listingAccessory(obs);
  if (!a.category || a.category !== b.category) return false;
  if (b.listing === "phone") return false;
  if (!SIMILAR_ONLY.has(a.category) && present(a.brand) && present(b.brand) && !equalField("brand", a.brand, b.brand)) return false;
  if (present(a.fits) && present(b.fits) && !equalField("fits", a.fits, b.fits)) return false;
  if (present(a.model) && present(b.model) && !equalField("model", a.model, b.model)) return false;
  return true;
}

/* The details an exact match needs for a category ([] for similar-only categories). */
export function accessoryRequired(category) {
  return SIMILAR_ONLY.has(category) ? [] : (MUST_STATE[category] || []).slice();
}

export function similarOnly(sku, obs) {
  const a = sku && sku.specs || {};
  const b = listingAccessory(obs);
  return SIMILAR_ONLY.has(a.category) || a.generic === true || b.generic === true || !present(a.brand) || !MUST_STATE[a.category];
}

/* {level: "high" | "review" | "reject", reasons[]} in the shape matchPair() uses. */
export function accessoryMatch(sku, obs) {
  const a = sku && sku.specs || {};
  if (!sameAccessory(sku, obs)) return {level: "reject", reasons: [a.category ? "different_item" : "category"]};
  const b = listingAccessory(obs);
  const reasons = [];
  for (const field of ["watts", "connector", "lengthM", "sizeMm", "capacityMah", "storage", "color", "condition", ...LAPTOP_DETAILS]) {
    if (present(a[field]) && present(b[field]) && !equalField(field, a[field], b[field])) return {level: "reject", reasons: ["conflict_" + field]};
  }
  if (similarOnly(sku, obs)) return {level: "review", reasons: ["similar_item"]};
  const must = MUST_STATE[a.category] || [];
  for (const field of must) {
    if (!present(a[field]) || !present(b[field])) reasons.push("missing_" + field);
  }
  for (const field of ["watts", "connector", "lengthM", "sizeMm", "capacityMah", "color", "condition", ...LAPTOP_DETAILS]) {
    if (must.includes(field)) continue;
    if (present(a[field]) !== present(b[field])) reasons.push("missing_" + field);
  }
  return reasons.length ? {level: "review", reasons} : {level: "high", reasons: []};
}

/* What to type into a competitor's search box for one of our accessories. Branded items are
   searched by name; generic ones by what they are and the phone they fit. */
export function accessorySearchText(item) {
  const specs = item && item.specs || {};
  const title = clean(item && item.title || "");
  const detail = clean(item && item.detail || "");
  const fitName = specs.fits ? fitsLabel(specs.fits, detail) : "";
  const noun = {case: "case", screen: "screen protector", lens: "camera lens protector", band: "watch band", watch_protection: "watch case", holder: "phone holder"}[specs.category];
  // Similar-only items: search what it is and what it fits, whatever the brand, so the closest
  // comparable listings come back ("Galaxy S26 Ultra case"), not one maker's product name.
  if (noun && fitName) return (fitName + " " + noun).slice(0, 80);
  const brandWord = specs.brand && !new RegExp("\\b" + specs.brand + "\\b", "i").test(title) ? specs.brand.replace(/\b\w/g, c => c.toUpperCase()) + " " : "";
  return (brandWord + title).slice(0, 80);
}

function fitsLabel(fits, detail) {
  const m = /(iphone\s*[\w ]+?|galaxy\s*[\w ]+?|airpods\s*[\w ]*?|ipad\s*[\w ]+?)(?:,|$)/i.exec(detail);
  return m ? m[1].trim() : String(fits);
}
