/**
 * Story Mode data model (docs/STORY.md §7). Chapters (semesters) hold required quests (in order) and side quests;
 * quests hold objectives evaluated by the engine (engine.ts). Pure data: no three.js, no DOM.
 */

export type Track = "acad" | "social" | "ath" | "explore" | "dorm";
export const TRACKS: { id: Track; label: string }[] = [
  { id: "acad", label: "Academics" }, { id: "social", label: "Social" }, { id: "ath", label: "Athletics" },
  { id: "explore", label: "Exploration" }, { id: "dorm", label: "Dorm life" },
];

export type College = "eng" | "arts" | "hotel" | "cals";
export const COLLEGES: { id: College; name: string; short: string; blurb: string }[] = [
  { id: "eng", name: "College of Engineering", short: "Engineering", blurb: "Duffield all-nighters, Carpenter Hall, and prelims that test what you didn't know you didn't know." },
  { id: "arts", name: "College of Arts & Sciences", short: "Arts & Sciences", blurb: "Goldwin Smith, Klarman's atrium and the Uris Library stacks. Read everything." },
  { id: "hotel", name: "School of Hotel Administration", short: "Hotel", blurb: "Statler Hall, real kitchens, and a student-run hotel weekend you'll never forget." },
  { id: "cals", name: "College of Agriculture & Life Sciences", short: "CALS", blurb: "Mann Library, the Dairy, the Botanic Gardens. Science you can taste." },
];

export type Club = "outing" | "chimes" | "pep" | "astro" | "culinary";
export const CLUBS: { id: Club; name: string; blurb: string }[] = [
  { id: "outing", name: "Outing Club", blurb: "Gorge trails, Beebe Lake, and Outdoor Ed hikes that count as PE." },
  { id: "chimes", name: "Chimes crew", blurb: "Learn the levers up McGraw Tower's 161 steps." },
  { id: "pep", name: "Pep band", blurb: "Lynah's loudest corner. Rubber fish provided." },
  { id: "astro", name: "Astronomy society", blurb: "Clear nights at Fuertes Observatory." },
  { id: "culinary", name: "Culinary society", blurb: "Morrison's woks and Statler's kitchens." },
];

/** A spot on campus: a facility code (its main entrance), explicit x/z, or your home dorm. */
export type Place = { fac: string; r?: number } | { x: number; z: number; r?: number; name: string } | "home";

export interface ChoiceOpt { id: string; label: string; blurb?: string; /** points for this pick */ pts?: number; track?: Track; reply?: string }
export interface ChoiceDef { id: string; title: string; prompt: string; options: ChoiceOpt[] }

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
) & { /** HUD text */ t: string };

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
  only?: { college?: College[]; club?: Club[] };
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
