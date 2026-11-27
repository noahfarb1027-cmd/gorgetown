# Gorge Town — Art direction (read this before making anything visible)

## The bar
Noah's verdict on v0: "the buildings don't look like the actual buildings… pixelated and blocky… everywhere is just grass…
I should know exactly which building I'm looking at every time I look at it." He pointed at a reference: a model-coded,
walkable three.js Louvre (frames in `/tmp/claude-0/ref/tweet/f01.jpg`, `f28.jpg`, `sheet1.jpg`, `sheet2.jpg` — LOOK at them).

What that reference does, and what we must do for Cornell:
1. **Faithful, specific architecture.** Each room is its real self: the Grande Galerie's barrel vault with skylights and
   red marble columns on gilded capitals; the Daru staircase arches. Nothing is a generic box. For us: every building's
   massing, roof, material, colour, window rhythm and signature features (tower, portico, dome, arcade) match the real one.
2. **Crisp, clean geometry.** Architectural features are real geometry (arches, columns, cornices, window reveals,
   mullions), not blurry painted textures. Surfaces are calm: subtle high-resolution texture, no noise speckle, no
   low-res or stretched textures, no visible pixels. Smooth where real things are smooth; sharp creases where real
   things have edges.
3. **Real content where it matters.** Real layouts, real names, real facts. Never invent a location or a building detail;
   when unsure, stay plain rather than make something up.
4. **Calm, warm, believable light.** Soft shadows, ambient occlusion in corners, gentle tone mapping. No blown-out
   highlights, no crushed blacks, no neon. Night is moody but readable (lamp pools, lit windows, moonlight).
5. **Editorial UI.** Serif display titles, small-caps breadcrumbs ("CENTRAL CAMPUS / ARTS QUAD"), cream paper panels,
   dark ink buttons, a map with a searchable place list, "Photograph · This place · Connections".

## Style target in one line
An architectural model of the real Cornell at 1:1 — clean, precise and warm — that a student recognises instantly from
any angle, at any time of day.

## Hard rules
- Sources: Cornell Facilities GIS, NYS LiDAR/orthoimagery, OSM (ODbL, attribute it), CC0 assets (Poly Haven, ambientCG).
  Online photos (Wikimedia, Cornell sites, news) are **reference only — look at them, never ship them as textures**.
- No Cornell logos, seal, wordmark, or mascot art. Generic carnelian red (#b31b1b) is fine.
- Gorges are scenery only. No alcohol/drug content.
- Everything must run in a browser: 60 fps on a 2021 MacBook Air, 30 fps on an iPhone 12. Budgets: ≤ 1.2 M triangles
  and ≤ 250 draw calls in view on "high"; half that on "low". Share materials; merge static geometry; use LOD.
- three.js r187, WebGL2 (`WebGLRenderer`), TypeScript strict. No new npm dependencies without asking the lead
  (already installed: three, postprocessing, n8ao, meshoptimizer, three-mesh-bvh, lil-gui, simplex-noise).

## Palette anchors (real Cornell)
- Llenroc bluestone (gothic buildings): cool grey-blue with warm rust/ochre stones mixed in; limestone trim cream #d8cfb8.
- Arts Quad "Stone Row" (Morrill, McGraw, White): grey Ithaca bluestone, mansard/slate roofs.
- Red brick Victorian (Sage Hall, Sage Chapel, Barnes): deep red brick with stone/black-brick banding.
- Ag Quad: buff/yellow brick, limestone trim. Engineering Quad: 1950s buff brick + glass, plus recent glass/metal.
- Slate roofs: blue-grey #5d6670 to green-grey; copper: verdigris #6fa08c; membranes: light grey/white.
- Lawns late November: muted olive-green with tan; paths light warm-grey concrete; roads dark asphalt.

## How to work
- Look at reference photos of the real thing before building it, and compare your render to them afterwards.
- Every visual workstream keeps a standalone preview page (`client/dev/<name>.html` + `client/src/dev/<name>.ts`) and
  checks its own screenshots: `node scripts/shot.cjs "http://localhost:5173/dev/<name>.html?x=1" /tmp/out.png`.
  Read the PNG, be your own harshest critic, iterate. Don't report done on something you haven't looked at.
- Stay inside your owned paths. Do not commit; do not run `npm install`; do not edit `client/src/world/types.ts`.
