-- Migration 0011: finishing Phase 5.
--
-- 1. Trust levels. Members move up automatically as their posts are published:
--    member → established (5 published, setting trust_established_after)
--           → trusted (20 published, setting trust_trusted_after).
--    A post taken down in the last 90 days (trust_window_days) puts them back to member.
--    Curators and admins are never changed automatically, and once the founder sets someone's
--    level by hand in Studio, it stays until she switches them back to automatic.
--    Higher levels may send more a day; trusted members' links and knowledge can skip review
--    only if the founder turns off "Nothing publishes without review". Uploads always wait.
-- 2. Suggested edits to aesthetic pages: add a fact, correct one, suggest a related aesthetic,
--    the decade or the introduction. The founder accepts or declines them in Studio → Edits.
--    Accepted ones credit the member; earlier credit on a fact is kept.
-- 3. Page history: every change to an aesthetic page keeps the version before it, so the
--    founder can see and restore earlier versions.
-- 4. A contribution can name one of the member's collections; once published, it's added there.
--
-- Writes go through the server (api/_suggest.js, api/_contribute.js). Undo:
-- supabase/rollback/0011_trust_and_suggestions.sql
begin;

-- ---------- 1. trust levels ----------
alter table public.user_roles add column if not exists trust_manual boolean not null default false;

insert into public.site_settings (key, value, is_public, description) values
  ('trust_established_after', '5',  false, 'Published contributions before a member becomes “established” (more a day)'),
  ('trust_trusted_after',     '20', false, 'Published contributions before a member becomes “trusted”'),
  ('trust_window_days',       '90', false, 'A takedown within this many days puts a member back to the first level')
on conflict (key) do nothing;

-- Work out a member's level from their record. Run by the server after every publish or takedown.
create or replace function public.refresh_trust(target uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  r public.user_roles%rowtype;
  published int; takedowns int; est int; tru int; win int;
  want public.app_role;
begin
  select * into r from public.user_roles where user_id = target;
  if not found or r.role in ('curator', 'admin') or r.trust_manual then return coalesce(r.role::text, 'member'); end if;
  select coalesce((select (value #>> '{}')::int from public.site_settings where key = 'trust_established_after'), 5),
         coalesce((select (value #>> '{}')::int from public.site_settings where key = 'trust_trusted_after'), 20),
         coalesce((select (value #>> '{}')::int from public.site_settings where key = 'trust_window_days'), 90)
    into est, tru, win;
  select count(*) into published from public.submissions where user_id = target and status = 'published';
  select count(*) into takedowns from public.submissions
   where user_id = target and status = 'removed' and coalesce(reviewed_at, updated_at) > now() - make_interval(days => win);
  want := case when takedowns > 0 then 'member'
               when published >= tru then 'trusted'
               when published >= est then 'established'
               else 'member' end;
  if want is distinct from r.role then
    update public.user_roles set role = want, updated_at = now() where user_id = target;
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (null, 'trust.changed', 'user', target::text,
              jsonb_build_object('from', r.role, 'to', want, 'published', published, 'takedowns', takedowns));
  end if;
  return want::text;
end $$;
revoke execute on function public.refresh_trust(uuid) from public, anon, authenticated;
grant execute on function public.refresh_trust(uuid) to service_role;

-- Changing someone's level by hand fixes it there; restricting or suspending doesn't.
create or replace function public.set_user_role(target uuid, new_role public.app_role,
                                                 is_restricted boolean default null,
                                                 is_suspended boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if target = auth.uid() then raise exception 'You cannot change your own role'; end if;
  update public.user_roles
     set trust_manual = trust_manual or role is distinct from new_role,
         role = new_role,
         restricted = coalesce(is_restricted, restricted),
         suspended  = coalesce(is_suspended, suspended),
         granted_by = auth.uid(), updated_at = now()
   where user_id = target;
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'role.changed', 'user', target::text,
            jsonb_build_object('role', new_role, 'restricted', is_restricted, 'suspended', is_suspended));
end $$;

-- Back to automatic levels for one member.
create or replace function public.set_trust_auto(target uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  update public.user_roles set trust_manual = false where user_id = target and role not in ('curator', 'admin');
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'trust.automatic', 'user', target::text, '{}');
  return public.refresh_trust(target);
end $$;
revoke execute on function public.set_trust_auto(uuid) from public, anon;
grant execute on function public.set_trust_auto(uuid) to authenticated;

-- What Studio → Members shows about each person's record.
create or replace function public.admin_trust()
returns table (user_id uuid, trust_manual boolean, published bigint, takedowns bigint, waiting bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return query
    select r.user_id, r.trust_manual,
           (select count(*) from public.submissions s where s.user_id = r.user_id and s.status = 'published'),
           (select count(*) from public.submissions s where s.user_id = r.user_id and s.status = 'removed'),
           (select count(*) from public.submissions s where s.user_id = r.user_id and s.status = 'pending')
      from public.user_roles r;
end $$;
revoke execute on function public.admin_trust() from public, anon;
grant execute on function public.admin_trust() to authenticated;

-- ---------- 2. suggested edits ----------
create table public.page_suggestions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  aesthetic    text not null check (aesthetic ~ '^[a-z0-9-]{1,120}$'),
  kind         text not null check (kind in ('add_fact', 'correct_fact', 'related', 'decade', 'intro')),
  fact_index   int check (fact_index between 0 and 29),
  original     text check (char_length(original) <= 1200),      -- what it said when the member suggested the change
  text         text check (char_length(text) <= 1200),
  fact_kind    text check (fact_kind in ('documented', 'interpretation')),
  source       text check (source is null or (source ~ '^https://' and char_length(source) <= 500)),
  related_slug text check (related_slug ~ '^[a-z0-9-]{1,120}$'),
  note         text check (char_length(note) <= 1000),           -- why (for the founder)
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn')),
  review_note  text check (char_length(review_note) <= 1000),    -- shown to the member
  reviewed_by  uuid references auth.users(id) on delete set null,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);
create index page_suggestions_status_idx on public.page_suggestions (status, created_at);
create index page_suggestions_user_idx on public.page_suggestions (user_id, created_at);
create index page_suggestions_aesthetic_idx on public.page_suggestions (aesthetic) where status = 'accepted';

create or replace function public.log_suggestion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (coalesce(auth.uid(), case when tg_op = 'INSERT' then new.user_id else new.reviewed_by end),
            'suggestion.' || case when tg_op = 'INSERT' then 'sent' else new.status end, 'aesthetic', new.aesthetic,
            jsonb_build_object('kind', new.kind, 'suggestion', new.id));
  return new;
end $$;
create trigger page_suggestions_logged after insert or update of status on public.page_suggestions
  for each row execute function public.log_suggestion();

alter table public.page_suggestions enable row level security;
create policy "See your own suggestions" on public.page_suggestions for select using (user_id = auth.uid() or public.is_admin());
revoke all on public.page_suggestions from anon, authenticated;
grant select on public.page_suggestions to authenticated;
grant select, insert, update, delete on public.page_suggestions to service_role;
revoke execute on function public.log_suggestion() from public, anon, authenticated;

-- ---------- 3. page history ----------
create table public.aesthetic_page_revisions (
  id          bigint generated always as identity primary key,
  aesthetic   text not null,
  before      jsonb,                 -- the page as it was (null: it didn't exist yet)
  changed_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index aesthetic_page_revisions_idx on public.aesthetic_page_revisions (aesthetic, id desc);

create or replace function public.keep_page_revision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.aesthetic_page_revisions (aesthetic, before, changed_by) values (new.aesthetic, null, coalesce(auth.uid(), new.updated_by));
    return new;
  elsif tg_op = 'UPDATE' then
    -- Hiding a picture or featuring a find isn't a change to the text: don't keep a copy for it.
    if (to_jsonb(old) - 'hidden_media' - 'updated_at' - 'updated_by') = (to_jsonb(new) - 'hidden_media' - 'updated_at' - 'updated_by') then return new; end if;
    insert into public.aesthetic_page_revisions (aesthetic, before, changed_by) values (old.aesthetic, to_jsonb(old) - 'hidden_media', coalesce(auth.uid(), new.updated_by));
    return new;
  else
    insert into public.aesthetic_page_revisions (aesthetic, before, changed_by) values (old.aesthetic, to_jsonb(old) - 'hidden_media', auth.uid());
    return old;
  end if;
end $$;
create trigger aesthetic_pages_revisions after insert or update or delete on public.aesthetic_pages
  for each row execute function public.keep_page_revision();

alter table public.aesthetic_page_revisions enable row level security;
create policy "Admins read page history" on public.aesthetic_page_revisions for select using (public.is_admin());
revoke all on public.aesthetic_page_revisions from anon, authenticated;
grant select on public.aesthetic_page_revisions to authenticated;
grant select, insert on public.aesthetic_page_revisions to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke execute on function public.keep_page_revision() from public, anon, authenticated;
grant select, insert, update on public.aesthetic_pages to service_role;

-- ---------- 4. add a contribution to a collection ----------
alter table public.submissions add column if not exists collection_id uuid references public.collections(id) on delete set null;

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
    'onboarded',           (select count(*) from public.profiles where onboarded_at is not null),
    'submissions_pending', (select count(*) from public.submissions where status = 'pending'),
    'submissions_published', (select count(*) from public.submissions where status = 'published'),
    'reports_open',        (select count(*) from public.reports where status in ('open', 'disputed')),
    'suggestions_pending', (select count(*) from public.page_suggestions where status = 'pending'),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

-- The website shows members their daily limit, so it may read that number.
update public.site_settings set is_public = true where key = 'daily_submissions_new';
update public.site_settings set description = 'Stop all contributions and suggested edits from members (admins can still try them out)' where key = 'submissions_paused';

notify pgrst, 'reload schema';
commit;
