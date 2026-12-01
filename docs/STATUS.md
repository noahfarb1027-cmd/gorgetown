# Gorge Town: Status

**Live:** https://gorgetowncornellsim.vercel.app (also gorgetown.vercel.app, gorgetown-farb.vercel.app), promoted 2026-12-01 from main 207c617: opening flow (Cornell? → Story / Open World), live player count, Story cloud save, Story rewrite, payouts fixed (0015–0018 applied).
**Multiplayer:** live on Fly (gorgetown-game-server.fly.dev, `/stats` for the live count). **Sign-in:** live (Supabase 6-digit email codes, sent from gorgetownhelp@gmail.com via Gmail SMTP, 100/hour cap). **Analytics:** PostHog live (dashboard https://us.posthog.com/project/779350/dashboard/2435012).
**Updated:** 2026-12-01

## In the game (v2)
- Real campus: LiDAR roofs on 4,600 buildings, researched facades for 393, real ground/paths/water, 54k real trees,
  gorges with shale walls and creeks, bridges (Fall Creek suspension bridge with towers + cables), Arts Quad statues,
  real sun/moon/weather/seasons, lamps at night, real horizon (West Hill, Cayuga Lake).
- Every building enterable; bespoke: McGraw Tower (161 steps, chimes cabin, belfry), A.D. White Library, Willard Straight,
  Barton, Lynah, Helen Newman pool, Morrison Dining (+ more being added).
- Editorial UI: place titles, campus map with search + real aerial, place cards, photo mode, phone layout.
- Character at real scale (1.75 m); solid trees/lamps/benches; server-accepted teleports.

## Built tonight (integrated, committed)
- Activity framework (intro card → countdown → game → results with Bux → 9:16 share card; preview wallet until Supabase).
- 15 activities: Swim Test, Chimes (Alma Mater), Morrison Stir-Fry (today's REAL menu via /api/menu), Lynah Shootout,
  Libe Slope Sprint, Libe Slope Sledding (winter), TCAT Catch, The Prelim, Barton 400, Field Goal (live wind), Library Shelver,
  Dairy Bar Scoop, Stargazing (real sky), Fish Toss, Campus Tour Guide.
- Multiplayer (server-authoritative, tested with two Node clients): Arts Quad snowball fight (in snow), nightly 9 pm Trivia Night
  in Willard Straight. Dragon Day (calendar-gated build + parade) in progress.
- Open world: 100 lost IDs + 40 historical plaques, random events (free food, lost visitor, bus), missions (First Week,
  Campus Explorer), ranks (Prefrosh → Legend), the Phone, avatar creator, world audio + daily chimes concerts, intro fly-in.
- Architecture: podium walls, LiDAR-snapped towers, barrel roofs, stacks, banding, rose/tracery windows, tower caps, walk-through
  arches at Baker Tower and Balch, solid columns/porches/towers.
- Facts: 71 landmark entries checked against real sources (docs/FACTCHECK.md); trivia + plaques regenerated.
- Server: migrations 0001–0004 (economy, collectibles, missions, rank, snowball, trivia), position recording for proximity checks.

## QA / budgets
- Payload: 8.1 MB critical path gzip (~3.2 s on 20 Mbit) — `node scripts/qa/budget.mjs`.
- Core loop bot: `node scripts/qa/core_loop.cjs` (open world → ID → plaque → activity → cancel) — 6/6 green.
- Visual sheet vs Cornell photos: `node scripts/qa/sheet.cjs` (needs a quiet machine).

## Blocked on Noah (see NOAH_TODO.md)
Resend + gorgetown.io domain (better deliverability than Gmail SMTP for a big launch night) · Google Map Tiles key (photoreal fly-in)
· a few reference photos. Done: GitHub, Fly, Supabase, PostHog.

## Growth
Verified accounts: 21 real / 500 (2026-12-01; plus 12 gorgetown-qa test accounts).
