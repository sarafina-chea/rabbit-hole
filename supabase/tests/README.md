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

Notes:
- **Paths and keys:** the scripts use scratchpad paths, so adjust them before reuse. Keys are generated locally (`keys.json`, `jwt_secret`) and are never committed.
- **Order matters:** create the database roles (`anon`, `authenticated`, `service_role`, `authenticator`, `supabase_auth_admin`) and an `auth` schema owned by `supabase_auth_admin` *before* starting the login server (it creates its own tables), then apply the migrations.

**Match production permissions.** The real project does not grant new tables or functions to `anon`/`authenticated` automatically. Before testing, revoke the default privileges (see migration 0002), or tests can pass locally and still fail live.
