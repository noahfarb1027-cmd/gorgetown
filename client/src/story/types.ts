/**
 * Story Mode data model (docs/STORY.md §7). Chapters (semesters) hold required quests (in order) and side quests;
 * quests hold objectives evaluated by the engine (engine.ts). Pure data: no three.js, no DOM.
 */

export type Track = "acad" | "social" | "ath" | "explore" | "dorm";
export const TRACKS: { id: Track; label: string }[] = [
  { id: "acad", label: "Academics" }, { id: "social", label: "Social" }, { id: "ath", label: "Athletics" },
  { id: "explore", label: "Exploration" }, { id: "dorm", label: "Dorm life" },
];

/**
 * Cornell's undergraduate colleges and schools (2025–26). Eight admit first-years directly; the SC Johnson College of
 * Business admits to its two undergraduate schools (Dyson, Nolan). Cornell Bowers CIS is not an admitting college —
 * its majors (CS, information science, statistics) are reached through A&S, Engineering or CALS; Story Mode lets you
 * start as a Bowers major. Ids "eng" | "arts" | "hotel" | "cals" are kept from the first release (saves, server ids).
 */
export type College = "cals" | "aap" | "arts" | "bowers" | "eng" | "humec" | "ilr" | "brooks" | "dyson" | "hotel";
export const COLLEGES: { id: College; name: string; short: string; blurb: string }[] = [
  { id: "cals", name: "College of Agriculture and Life Sciences", short: "CALS", blurb: "Mann Library, the Dairy, the Botanic Gardens. Science you can taste." },
  { id: "aap", name: "College of Architecture, Art, and Planning", short: "AAP", blurb: "Sibley's dome, Milstein's studios, Rand's shops, Tjaden's easels — and the dragon." },
  { id: "arts", name: "College of Arts and Sciences", short: "Arts & Sciences", blurb: "Goldwin Smith, Klarman's atrium and the Uris Library stacks. Read everything." },
  { id: "bowers", name: "Cornell Ann S. Bowers College of Computing and Information Science", short: "Cornell Bowers CIS", blurb: "CS, information science and statistics in Gates Hall and the new CIS Building. (Not an admitting college: in real life you reach a Bowers major through A&S, Engineering or CALS.)" },
  { id: "eng", name: "College of Engineering", short: "Engineering", blurb: "Duffield all-nighters, Carpenter Hall, and prelims that test what you didn't know you didn't know." },
  { id: "humec", name: "College of Human Ecology", short: "Human Ecology", blurb: "Martha Van Rensselaer and the Human Ecology Building: design, nutrition, human development, fashion." },
  { id: "ilr", name: "School of Industrial and Labor Relations", short: "ILR", blurb: "Ives Hall and Catherwood Library: work, labor, law and the art of the negotiation." },
  { id: "brooks", name: "Cornell Jeb E. Brooks School of Public Policy", short: "Brooks School", blurb: "Public policy and health care policy, upstairs in Martha Van Rensselaer Hall." },
  { id: "dyson", name: "Charles H. Dyson School of Applied Economics and Management", short: "Dyson", blurb: "SC Johnson College of Business, in Warren Hall on the Ag Quad: markets, finance, startups." },
  { id: "hotel", name: "Peter and Stephanie Nolan School of Hotel Administration", short: "Hotel (Nolan)", blurb: "SC Johnson College of Business, in Statler Hall: real kitchens and a student-run hotel weekend." },
];

/** Student activities (ClubFest). Real names only where institutional (BRMB, the Sun, COE, the PSC); otherwise generic. */
export type Club = "outing" | "chimes" | "pep" | "astro" | "culinary" | "band" | "acappella" | "sun" | "debate" | "clubsport" | "hockey"
  | "rotc" | "projteam" | "slope" | "dragon" | "dance" | "coe" | "service" | "research";
export const CLUBS: { id: Club; name: string; blurb: string }[] = [
  { id: "band", name: "Big Red Marching Band", blurb: "Fischell Band Center rehearsals, halftime at Schoellkopf." },
  { id: "pep", name: "Pep band", blurb: "Lynah's loudest corner. Rubber fish provided." },
  { id: "acappella", name: "An a cappella group", blurb: "Auditions, arch sings under Balch, a spring show in Bailey." },
  { id: "chimes", name: "Chimes crew", blurb: "Learn the levers up McGraw Tower's 161 steps." },
  { id: "dance", name: "A dance troupe", blurb: "Helen Newman's studio, then the big showcase." },
  { id: "sun", name: "The Cornell Daily Sun", blurb: "The student newspaper: beats, bylines, deadlines." },
  { id: "slope", name: "Slope Media", blurb: "Student video, radio and web. You'll film Slope Day." },
  { id: "debate", name: "The debate team", blurb: "Parliamentary rounds, impromptu motions, very fast talking." },
  { id: "clubsport", name: "A club sports team", blurb: "Tryouts at Barton, games on the fields, no varsity pressure." },
  { id: "hockey", name: "Hockey fans (the Lynah student section)", blurb: "Season tickets, the camp-out, the Harvard game." },
  { id: "rotc", name: "ROTC", blurb: "Dawn PT, land navigation in the gorges; the program lives in Barton Hall." },
  { id: "projteam", name: "An engineering project team", blurb: "A team building a solar car in the Upson shops." },
  { id: "dragon", name: "The Dragon Day build crew", blurb: "AAP's dragon, built in Rand Hall every spring since 1901." },
  { id: "outing", name: "Outing Club", blurb: "Gorge trails, Beebe Lake, and Outdoor Ed hikes that count as PE." },
  { id: "coe", name: "Cornell Outdoor Education", blurb: "The Lindseth Climbing Wall in Bartels and trail classes (PE credit)." },
  { id: "astro", name: "Astronomy society", blurb: "Clear nights at Fuertes Observatory." },
  { id: "culinary", name: "Culinary society", blurb: "Morrison's woks and Statler's kitchens." },
  { id: "service", name: "Volunteering (Cornell Public Service Center)", blurb: "Community service through the PSC in Barnes Hall." },
  { id: "research", name: "A research lab", blurb: "Undergraduate research: lab meetings, journal club, a poster." },
];

/** Your freshman roommate Riley's personality (rolled at move-in, `choices.mate`): shapes the room pact and its gift. */
export type Mate = "owl" | "neat" | "plants" | "music";
export const MATES: { id: Mate; name: string; blurb: string }[] = [
  { id: "owl", name: "Night owl", blurb: "Wide awake at 2 a.m., asleep through the 8:40." },
  { id: "neat", name: "Neat freak", blurb: "Labels on the mini fridge shelves. Labels on the labels." },
  { id: "plants", name: "Plant parent", blurb: "Arrived with nine plants and one duffel bag." },
  { id: "music", name: "Music head", blurb: "Headphones on, always. Has opinions about the Chimes setlist." },
];

/** A spot on campus: a facility code (its main entrance), explicit x/z, or your home dorm. */
export type Place = { fac: string; r?: number } | { x: number; z: number; r?: number; name: string } | "home";

export interface ChoiceOpt { id: string; label: string; blurb?: string; /** points for this pick */ pts?: number; track?: Track; reply?: string }
export interface ChoiceDef {
  id: string; title: string; prompt: string; options: ChoiceOpt[];
  /** a branch point (docs/STORY.md §5b): the card shows "This will be remembered" with this line, and the pick changes later quests */
  remember?: string;
}

/**
 * Story branches (docs/STORY.md §5b), derived from your choices by `branchOf` in state.ts:
 *   riley  — "close" (you handled the cereal talk) · "drift" (you blew it off) → "mended" / "apart" (sophomore fall)
 *   focus  — sophomore year: "books" (study group, TA job) · "scene" (open house, open mic) · "none" (older saves)
 *   summer — after junior year: "intern" · "research" · "none" (older saves)
 *   advice — what you told Theo in senior fall (swim / gorge / people / help / clubfest) · "none"
 */
export type BranchKey = "riley" | "focus" | "summer" | "advice";

/** The orientation's own steps (tutorial.ts): controls, then the phone. World steps use the normal kinds. */
export type TutId = "move" | "look" | "run" | "jump" | "text" | "phone" | "inbox" | "map" | "travel";

export type Obj = (
  | { k: "go"; at: Place }
  | { k: "enter"; fac: string[] }
  | { k: "room" }
  | { k: "play"; key: string; pass?: boolean; min?: number; /** score for an A+ */ aplus?: number }
  | { k: "collect"; n: number }
  | { k: "decorate"; n: number }
  | { k: "talk"; npc: string; at: Place; lines: string[]; choice?: ChoiceDef }
  | { k: "event"; id: "trivia" | "snowball" | "free_food" | "tourist" | "dragon" }
  | { k: "time"; from: number; to: number; at?: Place }
  | { k: "choice"; choice: ChoiceDef }
  | { k: "dorm" }
  | { k: "move"; campus: "West" | "Collegetown" | "Any" }
  | { k: "any"; of: Obj[] }
  | { k: "reqs" }
  | { k: "ceremony" }
  /** a Story Mode orientation step (tutorial.ts) checked by the engine's tutorial; `via` = where it points (Travel) */
  | { k: "tut"; id: TutId; via?: Obj }
) & {
  /** HUD text */ t: string;
  /**
   * Why a step with no minigame, choice or reward still earns its place: a short story reveal (a real Cornell fact told
   * well, a funny or surprising payoff). scripts/qa/story_balance.mjs caps these per year and fails on unflagged filler.
   */
  reveal?: string;
};

/** A course on the semester's schedule. `q` ties its grade to a required quest (graded by that quest's play objective). */
export interface Course { code: string; title: string; cr: number; q?: string; college?: College[] }
export type Req = "swim" | "pe" | "fws" | "capstone";

export interface Quest {
  id: string;
  title: string;
  /** cast id (cast.ts) of the sender */
  from: string;
  /** the text that opens the quest */
  sms: string;
  objs: Obj[];
  reward: { pts: number; track: Track; bux: number; /** decor ids (shared/decor.ts) */ gift?: string[] };
  req?: Req;
  /** variant filter: only shown when your choices match */
  only?: { college?: College[]; club?: Club[]; mate?: Mate[]; /** branch variant: shown only on these branches */ branch?: Partial<Record<BranchKey, string[]>> };
  /** yearbook: completing it takes a memory photo with this caption (yearbook.ts) */
  photo?: string;
  /** senior "last walk": completing it plays a montage of places you visited (engine.lastWalk) */
  walk?: boolean;
  /** text after completion (inbox + toast) */
  done?: string;
}

export interface Chapter {
  id: string;
  year: 1 | 2 | 3 | 4 | 5;
  term: "Fall" | "Spring" | "Commencement";
  title: string;
  dek: string;
  /** 15 credits a semester (8 × 15 = 120) */
  courses: Course[];
  quests: Quest[];
  sides: Quest[];
}

export const YEAR_NAME = ["", "Freshman", "Sophomore", "Junior", "Senior", "Senior"] as const;
