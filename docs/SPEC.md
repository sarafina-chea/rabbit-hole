# Rabbit Hole 2.0: product and development specification

This is the founder's master specification (received 2026-12-11), kept here so every
future session works from the same direction. It is written more compactly than the
original, but no requirement has been dropped. If something here conflicts with a newer
instruction from the founder, the newer instruction wins: record the change in
`docs/PROGRESS.md` under "Decisions".

> **Tagline:** Go deeper than inspiration.
>
> Pinterest helps people collect what they like. Wikipedia helps people share what they
> know. Rabbit Hole recognizes people for what they discover, understand, and connect.

Rabbit Hole is not simply a place to look at beautiful pictures. It is a place to discover
culture, understand aesthetics, express creative identity, preserve knowledge, and
introduce other people to things they might never have encountered.

Inspirations: Pinterest (effortless visual discovery), Cosmos (sophisticated presentation),
Are.na (interconnected curation), Wikipedia (collaborative knowledge), Substack (editorial
depth), Letterboxd (personal taste as identity). Do not clone any of them.

It should feel like an independent magazine, museum archive, creative scrapbook and
community of curious people. It should not feel like a generic social app or a static wiki.

---

## 1. Non-negotiables (§2)

- Preserve the existing branding, visual identity and the immersive, individually themed aesthetic pages.
- Preserve working functionality and data. Reuse Supabase, Vercel and existing infrastructure.
- **No paid APIs, subscriptions, hosting upgrades or charge-incurring services without explicit founder approval.**
- **No deleting database records or overwriting production data without approval.** Back up first, and make every migration reversible.
- Never expose API keys, service-role credentials or private environment variables.
- No placeholder features that look operational but aren't. Never invent users, contributions, stats or historical facts.
- No manual upkeep of thousands of pages: build reusable systems that work across the whole database.
- Work in phases, and test each one before moving on. Keep accessibility, responsiveness and performance throughout.
- The founder runs this alone, so every system must be operable by one person.

## 2. Information architecture (§4)

There are five primary destinations, with navigation adapted to desktop, tablet and mobile. Extend the existing navigation rather than replacing it.

- **Discover:** a personalized, continuously refreshed mixed-media feed.
- **Explore:** the searchable, browsable encyclopedia (categories, A–Z, periods, related movements, filters). It keeps the current catalog.
- **Contribute:** a global action available from anywhere.
- **Library:** saved discoveries, collections, highlights, notes, followed aesthetics and contributors, and saved Rabbit Trails.
- **Profile:** a public creative identity.

## 3. Accounts (§5)

- **Account features:** sign up, log in, log out, email verification, password recovery, secure sessions, unique usernames, profile creation and editing, settings, privacy settings, account deletion and data export.
- **What needs an account:** visitors can browse without one. Saving, following, contributing and making collections need an account. Don't interrupt first exploration with sign-up prompts.
- **Optional onboarding:** users pick interests (art history, fashion, architecture, music, graphic design, internet culture, photography, interior design, or specific aesthetics). It can be skipped and changed later, and it seeds recommendations.

## 4. Profiles as creative identity (§6)

- **What a profile shows:** username, display name, avatar, optional cover, bio, optional website, favorite aesthetics, public collections, selected discoveries, original work, research contributions, featured contributions, archives helped, founding-contributor recognition, and follow/followers.
- **Privacy:** users choose what's public, and collections are **private by default**. Users curate their own profile and featured items.
- **The goal:** profiles beautiful enough to link from a portfolio or Instagram bio.
- **What to avoid:** don't foreground follower counts, popularity metrics or leaderboards.

## 5. Discoveries: the unified content model (§7–§9)

One content model covers every type, and each type gets an appropriate card.

- **Types:** photograph, illustration, historical artwork, archival photograph, historical object, fashion reference, architecture, article, essay, book, film, music track, album, playlist, video, historical fact, design resource, font, pattern, material, original creative work, external website, curated collection.
- **Fields:** id, title, description/context note, type, original creator, source URL, contributor, creation/publication date, historical period, aesthetics, tags, relationship to each aesthetic, rights and licensing, attribution requirements, moderation status, publication status, timestamps, and usefulness signals.
- **Stored once:** a discovery is stored once and linked to many aesthetics, with no duplicated images or records.
- **Participation styles:** Creators, Collectors and Researchers are styles of taking part, not account types.
- **Attribution:** every discovery shows **Created by** (the original creator), **Discovered by** (the member who introduced it) and **Context added by** (members who added information). Never imply the discoverer is the creator.
- **Aesthetic classifications (several allowed):** historical artistic movement, architectural movement, design movement, fashion subculture, internet aesthetic, lifestyle aesthetic, music-related aesthetic, cultural movement, contemporary micro-aesthetic.
- **Relationship of a discovery to an aesthetic:** historical origin, cultural context, influence, modern interpretation, personal expression, adjacent reference. An 18th-century Rococo painting and a modern Rococo-inspired dress both belong to Rococo, but are never treated as historically equivalent.
- **Filters:** All, History, Art, Architecture, Fashion, Music, Literature, Film, Design, Modern interpretations, Personal expression. Show only the filters relevant to that aesthetic.
- **Claims:** historical claims must be distinguishable from interpretation and recommendation.

## 6. Feed composition (§10, §13)

- **Per-aesthetic priorities**, set by the admin without touching code:
  - Historical aesthetics favor authentic and museum references, period fashion and architecture, context and scholarship.
  - Lifestyle aesthetics favor personal photography, original work, contemporary fashion, music and design.
  - Internet aesthetics favor digital artifacts, archived sites, graphic design, technology, music and contemporary interpretation.
- **Starting example (Rococo):** 65% historical/archival, 25% context, 10% contemporary. These numbers are hypotheses. Never fabricate content to hit a quota, and degrade gracefully when content runs short.
- **Global feed defaults** (configurable): 45% established interests, 25% adjacent aesthetics, 15% new, 10% editorial, 5% unexpected. Encourage serendipity, not filter bubbles.
- **Contribution ranking defaults:** 30% relevance, 20% source quality/context, 15% novelty, 15% community usefulness, 10% underrepresented categories, 10% recency.
  - Normalize the signals, and never rank by follower count.
  - Give new contributors and niche aesthetics real exposure.
  - Check moderation and rights eligibility before ranking.
  - Prevent duplicates, fake engagement and gaming of archive gaps.
- **Recommendation inputs:** lightweight ranking on existing data, with no paid ML. Signals are interests, follows, saves, appreciations, related aesthetics, user preferences and "not relevant" marks. Users can modify, reset or disable personalization, and no sensitive data is collected.

## 7. Discovery experiences (§11–§12)

- **A. Global feed:** images, historical references, facts, articles, music, videos, collections, aesthetic introductions, editorial and community content. It has modes (For You, Following, New Discoveries, Hidden Gems, Editorial) and type filters. Varied masonry/editorial layout, not identical cards.
- **B. Aesthetic pages:** keep the immersive themes. Each has typography, colors and patterns, an editorial intro, history and context, visual references, music and media, related aesthetics, community contributions, contributor recognition, contextual invitations to contribute, and expanding content. Editorial and community content are distinguishable but coexist. Never a static article followed by a generic social feed.
- **C. Discovery pages:** shareable. They show the content, creator, source, contributor attribution, context, aesthetics, related discoveries, Save, Appreciate, Report, external links and public collections, and open further paths. Back navigation restores scroll position.
- **Scrolling requirements:**
  - Loading: cursor pagination, lazy loading, optimized responsive images and reserved dimensions (no layout shift).
  - Feed integrity: no duplicates across batches, stable order within a session, and scroll restoration.
  - States: meaningful loading, empty and end states.
  - Control: an accessible Load More alternative, keyboard navigation, reduced motion, mobile support, and caching with efficient queries.
  - **Never** fake infinite scroll by repeating content, and **never** autoplay audio or video.

## 8. Contributions (§14–§18)

- **Where from:** an aesthetic page, the global action, the profile, the library, an existing discovery, or an Open Archives invitation.
- **Methods:**
  - Original image upload, with a rights declaration.
  - Existing reference: a source URL or a licensed image.
  - Music, video or article: an official URL, with optional context.
  - Knowledge: history, corrections or context, with sources.
  - Resource: a font, book, website, film, etc.
- **Metadata:** auto-fill through permitted integrations. Simple recommendations stay short. Historical claims need sources. Uploads need rights and attribution.
- **Linking:** a submission can join several aesthetics and be saved to a collection at the same time.
- **Status:** users see their submission status, edit drafts and see the reasons for rejections or change requests.
- **Incentives:** identity, recognition of taste and expertise, personal usefulness, belonging, preservation, exposure for creators, and the joy of introducing people to things.
  - **Never** coins, XP, streaks, leaderboards, reward currencies, mandatory gamification or paid boosts.
  - **Discovery credit** links to the contributor's profile. **Context credit** recognizes meaningful improvements.
  - **Featured contributors** per aesthetic are chosen for quality, not volume. **Founding contributors** are awarded on meaningful criteria and admin review, never automatically for a first upload.
  - **Quality-based exposure** applies per contribution, not per popular user.
  - **Impact notifications** use real data only. Users control them and can opt into digests. No artificial urgency.
- **Interactions:** Save, Appreciate, **New to Me**, Add Context, Follow (aesthetics and contributors separately). Don't turn every interaction into a public metric.
- **Open Archives:** real, data-driven gaps (e.g. "Googie needs historical architecture references") recommended to people with matching interests. Admins create, prioritize and resolve requests, and meaningful fulfilment is recognized. No fake scarcity or activity.
- **Collaborative knowledge:** suggested edits need approval. These include identifying an artist, photographer, film or song; correcting dates, attribution, classification or facts; and adding sources, citations, context or related aesthetics. Revision history is kept, earlier attribution is preserved, and improvers are credited. No unrestricted public editing.

## 9. Library, collections and trails (§19–§20)

- **Collections:** collections mix any discovery type plus personal notes. Users can create, rename, describe, pick a cover, add, remove, reorder, search, make public or private, share and delete them. One discovery can be in many collections without being duplicated. Private highlights and notes are supported.
- **Rabbit Trails:** build these *after* the library is stable. A trail records a user's path (e.g. Balletcore → Romanticism → Pre-Raphaelites → Millais → Victorian fashion → Aestheticism). Users can view the current path, go back, save, rename, revisit and optionally share trails.
  - History is private by default, recording can be turned off, and history can be cleared. Private browsing is never exposed on profiles.

## 10. Knowledge network (§21–§23)

- **Aesthetic relationships:** typed relationships with explanations: influence, shared origins, visual similarity, fashion, artistic influences, music, architecture, typography, materials, palette, and adjacent internet subcultures.
  - Users can suggest relationships, which are moderated, and a visual map is planned for later.
  - Speculative or AI-generated relationships are never presented as fact.
- **Aesthetic DNA:** colors, typography, motifs, materials, textures, silhouettes, architecture, periods, artists, designers, influences, music and related aesthetics. It is admin-editable and separates documented features from modern interpretation and editorial suggestion.
- **Editorial features** (admin-managed first, signal-based nominations later, final say stays with the admin): Discovery of the Week, Through Their Eyes, Forgotten Worlds, Sounds from the Rabbit Hole, From the Archives, Hidden Gems. No fabricated editorial activity.

## 11. Copyright and sourcing (§24)

- **Attribution is not permission.** Content falls into four tiers:
  - Rabbit Hole editorial: original or properly licensed.
  - Open visual archive: public domain or licensed.
  - Community discoveries: rights declared and moderated.
  - External references: links and permitted official embeds only.
- **Verify per asset:** check rights asset by asset. Text and image licenses are separate, and wiki text being CC BY-SA does not cover its images. Follow CC BY-SA's actual attribution and share-alike terms. Open-search results are not automatically cleared.
- **Preferred sources:** Wikimedia Commons, Openverse (verified per asset), Met Open Access, Smithsonian Open Access, and other documented museum and archive collections.
- **Rights fields:** creator, source, license name and URL, attribution requirements, commercial use allowed, modification allowed, verification status, evidence, declaration, uploader, review date, takedown status.
- **Unknown rights:** unknown rights are not permission. Link out rather than rehost.
- **Platform rules:** no Pinterest scraping or bulk download (links and permitted integrations only). Music and video use official embeds and links only, with no downloading or rehosting. Check commercial-use terms before monetizing.
- **Migration:** audit existing content. Quarantine whatever can't be cleared without deleting it, and report problem sources with replacements. Never claim legal compliance because attribution or disclaimers exist.

## 12. Moderation and trust (§25–§28)

- **Launch posture:** verified accounts, an **invitation-only adult beta**, submission limits, restricted upload types, required source and rights info, automated screening where feasible, a human review queue, reporting everywhere, and emergency pause controls.
- **Not at launch:** DMs, open comments, anonymous uploads, live streaming, user-hosted video or music files, unrestricted wiki editing.
- **Statuses:** draft, submitted, screening, pending review, changes requested, approved, published, rejected, reported, quarantined, removed, appealed.
- **Checks:**
  - Account: eligibility and limits.
  - Submission: required fields, format, size, real file content, malware, unsafe URLs, spam, duplicates, explicit or harmful content, relevance, rights.
  - If screening fails or is unavailable, **stay unpublished**.
  - Pending uploads are stored privately. Metadata fetching is protected against SSRF.
  - No arbitrary user HTML or embed code; embeds come from an allowlist.
- **Admin actions:** approve, reject, request changes, reclassify, merge duplicates, quarantine, remove, restore, escalate, internal notes, and clear feedback to contributors.
- **Trust levels:** new member (e.g. 3 submissions/day, manual review), established, trusted (eligible low-risk items may auto-publish after screening), community curator (invited), administrator.
  - Trust is based on accuracy, source quality, behavior, reports, decisions and account history, not volume.
  - Trust never bypasses rights or safety checks, and calculations stay private.
- **Reports:** available on discoveries, collections, profiles, claims and submissions. Categories are copyright, attribution, inaccuracy, spam, harassment, explicit or harmful content, privacy, classification and duplicates.
- **Copyright workflow:** notices, claimant info, identification of the material, takedown records, notifications, counter-notices, repeat infringers, decision records, restoration and an audit trail.
  - It is built to *support* DMCA processes. Never claim safe-harbor eligibility.
  - Policies are drafts for legal review, and agent registration is a founder task.

## 13. Rabbit Hole Studio, the admin (§29)

- **Overview:** real numbers only. Users, active users, published items, pending items, reports, copyright requests, underdeveloped aesthetics, recent contributions, storage, and whatever usage metrics can actually be retrieved.
- **Content:** create, edit, publish, unpublish, quarantine, merge, edit attribution and licenses, link to aesthetics, bulk edit, and filter by source, license, contributor, status and type.
- **Aesthetics:** create and edit descriptions and history; edit themes, typography, colors, patterns and layouts; set classifications and content priorities; manage relationships; see gaps; create Open Archives requests; feature contributors; recognize founders. Keep the dynamic theme system.
- **Moderation:** pending, flagged, reported, copyright, corrections, relationship suggestions, duplicates, filters, priorities, safe bulk actions and history.
- **Users:** search, activity, trust, roles, restricting, suspending and banning, report and contribution history, inviting curators.
- **Editorial:** featured items, collections and contributors; homepage selections; the named editorial sections.
- **Infrastructure controls:** pause registrations, uploads or auto-publishing; invite-only mode; submission and upload limits; moderation settings; usage; recommendation weights. Never invent billing figures.
- **Security:** enforce everything on the server and in the database (RLS, storage policies, audit logs). Users can never grant themselves admin. Extra authentication for privileged accounts where supported.

## 14. Cold start, design, accessibility (§30–§32)

- **Content tiers (targets, not quotas):**
  - About 30 **flagship** aesthetics, fully developed.
  - About 170 **established** ones.
  - The rest are **emerging archives**, which should feel intentional, not broken.
  - Use only licensed, verified material. Founder editorial is labeled as such, and no community activity is faked.
- **Design:** the feel is editorial, immersive, sophisticated, curious, visually rich and personal.
  - Avoid SaaS looks, rounded dashboard cards on public pages, gamified styling, uniform templates, clutter, chrome, gradient overuse, repetitive cards and excess animation.
  - Global navigation stays coherent while each aesthetic page keeps its own character. Community features feel integrated. Studio may look conventional.
- **Accessibility:** WCAG 2.2 AA. Keyboard access, visible focus, semantic headings and landmarks, accessible dialogs, forms and errors, alt text, contrast, reduced motion, screen readers, media controls, responsive text, alternatives to infinite scroll, readable fallbacks for decorative fonts, and a meaningful order in masonry layouts.

## 15. Data, security, analytics, money (§33–§37)

- **Conceptual entities** (not mandatory table names; reuse existing tables): profiles, roles, aesthetics (+ classifications, themes, relationships), discoveries (+ aesthetic links, media, rights, creator/contributor attribution, context contributions, revisions), collections and items, saves, highlights, notes, follows, interests, appreciations, New-to-Me, Open Archives, recognition, editorial features, moderation cases, reports, copyright notices, notifications, trails and items, privacy preferences, audit logs, feature config.
- **Each migration needs:** a plan, foreign keys, indexes, unique constraints, RLS, storage policies, retention, deletion behavior and rollback. Explain big decisions before implementing them.
- **Security:** the full set in §34, including private storage for pending uploads, file validation, rate limits, sanitization, SSRF protection, XSS protection, audit logs, deletion, privacy controls and backups.
  - Never expose private collections, notes, history, moderation records or personal data.
  - Don't regenerate themes or AI content per page visit.
- **Analytics:** measure meaningful discovery and voluntary return, not time spent. Examples are first-session save rate, weekly users making meaningful discoveries, 7- and 30-day retention, aesthetics explored, collections created and revisited, accepted and repeat contributions, Open Archives fulfilled, corrections accepted, recommendation satisfaction, reports per 1,000 submissions, moderation time, and storage and bandwidth.
  - Collect only what's needed. No paid analytics without approval.
- **Monetization:** none yet, but keep options open: premium tools, workspaces, original resources, affiliates, sponsored editorial (clearly labeled), partnerships, institutional plans, appropriate ads.
  - Never monetize unauthorized third-party content, and never sell visibility boosts.

## 16. Research guidance (§36)

These are design guidance, not proof; validate with real users and verify citations before any public use.

| Idea | Source | What it means here |
|---|---|---|
| Information foraging | Pirolli & Card | Every discovery offers paths onward. |
| Curiosity / information gaps | Loewenstein et al. | Pose interesting questions, then answer them. |
| Contribution uniqueness | Ling et al. 2005, doi:10.1111/j.1083-6101.2005.tb00273.x | Show contributors where *their* knowledge fills a gap. |
| Pinterest motivations | Mull & Lee 2014, doi:10.1016/j.chb.2014.01.011 | Collecting must be personally useful. |
| Curation as ideation | Linder et al. 2014 | Treat curation as creative work. |
| Wikipedia motivations | Xu & Li 2015, doi:10.1016/j.im.2014.12.003 | Reciprocity, enjoyment, self-development, purpose. |
| Informal rewards | Restivo & van de Rijt 2012, doi:10.1371/journal.pone.0034358 | Genuine recognition, not currencies. |
| Aesthetic identity | Micro-aesthetics research | Profiles and collections express taste. |

## 17. Phases (§38) and acceptance criteria (§39)

- **Phase 0:** audit and plan.
- **Phase 1:** authentication and secure administration (Studio foundation, RLS).
- **Phase 2:** unified content model, rights metadata, classifications, relationships, migration of existing content.
- **Phase 3:** discovery and scrolling (global feed, aesthetic pages, discovery pages, filters, scroll restoration).
- **Phase 4:** library and personalization.
- **Phase 5:** contributions and moderation. **Public submissions stay off until moderation, security and rights safeguards work.**
- **Phase 6:** contributor incentives and Open Archives.
- **Phase 7:** Rabbit Trails, Aesthetic DNA, relationship map, knowledge suggestions, editorial features.
- **Phase 8:** invite-only beta and refinement (accessibility, security, performance, user research, moderation load, cost).

**Done means verified, not merely present.** Check persistence, permissions, devices, loading/empty/error states, accessibility, security, interaction with existing features, realistic data, performance and documentation.

**Critical tests:**
- A normal user can't reach admin functions.
- Unapproved uploads can't be published by bypassing the UI.
- Private collections aren't readable by others.
- Users can't edit others' contributions.
- Pending and quarantined media aren't publicly reachable.
- Removal drops an item from all feeds, and takedowns apply across every aesthetic and collection.
- One discovery appears in many aesthetics without duplicate storage.
- Historical and modern items are classified separately.
- Infinite scroll never repeats, and back navigation keeps scroll position.
- Failed metadata retrieval doesn't break submissions, and failed moderation never silently approves.
- Existing themes still work.
- Account deletion respects privacy and retention.
