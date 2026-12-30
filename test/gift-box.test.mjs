/* The Connectify gift box: the 3D hero (closed, then opened), the builder (accessories only, from $79),
   and the normal checkout it feeds (cart, $79 rule, WhatsApp message). Supabase is never written. */
import {CHROME, ROOT, loadPlaywright, staffTool} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const block = html.match(/\/\* CXREL_START[\s\S]*?\*\/([\s\S]*?)\/\* CXREL_END \*\//);
if (!block) throw new Error("CXREL block missing from index.html");
const cx = new Function(block[1] + "\nreturn {cxValidateOrder,cxOrderMessage,cxItems};")();
const money = n => "$" + n;
const form = {name: "Karim", phone: "70 123 456", area: "Beirut", address: "Hamra street, bldg 3"};
const giftLine = {key: "gift:box", kind: "gift", title: "🎁 Connectify gift box", detail: "Wrapped in the Connectify gift box · For: Lina", price: 0};
const boxed = (price, n = 1) => ({key: "ph:cx" + n + ":0", kind: "ph", id: "cx" + n, vi: 0, title: "Power bank " + n, detail: "🎁 In the gift box · Black", price, gift: true});

test("checkout: a gift box needs at least $79 of products inside", () => {
  assert.deepEqual(cx.cxValidateOrder(form, [giftLine, boxed(45, 1), boxed(34, 2)]), {});
  const short = cx.cxValidateOrder(form, [giftLine, boxed(45, 1)]);
  assert.match(short.cart, /needs at least \$79 of products inside \(now \$45\)/);
  // products bought alongside the box don't count toward it
  const extra = {key: "ph:cx9:0", kind: "ph", id: "cx9", vi: 0, title: "Case", detail: "Clear", price: 60};
  assert.match(cx.cxValidateOrder(form, [giftLine, boxed(30, 1), extra]).cart, /now \$30/);
  // no gift line, no gift rule
  assert.deepEqual(cx.cxValidateOrder(form, [boxed(10, 1)]), {});
  assert.equal(cx.cxValidateOrder(form, []).cart, "Your bag is empty");
});

test("checkout: the saved order and the WhatsApp message carry the gift box", () => {
  const cart = [giftLine, boxed(45, 1), boxed(40, 2)];
  const items = cx.cxItems(cart);
  assert.deepEqual(items.map(i => i.kind), ["gift", "ph", "ph"]);
  assert.equal(items[0].title, "🎁 Connectify gift box");
  const message = cx.cxOrderMessage({id: "C-TEST1", cart, form}, money, "+961").msg;
  assert.match(message, /\*1\. 🎁 Connectify gift box\*\nWrapped in the Connectify gift box · For: Lina/);
  assert.doesNotMatch(message, /Price: \$0/, "the free gift box line shows no $0 price");
  assert.match(message, /🎁 In the gift box · Black\nPrice: \$45/);
  assert.match(message, /Items total: \$85/);
});

const {chromium} = loadPlaywright();
const TYPES = {html: "text/html", js: "text/javascript", mjs: "text/javascript", webp: "image/webp", png: "image/png"};
function startServer() {
  const server = http.createServer((req, res) => {
    if (staffTool(req, res)) return;
    const name = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const file = name === "/" ? path.join(ROOT, "index.html") : path.join(ROOT, name);
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
    fs.readFile(file, (error, data) => {
      if (error) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, {"content-type": TYPES[file.split(".").pop()] || "application/octet-stream"});
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

test("gift-box story: the real box loads, its button opens the builder, and the builder fills the normal cart", async () => {
  const server = await startServer();
  const browser = await chromium.launch({executablePath: CHROME, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]});
  const writes = [], errors = [];
  try {
    const context = await browser.newContext({viewport: {width: 1280, height: 860}});
    await context.addInitScript(() => sessionStorage.setItem("cx-splash", "1"));
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.route(/fonts\.g|cdn\.shopify|google|storeimages/, route => route.abort());
    await page.route("**/*supabase.co/**", route => { const m = route.request().method(); if (m !== "GET" && m !== "HEAD") writes.push(m + " " + route.request().url()); return route.abort(); });
    await page.goto("http://127.0.0.1:" + server.address().port + "/", {waitUntil: "domcontentloaded", timeout: 60000});
    await page.waitForFunction(() => window.__giftReady || window.__giftOff, null, {timeout: 90000});
    await page.evaluate(() => { const splash = document.querySelector("#splash"); if (splash) splash.remove(); });

    // the old hero is retired; the gift-box story opens the page with the real box, and its last frame offers the builder
    assert.equal(await page.locator("header.hero").isVisible(), false);
    assert.equal(await page.evaluate(() => !!window.__giftReady), true, "the 3D gift box loaded");
    // after the story, its own section offers the box from $79 with Customize, as in the design
    await page.locator(".gx-offer").scrollIntoViewIfNeeded();
    assert.match(await page.locator(".gx-oprice").innerText(), /\$79/);

    // accessories and phones (phones joined Dec 17); no iPads/tablets or laptops, and everything in stock with a price
    const catalog = await page.evaluate(() => giftCatalog().map(x => ({name: x.p.name, sub: x.p.sub, dept: x.p.dept, ok: x.vs.every(v => v.v.ok && v.v.p > 0)})));
    assert.ok(catalog.length > 20, String(catalog.length));
    for (const item of catalog) {
      if (item.sub === "Phones") assert.equal(item.dept, "phones", item.name);   // only the new line-up, never a stock phone item
      assert.notEqual(item.dept, "ipad", item.name);
      assert.equal(/^(macbook pro|lenovo i7 t509)$/i.test(item.name), false, item.name);
      assert.equal(item.ok, true, item.name);
    }
    assert.equal(await page.evaluate(() => giftLaptopName("Yesido LP07 Aluminium Folding Laptop Stand")), false, "a laptop stand is an accessory");
    assert.equal(await page.evaluate(() => giftLaptopName("Macbook Pro")), true);

    // Customize opens the dedicated /gift-box page (not the pop-up); the $79 minimum holds "Continue" until the box is full
    await page.click(".gx-offer [data-giftbox]");
    await page.waitForURL(/\/gift-box$/);
    await page.waitForSelector("#gpGo");
    assert.equal(await page.evaluate(() => document.getElementById("gbModal").classList.contains("on")), false, "the pop-up stays closed");
    assert.equal(await page.title(), "Gift Box | Connectify");
    await page.click('#gpChips .gp-chip[data-v=""]');
    assert.equal(await page.locator("#gpGo").isDisabled(), true);
    assert.match(await page.locator("#gpGo").innerText(), /Add \$79 more/);
    for (let i = 0; i < 40 && !(await page.evaluate(() => gbTotal() >= GIFT_MIN)); i++) {
      const add = page.locator('#gpGrid .gp-item:not(:has(option[value=""])) .gp-add[aria-pressed="false"]').last();
      await add.scrollIntoViewIfNeeded();
      await add.click();
    }
    const total = await page.evaluate(() => gbTotal());
    assert.ok(total >= 79, String(total));
    assert.equal(await page.locator("#gpGo").isDisabled(), false);
    assert.match(await page.locator("#gpMeterTxt").innerText(), /ready/);
    // "Make it personal" (name and card message) is hidden on the page for now
    assert.equal(await page.locator("#gpPersonal").isVisible(), false);
    assert.equal(await page.locator('a[href="#gpPersonal"]').count(), 0);
    // Apple / Samsung / Others are the three main categories (Apple first); each shows only its own items
    assert.deepEqual(await page.locator("#gpEco button").allInnerTexts(), ["Apple", "Samsung", "Others", "Used phones"]);
    for (const eco of ["samsung", "others", "apple"]) {
      await page.click(`#gpEco [data-v="${eco}"]`);
      // each item belongs to this brand, and a product made for several brands only offers this brand's options here
      assert.ok(await page.evaluate(e => gbItems().length > 0 && gbItems().every(x => gpIn(x, e) && (!isMix(x.p) || x.vs.every(o => famIn(o.v.t, famOfEco(e))))), eco), eco);
    }
    await page.click("#gpGo");
    await page.waitForFunction(() => location.pathname === "/checkout" && document.querySelector("#ckFormSlot #dfoot"));
    const cart = await page.evaluate(() => cart.map(i => ({kind: i.kind, title: i.title, detail: i.detail, price: i.price, gift: !!i.gift})));
    assert.equal(cart[0].kind, "gift");
    assert.doesNotMatch(cart[0].detail, /For:|Card:/);
    assert.ok(cart.slice(1).every(i => i.kind === "ph" && i.gift && i.detail.startsWith("🎁 In the gift box · ")));
    assert.equal(cart.slice(1).reduce((s, i) => s + i.price, 0), total);
    assert.equal(await page.locator("#items b").first().innerHTML(), "🎁 Connectify gift box");
    assert.equal(await page.locator("#items b").evaluateAll(bs => bs.some(b => b.querySelector("b > b"))), false, "names are escaped");
    assert.match(await page.locator("#items").textContent(), /Free gift wrapping/);

    // opening the page again brings the same box back, and a second box replaces the first
    await page.evaluate(() => { openCart(false); cxNav("/"); });
    await page.locator(".gx-offer [data-giftbox]").scrollIntoViewIfNeeded();
    await page.click(".gx-offer [data-giftbox]");
    await page.waitForSelector("#gpGo");
    assert.equal(await page.evaluate(() => GB.sel.length), cart.length - 1);
    await page.click("#gpGo");
    assert.equal(await page.evaluate(() => cart.filter(i => i.kind === "gift").length), 1);

    // starter boxes show only items that are in stock, and each one reaches the minimum
    const starters = await page.locator(".gp-starter .gp-sfoot b").allInnerTexts();
    for (const t of starters) assert.ok(Number(t.replace(/[^0-9.]/g, "")) >= 79, t);

    // removing the gift line turns its products back into ordinary items
    await page.evaluate(() => cxNav("/bag"));
    await page.locator(".ck-line [data-ckrm]").first().click();
    assert.equal(await page.evaluate(() => cart.some(i => i.kind === "gift" || i.gift || /gift box/.test(i.detail))), false);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
