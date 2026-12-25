/* 22: Arabic, French, Arabic digits, hyphens and small typing mistakes; and "playstation" no longer lists coffee makers */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const names = l => l.map(r => r.name).join(" | ");
test("22: other spellings find the same things", withStore({}, async ({page, go, nav, search}) => {
  await go("/");
  const top = async q => (await search(q)).filter(r => r.name);
  for (const q of ["iphnoe 13", "ايفون 13", "آيفون ١٣", "iphone ١٣", "أيفون 13", "iphon 13"]) assert.ok((await top(q)).some(r => r.name === "iPhone 13"), q + ": " + names(await top(q)));
  for (const q of ["samsng s26", "سامسونج s26", "galxy s26", "samsumg s26 ultra", "جالكسي s26"]) assert.ok((await top(q)).some(r => /^Galaxy S26/.test(r.name)), q);
  assert.ok((await top("used ايفون 13")).every(r => /^Used/.test(r.note))); assert.ok((await top("ايفون 13 مستعمل")).every(r => /^Used/.test(r.note)));
  for (const [q, re] of [["chargeur", /charg|adapter/i], ["power-bank", /power\s?bank|mah/i], ["powerbank", /power\s?bank|mah/i], ["شاحن", /charg|adapter/i], ["كفر ايفون 13", /case|cover/i], ["écouteurs", /ear|bud|headphone|airpods/i], ["coque iphone 13", /case|cover/i], ["cabel", /cable/i], ["headphnes", /head/i]]) {
    const l = await top(q); assert.ok(l.length > 2, q); assert.ok(l.slice(0, 3).every(r => re.test(r.name)), q + ": " + names(l.slice(0, 4))); }
  const ps = await top("playstation"); assert.ok(ps.length); assert.ok(ps.every(r => /ps\s?[345]|playstation|dualshock|dualsense|gam|controller/i.test(r.name)), names(ps)); assert.ok(!ps.some(r => /coffee|capsule/i.test(r.name)));
  assert.equal((await top("ps5")).some(r => /coffee|capsule/i.test(r.name)), false);
  await nav("/accessories-all"); for (const q of ["chargeur", "شاحن", "power-bank"]) { await page.fill("#apQ", q); await page.waitForTimeout(400); assert.ok(await page.locator(".cxpage:not([hidden]) .ap-card").count() > 3, "accessories page: " + q); }
}));
test("22: words that are right stay as they are, and nonsense still finds nothing", withStore({}, async ({page, go, search}) => {
  await go("/"); for (const q of ["hoco", "anker", "magsafe", "airpods", "whoop"]) assert.ok((await search(q)).length, q);
  for (const q of ["zzzzqq", "bicycle wheel", "qwertyu"]) assert.equal((await search(q)).length, 0, q);
}));
