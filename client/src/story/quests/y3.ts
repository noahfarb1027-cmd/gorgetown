/** Junior year (docs/STORY.md §6): Collegetown (or West), the TCAT, tour guiding, career fair, research. */
import type { Chapter, ChoiceDef } from "../types";
import { F, SPOT, any, byClub, byCollege, choose, collect, decorate, enter, event, fac, go, move, play, q, room, talk, time } from "./kit";

/**
 * Branch point (docs/STORY.md §5b): the summer after junior year. "intern" → your internship team comes to your senior
 * capstone (and a return offer); "research" → you present your summer research at the symposium in Weill Hall.
 */
const SUMMER: ChoiceDef = {
  id: "summer", title: "The summer after junior year", prompt: "Two offers, one summer. The recruiter's team wants you for a summer internship in New York. Prof. Alvarez has a research spot in a lab here in Ithaca. You can't do both.",
  remember: "Your senior capstone and what comes after graduation follow this.",
  options: [
    { id: "intern", label: "Take the internship", blurb: "New York for ten weeks: a real team, a real project, a badge with your face on it.", pts: 30, track: "social", reply: "Recruiter: \"Wonderful! The team can't wait. Pack something for the subway in August.\"" },
    { id: "research", label: "Stay in Ithaca for summer research", blurb: "Gorges with nobody in them, a lab bench of your own, and Prof. Alvarez down the hall.", pts: 30, track: "acad", reply: "Prof. Alvarez: \"Excellent. Ithaca in July is the best-kept secret in the Ivy League.\"" },
  ],
};

export const Y3F: Chapter = {
  id: "y3f", year: 3, term: "Fall", title: "Collegetown",
  dek: "Your own place (mostly). A bus to catch, tours to give, and a club that's now partly yours.",
  courses: [
    { code: "ECE 3140", title: "Embedded Systems", cr: 4, q: "y3f_course.eng", college: ["eng"] },
    { code: "ARTH 3650", title: "Architecture of the American Campus", cr: 4, q: "y3f_course.arts", college: ["arts"] },
    { code: "HADM 3010", title: "Service Operations Management", cr: 4, q: "y3f_course.hotel", college: ["hotel"] },
    { code: "ANSC 3100", title: "Dairy Cattle Biology", cr: 4, q: "y3f_course.cals", college: ["cals"] },
    { code: "CRP 3210", title: "Introduction to Urban and Regional Planning", cr: 4, q: "y3f_course.aap", college: ["aap"] },
    { code: "CS 3110", title: "Data Structures and Functional Programming", cr: 4, q: "y3f_course.bowers", college: ["bowers"] },
    { code: "HD 2830", title: "Research Methods in Human Development", cr: 4, q: "y3f_course.humec", college: ["humec"] },
    { code: "ILRHR 2600", title: "Human Resource Management", cr: 4, q: "y3f_course.ilr", college: ["ilr"] },
    { code: "PUBPOL 3330", title: "Environmental and Energy Policy", cr: 4, q: "y3f_course.brooks", college: ["brooks"] },
    { code: "AEM 3245", title: "Corporate Finance", cr: 4, q: "y3f_course.dyson", college: ["dyson"] },
    { code: "COMM 3020", title: "Public Speaking on Campus", cr: 4, q: "y3f_tour" },
    { code: "GOVT 3111", title: "American Public Policy", cr: 4 },
    { code: "ENVS 3000", title: "Gorges, Glaciers & the Finger Lakes", cr: 3, q: "y3f_tcat" },
  ],
  quests: [
    q("y3f_move", "Junior Year Housing", "riley", "keys!! 🔑 Junior year: Collegetown's right over the Cascadilla gorge, the Townhouses are up on North, or stay put. Co-ops and program houses still have spots. Move in.", [
      move("Any", "Choose your junior-year home (or keep yours)"),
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
      band: q("_", "Section Leader", "nia", "You're a section leader in the Big Red Marching Band now. Run sectionals at Fischell, then the Homecoming halftime.", [enter(F.fischell, "Run sectionals at the Fischell Band Center"), go(fac(F.schoellkopf, 60), "Lead your section at halftime"), talk("dev", fac(F.schoellkopf), ["THE BAND. THE BAND WAS THE BEST PART. don't tell the team."], "Catch Dev in the stands")], 100, "social", 60),
      acappella: q("_", "Arch Sing", "nia", "Arch sing tonight under the Balch arch. Everyone comes. Warm up your voice and your hands.", [time(20, 24, "Be at the Balch arch after 8 PM (Ithaca time)", fac(F.balch)), talk("nia", fac(F.balch), ["Your solo's next. Breathe from the bottom.", "...That was beautiful. Someone in the crowd cried. It was me."], "Sing your solo")], 100, "social", 60),
      sun: q("_", "On the Beat", "nia", "You're on the campus beat. The registrar's office has a statement about pre-enrollment — get it, then find the free-food story everyone's talking about.", [enter(F.day, "Get a statement at Day Hall"), any([event("free_food", "Cover a free-food event"), talk("riley", SPOT.hoPlaza, ["No free food today? Then the story is the line outside the Straight. I'll give you a quote: 'I would walk to Collegetown for a free bagel.' Print it."], "No event right now? Get a quote from Riley on Ho Plaza")], "Cover a free-food event — or get a quote on Ho Plaza")], 100, "social", 60),
      debate: q("_", "Impromptu Round", "nia", "Impromptu round: fifteen questions, fast answers. Barnes Hall auditorium. It's like a prelim but louder.", [enter(F.barnes, "Round in Barnes Hall"), play("prelim", "Win the impromptu round (pass the quiz)", { pass: true })], 100, "acad", 60),
      clubsport: q("_", "Game Day", "dev", "club game day on Schoellkopf's practice slot! you're kicking. 6 of 10, captain's orders", [go(fac(F.schoellkopf, 60), "Get to Schoellkopf Field"), play("field_goal", "Make 6 of 10 kicks", { pass: true })], 100, "ath", 60),
      hockey: q("_", "The Camp-Out", "dev", "season ticket camp-out at Lynah TONIGHT. sleeping bags. hot chocolate. we are unwell and happy", [time(21, 6, "Camp out by Lynah Rink after 9 PM (Ithaca time)", fac(F.lynah)), play("lynah_shootout", "Win the between-periods shootout (3+)", { pass: true })], 100, "ath", 60),
      rotc: q("_", "Land Navigation", "cadre", "Land navigation exercise: the Fall Creek gorge trail to Beebe Lake. Stay on the trail. Report in.", [go(SPOT.suspension, "Checkpoint 1: the suspension bridge"), go(fac(F.beebe, 40), "Checkpoint 2: Beebe Lake"), talk("cadre", fac(F.beebe), ["Good time. Good map work. You stayed on the trail — that's the part people forget."], "Report to the cadre officer")], 100, "ath", 60),
      projteam: q("_", "Design Review", "sam", "solar car design review!! the shop behind Upson, then the review quiz. the judges are former team leads. scary", [enter(F.upsonLab, "Work in the Upson automotive shop"), play("prelim", "Pass the team design review", { pass: true })], 100, "acad", 60),
      slope: q("_", "Live Show", "nia", "You're producing a Slope Media live show from the Schwartz Center. Sound check, then pick the opener.", [enter(F.schwartz, "Sound check at the Schwartz Center"), talk("nia", fac(F.schwartz), ["We go live in two minutes. What's the cold open?"], "Pick the cold open", { id: "coldopen", title: "Cold open", prompt: "Thirty seconds of airtime.", options: [
        { id: "sketch", label: "A sketch about 7:30 PM prelims in Barton", pts: 40, track: "social", reply: "Nia: \"Every comment says 'too real'. Huge success.\"" },
        { id: "news", label: "The week's campus headlines", pts: 40, track: "acad", reply: "Nia: \"Crisp. Professional. Our advisor is thrilled.\"" },
        { id: "band", label: "A live set from a student band", pts: 40, track: "social", reply: "Nia: \"Chat went wild. Good call.\"" },
      ] })], 100, "social", 60),
      dragon: q("_", "Crew Lead", "crew", "You're leading a build crew this year. If it's Dragon week, build; otherwise prep the frame in Rand.", [any([play("dragon_build", "Lead a dragon build in Rand Hall"), enter(F.rand, "Prep the frame in Rand Hall")], "Build the dragon — or prep the frame in Rand"), go(SPOT.artsQuad, "Walk the parade route on the Arts Quad")], 100, "social", 60),
      dance: q("_", "The Showcase", "nia", "Fall showcase in Bailey Hall! Tech rehearsal, then the show.", [enter(F.bailey, "Showcase in Bailey Hall"), talk("nia", fac(F.bailey), ["1,300 seats and they're FULL. You were incredible."], "Celebrate with the troupe")], 100, "social", 60),
      coe: q("_", "Trip Leader", "nia", "COE made you a trip leader. Take a first-year group across the suspension bridge to Beebe Lake. Trail only, no swimming.", [go(SPOT.suspension, "Lead the group across the suspension bridge"), talk("theo", fac(F.beebe), ["Is it true people swim in the gorges?", "...No. Okay. The signs mean it. Got it."], "Answer a first-year's question at Beebe Lake")], 100, "explore", 60),
      service: q("_", "Community Day", "nia", "Community day: meet the volunteers at Anabel Taylor Hall, then lead a campus cleanup.", [enter(F.anabel, "Meet up at Anabel Taylor Hall"), collect(3, "Clean up: find 3 lost IDs or plaques")], 100, "social", 60),
      research: q("_", "Journal Club", "alvarez", "Your lab runs journal club in the Biotechnology Building. Present a paper — then the lab quiz.", [enter(F.biotech, "Journal club in the Biotechnology Building"), play("prelim", "Pass the lab's methods quiz", { pass: true })], 100, "acad", 60),
    }),
    ...byCollege("y3f_course", {
      eng: q("_", "Embedded Lab", "sam", "Phillips Hall lab, then the prelim. my microcontroller blinks. it shouldn't blink.", [enter("2039H", "Lab in Phillips Hall"), play("prelim", "Pass the ECE 3140 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Reading the Buildings", "alvarez", "Architecture of the campus: Sibley Hall's dome, then Milstein next door. Then the prelim.", [enter("2004", "Visit Sibley Hall"), play("prelim", "Pass the ARTH 3650 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "Front of House", "priya", "Service ops practicum at The Statler Hotel. Smile, then serve.", [enter(F.statlerHotel, "Report to The Statler Hotel"), play("stir_fry", "Pass the service practicum", { pass: true, aplus: 3200 })], 120, "acad", 60),
      aap: q("_", "Planning Collegetown", "lena", "Planning studio: Collegetown is our site. Walk College Avenue and note what works (and what floods).", [enter(F.sibley, "Planning studio in Sibley Hall"), go(SPOT.collegetown, "Survey Collegetown on foot"), collect(2, "Note 2 details (IDs or plaques)")], 120, "acad", 60),
      bowers: q("_", "OCaml Prelim", "omar", "CS 3110: the course everyone warns you about. Lab in Gates, then the prelim. Recursion is just faith.", [enter(F.gates, "Lab in Gates Hall"), play("prelim", "Pass the CS 3110 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      humec: q("_", "Field Observation", "hana", "Research methods: observe how people use a public space. MVR first, then two observations around campus.", [enter(F.mvr, "Methods lab in Martha Van Rensselaer Hall"), collect(2, "Record 2 field observations (IDs or plaques)")], 120, "acad", 60),
      ilr: q("_", "Mock Interviews", "rosa", "HR management practicum: mock interviews in Ives Hall. You're the hiring manager. Be fair.", [enter(F.ives, "Interview room in Ives Hall"), talk("rosa", fac(F.ives), ["Okay, three candidates, one job. How do you decide?"], "Make the call with Rosa", { id: "hire", title: "Hiring decision", prompt: "Structured or gut feeling?", options: [
        { id: "rubric", label: "Score everyone on the same rubric", pts: 40, track: "acad", reply: "Rosa: \"Textbook. Literally, it's in the textbook.\"" },
        { id: "skills", label: "Give a short work-sample task", pts: 40, track: "acad", reply: "Rosa: \"Best predictor of performance. Nice.\"" },
        { id: "gut", label: "Go with your gut", pts: 20, track: "social", reply: "Rosa: \"Our professor just sighed audibly.\"" },
      ] })], 120, "acad", 60),
      brooks: q("_", "Energy Policy", "eli", "Environmental policy: briefing at Atkinson Hall (the sustainability center), then the prelim.", [enter(F.atkinson, "Briefing at Atkinson Hall"), play("prelim", "Pass the PUBPOL 3330 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      dyson: q("_", "Corporate Finance", "ben", "Corporate finance study group at Sage Hall (the Johnson School's atrium is SO nice), then the prelim.", [enter(F.sageHall, "Study group in Sage Hall"), play("prelim", "Pass the AEM 3245 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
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
    { code: "ARCH 3102", title: "Design VI", cr: 4, q: "y3s_research.aap", college: ["aap"] },
    { code: "CS 4999", title: "Independent Research (Bowers Undergraduate Research)", cr: 4, q: "y3s_research.bowers", college: ["bowers"] },
    { code: "NS 3450", title: "Food Science for Nutrition", cr: 4, q: "y3s_research.humec", college: ["humec"] },
    { code: "ILRLR 3060", title: "Research in Labor History: the Kheel Center", cr: 4, q: "y3s_research.ilr", college: ["ilr"] },
    { code: "PUBPOL 4320", title: "State Policy Advocacy Clinic", cr: 4, q: "y3s_research.brooks", college: ["brooks"] },
    { code: "AEM 3380", title: "Social Entrepreneurs, Innovators and Problem Solvers", cr: 4, q: "y3s_research.dyson", college: ["dyson"] },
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
          { id: "club", label: "Talk about what you do outside class", pts: 60, track: "social", reply: "Recruiter: \"That's leadership. Put it at the top of the résumé.\"" },
          { id: "question", label: "Ask what they wish they'd known at your age", pts: 60, track: "social", reply: "Recruiter: \"Nobody asks that. Coffee next week?\"" },
        ],
      }),
      choose(SUMMER, "Decide your summer: internship or research"),
    ], 70, "social", 50),
    ...byCollege("y3s_research", {
      eng: q("_", "Research Lab", "sam", "Joined a lab in Upson Hall!! Prelim right after, because of course.", [enter(F.upson, "Start your lab in Upson Hall"), play("prelim", "Pass the MAE 3260 prelim", { pass: true, aplus: 850 })], 130, "acad", 70),
      arts: q("_", "Archives Research", "alvarez", "Archives day: the rare books live near Olin. Then go find your subject — three campus stories.", [enter(F.olin, "Research at Olin Library"), collect(3, "Find 3 primary sources (IDs or plaques)")], 130, "acad", 70),
      hotel: q("_", "Run the Kitchen", "priya", "Restaurant Management means YOU run the line tonight. Statler first.", [enter(F.statler, "Prep at Statler Hall"), play("stir_fry", "Run a restaurant night", { pass: true, aplus: 3500 })], 130, "acad", 70),
      aap: q("_", "The Foundry", "lena", "Design VI goes full scale: build in the Foundry. If it's Dragon week, the dragon counts as fabrication.", [enter(F.foundry, "Fabricate in the Foundry"), any([play("dragon_build", "Fabricate a dragon segment in Rand"), enter(F.milstein, "Mid-review in Milstein Hall")], "Build in Rand — or mid-review in Milstein")], 130, "acad", 70),
      bowers: q("_", "Research Lab", "omar", "We both got Bowers research spots! Robotics lab in the CIS Building, then the research quiz.", [enter(F.cis, "Lab in the Computing and Information Science Building"), play("prelim", "Pass the research methods quiz", { pass: true, aplus: 850 })], 130, "acad", 70),
      humec: q("_", "Nutrition Lab", "hana", "Food lab: Savage Hall for the protocol, then cook a balanced menu on the Morrison line. Ticket times AND macros.", [enter(F.savage, "Protocol in Savage Hall"), play("stir_fry", "Cook a balanced menu at the stir-fry station", { pass: true, aplus: 3500 })], 130, "acad", 70),
      ilr: q("_", "The Kheel Center", "rosa", "Archive research at the Kheel Center in Catherwood: labor history in original documents. Then find three more sources.", [enter(F.ives, "Research at Catherwood Library (Ives Hall)"), collect(3, "Find 3 primary sources (IDs or plaques)")], 130, "acad", 70),
      brooks: q("_", "Advocacy Clinic", "eli", "State Policy Advocacy Clinic: draft testimony in MVR, then present it to the clinic.", [enter(F.mvr, "Draft in Martha Van Rensselaer Hall"), talk("eli", fac(F.mvr), ["The clinic wants our recommendation in one sentence. What's the ask?"], "Make the ask", { id: "testimony", title: "Your testimony", prompt: "One sentence for the committee.", options: [
        { id: "data", label: "Lead with the data", pts: 50, track: "acad", reply: "Eli: \"The numbers carried it.\"" },
        { id: "story", label: "Lead with a constituent's story", pts: 50, track: "social", reply: "Eli: \"They remembered the story. That's how bills move.\"" },
        { id: "cost", label: "Lead with what it costs (and saves)", pts: 50, track: "acad", reply: "Eli: \"The budget office nodded. That never happens.\"" },
      ] })], 130, "acad", 70),
      dyson: q("_", "eHub", "ben", "Social entrepreneurship: our team's working at the eHub on College Ave. Bring your laptop and your optimism.", [enter(F.ehub, "Work at the eHub (409 College Ave)"), play("tcat_catch", "Catch the TCAT back up to campus for class", { pass: true, aplus: 800 })], 130, "acad", 70),
      cals: q("_", "New Flavour Trial", "jordan", "Food product dev: your team's new flavour goes on trial at the Dairy Bar. Serve it.", [enter(F.stocking, "Lab in Stocking Hall"), play("dairy_scoop", "Run the flavour trial", { pass: true, aplus: 2200 })], 130, "acad", 70),
    }),
    q("y3s_dragon", "Dragon Day III", "crew", "Dragon Day again — you know the route now. Help the first-years, or just watch it go by.", [
      any([play("dragon_build", "Help build the dragon in Rand Hall"), talk("crew", SPOT.artsQuad, ["Upperclassmen always say theirs was bigger.", "...Was it, though?"], "Cheer on the parade on the Arts Quad")], "Build in Rand Hall — or cheer on the Arts Quad"),
    ], 80, "social", 50, { photo: "Dragon Day, junior year" }),
    // Riley's arc (choices.roomie1 / mend): still friends, friends again, or someone you used to know
    q("y3s_warm", "The First Warm Day", "riley", "IT'S 60 DEGREES. everyone is lying on the Arts Quad. this is the law. come", [go(SPOT.artsQuad, "Go lie on the Arts Quad like everyone else"), talk("riley", SPOT.artsQuad, ["Remember when we met and I took the window bed?", "I'd still take the window bed."], "Hang out with Riley")], 70, "social", 40, { only: { branch: { riley: ["close"] } } }),
    q("y3s_warm.mended", "The First Warm Day", "riley", "IT'S 60 DEGREES. remember when you found me at the Straight with the two coffees? I owe you a sunny day. Arts Quad. now", [go(SPOT.artsQuad, "Meet Riley on the Arts Quad"), talk("riley", SPOT.artsQuad, ["Sophomore fall, you walked into the Straight and said sorry. Nobody had ever done that for me.", "Anyway. I brought a blanket big enough for two, and cereal. Your cereal. I'm still keeping score."], "Lie in the sun with Riley")], 70, "social", 40, { only: { branch: { riley: ["mended"] } } }),
    q("y3s_warm.apart", "The First Warm Day", "jordan", "IT'S 60 DEGREES. the whole Arts Quad is lying down. I brought a frisbee and three people you haven't met. come", [go(SPOT.artsQuad, "Meet Jordan on the Arts Quad"), talk("jordan", SPOT.artsQuad, ["See that blanket by the A.D. White statue? That's Riley, with their Collegetown housemates. They waved. Sort of.", "People drift. It's allowed. Catch!"], "Throw a frisbee with Jordan and new friends")], 70, "social", 40, { only: { branch: { riley: ["apart", "drift"] } } }),
    q("y3s_night", "A Night at Fuertes", "maya", "(Maya, now a grad student) TA-ing ASTRO this term! Observing lab is at night — after dark at Fuertes.", [time(19, 5, "Be at Fuertes after dark (7 PM – 5 AM Ithaca time)", fac(F.fuertes)), play("stargazing", "Complete the observing lab", { pass: true, aplus: 800 })], 110, "acad", 60),
    q("y3s_prelim", "Prelim Season", "jordan", "three prelims in one week. Barton. we ride at dawn (7:30 pm)", [enter(F.barton, "Get to Barton Hall"), play("prelim", "Pass the BIOEE 1610 prelim", { pass: true, aplus: 850 })], 110, "acad", 60),
  ],
  sides: [
    q("y3s_s_gorge", "Gorge Loop", "nia", "Spring melt: the falls are huge right now. Loop the suspension bridge and Beebe Lake. Trail only.", [go(SPOT.suspension, "Suspension bridge"), go(fac(F.beebe, 40), "Beebe Lake falls")], 70, "explore", 40),
    q("y3s_s_snow", "Last Snowball", "dev", "Last snow of the year probably. Snowball fight?", [event("snowball", "Join a snowball fight")], 70, "social", 40),
    q("y3s_s_sprint", "Slope Climb PR", "sam", "beat my slope time. I dare you.", [play("slope_sprint", "Sprint up Libe Slope", { pass: true })], 60, "ath", 30),
  ],
};
