-- Undo migration 0003. WARNING: deletes every discovery, save and collection.
-- Accounts, profiles (except the three new columns), invites and settings stay.
begin;
drop trigger if exists profiles_pictures on public.profiles;
alter table public.profiles drop column if exists favorite_aesthetics, drop column if exists avatar_discovery, drop column if exists cover_discovery;
drop table if exists public.collection_items, public.collections, public.saves, public.discovery_aesthetics, public.discoveries cascade;
drop function if exists public.valid_names(text[]), public.discovery_visible(uuid), public.owns_collection(uuid), public.can_see_collection(uuid),
  public.check_profile_pictures(), public.enforce_library_limits(), public.check_collection_cover(), public.clear_collection_cover(),
  public.log_discovery_change();
-- Put back the 0001 version of admin_stats (without the archive numbers).
create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare storage_bytes bigint;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select coalesce(sum((metadata ->> ''size'')::bigint), 0) from storage.objects' into storage_bytes;
  end if;
  return jsonb_build_object(
    'accounts', (select count(*) from auth.users),
    'confirmed', (select count(*) from auth.users where email_confirmed_at is not null),
    'active_7_days', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30_days', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'new_7_days', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'with_username', (select count(*) from public.profiles where username is not null),
    'admins', (select count(*) from public.user_roles where role = 'admin'),
    'restricted', (select count(*) from public.user_roles where restricted or suspended),
    'invites_open', (select count(*) from public.invites where uses < max_uses and (expires_at is null or expires_at > now())),
    'aesthetics_imported', (select count(*) from public.aesthetics),
    'saved_themes', (select count(*) from public.rh_designs),
    'database_bytes', pg_database_size(current_database()),
    'storage_bytes', storage_bytes);
end $$;
commit;
