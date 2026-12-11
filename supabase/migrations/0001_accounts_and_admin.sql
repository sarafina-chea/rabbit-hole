-- Rabbit Hole migration 0001: accounts, roles, site switches, audit log.
-- STATUS: DRAFT, NOT APPLIED. Apply only after (1) the founder approves Phase 1,
-- (2) supabase/inventory.sql has confirmed the existing schema, (3) a backup exists.
-- Undo: supabase/rollback/0001_accounts_and_admin.sql
--
-- What it does:
--  * Turns on Row Level Security for the two existing tables. The site's server uses the
--    secret key, which is not affected by RLS, so the feed, import job and art director
--    keep working. Browsers (which will get the public key in Phase 1) can read themes but
--    cannot read the raw wiki imports or write to either table.
--  * Adds profiles, roles, invites, site switches and an append-only audit log.
--  * Nothing existing is deleted or rewritten.

begin;

-- 1. Existing tables: lock down before the browser ever gets a database key.
alter table public.aesthetics enable row level security;   -- no policies = browsers get nothing
alter table public.rh_designs enable row level security;
drop policy if exists "Themes are public" on public.rh_designs;
create policy "Themes are public" on public.rh_designs for select using (true);

-- 2. Site switches (Studio's emergency controls and configurable numbers).
create table public.site_settings (
  key         text primary key check (key ~ '^[a-z0-9_]{2,60}$'),
  value       jsonb not null,
  is_public   boolean not null default false,       -- may the website read it?
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references auth.users(id) on delete set null
);
insert into public.site_settings (key, value, is_public, description) values
  ('invite_only',            'true',  true,  'Sign-up needs an invite code'),
  ('registrations_paused',   'false', true,  'Stop all new sign-ups'),
  ('uploads_paused',         'true',  true,  'Stop image uploads (off until Phase 5 safeguards exist)'),
  ('submissions_paused',     'true',  true,  'Stop all contributions (off until Phase 5)'),
  ('auto_publish_paused',    'true',  false, 'Nothing publishes without review'),
  ('admin_requires_mfa',     'true',  false, 'Studio needs two-factor sign-in'),
  ('daily_submissions_new',  '3',     false, 'Daily submission limit for new members'),
  ('max_upload_mb',          '8',     true,  'Largest image upload'),
  ('feed_weights',           '{"interests":45,"adjacent":25,"new":15,"editorial":10,"unexpected":5}', false, 'Discover feed balance (percent)'),
  ('contribution_weights',   '{"relevance":30,"source_quality":20,"novelty":15,"usefulness":15,"archive_gaps":10,"recency":10}', false, 'Contribution ranking (percent)');

-- 3. Roles. One row per account. Never readable by other members.
create type public.app_role as enum ('member', 'established', 'trusted', 'curator', 'admin');
create table public.user_roles (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  role       public.app_role not null default 'member',
  restricted boolean not null default false,          -- may not contribute
  suspended  boolean not null default false,          -- may not sign in to do anything
  granted_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- Admin check used by every policy. Requires two-factor sign-in while
-- admin_requires_mfa is on, so a stolen password alone cannot open Studio.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_roles r
                 where r.user_id = auth.uid() and r.role = 'admin' and not r.suspended)
     and (coalesce((select (s.value #>> '{}')::boolean from public.site_settings s
                    where s.key = 'admin_requires_mfa'), true) = false
          or coalesce(auth.jwt() ->> 'aal', '') = 'aal2');
$$;

create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select r.role from public.user_roles r where r.user_id = auth.uid();
$$;

-- 4. Profiles: the public creative identity.
create table public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  username     text unique
               check (username ~ '^[a-z0-9_]{3,30}$')
               check (username not in ('admin','administrator','studio','rabbithole','rabbit_hole',
                                       'support','help','root','system','moderator','official','null')),
  display_name text check (char_length(display_name) <= 80),
  bio          text check (char_length(bio) <= 600),
  website      text check (website is null or (website ~ '^https://' and char_length(website) <= 300)),
  avatar_path  text,
  cover_path   text,
  is_public    boolean not null default true,         -- profile page visible to others
  adult_confirmed_at timestamptz,
  onboarded_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- 5. Invites (invite-only beta).
create table public.invites (
  code       text primary key default encode(extensions.gen_random_bytes(6), 'hex'),
  note       text,
  max_uses   int not null default 1 check (max_uses between 1 and 100),
  uses       int not null default 0,
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 6. Append-only audit log.
create table public.audit_log (
  id          bigint generated always as identity primary key,
  actor       uuid references auth.users(id) on delete set null,
  action      text not null,
  target_type text,
  target_id   text,
  details     jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index audit_log_created_idx on public.audit_log (created_at desc);

-- 7. New sign-ups: enforce the switches in the database, then create profile + role.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := new.raw_user_meta_data ->> 'invite_code';
  ok   int;
begin
  if coalesce((select (value #>> '{}')::boolean from public.site_settings where key = 'registrations_paused'), false) then
    raise exception 'Sign-ups are paused right now';
  end if;
  if coalesce((select (value #>> '{}')::boolean from public.site_settings where key = 'invite_only'), true) then
    update public.invites set uses = uses + 1
     where invites.code = v_code and uses < max_uses
       and (expires_at is null or expires_at > now());
    get diagnostics ok = row_count;
    if ok = 0 then raise exception 'A valid invite code is needed to join'; end if;
  end if;
  insert into public.profiles (id, adult_confirmed_at)
    values (new.id, case when (new.raw_user_meta_data ->> 'adult') = 'true' then now() end);
  insert into public.user_roles (user_id) values (new.id);
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (new.id, 'account.created', 'user', new.id::text,
            jsonb_build_object('invite', v_code is not null));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 8. Role changes only through this function: admin only, never on yourself.
create or replace function public.set_user_role(target uuid, new_role public.app_role,
                                                 is_restricted boolean default null,
                                                 is_suspended boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if target = auth.uid() then raise exception 'You cannot change your own role'; end if;
  update public.user_roles
     set role = new_role,
         restricted = coalesce(is_restricted, restricted),
         suspended  = coalesce(is_suspended, suspended),
         granted_by = auth.uid(), updated_at = now()
   where user_id = target;
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'role.changed', 'user', target::text,
            jsonb_build_object('role', new_role, 'restricted', is_restricted, 'suspended', is_suspended));
end $$;

-- Settings changes are logged automatically.
create or replace function public.log_setting_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now(); new.updated_by := auth.uid();
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'setting.changed', 'setting', new.key,
            jsonb_build_object('from', old.value, 'to', new.value));
  return new;
end $$;
create trigger site_settings_logged before update on public.site_settings
  for each row execute function public.log_setting_change();

-- Keep updated_at honest on profiles.
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Sign-up form: is this invite code usable? Says yes/no only; reveals nothing else.
create or replace function public.check_invite(invite text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.invites i where i.code = invite and i.uses < i.max_uses
                 and (i.expires_at is null or i.expires_at > now()));
$$;

-- Studio overview: real numbers only, admins only.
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
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

-- Studio user list: admins only. Email is shown to the admin, never to members.
create or replace function public.admin_users(search text default '', max_rows int default 50)
returns table (id uuid, email text, username text, display_name text, role public.app_role,
               restricted boolean, suspended boolean, confirmed boolean,
               created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return query
    select u.id, u.email::text, p.username, p.display_name, r.role, r.restricted, r.suspended,
           u.email_confirmed_at is not null, u.created_at, u.last_sign_in_at
      from auth.users u
      left join public.profiles p on p.id = u.id
      left join public.user_roles r on r.user_id = u.id
     where coalesce(search, '') = ''
        or u.email ilike '%' || search || '%' or p.username ilike '%' || search || '%'
        or p.display_name ilike '%' || search || '%'
     order by u.created_at desc
     limit least(greatest(max_rows, 1), 200);
end $$;

-- 9. Row Level Security for the new tables.
alter table public.site_settings enable row level security;
alter table public.user_roles    enable row level security;
alter table public.profiles      enable row level security;
alter table public.invites       enable row level security;
alter table public.audit_log     enable row level security;

create policy "Public switches are readable" on public.site_settings
  for select using (is_public or public.is_admin());
create policy "Admins change switches" on public.site_settings
  for update using (public.is_admin()) with check (public.is_admin());

create policy "See your own role" on public.user_roles
  for select using (user_id = auth.uid() or public.is_admin());
-- no insert/update/delete policies: only the trigger and set_user_role() write here.

create policy "Public profiles are visible" on public.profiles
  for select using ((is_public and username is not null) or id = auth.uid() or public.is_admin());
create policy "Edit your own profile" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

create policy "Admins manage invites" on public.invites
  for all using (public.is_admin()) with check (public.is_admin());

create policy "Admins read the audit log" on public.audit_log
  for select using (public.is_admin());

-- Column-level limits: members can only change their own presentation fields.
revoke update on public.profiles from anon, authenticated;
grant update (username, display_name, bio, website, avatar_path, cover_path, is_public, onboarded_at)
  on public.profiles to authenticated;
revoke insert, delete on public.profiles from anon, authenticated;
revoke insert, update, delete on public.audit_log from anon, authenticated;
revoke insert, update, delete on public.user_roles from anon, authenticated;
revoke insert, delete on public.site_settings from anon, authenticated;
revoke execute on function public.set_user_role(uuid, public.app_role, boolean, boolean) from anon;
revoke execute on function public.handle_new_user() from anon, authenticated;
revoke execute on function public.admin_stats(), public.admin_users(text, int) from anon;

commit;

-- After applying, the founder makes themselves admin ONCE in the SQL editor
-- (this cannot be done from the website):
--   update public.user_roles set role = 'admin'
--    where user_id = (select id from auth.users where email = '<your email>');
