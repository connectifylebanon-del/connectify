/* 23: searching a phone we don't list says so, with a WhatsApp link, above the cases that fit it */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("23: a phone we don't list", withStore({}, async ({page, go, search}) => {
  await go("/"); const note = async q => { await search(q); return page.evaluate(() => { const n = document.querySelector("#hsRes .hsnone"); return n ? {t: n.innerText.replace(/\s+/g, " ").trim(), a: n.querySelector("a").href} : null; }); };
  for (const [q, name] of [["S24 Ultra", "Galaxy S24 Ultra"], ["galaxy s24 ultra", "Galaxy S24 Ultra"], ["samsung s23", "Galaxy S23"], ["iphone xs max", "iPhone XS Max"], ["iphone 8 plus", "iPhone 8 Plus"], ["pixel 9 pro", "Pixel 9 Pro"], ["note 20 ultra", "Galaxy Note 20 Ultra"], ["s24 ultra 256gb used", "Galaxy S24 Ultra"], ["ايفون ٨", "iPhone 8"], ["redmi note 15", "Redmi Note 15"]]) {
    const n = await note(q); assert.ok(n, q); assert.ok(n.t.startsWith(`We don't list the ${name} on the site.`), q + ": " + n.t); assert.ok(new URL(n.a).searchParams.get("text").includes(name), q); assert.doesNotMatch(n.t, /stock/i); }
  assert.ok((await search("s24 ultra")).length > 0, "the cases still show under it");
  for (const q of ["iphone 13", "s26 ultra", "s25", "s24 ultra case", "iphone 8 cable", "galaxy a07", "poco c85", "redmi note 15 pro+", "hoco", "a17", "iphone", "20w", "airpods 4", "galaxy tab a11", "galaxy watch 7", "galaxy buds 3", "ps5"]) assert.doesNotMatch((await note(q) || {t: ""}).t, /We don.t list/, q);
}));
