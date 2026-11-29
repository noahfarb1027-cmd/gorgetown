/** Sophomore year (docs/STORY.md §6): down the slope to West Campus, ClubFest, Homecoming, declaring, PE 2. */
import type { Chapter, ChoiceDef } from "../types";
import { CLUBS, COLLEGES } from "../types";
import { F, SPOT, any, byClub, byCollege, choose, collect, decorate, enter, event, fac, go, move, play, q, room, talk, time } from "./kit";

/** ClubFest: every club in types.ts CLUBS. Type to filter ("band", "sun", "rotc", "solar car"…). */
const CLUB_CHOICE: ChoiceDef = {
  id: "club", title: "ClubFest: sign up for one", prompt: "Barton Hall is wall-to-wall tables — over a thousand registered organisations. Pick the one you'll actually show up to.",
  options: CLUBS.map((c) => ({ id: c.id, label: c.name, blurb: c.blurb })),
  remember: "Your club has a quest every year from now on, through your senior send-off.",
};

export const Y2F: Chapter = {
  id: "y2f", year: 2, term: "Fall", title: "Down the Slope",
  dek: "Moving day again: most of your class goes down to West, every class is up a hill, and your calves will never be the same.",
  courses: [
    { code: "ENGRD 2020", title: "Statics & Mechanics of Solids", cr: 4, q: "y2f_course.eng", college: ["eng"] },
    { code: "ENGL 2800", title: "Creative Writing", cr: 4, q: "y2f_course.arts", college: ["arts"] },
    { code: "HADM 2210", title: "Financial Accounting for Hospitality", cr: 4, q: "y2f_course.hotel", college: ["hotel"] },
    { code: "PLSCI 1101", title: "Plants, Gardens & People", cr: 4, q: "y2f_course.cals", college: ["cals"] },
    { code: "ARCH 2101", title: "Design III", cr: 4, q: "y2f_course.aap", college: ["aap"] },
    { code: "INFO 2950", title: "Introduction to Data Science", cr: 4, q: "y2f_course.bowers", college: ["bowers"] },
    { code: "NS 1600", title: "Nutrition, Health & the Life Course", cr: 4, q: "y2f_course.humec", college: ["humec"] },
    { code: "ILRLE 2400", title: "Economics of Wages and Employment", cr: 4, q: "y2f_course.ilr", college: ["ilr"] },
    { code: "PUBPOL 2350", title: "The U.S. Health Care System", cr: 4, q: "y2f_course.brooks", college: ["brooks"] },
    { code: "AEM 2210", title: "Financial Accounting", cr: 4, q: "y2f_course.dyson", college: ["dyson"] },
    { code: "PHYS 2213", title: "Physics II: Electromagnetism", cr: 4, q: "y2f_prelim" },
    { code: "ASTRO 1101", title: "From the Earth to the Universe", cr: 4 },
    { code: "PE 1450", title: "Homecoming Weekend Seminar (S/U)", cr: 3 },
  ],
  quests: [
    q("y2f_move", "Moving Day", "maya", "Proud of you!! Last text as your RA 🥲 Moving day: most sophomores go down Libe Slope to West, but North's sophomore halls, program houses, the co-ops and Collegetown are all yours to pick now.", [
      move("Any", "Move into your sophomore home"),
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
      band: q("_", "Band Camp", "nia", "Big Red Marching Band rehearsal at the Fischell Band Center, then a run-through on Schoellkopf Field. Hats on.", [enter(F.fischell, "Rehearse at the Fischell Band Center"), go(fac(F.schoellkopf, 60), "March the halftime show at Schoellkopf")], 90, "social", 50),
      acappella: q("_", "Auditions", "nia", "A cappella auditions in Barnes Hall's auditorium. Sing sixteen bars. Breathe.", [enter(F.barnes, "Audition in Barnes Hall"), talk("nia", fac(F.barnes), ["They want one more song. Something that shows your range."], "Pick your callback song", { id: "song", title: "Callback song", prompt: "What do you sing?", options: [
        { id: "ballad", label: "A slow ballad", pts: 30, track: "social", reply: "Nia: \"Chills. Actual chills. You're in.\"" },
        { id: "alma", label: "The Alma Mater, \"Far Above Cayuga's Waters\"", pts: 40, track: "social", reply: "Nia: \"Bold. Everyone sang along. You're in.\"" },
        { id: "pop", label: "Whatever's on the radio this week", pts: 30, track: "social", reply: "Nia: \"The beatboxer loved it. You're in.\"" },
      ] })], 90, "social", 50),
      sun: q("_", "First Byline", "nia", "The Sun needs a campus-life story by deadline. Interview someone on Ho Plaza and fact-check two things on the way.", [go(SPOT.hoPlaza, "Find a story on Ho Plaza"), talk("riley", SPOT.hoPlaza, ["You're interviewing ME? About the dining halls? Okay. On the record: Morrison's stir-fry is the best food on campus."], "Interview Riley on Ho Plaza"), collect(2, "Fact-check 2 details (IDs or plaques)")], 90, "social", 50),
      debate: q("_", "First Tournament", "nia", "Debate practice round in Goldwin Smith. The motion drops in fifteen minutes. You'll get a side.", [enter(F.goldwin, "Practice round in Goldwin Smith Hall"), talk("nia", fac(F.goldwin), ["Motion: \"This house would ban cars from the center of campus.\" You're up."], "Argue the motion", { id: "motion", title: "Your opening", prompt: "Seven minutes, starting now.", options: [
        { id: "gov", label: "Argue for it: safety and quiet", pts: 40, track: "acad", reply: "Nia: \"Judges gave you the round. Nice.\"" },
        { id: "opp", label: "Argue against it: deliveries, access, accessibility", pts: 40, track: "acad", reply: "Nia: \"The accessibility point won it. Great clash.\"" },
        { id: "poi", label: "Take every point of information", pts: 30, track: "social", reply: "Nia: \"Chaotic. Effective. Let's work on time management.\"" },
      ] })], 90, "acad", 50),
      clubsport: q("_", "Tryouts", "dev", "club team tryouts! conditioning test in Barton: a 400. then we're friends forever", [enter(F.barton, "Tryouts in Barton Hall"), play("run_400", "Run the 400 for the coaches", { pass: true })], 90, "ath", 50),
      hockey: q("_", "Season Tickets", "dev", "student season tickets: CLAIMED. first game at Lynah. you're in the section now. fish toss rules apply", [enter(F.lynah, "Find the student section at Lynah"), play("fish_toss", "Fish Toss with the section")], 90, "social", 50),
      rotc: q("_", "Dawn PT", "cadre", "ROTC physical training. Barton Hall, early. Bring water.", [time(5, 9, "Be at Barton Hall at dawn (5–9 AM Ithaca time)", fac(F.barton)), play("run_400", "Run the PT 400 in Barton", { pass: true })], 90, "ath", 50),
      projteam: q("_", "Join the Team", "sam", "my project team is building a SOLAR CAR. shop's in Upson. come pick a subteam", [enter(F.upson, "Visit the team shop in Upson Hall"), talk("sam", fac(F.upson), ["Okay: chassis, electrical, or software? We need all three. We need sleep too but that's not a subteam."], "Pick a subteam", { id: "subteam", title: "Your subteam", prompt: "Where do you want to be at 2 a.m.?", options: [
        { id: "chassis", label: "Chassis: carbon fibre and welding", pts: 40, track: "acad", reply: "Sam: \"Safety glasses are in the bin. Welcome.\"" },
        { id: "electrical", label: "Electrical: the battery pack and solar array", pts: 40, track: "acad", reply: "Sam: \"Don't lick the battery. Welcome.\"" },
        { id: "software", label: "Software: telemetry and race strategy", pts: 40, track: "acad", reply: "Sam: \"The dashboard is yours. Welcome.\"" },
        { id: "business", label: "Business: sponsors and outreach", pts: 40, track: "social", reply: "Sam: \"Finally. Someone who can talk to humans.\"" },
      ] })], 90, "acad", 50),
      slope: q("_", "First Shoot", "nia", "Slope Media wants b-roll of Libe Slope at golden hour. Film the slope, then find two stories to cut in.", [go(SPOT.libeSlope, "Film on Libe Slope"), collect(2, "Find 2 stories to film (IDs or plaques)")], 90, "social", 50),
      dragon: q("_", "Build Season Starts", "crew", "Dragon Day is in March, but the build crew starts now: sketch the frame in Rand Hall, then cut parts in the Foundry.", [enter(F.rand, "Design meeting in Rand Hall"), enter(F.foundry, "Cut parts in the Foundry")], 90, "social", 50),
      dance: q("_", "Auditions", "nia", "Dance troupe auditions in the Helen Newman studio. Learn the combo, then show us your style.", [enter(F.newman, "Audition at Helen Newman Hall"), talk("nia", fac(F.newman), ["Last eight counts are freestyle. What's your style?"], "Freestyle the last eight counts", { id: "dance", title: "Your style", prompt: "Five, six, seven, eight—", options: [
        { id: "hiphop", label: "Hip-hop", pts: 40, track: "social", reply: "Nia: \"Clean hits. You're in.\"" },
        { id: "contemporary", label: "Contemporary", pts: 40, track: "social", reply: "Nia: \"So much control. You're in.\"" },
        { id: "cultural", label: "A dance from home", pts: 50, track: "social", reply: "Nia: \"Teach us that. Seriously. You're in.\"" },
      ] })], 90, "social", 50),
      coe: q("_", "Climbing PE", "nia", "Cornell Outdoor Education's climbing class is a PE credit: the Lindseth Climbing Wall in Bartels, then a trail day at Beebe Lake.", [enter(F.bartels, "Climb the Lindseth wall in Bartels Hall"), go(fac(F.beebe, 40), "Trail day at Beebe Lake (Outdoor Ed: counts as PE)")], 90, "ath", 50, { req: "pe" }),
      service: q("_", "Volunteer Orientation", "nia", "Public Service Center orientation in Barnes Hall, then your first shift at a Collegetown food drive.", [enter(F.barnes, "Orientation at the Public Service Center (Barnes Hall)"), go(SPOT.collegetown, "Help at the food drive in Collegetown")], 90, "social", 50),
      research: q("_", "Find a Lab", "alvarez", "Undergrads can join research labs from sophomore year. Weill Hall has open lab hours — go ask.", [enter(F.weill, "Knock on doors in Weill Hall"), talk("alvarez", fac(F.weill), ["A PI said yes? Wonderful. What kind of lab is it?"], "Tell Prof. Alvarez about the lab", { id: "lab", title: "Your lab", prompt: "Sophomore research. Pick a field.", options: [
        { id: "bio", label: "Cell biology: pipettes and patience", pts: 40, track: "acad", reply: "Prof. Alvarez: \"Label everything. Twice.\"" },
        { id: "social", label: "Social science: surveys and interviews", pts: 40, track: "acad", reply: "Prof. Alvarez: \"People are the hardest data. Good choice.\"" },
        { id: "field", label: "Field ecology: gorges and streams", pts: 40, track: "explore", reply: "Prof. Alvarez: \"Waders, not swimming. You know the rule.\"" },
      ] })], 90, "acad", 50),
    }),
    q("y2f_homecoming", "Homecoming", "dev", "HOMECOMING. Schoellkopf. Coach says the kicker's sick and honestly you've been practising in your head. 6 of 10.", [go(fac(F.schoellkopf, 60), "Get to Schoellkopf Field"), play("field_goal", "Make 6 of 10 field goals", { pass: true, aplus: 9 })], 110, "ath", 70, { photo: "Homecoming at Schoellkopf" }),
    ...byCollege("y2f_course", {
      eng: q("_", "Statics Lab", "sam", "statics lab in Carpenter Hall then the prelim. if the truss fails we fail. no pressure", [enter(F.carpenter, "Go to Carpenter Hall"), play("prelim", "Pass the ENGRD 2020 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Workshop in Goldwin Smith", "alvarez", "Your creative writing workshop meets in Goldwin Smith. Then walk the Arts Quad and find a story — two sources.", [enter(F.goldwin, "Workshop in Goldwin Smith Hall"), collect(2, "Find 2 stories on campus (IDs or plaques)")], 120, "acad", 60),
      hotel: q("_", "The Numbers Behind the Front Desk", "priya", "Accounting prelim in Statler — then you're helping me run the Dairy Bar counter for the case study.", [enter(F.statler, "Go to Statler Hall"), play("dairy_scoop", "Run the Dairy Bar counter (case study)", { pass: true, aplus: 2000 })], 120, "acad", 60),
      aap: q("_", "Site Visit", "lena", "Design III site analysis: start under Sibley Hall's dome, then photograph your site — two details that tell its story.", [enter(F.sibley, "Studio meeting in Sibley Hall"), collect(2, "Document 2 site details (IDs or plaques)")], 120, "acad", 60),
      bowers: q("_", "Data Science", "omar", "INFO 2950 project: a dataset of every historical plaque on campus. Lab in the CIS Building, then go collect data.", [enter(F.cis, "Lab in the Computing and Information Science Building"), collect(3, "Collect 3 data points (IDs or plaques)")], 120, "acad", 60),
      humec: q("_", "Nutrition Prelim", "hana", "NS prelim! Savage Hall is where Nutritional Sciences lives. Review there, then Barton.", [enter(F.savage, "Review in Savage Hall"), play("prelim", "Pass the NS 1600 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      ilr: q("_", "Wages Prelim", "rosa", "Labor econ prelim. Ives Hall East for the TA session, then Barton. Supply and demand, but for people.", [enter(F.ivesEast, "TA session in Ives Hall East"), play("prelim", "Pass the ILRLE 2400 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      brooks: q("_", "The Health Care System", "eli", "Health policy field visit: Cornell Health, to see how a clinic actually runs. Then the prelim.", [enter(F.health, "Field visit to Cornell Health"), play("prelim", "Pass the PUBPOL 2350 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      dyson: q("_", "Accounting Case", "ben", "AEM 2210 case: the Dairy Bar's books. Lecture in Warren, then work the counter so we know the real costs.", [enter(F.warren, "Lecture in Warren Hall"), play("dairy_scoop", "Run the Dairy Bar counter (case study)", { pass: true, aplus: 2000 })], 120, "acad", 60),
      cals: q("_", "Field Trip: Botanic Gardens", "alvarez", "Plant Sciences field trip! The Botanic Gardens are east of campus — walk out and take notes.", [go(fac(F.botanic, 60), "Walk to the Cornell Botanic Gardens"), play("prelim", "Pass the PLSCI 1101 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
    }),
    // branch (freshman finals, choices.focus): Jordan's study group or Nia's open house before the same prelim
    q("y2f_prelim", "Physics Prelim", "jordan", "Physics II prelim. Barton. 7:30 PM. Why is it always 7:30 PM", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass the PHYS 2213 prelim", { pass: true, aplus: 850 })], 110, "acad", 60, { only: { branch: { focus: ["none"] } } }),
    q("y2f_prelim.study", "The Study Group", "jordan", "remember finals at Olin? I kept the carrel. Physics II study group on the fourth floor, then the prelim in Barton at 7:30. bring snacks, I'm bringing flashcards", [
      enter(F.olin, "Join Jordan's study group in Olin Library"),
      talk("jordan", fac(F.olin), ["Okay: three of us, one whiteboard, all of electromagnetism.", "How do we split it?"], "Plan the night with Jordan outside Olin", { id: "study", title: "How do you study?", prompt: "Jordan uncaps a marker like it's a sword.", options: [
        { id: "teach", label: "Take turns teaching each other one problem", pts: 40, track: "acad", reply: "Jordan: \"You explained Gauss's law better than the TA. Don't tell the TA.\"" },
        { id: "past", label: "Do every old prelim on the course website", pts: 40, track: "acad", reply: "Jordan: \"Seven old prelims. We're unstoppable. And very tired.\"" },
      ] }),
      enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass the PHYS 2213 prelim", { pass: true, aplus: 850 }),
    ], 70, "acad", 60, { only: { branch: { focus: ["books"] } } }),
    q("y2f_prelim.scene", "Open House at the Straight", "nia", "Jordan says you're putting yourself out there this year — perfect. Club open house in Willard Straight tonight, before your Physics II prelim. Come say hi first.", [
      enter(F.straight, "Go to the open house in Willard Straight Hall"),
      talk("nia", fac(F.straight), ["Every table in the Memorial Room wants you. Okay, not every table. Most tables.", "You've got an hour before your prelim. What do you try?"], "Find Nia outside Willard Straight", { id: "openhouse", title: "One hour, a hundred tables", prompt: "Pick something you've never done.", options: [
        { id: "improv", label: "The improv troupe's two-minute scene", pts: 40, track: "social", reply: "Nia: \"You played a lost tourist on the suspension bridge. They want you back.\"" },
        { id: "swing", label: "A swing dance lesson in the corner", pts: 40, track: "social", reply: "Nia: \"You stepped on four feet. Three of them apologised to YOU.\"" },
      ] }),
      enter(F.barton, "Run to your prelim in Barton Hall"), play("prelim", "Pass the PHYS 2213 prelim", { pass: true, aplus: 850 }),
    ], 70, "acad", 60, { only: { branch: { focus: ["scene"] } } }),
    q("y2f_house", "House Meeting", "riley", "plot twist: I'm on West, by the terrace 😎 come hang, I want to talk junior-year housing", [
      talk("riley", SPOT.westTerrace, ["Okay so it turns out not sharing a room is better than sharing a room. No offence.", "Wanna do Collegetown junior year? Or are you a West-lifer? Co-op person? Townhouses?"], "Meet Riley on the West Campus terrace", {
        id: "y3plan", title: "Junior year housing", prompt: "Riley's already looking at listings.", options: [
          { id: "ctown", label: "\"Collegetown. Let's do it.\"", pts: 40, track: "social", reply: "Riley: \"YES. Cascadilla Hall or Sheldon Court — both right by the gorge.\"" },
          { id: "west", label: "\"I'm staying on West.\"", pts: 40, track: "dorm", reply: "Riley: \"Respect. Dining hall downstairs is undefeated.\"" },
          { id: "coop", label: "\"A co-op. Cooking dinner for twenty sounds fun.\"", pts: 40, track: "social", reply: "Riley: \"Watermargin and Wari have the best dinners, I've heard. Invite me.\"" },
          { id: "north", label: "\"Townhouses on North, or a program house.\"", pts: 40, track: "dorm", reply: "Riley: \"Back up the hill?! Bold. Your calves will thank you.\"" },
          { id: "undecided", label: "\"No idea yet. I'll see in the spring.\"", pts: 30, track: "social", reply: "Riley: \"Valid. The lottery decides for most of us anyway.\"" },
        ],
      }),
    ], 50, "social", 30, { only: { branch: { riley: ["close"] } } }),
    q("y2f_house.rift", "Riley Went Quiet", "maya", "(Maya, checking on her old floor) Hey — Riley hasn't been on the floor chat since the cereal thing last spring. Their housemates say they basically live in Willard Straight now. Maybe go find them?", [
      enter(F.straight, "Look for Riley in Willard Straight Hall"),
      talk("riley", fac(F.straight), ["Oh. Hi. I didn't think you'd... hi.", "Freshman spring was weird. You said \"sure, sure\" and then nothing changed, and I kind of stopped trying. That's on me too.", "So. Are we doing this, or are we just two people who used to share a mini fridge?"], "Find Riley outside Willard Straight", {
        id: "mend", title: "What do you tell Riley?", prompt: "Riley's holding two coffees. One might be for you.", remember: "Riley will remember this — junior year, senior year, and at Commencement.", options: [
          { id: "apologise", label: "\"I'm sorry about freshman year. The lamp, the 'sure, sure'. Can we start over?\"", pts: 40, track: "social", reply: "Riley: \"...yeah. Yeah, okay. The second coffee was for you, by the way.\"" },
          { id: "letgo", label: "\"No hard feelings. I think we just want different things.\"", pts: 40, track: "dorm", reply: "Riley: \"Fair. Good luck out there, roommate.\" They keep both coffees." },
        ],
      }),
    ], 50, "social", 30, { only: { branch: { riley: ["drift", "mended", "apart"] } } }),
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
    { code: "ARCH 2611", title: "Architecture and Its History I", cr: 4, q: "y2s_course.aap", college: ["aap"] },
    { code: "CS 2800", title: "Discrete Structures", cr: 4, q: "y2s_course.bowers", college: ["bowers"] },
    { code: "FSAD 1250", title: "Art, Design and Visual Thinking", cr: 4, q: "y2s_course.humec", college: ["humec"] },
    { code: "ILRLR 2050", title: "Introduction to Labor and Employment Law", cr: 4, q: "y2s_course.ilr", college: ["ilr"] },
    { code: "PUBPOL 2101", title: "Statistics for Public Policy", cr: 4, q: "y2s_course.brooks", college: ["brooks"] },
    { code: "AEM 2400", title: "Marketing", cr: 4, q: "y2s_course.dyson", college: ["dyson"] },
    { code: "INFO 1200", title: "Information Ethics & Libraries", cr: 4, q: "y2s_shelver" },
    { code: "STSCI 2150", title: "Introductory Statistics", cr: 4, q: "y2s_finals" },
    { code: "LA 2010", title: "The Landscape of Cayuga", cr: 3, q: "y2s_gardens" },
  ],
  quests: [
    q("y2s_declare", "Declare", "alvarez", "Time to declare. Come by Day Hall — and if your heart's somewhere else, internal transfer is a real option. People do it every year.", [
      enter(F.day, "Go to Day Hall"),
      choose({ id: "declare", title: "Declare your major", prompt: "Stay in your college, or transfer internally to another one? (Your college-specific quests follow your choice.)", options: [
        { id: "stay", label: "Stay and declare", blurb: "You like it here. Mostly the buildings." },
        ...COLLEGES.map((c) => ({ id: c.id, label: c.id === "bowers" ? "Affiliate with a Bowers major (CS, information science, statistics)" : `Transfer internally to ${c.short}`, blurb: c.name })),
      ] }, "Declare (or transfer)"),
    ], 50, "acad", 40),
    q("y2s_pe2", "PE: Skating", "dev", "PE credit #2 should obviously be skating at Lynah. 3 goals in the shootout and the coach signs off.", [enter(F.lynah, "Get to Lynah Rink"), play("lynah_shootout", "Score 3+ in the Lynah Shootout", { pass: true, aplus: 7 })], 110, "ath", 60, { req: "pe", done: "PE credit 2 of 2: done. Requirement complete." }),
    q("y2s_shelver", "Library Job", "jordan", "Mann Library is hiring student shelvers. Call numbers in order, 10 right to pass. You'd be great, you alphabetize your snacks.", [enter(F.mann, "Report to Mann Library"), play("shelver", "Pass your first shelving shift", { pass: true, aplus: 1400 })], 100, "acad", 60),
    ...byCollege("y2s_course", {
      eng: q("_", "Rhodes Hall Lab Hours", "sam", "2110 lab hours in Rhodes Hall, then the prelim. My code compiles. I don't know why. I'm scared.", [enter(F.rhodes, "Go to lab hours in Rhodes Hall"), play("prelim", "Pass the CS 2110 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Sage Chapel Reflection", "alvarez", "Ethics assignment: sit somewhere quiet and think for once. Sage Chapel is perfect. Then the prelim.", [enter(F.sage, "Reflect in Sage Chapel"), play("prelim", "Pass the PHIL 2310 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "Operations Shift", "priya", "Operations practicum: run a real line at the Morrison stir-fry station. Ticket times matter.", [enter(F.statler, "Clock in at Statler Hall"), play("stir_fry", "Pass the stir-fry operations practicum", { pass: true, aplus: 3200 })], 120, "acad", 60),
      aap: q("_", "Reading the Campus", "lena", "Arch history: the Fine Arts Library in Rand, then give a tour that actually knows who built what.", [enter(F.rand, "Research in the Fine Arts Library (Rand Hall)"), play("tour_guide", "Give an architecture tour (3+ questions right)", { pass: true, aplus: 800 })], 120, "acad", 60),
      bowers: q("_", "Discrete Prelim", "omar", "CS 2800 prelim. Proof by induction, proof by panic. Gates Hall study room, then Barton.", [enter(F.gates, "Study in Gates Hall"), play("prelim", "Pass the CS 2800 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      humec: q("_", "Looking at Art", "hana", "FSAD studio in the Human Ecology Building, then sketch at the Johnson Museum. Free admission, best view of the lake.", [enter(F.heb, "Studio in the Human Ecology Building"), enter(F.johnson, "Sketch in the Johnson Museum of Art")], 120, "acad", 60),
      ilr: q("_", "Employment Law", "rosa", "Employment law prelim: Catherwood for the case readings, then Barton.", [enter(F.ives, "Case readings at Catherwood (Ives Hall)"), play("prelim", "Pass the ILRLR 2050 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      brooks: q("_", "Policy Stats", "eli", "Stats for policy: problem set on MVR's whiteboards, then the prelim.", [enter(F.mvr, "Work in Martha Van Rensselaer Hall"), play("prelim", "Pass the PUBPOL 2101 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      dyson: q("_", "Market Research", "ben", "Marketing project: ask real students what they'd buy. Ho Plaza at lunch is the best focus group on campus.", [go(SPOT.hoPlaza, "Survey students on Ho Plaza"), talk("ben", SPOT.hoPlaza, ["Okay. Data's in. What's our product?"], "Pick your product with Ben", { id: "product", title: "Your marketing project", prompt: "What are you selling?", options: [
        { id: "app", label: "An app that finds free food on campus", pts: 40, track: "social", reply: "Ben: \"Every first-year will download it by Friday. Ship it.\"" },
        { id: "gear", label: "Ice cleats for walking up Libe Slope", pts: 40, track: "explore", reply: "Ben: \"A real need. Every February.\"" },
        { id: "coffee", label: "A coffee cart outside Barton during prelims", pts: 40, track: "acad", reply: "Ben: \"7:30 PM caffeine. Genius.\"" },
      ] })], 120, "acad", 60),
      cals: q("_", "Nutrition Fieldwork", "jordan", "Nutrition fieldwork: Kennedy Hall for the briefing, then the Dairy Bar to study what people actually order.", [enter(F.kennedy, "Briefing in Kennedy Hall"), play("dairy_scoop", "Fieldwork at the Dairy Bar", { pass: true, aplus: 2000 })], 120, "acad", 60),
    }),
    // branch (choices.focus): a TA job in Uris Hall, or the open mic at the Temple of Zeus; older saves keep the Gardens
    q("y2s_gardens", "Botanic Gardens", "maya", "(Maya, now a senior) Midterm stress tip that changed my life: the Botanic Gardens. Walk out east. Breathe.", [go(fac(F.botanic, 60), "Walk to the Cornell Botanic Gardens"), talk("maya", fac(F.botanic), ["You came! This used to be called the Plantations. My first year I came here every Sunday.", "Nobody tells you sophomore spring is the hard one. It is. You're doing fine."], "Find Maya in the Gardens")], 80, "explore", 40, { only: { branch: { focus: ["none"] } } }),
    q("y2s_gardens.ta", "Undergrad TA", "alvarez", "All that time in the Olin carrels paid off: the department wants you as an undergraduate TA for an intro course. Your section meets in Uris Hall. Come find me after.", [
      enter(F.urisHall, "Teach your first section in Uris Hall"),
      talk("alvarez", fac(F.urisHall), ["How did your first section go? Honestly.", "Every TA has one student who never says a word. How do you reach yours?"], "Debrief with Prof. Alvarez outside Uris Hall", { id: "section", title: "The quiet student", prompt: "Prof. Alvarez waits, like someone who has asked this question to a lot of TAs.", options: [
        { id: "hours", label: "Invite them to office hours, one on one", pts: 40, track: "acad", reply: "Prof. Alvarez: \"That's how I got my start, you know. Someone invited me.\"" },
        { id: "pairs", label: "Put everyone in pairs so nobody has to talk to the whole room", pts: 40, track: "social", reply: "Prof. Alvarez: \"Clever. The quiet ones usually have the best answers.\"" },
      ] }),
    ], 40, "acad", 40, { only: { branch: { focus: ["books"] } } }),
    q("y2s_gardens.mic", "Open Mic at the Temple of Zeus", "nia", "Open mic at the Temple of Zeus — the café in Klarman Hall. Five minutes, any talent, very forgiving crowd. You said yes to everything this year. Say yes to this.", [
      enter(F.klarman, "Sign up at the Temple of Zeus café in Klarman Hall"),
      talk("nia", fac(F.klarman), ["You're on after the slam poet and before the ukulele. No pressure.", "So what are you doing up there?"], "Find Nia outside Klarman Hall before your set", { id: "mic", title: "Your five minutes", prompt: "The barista dims the lights. Sort of.", options: [
        { id: "poem", label: "A poem about Libe Slope in February", pts: 40, track: "social", reply: "Nia: \"Someone in the back yelled 'TOO REAL'. Highest honour.\"" },
        { id: "song", label: "A song you wrote at 2 a.m.", pts: 40, track: "social", reply: "Nia: \"The ukulele guy wants to start a band with you.\"" },
        { id: "standup", label: "Five minutes of stand-up about the TCAT", pts: 40, track: "social", reply: "Nia: \"A bus driver was in the audience. He laughed hardest.\"" },
      ] }),
      go(fac(F.botanic, 60), "Walk it off in the Botanic Gardens with your new friends"),
    ], 40, "social", 40, { only: { branch: { focus: ["scene"] } } }),
    q("y2s_finals", "Finals at Uris", "jordan", "Uris Library. The stacks. Total silence. Then stats final in Barton.", [enter(F.uris, "Study in Uris Library"), play("prelim", "Pass the STSCI 2150 final", { pass: true, aplus: 850 })], 120, "acad", 70),
  ],
  sides: [
    q("y2s_s_beebe", "Beebe Lake Loop", "nia", "Beebe Lake loop on a grey day. It's prettier than it has any right to be. Stay on the path.", [go(fac(F.beebe, 40), "Walk the Beebe Lake loop"), go(SPOT.suspension, "Finish at the suspension bridge")], 70, "explore", 40),
    q("y2s_s_trivia", "Trivia Rematch", "jordan", "Rematch at Trivia Night. They had a question about Bailey Hall's architect and I will NEVER recover.", [event("trivia", "Play Trivia Night in Willard Straight Hall")], 70, "social", 40),
    q("y2s_s_sprint", "Slope Day Training", "dev", "The slope. Up it. Fast. For no reason.", [play("slope_sprint", "Sprint up Libe Slope", { pass: true })], 60, "ath", 30),
  ],
};
