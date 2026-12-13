-- Rabbit Hole migration 0020: pictures approved for For You (docs/FORYOU-CREATIVE.md §9).
-- STATUS: run in the Supabase SQL Editor after 0019. Undo: supabase/rollback/0020_foryou_pictures.sql
--
-- * For You shows pictures a person has looked at and approved, so every picture fits its
--   aesthetic (no football shirts for Neo-Y2K, no railway windows for Glassmorphism).
-- * An approved picture is a stored discovery (with its source, creator and licence, from the
--   feed's signed card) whose link to an aesthetic is marked "for_you". Approving stores it,
--   which goes through the website's server, so nobody can invent a picture or a licence.
-- * Pictures an admin turned down are remembered (foryou_skips) so the review queue doesn't
--   offer them again. Turning one down doesn't hide it from the aesthetic's own page.
-- * Admins only. Every change is logged. Nothing existing is changed or deleted.

begin;

alter table public.discovery_aesthetics
  add column for_you       boolean not null default false,
  add column for_you_at    timestamptz,
  add column for_you_title text check (for_you_title is null or (char_length(for_you_title) between 1 and 200 and for_you_title !~ '[[:cntrl:]]'));
create index discovery_aesthetics_for_you_idx on public.discovery_aesthetics (for_you_at desc) where for_you;

-- The existing curation trigger (0006), now also keeping the For You date and logging its changes.
create or replace function public.log_link_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.featured and not old.featured then new.featured_at := now(); end if;
  if not new.featured then new.featured_at := null; end if;
  if new.for_you and not old.for_you then new.for_you_at := now(); end if;
  if not new.for_you then new.for_you_at := null; end if;
  -- Changes made in Studio are logged here; the website's server logs its own, with who asked.
  if auth.uid() is not null and (new.featured is distinct from old.featured or new.hidden is distinct from old.hidden
                                 or new.for_you is distinct from old.for_you) then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'discovery.curate', 'discovery', new.discovery_id::text,
              jsonb_build_object('aesthetic', new.aesthetic, 'featured', new.featured, 'hidden', new.hidden, 'for_you', new.for_you));
  end if;
  return new;
end $$;

-- Admins may take a picture out of For You from Studio (the "Admins curate links" rule, 0006).
grant update (for_you) on public.discovery_aesthetics to authenticated;   -- admins only (RLS)

-- Pictures turned down for For You, so the queue doesn't offer them again.
create table public.foryou_skips (
  media_url  text not null check (media_url ~ '^https://' and char_length(media_url) <= 1000),
  aesthetic  text not null check (aesthetic ~ '^[a-z0-9-]{1,120}$'),
  skipped_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (media_url, aesthetic)
);
create or replace function public.foryou_skip_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.skipped_by := auth.uid(); new.created_at := now();
  if (select count(*) from public.foryou_skips) >= 20000 then raise exception 'There can be up to 20,000 turned-down pictures.'; end if;
  return new;
end $$;
create trigger foryou_skips_guard before insert on public.foryou_skips
  for each row execute function public.foryou_skip_guard();

alter table public.foryou_skips enable row level security;
create policy "Admins see skips" on public.foryou_skips for select using (public.is_admin());
create policy "Admins add skips" on public.foryou_skips for insert with check (public.is_admin());
create policy "Admins remove skips" on public.foryou_skips for delete using (public.is_admin());
revoke all on public.foryou_skips from anon, authenticated;
grant select, insert, delete on public.foryou_skips to authenticated;   -- admins only (RLS)
grant select, insert, update, delete on public.foryou_skips to service_role;
revoke execute on function public.foryou_skip_guard() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
