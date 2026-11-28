/**
 * Low blocks (loose `features` entry): one part of a footprint that is really a lower building — a single-storey
 * pavilion in front of a taller block — where the measured shell has one uniform height (no LiDAR, or LiDAR that
 * smoothed the step away). Toni Morrison Hall's dark dining pavilion.
 *
 *   { type: "low_block", poly: [[x, z], …] (convex, campus coords), y: abs roof height,
 *     roof?: "#hex" (its roof colour), slab?: { poly: [[x, z], …], thick?: m, color?: "#hex" } }
 *
 * The roof mesh is cut along the polygon: inside, the roof drops to `y`; a vertical step wall is inserted along every
 * polygon edge that lies under the higher roof, so interiorFacades turns it into a storeyed facade of the taller block.
 * The rim (footprint wall tops) drops to `y` inside the polygon, with a vertical step where a wall crosses its edge.
 * `slab` is a flat roof plate drawn at the block's roof (its top flush with `y`), e.g. a deep overhang past the walls.
 * Pure geometry on the RoofMesh / rim, so the worker and main-thread builds are identical (core.ts makeCtx).
 */
import type { BuildingRecord, BuildingStyle, RoofMesh } from "../../types";
import type { Ctx } from "../near";
import { lin, mulRGB } from "../util";

type P2 = [number, number];
export interface LowBlock { type: "low_block"; poly: P2[]; y: number; roof?: string; slab?: { poly: P2[]; thick?: number; color?: string } }

export const lowBlocks = (style: BuildingStyle): LowBlock[] =>
  ((style.features ?? []) as { type: string }[]).filter((f) => f.type === "low_block" && Array.isArray((f as LowBlock).poly) && (f as LowBlock).poly.length >= 3) as LowBlock[];

/** Convex polygon as CCW-seen-from-above half-planes: inside when side(p) >= 0. */
function halfPlanes(poly: P2[]): ((x: number, z: number) => number)[] {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p[0] * q[1] - q[0] * p[1]; }
  const s = a > 0 ? 1 : -1;
  return poly.map((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return (x: number, z: number) => s * ((q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]));
  });
}
export function insidePoly(poly: P2[], x: number, z: number, eps = 1e-6): boolean {
  return halfPlanes(poly).every((h) => h(x, z) >= -eps);
}

type V3 = [number, number, number];
/** Sutherland–Hodgman clip of a polygon (x, y, z) to h(x, z) >= 0 (keep) or <= 0 (!keep). */
function clipHalf(poly: V3[], h: (x: number, z: number) => number, keep: boolean): V3[] {
  const out: V3[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const da = keep ? h(a[0], a[2]) : -h(a[0], a[2]), db = keep ? h(b[0], b[2]) : -h(b[0], b[2]);
    if (da >= 0) out.push(a);
    if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
  }
  return out;
}

const cache = new WeakMap<RoofMesh, Map<BuildingStyle, { mesh: RoofMesh; low: Uint8Array }>>();

/**
 * The roof mesh cut by the low blocks (null mesh / no blocks → unchanged). `low[t]` = 1 for the dropped roof triangles
 * (emitRoof colours them with the block's roof colour).
 */
export function cutRoof(roof: RoofMesh | null, style: BuildingStyle): { mesh: RoofMesh; low: Uint8Array; tint: (string | undefined)[] } | null {
  const blocks = lowBlocks(style);
  if (!roof || !blocks.length) return null;
  let m = cache.get(roof); if (!m) cache.set(roof, (m = new Map()));
  const hit = m.get(style);
  const tints = blocks.map((b) => b.roof);
  if (hit) return { ...hit, tint: tints };
  let tris: { v: V3[]; low: number }[] = [];
  const P = roof.positions, I = roof.indices;
  for (let t = 0; t < I.length; t += 3) tris.push({ v: [0, 1, 2].map((j) => { const k = I[t + j] * 3; return [P[k], P[k + 1], P[k + 2]] as V3; }), low: 0 });
  const walls: V3[][] = [];
  blocks.forEach((B, bi) => {
    const H = halfPlanes(B.poly);
    const next: { v: V3[]; low: number }[] = [];
    for (const T of tris) {
      if (T.low) { next.push(T); continue; }
      // the part inside the polygon (dropped) and the parts outside it (one per edge, disjoint)
      let rest = T.v;
      for (let e = 0; e < H.length && rest.length >= 3; e++) {
        const out = clipHalf(rest, H[e], false);
        if (out.length >= 3) next.push({ v: out, low: 0 });
        rest = clipHalf(rest, H[e], true);
      }
      if (rest.length >= 3) {
        // step walls: where the triangle's own surface stands above y along a polygon edge
        for (let e = 0; e < H.length; e++) {
          const on: V3[] = [];
          for (const p of rest) if (Math.abs(H[e](p[0], p[2])) < 1e-4) on.push(p);
          if (on.length < 2) continue;
          let a = on[0], b = on[1], dl = 0;
          for (let i = 0; i < on.length; i++) for (let j = i + 1; j < on.length; j++) { const d = Math.hypot(on[i][0] - on[j][0], on[i][2] - on[j][2]); if (d > dl) { dl = d; a = on[i]; b = on[j]; } }
          if (dl < 1e-3 || Math.max(a[1], b[1]) <= B.y + 0.05) continue;
          walls.push([[a[0], Math.max(a[1], B.y), a[2]], [b[0], Math.max(b[1], B.y), b[2]], [b[0], B.y, b[2]], [a[0], B.y, a[2]]]);
        }
        next.push({ v: rest.map((p) => [p[0], Math.min(p[1], B.y), p[2]] as V3), low: bi + 1 });
      }
    }
    tris = next;
  });
  const pos: number[] = [], idx: number[] = [], low: number[] = [];
  const tri = (a: V3, b: V3, c: V3, l: number) => { const i0 = pos.length / 3; pos.push(...a, ...b, ...c); idx.push(i0, i0 + 1, i0 + 2); low.push(l); };
  for (const T of tris) for (let j = 1; j < T.v.length - 1; j++) tri(T.v[0], T.v[j], T.v[j + 1], T.low);
  for (const w of walls) { tri(w[0], w[1], w[2], 0); tri(w[0], w[2], w[3], 0); }
  const out = { mesh: { positions: new Float32Array(pos), indices: new Uint32Array(idx) }, low: new Uint8Array(low) };
  m.set(style, out);
  return { ...out, tint: tints };
}

/** The rim dropped inside the low blocks, with vertical step nodes where a wall crosses a block's edge. */
export function cutRim(rec: BuildingRecord, style: BuildingStyle): BuildingRecord {
  const blocks = lowBlocks(style);
  if (!blocks.length) return rec;
  const rim0 = rec.rim && rec.rim.length >= 3 ? rec.rim : rec.ring.map((p) => [p[0], p[1], rec.eave ?? rec.base + rec.h] as [number, number, number]);
  let rim = rim0.map((p) => [p[0], p[1], p[2]] as [number, number, number]);
  for (const B of blocks) {
    const H = halfPlanes(B.poly), inside = (x: number, z: number) => H.every((h) => h(x, z) >= -1e-6);
    const out: [number, number, number][] = [];
    const n = rim.length;
    for (let i = 0; i < n; i++) {
      const a = rim[i], b = rim[(i + 1) % n];
      const ia = inside(a[0], a[1]);
      out.push(ia ? [a[0], a[1], Math.min(a[2], B.y)] : a);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
      // crossings of the edge a→b with the polygon boundary, in order along the edge
      const ts: number[] = [];
      for (const h of H) {
        const da = h(a[0], a[1]), db = h(b[0], b[1]);
        if ((da > 1e-6 && db < -1e-6) || (da < -1e-6 && db > 1e-6)) ts.push(da / (da - db));
      }
      ts.sort((p, q) => p - q);
      let was = ia;
      for (const t of ts) {
        const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, y = a[2] + (b[2] - a[2]) * t;
        const mid = t + 1e-4, now = inside(a[0] + (b[0] - a[0]) * mid, a[1] + (b[1] - a[1]) * mid);
        if (now === was) continue;
        const yl = Math.min(y, B.y);
        if (now) out.push([x, z, y], [x, z, yl]); else out.push([x, z, yl], [x, z, y]);
        was = now;
      }
    }
    rim = out;
  }
  return { ...rec, rim };
}

/** Slab roofs of the low blocks (near and far): a flat plate, top at the block's roof, soffit underneath. */
export function lowBlockSlabs(c: Ctx) {
  const { mb } = c;
  for (const B of lowBlocks(c.style)) {
    const S = B.slab;
    if (!S || !S.poly || S.poly.length < 3) continue;
    const th = S.thick ?? 0.6, y1 = B.y + 0.12, y0 = y1 - th;
    const col = lin(S.color ?? B.roof ?? "#3a3a3a"), R = mb.bucket("plain");
    mb.noAO();
    let a = 0;
    const q = S.poly;
    for (let i = 0; i < q.length; i++) { const p = q[i], r = q[(i + 1) % q.length]; a += p[0] * r[1] - r[0] * p[1]; }
    const pts = a < 0 ? q : [...q].reverse(); // negative shoelace in (x, z): fan (0, j, j+1) faces up (as roof.ts)
    // top (normal up) and soffit (normal down)
    mb.color(col);
    let i0 = R.nv;
    for (const p of pts) mb.wv(R, p[0], y1, p[1], 0, 1, 0, p[0], p[1]);
    for (let j = 1; j < pts.length - 1; j++) mb.tri(R, i0, i0 + j, i0 + j + 1);
    mb.color(mulRGB(col, 0.8));
    i0 = R.nv;
    for (const p of pts) mb.wv(R, p[0], y0, p[1], 0, -1, 0, p[0], p[1]);
    for (let j = 1; j < pts.length - 1; j++) mb.tri(R, i0, i0 + j + 1, i0 + j);
    // fascia
    mb.color(mulRGB(col, 0.92));
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], r = pts[(i + 1) % pts.length], l = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1;
      const nx = -(r[1] - p[1]) / l, nz = (r[0] - p[0]) / l;
      const j0 = R.nv;
      mb.wv(R, p[0], y0, p[1], nx, 0, nz, 0, y0); mb.wv(R, r[0], y0, r[1], nx, 0, nz, l, y0);
      mb.wv(R, r[0], y1, r[1], nx, 0, nz, l, y1); mb.wv(R, p[0], y1, p[1], nx, 0, nz, 0, y1);
      mb.quadI(R, j0, j0 + 1, j0 + 2, j0 + 3);
    }
  }
}
