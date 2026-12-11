# Rabbit Hole 2.0: Phase 0 audit and plan

Written 2026-12-11 against `main` at `0568c55` (after pull request #3). The spec itself is
in `docs/SPEC.md`, and progress is tracked in `docs/PROGRESS.md`.

**How this was checked:** I read all the code in the repository, called the live site and
its endpoints, and looked at the GitHub Actions history. **I could not see inside Supabase
directly**: the database keys live only in Vercel, which is correct. So the database
section below is inferred from the code and from what the live endpoints return. To turn
it into fact, the founder needs to run `supabase/inventory.sql` (read-only) and send back
the results; see "Decisions" below.

---

## 1. Existing architecture

```
Browser (static files, no build step)
  index.html + style.css + app.js     one-page app, routes by #hash
  themes.json, snapshot.json          inlined fallbacks (2 hand-made themes, sample feed)
  preview.html                        older standalone prototype (not linked from the site)

Vercel serverless functions (Node, no npm dependencies)
  /api/feed          builds each aesthetic's feed live from the Aesthetics Wiki page
                     + Wikimedia Commons, Openverse, Art Institute of Chicago, Cleveland
                     Museum, iTunes previews, YouTube (key), TMDB (key, not set), Spotify embed
  /api/cards         title cards for all 1,162 aesthetics (wiki pictures, motifs, decade)
  /api/directory     the full list of aesthetic names (from "List of Aesthetics")
  /api/art-director  GET: read a saved theme from Supabase. POST (secret token): ask Gemini
                     to design a theme, save it to Supabase table rh_designs
  /api/wiki          fetches a wiki article and upserts it into Supabase table aesthetics
  /api/fonts         lists Google Fonts (key); nothing in the site calls it today

GitHub Actions
  import.yml         every 6 hours, calls /api/wiki for 60 aesthetics (rotating), which
                     fills the Supabase "aesthetics" table

Supabase (Postgres)  reached only from the server, with SUPABASE_SECRET_KEY, through the
                     REST API. No Supabase Auth, no Storage, no browser access.
```

There is no database-backed state in the visitor's experience except the saved theme. Every
feed is assembled live from outside sources and cached at Vercel's edge for a day.

## 2. What works today (verified live)

- **Home page:** "Today's rabbit holes", with 12 date-seeded title cards, and a search box that suggests names from all 1,162 aesthetics.
- **All rabbit holes:** a paginated catalog of 1,162 aesthetics, 24 per page, with an A–Z bar, search, numbered pages and real wiki pictures.
- **Themed aesthetic pages:**
  - Each has its own colors, fonts, patterns and hero; 2 themes are hand-made and the rest are generated from the name.
  - The feed is endless and built from that aesthetic's wiki page: motifs, people, songs, films, related aesthetics, playlists, museum art for historical periods, licensed photos, song previews and YouTube videos.
- **Feed mechanics:**
  - **Loading:** cursor pagination, duplicate prevention within a session, lazy images, off-screen cards "parked" for speed.
  - **Layout:** masonry with varied sizes and reserved image ratios.
  - **Behavior:** no autoplay, an image viewer dialog, and fallbacks when sources are busy.
- **"Path" breadcrumb:** the in-page trail of holes you followed, kept in memory only. This is the seed of Rabbit Trails.
- **Per-image credits:** every image shows its author, license and source link, and text is credited to the wiki.
- **Database-side jobs:** the scheduled import (last runs: 2 successes on Dec 9–10, 1 failure on Dec 9) and the art director's saved theme lookups.

## 3. Incomplete, unused or simulated

| Item | State |
|---|---|
| Art director themes | Only **City Pop** has a saved design in the database (an older format). Every other aesthetic uses a theme generated in the browser from its name. Not fake, just not curated. |
| `aesthetics` table + import job | Fills up every 6 hours, but **nothing on the site reads it**. The feed fetches the wiki live instead. Stored data is unused today. |
| `/api/fonts` | Works, but nothing calls it. |
| `preview.html` | An outdated prototype (still says "Wikipedia"). Not linked, but publicly reachable. |
| Snapshot fallback | Shown only when the live feed is unreachable, and it is labelled as sample content. Honest. |
| Accounts, saving, following, collections, contributions, highlights, notes, moderation, admin | **Do not exist.** There is no highlighting feature to preserve. |
| Global Discover feed, discovery pages, filters | Do not exist. Feeds exist per aesthetic only, and items have no permanent pages or IDs. |
| Aesthetic classifications, relationships, DNA | Exist only as text parsed from the wiki on each request (motifs, colours, related, decade). Nothing is stored or editable. |

## 4. Current database (inferred, needs confirming)

| Table | Columns the code uses | Written by | Read by |
|---|---|---|---|
| `aesthetics` | `slug` (unique, used for upsert), `title`, `source_url`, `article_content` (JSON: wiki HTML + revision), `images` (JSON: up to 8 wiki image URLs), `related_aesthetics`, `references_data`, `import_status`, `imported_at`, `updated_at` | `/api/wiki` (import job) | `/api/wiki` only |
| `rh_designs` | `slug` (unique), `title`, `design` (JSON theme), `updated_at` | `/api/art-director` POST | `/api/art-director` GET → front end |

- **Not known yet:** primary keys, other columns, row counts, whether Row Level Security is on, other tables, storage buckets, and whether Auth has any users.
- **Probably:**
  - Several hundred `aesthetics` rows: the import has been rotating through the list for days, and Rococo, Cottagecore, City Pop, Vaporwave and Dark Academia were all already cached.
  - 1 `rh_designs` row (City Pop).
- **Disclosure:** while auditing I called `/api/wiki?name=Googie`, which inserted one new `aesthetics` row (the same thing the scheduled import does). Nothing was changed or deleted.

## 5. Authentication and security

**Good**
- Secrets are only in Vercel environment variables and are never sent to the browser.
- Theme generation requires a secret bearer token.
- The front end escapes all text, and every outside URL is checked against host allowlists before it's used in an `<img>`, link, audio element or iframe.
- Errors aren't cached, and there's no user input stored anywhere.

**Weak or missing**
1. **No authentication system exists.** Phase 1 builds it.
2. **`/api/wiki` is a public write path.** Anyone can make the server write a row to the database, though only for titles that exist on the wiki, and it stores up to ~300 KB of HTML each. Low risk, but it should be restricted to the import job (a token) or retired once Phase 2 migrates the content.
3. **Row Level Security on the two existing tables is unknown.** The server uses the secret key, which ignores RLS, so it has never mattered. It matters as soon as Phase 1 gives the browser the public ("anon/publishable") Supabase key. Migration 0001 therefore turns RLS on for both tables, adds read-only public policies, and leaves the server unaffected.
4. **The secret key has full rights.** Keep it, but new code should prefer the user's own session and RLS, and use the secret key only for admin-checked server actions.
5. **No security headers** (Content-Security-Policy, frame-ancestors, Referrer-Policy) are set in `vercel.json`. Add them in Phase 1; the CSP has to allow the existing embed and image hosts.
6. **No rate limiting.** The feed is edge-cached, so it's fine for now. Write endpoints added later need limits, enforced in the database for submissions and per IP for metadata fetches.
7. **The repository is public.** That's fine (no secrets in it), but it means **database backups must never be stored as GitHub Action artifacts or commits here.**
8. **No backups are confirmed.** As I understand it, Supabase's free plan keeps only short internal backups that can't be downloaded. A founder-controlled dump is needed before Phase 2's content migration; see "Decisions".

## 6. Media sourcing and copyright risk

| Source | Used for | Rights basis | Risk | Proposal |
|---|---|---|---|---|
| **Aesthetics Wiki images** (`static.wikia.nocookie.net`) | Title cards (all 1,162), feed lead pictures, galleries | **None established.** Mostly screenshots, fashion photos and artwork uploaded by wiki users. The wiki's CC BY-SA text license does **not** cover them. Labelled "Rights unclear". | **High.** Directly contradicts §24 once the site is beyond a personal test. | At beta start, set `WIKI_IMAGES=off` (already built). Replace title-card images with a cleared image per aesthetic (Commons, museum or founder-chosen), stored as a discovery with rights fields. Keep wiki image URLs as *reference links*, not displayed images. |
| Aesthetics Wiki **text** (shortened) | Lead text, facts, lists, people | CC BY-SA 3.0 (Fandom's text license) | Medium | Allowed, with attribution, a license link, a note of changes and share-alike for the adapted text. The page credit says "Text from the Aesthetics Wiki (CC BY-SA 3.0), shortened" but **has no license link**, and the lead card's default credit wrongly says "Wikipedia, CC BY-SA 4.0". Fix both in Phase 2. Store which wiki revision each text came from. |
| Stored wiki HTML (`aesthetics` table) | Not displayed | Same as above | Low | Keep as an internal source record with revision IDs. Never republish image URLs from it as images. |
| Wikimedia Commons | Photos | Per-file license, filtered to CC BY, CC BY-SA, CC0, PD | Low–medium | Good. Store license *URL* and attribution text per file; currently only the name is shown. Commons licenses are uploader-declared and occasionally wrong, so record `verification_status = 'source-declared'`. |
| Openverse | Photos (mostly Flickr) | License as declared by the uploader | Medium | Same, but with lower confidence: an uploader isn't always the rights holder. Use as `source-declared`, below museum and Commons in ranking. Exclude from commercial use until reviewed. |
| Art Institute of Chicago | Historical art | `is_public_domain = true` only | Low | Good. Record it as CC0 with its source. |
| Cleveland Museum of Art | Historical art | CC0 only | Low | Good. |
| Met Open Access, Smithsonian Open Access | Not used yet | CC0 | Low | Add in Phase 2 or 3. Both are free. The Met's API host is already allowed in the dev environment. Smithsonian needs a free api.data.gov key. |
| iTunes previews and artwork | 30-second song previews, album covers | Apple's promotional preview terms, which require a link back | Low now, review before monetizing | Keep as an "external reference" type. Don't store audio, and keep the Apple Music link. |
| YouTube, Spotify | Official embeds | Platform embed terms | Low | Keep. No downloading. Quota is about 100 searches a day, so cache results in the database (Phase 3). |
| TMDB posters | Code exists, no key set | TMDB terms (attribution, non-commercial) | n/a | Leave off unless approved. |
| Google Fonts | Theme fonts | SIL Open Font License | None | Keep. |

**Report of problem sources:** wiki images are the only significant problem. Everything
else needs better *recorded* metadata (license URL, attribution text, verification status)
rather than removal.

## 7. Current implementation compared with the spec

| Spec area | Today | Gap |
|---|---|---|
| Branding and themed aesthetic pages | ✅ Strong | Themes are generated in the browser. Studio needs to save and edit them (the `rh_designs` table already exists for this). |
| Explore catalog (A–Z, search, 1,162 aesthetics) | ✅ Basic | Categories, periods, classifications and filters are missing. |
| Discover global feed | ❌ | New. |
| Discoveries as stored records with IDs, rights and attribution | ❌ | **Biggest structural gap.** Items are built on the fly and vanish after the page. |
| Discovery pages | ❌ | Depends on stored discoveries. |
| Scrolling (cursor, lazy, no repeats, no autoplay, reserved sizes) | ✅ Mostly | Missing: scroll restoration on back, a Load More button, keyboard order through masonry, reduced-motion audit, end state on all feeds. |
| Accounts, profiles, library, collections, follows | ❌ | New (Phase 1 and 4). |
| Contributions, moderation, reports, copyright workflow, trust | ❌ | New (Phase 5). |
| Incentives, Open Archives, editorial features | ❌ | New (Phase 6–7). |
| Classifications, relationships, Aesthetic DNA | ⚠️ Parsed from wiki text per request | Need storing, typing and admin editing (Phase 2). |
| Rabbit Trails | ⚠️ In-memory path breadcrumb | Persistence, saving and privacy (Phase 7). |
| Rights metadata | ⚠️ License *name* + source per image | Full rights fields (Phase 2). |
| Studio admin | ⚠️ Only a token-protected theme generator | New (Phase 1 onward). |
| Accessibility | ⚠️ Decent basics (alt text, dialog, buttons, focus, no autoplay) | Formal WCAG pass, decorative-font fallback, skip link, masonry reading order. |

## 8. Prioritized roadmap

The spec's phase order is right. Within it, this is the order I'd build, sized for one person
working in small, testable pull requests.

| # | Phase | Pull requests (each tested and merged before the next) |
|---|---|---|
| 0 | Audit | This document, the spec and the progress log; inventory query; draft migration 0001 (not applied). |
| 1a | Safety first | Backup procedure; RLS on existing tables; security headers; lock `/api/wiki` behind a token. |
| 1b | Accounts | Supabase Auth (email + password, verification, reset); `profiles` with unique usernames; sign-in UI in the existing nav; settings page; data export; account deletion. **Invite-only from day one.** |
| 1c | Studio shell | `/studio` page; founder made admin by running one SQL line; real counts; site settings (pause sign-ups, invite codes); audit log; two-factor authentication required for admin. |
| 2a | Content model | `discoveries`, `discovery_aesthetics`, `media_assets` + rights, `aesthetic_profiles` (classification, tier, priorities), `aesthetic_relationships`, revisions. |
| 2b | Migration | Seed aesthetics from the directory. Save what the feed already finds (Commons, museums, songs, videos) as **editorial discoveries with rights metadata**, curated from Studio rather than shown automatically. Wiki images become reference links. |
| 3 | Discovery | Discovery pages (`#d-<id>`); aesthetic pages mixing stored discoveries with the live feed; filters by relationship and type; Discover feed; scroll restoration; Load More; YouTube caching. |
| 4 | Library | Save, collections, notes/highlights, follows, onboarding interests, simple recommendations with a reset. |
| 5 | Contribute | Link and knowledge submissions first (no uploads), then image uploads into private storage; review queue, reports, copyright workflow, trust levels, pause switches. |
| 6 | Incentives | Credits, New to Me, featured and founding contributors (admin-awarded), impact notifications, Open Archives from real gaps. |
| 7 | Signature | Rabbit Trails, Aesthetic DNA editor, relationship map, suggested edits, editorial sections. |
| 8 | Beta | Invite friends; accessibility, security and performance passes; measure moderation time and cost. |

## 9. Proposed database changes

These are written as numbered SQL files in `supabase/migrations/`, each with a matching undo
file in `supabase/rollback/`. **Nothing is applied until the founder approves and a backup
exists.** Existing tables are never dropped or rewritten, only added to.

- **0001 (drafted now, Phase 1):**
  - Turn on RLS on `aesthetics` and `rh_designs`, with public read policies only.
  - `profiles` (1:1 with `auth.users`, unique case-insensitive username).
  - `user_roles` (member, curator, admin; only admins can change it, and never on themselves).
  - `site_settings` (key/value switches: registrations, uploads, auto-publish, invite-only, limits, weights).
  - `invites`.
  - `audit_log` (append-only).
  - Helper functions `is_admin()` and `has_role()`.
  - A trigger that creates a profile row when someone signs up.
- **0002 (Phase 2):**
  - **Aesthetics:**
    - `aesthetic_profiles`: one row per aesthetic slug, with display name, tier (flagship/established/emerging), classifications, content priorities JSON, Aesthetic DNA JSON split into `documented` and `interpretive`, and status. It references the existing `aesthetics` table by slug instead of altering it.
    - `aesthetic_relationships`: from, to, type, explanation, source, status.
  - **Discoveries:**
    - `discoveries`: id, type, title, note, creator fields, source URL, date, period, tags, origin (`editorial`/`community`/`open_archive`/`external`), moderation status, publication status, timestamps.
    - `discovery_aesthetics`: discovery, aesthetic, relationship (historical origin through adjacent reference), and who linked them.
    - `media_assets`: storage path or external URL, width and height, hash for duplicate detection, and private or public.
    - `media_rights`: license name and URL, attribution text, commercial and modification flags, verification status and evidence, declaration, reviewer, review date, takedown status.
  - **Credit and history:**
    - `discovery_credits`: user, role (discovered by / context added by / created by when the creator is a member).
    - `discovery_revisions`.
  - Unique constraints on normalized source URL and media hash stop duplicates.
- **0003 (Phase 4):**
  - **Collections:** `collections`, `collection_items` (position, optional note). Private by default.
  - **Saves and notes:** `saves`, `notes` (and highlights).
  - **Follows and interests:** `follows` (aesthetic or user), `user_interests`.
  - **Reactions:** `reactions` (appreciate, new to me, not relevant).
  - **Privacy:** `privacy_settings`.
- **0004 (Phase 5):**
  - **Submissions:** `submissions` (status lifecycle) or the status columns on discoveries.
  - **Moderation:** `moderation_cases`, `moderation_notes`, `reports`.
  - **Copyright:** `copyright_notices`, `counter_notices`, `strikes`.
  - **Storage:** buckets `pending` (private) and `public-media` (only approved files are copied in).
  - A submission rate-limit function.
- **0005+ (Phases 6–7):** `recognitions`, `open_archive_requests`, `editorial_features`, `notifications` (+ preferences), `trails` and `trail_items` (private by default, with a user switch to stop recording).

**Deletion behavior (summary)**
- **Account deletion:** removes the profile, private collections, notes, trails, saves and follows.
- **Contributed discoveries** stay, credited to "a former member", unless the person asks for them to be removed too.
- **Moderation and copyright records** keep only the minimum needed, for a period to be set with legal advice.

## 10. Proposed routes, components and services

**Approach:** keep the current no-build front end (plain JavaScript files) and add a few files
rather than rewriting into a framework. Ordinary reads (profiles, public collections,
discoveries) go straight from the browser to Supabase, protected by RLS. Server functions
are used only for actions that need the secret key or outside fetches. This also matters
because, as I understand it, Vercel's free plan limits a deployment to about 12 functions;
there are 6 today, so new server work goes through **one** router function.

- **Pages (hash routes, same app):**
  - **Already exist:** `#` home (becomes **Discover**), `#all` (becomes **Explore**), `#t-<aesthetic>`.
  - **New:** `#d-<id>` discovery, `#u-<username>` profile, `#c-<id>` collection, `#library`, `#contribute`, `#settings`, `#signin`.
- **Admin page:** `studio.html`, a separate page with a plain management interface.
- **New front-end files:**
  - `js/supabase.js`: a vendored copy of the official client, so there's no third-party CDN at runtime.
  - `js/auth.js`: session, sign-in dialog, current user.
  - `js/library.js`.
  - `js/contribute.js`.
  - `js/studio.js`.
- **`/api/rh` router (one function):**
  - `config`: public Supabase URL and publishable key.
  - `export`: the signed-in user's data as JSON.
  - `delete-account`.
  - `metadata`: fetches a submitted link's title and image. It follows allowlisted hosts only, refuses private IPs, follows at most 3 redirects, enforces size and time caps, and never renders the HTML.
  - `moderate`: admin-only actions, re-checking the role on the server.
  - `promote`: copies an approved upload from private to public storage.
  - `stats`: real counts for Studio.
- **Existing functions stay:**
  - `feed`, `cards`, `directory` and `art-director` are unchanged.
  - `wiki` gets a token.
  - `fonts` is unused and can be removed later with approval.

## 11. Dependencies between phases

```
1a Safety ─▶ 1b Accounts ─▶ 1c Studio ─▶ 2 Content model ─▶ 3 Discovery pages/feeds
                                  │               │                 │
                                  │               └──────▶ 4 Library (needs discovery IDs)
                                  │                                 │
                                  └──────────────▶ 5 Contribute + moderation (needs Studio, rights model, storage)
                                                                    │
                                                  6 Incentives (needs real contributions)
                                                  7 Trails / DNA / map (needs 2–4 stable)
                                                  8 Beta (needs 5's safeguards on)
```

## 12. Costs and infrastructure limits

These are from my knowledge of the free plans and **must be confirmed in each dashboard**;
prices change.

| Service | Free plan limits that matter | When it would cost money |
|---|---|---|
| Vercel Hobby | **Non-commercial use only.** About 12 functions per deployment; monthly bandwidth and function-time allowances. | Any monetization needs Pro (about $20/month per member). |
| Supabase Free | About 500 MB database, 1 GB file storage, 50,000 monthly active users. **Project pauses after a week with no activity.** No downloadable backups. | Pro (about $25/month) adds daily backups, no pausing and more space. Likely needed before a public launch, **not** for an invite-only beta. |
| Supabase Auth email | The built-in sender is heavily rate-limited, and I believe it now only delivers to the project's own team members. **Friends wouldn't receive verification or reset emails.** | A free email provider fixes it: e.g. Resend's free tier (about 3,000 emails/month) or Brevo's (about 300/day). It's a new outside service, so it needs your approval. |
| Storage for uploads | 1 GB holds roughly 2,000–4,000 resized photos. | Need a cap, and images resized to a maximum of 2000 px on upload. |
| YouTube Data API | About 100 searches a day. | Free; caching makes it enough. |
| Image screening (nudity and violence) | No good free API without sending images to a third party. | For the invite-only beta: **human review only** (spec allows). Optional later: Gemini (key exists) or a paid service, with approval. |
| Malware scanning | No free hosted scanner. | Mitigation instead: accept only JPEG, PNG and WebP; check the real file bytes; re-encode every image (which removes hidden payloads and location data). |
| Domain | Optional | About $10–15 a year. |
| GitHub Actions | Free minutes are plenty. | — |

## 13. Decisions that need the founder

1. **Database inventory:** run `supabase/inventory.sql` in the Supabase SQL editor (it only reads) and send the result, so the schema can be confirmed before anything changes.
2. **Backups:** who holds them. Option A: you click "Download" on a manual dump in the Supabase dashboard before each migration. Option B: a GitHub Action dumps the database, **encrypts it**, and uploads it somewhere private (it can't live in this public repo). A is simplest.
3. **Email for accounts:** approve a free email provider (recommend Resend; needs a free account and, ideally, a domain), or keep sign-ups to accounts you create manually for now.
4. **Wiki images:** when to switch `WIKI_IMAGES=off`. I recommend switching at the start of the invite-only beta, and having Studio pick a cleared cover image for each flagship aesthetic first.
5. **Commercial path:** when monetization starts, Vercel Pro (and likely Supabase Pro) become necessary. Nothing to approve now.
6. **Image screening:** human-only review for the beta (free), or try Gemini screening (uses your existing key; check its data terms).
7. **Unused pieces:** OK to retire `preview.html` and `/api/fonts`, and to stop the 6-hourly import once Phase 2 has migrated what it collected?
8. **Approve Phase 1a + 1b + 1c** (safety, accounts, Studio shell) as the next work.
9. **Age:** the spec says an adult beta. Should sign-up ask people to confirm they're 18+?

## 14. Testing and rollback

- **Every database change:**
  - Back up first.
  - Apply on a free Supabase **branch** or a second free project first if possible (the free plan allows 2 active projects), then production.
  - Each migration has a tested undo script in `supabase/rollback/`.
- **Tests run before every pull request:**
  - Node scripts that call the functions with mock and real data.
  - Playwright in a real browser at phone, Chromebook and desktop widths: no page errors, no overlaps, keyboard paths.
  - **Permission tests that sign in as two test users plus an admin** and check §39's critical cases:
    - A user can't read another user's private collection.
    - A normal user gets refused on admin endpoints and on direct database writes.
    - Pending files can't be fetched.
- **Deploys:**
  - Every pull request gets a Vercel preview link, so you can check before merging.
  - Undo a bad deploy with Vercel's "Instant Rollback" to the previous deployment (one click), or by reverting the pull request.
- **Emergency switches** (Phase 1c onward): pause sign-ups, uploads and auto-publishing from Studio, and `WIKI_IMAGES=off` in Vercel.
