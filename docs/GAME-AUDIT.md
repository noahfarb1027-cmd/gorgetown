# Gorge Town — game audit

Date 2026-12-08 · commit on `main` after the Haunted House door fix · **read-only, code reading only, no visual claims**.
Scope: playability (Feel, Responsiveness, Fun and motivation, Interface, Audio, Multiplayer, Systems correctness, Testing, Production and quality, Performance, brief Geometry/Nature). The Image sections (light, shadows, materials, reflections, sky/water, camera optics, anti-aliasing) were skipped on purpose this round to save usage; the brief was "better to play".

Status legend: `HAVE` · `HAVE (off)` exists behind a switch that is off · `PARTIAL` · `MISSING` · `N/A`. "+ bug" = defect found while auditing (headline bugs re-checked by opening the cited lines).

<!-- totals -->

## Game feel

| term | status | evidence | opportunity |
|---|---|---|---|
| Coyote time | MISSING | player.ts:508 needs `grounded` that tick | ~100 ms grace off kerbs/steps |
| Jump buffering | MISSING | player.ts:509 clears `jumpPressed` every tick | keep press ~120 ms, fire on landing |
| Input buffering | MISSING + bug | player.ts:132 no `!e.repeat` on jump → held Space auto-repeats (double jump / bike hop) | ignore repeats; one small buffer for jump/interact |
| Hitstop | N/A | no combat; snowball hit = toast (events/snowball.ts:177) | optional 50 ms freeze on snowball hit |
| Impact frame | MISSING | snowball.ts:177 | puff/flash where a snowball lands |
| Screen shake / trauma | PARTIAL | haunted_fx.ts:525, lynah_shootout.ts:562 only | small shake on hard landings/bumps, honours reduced motion |
| Camera lead / look-ahead | PARTIAL | bike/index.ts:442; on foot indoors only (player.ts:644) | slight lead on scooter/sprint |
| Camera damping / smoothing | PARTIAL | player.ts:576-578, 626 (`min(1,dt*9)` lerps) | frame-rate-independent `1-exp` springs |
| Acceleration curves | HAVE | player.ts:501; bike/physics.ts:79-83 | name the tunables |
| Deceleration / friction curves | HAVE | player.ts:501; bike/physics.ts:109-118 | scooter stop (4/s at 20 m/s) is floaty |
| Air control | HAVE | player.ts:501; gorge.ts:226 | — |
| Variable jump height | MISSING | fixed JUMP 5.4 (player.ts:508) | cut vy on release |
| Apex hang / gravity modulation | MISSING | single GRAV 20 (player.ts:27) | ~1.5× gravity falling |
| Fast fall | MISSING | none found | skip |
| Corner correction | N/A | 3D, no ceilings | — |
| Ledge forgiveness | HAVE (off) | gorge.ts:159-197 mantle, gorge mode off by default | small step-up assist for everyone |
| Step-up / step offset | HAVE | buildings.ts:25 STEP 0.5 | — |
| Slope handling | PARTIAL | player.ts:531-533 0.25 m snap | scooter leaves ground on crests; uphill slowdown |
| Animation cancelling | HAVE | avatar.ts landing crouch; a jump pressed late in a mantle is buffered and fires once you stand on top (gorge.ts MANTLE_BUF), an early press is dropped (QA photo_jump.cjs) | — |
| Animation principles | HAVE | landing crouch; take-off anticipation: a ~100 ms crouch layer (clips.ts TAKEOFF_CROUCH, avatar.ts ANTIC_S), purely visual, impulse on the press (QA photo_jump.cjs) | — |
| Squash and stretch | N/A | realistic humans | — |
| Easing curves | HAVE | camera/rigs.ts:62, gorge.ts:146 | — |
| Root motion | N/A | code-driven movement, planted feet | — |
| Motion matching | N/A | 1-D blend tree | — |
| IK / foot planting | HAVE | anim/ik.ts, anim/locomotion.ts | — |
| Procedural animation | HAVE | locomotion.ts, avatar.ts:621, bike/rider.ts | — |
| Ragdoll | MISSING | none found | low priority |
| Juice | PARTIAL | dust player.ts:564, speed FOV player.ts:660 | landing puff, jump whoosh, scooter wind |
| Feedback layering | PARTIAL | bike thud bike/index.ts:567; footsteps on a timer (ambient.ts:244) | jump/land sound; steps from foot plants |
| Haptics / rumble | MISSING | no navigator.vibrate, no gamepad | short vibrate on phones for land/bump/hit |
| Adaptive triggers | N/A | no gamepad | — |
| Aim assist / magnetism | HAVE + bug | snowball.ts:143-156, no line-of-sight check (bends round walls) | add LOS check |
| Input dead zones / response curves | PARTIAL | touch stick 12%/85% (player.ts:225) | squared curve for fine walking |
| Turn rate / sensitivity curves | MISSING | fixed 0.006/0.004 rad/px (player.ts:146) | sensitivity + invert, pointer lock |
| Readability / telegraphing | N/A | no enemies | — |
| Weight / heft | PARTIAL | accel ramps, lean, crouch | land sound + dip + crouch together |
| Momentum preservation | PARTIAL | mantle zeroes vel (gorge.ts:149), dismount zeroes (bike/index.ts:507) | carry speed out |

## Responsiveness

| term | status | evidence | opportunity |
|---|---|---|---|
| Perceived latency | HAVE | local movement; prompt dwell 0.25 s (prompt_gate.ts:22) | ack E presses during dwell |
| Optimistic UI | PARTIAL | purchase waits for RPC (progress/inventory.ts:84) | show pending at once |
| Graceful degradation | PARTIAL | tier chosen once (post.ts:20-25); tier change reloads | runtime pixel-ratio drop |
| Progressive enhancement | PARTIAL | fenceSync check main.ts:62; device heuristic | measure GPU at start |
| Skeleton screens / placeholders | PARTIAL | ui/market.ts:77, "Loading…" ui/phone | fixed-height placeholders |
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
| Flow | PARTIAL | ramps in 8 of 20 games | ramps / hard tier for the rest |
| Emergence | PARTIAL | events/director.ts:9 (one event ~4 min) | overlap events with players |
| Systemic design | PARTIAL | surface audio, gorge rim rule | snow changes traversal |
| Affordance | HAVE | markers.ts:2 rings | show mantle/glide spots |
| Signifiers | HAVE | collectibles.ts:44-75, waypoint.ts | — |
| Discoverability / secrets | PARTIAL | 4 hidden of 100 IDs | gorge/tunnel/rooftop secrets |
| Variable reward | PARTIAL | fixed payout formulas wallet.ts:9-20 | rare drops from plaques/events |
| Intrinsic vs extrinsic | PARTIAL | per-hour caps wallet.ts:9 | traversal toys rewarding without Bux |
| Mastery curve | HAVE | runner.ts:350, 512 (PB, leaderboard) | bronze/silver/gold medals |
| Difficulty curve / pacing | PARTIAL | Story chapter order only | quiet exploration quests between games |
| Rubber-banding | N/A | none | — |
| Risk vs reward | PARTIAL | market bids only (ui/market.ts:175) | optional challenge wagers |
| Meaningful choice | HAVE | story/quests/kit.ts:57, branches.ts | choices visible in the world |
| Player agency | HAVE | dorm decorating, branches | — |
| Player expression | HAVE | creator, avatar items, bike colour | — |
| Sandbox / toybox | HAVE (off) | gorge.ts:20-22 glider/mantle/slide off by default, banned in Story | glider on in Open World; unlock in Story |
| Environmental storytelling | PARTIAL | 40 plaques, music room | chapter-specific props on campus |
| Ambient life | HAVE | world/life/pedestrians.ts, traffic.ts, wildlife.ts | crowd reacts to player |
| POI density | PARTIAL | 16 games, 40 plaques, 100 IDs over ~2 km | fill gorge trails and North |
| Weenies / landmarks | HAVE | real campus, tower bells panned | light McGraw at night |
| Golden path | PARTIAL | Story tracker Travel teleports (story/engine.ts:240, extras.ts:60) | make the walk worthwhile |
| Breadcrumbing | PARTIAL | beam + arrow only (ui/waypoint.ts:17-43) | trail over the bridges |
| Onboarding / FTUE | HAVE | ui/onboarding.ts, quests/tutorial.ts:25-40 | cut UI-chore steps |
| Teach by doing | HAVE | tutorial.ts:28 | teach scooter/glide by doing |
| Diegetic UI | PARTIAL | phone is an overlay | — |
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
| Visual hierarchy | PARTIAL | hud.ts:19, 198 (needs a playtest) | blur-test on a phone |
| Gestalt principles | HAVE | waypoint matches beacon | — |
| Fitts's law | HAVE | phone.css 44-48 px targets | check HUD buttons on touch |
| Hick's law | HAVE | 5 phone tabs, 5 settings tabs | — |
| Recognition over recall | HAVE | onboarding control chips | show glide/slide keys when usable |
| Consistency / standards | HAVE | gold = goal everywhere | — |
| Mental model | PARTIAL + bug | engine.ts:240 says "no map teleports" in Story, but Travel teleports | make each mode's rules explicit |
| Wayfinding | PARTIAL | straight-line distance/bearing (ui/panels.ts:68-80); gorges block lines | route via the right bridge |
| Minimap / compass | HAVE | ui/minimap.ts | optional compass strip |
| Waypoints / markers | HAVE | ui/waypoint.ts:45-80 | draw the route segment |
| Contextual prompts | HAVE | ui/prompt_gate.ts | — |
| Focus states / controller nav | PARTIAL | focus-visible in 3 CSS files; no gamepad | basic gamepad mapping |
| Legibility | PARTIAL | 9-11 px fonts: styles.css (17), story.css (13) | 12-13 px floor on phones, text size setting |
| Safe area / overscan | HAVE | env(safe-area-inset-*) in 13 files | — |
| Accessibility | PARTIAL | remap ui/settings.ts:137, reduced motion; no colour-blind or text scale | colour-blind shapes, text size |
| Localization | MISSING | hard-coded English | low priority |

## Audio

| term | status | evidence | opportunity |
|---|---|---|---|
| Spatial audio / HRTF | PARTIAL | StereoPanner ambient.ts:62; HRTF only audio/haunt.ts:116 | HRTF for falls and bells |
| Occlusion | PARTIAL | indoor low-pass ambient.ts:271 | muffle falls behind buildings/gorge walls |
| Reverb zones | PARTIAL | bell echo ambient.ts:169 | short reverb in gorges, tunnels, halls |
| Doppler | MISSING | traffic is silent | car/TCAT pass-bys |
| Ambience beds | PARTIAL | wind and crowd at 0 on purpose (ambient.ts:67, 93) | near-field leaves/creek bed |
| Randomized variation | HAVE | ambient.ts:289-294 | — |
| Audio LOD | PARTIAL | places.ts:32, voice pools | n/a at current counts |
| Adaptive / dynamic music | MISSING | none | light stingers (quest done, glide, night) |
| Sound priority / voice limiting | PARTIAL | pools ambient.ts:279; 4 separate AudioContexts (ambient, activities/sfx, bike/sfx, haunt) | share one context (iOS limits) |

## Multiplayer

| term | status | evidence | opportunity |
|---|---|---|---|
| Client-side prediction | HAVE | net.ts:182-190 | — |
| Server reconciliation | PARTIAL | net.ts:57 instant snap on `correct` | smooth over ~150 ms |
| Rubber-banding | PARTIAL | CampusRoom.ts:67-70, not counted | count corrections in PostHog |
| Entity interpolation | PARTIAL | net.ts:205-213 ease to newest sample | ~100 ms snapshot buffer |
| Extrapolation / dead reckoning | MISSING | none found | cover late packets in races/tag |
| Lag compensation / rewind | MISSING | snowball.ts:81 current positions | low priority |
| Rollback netcode | N/A | — | — |
| Authoritative server | PARTIAL + bug | CampusRoom.ts:59-91 client positions; `tp` accepted to any point | see cheat resistance |
| Tick rate | HAVE | shared/config.ts:14 (20 Hz) | — |
| Snapshot compression / delta encoding | HAVE | Colyseus schema deltas | int16 positions |
| Interest management | MISSING | one room of 150, everyone gets everyone | nearby-only via StateView/grid |
| Jitter buffer | MISSING | none | comes with interpolation |
| Clock synchronization | PARTIAL | single offset sample (trivia.ts:162) | RTT ping/pong |
| Input-to-photon latency | MISSING | not measured | measure once on a phone |
| Bandwidth budget | MISSING | none | per-client budget |
| Cheat resistance | PARTIAL + bug | `tp` to any point (CampusRoom.ts:76-91) feeds collect()'s 30 m check (0002_world.sql:38-40); speed check `dt` grows unbounded after idle (CampusRoom.ts:65) and origin is exempt | validate tp, clamp dt, refuse collect just after tp |

## Systems correctness

| term | status | evidence | opportunity |
|---|---|---|---|
| Liveness | PARTIAL + bug | net.ts:67 `onLeave` sets room null forever; no reconnect; online count goes stale | reconnect with backoff + allowReconnection |
| Deadlock freedom | HAVE | 0006_cosmetics.sql:128 ordered advisory locks | — |
| Livelock | N/A | — | — |
| Starvation | N/A | token buckets CampusRoom.ts:28 | — |
| Race conditions | PARTIAL | for update + advisory locks | parallel double-pay stress test |
| Linearizability | N/A | — | — |
| Serializability | PARTIAL | row locks | conflict tests |
| Eventual consistency | N/A | — | — |
| Idempotency | HAVE | on conflict do nothing (0001, 0002) | — |
| Atomicity | HAVE | single-transaction RPCs | — |
| Determinism | PARTIAL | seeded RNG; clipdrive exact clock | — |
| Fixed timestep | PARTIAL | variable dt capped 50 ms (main.ts:666); bike 1/90 s substeps | fixed step for the player |
| Floating-point determinism | N/A | no lockstep | — |
| Large-world coordinates | N/A | campus is a few km | — |
| Invariants | PARTIAL | no asserts; checks live in QA scripts | dev asserts for NaN/negative balance |
| Vacuously true | PARTIAL | edges.cjs reports counts; most gates don't | fail on 0 items checked |

## Testing

| term | status | evidence | opportunity |
|---|---|---|---|
| Fuzzing | MISSING | none | junk payloads into server handlers |
| Property-based testing | MISSING | fixed cases only | market matcher, challenge caps |
| Golden / snapshot tests | MISSING | screenshots, no comparison | reference views with tolerance |
| Regression gates | PARTIAL | budget.mjs exists; no workflow runs any test; fly-server.yml deploys untested | tsc + tests + budget before deploy |

## Production and quality

| term | status | evidence | opportunity |
|---|---|---|---|
| Kill switches / feature flags | HAVE | ?q, ?noao, ?noveg, ?edges=0 … | document "off = old output" |
| A/B captures | PARTIAL | scripts/shot.cjs | — |
| Blind review | MISSING | none | optional |
| Reference matching | PARTIAL | scripts/ref_tools.py | — |
| Look development | PARTIAL | client/dev/*.html | — |
| Telemetry / heatmaps | PARTIAL | analytics.ts:17 funnel only | fps + device tier + positions |
| Playtesting | MISSING | none in code | silent sessions with students |
| Crash reporting | PARTIAL | client PostHog exceptions (analytics.ts:21); server has none | server uncaught handlers |
| Bisecting regressions | MISSING | none | after gates exist |
| Visual regression testing | MISSING | none | masked screenshot diffs |

## Performance

| term | status | evidence | opportunity |
|---|---|---|---|
| Frame budget | PARTIAL | triangle budgets only | 33 ms phone / 16.6 ms desktop |
| Frame pacing | PARTIAL | main.ts:60-80 GPU fence | — |
| Percentile frame times | MISSING | none | p50/p99 in dev overlay + PostHog |
| Hitches / stutter | PARTIAL | gpuwarm.ts; nothing counted | count >2× budget frames |
| CPU-bound vs GPU-bound | PARTIAL | gpuMs from fence | show both |
| Bandwidth-bound / fill-rate-bound | PARTIAL | DPR cap post.ts:29, half-res AO | phones DPR ~1.25 |
| Draw calls | HAVE | dev/perfstats.ts | — |
| State changes | MISSING | none | low priority |
| Instancing / batching | HAVE | props.ts:165, life/* | — |
| GPU-driven rendering | N/A | WebGL2 | — |
| Indirect draws | N/A | WebGL2 | — |
| LOD | HAVE | buildings.ts:373, veg, avatar hi/lo | lo avatars for distant players |
| HLOD | HAVE | buildings.ts:373 | — |
| Impostors | HAVE | veg/impostor.ts | — |
| Culling | HAVE | per-cell frustum; no occlusion | distance-cull small props on phones |
| Hierarchical Z-buffer | MISSING | none | skip |
| Streaming | HAVE | buildings.ts:560-727 | check memory on long walks |
| Asset compression | PARTIAL | gzip + webp; no KTX2 | KTX2 for phone memory |
| Shader precompilation | HAVE | gpuwarm.ts | — |
| Shader permutations | MISSING | none | low priority |
| Register pressure / occupancy | N/A | — | — |
| Async compute | N/A | — | — |
| Time slicing | HAVE | veg 6 ms budget, buildings slices | — |
| Job system / multithreading | HAVE | nearworker, bindecode, bakeworker, tex workers | — |
| Data-oriented design | PARTIAL | typed buffers | — |
| Memory pools / allocation-free frames | PARTIAL | net.ts:194, 203 allocate per frame | reuse |
| Dynamic resolution | MISSING | tier fixed at start | lower DPR when p95 stays over budget |
| Variable rate shading | N/A | — | — |
| Profiling / GPU timers | PARTIAL | perfstats.ts | per-pass timer queries in dev |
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

## Five headline findings

1. **Rewards can be claimed from anywhere by a modified client.** The server accepts a `tp` to any point (server/src/CampusRoom.ts:76-91) and `collect()` trusts that stored position for its 30 m check (supabase/migrations/0002_world.sql:38-40). The speed check's `dt` also grows without limit after idling (CampusRoom.ts:65). Verified.
2. **Jumps get eaten and Space auto-repeats.** Jump needs `grounded` on that exact tick and presses are cleared each tick (client/src/player.ts:508-509); the jump key has no `!e.repeat` guard (player.ts:132), so holding Space re-fires hops. Verified.
3. **A dropped connection never comes back.** `onLeave` nulls the room with no retry (client/src/net.ts:67); multiplayer, challenges and the live count silently stop for that player until reload. Verified.
4. **Navigation points in straight lines across gorges, and Story's Travel skips the world.** Waypoints/minimap use bearings (ui/waypoint.ts:59-80); the gorges block most lines. Travel teleports in Story although its own text says Story has no map teleports (story/engine.ts:240).
5. **Nothing is tested before it ships, and the game can't see its own frame rate.** fly-server.yml deploys on push with no tsc/tests; no client CI; no p50/p99 frame times, no dynamic resolution, no server crash reporting.

## Totals

| status | terms |
|---|---|
| HAVE (of which 3 behind a switch that is off) | 66 |
| PARTIAL | 69 |
| MISSING | 35 |
| N/A for this game | 20 |
| **total** | **190** |

Bugs found while auditing: 6.

| section | HAVE | PARTIAL | MISSING | N/A |
|---|---|---|---|---|
| Game feel | 9 | 11 | 10 | 7 |
| Responsiveness | 5 | 4 | 0 | 0 |
| Fun and motivation | 17 | 14 | 0 | 1 |
| Interface | 11 | 6 | 1 | 0 |
| Audio | 1 | 6 | 2 | 0 |
| Multiplayer | 3 | 6 | 6 | 1 |
| Systems correctness | 3 | 7 | 0 | 6 |
| Testing | 0 | 1 | 3 | 0 |
| Production and quality | 1 | 5 | 4 | 0 |
| Performance | 10 | 9 | 7 | 5 |
| Geometry and detail (brief) | 2 | 0 | 0 | 0 |
| Nature (brief) | 4 | 0 | 2 | 0 |
