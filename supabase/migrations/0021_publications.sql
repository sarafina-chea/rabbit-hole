-- Rabbit Hole migration 0021: publications (docs/FORYOU-CREATIVE.md §3, §7, §8).
-- STATUS: run in the Supabase SQL Editor after 0019. (0020 was retired: see its rollback file.)
-- Undo: supabase/rollback/0021_publications.sql
--
-- * One table for all five formats: Take, Edit, Find, Original, Manifesto. What a format needs
--   is checked when it's sent for review or published, so a simple picture or a two-sentence
--   Take needs very little.
-- * Where it came from (origin):
--     member     written by a member
--     editorial  Rabbit Hole Editorial (written by an admin, shown as "Rabbit Hole Editorial")
--     external   an editorial recommendation of something elsewhere (a Reddit thread, an
--                article): the original's address, platform and author are required, and
--                they are never shown as a Rabbit Hole member
--     archive    an archival reference (Wikipedia, Commons, museums), credited
--     demo       a labelled demonstration for the private preview: ADMINS ONLY, enforced here,
--                so it can never appear to visitors or members
-- * Seed content (is_seed) can be retired from For You (retired_at) without deleting it; its
--   own page keeps working. feed_eligible takes anything out of For You.
-- * Members write their own drafts and send them for review; only admins publish, and the
--   database enforces it. Members can't set origin, seed, preview, review or publish fields.
--   Pictures are added only by admins or the website's server (member uploads go through
--   screening and a private bucket, as with contributions), never straight from a browser.
-- * Every status change is logged. Nothing existing is changed.

begin;

create table public.publications (
  id            uuid primary key default gen_random_uuid(),
  format        text not null check (format in ('take', 'edit', 'find', 'original', 'manifesto')),
  origin        text not null default 'member' check (origin in ('member', 'editorial', 'external', 'archive', 'demo')),
  author        uuid not null references auth.users(id) on delete cascade,   -- for editorial: the admin who wrote it
  title         text check (title is null or (char_length(btrim(title)) between 1 and 200 and title !~ '[[:cntrl:]]')),
  dek           text check (char_length(dek) <= 400),            -- a one-line summary, or a caption
  body          text check (char_length(body) <= 40000),         -- paragraphs with light formatting (see js/publications.js)
  cover_url     text check (cover_url is null or (cover_url ~ '^https://' and char_length(cover_url) <= 1000)),
  cover_alt     text check (char_length(cover_alt) <= 300),
  links         jsonb not null default '[]' check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 20),
  source        jsonb check (source is null or (jsonb_typeof(source) = 'object' and coalesce(source ->> 'url', '') ~ '^https://' and char_length(source::text) <= 2000)),
  attribution   text check (char_length(attribution) <= 600),
  license       text check (char_length(license) <= 120),
  aesthetics       text[] not null default '{}' check (cardinality(aesthetics) <= 5 and public.valid_slugs(aesthetics)),
  aesthetic_titles text[] not null default '{}' check (cardinality(aesthetic_titles) = cardinality(aesthetics)),
  concept       text check (concept is null or (char_length(btrim(concept)) between 1 and 120 and concept !~ '[[:cntrl:]]')),  -- a Manifesto's proposed aesthetic
  status        text not null default 'draft' check (status in ('draft', 'pending', 'published', 'changes_requested', 'rejected', 'removed')),
  review_note   text check (char_length(review_note) <= 1000),   -- shown to the author
  reviewed_by   uuid references auth.users(id) on delete set null,
  reviewed_at   timestamptz,
  feed_eligible boolean not null default true,
  is_seed       boolean not null default false,
  preview_only  boolean not null default false,
  published_at  timestamptz,
  retired_at    timestamptz,                                      -- out of For You; the page stays
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (origin <> 'demo' or (preview_only and is_seed)),
  check (origin <> 'external' or source is not null),
  check (format <> 'manifesto' or concept is not null or status = 'draft')
);
create index publications_feed_idx on public.publications (published_at desc) where status = 'published';
create index publications_author_idx on public.publications (author, created_at desc);
create index publications_aesthetics_idx on public.publications using gin (aesthetics);

create table public.publication_images (
  id             uuid primary key default gen_random_uuid(),
  publication_id uuid not null references public.publications(id) on delete cascade,
  position       int not null default 0 check (position between 0 and 99),
  url            text not null check (url ~ '^https://' and char_length(url) <= 1000),
  alt            text not null check (char_length(btrim(alt)) between 1 and 300),   -- every picture is described
  caption        text check (char_length(caption) <= 600),
  credit         text check (char_length(credit) <= 300),
  license        text check (char_length(license) <= 120),
  source_url     text check (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 1000)),
  width          int check (width is null or width between 1 and 20000),
  height         int check (height is null or height between 1 and 20000),
  created_at     timestamptz not null default now(),
  unique (publication_id, position)
);

-- What each format needs before it can be sent for review or published.
create or replace function public.publication_ready(p public.publications) returns text
language plpgsql stable security definer set search_path = '' as $$
declare pics int := (select count(*) from public.publication_images i where i.publication_id = p.id);
begin
  case p.format
    when 'take' then
      if coalesce(btrim(p.body), '') = '' then return 'A Take needs some writing.'; end if;
    when 'edit' then
      if pics < 2 then return 'An Edit needs at least two pictures.'; end if;
      if coalesce(btrim(p.title), '') = '' then return 'An Edit needs a title.'; end if;
    when 'find' then
      if p.source is null and jsonb_array_length(p.links) = 0 then return 'A Find needs a link to what you found.'; end if;
    when 'original' then
      if pics = 0 and p.cover_url is null then return 'An Original needs a picture of what you made.'; end if;
    when 'manifesto' then
      if p.concept is null then return 'A Manifesto needs the name of its idea.'; end if;
      if coalesce(btrim(p.body), '') = '' then return 'A Manifesto needs some writing.'; end if;
  end case;
  if p.cover_url is not null and coalesce(btrim(p.cover_alt), '') = '' then return 'Describe the cover picture.'; end if;
  return null;
end $$;

create or replace function public.publication_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  admin boolean := public.is_admin();
  server boolean := auth.uid() is null;     -- the website's server (service key) or the SQL editor
  why text;
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
    if not server then new.author := auth.uid(); end if;
  else
    new.author := old.author; new.created_at := old.created_at;
  end if;

  if not admin and not server then
    -- Members: their own words only; everything about review and placement stays as it was.
    if exists (select 1 from public.user_roles r where r.user_id = auth.uid() and (r.restricted or r.suspended)) then
      raise exception 'This account can''t publish right now.';
    end if;
    if tg_op = 'UPDATE' and old.status = 'removed' then raise exception 'This was taken down and can''t be changed.'; end if;
    new.origin := 'member'; new.source := null;
    if tg_op = 'INSERT' then
      new.is_seed := false; new.preview_only := false; new.feed_eligible := true; new.retired_at := null;
      new.cover_url := null; new.cover_alt := null; new.review_note := null; new.reviewed_by := null; new.reviewed_at := null; new.published_at := null;
      if (select count(*) from public.publications where author = auth.uid() and created_at > now() - interval '1 day') >= 30 then
        raise exception 'You can start up to 30 a day. Try again tomorrow.';
      end if;
    else
      new.is_seed := old.is_seed; new.preview_only := old.preview_only; new.feed_eligible := old.feed_eligible; new.retired_at := old.retired_at;
      new.cover_url := old.cover_url; new.cover_alt := coalesce(new.cover_alt, old.cover_alt);
      new.review_note := old.review_note; new.reviewed_by := old.reviewed_by; new.reviewed_at := old.reviewed_at; new.published_at := old.published_at;
    end if;
    if new.status not in ('draft', 'pending') then
      -- A member may keep a published post published only if nothing they wrote changed.
      if not (tg_op = 'UPDATE' and new.status = old.status
              and (new.title, new.dek, new.body, new.links, new.aesthetics, new.concept, new.format)
                  is not distinct from (old.title, old.dek, old.body, old.links, old.aesthetics, old.concept, old.format)) then
        -- Changing a published post sends it back for review.
        if tg_op = 'UPDATE' and old.status in ('published', 'changes_requested', 'rejected', 'pending') then new.status := 'pending';
        else raise exception 'Only the editors can publish. Send it for review instead.'; end if;
      end if;
    end if;
  else
    -- Admins and the server: Rabbit Hole Editorial and seed content.
    if new.origin = 'external' and new.source is null then raise exception 'An outside recommendation needs the original''s address (source).'; end if;
    if new.origin = 'demo' then new.preview_only := true; new.is_seed := true; end if;
    if new.status in ('published', 'changes_requested', 'rejected', 'removed')
       and (tg_op = 'INSERT' or new.status is distinct from old.status) then
      new.reviewed_by := coalesce(auth.uid(), new.reviewed_by); new.reviewed_at := now();
    end if;
  end if;

  if new.status = 'published' and new.published_at is null then new.published_at := now(); end if;
  if new.status in ('pending', 'published') and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    why := public.publication_ready(new);
    if why is not null then raise exception '%', why; end if;
  end if;
  return new;
end $$;
create trigger publications_guard before insert or update on public.publications
  for each row execute function public.publication_guard();

create or replace function public.log_publication() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status or new.retired_at is distinct from old.retired_at
     or new.feed_eligible is distinct from old.feed_eligible then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'publication.' || case when tg_op = 'INSERT' then 'created' else new.status end, 'publication', new.id::text,
              jsonb_build_object('format', new.format, 'origin', new.origin, 'status', new.status,
                                 'retired', new.retired_at is not null, 'feed', new.feed_eligible));
  end if;
  return null;
end $$;
create trigger publications_logged after insert or update on public.publications
  for each row execute function public.log_publication();

-- Up to 30 pictures in one publication.
create or replace function public.publication_image_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.publication_images where publication_id = new.publication_id) >= 30 then
    raise exception 'A publication can hold up to 30 pictures.';
  end if;
  return new;
end $$;
create trigger publication_images_guard before insert on public.publication_images
  for each row execute function public.publication_image_guard();

-- Who may see a publication: published ones (never demos) to everyone; your own to you; all to admins.
create or replace function public.publication_visible(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.publications p where p.id = pid and (
    (p.status = 'published' and not p.preview_only) or p.author = auth.uid() or public.is_admin()));
$$;

alter table public.publications enable row level security;
alter table public.publication_images enable row level security;
create policy "Published, your own, or admin" on public.publications for select
  using ((status = 'published' and not preview_only) or author = auth.uid() or public.is_admin());
create policy "Write your own drafts" on public.publications for insert
  with check (author = auth.uid() or public.is_admin());
create policy "Change your own, or admin" on public.publications for update
  using (author = auth.uid() or public.is_admin()) with check (author = auth.uid() or public.is_admin());
create policy "Delete your own, or admin" on public.publications for delete
  using (author = auth.uid() or public.is_admin());
create policy "Pictures of visible publications" on public.publication_images for select
  using (public.publication_visible(publication_id));
create policy "Admins add pictures" on public.publication_images for insert with check (public.is_admin());
create policy "Admins change pictures" on public.publication_images for update using (public.is_admin()) with check (public.is_admin());
create policy "Remove pictures from your own, or admin" on public.publication_images for delete
  using (public.is_admin() or exists (select 1 from public.publications p where p.id = publication_id and p.author = auth.uid() and p.status <> 'removed'));

revoke all on public.publications, public.publication_images from anon, authenticated;
grant select on public.publications, public.publication_images to anon, authenticated;
grant insert, update, delete on public.publications to authenticated;
grant insert, update, delete on public.publication_images to authenticated;   -- admins only, except removing your own (RLS)
grant select, insert, update, delete on public.publications, public.publication_images to service_role;
revoke execute on function public.publication_guard(), public.log_publication(), public.publication_image_guard() from public, anon, authenticated;
revoke execute on function public.publication_ready(public.publications) from public, anon;
grant execute on function public.publication_ready(public.publications) to authenticated, service_role;
revoke execute on function public.publication_visible(uuid) from public;
grant execute on function public.publication_visible(uuid) to anon, authenticated, service_role;

-- How far For You has moved from seed content to the community (§8). Stage 1: private preview
-- (admins also see demos). 2: early public beta (no demos anywhere). 3: growing community
-- (community work first). 4: established (seed content only when nothing else fits).
insert into public.site_settings (key, value, is_public, description) values
  ('foryou_stage', '1', true, 'For You: 1 private preview (admins see labelled demos), 2 early beta (no demos), 3 growing community, 4 established community')
on conflict (key) do nothing;

notify pgrst, 'reload schema';
commit;
