# Backlog (lead-owned, triaged)
P0 = breaks the core loop or looks broken; P1 = clearly below the bar; P2 = polish/breadth.

## Open (audited 2026-11-28 against the code; only items not yet built)

### Performance / loading
- Budget gate: `node scripts/qa/budget.mjs` (after `npx vite build` in client/). Current: 9.1 MB critical path gzip (~3.6 s @ 20 Mbit).
- P1 Verify Vercel serves .bin with compression (sandbox can't reach *.vercel.app). If not: ~13 MB raw (~5.5 s). Fallbacks: delta+brotli
  pre-encode and decode in a worker, or meshopt-encode shells (≈ 3× smaller), or split shells by region and stream.
- P2 Geometry/texture compression: draco/meshopt geometry, KTX2 textures (nothing encoded yet; the budget gate exists).
- P1 Remaining load freezes: tree textures + GPU upload ~1.9 s (trees are deferred and warmed before the reveal, but the upload is still one block);
  first-frame shader compile ~2 s (hidden behind the card). Re-measure the far-building build after the 12 ms slicing.

### Exteriors (Nov 27 visual QA)
- P2 Willard Straight / Baker Tower front-shaded at 14:00 (sun behind) — fine physically; add a 10:00 view to the sheet (`sheet.cjs --hour 10`).
- P2 Specs are text-sourced (no photo viewed) — validate top 20 against photos when an image source is available.

### Phone
- P2 Inbox: mission texts only arrive as 📱 toasts; the Phone has no Inbox tab to re-read them (PLAN §4 listed one).

### Interiors
- P2 Decor pieces are separate draws (~106 in a heavily decorated double) → merge static decor per room.
- P2 Milstein: the "bump" is modelled on the crit-room floor; in reality the crit room sits beneath it.

### Fact integrity
- Rule: trivia uses only facility-record fields (built, architect) + zone/style until verified (gate: `node scripts/qa/places_sources.mjs`).

### Parked (needs Noah)
- Supabase auth/economy live, Fly multiplayer, domain, Resend — see NOAH_TODO.md

## Done (moved out of the open list after the 2026-11-28 audit)
- P0 Core loop polish: first-session onboarding — "First Week" trail (minigame → landmark → scooter / building) with on-screen pin,
  distance + edge arrow, Skip, once per device, never in Story Mode; controls hint (WASD / joystick, E, B, M) that fades per control used;
  nearest minigame marker (Tour Guide) ~130 m from the Arts Quad spawn (client/src/ui/onboarding.ts; QA: `node scripts/qa/onboarding.cjs <base>`).
- P0 QA harness: scripts/qa/games.cjs plays every activity through the runner (and `--world` from world markers / hotspots); scripts/qa/sheet.cjs fixed viewpoints.
- In-flight agent work: activity framework + harness + markers + main.ts wiring; swim_test, chimes, stir_fry, lynah_shootout, slope_sprint,
  slope_sled, tcat_catch; distinct interiors per building with walk tests; architecture QA of top buildings; vegetation (conifers, LOD, cards).
- P1 Run 400 at Barton (activities/games/run_400.ts).
- P1 Phone (client/src/ui/phone.ts): Activities, Missions, Collection, Friends, Wallet, Store, Market, Story, Settings (the map stays on the HUD, M).
- P1 Random events (events/director.ts): goose blockade, lost tourist, free-food alert, bus; plus snowball fight, trivia, Dragon Day.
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
