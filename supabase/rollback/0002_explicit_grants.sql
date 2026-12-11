-- Undo migration 0002 (accounts stop working again; nothing is deleted).
begin;
revoke select on public.profiles from anon, authenticated;
revoke update on public.profiles from authenticated;
revoke select, update on public.site_settings from anon, authenticated;
revoke select on public.user_roles from authenticated;
revoke select, insert, update, delete on public.invites from authenticated;
revoke select on public.audit_log from authenticated;
revoke select on public.rh_designs from anon, authenticated;
revoke execute on function public.is_admin(), public.my_role(), public.check_invite(text), public.admin_stats(),
  public.admin_users(text, int), public.set_user_role(uuid, public.app_role, boolean, boolean) from anon, authenticated;
commit;
