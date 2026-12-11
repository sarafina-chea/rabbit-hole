-- Undo migration 0005. WARNING: deletes every safety decision made in Studio.
-- The site goes back to the automatic list in api/data/safety.json. Audit log entries stay.
begin;
drop table if exists public.aesthetic_rules;
drop function if exists public.log_aesthetic_rule();
notify pgrst, 'reload schema';
commit;
