/**
 * Story texts arrive one at a time (docs/STORY.md §9b). Every story text goes through this queue: a "major" text
 * (it starts a quest, or asks you something) becomes the phone pop-up; a "minor" one (a reply, a quest's thank-you,
 * the weather, a side-quest invite) is a toast. Deliveries are spaced — a pop-up at least 2.5 s after the last text,
 * a toast at least 6 s — and nothing is delivered while a card, cinematic or minigame is up. Pure queue, no DOM.
 */
export interface QueuedText {
  from: string; text: string; major: boolean;
  /** the quest it opens (one pending text per quest) */
  q?: string;
  /** an orientation text: delivered even while the orientation holds other texts back */
  tut?: boolean;
  /** pop-up replies (the orientation's own text) */
  replies?: { id: string; label: string }[];
}

export const GAP_MAJOR = 2500, GAP_MINOR = 6000;

export class TextQueue {
  items: QueuedText[] = [];
  lastAt = -1e9;
  /** QA: every delivery (performance.now ms) */
  log: { at: number; from: string; major: boolean; text: string }[] = [];
  has(q: string) { return this.items.some((t) => t.q === q); }
  push(t: QueuedText) { if (t.q && this.has(t.q)) return; this.items.push(t); }
  get size() { return this.items.length; }
  /** The next text that may go out now (removed from the queue), honouring the gaps; `holdMinor` keeps minor
   *  non-orientation texts waiting (the orientation's first steps). */
  next(now: number, holdMinor: boolean): QueuedText | null {
    const i = this.items.findIndex((t) => t.major || t.tut || !holdMinor);
    if (i < 0) return null;
    const t = this.items[i];
    if (now - this.lastAt < (t.major ? GAP_MAJOR : GAP_MINOR)) return null;
    this.items.splice(i, 1); this.lastAt = now;
    this.log.push({ at: now, from: t.from, major: t.major, text: t.text.slice(0, 60) });
    if (this.log.length > 200) this.log.shift();
    return t;
  }
  clear() { this.items = []; }
}
