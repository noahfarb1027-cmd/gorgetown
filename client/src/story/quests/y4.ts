/** Senior year + Commencement (docs/STORY.md §6): capstone, mentoring Theo, Slope Day, graduation at Schoellkopf. */
import type { Chapter } from "../types";
import { F, SPOT, any, byClub, byCollege, collect, decorate, enter, fac, go, move, play, q, room, talk } from "./kit";

export const Y4F: Chapter = {
  id: "y4f", year: 4, term: "Fall", title: "Last First Day",
  dek: "Everything is the last one. The last first day, the last Homecoming, the last climb up the tower.",
  courses: [
    { code: "CEE 4550", title: "Senior Design I", cr: 4, q: "y4f_cap.eng", college: ["eng"] },
    { code: "ENGL 4950", title: "Honors Essay Tutorial I", cr: 4, q: "y4f_cap.arts", college: ["arts"] },
    { code: "HADM 4890", title: "Student-Run Hotel Weekend: Planning", cr: 4, q: "y4f_cap.hotel", college: ["hotel"] },
    { code: "ALS 4940", title: "CALS Capstone I", cr: 4, q: "y4f_cap.cals", college: ["cals"] },
    { code: "EDUC 2410", title: "Mentoring & Peer Advising", cr: 4, q: "y4f_mentor" },
    { code: "MUSIC 2220", title: "Carillon & Chimes II", cr: 3, q: "y4f_tower" },
    { code: "PE 1600", title: "Homecoming Practicum (S/U)", cr: 4 },
  ],
  quests: [
    q("y4f_room", "Senior Room", "fam", "Last first day!!! 😭 We sent one more box. Make the room nice, you've earned it.", [
      move("Any", "Choose your senior-year home (keep it or move)"),
      room("Go to your room"),
      decorate(5, "Make your senior room (5 things)"),
    ], 80, "dorm", 60, { reward: { pts: 0, track: "dorm", bux: 0, gift: ["record_player", "goose_plush"] }, done: "The last care package: a record player and a goose plush \"for emotional support.\"" }),
    ...byCollege("y4f_cap", {
      eng: q("_", "Capstone Kickoff", "sam", "senior design teams posted!! we're together. Duffield, then the design review in Barton.", [enter(F.duffield, "Team meeting in Duffield Hall"), play("prelim", "Pass the design review", { pass: true, aplus: 850 })], 140, "acad", 70),
      arts: q("_", "Honors Essay Proposal", "alvarez", "Your honors proposal is due. Write in Uris Library, then defend the idea.", [enter(F.uris, "Write in Uris Library"), play("prelim", "Defend your proposal", { pass: true, aplus: 850 })], 140, "acad", 70),
      hotel: q("_", "Hotel Weekend Planning", "priya", "We're on the planning committee for the student-run hotel weekend at Statler. Tasting night!", [enter(F.statlerHotel, "Committee at The Statler Hotel"), play("stir_fry", "Run the menu tasting", { pass: true, aplus: 3500 })], 140, "acad", 70),
      cals: q("_", "Capstone Fieldwork", "jordan", "CALS capstone fieldwork: the Botanic Gardens survey. Then present at Mann.", [go(fac(F.botanic, 60), "Survey the Botanic Gardens"), play("shelver", "Compile your sources at Mann (shelving shift)", { pass: true, aplus: 1400 })], 140, "acad", 70),
    }),
    q("y4f_mentor", "Theo", "maya", "Favour? There's a first-year on North named Theo who is very, very lost. You were him once. Go say hi.", [
      go(SPOT.northLawn, "Go back to North Campus"),
      talk("theo", SPOT.northLawn, ["Hi — sorry — are you a senior? How do you know where anything is?", "Everyone says do the swim test early. Is that, like, real?"], "Find Theo on the North Campus lawn", {
        id: "advice", title: "Your advice for Theo", prompt: "You remember move-in day like it was a week ago.", options: [
          { id: "swim", label: "\"Swim test this week. Trust me.\"", pts: 60, track: "social", reply: "Theo: \"Okay. Okay! Helen Newman. Going.\"" },
          { id: "gorge", label: "\"Walk the gorges. Stay on the trail. Never swim.\"", pts: 60, track: "explore", reply: "Theo: \"That's... weirdly beautiful advice.\"" },
          { id: "people", label: "\"Say yes to people. That's the whole trick.\"", pts: 70, track: "social", reply: "Theo: \"Can I say yes to you? Like, can we get Dairy Bar?\"" },
        ],
      }),
    ], 90, "social", 50),
    q("y4f_homecoming", "Last Homecoming", "dev", "last homecoming as students. Schoellkopf. 6 of 10, for old times' sake.", [go(fac(F.schoellkopf, 60), "Get to Schoellkopf"), play("field_goal", "Make 6 of 10 field goals", { pass: true, aplus: 9 })], 110, "ath", 60),
    ...byClub("y4f_club", {
      outing: q("_", "The Last Hike", "nia", "Outing Club senior send-off hike. You know the way.", [go(SPOT.suspension, "Suspension bridge"), go(fac(F.beebe, 40), "Beebe Lake")], 90, "explore", 50),
      chimes: q("_", "Senior Concert", "nia", "Your senior chimes concert. Pick something the whole campus will hum.", [enter(F.tower, "McGraw Tower"), play("chimes", "Play your senior concert", { pass: true })], 90, "social", 50),
      pep: q("_", "Last Harvard Game", "dev", "LAST HARVARD GAME. Lynah. Band. Fish. Let's go.", [enter(F.lynah, "Lynah Rink"), play("fish_toss", "Fish Toss one last time")], 90, "social", 50),
      astro: q("_", "Meteor Night", "nia", "Meteor shower night at Fuertes. Seniors run the scopes.", [play("stargazing", "Run the meteor night", { pass: true })], 90, "explore", 50),
      culinary: q("_", "Senior Dinner", "nia", "Culinary society senior dinner. You're head chef.", [play("stir_fry", "Cook the senior dinner", { pass: true })], 90, "social", 50),
    }),
    q("y4f_tower", "161 Steps", "priya", "Remember freshman fall, the chimes? Go up McGraw Tower one more time. Bring a tissue.", [enter(F.tower, "Climb McGraw Tower"), play("chimes", "Play the Chimes, four years later", { pass: true })], 100, "social", 60),
  ],
  sides: [
    q("y4f_s_gardens", "Sunday in the Gardens", "maya", "Botanic Gardens, Sunday, like old times?", [go(fac(F.botanic, 60), "Walk to the Botanic Gardens")], 60, "explore", 30),
    q("y4f_s_tour", "Tour Guide Encore", "alvarez", "Admissions asked for you by name. One more tour?", [play("tour_guide", "Give a campus tour", { pass: true })], 80, "social", 40),
    q("y4f_s_ids", "Every Last ID", "registrar", "Seniors always find the IDs nobody else could. Find eight.", [collect(8, "Find 8 lost IDs or plaques")], 90, "explore", 50),
  ],
};

export const Y4S: Chapter = {
  id: "y4s", year: 4, term: "Spring", title: "The Last Prelim",
  dek: "Capstone, the last Dragon Day, the Dairy Bar one more time, and Slope Day on the last day of classes.",
  courses: [
    { code: "CEE 4560", title: "Senior Design II", cr: 4, q: "y4s_cap.eng", college: ["eng"] },
    { code: "ENGL 4960", title: "Honors Essay Tutorial II", cr: 4, q: "y4s_cap.arts", college: ["arts"] },
    { code: "HADM 4900", title: "Student-Run Hotel Weekend", cr: 4, q: "y4s_cap.hotel", college: ["hotel"] },
    { code: "ALS 4950", title: "CALS Capstone II", cr: 4, q: "y4s_cap.cals", college: ["cals"] },
    { code: "UNIV 4990", title: "Senior Seminar: Four Years on the Hill", cr: 4, q: "y4s_slope" },
    { code: "ARTH 2400", title: "Dragons, Phoenixes & Campus Ritual", cr: 3, q: "y4s_dragon" },
    { code: "NS 1150", title: "Nutrition, Health & Society", cr: 4, q: "y4s_dairy" },
  ],
  quests: [
    ...byCollege("y4s_cap", {
      eng: q("_", "Capstone: The Bridge", "sam", "final design review. our bridge holds 400% of the design load. I cried. Barton, final presentation.", [enter(F.barton, "Final review in Barton Hall"), play("prelim", "Ace your capstone review", { pass: true, aplus: 900 })], 160, "acad", 90, { req: "capstone" }),
      arts: q("_", "Capstone: The Essay", "alvarez", "Your honors essay defence is in Goldwin Smith. You're ready. You were ready in October.", [enter(F.goldwin, "Defend in Goldwin Smith Hall"), play("prelim", "Defend your honors essay", { pass: true, aplus: 900 })], 160, "acad", 90, { req: "capstone" }),
      hotel: q("_", "Capstone: The Weekend", "priya", "IT'S HOTEL WEEKEND. Statler is ours. Run the kitchen like we practised.", [enter(F.statlerHotel, "Open The Statler Hotel for the weekend"), play("stir_fry", "Run the hotel weekend kitchen", { pass: true, aplus: 3800 })], 160, "acad", 90, { req: "capstone" }),
      cals: q("_", "Capstone: The Poster", "jordan", "CALS capstone poster session in Mann Library. And the Dairy Bar is serving your team's flavour. ICONIC.", [enter(F.mann, "Poster session in Mann Library"), play("dairy_scoop", "Serve your capstone flavour", { pass: true, aplus: 2400 })], 160, "acad", 90, { req: "capstone" }),
    }),
    q("y4s_dragon", "The Last Dragon Day", "crew", "Your last Dragon Day. The first-years have heard about you. (Not really. But wave.)", [
      any([play("dragon_build", "Help build in Rand Hall"), talk("crew", SPOT.artsQuad, ["See you next year? ...Oh. You're a senior. Well. Come back and watch.", "Everyone comes back to watch."], "Watch the parade on the Arts Quad")], "Build in Rand Hall — or watch on the Arts Quad"),
    ], 90, "social", 50),
    q("y4s_dairy", "Senior Sundae", "priya", "Senior tradition (ours): Dairy Bar. You order the same thing as freshman fall. Don't fight it.", [play("dairy_scoop", "Scoop at the Dairy Bar")], 80, "social", 50),
    q("y4s_slope", "Slope Day", "riley", "SLOPE DAY. last day of classes. music on Libe Slope, everyone's there. bring water + sunscreen ☀️", [
      go(SPOT.libeSlope, "Go to Slope Day on Libe Slope"),
      talk("riley", SPOT.libeSlope, ["We made it. We actually made it.", "Remember the cereal? I still think about the cereal."], "Find Riley on the slope"),
      play("slope_sprint", "Race your friends up Libe Slope"),
    ], 140, "social", 80, { done: "Slope Day: sunburnt, hoarse, perfect." }),
    q("y4s_clear", "Cleared to Graduate", "registrar", "Degree audit: you're almost there. Make sure every requirement is complete (Phone → Story → Requirements).", [{ k: "reqs", t: "Complete every graduation requirement" }], 100, "acad", 50),
  ],
  sides: [
    q("y4s_s_gorge", "One More Gorge", "nia", "Last gorge walk as a student. On the trail. You know.", [go(SPOT.suspension, "The suspension bridge, one last time")], 60, "explore", 30),
    q("y4s_s_ids", "The Last Lost IDs", "registrar", "Five more IDs are out there. Somebody's going to need theirs for Commencement.", [collect(5, "Find 5 lost IDs or plaques")], 80, "explore", 40),
    q("y4s_s_sled", "Senior Sled", "dev", "if there's ANY snow left, seniors sled the slope. it's a rule I made up.", [any([play("slope_sled", "Sled Libe Slope"), play("slope_sprint", "No snow? Sprint it")], "Sled (or sprint) Libe Slope")], 70, "ath", 40),
  ],
};

export const GRAD: Chapter = {
  id: "grad", year: 5, term: "Commencement", title: "Commencement",
  dek: "Schoellkopf Field, again. Four years ago you sat in these same stands for Convocation.",
  courses: [],
  quests: [
    q("grad_walk", "Commencement", "alvarez", "Today's the day. Gown on, cap straight. Meet me at Schoellkopf — I'm the one already crying.", [
      go(fac(F.schoellkopf, 60), "Walk to Schoellkopf Field"),
      talk("alvarez", fac(F.schoellkopf), ["I told you. Four years, same field.", "When they call your name, walk slowly. You only get to do this once."], "Find Prof. Alvarez"),
      { k: "ceremony", t: "Graduate" },
    ], 300, "social", 0),
  ],
  sides: [],
};
