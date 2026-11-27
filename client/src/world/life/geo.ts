/**
 * Campus life: low-poly geometry builders. Every mesh is one merged BufferGeometry with
 *   position, normal, color (fixed part colour, linear) and `lp` = (transform group, colour slot)
 * so a single InstancedMesh draws a whole person / car / goose, posed and coloured in the vertex shader.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface Part { g: THREE.BufferGeometry; grp: number; slot: number; color?: string; at?: [number, number, number]; rot?: [number, number, number] }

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
    M.compose(new THREE.Vector3(...(p.at ?? [0, 0, 0])), Q, new THREE.Vector3(1, 1, 1));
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
// Body space = Avatar's body group (before Avatar.SCALE): origin at the body pivot, +y up, facing −z.
// Groups: 0 rigid, 1/2 thigh L/R, 3/4 shin L/R, 5/6 arm L/R, 7 umbrella, 8 beanie, 9 backpack.
// Slots: 0 top (hoodie / puffer), 1 pants, 2 skin, 3 fixed colour, 4 accessory, 5 backpack.
export const G = { rigid: 0, thighL: 1, thighR: 2, shinL: 3, shinR: 4, armL: 5, armR: 6, umbrella: 7, beanie: 8, pack: 9 };
const S = { top: 0, pants: 1, skin: 2, fixed: 3, acc: 4, pack: 5 };

/** Avatar part sizes (avatar.ts roundedBox args) → outer box size. */
const outer = (w: number, h: number, d: number, r: number) => box(w + 2 * r, h + 2 * r, d);

/** Umbrella pole from the raised right hand (arm pitched UMB_ARM rad forward) up to the canopy. */
export const UMB_ARM = 1.0;
function umbrellaParts(segs: number, pole: boolean): Part[] {
  const hand = new THREE.Vector3(0.46, 0.55 - 0.62 * Math.cos(UMB_ARM), -0.62 * Math.sin(UMB_ARM));
  const top = new THREE.Vector3(0.2, 1.98, -0.2);
  const out: Part[] = [{ g: new THREE.ConeGeometry(1.0, 0.38, segs, 1, true), grp: G.umbrella, slot: S.acc, at: [top.x, top.y - 0.19, top.z] }];
  if (pole) {
    const dir = top.clone().sub(hand), len = dir.length();
    const g = new THREE.CylinderGeometry(0.025, 0.025, len, 4, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
    const mid = hand.clone().add(top).multiplyScalar(0.5);
    out.push({ g, grp: G.umbrella, slot: S.fixed, color: "#2a2a2a", at: [mid.x, mid.y, mid.z] });
  }
  return out;
}

/** Near LOD (~420 triangles): Avatar proportions, chamfered torso/head, knees, hands, eyes, backpack, beanie, umbrella. */
export function personNear(): THREE.BufferGeometry {
  const parts: Part[] = [
    { g: chamfer(0.72, 0.78, 0.44, 0.14), grp: G.rigid, slot: S.top, at: [0, 0.25, 0] },
    { g: chamfer(0.56, 0.54, 0.52, 0.18), grp: G.rigid, slot: S.skin, at: [0, 0.95, 0] },
    { g: box(0.08, 0.09, 0.03), grp: G.rigid, slot: S.fixed, color: "#1b1b1f", at: [-0.12, 0.98, -0.265] },
    { g: box(0.08, 0.09, 0.03), grp: G.rigid, slot: S.fixed, color: "#1b1b1f", at: [0.12, 0.98, -0.265] },
    { g: chamfer(0.84, 0.2, 0.58, 0.06), grp: G.beanie, slot: S.acc, at: [0, 1.33, 0] },
    { g: chamfer(0.52, 0.56, 0.22, 0.08), grp: G.pack, slot: S.pack, at: [0, 0.25, 0.32] },
    ...umbrellaParts(8, true),
  ];
  for (const [gt, gs, sx] of [[G.thighL, G.shinL, -0.17], [G.thighR, G.shinR, 0.17]] as const) {
    parts.push({ g: box(0.46, 0.46, 0.28), grp: gt, slot: S.pants, at: [sx, -0.245, 0] });
    parts.push({ g: box(0.44, 0.42, 0.27), grp: gs, slot: S.pants, at: [sx, -0.67, 0] });
    parts.push({ g: box(0.4, 0.26, 0.38), grp: gs, slot: S.fixed, color: "#f2f2f2", at: [sx, -0.82, -0.05] });
  }
  for (const [ga, sx] of [[G.armL, -0.46], [G.armR, 0.46]] as const) {
    parts.push({ g: outer(0.2, 0.62, 0.22, 0.09), grp: ga, slot: S.top, at: [sx, 0.27, 0] });
    parts.push({ g: box(0.2, 0.2, 0.2), grp: ga, slot: S.skin, at: [sx, -0.07, 0] });
  }
  return merge(parts);
}

/** Far LOD (~90 triangles): torso, head, two straight legs, two arms, umbrella canopy. */
export function personFar(): THREE.BufferGeometry {
  return merge([
    { g: outer(0.72, 0.78, 0.44, 0.14), grp: G.rigid, slot: S.top, at: [0, 0.25, 0] },
    { g: outer(0.56, 0.54, 0.52, 0.18), grp: G.rigid, slot: S.skin, at: [0, 0.95, 0] },
    { g: box(0.46, 0.92, 0.3), grp: G.thighL, slot: S.pants, at: [-0.17, -0.49, 0] },
    { g: box(0.46, 0.92, 0.3), grp: G.thighR, slot: S.pants, at: [0.17, -0.49, 0] },
    { g: box(0.38, 0.86, 0.22), grp: G.armL, slot: S.top, at: [-0.46, 0.2, 0] },
    { g: box(0.38, 0.86, 0.22), grp: G.armR, slot: S.top, at: [0.46, 0.2, 0] },
    ...umbrellaParts(6, false),
  ]);
}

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
