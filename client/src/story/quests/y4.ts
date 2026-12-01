/** Senior year + Commencement (docs/STORY.md §6): capstone, mentoring Theo, Slope Day, graduation at Schoellkopf. */
import type { Chapter, ChoiceDef, Obj, Quest } from "../types";
import { F, SPOT, any, byClub, byCollege, choose, fac, go, move, play, q, reveal, room, talk, time } from "./kit";
import { DRAGON_JOIN } from "./y1";

/** Best points a list of objectives' choices can add (mirrors kit.ts, for the capstone tails' reward parity). */
const best = (objs: Obj[]): number => objs.reduce((a, o) => a + ((o.k === "talk" || o.k === "choice") && o.choice ? Math.max(0, ...o.choice.options.map((x) => x.pts ?? 0)) : 0), 0);

/**
 * Branch (junior spring, choices.summer): every college capstone gets a last step from your summer — the internship team
 * at the eHub (and a return offer), or the undergraduate research symposium in Weill Hall (and what's next). Ids
 * "y4s_cap.<college>.<intern|research>" share the capstone's server ord; older saves ("none") keep the plain capstone.
 */
const CAP_TAIL: Record<"intern" | "research", { sms: string; obj: Obj }> = {
  intern: {
    sms: "Also: your internship manager is in Ithaca for it. They want to see the final version.",
    obj: talk("recruiter", fac(F.ehub), ["Remember the career fair in Barton? You told me something you built. Now look at you.", "The team in New York wants you back after graduation. So — what do you say?"], "Show your internship manager at the eHub in Collegetown", {
      id: "offer", title: "The return offer", prompt: "A real offer letter, on real paper.", remember: "This is where your story goes after Commencement.", options: [
        { id: "accept", label: "Accept: back to New York in August", pts: 30, track: "social", reply: "Recruiter: \"Welcome aboard — for real this time.\"" },
        { id: "negotiate", label: "Negotiate: a later start date and a remote summer", pts: 30, track: "acad", reply: "Recruiter: \"Smart. September it is.\"" },
        { id: "decline", label: "Thank them, and say you want to try something new", pts: 30, track: "explore", reply: "Recruiter: \"Then go find it. The door stays open.\"" },
      ],
    }),
  },
  research: {
    sms: "Also: the undergraduate research symposium in Weill Hall wants your summer project, the same week.",
    obj: talk("alvarez", fac(F.weill), ["Your summer in the lab, on one poster, in Weill Hall. Three judges stopped to ask questions. Three.", "Now the real question: what comes next?"], "Present your summer research at the symposium outside Weill Hall", {
      id: "next", title: "What comes next", prompt: "Prof. Alvarez slides a stack of application deadlines across the desk.", remember: "This is where your story goes after Commencement.", options: [
        { id: "phd", label: "Apply to PhD programs", pts: 30, track: "acad", reply: "Prof. Alvarez: \"I'll write the first letter tonight.\"" },
        { id: "job", label: "Take what you learned into a job", pts: 30, track: "social", reply: "Prof. Alvarez: \"Research is a way of thinking. You'll use it everywhere.\"" },
        { id: "gap", label: "Take a year off first, and see the world", pts: 30, track: "explore", reply: "Prof. Alvarez: \"Send me postcards. Real ones.\"" },
      ],
    }),
  },
};
/** Each capstone, as the plain one (older saves) plus one variant per summer branch, adjacent (one server ord). */
const withSummer = (caps: Quest[]): Quest[] => caps.flatMap((c) => [
  { ...c, only: { ...c.only, branch: { summer: ["none"] } } },
  ...(["intern", "research"] as const).map((k) => ({
    ...c, id: `${c.id}.${k}`, sms: `${c.sms} ${CAP_TAIL[k].sms}`, objs: [...c.objs, CAP_TAIL[k].obj],
    only: { ...c.only, branch: { summer: [k] } }, reward: { ...c.reward, pts: c.reward.pts - best([CAP_TAIL[k].obj]) },
  })),
]);

/** Senior spring side quest: Theo follows the advice you gave him in the fall (choices.advice). */
const THEO_SMS = "remember what you told me on the North lawn in September? I did it. come see?";

export const Y4F: Chapter = {
  id: "y4f", year: 4, term: "Fall", title: "Last First Day",
  dek: "Everything is the last one. The last first day, the last Homecoming, the last climb up the tower.",
  courses: [
    { code: "CEE 4550", title: "Senior Design I", cr: 4, q: "y4f_cap.eng", college: ["eng"] },
    { code: "ENGL 4950", title: "Honors Essay Tutorial I", cr: 4, q: "y4f_cap.arts", college: ["arts"] },
    { code: "HADM 4890", title: "Student-Run Hotel Weekend: Planning", cr: 4, q: "y4f_cap.hotel", college: ["hotel"] },
    { code: "ALS 4940", title: "CALS Capstone I", cr: 4, q: "y4f_cap.cals", college: ["cals"] },
    { code: "ARCH 4101", title: "Senior Studio I", cr: 4, q: "y4f_cap.aap", college: ["aap"] },
    { code: "CS 4820", title: "Introduction to Analysis of Algorithms", cr: 4, q: "y4f_cap.bowers", college: ["bowers"] },
    { code: "HE 4990", title: "Human Ecology Senior Capstone I", cr: 4, q: "y4f_cap.humec", college: ["humec"] },
    { code: "ILRLR 4800", title: "Negotiation and Dispute Resolution", cr: 4, q: "y4f_cap.ilr", college: ["ilr"] },
    { code: "PUBPOL 4980", title: "Senior Policy Seminar I", cr: 4, q: "y4f_cap.brooks", college: ["brooks"] },
    { code: "AEM 4150", title: "Business Strategy", cr: 4, q: "y4f_cap.dyson", college: ["dyson"] },
    { code: "EDUC 2410", title: "Mentoring & Peer Advising", cr: 4, q: "y4f_mentor" },
    { code: "MUSIC 2220", title: "Carillon & Chimes II", cr: 3, q: "y4f_tower" },
    { code: "PE 1600", title: "Homecoming Practicum (S/U)", cr: 4 },
  ],
  quests: [
    q("y4f_room", "Senior Room", "fam", "Last first day!!! 😭 Keep your room or move one last time. Your stuff comes with you, and we sent one more box.", [
      move("Any", "Choose your senior-year home (keep it or move): your setup moves with you"),
    ], 80, "dorm", 60, { reward: { pts: 0, track: "dorm", bux: 0, gift: ["record_player", "poster_tower"] }, done: "The last care package: a record player and a McGraw Tower print \"so you remember the 161 steps.\"" }),
    ...byCollege("y4f_cap", {
      eng: q("_", "Capstone Kickoff", "sam", "senior design teams posted!! we're together. Duffield first. then the department wants seniors to show admitted engineers around, and the tour starts on the Arts Quad.", [play("tour_guide", "Show admitted students around (3+ questions right)", { pass: true, aplus: 800 })], 140, "acad", 70),
      arts: q("_", "Honors Essay Proposal", "alvarez", "Your honors proposal is due on my desk in Goldwin Smith at 8 AM. Write in Uris Library tonight. And if you sleep at a friend's on West again, you know what the slope means.", [play("slope_sprint", "Deliver it: sprint up Libe Slope before McGraw Tower strikes eight", { pass: true, aplus: 850 })], 140, "acad", 70),
      hotel: q("_", "Hotel Weekend Planning", "priya", "We're on the planning committee for the student-run hotel weekend at Statler! Nobody touches that kitchen until they pass the food-safety certification exam. Barton, 7:30. Of course.", [play("prelim", "Pass the food-safety certification exam", { pass: true, aplus: 850 })], 140, "acad", 70),
      aap: q("_", "Thesis Proposal", "lena", "Senior studio: pin up your thesis proposal in Milstein, then the theory exam in Barton. Last one, I promise.", [play("prelim", "Pass the architecture theory exam", { pass: true, aplus: 850 })], 140, "acad", 70),
      bowers: q("_", "Algorithms", "omar", "CS 4820. The proofs are long and the nights are longer. Gates Hall, then the prelim.", [play("prelim", "Pass the CS 4820 prelim", { pass: true, aplus: 850 })], 140, "acad", 70),
      humec: q("_", "Capstone Kickoff", "hana", "Our HumEc capstone team: design studio in the Human Ecology Building, then the proposal review.", [play("prelim", "Pass the proposal review", { pass: true, aplus: 850 })], 140, "acad", 70),
      ilr: q("_", "Negotiation Theory", "rosa", "Negotiation seminar in King-Shaw Hall at 8:40 and you're in Collegetown. Your best alternative to the bus is walking. That is a terrible BATNA. Catch the TCAT.", [play("tcat_catch", "Improve your BATNA: catch the TCAT up College Avenue to King-Shaw Hall", { pass: true, aplus: 800 })], 140, "acad", 70),
      brooks: q("_", "Policy Seminar", "eli", "Senior policy seminar: moot hearing practice at Myron Taylor Hall (thanks, Law School), then the exam.", [play("prelim", "Pass the seminar exam", { pass: true, aplus: 850 })], 140, "acad", 70),
      dyson: q("_", "Strategy Case", "ben", "Strategy case competition prep in Warren. Then the case exam. I have SLIDES.", [play("prelim", "Pass the AEM 4150 case exam", { pass: true, aplus: 850 })], 140, "acad", 70),
      cals: q("_", "Capstone Fieldwork", "jordan", "CALS capstone fieldwork: the Botanic Gardens survey. Then your capstone qualifying exam in Barton: methods, stats, and one question about cows. There's always one.", [play("prelim", "Pass the CALS capstone qualifying exam", { pass: true, aplus: 850 })], 140, "acad", 70),
    }),
    q("y4f_mentor", "Theo", "maya", "Favour? There's a first-year on North named Theo who is very, very lost. You were him once. Go say hi.", [
      talk("theo", SPOT.northLawn, ["Hi — sorry — are you a senior? How do you know where anything is?", "Everyone says do the swim test early. Is that, like, real?"], "Find Theo on the North Campus lawn", {
        id: "advice", title: "Your advice for Theo", prompt: "You remember move-in day like it was a week ago.", remember: "Theo will remember this. You'll hear about it in the spring.", options: [
          { id: "swim", label: "\"Swim test this week. Trust me.\"", pts: 60, track: "social", reply: "Theo: \"Okay. Okay! Helen Newman. Going.\"" },
          { id: "gorge", label: "\"Walk the gorges. Stay on the trail. Never swim.\"", pts: 60, track: "explore", reply: "Theo: \"That's... weirdly beautiful advice.\"" },
          { id: "people", label: "\"Say yes to people. That's the whole trick.\"", pts: 70, track: "social", reply: "Theo: \"Can I say yes to you? Like, can we get Dairy Bar?\"" },
          { id: "help", label: "\"Go to office hours. And Cornell Health if you need it — that's what it's for.\"", pts: 70, track: "acad", reply: "Theo: \"Okay. Asking for help is allowed. Writing that down.\"" },
          { id: "clubfest", label: "\"ClubFest in Barton. Sign up for one thing you've never tried.\"", pts: 60, track: "social", reply: "Theo: \"Even, like, the dragon people?\" You: \"Especially the dragon people.\"" },
        ],
      }),
    ], 90, "social", 50),
    q("y4f_homecoming", "Last Homecoming", "dev", "last homecoming as students. Schoellkopf. 6 of 10, for old times' sake.", [play("field_goal", "Make 6 of 10 field goals", { pass: true, aplus: 9 })], 110, "ath", 60),
    ...byClub("y4f_club", {
      outing: q("_", "The Last Hike", "nia", "Outing Club senior send-off hike. You know the way.", [talk("nia", fac(F.beebe, 40), ["Last Outing Club hike as seniors. Tradition: the senior picks where the club ends the day."], "Lead the last hike and pick the finish", { id: "lasthike", title: "The last hike", prompt: "Every overlook you ever stood on.", options: [
        { id: "falls", label: "Beebe Lake falls, where you started freshman year", pts: 40, track: "explore", reply: "Nia: \"Full circle. Everyone took the same photo as four years ago.\"" },
        { id: "bridge", label: "The suspension bridge at sunset", pts: 40, track: "explore", reply: "Nia: \"Golden light, gorge roaring, trail only. Perfect.\"" },
        { id: "dairy", label: "Dairy Bar. You earned it.", pts: 40, track: "social", reply: "Nia: \"The club voted unanimously. Ice cream is a trail.\"" },
      ] })], 90, "explore", 50),
      chimes: q("_", "Senior Concert", "nia", "Your senior chimes concert is coming. First the chimesmasters' oldest tradition: the senior picks the set list.", [talk("nia", fac(F.tower), ["Seniors pick the closer. Whatever you pick, half of campus will hum it for a week."], "Pick your senior concert's closer", { id: "closer", title: "Your senior closer", prompt: "161 steps up, one song to end on.", options: [
        { id: "alma", label: "The alma mater, slow", pts: 40, track: "social", reply: "Nia: \"People will stop walking on the Arts Quad. Watch.\"" },
        { id: "pop", label: "This year's song of the summer", pts: 40, track: "social", reply: "Nia: \"Chaotic on bells. Everyone will love it.\"" },
        { id: "first", label: "The first tune you ever played up here", pts: 40, track: "social", reply: "Nia: \"Full circle. I'm already crying.\"" },
      ] })], 90, "social", 50),
      pep: q("_", "Last Harvard Game", "dev", "LAST HARVARD GAME. Lynah. Band. Fish. Let's go.", [play("fish_toss", "Fish Toss one last time")], 90, "social", 50),
      astro: q("_", "Meteor Night", "nia", "Meteor shower night at Fuertes. Seniors run the scopes.", [play("stargazing", "Run the meteor night", { pass: true })], 90, "explore", 50),
      culinary: q("_", "Senior Dinner", "nia", "Culinary society senior dinner. You're head chef.", [play("stir_fry", "Cook the senior dinner", { pass: true })], 90, "social", 50),
      band: q("_", "Senior Halftime", "nia", "Your last Homecoming halftime with the Big Red Marching Band. Fischell, then the field.", [talk("nia", fac(F.schoellkopf), ["Senior halftime. The seniors get to pick the last song the band plays with them on the field."], "Pick your senior halftime song on Schoellkopf", { id: "seniorsong", title: "Your last halftime", prompt: "Two hundred musicians wait on you.", options: [
        { id: "alma", label: "The alma mater, the seniors in front", pts: 40, track: "social", reply: "Nia: \"The whole stadium sang. Even the other team.\"" },
        { id: "first", label: "The first chart you ever learned, freshman fall", pts: 40, track: "social", reply: "Nia: \"The alumni in the stands knew it too. Chills.\"" },
        { id: "drums", label: "A drumline-only finale, no rehearsal", pts: 40, track: "social", reply: "Nia: \"Pure chaos. Best halftime in years.\"" },
      ] })], 90, "social", 50),
      acappella: q("_", "Senior Solo", "nia", "Fall concert in Bailey Hall, and the seniors get solos. You're closing the show.", [talk("nia", fac(F.bailey), ["You're closing the show in Bailey. The seniors pick the encore."], "Pick the encore with Nia on Bailey Hall's steps", { id: "encore", title: "The senior encore", prompt: "1,300 seats, all of them full.", options: [
        { id: "alma", label: "The alma mater, everyone on stage", pts: 40, track: "social", reply: "Nia: \"Standing ovation. For a cappella. In Bailey. You did that.\"" },
        { id: "audition", label: "Your audition song from sophomore fall", pts: 40, track: "social", reply: "Nia: \"The group that let you in is crying in the wings.\"" },
        { id: "crowd", label: "Pull a first-year up to sing with you", pts: 40, track: "social", reply: "Nia: \"The next you. Perfect.\"" },
      ] })], 90, "social", 50),
      sun: q("_", "Senior Column", "nia", "Your senior column runs Friday. Write it at Olin, then tell me the headline.", [talk("nia", fac(F.olin), ["Eight hundred words, four years. What's the headline?"], "Give Nia your headline", { id: "column", title: "Your senior column", prompt: "The editor's cursor blinks.", options: [
        { id: "slope", label: "\"Everything I Know, I Learned Walking Up Libe Slope\"", pts: 40, track: "social", reply: "Nia: \"Front page. Obviously.\"" },
        { id: "thanks", label: "\"Thank You to Everyone Who Held a Door in February\"", pts: 40, track: "social", reply: "Nia: \"Most-shared column of the year. Called it.\"" },
        { id: "advice", label: "\"Do the Swim Test in Week One: A Senior Pleads\"", pts: 40, track: "explore", reply: "Nia: \"Public service journalism.\"" },
      ] })], 90, "social", 50),
      debate: q("_", "Final Round", "nia", "Final round of the home tournament, in Bailey Hall. You're closing for the team.", [talk("nia", fac(F.bailey), ["Last speech. Last word. Make it count."], "Close the debate", { id: "close", title: "Your closing", prompt: "Four minutes. No new arguments.", options: [
        { id: "weigh", label: "Weigh the clash: why your side matters more", pts: 50, track: "acad", reply: "Nia: \"Unanimous. UNANIMOUS.\"" },
        { id: "story", label: "Bring it home with one example", pts: 50, track: "social", reply: "Nia: \"The judge wrote 'that example' and underlined it.\"" },
      ] })], 90, "acad", 50),
      clubsport: q("_", "Senior Game", "dev", "senior game for the club team. warm up on the slope (yes the slope) and then we play", [play("slope_sprint", "Warm up for the senior game: sprint Libe Slope", { pass: true })], 90, "ath", 50, { done: "Dev: \"Four years of club sports and you never pulled a hamstring. Legend. Team photo's in the group chat.\"" }),
      hockey: q("_", "Last Season", "dev", "LAST SEASON IN THE SECTION. Lynah. the fish. you know what to do", [play("fish_toss", "Fish Toss one last time")], 90, "social", 50),
      rotc: q("_", "Commissioning Prep", "cadre", "Senior cadets: report to Barton Hall for commissioning prep. Commissioning is the day before Commencement.", [talk("cadre", fac(F.barton), ["Four years of dawn PT. Your branch preferences are due today. What goes at the top?"], "Turn in your branch preferences at Barton Hall", { id: "branch", title: "Your branch preference", prompt: "Commissioning is the day before Commencement.", options: [
        { id: "engineers", label: "Engineers: build things", pts: 40, track: "acad", reply: "Cadre: \"Your first choice came through. Congratulations, Lieutenant.\"" },
        { id: "medical", label: "Medical service", pts: 40, track: "social", reply: "Cadre: \"Approved. Cornell Health is going to miss you.\"" },
        { id: "signal", label: "Signal and cyber", pts: 40, track: "acad", reply: "Cadre: \"Approved. Gates Hall prepared you better than you know.\"" },
      ] })], 90, "ath", 50),
      projteam: q("_", "Race Season", "sam", "the solar car RUNS. final systems check in Rhodes, then we ship it to competition. I'm emotional", [talk("sam", fac(F.rhodes), ["It drove. On sunlight. Four years and it DROVE.", "Last thing before we ship it: the car needs a name painted on the side."], "Name the solar car with Sam at Rhodes Hall", { id: "carname", title: "Name the car", prompt: "Sam holds a paint pen like a sword.", options: [
        { id: "cayuga", label: "Cayuga", pts: 40, track: "explore", reply: "Sam: \"Classic. Local. Painted.\"" },
        { id: "libe", label: "Libe Slope (it only goes uphill)", pts: 40, track: "social", reply: "Sam: \"The judges are going to laugh. Then we win.\"" },
        { id: "sleep", label: "Finally Sleeping", pts: 40, track: "social", reply: "Sam: \"Accurate. Emotional. Done.\"" },
      ] })], 90, "acad", 50),
      slope: q("_", "Senior Doc", "nia", "Your senior documentary: the gorges, every overlook, in one take. The Waterfall Run route, filmed from the trail. Never off it.", [play("waterfall_run", "Film your senior doc on the run: the Waterfall Run route, every overlook", { pass: true })], 90, "explore", 50),
      dragon: q("_", "Crew Chief", "crew", "You're crew chief this year. Brief the first-year builders in Rand Hall.", [talk("crew", fac(F.rand), ["Chief! What's the theme this year?"], "Give the build crew their theme", { id: "theme", title: "The dragon's theme", prompt: "Every dragon has a story.", options: [
        { id: "phoenix", label: "A dragon that eats the engineers' phoenix", pts: 40, track: "social", reply: "Crew: \"Traditional. Correct.\"" },
        { id: "lake", label: "A Cayuga Lake sea dragon", pts: 40, track: "explore", reply: "Crew: \"Blue scales. So many blue scales.\"" },
        { id: "tower", label: "A dragon wrapped around McGraw Tower", pts: 50, track: "social", reply: "Crew: \"Terrifying. Structurally ambitious. We love it.\"" },
      ] })], 90, "social", 50),
      dance: q("_", "Senior Piece", "nia", "Seniors choreograph a piece for the Schwartz Center show. Rehearse, then perform.", [talk("nia", fac(F.schwartz), ["Your choreography opens the Schwartz Center show. Last call on the ending."], "Call the ending with Nia at the Schwartz Center stage door", { id: "seniorpiece", title: "Your senior piece", prompt: "The lights go down.", options: [
        { id: "still", label: "End in total stillness", pts: 40, track: "social", reply: "Nia: \"You could hear a pin drop. Then the roar.\"" },
        { id: "everyone", label: "Bring every alum in the audience onto the stage", pts: 40, track: "social", reply: "Nia: \"Forty dancers. One stage. Best thing we've ever done.\"" },
        { id: "first", label: "End on the combo from your audition", pts: 40, track: "social", reply: "Nia: \"Four years in eight counts. Perfect.\"" },
      ] })], 90, "social", 50),
      coe: q("_", "Teaching Assistant", "nia", "COE asked you to TA the climbing class. Belay check at the Lindseth wall in Bartels.", [talk("theo", fac(F.bartels), ["You're the TA? Okay. I trust the rope. I trust the rope.", "...What do I do if I freeze halfway up?"], "Talk a first-year through his first climb, outside Bartels Hall", { id: "belay", title: "Talk Theo up the wall", prompt: "Theo is pacing outside Bartels. His first climb is in ten minutes.", options: [
        { id: "breathe", label: "\"Breathe. Look at your feet, not the floor.\"", pts: 40, track: "ath", reply: "Theo makes it to the top. He does not come down for ten minutes." },
        { id: "joke", label: "\"The rope has held me four years. It likes you more.\"", pts: 40, track: "social", reply: "Theo laughs, relaxes, and tops out." },
        { id: "lower", label: "\"Come down, rest, try again.\"", pts: 40, track: "ath", reply: "Second try: top. Theo: \"I'm doing this every week.\"" },
      ] })], 90, "ath", 50),
      service: q("_", "Lead Volunteer", "nia", "You're a PSC lead volunteer now: run the Botanic Gardens planting day.", [talk("maya", fac(F.botanic), ["Look at all these people you brought. First-year you would not believe it.", "The Gardens let the lead volunteer pick what goes in the ground. Your call."], "Run planting day at the Botanic Gardens", { id: "planting", title: "What you plant", prompt: "Forty volunteers with shovels.", options: [
        { id: "tree", label: "A tree that'll outlive all of us", pts: 40, track: "explore", reply: "Maya: \"Come back in thirty years and sit under it.\"" },
        { id: "pollinator", label: "A pollinator garden", pts: 40, track: "explore", reply: "Maya: \"The bees thank you. I thank you.\"" },
        { id: "veg", label: "A vegetable bed for the campus food pantry", pts: 40, track: "social", reply: "Maya: \"Fresh food for people who need it. Best pick.\"" },
      ] })], 90, "social", 50),
      research: q("_", "The Poster", "alvarez", "Your research poster session is in Mann Library. Stand by it, explain it, survive it.", [talk("alvarez", fac(F.mann), ["Three people asked you questions and you answered all three. That's research.", "One judge wants to know: what would you do with another year?"], "Debrief your poster session with Prof. Alvarez outside Mann Library", { id: "anotheryear", title: "Another year", prompt: "The judge waits, pen ready.", options: [
        { id: "scale", label: "Run it at ten times the scale", pts: 40, track: "acad", reply: "Prof. Alvarez: \"Spoken like a future PI.\"" },
        { id: "field", label: "Take it out of the lab and into the gorges", pts: 40, track: "explore", reply: "Prof. Alvarez: \"Waders, not swimming. Always.\"" },
        { id: "teach", label: "Teach it to first-years", pts: 40, track: "social", reply: "Prof. Alvarez: \"That's how it lasts. Good answer.\"" },
      ] })], 90, "acad", 50),
    }),
    q("y4f_tower", "161 Steps", "priya", "Remember freshman fall, the chimes? Go up McGraw Tower one more time. Bring a tissue.", [play("chimes", "Play the Chimes, four years later", { pass: true })], 100, "social", 60),
  ],
  sides: [
    q("y4f_s_gardens", "Sunday in the Gardens", "maya", "Botanic Gardens, Sunday, like old times?", [talk("maya", fac(F.botanic), ["Same bench as sophomore spring. Grad school is fine, by the way. Mostly.", "Okay, senior. One piece of advice for me, for once."], "Sunday in the Gardens with Maya", { id: "mayaadvice", title: "Advice for Maya", prompt: "Maya actually takes out a notebook.", options: [
        { id: "sleep", label: "\"Sleep. You told me to, now I'm telling you.\"", pts: 30, track: "social", reply: "Maya: \"Fair. Annoying. Fair.\"" },
        { id: "north", label: "\"Go back to North and RA one more year.\"", pts: 30, track: "dorm", reply: "Maya: \"...I already applied. How did you know.\"" },
        { id: "gorge", label: "\"Walk the gorges on weekdays. Nobody's there.\"", pts: 30, track: "explore", reply: "Maya: \"Taking that one.\"" },
      ] })], 30, "explore", 30),
    q("y4f_s_tour", "Tour Guide Encore", "alvarez", "Admissions asked for you by name. One more tour?", [play("tour_guide", "Give a campus tour", { pass: true })], 80, "social", 40),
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
    { code: "ARCH 4102", title: "Senior Studio II: Final Review", cr: 4, q: "y4s_cap.aap", college: ["aap"] },
    { code: "CS 5150", title: "Software Engineering (Project)", cr: 4, q: "y4s_cap.bowers", college: ["bowers"] },
    { code: "HE 4991", title: "Human Ecology Senior Capstone II", cr: 4, q: "y4s_cap.humec", college: ["humec"] },
    { code: "ILRLR 4801", title: "Capstone: Mock Negotiation", cr: 4, q: "y4s_cap.ilr", college: ["ilr"] },
    { code: "PUBPOL 4981", title: "Capstone: Policy Brief", cr: 4, q: "y4s_cap.brooks", college: ["brooks"] },
    { code: "AEM 4940", title: "Capstone: Business Plan Pitch", cr: 4, q: "y4s_cap.dyson", college: ["dyson"] },
    { code: "UNIV 4990", title: "Senior Seminar: Four Years on the Hill", cr: 4, q: "y4s_slope" },
    { code: "ARTH 2400", title: "Dragons, Phoenixes & Campus Ritual", cr: 3, q: "y4s_dragon" },
    { code: "NS 1150", title: "Nutrition, Health & Society", cr: 4, q: "y4s_dairy" },
  ],
  quests: [
    ...withSummer(byCollege("y4s_cap", {
      eng: q("_", "Capstone: The Bridge", "sam", "final design review. our bridge holds 400% of the design load. I cried. Barton, final presentation.", [play("prelim", "Ace your capstone review", { pass: true, aplus: 900 })], 160, "acad", 90, { req: "capstone" }),
      arts: q("_", "Capstone: The Essay", "alvarez", "Your honors essay defence is in Goldwin Smith. You're ready. You were ready in October.", [play("prelim", "Defend your honors essay", { pass: true, aplus: 900 })], 160, "acad", 90, { req: "capstone" }),
      hotel: q("_", "Capstone: The Weekend", "priya", "IT'S HOTEL WEEKEND. Statler is ours. Run the kitchen like we practised.", [play("stir_fry", "Run the hotel weekend kitchen", { pass: true, aplus: 3800 })], 160, "acad", 90, { req: "capstone" }),
      aap: q("_", "Capstone: Final Review", "lena", "Final review week. Finish the model in Rand's shops, then pin up in Milstein. The jury is waiting. (Dragon Day is right after. We'll sleep in June.)", [
        talk("panel", fac(F.milstein), ["We've looked at the drawings. We've looked at the model. Tell us what this building does for the people inside it."], "Face the jury outside Milstein Hall", { id: "jury", title: "Final review", prompt: "The jury leans in.", options: [
          { id: "people", label: "Walk them through a day in the building", pts: 60, track: "acad", reply: "Panel: \"Clear, humane work. Congratulations.\"" },
          { id: "site", label: "Start from the gorge and the site", pts: 60, track: "explore", reply: "Panel: \"You let the land lead. Beautiful.\"" },
          { id: "craft", label: "Let the model and the craft speak", pts: 50, track: "acad", reply: "Panel: \"The best-built model in the room.\"" },
        ] }),
      ], 160, "acad", 90, { req: "capstone" }),
      bowers: q("_", "Capstone: The Hackathon", "omar", "Capstone demo day is a hackathon in Gates Hall. Overnight. Bring snacks. Bring a charger. Bring me.", [
        talk("panel", fac(F.gates), ["You have three minutes. Show us it works."], "Demo to the judges outside Gates Hall at dawn", { id: "demo", title: "Demo day", prompt: "The projector flickers on.", options: [
          { id: "live", label: "A live demo, no backup", pts: 60, track: "acad", reply: "Panel: \"It worked live. That never happens. First place.\"" },
          { id: "users", label: "Start with the people who'll use it", pts: 60, track: "social", reply: "Panel: \"You built for humans. Best overall.\"" },
          { id: "tests", label: "Show the tests and the architecture", pts: 50, track: "acad", reply: "Panel: \"The cleanest codebase we've seen. Honorable mention, and a job offer.\"" },
        ] }),
      ], 160, "acad", 90, { req: "capstone" }),
      humec: q("_", "Capstone: The Project", "hana", "Our capstone opens in MVR: the design prototype plus a tasting of our nutrition menu. Cook first, then present.", [
        play("stir_fry", "Cook the capstone tasting menu", { pass: true, aplus: 3800 }),
        talk("panel", fac(F.mvr), ["We tried the menu. We sat in the chair you designed. Now tell us who this helps."], "Face the panel outside Martha Van Rensselaer Hall", { id: "humecCap", title: "Who it helps", prompt: "Human Ecology: design for people.", options: [
          { id: "access", label: "Students with disabilities: a more accessible dorm", pts: 60, track: "acad", reply: "Panel: \"Thoughtful and buildable. Excellent.\"" },
          { id: "food", label: "Students on a tight budget: cheap, healthy meals", pts: 60, track: "social", reply: "Panel: \"We want this in the dining halls.\"" },
          { id: "kids", label: "Kids: a play space at the child care center", pts: 60, track: "social", reply: "Panel: \"The children tested it. They approve.\"" },
        ] }),
      ], 160, "acad", 90, { req: "capstone" }),
      ilr: q("_", "Capstone: Mock Negotiation", "rosa", "The capstone mock negotiation is in Ives Hall: union vs. management, a real contract, the clock running. You're lead negotiator.", [
        talk("panel", fac(F.ives), ["Management offers 2% and no change to scheduling. The clock says 40 minutes. Your move."], "Open the negotiation", { id: "bargain", title: "Your opening move", prompt: "Interests, positions, or the door?", options: [
          { id: "interests", label: "Ask what they really need, and trade on scheduling", pts: 70, track: "acad", reply: "Panel: \"Integrative bargaining. A deal both sides signed. Top marks.\"" },
          { id: "anchor", label: "Anchor high: 6% and predictable schedules", pts: 50, track: "acad", reply: "Panel: \"Aggressive, but you landed at 4%. Well played.\"" },
          { id: "mediator", label: "Propose a mediator before anyone digs in", pts: 60, track: "social", reply: "Panel: \"Wise. You kept the relationship. Strong pass.\"" },
        ] }),
        play("prelim", "Pass the written debrief", { pass: true, aplus: 900 }),
      ], 160, "acad", 90, { req: "capstone" }),
      brooks: q("_", "Capstone: The Policy Brief", "eli", "Capstone policy brief: research in Olin, then brief a real panel in Day Hall. Two pages. One recommendation.", [
        talk("panel", fac(F.day), ["We've read your two pages. What should we do, and what will it cost?"], "Make your recommendation", { id: "brief", title: "The recommendation", prompt: "One sentence, then the evidence.", options: [
          { id: "pilot", label: "Run a one-year pilot, then measure", pts: 70, track: "acad", reply: "Panel: \"Evidence-based and affordable. Approved.\"" },
          { id: "scale", label: "Go big: fund it campus-wide now", pts: 50, track: "social", reply: "Panel: \"Ambitious. We'll fund half. Well argued.\"" },
          { id: "partner", label: "Partner with the City of Ithaca", pts: 60, track: "social", reply: "Panel: \"Town and gown together. Strong work.\"" },
        ] }),
      ], 160, "acad", 90, { req: "capstone" }),
      dyson: q("_", "Capstone: The Pitch", "ben", "PITCH DAY. Final run-through in Warren, then we pitch the judges at Sage Hall. I believe in us. Mostly in you.", [
        talk("panel", fac(F.sageHall), ["Nice deck. Why will this work, and why are you the team to do it?"], "Pitch the judges on the Sage Hall steps", { id: "pitch2", title: "The pitch", prompt: "Five minutes, then questions.", options: [
          { id: "traction", label: "Show the numbers from your Ho Plaza pilot", pts: 70, track: "acad", reply: "Panel: \"Real customers. First place.\"" },
          { id: "team", label: "Sell the team", pts: 60, track: "social", reply: "Panel: \"We'd back these founders. Runner-up.\"" },
          { id: "impact", label: "Lead with the social impact", pts: 60, track: "social", reply: "Panel: \"Mission and margin. The impact prize is yours.\"" },
        ] }),
      ], 160, "acad", 90, { req: "capstone" }),
      cals: q("_", "Capstone: The Poster", "jordan", "CALS capstone poster session in Mann Library. Our flavour goes on the Dairy Bar menu the week after. ICONIC. First: the judges.", [talk("panel", fac(F.mann), ["We tasted the samples. We read every graph. Now tell us: what is this flavour actually for?"], "Take the judges' question outside Mann Library", { id: "calsCap", title: "The poster", prompt: "Three judges, one tasting spoon each.", options: [
        { id: "farm", label: "Using milk the dairy would otherwise waste", pts: 60, track: "acad", reply: "Panel: \"Sustainable and delicious. Top poster.\"" },
        { id: "local", label: "A Finger Lakes flavour: local apples and maple", pts: 60, track: "explore", reply: "Panel: \"It tastes like October in Ithaca. Approved.\"" },
        { id: "science", label: "Walk them through the freezing-point data", pts: 50, track: "acad", reply: "Panel: \"Rigorous. And the texture proves it.\"" },
      ] })], 160, "acad", 90, { req: "capstone" }),
    })),
    q("y4s_dragon", "The Last Dragon Day", "crew", "Your last Dragon Day. The first-years have heard about you. (Not really. But wave.)", [
      any([play("dragon_build", "Help build in Rand Hall"), talk("crew", SPOT.artsQuad, ["See you next year? ...Oh. You're a senior. Well. One more parade.", "Everyone comes back to watch. Grab something."], "Join the parade on the Arts Quad", DRAGON_JOIN)], "Build in Rand Hall — or join the parade on the Arts Quad"),
    ], 100, "social", 50),
    q("y4s_dairy", "Senior Sundae", "priya", "Senior tradition (ours): Dairy Bar. You order the same thing as freshman fall. Don't fight it.", [play("dairy_scoop", "Scoop at the Dairy Bar")], 110, "social", 50),
    q("y4s_slope", "Slope Day", "riley", "SLOPE DAY. last day of classes. music on Libe Slope, everyone's there. bring water + sunscreen ☀️", [talk("riley", SPOT.libeSlope, ["We made it. We actually made it.", "Remember the cereal? I still think about the cereal. Okay: where are we setting up?"], "Find Riley on the slope", { id: "slopespot", title: "Slope Day", prompt: "Riley has snacks for six.", options: [
        { id: "top", label: "Climb to the very top for the view", pts: 30, track: "explore", reply: "The whole campus below you, and Cayuga beyond. Best seat on the slope." },
        { id: "middle", label: "Plant a blanket right in the middle of everyone", pts: 30, track: "social", reply: "Twenty people you know walk past in an hour. Every one of them stops." },
        { id: "tower", label: "Wait for the chimes to play the alma mater at noon", pts: 30, track: "social", reply: "The whole slope goes quiet, then sings. You'll remember this one." },
      ] }), play("slope_sprint", "Race your friends up Libe Slope")], 170, "social", 80, { done: "Slope Day: sunburnt, hoarse, perfect.", photo: "Slope Day", only: { branch: { riley: ["close", "mended"] } } }),
    // Riley's arc: drifted apart → Slope Day with Dev and the people you found instead
    q("y4s_slope.apart", "Slope Day", "dev", "SLOPE DAY. last day of classes. the hockey crew has a spot halfway up Libe Slope. bring water + sunscreen ☀️", [talk("dev", SPOT.libeSlope, ["Four years. FOUR. I'm not crying, it's sunscreen.", "Hey — Riley's up by the tower with their crew. Today's for whoever you want. Where are we setting up?"], "Find Dev on the slope", { id: "slopespot2", title: "Slope Day", prompt: "Dev brought the hockey crew.", options: [
        { id: "top", label: "Climb to the very top for the view", pts: 30, track: "explore", reply: "The whole campus below you, and Cayuga beyond. Best seat on the slope." },
        { id: "middle", label: "Plant a blanket right in the middle of everyone", pts: 30, track: "social", reply: "Twenty people you know walk past in an hour. Every one of them stops." },
        { id: "tower", label: "Wait for the chimes to play the alma mater at noon", pts: 30, track: "social", reply: "The whole slope goes quiet, then sings. You'll remember this one." },
      ] }), play("slope_sprint", "Race your friends up Libe Slope")], 170, "social", 80, { done: "Slope Day: sunburnt, hoarse, perfect.", photo: "Slope Day", only: { branch: { riley: ["apart", "drift"] } } }),
    q("y4s_clear", "Cleared to Graduate", "registrar", "Degree audit: you're almost there. Make sure every requirement is complete (Phone → Story → Requirements).", [{ k: "reqs", t: "Complete every graduation requirement" }], 100, "acad", 50),
  ],
  sides: [
    q("y4s_s_gorge", "One More Gorge", "nia", "Last gorge run as a student. Every overlook, trails and bridges only. You know.", [play("waterfall_run", "One last Waterfall Run, every overlook, as a student")], 60, "explore", 30),
    q("y4s_s_walk", "The Last Walk", "riley", "before it's over: one last walk past all our places? meet me at the top of Libe Slope around sunset. bring tissues (for allergies) (it's allergies)", [
      reveal(time(18.5, 22, "Watch the sunset from the top of Libe Slope", SPOT.libeTop), "the four-year montage of every place you went plays here"),
    ], 80, "explore", 40, { walk: true, only: { branch: { riley: ["close", "mended"] } }, done: "Riley: \"ok I'm not crying. the slope is just very windy. same time next year? (alumni weekend counts)\"" }),
    // Riley's arc, drifted apart: no last walk — a letter you can send or keep (send it and Riley is at Commencement)
    q("y4s_s_walk.letter", "The Unsent Letter", "maya", "(Maya, from grad school) Commencement's in a few weeks. If there's anyone you lost touch with — Riley? — write it down. Sunset on the suspension bridge is a good place to think.", [
      choose({ id: "letter", title: "A letter to Riley", prompt: "Two pages. Cereal is mentioned three times.", remember: "Whether Riley comes to your Commencement depends on this.", options: [
        { id: "send", label: "Send it", blurb: "Drop it at Riley's Collegetown place on the way home.", pts: 40, track: "social", reply: "Riley: \"got your letter. I'm coming to graduation. save me a seat. (I'll bring cereal.)\"" },
        { id: "keep", label: "Keep it", blurb: "Some letters are for you.", pts: 40, track: "explore", reply: "Maya: \"That's allowed too. Proud of you for writing it.\"" },
      ] }, "Decide what to do with the letter"),
    ], 40, "social", 40, { only: { branch: { riley: ["apart", "drift"] } } }),
    // Theo follows your advice (choices.advice): a different place for each
    q("y4s_s_theo.swim", "Theo's Swim Test", "theo", THEO_SMS, [reveal(talk("theo", fac(F.newman), ["You said swim test in the first week. I did it on day THREE. Then I joined the club swim team. I can't stop.", "Anyway, thank you. I'm telling the next first-year the same thing."], "Hear Theo out at Helen Newman"), "your senior-fall advice paid off: Theo did the swim test on day three")], 70, "social", 30, { only: { branch: { advice: ["swim"] } } }),
    q("y4s_s_theo.gorge", "Theo's Gorge", "theo", THEO_SMS, [reveal(talk("theo", SPOT.suspension, ["You said walk the gorges, stay on the trail, never swim. I've walked every trail on campus. On the trail. Every single one.", "This one's still my favourite. Thanks for that."], "Talk to Theo on the bridge"), "your advice paid off: Theo walked every trail on campus")], 70, "explore", 30, { only: { branch: { advice: ["gorge"] } } }),
    q("y4s_s_theo.people", "Theo's People", "theo", THEO_SMS, [play("dairy_scoop", "Meet Theo and his friends at the Dairy Bar (you're working the counter)")], 70, "social", 30, { done: "Theo: \"You said say yes to people. I said yes to eleven people. These are them. We have a group chat named after you. It's mostly ice cream photos.\"", only: { branch: { advice: ["people"] } } }),
    q("y4s_s_theo.help", "Theo's Office Hours", "theo", THEO_SMS, [reveal(talk("theo", fac(F.day), ["You said go to office hours. I went every week. Prof. Alvarez knows my name, my major, and my cereal.", "And when I needed Cornell Health in February, I went. Asking for help is allowed. You told me that."], "Catch Theo outside Day Hall"), "your advice paid off: Theo went to office hours every week")], 70, "acad", 30, { only: { branch: { advice: ["help"] } } }),
    q("y4s_s_theo.clubfest", "Theo's Dragon", "theo", THEO_SMS, [reveal(talk("theo", fac(F.rand), ["You said sign up for one thing I'd never tried. I signed up for the dragon people.", "I welded a tail. A whole tail. You're coming to watch, right?"], "Talk to Theo outside Rand Hall"), "your advice paid off: Theo joined the dragon crew")], 70, "social", 30, { only: { branch: { advice: ["clubfest"] } } }),
    q("y4s_s_sled", "Senior Sled", "dev", "if there's ANY snow left, seniors sled the slope. it's a rule I made up.", [any([play("slope_sled", "Sled Libe Slope"), play("slope_sprint", "No snow? Sprint it")], "Sled (or sprint) Libe Slope")], 70, "ath", 40),
  ],
};

export const GRAD: Chapter = {
  id: "grad", year: 5, term: "Commencement", title: "Commencement",
  dek: "Schoellkopf Field, again. Four years ago you sat in these same stands for Convocation.",
  courses: [],
  quests: [
    q("grad_walk", "Commencement", "alvarez", "Today's the day. Gown on, cap straight. Meet me at Schoellkopf — I'm the one already crying.", [
      reveal(talk("alvarez", fac(F.schoellkopf), ["I told you. Four years, same field.", "When they call your name, walk slowly. You only get to do this once."], "Find Prof. Alvarez on Schoellkopf Field"), "the Convocation callback: same field, same professor, four years later"),
      { k: "ceremony", t: "Graduate" },
    ], 300, "social", 0),
  ],
  sides: [],
};
