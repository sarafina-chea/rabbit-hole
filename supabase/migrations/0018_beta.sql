-- Rabbit Hole, migration 0018: the invite-only beta (Phase 8).
--
--   1. Feedback: signed-in members can send an idea, a problem or a kind word from any page.
--      It's private to them and the founder. This is the beta's user research.
--   2. beta_numbers(): real numbers for Studio → Beta. They cover how many people joined and
--      came back, how long moderation takes and how much is waiting, and how close the free
--      database and storage are to their limits. Everything is counted from the database;
--      nothing is estimated or made up.
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 24).
-- Undo: supabase/rollback/0018_beta.sql.

begin;

-- ---------- 1. feedback ----------
create table public.feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('idea', 'problem', 'praise', 'other')),
  message     text not null check (char_length(btrim(message)) between 5 and 2000),
  page        text check (page is null or (char_length(page) <= 200 and page !~ '[[:cntrl:]]')),   -- where they were, if they chose to say
  status      text not null default 'new' check (status in ('new', 'read', 'done')),
  reply       text check (char_length(reply) <= 1000),                  -- the founder's answer; the member sees it
  replied_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index feedback_status_idx on public.feedback (status, created_at desc);
create index feedback_user_idx on public.feedback (user_id, created_at desc);

create or replace function public.feedback_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.status := 'new'; new.reply := null; new.replied_at := null; new.created_at := now();
    if exists (select 1 from public.user_roles r where r.user_id = new.user_id and r.suspended) then
      raise exception 'This account is suspended';
    end if;
    if (select count(*) from public.feedback f where f.user_id = new.user_id and f.created_at > now() - interval '1 day') >= 10 then
      raise exception 'You’ve sent a lot of feedback today. Thank you! Please send more tomorrow.';
    end if;
    if (select count(*) from public.feedback) >= 20000 then
      raise exception 'Feedback is full for now. Please write to us instead.';
    end if;
  else
    new.user_id := old.user_id; new.kind := old.kind; new.message := old.message; new.page := old.page; new.created_at := old.created_at;
    new.reply := nullif(btrim(coalesce(new.reply, '')), '');
    if new.reply is distinct from old.reply then new.replied_at := case when new.reply is null then null else now() end; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger feedback_guard before insert or update on public.feedback
  for each row execute function public.feedback_guard();

create or replace function public.log_feedback() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (new.user_id, 'feedback.insert', 'feedback', new.id::text, jsonb_build_object('kind', new.kind));
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'feedback.' || new.status, 'feedback', new.id::text, jsonb_build_object('from', old.status));
  elsif tg_op = 'DELETE' then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'feedback.delete', 'feedback', old.id::text, jsonb_build_object('kind', old.kind));
  end if;
  return null;
end $$;
create trigger feedback_logged after insert or update or delete on public.feedback
  for each row execute function public.log_feedback();

-- The member is told when the founder replies.
create or replace function public.notify_feedback_reply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reply is not null and new.reply is distinct from old.reply then
    perform public.add_notification(new.user_id, 'reviews', 'The founder replied to your feedback', left(new.reply, 300), '#feedback');
  end if;
  return new;
end $$;
create trigger feedback_reply_notify after update of reply on public.feedback
  for each row execute function public.notify_feedback_reply();

alter table public.feedback enable row level security;
create policy "Your own feedback, or admins" on public.feedback for select
  using (user_id = auth.uid() or public.is_admin());
create policy "Send your own feedback" on public.feedback for insert
  with check (user_id = auth.uid());
create policy "Admins mark feedback" on public.feedback for update
  using (public.is_admin()) with check (public.is_admin());
create policy "Admins delete feedback" on public.feedback for delete
  using (public.is_admin());
revoke all on public.feedback from anon, authenticated;
grant select, insert, delete on public.feedback to authenticated;
grant update (status, reply) on public.feedback to authenticated;

-- ---------- 2. the numbers for Studio → Beta ----------
create or replace function public.beta_numbers()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  storage_bytes bigint := null;
  storage_by_bucket jsonb := '[]'::jsonb;
  hours_sub jsonb; hours_rep jsonb;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;

  -- Files in Supabase Storage, if this project has it.
  if to_regclass('storage.objects') is not null then
    execute $q$select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects$q$ into storage_bytes;
    execute $q$select coalesce(jsonb_agg(jsonb_build_object('bucket', bucket_id, 'files', n, 'bytes', b) order by b desc), '[]'::jsonb)
               from (select bucket_id, count(*) n, coalesce(sum((metadata->>'size')::bigint), 0) b from storage.objects group by bucket_id) x$q$
      into storage_by_bucket;
  end if;

  -- How long a decision takes (last 30 days), in hours: the middle case and the slow end.
  select jsonb_build_object(
      'decided', count(*),
      'median_hours', round((percentile_cont(.5) within group (order by extract(epoch from (reviewed_at - created_at)) / 3600))::numeric, 1),
      'p90_hours', round((percentile_cont(.9) within group (order by extract(epoch from (reviewed_at - created_at)) / 3600))::numeric, 1))
    into hours_sub
    from public.submissions where reviewed_at is not null and reviewed_at > now() - interval '30 days';
  select jsonb_build_object(
      'decided', count(*),
      'median_hours', round((percentile_cont(.5) within group (order by extract(epoch from (resolved_at - created_at)) / 3600))::numeric, 1),
      'p90_hours', round((percentile_cont(.9) within group (order by extract(epoch from (resolved_at - created_at)) / 3600))::numeric, 1))
    into hours_rep
    from public.reports where resolved_at is not null and resolved_at > now() - interval '30 days';

  return jsonb_build_object(
    'people', jsonb_build_object(
      'members', (select count(*) from auth.users),
      'joined_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
      'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
      'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
      'onboarded', (select count(*) from public.profiles where onboarded_at is not null),
      'invites', (select count(*) from public.invites),
      'invite_uses', (select coalesce(sum(uses), 0) from public.invites)),
    'activity_7d', jsonb_build_object(
      'saves', (select count(*) from public.saves where created_at > now() - interval '7 days'),
      'submissions', (select count(*) from public.submissions where created_at > now() - interval '7 days'),
      'trails', (select count(*) from public.trails where created_at > now() - interval '7 days'),
      'reports', (select count(*) from public.reports where created_at > now() - interval '7 days'),
      'feedback', (select count(*) from public.feedback where created_at > now() - interval '7 days')),
    'waiting', jsonb_build_object(
      'submissions', (select count(*) from public.submissions where status = 'pending'),
      'oldest_submission_hours', (select round((extract(epoch from (now() - min(created_at))) / 3600)::numeric, 1) from public.submissions where status = 'pending'),
      'reports', (select count(*) from public.reports where status in ('open', 'disputed')),
      'oldest_report_hours', (select round((extract(epoch from (now() - min(created_at))) / 3600)::numeric, 1) from public.reports where status in ('open', 'disputed')),
      'edits', (select count(*) from public.page_suggestions where status = 'pending'),
      'connections', (select count(*) from public.aesthetic_connections where status = 'pending'),
      'feedback', (select count(*) from public.feedback where status = 'new')),
    'decisions_30d', jsonb_build_object('submissions', hours_sub, 'reports', hours_rep),
    'size', jsonb_build_object(
      'database_bytes', pg_database_size(current_database()),
      'storage_bytes', storage_bytes,
      'storage_buckets', storage_by_bucket,
      'biggest_tables', (select coalesce(jsonb_agg(jsonb_build_object('table', relname, 'bytes', bytes) order by bytes desc), '[]'::jsonb)
                         from (select c.relname, pg_total_relation_size(c.oid) as bytes from pg_class c join pg_namespace n on n.oid = c.relnamespace
                               where n.nspname = 'public' and c.relkind = 'r' order by 2 desc limit 6) t)),
    'feedback', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, count(*) n from public.feedback group by kind) f)
  );
end $$;
revoke all on function public.beta_numbers() from public, anon;
grant execute on function public.beta_numbers() to authenticated;   -- admins only (checked inside)

notify pgrst, 'reload schema';
commit;
