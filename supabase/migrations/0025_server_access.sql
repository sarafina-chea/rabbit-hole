-- Rabbit Hole, migration 0025: let the website's server use the tables it needs.
--
-- This database gives the server (the "service_role") only what a migration grants it.
-- Migrations 0023 and 0024 forgot to, so picture recognition answered "Something went wrong"
-- (the server couldn't read its saved answers). Also, the server could read notifications but
-- not write them, so notifications sent by the server (a post published, picture-recognition
-- money alerts) failed quietly.
--
-- It also adds ai_music: the songs Gemini suggests for each aesthetic or topic, asked once and
-- kept for every visitor (api/_vision.js, songIdeas). For You plays one of those songs only if
-- Apple Music has it. It adds rows; it doesn't change or remove any.
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 28).
-- Undo: supabase/rollback/0025_server_access.sql.

begin;
grant select, insert on public.picture_insights to service_role;
grant select, insert on public.ai_usage to service_role;
grant select, insert on public.ai_alerts to service_role;
grant insert on public.notifications to service_role;
grant usage, select on all sequences in schema public to service_role;

create table public.ai_music (
  slug        text primary key check (slug ~ '^[a-z0-9-]{1,120}$'),
  topic       text not null,
  status      text not null default 'asking' check (status in ('asking', 'done', 'failed')),
  songs       jsonb check (songs is null or jsonb_typeof(songs) = 'array'),
  model       text,
  updated_at  timestamptz not null default now()
);
alter table public.ai_music enable row level security;
create policy "Admins read song ideas" on public.ai_music for select using (public.is_admin());
revoke all on public.ai_music from anon, authenticated;
grant select on public.ai_music to authenticated;
grant select, insert, update on public.ai_music to service_role;
commit;
