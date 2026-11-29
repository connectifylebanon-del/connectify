/* The Connectify gift box: the 3D hero (closed, then opened), the builder (accessories only, from $79),
   and the normal checkout it feeds (cart, $79 rule, WhatsApp message). Supabase is never written. */
import {CHROME, ROOT, loadPlaywright} from "./env.mjs";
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
  assert.equal(cx.cxValidateOrder(form, []).cart, "Your cart is empty");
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
  assert.match(message, /Subtotal: \$85/);
});

const {chromium} = loadPlaywright();
const TYPES = {html: "text/html", js: "text/javascript", mjs: "text/javascript", webp: "image/webp", png: "image/png"};
function startServer() {
  const server = http.createServer((req, res) => {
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

test("hero: the gift box opens by itself, a tap on it opens the builder, and the builder fills the normal cart", async () => {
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
    await page.waitForFunction(() => document.querySelector(".hero.multi") && (window.__heroFrames || 0) > 5, null, {timeout: 90000});
    await page.evaluate(() => { const splash = document.querySelector("#splash"); if (splash) splash.remove(); });

    // first the closed box, then it opens by itself
    assert.equal(await page.evaluate(() => window.__hero.model.gift), "boxc");
    assert.equal(await page.locator("#heroNum span").last().innerText(), "79");
    await page.waitForFunction(() => window.__hero.model && window.__hero.model.gift === "boxo" && document.querySelector(".hero").dataset.dev === "boxo", null, {timeout: 20000});
    assert.equal(await page.locator('.hpick .sw[data-dev="boxo"]').getAttribute("aria-pressed"), "true");

    // only accessories: no phones, iPads/tablets or laptops, and everything in stock with a price
    const catalog = await page.evaluate(() => giftCatalog().map(x => ({name: x.p.name, sub: x.p.sub, dept: x.p.dept, ok: x.vs.every(v => v.v.ok && v.v.p > 0)})));
    assert.ok(catalog.length > 20, String(catalog.length));
    for (const item of catalog) {
      assert.equal(/^phones?$/i.test(item.sub), false, item.name);
      assert.notEqual(item.dept, "ipad", item.name);
      assert.equal(/^(macbook pro|lenovo i7 t509)$/i.test(item.name), false, item.name);
      assert.equal(item.ok, true, item.name);
    }
    assert.equal(await page.evaluate(() => giftLaptopName("Yesido LP07 Aluminium Folding Laptop Stand")), false, "a laptop stand is an accessory");
    assert.equal(await page.evaluate(() => giftLaptopName("Macbook Pro")), true);

    // tapping an accessory (the earbuds case) in the opened box opens the builder on its department
    await page.waitForFunction(() => !window.__hero.swapping && performance.now() - window.__hero.model.born > 2500, null, {timeout: 20000});
    await page.evaluate(() => window.__hero.active = false);   // hold the pose so the tap lands where we aim
    const target = await page.evaluate(() => {
      const {THREE: T} = window.HERO3, V = window.__hero, part = V.model.parts.filter(p => p.dept === "audio")[1], r = V.renderer.domElement.getBoundingClientRect();
      V.scene.updateMatrixWorld(true);
      const c = new T.Box3().setFromObject(part.o).getCenter(new T.Vector3()).project(V.cam);
      return {x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height};
    });
    await page.mouse.click(target.x, target.y);
    await page.waitForSelector("#gbModal.on", {timeout: 5000});
    assert.equal(await page.locator('#gbChips .gbchip[aria-pressed="true"]').getAttribute("data-gbd"), "audio");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("#gbModal.on"));

    // the button opens it too; the $79 minimum holds "Continue" until the box is full
    await page.click("#giftCta");
    await page.waitForSelector("#gbModal.on");
    await page.click('#gbChips .gbchip[data-gbd=""]');
    assert.equal(await page.locator("#gbGo").isDisabled(), true);
    assert.match(await page.locator("#gbGo").innerText(), /Add \$79 more/);
    for (let i = 0; i < 40 && !(await page.evaluate(() => gbTotal() >= GIFT_MIN)); i++) {
      const add = page.locator('#gbGrid .gbadd[aria-pressed="false"]').last();
      await add.scrollIntoViewIfNeeded();
      await add.click();
    }
    const total = await page.evaluate(() => gbTotal());
    assert.ok(total >= 79, String(total));
    assert.equal(await page.locator("#gbGo").isDisabled(), false);
    assert.match(await page.locator("#gbMeterTxt").innerText(), /ready/);
    await page.fill("#gbFor", "Lina <b>");
    await page.fill("#gbMsg", "Merry Christmas ❤️");
    await page.click("#gbGo");
    await page.waitForSelector("#drawer.on");
    const cart = await page.evaluate(() => cart.map(i => ({kind: i.kind, title: i.title, detail: i.detail, price: i.price, gift: !!i.gift})));
    assert.equal(cart[0].kind, "gift");
    assert.match(cart[0].detail, /For: Lina <b> · Card: “Merry Christmas ❤️”/);
    assert.ok(cart.slice(1).every(i => i.kind === "ph" && i.gift && i.detail.startsWith("🎁 In the gift box · ")));
    assert.equal(cart.slice(1).reduce((s, i) => s + i.price, 0), total);
    assert.equal(await page.locator("#items b").first().innerHTML(), "🎁 Connectify gift box");
    assert.equal(await page.locator("#items b").evaluateAll(bs => bs.some(b => b.querySelector("b > b"))), false, "names are escaped");
    assert.match(await page.locator("#items").innerText(), /Free gift wrapping/);

    // opening the builder again brings the same box back, and a second box replaces the first
    await page.evaluate(() => openCart(false));
    await page.click("#giftCta");
    assert.equal(await page.evaluate(() => GB.sel.length), cart.length - 1);
    await page.click("#gbGo");
    assert.equal(await page.evaluate(() => cart.filter(i => i.kind === "gift").length), 1);

    // removing the gift line turns its products back into ordinary items
    await page.locator("#items [data-rm]").first().click();
    assert.equal(await page.evaluate(() => cart.some(i => i.kind === "gift" || i.gift || /gift box/.test(i.detail))), false);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
