# Rabbit Hole

Pick an aesthetic and keep scrolling. Every aesthetic on the Aesthetics Wiki opens as its own themed world with an endless, image-first feed, and every person, song, motif or related aesthetic in it opens a new rabbit hole.

## How the feed works (`api/feed.js`)
The aesthetic's own **Aesthetics Wiki** page is the backbone. The feed reads its infobox and lists:

| From the wiki page | Becomes |
|---|---|
| Key motifs, bold words in Visuals, fashion items, activities | Image searches on Wikimedia Commons and Openverse |
| Creators and iconic figures (historic aesthetics) | Public-domain art from the Art Institute of Chicago and the Cleveland Museum of Art |
| Music artists and songs | Song cards with album art and 30 second previews (Apple iTunes Search) |
| Official Aesthetics Wiki Playlist | A Spotify player in the page |
| Related aesthetics, people | "Related aesthetics" and "People of …" cards that open new holes |
| Films, TV, anime | "On screen" cards (posters if `TMDB_API_KEY` is set) |
| Prose | Text cards, credited to the Aesthetics Wiki (CC BY-SA 3.0) |

Topics with no wiki page (a singer, a painter, a garment) fall back to Wikipedia.
Wiki images are never used (unclear license). Every picture carries its author, license and a source link.

`api/data/aesthetics.json` adds hand-picked extras per aesthetic (image searches, museum searches, songs, artists). It adds to the wiki, it never replaces it.

Optional Vercel settings: `CONTACT_EMAIL` (Wikimedia asks for it), `YOUTUBE_API_KEY` (videos that play in the page), `TMDB_API_KEY` (film and TV posters). Missing keys only remove that content.

## Layout (`app.js`, `style.css`)
A masonry grid that fills the screen: columns of about 250px (2 on a phone, 5 on a laptop, 8 on a wide monitor). Cards span 1 to 3 columns depending on what they are, so some things are big and others small. Click a picture for the full-size viewer and credit.

## Files
- `index.html`, `app.js`, `style.css`: the front end (lobby, themed worlds, feed, viewer, song previews).
- `api/feed.js`: the endless feed. `api/directory.js`: the A to Z list. `api/art-director.js`: saved designs.
- `themes.json`: hand-set designs for City Pop and Rococo.
- `snapshot.json`, `preview.html`: sample content used only when the live feed is unreachable.
