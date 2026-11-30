/**
 * One keymap for every rebindable keyboard action (docs/REFERENCE_SSIM.md "Settings/pause panel", ui/settings.ts).
 *
 * Bindings are KeyboardEvent.code values ("KeyW", "Space", "ShiftLeft"), optionally prefixed "Shift+" ("Shift+KeyB" is
 * the kick scooter, "Shift+Slash" the help sheet). A plain binding still fires with Shift held unless some action
 * binds that same key with Shift (then plain B = bike, Shift+B = scooter). Each action keeps up to two bindings.
 *
 * Contexts: keys only conflict inside one context. "campus" is everything that is live while you walk or ride the open
 * world; "snowball" and "waterfall" are overlays that only listen while that event runs and deliberately win over a
 * campus key (snowball throw shares F with the view cycle by default).
 *
 * Not rebindable (stage-local, documented in the settings sheet): Esc (close / settings), Enter, the number keys that
 * pick answers and replies (trivia, story choices, challenge picker, rock-paper-scissors), each minigame's own keys
 * (activities/games/*: shown on their intro cards; there are no per-activity contexts here, so e.g. Field Goal's
 * ← → / A D aim and hold Space / Enter to kick are fixed), and dorm decorating (R rotate, Enter place, Delete store).
 *
 * Saved in localStorage as gt_keys (only the actions that differ from the defaults). Touch controls are separate.
 */

export type KeyCtx = "campus" | "snowball" | "waterfall";
export type KeyGroup = "Move" | "Camera" | "World" | "Ride" | "Gorge mode" | "Events";

export interface KeyAction {
  id: ActionId; label: string; group: KeyGroup; ctx: KeyCtx;
  /** Default bindings (codes, "Shift+" allowed); at most two. */
  def: readonly string[];
  /** Held (movement, run, charge) rather than pressed once. */
  hold?: boolean;
  /** Short note shown under the row (when it applies). */
  note?: string;
}

export type ActionId =
  | "forward" | "back" | "left" | "right" | "run" | "jump" | "interact" | "sit"
  | "view" | "firstPerson" | "shoulder"
  | "map" | "search" | "minimap" | "phone" | "photo" | "help" | "challenge"
  | "bike" | "scooter" | "bell"
  | "glide" | "slide" | "hop"
  | "throw" | "giveUp";

export const ACTIONS: readonly KeyAction[] = [
  { id: "forward", label: "Forward", group: "Move", ctx: "campus", def: ["KeyW", "ArrowUp"], hold: true, note: "On a bike: pedal" },
  { id: "back", label: "Back", group: "Move", ctx: "campus", def: ["KeyS", "ArrowDown"], hold: true, note: "On a bike: brake" },
  { id: "left", label: "Left", group: "Move", ctx: "campus", def: ["KeyA", "ArrowLeft"], hold: true },
  { id: "right", label: "Right", group: "Move", ctx: "campus", def: ["KeyD", "ArrowRight"], hold: true },
  { id: "run", label: "Run (double-tap: sprint)", group: "Move", ctx: "campus", def: ["ShiftLeft", "ShiftRight"], hold: true, note: "On a bike: stand on the pedals" },
  { id: "jump", label: "Jump", group: "Move", ctx: "campus", def: ["Space"], note: "On a bike: hop" },
  { id: "interact", label: "Interact / enter / ride", group: "Move", ctx: "campus", def: ["KeyE"] },
  { id: "sit", label: "Sit down / stand up", group: "Move", ctx: "campus", def: ["KeyC"] },
  { id: "bike", label: "Call your bike", group: "Ride", ctx: "campus", def: ["KeyB"] },
  { id: "scooter", label: "Kick scooter", group: "Ride", ctx: "campus", def: ["Shift+KeyB"] },
  { id: "bell", label: "Ring the bell (riding)", group: "Ride", ctx: "campus", def: ["KeyH"] },
  { id: "view", label: "Cycle camera views", group: "Camera", ctx: "campus", def: ["KeyF"] },
  { id: "firstPerson", label: "First person", group: "Camera", ctx: "campus", def: ["KeyV"] },
  { id: "shoulder", label: "Swap shoulder", group: "Camera", ctx: "campus", def: ["KeyQ"] },
  { id: "map", label: "Campus map", group: "World", ctx: "campus", def: ["KeyM"] },
  { id: "search", label: "Search the map", group: "World", ctx: "campus", def: ["Slash"] },
  { id: "minimap", label: "Show or hide the minimap", group: "World", ctx: "campus", def: ["KeyN"] },
  { id: "phone", label: "Phone", group: "World", ctx: "campus", def: ["Tab"] },
  { id: "photo", label: "Photograph", group: "World", ctx: "campus", def: ["KeyP"] },
  { id: "help", label: "Controls and help", group: "World", ctx: "campus", def: ["Shift+Slash"] },
  { id: "challenge", label: "Challenge a player", group: "World", ctx: "campus", def: ["KeyT"] },
  { id: "glide", label: "Gorge glider", group: "Gorge mode", ctx: "campus", def: ["KeyG"] },
  { id: "slide", label: "Slope slide (hold)", group: "Gorge mode", ctx: "campus", def: ["KeyX"], hold: true },
  { id: "hop", label: "Tower hop (hold, release)", group: "Gorge mode", ctx: "campus", def: ["KeyR"], hold: true },
  { id: "throw", label: "Snowball: hold to charge, release to throw", group: "Events", ctx: "snowball", def: ["KeyF"], hold: true, note: "Only during a snowball fight; wins over the campus key" },
  { id: "giveUp", label: "Waterfall Run: hold to give up", group: "Events", ctx: "waterfall", def: ["KeyL"], hold: true, note: "Only during a run" },
];

export const CTX_LABEL: Record<KeyCtx, string> = { campus: "On campus", snowball: "Snowball fight", waterfall: "Waterfall Run" };
export const GROUPS: readonly KeyGroup[] = ["Move", "Ride", "Camera", "World", "Gorge mode", "Events"];

/** Keys no action may take: Esc closes things and opens Settings; Ctrl / Alt / Meta are browser shortcuts; 1–4 answer
 *  trivia, story choices and challenge prompts. */
export const RESERVED = new Set(["Escape", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "OSLeft", "OSRight", "ContextMenu", "Digit1", "Digit2", "Digit3", "Digit4", "CapsLock", "Fn"]);

const STORE = "gt_keys";
const BY_ID = new Map(ACTIONS.map((a) => [a.id, a]));
let binds = new Map<ActionId, string[]>();
let shifted = new Set<string>(); // codes that some action binds with Shift+
const listeners = new Set<() => void>();
let layout: Map<string, string> | null = null; // navigator.keyboard layout map (real key caps on AZERTY etc.)

function rebuild() {
  shifted = new Set();
  for (const b of binds.values()) for (const k of b) if (k.startsWith("Shift+")) shifted.add(k.slice(6));
}
function load() {
  binds = new Map(ACTIONS.map((a) => [a.id, [...a.def]]));
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) ?? "null") as { v?: number; b?: Record<string, unknown> } | null;
    if (raw && raw.v === 1 && raw.b && typeof raw.b === "object") {
      for (const [id, v] of Object.entries(raw.b)) {
        if (!BY_ID.has(id as ActionId) || !Array.isArray(v)) continue;
        const ok = v.filter((k): k is string => typeof k === "string" && /^(Shift\+)?[A-Za-z0-9]+$/.test(k) && !RESERVED.has(k.replace(/^Shift\+/, ""))).slice(0, 2);
        binds.set(id as ActionId, ok);
      }
    }
  } catch { /* private mode / bad JSON: defaults */ }
  rebuild();
}
function save() {
  const b: Record<string, string[]> = {};
  for (const a of ACTIONS) { const cur = binds.get(a.id)!; if (cur.join(",") !== a.def.join(",")) b[a.id] = cur; }
  try { if (Object.keys(b).length) localStorage.setItem(STORE, JSON.stringify({ v: 1, b })); else localStorage.removeItem(STORE); } catch { /* private mode */ }
}
function changed() { rebuild(); save(); for (const f of listeners) { try { f(); } catch (e) { console.warn("keymap listener", e); } } }

load();
// the real labels of the player's keyboard layout (Chromium); QWERTY names until it answers
try {
  const kb = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
  kb?.getLayoutMap?.().then((m) => { layout = m; for (const f of listeners) f(); }).catch(() => {});
} catch { /* ignore */ }
// another tab changed the keys: follow it
addEventListener("storage", (e) => { if (e.key === STORE) { load(); for (const f of listeners) f(); } });

export const keymap = {
  actions: ACTIONS,
  action: (id: ActionId) => BY_ID.get(id)!,
  /** Current bindings of an action (0–2). */
  binds: (id: ActionId): readonly string[] => binds.get(id) ?? [],
  /** Does this keydown / keyup trigger the action? (Shift+X needs Shift; plain X yields to a Shift+X binding.) */
  matches(id: ActionId, e: { code: string; shiftKey: boolean }): boolean {
    for (const k of binds.get(id) ?? []) {
      if (k.startsWith("Shift+")) { if (e.shiftKey && e.code === k.slice(6)) return true; }
      else if (e.code === k && !(e.shiftKey && shifted.has(k))) return true;
    }
    return false;
  },
  /** For keyup: any binding uses this physical key (Shift ignored, so a release always lets go). */
  usesCode(id: ActionId, code: string) { return (binds.get(id) ?? []).some((k) => k.replace(/^Shift\+/, "") === code); },
  /** Is the action held, given the set of codes currently down? */
  held(id: ActionId, down: ReadonlySet<string>): boolean {
    const sh = down.has("ShiftLeft") || down.has("ShiftRight");
    for (const k of binds.get(id) ?? []) {
      if (k.startsWith("Shift+")) { if (sh && down.has(k.slice(6))) return true; }
      else if (down.has(k)) return true;
    }
    return false;
  },
  /** Is this code bound to any of the given actions (story overlays swallow those keys)? */
  isBound(code: string, ids: readonly ActionId[]) { return ids.some((id) => keymap.usesCode(id, code)); },
  /** Readable key cap for a code ("W", "Space", "⇧B", "←"). */
  codeLabel,
  /** Every key cap of an action, joined ("W / ↑"); "—" when unbound. */
  label(id: ActionId, sep = " / ") { const b = binds.get(id) ?? []; return b.length ? b.map(codeLabel).join(sep) : "—"; },
  /** The first key cap only (prompts, buttons). */
  short(id: ActionId) { const b = binds.get(id) ?? []; return b.length ? codeLabel(b[0]) : "—"; },
  /** `<kbd>` caps of an action for HTML hints. */
  kbd(id: ActionId, all = false) { const b = binds.get(id) ?? []; return (all ? b : b.slice(0, 1)).map((k) => `<kbd>${esc(codeLabel(k))}</kbd>`).join("") || "<kbd>—</kbd>"; },
  /** Other actions in the same context that already use `key` (the would-be conflicts of binding it to `id`). */
  conflicts(id: ActionId, key: string): ActionId[] {
    const ctx = BY_ID.get(id)!.ctx;
    return ACTIONS.filter((a) => a.id !== id && a.ctx === ctx && (binds.get(a.id) ?? []).includes(key)).map((a) => a.id);
  },
  /** Bind `key` into slot 0/1 of `id`. With swap, each conflicting action gets this slot's old key instead (or loses it). */
  set(id: ActionId, slot: number, key: string | null, swap = false) {
    const cur = [...(binds.get(id) ?? [])];
    const old = cur[slot] ?? null;
    if (key && RESERVED.has(key.replace(/^Shift\+/, ""))) return false;
    if (key) {
      for (const other of keymap.conflicts(id, key)) {
        const ob = [...binds.get(other)!], i = ob.indexOf(key);
        if (swap && old && !ob.includes(old)) ob[i] = old; else ob.splice(i, 1);
        binds.set(other, ob);
      }
      const dup = cur.indexOf(key); if (dup >= 0 && dup !== slot) cur.splice(dup, 1);
      if (slot >= cur.length) cur.push(key); else cur[slot] = key;
    } else if (slot < cur.length) cur.splice(slot, 1);
    binds.set(id, cur.slice(0, 2));
    changed();
    return true;
  },
  /** Back to the default keys (one action, or all). */
  reset(id?: ActionId) {
    if (id) binds.set(id, [...BY_ID.get(id)!.def]); else binds = new Map(ACTIONS.map((a) => [a.id, [...a.def]]));
    changed();
  },
  isDefault(id?: ActionId) { return (id ? [BY_ID.get(id)!] : ACTIONS).every((a) => (binds.get(a.id) ?? []).join(",") === a.def.join(",")); },
  onChange(f: () => void) { listeners.add(f); return () => listeners.delete(f); },
  /** The binding a keydown would record ("Shift+KeyJ" with Shift held; Shift alone records itself); null = not bindable. */
  fromEvent(e: { code: string; shiftKey: boolean }): string | null {
    if (!e.code || RESERVED.has(e.code)) return null;
    if (e.code === "ShiftLeft" || e.code === "ShiftRight") return e.code;
    return e.shiftKey ? `Shift+${e.code}` : e.code;
  },
};

const NAMES: Record<string, string> = {
  Space: "Space", ShiftLeft: "Shift", ShiftRight: "Right Shift", Tab: "Tab", Enter: "Enter", Backspace: "Backspace", Delete: "Delete",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Slash: "/", Backslash: "\\", Period: ".", Comma: ",", Semicolon: ";",
  Quote: "'", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`", Home: "Home", End: "End", PageUp: "Page Up",
  PageDown: "Page Down", Insert: "Insert", NumpadEnter: "Num Enter",
};
function codeLabel(k: string): string {
  if (k.startsWith("Shift+")) { const base = k.slice(6); if (base === "Slash" && (layout?.get("Slash") ?? "/") === "/") return "?"; return "⇧" + codeLabel(base); }
  const lay = layout?.get(k);
  if (lay && lay.trim() && !NAMES[k]?.match(/^[A-Z][a-z]/)) return lay.length === 1 ? lay.toUpperCase() : lay;
  if (NAMES[k]) return NAMES[k];
  let m = /^Key([A-Z])$/.exec(k); if (m) return m[1];
  m = /^Digit(\d)$/.exec(k); if (m) return m[1];
  m = /^Numpad(.+)$/.exec(k); if (m) return "Num " + m[1];
  return k.replace(/([a-z])([A-Z])/g, "$1 $2");
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Keydown filter shared by the world listeners: not while typing, not with Ctrl / Alt / Meta. */
export function typingOrChord(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return true;
  const tag = (e.target as HTMLElement)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}
