/* The card a shared link shows. Only the robots that build link previews are sent here (see vercel.json); customers always get the store itself. */
import fs from "node:fs";
const CARDS = JSON.parse(fs.readFileSync(new URL("./_cards.json", import.meta.url), "utf8"));
const SITE = "https://www.connectifylb.com", HOME = ["Connectify | Premium phones in Lebanon", "New and open box iPhones and Galaxy phones, accessories and trade-in. Delivered all over Lebanon.", SITE + "/og-intro.jpg"];
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
export function cardHTML(raw) {
  const at = "/" + String(raw || "").split(/[?#]/)[0].replace(/^\/+|\/+$/g, ""), hit = Object.hasOwn(CARDS, at) ? CARDS[at] : null;
  const title = hit ? hit[0] + " | Connectify" : HOME[0], desc = hit ? hit[1] : HOME[1], image = hit && hit[2] || HOME[2], url = SITE + (hit ? at : "/");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Connectify"><meta property="og:url" content="${esc(url)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:alt" content="${esc(hit ? hit[0] : "Connectify")}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(image)}"></head><body><h1>${esc(hit ? hit[0] : "Connectify")}</h1><p>${esc(desc)}</p><p><a href="${esc(url)}">Open on Connectify</a></p></body></html>`;
}
export default function handler(req, res) {
  const u = new URL(req.url, SITE);
  res.setHeader("content-type", "text/html; charset=utf-8"); res.setHeader("cache-control", "public, max-age=0, must-revalidate"); res.setHeader("x-robots-tag", "noindex");
  res.statusCode = 200; res.end(cardHTML(u.searchParams.get("path")));
}
