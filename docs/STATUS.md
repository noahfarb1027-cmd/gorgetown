# Gorge Town: Status

**Live:** https://gorgetown.vercel.app is still the OLD v0 build. v2 (the rebuild) runs locally and is not deployed yet.
**Updated:** 2026-11-27

## v2 rebuild (in progress, after Noah's review of v0)
Working in the game now (local):
- Real ground: every road, path, plaza, lot, field, stair and water body from Cornell Facilities GIS + OSM (SDF tiles, crisp edges).
- Real horizon: 24 km terrain + NYS aerial imagery (West Hill, the valley, Cayuga Lake).
- Real buildings: LiDAR roof shells for every Cornell building + Collegetown/off-campus buildings; facades generated from
  393 researched style specs (312 from Cornell's own facility photos). Goldwin Smith, McGraw Tower, Barnes, Uris Library read as themselves.
- Real trees: 55,739 (Cornell's 2024 inventory + LiDAR-detected), procedural species-aware trees with real seasons (late fall now).
- Real sun/moon position and live Ithaca weather; lamps at real positions with night light pools.
- Interiors: every building is enterable; bespoke McGraw Tower (161-step climb, chimes cabin, belfry), A.D. White Library,
  Willard Straight Memorial Room, Barton, Lynah, Helen Newman pool, Morrison Dining.
- Editorial UI in the style of the Louvre reference: breadcrumb + serif title, Campus map guide with search and the real aerial,
  This place / Connections / Photograph.

In progress: architecture QA sweep of the 20 most-seen buildings vs photos; roof-shape cleanup; hero landmark detailing.
Known: bloom disabled (rendered black blocks under software GL; unverified on real GPUs). Not yet measured on a real phone.

## Still blocked on Noah (see NOAH_TODO.md)
GitHub repo (code only exists in this container!), Fly.io token (multiplayer), Supabase + Resend + domain (Cornell sign-in).

## Growth
Verified accounts: 0 / 500 (sign-in not live).
