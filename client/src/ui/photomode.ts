/**
 * Photo mode (docs/GAME-AUDIT.md "Photo mode"): the Photograph button / P hides the HUD and hands the view to a free
 * camera (camera/photocam.ts) until Done / Esc. A shutter button, or P again, takes the picture (ui/photo.ts sheet);
 * closing the sheet comes back here for another.
 *
 *   desktop  drag: orbit · the move keys (W A S D, rebindable): move · Q / E: down / up · Shift: faster ·
 *            wheel: closer / further · right-drag: move · P: shoot · Esc: done
 *   touch    one finger: orbit · two fingers: move (drag) and closer / further (pinch)
 *
 * Like a minigame, photo mode takes the whole keyboard while it is open (input/keymap.ts "one key, one meaning": no
 * campus action fires underneath, so Q / E here are stage-local keys and never collide with Swap shoulder / Interact).
 */
import { keymap } from "../input/keymap";
import { lookSettings } from "../feel/settings";
import type { FreeCam } from "../camera/photocam";
import { el, esc } from "./dom";
import "./photomode.css";

export interface PhotoModeOpts {
  cam: FreeCam;
  parent: HTMLElement;
  touch: boolean;
  /** Take the photograph (hide this layer first). Resolves when its sheet is closed. */
  shoot(): Promise<void>;
  /** Photo mode ended (Done, Esc, or the camera aborted). */
  done(): void;
}

const STAGE = { down: "KeyQ", up: "KeyE" } as const;

export function photoMode(o: PhotoModeOpts) {
  const { cam } = o;
  const mk = (id: "forward" | "left" | "back" | "right") => esc(keymap.short(id));
  const hint = o.touch
    ? `<span>Drag to orbit</span><span>Two fingers to move</span><span>Pinch to zoom</span>`
    : `<span>Drag to orbit</span><span><kbd>${mk("forward")}</kbd><kbd>${mk("left")}</kbd><kbd>${mk("back")}</kbd><kbd>${mk("right")}</kbd> move</span><span><kbd>Q</kbd><kbd>E</kbd> down / up</span><span>Wheel to zoom</span><span><kbd>${esc(keymap.short("photo"))}</kbd> shoot · <kbd>Esc</kbd> done</span>`;
  const box = el("div", "gt-pm" + (o.touch ? " is-touch" : ""), `
    <p class="gt-pm-k">Photo mode</p>
    <p class="gt-pm-hint">${hint}</p>
    <div class="gt-pm-bar">
      <button type="button" class="gt-pm-b" data-a="reset">Reset</button>
      <button type="button" class="gt-pm-shoot" data-a="shoot" aria-label="Take the photograph (${esc(keymap.short("photo"))})"><i></i></button>
      <button type="button" class="gt-pm-b" data-a="done">Done</button>
    </div>`);
  box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Photo mode");
  o.parent.appendChild(box);
  document.body.classList.add("gt-pm-on"); // every other overlay in #ui (tips card, trackers) steps aside

  let busy = false, closed = false;
  const down = new Set<string>();
  const mover = () => {
    const h = (id: Parameters<typeof keymap.held>[0]) => (keymap.held(id, down) ? 1 : 0);
    const own = (c: string) => down.has(c) && !(["forward", "back", "left", "right"] as const).some((a) => keymap.usesCode(a, c));
    cam.setMove(h("right") - h("left"), h("forward") - h("back"), (own(STAGE.up) ? 1 : 0) - (own(STAGE.down) ? 1 : 0), keymap.held("run", down));
  };
  const shoot = async () => {
    if (busy || closed) return;
    busy = true; down.clear(); mover();
    box.hidden = true;
    try { await o.shoot(); } finally { busy = false; if (!closed) { box.hidden = false; box.querySelector<HTMLButtonElement>('[data-a="shoot"]')?.focus({ preventScroll: true }); } }
  };
  const close = () => {
    if (closed) return;
    closed = true; cam.exit();
    removeEventListener("keydown", onKey, true); removeEventListener("keyup", onUp, true); removeEventListener("blur", onBlur);
    box.remove(); document.body.classList.remove("gt-pm-on"); o.done();
  };
  cam.onAbort = close;

  // ── keyboard: capture phase, nothing underneath hears it (the sheet's own Esc passes while it is open) ──
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (busy) { if (e.code !== "Escape") e.stopImmediatePropagation(); return; } // the photo sheet is open: its keys only
    e.stopImmediatePropagation();
    if (e.code === "Escape") { e.preventDefault(); return close(); }
    if (keymap.matches("photo", e)) { e.preventDefault(); if (!e.repeat) shoot(); return; }
    if (e.code === "Tab" || e.code === "Enter" || e.code === "Space") return; // focus / buttons keep working
    down.add(e.code); mover(); e.preventDefault();
  };
  const onUp = (e: KeyboardEvent) => { if (down.delete(e.code)) mover(); }; // keyups still reach the game (it lets go)
  const onBlur = () => { down.clear(); mover(); };
  addEventListener("keydown", onKey, true); addEventListener("keyup", onUp, true); addEventListener("blur", onBlur);

  // ── pointers: one = orbit (right mouse button = move), two = move + pinch ──
  const pts = new Map<number, { x: number; y: number; b: number }>();
  let pair: { mx: number; my: number; d: number } | null = null;
  const pairOf = () => { const [a, b] = [...pts.values()]; return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }; };
  box.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button") || pts.size >= 2) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button });
    try { box.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    pair = pts.size === 2 ? pairOf() : null;
    e.preventDefault();
  });
  box.addEventListener("pointermove", (e) => {
    const q = pts.get(e.pointerId); if (!q) return;
    const dx = e.clientX - q.x, dy = e.clientY - q.y;
    q.x = e.clientX; q.y = e.clientY;
    if (pts.size === 2 && pair) {
      const n = pairOf();
      cam.pan(n.mx - pair.mx, n.my - pair.my);
      cam.dolly(pair.d / n.d);
      pair = n;
    } else if (pts.size === 1) {
      if (q.b === 2) cam.pan(dx, dy);
      else cam.orbit(dx * lookSettings.sens, dy * lookSettings.sens * lookSettings.ySign);
    }
  });
  const lift = (e: PointerEvent) => { if (pts.delete(e.pointerId)) pair = pts.size === 2 ? pairOf() : null; };
  box.addEventListener("pointerup", lift); box.addEventListener("pointercancel", lift); box.addEventListener("lostpointercapture", lift);
  box.addEventListener("contextmenu", (e) => e.preventDefault());
  box.addEventListener("wheel", (e) => { e.preventDefault(); cam.dolly(Math.exp(clampN(e.deltaY, -200, 200) * 0.0015)); }, { passive: false });
  box.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>("[data-a]")?.dataset.a;
    if (a === "shoot") shoot(); else if (a === "done") close(); else if (a === "reset") cam.reset();
  });

  return { close, shoot, el: box, get busy() { return busy; } };
}
const clampN = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
