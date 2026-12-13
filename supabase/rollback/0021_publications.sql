-- Undo migration 0021 (publications). DELETES every Take, Edit, Find, Original and Manifesto,
-- their pictures, and the For You stage setting. Back up first if any are real.
begin;
drop table if exists public.publication_images;
drop function if exists public.publication_ready(public.publications);
drop table if exists public.publications;
drop function if exists public.publication_guard();
drop function if exists public.log_publication();
drop function if exists public.publication_image_guard();
drop function if exists public.publication_visible(uuid);
delete from public.site_settings where key = 'foryou_stage';
notify pgrst, 'reload schema';
commit;
