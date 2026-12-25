import * as THREE from "three";
import type { Space } from "./world/types";

/** What the player walks in: the outdoor world or an interior. */
export interface WalkSpace extends Space {
  clipCamera?(head: THREE.Vector3, cam: THREE.Vector3): void;
  /** The gorge rule (world/edges.ts, outdoors only): undo the part of a move from (px, pz) at py onto a gorge wall or
   *  into gorge water; returns non-zero when it held the mover back. */
  edgeGuard?(px: number, pz: number, py: number, pos: THREE.Vector3): number;
  /** 0 = good ground at (x, z, y); 1 = a gorge wall; 2 = gorge water (world/edges.ts). */
  groundAt?(x: number, z: number, y: number): number;
}
import { Avatar } from "./avatar";
import { keymap } from "./input/keymap";
import { FEEL, ease } from "./feel";
import { lookSettings } from "./feel/settings";

/**
 * Speeds (m/s), Avatar v3 (docs/REFERENCE_SSIM.md "Avatar v3" §8): a human walk by default (W), a run with Shift held
 * (or the touch boost button), a sprint on a double-tap of Shift (double-tap the boost button) that spends stamina;
 * B toggles the kick scooter for distance (Open World; in Story Mode you take an e-scooter from a station instead,
 * client/src/scooter/). Indoors: a slower walk and run, no
 * sprint. NET.maxSpeed (shared/config.ts) must stay above SCOOT plus margin: the server rejects faster moves.
 * JOG / BOOST are the old jog / boost paces, kept as reference speeds (the camera's speed lens starts above JOG; door
 * walk-ins carry at most IN_JOG).
 */
export const SPEED = { WALK: 2.8, RUN: 5.2, SPRINT: 7.8, SCOOT: 20, IN_WALK: 2.0, IN_RUN: 3.4, JOG: 7.0, BOOST: 14.5, IN_JOG: 3.4, IN_BOOST: 3.4 } as const;
/** Sprint stamina: seconds of sprint from full, seconds to refill from empty. */
const STAMINA = { RUN_S: 7, REFILL_S: 14 } as const;
const JUMP = 5.4, GRAV = 20; // real human scale (1.75 m)
/** A1: coyote time after leaving the ground without jumping, and how long a jump press is kept (s). */
const COYOTE = 0.1, JUMP_BUF = 0.12;
/** A2: gravity multiplier on the way down; releasing jump early multiplies the rising speed by K once (not before MIN_S). */
const FALL_K = 1.5, JUMP_CUT = { K: 0.5, MIN_S: 0.05 } as const;
/** A2: take-off speed with the new arc: a full hold peaks at 5.55²/2g ≈ 0.77 m at any frame rate (a tap: ≈ 0.38 m). */
const JUMP_ARC = 5.55;
const RADIUS = 0.32, SUBSTEP = 0.2; // substep < radius: no tunnelling through walls, trunks or lamp posts
/**
 * Camera rig: every tunable of the third-person camera in one object, so view presets (docs/REFERENCE_SSIM.md
 * "(d) View options") can swap a whole rig with Player.setRig() without touching updateCamera.
 *
 * Interior defaults are measured in the real rooms (scripts/qa/cam_rooms.cjs): the avatar is 1.78 m (doors
 * 2.05–2.1 m, dorm ceilings 2.4–3.5 m, rooms 2.9–4.3 m across: true to life, so the scale stays), but the old chase
 * camera sat 1.2–1.9 m straight behind the head at eye height with a 58° lens, so the avatar filled 77–100 % of the
 * screen height and covered its centre. Indoors the camera now orbits a point beside the head (over the shoulder,
 * the side with more room), starts higher (pitch ≈ 29°, ceiling permitting), uses a wider lens (RoomCamera.fov) and
 * fades the avatar when walls push it in close.
 */
export interface CameraRig {
  /** Outdoor lens (vertical degrees) and the extra degrees at full boost / scooter speed. */
  fov: number; speedFov: number;
  /** Orbit pivot above the feet (m) and the look-at height. */
  pivotY: number; lookY: number;
  /** Over-the-shoulder offset indoors / outdoors (m, the side with more room; 0 = centred). */
  shoulderIn: number; shoulderOut: number;
  /** Pitch a room starts at (radians down). */
  indoorPitch: number;
  /** Camera distance from the head (m) below which the avatar is hidden / fully solid; see-through in between. */
  fadeIn: number; fadeOut: number;
  /** How far ahead (m) the view looks once pushed in to fadeIn (first-person into the room). */
  lookAhead: number;
  /** Boxed in by a wall behind: trade distance for height (boom up over the shoulder). */
  boom: boolean;
  /** Outdoors: a horizontal field of view (degrees) instead of `fov` (ultrawide lenses), 0 = use fov. */
  hfov: number;
  /** Outdoors: camera position lag (follow rate, 1/s; 0 = rigid). */
  lag: number;
  /** First person blend (0 third person … 1 eyes) and the eye height above the feet (m). */
  first: number; eyeY: number;
  /** Preferred over-the-shoulder side: 1 right, -1 left (the other side is used when this one has no room). */
  side: number;
  /** HOOK (rigs): outdoors, look this far (m) ahead of the pivot along the view (0 / unset = none). */
  ahead?: number;
  /** HOOK (rigs): outdoor distance multiplier on the zoom (1 / unset = the zoom as set). */
  distK?: number;
}
export const DEFAULT_RIG: Readonly<CameraRig> = {
  fov: 58, speedFov: 7, pivotY: 1.35, lookY: 1.3, shoulderIn: 0.42, shoulderOut: 0, indoorPitch: 0.5,
  fadeIn: 0.7, fadeOut: 1.35, lookAhead: 2, boom: true, hfov: 0, lag: 0, first: 0, eyeY: 1.62, side: 1,
};
let RIG: CameraRig = { ...DEFAULT_RIG };
/** Per-frame scratch vectors (tick / updateCamera run every frame: no garbage). */
const _target = new THREE.Vector3(), _back = new THREE.Vector3(), _kick = new THREE.Vector3(), _head = new THREE.Vector3(), _want = new THREE.Vector3(),
  _pivot = new THREE.Vector3(), _side = new THREE.Vector3(), _alt = new THREE.Vector3(), _look = new THREE.Vector3(), _eye = new THREE.Vector3();

/**
 * Optional movement extensions (Gorge mode: client/src/moves/gorge.ts). Player calls them at fixed points of tick();
 * each returns true when it took over that part this frame. Collision, floors and substeps stay the Player's.
 */
export interface MoveExt {
  /** A scripted move (a ledge mantle) owns the position this frame: physics skipped. */
  own?(p: Player, dt: number): boolean;
  /** Instead of the walk ramp: set the horizontal velocity itself (glide, slide, charging a hop). dx/dz: input dir. */
  steer?(p: Player, dt: number, dx: number, dz: number, mag: number): boolean;
  /** Jump handling before the normal ground jump (double jump, charged hop); true = this frame's press is used. */
  jump?(p: Player, dt: number): boolean;
  /** After gravity: adjust vel.y (glider sink). */
  fall?(p: Player, dt: number): void;
  /** After the avatar's anim is set: pose overrides (Avatar.funPose). */
  pose?(p: Player): void;
  /** True while this move may fly out over a gorge (the glider): the rim rule (WalkSpace.edgeGuard) skips it. */
  free?(p: Player): boolean;
}

export class Input {
  keys = new Set<string>();
  joy = new THREE.Vector2(); // -1..1, y forward
  /** Touch boost button held. */
  touchBoost = false;
  /** Sprint latched by a double-tap of Shift / the boost button, until it is released. */
  sprintLatch = false;
  private lastRunUp = -1;
  private stamEl: HTMLDivElement | null = null;
  /** Scooter on (B key / touch button). */
  scooter = false;
  /** HOOK (scooter stations, client/src/scooter/): the player pressed B or the scooter button; return true when it
   *  handled it (Story Mode: no free toggle — step off the station scooter, or take one at a station). */
  scooterGate?: () => boolean;
  /** Top-speed factor on the scooter (a low e-scooter battery: < 1, an empty one: 0). */
  scootK = 1;
  /** The scooter is an e-scooter (no kicking; scooter/index.ts). */
  electric = false;
  /** A ride (the scooter, a station scooter) was used this session (onboarding). */
  rideUsed = false;
  jumpPressed = false;
  /** A2: the touch jump button is held down (a key is checked through the keymap). */
  jumpTouch = false;
  /** Jump held now (key or touch button): letting go early cuts the jump short. */
  jumpHeld() { return this.jumpTouch || keymap.held("jump", this.keys); }
  yaw = 0;
  pitch = 0.32;
  dist = 5.2;
  /** Zoom range: outdoors 3..40 m; interiors narrow it to fit the room. */
  distMin = 3;
  distMax = 40;
  /** Highest look-down angle: indoors it stays below the ceiling's view (no straight-down floor shots). */
  pitchMax = 1.25;
  /** Lowest angle: outdoors you may look slightly up at towers; indoors the camera always looks a little down so it never ends up staring at the ceiling. */
  pitchMin = -0.15;
  onScooter?: (on: boolean) => void;
  private drag: { id: number; x: number; y: number } | null = null;
  private scootBtn: HTMLButtonElement | null = null;

  constructor(private el: HTMLElement) {
    addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT" || (e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      this.keys.add(e.code);
      // keys come from the keymap (input/keymap.ts: rebindable in Settings); defaults Shift run, Space jump, B scooter
      if (keymap.matches("run", e) && !e.repeat) this.runDown();
      if (keymap.matches("jump", e) && !e.repeat) this.jumpPressed = true; // auto-repeat must not re-fire jumps or gorge double-jumps
      // B: the scooter (Story Mode: scooter/index.ts decides — stations only)
      if (keymap.matches("scooter", e) && !e.repeat) this.toggleScooter();
    });
    addEventListener("keyup", (e) => { this.keys.delete(e.code); if (keymap.usesCode("run", e.code)) this.runUp(); });
    addEventListener("blur", () => { this.keys.clear(); this.touchBoost = false; this.jumpTouch = false; });
    el.addEventListener("pointerdown", (e) => {
      if (this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.006 * lookSettings.sens; // Settings → Camera: sensitivity, invert (feel/settings.ts)
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - this.drag.y) * 0.004 * lookSettings.sens * lookSettings.ySign, this.pitchMin, this.pitchMax);
      this.drag.x = e.clientX; this.drag.y = e.clientY;
    });
    const end = (e: PointerEvent) => { if (this.drag?.id === e.pointerId) this.drag = null; };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("wheel", (e) => { this.dist = THREE.MathUtils.clamp(this.dist + e.deltaY * 0.01 * Math.max(0.35, this.dist / 8), this.distMin, this.distMax); }, { passive: true });
    this.mountJoystick();
    this.mountScooter();
  }

  /** On-screen scooter toggle, on every device (touch: thumb button; desktop: icon with its B key). */
  private mountScooter() {
    const touch = matchMedia("(pointer: coarse)").matches;
    const sc = document.createElement("button");
    sc.className = "scoot-btn off" + (touch ? "" : " desk"); // shown once play starts (main.ts: setScooterAllowed)
    const paint = () => {
      const kl = keymap.short("scooter");
      sc.setAttribute("aria-label", `Scooter (${kl})`); sc.title = `Scooter (${kl})`;
      sc.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17.5" r="2.5"/><circle cx="18.5" cy="17.5" r="2.5"/><path d="M8 17.5h7.5L17 5h3"/></svg>${touch ? "" : keymap.kbd("scooter")}`;
    };
    paint(); keymap.onChange(paint);
    sc.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); this.toggleScooter(); });
    document.body.appendChild(sc);
    this.scootBtn = sc;
  }
  /** B / the scooter button: the free toggle (Open World), or whatever scooterGate does (Story Mode stations). */
  toggleScooter() { if (!this.scooterGate?.()) this.setScooter(!this.scooter); }

  /** Indoors there is no scooter: hide the button and step off. */
  setScooterAllowed(ok: boolean) {
    this.scootBtn?.classList.toggle("off", !ok);
    if (!ok) this.setScooter(false);
  }
  /** Story Mode with no station scooter under you: the scooter button is hidden (scooter/index.ts). */
  setScooterButtonHidden(v: boolean) { this.scootBtn?.classList.toggle("gone", v); }

  setScooter(on: boolean) {
    if (on === this.scooter) return;
    this.scooter = on;
    this.scootBtn?.classList.toggle("on", on);
    this.onScooter?.(on);
  }

  /** Clamp zoom to a new range (entering / leaving a building). */
  setZoomRange(min: number, max: number, dist?: number, pitchMax = 1.25) {
    this.distMin = min; this.distMax = max; this.pitchMax = pitchMax;
    const indoor = pitchMax < 1.25;
    this.pitchMin = indoor ? 0.12 : -0.15;
    // entering a room: start from a raised over-the-shoulder view (≈ 29° down: the floor, furniture and the far wall in
    // frame; an outdoor look-up angle carried inside = staring at the ceiling). The ceiling clip lowers it in low rooms.
    this.pitch = indoor ? RIG.indoorPitch : THREE.MathUtils.clamp(this.pitch, this.pitchMin, pitchMax);
    this.dist = THREE.MathUtils.clamp(dist ?? this.dist, min, max);
  }

  private mountJoystick() {
    if (!matchMedia("(pointer: coarse)").matches) return;
    const base = document.createElement("div");
    base.className = "joy";
    const knob = document.createElement("div");
    knob.className = "joy-knob";
    base.appendChild(knob);
    document.body.appendChild(base);
    const jump = document.createElement("button");
    jump.className = "jump-btn"; jump.textContent = "⤒"; jump.setAttribute("aria-label", "Jump");
    jump.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.jumpPressed = true; this.jumpTouch = true; try { jump.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"] as const) jump.addEventListener(ev, () => { this.jumpTouch = false; });
    document.body.appendChild(jump);
    // hold to sprint
    const boost = document.createElement("button");
    boost.className = "boost-btn"; boost.textContent = "»"; boost.setAttribute("aria-label", "Run (hold; double-tap to sprint)");
    const bOn = (e: PointerEvent) => { e.stopPropagation(); e.preventDefault(); this.touchBoost = true; this.runDown(); boost.classList.add("on"); try { boost.setPointerCapture(e.pointerId); } catch { /* ignore */ } };
    const bOff = () => { if (this.touchBoost) this.runUp(); this.touchBoost = false; boost.classList.remove("on"); };
    boost.addEventListener("pointerdown", bOn);
    boost.addEventListener("pointerup", bOff); boost.addEventListener("pointercancel", bOff); boost.addEventListener("lostpointercapture", bOff);
    document.body.appendChild(boost);
    let id = -1;
    const R = 56;
    const set = (e: PointerEvent) => {
      const r = base.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const l = Math.min(R, Math.hypot(dx, dy)), a = Math.atan2(dy, dx);
      knob.style.transform = `translate(${Math.cos(a) * l}px, ${Math.sin(a) * l}px)`;
      // full speed from ~85% tilt (thumbs rarely hit the rim); a small dead zone in the middle
      const k = THREE.MathUtils.clamp((l / R - 0.12) / 0.73, 0, 1);
      this.joy.set(Math.cos(a) * k, -Math.sin(a) * k);
    };
    base.addEventListener("pointerdown", (e) => { e.stopPropagation(); id = e.pointerId; base.setPointerCapture(id); set(e); });
    base.addEventListener("pointermove", (e) => { if (e.pointerId === id) set(e); });
    const up = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; this.joy.set(0, 0); knob.style.transform = ""; };
    base.addEventListener("pointerup", up);
    base.addEventListener("pointercancel", up);
  }

  /** Run key pressed / released: a second press within 0.3 s latches a sprint (until released). */
  private runDown() { if (performance.now() - this.lastRunUp < 300) this.sprintLatch = true; }
  private runUp() { this.sprintLatch = false; this.lastRunUp = performance.now(); }

  /** Sprint stamina bar (0..1): shown while sprinting or refilling. */
  setStamina(v: number, shown: boolean) {
    if (!this.stamEl) {
      if (!shown) return;
      const el = document.createElement("div"); el.className = "gt-stamina"; el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));width:120px;height:5px;margin-left:-60px;border-radius:3px;background:rgba(20,20,24,.35);pointer-events:none;transition:opacity .4s;z-index:5;overflow:hidden";
      el.innerHTML = `<i style="display:block;height:100%;width:100%;background:#f3efe6;border-radius:3px;transform-origin:left"></i>`;
      document.body.appendChild(el); this.stamEl = el;
    }
    this.stamEl.style.opacity = shown ? "1" : "0";
    (this.stamEl.firstChild as HTMLElement).style.transform = `scaleX(${Math.max(0, Math.min(1, v)).toFixed(3)})`;
  }

  move(): { x: number; y: number; boost: boolean } {
    let x = 0, y = 0;
    const k = this.keys;
    if (keymap.held("forward", k)) y += 1;
    if (keymap.held("back", k)) y -= 1;
    if (keymap.held("left", k)) x -= 1;
    if (keymap.held("right", k)) x += 1;
    const boost = this.touchBoost || keymap.held("run", k);
    if (x || y) {
      const l = Math.hypot(x, y);
      return { x: x / l, y: y / l, boost };
    }
    return { x: this.joy.x, y: this.joy.y, boost };
  }
}

/** A few soft dust puffs kicked up at the feet (boost start, sprint footfalls, scooter skids). */
class Dust {
  group = new THREE.Group();
  private parts: { m: THREE.Sprite; v: THREE.Vector3; t: number; life: number; s: number }[] = [];
  private mat: THREE.SpriteMaterial;
  private next = 0;
  constructor() {
    const c = document.createElement("canvas"); c.width = c.height = 64;
    const g = c.getContext("2d")!, gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, "rgba(236,226,206,0.9)"); gr.addColorStop(0.5, "rgba(214,200,176,0.45)"); gr.addColorStop(1, "rgba(200,186,160,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, opacity: 0.7 });
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Sprite(this.mat.clone()); m.visible = false; m.renderOrder = 2; m.name = "decal:dust";
      this.group.add(m); this.parts.push({ m, v: new THREE.Vector3(), t: 0, life: 0, s: 0 });
    }
  }
  emit(p: THREE.Vector3, back: THREE.Vector3, n: number, spread = 1) {
    for (let k = 0; k < n; k++) {
      const q = this.parts[this.next = (this.next + 1) % this.parts.length];
      q.m.position.set(p.x + (Math.random() - 0.5) * 0.3, p.y + 0.08, p.z + (Math.random() - 0.5) * 0.3);
      q.v.set(back.x * (0.6 + Math.random()) + (Math.random() - 0.5) * 1.6 * spread, 0.5 + Math.random() * 0.9, back.z * (0.6 + Math.random()) + (Math.random() - 0.5) * 1.6 * spread);
      q.t = 0; q.life = 0.45 + Math.random() * 0.35; q.s = 0.25 + Math.random() * 0.25; q.m.visible = true;
    }
  }
  tick(dt: number) {
    for (const q of this.parts) {
      if (!q.m.visible) continue;
      q.t += dt;
      if (q.t >= q.life) { q.m.visible = false; continue; }
      const k = q.t / q.life;
      q.m.position.addScaledVector(q.v, dt); q.v.multiplyScalar(Math.max(0, 1 - dt * 3)); q.v.y -= dt * 0.6;
      q.m.scale.setScalar(q.s * (1 + k * 2.2));
      (q.m.material as THREE.SpriteMaterial).opacity = 0.55 * (1 - k) * (1 - k);
    }
  }
}

/** Somewhere to sit (client/src/sit.ts): kind = Avatar anim (5 seat, 6 ground, 7 step); (x, y, z) = where the hips go,
 *  y the floor under them; ry the facing; h the seat height above y (kind 5). */
export interface SeatSpot { kind: 5 | 6 | 7; x: number; y: number; z: number; ry: number; h: number; label: string }

export class Player {
  pos = new THREE.Vector3();
  /** Sitting (C key): the seat; any movement, jump or the scooter stands up. */
  sit: SeatSpot | null = null;
  private sitLift = 0;
  vel = new THREE.Vector3();
  ry = 0;
  grounded = true;
  avatar: Avatar;
  frozen = false;
  /** Indoors: slower gaits, no scooter. */
  indoor = false;
  /** Scripted walk (door transitions): target horizontal velocity; collisions are skipped while set. */
  auto: THREE.Vector3 | null = null;
  /** Camera clipper that overrides the space's (interiors: ray casts against the room's own geometry). */
  camClip: ((head: THREE.Vector3, cam: THREE.Vector3) => void) | null = null;
  /** Current horizontal speed (m/s). */
  speed = 0;
  /** Hold this heading instead of turning to the motion (aiming, scripted backpedals and side-steps); null = off. */
  faceLock: number | null = null;
  /** Sprint stamina 0..1 and whether the player is sprinting now. */
  stamina = 1; sprinting = false;
  private groundSpeed = 0;
  private camOff = new THREE.Vector3(); // smoothed camera offset from the head (no lag at speed)
  private headY = 0;
  private camInit = false;
  readonly dust = new Dust();
  /** Feel hooks (feel/juice.ts): take-off, and touch-down with the downward speed (m/s) just before it. */
  onJump?: () => void;
  onLand?: (fallSpeed: number) => void;
  private wasBoost = false;
  private stepT = 0;
  private fov = DEFAULT_RIG.fov;
  /** Over-the-shoulder offset now (m, + = right of the camera's view); 0 outdoors. */
  private shoulder = 0;
  /** Interior lens (main.ts sets it per room from RoomCamera.fov). */
  indoorFov = 70;
  /** Movement extensions (Gorge mode), null = the regular moves only. */
  moves: MoveExt | null = null;
  private lagPos = new THREE.Vector3();
  private lagInit = false;
  /** camera.near before first person lowered it (restored when leaving first person). */
  private fpNear = 0;
  private fovSnap = false;

  space: WalkSpace;
  constructor(space: WalkSpace, readonly input: Input, private camera: THREE.PerspectiveCamera, avatar: Avatar) {
    this.avatar = avatar;
    this.space = space;
    Avatar.viewer = camera; // avatars near the camera get the full mesh and every-frame updates
  }

  spawn(x: number, z: number, y?: number) {
    this.sit = null;
    this.pos.set(x, this.space.floorAt(x, z, y ?? 1e4), z);
    this.snapCamera();
  }

  /** Put the camera straight at its resting spot next frame (after a cut / teleport). */
  snapCamera() { this.camInit = false; this.lagInit = false; }

  /**
   * The one way to set which way the player looks after being placed (spawn, travel, doors, story, activities): turn
   * the avatar to heading `ry` (the avatar faces -z at 0), put the camera straight behind it (yaw = ry) and snap it
   * there next frame — no lerp from the old view. `pitch` optionally sets the look-down angle (clamped to the range).
   */
  face(ry: number, pitch?: number) {
    if (!Number.isFinite(ry)) return;
    this.ry = Math.atan2(Math.sin(ry), Math.cos(ry));
    this.input.yaw = this.ry;
    if (pitch != null) this.input.pitch = THREE.MathUtils.clamp(pitch, this.input.pitchMin, this.input.pitchMax);
    this.vel.x = this.vel.z = 0; // a carried run-up would turn the avatar straight back toward it
    this.snapCamera();
  }
  /** Swap the camera rig (view presets); fields left out keep their defaults (call player.snapCamera() for a cut). */
  static setRig(r: Partial<CameraRig>) { RIG = { ...DEFAULT_RIG, ...r }; }
  static get rig(): Readonly<CameraRig> { return RIG; }
  /** Pull `cam` in so it stays clear of walls as seen from `from` (the room's ray casts indoors, the world's outside). */
  private clipTo(from: THREE.Vector3, cam: THREE.Vector3) {
    if (this.camClip) this.camClip(from, cam);
    else if (this.space.clipCamera) this.space.clipCamera(from, cam);
  }
  /** face() toward the point x, z (ignored when standing on it). */
  faceToward(x: number, z: number, pitch?: number) {
    const dx = x - this.pos.x, dz = z - this.pos.z;
    if (dx * dx + dz * dz < 0.04) { if (pitch != null) this.face(this.ry, pitch); else this.snapCamera(); return; }
    this.face(headingTo(dx, dz), pitch);
  }

  private get scooting() { return this.input.scooter && !this.indoor; }

  /** > 0 for 0.3 s after the gorge rim held the player back (QA: scripts/qa/edges.cjs). */
  edgeT = 0;
  /** Last spot on good ground (world/edges.ts) and how long the feet have been on a gorge wall / in gorge water. */
  private safe = new THREE.Vector3(NaN, 0, 0);
  private badT = 0;
  /** How many times keepOut put the player back on the rim (QA; the Waterfall Run reads it), and what the last one was
   *  out of: 1 = a gorge wall, 2 = gorge water. */
  rescues = 0;
  rescuedFrom: 0 | 1 | 2 = 0;
  /**
   * The safety net under the rim rule: landed on a gorge wall well below the last good ground, or in gorge water (a
   * glide that came down short, a fall off a structure): back up to the last good spot on the rim.
   */
  private keepOut(dt: number) {
    if (!this.grounded || this.indoor) return;
    const g = this.space.groundAt!(this.pos.x, this.pos.z, this.pos.y);
    if (g === 0) { this.safe.copy(this.pos); this.badT = 0; return; }
    const S = this.safe, near = !Number.isNaN(S.x) && Math.hypot(S.x - this.pos.x, S.z - this.pos.z) < 80;
    if (!near || (g !== 2 && this.pos.y > S.y - 2)) { this.badT = 0; return; }
    if ((this.badT += dt) < 0.35) return;
    this.badT = 0; this.rescues++; this.rescuedFrom = g === 2 ? 2 : 1;
    this.pos.copy(S); this.vel.set(0, 0, 0); this.grounded = true; this.edgeT = 0.3;
    this.snapCamera();
  }

  sitDown(s: SeatSpot) {
    if (this.frozen || this.auto || !this.grounded) return;
    this.input.setScooter(false);
    this.sit = s; this.vel.set(0, 0, 0); this.speed = 0; this.groundSpeed = 0;
    this.sitFrom.copy(this.pos); this.sitSpace = this.space;
    this.pos.set(s.x, s.y, s.z);
  }
  private sitSpace: WalkSpace | null = null;
  standUp() {
    const s = this.sit; if (!s) return;
    this.sit = null;
    // off a bench / chair: step back out in front of it (where we were standing, if that was close), then collide
    if (s.kind === 5 || s.kind === 7) {
      const fx = -Math.sin(s.ry), fz = -Math.cos(s.ry);
      if (this.sitFrom.distanceTo(this.pos) < 1.8) this.pos.copy(this.sitFrom);
      else { this.pos.x += fx * 0.6; this.pos.z += fz * 0.6; }
      this.pos.y = this.space.floorAt(this.pos.x, this.pos.z, s.y + s.h + 0.3);
      this.space.collide(this.pos, RADIUS);
    }
  }
  private sitFrom = new THREE.Vector3();
  /** The avatar's foot probe: floor height of whatever space the player is in. */
  private floorProbe = (x: number, z: number, y: number) => this.space.floorAt(x, z, y);

  /** Seated: hold the pose until the player moves (then stand up and carry on this frame). */
  private tickSit(dt: number): boolean {
    const s = this.sit!;
    // moved by something else (teleport, map travel, a door): no longer on the seat
    if (Math.abs(this.pos.x - s.x) + Math.abs(this.pos.z - s.z) > 0.05 || this.space !== this.sitSpace) { this.sit = null; return false; }
    const m = this.frozen ? { x: 0, y: 0 } : this.input.move();
    if (this.auto || this.frozen || Math.hypot(m.x, m.y) > 0.2 || this.input.jumpPressed || this.input.scooter) {
      this.input.jumpPressed = false; this.standUp(); return false;
    }
    this.vel.set(0, 0, 0); this.speed = 0; this.groundSpeed = 0; this.grounded = true;
    this.pos.set(s.x, s.y, s.z);
    let d = s.ry - this.ry; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.ry += d * Math.min(1, dt * 10);
    this.avatar.anim = s.kind; this.avatar.seatH = s.h; this.avatar.vy = 0; this.avatar.lookYaw = this.input.yaw;
    this.avatar.root.position.copy(this.pos);
    this.avatar.root.rotation.y = this.ry;
    this.avatar.tick(dt, 0);
    this.dust.tick(dt);
    this.updateCamera(dt, 0);
    return true;
  }

  /** A1: seconds of coyote time left (off a kerb without jumping) and of a buffered jump press; airborne from a jump. */
  private coyote = 0; private jumpBuf = 0; private airJump = false;
  /** Take off (a ground jump, or one in coyote time). */
  private launch() {
    this.vel.y = FEEL.arc ? JUMP_ARC : JUMP; this.grounded = false;
    this.coyote = 0; this.jumpBuf = 0; this.airJump = true; this.input.jumpPressed = false; this.cutT = 0; this.relT = -1;
    this.jumpY0 = this.pos.y; this.jumpV0 = this.vel.y; this.onJump?.();
  }
  /** A2: seconds since a jump took off while its rise may still be cut on release (-1 = no cut pending). */
  private cutT = -1;
  /** A2: flight time at which the release was first seen (-1 = still held); take-off height and speed. */
  private relT = -1; private jumpY0 = 0; private jumpV0 = 0;
  /**
   * A2: cut the rise as if it had been cut exactly at max(MIN_S, release) flight time, whatever the frame rate: the
   * speed that reaches that ideal apex from the height reached now (the vertical step below is exact, so this is exact).
   * A big frame (a 20 fps phone steps 0.05 s) no longer flies on past MIN_S before the cut, nor cuts a tick late.
   */
  private cutRise() {
    const v0 = this.jumpV0, tc = Math.max(JUMP_CUT.MIN_S, this.relT), vc = v0 - GRAV * tc;
    // something else changed the rise (a gorge move): the old plain cut
    if (vc <= 0 || Math.abs(this.vel.y - (v0 - GRAV * this.cutT)) > 0.5) { this.vel.y *= JUMP_CUT.K; return; }
    const apex = v0 * tc - (GRAV * tc * tc) / 2 + (JUMP_CUT.K * vc) ** 2 / (2 * GRAV);
    const left = apex - (this.pos.y - this.jumpY0);
    this.vel.y = Math.min(this.vel.y, left > 0 ? Math.sqrt(2 * GRAV * left) : 0);
  }

  /** A5: seconds left in which speed carried out of a gorge slide bleeds off gently instead of the stop ramp. */
  carryT = 0;
  /**
   * A5 (?oldslope = always 0.25 m): how far below the feet the floor may drop in one substep and still be stuck to.
   * Fast and on the ground (the scooter over a crest), not after a jump: up to 0.25 m plus the substep's own travel,
   * but only on a smooth fall line (the floor half way is about half way down): a step or a wall top still drops you.
   */
  private crestSnap(ox: number, oz: number, oy: number, floor: number, h: number): number {
    const d = this.pos.y - floor, hs = Math.hypot(this.vel.x, this.vel.z);
    if (d <= 0.25 || !this.grounded || this.airJump || this.vel.y > 0 || hs < 8) return 0.25;
    const lim = 0.25 + hs * h;
    if (d >= lim) return 0.25;
    const mid = this.space.floorAt((ox + this.pos.x) / 2, (oz + this.pos.z) / 2, oy + 0.3);
    return Math.abs(mid - (oy + floor) / 2) < 0.1 ? lim : 0.25;
  }

  tick(dt: number) {
    if (this.sit && this.tickSit(dt)) return;
    if (this.moves?.own?.(this, dt)) {
      this.avatar.root.position.copy(this.pos); this.avatar.root.rotation.y = this.ry; this.moves.pose?.(this);
      this.avatar.tick(dt, 0.01); this.dust.tick(dt); this.updateCamera(dt, 0); return;
    }
    const m = this.frozen ? { x: 0, y: 0, boost: false } : this.input.move();
    const yaw = this.input.yaw;
    // Camera-relative: forward = -z rotated by yaw.
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = -fz, rz = fx;
    const dx = fx * m.y + rx * m.x, dz = fz * m.y + rz * m.x;
    const mag = Math.min(1, Math.hypot(m.x, m.y));
    const scoot = this.scooting;
    // gait: walk by default, run with Shift, sprint (double-tap) while stamina lasts
    const wantSprint = !scoot && !this.indoor && m.boost && this.input.sprintLatch && mag > 0.2;
    this.sprinting = wantSprint && (this.sprinting ? this.stamina > 0 : this.stamina > 0.15);
    this.stamina = THREE.MathUtils.clamp(this.stamina + (this.sprinting ? -dt / STAMINA.RUN_S : dt / STAMINA.REFILL_S), 0, 1);
    this.input.setStamina(this.stamina, this.sprinting || (this.stamina < 0.999 && !this.indoor));
    const top = scoot ? SPEED.SCOOT * this.input.scootK : this.indoor ? (m.boost ? SPEED.IN_RUN : SPEED.IN_WALK) : this.sprinting ? SPEED.SPRINT : m.boost ? SPEED.RUN : SPEED.WALK;
    const target = _target.set(dx, 0, dz);
    if (target.lengthSq() > 1e-8) target.normalize().multiplyScalar(top * mag); else target.set(0, 0, 0);
    if (this.auto) target.copy(this.auto);
    const hs0 = Math.hypot(this.vel.x, this.vel.z), ts = target.length();
    // Ramp like a person: quick into a walk, a build-up into a run and more into a sprint or the scooter (it reads as
    // acceleration, and the avatar's lean follows it), a couple of steps to stop. Air control is weak.
    const run = this.indoor ? SPEED.IN_RUN : SPEED.RUN;
    this.carryT = Math.max(0, this.carryT - dt);
    const carry = FEEL.slope && this.carryT > 0 && this.grounded && mag > 0.2 && ts < hs0 - 0.3; // out of a slide: run on
    const accel = !this.grounded ? 3 : carry ? 1.2 : ts < hs0 - 0.3 ? (scoot ? 4 : hs0 > run + 0.5 ? 4.5 : 7) : scoot ? (hs0 < 6.5 ? 4 : 2.6) : hs0 < SPEED.WALK + 0.3 ? 9 : hs0 < run - 0.4 ? 3.2 : 2.4;
    if (this.auto || !this.moves?.steer?.(this, dt, dx, dz, mag)) {
      this.vel.x += (target.x - this.vel.x) * Math.min(1, accel * dt);
      this.vel.z += (target.z - this.vel.z) * Math.min(1, accel * dt);
    }

    // A1 (?nobuffer = the old exact-tick jump): a press is kept JUMP_BUF s (fires on landing) and a walk off a kerb
    // leaves COYOTE s to still jump; never after a jump (no extra air jump through coyote time)
    const canJump = !this.frozen && !this.auto;
    if (FEEL.buffer) {
      if (this.input.jumpPressed) this.jumpBuf = JUMP_BUF;
      if (!canJump) this.jumpBuf = 0;
      this.input.jumpPressed = this.jumpBuf > 0; // the gorge moves see the buffered press too
      if (this.input.jumpPressed && !this.grounded && this.coyote > 0 && !this.airJump && this.vel.y <= 0.5) this.launch();
    }
    // a gorge move took the press (double jump, hop, mantle jump): its rise is its own, so a ground jump's pending A2 cut
    // (released a moment ago, not yet cut) must not halve it — at a low frame rate the release and the second press
    // often land in the same tick
    if (canJump && this.moves?.jump?.(this, dt)) { this.input.jumpPressed = false; this.jumpBuf = 0; this.coyote = 0; this.cutT = -1; if (this.vel.y > 0) this.airJump = true; }
    if (this.input.jumpPressed && this.grounded && canJump) this.launch();
    this.input.jumpPressed = false;
    this.jumpBuf = Math.max(0, this.jumpBuf - dt);
    // A2 (?oldjump = a fixed arc): let go of jump while still rising (after JUMP_CUT.MIN_S) and the rise is cut once,
    // so a tap is a hop and a hold the full ~0.73 m; the way down is heavier (less floaty)
    // (the time counts ticks already flown, so a 20 fps phone still rises one tick before a quick tap is cut)
    if (FEEL.arc && this.cutT >= 0) {
      if (this.grounded || this.vel.y <= 0) this.cutT = -1;
      else {
        if (this.relT < 0 && !this.input.jumpHeld()) this.relT = this.cutT;
        if (this.cutT >= JUMP_CUT.MIN_S && this.relT >= 0) { this.cutRise(); this.cutT = -1; }
        else this.cutT += dt;
      }
    }
    // Gravity, stepped exactly (the average speed over the tick moves the feet, not the end speed): the apex, airtime
    // and landing are the same at 2, 20 and 60 fps. The heavier fall (FALL_K) starts at the apex inside the tick.
    const vy0 = this.vel.y, fk = FEEL.arc && !this.grounded ? FALL_K : 1;
    let vyMove: number;
    if (fk !== 1 && vy0 > 0 && vy0 < GRAV * dt) {
      const t1 = vy0 / GRAV, v1 = -GRAV * fk * (dt - t1);
      this.vel.y = v1; vyMove = (vy0 * t1 + v1 * (dt - t1)) / 2 / dt;
    } else {
      this.vel.y -= GRAV * dt * (vy0 < 0 ? fk : 1); vyMove = (vy0 + this.vel.y) / 2;
    }
    const vyG = this.vel.y;
    this.moves?.fall?.(this, dt);
    if (this.vel.y !== vyG) vyMove = this.vel.y; // a move set the fall itself (the glider)

    // Substep so a fast mover can't skip through a wall, trunk or lamp post in one frame.
    const travel = Math.hypot(this.vel.x, this.vel.z) * dt;
    // (vertical too: a fast fall or a big hop must not skip a deck / tread top between two floor checks)
    const n = Math.min(24, Math.max(1, Math.ceil(travel / SUBSTEP), Math.ceil((Math.abs(this.vel.y) * dt) / 0.3)));
    const h = dt / n, sx = this.pos.x, sz = this.pos.z;
    // the gorge rims (world/edges.ts): the same rule on foot, on the scooter and in Gorge mode (the glider aside)
    const guard = !this.auto && !!this.space.edgeGuard && !this.moves?.free?.(this);
    for (let i = 0; i < n; i++) {
      const ox = this.pos.x, oz = this.pos.z, oy = this.pos.y;
      this.pos.x += this.vel.x * h; this.pos.z += this.vel.z * h; this.pos.y += vyMove * h;
      if (!this.auto) this.space.collide(this.pos, RADIUS);
      if (guard && this.space.edgeGuard!(ox, oz, oy, this.pos)) {
        // held at the rim: the blocked part of the velocity goes (a scooter bumps to a stop, it doesn't grind on)
        if (this.pos.x === ox) this.vel.x = 0;
        if (this.pos.z === oz) this.vel.z = 0;
        this.edgeT = 0.3;
      }
      const floor = this.space.floorAt(this.pos.x, this.pos.z, this.pos.y);
      const snap = FEEL.slope ? this.crestSnap(ox, oz, oy, floor, h) : 0.25;
      if (this.pos.y <= floor) { this.pos.y = floor; if (!this.grounded && this.vel.y < 0) this.onLand?.(-this.vel.y); if (this.vel.y < 0) { this.vel.y = 0; vyMove = Math.max(0, vyMove); } this.grounded = true; }
      else if (this.pos.y - floor > snap) this.grounded = false;
      if (this.grounded && this.vel.y <= 0 && this.pos.y - floor < snap) this.pos.y = floor; // stick to slopes
    }

    this.edgeT = Math.max(0, this.edgeT - dt);
    if (!this.auto && this.space.groundAt) this.keepOut(dt);
    if (this.grounded) { this.coyote = COYOTE; this.airJump = false; } else this.coyote = Math.max(0, this.coyote - dt);

    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.speed = hs;
    // what the legs see: real ground speed (pressing into a wall doesn't sprint on the spot)
    const moved = dt > 0 ? Math.hypot(this.pos.x - sx, this.pos.z - sz) / dt : 0;
    this.groundSpeed += (Math.min(moved, hs + 0.5) - this.groundSpeed) * ease(12, dt);
    const gs = this.groundSpeed;
    if (this.faceLock != null) { const d = Math.atan2(Math.sin(this.faceLock - this.ry), Math.cos(this.faceLock - this.ry)); this.ry += d * ease(12, dt); }
    else if (hs > 0.3) {
      const want = Math.atan2(-this.vel.x, -this.vel.z);
      let d = want - this.ry;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.ry += d * ease(scoot ? 7 : 12, dt);
    }
    const av = this.avatar;
    av.electric = scoot && this.input.electric;
    av.anim = !this.grounded && !scoot ? 3 : scoot ? 4 : this.sprinting && gs > SPEED.RUN + 0.5 ? 2 : gs > 0.4 ? 1 : 0;
    this.moves?.pose?.(this);
    av.root.position.copy(this.pos);
    av.root.rotation.y = this.ry;
    av.vy = this.grounded ? 0 : this.vel.y;
    av.ground = this.floorProbe; av.lookYaw = this.frozen ? null : this.input.yaw;
    av.tick(dt, Math.max(0.01, gs));

    // dust: a kick when the boost bites, then a puff on footfalls while sprinting; scooter skids on hard turns
    const par = this.avatar.root.parent;
    if (par && this.dust.group.parent !== par) par.add(this.dust.group);
    const back = _back.set(-this.vel.x, 0, -this.vel.z).multiplyScalar(hs > 0.1 ? 1 / hs : 0);
    const boosting = !scoot && m.boost && mag > 0.2 && this.grounded;
    if (boosting && !this.wasBoost && !this.indoor) this.dust.emit(this.pos, _kick.copy(back).multiplyScalar(2.2), 9, 1.3);
    this.wasBoost = boosting;
    if (this.grounded && !this.indoor && gs > SPEED.RUN + 1.5 && (this.stepT -= dt) <= 0) { this.dust.emit(this.pos, back, scoot ? 1 : 2, 0.6); this.stepT = scoot ? 0.16 : 0.13; }
    this.dust.tick(dt);

    this.updateCamera(dt, gs);
  }

  private updateCamera(dt: number, hs: number) {
    const yaw = this.input.yaw;
    // Head height eased a touch so stairs and kerbs don't jolt the view; horizontal follow is rigid (no lag at 20 m/s).
    if (!this.camInit || Math.abs(this.pos.y - this.headY) > 3) this.headY = this.pos.y;
    else this.headY += (this.pos.y - this.headY) * ease(14, dt);
    // seated: the camera eases down with the head (bench ≈ 0.25 m lower, ground / step ≈ 0.65 m)
    const lift = !this.sit ? 0 : this.sit.kind === 5 ? Math.max(0.1, 0.71 - this.sit.h) : 0.64;
    this.sitLift += (lift - this.sitLift) * ease(3, dt);
    const R = RIG, head = _head.set(this.pos.x, this.headY + R.pivotY - this.sitLift, this.pos.z);
    // interiors: orbit a point over the shoulder (right, or left when the wall is closer on the right), so the avatar
    // stands off to one side and the middle of the screen shows the room; pulled in at once when a wall gets close
    const sh = this.indoor ? R.shoulderIn : R.shoulderOut;
    if (sh > 0 && (this.camClip || !this.indoor)) {
      const rx = Math.cos(yaw), rz = -Math.sin(yaw); // camera right
      const room = (k: number) => { _side.set(head.x + rx * k * (sh + 0.3), head.y, head.z + rz * k * (sh + 0.3)); this.clipTo(head, _side); return Math.max(0, Math.hypot(_side.x - head.x, _side.z - head.z) - 0.05); };
      // the preferred side (R.side: Q swaps it) unless it has no room and the other side has more
      const k = R.side < 0 ? -1 : 1, fp = room(k), fo = fp < sh || this.shoulder * k < 0 ? room(-k) : 0;
      const to = fp >= sh || fp >= fo ? k * Math.min(sh, fp) : -k * Math.min(sh, fo);
      this.shoulder = !this.camInit ? to : this.shoulder + (to - this.shoulder) * ease(5, dt);
      // never past the wall on either side (a wall that comes close pushes it in at once)
      const fr = k > 0 ? fp : fo, fl = k > 0 ? fo : fp;
      this.shoulder = THREE.MathUtils.clamp(this.shoulder, -fl, fr);
      _pivot.set(head.x + rx * this.shoulder, head.y, head.z + rz * this.shoulder);
    } else { this.shoulder = 0; _pivot.copy(head); }
    const pivot = _pivot;
    // portrait phones: the horizontal view is narrow, so the same distance makes the avatar fill the screen — pull back
    const p = this.input.pitch, d = this.input.dist * (this.camera.aspect < 1 && !this.indoor ? 1.4 : 1) * (this.indoor ? 1 : R.distK ?? 1);
    const want = _want.set(
      pivot.x + Math.sin(yaw) * Math.cos(p) * d,
      pivot.y + Math.sin(p) * d,
      pivot.z + Math.cos(yaw) * Math.cos(p) * d,
    );
    if (this.camClip) {
      this.camClip(pivot, want);
      // boxed in (a wall close behind): boom up over the shoulder instead — the same length spent on height shows the
      // floor around you and shrinks the avatar on screen, where pulling straight in would fill the screen with it
      const got = want.distanceTo(pivot);
      if (R.boom && got < d * 0.85 && p < this.input.pitchMax) {
        const p2 = Math.min(this.input.pitchMax, p + 0.4 * (1 - got / d) + 0.1);
        _alt.set(pivot.x + Math.sin(yaw) * Math.cos(p2) * d, pivot.y + Math.sin(p2) * d, pivot.z + Math.cos(yaw) * Math.cos(p2) * d);
        this.camClip(pivot, _alt);
        if (_alt.distanceTo(pivot) > got + 0.08) want.copy(_alt);
      }
    } else if (this.space.clipCamera) this.space.clipCamera(pivot, want);
    else { const g = this.space.floorAt(want.x, want.z, want.y) + 0.4; if (want.y < g) want.y = g; }
    const off = want.sub(head); // camera offset from the head
    const toPivot = _side.subVectors(pivot, head);
    if (!this.camInit) { this.camOff.copy(off); this.camInit = true; this.fovSnap = true; }
    else {
      // pull in at once when something gets between camera and head (never see through a wall), ease back out
      const cur = this.camOff.distanceTo(toPivot), tgt = off.distanceTo(toPivot);
      if (tgt < cur - 0.02) { this.camOff.lerp(off, ease(30, dt)); const v = this.camOff.sub(toPivot); if (v.length() > tgt) v.setLength(tgt); this.camOff.add(toPivot); }
      else this.camOff.lerp(off, ease(9, dt));
    }
    const fp = R.first; // first-person blend (camera rigs)
    this.avatar.showTag(!this.indoor && fp < 0.5);
    // camera close to the head (a wall right behind): see-through, then hidden — never a view from inside the head
    const near = this.camOff.length();
    const op = near <= R.fadeIn ? 0 : near >= R.fadeOut ? 1 : 0.3 + 0.7 * THREE.MathUtils.smoothstep(near, R.fadeIn, R.fadeOut);
    this.avatar.firstPerson = fp >= 0.5;
    this.avatar.setOpacity(op * (1 - THREE.MathUtils.smoothstep(fp, 0.25, 0.6)));
    const cam = _eye.copy(head).add(this.camOff);
    // outdoors a rig may trail the camera a little (telephoto): eased toward its spot, never in the indoor room fit
    if (R.lag > 0 && !this.indoor && fp < 0.01) {
      if (!this.lagInit) { this.lagPos.copy(cam); this.lagInit = true; }
      else { this.lagPos.lerp(cam, 1 - Math.exp(-R.lag * dt)); cam.copy(this.lagPos); }
    } else { this.lagPos.copy(cam); this.lagInit = true; }
    this.camera.position.copy(cam);
    // the closer the camera is pushed in, the further ahead it looks: at "hidden" it is a first-person view into the
    // room (looking at the pivot from 0.5 m would stare at the floor by your feet)
    const ahead = THREE.MathUtils.clamp((R.fadeOut - near) / Math.max(0.01, R.fadeOut - R.fadeIn), 0, 1) * R.lookAhead;
    const look = _look.set(pivot.x - Math.sin(yaw) * ahead, this.headY + R.lookY - this.sitLift - ahead * 0.2, pivot.z - Math.cos(yaw) * ahead);
    if (R.ahead && !this.indoor) { look.x -= Math.sin(yaw) * R.ahead; look.z -= Math.cos(yaw) * R.ahead; }
    if (fp > 0.001) {
      // first person: the eyes (at the avatar's eye height), looking along yaw / pitch (pitch > 0 looks down)
      const pp = this.input.pitch, ey = this.headY + R.eyeY - this.sitLift;
      _side.set(this.pos.x - Math.sin(yaw) * 0.05, ey, this.pos.z - Math.cos(yaw) * 0.05);
      this.camera.position.lerp(_side, fp);
      _alt.set(_side.x - Math.sin(yaw) * Math.cos(pp) * 6, ey - Math.sin(pp) * 6, _side.z - Math.cos(yaw) * Math.cos(pp) * 6);
      look.lerp(_alt, fp);
      // a wall can be ~0.3 m from the eyes: a shorter near plane so it never cuts through it
      if (fp >= 0.5 && this.camera.near > 0.1) { this.fpNear = this.camera.near; this.camera.near = 0.06; this.camera.updateProjectionMatrix(); }
    }
    if (fp < 0.5 && this.fpNear && this.camera.near === 0.06) { this.camera.near = this.fpNear; this.fpNear = 0; this.camera.updateProjectionMatrix(); }
    this.camera.lookAt(look);
    // speed → a slightly wider lens (boost / scooter); an ultrawide rig sets the horizontal angle instead
    const k = THREE.MathUtils.clamp((hs - SPEED.JOG - 0.5) / (SPEED.BOOST - SPEED.JOG), 0, 1.4);
    const vfov = R.hfov > 0 ? Math.min(100, (2 * Math.atan(Math.tan((R.hfov * Math.PI) / 360) / Math.max(0.3, this.camera.aspect)) * 180) / Math.PI) : R.fov;
    // indoors the room's lens (RoomCamera.fov), except in first person
    const fovT = this.indoor ? THREE.MathUtils.lerp(this.indoorFov, R.fov, fp) : vfov + k * R.speedFov;
    if (this.fovSnap) { this.fov = fovT; this.fovSnap = false; }
    this.fov += (fovT - this.fov) * ease(3.5, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }
}

/** Heading (Player.ry / Input.yaw) that faces along dx, dz: the avatar faces -z at 0. */
export function headingTo(dx: number, dz: number) { return Math.atan2(-dx, -dz); }
