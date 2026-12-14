-- Undo migration 0023 (picture recognition). DELETES every saved picture answer and the record
-- of what Gemini cost (check Studio's total first if you want to keep it).
begin;
drop function if exists public.ai_spend(timestamptz);
drop table if exists public.ai_usage;
drop table if exists public.picture_insights;
delete from public.site_settings where key in ('vision_enabled', 'vision_monthly_cap_usd');
commit;
