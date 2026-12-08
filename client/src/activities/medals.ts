/**
 * Medals (docs/GAME-IMPROVEMENT-PLAN.md A13, mastery curve): bronze / silver / gold per minigame, shown on the results
 * card with what the next one needs. Thresholds are fractions of the score where the game's payout tops out
 * (wallet.ts PAYOUT cap, never above the activity's maxScore): a first pass, to tune from real score data.
 * Kept on this device (gt_medals: key → 1 bronze, 2 silver, 3 gold); no server or DB change. Timed games
 * (lower is better: the Waterfall Run) have no medals yet.
 */
import type { Activity } from "./types";
import { ruleFor } from "./wallet";

export const MEDALS = [
  { id: 1, name: "Bronze", frac: 0.3 },
  { id: 2, name: "Silver", frac: 0.55 },
  { id: 3, name: "Gold", frac: 0.8 },
] as const;
export type MedalId = 0 | 1 | 2 | 3;
const KEY = "gt_medals";

/** The score for each medal in this game, or null when it has none (time-based, flat payout). */
export function medalScores(a: Pick<Activity, "key" | "maxScore" | "higherIsBetter">): [number, number, number] | null {
  const r = ruleFor(a.key);
  if (!a.higherIsBetter || r.perPoint <= 0) return null;
  const top = Math.min(a.maxScore, Math.ceil((r.cap - r.base) / r.perPoint));
  if (!(top > 0)) return null;
  // small counts (10 kicks) round up to whole units; big scores to a tidy step
  const step = top <= 20 ? 1 : top <= 1500 ? 10 : 50;
  return MEDALS.map((m) => Math.max(1, Math.ceil((top * m.frac) / step) * step)) as [number, number, number];
}
export function medalFor(a: Pick<Activity, "key" | "maxScore" | "higherIsBetter">, score: number): MedalId {
  const s = medalScores(a); if (!s) return 0;
  return (score >= s[2] ? 3 : score >= s[1] ? 2 : score >= s[0] ? 1 : 0);
}

function readAll(): Record<string, number> { try { return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; } }
/** Best medal held in this game (this device). */
export const medalHeld = (key: string): MedalId => (Math.max(0, Math.min(3, Number(readAll()[key]) || 0)) as MedalId);
/** Record a counted run; returns the medal it earned, the best held before, and whether it's a new medal. */
export function awardMedal(a: Pick<Activity, "key" | "maxScore" | "higherIsBetter">, score: number) {
  const got = medalFor(a, score), before = medalHeld(a.key);
  if (got > before) { const all = readAll(); all[a.key] = got; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode */ } }
  return { got, before, held: (got > before ? got : before) as MedalId, upgraded: got > before };
}
/** "Silver at 550 points" for the medal after `held`, or null at gold. */
export function nextMedal(a: Pick<Activity, "key" | "maxScore" | "higherIsBetter">, held: MedalId): { name: string; score: number } | null {
  const s = medalScores(a); if (!s || held >= 3) return null;
  const i = held as 0 | 1 | 2;
  return { name: MEDALS[i].name, score: s[i] };
}
export const medalName = (m: MedalId) => (m ? MEDALS[m - 1].name : "");
