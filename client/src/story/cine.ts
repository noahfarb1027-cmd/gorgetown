/**
 * Story camera director (docs/STORY.md §3, §14): short scripted camera moves over the live world — the move-in sweep
 * (establishing shot of your actual hall → its doorway → your room) and the senior "last walk" montage. The engine
 * calls `apply()` every frame after the player has placed the camera and before the frame renders, so a shot simply
 * overrides the camera for that frame; when nothing plays, the player's camera is untouched.
 * The letterbox overlay (`cineOverlay`) is skippable with any key, click or tap.
 */
import * as THREE from "three";
import "./story.css";
import { esc, overlayGuard } from "./ui";

/** A shot: called each frame with eased progress u ∈ [0, 1]; it positions the camera. */
export type Shot = { dur: number; run(u: number, cam: THREE.PerspectiveCamera): void; ease?: (k: number) => number };
export const smooth = (k: number) => k * k * (3 - 2 * k);
export const easeOut = (k: number) => 1 - (1 - k) * (1 - k);

/** Straight move from (p0 looking at l0) to (p1 looking at l1). */
export function move(dur: number, p0: THREE.Vector3, l0: THREE.Vector3, p1: THREE.Vector3, l1: THREE.Vector3, ease = smooth): Shot {
  const p = new THREE.Vector3(), l = new THREE.Vector3();
  return { dur, ease, run: (u, cam) => { cam.position.copy(p.lerpVectors(p0, p1, u)); cam.lookAt(l.lerpVectors(l0, l1, u)); } };
}
/** Orbit around `c` at radius r and height h, from angle a0 to a1 (radians), looking at c + look. */
export function orbit(dur: number, c: THREE.Vector3, r: number, h: number, a0: number, a1: number, look = 2): Shot {
  const t = new THREE.Vector3();
  return { dur, ease: (k) => k, run: (u, cam) => { const a = a0 + (a1 - a0) * u; cam.position.set(c.x + Math.cos(a) * r, c.y + h, c.z + Math.sin(a) * r); cam.lookAt(t.set(c.x, c.y + look, c.z)); } };
}
/**
 * Relative dolly: keeps the orientation the player's camera has this frame and slides along its line to the head,
 * from k0 to k1 of the normal distance (k < 1 = closer). Safe indoors: the camera only ever moves toward the head.
 */
export function dolly(dur: number, head: () => THREE.Vector3, k0: number, k1: number): Shot {
  const d = new THREE.Vector3();
  return { dur, ease: easeOut, run: (u, cam) => { const h = head(), k = k0 + (k1 - k0) * u; d.subVectors(cam.position, h).multiplyScalar(k); cam.position.copy(h).add(d); } };
}

export class CineCam {
  private q: Shot[] = [];
  private t = 0;
  private last = 0;
  /** the first frame of a shot only starts its clock (a hitch before it must not eat the shot) */
  private fresh = true;
  /** QA / screenshots: hold the current pose (the shot keeps its place). */
  paused = false;
  private done: (() => void) | null = null;
  constructor(private getCam: () => THREE.PerspectiveCamera | null) {}
  get playing() { return this.q.length > 0; }
  /** Play shots in order; resolves when the last ends (or stop()). */
  play(shots: Shot[]): Promise<void> {
    this.finish();
    this.q = shots.slice(); this.t = 0; this.last = performance.now(); this.fresh = true;
    return new Promise((res) => { this.done = res; if (!this.q.length) this.finish(); });
  }
  stop() { this.q = []; this.finish(); }
  /** QA: end the current shot now (the next one starts where it would have). */
  next() { const s = this.q[0], cam = this.getCam(); if (!s) return; if (cam) s.run(1, cam); this.q.shift(); this.t = 0; this.fresh = true; if (!this.q.length) this.finish(); }
  /** QA: jump within the current shot (u ∈ [0, 1]). */
  seek(u: number) { const s = this.q[0]; if (s) this.t = Math.max(0, Math.min(0.999, u)) * s.dur; }
  private finish() { const d = this.done; this.done = null; d?.(); }
  /** Every frame (after the player placed the camera, before render). Runs on wall-clock time, not the capped frame
   * dt, so a shot lasts as long on a slow GPU as on a fast one (the sweep stays under 8 s). */
  apply() {
    const s = this.q[0]; if (!s) return;
    const cam = this.getCam(); if (!cam) { this.stop(); return; }
    const now = performance.now(); this.t += this.fresh || this.paused ? 0 : Math.min(1, (now - this.last) / 1000); this.fresh = false; this.last = now;
    const k = Math.min(1, this.t / s.dur);
    s.run((s.ease ?? smooth)(k), cam);
    cam.updateMatrixWorld();
    if (k >= 1) { this.q.shift(); this.t = 0; this.last = performance.now(); if (!this.q.length) this.finish(); }
  }
}

/** Letterbox overlay with captions + a black fade; any key / click / tap (or the Skip button) calls onSkip once. */
export function cineOverlay(onSkip: () => void) {
  const el = document.createElement("div"); el.className = "sy-cine sy-sweep";
  el.innerHTML = `<div class="sy-sweep-fade"></div><button class="sy-cine-skip">Skip ›</button><div class="sy-cine-t"><div class="sy-k"></div><p></p><small></small></div>`;
  let skipped = false;
  const skip = () => { if (skipped) return; skipped = true; onSkip(); };
  const close0 = overlayGuard(el, () => skip());
  document.body.classList.add("sy-cine-on"); // hides world prompts + the tracker under the letterbox
  const close = () => { document.body.classList.remove("sy-cine-on"); close0(); };
  el.addEventListener("pointerdown", () => skip());
  const k = el.querySelector<HTMLElement>(".sy-k")!, sm = el.querySelector("small")!, fade = el.querySelector<HTMLElement>(".sy-sweep-fade")!;
  let p = el.querySelector("p")!;
  return {
    el,
    caption(kicker: string, line: string, sub = "") {
      k.textContent = kicker; sm.innerHTML = esc(sub);
      const np = document.createElement("p"); np.textContent = line; p.replaceWith(np); p = np; // fresh <p> restarts the fade-in
    },
    /** Fade to black (1) or back (0) over ms. */
    fade(to: 0 | 1, ms = 420) { fade.style.transition = `opacity ${ms}ms ease`; fade.style.opacity = String(to); return new Promise<void>((r) => setTimeout(r, ms)); },
    close() { el.style.transition = "opacity .35s"; el.style.opacity = "0"; setTimeout(close, 330); },
    get skipped() { return skipped; },
  };
}

/** Guided "unpack" coach for the dorm-room builder: a small card + a pulsing highlight on the button to press next. */
export class UnpackCoach {
  private el: HTMLElement | null = null;
  private key = "";
  show(placed: number, need: number) {
    const ui = document.querySelector(".dm-ui");
    const toggle = ui?.querySelector<HTMLElement>("[data-a=toggle]") ?? null;
    const holding = ui?.querySelector<HTMLElement>(".dm-tool [data-a=place]") ?? null;
    const open = !!toggle?.classList.contains("on");
    const list = ui?.querySelector<HTMLElement>(".dm-list") ?? null;
    const touch = matchMedia?.("(pointer: coarse)").matches;
    const tap = touch ? "Tap" : "Click";
    let step: number, text: string, target: HTMLElement | null;
    if (holding) { step = 3; text = `${tap} the floor to set it down — posters and pennants go on a wall.${touch ? "" : " R rotates."} Then ${tap.toLowerCase()} Place.`; target = holding; }
    else if (open) { step = 2; text = placed ? "One more. The desk lamp looks good on the desk; the pennant wants a wall." : "Your move-in box is here: pick the pennant, the lake print, the desk lamp or the succulents."; target = list?.querySelector<HTMLElement>(".dm-item:not([disabled])") ?? list; }
    else { step = 1; text = `${tap} Decorate (bottom left) to open your move-in box.`; target = toggle; }
    if (!this.el) {
      this.el = document.createElement("div"); this.el.className = "sy-coach"; this.el.setAttribute("role", "status");
      (document.getElementById("ui") ?? document.body).appendChild(this.el);
    }
    const key = `${step}|${placed}|${text}`;
    if (key !== this.key) {
      this.key = key;
      this.el.innerHTML = `<div class="sy-k">UNPACK · ${Math.min(placed, need)} OF ${need} PLACED</div><p><b>Step ${step}.</b> ${esc(text)}</p><div class="sy-coach-dots">${[1, 2, 3].map((n) => `<i class="${n <= step ? "on" : ""}"></i>`).join("")}</div>`;
    }
    document.querySelectorAll(".sy-hl").forEach((n) => { if (n !== target) n.classList.remove("sy-hl"); });
    target?.classList.add("sy-hl");
  }
  hide() {
    if (!this.el) return;
    this.el.remove(); this.el = null; this.key = "";
    document.querySelectorAll(".sy-hl").forEach((n) => n.classList.remove("sy-hl"));
  }
  get visible() { return !!this.el; }
}
