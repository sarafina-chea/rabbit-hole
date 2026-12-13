-- Rabbit Hole: preview demonstration posts (stage 3 of docs/FORYOU-CREATIVE.md).
--
-- What this does: adds seven sample publications, one or two of each format, so the
-- founder can see how Takes, Edits, Finds, Originals and Manifestos look in For You
-- and on their own pages.
--
-- Who can see them: only admins, and only while Studio > Publications has the
-- For You stage set to 1. Every one is origin 'demo', which the database forces to
-- preview_only, so visitors and members never see them. Each card and page says
-- "Demo · not real community content".
--
-- Honesty: the writing is placeholder text written by Rabbit Hole for the preview.
-- It is not by a member and is not shown as if it were. The pictures are real,
-- openly licensed pictures, each credited with its licence and source.
--
-- How to run: Supabase > SQL Editor > New query, paste all of this, Run.
-- Running it twice is safe: it skips any demo whose title already exists.
-- How to undo: run supabase/seed/preview-demos-undo.sql (removes only origin 'demo' posts).

do $$
declare
  me  uuid := (select user_id from public.user_roles where role = 'admin' order by updated_at limit 1);
  pid uuid;
begin
  if me is null then raise exception 'No admin account found. Make yourself admin first (SETUP-ACCOUNTS step 7).'; end if;

  -- 1. Take, short
  if not exists (select 1 from public.publications where origin = 'demo' and title = 'In defense of being overdressed') then
    insert into public.publications (format, origin, author, title, dek, body, aesthetics, aesthetic_titles)
    values ('take', 'demo', me, 'In defense of being overdressed',
      'Nobody remembers the day you dressed sensibly.',
      'Wear the good coat to the grocery store. The occasion you are saving it for is a rumour.' || E'\n\n' ||
      'Being overdressed is a small, private optimism: it says the day might turn into something.',
      '{}', '{}') returning id into pid;
    update public.publications set status = 'published' where id = pid;
  end if;

  -- 2. Take, long
  if not exists (select 1 from public.publications where origin = 'demo' and title = 'Not everything needs to be an aesthetic') then
    insert into public.publications (format, origin, author, title, dek, body, aesthetics, aesthetic_titles)
    values ('take', 'demo', me, 'Not everything needs to be an aesthetic',
      'Some things are just things you like.',
      'There is a habit of turning every liking into a label. A cup of tea becomes a lifestyle; a cardigan becomes a movement.' || E'\n\n' ||
      '## Labels are maps, not places' || E'\n\n' ||
      'A name helps you find more of what you love. It stops helping when it decides what you are allowed to love next.' || E'\n\n' ||
      '> Collect things because they move you, not because they match.' || E'\n\n' ||
      'So keep the words. Just hold them **loosely**.',
      '{}', '{}') returning id into pid;
    update public.publications set status = 'published' where id = pid;
  end if;

  -- 3. Edit: objects that look like perfume bottles
  if not exists (select 1 from public.publications where origin = 'demo' and title = 'Objects that look like perfume bottles') then
    insert into public.publications (format, origin, author, title, dek, aesthetics, aesthetic_titles)
    values ('edit', 'demo', me, 'Objects that look like perfume bottles',
      'Glass, curves and a stopper you can almost see.',
      '{art-deco,art-nouveau,rococo}', '{"Art Deco","Art Nouveau","Rococo"}') returning id into pid;
    insert into public.publication_images (publication_id, position, url, alt, caption, credit, license, source_url, width, height) values
      (pid, 0, 'https://upload.wikimedia.org/wikipedia/commons/d/dc/A_light_fixture_in_the_Leeds_Uni._library_%28353154643%29.jpg',
       'A tiered glass light fixture hanging in a library', 'A light fixture in the Leeds University library', 'JP', 'CC BY 2.0',
       'https://commons.wikimedia.org/wiki/File:A_light_fixture_in_the_Leeds_Uni._library_(353154643).jpg', 960, 1441),
      (pid, 1, 'https://openaccess-cdn.clevelandart.org/2007.180/2007.180_web.jpg',
       'A frosted glass vase moulded with frogs and lily pads', 'Frogs and Lily Pads vase, 1909–12', 'René Lalique', 'CC0',
       'https://clevelandart.org/art/2007.180', 900, 653),
      (pid, 2, 'https://www.artic.edu/iiif/2/119dba14-acf2-cdcd-e9e6-b9cd38bc3aad/full/843,/0/default.jpg',
       'A woman in profile framed by an ornate circle of zodiac signs', 'Zodiaque ("La Plume"), 1896–97', 'Alphonse Marie Mucha', 'Public domain (CC0)',
       'https://www.artic.edu/artworks/111986', 2235, 3000),
      (pid, 3, 'https://www.artic.edu/iiif/2/24853b28-97c5-5146-4fde-969559b40618/full/843,/0/default.jpg',
       'A small white porcelain jug shaped with goats and a bee', 'Goat and Bee Cream Jug, c. 1745', 'Chelsea Porcelain Factory', 'Public domain (CC0)',
       'https://www.artic.edu/artworks/5462', 1750, 2250);
    update public.publications set status = 'published' where id = pid;
  end if;

  -- 4. Edit: concrete
  if not exists (select 1 from public.publications where origin = 'demo' and title = 'Concrete, up close and far away') then
    insert into public.publications (format, origin, author, title, dek, aesthetics, aesthetic_titles)
    values ('edit', 'demo', me, 'Concrete, up close and far away',
      'The same material, from the pebbles to the whole building.',
      '{brutalism}', '{"Brutalism"}') returning id into pid;
    insert into public.publication_images (publication_id, position, url, alt, caption, credit, license, source_url, width, height) values
      (pid, 0, 'https://api.openverse.org/v1/images/72d9c39e-0046-4d21-a7f1-71294889e3c6/thumb/',
       'Close-up of rough concrete with small stones showing', 'Barbican / Concrete finish', 'Images George Rex', 'CC BY-SA 2.0',
       'https://openverse.org/image/72d9c39e-0046-4d21-a7f1-71294889e3c6', 681, 1024),
      (pid, 1, 'https://api.openverse.org/v1/images/46b664b0-dac9-4dab-8420-8298074a3df4/thumb/',
       'A concrete building with a heavy overhang, a tower block behind it', 'Brutalist architecture', 'young shanahan', 'CC BY 2.0',
       'https://openverse.org/image/46b664b0-dac9-4dab-8420-8298074a3df4', 851, 1024);
    update public.publications set status = 'published' where id = pid;
  end if;

  -- 5. Find: the Memphis Group
  if not exists (select 1 from public.publications where origin = 'demo' and title = 'The Memphis Group') then
    insert into public.publications (format, origin, author, title, dek, body, cover_url, cover_alt, links, attribution, license, aesthetics, aesthetic_titles)
    values ('find', 'demo', me, 'The Memphis Group',
      'The Milan designers who made furniture look like a cartoon on purpose.',
      'Worth reading about before you see another squiggle print.',
      'https://upload.wikimedia.org/wikipedia/commons/9/92/Memphis-Milano_Design_Collection.jpg',
      'Brightly coloured, blocky furniture and objects from the Memphis-Milano collection',
      '[{"url":"https://en.wikipedia.org/wiki/Memphis_Group","label":"Memphis Group on Wikipedia"}]',
      'Cover picture: Memphis-Milano Design Collection by Dennis Zanone, via Wikimedia Commons (https://commons.wikimedia.org/wiki/File:Memphis-Milano_Design_Collection.jpg)',
      'CC BY-SA 3.0', '{memphis-group}', '{"Memphis Group"}') returning id into pid;
    update public.publications set status = 'published' where id = pid;
  end if;

  -- 6. Original (layout only: the picture is a credited museum work standing in for something a member made)
  if not exists (select 1 from public.publications where origin = 'demo' and title = 'Layout example: an Original') then
    insert into public.publications (format, origin, author, title, dek, body, aesthetics, aesthetic_titles)
    values ('original', 'demo', me, 'Layout example: an Original',
      'Where a member''s own drawing, outfit or photo would go.',
      'This shows the layout only. The picture is a museum work, credited below, standing in for something a member made.',
      '{art-nouveau}', '{"Art Nouveau"}') returning id into pid;
    insert into public.publication_images (publication_id, position, url, alt, caption, credit, license, source_url, width, height) values
      (pid, 0, 'https://www.artic.edu/iiif/2/119dba14-acf2-cdcd-e9e6-b9cd38bc3aad/full/843,/0/default.jpg',
       'A woman in profile framed by an ornate circle of zodiac signs', 'Zodiaque ("La Plume"), 1896–97, standing in for a member''s work', 'Alphonse Marie Mucha', 'Public domain (CC0)',
       'https://www.artic.edu/artworks/111986', 2235, 3000);
    update public.publications set status = 'published' where id = pid;
  end if;

  -- 7. Manifesto
  if not exists (select 1 from public.publications where origin = 'demo' and title = 'Office Romanticism') then
    insert into public.publications (format, origin, author, title, concept, dek, body, aesthetics, aesthetic_titles)
    values ('manifesto', 'demo', me, 'Office Romanticism', 'Office Romanticism',
      'A proposed aesthetic, written as an example.',
      'The beige filing cabinet. The hum of a fluorescent light. A paper cup of bad coffee held like a love letter.' || E'\n\n' ||
      '## What it is' || E'\n\n' ||
      'Finding tenderness in the most ordinary working day: carbon copies, desk plants, the walk to the printer.' || E'\n\n' ||
      '## What it is not' || E'\n\n' ||
      'Hustle. Nobody here is grinding. They are just noticing the light through the blinds at 4 pm.',
      '{}', '{}') returning id into pid;
    update public.publications set status = 'published' where id = pid;
  end if;
end $$;
