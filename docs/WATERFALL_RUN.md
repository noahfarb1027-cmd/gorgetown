# Waterfall Run

An open-world speedrun across the gorges: our Cornell take on a campus speedrun (docs/REFERENCE_SSIM.md, "Other
notable features"). You run the real campus with your own avatar, bike, scooter or Gorge moves. It is not a runner
stage.

## What is built (client)

| Piece | File |
|---|---|
| Route, rules, personal bests (pure, no three.js) | `client/src/activities/waterfall/route.ts` |
| Open-world controller: cards, countdown, timer HUD, checkpoints, voids, payout | `client/src/activities/waterfall/run.ts` |
| Styles (reuses the runner's `.ga-card` look) | `client/src/activities/waterfall/waterfall.css` |
| Registry entry: start marker, Phone → Activities, minimap mark | `client/src/activities/games/waterfall_run.ts` |
| Wiring (marker → controller, per-frame update, teleport hook, `__gt.wfr`) | `client/src/main.ts` (lines tagged `WATERFALL RUN`) |
| Local payout rules (`waterfall_run_foot/_bike/_gorge`) | `client/src/activities/wallet.ts` `PAYOUT` |
| QA bot | `scripts/qa/waterfall_run.cjs` |

### Course (ordered)

Start: the campus end of the College Ave Stone Arch Bridge over upper Cascadilla Gorge (-112, 399).

| # | Checkpoint | Position | Stand on |
|---|---|---|---|
| 1 | Stewart Ave Bridge · Cascadilla Gorge | (-468, 399) | bridge deck |
| 2 | Ithaca Falls Overlook (south rim) | (-620, -622) | rim, on land |
| 3 | Stewart Ave Bridge · Fall Creek | (-467, -604) | bridge deck |
| 4 | Fall Creek Suspension Bridge | (-162, -564) | bridge deck |
| 5 | Triphammer Footbridge | (339, -520) | bridge deck |
| 6 | Beebe Lake Dam (north path) | (379, -492) | shore path, on land |
| 7 | Horseshoe Falls · Sackett Bridge | (903, -513) | bridge deck |

Bridge positions are the footprint centres of the bridges in `client/public/campus/buildings.json` (Cornell
Facilities GIS). The two land spots came from a search for standable ground: at least 8 m from every creek and lake
polygon in `water.json`, a gentle slope, and no footprint. Straight-line legs total 2.9 km.

**Why ordered rather than any order.** A fixed order means every split can be compared with your best (the HUD and the
results card show the delta). The beacon and the minimap always show one clear next checkpoint. Players stay on the
bridges and rims we chose, because any-order routing invites short cuts down gorge walls. The plausibility floor also
has one known chain of legs to work from.

### Rules

- A checkpoint counts within 9 m horizontally and within 4 m of its floor height. Being down in the gorge under a
  bridge does not count.
- **Mode tag**, which only ever goes up: on foot, then *on wheels* (bike or kick scooter), then *Gorge mode* (moves on
  and allowed). Personal bests are kept per mode in `localStorage gt_wfr_v1`. Gorge mode is an open-world thing (no account
  needed) and never in Story Mode (main.ts `gorgeWhy`).
- **Void**: fast travel or any teleport (main.ts `arrive()` calls `waterfallTeleported()`, and a per-frame jump check
  catches anything else), going indoors, starting another activity, or standing in gorge water for 1 s. The water
  check uses the creek and lake polygons, at water level, and not on a deck. This enforces the content rule that the
  course is paths, bridges and rims only.
- **Give up**: hold L for 1 s, or hold the HUD button on touch.
- **Plausibility floor** (`route.ts implausible`): every leg must be at least its straight-line length minus two
  checkpoint radii, at the mode's ceiling speed. The same goes for every cumulative split, with 2 % + 300 ms of slack.
  Ceiling speeds: foot 8.6 m/s (sprint 7.8 + 10 %), wheels 22 m/s (scooter 20 + 10 %), Gorge mode 26 m/s
  (`NET.maxSpeed`; the server already rejects faster moves).
- **Story Mode**: `featureLocked("activities", "waterfall_run")` applies, as for every minigame. Waterfall Run is
  locked during the orientation and open after it, and always open in the open world.
- **Payout**: a flat amount per finished, plausible run: 120 Bux on foot, 80 on wheels, 80 in Gorge mode. The limit
  is 3 paid runs per hour per mode. The score is the time in tenths of a second, and lower is better.

## Spec: server leaderboard (not built: needs a migration)

The existing path (`start_activity` / `finish_activity`, the `leaderboard` view, `activities` rows) already does what
the board needs: a session per run, a wall-clock check, a minimum duration, a score ceiling and an hourly payout cap.
It only needs three `activities` rows, one per mode, so each mode gets its own board. No new table is needed.

Until these rows exist, `start_activity('waterfall_run_<mode>')` fails with "unknown activity". The wallet then falls
back to a local preview session, so signed-in players get *preview* Bux and a local personal best, and nothing is
posted. The results card says so.

Proposed migration (`supabase/migrations/00xx_waterfall_run.sql`, **not written or applied**):

```sql
-- Waterfall Run (client/src/activities/waterfall): score = run time in tenths of a second, lower is better.
-- min_duration_ms = route.ts minRunMs(mode): straight-line legs less 2 × 9 m checkpoint radius, at the mode's ceiling.
insert into public.activities(key, title, min_duration_ms, max_score, payout_base, payout_per_point, payout_cap, max_payouts_per_hour, higher_is_better) values
  ('waterfall_run_foot',  'Waterfall Run · On foot',    325000, 36000, 120, 0, 120, 3, false),
  ('waterfall_run_bike',  'Waterfall Run · On wheels',  127000, 36000,  80, 0,  80, 3, false),
  ('waterfall_run_gorge', 'Waterfall Run · Gorge mode', 107000, 36000,  80, 0,  80, 3, false)
on conflict (key) do update set title = excluded.title, min_duration_ms = excluded.min_duration_ms, max_score = excluded.max_score,
  payout_base = excluded.payout_base, payout_per_point = excluded.payout_per_point, payout_cap = excluded.payout_cap,
  max_payouts_per_hour = excluded.max_payouts_per_hour, higher_is_better = excluded.higher_is_better;
```

Notes for whoever lands it:

- Keep `min_duration_ms` in step with `route.ts`. If checkpoints move, recompute with `minRunMs(mode)`.
- **Gorge-mode sessions.** `finish_activity` cannot tell modes apart: a client could post a scooter run to the foot
  board above the foot minimum. A stronger check needs per-split timestamps. Add a `waterfall_splits int[]` column on
  `activity_sessions`, plus a check in `finish_activity` that mirrors `route.ts implausible` for the session's mode.
  Alternatively, sample `CampusRoom` move speeds per session (the room already measures them against
  `NET.maxSpeed`). Until then the foot and wheels boards trust the client's mode tag.
- **Changing mode mid-run.** The session is opened on Go with the mode at that moment. If the tag goes up during the
  run (for example, the bike is called), a signed-in run cannot post to the other board. The client then records the
  personal best only, with no payout, and the results card says so. Open-world and offline play judge the final mode
  locally.
- The `gorge` board should only take players whose Gorge mode was legal. It is never on in Story Mode or
  challenges. Per REFERENCE_SSIM (f), leaderboards record fun moves as their own board, and this one does.
