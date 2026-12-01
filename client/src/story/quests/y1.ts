/** Freshman year (docs/STORY.md §6): North Campus, the Swim Test, first prelims, Dragon Day, the housing lottery. */
import type { Chapter, ChoiceDef } from "../types";
import { COLLEGES } from "../types";
import { F, SPOT, any, byCollege, byMate, collect, decorate, event, fac, play, q, reveal, talk, choose } from "./kit";

/** Convocation: every undergraduate college and school (types.ts COLLEGES). Type to filter: "ilr", "humec", "a&s"… */
export const COLLEGE_CHOICE: ChoiceDef = {
  id: "college", title: "Which college admitted you?", prompt: "Every Cornellian belongs to one of the undergraduate colleges or schools. It shapes your classes, your buildings and your capstone.",
  options: COLLEGES.map((c) => ({ id: c.id, label: c.name, blurb: c.blurb })),
  remember: "Your college sets a course quest every semester and your senior capstone.",
};

/**
 * Branch point (docs/STORY.md §5b): what sophomore year is about. "books" → Jordan's study group in Olin and a TA job
 * in Uris Hall; "scene" → the open house at Willard Straight and the open mic at the Temple of Zeus.
 */
const FOCUS: ChoiceDef = {
  id: "focus", title: "Next year: what's it about?", prompt: "Jordan, outside Goldwin Smith after the final: \"So. Sophomore year. Are you going all in on classes, or putting yourself out there?\"",
  remember: "Your sophomore year follows this: different quests, people and places.",
  options: [
    { id: "books", label: "\"All in on classes.\"", blurb: "Jordan's study group in the Olin carrels, office hours, maybe a TA job in Uris Hall.", pts: 20, track: "acad", reply: "Jordan: \"YES. I'm saving you a carrel. For real this time.\"" },
    { id: "scene", label: "\"Putting myself out there.\"", blurb: "Open houses at Willard Straight, an open mic in Klarman Hall, saying yes to people.", pts: 20, track: "social", reply: "Jordan: \"Respect. Nia's open house is the first week. Tell her I sent you.\"" },
  ],
};

/** Dragon Day, watching instead of building: how you join the parade (the build crew remembers next year). */
export const DRAGON_JOIN: ChoiceDef = {
  id: "parade", title: "Join the parade", prompt: "The crew hands you a choice of jobs.", options: [
    { id: "drum", label: "Bang a drum at the front", pts: 20, track: "social", reply: "Crew: \"Louder. LOUDER. Perfect.\"" },
    { id: "tail", label: "Carry a piece of the tail", pts: 20, track: "social", reply: "Crew: \"The tail is the most important part. Don't tell the head.\"" },
    { id: "photo", label: "Shoot the parade for the build crew's archive", pts: 20, track: "explore", reply: "Crew: \"Your photo's going on the wall in Rand. Next to the 1950s ones.\"" },
  ],
};

/** The room pact with Riley (freshman fall side quest). Every pick is worth the same; it decides how the room feels. */
const PACT: ChoiceDef = {
  id: "pact", title: "Your room pact", prompt: "Riley holds out a pen like it's a treaty.", options: [
    { id: "split", label: "\"Your side, my side. Decorate however you want.\"", pts: 30, track: "dorm", reply: "Riley: \"A border. Like countries. I respect it.\"" },
    { id: "share", label: "\"Let's share everything — it's our room.\"", pts: 30, track: "social", reply: "Riley: \"Roommates who share. Maya is going to put us on a poster.\"" },
    { id: "quiet", label: "\"Quiet hours after 11, and we both keep them.\"", pts: 30, track: "acad", reply: "Riley: \"Deal. I'll get the good headphones.\"" },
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
    { code: "ARCH 1101", title: "Design I", cr: 4, q: "y1f_prelim.aap", college: ["aap"] },
    { code: "CS 1110", title: "Introduction to Computing: A Design and Development Perspective", cr: 4, q: "y1f_prelim.bowers", college: ["bowers"] },
    { code: "HD 1150", title: "Introduction to Human Development", cr: 4, q: "y1f_prelim.humec", college: ["humec"] },
    { code: "ILRLR 1100", title: "Introduction to U.S. Labor History", cr: 4, q: "y1f_prelim.ilr", college: ["ilr"] },
    { code: "PUBPOL 1101", title: "Introduction to Public Policy", cr: 4, q: "y1f_prelim.brooks", college: ["brooks"] },
    { code: "AEM 1200", title: "Introduction to Business Management", cr: 4, q: "y1f_prelim.dyson", college: ["dyson"] },
    { code: "FWS 1100", title: "First-Year Writing Seminar: Gorges & Gothic", cr: 3, q: "y1f_fws" },
    { code: "CHEM 2070", title: "General Chemistry I", cr: 4 },
    { code: "MUSIC 1100", title: "Bells, Towers & Public Music", cr: 3, q: "y1f_chimes" },
    { code: "UNIV 1110", title: "Orientation: The Hill & the Gorges", cr: 1, q: "y1f_floor" },
  ],
  quests: [
    q("y1f_movein", "Move-In Day", "maya", "Hiii it's Maya, your RA! 🎉 Welcome to North Campus. Tell me where you're living and grab your move-in box from the cart.", [{ k: "dorm", t: "Choose your residence hall" }], 40, "dorm", 30,
      { reward: { pts: 0, track: "dorm", bux: 0, gift: ["pennant_red", "poster_lake", "lamp_desk", "plant_succulents"] }, done: "Your move-in box is in storage: a pennant, a lake print, a desk lamp and a succulent trio." }),
    q("y1f_unpack", "Unpack", "fam", "Did you get in ok?? Send pics of the room once it looks like a room and not a cardboard box 📦", [decorate(2, "Unpack: place 2 things in your room (Story tracker → Go to room)")], 60, "dorm", 40,
      { done: "omg it's so cute. is that a SUCCULENT. who are you" }),
    q("y1f_floor", "Floor Meeting", "maya", "Floor meeting in 5, out front of the building! Meet your roommate and learn the one rule: don't prop the fire doors.", [
      talk("maya", "home", ["Okay, everyone's here. Mostly. I'm Maya — junior, Biology, your RA. Quiet hours at 11, fire doors shut, Swim Test in week one.", "Icebreaker! Name, hometown, and one fact nobody would guess. Go."], "Talk to Maya outside your hall", { id: "icebreaker", title: "Your icebreaker fact", prompt: "Twenty first-years stare at you.", options: [
        { id: "talent", label: "A weird talent (you can whistle the alma mater backwards)", pts: 20, track: "social", reply: "Maya: \"You're doing that at the floor talent show. Not optional.\"" },
        { id: "map", label: "You already memorised the campus map", pts: 20, track: "explore", reply: "Maya: \"Great, you're the floor's tour guide now.\"" },
        { id: "honest", label: "\"Honestly? I'm terrified.\"", pts: 20, track: "social", reply: "Maya: \"Everyone's nodding. That's the bravest one so far.\"" },
      ] }),
      talk("riley", "home", ["Oh hey — you must be my roommate! I'm Riley. I took the bed by the window, but I can swap if you want.", "I brought a mini fridge and absolutely no plan. So: the window. Yours or mine?"], "Meet Riley, your roommate", { id: "bed", title: "The window bed", prompt: "Riley is already half-unpacked on it.", options: [
        { id: "keep", label: "\"Keep it. I'll take the bed by the door.\"", pts: 20, track: "social", reply: "Riley: \"Legend. Mini-fridge shelf of your choice.\"" },
        { id: "flip", label: "\"Flip a coin for it.\"", pts: 20, track: "dorm", reply: "Riley: \"Tails. ...Best of three? Fine. You win. Enjoy the draft.\"" },
        { id: "swap", label: "\"Swap at winter break, fair's fair.\"", pts: 20, track: "dorm", reply: "Riley: \"A rotation schedule. We're going to be great roommates.\"" },
      ] }),
    ], 20, "social", 30),
    q("y1f_convo", "New Student Convocation", "alvarez", "Welcome! I'm Professor Alvarez, your faculty advisor. Convocation is at Schoellkopf Field — come find me by the Crescent afterwards.", [
      reveal(talk("alvarez", fac(F.schoellkopf), ["Four years from now you'll walk onto this same field in a cap and gown. People always laugh when I say that. Then it happens.", "For now: which college admitted you? It decides most of your schedule — and what your capstone will be."], "Meet Prof. Alvarez at Schoellkopf for Convocation"), "the field you'll graduate on: the opening of the four-year callback"),
      choose(COLLEGE_CHOICE, "Tell Prof. Alvarez your college"),
    ], 50, "acad", 30, { photo: "Convocation at Schoellkopf" }),
    q("y1f_swim", "The Swim Test", "jordan", "did u do the swim test yet?? you literally can't graduate without it. Helen Newman. go. now. I'll wait (I won't)", [play("swim_test", "Pass the Swim Test at Helen Newman Hall", { pass: true })], 120, "ath", 80,
      { req: "swim", done: "Swim Test: passed. One graduation requirement down on day one." }),
    ...byCollege("y1f_prelim", {
      eng: q("_", "First Prelim: Calc", "sam", "prelim moved to Barton. it's in 10 min. you know the chain rule right. RIGHT", [play("prelim", "Pass your MATH 1910 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "First Prelim: Psych", "jordan", "Psych prelim is in Barton (yes, the armory, yes it echoes). Bring two pencils and your entire memory.", [play("prelim", "Pass your PSYCH 1101 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "First Prelim: Hospitality", "priya", "Hotelie group chat says the 1150 prelim is in Barton today. Dress code: awake.", [play("prelim", "Pass your HADM 1150 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      cals: q("_", "First Prelim: Bio", "jordan", "Intro Bio prelim in Barton. 400 of us in one room. It's fine. It's FINE.", [play("prelim", "Pass your BIOG 1440 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      aap: q("_", "First Desk Crit", "lena", "hi!! Lena, AAP, I sleep in Milstein now. First desk crit for Design I is TODAY. Bring your model. Bring tape.", [talk("lena", fac(F.milstein), ["Okay, the critic's coming. Don't apologise for your model. Never apologise for your model.", "...They want to know what your project is ABOUT. Quick, pick a line."], "Present your model at the crit outside Milstein Hall", { id: "crit1", title: "Your first crit", prompt: "Three critics, one foam-core box.", options: [
        { id: "light", label: "\"It's about how light moves through the space.\"", pts: 40, track: "acad", reply: "Lena: \"They nodded!! Nodding is good. Nodding is the best.\"" },
        { id: "gorge", label: "\"It's about the gorges — the way the ground drops away.\"", pts: 40, track: "explore", reply: "Lena: \"Very Ithaca. They loved it.\"" },
        { id: "honest", label: "\"Honestly, I made it at 4 a.m.\"", pts: 20, track: "social", reply: "Lena: \"They laughed. Then they wrote things down. Next time, sleep.\"" },
      ] })], 120, "acad", 60),
      bowers: q("_", "First Prelim: CS 1110", "omar", "Omar here, Bowers, fueled by Gates Hall cold brew. CS 1110 prelim is in Barton. Office hours in Gates first?", [play("prelim", "Pass your CS 1110 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      humec: q("_", "First Prelim: Human Development", "hana", "Hi! Hana, HumEc. HD 1150 review session in Martha Van Rensselaer, then the prelim in Barton. MVR's café has the good muffins.", [play("prelim", "Pass your HD 1150 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      ilr: q("_", "First Prelim: Labor History", "rosa", "Rosa, ILR. Labor history prelim! Catherwood Library in Ives Hall first — the Kheel Center archives are unreal — then Barton.", [play("prelim", "Pass your ILRLR 1100 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      brooks: q("_", "First Prelim: Public Policy", "eli", "Eli, Brooks School. PUBPOL 1101 prelim in Barton. We meet on MVR's second floor first; there are whiteboards everywhere.", [play("prelim", "Pass your PUBPOL 1101 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
      dyson: q("_", "First Prelim: Business Management", "ben", "Ben, Dyson. I have a startup idea (later). First: AEM 1200 prelim. Warren Hall review, then Barton.", [play("prelim", "Pass your AEM 1200 prelim in Barton Hall", { pass: true, aplus: 850 })], 120, "acad", 60),
    }),
    q("y1f_fws", "Writing Seminar", "alvarez", "Your writing seminar (Goldwin Smith, Tuesdays) wants a place essay built on three primary sources from campus itself — lost IDs and historical plaques both count. Every plaque you read is a story nobody told you at orientation.", [
      collect(3, "Find 3 sources: lost IDs or historical plaques"),
    ], 90, "explore", 50, { req: "fws" }),
    q("y1f_chimes", "The Chimes", "priya", "Almost through your first semester 🎉 The chimesmasters let first-years play a tune up McGraw Tower. 161 steps. Worth it.", [play("chimes", "Climb McGraw Tower and play the Chimes")], 100, "social", 80,
      { done: "Half of campus just heard you play. Riley in the floor chat: \"was that YOU?? the bells??\"" }),
  ],
  sides: [
    q("y1f_s_dairy", "Dairy Bar Run", "priya", "The Dairy Bar in Stocking Hall uses milk from Cornell's own cows. We are going. I'm not asking.", [play("dairy_scoop", "Work a shift at the Dairy Bar")], 70, "social", 40),
    q("y1f_s_gorge", "First Gorge Walk", "maya", "Floor outing: the gorges! The Waterfall Run marker in Collegetown strings together every overlook from Cascadilla to Fall Creek. Stay on the trails and bridges and never swim in the gorges — they're beautiful and genuinely dangerous.", [play("waterfall_run", "Do the Waterfall Run with your floor (overlooks only, never the water)")], 60, "explore", 30),
    q("y1f_s_statues", "Ezra & Andrew", "riley", "someone told me the statues on the Arts Quad walk to the middle and shake hands at midnight if... nevermind. wanna go look?", [talk("riley", SPOT.artsQuad, ["Okay. Ezra on this side, A.D. White on that side, facing each other across the whole Quad since 1919.", "They've been staring at each other for a century. If they DID meet in the middle — what would they say?"], "Stake out the statues with Riley on the Arts Quad", { id: "statues", title: "Ezra & Andrew", prompt: "Riley is fully committed to this.", options: [
      { id: "tuition", label: "\"Ezra: 'They charge HOW much now?'\"", pts: 30, track: "social", reply: "Riley: \"Too real. A.D. White would faint.\"" },
      { id: "slope", label: "\"Andrew: 'Who put a library at the top of a hill?'\"", pts: 30, track: "explore", reply: "Riley: \"Every student who's ever climbed Libe Slope agrees.\"" },
      { id: "wave", label: "Nothing. They'd just wave. A century of eye contact.", pts: 30, track: "social", reply: "Riley: \"That's weirdly beautiful. I'm going to cry on the Arts Quad.\"" },
    ] })], 30, "explore", 30),
    // Riley's personality (choices.mate, rolled at move-in) decides the pact's lines and the peace-offering gift
    ...byMate("y1f_s_pact", {
      owl: q("_", "The Room Pact", "riley", "ok real talk: I'm a night owl. like a REAL one. can we make room rules before I ruin your sleep? I'm out front.", [
        talk("riley", "home", ["So. I do my best work at 2 a.m. Problem sets, laundry, existential crises.", "I got a lava lamp so I don't need the big light. What should our deal be?"], "Make a room pact with Riley", PACT)], 70, "dorm", 20,
        { reward: { pts: 0, track: "dorm", bux: 0, gift: ["lava_lamp"] }, done: "Riley left a lava lamp on your desk with a sticky note: \"for late study nights. peace offering.\" It's in your decor storage." }),
      neat: q("_", "The Room Pact", "riley", "hi!! quick thing. I made a chore chart. it's laminated. can we talk about it out front?", [
        talk("riley", "home", ["I labelled the mini fridge shelves. Mine, yours, and 'shared — ask first'.", "I also brought a rug, because the floor is... a floor. What's our deal?"], "Make a room pact with Riley", PACT)], 70, "dorm", 20,
        { reward: { pts: 0, track: "dorm", bux: 0, gift: ["rug_round_cream"] }, done: "Riley rolled out a cream rug and vacuumed it. Twice. A spare one is in your decor storage." }),
      plants: q("_", "The Room Pact", "riley", "so I may have brought nine plants. they need the window. can we negotiate? I'm out front with a pothos.", [
        talk("riley", "home", ["Meet Gerald. Gerald is a pothos. Gerald is unkillable, which is good, because I travel a lot.", "The other eight have names too. Anyway — what's our room deal?"], "Make a room pact with Riley", PACT)], 70, "dorm", 20,
        { reward: { pts: 0, track: "dorm", bux: 0, gift: ["plant_pothos"] }, done: "Riley gave you a cutting of Gerald. It's in your decor storage. Water it. Gerald is watching." }),
      music: q("_", "The Room Pact", "riley", "you ok with music in the room? like, a lot of music? let's set rules, I'm out front", [
        talk("riley", "home", ["I have headphones. I just also have opinions, and speakers.", "Here, I printed a gig poster for a band that doesn't exist. What's our deal?"], "Make a room pact with Riley", PACT)], 70, "dorm", 20,
        { reward: { pts: 0, track: "dorm", bux: 0, gift: ["poster_gig"] }, done: "Riley taped a gig poster above your desk: The Prelim Panic, one night only. A copy is in your decor storage." }),
    }),
    q("y1f_s_food", "Free Food", "jordan", "the free-food listserv just pinged. somewhere on campus there are bagels with nobody's name on them. go go go", [event("free_food", "Find a free-food event")], 50, "social", 20),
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
    { code: "ART 1301", title: "Drawing I", cr: 4, q: "y1s_course.aap", college: ["aap"] },
    { code: "INFO 1300", title: "Introductory Design and Programming for the Web", cr: 4, q: "y1s_course.bowers", college: ["bowers"] },
    { code: "DEA 1101", title: "Design Studio I", cr: 4, q: "y1s_course.humec", college: ["humec"] },
    { code: "ILROB 1220", title: "Introduction to Organizational Behavior", cr: 4, q: "y1s_course.ilr", college: ["ilr"] },
    { code: "PUBPOL 2300", title: "Introduction to Policy Analysis", cr: 4, q: "y1s_course.brooks", college: ["brooks"] },
    { code: "AEM 2100", title: "Introductory Statistics", cr: 4, q: "y1s_course.dyson", college: ["dyson"] },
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
      eng: q("_", "Duffield All-Nighter", "sam", "multivar problem set is due in Duffield at 8:40 and you're in Collegetown?? the TCAT leaves in 85 seconds. RUN. I'm saving you a seat in the atrium.", [play("tcat_catch", "Catch the TCAT up College Avenue to hand in the problem set", { pass: true, aplus: 800 })], 120, "acad", 60),
      arts: q("_", "Office Hours in Klarman", "alvarez", "Come to office hours in Klarman Hall. Your HIST 1531 paper is on the land-grant college, and the best primary source on campus is the Dairy Bar: Cornell's own cows, Cornell's own ice cream.", [play("dairy_scoop", "Field research: work a shift at the Dairy Bar in Stocking Hall", { pass: true, aplus: 2000 })], 120, "acad", 60),
      hotel: q("_", "Culinary Lab", "priya", "Culinary lab practical! Statler first, then we cook for real at the Morrison wok line.", [play("stir_fry", "Statler check-in, then pass your practical at the Morrison stir-fry station", { pass: true, aplus: 3200 })], 120, "acad", 60),
      aap: q("_", "Drawing the Quad", "lena", "Drawing I meets in Olive Tjaden Hall, then we go draw the Arts Quad in the cold. Bring gloves you can draw in (they don't exist).", [talk("lena", SPOT.artsQuad, ["Okay, my fingers stopped working ten minutes ago. Show me your page.", "...Oh, that's good. What made you pick it?"], "Draw the Arts Quad with Lena's Drawing I class", { id: "drawing", title: "Your Arts Quad drawing", prompt: "One page, frozen fingers.", options: [
        { id: "tower", label: "McGraw Tower against a white sky", pts: 40, track: "acad", reply: "Lena: \"The proportions are right. Nobody gets the tower right.\"" },
        { id: "people", label: "People cutting across the snow", pts: 40, track: "social", reply: "Lena: \"You drew the paths people actually walk. Very architect of you.\"" },
        { id: "statue", label: "Ezra's statue with a snow hat", pts: 30, track: "explore", reply: "Lena: \"Iconic. Put it on the studio wall.\"" },
      ] })], 120, "acad", 60),
      bowers: q("_", "Your First Website", "omar", "INFO 1300 project: build a real website. Lab in the new CIS Building on Hoy Road, then demo it.", [talk("omar", fac(F.cis), ["It loads! It actually loads. Okay, what's it FOR, though?"], "Demo your INFO 1300 site to Omar at the CIS Building", { id: "site", title: "Your INFO 1300 site", prompt: "What did you build?", options: [
        { id: "portfolio", label: "A portfolio of your best work", pts: 40, track: "acad", reply: "Omar: \"Clean. Recruiters will love it.\"" },
        { id: "map", label: "A live map of every quiet study spot on campus", pts: 50, track: "explore", reply: "Omar: \"This is the most important website at Cornell.\"" },
        { id: "club", label: "A site for your floor's intramural team", pts: 40, track: "social", reply: "Omar: \"Your floor is going to be insufferable now.\"" },
      ] })], 120, "acad", 60),
      humec: q("_", "Design Studio", "hana", "DEA studio in the Human Ecology Building: redesign a dorm room for real humans. Pitch day.", [talk("hana", fac(F.heb), ["DEA studio brief: redesign a North Campus double for real humans. The critic wants the one move that changes everything."], "Pitch your dorm redesign to Hana outside the Human Ecology Building", { id: "deabrief", title: "Your redesign move", prompt: "One move. Defend it.", options: [
        { id: "loft", label: "Loft both beds: a whole second floor of space", pts: 40, track: "dorm", reply: "Hana: \"The critic said 'obviously' and then 'brilliant'. In that order.\"" },
        { id: "light", label: "Move the desks to the window: daylight first", pts: 40, track: "acad", reply: "Hana: \"Human-centred. That's the whole college in one sentence.\"" },
        { id: "shared", label: "One big shared table instead of two desks", pts: 40, track: "social", reply: "Hana: \"Controversial. Riley would love it.\"" },
      ] })], 120, "acad", 60),
      ilr: q("_", "Group Dynamics", "rosa", "OB group exercise: King-Shaw Hall for the briefing, then our team runs a real shift on the Morrison stir-fry line and writes up who did what. Our group has a 'vibes person'. It's me.", [play("stir_fry", "Run a stir-fry shift as a team (serve 4+)", { pass: true, aplus: 3200 })], 120, "acad", 60),
      brooks: q("_", "Policy Analysis", "eli", "Policy analysis problem set: is the TCAT worth it? Data first: catch a real bus up College Avenue and time it. Then the review session in Uris Hall.", [play("tcat_catch", "Catch the TCAT up College Avenue (and time it)", { pass: true, aplus: 800 })], 120, "acad", 60),
      dyson: q("_", "Stats in the Stacks", "ben", "AEM 2100 stats — Mann Library's data desk is next door to Warren. Then I'm making you shelve. It's my work-study. Help.", [play("shelver", "Pass a shelving shift at Mann, next door to Warren", { pass: true, aplus: 1400 })], 120, "acad", 60),
      cals: q("_", "Food Science Lab", "jordan", "Food Sci lab is in Stocking Hall — and the lab literally ends at the Dairy Bar counter. Best class at Cornell, I said it.", [play("dairy_scoop", "Pass the Dairy Bar practical in Stocking Hall", { pass: true, aplus: 2000 })], 120, "acad", 60),
    }),
    q("y1s_fws2", "Second Writing Seminar", "alvarez", "Second seminar: the campus as archive. Read in Uris Library — the A.D. White reading room — then test your essay on real people: lead a tour from the Arts Quad, where every building is a document.", [play("tour_guide", "After reading in Uris Library, lead a campus tour from the Arts Quad (3+ questions right)", { pass: true, aplus: 800 })], 90, "acad", 50, { req: "fws" }),
    q("y1s_harvard", "Harvard Weekend", "dev", "HARVARD. LYNAH. FRIDAY. Get there early, the student section fills up fast. Bring a rubber fish (rubber. fish. only.) 🐟", [play("fish_toss", "Fish Toss for the Harvard game")], 100, "social", 60),
    q("y1s_roomie", "The Cereal Incident", "riley", "ok so. someone ate all my cereal. and the desk lamp is on at 2am every night. we should talk? outside? I'm by the door.", [
      talk("riley", "home", ["So... I don't want to make it a thing. But I'm making it a thing.", "The cereal I can let go. Mostly. The 2 a.m. lamp, though — I have an 8:40 in Rockefeller."], "Talk to Riley", {
        id: "roomie1", title: "What do you say?", prompt: "Riley looks like they rehearsed this.", remember: "Riley will remember how you handled this — next year, and at graduation.", options: [
          { id: "kind", label: "\"You're right. Lamp off at midnight, and I owe you cereal.\"", pts: 60, track: "social", reply: "Riley: \"...okay that was way easier than I thought. Roommate contract?\"" },
          { id: "direct", label: "\"Let's write a roommate agreement. Both of us.\"", pts: 50, track: "dorm", reply: "Riley: \"A contract. With clauses. I love it.\" (Maya has a template. Of course she does.)" },
          { id: "maya", label: "\"Want to ask Maya to help us figure it out?\"", pts: 50, track: "social", reply: "Maya: \"Proud of you both for asking. Snacks and a roommate agreement in my room, 8 PM.\"" },
          { id: "avoid", label: "\"Sure, sure.\" (Change nothing.)", pts: 10, track: "social", reply: "Riley: \"...cool.\" The lamp stays on. It gets weird for a week." },
        ],
      }),
    ], 40, "social", 30),
    q("y1s_dragon", "Dragon Day", "crew", "First-year architects are building the dragon in Rand Hall. On Dragon Day it marches across the Arts Quad. Come build — or come watch.", [
      any([play("dragon_build", "Build a dragon segment in Rand Hall"), talk("crew", SPOT.artsQuad, ["You came! The parade route runs right across the Arts Quad, toward the engineers' phoenix.", "Every year since 1901, more or less. Every year the dragon is bigger than it should be. Grab something and join the parade."], "Watch the route on the Arts Quad with the build crew", DRAGON_JOIN)], "Build in Rand Hall — or join the parade on the Arts Quad"),
    ], 70, "social", 50, { photo: "Dragon Day, freshman year" }),
    q("y1s_finals", "Finals at Olin", "jordan", "finals szn 😩 Olin is the move. I saved you a carrel (I did not). ECON final is 8 AM in Goldwin Smith and you're sleeping at a friend's on West tonight, so: plan the sprint up the slope.", [play("slope_sprint", "Exam morning: sprint up Libe Slope before McGraw Tower strikes eight", { pass: true, aplus: 850 }), choose(FOCUS, "Decide what sophomore year is about")], 120, "acad", 70),
    q("y1s_housing", "Housing Lottery", "maya", "Housing assignments for next year come out this week! Most sophomores move down to West Campus — the Gothics or one of the five Houses — but there's a lot more. Pick a vibe.", [
      choose({ id: "west_vibe", title: "Next year on West", prompt: "You'll choose your actual hall when you move in next fall.", options: [
        { id: "gothic", label: "The Gothics", blurb: "Stone, slate roofs, Baker Tower. Like living in a castle with bad Wi-Fi." },
        { id: "house", label: "A West Campus House", blurb: "Alice Cook, Becker, Bethe, Keeton or Rose: dining hall downstairs, house professor upstairs." },
        { id: "north", label: "Stay on North", blurb: "The sophomore halls (Toni Morrison, Ganędagǫ:) or a program house: Risley, Ujamaa, Akwe:kon, LLC, HILC, JAM, Ecology House." },
        { id: "coop", label: "A co-op", blurb: "Cook and clean together: Wari, Triphammer, Prospect of Whitby, Watermargin, Redbud, the Wait Avenue houses, 660 Stewart." },
        { id: "ctown", label: "Collegetown", blurb: "Cascadilla Hall, Sheldon Court or an apartment over College Avenue." },
        { id: "greek", label: "A chapter house", blurb: "Sophomores can live in a fraternity or sorority house on University Hill." },
      ] }, "Enter the housing lottery"),
    ], 40, "dorm", 30, { done: "Lottery done. You'll pick your actual room on moving day next fall." }),
  ],
  sides: [
    q("y1s_s_stars", "Clear Night at Fuertes", "maya", "Rare clear night! Fuertes Observatory opens its telescope to the public on clear Friday nights. Go after dark.", [play("stargazing", "Stargaze through the Fuertes telescope after dark")], 90, "explore", 50),
    q("y1s_s_trivia", "Trivia Night", "jordan", "Trivia Night in Willard Straight! We need someone who knows architects. That's you now apparently.", [event("trivia", "Play a round of Trivia Night in Willard Straight Hall")], 80, "social", 40),
  ],
};
