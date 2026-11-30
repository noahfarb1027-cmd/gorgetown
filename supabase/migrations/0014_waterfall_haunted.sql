-- Activity rows for Waterfall Run (docs/WATERFALL_RUN.md) and The Haunted House candle escape
-- (client/src/interiors/rooms/haunted_fx.ts). Both are lower-is-better times paid a flat amount, rate-limited per hour.
-- Waterfall: score = run time in tenths of a second; min_duration_ms = route.ts minRunMs(mode).
-- Haunted House: score = escape time in seconds.
insert into public.activities(key, title, min_duration_ms, max_score, payout_base, payout_per_point, payout_cap, max_payouts_per_hour, higher_is_better) values
  ('waterfall_run_foot',  'Waterfall Run · On foot',    325000, 36000, 120, 0, 120, 3, false),
  ('waterfall_run_bike',  'Waterfall Run · On wheels',  127000, 36000,  80, 0,  80, 3, false),
  ('waterfall_run_gorge', 'Waterfall Run · Gorge mode', 107000, 36000,  80, 0,  80, 3, false),
  ('haunted_house',       'The Haunted House',           15000, 36000,  30, 0,  30, 2, false)
on conflict (key) do update set title = excluded.title, min_duration_ms = excluded.min_duration_ms, max_score = excluded.max_score,
  payout_base = excluded.payout_base, payout_per_point = excluded.payout_per_point, payout_cap = excluded.payout_cap,
  max_payouts_per_hour = excluded.max_payouts_per_hour, higher_is_better = excluded.higher_is_better;
