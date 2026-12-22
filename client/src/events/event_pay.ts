/**
 * Signed in: random-event Bux go through the server's activity sessions (supabase/migrations 0002 `free_food` /
 * `tourist_tip` rows, 0019 floors: 5 s / 10 s). The event's start opens a session (start_activity), the pay-out
 * finishes it (finish_activity, score 1) and the HUD takes the server balance. Offline / guests: not used (the local
 * preview store pays, extras.ts pay()).
 * Server-credited pays that arrive without a balance (snowball KO, Trivia Night via the game server) re-read it.
 * Story Mode's own Trivia round (events/trivia.ts storyRound) is the `story_trivia` activity (0025: 10 + 5 per right
 * answer, once per hour): begin("story_trivia") when it opens, finish("story_trivia", correct) for the real payout.
 */
import { supabase } from "../supabase";

const KEY: Record<string, string> = { food: "free_food", tourist: "tourist_tip", story_trivia: "story_trivia" };
type Row = { session_id?: string; balance?: number | null; payout?: number | null };
const first = (d: unknown) => (Array.isArray(d) ? d[0] : d) as Row | null | undefined;

export function eventPay(online: () => boolean, onBalance: (bux: number) => void) {
  const open = new Map<string, Promise<{ id: string; at: number } | null>>(); // activity key → session

  async function balance() {
    if (!supabase || !online()) return;
    try {
      const { data: u } = await supabase.auth.getUser(); if (!u.user) return;
      const { data } = await supabase.from("profiles").select("bux").eq("id", u.user.id).maybeSingle();
      if (data) onBalance((data as { bux: number }).bux);
    } catch { /* keep the HUD */ }
  }

  return {
    /** An event started (events/director.ts): open its server session. */
    begin(event: string) {
      const key = KEY[event], sb = supabase;
      if (!key || !sb || !online()) return;
      // (the clock starts when the server has the session, so our duration never runs ahead of its wall clock)
      open.set(key, Promise.resolve(sb.rpc("start_activity", { p_activity: key }))
        .then(({ data, error }) => { const id = first(data)?.session_id; return !error && id ? { id, at: Date.now() } : null; }, () => null));
    },
    /** Finish an open session with a score: resolves to what the server credited (payout 0 when refused / capped),
     *  or null when nothing could be saved (no session, offline, error). Takes the server balance. */
    async finish(event: string, score: number): Promise<{ payout: number; balance: number } | null> {
      const key = KEY[event], s = key ? open.get(key) : undefined;
      if (!key || !s) return null;
      open.delete(key);
      const sess = await s;
      if (!sess || !supabase || !online()) return null;
      try {
        const { data, error } = await supabase.rpc("finish_activity", { p_session: sess.id, p_score: score, p_duration_ms: Date.now() - sess.at });
        const r = first(data), b = r?.balance;
        if (error || typeof b !== "number") return null;
        onBalance(b);
        return { payout: Math.max(0, r?.payout ?? 0), balance: b };
      } catch { return null; }
    },
    /** pay(…) while signed in. True: the server credits this reason (or already did). */
    pay(reason: string): boolean {
      if (!supabase || !online()) return false;
      if (reason === "snowball_ko" || reason === "trivia_night") { void balance(); return true; }
      const s = open.get(reason); if (!s) return false;
      open.delete(reason);
      void s.then(async (sess) => {
        if (!sess || !supabase) return;
        try {
          const { data, error } = await supabase.rpc("finish_activity", { p_session: sess.id, p_score: 1, p_duration_ms: Date.now() - sess.at });
          const b = first(data)?.balance;
          if (!error && typeof b === "number") onBalance(b);
        } catch { /* not saved */ }
      });
      return true;
    },
  };
}
