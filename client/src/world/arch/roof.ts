/** Roof surface from the LiDAR mesh (or a flat cap) + roof-edge treatments along the rim. */
import * as THREE from "three";
import type { RoofMesh } from "../types";
import type { Ctx, Facade } from "./near";
import { evalPoly } from "./near";
import { mulRGB } from "./util";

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

export function emitRoof(c: Ctx, roof: RoofMesh | null) {
  const { mb, rec } = c;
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
      // steep interior face = wall
      const hl = Math.hypot(nx, nz) || 1, tx = -nz / hl, tz = nx / hl;
      mb.color(wallC, 0.96);
      const i0 = W.nv;
      for (const k of v) mb.wv(W, P[k], P[k + 1], P[k + 2], nx, ny, nz, P[k] * tx + P[k + 2] * tz, P[k + 1]);
      mb.tri(W, i0, i0 + 1, i0 + 2);
      continue;
    }
    mb.color(roofC);
    const i0 = R.nv;
    if (ny > 0.992) for (const k of v) mb.wv(R, P[k], P[k + 1], P[k + 2], nx, ny, nz, P[k] * ax + P[k + 2] * az, -P[k] * az + P[k + 2] * ax);
    else {
      // quantise the fall direction to the building axes so courses line up across TIN triangles
      let hx = nx, hz = nz;
      const hl = Math.hypot(hx, hz); hx /= hl; hz /= hl;
      const ang = Math.atan2(hx * az - hz * ax, hx * ax + hz * az), q = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
      if (Math.abs(ang - q) < 0.3) { const cs = Math.cos(q), sn = Math.sin(q); hx = ax * cs - az * sn; hz = az * cs + ax * sn; }
      const cq = Math.max(0.3, Math.round(ny * 16) / 16);
      for (const k of v) mb.wv(R, P[k], P[k + 1], P[k + 2], nx, ny, nz, -P[k] * hz + P[k + 2] * hx, -(P[k] * hx + P[k + 2] * hz) / cq);
    }
    mb.tri(R, i0, i0 + 1, i0 + 2);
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
  }
  void evalPoly; void mulRGB;
}
