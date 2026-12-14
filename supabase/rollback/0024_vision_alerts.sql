-- Undo migration 0024 (picture recognition alerts). Deletes the "site" notifications.
begin;
drop table if exists public.ai_alerts;
delete from public.notifications where kind = 'site';
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('reviews', 'edits', 'impact', 'recognition'));
commit;
