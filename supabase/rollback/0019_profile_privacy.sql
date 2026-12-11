-- Undo migration 0019. Warning: this makes members' private settings readable again
-- (see the migration for why that's a problem). Only use it if the site breaks after 0019.
begin;
drop policy if exists "Recorded only when you allow it" on public.trail_history;
create policy "Recorded only when you allow it" on public.trail_history for insert
  with check (user_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.record_trails));
drop policy if exists "Your own history: update" on public.trail_history;
create policy "Your own history: update" on public.trail_history for update
  using (user_id = auth.uid()) with check (user_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.record_trails));
drop function if exists public.records_trails();
drop function if exists public.my_profile();
grant select on public.profiles to anon, authenticated;
notify pgrst, 'reload schema';
commit;
