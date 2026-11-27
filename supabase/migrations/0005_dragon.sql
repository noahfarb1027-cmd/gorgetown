-- Gorge Town — Dragon Day (docs/SPECS.md §12): validation constants for the Rand Hall segment-build mini-game.
-- Client module: client/src/activities/games/dragon_build.ts (score = fit precision ≤ 800 + speed ≤ 200, ≤ 1000 points).
-- The game is calendar-gated on the client (client/public/campus/calendar.json, Dragon Day week); the parade itself is
-- cosmetic and pays nothing. Same columns / upsert as the activity rows in 0002_world.sql.
insert into public.activities(key, title, min_duration_ms, max_score, payout_base, payout_per_point, payout_cap, max_payouts_per_hour, higher_is_better) values
  ('dragon_build', 'Dragon Day Build', 15000, 1000, 40, 0.10, 140, 4, true)
on conflict (key) do update set title = excluded.title, min_duration_ms = excluded.min_duration_ms, max_score = excluded.max_score,
  payout_base = excluded.payout_base, payout_per_point = excluded.payout_per_point, payout_cap = excluded.payout_cap,
  max_payouts_per_hour = excluded.max_payouts_per_hour, higher_is_better = excluded.higher_is_better;
