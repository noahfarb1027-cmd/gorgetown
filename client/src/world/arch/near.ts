/** Facade extraction, storey/bay layout, wall emission with real openings, doors. */
import type { BuildingRecord, BuildingStyle, RoofMesh, WindowSpec } from "../types";
import type { MeshBuilder } from "./builder";
import { angDiff, bearingOf, clamp, compassOf, hash01, hslOf, lin, mulRGB, ringArea, sideBearing, type RGB } from "./util";
import { archKindOf, glazing, outline, revealOf, spandrels, surround, type KitCtx, type Outline } from "./windows";
import { column, pediment, steps } from "./features/parts";
import { RoofField, type Barrel } from "./roof";
import type { TowerPlan } from "./features/mass";
import { emitPassage, setEmitPanelHook } from "./features/passage";
import { emitVoidLining } from "./features/void";
import { realGround, surfBox } from "./surfaces";
import { zoneAt, type ZoneFins } from "./features/zone";

export interface DoorInfo { x: number; y: number; z: number; nx: number; nz: number; main: boolean; width: number }
/**
 * Solid geometry the generator builds (mostly outside the footprint ring) for player collision. World coords.
 * Circle when `r` is set; otherwise an oriented box of half-extents hx (along (cos rot, sin rot) in x,z) and hz
 * (along (-sin rot, cos rot)). Vertical extent y0..y1.
 */
export interface Collider { x: number; z: number; r?: number; hx?: number; hz?: number; rot?: number; y0: number; y1: number }

/** Circle collider at local (u, d) of the MeshBuilder's current frame. */
export function colCircle(c: Ctx, u: number, d: number, r: number, y0: number, y1: number) {
  if (c.far) return;
  c.colliders.push({ x: c.mb.wx(u, d), z: c.mb.wz(u, d), r, y0, y1 });
}
/** Box collider spanning local u0..u1, d0..d1 of the current frame. */
export function colBox(c: Ctx, u0: number, u1: number, d0: number, d1: number, y0: number, y1: number) {
  if (c.far || u1 - u0 < 0.02 || d1 - d0 < 0.02) return;
  const { mb } = c, um = (u0 + u1) / 2, dm = (d0 + d1) / 2;
  c.colliders.push({ x: mb.wx(um, dm), z: mb.wz(um, dm), hx: (u1 - u0) / 2, hz: (d1 - d0) / 2, rot: Math.atan2(mb.tz, mb.tx), y0, y1 });
}
export interface DoorPlan { u: number; main: boolean; type: NonNullable<BuildingStyle["entrance"]>["type"]; w: number; h: number; thr: number; a: number; b: number; bays: number[]; covered: boolean;
  /** Through-passage mouth (features/passage.ts): tunnel length, whether this is the entry mouth, far mouth floor. */
  pass?: { len: number; first: boolean; thrB: number };
  /** Void mouth (features/void.ts): no wall between y0..y1; `inner` doors stand in the wall below the void. */
  hole?: { y0: number; y1: number; len: number; first: boolean; inner: DoorPlan[] } }

export interface Facade {
  i: number;
  ax: number; az: number; tx: number; tz: number; nx: number; nz: number; len: number;
  /** [u, y, …] wall top and grade polylines. */
  top: number[]; grd: number[]; lo: number[];
  minTop: number; maxTop: number; maxG: number; minG: number;
  bearing: number; side: "N" | "E" | "S" | "W";
  /** Perimeter distance at u = 0 (continuous wall UVs). */
  u0: number;
  s: number; bays: number[];
  blank: boolean;
  wallB: string; wallC: RGB; wallMat: string;
  win: WindowSpec;
  doors: DoorPlan[];
  /** u-ranges features must keep clear (doors, porticos). */
  keep: [number, number][];
  /** Interior angle type at the start/end corner: true when convex (outside corner). */
  cvx0: boolean; cvx1: boolean;
  /** Interior facade extracted from vertical roof-mesh faces / courtyard wall. */
  interior: boolean; hole: boolean;
  /** Mansard over this wall (features/mansard.ts): the measured top it slopes up to, its height and top inset. */
  mans?: { top: number[]; h: number; inset: number };
  /** Fins from a zone (features/zone.ts): overrides the building's `fins` feature on this wall; null = none here. */
  fins?: ZoneFins | null;
}

export interface Ctx {
  mb: MeshBuilder; rec: BuildingRecord; style: BuildingStyle; fac: Facade[]; ifac: Facade[]; roofSkip: Uint8Array | null; kit: KitCtx;
  /** Tower feature index → placement snapped to the LiDAR spike. */
  towerPlans?: Map<number, TowerPlan>;
  /** Dome feature index → LiDAR-fitted dome (features/mass.ts planDomes). */
  domePlans?: Map<number, import("./features/mass").DomePlan>;
  /** Barrel-vault roof plan (extras). */
  barrel?: Barrel | null;
  /** Tall plinth = a ground storey in a different material (stucco over brick, Cor-Ten over concrete). */
  gs?: { top: number; bk: string; col: RGB } | null;
  /** The measured roof mesh (LiDAR shell), when there is one. */
  roof?: RoofMesh | null;
  /** Non-vertical roof surface lookup (orients vertical roof-mesh faces). */
  roofField?: RoofField | null;
  /** Roof triangles dropped into a low block (features/lowblock.ts): 1-based block index per triangle, and colours. */
  roofLow?: Uint8Array | null;
  roofLowTint?: (string | undefined)[];
  f0: number; rowY: number[]; n: number; fh: number;
  wallB: string; wallC: RGB; trimC: RGB; accentC: RGB; roofC: RGB; roofB: string;
  seed: number; lite: boolean; low: boolean; far: boolean;
  cx: number; cz: number; eave: number; doors: DoorInfo[]; perim: number; area: number;
  colliders: Collider[];
  /** Walkable through-passage boxes (world OBBs like Collider): footprint walls do not collide inside them. */
  passages: Collider[];
}

export const evalPoly = (p: number[] | number, u: number): number => {
  if (typeof p === "number") return p;
  const n = p.length / 2;
  if (u <= p[0]) return p[1];
  for (let i = 1; i < n; i++) if (u <= p[i * 2]) { const a = p[i * 2 - 2], d = p[i * 2] - a; return d < 1e-6 ? p[i * 2 + 1] : p[i * 2 - 1] + ((p[i * 2 + 1] - p[i * 2 - 1]) * (u - a)) / d; }
  return p[n * 2 - 1];
};
export const minPoly = (p: number[], u0: number, u1: number): number => {
  let m = Math.min(evalPoly(p, u0), evalPoly(p, u1));
  for (let i = 0; i < p.length; i += 2) if (p[i] > u0 && p[i] < u1) m = Math.min(m, p[i + 1]);
  return m;
};
export const maxPoly = (p: number[], u0: number, u1: number): number => {
  let m = Math.max(evalPoly(p, u0), evalPoly(p, u1));
  for (let i = 0; i < p.length; i += 2) if (p[i] > u0 && p[i] < u1) m = Math.max(m, p[i + 1]);
  return m;
};

/** Trapezoid strip between two height profiles (numbers or polylines) over [u0, u1]. */
export function strip(mb: MeshBuilder, bk: string, u0: number, u1: number, lo: number[] | number, hi: number[] | number, d = 0) {
  if (u1 - u0 < 1e-4) return;
  const us = [u0];
  for (const p of [lo, hi]) if (typeof p !== "number") for (let i = 0; i < p.length; i += 2) if (p[i] > u0 + 1e-4 && p[i] < u1 - 1e-4) us.push(p[i]);
  us.push(u1);
  us.sort((a, b) => a - b);
  const b = mb.bucket(bk);
  for (let i = 0; i < us.length - 1; i++) {
    const a = us[i], c = us[i + 1];
    if (c - a < 1e-5) continue;
    const ha = evalPoly(hi, a + 1e-4), hc = evalPoly(hi, c - 1e-4), la = Math.min(evalPoly(lo, a + 1e-4), ha), lc = Math.min(evalPoly(lo, c - 1e-4), hc);
    if (ha - la < 2e-3 && hc - lc < 2e-3) continue;
    mb.q(b, a, la, d, c, lc, d, c, hc, d, a, ha, d);
  }
}

interface Node { x: number; z: number; yIn: number; yOut: number; g: number }

/**
 * Bottom of a footprint wall (u, y polyline): 0.7 m below the measured grade at the ring's vertices, and — where the
 * real terrain (surfaces.realGround) dips lower between them (a facade along a slope or the gorge floor) — down into
 * it every ~2 m, so a wall never stands on air.
 */
function wallFoot(ax: number, az: number, tx: number, tz: number, len: number, grd: number[]): number[] {
  const G = realGround();
  if (!G || len < 3) return grd.map((v, k) => (k & 1 ? v - 0.7 : v));
  const out: number[] = [], n = Math.max(1, Math.ceil(len / 2));
  for (let i = 0; i <= n; i++) {
    const u = (len * i) / n;
    out.push(u, Math.min(evalPoly(grd, u) - 0.7, G(ax + tx * u, az + tz * u) - 0.4));
  }
  return out;
}

function ringFacades(rec: BuildingRecord, style: BuildingStyle, rimIn: number[][], ring: number[][] | null, grade: number[] | null, hole: boolean, out: Facade[], perim0: number): number {
  // collapse vertical steps (same x,z, different y) into nodes
  let nodes: Node[] = [];
  for (const p of rimIn) {
    const q = nodes[nodes.length - 1];
    if (q && Math.hypot(p[0] - q.x, p[1] - q.z) < 0.03) q.yOut = p[2];
    else nodes.push({ x: p[0], z: p[1], yIn: p[2], yOut: p[2], g: NaN });
  }
  if (nodes.length > 3) { const a = nodes[0], b = nodes[nodes.length - 1]; if (Math.hypot(a.x - b.x, a.z - b.z) < 0.03) { a.yIn = b.yIn; nodes.pop(); } }
  const n = nodes.length;
  if (n < 3) return perim0;
  let ptr = 0, matched = 0;
  if (ring && grade) for (let k = 0; k < ring.length; k++) for (let s = 0; s < n; s++) {
    const i = (ptr + s) % n;
    if (Math.abs(nodes[i].x - ring[k][0]) < 0.04 && Math.abs(nodes[i].z - ring[k][1]) < 0.04) { nodes[i].g = grade[k] ?? rec.base; ptr = i + 1; matched++; break; }
  }
  const gdef = hole ? Math.max(...(rec.grade?.length ? rec.grade : [rec.base])) : rec.base;
  if (!matched) for (const q of nodes) q.g = gdef;
  else for (let i = 0; i < n; i++) if (Number.isNaN(nodes[i].g)) {
    let a = i, da = 0, b = i, db = 0;
    while (Number.isNaN(nodes[a].g)) { const p = (a + n - 1) % n; da += Math.hypot(nodes[a].x - nodes[p].x, nodes[a].z - nodes[p].z); a = p; }
    while (Number.isNaN(nodes[b].g)) { const p = (b + 1) % n; db += Math.hypot(nodes[b].x - nodes[p].x, nodes[b].z - nodes[p].z); b = p; }
    nodes[i].g = nodes[a].g + ((nodes[b].g - nodes[a].g) * da) / (da + db || 1);
  }
  // outer rings must be counter-clockwise seen from above (negative area in x,z); holes the opposite
  const area = ringArea(nodes.map((q) => [q.x, q.z]));
  if (hole ? area < 0 : area > 0) { nodes = nodes.reverse(); for (const q of nodes) { const t = q.yIn; q.yIn = q.yOut; q.yOut = t; } }
  const dir = (i: number): [number, number] => { const a = nodes[i % n], b = nodes[(i + 1) % n], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
  const COS = Math.cos((11 * Math.PI) / 180);
  let start = 0;
  for (let i = 0; i < n; i++) { const p = dir((i + n - 1) % n), q = dir(i); if (p[0] * q[0] + p[1] * q[1] < COS) { start = i; break; } }
  let i = start, guard = 0, perim = perim0;
  const wallC = lin(style.wall.color);
  const first = out.length;
  while (guard++ < n + 2) {
    const d0 = dir(i);
    let e = i + 1;
    while (e - start < n) { const d = dir(e), p = dir(e - 1); if (d[0] * d0[0] + d[1] * d0[1] < COS || d[0] * p[0] + d[1] * p[1] < COS) break; e++; }
    const a = nodes[i % n], b = nodes[e % n];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > 0.03) {
      const tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
      const top: number[] = [], grd: number[] = [];
      let lu = 0;
      for (let j = i; j <= e; j++) {
        const q = nodes[j % n];
        let u = j === i ? 0 : j === e ? len : clamp((q.x - a.x) * tx + (q.z - a.z) * tz, lu, len);
        lu = u;
        if (j > i) top.push(u, q.yIn);
        if (j < e && (j === i || Math.abs(q.yOut - q.yIn) > 0.02)) top.push(u, q.yOut);
        grd.push(u, Math.min(q.g, Math.min(q.yIn, q.yOut) - 0.3));
      }
      const nx = -tz, nz = tx, bearing = bearingOf(nx, nz), side = compassOf(bearing);
      const ov = style.sides?.[side], zn = zoneAt(style, a.x, a.z, tx, tz, len);
      const wall = zn?.wall ?? ov?.wall ?? style.wall;
      const ys = top.filter((_, k) => k & 1), gs = grd.filter((_, k) => k & 1);
      out.push({
        i: out.length, ax: a.x, az: a.z, tx, tz, nx, nz, len, top, grd, lo: wallFoot(a.x, a.z, tx, tz, len, grd),
        minTop: Math.min(...ys), maxTop: Math.max(...ys), maxG: Math.max(...gs), minG: Math.min(...gs), bearing, side, u0: perim,
        s: 0, bays: [], blank: zn?.blank ?? !!ov?.blank, wallB: "w:" + wall.material, wallC: zn?.wall || ov?.wall ? lin(wall.color) : wallC, wallMat: wall.material,
        win: { ...style.windows, ...(ov?.windows ?? {}), ...(zn?.windows ?? {}) }, doors: [], keep: [], cvx0: true, cvx1: true, interior: false, hole,
        ...(zn && zn.fins !== undefined ? { fins: zn.fins } : {}),
      });
      perim += len;
    }
    if (e - start >= n) break;
    i = e;
  }
  for (let k = first; k < out.length; k++) {
    const F = out[k], N = out[k + 1 < out.length ? k + 1 : first];
    const convex = N.tx * F.nx + N.tz * F.nz < 0;
    F.cvx1 = convex; N.cvx0 = convex;
  }
  return perim;
}

export function buildFacades(rec: BuildingRecord, style: BuildingStyle): Facade[] {
  const out: Facade[] = [];
  const rim: number[][] = rec.rim && rec.rim.length >= 3 ? rec.rim : rec.ring.map((p) => [p[0], p[1], rec.eave ?? rec.base + rec.h]);
  let perim = ringFacades(rec, style, rim, rec.ring, rec.grade, false, out, 0);
  const holes = rec.holeRims ?? (rec.holes ?? []).map((h) => h.map((p) => [p[0], p[1], rec.eave ?? rec.base + rec.h]));
  for (const h of holes) if (h.length >= 3) perim = ringFacades(rec, style, h, null, null, true, out, perim);
  return out;
}

/**
 * Vertical faces inside the roof mesh (a tower rising from a podium, clerestories, stepped blocks) become facades of
 * their own so they get storeys and windows. Returns the triangles consumed (by index/3) in `skip`.
 */
export function interiorFacades(c: Ctx, roof: RoofMesh | null, skip: Uint8Array): Facade[] {
  const out: Facade[] = [];
  if (!roof) return out;
  const P = roof.positions, I = roof.indices, style = c.style;
  const field = (c.roofField ??= new RoofField(roof));
  interface Cl { nx: number; nz: number; d: number; tris: number[] }
  const cls = new Map<string, Cl>();
  for (let t = 0; t < I.length; t += 3) {
    if (skip[t / 3]) continue;
    const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3;
    let nx = (P[b + 1] - P[a + 1]) * (P[d + 2] - P[a + 2]) - (P[b + 2] - P[a + 2]) * (P[d + 1] - P[a + 1]);
    const ny = (P[b + 2] - P[a + 2]) * (P[d] - P[a]) - (P[b] - P[a]) * (P[d + 2] - P[a + 2]);
    let nz = (P[b] - P[a]) * (P[d + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[d] - P[a]);
    const l = Math.hypot(nx, ny, nz), hl = Math.hypot(nx, nz);
    if (l < 1e-9 || Math.abs(ny) / l > 0.12 || hl < 1e-9) continue;
    nx /= hl; nz /= hl;
    // triangle winding of vertical faces is arbitrary: point the normal to the lower (outer) side
    if (field.side((P[a] + P[b] + P[d]) / 3, (P[a + 2] + P[b + 2] + P[d + 2]) / 3, nx, nz) < 0) { nx = -nx; nz = -nz; }
    const off = P[a] * nx + P[a + 2] * nz;
    const key = Math.round((Math.atan2(nx, nz) * 180) / Math.PI / 2) + ":" + Math.round(off / 0.25);
    let cl = cls.get(key);
    if (!cl) cls.set(key, (cl = { nx, nz, d: off, tris: [] }));
    cl.tris.push(t);
  }
  // merge near-coplanar clusters (LiDAR TIN walls wobble by a few degrees / decimetres) so a slab's side is one facade
  const list = [...cls.values()].sort((p, q) => q.tris.length - p.tris.length);
  const merged: Cl[] = [];
  for (const cl of list) {
    const m = merged.find((q) => q.nx * cl.nx + q.nz * cl.nz > 0.9962 && Math.abs(q.d - (cl.nx * q.nx + cl.nz * q.nz) * cl.d) < 0.9);
    if (m) m.tris.push(...cl.tris); else merged.push(cl);
  }
  const wallC = lin(style.wall.color);
  for (const cl of merged) {
    if (cl.tris.length < 2) continue;
    const tx = cl.nz, tz = -cl.nx;
    const us: number[] = [];
    const tri = cl.tris.map((t) => { const v = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3].map((k) => [P[k] * tx + P[k + 2] * tz, P[k + 1]]); for (const q of v) us.push(q[0]); return v; });
    us.sort((a, b) => a - b);
    const bp: number[] = [];
    for (const u of us) if (!bp.length || u - bp[bp.length - 1] > 0.05) bp.push(u);
    if (bp.length < 2 || bp[bp.length - 1] - bp[0] < 2.5) continue;
    const ext = (u: number): [number, number] => {
      let lo = 1e9, hi = -1e9;
      for (const v of tri) for (let e = 0; e < 3; e++) {
        const p = v[e], q = v[(e + 1) % 3];
        if ((p[0] - u) * (q[0] - u) > 0 || Math.abs(q[0] - p[0]) < 1e-6) { if (Math.abs(p[0] - u) < 1e-6) { lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); } continue; }
        const y = p[1] + ((q[1] - p[1]) * (u - p[0])) / (q[0] - p[0]);
        lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      return [lo, hi];
    };
    // intervals → runs
    let run: { a: number; top: number[]; grd: number[]; maxH: number } | null = null;
    const flush = (end: number) => {
      if (!run) return;
      const len = end - run.a;
      const ax = cl.nx * cl.d + tx * run.a, az = cl.nz * cl.d + tz * run.a;
      const rt = Math.max(...run.top.filter((_, k) => k & 1));
      // duplicate of an outer wall that liftRim already raised to this height → drop (and hide its triangles)
      const dup = c.fac.some((F) => {
        if (F.nx * cl.nx + F.nz * cl.nz < 0.97) return false;
        if (Math.abs((ax - F.ax) * F.nx + (az - F.az) * F.nz) > 1.2) return false;
        const u0 = (ax - F.ax) * F.tx + (az - F.az) * F.tz, u1 = u0 + len * (tx * F.tx + tz * F.tz);
        const a = Math.max(0, Math.min(u0, u1)), b = Math.min(F.len, Math.max(u0, u1));
        if (b - a < 0.6 * len) return false;
        return minPoly(F.top, a, b) > rt - 1.0;
      });
      if (dup) {
        const a0 = run.a;
        cl.tris.forEach((t, k) => { const v = tri[k], cu = (v[0][0] + v[1][0] + v[2][0]) / 3; if (cu > a0 && cu < end) skip[t / 3] = 1; });
      } else if (len >= 2.5 && run.maxH >= 2.6) {
        const bearing = bearingOf(cl.nx, cl.nz), side = compassOf(bearing), ov = style.sides?.[side], zn = zoneAt(style, ax, az, tx, tz, len, true), wall = zn?.wall ?? ov?.wall ?? style.wall;
        const ys = run.top.filter((_, k) => k & 1), gs = run.grd.filter((_, k) => k & 1);
        out.push({
          i: -1, ax, az, tx, tz, nx: cl.nx, nz: cl.nz, len, top: run.top, grd: run.grd, lo: run.grd.map((v, k) => (k & 1 ? v - 0.02 : v)),
          minTop: Math.min(...ys), maxTop: Math.max(...ys), maxG: Math.max(...gs), minG: Math.min(...gs), bearing, side, u0: run.a,
          s: 0, bays: [], blank: zn?.blank ?? !!ov?.blank, wallB: "w:" + wall.material, wallC: zn?.wall || ov?.wall ? lin(wall.color) : wallC, wallMat: wall.material,
          win: { ...style.windows, ...(ov?.windows ?? {}), ...(zn?.windows ?? {}) }, doors: [], keep: [], cvx0: true, cvx1: true, interior: true, hole: false,
          ...(zn && zn.fins !== undefined ? { fins: zn.fins } : {}),
        });
        const a0 = run.a;
        cl.tris.forEach((t, k) => { const v = tri[k], cu = (v[0][0] + v[1][0] + v[2][0]) / 3; if (cu > a0 && cu < end) skip[t / 3] = 1; });
      }
      run = null;
    };
    // per-interval wall extents; short gaps between wall pieces (TIN seams) are bridged by interpolation
    const iv: { ok: boolean; la: number; ha: number; lb: number; hb: number }[] = [];
    for (let k = 0; k < bp.length - 1; k++) {
      const [la, ha] = ext(bp[k] + 1e-3), [lb, hb] = ext(bp[k + 1] - 1e-3);
      iv.push({ ok: !(ha - la < 0.3 && hb - lb < 0.3 || ha < la || hb < lb), la, ha, lb, hb });
    }
    for (let k = 0; k < iv.length; k++) {
      if (iv[k].ok) continue;
      let e = k;
      while (e < iv.length && !iv[e].ok) e++;
      if (k > 0 && e < iv.length && bp[e] - bp[k] < 2.2) {
        const P0 = iv[k - 1], P1 = iv[e];
        for (let j = k; j < e; j++) {
          const t0 = (bp[j] - bp[k]) / (bp[e] - bp[k]), t1 = (bp[j + 1] - bp[k]) / (bp[e] - bp[k]);
          iv[j] = { ok: true, la: P0.lb + (P1.la - P0.lb) * t0, ha: P0.hb + (P1.ha - P0.hb) * t0, lb: P0.lb + (P1.la - P0.lb) * t1, hb: P0.hb + (P1.ha - P0.hb) * t1 };
        }
      }
      k = e;
    }
    for (let k = 0; k < bp.length - 1; k++) {
      const a = bp[k], b = bp[k + 1];
      const { la, ha, lb, hb } = iv[k];
      if (!iv[k].ok) { flush(a); continue; }
      if (!run) run = { a, top: [], grd: [], maxH: 0 };
      const r: { a: number; top: number[]; grd: number[]; maxH: number } = run;
      r.top.push(a - r.a, ha, b - r.a, hb); r.grd.push(a - r.a, la, b - r.a, lb);
      r.maxH = Math.max(r.maxH, ha - la, hb - lb);
    }
    flush(bp[bp.length - 1]);
  }
  return out;
}


/**
 * A rectangular upper block standing on a podium (Uris Hall on its platform): LiDAR gives its walls as a ragged
 * fringe of vertical roof-mesh pieces. When the highest substantial roof level fills its oriented bounding box,
 * replace that fringe with four clean walls on the box. Pushes facades into `out`, marks consumed triangles in `skip`.
 */
export function upperBlock(c: Ctx, roof: RoofMesh, skip: Uint8Array, out: Facade[]) {
  const P = roof.positions, I = roof.indices;
  let ax = 1, az = 0, bl = 0;
  for (const F of c.fac) if (F.len > bl) { bl = F.len; ax = F.tx; az = F.tz; }
  // area per 1 m level bin of near-horizontal triangles
  const bins = new Map<number, { a: number; tris: number[] }>();
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz);
    if (l < 1e-9 || Math.abs(ny) / l < 0.97) continue;
    const k = Math.round((P[a + 1] + P[b + 1] + P[d + 1]) / 3);
    let e = bins.get(k);
    if (!e) bins.set(k, (e = { a: 0, tris: [] }));
    e.a += Math.abs(ny) / 2; e.tris.push(t);
  }
  const levels = [...bins.entries()].sort((p, q) => q[0] - p[0]);
  let lvl = NaN, tris: number[] = [], area = 0;
  for (const [k, e] of levels) {
    const nb = bins.get(k - 1), na = bins.get(k + 1);
    const A = e.a + (nb?.a ?? 0) * 0.999 + (na?.a ?? 0) * 0;
    if (A > Math.max(250, c.area * 0.3)) { lvl = k; tris = [...e.tris, ...(nb?.tris ?? [])]; area = A; break; }
  }
  if (!Number.isFinite(lvl) || lvl < c.eave + 5) return;
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, top = 0;
  for (const t of tris) for (let j = 0; j < 3; j++) {
    const p = I[t + j] * 3, u = P[p] * ax + P[p + 2] * az, v = -P[p] * az + P[p + 2] * ax;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); top = Math.max(top, P[p + 1]);
  }
  const boxA = (u1 - u0) * (v1 - v0);
  if (boxA < 200 || area / boxA < 0.82 || boxA > c.area * 0.97) return;
  // podium height just outside the box
  const field = c.roofField!;
  const pts = [[u0, v0], [u0, v1], [u1, v1], [u1, v0]].map(([u, v]) => [u * ax - v * az, u * az + v * ax]);
  // consume vertical triangles within the box band
  const cand: number[] = [];
  let vArea = 0;
  for (let t = 0; t < I.length; t += 3) {
    let inside = true, ymax = -1e9, ymin = 1e9;
    for (let j = 0; j < 3; j++) {
      const p = I[t + j] * 3, u = P[p] * ax + P[p + 2] * az, v = -P[p] * az + P[p + 2] * ax;
      if (u < u0 - 2.5 || u > u1 + 2.5 || v < v0 - 2.5 || v > v1 + 2.5) inside = false;
      ymax = Math.max(ymax, P[p + 1]); ymin = Math.min(ymin, P[p + 1]);
    }
    if (!inside) continue;
    const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3;
    const ny = (P[b + 2] - P[a + 2]) * (P[d] - P[a]) - (P[b] - P[a]) * (P[d + 2] - P[a + 2]);
    const l = Math.hypot((P[b + 1] - P[a + 1]) * (P[d + 2] - P[a + 2]) - (P[b + 2] - P[a + 2]) * (P[d + 1] - P[a + 1]), ny, (P[b] - P[a]) * (P[d + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[d] - P[a]));
    const nearEdge = (() => { for (let j = 0; j < 3; j++) { const p = I[t + j] * 3, u = P[p] * ax + P[p + 2] * az, v = -P[p] * az + P[p + 2] * ax; if (Math.min(Math.abs(u - u0), Math.abs(u - u1), Math.abs(v - v0), Math.abs(v - v1)) > 3) return false; } return true; })();
    if (l > 1e-9 && Math.abs(ny) / l < 0.2 && nearEdge && ymax > lvl - 4) { cand.push(t); vArea += l / 2; }
  }
  // the box must really be walled by near-vertical faces (not a mansard / hip whose deck happens to be rectangular)
  if (vArea < 0.4 * 2 * (u1 - u0 + v1 - v0) * (lvl - c.eave)) return;
  for (const t of cand) skip[t / 3] = 1;
  const grade = pts.map(([x, z]) => {
    let g = -Infinity;
    for (const [dx, dz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) g = Math.max(g, field.at(x + dx * 3.5 * (Math.abs(ax) > 0.5 ? 1 : 1), z + dz * 3.5));
    return Number.isFinite(g) && g < lvl - 2 ? g : c.eave;
  });
  const rim = pts.map(([x, z]) => [x, z, top]);
  const first = out.length;
  ringFacades(c.rec, c.style, rim, pts, grade, false, out, 0);
  for (let k = first; k < out.length; k++) { const F = out[k]; F.interior = true; F.lo = F.grd.map((v, j) => (j & 1 ? v - 0.02 : v)); }
}

/** Storey lines + bay rhythm. */
export function layout(c: Ctx) {
  const { rec, style } = c;
  let gmax = -1e9;
  for (const F of c.fac) gmax = Math.max(gmax, F.maxG);
  gmax = Math.min(gmax, rec.base + 6);
  const plinth = style.plinth?.height ?? 0;
  c.f0 = gmax + Math.max(0.15, Math.min(plinth, 1.2) * 0.5);
  let H = c.eave - c.f0;
  // When the rim is only a podium and most of the wall area rises from the roof mesh (a slab on a base: Statler,
  // Olin, Uris Hall), lay the storeys out against the dominant wall top instead.
  {
    const ws: [number, number][] = [];
    let tot = 0;
    for (const F of [...c.fac, ...c.ifac]) { const a = F.len * Math.max(0, F.minTop - F.minG); if (a > 0) { ws.push([F.minTop, a]); tot += a; } }
    ws.sort((p, q) => q[0] - p[0]);
    let acc = 0, top = c.eave;
    for (const [t, a] of ws) { acc += a; if (acc >= tot * 0.4) { top = t; break; } }
    const fh0 = style.floorHeight ?? 3.6;
    if (top - c.eave > 2 * fh0) H = top - c.f0;
  }
  let fh = style.floorHeight ?? 3.6;
  let n = style.floors ?? Math.round(H / fh);
  const gh0 = style.groundFloorHeight ?? fh;
  if (H < 2.3) n = 0;
  else {
    n = Math.max(1, n);
    let k = (H - 0.25) / (gh0 + (n - 1) * fh);
    if (k < 0.84 || k > 1.3) { n = Math.max(1, Math.round((H - 0.25 - gh0) / fh) + 1); k = (H - 0.25) / (gh0 + (n - 1) * fh); }
    k = clamp(k, 0.6, 1.6);
    fh *= k;
    c.rowY = [c.f0];
    for (let i = 0; i < n; i++) c.rowY.push(c.rowY[i] + (i === 0 ? gh0 * k : fh));
  }
  if (n === 0) c.rowY = [c.f0];
  c.n = n; c.fh = fh;
  // tall plinth (≥ ~a storey): the ground storey is a different material
  const pl = style.plinth;
  if (pl && pl.height >= 2.3 && n >= 2) {
    const wm = style.wall.material, hc = hslOf(pl.color ?? "#8a8272");
    const pm = (pl as { material?: string }).material;
    let bk: string;
    if (pm) bk = "w:" + pm;
    else if (/stucco|shingle|clapboard/.test(wm)) bk = hc.s > 0.22 && (hc.h < 0.07 || hc.h > 0.93) ? "w:brick_red" : hc.l > 0.55 ? "w:limestone" : "w:bluestone_ashlar";
    else if (/corten|metal|glass|concrete/.test(wm)) bk = "w:concrete";
    else bk = "w:" + (wm.startsWith("brick") ? "limestone" : wm);
    c.gs = { top: gmax + pl.height, bk, col: lin(pl.color, "#8a8272") };
  }
  for (const F of c.fac) layoutFacade(c, F);
}

export function layoutFacade(c: Ctx, F: Facade) {
  const n = c.n;
  {
    const w = F.win;
    if (F.blank || w.type === "none" || n === 0) return;
    const g = Math.max(1, w.group ?? 1);
    let gw = w.type === "mullioned_group" ? g * w.w + (g - 1) * 0.13 : g * w.w + (g - 1) * 0.22;
    // a ribbon / curtain wall runs on along a wall broken into short segments (LiDAR jogs): it is not one opening of
    // width w, so a segment shorter than w still gets its strip
    if (w.type === "ribbon" || w.type === "curtain_wall") gw = Math.min(gw, Math.max(0.8, F.len - 1.2));
    const s = Math.max(w.spacing, gw + 0.4, 0.8);
    const margin = w.type === "curtain_wall" ? 0.25 : w.type === "ribbon" ? 0.5 : Math.min(0.9, Math.max(0.45, (s - gw) * 0.5));
    const avail = F.len - 2 * margin + (s - gw);
    let nb = Math.floor(avail / s + 0.08);
    if (nb < 1 && F.len >= gw + 0.9) nb = 1;
    if (nb < 1) return;
    // stretch the rhythm slightly so bays fill the wall evenly (never more than 18 %)
    const fit = clamp((F.len - 2 * margin + (s - gw)) / (nb * s), 1, 1.18);
    F.s = nb === 1 ? Math.min(s, F.len) : s * fit;
    for (let i = 0; i < nb; i++) F.bays.push(F.len / 2 + (i - (nb - 1) / 2) * F.s);
  }
}

export const rowBot = (c: Ctx, k: number) => (k <= 0 ? c.f0 + k * c.fh : k <= c.n ? c.rowY[k] : c.rowY[c.n] + (k - c.n) * c.fh);

export function rowSpec(c: Ctx, F: Facade, k: number): WindowSpec {
  const st = c.style;
  let w = F.win;
  if (k === 0 && st.groundWindows) w = { ...w, ...st.groundWindows };
  else if (k === c.n - 1 && c.n > 1 && st.topWindows) w = { ...w, ...st.topWindows };
  else if (k < 0) w = { ...w, type: w.type === "none" ? "none" : w.type === "curtain_wall" || w.type === "ribbon" ? w.type : "rect_casement", h: Math.min(w.h, 0.9), w: Math.min(w.w, 1.1), group: 1, sill: c.fh - 1.45, tracery: false, shutters: null, surround: w.surround === "none" ? "none" : "lintel_sill" };
  return w;
}

export interface Opening { uc: number; ys: number; o: Outline; spec: WindowSpec; me?: number }

export function openingsFor(c: Ctx, F: Facade, spec: WindowSpec, bays: number[], uA: number, uB: number, yb: number, yt: number): Opening[] {
  const t = spec.type;
  if (t === "none" || !bays.length) return [];
  const H = yt - yb, segs = c.lite ? 6 : 8;
  let sill = spec.sill ?? 0.9, h = spec.h;
  if (t === "curtain_wall") { sill = 0.32; h = H - 0.32 - 0.34; }
  if (sill + h > H - 0.18) { sill = Math.max(0.25, Math.min(sill, H - 0.2 - h)); h = Math.min(h, H - 0.18 - sill); }
  if (h < 0.45) return [];
  const out: Opening[] = [];
  if (t === "ribbon" || t === "curtain_wall") {
    const pad = t === "ribbon" ? 0.3 : 0;
    const uL = Math.max(uA + 0.2, bays[0] - F.s / 2 + pad), uR = Math.min(uB - 0.2, bays[bays.length - 1] + F.s / 2 - pad);
    if (uR - uL < 0.9) return [];
    out.push({ uc: (uL + uR) / 2, ys: yb + sill, o: outline("rect", uR - uL, h), spec, me: t === "ribbon" ? Math.max(1.1, Math.min(spec.w, 1.8)) : Math.max(0.7, Math.min(spec.spacing, spec.w, 2.4)) });
    return out;
  }
  let g = Math.max(1, spec.group ?? 1);
  let w = Math.min(spec.w, F.s - 0.3);
  const kind = archKindOf(t);
  if (t === "mullioned_group") {
    while (g > 1 && g * w + (g - 1) * 0.13 > F.s - 0.3) g--;
    const W = g * w + (g - 1) * 0.13;
    const o = outline("rect", W, h);
    for (const uc of bays) out.push({ uc, ys: yb + sill, o, spec: g === spec.group ? spec : { ...spec, group: g } });
    return out;
  }
  const gap = Math.max(0.2, 0.2 * w);
  while (g > 1 && g * w + (g - 1) * gap > F.s - 0.3) g--;
  if (w < 0.25) return [];
  const o = outline(kind, w, h, segs);
  // loose `stagger` (fraction of a bay): windows shift left / right on alternate storeys (Upson's checker rhythm)
  const stg = (spec as WindowSpec & { stagger?: number }).stagger;
  const sh = stg && yb > c.f0 + 0.5 ? (Math.round((yb - c.f0) / (c.fh || 3.5)) % 2 ? 1 : -1) * stg * F.s : 0;
  const half = (g * w + (g - 1) * gap) / 2 + 0.25;
  for (const uc0 of bays) {
    const uc = sh ? Math.max(uA + half, Math.min(uB - half, uc0 + sh)) : uc0;
    for (let i = 0; i < g; i++) out.push({ uc: uc + (i - (g - 1) / 2) * (w + gap), ys: yb + sill, o, spec });
  }
  return out;
}

function withFrame(c: Ctx, F: Facade, uc: number, y: number, fn: () => void) {
  const { mb } = c;
  const sv = mb.saveFrame(), ag = mb.aoGrade, at = mb.aoTop;
  mb.shift(uc, y, 0); mb.uvU += uc; mb.uvV += y;
  mb.aoGrade = null; mb.aoTop = null;
  mb.extra(Math.max(0.5, y - evalPoly(F.grd, uc) + 0.4), 20);
  fn();
  mb.restoreFrame(sv); mb.aoGrade = ag; mb.aoTop = at;
}

function emitOpenings(c: Ctx, F: Facade, ops: Opening[], uA: number, uB: number, yb: number, yt: number) {
  const { mb } = c, W = mb.bucket(F.wallB);
  mb.color(F.wallC);
  if (!ops.length) { mb.rect(W, uA, yb, uB, yt, 0); return; }
  const ys = ops[0].ys, yh = ys + ops[0].o.h;
  mb.rect(W, uA, yb, uB, ys, 0);
  mb.rect(W, uA, yh, uB, yt, 0);
  let ue = uA;
  for (const op of ops) { const l = op.uc - op.o.w / 2; if (l - ue > 1e-3) mb.rect(W, ue, ys, l, yh, 0); ue = op.uc + op.o.w / 2; }
  if (uB - ue > 1e-3) mb.rect(W, ue, ys, uB, yh, 0);
  c.kit.wallB = F.wallB; c.kit.wallC = F.wallC;
  for (const op of ops) withFrame(c, F, op.uc, ys, () => {
    mb.color(F.wallC);
    spandrels(mb, F.wallB, op.o);
    const rv = revealOf(op.spec, F.wallMat);
    const sur = op.spec.surround ?? "none";
    const storey = Math.round((yb - c.f0) / (c.fh || 3.5)) + 4;
    glazing(c.kit, op.o, op.spec, rv, { revealTrim: sur === "stone" || sur === "quoined" || sur === "hood_mold", mullionEvery: op.me, cells: { storey, perimU: F.u0 + op.uc - op.o.w / 2 } });
    const rnd = op.spec.jamb ? hash01(c.seed, Math.round((F.u0 + op.uc) * 10), storey) : undefined;
    if (op.spec.type !== "curtain_wall") surround(c.kit, op.o, op.spec, op.spec.type !== "punched_modern" && op.spec.type !== "slit" && op.spec.type !== "ribbon" || sur !== "none", rnd);
  });
}

/** Switch a facade between its own wall and the ground-storey (tall plinth) material. */
export function groundSkin(c: Ctx, F: Facade, on: boolean) {
  const G = c.gs, f = F as Facade & { _wb?: string; _wc?: RGB };
  if (!G || F.interior) return;
  if (f._wb === undefined) { f._wb = F.wallB; f._wc = F.wallC; }
  F.wallB = on ? G.bk : f._wb; F.wallC = on ? G.col : f._wc!;
}

function emitPanel(c: Ctx, F: Facade, uA: number, uB: number, bays: number[], k0: number, yStart?: number, split = true) {
  const { mb } = c;
  if (uB - uA < 1e-3) return;
  // (a step in the wall top exactly at the panel's edge belongs to the neighbour)
  const colTop = uB - uA > 0.01 ? minPoly(F.top, uA + 1e-3, uB - 1e-3) : minPoly(F.top, uA, uB);
  let y = yStart ?? rowBot(c, k0);
  // A notch in the measured wall top (a recessed entrance bay, a terrace step in the LiDAR rim) must not blank the
  // whole panel: split off the runs too low for a storey and lay the high runs out on their own.
  if (split && yStart === undefined && c.n > 0 && y + 1.9 > colTop && maxPoly(F.top, uA, uB) > y + 1.9 + 1) {
    const thr = y + 1.9, us = [uA];
    for (let i = 0; i < F.top.length; i += 2) if (F.top[i] > uA + 1e-3 && F.top[i] < uB - 1e-3 && F.top[i] !== us[us.length - 1]) us.push(F.top[i]);
    us.push(uB);
    const runs: [number, number, boolean][] = [];
    for (let i = 0; i < us.length - 1; i++) {
      const a = us[i], b = us[i + 1];
      if (b - a < 1e-3) continue;
      const lo = Math.min(evalPoly(F.top, a + 1e-4), evalPoly(F.top, b - 1e-4)) < thr;
      const r = runs[runs.length - 1];
      if (r && r[2] === lo) r[1] = b; else runs.push([a, b, lo]);
    }
    if (runs.some((r) => !r[2] && r[1] - r[0] > 2.5)) {
      for (const [a, b, lo] of runs) {
        if (lo || b - a <= 2.5) { mb.color(F.wallC); strip(mb, F.wallB, a, b, F.lo, F.top); continue; }
        emitPanel(c, F, a, b, bays.filter((q) => q > a + 0.8 && q < b - 0.8), k0, undefined, false);
      }
      return;
    }
  }
  const gsTop = c.gs && !F.interior ? c.gs.top : -1e9;
  groundSkin(c, F, y <= gsTop + 0.6);
  mb.color(F.wallC);
  if (yStart === undefined) {
    if (y > colTop - 0.05 || c.n === 0) { groundSkin(c, F, colTop <= gsTop + 0.6); mb.color(F.wallC); strip(mb, F.wallB, uA, uB, F.lo, F.top); groundSkin(c, F, false); return; }
    groundSkin(c, F, gsTop > -1e8); mb.color(F.wallC);
    strip(mb, F.wallB, uA, uB, F.lo, y);
  }
  for (let k = k0; k < c.n + 40; k++) {
    const yb = rowBot(c, k);
    if (yb + 1.9 > colTop) break;
    let yt = rowBot(c, k + 1);
    if (yt > colTop) yt = colTop;
    else if (rowBot(c, k + 1) + 1.9 > colTop && k >= c.n - 1 && colTop - yt < 0.9) yt = Math.min(colTop, yt);
    groundSkin(c, F, yt <= gsTop + 0.6);
    const spec = rowSpec(c, F, k);
    emitOpenings(c, F, F.blank ? [] : openingsFor(c, F, spec, bays, uA, uB, yb, yt), uA, uB, yb, yt);
    y = yt;
  }
  groundSkin(c, F, false);
  mb.color(F.wallC);
  strip(mb, F.wallB, uA, uB, y, F.top);
}

const DOOR_DIM: Record<DoorPlan["type"], [number, number]> = {
  gothic_arch: [2.0, 3.3], round_arch: [1.9, 3.1], portico: [1.7, 2.6], porch: [1.0, 2.15], modern_canopy: [1.9, 2.5], recessed_glass: [3.4, 2.7], double_door: [1.8, 2.4], storefront: [4.2, 2.8],
};

export function planDoors(c: Ctx, entrances?: { x: number; z: number; main?: boolean; w?: number }[]) {
  const { style } = c;
  const et = style.entrance?.type ?? "double_door";
  let list = (entrances ?? []).slice(0, 14);
  const fs = c.fac.filter((F) => !F.hole && F.len > 2.2 && F.minTop - F.maxG > 2.6);
  if (!fs.length) return;
  if (!list.length) {
    const want = style.entrance?.side !== undefined ? sideBearing(style.entrance.side) : null;
    let best = fs[0], bs = -1e9;
    for (const F of fs) { const sc = F.len * (want === null ? 1 : Math.max(0.05, Math.cos((angDiff(F.bearing, want) * Math.PI) / 180))) ; if (sc > bs) { bs = sc; best = F; } }
    list = [{ x: best.ax + best.tx * best.len / 2, z: best.az + best.tz * best.len / 2, main: true }];
  }
  if (!list.some((e) => e.main)) list[0] = { ...list[0], main: true };
  for (const e of list) {
    let best: Facade | null = null, bd = 14, bu = 0;
    for (const F of fs) {
      const u = clamp((e.x - F.ax) * F.tx + (e.z - F.az) * F.tz, 0, F.len);
      const d = Math.hypot(F.ax + F.tx * u - e.x, F.az + F.tz * u - e.z);
      if (d < bd) { bd = d; best = F; bu = u; }
    }
    if (!best) continue;
    const F = best, main = !!e.main;
    let type: DoorPlan["type"] = main ? et : et === "gothic_arch" || et === "round_arch" ? et : et === "recessed_glass" || et === "modern_canopy" || et === "storefront" ? "modern_canopy" : "double_door";
    if (c.far) type = "double_door";
    let [w, h] = DOOR_DIM[type];
    if (!main) { w = Math.min(w, type === "modern_canopy" ? 1.8 : 1.1); h = Math.min(h, 2.5); }
    // a sourced door width (data/entrance_fixes.json: e.g. Olin Hall's twin west doors, 3.9 m apart) is drawn
    // where the survey put it — no snapping to the window bays, which would merge the pair into one opening
    const fixed = typeof e.w === "number" && e.w > 0.7;
    if (fixed) w = Math.min(e.w!, w + 0.6);
    // snap to bay rhythm
    let u = clamp(bu, w / 2 + 0.4, F.len - w / 2 - 0.4);
    if (F.len < w + 0.8) continue;
    let a = u - w / 2 - (fixed ? 0.25 : 0.45), b = u + w / 2 + (fixed ? 0.25 : 0.45);
    const hit = fixed ? [] : F.bays.filter((q) => q + F.s / 2 > a + 0.3 && q - F.s / 2 < b - 0.3);
    if (hit.length) {
      if (hit.length === 1 && w + 0.5 <= F.s) u = hit[0];
      else if (hit.length > 1) u = (hit[0] + hit[hit.length - 1]) / 2;
      a = Math.min(u - w / 2 - 0.3, hit[0] - F.s / 2); b = Math.max(u + w / 2 + 0.3, hit[hit.length - 1] + F.s / 2);
    }
    a = Math.max(0, a); b = Math.min(F.len, b);
    if (F.doors.some((d) => a < d.b && b > d.a)) continue;
    const g = evalPoly(F.grd, u), diff = c.f0 - g;
    let thr = g + 0.04;
    if (diff > 0.1 && diff <= 2.1) thr = c.f0;
    else if (diff <= 0.1 && main && (style.entrance?.steps ?? 0) > 0) thr = g + Math.min(6, style.entrance!.steps!) * 0.16;
    const lim = Math.min(c.n >= 1 ? Math.max(rowBot(c, 1), thr + 2.3) : 1e9, minPoly(F.top, a, b)) - 0.2;
    if (thr + h > lim) h = lim - thr;
    if (h < 1.9) continue;
    const covered = main && !!style.features?.some((f) => (f.type === "portico" || f.type === "arcade" || f.type === "colonnade") && angDiff(sideBearing(f.side), F.bearing) < 50);
    F.doors.push({ u, main, type, w, h, thr, a, b, bays: hit, covered });
    F.keep.push([a - 0.2, b + 0.2]);
    c.doors.push({ x: F.ax + F.tx * u + F.nx * 0.15, y: thr, z: F.az + F.tz * u + F.nz * 0.15, nx: F.nx, nz: F.nz, main, width: w });
  }
}

/** A void mouth: the ordinary wall (with any doors) below the void floor, nothing in the void, storeys above it. */
function emitHole(c: Ctx, F: Facade, D: DoorPlan, k0: number) {
  const { mb } = c, H = D.hole!;
  if (H.y0 > minPoly(F.grd, D.a, D.b) + 0.05) {
    const Fb: Facade = { ...F, top: [0, H.y0, F.len, H.y0], minTop: H.y0, maxTop: H.y0 };
    emitRange(c, Fb, D.a, D.b, H.inner, k0);
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.uvU = F.u0;
  }
  const colTop = minPoly(F.top, D.a, D.b);
  let k = 0;
  while (k < c.n + 40 && rowBot(c, k) < H.y1 - 0.01) k++;
  const yk = rowBot(c, k);
  mb.color(F.wallC);
  if (c.n >= 1 && k <= c.n && yk + 1.9 < colTop) { strip(mb, F.wallB, D.a, D.b, H.y1, yk); emitPanel(c, F, D.a, D.b, D.bays, k, yk); }
  else strip(mb, F.wallB, D.a, D.b, H.y1, F.top);
  if (H.first) emitVoidLining(c, F, D);
}

function emitDoor(c: Ctx, F: Facade, D: DoorPlan, k0 = 0) {
  if (D.pass) { emitPassage(c, F, D); return; }
  if (D.hole) { emitHole(c, F, D, k0); return; }
  const { mb, style } = c, W = F.wallB;
  const colTop = minPoly(F.top, D.a, D.b);
  const y1 = c.n >= 1 ? Math.min(Math.max(rowBot(c, 1), D.thr + D.h + 0.2), colTop) : colTop;
  const arch = D.type === "gothic_arch" ? "pointed" : D.type === "round_arch" ? "round" : "rect";
  const o = outline(arch, D.w, D.h, c.lite ? 6 : 10);
  mb.color(F.wallC);
  strip(mb, W, D.a, D.b, F.lo, D.thr);
  const b = mb.bucket(W), l = D.u - D.w / 2, r = D.u + D.w / 2, yh = D.thr + D.h;
  mb.rect(b, D.a, D.thr, l, yh, 0); mb.rect(b, r, D.thr, D.b, yh, 0); mb.rect(b, D.a, yh, D.b, y1, 0);
  const g = evalPoly(F.grd, D.u);
  const stone = F.wallMat === "llenroc" || F.wallMat.includes("stone") || F.wallMat === "limestone" || F.wallMat === "marble";
  const doorC = lin(style.entrance?.color, "#4a3626");
  const glassy = D.type === "modern_canopy" || D.type === "recessed_glass" || D.type === "storefront";
  c.kit.wallB = F.wallB; c.kit.wallC = F.wallC;
  withFrame(c, F, D.u, D.thr, () => {
    const hw = D.w / 2, T = mb.bucket("trim"), P = mb.bucket("plain");
    mb.color(F.wallC);
    spandrels(mb, W, o);
    const rv = D.type === "recessed_glass" ? 1.1 : stone ? 0.42 : glassy ? 0.2 : 0.24;
    mb.color(stone || !glassy ? c.trimC : F.wallC, 0.9);
    mb.extrude(mb.bucket(stone || !glassy ? "trim" : W), o.pts, true, -rv, 0, true);
    if (glassy) {
      const spec: WindowSpec = { type: "rect_casement", w: D.w, h: D.h, spacing: D.w, frame: style.entrance?.color ?? style.windows.frame ?? "#555a5e", glass: style.windows.glass === "leaded" ? "dark" : style.windows.glass ?? "clear", surround: "none" };
      mb.shift(0, 0, -rv); glazing(c.kit, o, spec, 0, {}); mb.shift(0, 0, rv);
    } else {
      const top = Math.min(o.spring, D.h);
      mb.color(doorC);
      mb.rect(P, -hw, 0, hw, top, -rv);
      // panels + centre joint
      mb.color(doorC, 0.72);
      const leaves = D.w > 1.3 ? 2 : 1, lw = D.w / leaves;
      for (let i = 0; i < leaves; i++) {
        const u0 = -hw + i * lw + lw * 0.16, u1 = -hw + (i + 1) * lw - lw * 0.16;
        mb.rect(P, u0, top * 0.1, u1, top * 0.44, -rv + 0.012);
        mb.rect(P, u0, top * 0.52, u1, top * 0.9, -rv + 0.012);
      }
      mb.color(doorC, 0.35);
      if (leaves === 2) mb.rect(P, -0.012, 0, 0.012, top, -rv + 0.014);
      if (o.kind !== "rect") {
        // tympanum: fanlight (round) or boarded (gothic)
        const tp: number[] = [];
        for (let i = 2; i < o.pts.length / 2; i++) tp.push(o.pts[i * 2], o.pts[i * 2 + 1]);
        mb.color(doorC, 0.85);
        mb.fan(P, tp, -rv);
        mb.color(c.trimC);
        mb.box(T, -hw, hw, o.spring - 0.06, o.spring + 0.06, -rv, -rv + 0.08, 49);
      }
    }
    // surround
    mb.color(c.trimC);
    const path: number[] = [];
    for (let i = 1; i < o.pts.length / 2; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1]);
    path.push(o.pts[0], o.pts[1]);
    const bandW = D.type === "gothic_arch" || D.type === "round_arch" ? 0.34 : D.type === "double_door" ? 0.2 : D.type === "porch" || D.type === "portico" ? 0.14 : 0.08;
    const proud = bandW > 0.3 ? 0.07 : 0.035;
    {
      // offset path outward (open)
      const nP = path.length / 2, outer: number[] = [];
      for (let i = 0; i < nP; i++) {
        const p0 = Math.max(0, i - 1), p1 = Math.min(nP - 1, i + 1);
        const du = path[p1 * 2] - path[p0 * 2], dv = path[p1 * 2 + 1] - path[p0 * 2 + 1], L = Math.hypot(du, dv) || 1;
        const corner = o.kind === "rect" && (i === 1 || i === 2) ? 1.414 : 1;
        outer.push(path[i * 2] + (dv / L) * bandW * corner, path[i * 2 + 1] + (-du / L) * bandW * corner);
      }
      mb.band(T, path, outer, false, proud);
      mb.extrude(T, outer, false, 0, proud, false);
    }
    const lowG = g - D.thr;
    const sw = D.w + (D.main ? 1.4 : 0.6);
    const sb = stone || style.trim?.material === "limestone" || style.trim?.material === "concrete" ? "trim" : "trim";
    if (D.covered) return;
    if (D.type === "porch") {
      const pw = Math.min(F.len - 0.3, D.main ? Math.max(3.2, D.w + 2.4) : D.w + 1.2), pd = D.main ? 2.0 : 1.3, ph = Math.min(2.6, D.h + 0.35);
      const cu = clamp(0, -D.u + pw / 2 + 0.15, F.len - D.u - pw / 2 - 0.15);
      mb.color(c.trimC, 0.8);
      mb.box(P, cu - pw / 2, cu + pw / 2, lowG - 0.4, 0, 0, pd, 29); // deck
      surfBox(mb, cu - pw / 2, cu + pw / 2, 0, pd, 0, lowG - 0.4, undefined, 1.0); // walkable deck (surfaces.ts)
      porchPassage(c, cu - pw / 2, cu + pw / 2, pd, D.thr + lowG - 1, D.thr + ph);
      mb.color(c.trimC);
      const np = pw > 4.2 ? 3 : 2;
      for (let i = 0; i < np; i++) { const u = cu - pw / 2 + 0.1 + ((pw - 0.2) * i) / (np - 1); mb.box(P, u - 0.07, u + 0.07, 0, ph, pd - 0.2, pd - 0.06, 15); colBox(c, u - 0.1, u + 0.1, pd - 0.23, pd - 0.03, D.thr, D.thr + ph); }
      mb.box(P, cu - pw / 2, cu + pw / 2, ph, ph + 0.2, pd - 0.24, pd - 0.02, 63);
      // shed roof
      const R = mb.bucket(c.roofB);
      mb.color(c.roofC);
      mb.q(R, cu - pw / 2 - 0.15, ph + 0.2, pd + 0.2, cu + pw / 2 + 0.15, ph + 0.2, pd + 0.2, cu + pw / 2 + 0.15, ph + 0.75, 0, cu - pw / 2 - 0.15, ph + 0.75, 0);
      mb.color(c.trimC);
      for (const sg of [-1, 1]) { const u = cu + sg * (pw / 2 + 0.15); mb.t3(P, u, ph + 0.2, sg > 0 ? pd + 0.2 : 0, u, ph + 0.2, sg > 0 ? 0 : pd + 0.2, u, ph + 0.75, 0); }
      mb.q(P, cu - pw / 2 - 0.15, ph + 0.2, 0, cu + pw / 2 + 0.15, ph + 0.2, 0, cu + pw / 2 + 0.15, ph + 0.2, pd + 0.2, cu - pw / 2 - 0.15, ph + 0.2, pd + 0.2);
      mb.color(c.trimC, 0.85);
      steps(mb, "plain", -D.w / 2 - 0.3, D.w / 2 + 0.3, 0, lowG, pd, 0.0);
      return;
    }
    if (D.type === "portico") {
      const pw = D.w + 1.5, pd = 1.7, ph = D.h + 0.45, r = 0.15;
      mb.color(c.trimC);
      steps(mb, sb, -pw / 2 - 0.2, pw / 2 + 0.2, 0, lowG, 0, pd + 0.25);
      porchPassage(c, -pw / 2 - 0.2, pw / 2 + 0.2, pd + 0.25, D.thr + lowG - 1, D.thr + ph);
      for (const sg of [-1, 1]) { column(mb, "trim", sg * (pw / 2 - r * 1.4), pd - r * 1.4, 0, ph, r, "tuscan", c.lite ? 8 : 10); colCircle(c, sg * (pw / 2 - r * 1.4), pd - r * 1.4, r * 1.2, D.thr, D.thr + ph); mb.box(T, sg * (pw / 2 - r * 1.4) - r, sg * (pw / 2 - r * 1.4) + r, 0, ph, 0, 0.06, 13); }
      mb.box(T, -pw / 2, pw / 2, ph, ph + 0.4, 0, pd, 61);
      mb.box(T, -pw / 2 - 0.1, pw / 2 + 0.1, ph + 0.4, ph + 0.5, 0, pd + 0.1, 61);
      pediment(mb, "trim", -pw / 2 - 0.1, pw / 2 + 0.1, ph + 0.5, pw * 0.2, 0, pd, c.roofB, c.roofC);
      return;
    }
    if (D.type === "modern_canopy" || D.type === "storefront") {
      const cw = D.w + (D.main ? 2.4 : 0.8), cd = D.main ? 2.4 : 1.2;
      mb.color(lin(style.trim?.color, "#9a9da0"), 0.9);
      mb.box(P, -cw / 2, cw / 2, D.h + 0.25, D.h + 0.43, 0, cd, 61);
      if (D.main && cd > 2) for (const sg of [-1, 1]) { mb.box(P, sg * (cw / 2 - 0.2) - 0.06, sg * (cw / 2 - 0.2) + 0.06, lowG, D.h + 0.25, cd - 0.3, cd - 0.18, 15); colCircle(c, sg * (cw / 2 - 0.2), cd - 0.24, 0.12, D.thr + lowG, D.thr + D.h + 0.25); }
    }
    if (D.type === "gothic_arch" || D.type === "round_arch") {
      // label/hood mould over the arch
      const hd: number[] = [];
      for (let i = 2; i < o.pts.length / 2; i++) hd.push(o.pts[i * 2] * (1 + 0.8 / D.w), o.spring + (o.pts[i * 2 + 1] - o.spring) * (1 + 0.42 / (D.h - o.spring || 1)));
      const hd2 = hd.map((v, i) => (i & 1 ? o.spring + (v - o.spring) * 1.07 : v * 1.07));
      mb.band(T, hd, hd2, false, 0.13);
      mb.extrude(T, hd2, false, 0, 0.13, false);
      mb.extrude(T, hd, false, 0.07, 0.13, true);
    }
    mb.color(c.trimC, 0.9);
    if (D.thr - g > 0.1) steps(mb, sb, -sw / 2, sw / 2, 0, lowG, 0, D.main ? 1.3 : 0.9);
    else { mb.box(T, -sw / 2, sw / 2, lowG - 0.3, 0, 0, 0.5, 29); surfBox(mb, -sw / 2, sw / 2, 0, 0.5, 0, lowG - 0.3); }
  });
  // glassy doors: glass was drawn at the wall plane inside glazing(rv=0); nothing more to do
  if (c.n >= 1 && y1 < colTop - 0.05 && Math.abs(y1 - rowBot(c, 1)) < 0.01) emitPanel(c, F, D.a, D.b, D.bays, 1, y1);
  else { mb.color(F.wallC); strip(mb, W, D.a, D.b, y1, F.top); }
}

/**
 * A porch or portico stands in front of its wall, but the measured footprint (a roof outline) often takes in the porch
 * roof: open the footprint walls over the deck (Ctx.passages, current builder frame u0..u1 × wall..depth) so the
 * player can walk onto it; the drawn wall, door and posts (mesh solid map, colliders) are what stop them.
 */
function porchPassage(c: Ctx, u0: number, u1: number, depth: number, y0: number, y1: number) {
  const { mb } = c, um = (u0 + u1) / 2, d0 = -0.1, d1 = depth + 0.6, dm = (d0 + d1) / 2;
  c.passages.push({ x: mb.wx(um, dm), z: mb.wz(um, dm), hx: (u1 - u0) / 2, hz: (d1 - d0) / 2, rot: Math.atan2(mb.tz, mb.tx), y0, y1 });
}

/** Panels and doors of facade F over [u0, u1] (doors sorted by u, all inside the range). */
function emitRange(c: Ctx, F: Facade, u0: number, u1: number, doors: DoorPlan[], k0: number) {
  const { mb } = c;
  let u = u0;
  for (const D of doors.slice().sort((a, b) => a.u - b.u)) {
    emitPanel(c, F, u, D.a, F.bays.filter((q) => q > u && q < D.a), k0);
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.uvU = F.u0;
    groundSkin(c, F, true);
    emitDoor(c, F, D, k0);
    groundSkin(c, F, false);
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.uvU = F.u0;
    u = D.b;
  }
  emitPanel(c, F, u, u1, F.bays.filter((q) => q > u && q < u1), k0);
}

/** All walls with openings and doors. */
export function emitWalls(c: Ctx) {
  const { mb } = c;
  for (const F of [...c.fac, ...c.ifac]) {
    mb.frame(F.ax, 0, F.az, F.tx, F.tz);
    mb.uvU = F.u0; mb.uvV = 0;
    mb.aoGrade = (u) => evalPoly(F.grd, u);
    mb.aoTop = (u) => evalPoly(F.top, u);
    let k0 = -3;
    while (k0 < 200 && rowBot(c, k0) < F.maxG - 0.25) k0++;
    if (!F.interior && F.len <= 3) k0 = Math.max(k0, 0);
    if (c.n === 0) k0 = 0;
    emitRange(c, F, 0, F.len, F.doors, k0);
  }
  mb.noAO();
}

export { mulRGB };
setEmitPanelHook(emitPanel);
