import {CHROME, loadPlaywright} from "./env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const {chromium} = loadPlaywright();

function startServer() {
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const file = path.resolve(root, "." + pathname);
    if (pathname === "/" || pathname === "/index.html") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(html);
      return;
    }
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(404);
      res.end("no");
      return;
    }
    fs.readFile(file, (error, data) => {
      if (error) {
        res.writeHead(404);
        res.end("no");
        return;
      }
      res.end(data);
    });
  });
  return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server)));
}

test("footer says Powered by Connectify and has no demo notice", () => {
  const footer = html.slice(html.indexOf("<footer>"), html.indexOf("</footer>"));
  assert.match(footer, /<span>Powered by Connectify<\/span>/);
  assert.equal(footer.includes("Mostafa"), false);
  assert.equal(footer.includes("Haidar"), false);
  assert.equal(footer.includes("Design concept"), false);
  assert.equal(footer.includes("Designed by"), false);
  assert.equal(footer.includes("Developed by"), false);
  assert.equal(footer.includes("MajdyModels"), false);
  assert.equal(footer.includes("CC BY"), false);
  assert.equal(footer.includes("sketchfab.com"), false);
  assert.equal(/not a live|this store is not live|prototype|demo/i.test(footer), false);
  assert.match(footer, /Instagram @connectify\.lb/);
  assert.match(footer, /WhatsApp \+961 71 062 768/);
  // The hero now shows the Connectify gift box, built in code: no licensed 3D model is on screen, so no credit is shown.
  assert.match(html, /id="heroCredit" hidden/);
  const heroUI = html.slice(html.indexOf("function heroUI"), html.indexOf("let animating=false"));
  assert.match(heroUI, /credit\.hidden=true/);
  assert.equal(/<link rel="preload" href="models\/iphone\d+pm\.glb/.test(html), false, "no iPhone model is preloaded");
});

test("the gift box hero needs no 3D credit and downloads no iPhone model", async () => {
  const server = await startServer();
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]
  });
  const writes = [], models = [];
  try {
    const origin = `http://127.0.0.1:${server.address().port}/`;
    for (const viewport of [{width: 1280, height: 900}, {width: 390, height: 844}]) {
      const page = await browser.newPage({viewport});
      page.on("request", request => { if (/\.glb(\?|$)/.test(request.url())) models.push(request.url()); });
      await page.route("**/*supabase.co/**", route => {
        const method = route.request().method();
        if (method !== "GET" && method !== "HEAD") writes.push(method);
        return route.abort();
      });
      await page.goto(origin, {waitUntil: "domcontentloaded", timeout: 60000});
      await page.waitForFunction(() => document.querySelector(".hero.multi") && typeof heroPick === "function", null, {timeout: 60000});
      await page.evaluate(() => { const splash = document.querySelector("#splash"); if (splash) splash.remove(); });

      const footer = await page.locator("footer .concept").innerText();
      assert.equal(footer.trim(), "Powered by Connectify");
      assert.equal(footer.includes("Mostafa"), false);
      assert.equal(footer.includes("Haidar"), false);
      assert.equal(/not a live|this store is not live|prototype|demo/i.test(footer), false);
      assert.equal(footer.includes("Majdy"), false);
      assert.equal(await page.locator("#heroCredit").isVisible(), false);
      assert.deepEqual(await page.locator(".hpick .sw").evaluateAll(buttons => buttons.map(b => b.dataset.dev)), ["boxc", "boxo"]);

      await page.locator('.hpick .sw[data-dev="boxo"]').click();
      await page.waitForFunction(() => document.querySelector(".hero").dataset.dev === "boxo");
      assert.equal(await page.locator("#heroCredit").isVisible(), false);
      await page.locator('.hpick .sw[data-dev="boxc"]').click();
      await page.waitForFunction(() => document.querySelector(".hero").dataset.dev === "boxc");
      assert.equal(await page.locator("#heroCredit").isVisible(), false);
      await page.close();
    }
    assert.deepEqual(writes, []);
    assert.deepEqual(models, [], "the hero never downloads an iPhone model");
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
});
