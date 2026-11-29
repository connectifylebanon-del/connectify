# Staging test for `market-quotes` (Task 4H)

This is the read-only competitor check from PR #9. It runs against the staging project
`akgilfixljswqljmedmg` only. Production `yxkzjwcmmtiljakttyfh` is never used.

The function reads public competitor catalogs and answers with observations and simulated
recommendations. It does not write to any table, does not read the service-role key, and does
not change a price, stock count, or order.

Every step below runs on the owner's own computer. Do not paste a key, password, or access token into chat.
Send back only the JSON the scripts print. It contains no keys.

## Gate 0. Before anything

- PR #9 stays a draft. Do not merge it.
- Do not run any SQL file or migration for this test.
- Do not set `MARKET_SCHEDULER_SECRET` or any other function secret.
- Do not deploy `market-check` or any function other than `market-quotes`.
- Use a separate browser profile (or a private window) for the staging dashboard, so no production session is open in it.

## Gate 1. Wake the staging project (owner, in the dashboard)

The staging project is currently inactive.

1. Open the Supabase dashboard and pick the project whose reference is exactly `akgilfixljswqljmedmg`.
   If the reference shown is `yxkzjwcmmtiljakttyfh`, you are in production. Stop.
2. Use **Restore project**, then wait until the dashboard shows the project as healthy.
   If the dashboard says the project can no longer be restored, stop and report it. A new staging
   project would need its own setup (HOSTED.md sections 1–4) and a new approval.
3. Under **Authentication → Users**, confirm both staging users still exist:
   the staff user (its email contains `staging`) and the viewer user.
4. Under **Settings → API Keys**, copy the publishable (or legacy anon) key. Never the secret or service-role key.
5. Under **Settings → JWT Keys**, note whether the project uses the legacy JWT secret or the newer JWT signing keys.
   Report which one. It decides how the platform's JWT check behaves (Gate 4).

## Gate 2. Pre-flight check (read-only, no deploy)

```bash
export STAGING_SUPABASE_URL='https://akgilfixljswqljmedmg.supabase.co'
export STAGING_SUPABASE_PUBLISHABLE_KEY='the staging publishable or anon key'
export STAGING_STAFF_EMAIL='the staging staff email'
export STAGING_STAFF_PASSWORD='the staging staff password'
export STAGING_VIEWER_EMAIL='the staging viewer email'
export STAGING_VIEWER_PASSWORD='the staging viewer password'
node test/staging-quotes-check.mjs --preflight
```

The script refuses to start if any variable mentions the production reference, if the URL is not exactly
the staging URL, if the key is a secret or service-role key, if a service-role variable is set, or if
the staff email does not contain `staging`. It only reads. Expected:

| Check | Expected |
|---|---|
| `projectAwake` | `true` |
| `staffIsStaff` | `true` |
| `viewerIsNotStaff` | `true` |
| `automationOff`, `priceWritesOff`, `schedulerOff` | `true`, each from a successful read of the single configuration row. An unreadable, empty, or partial answer is `false`, never "off" |
| `marketTablesReadable`, `unitsReadable` | `true` |
| `syntheticUnitsOnly` | `true` (every unit note is `staging-synthetic`) |
| `appleUnitInStock` | `true` |
| `functionDeployed` | `false` before Gate 3 (this does not fail the preflight; `readyForRun` stays `false`) |

Stop if any expected value differs.

## Gate 3. Deploy `market-quotes` to staging (only after a separate approval)

```bash
npx supabase login
CONNECTIFY_APPROVED_STAGING_DEPLOY=market-quotes bash supabase/staging/deploy-market-quotes.sh
```

The script deploys only `market-quotes`, only to `akgilfixljswqljmedmg`, with Supabase CLI 2.122.0 and
server-side bundling (`--use-api`). It refuses arguments, refuses any production reference in the
environment, and refuses to run without the approval variable. It keeps the platform JWT check on.

This deploy is also the packaging test. Locally, `deno check` passed on a copy of `supabase/functions`
alone and the function booted under Deno. Supabase's own bundler has not run yet. If the deploy fails,
send back the CLI error. Do not retry with other flags.

Then repeat Gate 2. `functionDeployed` and `readyForRun` must now be `true`.

## Gate 4. Run the read-only function test

```bash
node test/staging-quotes-check.mjs --run
```

It takes about 30 seconds. In order, it:

1. Reads `store_state`, `orders`, market table row counts, and the automation, price-write, and scheduler flags. It refuses to continue unless each flag is confirmed off by a successful read, every market table count is readable, and `market-quotes` is confirmed deployed.
2. Checks authentication, stopping at the first wrong answer: the staff login is `is_staff`, no token gives 401, a malformed token gives 401, a foreign browser origin gives 403, and the viewer (non-staff) gives 403. These probes send an empty body. If any answer is wrong, the run stops with `aborted: "authentication"` and **no competitor request is made**. The viewer login is required for this step.
3. **Apple:** checks `iPhone 17 Pro Max` with the staging units read in step 1.
4. Calls again immediately and classifies the result from timings and the answering instance's id
   (`cooldown.status`): `enforced` (429), `window_expired` (the 20 s window had already run out, so
   not a test), `other_instance` (another function instance answered; the cooldown is held in each
   instance's memory and is not shared), `not_enforced` (same instance, inside the window: a failure),
   or `unverified` (anything it cannot prove, also a failure). It never reports `enforced` without a 429.
5. Waits 22 seconds, then **Samsung:** checks `Galaxy S26 Ultra` with one request-only test row. That row is sent to the function and never written anywhere.
6. Reads everything from step 1 again and fails if a price, stock count, catalog entry, order, or market table row count changed, or if automation or the scheduler turned on.

Pass criteria, from the printed JSON:

| Item | Pass |
|---|---|
| `ok` | `true`, `problems` empty |
| `auth` | `noToken 401`, `malformed 401`, `foreignOrigin 403`, `viewer 403` |
| `runs[].requests` | 12 or fewer, equal to the sum of the per-store requests |
| Apple `stores` | BMS `skipped`; the other five stores each `checked`, `blocked`, `failed`, or `not_reached` with a reason |
| Samsung `stores` | BMS not `skipped` |
| `exactMatches` | each one names a store, an observed price, and a listing URL for that exact model, storage, colour, and SIM |
| `unchanged` | `true` |

A `blocked` store (for example a challenge page) is a valid result. It is reported, not hidden.

If the staff calls answer 401 while `preflight` showed `staffIsStaff: true`, the platform JWT check is
rejecting the user token (likely with the newer JWT signing keys). Stop and report it. Switching the
function to `--no-verify-jwt` (the function still checks `is_staff` itself) needs its own approval.

## What the results can and cannot show

Updated for Task 4I. The Task 4I re-test is a separate plan: `TASK-4I-VERIFICATION.md`.

- **WooCommerce stores (Class Cellulars, Najem Starcall, Phonefinity):** each store gets one Store API search.
  A variable product arrives as one price or price range for the whole product, so it is marked
  `variant_price_range`, `needs_variant`, or `conflicting_variant` and can never be an exact match.
  **Phonefinity only:** if a search answer lists a variable product of the exact model being checked, the
  check may read that product's variations (`?type=variation&parent=<id>&per_page=20&page=1`). The id must
  come from Phonefinity's own search answer in the same check. That gives each variation its own price,
  stock, colour, and storage. Class Cellulars answered that read with an HTML challenge before, and Najem
  answers 403, so neither is sent one.
- **Shopify stores (Abed Tahan, Gadgetlb, BMS):** one suggest search per store. A `/products/<handle>.js`
  read goes only to listings that state the exact model being checked, and only when the suggestion hides the
  variant (a price range, or no colour or storage in the title). Accessories and other models get no read.
- A store that answers 401, 403, 429, a redirect, or a non-catalog page is reported as blocked after one
  request. It is not retried.
- Missing facts (warranty, provider, activation, region, SIM, condition) are never guessed. A listing that does
  not state them cannot become an exact match. The answer now also lists, per product, the closest listings in
  three tiers (exact verified, possible match for manual review, rejected), with what is missing on each side.
  A possible match's price is unverified market information and never produces a recommended price.
- The staging preview (`market/staging-preview.mjs`) is read-only by design and refuses the manual check
  button. The admin screen for the manual check is covered by the local browser tests instead
  (`test/manual-quotes-admin.test.mjs`).

## After the test

- Leave the function deployed on staging or delete it from the staging dashboard. Either way, production is untouched.
- Send back the JSON from Gate 2 (twice) and Gate 4.
- Merging PR #9 and any production deploy are separate decisions.
