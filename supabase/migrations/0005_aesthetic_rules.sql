-- Rabbit Hole migration 0005: the founder's safety decisions about aesthetics.
-- STATUS: run in the Supabase SQL Editor after 0004. Undo: supabase/rollback/0005_aesthetic_rules.sql
--
-- * The site already leaves out aesthetics that promote hate, terrorism, the sexualisation of
--   minors or misogynist hate movements, and puts a content note on gory, drug-glamour,
--   self-harm and explicit ones. That list is made by a program (scripts/safety-audit.js).
-- * This table lets the founder overrule it from Studio, one aesthetic at a time:
--   "blocked" (never shown), "sensitive" (shown behind a content note) or "ok" (clears a flag).
-- * Only admins (signed in with two-step verification) can read or change it. The website's
--   server reads it with the secret key. Every change is written to the audit log.
-- * Every permission is granted explicitly (the project is secure by default).

begin;

create table public.aesthetic_rules (
  title       text primary key check (length(title) between 1 and 200),
  level       text not null check (level in ('ok', 'sensitive', 'blocked')),
  note        text check (note is null or length(note) <= 200),
  updated_by  uuid references auth.users(id) on delete set null default auth.uid(),
  updated_at  timestamptz not null default now()
);
-- One rule per aesthetic, whatever the capitals.
create unique index aesthetic_rules_title_ci on public.aesthetic_rules (lower(title));

alter table public.aesthetic_rules enable row level security;
create policy "Admins see aesthetic rules" on public.aesthetic_rules for select using (public.is_admin());
create policy "Admins add aesthetic rules" on public.aesthetic_rules for insert with check (public.is_admin());
create policy "Admins change aesthetic rules" on public.aesthetic_rules for update using (public.is_admin()) with check (public.is_admin());
create policy "Admins remove aesthetic rules" on public.aesthetic_rules for delete using (public.is_admin());

-- Every change is logged, with who made it.
create or replace function public.log_aesthetic_rule() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    insert into public.audit_log (actor, action, target_type, target_id, details)
      values (auth.uid(), 'aesthetic.rule_removed', 'aesthetic', old.title, jsonb_build_object('was', old.level));
    return old;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  insert into public.audit_log (actor, action, target_type, target_id, details)
    values (auth.uid(), 'aesthetic.rule', 'aesthetic', new.title,
            jsonb_build_object('from', case when tg_op = 'UPDATE' then old.level end, 'to', new.level, 'note', new.note));
  return new;
end $$;
create trigger aesthetic_rules_logged before insert or update on public.aesthetic_rules
  for each row execute function public.log_aesthetic_rule();
create trigger aesthetic_rules_removed after delete on public.aesthetic_rules
  for each row execute function public.log_aesthetic_rule();
revoke execute on function public.log_aesthetic_rule() from public, anon, authenticated;

grant select, insert, update, delete on public.aesthetic_rules to authenticated;   -- admins only (RLS)
grant select on public.aesthetic_rules to service_role;

notify pgrst, 'reload schema';

commit;
