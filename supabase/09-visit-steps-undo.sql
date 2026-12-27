-- Undo for 09-visit-steps.sql: only the three old kinds are accepted again. Steps recorded in the meantime are deleted; views, requests and searches stay.
begin;
delete from public.events where kind in ('visit','bag','checkout','order');
alter table public.events drop constraint events_kind_check;
alter table public.events add constraint events_kind_check check (kind = any (array['view','want','miss']));
alter table public.events drop constraint events_visit_check;
alter table public.events drop column visit;
commit;
