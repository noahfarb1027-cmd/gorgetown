/**
 * Camera rigs (docs/REFERENCE_SSIM.md "(d) View options", spec "camera rigs"): six views as data plus a small state
 * machine that blends between them and feeds Player's CameraRig every frame.
 *
 *   F cycles Follow → Shoulder → Wide → Telephoto → Overhead · V toggles First person · Q swaps the shoulder side
 *   touch: the camera button cycles, a long press toggles first person · Phone → Settings has the picker, a Camera
 *   motion slider (scales the speed lens kick) and Reduced motion (cuts instead of blends, no kick, no camera lag;
 *   "Auto" follows the system's prefers-reduced-motion).
 *
 * Indoors every rig keeps the room camera (doorway.ts RoomCamera: its fit, lens, collision, shoulder and fade); a rig
 * may only adjust it — Shoulder widens the offset, First person goes to the eyes, Q picks the side. Overhead is
 * outdoors only. Cutscenes (Story Mode shots, activities) own the camera: while one runs the rig is held in a plain
 * third-person pose so the avatar is drawn, and blends back afterwards. The choice is saved in localStorage (gt_cam).
 */
import * as THREE from "three";
import { DEFAULT_RIG, Player, type CameraRig, type Input } from "../player";
import "./view.css";
import { keymap } from "../input/keymap";

export type RigId = "follow" | "shoulder" | "wide" | "telephoto" | "overhead" | "first";
export interface RigSpec {
  id: RigId; label: string; blurb: string;
  /** Vertical lens (degrees), or a horizontal one for ultrawide (converted with the screen's aspect). */
  fov?: number; hfov?: number;
  /** Rest distance (m) and pitch (radians down), and the wheel's zoom range outdoors. */
  dist: number; pitch: number; zoom: [number, number];
  /** Outdoor over-the-shoulder offset (m) and position lag (1/s, 0 = rigid). */
  shoulder: number; lag: number;
  outdoorsOnly?: boolean; first?: boolean;
}
export const RIGS: readonly RigSpec[] = [
  { id: "follow", label: "Follow", blurb: "The everyday chase camera.", fov: 58, dist: 5.2, pitch: 0.32, zoom: [3, 40], shoulder: 0, lag: 0 },
  { id: "shoulder", label: "Shoulder", blurb: "Close over one shoulder (Q swaps the side): crowds, interiors, snowballs.", fov: 50, dist: 2.4, pitch: 0.2, zoom: [1.6, 5], shoulder: 0.5, lag: 0 },
  { id: "wide", label: "Wide", blurb: "A 96° horizontal view for ultrawide screens and sightseeing.", hfov: 96, dist: 4, pitch: 0.28, zoom: [2.5, 14], shoulder: 0, lag: 0 },
  { id: "telephoto", label: "Telephoto", blurb: "A long lens from far back: towers and gorges look like a postcard.", fov: 24, dist: 14, pitch: 0.18, zoom: [8, 30], shoulder: 0, lag: 5 },
  { id: "overhead", label: "Overhead", blurb: "High above for finding your way (outdoors only).", fov: 45, dist: 28, pitch: 1.15, zoom: [15, 60], shoulder: 0, lag: 0, outdoorsOnly: true },
  { id: "first", label: "First person", blurb: "Through your own eyes (V).", fov: 75, dist: 3, pitch: 0.08, zoom: [3, 40], shoulder: 0, lag: 0, first: true },
];
const BY_ID = new Map(RIGS.map((r) => [r.id, r]));
/** F cycles these; first person is V (and the picker). */
export const CYCLE: readonly RigId[] = ["follow", "shoulder", "wide", "telephoto", "overhead"];
const BLEND_S = 0.35, KEY = "gt_cam";
/** Pitch range in first person (look up at a tower, down at your feet); the third-person range is restored after. */
const FP_PITCH: [number, number] = [-1.1, 1.2];

export type ReduceMode = "auto" | "on" | "off";
interface Saved { rig: RigId; motion: number; reduce: ReduceMode; side: 1 | -1 }
/** The numbers that blend between rigs. */
interface Num { fov: number; shoulderOut: number; shoulderIn: number; lag: number; first: number; speedFov: number }

export interface RigHost {
  player: Player; input: Input; camera: THREE.PerspectiveCamera;
  indoor(): boolean;
  /** A cutscene / activity owns the camera now (Story shots, the runner, door fades). */
  cutscene(): boolean;
  /** Keys are ignored now (typing, a panel open, an activity). */
  keysBlocked(): boolean;
  toast(text: string, ms?: number): void;
}

const lerp = THREE.MathUtils.lerp;
const ease = (t: number) => t * t * (3 - 2 * t);

export class CameraRigs {
  rig: RigId = "follow";
  /** Camera motion 0..1.5: scales the speed lens kick. */
  motion = 1;
  reduce: ReduceMode = "auto";
  /** Preferred shoulder side: 1 right, -1 left (Q). */
  side: 1 | -1 = 1;
  private cur: Num;
  private from: Num;
  private t = 1; private t0 = 0;
  /** Outdoor distance / pitch blend (from → the rig's rest pose). */
  private dp: { d0: number; p0: number; d1: number; p1: number; zoom: [number, number] } | null = null;
  private wasIndoor = false; private wasCut = false;
  private fpBase: [number, number] | null = null;
  private btn: HTMLButtonElement | null = null;
  private listeners: (() => void)[] = [];
  private sysReduce = false;

  constructor(private h: RigHost) {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Saved> | null;
      if (s?.rig && BY_ID.has(s.rig)) this.rig = s.rig;
      if (typeof s?.motion === "number" && Number.isFinite(s.motion)) this.motion = THREE.MathUtils.clamp(s.motion, 0, 1.5);
      if (s?.reduce === "on" || s?.reduce === "off" || s?.reduce === "auto") this.reduce = s.reduce;
      if (s?.side === -1) this.side = -1;
    } catch { /* private mode: defaults */ }
    try {
      const mq = matchMedia("(prefers-reduced-motion: reduce)"); this.sysReduce = mq.matches;
      mq.addEventListener?.("change", (e) => { this.sysReduce = e.matches; });
    } catch { /* old browsers */ }
    this.wasIndoor = h.indoor();
    this.cur = this.target(this.wasIndoor, false);
    this.from = { ...this.cur };
    if (!this.wasIndoor) this.restoreOutdoor(true);
    addEventListener("keydown", this.onKey);
    this.mountButton();
  }

  /** Reduced motion now (the setting, or the system's when "Auto"). */
  get reduced() { return this.reduce === "on" || (this.reduce === "auto" && this.sysReduce); }
  get spec(): RigSpec { return BY_ID.get(this.rig)!; }
  onChange(f: () => void) { this.listeners.push(f); }

  /** Switch rig (key, button, picker). Overhead is refused indoors. */
  set(id: RigId, why: "key" | "pick" | "button" = "pick") {
    const r = BY_ID.get(id); if (!r) return false;
    if (r.outdoorsOnly && this.h.indoor()) { this.h.toast(`${r.label} view works outdoors.`, 2600); return false; }
    if (id === this.rig) return true;
    const leavingFp = this.spec.first && !r.first;
    if (r.first && !this.spec.first) { this.lastThird = this.rig; this.h.input.pitch = 0.06; } // eyes: look ahead, not at your feet
    this.rig = id; this.save();
    this.startBlend();
    if (leavingFp) this.endFirstPerson();
    if (!this.h.indoor()) this.restoreOutdoor(false);
    if (why !== "pick") this.h.toast(`View: ${r.label}`, 1400);
    this.paintButton();
    for (const f of this.listeners) f();
    return true;
  }
  /** F: the next rig in the cycle (skipping Overhead indoors). From first person, back to the cycle's first. */
  cycle() {
    const i = CYCLE.indexOf(this.rig as RigId);
    for (let k = 1; k <= CYCLE.length; k++) {
      const id = CYCLE[(i + k + CYCLE.length) % CYCLE.length];
      if (BY_ID.get(id)!.outdoorsOnly && this.h.indoor()) { if (k === 1) this.h.toast("Overhead view works outdoors.", 2000); continue; }
      return this.set(id, "key");
    }
    return false;
  }
  private lastThird: RigId = "follow";
  /** V: first person on / off (back to the last third-person rig). */
  toggleFirst() {
    if (this.rig === "first") return this.set(this.lastThird, "key");
    return this.set("first", "key");
  }
  /** Q: the other shoulder. */
  swapSide() { this.side = this.side > 0 ? -1 : 1; this.save(); this.h.toast(`Shoulder: ${this.side > 0 ? "right" : "left"}`, 1200); }
  setMotion(v: number) { this.motion = THREE.MathUtils.clamp(v, 0, 1.5); this.save(); }
  setReduce(m: ReduceMode) { this.reduce = m; this.save(); }

  /** main.ts after leaving a building: the rig's outdoor zoom range and rest distance (instead of a fixed 3..40). */
  restoreOutdoor(snap: boolean) {
    const r = this.spec, I = this.h.input, d1 = r.first ? I.dist : r.dist, p1 = r.first ? I.pitch : r.pitch;
    if (snap || this.reduced) {
      I.distMin = r.zoom[0]; I.distMax = r.zoom[1]; I.dist = THREE.MathUtils.clamp(d1, r.zoom[0], r.zoom[1]);
      if (!r.first) { I.pitchMin = -0.15; I.pitchMax = 1.25; I.pitch = p1; }
      this.dp = null; return;
    }
    I.distMin = Math.min(I.distMin, r.zoom[0]); I.distMax = Math.max(I.distMax, r.zoom[1]);
    this.dp = { d0: I.dist, p0: I.pitch, d1, p1, zoom: r.zoom };
  }

  /** Every frame, before player.tick: blend, then hand Player its CameraRig. */
  frame(dt: number) {
    const indoor = this.h.indoor(), cut = this.h.cutscene();
    if (indoor !== this.wasIndoor || cut !== this.wasCut) { this.startBlend(); this.wasIndoor = indoor; this.wasCut = cut; }
    // a cutscene shows the avatar from its own camera: hold a plain third-person rig at once (no first person)
    const to = this.target(indoor, cut);
    // wall-clock blend (0.35 s however slow the frames are; the loop caps dt at 50 ms)
    if (cut || this.reduced) this.t = 1; else this.t = Math.min(1, (performance.now() - this.t0) / 1000 / BLEND_S);
    void dt;
    const e = ease(this.t), c = this.cur;
    for (const k of Object.keys(c) as (keyof Num)[]) c[k] = lerp(this.from[k], to[k], e);
    // outdoor distance / pitch toward the rig's rest pose (the wheel and drag take over after)
    const I = this.h.input;
    if (this.dp && !indoor && !cut) {
      const d = this.dp;
      I.dist = lerp(d.d0, d.d1, e); if (!this.spec.first) I.pitch = lerp(d.p0, d.p1, e);
      if (this.t >= 1) { I.distMin = d.zoom[0]; I.distMax = d.zoom[1]; I.dist = THREE.MathUtils.clamp(I.dist, d.zoom[0], d.zoom[1]); this.dp = null; }
    }
    // first person: look up and down freely; whatever range main.ts sets (rooms) is kept for afterwards
    if (this.spec.first && !cut) {
      if (I.pitchMin !== FP_PITCH[0] || I.pitchMax !== FP_PITCH[1]) { this.fpBase = [I.pitchMin, I.pitchMax]; I.pitchMin = FP_PITCH[0]; I.pitchMax = FP_PITCH[1]; }
    } else if (this.fpBase) this.endFirstPerson();
    const rig: Partial<CameraRig> = {
      fov: c.fov, speedFov: c.speedFov, shoulderOut: c.shoulderOut, shoulderIn: c.shoulderIn, lag: c.lag, first: c.first,
      side: this.side, eyeY: this.eyeY(),
    };
    Player.setRig(rig);
  }

  private endFirstPerson() {
    const I = this.h.input, b = this.fpBase ?? (this.h.indoor() ? [0.12, 0.85] : [-0.15, 1.25]);
    I.pitchMin = b[0]; I.pitchMax = b[1]; I.pitch = THREE.MathUtils.clamp(I.pitch, b[0], b[1]);
    this.fpBase = null;
  }

  /** Eye height: 1.62 m on the 1.78 m avatar, scaled with its height offset (Look.h, cm). */
  private eyeY() {
    const hcm = (this.h.player.avatar as unknown as { look?: { h?: number } }).look?.h ?? 0;
    return 1.62 * (1 + (Number.isFinite(hcm) ? hcm : 0) / 178);
  }

  /** The rig's numbers now: outdoors its own; indoors the room camera with the rig's allowed adjustments. */
  private target(indoor: boolean, cut: boolean): Num {
    const r = cut ? BY_ID.get("follow")! : this.spec;
    const motion = this.reduced ? 0 : this.motion;
    const vfov = r.hfov ? Math.min(100, (2 * Math.atan(Math.tan((r.hfov * Math.PI) / 360) / Math.max(0.3, this.h.camera.aspect)) * 180) / Math.PI) : r.fov ?? DEFAULT_RIG.fov;
    return {
      fov: vfov,
      speedFov: DEFAULT_RIG.speedFov * motion,
      shoulderOut: r.shoulder,
      shoulderIn: r.id === "shoulder" ? 0.5 : DEFAULT_RIG.shoulderIn,
      lag: this.reduced || indoor ? 0 : r.lag,
      first: r.first ? 1 : 0,
    };
  }
  private startBlend() {
    this.from = { ...this.cur }; this.t = 0; this.t0 = performance.now();
    if (this.reduced) this.h.player.snapCamera();
  }
  private save() {
    try { localStorage.setItem(KEY, JSON.stringify({ rig: this.rig, motion: this.motion, reduce: this.reduce, side: this.side } satisfies Saved)); } catch { /* private mode */ }
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return; // F also throws snowballs (events/snowball.ts)
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    // keymap.ts (rebindable; defaults F, V, Q)
    const a = keymap.matches("view", e) ? 0 : keymap.matches("firstPerson", e) ? 1 : keymap.matches("shoulder", e) ? 2 : -1;
    if (a < 0) return;
    if (this.h.keysBlocked() || this.h.cutscene()) return;
    if (a === 0) this.cycle(); else if (a === 1) this.toggleFirst(); else this.swapSide();
  };

  // ── touch / desktop button: tap cycles, long press toggles first person ──
  private mountButton() {
    const b = document.createElement("button");
    b.type = "button"; b.className = "gt-cam-btn"; b.setAttribute("aria-label", `Camera view (${keymap.short("view")}; hold for first person)`);
    let timer = 0, long = false;
    b.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); long = false; timer = window.setTimeout(() => { long = true; this.toggleFirst(); }, 520); });
    const up = (e: PointerEvent) => { e.stopPropagation(); clearTimeout(timer); if (!long && e.type === "pointerup" && !this.h.cutscene()) this.cycle(); };
    b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
    document.body.appendChild(b); this.btn = b; this.paintButton(); keymap.onChange(() => this.paintButton());
  }
  private paintButton() {
    if (!this.btn) return;
    const touch = matchMedia("(pointer: coarse)").matches;
    this.btn.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.4"/></svg><span>${this.spec.label}</span>${touch ? "" : keymap.kbd("view")}`;
    this.btn.title = `${this.spec.label} view — ${keymap.short("view")} cycles, ${keymap.short("firstPerson")} first person, ${keymap.short("shoulder")} swaps shoulder`;
  }
  /** Hide the button while the HUD is hidden (activities, photo mode). */
  setButtonShown(v: boolean) { if (this.btn) this.btn.hidden = !v; }

  /** Phone → Settings: the camera section (picker, motion slider, reduced motion). */
  renderSettings(el: HTMLElement) {
    const box = document.createElement("div"); box.className = "gt-cam-set";
    const paint = () => {
      box.innerHTML = `
        <div class="ph-stat"><span>Camera view</span><select class="gt-cam-sel" aria-label="Camera view">${RIGS.map((r) => `<option value="${r.id}"${r.id === this.rig ? " selected" : ""}>${r.label}</option>`).join("")}</select></div>
        <p class="ph-s">${this.spec.blurb} Keys: ${keymap.short("view")} cycles views, ${keymap.short("firstPerson")} first person, ${keymap.short("shoulder")} swaps shoulder.</p>
        <div class="ph-stat"><span>Camera motion</span><input type="range" class="gt-cam-motion" min="0" max="150" step="5" value="${Math.round(this.motion * 100)}" aria-label="Camera motion"${this.reduced ? " disabled" : ""}></div>
        <div class="ph-stat"><span>Reduced motion</span><span class="ph-seg">${(["auto", "on", "off"] as ReduceMode[]).map((m) => `<button data-rm="${m}" class="${this.reduce === m ? "on" : ""}">${m === "auto" ? `Auto${this.sysReduce ? " (on)" : ""}` : m === "on" ? "On" : "Off"}</button>`).join("")}</span></div>`;
      box.querySelector<HTMLSelectElement>(".gt-cam-sel")!.onchange = (e) => { if (!this.set((e.target as HTMLSelectElement).value as RigId, "pick")) paint(); };
      box.querySelector<HTMLInputElement>(".gt-cam-motion")!.oninput = (e) => this.setMotion(+(e.target as HTMLInputElement).value / 100);
      box.querySelectorAll<HTMLButtonElement>("[data-rm]").forEach((b) => (b.onclick = () => { this.setReduce(b.dataset.rm as ReduceMode); paint(); }));
    };
    paint(); this.onChange(() => { if (box.isConnected) paint(); });
    el.appendChild(box);
  }

  /** QA (scripts/qa/views.cjs). */
  debug() { return { rig: this.rig, t: this.t, cur: { ...this.cur }, side: this.side, motion: this.motion, reduced: this.reduced, dist: this.h.input.dist, pitch: this.h.input.pitch, range: [this.h.input.distMin, this.h.input.distMax, this.h.input.pitchMin, this.h.input.pitchMax] }; }
}
