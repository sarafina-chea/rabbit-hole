-- Rabbit Hole, migration 0019: keep members' private settings private (Phase 8 security pass).
--
-- The problem: anyone, even someone not signed in, could read every public member's private
-- settings through the database's web address: their chosen interests, notification choices,
-- whether trail history is on, and when they confirmed they're 18 or over. Row rules (RLS)
-- decided whose profile could be read, but every column of it was readable.
--
-- The fix:
--   * Others (and visitors) can read only the public columns of a public profile.
--   * Each member reads their own full profile with my_profile(), which returns only their row.
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 25).
-- Undo: supabase/rollback/0019_profile_privacy.sql.

begin;

revoke select on public.profiles from anon, authenticated;
grant select (id, username, display_name, bio, website, avatar_path, cover_path, is_public, created_at,
              favorite_aesthetics, avatar_discovery, cover_discovery)
  on public.profiles to anon, authenticated;

-- Your own profile, every column.
create or replace function public.my_profile()
returns setof public.profiles
language sql stable security definer set search_path = '' as $$
  select * from public.profiles where id = auth.uid();
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;

notify pgrst, 'reload schema';
commit;
