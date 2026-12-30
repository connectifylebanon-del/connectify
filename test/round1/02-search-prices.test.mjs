/* 2: search lists brand new and used apart, and each result opens that exact phone at that price */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "./store.mjs";
const num = s => +(String(s).match(/\$([\d,]+)/) || [0, "0"])[1].replace(/,/g, "");
test("2: every phone result opens its own offer at its own price", withStore({}, async ({page, go, nav, search}) => {
  await go("/");
  let used = 0, fresh = 0, ask = 0;
  for (const q of ["iphone 13", "iphone 13 pro max", "iphone 14", "iphone 12", "iphone 15 pro max", "iphone 17 pro max", "iphone 18 pro", "iphone air", "iphone 16", "s25 ultra", "s26 ultra", "z fold7", "iphone 14 pro", "a36", "iphone 13 pro", "iphone 13 mini", "iphone 12 pro", "iphone 12 pro max", "iphone 11", "iphone 14 pro max", "iphone 15 pro", "iphone 16 pro max", "iphone 17", "iphone 17 pro", "iphone 18 pro max", "s25"]   /* one search per phone: "iphone 13" is the iPhone 13 only */) {
    const rows = (await search(q)).filter(r => /^(iPhone \w|Galaxy)/.test(r.name) && /Brand new|Used|Open box|Ask us about condition/.test(r.note));
    assert.ok(rows.length, q + " finds phones");
    for (const r of rows) {
      if (r !== rows[0]) await search(q);
      if (/Ask us about condition/.test(r.note)) assert.equal(r.price, "", `${q}: ${r.name} is not in stock, so search shows no price`); else assert.ok(num(r.price) > 0, `${q}: ${r.name} has a price`);
      await page.click(`#hsRes [data-i="${r.i}"]`); await page.waitForTimeout(130);
      const at = `${r.name} / ${r.note} / ${r.price}`;
      if (/Used|Open box/.test(r.note)) { used++;
        assert.match(page.url(), /\/used-/, at); const cards = page.locator(".us-card"); assert.equal(await cards.count(), 1, at + " opens one exact phone");
        const t = await cards.innerText(); assert.ok(t.includes(r.name), at); assert.equal(num(await cards.locator(".us-price").innerText()), num(r.price), at);
        for (const part of r.note.split(" · ").slice(1)) assert.ok(t.includes(part), at + " shows " + part);
      } else {
        const b = await page.evaluate(() => { const s = document.getElementById("bpSum"); return {name: document.querySelector(".cxpage h1").textContent, price: s.innerText, cond: document.querySelector(".bp-sub").textContent, all: document.querySelector(".cxpage:not([hidden])").innerText}; });
        assert.ok(b.name.endsWith(r.name), at + " opened " + b.name); if (num(r.price)) assert.equal(num(b.price), num(r.price), at);
        if (/Brand new/.test(r.note)) { fresh++; assert.match(b.cond, /^New and sealed/, at); } else { ask++; assert.match(b.cond, /^Ask us about condition/, at); }
        for (const part of r.note.split(" · ").slice(1)) assert.ok(b.all.includes(part), at + " shows " + part);
      }
    }
  }
  assert.ok(used >= 12 && fresh >= 3 && ask >= 5, `used ${used}, new ${fresh}, ask ${ask}`);
}));
test("2: the broken S25 Ultra never sets a price, and no counts or stock words show", withStore({}, async ({page, go, search}) => {
  await go("/");
  const rows = await search("s25 ultra"); assert.ok(rows.length); assert.ok(!rows.some(r => /796/.test(r.price)), JSON.stringify(rows.slice(0, 3)));
  for (const q of ["iphone", "samsung", "iphone 15 pro max"]) for (const r of await search(q)) assert.doesNotMatch(r.note, /in stock|out of stock|\d+ (available|left)/i);
}));
test("2: View all leaves the single phone, and a colour in the search is kept", withStore({}, async ({page, go, nav, search, text}) => {
  await go("/"); const r = (await search("iphone 13 pink")).find(x => /Used/.test(x.note)); assert.ok(r); await page.click(`#hsRes [data-i="${r.i}"]`); await page.waitForTimeout(130);
  assert.match(await text(".us-card"), /Pink \| 128GB[\s\S]*\$321/);
  await page.click('[data-act="sreset"]'); await page.waitForTimeout(80); assert.ok(await page.locator(".us-card").count() > 10); assert.doesNotMatch(page.url(), /unit=/);
  await nav("/"); await nav("/used-iphone"); assert.ok(await page.locator(".us-card").count() > 10, "the normal page is not stuck on one phone");
}));
