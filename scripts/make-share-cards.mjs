/* Writes api/_cards.json (what a shared link shows on WhatsApp, Instagram and the rest) and sitemap.xml from the store itself.
   Run it after the product list, the phones or the page texts change:  node scripts/make-share-cards.mjs
   test/round4/33 fails when these two files are out of date. Prices are left out on purpose: they change without a new release. */
import fs from "node:fs"; import path from "node:path"; import {fileURLToPath} from "node:url"; import {openStore} from "../test/round1/store.mjs";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), SITE = "https://www.connectifylb.com";
export async function build() {
  const s = await openStore();
  try {
    await s.go("/"); await s.page.evaluate(() => cxText());
    const cards = await s.page.evaluate(async site => {
      const abs = u => !u ? "" : /^https?:/.test(u) ? u : site + "/" + u.replace(/^\.?\//, ""), short = t => { const x = String(t || "").split("\n").map(l => l.trim()).filter(Boolean)[0] || ""; return x.length <= 160 ? x : x.slice(0, 160).replace(/\s+\S*$/, "").replace(/[\s,;:–—-]+$/, "") + "…"; }, out = {};
      const add = (p, t, d, i) => { out[p] = [t, d, i || ""]; };
      for (const p of ["/shop-iphone", "/shop-ipad", "/shop-mac", "/shop-galaxy-tab", "/used-iphone", "/used-samsung", "/gift-box", "/trade-in", "/how-to-order", "/apple-accessories", "/samsung-accessories", "/accessories", "/apple-accessories-all", "/samsung-accessories-all", "/accessories-all"]) {
        cxNav(p); await new Promise(r => setTimeout(r, 60)); add(p, document.title.replace(/ \| Connectify$/, ""), document.querySelector('meta[name="description"]').content.replace(", warranty and", " and")); }
      for (const m of allModels().filter(m => !m.custom)) { const u = "/buy-" + m.name.toLowerCase().replace(/\+/g, " plus").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); add(u, m.name, `Choose your ${m.name}: model, color, storage and trade-in. Delivered anywhere in Lebanon.`, abs(MPICS[m.id])); }
      for (const p of PHI) { if (phHidden(p)) continue; const i = p.imgs.find(x => hasImg(x)); add(cxProductPath(p), p.name, short(p.desc) || `${p.name}, delivered anywhere in Lebanon.`, i == null ? "" : abs(phImgL(i, 1200))); }
      return out;
    }, SITE);
    const urls = ["/", ...Object.keys(cards)];
    const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `<url><loc>${SITE}${u}</loc></url>`).join("\n")}\n</urlset>\n`;
    return {json: "{\n" + Object.entries(cards).map(([k, v]) => JSON.stringify(k) + ":" + JSON.stringify(v)).join(",\n") + "\n}\n", sitemap};
  } finally { await s.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await build(); fs.writeFileSync(path.join(ROOT, "api/_cards.json"), r.json); fs.writeFileSync(path.join(ROOT, "sitemap.xml"), r.sitemap);
  console.log("cards", Object.keys(JSON.parse(r.json)).length, "bytes", r.json.length);
}
