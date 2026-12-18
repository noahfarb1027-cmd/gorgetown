# Gorge Town — improvement plan

Built from docs/GAME-AUDIT.md (2026-12-08). Estimates are rough (medium confidence).

## Summary

1. Movement is responsive but light: jumps get eaten (no coyote time / buffer), Space auto-repeats, and landings have no sound or feedback.
2. The economy can be cheated: the server accepts teleports anywhere and pays collectibles from that position.
3. Getting around is the weakest part of play: straight-line arrows across gorges, and Story's Travel skips the world.
4. The best traversal toys (glider, mantle, slope slide) are switched off for most players; scooter/glider are silent and there's no music.
5. Nothing is tested before it ships, dropped connections never recover, and nobody can see real frame rates on phones.

## Rules every item follows

- Must work on phones (touch stick, small screens, modest GPUs); never trade away playability on phones.
- Fewer pop-ups; everything in Story must have a point (user feedback).
- Ship to `main` only finished, tested work; preview link first; production only on "promote to production"; DB changes need explicit approval each time.
- Each runtime item has a URL switch to turn it off, a cost check and a QA check.
- Keep wind and crowd ambient sounds off (user asked).

## Left out on purpose

- Rollback netcode, lag-compensated rewind, lockstep determinism: no fighting/shooting genre that needs them.
- GPU-driven/indirect draws, mesh shaders, VRS, async compute: WebGL2 can't.
- Ragdoll, squash and stretch, fast fall: wrong style or low value.
- Localization: English-only audience for now.
- Image sections (light, shadows, materials…): not audited this round; can be a later pass.

## Phase 0 — fix and measure (do first)

| id | terms | work | switch | check | size |
|---|---|---|---|---|---|
| P0.1 | Cheat resistance | Server: clamp move `dt` (≤ 2 s), drop the origin exemption after first move, accept `tp` only to known destinations (map places, doors, story targets) or near the current spot; collect() refuses within 5 s of a tp | — (server) | new server test: far tp rejected, collect after tp rejected | M |
| P0.2 | Input buffering bug | Ignore key repeat for jump (player.ts:132) | — | holding Space = one jump (QA) | S |
| P0.3 | Liveness | Client reconnect with backoff + server `allowReconnection`; keep the live count updating | ?noreconnect | kill the socket in QA, player reappears | M |
| P0.4 | Mental model | Story text says no teleports but Travel teleports: decide (see owner Q1) and make text match | — | story_clarity.cjs | S |
| P0.5 | Regression gates | GitHub workflow: tsc (client+server), stats.test.ts, bike_physics.ts, budget.mjs before Fly deploy and on every push | — | workflow green on main | S |
| P0.6 | Crash reporting | Server `process.on('uncaughtException'/'unhandledRejection')` + room error logging | — | forced error appears in logs | S |
| P0.7 | Percentile frame times, telemetry | Sample p50/p95/p99 frame ms + device tier into PostHog once a minute | ?nostat | PostHog query shows phone vs desktop | S |
| P0.8 | Aim assist bug | Snowball magnetism needs line of sight | — | snowball QA | S |

## Lane A — "the game" (player.ts, moves/, bike/, ui/, audio/)

### Phase 1 — feel

| id | terms | work | switch | check | size |
|---|---|---|---|---|---|
| A1 | Coyote time, jump buffering | 100 ms coyote, 120 ms buffer for foot/bike hop/gorge hop | ?nobuffer | frame-step QA: jump 80 ms after leaving a kerb works | S |
| A2 | Gravity modulation, variable jump | 1.5× gravity falling, cut vy on early release | ?oldjump | jump height/airtime numbers | S |
| A3 | Feedback layering, juice, haptics | Jump/land sound + dust puff + small dip/shake (reduced-motion aware) + `navigator.vibrate` on phones | ?nojuice | audio.cjs + screenshot pair | M |
| A4 | Sensitivity, turn rate | Look sensitivity + invert settings; pointer-lock mouselook on desktop | setting | settings QA | S |
| A5 | Slope handling, momentum | Scooter stays on crests; carry speed out of mantle/slide | ?oldslope | edges.cjs, gorge_mode.cjs | M |
| A6 | Camera damping | Frame-rate-independent `1-exp` springs | ?oldcam | same feel at 30/60 fps capture | S |

### Phase 2 — getting around and reasons to explore

| id | terms | work | switch | check | size |
|---|---|---|---|---|---|
| A7 | Wayfinding, breadcrumbing | Route-aware guide: arrow/minimap line goes via the right bridge across gorges | ?straight | destinations.cjs: no route ends at a rim | M |
| A8 | Sandbox / toybox | Glider (and slope slide) on by default in Open World; unlock in Story as a reward | ?nogorge | gorge_mode.cjs | S |
| A9 | Discoverability, collections | "Discovered: <place>" stamp + per-area progress on the map; a few secrets in gorges/tunnels/rooftops | ?nodisc | QA visits area → stamp once | M |
| A10 | Onboarding | Cut UI-chore Story steps (answer text, open phone, check inbox, open map); teach them in passing | — | story_tutorial.cjs | S |
| A11 | Ambience beds, music | Speed-based air rush on scooter/glider (not ambient wind); short stingers for quest done / glide | ?nomusic | audio.cjs | M |
| A12 | Legibility, accessibility | 12-13 px text floor on phones; text size setting; colour-blind marker shapes | setting | phone screenshots | S |
| A13 | Mastery curve | Bronze/silver/gold per minigame shown on the payout card with the next unlock | — | runner QA | M |

## Lane B — "the systems" (server/, net.ts, perf)

| id | terms | work | switch | check | size |
|---|---|---|---|---|---|
| B1 | Entity interpolation, jitter buffer | Render remote players ~100 ms behind between two samples; smooth own corrections over ~150 ms | ?oldnet | two_players.mjs jitter numbers | M |
| B2 | Interest management, bandwidth | Send each client only nearby players (grid/StateView) | server flag | bytes/s at 50 fake clients | M |
| B3 | Dynamic resolution | Lower pixel ratio when p95 frame time stays over budget; phones start at DPR ≤ 1.25 | ?nodyn | P0.7 numbers before/after | S |
| B4 | Sound priority | One shared AudioContext (iOS limits) | — | audio.cjs on iOS-like UA | S |
| B5 | Allocation-free frames | Reuse per-frame Set/array in net.ts | — | perf trace | S |
| B6 | Fuzzing, property tests | Junk payloads into server handlers; properties for market and challenge caps | — | added to P0.5 workflow | M |

## Order and timing (estimate, medium confidence)

1. Phase 0 (P0.1–P0.8): about one working session; P0.1 and P0.5 first.
2. Lane A Phase 1 (A1–A3 first) in parallel with Lane B (B1, B3).
3. Lane A Phase 2 (A7, A8, A10 first — most player-visible per cost), then the rest.

## Decisions for the owner

1. Story Travel button: keep it (and fix the text), or limit it (cooldown / only after walking once) so the campus walk matters?
2. Glider and slope slide: turn on by default in Open World? Unlock in Story as a reward?
3. Music: add light music stingers, or keep the game music-free apart from the chimes?
4. P0.1 changes server rules (and possibly the collect() SQL): OK to change the server, and to apply a DB migration if needed?
5. Is a student playtest (5–10 people, silent observation) possible? It would beat code reading for deciding Phase 2.
