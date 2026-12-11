-- Rabbit Hole migration 0003: discoveries, saves, collections, richer profiles.
-- STATUS: run in the Supabase SQL Editor after 0001 and 0002. Undo: supabase/rollback/0003_discoveries_and_library.sql
--
-- * A discovery (picture, song, video, fact...) is stored ONCE, with its creator, source and
--   rights, and linked to any number of aesthetics, saves and collections.
-- * Discoveries are created only by the server (api/rh.js), and only from items the feed
--   itself produced and signed, so nobody can invent a record or a license.
-- * Saves are private. Collections are private unless their owner makes them public.
-- * Taking a discovery down (status other than 'published') hides it everywhere at once:
--   its page, every collection, every library.
-- * Like 0002, every permission is granted explicitly (the project is secure by default).

begin;

-- ---------- discoveries ----------
create table public.discoveries (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in (
                    'image','photograph','illustration','historical_artwork','archival_photograph','historical_object',
                    'fashion_reference','architecture','article','essay','book','film','music_track','album','playlist',
                    'video','historical_fact','design_resource','font','pattern','material','original_work','website')),
  title           text not null check (char_length(title) between 1 and 300),
  note            text check (char_length(note) <= 4000),           -- description or contextual text
  creator         text check (char_length(creator) <= 300),         -- "Created by" (the original creator)
  source_url      text check (source_url is null or source_url ~ '^https://'),
  source_name     text check (char_length(source_name) <= 120),     -- e.g. Wikimedia Commons, Art Institute of Chicago
  media_url       text check (media_url is null or media_url ~ '^https://'),
  width           int check (width is null or width between 1 and 20000),
  height          int check (height is null or height between 1 and 20000),
  date_label      text check (char_length(date_label) <= 80),
  period          text check (char_length(period) <= 80),
  license         text check (char_length(license) <= 120),
  license_url     text check (license_url is null or license_url ~ '^https://'),
  attribution     text check (char_length(attribution) <= 600),     -- the credit line the license asks for
  rights_status   text not null check (rights_status in ('public_domain','open_license','embed_only','link_only','unknown')),
  verification    text not null default 'unverified' check (verification in ('institution','source_declared','unverified','reviewed')),
  commercial_ok   boolean,                                          -- null = not established
  modification_ok boolean,
  origin          text not null default 'external' check (origin in ('editorial','open_archive','community','external')),
  status          text not null default 'published' check (status in ('published','pending','quarantined','removed')),
  fingerprint     text not null unique check (char_length(fingerprint) <= 600),  -- stops duplicates
  discovered_by   uuid references auth.users(id) on delete set null,          -- a member who introduced it (null = found by Rabbit Hole)
  captured_from   text check (captured_from in ('feed','studio','submission')),
  data            jsonb not null default '{}',                      -- the original card, for drawing it the same way
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index discoveries_created_idx on public.discoveries (created_at desc);
create index discoveries_status_idx  on public.discoveries (status);

create table public.discovery_aesthetics (
  discovery_id uuid not null references public.discoveries(id) on delete cascade,
  aesthetic    text not null check (aesthetic ~ '^[a-z0-9-]{1,120}$'),   -- the aesthetic's page slug, as in #t-<slug>
  relationship text not null check (relationship in ('historical_origin','cultural_context','influence',
                                                     'modern_interpretation','personal_expression','adjacent_reference')),
  linked_by    uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  primary key (discovery_id, aesthetic)
);
create index discovery_aesthetics_aesthetic_idx on public.discovery_aesthetics (aesthetic);

-- ---------- library ----------
create table public.saves (
  user_id      uuid not null references auth.users(id) on delete cascade,
  discovery_id uuid not null references public.discoveries(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (user_id, discovery_id)
);
create index saves_discovery_idx on public.saves (discovery_id);

create table public.collections (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null references auth.users(id) on delete cascade,
  title           text not null check (char_length(btrim(title)) between 1 and 120),
  description     text check (char_length(description) <= 1000),
  is_public       boolean not null default false,                   -- private by default
  cover_discovery uuid references public.discoveries(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index collections_owner_idx on public.collections (owner);

create table public.collection_items (
  collection_id uuid not null references public.collections(id) on delete cascade,
  discovery_id  uuid not null references public.discoveries(id) on delete cascade,
  position      int not null default 0,
  note          text check (char_length(note) <= 1000),             -- a private-or-public note, follows the collection
  added_at      timestamptz not null default now(),
  primary key (collection_id, discovery_id)
);
create index collection_items_discovery_idx on public.collection_items (discovery_id);

-- ---------- richer profiles ----------
create or replace function public.valid_names(a text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(char_length(x) between 1 and 80 and x !~ '[[:cntrl:]]'), true) from unnest(a) x;
$$;
alter table public.profiles
  add column favorite_aesthetics text[] not null default '{}'
      check (cardinality(favorite_aesthetics) <= 12 and public.valid_names(favorite_aesthetics)),
  add column avatar_discovery uuid references public.discoveries(id) on delete set null,
  add column cover_discovery  uuid references public.discoveries(id) on delete set null;

-- ---------- helpers ----------
create or replace function public.discovery_visible(d uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.discoveries x where x.id = d and x.status = 'published');
$$;
create or replace function public.owns_collection(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.collections x where x.id = c and x.owner = auth.uid());
$$;
create or replace function public.can_see_collection(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.collections x where x.id = c and (x.is_public or x.owner = auth.uid()))
      or public.is_admin();
$$;

-- Profile and cover pictures must be openly licensed images that are still published.
create or replace function public.check_profile_pictures() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.avatar_discovery is not null and new.avatar_discovery is distinct from old.avatar_discovery
     and not exists (select 1 from public.discoveries d where d.id = new.avatar_discovery and d.status = 'published'
                     and d.media_url is not null and d.rights_status in ('public_domain', 'open_license')) then
    raise exception 'Profile pictures must be openly licensed images';
  end if;
  if new.cover_discovery is not null and new.cover_discovery is distinct from old.cover_discovery
     and not exists (select 1 from public.discoveries d where d.id = new.cover_discovery and d.status = 'published'
                     and d.media_url is not null and d.rights_status in ('public_domain', 'open_license')) then
    raise exception 'Cover images must be openly licensed images';
  end if;
  return new;
end $$;
create trigger profiles_pictures before update on public.profiles
  for each row execute function public.check_profile_pictures();

-- Sensible limits, so one account cannot fill the free database.
create or replace function public.enforce_library_limits() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- One branch per table: each row type only has its own columns.
  if tg_table_name = 'collections' then
    if (select count(*) from public.collections where owner = new.owner) >= 200 then
      raise exception 'You can have up to 200 collections';
    end if;
  elsif tg_table_name = 'collection_items' then
    if (select count(*) from public.collection_items where collection_id = new.collection_id) >= 1000 then
      raise exception 'A collection can hold up to 1,000 discoveries';
    end if;
  elsif tg_table_name = 'saves' then
    if (select count(*) from public.saves where user_id = new.user_id) >= 5000 then
      raise exception 'You can save up to 5,000 discoveries';
    end if;
  end if;
  return new;
end $$;
create trigger collections_limit before insert on public.collections for each row execute function public.enforce_library_limits();
create trigger collection_items_limit before insert on public.collection_items for each row execute function public.enforce_library_limits();
create trigger saves_limit before insert on public.saves for each row execute function public.enforce_library_limits();

-- A collection's cover must be one of its own items; removing that item clears the cover.
create or replace function public.check_collection_cover() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.cover_discovery is not null and not exists (
       select 1 from public.collection_items i where i.collection_id = new.id and i.discovery_id = new.cover_discovery) then
    raise exception 'The cover must be one of the collection''s discoveries';
  end if;
  return new;
end $$;
create trigger collections_cover before update on public.collections
  for each row execute function public.check_collection_cover();
create or replace function public.clear_collection_cover() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.collections set cover_discovery = null
   where id = old.collection_id and cover_discovery = old.discovery_id;
  return old;
end $$;
create trigger collection_items_cover after delete on public.collection_items
  for each row execute function public.clear_collection_cover();

-- Studio changes to a discovery are logged.
create or replace function public.log_discovery_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.updated_at := now();
  if new.status is distinct from old.status then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'discovery.status', 'discovery', new.id::text,
              jsonb_build_object('from', old.status, 'to', new.status, 'title', left(new.title, 120)));
  end if;
  return new;
end $$;
create trigger discoveries_logged before update on public.discoveries
  for each row execute function public.log_discovery_change();

-- Studio overview gains archive and library numbers (still admins only, still real counts).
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
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

-- ---------- Row Level Security ----------
alter table public.discoveries          enable row level security;
alter table public.discovery_aesthetics enable row level security;
alter table public.saves                enable row level security;
alter table public.collections          enable row level security;
alter table public.collection_items     enable row level security;

create policy "Published discoveries are public" on public.discoveries
  for select using (status = 'published' or public.is_admin());
create policy "Admins edit discoveries" on public.discoveries
  for update using (public.is_admin()) with check (public.is_admin());

create policy "Links of visible discoveries are public" on public.discovery_aesthetics
  for select using (public.discovery_visible(discovery_id) or public.is_admin());

create policy "See your own saves" on public.saves
  for select using (user_id = auth.uid());
create policy "Save for yourself" on public.saves
  for insert with check (user_id = auth.uid() and public.discovery_visible(discovery_id));
create policy "Unsave your own" on public.saves
  for delete using (user_id = auth.uid());

create policy "Public or your own collections" on public.collections
  for select using (is_public or owner = auth.uid() or public.is_admin());
create policy "Create your own collections" on public.collections
  for insert with check (owner = auth.uid());
create policy "Edit your own collections" on public.collections
  for update using (owner = auth.uid()) with check (owner = auth.uid());
create policy "Delete your own collections" on public.collections
  for delete using (owner = auth.uid());

create policy "Items of collections you can see" on public.collection_items
  for select using (public.can_see_collection(collection_id));
create policy "Add to your own collections" on public.collection_items
  for insert with check (public.owns_collection(collection_id) and public.discovery_visible(discovery_id));
create policy "Reorder or annotate your own collections" on public.collection_items
  for update using (public.owns_collection(collection_id)) with check (public.owns_collection(collection_id));
create policy "Remove from your own collections" on public.collection_items
  for delete using (public.owns_collection(collection_id));

-- ---------- explicit permissions ----------
revoke all on public.discoveries, public.discovery_aesthetics, public.saves, public.collections, public.collection_items
  from anon, authenticated;
grant select on public.discoveries, public.discovery_aesthetics to anon, authenticated;
grant update (status, title, note, creator, date_label, period, license, license_url, attribution,
              rights_status, verification, commercial_ok, modification_ok) on public.discoveries to authenticated; -- admins (RLS)
grant select, insert, delete on public.saves to authenticated;
grant select on public.collections, public.collection_items to anon;
grant select, insert, update, delete on public.collections, public.collection_items to authenticated;
grant update (favorite_aesthetics, avatar_discovery, cover_discovery) on public.profiles to authenticated;

-- The server (secret key) creates discoveries, links them and records saves; it also logs
-- account deletions. Grant it explicitly too, in case the project does not do so by default.
grant select, insert, update, delete on public.discoveries, public.discovery_aesthetics, public.saves,
  public.collections, public.collection_items to service_role;
grant select, insert on public.audit_log to service_role;
grant usage, select on all sequences in schema public to service_role;
grant select on public.profiles, public.user_roles, public.site_settings, public.invites to service_role;

grant execute on function public.discovery_visible(uuid), public.can_see_collection(uuid) to anon, authenticated;
grant execute on function public.owns_collection(uuid) to authenticated;
grant execute on function public.valid_names(text[]) to anon, authenticated;
revoke execute on function public.check_profile_pictures(), public.enforce_library_limits(), public.check_collection_cover(),
  public.clear_collection_cover(), public.log_discovery_change() from public, anon, authenticated;

-- Tell the API layer to pick up the new tables straight away.
notify pgrst, 'reload schema';

commit;
