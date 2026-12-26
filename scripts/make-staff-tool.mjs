/* Packs the staff price tool (market/admin.js and every file it imports) into api/_staff-tool.json.
   The website never publishes those files: api/staff-tool.mjs hands them to signed-in staff only.
   Run it after changing any of them:  node scripts/make-staff-tool.mjs   (test/night2/B1 fails when the pack is out of date) */
import fs from "node:fs"; import path from "node:path"; import {fileURLToPath} from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), ENTRY = "market/admin.js";
export function build() {
  const files = [], done = new Set(), open = new Set(), late = {};
  const add = name => {
    if (done.has(name)) return; open.add(name);
    let source = fs.readFileSync(path.join(ROOT, name), "utf8").replace(/\r\n/g, "\n");
    source = source.replace(/^(import|export)\s*(\{[^}]*\})\s*from\s*(["'])(\.[^"']+)\3;?/gm, (all, how, names, q, to) => {
      const dep = path.posix.normalize(path.posix.join(path.posix.dirname(name), to));
      if (open.has(dep) && !done.has(dep)) {   // two files that import each other: the functions of the one still being packed are looked up when they are called
        const list = names.slice(1, -1).split(",").map(x => x.trim()).filter(Boolean); if (how !== "import" || list.some(x => !/^\w+$/.test(x))) throw new Error(`${name} and ${dep} import each other in a way this script can't pack`);
        (late[dep] ||= new Set()); list.forEach(x => late[dep].add(x));
        return list.map(x => `const ${x} = (...a) => globalThis.cxStaffTool[${JSON.stringify(dep)}].${x}(...a);`).join("\n");
      }
      add(dep); return `${how} ${names} from ${q}cx:${dep}${q};`; });
    if (/(from|import)\s*\(?\s*["']\.{1,2}\//.test(source)) throw new Error(name + " has an import this script doesn't understand");
    open.delete(name); done.add(name); files.push({name, source}); };   // a file always comes after the ones it needs
  add(ENTRY);
  for (const [name, names] of Object.entries(late)) files.find(f => f.name === name).source += `\n(globalThis.cxStaffTool ||= {})[${JSON.stringify(name)}] = {${[...names].join(", ")}};\n`;
  return JSON.stringify({files}) + "\n";
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) { const out = build(); fs.writeFileSync(path.join(ROOT, "api/_staff-tool.json"), out); console.log("files", JSON.parse(out).files.length, "bytes", out.length); }
