# Backlog (lead-owned, triaged)
P0 = breaks the core loop or looks broken; P1 = clearly below the bar; P2 = polish/breadth.

## In flight (agents)
- Activity framework + harness + markers + main.ts wiring
- Games: swim_test, chimes · stir_fry, lynah_shootout · slope_sprint, slope_sled, tcat_catch
- Interiors: distinct per building, real scale, solid furniture + walk-test
- Architecture QA of top-20 buildings + feature colliders
- Vegetation: conifer cards, LOD pop, backlit trunks

## Next (lead, in order)
- P0 QA harness: scripts/qa/activities.cjs (bot plays every activity via harness + in-world), scripts/qa/sheet.cjs (fixed viewpoints)
- P0 Core loop polish: first-session onboarding (3 activities in 5 minutes — markers near spawn, "First Week" toast trail)
- P1 Run 400 at Barton (hotspot exists; no game yet) — spec + build
- P1 Phone (PLAN §4): map, missions, wallet, friends, inbox — the HUD has map/place; add Phone sheet
- P1 Random events (lost tourist, goose blockade, free-food alert) — event system + 3 events
- P1 Collectibles: 100 lost student IDs + historical plaques with real facts
- P1 Rank system (Prefrosh → Legend) from Bux/activities
- P2 More activities from PLAN §5 (Prelim at Barton trivia, Dairy Bar Scoop, Fish Toss, Field Goal w/ live wind, Fuertes stargazing w/ real sky)
- P2 Avatar creator (hoodie colours, Goose, jersey #)
- P2 Intro fly-in (needs Google Map Tiles key → spec, park; build fallback fly-in over our own world)
- Done (P2 Audio): footsteps by surface (ground SDF classes, snow, interior floor materials), ambient beds by place and time (wind, rain, birds, summer-night crickets, gorge falls, crowd at Ho Plaza / the Straight / dining halls), McGraw Tower strikes the real hour after a short change, UI blips, volume in Phone → Settings. All procedural WebAudio (client/src/audio/), no audio files. QA: `node scripts/qa/audio.cjs <game> <vite dev>`.
- P2 Perf: draco/meshopt geometry, KTX2, per-build budget gate

## Performance
- Budget gate: `node scripts/qa/budget.mjs` (after `npx vite build` in client/). Current: 9.1 MB critical path gzip (~3.6 s @ 20 Mbit).
- P1 Verify Vercel serves .bin with compression (sandbox can't reach *.vercel.app). If not: ~13 MB raw (~5.5 s). Fallbacks: delta+brotli
  pre-encode and decode in a worker, or meshopt-encode shells (≈ 3× smaller), or split shells by region and stream.
- P2 Load trees.bin after first frame (vegetation can pop in) → −1 MB critical.

## Fact integrity
- ~~P1 Fact-check places.json blurbs/use/architect fields flagged "memory"/"campus lore" in sources before shipping place cards + trivia~~ done 2026-11-28 (docs/FACTCHECK.md; gate: `node scripts/qa/places_sources.mjs`)
  (e.g. Lyon Hall "Quill and Dagger tower rooms", architects added from memory: Gwathmey Siegel, Meier, Franzen, Gruzen Samton, ikon.5, Obata).
  Rule: trivia uses only facility-record fields (built, architect) + zone/style until verified.

## Parked (needs Noah)
- Supabase auth/economy live, Fly multiplayer, domain, Resend — see NOAH_TODO.md

## From the Nov 27 visual QA (sheet at 14:00 / 16:00 / 22:00)
- P2 Night: curtain-wall glass (Uris Hall 2087) lights as one pane → whole facade glows; give curtain walls per-mullion window ids.
- P2 Johnson Museum: upper bridge should cantilever past the south pier; split core into two slabs; slot windows.
- P2 Sage Hall 1998 wing: purple brick, glass atrium, steep gables; conservatory instead of colonnade.
- P2 Willard Straight / Baker Tower front-shaded at 14:00 (sun behind) — fine physically; consider a sheet view at 10:00.
- P2 Far LOD doesn't show rose windows / tracery / arches / monitors.
- P2 Decor pieces are separate draws (~106 in a heavily decorated double) → merge static decor per room.
- P2 Atrium upper galleries have no stair; Lincoln Hall reads as a generic music building.

## Interiors (after real-life spec passes, Nov 27)
- Done in pass 4 (int6): 2707 floating notice sheets (negative-seed RNG in `board`; same fix in `plant`/`labBench`); ADW cruciform
  plan (arms, arm balconies, crosswalks, scroll corbels, bell + map cabinet); WSH lobby ironwork (gates, fanlight, window grilles,
  strap hinges, lanterns); Statler Beck Center stacked atria (Tsai 2-storey → Park 3-storey, gallery rings, glass roof); Morrison
  two-level food hall (mezzanine, stair, glass private dining room); Sage Hall "white rectangles" were the spec's glass-brick floor
  inserts drawn as bare emissive squares under the café tables → steel-framed glass-block panels down the main walk; Sage Chapel
  seats a congregation (bake tess 1.1 frees ~9k tris); McGraw stair/cabin walk flags (stand gap, first-flight back); entrance
  signatures for Riley-Robb, Clara Dickson, Savage (entrysig.ts) and a salon vista + lights for A.D. White House; pendants pool light
  (`down` in the bake), night bounce 0.8×.
- P2 Olin Hall 2024 still uses the generic corridor entrance (Savage now has its own signature).
- P2 Statler: only the Park atrium's first gallery ring is reachable (no stair to the second ring).
- P2 Gates frit reads pale orange after tone mapping; Sibley's suspended pod only visible looking up; Mui Ho deck undersides heavy.
- P2 Milstein: the "bump" is modelled on the crit-room floor; in reality the crit room sits beneath it.
- P2 Specs are text-sourced (no photo viewed) — validate top 20 against photos when an image source is available.

## Loading (from the movement/loading pass)
- P1 Remaining load freezes: far-building build ~3.5 s in one go (buildings.ts/arch) → chunk with yields or a worker; tree textures + GPU upload ~1.9 s → defer until "Campus ready"; first-frame shader compile ~2 s (now hidden behind the card).
- P2 First building entry shows a dark veil while the room bakes (~2 s on software GL) → pre-bake the nearest building's interior in idle time.
- P2 Doors are detected only for near-LOD buildings; scooter arriving early can't auto-enter (E works).

- WARNING: client/public/campus/styles.json has hand edits not in data/styles/* — do not re-run scripts/merge_styles.mjs until they are back-ported.
- Interior NPCs (interiors/kit/life.ts) still use old blocky bodies — port to avatar_rig.
- Sit step-detection false positives on plinth/terrain edges (e.g. beside Willard Straight).
- Default lobby furnishing puts a display case right in front of the entry door (Morrill etc.).
- Research interiors: Human Ecology 1011, Fischell 2603C, Savage 2032, Biotech 1018, Cornell Health 2704, Atkinson 1037 (Firecrawl credits refresh ~17h).
- Uris Library 1982 underground reading-room glass band; Duffield stacks; Tjaden steep front mansard (mansard feature broke the wall).
- P2 Interior signature tweaks (from ext5): Gates frit too pale after tone mapping (signature.ts ORANGE → ~#d8561a, glow ~[1.1,0.38,0.08]); Sibley domehub pod too high (shells.ts, lower to ~3.2 m + rim band); Mui Ho deck undersides heavy (signature.ts MUIHO: ~0.12 m plate, slimmer beam, light underside).
