-- Undo migration 0008. Submissions marked "found" are relabelled "open_license" with no
-- license named (the closest old value); published pictures stay as they are.
begin;
update public.submissions set rights_basis = 'open_license' where rights_basis = 'found';
alter table public.submissions drop constraint if exists submissions_rights_basis_check;
alter table public.submissions add constraint submissions_rights_basis_check
  check (rights_basis in ('own_work','public_domain','open_license','link_only'));
notify pgrst, 'reload schema';
commit;
