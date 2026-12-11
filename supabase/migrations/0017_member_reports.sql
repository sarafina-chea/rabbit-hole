-- Rabbit Hole, migration 0017: reporting members' own public things (Phase 8 preparation).
--
-- Until now a report was always about a discovery (a find). The spec asks for "reporting
-- everywhere", so members can now also report:
--   * a shared Rabbit Trail (its title and note are a member's words),
--   * a public collection (its title, description and what's in it),
--   * a public profile (name, bio, website, pictures).
-- The founder decides in Studio → Reports, as before. "Take down" makes it private and locks
-- it: its owner can't share it again until the founder puts it back. The owner is told
-- (without saying who reported it). Three different members reporting the same thing hides
-- it until the founder decides, as with finds.
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 23).
-- Undo: supabase/rollback/0017_member_reports.sql.

begin;

-- ---------- 1. what a report can be about ----------
alter table public.reports alter column discovery_id drop not null;
alter table public.reports add column subject text not null default 'discovery'
  check (subject in ('discovery', 'trail', 'collection', 'profile'));
alter table public.reports add column trail_id uuid references public.trails(id) on delete cascade;
alter table public.reports add column collection_id uuid references public.collections(id) on delete cascade;
alter table public.reports add column profile_id uuid references auth.users(id) on delete cascade;
alter table public.reports add constraint reports_one_subject check (
      (subject = 'discovery')  = (discovery_id is not null)
  and (subject = 'trail')      = (trail_id is not null)
  and (subject = 'collection') = (collection_id is not null)
  and (subject = 'profile')    = (profile_id is not null)
  and (subject = 'discovery' or kind = 'report'));          -- copyright notices stay about finds
create index reports_trail_idx on public.reports (trail_id) where trail_id is not null;
create index reports_collection_idx on public.reports (collection_id) where collection_id is not null;
create index reports_profile_idx on public.reports (profile_id) where profile_id is not null;

create or replace function public.log_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tid text := coalesce(new.discovery_id, new.trail_id, new.collection_id, new.profile_id)::text;
        ttype text := case new.subject when 'profile' then 'user' else new.subject end;
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (coalesce(auth.uid(), new.reporter_id), 'report.' || new.kind, ttype, tid,
              jsonb_build_object('reason', new.reason, 'report', new.id));
  elsif new.status is distinct from old.status then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (coalesce(auth.uid(), new.resolved_by), 'report.' || new.status, ttype, tid,
              jsonb_build_object('from', old.status, 'reason', new.reason, 'report', new.id));
  end if;
  return new;
end $$;

-- ---------- 2. taking something down ----------
-- taken_down_at is set by the server (with the secret key) when the founder takes something
-- down, or when three members report it. While it's set, the thing stays private.
alter table public.trails      add column if not exists taken_down_at timestamptz;
alter table public.collections add column if not exists taken_down_at timestamptz;
alter table public.profiles    add column if not exists taken_down_at timestamptz;

create or replace function public.guard_taken_down() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Members can't clear it themselves (the server and admins can).
  if auth.uid() is not null and not public.is_admin() then
    new.taken_down_at := old.taken_down_at;
  end if;
  if new.taken_down_at is not null and new.is_public then
    if old.taken_down_at is not null and not old.is_public then
      raise exception 'This was taken down after a report, so it can’t be made public again. Write to us if you think that’s a mistake.';
    end if;
    new.is_public := false;
  end if;
  return new;
end $$;
create trigger trails_taken_down before update on public.trails
  for each row execute function public.guard_taken_down();
create trigger collections_taken_down before update on public.collections
  for each row execute function public.guard_taken_down();
create trigger profiles_taken_down before update on public.profiles
  for each row execute function public.guard_taken_down();

-- The owner is told when it's taken down and when it's put back (never who reported it).
create or replace function public.notify_taken_down() returns trigger
language plpgsql security definer set search_path = '' as $$
declare who uuid; what text; link text;
begin
  if new.taken_down_at is not distinct from old.taken_down_at then return new; end if;
  if tg_table_name = 'trails' then who := new.owner; what := 'Your trail “' || new.title || '”'; link := '#trails';
  elsif tg_table_name = 'collections' then who := new.owner; what := 'Your collection “' || new.title || '”'; link := '#library';
  else who := new.id; what := 'Your profile'; link := '#settings';
  end if;
  if new.taken_down_at is not null then
    perform public.add_notification(who, 'reviews', what || ' was made private after a report',
      'It’s private while the founder looks at it, or because it broke the community rules. You can still see and edit it.', link);
  else
    perform public.add_notification(who, 'reviews', what || ' can be public again',
      'The founder looked at the report and it’s fine. It’s public again.', link);
  end if;
  return new;
end $$;
create trigger trails_notify_taken_down after update of taken_down_at on public.trails
  for each row execute function public.notify_taken_down();
create trigger collections_notify_taken_down after update of taken_down_at on public.collections
  for each row execute function public.notify_taken_down();
create trigger profiles_notify_taken_down after update of taken_down_at on public.profiles
  for each row execute function public.notify_taken_down();

-- Admins can see a trail only once someone has reported it (trails are otherwise private to
-- their owner, even from admins).
create policy "Admins see reported trails" on public.trails for select
  using (public.is_admin() and exists (select 1 from public.reports r where r.trail_id = trails.id));

-- The server already has full access to reports; it now also needs trails.
grant select, update on public.trails to service_role;
grant select, update on public.collections to service_role;
grant update (is_public, taken_down_at) on public.profiles to service_role;

notify pgrst, 'reload schema';
commit;
