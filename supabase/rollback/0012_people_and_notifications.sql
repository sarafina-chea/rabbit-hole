-- Undo migration 0012: removes following people, recognition and notifications.
-- This deletes every follow between members, all recognition and all notifications,
-- and members' notification settings. Contributions, suggestions and reactions stay.
begin;

drop trigger if exists submissions_notify on public.submissions;
drop trigger if exists page_suggestions_notify on public.page_suggestions;
drop trigger if exists reactions_notify on public.reactions;
drop trigger if exists saves_notify on public.saves;

drop table if exists public.notifications;
drop table if exists public.recognitions;
drop table if exists public.member_follows;

drop function if exists public.notify_submission();
drop function if exists public.notify_suggestion();
drop function if exists public.notify_recognition();
drop function if exists public.notify_impact();
drop function if exists public.add_notification(uuid, text, text, text, text);
drop function if exists public.notify_wants(uuid, text);
drop function if exists public.profile_recognitions(uuid);
drop function if exists public.featured_contributors(text);
drop function if exists public.log_recognition();
drop function if exists public.enforce_member_follow_limit();

alter table public.profiles drop column if exists notify;

-- Studio numbers as they were after migration 0011.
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
    'suggestions_pending', (select count(*) from public.page_suggestions where status = 'pending'),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
