import * as THREE from "three";
import type { BuildingRecord, BuildingStyle, BuildingsFile, PlaceFacts, RoofMesh, WorldLook } from "./types";
import type { Terrain } from "./terrain";
import { SHADOW_LAYER } from "./layers";

// The architecture system is built by a separate workstream; load it if present.
interface DoorInfo { x: number; y: number; z: number; nx: number; nz: number; main: boolean; width: number }
interface Collider { x: number; z: number; r?: number; hx?: number; hz?: number; rot?: number; y0: number; y1: number }
/** Walkable box (arch/surfaces.ts): stair tread, landing, platform top. Ramp when y2 is set (top y at local -hz → y2 at +hz). */
export interface Surface { x: number; z: number; hx: number; hz: number; rot: number; y: number; y2?: number; y0: number; flight?: number; climb?: number }
export interface NearBuilding { group: THREE.Group; doors: DoorInfo[]; triangles: number; colliders?: Collider[]; passages?: Collider[]; surfaces?: Surface[]; solid?: SolidMap | null }

/** QA switches (scripts/qa/outdoor_walk.cjs measures the old behaviour with these off). */
export const COLLIDE = { surfaces: true, solid: true, sweep: true, props: true, bridges: true, obstacles: true };

/** How high the player steps up without jumping (a stair riser or two, a kerb). Higher tops are walls. */
export const STEP = 0.5;
/** Body band that must be clear: from STEP above the feet to head height. */
const BODY = 1.7;
/** Radius of the feet against stair blocks and platform sides. */
const FOOT = 0.14;

/** Top of surface s at local (lx, lz), honouring ramps. */
function surfTop(s: Surface, lz: number) { return s.y2 === undefined ? s.y : s.y + (s.y2 - s.y) * Math.max(0, Math.min(1, (lz + s.hz) / (2 * s.hz))); }
function local(s: { x: number; z: number; rot?: number }, x: number, z: number): [number, number] {
  const co = Math.cos(s.rot ?? 0), si = Math.sin(s.rot ?? 0), rx = x - s.x, rz = z - s.z;
  return [rx * co + rz * si, -rx * si + rz * co];
}
/** Push a circle (pos, radius) out of an oriented box; returns true when it moved. */
export function pushOutBox(pos: { x: number; z: number }, radius: number, c: { x: number; z: number; hx: number; hz: number; rot?: number }, noBack = false): boolean {
  const co = Math.cos(c.rot ?? 0), si = Math.sin(c.rot ?? 0), rx = pos.x - c.x, rz = pos.z - c.z;
  const lx = rx * co + rz * si, lz = -rx * si + rz * co;
  if (Math.abs(lx) > c.hx + radius || Math.abs(lz) > c.hz + radius) return false;
  // noBack: the box stands against a wall at its local -hz face (steps, landings, decks) — never push that way
  if (noBack && lz < -c.hz) return false;
  const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
  const dx = lx - qx, dz = lz - qz, d = Math.hypot(dx, dz);
  let nx = lx, nz = lz;
  if (d > 1e-6) { if (d >= radius) return false; nx = qx + (dx / d) * radius; nz = qz + (dz / d) * radius; }
  else {
    const mx = c.hx - Math.abs(lx), mz = noBack ? c.hz - lz : c.hz - Math.abs(lz);
    if (mx <= mz) nx = Math.sign(lx || 1) * (c.hx + radius); else nz = noBack ? c.hz + radius : Math.sign(lz || 1) * (c.hz + radius);
  }
  pos.x = c.x + nx * co - nz * si; pos.z = c.z + nx * si + nz * co;
  return true;
}

/**
 * A flight is climbable however tall the architecture drew its risers (Goldwin Smith's portico: six 0.65 m steps):
 * each tread / landing of a flight takes the flight's largest riser (+ margin) as its step-up height.
 */
function prepSurfaces(ss: Surface[] | undefined, ground: (x: number, z: number) => number, buried?: (x: number, z: number) => boolean): Surface[] | undefined {
  if (!ss) return ss;
  const fl = new Map<number, Surface[]>();
  for (const s of ss) if (s.flight !== undefined) { let a = fl.get(s.flight); if (!a) fl.set(s.flight, (a = [])); a.push(s); }
  // a door on a party wall: its flight runs into the neighbouring building's footprint (drawn inside its walls,
  // unreachable) — drop it from collision so it can't make ledges inside the neighbour
  if (buried) {
    const drop = new Set<number>();
    for (const [f, a] of fl) { const lo = a.reduce((m, q) => (q.y < m.y ? q : m)), ox = -Math.sin(lo.rot), oz = Math.cos(lo.rot); if (buried(lo.x + ox * (lo.hz + 0.6), lo.z + oz * (lo.hz + 0.6))) drop.add(f); }
    if (drop.size) { ss = ss.filter((q) => q.flight === undefined || !drop.has(q.flight)); for (const f of drop) fl.delete(f); }
  }
  for (const a of fl.values()) {
    if (a.length < 2) continue;
    a.sort((p, q) => p.y - q.y);
    let rise = 0; for (let i = 1; i < a.length; i++) rise = Math.max(rise, a[i].y - a[i - 1].y);
    // the first riser stands on the real terrain in front of the flight (the drawn flight assumes the door's grade)
    const lo = a[0], ox = -Math.sin(lo.rot), oz = Math.cos(lo.rot);
    rise = Math.max(rise, lo.y - ground(lo.x + ox * (lo.hz + 0.25), lo.z + oz * (lo.hz + 0.25)));
    const climb = Math.max(STEP, Math.min(1.25, rise + 0.1));
    for (const s of a) s.climb = Math.max(s.climb ?? STEP, climb);
  }
  // Flights of neighbouring doors (a corner, a pair of side doors) that run down to the terrain may cross: where two
  // flights' treads overlap, either may be stepped onto from the other (one merged stair, not a wall mid-flight).
  const fls = [...fl.values()];
  for (let i = 0; i < fls.length; i++) for (let j = i + 1; j < fls.length; j++)
    for (const p of fls[i]) for (const q of fls[j]) {
      if (Math.abs(p.y - q.y) > 1.15 || !obbOverlap(p, q)) continue;
      const c = Math.max(STEP, Math.min(1.25, Math.abs(p.y - q.y) + 0.1));
      p.climb = Math.max(p.climb ?? STEP, c); q.climb = Math.max(q.climb ?? STEP, c);
    }
  return ss;
}
/** Do two oriented boxes (surfaces) overlap in plan? (separating axes) */
function obbOverlap(a: Surface, b: Surface): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) > Math.hypot(a.hx, a.hz) + Math.hypot(b.hx, b.hz)) return false;
  const ax = [[Math.cos(a.rot), Math.sin(a.rot)], [-Math.sin(a.rot), Math.cos(a.rot)]], bx = [[Math.cos(b.rot), Math.sin(b.rot)], [-Math.sin(b.rot), Math.cos(b.rot)]];
  const dx = b.x - a.x, dz = b.z - a.z;
  for (const [ux, uz] of [...ax, ...bx]) {
    const ra = a.hx * Math.abs(ax[0][0] * ux + ax[0][1] * uz) + a.hz * Math.abs(ax[1][0] * ux + ax[1][1] * uz);
    const rb = b.hx * Math.abs(bx[0][0] * ux + bx[0][1] * uz) + b.hz * Math.abs(bx[1][0] * ux + bx[1][1] * uz);
    if (Math.abs(dx * ux + dz * uz) > ra + rb - 0.02) return false;
  }
  return true;
}

/**
 * What the player can't walk through, read off the near building's own rendered meshes: every steep triangle is
 * scanned into 0.2 m columns, each holding the centroid of the surface in it and a 0.1 m-slice bitmask of the
 * heights it covers (12.8 m above the building's lowest grade). Collision then matches what is drawn — bay windows,
 * apses, porches, cheek walls, balustrades, railings, terrace walls — without each feature declaring a collider.
 */
export class SolidMap {
  static readonly C = 0.2; static readonly SL = 0.1; static readonly W = 4;
  private idx = new Map<number, number>();
  sx: number[] = []; sz: number[] = []; sn: number[] = []; bits: number[] = [];
  minX = Infinity; minZ = Infinity; maxX = -Infinity; maxZ = -Infinity;
  constructor(public base: number) {}
  static key(i: number, j: number) { return (i + 32768) * 65536 + (j + 32768); }
  cellAt(i: number, j: number) { return this.idx.get(SolidMap.key(i, j)); }
  get size() { return this.sn.length; }
  mark(x: number, z: number, y0: number, y1: number) {
    const i = Math.floor(x / SolidMap.C), j = Math.floor(z / SolidMap.C), k = SolidMap.key(i, j);
    let c = this.idx.get(k);
    if (c === undefined) { c = this.sn.length; this.idx.set(k, c); this.sx.push(0); this.sz.push(0); this.sn.push(0); this.bits.push(0, 0, 0, 0); }
    this.sx[c] += x; this.sz[c] += z; this.sn[c]++;
    const a = Math.max(0, Math.floor((y0 - this.base) / SolidMap.SL)), b = Math.min(127, Math.floor((y1 - this.base) / SolidMap.SL));
    for (let s = a; s <= b; s++) this.bits[c * 4 + (s >> 5)] |= 1 << (s & 31);
    if (x < this.minX) this.minX = x; if (x > this.maxX) this.maxX = x; if (z < this.minZ) this.minZ = z; if (z > this.maxZ) this.maxZ = z;
  }
  /** Does cell c have geometry anywhere in [ya, yb]? */
  hits(c: number, ya: number, yb: number): boolean {
    const a = Math.max(0, Math.floor((ya - this.base) / SolidMap.SL)), b = Math.min(127, Math.floor((yb - this.base) / SolidMap.SL));
    if (a > b) return false;
    for (let w = a >> 5; w <= b >> 5; w++) {
      const lo = w === a >> 5 ? a & 31 : 0, hi = w === b >> 5 ? b & 31 : 31;
      const m = hi === 31 ? (~0 << lo) : ((1 << (hi + 1)) - 1) & (~0 << lo);
      if (this.bits[c * 4 + w] & m) return true;
    }
    return false;
  }

  static fromGroup(group: THREE.Object3D, base: number, yMax: number): SolidMap {
    const it = SolidMap.build(group, base, yMax);
    for (;;) { const r = it.next(); if (r.done) return r.value; }
  }

  /** fromGroup in slices: yields every few hundred triangles so the caller can stop at its frame budget. */
  static *build(group: THREE.Object3D, base: number, yMax: number): Generator<void, SolidMap, void> {
    const m = new SolidMap(base), top = Math.min(yMax, base + 12.8);
    const A = new THREE.Vector3(), B = new THREE.Vector3(), Cv = new THREE.Vector3(), N = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    const P = [A, B, Cv];
    group.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    group.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh && mesh.name !== "shadow" && mesh.name !== "shadow-far" && mesh.visible && mesh.geometry.attributes.position) meshes.push(mesh); });
    const I4 = new THREE.Matrix4();
    for (const mesh of meshes) {
      const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
      const ix = mesh.geometry.index, n = ix ? ix.count : pos.count, mw = mesh.matrixWorld, ident = mw.equals(I4);
      for (let t = 0; t + 2 < n; t += 3) {
        if (t % 600 === 597) yield;
        for (let k = 0; k < 3; k++) { const v = ix ? ix.getX(t + k) : t + k; P[k].fromBufferAttribute(pos, v); if (!ident) P[k].applyMatrix4(mw); }
        const ylo = Math.min(A.y, B.y, Cv.y), yhi = Math.max(A.y, B.y, Cv.y);
        if (yhi < base || ylo > top || yhi - ylo < 0.02) continue;
        e1.subVectors(B, A); e2.subVectors(Cv, A); N.crossVectors(e1, e2);
        const L = N.length(); if (L < 1e-8) continue;
        if (Math.abs(N.y) / L > 0.6) continue; // flat-ish: floors, treads, roofs, soffits
        // horizontal tangent of the plane; parametrise the triangle by s along it and y
        let hx = -N.z, hz = N.x; const hl = Math.hypot(hx, hz); hx /= hl; hz /= hl;
        const s = P.map((p) => p.x * hx + p.z * hz);
        const s0 = Math.min(s[0], s[1], s[2]), s1 = Math.max(s[0], s[1], s[2]);
        const ns = Math.max(1, Math.ceil((s1 - s0) / 0.08));
        for (let q = 0; q <= ns; q++) {
          const sq = s0 + ((s1 - s0) * q) / ns;
          // vertical extent of the triangle along s = sq (edges crossing it)
          let lo = Infinity, hi = -Infinity, xs = 0, zs = 0, nh = 0;
          for (let k = 0; k < 3; k++) {
            const a = P[k], b = P[(k + 1) % 3], sa = s[k], sb = s[(k + 1) % 3];
            if ((sq < Math.min(sa, sb) - 1e-6) || (sq > Math.max(sa, sb) + 1e-6)) continue;
            const f = Math.abs(sb - sa) < 1e-6 ? 0.5 : (sq - sa) / (sb - sa);
            const y = a.y + (b.y - a.y) * f; lo = Math.min(lo, y); hi = Math.max(hi, y);
            xs += a.x + (b.x - a.x) * f; zs += a.z + (b.z - a.z) * f; nh++;
            if (Math.abs(sb - sa) < 1e-6) { lo = Math.min(lo, a.y, b.y); hi = Math.max(hi, a.y, b.y); }
          }
          if (!nh || hi < base || lo > top) continue;
          m.mark(xs / nh, zs / nh, lo, hi);
        }
      }
    }
    return m;
  }
}
/** Inside one of the building's walkable through-passages (arch tunnels): its footprint walls are open there. */
function inPassage(b: { near: NearBuilding | null }, x: number, z: number, y: number): boolean {
  for (const p of b.near?.passages ?? []) {
    if (y < p.y0 || y > p.y1) continue;
    const co = Math.cos(p.rot ?? 0), si = Math.sin(p.rot ?? 0), rx = x - p.x, rz = z - p.z;
    if (Math.abs(rx * co + rz * si) <= (p.hx ?? 0) && Math.abs(-rx * si + rz * co) <= (p.hz ?? 0)) return true;
  }
  return false;
}
interface ArchSystem {
  resolveStyle(rec: BuildingRecord, authored?: Partial<BuildingStyle> | null): BuildingStyle;
  buildNear(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle, entrances?: { x: number; z: number; main?: boolean }[]): NearBuilding;
  buildFar(rec: BuildingRecord, roof: RoofMesh | null, style: BuildingStyle): THREE.BufferGeometry;
  farMaterial: THREE.Material;
  setLook(look: WorldLook): void;
  dispose(b: NearBuilding): void;
}
const archMods = import.meta.glob("./arch/index.ts");

export interface Door extends DoorInfo { b: Building }

export interface Building {
  rec: BuildingRecord;
  style: BuildingStyle | null;
  facts: PlaceFacts | null;
  cx: number; cz: number; radius: number;
  solid: boolean;
  walkTop: number | null; // bridges / underground roofs you can walk on
  near: NearBuilding | null;
  farCell: FarCell | null; farStart: number; farCount: number; // index range in the cell's merged geometry
  /** Far-LOD range hidden from its cell (a near building stands in for it). */
  farHidden: boolean;
  /** Shadow-only casters while near: the near meshes merged into one, and the far LOD (used while off screen). */
  shadow: { full: THREE.Mesh | null; proxy: THREE.Mesh | null; sphere: THREE.Sphere } | null;
  entrances: { x: number; z: number; main?: boolean }[];
  doors: Door[];
}

interface FarCell {
  mesh: THREE.Mesh; indexFull: Uint32Array; owners: Building[]; dirty: boolean;
  /** Uncompacted index (GPU copy, made on first use) for per-building far-LOD shadow stand-ins. */
  fullAttr: THREE.BufferAttribute | null;
}

const CELL = 320;
/** Buildings within this many metres of the player's footprint distance are built (with colliders) immediately. */
const TOUCH = 40;
/** Grid registration margin around a footprint's bounds (features proud of the walls must be found from outside). */
const PAD = 12;
/** Build a near building's mesh-derived solid map once the player is this close to its footprint. */
const SOLID_AT = 70;
/** Per-frame budget for solid-map slices (ms). */
const SOLID_MS = 4;
/** Near-detail streaming radii (metres beyond a footprint's bounding circle). */
const NEAR = { high: [150, 200], low: [120, 150] } as const;
const shadowOnlyMat = new THREE.MeshBasicMaterial({ colorWrite: false });
const _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4(), _sph = new THREE.Sphere();

/** Longest stretch of main-thread work between yields while loading. */
const SLICE_MS = 12;
/** Give the event loop a turn (input, the loading card's timers, a frame) without setTimeout's 4 ms clamp. */
export function yieldTask(): Promise<void> {
  const sch = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (sch?.yield) return sch.yield();
  return new Promise<void>((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
}

/**
 * Concatenate far-LOD geometries (identical layouts but for missing attributes, zero-filled) into one indexed
 * geometry; a lean replacement for mergeGeometries on the load path.
 */
function mergeFar(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const sizes = new Map<string, number>();
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index!.count; for (const [n, a] of Object.entries(g.attributes)) sizes.set(n, a.itemSize); }
  const out = new THREE.BufferGeometry();
  for (const [n, k] of sizes) {
    const arr = new Float32Array(nv * k);
    let vo = 0;
    for (const g of geos) { const a = g.attributes[n] as THREE.BufferAttribute | undefined, c = g.attributes.position.count; if (a) arr.set((a.array as Float32Array).subarray(0, c * k), vo * k); vo += c; }
    out.setAttribute(n, new THREE.BufferAttribute(arr, k));
  }
  const idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const g of geos) { const a = g.index!.array, c = g.index!.count; for (let i = 0; i < c; i++) idx[io + i] = a[i] + vo; io += c; vo += g.attributes.position.count; }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/** Nearest point of a ring to (x,z): distance, unit direction from the ring toward (x,z), and whether inside. */
function ringNearest(r: [number, number][], x: number, z: number) {
  let best = Infinity, bx = 0, bz = 0;
  for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
    const ax = r[j][0], az = r[j][1], dx = r[k][0] - ax, dz = r[k][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const cx = ax + t * dx, cz = az + t * dz, d = (cx - x) ** 2 + (cz - z) ** 2;
    if (d < best) { best = d; bx = cx; bz = cz; }
  }
  const d = Math.sqrt(best);
  return { d, nx: d > 1e-6 ? (x - bx) / d : 0, nz: d > 1e-6 ? (z - bz) / d : 0, inside: pointInRing(x, z, r) };
}

export function pointInRing(x: number, z: number, r: [number, number][]) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export class Buildings {
  group = new THREE.Group();
  list: Building[] = [];
  byFac = new Map<string, Building[]>();
  arch: ArchSystem | null = null;
  private grid = new Map<string, number[]>();
  private readonly G = 24;
  private pos: Float32Array | null = null;
  private idx: Uint32Array | null = null;
  private queue: Building[] = [];
  private scanT = 0;
  private fallbackMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  private cells: FarCell[] = [];
  private nearList: Building[] = [];
  private nearIn: number; private nearOut: number;
  nearCount = 0;
  private lastScan = { x: 1e9, z: 1e9 };

  constructor(private terrain: Terrain, private renderer: THREE.WebGLRenderer, private quality: "high" | "low") {
    [this.nearIn, this.nearOut] = NEAR[quality];
  }

  async load(base = "/campus", onProgress?: (label: string, frac?: number) => void) {
    onProgress?.("Surveying buildings");
    const j = async <T>(u: string): Promise<T | null> => { try { const r = await fetch(u); return r.ok && (r.headers.get("content-type") ?? "").includes("json") ? ((await r.json()) as T) : null; } catch { return null; } };
    const bin = async (u: string) => { try { const r = await fetch(u); return r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? await r.arrayBuffer() : null; } catch { return null; } };
    const [v2, styles, places, props] = await Promise.all([
      j<BuildingsFile>(`${base}/buildings2.json`), j<Record<string, BuildingStyle>>(`${base}/styles.json`),
      j<Record<string, PlaceFacts>>(`${base}/places.json`), j<{ entrances?: { x: number; z: number; fac?: string; main?: boolean }[] }>(`${base}/props.json`),
    ]);
    let recs: BuildingRecord[];
    if (v2?.buildings?.length) {
      recs = v2.buildings;
      const pack = await j<{ origins: [number, number, number][] }>(`${base}/pack.json`);
      const [p16, i16] = pack ? await Promise.all([bin(`${base}/shells.pos16.bin`), bin(`${base}/shells.idx16.bin`)]) : [null, null];
      if (pack && p16 && i16 && pack.origins.length === recs.length) {
        // packed: int16 centimetres relative to a per-building integer origin; uint16 local indices
        const q = new Int16Array(p16), pos = new Float32Array(q.length);
        recs.forEach((r, k) => {
          const o = pack.origins[k], v0 = r.roof?.v0 ?? 0, vn = r.roof?.vn ?? 0;
          for (let v = v0 * 3, e = (v0 + vn) * 3; v < e; v += 3) { pos[v] = o[0] + q[v] / 100; pos[v + 1] = o[1] + q[v + 1] / 100; pos[v + 2] = o[2] + q[v + 2] / 100; }
        });
        this.pos = pos; this.idx = Uint32Array.from(new Uint16Array(i16));
      } else {
        const [p, i] = await Promise.all([bin(`${base}/shells.pos.bin`), bin(`${base}/shells.idx.bin`)]);
        if (p && i) { this.pos = new Float32Array(p); this.idx = new Uint32Array(i); }
      }
    } else {
      const v1 = await j<{ buildings: any[] }>(`${base}/buildings.json`);
      recs = (v1?.buildings ?? []).map((b) => this.adaptV1(b));
    }
    const mod = Object.values(archMods)[0];
    if (mod) {
      try {
        onProgress?.("Raising the stonework");
        const m = (await mod()) as { createArch: (o: { renderer: THREE.WebGLRenderer; quality: "high" | "low"; ground?: (x: number, z: number) => number }) => Promise<ArchSystem> };
        this.arch = await m.createArch({ renderer: this.renderer, quality: this.quality, ground: (x, z) => this.terrain.heightAt(x, z) });
      } catch (e) { console.warn("arch system failed to start; using fallback boxes", e); }
    }
    for (const rec of recs) {
      if (!rec.ring || rec.ring.length < 3) continue;
      let cx = 0, cz = 0; for (const p of rec.ring) { cx += p[0]; cz += p[1]; }
      cx /= rec.ring.length; cz /= rec.ring.length;
      let radius = 0; for (const p of rec.ring) radius = Math.max(radius, Math.hypot(p[0] - cx, p[1] - cz));
      const authored = rec.fac ? styles?.[rec.fac] ?? null : null;
      let style: BuildingStyle | null = authored;
      if (this.arch) { try { style = this.arch.resolveStyle(rec, authored); } catch (e) { console.warn("resolveStyle", rec.id, e); } }
      const walk = rec.kind === "bridge" ? rec.deck ?? null : rec.kind === "underground" ? rec.top : null;
      const b: Building = {
        rec, style, facts: rec.fac ? places?.[rec.fac] ?? null : null, cx, cz, radius,
        solid: rec.kind !== "bridge" && rec.kind !== "underground", walkTop: walk,
        near: null, farCell: null, farStart: 0, farCount: 0, farHidden: false, shadow: null, entrances: [], doors: [],
      };
      this.list.push(b);
      if (rec.fac) { const a = this.byFac.get(rec.fac) ?? []; a.push(b); this.byFac.set(rec.fac, a); }
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of rec.ring) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
      // padded: porticos, steps and their colliders stand up to ~12 m proud of the footprint
      for (let gx = Math.floor((minX - PAD) / this.G); gx <= Math.floor((maxX + PAD) / this.G); gx++)
        for (let gz = Math.floor((minZ - PAD) / this.G); gz <= Math.floor((maxZ + PAD) / this.G); gz++) {
          const k = gx + "," + gz; let c = this.grid.get(k); if (!c) this.grid.set(k, (c = [])); c.push(this.list.length - 1);
        }
    }
    for (const e of props?.entrances ?? []) {
      const cands = e.fac ? this.byFac.get(String(e.fac)) : undefined;
      let best: Building | null = null, bd = 40;
      for (const b of cands ?? this.near2d(e.x, e.z)) { const d = Math.hypot(b.cx - e.x, b.cz - e.z) - b.radius; if (d < bd) { bd = d; best = b; } }
      best?.entrances.push({ x: e.x, z: e.z, main: e.main });
    }
    onProgress?.("Roofing", 0);
    await this.buildFar((f) => onProgress?.("Roofing", f));
  }

  private adaptV1(b: any): BuildingRecord {
    const kind = b.kind === "Bridge" ? "bridge" : b.kind === "Outline" ? "outline" : "cu";
    const base = b.base ?? this.terrain.heightAt(b.ring[0][0], b.ring[0][1]);
    const h = Math.max(3, b.h ?? 10);
    const top = base + h;
    return {
      id: "cu" + b.id + (b.part ? "." + b.part : ""), fac: b.code ?? undefined, name: b.name ?? null, kind,
      ring: b.ring, holes: b.holes, grade: b.ring.map((p: number[]) => this.terrain.heightAt(p[0], p[1])), base, h, top, eave: top,
      rim: b.ring.map((p: number[]) => [p[0], p[1], top] as [number, number, number]),
      roof: { form: "flat", pitch: 0, color: "#6b6e73", v0: 0, vn: 0, i0: 0, in: 0 }, deck: b.deck,
    };
  }

  roofOf(rec: BuildingRecord): RoofMesh | null {
    const r = rec.roof;
    if (!this.pos || !this.idx || !r || !r.vn || !r.in) return null;
    return { positions: this.pos.subarray(r.v0 * 3, (r.v0 + r.vn) * 3), indices: this.idx.subarray(r.i0, r.i0 + r.in) };
  }

  /** Near builds still queued (QA: wait until everything around a spot is built). */
  get pendingNear() { return this.queue.length; }
  /** Buildings registered in the grid cell of (x,z) (QA). */
  around(x: number, z: number): Building[] { return this.near2d(x, z); }
  inPassage(b: Building, x: number, z: number, y: number) { return inPassage(b, x, z, y); }

  private near2d(x: number, z: number): Building[] {
    return (this.grid.get(Math.floor(x / this.G) + "," + Math.floor(z / this.G)) ?? []).map((i) => this.list[i]);
  }

  // ── far LOD: one merged mesh per cell ──
  /**
   * Built in ~12 ms slices that yield to the event loop (the loading card keeps animating and typing stays live),
   * cells nearest the spawn / attract view first, reporting the fraction of buildings done.
   */
  private async buildFar(onProgress?: (frac: number) => void) {
    const cells = new Map<string, Building[]>();
    for (const b of this.list) {
      const k = Math.floor(b.cx / CELL) + "," + Math.floor(b.cz / CELL);
      let a = cells.get(k); if (!a) cells.set(k, (a = [])); a.push(b);
    }
    const fx = this.byFac.get("2010T")?.[0] ?? this.byFac.get("2013")?.[0], ox = fx?.cx ?? 0, oz = fx?.cz ?? 0;
    const dist = (bs: Building[]) => Math.min(...bs.map((b) => Math.hypot(b.cx - ox, b.cz - oz)));
    const order = [...cells.values()].sort((a, c) => dist(a) - dist(c));
    const total = this.list.length || 1;
    let done = 0, t0 = performance.now();
    const slice = async () => { if (performance.now() - t0 > SLICE_MS) { onProgress?.(done / total); await yieldTask(); t0 = performance.now(); } };
    for (const bs of order) {
      const geos: THREE.BufferGeometry[] = [];
      const owners: Building[] = [];
      for (const b of bs) {
        done++;
        if (b.rec.kind === "bridge") continue; // drawn by Bridges
        let g: THREE.BufferGeometry | null = null;
        try { g = this.arch && b.style ? this.arch.buildFar(b.rec, this.roofOf(b.rec), b.style) : this.fallbackGeo(b); }
        catch (e) { console.warn("buildFar", b.rec.id, e); g = this.fallbackGeo(b); }
        if (g && g.attributes.position?.count) {
          if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
          geos.push(g); owners.push(b);
        }
        await slice();
      }
      if (!geos.length) continue;
      const merged = mergeFar(geos);
      const mesh = new THREE.Mesh(merged, this.arch ? this.arch.farMaterial : this.fallbackMat);
      // On low the shadow box (±80 m) lies inside the near radius: far shells there are replaced by near buildings,
      // which cast their own shadows. High (±150 m box) keeps far shells casting for the box corners.
      mesh.castShadow = this.quality === "high"; mesh.receiveShadow = true;
      merged.computeBoundingSphere();
      const cell: FarCell = { mesh, indexFull: (merged.index!.array as Uint32Array).slice(), owners, dirty: false, fullAttr: null };
      let off = 0;
      geos.forEach((g, i) => { const b = owners[i]; b.farCell = cell; b.farStart = off; b.farCount = g.index!.count; off += g.index!.count; g.dispose(); });
      // a near build may already have claimed one of these buildings while the far LOD was still arriving
      for (const b of owners) if (b.near) { b.farHidden = true; cell.dirty = true; }
      this.cells.push(cell);
      this.group.add(mesh);
      await slice();
    }
    onProgress?.(1);
  }

  private setFarVisible(b: Building, vis: boolean) {
    const c = b.farCell; if (!c || b.farHidden === !vis) return;
    b.farHidden = !vis; c.dirty = true;
  }

  /** Compact each changed far cell's index to its visible buildings (hidden ones cost no triangles at all). */
  private flushFar() {
    for (const c of this.cells) {
      if (!c.dirty) continue;
      c.dirty = false;
      const g = c.mesh.geometry, arr = g.index!.array as Uint32Array;
      let n = 0;
      for (const b of c.owners) if (!b.farHidden) { arr.set(c.indexFull.subarray(b.farStart, b.farStart + b.farCount), n); n += b.farCount; }
      g.setDrawRange(0, n);
      g.index!.needsUpdate = true;
      c.mesh.visible = n > 0;
    }
  }

  /** Shadow-only stand-ins for a building that just became near (see Building.shadow). */
  private makeShadow(b: Building) {
    const near = b.near!;
    const meshes: THREE.Mesh[] = [];
    near.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    const sphere = new THREE.Sphere(); let first = true;
    let nv = 0, ni = 0;
    for (const m of meshes) {
      const g = m.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (first) { sphere.copy(g.boundingSphere!); first = false; } else sphere.union(g.boundingSphere!);
    }
    let full: THREE.Mesh | null = null;
    if (nv) {
      // one draw for the whole building in the shadow pass instead of one per material
      const pos = new Float32Array(nv * 3), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      for (const m of meshes) {
        m.castShadow = false;
        const g = m.geometry, p = g.attributes.position as THREE.BufferAttribute, n = p.count;
        pos.set((p.array as Float32Array).subarray(0, n * 3), vo * 3);
        if (g.index) { const a = g.index.array; for (let i = 0; i < g.index.count; i++) idx[io + i] = a[i] + vo; io += g.index.count; }
        else { for (let i = 0; i < n; i++) idx[io + i] = vo + i; io += n; }
        vo += n;
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      sg.setIndex(new THREE.BufferAttribute(idx, 1));
      sg.boundingSphere = sphere.clone();
      full = new THREE.Mesh(sg, shadowOnlyMat);
      full.layers.set(SHADOW_LAYER); full.castShadow = true; full.receiveShadow = false; full.name = "shadow";
      full.matrixAutoUpdate = false;
      near.group.add(full);
    }
    // far LOD stand-in, cached for the building's lifetime: shares the far cell's vertices and full index
    let proxy = b.shadow?.proxy ?? null;
    const c = b.farCell;
    if (!proxy && c && b.farCount) {
      const cg = c.mesh.geometry;
      c.fullAttr ??= new THREE.BufferAttribute(c.indexFull, 1);
      const pg = new THREE.BufferGeometry();
      for (const k of Object.keys(cg.attributes)) pg.setAttribute(k, cg.attributes[k]);
      pg.setIndex(c.fullAttr);
      pg.setDrawRange(b.farStart, b.farCount);
      const P = cg.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3(), box = new THREE.Box3();
      for (let i = b.farStart; i < b.farStart + b.farCount; i++) box.expandByPoint(v.fromBufferAttribute(P, c.indexFull[i]));
      pg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      proxy = new THREE.Mesh(pg, c.mesh.material);
      proxy.layers.set(SHADOW_LAYER); proxy.castShadow = true; proxy.receiveShadow = false; proxy.name = "shadow-far";
      proxy.matrixAutoUpdate = false;
    }
    if (proxy) { proxy.visible = false; this.group.add(proxy); }
    b.shadow = { full, proxy, sphere };
  }

  /**
   * Per frame, before rendering: near buildings the camera can't see only matter for the shadows they throw, so
   * they cast with their far LOD (same silhouette, a fraction of the triangles); visible ones cast in full detail.
   */
  cullShadows(camera: THREE.Camera) {
    camera.updateMatrixWorld();
    _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const b of this.nearList) {
      const s = b.shadow; if (!s) continue;
      _sph.copy(s.sphere); _sph.radius += 12; // margin: the camera may still move a little before this frame renders
      const seen = !s.proxy || _frustum.intersectsSphere(_sph);
      if (s.full) s.full.visible = seen;
      if (s.proxy) s.proxy.visible = !seen;
    }
  }

  /** Plain shell used only if the architecture system is unavailable. */
  private fallbackGeo(b: Building): THREE.BufferGeometry {
    const rec = b.rec, P: number[] = [], C: number[] = [];
    const wall = new THREE.Color(b.style?.wall.color ?? "#a09a8c"), roofC = new THREE.Color(b.style?.roof.color ?? rec.roof.color ?? "#5d6168");
    const push = (x: number, y: number, z: number, c: THREE.Color) => { P.push(x, y, z); C.push(c.r, c.g, c.b); };
    const rim = rec.rim, n = rim.length;
    if (rec.kind !== "bridge" && rec.kind !== "underground")
      for (let i = 0; i < n; i++) {
        const a = rim[i], c = rim[(i + 1) % n];
        const ga = this.terrain.heightAt(a[0], a[1]) - 2, gc = this.terrain.heightAt(c[0], c[1]) - 2;
        push(a[0], ga, a[1], wall); push(c[0], gc, c[1], wall); push(c[0], c[2], c[1], wall);
        push(a[0], ga, a[1], wall); push(c[0], c[2], c[1], wall); push(a[0], a[2], a[1], wall);
      }
    const roof = this.roofOf(rec);
    if (roof) for (let i = 0; i < roof.indices.length; i++) { const v = roof.indices[i] * 3; push(roof.positions[v], roof.positions[v + 1], roof.positions[v + 2], roofC); }
    else {
      const tris = THREE.ShapeUtils.triangulateShape(rec.ring.map((p) => new THREE.Vector2(p[0], p[1])), (rec.holes ?? []).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1]))));
      const all = [...rec.ring, ...(rec.holes ?? []).flat()];
      const y = rec.kind === "bridge" ? rec.deck ?? rec.top : rec.top;
      for (const t of tris) for (const k of [t[0], t[2], t[1]]) push(all[k][0], y, all[k][1], roofC);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3));
    g.computeVertexNormals();
    return g;
  }

  setLook(look: WorldLook) { try { this.arch?.setLook(look); } catch (e) { console.warn(e); } }

  /** Stream near-detail buildings around the player. */
  update(px: number, pz: number, dt: number) {
    if (!this.arch) return;
    if (Math.hypot(px - this.lastScan.x, pz - this.lastScan.z) > 15) this.scanT = 0; // moved fast / teleported: rescan now
    if ((this.scanT -= dt) <= 0) {
      this.lastScan.x = px; this.lastScan.z = pz;
      this.scanT = 0.4;
      for (const b of this.list) {
        if (!b.style || b.rec.kind === "bridge") continue;
        const d = Math.hypot(b.cx - px, b.cz - pz) - b.radius;
        if (!b.near && d < this.nearIn && !this.queue.includes(b)) this.queue.push(b);
        else if (b.near && d > this.nearOut) this.dropNear(b);
      }
      this.queue.sort((a, c) => Math.hypot(a.cx - px, a.cz - pz) - a.radius - (Math.hypot(c.cx - px, c.cz - pz) - c.radius));
    }
    // Collision must not depend on LOD: whatever the player could reach this second is built now, whatever the budget
    // (a teleport or a 16 m/s sprint must never meet a building without its feature colliders and walkable steps).
    if (this.queue.length) this.queue.sort((a, c) => Math.hypot(a.cx - px, a.cz - pz) - a.radius - (Math.hypot(c.cx - px, c.cz - pz) - c.radius));
    const t0 = performance.now();
    while (this.queue.length && (performance.now() - t0 < 10 || Math.hypot(this.queue[0].cx - px, this.queue[0].cz - pz) - this.queue[0].radius < TOUCH)) {
      const b = this.queue.shift()!;
      if (b.near) continue;
      if (Math.hypot(b.cx - px, b.cz - pz) - b.radius > this.nearOut) continue;
      try {
        b.near = this.arch.buildNear(b.rec, this.roofOf(b.rec), b.style!, b.entrances);
        b.near.surfaces = prepSurfaces(b.near.surfaces, (x, z) => this.terrain.heightAt(x, z),
          (x, z) => this.near2d(x, z).some((q) => q !== b && q.solid && q.rec.top > b.rec.base + 2 && pointInRing(x, z, q.rec.ring)));
        b.near.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        b.doors = b.near.doors.map((d) => ({ ...d, b }));
        this.makeShadow(b);
        this.group.add(b.near.group);
        this.setFarVisible(b, false);
        this.nearList.push(b);
        this.nearCount++;
      } catch (e) { console.warn("buildNear failed", b.rec.id, b.rec.name, e); b.style = null; }
    }
    // the mesh-derived solid map (~30 ms for a big hall): built in ≤ SOLID_MS slices per frame, nearest first, once
    // within reach (collide() finishes one at once if the player arrives before it is done)
    const ts = performance.now();
    while (performance.now() - ts < SOLID_MS) {
      let best: Building | null = null, bd = SOLID_AT;
      for (const b of this.nearList) if (b.near && b.near.solid === undefined) { const d = Math.hypot(b.cx - px, b.cz - pz) - b.radius; if (d < bd) { bd = d; best = b; } }
      if (!best) break;
      this.stepSolid(best, ts + SOLID_MS);
    }
    this.flushFar();
  }

  private dropNear(b: Building) {
    if (!b.near) return;
    this.group.remove(b.near.group);
    if (b.shadow?.proxy) this.group.remove(b.shadow.proxy);
    if (b.shadow) b.shadow.full = null;
    try { this.arch?.dispose(b.near); } catch { /* ignore */ }
    b.near = null; b.doors = [];
    this.nearList.splice(this.nearList.indexOf(b), 1);
    this.setFarVisible(b, true);
    this.nearCount--;
  }

  /** Advance b's solid-map build until `until` (performance.now() ms; Infinity = finish now). Sets near.solid when done. */
  private stepSolid(b: Building, until: number) {
    const n = b.near; if (!n || n.solid !== undefined) return;
    if (!b.solid) { n.solid = null; return; }
    let job = this.solidJobs.get(n);
    try {
      if (!job) {
        const g = b.rec.grade?.length ? Math.min(...b.rec.grade) : b.rec.base;
        this.solidJobs.set(n, (job = SolidMap.build(n.group, Math.min(g, b.rec.base) - 1, b.rec.top)));
      }
      for (;;) {
        const r = job.next();
        if (r.done) { n.solid = r.value; this.solidJobs.delete(n); return; }
        if (performance.now() > until) return;
      }
    } catch (e) { console.warn("solid map", b.rec.id, e); n.solid = null; this.solidJobs.delete(n); }
  }
  private solidJobs = new WeakMap<NearBuilding, Generator<void, SolidMap, void>>();
  /** Finish every pending solid map within R of (x,z) now (QA bots, teleports). */
  finishSolids(x: number, z: number, R = SOLID_AT) {
    for (const b of this.nearList) if (b.near && b.near.solid === undefined && Math.hypot(b.cx - x, b.cz - z) - b.radius < R) this.stepSolid(b, Infinity);
  }

  /** Highest stair tread / landing / platform top under (x,z) the feet at currentY can step onto, or -Infinity. */
  surfaceAt(x: number, z: number, currentY: number): number {
    let y = -Infinity;
    if (!COLLIDE.surfaces) return y;
    for (const b of this.near2d(x, z)) for (const s of b.near?.surfaces ?? []) {
      const [lx, lz] = local(s, x, z);
      if (Math.abs(lx) > s.hx || Math.abs(lz) > s.hz) continue;
      const t = surfTop(s, lz);
      if (t > y && t <= currentY + (s.climb ?? STEP) + 1e-3) y = t;
    }
    return y;
  }

  // ── queries ──
  /** Highest walkable deck (bridge / underground roof) under (x,z) reachable from currentY, or -Infinity. */
  deckAt(x: number, z: number, currentY: number): number {
    let y = -Infinity;
    for (const b of this.near2d(x, z)) {
      // half-buried blocks (garages, substations, plazas over basements) whose roof is a step above the feet: walk on it
      const top = b.walkTop ?? (b.solid && b.rec.top <= currentY + STEP ? b.rec.top : null);
      if (top === null) continue;
      if (top > y && top < currentY + (b.walkTop !== null ? 1.3 : STEP + 1e-3) && pointInRing(x, z, b.rec.ring)) y = top;
    }
    return y;
  }

  collide(pos: THREE.Vector3, radius: number) {
    // features the architecture places outside footprints (columns, steps, towers) — only near buildings have them,
    // and every building the player can touch is near (see TOUCH)
    for (const b of this.near2d(pos.x, pos.z)) {
      const n = b.near; if (!n) continue;
      for (const c of n.colliders ?? []) {
        if (pos.y + BODY < c.y0 || pos.y > c.y1 - 0.25) continue;
        if (c.r !== undefined) {
          const dx = pos.x - c.x, dz = pos.z - c.z, d = Math.hypot(dx, dz), R = c.r + radius;
          if (d < R && d > 1e-5) { pos.x = c.x + (dx / d) * R; pos.z = c.z + (dz / d) * R; }
        } else if (c.hx !== undefined && c.hz !== undefined) pushOutBox(pos, radius, c as Required<Collider>);
      }
      // stair blocks, landings, platforms: walls where their top is more than a step above the feet
      if (COLLIDE.surfaces) for (const s of n.surfaces ?? []) {
        if (s.y0 > pos.y + BODY) continue;
        const [, lz] = local(s, pos.x, pos.z);
        const top = surfTop(s, Math.max(-s.hz, Math.min(s.hz, lz))), cl = s.climb ?? STEP;
        if (top <= pos.y + cl + 1e-3) continue;
        // the next tread or two only meet the feet (a 0.31 m tread holds a 0.32 m-radius body); taller blocks — a
        // landing's cheek, a platform — meet the whole body
        pushOutBox(pos, top <= pos.y + 2 * cl + 1e-3 ? FOOT : radius, s, true);
      }
      if (n.solid === undefined && Math.hypot(pos.x - b.cx, pos.z - b.cz) < b.radius + 8) this.stepSolid(b, Infinity); // arrived before its slices finished
      if (n.solid && COLLIDE.solid) this.collideSolid(b, n, pos, radius);
    }
    for (let iter = 0; iter < 2; iter++) for (const b of this.near2d(pos.x, pos.z)) {
      if (!b.solid || pos.y > b.rec.top - 0.3 || Math.hypot(pos.x - b.cx, pos.z - b.cz) > b.radius + radius + 0.5) continue;
      if (inPassage(b, pos.x, pos.z, pos.y + 0.5)) continue; // walking through an arch passage (side walls are colliders)
      const r = b.rec.ring;
      let best = Infinity, bx = 0, bz = 0;
      for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
        const ax = r[j][0], az = r[j][1], dx = r[k][0] - ax, dz = r[k][1] - az;
        const t = Math.max(0, Math.min(1, ((pos.x - ax) * dx + (pos.z - az) * dz) / (dx * dx + dz * dz || 1)));
        const cx = ax + t * dx, cz = az + t * dz, d = (cx - pos.x) ** 2 + (cz - pos.z) ** 2;
        if (d < best) { best = d; bx = cx; bz = cz; }
      }
      const d = Math.sqrt(best), inside = pointInRing(pos.x, pos.z, r);
      if (inside) { const nx = (bx - pos.x) / (d || 1), nz = (bz - pos.z) / (d || 1); pos.x = bx + nx * radius; pos.z = bz + nz * radius; }
      else if (d < radius) { const nx = (pos.x - bx) / (d || 1), nz = (pos.z - bz) / (d || 1); pos.x = bx + nx * radius; pos.z = bz + nz * radius; }
    }
  }

  /** Push out of the rendered geometry's solid columns that overlap the body band [feet + STEP, head]. */
  private collideSolid(b: Building, n: NearBuilding, pos: THREE.Vector3, radius: number) {
    const m = n.solid!, C = SolidMap.C, R = radius;
    if (pos.x < m.minX - R - C || pos.x > m.maxX + R + C || pos.z < m.minZ - R - C || pos.z > m.maxZ + R + C) return;
    // stair blocks / platforms around the body: their own faces (below their tops) are walls of the surface system
    const near: Surface[] = [];
    for (const s of n.surfaces ?? []) {
      const [lx, lz] = local(s, pos.x, pos.z);
      if (Math.abs(lx) < s.hx + R + 0.4 && Math.abs(lz) < s.hz + R + 0.4) near.push(s);
    }
    const ya = pos.y + STEP, yb = pos.y + BODY;
    for (let pass = 0; pass < 2; pass++) {
      const i0 = Math.floor((pos.x - R) / C), i1 = Math.floor((pos.x + R) / C), j0 = Math.floor((pos.z - R) / C), j1 = Math.floor((pos.z + R) / C);
      let moved = false;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const c = m.cellAt(i, j); if (c === undefined) continue;
        const cx = m.sx[c] / m.sn[c], cz = m.sz[c] / m.sn[c];
        let lo = ya;
        for (const s of near) { const [lx, lz] = local(s, cx, cz); if (Math.abs(lx) <= s.hx + 0.12 && Math.abs(lz) <= s.hz + 0.12) lo = Math.max(lo, Math.max(s.y, s.y2 ?? s.y) + 0.12); }
        if (!m.hits(c, lo, yb)) continue;
        const dx = pos.x - cx, dz = pos.z - cz, d = Math.hypot(dx, dz);
        if (d >= R) continue;
        let ux = d < 1e-5 ? 1 : dx / d, uz = d < 1e-5 ? 0 : dz / d;
        // Geometry proud of the footprint wall (an overhang, a bay's underside, a sill) with less than a body's room
        // under it: pushing away from it would shove the body into the wall, which the footprint pushes straight
        // back. Leave along the wall's outward normal instead, until clear of this cell.
        if (b.solid) {
          const w = ringNearest(b.rec.ring, pos.x + ux * (R - d), pos.z + uz * (R - d));
          if (w.inside || w.d < R) {
            const o = ringNearest(b.rec.ring, pos.x, pos.z), nx = o.inside ? -o.nx : o.nx, nz = o.inside ? -o.nz : o.nz;
            const bb = dx * nx + dz * nz, cc = d * d - R * R, t = -bb + Math.sqrt(Math.max(0, bb * bb - cc));
            pos.x += nx * t; pos.z += nz * t; moved = true; continue;
          }
        }
        pos.x = cx + ux * R; pos.z = cz + uz * R; moved = true;
      }
      if (!moved) break;
    }
  }

  /** First solid building the 2D segment hits (for camera clipping); returns param t in (0,1] or 1 if clear. */
  segmentHit(ax: number, az: number, bx: number, bz: number, y: number): number {
    let tMin = 1;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (this.G * 0.5)));
    const seen = new Set<Building>();
    for (let s = 0; s <= steps; s++) {
      const x = ax + ((bx - ax) * s) / steps, z = az + ((bz - az) * s) / steps;
      for (const b of this.near2d(x, z)) {
        if (seen.has(b) || !b.solid || y > b.rec.top) continue; seen.add(b);
        const r = b.rec.ring;
        for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
          const cx = r[j][0], cz = r[j][1], dx = r[k][0] - cx, dz = r[k][1] - cz;
          const ex = bx - ax, ez = bz - az, den = ex * dz - ez * dx;
          if (Math.abs(den) < 1e-9) continue;
          const t = ((cx - ax) * dz - (cz - az) * dx) / den, u = ((cx - ax) * ez - (cz - az) * ex) / den;
          if (t > 0 && t < tMin && u >= 0 && u <= 1 && !inPassage(b, ax + (bx - ax) * t, az + (bz - az) * t, y)) tMin = t;
        }
      }
    }
    return tMin;
  }

  /** Building whose footprint is nearest to (x,z), within maxDist of its outline. */
  nearest(x: number, z: number, maxDist = 35): Building | null {
    let best: Building | null = null, bd = maxDist;
    for (const b of this.list) {
      if (!b.rec.name || b.rec.kind === "outline" || b.rec.kind === "osm") continue;
      const d0 = Math.hypot(b.cx - x, b.cz - z) - b.radius;
      if (d0 > bd) continue;
      let d = Infinity; const r = b.rec.ring;
      if (pointInRing(x, z, r)) d = 0;
      else for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
        const ax = r[j][0], az = r[j][1], dx = r[k][0] - ax, dz = r[k][1] - az;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        d = Math.min(d, Math.hypot(ax + t * dx - x, az + t * dz - z));
      }
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  /** Nearest usable door within reach. */
  doorNear(x: number, z: number, reach = 2.6): Door | null {
    let best: Door | null = null, bd = reach;
    for (const b of this.near2d(x, z)) for (const d of b.doors) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; best = d; } }
    return best;
  }

  find(name: string): Building | undefined {
    const n = name.toLowerCase();
    return this.list.find((b) => (b.facts?.name ?? b.rec.name ?? "").toLowerCase().includes(n));
  }
}
