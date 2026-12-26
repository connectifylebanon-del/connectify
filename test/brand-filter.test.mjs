// Every accessory is shown under the right brand, with only that brand's options and photos.
// Fails if a Galaxy or Infinix shelf, card or page ever offers an iPhone option or shows an iPhone photo (or the other way round).
import {CHROME, loadPlaywright, staffTool} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const {chromium} = loadPlaywright();

function startServer() {
  const server = http.createServer((req, res) => {
    if (staffTool(req, res)) return;
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const file = path.resolve(root, "." + pathname);
    if (!/\.[a-z0-9]+$/i.test(pathname) || pathname === "/index.html") {   // every page address is the one page
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(html);
      return;
    }
    if (!file.startsWith(root + path.sep)) { res.writeHead(404); res.end("no"); return; }
    fs.readFile(file, (error, data) => { if (error) { res.writeHead(404); res.end("no"); return; } res.end(data); });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

test("each brand's shelf, cards and pages show only that brand's options and photos", async () => {
  const server = await startServer();
  const browser = await chromium.launch({headless: true, executablePath: CHROME, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]});
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage();
    await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    await page.goto(origin + "/accessories");
    await page.waitForFunction(() => typeof PHI !== "undefined" && PHI.length > 100);

    // iPhone options written in shorthand count as iPhone
    assert.equal(await page.evaluate(() => optFam("15pro / black")), "apple");
    assert.equal(await page.evaluate(() => optFam("Samsung S24ultra / black")), "samsung");
    assert.equal(await page.evaluate(() => optFam("Redmi Note 14 Pro")), "other");
    assert.equal(await page.evaluate(() => optFam("Ipad 11 2025 A16")), "apple");
    assert.equal(await page.evaluate(() => optFam("38/40/41mm | s10/s11 42mm / White")), "");   // Apple Watch sizes, not Galaxy S10

    const shelves = await page.evaluate(() => {
      const out = {};
      for (const eco of ["apple", "samsung", "others"]) {
        const f = famOfEco(eco), wrong = [], pics = [];
        for (const x0 of storeItems().filter(x => ecoHas(x, eco))) {
          const x = famView(x0, eco), p = x.p;
          // the options this shelf offers for the product
          const titles = (x._js || p.vars.map((v, i) => i)).map(i => p.vars[i].t || "");
          for (const t of titles) { const o = optFam(t); if (o && o !== f) wrong.push(p.name + " → " + t); }
          // the photos this shelf can show for it
          const shown = x._fam ? famPics(p, x._fam) : p.imgs.concat(p.vars.map(v => v.img)).filter(Boolean);
          if (f !== "apple" && shown.some(i => CX_IPHONE_PICS.has(i) || (isMix(p) && (CX_PICFAM[i] || {f: "apple"}).f === "apple"))) pics.push(p.name);
        }
        out[eco] = {wrong, pics};
      }
      return out;
    });
    for (const eco of ["apple", "samsung", "others"]) {
      assert.deepEqual(shelves[eco].wrong, [], `${eco} shelf offers another brand's options`);
      assert.deepEqual(shelves[eco].pics, [], `${eco} shelf shows an iPhone photo`);
    }

    // "Goes great with your Galaxy ..." on phone pages, and a search that names Galaxy, never show an iPhone photo
    const leaks = await page.evaluate(() => PHI.filter(isMix).filter(p => { const i = picFor(p, "samsung"); return i != null && (CX_PICFAM[i] || {f: "apple"}).f === "apple"; }).map(p => "search → " + p.name));
    for (const slug of ["/buy-galaxy-s25-ultra", "/buy-galaxy-s26-ultra", "/buy-galaxy-a57"]) {
      await page.evaluate(u => cxNav(u), slug);
      await page.waitForTimeout(600);
      leaks.push(...await page.evaluate(slug => [...document.querySelectorAll(".bs-acccard[data-ph]")].filter(c => {
        const p = PHmap.get(c.dataset.ph), img = c.querySelector("img");
        return p && isMix(p) && img && p.imgs.some(i => (CX_PICFAM[i] || {f: "apple"}).f === "apple" && img.getAttribute("src") === phImg(i, 400));
      }).map(c => slug + " → " + PHmap.get(c.dataset.ph).name), slug));
    }
    assert.deepEqual(leaks, [], "an iPhone photo shown for a Galaxy phone or search");

    // every brand version of every product made for several brands, as a customer opens it
    const mixed = await page.evaluate(() => PHI.filter(p => isAccessory(p) && isMix(p) && !phHidden(p))
      .map(p => ({id: p.id, url: "/p-" + accSlug(p.h || p.name) + (p.h ? "" : "-" + String(p.id).toLowerCase()), fams: [...mixFams(p)]})));
    // the 16 December catalogue has three of them (it had more before): each must be found, or this test checks nothing
    for (const name of [/^UAG Civilian/, /^Matte Shockproof Case with MagSafe/, /^Santa Barbara Bear/]) assert.ok(await page.evaluate(([src, ids]) => ids.some(id => new RegExp(src).test(PHmap.get(id).name)), [name.source, mixed.map(m => m.id)]), "found: " + name);
    for (const m of mixed) for (const f of m.fams) {
      await page.evaluate(u => cxNav(u), m.url + "?for=" + f);
      await page.waitForSelector(".pp-main");
      const r = await page.evaluate(([f, id]) => ({
        chips: [...document.querySelectorAll(".pp-chips button")].map(b => b.dataset.v).filter(v => { const o = optFam(v); return o && o !== f; }),
        // the photo shown, if any, is one of this brand's own
        photo: (() => { const img = document.querySelector(".pp-main img"), p = PHmap.get(id); if (!img) return false;
          return p.imgs.some(i => (CX_PICFAM[i] || {f: "apple"}).f !== f && img.getAttribute("src") === phImg(i, 1200)); })(),
        crumb: (document.querySelector(".pp-crumbs a") || {}).textContent || ""
      }), [f, m.id]);
      assert.deepEqual(r.chips, [], `${m.url} for ${f} offers another brand's options`);
      assert.equal(r.photo, false, `${m.url} for ${f} shows another brand's photo`);
      assert.match(r.crumb, f === "apple" ? /^Apple/ : f === "samsung" ? /^Samsung/ : /^Accessories/, `${m.url} for ${f} is on the wrong shelf`);
    }
  } finally {
    await browser.close();
    server.close();
  }
});
