-- Rabbit Hole migration 0014: Rabbit Trails (Phase 7, first part).
-- STATUS: run in the Supabase SQL Editor after 0013. Undo: supabase/rollback/0014_rabbit_trails.sql
--
-- * Path history: while a signed-in member follows links from one aesthetic to the next, the
--   path (e.g. Balletcore → Romanticism → Pre-Raphaelites) is kept in their private history.
--   Only they can see it. They can switch recording off, and clear it, at any time. Only the
--   newest 100 paths are kept. History is never shown on profiles.
-- * Saved trails: a member can save a path as a named trail, rename it, add a note, delete it,
--   and optionally share it. A shared trail can be opened by anyone with its link and is listed
--   on the member's profile if the profile is public. Trails are private unless shared.
-- * Every permission is granted explicitly.

begin;

-- Steps: [{ "slug": "balletcore", "title": "Balletcore" }, ...]
create or replace function public.valid_steps(s jsonb, lo int) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(s) = 'array' and jsonb_array_length(s) between lo and 60 and coalesce((
    select bool_and(jsonb_typeof(x) = 'object'
      and (x ->> 'slug') ~ '^[a-z0-9-]{1,120}$'
      and char_length(x ->> 'title') between 1 and 200 and (x ->> 'title') !~ '[[:cntrl:]]')
    from jsonb_array_elements(s) x), true);
$$;

alter table public.profiles add column if not exists record_trails boolean not null default true;
grant update (record_trails) on public.profiles to authenticated;

-- ---------- 1. history (private) ----------
create table public.trail_history (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  steps      jsonb not null check (public.valid_steps(steps, 2)),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index trail_history_user_idx on public.trail_history (user_id, updated_at desc);

create or replace function public.trail_history_keep() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    delete from public.trail_history h where h.user_id = new.user_id and h.id not in (
      select x.id from public.trail_history x where x.user_id = new.user_id order by x.updated_at desc limit 99);
  else
    new.updated_at := now(); new.user_id := old.user_id; new.started_at := old.started_at;
  end if;
  return new;
end $$;
create trigger trail_history_keep before insert or update on public.trail_history
  for each row execute function public.trail_history_keep();

alter table public.trail_history enable row level security;
create policy "Your own history" on public.trail_history for select using (user_id = auth.uid());
create policy "Recorded only when you allow it" on public.trail_history for insert
  with check (user_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.record_trails));
create policy "Your own history: update" on public.trail_history for update
  using (user_id = auth.uid()) with check (user_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.record_trails));
create policy "Your own history: clear" on public.trail_history for delete using (user_id = auth.uid());
revoke all on public.trail_history from anon, authenticated;
grant select, insert, delete on public.trail_history to authenticated;
grant update (steps) on public.trail_history to authenticated;

-- ---------- 2. saved trails ----------
create table public.trails (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null references auth.users(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 120 and title !~ '[[:cntrl:]]'),
  note       text check (char_length(note) <= 600),
  steps      jsonb not null check (public.valid_steps(steps, 2)),
  is_public  boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index trails_owner_idx on public.trails (owner, updated_at desc);

create or replace function public.trails_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.trails t where t.owner = new.owner) >= 300 then
      raise exception 'You can save up to 300 trails';
    end if;
  else
    new.updated_at := now(); new.owner := old.owner; new.created_at := old.created_at;
  end if;
  return new;
end $$;
create trigger trails_guard before insert or update on public.trails
  for each row execute function public.trails_guard();

alter table public.trails enable row level security;
create policy "Your own trails" on public.trails for select using (owner = auth.uid());
create policy "Save your own trails" on public.trails for insert with check (owner = auth.uid());
create policy "Change your own trails" on public.trails for update using (owner = auth.uid()) with check (owner = auth.uid());
create policy "Delete your own trails" on public.trails for delete using (owner = auth.uid());
revoke all on public.trails from anon, authenticated;
grant select, insert, delete on public.trails to authenticated;
grant update (title, note, steps, is_public) on public.trails to authenticated;

-- ---------- 3. what others may see ----------
-- One shared trail, by its link. Its maker is named only if their profile is public.
create or replace function public.shared_trail(trail uuid)
returns table (id uuid, title text, note text, steps jsonb, created_at timestamptz, username text, display_name text, mine boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, t.note, t.steps, t.created_at,
         case when p.is_public then p.username end, case when p.is_public then p.display_name end,
         t.owner = auth.uid()
  from public.trails t left join public.profiles p on p.id = t.owner
  where t.id = trail and (t.is_public or t.owner = auth.uid())
$$;
-- Shared trails on a public profile.
create or replace function public.profile_trails(target uuid)
returns table (id uuid, title text, steps jsonb, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select t.id, t.title, t.steps, t.created_at
  from public.trails t join public.profiles p on p.id = t.owner
  where t.owner = target and t.is_public and p.is_public and p.username is not null
  order by t.updated_at desc
  limit 60
$$;
revoke execute on function public.shared_trail(uuid), public.profile_trails(uuid) from public;
grant execute on function public.shared_trail(uuid), public.profile_trails(uuid) to anon, authenticated;
revoke execute on function public.trail_history_keep(), public.trails_guard() from public, anon, authenticated;
grant execute on function public.valid_steps(jsonb, int) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
