# Gorge Town — Story Mode ("Four Years on the Hill")

A 4-year single-player arc layered over the open world: **Freshman → Sophomore → Junior → Senior → Commencement**, in
eight semesters plus a commencement chapter, ~3–6 hours. Everything happens on the real campus with the existing
activities, plus a handful of lightweight objectives (go, enter, talk, find, decorate, attend, choose, wait).
Free roam stays exactly as it is today; Story is a mode you pick after the avatar creator and can toggle in
Phone → Settings (or Phone → Story).

Code: `client/src/story/**`. Save: localStorage `gt_story_v1`. Server: `supabase/migrations/0009_story.sql`.
QA: `scripts/qa/story.cjs` (chapter 1 through the real UI), `scripts/qa/story_ff.cjs` (fast-forward through all 4 years + Commencement), `scripts/qa/db/story.sql` (server claims, run by `db_test.sh`).

## 1. The loop

Each semester is a **chapter**:

1. **Title card** — "FRESHMAN FALL · CHAPTER 1 — Welcome to the Hill", with a one-line dek.
2. **Texts and calls** from the recurring cast arrive in the Phone's Story inbox (and as toasts).
3. **Required quests** unlock one after another. Each is 1–3 objectives on real campus locations. The HUD tracker
   shows the current objective, a distance and a direction arrow; a light beam marks the spot in the world.
4. **Side quests** (optional) are open all semester and stay open afterwards: bonus points, gifts and lore.
5. **Transcript** — when the last required quest is done, the semester's grade report appears: courses, credits,
   grades, term GPA, points by track. Then the next chapter's title card.

## 2. Scoring

| What | How | Why it feels Cornell |
| --- | --- | --- |
| **Credits** | Courses are attached to required quests. Every semester is worth 15 credits; 8 × 15 = **120**, Cornell's real minimum to graduate. | Real number |
| **GPA** (4.3 scale, A+ = 4.3) | A course linked to a graded activity (prelims, the shelver shift, the 400 m…) takes its grade from the attempts it took to pass: first try A, second A-, third B+, then B. Beat the quest's "A+ score" for an A+. Other courses are S/U (S, not in GPA). | Cornell's A+ is 4.3 |
| **Big Red Points** in five tracks: Academics, Social, Athletics, Exploration, Dorm life | Quest rewards; +10 (pass +15) for any activity finished during Story (≤ 3 per activity per semester); +5 per lost ID or plaque found. | Well-roundedness |
| **Bux** | Quest rewards pay normal Big Red Bux (preview wallet offline, server ledger online). Graduation pays a gift. | Existing economy |

**Graduation requirements** (Phone → Story → Requirements) mirror the real ones:

- **Swim Test** — pass the swim test at Helen Newman (freshman fall). Real requirement.
- **Physical Education** — two PE credits: Track at Barton (`run_400`) and Skating at Lynah (`lynah_shootout`), or an
  Outdoor Education gorge hike for Outing Club members. Real: two PE classes.
- **First-Year Writing Seminars** — two (freshman fall and spring).
- **120 credits.**
- **Your college's capstone** — Engineering senior design, Arts & Sciences honors essay, Hotel's student-run
  hotel weekend, CALS capstone.
- **6,000 Big Red Points.** Required quests (≈5,000 before the degree audit) plus choices and activity bonuses get you close; a handful of side quests closes the gap.

**Graduation score** = points + 250 × GPA. Honors: *cum laude* 7,600 · *magna cum laude* 8,200 · *summa cum laude*
8,800. Commencement pays a gift of 500 Bux + 20 per side quest completed (once; derived server-side online).

## 3. Onboarding (Chapter 1 opener)

1. After the avatar creator: **"How do you want to play?"** — *Story Mode: four years, one diploma* / *Free roam*.
2. Story: a **letterboxed cinematic** — the player is placed on North Campus between Robert Purcell and the Low
   Rises, the camera's real world runs behind the bars, and typewriter captions roll: "AUGUST. ITHACA, NEW YORK." —
   "Move-in day on North Campus." — "Orange carts, a line for the elevator, and a goose that has seen this before."
3. **"Where are you living?"** — type a residence hall (fuzzy matched: "dickson", "mlc", "ganedago"…), pick one of
   the 12 North Campus halls from the list, or **Surprise me** for a random one. First-years live on North; typing a
   West or Collegetown hall gets a gentle "that's for later years" and the closest North match.
4. That sets the home dorm (`dormState.moveIn`) and drops a **move-in box** into storage (pennant, lake print, desk
   lamp, succulent trio). First quest: **Unpack** — go to your room and place 2 things.
5. **Text from Maya (your RA)**: floor meeting out front. Then the First Week proper.

## 4. The cast (invented; illustrated initials only)

| Who | Role | Arc |
| --- | --- | --- |
| **Maya** | Your RA on North | Floor meetings, care, the swim-test nag; senior year she's a grad TA and asks you to mentor a frosh. |
| **Riley** | Your freshman roommate | Cereal wars, the 2 a.m. desk lamp; you choose how to handle it (Social). Later your West housemate, Collegetown landlord drama, and the one who cries at commencement. |
| **Jordan** | Pre-med, 3 alarms set | Study partner; Olin carrels, finals, the prelim schedule. |
| **Sam** | Engineering, hasn't slept | Prelims in Barton, Duffield all-nighters, the capstone bridge. |
| **Priya** | Hotelie | Dairy Bar runs, Statler, Hotel Ezra Cornell-style student-run weekend. |
| **Dev** | Hockey superfan | Lynah, Harvard weekend (rubber fish only), Homecoming at Schoellkopf. |
| **Prof. Alvarez** | Your faculty advisor | Convocation, choosing/declaring, the transcript, the diploma. |
| **Nia** | Club president | ClubFest in Barton; club quests each year. |
| **Family chat** | Home | Care packages (room upgrades), "are you eating?" |
| **Theo** | A lost first-year | Senior fall: you mentor him — the story comes full circle. |
| **campus goose (unverified)** | A goose with a phone | Occasional threats. Comic relief. |

## 5. Choices

- **College** (Convocation, freshman fall): Engineering · Arts & Sciences · Hotel Administration · CALS. Each has its
  own course quest every semester (different buildings, activities and course titles) and capstone.
  Sophomore spring lets you **declare** (keep) or **internally transfer** (switch) — a real Cornell option.
- **Club** (ClubFest in Barton, sophomore fall): Outing Club (gorge walks, PE credit) · Chimes crew (McGraw
  Tower) · Pep band (Lynah) · Astronomy society (Fuertes) · Culinary society (Morrison/stir-fry). Club quests in
  sophomore, junior and senior years.
- **Roommate moments** (dialogue choices): kind / direct / avoid. They change Social points and later texts.
- **Housing**: freshman year on **North** (pick), sophomore year move to **West Campus** (a Gothic or one of the five
  Houses), junior year to **Collegetown** (Cascadilla Hall or Sheldon Court) or stay West, senior year keep or move.
  Each move resets the layout for that room template (decor goes back to storage) and a family care package arrives —
  that's the room-upgrade path: string lights (soph), bookshelf (junior), record player (senior).

## 6. Semester outline (required quests → side quests)

**Y1 Fall — Welcome to the Hill.** Move-in → Unpack (decorate 2) → Floor meeting (Maya, Riley at your hall) →
New Student Convocation at Schoellkopf (choose college) → ID card at Day Hall → **Swim Test** → First prelim in
Barton → First-Year Writing Seminar (Goldwin Smith + find 3 IDs/plaques for sources) → The Chimes for first-years.
*Sides:* Dairy Bar run (Priya), first gorge walk (suspension bridge — stay on the trail, no swimming), Arts Quad
statues tour, free food (random event).

**Y1 Spring — Winter on the Hill.** Snow on the slope (sled, or climb Libe Slope if there's no snow) → Track PE at
Barton (**PE 1**) → College course II → Second writing seminar (Uris Library) → Harvard weekend at Lynah (fish toss)
→ Roommate talk (choice) → Dragon Day (build in Rand if it's the week, else watch the route on the Arts Quad and
talk to the build crew) → Finals at Olin → Housing lottery (West Campus). *Sides:* stargazing at Fuertes after dark,
Trivia Night at Willard Straight, find 5 lost IDs.

**Y2 Fall — Down the Slope.** Move to West (decorate 3) → ClubFest in Barton (choose club) → Club quest →
Homecoming field goals at Schoellkopf → College course III (prelim) → Riley's housemate meeting. *Sides:* catch the
TCAT, Dairy Bar, Snowball fight (live event), plaque hunt.

**Y2 Spring — Lake Effect.** Declare or transfer (Alvarez at Day Hall) → Skating PE at Lynah (**PE 2**) → Mann
Library shelving job → College course IV → Botanic Gardens study break → Finals at Uris Library.
*Sides:* Beebe Lake gorge walk, Trivia Night, stargazing.

**Y3 Fall — Collegetown.** Move to Collegetown (decorate 4) → Catch the bus (TCAT) → Become a tour guide (tour_guide)
→ Club leadership → College course V → Harvard weekend II (shootout). *Sides:* Dairy Bar, Chimes requests, find IDs.

**Y3 Spring — Thaw.** Career fair in Barton (talk to a recruiter) → College research (lab/kitchen/dairy) →
Dragon Day III → First warm day on the Arts Quad → Night at Fuertes (time-of-day gate) → Prelim season.
*Sides:* gorge walk loop, snowball fight, slope sprint.

**Y4 Fall — Last First Day.** Senior room (decorate 5) → Capstone kickoff → Mentor Theo on North (callback to
move-in) → Homecoming one more time → Club send-off → One more climb up McGraw Tower. *Sides:* Botanic Gardens, Dairy
Bar, tour guide encore.

**Y4 Spring — The Last Prelim.** Capstone (graded) → Last Dragon Day → Senior Dairy Bar → **Slope Day** on Libe
Slope (music, water and sunscreen; no alcohol in this game) → Cleared for graduation (requirements check).

**Commencement.** Walk to Schoellkopf, talk to Prof. Alvarez, and the ceremony plays: name called, diploma, **cap
toss** (mortarboards and confetti), then the **credits roll** while the camera's real campus drifts past
(Schoellkopf → Libe Slope → McGraw Tower → the suspension bridge → Beebe Lake → the Arts Quad), ending on the diploma
card: name, college, GPA, honors, points, Class of YYYY. Story stays open afterwards as a free-roam alum
("Legend" rank still comes from the normal Rank system).

## 7. Objective types (data-driven, `client/src/story/types.ts`)

| kind | params | done when |
| --- | --- | --- |
| `go` | `at` place (fac, x/z/r, or `"home"`) | player within r (building: radius + 8 m) |
| `enter` | `fac[]` | inside any of those buildings |
| `room` | — | in your own dorm room (`dormState.current === "own"`) |
| `play` | `key`, `pass?`, `min?`, `aplus?` | that activity finished (passed / score ≥ min) |
| `collect` | `n` | n lost IDs/plaques found since the objective began |
| `decorate` | `n` | ≥ n decor items placed in your current room |
| `talk` | `npc`, `at`, `lines[]`, `choice?` | dialogue finished (and choice made) |
| `event` | `id` (trivia, snowball, free_food, tourist, dragon) | took part (paid) in that live/random event |
| `time` | `from`, `to` (Ithaca hours), `at?` | real Ithaca hour in window — or "Wait it out" after 20 s on the spot |
| `choice` | `id`, `options[]` | option picked (stored in `choices`) |
| `dorm` / `move` | campus | home dorm picked on that campus |
| `any` | `of[]` | any one sub-objective done (calendar-gated activities always have a fallback) |
| `reqs` | — | all graduation requirements met |
| `ceremony` | — | commencement finale played |

Quests: `{ id, title, from, sms, objs[], reward: { pts, track, bux, gift? }, course?, req?, only?, side? }`;
`only: { college?, club? }` makes a variant. Chapters list required quests in order and side quests.

## 8. Save, sync, validation

- `gt_story_v1`: `{ v, mode, ch, done{}, prog{}, choices{}, grades{}, pts{}, plays{}, inbox[], dorms[], startedAt, gradAt }`.
- Online (`0009_story.sql`): `story_quests` (seeded from the client data by `scripts/story_seed.mjs`; variant rows
  `quest.variant` share an `ord`), `story_progress` (next required `ord`, `updated_at`) and `story_claims`
  (one row per quest). `claim_story_quest(p_quest)` follows `claim_mission_step`: sign-in, **order** for required
  quests, **once** per quest (side quests too), activity goals need a valid `activity_session` (score ≥ `min_score`)
  since the previous claim, decorate goals check `dorm_rooms.layout` item count, collect goals check `collected`;
  then pays the fixed reward through `_credit` and grants gift decor into `owned_decor`.
  `graduate_story()` requires the final required ord and pays the graduation gift once.
- Offline: everything local; Bux via the preview wallet.

## 9. UI

- **Tracker** (top-left, under the place title): chapter kicker, quest title, objective, distance, bearing arrow,
  buttons: *Travel* (fast travel, like the Phone's Go), *Talk/Decide/Wait* when relevant. Collapsible.
- **World beacon**: a soft carnelian light column + ground ring at the target.
- **Title card**, **dialogue card** (initials avatar, name, role, lines, choices), **choice card**, **dorm picker**,
  **transcript**, **graduation + credits**, **mode chooser**, **cinematic captions**.
- **Phone → Story** tab: chapter, current objective, quests (track a side quest), inbox threads with initials
  avatars, requirements checklist, transcript, Story/Free roam switch. Settings also has the switch.

## 10. Content rules

No alcohol or drug mechanics anywhere (Slope Day is music, water and sunscreen). Gorges: stay on the trail, never
swim — the game says so when you visit. All characters invented; avatars are coloured initials. No logos, seals or
wordmarks; generic carnelian red only. Facts used are the real ones (Swim Test, PE, 120 credits, prelims in Barton,
ClubFest and career fairs in Barton, Convocation and Commencement at Schoellkopf, Dragon Day by first-year
architects, the Chimes, Harvard fish, Slope Day on the last day of classes).

## 11. Hooks into the rest of the game

All wiring is in `extras.ts` (marked `// STORY`): `story.update(dt)` every frame (before the indoor early return),
`story.onActivity` from `onActivity`, `story.onPay(reason)` from the shared `pay()`, collectibles, the prompt override
(story prompts yield to plaques/events), the mode chooser after the creator, a Phone "Story" tab and a Settings row
(`ui/phone.ts` gained an optional `settings.extra` render hook). `dorm/halls.ts` gained the two Collegetown halls.
No edits to `main.ts`, `player.ts`, `avatar.ts`, `world/**` or `interiors/**`.
