/**
 * Life in a room: generic students (instanced, faceless figures — never real people) seated in a share of the
 * room's seats and standing in pairs in open floor, plus lived-in clutter (books, laptops, cups, papers, backpacks)
 * on the room's tables. Seats and table tops are registered by the furniture kit (`Room.seat`, `Room.surface`).
 * Clutter is baked into the room's static batches (no extra draw calls); people are two InstancedMeshes.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Room } from "./room";
import { rng } from "./builder";

export interface Seat { x: number; y: number; z: number; ry: number; kind: "chair" | "sofa" | "bench" | "pew" | "tier"; taken?: boolean }
export interface Surface { x0: number; z0: number; x1: number; z1: number; y: number; ry: number }

const SHIRT = ["#b5332e", "#2f4a6e", "#3d5a4c", "#d9d4c6", "#3a3d40", "#7a5a2c", "#5a3a4a", "#c9a23a", "#e9e6df", "#4a6a8a", "#8a3b34", "#2b2d2f", "#6b7a5a", "#a8b8c8"];
const PANTS = ["#2b3442", "#1f2226", "#3a3530", "#4a4f5a", "#5a4a3a", "#2a2d33", "#6b6455"];
const SKIN = ["#e8c4a6", "#d9a883", "#b98463", "#8d5a3e", "#5e3b28", "#f0d2bb", "#c69476"];
const HAIR = ["#2a1d15", "#3b2a1e", "#1a1614", "#6a4a2a", "#a07a48", "#c9a46a", "#4a3226", "#7a3a1f"];

// ───────────────────────── figure geometry (faceless, ~0.3k tris) ─────────────────────────
type Part = 0 | 1 | 2 | 3 | 4; // shoes | shirt | skin | hair | trousers
function piece(g: THREE.BufferGeometry, part: Part, m: THREE.Matrix4): THREE.BufferGeometry {
  const q = (g.index ? g.toNonIndexed() : g).applyMatrix4(m); q.deleteAttribute("uv");
  q.setAttribute("part", new THREE.Float32BufferAttribute(new Array(q.getAttribute("position").count).fill(part), 1));
  return q;
}
const T = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, part: Part) => {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length(), g = new THREE.CylinderGeometry(r1, r0, len, 7, 1, false);
  const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return piece(g, part, T((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2).multiply(m));
};
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function body(seated: boolean): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [], hip = seated ? 0.5 : 0.94, tz = seated ? -0.06 : 0;
  // torso (slightly tapered, oval section), neck, head, hair cap
  const torso = new THREE.CylinderGeometry(0.19, 0.165, 0.56, 10); torso.scale(1, 1, 0.62);
  P.push(piece(torso, 1, T(0, hip + 0.3, tz)));
  P.push(piece(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 7), 2, T(0, hip + 0.62, tz)));
  const head = new THREE.SphereGeometry(0.102, 12, 9); head.scale(0.92, 1.12, 1);
  P.push(piece(head, 2, T(0, hip + 0.77, tz)));
  const hair = new THREE.SphereGeometry(0.108, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5); hair.rotateX(-0.5); hair.scale(0.94, 1.1, 1.04);
  P.push(piece(hair, 3, T(0, hip + 0.785, tz - 0.012)));
  // arms
  for (const s of [-1, 1]) {
    const sh = V(s * 0.2, hip + 0.52, tz);
    if (seated) { const el = V(s * 0.23, hip + 0.24, tz + 0.08), wr = V(s * 0.16, hip + 0.27, tz + 0.38); P.push(limb(sh, el, 0.052, 0.046, 1), limb(el, wr, 0.045, 0.038, 1)); P.push(piece(new THREE.SphereGeometry(0.045, 7, 5), 2, T(wr.x, wr.y, wr.z + 0.03))); }
    else { const el = V(s * 0.24, hip + 0.22, tz - 0.01), wr = V(s * 0.25, hip - 0.04, tz + 0.03); P.push(limb(sh, el, 0.052, 0.046, 1), limb(el, wr, 0.045, 0.038, 2)); P.push(piece(new THREE.SphereGeometry(0.045, 7, 5), 2, T(wr.x, wr.y - 0.04, wr.z))); }
  }
  // legs
  for (const s of [-1, 1]) {
    const x = s * 0.095;
    if (seated) { const h0 = V(x, hip + 0.02, tz), kn = V(x * 1.1, hip + 0.04, tz + 0.42), an = V(x * 1.1, 0.08, tz + 0.46); P.push(limb(h0, kn, 0.085, 0.065, 4), limb(kn, an, 0.062, 0.05, 4)); P.push(piece(new THREE.BoxGeometry(0.1, 0.08, 0.25), 0, T(an.x, 0.04, an.z + 0.06))); }
    else { const h0 = V(x, hip + 0.02, 0), kn = V(x, 0.5, 0.01), an = V(x, 0.08, 0); P.push(limb(h0, kn, 0.08, 0.062, 4), limb(kn, an, 0.06, 0.05, 4)); P.push(piece(new THREE.BoxGeometry(0.1, 0.08, 0.26), 0, T(x, 0.04, 0.05))); }
  }
  const g = mergeGeometries(P)!; g.computeVertexNormals();
  return g;
}

function peopleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uKey: { value: new THREE.Vector3(0.4, 0.8, 0.45).normalize() }, uLight: { value: new THREE.Color(1, 0.97, 0.92) }, uAmb: { value: new THREE.Color(0.42, 0.42, 0.44) } },
    vertexShader: `attribute float part; attribute vec3 iShirt; attribute vec3 iSkin; attribute vec3 iHair; attribute vec3 iPants;
      varying vec3 vC; varying vec3 vN;
      void main() {
        vC = part < 0.5 ? vec3(0.06, 0.055, 0.05) : part < 1.5 ? iShirt : part < 2.5 ? iSkin : part < 3.5 ? iHair : iPants;
        mat4 m = modelMatrix * instanceMatrix; vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
      }`,
    fragmentShader: `uniform vec3 uKey; uniform vec3 uLight; uniform vec3 uAmb; varying vec3 vC; varying vec3 vN;
      void main() {
        vec3 n = normalize(vN); float k = max(0.0, dot(n, uKey)), sky = 0.5 + 0.5 * n.y;
        gl_FragColor = vec4(vC * (uAmb * (0.55 + 0.45 * sky) + uLight * k * 0.75), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

const lin = (c: string) => new THREE.Color(c); // sRGB hex → linear (ColorManagement)
function instances(geo: THREE.BufferGeometry, mat: THREE.ShaderMaterial, list: { m: THREE.Matrix4; r: () => number }[], name: string) {
  const n = list.length, im = new THREE.InstancedMesh(geo, mat, n), attrs = ["iShirt", "iSkin", "iHair", "iPants"].map(() => new Float32Array(n * 3));
  list.forEach(({ m, r }, i) => {
    im.setMatrixAt(i, m);
    const pick = (a: string[]) => lin(a[(r() * a.length) | 0]);
    [pick(SHIRT), pick(SKIN), pick(HAIR), pick(PANTS)].forEach((c, k) => attrs[k].set([c.r, c.g, c.b], i * 3));
  });
  ["iShirt", "iSkin", "iHair", "iPants"].forEach((k, j) => geo.setAttribute(k, new THREE.InstancedBufferAttribute(attrs[j], 3)));
  im.instanceMatrix.needsUpdate = true; im.name = name; im.frustumCulled = false; im.computeBoundingSphere();
  return im;
}

// ───────────────────────── clutter (baked into the room batches) ─────────────────────────
const COVERS = ["#7a2e22", "#27344a", "#2f4034", "#8a6a3f", "#d9d2c4", "#3b2f3f", "#b5332e", "#c9a23a", "#4a6a8a"];
function clutter(R: Room, s: Surface, r: () => number): number {
  const b = R.b, f = R.flat, w = s.x1 - s.x0, d = s.z1 - s.z0, area = w * d;
  if (area < 0.25 || w < 0.45 || d < 0.38) return 0;
  const n = Math.min(5, Math.floor(area / 0.45 * (0.35 + r() * 0.5))), used: [number, number, number][] = [];
  let tris = 0;
  for (let i = 0; i < n; i++) {
    let x = 0, z = 0, ok = false;
    for (let t = 0; t < 6 && !ok; t++) { x = s.x0 + 0.18 + r() * (w - 0.36); z = s.z0 + 0.16 + r() * (d - 0.32); ok = used.every(([ux, uz, ur]) => Math.hypot(ux - x, uz - z) > ur + 0.2); }
    if (!ok) continue;
    const ry = s.ry + (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.5, k = r();
    b.at(x, s.y, z, ry, () => {
      if (k < 0.24) { // stack of books
        let y = 0; const m = 1 + ((r() * 3) | 0);
        for (let j = 0; j < m; j++) { const bw = 0.17 + r() * 0.08, bd = 0.23 + r() * 0.06, bh = 0.025 + r() * 0.025; b.color(COVERS[(r() * COVERS.length) | 0]); b.at(0, 0, 0, (r() - 0.5) * 0.4, () => b.box(f, -bw / 2, y, -bd / 2, bw / 2, y + bh, bd / 2, "xXYzZ")); y += bh; tris += 10; }
        used.push([x, z, 0.16]);
      } else if (k < 0.46) { // open laptop facing the sitter (+z of the table frame)
        b.color("#3a3d40"); b.box(f, -0.16, 0, -0.11, 0.16, 0.018, 0.11, "xXYzZ");
        b.color("#2b2d2f"); b.push(new THREE.Matrix4().makeTranslation(0, 0.018, -0.11).multiply(new THREE.Matrix4().makeRotationX(-0.28)));
        b.box(f, -0.16, 0, -0.008, 0.16, 0.21, 0.004, "xXYzZ");
        b.occ = false; b.glow([0.42, 0.5, 0.62], [0.5, 0.62, 0.8]); b.box(f, -0.145, 0.015, 0.0045, 0.145, 0.195, 0.0055, "Z"); b.glow(null); b.occ = true; b.pop();
        tris += 22; used.push([x, z, 0.2]);
      } else if (k < 0.66) { // mug
        b.color(["#efece4", "#b5332e", "#2f4a6e", "#d9c9a0"][(r() * 4) | 0]); b.cyl(f, 0, 0, 0, 0.042, 0.1, 9, { top: true }); b.color("#2a1d15"); b.cyl(f, 0, 0.095, 0, 0.036, 0.004, 9); tris += 36;
        used.push([x, z, 0.06]);
      } else if (k < 0.86) { // papers / open notebook
        b.color("#f4f2ec"); b.box(f, -0.11, 0, -0.15, 0.11, 0.004, 0.15, "Y"); b.color("#e9e4d6"); b.at(0.05, 0.004, 0.02, 0.3, () => b.box(f, -0.11, 0, -0.15, 0.11, 0.003, 0.15, "Y")); tris += 4;
        used.push([x, z, 0.16]);
      } else { // backpack lying on the table
        b.color(["#2f4a6e", "#3a3d40", "#7a2e22", "#3d5a4c", "#c9a23a", "#1f2226"][(r() * 6) | 0]);
        b.box(f, -0.15, 0, -0.1, 0.15, 0.17, 0.12, "xXYzZ"); b.color("#2b2d2f"); b.box(f, -0.12, 0.02, 0.12, 0.12, 0.13, 0.16, "xXYZ"); tris += 20;
        used.push([x, z, 0.2]);
      }
    });
  }
  return tris;
}

/** Bake clutter onto registered table tops (call before the bake). Returns triangles added. */
export function addClutter(R: Room, budget: number, seed: number): number {
  if (new URLSearchParams(location.search).has("noclutter")) return 0;
  const r = rng(seed ^ 0x51ab), list = R.surfaces.slice().sort(() => r() - 0.5);
  let tris = 0;
  for (const s of list) { if (tris > budget) break; if (r() < 0.3) continue; tris += clutter(R, s, r); }
  return tris;
}

/** Seat a share of the room's seats and stand a few pairs in open floor. Adds colliders; returns the meshes. */
export function addPeople(R: Room, spawn: { pos: [number, number, number]; ry: number }, seed: number, budgetTris: number, k = 1): { meshes: THREE.InstancedMesh[]; tris: number; mat: THREE.ShaderMaterial | null } {
  const q = new URLSearchParams(location.search);
  if (q.has("nopeople") || R.o.people === false) return { meshes: [], tris: 0, mat: null };
  const r = rng(seed ^ 0x9e37), S = R.space, avoid = [spawn.pos, ...R.exits.map((e) => [e.pos.x, e.pos.y, e.pos.z]), ...R.hotspots.map((h) => [h.pos.x, h.pos.y, h.pos.z])];
  const far = (x: number, y: number, z: number, d: number) => avoid.every((a) => Math.hypot(a[0] - x, a[2] - z) > d || Math.abs(a[1] - y) > 2);
  const sitGeo = body(true), standGeo = body(false), per = sitGeo.index ? sitGeo.index.count / 3 : sitGeo.getAttribute("position").count / 3;
  const maxN = Math.max(0, Math.min(Math.round(16 * Math.min(1.5, k)), Math.floor(budgetTris / per)));
  const sit: { m: THREE.Matrix4; r: () => number }[] = [], stand: { m: THREE.Matrix4; r: () => number }[] = [];
  // seated: ~1 in 4 seats, spread through the room
  const seats = R.seats.filter((s) => far(s.x, s.y, s.z, 1.6)).sort(() => r() - 0.5);
  const seatedOnly = R.o.crowd === "seated", nSit = seatedOnly ? Math.min(maxN, seats.length) : Math.min(Math.ceil(maxN * 0.75), Math.round(seats.length * (0.18 + r() * 0.12) * k));
  for (const s of seats.slice(0, nSit)) {
    s.taken = true; // the player can't sit on a student
    const sc = 0.94 + r() * 0.1, dz = s.kind === "sofa" ? -0.06 : s.kind === "pew" ? -0.04 : 0;
    const m = new THREE.Matrix4().makeRotationY(s.ry).setPosition(s.x, s.y - 0.47 * sc, s.z).multiply(new THREE.Matrix4().makeTranslation(0, 0, dz)).multiply(new THREE.Matrix4().makeScale(sc, sc, sc));
    sit.push({ m, r: rng((seed + sit.length * 7919) >>> 0) });
    // knees and shins reach past the seat: a solid so walkers never pass through a sitter
    const c = Math.cos(s.ry), sn = Math.sin(s.ry), kx = s.x + sn * 0.12, kz = s.z + c * 0.12;
    S.obox(kx, kz, 0.46, 0.66, s.ry, s.y - 0.5, s.y + 0.9);
  }
  // standing pairs in open floor, away from doors and the spawn point
  const E = S.extent(), y0 = spawn.pos[1], area = (E.x1 - E.x0) * (E.z1 - E.z0);
  const pairs = seatedOnly ? 0 : Math.min(Math.floor((maxN - sit.length) / 2), Math.round((R.o.pairs ?? (area > 400 ? 3 : area > 150 ? 2 : area > 90 ? 1 : 0)) * k));
  const p = new THREE.Vector3(), clear = (x: number, z: number, rad: number) => { if (!S.has(x, z)) return false; const y = S.floorAt(x, z, y0); if (Math.abs(y - y0) > 0.6) return false; p.set(x, y, z); S.collide(p, rad); return Math.hypot(p.x - x, p.z - z) < 1e-3; };
  for (let k = 0, tries = 0; k < pairs && tries < 80; tries++) {
    const x = E.x0 + 1 + r() * (E.x1 - E.x0 - 2), z = E.z0 + 1 + r() * (E.z1 - E.z0 - 2), a = r() * Math.PI, dx = Math.cos(a) * 0.45, dz = Math.sin(a) * 0.45;
    const cr = 1.35; if (!far(x, y0, z, R.o.pairs ? 2 : 3) || !clear(x, z, cr) || !clear(x + dx, z + dz, cr * 0.9) || !clear(x - dx, z - dz, cr * 0.9)) continue;
    const y = S.floorAt(x, z, y0), face = Math.atan2(dx, dz); // the pair face each other along the axis between them
    for (const [sx, ry] of [[1, face + Math.PI], [-1, face]] as [number, number][]) {
      const sc = 0.93 + r() * 0.12;
      stand.push({ m: new THREE.Matrix4().makeRotationY(ry + (r() - 0.5) * 0.5).setPosition(x + sx * dx, y, z + sx * dz).multiply(new THREE.Matrix4().makeScale(sc, sc, sc)), r: rng((seed + 31 + stand.length * 7919) >>> 0) });
    }
    S.obox(x, z, 0.62, 1.42, -a + Math.PI / 2, y - 0.3, y + 1.9); // one solid for the pair (no slot between them)
    k++;
  }
  const mat = peopleMaterial(), meshes: THREE.InstancedMesh[] = [];
  if (sit.length) meshes.push(instances(sitGeo, mat, sit, "people:seated")); else sitGeo.dispose();
  if (stand.length) meshes.push(instances(standGeo, mat, stand, "people:standing")); else standGeo.dispose();
  return { meshes, tris: (sit.length + stand.length) * per, mat };
}
