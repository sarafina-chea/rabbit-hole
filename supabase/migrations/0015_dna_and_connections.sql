-- Rabbit Hole migration 0015: Aesthetic DNA and connections between aesthetics (Phase 7, second part).
-- STATUS: run in the Supabase SQL Editor after 0014. Undo: supabase/rollback/0015_dna_and_connections.sql
--
-- * Aesthetic DNA: what an aesthetic is made of (colours, typography, motifs, materials,
--   textures, silhouettes, architecture, periods, artists, designers, influences, music).
--   Each entry is marked "documented" (needs a source), "interpretation" or "editorial
--   suggestion", so the page never presents a modern reading as history. Edited by admins in
--   Studio → Pages; every change keeps the earlier version (page history, migration 0011).
-- * Connections: typed links between two aesthetics, with a short explanation (for example
--   Dark Academia → Gothic, "influence": "..."). Admins add them. Members can suggest them;
--   suggestions wait for review in Studio → Connections and the member is told the outcome.
--   Published connections are shown on both aesthetics' pages and on the map.
-- * Every permission is granted explicitly. Every change is logged.

begin;

-- ---------- 1. DNA ----------
-- [{ "facet": "palette", "text": "Muted browns and deep greens", "kind": "interpretation", "source": null }, ...]
create or replace function public.valid_dna(d jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(d) = 'array' and jsonb_array_length(d) <= 80 and coalesce((
    select bool_and(jsonb_typeof(x) = 'object'
      and (x ->> 'facet') in ('palette','typography','motifs','materials','textures','silhouettes','architecture',
                              'periods','artists','designers','influences','music')
      and char_length(x ->> 'text') between 1 and 300 and (x ->> 'text') !~ '[[:cntrl:]]'
      and (x ->> 'kind') in ('documented','interpretation','editorial')
      and ((x ->> 'source') is null or ((x ->> 'source') ~ '^https://' and char_length(x ->> 'source') <= 500))
      and ((x ->> 'kind') <> 'documented' or (x ->> 'source') is not null))
    from jsonb_array_elements(d) x), true);
$$;
alter table public.aesthetic_pages add column if not exists dna jsonb not null default '[]';
alter table public.aesthetic_pages drop constraint if exists aesthetic_pages_dna_check;
alter table public.aesthetic_pages add constraint aesthetic_pages_dna_check check (public.valid_dna(dna));
-- Admins already have insert and update on aesthetic_pages (migration 0006, RLS admins only).
grant execute on function public.valid_dna(jsonb) to anon, authenticated, service_role;

-- ---------- 2. connections ----------
create table public.aesthetic_connections (
  id           uuid primary key default gen_random_uuid(),
  a            text not null check (a ~ '^[a-z0-9-]{1,120}$'),
  a_title      text not null check (char_length(a_title) between 1 and 200 and a_title !~ '[[:cntrl:]]'),
  b            text not null check (b ~ '^[a-z0-9-]{1,120}$'),
  b_title      text not null check (char_length(b_title) between 1 and 200 and b_title !~ '[[:cntrl:]]'),
  kind         text not null check (kind in ('influence','shared_origins','visual_similarity','fashion','art','music',
                                             'architecture','typography','materials','palette','internet_subculture')),
  explanation  text not null check (char_length(btrim(explanation)) between 10 and 400),
  basis        text not null default 'interpretation' check (basis in ('documented','interpretation')),
  source       text check (source is null or (source ~ '^https://' and char_length(source) <= 500)),
  status       text not null default 'pending' check (status in ('pending','published','declined')),
  review_note  text check (char_length(review_note) <= 600),
  suggested_by uuid references auth.users(id) on delete set null,
  reviewed_by  uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  reviewed_at  timestamptz,
  check (a <> b),
  check (basis <> 'documented' or source is not null)
);
-- One published connection of each kind between two aesthetics (either way round).
create unique index aesthetic_connections_one on public.aesthetic_connections (least(a, b), greatest(a, b), kind) where status = 'published';
create index aesthetic_connections_a_idx on public.aesthetic_connections (a) where status = 'published';
create index aesthetic_connections_b_idx on public.aesthetic_connections (b) where status = 'published';
create index aesthetic_connections_pending_idx on public.aesthetic_connections (created_at) where status = 'pending';

create or replace function public.connection_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if public.is_admin() then
      new.status := coalesce(nullif(new.status, 'pending'), 'published');
      if new.status = 'published' then new.reviewed_by := auth.uid(); new.reviewed_at := now(); end if;
    else
      new.status := 'pending'; new.suggested_by := auth.uid(); new.reviewed_by := null; new.reviewed_at := null; new.review_note := null;
      if (select count(*) from public.aesthetic_connections c where c.suggested_by = auth.uid() and c.created_at > now() - interval '1 day') >= 10 then
        raise exception 'You can suggest up to 10 connections a day';
      end if;
      if exists (select 1 from public.aesthetic_connections c where c.status in ('pending','published') and c.kind = new.kind
                 and least(c.a, c.b) = least(new.a, new.b) and greatest(c.a, c.b) = greatest(new.a, new.b)) then
        raise exception 'That connection is already there or waiting for review';
      end if;
    end if;
  else
    if new.status is distinct from old.status then
      new.reviewed_by := auth.uid(); new.reviewed_at := now();
    end if;
    new.suggested_by := old.suggested_by; new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger aesthetic_connections_guard before insert or update on public.aesthetic_connections
  for each row execute function public.connection_guard();

create or replace function public.log_connection() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.aesthetic_connections;
begin
  c := case when tg_op = 'DELETE' then old else new end;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.explanation = old.explanation and new.kind = old.kind then return c; end if;
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'connection.' || case when tg_op = 'DELETE' then 'removed' when tg_op = 'INSERT' then 'added' else c.status end,
            'connection', c.id::text, jsonb_build_object('a', c.a, 'b', c.b, 'kind', c.kind, 'status', c.status));
  return c;
end $$;
create trigger aesthetic_connections_logged after insert or update or delete on public.aesthetic_connections
  for each row execute function public.log_connection();

-- The member hears what happened to their suggestion (notification kind "edits", migration 0012).
create or replace function public.notify_connection() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.suggested_by is null or new.status = old.status or new.status = 'pending' then return new; end if;
  if new.status = 'published' then
    perform public.add_notification(new.suggested_by, 'edits',
      'Your suggested connection between ' || new.a_title || ' and ' || new.b_title || ' was accepted. You’re credited on both pages.', null, '#t-' || new.a);
  else
    perform public.add_notification(new.suggested_by, 'edits',
      'Your suggested connection between ' || new.a_title || ' and ' || new.b_title || ' wasn’t accepted', new.review_note, '#contribute/mine');
  end if;
  return new;
end $$;
create trigger aesthetic_connections_notify after update of status on public.aesthetic_connections
  for each row execute function public.notify_connection();

alter table public.aesthetic_connections enable row level security;
create policy "Published connections are public" on public.aesthetic_connections for select
  using (status = 'published' or suggested_by = auth.uid() or public.is_admin());
create policy "Members suggest, admins add" on public.aesthetic_connections for insert to authenticated
  with check (public.is_admin() or (status = 'pending' and suggested_by = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.username is not null)
    and not exists (select 1 from public.user_roles r where r.user_id = auth.uid() and (r.restricted or r.suspended))));
create policy "Admins review connections" on public.aesthetic_connections for update using (public.is_admin()) with check (public.is_admin());
create policy "Admins remove connections" on public.aesthetic_connections for delete using (public.is_admin());
create policy "Withdraw your own pending suggestion" on public.aesthetic_connections for delete using (suggested_by = auth.uid() and status = 'pending');
revoke all on public.aesthetic_connections from anon, authenticated;
grant select on public.aesthetic_connections to anon, authenticated;
grant insert (a, a_title, b, b_title, kind, explanation, basis, source, status, suggested_by) on public.aesthetic_connections to authenticated;
grant update (kind, explanation, basis, source, status, review_note) on public.aesthetic_connections to authenticated;
grant delete on public.aesthetic_connections to authenticated;
grant select on public.aesthetic_connections to service_role;
revoke execute on function public.connection_guard(), public.log_connection(), public.notify_connection() from public, anon, authenticated;

-- ---------- 3. the map ----------
-- Published connections within two steps of an aesthetic (at most 300), with who suggested
-- each one (named only if their profile is public).
create or replace function public.connection_graph(slug text)
returns table (id uuid, a text, a_title text, b text, b_title text, kind text, explanation text, basis text, source text, credit text)
language sql stable security definer set search_path = '' as $$
  with near as (
    select case when c.a = slug then c.b else c.a end as s
    from public.aesthetic_connections c where c.status = 'published' and (c.a = slug or c.b = slug)
  ), ring as (select slug as s union select s from near)
  select c.id, c.a, c.a_title, c.b, c.b_title, c.kind, c.explanation, c.basis, c.source,
         case when p.is_public then p.username end
  from public.aesthetic_connections c left join public.profiles p on p.id = c.suggested_by
  where c.status = 'published' and (c.a in (select s from ring) or c.b in (select s from ring))
  order by (c.a = slug or c.b = slug) desc, c.created_at
  limit 300
$$;
revoke execute on function public.connection_graph(text) from public;
grant execute on function public.connection_graph(text) to anon, authenticated;

-- ---------- 4. Studio overview ----------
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
    'trails_saved',        (select count(*) from public.trails),
    'trails_shared',       (select count(*) from public.trails where is_public),
    'connections',         (select count(*) from public.aesthetic_connections where status = 'published'),
    'connections_pending', (select count(*) from public.aesthetic_connections where status = 'pending'),
    'database_bytes',      pg_database_size(current_database()),
    'storage_bytes',       storage_bytes);
end $$;

notify pgrst, 'reload schema';
commit;
