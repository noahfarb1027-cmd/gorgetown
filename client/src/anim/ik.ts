/**
 * Analytic two-bone IK (law of cosines with a pole vector), our own implementation for the Avatar v3 legs (and any
 * limb whose bones point along −y in their rest pose: upper bone → mid bone → end bone, the hinge being the mid bone's
 * local x axis, bending toward local −z).
 *
 * solveTwoBone() takes world-space joint positions and a target, and writes the LOCAL quaternions of the upper and mid
 * bones (relative to their current parents), so the result composes with whatever FK pose the parents have.
 */
import * as THREE from "three";

const _d = new THREE.Vector3(), _n = new THREE.Vector3(), _k = new THREE.Vector3(), _t = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const _m = new THREE.Matrix4(), _qw = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qu = new THREE.Quaternion();

/** World rotation of an object from its matrixWorld (uniform scale allowed). */
export function worldQuat(o: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  const e = o.matrixWorld.elements;
  const sx = Math.hypot(e[0], e[1], e[2]) || 1, sy = Math.hypot(e[4], e[5], e[6]) || 1, sz = Math.hypot(e[8], e[9], e[10]) || 1;
  _m.set(e[0] / sx, e[4] / sy, e[8] / sz, 0, e[1] / sx, e[5] / sy, e[9] / sz, 0, e[2] / sx, e[6] / sy, e[10] / sz, 0, 0, 0, 0, 1);
  return out.setFromRotationMatrix(_m);
}

/** World quaternion of a bone frame whose +y points along `up` and whose −z leans toward `fwd` (fwd ⟂-projected). */
export function frameQuat(up: THREE.Vector3, fwd: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _y.copy(up).normalize();
  _z.copy(fwd).addScaledVector(_y, -fwd.dot(_y)).negate();
  if (_z.lengthSq() < 1e-10) _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
  _z.normalize();
  _x.crossVectors(_y, _z).normalize();
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

export interface TwoBone {
  upper: THREE.Object3D; mid: THREE.Object3D;
  /** Lengths (world units) of upper → mid and mid → end. */
  a: number; b: number;
}

/**
 * Solve: hip (world position of `upper`), target (world end position), pole (world direction the knee should point to).
 * Writes local quaternions into upperQ / midQ (not applied). Returns how far the target was out of reach (≥ 0).
 */
export function solveTwoBone(L: TwoBone, hip: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, upperQ: THREE.Quaternion, midQ: THREE.Quaternion): number {
  const a = L.a, b = L.b;
  _d.subVectors(target, hip);
  const dist = _d.length();
  const c = THREE.MathUtils.clamp(dist, Math.abs(a - b) + 1e-4, (a + b) * 0.9995);
  const short = Math.max(0, dist - c);
  if (dist < 1e-6) _d.set(0, -1, 0); else _d.multiplyScalar(1 / dist);
  // bend plane normal toward the pole
  _n.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_n.lengthSq() < 1e-8) _n.set(0, 0, -1).addScaledVector(_d, _d.z);
  _n.normalize();
  const cosA = THREE.MathUtils.clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1), sinA = Math.sqrt(1 - cosA * cosA);
  _k.copy(hip).addScaledVector(_d, a * cosA).addScaledVector(_n, a * sinA); // knee
  _t.copy(hip).addScaledVector(_d, c); // reachable end
  // upper bone: +y from knee to hip, −z toward the bend
  frameQuat(_y.subVectors(hip, _k), _n, _qw);
  worldQuat(L.upper.parent!, _qp);
  upperQ.copy(_qp).invert().multiply(_qw);
  // mid bone, relative to the upper's new world rotation
  _qu.copy(_qw);
  frameQuat(_y.subVectors(_k, _t), _n, _qw);
  midQ.copy(_qu).invert().multiply(_qw);
  return short;
}

/** Local quaternion for `bone` so its world rotation becomes `worldQ`, given the parent's world rotation. */
export function localFromWorld(parentWorld: THREE.Quaternion, worldQ: THREE.Quaternion, out: THREE.Quaternion) {
  return out.copy(parentWorld).invert().multiply(worldQ);
}
