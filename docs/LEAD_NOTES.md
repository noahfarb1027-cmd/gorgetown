# Lead integration notes (v2 visual rebuild)

Goal (Noah, verbatim intent): buildings must look like the actual buildings and be instantly recognisable; ground is real
(paths/roads, not just grass); you can go inside buildings; style like the Justine Moore Louvre tweet
(https://x.com/venturetwins/status/2123609687484698714 — frames in /tmp/claude-0/ref/tweet/): crisp, faithful, editorial UI.
"Take as long as you need … EXCELLENT the next time it's ready for me to look at."

## Workstreams (wave 1, background agents; briefs in /tmp/claude-0/briefs/*.md)
| Stream | Output | Status |
|---|---|---|
| D1 ground | campus/ground/* (SDF tiles a/b, manifest, stairs, roads), water.json, props.json, previews | running |
| D4 trees data | campus/trees.bin + trees.json | running |
| D2 shells | campus/buildings2.json + shells.pos.bin + shells.idx.bin, /dev/shells.html | running |
| D3 backdrop | campus/backdrop/*, campus/ortho/* | running |
| R ×6 research | data/styles/{central_north,central_south,east_central,far_east,north,west}.{styles,places}.json | running |
| F arch | client/src/world/arch (createArch → ArchSystem), /dev/arch.html | running |
| V veg | client/src/world/veg (createVegetation), /dev/veg.html | running |
| I interiors | client/src/interiors (createInteriors), /dev/interior.html | running |

## Lead-owned client modules (plan)
- world/terrain.ts — exact SW–NE triangle height fn; merged LOD ground mesh rebuilt as player moves; ground shader
  (MeshStandardMaterial + onBeforeCompile) sampling SDF tiles via sampler2DArray (3×3 tiles around player) + far class map.
- world/sky.ts — sun/moon/stars/clouds, PMREM env, single big shadow map following player, weather, season → WorldLook.
- world/water.ts, world/props.ts (lamps w/ night light pools, benches, bus stops), world/buildings.ts (far merged chunks via
  arch.buildFar, near queue via arch.buildNear, collision grid, doors, labels), world/world.ts (orchestrator, exterior Space).
- post.ts — pmndrs postprocessing: N8AO, bloom, SMAA, tone mapping; quality tiers (?q=low|high).
- ui/ — editorial HUD (crumbs + serif title, Campus map, Photograph / This place / Connections), map panel with search +
  "Go there", place card from places.json.
- Optional modules loaded with import.meta.glob so missing agent code doesn't break the build.
- Merge step: scripts/merge_styles.mjs → client/public/campus/styles.json + places.json.

## Wave 2 (after wave 1 lands)
Hero landmark detail on top of arch (McGraw Tower clock/belfry/spire, Sage Chapel, Goldwin Smith portico, Sibley dome, Barton,
Schoellkopf, suspension + Thurston + stone-arch bridges, A.D. White & Ezra Cornell statues), more hero interiors, in-world
McGraw belfry view, night pass (lamps, clock faces), QA sweep vs facility photos at hours 8/12/16:30/22, perf, deploy.

## Facts worth remembering
- Vite dev: localhost:5173 (root client/). Game server: localhost:2567 (tsx). Deploy: scripts/deploy-client.sh (Vercel project gorgetown,
  token via proxy: `--token dummy`). Live URL https://gorgetown.vercel.app (still v0 until v2 is excellent).
- Screenshot: node scripts/shot.cjs <url> <png> [--w --h --wait --eval]. `?hour=15` overrides time of day.
- Reference photos per facility: /tmp/claude-0/ref/fac/<fac>.jpg (never ship). Facility facts: data/raw/facilities/<fac>.json.
- Machine: 4 cores / 15 GB shared by all agents.
- Code only exists in this container (no GitHub remote yet) — Noah must create a repo; remind him.
- Commit attribution: Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com> + Claude-Session line.

## Research hand-backs
- west: DONE, 70 styles/places (49 photo). Gaps to feed the arch generator: tall plinth = different ground-storey material; half-timber pattern
  (timber colour in wall.accent); tower `where:[x,z]` = absolute game coords; round towers; through-arch passages written as 1-bay arcade;
  unglazed tracery (War Memorial) in notes. Data oddities: 3013 War Memorial LiDAR top polluted by towers (cloister ~6-7 m); 4776/4778/4728
  tops look like trees; 4705 part 2 is a windowless pavilion; Llenroc villa has no footprint/code; West Gothic stone measures #857a65, slate #93979a.
  Chi Psi (4717) has no photo. West also specced a few buildings just east of x=-330 (Founders, Lyon, McFaddin, War Memorial…): on merge,
  prefer the region whose bbox contains the centroid unless confidence is higher.
- far_east: DONE, 100 styles/places (94 photo). Gaps: per-storey wall material (limestone ground floors), rooftop stacks/vents feature,
  one footprint = multiple building types (1068B lab+greenhouse, 1164), hoop-house film, clerestory monitors, curved facades. Dairy Bar
  (1041A/1063A) specced from memory — needs a real photo. 1043 = Livestock Pavilion (GIS name wrong). Hues measured, lightness estimated.
- trees data: DONE, 55,739 trees (8,467 Cornell inventory + 1,228 Cayuga Heights + 46k LiDAR-detected). Weak: some false trees on off-campus roofs (no non-Cornell footprints yet — rerun trees_build.py after buildings2.json lands), conifer share maybe high.
- east_central: DONE, 69 styles/places (60 photo). Overlaps far_east on Stocking/Wing/Morrison/Riley-Robb (x>1000): on merge prefer far_east
  for those (centroid rule) unless confidence higher. Gaps: barrel-vault roofs, freestanding smokestacks, banded masonry, drums/turrets,
  windows on only some storeys. Reis Tennis Center has no footprint. Meinig (2631G) and Atkinson (1037) need manual heights (~14 m, ~19 m).
  1011P garage sits under 1011. Architects from memory (Gwathmey Siegel, Meier, Franzen, Gruzen Samton) — verify before showing in place cards.
- central_north: DONE, 36 styles/places (31 photo, but viewed as small contact sheets — bay counts are estimates; hero buildings deserve a
  second look in the landmark pass). Bailey Hall is 1024 (1024A = small addition). Klarman 2013A footprint overlaps Goldwin Smith 2013.
  Kroch 2047A = skylights only. 2040B/2047A LiDAR tops are tree canopy. Milstein/Clark/Lincoln front/Johnson need better reference.
  Gaps: gambrel, board-and-batten, voids/piers (Johnson, Milstein), centre-block vs wings, columns in antis, banded slate, statues.
  Some architects/blurb facts from memory ("campus lore" flagged) — verify before shipping place cards.
- north: DONE, 84 styles/places (43 photo, 37 inferred incl. 28 Hasbrouck apts). New 2021-22 dorms (3222-3225) have no LiDAR → use spec floors
  (4,4,5,5). Orientation of Balch arch (225°), Dickson portico (315°), Risley tower (S), Helen Newman colonnade (S) are best guesses — verify.
  Outline-kind frat houses not specced. Colours mostly estimates. Gaps: round/octagonal towers, curved facades, mono-pitch skylines,
  diapered brick, staggered windows.
- RISK: researchers shared one scratchpad and two reported contact sheets overwritten by another agent mid-run. A few specs in
  central_north / north could describe the WRONG building. QA pass must re-check each hero spec against /tmp/claude-0/ref/fac/<fac>.jpg.
- central_south: DONE, 50 styles (48 photo; Ho Plaza six read full-size + aerial-verified orientations). 2044A CIS no LiDAR (5 floors).
  Cornell Store 2088 is underground (needs terrain cut + west front). 2033 = all of Statler Hall. Gaps: round towers, rose windows,
  gabled entrance pavilion with great window, wedge tower top (Barnes), barrel roof w/ glazed gable (Barton), two-material splits.
- ALL SIX REGIONS MERGED → client/public/campus/styles.json + places.json via scripts/merge_styles.mjs.
- UI: DONE (client/src/ui/*, API per /tmp/claude-0/briefs/ui.md; createHud(session, host, {touch?})). TODO on rewire: delete client/src/ui.ts,
  import from "./ui/index"; move DM Sans + Instrument Serif @import to <link> in index.html; pass host.map = ortho/central (make a ~2000px
  copy for phones); set PlaceEntry.kind/zone and normalise zone names; runLanding resolves only when progress().pct >= 100.
  Unverified: phone help/landing/photo sheets, real touch devices.
- shells: DONE. 4,599 buildings (463 Cornell + 4,007 OSM + outline/bridge/underground), 464k roof tris. Tree-return filter fixed inflated heights; Sibley dome, McGraw spire, post-2020 heights set. Weak: some flat roofs → shallow gables (4776/4778), Bailey/Baker Tower centres approximate. Rerun trees_build.py now that OSM footprints exist (removes false trees on house roofs).

## Overnight operating mode (Noah: "keep going all night, everything should be done")
Cycle: integrate landed work → `npx vite build` snapshot → bots (scripts/qa/*.cjs: activities, interiors walk, collisions) →
visual sheet (scripts/qa/sheet.cjs: 20 viewpoints + interiors vs /tmp/claude-0/ref/fac photos) → budgets (payload, tris, calls) →
triage (docs/BACKLOG.md P0/P1/P2) → fix → preview deploy → commit.
Priority: core loop (land → marker → play → Bux → share → return) first; then PLAN §4–5 breadth.
Blocked on Noah (Supabase/Fly/domain/GitHub): spec precisely in docs, park, move on.
Production promotion only when core loop passes bots + visual sheet.
