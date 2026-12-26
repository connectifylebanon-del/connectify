/* Non-phone comparison. Owner decision (Nov 2026): besides phones, only TABLETS and LAPTOPS are
   scanned, compared and suggested. The matcher still reads other accessories (tested below so
   it never mislabels one as a device), but the admin catalog and the server drop them. */
import test from "node:test";
import assert from "node:assert/strict";
import {
  DEVICE_CATEGORIES, isCheckedDevice,
  accessoryCategory, accessoryIdentity, accessoryMatch, accessoryRequired, accessorySearchText,
  connectorFromText, listingAccessory, sameAccessory, similarOnly
} from "../supabase/functions/_shared/market-accessories.mjs";
import {matchPair} from "../supabase/functions/_shared/market-engine.mjs";
import {cleanCatalog, cleanQueries} from "../supabase/functions/_shared/market-quotes.mjs";
import {cleanScanQueries, scanListFromItems} from "../supabase/functions/_shared/market-scan.mjs";

const ours = (sku, text, brand, extra) => ({sku, kind: "acc", title: text, detail: "", price: 20, cost: 10, specs: {...accessoryIdentity(text, {brand}), ...(extra || {})}});
const listing = name => ({store: "Gadgetlb", name, price: 10, currency: "USD", url: "https://gadgetlb.com/products/x", available: true, specs: {}});

test("categories: what each accessory is", () => {
  const cases = {
    "AirPods Pro 3": "earbuds",
    "Tecno Buds 4": "earbuds",
    "Apple Watch Series 11 46mm": "watch",
    "Apple 20W USB-C Power Adapter": "charger",
    "Nexacore MagSafe Power Bank 10000mAh": "powerbank",
    "USB-C to Lightning cable 1m": "cable",
    "Transparent case iPhone 17 Pro Max": "case",
    "Tempered glass screen protector iPhone 16": "screen",
    "iPad Glass Screen": "screen",
    "Screen glass for Galaxy Tab A11": "screen",
    "HDTV adapter Lightning": "other",
    "Car phone holder": "holder"
  };
  for (const [text, category] of Object.entries(cases)) assert.equal(accessoryCategory(text), category, text);
});

test("connectors: one clear connector pair, or nothing", () => {
  assert.equal(connectorFromText("USB-C to Lightning cable"), "c-lightning");
  assert.equal(connectorFromText("Cable"), null);
  assert.equal(connectorFromText("USB-C to Lightning and USB-A to USB-C cable"), null);
});

test("a fitted phone never becomes the accessory brand", () => {
  const spec = accessoryIdentity("KVZV case for Galaxy S26 Ultra");
  assert.equal(spec.category, "case");
  assert.notEqual(spec.brand, "samsung");
  assert.ok(spec.fits);
  const buds = accessoryIdentity("Tecno Buds 4");
  assert.notEqual(buds.model, "galaxy-buds-4");
});

test("branded earbuds: same model is an exact match, a different generation is rejected", () => {
  const pro3 = ours("ph:1:0", "AirPods Pro 3 White New", "Apple");
  assert.equal(accessoryMatch(pro3, listing("Apple AirPods Pro 3 White New")).level, "high");
  assert.equal(accessoryMatch(pro3, listing("Apple AirPods Pro 2 White New")).level, "reject");
  assert.equal(matchPair(pro3, listing("Apple AirPods Pro 3 White New")).level, "high", "the engine routes accessories here");
});

test("chargers: different watts is rejected; a detail only one side states goes to review", () => {
  const adapter = ours("ph:2:0", "Apple Adapter 20W White", "Apple");
  assert.equal(accessoryMatch(adapter, listing("Apple 25W USB-C Power Adapter")).level, "reject");
  const loose = accessoryMatch(adapter, listing("Apple 20W USB-C Power Adapter White New"));
  assert.equal(loose.level, "review");
  assert.ok(loose.reasons.some(reason => /connector|condition/.test(reason)), loose.reasons.join());
  assert.equal(accessoryMatch(adapter, listing("Samsung 20W adapter")).level, "reject", "different brand");
});

test("covers and glass are never exact, even from the same maker", () => {
  const cover = ours("ph:3:0", "Transparent case iPhone 17 Pro Max", "Connectify");
  assert.deepEqual(accessoryRequired("case"), []);
  const spigen = accessoryMatch(cover, listing("Spigen Ultra Hybrid Case for iPhone 17 Pro Max"));
  assert.equal(spigen.level, "review");
  assert.deepEqual(spigen.reasons, ["similar_item"]);
  assert.equal(similarOnly(cover, listing("Spigen Ultra Hybrid Case for iPhone 17 Pro Max")), true);
  assert.equal(accessoryMatch(cover, listing("Clear Case iPhone 16")).level, "reject", "fits a different phone");
  assert.equal(sameAccessory(cover, listing("iPhone 17 Pro Max 256GB Silver")), false, "a phone is not a case");
});

test("power banks: capacity has to agree", () => {
  const bank = ours("ph:4:0", "Anker power bank 10000mAh", "Anker");
  assert.equal(accessoryMatch(bank, listing("Anker Power Bank 20000mAh")).level, "reject");
  assert.notEqual(accessoryMatch(bank, listing("Anker Power Bank 10000mAh")).level, "reject");
});

test("listing reads are cached per observation and are the same either way", () => {
  const obs = listing("Apple 20W USB-C Power Adapter");
  assert.equal(listingAccessory(obs), listingAccessory(obs));
  assert.deepEqual(listingAccessory(obs), listingAccessory(listing("Apple 20W USB-C Power Adapter")));
});

test("search text: generic covers search what they fit, branded items search by name", () => {
  const cover = {title: "Transparent Case", detail: "iPhone 17 Pro Max", specs: accessoryIdentity("Transparent Case iPhone 17 Pro Max", {brand: "Connectify"})};
  assert.equal(accessorySearchText(cover), "iPhone 17 Pro Max case");
  const buds = {title: "AirPods Pro 3", detail: "White", specs: accessoryIdentity("AirPods Pro 3 White", {brand: "Apple"})};
  assert.match(accessorySearchText(buds), /AirPods Pro 3/);
  assert.ok(accessorySearchText(buds).length <= 80);
});

test("only tablets and laptops are checked besides phones", () => {
  assert.deepEqual([...DEVICE_CATEGORIES], ["tablet", "laptop"]);
  for (const text of ["iPad Air M4", "Galaxy Tab A11", "Macbook Pro 13-inch, 2020", "Lenovo i7 T509 1 Terra", "HP Laptop 15 i5 8GB 256GB"]) assert.equal(isCheckedDevice(accessoryCategory(text)), true, text);
  for (const text of ["AirPods Pro 3", "Apple Watch SE 2", "Apple 96W USB-C Power Adapter for MacBook", "MacBook Pro 16 sleeve case", "iPad Pencil Pen", "Clear case iPhone 17", "Anker power bank 10000mAh"]) assert.equal(isCheckedDevice(accessoryCategory(text)), false, text);
});

test("the server drops every other accessory from a check request and from the scan list", () => {
  const queries = cleanQueries([{text: "Apple iPad Air M4", kind: "accessory"}, {text: "iPhone 17 Pro Max case", kind: "accessory"}, {text: "AirPods Pro 3", kind: "accessory"}]);
  assert.deepEqual(queries.map(query => query.text), ["Apple iPad Air M4"]);
  const catalog = cleanCatalog([
    {sku: "ph:1:0", kind: "acc", title: "iPad Air M4", specs: accessoryIdentity("iPad Air M4 Space Gray", {brand: "Apple"})},
    {sku: "ph:2:0", kind: "acc", title: "Transparent Case", specs: accessoryIdentity("Transparent Case iPhone 17 Pro Max")},
    {sku: "ph:3:0", kind: "acc", title: "Earbuds", specs: {category: "earbuds", brand: "apple"}},
    {sku: "ph:4:0", kind: "acc", title: "Mystery", specs: {category: "spaceship"}},
    {sku: "ph:5:0", kind: "acc", title: "MacBook Pro", specs: accessoryIdentity("Macbook Pro 13-inch, 2020", {brand: "Apple"})}
  ]);
  assert.deepEqual(catalog.map(row => row.sku), ["ph:1:0", "ph:5:0"]);
  assert.equal(catalog[1].specs.year, 2020);
  assert.equal(catalog[1].specs.screenIn, 13);
  const scan = cleanScanQueries([{text: "iPhone 17 Pro Max", kind: "phone"}, {text: "Apple iPad Air M4", kind: "accessory"}, {text: "iPhone 17 Pro Max case", kind: "accessory"}, {text: "Apple Watch SE 2", kind: "accessory"}]);
  assert.deepEqual(scan.map(query => query.text), ["iPhone 17 Pro Max", "Apple iPad Air M4"]);
  const fromItems = scanListFromItems([
    {kind: "acc", title: "AirPods Pro 3", search: "Apple AirPods Pro 3", available: true, specs: {category: "earbuds", brand: "apple"}},
    {kind: "acc", title: "Lenovo i7 T509", search: "Lenovo i7 T509", available: true, specs: {category: "laptop", brand: "lenovo"}}
  ]);
  assert.deepEqual(fromItems.map(query => query.text), ["Lenovo i7 T509"]);
});

test("laptops: chip, memory, storage, screen and year are read from the name", () => {
  const read = text => { const x = accessoryIdentity(text); return [x.category, x.brand, x.model, x.chip, x.ramGb, x.storage, x.screenIn, x.year]; };
  assert.deepEqual(read("Apple MacBook Pro 14\" M4 Pro 24GB 512GB Space Black"), ["laptop", "apple", "macbook-pro", "m4-pro", 24, 512, 14, null]);
  assert.deepEqual(read("MacBook Air 13.6 inch M3 8GB/256GB Midnight New"), ["laptop", "apple", "macbook-air", "m3", 8, 256, 13, null]);
  assert.deepEqual(read("MacBook Air 13 M3 8GB 256GB"), ["laptop", "apple", "macbook-air", "m3", 8, 256, 13, null]);
  assert.deepEqual(read("Lenovo ThinkPad T590 Core i7-8565U 16GB RAM 512GB SSD Used"), ["laptop", "lenovo", "thinkpad-t590", "i7", 16, 512, null, null]);
  assert.deepEqual(read("Macbook Pro 13-inch, 2020"), ["laptop", "apple", "macbook-pro", null, null, null, 13, 2020]);
  assert.deepEqual(read("Lenovo i7 T509 1 Terra"), ["laptop", "lenovo", "thinkpad-t509", "i7", null, 1024, null, null]);
});

test("laptops: exact only when everything agrees; any different chip, memory or size is rejected", () => {
  const air = ours("ph:6:0", "MacBook Air 13 M3 8GB 256GB Midnight New", "Apple");
  assert.equal(accessoryMatch(air, listing("Apple MacBook Air 13.6 inch M3 8GB/256GB Midnight New")).level, "high");
  assert.deepEqual(accessoryMatch(air, listing("MacBook Air 13 M2 8GB 256GB Midnight New")).reasons, ["conflict_chip"]);
  assert.deepEqual(accessoryMatch(air, listing("MacBook Air 13 M3 16GB 256GB Midnight New")).reasons, ["conflict_ramGb"]);
  assert.deepEqual(accessoryMatch(air, listing("MacBook Air 15 M3 8GB 256GB Midnight New")).reasons, ["conflict_screenIn"]);
  assert.equal(accessoryMatch(air, listing("MacBook Pro 13 M3 8GB 256GB Midnight New")).level, "reject");
  assert.equal(accessoryMatch(air, listing("MacBook Air M3 256GB")).level, "review", "missing details go to review");
  // Our thin record (no chip, memory or storage) can never be exact.
  const old = ours("ph:7:1", "Macbook Pro 13-inch, 2020", "Apple");
  assert.equal(accessoryMatch(old, listing("Apple MacBook Pro 13 M1 2020 8GB 256GB Space Gray Used")).level, "review");
  assert.deepEqual(accessoryMatch(old, listing("Apple MacBook Pro 13 M2 2022 8GB 256GB")).reasons, ["conflict_year"]);
});

test("tablets: screen size is its own detail, so an unsized record goes to review instead of a false mismatch", () => {
  const pro = ours("ph:8:0", "iPad M4 Pro", "Apple");
  assert.equal(pro.specs.model, "ipad-pro-m4");
  assert.equal(accessoryMatch(pro, listing("Apple iPad Pro 11 M4 256GB Space Black New")).level, "review");
  assert.equal(accessoryMatch(pro, listing("iPad Pro 13 M2 256GB")).level, "reject");
  const tab = ours("ph:9:0", "Galaxy Tab A11 Gray, 8GB/128GB, New", "Samsung");
  assert.equal(accessoryMatch(tab, listing("Samsung Galaxy Tab A11 4GB/64GB Gray New")).level, "reject");
});

test("a tablet listing that the phone reader also knows still reaches our tablet (regression)", async () => {
  const {reviewCandidates} = await import("../supabase/functions/_shared/market-candidates.mjs");
  const ipad = {...ours("ph:cx167:0", "iPad Air M4 Space Gray, 128GB, 11-inch, New", "Apple"), price: 649, cost: 500};
  const iphone = {sku: "ph:cx1:0", kind: "ph", title: "iPhone 17 Pro Max", detail: "256GB Silver", price: 1450, cost: 1300, specs: {brand: "apple", model: "17promax", storage: 256, color: "silver"}};
  const obs = [
    {...listing("Apple iPad Air 11 M4 128GB Space Gray New"), price: 629, checkedAt: new Date().toISOString(), status: "ok"},
    {...listing("Apple iPhone 17 Pro Max 256GB Silver"), price: 1449, url: "https://gadgetlb.com/products/y", checkedAt: new Date().toISOString(), status: "ok"}
  ];
  const rows = reviewCandidates([ipad, iphone], obs, {}, {}).rows;
  const tablet = rows.find(row => row.sku === "ph:cx167:0");
  assert.equal(tablet.outcome, "exact");
  assert.deepEqual(tablet.exact.map(c => c.name), ["Apple iPad Air 11 M4 128GB Space Gray New"]);
  const phone = rows.find(row => row.sku === "ph:cx1:0");
  assert.equal([...phone.exact, ...phone.possible, ...phone.rejected].some(c => /iPad/.test(c.name)), false, "the iPad never lands on a phone");
});
