-- Undo migration 0026. Pages go back to searching for words from the wiki, and the saved picture
-- ideas are deleted (they can be asked for again, at a small cost).
begin;
drop table if exists public.ai_pictures;
commit;
