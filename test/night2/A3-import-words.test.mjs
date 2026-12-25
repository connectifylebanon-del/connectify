/* A3: in a stock file "unsealed" is an open box, and "renewed" asks the customer to ask us; neither is ever brand new */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
test("A3: unsealed and renewed", withStore({}, async ({page, go, nav, text, writes}) => {
  await go("/"); const c = await page.evaluate(() => ["Unsealed", "un-sealed", "UN SEALED", "not sealed", "Non-sealed", "New, unsealed", "Renewed", "renewed - like new", "Amazon Renewed", "Sealed", "New sealed", "Refurbished", "Open box"].map(impCond));
  assert.deepEqual(c, ["open", "open", "open", "open", "open", "open", "ask", "ask", "ask", "new", "new", "used", "open"]);
  await page.setInputFiles("#impFile", {name: "stock.csv", mimeType: "text/csv", buffer: Buffer.from("Type,Model,Color,Storage,Condition,SIM,Battery,Quantity,Note\nPhone,iPhone 16 Pro,Black Titanium,256GB,Renewed,,,1,\nPhone,iPhone 15,Black,128GB,Unsealed,,,1,\n")});
  await page.waitForFunction(() => IMP); assert.match(await page.locator("#impPanel").textContent(), /1 row has no clear condition/); await page.evaluate(() => applyImport("replace")); await nav("/buy-iphone-16-pro?color=Black%20Titanium&st=256");
  const t = await text(); assert.match(t, /Ask us about condition/); assert.doesNotMatch(t, /sealed|brand new|renewed/i); assert.equal(await page.evaluate(() => DB.units.find(u => u.m === "15").cond), "open"); assert.deepEqual(writes, []);
}));
