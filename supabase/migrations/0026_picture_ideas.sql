-- Rabbit Hole, migration 0026: picture ideas.
--
-- For each aesthetic or topic, Gemini is asked once what pictures to search for ("protein powder
-- tub", "protein bar wrapper") and which Wikipedia article is about the same subject, if any.
-- The answer is kept here for every visitor (api/_vision.js, pictureIdeas). Before this, pages
-- searched for words from the wiki, so Protein Packaging showed protein molecules.
-- It only adds a table; it doesn't change or remove anything.
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 28).
-- Undo: supabase/rollback/0026_picture_ideas.sql.

begin;
create table public.ai_pictures (
  slug        text primary key check (slug ~ '^[a-z0-9-]{1,120}$'),
  topic       text not null,
  status      text not null default 'asking' check (status in ('asking', 'done', 'failed')),
  ideas       jsonb check (ideas is null or jsonb_typeof(ideas) = 'object'),
  model       text,
  updated_at  timestamptz not null default now()
);
alter table public.ai_pictures enable row level security;
create policy "Admins read picture ideas" on public.ai_pictures for select using (public.is_admin());
revoke all on public.ai_pictures from anon, authenticated;
grant select on public.ai_pictures to authenticated;
grant select, insert, update on public.ai_pictures to service_role;
commit;
