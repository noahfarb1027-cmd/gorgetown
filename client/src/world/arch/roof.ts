/** Roof surface from the LiDAR mesh (or a flat cap) + roof-edge treatments along the rim. */
import * as THREE from "three";
import type { RoofMesh } from "../types";
import type { Ctx, Facade } from "./near";
import { evalPoly } from "./near";
import { lin, mixRGB, mulRGB, type RGB } from "./util";
import { extrasOf } from "./extras";

/** Roof surface height at (x, z) by brute-force triangle lookup; NaN when outside. */
export function roofYAt(roof: RoofMesh | null, x: number, z: number): number {
  if (!roof) return NaN;
  const P = roof.positions, I = roof.indices;
  let best = NaN;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const d = (P[b + 2] - P[c + 2]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 2] - P[c + 2]);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((P[b + 2] - P[c + 2]) * (x - P[c]) + (P[c] - P[b]) * (z - P[c + 2])) / d;
    const l2 = ((P[c + 2] - P[a + 2]) * (x - P[c]) + (P[a] - P[c]) * (z - P[c + 2])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
    const y = l1 * P[a + 1] + l2 * P[b + 1] + l3 * P[c + 1];
    if (Number.isNaN(best) || y > best) best = y;
  }
  return best;
}


/**
 * Height lookup over the roof mesh's non-vertical triangles only (grid-accelerated). Used to orient vertical faces:
 * the outward side of a wall is the side where the roof is lower (or absent).
 */
export class RoofField {
  private cells = new Map<number, number[]>();
  constructor(private roof: RoofMesh, private G = 4) {
    const P = roof.positions, I = roof.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const nx = (P[b + 1] - P[a + 1]) * (P[c + 2] - P[a + 2]) - (P[b + 2] - P[a + 2]) * (P[c + 1] - P[a + 1]);
      const ny = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]);
      const nz = (P[b] - P[a]) * (P[c + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[c] - P[a]);
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-9 || Math.abs(ny) / l < 0.3) continue;
      const x0 = Math.floor(Math.min(P[a], P[b], P[c]) / G), x1 = Math.floor(Math.max(P[a], P[b], P[c]) / G);
      const z0 = Math.floor(Math.min(P[a + 2], P[b + 2], P[c + 2]) / G), z1 = Math.floor(Math.max(P[a + 2], P[b + 2], P[c + 2]) / G);
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const k = i * 100003 + j;
        let L = this.cells.get(k);
        if (!L) this.cells.set(k, (L = []));
        L.push(t);
      }
    }
  }
  /** Highest non-vertical roof surface at (x, z), or -Infinity outside the roof. */
  at(x: number, z: number): number {
    const L = this.cells.get(Math.floor(x / this.G) * 100003 + Math.floor(z / this.G));
    if (!L) return -Infinity;
    const P = this.roof.positions, I = this.roof.indices;
    let best = -Infinity;
    for (const t of L) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const d = (P[b + 2] - P[c + 2]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 2] - P[c + 2]);
      if (Math.abs(d) < 1e-9) continue;
      const l1 = ((P[b + 2] - P[c + 2]) * (x - P[c]) + (P[c] - P[b]) * (z - P[c + 2])) / d;
      const l2 = ((P[c + 2] - P[a + 2]) * (x - P[c]) + (P[a] - P[c]) * (z - P[c + 2])) / d;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
      const y = l1 * P[a + 1] + l2 * P[b + 1] + l3 * P[c + 1];
      if (y > best) best = y;
    }
    return best;
  }
  /** +1 when the horizontal normal (nx, nz) at (x, z) points outward (towards the lower side), -1 when inward. */
  side(x: number, z: number, nx: number, nz: number, e = 0.6): number {
    const hp = this.at(x + nx * e, z + nz * e), hm = this.at(x - nx * e, z - nz * e);
    if (hp === hm) return 1;
    return hp < hm ? 1 : -1;
  }
}


export interface Barrel { ax: number; az: number; cx: number; cz: number; wu: number; wv: number; y0: number; rise: number; glazed: boolean; monitors?: number }

/** Vault height above the spring line at cross-axis offset s. */
const vaultY = (B: Barrel, s: number) => {
  const h = B.rise, hw = B.wv / 2, R = (hw * hw + h * h) / (2 * h);
  return Math.sqrt(Math.max(0, R * R - s * s)) - (R - h);
};

/**
 * Barrel-vault roof (extras.barrel): plan it over the footprint's oriented box and hide the LiDAR roof triangles it
 * replaces (anything under the vault + 2.5 m; towers rising through it stay).
 */
export function planBarrel(c: Ctx, roof: RoofMesh | null, skip: Uint8Array | null): Barrel | null {
  const X = extrasOf(c.style);
  if (!X.barrel) return null;
  let ax = 1, az = 0, bl = 0;
  for (const F of c.fac) if (F.len > bl) { bl = F.len; ax = F.tx; az = F.tz; }
  const ext = () => {
    let a = 1e9, b = -1e9, d = 1e9, e = -1e9;
    for (const p of c.rec.ring) { const u = p[0] * ax + p[1] * az, v = -p[0] * az + p[1] * ax; a = Math.min(a, u); b = Math.max(b, u); d = Math.min(d, v); e = Math.max(e, v); }
    return [a, b, d, e];
  };
  let [U0, U1, V0, V1] = ext();
  if ((U1 - U0) * (V1 - V0) < 30 || c.area / ((U1 - U0) * (V1 - V0)) < 0.78) return null;
  // the vault runs along the long side
  if (V1 - V0 > U1 - U0) { const t = ax; ax = -az; az = t; [U0, U1, V0, V1] = ext(); }
  const mu = (U0 + U1) / 2, mv = (V0 + V1) / 2;
  const B: Barrel = { ax, az, cx: mu * ax - mv * az, cz: mu * az + mv * ax, wu: U1 - U0, wv: V1 - V0, y0: c.eave, rise: 0, glazed: X.barrel.glazedEnds, monitors: X.barrel.monitors };
  // crown height: median roof height along the middle of the vault (towers at the ends don't count)
  let top = Number.isFinite(c.rec.top) ? c.rec.top : c.eave + B.wv * 0.25;
  if (roof) {
    const P = roof.positions, hs: number[] = [];
    for (let i = 0; i < P.length; i += 3) {
      const u = (P[i] - B.cx) * ax + (P[i + 2] - B.cz) * az, v = -(P[i] - B.cx) * az + (P[i + 2] - B.cz) * ax;
      if (Math.abs(v) < B.wv * 0.15 && Math.abs(u) < B.wu * 0.38) hs.push(P[i + 1]);
    }
    if (hs.length >= 3) { hs.sort((a, b) => a - b); top = hs[hs.length >> 1]; }
  }
  B.rise = Math.max(1.5, Math.min(B.wv * 0.5, top - c.eave));
  if (roof && skip) {
    const P = roof.positions, I = roof.indices;
    for (let t = 0; t < I.length; t += 3) {
      let ok = true;
      for (let j = 0; j < 3 && ok; j++) {
        const p = I[t + j] * 3, u = (P[p] - B.cx) * ax + (P[p + 2] - B.cz) * az, v = -(P[p] - B.cx) * az + (P[p + 2] - B.cz) * ax;
        if (Math.abs(u) > B.wu / 2 + 0.5 || Math.abs(v) > B.wv / 2 + 0.5 || P[p + 1] > B.y0 + vaultY(B, Math.min(Math.abs(v), B.wv / 2)) + 2.5) ok = false;
      }
      if (ok) skip[t / 3] = 1;
    }
  }
  return B;
}

function emitBarrel(c: Ctx, B: Barrel) {
  const { mb } = c;
  const R = mb.bucket(c.roofB), segs = c.far ? 8 : c.lite ? 14 : 22;
  const hw = B.wv / 2, hl = B.wu / 2 + 0.25, ov = 0.3;
  const xs: number[] = [], ys: number[] = [], arc: number[] = [0];
  for (let i = 0; i <= segs; i++) { const s = -hw - ov + ((2 * (hw + ov)) * i) / segs; xs.push(s); ys.push(B.y0 + vaultY(B, Math.min(hw, Math.abs(s))) - (Math.abs(s) > hw ? (Math.abs(s) - hw) * 0.6 : 0)); }
  for (let i = 1; i <= segs; i++) arc.push(arc[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
  mb.frame(B.cx, 0, B.cz, B.ax, B.az); mb.noAO();
  mb.color(c.roofC);
  // local frame: u along the vault axis, d across it (frame normal = (-az, ax)), v up
  for (let i = 0; i < segs; i++) {
    const d0 = xs[i], d1 = xs[i + 1], y0 = ys[i], y1 = ys[i + 1];
    const tn = Math.hypot(d1 - d0, y1 - y0) || 1, nd = -(y1 - y0) / tn, nv = (d1 - d0) / tn;
    const a = mb.v(R, -hl, y0, d0, 0, nv, nd, -hl, arc[i]), b = mb.v(R, hl, y0, d0, 0, nv, nd, hl, arc[i]);
    const e = mb.v(R, hl, y1, d1, 0, nv, nd, hl, arc[i + 1]), f = mb.v(R, -hl, y1, d1, 0, nv, nd, -hl, arc[i + 1]);
    // face up/out: (u along +x, d across) → wind so the normal points up
    mb.tri(R, a, f, e); mb.tri(R, a, e, b);
  }
  // raised skylight monitors along the crown: long low glazed boxes with a shallow cap, broken into runs
  if (B.monitors) {
    const rows = B.monitors, P = mb.bucket("plain"), T = mb.bucket("trim");
    const mw = Math.min(3.2, B.wv * 0.05), mh = 1.4, runs = Math.max(2, Math.round(B.wu / 30)), gap = 3;
    const runL = (B.wu * 0.84 - gap * (runs - 1)) / runs;
    for (let r = 0; r < rows; r++) {
      const d = rows === 1 ? 0 : (r / (rows - 1) - 0.5) * Math.min(B.wv * 0.42, rows * 7);
      const y = B.y0 + vaultY(B, Math.min(hw, Math.abs(d) + mw / 2)) - 0.1;
      for (let k = 0; k < runs; k++) {
        const u0 = -B.wu * 0.42 + k * (runL + gap), u1 = u0 + runL;
        mb.color(lin("#2e3a42"));
        mb.box(P, u0, u1, y, y + mh, d - mw / 2, d + mw / 2, 15);
        if (c.far) {
          // far LOD: glazed box + cap only (no mullions); the glass lights up at night
          mb.color(lin("#3a3630"));
          mb.box(mb.bucket("farglow"), u0 + 0.1, u1 - 0.1, y + 0.15, y + mh - 0.1, d - mw / 2 - 0.02, d + mw / 2 + 0.02, 3);
          mb.color(c.roofC, 0.92);
          mb.box(R, u0 - 0.2, u1 + 0.2, y + mh, y + mh + 0.25, d - mw / 2 - 0.35, d + mw / 2 + 0.35, 31);
          continue;
        }
        mb.color(c.trimC, 0.9);
        const nm = Math.max(1, Math.round(runL / 1.6));
        for (let i = 0; i <= nm; i++) { const u = u0 + (runL * i) / nm; mb.box(T, u - 0.06, u + 0.06, y, y + mh, d - mw / 2 - 0.02, d + mw / 2 + 0.02, 15); }
        mb.color(c.roofC, 0.92);
        mb.box(R, u0 - 0.2, u1 + 0.2, y + mh, y + mh + 0.25, d - mw / 2 - 0.35, d + mw / 2 + 0.35, 63);
      }
    }
  }
  // end lunettes (gable walls under the vault)
  for (const sg of [-1, 1]) {
    mb.frameFacing(B.cx + B.ax * sg * (B.wu / 2), 0, B.cz + B.az * sg * (B.wu / 2), B.ax * sg, B.az * sg);
    const pts: number[] = [];
    // frame u runs to the right seen from outside; cross-axis offset s maps to u = -sg * s
    for (let i = 0; i <= segs; i++) { const s = xs[i]; if (Math.abs(s) > hw) continue; pts.push(-sg * s, ys[i]); }
    const P2: number[] = [];
    // CCW seen from outside: start at the right spring, go over the arch to the left
    const arr: [number, number][] = [];
    for (let i = 0; i < pts.length; i += 2) arr.push([pts[i], pts[i + 1]]);
    arr.sort((p, q) => q[0] - p[0]);
    for (const [u, y] of arr) P2.push(u, y);
    if (B.glazed && !c.far) {
      mb.color(lin("#39444c"));
      mb.fan(mb.bucket("plain"), P2, -0.05);
      mb.color(c.trimC, 0.9);
      const T = mb.bucket("trim"), n = Math.max(3, Math.round(B.wv / 2.4));
      for (let i = 1; i < n; i++) { const u = -hw + (B.wv * i) / n, yy = B.y0 + vaultY(B, Math.abs(u)); mb.box(T, u - 0.08, u + 0.08, B.y0, yy, -0.05, 0.08, 13); }
      for (let k = 1; k < 4; k++) { const y = B.y0 + (B.rise * k) / 4; let half = 0; for (let i = 0; i <= 40; i++) { const u = (hw * i) / 40; if (B.y0 + vaultY(B, u) >= y) half = u; } mb.box(T, -half, half, y - 0.07, y + 0.07, -0.05, 0.08, 49); }
    } else {
      mb.color(c.wallC);
      mb.fan(mb.bucket(c.wallB), P2, 0);
    }
  }
}

export function emitRoof(c: Ctx, roof: RoofMesh | null) {
  const { mb, rec } = c;
  if (c.barrel) { emitBarrel(c, c.barrel); if (!roof) return; }
  const R = mb.bucket(c.roofB), W = mb.bucket(c.wallB);
  mb.noAO();
  // principal axis for quantising slope directions
  let ax = 1, az = 0, bl = 0;
  for (const F of c.fac) if (F.len > bl) { bl = F.len; ax = F.tx; az = F.tz; }
  if (!roof || roof.indices.length < 3) {
    if (rec.kind === "bridge") return;
    const pts = rec.ring.map((p) => new THREE.Vector2(p[0], p[1]));
    const holes = (rec.holes ?? []).map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
    const all = [...rec.ring, ...(rec.holes ?? []).flat()];
    const tris = THREE.ShapeUtils.triangulateShape(pts, holes);
    const y = c.eave;
    mb.color(c.roofC);
    for (const t of tris) {
      const p = [all[t[0]], all[t[1]], all[t[2]]];
      const cr = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[1][1] - p[0][1]) * (p[2][0] - p[0][0]);
      const o = cr > 0 ? [0, 2, 1] : [0, 1, 2]; // normal up: (b-a)x(c-a).y = -(cr) in x,z → flip when cr > 0
      const i0 = mb.wv(R, p[o[0]][0], y, p[o[0]][1], 0, 1, 0, p[o[0]][0], p[o[0]][1]);
      mb.wv(R, p[o[1]][0], y, p[o[1]][1], 0, 1, 0, p[o[1]][0], p[o[1]][1]);
      mb.wv(R, p[o[2]][0], y, p[o[2]][1], 0, 1, 0, p[o[2]][0], p[o[2]][1]);
      mb.tri(R, i0, i0 + 1, i0 + 2);
    }
    return;
  }
  const P = roof.positions, I = roof.indices;
  const wallC = c.wallC, roofC = c.roofC;
  const skip = c.roofSkip;
  const field = c.roofField;
  const pitchedMat = /slate|shingle|tile_red|standing_seam|copper/.test(c.roofB);
  const FD = mb.bucket("r:membrane_dark");
  const deckC = mixRGB(mulRGB(roofC, 1), lin("#7b7b76"), 0.6);
  const bands = pitchedMat ? bandPlan(c) : null;
  for (let t = 0; t < I.length; t += 3) {
    if (skip && skip[t / 3]) continue;
    let a = I[t] * 3, b = I[t + 1] * 3;
    const d = I[t + 2] * 3;
    let nx = (P[b + 1] - P[a + 1]) * (P[d + 2] - P[a + 2]) - (P[b + 2] - P[a + 2]) * (P[d + 1] - P[a + 1]);
    let ny = (P[b + 2] - P[a + 2]) * (P[d] - P[a]) - (P[b] - P[a]) * (P[d + 2] - P[a + 2]);
    let nz = (P[b] - P[a]) * (P[d + 1] - P[a + 1]) - (P[b + 1] - P[a + 1]) * (P[d] - P[a]);
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) continue;
    nx /= l; ny /= l; nz /= l;
    if (ny < 0) { const s = a; a = b; b = s; nx = -nx; ny = -ny; nz = -nz; }
    const v = [a, b, d];
    if (ny < 0.35) {
      // steep interior face = wall; orient it outward (towards the lower side of the roof)
      if (field && Math.abs(ny) < 0.2) {
        const hx = Math.hypot(nx, nz) || 1;
        if (field.side((P[a] + P[b] + P[d]) / 3, (P[a + 2] + P[b + 2] + P[d + 2]) / 3, nx / hx, nz / hx) < 0) { const s2 = v[0]; v[0] = v[1]; v[1] = s2; nx = -nx; ny = -ny; nz = -nz; }
      }
      const hl = Math.hypot(nx, nz) || 1, tx = -nz / hl, tz = nx / hl;
      mb.color(wallC, 0.96);
      const i0 = W.nv;
      for (const k of v) mb.wv(W, P[k], P[k + 1], P[k + 2], nx, ny, nz, P[k] * tx + P[k + 2] * tz, P[k + 1]);
      mb.tri(W, i0, i0 + 1, i0 + 2);
      continue;
    }
    if (ny > 0.992) {
      // flat decks are never slate/shingle/seamed metal: membrane in a neutral version of the roof colour
      const Rb = pitchedMat ? FD : R;
      const lb = c.roofLow?.[t / 3], lt = lb ? c.roofLowTint?.[lb - 1] : undefined;
      mb.color(lt ? lin(lt) : pitchedMat ? deckC : roofC);
      const j0 = Rb.nv;
      for (const k of v) mb.wv(Rb, P[k], P[k + 1], P[k + 2], nx, ny, nz, P[k] * ax + P[k + 2] * az, -P[k] * az + P[k + 2] * ax);
      mb.tri(Rb, j0, j0 + 1, j0 + 2);
      continue;
    }
    // quantise the fall direction to the building axes so courses line up across TIN triangles
    let hx = nx, hz = nz;
    const hl = Math.hypot(hx, hz); hx /= hl; hz /= hl;
    const ang = Math.atan2(hx * az - hz * ax, hx * ax + hz * az), q = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    if (Math.abs(ang - q) < 0.3) { const cs = Math.cos(q), sn = Math.sin(q); hx = ax * cs - az * sn; hz = az * cs + ax * sn; }
    const cq = Math.max(0.3, Math.round(ny * 16) / 16);
    if (bands && ny < 0.82) { bandedTri(c, R, v.map((k): V3 => [P[k], P[k + 1], P[k + 2]]), nx, ny, nz, hx, hz, cq, bands); continue; }
    mb.color(roofC);
    const i0 = R.nv;
    for (const k of v) mb.wv(R, P[k], P[k + 1], P[k + 2], nx, ny, nz, -P[k] * hz + P[k + 2] * hx, -(P[k] * hx + P[k + 2] * hz) / cq);
    mb.tri(R, i0, i0 + 1, i0 + 2);
  }
}

type V3 = [number, number, number];
/**
 * Roof bands (spec `roof.bands`): { colors: ["#hex", …], h?: m (default 0.4), from?: abs y } — horizontal courses of
 * coloured slate on the pitched roof surfaces (Tjaden Hall's grey slate with thin red stripes). Each band is `h`
 * metres tall in elevation, counted up from `from` (default the eave); the colours repeat in order. Only the steep
 * faces (over ~35°) are banded: low-pitch TIN facets would smear one band across metres of roof.
 */
export interface RoofBands { colors: string[]; h?: number; from?: number }
interface BandPlan { cols: RGB[]; h: number; y0: number }
function bandPlan(c: Ctx): BandPlan | null {
  const B = (c.style.roof as { bands?: RoofBands }).bands;
  if (!B || !B.colors?.length) return null;
  return { cols: B.colors.map((h) => lin(h)), h: Math.max(0.1, B.h ?? 0.4), y0: B.from ?? c.eave };
}
/** One pitched roof triangle sliced into horizontal bands (sharp colour edges; same uv mapping as a plain triangle). */
function bandedTri(c: Ctx, R: ReturnType<Ctx["mb"]["bucket"]>, tri: V3[], nx: number, ny: number, nz: number, hx: number, hz: number, cq: number, B: BandPlan) {
  const { mb } = c;
  const ys = tri.map((p) => p[1]);
  const k0 = Math.floor((Math.min(...ys) - B.y0) / B.h), k1 = Math.floor((Math.max(...ys) - B.y0) / B.h);
  const clip = (poly: V3[], y: number, keepAbove: boolean): V3[] => {
    const out: V3[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ia = keepAbove ? a[1] >= y : a[1] <= y, ib = keepAbove ? b[1] >= y : b[1] <= y;
      if (ia) out.push(a);
      if (ia !== ib) { const t = (y - a[1]) / (b[1] - a[1]); out.push([a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]); }
    }
    return out;
  };
  for (let k = k0; k <= k1; k++) {
    let poly: V3[] = tri;
    if (k > k0) poly = clip(poly, B.y0 + k * B.h, true);
    if (k < k1) poly = clip(poly, B.y0 + (k + 1) * B.h, false);
    if (poly.length < 3) continue;
    const n = B.cols.length;
    mb.color(B.cols[((k % n) + n) % n]);
    const i0 = R.nv;
    for (const p of poly) mb.wv(R, p[0], p[1], p[2], nx, ny, nz, -p[0] * hz + p[2] * hx, -(p[0] * hx + p[2] * hz) / cq);
    for (let j = 1; j < poly.length - 1; j++) mb.tri(R, i0, i0 + j, i0 + j + 1);
  }
}

type Edge = "eave" | "parapet" | "cornice" | "bracketed_cornice" | "crenellated" | "balustrade";

/** Flat runs [u0, u1, y] of a facade's top polyline. */
export function flatRuns(F: Facade, maxSlope = 0.07): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i + 3 < F.top.length; i += 2) {
    const u0 = F.top[i], y0 = F.top[i + 1], u1 = F.top[i + 2], y1 = F.top[i + 3];
    if (u1 - u0 < 0.4 || Math.abs(y1 - y0) / (u1 - u0) > maxSlope) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - u0) < 1e-3 && Math.abs(last[2] - (y0 + y1) / 2) < 0.12) last[1] = u1;
    else out.push([u0, u1, (y0 + y1) / 2]);
  }
  return out;
}

export function emitEdges(c: Ctx) {
  const { mb, style } = c;
  let edge: Edge = (style.roof.edge ?? "parapet") as Edge;
  if (style.features?.some((f) => f.type === "crenellation")) edge = "crenellated";
  const T = "trim";
  mb.noAO();
  for (const F of [...c.fac, ...c.ifac]) {
    if (F.len < 0.5) continue;
    mb.frame(F.ax, 0, F.az, F.tx, F.tz);
    mb.uvU = F.u0;
    const nodes: number[] = [];
    const np = F.top.length / 2;
    const ext = (o: number, i: number) => (i === 0 ? (F.cvx0 ? -o : 0) : i === np - 1 ? (F.cvx1 ? o : 0) : 0);
    const sweep = (bk: string, prof: number[], o: number, tones?: number[]) => {
      nodes.length = 0;
      for (let i = 0; i < np; i++) nodes.push(F.top[i * 2] + ext(o, i), F.top[i * 2 + 1], 0, 0, 1);
      mb.sweep(mb.bucket(bk), nodes, false, prof, tones, true);
    };
    const runs = flatRuns(F);
    const boxes = (bk: string, step: number, w: number, v0: number, v1: number, d0: number, d1: number, mask: number, minLen = 1.2) => {
      const b = mb.bucket(bk);
      for (const [u0, u1, y] of runs) {
        if (u1 - u0 < minLen) continue;
        const n = Math.max(1, Math.round((u1 - u0) / step)), st = (u1 - u0) / n;
        for (let i = 0; i < n; i++) { const u = u0 + (i + 0.5) * st; mb.box(b, u - w / 2, u + w / 2, y + v0, y + v1, d0, d1, mask); }
      }
    };
    if (edge === "eave") {
      mb.color(c.trimC);
      sweep(T, [0, -0.34, 0.07, -0.34, 0.07, -0.17, 0.42, -0.17, 0.42, 0.0], 0.42, [0.8, 1, 0.72, 1]);
      mb.color(c.roofC);
      sweep(c.roofB, [0.45, 0.0, 0, 0.04], 0.45);
    } else if (edge === "parapet") {
      mb.color(F.wallC);
      mb.uvV = 0;
      sweep(F.wallB, [0, 0, 0, 0.42], 0);
      mb.color(c.trimC);
      sweep(T, [0, 0.42, 0.05, 0.42, 0.05, 0.52, -0.33, 0.52, -0.33, 0.42, -0.28, 0.42, -0.28, 0.0], 0.05, [0.75, 1, 1.02, 0.85, 0.75, 0.8]);
    } else if (edge === "cornice" || edge === "bracketed_cornice" || edge === "balustrade") {
      mb.color(c.trimC);
      sweep(T, [0, -0.86, 0.05, -0.86, 0.05, -0.48, 0.13, -0.48, 0.13, -0.38, 0.5, -0.38, 0.5, -0.2, 0.58, -0.12, 0.58, -0.03, 0, 0.03], 0.58, [0.8, 1, 0.75, 0.95, 0.7, 1, 0.97, 1, 1]);
      if (!c.lite && !c.low && c.perim < 420) {
        mb.color(c.trimC, 0.96);
        if (edge === "bracketed_cornice") boxes(T, 0.95, 0.16, -0.72, -0.38, 0.05, 0.42, 45);
        else boxes(T, 0.34, 0.15, -0.5, -0.38, 0.13, 0.27, 45);
      }
      if (edge === "balustrade") {
        mb.color(c.trimC);
        const b = mb.bucket(T);
        for (const [u0, u1, y] of runs) {
          if (u1 - u0 < 1.5) continue;
          mb.box(b, u0, u1, y, y + 0.14, -0.22, 0.0, 29); mb.box(b, u0, u1, y + 0.82, y + 0.95, -0.24, 0.02, 61);
          const n = Math.max(1, Math.round((u1 - u0) / 3.2)), st = (u1 - u0) / n;
          for (let i = 0; i <= n; i++) { const u = Math.min(u1 - 0.17, Math.max(u0 + 0.17, u0 + i * st)); mb.box(b, u - 0.17, u + 0.17, y + 0.14, y + 0.82, -0.26, 0.04, 15); }
        }
        if (!c.lite) boxes(T, 0.36, 0.11, 0.14, 0.82, -0.17, -0.05, 15, 1.5);
      }
    } else if (edge === "crenellated") {
      mb.color(F.wallC);
      sweep(F.wallB, [0, 0, 0, 0.55, -0.32, 0.55, -0.32, 0], 0, [1, 0.95, 0.8]);
      mb.color(c.trimC);
      sweep(T, [0, -0.3, 0.06, -0.26, 0.06, -0.14, 0, -0.1], 0.06, [0.8, 1, 1]);
      mb.color(F.wallC);
      boxes(F.wallB, 1.9, 0.95, 0.55, 1.25, -0.32, 0, 31, 0.9);
      mb.color(c.trimC);
      boxes(T, 1.9, 1.03, 1.25, 1.33, -0.36, 0.04, 63, 0.9);
    }
    // loose spec key roof.overhang (m): a thin flat slab projecting past the wall top (midcentury eaves, Olin Library)
    const ov = (style.roof as { overhang?: number }).overhang;
    if (ov && ov > 0.1 && !F.interior) {
      mb.color(c.trimC, 0.97);
      sweep(T, [0, -0.06, ov, -0.06, ov, 0.3, 0, 0.3], ov, [0.7, 1, 1]);
    }
  }
  void evalPoly; void mulRGB;
}
