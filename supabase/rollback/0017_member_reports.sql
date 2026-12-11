-- Undo migration 0017 (reporting trails, collections and profiles).
-- Deletes reports about trails, collections and profiles (reports about finds are kept).
-- Anything taken down stays private; its owner can make it public again.
begin;
drop trigger if exists trails_notify_taken_down on public.trails;
drop trigger if exists collections_notify_taken_down on public.collections;
drop trigger if exists profiles_notify_taken_down on public.profiles;
drop trigger if exists trails_taken_down on public.trails;
drop trigger if exists collections_taken_down on public.collections;
drop trigger if exists profiles_taken_down on public.profiles;
drop function if exists public.notify_taken_down();
drop policy if exists "Admins see reported trails" on public.trails;
drop function if exists public.guard_taken_down();
alter table public.trails drop column if exists taken_down_at;
alter table public.collections drop column if exists taken_down_at;
alter table public.profiles drop column if exists taken_down_at;

delete from public.reports where subject <> 'discovery';
alter table public.reports drop constraint if exists reports_one_subject;
alter table public.reports drop column if exists trail_id;
alter table public.reports drop column if exists collection_id;
alter table public.reports drop column if exists profile_id;
alter table public.reports drop column if exists subject;
alter table public.reports alter column discovery_id set not null;

-- The report log as migration 0009 had it.
create or replace function public.log_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (coalesce(auth.uid(), new.reporter_id), 'report.' || new.kind, 'discovery', new.discovery_id::text,
              jsonb_build_object('reason', new.reason, 'report', new.id));
  elsif new.status is distinct from old.status then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (coalesce(auth.uid(), new.resolved_by), 'report.' || new.status, 'discovery', new.discovery_id::text,
              jsonb_build_object('from', old.status, 'reason', new.reason, 'report', new.id));
  end if;
  return new;
end $$;
notify pgrst, 'reload schema';
commit;
