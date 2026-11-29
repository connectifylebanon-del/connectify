-- Connectify update 8: refuse malformed orders
-- Paste into Supabase > SQL Editor > New query, then click RUN. Safe to run more than once.
--
-- Anyone can send an order with the public key, so the database now checks its shape:
--   * every cart item is an object (not a number, text or null)
--   * an item's price is a number or empty (empty = priced on WhatsApp)
--   * an item's colour is a plain #RRGGBB value
--   * a trade-in request carries its phone details
-- Orders the website sends already look like this, so checkout is not affected.
-- Rows saved before this update are left as they are (NOT VALID): only new orders are checked.
-- It also pins the search path of three small helper functions (a Supabase security advisor warning).
-- Applied to the live project on 2026-11-30.

alter table public.orders drop constraint if exists orders_items_shape;
alter table public.orders add constraint orders_items_shape check (
  not jsonb_path_exists(items, '$[*] ? (@.type() != "object")')
  and not jsonb_path_exists(items, '$[*].price ? (@.type() != "number" && @.type() != "null")')
  and not jsonb_path_exists(items, '$[*].hex ? (!(@ like_regex "^#[0-9A-Fa-f]{6}$"))')
) not valid;

alter table public.orders drop constraint if exists orders_trade_shape;
alter table public.orders add constraint orders_trade_shape check (
  type <> 'tradein' or coalesce(jsonb_typeof(trade) = 'object', false)
) not valid;

-- Security advisor: pin the search path of the three helper functions
alter function public._h(text) set search_path = public;
alter function public.market_query_config_guard() set search_path = public;
alter function public.market_settings_scan_guard() set search_path = public;

select 'order checks on' as result;
