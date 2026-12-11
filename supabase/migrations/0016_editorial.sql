-- Rabbit Hole migration 0016: editorial sections (Phase 7, last part).
-- STATUS: run in the Supabase SQL Editor after 0015. Undo: supabase/rollback/0016_editorial.sql
--
-- * The founder picks things for six named sections (the spec):
--     Discovery of the Week   one find, for a week
--     Through Their Eyes      a member's public collection, or a member
--     Forgotten Worlds        aesthetics that deserve more attention
--     Sounds from the Rabbit Hole   music and video finds
--     From the Archives       historical finds
--     Hidden Gems             finds or aesthetics few people have seen
--   Each pick has a short note in the founder's words, shown with it.
-- * Picks are always made by a person (admins), never by a formula, and nothing is shown
--   unless it's really there: a find must be published, a collection public, a member's
--   profile public. If a section has nothing, it isn't shown.
-- * Shown on the home page, on #editorial, and as Discover → Editorial.
-- * Every permission is granted explicitly. Every change is logged.

begin;

create table public.editorial_picks (
  id              uuid primary key default gen_random_uuid(),
  section         text not null check (section in ('discovery_week','through_their_eyes','forgotten_worlds','sounds','from_archives','hidden_gems')),
  target          text not null check (target in ('discovery','aesthetic','collection','member')),
  discovery_id    uuid references public.discoveries(id) on delete cascade,
  aesthetic       text check (aesthetic ~ '^[a-z0-9-]{1,120}$'),
  aesthetic_title text check (char_length(aesthetic_title) between 1 and 200 and aesthetic_title !~ '[[:cntrl:]]'),
  collection_id   uuid references public.collections(id) on delete cascade,
  member_id       uuid references auth.users(id) on delete cascade,
  note            text check (char_length(note) <= 600),          -- the founder's words, shown publicly
  position        int not null default 0,
  starts_at       timestamptz not null default now(),
  ends_at         timestamptz,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  check ((target = 'discovery') = (discovery_id is not null)),
  check ((target = 'aesthetic') = (aesthetic is not null and aesthetic_title is not null)),
  check ((target = 'collection') = (collection_id is not null)),
  check ((target = 'member') = (member_id is not null)),
  check (ends_at is null or ends_at > starts_at),
  -- What each section may hold.
  check (case section
    when 'discovery_week'     then target = 'discovery'
    when 'through_their_eyes' then target in ('collection', 'member')
    when 'forgotten_worlds'   then target = 'aesthetic'
    when 'sounds'             then target = 'discovery'
    when 'from_archives'      then target = 'discovery'
    when 'hidden_gems'        then target in ('discovery', 'aesthetic') end)
);
create index editorial_picks_section_idx on public.editorial_picks (section, position, starts_at desc);

create or replace function public.editorial_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    if (select count(*) from public.editorial_picks) >= 2000 then raise exception 'There can be up to 2,000 picks. Remove old ones first.'; end if;
    -- Discovery of the Week lasts a week unless an end is given.
    if new.section = 'discovery_week' and new.ends_at is null then new.ends_at := new.starts_at + interval '7 days'; end if;
  else
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger editorial_picks_guard before insert or update on public.editorial_picks
  for each row execute function public.editorial_guard();

create or replace function public.log_editorial() returns trigger
language plpgsql security definer set search_path = '' as $$
declare e public.editorial_picks;
begin
  e := case when tg_op = 'DELETE' then old else new end;
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'editorial.' || lower(tg_op), 'editorial_pick', e.id::text,
            jsonb_build_object('section', e.section, 'target', e.target));
  return e;
end $$;
create trigger editorial_picks_logged after insert or update or delete on public.editorial_picks
  for each row execute function public.log_editorial();

alter table public.editorial_picks enable row level security;
create policy "Admins see picks" on public.editorial_picks for select using (public.is_admin());
create policy "Admins add picks" on public.editorial_picks for insert with check (public.is_admin());
create policy "Admins change picks" on public.editorial_picks for update using (public.is_admin()) with check (public.is_admin());
create policy "Admins remove picks" on public.editorial_picks for delete using (public.is_admin());
revoke all on public.editorial_picks from anon, authenticated;
grant select, insert, delete on public.editorial_picks to authenticated;
grant update (note, position, starts_at, ends_at) on public.editorial_picks to authenticated;
revoke execute on function public.editorial_guard(), public.log_editorial() from public, anon, authenticated;

-- What anyone may see: picks that are live now, and only what is really there to show.
create or replace function public.editorial_now()
returns table (id uuid, section text, target text, note text, sort_order int, starts_at timestamptz, ends_at timestamptz, item jsonb)
language sql stable security definer set search_path = '' as $$
  select e.id, e.section, e.target, e.note, e.position, e.starts_at, e.ends_at,
    case e.target
      when 'discovery' then (select to_jsonb(d) - 'fingerprint' from public.discoveries d where d.id = e.discovery_id and d.status = 'published')
      when 'aesthetic' then jsonb_build_object('slug', e.aesthetic, 'title', e.aesthetic_title)
      when 'collection' then (select jsonb_build_object('id', c.id, 'title', c.title, 'description', c.description,
                                'owner', p.username, 'owner_name', p.display_name,
                                'items', (select count(*) from public.collection_items i where i.collection_id = c.id),
                                'cover', (select d.media_url from public.discoveries d where d.id = c.cover_discovery and d.status = 'published'))
                              from public.collections c join public.profiles p on p.id = c.owner
                              where c.id = e.collection_id and c.is_public and p.is_public and p.username is not null)
      when 'member' then (select jsonb_build_object('username', p.username, 'display_name', p.display_name, 'bio', p.bio)
                          from public.profiles p where p.id = e.member_id and p.is_public and p.username is not null)
    end
  from public.editorial_picks e
  where e.starts_at <= now() and (e.ends_at is null or e.ends_at > now())
  order by e.section, e.position, e.starts_at desc
  limit 200
$$;
revoke execute on function public.editorial_now() from public;
grant execute on function public.editorial_now() to anon, authenticated;

notify pgrst, 'reload schema';
commit;
