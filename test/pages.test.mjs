/* The site's own pages: the landing ends at "One box, made personal", the store, trade-in and how-to-order
   live at their own addresses, phones open an Apple- or Samsung-style buy page, and used phones have their own pages.
   Front end only: every database write is blocked and must not happen. */
import {CHROME, ROOT, loadPlaywright, staffTool} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const {chromium} = loadPlaywright();
const TYPES = {html: "text/html", js: "text/javascript", mjs: "text/javascript", webp: "image/webp", png: "image/png", svg: "image/svg+xml", glb: "model/gltf-binary"};
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
const PAGE = /^\/(shop|shop-iphone|shop-ipad|shop-mac|shop-galaxy-tab|bag|checkout|trade-in|how-to-order|used|used-iphone|used-samsung|gift-box|apple-accessories|samsung-accessories|accessories|apple-accessories-all|samsung-accessories-all|accessories-all|buy-[a-z0-9-]+|p-[a-z0-9-]+)$/;

function startServer() {
  const server = http.createServer((req, res) => {
    if (staffTool(req, res)) return;
    let name = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    if (name === "/" || PAGE.test(name)) name = "/index.html";   // the same pages vercel.json sends to index.html
    const file = path.join(ROOT, name);
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (error, data) => {
      if (error) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, {"content-type": TYPES[file.split(".").pop()] || "application/octet-stream"});
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

test("vercel sends every page address to the one page", () => {
  const sources = (vercel.rewrites || []).map(r => r.source).join(" ");
  for (const page of ["shop", "shop-iphone", "trade-in", "how-to-order", "used-iphone", "used-samsung"]) assert.match(sources, new RegExp(page));
  assert.match(sources, /buy-\[a-z0-9-\]\+/);
});

test("pages: landing, store pages, buy pages and used phones", async () => {
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]});
  const writes = [], errors = [];
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    const context = await browser.newContext({viewport: {width: 1280, height: 860}});
    await context.addInitScript(() => sessionStorage.setItem("cx-splash", "1"));
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.route(/fonts\.g|cdn\.shopify|google|storeimages/, route => route.abort());
    await page.route("**/*supabase.co/**", route => { const m = route.request().method(); if (m !== "GET" && m !== "HEAD") writes.push(m + " " + route.request().url()); return route.abort(); });
    const ready = () => page.waitForFunction(() => typeof cxNav === "function" && DB && DB.units, null, {timeout: 60000});

    // the landing ends at "One box, made personal": the store sections are not on it, the footer still is
    await page.goto(base + "/", {waitUntil: "domcontentloaded", timeout: 60000});
    await ready();
    await page.evaluate(() => { const s = document.querySelector("#splash"); if (s) s.remove(); });
    assert.equal(await page.locator(".gx-offer").isVisible(), true);
    assert.equal(await page.locator("#landing").isVisible(), true);
    for (const id of ["#shop", "#trade", "#how", "#launch"]) assert.equal(await page.locator(id).isVisible(), false, id + " left the landing");
    assert.equal(await page.locator("footer").isVisible(), true);

    // header links move to the store's own pages without a reload
    await page.locator('.nav .links a[href="/trade-in"]').click();
    await page.waitForFunction(() => location.pathname === "/trade-in");
    assert.equal(await page.locator("#trade").isVisible(), true);
    assert.equal(await page.locator("#landing").isVisible(), false);
    assert.match(await page.title(), /Trade in your phone/);
    await page.goBack();
    await page.waitForFunction(() => location.pathname === "/" && !document.getElementById("landing").hidden);

    // the old all-in-one shop page is retired: its address opens the home page, and nothing visible links to it
    await page.goto(base + "/shop?cat=cases", {waitUntil: "domcontentloaded"});
    await ready();
    assert.equal(new URL(page.url()).pathname, "/");
    assert.equal(await page.locator('.cxroute[data-route="shop"]').isVisible(), false);
    const shopLinks = () => page.evaluate(() => [...document.querySelectorAll('a[href^="/shop"]')].filter(a => !/^\/shop-(iphone|ipad|mac|galaxy-tab)$/.test(a.getAttribute("href")) && a.offsetParent).map(a => a.getAttribute("href")));
    assert.deepEqual(await shopLinks(), []);
    assert.deepEqual((await page.locator("#catbar .cb").allInnerTexts()).map(s => s.trim()), ["Apple", "Samsung", "Used", "Accessories"]);
    // the accessory categories are listed (Apple / Samsung / Others) but are not links until their pages exist
    const accMenu = await page.evaluate(() => {
      [...document.querySelectorAll("#catbar [data-gi]")].find(b => b.textContent.trim() === "Accessories").click();
      const picks = [...document.querySelectorAll("#megaMenu [data-pick]")].map(b => b.textContent.trim());
      const shown = document.querySelectorAll("#megaMenu .mgrid .mm").length, links = document.querySelectorAll("#megaMenu [data-cat]").length;
      document.body.click();
      return {picks, shown, links};
    });
    assert.deepEqual(accMenu.picks, ["Apple", "Samsung", "Others"]);
    assert.ok(accMenu.shown > 10 && accMenu.links === 0, JSON.stringify(accMenu));

    // Shop iPhone: every recent iPhone family as a card, each leading to its buy page; the landing's Shop goes here
    await page.goto(base + "/", {waitUntil: "domcontentloaded"});
    await ready();
    assert.equal(await page.locator('#lp-iphone .lp-feature a.lp-btn').getAttribute("href"), "/shop-iphone");
    await page.goto(base + "/shop-iphone", {waitUntil: "domcontentloaded"});
    await ready();
    assert.match(await page.locator(".sa-head h1").innerText(), /Shop\s+iPhone/);
    assert.deepEqual((await page.locator("#saRailAll .sa-card h3").allInnerTexts()).map(s => s.replace(/\s+/g, " ")),
      ["iPhone Duo", "iPhone 18 Pro & iPhone 18 Pro Max", "iPhone 17", "iPhone Air", "iPhone 16"], "only the iPhones sold new");
    assert.equal(await page.locator("#saSave, .sa-gift").count(), 0, "no Ways to save section and no box image");
    assert.equal(await page.locator(".announce:visible").count(), 0, "no ribbon under the header");
    assert.equal(await page.locator(".sa-older, #saUsed").count(), 0, "no older-model links and no used iPhone section");
    await page.evaluate(() => [...document.querySelectorAll("#saRailAll .sa-card a")].find(a => a.getAttribute("href") === "/buy-iphone-18-pro").click());
    await page.waitForFunction(() => location.pathname === "/buy-iphone-18-pro");
    await page.evaluate(() => document.querySelector("#cxBackTop a").click());
    await page.waitForFunction(() => location.pathname === "/shop-iphone");

    // Apple-style page: arrives on a full configuration in full colour, and a stocked choice goes into the normal cart
    await page.goto(base + "/buy-iphone-18-pro", {waitUntil: "domcontentloaded"});
    await ready();
    await page.evaluate(() => { const s = document.querySelector("#splash"); if (s) s.remove(); });
    assert.equal(await page.locator(".bp-a h1").innerText(), "Buy iPhone 18 Pro");
    assert.equal(await page.locator(".bp-step.dim").count(), 0, "no faded steps");
    assert.equal(await page.locator('[data-act="color"][aria-pressed="true"]').count(), 1);
    await page.click('[data-act="model"][data-v="18promax"]');
    await page.click('[data-act="color"][data-v="Black"]');
    await page.click('[data-act="st"][data-v="256"]');
    await page.click('[data-act="sim"][data-v="psim"]');
    await page.click('[data-act="trade-off"]');
    assert.equal(await page.locator("#bpSum [data-act]").innerText(), "Add to bag");
    await page.click("#bpSum [data-act]");
    await page.waitForSelector(".ck-pop.on");
    const line = await page.evaluate(() => cart[cart.length - 1]);
    assert.equal(line.kind, "phone");
    assert.equal(line.id, "18promax");
    assert.equal(line.key, "18promax|Black|256|new|psim");
    assert.ok(line.unit, "the cart line points at the stock unit");
    await page.evaluate(() => openCart(false));

    // Samsung-style page: model tabs, defaults chosen, Continue and a summary
    await page.goto(base + "/buy-galaxy-z-flip8", {waitUntil: "domcontentloaded"});
    await ready();
    assert.equal(await page.locator(".bp-s .bs-name h1").innerText(), "Galaxy Z Flip8");
    assert.equal(await page.locator('.bs-tabs a[aria-current="page"]').innerText(), "Z Flip8");
    // one dropdown picks the series; it opens on the open phone's series, and each series lists all of its phones
    const series = await page.locator("select[data-act=series] option").allInnerTexts();
    assert.deepEqual(series, ["Galaxy S", "Galaxy A", "Galaxy Z"]);
    assert.equal(await page.locator("select[data-act=series]").inputValue(), "Galaxy Z");
    let listed = 0;
    for (const s of series) {
      await page.selectOption("select[data-act=series]", s);
      listed += await page.locator(".bs-tabs .bs-tg a").count();
      // the phone on the page switches with the series: the page always shows a phone of the chosen series
      const shown = await page.locator(".bs-name h1").innerText();
      assert.ok(shown.startsWith(s + (s === "Galaxy Z" ? " " : "")), s + " shows " + shown);
      assert.equal(await page.locator('.bs-tabs .bs-tg a[aria-current="page"]').count(), 1);
    }
    assert.equal(new URL(page.url()).pathname, "/buy-galaxy-z-fold8-ultra", "Galaxy Z opens its first phone");
    const samsungs = await page.evaluate(() => allModels().filter(m => brandOf(m) === "samsung").length);
    assert.equal(listed, samsungs, "every Samsung phone is listed under its series");
    assert.equal(await page.locator("#bpPay").count(), 0, "no payment section");
    assert.equal(await page.locator('.bs-opt[data-act="st"][aria-pressed="true"]').count(), 1);
    assert.equal(await page.locator("#bpSum").count(), 1);

    // used phones: only used stock of that brand, each one addable
    await page.goto(base + "/used-iphone", {waitUntil: "domcontentloaded"});
    await ready();
    const used = await page.evaluate(() => DB.units.filter(u => u.qty > 0 && u.cond !== "new" && brandOf(modelById(u.m)) === "apple").length);
    assert.equal(await page.locator(".us-card").count(), used);
    await page.goto(base + "/used-samsung", {waitUntil: "domcontentloaded"});
    await ready();
    const usedS = await page.evaluate(() => DB.units.filter(u => u.qty > 0 && u.cond !== "new" && brandOf(modelById(u.m)) === "samsung").length);
    assert.equal(await page.locator(".us-card").count(), usedS);

    // accessories: one page each for Apple, Samsung and Others, with categories, sub-categories and a third level where it helps
    // the story page (apple.com's iPhone Accessories): picks by need, feature rows, Shop all to the full list
    await page.goto(base + "/apple-accessories", {waitUntil: "domcontentloaded"});
    await ready();
    assert.equal(await page.locator(".as-h1").innerText(), "Find your next everything.");
    assert.ok(await page.locator(".as-seg button").count() >= 3 && await page.locator(".as-row").count() >= 3);
    const tab2 = page.locator(".as-seg button").nth(1);
    await tab2.click();
    assert.equal(await tab2.getAttribute("aria-selected"), "true");
    assert.ok(await page.locator("#asTabRail .as-card").count() >= 2);
    await page.click(".as-all a");
    await page.waitForFunction(() => location.pathname === "/apple-accessories-all");
    await page.goto(base + "/apple-accessories-all?c=cases&s=phone-cases", {waitUntil: "domcontentloaded"});
    await ready();
    assert.equal(await page.locator('.ap-tile[aria-pressed="true"]').getAttribute("data-apc"), "cases");
    assert.equal(await page.locator('.ap-chips [aria-pressed="true"]').innerText(), "Phone cases");
    const fams = await page.locator(".ap-pills button").allInnerTexts();
    assert.ok(fams.length > 2 && fams.every(s => s === "All" || s === "Other models" || /^iPhone/.test(s)), fams.join(", "));
    const pick = fams.find(s => s !== "All");
    await page.click(`.ap-pills [data-apss="${pick}"]`);
    assert.match(page.url(), /ss=iphone-/);
    const apple = await page.evaluate(() => [...document.querySelectorAll(".ap-card h3")].map(h => PHI.find(p => p.name === h.textContent)).every(p => p && ecoOf(p).has("apple")));
    assert.ok(apple, "the Apple page lists Apple accessories only");
    for (const [path, eco] of [["/samsung-accessories-all", "samsung"], ["/accessories-all", "others"]]) {
      await page.goto(base + path, {waitUntil: "domcontentloaded"});
      await ready();
      const ok = await page.evaluate(e => [...document.querySelectorAll(".ap-card h3")].map(h => storeItems().find(x => x.name === h.textContent)).every(x => x && ecoHas(x, e)), eco);
      assert.ok(ok && await page.locator(".ap-card").count() > 0, path);
    }
    // a product opens its own page (no pop-up); out of stock shows no price
    await page.goto(base + "/apple-accessories-all", {waitUntil: "domcontentloaded"});
    await ready();
    await page.locator(".ap-card .ap-hit").first().click();
    await page.waitForFunction(() => location.pathname.startsWith("/p-"));
    assert.equal(await page.locator("#pvModal.on").count(), 0, "no pop-up");
    assert.equal(await page.locator(".pp-crumbs a").first().innerText(), "Apple accessories");
    await page.click("[data-ppadd]");
    assert.equal(await page.evaluate(() => cart.filter(r => r.kind === "ph").length), 1);
    await page.evaluate(() => { cart.length = 0; renderCart(); openCart(false); });
    const soldOut = await page.evaluate(() => { const x = storeItems().find(i => isAccessory(i) && !i.ok); return x && "/" + "p-" + accSlug(x.p.h || x.p.name) + (x.p.h ? "" : "-" + String(x.p.id).toLowerCase()); });
    await page.goto(base + soldOut, {waitUntil: "domcontentloaded"});
    await ready();
    assert.equal(await page.locator("[data-ppwa]").innerText(), "Confirm on WhatsApp");
    assert.doesNotMatch(await page.locator(".pp-price").innerText(), /\$\d/);
    await page.setViewportSize({width: 1280, height: 800});

    // phone menu: full screen, big words, each section slides in with a back arrow; picking leaves no extra history step
    await page.setViewportSize({width: 390, height: 844});
    await page.goto(base + "/shop-iphone", {waitUntil: "domcontentloaded"});
    await ready();
    const h0 = await page.evaluate(() => history.length);
    await page.click("#burgerBtn");
    assert.deepEqual(await page.locator(".gm-pane.on .gm-list .gm-big").allInnerTexts(), ["Apple", "Samsung", "Used", "Accessories", "Trade-in", "Contact us"]);
    await page.click('.gm-pane.on [data-go="apple"]');
    assert.equal(await page.locator(".gm-pane.on .gm-first .gm-big").count(), 5, "the iPhones sold new, in big type");
    await page.click(".gm-pane.on [data-gmback]");
    await page.click('.gm-pane.on [data-go="samsung"]');
    await page.locator(".gm-pane.on .gm-first .gm-big").first().click();
    await page.waitForFunction(() => location.pathname.startsWith("/buy-galaxy-s") && !document.querySelector("#mDrawer").classList.contains("on"));
    assert.equal(await page.evaluate(() => history.length), h0 + 1, "one step for the page, none left over by the menu");
    await page.goBack();
    await page.waitForFunction(() => location.pathname === "/shop-iphone");
    await page.click("#burgerBtn");
    await page.goBack();
    await page.waitForFunction(() => !document.querySelector("#mDrawer").classList.contains("on"));
    assert.equal(new URL(page.url()).pathname, "/shop-iphone", "the back gesture closes the menu and stays on the page");
    await page.setViewportSize({width: 1280, height: 800});

    // Back returns to the exact spot on the home page the visitor left from
    await page.goto(base + "/", {waitUntil: "domcontentloaded"});
    await ready();
    await page.evaluate(() => { const s = document.querySelector("#splash"); if (s) s.remove(); document.querySelector(".lp-used-s a.lp-btn").scrollIntoView({block: "center", behavior: "instant"}); });
    await page.waitForTimeout(300);
    const left = await page.evaluate(() => scrollY);
    await page.evaluate(() => document.querySelector(".lp-used-s a.lp-btn").click());
    await page.waitForFunction(() => location.pathname === "/used-samsung");
    assert.equal(await page.evaluate(() => scrollY), 0, "a page opens at its top");
    await page.evaluate(() => document.querySelector("#cxBackTop a").click());
    await page.waitForFunction(() => location.pathname === "/");
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => scrollY), left);

    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
