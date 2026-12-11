-- Rabbit Hole migration 0002: explicit permissions for the website's roles.
--
-- Why: newer Supabase projects are "secure by default". New tables and functions are NOT
-- automatically usable by the website (roles anon = visitors, authenticated = signed-in
-- people). Migration 0001 assumed they were, so saving a profile failed with
-- "permission denied for table profiles". This grants exactly what the site needs.
-- Row Level Security from 0001 still decides WHICH rows each person may see or change.
--
-- Safe to run more than once. Undo: supabase/rollback/0002_explicit_grants.sql

begin;

-- The website never needs to empty, reference or trigger on these tables; the live project
-- grants those by default (seen in the 2026-12-11 check), so take them away.
revoke truncate, references, trigger on public.profiles, public.site_settings, public.user_roles,
  public.invites, public.audit_log from anon, authenticated;

-- Tables: who may even try (RLS then filters rows).
grant select on public.profiles      to anon, authenticated;          -- public profiles; RLS hides private ones
grant update (username, display_name, bio, website, avatar_path, cover_path, is_public, onboarded_at)
             on public.profiles      to authenticated;                 -- only your own row (RLS)
grant select on public.site_settings to anon, authenticated;           -- only switches marked public (RLS)
grant update (value) on public.site_settings to authenticated;         -- admins only (RLS)
grant select on public.user_roles    to authenticated;                 -- only your own role (RLS)
grant select, insert, update, delete on public.invites to authenticated; -- admins only (RLS)
grant select on public.audit_log     to authenticated;                 -- admins only (RLS)
grant select on public.rh_designs    to anon, authenticated;           -- saved themes are public

-- Functions used inside the security rules must be callable by whoever the rule checks.
grant execute on function public.is_admin()                to anon, authenticated;
grant execute on function public.my_role()                 to authenticated;
grant execute on function public.check_invite(text)        to anon, authenticated;
grant execute on function public.admin_stats()             to authenticated;   -- refuses non-admins itself
grant execute on function public.admin_users(text, int)    to authenticated;   -- refuses non-admins itself
grant execute on function public.set_user_role(uuid, public.app_role, boolean, boolean) to authenticated; -- refuses non-admins itself
grant usage on type public.app_role to anon, authenticated;

commit;
