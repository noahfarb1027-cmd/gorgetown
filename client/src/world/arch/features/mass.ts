/** Massing features: portico, colonnade, arcade, tower (+tops, clock, belfry), dome, chimneys, dormers, bay windows, canopy. */
import type { Feature, FeatureSide, RoofMesh, WindowSpec } from "../../types";
import type { Ctx, Facade } from "../near";
import { evalPoly, rowBot } from "../near";
import { flatRuns, roofYAt } from "../roof";
import { angDiff, lin, pointInRing, sideBearing, type RGB } from "../util";
import { glazing, outline, spandrels, type Outline } from "../windows";
import { column, pediment, steps, type Order } from "./parts";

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

function portico(c: Ctx, f: F<"portico">) {
  const Fa = pickFacade(c, f.side, 5);
  if (!Fa) return;
  const { mb } = c;
  const door = Fa.doors.find((d) => d.main) ?? Fa.doors[0];
  const N = Math.max(2, f.columns || 4), order: Order = f.order ?? "ionic";
  const floorY = door ? door.thr : c.f0;
  const Htot = Math.max(3.2, f.height ?? Math.min(c.eave, Fa.minTop) - floorY - 0.1);
  const ent = Htot * 0.17, colH = Htot - ent;
  const r = colH / (order === "doric" || order === "tuscan" ? 15 : 18);
  const W = Math.min(Fa.len - 0.6, f.width ?? (N - 1) * Math.max(2.2, colH * 0.34) + 4 * r);
  const uc = Math.min(Fa.len - W / 2 - 0.3, Math.max(W / 2 + 0.3, door ? door.u : Fa.len / 2));
  const depth = f.depth ?? Math.max(2.2, Math.min(4.5, W * 0.2));
  const g = evalPoly(Fa.grd, uc);
  mb.frame(Fa.ax + Fa.tx * uc, 0, Fa.az + Fa.tz * uc, Fa.tx, Fa.tz);
  mb.noAO(); mb.extra(3, 20);
  const T = mb.bucket("trim"), segs = c.far ? 6 : c.lite ? 10 : 14;
  mb.color(c.trimC, 0.93);
  steps(mb, "trim", -W / 2 - 0.35, W / 2 + 0.35, floorY, g, 0, depth + 0.35, f.steps ?? 16);
  mb.color(c.trimC);
  for (let i = 0; i < N; i++) {
    const u = -W / 2 + 1.5 * r + ((W - 3 * r) * i) / (N - 1);
    column(mb, "trim", u, depth - 1.5 * r, floorY, colH, r, order, segs);
    if (!c.far && (i === 0 || i === N - 1)) mb.box(T, u - r, u + r, floorY, floorY + colH, 0, 0.1, 13);
  }
  const y = floorY + colH;
  mb.box(T, -W / 2, W / 2, y, y + ent * 0.68, 0, depth, 61);
  mb.color(c.trimC, 0.97);
  if (!c.far && !c.lite) mb.box(T, -W / 2 - 0.02, W / 2 + 0.02, y + ent * 0.3, y + ent * 0.36, 0, depth + 0.03, 61);
  mb.color(c.trimC);
  mb.box(T, -W / 2 - 0.28, W / 2 + 0.28, y + ent * 0.68, y + ent, 0, depth + 0.28, 61);
  if (!c.far && !c.lite) { const n = Math.round(W / 0.36); for (let i = 0; i < n; i++) { const u = -W / 2 + ((i + 0.5) * W) / n; mb.box(T, u - 0.08, u + 0.08, y + ent * 0.54, y + ent * 0.68, depth, depth + 0.14, 45); } }
  if (f.pediment !== false) pediment(mb, "trim", -W / 2 - 0.28, W / 2 + 0.28, y + ent, W * 0.21, 0, depth + 0.12, c.roofB, c.roofC);
  else { mb.color(c.roofC); mb.q(mb.bucket(c.roofB), -W / 2, y + ent + 0.01, depth, W / 2, y + ent + 0.01, depth, W / 2, y + ent + 0.01, 0, -W / 2, y + ent + 0.01, 0); }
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
  mb.color(c.trimC);
  for (let i = 0; i < N; i++) column(mb, "trim", 0.2 + 1.5 * r + ((Fa.len - 0.4 - 3 * r) * i) / (N - 1), depth - 1.5 * r, floorY, colH, r, order, c.far ? 6 : c.lite ? 8 : 12);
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
  const W = mb.bucket(Fa.wallB);
  mb.box(W, u0, u0 + span, Fa.minG - 0.5, floorY + H, 0, depth, 12);
  mb.noAO();
  mb.color(c.trimC);
  mb.box(mb.bucket("trim"), u0 - 0.06, u0 + span + 0.06, floorY + H, floorY + H + 0.16, 0, depth + 0.06, 61);
  mb.color(c.trimC, 0.9);
  mb.box(mb.bucket("trim"), u0, u0 + span, Fa.minG - 0.5, floorY, 0, depth - 0.55, 16);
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

function tower(c: Ctx, f: F<"tower">, own: boolean) {
  const { mb, rec } = c;
  const bb = obb(c);
  let cx = c.cx, cz = c.cz, wu = f.w, wv = f.w, baseY = c.eave - 1, visY = c.eave;
  const ax = bb.ax, az = bb.az;
  if (own) { cx = bb.cx; cz = bb.cz; wu = bb.wu; wv = bb.wv; baseY = rec.base - 0.7; visY = rec.base; }
  else if (Array.isArray(f.where)) { cx = f.where[0]; cz = f.where[1]; }
  else if (f.where !== "center") {
    const Fa = pickFacade(c, f.where as FeatureSide, 2);
    if (Fa) { const u = Fa.len / 2; cx = Fa.ax + Fa.tx * u - Fa.nx * (f.w / 2 - 0.6); cz = Fa.az + Fa.tz * u - Fa.nz * (f.w / 2 - 0.6); baseY = Fa.minG - 0.7; visY = Fa.maxG; Fa.keep.push([u - f.w / 2 - 0.3, u + f.w / 2 + 0.3]); }
  }
  const w = Math.min(wu, wv);
  const pointed = f.top === "pyramid" || f.top === "spire";
  let topH = f.top === "pyramid" ? w * 0.95 : f.top === "spire" ? Math.min(w * 2.2, f.h * 0.42) : f.top === "dome" ? w * 0.5 : f.top === "cupola" ? w * 0.85 : 0;
  let shaftTop = rec.base + Math.max(f.h, 4) - topH;
  if (own) { shaftTop = rec.eave; if (pointed) topH = Math.min(Math.max(rec.base + f.h - shaftTop, w * 0.7), w * 2.4); }
  else if (shaftTop < c.eave + 1.5) shaftTop = c.eave + Math.max(2.5, f.w * 0.5);
  const gothic = c.style.archetype === "collegiate_gothic" || c.style.archetype === "victorian_gothic" || c.style.archetype === "tudor";
  const T = mb.bucket("trim"), W = mb.bucket(c.wallB);
  const visH = shaftTop - visY;
  const faces: [number, number, number, number][] = [[ax, az, wu, wv], [-az, ax, wv, wu], [-ax, -az, wu, wv], [az, -ax, wv, wu]]; // normal, face width, depth across
  for (const [nx, nz, fwRaw, dp] of faces) {
    const fw = fwRaw;
    mb.frameFacing(cx + nx * dp / 2, 0, cz + nz * dp / 2, nx, nz);
    mb.aoGrade = own ? () => visY : null; mb.aoTop = null; mb.aoEave = 1e4;
    if (!own) mb.extra(20, 20);
    mb.color(c.wallC);
    const hw = fw / 2;
    let yTop = shaftTop;
    // belfry band
    let by0 = shaftTop, cy = shaftTop - fw * 0.45;
    if (f.belfry && visH > 6) {
      const hb = Math.min(fw * 1.05, visH * 0.3), n = fw > 5.5 ? 3 : 2;
      const ow = (fw * 0.74) / n - 0.25, gap = (fw * 0.74) / n;
      by0 = shaftTop - hb - Math.min(1.2, fw * 0.14);
      const o = outline(gothic ? "pointed" : "round", ow, hb, c.far ? 4 : c.lite ? 6 : 10);
      const ucs: number[] = [];
      for (let i = 0; i < n; i++) ucs.push((i - (n - 1) / 2) * gap);
      if (c.far) { mb.rect(W, -hw, by0, hw, shaftTop, 0); mb.color(lin("#23262a")); for (const u of ucs) mb.rect(mb.bucket("plain"), u - ow / 2, by0, u + ow / 2, by0 + hb * 0.9, 0.03); mb.color(c.wallC); }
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
    const clockR = Math.min(fw * 0.3, 3.2);
    const bodyTop = yTop;
    let y = baseY;
    if (!c.far && visH > 12) {
      const so = outline(gothic ? "pointed" : "round", Math.min(0.7, fw * 0.1), 2.0, 6);
      const lim = (f.clock ? cy - clockR * 1.3 : bodyTop) - 3.2;
      for (let sy = visY + Math.min(5, visH * 0.2); sy < lim; sy += Math.max(5, visH * 0.16)) {
        mb.rect(W, -hw, y, hw, sy, 0);
        archWall(c, c.wallB, -hw, hw, sy, sy + 2.6, 0, 0.45, [0], so, sy + 0.2, lin("#16181b"));
        y = sy + 2.6;
      }
    }
    mb.color(c.wallC);
    mb.rect(W, -hw, y, hw, bodyTop, 0);
    if (f.clock) clockFace(c, clockR, cy, 0.08);
    if (!c.far) {
      mb.color(c.trimC);
      mb.box(T, -hw - 0.16, hw + 0.16, shaftTop - 0.4, shaftTop, 0, 0.16, 61);
      mb.box(T, -hw - 0.24, hw + 0.24, shaftTop, shaftTop + 0.14, -0.3, 0.24, 61);
      if (visH > 14) { const ym = visY + visH * 0.45; mb.box(T, -hw - 0.07, hw + 0.07, ym, ym + 0.22, 0, 0.07, 61); }
      // corner strips (clasping buttresses)
      mb.color(c.wallC, 0.97);
      const cw = Math.min(0.9, fw * 0.12);
      for (const sg of [-1, 1]) mb.box(W, sg > 0 ? hw - cw : -hw - 0.12, sg > 0 ? hw + 0.12 : -hw + cw, baseY, shaftTop - 0.4, 0, 0.12, 13);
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
    const o = 0.32, by = shaftTop + 0.14, apex = by + topH;
    const p = [corner(-1, -1, o), corner(1, -1, o), corner(1, 1, o), corner(-1, 1, o)];
    mb.color(c.roofC);
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4];
      const ex = b[0] - a[0], ez = b[1] - a[1], el = Math.hypot(ex, ez);
      const mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz, run = Math.hypot(mx, mz), sl = Math.hypot(run, topH);
      let nx = (mx / run) * (topH / sl), nz = (mz / run) * (topH / sl);
      const ny = run / sl;
      const i0 = R.nv;
      mb.wv(R, a[0], by, a[1], nx, ny, nz, 0, 0); mb.wv(R, b[0], by, b[1], nx, ny, nz, el, 0); mb.wv(R, cx, apex, cz, nx, ny, nz, el / 2, sl);
      // winding: face outward
      const cr = ex * (cz - a[1]) - ez * (cx - a[0]);
      if (cr < 0) mb.tri(R, i0, i0 + 1, i0 + 2); else mb.tri(R, i0, i0 + 2, i0 + 1);
      void nz; void nx;
    }
    if (!c.far) { mb.identity(cx, 0, cz); mb.color(lin("#3b4a44")); mb.lathe(mb.bucket("plain"), 0, 0, [0.09, apex - 0.3, 0.05, apex + 0.9, 0.16, apex + 1.0, 0.0, apex + 1.25], 6); }
  } else if (f.top === "dome" || f.top === "cupola") {
    mb.identity(cx, 0, cz);
    const r = f.top === "dome" ? w * 0.47 : w * 0.26, dh = f.top === "dome" ? 0.4 : w * 0.42, y0 = shaftTop + 0.1;
    mb.color(c.trimC);
    mb.lathe(mb.bucket("trim"), 0, 0, [r * 1.04, y0, r * 1.04, y0 + dh * 0.9, r * 1.1, y0 + dh * 0.9, r * 1.1, y0 + dh], f.top === "cupola" ? 8 : c.far ? 8 : 16);
    domeShell(c, r, y0 + dh, c.roofC, c.roofB, true);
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

function dome(c: Ctx, f: F<"dome">, roof: RoofMesh | null) {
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
  for (const sg of [-1, 1]) mb.box(P, sg * (W / 2 - 0.25) - 0.07, sg * (W / 2 - 0.25) + 0.07, g - 0.3, y, d - 0.35, d - 0.21, 15);
}

/** Features that must exist before walls are emitted (they reserve facade ranges or replace the shell). */
export function massFeatures(c: Ctx, roof: RoofMesh | null, own: boolean) {
  for (const f of c.style.features ?? []) {
    try {
      switch (f.type) {
        case "portico": portico(c, f); break;
        case "colonnade": if (!c.far) colonnade(c, f); break;
        case "arcade": if (!c.far) arcade(c, f); break;
        case "tower": tower(c, f, own); own = false; break;
        case "stair_tower": tower(c, { type: "tower", where: f.where, w: 4.6, h: c.eave - c.rec.base + 2.6, top: "flat" }, false); break;
        case "dome": dome(c, f, roof); break;
        case "chimneys": if (!c.far) chimneys(c, f, roof); break;
        case "dormers": dormers(c, f, roof); break;
        case "bay_windows": bayWindows(c, f); break;
        case "canopy": if (!c.far) canopy(c, f); break;
        default: break; // facade features are handled in facade.ts; cantilever/sign are not modelled yet
      }
    } catch (e) { console.warn("arch feature", f.type, c.rec.id, e); }
  }
  c.mb.noAO();
}
