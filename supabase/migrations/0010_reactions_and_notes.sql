-- Migration 0010: Appreciate, New to me, and private notes on saves.
--
-- * Appreciate: "I love this". New to me: "I'd never seen this before". Both are private:
--   nobody sees who reacted, and there are no public counts (the spec: don't turn every
--   interaction into a public metric). They will feed the For You page later.
-- * The member who shared a post sees private totals for their own posts (my_impact()).
-- * A save can carry a private note (up to 2,000 characters) only its owner can read.
-- Undo: supabase/rollback/0010_reactions_and_notes.sql
begin;

create table public.reactions (
  user_id      uuid not null references auth.users(id) on delete cascade,
  discovery_id uuid not null references public.discoveries(id) on delete cascade,
  kind         text not null check (kind in ('appreciate', 'new_to_me')),
  created_at   timestamptz not null default now(),
  primary key (user_id, discovery_id, kind)
);
create index reactions_discovery_idx on public.reactions (discovery_id, kind);

alter table public.reactions enable row level security;
create policy "See your own reactions" on public.reactions for select using (user_id = auth.uid());
create policy "React for yourself" on public.reactions for insert
  with check (user_id = auth.uid() and public.discovery_visible(discovery_id));
create policy "Take back your own reactions" on public.reactions for delete using (user_id = auth.uid());
revoke all on public.reactions from anon, authenticated;
grant select, insert, delete on public.reactions to authenticated;
grant select, insert, update, delete on public.reactions to service_role;

-- Private notes on saves: only the owner can change their own note.
alter table public.saves add column if not exists note text check (char_length(note) <= 2000);
create policy "Edit your own saves" on public.saves for update using (user_id = auth.uid()) with check (user_id = auth.uid());
grant update (note) on public.saves to authenticated;

-- Totals for the posts you shared (never who reacted).
create or replace function public.my_impact()
returns table (discovery_id uuid, appreciations bigint, new_to_me bigint, saves bigint)
language sql stable security definer set search_path = '' as $$
  select d.id,
         (select count(*) from public.reactions r where r.discovery_id = d.id and r.kind = 'appreciate' and r.user_id <> d.discovered_by),
         (select count(*) from public.reactions r where r.discovery_id = d.id and r.kind = 'new_to_me' and r.user_id <> d.discovered_by),
         (select count(*) from public.saves s where s.discovery_id = d.id and s.user_id <> d.discovered_by)
  from public.discoveries d
  where d.discovered_by = auth.uid() and d.origin = 'community'
$$;
revoke execute on function public.my_impact() from public, anon;
grant execute on function public.my_impact() to authenticated;

notify pgrst, 'reload schema';
commit;
