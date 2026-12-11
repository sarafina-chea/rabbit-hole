-- Rabbit Hole migration 0004: following aesthetics, "not for me", interests, Discover.
-- STATUS: run in the Supabase SQL Editor after 0003. Undo: supabase/rollback/0004_follows_and_interests.sql
--
-- * A member can follow an aesthetic, or mark it "not for me" (never both). Both are private.
-- * Interests (art history, fashion, ...) are chosen in the optional welcome step and can be
--   changed or cleared in Settings. They only steer the Discover feed.
-- * Personalization can be switched off; Discover then shows a plain mix for everyone.
-- * The Discover balance (site_settings.feed_weights) becomes readable by the website, so the
--   feed can follow what the founder sets in Studio. It contains only percentages.
-- * Every permission is granted explicitly (the project is secure by default).

begin;

create table public.aesthetic_marks (
  user_id    uuid not null references auth.users(id) on delete cascade,
  aesthetic  text not null check (aesthetic ~ '^[a-z0-9-]{1,120}$'),        -- page slug, as in #t-<slug>
  title      text not null check (char_length(title) between 1 and 200 and title !~ '[[:cntrl:]]'),
  kind       text not null check (kind in ('follow','hide')),
  created_at timestamptz not null default now(),
  primary key (user_id, aesthetic)
);
create index aesthetic_marks_aesthetic_idx on public.aesthetic_marks (aesthetic);

alter table public.profiles
  add column interests text[] not null default '{}'
      check (interests <@ array['art_history','fashion','architecture','music','graphic_design',
                                'internet_culture','interior_design','subcultures','nature']::text[]),
  add column personalize boolean not null default true;

-- One account can't fill the free database.
create or replace function public.enforce_mark_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.aesthetic_marks where user_id = new.user_id) >= 1000 then
    raise exception 'You can follow or hide up to 1,000 aesthetics';
  end if;
  return new;
end $$;
create trigger aesthetic_marks_limit before insert on public.aesthetic_marks
  for each row execute function public.enforce_mark_limit();

alter table public.aesthetic_marks enable row level security;
create policy "See your own marks" on public.aesthetic_marks for select using (user_id = auth.uid());
create policy "Add your own marks" on public.aesthetic_marks for insert with check (user_id = auth.uid());
create policy "Change your own marks" on public.aesthetic_marks for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Remove your own marks" on public.aesthetic_marks for delete using (user_id = auth.uid());

update public.site_settings set is_public = true where key = 'feed_weights';

-- ---------- Studio numbers ----------
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_storage bigint := 0;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select coalesce(sum((metadata->>''size'')::bigint), 0) from storage.objects' into v_storage;
  end if;
  select jsonb_build_object(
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
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       v_storage
  ) into v;
  return v;
end $$;

-- ---------- explicit permissions ----------
revoke all on public.aesthetic_marks from anon, authenticated;
grant select, insert, update, delete on public.aesthetic_marks to authenticated;
grant update (interests, personalize) on public.profiles to authenticated;
grant select, insert, update, delete on public.aesthetic_marks to service_role;
grant execute on function public.admin_stats() to authenticated;
revoke execute on function public.enforce_mark_limit() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
