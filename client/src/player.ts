import * as THREE from "three";
import type { Space } from "./world/types";

/** What the player walks in: the outdoor world or an interior. */
export interface WalkSpace extends Space { clipCamera?(head: THREE.Vector3, cam: THREE.Vector3): void }
import { Avatar } from "./avatar";

/**
 * Speeds (m/s). Campus is ~3 km across, so the default gait is a brisk jog; Shift (or the touch boost button) is a
 * sprint boost, and B toggles a kick scooter. Indoors everything is scaled down so small rooms stay walkable.
 * NET.maxSpeed (shared/config.ts) must stay above SCOOT plus margin: the server rejects faster moves.
 */
export const SPEED = { JOG: 7.0, BOOST: 14.5, SCOOT: 20, IN_JOG: 4.6, IN_BOOST: 7.0 } as const;
const JUMP = 5.4, GRAV = 20; // real human scale (1.75 m)
const RADIUS = 0.32, SUBSTEP = 0.2; // substep < radius: no tunnelling through walls, trunks or lamp posts
const FOV = 58;
/** Per-frame scratch vectors (tick / updateCamera run every frame: no garbage). */
const _target = new THREE.Vector3(), _back = new THREE.Vector3(), _kick = new THREE.Vector3(), _head = new THREE.Vector3(), _want = new THREE.Vector3();

export class Input {
  keys = new Set<string>();
  joy = new THREE.Vector2(); // -1..1, y forward
  /** Touch boost button held. */
  touchBoost = false;
  /** Scooter on (B key / touch button). */
  scooter = false;
  jumpPressed = false;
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
      if (e.code === "Space") this.jumpPressed = true;
      if (e.code === "KeyB" && !e.repeat) this.setScooter(!this.scooter);
    });
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => { this.keys.clear(); this.touchBoost = false; });
    el.addEventListener("pointerdown", (e) => {
      if (this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.006;
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - this.drag.y) * 0.004, this.pitchMin, this.pitchMax);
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
    sc.setAttribute("aria-label", "Scooter (B)"); sc.title = "Scooter (B)";
    sc.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17.5" r="2.5"/><circle cx="18.5" cy="17.5" r="2.5"/><path d="M8 17.5h7.5L17 5h3"/></svg>${touch ? "" : "<kbd>B</kbd>"}`;
    sc.addEventListener("pointerdown", (e) => { e.stopPropagation(); e.preventDefault(); this.setScooter(!this.scooter); });
    document.body.appendChild(sc);
    this.scootBtn = sc;
  }

  /** Indoors there is no scooter: hide the button and step off. */
  setScooterAllowed(ok: boolean) {
    this.scootBtn?.classList.toggle("off", !ok);
    if (!ok) this.setScooter(false);
  }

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
    // entering a room: start from a calm eye-level-ish view (an outdoor look-up angle carried inside = staring at the ceiling)
    this.pitch = indoor ? 0.3 : THREE.MathUtils.clamp(this.pitch, this.pitchMin, pitchMax);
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
    jump.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.jumpPressed = true; });
    document.body.appendChild(jump);
    // hold to sprint
    const boost = document.createElement("button");
    boost.className = "boost-btn"; boost.textContent = "»"; boost.setAttribute("aria-label", "Sprint (hold)");
    const bOn = (e: PointerEvent) => { e.stopPropagation(); e.preventDefault(); this.touchBoost = true; boost.classList.add("on"); try { boost.setPointerCapture(e.pointerId); } catch { /* ignore */ } };
    const bOff = () => { this.touchBoost = false; boost.classList.remove("on"); };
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

  move(): { x: number; y: number; boost: boolean } {
    let x = 0, y = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) y += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) y -= 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
    const boost = this.touchBoost || this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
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
  private groundSpeed = 0;
  private camOff = new THREE.Vector3(); // smoothed camera offset from the head (no lag at speed)
  private headY = 0;
  private camInit = false;
  private dust = new Dust();
  private wasBoost = false;
  private stepT = 0;
  private fov = FOV;

  space: WalkSpace;
  constructor(space: WalkSpace, private input: Input, private camera: THREE.PerspectiveCamera, avatar: Avatar) {
    this.avatar = avatar;
    this.space = space;
  }

  spawn(x: number, z: number, y?: number) {
    this.sit = null;
    this.pos.set(x, this.space.floorAt(x, z, y ?? 1e4), z);
    this.snapCamera();
  }

  /** Put the camera straight at its resting spot next frame (after a cut / teleport). */
  snapCamera() { this.camInit = false; }

  private get scooting() { return this.input.scooter && !this.indoor; }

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
    this.avatar.anim = s.kind; this.avatar.seatH = s.h;
    this.avatar.root.position.copy(this.pos);
    this.avatar.root.rotation.y = this.ry;
    this.avatar.tick(dt, 0);
    this.dust.tick(dt);
    this.updateCamera(dt, 0);
    return true;
  }

  tick(dt: number) {
    if (this.sit && this.tickSit(dt)) return;
    const m = this.frozen ? { x: 0, y: 0, boost: false } : this.input.move();
    const yaw = this.input.yaw;
    // Camera-relative: forward = -z rotated by yaw.
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = -fz, rz = fx;
    const dx = fx * m.y + rx * m.x, dz = fz * m.y + rz * m.x;
    const mag = Math.min(1, Math.hypot(m.x, m.y));
    const scoot = this.scooting;
    const top = scoot ? SPEED.SCOOT : this.indoor ? (m.boost ? SPEED.IN_BOOST : SPEED.IN_JOG) : m.boost ? SPEED.BOOST : SPEED.JOG;
    const target = _target.set(dx, 0, dz);
    if (target.lengthSq() > 1e-8) target.normalize().multiplyScalar(top * mag); else target.set(0, 0, 0);
    if (this.auto) target.copy(this.auto);
    const hs0 = Math.hypot(this.vel.x, this.vel.z), ts = target.length();
    // Ramp: snappy up to a jog, a short build-up into the boost / scooter (so it reads as acceleration, not a cut),
    // quick to stop. Air control is weak.
    const jog = this.indoor ? SPEED.IN_JOG : SPEED.JOG;
    const accel = !this.grounded ? 3 : ts < hs0 - 0.3 ? (scoot ? 4 : 11) : hs0 < jog - 0.5 ? (scoot ? 4 : 13) : scoot ? 2.6 : 4.5;
    this.vel.x += (target.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (target.z - this.vel.z) * Math.min(1, accel * dt);

    if (this.input.jumpPressed && this.grounded && !this.frozen && !this.auto) { this.vel.y = JUMP; this.grounded = false; }
    this.input.jumpPressed = false;
    this.vel.y -= GRAV * dt;

    // Substep so a fast mover can't skip through a wall, trunk or lamp post in one frame.
    const travel = Math.hypot(this.vel.x, this.vel.z) * dt;
    const n = Math.min(16, Math.max(1, Math.ceil(travel / SUBSTEP)));
    const h = dt / n, sx = this.pos.x, sz = this.pos.z;
    for (let i = 0; i < n; i++) {
      this.pos.x += this.vel.x * h; this.pos.z += this.vel.z * h; this.pos.y += this.vel.y * h;
      if (!this.auto) this.space.collide(this.pos, RADIUS);
      const floor = this.space.floorAt(this.pos.x, this.pos.z, this.pos.y);
      if (this.pos.y <= floor) { this.pos.y = floor; if (this.vel.y < 0) this.vel.y = 0; this.grounded = true; }
      else if (this.pos.y - floor > 0.25) this.grounded = false;
      if (this.grounded && this.vel.y <= 0 && this.pos.y - floor < 0.25) this.pos.y = floor; // stick to slopes
    }

    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.speed = hs;
    // what the legs see: real ground speed (pressing into a wall doesn't sprint on the spot)
    const moved = dt > 0 ? Math.hypot(this.pos.x - sx, this.pos.z - sz) / dt : 0;
    this.groundSpeed += (Math.min(moved, hs + 0.5) - this.groundSpeed) * Math.min(1, dt * 12);
    const gs = this.groundSpeed;
    if (hs > 0.3) {
      const want = Math.atan2(-this.vel.x, -this.vel.z);
      let d = want - this.ry;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.ry += d * Math.min(1, dt * (scoot ? 7 : 12));
    }
    this.avatar.anim = !this.grounded && !scoot ? 3 : scoot ? 4 : gs > 9.5 ? 2 : gs > 0.4 ? 1 : 0;
    this.avatar.root.position.copy(this.pos);
    this.avatar.root.rotation.y = this.ry;
    this.avatar.tick(dt, Math.max(0.01, gs));

    // dust: a kick when the boost bites, then a puff on footfalls while sprinting; scooter skids on hard turns
    const par = this.avatar.root.parent;
    if (par && this.dust.group.parent !== par) par.add(this.dust.group);
    const back = _back.set(-this.vel.x, 0, -this.vel.z).multiplyScalar(hs > 0.1 ? 1 / hs : 0);
    const boosting = !scoot && m.boost && mag > 0.2 && this.grounded;
    if (boosting && !this.wasBoost && !this.indoor) this.dust.emit(this.pos, _kick.copy(back).multiplyScalar(2.2), 9, 1.3);
    this.wasBoost = boosting;
    if (this.grounded && !this.indoor && gs > 9 && (this.stepT -= dt) <= 0) { this.dust.emit(this.pos, back, scoot ? 1 : 2, 0.6); this.stepT = scoot ? 0.16 : 0.13; }
    this.dust.tick(dt);

    this.updateCamera(dt, gs);
  }

  private updateCamera(dt: number, hs: number) {
    const yaw = this.input.yaw;
    // Head height eased a touch so stairs and kerbs don't jolt the view; horizontal follow is rigid (no lag at 20 m/s).
    if (!this.camInit || Math.abs(this.pos.y - this.headY) > 3) this.headY = this.pos.y;
    else this.headY += (this.pos.y - this.headY) * Math.min(1, dt * 14);
    // seated: the camera eases down with the head (bench ≈ 0.25 m lower, ground / step ≈ 0.65 m)
    const lift = !this.sit ? 0 : this.sit.kind === 5 ? Math.max(0.1, 0.71 - this.sit.h) : 0.64;
    this.sitLift += (lift - this.sitLift) * Math.min(1, dt * 3);
    const head = _head.set(this.pos.x, this.headY + 1.35 - this.sitLift, this.pos.z);
    // portrait phones: the horizontal view is narrow, so the same distance makes the avatar fill the screen — pull back
    const p = this.input.pitch, d = this.input.dist * (this.camera.aspect < 1 && !this.indoor ? 1.4 : 1);
    const want = _want.set(
      head.x + Math.sin(yaw) * Math.cos(p) * d,
      head.y + Math.sin(p) * d,
      head.z + Math.cos(yaw) * Math.cos(p) * d,
    );
    if (this.camClip) this.camClip(head, want);
    else if (this.space.clipCamera) this.space.clipCamera(head, want);
    else { const g = this.space.floorAt(want.x, want.z, want.y) + 0.4; if (want.y < g) want.y = g; }
    const off = want.sub(head);
    if (!this.camInit) { this.camOff.copy(off); this.camInit = true; }
    else {
      // pull in at once when something gets between camera and head (never see through a wall), ease back out
      const cur = this.camOff.length(), tgt = off.length();
      if (tgt < cur - 0.02) { this.camOff.lerp(off, Math.min(1, dt * 30)); if (this.camOff.length() > tgt) this.camOff.setLength(tgt); }
      else this.camOff.lerp(off, Math.min(1, dt * 9));
    }
    // No room to pull back (wall behind): go first person rather than staring at the back of the head.
    this.avatar.root.visible = this.camOff.length() > 1.0;
    this.camera.position.copy(head).add(this.camOff);
    this.camera.lookAt(this.pos.x, this.headY + 1.3 - this.sitLift, this.pos.z);
    // speed → a slightly wider lens (boost / scooter)
    const k = THREE.MathUtils.clamp((hs - SPEED.JOG - 0.5) / (SPEED.BOOST - SPEED.JOG), 0, 1.4);
    const fovT = FOV + (this.indoor ? 0 : k * 7);
    this.fov += (fovT - this.fov) * Math.min(1, dt * 3.5);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }
}
