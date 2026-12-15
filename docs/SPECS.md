# Gorge Town — Feature specs (open-world layer, PLAN §4)

Each spec: what it is · data · behaviour · UI · server/economy · exit criteria (how we know it's done).
Status markers: ☐ not started · ◐ in progress · ☑ built.

## 0. Two modes: open world and Story Mode ☑ (client/src/mode.ts, ui/landing.ts, ui/welcome.ts, story/account.ts, supabase/migrations/0015_story_account.sql; QA: scripts/qa/modes.cjs)
**Entry.** First visit, not signed in: one question, **"Are you at Cornell?"** (Yes / No, nothing else).
- **No** → straight into the open world, no further clicks (no creator stop: a random look, changeable in Phone →
  Settings). A short non-blocking intro (ui/welcome.ts) steps through what Gorge Town is and what to try (minimap,
  markers/minigames, bike, F views; touch wording on phones) and fades by itself; the controls chips and the Quick Tour
  trail (ui/onboarding.ts) mark themselves done as each control is used. First visit only (`gt_ow_intro`); Help →
  "Show the intro tips again".
- **Yes** → **"Story Mode or Open World?"** Open World = same as No. Story Mode → Cornell email (remembered on this
  browser) → 6-digit code (focused, paste-friendly, submits itself at 6 digits, resend after 60 s) → in.
- Returning open-world player: no question, straight in (Settings → Play → "Play Story Mode"). Signed in to Story on
  this browser (the Supabase session persists): **Continue Story** on top (no email, no code), Open World under it.
  A new browser sends a fresh code; the story resumes from the account. A reload in the same tab resumes the mode.
- No reusable / static code: Supabase codes are single-use; the persistent session is what makes returning one tap.

**The modes share nothing but the live map:**
- **Open world**: no account. Everything playable (walking, bikes, every minigame, Waterfall Run, Haunted House, dorm
  look-around, Gorge mode). Character, Bux (preview), bests and progress live on this device. Joins the game server
  **anonymously** (never a token — `detachSupabase()` even when the browser holds a Story sign-in), with a generated
  name (letters, space, `. ' -`, 22 chars; change it in Settings → Play). Sees and is seen by everyone. Challenges with
  other open-world players play for fun and never pay; market trades stay in the open-world realm.
- **Story Mode**: signed in. The creator runs once per account; the look is then locked to the account
  (`set_story_look`; afterwards only owned store items via `wear_cosmetics`, ui/store.ts "Wear"). The story never
  resets on its own: one save bundle per account (`story_saves`: the story, missions, collectibles, dorm, inbox, the last
  outdoor position) is pulled on every Story sign-in and pushed on every story save (quest step, choice; ~2 s
  throttle), every 30 s and on page hide (keepalive). localStorage is only a cache. Settings → Play → **Restart Story
  Mode** (a confirmation with a checkbox) is the only reset: story + look wiped (`restart_story`), the creator again;
  Bux, items and decor stay, quest rewards never pay twice. Real Bux, server-checked as before.
- Separation on one device: Story reads/writes its per-character localStorage keys as `gt@<user id>:<key>`; device
  settings (sound, camera, keys, minimap) are shared.
- Server: `ALLOW_GUESTS=1` (server/fly.toml) lets anonymous players in; an anonymous identity has no userId, so it
  never earns real Bux, never sends or receives dorm invites and never writes to Supabase. Cross-mode challenges are
  refused ("mode"); open-world games are "free". Anonymous seats per IP are capped (`ANON_PER_IP`, default 40);
  emote / say / look messages are rate-limited per connection.
- **Live count** (server/src/stats.ts, client/src/ui/live.ts): `GET /stats` on the game server → `{ online, today,
  updatedAt }` (online = campus-room clients; today = distinct players since NY midnight — accounts by id, open-world
  players by connection id — in memory, so it starts over when the server restarts). Cached 10 s, 30 requests/min per
  IP, CORS for the game's origins only. The landing card shows "● 23 playing now · 140 today" (plain HTTP, refreshed
  every 20 s); with 0–1 online it leads with "38 played today"; when the request fails, or there's nothing honest to
  say, the line is hidden. Just after entering: "You're one of 24 people on campus right now" once, folded into the
  first-visit intro (else one calm line that fades). In play, the HUD's "N online" chip is the live room count.
- Analytics: super-property `mode: "open_world" | "story"`; funnel `landing` → `cornell_yes` | `cornell_no` →
  `open_world_enter` | `story_start` → `code_sent` → `verified` → `profile_created`. identify(): profile id, class
  year, role only.

## 1. Collectibles ☑ built (world/collectibles.ts, scripts/build_collectibles.py, 0002 SQL) — HUD wiring pending
**What:** 100 lost student IDs scattered across campus; 40 historical plaques at real buildings that teach one true fact each; (later) 50 squirrels with acorns.
**Data:** `client/public/campus/collectibles.json` generated by `scripts/build_collectibles.py` — IDs placed deterministically on walkable paths (footway centre-lines in `ground/roads.json`, ≥ 60 m apart, weighted toward high-traffic zones, a few hidden in gorge trails and behind buildings); plaques at the main entrance (`props.entrances` main=true) of the 40 most-visited buildings with text from `places.json` (blurb, built, architect).
**Behaviour:** visible within 40 m (IDs: small spinning card with a red stripe; plaques: bronze plaque on a short post). Walk within 1.5 m → collect (IDs) / read (plaques: card with the fact, "Plaque 12 of 40"). Progress in localStorage (and `collectibles` table when online).
**Economy:** ID = 10 Bux; plaque read = 5 Bux; set bonuses (25 IDs → "Lost & Found" badge + 100 Bux; all 40 plaques → "Campus Historian" badge + 250 Bux). Server: `collect(p_kind, p_id)` idempotent, validated by proximity of the player's last reported position (≤ 30 m) and ≤ 60 collects/hour.
**UI:** HUD toast + counter in the Phone's Collection tab; map shows collected plaques (not uncollected IDs).
**Exit:** bot walks to 5 IDs and 3 plaques via teleport + walk, all collect exactly once, counters persist across reload.

## 2. Random events ☑ built (events/director.ts: free food, lost tourist, bus) — wiring pending
**What:** short emergent moments near the player, max one every ~4 minutes.
**Events (v1):** (a) **Lost tourist** — an NPC asks for a real building by name; a waypoint appears only if you open the map; walk them there within 2 min → tip 30–60 Bux. (b) ~~**Goose blockade**~~ retired after play-testing (too many geese): real Canada geese now live only as wildlife, a few small flocks by Beebe Lake, Fall Creek and Cascadilla Creek (world/life/wildlife.ts). (c) **Free food alert** — the Phone buzzes: "Free pizza in Duffield atrium, first 5 people"; marker + 3-min timer; first arrivals get 40 Bux (multiplayer-shared when online). (d) **TCAT about to leave** — near a bus stop, a bus pulls in; board within 20 s for fast travel to another stop.
**System:** `client/src/events/` — `EventDirector` picks eligible events by location (zone), time of day (free food only 11–14 and 17–21), weather, cooldowns; each event is a module with `canStart(ctx)`, `start(ctx)`, `update(dt)`, `end()`.
**Exit:** each event triggers via `?event=<id>` debug param, completes, pays once; director never fires two at once.

## 3. The Phone ☑ built (ui/phone.ts) — wiring pending
**What:** one-key/one-tap device (key `P`… already Photograph; use `Tab` / phone icon) with tabs: **Map** (existing guide), **Activities** (all activities with best score, Bux, distance, "Go there"), **Wallet** (balance, recent ledger), **Collection** (IDs, plaques, badges), **Friends online** (from net remotes; "Go to" teleports next to them), **Inbox** (NPC texts that start missions; event alerts), **Settings** (quality, sound, delete account, privacy, sign out).
**UI:** cream "phone" sheet styled like the existing guide; bottom sheet on phones.
**Exit:** every tab renders real data; Go-to-friend works in a two-browser test.

## 4. Missions ☑ built (progress/progress.ts: First Week, Campus Explorer; 0002 SQL claim_mission_step) — wiring pending
**What:** short story chains delivered by Inbox texts. **First Week** (tutorial): 1) find your dorm (choose North/West), 2) get your ID card at Day Hall, 3) take the Swim Test, 4) survive your first prelim (Barton trivia activity), 5) ring the Chimes. Each step: objective text, waypoint, reward. **Finals Week** and **Dragon Day** chains are date-gated by the real academic calendar (pull from registrar data into `data/calendar.json`; fallback fixed dates).
**Characters:** invented archetypes only (the overachieving pre-med, the hockey superfan, the Hotelie, the Engineering kid who never sleeps).
**Exit:** First Week completable end-to-end by the bot; rewards paid once.

## 5. Rank ☑ built (progress/progress.ts rankOf; 0002 ranks view)
Visitor → Explorer → Regular → Local → Insider → Icon → Legend (neutral on purpose: class years belong to Story Mode, story/lock.ts `storyActive`), from lifetime Bux + distinct activities played. Shown under the name tag as a small chip. Rank-ups get a full-screen "promotion" card (newspaper style) and unlock cosmetics.

## 6. Avatar creator ☑ built (ui/creator.ts) — wiring pending
On first entry (and from the Phone): hoodie colour (8 swatches incl. carnelian), pants, skin tone (6), hat (none/beanie/cap), puffer on/off, backpack colour, jersey number (0–99). Live 3D preview on a turntable. Story Mode: made once per account and saved to profile.look (§0); open world: localStorage, editable any time. Cosmetic shop items (bought with Bux) extend the swatches.

## 7. Intro fly-in ◐ fallback built (intro.ts); Google-tiles part parked (needs Map Tiles API key)
**Fallback (buildable now):** a 10-second camera move over our own world — from high above Cayuga Lake (backdrop), down the valley, up Libe Slope, settling behind the player at the Arts Quad, with the title card fading. Skippable; only on first visit.
**With key:** stream Google Photorealistic 3D Tiles via 3d-tiles-renderer for the first 6 s with attribution visible, then crossfade to our world. Never cache beyond HTTP headers.

## 8. Audio ☑ built (audio/ambient.ts: footsteps by surface, wind/rain, birds, crickets, bell synth, crowd murmur by nearby players, lamp hum at night; daily chimes concerts in extras.ts)
Footsteps by surface (sample ground SDF class under the player: grass/concrete/asphalt/snow), ambient bed per zone (birds by day, crickets on summer nights, wind), crowd murmur scaled by nearby players, **the Chimes on the real hour** from McGraw Tower (spatial, audible campus-wide, louder near the tower), lamp hum near lamps at night. All synthesized or CC0.

**Minigame payouts** (client/src/activities/wallet.ts; server: supabase/migrations/0018_activity_diminishing.sql; QA:
scripts/qa/wallet.cjs, scripts/qa/db/activity_pay.sql): every counted run pays and is saved (open world: this device's
wallet; Story: the account's ledger). Diminishing returns, no hard zero: per game, the first `max_payouts_per_hour` paid
runs in an hour pay in full, then each pays half the one before, down to 10% of full (≥ 5 Bux). The results card shows
the exact "+N", the new balance and, when reduced, one line saying why. (0018 also fixes the 0001 finish_activity()
body, whose bare `payout` column was ambiguous with its OUT parameter: on Postgres every signed-in finish raised an
error, so the card said the Bux weren't counted.)

## 9. More activities ◐ built: prelim, run_400, field_goal, shelver, dairy_scoop, stargazing, fish_toss, tour_guide (+ launch 7 by agents)
Next wave, in order: Run the 400 (Barton — hotspot exists), The Prelim (Barton trivia, real Cornell history questions with sources), Dairy Bar Scoop, Fish Toss (Lynah), Schoellkopf Field Goal (live wind), Fuertes Stargazing (real sky for now), Library Shelver (Uris/Mann call numbers), Campus Tour Guide (walk backwards, real facts). Each uses the Activity contract + server constants added to a new migration.

## 10. Dorm room ☑ (shared/decor.ts, shared/dorm.ts, client/src/dorm/{halls,state,link,decor_inv,decor_mesh,ui}.ts, client/src/interiors/rooms/dorm.ts + interiors/index.ts routing, ui/store.ts Decor section, ui/phone.ts Friends invite, extras.ts wiring, progress.ts First Week step 1, main.ts enterBuilding(b, room) hook, server/src/dorm.ts + schema.ts + CampusRoom/index.ts, supabase/migrations/0007_dorm.sql; QA: scripts/qa/dorm.cjs, walk test `?walktest=dorm:<template>`)
Personal room interior (template per dorm), placeable decor bought with Bux, invite friends (multiplayer room id = owner id). Needs Supabase for persistence → build local version first.
Built: home dorm = one of 23 real halls (North: Balch, Risley, Dickson, Donlon, Low Rise 6/7, High Rise 5, Court/Kay/Bauer, Toni Morrison,
Ganędagǫ:; West: Founders, McFaddin, Mennen, Baker Tower, Boldt, Lyon, Cook/Becker/Bethe/Keeton/Rose houses), saved in localStorage
`gt_dorm`; chosen by walking into a hall ("Move in" door by the entrance) or Phone → Store → Decor; First Week step 1 is now "Find your
dorm (choose North or West)". Four templates at real scale: Gothic single 3.2 × 3.6 m / 3.1 m (leaded pointed window, radiator, plaster,
oak), mid-century double 4.0 × 4.6 / 2.6 (block walls, tile, wide window), North Campus contemporary double 3.8 × 4.8 / 2.75 (lofted
beds, big low window), West Campus house single 3.3 × 3.6 / 2.7 (carpet, side window); built-in bed/desk/wardrobe(/shelf), closed door
with a room number, painted view out of every window (sky, lake, distant campus; day/night crossfade). In your hall's entrance room a
"Your room ↑" door takes you up; rooms are private. Decor: 35 original items, 25–400 Bux, several copies allowed (preview Bux +
`gt_decor_v1` offline; `buy_decor()` online). Decorate (bottom-left in your room): ghost snaps to a 0.25 m floor/wall grid (desk-top
items find level surfaces), R rotates, click/tap places (touch: tap to move, Place button), click a piece to move / rotate / put away;
door approach, windows, built-ins and other pieces are respected; standing pieces add RoomSpace colliders plus gap fillers (< 0.65 m) so
walk tests stay clean. Layout in `gt_dorm_layout_v1` (+ `dorm_rooms` upsert online). Invites: Phone → Friends → "Invite to my room"
(walks you to your room, opens the private Colyseus room `dorm_<owner id>` with a server ticket, then invites); the friend gets a Join
card with a 2-minute countdown; the server checks ticket / single-use token / recipient session / expiry / owner present / 6-visitor cap;
visitors receive the layout read-only (edits denied), see each other's avatars, and are returned to campus when the host leaves.
Known gaps: no signed-in persistence test (Supabase parked); visitors load the owner's room by template only (no owner-specific shell
variation); decor isn't part of the vertex bake (lit by the room's dynamic lights).

## Parked — needs Noah (accounts/keys)
Supabase live auth + economy · Fly.io multiplayer deploy · gorgetown.io domain · Resend email · Google Map Tiles key · PostHog key. Code paths for all of these exist and fall back gracefully.

## 11. Snowball fight ☑ (server/src/snowball.ts + CampusRoom, shared/snowball.ts, client/src/events/snowball.ts, net.ts throwSnowball/onSnow, supabase/migrations/0003_snowball.sql; QA: scripts/qa/snowball.cjs)
Arts Quad, only when look.snow > 0.2 (or ?force=1). Server-authoritative projectiles in CampusRoom: client sends `throw {dir, power}`,
server simulates arcs at 20 Hz, broadcasts hits; 3 hits = "out" for 10 s; scoreboard per zone; no Bux farming (≤ 3 payouts/hour, 20 Bux).
Exit: two-browser test, hits register within 100 ms, no client-side hit authority.
Throw: hold Z (its own key — F is the camera views), release to throw; the scoreboard card keeps clear of the minimap (ui/clear.ts).
Story Mode: a step waiting on a snowball fight brings two story friends (Dev, Omar) who fight back locally — three hits on them
complete the step, no other player needed, no Bux (the server pays only for real knockouts). QA: scripts/qa/snowball_story.cjs.

## 12. Dragon Day build + parade ☑ (client/public/campus/calendar.json, client/src/events/dragon_calendar.ts, client/src/activities/games/dragon_build.ts, client/src/events/dragon.ts, extras.ts wiring, shared/dragon.ts, server/src/dragon.ts + CampusRoom, supabase/migrations/0005_dragon.sql)
Architecture students' parade (real tradition, held in spring): a campus-wide event day. Players contribute segments in a build mini-game
at Rand/Milstein; at a set time a parade NPC dragon walks the real route across the Arts Quad, contributions visible on it. Gate by
data/calendar.json; never depict real students.
Built: dates in calendar.json (2025-03-28 and 2026-03-27 held; 2027-03-26 and 2028-03-24 derived from the registrar's spring-break
start; rule = Friday before spring break, fallback last Friday of March; sources inline). Build game `dragon_build` at Rand's main door
(88.6, −447.5), open during the 7 days ending on Dragon Day: pick pattern + 3 colours, drop 4 ribs / 3 paper panels / crest on a
swinging-alignment timing bar; score = precision ≤ 800 + speed ≤ 200; design saved to localStorage `gt_dragon_seg`. Parade: 13:00
America/New_York + every 30 min until 17:00, Rand → between Sibley/Lincoln → Arts Quad (between McGraw and Goldwin Smith) → between
Olin/Uris → Ho Plaza by Willard Straight, 1.25 m/s, clock-synced so all clients agree; 26 instanced segments (player's own design on
segment 3, other connected players' designs via the `dragon` relay, procedural rest), big-jaw head, pole legs, 14 generic crowd
avatars, a generic phoenix mid-quad; toasts 5 min before and at start. Debug: `?dragon=1` (force the day), `?dragon=parade`
(starts in ~8 s; `&dragonAt=<s>` joins s seconds in).

## 13. Cornell Trivia Night (live) ☑ (server/src/trivia.ts + CampusRoom, shared/trivia.ts, client/src/events/trivia.ts, net.ts triviaJoin/triviaAnswer/onTrivia, extras.ts wiring, server/src/auth.ts awardTrivia, supabase/migrations/0004_trivia.sql; QA: scripts/qa/trivia.cjs)
Nightly at a fixed time in Willard Straight: server pushes questions from trivia.json to everyone in the room simultaneously; live leaderboard.
Built: 21:00 America/New_York, lobby countdown from 20:55, 10 questions × (15 s + 5 s reveal), options shuffled, no answer on the wire
until reveal. Presence = client in interior 2020 sends `trivia_join` and the server checks its recorded (doorway) position is within
62 m of the Straight's centroid (−124, 42). Score 100 + ≤ 50 speed bonus by server receipt time; one answer per question. Payout
60/40/25 top 3, 10 for ≥ 1 correct; once per user per NY night (trivia_award RPC). Debug: `?trivia=now` (server needs TRIVIA_DEBUG=1
or NODE_ENV≠production).

## 14. Eco-Market Sim ☑ (server/src/market.ts + CampusRoom, shared/market.ts, client/src/ui/market.ts (Phone → Market), net.ts marketHello/marketSub/marketPlace/marketCancel/onMarket, client/src/progress/inventory.ts, server/src/auth.ts loadEconomy/marketSettle, supabase/migrations/0006_cosmetics.sql market_settle; QA: scripts/qa/market.cjs)
Players list cosmetic items they own; market with limit orders (server-matched), price chart, daily volume; no real money, no cash-out.
Built: one global in-memory exchange (module singleton shared by every CampusRoom instance), a book per item: limit buy/sell,
price-time priority, fills at the resting order's price, partial fills, cancel. Escrow: a sell order locks its units, a buy order
locks price × remaining Bux; every fill re-checks both sides. Seller pays a 2 % fee (≥ 1 Bux), destroyed as a Bux sink. Limits:
10 open orders, qty ≤ 10, 10-action burst refilling 2/s, integer prices 1–100 000. History: last 500 trades + hourly OHLC candles
(7 days) per item, 24 h volume/change. Signed-in players ("live" realm) load balance + inventory from Supabase and every fill is
settled by the service-role `market_settle()` RPC (atomic item + Bux transfer, re-checks ownership/funds, logs `market_trades`);
fill messages go out only after it succeeds, otherwise the fill is rolled back and the failing side's order pulled. Open-world players ("guest"
realm on the wire) only trade with each other: they claim their local preview balance/inventory and apply fills to localStorage (trust
caveat: open-world trades are cosmetic-only on local state). Phone → Market: item list (last, 24 h change, volume, bid/ask), item page
with an SVG price chart, depth, limit buy/sell form with fee preview, your open orders with cancel.
Follow-ups: persist open orders + candles (rebuild history from `market_history`), multi-instance servers need a shared book (Redis).

## 15. Cosmetics shop ☑ (shared/cosmetics.ts, client/src/ui/store.ts (Phone → Store), client/src/progress/inventory.ts, client/src/avatar_items.ts + avatar.ts, ui/creator.ts, progress/bux.ts debitPreview, supabase/migrations/0006_cosmetics.sql items/inventory/buy_item)
24 original items (no university marks, no brands), 40–600 Bux: 6 hoodie colours, 6 hats (bucket, earmuffs, pom beanie), 4 scarves,
4 backpacks, 1 goose-plush backpack charm (the golden one is retired, migration 0011), 2 glasses; 4 numbered limited editions (supply 25–120) for the market. Open world:
preview Bux (debitPreview refuses overdraft and Bux held by market bids) + localStorage `gt_inv_v1`; signed in: `buy_item()` RPC
(atomic ledger debit, numbered-supply serials, one shop copy per item while owned). Avatar: all worn items merge into ONE
vertex-coloured mesh in body space (one extra draw call, shared material); shop packs replace the default pack. Creator shows owned
items; unowned ones are locked with their price. Items sold on the market are taken off automatically.
Follow-up: an in-world shop counter inside the Cornell Store building opening the same view; server-side check that a broadcast
look only uses owned items.
