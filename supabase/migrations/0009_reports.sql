-- Migration 0009: reports and copyright takedowns.
--
-- * Members can report anything on the site (hate, harassment, spam, wrong information…).
-- * Anyone, even without an account, can send a copyright notice ("this is my work").
-- * The founder decides in Studio → Reports: take it down, or keep it.
-- * A contributor whose post was taken down for copyright can dispute it once; the founder
--   can then put it back.
-- * Copyright takedowns count as strikes against the member who posted it. At the limit
--   (site setting strike_limit, 3) the account is restricted from contributing.
-- * If 3 different members report the same thing, it's hidden until the founder looks.
--
-- Nobody writes these tables from a browser: everything goes through the server
-- (api/_reports.js), which checks sign-in, limits and the form. Only admins can read them.
-- Undo: supabase/rollback/0009_reports.sql
begin;

create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('report', 'copyright')),
  reason           text not null check (reason in ('copyright','hate','harassment','sexual','violence','self_harm','spam','misinformation','wrong_aesthetic','other')),
  details          text check (char_length(details) <= 2000),
  discovery_id     uuid not null references public.discoveries(id) on delete cascade,
  hole             text check (hole is null or hole ~ '^[a-z0-9-]{1,120}$'),   -- the page it was seen on
  reporter_id      uuid references auth.users(id) on delete set null,          -- members' reports
  target_user      uuid references auth.users(id) on delete set null,          -- who shared it (community posts)
  -- copyright notices (from anyone)
  claimant_name    text check (char_length(claimant_name) <= 200),
  claimant_email   text check (char_length(claimant_email) <= 320),
  original_url     text check (original_url is null or (original_url ~ '^https?://' and char_length(original_url) <= 1000)),
  signature        text check (char_length(signature) <= 200),
  ip_hash          text check (char_length(ip_hash) = 64),                      -- for daily limits only; not the address
  -- the decision
  status           text not null default 'open' check (status in ('open','removed','kept','disputed','restored')),
  decision_note    text check (char_length(decision_note) <= 1000),
  resolved_by      uuid references auth.users(id) on delete set null,
  resolved_at      timestamptz,
  -- the contributor's dispute (counter-notice)
  counter_statement text check (char_length(counter_statement) <= 2000),
  counter_name     text check (char_length(counter_name) <= 200),
  counter_at       timestamptz,
  created_at       timestamptz not null default now(),
  check (kind = 'report' or (claimant_name is not null and claimant_email is not null and signature is not null))
);
create index reports_status_idx on public.reports (status, created_at);
create index reports_discovery_idx on public.reports (discovery_id);
create index reports_target_idx on public.reports (target_user) where target_user is not null;

-- A contribution taken down for copyright can be disputed once.
alter table public.submissions add column if not exists disputable boolean not null default false;

-- Changes of status are logged (without the claimant's contact details).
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
create trigger reports_logged after insert or update on public.reports
  for each row execute function public.log_report();

alter table public.reports enable row level security;
create policy "Admins read reports" on public.reports for select using (public.is_admin());
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;                 -- admins only (RLS)
grant select, insert, update, delete on public.reports to service_role;
revoke execute on function public.log_report() from public, anon, authenticated;
-- The server may restrict a member who reaches the copyright strike limit: that one column only.
grant update (restricted) on public.user_roles to service_role;

insert into public.site_settings (key, value, is_public, description) values
  ('strike_limit', '3', false, 'Copyright takedowns before a member can no longer contribute')
on conflict (key) do nothing;

-- Studio overview counts open reports too.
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
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
