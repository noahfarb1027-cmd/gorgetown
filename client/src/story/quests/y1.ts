/** Freshman year (docs/STORY.md §6): North Campus, the Swim Test, first prelims, Dragon Day, the housing lottery. */
import type { Chapter } from "../types";
import { F, SPOT, any, byCollege, collect, decorate, enter, event, fac, go, move, play, q, room, talk, time, choose } from "./kit";

const COLLEGE_CHOICE = {
  id: "college", title: "Which college admitted you?", prompt: "Every Cornellian belongs to one of the undergraduate colleges. It shapes your classes, your buildings and your capstone.",
  options: [
    { id: "eng", label: "Engineering", blurb: "Duffield, Carpenter, Rhodes. Prelims in Barton you will remember." },
    { id: "arts", label: "Arts & Sciences", blurb: "Goldwin Smith, Klarman, the Uris stacks." },
    { id: "hotel", label: "Hotel Administration", blurb: "Statler Hall and real kitchens." },
    { id: "cals", label: "Agriculture & Life Sciences", blurb: "Mann Library, the Dairy, the Botanic Gardens." },
  ],
};

export const Y1F: Chapter = {
  id: "y1f", year: 1, term: "Fall", title: "Welcome to the Hill",
  dek: "Move-in day on North Campus. A room with nothing in it, a roommate you've never met, and four years ahead.",
  courses: [
    { code: "MATH 1910", title: "Calculus for Engineers", cr: 4, q: "y1f_prelim.eng", college: ["eng"] },
    { code: "PSYCH 1101", title: "Introduction to Psychology", cr: 4, q: "y1f_prelim.arts", college: ["arts"] },
    { code: "HADM 1150", title: "Introduction to Hospitality", cr: 4, q: "y1f_prelim.hotel", college: ["hotel"] },
    { code: "BIOG 1440", title: "Introductory Biology", cr: 4, q: "y1f_prelim.cals", college: ["cals"] },
    { code: "FWS 1100", title: "First-Year Writing Seminar: Gorges & Gothic", cr: 3, q: "y1f_fws" },
    { code: "CHEM 2070", title: "General Chemistry I", cr: 4 },
    { code: "MUSIC 1100", title: "Bells, Towers & Public Music", cr: 3, q: "y1f_chimes" },
    { code: "UNIV 1110", title: "Orientation: The Hill & the Gorges", cr: 1, q: "y1f_floor" },
  ],
  quests: [
    q("y1f_movein", "Move-In Day", "maya", "Hiii it's Maya, your RA! 🎉 Welcome to North Campus. Tell me where you're living and grab your move-in box from the cart.", [{ k: "dorm", t: "Choose your residence hall" }], 40, "dorm", 30,
      { reward: { pts: 0, track: "dorm", bux: 0, gift: ["pennant_red", "poster_lake", "lamp_desk", "plant_succulents"] }, done: "Your move-in box is in storage: a pennant, a lake print, a desk lamp and a succulent trio." }),
    q("y1f_unpack", "Unpack", "fam", "Did you get in ok?? Send pics of the room once it looks like a room and not a cardboard box 📦", [room("Go to your room (Story tracker → Go to room)"), decorate(2, "Unpack: place 2 things in your room")], 60, "dorm", 40,
      { done: "omg it's so cute. is that a SUCCULENT. who are you" }),
    q("y1f_floor", "Floor Meeting", "maya", "Floor meeting in 5, out front of the building! Meet your roommate and learn the one rule: don't prop the fire doors.", [
      talk("maya", "home", ["Okay, everyone's here. Mostly. I'm Maya — junior, Biology, and your RA this year.", "Quiet hours start at 11 on weeknights. The fire doors stay shut. And if you're ever overwhelmed, my door's open. Literally — it's the one with the paper geese.", "Also: the Swim Test. Do it in your first week. Every year someone waits until senior spring, and every year it's a whole thing."], "Talk to Maya outside your hall"),
      talk("riley", "home", ["Oh hey — you must be my roommate! I'm Riley. I took the bed by the window, but I can swap if you want.", "I brought a mini fridge and absolutely no plan. I heard the dining halls on North are good though? Morrison has a stir-fry station.", "Anyway. Four years starts now, I guess. Weird."], "Meet Riley, your roommate"),
    ], 60, "social", 30),
    q("y1f_convo", "New Student Convocation", "alvarez", "Welcome! I'm Professor Alvarez, your faculty advisor. Convocation is at Schoellkopf Field — come find me by the Crescent afterwards.", [
      go(fac(F.schoellkopf, 60), "Walk to Schoellkopf Field for Convocation"),
      talk("alvarez", fac(F.schoellkopf), ["Four years from now you'll walk onto this same field in a cap and gown. People always laugh when I say that. Then it happens.", "For now: which college admitted you? It decides most of your schedule — and what your capstone will be."], "Meet Prof. Alvarez at Schoellkopf", COLLEGE_CHOICE),
    ], 50, "acad", 30),
    q("y1f_id", "Your Student ID", "registrar", "Your student ID card is ready for pickup in Day Hall. Bring a photo ID. Smile optional.", [enter(F.day, "Pick up your ID at Day Hall")], 30, "explore", 30),
    q("y1f_swim", "The Swim Test", "jordan", "did u do the swim test yet?? you literally can't graduate without it. Helen Newman. go. now. I'll wait (I won't)", [play("swim_test", "Pass the Swim Test at Helen Newman Hall", { pass: true })], 120, "ath", 80,
      { req: "swim", done: "Swim Test: passed. One graduation requirement down on day one." }),
    ...byCollege("y1f_prelim", {
      eng: q("_", "First Prelim: Calc", "sam", "prelim moved to Barton. it's in 10 min. you know the chain rule right. RIGHT", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass your MATH 1910 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "First Prelim: Psych", "jordan", "Psych prelim is in Barton (yes, the armory, yes it echoes). Bring two pencils and your entire memory.", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass your PSYCH 1101 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "First Prelim: Hospitality", "priya", "Hotelie group chat says the 1150 prelim is in Barton today. Dress code: awake.", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass your HADM 1150 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      cals: q("_", "First Prelim: Bio", "jordan", "Intro Bio prelim in Barton. 400 of us in one room. It's fine. It's FINE.", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass your BIOG 1440 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
    }),
    q("y1f_fws", "Writing Seminar", "alvarez", "Your writing seminar wants a place essay. Start at Goldwin Smith, then find three primary sources on campus — lost IDs and historical plaques both count.", [
      enter(F.goldwin, "Go to your seminar in Goldwin Smith Hall"),
      collect(3, "Find 3 sources: lost IDs or historical plaques"),
    ], 90, "explore", 50, { req: "fws" }),
    q("y1f_chimes", "The Chimes", "priya", "You survived the first month 🎉 The chimesmasters let first-years play a tune up McGraw Tower. 161 steps. Worth it.", [enter(F.tower, "Climb McGraw Tower"), play("chimes", "Play the Chimes")], 100, "social", 80,
      { done: "Half of campus just heard you play. Riley in the floor chat: \"was that YOU?? the bells??\"" }),
  ],
  sides: [
    q("y1f_s_dairy", "Dairy Bar Run", "priya", "The Dairy Bar in Stocking Hall uses milk from Cornell's own cows. We are going. I'm not asking.", [play("dairy_scoop", "Work a shift at the Dairy Bar")], 70, "social", 40),
    q("y1f_s_gorge", "First Gorge Walk", "maya", "Floor outing: walk to the Fall Creek suspension bridge. Stay on the trail and never swim in the gorges — they're beautiful and genuinely dangerous.", [go(SPOT.suspension, "Cross the Fall Creek suspension bridge")], 60, "explore", 30),
    q("y1f_s_statues", "Ezra & Andrew", "riley", "someone told me the statues on the Arts Quad walk to the middle and shake hands at midnight if... nevermind. wanna go look?", [go(SPOT.ezra, "Visit Ezra Cornell's statue"), go(SPOT.adwhite, "Visit the A.D. White statue across the Quad")], 60, "explore", 30),
    q("y1f_s_food", "Free Food", "goose", "HONK. there is free food somewhere on campus. i will find it first.", [event("free_food", "Find a free-food event before the goose does")], 50, "social", 20),
  ],
};

export const Y1S: Chapter = {
  id: "y1s", year: 1, term: "Spring", title: "Winter on the Hill",
  dek: "Snow on the slope, the Harvard game, a dragon on the Arts Quad, and the housing lottery.",
  courses: [
    { code: "MATH 1920", title: "Multivariable Calculus for Engineers", cr: 4, q: "y1s_course.eng", college: ["eng"] },
    { code: "HIST 1531", title: "Cities & Campuses: An American History", cr: 4, q: "y1s_course.arts", college: ["arts"] },
    { code: "HADM 1350", title: "Culinary Fundamentals", cr: 4, q: "y1s_course.hotel", college: ["hotel"] },
    { code: "FDSC 1101", title: "Science & Technology of Foods", cr: 4, q: "y1s_course.cals", college: ["cals"] },
    { code: "FWS 1120", title: "First-Year Writing Seminar: The Library as Archive", cr: 3, q: "y1s_fws2" },
    { code: "ECON 1110", title: "Introductory Microeconomics", cr: 4, q: "y1s_finals" },
    { code: "ARCH 1110", title: "Seeing the Built Campus", cr: 4 },
  ],
  quests: [
    q("y1s_snow", "Winter on the Slope", "riley", "IT SNOWED. the whole floor is going to Libe Slope with dining trays (no) (real sleds) (yes).", [
      any([play("slope_sled", "Sled Libe Slope"), play("slope_sprint", "No snow yet? Climb Libe Slope instead")], "Sled Libe Slope — or climb it if there's no snow"),
    ], 80, "ath", 40),
    q("y1s_pe1", "PE: Track", "maya", "PE reminder from your RA: you need two PE credits to graduate. Track meets in Barton Hall — run a 400.", [play("run_400", "Run the 400 m in Barton Hall", { pass: true, aplus: 800 })], 100, "ath", 60, { req: "pe", done: "PE credit 1 of 2: done." }),
    ...byCollege("y1s_course", {
      eng: q("_", "Duffield All-Nighter", "sam", "multivar problem set + prelim. I live in Duffield now. bring snacks. then Barton.", [enter(F.duffield, "Study in Duffield Hall's atrium"), play("prelim", "Pass the MATH 1920 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Office Hours in Klarman", "alvarez", "Come to office hours in Klarman Hall — then your history prelim. The atrium is the best room on campus, don't tell anyone I said so.", [enter(F.klarman, "Go to office hours in Klarman Hall"), play("prelim", "Pass the HIST 1531 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "Culinary Lab", "priya", "Culinary lab practical! Statler first, then we cook for real at the Morrison wok line.", [enter(F.statler, "Check in at Statler Hall"), play("stir_fry", "Pass your practical at the stir-fry station", { pass: true, aplus: 3200 })], 120, "acad", 60),
      cals: q("_", "Food Science Lab", "jordan", "Food Sci lab is in Stocking Hall — and the lab literally ends at the Dairy Bar counter. Best class at Cornell, I said it.", [play("dairy_scoop", "Pass the Dairy Bar practical in Stocking Hall", { pass: true, aplus: 2000 })], 120, "acad", 60),
    }),
    q("y1s_fws2", "Second Writing Seminar", "alvarez", "Second seminar: the library as archive. Read in Uris Library — the A.D. White reading room — then bring back two more sources.", [enter(F.uris, "Read in Uris Library"), collect(2, "Find 2 more sources around campus")], 90, "acad", 50, { req: "fws" }),
    q("y1s_harvard", "Harvard Weekend", "dev", "HARVARD. LYNAH. FRIDAY. Get there early, the student section fills up fast. Bring a rubber fish (rubber. fish. only.) 🐟", [enter(F.lynah, "Get into Lynah Rink"), play("fish_toss", "Fish Toss for the Harvard game")], 100, "social", 60),
    q("y1s_roomie", "The Cereal Incident", "riley", "ok so. someone ate all my cereal. and the desk lamp is on at 2am every night. we should talk? outside? I'm by the door.", [
      talk("riley", "home", ["So... I don't want to make it a thing. But I'm making it a thing.", "The cereal I can let go. Mostly. The 2 a.m. lamp, though — I have an 8:40 in Rockefeller."], "Talk to Riley", {
        id: "roomie1", title: "What do you say?", prompt: "Riley looks like they rehearsed this.", options: [
          { id: "kind", label: "\"You're right. Lamp off at midnight, and I owe you cereal.\"", pts: 60, track: "social", reply: "Riley: \"...okay that was way easier than I thought. Roommate contract?\"" },
          { id: "direct", label: "\"Let's write a roommate agreement. Both of us.\"", pts: 50, track: "dorm", reply: "Riley: \"A contract. With clauses. I love it.\" (Maya has a template. Of course she does.)" },
          { id: "avoid", label: "\"Sure, sure.\" (Change nothing.)", pts: 10, track: "social", reply: "Riley: \"...cool.\" The lamp stays on. It gets weird for a week." },
        ],
      }),
    ], 40, "social", 30),
    q("y1s_dragon", "Dragon Day", "crew", "First-year architects are building the dragon in Rand Hall. On Dragon Day it marches across the Arts Quad. Come build — or come watch.", [
      any([play("dragon_build", "Build a dragon segment in Rand Hall"), talk("crew", SPOT.artsQuad, ["You came! The parade route runs right across the Arts Quad, toward the engineers' phoenix.", "Every year since 1901, more or less. Every year the dragon is bigger than it should be. That's the point."], "Watch the route on the Arts Quad with the build crew")], "Build in Rand Hall — or watch on the Arts Quad"),
    ], 90, "social", 50),
    q("y1s_finals", "Finals at Olin", "jordan", "finals szn 😩 Olin is the move. I saved you a carrel (I did not). Then the econ final in Barton.", [enter(F.olin, "Study at Olin Library"), play("prelim", "Pass your ECON 1110 final", { pass: true, aplus: 850 })], 120, "acad", 70),
    q("y1s_housing", "Housing Lottery", "maya", "Housing selection is open! Most sophomores move down to West Campus — the Gothics or one of the five Houses. Pick a vibe.", [
      choose({ id: "west_vibe", title: "Next year on West", prompt: "You'll choose your actual hall when you move in next fall.", options: [
        { id: "gothic", label: "The Gothics", blurb: "Stone, slate roofs, Baker Tower. Like living in a castle with bad Wi-Fi." },
        { id: "house", label: "A West Campus House", blurb: "Alice Cook, Becker, Bethe, Keeton or Rose: dining hall downstairs, house professor upstairs." },
      ] }, "Enter the housing lottery"),
    ], 40, "dorm", 30, { done: "Lottery done. Next fall: West Campus." }),
  ],
  sides: [
    q("y1s_s_stars", "Clear Night at Fuertes", "maya", "Rare clear night! Fuertes Observatory opens its telescope to the public on clear Friday nights. Go after dark.", [time(19, 5, "Be at Fuertes after dark (7 PM – 5 AM Ithaca time)", fac(F.fuertes)), play("stargazing", "Stargaze at Fuertes")], 90, "explore", 50),
    q("y1s_s_trivia", "Trivia Night", "jordan", "Trivia Night in Willard Straight! We need someone who knows architects. That's you now apparently.", [event("trivia", "Play a round of Trivia Night in Willard Straight Hall")], 80, "social", 40),
    q("y1s_s_ids", "Lost & Found", "registrar", "Students keep losing their IDs on the slope. Return five to the card office's good graces.", [collect(5, "Find 5 lost IDs or plaques")], 70, "explore", 40),
  ],
};
