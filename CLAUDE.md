# Rabbit Hole: notes for Claude

Start every session by reading these three files:

- `docs/SPEC.md`: the founder's product specification. Every requirement is kept.
- `docs/AUDIT-AND-PLAN.md`: the Phase 0 audit, roadmap and reasons.
- `docs/PROGRESS.md`: what is done, verified, decided, and waiting on the founder. Update it with every pull request.

Also read `docs/LIVING-CULTURE.md`, the founder's product direction (v2.1). Its section 11 makes For You the flagship. Then read `docs/FORYOU-CREATIVE.md`, the founder's creative-community revision: where the two conflict about For You, it wins, and its plan sets the order of work.

For anything visual, also read `docs/BRAND.md`: the brand colours, logo files and rules. Use its colour roles (`--action`, `--link`, `--selected` and the rest), never new colours, and leave each aesthetic world's own theme alone.

## Ground rules

- **The founder:** a solo founder who is not a programmer. Explain in plain words and small steps, and say plainly what was and wasn't tested.
- **Workflow:** work on a branch and open a pull request. `main` auto-deploys to https://rabbit-hole-kappa-three.vercel.app.
- **Spending:** no paid services, subscriptions or upgrades without approval.
- **Production data:** don't touch it without approval and a backup. Database changes are numbered files in `supabase/migrations/`, each with an undo in `supabase/rollback/`. Production grants the server's key (`service_role`) nothing by default: every new table the server uses needs its own `grant ... to service_role`.
- **Secrets:** never commit keys (this repository is public), and never put the founder's personal details in code or outside requests.
- **Honesty:** don't invent users, contributions, statistics or facts, and don't build features that only look like they work.
