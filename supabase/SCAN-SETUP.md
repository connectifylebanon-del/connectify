# Automatic competitor scans on the live store (scan only)

Owner decision (Nov 2026): run the twice-a-day competitor scan on the **live** project
`yxkzjwcmmtiljakttyfh`, skipping staging. It is **scan only**:

| Does | Never does |
| --- | --- |
| Reads public catalog pages of the 6 allow-listed stores | Change a selling price |
| Checks in-stock **phones, iPads/tablets and laptops** that have a price | Scan cases, chargers, cables, earbuds, watches or other accessories |
| Saves listings to `market_observations`, logs runs in `market_runs` | Touch orders, stock, the storefront or checkout |
| Shows suggested prices in Admin → Market → Automatic scans | Install price writing (Apply stays unavailable on this database) |

The owner reads the suggestions and changes prices the normal way in the admin.

## Safety locks

1. `market-check` runs only on the two Connectify projects (`assertScanTarget`).
2. Scheduled calls must carry the scheduler secret (compared in full). Other calls need a signed-in staff user.
3. `market_query_config.enabled = true` and `mode = 'scan_only'`.
4. Automatic pricing and price writes stay off. The database refuses to turn them on while the
   scheduler is on, and refuses to turn the scheduler on while either is on.
5. `market_scan_tick()` only ever calls `https://yxkzjwcmmtiljakttyfh.supabase.co/functions/v1/market-check`,
   and neither visitors nor signed-in users can run it.
6. Each run: at most 12 searches, 40 outbound requests (every retry counts) and 100 seconds.

## Owner steps (once, about 15 minutes)

Open the Supabase dashboard and pick the project whose reference is **`yxkzjwcmmtiljakttyfh`**
(Settings → General → Project ID). That is the live store.

### 1. Tables (SQL Editor)
Paste and run `supabase/06-market-pricing.sql`. It creates the market tables only.

### 2. Scan-only scheduler (SQL Editor, same tab)
Run this line first:
```sql
select set_config('connectify.project_ref', 'yxkzjwcmmtiljakttyfh', false);
```
Then paste and run `supabase/07-scan-only-scheduler.sql`. It is safe to run twice and leaves the scheduler **off**.

### 3. Extensions
Database → Extensions (or Integrations → Cron): enable **pg_cron** and **pg_net**.

### 4. One secret, in two places
Make a long random value (at least 32 characters). In PowerShell:
```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 48 | ForEach-Object {[char]$_})
```
Copy it. Do not paste it into chat or commit it.
- Edge Functions → Secrets → add `MARKET_SCHEDULER_SECRET` = that value.
- SQL Editor:
  ```sql
  select vault.create_secret('<the value>', 'market_scheduler_secret');
  select vault.create_secret('https://yxkzjwcmmtiljakttyfh.supabase.co/functions/v1/market-check', 'market_scan_url');
  ```

### 5. Deploy the scan function (PowerShell, in the Connectify repo folder)
```powershell
git pull
npx supabase@2.122.0 login
powershell -ExecutionPolicy Bypass -File supabase\deploy-market-check-production.ps1
```

### 6. Scan list (live admin)
Open https://connectifystore.vercel.app/#admin, sign in, go to Market → **Automatic scans** →
**Update scan list from current stock**. It saves search phrases only (no prices). Tablets and
laptops still on "Ask for price" are left out until they have a price.

### 7. Switch on and test right away (SQL Editor)
```sql
-- 4 searches per tick x 6 stores = 24 requests, inside the per-tick budget, so every store is checked.
update public.market_query_config set enabled = true, batch_size = 4, max_requests = 24 where id = 1;
select public.market_scan_tick();   -- should answer: sent
```
Wait about 2 minutes, then:
```sql
select to_char(started_at at time zone 'Asia/Beirut', 'Mon DD HH12:MI AM') as started, status, source, requests, error
from public.market_runs order by started_at desc limit 5;

select status_code, left(content::text, 200) from net._http_response order by id desc limit 3;
```
A new `scheduler` run with status `ok` and a request count means it works.
| `market_scan_tick()` answers | Meaning |
| --- | --- |
| `sent` | Working |
| `scheduler off` | Step 7's update was not run |
| `pg_net not installed` | Step 3 |
| `not configured` | Vault secret missing or shorter than 32 characters (step 4) |
| `refusing url` | `market_scan_url` is not exactly the live market-check URL |

If `net._http_response` shows 401 or 403: the function secret and the Vault secret differ, or the
function was deployed without the script in step 5.

### 8. Schedule (SQL Editor)
```sql
select cron.schedule('connectify-scan-3am', '5,15,25,35,45,55 1 * * *', 'select public.market_scan_tick()');
select cron.schedule('connectify-scan-3pm', '5,15,25,35,45,55 13 * * *', 'select public.market_scan_tick()');
```
01:00 and 13:00 UTC are **3 AM and 3 PM** in Beirut in winter (4 AM and 4 PM in summer). Each window
sends 6 ticks, ten minutes apart, 4 searches each: about 24 searches per window, enough to cover
every in-stock phone, tablet and laptop each time while the list stays under ~24 items.

## Every morning
Admin → Market → **Automatic scans**: last runs (time, ok/failed, request count), the latest
saved listings, and suggested prices. A store marked *blocked* now and then is normal.

## Turning it off
Any one of these stops it:
```sql
update public.market_query_config set enabled = false where id = 1;   -- pause
select cron.unschedule('connectify-scan-3am');
select cron.unschedule('connectify-scan-3pm');                        -- remove the schedule
```
Deleting the `MARKET_SCHEDULER_SECRET` function secret also makes every scheduled call fail closed.
