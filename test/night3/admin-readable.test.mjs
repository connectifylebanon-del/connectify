/* Every text in the admin can be read, in light and dark mode, on a laptop and a phone: 4.5 to 1 against what is behind it, 3 to 1 for large text */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs"; import {PAGES, db, hardToRead, openAdmin, openImport, openLogin, openPage, openResults} from "./admin-pages.mjs";
for (const theme of ["light", "dark"]) for (const width of [1366, 390]) test(`admin: every page can be read in ${theme} mode at ${width}`, withStore({width, db}, async ({page, go}) => {
  await go("/"); await openAdmin(page, theme); const bad = {}, look = async (name, open) => { await open(); const r = await hardToRead(page); if (r.length) bad[name] = r; };
  for (const p of PAGES) await look(p, () => openPage(page, p)); await look("import", () => openImport(page)); await look("import error", () => openImport(page, "nothing useful\n")); await look("price results", () => openResults(page)); assert.ok(await page.locator("#marketQuoteResults, #marketQuoteStores").count()); await look("sign in", () => openLogin(page));
  assert.deepEqual(bad, {});
}));
