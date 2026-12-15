/**
 * Keep floating event cards (the snowball scoreboard, challenge cards) clear of the minimap (ui/minimap.ts, top right
 * under the status chips) and of the Story tracker card (story/hud.ts, top left). Their CSS places them where they look
 * best on a roomy screen; when that box would touch one of those, the card moves: under the minimap, else under
 * everything it touches, else to the minimap's left (short / landscape phone screens).
 * Checked four times a second for each watched card that is showing (DOM reads stay out of the frame path); the moves
 * are inline styles, written and measured in one task, so nothing flickers.
 */
const GAP = 10, BOTTOM_RESERVE = 150; // clear of the bottom controls (joystick, jump / throw buttons)
const watched = new Set<HTMLElement>();
let timer = 0;

function box(el: HTMLElement | null): DOMRect | null {
  if (!el || !el.isConnected || el.hidden || el.classList.contains("is-off")) return null;
  const cs = getComputedStyle(el);
  if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) return null;
  const r = el.getBoundingClientRect();
  return r.width && r.height ? r : null;
}
const hits = (a: DOMRect, b: DOMRect) => a.left < b.right + GAP && b.left - GAP < a.right && a.top < b.bottom + GAP && b.top - GAP < a.bottom;

/** Re-place one card now. */
export function placeClear(el: HTMLElement) {
  const s = el.style;
  s.top = s.right = s.left = s.transform = s.maxWidth = "";
  if (el.hidden || !el.isConnected) return;
  const mm = box(document.querySelector<HTMLElement>(".gt-mm"));
  const avoid = [mm, box(document.querySelector<HTMLElement>(".sy-tracker"))].filter((r): r is DOMRect => !!r);
  if (!avoid.length) return;
  const r0 = el.getBoundingClientRect();
  if (!r0.width) return;
  // under something: keep above the bottom controls; beside the minimap (right column) the controls are further right
  const clear = (reserve = BOTTOM_RESERVE) => { const r = el.getBoundingClientRect(); return !avoid.some((a) => hits(r, a)) && r.bottom <= innerHeight - reserve; };
  if (!avoid.some((a) => hits(r0, a))) return;
  // 1. straight under the minimap, same horizontal place; 2. under everything it touched there
  if (mm) {
    s.top = `${mm.bottom + GAP}px`; if (clear()) return;
    const r = el.getBoundingClientRect(), under = avoid.filter((a) => hits(r, a));
    if (under.length) { s.top = `${Math.max(...under.map((a) => a.bottom)) + GAP}px`; if (clear()) return; }
    // 3. beside the minimap, to its left, from its top
    const room = mm.left - GAP - 12;
    if (room >= Math.min(r0.width, 180)) {
      s.left = "auto"; s.transform = "none"; s.right = `${innerWidth - mm.left + GAP}px`; s.top = `${Math.max(8, mm.top)}px`;
      if (room < r0.width) s.maxWidth = `${room}px`;
      if (clear(8)) return;
    }
    // 4. nothing fits cleanly (tiny screens): under the minimap — never over it
    s.left = s.right = s.transform = s.maxWidth = ""; s.top = `${mm.bottom + GAP}px`;
    return;
  }
  // no minimap showing, only the tracker: under it
  s.top = `${avoid[0].bottom + GAP}px`;
}

/** Keep `el` clear of the minimap (and the Story tracker) while it shows; returns a stop function. */
export function keepClearOfMinimap(el: HTMLElement) {
  watched.add(el);
  if (!timer) timer = window.setInterval(() => { for (const e of watched) if (!e.isConnected) watched.delete(e); else placeClear(e); }, 250);
  return () => { watched.delete(el); };
}
