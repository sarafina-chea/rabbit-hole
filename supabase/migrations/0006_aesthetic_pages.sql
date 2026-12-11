-- Rabbit Hole migration 0006: richer aesthetic pages and Studio tools for them.
-- STATUS: run in the Supabase SQL Editor after 0005. Undo: supabase/rollback/0006_aesthetic_pages.sql
--
-- * aesthetic_pages: the founder's corrections and additions for one aesthetic page:
--   an introduction, a decade, facts marked "documented" (with a source) or
--   "interpretation", hand-picked related aesthetics, and pictures to hide from its feed.
--   Everyone can read them (they're shown on the page); only admins can change them.
-- * Saved finds linked to an aesthetic can be featured (shown first on its page and in
--   Discover's editorial share) or hidden from that page only. Admins only.
-- * Every change is written to the audit log.
-- * Every permission is granted explicitly (the project is secure by default).

begin;

-- Facts: [{ "text": "...", "kind": "documented" | "interpretation", "source": "https://..." }]
create or replace function public.valid_facts(f jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(f) = 'array' and jsonb_array_length(f) <= 30 and coalesce((
    select bool_and(
      jsonb_typeof(x) = 'object'
      and char_length(x ->> 'text') between 1 and 600
      and (x ->> 'kind') in ('documented', 'interpretation')
      and ((x ->> 'source') is null or ((x ->> 'source') ~ '^https://' and char_length(x ->> 'source') <= 500))
      and ((x ->> 'kind') = 'interpretation' or (x ->> 'source') is not null))   -- documented facts need a source
    from jsonb_array_elements(f) x), true);
$$;
create or replace function public.valid_urls(a text[]) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(bool_and(x ~ '^https://' and char_length(x) <= 1000), true) from unnest(a) x;
$$;

create table public.aesthetic_pages (
  aesthetic     text primary key check (aesthetic ~ '^[a-z0-9-]{1,120}$'),   -- the page slug, as in #t-<slug>
  title         text not null check (char_length(title) between 1 and 200),
  intro         text check (char_length(intro) <= 2000),
  intro_kind    text check (intro_kind in ('documented', 'interpretation')),
  intro_source  text check (intro_source is null or (intro_source ~ '^https://' and char_length(intro_source) <= 500)),
  decade        text check (char_length(decade) <= 80),
  facts         jsonb not null default '[]' check (public.valid_facts(facts)),
  related       text[] not null default '{}' check (cardinality(related) <= 24 and public.valid_names(related)),
  hidden_media  text[] not null default '{}' check (cardinality(hidden_media) <= 1000 and public.valid_urls(hidden_media)),
  updated_by    uuid references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  check (intro is null or intro_kind is not null),
  check (intro_kind is distinct from 'documented' or intro_source is not null)
);

alter table public.discovery_aesthetics
  add column featured    boolean not null default false,
  add column hidden      boolean not null default false,
  add column featured_at timestamptz;
create index discovery_aesthetics_featured_idx on public.discovery_aesthetics (featured_at desc) where featured;

-- Logging (and who changed what).
create or replace function public.log_aesthetic_page() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'page.reset', 'aesthetic', old.aesthetic, '{}');
    return old;
  end if;
  new.updated_at := now();
  if auth.uid() is not null then new.updated_by := auth.uid(); end if;
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (coalesce(auth.uid(), new.updated_by), 'page.edit', 'aesthetic', new.aesthetic,
            jsonb_build_object('title', new.title, 'facts', jsonb_array_length(new.facts),
                               'related', cardinality(new.related), 'hidden', cardinality(new.hidden_media)));
  return new;
end $$;
create trigger aesthetic_pages_logged before insert or update on public.aesthetic_pages
  for each row execute function public.log_aesthetic_page();
create trigger aesthetic_pages_reset after delete on public.aesthetic_pages
  for each row execute function public.log_aesthetic_page();

create or replace function public.log_link_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.featured and not old.featured then new.featured_at := now(); end if;
  if not new.featured then new.featured_at := null; end if;
  -- Changes made in Studio are logged here; the website's server logs its own, with who asked.
  if auth.uid() is not null and (new.featured is distinct from old.featured or new.hidden is distinct from old.hidden) then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'discovery.curate', 'discovery', new.discovery_id::text,
              jsonb_build_object('aesthetic', new.aesthetic, 'featured', new.featured, 'hidden', new.hidden));
  end if;
  return new;
end $$;
create trigger discovery_aesthetics_logged before update on public.discovery_aesthetics
  for each row execute function public.log_link_change();

-- Row Level Security
alter table public.aesthetic_pages enable row level security;
create policy "Aesthetic pages are public" on public.aesthetic_pages for select using (true);
create policy "Admins add aesthetic pages" on public.aesthetic_pages for insert with check (public.is_admin());
create policy "Admins edit aesthetic pages" on public.aesthetic_pages for update using (public.is_admin()) with check (public.is_admin());
create policy "Admins reset aesthetic pages" on public.aesthetic_pages for delete using (public.is_admin());
drop policy if exists "Admins curate links" on public.discovery_aesthetics;
create policy "Admins curate links" on public.discovery_aesthetics for update using (public.is_admin()) with check (public.is_admin());

-- Explicit permissions
grant select on public.aesthetic_pages to anon, authenticated;
grant insert, update, delete on public.aesthetic_pages to authenticated;          -- admins only (RLS)
grant update (featured, hidden) on public.discovery_aesthetics to authenticated;  -- admins only (RLS)
grant select, insert, update, delete on public.aesthetic_pages to service_role;
grant execute on function public.valid_facts(jsonb), public.valid_urls(text[]) to anon, authenticated, service_role;
revoke execute on function public.log_aesthetic_page(), public.log_link_change() from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
