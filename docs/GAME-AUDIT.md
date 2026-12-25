# Gorge Town — game audit

Date 2026-12-08 · commit on `main` after the Haunted House door fix · **read-only, code reading only, no visual claims**.
**Re-checked 2026-12-25** against `main` at 6c487d5: every row that was MISSING / PARTIAL (101) and the three `HAVE (off)` rows re-read in the code; status and evidence updated in place (file:line as of 6c487d5, paths under client/src unless they start with server/, supabase/, scripts/ or .github/). "(bug fixed)" marks a row whose audit bug is gone. Most of the change is the GAME-IMPROVEMENT-PLAN work (P0.1-P0.8, A1-A13, B1-B6).
Scope: playability (Feel, Responsiveness, Fun and motivation, Interface, Audio, Multiplayer, Systems correctness, Testing, Production and quality, Performance, brief Geometry/Nature). The Image sections (light, shadows, materials, reflections, sky/water, camera optics, anti-aliasing) were skipped on purpose this round to save usage; the brief was "better to play".

Status legend: `HAVE` · `HAVE (off)` exists behind a switch that is off · `PARTIAL` · `MISSING` · `N/A`. "+ bug" = defect found while auditing (headline bugs re-checked by opening the cited lines).

<!-- totals -->

## Game feel

| term | status | evidence | opportunity |
|---|---|---|---|
| Coyote time | HAVE | player.ts:32 `COYOTE = 0.1`, 571-578, 635; `?nobuffer` (feel.ts:8); QA feel.cjs | — |
| Jump buffering | HAVE | player.ts:32 `JUMP_BUF = 0.12`, 575-577, 583; mantle → jump buffer moves/gorge.ts:156-158, 173 | — |
| Input buffering | HAVE (bug fixed) | player.ts:149-152 `!e.repeat` on run / jump / scooter; jump buffer player.ts:575; QA jump_repeat.cjs | interact (E) has no buffer during the prompt dwell (prompt_gate.ts) |
| Hitstop | N/A | no combat; snowball hit = toast (events/snowball.ts:177) | optional 50 ms freeze on snowball hit |
| Impact frame | HAVE | snow puff where a ball lands: events/snowball.ts:264, 273, 343-350, 532 | — |
| Screen shake / trauma | HAVE | feel/juice.ts:66-88 trauma shake on bumps + landing dip, 0 under Reduced motion (juice.ts:77); also haunted_fx.ts:281, lynah_shootout.ts | — |
| Camera lead / look-ahead | PARTIAL | indoors pushed-in look-ahead only (player.ts:743-744); `ahead` rig hook player.ts:73, 745 set by no rig (camera/rigs.ts:32-37); bikes (old evidence) removed | speed-scaled lead on scooter / sprint via the `ahead` hook |
| Camera damping / smoothing | HAVE | feel.ts:11 `ease()` = `1 - exp(-k dt)`, used player.ts:641-680, 738; `?oldcam`; QA feel.cjs | — |
| Acceleration curves | HAVE | player.ts:501; bike/physics.ts:79-83 | name the tunables |
| Deceleration / friction curves | HAVE | player.ts:501; bike/physics.ts:109-118 | scooter stop (4/s at 20 m/s) is floaty |
| Air control | HAVE | player.ts:501; gorge.ts:226 | — |
| Variable jump height | HAVE | player.ts:34 `JUMP_CUT`, 502-517, 584-592 (release cuts the rise once, frame-rate exact); `?oldjump` | — |
| Apex hang / gravity modulation | HAVE | player.ts:34 `FALL_K = 1.5`, 596-603 heavier fall from the apex inside the tick | — |
| Fast fall | MISSING | none found | recommendation was "skip": treat as N/A for a campus walker |
| Corner correction | N/A | 3D, no ceilings | — |
| Ledge forgiveness | HAVE | moves/gorge.ts:150-170 mantle, on by default in Open World since A8 (gorge.ts:20, 62); never in Story Mode (gorge.ts:21) | small step-up assist in Story too |
| Step-up / step offset | HAVE | buildings.ts:25 STEP 0.5 | — |
| Slope handling | HAVE | player.ts:523-530 `crestSnap` (scooter stays on crests at speed), 627-630; `?oldslope` | optional uphill slowdown |
| Animation cancelling | HAVE | avatar.ts landing crouch; a jump pressed late in a mantle is buffered and fires once you stand on top (gorge.ts MANTLE_BUF), an early press is dropped (QA photo_jump.cjs) | — |
| Animation principles | HAVE | landing crouch; take-off anticipation: a ~100 ms crouch layer (clips.ts TAKEOFF_CROUCH, avatar.ts ANTIC_S), purely visual, impulse on the press (QA photo_jump.cjs) | — |
| Squash and stretch | N/A | realistic humans | — |
| Easing curves | HAVE | camera/rigs.ts:62, gorge.ts:146 | — |
| Root motion | N/A | code-driven movement, planted feet | — |
| Motion matching | N/A | 1-D blend tree | — |
| IK / foot planting | HAVE | anim/ik.ts, anim/locomotion.ts | — |
| Procedural animation | HAVE | locomotion.ts, avatar.ts:621, bike/rider.ts | — |
| Ragdoll | MISSING | none found | low priority |
| Juice | HAVE | feel/juice.ts:47-63 jump whoosh, landing thud, hard-landing dust + dip; sprint dust player.ts:665-667; speed FOV player.ts:762; air rush feel/rush.ts | — |
| Feedback layering | HAVE | landing = thud + dust + camera dip + buzz + crouch (feel/juice.ts:52-62, avatar.ts:513); footsteps still a stride counter (audio/ambient.ts:241-253) | steps from foot plants (anim/locomotion.ts plantId) |
| Haptics / rumble | HAVE | feel/juice.ts:40-45 `navigator.vibrate` on hard landings / bumps; Settings → Vibration ui/settings.ts:147, feel/settings.ts:33-36; no gamepad | gamepad rumble if a gamepad is ever added |
| Adaptive triggers | N/A | no gamepad | — |
| Aim assist / magnetism | HAVE (bug fixed) | events/snowball.ts:209, 217, 248-251 `clearShot` line of sight (buildings.segmentHit); lead in events/snowAim.ts; QA snow_aim_sim.mjs, snowball_story.cjs | — |
| Input dead zones / response curves | PARTIAL | touch stick linear 12% dead zone → full at 85% (player.ts:247-248) | squared curve for fine walking |
| Turn rate / sensitivity curves | HAVE | sensitivity 0.5–2× + invert + desktop pointer-lock mouselook: feel/settings.ts:13-30, feel/look.ts:15-33, ui/settings.ts:123-132 | — |
| Readability / telegraphing | N/A | no enemies | — |
| Weight / heft | HAVE | land sound + dip + crouch together (feel/juice.ts:52-62), take-off crouch (avatar.ts:28) | — |
| Momentum preservation | HAVE | speed carried out of a mantle (moves/gorge.ts:166-169) and a slope slide (gorge.ts:287, player.ts:563-564); `?oldslope`; bikes (old dismount evidence) removed | — |

## Responsiveness

| term | status | evidence | opportunity |
|---|---|---|---|
| Perceived latency | HAVE | local movement; prompt dwell 0.25 s (prompt_gate.ts:22) | ack E presses during dwell |
| Optimistic UI | PARTIAL | purchase still waits for the RPC, then refreshes (progress/inventory.ts:82-85) | show pending at once |
| Graceful degradation | HAVE | runtime dynamic resolution: perf.ts:44-60 (p95 > 40 ms for 3 s → lower DPR, floor 0.75), post.ts:32-35; `?nodyn`; QA dynres.cjs. Tier itself still fixed at start (post.ts:20-25) | — |
| Progressive enhancement | PARTIAL | fenceSync check main.ts:75; device heuristic tier post.ts:20-25 (coarse pointer / ≤ 4 cores) | measure GPU at start (dyn-res now covers most of the downside) |
| Skeleton screens / placeholders | PARTIAL | ui/market.ts:77-90 section skeleton, "Loading…" text market.ts:153 | fixed-height placeholders |
| Instant feedback | HAVE | player.ts:208, 224 | — |
| Debounce / throttle | HAVE | prompt_gate.ts:6-10, net.ts:169 | — |
| Prefetching | HAVE | world/prefetch.ts, buildings.ts:602 | — |
| Loading masking | HAVE | door veil main.ts:404, title veil | — |

Core loop as the code implements it: walk or ride to a glowing ring → 30-90 s minigame for a personal best and capped Bux (activities/wallet.ts) → spend Bux on rank and cosmetics; Story wraps this in quest chains (132 play objectives, 87 talk objectives, 66 of them with a choice).

## Fun and motivation

| term | status | evidence | opportunity |
|---|---|---|---|
| Core loop | HAVE | activities/runner.ts:534-563, markers.ts | make the trip to rings fun too |
| Meta loop | HAVE | progress/progress.ts:5-24, store, market | show next unlock on the payout card |
| Flow | PARTIAL | difficulty ramps in 8 of ~19 game files (chimes, dairy_scoop, lynah_shootout, prelim_draw, shelver, slope_sled, stir_fry, swim_test); medals add a target (activities/medals.ts) | ramps / hard tier for the rest |
| Emergence | PARTIAL | events/director.ts:8-10 (one event at a time, ~4 min apart) | overlap events with players |
| Systemic design | PARTIAL | surface footsteps (audio/surface.ts), gorge rim rule; snow is visual only (no snow in player.ts / scooter) | snow changes traversal |
| Affordance | HAVE | markers.ts:2 rings | show mantle/glide spots |
| Signifiers | HAVE | collectibles.ts:44-75, waypoint.ts | — |
| Discoverability / secrets | HAVE | ui/discovery.ts:1-24, 94-97 ("Discovered" stamps, per-area map progress, gorge-floor / under-bridge / rooftop secrets), `?nodisc`; QA discovery.cjs | more secrets in tunnels |
| Variable reward | PARTIAL | fixed payout formulas activities/wallet.ts:9-25; only in-game bonuses (fish_toss.ts:135 bonus ring) | rare drops from plaques/events |
| Intrinsic vs extrinsic | HAVE | Bux-free rewards: glider / slide on in Open World (moves/gorge.ts:62), discovery stamps + secrets (ui/discovery.ts), music cues (audio/stingers.ts); per-hour Bux caps remain (wallet.ts:9) | — |
| Mastery curve | HAVE | runner.ts:350, 512 (PB, leaderboard); bronze / silver / gold + "Next: …" on the results card (activities/medals.ts, runner.ts:546-555) | medals for timed games (Waterfall Run) |
| Difficulty curve / pacing | PARTIAL | Story chapter order only; quiet events alternate (commit c88d0c9) | quiet exploration quests between games |
| Rubber-banding | N/A | none | — |
| Risk vs reward | PARTIAL | market bids only (ui/market.ts:30, 88) | optional challenge wagers |
| Meaningful choice | HAVE | story/quests/kit.ts:57, branches.ts | choices visible in the world |
| Player agency | HAVE | dorm decorating, branches | — |
| Player expression | HAVE | creator, avatar items, bike colour | — |
| Sandbox / toybox | HAVE | glider / mantle / slide on by default in Open World (moves/gorge.ts:20, 62, A8), still banned in Story (gorge.ts:21) | unlock in Story as a reward |
| Environmental storytelling | PARTIAL | 40 plaques, music room (unchanged) | chapter-specific props on campus |
| Ambient life | HAVE | world/life/pedestrians.ts, traffic.ts, wildlife.ts | crowd reacts to player |
| POI density | PARTIAL | 16 games, 40 plaques, 100 IDs + 4 secrets (ui/discovery.ts:17-24) over ~2 km | fill gorge trails and North |
| Weenies / landmarks | HAVE | real campus, tower bells panned | light McGraw at night |
| Golden path | HAVE | Story Travel only to places you've walked to (story/reach.ts:14, story/engine.ts:970-994), the first trip is on foot / scooter (engine.ts:254 text); QA story_travel.cjs | — |
| Breadcrumbing | HAVE | route via the bridges: ui/route.ts:1-11, dashed gold minimap line ui/minimap.ts:317-320, pin at the next bridge end ui/waypoint.ts:173; `?straight`; QA routes.cjs | — |
| Onboarding / FTUE | HAVE | ui/onboarding.ts, story/quests/tutorial.ts:48 (UI-chore steps cut, A10) | — |
| Teach by doing | HAVE | tutorial.ts:28 | teach scooter/glide by doing |
| Diegetic UI | PARTIAL | phone is an overlay | — (no recommendation; leave) |
| Social presence | HAVE | minimap.ts:288, challenges | traces of others at venues |
| Collections / completionism | HAVE | badges, ID set bonuses | per-area progress on the map |
| Daily rhythm | HAVE | audio/places.ts:62 meal rush, hour bells | hour-specific events |
| Photo mode | HAVE | ui/photomode.ts + camera/photocam.ts: HUD off, free camera (drag orbit, move keys / Q E, wheel; touch: drag, two fingers, pinch) within 25 m (7 m indoors), clipped out of buildings / ground; ui/photo.ts sheet (QA photo_jump.cjs) | — |
| Replayability | HAVE | kit.ts:62-72 variants | — |

## Interface

| term | status | evidence | opportunity |
|---|---|---|---|
| Progressive disclosure | HAVE | ui/landing.ts:98-127, story/lock.ts | — |
| Information scent | HAVE | phone 5 tabs | — |
| Visual hierarchy | PARTIAL | hud.ts toast declutter (hud.ts:181-189), ui/clear.ts placement; still needs a playtest | blur-test on a phone |
| Gestalt principles | HAVE | waypoint matches beacon | — |
| Fitts's law | HAVE | phone.css 44-48 px targets | check HUD buttons on touch |
| Hick's law | HAVE | 5 phone tabs, 5 settings tabs | — |
| Recognition over recall | HAVE | onboarding control chips | show glide/slide keys when usable |
| Consistency / standards | HAVE | gold = goal everywhere | — |
| Mental model | HAVE (bug fixed) | Story text now says Go there is off and Travel goes only where you've been (story/engine.ts:254, 970-994; commit 3855e2b); QA story_clarity.cjs | — |
| Wayfinding | HAVE | route-aware guide over the gorge bridges (ui/route.ts:1-11, waypoint.ts:15, 173, minimap.ts:317-320); `?straight`; QA routes.cjs, destinations.cjs | — |
| Minimap / compass | HAVE | ui/minimap.ts | optional compass strip |
| Waypoints / markers | HAVE | ui/waypoint.ts:45-80 | draw the route segment |
| Contextual prompts | HAVE | ui/prompt_gate.ts | — |
| Focus states / controller nav | PARTIAL | focus-visible in 4 files (styles.css, ui/nav.css, story/story.css, events/trivia.ts:56); no gamepad (no getGamepads anywhere) | basic gamepad mapping |
| Legibility | HAVE | 12 px phone floor (`--fs-min`) and `--ts` scale in styles.css:3-13; Settings → Text size ui/textsize.ts:7-15, ui/settings.ts:146; QA textsize.cjs | — |
| Safe area / overscan | HAVE | env(safe-area-inset-*) in 13 files | — |
| Accessibility | HAVE | remap ui/settings.ts, reduced motion, text size (ui/textsize.ts), colour-blind marker shapes (ui/minimap.ts:282-289), invert look, captions for haunted scares (haunted_fx.ts:22) | no captions for world sounds |
| Localization | MISSING | hard-coded English (no i18n anywhere) | low priority |

## Audio

| term | status | evidence | opportunity |
|---|---|---|---|
| Spatial audio / HRTF | PARTIAL | StereoPanner beds / voices / bells audio/ambient.ts:47-48, 167, 176-181; HRTF only audio/haunt.ts:115 | HRTF for falls and bells |
| Occlusion | PARTIAL | indoor low-pass per bed audio/ambient.ts:69-74, tower muffled indoors ambient.ts:276 | muffle falls behind buildings/gorge walls |
| Reverb zones | PARTIAL | bell echo (delay) audio/ambient.ts:165-170; a convolver only inside the chimes minigame (activities/games/chimes.ts:60) | short reverb in gorges, tunnels, halls |
| Doppler | MISSING | traffic is still silent (no audio in world/life/traffic.ts) | car/TCAT pass-bys |
| Ambience beds | PARTIAL | wind and crowd at 0 on owner request (audio/ambient.ts:68, 94-95); rain, falls, crickets beds; speed air rush feel/rush.ts (A11) | near-field leaves/creek bed — owner disliked the synthetic beds, so only with recorded audio |
| Randomized variation | HAVE | ambient.ts:289-294 | — |
| Audio LOD | PARTIAL | audio/places.ts, pooled voices ambient.ts:175-176 | recommendation was "n/a at current counts": treat as N/A |
| Adaptive / dynamic music | HAVE | light stingers for step / quest / medal / discovery / glide (audio/stingers.ts:1-17), Settings → Music cues ui/settings.ts:145, `?nomusic`; no music bed by owner choice | — |
| Sound priority / voice limiting | HAVE | one shared AudioContext audio/context.ts:1-25 (`audioStats.made` ≤ 1); voice pools ambient.ts:175 (dev/game-swim_test.ts still makes its own, dev only) | — |

## Multiplayer

| term | status | evidence | opportunity |
|---|---|---|---|
| Client-side prediction | HAVE | net.ts:182-190 | — |
| Server reconciliation | HAVE | own corrections blended over 150 ms, snap past 6 m: net.ts:14-15, 365-380; `?oldnet` | — |
| Rubber-banding | PARTIAL | corrections now blended (net.ts:365-380) and refused tps logged on the server (CampusRoom.ts:108); still not counted in PostHog | count corrections in the perf event |
| Entity interpolation | HAVE | netinterp.ts:1-30 (render 100–250 ms behind, sender clock), net.ts:12; QA two_players.mjs | — |
| Extrapolation / dead reckoning | HAVE | netinterp.ts:11-12, 19-21 (≤ 100 ms while the stream stalls, then eases back) | — |
| Lag compensation / rewind | MISSING | snowball hits use current positions (server/src/snowball.ts) | low priority (Story fights are mostly NPC partners) |
| Rollback netcode | N/A | — | — |
| Authoritative server | PARTIAL (bug fixed) | positions still client-sent but checked: server/src/guard.ts:35-38 `moveOk` (dt clamped to 2 s), 45 `tpOk`, CampusRoom.ts:91, 108; collectibles claimed server-side (0024_collect_server.sql) | — (the cheat path is closed; full server movement not worth it) |
| Tick rate | HAVE | shared/config.ts:14 (20 Hz) | — |
| Snapshot compression / delta encoding | HAVE | Colyseus schema deltas | int16 positions |
| Interest management | HAVE | server/src/interest.ts:1-25 (grid, 160 m enter / 200 m leave, StateView), `GT_INTEREST=0`; interest.test.ts | — |
| Jitter buffer | HAVE | netinterp.ts:10-27 (adaptive 100–250 ms delay, 8-sample ring) | — |
| Clock synchronization | PARTIAL | sender-clock mapping for interpolation (netinterp.ts:7, 64-80); trivia still a single offset sample (events/trivia.ts:165, 173) | RTT ping/pong |
| Input-to-photon latency | MISSING | not measured | measure once on a phone |
| Bandwidth budget | PARTIAL | measured by scripts/qa/net_load.mjs (bytes/s per client, B2); no per-client budget enforced or gated | turn net_load numbers into a CI budget |
| Cheat resistance | HAVE (bug fixed) | tp only to known destinations / nearby (guard.ts:45, CampusRoom.ts:108), dt clamp (guard.ts:37), 5 s quiet after a tp (guard.ts:28), collect() locked (0023) and server-checked collect_for (0024); tests guard.test.ts, collect_e2e.ts | — |

## Systems correctness

| term | status | evidence | opportunity |
|---|---|---|---|
| Liveness | HAVE (bug fixed) | net.ts:74-139 SDK resume then rejoin backoff 1/2/4/8/15 s, `?noreconnect`; server seat hold CampusRoom.ts:210 `allowReconnection(client, 20)`; QA reconnect.cjs in game-checks.yml:31-33 | — |
| Deadlock freedom | HAVE | 0006_cosmetics.sql:128 ordered advisory locks | — |
| Livelock | N/A | — | — |
| Starvation | N/A | token buckets CampusRoom.ts:28 | — |
| Race conditions | PARTIAL | for update + advisory locks; DB tests are sequential (scripts/qa/db/*.sql) | parallel double-pay stress test |
| Linearizability | N/A | — | — |
| Serializability | PARTIAL | row locks; no conflict tests | conflict tests |
| Eventual consistency | N/A | — | — |
| Idempotency | HAVE | on conflict do nothing (0001, 0002) | — |
| Atomicity | HAVE | single-transaction RPCs | — |
| Determinism | PARTIAL | seeded RNG; clipdrive exact clock; jump arc frame-rate exact (player.ts:594-603, QA feel.cjs) | — |
| Fixed timestep | PARTIAL | variable dt capped 50 ms (main.ts:715), 0.2 m substeps (player.ts:37), jump / fall integrated exactly per tick (player.ts:594-603) | fixed step for the player — less needed now the arc is frame-rate exact |
| Floating-point determinism | N/A | no lockstep | — |
| Large-world coordinates | N/A | campus is a few km | — |
| Invariants | PARTIAL | no runtime asserts in client/src; invariants in server props.test.ts (balances never negative, Bux conserved) and QA scripts | dev asserts for NaN position / negative balance |
| Vacuously true | PARTIAL | edges.cjs and ~45 QA checks assert a non-zero count; no shared rule | fail every gate on 0 items checked |

## Testing

| term | status | evidence | opportunity |
|---|---|---|---|
| Fuzzing | HAVE | server/src/fuzz.test.ts (junk payloads into every handler), in ci.yml:25-32 | — |
| Property-based testing | HAVE | server/src/props.test.ts:1-8 (market conservation, challenge caps), in ci.yml | — |
| Golden / snapshot tests | MISSING | screenshots only, no comparison | reference views with tolerance |
| Regression gates | HAVE | .github/workflows/ci.yml (client + server tsc, server tests, tp allowlist, payload budget), fly-server.yml:11-14 `needs: checks`; game-checks.yml browser QA, street-life.yml | — |

## Production and quality

| term | status | evidence | opportunity |
|---|---|---|---|
| Kill switches / feature flags | HAVE | ?q, ?noao, ?noveg, ?edges=0 … | document "off = old output" |
| A/B captures | PARTIAL | scripts/shot.cjs | — |
| Blind review | MISSING | none | optional |
| Reference matching | PARTIAL | scripts/ref_tools.py | — |
| Look development | PARTIAL | client/dev/*.html | — |
| Telemetry / heatmaps | PARTIAL | funnel events (analytics.ts) + per-minute `perf` event (perf.ts:1-3: p50/p95/p99, tier, touch, DPR); no positions / heatmaps | sampled positions for heatmaps |
| Playtesting | MISSING | none in code; still open as owner decision 5 (GAME-IMPROVEMENT-PLAN.md) | silent sessions with students |
| Crash reporting | HAVE | client PostHog exceptions (analytics.ts:27); server uncaughtException / unhandledRejection + restart after 10/min (server/src/index.ts:14-16) | — |
| Bisecting regressions | MISSING | none (gates now exist, so it is possible) | `git bisect run` over the CI checks |
| Visual regression testing | MISSING | none | masked screenshot diffs |

## Performance

| term | status | evidence | opportunity |
|---|---|---|---|
| Frame budget | PARTIAL | one 40 ms p95 over-budget / 22 ms headroom threshold for dyn-res (perf.ts:44); triangle budgets | 33 ms phone / 16.6 ms desktop |
| Frame pacing | PARTIAL | main.ts:75-90 GPU fence | — |
| Percentile frame times | HAVE | perf.ts:1-3, 21 (p50/p95/p99 once a minute to PostHog, `window.__gtPerf` in dev) | read the phone vs desktop numbers |
| Hitches / stutter | HAVE | frames over 50 ms counted per minute (perf.ts:17-21, `over50`); gpuwarm.ts | — |
| CPU-bound vs GPU-bound | PARTIAL | gpuMs from the fence (main.ts:78-83) | show both |
| Bandwidth-bound / fill-rate-bound | HAVE | phones start at DPR ≤ 1.25 (post.ts:27-35), dyn-res down to 0.75 (perf.ts:44), half-res AO | — |
| Draw calls | HAVE | dev/perfstats.ts | — |
| State changes | MISSING | none | low priority |
| Instancing / batching | HAVE | props.ts:165, life/* | — |
| GPU-driven rendering | N/A | WebGL2 | — |
| Indirect draws | N/A | WebGL2 | — |
| LOD | HAVE | buildings.ts:373, veg, avatar hi/lo | lo avatars for distant players |
| HLOD | HAVE | buildings.ts:373 | — |
| Impostors | HAVE | veg/impostor.ts | — |
| Culling | HAVE | per-cell frustum; no occlusion | distance-cull small props on phones |
| Hierarchical Z-buffer | MISSING | none | recommendation was "skip": treat as N/A on WebGL2 |
| Streaming | HAVE | buildings.ts:560-727 | check memory on long walks |
| Asset compression | PARTIAL | gzip + webp; no KTX2 (none in client/src) | KTX2 for phone memory |
| Shader precompilation | HAVE | gpuwarm.ts | — |
| Shader permutations | MISSING | none | low priority |
| Register pressure / occupancy | N/A | — | — |
| Async compute | N/A | — | — |
| Time slicing | HAVE | veg 6 ms budget, buildings slices | — |
| Job system / multithreading | HAVE | nearworker, bindecode, bakeworker, tex workers | — |
| Data-oriented design | PARTIAL | typed buffers | — |
| Memory pools / allocation-free frames | HAVE | Net.tick reuses its Set / visitor (commit 1ac2f30), perf.ts ring buffer (perf.ts:16-19) | — |
| Dynamic resolution | HAVE | perf.ts:7-11, 43-60 + post.ts:32-35; `?nodyn`; QA dynres.cjs | tune thresholds from P0.7 numbers |
| Variable rate shading | N/A | — | — |
| Profiling / GPU timers | PARTIAL | dev/perfstats.ts | per-pass timer queries in dev |
| Overdraw | MISSING | none | check foliage/transparents |
| Thermal throttling | MISSING | none | 20-min phone soak |

## Geometry and detail (brief)

| term | status | evidence | opportunity |
|---|---|---|---|
| Alpha to coverage | HAVE (off) | veg/material.ts:279 off; alphaTest used | — |
| Skinning | HAVE | avatar.ts:17 | — |

## Nature (brief)

| term | status | evidence | opportunity |
|---|---|---|---|
| Foliage translucency | HAVE | veg/material.ts:258 | — |
| Wind animation | HAVE | veg/material.ts | — |
| Tree growth models | HAVE | veg/treegen.ts | — |
| Biome rules | HAVE | real tree data | — |
| Grass blades | MISSING | none | low priority |
| Leaf litter | MISSING | none | low priority |

## Five headline findings (2026-12-08) — all five resolved

1. ~~**Rewards can be claimed from anywhere by a modified client.**~~ Fixed: tp only to known destinations or nearby (server/src/guard.ts:45, CampusRoom.ts:108), move `dt` clamped to 2 s (guard.ts:37), 5 s quiet after a tp (guard.ts:28), collect() locked (0023_lock_collect.sql) and replaced by the server-checked collect_for (0024_collect_server.sql).
2. ~~**Jumps get eaten and Space auto-repeats.**~~ Fixed: coyote time + jump buffer (client/src/player.ts:32, 571-583), `!e.repeat` (player.ts:150).
3. ~~**A dropped connection never comes back.**~~ Fixed: resume then rejoin with backoff (client/src/net.ts:74-139), seat held 20 s (CampusRoom.ts:210), QA reconnect.cjs in CI.
4. ~~**Navigation points in straight lines across gorges, and Story's Travel skips the world.**~~ Fixed: route via the bridges (client/src/ui/route.ts); Travel only to places you've walked to, with honest text (story/engine.ts:254, 970-994).
5. ~~**Nothing is tested before it ships, and the game can't see its own frame rate.**~~ Fixed: ci.yml gates every push and every Fly deploy; game-checks.yml runs the browser QA; p50/p95/p99 per minute (perf.ts), dynamic resolution, server crash logging.

## Totals (re-check 2026-12-25)

| status | 2026-12-08 | 2026-12-25 |
|---|---|---|
| HAVE (of which behind a switch that is off) | 69 (3) | 111 (1) |
| PARTIAL | 66 | 41 |
| MISSING | 35 | 18 |
| N/A for this game | 20 | 20 |
| **total** | **190** | **190** |

(The 2026-12-08 totals table said HAVE 66 / PARTIAL 69; a recount of the rows gives HAVE 69 incl. 3 off / PARTIAL 66.)
Bugs found while auditing: 6, all fixed (input repeat, aim assist through walls, Story mental model, authoritative tp, cheat resistance, liveness).

| section | HAVE | PARTIAL | MISSING | N/A |
|---|---|---|---|---|
| Game feel | 26 | 2 | 2 | 7 |
| Responsiveness | 6 | 3 | 0 | 0 |
| Fun and motivation | 22 | 9 | 0 | 1 |
| Interface | 15 | 2 | 1 | 0 |
| Audio | 3 | 5 | 1 | 0 |
| Multiplayer | 9 | 4 | 2 | 1 |
| Systems correctness | 4 | 6 | 0 | 6 |
| Testing | 3 | 0 | 1 | 0 |
| Production and quality | 2 | 4 | 4 | 0 |
| Performance | 15 | 6 | 5 | 5 |
| Geometry and detail (brief) | 2 (1 off) | 0 | 0 | 0 |
| Nature (brief) | 4 | 0 | 2 | 0 |

## What's really left

The 59 rows still PARTIAL / MISSING, grouped by area and ordered by how much a player would notice. Size: S ≈ a day or less, M ≈ a few days, L ≈ a week or more.

**1. Things a player feels now**
- Camera lead (PARTIAL) — feed the unused `ahead` rig hook (player.ts:73, 745) a speed-scaled value on the scooter / sprint. S
- Input dead zone / response curve (PARTIAL) — squared curve after the 12 % dead zone on the touch stick (player.ts:248). S
- Optimistic UI (PARTIAL) — show the item as "buying…" at once, roll back on RPC error (progress/inventory.ts:82). S
- Doppler (MISSING) — traffic is silent: quiet engine loops with pitch from relative speed for cars / TCAT near the player. M
- Ambience beds (PARTIAL) — only with recorded audio (owner turned the synthetic wind / crowd off): creek / leaves near the gorges. M
- Occlusion (PARTIAL) — low-pass the falls / bells when a building or the gorge wall is between (buildings.segmentHit, as aim assist does). S
- Reverb zones (PARTIAL) — one short convolver send in gorges, tunnels and big halls. M
- Spatial audio / HRTF (PARTIAL) — PannerNode (HRTF) for the falls and the tower bells. S
- Skeleton screens (PARTIAL) — fixed-height placeholders in the market / phone lists so nothing jumps. S

**2. Reasons to keep playing**
- Flow (PARTIAL) — difficulty ramps / a hard tier for the ~11 minigames without one. M
- Variable reward (PARTIAL) — rare cosmetic drops from plaques, secrets or events. M
- Emergence (PARTIAL) — let two events overlap, or tie them to other players nearby (events/director.ts). M
- Difficulty curve / pacing (PARTIAL) — quiet exploration quests between minigame steps in Story. M
- Systemic design (PARTIAL) — snow changes traversal (slower walk, longer scooter stop, sled spots). M
- POI density (PARTIAL) — more secrets / plaques on the gorge trails and North Campus. M
- Environmental storytelling (PARTIAL) — chapter-specific props on campus. M
- Risk vs reward (PARTIAL) — optional Bux wager on a challenge. M

**3. Interface**
- Focus states / controller nav (PARTIAL) — basic gamepad mapping (move / look / jump / interact) plus focus-visible on every button. M
- Visual hierarchy (PARTIAL) — a phone blur test during the playtest. S
- Localization (MISSING) — extract strings; low priority. L

**4. Multiplayer and systems**
- Rubber-banding (PARTIAL) — count server corrections in the per-minute perf event. S
- Clock synchronization (PARTIAL) — RTT ping/pong for trivia timing (events/trivia.ts:165). S
- Bandwidth budget (PARTIAL) — run net_load.mjs in CI with a bytes/s ceiling. S
- Authoritative server (PARTIAL) — fine as is (checked client positions); nothing to do unless cheating shows up. —
- Lag compensation (MISSING) — low priority. M
- Input-to-photon latency (MISSING) — measure once with a phone camera. S
- Invariants (PARTIAL) — dev-build asserts for NaN position / negative balance. S
- Vacuously true (PARTIAL) — one shared QA helper that fails on 0 items checked. S
- Race conditions / Serializability (PARTIAL) — a parallel double-pay / double-buy stress test against the DB. M
- Fixed timestep / Determinism (PARTIAL) — low value now the jump arc is frame-rate exact; only for replays. M

**5. Performance**
- Frame budget (PARTIAL) — per-device budgets (33 ms phone / 16.6 ms desktop) and tune dyn-res from the PostHog p95s. S
- CPU vs GPU bound / Profiling (PARTIAL) — show CPU ms beside gpuMs in perfstats; per-pass timer queries in dev. S
- Thermal throttling (MISSING) — a 20-min phone soak, read the perf events. S
- Asset compression (PARTIAL) — KTX2 textures for phone memory. M
- Overdraw (MISSING) — measure foliage / transparents once. S
- Frame pacing, Data-oriented design (PARTIAL), State changes, Shader permutations (MISSING) — low priority. —

**6. Process**
- Playtesting (MISSING) — 5–10 students, silent observation (owner decision 5); the best next step. S
- Golden / snapshot + Visual regression (MISSING) — masked screenshot diffs of reference views in game-checks.yml. M
- Bisecting regressions (MISSING) — `git bisect run` over the CI gates, documented. S
- Telemetry / heatmaps (PARTIAL) — sampled positions for heatmaps. M
- A/B captures, Reference matching, Look development (PARTIAL), Blind review (MISSING) — image-side, out of this audit's scope. —

**7. Nice-to-have**
- Ragdoll, Grass blades, Leaf litter (MISSING), Progressive enhancement, Diegetic UI (PARTIAL) — low priority. —

**Rows whose recommendation no longer makes sense**
- Fast fall (MISSING) — the recommendation is "skip"; for a campus walker this is N/A.
- Hierarchical Z-buffer (MISSING) — "skip"; not practical on WebGL2: N/A.
- Audio LOD (PARTIAL) — the recommendation is "n/a at current counts": N/A.
- Ambience beds (PARTIAL) — the owner turned the synthetic wind / crowd beds off on purpose; only worth it with recorded audio.
- Authoritative server (PARTIAL) — "see cheat resistance" is done; full server movement isn't worth it for this game.
- Fixed timestep (PARTIAL) — "fixed step for the player" was mainly for the jump; the arc is now frame-rate exact (QA feel.cjs).
- Diegetic UI (PARTIAL) — no recommendation; the phone overlay is a design choice.
- Bike evidence in Camera lead, Momentum preservation and Sound priority — bikes were removed (commit dbd2b67).
- Progressive enhancement (PARTIAL) — "measure GPU at start" matters less now that dynamic resolution adapts at runtime.
