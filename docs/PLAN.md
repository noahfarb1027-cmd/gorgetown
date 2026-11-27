# Gorge Town — Plan (Part B of the kickoff brief)

## 1. The game in one paragraph
You arrive on a photoreal, live-streamed Google Earth view of the Finger Lakes. The camera dives toward Ithaca, over Cayuga Lake, up Libe Slope, and then dissolves into a game version of Cornell where everyone online is walking around. You make an avatar (hoodie colors, Canada Goose or not, backpack, a hockey jersey with a number). Then you're free: sprint to a prelim, scooter down to Collegetown, take the Swim Test at Helen Newman, work a rush shift at Morrison, ring the Chimes in McGraw Tower, chase leaderboard times, hunt collectibles, get pulled into random events. Everything pays **Big Red Bux**, which you spend on outfits, vehicles, emotes and a customizable dorm room. Time of day and weather match real Ithaca right now. If it's snowing on the Slope, it's snowing in the game.

## 2. Why people play and share (the growth design)
- **Always something to do.** The map is dense with icons, like GTA. A first-time player should hit three activities in their first five minutes without trying.
- **Leaderboards everywhere.** Every timed or scored activity has an all-Cornell board, a friends board and a class-year board ('27 vs '28 vs '29 vs '30). Daily and all-time.
- **Share cards for every result.** "Noah F passed the Swim Test in 1:42, faster than 87% of Cornell." 9:16 image ready for an Instagram/TikTok story, with a referral link. Seed with Noah's own audience (Free Press collab reel: 450K+ views).
- **Referrals.** You and the friend you bring both get Big Red Bux and an exclusive cosmetic.
- **Real-world hooks.** Activities tied to real dining hours ("Morrison is open, 2× Stir-Fry payout"). Events keyed to the real academic calendar (last day of classes, study period, finals, Dragon Day, Slope Day) from registrar.cornell.edu. Real weather changes what's available.
- **Distribution plan** (in `docs/NOAH_TODO.md`): leaders of 10 large orgs post in GroupMes, RAs share in hall chats, Cornell Daily Sun tip, Slope Media, launch-night "first 100 players" event, Noah's reel.
- **Funnel math to hit 500:** ~20% landing→verified ⇒ ~2,500 unique visitors. Track live in `docs/STATUS.md` from PostHog. Signups = verified accounts in the DB, not page views.

## 3. Rebuilding the campus from raw sources (accuracy pipeline)
| Layer | Raw source | Use |
|---|---|---|
| Building footprints + names | Cornell Facilities GIS, ArcGIS REST `gis.fcs.cornell.edu/arcgis/rest/services/Production/Buildings/FeatureServer/0` ("CU Buildings"), `facil_name`, monthly updates. Also Sidewalks/Pavement layers. | Exact positions/shapes, paths, roads. GeoJSON, paginate at 2000. |
| Building metadata + reference photos | Cornell Open Data Initiative buildings dataset (`codi.engineering.cornell.edu/data/buildingsdata.html`) | Names, categories, reference images (reference only). |
| Heights + terrain | NYS LiDAR — **Central Finger Lakes 2020 (1 m) covers Ithaca and is preferred**; Tompkins 2008 as fallback. NYS DEM ImageServers at elevation.its.ny.gov. | Terrain mesh from DEM. Building height = first-return surface − bare earth inside each footprint. |
| Ground texture | NYS 2025 orthoimagery (orthos.its.ny.gov) | Reference/color sampling. Check terms before baking in; record in SOURCES.md. |
| Hero landmarks | **Noah's own captures** → Gaussian splats (Polycam, Luma, Postshot, World Labs Marble) | Photoreal splats (Spark) placed into the mesh world. |
| Live data | Cornell Dining API (`now.dining.cornell.edu`), Ithaca weather (Open-Meteo), TCAT GTFS | Menus → cooking games, hours → bonuses, weather/sun → sky, bus routes → TCAT activities. |
| Intro only | Google Photorealistic 3D Tiles | Streamed live with attribution. **Never cached beyond HTTP headers, never extracted.** |

Pipeline: `scripts/build_campus.py` — footprints + LiDAR → `client/public/campus/buildings.json` + terrain heightmap; client extrudes with per-building facade material (Collegiate Gothic stone, red brick, modern glass, Arts Quad limestone). Hand-model: McGraw Tower, Uris Library, Sage Chapel spire, Willard Straight, Goldwin Smith, Barton Hall, Lynah Rink, Schoellkopf, suspension bridge.

**Accuracy check (automatic):** `scripts/accuracy_check.py` — footprint median error < 1 m vs Cornell GIS polygons, fails build otherwise.

**Hero quality** first: Arts Quad, McGraw Tower + Libe Slope, Ho Plaza + Willard Straight, Helen Newman pool, Morrison Dining. Cayuga Lake, downtown, gorges in the distance as terrain + low LOD.

**Noah's capture list** → `docs/NOAH_TODO.md`.

## 4. Open-world systems (the GTA layer)
- **The phone:** map, missions, Bux wallet, friends online (teleport), photo mode, leaderboards, inbox (NPC texts that start missions).
- **Map with icons**, filters, ground waypoints.
- **Movement and vehicles:** walk, sprint, slide on ice; bikes, e-scooters, longboard, TCAT fast travel, Beebe canoe, crew shell. Bought with Bux.
- **Missions:** "First Week", "Finals Week", "Dragon Day" chains. Invented archetype characters only.
- **Random events:** lost tourist, goose blockade, 3 a.m. fire drill, free-food alert, TCAT about to leave.
- **Collectibles:** 100 lost student IDs, 50 squirrels, historical plaques.
- **Photo mode** at famous viewpoints → share cards.
- **Dorm room** decorated with Bux, invite friends.
- **Rank:** Prefrosh → Freshman → … → Senior → Alum → Legend.

## 5. Activities (★ = launch set)
Campus rites: 1 ★ Swim Test (Helen Newman; follow current scl.cornell.edu requirement) · 2 ★ Libe Slope Sprint · 3 Prelim at Barton · 4 Add/Drop Frenzy · 5 Office Hours Queue · 6 Olin Cram.
Food & jobs: 7 ★ Morrison Stir-Fry (real menu via Dining API) · 8 Dairy Bar Scoop · 9 Collegetown Bagels Rush · 10 Late-Night Food Truck · 11 Campus Tour Guide · 12 Dish Return · 13 Library Shelver.
Sports: 14 ★ Lynah Rink Shootout · 15 Fish Toss · 16 Schoellkopf Field Goal (real wind) · 17 Crew on the Inlet · 18 Lindseth Climbing Wall · 19 Barton 400 · 20 Arts Quad Ultimate.
Music & traditions: 21 ★ The Chimes (161 steps, public-domain tunes only) · 22 Marching Band · 23 A Cappella Battle · 24 Dragon Day Build · 25 Slope Day Stage Crew (no alcohol).
Outdoors: 26 ★ Libe Slope Sledding · 27 Snowball Fight · 28 Beebe Canoe/Skate · 29 Cascadilla Gorge Stairs (stay on path) · 30 Bird Spotting · 31 Orchards Apple Picking · 32 Teaching Barn · 33 Fuertes Stargazing · 34 Botanic Gardens Hunt.
Getting around: 35 ★ TCAT Catch · 36 TCAT Driver · 37 Scooter Delivery · 38 Bike Race Triphammer→Collegetown · 39 Parking Patrol Dodge.
Brains: 40 Hackathon at Duffield · 41 Eco-Market Sim · 42 Cornell Trivia Night.

> Note: the launch set lists seven ★ items (1, 2, 7, 14, 21, 26, 35); all seven are in scope for milestone 2.

Anti-cheat on every activity: server issues a session seed; client submits inputs/summary; server checks duration ≥ min, score ≤ ceiling, ≤ N payouts/hour.

## 6. Economy
Bux from activities, missions, collectibles, daily login, referrals. Spent on outfits, vehicles, emotes, decor, photo filters. No real money, no cash-out, no gambling, no loot boxes. A new player can buy something meaningful within 10 minutes.

## 7. Legal and naming guardrails
- **Big Red Bux** is in-game only, never exchangeable. Rename quickly if Cornell Dining objects.
- Cornell Policy 4.10: product name/domain not "Cornell ___". Footer: "An unofficial student project. Not affiliated with or endorsed by Cornell University."
- No seal, logo, wordmark or mascot art. Generic carnelian red is fine.
- Google 3D Tiles: attribution always visible; streaming only.
- Cornell/news photos: reference only.
- Ask permission before filming in the pool, dining servery, Lynah, A.D. White library.
- Music: original or public domain only.
- Privacy: only self-entered first name + initial; report/block; preset chat at launch; delete-account; privacy page.

## 8. Feel and polish
12-second skippable intro fly-in; real sun position (suncalc) and live weather; golden hour on the Slope; lit windows at night; exterior→interior splat crossfades; newspaper-headline title cards; "mission passed" screens; surface footsteps; Chimes on the real hour; chunky stylized avatars; big red-and-white juicy UI; mobile-first joystick + tap-to-walk.

## 9. What proves it's right
1. GIS overlay test: median footprint error < 1 m (automated).
2. Blind recognition test: 10 students, 20 screenshots, ≥ 80% named.
3. Performance on real iPhone + mid laptop on Cornell wifi (< 6 s first frame; 60 fps MBA 2021; 30 fps iPhone 12).
4. Load test: 300 bots in one zone for 10 min, CPU < 70%, no desyncs.
5. Engagement: median activities/session; majority of new players try 3+.
6. Growth: verified accounts, D1/D7 retention, k-factor in STATUS.md.
7. Email: OTP in a real cornell.edu inbox < 60 s, 5 students.

## 10. Later (spec only — don't build until Noah says so)
Districts / SimCity layer: dorms/colleges as districts with build trees, shared campus projects, North vs West boards, district referral bonuses. Data model already allows optional dorm + college tags.

## 11. Open questions for Noah
1. Name settled: Gorge Town / gorgetown.io (display name in one config constant). Gorges are scenery only.
2. Allow alumni/faculty/staff cornell.edu? (Default: allow all, tag self-reported role.)
3. Budget for Google Map Tiles API, Fly.io, email provider.
4. Which 3–5 friends are first "captains"?
