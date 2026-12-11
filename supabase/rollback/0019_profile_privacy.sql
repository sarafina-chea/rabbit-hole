-- Undo migration 0019. Warning: this makes members' private settings readable again
-- (see the migration for why that's a problem). Only use it if the site breaks after 0019.
begin;
drop function if exists public.my_profile();
grant select on public.profiles to anon, authenticated;
notify pgrst, 'reload schema';
commit;
