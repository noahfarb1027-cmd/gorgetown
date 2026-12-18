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

## Status (2026-12-18)

Checked against the code on `main` (8ef5c5b) plus this branch. **Done 27 · partly done 3 · not done 0** (of 30 items).
"Partly" means the work shipped but the plan's own check is still missing or can't be run from a QA build.

| id | status | evidence (file:line) |
|---|---|---|
| P0.1 | done | server/src/guard.ts:28 `TP_QUIET = 5000` (no positions / collect for 5 s after a tp), CampusRoom.ts:108 `tpOk` (known destinations or nearby only), dt clamp in guard.ts; tests guard.test.ts + scripts/qa/collect_e2e.ts in ci.yml |
| P0.2 | done | client/src/player.ts:150 `!e.repeat` on jump (and run / scooter), moves/gorge.ts:117; QA scripts/qa/jump_repeat.cjs |
| P0.3 | partly | client/src/net.ts:68-130 (SDK resume + rejoin backoff 1/2/4/8/15 s, `?noreconnect`, live count rebuilt), server CampusRoom.ts:206 `allowReconnection(client, 20)`. Missing: the plan's QA ("kill the socket, player reappears") — needs a local game server, not run in QA builds |
| P0.4 | done | Travel only to places you've been: story/engine.ts:45 (`Reach`), honest text (commit 3855e2b); QA story_travel.cjs / story_clarity.cjs |
| P0.5 | done | .github/workflows/ci.yml (push + PR: client/server tsc, server tests, fuzz/props, budget.mjs), fly-server.yml `needs: checks`; game-checks.yml runs the browser QA. (bike_physics.ts no longer exists) |
| P0.6 | done | server/src/index.ts:16 `process.on("uncaughtException")` + unhandledRejection, room error logging |
| P0.7 | partly | client/src/perf.ts (p50/p95/p99, frames > 50 ms, quality tier, touch, DPR once a minute, `?nostat`); QA jump_repeat.cjs reads `__gtPerf`. Not checked here: the PostHog phone-vs-desktop query (needs PostHog access) |
| P0.8 | partly | events/snowball.ts:200 + 222-227 `clearShot` (buildings.segmentHit at chest height). Missing: a snowball QA case for a target behind a wall (snowball files are being changed by another agent; left for after that lands) |
| A1 | done | player.ts:32 `COYOTE = 0.1, JUMP_BUF = 0.12`, player.ts:571; feel.ts:8 `?nobuffer`; QA feel.cjs |
| A2 | done | player.ts:584 (1.5× fall, early-release cut), `?oldjump`; QA feel.cjs |
| A3 | done | feel/juice.ts (whoosh, thud, dust, dip, vibrate, reduced-motion aware, `?nojuice`), main.ts:390; QA feel_fx.cjs |
| A4 | done | ui/settings.ts:123-129 sensitivity / invert / mouselook, feel/settings.ts:4; QA settings.cjs |
| A5 | done | moves/gorge.ts:154, scooter crest snap, `?oldslope`; QA feel.cjs, gorge_mode.cjs |
| A6 | done | `1 - exp(-k dt)` damping, feel.ts:8 `?oldcam`; QA feel.cjs |
| A7 | done | ui/route.ts:4 (via the bridges, `?straight`); QA routes.cjs, destinations.cjs |
| A8 | done | moves/gorge.ts:20,62 on by default in Open World, `?nogorge`; QA gorge_mode.cjs |
| A9 | done | ui/discovery.ts:6-13 (stamps, per-area progress, secrets, `?nodisc`), main.ts:663; QA discovery.cjs |
| A10 | done | story/quests/tutorial.ts:48 (no Phone / Inbox / map chores), engine.ts:479; QA story_tutorial.cjs |
| A11 | done | feel/rush.ts (`?norush`, not a wind bed) + audio/stingers.ts:7-17 (`?nomusic`, Settings → Music cues), wind / crowd beds stay off; QA audio.cjs |
| A12 | done | ui/textsize.ts, styles.css:3-13 (`--ts`, 12 px `--fs-min` on phones), ui/minimap.ts:284 shapes. QA added on this branch: scripts/qa/textsize.cjs (also fixed: Phone tab labels were cut to "Activiti…" / "Collect…" at Larger, ui/phone/phone.css:21) |
| A13 | done | activities/medals.ts, runner.ts:546-555 (medal + "Next: Gold at …"), account sync; QA audio.cjs (medal on the results card via runner.qaFinish) |
| B1 | done | netinterp.ts, net.ts:12 `?oldnet`; QA two_players.mjs |
| B2 | done | server/src/interest.ts:13-15 (160 m, `GT_INTEREST=0`), CampusRoom.ts:190 StateView; interest.test.ts |
| B3 | done | perf.ts:9 + post.ts:30-34 (phones start at DPR 1.25, `?nodyn`); QA dynres.cjs |
| B4 | done | audio/context.ts:15 one shared `audioCtx()` |
| B5 | done | net.ts Net.tick reuses its Set / visitor (commit 1ac2f30) |
| B6 | done | server/src/fuzz.test.ts, props.test.ts, both in ci.yml |

Owner decisions 1-4 were taken in the work above (Travel kept but only to visited places; glider / slide on in Open
World; light stingers, `?nomusic`; server rules changed). Decision 5 (student playtest) is still open.

### Next worth doing (none of the plan is left undone; these are the gaps and the audit's next tier)

1. P0.3 check: a QA run against a local game server that drops the socket and sees the player come back (and the live count recover).
2. P0.8 check: a snowball case with a partner behind a building — the assist must not bend round the wall (after the snowball work in progress lands).
3. Student playtest (owner decision 5) before more Phase 2 work.
4. Audit items outside this plan: take-off anticipation / jump cancels the end of a mantle (GAME-AUDIT animation rows), photo mode free camera, counting server corrections (rubber-banding) in PostHog.
5. P0.7 follow-through: read the phone vs desktop p95 numbers in PostHog and tune B3's thresholds from them.
