-- RETIRED (2026-12-13): the approved-pictures feature was removed before launch; the founder
-- will use an AI picture check instead, as the last step before launch. Run this ONLY if you
-- already ran migration 0020_foryou_pictures.sql; otherwise there is nothing to undo.
-- Undo migration 0020 (pictures approved for For You). For You then has no approved pictures
-- and falls back to its interim rule. The stored pictures themselves (discoveries), their
-- links to aesthetics, featured and hidden marks are all kept.
begin;
drop table if exists public.foryou_skips;
drop function if exists public.foryou_skip_guard();
revoke update (for_you) on public.discovery_aesthetics from authenticated;
-- The curation trigger as it was in 0006.
create or replace function public.log_link_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.featured and not old.featured then new.featured_at := now(); end if;
  if not new.featured then new.featured_at := null; end if;
  if auth.uid() is not null and (new.featured is distinct from old.featured or new.hidden is distinct from old.hidden) then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'discovery.curate', 'discovery', new.discovery_id::text,
              jsonb_build_object('aesthetic', new.aesthetic, 'featured', new.featured, 'hidden', new.hidden));
  end if;
  return new;
end $$;
drop index if exists public.discovery_aesthetics_for_you_idx;
alter table public.discovery_aesthetics drop column if exists for_you_title, drop column if exists for_you_at, drop column if exists for_you;
notify pgrst, 'reload schema';
commit;
