/**
 * Campus life: low-poly geometry builders. Every mesh is one merged BufferGeometry with
 *   position, normal, color (fixed part colour, linear) and `lp` = (transform group, colour slot)
 * so a single InstancedMesh draws a whole person / car / goose, posed and coloured in the vertex shader.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RIG, Bone, torsoParts, armParts, legParts, headParts, hairParts, HEAD_XF, TORSO_XF, type RigPart, type Role } from "../../avatar_rig";

export interface Part { g: THREE.BufferGeometry; grp: number; slot: number; color?: string; at?: [number, number, number]; rot?: [number, number, number]; sc?: [number, number, number] }

const C = new THREE.Color();

export function merge(parts: Part[]): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  for (const p of parts) {
    const src = p.g.index ? p.g.toNonIndexed() : p.g;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", src.attributes.position.clone());
    g.setAttribute("normal", src.attributes.normal.clone());
    E.set(...(p.rot ?? [0, 0, 0])); Q.setFromEuler(E);
    M.compose(new THREE.Vector3(...(p.at ?? [0, 0, 0])), Q, new THREE.Vector3(...(p.sc ?? [1, 1, 1])));
    g.applyMatrix4(M);
    const n = g.attributes.position.count, col = new Float32Array(n * 3), lp = new Float32Array(n * 2);
    C.set(p.color ?? "#ffffff");
    for (let i = 0; i < n; i++) { col[i * 3] = C.r; col[i * 3 + 1] = C.g; col[i * 3 + 2] = C.b; lp[i * 2] = p.grp; lp[i * 2 + 1] = p.slot; }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("lp", new THREE.BufferAttribute(lp, 2));
    out.push(g);
  }
  const m = mergeGeometries(out)!;
  m.computeBoundingSphere();
  return m;
}

/**
 * Low-poly stand-in for avatar.ts roundedBox(w, h, d, r): same outer size (w + 2r) × (h + 2r) × d, but chamfered
 * corners and a single bevel step: 60 triangles instead of ~300.
 */
export function chamfer(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.lineTo(x + w, y + r); s.lineTo(x + w, y + h - r);
  s.lineTo(x + w - r, y + h); s.lineTo(x + r, y + h); s.lineTo(x, y + h - r); s.lineTo(x, y + r); s.lineTo(x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  g.computeVertexNormals();
  return g;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

// ───────────────────────── people ─────────────────────────
// Body space = avatar_rig.ts (the Avatar's body bone before Avatar.SCALE): origin at the hips, +y up, facing −z.
// Shader groups (lp.x): 0 rigid (pelvis, torso, head), 1/2 thigh L/R, 3/4 shin L/R, 5/6 upper arm L/R, 7 umbrella,
// 10/11 forearm L/R. lp.y = slot + 16 · variant: the slot picks the colour, the variant shows a part only for some
// instances (shaders.ts lifePose): hat, pack, umbrella, hood / jacket / crew details, shorts vs pants, hair styles.
export const G = { rigid: 0, thighL: 1, thighR: 2, shinL: 3, shinR: 4, armL: 5, armR: 6, umbrella: 7, foreL: 10, foreR: 11 };
/** Colour slots. */
export const S = { top: 0, pants: 1, skin: 2, fixed: 3, acc: 4, pack: 5, hair: 6, topShade: 7, topDark: 8, pantsShade: 9, shoe: 10, sleeve: 12, legLower: 13, skinShade: 14 };
/** Visibility / variant codes (×16 in lp.y). Hair styles are V.hair0 + style. */
export const V = { all: 0, umbrella: 1, beanie: 2, pack: 3, hood: 4, jacket: 5, crew: 6, tee: 7, shorts: 8, pants: 9, cuff: 10, hair0: 11 };
/** Hair styles pedestrians use (avatar_rig HAIR_STYLES indices). */
export const PED_HAIR = [0, 2, 4, 5, 6];

// Avatar v3 bones the shader doesn't pose ride with their parent's group: hands with the forearms, feet with the shins,
// chest / neck / jaw / lids / hair / pack with the rigid body.
const BONE_GRP: Record<number, number> = { [Bone.Body]: 0, [Bone.Spine]: 0, [Bone.Head]: 0, [Bone.ArmL]: 5, [Bone.ForeL]: 10, [Bone.ArmR]: 6, [Bone.ForeR]: 11, [Bone.LegL]: 1, [Bone.ShinL]: 3, [Bone.LegR]: 2, [Bone.ShinR]: 4,
  [Bone.Chest]: 0, [Bone.Neck]: 0, [Bone.HandL]: 10, [Bone.HandR]: 11, [Bone.FootL]: 3, [Bone.FootR]: 4, [Bone.Jaw]: 0, [Bone.Lids]: 0, [Bone.Hair]: 0, [Bone.Pack]: 0 };
const ROLE_SLOT: Partial<Record<Role, number>> = { top: S.top, topShade: S.topShade, topDark: S.topDark, pants: S.pants, pantsShade: S.pantsShade, skin: S.skin, skinShade: S.skinShade, hair: S.hair, shoe: S.shoe };
const ROLE_FIXED: Partial<Record<Role, string>> = { eye: "#1b1b1f", white: "#ffffff", lip: "#7a4440", sole: "#ddd8cc", sock: "#efeee9", fixed: "#ecebe6", mouth: "#3a1d1c", iris: "#2a1f18" };
const TAG_VAR: Record<string, number> = { hood: V.hood, jacket: V.jacket, crew: V.crew, tee: V.tee, shorts: V.shorts, pants: V.pants, cuff: V.cuff };

function rigToParts(list: RigPart[], variant = 0): Part[] {
  return list.map((p) => {
    let slot = ROLE_SLOT[p.role] ?? S.fixed, v = variant;
    if (p.tag === "sleeve") slot = S.sleeve; else if (p.tag === "legLower") slot = S.legLower; else if (p.tag && TAG_VAR[p.tag] !== undefined) v = TAG_VAR[p.tag];
    return { g: p.g, grp: BONE_GRP[p.bone], slot: slot + 16 * v, color: slot === S.fixed ? p.color ?? ROLE_FIXED[p.role] ?? "#ffffff" : undefined };
  });
}

/** Umbrella in the right hand: upper arm pitched UMB_ARM, forearm UMB_ELBOW more (held in front of the chest). */
export const UMB_ARM = 0.35, UMB_ELBOW = 1.1;
function umbrellaParts(segs: number, pole: boolean): Part[] {
  const sh = new THREE.Vector3(RIG.shoulderX, RIG.shoulderY, 0), ua = RIG.shoulderY - RIG.elbowY, fa = RIG.elbowY - RIG.wristY + 0.03;
  const elbow = sh.clone().add(new THREE.Vector3(0, -ua * Math.cos(UMB_ARM), -ua * Math.sin(UMB_ARM)));
  const fa2 = UMB_ARM + UMB_ELBOW, hand = elbow.clone().add(new THREE.Vector3(0, -fa * Math.cos(fa2), -fa * Math.sin(fa2)));
  const top = new THREE.Vector3(0.22, 1.86, -0.3);
  const out: Part[] = [{ g: new THREE.ConeGeometry(1.0, 0.38, segs, 1, true), grp: G.umbrella, slot: S.acc + 16 * V.umbrella, at: [top.x, top.y - 0.19, top.z] }];
  if (pole) {
    const dir = top.clone().sub(hand), len = dir.length();
    const g = new THREE.CylinderGeometry(0.018, 0.018, len, 4, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    const mid = hand.clone().add(top).multiplyScalar(0.5);
    out.push({ g, grp: G.umbrella, slot: S.fixed + 16 * V.umbrella, color: "#2a2a2a", at: [mid.x, mid.y, mid.z] });
  }
  return out;
}

/**
 * Near LOD: the Avatar's body (avatar_rig, medium detail) with every clothing / hair variant tagged for the shader.
 * `indoor` (interior NPCs, interiors/kit/life.ts): no umbrella or beanie geometry — nobody carries them inside.
 */
export function personNear(indoor = false): THREE.BufferGeometry {
  const rig: RigPart[] = [...torsoParts("hoodie", "lo", true), ...armParts(-1, "hoodie", "lo", true), ...armParts(1, "hoodie", "lo", true),
    ...legParts(-1, false, "lo", true), ...legParts(1, false, "lo", true), ...headParts("lo")];
  // jacket details are drawn by the hood/jacket/crew variants; drop the waist band (fine at this size)
  const parts = rigToParts(rig);
  PED_HAIR.forEach((st, i) => parts.push(...rigToParts(hairParts(st, "lo"), V.hair0 + i)));
  // beanie (accessory colour), worn over any hair
  // (drawn in the v2 head / torso space like avatar_items.ts, carried onto the v3 body)
  const legacy = (g: THREE.BufferGeometry, m: THREE.Matrix4, at: [number, number, number], rot: [number, number, number] = [0, 0, 0]) => {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    return g.applyMatrix4(m);
  };
  const LH = 1.1, LZ = -0.01;
  if (!indoor) parts.push({ g: legacy(new THREE.SphereGeometry(0.292, 8, 4, 0, Math.PI * 2, 0, 1.32), HEAD_XF, [0, LH + 0.01, LZ + 0.01], [0.3, 0, 0]), grp: G.rigid, slot: S.acc + 16 * V.beanie });
  if (!indoor) parts.push({ g: legacy(new THREE.CylinderGeometry(0.29, 0.296, 0.075, 8, 1, true), HEAD_XF, [0, LH + 0.098, LZ + 0.035], [0.3, 0, 0]), grp: G.rigid, slot: S.acc + 16 * V.beanie });
  // backpack + straps
  parts.push({ g: legacy(box(0.34, 0.42, 0.15), TORSO_XF, [0, 0.44, 0.225]), grp: G.rigid, slot: S.pack + 16 * V.pack });
  for (const s of [-1, 1]) parts.push({ g: legacy(box(0.034, 0.24, 0.014), TORSO_XF, [s * 0.165, 0.63, -0.16], [-0.1, 0, s * 0.1]), grp: G.rigid, slot: S.pack + 16 * V.pack });
  if (!indoor) parts.push(...umbrellaParts(8, true));
  return merge(parts);
}

/** Far LOD (~150 triangles): blocky torso, head with hair cap, two straight legs, two arms, umbrella canopy. */
export function personFar(indoor = false): THREE.BufferGeometry {
  const R = RIG, legH = R.hipY - R.soleY + 0.04, armH = R.shoulderY - R.wristY + 0.18, [kx, ky, kz] = R.skullR;
  return merge([
    { g: box(0.36, 0.58, 0.26), grp: G.rigid, slot: S.top, at: [0, 0.68, 0] },
    { g: box(0.38, 0.26, 0.26), grp: G.rigid, slot: S.pants, at: [0, 0.3, 0] },
    { g: box(0.12, 0.14, 0.12), grp: G.rigid, slot: S.skin, at: [0, 1.0, 0] },
    { g: new THREE.SphereGeometry(1, 6, 4), grp: G.rigid, slot: S.skin, at: [0, R.skullY - 0.04, R.headZ], rot: [0, 0, 0], ...scaleOf(kx, ky * 1.2, kz) },
    { g: new THREE.SphereGeometry(1, 6, 3, 0, Math.PI * 2, 0, 1.5), grp: G.rigid, slot: S.hair, at: [0, R.skullY + 0.005, R.headZ + 0.01], rot: [0.45, 0, 0], ...scaleOf(kx * 1.07, ky * 1.07, kz * 1.07) },
    { g: box(0.16, legH, 0.18), grp: G.thighL, slot: S.legLower, at: [-R.hipX, R.hipY - legH / 2 + 0.04, 0] },
    { g: box(0.16, legH, 0.18), grp: G.thighR, slot: S.legLower, at: [R.hipX, R.hipY - legH / 2 + 0.04, 0] },
    { g: box(0.11, armH, 0.12), grp: G.armL, slot: S.sleeve, at: [-R.shoulderX - 0.01, R.shoulderY - armH / 2 + 0.04, 0] },
    { g: box(0.11, armH, 0.12), grp: G.armR, slot: S.sleeve, at: [R.shoulderX + 0.01, R.shoulderY - armH / 2 + 0.04, 0] },
    ...(indoor ? [] : umbrellaParts(6, false)),
  ]);
}
/** Bake a scale into a part's geometry (merge() only places and rotates). */
function scaleOf(x: number, y: number, z: number) { return { sc: [x, y, z] as [number, number, number] }; }

// ───────────────────────── vehicles (facing +z) ─────────────────────────
// Groups: 0 body. Slots: 0 paint (per instance), 3 fixed, 6 headlight, 7 taillight, 8 window glow (buses).
export function carGeo(): THREE.BufferGeometry {
  const glass = "#1c2630", tire = "#161616", trim = "#2b2b2b";
  const parts: Part[] = [
    { g: chamfer(1.78, 0.62, 4.3, 0.12), grp: 0, slot: 0, at: [0, 0.62, 0] },
    { g: chamfer(1.62, 0.52, 2.3, 0.14), grp: 0, slot: 3, color: glass, at: [0, 1.17, -0.25] },
    { g: box(1.5, 0.06, 2.0), grp: 0, slot: 0, at: [0, 1.45, -0.28] },
    { g: box(1.84, 0.16, 4.36), grp: 0, slot: 3, color: trim, at: [0, 0.34, 0] },
    { g: box(0.34, 0.12, 0.05), grp: 0, slot: 6, color: "#f4f1e6", at: [-0.62, 0.72, 2.16] },
    { g: box(0.34, 0.12, 0.05), grp: 0, slot: 6, color: "#f4f1e6", at: [0.62, 0.72, 2.16] },
    { g: box(0.36, 0.12, 0.05), grp: 0, slot: 7, color: "#7a1010", at: [-0.64, 0.76, -2.16] },
    { g: box(0.36, 0.12, 0.05), grp: 0, slot: 7, color: "#7a1010", at: [0.64, 0.76, -2.16] },
  ];
  for (const [x, z] of [[-0.82, 1.38], [0.82, 1.38], [-0.82, -1.38], [0.82, -1.38]])
    parts.push({ g: new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8), grp: 0, slot: 3, color: tire, at: [x, 0.33, z], rot: [0, 0, Math.PI / 2] });
  return merge(parts);
}

/** Generic campus bus: white with a blue band, no branding. */
export function busGeo(): THREE.BufferGeometry {
  const glass = "#1d2a36", tire = "#161616";
  const parts: Part[] = [
    { g: chamfer(2.55, 2.55, 12, 0.18), grp: 0, slot: 3, color: "#eef0f2", at: [0, 1.75, 0] },
    { g: box(2.58, 0.35, 11.6), grp: 0, slot: 3, color: "#2c5aa0", at: [0, 0.95, 0] },
    { g: box(2.6, 0.95, 10.0), grp: 0, slot: 8, color: glass, at: [0, 2.2, -0.4] },
    { g: box(2.3, 1.3, 0.06), grp: 0, slot: 8, color: glass, at: [0, 2.05, 6.0] },
    { g: box(2.0, 0.28, 0.06), grp: 0, slot: 3, color: "#101820", at: [0, 2.85, 6.01] },
    { g: box(0.4, 0.16, 0.05), grp: 0, slot: 6, color: "#f4f1e6", at: [-0.9, 0.75, 6.02] },
    { g: box(0.4, 0.16, 0.05), grp: 0, slot: 6, color: "#f4f1e6", at: [0.9, 0.75, 6.02] },
    { g: box(0.3, 0.3, 0.05), grp: 0, slot: 7, color: "#7a1010", at: [-1.0, 0.9, -6.02] },
    { g: box(0.3, 0.3, 0.05), grp: 0, slot: 7, color: "#7a1010", at: [1.0, 0.9, -6.02] },
  ];
  for (const [x, z] of [[-1.2, 3.8], [1.2, 3.8], [-1.2, -3.6], [1.2, -3.6]])
    parts.push({ g: new THREE.CylinderGeometry(0.5, 0.5, 0.3, 10), grp: 0, slot: 3, color: tire, at: [x, 0.5, z], rot: [0, 0, Math.PI / 2] });
  return merge(parts);
}

// ───────────────────────── wildlife (facing +z) ─────────────────────────
/** Canada goose after the events/director.ts one. Group 1 = neck + head (bends down to graze). */
export function gooseGeo(): THREE.BufferGeometry {
  const brown = "#6d5a45", black = "#151515", white = "#efe9df", belly = "#cfc4b2";
  const body = new THREE.SphereGeometry(0.22, 8, 5); body.scale(1, 0.8, 1.6);
  const neck = new THREE.CylinderGeometry(0.04, 0.05, 0.38, 5); neck.rotateX(0.25);
  const head = new THREE.SphereGeometry(0.065, 6, 4); head.scale(1, 1, 1.4);
  const beak = new THREE.ConeGeometry(0.025, 0.09, 4); beak.rotateX(Math.PI / 2);
  const tail = new THREE.ConeGeometry(0.08, 0.16, 4); tail.rotateX(-Math.PI / 2 - 0.3);
  return merge([
    { g: body, grp: 0, slot: 3, color: brown, at: [0, 0.32, 0] },
    { g: new THREE.SphereGeometry(0.16, 6, 4), grp: 0, slot: 3, color: belly, at: [0, 0.26, 0.08] },
    { g: tail, grp: 0, slot: 3, color: black, at: [0, 0.36, -0.36] },
    { g: box(0.04, 0.3, 0.04), grp: 0, slot: 3, color: "#2a2620", at: [-0.07, 0.1, 0.02] },
    { g: box(0.04, 0.3, 0.04), grp: 0, slot: 3, color: "#2a2620", at: [0.07, 0.1, 0.02] },
    { g: neck, grp: 1, slot: 3, color: black, at: [0, 0.55, 0.26] },
    { g: head, grp: 1, slot: 3, color: black, at: [0, 0.74, 0.31] },
    { g: new THREE.SphereGeometry(0.047, 5, 4), grp: 1, slot: 3, color: white, at: [0, 0.71, 0.3] },
    { g: beak, grp: 1, slot: 3, color: black, at: [0, 0.73, 0.4] },
  ]);
}

/** Eastern grey squirrel, ~45 cm nose to tail tip. */
export function squirrelGeo(): THREE.BufferGeometry {
  const grey = "#7d746a", light = "#c9bfb0", dark = "#3a332c";
  return merge([
    { g: chamfer(0.09, 0.09, 0.2, 0.03), grp: 0, slot: 3, color: grey, at: [0, 0.09, 0] },
    { g: box(0.07, 0.03, 0.14), grp: 0, slot: 3, color: light, at: [0, 0.05, 0.01] },
    { g: chamfer(0.07, 0.07, 0.08, 0.02), grp: 0, slot: 3, color: grey, at: [0, 0.13, 0.12] },
    { g: box(0.015, 0.03, 0.01), grp: 0, slot: 3, color: dark, at: [-0.02, 0.18, 0.12] },
    { g: box(0.015, 0.03, 0.01), grp: 0, slot: 3, color: dark, at: [0.02, 0.18, 0.12] },
    { g: chamfer(0.07, 0.16, 0.06, 0.025), grp: 1, slot: 3, color: light, at: [0, 0.15, -0.14], rot: [-0.5, 0, 0] },
    { g: chamfer(0.08, 0.14, 0.06, 0.025), grp: 1, slot: 3, color: grey, at: [0, 0.27, -0.12], rot: [0.35, 0, 0] },
  ]);
}
