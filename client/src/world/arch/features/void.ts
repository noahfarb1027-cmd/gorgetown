/**
 * Voids: a big rectangular opening straight through the massing over a height range — I.M. Pei's Johnson Museum,
 * whose top gallery bridges a sky-framing void between its core and a pier.
 *
 * Spec (loose `features` entry):
 *   { type: "void", side?: FeatureSide, at?: [x, z], w: number, y0: number, y1: number, soffit?: "#hex", floor?: "#hex" }
 *     y0 / y1: void floor and soffit, metres above the footprint's base (rec.base).
 *     `at` (campus x,z) picks the entry facade nearest that point (restricted to `side` when given) and the spot along it;
 *     otherwise the middle of the longest facade facing `side`. The void runs straight in along the facade normal to the
 *     first facade it meets on the far side (as a passage does).
 *
 * Both mouths become hole plans (DoorPlan.hole): the wall below y0 is emitted as usual (doors under the void are kept
 * and drawn there), nothing between y0..y1, the storeys resume above y1. A dip in the measured wall top over the mouth
 * is filled (the bridge above the void is solid). The void is lined from the entry mouth: floor, soffit, side walls.
 * Interior (roof-mesh) facades standing inside the void start at its soffit.
 * Collision: an elevated void changes nothing; a void whose floor is at grade is walkable like a passage
 * (Ctx.passages box + side-wall colliders).
 *
 * Extensions (Johnson Museum):
 *   cantilever?: { side: FeatureSide, depth: number, ribbon?: boolean }
 *       the bridge over the void (soffit y1 up to the wall top) runs on past the footprint: a box `depth` m proud of
 *       the `side` facade nearest the void, spanning that whole facade (its ends flush with the neighbouring walls),
 *       with a soffit underneath — the pier below stays where the footprint puts it. `ribbon` (default true) puts a
 *       long strip window and a row of slot windows on its outer face.
 *   split?: { at: [x, z], w?: number, depth?: number, y0?: number }
 *       a full-height shadow joint between two slabs of the core: the facade nearest `at` gets a dark recessed slot
 *       (w wide) from y0 (m above base, default grade) to the wall top, and the part of that facade beyond the joint
 *       (away from the void) stands `depth` m proud as a separate slab.
 */
import type { FeatureSide } from "../../types";
import type { Ctx, DoorPlan, Facade } from "../near";
import { colBox, evalPoly, minPoly } from "../near";
import { angDiff, lin, mulRGB, sideBearing } from "../util";
import { glassPoly } from "../windows";
import { cast } from "./passage";

type VoidSpec = {
  type: "void"; side?: FeatureSide; at?: [number, number]; w?: number; y0: number; y1: number; soffit?: string; floor?: string;
  cantilever?: { side: FeatureSide; depth: number; ribbon?: boolean };
  split?: { at: [number, number]; w?: number; depth?: number; y0?: number };
};
/** Planned extensions, carried on the entry mouth's DoorPlan. */
type VoidExt = {
  spec?: VoidSpec;
  cant?: { F: Facade; depth: number; y0: number; y1: number; ribbon: boolean };
  split?: { F: Facade; u: number; w: number; depth: number; y0: number; away: number };
};

/** Fill a dip in F's wall top over [a, b] (below y) with the lowest wall-top level there that clears y. */
function liftTop(F: Facade, a: number, b: number, y: number): boolean {
  if (minPoly(F.top, a, b) >= y) return true;
  let fill = Infinity;
  for (const v of [evalPoly(F.top, a), evalPoly(F.top, b)]) if (v >= y) fill = Math.min(fill, v);
  for (let k = 0; k < F.top.length; k += 2) if (F.top[k] > a && F.top[k] < b && F.top[k + 1] >= y) fill = Math.min(fill, F.top[k + 1]);
  if (!Number.isFinite(fill)) return false;
  const top = F.top.slice();
  for (let k = 0; k < top.length; k += 2) if (top[k] > a - 0.05 && top[k] < b + 0.05 && top[k + 1] < y) top[k + 1] = fill;
  F.top = top;
  const ys = top.filter((_, k) => k & 1);
  F.minTop = Math.min(...ys); F.maxTop = Math.max(...ys);
  return true;
}

export function planVoids(c: Ctx) {
  for (const f0 of c.style.features ?? []) {
    const f = f0 as unknown as VoidSpec;
    if (f.type !== "void" || !(f.y1 > f.y0)) continue;
    const w = f.w ?? 8, Y0 = c.rec.base + f.y0, Y1 = c.rec.base + f.y1;
    const want = f.side !== undefined ? sideBearing(f.side) : null;
    let A: Facade | null = null, uA = 0, bd = Infinity;
    for (const F of c.fac) {
      if (F.hole || F.len < w + 0.6) continue;
      if (want !== null && angDiff(F.bearing, want) > 50) continue;
      if (f.at) {
        const u = Math.max(0, Math.min(F.len, (f.at[0] - F.ax) * F.tx + (f.at[1] - F.az) * F.tz));
        const d = Math.hypot(F.ax + F.tx * u - f.at[0], F.az + F.tz * u - f.at[1]);
        if (d < bd) { bd = d; A = F; uA = u; }
      } else if (-F.len < bd) { bd = -F.len; A = F; uA = F.len / 2; }
    }
    if (!A) continue;
    uA = Math.max(w / 2 + 0.3, Math.min(A.len - w / 2 - 0.3, uA));
    const x0 = A.ax + A.tx * uA, z0 = A.az + A.tz * uA;
    const hit = cast(c, x0, z0, -A.nx, -A.nz, A);
    if (!hit || hit.t > 150) continue;
    const B = hit.F, L = hit.t;
    if (B.nx * A.nx + B.nz * A.nz > -0.6 || hit.u < w / 2 || hit.u > B.len - w / 2) continue;
    if (!liftTop(A, uA - w / 2, uA + w / 2, Y1 + 0.8) || !liftTop(B, hit.u - w / 2, hit.u + w / 2, Y1 + 0.8)) continue;
    const mk = (F: Facade, u: number, first: boolean): DoorPlan => {
      const a = Math.max(0, u - w / 2), b = Math.min(F.len, u + w / 2);
      const keep: DoorPlan[] = [], inner: DoorPlan[] = [];
      for (const d of F.doors) {
        if (d.b <= a || d.a >= b) keep.push(d);
        else if (d.a >= a && d.b <= b && !d.pass && !d.hole && d.thr + d.h < Y0 - 0.4) inner.push(d);
      }
      F.doors = keep;
      F.keep.push([a - 0.2, b + 0.2]);
      return { u, main: false, type: "double_door", w, h: Y1 - Y0, thr: Y0, a, b, bays: F.bays.filter((q) => q > a && q < b), covered: false, hole: { y0: Y0, y1: Y1, len: L, first, inner } };
    };
    const pa = mk(A, uA, true), pb = mk(B, hit.u, false);
    A.doors.push(pa); B.doors.push(pb);
    // roof-mesh walls standing inside the void start at its soffit (or vanish)
    c.ifac = c.ifac.filter((F) => {
      const mx = F.ax + F.tx * F.len / 2 - x0, mz = F.az + F.tz * F.len / 2 - z0;
      const u = mx * A!.tx + mz * A!.tz, d = mx * A!.nx + mz * A!.nz;
      if (Math.abs(u) > w / 2 + 0.3 || d > 0.3 || d < -L - 0.3) return true;
      if (F.maxTop <= Y1 + 0.3) return false;
      F.grd = F.grd.map((v, k) => (k & 1 ? Math.max(v, Y1) : v));
      F.lo = F.lo.map((v, k) => (k & 1 ? Math.max(v, Y1 - 0.02) : v));
      const gs = F.grd.filter((_, k) => k & 1);
      F.minG = Math.min(...gs); F.maxG = Math.max(...gs);
      return true;
    });
    // raw roof-mesh pieces (short wall scraps, a deck seen through a slot) inside the void are not drawn
    const roof = c.roof;
    if (c.roofSkip && roof) {
      const P = roof.positions, I = roof.indices;
      for (let t = 0; t < I.length; t += 3) {
        let mx = 0, mz = 0, my = Infinity;
        for (let j = 0; j < 3; j++) { const p = I[t + j] * 3; mx += P[p] / 3; mz += P[p + 2] / 3; my = Math.min(my, P[p + 1]); }
        const u = (mx - x0) * A.tx + (mz - z0) * A.tz, d = (mx - x0) * A.nx + (mz - z0) * A.nz;
        if (Math.abs(u) < w / 2 && d < 0 && d > -L && my < Y1 - 0.1) c.roofSkip[t / 3] = 1;
      }
    }
    // a void at grade is walkable
    const gA = evalPoly(A.grd, uA), gB = evalPoly(B.grd, hit.u);
    if (!c.far && Y0 < Math.min(gA, gB) + 1) {
      const y0 = Math.min(gA, gB) - 1;
      c.passages.push({ x: x0 - A.nx * L / 2, z: z0 - A.nz * L / 2, hx: w / 2, hz: L / 2 + 1.2, rot: Math.atan2(A.tz, A.tx), y0, y1: Y1 });
      c.mb.frame(A.ax, 0, A.az, A.tx, A.tz);
      colBox(c, uA - w / 2 - 0.6, uA - w / 2, -L, 0, y0, Y1);
      colBox(c, uA + w / 2, uA + w / 2 + 0.6, -L, 0, y0, Y1);
    }
    const ext = pa as DoorPlan & VoidExt;
    ext.spec = f;
    // the bridge cantilevers past the pier on `cantilever.side`: the facade facing that side nearest the void
    if (f.cantilever && f.cantilever.depth > 0) {
      const sb = sideBearing(f.cantilever.side), mx = x0 - A.nx * L / 2, mz = z0 - A.nz * L / 2;
      let C: Facade | null = null, cd = Infinity;
      for (const F of c.fac) {
        if (F.hole || F.len < 4 || angDiff(F.bearing, sb) > 50) continue;
        const d = Math.hypot(F.ax + F.tx * F.len / 2 - mx, F.az + F.tz * F.len / 2 - mz);
        if (d < cd) { cd = d; C = F; }
      }
      const top = C ? minPoly(C.top, 0, C.len) : 0;
      if (C && cd < 60 && top > Y1 + 2) ext.cant = { F: C, depth: f.cantilever.depth, y0: Y1, y1: top, ribbon: f.cantilever.ribbon !== false };
    }
    if (f.split) {
      const sw = f.split.w ?? 1.2, [sx, sz] = f.split.at;
      let S: Facade | null = null, su = 0, sd = Infinity;
      for (const F of c.fac) {
        if (F.hole || F.len < sw + 4) continue;
        const u = Math.max(sw / 2 + 0.3, Math.min(F.len - sw / 2 - 0.3, (sx - F.ax) * F.tx + (sz - F.az) * F.tz));
        const d = Math.hypot(F.ax + F.tx * u - sx, F.az + F.tz * u - sz);
        if (d < sd) { sd = d; S = F; su = u; }
      }
      if (S && sd < 8) {
        // the slab away from the void stands proud (on the void's own facade: the side away from the mouth)
        const away = S === A ? (su > uA ? 1 : -1) : su > S.len / 2 ? 1 : -1;
        S.keep.push([su - sw / 2 - 0.3, su + sw / 2 + 0.3]);
        ext.split = { F: S, u: su, w: sw, depth: f.split.depth ?? 0.9, y0: f.split.y0 !== undefined ? c.rec.base + f.split.y0 : -1e9, away };
      }
    }
  }
}

/** Bridge cantilever + slab joint (see the header). Frame state is left on the last facade drawn. */
function emitVoidExtras(c: Ctx, D: DoorPlan) {
  const { mb } = c, X = D as DoorPlan & VoidExt;
  const K = X.cant;
  if (K) {
    const F = K.F, W = mb.bucket(F.wallB), L = F.len, dp = K.depth;
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.uvU = F.u0; mb.noAO();
    mb.color(F.wallC);
    // front, ends, top; the soffit (bottom) is toned darker by box()
    mb.box(W, 0, L, K.y0, K.y1, 0, dp, 61);
    // soffit edge beam + a parapet lip on the roof edge
    mb.color(F.wallC, 0.9);
    mb.box(W, 0, L, K.y1, K.y1 + 0.6, dp - 0.4, dp, 29);
    if (K.ribbon && K.y1 - K.y0 > 5) {
      const P = mb.bucket("plain"), yr = K.y0 + (K.y1 - K.y0) * 0.38, hr = Math.min(1.9, (K.y1 - K.y0) * 0.16);
      // long strip window (dark frame recess + glass lit in mullion cells), then a row of slot windows above
      mb.color(lin("#3a3a38"));
      mb.box(P, 1.2, L - 1.2, yr - 0.12, yr + hr + 0.12, dp, dp + 0.02, 1);
      if (c.far) { mb.color(lin("#2c3a44")); mb.rect(P, 1.35, yr, L - 1.35, yr + hr, dp + 0.03); }
      else {
        const sv = mb.saveFrame();
        mb.shift(L / 2, yr, dp + 0.03);
        const o = { pts: [-(L - 2.7) / 2, 0, (L - 2.7) / 2, 0, (L - 2.7) / 2, hr, -(L - 2.7) / 2, hr] };
        const n = Math.max(1, Math.round((L - 2.7) / 1.6));
        glassPoly({ ...c.kit, mb }, o.pts, 0, "reflective_blue", hr, 0, false, undefined, { n, storey: 30, col0: Math.round(F.u0 / 1.6) % 1024 });
        mb.color(lin("#3a3a38"));
        for (let i = 1; i < n; i++) { const u = -(L - 2.7) / 2 + ((L - 2.7) * i) / n; mb.box(P, u - 0.04, u + 0.04, 0, hr, 0, 0.04, 1); }
        mb.restoreFrame(sv);
      }
      // a row of deep horizontal slot windows above the strip (the gallery's clerestory slots), lit at night
      const ys = yr + hr + 0.75, hs = Math.min(0.75, Math.max(0.35, (K.y1 - 0.6 - ys) * 0.6)), sw = 1.15, ns = Math.max(2, Math.floor((L - 2.4) / (sw + 0.6)));
      for (let i = 0; i < ns; i++) {
        const u = 1.2 + ((L - 2.4) * (i + 0.5)) / ns;
        // (the box's front face is solid: the recess is painted on it — shadowed soffit band, dark back, lit sill)
        mb.color(mulRGB(F.wallC, 0.2));
        mb.rect(P, u - sw / 2, ys, u + sw / 2, ys + hs, dp + 0.02);
        mb.color(mulRGB(F.wallC, 0.85));
        mb.rect(P, u - sw / 2, ys, u + sw / 2, ys + 0.07, dp + 0.025);
        if (c.far) { mb.color(lin("#3a3630")); mb.rect(mb.bucket("farglow"), u - sw / 2 + 0.15, ys + 0.12, u + sw / 2 - 0.15, ys + hs - 0.14, dp + 0.03); }
        else glassPoly({ ...c.kit, mb }, [u - sw / 2 + 0.15, ys + 0.12, u + sw / 2 - 0.15, ys + 0.12, u + sw / 2 - 0.15, ys + hs - 0.14, u - sw / 2 + 0.15, ys + hs - 0.14], dp + 0.03, "dark", hs - 0.26, ys + 0.12);
      }
    }
  }
  const S = X.split;
  if (S) {
    const F = S.F, W = mb.bucket(F.wallB), P = mb.bucket("plain");
    const a = S.u - S.w / 2, b = S.u + S.w / 2;
    const y0 = Math.max(S.y0, minPoly(F.grd, a, b) - 0.3), y1 = minPoly(F.top, a, b);
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.uvU = F.u0; mb.noAO();
    // the joint: a deep shadow slot
    mb.color(mulRGB(F.wallC, 0.22));
    mb.rect(P, a, y0, b, y1, 0.02);
    // the far slab stands proud: a skin `depth` in front of the wall from the joint to the facade's end
    const u0 = S.away > 0 ? b : 0, u1 = S.away > 0 ? F.len : a;
    const t0 = Math.max(y0, minPoly(F.grd, u0, u1) - 1), t1 = minPoly(F.top, u0, u1);
    if (u1 - u0 > 2 && t1 - t0 > 4) {
      mb.color(F.wallC);
      mb.box(W, u0, u1, t0, t1, 0, S.depth, 1 | 16 | (S.away > 0 ? 4 : 8));
    }
  }
}

/** Floor, soffit and side walls of a void, drawn from its entry mouth. Frame: facade F (u along, d outward). */
export function emitVoidLining(c: Ctx, F: Facade, D: DoorPlan) {
  const { mb } = c, H = D.hole!, L = H.len, l = D.a, r = D.b;
  const f = (D as DoorPlan & VoidExt).spec;
  const W = mb.bucket(F.wallB), P = mb.bucket("plain");
  mb.noAO();
  // side walls (inward-facing), a shade darker: they are mostly in shadow
  mb.color(F.wallC, 0.86);
  mb.box(W, l - 0.3, l, H.y0, H.y1, -L, 0, 8);
  mb.box(W, r, r + 0.3, H.y0, H.y1, -L, 0, 4);
  // soffit (box bottoms are toned darker already)
  mb.color(f?.soffit ? lin(f.soffit) : mulRGB(F.wallC, 0.95));
  mb.box(W, l, r, H.y1, H.y1 + 0.3, -L, 0, 32);
  // floor: a paved terrace / roof deck
  mb.color(lin(f?.floor ?? "#9b968b"));
  mb.box(P, l, r, H.y0 - 0.3, H.y0, -L, 0, 16);
  if (c.far || c.lite) { emitVoidExtras(c, D); return; }
  // a low parapet along both open edges of the floor
  mb.color(F.wallC, 0.95);
  mb.box(W, l, r, H.y0, H.y0 + 1.0, -0.35, 0, 31);
  mb.box(W, l, r, H.y0, H.y0 + 1.0, -L, -L + 0.35, 63);
  emitVoidExtras(c, D);
}
