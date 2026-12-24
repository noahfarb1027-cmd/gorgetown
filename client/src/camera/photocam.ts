/**
 * Photo mode's free camera (docs/GAME-AUDIT.md "Photo mode"; the controls are ui/photomode.ts).
 *
 * While photo mode is open the gameplay camera stops being placed by the player: this one orbits a focus point that
 * starts where the view was looking, so entering changes nothing on screen. Drag orbits it, the move keys / two
 * fingers move the focus, Q / E lower and raise it, the wheel / a pinch moves the camera in and out.
 *
 * Kept sane every frame: the focus and the camera stay within `radius()` of the player's head (25 m outdoors, a few
 * metres indoors), the focus is clipped from the head and the camera from the focus with the same wall / floor clip
 * the gameplay camera uses (world.clipCamera outdoors, the room camera indoors), so the camera never ends up inside a
 * building, under the ground or out through a room's wall. The player stands still (no input reaches it).
 */
import * as THREE from "three";

export interface PhotoCamHost {
  camera: THREE.PerspectiveCamera;
  /** The player's head now (the centre of the allowed sphere and where clipping starts). */
  head(out: THREE.Vector3): THREE.Vector3;
  /** Pull `to` back toward `from` so nothing solid stands between them, and keep it above the floor (mutates `to`). */
  clip(from: THREE.Vector3, to: THREE.Vector3): void;
  /** How far (m) the focus and the camera may get from the head. */
  radius(): number;
  /** Photo mode may run now (no activity, cutscene or door transition). */
  allowed(): boolean;
  /** Photo mode just opened (let go of held input). */
  begin?(): void;
  /** Each frame while active, after the camera is placed (show the avatar whole: no first-person hide, no fade). */
  placed?(): void;
}

export interface FreeCam {
  readonly active: boolean;
  enter(): boolean;
  exit(): void;
  /** Orbit by a screen drag (px). */
  orbit(dx: number, dy: number): void;
  /** Move the focus along the ground by a screen drag (px): right / forward. */
  pan(dx: number, dy: number): void;
  /** Multiply the camera's distance from the focus (< 1 = closer). */
  dolly(k: number): void;
  /** Held movement now, each -1..1 (x right, y forward, z up); fast = the run key. */
  setMove(x: number, y: number, z: number, fast: boolean): void;
  /** Back to where photo mode started. */
  reset(): void;
  /** Called when photo mode has to end on its own (a cutscene started). */
  onAbort: (() => void) | null;
}

const DIST: [number, number] = [0.6, 14], PITCH: [number, number] = [-0.55, 1.45];
const SPEED = 5, FAST = 3;
const _h = new THREE.Vector3(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3();

export class PhotoCam implements FreeCam {
  active = false;
  onAbort: (() => void) | null = null;
  /** The orbit focus (the camera looks at it). */
  readonly focus = new THREE.Vector3();
  yaw = 0; pitch = 0; dist = 4;
  private mv = { x: 0, y: 0, z: 0, fast: false };
  private start = { focus: new THREE.Vector3(), yaw: 0, pitch: 0, dist: 4 };

  constructor(private h: PhotoCamHost) {}

  enter() {
    if (this.active || !this.h.allowed()) return false;
    const cam = this.h.camera, head = this.h.head(_h);
    cam.getWorldDirection(_d);
    // focus: where the view looks, at the head's distance (the screen does not move on entering)
    const d = THREE.MathUtils.clamp(cam.position.distanceTo(head), 1.5, DIST[1]);
    this.focus.copy(cam.position).addScaledVector(_d, d);
    this.dist = d;
    this.yaw = Math.atan2(-_d.x, -_d.z);
    this.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(-_d.y, -1, 1)), PITCH[0], PITCH[1]);
    this.start = { focus: this.focus.clone(), yaw: this.yaw, pitch: this.pitch, dist: this.dist };
    this.mv = { x: 0, y: 0, z: 0, fast: false };
    this.active = true;
    this.h.begin?.();
    return true;
  }
  exit() { this.active = false; this.mv = { x: 0, y: 0, z: 0, fast: false }; }
  reset() { this.focus.copy(this.start.focus); this.yaw = this.start.yaw; this.pitch = this.start.pitch; this.dist = this.start.dist; }

  orbit(dx: number, dy: number) {
    this.yaw -= dx * 0.006;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.005, PITCH[0], PITCH[1]);
  }
  pan(dx: number, dy: number) {
    // metres per pixel at the focus: the screen height covers 2·dist·tan(fov / 2)
    const cam = this.h.camera, k = (2 * Math.max(1.5, this.dist) * Math.tan((cam.fov * Math.PI) / 360)) / Math.max(200, innerHeight);
    this.step(-dx * k, dy * k, 0);
  }
  dolly(k: number) { this.dist = THREE.MathUtils.clamp(this.dist * k, DIST[0], DIST[1]); }
  setMove(x: number, y: number, z: number, fast: boolean) { this.mv = { x, y, z, fast }; }

  /** Move the focus: right / forward along the ground (from the camera's heading), up. */
  private step(r: number, f: number, u: number) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.focus.x += c * r - s * f;
    this.focus.z += -s * r - c * f;
    this.focus.y += u;
  }

  /** Place the camera (main loop, after the player and the camera effects). */
  frame(dt: number) {
    if (!this.active) return;
    if (!this.h.allowed()) { this.exit(); this.onAbort?.(); return; }
    const m = this.mv, v = SPEED * (m.fast ? FAST : 1) * dt;
    if (m.x || m.y || m.z) this.step(m.x * v, m.y * v, m.z * v);
    const R = this.h.radius(), head = this.h.head(_h);
    // the focus: within R of the head, and reachable from it (never inside a wall or under the floor)
    if (this.focus.distanceTo(head) > R) this.focus.sub(head).setLength(R).add(head);
    this.h.clip(head, this.focus);
    // the camera: around the focus, within R of the head too, clipped from the focus
    const cp = Math.cos(this.pitch);
    const cam = _p.set(this.focus.x + Math.sin(this.yaw) * cp * this.dist, this.focus.y + Math.sin(this.pitch) * this.dist, this.focus.z + Math.cos(this.yaw) * cp * this.dist);
    if (cam.distanceTo(head) > R) cam.sub(head).setLength(R).add(head);
    this.h.clip(this.focus, cam);
    // looking straight down from right above the focus has no heading: keep a sliver of offset
    if (_v.subVectors(this.focus, cam).lengthSq() < 1e-4) cam.y += 0.05;
    this.h.camera.position.copy(cam);
    this.h.camera.lookAt(this.focus);
    this.h.placed?.();
  }

  /** QA: where things are. */
  state() {
    const head = this.h.head(new THREE.Vector3()), c = this.h.camera.position;
    return { active: this.active, cam: c.toArray(), focus: this.focus.toArray(), head: head.toArray(), fromHead: c.distanceTo(head), radius: this.h.radius(), yaw: this.yaw, pitch: this.pitch, dist: this.dist };
  }
}
