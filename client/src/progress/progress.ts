/**
 * Player progression (docs/SPECS.md §4 Missions, §5 Rank). Local-first (localStorage); mirrors to the server
 * profile once Supabase is live. Pure logic + small events; the HUD/Phone render it.
 */
// free-roam ranks are neutral on purpose: class years (Freshman…Senior, Alum) belong to Story Mode (story/lock.ts)
export const RANKS = ["Visitor", "Explorer", "Regular", "Local", "Insider", "Icon", "Legend"] as const;
export type Rank = (typeof RANKS)[number];

export interface Stats {
  lifetimeBux: number;
  activities: Record<string, { plays: number; best: number; passed: boolean }>;
  visited: string[]; // facility codes entered
  collect: number; // collectibles found
  missions: Record<string, number>; // mission id -> completed step count
}

const KEY = "gt_progress_v1";
const blank = (): Stats => ({ lifetimeBux: 0, activities: {}, visited: [], collect: 0, missions: {} });

export function rankOf(s: Stats): { rank: Rank; index: number; next: Rank | null; progress: number } {
  // points: Bux earned + 120 per distinct activity + 15 per building visited + 20 per collectible
  const pts = s.lifetimeBux + 120 * Object.keys(s.activities).length + 15 * s.visited.length + 20 * s.collect;
  const T = [0, 150, 600, 1500, 3200, 6000, 10000];
  let i = 0; while (i + 1 < T.length && pts >= T[i + 1]) i++;
  const next = i + 1 < T.length ? RANKS[i + 1] : null;
  return { rank: RANKS[i], index: i, next, progress: next ? (pts - T[i]) / (T[i + 1] - T[i]) : 1 };
}

// ───────────────────── Missions ─────────────────────
export type Goal =
  | { kind: "enter"; fac: string[] } // enter any of these buildings
  | { kind: "activity"; key: string; pass?: boolean } // finish (and optionally pass) an activity
  | { kind: "near"; x: number; z: number; r: number } // reach a place
  | { kind: "collect"; n: number } // find n collectibles total
  | { kind: "dorm" }; // choose a home dorm (move in: SPECS §10)

export interface Step { text: string; from: string; sms: string; goal: Goal; reward: number; where?: { x: number; z: number } }
export interface Mission { id: string; title: string; steps: Step[]; available?: (d: Date) => boolean }

/** Open-campus goals for free roam. Senders are neutral campus voices (never Story Mode's cast, never "you, a
 *  first-year"); ids, step order, goals and rewards match supabase/migrations 0002/0007/0008 (claim_mission_step). */
import { isDragonWeek, dragonForce } from "../events/dragon_calendar";
export const MISSIONS: Mission[] = [
  {
    id: "first_week", title: "Open Campus",
    steps: [
      { from: "Campus Guide", sms: "Pick a home base. North Campus (Balch, Donlon, Dickson…) is past the Thurston Ave bridge 🌉; West Campus (the Gothics and the Houses) is down the slope. Walk into a residence hall and claim a room to decorate.", text: "Choose a home dorm (North or West)", goal: { kind: "dorm" }, reward: 30, where: { x: 450, z: -900 } },
      { from: "Campus Guide", sms: "Day Hall, by Ho Plaza, is Cornell's administration building. Step inside.", text: "Go into Day Hall", goal: { kind: "enter", fac: ["2026"] }, reward: 30 },
      { from: "Campus Guide", sms: "Try the Swim Test at Helen Newman Hall: jump in at the deep end, tread water, then swim to the wall and back.", text: "Pass the Swim Test", goal: { kind: "activity", key: "swim_test", pass: true }, reward: 80 },
      { from: "Campus Guide", sms: "Barton Hall is the huge old drill hall on central campus. Find the way in.", text: "Get to Barton Hall", goal: { kind: "enter", fac: ["1001"] }, reward: 50 },
      { from: "Campus Guide", sms: "Climb McGraw Tower and play a tune on the Cornell Chimes 🔔", text: "Play the Chimes", goal: { kind: "activity", key: "chimes" }, reward: 100 },
    ],
  },
  {
    id: "explorer", title: "Campus Explorer",
    steps: [
      { from: "Campus Tours", sms: "Want the real tour? Start at the Arts Quad — find Ezra Cornell's statue.", text: "Visit Ezra Cornell's statue", goal: { kind: "near", x: -102, z: -227, r: 10 }, reward: 20 },
      { from: "Campus Tours", sms: "Now walk to the A.D. White statue facing him across the Quad.", text: "Visit the A.D. White statue", goal: { kind: "near", x: 12.6, z: -230.6, r: 10 }, reward: 20 },
      { from: "Campus Tours", sms: "Climb McGraw Tower — all 161 steps.", text: "Enter McGraw Tower", goal: { kind: "enter", fac: ["2010T"] }, reward: 40 },
      { from: "Campus Tours", sms: "Cross the Fall Creek suspension bridge and look down into the gorge.", text: "Cross the suspension bridge", goal: { kind: "near", x: -162, z: -564, r: 12 }, reward: 40 },
      { from: "Campus Tours", sms: "Find 5 lost student IDs around campus and turn them in.", text: "Find 5 lost IDs", goal: { kind: "collect", n: 5 }, reward: 60 },
    ],
  },
  {
    id: "game_day", title: "Big Red Game Day",
    steps: [
      { from: "Big Red Athletics", sms: "Game day! Get to Lynah Rink early, the stands fill up fast 🏒", text: "Go into Lynah Rink", goal: { kind: "enter", fac: ["2613"] }, reward: 30 },
      { from: "Big Red Athletics", sms: "Warm-ups are on. Take some shots: can you score 3?", text: "Score 3+ in the Lynah Shootout", goal: { kind: "activity", key: "lynah_shootout", pass: true }, reward: 80 },
      { from: "Big Red Athletics", sms: "Harvard's in town 🐟 Join the fish toss (rubber fish only).", text: "Play Fish Toss", goal: { kind: "activity", key: "fish_toss" }, reward: 60 },
      { from: "Big Red Athletics", sms: "Football's at Schoellkopf next. Check the wind and hit 6 of 10.", text: "Make 6 of 10 field goals at Schoellkopf", goal: { kind: "activity", key: "field_goal", pass: true }, reward: 80 },
      { from: "Big Red Athletics", sms: "Big Red wins! Celebrate with a scoop at the Cornell Dairy Bar.", text: "Scoop at the Dairy Bar", goal: { kind: "activity", key: "dairy_scoop" }, reward: 60 },
    ],
  },
  {
    // Cornell's finals fall in early–mid December and mid May; gate loosely so the chain is there all exam season
    id: "finals_week", title: "Finals Week", available: (d) => { const m = d.getMonth(), day = d.getDate(); return (m === 11 && day >= 3 && day <= 21) || (m === 4 && day >= 5 && day <= 22); },
    steps: [
      { from: "Cornell Library", sms: "Exam season 📚 Olin Library is open late. Find a carrel.", text: "Go into Olin Library", goal: { kind: "enter", fac: ["2047"] }, reward: 30 },
      { from: "Cornell Library", sms: "We're short-staffed at the desk. Can you reshelve a cart? Call numbers, in order.", text: "Pass a Library Shelver shift", goal: { kind: "activity", key: "shelver", pass: true }, reward: 70 },
      { from: "Campus Guide", sms: "A practice exam is running in Barton Hall. Test yourself.", text: "Pass The Prelim", goal: { kind: "activity", key: "prelim", pass: true }, reward: 90 },
      { from: "Campus Dining", sms: "Study break: the Morrison stir-fry station needs a hand on the wok.", text: "Work a Stir-Fry shift", goal: { kind: "activity", key: "stir_fry" }, reward: 60 },
      { from: "Fuertes Observatory", sms: "Clear skies tonight ✨ Come stargaze from Fuertes Observatory on North Campus.", text: "Stargaze at Fuertes", goal: { kind: "activity", key: "stargazing" }, reward: 80 },
    ],
  },
  {
    id: "dragon_day", title: "Dragon Day Week", available: (d) => isDragonWeek(d) || dragonForce() !== null,
    steps: [
      { from: "Rand Hall build crew", sms: "The dragon is going up in Rand this week. Grab a hammer and build a segment!", text: "Build a dragon segment", goal: { kind: "activity", key: "dragon_build" }, reward: 60 },
      { from: "Rand Hall build crew", sms: "Parade at 1 PM, it goes right across the Arts Quad. Get a good spot by Goldwin Smith.", text: "Watch from the Arts Quad", goal: { kind: "near", x: -35, z: -260, r: 30 }, reward: 40 },
    ],
  },
];

export class Progress {
  s: Stats;
  onChange?: () => void;
  constructor() {
    try { this.s = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { this.s = blank(); }
  }
  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch { /* ignore */ } this.onChange?.(); }

  get rank() { return rankOf(this.s); }

  /** Current step of each active mission (null if done). */
  current(): { m: Mission; step: Step; index: number }[] {
    return MISSIONS.filter((m) => !m.available || m.available(new Date())).map((m) => {
      const i = this.s.missions[m.id] ?? 0; return i < m.steps.length ? { m, step: m.steps[i], index: i } : null;
    }).filter(Boolean) as { m: Mission; step: Step; index: number }[];
  }

  /** Signed in: the server already has this mission further along (another device). Moves forward only, no pay. */
  advanceTo(id: string, step: number) { if (step > (this.s.missions[id] ?? 0)) { this.s.missions[id] = step; this.save(); } }

  /** Report something that happened; returns completed steps (for toasts/payouts) and a rank-up if any. */
  report(ev: { enter?: string; activity?: { key: string; passed: boolean; score: number }; at?: { x: number; z: number }; bux?: number; collected?: number; dorm?: boolean }) {
    const before = this.rank.index;
    if (ev.bux) this.s.lifetimeBux += ev.bux;
    if (ev.enter && !this.s.visited.includes(ev.enter)) this.s.visited.push(ev.enter);
    if (ev.collected) this.s.collect = ev.collected;
    if (ev.activity) {
      const a = (this.s.activities[ev.activity.key] ??= { plays: 0, best: 0, passed: false });
      a.plays++; a.best = Math.max(a.best, ev.activity.score); a.passed ||= ev.activity.passed;
    }
    const done: { m: Mission; step: Step; last: boolean }[] = [];
    for (const { m, step, index } of this.current()) {
      const g = step.goal;
      const hit = (g.kind === "enter" && ev.enter && g.fac.includes(ev.enter))
        || (g.kind === "activity" && ev.activity?.key === g.key && (!g.pass || ev.activity.passed))
        || (g.kind === "near" && ev.at && Math.hypot(ev.at.x - g.x, ev.at.z - g.z) < g.r)
        || (g.kind === "collect" && this.s.collect >= g.n)
        || (g.kind === "dorm" && !!ev.dorm);
      if (hit) { this.s.missions[m.id] = index + 1; this.s.lifetimeBux += step.reward; done.push({ m, step, last: index + 1 === m.steps.length }); }
    }
    const after = this.rank.index;
    if (done.length || ev.activity || ev.enter || ev.bux || ev.collected || ev.dorm) this.save();
    return { done, rankUp: after > before ? this.rank.rank : null };
  }
}
