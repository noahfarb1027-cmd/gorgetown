/**
 * The two ways into Gorge Town (docs/SPECS.md §0, docs/STORY.md §0):
 *
 *  - OPEN WORLD — one tap on the landing card, no account, for anyone. Everything playable (walking, the scooter, every
 *    minigame, the Waterfall Run, the Haunted House, dorm look-around, Gorge mode). Its character, Bux (preview Bux),
 *    personal bests and progress live on this device. It joins the game server ANONYMOUSLY (never with an account
 *    token, even when this browser also holds a Story sign-in), so it sees everyone live and is seen by them, and can
 *    play challenges for fun with other open-world players (never paid, never with a Story player).
 *  - STORY — Cornell sign-in. The first time you make your student once (ui/creator.ts); that character is then the
 *    account's for good (story/account.ts). Real Bux, server-checked rewards, the story save and the look are kept on
 *    the account. The only way to make a new student is Settings → Play → "Restart Story Mode".
 *
 * The modes share nothing but the live map: different characters, wallets, progress and the settings that matter.
 * Story Mode reads and writes its per-character localStorage keys under its own prefix (scopeStory below), so the
 * open-world copies on the same device are never touched. Device settings (sound, camera, keys, minimap) are shared.
 *
 * The mode is chosen on the landing card every visit; a reload in the same tab (a graphics change, a crash) resumes it
 * (sessionStorage). Switching goes back through the landing card (Settings → Play → Switch).
 */
export type Mode = "open_world" | "story";

const RESUME_KEY = "gt_mode_tab"; // sessionStorage: this tab's mode, for reloads
const PICK_KEY = "gt_pick"; // sessionStorage: the next landing shows the mode card (Settings → Play → Switch)
const OW_KEY = "gt_ow_played"; // localStorage: this device has played the open world (returning: straight back in)
const EMAIL_KEY = "gt_story_email"; // localStorage: the Cornell email last used for Story Mode (only the code to type)
const NAME_KEY = "gt_ow_name"; // open world: the display name you typed or were given

let mode: Mode | null = null;

export function getMode(): Mode | null { return mode; }
export const isOpenWorld = () => mode === "open_world";
export const isStory = () => mode === "story";

/** Called once by the landing card when the player enters. Remembers it for reloads in this tab. */
export function setMode(m: Mode) {
  stashLegacy();
  mode = m;
  if (m === "open_world") try { localStorage.setItem(OW_KEY, "1"); } catch { /* ignore */ }
  try { sessionStorage.setItem(RESUME_KEY, m); } catch { /* private mode: this load only */ }
}
/** The mode to resume on a reload in this tab (null on a fresh visit). Old shared links with ?guest=1 open the open world. */
export function resumeMode(): Mode | null {
  try {
    const q = new URLSearchParams(location.search);
    if (q.get("guest") === "1" || q.get("play") === "open") return "open_world";
    const v = sessionStorage.getItem(RESUME_KEY);
    return v === "open_world" || v === "story" ? v : null;
  } catch { return null; }
}
/** A returning open-world player (and nobody asked for the mode card): straight back in, no question. */
export const openWorldBefore = () => { try { return localStorage.getItem(OW_KEY) === "1"; } catch { return false; } };
/** The mode the player asked for from inside the game (Settings → Play), once; null = none. */
export function takePick(): Mode | "any" | null {
  try { const v = sessionStorage.getItem(PICK_KEY); sessionStorage.removeItem(PICK_KEY); return v === "story" || v === "open_world" || v === "any" ? v : null; } catch { return null; }
}
export const rememberedEmail = () => { try { return localStorage.getItem(EMAIL_KEY) ?? ""; } catch { return ""; } };
export const rememberEmail = (e: string) => { try { localStorage.setItem(EMAIL_KEY, e); } catch { /* ignore */ } };
/** Back to the landing card to pick a mode (Settings → Play): `to` is the mode asked for. Nothing is erased. */
export function switchMode(to: Mode | "any" = "any") {
  try { sessionStorage.removeItem(RESUME_KEY); sessionStorage.setItem(PICK_KEY, to); } catch { /* ignore */ }
  const u = new URL(location.href);
  for (const k of ["guest", "play", "story"]) u.searchParams.delete(k);
  location.href = u.toString();
}

// ───────────────────────── copy ─────────────────────────
/** Under "Open World" on the mode card. */
export const OPEN_WORLD_BLURB = "No sign-in. Jump straight in: walk the campus with everyone who's on right now and play every minigame. Saved on this device.";
/** Under "Story Mode". */
export const STORY_BLURB = "Four years at Cornell, one chapter at a time. Sign in with your Cornell email to save your progress — the student you make is yours for good.";
/** Wherever an open-world player meets something that needs both players in the same mode. */
export const CROSS_MODE_MSG = "Challenges and room invites only work between two players in the same mode.";

// ───────────────────────── open-world name ─────────────────────────
const ADJ = ["Swift", "Sunny", "Quiet", "Lucky", "Brave", "Misty", "Snowy", "Breezy", "Golden", "Rapid", "Mossy", "Starry", "Jolly", "Clever", "Cozy", "Bold"];
const NOUN = ["Falls", "Gorge", "Bear", "Tower", "Slope", "Lake", "Quad", "Maple", "Heron", "Otter", "Fern", "Finch", "Ridge", "Creek", "Bell", "Pine"];
/** Same rule as the server (CampusRoom.onAuth): letters, space, . ' - only, 22 characters. */
export function cleanName(s: string) { return s.replace(/[^A-Za-z .'-]/g, "").replace(/\s+/g, " ").slice(0, 22).trim(); }
export function generatedName() { const r = (n: number) => Math.floor(Math.random() * n); return `${ADJ[r(ADJ.length)]} ${NOUN[r(NOUN.length)]}`; }
/** The open-world name on this device (made up the first time). */
export function openWorldName(): string {
  try { const v = cleanName(localStorage.getItem(NAME_KEY) ?? ""); if (v) return v; } catch { /* ignore */ }
  const g = generatedName(); try { localStorage.setItem(NAME_KEY, g); } catch { /* ignore */ }
  return g;
}
export function setOpenWorldName(n: string) { const v = cleanName(n); if (v) try { localStorage.setItem(NAME_KEY, v); } catch { /* ignore */ } return v; }

// ───────────────────────── Story storage scope ─────────────────────────
/**
 * Device settings both modes share. Every other "gt_" / "gt." key is per character: in Story Mode it is read and
 * written as "gt@<user id>:<key>" so a Story student and the open-world character on the same device never mix.
 */
const SHARED = new Set([
  "gt_muted", "gt_volume", "gt_cam", "gt_keys", "gt_mm_zoom", "gt_mm_open", "gt_mm_heading", "gt_intro_seen", "gt_sound_hint",
  "gt_chime_caption", "gt_haunt_gentle", "gt_ref", "gt_gorge", NAME_KEY, "gt_guest_v1", "gt_modes_v1", OW_KEY, EMAIL_KEY, "gt_ow_intro",
]);
const MODES_KEY = "gt_modes_v1", STASH = "gt@legacy:";
const isGame = (k: string) => (k.startsWith("gt_") || k.startsWith("gt.")) && !SHARED.has(k);
let prefix = "";

/** Story Mode: the prefix this account's per-character keys live under ("" outside Story Mode). */
export const storyPrefix = () => prefix;

/**
 * The first time this device runs the two-mode game: if it holds a signed-in player's progress from before (free roam /
 * story; not an old guest's), keep a copy for that player's Story Mode (scopeStory adopts it once). The unprefixed
 * keys themselves become the open-world character. Nothing the open world does afterwards ever reaches Story Mode.
 */
function stashLegacy() {
  try {
    const ls = window.localStorage, get = Storage.prototype.getItem, set = Storage.prototype.setItem;
    if (get.call(ls, MODES_KEY)) return;
    const signedIn = get.call(ls, "gt_guest_v1") !== "1" && Object.keys(ls).some((k) => /^sb-.+-auth-token$/.test(k));
    if (signedIn) for (const k of Object.keys(ls)) if (isGame(k)) set.call(ls, STASH + k, get.call(ls, k)!);
    set.call(ls, MODES_KEY, "1");
  } catch { /* storage off */ }
}

/**
 * Story Mode for `uid`: from now on per-character keys go under "gt@<uid>:". The first account to play Story Mode on a
 * device adopts the pre-two-modes progress stashed above (once), so nobody loses their story. Must run before any game
 * module reads storage (landing → main.ts boot order); world/collectibles re-reads after (main.ts).
 */
export function scopeStory(uid: string) {
  if (prefix) return;
  const ls = window.localStorage, P = Storage.prototype;
  const raw = { get: P.getItem, set: P.setItem, del: P.removeItem };
  const pre = `gt@${uid}:`;
  try {
    if (!raw.get.call(ls, pre + "__init")) {
      for (const k of Object.keys(ls)) if (k.startsWith(STASH)) { raw.set.call(ls, pre + k.slice(STASH.length), raw.get.call(ls, k)!); raw.del.call(ls, k); }
      raw.set.call(ls, pre + "__init", String(Date.now()));
    }
  } catch { /* storage off: nothing to adopt */ }
  prefix = pre;
  const map = (s: Storage, k: string) => (s === ls && isGame(String(k)) ? pre + k : k);
  P.getItem = function (this: Storage, k: string) { return raw.get.call(this, map(this, k)); };
  P.setItem = function (this: Storage, k: string, v: string) { return raw.set.call(this, map(this, k), v); };
  P.removeItem = function (this: Storage, k: string) { return raw.del.call(this, map(this, k)); };
}

/** Restart Story Mode: erase this account's per-character keys on this device (open-world keys are untouched). */
export function wipeStoryLocal() {
  if (!prefix) return;
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(prefix) && !k.endsWith(":__init")) Storage.prototype.removeItem.call(localStorage, k.slice(prefix.length)); } catch { /* ignore */ }
}
