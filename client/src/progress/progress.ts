/**
 * Player progression (docs/SPECS.md §4 Missions, §5 Rank). Local-first (localStorage); mirrors to the server
 * profile once Supabase is live. Pure logic + small events; the HUD/Phone render it.
 */
export const RANKS = ["Prefrosh", "Freshman", "Sophomore", "Junior", "Senior", "Alum", "Legend"] as const;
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

/** First Week — the tutorial chain. Characters are invented archetypes, never real people. */
import { isDragonWeek, dragonForce } from "../events/dragon_calendar";
export const MISSIONS: Mission[] = [
  {
    id: "first_week", title: "First Week",
    steps: [
      { from: "Maya (your RA)", sms: "Welcome to campus!! First things first — find your dorm. North Campus (Balch, Donlon, Dickson, Morrison…) is past the Thurston Ave bridge 🌉, West Campus (the Gothics + the Houses) is down the slope. Walk into a residence hall and move in.", text: "Find your dorm (choose North or West)", goal: { kind: "dorm" }, reward: 30, where: { x: 450, z: -900 } },
      { from: "Maya (your RA)", sms: "Ok you'll need your student ID. The card office is in Day Hall, by Ho Plaza.", text: "Go into Day Hall", goal: { kind: "enter", fac: ["2026"] }, reward: 30 },
      { from: "Jordan (pre-med, 3 alarms set)", sms: "did u do the swim test yet?? you literally can't graduate without it. Helen Newman, go", text: "Pass the Swim Test", goal: { kind: "activity", key: "swim_test", pass: true }, reward: 80 },
      { from: "Sam (Engineering, hasn't slept)", sms: "prelim moved to Barton. 10 min. RUN", text: "Get to Barton Hall", goal: { kind: "enter", fac: ["1001"] }, reward: 50 },
      { from: "Priya (Hotelie)", sms: "You survived week one 🎉 Go up McGraw Tower — the chimesmasters let first-years ring a tune.", text: "Play the Chimes", goal: { kind: "activity", key: "chimes" }, reward: 100 },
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
      { from: "Dev (hockey superfan)", sms: "GAME DAY. Get to Lynah early, the student section fills up fast 🏒", text: "Go into Lynah Rink", goal: { kind: "enter", fac: ["2613"] }, reward: 30 },
      { from: "Dev (hockey superfan)", sms: "Warm-up's on. Take some shots, show me you can score.", text: "Score 3+ in the Lynah Shootout", goal: { kind: "activity", key: "lynah_shootout", pass: true }, reward: 80 },
      { from: "Dev (hockey superfan)", sms: "Harvard's in town 🐟 You know what to do (rubber fish only).", text: "Play Fish Toss", goal: { kind: "activity", key: "fish_toss" }, reward: 60 },
      { from: "Coach's group chat", sms: "Football's at Schoellkopf next. Check the wind and hit 6 of 10.", text: "Make 6 of 10 field goals at Schoellkopf", goal: { kind: "activity", key: "field_goal", pass: true }, reward: 80 },
      { from: "Dev (hockey superfan)", sms: "We won!! Cornell Dairy Bar to celebrate, my treat (not really)", text: "Scoop at the Dairy Bar", goal: { kind: "activity", key: "dairy_scoop" }, reward: 60 },
    ],
  },
  {
    // Cornell's finals fall in early–mid December and mid May; gate loosely so the chain is there all exam season
    id: "finals_week", title: "Finals Week", available: (d) => { const m = d.getMonth(), day = d.getDate(); return (m === 11 && day >= 3 && day <= 21) || (m === 4 && day >= 5 && day <= 22); },
    steps: [
      { from: "Jordan (pre-med, 3 alarms set)", sms: "finals szn 😩 Olin is the move, I saved you a carrel (I did not)", text: "Go into Olin Library", goal: { kind: "enter", fac: ["2047"] }, reward: 30 },
      { from: "Library student job", sms: "We're short-staffed at the desk. Can you reshelve a cart? Call numbers, in order.", text: "Pass a Library Shelver shift", goal: { kind: "activity", key: "shelver", pass: true }, reward: 70 },
      { from: "Sam (Engineering, hasn't slept)", sms: "practice exam in Barton, it's the real format. go go go", text: "Pass The Prelim", goal: { kind: "activity", key: "prelim", pass: true }, reward: 90 },
      { from: "Priya (Hotelie)", sms: "Study break. Morrison stir-fry station, now. You need real food.", text: "Work a Stir-Fry shift", goal: { kind: "activity", key: "stir_fry" }, reward: 60 },
      { from: "Maya (your RA)", sms: "Last exam done?! Go look at the stars from Fuertes, you earned it ✨", text: "Stargaze at Fuertes", goal: { kind: "activity", key: "stargazing" }, reward: 80 },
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
