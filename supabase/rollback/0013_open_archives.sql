-- Undo migration 0013 (Open Archives). Deletes every request and every Open Archives
-- recognition. Contributions that answered a request are kept (only the link is removed).
begin;
delete from public.recognitions where kind = 'archive';
drop function if exists public.fulfil_archive_request(uuid, uuid, text);
drop function if exists public.archive_requests(text);
drop function if exists public.archive_gaps();
drop index if exists public.recognitions_one_per_request;
alter table public.recognitions drop constraint if exists recognitions_archive_check;
alter table public.recognitions drop column if exists archive_request;
alter table public.recognitions drop constraint if exists recognitions_check;
alter table public.recognitions add constraint recognitions_check
  check ((kind = 'featured') = (aesthetic is not null and aesthetic_title is not null));
alter table public.recognitions drop constraint if exists recognitions_kind_check;
alter table public.recognitions add constraint recognitions_kind_check check (kind in ('founding', 'featured'));
drop index if exists public.submissions_archive_idx;
alter table public.submissions drop column if exists archive_id;
drop table if exists public.open_archive_requests;
drop function if exists public.archive_request_guard();
drop function if exists public.log_archive_request();

-- Recognition notes as in 0012.
create or replace function public.notify_recognition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text := (select p.username from public.profiles p where p.id = new.user_id);
begin
  perform public.add_notification(new.user_id, 'recognition',
    case when new.kind = 'founding' then 'You’re now a founding contributor of Rabbit Hole'
         else 'You’re now a featured contributor for ' || new.aesthetic_title end,
    new.reason, case when u is not null then '#u-' || u else null end);
  return new;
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
    'member_follows',      (select count(*) from public.member_follows),
    'onboarded',           (select count(*) from public.profiles where onboarded_at is not null),
    'submissions_pending', (select count(*) from public.submissions where status = 'pending'),
    'submissions_published', (select count(*) from public.submissions where status = 'published'),
    'reports_open',        (select count(*) from public.reports where status in ('open', 'disputed')),
    'suggestions_pending', (select count(*) from public.page_suggestions where status = 'pending'),
    'recognitions',        (select count(*) from public.recognitions),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
