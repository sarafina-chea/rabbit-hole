-- Undo migration 0015 (Aesthetic DNA and connections). Deletes every connection (and pending
-- suggestion) and every page's DNA. The rest of each page is kept.
begin;
drop function if exists public.connection_graph(text);
drop table if exists public.aesthetic_connections;
drop function if exists public.connection_guard();
drop function if exists public.log_connection();
drop function if exists public.notify_connection();
alter table public.aesthetic_pages drop constraint if exists aesthetic_pages_dna_check;
alter table public.aesthetic_pages drop column if exists dna;
drop function if exists public.valid_dna(jsonb);

-- Studio overview as in 0013.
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
    'archive_open',        (select count(*) from public.open_archive_requests where status = 'open'),
    'archive_filled',      (select count(*) from public.open_archive_requests where status = 'fulfilled'),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
