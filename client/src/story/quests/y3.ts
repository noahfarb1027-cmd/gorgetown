/** Junior year (docs/STORY.md §6): Collegetown (or West), the TCAT, tour guiding, career fair, research. */
import type { Chapter } from "../types";
import { F, SPOT, any, byClub, byCollege, collect, decorate, enter, event, fac, go, move, play, q, room, talk, time } from "./kit";

export const Y3F: Chapter = {
  id: "y3f", year: 3, term: "Fall", title: "Collegetown",
  dek: "Your own place (mostly). A bus to catch, tours to give, and a club that's now partly yours.",
  courses: [
    { code: "ECE 3140", title: "Embedded Systems", cr: 4, q: "y3f_course.eng", college: ["eng"] },
    { code: "ARTH 3650", title: "Architecture of the American Campus", cr: 4, q: "y3f_course.arts", college: ["arts"] },
    { code: "HADM 3010", title: "Service Operations Management", cr: 4, q: "y3f_course.hotel", college: ["hotel"] },
    { code: "ANSC 3100", title: "Dairy Cattle Biology", cr: 4, q: "y3f_course.cals", college: ["cals"] },
    { code: "COMM 3020", title: "Public Speaking on Campus", cr: 4, q: "y3f_tour" },
    { code: "GOVT 3111", title: "American Public Policy", cr: 4 },
    { code: "ENVS 3000", title: "Gorges, Glaciers & the Finger Lakes", cr: 3, q: "y3f_tcat" },
  ],
  quests: [
    q("y3f_move", "Junior Year Housing", "riley", "keys!! 🔑 Collegetown is right over the Cascadilla gorge. Or stay on West if you're loyal. Either way, move in.", [
      move("Any", "Move into Collegetown (or stay on West)"),
      room("Go to your room"),
      decorate(4, "Make it yours (4 things)"),
    ], 80, "dorm", 50, { reward: { pts: 0, track: "dorm", bux: 0, gift: ["bookshelf", "plant_pothos"] }, done: "Family chat sent a bookshelf and a pothos (\"to keep alive. please\")." }),
    q("y3f_tcat", "The Bus", "sam", "class on the Engineering Quad in 75 sec and you're on College Ave. TCAT. RUN.", [play("tcat_catch", "Catch the TCAT up College Avenue", { pass: true, aplus: 800 })], 90, "ath", 50),
    q("y3f_tour", "Become a Tour Guide", "alvarez", "The admissions office needs tour guides. Walk backwards, know your facts. Try out on the Arts Quad.", [go(SPOT.artsQuad, "Meet the tour group on the Arts Quad"), play("tour_guide", "Give a campus tour (3+ questions right)", { pass: true, aplus: 800 })], 120, "social", 70),
    ...byClub("y3f_club", {
      outing: q("_", "Lead a Gorge Walk", "nia", "You're leading the first-year gorge walk now. Suspension bridge → Beebe Lake. Remind them: trail only, no swimming.", [go(SPOT.suspension, "Lead the group across the suspension bridge"), talk("theo", fac(F.beebe), ["Wait, people actually swim in these?", "...oh. No. Okay. The signs are there for a reason. Got it."], "Answer a first-year's question at Beebe Lake")], 100, "explore", 60),
      chimes: q("_", "Chimes Concert", "nia", "You're on the concert schedule! Morning concert, McGraw Tower.", [enter(F.tower, "Climb McGraw Tower"), play("chimes", "Play the concert", { pass: true })], 100, "social", 60),
      pep: q("_", "Section Leader", "dev", "Section leader for Harvard week. Pump them up at Lynah.", [enter(F.lynah, "Get to Lynah"), play("fish_toss", "Lead the Fish Toss")], 100, "social", 60),
      astro: q("_", "Public Night", "nia", "You're running Fuertes public night. People will ask if that's a UFO. It's Venus.", [time(19, 5, "Be at Fuertes after dark", fac(F.fuertes)), play("stargazing", "Guide the public night", { pass: true })], 100, "explore", 60),
      culinary: q("_", "Pop-up Dinner", "nia", "Culinary society pop-up! You're head of the wok line.", [play("stir_fry", "Run the pop-up line (4+ plates)", { pass: true })], 100, "social", 60),
    }),
    ...byCollege("y3f_course", {
      eng: q("_", "Embedded Lab", "sam", "Phillips Hall lab, then the prelim. my microcontroller blinks. it shouldn't blink.", [enter("2039H", "Lab in Phillips Hall"), play("prelim", "Pass the ECE 3140 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Reading the Buildings", "alvarez", "Architecture of the campus: Sibley Hall's dome, then Milstein next door. Then the prelim.", [enter("2004", "Visit Sibley Hall"), play("prelim", "Pass the ARTH 3650 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "Front of House", "priya", "Service ops practicum at The Statler Hotel. Smile, then serve.", [enter(F.statlerHotel, "Report to The Statler Hotel"), play("stir_fry", "Pass the service practicum", { pass: true, aplus: 3200 })], 120, "acad", 60),
      cals: q("_", "Barn Hours", "jordan", "Dairy cattle bio means barn hours at the Livestock Pavilion, then the prelim.", [enter("1043", "Barn hours at the Livestock Pavilion"), play("prelim", "Pass the ANSC 3100 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
    }),
    q("y3f_harvard", "Harvard Weekend II", "dev", "Harvard. Again. Lynah. Again. The shootout's open after the game. 3 goals and you're a legend (to me).", [enter(F.lynah, "Get to Lynah"), play("lynah_shootout", "Score 3+ in the shootout", { pass: true })], 100, "ath", 60),
  ],
  sides: [
    q("y3f_s_dairy", "Junior Scoop", "priya", "Dairy Bar. You know the drill.", [play("dairy_scoop", "Scoop at the Dairy Bar")], 60, "social", 30),
    q("y3f_s_ids", "Collegetown Lost & Found", "registrar", "Lost IDs keep turning up all over campus. Find six.", [collect(6, "Find 6 lost IDs or plaques")], 80, "explore", 40),
    q("y3f_s_tourist", "Lost Visitor", "alvarez", "Admissions says visitors keep getting lost. If you see one, help them.", [event("tourist", "Help a lost visitor find their way")], 80, "social", 40),
  ],
};

export const Y3S: Chapter = {
  id: "y3s", year: 3, term: "Spring", title: "Thaw",
  dek: "Career fairs, real research, and the first warm day when the whole campus lies down on the Arts Quad.",
  courses: [
    { code: "MAE 3260", title: "System Dynamics", cr: 4, q: "y3s_research.eng", college: ["eng"] },
    { code: "ENGL 3910", title: "Junior Seminar: Writing Place", cr: 4, q: "y3s_research.arts", college: ["arts"] },
    { code: "HADM 3350", title: "Restaurant Management", cr: 4, q: "y3s_research.hotel", college: ["hotel"] },
    { code: "FDSC 3960", title: "Food Product Development", cr: 4, q: "y3s_research.cals", college: ["cals"] },
    { code: "ASTRO 2201", title: "History of the Universe", cr: 4, q: "y3s_night" },
    { code: "ILRLR 2010", title: "Careers & Labor Markets", cr: 3, q: "y3s_fair" },
    { code: "BIOEE 1610", title: "Ecology & the Environment", cr: 4, q: "y3s_prelim" },
  ],
  quests: [
    q("y3s_fair", "Career Fair", "alvarez", "The career fair is in Barton Hall this week. Bring a résumé and a firm handshake. Mostly the résumé.", [
      enter(F.barton, "Go to the career fair in Barton Hall"),
      talk("recruiter", fac(F.barton), ["Thanks for stopping by! So — what's something you built, or fixed, or ran, in your time here?"], "Talk to a recruiter outside Barton", {
        id: "pitch", title: "Your pitch", prompt: "Thirty seconds. Go.", options: [
          { id: "story", label: "Tell the story of your best quest so far", pts: 70, track: "social", reply: "Recruiter: \"That's the most memorable pitch I've heard today.\" (They mean it.)" },
          { id: "gpa", label: "Lead with your grades", pts: 50, track: "acad", reply: "Recruiter: \"Impressive. Tell me what you'd do with it.\"" },
          { id: "honest", label: "\"Honestly, I'm still figuring it out.\"", pts: 60, track: "social", reply: "Recruiter: \"Same, and I'm 41. Here's my card.\"" },
        ],
      }),
    ], 70, "social", 50),
    ...byCollege("y3s_research", {
      eng: q("_", "Research Lab", "sam", "Joined a lab in Upson Hall!! Prelim right after, because of course.", [enter(F.upson, "Start your lab in Upson Hall"), play("prelim", "Pass the MAE 3260 prelim", { pass: true, aplus: 850 })], 130, "acad", 70),
      arts: q("_", "Archives Research", "alvarez", "Archives day: the rare books live near Olin. Then go find your subject — three campus stories.", [enter(F.olin, "Research at Olin Library"), collect(3, "Find 3 primary sources (IDs or plaques)")], 130, "acad", 70),
      hotel: q("_", "Run the Kitchen", "priya", "Restaurant Management means YOU run the line tonight. Statler first.", [enter(F.statler, "Prep at Statler Hall"), play("stir_fry", "Run a restaurant night", { pass: true, aplus: 3500 })], 130, "acad", 70),
      cals: q("_", "New Flavour Trial", "jordan", "Food product dev: your team's new flavour goes on trial at the Dairy Bar. Serve it.", [enter(F.stocking, "Lab in Stocking Hall"), play("dairy_scoop", "Run the flavour trial", { pass: true, aplus: 2200 })], 130, "acad", 70),
    }),
    q("y3s_dragon", "Dragon Day III", "crew", "Dragon Day again — you know the route now. Help the first-years, or just watch it go by.", [
      any([play("dragon_build", "Help build the dragon in Rand Hall"), talk("crew", SPOT.artsQuad, ["Upperclassmen always say theirs was bigger.", "...Was it, though?"], "Cheer on the parade on the Arts Quad")], "Build in Rand Hall — or cheer on the Arts Quad"),
    ], 80, "social", 50),
    q("y3s_warm", "The First Warm Day", "riley", "IT'S 60 DEGREES. everyone is lying on the Arts Quad. this is the law. come", [go(SPOT.artsQuad, "Go lie on the Arts Quad like everyone else"), talk("riley", SPOT.artsQuad, ["Remember when we met and I took the window bed?", "I'd still take the window bed."], "Hang out with Riley")], 70, "social", 40),
    q("y3s_night", "A Night at Fuertes", "maya", "(Maya, now a grad student) TA-ing ASTRO this term! Observing lab is at night — after dark at Fuertes.", [time(19, 5, "Be at Fuertes after dark (7 PM – 5 AM Ithaca time)", fac(F.fuertes)), play("stargazing", "Complete the observing lab", { pass: true, aplus: 800 })], 110, "acad", 60),
    q("y3s_prelim", "Prelim Season", "jordan", "three prelims in one week. Barton. we ride at dawn (7:30 pm)", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass the BIOEE 1610 prelim", { pass: true, aplus: 850 })], 110, "acad", 60),
  ],
  sides: [
    q("y3s_s_gorge", "Gorge Loop", "nia", "Spring melt: the falls are huge right now. Loop the suspension bridge and Beebe Lake. Trail only.", [go(SPOT.suspension, "Suspension bridge"), go(fac(F.beebe, 40), "Beebe Lake falls")], 70, "explore", 40),
    q("y3s_s_snow", "Last Snowball", "dev", "Last snow of the year probably. Snowball fight?", [event("snowball", "Join a snowball fight")], 70, "social", 40),
    q("y3s_s_sprint", "Slope Climb PR", "sam", "beat my slope time. I dare you.", [play("slope_sprint", "Sprint up Libe Slope", { pass: true })], 60, "ath", 30),
  ],
};
