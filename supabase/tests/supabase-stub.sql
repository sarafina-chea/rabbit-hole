-- Minimal stand-in for what Supabase provides.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
-- the two existing tables, shaped as the code uses them
create table public.aesthetics (slug text primary key, title text, source_url text, article_content jsonb, images jsonb, related_aesthetics jsonb, references_data jsonb, import_status text, imported_at timestamptz, updated_at timestamptz);
create table public.rh_designs (slug text primary key, title text, design jsonb, updated_at timestamptz);
grant all on public.aesthetics, public.rh_designs to anon, authenticated, service_role;
insert into public.aesthetics (slug,title) values ('Rococo','Rococo');
insert into public.rh_designs (slug,title,design) values ('City_Pop','City Pop','{"v":1}');
