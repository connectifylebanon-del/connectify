-- Follow a visit to an order. Run on the live database on 26 December 2026 with the owner's yes.
-- Undo: 09-visit-steps-undo.sql. Take the website change back first.
-- Before this, only views, requests and failed searches could be recorded. This allows four more kinds and a random code for one visit.
-- The code is made up by the browser for that visit only. It holds no name, phone, address or device.
begin;
alter table public.events add column visit text;
alter table public.events add constraint events_visit_check check (visit is null or visit ~ '^[a-z0-9]{8,24}$');
alter table public.events drop constraint events_kind_check;
alter table public.events add constraint events_kind_check check (kind = any (array['view','want','miss','visit','bag','checkout','order']));
commit;
