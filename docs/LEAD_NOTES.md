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
