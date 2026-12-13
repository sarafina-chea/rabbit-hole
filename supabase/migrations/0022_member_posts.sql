-- Rabbit Hole, migration 0022: members' posts (docs/FORYOU-CREATIVE.md stage 4).
--
-- 1. Upvotes. One per member per post. Members can't upvote their own posts. Who upvoted
--    stays private: everyone sees only the count, through publication_vote_counts().
-- 2. Members' pictures. Members don't write picture rows themselves: the website's server
--    does, after checking them (api/_publish.js). A picture a member uploads waits in private
--    storage (file_path) until an editor publishes the post; only then does it get a public url.
-- 3. Reporting posts, like trails, collections and profiles (migration 0017). Taking one down
--    sets its status to "removed".
-- 4. The sample "demo" posts are deleted (the founder asked for this on 2026-12-13).
-- 5. A switch for making the new For You everyone's For You (off until the founder turns it on).
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 27).
-- Undo: supabase/rollback/0022_member_posts.sql (it can't bring the demo posts back).

begin;

-- ---------- 1. upvotes ----------
create table public.publication_votes (
  publication_id uuid not null references public.publications(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  created_at     timestamptz not null default now(),
  primary key (publication_id, user_id)
);
create index publication_votes_user_idx on public.publication_votes (user_id, created_at desc);

-- Only a published, public post by someone else; not from a restricted or suspended account.
create or replace function public.can_vote(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and exists (select 1 from public.publications p
                 where p.id = pid and p.status = 'published' and not p.preview_only and p.author <> auth.uid())
     and not exists (select 1 from public.user_roles r where r.user_id = auth.uid() and (r.restricted or r.suspended));
$$;

alter table public.publication_votes enable row level security;
create policy "See your own upvotes" on public.publication_votes for select using (user_id = auth.uid());
create policy "Upvote a published post by someone else" on public.publication_votes for insert
  with check (user_id = auth.uid() and public.can_vote(publication_id));
create policy "Take back your upvote" on public.publication_votes for delete using (user_id = auth.uid());
revoke all on public.publication_votes from anon, authenticated;
grant select, insert, delete on public.publication_votes to authenticated;
grant select, insert, delete on public.publication_votes to service_role;

-- How many upvotes each post has (only posts this person may see). Up to 500 at a time.
create or replace function public.publication_vote_counts(ids uuid[]) returns table (publication_id uuid, votes int)
language sql stable security definer set search_path = '' as $$
  select v.publication_id, count(*)::int
  from public.publication_votes v
  where v.publication_id = any (ids[1:500]) and public.publication_visible(v.publication_id)
  group by v.publication_id;
$$;
revoke execute on function public.publication_vote_counts(uuid[]) from public;
grant execute on function public.publication_vote_counts(uuid[]) to anon, authenticated, service_role;
revoke execute on function public.can_vote(uuid) from public, anon;
grant execute on function public.can_vote(uuid) to authenticated, service_role;

-- ---------- 2. members' pictures ----------
-- An uploaded picture waiting for review has a private file_path and no url yet.
alter table public.publication_images alter column url drop not null;
alter table public.publication_images add column file_path text
  check (file_path is null or (file_path ~ '^pub/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'));
alter table public.publication_images add column file_type text
  check (file_type is null or file_type in ('image/jpeg', 'image/png', 'image/webp'));
alter table public.publication_images add constraint publication_images_has_picture
  check (url is not null or file_path is not null);
-- "I made this" pictures record the licence the member chose (shown with the picture).
alter table public.publication_images add column own_work boolean not null default false;

-- ---------- 3. reporting posts ----------
alter table public.reports add column publication_id uuid references public.publications(id) on delete cascade;
create index reports_publication_idx on public.reports (publication_id) where publication_id is not null;
alter table public.reports drop constraint reports_subject_check;
alter table public.reports add constraint reports_subject_check
  check (subject in ('discovery', 'trail', 'collection', 'profile', 'publication'));
alter table public.reports drop constraint reports_one_subject;
alter table public.reports add constraint reports_one_subject check (
      (subject = 'discovery')   = (discovery_id is not null)
  and (subject = 'trail')       = (trail_id is not null)
  and (subject = 'collection')  = (collection_id is not null)
  and (subject = 'profile')     = (profile_id is not null)
  and (subject = 'publication') = (publication_id is not null)
  and (subject = 'discovery' or kind = 'report'));

create or replace function public.log_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tid text := coalesce(new.discovery_id, new.trail_id, new.collection_id, new.profile_id, new.publication_id)::text;
        ttype text := case new.subject when 'profile' then 'user' else new.subject end;
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (coalesce(auth.uid(), new.reporter_id), 'report.' || new.kind, ttype, tid,
              jsonb_build_object('reason', new.reason, 'report', new.id));
  elsif new.status is distinct from old.status then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (coalesce(auth.uid(), new.resolved_by), 'report.' || new.status, ttype, tid,
              jsonb_build_object('from', old.status, 'reason', new.reason, 'report', new.id));
  end if;
  return new;
end $$;

-- ---------- 4. the sample posts go ----------
delete from public.publications where origin = 'demo';

-- ---------- 5. the launch switch ----------
insert into public.site_settings (key, value, is_public, description) values
  ('foryou_v2_default', 'false', true, 'For You: true makes the new For You (with posts) everyone''s For You. ?foryou=old still shows the old one.')
on conflict (key) do nothing;

notify pgrst, 'reload schema';
commit;
