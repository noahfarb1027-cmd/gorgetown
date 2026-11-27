/**
 * Online story sync (docs/STORY.md §8; supabase/migrations/0009_story.sql). Signed in, each completed quest is
 * claimed through claim_story_quest(p_quest) — the server checks order (required quests), once-only, and the goal
 * (activity session since the previous claim, dorm layout size, collectibles) before paying the fixed reward and
 * granting gift decor. Commencement goes through graduate_story(p_score). Failures keep the local copy.
 */
import { supabase } from "../supabase";

export interface ClaimResult { ok: boolean; balance?: number; error?: string }

export async function claimQuest(id: string): Promise<ClaimResult> {
  if (!supabase) return { ok: false, error: "offline" };
  try {
    const { data, error } = await supabase.rpc("claim_story_quest", { p_quest: id });
    if (error) return { ok: false, error: error.message };
    return { ok: true, balance: typeof data === "number" ? data : undefined };
  } catch (e) { return { ok: false, error: String(e) }; }
}

export async function graduate(score: number): Promise<ClaimResult> {
  if (!supabase) return { ok: false, error: "offline" };
  try {
    const { data, error } = await supabase.rpc("graduate_story", { p_score: Math.round(score) });
    if (error) return { ok: false, error: error.message };
    return { ok: true, balance: typeof data === "number" ? data : undefined };
  } catch (e) { return { ok: false, error: String(e) }; }
}

/** Server progress: next required ord + claimed quest ids. */
export async function fetchProgress(): Promise<{ ord: number; claimed: string[] } | null> {
  if (!supabase) return null;
  try {
    const { data: u } = await supabase.auth.getUser(); if (!u.user) return null;
    const [p, c] = await Promise.all([
      supabase.from("story_progress").select("ord").eq("user_id", u.user.id).maybeSingle(),
      supabase.from("story_claims").select("quest_id").eq("user_id", u.user.id),
    ]);
    return { ord: (p.data as { ord: number } | null)?.ord ?? 0, claimed: ((c.data ?? []) as { quest_id: string }[]).map((r) => r.quest_id) };
  } catch { return null; }
}
