# Connectify: working rules

Online phone shop in Lebanon: connectifylb.com. This repository is **public**. Never write private information in it: no customer names, phone numbers or orders, no keys or passwords, no costs, suppliers or internal business matters. That includes commit messages and pull requests.

## Before you change anything

1. Work on a new branch and open a pull request. Never push to `main`: every push to `main` goes live.
2. Merging, deploying to production and changing the database need the owner's yes, each time.
3. One fix per commit, with a test. Push after each one. If a fix fails after a few tries, undo it and write it down.
4. Don't delete or weaken a test to make it pass. If the shop changed, update the test. If the test is right, fix the shop.
5. Don't invent prices, policies, warranty terms or product details. If something is missing, ask.
6. No real orders, WhatsApp messages or stock imports while testing.

**Previews use the live database.** An order placed on a preview is a real order, and a stock import there changes the real stock. Opening pages also counts visits.

## Database (Supabase)

- Only read it. Before any change, show the exact SQL and the SQL that undoes it, then wait for a yes.
- The page contains only the publishable key. The secret key never goes in this repository.
- `supabase/*.sql` holds the tables and rules. Test database changes on a private PostgreSQL first.

## How the site is built

There is no build step. What is in the repository is what is served.

| Where | What |
|---|---|
| `index.html` | The whole shop and the admin |
| `js/catalog.js` | The product list |
| `js/text/` | Product descriptions, loaded when a product opens |
| `js/fit.js` | Reads which phone, tablet or watch each product is made for |
| `img/ph`, `img/phw`, `img/cx` | Product photos on a light backdrop |
| `img/phd` | The same photos on the dark card's grey, for dark mode |
| `models/` | The 3D gift box and its still picture |
| `api/card.mjs` | The picture and text of a shared link |
| `api/staff-tool.mjs` | Gives the price tool to signed-in staff only |
| `market/`, `supabase/functions/` | The price tool. Never published as files |
| `.vercelignore` | What stays out of the website. Add new internal files here |
| `vercel.json` | Page addresses and security headers |

Run these after a change, and commit what they write:

| You changed | Run |
|---|---|
| The product list or descriptions | `node scripts/split-descriptions.mjs`, then `node scripts/make-share-cards.mjs` |
| `js/fit.js` | Write its new `?v=` in `index.html` (a test gives the value) |
| The price tool (`market/`, `supabase/functions/_shared/`) | `node scripts/make-staff-tool.mjs` |
| A black product's dark photo | `python3 scripts/light-dark-photos.py ID`, then add the ID to `PHD_LIT` in `index.html` |

A new outside address (photos, scripts, connections) must also be allowed in the security header in `vercel.json`.

## How the admin saves

- A change is sent at once and counts as saved only when the database has confirmed it: "Saving…", then "Saved" or "Not saved" with Try again. Never show a message such as "Confirmed" before that. Use `commit(message)` for an edit and `LIVE.setOrder` for an order.
- A list is written only if nobody saved it since the page read it (`updated_at`), and an order only if it still has the status shown. Never overwrite without that check.
- Nothing is sent by itself later. What wasn't confirmed stays on the device, and the admin asks the next time it opens.
- Test it with `test/night4/saving.test.mjs`, which has a pretend database that can be slow, unreachable or lose its answer.

## Tests

`scripts/run-tests.sh` runs everything; add file names to run some. It needs Node 22, PostgreSQL 16 and Playwright with Chrome. The live database is blocked inside the tests.

- A few tests compare the branch with `main`, so they are only right once the work is merged. Try them on a local copy where `main` is your branch.
- A test that runs out of time in a full run can be fine alone. Run it again by itself before changing it.
- Check layout changes in Chrome, Safari's engine and Firefox, on phone, tablet and laptop, light and dark.

## Design decisions

- Font: Poppins only.
- Text sizes: only 13, 21, 34, 55 and 89 pixels, through the variables `--fz13` to `--fz89`. Never write a size by hand. Since December each name draws one step smaller (`--fz21` draws 13), and phones take the two biggest one step down again.
- Main buttons are blue, `#0071E3`.
- Dark mode: black page, cards `#161617`. Light mode: product photos on white.
- The windows that open over the page (a phone link, an accessory, the WhatsApp message) are dark in both modes, with light text. `test/night5/window-light.test.mjs` measures that everything in them can be read.
- Photos show products as they really look. Backdrops may change, products may not.
- The home page ends after "One box, made personal".
- The 3D gift box loads only on devices that can show it. Others get the still picture and don't download the 3D engine.

## What customers read

- Prices: whole dollars, rounded up, written `$1,234`.
- Say "bag", never "cart".
- The sum is "Items total". Delivery is "Confirmed on WhatsApp".
- Never "cash on delivery". Payment is confirmed on WhatsApp.
- No stock counts or stock words. One exception: an option made for one model that we have run out of says "Sold out for iPhone 13".
- Warranty: one sentence, only on used phones, word for word: "Warranty included. Ask us on WhatsApp for the details." Never write how long it lasts or what it covers. Leave it off a phone with a stated fault. Promise no warranty on anything else.
- No "graded".
- Trade-in: no "up to" amount anywhere, only an invitation to get an estimate.
- Gift box: $79 minimum. The box itself is free and isn't counted as a product.
- A product shows a brand only when we know its maker.

## Stock and conditions

- Conditions come from the stock list: Brand new, Open box or Used. Never guess one.
- In a stock import, "renewed" means Used, never "Refurbished". "Unsealed" means Open box. A blank or unclear condition becomes "Ask us about condition", with no price.
- A phone whose note says something is broken shows it beside the price and sells on WhatsApp only. It never counts in a "from" price.
- The bag and the checkout say a used phone's battery health. Not known: "Battery health: ask us". Never guess it or take it from another phone of the same model.
- A used phone has one WhatsApp button for real photos, battery health and scratches, in one message that names the exact phone. Don't add a second one.

## Which model a product fits

- 13, 13 mini, 13 Pro and 13 Pro Max are four different models. A search that names one shows only what is made for exactly that one.
- Never choose a model for the customer. It is chosen when they searched it, when the link names it (`?v=`), or when there is only one. Otherwise the page says "Choose your model" and nothing goes in the bag. The gift box does the same.
- A sold-out model stays chosen and says so. Never switch to another one.
- "Fits: …" comes only from our own product data, through `js/fit.js`. If the data is missing or doesn't agree with itself, it says "Ask us on WhatsApp". When the owner answers, write the models in `FIX` in that file.
- A search for a model plus a general product (charger, cable, power bank, holder, headphones, speaker, microphone, tripod) shows those under "Not made for one model". Never write that they fit.
- Such a search leaves out the wrong plug: Lightning up to the iPhone 14 and SE, USB-C from the iPhone 15 on. The plug comes from the product's own name, options or description. If our data contradicts itself or doesn't say which built-in cable it has, leave the product out and ask.
- "watch 7", 8, 9 or Ultra without a maker: a Galaxy Watch in Samsung accessories, an Apple Watch in Apple accessories. In the main search it can be either, so show both and never answer "Apple Watch" unless the customer wrote Apple.
- After adding a cable, charger, power bank, microphone or pair of headphones, add its plug, checked by eye, to `test/fixtures/plugs.json`. If the name doesn't say it but the description does, write it in `PLUG` in `js/fit.js`.
- Pens work the same way: "iPad Air 11 pencil" shows them under "Not made for one model", without the pens whose own description rules out an iPad of that name. After adding a pen, write what its description says in `PEN` in `js/fit.js` and in `test/fixtures/pens.json`.
- After adding a case, protector, band or tablet cover, add its models, checked by eye, to `test/fixtures/made-for.json`.

## Reviews

- A review shows only after staff approve it.
- With no approved review, show no stars, rating or count anywhere, including the data Google reads. Invite customers to write the first one.
