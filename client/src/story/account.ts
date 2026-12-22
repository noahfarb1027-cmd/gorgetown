/**
 * Story Mode on the account (supabase/migrations/0015_story_account.sql; docs/STORY.md §0):
 *  - the student is made once: set_story_look() locks the look to the account; the creator never shows again for it
 *  - afterwards only owned store items change (wear_cosmetics(); ui/store.ts "Wear")
 *  - the whole story save (gt_story_v1) is kept in story_saves (save_story(), newest wins) so a story continues on any
 *    device; rewards are still claimed and checked one by one (sync.ts)
 *  - Settings → Play → "Restart Story Mode" = restart_story(): look + save cleared, the creator shows again
 *
 * Until 0015 is applied to a database the RPCs don't exist: the character lock then falls back to profiles.look (the
 * 0001 column grant — the creator still never shows again for an account whose look is saved) and the story save
 * stays on this device. Nothing here pays Bux.
 */
import { supabase, type Profile } from "../supabase";
import type { Look } from "../../../shared/config";
import * as S from "./state";

const SLOTS = ["hoodie", "hatItem", "scarf", "pack", "charm", "glasses"] as const;
type Err = { code?: string; message?: string } | null;
/** The RPC / table isn't in this database yet (0015 not applied). */
const missing = (e: Err) => !!e && (e.code === "PGRST202" || e.code === "PGRST205" || e.code === "42883" || e.code === "42P01" || /could not find the (function|table)|does not exist/i.test(e.message ?? ""));

let base: Record<string, unknown> | null = null; // the look as the account holds it

/** Has this account made its Story student? (Server lock, else a saved look, else this device made one before.) */
export function characterMade(p: Profile | undefined, localFlag: boolean) {
  if (p) base = (p.look as Record<string, unknown> | null) ?? null;
  return !!p?.look_locked || !!p?.look || localFlag;
}

/** The creator's result: lock it to the account. Returns an error message for the player, or null. */
export async function lockLook(look: Look): Promise<string | null> {
  if (!supabase) return null;
  const clean = JSON.parse(JSON.stringify(look)) as Record<string, unknown>;
  const { error } = await supabase.rpc("set_story_look", { p_look: clean });
  if (!error) { base = clean; return null; }
  if (!missing(error)) return error.message ?? "Couldn't save your student.";
  const { data: u } = await supabase.auth.getUser(); if (!u.user) return "Not signed in.";
  const r = await supabase.from("profiles").update({ look: clean }).eq("id", u.user.id);
  if (!r.error) base = clean;
  return r.error?.message ?? null;
}

/** Store "Wear": only the store slots change; everything else is sent exactly as the account holds it. */
export async function wearCosmetics(look: Look): Promise<string | null> {
  if (!supabase) return null;
  const next: Record<string, unknown> = { ...(base ?? JSON.parse(JSON.stringify(look))) };
  for (const k of SLOTS) { const v = (look as unknown as Record<string, unknown>)[k]; if (v == null || v === "") delete next[k]; else next[k] = v; }
  const { error } = await supabase.rpc("wear_cosmetics", { p_look: next });
  if (!error) { base = next; return null; }
  if (!missing(error)) return error.message ?? "Couldn't change that.";
  const { data: u } = await supabase.auth.getUser(); if (!u.user) return null;
  const r = await supabase.from("profiles").update({ look: next }).eq("id", u.user.id);
  if (!r.error) base = next;
  return null;
}

/** The look the account holds, merged over a local one (store slots included). */
export const accountLook = () => base;

// ───────────────────────── story save (server first) ─────────────────────────
/**
 * The account's story save is the source of truth (story_saves, 0015): one bundle per account —
 *   { v: 2, at, story: <gt_story_v1>, keys: { <per-character keys: missions, collectibles, dorm, inbox …> }, pos }
 * pulled before the engine loads on every Story sign-in (any browser), and pushed on every story save (a quest step,
 * a choice …; throttled to ~2 s), every 30 s while playing, and on page hide (keepalive). This device's localStorage
 * copy is only a cache (and the migration source for saves from before the account save existed).
 */
type Bundle = { v: 2; at: number; story: S.Save; keys: Record<string, string>; pos: { x: number; z: number } | null };
/** Per-character keys (Story scope, mode.ts) that travel with the story: wallet-side state lives on the server already. */
const BUNDLE_KEYS = ["gt_progress_v1", "gt_collect_v1", "gt_dorm", "gt_dorm_layout_v1", "gt_inbox", "gt_look_set", "gt_base_hoodie",
  "gt_tut_done", "gt_onboard", "gt_wfr_v1", "gt.preview.v1", "gt_scoot_v1", "gt_ch_blocks_v1", "gt_story_tk_min"];
const POS_KEY = "gt_story_pos", YB_KEY = "gt_story_yearbook_v1";
let pushT = 0, lastPushed = 0, cloudOff = false, dirty = false, token = "", tickT = 0;
let posSrc: (() => { x: number; z: number } | null) | null = null;

/** The last outdoor position (to resume where you were). */
export function lastPos(): { x: number; z: number } | null { try { const v = JSON.parse(localStorage.getItem(POS_KEY) ?? "null"); return v && Number.isFinite(v.x) && Number.isFinite(v.z) ? v : null; } catch { return null; } }

function bundle(): Bundle {
  const story = S.load(), keys: Record<string, string> = {};
  for (const k of BUNDLE_KEYS) { const v = localStorage.getItem(k); if (v != null && v.length < 60000) keys[k] = v; }
  // the yearbook's captions always travel; its photos (≈ 15 KB each) only while they fit
  const yb = localStorage.getItem(YB_KEY);
  if (yb) try { keys[YB_KEY] = yb.length < 120000 ? yb : JSON.stringify((JSON.parse(yb) as { img?: unknown }[]).map((p) => ({ ...p, img: null }))); } catch { /* corrupt: skip */ }
  return { v: 2, at: Math.max(story.savedAt ?? 0, Number(localStorage.getItem("gt_story_at") ?? 0)), story, keys, pos: lastPos() };
}
const stamp = () => { const at = Math.max(Date.now(), Number(localStorage.getItem("gt_story_at") ?? 0) + 1); localStorage.setItem("gt_story_at", String(at)); return at; };

/** Before the story engine loads (every Story sign-in, any browser): the account's save wins unless this device's is newer. */
export async function pullSave(): Promise<"cloud" | "local" | "none"> {
  if (!supabase) return "none";
  try {
    const { data: sess } = await supabase.auth.getSession(); token = sess.session?.access_token ?? "";
    supabase.auth.onAuthStateChange((_e, s2) => { token = s2?.access_token ?? ""; });
    const uid = sess.session?.user.id; if (!uid) return "none";
    const { data, error } = await supabase.from("story_saves").select("save, saved_at").eq("user_id", uid).maybeSingle();
    if (error) { if (missing(error)) cloudOff = true; return "none"; }
    const row = data as { save: Bundle | S.Save; saved_at: number } | null;
    if (!row) { dirty = true; return "none"; } // first time on the account: the next push uploads this device's copy
    const at = Number(row.saved_at), local = bundle();
    if (local.at > at && localStorage.getItem("gt_story_v1")) { dirty = true; return "local"; }
    const b = (row.save as Bundle).v === 2 ? (row.save as Bundle) : { v: 2 as const, at, story: row.save as S.Save, keys: {}, pos: null };
    localStorage.setItem("gt_story_v1", JSON.stringify({ ...b.story, savedAt: at })); // (all Story scope: mode.ts)
    for (const [k, v] of Object.entries(b.keys ?? {})) if (BUNDLE_KEYS.includes(k) && typeof v === "string") localStorage.setItem(k, v);
    if (typeof b.keys?.[YB_KEY] === "string") { // keep this device's photos for pages the account copy saved without one
      try {
        const mine = new Map((JSON.parse(localStorage.getItem(YB_KEY) ?? "[]") as { id: string; img?: string | null }[]).map((p) => [p.id, p.img]));
        localStorage.setItem(YB_KEY, JSON.stringify((JSON.parse(b.keys[YB_KEY]) as { id: string; img?: string | null }[]).map((p) => ({ ...p, img: p.img ?? mine.get(p.id) ?? null }))));
      } catch { /* corrupt: keep this device's */ }
    }
    if (b.pos) localStorage.setItem(POS_KEY, JSON.stringify(b.pos));
    localStorage.setItem("gt_story_at", String(at));
    lastPushed = at;
    return "cloud";
  } catch { return "none"; }
}

/** A story save happened (quest step, choice, text …): push soon. */
export function queuePush(now = false) {
  if (!supabase || cloudOff) return;
  dirty = true; stamp();
  clearTimeout(pushT);
  if (now) { void push(); return; }
  pushT = window.setTimeout(() => void push(), 2000);
}
async function push() {
  if (!supabase || cloudOff || !dirty) return;
  const b = bundle(); if (b.at <= lastPushed) { dirty = false; return; }
  dirty = false;
  const { error } = await supabase.rpc("save_story", { p_save: b, p_at: b.at });
  if (!error) lastPushed = Math.max(lastPushed, b.at); else { dirty = true; if (missing(error)) cloudOff = true; }
}
/** Page hide / close: a keepalive request, which the browser finishes after the page is gone. */
function pushNow() {
  if (cloudOff || !token || !supabase) return;
  if (posSrc) savePos();
  const b = bundle(); if (b.at <= lastPushed && !dirty) return;
  const url = import.meta.env.VITE_SUPABASE_URL as string, key = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
  try {
    void fetch(`${url}/rest/v1/rpc/save_story`, { method: "POST", keepalive: true, headers: { apikey: key, Authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ p_save: b, p_at: b.at }) });
    lastPushed = b.at; dirty = false;
  } catch { /* the 30 s save already has most of it */ }
}
function savePos() {
  const p = posSrc?.(); if (!p) return;
  const old = lastPos(); if (old && Math.hypot(old.x - p.x, old.z - p.z) < 2) return;
  localStorage.setItem(POS_KEY, JSON.stringify({ x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 })); dirty = true; stamp();
}
/**
 * Start autosaving (Story Mode, signed in): every 30 s (with the last outdoor position from `where`, null indoors /
 * mid-activity) and on page hide.
 */
export function startAutosave(where: () => { x: number; z: number } | null) {
  posSrc = where;
  clearInterval(tickT);
  tickT = window.setInterval(() => { savePos(); void push(); }, 30_000);
  addEventListener("pagehide", pushNow);
  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") pushNow(); });
}

/** Settings → Play → Restart Story Mode (after the confirmation). The caller wipes this device's copy and reloads. */
export async function restartStory(): Promise<string | null> {
  if (!supabase) return null;
  clearTimeout(pushT); clearInterval(tickT); cloudOff = true; posSrc = null; // no late push of the old save
  const { error } = await supabase.rpc("restart_story");
  if (!error) return null;
  if (!missing(error)) return error.message ?? "Couldn't restart.";
  const { data: u } = await supabase.auth.getUser(); if (!u.user) return "Not signed in.";
  const r = await supabase.from("profiles").update({ look: null }).eq("id", u.user.id);
  return r.error?.message ?? null;
}
