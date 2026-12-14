/**
 * Medals (docs/GAME-IMPROVEMENT-PLAN.md A13, mastery curve): bronze / silver / gold per minigame, shown on the results
 * card with what the next one needs. Thresholds are fractions of the score where the game's payout tops out
 * (wallet.ts PAYOUT cap, never above the activity's maxScore): a first pass, to tune from real score data.
 * Signed in, medals belong to the account: syncMedals() derives them from the account's best server-checked score per
 * game (the 0001 `leaderboard` view: best valid run per player per activity, readable by the player) and merges them
 * into this device's cache (gt_medals: key → 1 bronze, 2 silver, 3 gold), keeping the higher of the two. So a medal
 * earned on one device shows on every device, with no DB change and nothing the client can write. Signed out, medals
 * stay on this device. Timed games (lower is better: the Waterfall Run) have no medals yet.
 */
import type { Activity } from "./types";
import { ruleFor } from "./wallet";
import { supabase } from "../supabase";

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

type MedalAct = Pick<Activity, "key" | "maxScore" | "higherIsBetter">;
let syncing: Promise<number> | null = null, watching = false;
/**
 * Pull the signed-in account's medals (best valid score per game → medal) into this device's cache. Returns how many
 * games gained a medal here; 0 when signed out or offline. Safe to call often (one request in flight).
 */
export function syncMedals(acts: MedalAct[]): Promise<number> {
  if (!supabase) return Promise.resolve(0);
  if (!watching) { watching = true; supabase.auth.onAuthStateChange((e) => { if (e === "SIGNED_IN") void syncMedals(acts); }); }
  return (syncing ??= (async () => {
    try {
      const { data: sess } = await supabase!.auth.getSession(); const uid = sess.session?.user.id; if (!uid) return 0;
      const { data, error } = await supabase!.from("leaderboard").select("activity, score").eq("user_id", uid);
      if (error || !data) return 0;
      const byKey = new Map(acts.map((a) => [a.key, a])), all = readAll(); let n = 0;
      for (const r of data as { activity: string; score: number }[]) {
        const a = byKey.get(r.activity); if (!a) continue;
        const m = medalFor(a, r.score);
        if (m > (Number(all[a.key]) || 0)) { all[a.key] = m; n++; }
      }
      if (n) try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* private mode */ }
      return n;
    } catch { return 0; } finally { syncing = null; }
  })());
}
