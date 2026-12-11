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
-- Returns the two existing tables to how they were (assumes RLS was off before; check the
-- inventory result: if it said rls_enabled true, delete these two lines).
alter table public.aesthetics disable row level security;
alter table public.rh_designs disable row level security;
commit;
