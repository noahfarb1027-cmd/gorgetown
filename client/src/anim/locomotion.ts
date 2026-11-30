/**
 * Avatar v3 locomotion: a 1-D blend tree over measured ground speed (walk → jog → run → sprint, clips.ts GAITS) with
 * phase sync by normalised cycle time, plus a foot planner that keeps planted feet still in the world.
 *
 * Feet are targets for the two-bone leg IK (ik.ts):
 *   stance  the foot is locked where it touched down (world space, on the ground probe: steps and slopes), rolling
 *           heel → flat → toe (clips' stancePitch), so it cannot slide whatever the speed, turn or direction;
 *   swing   it travels from lift-off to a predicted landing (where the hips will be at touch-down, plus half a contact
 *           length along the motion, beside the body), along an arc (lift, heel kick when running);
 *   idle    feet stand at rest beside the body and take small corrective steps when the body moved or turned too far
 *           from them (turn in place, shuffles after stopping).
 * Stride comes from a cadence(speed) curve: contact length = speed × duty / (cadence / 2), capped by leg reach.
 * Backwards and sideways motion raise the cadence (shorter steps) and never cross the legs.
 */
import * as THREE from "three";
import { GAITS, cadence, curve, type Gait } from "./clips";

export type Ground = (x: number, z: number, yHint: number) => number;
export type GaitName = Gait["name"];

export interface Foot {
  side: -1 | 1;
  /** In stance: planted ground point (under the ankle when flat), its yaw and the ground's pitch along the foot. */
  planted: boolean; p: THREE.Vector3; yaw: number; slope: number;
  /** Swing: start (ankle), duty at lift-off; idle steps: progress and duration. */
  s: THREE.Vector3; sYaw: number; liftDuty: number; stepT: number; stepDur: number; stepping: boolean;
  /** Output: ankle target (world), foot yaw and pitch (radians, toes up +), whether it bears weight. */
  ankle: THREE.Vector3; fYaw: number; fPitch: number;
  /** Plant counter: changes on every touch-down (slide checks compare frames of the same plant). */
  plantId: number;
  /** Foot cycle position last frame (wrap detection). */
  u: number;
}

const newFoot = (side: -1 | 1): Foot => ({
  side, planted: true, p: new THREE.Vector3(), yaw: 0, slope: 0, s: new THREE.Vector3(), sYaw: 0, liftDuty: 0.6, stepT: 0, stepDur: 0.35, stepping: false,
  ankle: new THREE.Vector3(), fYaw: 0, fPitch: 0, plantId: 0, u: 0,
});

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const ss = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _v = new THREE.Vector3(), _l = new THREE.Vector3(), _q = new THREE.Vector3(), _dir = new THREE.Vector3();

/** Per-frame inputs from the Avatar. */
export interface LocoIn {
  dt: number;
  /** Root (feet level) world position and facing yaw (avatar faces −z at 0). */
  root: THREE.Vector3; yaw: number;
  /** Smoothed horizontal velocity (world) of the ground under the body. */
  vel: THREE.Vector3;
  ground: Ground | null;
  /** Metres per body unit × height factor: sizes the feet and the steps. */
  k: number;
  /** Leg length hip → ankle (m). */
  leg: number;
  /** Lock feet to the world (false: feet follow the body, e.g. a turntable). */
  lock: boolean;
}

export class Locomotion {
  readonly feet: [Foot, Foot] = [newFoot(-1), newFoot(1)];
  /** Gait cycle phase (0 = left touch-down). */
  phase = 0;
  moving = false;
  /** Blend weights over GAITS (sum 1), smoothed duty / frequency (cycles per second) / contact length. */
  readonly w = [1, 0, 0, 0];
  duty = 0.6; freq = 0.9; contact = 0; speed = 0;
  /** Motion direction relative to the facing: "fwd" | "back" | "strafeL" | "strafeR". */
  dir = "fwd";
  /** Total corrective steps taken while idle; true while the last one was a turn. */
  steps = 0; turning = false;
  private init = false;
  private lastLift = 0; private lift = 0.07; private liftAt = 0.32; private kick = 0; private ahead = 0.45; private width = 0.075;

  get gait(): GaitName { let b = 0; for (let i = 1; i < 4; i++) if (this.w[i] > this.w[b]) b = i; return GAITS[b].name; }

  /** Rest spot of a foot (ground point under the ankle) for the body at root / yaw. */
  rest(f: Foot, I: LocoIn, out: THREE.Vector3) {
    const c = Math.cos(I.yaw), s = Math.sin(I.yaw), k = I.k;
    const side = f.side * 0.108 * k / 0.76, fwd = (f.side < 0 ? 0.03 : -0.02) * k / 0.76;
    // facing −z: forward = (−sin, −cos), right = (cos, −sin)
    out.set(I.root.x - s * fwd + c * side, I.root.y, I.root.z - c * fwd - s * side);
    return out;
  }

  /** Put both feet at rest, planted (spawn, teleport, after sitting). */
  reset(I: LocoIn) {
    for (const f of this.feet) {
      this.rest(f, I, f.p); f.p.y = this.probe(I, f.p.x, f.p.z, I.root.y);
      f.yaw = I.yaw + f.side * 0.1; f.slope = 0; f.planted = true; f.stepping = false; f.plantId++;
    }
    this.moving = false; this.init = true;
  }

  /** Plant feet where the FK pose left them (landing from a jump, standing up). */
  plantAt(I: LocoIn, ankles: [THREE.Vector3, THREE.Vector3]) {
    this.feet.forEach((f, i) => {
      const a = ankles[i];
      f.p.set(a.x, 0, a.z); f.p.y = this.probe(I, a.x, a.z, I.root.y);
      f.yaw = I.yaw + f.side * 0.1; f.slope = 0; f.planted = true; f.stepping = false; f.plantId++;
    });
    this.init = true;
    if (this.moving) this.phase = 0.04;
  }

  private probe(I: LocoIn, x: number, z: number, y: number) {
    if (!I.ground) return I.root.y;
    const g = I.ground(x, z, y + 0.6);
    return Number.isFinite(g) && Math.abs(g - y) < 1.2 ? g : I.root.y;
  }

  update(I: LocoIn) {
    if (!this.init) this.reset(I);
    const dt = I.dt, k = I.k / 0.76;
    const vx = I.vel.x, vz = I.vel.z, s = Math.hypot(vx, vz);
    this.speed = s;
    const fx = -Math.sin(I.yaw), fz = -Math.cos(I.yaw); // facing
    const rx = -fz, rz = fx; // right
    if (s > 1e-3) _dir.set(vx / s, 0, vz / s); else _dir.set(fx, 0, fz);
    const along = _dir.x * fx + _dir.z * fz, side = _dir.x * rx + _dir.z * rz;
    this.dir = along > 0.7 ? "fwd" : along < -0.7 ? "back" : side > 0 ? "strafeR" : "strafeL";
    const lateral = Math.abs(side), back = Math.max(0, -along);
    // ── blend weights by speed (walk 1.6, jog 3.2, run 5.5, sprint 8: linear between neighbours) ──
    const sv = s / Math.max(0.6, k);
    const W = [0, 0, 0, 0];
    if (sv <= GAITS[0].ref) W[0] = 1;
    else if (sv >= GAITS[3].ref) W[3] = 1;
    else for (let i = 0; i < 3; i++) if (sv <= GAITS[i + 1].ref) { const t = (sv - GAITS[i].ref) / (GAITS[i + 1].ref - GAITS[i].ref); W[i] = 1 - t; W[i + 1] = t; break; }
    const kw = Math.min(1, dt * 6);
    for (let i = 0; i < 4; i++) this.w[i] += (W[i] - this.w[i]) * kw;
    let duty = 0, lift = 0, liftAt = 0, kick = 0, ahead = 0, width = 0;
    for (let i = 0; i < 4; i++) { const g = GAITS[i], w = this.w[i]; duty += g.duty * w; lift += g.lift * w; liftAt += g.liftAt * w; kick += g.kick * w; ahead += g.ahead * w; width += g.width * w; }
    // cadence: steps / s → cycles / s; shorter, quicker steps backwards and sideways
    const f = (cadence(sv) * (1 + 0.28 * lateral + 0.18 * back)) / 2;
    // contact length (how far the hips travel over a planted foot), capped by what the legs can reach
    const cMax = 1.02 * I.leg;
    let Lc = s > 0.05 ? (s * duty) / f : 0;
    if (Lc > cMax) { duty = (cMax * f) / s; Lc = cMax; }
    this.duty = duty; this.freq = f; this.contact = Lc;
    this.lift = lift * k; this.liftAt = liftAt; this.kick = kick * k * (1 - lateral) * (1 - back); this.ahead = ahead; this.width = width * k;

    // ── start / stop ──
    if (!this.moving && s > 0.32 && I.lock) {
      this.moving = true;
      // lead with the foot further behind along the motion
      const [L, R] = this.feet;
      const bl = (L.p.x - I.root.x) * _dir.x + (L.p.z - I.root.z) * _dir.z, br = (R.p.x - I.root.x) * _dir.x + (R.p.z - I.root.z) * _dir.z;
      this.phase = bl <= br ? duty + 0.001 : duty - 0.499;
      this.phase -= Math.floor(this.phase);
      for (const ft of this.feet) { ft.u = this.cycleU(ft); if (ft.stepping) { ft.stepping = false; ft.planted = false; ft.liftDuty = duty; } }
    } else if (this.moving && (s < 0.15 || !I.lock)) {
      this.moving = false;
      for (const ft of this.feet) if (!ft.planted) { ft.stepping = true; ft.stepT = 0; ft.stepDur = 0.22; ft.s.copy(ft.ankle); ft.sYaw = ft.fYaw; }
    }

    if (!I.lock) { // feet ride along with the body
      for (const ft of this.feet) { this.rest(ft, I, ft.p); ft.p.y = I.root.y; ft.yaw = I.yaw + ft.side * 0.1; ft.planted = true; ft.stepping = false; this.standTarget(ft, I, 0); }
      return;
    }

    if (this.moving) {
      this.phase = (this.phase + f * dt) % 1;
      for (const ft of this.feet) {
        const u = this.cycleU(ft), prev = ft.u; ft.u = u;
        if (ft.planted) {
          // lift off at the end of stance (or early if the hips have run away from it)
          const reach = Math.hypot(ft.p.x - I.root.x, ft.p.z - I.root.z) > 0.9 * I.leg && (ft.p.x - I.root.x) * _dir.x + (ft.p.z - I.root.z) * _dir.z < 0;
          if ((u >= duty && prev < u) || reach) { ft.planted = false; ft.liftDuty = Math.min(duty, u); ft.s.copy(ft.ankle); ft.sYaw = ft.fYaw; }
          else this.standTarget(ft, I, Math.min(1, u / Math.max(0.05, duty)));
        }
        if (!ft.planted) {
          const wrapped = u < prev - 0.5;
          const w = wrapped ? 1 : Math.min(1, (u - ft.liftDuty) / Math.max(0.05, 1 - ft.liftDuty));
          const left = ((1 - w) * (1 - ft.liftDuty)) / f;
          this.landing(ft, I, left, Lc, rx, rz);
          if (w >= 1 || wrapped) this.touchDown(ft, I);
          else this.swingTarget(ft, I, w);
          if (ft.planted) this.standTarget(ft, I, 0);
        }
      }
      return;
    }

    // ── idle: hold, finish steps, take corrective steps (turn in place) ──
    let busy = false;
    for (const ft of this.feet) {
      if (ft.stepping) {
        ft.stepT += dt / ft.stepDur;
        this.rest(ft, I, _l); _l.y = this.probe(I, _l.x, _l.z, I.root.y);
        const w = Math.min(1, ft.stepT), e = ss(w);
        const yawT = I.yaw + ft.side * 0.1;
        ft.ankle.lerpVectors(ft.s, _q.set(_l.x, _l.y + 0.08 * k, _l.z), e);
        ft.ankle.y += 0.065 * k * Math.sin(Math.PI * w);
        ft.fYaw = ft.sYaw + wrap(yawT - ft.sYaw) * e; ft.fPitch = 0.12 * Math.sin(Math.PI * w) - 0.25 * (1 - w) * (1 - w);
        if (w >= 1) { ft.stepping = false; ft.p.copy(_l); ft.yaw = yawT; ft.slope = 0; ft.planted = true; ft.plantId++; this.standTarget(ft, I, 0); }
        else busy = true;
      } else this.standTarget(ft, I, 0);
    }
    if (!busy) {
      let pick: Foot | null = null, worst = 0, turn = false;
      for (const ft of this.feet) {
        this.rest(ft, I, _l);
        const d = Math.hypot(ft.p.x - _l.x, ft.p.z - _l.z) / k, dy = Math.abs(wrap(ft.yaw - (I.yaw + ft.side * 0.1)));
        const e = Math.max(d / 0.16, dy / 0.56);
        if (e > 1 && e > worst) { worst = e; pick = ft; turn = dy / 0.56 > d / 0.16; }
      }
      if (pick) {
        pick.stepping = true; pick.planted = false; pick.stepT = 0; pick.stepDur = turn ? 0.3 : 0.34; pick.s.copy(pick.ankle); pick.sYaw = pick.fYaw;
        this.steps++; this.turning = turn;
      } else this.turning = false;
    }
  }

  private cycleU(ft: Foot) { const u = this.phase + (ft.side < 0 ? 0 : 0.5); return u - Math.floor(u); }

  /** Where a swinging foot will land (ground point), `left` s from now. */
  private landing(ft: Foot, I: LocoIn, left: number, Lc: number, rx: number, rz: number) {
    const s = this.speed, dx = s > 1e-3 ? I.vel.x / s : 0, dz = s > 1e-3 ? I.vel.z / s : 0;
    const bx = I.root.x + I.vel.x * left, bz = I.root.z + I.vel.z * left;
    let ox = dx * this.ahead * Lc, oz = dz * this.ahead * Lc;
    // beside the body; never across the other leg (sideways steps close rather than cross)
    const lat = ox * rx + oz * rz, minLat = 0.03 * I.k / 0.76;
    const want = ft.side * this.width;
    let latT = lat + want;
    if (latT * ft.side < minLat) latT = ft.side * minLat;
    ox += (latT - lat) * rx; oz += (latT - lat) * rz;
    _l.set(bx + ox, 0, bz + oz);
    _l.y = this.probe(I, _l.x, _l.z, I.root.y);
    ft.p.copy(_l);
  }

  private touchDown(ft: Foot, I: LocoIn) {
    ft.planted = true; ft.plantId++;
    ft.yaw = I.yaw + ft.side * 0.08;
    // ground pitch along the foot (slopes): probe heel and toe
    if (I.ground) {
      const k = I.k / 0.76, fx = -Math.sin(ft.yaw), fz = -Math.cos(ft.yaw);
      const yt = this.probe(I, ft.p.x + fx * 0.12 * k, ft.p.z + fz * 0.12 * k, ft.p.y), yh = this.probe(I, ft.p.x - fx * 0.07 * k, ft.p.z - fz * 0.07 * k, ft.p.y);
      const sl = Math.atan2(yt - yh, 0.19 * k);
      ft.slope = Math.abs(sl) < 0.5 ? sl : 0;
    } else ft.slope = 0;
  }

  /** Ankle target for a planted foot at stance progress st (0 touch-down → 1 toe-off): heel / flat / toe roll. */
  private standTarget(ft: Foot, I: LocoIn, st: number) {
    const k = I.k / 0.76, h = 0.08 * k;
    let pitch = 0;
    if (this.moving && ft.planted) { for (let i = 0; i < 4; i++) if (this.w[i] > 0.001) pitch += this.w[i] * curve(GAITS[i].stancePitch, st); pitch *= Math.PI / 180; }
    if (this.dir === "back") pitch = -pitch * 0.4;
    if (this.dir === "strafeL" || this.dir === "strafeR") pitch *= 0.5;
    const fx = -Math.sin(ft.yaw), fz = -Math.cos(ft.yaw);
    if (pitch >= 0) { // toe up, rocking on the heel (heel 7 cm behind the ankle)
      const rh = 0.07 * k, c = Math.cos(pitch), sn = Math.sin(pitch);
      const hx = ft.p.x - fx * rh, hz = ft.p.z - fz * rh;
      ft.ankle.set(hx + fx * (rh * c - h * sn), ft.p.y + h * c + rh * sn, hz + fz * (rh * c - h * sn));
    } else { // heel up, rolling over the ball of the foot (12 cm ahead of the ankle)
      const r = 0.12 * k, a = -pitch, c = Math.cos(a), sn = Math.sin(a);
      const bx = ft.p.x + fx * r, bz = ft.p.z + fz * r;
      ft.ankle.set(bx - fx * (r * c - h * sn), ft.p.y + h * c + r * sn, bz - fz * (r * c - h * sn));
    }
    ft.fYaw = ft.yaw; ft.fPitch = pitch + ft.slope;
  }

  /** Swing: from lift-off to the landing along an arc (peak at liftAt), heel kick when running. */
  private swingTarget(ft: Foot, I: LocoIn, w: number) {
    const k = I.k / 0.76, h = 0.08 * k;
    // world-space progress close to linear: the body runs on meanwhile, so an ease-in would leave the foot trailing
    const e = w * 0.8 + ss(w) * 0.2;
    _v.set(ft.p.x, ft.p.y + h, ft.p.z);
    ft.ankle.lerpVectors(ft.s, _v, e);
    const la = Math.max(0.1, this.liftAt);
    const arc = w < la ? Math.sin((Math.PI / 2) * (w / la)) : Math.cos((Math.PI / 2) * ((w - la) / (1 - la)));
    const climb = Math.max(0, ft.p.y - ft.s.y + h) * 0.7;
    ft.ankle.y += (this.lift + climb) * arc;
    // heel kick: early swing the foot rises behind toward the seat
    if (this.kick > 0.001) {
      const kk = w < 0.65 ? Math.sin(Math.PI * (w / 0.65)) : 0, s = this.speed, dx = s > 1e-3 ? I.vel.x / s : 0, dz = s > 1e-3 ? I.vel.z / s : 0;
      // (toward the seat: up, and forward of the straight path, so the knee folds instead of the leg stretching back)
      ft.ankle.y += this.kick * kk; ft.ankle.x += dx * this.kick * 0.6 * kk; ft.ankle.z += dz * this.kick * 0.6 * kk;
    }
    let pitch = 0; for (let i = 0; i < 4; i++) if (this.w[i] > 0.001) pitch += this.w[i] * curve(GAITS[i].swingPitch, w);
    pitch *= Math.PI / 180; if (this.dir !== "fwd") pitch *= 0.4;
    const yawT = I.yaw + ft.side * 0.08;
    ft.fYaw = ft.sYaw + wrap(yawT - ft.sYaw) * ss(w);
    ft.fPitch = pitch;
    void _f; void _r;
  }
}
