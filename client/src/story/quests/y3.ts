/** Junior year (docs/STORY.md §6): Collegetown (or West), the TCAT, tour guiding, career fair, research. */
import type { Chapter, ChoiceDef } from "../types";
import { F, SPOT, any, byClub, byCollege, choose, event, fac, go, move, play, q, talk, time } from "./kit";
import { DRAGON_JOIN } from "./y1";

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
      move("Any", "Choose your junior-year home (or keep yours): your setup moves with you"),
    ], 80, "dorm", 50, { reward: { pts: 0, track: "dorm", bux: 0, gift: ["bookshelf", "plant_pothos"] }, done: "Moved in, everything already where you like it. Family chat sent something new: a bookshelf and a pothos (\"to keep alive. please\"). They're in your decor storage." }),
    q("y3f_tcat", "The Bus", "sam", "class on the Engineering Quad in 75 sec and you're on College Ave. TCAT. RUN.", [play("tcat_catch", "Catch the TCAT up College Avenue", { pass: true, aplus: 800 })], 90, "ath", 50),
    q("y3f_tour", "Become a Tour Guide", "alvarez", "The admissions office needs tour guides. Walk backwards, know your facts. Try out on the Arts Quad.", [play("tour_guide", "Give a campus tour (3+ questions right)", { pass: true, aplus: 800 })], 120, "social", 70),
    ...byClub("y3f_club", {
      outing: q("_", "Lead a Gorge Walk", "nia", "You're leading the first-year gorge walk now. Suspension bridge → Beebe Lake. Remind them: trail only, no swimming.", [talk("theo", fac(F.beebe), ["Wait, people actually swim in these?"], "Answer a first-year's question at Beebe Lake", { id: "swimq", title: "The first-year's question", prompt: "Twelve first-years go quiet. Theo is mortified he asked.", options: [
        { id: "sign", label: "Point at the sign and explain the currents", pts: 40, track: "explore", reply: "Theo: \"Undertow. In a GORGE. Okay, I'm never touching that water.\"" },
        { id: "rule", label: "Make it the trip's one rule, and make everyone repeat it", pts: 40, track: "social", reply: "Everyone, in unison: \"TRAIL ONLY.\" Theo is weirdly proud." },
        { id: "joke", label: "\"The only thing we swim in is Dairy Bar ice cream.\"", pts: 40, track: "social", reply: "Theo: \"...Can we go to the Dairy Bar after this?\" You can." },
      ] })], 100, "explore", 60),
      chimes: q("_", "Chimes Concert", "nia", "You're on the concert schedule! Morning concert, McGraw Tower.", [play("chimes", "Play the concert", { pass: true })], 100, "social", 60),
      pep: q("_", "Section Leader", "dev", "Section leader for Harvard week. Pump them up at Lynah.", [play("fish_toss", "Lead the Fish Toss")], 100, "social", 60),
      astro: q("_", "Public Night", "nia", "You're running Fuertes public night. People will ask if that's a UFO. It's Venus.", [play("stargazing", "Guide the public night", { pass: true })], 100, "explore", 60),
      culinary: q("_", "Pop-up Dinner", "nia", "Culinary society pop-up! You're head of the wok line.", [play("stir_fry", "Run the pop-up line (4+ plates)", { pass: true })], 100, "social", 60),
      band: q("_", "Section Leader", "nia", "You're a section leader in the Big Red Marching Band now. Run sectionals at Fischell, then the Homecoming halftime.", [talk("dev", fac(F.schoellkopf), ["THE BAND. THE BAND WAS THE BEST PART. don't tell the team.", "ok but your section did a thing at the end. what WAS that?"], "Lead your section at halftime, then catch Dev in the stands", { id: "sectionbit", title: "Your section's signature move", prompt: "Every section has one. Yours is new.", options: [
        { id: "spin", label: "A synchronized horn spin", pts: 40, track: "social", reply: "Dev: \"the student section is doing it back at you now. you started a thing.\"" },
        { id: "fish", label: "A tiny fish toss, in October, for no reason", pts: 40, track: "social", reply: "Dev: \"illegal. iconic. Lynah is going to hear about this.\"" },
        { id: "slow", label: "Freeze mid-step for one full beat", pts: 40, track: "social", reply: "Dev: \"the WHOLE STADIUM held its breath. chills.\"" },
      ] })], 100, "social", 60),
      acappella: q("_", "Arch Sing", "nia", "Arch sing tonight under the Balch arch. Everyone comes. Warm up your voice and your hands.", [talk("nia", fac(F.balch), ["Your solo's next. Breathe from the bottom.", "Last call: what are you singing under the arch?"], "Sing your solo under the Balch arch", { id: "archsolo", title: "Your arch sing solo", prompt: "Stone arch, perfect echo, two hundred people on the lawn.", options: [
        { id: "alma", label: "The alma mater, one verse, everyone joins", pts: 40, track: "social", reply: "Nia: \"The whole lawn sang the second verse. Someone cried. It was me.\"" },
        { id: "lullaby", label: "A lullaby in your family's language", pts: 40, track: "social", reply: "Nia: \"Total silence, then the loudest applause of the night.\"" },
        { id: "mashup", label: "A mash-up the group arranged at 2 a.m.", pts: 40, track: "social", reply: "Nia: \"Chaotic. Perfect. Already on Slope Media.\"" },
      ] })], 100, "social", 60),
      sun: q("_", "On the Beat", "nia", "You're on the campus beat: there's a free-food story everyone's talking about. Cover an event when the listserv pings, or get a quote on Ho Plaza.", [any([event("free_food", "Cover a free-food event"), talk("riley", SPOT.hoPlaza, ["No free food today? Then the story is the line outside the Straight.", "Pick my quote. I have three. All of them are gold."], "No event right now? Get a quote from Riley on Ho Plaza", { id: "quote", title: "Riley's quote", prompt: "Riley has clearly been practising.", options: [
        { id: "bagel", label: "\"I would walk to Collegetown for a free bagel.\"", pts: 30, track: "social", reply: "Nia: \"Pull quote. Front page.\"" },
        { id: "pizza", label: "\"Free pizza is the only reason I know what ILR is.\"", pts: 30, track: "social", reply: "Nia: \"The ILR school shared it. Twice.\"" },
        { id: "deep", label: "\"Free food is how this campus says it loves you.\"", pts: 30, track: "social", reply: "Nia: \"Riley, a poet. Who knew.\"" },
      ] })], "Cover a free-food event — or get a quote on Ho Plaza")], 100, "social", 60),
      debate: q("_", "Impromptu Round", "nia", "Impromptu round: the motion drops, you get two minutes to prep. Barnes Hall auditorium. It's like a prelim but louder.", [talk("nia", fac(F.barnes), ["Motion: \"This house would put a lift on Libe Slope.\" Two minutes. Go."], "Take the impromptu round", { id: "impromptu", title: "Two minutes of prep", prompt: "The timer starts.", options: [
        { id: "access", label: "For it: access for everyone who can't climb it", pts: 40, track: "acad", reply: "Nia: \"The judges wrote 'accessibility' and circled it. Round's yours.\"" },
        { id: "tradition", label: "Against it: the climb is the campus", pts: 40, track: "social", reply: "Nia: \"Romantic AND persuasive. You took it.\"" },
        { id: "funny", label: "Open with a joke about 8 a.m. sprints", pts: 30, track: "social", reply: "Nia: \"Huge laugh. Narrow win. We'll take it.\"" },
      ] })], 100, "acad", 60),
      clubsport: q("_", "Game Day", "dev", "club game day on Schoellkopf's practice slot! you're kicking. 6 of 10, captain's orders", [play("field_goal", "Make 6 of 10 kicks", { pass: true })], 100, "ath", 60),
      hockey: q("_", "The Camp-Out", "dev", "season ticket camp-out at Lynah TONIGHT. sleeping bags. hot chocolate. we are unwell and happy", [play("lynah_shootout", "Win the between-periods shootout (3+)", { pass: true })], 100, "ath", 60),
      rotc: q("_", "Land Navigation", "cadre", "Land navigation exercise: every gorge overlook from Cascadilla to Fall Creek, in order, against the clock (the Waterfall Run route). Trails and bridges only. Report in.", [play("waterfall_run", "Land navigation: hit every gorge checkpoint in order on the Waterfall Run route", { pass: true })], 100, "ath", 60),
      projteam: q("_", "Design Review", "sam", "solar car design review!! the shop behind Upson, then we face the judges. they're former team leads. scary", [talk("sam", fac(F.upsonLab), ["The judges have one question. Just one. Why is our car 12 kilos heavier than last year's?"], "Answer the design review", { id: "review", title: "The judges' question", prompt: "Sam looks at you. Everyone looks at you.", options: [
        { id: "data", label: "Show the battery data: the weight buys range", pts: 40, track: "acad", reply: "Sam: \"They nodded at the graph. NODDED.\"" },
        { id: "safety", label: "Walk them through the new crash structure", pts: 40, track: "acad", reply: "Sam: \"Safety argument. Unbeatable. We passed.\"" },
        { id: "honest", label: "\"It's heavier. Here's our plan to fix it.\"", pts: 40, track: "social", reply: "Sam: \"They said that's the most professional answer all day.\"" },
      ] })], 100, "acad", 60),
      slope: q("_", "Live Show", "nia", "You're producing a Slope Media live show from the Schwartz Center. Sound check, then pick the opener.", [talk("nia", fac(F.schwartz), ["We go live in two minutes. What's the cold open?"], "Pick the cold open", { id: "coldopen", title: "Cold open", prompt: "Thirty seconds of airtime.", options: [
        { id: "sketch", label: "A sketch about 7:30 PM prelims in Barton", pts: 40, track: "social", reply: "Nia: \"Every comment says 'too real'. Huge success.\"" },
        { id: "news", label: "The week's campus headlines", pts: 40, track: "acad", reply: "Nia: \"Crisp. Professional. Our advisor is thrilled.\"" },
        { id: "band", label: "A live set from a student band", pts: 40, track: "social", reply: "Nia: \"Chat went wild. Good call.\"" },
      ] })], 100, "social", 60),
      dragon: q("_", "Crew Lead", "crew", "You're leading a build crew this year. If it's Dragon week, build; otherwise prep the frame in Rand.", [any([play("dragon_build", "Lead a dragon build in Rand Hall"), talk("crew", fac(F.rand), ["Not Dragon week yet, chief. The first-years are waiting for a job."], "Not Dragon week? Assign the crew in Rand", { id: "crewjob", title: "This week's job", prompt: "Twelve first-years with box cutters.", options: [
        { id: "frame", label: "Bend the frame", pts: 40, track: "social", reply: "Crew: \"The frame is GORGEOUS. Slightly crooked. Gorgeous.\"" },
        { id: "scales", label: "Paint a thousand scales", pts: 40, track: "social", reply: "Crew: \"We now own 400 paintbrushes and no clean clothes.\"" },
        { id: "route", label: "Plan the parade route", pts: 40, track: "explore", reply: "Crew: \"Under the A.D. White statue's nose this year. Bold.\"" },
      ] })], "Build the dragon — or assign the crew in Rand")], 100, "social", 60),
      dance: q("_", "The Showcase", "nia", "Fall showcase in Bailey Hall! Tech rehearsal, then the show.", [talk("nia", fac(F.bailey), ["1,300 seats and they're FULL. Before the finale: the troupe wants you to call the closing formation."], "Call the finale with Nia on Bailey Hall's steps", { id: "finale", title: "The finale", prompt: "Thirty seconds of lights.", options: [
        { id: "line", label: "A single line across the stage, in unison", pts: 40, track: "social", reply: "Nia: \"Clean. Precise. They stood up.\"" },
        { id: "aisles", label: "Run into the aisles and dance with the audience", pts: 40, track: "social", reply: "Nia: \"Chaos. Joy. The ushers hate us.\"" },
        { id: "solo", label: "Everyone freezes; the newest member gets the last solo", pts: 40, track: "social", reply: "Nia: \"The first-year cried. We all cried. Best show ever.\"" },
      ] })], 100, "social", 60),
      coe: q("_", "Trip Leader", "nia", "COE made you a trip leader. Take a first-year group across the suspension bridge to Beebe Lake. Trail only, no swimming.", [talk("theo", fac(F.beebe), ["Is it true people swim in the gorges?"], "Answer a first-year's question at Beebe Lake", { id: "swimq2", title: "The first-year's question", prompt: "Twelve first-years go quiet. Theo is mortified he asked.", options: [
        { id: "sign", label: "Point at the sign and explain the currents", pts: 40, track: "explore", reply: "Theo: \"Undertow. In a GORGE. Okay, I'm never touching that water.\"" },
        { id: "rule", label: "Make it the trip's one rule, and make everyone repeat it", pts: 40, track: "social", reply: "Everyone, in unison: \"TRAIL ONLY.\" Theo is weirdly proud." },
        { id: "joke", label: "\"The only thing we swim in is Dairy Bar ice cream.\"", pts: 40, track: "social", reply: "Theo: \"...Can we go to the Dairy Bar after this?\" You can." },
      ] })], 100, "explore", 60),
      service: q("_", "Community Day", "nia", "Community day: you're the lead volunteer at Anabel Taylor Hall. Pick where the crowd goes.", [talk("nia", fac(F.anabel), ["Community day: eighty volunteers at Anabel Taylor Hall and you're the lead. Three projects, not enough people for all three. Which one gets the crowd?"], "Lead community day from Anabel Taylor Hall", { id: "community", title: "Community day", prompt: "Eighty people wait for your call.", options: [
        { id: "cleanup", label: "Clean up the Cascadilla gorge trail", pts: 40, track: "explore", reply: "Nia: \"Forty bags of litter. The trail has never looked better.\"" },
        { id: "tutoring", label: "Homework help at an Ithaca elementary school", pts: 40, track: "social", reply: "Nia: \"The kids want you back. All of you. Every week.\"" },
        { id: "garden", label: "Build raised beds for a community garden", pts: 40, track: "social", reply: "Nia: \"Twelve beds. Tomatoes by July.\"" },
      ] })], 100, "social", 60),
      research: q("_", "Journal Club", "alvarez", "Your lab runs journal club in the Biotechnology Building. Present a paper — and survive the questions.", [talk("alvarez", fac(F.biotech), ["Good talk. Now the PI's question, the one she asks everyone: what would you do next?"], "Take the PI's question", { id: "journal", title: "What would you do next?", prompt: "The whole lab waits.", options: [
        { id: "replicate", label: "Replicate it first, with a bigger sample", pts: 40, track: "acad", reply: "Prof. Alvarez: \"The right answer, and a rare one.\"" },
        { id: "extend", label: "Test it somewhere new: the gorge streams", pts: 40, track: "explore", reply: "Prof. Alvarez: \"Waders, not swimming. But yes.\"" },
        { id: "ask", label: "Email the authors and ask what didn't work", pts: 40, track: "social", reply: "Prof. Alvarez: \"They'll answer. People love that question.\"" },
      ] })], 100, "acad", 60),
    }),
    ...byCollege("y3f_course", {
      eng: q("_", "Embedded Lab", "sam", "Phillips Hall lab, then the prelim. my microcontroller blinks. it shouldn't blink.", [play("prelim", "Pass the ECE 3140 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      arts: q("_", "Reading the Buildings", "alvarez", "Architecture of the campus: Sibley Hall's dome, then Milstein next door. Then the prelim.", [play("prelim", "Pass the ARTH 3650 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      hotel: q("_", "Front of House", "priya", "Service ops: shadow the front desk at The Statler Hotel, then the HADM 3010 prelim in Barton. Queueing theory, but for a lobby.", [play("prelim", "Pass the HADM 3010 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      aap: q("_", "Planning Collegetown", "lena", "Planning studio: Collegetown is our site. Walk College Avenue and note what works (and what floods). Then the CRP 3210 prelim — yes, planners get prelims too.", [play("prelim", "Pass the CRP 3210 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      bowers: q("_", "OCaml Prelim", "omar", "CS 3110: the course everyone warns you about. Lab in Gates, then the prelim. Recursion is just faith.", [play("prelim", "Pass the CS 3110 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      humec: q("_", "Field Observation", "hana", "Research methods: observe how people use a public space — Ho Plaza at lunch — then the methods prelim in Barton.", [play("prelim", "Pass the HD 2830 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      ilr: q("_", "Mock Interviews", "rosa", "HR management practicum: mock interviews in Ives Hall. You're the hiring manager. Be fair. Then the prelim in Barton.", [talk("rosa", fac(F.ives), ["Okay, three candidates, one job. How do you decide?"], "Make the call with Rosa", { id: "hire", title: "Hiring decision", prompt: "Structured or gut feeling?", options: [
        { id: "rubric", label: "Score everyone on the same rubric", pts: 40, track: "acad", reply: "Rosa: \"Textbook. Literally, it's in the textbook.\"" },
        { id: "skills", label: "Give a short work-sample task", pts: 40, track: "acad", reply: "Rosa: \"Best predictor of performance. Nice.\"" },
        { id: "gut", label: "Go with your gut", pts: 20, track: "social", reply: "Rosa: \"Our professor just sighed audibly.\"" },
      ] }), play("prelim", "Pass the ILRHR 2600 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      brooks: q("_", "Energy Policy", "eli", "Environmental policy: briefing at Atkinson Hall (the sustainability center), then the prelim.", [play("prelim", "Pass the PUBPOL 3330 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      dyson: q("_", "Corporate Finance", "ben", "Corporate finance study group at Sage Hall (the Johnson School's atrium is SO nice), then the prelim.", [play("prelim", "Pass the AEM 3245 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
      cals: q("_", "Barn Hours", "jordan", "Dairy cattle bio means barn hours at the Livestock Pavilion, then the prelim.", [play("prelim", "Pass the ANSC 3100 prelim", { pass: true, aplus: 850 })], 120, "acad", 60),
    }),
    q("y3f_harvard", "Harvard Weekend II", "dev", "Harvard. Again. Lynah. Again. The shootout's open after the game. 3 goals and you're a legend (to me).", [play("lynah_shootout", "Score 3+ in the shootout", { pass: true })], 100, "ath", 60),
  ],
  sides: [
    q("y3f_s_dairy", "Junior Scoop", "priya", "Dairy Bar. You know the drill.", [play("dairy_scoop", "Scoop at the Dairy Bar")], 60, "social", 30),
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
      eng: q("_", "Research Lab", "sam", "Joined a lab in Upson Hall!! First System Dynamics project: model a real queue. I picked the Dairy Bar line. queues ARE dynamics, fight me", [play("dairy_scoop", "Measure the system: work the Dairy Bar line", { pass: true, aplus: 2200 })], 130, "acad", 70),
      arts: q("_", "Archives Research", "alvarez", "Archives day: the rare books live near Olin. Then Mann Library has the old agricultural journals you need, and the stacks crew will pull them if you shelve a cart.", [play("shelver", "Shelve a cart at Mann Library for the journals", { pass: true, aplus: 1500 })], 130, "acad", 70),
      hotel: q("_", "Run the Kitchen", "priya", "Restaurant Management means YOU run the line tonight. Statler first.", [play("stir_fry", "Run a restaurant night", { pass: true, aplus: 3500 })], 130, "acad", 70),
      aap: q("_", "The Foundry", "lena", "Design VI goes full scale: the Foundry cut your part, now the mid-review in Milstein. (Save your welding arm for Dragon Day.)", [talk("lena", fac(F.milstein), ["Mid-review. The Foundry part came out perfect, the critics love it, and now they want ONE change. Which one do we fight for?"], "Debrief the mid-review with Lena outside Milstein Hall", { id: "midreview", title: "The critics' change", prompt: "Three critics, one sticky note each.", options: [
        { id: "light", label: "Keep the skylight, lose the stair", pts: 50, track: "acad", reply: "Lena: \"They nodded. NODDED. Our skylight lives.\"" },
        { id: "gorge", label: "Open the whole wall to the gorge", pts: 50, track: "explore", reply: "Lena: \"One critic said 'brave'. In a good voice.\"" },
        { id: "redo", label: "Start the plan over from scratch", pts: 40, track: "acad", reply: "Lena: \"Bold. Sleepless. The final will be better for it.\"" },
      ] })], 130, "acad", 70),
      bowers: q("_", "Research Lab", "omar", "We both got Bowers research spots! Our robotics lab is training a book-shelving robot. Guess who's the training data. Lab in the CIS Building, then a cart at Mann while it watches.", [play("shelver", "Be the training data: shelve a cart at Mann Library", { pass: true, aplus: 1500 })], 130, "acad", 70),
      humec: q("_", "Nutrition Lab", "hana", "Food lab: Savage Hall for the protocol, then cook a balanced menu on the Morrison line. Ticket times AND macros.", [play("stir_fry", "Cook a balanced menu at the stir-fry station", { pass: true, aplus: 3500 })], 130, "acad", 70),
      ilr: q("_", "The Kheel Center", "rosa", "Archive research at the Kheel Center in Catherwood: labor history in original documents. The union newsletters you need are in Mann's storage, and the stacks crew trades favours.", [play("shelver", "Shelve a cart at Mann Library for the newsletters", { pass: true, aplus: 1500 })], 130, "acad", 70),
      brooks: q("_", "Advocacy Clinic", "eli", "State Policy Advocacy Clinic: draft testimony in MVR, then present it to the clinic.", [talk("eli", fac(F.mvr), ["The clinic wants our recommendation in one sentence. What's the ask?"], "Make the ask", { id: "testimony", title: "Your testimony", prompt: "One sentence for the committee.", options: [
        { id: "data", label: "Lead with the data", pts: 50, track: "acad", reply: "Eli: \"The numbers carried it.\"" },
        { id: "story", label: "Lead with a constituent's story", pts: 50, track: "social", reply: "Eli: \"They remembered the story. That's how bills move.\"" },
        { id: "cost", label: "Lead with what it costs (and saves)", pts: 50, track: "acad", reply: "Eli: \"The budget office nodded. That never happens.\"" },
      ] })], 130, "acad", 70),
      dyson: q("_", "eHub", "ben", "Social entrepreneurship: our team's working at the eHub on College Ave. Bring your laptop and your optimism.", [play("tcat_catch", "Catch the TCAT back up to campus for class", { pass: true, aplus: 800 })], 130, "acad", 70),
      cals: q("_", "New Flavour Trial", "jordan", "Food product dev: your team's new flavour goes on trial at the Dairy Bar. Serve it.", [play("dairy_scoop", "Run the flavour trial", { pass: true, aplus: 2200 })], 130, "acad", 70),
    }),
    q("y3s_dragon", "Dragon Day III", "crew", "Dragon Day again — you know the route now. Help the first-years, or just watch it go by.", [
      any([play("dragon_build", "Help build the dragon in Rand Hall"), talk("crew", SPOT.artsQuad, ["Upperclassmen always say theirs was bigger.", "...Was it, though? Grab something, you know the route."], "Join the parade on the Arts Quad", DRAGON_JOIN)], "Build in Rand Hall — or join the parade on the Arts Quad"),
    ], 60, "social", 50, { photo: "Dragon Day, junior year" }),
    // Riley's arc (choices.roomie1 / mend): still friends, friends again, or someone you used to know
    q("y3s_warm", "The First Warm Day", "riley", "IT'S 60 DEGREES. everyone is lying on the Arts Quad. this is the law. come", [talk("riley", SPOT.artsQuad, ["Remember when we met and I took the window bed?", "I'd still take the window bed. Okay, what are we doing with this sun?"], "Hang out with Riley on the Arts Quad", { id: "warm", title: "The first warm day", prompt: "Riley spreads out a blanket.", options: [
        { id: "nap", label: "Nap in the sun. Responsibilities can wait.", pts: 30, track: "social", reply: "Riley: \"Best nap of my life. We're doing this every spring.\"" },
        { id: "frisbee", label: "Start a frisbee game with strangers", pts: 30, track: "social", reply: "Twelve people join. Two of them become friends." },
        { id: "plan", label: "Plan senior year out loud", pts: 30, track: "explore", reply: "Riley: \"Senior year: same building? Please say same building.\"" },
      ] })], 40, "social", 40, { only: { branch: { riley: ["close"] } } }),
    q("y3s_warm.mended", "The First Warm Day", "riley", "IT'S 60 DEGREES. remember when you found me at the Straight with the two coffees? I owe you a sunny day. Arts Quad. now", [talk("riley", SPOT.artsQuad, ["Sophomore fall, you walked into the Straight and said sorry. Nobody had ever done that for me.", "Anyway. I brought a blanket big enough for two, and cereal. Your cereal. I'm still keeping score. So?"], "Lie in the sun with Riley", { id: "warm2", title: "The first warm day", prompt: "Riley pours two bowls of cereal.", options: [
        { id: "nap", label: "Nap in the sun. Responsibilities can wait.", pts: 30, track: "social", reply: "Riley: \"This is the most peaceful I've felt since freshman year.\"" },
        { id: "frisbee", label: "Start a frisbee game with strangers", pts: 30, track: "social", reply: "Twelve people join. Two of them become friends." },
        { id: "plan", label: "Plan senior year out loud", pts: 30, track: "explore", reply: "Riley: \"Senior year, same building. Deal?\"" },
      ] })], 40, "social", 40, { only: { branch: { riley: ["mended"] } } }),
    q("y3s_warm.apart", "The First Warm Day", "jordan", "IT'S 60 DEGREES. the whole Arts Quad is lying down. I brought a frisbee and three people you haven't met. come", [talk("jordan", SPOT.artsQuad, ["See that blanket by the A.D. White statue? That's Riley, with their Collegetown housemates. They waved. Sort of.", "People drift. It's allowed. So what are we doing?"], "Throw a frisbee with Jordan and new friends", { id: "warm3", title: "The first warm day", prompt: "Jordan spins the frisbee on one finger.", options: [
        { id: "nap", label: "Nap in the sun. Responsibilities can wait.", pts: 30, track: "social", reply: "Jordan: \"Napping next to strangers on the Arts Quad. Peak Cornell.\"" },
        { id: "frisbee", label: "Start a frisbee game with strangers", pts: 30, track: "social", reply: "Twelve people join. Two of them become friends." },
        { id: "plan", label: "Plan senior year out loud", pts: 30, track: "explore", reply: "Jordan: \"Senior year is going to be good. I can feel it.\"" },
      ] })], 40, "social", 40, { only: { branch: { riley: ["apart", "drift"] } } }),
    q("y3s_night", "A Night at Fuertes", "maya", "(Maya, now a grad student) TA-ing ASTRO this term! Observing lab is at night — after dark at Fuertes.", [play("stargazing", "Complete the observing lab", { pass: true, aplus: 800 })], 110, "acad", 60),
    q("y3s_prelim", "Prelim Season", "jordan", "three prelims in one week, all in Barton. two down. before the BIOEE one we run it off on Barton's track. trust me, it's science (it's ecology) (it's not)", [play("run_400", "Run off prelim week: the 400 on Barton's track", { pass: true, aplus: 800 })], 110, "acad", 60),
  ],
  sides: [
    q("y3s_s_gorge", "Gorge Loop", "nia", "Spring melt: the falls are huge right now. The Waterfall Run route hits every overlook. Trails and bridges only.", [play("waterfall_run", "Spring melt: run the Waterfall Run while the falls are at their biggest")], 70, "explore", 40),
    q("y3s_s_snow", "Last Snowball", "dev", "Last snow of the year probably. Snowball fight?", [event("snowball", "Join a snowball fight")], 70, "social", 40),
    q("y3s_s_sprint", "Slope Climb PR", "sam", "beat my slope time. I dare you.", [play("slope_sprint", "Sprint up Libe Slope", { pass: true })], 60, "ath", 30),
  ],
};
