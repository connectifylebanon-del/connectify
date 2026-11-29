# Task 4I fixtures (synthetic)

These files are **synthetic**. They are not live competitor responses and were not captured
from any store. Each one copies the *shape* of a public API answer (WooCommerce Store API
`/wp-json/wc/store/v1/products`, Shopify `/search/suggest.json` and `/products/<handle>.js`)
and reproduces a failure category seen in the Gate 4 staging run on 2026-10-31:

| File | Gate 4 category it reproduces |
|---|---|
| `class-search.json` | Class Cellulars: variable parent, one price, variations that differ (`conflicting_variant`) |
| `phonefinity-search.json` | Phonefinity: variable parent with a price range (`variant_price_range`) |
| `phonefinity-variations.json` | Phonefinity: the `?type=variation&parent=` answer for that parent |
| `abedtahan-suggest.json` | Abed Tahan: single-variant phones whose titles state storage, SIM, activation, colour, plus accessories |
| `gadgetlb-suggest.json` | Gadgetlb: ranged products for the right model, another model, and an accessory |
| `gadgetlb-product.json` | Gadgetlb: `/products/<handle>.js` with Colour and Storage options, one variant sold out |
| `bms-suggest.json` | BMS: Samsung listings (BMS sells Samsung only) |

Najem Starcall answered HTTP 403 in Gate 4; the tests simulate that status directly.
Prices, ids, and handles are invented.
