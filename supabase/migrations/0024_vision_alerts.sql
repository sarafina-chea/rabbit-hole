-- Rabbit Hole, migration 0024: tell the founder when picture recognition's money runs low or out.
--
-- 1. A new kind of notification, "site", for admins about the site itself (it appears under the
--    bell like any other notification).
-- 2. ai_alerts: which alerts have been sent this month (at 80% of the monthly cap, and when the
--    cap is reached), so each is sent once a month. Only the website's server uses it.
--
-- When the cap is reached, picture recognition stops asking Google by itself (api/_vision.js) and
-- new pictures are shown the old way until the 1st of next month. Nothing here changes that.
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 28).
-- Undo: supabase/rollback/0024_vision_alerts.sql.

begin;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('reviews', 'edits', 'impact', 'recognition', 'site'));

create table public.ai_alerts (
  month   date not null,
  level   smallint not null check (level in (80, 100)),
  sent_at timestamptz not null default now(),
  primary key (month, level)
);
alter table public.ai_alerts enable row level security;
revoke all on public.ai_alerts from anon, authenticated;

commit;
