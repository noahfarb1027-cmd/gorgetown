/**
 * Avatar v3 body: adult proportions and the part builders shared by the player / remote / story Avatar (avatar.ts, one
 * skinned mesh) and the instanced campus pedestrians (world/life/geo.ts, posed in a shader). Our own design
 * (docs/REFERENCE_SSIM.md "Avatar v3"): sized from adult anthropometry, not from any other game.
 *
 * Body space (before Avatar.SCALE = 0.76): origin at the body pivot (the root bone: 0.95 above the soles, unchanged
 * from v1/v2 so interiors, pedestrians and games that place the body keep working), +y up, the person faces −z.
 *   soles −0.95 (0 m) · ankles −0.845 · knees −0.29 (0.50 m) · hip joints +0.25 (0.91 m = 52 % of height)
 *   waist 0.40–0.48 · chest 0.70 · shoulder joints 0.925 (1.43 m) · chin 1.04 · eyes 1.205 · crown 1.37 (+ hair)
 *   ≈ 1.76–1.79 m tall once scaled; the head (chin to crown 0.33 → 0.25 m) is ≈ 7 heads: a touch larger than life.
 * Joints the animation rotates about are in RIG; every builder returns geometry already placed in body space.
 * `wf` (optional) gives a part smooth two-bone skin weights near a joint (knees, elbows, hips, waist, neck), so the
 * single mesh bends without cracks; pedestrians ignore it (rigid shader groups).
 */
import * as THREE from "three";

export const RIG = {
  soleY: -0.95, ankleY: -0.845, kneeY: -0.29,
  hipX: 0.112, hipY: 0.25,       // thigh pivots (±x)
  spineY: 0.4, chestY: 0.66,     // waist and mid-back pivots
  shoulderX: 0.215, shoulderY: 0.925,
  elbowY: 0.5, wristY: 0.165, handLen: 0.25,
  neckY: 0.94,                   // neck pivot (base of the neck)
  headPivY: 1.075,               // head pivot (top of the neck)
  headY: 1.205, headZ: -0.01,    // face centre (eye line) — accessories and games attach around it
  headR: 0.112,                  // half the head's width
  skullY: 1.232, skullR: [0.112, 0.138, 0.14] as const, chinY: 1.04, crownY: 1.37,
  /** narrow build: shoulder joints ±0.192 */
  shoulderXNarrow: 0.192,
} as const;

/** Bones of the Avatar skeleton (indices into skinIndex). 0–10 are also the pedestrians' shader groups (geo.ts). */
export const enum Bone {
  Body = 0, Spine = 1, Head = 2, ArmL = 3, ForeL = 4, ArmR = 5, ForeR = 6, LegL = 7, ShinL = 8, LegR = 9, ShinR = 10,
  Chest = 11, Neck = 12, HandL = 13, HandR = 14, FootL = 15, FootR = 16, Jaw = 17, Lids = 18, Hair = 19, Pack = 20,
}
export const BONE_COUNT = 21;
/** Parent of each bone (−1 = the root) and its pivot in body space for the broad build (avatar.ts builds the skeleton). */
export const BONE_PARENT: readonly number[] = [-1, 0, 12, 11, 3, 11, 5, 0, 7, 0, 9, 1, 11, 4, 6, 8, 10, 2, 2, 2, 11];
/** A pedestrian shader group never moves these on their own: they ride their parent's group. */
export const RIGID_OF: Readonly<Record<number, number>> = { 11: 1, 12: 2, 13: 4, 14: 6, 15: 8, 16: 10, 17: 2, 18: 2, 19: 2, 20: 1 };

/** Colour roles: the Avatar resolves them to its look's colours, pedestrians to per-instance colour slots. */
export type Role = "top" | "topShade" | "topDark" | "pants" | "pantsShade" | "skin" | "skinShade" | "hair" | "shoe" | "sole" | "eye" | "white" | "lip" | "sock" | "fixed" | "mouth" | "iris";

export interface RigPart {
  g: THREE.BufferGeometry;
  bone: Bone;
  role: Role;
  /** Fixed colour (role "fixed"). */
  color?: string;
  /** Variant tag (pedestrians switch variants per instance): "hood", "hair0".., "shorts", "pants", "tee", "sleeve", "jacket", "puffer"… */
  tag?: string;
  /** Smooth skinning: (x, y, z body space) → [other bone, its weight 0..1]; the rest goes to `bone`. */
  wf?: (x: number, y: number, z: number) => [number, number];
}

/** Body measurements that depend on the look's build (0 narrow, 1 broad). */
export interface Build { b: number; shoulderX: number; chest: number; waist: number; hips: number; arm: number; leg: number; bust: number }
export function buildOf(b: number | undefined): Build {
  const k = b === 0 ? 0 : 1;
  return k === 1
    ? { b: 1, shoulderX: RIG.shoulderX, chest: 1, waist: 1, hips: 1, arm: 1, leg: 1, bust: 0 }
    : { b: 0, shoulderX: RIG.shoulderXNarrow, chest: 0.9, waist: 0.86, hips: 1.05, arm: 0.88, leg: 0.95, bust: 1 };
}
const BROAD = buildOf(1);

// ───────────────────────── geometry helpers ─────────────────────────
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/** Non-indexed, position + normal only, transformed (scale → rotate → translate). */
export function place(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", src.attributes.position.clone());
  out.setAttribute("normal", src.attributes.normal.clone());
  if (src !== g) src.dispose();
  g.dispose();
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  out.applyMatrix4(_m);
  return out;
}
/** Apply a matrix to a placed part (returns it). */
export function xf(g: THREE.BufferGeometry, m: THREE.Matrix4) { g.applyMatrix4(m); return g; }
const sphere = (r: number, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);
const cap = (r: number, theta: number, w = 12, h = 6, phi0 = 0, phiLen = Math.PI * 2) => new THREE.SphereGeometry(r, w, h, phi0, phiLen, 0, theta);
const capsule = (r: number, len: number, radial = 8, capSeg = radial > 6 ? 2 : 1) => new THREE.CapsuleGeometry(r, Math.max(0.001, len), capSeg, radial);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Rounded-corner box (chamfered profile extruded with a 1-step bevel): w × h × d outer size. */
export function softBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
  const s = new THREE.Shape(), iw = w - 2 * r, ih = h - 2 * r, x = -iw / 2, y = -ih / 2;
  s.moveTo(x, y - r); s.lineTo(x + iw, y - r); s.quadraticCurveTo(x + iw + r, y - r, x + iw + r, y);
  s.lineTo(x + iw + r, y + ih); s.quadraticCurveTo(x + iw + r, y + ih + r, x + iw, y + ih + r);
  s.lineTo(x, y + ih + r); s.quadraticCurveTo(x - r, y + ih + r, x - r, y + ih);
  s.lineTo(x - r, y); s.quadraticCurveTo(x - r, y - r, x, y - r);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelSize: r * 0.9, bevelThickness: r, bevelSegments: 2, curveSegments: 2 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  g.computeVertexNormals();
  return g;
}

/**
 * Lofted closed tube along +y: rings [y, rx, rz, cz?, cx?] from bottom to top (elliptical, `seg` around), fan caps at
 * both ends. Indexed with smooth normals (place() keeps them).
 */
export function loft(rings: readonly (readonly number[])[], seg: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (const [y, rx, rz, cz = 0, cx = 0] of rings) for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; pos.push(cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz); }
  const n = rings.length;
  for (let r = 0; r < n - 1; r++) for (let i = 0; i < seg; i++) {
    const a = r * seg + i, b = r * seg + ((i + 1) % seg), c = (r + 1) * seg + i, d = (r + 1) * seg + ((i + 1) % seg);
    idx.push(a, b, c, b, d, c);
  }
  const ring = (k: number) => rings[k], ctr = (k: number) => { const [y, , , cz = 0, cx = 0] = ring(k); return [cx, y, cz]; };
  const b0 = pos.length / 3; pos.push(...ctr(0));
  const t0 = pos.length / 3; pos.push(...ctr(n - 1));
  for (let i = 0; i < seg; i++) {
    idx.push(b0, (i + 1) % seg, i);
    idx.push(t0, (n - 1) * seg + i, (n - 1) * seg + ((i + 1) % seg));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Round tube about a vertical axis at (cx, cz): profile [y, r] bottom → top, radii scaled by (sx, sz). */
const limb = (cx: number, cz: number, prof: readonly (readonly [number, number])[], seg: number, sx = 1, sz = 1) => loft(prof.map(([y, r]) => [y, r * sx, r * sz, cz, cx]), seg);

const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Weight toward `other` that rises from 0 at y = a to `max` at y = b. */
const wY = (other: Bone, a: number, b: number, max = 1) => (_x: number, y: number): [number, number] => [other, ss(a, b, y) * max];

// ───────────────────────── legacy-space adapters ─────────────────────────
// Hats, glasses, scarves, packs and charms (avatar_items.ts) and the pedestrians' beanie / pack were drawn around the
// v1/v2 body (head centre 1.10 with radius 0.25, torso 0.14–0.75, chest radius 0.245 × 0.163). These matrices carry
// that space onto the v3 head and torso, so every item keeps fitting without being redrawn.
/** v2 head space → v3 head (non-uniform: the v3 head is narrower than tall). */
export const HEAD_XF = new THREE.Matrix4().makeTranslation(0, RIG.headY - 0.003, RIG.headZ)
  .multiply(new THREE.Matrix4().makeScale(0.49, 0.6, 0.6)).multiply(new THREE.Matrix4().makeTranslation(0, -1.1, 0.01));
/** v2 torso space → v3 torso. */
export const TORSO_XF = new THREE.Matrix4().makeTranslation(0, 0.42, 0)
  .multiply(new THREE.Matrix4().makeScale(0.86, 0.85, 0.95)).multiply(new THREE.Matrix4().makeTranslation(0, -0.14, 0));
/** Same as TORSO_XF but keeps an item's own size (centre moves, scale 1): backpacks stay a real daypack's size. */
export function torsoAt(x: number, y: number, z: number): THREE.Vector3 { return new THREE.Vector3(x, y, z).applyMatrix4(TORSO_XF); }

// ───────────────────────── body parts ─────────────────────────
export type TopStyle = "hoodie" | "jacket" | "tee" | "crew" | "puffer";
export const TOP_STYLES: TopStyle[] = ["hoodie", "jacket", "tee", "crew"];
export const HAIR_STYLES = ["Short", "Buzz", "Long", "Bun", "Curly", "Ponytail", "Bob", "Swept"] as const;
export const HAIR_COLORS = ["#1c1714", "#3b2a20", "#6a4630", "#9a6a3c", "#c9a46a", "#a4442a", "#8d8a86", "#e3d7c2"];

const P = (g: THREE.BufferGeometry, bone: Bone, role: Role, tag?: string, color?: string, wf?: RigPart["wf"]): RigPart => ({ g, bone, role, tag, color, wf });

/** Torso rings (y, rx, rz, cz) for a build, bulk k (puffer). */
function torsoRings(B: Build, k: number, lo: boolean) {
  const c = B.chest * k, w = B.waist * k, bz = B.bust * 0.012;
  const r: number[][] = [
    [0.39, 0.188 * w * B.hips ** 0.5, 0.132 * k, 0],
    [0.47, 0.178 * w, 0.126 * k, 0],
    [0.57, 0.184 * (w + c) / 2, 0.132 * k, -0.002],
    [0.69, 0.2 * c, 0.146 * k + bz, -0.006 - bz],
    [0.79, 0.21 * c, 0.144 * k + bz * 0.6, -0.006 - bz * 0.5],
    [0.865, 0.205 * c, 0.128 * k, 0],
    [0.925, 0.168 * c, 0.108 * k, 0.004],
    [0.965, 0.1 * (k > 1 ? 1.25 : 1), 0.082 * (k > 1 ? 1.2 : 1), 0.0],
    [0.98, 0.078 * (k > 1 ? 1.3 : 1), 0.068 * (k > 1 ? 1.25 : 1), 0.0],
  ];
  return lo ? [r[0], r[1], r[3], r[5], r[6], r[8]] : r;
}

/** Pelvis (pants), torso, neck (+ style details). Pedestrians call it with tagged = true (every variant, tagged). */
export function torsoParts(style: TopStyle, lod: "hi" | "lo" = "hi", tagged = false, B: Build = BROAD): RigPart[] {
  const hi = lod === "hi", seg = hi ? 16 : 8;
  const puffer = style === "puffer", k = puffer ? 1.14 : 1;
  const tg = (t: string) => (tagged ? t : undefined);
  const h = B.hips;
  const pelvis = loft([[0.12, 0.08, 0.07, 0.01], [0.17, 0.165 * h, 0.118, 0.005], [0.26, 0.205 * h, 0.135, 0], [0.35, 0.2 * h, 0.132, 0], [0.45, 0.176 * B.waist, 0.124, 0], [0.47, 0.15 * B.waist, 0.1, 0]].filter((_, i) => hi || i !== 3), seg);
  const out: RigPart[] = [
    P(place(pelvis), Bone.Body, "pants"),
    P(place(loft(torsoRings(B, k, !hi), seg)), Bone.Spine, "top", undefined, undefined, wY(Bone.Chest, 0.56, 0.76)),
    // neck: skin, from inside the collar up into the head
    P(place(limb(0, -0.004, [[0.9, 0.068], [0.98, 0.064], [1.04, 0.058], [1.1, 0.054], [1.13, 0.04]], hi ? 10 : 6, 1, 1.05)), Bone.Neck, "skin", undefined, undefined, wY(Bone.Head, 1.03, 1.1, 0.9)),
  ];
  if (hi) out.push(P(place(limb(0, 0, [[0.43, 0.179 * B.waist], [0.455, 0.181 * B.waist]], seg, 1, 0.71)), Bone.Body, "pantsShade")); // waistband
  if (!hi && !tagged) return out;
  const ts = hi ? 14 : 8, tt = hi ? 6 : 4;
  // hem band at the waist
  if (style !== "tee") out.push(P(place(limb(0, 0, [[0.39, 0.193 * k * B.waist], [0.44, 0.19 * k * B.waist]], seg, 1, 0.7)), Bone.Spine, "topShade", tg(style)));
  if (style === "hoodie" || tagged) {
    const t = tg("hood");
    out.push(P(place(new THREE.TorusGeometry(0.1, 0.034, tt, ts - 2, Math.PI), 0, 0.95, 0.03, Math.PI / 2 + 0.3, 0, 0), Bone.Chest, "topShade", t)); // hood rim behind the neck
    out.push(P(place(sphere(1, hi ? 12 : 6, hi ? 8 : 4), 0, 0.91, 0.135, -0.5, 0, 0, 0.13, 0.12, 0.06), Bone.Pack, "topShade", t)); // hood lying on the back
    out.push(P(place(hi ? softBox(0.25, 0.12, 0.03, 0.012) : box(0.25, 0.12, 0.03), 0, 0.5, -0.135, -0.07), Bone.Spine, "topShade", t)); // kangaroo pocket
    if (hi) for (const sx of [-0.035, 0.035]) out.push(P(place(box(0.01, 0.12, 0.01), sx, 0.86, -0.152, -0.2), Bone.Chest, "fixed", t, "#ecebe6")); // drawstrings
  }
  if (style === "jacket" || tagged) {
    const t = tg("jacket");
    out.push(P(place(box(0.012, 0.52, 0.012), 0, 0.68, -0.148, -0.03), Bone.Chest, "topDark", t, undefined, wY(Bone.Spine, 0.6, 0.5)));
    out.push(P(place(new THREE.CylinderGeometry(0.085, 0.1, 0.075, ts - 2, 1, true), 0, 0.975, -0.002), Bone.Chest, "topShade", t)); // collar
    for (const sx of [-0.11, 0.11]) out.push(P(place(box(0.085, 0.012, 0.03), sx, 0.52, -0.135, -0.1, sx > 0 ? 0.15 : -0.15), Bone.Spine, "topDark", t));
  }
  if (style === "crew" || style === "tee" || tagged) {
    const t = tg("crew");
    out.push(P(place(new THREE.TorusGeometry(0.07, 0.012, 3, ts - 2), 0, 0.968, -0.004, Math.PI / 2 - 0.12), Bone.Chest, "topShade", t)); // rib collar
  }
  if (puffer) {
    for (const y of [0.52, 0.66, 0.8]) out.push(P(place(limb(0, -0.004, [[y - 0.009, 0.215 * k * B.chest], [y + 0.009, 0.215 * k * B.chest]], seg, 1, 0.72)), y < 0.66 ? Bone.Spine : Bone.Chest, "topShade"));
    out.push(P(place(new THREE.CylinderGeometry(0.095, 0.115, 0.13, 12, 1, true), 0, 0.985, 0), Bone.Chest, "top"));
    out.push(P(place(box(0.014, 0.58, 0.012), 0, 0.67, -0.172), Bone.Chest, "topDark"));
  }
  return out;
}

/** One arm: upper arm (Arm bone), forearm (Fore), hand (Hand). side −1 = left (−x). */
export function armParts(side: -1 | 1, style: TopStyle, lod: "hi" | "lo" = "hi", tagged = false, B: Build = BROAD): RigPart[] {
  const R = RIG, x = side * B.shoulderX, hi = lod === "hi", k = style === "puffer" ? 1.3 : 1, a = B.arm;
  const arm = side < 0 ? Bone.ArmL : Bone.ArmR, fore = side < 0 ? Bone.ForeL : Bone.ForeR, hand = side < 0 ? Bone.HandL : Bone.HandR;
  const rad = hi ? 10 : 6, E = R.elbowY, W = R.wristY, SY = R.shoulderY;
  const out: RigPart[] = [];
  // upper arm: elbow → deltoid; forearm: wrist → elbow (overlapping, blended at the elbow)
  const upper = (r: number) => [[E - 0.04, 0.05 * r], [E + 0.02, 0.056 * r], [0.66, 0.06 * r], [0.8, 0.066 * r], [0.88, 0.072 * r], [0.93, 0.066 * r], [0.96, 0.042 * r], [0.968, 0.02]] as [number, number][];
  const lower = (r: number) => [[W - 0.005, 0.03 * r], [W + 0.02, 0.036 * r], [0.26, 0.044 * r], [0.38, 0.051 * r], [E - 0.02, 0.053 * r], [E + 0.03, 0.046 * r], [E + 0.05, 0.03 * r]] as [number, number][];
  const lowerHi = (p: [number, number][]) => (hi ? p : [p[0], p[2], p[4], p[6]]);
  const upperHi = (p: [number, number][]) => (hi ? p : [p[0], p[2], p[4], p[6], p[7]]);
  const elbowW = (who: Bone) => wY(who, E + 0.06, E - 0.06, 0.5); // upper arm near the elbow: toward the forearm
  const foreW = wY(arm, E - 0.06, E + 0.05, 0.5);
  const shoulderW = (_x: number, y: number): [number, number] => [Bone.Chest, ss(0.9, 0.97, y) * 0.35];
  const upW = (px: number, y: number): [number, number] => { const e = elbowW(fore)(px, y); if (e[1] > 0.001) return e; return shoulderW(px, y); };
  const sk = a * k;
  if (style === "tee" && !tagged) {
    out.push(P(place(limb(x, 0, upperHi(upper(a)), rad)), arm, "skin", undefined, undefined, upW));
    out.push(P(place(limb(x, 0, [[0.76, 0.074 * a], [0.8, 0.079 * a], [0.9, 0.082 * a], [0.95, 0.072 * a], [0.975, 0.03]], rad)), arm, "top", undefined, undefined, shoulderW)); // short sleeve
    out.push(P(place(limb(x, 0, lowerHi(lower(a)), rad)), fore, "skin", undefined, undefined, foreW));
  } else {
    // tagged (pedestrians): "sleeve" parts turn skin-coloured for tees, "tee" parts only show for tees, "cuff" hides for tees
    out.push(P(place(limb(x, 0, upperHi(upper(sk * 1.12)), rad)), arm, "top", tagged ? "sleeve" : undefined, undefined, upW));
    out.push(P(place(limb(x, 0, lowerHi(lower(sk * 1.15)), rad)), fore, "top", tagged ? "sleeve" : undefined, undefined, foreW));
    if (tagged) out.push(P(place(limb(x, 0, [[0.76, 0.074], [0.8, 0.079], [0.9, 0.082], [0.95, 0.072], [0.975, 0.03]], rad)), arm, "top", "tee"));
    if (hi && style !== "puffer") out.push(P(place(limb(x, 0, [[W + 0.02, 0.043], [W + 0.06, 0.045]], rad)), fore, "topShade", tagged ? "cuff" : undefined)); // cuff
  }
  // hand: hanging with the palm toward the thigh — palm (thin along x), four fingers, thumb forward
  const hy = W - 0.005, hs = 1.08; // a touch larger than life
  if (hi) {
    out.push(P(place(softBox(0.042 * hs, 0.11 * hs, 0.092 * hs, 0.018), x + side * 0.004, hy - 0.06, 0.0, 0, 0, side * 0.06), hand, "skin"));
    // fingers side by side, gently curled toward the palm (toward the body)
    for (let f = 0; f < 4; f++) {
      const fz = -0.029 + f * 0.0195, len = [0.07, 0.078, 0.075, 0.06][f] * hs;
      out.push(P(place(capsule(0.0112, len - 0.022, 5, 1), x - side * 0.004, hy - 0.112 * hs - len / 2 + 0.01, fz * hs, 0, 0, -side * 0.22), hand, "skin"));
    }
    out.push(P(place(capsule(0.0125, 0.042, 5, 1), x - side * 0.012, hy - 0.072, -0.046 * hs, 0.38, 0, -side * 0.3), hand, "skin")); // thumb, forward and in
  } else {
    out.push(P(place(sphere(1, 6, 4), x + side * 0.004, hy - 0.085, 0, 0, 0, side * 0.08, 0.026, 0.085, 0.05), hand, "skin"));
  }
  return out;
}

/** One leg: thigh (Leg), shin (Shin) and shoe (Foot). shorts: thigh-top shorts, bare shins, socks. */
export function legParts(side: -1 | 1, shorts: boolean, lod: "hi" | "lo" = "hi", tagged = false, B: Build = BROAD): RigPart[] {
  const R = RIG, x = side * R.hipX, hi = lod === "hi", rad = hi ? 12 : 6, l = B.leg;
  const leg = side < 0 ? Bone.LegL : Bone.LegR, shin = side < 0 ? Bone.ShinL : Bone.ShinR, foot = side < 0 ? Bone.FootL : Bone.FootR;
  const K = R.kneeY, A = R.ankleY;
  const thigh = (r: number): [number, number][] => [[K - 0.05, 0.05 * r], [K - 0.02, 0.07 * r], [K + 0.04, 0.074 * r], [-0.12, 0.088 * r], [0.04, 0.1 * r], [0.17, 0.106 * r], [0.27, 0.098 * r], [0.33, 0.06 * r]];
  const calf = (r: number): [number, number][] => [[A - 0.01, 0.042 * r], [A + 0.04, 0.046 * r], [-0.7, 0.054 * r], [-0.56, 0.066 * r], [-0.45, 0.07 * r], [K - 0.04, 0.066 * r], [K + 0.02, 0.068 * r], [K + 0.06, 0.05 * r]];
  const pick = (p: [number, number][]) => (hi ? p : [p[0], p[2], p[4], p[6], p[7]]);
  const thighW = (px: number, y: number, pz: number): [number, number] => (y < K + 0.08 ? [shin, ss(K + 0.08, K - 0.06, y) * 0.5] : [Bone.Body, ss(0.17, 0.3, y) * 0.6 * (px * side > R.hipX - 0.02 ? 1 : 0.35)]);
  const shinW = wY(leg, K - 0.06, K + 0.06, 0.5);
  const footW = wY(shin, A - 0.02, A + 0.06, 0.6);
  const out: RigPart[] = [];
  const zs = 1.08; // thighs and calves are deeper than wide
  if (tagged) {
    out.push(P(place(limb(x, 0, pick(thigh(l)), rad, 1, zs)), leg, "pants", "legLower"));
    out.push(P(place(limb(x, 0.004, pick(calf(l)), rad, 1, zs)), shin, "pants", "legLower"));
    out.push(P(place(limb(x, 0, [[-0.05, 0.107 * l], [0.1, 0.113 * l], [0.27, 0.108 * l], [0.32, 0.07]], rad, 1, zs)), leg, "pants", "shorts"));
    if (hi) out.push(P(place(limb(x, 0, [[A + 0.03, 0.058], [A + 0.08, 0.062]], rad)), shin, "pantsShade", "pants"));
    out.push(P(place(limb(x, 0, [[A - 0.01, 0.047], [A + 0.08, 0.05]], rad)), shin, "sock", "shorts"));
  } else if (!shorts) {
    out.push(P(place(limb(x, 0, pick(thigh(l * 1.12)), rad, 1, zs)), leg, "pants", undefined, undefined, thighW));
    out.push(P(place(limb(x, 0.004, pick(calf(l * 1.22)), rad, 1, zs)), shin, "pants", undefined, undefined, shinW));
    if (hi) out.push(P(place(limb(x, 0.004, [[A + 0.03, 0.062], [A + 0.07, 0.064]], rad)), shin, "pantsShade"));
  } else {
    out.push(P(place(limb(x, 0, pick(thigh(l)), rad, 1, zs)), leg, "skin", undefined, undefined, thighW));
    out.push(P(place(limb(x, 0, [[-0.06, 0.106 * l], [0.1, 0.114 * l], [0.27, 0.108 * l], [0.32, 0.07]], rad, 1, zs)), leg, "pants", undefined, undefined, (_px, y) => [Bone.Body, ss(0.17, 0.3, y) * 0.6]));
    out.push(P(place(limb(x, 0.004, pick(calf(l)), rad, 1, zs)), shin, "skin", undefined, undefined, shinW));
    out.push(P(place(limb(x, 0, [[A - 0.01, 0.047], [A + 0.1, 0.05]], rad)), shin, "sock"));
  }
  // shoe: heel counter round the ankle + a lower, rounded toe box; lighter sole. Foot bone pivots at the ankle.
  const sy = R.soleY;
  if (hi) {
    out.push(P(place(softBox(0.118, 0.12, 0.16, 0.05), x, sy + 0.075, 0.03), foot, "shoe", undefined, undefined, footW));
    out.push(P(place(softBox(0.122, 0.085, 0.24, 0.04), x, sy + 0.058, -0.105, 0.05), foot, "shoe"));
    out.push(P(place(softBox(0.13, 0.03, 0.355, 0.013), x, sy + 0.015, -0.068), foot, "sole"));
  } else {
    out.push(P(place(box(0.12, 0.1, 0.33), x, sy + 0.06, -0.07), foot, "shoe"));
    out.push(P(place(box(0.13, 0.028, 0.35), x, sy + 0.014, -0.068), foot, "sole"));
  }
  return out;
}

/** Head profile: rings (y, rx, rz, cz) from the chin to the crown, one smooth surface (jaw, cheeks, brow, skull). */
const HEAD_RINGS: readonly (readonly number[])[] = [
  [1.04, 0.02, 0.018, -0.092], [1.05, 0.044, 0.038, -0.083], [1.067, 0.066, 0.066, -0.062], [1.09, 0.083, 0.094, -0.042],
  [1.12, 0.093, 0.108, -0.031], [1.155, 0.1, 0.117, -0.022], [1.19, 0.105, 0.123, -0.015], [1.222, 0.108, 0.129, -0.008],
  [1.255, 0.11, 0.134, -0.004], [1.29, 0.107, 0.133, 0.0], [1.32, 0.097, 0.124, 0.004], [1.345, 0.077, 0.1, 0.008],
  [1.362, 0.045, 0.06, 0.01], [1.37, 0.01, 0.012, 0.01],
];
/** Front of the head (z) at height y and across-offset x (eyes, brows and lips sit on it). */
function faceZ(y: number, x: number) {
  for (let i = 1; i < HEAD_RINGS.length; i++) if (y <= HEAD_RINGS[i][0]) {
    const a = HEAD_RINGS[i - 1], b = HEAD_RINGS[i], t = (y - a[0]) / (b[0] - a[0]);
    const rx = a[1] + (b[1] - a[1]) * t, rz = a[2] + (b[2] - a[2]) * t, cz = a[3] + (b[3] - a[3]) * t;
    return cz - rz * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2));
  }
  return 0;
}

/** Head (one lofted surface), ears and a calm, readable face: eyes with lids, brows, nose, lips. */
export function headParts(lod: "hi" | "lo" = "hi"): RigPart[] {
  const R = RIG, hi = lod === "hi", E = R.headY;
  const rings = hi ? HEAD_RINGS : HEAD_RINGS.filter((_, i) => i % 2 === 0 || i === HEAD_RINGS.length - 1);
  const out: RigPart[] = [P(place(loft(rings, hi ? 20 : 8)), Bone.Head, "skin")];
  for (const s of [-1, 1]) {
    out.push(P(place(sphere(1, hi ? 8 : 4, hi ? 6 : 3), s * 0.104, E - 0.008, 0.006, 0, s * -0.35, 0, 0.016, 0.034, 0.025), Bone.Head, "skinShade")); // ears
    const ex = s * 0.04, ez = faceZ(E, ex) + 0.011;
    out.push(P(place(sphere(1, hi ? 10 : 5, hi ? 6 : 3), ex, E, ez, 0, s * 0.25, 0, 0.021, 0.0122, 0.012), Bone.Head, hi ? "white" : "eye"));
    if (hi) {
      out.push(P(place(sphere(1, 8, 6), ex + s * 0.001, E - 0.0005, ez - 0.0088, 0, s * 0.25, 0, 0.0102, 0.0102, 0.0045), Bone.Head, "iris"));
      out.push(P(place(sphere(1, 6, 4), ex + s * 0.0012, E - 0.0005, ez - 0.0116, 0, s * 0.25, 0, 0.0048, 0.0048, 0.002), Bone.Head, "eye")); // pupil
      out.push(P(place(sphere(0.0028, 4, 3), ex - 0.004, E + 0.004, ez - 0.0128), Bone.Head, "white")); // catch-light
      // lids (blink bone: scaled 0.22 open → 1 closed about the top of the eye) and a soft crease / lower lid line
      out.push(P(place(sphere(1, 10, 6), ex, E + 0.0125 - 0.0145, ez - 0.0025, 0, s * 0.25, 0, 0.0238, 0.016, 0.0152), Bone.Lids, "skin"));
      out.push(P(place(sphere(1, 8, 4), ex, E - 0.0118, ez + 0.0015, 0, s * 0.25, 0, 0.0205, 0.0035, 0.0118), Bone.Head, "skinShade"));
    }
    const by = E + 0.027;
    out.push(P(place(hi ? softBox(0.046, 0.0085, 0.01, 0.0035) : box(0.046, 0.009, 0.01), s * 0.042, by, faceZ(by, s * 0.042) + 0.002, -0.2, s * 0.28, s * -0.1), Bone.Head, "hair")); // brows
  }
  if (hi) {
    // nose: a small lofted wedge from the bridge to the nostrils
    out.push(P(place(loft([[E - 0.072, 0.019, 0.01, -0.14], [E - 0.062, 0.021, 0.017, -0.143], [E - 0.042, 0.013, 0.015, -0.141], [E - 0.014, 0.009, 0.011, -0.137], [E + 0.004, 0.008, 0.006, -0.132]], 10)), Bone.Head, "skin"));
    // mouth: upper lip (head), lower lip (jaw bone), dark inside that shows when the jaw opens
    const my = E - 0.107, mz = faceZ(my, 0);
    out.push(P(place(sphere(1, 10, 5), 0, my + 0.004, mz + 0.004, 0.2, 0, 0, 0.021, 0.0045, 0.007), Bone.Head, "lip"));
    out.push(P(place(sphere(1, 10, 5), 0, my - 0.005, mz + 0.004, -0.15, 0, 0, 0.018, 0.0055, 0.0075), Bone.Jaw, "lip"));
    out.push(P(place(box(0.034, 0.01, 0.004), 0, my, mz + 0.002), Bone.Head, "mouth"));
  }
  return out;
}

/** Hair style `i` (HAIR_STYLES). `under` = a hat is worn: only what shows under it (no crown volume). */
export function hairParts(i: number, lod: "hi" | "lo" = "hi", under = false, tag?: string): RigPart[] {
  const R = RIG, [kx, ky, kz] = R.skullR, C = R.skullY, Z = R.headZ + 0.005, hi = lod === "hi", w = hi ? 18 : 8, h = hi ? 8 : 4;
  const hp = (g: THREE.BufferGeometry, bone: Bone = Bone.Head) => P(g, bone, "hair", tag);
  const sb = (ww: number, hh: number, d: number, r: number) => (hi ? softBox(ww, hh, d, r) : box(ww, hh, d));
  /** Hair cap over the skull, `k` × the skull's radii, down to polar angle theta, tilted back (front edge higher). */
  const crown = (k: number, theta: number, tilt: number, kxx = 1) => hp(place(cap(1, theta, w, h), 0, C + 0.004, Z + 0.006, tilt, 0, 0, kx * k * kxx, ky * k, kz * k));
  const out: RigPart[] = [];
  switch (i % HAIR_STYLES.length) {
    case 1: out.push(crown(1.035, 1.6, 0.5)); break; // buzz
    case 2: // long: crown, a curtain down the back to the shoulders (swings), side locks over the ears
      out.push(crown(1.09, 1.72, 0.48));
      out.push(hp(place(sb(0.2, 0.3, 0.07, 0.03), 0, 1.1, 0.118, 0.12), Bone.Hair));
      for (const s of [-1, 1]) out.push(hp(place(sb(0.036, 0.2, 0.11, 0.016), s * 0.106, C - 0.1, Z + 0.02, 0, 0, s * -0.08)));
      break;
    case 3: // bun
      out.push(crown(1.06, 1.62, 0.5));
      if (!under) out.push(hp(place(sphere(0.052, hi ? 10 : 6, hi ? 8 : 4), 0, 1.335, 0.1), Bone.Hair));
      break;
    case 4: // curly
      if (under) out.push(crown(1.1, 1.7, 0.45));
      else out.push(hp(place(new THREE.IcosahedronGeometry(1, hi ? 2 : 1), 0, C + 0.03, Z + 0.012, 0, 0, 0, kx * 1.3, ky * 1.08, kz * 1.24)));
      break;
    case 5: // ponytail: tied at the back of the crown, hanging (swings)
      out.push(crown(1.06, 1.66, 0.5));
      out.push(hp(place(sphere(0.026, 6, 4), 0, 1.262, 0.128), Bone.Hair));
      out.push(hp(place(capsule(0.03, 0.14, hi ? 8 : 5), 0, 1.165, 0.148, 0.22, 0, 0, 1, 1, 0.85), Bone.Hair));
      break;
    case 6: // bob: crown + a fuller back and sides down to the jaw
      out.push(crown(1.08, 1.6, 0.36));
      out.push(hp(place(cap(1, 2.2, w, h + 2, Math.PI * 0.55, Math.PI * 0.9), 0, C - 0.004, Z + 0.012, 0, 0, 0, kx * 1.15, ky * 1.1, kz * 1.12)));
      out.push(hp(place(cap(1, 2.2, w, h + 2, -Math.PI * 0.45, Math.PI * 0.9), 0, C - 0.004, Z + 0.012, 0, 0, 0, kx * 1.15, ky * 1.1, kz * 1.12)));
      break;
    case 7: // swept / quiff
      out.push(crown(1.05, 1.6, 0.5));
      if (!under) out.push(hp(place(sb(0.15, 0.05, 0.1, 0.022), 0.012, C + 0.12, Z - 0.075, -0.4, 0.15, 0.08)));
      break;
    default: // short: a cap with a little volume on top
      out.push(crown(1.06, 1.64, 0.5));
      if (!under && hi) out.push(hp(place(sb(0.17, 0.035, 0.12, 0.016), 0, C + 0.127, Z - 0.035, -0.25)));
  }
  return out;
}

/** Pick deterministic defaults from a string (legacy looks without hair fields). */
export function hashPick(s: string, n: number): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h) % n;
}

/** Bone pivots in body space for a build (the Avatar's skeleton rest pose). */
export function bonePivots(B: Build = BROAD): [number, number, number][] {
  const R = RIG, P: [number, number, number][] = [];
  P[Bone.Body] = [0, 0, 0]; P[Bone.Spine] = [0, R.spineY, 0.01]; P[Bone.Chest] = [0, R.chestY, 0.012];
  P[Bone.Neck] = [0, R.neckY, -0.002]; P[Bone.Head] = [0, R.headPivY, -0.004];
  P[Bone.ArmL] = [-B.shoulderX, R.shoulderY, 0]; P[Bone.ArmR] = [B.shoulderX, R.shoulderY, 0];
  P[Bone.ForeL] = [-B.shoulderX, R.elbowY, 0]; P[Bone.ForeR] = [B.shoulderX, R.elbowY, 0];
  P[Bone.HandL] = [-B.shoulderX, R.wristY, 0]; P[Bone.HandR] = [B.shoulderX, R.wristY, 0];
  P[Bone.LegL] = [-R.hipX, R.hipY, 0]; P[Bone.LegR] = [R.hipX, R.hipY, 0];
  P[Bone.ShinL] = [-R.hipX, R.kneeY, 0.004]; P[Bone.ShinR] = [R.hipX, R.kneeY, 0.004];
  P[Bone.FootL] = [-R.hipX, R.ankleY, 0.0]; P[Bone.FootR] = [R.hipX, R.ankleY, 0.0];
  P[Bone.Jaw] = [0, 1.13, R.headZ - 0.02]; P[Bone.Lids] = [0, R.headY + 0.0125, faceZ(R.headY, 0.04) + 0.008];
  P[Bone.Hair] = [0, R.skullY + 0.03, R.headZ + 0.135]; P[Bone.Pack] = [0, 0.9, 0.15];
  return P;
}
