/**
 * Shared helpers for the three outdoor games (Libe Slope Sprint, Libe Slope Sledding, TCAT Catch).
 * - makeStage(): uses ctx.world (the real campus) when present, otherwise builds a light stand-in from the real data
 *   (terrain, building footprints, trees, roads) so the games can be developed and tested on their own.
 * - Cheap low-draw-call characters (pedestrians, geese), HUD styling, popups, a tiny WebAudio synth for horns/honks.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Terrain } from "../../../world/terrain";
import type { ActivityContext } from "../../types";
import type { WorldLook } from "../../../world/types";

export interface Box { x0: number; z0: number; x1: number; z1: number }

// ───────────────────────── real data (cached) ─────────────────────────

let terrainP: Promise<Terrain> | null = null;
export const getTerrain = () => (terrainP ??= Terrain.load("/campus"));

let treesP: Promise<Float32Array> | null = null;
export const getTreeData = () =>
  (treesP ??= fetch("/campus/trees.bin").then((r) => r.arrayBuffer()).then((b) => new Float32Array(b)).catch(() => new Float32Array(0)));

export interface Tree { x: number; z: number; y: number; h: number; r: number; kind: number }
export async function treesIn(box: Box): Promise<Tree[]> {
  const d = await getTreeData();
  const out: Tree[] = [];
  for (let i = 0; i + 8 <= d.length; i += 8) {
    const x = d[i], z = d[i + 1];
    if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) continue;
    out.push({ x, z, y: d[i + 2], h: d[i + 3], r: d[i + 4], kind: d[i + 5] });
  }
  return out;
}

interface BRec { ring: [number, number][]; base: number; h: number; deck?: number; kind: string; name: string | null }
let bldP: Promise<BRec[]> | null = null;
const getBuildings = () =>
  (bldP ??= fetch("/campus/buildings.json").then((r) => r.json()).then((j) => j.buildings as BRec[]).catch(() => []));

export interface Road { name: string | null; kind: string; pts: [number, number][]; width: number }
let roadsP: Promise<Road[]> | null = null;
export const getRoads = () =>
  (roadsP ??= fetch("/campus/ground/roads.json").then((r) => r.json()).catch(() => [] as Road[]));

// ───────────────────────── stage ─────────────────────────

export interface Stage {
  scene: THREE.Scene;
  /** Everything the game adds goes here; removed + disposed on dispose(). */
  root: THREE.Group;
  /** True when we built our own stand-in scene (no ctx.world). */
  own: boolean;
  heightAt(x: number, z: number): number;
  floorAt(x: number, z: number, y: number): number;
  /** Keep the (own-stage) shadow frustum on the action. */
  follow(x: number, y: number, z: number): void;
  dispose(): void;
}

export function isSnowy(look: WorldLook) { return look.snow > 0.2 || look.season === 0; }

export async function makeStage(ctx: ActivityContext, box: Box, opt: { snow: boolean; roads?: boolean }): Promise<Stage> {
  const root = new THREE.Group();
  root.name = "activity-root";
  if (ctx.world) {
    const w = ctx.world;
    w.scene.add(root);
    return {
      scene: w.scene, root, own: false,
      heightAt: (x, z) => w.terrainHeight(x, z),
      floorAt: (x, z, y) => w.floorAt(x, z, y),
      follow() {},
      dispose() { w.scene.remove(root); disposeTree(root); },
    };
  }
  // ── stand-in stage from the real data ──
  const [terrain, blds, trees, roads] = await Promise.all([
    getTerrain(), getBuildings(), treesIn({ x0: box.x0, z0: box.z0, x1: box.x1, z1: box.z1 }), opt.roads ? getRoads() : Promise.resolve([] as Road[]),
  ]);
  const scene = new THREE.Scene();
  const sky = new THREE.Color(opt.snow ? "#c9d6e2" : "#b9d0e6");
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 160, 620);
  scene.add(root);
  const hemi = new THREE.HemisphereLight("#e4edf7", opt.snow ? "#b8c0c8" : "#6e6a50", 1.5);
  root.add(hemi);
  const sun = new THREE.DirectionalLight("#fff1dc", 2.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera; sc.left = sc.bottom = -30; sc.right = sc.top = 30; sc.near = 1; sc.far = 200;
  sun.shadow.bias = -0.0008;
  root.add(sun, sun.target);
  const sunDir = ctx.look.sunDir.clone();
  if (sunDir.y < 0.25) sunDir.set(-0.45, 0.62, 0.55).normalize();

  // decks (bridges) so runners cross the College Ave bridge instead of falling in the gorge
  const decks = blds.filter((b) => b.deck !== undefined).map((b) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { ring: b.ring, x0, x1, z0, z1, deck: b.deck! };
  });
  const heightAt = (x: number, z: number) => terrain.heightAt(x, z);
  const floorAt = (x: number, z: number, _y: number) => {
    let h = terrain.heightAt(x, z);
    for (const d of decks) if (x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1 && inRing(d.ring, x, z)) h = Math.max(h, d.deck);
    return h;
  };

  // terrain patch
  const cs = 4, nx = Math.ceil((box.x1 - box.x0) / cs), nz = Math.ceil((box.z1 - box.z0) / cs);
  const tg = new THREE.PlaneGeometry(nx * cs, nz * cs, nx, nz);
  tg.rotateX(-Math.PI / 2);
  tg.translate(box.x0 + (nx * cs) / 2, 0, box.z0 + (nz * cs) / 2);
  const tp = tg.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(tp.count * 3);
  const cA = new THREE.Color(opt.snow ? "#eef2f6" : "#7f8b52"), cB = new THREE.Color(opt.snow ? "#dfe6ee" : "#9a9563"), c = new THREE.Color();
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i);
    tp.setY(i, terrain.heightAt(x, z));
    const n = 0.5 + 0.5 * Math.sin(x * 0.043 + Math.sin(z * 0.031) * 2.1) * Math.cos(z * 0.037 - x * 0.011);
    c.copy(cA).lerp(cB, n * 0.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  tg.setAttribute("color", new THREE.BufferAttribute(col, 3));
  tg.computeVertexNormals();
  const ground = new THREE.Mesh(tg, new THREE.MeshLambertMaterial({ vertexColors: true }));
  ground.receiveShadow = true;
  root.add(ground);

  // roads / sidewalks as ribbons
  if (roads.length) {
    const parts: THREE.BufferGeometry[] = [];
    for (const r of roads) {
      if (!r.pts.some(([x, z]: [number, number]) => x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1)) continue;
      const foot = r.kind.startsWith("footway") || r.kind === "steps" || r.kind === "path" || r.kind === "pedestrian";
      const color = r.kind === "footway:crosswalk" ? "#e9e6dc" : foot ? (opt.snow ? "#d4d8dc" : "#bdb7aa") : opt.snow ? "#6d7178" : "#3d3f44";
      const g = ribbon(r.pts, r.width, (x, z) => floorAt(x, z, 99) + (foot ? 0.09 : 0.06), color);
      if (g) parts.push(g);
    }
    if (parts.length) {
      const m = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.receiveShadow = true;
      root.add(m);
    }
  }

  // buildings: extruded real footprints
  {
    const parts: THREE.BufferGeometry[] = [];
    for (const b of blds) {
      if (b.deck !== undefined || b.kind === "underground" || b.h < 2) continue;
      if (!b.ring.some(([x, z]) => x > box.x0 - 40 && x < box.x1 + 40 && z > box.z0 - 40 && z < box.z1 + 40)) continue;
      const s = new THREE.Shape(b.ring.map(([x, z]) => new THREE.Vector2(x, z)));
      const g = new THREE.ExtrudeGeometry(s, { depth: b.h + 1, bevelEnabled: false });
      g.rotateX(Math.PI / 2);
      g.translate(0, b.base + b.h, 0);
      const tone = 0.55 + ((b.ring.length * 7919) % 17) / 60;
      paint(g, new THREE.Color("#a39b8b").multiplyScalar(tone + 0.25));
      g.deleteAttribute("uv");
      parts.push(g.index ? g.toNonIndexed() : g);
    }
    if (parts.length) {
      const m = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
      m.castShadow = true; m.receiveShadow = true;
      root.add(m);
    }
  }

  // trees: instanced trunks + crowns
  if (trees.length) {
    const trunkG = new THREE.CylinderGeometry(0.18, 0.28, 1, 6); trunkG.translate(0, 0.5, 0);
    const decG = new THREE.IcosahedronGeometry(1, 1);
    const conG = new THREE.ConeGeometry(1, 1, 8); conG.translate(0, 0.5, 0);
    const bare = ctx.look.season === 0 || ctx.look.season === 4;
    const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: "#5a4a3c" }), trees.length);
    const decs = trees.filter((t) => t.kind !== 1), cons = trees.filter((t) => t.kind === 1);
    const decM = new THREE.InstancedMesh(decG, new THREE.MeshLambertMaterial({ color: opt.snow ? "#b9b2a8" : bare ? "#8f7b62" : "#6c7d3e", transparent: bare, opacity: bare ? 0.55 : 1 }), Math.max(1, decs.length));
    const conM = new THREE.InstancedMesh(conG, new THREE.MeshLambertMaterial({ color: opt.snow ? "#6f8579" : "#3c5a40" }), Math.max(1, cons.length));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    trees.forEach((t, i) => { m4.compose(p.set(t.x, t.y, t.z), q, s.set(1, t.h * (t.kind === 1 ? 0.3 : 0.6), 1)); trunks.setMatrixAt(i, m4); });
    decs.forEach((t, i) => { m4.compose(p.set(t.x, t.y + t.h * 0.62, t.z), q, s.set(t.r, t.h * 0.42, t.r)); decM.setMatrixAt(i, m4); });
    cons.forEach((t, i) => { m4.compose(p.set(t.x, t.y + t.h * 0.15, t.z), q, s.set(t.r, t.h * 0.9, t.r)); conM.setMatrixAt(i, m4); });
    decM.count = decs.length; conM.count = cons.length;
    for (const m of [trunks, decM, conM]) { m.castShadow = true; root.add(m); }
  }

  const tmp = new THREE.Vector3();
  return {
    scene, root, own: true, heightAt, floorAt,
    follow(x, y, z) {
      sun.target.position.set(x, y, z);
      sun.position.copy(tmp.copy(sunDir).multiplyScalar(80)).add(sun.target.position);
    },
    dispose() { disposeTree(root); scene.clear(); },
  };
}

export function inRing(ring: [number, number][], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Flat quad strip along a polyline, draped on `yAt`. */
export function ribbon(pts: [number, number][], width: number, yAt: (x: number, z: number) => number, color: string): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const pos: number[] = [];
  const hw = width / 2;
  // densify so it follows the terrain
  const dense: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 4));
    for (let k = 0; k < n; k++) dense.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  dense.push(pts[pts.length - 1]);
  const L: [number, number, number][] = [], R: [number, number, number][] = [];
  for (let i = 0; i < dense.length; i++) {
    const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const [x, z] = dense[i];
    L.push([x - dz * hw, 0, z + dx * hw]); R.push([x + dz * hw, 0, z - dx * hw]);
    L[i][1] = yAt(L[i][0], L[i][2]); R[i][1] = yAt(R[i][0], R[i][2]);
  }
  for (let i = 0; i < dense.length - 1; i++) {
    const a = L[i], b = R[i], c2 = L[i + 1], d = R[i + 1];
    pos.push(...a, ...c2, ...b, ...b, ...c2, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // force up-facing normals (ribbons are nearly flat)
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  paint(g, new THREE.Color(color));
  return g;
}

export function paint(g: THREE.BufferGeometry, color: THREE.Color | string) {
  const c = typeof color === "string" ? new THREE.Color(color) : color;
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

/** Merge parts (each already painted) into one non-indexed geometry with position/normal/color only. */
export function merge(parts: THREE.BufferGeometry[]) {
  const ps = parts.map((g) => {
    const h = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(h.attributes)) if (k !== "position" && k !== "normal" && k !== "color") h.deleteAttribute(k);
    return h;
  });
  return mergeGeometries(ps)!;
}

export function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (mat) for (const x of Array.isArray(mat) ? mat : [mat]) { (x as any).map?.dispose?.(); x.dispose(); }
  });
  o.removeFromParent();
}

export function roundedBox(w: number, h: number, d: number, r = 0.08) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, d - 2 * r), bevelEnabled: true, bevelSize: r, bevelThickness: r, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -(d - 2 * r) / 2);
  return g;
}

const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => { g.translate(x, y, z); return g; };

// ───────────────────────── characters ─────────────────────────

const HOODIES = ["#b31b1b", "#2d4a7a", "#3b6e58", "#d9a441", "#5a5f6b", "#e6e1d6", "#7a3f5e", "#24406b", "#c46a2b", "#1f2a33"];
const PANTS = ["#2b2f3a", "#3c4a63", "#4a4038", "#1d1f24", "#6b6358"];
const SKINS = ["#f1c9a5", "#e0ac69", "#c68642", "#8d5524", "#f6d7b8", "#a8724a"];

let pedMat: THREE.MeshStandardMaterial | null = null;
const getPedMat = () => (pedMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));

/** A chunky student in the avatar's style, in 3 draw calls. Faces -z. ~1.8 m tall. */
export class Ped {
  root = new THREE.Group();
  private body: THREE.Mesh;
  private legL: THREE.Mesh;
  private legR: THREE.Mesh;
  private phase = Math.random() * 6;
  bump = 0;
  constructor(rand: () => number, opts: { winter?: boolean; bag?: string } = {}) {
    const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
    const hoodie = pick(HOODIES), pants = pick(PANTS), skin = pick(SKINS);
    const coat = opts.winter && rand() < 0.5 ? pick(["#1d2733", "#2b2b2b", "#4b3b2f", "#3a4a5c"]) : hoodie;
    const S = 0.76;
    const parts: THREE.BufferGeometry[] = [];
    parts.push(paint(at(roundedBox(0.72, 0.8, 0.46, 0.14), 0, 0.25, 0), coat));
    parts.push(paint(at(roundedBox(0.52, 0.56, 0.22, 0.08), 0, 0.25, 0.33), opts.bag ?? pick(["#30343c", "#6b2a2a", "#2f4a3a", "#3c3f6b"])));
    parts.push(paint(at(roundedBox(0.56, 0.54, 0.52, 0.18), 0, 0.95, 0), skin));
    for (const sx of [-0.12, 0.12]) parts.push(paint(at(new THREE.SphereGeometry(0.045, 6, 4), sx, 0.98, -0.255), "#1b1b1f"));
    const hat = rand();
    if (opts.winter || hat < 0.35) parts.push(paint(at(new THREE.SphereGeometry(0.31, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 1.07, 0), pick(HOODIES)));
    for (const sx of [-0.46, 0.46]) {
      parts.push(paint(at(roundedBox(0.2, 0.62, 0.22, 0.09), sx, 0.27, 0), coat));
      parts.push(paint(at(new THREE.SphereGeometry(0.1, 6, 4), sx, -0.07, 0), skin));
    }
    const bodyG = merge(parts); bodyG.scale(S, S, S);
    this.body = new THREE.Mesh(bodyG, getPedMat());
    this.body.position.y = 0.95 * S;
    const legG = merge([paint(at(roundedBox(0.26, 0.66, 0.28, 0.1), 0, -0.33, 0), pants), paint(at(roundedBox(0.28, 0.14, 0.38, 0.06), 0, -0.7, -0.05), "#efefef")]);
    legG.scale(S, S, S);
    this.legL = new THREE.Mesh(legG, getPedMat()); this.legR = new THREE.Mesh(legG, getPedMat());
    this.legL.position.set(-0.17 * S, 0.83 * S, 0); this.legR.position.set(0.17 * S, 0.83 * S, 0);
    this.root.add(this.body, this.legL, this.legR);
    for (const m of [this.body, this.legL, this.legR]) m.castShadow = true;
  }
  tick(dt: number, speed: number) {
    this.phase += dt * (3 + speed * 3.2);
    const amp = Math.min(0.7, speed * 0.4);
    const s = Math.sin(this.phase) * amp;
    this.legL.rotation.x = s; this.legR.rotation.x = -s;
    this.body.position.y = 0.95 * 0.76 + Math.abs(Math.cos(this.phase)) * 0.04 * amp;
    if (this.bump > 0) { this.bump = Math.max(0, this.bump - dt); this.body.rotation.z = Math.sin(this.bump * 30) * 0.15 * this.bump; }
    else this.body.rotation.z = 0;
  }
  dispose() { this.body.geometry.dispose(); this.legL.geometry.dispose(); }
}

let gooseMat: THREE.MeshStandardMaterial | null = null;
let gooseGeo: { body: THREE.BufferGeometry; neck: THREE.BufferGeometry; wing: THREE.BufferGeometry } | null = null;
function gooseGeos() {
  if (gooseGeo) return gooseGeo;
  const brown = "#7a6f62", pale = "#cfc6b6", black = "#17181a", white = "#f2f0ea";
  const bodyS = new THREE.SphereGeometry(0.32, 12, 8); bodyS.scale(1, 0.72, 1.5);
  const breast = new THREE.SphereGeometry(0.25, 10, 6); breast.scale(1, 0.8, 1);
  const tail = new THREE.ConeGeometry(0.14, 0.3, 6); tail.rotateX(-Math.PI / 2 - 0.4);
  const legs: THREE.BufferGeometry[] = [];
  for (const sx of [-0.1, 0.1]) {
    legs.push(paint(at(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 4), sx, 0.15, 0.02), black));
    const foot = new THREE.BoxGeometry(0.1, 0.02, 0.14); legs.push(paint(at(foot, sx, 0.01, -0.03), black));
  }
  const body = merge([
    paint(at(bodyS, 0, 0.5, 0.05), brown), paint(at(breast, 0, 0.47, -0.22), pale),
    paint(at(tail, 0, 0.56, 0.5), black), ...legs,
  ]);
  const neckC = new THREE.CylinderGeometry(0.06, 0.08, 0.5, 8); neckC.translate(0, 0.25, 0);
  const head = new THREE.SphereGeometry(0.1, 10, 8); head.scale(0.9, 0.85, 1.25);
  const chin = new THREE.SphereGeometry(0.07, 8, 6); chin.scale(1.25, 0.8, 0.8);
  const beak = new THREE.ConeGeometry(0.04, 0.12, 6); beak.rotateX(-Math.PI / 2);
  const neck = merge([paint(neckC, black), paint(at(head, 0, 0.53, -0.04), black), paint(at(chin, 0, 0.5, 0.0), white), paint(at(beak, 0, 0.52, -0.18), black)]);
  const wingG = new THREE.SphereGeometry(0.24, 8, 6); wingG.scale(0.25, 0.55, 1.3);
  const wing = merge([paint(at(wingG, 0, 0, 0.1), "#5d544a")]);
  gooseGeo = { body, neck, wing };
  return gooseGeo;
}

/** Canada goose (4 draw calls). Faces -z. ~0.9 m tall. hiss(0..1) raises the wings and lowers the head. */
export class Goose {
  root = new THREE.Group();
  private neck: THREE.Mesh;
  private wl: THREE.Mesh;
  private wr: THREE.Mesh;
  private t = Math.random() * 10;
  hiss = 0;
  peck = Math.random();
  constructor() {
    const g = gooseGeos();
    gooseMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    const body = new THREE.Mesh(g.body, gooseMat);
    this.neck = new THREE.Mesh(g.neck, gooseMat); this.neck.position.set(0, 0.55, -0.32);
    this.wl = new THREE.Mesh(g.wing, gooseMat); this.wr = new THREE.Mesh(g.wing, gooseMat);
    this.wl.position.set(-0.27, 0.56, 0.05); this.wr.position.set(0.27, 0.56, 0.05);
    this.root.add(body, this.neck, this.wl, this.wr);
    for (const m of [body, this.neck]) m.castShadow = true;
    this.root.scale.setScalar(1.15);
  }
  tick(dt: number, walking: number) {
    this.t += dt;
    const h = this.hiss;
    // grazing: neck dips periodically; hissing: neck forward + low, wings out
    const graze = walking > 0.1 ? 0 : Math.max(0, Math.sin(this.t * 0.9 + this.peck * 6)) ** 3;
    this.neck.rotation.x = -graze * 1.5 * (1 - h) - h * 1.0;
    this.neck.position.z = -0.32 - h * 0.08;
    this.wl.rotation.z = -h * (1.1 + Math.sin(this.t * 30) * 0.2); this.wr.rotation.z = h * (1.1 + Math.sin(this.t * 30) * 0.2);
    this.root.rotation.z = walking > 0.1 ? Math.sin(this.t * 9) * 0.08 : 0;
  }
}

// ───────────────────────── HUD ─────────────────────────

const CSS = `
.og { position:absolute; inset:0; pointer-events:none; font-family: var(--sans, "DM Sans", system-ui, sans-serif); color:#fff; user-select:none; -webkit-user-select:none; }
.og * { box-sizing: border-box; }
.og-card { position:absolute; background: rgba(243,239,231,.94); color:#1e1f1b; border-radius: 14px; box-shadow: 0 6px 24px rgba(0,0,0,.22); padding: 8px 12px; }
.og-kick { font: 600 10px/1.2 var(--sans, system-ui); letter-spacing: .14em; text-transform: uppercase; color:#6c675c; }
.og-big { font-family: var(--serif, "Instrument Serif", Georgia, serif); font-size: 34px; line-height: 1; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.og-mid { font-family: var(--serif, "Instrument Serif", Georgia, serif); font-size: 22px; line-height: 1.05; }
.og-tl { top: calc(10px + env(safe-area-inset-top, 0px)); left: 12px; }
.og-tr { top: calc(10px + env(safe-area-inset-top, 0px)); right: 12px; text-align: right; }
.og-red { color: #b31b1b; }
.og-bar { height: 8px; border-radius: 4px; background: rgba(30,31,27,.14); overflow: hidden; margin-top: 5px; }
.og-bar > i { display:block; height:100%; width:50%; background:#1e1f1b; border-radius: 4px; transition: background .2s; }
.og-prog { position:absolute; left: 50%; transform: translateX(-50%); bottom: calc(14px + env(safe-area-inset-bottom, 0px)); width: min(62vw, 420px); }
.og-prog .og-track { height: 6px; border-radius: 3px; background: rgba(255,255,255,.35); position: relative; box-shadow: 0 1px 6px rgba(0,0,0,.25); }
.og-prog .og-dot { position:absolute; top: 50%; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: #b31b1b; border: 2px solid #fff; }
.og-prog .og-end { position:absolute; right: -4px; top: -16px; font: 600 10px var(--sans, system-ui); letter-spacing:.1em; text-transform: uppercase; text-shadow: 0 1px 3px rgba(0,0,0,.6); }
.og-pop { position:absolute; left:50%; top: 34%; transform: translate(-50%,-50%); font-family: var(--serif, "Instrument Serif", Georgia, serif); font-size: 44px; line-height: 1; white-space: nowrap;
  color:#fff; text-shadow: 0 2px 0 rgba(0,0,0,.25), 0 3px 18px rgba(0,0,0,.45); animation: ogpop 1.25s cubic-bezier(.22,.8,.26,1) forwards; }
.og-pop small { display:block; text-align:center; font: 600 12px var(--sans, system-ui); letter-spacing: .16em; text-transform: uppercase; margin-top: 6px; }
.og-pop.bad { color: #ffd9d2; } .og-pop.gold { color: #ffe39a; }
@keyframes ogpop { 0% { opacity:0; transform: translate(-50%,-30%) scale(.6); } 14% { opacity:1; transform: translate(-50%,-50%) scale(1.12); } 26% { transform: translate(-50%,-50%) scale(1); } 75% { opacity:1; } 100% { opacity:0; transform: translate(-50%,-78%) scale(.98); } }
.og-banner { position:absolute; left: 50%; top: 18%; transform: translateX(-50%); text-align:center; font-family: var(--serif, "Instrument Serif", Georgia, serif); font-size: 52px; line-height: 1; text-shadow: 0 3px 22px rgba(0,0,0,.5); white-space: nowrap; }
.og-banner small { display:block; font: 600 12px var(--sans, system-ui); letter-spacing:.18em; text-transform: uppercase; margin-top: 8px; }
.og-flash { position:absolute; inset:0; background: radial-gradient(ellipse at center, rgba(255,255,255,0) 50%, rgba(179,27,27,.45)); opacity:0; transition: opacity .25s; }
.og-hint { position:absolute; left:50%; transform: translateX(-50%); bottom: calc(44px + env(safe-area-inset-bottom, 0px)); font: 500 13px var(--sans, system-ui); background: rgba(30,31,27,.6); padding: 6px 12px; border-radius: 999px; white-space: nowrap; transition: opacity .6s; }
@media (max-width: 520px) { .og-big { font-size: 28px; } .og-pop { font-size: 36px; } .og-banner { font-size: 40px; } .og-mid { font-size: 19px; } }
`;

export function hudRoot(hud: HTMLElement) {
  if (!document.getElementById("og-css")) {
    const s = document.createElement("style"); s.id = "og-css"; s.textContent = CSS; document.head.appendChild(s);
  }
  const r = document.createElement("div"); r.className = "og"; hud.appendChild(r);
  return r;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, html = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e;
}

export function pop(root: HTMLElement, text: string, sub = "", kind: "" | "bad" | "gold" = "") {
  const e = el("div", "og-pop " + kind, root, `${text}${sub ? `<small>${sub}</small>` : ""}`);
  setTimeout(() => e.remove(), 1300);
}

/** Track whether an on-screen button is held (pointer down on it). */
export function holdable(btn: HTMLButtonElement) {
  const st = { held: false };
  const on = (e: Event) => { st.held = true; e.preventDefault(); };
  const off = () => { st.held = false; };
  btn.addEventListener("pointerdown", on);
  btn.addEventListener("pointerup", off); btn.addEventListener("pointercancel", off); btn.addEventListener("pointerleave", off);
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
  return st;
}

export const fmtTime = (s: number) => {
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${m}:${r < 10 ? "0" : ""}${r.toFixed(1)}`;
};

// ───────────────────────── sound (horns/honks; the framework's sfx covers the rest) ─────────────────────────

let ac: AudioContext | null = null;
function audio() {
  try {
    ac ??= new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ac.state === "suspended") ac.resume();
    return ac;
  } catch { return null; }
}

/** kind: "goose" | "car" | "bus" | "air" (bus doors) */
export function horn(kind: "goose" | "car" | "bus" | "air") {
  const a = audio(); if (!a) return;
  const t = a.currentTime, out = a.createGain();
  out.gain.value = 0; out.connect(a.destination);
  if (kind === "air") {
    const n = a.createBufferSource(), b = a.createBuffer(1, a.sampleRate * 0.6, a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    n.buffer = b; const f = a.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 1800;
    n.connect(f).connect(out); out.gain.setValueAtTime(0.18, t); out.gain.exponentialRampToValueAtTime(0.001, t + 0.6); n.start(t); n.stop(t + 0.65);
    return;
  }
  const notes = kind === "goose" ? [[520, 380, 0, 0.16], [560, 400, 0.2, 0.2]] : kind === "car" ? [[392, 392, 0, 0.18], [392, 392, 0.24, 0.32]] : [[233, 233, 0, 0.55]];
  for (const [f0, f1, dt, len] of notes) {
    for (const det of kind === "goose" ? [1, 1.5] : kind === "bus" ? [1, 1.26, 1.5] : [1, 1.25]) {
      const o = a.createOscillator(); o.type = "sawtooth";
      o.frequency.setValueAtTime(f0 * det, t + dt); o.frequency.exponentialRampToValueAtTime(f1 * det, t + dt + len);
      const g = a.createGain(); g.gain.setValueAtTime(0, t + dt); g.gain.linearRampToValueAtTime(0.09, t + dt + 0.02); g.gain.setValueAtTime(0.09, t + dt + len - 0.04); g.gain.linearRampToValueAtTime(0, t + dt + len);
      const f = a.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = kind === "goose" ? 1100 : 900; f.Q.value = kind === "goose" ? 4 : 1.2;
      o.connect(f).connect(g).connect(out); o.start(t + dt); o.stop(t + dt + len + 0.02);
    }
  }
  out.gain.setValueAtTime(kind === "goose" ? 1.4 : 0.9, t);
}

// ───────────────────────── misc ─────────────────────────

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Distance from (x,z) to segment ab, plus the param t and closest point. */
export function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
  const px = ax + dx * t, pz = az + dz * t;
  return { d: Math.hypot(x - px, z - pz), t, px, pz };
}

let dotTex: THREE.Texture | null = null;
/** Soft round sprite for Points (snow, spray). */
export function softDot() {
  if (dotTex) return dotTex;
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d")!, gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.5, "rgba(255,255,255,.75)"); gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  return (dotTex = new THREE.CanvasTexture(c));
}

/** Light snowfall around a point (Points, 1 draw call). */
export function makeSnowfall(n = 1400) {
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 60; pos[i * 3 + 1] = Math.random() * 30; pos[i * 3 + 2] = (Math.random() - 0.5) * 60; }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 0.16, map: softDot(), transparent: true, opacity: 0.85, depthWrite: false }));
  p.frustumCulled = false;
  let t = 0;
  return {
    points: p,
    tick(dt: number, cx: number, cy: number, cz: number) {
      t += dt;
      const a = g.attributes.position as THREE.BufferAttribute, arr = a.array as Float32Array;
      const w = (v: number, c: number, h: number) => c + ((((v - c + h) % (2 * h)) + 2 * h) % (2 * h)) - h;
      for (let i = 0; i < n; i++) {
        arr[i * 3] = w(arr[i * 3] + Math.sin(t * 0.7 + i) * dt * 0.3, cx, 30);
        arr[i * 3 + 1] = w(arr[i * 3 + 1] - dt * 1.4, cy + 6, 15);
        arr[i * 3 + 2] = w(arr[i * 3 + 2], cz, 30);
      }
      a.needsUpdate = true;
    },
  };
}
