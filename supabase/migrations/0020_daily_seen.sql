-- /stats "today" (server/src/stats.ts) survives server restarts: one row per distinct player per New York day.
-- key: "u:<account id>" (Story) or "v:<sha256 of the browser's random visitor id, 16 hex>" (open world). Counts only;
-- written and read by the game server with the service role. RLS on with no policies: nothing for anon/authenticated.
create table if not exists public.daily_seen (
  day date not null,
  key text not null check (length(key) <= 40),
  primary key (day, key)
);
alter table public.daily_seen enable row level security;
