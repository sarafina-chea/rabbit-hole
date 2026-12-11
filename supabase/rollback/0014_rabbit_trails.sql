-- Undo migration 0014 (Rabbit Trails). Deletes every saved trail and all path history.
begin;
drop function if exists public.shared_trail(uuid);
drop function if exists public.profile_trails(uuid);
drop table if exists public.trails;
drop table if exists public.trail_history;
drop function if exists public.trails_guard();
drop function if exists public.trail_history_keep();
drop function if exists public.valid_steps(jsonb, int);
alter table public.profiles drop column if exists record_trails;
notify pgrst, 'reload schema';
commit;
