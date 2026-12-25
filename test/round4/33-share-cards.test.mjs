/* 33: a shared link shows its own page, robots.txt and sitemap.xml exist, and both lists match the store */
import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs"; import path from "node:path"; import http from "node:http"; import {ROOT} from "../env.mjs"; import {build} from "../../scripts/make-share-cards.mjs"; import handler, {cardHTML} from "../../api/card.mjs";
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8"), cards = JSON.parse(read("api/_cards.json")), conf = JSON.parse(read("vercel.json"));
const og = (h, k) => (h.match(new RegExp(`property="og:${k}" content="([^"]*)"`)) || [])[1];
test("33: the cards and the sitemap are up to date (run node scripts/make-share-cards.mjs)", async () => { const r = await build(); assert.equal(r.json === read("api/_cards.json"), true, "api/_cards.json"); assert.equal(r.sitemap === read("sitemap.xml"), true, "sitemap.xml"); });
test("33: each page has its own card, an unknown one shows the home page's, and nothing can be injected", async () => {
  const phone = cardHTML("buy-iphone-18-pro-max"); assert.equal(og(phone, "title"), "iPhone 18 Pro Max | Connectify"); assert.equal(og(phone, "url"), "https://www.connectifylb.com/buy-iphone-18-pro-max"); assert.match(og(phone, "image"), /^https:\/\/www\.connectifylb\.com\/img\/phones\/18promax/);
  const slug = Object.keys(cards).find(k => /EQ37/.test(cards[k][0])), p = cardHTML(slug); assert.match(og(p, "title"), /EQ37/); assert.match(og(p, "description"), /^The HOCO EQ37/);
  for (const bad of ["p-nothing", "", "__proto__", "constructor", '"><script>alert(1)</script>']) { const h = cardHTML(bad); assert.equal(og(h, "title"), "Connectify | Premium phones in Lebanon", bad); assert.doesNotMatch(h, /<script/); }
  for (const [k, [t, d, i]] of Object.entries(cards)) { assert.match(k, /^\/[a-z0-9-]+$/, k); assert.ok(t && d, k); assert.ok(d.length <= 230, k); assert.doesNotMatch(t + d, /\$\d{3,}|warranty|cash on delivery/i, k); if (i) { assert.ok(i.startsWith("https://www.connectifylb.com/img/")); assert.ok(fs.existsSync(path.join(ROOT, i.slice(29).split("?")[0])), i); } }
  const srv = http.createServer(handler); await new Promise(r => srv.listen(0, r)); const res = await fetch(`http://127.0.0.1:${srv.address().port}/api/card?path=gift-box`); assert.equal(res.status, 200); assert.match(res.headers.get("content-type"), /text\/html/); assert.match(og(await res.text(), "title"), /^Gift Box/); srv.close();
});
test("33: only preview robots get the card, people get the store", () => {
  const r = conf.rewrites[0], ua = new RegExp("^" + r.has[0].value + "$"), src = new RegExp("^" + r.source.replace(/:page\(/, "(") + "$"); assert.equal(r.destination, "/api/card?path=:page");
  for (const k of Object.keys(cards)) assert.match(k, src);
  for (const u of ["/", "/bag", "/checkout", "/js/catalog.js", "/api/card"]) assert.doesNotMatch(u, src);
  for (const b of ["WhatsApp/2.23.20.0", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", "TelegramBot (like TwitterBot)", "Twitterbot/1.0", "LinkedInBot/1.0"]) assert.match(b, ua, b);
  for (const h of ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 350.0", "Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari/537.36 [FBAN/FB4A;FBAV/480.0]", "Mozilla/5.0 (iPhone) Snapchat/12.0", "Mozilla/5.0 (Linux; Android 14) [Pinterest/Android]", "Mozilla/5.0 (Windows NT 10.0) Chrome/130 Safari/537.36", "Googlebot/2.1"]) assert.doesNotMatch(h, ua, h);
  assert.match(read("robots.txt"), /Sitemap: https:\/\/www\.connectifylb\.com\/sitemap\.xml/); const urls = [...read("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]); assert.equal(urls.length, Object.keys(cards).length + 1); assert.equal(new Set(urls).size, urls.length); assert.ok(!urls.some(u => /\/(bag|checkout)$/.test(u)));
});
