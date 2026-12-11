-- Undo migration 0016 (editorial sections). Deletes every editorial pick. The finds,
-- aesthetics, collections and members that were picked are not touched.
begin;
drop function if exists public.editorial_now();
drop table if exists public.editorial_picks;
drop function if exists public.editorial_guard();
drop function if exists public.log_editorial();
notify pgrst, 'reload schema';
commit;
