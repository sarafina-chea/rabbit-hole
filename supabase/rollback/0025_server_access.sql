-- Undo migration 0025. Picture recognition, song ideas and server notifications stop working
-- again, and the saved song ideas are deleted (they can be asked for again, at a small cost).
begin;
drop table if exists public.ai_music;
revoke insert on public.notifications from service_role;
revoke all on public.ai_alerts from service_role;
revoke all on public.ai_usage from service_role;
revoke all on public.picture_insights from service_role;
commit;
