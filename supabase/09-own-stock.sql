-- Connectify update 9: our own shop stock (staff only, never shown to customers)
-- Paste into Supabase > SQL Editor > New query, then click RUN. Safe to run more than once.
--
-- One row = one thing we have on the shelf in the shop (a case, a protector, a cable...),
-- taken from the "Stock - Acc" Excel sheet. The website's storefront never reads this table:
--   * customers (the public key) cannot read, add, change or delete anything here
--   * only signed-in staff (the public.staff list, via is_staff()) can see and edit it
-- Price, quantity and photo start empty: the owner fills them in later from Admin > Our stock.
-- The rows themselves are loaded by 09-own-stock-seed.sql.
-- Applied to the live project on 2026-12-18 (495 rows loaded and checked against the Excel sheet).

create table if not exists public.own_stock (
  id          bigint generated always as identity primary key,
  category    text not null check (char_length(category) between 1 and 40),
  name        text not null check (char_length(name) between 1 and 160),
  brand       text check (brand is null or char_length(brand) <= 60),
  variation   text check (variation is null or char_length(variation) <= 160),
  device      text check (device is null or char_length(device) <= 80),  -- phone/tablet/watch it fits, read from the name
  in_stock    boolean not null default true,                              -- in stock, ready in-store
  qty         integer check (qty is null or qty >= 0),                    -- empty = not counted yet
  price       numeric(10,2) check (price is null or price >= 0),          -- empty = price not set yet
  photo       text check (photo is null or char_length(photo) <= 500),    -- empty = photo not added yet
  note        text check (note is null or char_length(note) <= 300),
  src_row     integer,                                                    -- row number in the Excel sheet
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists own_stock_category_idx on public.own_stock (category);
create index if not exists own_stock_device_idx on public.own_stock (device);

create or replace function public.own_stock_touch() returns trigger
language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists own_stock_touch on public.own_stock;
create trigger own_stock_touch before update on public.own_stock
  for each row execute function public.own_stock_touch();

alter table public.own_stock enable row level security;
revoke all on public.own_stock from public, anon;
grant select, insert, update, delete on public.own_stock to authenticated;

drop policy if exists "staff read own stock"   on public.own_stock;
drop policy if exists "staff add own stock"    on public.own_stock;
drop policy if exists "staff change own stock" on public.own_stock;
drop policy if exists "staff remove own stock" on public.own_stock;
create policy "staff read own stock"   on public.own_stock for select to authenticated using (is_staff());
create policy "staff add own stock"    on public.own_stock for insert to authenticated with check (is_staff());
create policy "staff change own stock" on public.own_stock for update to authenticated using (is_staff()) with check (is_staff());
create policy "staff remove own stock" on public.own_stock for delete to authenticated using (is_staff());

select 'own stock table ready' as result;
