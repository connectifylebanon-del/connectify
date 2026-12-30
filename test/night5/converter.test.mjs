/* "iPhone 17 Converter" is a back cover that gives an iPhone 15 Pro or 16 Pro the look of the 17 Pro. It was filed with the cables */
import test from "node:test"; import assert from "node:assert/strict"; import {withStore} from "../round1/store.mjs";
const found = (page, q) => page.evaluate(t => storeItems().filter(x => x.p && siteMatch(x, t)).map(x => x.id), q);
test("\"iPhone 17 Converter\" is a back cover: it is with the phone cases, not the cables, and still only for its four models", withStore({}, async ({page, go, search}) => {
  await go("/"); const id = "ph7517539008579"; assert.deepEqual(await page.evaluate(i => { const p = PHI.find(p => p.id === i); return [p.dept, p.sub, p.vars.length, p.vars.every(v => v.p === 10)]; }, id), ["cases", "Phone cases", 12, true]);
  for (const [q, want] of [["iphone 15 pro case", true], ["iphone 16 pro max case", true], ["iphone 15 pro converter", true], ["iphone 17 pro case", false], ["iphone 17 case", false], ["iphone 15 case", false], ["iphone 15 pro cable", false], ["cable", false]]) assert.equal((await found(page, q)).includes(id), want, q);
}));
