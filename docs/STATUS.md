# Gorge Town: Status

**Live:** https://gorgetown.vercel.app is still the OLD v0 build.
**Latest preview (snapshot, mid-rebuild):** https://gorgetown-bf51k3gz6-farb.vercel.app
**Updated:** 2026-11-27 (overnight build in progress)

## In the game (v2)
- Real campus: LiDAR roofs on 4,600 buildings, researched facades for 393, real ground/paths/water, 54k real trees,
  gorges with shale walls and creeks, bridges (Fall Creek suspension bridge with towers + cables), Arts Quad statues,
  real sun/moon/weather/seasons, lamps at night, real horizon (West Hill, Cayuga Lake).
- Every building enterable; bespoke: McGraw Tower (161 steps, chimes cabin, belfry), A.D. White Library, Willard Straight,
  Barton, Lynah, Helen Newman pool, Morrison Dining (+ more being added).
- Editorial UI: place titles, campus map with search + real aerial, place cards, photo mode, phone layout.
- Character at real scale (1.75 m); solid trees/lamps/benches; server-accepted teleports.

## Built tonight, being integrated
- Activity framework (intro card → countdown → game → results with Bux → 9:16 share card; preview wallet until Supabase).
- Mini-games: Swim Test ✓, Chimes ✓ (Alma Mater), Stir-Fry, Lynah Shootout, Libe Slope Sprint, Sledding, TCAT Catch (in progress),
  The Prelim ✓, Barton 400 ✓, Field Goal (live wind) ✓, Library Shelver ✓, Dairy Bar Scoop ✓, Stargazing (real sky) ✓,
  Fish Toss ✓, Campus Tour Guide ✓.
- Open world: 100 lost IDs + 40 historical plaques, random events (geese, free food, lost visitor), missions (First Week,
  Campus Explorer), ranks (Prefrosh → Legend), the Phone, avatar creator, world audio + daily chimes concerts, intro fly-in.
- Server: migrations 0001 + 0002 (economy, collectibles, missions, rank, anti-cheat), position recording for proximity checks.

## QA / budgets
- Payload: 8.1 MB critical path gzip (~3.2 s on 20 Mbit) — `node scripts/qa/budget.mjs`.
- Visual sheet vs Cornell photos: `node scripts/qa/sheet.cjs` (needs a quiet machine).

## Blocked on Noah (see NOAH_TODO.md)
GitHub repo (code only exists in this container!) · Fly.io (multiplayer) · Supabase + Resend + domain (Cornell sign-in, real Bux)
· Google Map Tiles key (photoreal fly-in) · PostHog key · a few reference photos.

## Growth
Verified accounts: 0 / 500 (sign-in not live).
