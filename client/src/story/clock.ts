/**
 * The story clock (docs/STORY.md §13). Story Mode runs on the academic calendar, not on Ithaca's real clock: each
 * semester maps to real dates (fall: late August → mid December; spring: late January → mid May; Commencement in
 * late May), every required quest has a date on it (Convocation in late August, Dragon Day the Friday before spring
 * break, Slope Day in early May, finals in December/May) and every objective a time of day (morning class, afternoon
 * game, 7:30 PM prelim, night at Fuertes). Between objectives the clock time-lapses forward; while you play it runs a
 * gentle day cycle (1 game hour ≈ 2 real minutes). Pure logic + a small animator; no DOM / three.js.
 */
import type { Obj, Quest } from "./types";
import { dragonDate } from "../events/dragon_calendar";

/** Calendar day (month 1-based) of each required quest slot, by base id. */
const AT: Record<string, [number, number] | "dragon" | "slope" | "commencement"> = {
  // Freshman fall — move-in weekend, Convocation, the first prelim, the writing seminar, the Chimes before Thanksgiving
  y1f_movein: [8, 22], y1f_unpack: [8, 22], y1f_floor: [8, 23], y1f_convo: [8, 24], y1f_swim: [8, 28],
  y1f_prelim: [9, 24], y1f_fws: [10, 15], y1f_chimes: [11, 13],
  // Freshman spring — snow on the slope, the Harvard game, Dragon Day, finals, housing assignments
  y1s_snow: [1, 27], y1s_pe1: [2, 3], y1s_course: [2, 12], y1s_fws2: [2, 19], y1s_harvard: [2, 27], y1s_roomie: [3, 11],
  y1s_dragon: "dragon", y1s_finals: [5, 12], y1s_housing: [5, 14],
  // Sophomore fall
  y2f_move: [8, 24], y2f_clubfest: [9, 3], y2f_club: [9, 19], y2f_homecoming: [9, 27], y2f_course: [10, 15], y2f_prelim: [11, 5], y2f_house: [11, 19],
  // Sophomore spring
  y2s_declare: [1, 28], y2s_pe2: [2, 10], y2s_shelver: [2, 24], y2s_course: [3, 10], y2s_gardens: [4, 15], y2s_finals: [5, 13],
  // Junior fall
  y3f_move: [8, 23], y3f_tcat: [9, 2], y3f_tour: [9, 16], y3f_club: [10, 2], y3f_course: [10, 22], y3f_harvard: [11, 14],
  // Junior spring
  y3s_fair: [2, 4], y3s_research: [2, 25], y3s_dragon: "dragon", y3s_warm: [4, 16], y3s_night: [4, 23], y3s_prelim: [5, 1],
  // Senior fall
  y4f_room: [8, 24], y4f_cap: [9, 15], y4f_mentor: [9, 29], y4f_homecoming: [10, 10], y4f_club: [11, 6], y4f_tower: [12, 4],
  // Senior spring — the capstone, the last Dragon Day, Slope Day on the last day of classes, the degree audit
  y4s_cap: [3, 12], y4s_dragon: "dragon", y4s_dairy: [4, 17], y4s_slope: "slope", y4s_clear: [5, 15],
  grad_walk: "commencement",
};
/** Chapter → [start, end] (month 1-based), for slots without an entry and for "chapter done". */
const SPAN: Record<"Fall" | "Spring" | "Commencement", [[number, number], [number, number]]> = {
  Fall: [[8, 22], [12, 15]], Spring: [[1, 21], [5, 16]], Commencement: [[5, 24], [5, 25]],
};

/** Hour (Ithaca) a quest or objective happens at, by base id (otherwise by activity, otherwise a class hour). */
const HOUR: Record<string, number> = {
  y1f_movein: 10, y1f_unpack: 12.5, y1f_floor: 19.5, y1f_convo: 16, y2f_house: 18, y3s_fair: 11, y3s_warm: 14,
  y4f_mentor: 17, y4f_room: 11, "y3f_club.acappella": 20.5, "y4s_cap.bowers": 23, "y4s_s_walk.letter": 19.5, y2f_move: 11, y3f_move: 11, y4s_slope: 13, grad_walk: 10, y2f_clubfest: 13, y4s_clear: 10,
};
const ACT_HOUR: Record<string, number> = {
  prelim: 19.5, stargazing: 21.5, fish_toss: 19, lynah_shootout: 19.5, field_goal: 13.5, chimes: 12, dairy_scoop: 15, stir_fry: 18,
  tour_guide: 11, run_400: 16, shelver: 14, slope_sprint: 14.5, slope_sled: 14.5, dragon_build: 12.5, swim_test: 10, tcat_catch: 8.5,
};
/** A minigame at a different hour in one quest than usual ("<base id>:<activity>"): the slope sprint to an 8 AM final. */
const PLAY_HOUR: Record<string, number> = {
  "y1s_finals:slope_sprint": 7.9, "y2f_course:slope_sprint": 7.9, "y4f_cap:slope_sprint": 7.9,
  "y2f_club.rotc:run_400": 6.5, "y3f_club.hockey:lynah_shootout": 22.5, // dawn PT; the season-ticket camp-out
};
const CLASS_HOURS = [9.1, 10.2, 11.3, 13.2, 14.3, 15.4, 16.1];
const base = (id: string) => id.split(".")[0];
/** Most specific entry for a quest id: "y4s_cap.bowers.intern" → "y4s_cap.bowers" → "y4s_cap" (+ ":" + `suffix`). */
function byId<T>(m: Record<string, T>, id: string, suffix = ""): T | undefined {
  const parts = id.split(".");
  for (let n = parts.length; n > 0; n--) { const v = m[parts.slice(0, n).join(".") + suffix]; if (v != null) return v; }
  return undefined;
}
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

export interface Ymd { y: number; m: number; d: number } // m: 0-based

/** Calendar year a chapter falls in, for a story that started in `startYear` (freshman fall). */
export function chapterYear(startYear: number, year: number, term: "Fall" | "Spring" | "Commencement") {
  return term === "Fall" ? startYear + year - 1 : startYear + year;
}
function lastSundayOfMay(y: number) { const d = new Date(Date.UTC(y, 4, 31)); return 31 - d.getUTCDay(); }
/** Slope Day: the last day of spring classes, early May (here: the first Thursday on or after May 4). */
function slopeDay(y: number) { const d = new Date(Date.UTC(y, 4, 4)); return 4 + ((4 - d.getUTCDay() + 7) % 7); }

export function questDay(q: Quest | null, y: number, term: "Fall" | "Spring" | "Commencement", done = false): Ymd {
  if (!q) { const [m, d] = SPAN[term][done ? 1 : 0]; return { y, m: m - 1, d }; }
  const a = AT[base(q.id)];
  if (a === "dragon") { const s = dragonDate(y); return { y, m: +s.slice(5, 7) - 1, d: +s.slice(8, 10) }; }
  if (a === "slope") return { y, m: 4, d: slopeDay(y) };
  if (a === "commencement") return { y, m: 4, d: lastSundayOfMay(y) };
  const [m, d] = a ?? SPAN[term][0];
  return { y, m: m - 1, d };
}

/** Hour of day for objective `o` of quest `q`: a time gate's window, an activity's usual hour, or a class hour. */
export function objHour(q: Quest | null, o: Obj | null): number {
  if (!q) return 12;
  const leaves = !o ? [] : o.k === "any" ? o.of : [o];
  for (const l of leaves) if (l.k === "time") return (l.from + 0.75) % 24;
  // a quest with a time gate later on keeps the evening for its earlier steps too (no going back to the morning)
  const gate = q.objs.find((x) => x.k === "time"); if (gate?.k === "time" && gate.from >= 17) return gate.from - 1.5;
  for (const l of leaves) if (l.k === "play") { const h = byId(PLAY_HOUR, q.id, `:${l.key}`); if (h != null) return h; }
  for (const l of leaves) if (l.k === "play" && ACT_HOUR[l.key] != null) return ACT_HOUR[l.key];
  { const h = byId(HOUR, q.id); if (h != null) return h; }
  return CLASS_HOURS[hash(q.id) % CLASS_HOURS.length];
}

const HOUR_FMT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hourCycle: "h23" });
const PARTS_FMT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23", weekday: "short" });
/** The instant of Ithaca local wall time y-m-d h (DST aware). */
export function ithacaInstant(y: number, m: number, d: number, h: number): Date {
  const guess = Date.UTC(y, m, d) + (h + 5) * 36e5; // EST
  const nyH = +HOUR_FMT.format(new Date(guess));
  const off = (((nyH - Math.floor(h)) % 24) + 24) % 24; // 1 during daylight time
  return new Date(guess - (off === 1 ? 36e5 : 0));
}
/** Ithaca calendar parts of an instant. */
export function ithacaParts(t: Date) {
  const p = PARTS_FMT.formatToParts(t);
  const g = (k: string) => p.find((x) => x.type === k)?.value ?? "0";
  return { y: +g("year"), m: +g("month") - 1, d: +g("day"), h: +g("hour") + +g("minute") / 60, wd: g("weekday") };
}

const RATE = 30; // game seconds per real second while playing (1 game hour ≈ 2 real minutes)
const DRIFT_MAX = 5 * 36e5; // the day cycle drifts at most 5 h past the objective's hour, then holds
export class StoryClock {
  private target = 0;
  private drift = 0;
  private anim: { from: number; to: number; t0: number; dur: number } | null = null;
  key = "";

  /** Point the clock at `t`; time-lapses forward over a couple of seconds (hours only when the day changes). */
  set(t: Date, instant = false) {
    const to = +t, from = this.now().getTime();
    this.drift = 0; this.target = to;
    if (instant || !from || Math.abs(to - from) < 60e3) { this.anim = null; return; }
    const fwd = (((to - from) % 864e5) + 864e5) % 864e5; // forward hours-of-day only: no spinning through days
    if (fwd < 60e3) { this.anim = null; return; }
    this.anim = { from: to - fwd, to, t0: performance.now(), dur: Math.min(3, 0.6 + (fwd / 36e5) * 0.25) * 1000 };
  }
  tick(dt: number, playing: boolean) {
    if (this.anim) { if (performance.now() - this.anim.t0 >= this.anim.dur) this.anim = null; return; }
    if (playing) this.drift = Math.min(DRIFT_MAX, this.drift + dt * RATE * 1000);
  }
  now(): Date {
    if (this.anim) { const k = Math.min(1, (performance.now() - this.anim.t0) / this.anim.dur), e = k * k * (3 - 2 * k); return new Date(this.anim.from + (this.anim.to - this.anim.from) * e); }
    return new Date(this.target + this.drift);
  }
  get animating() { return !!this.anim; }
}
