-- Rabbit Hole migration 0013: Open Archives (Phase 6, second part).
-- STATUS: run in the Supabase SQL Editor after 0012. Undo: supabase/rollback/0013_open_archives.sql
--
-- * The founder (admins) posts a request for something an aesthetic is missing, for example
--   "Googie needs historical architecture references". Studio → Open Archives suggests real
--   gaps: aesthetics people follow that have few discoveries. Nothing is invented.
-- * Anyone can see open and filled requests. Members whose interests or followed aesthetics
--   match a request see it first.
-- * A member answers a request through Contribute. Their contribution is reviewed as usual.
--   Once it's published, an admin may mark the request as filled by it. That gives the member
--   an "Open Archives" recognition (shown on their profile) and a notification.
-- * Only admins can create, change, prioritise, close or fill requests (checked here, in the
--   database). Every change is logged.
-- * Every permission is granted explicitly.

begin;

-- ---------- 1. requests ----------
create table public.open_archive_requests (
  id              uuid primary key default gen_random_uuid(),
  aesthetic       text not null check (aesthetic ~ '^[a-z0-9-]{1,120}$'),
  aesthetic_title text not null check (char_length(aesthetic_title) between 1 and 200 and aesthetic_title !~ '[[:cntrl:]]'),
  title           text not null check (char_length(btrim(title)) between 5 and 160 and title !~ '[[:cntrl:]]'),
  detail          text check (char_length(detail) <= 800),
  wants           text not null default 'any' check (wants in ('any', 'upload', 'link', 'knowledge')),
  interest        text check (interest in ('art_history','fashion','architecture','music','graphic_design',
                                           'internet_culture','interior_design','subcultures','nature')),
  priority        smallint not null default 2 check (priority between 1 and 3),   -- 1 = most wanted
  status          text not null default 'open' check (status in ('open', 'fulfilled', 'closed')),
  resolved_note   text check (char_length(resolved_note) <= 300),
  filled_by       uuid references auth.users(id) on delete set null,
  filled_submission uuid references public.submissions(id) on delete set null,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  resolved_at     timestamptz
);
create index open_archive_requests_status_idx on public.open_archive_requests (status, priority, created_at desc);
create index open_archive_requests_aesthetic_idx on public.open_archive_requests (aesthetic) where status <> 'closed';

-- At most 200 open at once, so the list stays meaningful.
create or replace function public.archive_request_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    if (select count(*) from public.open_archive_requests where status = 'open') >= 200 then
      raise exception 'There can be up to 200 open requests. Close some first.';
    end if;
  else
    new.updated_at := now();
    if new.status is distinct from old.status then
      new.resolved_at := case when new.status = 'open' then null else now() end;
      if new.status <> 'fulfilled' then new.filled_by := null; new.filled_submission := null; end if;
      if new.status = 'fulfilled' and new.filled_by is null then
        raise exception 'Use “Mark as filled” on a published contribution to fill a request';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger open_archive_requests_guard before insert or update on public.open_archive_requests
  for each row execute function public.archive_request_guard();

create or replace function public.log_archive_request() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.open_archive_requests;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'archive_request.' || lower(tg_op), 'archive_request', r.id::text,
            jsonb_build_object('aesthetic', r.aesthetic, 'title', left(r.title, 120), 'status', r.status));
  return r;
end $$;
create trigger open_archive_requests_logged after insert or update or delete on public.open_archive_requests
  for each row execute function public.log_archive_request();

alter table public.open_archive_requests enable row level security;
create policy "Admins see all requests" on public.open_archive_requests for select using (public.is_admin());
create policy "Admins create requests" on public.open_archive_requests for insert with check (public.is_admin());
create policy "Admins change requests" on public.open_archive_requests for update using (public.is_admin()) with check (public.is_admin());
create policy "Admins delete requests" on public.open_archive_requests for delete using (public.is_admin());
revoke all on public.open_archive_requests from anon, authenticated;
grant select, insert, delete on public.open_archive_requests to authenticated;
grant update (title, detail, wants, interest, priority, status, resolved_note) on public.open_archive_requests to authenticated;
grant select on public.open_archive_requests to service_role;
revoke execute on function public.archive_request_guard(), public.log_archive_request() from public, anon, authenticated;

-- ---------- 2. contributions can answer a request ----------
-- Set only by the website's server, after checking the request is open.
alter table public.submissions add column if not exists archive_id uuid references public.open_archive_requests(id) on delete set null;
create index if not exists submissions_archive_idx on public.submissions (archive_id) where archive_id is not null;

-- ---------- 3. what anyone may see ----------
-- Open and filled requests. The person who filled one is named only if their profile is public.
create or replace function public.archive_requests(slug text default null)
returns table (id uuid, aesthetic text, aesthetic_title text, title text, detail text, wants text, interest text,
               priority smallint, status text, created_at timestamptz, resolved_at timestamptz,
               filled_by_username text, filled_discovery uuid)
language sql stable security definer set search_path = '' as $$
  select r.id, r.aesthetic, r.aesthetic_title, r.title, r.detail, r.wants, r.interest, r.priority, r.status,
         r.created_at, r.resolved_at,
         case when p.is_public then p.username end,
         case when p.is_public then s.discovery_id end
  from public.open_archive_requests r
  left join public.profiles p on p.id = r.filled_by
  left join public.submissions s on s.id = r.filled_submission and s.status = 'published'
  where r.status in ('open', 'fulfilled') and (slug is null or r.aesthetic = slug)
  order by r.status = 'open' desc, r.priority, r.created_at desc
  limit 300
$$;

-- Studio: real gaps. Aesthetics that members follow, with how many published discoveries
-- they have and how many requests are already open for them.
create or replace function public.archive_gaps()
returns table (aesthetic text, title text, followers bigint, discoveries bigint, open_requests bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return query
    with f as (
      select m.aesthetic, max(m.title) as title, count(*) as followers
      from public.aesthetic_marks m where m.kind = 'follow' group by m.aesthetic
    )
    select f.aesthetic, f.title, f.followers,
      (select count(*) from public.discovery_aesthetics da join public.discoveries d on d.id = da.discovery_id
        where da.aesthetic = f.aesthetic and d.status = 'published' and not coalesce(da.hidden, false)),
      (select count(*) from public.open_archive_requests r where r.aesthetic = f.aesthetic and r.status = 'open')
    from f
    order by 4 asc, f.followers desc, f.aesthetic
    limit 40;
end $$;

revoke execute on function public.archive_requests(text), public.archive_gaps() from public;
grant execute on function public.archive_requests(text) to anon, authenticated;
grant execute on function public.archive_gaps() to authenticated;   -- admins only (checked inside)

-- ---------- 4. filling a request, and the recognition that goes with it ----------
alter table public.recognitions drop constraint if exists recognitions_kind_check;
alter table public.recognitions add constraint recognitions_kind_check check (kind in ('founding', 'featured', 'archive'));
alter table public.recognitions drop constraint if exists recognitions_check;
alter table public.recognitions add constraint recognitions_check
  check ((kind in ('featured', 'archive')) = (aesthetic is not null and aesthetic_title is not null));
alter table public.recognitions add column if not exists archive_request uuid references public.open_archive_requests(id) on delete cascade;
alter table public.recognitions add constraint recognitions_archive_check check ((kind = 'archive') = (archive_request is not null));
create unique index recognitions_one_per_request on public.recognitions (user_id, archive_request) where kind = 'archive';

create or replace function public.fulfil_archive_request(req uuid, sub uuid, reason text)
returns void
language plpgsql security definer set search_path = '' as $$
declare r public.open_archive_requests; s public.submissions;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  select * into r from public.open_archive_requests where id = req for update;
  if r.id is null then raise exception 'That request wasn’t found'; end if;
  if r.status <> 'open' then raise exception 'That request isn’t open'; end if;
  select * into s from public.submissions where id = sub;
  if s.id is null or s.archive_id is distinct from req then raise exception 'That contribution doesn’t answer this request'; end if;
  if s.status <> 'published' then raise exception 'Only a published contribution can fill a request'; end if;
  if char_length(btrim(coalesce(reason, ''))) not between 5 and 300 then raise exception 'Write a short reason (5 to 300 characters)'; end if;
  update public.open_archive_requests set status = 'fulfilled', filled_by = s.user_id, filled_submission = s.id,
    resolved_note = left(btrim(reason), 300) where id = req;
  insert into public.recognitions (user_id, kind, aesthetic, aesthetic_title, reason, awarded_by, archive_request)
    values (s.user_id, 'archive', r.aesthetic, r.aesthetic_title, btrim(reason), auth.uid(), req)
    on conflict do nothing;
end $$;
revoke execute on function public.fulfil_archive_request(uuid, uuid, text) from public, anon;
grant execute on function public.fulfil_archive_request(uuid, uuid, text) to authenticated;   -- admins only (checked inside)

-- Recognition notes now cover Open Archives too.
create or replace function public.notify_recognition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text := (select p.username from public.profiles p where p.id = new.user_id);
begin
  perform public.add_notification(new.user_id, 'recognition',
    case when new.kind = 'founding' then 'You’re now a founding contributor of Rabbit Hole'
         when new.kind = 'archive' then 'Your contribution filled an Open Archives request for ' || new.aesthetic_title
         else 'You’re now a featured contributor for ' || new.aesthetic_title end,
    new.reason, case when u is not null then '#u-' || u else null end);
  return new;
end $$;

-- ---------- 5. Studio overview ----------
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
    'archive_open',        (select count(*) from public.open_archive_requests where status = 'open'),
    'archive_filled',      (select count(*) from public.open_archive_requests where status = 'fulfilled'),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
