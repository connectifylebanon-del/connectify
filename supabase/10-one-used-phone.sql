-- 4. One used phone: the first order staff confirm gets it.
--
-- * Any customer can send an order for a used or open box phone until staff press Confirmed on one of them.
-- * Once an order is confirmed, new orders for that phone are refused, and a second order for it can't be confirmed.
-- * Cancelling (or deleting) the confirmed order makes the phone available again at once.
-- * Brand new phones, accessories, gift boxes without a used phone, trade-ins and all saved orders stay as they are.
-- No table, column, price, stock number or order is changed.
begin;

-- How many of one used or open box phone are in stock. Empty = brand new, or not in the stock list: not covered here.
create or replace function public.used_phone_stock(p_unit text) returns int
language sql stable security definer set search_path = '' as $$
  select case when x->>'qty' ~ '^\d{1,6}$' then (x->>'qty')::int else 0 end
    from public.store_state s, jsonb_array_elements(case when jsonb_typeof(s.data) = 'array' then s.data else '[]'::jsonb end) x
   where s.key = 'units' and x->>'id' = p_unit and x->>'cond' in ('used','likenew','refurb','open','ask')
   limit 1
$$;

create or replace function public.orders_guard_used_phone() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u text; in_stock int; held int; wanted int; sold boolean;
begin
  if new.type <> 'order' then return new; end if;
  if tg_op = 'UPDATE' then
    -- only when staff confirm an order, or deliver one that was never confirmed
    if new.status not in ('confirmed','delivered') or old.status = 'confirmed' or new.status = old.status then return new; end if;
  elsif exists (select 1 from public.orders o where o.code = new.code) then
    return new;   -- the same order sent twice: the table answers that by itself, as today
  end if;

  for u in select distinct i->>'unit' from jsonb_array_elements(new.items) i
            where i->>'kind' = 'phone' and coalesce(i->>'unit','') <> '' order by 1 loop
    in_stock := public.used_phone_stock(u);
    if in_stock is null then continue; end if;
    perform pg_advisory_xact_lock(hashtextextended('used-phone:' || u, 0));   -- two people at the same moment: one waits for the other
    in_stock := coalesce(public.used_phone_stock(u), 0);

    select count(*) into wanted from jsonb_array_elements(new.items) i where i->>'kind' = 'phone' and i->>'unit' = u;
    select count(*) into held from public.orders o, jsonb_array_elements(o.items) i
     where o.type = 'order' and o.status = 'confirmed' and not o.stock_applied and o.code <> new.code
       and i->>'kind' = 'phone' and i->>'unit' = u;

    if tg_op = 'INSERT' then
      if held + wanted > in_stock then
        raise exception 'used phone taken' using errcode = '23P01', detail = u;
      end if;
    else
      if new.stock_applied and not old.stock_applied then in_stock := in_stock + wanted; end if;   -- the admin takes it out of stock first
      select exists (select 1 from public.orders o, jsonb_array_elements(o.items) i
                      where o.type = 'order' and o.status = 'delivered' and o.code <> new.code
                        and i->>'kind' = 'phone' and i->>'unit' = u) into sold;
      if held + wanted > in_stock and (held > 0 or sold) then
        raise exception 'used phone taken' using errcode = '23P01', detail = u;
      end if;
    end if;
  end loop;
  return new;
end $$;

-- The phones a confirmed order holds, so the shop can stop offering them. It gives stock numbers of phones only: no order, name or phone number.
create or replace function public.held_phones() returns setof text
language sql stable security definer set search_path = '' as $$
  select h.unit from (
    select i->>'unit' as unit, count(*) as n
      from public.orders o, jsonb_array_elements(o.items) i
     where o.type = 'order' and o.status = 'confirmed' and not o.stock_applied and i->>'kind' = 'phone' and coalesce(i->>'unit','') <> ''
     group by 1) h
   where h.n >= public.used_phone_stock(h.unit)
$$;

revoke all on function public.used_phone_stock(text) from public, anon, authenticated;
revoke all on function public.orders_guard_used_phone() from public, anon, authenticated;
revoke all on function public.held_phones() from public;
grant execute on function public.held_phones() to anon, authenticated;

drop trigger if exists orders_guard_used_phone on public.orders;
create trigger orders_guard_used_phone before insert or update of status on public.orders
  for each row execute function public.orders_guard_used_phone();

commit;
