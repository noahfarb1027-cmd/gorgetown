/**
 * Story save state + scoring (docs/STORY.md §2, §8). localStorage "gt_story_v1". Pure logic, no DOM.
 */
import type { BranchKey, Chapter, Club, College, Course, Mate, Obj, Quest, Track } from "./types";
import { TRACKS } from "./types";
import { CHAPTERS, QUEST_BY_ID } from "./quests";
import { TUT_QUEST, tutMigrate } from "./quests/tutorial";
import { seedFrom } from "./reach";

const KEY = "gt_story_v1";
export const GRAD_POINTS = 6400;
export const HONORS: [number, string][] = [[9100, "summa cum laude"], [8500, "magna cum laude"], [7900, "cum laude"]];

export interface Grade { tries: number; best: number; passed: boolean; aplus?: number }
export interface Msg { from: string; text: string; at: number; ch: number }
export interface Transcript { ch: number; courses: { code: string; title: string; cr: number; grade: string }[]; gpa: number | null; credits: number; pts: Record<Track, number>; at: number }
export interface Prog { o: number; base?: number; t?: number }

export interface Save {
  v: 1;
  mode: "story" | "free" | null;
  /** current chapter index */
  ch: number;
  /** chapter title card shown for `ch` */
  chShown: number;
  /** onboarding cinematic played */
  intro: boolean;
  done: Record<string, number>;
  prog: Record<string, Prog>;
  /** quest ids whose opening text has been delivered */
  sent: Record<string, 1>;
  choices: Record<string, string>;
  grades: Record<string, Grade>;
  pts: Record<Track, number>;
  /** "<ch>:<activity>" → bonus count */
  plays: Record<string, number>;
  inbox: Msg[];
  dorms: string[];
  transcripts: Transcript[];
  tracked: string | null;
  /** quest ids claimed on the server */
  claimed: Record<string, 1>;
  startedAt: number;
  gradAt: number | null;
  gradScore: number | null;
  /** random campus encounters opened (encounters.ts): quest id → chapter it opened in */
  enc: Record<string, number>;
  /** places you went for quests (the senior "last walk" montage): name, x/z, chapter, quest title */
  seen: { n: string; x: number; z: number; ch: number; q: string }[];
  /** ground you've covered yourself, as 20 m cells (reach.ts): the tracker's Travel only goes where you've been */
  walked: number[];
  /**
   * The guided opening (tutorial.ts): "orient" = the locked orientation steps (controls → waypoint → door + person →
   * travel → first activity; progress in prog[TUT_ID]), "home" = move-in + unpack with the rest still gated,
   * "done" = campus open. Saves from before the tutorial existed load as "done" (never re-locked).
   */
  tut: "orient" | "home" | "done";
  /** orientation was skipped (Skip tutorial) */
  tutSkipped?: boolean;
  /** orientation step layout: 2 = without the Phone / Inbox / map chores (A10); absent = the older 13-step list */
  tutV?: number;
  /** when this save was last written (ms): the newest of this device's and the account's copy wins (account.ts) */
  savedAt?: number;
}

const blankPts = (): Record<Track, number> => ({ acad: 0, social: 0, ath: 0, explore: 0, dorm: 0 });
export const blank = (): Save => ({
  v: 1, mode: null, ch: 0, chShown: -1, intro: false, done: {}, prog: {}, sent: {}, choices: {}, grades: {}, pts: blankPts(), plays: {},
  inbox: [], dorms: [], transcripts: [], tracked: null, claimed: {}, startedAt: Date.now(), gradAt: null, gradScore: null, enc: {}, seen: [], walked: [], tut: tutDoneHere() ? "done" : "orient", tutV: 2,
});
/** Device flag: someone here finished or skipped the orientation once — a new story (Start over) doesn't repeat it. */
const TUT_KEY = "gt_tut_done";
export function tutDoneHere() { try { return !!localStorage.getItem(TUT_KEY); } catch { return false; } }
export function markTutDone() { try { localStorage.setItem(TUT_KEY, "1"); } catch { /* private mode */ } }

export function load(): Save {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && v.v === 1) {
      const b = blank(), out: Save = { ...b, ...v, pts: { ...b.pts, ...(v.pts ?? {}) } };
      // a save from before the orientation existed: anyone already past the intro is never locked again
      if (v.tut !== "orient" && v.tut !== "home" && v.tut !== "done") out.tut = v.intro || Object.keys(v.done ?? {}).length || tutDoneHere() ? "done" : "orient";
      // an orientation saved mid-way under the old step list: map its step index onto the shorter one
      if (v.tutV !== 2) { const p = out.prog[TUT_QUEST.id]; if (p && out.tut === "orient") p.o = tutMigrate(p.o); out.tutV = 2; }
      // a save from before Travel needed a first visit: the quest places it already went to count as reached
      if (!Array.isArray(v.walked)) out.walked = seedFrom(Array.isArray(out.seen) ? out.seen : []);
      return out;
    }
  } catch { /* corrupt → fresh */ }
  return blank();
}
let onSaved: (() => void) | null = null;
/** Story Mode signed in: push each save to the account (account.ts queuePush, throttled). */
export function setOnSaved(f: (() => void) | null) { onSaved = f; }
export function save(s: Save) { s.savedAt = Math.max(Date.now(), (s.savedAt ?? 0) + 1); try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } onSaved?.(); }
export function reset(): Save { const b = blank(); save(b); return b; }

// ── choices ──
export const college = (s: Save) => (s.choices.college as College | undefined) ?? null;
export const club = (s: Save) => (s.choices.club as Club | undefined) ?? null;
/**
 * Which branch of the story you're on (docs/STORY.md §5b), from the choices you made. Saves from before branching
 * land on the original quests: Riley "close" unless you blew off the cereal talk and haven't had the sophomore
 * housemate meeting yet; focus / summer / advice "none" until you choose.
 */
export function branchOf(s: Save, k: BranchKey): string {
  const c = s.choices;
  switch (k) {
    case "riley": if (c.roomie1 !== "avoid" || s.done.y2f_house) return "close"; return c.mend === "apologise" ? "mended" : c.mend === "letgo" ? "apart" : "drift";
    case "focus": return c.focus ?? "none";
    case "summer": return c.summer ?? "none";
    case "advice": return c.advice ?? "none";
  }
}
/** QA (dev.jump / story_guide): set the choices that put you on branch `v`. */
export function setBranch(s: Save, k: BranchKey, v: string) {
  const c = s.choices;
  if (k === "riley") {
    if (v === "close") { if (c.roomie1 === "avoid") c.roomie1 = "kind"; delete c.mend; return; }
    c.roomie1 = "avoid"; delete s.done.y2f_house;
    if (v === "mended") c.mend = "apologise"; else if (v === "apart") c.mend = "letgo"; else delete c.mend;
    return;
  }
  if (v === "none") delete c[k]; else c[k] = v;
}
/** Riley is at Commencement unless you drifted apart and never sent the letter (y4s_s_walk.letter). */
export const rileyAtGrad = (s: Save) => branchOf(s, "riley") === "close" || branchOf(s, "riley") === "mended" || s.choices.letter === "send";
export function matches(q: Quest, s: Save) {
  if (q.only?.college && !q.only.college.includes(college(s) ?? ("" as College))) return false;
  if (q.only?.club && !q.only.club.includes(club(s) ?? ("" as Club))) return false;
  if (q.only?.mate && !q.only.mate.includes((s.choices.mate ?? "") as Mate)) return false;
  if (q.only?.branch) for (const [k, v] of Object.entries(q.only.branch)) if (v && !v.includes(branchOf(s, k as BranchKey))) return false;
  return true;
}
export const chapter = (s: Save): Chapter => CHAPTERS[Math.min(s.ch, CHAPTERS.length - 1)];
export const requiredOf = (c: Chapter, s: Save) => c.quests.filter((q) => matches(q, s));
export const sidesOf = (c: Chapter, s: Save) => c.sides.filter((q) => matches(q, s));
export const coursesOf = (c: Chapter, s: Save) => c.courses.filter((x) => !x.college || x.college.includes(college(s) ?? ("" as College)));

/** Current required quest (null when the chapter is complete). A variant slot is satisfied by any done variant. */
export function currentRequired(s: Save): Quest | null {
  const c = chapter(s);
  for (const q of requiredOf(c, s)) { const base = q.id.split(".")[0]; if (!s.done[q.id] && !c.quests.some((o) => o.id !== q.id && o.id.split(".")[0] === base && s.done[o.id])) return q; }
  return null;
}
/** Quests being evaluated right now: the current required one + every open side quest so far. */
export function available(s: Save): Quest[] {
  if (s.mode !== "story" || s.gradAt) return [];
  if (s.tut === "orient") return [TUT_QUEST]; // the orientation runs alone: no quests, sides or encounters yet
  const out: Quest[] = [];
  const cur = currentRequired(s); if (cur) out.push(cur);
  for (let i = 0; i <= Math.min(s.ch, CHAPTERS.length - 1); i++) for (const q of sidesOf(CHAPTERS[i], s)) if (!s.done[q.id]) out.push(q);
  for (const id of Object.keys(s.enc ?? {})) { const e = QUEST_BY_ID.get(id); if (e && !s.done[id]) out.push(e.q); }
  return out;
}
export const objOf = (q: Quest, s: Save): Obj | null => q.objs[s.prog[q.id]?.o ?? 0] ?? null;

// ── grades ──
const LETTER_PTS: Record<string, number> = { "A+": 4.3, A: 4.0, "A-": 3.7, "B+": 3.3, B: 3.0 };
export function letter(g: Grade | undefined): string {
  if (!g) return "A";
  if (g.aplus && g.best >= g.aplus) return "A+";
  return g.tries <= 1 ? "A" : g.tries === 2 ? "A-" : g.tries === 3 ? "B+" : "B";
}
/**
 * The done quest that satisfies a course's quest id: the id itself, a branch variant of it ("y4s_cap.eng.research"
 * for "y4s_cap.eng"), or for a course without a college any variant of the same slot ("y2f_prelim.scene").
 */
export function doneId(s: Save, id: string): string | null {
  if (s.done[id]) return id;
  const ids = Object.keys(s.done), pre = id + ".";
  const v = ids.find((k) => k.startsWith(pre)); if (v) return v;
  if (!id.includes(".")) return ids.find((k) => k.split(".")[0] === id && QUEST_BY_ID.get(k)?.side === false) ?? null;
  return null;
}
export function courseGrade(x: Course, s: Save): string | null {
  if (!x.q) return "S";
  const d = doneId(s, x.q);
  if (!d) return null;
  return letter(s.grades[d]);
}
export function gpaOf(rows: { cr: number; grade: string }[]): number | null {
  let n = 0, d = 0; for (const r of rows) if (r.grade in LETTER_PTS) { n += LETTER_PTS[r.grade] * r.cr; d += r.cr; }
  return d ? Math.round((n / d) * 100) / 100 : null;
}
export function cumulativeGpa(s: Save): number | null { return gpaOf(s.transcripts.flatMap((t) => t.courses)); }
export function makeTranscript(s: Save, ch: number): Transcript {
  const c = CHAPTERS[ch];
  const courses = coursesOf(c, s).map((x) => ({ code: x.code, title: x.title, cr: x.cr, grade: courseGrade(x, s) ?? "INC" }));
  return { ch, courses, gpa: gpaOf(courses), credits: courses.reduce((a, r) => a + (r.grade === "INC" ? 0 : r.cr), 0), pts: { ...s.pts }, at: Date.now() };
}

// ── requirements ──
export const totalPts = (s: Save) => TRACKS.reduce((a, t) => a + (s.pts[t.id] ?? 0), 0);
export function credits(s: Save) {
  const earned = s.transcripts.reduce((a, t) => a + t.credits, 0);
  const done = new Set(s.transcripts.map((t) => t.ch));
  const pending = !done.has(s.ch) && chapter(s).courses.length ? coursesOf(chapter(s), s).reduce((a, x) => a + x.cr, 0) : 0;
  return { earned, pending };
}
function reqCount(s: Save, r: string) { return Object.keys(s.done).filter((id) => QUEST_BY_ID.get(id)?.q.req === r).length; }
export interface ReqRow { id: string; label: string; ok: boolean; detail: string }
export function requirements(s: Save): ReqRow[] {
  const cr = credits(s), pts = totalPts(s), pe = reqCount(s, "pe"), fws = reqCount(s, "fws");
  const inFinal = s.ch >= CHAPTERS.length - 2; // senior spring: in-progress credits count (degree audit)
  return [
    { id: "swim", label: "Swim Test", ok: reqCount(s, "swim") > 0, detail: "Pass the swim test at Helen Newman Hall." },
    { id: "pe", label: "Physical Education (2)", ok: pe >= 2, detail: `${Math.min(pe, 2)} of 2 PE credits.` },
    { id: "fws", label: "First-Year Writing Seminars (2)", ok: fws >= 2, detail: `${Math.min(fws, 2)} of 2 seminars.` },
    { id: "credits", label: "120 credits", ok: cr.earned + (inFinal ? cr.pending : 0) >= 120, detail: `${cr.earned} earned${cr.pending ? ` · ${cr.pending} in progress` : ""}.` },
    { id: "capstone", label: "College capstone", ok: reqCount(s, "capstone") > 0, detail: "Senior spring, in your college." },
    { id: "points", label: `${GRAD_POINTS.toLocaleString()} Big Red Points`, ok: pts >= GRAD_POINTS, detail: `${pts.toLocaleString()} so far — side quests and activities add more.` },
  ];
}
export const reqsMet = (s: Save) => requirements(s).every((r) => r.ok);
export function gradScore(s: Save) { const g = cumulativeGpa(s) ?? 3.0; return totalPts(s) + Math.round(250 * g); }
export function honors(score: number) { return HONORS.find(([n]) => score >= n)?.[1] ?? null; }
export const classYear = (s: Save) => new Date(s.startedAt).getFullYear() + 4;
