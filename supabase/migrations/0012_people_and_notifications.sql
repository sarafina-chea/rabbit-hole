-- Migration 0012: following contributors, recognition, and notifications (Phase 6, first part).
--
-- * Follow people: members can follow contributors with a public profile. Private: nobody
--   sees who follows them, and there are no follower counts (the spec).
-- * Recognition: the founder awards "founding contributor" (once per person) and "featured
--   contributor" for an aesthetic, always with a short public reason. Chosen by a person for
--   quality, never automatically.
-- * Notifications: real events only. A post goes live, is sent back or taken down; a suggested
--   edit is accepted or declined; recognition; and once a day per post, how many people
--   saved or reacted to it (never who). Members choose which kinds they get.
-- Undo: supabase/rollback/0012_people_and_notifications.sql
begin;

-- ---------- 1. following contributors ----------
create table public.member_follows (
  follower   uuid not null references auth.users(id) on delete cascade,
  followee   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index member_follows_followee_idx on public.member_follows (followee);

create or replace function public.enforce_member_follow_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.member_follows where follower = new.follower) >= 1000 then
    raise exception 'You can follow up to 1,000 people';
  end if;
  return new;
end $$;
create trigger member_follows_limit before insert on public.member_follows
  for each row execute function public.enforce_member_follow_limit();

alter table public.member_follows enable row level security;
create policy "See who you follow" on public.member_follows for select using (follower = auth.uid());
create policy "Follow people with a public profile" on public.member_follows for insert
  with check (follower = auth.uid()
              and exists (select 1 from public.profiles p where p.id = followee and p.is_public and p.username is not null));
create policy "Stop following" on public.member_follows for delete using (follower = auth.uid());
revoke all on public.member_follows from anon, authenticated;
grant select, insert, delete on public.member_follows to authenticated;
grant select on public.member_follows to service_role;
revoke execute on function public.enforce_member_follow_limit() from public, anon, authenticated;

-- ---------- 2. recognition ----------
create table public.recognitions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users(id) on delete cascade,
  kind            text not null check (kind in ('founding', 'featured')),
  aesthetic       text check (aesthetic ~ '^[a-z0-9-]{1,120}$'),
  aesthetic_title text check (char_length(aesthetic_title) between 1 and 200 and aesthetic_title !~ '[[:cntrl:]]'),
  reason          text not null check (char_length(btrim(reason)) between 5 and 300),   -- shown publicly
  awarded_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  check ((kind = 'featured') = (aesthetic is not null and aesthetic_title is not null))
);
create unique index recognitions_one_founding on public.recognitions (user_id) where kind = 'founding';
create unique index recognitions_one_feature on public.recognitions (user_id, aesthetic) where kind = 'featured';
create index recognitions_aesthetic_idx on public.recognitions (aesthetic) where kind = 'featured';

create or replace function public.log_recognition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.recognitions;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'recognition.' || case when tg_op = 'DELETE' then 'removed' else 'awarded' end, 'user', r.user_id::text,
            jsonb_build_object('kind', r.kind, 'aesthetic', r.aesthetic, 'reason', left(r.reason, 120)));
  return r;
end $$;
create trigger recognitions_logged after insert or delete on public.recognitions
  for each row execute function public.log_recognition();

alter table public.recognitions enable row level security;
create policy "Your own recognition, or any for admins" on public.recognitions for select using (user_id = auth.uid() or public.is_admin());
create policy "Admins award recognition" on public.recognitions for insert
  with check (public.is_admin() and awarded_by = auth.uid()
              and exists (select 1 from public.profiles p where p.id = user_id and p.username is not null));
create policy "Admins remove recognition" on public.recognitions for delete using (public.is_admin());
revoke all on public.recognitions from anon, authenticated;
grant select, insert, delete on public.recognitions to authenticated;
grant select on public.recognitions to service_role;
revoke execute on function public.log_recognition() from public, anon, authenticated;

-- What anyone may see: recognition of people whose profile is public.
create or replace function public.profile_recognitions(target uuid)
returns table (kind text, aesthetic text, aesthetic_title text, reason text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.kind, r.aesthetic, r.aesthetic_title, r.reason, r.created_at
  from public.recognitions r join public.profiles p on p.id = r.user_id
  where r.user_id = target and ((p.is_public and p.username is not null) or p.id = auth.uid() or public.is_admin())
  order by r.kind = 'founding' desc, r.created_at
$$;
create or replace function public.featured_contributors(slug text)
returns table (username text, display_name text, reason text)
language sql stable security definer set search_path = '' as $$
  select p.username, p.display_name, r.reason
  from public.recognitions r join public.profiles p on p.id = r.user_id
  where r.kind = 'featured' and r.aesthetic = slug and p.is_public and p.username is not null
  order by r.created_at
  limit 12
$$;
revoke execute on function public.profile_recognitions(uuid), public.featured_contributors(text) from public;
grant execute on function public.profile_recognitions(uuid), public.featured_contributors(text) to anon, authenticated;

-- ---------- 3. notifications ----------
alter table public.profiles add column if not exists notify jsonb not null
  default '{"reviews": true, "edits": true, "impact": true, "recognition": true}'
  check (jsonb_typeof(notify) = 'object');
grant update (notify) on public.profiles to authenticated;

create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('reviews', 'edits', 'impact', 'recognition')),
  title      text not null check (char_length(title) between 1 and 240),
  body       text check (char_length(body) <= 1000),
  link       text check (link ~ '^#[A-Za-z0-9/_-]{0,160}$'),
  ref        uuid,                   -- the post an impact note is about
  day        date,                   -- impact notes: one per post per day
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create unique index notifications_impact_day on public.notifications (user_id, ref, day) where kind = 'impact';

alter table public.notifications enable row level security;
create policy "See your own notifications" on public.notifications for select using (user_id = auth.uid());
create policy "Mark your own as read" on public.notifications for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Clear your own" on public.notifications for delete using (user_id = auth.uid());
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select on public.notifications to service_role;

-- Does this member want this kind? (Missing settings mean yes.)
create or replace function public.notify_wants(target uuid, what text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (p.notify ->> what)::boolean from public.profiles p where p.id = target), true)
$$;

create or replace function public.add_notification(target uuid, what text, t text, b text, l text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if target is null or not public.notify_wants(target, what) then return; end if;
  insert into public.notifications (user_id, kind, title, body, link) values (target, what, left(t, 240), left(b, 1000), l);
  -- Keep the newest 300 per person, so the free database can't fill up.
  delete from public.notifications where user_id = target and id in (
    select id from public.notifications where user_id = target order by created_at desc offset 300);
end $$;

-- a. Contributions: live, sent back, not published, taken down.
create or replace function public.notify_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t text := '“' || left(new.title, 120) || '”';
begin
  if new.status is not distinct from old.status or auth.uid() = new.user_id then return new; end if;
  if new.status = 'published' then
    perform public.add_notification(new.user_id, 'reviews', t || ' is live. Thank you for sharing it!', null,
      case when new.discovery_id is not null then '#d-' || new.discovery_id else '#contribute/mine' end);
  elsif new.status = 'changes_requested' then
    perform public.add_notification(new.user_id, 'reviews', 'A change was asked for on ' || t, new.review_note, '#contribute/mine');
  elsif new.status = 'rejected' then
    perform public.add_notification(new.user_id, 'reviews', t || ' wasn’t published', new.review_note, '#contribute/mine');
  elsif new.status = 'removed' then
    perform public.add_notification(new.user_id, 'reviews', t || ' was taken down', new.review_note, '#contribute/mine');
  end if;
  return new;
end $$;
create trigger submissions_notify after update of status on public.submissions
  for each row execute function public.notify_submission();

-- b. Suggested edits: accepted or declined.
create or replace function public.notify_suggestion() returns trigger
language plpgsql security definer set search_path = '' as $$
declare what text;
begin
  if new.status is not distinct from old.status or new.status not in ('accepted', 'declined') then return new; end if;
  what := coalesce((select ap.title from public.aesthetic_pages ap where ap.aesthetic = new.aesthetic), replace(new.aesthetic, '-', ' '));
  if new.status = 'accepted' then
    perform public.add_notification(new.user_id, 'edits', 'Your suggested edit to ' || what || ' was accepted. You’re credited on the page.', null, '#t-' || new.aesthetic);
  else
    perform public.add_notification(new.user_id, 'edits', 'Your suggested edit to ' || what || ' wasn’t accepted', new.review_note, '#contribute/mine');
  end if;
  return new;
end $$;
create trigger page_suggestions_notify after update of status on public.page_suggestions
  for each row execute function public.notify_suggestion();

-- c. Recognition.
create or replace function public.notify_recognition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text := (select p.username from public.profiles p where p.id = new.user_id);
begin
  perform public.add_notification(new.user_id, 'recognition',
    case when new.kind = 'founding' then 'You’re now a founding contributor of Rabbit Hole'
         else 'You’re now a featured contributor for ' || new.aesthetic_title end,
    new.reason, case when u is not null then '#u-' || u else null end);
  return new;
end $$;
create trigger recognitions_notify after insert on public.recognitions
  for each row execute function public.notify_recognition();

-- d. Impact: one note per post per day, counting the different people (never naming them)
--    who saved it, appreciated it or marked it New to me. Taking a reaction back and giving
--    it again counts once.
create or replace function public.notify_impact() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d public.discoveries; n int;
begin
  select * into d from public.discoveries where id = new.discovery_id;
  if d.id is null or d.origin <> 'community' or d.discovered_by is null or d.discovered_by = new.user_id
     or d.status <> 'published' or not public.notify_wants(d.discovered_by, 'impact') then return new; end if;
  select count(distinct x.user_id) into n from (
    select r.user_id from public.reactions r where r.discovery_id = d.id and r.created_at >= current_date
    union select s.user_id from public.saves s where s.discovery_id = d.id and s.created_at >= current_date) x
  where x.user_id <> d.discovered_by;
  if n < 1 then return new; end if;
  insert into public.notifications (user_id, kind, title, body, link, ref, day)
    values (d.discovered_by, 'impact', '“' || left(d.title, 120) || '” found its people today',
            n || case when n = 1 then ' person' else ' people' end || ' saved it, appreciated it or marked it New to me. Who they are stays private.',
            '#d-' || d.id, d.id, current_date)
  on conflict (user_id, ref, day) where kind = 'impact'
  do update set body = excluded.body, created_at = now(), read_at = null;
  return new;
end $$;
create trigger reactions_notify after insert on public.reactions for each row execute function public.notify_impact();
create trigger saves_notify after insert on public.saves for each row execute function public.notify_impact();

revoke execute on function public.notify_wants(uuid, text), public.add_notification(uuid, text, text, text, text),
  public.notify_submission(), public.notify_suggestion(), public.notify_recognition(), public.notify_impact()
  from public, anon, authenticated;

-- ---------- Studio numbers ----------
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare storage_bytes bigint;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select coalesce(sum((metadata ->> ''size'')::bigint), 0) from storage.objects' into storage_bytes;
  end if;
  return jsonb_build_object(
    'accounts',            (select count(*) from auth.users),
    'confirmed',           (select count(*) from auth.users where email_confirmed_at is not null),
    'active_7_days',       (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30_days',      (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'new_7_days',          (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'with_username',       (select count(*) from public.profiles where username is not null),
    'admins',              (select count(*) from public.user_roles where role = 'admin'),
    'restricted',          (select count(*) from public.user_roles where restricted or suspended),
    'invites_open',        (select count(*) from public.invites where uses < max_uses and (expires_at is null or expires_at > now())),
    'aesthetics_imported', (select count(*) from public.aesthetics),
    'saved_themes',        (select count(*) from public.rh_designs),
    'discoveries',         (select count(*) from public.discoveries),
    'discoveries_hidden',  (select count(*) from public.discoveries where status <> 'published'),
    'saves',               (select count(*) from public.saves),
    'collections',         (select count(*) from public.collections),
    'collections_public',  (select count(*) from public.collections where is_public),
    'follows',             (select count(*) from public.aesthetic_marks where kind = 'follow'),
    'member_follows',      (select count(*) from public.member_follows),
    'onboarded',           (select count(*) from public.profiles where onboarded_at is not null),
    'submissions_pending', (select count(*) from public.submissions where status = 'pending'),
    'submissions_published', (select count(*) from public.submissions where status = 'published'),
    'reports_open',        (select count(*) from public.reports where status in ('open', 'disputed')),
    'suggestions_pending', (select count(*) from public.page_suggestions where status = 'pending'),
    'recognitions',        (select count(*) from public.recognitions),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
