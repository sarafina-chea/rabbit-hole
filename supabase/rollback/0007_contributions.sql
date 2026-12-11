-- Undo migration 0007. WARNING: deletes every submission and review note. Contributions that
-- were already published stay as discoveries (their rights are marked "unknown"), and pictures
-- in the storage buckets are NOT deleted: remove them in Supabase → Storage if you want to.
begin;
drop table if exists public.submission_notes;
drop table if exists public.submissions;
drop function if exists public.log_submission();
drop function if exists public.valid_slugs(text[]);
update public.discoveries set rights_status = 'unknown' where rights_status = 'contributor_permission';
alter table public.discoveries drop constraint if exists discoveries_rights_status_check;
alter table public.discoveries add constraint discoveries_rights_status_check
  check (rights_status in ('public_domain','open_license','embed_only','link_only','unknown'));

update public.site_settings set description = 'Stop image uploads (off until Phase 5 safeguards exist)' where key = 'uploads_paused';
update public.site_settings set description = 'Stop all contributions (off until Phase 5)' where key = 'submissions_paused';
update public.site_settings set description = 'Nothing publishes without review' where key = 'auto_publish_paused';

-- Put back the Studio numbers from migration 0004.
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

notify pgrst, 'reload schema';
commit;
