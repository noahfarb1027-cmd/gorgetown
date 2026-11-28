/**
 * Stylised low-poly person: one set of proportions and part builders shared by the player / remote / story Avatar
 * (avatar.ts, a single skinned mesh) and the instanced campus pedestrians (world/life/geo.ts, posed in a shader).
 *
 * Body space (before Avatar.SCALE = 0.76): origin at the body pivot (hips), +y up, the person faces −z,
 * soles at y = −0.95, top of the head ≈ 1.36 (hair to ≈ 1.42) → ≈ 1.78 m tall once scaled.
 * Joints (pivots the animation rotates about) are in RIG; every builder returns geometry already placed in body space.
 */
import * as THREE from "three";

export const RIG = {
  hipX: 0.13, hipY: 0.04,       // thigh pivots (±x)
  kneeY: -0.44,                 // shin pivot (body space)
  ankleY: -0.86, soleY: -0.95,
  spineY: 0.14,                 // chest pivot (waist)
  shoulderX: 0.31, shoulderY: 0.70,
  elbowY: 0.34,                 // forearm pivot
  wristY: 0.02,
  neckY: 0.86,                  // head pivot
  headY: 1.10, headZ: -0.01, headR: 0.25,
} as const;

/** Bones of the Avatar skeleton (indices into skinIndex) — pedestrians use the same ids as shader groups. */
export const enum Bone { Body = 0, Spine = 1, Head = 2, ArmL = 3, ForeL = 4, ArmR = 5, ForeR = 6, LegL = 7, ShinL = 8, LegR = 9, ShinR = 10 }

/** Colour roles: the Avatar resolves them to its look's colours, pedestrians to per-instance colour slots. */
export type Role = "top" | "topShade" | "topDark" | "pants" | "pantsShade" | "skin" | "skinShade" | "hair" | "shoe" | "sole" | "eye" | "white" | "lip" | "sock" | "fixed";

export interface RigPart {
  g: THREE.BufferGeometry;
  bone: Bone;
  role: Role;
  /** Fixed colour (role "fixed"). */
  color?: string;
  /** Variant tag (pedestrians switch variants per instance): "hood", "hair0".., "shorts", "pants", "tee", "sleeve", "jacket", "puffer"… */
  tag?: string;
}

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
const sphere = (r: number, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);
/** Sphere cap from the pole down to polar angle `theta`, tilted back by `tilt` (front edge higher than the back). */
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

/** Elliptical tapered tube (torso / pelvis): radii (rx, rz) at the bottom and top, `h` tall, centred at y = 0, closed. */
function taper(bx: number, bz: number, tx: number, tz: number, h: number, seg = 10, rings = 3): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, h, seg, rings, false);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = y / h + 0.5, bulge = 1 + 0.06 * Math.sin(Math.PI * t);
    p.setX(i, p.getX(i) * (bx + (tx - bx) * t) * bulge); p.setZ(i, p.getZ(i) * (bz + (tz - bz) * t) * bulge);
  }
  g.computeVertexNormals();
  return g;
}

// ───────────────────────── body parts ─────────────────────────
export type TopStyle = "hoodie" | "jacket" | "tee" | "crew" | "puffer";
export const TOP_STYLES: TopStyle[] = ["hoodie", "jacket", "tee", "crew"];
export const HAIR_STYLES = ["Short", "Buzz", "Long", "Bun", "Curly", "Ponytail", "Bob", "Swept"] as const;
export const HAIR_COLORS = ["#1c1714", "#3b2a20", "#6a4630", "#9a6a3c", "#c9a46a", "#a4442a", "#8d8a86", "#e3d7c2"];

const P = (g: THREE.BufferGeometry, bone: Bone, role: Role, tag?: string, color?: string): RigPart => ({ g, bone, role, tag, color });

/** Pelvis, torso, neck (+ style details). `bulk` > 1 for puffers. */
export function torsoParts(style: TopStyle, lod: "hi" | "lo" = "hi", tagged = false): RigPart[] {
  const R = RIG, hi = lod === "hi", seg = hi ? 12 : 8;
  const puffer = style === "puffer", k = puffer ? 1.16 : 1;
  const tg = (t: string) => (tagged ? t : undefined);
  const out: RigPart[] = [
    // pelvis (pants): hips to waist
    P(place(taper(0.19, 0.135, 0.2, 0.14, 0.24, seg, 1), 0, 0.03, 0), Bone.Body, "pants"),
    // torso: waist → chest, rounded shoulders
    P(place(taper(0.2 * k, 0.148 * k, 0.245 * k, 0.163 * k, 0.6, seg, hi ? 3 : 1), 0, 0.44, 0), Bone.Spine, "top"),
    P(place(sphere(1, seg, hi ? 6 : 4), 0, 0.725, 0, 0, 0, 0, 0.285 * k, 0.1, 0.165 * k), Bone.Spine, "top"),
    // neck
    P(place(new THREE.CylinderGeometry(0.068, 0.078, 0.2, hi ? 8 : 6), 0, 0.84, -0.005), Bone.Head, "skin"),
  ];
  if (!hi && !tagged) return out;
  const ts = hi ? 12 : 8, tt = hi ? 6 : 4; // torus segments
  // hem band at the waist
  if (style !== "tee") out.push(P(place(taper(0.214 * k, 0.158 * k, 0.214 * k, 0.158 * k, 0.06, seg, 1), 0, 0.17, 0), Bone.Spine, "topShade", tg(style)));
  if (style === "hoodie" || tagged) {
    const t = tg("hood");
    out.push(P(place(new THREE.TorusGeometry(0.15, 0.055, tt, ts - 2, Math.PI * 1.25), 0, 0.775, 0.03, Math.PI / 2 + 0.3, 0, -Math.PI / 8), Bone.Spine, "topShade", t)); // hood rim round the neck, open at the front
    out.push(P(place(sphere(1, hi ? 10 : 6, hi ? 6 : 4), 0, 0.74, 0.15, -0.4, 0, 0, 0.17, 0.14, 0.09), Bone.Spine, "topShade", t)); // hood lying on the back
    out.push(P(place(hi ? softBox(0.27, 0.12, 0.03, 0.012) : box(0.27, 0.12, 0.03), 0, 0.27, -0.158, -0.06), Bone.Spine, "topShade", t)); // kangaroo pocket
    for (const sx of [-0.04, 0.04]) out.push(P(place(box(0.013, 0.13, 0.013), sx, 0.63, -0.176, -0.12), Bone.Spine, "fixed", t, "#ecebe6")); // drawstrings
  }
  if (style === "jacket" || tagged) {
    const t = tg("jacket");
    out.push(P(place(box(0.014, 0.56, 0.012), 0, 0.45, -0.168, -0.05), Bone.Spine, "topDark", t)); // zip
    out.push(P(place(new THREE.CylinderGeometry(0.115, 0.13, 0.08, ts - 2, 1, true), 0, 0.79, -0.005), Bone.Spine, "topShade", t)); // collar
    for (const sx of [-0.13, 0.13]) out.push(P(place(box(0.1, 0.012, 0.03), sx, 0.3, -0.157, -0.1, sx > 0 ? 0.12 : -0.12), Bone.Spine, "topDark", t)); // pocket flaps
  }
  if (style === "crew" || style === "tee" || tagged) {
    const t = tg("crew");
    out.push(P(place(new THREE.TorusGeometry(0.085, 0.016, 3, ts - 2), 0, 0.775, -0.01, Math.PI / 2 - 0.15), Bone.Spine, "topShade", t)); // rib collar
  }
  if (puffer) {
    for (const y of [0.25, 0.4, 0.55]) out.push(P(place(taper(0.232 * k * (1 + (y - 0.25) * 0.24), 0.165 * k, 0.232 * k * (1 + (y - 0.25) * 0.24), 0.165 * k, 0.018, seg, 1), 0, y, 0), Bone.Spine, "topShade"));
    out.push(P(place(new THREE.CylinderGeometry(0.125, 0.15, 0.15, 12, 1, true), 0, 0.8, 0), Bone.Spine, "top")); // stand collar
    out.push(P(place(box(0.016, 0.62, 0.012), 0, 0.46, -0.19), Bone.Spine, "topDark")); // zip
  }
  return out;
}

/** One arm: upper arm (Arm bone) + forearm and hand (Fore bone). side −1 = left (−x). */
export function armParts(side: -1 | 1, style: TopStyle, lod: "hi" | "lo" = "hi", tagged = false): RigPart[] {
  const R = RIG, x = side * R.shoulderX, hi = lod === "hi", k = style === "puffer" ? 1.32 : 1;
  const arm = side < 0 ? Bone.ArmL : Bone.ArmR, fore = side < 0 ? Bone.ForeL : Bone.ForeR;
  const ua = R.shoulderY - R.elbowY, fa = R.elbowY - R.wristY, rad = hi ? 8 : 6;
  const out: RigPart[] = [];
  const shoulder = P(place(sphere(0.08 * k, rad, hi ? 6 : 4), x - side * 0.01, R.shoulderY - 0.015, 0), arm, "top");
  if (style === "tee" && !tagged) {
    out.push(shoulder, P(place(capsule(0.086, 0.1, rad), x, R.shoulderY - 0.08, 0), arm, "top"), P(place(capsule(0.066, ua - 0.06, rad), x, R.shoulderY - ua / 2 - 0.03, 0), arm, "skin"));
    out.push(P(place(capsule(0.058, fa - 0.06, rad), x, R.elbowY - fa / 2, 0), fore, "skin"));
  } else {
    // tagged (pedestrians): "sleeve" parts turn skin-coloured for tees, "tee" parts only show for tees, "cuff" hides for tees
    out.push(shoulder, P(place(capsule(0.074 * k, ua - 0.08, rad), x, R.shoulderY - ua / 2, 0), arm, "top", tagged ? "sleeve" : undefined));
    out.push(P(place(capsule(0.064 * k, fa - 0.08, rad), x, R.elbowY - fa / 2, 0), fore, "top", tagged ? "sleeve" : undefined));
    if (tagged) out.push(P(place(capsule(0.087, 0.09, rad), x, R.shoulderY - 0.08, 0), arm, "top", "tee"));
    if (hi && style !== "puffer") out.push(P(place(new THREE.CylinderGeometry(0.066, 0.066, 0.05, rad, 1, true), x, R.wristY + 0.06, 0), fore, "topShade", tagged ? "cuff" : undefined));
  }
  out.push(P(place(sphere(1, rad, hi ? 6 : 4), x + side * 0.005, R.wristY - 0.035, -0.005, 0, 0, side * 0.1, 0.06, 0.085, 0.045), fore, "skin")); // hand
  if (hi) out.push(P(place(sphere(1, 6, 4), x - side * 0.04, R.wristY - 0.01, -0.025, 0, 0, 0, 0.022, 0.045, 0.022), fore, "skin")); // thumb
  return out;
}

/** One leg: thigh (Leg bone) + shin and shoe (Shin bone). shorts: thigh-top shorts, bare shins, socks. */
export function legParts(side: -1 | 1, shorts: boolean, lod: "hi" | "lo" = "hi", tagged = false): RigPart[] {
  const R = RIG, x = side * R.hipX, hi = lod === "hi", rad = hi ? 8 : 6;
  const leg = side < 0 ? Bone.LegL : Bone.LegR, shin = side < 0 ? Bone.ShinL : Bone.ShinR;
  const th = R.hipY - R.kneeY, sh = R.kneeY - R.ankleY;
  const out: RigPart[] = [];
  if (tagged) {
    // pedestrians: "legLower" turns skin-coloured with shorts, "shorts" parts only show with shorts, "pants" hide with them
    out.push(P(place(capsule(0.09, th - 0.06, rad), x, R.hipY - th / 2, 0), leg, "pants", "legLower"));
    out.push(P(place(capsule(0.076, sh - 0.04, rad), x, R.kneeY - sh / 2 + 0.01, 0), shin, "pants", "legLower"));
    out.push(P(place(new THREE.CylinderGeometry(0.106, 0.114, 0.24, rad, 1, false), x, R.hipY - 0.1, 0), leg, "pants", "shorts"));
    if (hi) out.push(P(place(new THREE.CylinderGeometry(0.084, 0.088, 0.05, rad, 1, true), x, R.ankleY + 0.05, 0), shin, "pantsShade", "pants"));
    out.push(P(place(new THREE.CylinderGeometry(0.068, 0.066, 0.08, rad, 1, true), x, R.ankleY + 0.04, 0), shin, "sock", "shorts"));
  } else if (!shorts) {
    out.push(P(place(capsule(0.094, th - 0.06, rad), x, R.hipY - th / 2, 0), leg, "pants"));
    out.push(P(place(capsule(0.08, sh - 0.04, rad), x, R.kneeY - sh / 2 + 0.01, 0), shin, "pants"));
    if (hi) out.push(P(place(new THREE.CylinderGeometry(0.084, 0.088, 0.05, rad, 1, true), x, R.ankleY + 0.05, 0), shin, "pantsShade"));
  } else {
    out.push(P(place(capsule(0.075, th - 0.08, rad), x, R.hipY - th / 2 - 0.02, 0), leg, "skin"));
    out.push(P(place(new THREE.CylinderGeometry(0.104, 0.112, 0.24, rad, 1, false), x, R.hipY - 0.1, 0), leg, "pants"));
    out.push(P(place(capsule(0.066, sh - 0.06, rad), x, R.kneeY - sh / 2 + 0.01, 0), shin, "skin"));
    out.push(P(place(new THREE.CylinderGeometry(0.066, 0.064, 0.08, rad, 1, true), x, R.ankleY + 0.04, 0), shin, "sock"));
  }
  // shoe: rounded sneaker, toe forward (−z), lighter sole
  out.push(P(place(hi ? softBox(0.14, 0.1, 0.27, 0.045) : box(0.14, 0.09, 0.26), x, R.soleY + 0.06, -0.045), shin, "shoe"));
  if (hi) out.push(P(place(softBox(0.15, 0.035, 0.28, 0.014), x, R.soleY + 0.0175, -0.045), shin, "sole"));
  else out.push(P(place(box(0.15, 0.03, 0.28), x, R.soleY + 0.015, -0.045), shin, "sole"));
  return out;
}

/** Head, ears and a simple face (eyes with a catch-light, brows, nose, mouth). */
export function headParts(lod: "hi" | "lo" = "hi"): RigPart[] {
  const R = RIG, hi = lod === "hi", H = R.headY, Z = R.headZ;
  const out: RigPart[] = [
    P(place(sphere(R.headR, hi ? 16 : 8, hi ? 12 : 6), 0, H, Z, 0, 0, 0, 0.92, 1, 0.95), Bone.Head, "skin"),
    P(place(sphere(1, hi ? 8 : 5, hi ? 6 : 4), 0, H - 0.115, Z - 0.075, 0, 0, 0, 0.15, 0.1, 0.15), Bone.Head, "skin"), // jaw / chin fill
  ];
  for (const s of [-1, 1]) {
    out.push(P(place(sphere(1, hi ? 6 : 4, hi ? 5 : 3), s * 0.225, H - 0.01, Z + 0.02, 0, 0, 0, 0.03, 0.055, 0.04), Bone.Head, "skin")); // ears
    out.push(P(place(sphere(1, hi ? 8 : 4, hi ? 6 : 3), s * 0.082, H + 0.005, Z - 0.222, 0, 0, 0, 0.031, 0.043, 0.02), Bone.Head, "eye"));
    if (hi) out.push(P(place(sphere(0.011, 5, 4), s * 0.082 - 0.01, H + 0.02, Z - 0.238), Bone.Head, "white"));
    out.push(P(place(box(0.075, 0.018, 0.02), s * 0.085, H + 0.072, Z - 0.222, -0.15, 0, s * -0.12), Bone.Head, "hair")); // brows
  }
  if (hi) {
    out.push(P(place(sphere(1, 6, 5), 0, H - 0.045, Z - 0.238, 0, 0, 0, 0.026, 0.032, 0.026), Bone.Head, "skinShade")); // nose
    out.push(P(place(box(0.065, 0.013, 0.012), 0, H - 0.112, Z - 0.229, 0.25), Bone.Head, "lip")); // mouth
  }
  return out;
}

/** Hair style `i` (HAIR_STYLES). `under` = a hat is worn: only what shows under it (no crown volume). */
export function hairParts(i: number, lod: "hi" | "lo" = "hi", under = false, tag?: string): RigPart[] {
  const R = RIG, H = R.headY, Z = R.headZ, hi = lod === "hi", w = hi ? 14 : 8, h = hi ? 7 : 4;
  const hp = (g: THREE.BufferGeometry) => P(g, Bone.Head, "hair", tag);
  const sb = (w: number, hh: number, d: number, r: number) => (hi ? softBox(w, hh, d, r) : box(w, hh, d));
  const crown = (r: number, theta: number, tilt: number, sx = 0.95) => hp(place(cap(r, theta, w, h), 0, H + 0.005, Z + 0.01, tilt, 0, 0, sx, 1, 1));
  const out: RigPart[] = [];
  switch (i % HAIR_STYLES.length) {
    case 1: out.push(crown(0.258, 1.25, 0.42)); break; // buzz
    case 2: // long
      out.push(crown(0.272, 1.32, 0.45));
      out.push(hp(place(sb(0.42, 0.44, 0.11, 0.05), 0, H - 0.1, Z + 0.17, 0.08)));
      for (const s of [-1, 1]) out.push(hp(place(sb(0.07, 0.32, 0.2, 0.03), s * 0.215, H - 0.06, Z + 0.03, 0, 0, s * -0.06)));
      break;
    case 3: // bun
      out.push(crown(0.265, 1.3, 0.45));
      if (!under) out.push(hp(place(sphere(0.105, w - 4, h), 0, H + 0.24, Z + 0.15)));
      break;
    case 4: // curly
      if (under) out.push(crown(0.275, 1.35, 0.4));
      else out.push(hp(place(new THREE.IcosahedronGeometry(0.3, hi ? 1 : 0), 0, H + 0.1, Z + 0.09, 0, 0, 0, 1.0, 0.82, 0.98)));
      break;
    case 5: // ponytail
      out.push(crown(0.265, 1.3, 0.45));
      out.push(hp(place(capsule(0.058, 0.2, w > 8 ? 8 : 5), 0, H - 0.05, Z + 0.28, 0.35)));
      out.push(hp(place(sphere(0.048, 6, 4), 0, H + 0.06, Z + 0.24)));
      break;
    case 6: // bob: crown + a fuller back/sides down to the jaw
      out.push(crown(0.272, 1.3, 0.3));
      out.push(hp(place(cap(0.285, 2.05, w, h + 2, 0, Math.PI), 0, H + 0.005, Z + 0.015, 0, 0, 0, 0.96, 1, 1.02)));
      break;
    case 7: // swept / quiff
      out.push(crown(0.262, 1.25, 0.42));
      if (!under) out.push(hp(place(sb(0.3, 0.09, 0.16, 0.04), 0.02, H + 0.215, Z - 0.12, -0.35, 0.15, 0.08)));
      break;
    default: // short
      out.push(crown(0.268, 1.3, 0.42));
      if (!under && hi) out.push(hp(place(sb(0.36, 0.06, 0.14, 0.03), 0, H + 0.22, Z - 0.1, -0.3)));
  }
  return out;
}

/** Pick deterministic defaults from a string (legacy looks without hair fields). */
export function hashPick(s: string, n: number): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return Math.abs(h) % n;
}
