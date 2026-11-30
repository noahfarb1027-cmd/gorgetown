/**
 * Big Red Bikes — the rider: an Avatar v3 posed on a BikeRig (docs/REFERENCE_SSIM.md spec "Big Red Bikes" §4).
 *
 * The bike is a child of the avatar's root at the root origin, so bike space = root space. Each frame:
 *   1. pelvis on the saddle (or lifted and forward when standing on the pedals, or beside the bike while mounting),
 *      torso leaning over the bars, a sway with the pedal stroke when standing, chest and head turning with the
 *      steering and toward where the player looks;
 *   2. legs: two-bone IK (anim/ik.ts) puts the ball of each foot on its pedal, the ankle working through the stroke
 *      (heel down at the top, toes down at the back); a foot comes down to the ground when stopped;
 *   3. arms: a two-bone solve of our own (the elbow bends the other way from a knee) puts the hands on the grips,
 *      forearms turned palms-down, fingers wrapped forward over the bar.
 * Mounting and dismounting are a timeline over `mount` (0 beside the bike, 1 seated): lean in and take the bars, the
 * right leg swings over the rear, sit, feet onto the pedals.
 */
import * as THREE from "three";
import { Avatar } from "../avatar";
import { RIG } from "../avatar_rig";
import { solveTwoBone, worldQuat, frameQuat, type TwoBone } from "../anim/ik";
import { GEO, pedalAt, type BikeRig } from "./mesh";

export interface RiderState {
  /** 0 = standing beside the bike (left), 1 = seated riding. */
  mount: number;
  /** 0..1 a foot (left) down on the ground at a stop. */
  footDown: number;
  /** 0..1 standing on the pedals. */
  stand: number;
  /** Crank angle (rad), front steer angle (rad, + left), head look relative to the bike (rad, + left). */
  crank: number; steer: number; look: number;
  /** Seconds (breathing, sway). */
  t: number;
}
export const newRiderState = (): RiderState => ({ mount: 1, footDown: 0, stand: 0, crank: Math.PI / 2, steer: 0, look: 0, t: 0 });

/** QA readout: how far the IK left the feet / hands from their targets (m) last pose. */
export const riderDbg = { foot: 0, hand: 0, measure: false };

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = THREE.MathUtils.lerp;
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _hip = new THREE.Vector3(), _sh = new THREE.Vector3(), _el = new THREE.Vector3(), _wr = new THREE.Vector3();
const _t = new THREE.Vector3(), _pole = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _ik1 = new THREE.Quaternion(), _ik2 = new THREE.Quaternion();
const _e = new THREE.Euler(), _m = new THREE.Matrix4();
const _targets = [new THREE.Vector3(), new THREE.Vector3()], _fing = new THREE.Vector3();

/** Height factor of an avatar's look (Avatar.hk: 1 + h / 176). */
const HK = new WeakMap<object, number>();
export function heightK(a: Avatar): number {
  let k = HK.get(a.look);
  if (k === undefined) { k = 1 + Avatar.lookStyle(a.look).h / 176; HK.set(a.look, k); }
  return k;
}

/** Ankle target (bike space) for the ball of the foot on the pedal at crank angle a (this pedal's own angle). */
function ankleOnPedal(phi: number, side: -1 | 1, k: number, out: THREE.Vector3) {
  pedalAt(phi, side, out);
  const a = side > 0 ? phi : phi + Math.PI;
  const pitch = -0.08 - 0.2 * Math.sin(a + 0.5); // toes up a little at the top, down at the back of the stroke
  const h = 0.08 * k, r = 0.115 * k; // ankle above / behind the ball of the foot
  out.y += h * Math.cos(pitch) - r * Math.sin(pitch) + 0.014; out.z += h * Math.sin(pitch) + r * Math.cos(pitch);
  return pitch;
}

/** Saddle travel (m along the seat tube) that leaves the leg 4 % short of straight at the bottom of the stroke. */
export function fitSaddle(hk: number): number {
  const S = Avatar.SCALE * hk, leg = (RIG.hipY - RIG.ankleY) * S, k = S / 0.76, hx = RIG.hipX * S;
  let best = GEO.saddleMin;
  for (let s = GEO.saddleMin; s <= GEO.saddleMax; s += 0.005) {
    const hip = _hip.copy(GEO.bb).addScaledVector(GEO.seatDir, s).add(_v2.set(0, 0.07, 0.01));
    let far = 0;
    for (let i = 0; i < 24; i++) { ankleOnPedal((i / 24) * Math.PI * 2, 1, k, _t); far = Math.max(far, Math.hypot(_t.x - hx, _t.y - hip.y, _t.z - hip.z)); }
    if (far <= leg * 0.955) best = s; else break;
  }
  return best;
}

/** Bike-space hip (joint centre) for the state: beside / straddling / seated / standing on the pedals. */
function hipTarget(rig: BikeRig, R: RiderState, S: number, out: THREE.Vector3) {
  const seat = _v.copy(rig.saddle.position).add(rig.seat.position);
  const standY = (0.95 + RIG.hipY) * S;
  const m = R.mount;
  // beside (left, standing) → straddling the top tube → seated
  const bx = -0.44, by = standY - 0.02, bz = 0.1, sx = 0, sy = Math.min(standY - 0.04, seat.y - 0.02), sz = 0.12;
  const a = ss(0.25, 0.68, m), b = ss(0.7, 0.98, m);
  out.set(lerp(lerp(bx, sx, a), seat.x, b), lerp(lerp(by, sy, a), seat.y, b), lerp(lerp(bz, sz, a), seat.z, b));
  // standing on the pedals: up and forward over the cranks, with a side-to-side sway in time with the stroke
  const st = R.stand * b;
  if (st > 0) { out.y += 0.13 * st; out.z -= 0.2 * st; out.x += Math.sin(R.crank) * 0.035 * st; }
  else out.x += Math.sin(R.crank) * 0.008 * b; // seated: a little hip rock
  // a foot down at a stop: slide forward off the saddle toward the left
  const fd = R.footDown * b;
  if (fd > 0) { out.y -= 0.05 * fd; out.z -= 0.08 * fd; out.x -= 0.05 * fd; }
  return out;
}

/** Pose the avatar on the bike (call every frame the avatar is riding; the bike is in the avatar's root). */
export function poseRider(av: Avatar, rig: BikeRig, R: RiderState, ground: ((x: number, z: number, y: number) => number) | null) {
  const hk = heightK(av), S = Avatar.SCALE * hk, k = S / 0.76;
  const m = R.mount, seated = ss(0.7, 0.98, m), swing = ss(0.3, 0.72, m);
  // ── torso ──
  const tilt = lerp(-0.12, -0.36, seated) - 0.14 * R.stand * seated - 0.05 * R.footDown * seated;
  const sway = R.stand * seated * Math.sin(R.crank) * 0.09;
  _e.set(tilt, R.steer * 0.12 * seated, sway * 0.6 + R.footDown * seated * 0.05, "YXZ");
  av.body.quaternion.setFromEuler(_e); av.body.scale.setScalar(S);
  hipTarget(rig, R, S, _hip);
  _v.set(0, RIG.hipY * S, 0).applyQuaternion(av.body.quaternion);
  av.body.position.copy(_hip).sub(_v);
  const breathe = Math.sin(R.t * 1.6) * 0.015;
  setR(av.spine, lerp(-0.04, -0.16, seated) - 0.05 * R.stand + breathe, R.steer * 0.12, -sway * 0.4);
  setR(av.chest, lerp(-0.02, -0.12, seated) - 0.04 * R.stand - breathe, R.steer * 0.18 + R.look * 0.15, -sway * 0.5);
  // the head stays level and looks down the road (and toward where the camera looks / the turn)
  const lean = -(tilt + lerp(-0.04, -0.16, seated) + lerp(-0.02, -0.12, seated));
  const look = THREE.MathUtils.clamp(R.look * 0.8 + R.steer * 0.5, -1.1, 1.1);
  setR(av.neck, -lean * 0.45 - 0.05, look * 0.35, 0);
  setR(av.headBone, -lean * 0.4 + 0.05, look * 0.5, -sway * 0.3);
  av.root.updateMatrixWorld(true);
  const W = av.root.matrixWorld;

  // ── legs ──
  const legs: [THREE.Bone, THREE.Bone, THREE.Bone][] = [[av.legL, av.shinL, av.footL], [av.legR, av.shinR, av.footR]];
  const pitches = [0, 0];
  const gL = ground ?? (() => NaN);
  const groundAt = (lx: number, lz: number, out: THREE.Vector3) => {
    out.set(lx, 0, lz).applyMatrix4(W);
    const g = gL(out.x, out.z, out.y + 0.6);
    out.y = (Number.isFinite(g) && Math.abs(g - out.y) < 1 ? g : out.y) + 0.08 * k;
    return out;
  };
  for (let i = 0; i < 2; i++) {
    const side: -1 | 1 = i === 0 ? -1 : 1, T = _targets[i];
    const p = ankleOnPedal(R.crank, side, k, _t);
    T.copy(_t).applyMatrix4(W); pitches[i] = p * seated;
    // mounting / dismounting: feet on the ground beside the bike; the right leg swings up over the rear
    if (seated < 1) {
      const gx = side < 0 ? -0.36 : -0.56, gz = side < 0 ? 0.0 : 0.22;
      groundAt(gx, gz, _v2);
      if (side < 0) T.lerpVectors(_v2, T, seated);
      else {
        // swing path (bike space): beside → up behind the saddle, over the rack → down on the right → pedal
        const u = swing;
        if (u <= 0) T.copy(_v2);
        else if (u < 1) {
          const ax = lerp(-0.4, 0.34, u), az = 0.42 + Math.sin(Math.PI * u) * 0.32, ay = 0.12 + Math.sin(Math.PI * u) * 1.0;
          _v.set(ax, ay, az).applyMatrix4(W);
          T.copy(_v);
        } else { groundAt(0.34, 0.12, _v); T.lerpVectors(_v, T, seated); }
      }
    }
    // a foot down at a stop: the left foot to the ground beside the bike
    if (side < 0 && R.footDown > 0 && seated > 0) { groundAt(-0.36, -0.06, _v); T.lerp(_v, R.footDown * seated); pitches[i] *= 1 - R.footDown; }
  }
  const bodyQ = worldQuat(av.body, _qb), rootQ = worldQuat(av.root, _qr);
  let footErr = 0;
  for (let i = 0; i < 2; i++) {
    const [leg, shin, foot] = legs[i], side = i === 0 ? -1 : 1;
    _hip.setFromMatrixPosition(leg.matrixWorld); _v.setFromMatrixPosition(shin.matrixWorld); _v2.setFromMatrixPosition(foot.matrixWorld);
    const chain: TwoBone = { upper: leg, mid: shin, a: _hip.distanceTo(_v), b: _v.distanceTo(_v2) };
    // knees forward over the pedals, a touch outward (more while swinging over)
    _pole.set(side * (0.12 + (i === 1 ? 0.5 * Math.sin(Math.PI * swing) : 0)), 0.15, -1).applyQuaternion(rootQ);
    solveTwoBone(chain, _hip, _targets[i], _pole, _ik1, _ik2);
    leg.quaternion.copy(_ik1); shin.quaternion.copy(_ik2);
    // foot: along the bike, pitched with the stroke
    _q.copy(bodyQ).multiply(leg.quaternion).multiply(shin.quaternion);
    _e.set(pitches[i], 0, 0, "XYZ"); _q2.setFromEuler(_e).premultiply(rootQ);
    foot.quaternion.copy(_q).invert().multiply(_q2);
    if (riderDbg.measure) { leg.updateMatrixWorld(true); _v.setFromMatrixPosition(foot.matrixWorld); footErr = Math.max(footErr, _v.distanceTo(_targets[i])); }
  }

  // ── arms: hands on the grips ──
  const chestQ = worldQuat(av.chest, _qc);
  const arms: [THREE.Bone, THREE.Bone, THREE.Bone][] = [[av.armL, av.foreL, av.handL], [av.armR, av.foreR, av.handR]];
  const up = _y.set(0, 1, 0).applyQuaternion(rootQ), fwd = _z.set(0, 0, -1).applyQuaternion(rootQ), right = _x.set(1, 0, 0).applyQuaternion(rootQ);
  let handErr = 0;
  for (let i = 0; i < 2; i++) {
    const [arm, fore, hand] = arms[i], s = i === 0 ? -1 : 1;
    const grip = (s < 0 ? rig.gripL : rig.gripR);
    grip.updateMatrixWorld(); _t.setFromMatrixPosition(grip.matrixWorld);
    // fingers wrap forward and down over the bar; the wrist sits behind and above the grip
    const fingers = _fing.copy(fwd).multiplyScalar(0.8).addScaledVector(up, -0.6).normalize();
    _wr.copy(_t).addScaledVector(fingers, -0.07 * k).addScaledVector(up, 0.03 * k);
    // before the hands reach the bars (start of a mount) they hang a little forward
    const reach = ss(0.0, 0.25, m);
    _sh.setFromMatrixPosition(arm.matrixWorld);
    if (reach < 1) { _v.copy(_sh).addScaledVector(up, -0.5 * k).addScaledVector(fwd, 0.15).addScaledVector(right, s * 0.08); _wr.lerpVectors(_v, _wr, reach); }
    _el.setFromMatrixPosition(fore.matrixWorld); _v2.setFromMatrixPosition(hand.matrixWorld);
    const a = _sh.distanceTo(_el), b = _el.distanceTo(_v2);
    // elbow: law of cosines in the plane through shoulder → wrist and the pole (out, back and down)
    _d.subVectors(_wr, _sh); const dist = _d.length(); _d.normalize();
    const c = THREE.MathUtils.clamp(dist, Math.abs(a - b) + 1e-4, (a + b) * 0.999);
    _pole.copy(right).multiplyScalar(s * 0.8).addScaledVector(up, -0.6).addScaledVector(fwd, -0.35);
    _n.copy(_pole).addScaledVector(_d, -_pole.dot(_d)).normalize();
    const cosA = THREE.MathUtils.clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
    _el.copy(_sh).addScaledVector(_d, a * cosA).addScaledVector(_n, a * sinA);
    _wr.copy(_sh).addScaledVector(_d, c);
    // upper arm: +y from elbow to shoulder, front (−z) toward the inside of the bend (the wrist side)
    frameQuat(_v.subVectors(_sh, _el), _v2.subVectors(_wr, _sh), _q);
    arm.quaternion.copy(chestQ).invert().multiply(_q);
    // forearm: +y from wrist to elbow, thumb side (−z) turned in toward the stem (palms down on a flat bar)
    _q2.copy(_q);
    frameQuat(_v.subVectors(_el, _wr), _v2.copy(right).multiplyScalar(-s).addScaledVector(up, 0.35), _q);
    fore.quaternion.copy(_q2).invert().multiply(_q);
    // hand: fingers (−y) along `fingers`, palm (−s·x) facing down onto the bar
    _y.copy(fingers).negate(); _x.copy(up).multiplyScalar(s); _x.addScaledVector(_y, -_x.dot(_y)).normalize(); _z.crossVectors(_x, _y);
    _m.makeBasis(_x, _y, _z); _q2.setFromRotationMatrix(_m);
    // relax the wrist halfway between the forearm and the bar grip (a stiff 90° wrist reads as broken)
    hand.quaternion.copy(_q).invert().multiply(_q2);
    _q.identity(); hand.quaternion.slerp(_q, 0.15);
    // restore the shared basis vectors for the other arm
    up.set(0, 1, 0).applyQuaternion(rootQ); fwd.set(0, 0, -1).applyQuaternion(rootQ); right.set(1, 0, 0).applyQuaternion(rootQ);
    if (riderDbg.measure) { arm.updateMatrixWorld(true); _v.setFromMatrixPosition(hand.matrixWorld); handErr = Math.max(handErr, _v.distanceTo(_wr)); }
  }
  riderDbg.foot = footErr; riderDbg.hand = handErr;
}

function setR(b: THREE.Bone, x: number, y: number, z: number) { _e.set(x, y, z, "XYZ"); b.quaternion.setFromEuler(_e); }
