-- Undo migration 0022 (members' posts). DELETES every upvote and every report about a post,
-- and every picture still waiting in private storage (rows without a public url).
-- It can't bring back the demo posts 0022 deleted (supabase/seed is gone; they were samples).
begin;
drop table if exists public.publication_votes;
drop function if exists public.publication_vote_counts(uuid[]);
drop function if exists public.can_vote(uuid);

delete from public.publication_images where url is null;
alter table public.publication_images drop constraint if exists publication_images_has_picture;
alter table public.publication_images drop column if exists file_path;
alter table public.publication_images drop column if exists file_type;
alter table public.publication_images drop column if exists own_work;
alter table public.publication_images alter column url set not null;

delete from public.reports where subject = 'publication';
alter table public.reports drop constraint reports_one_subject;
alter table public.reports add constraint reports_one_subject check (
      (subject = 'discovery')  = (discovery_id is not null)
  and (subject = 'trail')      = (trail_id is not null)
  and (subject = 'collection') = (collection_id is not null)
  and (subject = 'profile')    = (profile_id is not null)
  and (subject = 'discovery' or kind = 'report'));
alter table public.reports drop constraint reports_subject_check;
alter table public.reports add constraint reports_subject_check
  check (subject in ('discovery', 'trail', 'collection', 'profile'));
alter table public.reports drop column if exists publication_id;
create or replace function public.log_report() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tid text := coalesce(new.discovery_id, new.trail_id, new.collection_id, new.profile_id)::text;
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

delete from public.site_settings where key = 'foryou_v2_default';
notify pgrst, 'reload schema';
commit;
