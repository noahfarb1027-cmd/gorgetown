/**
 * Activity economy. Signed in with Supabase → server sessions (start_activity / finish_activity, the server is the
 * judge). Otherwise a LOCAL PREVIEW wallet in localStorage that applies the same rules client-side, clearly labelled
 * as preview Bux. Payout rules mirror public.activities in supabase/migrations/0001_init.sql — keep them in sync.
 */
import { supabase } from "../supabase";
import type { Activity, ActivityResult } from "./types";

export interface PayoutRule { base: number; perPoint: number; cap: number; perHour: number }
/** Mirror of the `activities` seed rows (payout_base, payout_per_point, payout_cap, max_payouts_per_hour). */
export const PAYOUT: Record<string, PayoutRule> = {
  swim_test: { base: 60, perPoint: 0.1, cap: 160, perHour: 6 },
  slope_sprint: { base: 40, perPoint: 0.1, cap: 140, perHour: 8 },
  stir_fry: { base: 50, perPoint: 0.04, cap: 250, perHour: 6 },
  lynah_shootout: { base: 40, perPoint: 12, cap: 160, perHour: 8 },
  chimes: { base: 60, perPoint: 0.03, cap: 220, perHour: 6 },
  slope_sled: { base: 40, perPoint: 0.04, cap: 220, perHour: 8 },
  tcat_catch: { base: 50, perPoint: 0.1, cap: 150, perHour: 8 },
  // supabase/migrations/0002_world.sql
  prelim: { base: 40, perPoint: 0.12, cap: 160, perHour: 6 },
  run_400: { base: 40, perPoint: 0.1, cap: 140, perHour: 8 },
  dairy_scoop: { base: 40, perPoint: 0.05, cap: 190, perHour: 8 },
  fish_toss: { base: 30, perPoint: 0.06, cap: 150, perHour: 8 },
  field_goal: { base: 30, perPoint: 12, cap: 150, perHour: 8 },
  stargazing: { base: 40, perPoint: 0.1, cap: 140, perHour: 6 },
  shelver: { base: 40, perPoint: 0.06, cap: 160, perHour: 8 },
  tour_guide: { base: 60, perPoint: 0.12, cap: 180, perHour: 4 },
  dragon_build: { base: 40, perPoint: 0.1, cap: 140, perHour: 4 }, // 0005_dragon.sql
  // Waterfall Run (activities/waterfall): score = tenths of a second (lower is better), so a flat payout per finish.
  // Not in Supabase yet: proposed rows in docs/WATERFALL_RUN.md (until then every run pays preview Bux).
  waterfall_run_foot: { base: 120, perPoint: 0, cap: 120, perHour: 3 },
  waterfall_run_bike: { base: 80, perPoint: 0, cap: 80, perHour: 3 },
  waterfall_run_gorge: { base: 80, perPoint: 0, cap: 80, perHour: 3 },
  // The Haunted House candle hunt (interiors/rooms/haunted_fx.ts): a flat few Bux per escape, twice an hour at most.
  // Not in Supabase yet (start_activity refuses the key, so every escape pays preview Bux, like the Waterfall Run).
  haunted_house: { base: 30, perPoint: 0, cap: 30, perHour: 2 },
};
const DEFAULT_RULE: PayoutRule = { base: 20, perPoint: 0.05, cap: 60, perHour: 6 };
export const ruleFor = (key: string) => PAYOUT[key] ?? DEFAULT_RULE;
export const payoutFor = (key: string, score: number) => { const r = ruleFor(key); return Math.min(r.cap, r.base + Math.floor(r.perPoint * score)); };
/**
 * Diminishing returns instead of a hard hourly cap (mirror of supabase/migrations/0018_activity_diminishing.sql — keep
 * in sync). `paidThisHour` = paid runs of this activity in the last hour before this one. The first `perHour` runs pay
 * in full; after that each run pays half the one before, down to a floor of 10% of the full payout (at least 5 Bux).
 * A counted run never pays 0, and farming one game earns ~10% of normal play.
 */
export function diminish(full: number, paidThisHour: number, perHour: number): number {
  if (full <= 0) return 0;
  const over = paidThisHour - perHour + 1;
  if (over <= 0) return full;
  const floor = Math.min(full, Math.max(5, Math.round(full * 0.1)));
  return Math.max(floor, Math.round(full * Math.pow(0.5, over)));
}
/** One short line for a reduced payout (results cards). */
export const REDUCED_MSG = "Reduced: you've played this one a lot this hour — full pay again within the hour.";

export interface WalletSession { id: string | null; seed: number; online: boolean; startedAt: number }
export interface Outcome {
  payout: number;
  /** Balance after this run (server balance online; preview balance offline). */
  balance: number | null;
  /** Why the run didn't count: "implausible_time" | "score_ceiling" | "hourly_cap" | "error" | null. */
  rejected: string | null;
  /** 0–100: share of other valid runs this one beat. Online only. */
  rankPct: number | null;
  preview: boolean;
  best: number | null;
  newBest: boolean;
  /** What this run would pay at full rate; payout < full means diminishing returns applied (REDUCED_MSG). */
  full?: number;
}
export interface Leader { name: string; score: number; year?: number | null; me?: boolean }
export interface Standing { best: number | null; leaders: Leader[]; leadersLabel: string; preview: boolean; payoutCap: number }

const LS = "gt.preview.v1";
interface LocalState { bux: number; pays: Record<string, number[]>; runs: Record<string, { s: number; at: number }[]> }
function readLocal(): LocalState {
  try { const v = JSON.parse(localStorage.getItem(LS) ?? ""); if (v && typeof v.bux === "number") return { pays: {}, runs: {}, ...v }; } catch { /* empty */ }
  return { bux: 0, pays: {}, runs: {} };
}
function writeLocal(s: LocalState) { try { localStorage.setItem(LS, JSON.stringify(s)); } catch { /* private mode */ } }

const better = (a: Activity, x: number, y: number) => (a.higherIsBetter ? x > y : x < y);
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export interface Wallet {
  online(): Promise<boolean>;
  /** Preview-wallet balance (offline only). */
  previewBalance(): number;
  standing(a: Activity, myName: string): Promise<Standing>;
  start(a: Activity): Promise<WalletSession>;
  finish(a: Activity, s: WalletSession, r: ActivityResult, durationMs: number): Promise<Outcome>;
  /** Non-activity payout into the LOCAL PREVIEW wallet (gt.preview.v1). Returns the new preview balance.
   *  Signed-in players must be credited server-side (a SECURITY DEFINER rpc), never from the client. */
  creditPreview(amount: number, reason: string): number;
}

export function createWallet(): Wallet {
  let uid: string | null | undefined;
  async function online() {
    if (!supabase) return false;
    if (uid === undefined) {
      try { const { data } = await supabase.auth.getSession(); uid = data.session?.user.id ?? null; } catch { uid = null; }
      supabase.auth.onAuthStateChange((_e, s) => { uid = s?.user.id ?? null; });
    }
    return !!uid;
  }

  function localBest(a: Activity, st = readLocal()) {
    const runs = st.runs[a.key] ?? [];
    return runs.length ? runs.reduce((b, r) => (better(a, r.s, b) ? r.s : b), runs[0].s) : null;
  }

  async function standing(a: Activity, myName: string): Promise<Standing> {
    const cap = ruleFor(a.key).cap;
    if (await online()) {
      try {
        const board = (today: boolean) => {
          let q = supabase!.from("leaderboard").select("display_name, class_year, score, user_id").eq("activity", a.key);
          if (today) q = q.gte("finished_at", new Date(startOfToday()).toISOString());
          return q.order("score", { ascending: !a.higherIsBetter }).limit(5);
        };
        const [mine, today] = await Promise.all([
          supabase!.from("leaderboard").select("score").eq("activity", a.key).eq("user_id", uid!).maybeSingle(),
          board(true),
        ]);
        let rows = today.data ?? [], leadersLabel = "Today's leaders";
        if (!rows.length) { rows = (await board(false)).data ?? []; leadersLabel = "All-time leaders"; }
        const leaders = (rows as { display_name: string; class_year: number | null; score: number; user_id: string }[])
          .map((r) => ({ name: r.display_name, year: r.class_year, score: r.score, me: r.user_id === uid }));
        return { best: (mine.data as { score: number } | null)?.score ?? null, leaders, leadersLabel, preview: false, payoutCap: cap };
      } catch (e) { console.warn("leaderboard", e); return { best: null, leaders: [], leadersLabel: "Today's leaders", preview: false, payoutCap: cap }; }
    }
    const st = readLocal(), runs = [...(st.runs[a.key] ?? [])].filter((r) => r.at >= startOfToday());
    runs.sort((x, y) => (better(a, x.s, y.s) ? -1 : better(a, y.s, x.s) ? 1 : 0));
    return { best: localBest(a, st), leaders: runs.slice(0, 5).map((r) => ({ name: myName, score: r.s, me: true })), leadersLabel: "Today on this device", preview: true, payoutCap: cap };
  }

  async function start(a: Activity): Promise<WalletSession> {
    const startedAt = performance.now();
    if (await online()) {
      try {
        const { data, error } = await supabase!.rpc("start_activity", { p_activity: a.key });
        if (error) throw error;
        const row = (Array.isArray(data) ? data[0] : data) as { session_id: string; seed: number };
        return { id: row.session_id, seed: row.seed, online: true, startedAt };
      } catch (e) { console.warn("start_activity failed; running as preview", e); }
    }
    return { id: null, seed: (Math.random() * 2147483647) | 0, online: false, startedAt };
  }

  async function finish(a: Activity, s: WalletSession, r: ActivityResult, durationMs: number): Promise<Outcome> {
    const score = Math.max(0, Math.round(r.score));
    if (s.online && s.id) {
      try {
        const prev = await supabase!.from("leaderboard").select("score").eq("activity", a.key).eq("user_id", uid!).maybeSingle();
        const { data, error } = await supabase!.rpc("finish_activity", { p_session: s.id, p_score: score, p_duration_ms: Math.round(durationMs) });
        if (error) throw error;
        const row = (Array.isArray(data) ? data[0] : data) as { payout: number; balance: number; rejected: string | null; rank_pct: number | null };
        const before = (prev.data as { score: number } | null)?.score ?? null;
        const ok = !row.rejected;
        const newBest = ok && (before === null || better(a, score, before));
        // a server from before 0018 still answers 0 at its hourly cap
        const rejected = row.rejected ?? (row.payout === 0 ? "hourly_cap" : null);
        return { payout: row.payout, balance: row.balance, rejected, rankPct: row.rank_pct === null ? null : Number(row.rank_pct), preview: false, best: newBest ? score : before, newBest, full: ok ? payoutFor(a.key, score) : 0 };
      } catch (e) {
        console.warn("finish_activity failed", e);
        return { payout: 0, balance: null, rejected: "error", rankPct: null, preview: false, best: null, newBest: false };
      }
    }
    // ── local preview: same rules as finish_activity ──
    const st = readLocal(), now = Date.now(), wall = performance.now() - s.startedAt;
    let rejected: string | null = null;
    if (durationMs < a.minDurationMs || wall + 1500 < durationMs || wall < a.minDurationMs) rejected = "implausible_time";
    else if (score < 0 || score > a.maxScore) rejected = "score_ceiling";
    const rule = ruleFor(a.key);
    const pays = (st.pays[a.key] ?? []).filter((t) => t > now - 3600_000);
    let payout = 0, full = 0;
    if (!rejected) { full = payoutFor(a.key, score); payout = diminish(full, pays.length, rule.perHour); }
    const before = localBest(a, st);
    if (!rejected) {
      const runs = (st.runs[a.key] ??= []);
      runs.push({ s: score, at: now });
      runs.sort((x, y) => (better(a, x.s, y.s) ? -1 : 1));
      runs.length = Math.min(runs.length, 10); // top 10 on this device
    }
    if (payout > 0) { pays.push(now); st.bux += payout; }
    st.pays[a.key] = pays;
    writeLocal(st);
    const newBest = !rejected && (before === null || better(a, score, before));
    return { payout, balance: st.bux, rejected, rankPct: null, preview: true, best: newBest ? score : before, newBest, full };
  }

  function creditPreview(amount: number, reason: string) {
    const st = readLocal();
    st.bux = Math.max(0, st.bux + Math.round(amount));
    writeLocal(st);
    if (import.meta.env.DEV) console.debug(`[wallet] preview credit ${amount} (${reason}) → ${st.bux}`);
    return st.bux;
  }
  return { online, previewBalance: () => readLocal().bux, standing, start, finish, creditPreview };
}
