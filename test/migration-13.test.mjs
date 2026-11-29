/* Scan-only scheduler migrations on throwaway LOCAL Postgres databases: the staging file
   (supabase/staging/13) and the production file (supabase/07). Never touches hosted projects. pg_net, Vault and pg_cron are stood in by tiny local stubs
   (net.http_post records the call instead of sending it). */
import {ROOT} from "./env.mjs";
import {describe, test, before, after} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";

const psql = "/usr/lib/postgresql/16/bin/psql";
const schema = ROOT + "/supabase/06-market-pricing.sql";
const STAGING = "akgilfixljswqljmedmg";
const PRODUCTION = "yxkzjwcmmtiljakttyfh";
const secret = "s".repeat(48);
const TARGETS = [
  {label: "staging", db: "connectify_migration_13", migration: ROOT + "/supabase/staging/13-scan-only-scheduler.sql", ref: STAGING, other: PRODUCTION},
  {label: "production", db: "connectify_migration_07", migration: ROOT + "/supabase/07-scan-only-scheduler.sql", ref: PRODUCTION, other: STAGING}
];
let db, migration, staging, production, goodUrl;

function sql(args, input, database = db) {
  return execFileSync("sudo", ["-u", "postgres", psql, "-d", database, "-v", "ON_ERROR_STOP=1", "-A", "-t", "-q", ...args], {encoding: "utf8", input}).trim();
}
function run(text) {
  return sql(["-c", text]);
}
function withRef(ref) {
  return ["-c", "select set_config('connectify.project_ref', '" + ref + "', false)", "-f", migration];
}
function expectError(args, pattern) {
  try {
    sql(args);
  } catch (error) {
    const detail = String(error.stderr || error.stdout || error.message);
    assert.match(detail, pattern, detail);
    return;
  }
  assert.fail("expected an error matching " + pattern);
}

const fixture = () => `
do $$ begin
  if current_database() <> '${db}' then raise exception 'refusing outside ${db}'; end if;
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create table if not exists public.staff (user_id uuid primary key);
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public
  as $f$ select exists (select 1 from public.staff where user_id = auth.uid()) $f$;
create table if not exists public.store_state (key text primary key, data jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.orders (id bigserial primary key, code text unique, status text, stock_applied boolean default false, items jsonb default '[]');
grant usage on schema public to anon, authenticated;
`;

const STUBS = `
create schema if not exists net;
create table if not exists net.sent (url text, body jsonb, headers jsonb, timeout_ms int);
create or replace function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb, headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000)
returns bigint language plpgsql as $f$ begin insert into net.sent values (url, body, headers, timeout_milliseconds); return 1; end $f$;
create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text primary key, decrypted_secret text);
`;

for (const target of TARGETS) describe("scan-only scheduler migration (" + target.label + ")", () => {
before(() => {
  db = target.db; migration = target.migration; staging = target.ref; production = target.other;
  goodUrl = "https://" + target.ref + ".supabase.co/functions/v1/market-check";
  sql(["-c", "drop database if exists " + db], null, "postgres");
  sql(["-c", "create database " + db], null, "postgres");
  sql([], fixture());
  sql(["-f", schema]);
});

after(() => {
  try { sql(["-c", "drop database if exists " + db], null, "postgres"); } catch {}
});

test("refuses without the project confirmation, and refuses the other project", () => {
  expectError(["-f", migration], /refusing to install the scan-only scheduler: set connectify.project_ref/);
  expectError(withRef(production), /refusing to install the scan-only scheduler/);
  assert.equal(run("select count(*) from information_schema.columns where table_name = 'market_query_config' and column_name = 'mode'"), "0", "nothing changed");
});

test("refuses while automatic pricing or price writes are on", () => {
  run("update public.market_settings set writes_enabled = true where id = 1");
  expectError(withRef(staging), /automatic pricing or price writes are on/);
  run("update public.market_settings set writes_enabled = false where id = 1");
});

test("installs, twice, and leaves the scheduler off", () => {
  sql(withRef(staging));
  sql(withRef(staging));
  assert.equal(run("select enabled::text || ',' || mode || ',' || batch_size from public.market_query_config where id = 1"), "false,scan_only,8");
  assert.equal(run("select column_default from information_schema.columns where table_name = 'market_query_config' and column_name = 'batch_size'"), "4");
  assert.equal(run("select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_name = 'market_runs' and column_name in ('source','requests','queries')"), "queries,requests,source");
  assert.equal(run("select count(*) from public.store_state") + run("select count(*) from public.orders"), "00", "no store data written");
});

test("the scheduler switch turns on only in scan-only mode while automatic pricing is off", () => {
  expectError(["-c", "update public.market_query_config set mode = 'auto' where id = 1"], /market_query_config_scan_only/);
  run("update public.market_settings set automation_enabled = true where id = 1");
  expectError(["-c", "update public.market_query_config set enabled = true where id = 1"], /scheduler stays off while automatic pricing or price writes are on/);
  run("update public.market_settings set automation_enabled = false where id = 1");
  run("update public.market_query_config set enabled = true where id = 1");
  assert.equal(run("select enabled from public.market_query_config where id = 1"), "t");
  expectError(["-c", "update public.market_settings set automation_enabled = true where id = 1"], /automatic pricing stays off while the scan-only scheduler is on/);
  expectError(["-c", "update public.market_settings set writes_enabled = true where id = 1"], /automatic pricing stays off while the scan-only scheduler is on/);
  run("update public.market_settings set min_margin_pct = 3 where id = 1");
  assert.equal(run("select min_margin_pct from public.market_settings where id = 1"), "3", "other settings still save");
  expectError(["-c", "insert into public.market_runs (status, source) values ('ok', 'robot')"], /market_runs_source_known/);
});

test("the tick sends nothing until pg_net, Vault, a long secret and the exact project URL are all there", () => {
  run("update public.market_query_config set enabled = false where id = 1");
  assert.equal(run("select public.market_scan_tick()"), "scheduler off");
  run("update public.market_query_config set enabled = true where id = 1");
  assert.equal(run("select public.market_scan_tick()"), "pg_net not installed");
  sql([], STUBS);
  assert.equal(run("select public.market_scan_tick()"), "not configured");
  run("insert into vault.decrypted_secrets values ('market_scheduler_secret', 'short'), ('market_scan_url', '" + goodUrl + "')");
  assert.equal(run("select public.market_scan_tick()"), "not configured", "a short secret is refused");
  run("update vault.decrypted_secrets set decrypted_secret = '" + secret + "' where name = 'market_scheduler_secret'");
  for (const bad of ["https://" + production + ".supabase.co/functions/v1/market-check", "https://evil.example/functions/v1/market-check", goodUrl + "?x=1", goodUrl.replace("market-check", "market-quotes")]) {
    run("update vault.decrypted_secrets set decrypted_secret = '" + bad + "' where name = 'market_scan_url'");
    assert.equal(run("select public.market_scan_tick()"), "refusing url", bad);
  }
  assert.equal(run("select count(*) from net.sent"), "0");
  run("update vault.decrypted_secrets set decrypted_secret = '" + goodUrl + "' where name = 'market_scan_url'");
  assert.equal(run("select public.market_scan_tick()"), "sent");
  assert.equal(run("select url || '|' || (headers->>'x-connectify-market-scheduler' = '" + secret + "')::text || '|' || timeout_ms from net.sent"), goodUrl + "|true|150000");
  assert.equal(run("select body::text from net.sent"), "{}");
});

test("only the database itself can run the tick", () => {
  for (const role of ["anon", "authenticated"]) {
    assert.equal(run("select has_function_privilege('" + role + "', 'public.market_scan_tick()', 'execute')"), "f", role);
  }
  assert.equal(run("select has_function_privilege('public', 'public.market_scan_tick()', 'execute')".replace("'public'", "'anon'")), "f");
});
});
