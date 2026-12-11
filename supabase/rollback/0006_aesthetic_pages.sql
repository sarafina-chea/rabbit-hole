-- Undo migration 0006. WARNING: deletes every page correction, fact, related link and hidden
-- picture made in Studio, and every "featured" mark. Saved finds themselves are kept.
begin;
drop table if exists public.aesthetic_pages;
drop policy if exists "Admins curate links" on public.discovery_aesthetics;
drop trigger if exists discovery_aesthetics_logged on public.discovery_aesthetics;
drop index if exists public.discovery_aesthetics_featured_idx;
alter table public.discovery_aesthetics drop column if exists featured, drop column if exists hidden, drop column if exists featured_at;
drop function if exists public.log_aesthetic_page();
drop function if exists public.log_link_change();
drop function if exists public.valid_facts(jsonb);
drop function if exists public.valid_urls(text[]);
notify pgrst, 'reload schema';
commit;
