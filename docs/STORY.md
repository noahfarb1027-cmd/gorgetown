# Gorge Town — Story Mode ("Four Years on the Hill")

A 4-year single-player arc layered over the open world: **Freshman → Sophomore → Junior → Senior → Commencement**, in
eight semesters plus a commencement chapter, ~3–6 hours. Everything happens on the real campus with the existing
activities, plus a handful of lightweight objectives (go, enter, talk, find, decorate, attend, choose, wait).
Story Mode is one of the two ways into the game (docs/SPECS.md §0): "Are you at Cornell?" → Yes → "Story Mode or Open
World?" → Story Mode → Cornell email → code. Signed in on a browser, it's "Continue Story" (one tap) from then on.
There is no in-game Story / Free roam toggle any more: the open world is the free roam, and switching goes back
through the landing card (Settings → Play).

## 0. Your student and your save (`story/account.ts`, `supabase/migrations/0015_story_account.sql`)
- First Story entry on an account: the creator, once ("Make your student", no *Later*); the look is locked to the
  account (`set_story_look`). It never shows again for that account, on any device. After that only owned store items
  change (`wear_cosmetics`, from Phone → Store "Wear"); Settings → Character only points there.
- **Progress never resets on its own** (the story is ~3 h, played once over many sessions). The account holds one save
  bundle in `story_saves` (`save_story(p_save, p_at)`, newest wins): `{ v: 2, at, story: <gt_story_v1>, keys: {missions,
  collectibles, home dorm + layout, inbox, …}, pos: <last outdoor x/z> }`. It is pulled before the engine loads on
  every Story sign-in (any browser) and pushed on every story save (quest step, choice, text; ~2 s throttle), every
  30 s and on page hide (a keepalive request). You spawn where you last were outdoors. The device's localStorage copy
  is a cache, and the migration source for saves from before. Rewards are still claimed one by one through
  `claim_story_quest` (§8) — the save is never trusted for Bux; wallet and owned decor are server-side already.
  The yearbook travels too (captions always; photos while the bundle stays small, else they stay on the device).
- Settings → Play → **Restart Story Mode**: a confirmation (tick "I understand…", then *Erase and restart*) →
  `restart_story()` (look + save cleared; `story_progress` / `story_claims` kept, so quest rewards never pay twice) →
  this device's Story keys are wiped → reload → the creator again → move-in day. Bux, items and decor stay.
- Until 0015 is applied the lock falls back to `profiles.look` (the creator still shows only while it is empty) and the
  save stays on the device. 0015 is additive: it does not revoke the 0001 `profiles.look` column grant, so the lock is
  enforced by the RPCs and the client, not yet by Postgres permissions.
- Per-character localStorage keys are read and written as `gt@<user id>:<key>` in Story Mode (`mode.ts scopeStory`),
  so the open-world character on the same device is untouched. The first Story entry on a device adopts progress from
  before the two modes once (a signed-in player's, never an old guest's).

Code: `client/src/story/**`. Save: localStorage `gt_story_v1` (+ `gt_story_yearbook_v1` for photos). Server: `supabase/migrations/0009_story.sql` + `0010_story_v2.sql` + `0012_story_branches.sql` (§5b).
QA: `scripts/qa/story.cjs` (chapter 1 through the real UI, incl. the mode chooser and intro card, the move-in sweep, unpack coach, an encounter, a branch card and the yearbook), `scripts/qa/story_clarity.cjs` (chooser + intro at desktop and phone size, §3), `scripts/qa/story_ff.cjs` (fast-forward through all 4 years + Commencement on divergent branch paths), `scripts/qa/story_guide.cjs` (objective guidance + two branch routes end to end), `scripts/qa/story_balance.mjs` (points table + balance checks, §2), `scripts/qa/db/story.sql` (server claims, run by `db_test.sh`).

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
- **Your college's capstone** — one per college (§12): Engineering senior design, A&S honors essay, Hotel's
  student-run hotel weekend, CALS poster, AAP final jury, Bowers hackathon, HumEc design/nutrition project, ILR mock
  negotiation, Brooks policy brief, Dyson business pitch.
- **6,400 Big Red Points.** Required quests plus their activity bonuses get every path to 87–89 % by the degree
  audit; choices, a few side quests or encounters close the gap. Doing *everything* by the end of junior year still
  leaves you short (max 6,195), so it can't be wrapped up early.

**Graduation score** = points + 250 × GPA. Honors: *cum laude* 7,900 · *magna cum laude* 8,500 · *summa cum laude*
9,100 (summa needs nearly every side quest and encounter plus mostly A/A+ grades).

**Balance table** (`node scripts/qa/story_balance.mjs [--md]`, which bundles the quest data with esbuild and walks all
10 colleges × 19 clubs × 12 story branches (Riley close / mended / apart × sophomore focus books / scene × summer
intern / research; §5b) = 2,280 paths; points before the degree audit):

| Year | required (worst picks) | best-pick bonus | activity bonus | side quests (+play) | encounters (avg) |
| --- | --- | --- | --- | --- | --- |
| Freshman | 1460–1480 | 50–70 | 105–135 | 580 | 93 |
| Sophomore | 1220–1240 | 0–20 | 90–120 | 525 | 93 |
| Junior | 1240–1260 | 20–40 | 90–135 | 450 | 63 |
| Senior | 1230–1260 | 10–40 | 90–120 | 620 | 40 |

| Path total by the audit | min–max over 2,280 paths | vs 6,400 |
| --- | --- | --- |
| Required + activity bonus, worst picks, no sides | 5,595–5,750 | 87–90 % |
| "Reasonable" (average picks, half the sides/encounters) | 6,893–7,023 | +493–623 slack |
| Everything | 8,190–8,295 | |
| Everything by the end of junior year | 6,155–6,245 | < 6,400 ✓ |

Per college the spread is ≤ 90 points (AAP lowest, Engineering/CALS/Hotel highest — only from how many graded
activities their course quests use); clubs move a path by ≤ 55; the story branch by ≤ 10 (the worst pick of the
cereal talk). Freshman required rose by 20 (the sophomore-focus pick at finals), junior by 30 (the summer pick at the
career fair); senior sides by 70 (Theo's follow-up, one variant per piece of advice). The script fails if any path can't
make it with reasonable play, if required quests alone suffice, if it's reachable by junior year, if a variant slot
(college, club or branch) pays unevenly, or if any branch is missing a required slot. Commencement pays a gift of 500
Bux + 20 per side quest completed (once; derived server-side online).

## 2b. Every step earns its place (minigame variety, no filler)

The owner's rule: no grinding the same thing and no "walk here, sit and think". `node scripts/qa/story_balance.mjs`
walks every path (college × club × branch) and fails the build on any of these:

- **Prelims: exactly 4 per path**, about one a year: the first prelim in Barton (freshman fall; AAP's first desk crit
  instead, so AAP gets its arch-history prelim sophomore spring), the Physics II prelim (sophomore fall, after Jordan's
  study group or Nia's open house), the junior-fall prelim in your major, and a senior capstone exam (y4f_cap or
  y4s_cap). Every other study beat is a different minigame that fits the place: the shelver at Mann, a tour from the
  Arts Quad, the Dairy Bar for ag / nutrition / wages fieldwork, the TCAT to an 8:40, the slope sprint to an 8 AM
  final, stargazing at Fuertes, the finals-week chimes, the Barton 400.
- **Lost IDs / plaques: at most 2 hunts per path** (today one: the freshman writing seminar, 3 sources). The lost-ID
  grind side quests are gone.
- **No minigame twice in a row** in the required sequence, with every `any` on its preferred option and on its
  fallback (no dragon week, no snow).
- **No filler step.** Each step is a minigame (`play`), a live event, decorating / a hunt, a real choice (`choose`, or a
  `talk` that ends in one, worth points and remembered), a housing pick, or a short story **reveal** flagged in the data
  with `reveal(step, "why")` (kit.ts), capped at 4 a year. Walks, "enter X", greetings and clock waits were folded into
  the step that matters (the talk / play pin leads you to the place) or turned into choices; time-of-day comes from the
  story clock (`clock.ts` HOUR / PLAY_HOUR by quest id) instead of "wait until 7 PM" steps.
- **Decorating is a beat once** (freshman unpack). Moving halls carries your layout over: `dorm/state.ts carryLayout`
  rescales it to the new room type and the room fits it on entry (anything that can't fit goes to storage, never lost);
  later moving days give new decor instead.

Server: `supabase/migrations/0016_story_order.sql` brings the server's required order back in line with the client's
after the Day Hall ID quest (`y1f_id`) was removed: it is retired (`story_quests.retired`, refused by
`claim_story_quest`), every later ord moves down one, and so does every mid-story player's progress.
`0017_story_minigame_variety.sql` moves the changed beats' server goals to the new minigames (ids, ords and Bux
unchanged) and retires the lost-ID side quests. `scripts/qa/story_order.ts` dumps the client order to
`scripts/qa/db/story_client_order.sql`; `scripts/qa/db/story.sql` checks the server against it. Rollback:
`supabase/rollback/0017_story_minigame_variety_down.sql`, then `0016_story_order_down.sql`.

## 3. Onboarding (Chapter 1 opener)

1. *(Retired with the two modes — the landing card is the chooser now.)* After the avatar creator: **"How do you want to play?"** (`modeChooser` in `story/ui.ts`; play-test feedback: say
   up front what you're getting into). Two cards, each with a line of tags:
   - *Story Mode — four years, one diploma*: a guided campaign from **Move-in Day to Graduation**, about **3–6 hours**
     (`STORY_HOURS`); quests on the real campus, a roommate and friends, and **choices that change your path**. Saves
     your progress; free roam is still there when you want it. Tags: Guided quests · Characters · Choices that matter
     · Saves progress.
   - *Free roam*: the open campus with no objectives — every minigame and live event, earn and spend Bux, decorate
     your dorm, play with friends online. Tags: Open campus · Minigames · Bux · Multiplayer · No objectives.
   - Footer: "Switch any time: the Phone button (or Tab) → Settings → Game mode. Story progress waits for you on this device."
   The Phone → Story tab (free-roam view) uses the same wording.
2. Story: the **intro card** (`storyIntro`, "Story Mode · Before you move in — Four Years on the Hill"): the premise
   (you're a first-year; it's move-in day; eight semesters and Commencement, about 3–6 hours), **Riley** (initials
   avatar, the personality rolled for this story, "how you treat Riley changes the story, all the way to graduation"),
   *Your choices shape your path* (cards marked "◆ This will be remembered" change later quests, people and places),
   *How it plays* (tracker, Travel, texts) and *Take a break, or leave* (nothing is on a timer, it saves as you go;
   Settings → Play → Switch to open world; *Continue Story* on the landing card brings you back). Buttons: **Start
   move-in day** · **Not now — back to the title** (the landing card).
3. Then a **letterboxed cinematic** — the player is placed on North Campus between Robert Purcell and the Low
   Rises, the camera's real world runs behind the bars, and typewriter captions roll: "AUGUST. ITHACA, NEW YORK." —
   "Move-in day on North Campus." — "Orange carts, a line for the elevator, and a roommate you haven't met yet."
4. **"Where are you living?"** — type a residence hall (fuzzy matched, plus nicknames: "dickson", "ckb", "rbg",
   "lr7", "jam", "llc"…), pick one of the 21 first-year halls and program houses from the list (§12), or **Surprise
   me** for a random one. First-years live on North; typing a West, co-op or Collegetown place gets a gentle "that's
   for later years".
5. That sets the home dorm (`dormState.moveIn`) and drops a **move-in box** into storage (pennant, lake print, desk
   lamp, succulent trio).
6. **The move-in sweep** (`moveInSweep` in engine.ts, shots in `story/cine.ts`): a letterboxed camera move over your
   actual hall — a high establishing shot circling in (caption: hall name + area; the first yearbook photo is taken
   here), a swoop down to its real main entrance ("Room 2xx"), a fade, and the cut into your own room with a short
   dolly-out ("Empty — for now."). ~7 s of camera time on wall-clock time (the room load comes on top), any key / click
   / tap or *Skip* jumps straight into the room. The camera is overridden after `player.tick` each frame, so nothing
   in main.ts changes; player input is frozen while it plays.
7. **Guided unpack** (`UnpackCoach`): while Unpack asks for 2 placed things in your room, a small card walks you
   through the real dorm builder — Step 1 *Decorate* (the button pulses), Step 2 pick something from the move-in box,
   Step 3 click the floor / a wall and *Place* — with a 0/2 counter. It disappears once both are placed.
8. **Text from Maya (your RA)**: floor meeting out front. Then the First Week proper.

Screenshots (`node scripts/qa/story_clarity.cjs`, GT_QA_DOCS=1): `docs/screens/story2-chooser-desktop.png`,
`story2-chooser-phone.png` (390×844, touch), `story2-intro-desktop.png`, `story2-intro-phone.png`,
`story2-remember-desktop.png` / `-phone.png` (a branch card) and `story2-recap-desktop.png` / `-phone.png` (Phone →
Story → Record, "Your choices").

## 3a. Move-in orientation: the locked opening (`story/tutorial.ts`, `story/quests/tutorial.ts`)

Play-test feedback: the opening was too open — you were dropped on campus with everything available before learning
anything. Story Mode now opens like a well-made open-world game: one thing at a time, each step checking that the
action really happened (never a timer), the rest of the game unlocking as you go. Maya, your RA, runs it on move-in day.

| # | Group | Step (verified by) | Unlocks after |
|---|---|---|---|
| 1 | Controls | Walk (10 m walked: WASD / arrows, or the joystick) → Look around (camera turned ~75°: mouse drag + scroll zoom / finger drag) → Run (1.4 s at a sprint: Shift + W, or » with the joystick) → Jump (a real jump: Space / ⤒) | — |
| 2 | Waypoint | Follow the pin + light column to the move-in carts (Maya waits there) | — |
| 3 | Interact | Talk to Maya (E / tap the prompt) → walk through Robert Purcell Community Center's doors ("keys first") | — |
| 4 | Fast travel | Press **Travel** in the tracker → the Dairy Bar. No Phone / Inbox / map chore steps (A10): getting the keys unlocks them, Maya's keys text arrives as a toast ("texts land in your Phone, next to the campus map") and the Travel card's small print names their buttons | Phone, map, Travel (all at once, on the keys) |
| 5 | Activity | Serve cones at the Dairy Bar (any score) | that one minigame (from step 4) |
| 6 | Your room | Maya's move-in text pops up → *Choose your hall* → the move-in sweep → Unpack (decorate 2, the unpack coach) | Store + Market |
| 7 | Campus opens | "Campus is open" card | everything else: every minigame, the other Phone tabs, live events (free food, visitors, buses, trivia, snowball, the dragon), free-roam mission toasts, side-quest invites, campus encounters |

- **Gates** live in `lock.ts` (`featureLocked(f)`): the Phone button / Tab, the map (M, Campus map, Inbox "Show on map"),
  the tracker's Travel, the Store/Market tabs, the other Phone tabs, other minigames (main.ts `playActivity`), the
  events director and mission toasts (extras.ts). Locked buttons are dimmed with a 🔒 and answer with a toast saying
  when they open. Free roam never locks anything (the engine's lock source only answers in Story Mode).
- **Soft boundary** (steps 1–4): past 120 m from the carts the card says the way back and the pin points there; 45 m
  further (or 25 s outside) a move-in volunteer walks you back in with a toast. No invisible walls.
- **The card** (`.sy-tut`): "Orientation · n of 8 · group", the step, the real key glyphs (or the touch control, which
  pulses), a progress bar for walk / look / run, 8 progress dots and **Skip tutorial** (also in the tracker). Skip asks
  to confirm, then everything unlocks and move-in starts with Maya's text.
- **Never re-locked**: progress is the story save (`tut: "orient" | "home" | "done"`, step in `prog.tut_orient`). Saves
  from before the orientation load as done; finishing or skipping also sets the device flag `gt_tut_done`, so "Start
  over" doesn't repeat it; signed in, server progress (any claimed quest, `story_progress.ord > 0`) marks it done. The
  orientation is a virtual quest — never claimed, so the server's quest order is unchanged (no DB change).
- `?tut=0` (QA bots that script chapter one) counts it as skipped. QA: `node scripts/qa/story_tutorial.cjs`
  (desktop + phone, skip, free roam); screenshots `docs/screens/tut-*.png`.

## 4. The cast (invented; illustrated initials only)

| Who | Role | Arc |
| --- | --- | --- |
| **Maya** | Your RA on North | Floor meetings, care, the swim-test nag; senior year she's a grad TA and asks you to mentor a frosh. |
| **Riley** | Your freshman roommate (personality rolled per story: night owl, neat freak, plant parent, music head) | The room pact (§14), cereal wars, the 2 a.m. desk lamp; how you handle it decides Riley's arc (§5b): a friend all four years, a friendship you mend at Willard Straight, or someone you drift apart from — and whether Riley is in the stands at Commencement. |
| **Jordan** | Pre-med, 3 alarms set | Study partner; Olin carrels, finals, the prelim schedule. |
| **Sam** | Engineering, hasn't slept | Prelims in Barton, Duffield all-nighters, the capstone bridge. |
| **Priya** | Hotelie | Dairy Bar runs, Statler, Hotel Ezra Cornell-style student-run weekend. |
| **Dev** | Hockey superfan | Lynah, Harvard weekend (rubber fish only), Homecoming at Schoellkopf. |
| **Prof. Alvarez** | Your faculty advisor | Convocation, choosing/declaring, the transcript, the diploma. |
| **Nia** | Club president | ClubFest in Barton; club quests each year. |
| **Family chat** | Home | Care packages (room upgrades), "are you eating?" |
| **Theo** | A lost first-year | Senior fall: you mentor him — the story comes full circle; senior spring he shows you what he did with your advice (§5b). |

## 5. Choices

- **College** (Convocation, freshman fall; a choice card after Prof. Alvarez's lines): all ten undergraduate colleges
  and schools (§12). Each has its own course quest every semester (its real buildings, activities and course titles)
  and its own capstone. Sophomore spring lets you **declare** (keep) or **internally transfer** (switch) to any other
  college — a real Cornell option (Bowers: "affiliate with a Bowers major").
- **Club** (ClubFest in Barton, sophomore fall): 19 student activities (§12). Club quests in sophomore, junior and
  senior years.
- **Balance**: every variant of a slot pays the same: course quests 120/120/120/120/120/130/140 points and a 160-point
  capstone (1,030 per college, 530 Bux), club quests 90/100/90. A variant whose own choices can add points gives that
  much less as its reward (`even()` in `quests/kit.ts`), so no college or club is worth more than another.
- **Typed fields**: the dorm picker and any long choice card (colleges, ClubFest) take a typed name and common
  nicknames (`ALIAS` and `OPT_ALIAS` in `story/ui.ts`): "humec", "ilr", "aap", "dyson", "nolan", "hotel", "brooks",
  "bowers", "cis", "eng", "cals", "a&s"; "brmb", "sun", "rotc", "solar car", "coe", "psc"…; "ckb", "rbg", "lr7",
  "wari", "whitby", "redbud", "th", "ctown", "greek"…
- **Roommate moments** (dialogue choices): kind / direct / avoid. They change Social points and later texts.
- **Housing**: freshman year on **North** (a first-year hall or program house), then every year from sophomore fall
  any upper-year home (§12): West Campus (the Gothics, the five Houses), North's sophomore halls, program houses and
  Townhouses, the eight co-ops, Collegetown, or a fraternity/sorority house (housing only, no chapter names, no
  parties). The housing-lottery "vibe" in freshman spring lists that kind first. A move is a chapter transition: a
  **Moving day** card, then you're at your new hall's door.
  Each move resets the layout for that room template (decor goes back to storage) and a family care package arrives —
  that's the room-upgrade path: string lights (soph), bookshelf (junior), record player (senior).

## 5b. Branches: choices that change what comes later

Play-test feedback: "it shouldn't be so linear." Five branch points (plus the college and club choices) now change
which quests you get, with whom and where — not just points. Every branch keeps every required slot (the variants of
a slot share its server `ord`, so the claim order is unchanged), pays the same (`story_balance.mjs` checks both), and
is completable. A branch card shows **"◆ This will be remembered."** with a line saying what it affects
(`ChoiceDef.remember`, `.sy-remember`), and a toast repeats it after the pick.

Mechanics: `Quest.only.branch` (types.ts) filters a variant by `branchOf(save, key)` (state.ts), which derives the
branch from `choices`; variant ids are `<slot>.<branch>` (`y2f_house.rift`, `y4s_cap.eng.research`) and sit next to
their slot's other variants. Older saves land on the original quests (`none` / `close`). `story/branches.ts` holds the
"remember when…" texts (sent once when a semester opens), the key-decisions recap (yearbook page at Commencement,
Phone → Story → Record "Your choices") and the Commencement epilogue (who's in the stands, what comes next).

| # | Choice (when) | Branches | What changes later |
| --- | --- | --- | --- |
| 1 | **The cereal talk with Riley** (`y1s_roomie`, freshman spring) | kind / agreement / ask Maya → **close**; "sure, sure" → **drift** | close: sophomore *House Meeting* on the West terrace (`y2f_house`), junior *First Warm Day* with Riley, *Slope Day* with Riley, *The Last Walk* montage, Riley in the stands with a sign. drift: sophomore fall is **Riley Went Quiet** (`y2f_house.rift`, Maya → find Riley at Willard Straight) — choice 2. |
| 2 | **Finding Riley again** (`y2f_house.rift`, sophomore fall, drift only) | apologise → **mended**; let it go → **apart** | mended: *First Warm Day* callback ("you found me at the Straight", `y3s_warm.mended`), Slope Day and The Last Walk with Riley, Riley at Commencement with two coffees. apart: *First Warm Day* with Jordan and new friends (`y3s_warm.apart`), *Slope Day* with Dev (`y4s_slope.apart`), no last walk — instead **The Unsent Letter** (`y4s_s_walk.letter`: sunset on the suspension bridge; send it and Riley comes to Commencement, keep it and Riley watches the livestream). |
| 3 | **What sophomore year is about** (`y1s_finals`, after the freshman final) | **books** / **scene** | books: **The Study Group** (`y2f_prelim.study`, Jordan, Olin carrels → prelim) and **Undergrad TA** (`y2s_gardens.ta`, teach a section in Uris Hall, debrief with Prof. Alvarez). scene: **Open House at the Straight** (`y2f_prelim.scene`, Nia, Willard Straight's Memorial Room → prelim) and **Open Mic at the Temple of Zeus** (`y2s_gardens.mic`, Klarman Hall's café, then the Botanic Gardens). |
| 4 | **The summer after junior year** (`y3s_fair`, after the career-fair pitch) | **intern** / **research** | Every college capstone gets a last step (`y4s_cap.<college>.intern` / `.research`): your internship manager at the eHub in Collegetown and a **return offer** (accept / negotiate / decline), or the undergraduate research symposium outside Weill Hall with Prof. Alvarez and **what comes next** (PhD / a job / a gap year). That pick is the diploma card's epilogue. |
| 5 | **Your advice for Theo** (`y4f_mentor`, senior fall) | swim / gorge / people / help / clubfest | Senior spring side quest **Theo's …** (`y4s_s_theo.<advice>`): Helen Newman (swim test → club swim team), the suspension bridge (every trail, on the trail), the Dairy Bar with eleven new friends, Day Hall office hours (and Cornell Health when he needed it), or Rand Hall with the dragon crew. |
| — | College (Convocation) · Club (ClubFest) | 10 · 19 | Unchanged: a course quest every semester and the capstone; a club quest every year. Both cards now carry the "remembered" marker too. |

**"Remember when…" texts** (`CALLBACKS`): sophomore fall — Jordan (books) or Nia (scene), Maya if you and Riley
drifted; junior fall — Riley (close: "remember when you owned up about the lamp", mended: "the Straight, the two
coffees"), or Jordan (apart: "saw Riley in Collegetown"); senior fall — the recruiter (intern) or Prof. Alvarez
(research); senior spring — Maya about Theo. Quest texts carry more (`y2f_prelim.study`, `y3s_warm.mended`, the
capstone tails: "Remember the career fair in Barton?").

**Recap.** The Commencement yearbook page ends with *The choices that made your four years* (college, Riley,
sophomore year, club, summer, Theo, the letter, after Cornell); the credits roll lists them under *Your choices*; the
name card says who's in the stands for you (Riley's line); the diploma card adds the epilogue lines. Phone → Story →
Record shows the same recap as you go.

Example paths (`story_ff.cjs` A / B / C):
- **A** close / books / intern: House Meeting → The Study Group → Undergrad TA → First Warm Day with Riley →
  capstone + return offer at the eHub → Slope Day and The Last Walk with Riley → Riley in the stands; "Back to New York in August".
- **B** apart / scene / research: Riley Went Quiet (let go) → Open House at the Straight → Open Mic at the Temple of
  Zeus → First Warm Day with Jordan → capstone + research symposium in Weill Hall → Slope Day with Dev → The Unsent
  Letter → Riley watches the livestream; "PhD applications".
- **C** mended / scene / intern: Riley Went Quiet (apologise) → … → First Warm Day "you found me at the Straight" →
  Riley in the stands with two coffees.

**Server** (`0012_story_branches.sql`; 0011 is another change, `0011_retire_goose_items.sql`): the new variant rows
share their slot's ord (`y2f_prelim.study/.scene` 23, `y2f_house.rift` 24, `y2s_gardens.ta/.mic` 29,
`y3s_warm.mended/.apart` 40, `y4s_cap.<college>.intern/.research` 49, `y4s_slope.apart` 52) with the same Bux as the
slot; new side rows `y4s_s_walk.letter`, `y4s_s_theo.*`, `enc_museum`; and `y4f_room`'s care package gives
`poster_tower` instead of the retired `goose_plush`. Generated with
`npx tsx scripts/story_seed.ts --since supabase/migrations/0009_story.sql supabase/migrations/0010_story_v2.sql`.

## 6. Semester outline (required quests → side quests)

**Y1 Fall — Welcome to the Hill.** Move-in → Unpack (decorate 2) → Floor meeting (Maya's icebreaker pick, Riley's window-bed pick) →
New Student Convocation at Schoellkopf (choose college) → ID card at Day Hall → **Swim Test** → First prelim in
Barton → First-Year Writing Seminar (find 3 IDs/plaques for sources: the one hunt) → The Chimes for first-years.
*Sides:* the room pact with Riley (§14), Dairy Bar run (Priya), first gorge outing (the Waterfall Run — trails and bridges, no swimming), the Arts Quad
statues (Riley's pick), free food (random event, Jordan).

**Y1 Spring — Winter on the Hill.** Snow on the slope (sled, or climb Libe Slope if there's no snow) → Track PE at
Barton (**PE 1**) → College course II → Second writing seminar (Uris Library, then a campus tour) → Harvard weekend at Lynah (fish toss)
→ Roommate talk (choice) → Dragon Day (build in Rand if it's the week, else watch the route on the Arts Quad and
talk to the build crew) → Finals at Olin (sprint up Libe Slope to the 8 AM final, + **what sophomore year is about**, §5b) → Housing lottery (West Campus). *Sides:* stargazing at Fuertes after dark,
Trivia Night at Willard Straight.

**Y2 Fall — Down the Slope.** Moving day: most go to West; any upper-year home works (your room setup moves with you; new decor arrives) → ClubFest in Barton (choose club) → Club quest →
Homecoming field goals at Schoellkopf → College course III (prelim) → Physics prelim (via Jordan's study group or Nia's
open house, §5b) → Riley's housemate meeting (or *Riley Went Quiet*). *Sides:* catch the
TCAT, Dairy Bar, Snowball fight (live event), Campus Historian (Sage Chapel reveal).

**Y2 Spring — Lake Effect.** Declare or transfer (Alvarez at Day Hall) → Skating PE at Lynah (**PE 2**) → Mann
Library shelving job → College course IV → Undergrad TA in Uris Hall *or* the open mic at the Temple of Zeus (older
saves: Botanic Gardens study break) → Finals at Uris Library (the finals-week chimes).
*Sides:* Beebe Lake gorge walk, Trivia Night, stargazing.

**Y3 Fall — Collegetown.** Junior-year housing: Collegetown, the Townhouses, a co-op, or keep your room (setup carries over) → Catch the bus (TCAT) → Become a tour guide (tour_guide)
→ Club leadership → College course V (the junior prelim) → Harvard weekend II (shootout). *Sides:* Dairy Bar, lost visitor.

**Y3 Spring — Thaw.** Career fair in Barton (talk to a recruiter, then **your summer**: internship or research, §5b) →
College research (lab/kitchen/dairy) → Dragon Day III → First warm day on the Arts Quad (with Riley, or Jordan) → Night
at Fuertes (night on the story clock) → Prelim season (run it off on Barton's track).
*Sides:* the spring-melt Waterfall Run, snowball fight, slope sprint.

**Y4 Fall — Last First Day.** Senior room (keep it or move; one more care package) → Capstone kickoff → Mentor Theo on North (callback to
move-in) → Homecoming one more time → Club send-off → One more climb up McGraw Tower. *Sides:* Botanic Gardens, Dairy
Bar, tour guide encore.

**Y4 Spring — The Last Prelim.** Capstone (graded; + the internship or research step, §5b) → Last Dragon Day → Senior
Dairy Bar → **Slope Day** on Libe Slope (music, water and sunscreen; no alcohol in this game; with Riley, or Dev) →
Cleared for graduation (requirements check).
*Sides:* one more Waterfall Run, senior sled, **The Last Walk** (§14) or **The Unsent Letter**, Theo's follow-up.

**Commencement.** Walk to Schoellkopf, talk to Prof. Alvarez, and the ceremony plays: name called, diploma, **cap
toss** (mortarboards and confetti), then the **credits roll** while the camera's real campus drifts past
(Schoellkopf → Libe Slope → McGraw Tower → the suspension bridge → Beebe Lake → the Arts Quad), ending on the diploma
card: name, college, GPA, honors, points, Class of YYYY, and the epilogue (§5b). Story stays open afterwards as a free-roam alum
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
`only: { college?, club?, mate? }` makes a variant (`byCollege` / `byClub` / `byMate` in kit.ts); `photo: "caption"`
takes a yearbook photo on completion; `walk: true` plays the last-walk montage on completion. Chapters list required quests in order and side quests.

## 8. Save, sync, validation

- `gt_story_v1`: `{ v, mode, ch, done{}, prog{}, choices{}, grades{}, pts{}, plays{}, inbox[], dorms[], startedAt, gradAt }`.
- `gt_story_v1` v2 fields: `enc` (encounters opened → chapter), `seen` (places you went for quests, for the last walk),
  `choices.mate` (Riley's personality). `gt_story_yearbook_v1`: `[{ id, caption, sub, img (JPEG data URL), at }]`.
- Online (`0009_story.sql`, plus `0010_story_v2.sql` for the v2 side quests — 0009 is never edited): `story_quests` (seeded from the client data by `scripts/story_seed.mjs`; variant rows
  `quest.variant` share an `ord`), `story_progress` (next required `ord`, `updated_at`) and `story_claims`
  (one row per quest). `claim_story_quest(p_quest)` follows `claim_mission_step`: sign-in, **order** for required
  quests, **once** per quest (side quests too), activity goals need a valid `activity_session` (score ≥ `min_score`)
  since the previous claim, decorate goals check `dorm_rooms.layout` item count, collect goals check `collected`;
  then pays the fixed reward through `_credit` and grants gift decor into `owned_decor`.
  `graduate_story()` requires the final required ord and pays the graduation gift once.
- The whole save is also kept on the account (§0, `0015_story_account.sql`).
- Builds without Supabase (dev, `vite --mode qa`): Story Mode is offered without sign-in, saved on the device only.

## 9. UI

- **Tracker** (top-left, under the place title): chapter kicker, quest title, objective, distance, bearing arrow,
  buttons: *Travel* (teleports to the **current objective's** target only, and only once you've been within ~45 m
  of it yourself in this save — walking, scooter or bus, never a teleport: `story/reach.ts`, the save's `walked`
  cells; before that the tracker shows one line, "First time: walk there — follow the arrow"; the orientation's
  Travel lesson to the Dairy Bar is the one exception), *Go to room* when the objective is in
  your room, *Talk/Decide/Wait* when relevant. Collapsible. The map's "Go there" and the Phone's go-to are
  locked during a story run (`story/lock.ts`); scripted moves are move-in day, moving day between years and the
  commencement credits.
- **World beacon**: a soft carnelian light column + ground ring at the target.
- **Move-in sweep / last walk** letterbox (`.sy-sweep`), **unpack coach** (`.sy-coach`, highlights `.sy-hl`),
  **yearbook page** (between the credits and the diploma; also Phone → Story → Record).
- **Title card**, **dialogue card** (initials avatar, name, role, lines, choices), **choice card**, **dorm picker**,
  **transcript**, **graduation + credits**, **mode chooser**, **cinematic captions**.
- **Phone → Story** tab: chapter, current objective, quests (track a side quest), inbox threads with initials
  avatars, requirements checklist, transcript, Story/Free roam switch. Settings also has the switch.

## 9b. Texts: one at a time, and the important ones hold the game (`story/texts.ts`, `ui.ts phonePop`)

Play-test feedback: lots of texts landed at once at the start, and they were easy to miss. Now every story text goes
through one queue: **major** texts (one that opens a quest or an encounter, or asks for a choice) are a phone-style
**pop-up** that freezes the player until you answer it (Enter / E / Space or the button; 1–9 or tap a reply; keys are
ignored for the first ~0.5 s); a quest whose first step is a choice or housing is answered right in the pop-up
("Choose your hall", reply chips), with *Later* where it makes sense. **Minor** texts (a reply, a thank-you, the
forecast, a callback) are toasts. Deliveries are spaced (pop-up ≥ 2.5 s after the last text, toast ≥ 6 s) and wait
while any card, cinematic or minigame is up. Only the current required quest's text is sent; side quests are invited
one at a time (~75 s apart, after the orientation) instead of all at once when a semester opens; texts an old save
missed are filed quietly in the Inbox (already read, no toasts). Free roam: mission texts go through the Inbox's paced
queue (`inbox.later`, ≥ 8 s apart) and never show the story cast.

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
(`ui/phone.ts` gained an optional `settings.extra` render hook). `dorm/halls.ts` gained the Collegetown halls, co-ops, Townhouses, upper-year program houses and two generic chapter houses (with `kind`, `yr`, `area`).
v2 adds two host hooks in `extras.ts`: `camera()` (the world camera, for scripted shots) and `freeze(on)` (player
input off/on, camera snapped back afterwards). No edits to `main.ts`, `player.ts`, `avatar.ts`, `world/**` or `interiors/**`;
the unpack coach only reads the dorm builder's DOM (`.dm-ui`) and adds a highlight class.

## 12. Final option lists

Source of truth: `client/src/story/types.ts` (colleges, clubs) and `client/src/dorm/halls.ts` (housing). Verified
against Cornell's 2025–26 structure: eight admitting undergraduate colleges and schools, with the SC Johnson College of
Business admitting to Dyson and Nolan; Cornell Bowers CIS is not an admitting college (its majors are reached through
A&S, Engineering or CALS), and Story Mode lets you start as a Bowers major.

**Colleges and schools** (id · home buildings, facility codes · capstone)

| College | Home | Capstone (senior spring) |
| --- | --- | --- |
| `cals` College of Agriculture and Life Sciences | Mann Library 1027, Stocking Hall 1063A, Kennedy 1080S, Botanic Gardens | Poster in Mann + capstone flavour at the Dairy Bar |
| `aap` College of Architecture, Art, and Planning | Sibley 2004, Rand 2017, Milstein 3802, Olive Tjaden 2007, the Foundry 2015 | Dragon Day build in Rand, pin-up and final jury in Milstein |
| `arts` College of Arts and Sciences | Goldwin Smith 2013, Klarman 2013A, Uris Library 2010, Olin 2047 | Honors essay defence in Goldwin Smith |
| `bowers` Cornell Ann S. Bowers College of Computing and Information Science | Gates Hall 2044, Computing and Information Science Building 2044A | Overnight hackathon + demo day in Gates |
| `eng` College of Engineering | Duffield 2000, Carpenter 2042, Rhodes 2051, Upson 2045, Phillips 2039H | Senior design review in Barton |
| `humec` College of Human Ecology | Martha Van Rensselaer 1015A, Human Ecology Building 1011, Savage 2032 | Nutrition tasting menu + design presentation at MVR |
| `ilr` School of Industrial and Labor Relations | Ives Hall 1009 (Catherwood Library, Kheel Center), Ives East 1008, King-Shaw 1007A | Mock union–management negotiation in Ives + written debrief |
| `brooks` Cornell Jeb E. Brooks School of Public Policy | Martha Van Rensselaer 1015A (2nd–3rd floors) | Policy brief: research in Olin, brief a panel in Day Hall |
| `dyson` Charles H. Dyson School of Applied Economics and Management | Warren Hall 1026 (+ Sage Hall 3002, the eHub 3928) | Business-plan pitch: Warren run-through, judges at Sage Hall |
| `hotel` Peter and Stephanie Nolan School of Hotel Administration | Statler Hall 2033, The Statler Hotel 2033A | The student-run hotel weekend kitchen |

Course codes are representative of each college's real curriculum (e.g. ILRLR 1100, ILROB 1220, ILRLE 2400,
ILRHR 2600; HD 1150, DEA 1101, FSAD 1250; PUBPOL 1101, 2350; AEM 1200, 2210, 2400, 3245; ARCH 1101, 2101; CS 1110,
2800, 3110, 4820, INFO 1300, 2950), with invented titles where needed.

**Clubs** (ClubFest): Big Red Marching Band · Pep band · an a cappella group · Chimes crew · a dance troupe · The
Cornell Daily Sun · Slope Media · the debate team · a club sports team · hockey fans (the Lynah student section) ·
ROTC · an engineering project team (solar car) · the Dragon Day build crew · Outing Club · Cornell Outdoor Education
(PE credit) · Astronomy society · Culinary society · volunteering (Cornell Public Service Center) · a research lab.
Real names only where institutional; everything else is generic.

**Housing — first year (North Campus)**: Balch · Clara Dickson (McLLU) · Mary Donlon · Low Rise 6 · Low Rise 7 ·
High Rise 5 · Court · Kay · Bauer (Court-Kay-Bauer) · Hu Shih · Ruth Bader Ginsburg · Barbara McClintock · George
Jameson · Mews (Loving House) · program houses: Risley · Holland International Living Center (LR8) · Just About Music
(LR9) · Ujamaa (LR10) · Akwe:kon · Latino Living Center (Anna Comstock House) · Ecology House (Hurlburt House).
Toni Morrison and Ganędagǫ: are sophomore halls (places.json) and are offered from sophomore year.

**Housing — sophomore year on**: everything above marked for both years (Dickson, Mews and the seven program houses) ·
Toni Morrison · Ganędagǫ: · Townhouses A–H (North) · West Campus: Founders · McFaddin · Mennen · Baker Tower · North
Baker · South Baker · Boldt · Boldt Tower · Lyon · Alice Cook · Carl Becker · Hans Bethe · William Keeton · Flora
Rose · 104 West (Center for Jewish Living) · co-ops: Wari · Triphammer · Prospect of Whitby · Wait Avenue (302 Wait) ·
Wait Terrace (308 Wait) · Redbud (Von Cramm Hall) · 660 Stewart Avenue · Watermargin · Collegetown: Cascadilla Hall ·
Sheldon Court · a Collegetown apartment (409 College Ave) · a fraternity/sorority house on South Avenue or University
Avenue (generic; housing only). Not modelled (no building of their own in places.json): Language House, Equity &
Engagement Community, Sober Living Community, Veterans House.

**Other choice nodes**: roommate talk (kind / agreement / ask Maya / avoid — a branch, §5b), finding Riley again
(apologise / let go), sophomore focus (books / scene), the summer (intern / research), the return offer (accept /
negotiate / decline) or what's next (PhD / job / gap year), the letter to Riley (send / keep), housing-lottery vibe (Gothics / West
House / stay on North / co-op / Collegetown / chapter house), junior-year plan with Riley (Collegetown / West / co-op /
North / undecided), career-fair pitch (story / grades / honest / outside class / a question back), advice for Theo
(swim test / gorges / people / office hours + Cornell Health / ClubFest — a branch, §5b), the view from the Johnson
Museum's fifth floor (lake / tower / slope), plus per-college and per-club choices
(crits, juries, demos, negotiations, testimony, pitches, subteams, songs, motions).


## 13. Story clock, seasons and Ithaca weather

Story Mode ignores the real time of day: `story/clock.ts` drives `gameNow()` (via `setClockOverride` in
`world/sky.ts`) whenever a story run is active, so the sun, the season, lamps, campus life, the Dragon Day gate and
sledding all follow the story date. Free roam (and an alum after graduation) keeps Ithaca's real clock and live weather.

- **Calendar.** Each chapter is a real semester for your class: fall runs late August → mid December, spring late
  January → mid May, Commencement on the last Sunday of May. Every required quest has a date (`AT` in clock.ts):
  move-in Aug 22, Convocation Aug 24, the Swim Test in the first week, prelims in late September, Harvard weekend in
  February, Dragon Day on the real "Friday before spring break" (`events/dragon_calendar.ts`), finals in May, Slope Day
  on the first Thursday on or after May 4, the senior Chimes climb in early December.
- **Time of day.** Each objective has an hour: a `time` gate's window, the activity's usual hour (7:30 PM prelims,
  9:30 PM stargazing, 7 PM hockey, 1:30 PM football, 8:30 AM bus dash), a few fixed ones (Convocation 4 PM, floor
  meeting 7:30 PM, Commencement 10 AM), or a class hour. Moving to the next objective time-lapses the clock forward
  (≤ 3 s, hours only); while you play it runs a gentle day cycle (1 game hour ≈ 2 real minutes, at most 5 h past the
  objective's hour). Night objectives no longer need the real clock or the "Wait" button.
- **Seasons** follow the date (`seasonFor`): summer green at move-in, fall colour from late September, bare late fall
  in November, winter from early December, spring green and blooms from April to mid May.
- **Weather** (`story/climate.ts`) is typical Ithaca weather for the date, seeded per day (same day, same weather),
  built on the NOAA 1991–2020 normals for Ithaca (Cornell station, via the Northeast Regional Climate Center):
  monthly max/min temperatures (Jan 31/14.6 °F … Jul 79.9/57.9 °F), precipitation and snowfall (62.9" a year:
  Jan 16.6", Feb 14.5", Mar 12", Dec 12.2"). Multi-day temperature anomalies, February/late-January cold snaps
  (−15 °F, clear and bitter), lake-effect snow showers Dec–Mar, grey November drizzle, autumn morning fog, a sunny May.
  Snow on the ground is a 60-day seeded snowfall/melt/compaction budget (typically 5–8" in Jan–Feb, gone in April).
  `Environment.setWeatherOverride` feeds it to the sky, fog, precipitation, the ground and tree snow shaders, wet
  roads and campus life (umbrellas, puffers); changes fade over ~4 s. Snowball fights and sledding key off it.
- **HUD.** The clock chip shows `Tue Oct 14 · 2:05 PM · Freshman Fall · 52°F Overcast`; the family chat texts the
  forecast on the first day of each semester and on notable days (snow, cold snaps, drizzle, sunny May).
- **Buses.** Standing at any real bus stop in Story Mode offers *Wait for the next bus*; one pulls in within ~6–18 s
  (`events/director.ts`) and rides to a stop across campus. The tracker's *Travel* still goes to the current objective.


## 14. Memories, roommate, encounters, the last walk (v2)

**Roommate personality** (`choices.mate`, `MATES` in types.ts). Rolled from the save at move-in: *night owl*, *neat
freak*, *plant parent* or *music head*. Freshman fall side quest **The Room Pact** (`y1f_s_pact.<mate>`, a `byMate`
slot): Riley's lines match the personality, you pick the pact (your side / my side, share everything, quiet hours —
same points, different track), and Riley's peace offering lands in your decor storage for the room: a lava lamp, a
round cream rug, a pothos cutting ("Gerald") or a gig poster. Server: each variant row carries its own gift.

**Yearbook** (`story/yearbook.ts`). Quests with `photo:` take a memory photo when they complete: Move-in day (from the
sweep's establishing shot), Convocation, Dragon Day (freshman and junior), Homecoming, Slope Day, and the 3 a.m. fire
alarm / rainbow / snow-day encounters. The photo is rendered from the live world with its own camera into a 360×240
offscreen target (no on-screen flash; the renderer comes from an invisible probe mesh in StoryWorld), framed on you
if you're outdoors nearby, else on the place, then given a print look (filmic curve, warm lift, vignette) and stored
as a ~15–25 KB JPEG. At Commencement the finale shows a **yearbook page** of polaroids between the credits and the
diploma (Skip / *Next: your diploma*); Phone → Story → Record keeps it.

**Random campus encounters** (`story/encounters.ts`). After a required quest the engine rolls (40 %, seeded by the
save) for one encounter: at most one open at a time and one per semester, each at most once per story, gated by year
and by the story season. Opening one texts you, tracks it in the HUD (Travel works for it; it's the current objective)
and untracks when done. While the fire alarm is tracked the story clock holds at 3 a.m. that night; a seasonal
encounter left open past its season (a snow day still open in April) quietly closes and may come back another year.
`?enc=0` turns them off for scripted QA (story.cjs opens the museum encounter with a dev hook instead).

| id | who | when | what | pts |
| --- | --- | --- | --- | --- |
| `enc_museum` The Fifth Floor | Priya | any year, 4 PM | Up to the fifth floor of the Johnson Museum (free, I.M. Pei's building, the best view of Cayuga Lake on campus), then meet Priya out front and pick your spot at the window. Photo. Replaces the lost-goose encounter (play-test: too many geese); its server row stays for old claims | 20 + 40 |
| `enc_hours` Office Hours | Prof. Alvarez | years 1–3, 3 PM | Day Hall; ask about your major, summer research, or just say hi | 30 + 40 |
| `enc_alarm` 3 A.M. Fire Alarm | Maya | years 1–2, Dec–Mar, 3 AM | The story clock jumps to 3 a.m.; get out of your hall and check in with Maya (popcorn, third floor). Photo | 60 |
| `enc_rainbow` Rainbow Over the Lake | Jordan | Apr–Oct, 5:30 PM | Run to the top of Libe Slope. Photo | 50 |
| `enc_snowman` Snow Day | Dev | Dec–Mar | Ezra's statue, then a snowman mid-Arts Quad ("Ezra Jr."). Photo | 50 |

**The Last Walk** (`y4s_s_walk`, senior spring side quest, `walk: true`). Meet Riley at the top of Libe Slope at
sunset; completing it plays a montage: the camera circles up to six real places you went for quests — your freshman
hall first, then one stop per semester where possible (from `seen`), each captioned with the semester and the quest —
and returns you to the slope ("Four years. Same slope."). Scripted moves like the commencement credits; skippable.

**Server** (`0010_story_v2.sql`, generated with `npx tsx scripts/story_seed.ts --since supabase/migrations/0009_story.sql`):
the four pact variants (chapter 0, own gifts), `y4s_s_walk` (chapter 7) and the five encounters (chapter 0, so they are
claimable whenever they open). No required quest, order or Bux reward changed; points are client-side, so the balance
pass (GRAD_POINTS 6,000 → 6,400, honors, three senior-spring rewards) needs no server change.

Screenshots: `docs/screens/story-sweep-hall.png` / `story-sweep-door.png` (the move-in sweep), `story-unpack-coach.png`,
`story-yearbook.png` (the Commencement page, from a story_ff run) and
`story-yearbook-phone.png` (Phone → Story → Record).

## 15. Objective guidance: "what do I do here?"

Player feedback: after Travel (or walking) to an objective it was often unclear what to do. Every objective now says
exactly what to do, shows where, and tells you what a gated step is waiting for (`guide()` / `approach()` in
engine.ts, `ScreenPin` / `ArrivalBanner` in hud.ts):

- **Action line** in the tracker (gold, under the objective), per objective kind: *Walk into the glowing ring at
  Ezra Cornell's statue* · *Walk into Olin Library through the door under the pin — or stand at the door and press E* ·
  *Walk up to Maya (pinned) and press E — or tap "Talk to Maya"* · *Press E at the glowing "The Prelim" marker
  (pinned) to start The Prelim. Pass it to finish this step (you can retry)* · indoor activities: *Walk into Helen
  Newman Hall (door pinned); inside, the pin leads to The Swim Test — press E there*, then inside *Walk to "Pool deck"
  (pinned) and press E* or *… is further in: go through "…" (pinned)* · collect: *Find 2 more lost IDs or plaques —
  the pin shows the nearest* · decorate / room / decide buttons · `any` steps name the other option too.
- **Waiting line** (⏳) whenever a step depends on something you can't see: a time window (*Unlocks at 7 PM (it's 2 PM
  in the story). Once you're there, press "Skip to 7 PM"* — the skip now appears as soon as you're on the spot, not
  after 20 s), a closed activity (*The dragon is built in the week before Dragon Day… Use the other option.*), a live
  random event (free food, lost visitor, snowball fight, Trivia Night) or the degree audit (*Missing: 6,400 Big Red
  Points (6,120 so far…)*).
- **Screen pin** on the precise interaction point — the door, the NPC, the activity marker, the nearest lost ID or
  plaque — with its name and distance, clamped to the screen edge with an arrow when it's off-screen or behind you.
  Indoors it pins the activity's hotspot (or the exit that leads toward it), and for an outdoor goal the way out.
- **Arrival banner**: the first time you're within ~20 m of the spot (or right after Travel, or inside the right
  building), a card names the place and repeats the exact action and any wait.
- **Travel lands you at the interaction point, facing it**: 2.2 m outside the building's main door (re-snapped onto
  the real door once the building's near geometry streams in), 2 m from the NPC on the open side, 2.2 m from an
  activity marker, inside a go-ring, or 2–2.6 m from the nearest unfound ID / plaque (collect steps are travellable now).
  Inside the target building Travel is hidden (the indoor pin takes over).
- **Door beats plaque**: many entrances (McGraw Tower, Olin, Uris, Mann, Sibley…) have a historical plaque within its
  5 m read radius, so "press E at the door" read the plaque instead. Now a door (or a doorless footprint edge) within
  reach wins unless you stand right at the plaque (< 1.5 m), and while a story objective is that door, a plaque within
  6 m never takes E (`extras.ts`, `story.doorFocus`).
- **Landing picks the right door spot**: candidates around the door (straight out, then sliding along the wall) must
  enter *this* building when you press E (`entryAt`: Uris Library's door is next to McGraw Tower) and keep clear of a
  plaque's and an activity marker's reach (the Mann Library door is next to the Library Shelver marker). Doorless
  buildings (McGraw Tower: no door, no entrance point; E works within 1.6 m of the footprint) get a ring search for a
  spot where E enters them, and the hint says "walk right up to McGraw Tower and press E when it says Enter".
  Where steps or a portico push you back from the door after Travel (Uris, Mann), walking into the pinned door enters.
- **Field-sized go targets** (Schoellkopf, the Botanic Gardens): Travel lands outside the venue's main door inside
  the ring instead of at the footprint centre (inside the stands).
- Fixed hidden condition: the Daily Sun's junior-year club quest waited on a random free-food event; it now offers
  *or get a quote from Riley on Ho Plaza*.

QA: `node scripts/qa/story_guide.cjs [url] --md` (GT_QA_PATH=college,club, GT_QA_MINUTES) audits every required
objective of every variant statically, then live-checks one full path plus every other variant's distinct place with
the real Travel button (banner, pin, the prompt the hint names; it walks into indoor-activity buildings to check the
indoor pin reaches the hotspot).

Last audit (SwiftShader, path arts + band): static 356/356 objectives of all 180 required quest variants clean (exact
action, pin, Travel landing within reach; every gated step states its reason); live 100 steps on the path — 99 pass
by following only the on-screen hint (24 door prompts, 3 walk-ins through a pinned door where steps push the landing
back, 11 talk prompts, 23 play prompts, 6 indoor pins to the hotspot or the room it's in, 4 collect pins in reach,
12 go-steps done on arrival, decision cards / buttons), 1 bot-timing flake on the Convocation college card (passes
on re-run).

Branches (§5b): the static pass now covers every branch variant (450 objectives in 208 required quest variants, all
clean), and a **routes** pass walks two divergent paths end to end — arts/band close/books/intern and
eng/dragon apart/scene/research: 54 required quests each (105 / 106 objectives, 0 issues), differing in 5 branch slots
(`y2f_prelim`, `y2f_house`, `y2s_gardens`, `y3s_warm`, `y4s_slope`) plus their own side quests (`y4s_s_theo.swim` vs
`y4s_s_walk.letter` + `y4s_s_theo.gorge`). Live pass on path B's new quests (GT_QA_BRANCH, GT_QA_ONLY): 17 steps, all
by the on-screen hint (door, talk and play prompts; go-steps done on arrival).
