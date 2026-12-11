-- Undo migration 0011. WARNING: deletes every suggested edit and the page history.
-- Members keep the level they have now; it just stops changing automatically.
begin;
drop trigger if exists aesthetic_pages_revisions on public.aesthetic_pages;
drop table if exists public.page_suggestions;
drop table if exists public.aesthetic_page_revisions;
drop function if exists public.log_suggestion();
drop function if exists public.keep_page_revision();
drop function if exists public.set_trust_auto(uuid);
drop function if exists public.admin_trust();
drop function if exists public.refresh_trust(uuid);
alter table public.submissions drop column if exists collection_id;
alter table public.user_roles drop column if exists trust_manual;
update public.site_settings set is_public = false where key = 'daily_submissions_new';
delete from public.site_settings where key in ('trust_established_after', 'trust_trusted_after', 'trust_window_days');
update public.site_settings set description = 'Stop all contributions from members (admins can still try it out)' where key = 'submissions_paused';

-- Put back set_user_role from migration 0001 and the Studio numbers from migration 0009.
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
    'follows',             (select count(*) from public.aesthetic_marks where kind = 'follow'),
    'onboarded',           (select count(*) from public.profiles where onboarded_at is not null),
    'submissions_pending', (select count(*) from public.submissions where status = 'pending'),
    'submissions_published', (select count(*) from public.submissions where status = 'published'),
    'reports_open',        (select count(*) from public.reports where status in ('open', 'disputed')),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
