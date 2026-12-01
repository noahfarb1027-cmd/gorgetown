/**
 * Phone Inbox (BACKLOG P2): a history of the texts that otherwise only flash by as 📱 toasts —
 * mission texts, story NPC texts, random-event alerts (free food, a lost visitor, Trivia Night, Dragon Day)
 * and friend invites. Each source calls `inbox.push(...)` next to its toast; the Phone's Inbox tab renders it.
 * Kept in localStorage (newest ~100), with an unread count for the phone button and the tab.
 */
import { gameNow } from "../world/sky";
import { storyActive } from "../story/lock";

export type InboxKind = "mission" | "story" | "event" | "friend";
export interface InboxMsg {
  id: number;
  kind: InboxKind;
  from: string;
  text: string;
  /** Real time (ms since epoch). */
  at: number;
  /** Game clock when it arrived (Story Mode's date or the live Ithaca clock), e.g. "Tue 3:42 PM". */
  clock: string;
  /** Optional world position for "Show on map". */
  x?: number; z?: number;
  read?: boolean;
}

const KEY = "gt_inbox", MAX = 100;
/** Senders of the old free-roam mission texts, which were written as Story Mode's cast (your RA, pre-med Jordan…).
 *  Saved inboxes still hold them; those missions now text as neutral campus senders, so the old copies stay hidden. */
const LEGACY_PERSONA = /^(Maya \(your RA\)|Jordan \(pre-med|Sam \(Engineering|Priya \(Hotelie\)|Dev \(hockey superfan\))/;
const legacy = (m: InboxMsg) => m.kind === "mission" && LEGACY_PERSONA.test(m.from);
const fmt = new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

function load(): InboxMsg[] {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? "[]"); if (!Array.isArray(a)) return [];
    const ok = a.filter((m) => m && typeof m.text === "string");
    if (ok.length > MAX) { const keep = ok.slice(-MAX); localStorage.setItem(KEY, JSON.stringify(keep)); return keep; }
    return ok;
  }
  catch { return []; }
}

class Inbox {
  private msgs: InboxMsg[] = load();
  private subs = new Set<() => void>();
  /** MODES: re-read once the landing has picked a mode (texts are per character, mode.ts scopeStory). */
  reload() { this.msgs = load(); }

  /** Add a message (`from` is the sender's display name). Duplicates arriving within 2 s are dropped. */
  push(m: { kind: InboxKind; from: string; text: string; x?: number; z?: number; /** file it as already read (an old save catching up) */ read?: boolean }) {
    const now = Date.now(), last = this.msgs[this.msgs.length - 1];
    if (last && last.text === m.text && last.from === m.from && now - last.at < 2000) return;
    let clock = ""; try { clock = fmt.format(gameNow()); } catch { /* ignore */ }
    const msg: InboxMsg = { id: (last?.id ?? 0) + 1, kind: m.kind, from: m.from, text: m.text, at: now, clock };
    if (Number.isFinite(m.x) && Number.isFinite(m.z)) { msg.x = m.x; msg.z = m.z; }
    if (m.read) msg.read = true;
    this.msgs.push(msg);
    if (this.msgs.length > MAX) this.msgs.splice(0, this.msgs.length - MAX);
    this.save();
  }
  /**
   * Paced delivery (free-roam mission texts): queue a text; one goes out at a time, at least `gap` ms after the last
   * (toast via `show`, then into the Inbox), so finishing several mission steps at once never floods the screen.
   */
  later(m: { kind: InboxKind; from: string; text: string; x?: number; z?: number }, show?: (m: { from: string; text: string }) => void, gap = 8000) {
    if (this.queue.some((q) => q.m.text === m.text && q.m.from === m.from)) return;
    this.queue.push({ m, show, gap });
    if (!this.timer) this.timer = window.setInterval(() => this.pump(), 500);
    this.pump();
  }
  get queued() { return this.queue.length; }
  private queue: { m: { kind: InboxKind; from: string; text: string; x?: number; z?: number }; show?: (m: { from: string; text: string }) => void; gap: number }[] = [];
  private timer = 0; private lastOut = -1e9;
  private pump() {
    const q = this.queue[0];
    if (!q) { clearInterval(this.timer); this.timer = 0; return; }
    if (performance.now() - this.lastOut < q.gap) return;
    this.queue.shift(); this.lastOut = performance.now();
    try { q.show?.(q.m); } catch (e) { console.error(e); }
    this.push(q.m);
  }
  /** Newest first. */
  list(): readonly InboxMsg[] { return this.visible().reverse(); }
  get unread() { let n = 0; for (const m of this.visible()) if (!m.read) n++; return n; }
  markAllRead() { if (!this.unread) return; for (const m of this.visible()) m.read = true; this.save(); }
  /** What this mode may show: free roam leaves out Story Mode's texts (story/lock.ts storyActive; they come back
   *  when the story resumes), and neither mode shows the legacy persona mission texts. */
  private visible(): InboxMsg[] { const story = storyActive(); return this.msgs.filter((m) => !legacy(m) && (story || m.kind !== "story")); }
  clear() { this.msgs = []; this.save(); }
  /** Called after every change; returns an unsubscribe. */
  onChange(f: () => void) { this.subs.add(f); return () => this.subs.delete(f); }

  private save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.msgs)); } catch { /* quota / private mode: keep in memory */ }
    for (const f of this.subs) { try { f(); } catch (e) { console.error(e); } }
  }
}

export const inbox = new Inbox();

/** "just now" / "5 min ago" / "3 h ago" / "2 d ago". */
export function ago(at: number, now = Date.now()) {
  const s = Math.max(0, (now - at) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
