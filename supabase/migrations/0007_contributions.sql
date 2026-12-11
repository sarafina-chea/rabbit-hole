-- Rabbit Hole migration 0007: contributions (Phase 5, first slice) and their review.
-- STATUS: run in the Supabase SQL Editor after 0006. Undo: supabase/rollback/0007_contributions.sql
--
-- * Members send three kinds of contribution: a picture they upload, a link (song, video,
--   article, website, book...) or knowledge (history, a fact, a correction, with sources).
-- * Everything goes through the website's server, which screens it first (required fields,
--   rights, safe links, real image files, duplicates, harmful words, daily limits). Nothing
--   can be written straight into these tables from a browser, so screening can't be skipped.
-- * Every submission waits for a human decision in Studio → Review: publish, ask for changes
--   (with a message), or reject (with a message). Members see their own submissions and the
--   messages; nobody else does. Internal notes are for admins only.
-- * Uploaded pictures are stored in a PRIVATE storage bucket until approved; only then is a
--   copy put in the public bucket. Nothing in the private bucket is ever public.
-- * The existing switches still apply: "Stop all contributions" and "Stop image uploads"
--   (Studio → Switches) are ON until the founder turns them off. Admins can always submit,
--   so the founder can try it out first.
-- * Every permission is granted explicitly (the project is secure by default).

begin;

create or replace function public.valid_slugs(a text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(x ~ '^[a-z0-9-]{1,120}$'), true) from unnest(a) x;
$$;

create table public.submissions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  kind          text not null check (kind in ('upload', 'link', 'knowledge')),
  title         text not null check (char_length(btrim(title)) between 1 and 200),
  note          text check (char_length(note) <= 2000),
  url           text check (url is null or (url ~ '^https://' and char_length(url) <= 1000)),
  creator       text check (char_length(creator) <= 200),
  date_label    text check (char_length(date_label) <= 80),
  aesthetics    text[] not null check (cardinality(aesthetics) between 1 and 5),
  relationship  text not null check (relationship in ('historical_origin','cultural_context','influence',
                                                      'modern_interpretation','personal_expression','adjacent_reference')),
  rights_basis  text not null check (rights_basis in ('own_work','public_domain','open_license','link_only')),
  license       text check (char_length(license) <= 120),
  attribution   text check (char_length(attribution) <= 600),
  sources       text[] not null default '{}' check (cardinality(sources) <= 5 and public.valid_urls(sources)),
  file_path     text check (char_length(file_path) <= 300),       -- in the private bucket, until published
  file_type     text check (file_type in ('image/jpeg', 'image/png', 'image/webp')),
  file_size     int  check (file_size between 1 and 10485760),
  file_hash     text check (char_length(file_hash) = 64),          -- sha-256, to spot the same file twice
  width         int  check (width between 1 and 20000),
  height        int  check (height between 1 and 20000),
  card          jsonb not null default '{}',                       -- how it will be drawn once published
  screening     jsonb not null default '{}',                       -- what the automatic checks found
  status        text not null default 'pending' check (status in ('pending','changes_requested','rejected','published','removed','withdrawn')),
  review_note   text check (char_length(review_note) <= 1000),     -- shown to the contributor
  reviewed_by   uuid references auth.users(id) on delete set null,
  reviewed_at   timestamptz,
  discovery_id  uuid references public.discoveries(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (public.valid_slugs(aesthetics))
);
create index submissions_user_idx on public.submissions (user_id, created_at desc);
create index submissions_status_idx on public.submissions (status, created_at);
create index submissions_hash_idx on public.submissions (file_hash) where file_hash is not null;
create index submissions_url_idx on public.submissions (url) where url is not null;

-- Admin-only notes about a submission (never shown to the contributor).
create table public.submission_notes (
  id            bigint generated always as identity primary key,
  submission_id uuid not null references public.submissions(id) on delete cascade,
  author        uuid references auth.users(id) on delete set null,
  note          text not null check (char_length(note) between 1 and 2000),
  created_at    timestamptz not null default now()
);
create index submission_notes_idx on public.submission_notes (submission_id);

-- Contributors' own pictures may carry the contributor's permission rather than an open license.
alter table public.discoveries drop constraint if exists discoveries_rights_status_check;
alter table public.discoveries add constraint discoveries_rights_status_check
  check (rights_status in ('public_domain','open_license','embed_only','link_only','unknown','contributor_permission'));

-- Status changes are logged.
create or replace function public.log_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (coalesce(auth.uid(), new.reviewed_by), 'submission.' || new.status, 'submission', new.id::text,
              jsonb_build_object('from', old.status, 'kind', new.kind, 'title', left(new.title, 120)));
  end if;
  return new;
end $$;
create trigger submissions_logged before update on public.submissions
  for each row execute function public.log_submission();

-- Row Level Security: read your own; admins read all. All writes go through the server.
alter table public.submissions enable row level security;
alter table public.submission_notes enable row level security;
create policy "See your own submissions" on public.submissions for select using (user_id = auth.uid() or public.is_admin());
create policy "Admins read notes" on public.submission_notes for select using (public.is_admin());

revoke all on public.submissions, public.submission_notes from anon, authenticated;
grant select on public.submissions to authenticated;
grant select on public.submission_notes to authenticated;      -- admins only (RLS)
grant select, insert, update, delete on public.submissions, public.submission_notes to service_role;
grant usage, select on all sequences in schema public to service_role;
revoke execute on function public.log_submission() from public, anon, authenticated;
grant execute on function public.valid_slugs(text[]) to anon, authenticated, service_role;

-- Studio overview counts pending submissions too.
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
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

-- The switches now do something: say so in Studio.
update public.site_settings set description = 'Stop all contributions from members (admins can still try it out)' where key = 'submissions_paused';
update public.site_settings set description = 'Stop picture uploads from members (links and knowledge still allowed if contributions are open)' where key = 'uploads_paused';
update public.site_settings set description = 'Nothing publishes without review. Turn off to let trusted members'' links and knowledge publish after screening (uploads always need review)' where key = 'auto_publish_paused';

-- Storage: a private bucket for pictures waiting for review, a public one for approved pictures.
-- (Skipped where Supabase Storage isn't installed, e.g. a local test database.)
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('contrib-pending', 'contrib-pending', false, 5242880, array['image/jpeg','image/png','image/webp']),
             ('contrib-public',  'contrib-public',  true,  5242880, array['image/jpeg','image/png','image/webp'])
      on conflict (id) do nothing;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
