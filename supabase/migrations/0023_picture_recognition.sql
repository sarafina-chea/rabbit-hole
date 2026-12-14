-- Rabbit Hole, migration 0023: picture recognition with Google's Gemini (docs/FORYOU-CREATIVE.md §9).
--
-- 1. picture_insights: what Gemini saw in a picture, saved once per picture and aesthetic so
--    every visitor reuses the answer (and it's paid for once). What's in it (e.g. "Sonic the
--    Hedgehog"), how well it fits the aesthetic (0-100) and a verdict: good, unsure, off, unsafe.
--    Everyone can read it (it describes public pictures, nothing about people who use the site).
--    Only the website's server writes it (api/_vision.js).
-- 2. ai_usage: one row per Gemini call, with the tokens Google reported and what they cost.
--    The server adds these up before every call and stops at the monthly cap. Admins can read it.
-- 3. Two switches in Studio → Switches: picture recognition on/off (off until the founder turns
--    it on) and the monthly cap in US dollars (15). At most a tenth of the cap is spent in a day.
--
-- Run it once in the Supabase SQL editor (docs/SETUP-ACCOUNTS.md, step 28).
-- Undo: supabase/rollback/0023_picture_recognition.sql.

begin;

-- ---------- 1. what's in each picture ----------
create table public.picture_insights (
  fp         text not null check (char_length(fp) between 3 and 1100),   -- the picture's fingerprint (api/_capture.js)
  hole       text not null check (hole ~ '^[a-z0-9-]{1,120}$'),            -- the aesthetic it was shown for
  url        text not null check (url ~ '^https://'),
  subjects   jsonb not null default '[]'::jsonb check (jsonb_typeof(subjects) = 'array'),
  fit        smallint check (fit between 0 and 100),
  verdict    text not null check (verdict in ('good', 'unsure', 'off', 'unsafe')),
  reason     text check (char_length(reason) <= 300),
  model      text not null,
  created_at timestamptz not null default now(),
  primary key (fp, hole)
);
alter table public.picture_insights enable row level security;
create policy "Anyone can read what's in a picture" on public.picture_insights for select using (true);
revoke all on public.picture_insights from anon, authenticated;
grant select on public.picture_insights to anon, authenticated;

-- ---------- 2. what it costs ----------
create table public.ai_usage (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  purpose       text not null default 'picture',
  model         text not null,
  input_tokens  integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cost_usd      numeric(12, 6) not null default 0 check (cost_usd >= 0),
  ok            boolean not null,
  error         text check (char_length(error) <= 300)
);
create index ai_usage_at_idx on public.ai_usage (at desc);
alter table public.ai_usage enable row level security;
create policy "Admins read AI usage" on public.ai_usage for select using (public.is_admin());
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;

-- Spending since a moment: for the server's cap (no sign-in) and for Studio (admins).
create or replace function public.ai_spend(since timestamptz)
returns table (cost_usd numeric, calls bigint, failed bigint)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(u.cost_usd), 0), count(*), count(*) filter (where not u.ok)
  from public.ai_usage u
  where u.at >= since and (auth.uid() is null or public.is_admin());
$$;
revoke all on function public.ai_spend(timestamptz) from public, anon;
grant execute on function public.ai_spend(timestamptz) to authenticated, service_role;

-- ---------- 3. switches ----------
insert into public.site_settings (key, value, is_public, description) values
  ('vision_enabled', 'false', true, 'Picture recognition with Google Gemini: says what''s in a picture (to link it) and hides off-topic pictures in For You. Needs GEMINI_API_KEY in Vercel.'),
  ('vision_monthly_cap_usd', '15', false, 'Most Gemini can cost in a calendar month, in US dollars. At most a tenth of it is spent in one day.')
on conflict (key) do nothing;

commit;
