# Automatic competitor scans (staging only, scan only)

Twice a day, staging checks the six competitor stores for the **phones, iPads/tablets and laptops**
Connectify has in stock with a price, and **saves what it finds**. Accessories (cases, glass,
chargers, cables, earbuds, watches, power banks…) are not scanned or compared: the admin and the
server both drop them. Nothing else happens automatically:

| Does | Never does |
| --- | --- |
| Reads public catalog pages of the 6 allow-listed stores | Change a selling price |
| Saves listings to `market_observations`, one row per listing | Turn on automatic pricing or price writes |
| Logs each run in `market_runs` (source `scheduler`) | Touch orders, stock, or the storefront |
| Shows suggestions in Admin → Market → Automatic scans | Run against production (`yxkzjwcmmtiljakttyfh`) |

The owner reviews the suggestions and changes prices by hand, the same as the manual check.

## Safety locks (all have to be open for a scan to run)

1. `market-check` refuses any project except staging (`assertCollectorTarget`).
2. The request must carry the scheduler secret in `x-connectify-market-scheduler`.
3. `market_query_config.enabled = true` **and** `mode = 'scan_only'`.
4. `market_settings.automation_enabled` and `writes_enabled` are both false. The database refuses
   to turn either on while the scheduler is on, and refuses to turn the scheduler on while either is on.
5. `market_scan_tick()` only ever calls the exact staging `market-check` URL, and only staff-less
   database roles can run it (anon and signed-in users cannot).
6. Each run: at most 12 searches, at most 40 outbound requests (every retry counts), 100 seconds.

## Owner steps (staging, once)

Do these in the **staging** project (`akgilfixljswqljmedmg`). Check the reference in the SQL
Editor URL before each step. Stop if it shows `yxkzjwcmmtiljakttyfh`.

1. **Tables.** If `market_query_config` does not exist yet, run `supabase/06-market-pricing.sql` first.
2. **Migration 13.** In the SQL Editor:
   ```sql
   select set_config('connectify.project_ref', 'akgilfixljswqljmedmg', false);
   ```
   then paste and run `supabase/staging/13-scan-only-scheduler.sql`. It is safe to run twice. It
   leaves the scheduler **off**.
3. **Extensions.** Dashboard → Database → Extensions: enable `pg_cron` and `pg_net`.
4. **One secret, in two places.** Make a long random value (at least 32 characters), e.g. from a
   password manager. Do not paste it into chat or commit it.
   - Edge Functions → Secrets: `MARKET_SCHEDULER_SECRET` = that value.
   - SQL Editor (Vault):
     ```sql
     select vault.create_secret('<the value>', 'market_scheduler_secret');
     select vault.create_secret('https://akgilfixljswqljmedmg.supabase.co/functions/v1/market-check', 'market_scan_url');
     ```
5. **Deploy the function.** `npx supabase login`, then `bash supabase/staging/deploy-market-check.sh`.
6. **Scan list.** Open the staging admin → Market → Automatic scans → **Update scan list from stock**.
   This saves the in-stock phones, tablets and laptops as search phrases (no prices). A tablet or
   laptop that is still "Ask for price" is not included until it has a price.
7. **Switch on.**
   ```sql
   update public.market_query_config set enabled = true where id = 1;
   select public.market_scan_tick();   -- should return 'sent'
   ```
8. **Schedule** (01:00 and 13:00 UTC = 3 AM and 3 PM Beirut in winter, 4 AM and 4 PM in summer):
   ```sql
   select cron.schedule('connectify-scan-3am', '5,15,25,35,45,55 1 * * *', 'select public.market_scan_tick()');
   select cron.schedule('connectify-scan-3pm', '5,15,25,35,45,55 13 * * *', 'select public.market_scan_tick()');
   ```
   Each window sends 6 ticks, ten minutes apart. Each tick scans the next `batch_size` searches
   (default 4) and moves the rotation on, so a window covers about 24 searches and the whole
   list comes round every few days. Raise `batch_size` (max 12) to cover it faster.

## Checking it

```sql
select id, status, source, requests, started_at, finished_at, error, queries
from public.market_runs order by id desc limit 12;

select store, count(*) from public.market_observations
where checked_at > now() - interval '1 day' group by store;

select * from cron.job_run_details order by start_time desc limit 12;
```

In the admin, **Automatic scans** shows the last runs and a suggestions table. A store that
blocks us shows as *blocked*; that is expected now and then.

## Turning it off

Any one of these stops it:

```sql
update public.market_query_config set enabled = false where id = 1;   -- pause
select cron.unschedule('connectify-scan-3am');
select cron.unschedule('connectify-scan-3pm');                        -- remove the schedule
```

Removing the `MARKET_SCHEDULER_SECRET` function secret also makes every scheduled call fail closed.

## Production

Not included. Production would need its own approval, the 06 and 13 migrations there, and a
deliberate change to `assertCollectorTarget`. Nothing in this branch runs on production.
