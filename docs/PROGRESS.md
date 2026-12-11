# Rabbit Hole 2.0: progress log

Read this first in every session, along with `docs/SPEC.md` (the product direction) and
`docs/AUDIT-AND-PLAN.md` (the plan and the reasons behind it). Update this file in the same
pull request as the work it describes.

## Where things stand

| Phase | Status |
|---|---|
| 0. Audit and plan | ✅ Done (this pull request). Waiting on the founder's decisions below. |
| 1a. Safety (backups, RLS on existing tables, headers, lock `/api/wiki`) | 🔨 Security headers + `/api/wiki` lock built and tested (pull request #5). RLS waits on migration 0001 (needs the inventory result + a backup) |
| 1b. Accounts | ⏳ Database part drafted in 0001; front end not started |
| 1c. Studio shell | Not started |
| 2–8 | Not started |

## Waiting on the founder

1. Run `supabase/inventory.sql` in the Supabase SQL editor (read-only) and send the result.
2. Choose how backups are kept (manual dashboard download recommended to start).
3. Email: Phase 1 and Resend approved 2026-12-11. Resend's free plan only emails addresses other than the owner's from a **verified domain** (about $10–15 a year). Waiting on: buy a domain (recommended), or use a free alternative.
4. Add `IMPORT_TOKEN` (any long random password) in Vercel **and** as a GitHub repository secret. Until then `/api/wiki` stays open, as before.
5. Decide when to turn `WIKI_IMAGES=off` (recommended: when the invite-only beta starts).
6. Human-only screening for the beta, or try Gemini?
7. OK to retire `preview.html` and `/api/fonts`, and to stop the import job after Phase 2?
8. Ask sign-ups to confirm they are 18+?

## Decisions (newest first)

- 2026-12-11: Keep the no-build plain JavaScript front end and add files instead of moving to a framework. Ordinary reads go browser → Supabase under RLS. Server-only actions go through **one** new router function (`/api/rh`), because of Vercel Hobby's function limit.
- 2026-12-11: The founder becomes admin only by running SQL in the Supabase SQL editor. No website path can grant admin. Admin rights also require two-factor sign-in (the `admin_requires_mfa` switch, on by default).
- 2026-12-11: The beta starts invite-only, enforced in the database. Uploads, submissions and auto-publishing start switched off.
- Earlier (pull requests #1–#3): feeds are built from each aesthetic's Aesthetics Wiki page. Wiki pictures are shown for the personal test, with a `WIKI_IMAGES=off` switch. No Pinterest, Instagram or TikTok scraping.

## Verified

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
