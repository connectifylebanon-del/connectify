-- Scan-only scheduler for the competitor check (twice a day). PRODUCTION (live store).
-- Owner decision (Nov 2026): run the scan-only scheduler on the live project, skipping staging.
-- Same logic as supabase/staging/13-scan-only-scheduler.sql, pinned to the live project instead.
-- This script cannot read the hosted Supabase project id.
-- In the SQL Editor, read the project reference yourself.
-- If it is akgilfixljswqljmedmg, that is staging: use the staging file instead.
-- If it is yxkzjwcmmtiljakttyfh, run this in the same SQL Editor session before pasting this file:
--   select set_config('connectify.project_ref', 'yxkzjwcmmtiljakttyfh', false);
-- That setting is your confirmation of the editor. It is not proof of which database this is.
-- Install this only after supabase/06-market-pricing.sql.
--
-- What it changes:
--   * market_query_config gets a mode column that can only be 'scan_only'. The scheduler switch
--     (enabled) may now be turned on, but only in scan-only mode and only while automatic pricing
--     and price writes are both off. Turning automatic pricing or price writes on is refused while
--     the scheduler is on. "Scan only" means: save competitor observations, never change a price.
--   * market_runs gets source / requests / queries columns so the admin can show what each run did.
--   * public.market_scan_tick() calls market-check with the scheduler secret. It reads the secret
--     and the function URL from Supabase Vault, does nothing while the scheduler is off, and only
--     ever calls the live project's market-check URL.
-- What it does NOT do:
--   * It does not turn the scheduler on, does not create a cron job, and does not store a secret.
--     Those are separate owner steps (see supabase/SCAN-SETUP.md).
--   * It does not change store_state, prices, stock, orders, decisions, or audit rows.
--   * It does not install price writing: Apply stays unavailable on this database.

do $migration$
declare
  project_ref text := current_setting('connectify.project_ref', true);
begin
  if project_ref is distinct from 'yxkzjwcmmtiljakttyfh' then
    raise exception 'refusing to install the scan-only scheduler: set connectify.project_ref to yxkzjwcmmtiljakttyfh in this session only after the SQL Editor shows that reference. This script cannot read the hosted project id. Use the staging file if the editor shows akgilfixljswqljmedmg.';
  end if;
  if to_regclass('public.market_settings') is null
     or to_regclass('public.market_query_config') is null
     or to_regclass('public.market_runs') is null
     or to_regclass('public.market_observations') is null then
    raise exception 'refusing to install the scan-only scheduler: install supabase/06-market-pricing.sql first';
  end if;
  if exists (select 1 from public.market_settings where automation_enabled is true or writes_enabled is true) then
    raise exception 'refusing to install the scan-only scheduler: automatic pricing or price writes are on';
  end if;
end
$migration$;

alter table public.market_query_config add column if not exists mode text not null default 'scan_only';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'market_query_config_scan_only') then
    alter table public.market_query_config add constraint market_query_config_scan_only check (mode = 'scan_only');
  end if;
end $$;
alter table public.market_query_config alter column batch_size set default 4;

alter table public.market_runs add column if not exists source text not null default 'staff';
alter table public.market_runs add column if not exists requests int;
alter table public.market_runs add column if not exists queries jsonb;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'market_runs_source_known') then
    alter table public.market_runs add constraint market_runs_source_known check (source in ('staff', 'scheduler'));
  end if;
end $$;

-- The scheduler may run only in scan-only mode, and only while automatic pricing is off.
create or replace function public.market_query_config_guard()
returns trigger
language plpgsql
as $$
declare
  settings record;
begin
  if new.enabled is true then
    if new.mode is distinct from 'scan_only' then
      raise exception 'scheduler may only run in scan-only mode';
    end if;
    select automation_enabled, writes_enabled into settings from public.market_settings where id = 1;
    if not found or settings.automation_enabled is not false or settings.writes_enabled is not false then
      raise exception 'scheduler stays off while automatic pricing or price writes are on';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists market_query_config_guard on public.market_query_config;
create trigger market_query_config_guard
  before insert or update on public.market_query_config
  for each row execute function public.market_query_config_guard();

-- The other direction: automatic pricing and price writes cannot be turned on while the scheduler runs.
create or replace function public.market_settings_scan_guard()
returns trigger
language plpgsql
as $$
begin
  if (new.automation_enabled is true or new.writes_enabled is true)
     and exists (select 1 from public.market_query_config where id = 1 and enabled is true) then
    raise exception 'automatic pricing stays off while the scan-only scheduler is on';
  end if;
  return new;
end;
$$;
drop trigger if exists market_settings_scan_guard on public.market_settings;
create trigger market_settings_scan_guard
  before insert or update on public.market_settings
  for each row execute function public.market_settings_scan_guard();

-- Called by cron. Sends one scheduler request to the live market-check, or nothing.
create or replace function public.market_scan_tick()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg record;
  secret text;
  target text;
begin
  select enabled, mode into cfg from public.market_query_config where id = 1;
  if not found or cfg.enabled is not true or cfg.mode is distinct from 'scan_only' then
    return 'scheduler off';
  end if;
  if to_regproc('net.http_post') is null then
    return 'pg_net not installed';
  end if;
  if to_regclass('vault.decrypted_secrets') is null then
    return 'vault not available';
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into secret using 'market_scheduler_secret';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1 limit 1' into target using 'market_scan_url';
  if secret is null or length(secret) < 32 or target is null then
    return 'not configured';
  end if;
  if target is distinct from 'https://yxkzjwcmmtiljakttyfh.supabase.co/functions/v1/market-check' then
    return 'refusing url';
  end if;
  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := jsonb_build_object(''content-type'', ''application/json'', ''x-connectify-market-scheduler'', $2), timeout_milliseconds := 150000)'
    using target, secret;
  return 'sent';
end;
$$;
revoke all on function public.market_scan_tick() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function public.market_scan_tick() from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke all on function public.market_scan_tick() from authenticated'; end if;
end $$;

-- Schedule (owner step, NOT run by this file). Twice a day, in small batches:
--   select cron.schedule('connectify-scan-3am', '5,15,25,35,45,55 1 * * *', 'select public.market_scan_tick()');
--   select cron.schedule('connectify-scan-3pm', '5,15,25,35,45,55 13 * * *', 'select public.market_scan_tick()');
-- 01:xx and 13:xx UTC are 3 AM and 3 PM in Beirut in winter (UTC+2), 4 AM and 4 PM in summer (UTC+3).
