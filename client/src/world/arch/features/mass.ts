/** Massing features: portico, colonnade, arcade, tower (+tops, clock, belfry), dome, chimneys, dormers, bay windows, canopy. */
import type { Feature, FeatureSide, RoofMesh, WindowSpec } from "../../types";
import type { Ctx, Facade } from "../near";
import { colBox, colCircle, evalPoly, rowBot } from "../near";
import { flatRuns, roofYAt } from "../roof";
import { angDiff, lin, pointInRing, sideBearing, type RGB } from "../util";
import { glazing, offset, outline, spandrels, type Outline } from "../windows";
import { extrasOf } from "../extras";
import { emitMansard } from "./mansard";
import { column, pediment, steps, type Order } from "./parts";
import { surfBox } from "../surfaces";

type F<T extends Feature["type"]> = Extract<Feature, { type: T }>;

export function pickFacade(c: Ctx, side: FeatureSide | undefined, minLen = 3): Facade | null {
  let best: Facade | null = null, bs = 0;
  const want = side === undefined ? null : sideBearing(side);
  for (const f of c.fac) {
    if (f.len < minLen) continue;
    const d = want === null ? 0 : angDiff(f.bearing, want);
    if (d > 62) continue;
    const sc = f.len * Math.cos((d * Math.PI) / 180) ** 2;
    if (sc > bs) { bs = sc; best = f; }
  }
  return best;
}

/** Principal axis + oriented bounding box of the footprint. */
export function obb(c: Ctx) {
  let ax = 1, az = 0, bl = 0;
  for (const f of c.fac) if (f.len > bl) { bl = f.len; ax = f.tx; az = f.tz; }
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const p of c.rec.ring) { const u = p[0] * ax + p[1] * az, v = -p[0] * az + p[1] * ax; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  return { ax, az, cx: cu * ax - cv * az, cz: cu * az + cv * ax, wu: u1 - u0, wv: v1 - v0 };
}

/** True when the building itself is a tower (small footprint, tall). */
export function isTowerBuilding(c: Ctx): boolean {
  const h = c.rec.eave - c.rec.base;
  return c.area < 320 && h > 2.3 * Math.sqrt(c.area) && !!c.style.features?.some((f) => f.type === "tower");
}

/**
 * Portico. Loose keys beyond the schema:
 *   at: [x, z]   pin it to the facade nearest that campus point (facing `side` when given) and to that spot along it;
 *                its width is then the spec's own, not clipped to that one wall segment
 *   antis: true  columns recessed between solid end walls (antae) carrying the entablature — Baker Lab, Bailey Hall
 *   bow: m       the column line, entablature and roof bow outward in a shallow curve by this much at the centre
 */
type PorticoSpec = F<"portico"> & { at?: [number, number]; antis?: boolean; bow?: number };
export function pinnedFacade(c: Ctx, side: FeatureSide | undefined, at: [number, number], minLen: number): [Facade, number] | null {
  const want = side === undefined ? null : sideBearing(side);
  let best: Facade | null = null, bu = 0, bd = Infinity;
  for (const F of c.fac) {
    if (F.len < minLen || F.hole) continue;
    if (want !== null && angDiff(F.bearing, want) > 62) continue;
    const u = Math.max(0, Math.min(F.len, (at[0] - F.ax) * F.tx + (at[1] - F.az) * F.tz));
    const d = Math.hypot(F.ax + F.tx * u - at[0], F.az + F.tz * u - at[1]);
    if (d < bd) { bd = d; best = F; bu = u; }
  }
  return best ? [best, bu] : null;
}

function portico(c: Ctx, f0: F<"portico">) {
  const f = f0 as PorticoSpec;
  let Fa: Facade | null, uPin: number | null = null;
  if (f.at) { const r = pinnedFacade(c, f.side, f.at, 2.5); Fa = r?.[0] ?? null; uPin = r?.[1] ?? null; }
  else Fa = pickFacade(c, f.side, 5);
  if (!Fa) return;
  const { mb } = c;
  const door = uPin === null ? Fa.doors.find((d) => d.main) ?? Fa.doors[0] : Fa.doors.find((d) => Math.abs(d.u - uPin!) < (f.width ?? 8) / 2);
  const N = Math.max(2, f.columns || 4), order: Order = f.order ?? "ionic";
  const floorY = door ? door.thr : uPin !== null ? Math.max(evalPoly(Fa.grd, uPin) + 0.3, Math.min(c.f0, evalPoly(Fa.grd, uPin) + 1.2)) : c.f0;
  const Htot = Math.max(3.2, f.height ?? Math.min(c.eave, Fa.minTop) - floorY - 0.1);
  const ent = Htot * (f.antis ? 0.2 : 0.17), colH = Htot - ent;
  const r = colH / (order === "doric" || order === "tuscan" ? 15 : 18);
  const W = uPin !== null ? f.width ?? (N - 1) * Math.max(2.2, colH * 0.34) + 4 * r : Math.min(Fa.len - 0.6, f.width ?? (N - 1) * Math.max(2.2, colH * 0.34) + 4 * r);
  const uc = uPin !== null ? uPin : Math.min(Fa.len - W / 2 - 0.3, Math.max(W / 2 + 0.3, door ? door.u : Fa.len / 2));
  const depth = f.depth ?? Math.max(2.2, Math.min(4.5, W * 0.2));
  const bow = Math.max(0, f.bow ?? 0);
  const g = evalPoly(Fa.grd, Math.max(0, Math.min(Fa.len, uc)));
  mb.frame(Fa.ax + Fa.tx * uc, 0, Fa.az + Fa.tz * uc, Fa.tx, Fa.tz);
  mb.noAO(); mb.extra(3, 20);
  const T = mb.bucket("trim"), segs = c.far ? 6 : c.lite ? 10 : 14;
  // bulge of the front line at u (0 at the ends, `bow` at the centre)
  const bulge = (u: number) => bow * Math.max(0, 1 - (2 * u / W) ** 2);
  mb.color(c.trimC, 0.93);
  steps(mb, "trim", -W / 2 - 0.35, W / 2 + 0.35, floorY, g, 0, depth + bow + 0.35, f.steps ?? 16);
  mb.color(c.trimC);
  // antae: solid end walls the full height of the order, the columns standing between them
  const tw = f.antis ? Math.max(1.2, Math.min(3, W * 0.09)) : 0;
  const c0 = -W / 2 + tw, c1 = W / 2 - tw;
  const y = floorY + colH;
  if (f.antis) {
    for (const sg of [-1, 1]) {
      const a = sg < 0 ? -W / 2 : c1, b = sg < 0 ? c0 : W / 2;
      mb.box(T, a, b, floorY, y, 0, depth, 61);
      colBox(c, a, b, 0, depth, floorY, y);
    }
    // the shadowed recess behind the columns: tall dark openings between them
    if (!c.far) {
      const P = mb.bucket("plain");
      mb.color(lin("#2c2b29"));
      const nG = N + 1, gw = (c1 - c0) / nG;
      for (let i = 0; i < nG; i++) { const u = c0 + gw * (i + 0.5), w = Math.min(gw * 0.55, 2.4); mb.box(P, u - w / 2, u + w / 2, floorY + 0.2, floorY + colH * 0.78, 0, 0.06, 1); }
      mb.color(c.trimC);
    }
  }
  for (let i = 0; i < N; i++) {
    const u = f.antis ? c0 + ((c1 - c0) * (i + 0.5)) / N : -W / 2 + 1.5 * r + ((W - 3 * r) * i) / (N - 1);
    const d = depth - 1.5 * r + bulge(u);
    column(mb, "trim", u, d, floorY, colH, r, order, segs);
    colCircle(c, u, d, r * 1.15, floorY, floorY + colH);
    if (!c.far && !f.antis && !bow && (i === 0 || i === N - 1)) mb.box(T, u - r, u + r, floorY, floorY + colH, 0, 0.1, 13);
  }
  // entablature, cornice and roof: straight, or in `nb` facets along the bow
  const nb = bow > 0.05 ? (c.far ? 4 : 10) : 1;
  for (let k = 0; k < nb; k++) {
    const a = -W / 2 + (W * k) / nb, b = -W / 2 + (W * (k + 1)) / nb, dm = depth + bulge((a + b) / 2);
    mb.box(T, a, b, y, y + ent * 0.68, 0, dm, 61);
    mb.color(c.trimC, 0.97);
    if (!c.far && !c.lite) mb.box(T, a - 0.02, b + 0.02, y + ent * 0.3, y + ent * 0.36, 0, dm + 0.03, 61);
    mb.color(c.trimC);
    const ext = k === 0 ? -0.28 : 0, ext1 = k === nb - 1 ? 0.28 : 0;
    mb.box(T, a + ext, b + ext1, y + ent * 0.68, y + ent, 0, dm + 0.28, 61);
    if (!c.far && !c.lite) { const n = Math.round((b - a) / 0.36); for (let i = 0; i < n; i++) { const u = a + ((i + 0.5) * (b - a)) / n; mb.box(T, u - 0.08, u + 0.08, y + ent * 0.54, y + ent * 0.68, dm, dm + 0.14, 45); } }
    if (f.pediment === false || nb > 1) { mb.color(c.roofC); mb.q(mb.bucket(c.roofB), a, y + ent + 0.01, dm, b, y + ent + 0.01, dm, b, y + ent + 0.01, 0, a, y + ent + 0.01, 0); mb.color(c.trimC); }
  }
  if (f.pediment !== false && nb === 1) pediment(mb, "trim", -W / 2 - 0.28, W / 2 + 0.28, y + ent, W * 0.21, 0, depth + 0.12, c.roofB, c.roofC);
  // antae attic: a plain parapet block over the whole frontispiece
  if (f.antis) mb.box(T, -W / 2 - 0.1, W / 2 + 0.1, y + ent, y + ent + Math.min(1.6, ent * 0.7), 0, depth + 0.1, 61);
  Fa.keep.push([uc - W / 2 - 0.5, uc + W / 2 + 0.5]);
}

function colonnade(c: Ctx, f: F<"colonnade">) {
  const Fa = pickFacade(c, f.side, 6);
  if (!Fa || c.n < 1) return;
  const { mb } = c, T = mb.bucket("trim");
  const floorY = c.f0, H = rowBot(c, 1) - floorY + 0.25, ent = 0.55, colH = H - ent, order = f.order ?? "doric";
  const r = colH / 16, depth = 2.6;
  const N = Math.max(2, f.columns ?? Math.round(Fa.len / 3.2) + 1);
  mb.frame(Fa.ax, 0, Fa.az, Fa.tx, Fa.tz);
  mb.noAO(); mb.extra(3, 20);
  mb.color(c.trimC, 0.92);
  mb.box(T, 0.2, Fa.len - 0.2, Fa.minG - 0.5, floorY, 0, depth + 0.3, 29);
  surfBox(mb, 0.2, Fa.len - 0.2, 0, depth + 0.3, floorY, Fa.minG - 0.5, undefined, 1.2); // walkable, stepless (surfaces.ts)
  mb.color(c.trimC);
  for (let i = 0; i < N; i++) { const u = 0.2 + 1.5 * r + ((Fa.len - 0.4 - 3 * r) * i) / (N - 1); column(mb, "trim", u, depth - 1.5 * r, floorY, colH, r, order, c.far ? 6 : c.lite ? 8 : 12); colCircle(c, u, depth - 1.5 * r, r * 1.15, floorY, floorY + colH); }
  mb.box(T, 0.2, Fa.len - 0.2, floorY + colH, floorY + H, 0, depth, 61);
  mb.box(T, 0.1, Fa.len - 0.1, floorY + H, floorY + H + 0.14, 0, depth + 0.2, 61);
  Fa.keep.push([0, Fa.len]);
}

/** Wall plane with arched openings between y0 and y1 at depth d (front face + soffits). */
function archWall(c: Ctx, bk: string, u0: number, u1: number, y0: number, y1: number, d: number, thick: number, ucs: number[], o: Outline, ys: number, backC?: RGB) {
  const { mb } = c, b = mb.bucket(bk);
  const yh = ys + o.h;
  if (ys > y0) mb.rect(b, u0, y0, u1, ys, d);
  mb.rect(b, u0, yh, u1, y1, d);
  let ue = u0;
  for (const uc of ucs) { mb.rect(b, ue, ys, uc - o.w / 2, yh, d); ue = uc + o.w / 2; }
  mb.rect(b, ue, ys, u1, yh, d);
  for (const uc of ucs) {
    const sv = mb.saveFrame();
    mb.shift(uc, ys, d); mb.uvU += uc; mb.uvV += ys;
    spandrels(mb, bk, o);
    const cr = mb.cr, cg = mb.cg, cb = mb.cb;
    mb.cr *= 0.85; mb.cg *= 0.85; mb.cb *= 0.85;
    mb.extrude(b, o.pts, true, -thick, 0, true);
    if (backC) { mb.color(backC); mb.fan(mb.bucket("plain"), o.pts, -thick); }
    mb.cr = cr; mb.cg = cg; mb.cb = cb;
    mb.restoreFrame(sv);
  }
}

function arcade(c: Ctx, f: F<"arcade">) {
  const Fa = pickFacade(c, f.side, 5);
  if (!Fa || c.n < 1) return;
  const { mb } = c;
  const floorY = c.f0, H = rowBot(c, 1) - floorY + 0.3, depth = 2.8;
  const nb = Math.max(1, Math.min(f.bays ?? Math.round(Fa.len / 3.4), Math.floor(Fa.len / 2.2)));
  const span = Math.min(Fa.len, nb * 3.6 + 0.8), u0 = (Fa.len - span) / 2, bw = (span - 0.8) / nb;
  const o = outline(f.arch === "pointed" ? "pointed" : "round", bw - 0.7, Math.min(H - 0.7, (bw - 0.7) * 1.6 + 0.6), c.lite ? 6 : 10);
  mb.frame(Fa.ax, 0, Fa.az, Fa.tx, Fa.tz); mb.uvU = Fa.u0;
  mb.aoGrade = (u) => evalPoly(Fa.grd, u); mb.aoTop = null; mb.aoEave = 1e4;
  mb.color(Fa.wallC);
  const ucs: number[] = [];
  for (let i = 0; i < nb; i++) ucs.push(u0 + 0.4 + bw * (i + 0.5));
  archWall(c, Fa.wallB, u0, u0 + span, Fa.minG - 0.5, floorY + H, depth, 0.55, ucs, o, floorY);
  { let ue = u0; for (const uc of ucs) { colBox(c, ue, uc - o.w / 2, depth - 0.55, depth, Fa.minG - 0.5, floorY + H); ue = uc + o.w / 2; } colBox(c, ue, u0 + span, depth - 0.55, depth, Fa.minG - 0.5, floorY + H); }
  const W = mb.bucket(Fa.wallB);
  mb.box(W, u0, u0 + span, Fa.minG - 0.5, floorY + H, 0, depth, 12);
  mb.noAO();
  mb.color(c.trimC);
  mb.box(mb.bucket("trim"), u0 - 0.06, u0 + span + 0.06, floorY + H, floorY + H + 0.16, 0, depth + 0.06, 61);
  mb.color(c.trimC, 0.9);
  mb.box(mb.bucket("trim"), u0, u0 + span, Fa.minG - 0.5, floorY, 0, depth - 0.55, 16);
  surfBox(mb, u0, u0 + span, 0, depth - 0.55, floorY, Fa.minG - 0.5, undefined, 1.2); // arcade floor (surfaces.ts)
  Fa.keep.push([u0 - 0.3, u0 + span + 0.3]);
}

function clockFace(c: Ctx, r: number, y: number, d: number) {
  const { mb } = c, P = mb.bucket("plain"), T = mb.bucket("trim");
  const n = c.far ? 10 : 24, pts: number[] = [], outer: number[] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push(Math.cos(a) * r, y + Math.sin(a) * r); outer.push(Math.cos(a) * r * 1.14, y + Math.sin(a) * r * 1.14); }
  mb.color(lin("#e9e3cf"));
  mb.fan(P, pts, d);
  mb.color(c.trimC, 0.8);
  mb.band(T, pts, outer, true, d + 0.03);
  if (c.far) return;
  mb.extrude(T, outer, true, 0, d + 0.03, false);
  mb.color(lin("#1d1d1f"));
  const bar = (a: number, r0: number, r1: number, t: number) => {
    const s = Math.sin(a), co = Math.cos(a), pu = co * t, pv = -s * t;
    mb.q(P, s * r0 + pu, y + co * r0 + pv, d + 0.012, s * r1 + pu, y + co * r1 + pv, d + 0.012, s * r1 - pu, y + co * r1 - pv, d + 0.012, s * r0 - pu, y + co * r0 - pv, d + 0.012);
  };
  for (let i = 0; i < 12; i++) bar((i / 12) * Math.PI * 2, r * 0.78, r * 0.93, r * 0.022);
  bar(Math.PI * 2 * (10.15 / 12), -r * 0.08, r * 0.5, r * 0.035);
  bar(Math.PI * 2 * (2 / 12), -r * 0.1, r * 0.82, r * 0.025);
}

/**
 * Height of a tower's top (pyramid / spire / dome / cupola) on a shaft of width w. Loose spec key `shaft` (m above the
 * footprint base) fixes the shaft top; a pointed top then rises from it to `h` (McGraw Tower: 38 m shaft, 13.5 m spire).
 */
function capH(f: F<"tower">, w: number): number {
  const sh = (f as { shaft?: number }).shaft;
  if (sh !== undefined && (f.top === "pyramid" || f.top === "spire")) return Math.max(w * 0.5, f.h - sh);
  return f.top === "pyramid" ? w * 0.95 : f.top === "spire" ? Math.min(w * 2.2, f.h * 0.42) : f.top === "dome" ? w * 0.5 : f.top === "cupola" ? w * 0.85 : 0;
}
/** Shaft top of a non-own tower snapped to a LiDAR spike (or the spec `shaft`). */
function towerShaftTop(c: Ctx, f: F<"tower">, lidarTop: number, topH: number): number {
  const sh = (f as { shaft?: number }).shaft;
  if (sh !== undefined) return Math.max(c.eave + 1.5, c.rec.base + sh);
  return Math.max(c.eave + 1.5, f.top === "crenellated" ? lidarTop - 1.3 : f.top === "flat" ? lidarTop : lidarTop - topH);
}

export interface TowerPlan { cx: number; cz: number; lidarTop: number; Fa: Facade | null; u: number; rim: { wu: number; wv: number; top: number } | null }

/**
 * Where a tower feature stands, snapped to the LiDAR: the spec gives a side or a point; the shell's roof mesh
 * usually contains the real tower as a tall spike. Find that spike near the requested place, centre the tower on it,
 * remember its height, and hide the mesh triangles it replaces (so the modelled tower doesn't fight the LiDAR one).
 */
export function planTower(c: Ctx, f: F<"tower">, skip: Uint8Array | null, roof: RoofMesh | null): TowerPlan {
  let cx = c.cx, cz = c.cz, Fa: Facade | null = null, u = 0, R = f.w * 1.4;
  if (Array.isArray(f.where)) { cx = f.where[0]; cz = f.where[1]; R = Math.max(6, f.w); }
  else if (f.where !== "center") {
    Fa = pickFacade(c, f.where as FeatureSide, 2);
    if (Fa) { u = Fa.len / 2; cx = Fa.ax + Fa.tx * u - Fa.nx * (f.w / 2 - 0.6); cz = Fa.az + Fa.tz * u - Fa.nz * (f.w / 2 - 0.6); R = Math.max(f.w * 1.2, Fa.len / 2); }
  }
  const field = c.roofField;
  let lidarTop = NaN;
  if (field) {
    // search the requested neighbourhood (along the facade for a side tower) for the highest spike
    let best = -Infinity, bx = cx, bz = cz;
    const pts: [number, number, number][] = [];
    const st = Math.max(0.8, Math.min(2, f.w / 4));
    for (let a = -R; a <= R; a += st) for (let b = -R; b <= R; b += st) {
      let x: number, z: number;
      if (Fa) { if (Math.abs(b) > f.w * 1.6) continue; x = cx + Fa.tx * a - Fa.nx * (b + f.w * 0.1); z = cz + Fa.tz * a - Fa.nz * (b + f.w * 0.1); }
      else { x = cx + a; z = cz + b; }
      const h = field.at(x, z);
      if (!Number.isFinite(h)) continue;
      pts.push([x, z, h]);
      if (h > best) { best = h; bx = x; bz = z; }
    }
    // a spike lower than both the building's top and the spec height is some other bump, not this tower
    if (best > c.eave + 3.5 && !(best < c.rec.top - 1.5 && best < c.rec.base + f.h * 0.8)) {
      // centre on the top of the spike (points within a few metres of the peak height near it)
      const lim = best - Math.max(2.5, f.w * 0.5);
      let sx = 0, sz = 0, n = 0;
      for (const [x, z, h] of pts) if (h > lim && Math.hypot(x - bx, z - bz) < f.w * 1.2) { sx += x; sz += z; n++; }
      // (loose `snap: false` keeps the spec position: a tower whose front is the facade itself, so the spike's centre
      // sits behind it — Teagle)
      if (n && (f as { snap?: boolean }).snap !== false) { cx = sx / n; cz = sz / n; }
      lidarTop = best;
      if (Fa) u = Math.max(0, Math.min(Fa.len, (cx - Fa.ax) * Fa.tx + (cz - Fa.az) * Fa.tz));
      if (skip && roof) {
        const P = roof.positions, I = roof.indices, hw = f.w / 2 + 0.9;
        const bb = obb(c);
        for (let t = 0; t < I.length; t += 3) {
          let mx = 0, mz = 0, my = -1e9;
          for (let j = 0; j < 3; j++) { const p = I[t + j] * 3; mx += P[p] / 3; mz += P[p + 2] / 3; my = Math.max(my, P[p + 1]); }
          const du = (mx - cx) * bb.ax + (mz - cz) * bb.az, dv = -(mx - cx) * bb.az + (mz - cz) * bb.ax;
          if (Math.abs(du) < hw && Math.abs(dv) < hw && my > c.eave + 1) skip[t / 3] = 1;
        }
      }
    }
  }
  // rim tower: the footprint ring itself rises to the spike (the tower's walls are outer facades). Clamp those
  // facade tops to the shaft top and let tower() add only the applied parts (belfry, clock, cornice, top).
  let rim: TowerPlan["rim"] = null;
  if (Number.isFinite(lidarTop)) {
    const bb = obb(c), pts: [number, number][] = [];
    for (const p of c.rec.rim ?? []) {
      if (p[2] < lidarTop - 1.5) continue;
      const du = (p[0] - cx) * bb.ax + (p[1] - cz) * bb.az, dv = -(p[0] - cx) * bb.az + (p[1] - cz) * bb.ax;
      if (Math.abs(du) < f.w * 1.3 && Math.abs(dv) < f.w * 1.3) pts.push([du, dv]);
    }
    if (pts.length >= 3) {
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (const [a, b] of pts) { u0 = Math.min(u0, a); u1 = Math.max(u1, a); v0 = Math.min(v0, b); v1 = Math.max(v1, b); }
      // a sliver of rim (the footprint only grazes the tower, the rest of it rises from the roof mesh) is not the
      // tower's own walls: keep the modelled tower at spec width, but still cut the sliver down to the shaft top
      const narrow = Math.min(u1 - u0, v1 - v0) < f.w * 0.6;
      if (u1 - u0 > 2 && v1 - v0 > 2) {
        const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
        if (!narrow) { cx += mu * bb.ax - mv * bb.az; cz += mu * bb.az + mv * bb.ax; }
        const w = narrow ? f.w : Math.min(u1 - u0, v1 - v0);
        const topH = capH(f, w);
        const top = towerShaftTop(c, f, lidarTop, topH);
        const box = narrow ? { wu: Math.max(f.w, u1 - u0) + 2 * Math.abs(mu), wv: Math.max(f.w, v1 - v0) + 2 * Math.abs(mv), top } : { wu: u1 - u0, wv: v1 - v0, top };
        if (!narrow) rim = box;
        for (const F of c.fac) {
          if (F.interior) continue;
          for (let k = 0; k < F.top.length; k += 2) {
            const x = F.ax + F.tx * F.top[k], z = F.az + F.tz * F.top[k];
            const du = (x - cx) * bb.ax + (z - cz) * bb.az, dv = -(x - cx) * bb.az + (z - cz) * bb.ax;
            if (Math.abs(du) <= box.wu / 2 + 0.3 && Math.abs(dv) <= box.wv / 2 + 0.3 && F.top[k + 1] > top) F.top[k + 1] = top;
          }
          const ys = F.top.filter((_, k) => k & 1);
          F.minTop = Math.min(...ys); F.maxTop = Math.max(...ys);
        }
      }
    }
  }
  return { cx, cz, lidarTop, Fa, u, rim };
}

function tower(c: Ctx, f: F<"tower">, own: boolean, shape?: "round" | "octagonal", plan?: TowerPlan) {
  const { mb, rec } = c;
  const bb = obb(c);
  let cx = c.cx, cz = c.cz, wu = f.w, wv = f.w, baseY = c.eave - 1, visY = c.eave;
  const ax = bb.ax, az = bb.az;
  let applied = false;
  if (own) { cx = bb.cx; cz = bb.cz; wu = bb.wu; wv = bb.wv; baseY = rec.base - 0.7; visY = rec.base; }
  else {
    const P = plan ?? planTower(c, f, null, null);
    cx = P.cx; cz = P.cz;
    if (P.rim) { applied = true; wu = P.rim.wu; wv = P.rim.wv; }
    if (P.Fa) { const Fa = P.Fa; baseY = Fa.minG - 0.7; visY = Fa.maxG; Fa.keep.push([P.u - f.w / 2 - 0.3, P.u + f.w / 2 + 0.3]); }
  }
  const w = Math.min(wu, wv);
  const pointed = f.top === "pyramid" || f.top === "spire";
  let topH = capH(f, w);
  const shaft = (f as { shaft?: number }).shaft;
  let shaftTop = rec.base + Math.max(f.h, 4) - topH;
  if (own) { shaftTop = shaft !== undefined ? rec.base + shaft : rec.eave; if (pointed) topH = Math.min(Math.max(rec.base + f.h - shaftTop, w * 0.7), w * 2.4); }
  else {
    const lt = plan?.lidarTop ?? NaN;
    if (plan?.rim) shaftTop = plan.rim.top;
    else if (shaft !== undefined) shaftTop = rec.base + shaft;
    else if (Number.isFinite(lt)) shaftTop = f.top === "crenellated" ? lt - 1.3 : f.top === "flat" ? lt - 0.2 : lt - topH;
    if (shaftTop < c.eave + 1.5) shaftTop = c.eave + Math.max(2.5, f.w * 0.5);
  }
  if (applied) visY = Math.max(visY, c.f0);
  const applied0 = applied;
  if (shape && !own && !applied) { roundTower(c, f, cx, cz, w / 2, baseY, visY, shaftTop, topH, shape); return; }
  if (!c.far) c.colliders.push({ x: cx, z: cz, hx: wu / 2 + 0.12, hz: wv / 2 + 0.12, rot: Math.atan2(az, ax), y0: baseY, y1: shaftTop });
  const gothic = c.style.archetype === "collegiate_gothic" || c.style.archetype === "victorian_gothic" || c.style.archetype === "tudor";
  const T = mb.bucket("trim"), W = mb.bucket(c.wallB);
  const visH = shaftTop - visY;
  const faces: [number, number, number, number][] = [[ax, az, wu, wv], [-az, ax, wv, wu], [-ax, -az, wu, wv], [az, -ax, wv, wu]]; // normal, face width, depth across
  // a rim tower's own walls come from the footprint facades, but the LiDAR rim often covers only one or two of its
  // faces (a gate tower rising from a range): faces with no facade under them get a full modelled wall above the eave
  const covered = (nx: number, nz: number, fw: number, dp: number) => {
    const y = (shaftTop + Math.max(c.eave, visY)) / 2;
    let hit = 0;
    for (let i = -2; i <= 2; i++) {
      const px = cx + nx * dp / 2 + nz * (i / 2.5) * (fw / 2) * -1, pz = cz + nz * dp / 2 + nx * (i / 2.5) * (fw / 2);
      if (c.fac.some((F) => { if (F.interior || F.nx * nx + F.nz * nz < 0.9) return false; const u = (px - F.ax) * F.tx + (pz - F.az) * F.tz, d = (px - F.ax) * F.nx + (pz - F.az) * F.nz; return Math.abs(d) < 0.9 && u > -0.3 && u < F.len + 0.3 && evalPoly(F.top, Math.max(0, Math.min(F.len, u))) > y; })) hit++;
    }
    return hit >= 3;
  };
  for (const [nx, nz, fwRaw, dp] of faces) {
    const fw = fwRaw;
    const applied = applied0 && covered(nx, nz, fwRaw, dp);
    mb.frameFacing(cx + nx * (dp / 2 + (applied ? 0.04 : 0)), 0, cz + nz * (dp / 2 + (applied ? 0.04 : 0)), nx, nz);
    mb.aoGrade = own ? () => visY : null; mb.aoTop = null; mb.aoEave = 1e4;
    if (!own) mb.extra(20, 20);
    mb.color(c.wallC);
    const hw = fw / 2;
    let yTop = shaftTop;
    // belfry band
    const dial = (f as { dial?: number }).dial;
    let by0 = shaftTop, cy = dial ? shaftTop - dial * 2.3 : shaftTop - fw * 0.45;
    if (f.belfry && visH > 6) {
      const hb = Math.min(fw * 1.05, visH * 0.3), n = fw > 5.5 ? 3 : 2;
      const ow = (fw * 0.74) / n - 0.25, gap = (fw * 0.74) / n;
      by0 = shaftTop - hb - Math.min(1.2, fw * 0.14);
      const o = outline(gothic ? "pointed" : "round", ow, hb, c.far ? 4 : c.lite ? 6 : 10);
      const ucs: number[] = [];
      for (let i = 0; i < n; i++) ucs.push((i - (n - 1) / 2) * gap);
      if (c.far || applied) { if (!applied) mb.rect(W, -hw, by0, hw, shaftTop, 0); mb.color(lin("#23262a")); for (const u of ucs) mb.rect(mb.bucket("plain"), u - ow / 2, by0, u + ow / 2, by0 + hb * 0.9, 0.03); mb.color(c.wallC); }
      else {
        archWall(c, c.wallB, -hw, hw, by0, shaftTop, 0, 0.7, ucs, o, by0, lin("#1b1e22"));
        // louvres + stone surrounds
        for (const u of ucs) {
          const sv = mb.saveFrame(); mb.shift(u, by0, 0);
          mb.color(lin("#3a3d40"));
          const nl = c.lite ? 0 : Math.floor(o.spring / 0.45);
          for (let i = 1; i <= nl; i++) mb.q(mb.bucket("plain"), -ow / 2, i * 0.45 - 0.16, -0.3, ow / 2, i * 0.45 - 0.16, -0.3, ow / 2, i * 0.45, -0.5, -ow / 2, i * 0.45, -0.5);
          mb.color(c.trimC);
          const path: number[] = [];
          for (let i = 1; i < o.pts.length / 2; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1]);
          path.push(o.pts[0], o.pts[1]);
          const outer = path.map((v, i) => (i & 1 ? (v > o.spring ? o.spring + (v - o.spring) * (1 + 0.4 / (hb - o.spring)) : v) : v * (1 + 0.4 / ow)));
          mb.band(T, path, outer, false, 0.04);
          mb.restoreFrame(sv);
        }
        mb.color(c.trimC);
        mb.box(T, -hw - 0.1, hw + 0.1, by0 - 0.25, by0, 0, 0.1, 61);
      }
      yTop = by0 - (c.far ? 0 : 0.0);
      cy = by0 - fw * 0.42;
    }
    mb.color(c.wallC);
    // body with a few slit windows (real openings) below the clock
    // loose `dial` (m radius) for a small dial high on a broad tower (Teagle); otherwise sized to the face
    const clockR = (f as { dial?: number }).dial ?? Math.min(fw * 0.3, 3.2);
    const bodyTop = yTop;
    let y = baseY;
    if (!c.far && !applied && visH > 12) {
      // gate / dormitory towers (no clock, no belfry, broad): a stack of stone-mullioned windows, one per storey
      const big = fw >= 7 && !f.clock && !f.belfry;
      const so = big ? outline("rect", Math.min(3.2, fw * 0.36), 1.6, 4) : outline(gothic ? "pointed" : "round", Math.min(0.7, fw * 0.1), 2.0, 6);
      const lim = (f.clock ? cy - clockR * 1.3 : bodyTop) - (big ? 2.4 : 3.2);
      for (let sy = (applied0 ? Math.max(visY, c.eave + 0.5) : visY) + (big ? 3.2 : Math.min(5, visH * 0.2)); sy < lim; sy += big ? 3.4 : Math.max(5, visH * 0.16)) {
        mb.rect(W, -hw, y, hw, sy, 0);
        archWall(c, c.wallB, -hw, hw, sy, sy + 2.6, 0, big ? 0.3 : 0.45, [0], so, sy + 0.2 + (big ? 0.4 : 0), lin("#1b2024"));
        if (big) {
          mb.color(c.trimC);
          const T2 = mb.bucket("trim"), ow = so.w, y0 = sy + 0.6;
          for (const k of [-1, 1]) mb.box(T2, k * ow / 6 - 0.07, k * ow / 6 + 0.07, y0, y0 + so.h, -0.2, 0.0, 13);
          mb.box(T2, -ow / 2 - 0.12, ow / 2 + 0.12, y0 - 0.12, y0, 0, 0.08, 61);
          mb.box(T2, -ow / 2 - 0.15, ow / 2 + 0.15, y0 + so.h, y0 + so.h + 0.14, 0, 0.12, 61);
          mb.color(c.wallC);
        }
        y = sy + 2.6;
      }
    }
    mb.color(c.wallC);
    if (!applied) mb.rect(W, -hw, y, hw, bodyTop, 0);
    if (f.clock) clockFace(c, clockR, cy, 0.08);
    if (!c.far) {
      mb.color(c.trimC);
      mb.box(T, -hw - 0.16, hw + 0.16, shaftTop - 0.4, shaftTop, 0, 0.16, 61);
      mb.box(T, -hw - 0.24, hw + 0.24, shaftTop, shaftTop + 0.14, -0.3, 0.24, 61);
      if (visH > 14) { const ym = visY + visH * 0.45; mb.box(T, -hw - 0.07, hw + 0.07, ym, ym + 0.22, 0, 0.07, 61); }
      // corner strips (clasping buttresses)
      mb.color(c.wallC, 0.97);
      const cw = Math.min(0.9, fw * 0.12);
      if (!applied) for (const sg of [-1, 1]) mb.box(W, sg > 0 ? hw - cw : -hw - 0.12, sg > 0 ? hw + 0.12 : -hw + cw, baseY, shaftTop - 0.4, 0, 0.12, 13);
    }
    // crenellation
    if (f.top === "crenellated") {
      mb.color(c.wallC);
      mb.box(W, -hw, hw, shaftTop, shaftTop + 0.6, -0.35, 0, 31);
      const n = Math.max(2, Math.round(fw / 1.7)), st = fw / n;
      for (let i = 0; i <= n; i++) { const u = -hw + i * st, a = Math.max(-hw, u - st * 0.27), b = Math.min(hw, u + st * 0.27); mb.box(W, a, b, shaftTop + 0.6, shaftTop + 1.35, -0.35, 0, 31); mb.color(c.trimC); mb.box(T, a - 0.04, b + 0.04, shaftTop + 1.35, shaftTop + 1.45, -0.39, 0.04, 61); mb.color(c.wallC); }
    }
  }
  // cap + top
  mb.identity(cx, 0, cz); mb.noAO();
  const R = mb.bucket(c.roofB);
  const corner = (su: number, sv: number, o: number): [number, number] => [cx + ax * su * (wu / 2 + o) - az * sv * (wv / 2 + o), cz + az * su * (wu / 2 + o) + ax * sv * (wv / 2 + o)];
  const cs = [corner(-1, -1, 0), corner(1, -1, 0), corner(1, 1, 0), corner(-1, 1, 0)];
  mb.color(c.roofC, 0.9);
  {
    const i0 = R.nv;
    for (const p of cs) mb.wv(R, p[0], shaftTop + 0.05, p[1], 0, 1, 0, p[0], p[1]);
    // ensure upward winding
    const cr = (cs[1][0] - cs[0][0]) * (cs[2][1] - cs[0][1]) - (cs[1][1] - cs[0][1]) * (cs[2][0] - cs[0][0]);
    if (cr < 0) mb.quadI(R, i0, i0 + 1, i0 + 2, i0 + 3); else mb.quadI(R, i0, i0 + 3, i0 + 2, i0 + 1);
  }
  if (pointed) {
    const L = f as F<"tower"> & TowerCapKeys;
    const form = L.cap ?? (f.top === "spire" ? "pyramid" : "pyramid");
    capRoof(c, cx, cz, ax, az, wu, wv, shaftTop + 0.14, form === "mansard" ? Math.max(topH, w * 1.1) : topH, form, L);
  } else if (f.top === "dome" || f.top === "cupola") {
    mb.identity(cx, 0, cz);
    const r = f.top === "dome" ? w * 0.47 : w * 0.26, dh = f.top === "dome" ? 0.4 : w * 0.42, y0 = shaftTop + 0.1;
    mb.color(c.trimC);
    mb.lathe(mb.bucket("trim"), 0, 0, [r * 1.04, y0, r * 1.04, y0 + dh * 0.9, r * 1.1, y0 + dh * 0.9, r * 1.1, y0 + dh], f.top === "cupola" ? 8 : c.far ? 8 : 16);
    domeShell(c, r, y0 + dh, c.roofC, c.roofB, true);
  }
}


/**
 * Loose tower keys (spec `features[].tower`): the cap's shape, colour and dressing.
 *   cap: "pyramid" (default for top pyramid/spire) | "mansard" (steep truncated pyramid, flat top) | "wedge" (steep hip
 *        with a short ridge)
 *   roof_color / roof_material: the cap's own finish (verdigris copper on a slate-roofed building)
 *   roof_bands: ["#hex", "#hex", …] horizontal bands of alternating slate colours
 *   cresting: iron cresting along the flat top / ridge;  oculus: round dormer on each face of the cap
 */
interface TowerCapKeys { cap?: "pyramid" | "mansard" | "wedge"; roof_color?: string; roof_material?: string; roof_bands?: string[]; cresting?: boolean; oculus?: boolean }

function capRoof(c: Ctx, cx: number, cz: number, ax: number, az: number, wu: number, wv: number, by: number, topH: number, form: "pyramid" | "mansard" | "wedge", L: TowerCapKeys) {
  const { mb } = c;
  const R = mb.bucket(L.roof_material ? "r:" + L.roof_material : c.roofB);
  const baseC = L.roof_color ? lin(L.roof_color) : c.roofC;
  const bands = (L.roof_bands ?? []).map((h) => lin(h));
  const o = 0.32, hu = wu / 2 + o, hv = wv / 2 + o, m = Math.min(hu, hv);
  // top rectangle half-extents (along u, v) and height
  let tu = 0, tv = 0, th = topH;
  if (form === "mansard") { tu = Math.max(0.3, hu - m * 0.62); tv = Math.max(0.3, hv - m * 0.62); th = topH * 0.8; }
  else if (form === "wedge") { if (hu >= hv) tu = Math.max(0.4, hu - hv * 0.9); else tv = Math.max(0.4, hv - hu * 0.9); }
  const P = (su: number, sv: number, eu: number, ev: number, y: number): [number, number, number] => [cx + ax * su * eu - az * sv * ev, y, cz + az * su * eu + ax * sv * ev];
  const nb = bands.length ? Math.max(4, Math.round(th / 1.1)) : 1;
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const [su0, sv0] = corners[i], [su1, sv1] = corners[(i + 1) % 4];
    for (let k = 0; k < nb; k++) {
      const t0 = k / nb, t1 = (k + 1) / nb;
      const lerp = (t: number) => [hu + (tu - hu) * t, hv + (tv - hv) * t, by + th * t];
      const [a0u, a0v, y0] = lerp(t0), [a1u, a1v, y1] = lerp(t1);
      const A = P(su0, sv0, a0u, a0v, y0), B = P(su1, sv1, a0u, a0v, y0), C = P(su1, sv1, a1u, a1v, y1), D = P(su0, sv0, a1u, a1v, y1);
      // outward normal from the face
      const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      const mx = (A[0] + B[0]) / 2 - cx, mz = (A[2] + B[2]) / 2 - cz;
      const flip = nx * mx + nz * mz < 0;
      if (flip) { nx = -nx; ny = -ny; nz = -nz; }
      mb.color(bands.length ? bands[k % bands.length] : baseC, i & 1 ? 0.97 : 1);
      const el = Math.hypot(B[0] - A[0], B[2] - A[2]), sl = th / nb;
      const i0 = R.nv;
      mb.wv(R, A[0], A[1], A[2], nx, ny, nz, 0, k * sl); mb.wv(R, B[0], B[1], B[2], nx, ny, nz, el, k * sl);
      mb.wv(R, C[0], C[1], C[2], nx, ny, nz, el, (k + 1) * sl); mb.wv(R, D[0], D[1], D[2], nx, ny, nz, 0, (k + 1) * sl);
      if (flip) mb.quadI(R, i0, i0 + 3, i0 + 2, i0 + 1); else mb.quadI(R, i0, i0 + 1, i0 + 2, i0 + 3);
    }
  }
  const top = by + th;
  if (form === "mansard") {
    // flat top (lead / dark slate) with a little rim
    mb.color(baseC, 0.8);
    const q = corners.map(([su, sv]) => P(su, sv, tu, tv, top));
    const i0 = R.nv;
    for (const p of q) mb.wv(R, p[0], p[1], p[2], 0, 1, 0, p[0], p[2]);
    const cr = (q[1][0] - q[0][0]) * (q[2][2] - q[0][2]) - (q[1][2] - q[0][2]) * (q[2][0] - q[0][0]);
    if (cr < 0) mb.quadI(R, i0, i0 + 1, i0 + 2, i0 + 3); else mb.quadI(R, i0, i0 + 3, i0 + 2, i0 + 1);
  }
  if (c.far) return;
  const dark = lin("#26282a"), Pl = mb.bucket("plain");
  // cresting: rail + spikes around the flat top, or along the ridge
  if (L.cresting && form !== "pyramid") {
    mb.color(dark);
    const sides: [[number, number], [number, number]][] = form === "mansard" ? [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]] : [[[-1, -1], [1, 1]]];
    for (const [[su0, sv0], [su1, sv1]] of sides) {
      const a = P(su0, sv0, tu, tv, top), b = P(su1, sv1, tu, tv, top);
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < 0.3) continue;
      mb.frame(a[0], 0, a[2], (b[0] - a[0]) / len, (b[2] - a[2]) / len);
      mb.box(Pl, 0, len, top + 0.55, top + 0.62, -0.03, 0.03, 63);
      const ns = Math.max(2, Math.round(len / 0.35));
      for (let j = 0; j <= ns; j++) { const u = (len * j) / ns; mb.box(Pl, u - 0.025, u + 0.025, top, top + (j % 2 ? 0.75 : 1.05), -0.025, 0.025, 15); }
    }
    // corner finials
    for (const [su, sv] of form === "mansard" ? corners : [[-1, -1], [1, 1]] as [number, number][]) { const p = P(su, sv, tu, tv, top); mb.identity(p[0], 0, p[2]); mb.lathe(Pl, 0, 0, [0.07, top, 0.05, top + 1.1, 0.12, top + 1.2, 0, top + 1.45], 6); }
  } else if (form === "pyramid") {
    mb.identity(cx, 0, cz); mb.color(lin("#3b4a44"));
    mb.lathe(Pl, 0, 0, [0.09, top - 0.3, 0.05, top + 0.9, 0.16, top + 1.0, 0.0, top + 1.25], 6);
  }
  // round dormers (oculi) on each face of a mansard / wedge
  if (L.oculus) {
    const r = Math.min(0.55, m * 0.18), yo = by + th * 0.4;
    for (const [nu, nv] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as [number, number][]) {
      const t = 0.4, ex = nu ? hu + (tu - hu) * t : hv + (tv - hv) * t, nxw = ax * nu - az * nv, nzw = az * nu + ax * nv;
      mb.frameFacing(cx + nxw * (ex + 0.05), 0, cz + nzw * (ex + 0.05), nxw, nzw);
      mb.color(c.trimC);
      const T = mb.bucket("trim");
      mb.box(T, -r - 0.18, r + 0.18, yo - r - 0.35, yo + r * 0.3, -0.6, 0.1, 13);
      const ring: number[] = [], outer: number[] = [];
      for (let j = 0; j < 14; j++) { const a = (j / 14) * Math.PI * 2; ring.push(Math.cos(a) * r, yo + r * 0.3 + Math.sin(a) * r); outer.push(Math.cos(a) * (r + 0.16), yo + r * 0.3 + Math.sin(a) * (r + 0.16)); }
      mb.band(T, ring, outer, true, 0.12);
      mb.color(dark); mb.fan(Pl, ring, 0.1);
    }
  }
}

/** Rooftop exhaust / fume stacks (lab buildings): a row of slim cylinders along the roof's long axis. */
function stacks(c: Ctx, roof: RoofMesh | null) {
  const st = extrasOf(c.style).stacks;
  if (!st) return;
  const { mb, rec } = c;
  const bb = obb(c), n = st.count;
  const P = mb.bucket("plain"), col = lin(st.color);
  const rows = st.rows ?? (n > 6 && bb.wv > 18 ? 2 : 1), per = Math.ceil(n / rows);
  // centre of the row(s): the spec's `at` (campus x, z) or the building's centre
  const cx = st.at ? st.at[0] : bb.cx, cz = st.at ? st.at[1] : bb.cz;
  let k = 0;
  for (let j = 0; j < rows && k < n; j++) for (let i = 0; i < per && k < n; i++, k++) {
    let x: number, z: number;
    if (st.at) {
      // placed row: `span` m along `dir` (default the long axis) through `at`, rows 2.5 m apart
      const dx = st.dir === "x" ? 1 : st.dir === "z" ? 0 : bb.ax, dz = st.dir === "x" ? 0 : st.dir === "z" ? 1 : bb.az;
      const o = per === 1 ? 0 : (i / (per - 1) - 0.5) * (st.span ?? per * st.r * 5), sv = rows === 1 ? 0 : (j - (rows - 1) / 2) * 2.5;
      x = cx + dx * o - dz * sv; z = cz + dz * o + dx * sv;
    } else {
      const t = per === 1 ? 0.15 : (i / (per - 1) - 0.5) * (st.span !== undefined ? st.span / Math.max(1, bb.wu) : Math.min(0.7, (per * st.r * 5) / Math.max(1, bb.wu)));
      const sv = rows === 1 ? 0.12 : (j ? 0.22 : -0.22);
      x = cx + bb.ax * t * bb.wu - bb.az * sv * bb.wv; z = cz + bb.az * t * bb.wu + bb.ax * sv * bb.wv;
    }
    if (!pointInRing(x, z, rec.ring)) continue;
    let ry = c.roofField ? c.roofField.at(x, z) : roofYAt(roof, x, z);
    if (!Number.isFinite(ry)) ry = c.eave;
    const h = st.h * (st.span !== undefined ? 0.8 + 0.4 * ((k * 0.618) % 1) : 0.9 + 0.2 * ((k * 0.618) % 1)), r = st.r;
    mb.identity(x, 0, z); mb.noAO();
    mb.color(col);
    mb.lathe(P, 0, 0, [r * 1.25, ry - 0.2, r * 1.25, ry + 0.5, r, ry + 0.62, r, ry + h, r * 1.08, ry + h, r * 1.08, ry + h + 0.18], c.far ? 6 : 10);
    if (!c.far) { mb.color(lin("#2a2b2c")); mb.lathe(P, 0, 0, [r * 0.85, ry + h + 0.17, 0, ry + h + 0.17], 8); }
  }
}

/** Round / octagonal tower or turret: lathed shaft, a few windows, conical / crenellated / domed top. */
function roundTower(c: Ctx, f: F<"tower">, cx: number, cz: number, r: number, baseY: number, visY: number, shaftTop: number, topH: number, shape: "round" | "octagonal") {
  const { mb } = c;
  const segs = shape === "octagonal" ? 8 : c.far ? 8 : c.lite ? 14 : 20;
  const W = mb.bucket(c.wallB), T = mb.bucket("trim"), P = mb.bucket("plain");
  mb.identity(cx, 0, cz); mb.noAO();
  mb.aoGrade = null;
  mb.color(c.wallC);
  mb.lathe(W, 0, 0, [r, baseY, r, shaftTop], segs, 0, Math.PI * 2, 1);
  if (!c.far) c.colliders.push({ x: cx, z: cz, r, y0: baseY, y1: shaftTop });
  if (!c.far) {
    mb.color(c.trimC);
    mb.lathe(T, 0, 0, [r + 0.12, shaftTop - 0.45, r + 0.12, shaftTop], segs);
    const visH = shaftTop - visY;
    // small arched windows on four sides, staggered up the shaft
    const ww = Math.min(0.8, r * 0.45), wh = Math.min(1.9, visH * 0.18);
    const o = outline("round", ww, wh, 6);
    for (let q = 0; q < 4; q++) {
      const a = (q / 4) * Math.PI * 2 + 0.4, nx = Math.sin(a), nz = Math.cos(a);
      for (let y = visY + 2.5 + (q % 2) * 1.5; y + wh < shaftTop - 1.2; y += Math.max(3.4, visH * 0.3)) {
        mb.frameFacing(cx + nx * (r + 0.01), 0, cz + nz * (r + 0.01), nx, nz);
        mb.color(lin("#1c2024"));
        mb.fan(P, o.pts.map((v, i) => (i & 1 ? v + y : v)), 0.05);
        mb.color(c.trimC);
        const path: number[] = []; for (let i = 1; i < o.pts.length / 2; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1] + y); path.push(o.pts[0], o.pts[1] + y);
        mb.band(T, path, offset(path, 0.12, false), false, 0.08);
      }
    }
    mb.identity(cx, 0, cz);
  }
  const R = mb.bucket(c.roofB);
  if (f.top === "pyramid" || f.top === "spire") {
    mb.color(c.roofC);
    const h = Math.max(topH, r * (f.top === "spire" ? 3 : 1.6));
    mb.lathe(R, 0, 0, [r + 0.35, shaftTop, 0.02, shaftTop + h], segs);
    if (!c.far) { mb.color(lin("#3b4a44")); mb.lathe(P, 0, 0, [0.08, shaftTop + h - 0.2, 0.04, shaftTop + h + 0.9, 0, shaftTop + h + 1.0], 6); }
  } else if (f.top === "crenellated") {
    mb.color(c.wallC);
    mb.lathe(W, 0, 0, [r + 0.25, shaftTop - 0.6, r + 0.25, shaftTop + 0.6], segs);
    const nm = Math.max(6, Math.round((Math.PI * 2 * r) / 1.6));
    for (let i = 0; i < nm; i++) {
      const a = (i / nm) * Math.PI * 2, nx = Math.sin(a), nz = Math.cos(a);
      mb.frameFacing(cx + nx * (r + 0.25), 0, cz + nz * (r + 0.25), nx, nz);
      mb.box(W, -0.4, 0.4, shaftTop + 0.6, shaftTop + 1.3, -0.4, 0, 31);
    }
    mb.identity(cx, 0, cz);
    mb.color(c.roofC, 0.85); mb.lathe(R, 0, 0, [r, shaftTop + 0.3, 0, shaftTop + 0.3], segs);
  } else if (f.top === "dome" || f.top === "cupola") {
    domeShell(c, r * 1.02, shaftTop, c.roofC, c.roofB, true);
  } else {
    mb.color(c.trimC);
    mb.lathe(T, 0, 0, [r + 0.2, shaftTop, r + 0.2, shaftTop + 0.3, 0, shaftTop + 0.3], segs);
  }
}

function domeShell(c: Ctx, r: number, y0: number, col: RGB, bk: string, finial: boolean) {
  const { mb } = c, segs = c.far ? 10 : c.lite ? 14 : 20, rings = c.far ? 4 : 7;
  const prof: number[] = [];
  for (let i = 0; i <= rings; i++) { const a = (i / rings) * Math.PI * 0.5; prof.push(Math.cos(a) * r, y0 + Math.sin(a) * r * 0.98); }
  mb.color(col);
  mb.lathe(mb.bucket(bk), 0, 0, prof, segs);
  if (finial && !c.far) { mb.color(lin("#3b4a44")); mb.lathe(mb.bucket("plain"), 0, 0, [r * 0.06, y0 + r * 0.95, r * 0.04, y0 + r * 1.2, r * 0.09, y0 + r * 1.24, 0, y0 + r * 1.36], 6); }
}

/**
 * Dome fitted to the LiDAR roof (loose keys on a `dome` feature): { fit: "lidar", saucer?: true, cresting?: "#hex" }.
 * The measured roof inside the circle is dropped (planned in makeCtx so the far LOD drops it too); the dome springs
 * from the measured height at its rim and rises to the measured crown. `saucer` = a low elliptical cap (Bailey Hall),
 * otherwise a hemisphere scaled to the crown height.
 */
type DomeSpec = F<"dome"> & { fit?: "lidar"; saucer?: boolean; cresting?: string };
export interface DomePlan { x: number; z: number; r: number; y0: number; yt: number }
export function planDomes(c: Ctx, roof: RoofMesh, skip: Uint8Array): Map<number, DomePlan> {
  const out = new Map<number, DomePlan>();
  (c.style.features ?? []).forEach((f0, fi) => {
    const f = f0 as DomeSpec;
    if (f.type !== "dome" || f.fit !== "lidar") return;
    const x = Array.isArray(f.where) ? f.where[0] : c.cx, z = Array.isArray(f.where) ? f.where[1] : c.cz, R = Math.max(2, f.radius);
    const ys: number[] = [];
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, y = roofYAt(roof, x + Math.sin(a) * R * 0.94, z + Math.cos(a) * R * 0.94); if (Number.isFinite(y)) ys.push(y); }
    let yt = -Infinity;
    const P = roof.positions, I = roof.indices;
    for (let v = 0; v < P.length; v += 3) if (Math.hypot(P[v] - x, P[v + 2] - z) < R * 0.7) yt = Math.max(yt, P[v + 1]);
    if (ys.length < 6 || !Number.isFinite(yt)) return;
    ys.sort((p, q) => p - q);
    const y0 = ys[Math.floor(ys.length * 0.35)];
    if (yt - y0 < 1) return;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, d = I[t + 2] * 3;
      if (Math.hypot((P[a] + P[b] + P[d]) / 3 - x, (P[a + 2] + P[b + 2] + P[d + 2]) / 3 - z) < R * 0.99) skip[t / 3] = 1;
    }
    out.set(fi, { x, z, r: R, y0, yt });
  });
  return out;
}

function fittedDome(c: Ctx, f: DomeSpec, D: DomePlan) {
  const { mb } = c;
  mb.identity(D.x, 0, D.z); mb.noAO();
  const R = D.r, H = D.yt - D.y0, segs = c.far ? 14 : c.lite ? 24 : 36, rings = c.far ? 4 : 9;
  // eave ring: cornice the dome springs from
  mb.color(c.trimC);
  mb.lathe(mb.bucket("trim"), 0, 0, [R + 0.05, D.y0 - 0.9, R + 0.45, D.y0 - 0.25, R + 0.45, D.y0, R * 0.995, D.y0 + 0.08], segs);
  const prof: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const a = (i / rings) * Math.PI * 0.5;
    // saucer: elliptical section, steep at the rim, flat at the crown
    prof.push(R * Math.cos(a), D.y0 + H * (f.saucer === false ? Math.sin(a) : Math.sin(a) ** 0.85));
  }
  prof[prof.length - 2] = 0;
  mb.color(f.color ? lin(f.color) : c.roofC);
  mb.lathe(mb.bucket(c.roofB), 0, 0, prof, segs);
  if (!c.far) {
    // ribs: standing seams radiating from the crown
    if (!c.lite) {
      mb.color(f.color ? lin(f.color) : c.roofC, 0.82);
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2, sv = mb.saveFrame();
        mb.rotate((ang * 180) / Math.PI);
        for (let i = 0; i < rings; i++) {
          const a0 = (i / rings) * Math.PI * 0.5, a1 = ((i + 1) / rings) * Math.PI * 0.5;
          const r0 = R * Math.cos(a0), r1 = R * Math.cos(a1), y0 = D.y0 + H * Math.sin(a0) ** 0.85 + 0.02, y1 = D.y0 + H * Math.sin(a1) ** 0.85 + 0.02;
          mb.q(mb.bucket(c.roofB), -0.07, y0, r0, 0.07, y0, r0, 0.07, y1 + 0.08, r1, -0.07, y1 + 0.08, r1);
        }
        mb.restoreFrame(sv);
      }
    }
    // pale cresting ring near the crown + a small lantern disc
    const rc = R * 0.32, yc = D.y0 + H * Math.sin(Math.acos(0.32)) ** 0.85;
    mb.color(lin(f.cresting, "#e6dfcc"));
    mb.lathe(mb.bucket("trim"), 0, 0, [rc + 0.1, yc - 0.1, rc + 0.1, yc + 0.75, rc - 0.15, yc + 0.75, rc - 0.15, yc + 0.5], segs);
    mb.lathe(mb.bucket("trim"), 0, 0, [R * 0.09, D.yt - 0.05, R * 0.09, D.yt + 0.7, R * 0.11, D.yt + 0.8, 0, D.yt + 0.95], 10);
  }
}

function dome(c: Ctx, f: F<"dome">, roof: RoofMesh | null, plan?: DomePlan) {
  if (plan) { fittedDome(c, f as DomeSpec, plan); return; }
  const { mb } = c;
  const p = Array.isArray(f.where) ? f.where : [c.cx, c.cz];
  const r = Math.max(1, f.radius);
  let y0 = roofYAt(roof, p[0], p[1]);
  if (Number.isNaN(y0)) y0 = c.eave; else y0 = Math.min(y0, c.eave + r * 0.6) - 0.3;
  mb.identity(p[0], 0, p[1]); mb.noAO();
  const dh = r * 0.32;
  mb.color(c.trimC);
  mb.lathe(mb.bucket("trim"), 0, 0, [r * 1.03, y0, r * 1.03, y0 + dh, r * 1.09, y0 + dh, r * 1.09, y0 + dh + 0.18, r, y0 + dh + 0.18], c.far ? 10 : 20);
  const col = f.color ? lin(f.color) : c.roofC;
  const yd = y0 + dh + 0.18;
  if (f.lantern) {
    domeShell(c, r, yd, col, c.roofB, false);
    const lr = r * 0.2, ly = yd + r * 0.94;
    mb.color(c.trimC);
    mb.lathe(mb.bucket("trim"), 0, 0, [lr, ly, lr, ly + lr * 1.8, lr * 1.15, ly + lr * 1.8, lr * 1.15, ly + lr * 2], 8);
    const sv = mb.saveFrame(); mb.restoreFrame(sv);
    const c2 = { ...c } as Ctx;
    domeShellAt(c2, lr * 1.05, ly + lr * 2, col);
  } else domeShell(c, r, yd, col, c.roofB, true);
}
function domeShellAt(c: Ctx, r: number, y0: number, col: RGB) { domeShell(c, r, y0, col, c.roofB, true); }

function chimneys(c: Ctx, f: F<"chimneys">, roof: RoofMesh | null) {
  const { mb, rec } = c;
  const n = Math.min(8, f.count ?? 2), bb = obb(c);
  const brick = c.wallB.startsWith("w:brick") || c.wallB === "w:llenroc" || c.wallB === "w:bluestone_ashlar";
  const bk = brick ? c.wallB : "w:brick_red", col = brick ? c.wallC : lin("#7d4a3a");
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.28 : (i / (n - 1) - 0.5) * 0.74, side = (i % 2 ? 1 : -1) * (n > 2 ? 0.2 : 0.0);
    const x = bb.cx + bb.ax * t * bb.wu - bb.az * side * bb.wv, z = bb.cz + bb.az * t * bb.wu + bb.ax * side * bb.wv;
    if (!pointInRing(x, z, rec.ring)) continue;
    let ry = roofYAt(roof, x, z);
    if (Number.isNaN(ry)) ry = c.eave;
    const top = Math.min(ry + 4.5, Math.max(rec.top + 0.7, ry + 1.3));
    mb.frame(x, 0, z, bb.ax, bb.az); mb.noAO();
    mb.color(col);
    mb.box(mb.bucket(bk), -0.5, 0.5, ry - 0.8, top, -0.33, 0.33, 15);
    mb.color(c.trimC, 0.9);
    mb.box(mb.bucket("trim"), -0.57, 0.57, top, top + 0.14, -0.4, 0.4, 63);
    mb.color(lin("#2a2a2a"));
    mb.box(mb.bucket("plain"), -0.3, 0.3, top + 0.14, top + 0.3, -0.18, 0.18, 31);
  }
}

function sashSpec(c: Ctx): WindowSpec {
  return { type: "rect_sash", w: 0.8, h: 1.2, spacing: 2, frame: c.style.windows.frame ?? "#eeeae0", glass: c.style.windows.glass === "leaded" ? "leaded" : "dark", surround: "none" };
}

function dormers(c: Ctx, f: F<"dormers">, roof: RoofMesh | null) {
  const { mb, rec } = c;
  const pitch = rec.roof?.pitch ?? 0;
  if (!roof || pitch < 18 || c.far) return;
  const tanp = Math.tan((Math.min(60, pitch) * Math.PI) / 180);
  const cands: { F: Facade; u: number; y: number }[] = [];
  for (const Fa of c.fac) {
    if (Fa.len < 5) continue;
    for (const [u0, u1, y] of flatRuns(Fa)) {
      if (u1 - u0 < 4) continue;
      const um = (u0 + u1) / 2, px = Fa.ax + Fa.tx * um - Fa.nx * 2.2, pz = Fa.az + Fa.tz * um - Fa.nz * 2.2;
      const ry = roofYAt(roof, px, pz);
      if (Number.isNaN(ry) || ry < y + 0.9) continue; // not an eave side
      const n = Math.max(1, Math.floor((u1 - u0) / Math.max(4.2, Fa.s * 2 || 5)));
      for (let i = 0; i < n; i++) cands.push({ F: Fa, u: u0 + ((i + 0.5) * (u1 - u0)) / n, y });
    }
  }
  const want = Math.min(cands.length, f.count ?? Math.min(10, cands.length));
  const stepN = cands.length / (want || 1);
  const spec = sashSpec(c), sideC = c.roofC, gab = f.kind !== "shed";
  for (let k = 0; k < want; k++) {
    const { F: Fa, u, y } = cands[Math.floor(k * stepN + stepN / 2)];
    const inset = 0.7, w = 1.3, hW = 1.25, rise = gab ? (f.kind === "gothic" ? 0.95 : 0.6) : 0.25;
    const yb = y + inset * tanp * 0.9;
    const L = Math.min(5, (hW + rise) / tanp + 0.3);
    mb.frame(Fa.ax + Fa.tx * u - Fa.nx * inset, 0, Fa.az + Fa.tz * u - Fa.nz * inset, Fa.tx, Fa.tz);
    mb.noAO(); mb.extra(20, 20);
    const P = mb.bucket("plain"), R = mb.bucket(c.roofB);
    mb.color(c.trimC);
    // front
    mb.rect(P, -w / 2, yb - 0.1, w / 2, yb + hW, 0);
    if (gab) mb.t3(P, -w / 2, yb + hW, 0, w / 2, yb + hW, 0, 0, yb + hW + rise, 0);
    const o = outline("rect", w - 0.4, hW - 0.3);
    const sv = mb.saveFrame(); mb.shift(0, yb + 0.12, 0.015); glazing(c.kit, o, spec, 0, {}); mb.restoreFrame(sv);
    // cheeks
    mb.color(sideC, 0.92);
    const Lc = Math.min(L, hW / tanp);
    mb.t3(R, w / 2, yb - 0.1, 0, w / 2, yb + hW, -Lc, w / 2, yb + hW, 0);
    mb.t3(R, -w / 2, yb - 0.1, 0, -w / 2, yb + hW, 0, -w / 2, yb + hW, -Lc);
    // roof
    mb.color(c.roofC);
    const e = 0.14, f0 = 0.16;
    if (gab) {
      const Lr = Math.min(L + 0.4, (hW + rise) / tanp);
      mb.q(R, 0, yb + hW + rise + 0.04, f0, 0, yb + hW + rise + 0.04, -Lr, -w / 2 - e, yb + hW - 0.03, -Lc, -w / 2 - e, yb + hW - 0.03, f0);
      mb.q(R, 0, yb + hW + rise + 0.04, -Lr, 0, yb + hW + rise + 0.04, f0, w / 2 + e, yb + hW - 0.03, f0, w / 2 + e, yb + hW - 0.03, -Lc);
    } else mb.q(R, -w / 2 - e, yb + hW, f0, w / 2 + e, yb + hW, f0, w / 2 + e, yb + hW + rise + 0.5, -Lc - 0.6, -w / 2 - e, yb + hW + rise + 0.5, -Lc - 0.6);
  }
}

function bayWindows(c: Ctx, f: F<"bay_windows">) {
  const { mb } = c;
  if (c.n < 1 || c.far) return;
  const fs = f.side !== undefined ? [pickFacade(c, f.side, 4)].filter(Boolean) as Facade[] : c.fac.filter((q) => q.len > 7).sort((a, b) => b.len - a.len).slice(0, 2);
  let left = f.count ?? 2;
  const spec = { ...sashSpec(c), w: 0.7, h: 1.5 };
  for (const Fa of fs) {
    const us = Fa.bays.length ? Fa.bays.filter((_, i) => i % 3 === 1 || Fa.bays.length < 3) : [Fa.len / 2];
    for (const u of us) {
      if (left-- <= 0) return;
      if (Fa.keep.some(([a, b]) => u + 1.6 > a && u - 1.6 < b)) continue;
      const W = Math.min(3.0, Math.max(2.2, Fa.s * 0.9)), d = 0.85, wf = W * 0.52, stor = Math.min(c.n, 2);
      const y0 = Math.min(c.f0, evalPoly(Fa.grd, u) + 0.3) - 0.9, y1 = rowBot(c, stor) - 0.25;
      const ox = Fa.ax + Fa.tx * u, oz = Fa.az + Fa.tz * u;
      const pts: [number, number][] = [[-W / 2, 0], [-wf / 2, d], [wf / 2, d], [W / 2, 0]];
      mb.noAO(); mb.extra(3, 20);
      for (let i = 0; i < 3; i++) {
        const a = pts[i], b = pts[i + 1];
        const wx0 = ox + Fa.tx * a[0] + Fa.nx * a[1], wz0 = oz + Fa.tz * a[0] + Fa.nz * a[1], wx1 = ox + Fa.tx * b[0] + Fa.nx * b[1], wz1 = oz + Fa.tz * b[0] + Fa.nz * b[1];
        const L = Math.hypot(wx1 - wx0, wz1 - wz0);
        mb.frame(wx0, 0, wz0, (wx1 - wx0) / L, (wz1 - wz0) / L);
        mb.color(c.trimC);
        mb.rect(mb.bucket("trim"), 0, y0, L, y1, 0);
        for (let k = 0; k < stor; k++) {
          const ww = Math.min(L - 0.3, i === 1 ? L - 0.36 : 0.75), o = outline("rect", ww, Math.min(1.55, rowBot(c, k + 1) - rowBot(c, k) - 1.25));
          const sv = mb.saveFrame(); mb.shift(L / 2, rowBot(c, k) + 0.85, 0.015); glazing(c.kit, o, { ...spec, w: ww }, 0, {}); mb.restoreFrame(sv);
        }
      }
      mb.frame(ox, 0, oz, Fa.tx, Fa.tz);
      colBox(c, -W / 2, W / 2, 0, d, y0, y1);
      const R = mb.bucket(c.roofB);
      mb.color(c.roofC);
      mb.q(R, -W / 2 - 0.1, y1, 0, -wf / 2 - 0.08, y1, d + 0.1, wf / 2 + 0.08, y1, d + 0.1, W / 2 + 0.1, y1, 0);
      mb.q(R, -wf / 2 - 0.08, y1, d + 0.1, -wf / 2, y1 + 0.5, 0, wf / 2, y1 + 0.5, 0, wf / 2 + 0.08, y1, d + 0.1);
      mb.t3(R, -W / 2 - 0.1, y1, 0, -wf / 2, y1 + 0.5, 0, -wf / 2 - 0.08, y1, d + 0.1);
      mb.t3(R, W / 2 + 0.1, y1, 0, wf / 2 + 0.08, y1, d + 0.1, wf / 2, y1 + 0.5, 0);
      Fa.keep.push([u - W / 2 - 0.2, u + W / 2 + 0.2]);
    }
  }
}

function canopy(c: Ctx, f: F<"canopy">) {
  const Fa = pickFacade(c, f.side, 3);
  if (!Fa) return;
  const { mb } = c, P = mb.bucket("plain");
  const door = Fa.doors.find((d) => d.main) ?? Fa.doors[0];
  const u = door ? door.u : Fa.len / 2, W = Math.min(Fa.len - 0.4, f.width ?? 7), d = 2.8;
  const g = evalPoly(Fa.grd, u), y = (door ? door.thr + door.h : g + 2.8) + 0.4;
  mb.frame(Fa.ax + Fa.tx * u, 0, Fa.az + Fa.tz * u, Fa.tx, Fa.tz); mb.noAO();
  mb.color(lin(c.style.trim?.color, "#a5a8aa"));
  mb.box(P, -W / 2, W / 2, y, y + 0.22, 0, d, 61);
  for (const sg of [-1, 1]) { mb.box(P, sg * (W / 2 - 0.25) - 0.07, sg * (W / 2 - 0.25) + 0.07, g - 0.3, y, d - 0.35, d - 0.21, 15); colCircle(c, sg * (W / 2 - 0.25), d - 0.28, 0.12, g - 0.3, y); }
}

/** Features that must exist before walls are emitted (they reserve facade ranges or replace the shell). */
export function massFeatures(c: Ctx, roof: RoofMesh | null, own: boolean) {
  const X = extrasOf(c.style);
  const feats = c.style.features ?? [];
  for (let fi = 0; fi < feats.length; fi++) {
    const f = feats[fi] as Feature | { type: "turret"; where?: FeatureSide | [number, number]; w?: number; h?: number; top?: string };
    try {
      if ((f as { type: string }).type === "mansard") { if (!own) emitMansard(c); continue; }
      if (f.type === "turret") { const t = f as { where?: FeatureSide | [number, number]; w?: number; h?: number; top?: string }; tower(c, { type: "tower", where: t.where ?? "N", w: t.w ?? 3.5, h: t.h ?? c.eave - c.rec.base + 5, top: (t.top as F<"tower">["top"]) ?? "spire" }, false, "round"); continue; }
      switch (f.type) {
        case "portico": portico(c, f); break;
        case "colonnade": if (!c.far) colonnade(c, f); break;
        case "arcade": if (!c.far) arcade(c, f); break;
        case "tower": tower(c, f, own, X.round.get(fi), c.towerPlans?.get(fi)); own = false; break;
        case "stair_tower": tower(c, { type: "tower", where: f.where, w: 4.6, h: c.eave - c.rec.base + 2.6, top: "flat" }, false); break;
        case "dome": dome(c, f, roof, c.domePlans?.get(fi)); break;
        case "chimneys": if (!c.far && !X.stacks) chimneys(c, f, roof); break;
        case "dormers": dormers(c, f, roof); break;
        case "bay_windows": bayWindows(c, f); break;
        case "canopy": if (!c.far) canopy(c, f); break;
        default: break; // facade features are handled in facade.ts; cantilever in features/cantilever.ts; sign is not modelled yet
      }
    } catch (e) { console.warn("arch feature", f.type, c.rec.id, e); }
  }
  try { if (!own) stacks(c, roof); } catch (e) { console.warn("arch stacks", c.rec.id, e); }
  c.mb.noAO();
}
