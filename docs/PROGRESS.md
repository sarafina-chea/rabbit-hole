# Rabbit Hole 2.0: progress log

Read this first in every session, along with `docs/SPEC.md` (the product direction) and
`docs/AUDIT-AND-PLAN.md` (the plan and the reasons behind it). Update this file in the same
pull request as the work it describes.

## Next up: the engagement list (founder, 2026-12-15: "keep this list, we'll do this stuff first")

Built from `docs/ENGAGEMENT-RESEARCH.md`. Do these before other new features, in this order unless the founder says otherwise:

1. **Make For You fast**: first cards on screen in under 3 seconds, and load the rest while people look.
2. **Learn from the first few minutes**: opening a picture, playing a song, saving, following a link to another aesthetic, or skipping changes what comes next in the same visit, even for visitors without an account. Swap the welcome step's interest words for "tap the pictures you like".
3. **Start from a feeling**: vibe search ("rainy day", "cozy", "neon at night"), with the AI picking matching aesthetics, and a home page that starts scrolling right away.
4. **Near neighbours with a twist**: most next steps stay close to what someone just liked, plus one surprising pick that still fits. No random jumps.
5. **Curiosity gaps**: short teasers that ask a question the next click answers, and no dead ends at the bottom of a feed.
6. **Saving feels like making**: collections as moodboards people are proud of, with a cover and their own title, that they can share.
7. **Reward making**: credit and features for posts and Edits. (Public follower and like counts are now item 13, by the founder's decision of 2026-12-15; still no leaderboards.)
8. **No slot-machine tricks**: no streaks, no guilt notifications, no fake urgency. At the end of a long trail, show the path ("City Pop → Mariya Takeuchi → Japanese 80s ads").
9. **"What aesthetic is this?"** (founder, 2026-12-15: "yes add what aesthetic is this to the list"): someone uploads a photo of their room, outfit or a screenshot, and Rabbit Hole names the look, says why, and shows where it leads. It uses the Gemini picture recognition already set up, inside the $15 monthly cap. The uploaded photo stays private unless they choose to post it. A possible signature feature, and easy to share ("Rabbit Hole says my room is Cottagecore").
10. **Comments on posts**: replies under posts, with Report on every comment. Studio switches to turn comments off for one post or the whole site, and comments from newer members can wait for approval at first.
11. **"Answer with a post"**: under someone's post, add your own Edit, photo or take, shown linked to theirs.
12. **Share button and link previews**: one tap to share to other apps, and links that show a picture and title when pasted into a chat.
13. **Public follower and like counts** (founder, 2026-12-15: "lets add the public follower and like counts too"): real numbers only, never padded. Ranking still doesn't use follower counts, so new members can still be seen. Suggested: let each member hide the counts on their own posts.

## Coming back to (founder's requests, not built yet)

- **Members propose new aesthetics, vetted hard before they exist** (founder, 2026-12-14: "I want people to be able to add aesthetics but it has to get approved (these will be vetted pretty hard). don't implement this yet but don't forget"). Not started. It needs the founder's approval rules first: what makes an aesthetic real, the evidence asked for, and who approves. Manifesto posts ("a new idea for an aesthetic") may be the starting point.
- **"Suggest an edit" for each post on an aesthetic page, not the whole page** (founder, same day: "Suggest an edit should be for the individual posts in an aesthetic not overall.. and perhaps in the edit section in post, u can request edits to the actual aesthetic (spelling, desc, etc.)"). Waiting for the founder to confirm the exact design before building.

## Where things stand

| Phase | Status |
|---|---|
| 0. Audit and plan | ✅ Done (this pull request). Waiting on the founder's decisions below. |
| 1a. Safety (backups, RLS on existing tables, headers, lock `/api/wiki`) | 🔨 Security headers + `/api/wiki` lock built and tested (pull request #5). RLS waits on migration 0001 (needs the inventory result + a backup) |
| 1b. Accounts | ✅ Built and tested locally (pull request #5). Goes live once the founder completes `docs/SETUP-ACCOUNTS.md` |
| 1c. Studio shell | ✅ Built and tested locally (Overview, Switches, Invites, Members, Activity log) |
| 2–4 (first slice): saves, Library, collections, discovery pages, richer profiles | ✅ Built and tested locally (this pull request, migration 0003). Goes live once the founder runs 0003. |
| 3–4 (second slice): Discover feed, Follow, welcome step, feed settings | ✅ Built and tested locally (this pull request, migration 0004). Goes live once the founder runs 0004. |
| Safety and picture quality | ✅ Built and tested locally (this pull request, migration 0005). The filter works as soon as it's merged; 0005 adds Studio's Aesthetics tab. |
| 2–4 (third slice): richer aesthetic pages, Studio Pages tab | ✅ Built and tested locally (migration 0006). |
| 2–4: Notes, Appreciate, New to me | ✅ Built and tested locally (migration 0010) |
| 5 (first slice): Contribute and Review | ✅ Built and tested locally (migration 0007): pictures, links and knowledge; automatic screening; private storage for pending pictures; Studio review queue; credits on cards and profiles. |
| 5: Reports and copyright | ✅ Built and tested locally (migration 0009): report button on cards and item pages, copyright notice form (no account needed), Studio → Reports, disputes, strikes. |
| 5: Trust levels, suggested edits, add to a collection | ✅ Built and tested locally (migration 0011). **Phase 5 is complete.** |
| Brand refresh (pause between phases) | ✅ Built and checked locally: the founder's logo kit, colours and type across the site and Studio; aesthetic worlds unchanged. See `docs/BRAND.md`. |
| 6 (first part): Follow people, recognition, notifications | ✅ Built and tested locally (migration 0012). |
| 6 (second part): Open Archives | ✅ Built and tested locally (migration 0013). |
| 6 (optional) | Weekly email digest: needs a Brevo key in Vercel and a schedule. Waiting for the founder to decide. |
| 7 (first part): Rabbit Trails | ✅ Built and tested locally (migration 0014). |
| 7 (second part): Aesthetic DNA, connections, map | ✅ Built and tested locally (migration 0015). |
| 7 (last part): Editorial sections | ✅ Built and tested locally (migration 0016). **Phase 7 is complete.** |
| Fixes before the beta | ✅ Built and tested locally (migration 0017): readable text on every aesthetic's theme colours, and reporting for shared trails, public collections and profiles. |
| 8 (first part): Feedback and Studio → Beta | ✅ Built and tested locally (migration 0018). The founder's checklist is `docs/BETA.md`. |
| 8 (second part): Security, accessibility and speed passes | ✅ Done locally (migration 0019). **Phase 8's building work is complete.** What remains is the founder running the beta itself (`docs/BETA.md`). |
| Living Culture A1: For You v2 (`docs/LIVING-CULTURE.md` §11) | 🔍 Built behind a switch (`?foryou=v2`). Revised by the founder (below). |
| For You creative revision (`docs/FORYOU-CREATIVE.md`) | 🔨 Stage 1 merged (encyclopedia cards out, simpler navigation and filters, stricter pictures). The `publications` table (migration 0021) is built and tested locally. Post cards, post pages, Studio → Publications, and members' posts (sharing, pictures, upvotes, reports, profiles, Posts page; migration 0022) are built and tested locally. Next: the founder runs 0022 and tries it; then the launch switch. Picture relevance is the last step before launch. |

## Real database (inventory run 2026-12-11, before 0001)

| Table | Rows | RLS | Notes |
|---|---|---|---|
| `aesthetics` | 268 | on, no policies | Has an `id bigint` primary key, `slug` unique, and a `description` column; otherwise as the code expects. |
| `rh_designs` | 3 | on, no policies | Saved themes. |
| `rh_design_queue` | ~217 | on | **Not used by any code in this repository.** Has a status check (pending/processing/completed/failed), plus function `rh_enqueue_design`. |
| `aesthetic_designs` | ? | on | **Not used by this repository.** Keyed by `aesthetics.id`: `visual_dna`, `layout_plan`, `approved`. |
| `import_queue` | ? | on | **Not used by this repository.** Keyed by `aesthetics.id`. |

- **Other database features:** function `rls_auto_enable` (Supabase's automatic RLS for new tables), no storage buckets, 16 MB total.
- **The three unused tables** were probably made by an earlier tool or session. They're left untouched; ask the founder before using or removing them.

## Waiting on the founder

**Status 2026-12-14 (picture ideas):** after merging, run `supabase/migrations/0026_picture_ideas.sql` in a new Supabase SQL tab (SETUP step 28). Until then pages work as before, minus the molecule pictures on Protein Packaging.

**Status 2026-12-14 (uploads in Edits):** nothing to run. After merging, Edits accept your own photos as well as searched ones, once **Picture uploads** is on in Studio → Switches.

**Status 2026-12-14 (picture fix + song ideas):** after merging, run `supabase/migrations/0025_server_access.sql` in a new Supabase SQL tab (SETUP step 28 links it on the main branch). Until then, picture recognition can't save or read its answers (the live log showed `(known.data || []).map is not a function`) and song ideas stay off. Nothing to change in Vercel.

**Status 2026-12-14 (picture recognition alerts):** with 0023, also run `supabase/migrations/0024_vision_alerts.sql` (SETUP step 28, which links both on the main branch). Optional: `BREVO_API_KEY` and `ALERT_EMAIL` in Vercel for email alerts.

**Status 2026-12-14 (picture recognition):** after merging, follow SETUP step 28: run `supabase/migrations/0023_picture_recognition.sql`, get a key from Google AI Studio, add it in Vercel as `GEMINI_API_KEY`, redeploy, then switch it on in Studio → Switches. Nothing is sent to Google until then.

**Status 2026-12-14 (+ Create):** nothing to run. After merging, the top menu says **+ Create**.

**Status 2026-12-14 (everything live, Contribute hub):** after merging, the new For You is everyone's For You, Posts is in the top menu, and Contribute is one page sorted by media type. If you haven't yet, run `supabase/migrations/0022_member_posts.sql` (SETUP step 27). Then in Studio → Switches turn on **Contributions** and **Picture uploads**; until then the Contribute page says sharing is closed. Still to come before launch: the AI picture check (Gemini, $15 monthly cap; price to confirm).

**Status 2026-12-13 (members' posts):** after merging, run `supabase/migrations/0022_member_posts.sql` (SETUP step 27). It deletes the demo posts. To let members post Originals, turn on picture uploads in Studio → Switches.

**Status 2026-12-13 (publications):** after merging, run `supabase/migrations/0021_publications.sql` (SETUP step 26). Nothing visible changes yet.

**Status 2026-12-13 (picture review removed):** nothing to run. If you ran `supabase/migrations/0020_foryou_pictures.sql`, run `supabase/rollback/0020_foryou_pictures.sql` to undo it; if not, there's nothing to do. The migration file was removed so it isn't run by mistake.

**Status 2026-12-13 (For You creative revision, stage 1):** nothing to run. Look at `?foryou=v2` after merging: fewer cards than before, on purpose (see the decision below). The plan is in `docs/FORYOU-CREATIVE.md`.

**Status 2026-12-13 (For You v2, gate A1):** review the new For You by adding `?foryou=v2` to the site's address (the pull request's preview link, or the live site after merging: either way the old feed stays the default until you say so). `?foryou=old` switches back. The switch works before or after the `#` in the address (fixed 2026-12-13, after it was missed when typed after `#`). All migrations 0001–0019 are now run on the live database (founder, 2026-12-13).

**Status 2026-12-11 (Phase 8):** after that pull request is merged, run `supabase/migrations/0018_beta.sql` (SETUP step 24), then `supabase/migrations/0019_profile_privacy.sql` (step 25). Then follow `docs/BETA.md` to start the invite-only beta.

**Status 2026-12-11 (fixes before the beta):** after that pull request is merged, run `supabase/migrations/0017_member_reports.sql` (SETUP step 23).

**Status 2026-12-11 (editorial):** after that pull request is merged (last of the four), run `supabase/migrations/0016_editorial.sql` (SETUP step 22). Then pick a Discovery of the Week in Studio → Editorial.

**Status 2026-12-11 (DNA and connections):** after that pull request is merged (after Trails), run `supabase/migrations/0015_dna_and_connections.sql` (SETUP step 21). Then add some DNA and a few connections to your favourite aesthetics in Studio, so the map has something to show.

**Status 2026-12-11 (Rabbit Trails):** after the Trails pull request is merged (after Open Archives), run `supabase/migrations/0014_rabbit_trails.sql` (SETUP step 20).

**Status 2026-12-11 (Open Archives):** after the Open Archives pull request is merged, run `supabase/migrations/0013_open_archives.sql` (SETUP step 19). Then post a first request in Studio → Open Archives. Decide whether you want a weekly email digest (it needs a Brevo key in Vercel).

**Status 2026-12-11 (contribute):** after the Contribute pull request is merged, run `supabase/migrations/0007_contributions.sql` (SETUP step 13), check that the two storage buckets appeared, post a test or two, and review them in Studio → Review. Contributions stay closed to members until you turn off "Stop all contributions".

**Status 2026-12-11 (pages):** after the pages pull request is merged, run `supabase/migrations/0006_aesthetic_pages.sql` (SETUP step 12).

**Status 2026-12-11 (safety):** after the safety pull request is merged, run `supabase/migrations/0005_aesthetic_rules.sql` (SETUP step 11), then look over **Studio → Aesthetics**: the automatic list may be wrong both ways.

**Status 2026-12-11 (later):** 0003 is live. Next: run `supabase/migrations/0004_follows_and_interests.sql` (SETUP step 10) after the Discover pull request is merged.

**Status 2026-12-11:** the founder ran 0001 and signed up, but saving the profile failed. Fix: run `supabase/migrations/0002_explicit_grants.sql`. **Then** follow the rest of `docs/SETUP-ACCOUNTS.md` (backup, inventory, migration, Brevo, Supabase settings, publishable key, admin account).

1. Run `supabase/inventory.sql` in the Supabase SQL editor (read-only) and send the result.
2. Choose how backups are kept (manual dashboard download recommended to start).
3. Email: ~~Resend~~. The founder chose **Brevo's free plan** (no domain needed; sends from a Brevo address until a domain exists). Resend's free plan only emails addresses other than the owner's from a **verified domain** (about $10–15 a year). Waiting on: buy a domain (recommended), or use a free alternative.
4. Add `IMPORT_TOKEN` (any long random password) in Vercel **and** as a GitHub repository secret. Until then `/api/wiki` stays open, as before.
5. Decide when to turn `WIKI_IMAGES=off` (recommended: when the invite-only beta starts).
6. Human-only screening for the beta, or try Gemini?
7. OK to retire `preview.html` and `/api/fonts`, and to stop the import job after Phase 2?
8. Ask sign-ups to confirm they are 18+?

## Decisions (newest first)

- 2026-12-15: **For You learns from the first few minutes** (engagement list, item 2). Opening an aesthetic or a post from a card (+3), saving (+2), playing a song (+2), a card mostly on screen for 2.5 seconds (+0.5, once), More like this (+4), Less like this and Hide (wipe it out and go below zero). Scores are per aesthetic, kept in this browser only (`rh-taste` in localStorage), fade by half each week, at most 150 aesthetics. They raise or lower cards of that aesthetic already waiting, and a clear "I like this" (2 or more) fetches 4 aesthetics straight away: more of the liked ones and their neighbours on the wiki (`/api/directory?near=`). Each card says why ("near Heian Japan, which you liked"), and the first time a visit saves or plays something a note says "Noted: you'll see more like …". Members who untick Personalize get none of it; Settings' "Reset recommendations" also clears it; cards picked this way have "Forget what this browser learned" in their menu. Nothing is sent to the server or the database.
- 2026-12-15: **The welcome step starts with pictures to tap** (engagement list, item 2: "swap the welcome step's interest words for tap the pictures you like"). Up to 16 pictures from For You's starter set, one per aesthetic; a tapped picture shows its name, teaches For You, and chooses the topics that aesthetic belongs to (from the wiki's categories), which then suggest aesthetics to follow as before. The topic words are still there, folded under "Prefer words? Pick topics", for anyone who prefers them or can't see the pictures. If no pictures load, the words open instead.

- 2026-12-15: **For You opens with a ready-made starter set** (founder: "start with making For You fast"). Measured on the live site on a phone: the first picture took 14 to 26 seconds, because every visit built about 14 random aesthetics from scratch (Wikipedia, museums, Commons, music) before showing anything. Now `/api/feed?start=1` gives the first page of up to 16 aesthetics, trimmed to cards For You can show (pictures people chose for the subject, with clear rights, and songs with a preview). The CDN keeps it for an hour and keeps serving it while the next one is made, so visitors get it at once. Aesthetics someone has opened before (they have saved picture ideas in `ai_pictures`) are tried first, because their pages are usually already in the CDN; it fetches them through the site's own address so it shares that copy. A set with fewer than 6 aesthetics is kept only a minute. The visitor's own picks (interests, follows, "more like this") still load straight after, in the background, and join the mix; if the starter set fails, For You works the old way. No new services, no database change, no extra Gemini use.

- 2026-12-15: **Public follower and like counts will be shown** (founder: "lets add the public follower and like counts too"). This replaces the older rule in `docs/SPEC.md` and `docs/LIVING-CULTURE.md` not to show follower counts or popularity numbers. Still in force: never fake or pad numbers, no leaderboards, and For You doesn't rank by follower count. Not built yet (engagement list, item 13).
- 2026-12-15: **The engagement list goes first** (founder: "keep this list, we'll do this stuff first"). See "Next up" at the top of this file.

- 2026-12-15: **Sign out on your own profile page** (founder: "we don't have a log out button I'm stuck inside"). It was only at the bottom of Settings, which nothing pointed to plainly. Now it's next to "Edit profile and settings" and "Your library" on your own profile (the @name in the top menu).

- 2026-12-14: **Gemini suggests what pictures to search for, per aesthetic** (founder, about Protein Packaging after the first fix: "theres even more literal protein images here I want workout protein packaging... like for protein powder or food or drink"). The wiki lists "Protein Design" as another name for Protein Packaging, and that name pulled in Wikipedia's molecule article and the Commons category of molecule pictures. Migration 0026 and `pictureIdeas` in `api/_vision.js`.
  - **Once per aesthetic, saved for everyone** (`ai_pictures`): up to 8 concrete searches ("protein powder tub", "protein bar wrapper") that go first, trusted like hand-picked ones, and the Wikipedia article about the same subject, or none. The article is used only if Wikipedia has it. Same switch, cap and alerts; about $0.0002 an aesthetic.
  - **Without an answer** (switched off, no money): the wiki's other names no longer choose the Commons categories, can match a Wikipedia article only if it's described outright as a style, and science subjects (molecules, proteins, genes, diseases…) never count as a style.

- 2026-12-14: **Wikipedia only counts as the same subject when the names match** (founder, about Protein Packaging showing protein molecules: "does this look like what I meant by protein packaging?? clearly not"). Wikipedia sends "Protein packaging" on to "Protein design", whose description ("design") passed the style check. Now the article's title and the aesthetic's name must share all their words one way or the other (Y2K → "Y2K aesthetic" still matches; "Protein design" doesn't). Its pictures and history text no longer appear on that page.
- 2026-12-14: **City Pop and Rococo are no longer pinned first** in "Today's rabbit holes" on the home page (founder: "city pop and roccocco always show up first... fix it"). They were pinned as the first hand-designed worlds; now all twelve are picked by date. Discover itself was never pinned: it picks at random, with extra weight for aesthetics you follow.
- 2026-12-14: **Text style buttons instead of the formatting help** in the post form (founder: "remove this and put buttons for styling"): Bold, Italic, Heading, Quote, Link. They add the same marks the post page already understands. A heading or quote gets the blank lines it needs to be its own paragraph.

- 2026-12-14: **Edits take your own photos too** (founder: "can we make it so they can upload their own photos to edit?"). The upload Originals already used, now also under an Edit's picture search. The promise fits an Edit: "I took this picture myself (or I own it)". As with Originals, the picture stays in private storage until an editor approves the post, follows the Picture uploads switch and the 20-a-day limit, and has its location data removed.
- 2026-12-14: **An out-of-date page reloads itself after "back"** (founder: going back from Studio showed B-Movie Horror pink, with the old "Contribute" button). The browser can show a page kept in memory from before an update. Now, when that happens and the site has changed since, it reloads; when nothing changed, you keep your place (For You's back-button promise). Studio never changes a page's look unless Save is pressed.

- 2026-12-14: **Songs come from Gemini's suggestions, checked on Apple Music** (founder: "why is eveery song just a song called 16-bit and not anything else related. u have ai now. use it"). Migration 0025, `songIdeas` in `api/_vision.js`, used by `api/feed.js`.
  - **Why it was wrong:** for aesthetics-wiki pages, the feed searched Apple Music for the aesthetic's name and kept tracks with that name in the title, so 16-bit played "16 Bit" by unrelated artists.
  - **Now:** Gemini is asked once per topic for up to 15 real songs that fit (for a game, film or character its soundtrack counts). The list is saved for everyone in `ai_music`. A suggestion is shown only if Apple Music has a song with that title by that artist; a made-up song never appears. The wiki's own songs and artists still come first, taken in turn with the suggestions.
  - **The old name search** is now only a last resort, when there are no suggestions, and it keeps only songs Apple Music files under a genre with that exact name.
  - **Money and switches:** the same switch, cap, daily limit and alerts as pictures, recorded in `ai_usage` as purpose `songs`. One list costs about $0.0005. If it's off, out of money or Google fails, the feed works as before; a failed topic is tried again after a day. Two visits at once ask only once.
  - **Speed:** the first visit to a topic waits at most 7 seconds for the list. If it isn't ready, that page is cached for 5 minutes instead of a day, so the songs arrive soon.

- 2026-12-14: **The server is granted the tables it uses (migration 0025).** Production Supabase gives the server's key only what a migration grants. 0023 and 0024 didn't, so picture recognition answered "Something went wrong" on the live site. The server also couldn't write notifications, so server-sent notifications (a post published, the money alerts) had been failing quietly since they were added. The local test database now uses the same strict rules, which is how this was reproduced. If the tables can't be read, recognition now stops before paying Google and Studio → Overview says to run the migration.

- 2026-12-14: **Picture recognition tells the founder when money runs low or out, and falls back by itself** (founder: "once we run out, Let me know and once we run out lets go back to the old way automatically"). Migration 0024.
  - **Alerts:** each admin gets a notification under the bell, once a month at 80% of the cap and once when it's reached. They also go by email through Brevo if `BREVO_API_KEY` and `ALERT_EMAIL` are set.
  - **At the cap:** nothing more is sent to Google, and new pictures are shown the old way, without a check. Browsers stop asking for the rest of the visit. Saved answers are still used (free). It starts again by itself on the 1st.

- 2026-12-14: **Picture recognition with Google Gemini** (founder: "let's set up gemini image recognition now"; earlier: "cap it at $15.00"). Migration 0023 and `api/_vision.js`.
  - **One call per picture, saved for everyone** (`picture_insights`), so nothing is paid twice. It records what's in the picture and how well it fits its aesthetic.
  - **Money:** every call's tokens, as Google reports them, are priced and recorded (`ai_usage`). The server checks the month and the day before each call and stops at the cap ($15, set in Studio → Switches) and at a tenth of it in a day. Unknown models are priced high so the cap holds. The prices came from published lists (Google's page couldn't be opened from the build machine); `GEMINI_PRICE_IN/OUT` override them.
  - **Models:** Flash-Lite, cheapest first (2.5, then 3.1, then 3.5); a retired one is skipped automatically. `GEMINI_MODEL` overrides.
  - **Safety:** only sealed feed pictures are sent, so nobody can make the server fetch an address of their choosing. People aren't named from faces (only if the caption names them). Names with markup or addresses are dropped, and blocked topics are filtered. Unsafe pictures get no links.
  - **Where it shows:** the picture viewer ("In this picture: …", as rabbit holes) and For You (off-topic and unsafe pictures left out, clear fits favoured). Aesthetic pages themselves are unchanged (§9: eligibility is separate from the archive).

- 2026-12-14: **One Create button** (founder: simplify the navigation and consolidate duplicate publishing actions). The top menu's Contribute became **+ Create** (still custard, still the signature action) and opens the same Create page (`#contribute`) and the same publishing steps; no second workflow. Removed the duplicates: For You's "Share something" and "All posts" (Posts is in the top menu), and the "Share something" buttons on the Posts page, Your posts and your profile. **"Newly saved" was kept:** it's everyone's newest saves across the site, not your own saved things (those are in Library), so renaming it "Saved" would mislead.

- 2026-12-14: **Everything is live for everyone** (founder: "add everything to the live site. the whole contribute section needs to make sense based on the type of media on the site"). The new For You is the default in code (the Studio launch switch was removed); `?foryou=old` stays as a way back. `#contribute` is one hub that sorts by media: **Post it** (your own post on the Posts page and For You) versus **Add it to an aesthetic's page** (a picture, link or knowledge for that page), with Open Archives and Fix a page alongside. `#share` opens the same hub; Your posts sits in the Contribute tabs.

- 2026-12-13: **Members' posts** (migration 0022; `docs/FORYOU-CREATIVE.md` stage 4 and "How posts are ranked"):
  - **Every post is reviewed first.** Members write and send for review; only editors publish. Changing a published post (words or pictures) sends it back.
  - **Pictures are checked by the server, never trusted from the browser.** Picked pictures must carry the feed's seal (so the credit and licence are real) or come from the member's saved finds, with a clear open licence, from known picture sites. A member's own pictures are stripped of location data, stored privately, and made public only when an editor publishes the post.
  - **Upvotes, not likes or follower counts.** One per member per post, not on your own; counts are public, voters are private. Ranking uses upvotes with diminishing returns plus newness that halves every three days.
  - **Uploads follow the existing uploads switch**, so Originals wait until the founder opens uploads.
  - **The new For You stays behind a switch** (Studio → Publications); posting works now regardless, through `#share`, `#posts` and profiles.
  - **Demo posts deleted** (founder's request); the seed file is gone.

- 2026-12-13: **Post pages and cards** (`docs/FORYOU-CREATIVE.md` stage 3):
  - Every publication has its own page at `#p-<id>`, which can be shared. For You cards link there.
  - **No likes, counts, comments or Save on posts yet**, because none exist for publications; showing them would be fake.
  - Rabbit Hole Editorial is always shown as "Rabbit Hole Editorial", never as a person. Outside recommendations show a box naming the original, its platform and author, saying they aren't a Rabbit Hole member.
  - A post whose picture fails to load keeps its words and loses the picture; an Original (which is its picture) is dropped.
  - New For You filters **Reads** (Takes, Finds, Manifestos) and **Collections** (Edits) appear only when there are such posts.
  - Demo posts are written by Rabbit Hole as placeholders, use real credited open-licence pictures, and are labelled on every card and page.

- 2026-12-13: **Publications** (migration 0021; `docs/FORYOU-CREATIVE.md` §3, §7, §8):
  - **One table for five formats** (`publications`, plus `publication_images`), not five systems. The existing `submissions` table stays for contributions to aesthetic pages; publications are people's own work and opinions, with an author.
  - **Origin** is one of member, editorial, external, archive, demo. "Rabbit Hole Editorial" is how admin-written posts are shown, never as a person. External recommendations require the original's address; the original author is credited as text, never given an account.
  - **Demos are admin-only in the database** (always `preview_only` and `is_seed`), so they can't leak even if a screen has a bug.
  - **Review first:** members can't publish; only admins can. Changing a published post's text sends it back for review. Members can't add pictures directly yet: uploads will go through the server and a private bucket, like contributions (next PRs).
  - **What's required is light** (§4): a two-sentence Take is enough. Titles are optional except for Edits.
  - **The transition is a setting** (`foryou_stage`), not hard-coded (§8).
  - **Not yet:** reports and comments on publications, following creators' publications, the composer, post pages. Those come with the screens.
- 2026-12-13: **Picture review in Studio removed** (founder: picture relevance will be "out last step before launch… we're gonna use the paid one with Claude eventually"). PR #39 (Studio → For You pictures, migration 0020) is reverted. Kept from it: a layout fix (a wide card that would leave a gap stays one column wide, so reading order never jumps up) and background loading when the pool is full. For You keeps stage 1's interim picture rule until the AI check. The next migration is **0021**, so 0020 never means two different things.
- 2026-12-13: **For You creative-community revision adopted** (`docs/FORYOU-CREATIVE.md`, the founder's brief; it supersedes the conflicting For You parts of the Living Culture brief). Stage 1 decisions:
  - **Removed from For You:** mini discoveries, connection cards, decade labels and definition text. Invitations to a rabbit hole are now led by one of its pictures ("Fall into …"), at most one in 20 cards.
  - **Filters are Everything · Visuals · Music** for now. Reads and Collections are added when Takes and Edits exist, so no filter is ever empty.
  - **Navigation:** one "For you" (the tab; the heading is for screen readers only). "All rabbit holes" is no longer repeated on the page; it's in the site header.
  - **Interim picture rule:** For You shows only pictures a Wikipedia article chose for its own subject, museum pictures, and editor's picks. Keyword searches (Openverse, Commons search) and guessed Commons categories are left out: tested on 2026-12-13 they gave a football shirt for Neo-Y2K and a railway station for Glassmorphism. They still appear on aesthetic pages. The feed now labels how each picture was found (`pick`), so this can be checked. **Result: fewer pictures, so the preview is shorter.** Even article pictures are sometimes off (a 1920s bathing suit for Hypebeast), so the reviewed picture pool moves up to stage 3.
  - **Songs never fill the gaps:** at most 3 in any 10 cards, even when pictures run short.
- 2026-12-13: **Living Culture brief v2.1 adopted** (`docs/LIVING-CULTURE.md`; founder: "Do all of your recommendations… do what you think is best"). For You becomes the flagship. Four calls, made on the founder's behalf:
  - **Aesthetics Wiki uploads stay out of For You**, because their rights are unclear (brief §11.1). They stay on aesthetic pages for now (the `WIKI_IMAGES` personal-test switch). For You pictures come from Wikimedia Commons, Openverse, museums and approved contributions, all with real licenses.
  - **For You becomes the home page** once approved. Until then it shows only with the `?foryou=v2` switch.
  - **Working method:** commit to a branch and open a pull request. Nothing reaches the live site until the founder merges it. This counts as the "authorization to commit" the brief asks for.
  - **`docs/BRAND.md` is the brand spec** the brief calls `BRAND_SPEC.md`: its colours match the brief exactly. The brief is saved in `docs/` (it holds no private details).
- 2026-12-13: **What goes into For You (v2)**, so nothing is invented:
  - **Rabbit hole invitations** use the aesthetic's own first sentence, credited. Written teasers such as "How four colors shaped early PC game art" need a reviewed field (Studio, gate B), so none are shown yet.
  - **Mini discoveries** are whole sentences, 25–60 words, that name their subject and don't start mid-thought.
  - **Connections** say only "the Aesthetics Wiki lists these as related", never influence.
  - **Essays, questions and community cards** don't exist yet, so their share goes to the other card types.
- 2026-12-13: **Rabbit holes go deeper, like Wikipedia** (founder: "if we're in the rabbit hole of goth and you see rock lobster come on, then you can click on rock lobster… B52 rabbit hole… a different artist… a different genre"). Every song card's title now opens that song's own rabbit hole. A song page plays the song and offers its band, label, city and people. A band's page offers its songs and members, and a genre leads back into the aesthetic worlds. Fixed two dead ends: a musician's page offered only itself, and song pages offered words like "Guitar" and "Riff".
- 2026-12-13: **Picture sizes keep varying all the way down** (founder: "after you scroll, things become too similar in size"). Every third picture is large, a wide picture now and then fills the whole row like a magazine spread, some are small squares, and columns are narrower so the contrast shows. On phones, every fourth wide picture runs full width.
- 2026-12-13: **The modern look for every aesthetic** (founder: "lets do the same type of thing across the board… ur allowed to [change the background] as long as it looks modern eg goth can be black"). A house designer (`js/designer.js`) sorts all 1,161 aesthetics into about 40 families, each with fitting palettes (dark ones for goth, vampire, noir, cyberpunk and similar) and free Google Fonts pairings. Rococo got a hand-written modern theme in place of its script-font arch. About 30 obscure names get a neutral editorial look. Details are in `docs/BRAND.md`.
- 2026-12-13: **Modern reinterpretation, not costume** (founder: City Pop "should feel like a modern version of Japanese 80s rather than extreme copy of 80s vintage/retro stereotypes"). The rule is written down in `docs/BRAND.md`.
  - **City Pop** is the second pilot: cool paper white, pale pool blue, a softened sunset pink and indigo ink, set in Zen Kaku Gothic New (free). The neon title, grid, sunset and shadows are gone.
  - **Revised the same day after founder feedback** ("it doesn't have much character… the pink could still be nice"). From three mocked options the founder picked A: Unbounded for titles, the Japanese name シティ・ポップ under the title, and the pink used for Follow, the chosen filter and play buttons (`accentActions`).
  - Themes can set `titleWeight` and `titleTracking`. The small label above the title now uses the aesthetic's accent, in a shade that passes contrast.
- 2026-12-12: **Phase 1 pilot: one calm interface, each aesthetic shown through its content** (founder's direction: "every rabbit hole should feel different, but all feel like the same beautifully designed product").
  - **Pilot:** only 90s Butter Mom uses the new look, via `"layout": "modern"` in `themes.json`, with the founder's palette (cotton #FAF8F0, butter #F1E3A4, denim #8D9FB6, ink #293747; linen #BDB6A5 is mixed into the card colour) and Instrument Serif / Instrument Sans (free Google Fonts).
  - **What the shared look fixes:** no background patterns, sans-serif controls and captions, rectangular buttons, 10px cards and 6px pictures, compact title with Follow and the page links in one row, title and grid on the same edge.
  - **What stays each aesthetic's own:** title and heading typeface, palette, pictures and words.
  - **Compare:** add `?look=modern` to any aesthetic's address to preview it in the new look, or `?look=classic` to see the old one. Nothing else changes until the founder approves the rollout.
  - **Captions:** picture captions that are file names ("F4b5a076d2ac…", "Tumblr oetnhn… 1280") are hidden, and ones like "Old-books-436498 480" are tidied to "Old books", on every page. The saved title stays as the source gave it (the card's fields are sealed by the server).
- 2026-12-12: **Card buttons on phones get their own strip.**
  - **The problem:** on touch screens the card buttons (Details, Appreciate, New to me, Report, Save) can't wait for a hover, so they sat on top of labels, text and the song play button.
  - **The fix (style.css only):** on touch screens each card keeps a strip at the top for its buttons, drawn in that aesthetic's own colours. On narrow two-column cards, Save shows just its icon (the screen-reader name is unchanged), and with a Details tag the hearts move to a second row. Computers with a mouse are unchanged.
- 2026-12-11: **Phase 8 security pass: members' private settings are now private** (migration 0019).
  - **Found during the pass:** any visitor could read every public member's interests, notification choices, trail-history setting and 18+ confirmation time through the database address.
  - **The fix:** others now get only the public profile columns, and each member reads their own settings through `my_profile()`.
  - **The rest of the pass found nothing to fix:**
    - every table has row rules, and visitors can't write to any table;
    - every function with extra rights has a fixed search path, and the admin ones refuse visitors;
    - no one can change roles directly;
    - every server action that changes something checks who's signed in, and admin actions check for an admin;
    - the live site sends the expected security headers.

  `supabase/tests/security-audit.sql` repeats these checks on demand.
- 2026-12-11: **Phase 8, the beta tools.**
  - **Feedback is the beta's user research.** A small Feedback button for signed-in members only; it's private to them and the founder.
  - **The page address is optional and is the only extra thing sent.** Nothing else is collected about the member's device or browser.
  - **The founder's answer is a reply the member sees,** not a hidden note: anything stored on their feedback is visible to them, so it's labelled honestly.
  - **Studio → Beta counts everything from the database.** Moderation time is measured from sending to decision. That isn't the founder's working time, and the page says so.
  - **Vercel usage isn't readable from Studio,** so the page points to the Vercel dashboard instead of guessing.
- 2026-12-11: **Readable colours inside each aesthetic's theme.** Several themes had accent colours that white text barely showed on (for example Cottagecore's turquoise), and the theme's accent was also used as text on pale backgrounds. Each theme keeps its own colours. When a theme is drawn, the site picks a readable text colour for its accent from the theme's own colours. Where the accent is used as text, or behind text, it uses a slightly deeper or lighter shade of the same accent. Faint credit and subtitle text was made a little stronger. No global colours are brought into the worlds.
- 2026-12-11: **Members' own public things can be reported** (the spec's "reporting everywhere"): shared trails, public collections and profiles.
  - **Take down** makes it private and locks it, rather than deleting it, so nothing a member made is lost and **Put it back** undoes it exactly.
  - Admins can see a member's trail only once it has been reported; otherwise trails stay private to their owner, even from admins.
- 2026-12-11: **Phase 7, editorial sections.**
  - **The six sections are the spec's:** Discovery of the Week, Through Their Eyes, Forgotten Worlds, Sounds from the Rabbit Hole, From the Archives and Hidden Gems. Each section only takes the kinds of thing that fit it; for example, Forgotten Worlds takes aesthetics.
  - **Picked by a person, never by a formula** (the spec allows signal-based nominations later, with the founder having the final say). Each pick can carry a note in the founder's words.
  - **No fabricated editorial activity:** a pick is shown only while it's live and only if what it points to is still public. A find taken down, or a collection or profile made private, disappears from the sections automatically. Empty sections aren't shown.
  - **Discovery of the Week** ends after seven days by default, so an old pick doesn't sit there forever unnoticed.
- 2026-12-11: **Phase 7, Aesthetic DNA and connections.**
  - **DNA lives with the page:** it's stored with the aesthetic page, so page history and restore cover it. Every entry must say whether it's documented (with a source), an interpretation or an editorial suggestion. That keeps history apart from modern readings (the spec).
  - **The connection types are the spec's list:** influence, shared origins, looks alike, fashion, art, music, architecture, typography, materials, colour palette and neighbouring internet subculture. Only influence has a direction.
  - **Suggestions are moderated:** members' suggestions are always held for review, even if a browser tries to publish one. Restricted members can't suggest. There's a limit of 10 a day, and duplicates are refused. Accepted suggestions credit the member (only if their profile is public) and count as improvements.
  - **The map is simple on purpose:** the aesthetic in the middle, its connections around it, and theirs one step out, at most eight per neighbour. There's no physics engine or extra library. A plain list underneath carries the same information for screen readers.
  - **The old "Related aesthetics" list stays** beside connections. It's quick to fill, while connections carry an explanation.
  - **Also fixed:** Studio's page editor showed an empty "Hidden pictures" heading twice.
- 2026-12-11: **Phase 7, Rabbit Trails.**
  - **What counts as a trail:** following links inside a rabbit hole extends the path, as before. Opening an aesthetic any other way (search, the lobby) starts a new one. A single aesthetic isn't a trail.
  - **History is private:** it's on by default and members can switch it off. With it off, the database refuses to store paths, even if a browser tries. It can be cleared and is never shown on profiles. The newest 100 paths are kept, so it can't grow without limit.
  - **Sharing is by choice:** saved trails are private until shared. A shared trail opens for anyone with its link. It names its maker only if their profile is public, and it's listed on the profile only then.
  - **Not included:** reporting a shared trail. A trail is only aesthetic names, plus a title and note written by its maker. If shared trails are misused, a report button can be added the same way as for posts.
- 2026-12-11: **Phase 6, Open Archives.**
  - **Only real gaps:** Studio suggests aesthetics that members follow and that have few published discoveries. There are no countdowns, "X people are looking" figures or made-up urgency. "Most wanted" is the only priority label shown publicly.
  - **Recommendations are private and simple:** a request shows first for a member when it matches an interest they chose or an aesthetic they follow, and the page says which. Nothing shows if personalising is off. Only up to three appear on Discover, and only when something matches.
  - **Answers are normal contributions:** same screening, review and limits. An answer must include the request's aesthetic. A closed or filled request takes no new answers.
  - **Filling is a person's choice:** only an admin can mark a request filled, and only with a published answer and a reason. It gives an "Open Archives" recognition (shown on the profile) and a notification. The filler is named publicly only if their profile is public.
- 2026-12-11: **Phase 6, first part.**
  - **Following people is private:** nobody sees who follows them and there are no follower counts (the spec). Only public profiles can be followed.
  - **Recognition is always chosen by the founder:** founding contributor once per person, featured contributor per aesthetic, each with a public reason. Nothing is automatic, and there are no points, levels or leaderboards.
  - **Impact notifications** count *different people* per post per day (saves, Appreciate, New to me), never name them, and don't grow if someone takes a reaction back and gives it again.
  - **No email yet:** notifications are on the site only. A weekly email digest needs a Brevo key in Vercel and a schedule, so it waits for the founder's go-ahead rather than adding a switch that does nothing.
  - **Bug found and fixed:** on shared posts, Save, Appreciate and New to me could show as already pressed for everyone. Fixed, and a check was added.

- 2026-12-11: **Brand refresh** (founder's Brand Guide v1.0 and logo kit).
  - **Look:** light paper pages with ink text, a periwinkle top bar and home splash, deep periwinkle buttons and links, custard for Contribute and highlights.
  - **Aesthetic worlds keep their own look.**
  - **Fonts:** kept the existing ones (Fraunces upright for headings, Bricolage Grotesque for the interface), so nothing new was added. The guide leaves final typefaces for later.
  - **Quiet buttons:** "Cancel" and similar small buttons are white with an ink outline, not custard. Custard on every small button would be too loud. Custard is kept for Contribute and `.btn.secondary`.
  - **Admin buttons on cards:** the founder's Feature/Hide buttons moved to the bottom left, because they covered the Save button.
  - **No changes** to features, data, routes or wording, apart from one sentence: "You can send no daily limit" became "There's no daily limit for you".

- 2026-12-11: **Trust levels change on their own** (founder approved the defaults).
  - **The rule:** Established after 5 published posts, Trusted after 20. Any takedown in the last 90 days means back to New member. All three numbers are switches in Studio.
  - **The founder's say wins:** setting a level by hand stops automatic changes for that person until "Back to automatic". Curators and admins are never changed automatically.
  - **Suggested edits always go to the founder.** Even Trusted members' edits wait for review, because they change the shared pages. Accepted edits name the member on the page. Every page change keeps an earlier version that can be restored.
- 2026-12-11: **Appreciate and New to me are private.**
  - **What they mean:** "I love this" and "I'd never seen this before".
  - **Who sees what:** nobody sees who reacted, and no public counts are shown, as the spec asks.
  - **What the poster sees:** a member who shared something sees private totals on their own posts. Their own reactions aren't counted.
  - **Where they're kept:** in the database (`reactions`), so the For You page can use them later.
  - **Not relevant:** this third reaction from the plan is left for the For You work, where it will have a purpose.
- 2026-12-11: **Private notes are stored on the save itself** (`saves.note`, up to 2,000 characters). Only the owner can read or change them. The database allows changing only the note column. "Download my data" now includes notes, reactions and contributions.

- 2026-12-11: **Reports and copyright work the way most sharing sites do: notice and takedown.**
  - **Reports:** members report with a reason (hate, harassment, sexual content, violence, self-harm, spam, wrong information, wrong aesthetic, other). They need to be signed in, and can send 20 a day.
  - **Copyright notices:** anyone can send one, without an account, with a name, an email, a description of the work and two sworn-style statements. Notices are limited to 5 a day from one place (stored as a scrambled code, never the address). Only admins can read reports. The claimant's email isn't put in the activity log.
  - **What a takedown does:** it hides the item everywhere at once. A contributed picture also leaves the public storage bucket.
  - **Keep it** closes every open report on that item.
  - **Automatic hiding:** if 3 different members report the same item, it's hidden until the founder decides.
  - **Disputes and strikes:** a copyright takedown of a member's post can be disputed once. The founder can then put it back. At 3 copyright strikes (the `strike_limit` setting), the member is restricted from contributing. The server can change only that one column of `user_roles`.
  - **Live cards:** reporting a card pulled in from outside the site stores it first. Once it's taken down, it's dropped from aesthetic pages too.
- 2026-12-11: **Before a public launch** (founder to check with someone who knows the law): sites that host what users post usually register a copyright contact with the US Copyright Office (a small fee) and list it on a copyright page. Not done. It needs the founder's decision and payment.

- 2026-12-11: **Pictures people found don't need a license** (founder's decision: "it's never on the social media user"). As on other sharing sites, a picture can be marked "I found it", with where it's from and who made it as **optional** credit. These are published with rights "unknown", so they're never offered as profile pictures. Every picture is still reviewed by a person. Protection for copyright owners moves to a **takedown route** (report and remove), which is the next Phase 5 item. Migration 0008.
- 2026-12-11: **Admins can post without two-step sign-in.** Posting isn't a privileged action. Reviewing in Studio still needs two-step sign-in.

- 2026-12-11: **Contribute, first slice.** Three kinds, as on most sharing sites: **a picture** (uploaded), **a link** (YouTube and Spotify play in their own official players; other links open the original site), and **knowledge** (history, a fact or a correction, which needs at least one source). Each is linked to 1–5 aesthetics and says how it relates.
- 2026-12-11: **Everything is screened on the server, then a person decides.** The tables can't be written from a browser, so screening can't be skipped. The automatic checks:
  - **Account:** email confirmed, username chosen, not restricted, contributions open (admins can always try), and the daily limit (3 for new members, as the spec suggests).
  - **Content:** required fields and rights.
  - **Links:** https only, no hidden passwords, no private or local machines, no shortened links.
  - **Pictures:** real picture files only (JPEG, PNG or WebP, checked from the file itself), at most 4 MB and at least 200 pixels. Hidden photo data such as location is removed.
  - **Duplicates and words:** duplicate links and pictures; the safety filter's hate and extremism rules; spam signs.
  
  Problems stop the submission with a plain list. Anything else noteworthy is passed to the reviewer as a note. There's no free automatic image scanning, so **every picture needs a human look**. If screening can't run, nothing is stored.
- 2026-12-11: **Pending pictures are private.** They're stored in a private storage bucket and shown only through 10-minute links to their sender and admins. Only when published is a copy put in the public bucket, as the spec requires. Pictures that aren't accepted or are withdrawn are deleted.
- 2026-12-11: **Rights for uploads:** your own work (choose CC BY, CC BY-SA, CC0, or "all rights reserved, shown here with my permission"), public domain, or an open license (source link, license and creator required). "With my permission" pictures get a new rights value, `contributor_permission`, so they can't be used as anyone's profile picture.
- 2026-12-11: **Credit:** published contributions say "Shared by @username" (linking to the profile) and appear in a Contributions section on the profile. The reviewer's messages are shown to the contributor. Internal notes aren't.
- 2026-12-11: **Auto-publishing** stays off. If the founder turns off "Nothing publishes without review", trusted members' links and knowledge with nothing flagged publish after screening. Uploads always wait for review.
- 2026-12-11: **Fixed:** saved YouTube videos and Spotify players couldn't show in the Library or on discovery pages. Saving dropped the video's ID, and the card's own ID replaced it. New saves keep it, and older saved videos get it back from their YouTube link.

- 2026-12-11: **Aesthetic pages mix in saved finds.** Finds that members saved from an aesthetic come back on its page: featured ones first, the rest two per page, each labelled with how it relates (historical origin, modern take…). Filter buttons: pictures, music and video, words, saved finds, and by relationship.
- 2026-12-11: **The founder edits pages in Studio → Pages** (migration 0006): introduction, decade, facts and related aesthetics. Every fact is marked **documented** (a source is required, enforced by the database) or **interpretation**, as the spec asks. Corrections sit on top of the wiki and can be reset.
- 2026-12-11: **Feature and Hide happen on the page itself.** Admins see ★ Feature and Hide here on each card. Featuring a live card stores it as a discovery first (sealed, like saving). Hiding a live picture lists its address for that page only. The server checks admin rights, including two-step sign-in, through the database. Featured finds become Discover's editorial share (until now always empty).
- 2026-12-11: **Studio shows outside pictures** (its security rules now allow https images, scripts are still locked down) so thumbnails appear in Pages and, later, the review queue.
- 2026-12-11: **Fixed:** Met Museum pictures (added in the safety pull request) were dropped by the browser because the Met wasn't on its list of allowed picture sources.

- 2026-12-11: **Safety filter for aesthetics.** The founder found "Nazi Chic" on the site. Each aesthetic's name and opening paragraph are now checked against written rules (`api/_safety.js`):
  - **Blocked** (never listed, opened, suggested or saved): hate and extremism, glorifying terrorism or real violence, sexualising minors, misogynist hate movements. Currently 10, including Nazi Chic, Fashwave, Hyperborean, Terrorwave, Nymphet and Incelcore.
  - **Content note** (opens after "Show it", never suggested, no picture on its card): gore, drug glamour, self-harm and eating disorders, explicit sexual themes, real violence footage. Currently 14, such as Heroin Chic, Traumacore and Pastel Gore.
  - Sentences that describe *opposing* or *critiquing* these things don't count, so Swingjugend (young people who opposed the Nazis) stays.
  - The automatic list is made by `scripts/safety-audit.js` and stored in `api/data/safety.json`. Rerun it now and then; review changes before committing.
  - **The founder overrules it in Studio → Aesthetics** (migration 0005). Every decision is logged.
  - Anything typed into search is checked the same way, live.
- 2026-12-11: **Pickier pictures.** Picture searches used to look up a motif on its own (e.g. "Polka dot"), which brought random photos into unrelated aesthetics. Now every search includes the aesthetic's name, and a picture is kept only if its title, tags, description or categories actually mention the aesthetic (or the person or place searched for, by full name). Words like swastika, nazi or nude are never let through.
- 2026-12-11: **More sources:** the aesthetic's own Wikipedia article (history paragraphs marked "From Wikipedia", plus its pictures) when Wikipedia has a matching style or movement page; Wikimedia Commons categories named after the aesthetic; and the Metropolitan Museum's open-access collection. Pinterest, Instagram and TikTok are still not scraped: it breaks their terms and the spec's rules, and their pictures can't be credited.

- 2026-12-11: **Discover is built from lanes in the founder's proportions** (Studio → Switches → Discover feed balance): interests (follows and chosen interests), adjacent (aesthetics sharing Aesthetics Wiki categories with what you follow or love), new, editorial, unexpected. A lane with nothing real in it (editorial, for now) gives its share to the others; nothing is padded. Every card says why it's there.
- 2026-12-11: **Interests come from the Aesthetics Wiki's own categories** (e.g. Fashion, Architectural Styles, Music Genres). The wiki has no photography category, so "Photography" from the spec isn't offered yet, rather than offering a choice that does nothing. Subcultures and Nature were added because the wiki has them.
- 2026-12-11: **Follows, "not for me" marks and interests are private.** Personalization can be switched off and reset (reset keeps follows, which you chose on purpose). The welcome step is optional and only suggested, never forced. Visitors get Discover without signing in.
- 2026-12-11: **Following members** (not just aesthetics) waits for Phase 5, when members contribute things worth following. No follower counts anywhere, as the spec asks.

- 2026-12-11: **Sealed saving.** Feed cards are signed by the server (`api/_capture.js`, a key derived from the secret key). A save sends the card back; the server checks the seal before storing it, so nobody can save made-up pictures, links or license claims. Each discovery is stored once (by fingerprint) and linked to the aesthetic it was found in.
- 2026-12-11: **Saving is private.** Saves are visible only to their owner, and discovery pages don't name who saved something ("Found by Rabbit Hole"). Naming creators and finders comes with contributions (Phase 5).
- 2026-12-11: **Rights are recorded honestly.** Aesthetics Wiki pictures are saved as "rights unclear" (they can be saved and collected, shown with their source, but not used as profile pictures). Museum pictures are public domain, Commons/Openverse openly licensed, songs and videos "plays from the original service".
- 2026-12-11: **Profile pictures and covers come from your saved, openly licensed pictures** (enforced by the database) instead of uploads, until uploads get moderation in Phase 5.
- 2026-12-11: **Collections are private by default.** Limits per account (200 collections, 1,000 items each, 5,000 saves) keep the free database safe.
- 2026-12-11: **Takedowns hide, never delete.** Studio's Discoveries tab can hold or take down a discovery; it disappears from every Library, collection and profile at once and can be restored. Every change is in the activity log.

- 2026-12-11: **Migration 0002 (explicit grants).** The real project is "secure by default": new tables and functions aren't automatically usable by `anon` or `authenticated`. Migration 0001 relied on automatic grants, so saving a profile failed with "permission denied for table profiles". From now on, **every migration grants its own permissions explicitly**, and local tests run with automatic grants switched off, as in production.

- 2026-12-11: **Email:** Brevo's free SMTP (300 emails a day) instead of Resend, because Resend needs a paid domain to email anyone but the owner.
- 2026-12-11: **Login flow:** accounts use Supabase's PKCE flow, so email links come back as `/?code=…`, which doesn't clash with the `#` routes. A reset link must be opened in the same browser it was requested from; a confirmation link works anywhere, but signs you in only in the same browser.
- 2026-12-11: **The Supabase library** is vendored in `vendor/` and only downloaded when someone opens an account page or already has a saved sign-in. Plain visitors don't pay for it.
- 2026-12-11: **The sign-up 18+ checkbox is on**, following the spec's adult beta. The founder can still change this (open question 8).
- 2026-12-11: **Member restrict/suspend controls stay hidden in Studio until Phase 5.** The database has the columns, but there's nothing to restrict yet, and a switch that does nothing would be a fake feature.

- 2026-12-11: Keep the no-build plain JavaScript front end and add files instead of moving to a framework. Ordinary reads go browser → Supabase under RLS. Server-only actions go through **one** new router function (`/api/rh`), because of Vercel Hobby's function limit.
- 2026-12-11: The founder becomes admin only by running SQL in the Supabase SQL editor. No website path can grant admin. Admin rights also require two-factor sign-in (the `admin_requires_mfa` switch, on by default).
- 2026-12-11: The beta starts invite-only, enforced in the database. Uploads, submissions and auto-publishing start switched off.
- Earlier (pull requests #1–#3): feeds are built from each aesthetic's Aesthetics Wiki page. Wiki pictures are shown for the personal test, with a `WIKI_IMAGES=off` switch. No Pinterest, Instagram or TikTok scraping.

## Verified

- 2026-12-15, For You learning and the picture welcome (local copy; live feed data for For You; pictures replaced by stand-ins where the sandbox couldn't load them): lingering counts; More like this on Heian Japan is remembered, and 23 of the next 99 cards came from it and its neighbours (Byzantine, Imperial Romanov, Biedermeier…), each saying why, the first after about 18 s of scrolling (their pages were built fresh); still remembered after reloading; Less like this goes below zero; Forget clears it; no page errors (learning 8/8). Welcome, computer and phone: 6 pictures, names hidden until tapped, a tap marks it, shows the name, chooses topics and teaches For You, tapping again takes it back, Done saves exactly the chosen topics, topic words folded away until he has some, no sideways scroll on a phone, accessibility scan clean, and with Personalize off nothing is learned (welcome 20/20). UI 34/34. **Not tested:** on the live site; how quickly it reacts there depends on how many neighbouring pages are already in the CDN.

- 2026-12-15, For You speed (local copy of the site, live feed data through the live CDN, phone size): before, on the live site, the first picture appeared after 26 s and 14 s (two visits). With the starter set: 0.9 s on three visits in a row, 10 to 12 cards within 5 s. Building the starter set takes about 7 s the first time in an hour and 0.5 s once the aesthetics are in the CDN (9 aesthetics). With the starter set broken on purpose, cards still appear the old way (25 s). Aesthetics opened before are chosen first (all 6 picked were in `ai_pictures`). Songs 22/22, vision 30/30, vision UI 12/12, UI 34/34. Two old tests were fixed, not the site: the UI test now waits for a post with a vote button (it had picked up the member's own post, which shows a count), and the vision test turns on its "retired model" stand-in only after its first feed request. **Not tested:** the live CDN's handling of the new address (it should behave like every other feed address), and timings on a real phone on mobile data.

- 2026-12-15, Sign out (local stand-ins, computer and phone sizes): 7 checks. Her own profile has the button; pressing it signs her out (the saved sign-in is gone), goes to the home page and the menu says Sign in; someone else's profile has no Sign out; no page errors.

- 2026-12-14, picture ideas (local, Gemini stand-in, real Wikipedia/Commons/Openverse): 0026 applies, undoes and re-applies. Protein Packaging: no Wikipedia article, no molecules; the wiki's own pictures plus Openverse photos of protein bars (Clif Bar wrapper, RXBAR); the answer saved, markup dropped. With the AI off, Protein Packaging also gets no article while City Pop and Vaporwave keep theirs. Gemini's article choice: a real one is used, "none" gives none, a made-up title gives none. Songs 22/22, vision 30/30, vision UI 12/12, vision Studio 4/4, For You 40/40. **Not tested:** real Gemini's searches (only the stand-in's), so how good they are shows only on the live site.

- 2026-12-14, style buttons, Discover order, Wikipedia match: 11 checks for the buttons (each style, chosen words or none, a quote mid-text gets its own paragraph, heading not doubled, and the saved post shows bold, italic, heading, quote and link); uploads in Edits 7/7 and UI 34/34 still pass. The name match was checked on 10 pairs (Protein Packaging → Protein design rejected; City Pop, Y2K, Rococo, Dark Academia, Art Deco and others kept). **Not tested:** the live Protein Packaging page itself (Wikipedia was refusing this machine's requests for a while), and the home page picks only by reading the code.

- 2026-12-14, uploads in Edits (local stand-ins): 7 checks. Uploads closed: the Edit keeps its search and says uploads open soon. Uploads open: search and upload side by side; the promise reads "I took this picture myself"; it asks for the tick; a searched picture and her own end up in one Edit, saved for review with hers private and the found one public; no page errors. UI 34/34 and hub 21/21 still pass. The back-button reload: unchanged site keeps the page, an updated site reloads it at the same address, a normal load never reloads. **Not tested:** the browser's own memory of pages (the test browser won't keep them), so the reload was tested by sending the page the same signal.

- 2026-12-14, picture fix + song ideas (local database with production's strict grants, stand-in for Gemini, the real Apple Music search):
  - without 0025 the live error is reproduced and `see` now answers calmly ("database" problem, nothing paid); with it, pictures work. 0025 applies, undoes and re-applies.
  - 22 song checks: the 16-bit and Vaporwave feeds play suggested songs that exist (Anamanaguchi, Chipzel, alongside the wiki's own songs); a made-up song isn't shown; entries with markup are dropped; one call per topic, recorded with its cost; a second server instance reuses the saved list; two visits at once ask once; a Gemini error, the switch off, no key and the cap each send nothing more and the feed still works; a failed topic is retried after a day, a stuck one after 10 minutes; the name search no longer plays songs merely titled "16 Bit".
  - Earlier sets still pass: vision 30/30, vision UI 12/12, vision Studio 4/4, alerts 12/12, server 39/39 (its "a member is notified" check failed without 0025, confirming the notification bug), UI 34/34, hub 21/21, Studio 6/6, bell, For You 40/40.
  - **Not tested:** the real Gemini answering a song question (only the stand-in). How good the real suggestions are can only be seen live.

- 2026-12-14, recognition alerts (same local stand-ins, plus a stand-in for Brevo): 0024 applies, undoes and re-applies. 12 server checks:
  - below 80% no alert;
  - at 80% the admin is told once and it carries on;
  - at the cap nothing more is sent, and the admin is told once what happens now and how to restart;
  - members get nothing;
  - both alerts are emailed through Brevo with a Studio link;
  - saved answers are still used;
  - next month it starts again.

  The bell page shows both alerts. The earlier recognition checks still pass (30 server, 12 browser). **Not tested:** real Brevo or Gemini.

- 2026-12-14, picture recognition (local copy with a stand-in for Supabase and a stand-in for Gemini; no real Gemini key was used):
  - Database: 0023 applies, undoes and re-applies.
  - Server: 30 checks. Nothing is sent while it's off. A visitor's request gets an answer, and the picture itself goes with the key in a header. A retired model is skipped for the next. Cost is worked from token counts. A saved answer is reused, with nothing paid twice. At most 3 new pictures go per request. Tampered and unsealed pictures are refused. Unsafe pictures get no links. People aren't named from faces, and markup is dropped. It stops at the monthly cap and at the daily tenth, and carries on the next day. Only admins see spending, never the key. Visitors can't read spending or ask for totals; members get nothing. Nobody but the server writes answers, and members can't change the cap.
  - Browser: 12 checks plus 4 in Studio. The 16-bit page's Sonic title screen offers "Sonic the Hedgehog", and pressing it falls into Sonic with the path 16-bit › Sonic. It works on phone with no sideways scroll, and the accessibility scan passes. Nothing shows while it's switched off. For You asks in the background and never showed a picture marked off-topic. Overview shows spending against $15 and $1.50, and Switches has both settings. **Note:** the "falls into Sonic" step passed, then failed on a later run because Wikipedia temporarily refused the test machine (too many requests); not a code problem.
  - **Not tested:** real Gemini (no key here; the request format follows Google's documented `generateContent` API but hasn't been sent to Google), real Supabase and Vercel, real phones.

- 2026-12-14, + Create (same local stand-in): 21 Create-page checks (+ Create in the top menu and on screen on desktop and phone, custard, opens the Create page; no Share something or All posts left on For You or Posts; accessibility scan clean), posts in the browser 34, server 39, Studio 6, post pages 20, For You 40. **Not tested:** the real Supabase and Vercel; real phones.

- 2026-12-14, Contribute hub and everything live (same local stand-in as below): 15 browser checks: a new visitor gets the new For You; Posts in the menu; the hub's three sections and sign-in notice; `?foryou=old` still works; post and page-contribution links; the four tabs; `#contribute/add/link` preselects Link; `#share` opens the hub; no sideways scroll on a phone; no page errors; accessibility scan (axe) clean. The earlier For You, post, server and browser checks were re-run (results in the pull request). **Not tested:** the real Supabase and Vercel; real phones.

- 2026-12-13, members' posts (local copy, with a stand-in for Supabase: the real migrations and database rules on a local Postgres through PostgREST, plus a fake sign-in and storage service):
  - Database: 0022 applies, undoes and re-applies; 17 permission checks (upvotes only on others' published posts, once each, not when restricted; voters private, counts public; members can't write picture rows; bad storage paths refused; reports on posts; taken-down posts locked).
  - Server: 39 checks, including picture licences that were changed in the browser refused, unclear licences and unknown sites refused, other members locked out, uploads only with "I made this" and when uploads are on, private previews only for the author, publishing moving the picture to public storage and deleting the private copy, notifications, reports, deleting. **One real bug found and fixed:** saving a mix of kept and new pictures failed.
  - Browser: 33 checks as two members and a visitor: sharing an Edit with searched pictures (reorder, describe, aesthetics), a Take (draft, then review), an Original with an uploaded picture and its private preview; Your posts; Posts page (Popular, New); upvoting, remembering, taking back; Report button; profile posts; For You cards with upvotes; visitors sent to sign in; accessibility scans (axe) on four pages. **One real bug found and fixed:** the post page couldn't preview a picture waiting for review.
  - Studio: 6 checks (waiting posts listed, asking for changes needs a note, the launch switch saves). Launch switch: visitors get the new For You only when it's on, and `?foryou=old` still works.
  - **Not tested:** the real Supabase (sign-in, storage) and Vercel; real phones; the picture search against live sources inside the composer (it uses the same feed as For You).

- 2026-12-13, post pages (local copy, mocked database answers because this sandbox can't reach Supabase): 18 checks passed on desktop (1440 wide) and iPhone 13, plus an automatic accessibility scan (axe) of two post pages with no problems: publication cards appear in For You and link to their pages; a demo is hidden from a visitor and its page says Not found; member byline links to the profile; Reads and Collections filters appear; the Edit page shows its four pictures with credits and licences; the Manifesto's subheadings render; the outside-recommendation box credits the original; a missing post says Not found; no page errors. The existing 40 For You checks still all pass. The demo seed was run twice on a local copy of the database (second run adds nothing): seven posts published, all admin-only. **Not tested:** Studio → Publications in a browser (it needs a signed-in admin with two-factor), and the demos as an admin on the real site.

- **2026-12-13, publications (0021):** local Postgres 16 with the Supabase stand-in: migrations 0001–0021 apply in order (0020 isn't in the folder); the undo removes everything and 0021 re-applies. 23 permission checks: members' drafts are forced to origin "member", not seed, not published; members can't publish (clear message) but can send for review; pending posts are invisible to visitors and other members; admins publish (date and reviewer recorded); visitors then see it; editing a published post sends it back to review; other members can't edit it; empty Takes and Edits without two pictures can't be sent for review; members can't add pictures; demos are forced admin-only and visitors and members can't see them; an outside recommendation without the original's address is refused; Edit pictures are visible once published; retiring seed content keeps its page; restricted members can't write; members can delete their own; every status change is logged. Security audit: nothing risky for the new tables. **Not tested:** the live database (the sandbox can't reach it).
- **2026-12-13, For You creative revision stage 1:** checked locally with the working copy's feed (to test the `pick` labels), desktop 1440px and iPhone 13: **40/40 checks passed in two runs in a row** after fixing two bugs found on the way (a picture-less invitation card crashed when its picture failed; a late feed answer could add a card twice). Checked: no mini discoveries, connection cards, decade labels or definitions; one visible "For you"; no repeated All rabbit holes link; Visuals filter; no aesthetic twice in a row; at most 2 per aesthetic in any 10; no repeats; focus order; no overlaps; back button; Hide; accessibility (axe) clean; no script errors; with the switch off, home and Discover are unchanged. At 320px the page is no wider than the screen. **Speed:** the first card took about 19 seconds in the sandbox, which has no cache (the live site caches feed answers, so it should be quicker there; not measured until merged). The reviewed picture pool (stage 3) is the real fix. Not checked on the live site.
- **2026-12-13, For You v2 quicker start:** the founder opened the live site and saw no change. Two causes: the switch was ignored when typed after `#`, and the first cards took over 25 seconds because the page waited for 20 finished cards. Now: the switch is read from either part of the address; cards appear in small groups (8) as soon as the first few aesthetics arrive, and the page keeps filling while you scroll. Checked locally with live feed data: first card after about 10 seconds (the feed itself is slow to answer), 36/36 checks passed on desktop and iPhone 13. Not checked on the live site until merged.
- **2026-12-13, For You v2 (A1):** checked with real feed data from the live site, on desktop (1440px) and iPhone 13, three full runs in a row, 36/36 checks each:
  - no aesthetic twice in a row, and at most 2 per aesthetic in any 10;
  - at most one text card in the first four;
  - no standalone dates or paragraphs, and no Aesthetics Wiki uploads;
  - every card links somewhere, no item repeats, and no cards overlap;
  - keyboard focus follows the page top to bottom;
  - axe finds no problems, including with a card menu open;
  - the Pictures filter works, and Hide removes that aesthetic at once;
  - the back button returns the same cards with the same card in the same spot;
  - no script errors;
  - with the switch off, the home page and Discover are unchanged.

  At 320px wide nothing sticks out sideways (one column).

  **Not tested:** signed-in use (the local database was down), screen readers by hand, and pictures from Flickr and two museums, which the test machine can't reach (on the live site they load). **Known limit:** if a picture fails to load, its card drops out, which can put two cards from the same aesthetic next to each other.
- **2026-12-13, deeper rabbit holes and picture sizes:** checked the feed server directly. Siouxsie Sioux now leads to her band, The Creatures, albums and songs (before: only to herself). Rock Lobster plays the song and leads to The B-52's, Athens (Georgia), the label and band members (before: "Guitar", "Riff"). The B-52's page leads to its songs and members. New wave leads to post-punk and bands. In the browser, song titles on Goth are links, and long titles stay inside their cards. Cards don't overlap with the new sizes at 1440px or 390px (Kawaii). axe: Goth and Cottagecore have no problems, after making the "Interpretation" label readable. **Not fully tested:** a click-by-click browser run through several holes, because Wikipedia rate-limited the test machine. Each step was checked through the server instead.
- **2026-12-13, username fix:** reproduced the founder's report locally. Without migration 0019 on the database, a new username saved but the site couldn't read it back, so Settings and Contribute kept asking for one (and uploads stayed locked). With the fix, a new member's username saves and is remembered after a reload, with and without 0019 (`e2e-username.js`, 5/5 checks each way). Saving now also refuses to say "Saved." if no profile record was changed.
- **2026-12-13, modern look for every aesthetic:** axe found no problems on 48 pages in the new default view: 40 from the usual sweep plus Goth, Film Noir, Vampire, Cyberpunk, Rococo, Barbiecore, Old Money, Gothic Lolita and the home page. Cards don't overlap, and title, filters and feed line up, at 1440px and 390px on Goth, Rococo, Kawaii and Cyberpunk. Contact sheets of 27 aesthetics were checked by eye. **Not tested:** the automated test suites (the local database was down after a machine restart; this change is styles and theme data only), and most of the 1,161 aesthetics, which were only sorted by script, not looked at one by one.
- **2026-12-13, City Pop option A:** axe found no problems on City Pop, 90s Butter Mom and Rococo (preview). No overlapping cards at 1440px or 390px. Desktop and phone screenshots taken. Also fixed: a description under the title no longer lets Follow sit beside it.
- **2026-12-13, City Pop pilot:** desktop and iPhone 13 screenshots before and after. axe found no problems on City Pop, 90s Butter Mom and 16 aesthetics previewed with `?look=modern`. No cards overlap at 1440px or 390px. The automated test suites were not rerun: the local database was down after a machine restart, and this change is theme data and styles only.
- **2026-12-12, Phase 1 pilot:** desktop (1440px) and iPhone 13 screenshots of 90s Butter Mom, plus Rococo, Dark Academia, Cottagecore and Y2K previewed with `?look=modern`. axe: 0 problems on 90s Butter Mom and on 40 aesthetics previewed in the new look (one contrast problem found and fixed by darkening muted text). Phone check: no card button covers text. No cards overlap in the grid at 1440px or 390px. Tests: pages 32/32, library 59/59, reactions 22/22, reports 41/41, discover 39/39, trails 29/29. Not rerun: connections and editorial (the test machine restarted mid-run).
- **2026-12-12, phone card buttons:** an iPhone 13 check signed in as a member found 145 places on 4 pages where a card button covered text, a label or another button; after the fix, 0 on Cottagecore, 90s Butter Mom, Discover, Dark Academia, Rococo and Y2K. axe found no problems on those 6 pages on the phone. Tests: pages 32/32, library 59/59, reactions 22/22, reports 41/41. Not checked: real phones, and pictures from hosts this machine can't reach.
- **2026-12-11, Phase 8 passes and migration 0019 (private settings):** 0019 applied, undone and reapplied locally.
  - **Security:**
    - `supabase/tests/security-audit.sql` shows every table with row rules and no table visitors can write to.
    - Every function with extra rights has a fixed search path. The admin ones (`admin_stats`, `admin_users`, `set_user_role`) answer visitors with "Not allowed".
    - Visitors can read only the 12 public profile columns, and no one can change roles directly.
    - The live site sends HSTS, CSP, nosniff, frame-denial, referrer and permissions headers.
    - The full test run then caught that the trail-history rules read a now-private setting; they now ask through `records_trails()`.
  - **Every suite passes:** phase6 40, phase5 43, contribute 59, pages 32, discover 39, reactions 22, reports 41, safety 31, library 59, archives 39, trails 29, connections 31, editorial 23, member-reports 41, beta 30 and accounts 69.
    - Two checks were changed, not the site: the archives "gaps" check now compares with the real follower count. Two profile-editing checks now accept the database's new, stricter refusal.
  - **Accessibility (axe):** 0 problems on 36 pages:
    - **as a visitor:** home, all rabbit holes, Discover, sign-in, join, password reset, copyright notice, Open Archives, editorial, map, a profile;
    - **as a member:** library, settings, trails, contribute, your contributions, notifications, welcome, feedback, people;
    - **in Studio:** every tab.

    That's after one fix: Studio's sideways-scrolling tables can now be reached with the keyboard.
  - **Speed:**
    - **Live site, first visit:**
      - home page: content in about 1 second, 1.15 MB, 46 requests, 95 KB of the site's own scripts (compressed);
      - an aesthetic page: about 3 seconds to the first cards, 1.2 MB. Every single request finished within 0.4 seconds; the rest was a cold start and the test machine being unable to reach the database.
    - **On the local copy:** Discover shows content in under a second.
    - **Pictures** load lazily, apart from the full-size viewer, which should load at once.
    - **No speed changes were needed.**
  - **Phones:** a quick check on a phone-sized screen (iPhone 13) made the Feedback button smaller there. It also found two older layout problems, not fixed yet:
    - the Save and Details buttons cover the label at the top of some cards;
    - on song cards, Save overlaps the play button.
  - **Not tested:** the live site with a real signed-in account, and a full phone pass.
- **2026-12-11, migration 0018 (feedback and Studio → Beta):** applied, undone and reapplied locally.
  - **New `beta.test.js`:** 30/30. It covers:
    - who sees the tab, and that visitors can't send feedback;
    - the optional page address;
    - privacy between members, and that members can't mark or answer their own feedback or send it in someone else's name;
    - the daily limit and suspended members;
    - real counts in Studio, replying with a notification, marking, deleting and the activity log.
  - **Accessibility (axe):** 0 problems on the feedback page, Studio → Beta, and an aesthetic page with the Feedback button showing.
- **2026-12-11, migration 0017 and theme colours (fixes before the beta):** applied, undone and reapplied locally.
  - **Reporting test:** new `member-reports.test.js`, 41/41. It covers:
    - who sees the button, and that visitors must sign in;
    - no reporting your own things or private things, and no duplicates;
    - the three-report hide, and the owner's notification;
    - the lock: the owner can't re-share or clear it, but can still edit;
    - Studio's Keep, Take down and Put back for a trail, a collection and a profile;
    - members can't decide reports.
  - **Regression suites:** reports 41, trails 29, library 59, phase6 40, pages 32, editorial 23 and accounts 69. All pass.
  - **Accessibility (axe):** before the fix, Cottagecore had 10 contrast problems and many other themes had a few. Afterwards, two random sweeps of 40 aesthetic pages each, plus about 20 named ones (Rococo, Dark Academia, Vaporwave, Y2K, Barbiecore, Witchcore, Halloween and others), show 0 problems.
  - **Not tested:** the live site. Themes saved by the art director that weren't sampled could still have a weak spot; the same automatic fix applies to them.
- **2026-12-11, migration 0016 (editorial sections):** applied, undone and reapplied locally. New `editorial.test.js`: 23/23 pass.
  - **Bug found and fixed after merging:** the home page's "From the editors" block loaded the sign-in library for every visitor, and the accounts suite caught it. Picks are public, so they're now read with a plain request.
  - **Whole regression run:** phase6 40, phase5 43, contribute 59, pages 32, discover 39, reactions 22, reports 41, safety 31, library 59, archives 39, trails 29, connections 31, editorial 23 and accounts 69. All pass.
    - Discover and archives each failed once in the full run, because of leftover test data and slow outside images. Both pass when run on their own.
  - **Accessibility (axe):** 0 problems on the editorial page (visitor and admin), the home page with picks, Discover and Studio → Editorial.
  - **Not tested:** the live site, and how the picks look with live data.
- **2026-12-11, migration 0015 (Aesthetic DNA, connections, map):** applied, undone and reapplied locally. New `connections.test.js`: 31/31 pass. It covers:
  - **DNA:** editing, the source rule, page history, and that members can't edit it.
  - **Connections:** adding, no duplicates either way round, suggesting (direction, source rule, no self-publishing or self-approval, restricted members and visitors refused), accepting and declining with notifications, "Your contributions", both pages, the map and its list, private profiles not credited, removing, and the overview.
  - **Bug fixed during testing:** saving a page with DNA confused DNA rows with fact rows.
  - **Every other suite passes:** phase6, phase5, contribute, pages, Discover, reactions, reports, safety, Library, archives, trails and accounts.
  - **Accessibility:** axe finds no problems on the map, the suggestion form or Studio → Connections. In Studio → Pages, the introduction box had no label (an older problem); it's fixed.
  - **Known issue:** the Connections card on a themed page uses the same tile style as "Related aesthetics", so in low-contrast themes such as Cottagecore it has the same contrast problem noted for Phase 6.
  - **Not tested:** the live site.

- **2026-12-11, migration 0014 (Rabbit Trails):** applied, undone and reapplied locally. New `trails.test.js`: 29/29 pass. It covers:
  - **History:** paths build as you follow links. History stays private, can be switched off (the database refuses new paths while it's off) and cleared.
  - **Trails:** saving with a suggested name, renaming, sharing, walking (later steps keep the path before them), deleting, the profile listing, private profiles not named, and the data export.
  - **Bug fixed during testing:** opening a later step of a trail lost the earlier steps and showed an error.
  - **Other suites still pass:** pages 32/32, Discover 39/39, Library 59/59, reactions 22/22, phase6 40/40, accounts 69/69.
  - **Accessibility:** axe finds no problems on Your trails, a shared trail, the save dialog or a profile with trails.
  - **Not tested:** the live site.

- **2026-12-11, migration 0013 (Open Archives):** applied, undone and reapplied locally. New `archives.test.js`: 39/39 pass. It covers:
  - **Studio:** suggesting gaps, posting, priorities, closing, reopening and deleting requests, and the overview counts.
  - **Who can do what:** only admins manage requests, see the gap figures and mark requests filled. Filling needs a published answer.
  - **Showing requests:** visitors see the requests. Members see their matches first, with the reason. Discover shows matches, but not when personalising is off. The aesthetic page shows its open requests.
  - **Answering:** the form is pre-filled. The server checks the request and its aesthetic, and a filled request takes no more answers. Review shows the link.
  - **Filling:** recognition, a notification, the profile badge and the public "Filled by". A private profile isn't named.
  - **Other suites still pass:** phase6 40/40, phase5 43/43, contribute 59/59, pages 32/32, Discover 39/39, reactions 22/22, reports 41/41, safety 31/31, Library 59/59, accounts 69/69.
  - **Accessibility:** axe finds no problems on the Open Archives page (visitor and member), the answer form, Discover and Studio → Open Archives.
  - **Not tested:** the live site.

- **2026-12-11, migration 0012 (follow people, recognition, notifications):** applied, undone and reapplied locally. New `phase6.test.js`: 40/40 pass. It covers:
  - **Notifications:** going live, change requests and not publishing (with the founder's message); accepted edits; recognition; daily impact notes that count different people, name nobody and don't inflate; the bell's count and clearing it; turning a kind off; privacy (others can't read them, nobody can write or rewrite them).
  - **Following people:** Follow and unfollow from a profile and Settings; no following yourself or private profiles; nobody can see who follows them; Discover → Following shows their posts.
  - **Recognition:** given and removed in Studio; founding only once; members can't give it; shown on profiles and aesthetic pages; hidden when a profile is private.
  - **Other:** the data export includes the new data; a visitor's Save and reaction buttons start switched off (bug fix).
  - **Other suites still pass:** phase5 43/43, reactions 22/22, reports 41/41, contribute 59/59, pages 32/32, Discover 39/39, safety 31/31, Library 59/59, accounts 69/69.
  - **Accessibility:** axe finds no problems on Notifications, Settings, profiles, Discover → Following or Studio → Recognition.
  - **Known issue (not from this change):** some aesthetic themes have low-contrast buttons, for example Cottagecore's white text on teal. The brand guide asks for a safe fallback when a theme fails contrast, which is still to do.
  - **Not tested:** the live site.

- **2026-12-11, brand refresh:** checked on a local copy.
  - **Tests:** all suites still pass (phase5 43/43, reactions 22/22, reports 41/41, contribute 59/59, pages 32/32, Discover 39/39, safety 31/31, Library 59/59, accounts 69/69).
  - **Automated accessibility (axe-core):** no violations on the home page, All rabbit holes, Sign in, Join, Discover, Library, Contribute, Settings, Suggest an edit, and Studio's Overview, Members and Switches.
  - **By eye:** keyboard focus; a 320px phone and 200% text (no sideways scrolling); light, dark and Rococo aesthetic pages; the save and report boxes.
  - **Not tested:** the live site, real phones and screen readers. Automated checks alone don't prove WCAG compliance.
  - **Left as it was:** `preview.html` (the offline sample page) still uses the old colours.

- **2026-12-11, migration 0011 (trust and suggested edits):** applied, undone and reapplied locally. New `phase5.test.js`: 43/43 pass. It covers:
  - **Trust:** levels rise after enough published posts and drop after a takedown; a hand-set level stays put until "Back to automatic"; the daily limit shown matches the level.
  - **Suggested edits:** every kind can be sent; a documented fact needs a source; too-short introductions and unknown related aesthetics are refused; members can withdraw; others can't read them; only admins can accept or decline; declining needs a message; accepted edits change the page and credit the member; closed contributions stop members but not the founder.
  - **Built but not covered by the test:** refusing duplicate suggestions, refusing blocked aesthetics, and warning when a fact changed after it was suggested.
  - **Earlier versions:** saved on every page change and restorable from Studio.
  - **Collections:** a post sent with a collection lands in it once published; someone else's collection is refused.

  All other suites still pass: reactions 22/22, reports 41/41, contribute 59/59, pages 32/32, Discover 39/39, Library 59/59, safety 31/31, accounts 69/69. **Not tested:** the live site.

- **2026-12-11, migration 0010 (reactions and notes):** applied, undone and reapplied locally. New `reactions.test.js`: 22/22 pass. It covers:
  - **Reacting:** appreciate a live card (it's stored, and still marked after a reload); New to me and Appreciate on an item page; pressing again undoes; visitors are sent to sign in.
  - **Privacy:** others and visitors can't see your reactions; nobody can react in someone else's name or to something taken down.
  - **Impact:** the poster sees private totals that leave out their own reaction; nobody else can get those totals.
  - **Notes:** a private note is saved from the save box; others can't read or change it; only the note column can be changed.
  - **Library:** search finds your notes; the Appreciated and New to me filters work.
  
  All other suites still pass: reports 41/41, contribute 59/59, pages 32/32, Discover 39/39, Library 59/59, safety 31/31, accounts 69/69. **Not tested:** the live site.

- **2026-12-11, migration 0009 (reports):** applied, undone and reapplied locally. New `reports.test.js`: 41/41 pass. It covers:
  - **Reporting:** from an item's page and from a live card on an aesthetic page; reasons required; duplicate reports refused; visitors asked to sign in.
  - **Hiding and privacy:** three reports hide the item; members and visitors can't read or decide reports.
  - **Copyright notices:** a notice from a visitor needs the statements; a bad email is refused; the email isn't in the log; notices are limited per day.
  - **Studio decisions:** take down (the picture leaves the public bucket); the poster sees the reason and disputes once; put back (the picture is public again); keep (closes all reports and shows the item again).
  - **Strikes:** the member is restricted at the limit, can no longer contribute, and it's logged.
  - **Records:** the activity log and the overview count.
  
  All other suites still pass: contribute 59/59, pages 32/32, Discover 39/39, Library 59/59, safety 31/31, accounts 69/69. **Not tested:** real Supabase Storage and the live site.

- **2026-12-11, migration 0007 (contribute):** applied, undone and reapplied locally. New `contribute.test.js`: 57/57 pass. It runs against a stand-in for Supabase Storage (in the test server), which is the main thing not tested for real. It covers:
  - **Closed and open:** closed to members but open to the admin; daily limits; uploads closed separately.
  - **Form:** an upload through the form; problems listed together.
  - **Privacy:** the pending picture is private (no public address, members' sign-ins refused, no viewing link for others).
  - **Screening:** location data removed; refused for a duplicate picture, a fake picture file, shortened links, private-machine links, knowledge without a source, hateful text (logged without the content) and blocked aesthetics.
  - **Link cards:** a YouTube link becomes a video card; a Spotify album plays in Spotify's player.
  - **The database:** members can't write, publish or read others' submissions or notes, and can't review.
  - **Review and the member's view:** the Studio queue with private picture links and check notes; publish (file moved to public, credited discovery with its license); ask for changes and don't accept (messages required and shown to the member); edit and resend; withdraw; take down.
  - **Credits and logs:** credits on the discovery page and profile, and the activity log.
  
  All other suites still pass: accounts 69/69 (its deletion-log check now counts only its own run), Discover 39/39, Library 59/59, safety 31/31, pages 32/32. **Not tested:** real Supabase Storage (bucket creation, uploads, signed links), the live project, and YouTube thumbnails (blocked from the test machine).

- **2026-12-11, migration 0006 (pages):** applied, undone and reapplied locally. New `pages.test.js`: 32/32 pass. It covers members refused (no buttons; server and database refuse feature, hide and page edits); the admin featuring and hiding on the page, stored and logged with who did it; Studio intro, decade, facts (a documented fact without a source refused), related; what visitors see (intro and labels, notes card, related row, featured near the top, hidden picture gone, filters); Discover showing the featured find "featured by Rabbit Hole"; and undo from Studio (show again, unfeature, reset). Discover 39/39, Library 59/59 and safety 31/31 still pass. Found and fixed while testing: featuring a card that was already a saved find made it vanish. **Not tested:** the live Supabase project.

- **2026-12-11, safety filter and migration 0005:** applied, undone and reapplied locally. New `safety.test.js`: 31/31 pass. It covers blocked feeds refused, blocked and sensitive aesthetics left out of the A–Z list, welcome lists and today's picks; the "Not available" page; the content note shown once per visit; members unable to read or write the rules; Studio blocking Cottagecore and clearing Heroin Chic, logged, reaching the feed, directory and site; and saving refused for a now-blocked aesthetic. Discover 39/39 and Library 59/59 still pass. Accounts 68/69: the one failure expected exactly one "account deleted" log entry and found two, because an earlier interrupted test run had also deleted an account (log entries can't be removed). Checked by hand: the Afrofuturism feed's pictures are all on topic over three pages. **Not tested:** the live Supabase project; the Wikipedia article pictures and the Met (Wikipedia and Commons rate-limited the test machine, though the Wikipedia article lookup was confirmed for Afrofuturism and Cottagecore).

- **2026-12-11, migration 0004 (Discover):** applied, undone and reapplied locally. New `discover.test.js`: 39/39 pass, using live Aesthetics Wiki data. Library 59/59 and accounts 69/69 still pass (the accounts test now expects the welcome hint after the first profile save). Found and fixed while testing: interest buttons on the welcome page ignored clicks until the lists had loaded. **Not tested:** the live Supabase project, and pictures from Apple, museums and Spotify (unreachable from the test machine).

- **2026-12-11, migration 0003 (library):** applied, undone and reapplied locally with production-like permissions. New browser test `library.test.js`: 59/59 checks pass (saving from a live Cottagecore feed, tampered/forged saves refused, dedupe, Library search, collections, privacy between two members and a visitor, discovery pages, profile favorites/pictures, takedown and restore in Studio, export). The accounts test still passes 69/69. Found and fixed while testing: a bug in the limits check in 0003 (would have broken every save), and a timing issue that could hide the "email confirmed" message and break the two-step panel. **Not tested:** real museum, Apple and Spotify pictures (this test machine can't reach them), and the live Supabase project.

- **2026-12-11, migration 0002:** reproduced the founder's error by switching off automatic grants locally. After 0002 (run twice, to prove it's safe to repeat), all 69 browser checks pass again. The raw wiki imports are now refused outright with 403 instead of returning an empty list.
- **2026-12-11, accounts and Studio (69 browser checks, all passing).** Tested against a local copy of Supabase's real login server (GoTrue 2.177), its database interface (PostgREST 12.2) and Postgres 16, with migration 0001, the real `vercel.json` security rules and a mail catcher. Covered:
  - **Invites:** bad, missing and used-up invites; the 18+ checkbox; an invite link filling in the code; paused sign-ups.
  - **Sign-up and sign-in:** sign-up email and confirmation link; wrong password; sign-out; return to the page you were on; keyboard-only sign-in; heading focus.
  - **Profiles:** username rules (taken, reserved, normalised), profile save and the public profile page, private profiles.
  - **Passwords:** password reset by email.
  - **Getting around the interface:** a member trying to make themselves admin, read stats, member emails, the log or invites, edit someone else, flip switches or read wiki imports; a fake token trying to delete an account. All refused.
  - **Admin:** an admin without two-step sign-in is refused (in the database, not just on the page); setting up two-step sign-in with a real authenticator code, including a wrong code; Studio overview numbers matching the database; switches (including the weights must add to 100); creating and closing invites; changing a member's role; an admin unable to change their own role; activity log entries.
  - **Data:** data export; account deletion cascading from account to profile and role, logged without personal details.
  - **Accounts switched off:** hidden link, plain message, and aesthetic feeds still working.
  - **Overall:** no page errors and nothing blocked by the security rules. **Not yet tested against the real Supabase project or real Brevo email.**

- **2026-12-11, security headers:** the live site was loaded with the new rules switched on (home, All, Rococo, City Pop, Cottagecore, a song preview, a YouTube video). Nothing was blocked and there were no page errors. Also fixed an existing error when leaving a feed (`gap()` looked for a missing `#feed`).
- **2026-12-11, `/api/wiki` lock:** with a token set, requests without it or with the wrong one get 401, and the right one passes. Without a token set, it behaves as before. The import script still compiles.

- **2026-12-11, migration 0001:** tested on a local Postgres 16 with a stand-in for Supabase's auth schema and roles.
  - 34 permission checks passed: invite-only and paused sign-ups refused; members can't edit others' profiles, their own id, roles or switches; no self-made admins; private profiles hidden; visitors can't read raw wiki imports or write themes; the server key still reads and writes as before; admin needs two-factor; admin can't change their own role; the audit log can't be edited; deleting an account removes its profile and role.
  - The undo script restores the original tables with data intact, and the migration re-applies cleanly afterwards.
  - **Not yet tested on real Supabase.**

## Session notes for future work

- **Testing in the cloud sandbox:**
  - Node's `fetch` needs `NODE_USE_ENV_PROXY=1`.
  - Wikimedia and Openverse often answer 429 from the sandbox, and iTunes 403; test servers substitute stand-ins.
  - Playwright is pre-installed.
- **The repository is public**, so never commit keys or database dumps.
- **Local Postgres for migration tests:**
  - Run `initdb` and `pg_ctl` as the `postgres` user in `/var/lib/postgresql/rhtest`.
  - Use the Supabase stand-in (roles `anon`, `authenticated`, `service_role`; `auth.users`; `auth.uid()` and `auth.jwt()` read from `request.jwt.claims`).
