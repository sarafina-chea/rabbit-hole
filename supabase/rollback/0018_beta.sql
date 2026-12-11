-- Undo migration 0018 (the beta's feedback and Studio → Beta numbers). Deletes all feedback.
begin;
drop function if exists public.beta_numbers();
drop table if exists public.feedback;
drop function if exists public.feedback_guard();
drop function if exists public.log_feedback();
drop function if exists public.notify_feedback_reply();
notify pgrst, 'reload schema';
commit;
