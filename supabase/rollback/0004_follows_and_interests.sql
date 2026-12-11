-- Undo migration 0004. WARNING: deletes every follow, "not for me" mark and chosen interest.
begin;
drop table if exists public.aesthetic_marks;
drop function if exists public.enforce_mark_limit();
alter table public.profiles drop column if exists interests, drop column if exists personalize;
update public.site_settings set is_public = false where key = 'feed_weights';

-- Put back the Studio numbers from migration 0003.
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
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;
grant execute on function public.admin_stats() to authenticated;

notify pgrst, 'reload schema';
commit;
