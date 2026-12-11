# Testing database changes and accounts locally

Nothing here touches the real database. It's all run in the cloud sandbox.

## 1. Permission tests (plain Postgres)
1. Run `initdb` and `pg_ctl` as the `postgres` user in `/var/lib/postgresql/rhtest`.
2. Load `supabase-stub.sql`, then the migration.
3. Run checks with `as-user.sh ROLE USER_ID AAL "sql"`.

## 2. Full browser test (real Supabase login server)

`e2e/` holds the stack used on 2026-12-11. It needs these pieces running:

| Piece | How it runs | Port |
|---|---|---|
| Postgres 16 | Started as above, listening on TCP | 54329 |
| Docker daemon | `dockerd` | — |
| Login server | `supabase/gotrue:v2.177.0` container (from Docker Hub; public.ecr.aws refused), `--network host` | 9999 |
| Database interface | `postgrest/postgrest:v12.2.12` container | 3000 |
| Mail catcher | `mail.py` (`pip install aiosmtpd`) | 2525 |
| Test site | `server.js`: serves the repo with `vercel.json` headers, runs `api/*.js`, proxies `/auth/v1` and `/rest/v1` | 8080 |

To run the test, use `accounts.test.js` with Playwright (`NODE_PATH=$(npm root -g) node accounts.test.js`). It walks through sign-up, confirmation, profile, sign-in and out, password reset, privacy, attempts to get around the interface, admin with two-step sign-in, Studio, export and deletion.

`library.test.js` (migration 0003) covers the Save button, sealed saves and refused forgeries, dedupe, the Library, collections (private by default, public, reorder, cover), discovery pages, profile favorites and pictures (openly licensed only), takedowns from Studio, and what other members and visitors can and can't see. It clears the library tables first, so run it only against a test database. It needs the live feed APIs (Wikipedia, Aesthetics Wiki), so it needs internet access.
`discover.test.js` (migration 0004) covers Discover for visitors and members, the welcome step, Follow, "Not for me" with undo, the Following and Newly saved feeds, feed settings (personalization off, reset), privacy between members, and Studio numbers. It also needs internet access.

`safety.test.js` (migration 0005) covers the safety filter: blocked aesthetics refused everywhere (feed, lists, picks, saving), content notes, and Studio's Aesthetics tab. It restarts the local test server (`server3.js`) to skip the 5-minute cache of Studio decisions; set `RH_SERVER_DIR` to the folder that holds it. It also needs internet access.

`pages.test.js` (migration 0006) covers richer aesthetic pages: featuring and hiding cards, Studio's Pages tab (intro, facts, related), what visitors see, filters and Discover's editorial share. It also needs internet access.

`phase6.test.js` (migration 0012) covers following people, recognition in Studio, notifications (each kind, the bell, settings, privacy) and the data export.
`beta.test.js` (migration 0018) covers the beta's feedback (sending, privacy, limits, replies) and Studio → Beta's numbers.
`member-reports.test.js` (migration 0017) covers reporting shared trails, public collections and profiles: who sees the button, the three-report hide, the lock while taken down, notifications, and Studio's decisions.
`editorial.test.js` (migration 0016) covers editorial sections: picking in Studio, what each section accepts, scheduling and ending, what visitors see, and that private or removed things disappear.
`connections.test.js` (migration 0015) covers Aesthetic DNA (editing, sources, page history), connections (adding, suggesting, reviewing, who may do what), the page and the map.
`trails.test.js` (migration 0014) covers Rabbit Trails: private path history and its switch, saving, renaming, sharing, walking and deleting trails, profiles and the data export.
`archives.test.js` (migration 0013) covers Open Archives: gaps and requests in Studio, who can do what, matching requests to members, answering through Contribute, and filling a request.

`phase5.test.js` (migration 0011) covers trust levels, suggested edits, Studio → Edits, earlier page versions and adding a contribution to a collection.

`reactions.test.js` (migration 0010) covers Appreciate, New to me, private notes on saves and contributors' private totals.

`reports.test.js` (migration 0009) covers reports, copyright notices, Studio → Reports, disputes and strikes.

`contribute.test.js` (migrations 0007 and 0008) covers Contribute and Review: sending pictures, links and knowledge, the automatic screening, privacy of pending pictures, Studio's review queue and credits. `server.js` includes a small stand-in for Supabase Storage (files in `/tmp/rh-test-storage`). Published test pictures are served over https on port 8443 with a throwaway certificate: run `openssl req -x509 -newkey rsa:2048 -nodes -keyout tls/key.pem -out tls/cert.pem -days 30 -subj /CN=localhost` in this folder first (the `tls/` folder is git-ignored).
- **After applying a migration, restart PostgREST** (or run `notify pgrst, 'reload schema'`), or the new tables answer "not found". Supabase does this by itself.

Notes:
- **Paths and keys:** the scripts use scratchpad paths, so adjust them before reuse. Keys are generated locally (`keys.json`, `jwt_secret`) and are never committed.
- **Order matters:** create the database roles (`anon`, `authenticated`, `service_role`, `authenticator`, `supabase_auth_admin`) and an `auth` schema owned by `supabase_auth_admin` *before* starting the login server (it creates its own tables), then apply the migrations.

**Match production permissions.** The real project does not grant new tables or functions to `anon`/`authenticated` automatically. Before testing, revoke the default privileges (see migration 0002), or tests can pass locally and still fail live.
