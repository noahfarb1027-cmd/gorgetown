/**
 * Signed in: mission steps are paid by the server (claim_mission_step, supabase/migrations/0002_world.sql — fixed
 * rewards, strictly in order, once each; an activity step needs a session finished since the previous claim).
 * Local progress (progress.ts) decides when a step is done; this catches the server up to it, step by step, and the
 * HUD shows the balance the server returns. Never pays locally.
 *  - server behind local: claim the missing steps in order (older local progress included);
 *  - server ahead (another device): local progress moves forward to it, nothing is claimed;
 *  - "not yet" (an activity step played before the previous claim): stop that chain; it retries after the next
 *    activity / mission step, and pays once the activity is played again.
 */
import { supabase } from "../supabase";
import { MISSIONS, type Progress } from "./progress";

export function missionSync(progress: Progress, online: () => boolean, onBalance: (bux: number) => void) {
  let server: Record<string, number> | null = null, busy = false, again = false;

  async function load(): Promise<Record<string, number> | null> {
    if (!supabase) return null;
    try {
      const { data: u } = await supabase.auth.getUser(); if (!u.user) return null;
      const { data, error } = await supabase.from("mission_progress").select("mission, step").eq("user_id", u.user.id);
      if (error) return null;
      const out: Record<string, number> = {};
      for (const r of (data ?? []) as { mission: string; step: number }[]) out[r.mission] = r.step;
      return out;
    } catch { return null; }
  }

  async function pass() {
    if (!supabase || !online()) return;
    server ??= await load(); if (!server) return;
    for (const m of MISSIONS) {
      const local = progress.s.missions[m.id] ?? 0;
      let srv = server[m.id] ?? 0, reloaded = false;
      if (srv > local) { progress.advanceTo(m.id, Math.min(srv, m.steps.length)); continue; }
      while (srv < local && supabase) {
        const { data, error } = await supabase.rpc("claim_mission_step", { p_mission: m.id, p_step: srv });
        if (!error) { srv++; server[m.id] = srv; if (typeof data === "number") onBalance(data); continue; }
        if (/out of order/i.test(error.message) && !reloaded) { // claimed elsewhere meanwhile: re-read and carry on
          reloaded = true; const s = await load(); if (!s) break; server = s; srv = s[m.id] ?? 0; continue;
        }
        break; // "not yet", offline, …: try again on the next trigger
      }
    }
  }

  /** Catch the server up to local progress (coalesces overlapping calls). */
  async function run() {
    if (busy) { again = true; return; }
    busy = true;
    try { do { again = false; await pass(); } while (again); } catch { /* next trigger */ } finally { busy = false; }
  }
  return { run };
}
