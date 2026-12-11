-- Undo migration 0001. WARNING: this deletes every profile, role, invite, setting and
-- audit entry that 0001 created (accounts themselves stay in auth.users).
-- Take a backup first if any real accounts exist.
begin;
drop trigger if exists on_auth_user_created on auth.users;
drop table if exists public.audit_log, public.invites, public.profiles, public.user_roles, public.site_settings cascade;
drop function if exists public.handle_new_user(), public.set_user_role(uuid, public.app_role, boolean, boolean),
  public.log_setting_change(), public.touch_updated_at(), public.check_invite(text), public.admin_stats(),
  public.admin_users(text, int), public.is_admin(), public.my_role();
drop type if exists public.app_role;
drop policy if exists "Themes are public" on public.rh_designs;
-- The two existing tables keep Row Level Security on: the 2026-12-11 inventory showed
-- it was already on before 0001, so undoing 0001 must not turn it off.
commit;
