/** Window kit: opening outlines + recessed, framed, glazed windows of every WindowType. */
import type { WindowSpec } from "../types";
import type { MeshBuilder } from "./builder";
import { lin, mulRGB, type RGB } from "./util";

export type ArchKind = "rect" | "round" | "pointed" | "segmental";
export interface Outline {
  /** CCW (u, v) pairs: BL, BR, right spring, …arch…, left spring. Local to (centre u, sill v). */
  pts: number[];
  w: number; h: number;
  /** Height of the springing line (= h for rect). */
  spring: number;
  kind: ArchKind;
  /** Opening top at local u. */
  topAt: (u: number) => number;
}

export function outline(kind: ArchKind, w: number, h: number, segs = 8): Outline {
  const hw = w / 2;
  if (kind === "rect") return { pts: [-hw, 0, hw, 0, hw, h, -hw, h], w, h, spring: h, kind, topAt: () => h };
  const pts = [-hw, 0, hw, 0];
  let spring: number, topAt: (u: number) => number;
  if (kind === "round") {
    const r = Math.min(hw, h * 0.6);
    const ry = r; // semicircle (flattened ellipse when the opening is squat)
    spring = h - ry;
    for (let i = 0; i <= segs; i++) { const a = (Math.PI * i) / segs; pts.push(Math.cos(a) * hw, spring + Math.sin(a) * ry); }
    topAt = (u) => spring + ry * Math.sqrt(Math.max(0, 1 - (u / hw) * (u / hw)));
  } else if (kind === "pointed") {
    const rise = Math.min(0.9 * w, h * 0.5);
    const R = (hw * hw + rise * rise) / w; // two-centred arch, centres on the spring line
    spring = h - rise;
    const cx = hw - R, th = Math.acos(Math.min(1, Math.max(-1, -cx / R)));
    const half = Math.max(2, segs >> 1);
    for (let i = 0; i <= half; i++) { const a = (th * i) / half; pts.push(cx + Math.cos(a) * R, spring + Math.sin(a) * R); }
    for (let i = half - 1; i >= 0; i--) { const a = (th * i) / half; pts.push(-(cx + Math.cos(a) * R), spring + Math.sin(a) * R); }
    topAt = (u) => { const x = Math.abs(u) - cx; return spring + Math.sqrt(Math.max(0, R * R - x * x)); };
  } else {
    const rise = Math.min(0.17 * w, h * 0.3);
    const R = (hw * hw + rise * rise) / (2 * rise);
    spring = h - rise;
    const cy = h - R, a0 = Math.asin(hw / R), n = Math.max(3, segs - 2);
    for (let i = 0; i <= n; i++) { const a = a0 - (2 * a0 * i) / n; pts.push(Math.sin(a) * R, cy + Math.cos(a) * R); }
    topAt = (u) => cy + Math.sqrt(Math.max(0, R * R - u * u));
  }
  // snap exact spring/apex values
  return { pts, w, h, spring, kind, topAt };
}

/** Offset a convex CCW outline by t (positive = outward). */
export function offset(pts: ArrayLike<number>, t: number, closed = true): number[] {
  const n = pts.length / 2, out: number[] = [];
  const en = (i: number): [number, number] => {
    const a = ((i % n) + n) % n, c = (a + 1) % n;
    const du = pts[c * 2] - pts[a * 2], dv = pts[c * 2 + 1] - pts[a * 2 + 1], l = Math.hypot(du, dv) || 1;
    return [dv / l, -du / l];
  };
  for (let i = 0; i < n; i++) {
    let [au, av] = !closed && i === 0 ? en(0) : en(i - 1);
    const [bu, bv] = !closed && i === n - 1 ? en(n - 2) : en(i);
    let mu = au + bu, mv = av + bv;
    const k = 1 / Math.max(0.35, 1 + au * bu + av * bv);
    mu *= k; mv *= k; au = 0; av = 0;
    out.push(pts[i * 2] + mu * t, pts[i * 2 + 1] + mv * t);
  }
  return out;
}

const GLASS: Record<string, [string, number]> = {
  clear: ["#35424c", 0.32], dark: ["#1a1f24", 0.2], reflective_blue: ["#3c6181", 0.62], reflective_green: ["#3e6a5d", 0.58], bronze: ["#33271d", 0.16], leaded: ["#2a2f31", 0.14],
};

export interface KitCtx {
  mb: MeshBuilder;
  wallB: string; wallC: RGB; trimC: RGB; accentC: RGB;
  lite: boolean;
  seed: number;
  /** Running window counter (stable random per window). */
  wi: number;
}

/**
 * Large glazing split into lighting cells (curtain walls, ribbons): `n` mullion cells across the pane, numbered from
 * `col0` (its position along the building perimeter, in cells), on storey `storey` (≥ 0). At night each cell lights on
 * its own and whole storeys can stay dark, instead of the pane glowing as one.
 */
export interface GlassCells { n: number; col0: number; storey: number }

/**
 * Glass polygon. `glow` marks stained glass lit from inside: the glass shader always lights it at night (flag carried
 * as +10 on the reflectivity channel) and tints the glow by the vertex colour (`color`, a jewel tone).
 */
export function glassPoly(k: KitCtx, pts: ArrayLike<number>, d: number, kind: string, h: number, v0 = 0, glow = false, color?: string, cells?: GlassCells) {
  const { mb } = k, b = mb.bucket("glass");
  const g0 = GLASS[kind] ?? GLASS.dark;
  const g: [string, number] = glow ? [color ?? "#6a4a5a", g0[1] + 10] : g0;
  // mullion-cell glazing shares one building-wide seed: the cell (storey, perimeter column) picks the light
  const seed = cells ? ((k.seed % 9973) * 0.6180339 + 0.31) % 1 : ((k.seed % 9973) * 0.6180339 + k.wi * 0.754877) % 1;
  mb.color(lin(g[0]));
  const n = pts.length / 2, base = b.nv;
  let umin = 1e9, umax = -1e9;
  for (let i = 0; i < n; i++) { umin = Math.min(umin, pts[i * 2]); umax = Math.max(umax, pts[i * 2]); }
  const save = [mb.x0, mb.x1, mb.x2, mb.x3], ag = mb.aoGrade;
  mb.aoGrade = null;
  for (let i = 0; i < n; i++) {
    const u01 = (pts[i * 2] - umin) / (umax - umin || 1);
    // cells: x2 = 2 + storey * 2048 + perimeter column (the glass shader splits it back into per-cell ids)
    mb.extra(seed, g[1], cells ? 2 + cells.storey * 2048 + cells.col0 + u01 * cells.n : u01, (pts[i * 2 + 1] - v0) / (h || 1));
    mb.v(b, pts[i * 2], pts[i * 2 + 1], d, 0, 0, 1, pts[i * 2], pts[i * 2 + 1]);
  }
  for (let i = 1; i < n - 1; i++) mb.tri(b, base, base + i, base + i + 1);
  mb.extra(save[0], save[1], save[2], save[3]); mb.aoGrade = ag;
}

/** Thin bar (front face + optional sides) between two local points. */
function bar(k: KitCtx, bk: string, u0: number, v0: number, u1: number, v1: number, t: number, d: number, depth = 0) {
  const { mb } = k, b = mb.bucket(bk);
  const du = u1 - u0, dv = v1 - v0, l = Math.hypot(du, dv) || 1, pu = (-dv / l) * t * 0.5, pv = (du / l) * t * 0.5;
  // CCW seen from +d
  mb.q(b, u0 - pu, v0 - pv, d, u1 - pu, v1 - pv, d, u1 + pu, v1 + pv, d, u0 + pu, v0 + pv, d);
  if (depth > 0 && !k.lite) {
    mb.q(b, u0 - pu, v0 - pv, d, u0 - pu, v0 - pv, d - depth, u1 - pu, v1 - pv, d - depth, u1 - pu, v1 - pv, d);
    mb.q(b, u0 + pu, v0 + pv, d - depth, u0 + pu, v0 + pv, d, u1 + pu, v1 + pv, d, u1 + pu, v1 + pv, d - depth);
  }
}

export function archKindOf(t: WindowSpec["type"]): ArchKind {
  return t === "pointed_arch" ? "pointed" : t === "round_arch" ? "round" : t === "segmental_arch" ? "segmental" : "rect";
}

/** Depth of the reveal for a window type. */
export function revealOf(spec: WindowSpec, wallMat: string): number {
  const t = spec.type;
  if (t === "curtain_wall") return 0.07;
  if (t === "ribbon") return 0.14;
  if (t === "punched_modern" || t === "slit") return 0.3;
  if (wallMat === "clapboard" || wallMat === "shingle" || wallMat === "metal_panel") return 0.07;
  if (wallMat === "llenroc" || wallMat.includes("stone") || wallMat === "limestone") return 0.26;
  return 0.16;
}

/**
 * Surround / sill / hood around an opening. The frame origin must be at (opening centre, sill, wall plane).
 * `applied` = no recess exists (gable windows): the caller draws glass slightly proud.
 */
export function surround(k: KitCtx, o: Outline, spec: WindowSpec, sill = true, rnd?: number) {
  const { mb } = k, n = o.pts.length / 2, hw = o.w / 2;
  const s = spec.surround ?? "none";
  const T = mb.bucket("trim");
  // path from BR up over the head to BL (no bottom edge)
  const path: number[] = [];
  for (let i = 1; i < n; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1]);
  path.push(o.pts[0], o.pts[1]);
  const head: number[] = []; // from right spring to left spring
  for (let i = 2; i < n; i++) head.push(o.pts[i * 2], o.pts[i * 2 + 1]);
  const ring = (inner: number[], wdt: number, proud: number, bk = T) => {
    const outer = offset(inner, wdt, false);
    mb.band(bk, inner, outer, false, proud);
    if (!k.lite) mb.extrude(bk, outer, false, 0, proud, false);
  };
  mb.color(k.trimC);
  if (s === "stone") ring(path, 0.17, 0.035);
  else if (s === "flat_band") { ring(path, 0.11, 0.022); }
  else if (s === "brick_arch") {
    mb.color(k.accentC);
    if (o.kind === "rect") mb.box(T, -hw - 0.12, hw + 0.12, o.h, o.h + 0.24, 0, 0.025, 61);
    else ring(head, 0.24, 0.025);
    mb.color(k.trimC);
  } else if (s === "hood_mold") {
    ring(path, 0.1, 0.02);
    const hm = offset(head.length >= 6 ? head : [hw, o.h, -hw, o.h], 0.14, false);
    const outer = offset(hm, 0.09, false);
    mb.band(T, hm, outer, false, 0.08);
    mb.extrude(T, outer, false, 0, 0.08, false);
    mb.extrude(T, hm, false, 0, 0.08, true);
    for (const sg of [-1, 1]) mb.box(T, sg * (hw + 0.185) - 0.07, sg * (hw + 0.185) + 0.07, o.spring - 0.16, o.spring, 0, 0.1, 61);
  } else if ((s as string) === "box") {
    // crisp projecting box frame (Upson's white window surrounds): four slabs standing proud of the wall
    const t = 0.2, pr = 0.32;
    mb.box(T, -hw - t, hw + t, o.h, o.h + t, 0, pr, 61);
    mb.box(T, -hw - t, hw + t, -t, 0, 0, pr, 61);
    for (const sg of [-1, 1]) mb.box(T, sg > 0 ? hw : -hw - t, sg > 0 ? hw + t : -hw, 0, o.h, 0, pr, sg > 0 ? 1 | 4 | 8 : 1 | 4 | 8);
    // coloured jamb strip on some windows (Upson's yellow jamb panels): a thin coloured slab on the outer side face
    // of one jamb (and its front edge), so it reads as a stripe from an angle and as a hairline head-on
    const J = spec.jamb;
    if (J && rnd !== undefined && rnd < 1 / Math.max(1, J.every ?? 3)) {
      const sg = J.side === "L" ? -1 : J.side === "R" ? 1 : rnd * 997 % 1 < 0.5 ? -1 : 1, w = J.w ?? 0.05;
      mb.color(lin(J.color));
      const x0 = sg > 0 ? hw + t : -hw - t - w;
      mb.box(T, x0, x0 + w, -t, o.h + t, 0, pr + 0.01, 1 | 4 | 8 | 16 | 32);
      mb.color(k.trimC);
    }
    return;
  } else if (s === "lintel_sill") {
    if (o.kind === "rect") mb.box(T, -hw - 0.14, hw + 0.14, o.h, o.h + 0.22, 0, 0.03, 61);
    else ring(head, 0.2, 0.03);
  } else if (s === "quoined") {
    ring(head.length >= 6 ? head : [hw, o.h, -hw, o.h], 0.2, 0.035);
    const bh = 0.3, nb = Math.max(1, Math.floor(o.spring / bh));
    for (let i = 0; i < nb; i++) {
      const wq = i % 2 ? 0.14 : 0.28;
      for (const sg of [-1, 1]) mb.box(T, sg > 0 ? hw : -hw - wq, sg > 0 ? hw + wq : -hw, i * (o.spring / nb), (i + 1) * (o.spring / nb) - 0.015, 0, 0.035, 61);
    }
  }
  if (sill && s !== "none") {
    const e = s === "flat_band" ? 0.11 : 0.1;
    mb.color(k.trimC);
    mb.box(T, -hw - e, hw + e, -0.1, 0, 0, s === "flat_band" ? 0.04 : 0.07, 61);
  }
  if (spec.shutters && o.kind === "rect" && o.w < 1.6) {
    const P = mb.bucket("plain"), sw = o.w / 2;
    mb.color(lin(spec.shutters));
    for (const sg of [-1, 1]) {
      const a = sg > 0 ? hw + 0.02 : -hw - 0.02 - sw;
      mb.box(P, a, a + sw, 0, o.h, 0, 0.035, 61);
    }
  }
}

/** Glass, frame and glazing bars at depth -rv inside outline `o`; plus the reveal faces. */
export function glazing(k: KitCtx, o: Outline, spec: WindowSpec, rv: number, opts: { revealTrim?: boolean; mullionEvery?: number; cells?: { storey: number; perimU: number } } = {}) {
  const { mb } = k, t = spec.type, hw = o.w / 2, h = o.h;
  const frameC = lin(spec.frame, "#e8e4d8");
  const P = mb.bucket("plain");
  k.wi++;
  // reveal
  if (rv > 0.01) {
    const stone = opts.revealTrim;
    mb.color(stone ? k.trimC : k.wallC, stone ? 0.92 : 0.82);
    mb.extrude(mb.bucket(stone ? "trim" : k.wallB), o.pts, true, -rv, 0, true);
  }
  const gd = -rv;
  let cells: GlassCells | undefined;
  if ((t === "curtain_wall" || t === "ribbon") && o.w > 2.5) {
    // one lighting cell per mullion bay (curtain walls: the same count as the mullions drawn below)
    const ev = t === "curtain_wall" ? Math.max(0.6, opts.mullionEvery ?? 1.5) : opts.mullionEvery ?? 1.4;
    const n = Math.max(1, Math.round(o.w / ev)), cw = o.w / n;
    const st = opts.cells?.storey ?? k.wi % 7;
    cells = { n, storey: Math.max(0, Math.min(40, st)), col0: Math.round((opts.cells?.perimU ?? k.wi * 37) / cw) % 1024 };
  }
  glassPoly(k, o.pts, gd, spec.glass ?? "dark", h, 0, false, undefined, cells);
  const fd = gd + 0.03;
  mb.color(frameC);
  if (t === "slit") return;
  // frame band
  const fw = t === "curtain_wall" || t === "ribbon" ? 0.05 : t === "punched_modern" || t === "industrial_grid" ? 0.04 : t === "mullioned_group" ? 0.035 : Math.min(0.075, o.w * 0.09);
  const inner = offset(o.pts, -fw);
  mb.band(P, inner, o.pts, true, fd);
  const top = (u: number) => o.topAt(u) - fw;
  const V = (u: number, tk: number, v0 = fw, v1 = top(u), dp = 0) => bar(k, "plain", u, v0, u, v1, tk, fd, dp);
  const Hh = (v: number, tk: number, u0 = -hw + fw, u1 = hw - fw) => bar(k, "plain", u0, v, u1, v, tk, fd);
  if (t === "rect_sash") {
    Hh(h * 0.5, 0.055);
    if (!k.lite) {
      const nv = o.w > 1.25 ? 2 : o.w > 0.62 ? 1 : 0;
      for (let i = 1; i <= nv; i++) V(-hw + (o.w * i) / (nv + 1), 0.022);
      if (h > 1.3) { Hh(h * 0.25, 0.022); Hh(h * 0.75, 0.022); }
    }
  } else if (t === "rect_casement") {
    const nm = o.w > 2.4 ? Math.round(o.w / 0.9) - 1 : o.w > 0.85 ? 1 : 0;
    for (let i = 1; i <= nm; i++) V(-hw + (o.w * i) / (nm + 1), 0.045);
    if (h > 1.7) Hh(h * 0.7, 0.045);
    if (h > 3.4 && !k.lite) for (let i = 1; i < Math.round(h / 0.62); i++) Hh((h * i) / Math.round(h / 0.62), 0.02);
  } else if (t === "pointed_arch" || t === "round_arch" || t === "segmental_arch") {
    if (spec.tracery && t !== "segmental_arch" && o.w > 0.8) {
      // Y-tracery in stone
      const sC = k.trimC; mb.color(sC);
      bar(k, "trim", 0, 0, 0, o.spring, 0.09, fd + 0.02, 0.05);
      const m = 4;
      for (const sg of [-1, 1]) for (let i = 0; i < m; i++) {
        const a0 = i / m, a1 = (i + 1) / m;
        const p = (a: number): [number, number] => { const u = sg * hw * 0.5 * (1 - Math.cos(a * Math.PI * 0.5)) * 1.0; return [u, Math.min(o.topAt(u) - 0.02, o.spring + (h - o.spring) * 0.8 * Math.sin(a * Math.PI * 0.5) * (1 + 0.25 * a))]; };
        const A = p(a0), B = p(a1);
        bar(k, "trim", A[0], A[1], B[0], B[1], 0.08, fd + 0.02);
      }
      mb.color(frameC);
    } else {
      if (o.w > 0.75) V(0, 0.04);
      if (t !== "segmental_arch" && o.spring > 0.5) Hh(o.spring, 0.04);
      else if (h > 1.6) Hh(h * 0.55, 0.045);
      if (!k.lite && h > 1.9 && o.spring > 1.2) Hh(o.spring * 0.5, 0.02);
    }
  } else if (t === "mullioned_group") {
    const g = Math.max(1, spec.group ?? 3), mw = 0.13;
    mb.color(k.trimC);
    for (let i = 1; i < g; i++) {
      const u = -hw + (o.w * i) / g;
      mb.box(mb.bucket("trim"), u - mw / 2, u + mw / 2, 0, h, gd + 0.01, -0.04, 13);
    }
    if (h > 2.0) mb.box(mb.bucket("trim"), -hw, hw, h * 0.64 - mw / 2, h * 0.64 + mw / 2, gd + 0.01, -0.05, 49);
    if (spec.tracery && !k.lite) {
      // cusped heads: small pointed infill at the top of each light
      const lw = o.w / g;
      for (let i = 0; i < g; i++) {
        const c = -hw + lw * (i + 0.5), a = lw / 2 - mw / 2;
        mb.t3(mb.bucket("trim"), c - a, h, gd + 0.02, c - a, h - a * 1.1, gd + 0.02, c, h, gd + 0.02);
        mb.t3(mb.bucket("trim"), c + a, h - a * 1.1, gd + 0.02, c + a, h, gd + 0.02, c, h, gd + 0.02);
      }
    }
  } else if (t === "ribbon") {
    const ev = opts.mullionEvery ?? 1.4, nm = Math.max(1, Math.round(o.w / ev));
    for (let i = 1; i < nm; i++) V(-hw + (o.w * i) / nm, 0.05, 0, h, 0);
    if (h > 1.5 && !k.lite) Hh(h * 0.3, 0.03);
  } else if (t === "curtain_wall") {
    const ev = Math.max(0.6, opts.mullionEvery ?? 1.5), nm = Math.max(1, Math.round(o.w / ev));
    const Pm = mb.bucket("plain");
    for (let i = 0; i <= nm; i++) { const u = -hw + (o.w * i) / nm; mb.box(Pm, u - 0.03, u + 0.03, 0, h, gd, 0.05, 13); }
    const nh = h > 3 ? 2 : 1;
    for (let i = 1; i <= nh; i++) mb.box(Pm, -hw, hw, (h * i) / (nh + 1) - 0.025, (h * i) / (nh + 1) + 0.025, gd, 0.03, 49);
  } else if (t === "punched_modern") {
    if (o.w > 1.3) V(-hw + o.w * 0.33, 0.035);
    if (h > 2.4) Hh(h * 0.28, 0.035);
  } else if (t === "industrial_grid") {
    const nx = Math.max(2, Math.round(o.w / 0.52)), ny = Math.max(2, Math.round(h / 0.6));
    const sx = k.lite ? 2 : 1;
    for (let i = sx; i < nx; i += sx) V(-hw + (o.w * i) / nx, 0.028);
    for (let i = sx; i < ny; i += sx) Hh((h * i) / ny, 0.028);
  }
}

/** Fill the wall between an arched opening and its bounding box top (the two spandrel corners). Frame at opening centre/sill. */
export function spandrels(mb: MeshBuilder, bk: string, o: Outline, d = 0) {
  if (o.kind === "rect") return;
  const b = mb.bucket(bk), n = o.pts.length / 2, hw = o.w / 2, h = o.h;
  // arch points run from index 2 (right spring) to n-1 (left spring)
  let apex = -1;
  for (let i = 2; i < n - 1; i++) {
    const u0 = o.pts[i * 2], v0 = o.pts[i * 2 + 1], u1 = o.pts[i * 2 + 2], v1 = o.pts[i * 2 + 3];
    if ((u0 + u1) / 2 >= 0) mb.t3(b, hw, h, d, u1, v1, d, u0, v0, d);
    else { if (apex < 0) apex = i; mb.t3(b, -hw, h, d, u1, v1, d, u0, v0, d); }
  }
  if (apex >= 0 && o.pts[apex * 2 + 1] < h - 1e-4) mb.t3(b, hw, h, d, -hw, h, d, o.pts[apex * 2], o.pts[apex * 2 + 1], d);
}

export { mulRGB };
