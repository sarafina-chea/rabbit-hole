-- Migration 0008: members can share pictures they found, without proving rights.
-- Like other sharing sites, credit (where it's from, who made it) is welcome but optional.
-- Copyright owners will get a takedown route (Phase 5, still to build). Every picture is
-- still reviewed before it's published. Undo: supabase/rollback/0008_found_pictures.sql
begin;
alter table public.submissions drop constraint if exists submissions_rights_basis_check;
alter table public.submissions add constraint submissions_rights_basis_check
  check (rights_basis in ('own_work','found','public_domain','open_license','link_only'));
notify pgrst, 'reload schema';
commit;
