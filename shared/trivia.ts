// Cornell Trivia Night (docs/SPECS.md §13): constants shared by the client (UI) and the server (authority).

/** Willard Straight Hall (fac 2020): footprint centroid and the radius (footprint ≈ 45 m + doorway slack) within which
 *  the server accepts a player's recorded position as "in the Straight". While inside an interior the client reports
 *  the doorway it entered by (net.holdAt), which is always just outside the footprint. */
export const TRIVIA_VENUE = { fac: "2020", name: "Willard Straight Hall", x: -124, z: 42, radius: 62 } as const;

export function inTriviaVenue(x: number, z: number) {
  return Math.hypot(x - TRIVIA_VENUE.x, z - TRIVIA_VENUE.z) <= TRIVIA_VENUE.radius;
}

export const TRIVIA = {
  hour: 21, minute: 0, tz: "America/New_York", // nightly start
  lobbyMs: 5 * 60_000, // countdown opens 5 min before
  questions: 10,
  questionMs: 15_000,
  revealMs: 5_000,
  base: 100, // correct answer
  speedBonus: 50, // + up to this much, linear in time left
  pay: [60, 40, 25] as readonly number[], // top 3
  payCorrect: 10, // everyone else with ≥ 1 correct
  presenceMs: 12_000, // a trivia_join keeps you "present" this long (client re-sends every 4 s)
  debugLeadMs: 8_000, // ?trivia=now → round starts within 10 s
} as const;

export interface TriviaRow { id: string; name: string; score: number; correct: number }
export interface TriviaYou { rank: number; score: number; correct: number; gained: number; choice: number | null; right: boolean | null }

/** Server → client on the "trivia" channel. A question never carries its answer; options are shuffled per round. */
export type TriviaMsg =
  | { k: "lobby"; startAt: number; now: number; n: number; debug: boolean }
  | { k: "q"; i: number; n: number; q: string; options: string[]; cat: string; endsAt: number; now: number; ms: number; dur: number }
  | { k: "ack"; i: number; choice: number }
  | { k: "reveal"; i: number; n: number; answer: number; source: string; board: TriviaRow[]; you: TriviaYou | null; players: number; nextAt: number; now: number }
  | { k: "end"; board: TriviaRow[]; you: TriviaYou | null; players: number; nextStart: number }
  | { k: "live"; i: number; n: number } // to spectators (not in the Straight)
  | { k: "status"; phase: "idle" | "lobby" | "live"; startAt: number; now: number; present: boolean }
  | { k: "pay"; bux: number; guest: boolean; place: number }
  | { k: "reject"; reason: "where" | "closed" | "dup" | "late" | "bad" | "debug" };

/** Client → server. */
export interface TriviaAnswerMsg { i: number; choice: number }
/** Debug only (TRIVIA_DEBUG=1 or NODE_ENV !== "production"): start a round soon, optionally with short timings for QA. */
export interface TriviaDebugMsg { n?: number; questionMs?: number; revealMs?: number; leadMs?: number }

/** Next nightly start (epoch ms) at TRIVIA.hour:minute America/New_York on or after `from`. DST-safe. */
export function nextTriviaStart(from = Date.now()): number {
  const day = 86_400_000;
  for (let d = -1; d <= 2; d++) {
    const t = nyWallToEpoch(new Date(from + d * day), TRIVIA.hour, TRIVIA.minute);
    if (t >= from) return t;
  }
  return from + day;
}

/** "YYYY-MM-DD" of the NY calendar date for epoch ms t. */
export function nyDate(t: number): string {
  const p = nyParts(new Date(t));
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

function nyParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: TRIVIA.tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
  const o: Record<string, number> = {};
  for (const x of f.formatToParts(d)) if (x.type !== "literal") o[x.type] = Number(x.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}

/** Epoch ms of hh:mm NY wall time on the NY date containing `d`. */
function nyWallToEpoch(d: Date, hh: number, mm: number) {
  const p = nyParts(d);
  const guess = Date.UTC(p.y, p.m - 1, p.d, hh, mm);
  // offset = NY wall clock − UTC at that instant (−4 h or −5 h); iterate once for DST edges
  let t = guess;
  for (let k = 0; k < 2; k++) {
    const q = nyParts(new Date(t));
    const wall = Date.UTC(q.y, q.m - 1, q.d, q.h, q.mi, q.s);
    t = guess - (wall - t);
  }
  return t;
}
