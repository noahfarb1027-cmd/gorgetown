# Backlog (lead-owned, triaged)
P0 = breaks the core loop or looks broken; P1 = clearly below the bar; P2 = polish/breadth.

## Open (audited 2026-11-28 against the code; only items not yet built)

### Performance / loading
- Budget gate: `node scripts/qa/budget.mjs` (after `npx vite build` in client/; counts bytes on the wire: .bin/images as
  stored, JSON/JS/CSS gzipped). Current: 6.4 MB critical path (~2.6 s @ 20 Mbit); was 13.3 MB on the wire before the
  pre-compressed buffers (8.1 MB by the old all-gzip count). Now 5.7 MB (~2.3 s): buildings2.enc.bin, see Done.
- P1 First-frame shader compile ~2 s (hidden behind the card). Re-measure the far-building build after the 12 ms slicing.
- P2 backdrop/ortho.jpg (4 MB aerial, deferred) and itex/*.jpg are still JPEG; a WebP/KTX2 pass would be lossy (needs a
  visual sign-off).

### Exteriors (Nov 27 visual QA)
- P2 Willard Straight / Baker Tower front-shaded at 14:00 (sun behind) — fine physically; add a 10:00 view to the sheet (`sheet.cjs --hour 10`).
- P2 Specs are text-sourced (no photo viewed) — validate top 20 against photos when an image source is available.

### Phone

### Interiors
- P2 Decor pieces are separate draws (~106 in a heavily decorated double) → merge static decor per room.

### Fact integrity
- Rule: trivia uses only facility-record fields (built, architect) + zone/style until verified (gate: `node scripts/qa/places_sources.mjs`).

### Parked (needs Noah)
- Supabase auth/economy live, Fly multiplayer, domain, Resend — see NOAH_TODO.md

## Done (moved out of the open list after the 2026-11-28 audit)
- P2 Load waterfall: every critical campus file (terrain, buildings, shells, ground manifest + far map, styles/places/
  props/collectibles JSON) is requested at once when the bundle starts (world/prefetch.ts via earlyload.ts, the first
  import of main.ts); each is downloaded once (props.json was fetched twice). Not `<link rel=preload>`: at 20 Mbit the
  preloads shared the link with the game bundle (bundle start 0.64 s → 1.85 s, no earlier world). buildings2.json →
  buildings2.enc.bin (BLD1, lossless, 1279 → 546 KB on the wire). The 4096² backdrop aerial uploads in 256-row bands,
  one per frame (uploadBitmapSliced, texload.ts): longest upload call ~35 ms (one) / 2–3 ms typical, was one ~145 ms.
- P1 Vercel compression: Vercel compresses only allowlisted MIME types; .bin is application/octet-stream (not on it), so
  the buffers went out raw (~8.3 MB critical). Now pre-compressed `*.enc.bin` (gzip inside, decoded in a worker;
  docs/WORLD_FORMAT.md "Delivery encodings"), deploy-client.sh pins their Content-Type and refuses an uncompressed one.
- P2 Geometry/texture compression: shells (vertex dedupe + delta, 6.8 MB → 1.75 MB), terrain (2-D predictor, 1.5 MB →
  0.72 MB), trees/backdrop gzip, lossless WebP ground tiles + far map (−40 %), landing backdrops WebP (−30 %). Lossless
  vs the packed files (self-checked by scripts/encode_campus.mjs); fallback to packed/raw with `?enc=0`.
- P1 Tree texture upload: atlas + bark painted in the texture worker, atlas uploaded one atlas row per frame (GPU
  drained between) and mipmapped on the GPU last (2048² upload: one 25 ms call → 4 × <1 ms).
- P0 Core loop polish: first-session onboarding — "First Week" trail (minigame → landmark → scooter / building) with on-screen pin,
  distance + edge arrow, Skip, once per device, never in Story Mode; controls hint (WASD / joystick, E, B, M) that fades per control used;
  nearest minigame marker (Tour Guide) ~130 m from the Arts Quad spawn (client/src/ui/onboarding.ts; QA: `node scripts/qa/onboarding.cjs <base>`).
- P0 QA harness: scripts/qa/games.cjs plays every activity through the runner (and `--world` from world markers / hotspots); scripts/qa/sheet.cjs fixed viewpoints.
- In-flight agent work: activity framework + harness + markers + main.ts wiring; swim_test, chimes, stir_fry, lynah_shootout, slope_sprint,
  slope_sled, tcat_catch; distinct interiors per building with walk tests; architecture QA of top buildings; vegetation (conifers, LOD, cards).
- P1 Run 400 at Barton (activities/games/run_400.ts).
- P1 Phone (client/src/ui/phone.ts): Activities, Missions, Collection, Friends, Wallet, Store, Market, Story, Settings (the map stays on the HUD, M).
- P1 Random events (events/director.ts): lost tourist, free-food alert, bus (goose blockade retired); plus snowball fight, trivia, Dragon Day.
- P1 Collectibles: lost student IDs + historical plaques (world/collectibles.ts, collectibles.json).
- P1 Rank system Prefrosh → Legend (progress/progress.ts).
- P2 More activities: Prelim at Barton, Dairy Bar Scoop, Fish Toss, Field Goal w/ live wind, Fuertes Stargazing, plus Shelver, Tour Guide, Dragon Build (16 total).
- P2 Avatar creator (ui/creator.ts: hoodie colours, puffer "Goose", items) on the shared avatar rig (avatar_rig.ts).
- P2 Intro fly-in fallback over our own world (intro.ts).
- P2 Audio: footsteps by surface, ambient beds by place and time, McGraw Tower hourly strikes, UI blips, volume in Phone → Settings (client/src/audio/; QA `scripts/qa/audio.cjs`).
- P1 Fact-check places.json blurbs (docs/FACTCHECK.md; gate `node scripts/qa/places_sources.mjs`).
- P2 Load trees.bin after first frame (deferred vegetation, warmed before the reveal); far LOD built in 12 ms slices.
- P2 First building entry dark veil → interiors prewarmed near doors (bake + GPU warm in idle time).
- P2 Doors on far-LOD buildings: stand-in doors so the scooter can auto-enter.
- Exteriors ext5: Uris Hall curtain-wall bays light individually; Johnson Museum cantilever + two slabs + slot windows; Sage Hall 1998 wing;
  far-LOD arched/paired windows and arcades; Uris Library reading-room glass band; Duffield exhaust stacks; Tjaden mansard with dormers.
- Interiors: atrium galleries with stairs (Statler second ring, Klarman, Duffield, generic atria); Lincoln Hall rehearsal hall + gamelan room;
  Olin Hall Art Moderne entrance; Gates frit stays orange, Sibley pod lowered, slimmer Mui Ho decks; pass 4 (int6) fixes.
- Interior NPCs on the shared avatar rig (interiors/kit/life.ts); sit step false positives fixed (real stair treads only);
  3 m clear zone at every entry door (no display case in front of the lobby door).
- Research interiors: specs exist for Human Ecology 1011, Fischell 2603C, Savage 2032, Biotech 1018, Cornell Health 2704, Atkinson 1037 (data/interiors/).

- WARNING: client/public/campus/styles.json has hand edits not in data/styles/* — do not re-run scripts/merge_styles.mjs until they are back-ported.
