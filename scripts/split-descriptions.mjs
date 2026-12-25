/* Keeps the long product descriptions out of js/catalog.js, so a first visit doesn't download all of them.
   They live in js/text/<n>.json, 64 products a file, and the catalogue only holds the file's number. Descriptions that state a condition stay in the
   catalogue, because the bag reads them. Run after the catalogue or a description changes:  node scripts/split-descriptions.mjs
   then node scripts/make-share-cards.mjs. It is safe to run twice. */
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import {createHash} from "node:crypto"; import {fileURLToPath} from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), DIR = path.join(ROOT, "js/text"), CAT = path.join(ROOT, "js/catalog.js"), hash = s => createHash("sha1").update(s).digest("hex").slice(0, 10);
export function readCatalogue(root = ROOT) { // the whole catalogue, every description back in place
  const c = {window: {}}; vm.createContext(c); vm.runInContext(fs.readFileSync(path.join(root, "js/catalog.js"), "utf8") + ";globalThis.P=PH", c);
  const files = {}; for (const x of c.P.items) if (typeof x[6] === "number") { const f = files[x[6]] || (files[x[6]] = JSON.parse(fs.readFileSync(path.join(root, "js/text", x[6] + ".json"), "utf8"))); x[6] = f[x[0]]; }
  return c.P.items; }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const items = readCatalogue(), S = '"(?:[^"\\\\]|\\\\.)*"', re = new RegExp(`(\\[(\\d{8,}),${S},${S},${S},${S},${S},)(${S}|\\d+)(?=,)`, "g"), at = new Map(items.map((x, i) => [String(x[0]), i])), files = {};
  let src = fs.readFileSync(CAT, "utf8"), n = 0;
  src = src.replace(re, (m, head, id) => { const i = at.get(id); if (i == null) throw new Error("unknown product " + id); n++; const d = items[i][6]; if (!d || /condition:/i.test(d)) return head + JSON.stringify(d || ""); const k = i >> 6; (files[k] = files[k] || {})[id] = d; return head + k; });
  if (n !== items.length) throw new Error(`${n} of ${items.length} products matched`);
  fs.mkdirSync(DIR, {recursive: true}); for (const f of fs.readdirSync(DIR)) if (!(f.replace(".json", "") in files)) fs.unlinkSync(path.join(DIR, f));
  const texts = Object.entries(files).map(([k, v]) => { const t = JSON.stringify(v); fs.writeFileSync(path.join(DIR, k + ".json"), t); return t; });
  src = src.replace(/\nwindow\.CX_TEXT_V="[^"]*";/, "").replace(/\nconst PH=/, `\nwindow.CX_TEXT_V="${hash(texts.join(""))}";\nconst PH=`); fs.writeFileSync(CAT, src);
  const page = path.join(ROOT, "index.html"), h = fs.readFileSync(page, "utf8"); if (!/catalog\.js\?v=[0-9a-f]+/.test(h)) throw new Error("catalog.js link not found"); fs.writeFileSync(page, h.replace(/catalog\.js\?v=[0-9a-f]+/, "catalog.js?v=" + hash(src)));
  console.log("files", texts.length, "products with their text apart", Object.values(files).reduce((s, f) => s + Object.keys(f).length, 0));
}
