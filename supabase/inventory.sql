-- Rabbit Hole: database inventory. READ-ONLY: this changes nothing.
-- Paste into Supabase → SQL Editor → Run, then copy the single JSON result back.
-- It lists table names, columns, row counts, security settings and storage buckets.
-- It does NOT read any row contents, emails or keys.
select jsonb_pretty(jsonb_build_object(
  'tables', (
    select jsonb_agg(jsonb_build_object(
      'schema', n.nspname, 'table', c.relname,
      'rows_estimate', c.reltuples::bigint,
      'rls_enabled', c.relrowsecurity,
      'size', pg_size_pretty(pg_total_relation_size(c.oid)),
      'columns', (select jsonb_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod) || case when a.attnotnull then ' not null' else '' end order by a.attnum)
                  from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
      'constraints', (select jsonb_agg(pg_get_constraintdef(k.oid)) from pg_constraint k where k.conrelid = c.oid),
      'policies', (select jsonb_agg(p.policyname || ' (' || p.cmd || ')') from pg_policies p where p.schemaname = n.nspname and p.tablename = c.relname)
    ) order by n.nspname, c.relname)
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname = 'public'),
  'exact_counts', jsonb_build_object(
    'aesthetics', (select count(*) from public.aesthetics),
    'rh_designs', (select count(*) from public.rh_designs)),
  'functions', (select jsonb_agg(p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'),
  'storage_buckets', (select jsonb_agg(jsonb_build_object('id', id, 'public', public)) from storage.buckets),
  'auth_users', (select count(*) from auth.users),
  'database_size', pg_size_pretty(pg_database_size(current_database()))
)) as inventory;
