-- Rabbit Hole: a read-only security audit of the database (Phase 8).
-- Run it in the Supabase SQL editor at any time. It changes nothing. Each part should return
-- the rows described; anything else needs a look.

-- 1. Tables in "public" without row rules (RLS). Expected: none.
select 'no RLS' as problem, c.relname as table_name
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
order by 2;

-- 2. Tables visitors (anon) can write to. Expected: none.
select 'visitors can write' as problem, table_name, string_agg(privilege_type, ', ') as can
from information_schema.role_table_grants
where table_schema = 'public' and grantee = 'anon' and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')
group by table_name order by 2;

-- 3. Tables with RLS on but no rules at all (nobody but the server can use them). Expected: only
--    the older tables listed in docs/PROGRESS.md ("Real database"), which the site doesn't use
--    directly.
select 'RLS on, no rules' as note, c.relname as table_name
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
  and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
order by 2;

-- 4. Functions that run with extra rights (security definer) but without a fixed search path.
--    Expected: none.
select 'definer without search_path' as problem, p.proname as function_name
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
order by 2;

-- 5. Functions with extra rights that visitors can call. Expected: only ones meant for
--    visitors (public pages, the directory, editorial picks, shared trails and the like).
select 'visitors can call' as note, p.proname as function_name
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'EXECUTE')
order by 2;

-- 6. Profile columns visitors can read. Expected: only the public ones (id, username,
--    display_name, bio, website, avatar_path, cover_path, is_public, created_at,
--    favorite_aesthetics, avatar_discovery, cover_discovery).
select 'visitors can read profile column' as note, column_name
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'profiles' and grantee = 'anon' and privilege_type = 'SELECT'
order by 2;

-- 7. Who can change roles. Expected: no insert or update on user_roles for anon or
--    authenticated (roles change only through admin functions).
select 'can change roles' as problem, grantee, privilege_type
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'user_roles' and grantee in ('anon', 'authenticated')
  and privilege_type in ('INSERT', 'UPDATE', 'DELETE')
union all
select 'can change role columns', grantee, privilege_type || ' (' || column_name || ')'
from information_schema.column_privileges
where table_schema = 'public' and table_name = 'user_roles' and grantee in ('anon', 'authenticated')
  and privilege_type in ('INSERT', 'UPDATE');
