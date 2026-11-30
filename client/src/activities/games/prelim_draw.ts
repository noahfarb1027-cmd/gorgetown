/**
 * The Prelim's question draw (prelim.ts), DOM-free so scripts/qa/prelim_pool.mjs can test it under node.
 */
export interface Q { q: string; options: string[]; answer: number; source: string; cat: string; level?: number; curated?: boolean }
export const PRELIM_N = 12;
const N = PRELIM_N, CURATED = 9;
export const SEEN_KEY = "gt_prelim_seen";
/** No architect / designer / style questions, whatever the bank says (players: "nobody knows these"). */
export const NO_ARCH = /architect|designed|architectural style/i;

/**
 * Twelve questions: 9 hand-written + 3 from the building records, at most 2 per category, never one already asked in
 * this run, and preferring ones not asked in recent runs (localStorage gt_prelim_seen; each pool starts over once used up).
 * Easier ones first, harder ones later.
 */
export function drawPrelim(bank: Q[], rand: () => number, seen: Set<string>): Q[] {
  const ok = bank.filter((q) => !NO_ARCH.test(q.q) && q.options?.length === 4);
  // each pool cycles on its own: once fewer than a run's worth of hand-written (or record) questions are unseen, that
  // pool starts over — so a question comes back only after every other one in its pool has been asked
  const unseen = (cur: boolean) => ok.filter((q) => !!q.curated === cur && !seen.has(q.q)).length;
  const reset = { cur: unseen(true) < CURATED, rec: unseen(false) < N - CURATED };
  for (const q of ok) if (reset[q.curated ? "cur" : "rec"]) seen.delete(q.q); // (mutates `seen`: the caller stores it)
  const fresh = (q: Q) => !seen.has(q.q);
  const pick: Q[] = [], perCat = new Map<string, number>(), names = new Set<string>();
  const take = (want: number, pred: (q: Q) => boolean) => {
    for (const pass of [0, 1, 2]) { // 0: unseen + category cap · 1: unseen · 2: anything left
      const pool = ok.filter((q) => pred(q) && !pick.includes(q) && (pass === 2 || fresh(q)) && (pass > 0 || (perCat.get(q.cat) ?? 0) < 2));
      while (want > 0 && pool.length) {
        const q = pool.splice(Math.floor(rand() * pool.length), 1)[0];
        const about = /(?:in|is|was) (.+?)(?: built)?\?$/.exec(q.q)?.[1]; // record questions: one per building
        if (!q.curated && about && names.has(about)) continue;
        if (about && !q.curated) names.add(about);
        pick.push(q); perCat.set(q.cat, (perCat.get(q.cat) ?? 0) + 1); want--;
      }
      if (!want) break;
    }
  };
  take(CURATED, (q) => !!q.curated);
  take(N - pick.length, (q) => !q.curated);
  take(N - pick.length, () => true);
  const key = new Map(pick.map((q) => [q, (q.level ?? 2) + rand() * 1.2]));
  return pick.sort((a, b) => key.get(a)! - key.get(b)!);
}

