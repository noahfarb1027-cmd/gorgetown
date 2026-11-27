/** Sophomore year (docs/STORY.md §6): down the slope to West Campus, ClubFest, Homecoming, declaring, PE 2. */
import type { Chapter } from "../types";
import { F, SPOT, any, byClub, byCollege, choose, collect, decorate, enter, event, fac, go, move, play, q, room, talk, time } from "./kit";

const CLUB_CHOICE = {
  id: "club", title: "ClubFest: sign up for one", prompt: "Barton Hall is wall-to-wall tables. Pick the club you'll actually show up to.",
  options: [
    { id: "outing", label: "Outing Club", blurb: "Gorge trails, Beebe Lake, Outdoor Ed hikes." },
    { id: "chimes", label: "Chimes crew", blurb: "McGraw Tower's levers, 161 steps a day." },
    { id: "pep", label: "Pep band", blurb: "Lynah's loudest corner." },
    { id: "astro", label: "Astronomy society", blurb: "Clear nights at Fuertes." },
    { id: "culinary", label: "Culinary society", blurb: "Woks at Morrison, knives at Statler." },
  ],
};

export const Y2F: Chapter = {
  id: "y2f", year: 2, term: "Fall", title: "Down the Slope",
  dek: "You live on West now. Every class is up Libe Slope. Your calves will never be the same.",
  courses: [
    { code: "ENGRD 2020", title: "Statics & Mechanics of Solids", cr: 4, q: "y2f_course.eng", college: ["eng"] },
    { code: "ENGL 2800", title: "Creative Writing", cr: 4, q: "y2f_course.arts", college: ["arts"] },
    { code: "HADM 2210", title: "Financial Accounting for Hospitality", cr: 4, q: "y2f_course.hotel", college: ["hotel"] },
    { code: "PLSCI 1101", title: "Plants, Gardens & People", cr: 4, q: "y2f_course.cals", college: ["cals"] },
    { code: "PHYS 2213", title: "Physics II: Electromagnetism", cr: 4, q: "y2f_prelim" },
    { code: "ASTRO 1101", title: "From the Earth to the Universe", cr: 4 },
    { code: "PE 1450", title: "Homecoming Weekend Seminar (S/U)", cr: 3 },
  ],
  quests: [
    q("y2f_move", "Moving Down to West", "maya", "Proud of you!! Last text as your RA 🥲 West Campus is down Libe Slope — pick your hall and move in.", [
      move("West", "Move into a West Campus hall"),
      room("Go to your new room"),
      decorate(3, "Decorate your new room (3 things)"),
    ], 80, "dorm", 50, { reward: { pts: 0, track: "dorm", bux: 0, gift: ["lights_warm", "rug_round_cream"] }, done: "Care package from the family chat: warm string lights and a round rug. Room upgrade unlocked." }),
    q("y2f_clubfest", "ClubFest", "nia", "Hi! I'm Nia — I run ClubFest this year. It's in Barton Hall and there are 1,000+ clubs. Come find me at the front.", [
      enter(F.barton, "Go to ClubFest in Barton Hall"),
      choose(CLUB_CHOICE, "Sign up for a club"),
    ], 60, "social", 40),
    ...byClub("y2f_club", {
      outing: q("_", "Gorge Trail Day", "nia", "Outing Club's first hike: the Fall Creek gorge. Suspension bridge, then the falls at Beebe Lake. On the trail only. No swimming, ever.", [go(SPOT.suspension, "Cross the suspension bridge"), go(fac(F.beebe, 40), "Hike to Beebe Lake (Outdoor Ed: counts as PE)")], 90, "explore", 50, { req: "pe" }),
      chimes: q("_", "Chimes Auditions", "nia", "Chimes crew auditions are up the tower. They want 50% accuracy to start training. You've got this.", [enter(F.tower, "Climb McGraw Tower"), play("chimes", "Audition: pass a Chimes tune", { pass: true })], 90, "social", 50),
      pep: q("_", "Pep Band Debut", "dev", "you joined PEP BAND?? Lynah tonight. You're on fish duty AND horns.", [enter(F.lynah, "Get to Lynah Rink"), play("fish_toss", "Play the Fish Toss with the band")], 90, "social", 50),
      astro: q("_", "First Observing Night", "nia", "Astronomy society meets at Fuertes on clear nights. Bring a red flashlight and patience.", [time(19, 5, "Be at Fuertes after dark (7 PM – 5 AM Ithaca time)", fac(F.fuertes)), play("stargazing", "Trace the constellations", { pass: true })], 90, "explore", 50),
      culinary: q("_", "Wok Night", "nia", "Culinary society takes over a stir-fry station in Morrison tonight. Serve 4 plates to pass.", [play("stir_fry", "Serve 4 plates at the stir-fry station", { pass: true })], 90, "social", 50),
    }),
    q("y2f_homecoming", "Homecoming", "dev", "HOMECOMING. Schoellkopf. Coach says the kicker's sick and honestly you've been practising in your head. 6 of 10.", [go(fac(F.schoellkopf, 60), "Get to Schoellkopf Field"), play("field_goal", "Make 6 of 10 field goals", { pass: true, aplus: 9 })], 110, "ath", 70),
    ...byCollege("y2f_course", {
      eng: q("_", "Statics Lab", "sam", "statics lab in Carpenter Hall then the prelim. if the truss fails we fail. no pressure", [enter(F.carpenter, "Go to Carpenter Hall"), play("prelim", "Pass the ENGRD 2020 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Workshop in Goldwin Smith", "alvarez", "Your creative writing workshop meets in Goldwin Smith. Then walk the Arts Quad and find a story — two sources.", [enter(F.goldwin, "Workshop in Goldwin Smith Hall"), collect(2, "Find 2 stories on campus (IDs or plaques)")], 120, "acad", 60),
      hotel: q("_", "The Numbers Behind the Front Desk", "priya", "Accounting prelim in Statler — then you're helping me run the Dairy Bar counter for the case study.", [enter(F.statler, "Go to Statler Hall"), play("dairy_scoop", "Run the Dairy Bar counter (case study)", { pass: true, aplus: 2000 })], 120, "acad", 60),
      cals: q("_", "Field Trip: Botanic Gardens", "alvarez", "Plant Sciences field trip! The Botanic Gardens are east of campus — walk out and take notes.", [go(fac(F.botanic, 60), "Walk to the Cornell Botanic Gardens"), play("prelim", "Pass the PLSCI 1101 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
    }),
    q("y2f_prelim", "Physics Prelim", "jordan", "Physics II prelim. Barton. 7:30 PM. Why is it always 7:30 PM", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass the PHYS 2213 prelim", { pass: true, aplus: 850 })], 110, "acad", 60),
    q("y2f_house", "House Meeting", "riley", "plot twist: I'm on West too, two doors down 😎 house meeting on the terrace, come", [
      talk("riley", SPOT.westTerrace, ["Okay so it turns out living two doors apart is better than sharing a room. No offence.", "Wanna do a Collegetown apartment junior year? Or are you a West-lifer?"], "Meet Riley on the West Campus terrace", {
        id: "y3plan", title: "Junior year housing", prompt: "Riley's already looking at listings.", options: [
          { id: "ctown", label: "\"Collegetown. Let's do it.\"", pts: 40, track: "social", reply: "Riley: \"YES. Cascadilla Hall or Sheldon Court — both right by the gorge.\"" },
          { id: "west", label: "\"I'm staying on West.\"", pts: 40, track: "dorm", reply: "Riley: \"Respect. Dining hall downstairs is undefeated.\"" },
        ],
      }),
    ], 50, "social", 30),
  ],
  sides: [
    q("y2f_s_tcat", "Catch the Bus", "sam", "the TCAT leaves in 75 seconds and I'm in Collegetown. you too? RUN", [play("tcat_catch", "Catch the TCAT up College Avenue")], 70, "ath", 40),
    q("y2f_s_snow", "Snowball Fight", "dev", "Snowball fight on the Arts Quad when it snows! Throw one, take one.", [event("snowball", "Join a snowball fight")], 80, "social", 40),
    q("y2f_s_plaques", "Campus Historian", "alvarez", "There are forty historical plaques on campus. Read four this semester. You'll be surprised what's under your feet.", [collect(4, "Find 4 plaques or lost IDs")], 70, "explore", 40),
    q("y2f_s_dairy", "Sophomore Slump Sundae", "priya", "Sophomore slump is real. Prescription: Dairy Bar.", [play("dairy_scoop", "Scoop at the Dairy Bar")], 60, "social", 30),
  ],
};

export const Y2S: Chapter = {
  id: "y2s", year: 2, term: "Spring", title: "Lake Effect",
  dek: "Grey skies over Cayuga. You declare, you skate, you shelve, and you find the quiet places.",
  courses: [
    { code: "CS 2110", title: "Object-Oriented Programming & Data Structures", cr: 4, q: "y2s_course.eng", college: ["eng"] },
    { code: "PHIL 2310", title: "Ethics & the Good Life", cr: 4, q: "y2s_course.arts", college: ["arts"] },
    { code: "HADM 2360", title: "Hospitality Operations", cr: 4, q: "y2s_course.hotel", college: ["hotel"] },
    { code: "NS 2450", title: "Nutrition & Food Systems", cr: 4, q: "y2s_course.cals", college: ["cals"] },
    { code: "INFO 1200", title: "Information Ethics & Libraries", cr: 4, q: "y2s_shelver" },
    { code: "STSCI 2150", title: "Introductory Statistics", cr: 4, q: "y2s_finals" },
    { code: "LA 2010", title: "The Landscape of Cayuga", cr: 3, q: "y2s_gardens" },
  ],
  quests: [
    q("y2s_declare", "Declare", "alvarez", "Time to declare. Come by Day Hall — and if your heart's somewhere else, internal transfer is a real option. People do it every year.", [
      enter(F.day, "Go to Day Hall"),
      choose({ id: "declare", title: "Declare your major", prompt: "Stay in your college, or transfer internally to another one? (Your college-specific quests follow your choice.)", options: [
        { id: "stay", label: "Stay and declare", blurb: "You like it here. Mostly the buildings." },
        { id: "eng", label: "Transfer to Engineering" }, { id: "arts", label: "Transfer to Arts & Sciences" },
        { id: "hotel", label: "Transfer to Hotel" }, { id: "cals", label: "Transfer to CALS" },
      ] }, "Declare (or transfer)"),
    ], 50, "acad", 40),
    q("y2s_pe2", "PE: Skating", "dev", "PE credit #2 should obviously be skating at Lynah. 3 goals in the shootout and the coach signs off.", [enter(F.lynah, "Get to Lynah Rink"), play("lynah_shootout", "Score 3+ in the Lynah Shootout", { pass: true, aplus: 7 })], 110, "ath", 60, { req: "pe", done: "PE credit 2 of 2: done. Requirement complete." }),
    q("y2s_shelver", "Library Job", "jordan", "Mann Library is hiring student shelvers. Call numbers in order, 10 right to pass. You'd be great, you alphabetize your snacks.", [enter(F.mann, "Report to Mann Library"), play("shelver", "Pass your first shelving shift", { pass: true, aplus: 1400 })], 100, "acad", 60),
    ...byCollege("y2s_course", {
      eng: q("_", "Rhodes Hall Lab Hours", "sam", "2110 lab hours in Rhodes Hall, then the prelim. My code compiles. I don't know why. I'm scared.", [enter(F.rhodes, "Go to lab hours in Rhodes Hall"), play("prelim", "Pass the CS 2110 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Sage Chapel Reflection", "alvarez", "Ethics assignment: sit somewhere quiet and think for once. Sage Chapel is perfect. Then the prelim.", [enter(F.sage, "Reflect in Sage Chapel"), play("prelim", "Pass the PHIL 2310 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "Operations Shift", "priya", "Operations practicum: run a real line at the Morrison stir-fry station. Ticket times matter.", [enter(F.statler, "Clock in at Statler Hall"), play("stir_fry", "Pass the stir-fry operations practicum", { pass: true, aplus: 3200 })], 120, "acad", 60),
      cals: q("_", "Nutrition Fieldwork", "jordan", "Nutrition fieldwork: Kennedy Hall for the briefing, then the Dairy Bar to study what people actually order.", [enter(F.kennedy, "Briefing in Kennedy Hall"), play("dairy_scoop", "Fieldwork at the Dairy Bar", { pass: true, aplus: 2000 })], 120, "acad", 60),
    }),
    q("y2s_gardens", "Botanic Gardens", "maya", "(Maya, now a senior) Midterm stress tip that changed my life: the Botanic Gardens. Walk out east. Breathe.", [go(fac(F.botanic, 60), "Walk to the Cornell Botanic Gardens"), talk("maya", fac(F.botanic), ["You came! This used to be called the Plantations. My first year I came here every Sunday.", "Nobody tells you sophomore spring is the hard one. It is. You're doing fine."], "Find Maya in the Gardens")], 80, "explore", 40),
    q("y2s_finals", "Finals at Uris", "jordan", "Uris Library. The stacks. Total silence. Then stats final in Barton.", [enter(F.uris, "Study in Uris Library"), play("prelim", "Pass the STSCI 2150 final", { pass: true, aplus: 850 })], 120, "acad", 70),
  ],
  sides: [
    q("y2s_s_beebe", "Beebe Lake Loop", "nia", "Beebe Lake loop on a grey day. It's prettier than it has any right to be. Stay on the path.", [go(fac(F.beebe, 40), "Walk the Beebe Lake loop"), go(SPOT.suspension, "Finish at the suspension bridge")], 70, "explore", 40),
    q("y2s_s_trivia", "Trivia Rematch", "jordan", "Rematch at Trivia Night. They had a question about Bailey Hall's architect and I will NEVER recover.", [event("trivia", "Play Trivia Night in Willard Straight Hall")], 70, "social", 40),
    q("y2s_s_sprint", "Slope Day Training", "dev", "The slope. Up it. Fast. For no reason.", [play("slope_sprint", "Sprint up Libe Slope", { pass: true })], 60, "ath", 30),
  ],
};
