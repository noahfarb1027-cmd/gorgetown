/**
 * Minigame ENTRY: the establishing move into a stage, and its preparation.
 *
 * The runner (runner.ts) builds a game's stage while the intro card is up (`activity.start(ctx)` with a provisional
 * seed), puts its camera at the exact pose of the first gameplay frame (`run.entry.settle()`), plans a wide
 * establishing shot of the same scene (`run.entry.establish`, or one derived here from the gameplay pose and the
 * scene's walls) and precompiles / warms the stage's programs and buffers. On Play the card goes, and the camera
 * eases from the wide shot into the gameplay pose (≈1.3 s) — so the opening IS the game, framed, ending exactly where
 * play starts (no snap). Reduced motion: a short crossfade on the gameplay pose instead. Any key / tap skips.
 *
 * Games opt in with an optional `entry` on their ActivityRun (types.ts → StageEntry); with none, the camera as
 * start() left it is the gameplay pose and the establishing shot is derived.
 */
import * as THREE from "three";
import { warmGpu } from "../gpuwarm";

type V3 = THREE.Vector3Like;

/** A game's entry hooks (all optional). */
export interface StageEntry {
  /** Put `run.camera` exactly where the first gameplay frame will have it, for its current aspect (games whose
   *  camera is placed / eased in update()). Called once, after start() and after the runner set the aspect. */
  settle?(): void;
  /** Wide establishing shot the opening move starts from: camera position, the point it looks at, optional fov.
   *  Default: pulled back and up from the gameplay pose, orbiting what it frames, kept inside the room's walls. */
  establish?: { pos: V3; look: V3; fov?: number };
  /** What the gameplay camera frames (the move orbits it). Default: the first surface along the view. */
  focus?: V3;
}

export interface CamState { pos: THREE.Vector3; q: THREE.Quaternion; fov: number }
export interface EntryPlan { to: CamState; from: CamState | null; fromLook: THREE.Vector3; focus: THREE.Vector3 }
export type EntryMode = "move" | "fade" | "cut";

export const MOVE_MS = 1300, FADE_MS = 360, AGAIN_MS = 260;

export const reducedMotion = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

export function camState(c: THREE.PerspectiveCamera): CamState {
  c.updateMatrixWorld();
  return { pos: c.position.clone(), q: c.quaternion.clone(), fov: c.fov };
}
export function applyCam(c: THREE.PerspectiveCamera, s: CamState) {
  c.position.copy(s.pos); c.quaternion.copy(s.q);
  if (c.fov !== s.fov) { c.fov = s.fov; c.updateProjectionMatrix(); }
  c.updateMatrixWorld();
}
const v3 = (p: V3) => new THREE.Vector3(p.x, p.y, p.z);

// ───────────────────────── planning (runs during the intro card) ─────────────────────────

/** Meshes worth testing for walls (skips sprites, points, lines, invisible things; null when the scene is the whole campus). */
function solids(scene: THREE.Object3D): THREE.Object3D[] | null {
  const out: THREE.Object3D[] = [];
  let n = 0;
  scene.traverseVisible((o) => {
    n++;
    const m = o as THREE.Mesh;
    // walls and floors only: crowds / instanced props / skinned figures are both irrelevant and slow to raycast
    if (!m.isMesh || (o as unknown as THREE.Sprite).isSprite || (o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.SkinnedMesh).isSkinnedMesh || (o as unknown as THREE.BatchedMesh).isBatchedMesh) return;
    const pa = m.geometry?.attributes?.position; if (!pa || pa.count > 60000) return;
    const mat = m.material as THREE.Material | THREE.Material[];
    const mm = Array.isArray(mat) ? mat[0] : mat;
    if (mm && (mm.transparent && mm.opacity < 0.6 || !mm.visible || mm.colorWrite === false)) return;
    out.push(o);
  });
  return n > 2500 ? null : out; // the live campus: too big to raycast here; outdoors there are no walls to respect anyway
}

/**
 * The establishing shot for a gameplay pose: what the camera frames (first surface along the view, 1.5–30 m), then
 * the camera pulled back ×2.6 (+3 m), lifted 16° and swung 28° round it, whichever side has the most room before a
 * wall (it stays inside rooms). If the room is too tight to pull back, it widens the lens instead.
 */
export function planEntry(scene: THREE.Scene, cam: THREE.PerspectiveCamera, entry?: StageEntry | null): EntryPlan {
  const to = camState(cam);
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(to.q);
  const objs = solids(scene);
  const ray = new THREE.Raycaster(), hits: THREE.Intersection[] = [];
  // a time budget for all the rays: this runs while the intro card is up and must not hold the page
  const deadline = performance.now() + 40;
  const hitDist = (o: THREE.Vector3, d: THREE.Vector3, far: number) => {
    if (!objs?.length) return Infinity;
    ray.set(o, d); ray.near = 0.35; ray.far = far;
    let best = Infinity;
    for (const ob of objs) {
      if (performance.now() > deadline) break;
      hits.length = 0; ob.raycast(ray, hits);
      for (const h of hits) if (h.distance < best && h.distance >= ray.near) best = h.distance;
    }
    return best;
  };
  let focus: THREE.Vector3;
  if (entry?.focus) focus = v3(entry.focus);
  else { const d = hitDist(to.pos, dir, 30); focus = to.pos.clone().addScaledVector(dir, Number.isFinite(d) ? Math.max(1.5, d) : 12); }
  if (entry?.establish) {
    const e = entry.establish, look = v3(e.look), pos = v3(e.pos);
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, look, cam.up));
    return { to, from: { pos, q, fov: e.fov ?? to.fov }, fromLook: look, focus };
  }
  const off = to.pos.clone().sub(focus), r = off.length();
  if (r < 0.05) return { to, from: null, fromLook: focus, focus };
  const sph = new THREE.Spherical().setFromVector3(off);
  let best: { pos: THREE.Vector3; k: number } | null = null;
  for (const swing of [0.49, -0.49, 0.25, -0.25, 0]) {
    const s = sph.clone();
    s.theta += swing; s.phi = Math.max(0.35, s.phi - 0.28); s.radius = r * 2.6 + 3;
    const want = new THREE.Vector3().setFromSpherical(s), dist = want.length(); want.normalize();
    const wall = hitDist(focus, want, dist + 0.8);
    const reach = Math.min(dist, Number.isFinite(wall) ? wall - 0.8 : dist);
    const k = reach / r;
    if (!best || k > best.k + 0.05) best = { pos: focus.clone().addScaledVector(want, Math.max(r, reach)), k };
  }
  const pos = best!.pos;
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(pos, focus, cam.up));
  // tight room: the pull-back is short, so open the lens wide as well (the push-in becomes a zoom)
  const fov = best!.k < 1.6 ? Math.min(82, to.fov + 24) : Math.min(80, to.fov + 6);
  return { to, from: { pos, q, fov }, fromLook: focus.clone(), focus };
}

/**
 * Compile the stage's programs before its first frame, then warm its buffers / textures / pipelines a few meshes
 * per frame (gpuwarm.ts) while the card is up. `stop()` ends the warm early (Play pressed); `compiled` resolves once
 * the programs are ready (Play waits for that, not for the warm).
 */
export function precompile(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera, only?: THREE.Object3D[]) {
  let stopped = false;
  const t0 = performance.now();
  const compile = async () => {
    try {
      if (only) { for (const o of only) await renderer.compileAsync(o, cam, scene); }
      else await renderer.compileAsync(scene, cam);
    } catch { /* compiled on first draw instead */ }
  };
  const compiled = compile().then(() => { probe().compileMs = Math.round(performance.now() - t0); });
  // a draw slot right after the host's frame (rAF callbacks requested outside a frame run after the host loop's)
  const slot = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
  const warmed = only ? compiled.then(() => true) : compiled.then(() => (stopped ? false : warmGpu(renderer, scene, cam, undefined, { slot, budget: 8, cancelled: () => stopped })))
    .then((ok) => { probe().warmed = ok; return ok; }).catch(() => false);
  return { compiled, warmed, stop() { stopped = true; } };
}

// ───────────────────────── the move ─────────────────────────

const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class EntryMove {
  readonly startedAt = performance.now();
  private done = false;
  private readonly q1 = new THREE.Quaternion();
  private readonly look = new THREE.Vector3();
  private readonly dFrom = new THREE.Vector3();
  private readonly dTo = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly rFrom: number;
  private readonly rTo: number;
  constructor(private cam: THREE.PerspectiveCamera, private plan: EntryPlan, readonly mode: EntryMode, readonly ms: number) {
    const f = plan.from;
    this.rFrom = f ? f.pos.distanceTo(plan.focus) : 0; this.rTo = plan.to.pos.distanceTo(plan.focus);
    if (f) { this.dFrom.copy(f.pos).sub(plan.focus).normalize(); this.dTo.copy(plan.to.pos).sub(plan.focus).normalize(); this.rot.setFromUnitVectors(this.dFrom, this.dTo); }
    const p = probe();
    Object.assign(p, { mode, ms, startedAt: this.startedAt, endedAt: null, end: null, firstPlay: null, skipped: false, k: 0, to: pose(plan.to), from: f && mode === "move" ? pose(f) : null, focus: plan.focus.toArray() });
    this.apply(mode === "move" && f ? 0 : 1);
  }
  get finished() { return this.done; }
  /** Advance by wall time (software GL draws a few frames a second; the move still takes `ms`). True once finished. */
  tick(now = performance.now()): boolean {
    if (this.done) return true;
    // QA (scripts/qa/minigame_entry.cjs --strip): hold the move at a fraction to photograph it on slow software GL
    const hold = (window as unknown as { __mgEntryHold?: number }).__mgEntryHold;
    const k = typeof hold === "number" ? Math.min(1, Math.max(0, hold)) : Math.min(1, (now - this.startedAt) / this.ms);
    probe().k = k;
    if (this.mode === "move" && this.plan.from) this.apply(k);
    if (k >= 1) this.finish();
    return this.done;
  }
  skip() { if (!this.done) { probe().skipped = true; this.finish(); } }
  finish() {
    if (this.done) return;
    this.done = true;
    applyCam(this.cam, this.plan.to);
    const p = probe(); p.k = 1; p.endedAt = performance.now(); p.end = pose(camState(this.cam));
  }
  private apply(k: number) {
    const { cam, plan } = this, f = plan.from;
    if (!f || k >= 1) { applyCam(cam, plan.to); return; }
    const e = easeInOut(k);
    // position: orbit the subject (radius eases in log space, direction slerps), so it stays framed all the way in
    if (this.rFrom > 0.05 && this.rTo > 0.05) {
      const r = Math.exp(Math.log(this.rFrom) + (Math.log(this.rTo) - Math.log(this.rFrom)) * e);
      const q = new THREE.Quaternion().slerp(this.rot, e);
      cam.position.copy(this.dFrom).applyQuaternion(q).multiplyScalar(r).add(plan.focus);
    } else cam.position.lerpVectors(f.pos, plan.to.pos, e);
    // aim: from the establishing look point to the subject, then settle onto the exact gameplay rotation
    this.look.lerpVectors(plan.fromLook, plan.focus, e);
    cam.lookAt(this.look);
    this.q1.copy(cam.quaternion);
    cam.quaternion.slerpQuaternions(this.q1, plan.to.q, smooth(0.55, 1, k));
    const fov = f.fov + (plan.to.fov - f.fov) * e;
    if (Math.abs(cam.fov - fov) > 1e-4) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
  }
}

// ───────────────────────── veil (masks the world → stage cut, the reduced-motion crossfade, the exit) ─────────────────────────

/** Fade an overlay element's opacity from → to over ms (CSS transition, compositor-driven). Resolves when done. */
export function fadeEl(el: HTMLElement, from: number, to: number, ms: number): Promise<void> {
  el.style.transition = "none"; el.style.opacity = String(from);
  void el.offsetWidth;
  el.style.transition = `opacity ${ms}ms ease`; el.style.opacity = String(to);
  return new Promise((res) => setTimeout(res, ms + 20));
}

// ───────────────────────── QA probe (read-only; scripts/qa/minigame_entry.cjs) ─────────────────────────

type Pose = { pos: number[]; q: number[]; fov: number };
const pose = (s: CamState): Pose => ({ pos: s.pos.toArray(), q: s.q.toArray(), fov: s.fov });
export function probe(): Record<string, unknown> & { compileMs?: number; warmed?: boolean; endedAt?: number | null; end?: Pose | null; firstPlay?: Pose | null; k?: number; skipped?: boolean } {
  const w = window as unknown as { __mgEntry?: Record<string, unknown> };
  return (w.__mgEntry ??= {}) as ReturnType<typeof probe>;
}
export const notePlayFrame = (cam: THREE.PerspectiveCamera) => { const p = probe(); if (!p.firstPlay && p.endedAt) p.firstPlay = pose(camState(cam)); };
