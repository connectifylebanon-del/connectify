-- Undo for 4: orders are accepted and confirmed exactly as before. No order, price or stock number is changed.
begin;
drop trigger if exists orders_guard_used_phone on public.orders;
drop function if exists public.orders_guard_used_phone();
drop function if exists public.held_phones();
drop function if exists public.used_phone_stock(text);
commit;
