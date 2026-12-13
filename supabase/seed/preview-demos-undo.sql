-- Removes the preview demonstration posts added by preview-demos.sql.
-- It deletes only posts whose origin is 'demo' (their pictures go with them).
-- Nothing written by a member or by Rabbit Hole Editorial is touched.
delete from public.publications where origin = 'demo';
