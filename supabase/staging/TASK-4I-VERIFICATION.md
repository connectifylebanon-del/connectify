# Task 4I staging verification plan (not executed)

**Status: prepared only. Nothing in this file has been run.** Each step marked *approval* needs the owner's
explicit go-ahead in chat first. Staging project `akgilfixljswqljmedmg` only. Production
`yxkzjwcmmtiljakttyfh`, production Vercel, `market-check`, migrations, secrets, and PR #9's merge state
are not touched.

## What changed since Gate 4

- Phonefinity: one guarded variation read for the exact model (parent id from its own search answer).
- Shopify: `.js` reads only for listings of the exact model; accessories and other models get none.
- Blocked stores (403, 401, 429, redirects, challenge pages) are not retried, so Najem uses 1 request, not 2.
- Model identity: "S25 FE", "Fold8 Ultra", "iPhone 17 Air", "Samsung S26 Ultra" (no "Galaxy"), and
  "iPhone 17 e-SIM" are no longer confused with other models. Grey/gray and hyphenated colours compare
  equal; "Navy Blue" is no longer read as "Blue".
- New `candidates` list in the answer and new per-store counts (`listings`, `exact`, `review`,
  `ambiguous`, `otherModels`, `accessories`).

## Safety corrections in the check script (after commit 534e599)

- Any wrong auth answer stops the run before a single competitor request (`aborted: "authentication"`).
  The auth probes carry no model query. The staging viewer login is now required for `--run`.
- Automation, price writes, and the scheduler count as off only when a successful read of their single
  configuration row says `false`. Unreadable, empty, or partial answers fail. Unreadable market tables fail.
- `--run` refuses unless `market-quotes` is confirmed deployed. The preflight still accepts
  `functionDeployed: false` before the deploy and reports `readyForRun: false`.
- The Task 4I review list is required and schema-checked. The function holds back any recommendation
  that has no exact verified candidate.

## Live follow-up (after the first Task 4I staging run)

- **Accessory false positive** (`Torras Ostand Q3 Air for Samsung S26 Ultra`, Gadgetlb, $59): a listing
  made *for* a phone ("for Samsung S26 Ultra", "compatible with …", "fits …") is now an accessory.
- **Cooldown 200**: the window used to start when a check arrived. A scan of 20 s or more used up its own
  window, so the immediate repeat could run. It now restarts when a check ends, and a running check holds
  a bounded lease. Answers report the instance id and run time, so the script can tell "window expired"
  and "another instance" from a real failure. The first run's 200 cannot be classified after the
  fact: that version reported neither timing nor instance.
- **Known limit:** the cooldown is held in each function instance's memory. Supabase may answer from
  several instances, and a shared cooldown would need shared storage (a database table or key-value
  store), which this read-only function does not use. That needs a separate design and approval.

## Step 0. Local (no approval needed, no network)

On the commit to be deployed:

```bash
pg_ctlcluster 16 main start          # only for the database tests
NODE_PATH=$(npm root -g) node --test test/*.test.mjs
pg_ctlcluster 16 main stop
```

Expected: every test passes. `deno check` of `supabase/functions/market-quotes/index.ts` on a copy of
`supabase/functions` passes.

## Step 1. Pre-flight (read-only)

Same as Gate 2 in `MARKET-QUOTES.md`, with the same environment variables:

```bash
node test/staging-quotes-check.mjs --preflight
```

Expected: `projectAwake`, `staffIsStaff`, `viewerIsNotStaff`, `automationOff`, `priceWritesOff`, `schedulerOff`,
`marketTablesReadable`, `unitsReadable`, `syntheticUnitsOnly`, `appleUnitInStock` all `true`, and
`safetyState` showing `off` for all three flags. `functionDeployed` is `true` (still the Task 4H version), so
`readyForRun` is `true`. Stop if anything differs. A safety flag that cannot be read now counts as not off.

## Step 2. Redeploy `market-quotes` to staging (*approval*)

```bash
npx supabase login
CONNECTIFY_APPROVED_STAGING_DEPLOY=market-quotes bash supabase/staging/deploy-market-quotes.sh
```

Same script as Gate 3: only `market-quotes`, only staging, CLI 2.122.0, `--use-api`, JWT check on. The bundle
now also contains `_shared/market-candidates.mjs`. If the deploy fails, send back the CLI error and stop.

## Step 3. Read-only function test (*approval*)

```bash
node test/staging-quotes-check.mjs --run
```

Pass criteria from the printed JSON:

| Item | Pass |
|---|---|
| `ok` / `problems` | `true` / empty. The run fails if the answer has no Task 4I review list (a Task 4H function still deployed), if the list fails the schema check, if a review candidate carries price advice, or if a product has a recommendation without an exact verified match |
| `aborted` | absent. If present (`"authentication"`), `competitorChecks` is `0` and no competitor was contacted |
| `auth` | `staffIsStaff true`, 401 / 401 / 403 / 403 |
| `competitorChecks` | `2` |
| `cooldown.status` | `enforced` expected; `other_instance` is a pass with the known limit noted below; `not_enforced` or `unverified` fails. `firstScanMs`, `firstFunctionMs`, and `windowElapsedAtRepeatMs` show the timing |
| `runs[].requests` | 12 or fewer, equal to the sum of per-store requests |
| Najem Starcall | `blocked`, `HTTP 403`, **1 request** |
| Class Cellulars | 1 request; no variation read |
| Phonefinity | at most 3 requests (1 search + up to 2 variation reads) |
| Shopify stores | no `.js` read for an accessory or another model (compare `requests` with `listings`) |
| BMS | `skipped` for Apple, not skipped for Samsung |
| `reviewList` | present for each product; `outcome` is `exact`, `review`, or `none` |
| `exactMatches` | may be empty. If not, each names a store, a price, and a product link for that exact model, storage, colour, and SIM |
| `unchanged` | `true` |

**Zero exact matches is a pass.** It is the expected result while staging units carry no verified warranty,
region, or activation facts, and competitor listings do not state them.

## Step 4. Admin screen

Not run on staging. The function only accepts the production origin, and allowing a preview origin
would need the `MARKET_QUOTES_ALLOWED_ORIGINS` secret (a separate approval). The screen is covered by the local
browser tests (`test/manual-quotes-admin.test.mjs`), including the phone-width layout.

## Send back

The JSON from Step 1 and Step 3. It contains no keys.

## Roll back (if needed, *approval*)

Delete `market-quotes` from the staging dashboard, or redeploy commit `ffbad78` with the same script.
Production is unaffected either way.
