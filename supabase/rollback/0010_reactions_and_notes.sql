-- Undo migration 0010. WARNING: deletes every Appreciate and New to me, and every private
-- note on saves. Saves themselves stay.
begin;
drop function if exists public.my_impact();
drop table if exists public.reactions;
drop policy if exists "Edit your own saves" on public.saves;
revoke update (note) on public.saves from authenticated;
alter table public.saves drop column if exists note;
notify pgrst, 'reload schema';
commit;
