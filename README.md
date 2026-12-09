# Rabbit Hole (v2)

## What changed
- `index.html`, `app.js`, `style.css`: new front end. A lobby, then a themed world per aesthetic with an endless masonry feed and "Fall further" link cards that open new worlds (the rabbit hole path shows at the top).
- `api/feed.js`: **new** endless feed for any topic. Live text/quotes/dates from Wikipedia, license-filtered images from Wikimedia Commons, related topics from the article's own links. Needs no database and no API keys. Vercel caches every response for a day.
- `themes.json`: hand-set designs for City Pop and Rococo, using the same fields as `api/art-director.js`. A design the art director has already saved in Supabase is used automatically for any other aesthetic; otherwise a stable look is generated from the name.
- `data/aesthetics.json`: per-aesthetic image search terms and listen/watch links. Add a block per aesthetic to steer its images. Without one, the page title is used.
- `snapshot.json` + `preview.html`: sample content so the design can be previewed without the live feed (built by `node tools/build-preview.js`).
- `legacy/index.old.html`: your previous front end, untouched. `api/wiki.js`, `api/directory.js`, `api/art-director.js`, `api/fonts.js` and the import workflow are unchanged.

## Deploy
Copy this folder over your repo (or push it), let Vercel redeploy, then open `/#t-city-pop`.
Before launch, put a real contact email in the `UA` line at the top of `api/feed.js` (Wikimedia asks for one).

## Known limits
- Wikipedia is the text source for now. Aesthetics Wiki text (CC BY-SA, via your existing import) can be added as another source in `api/feed.js`.
- Images are shown from Wikimedia's servers with author and license credit. Only CC BY, CC BY-SA, CC0 and public-domain files pass the filter.
- The feed only knows what is in the article's links and the image searches. Quality for obscure aesthetics depends on the Wikipedia article existing.
