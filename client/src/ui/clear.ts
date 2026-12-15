/**
 * Keep floating event cards (the snowball scoreboard, challenge cards) clear of the minimap (ui/minimap.ts, top right
 * under the status chips) and of the Story tracker card (story/hud.ts, top left). Their CSS places them where they look
 * best on a roomy screen; when that box would touch one of those, the card moves: under the minimap, else under
 * everything it touches, else to the minimap's left (short / landscape phone screens); also clear of the camera chip
 * and the touch buttons, going compact (.is-tight) when only that fits.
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

/** On-screen controls a card must not cover either: camera chip, touch jump / run / throw buttons. */
const CONTROLS = ".gt-cam-btn, .jump-btn, .boost-btn, .gt-snow-btn";
const over = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Re-place one card now. */
export function placeClear(el: HTMLElement) {
  const s = el.style;
  s.top = s.right = s.left = s.transform = s.maxWidth = "";
  el.classList.remove("is-tight");
  if (el.hidden || !el.isConnected) return;
  const mm = box(document.querySelector<HTMLElement>(".gt-mm"));
  const avoid = [mm, box(document.querySelector<HTMLElement>(".sy-tracker"))].filter((r): r is DOMRect => !!r);
  const ctrls = [...document.querySelectorAll<HTMLElement>(CONTROLS)].map(box).filter((r): r is DOMRect => !!r);
  const r0 = el.getBoundingClientRect();
  if (!r0.width) return;
  const clearOf = (r: DOMRect, reserve: number) => !avoid.some((a) => hits(r, a)) && !ctrls.some((c) => over(r, c)) && r.bottom <= innerHeight - reserve && r.left >= 0;
  if (clearOf(r0, 0)) return;
  if (!mm) { if (avoid.length) s.top = `${avoid[0].bottom + GAP}px`; return; } // only the tracker: under it
  const reset = () => { s.top = s.right = s.left = s.transform = s.maxWidth = ""; };
  // under something: keep above the bottom controls; beside the minimap (right column) the controls are further right
  const tries: (() => number)[] = [
    // 1. straight under the minimap, same horizontal place
    () => { s.top = `${mm.bottom + GAP}px`; return BOTTOM_RESERVE; },
    // 2. under everything it touches there
    () => { s.top = `${mm.bottom + GAP}px`; const r = el.getBoundingClientRect(), under = avoid.filter((a) => hits(r, a));
      s.top = `${Math.max(mm.bottom, ...under.map((a) => a.bottom)) + GAP}px`; return BOTTOM_RESERVE; },
    // 3. beside the minimap, to its left, from its top (and left of any control it would cover)
    () => {
      let edge = mm.left - GAP;
      for (let i = 0; i < 3; i++) {
        const room = edge - 12;
        if (room < Math.min(r0.width, 180)) return Infinity;
        s.left = "auto"; s.transform = "none"; s.right = `${innerWidth - edge}px`; s.top = `${Math.max(8, mm.top)}px`;
        s.maxWidth = room < r0.width ? `${room}px` : "";
        const r = el.getBoundingClientRect(), c = ctrls.filter((b) => over(r, b));
        if (!c.length) break;
        edge = Math.min(...c.map((b) => b.left)) - GAP;
      }
      return 8;
    },
  ];
  // full size first, then the compact card (.is-tight) when nothing fits
  for (const tight of [false, true]) {
    el.classList.toggle("is-tight", tight);
    for (const t of tries) { reset(); const reserve = t(); if (reserve !== Infinity && clearOf(el.getBoundingClientRect(), reserve)) return; }
  }
  // 4. nothing fits cleanly (tiny screens): compact, under the minimap — never over it
  reset(); s.top = `${mm.bottom + GAP}px`;
}

/** Keep `el` clear of the minimap (and the Story tracker) while it shows; returns a stop function. */
export function keepClearOfMinimap(el: HTMLElement) {
  watched.add(el);
  if (!timer) timer = window.setInterval(() => { for (const e of watched) if (!e.isConnected) watched.delete(e); else placeClear(e); }, 250);
  return () => { watched.delete(el); };
}
