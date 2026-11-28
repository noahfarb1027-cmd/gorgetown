/**
 * Features applied along facades: plinth, belt courses, quoins, pilasters, buttresses, fins, giant order.
 *
 * Giant order (loose `features` entry): { type: "giant_order", side?: FeatureSide, storeys?: 2, pier?: m, spandrel?: "#hex" }
 *   the lower `storeys` storeys read as one tall order: proud limestone piers between the window bays from the plinth
 *   to a heavy entablature, with dark spandrel panels linking each bay's windows from storey to storey (Baker Lab).
 *   Without `side` it runs on every facade long enough to carry it.
 *
 * Scale skin (loose): { type: "scales", from?: storey, color?: "#hex", angle?: deg, offset?: m, width?: m, perforated?: true }
 *   a veil of angled perforated-metal panels standing off the glass on the upper storeys, each turned a little
 *   differently so the skin ripples (Gates Hall). `perforated` draws them on the alpha-cut "perf" material
 *   (materials.ts). No panels stand in front of a cantilever / void cut. Near LOD only.
 * Wedges (loose): { type: "wedges", side: FeatureSide, at?: [x, z], count?: 7, length?: m, h?: m, color?: "#hex" }
 *   a field of tilted concrete wedge-plinths on the ground before an entrance, rising toward the building (Gates Hall).
 */
import type { Ctx, Facade } from "../near";
import { colBox, evalPoly, minPoly, openingsFor, rowBot, rowSpec, strip } from "../near";
import { extrasOf } from "../extras";
import { angDiff, lin, sideBearing } from "../util";
import type { FeatureSide } from "../../types";
import { hashStr } from "../util";
import { pickFacade, pinnedFacade } from "./mass";

/** Sub-ranges of [a, b] that avoid the facade's keep-clear zones. */
export function clearRanges(F: Facade, a: number, b: number): [number, number][] {
  let rs: [number, number][] = [[a, b]];
  for (const [k0, k1] of F.keep) {
    const nx: [number, number][] = [];
    for (const [r0, r1] of rs) {
      if (k1 <= r0 || k0 >= r1) { nx.push([r0, r1]); continue; }
      if (k0 - r0 > 0.05) nx.push([r0, k0]);
      if (r1 - k1 > 0.05) nx.push([k1, r1]);
    }
    rs = nx;
  }
  return rs;
}
const isClear = (F: Facade, u: number, half = 0.4) => !F.keep.some(([a, b]) => u + half > a && u - half < b);

function setFrame(c: Ctx, F: Facade) {
  const { mb } = c;
  mb.frame(F.ax, 0, F.az, F.tx, F.tz);
  mb.uvU = F.u0;
  mb.aoGrade = (u) => evalPoly(F.grd, u);
  mb.aoTop = null; mb.aoEave = 1e4;
}

/** Positions between bays (pier centres), including both ends of the bay run. */
function pierUs(F: Facade, spacing?: number): number[] {
  if (spacing && (!F.bays.length || Math.abs(spacing - F.s) > 0.3 * F.s)) {
    const n = Math.max(1, Math.round(F.len / spacing)), st = F.len / n, out: number[] = [];
    for (let i = 0; i <= n; i++) out.push(Math.min(F.len - 0.4, Math.max(0.4, i * st)));
    return out;
  }
  if (!F.bays.length) return F.len > 5 ? [0.45, F.len - 0.45] : [];
  const out: number[] = [];
  for (let i = 0; i <= F.bays.length; i++) out.push(Math.min(F.len - 0.35, Math.max(0.35, F.bays[0] + (i - 0.5) * F.s)));
  return out;
}

export function facadeFeatures(c: Ctx) {
  const { mb, style } = c;
  const feats = style.features ?? [];
  const has = (t: string) => feats.find((f) => f.type === t);
  const T = mb.bucket("trim");
  const plinth = style.plinth;
  const belt = has("belt_courses") as { every?: number } | undefined;
  const quoins = has("quoins"), pil = has("pilasters") as { spacing?: number } | undefined, butt = has("buttresses") as { spacing?: number } | undefined;
  const fins0 = has("fins") as { spacing?: number; color?: string; depth?: number; width?: number } | undefined;
  const giant = (feats as { type: string }[]).find((f) => f.type === "giant_order") as { side?: FeatureSide; storeys?: number; pier?: number; spandrel?: string } | undefined;
  const band = extrasOf(style).banding;
  for (const F of c.fac) {
    if (F.len < 0.8) continue;
    setFrame(c, F);
    const H = F.minTop - F.maxG;
    if (c.gs && H > c.gs.top - F.maxG + 1) {
      // band capping the ground-storey material
      mb.color(c.trimC);
      const y = c.gs.top, e0 = F.cvx0 ? -0.08 : 0, e1 = F.len + (F.cvx1 ? 0.08 : 0);
      for (const [a, b] of clearRanges(F, e0, e1)) mb.box(T, a, b, y - 0.05, y + 0.22, 0, 0.08, 61);
    } else if (plinth && plinth.height > 0.05 && H > plinth.height + 1) {
      mb.color(plinth.color ? lin(plinth.color) : c.trimC, plinth.color ? 1 : 0.9);
      const top = Math.min(F.maxG + plinth.height, c.f0 > F.maxG ? Math.max(c.f0, F.maxG + 0.3) : F.maxG + plinth.height);
      const e0 = F.cvx0 ? -0.07 : 0, e1 = F.len + (F.cvx1 ? 0.07 : 0);
      for (const [a, b] of clearRanges(F, e0, e1)) {
        strip(mb, "trim", a, b, F.grd.map((v, i) => (i & 1 ? v - 0.4 : v)), top, 0.07);
        mb.q(T, a, top, 0.07, b, top, 0.07, b, top + 0.05, 0, a, top + 0.05, 0);
      }
    }
    if (belt && c.n > 1) {
      mb.color(c.trimC);
      const ev = Math.max(1, belt.every ?? 1);
      for (let k = ev; k <= c.n - (style.roof.edge === "cornice" || style.roof.edge === "bracketed_cornice" ? 1 : 0); k += ev) {
        const y = rowBot(c, k) + (c.style.windows.sill ?? 0.9) - 0.34;
        if (y > F.minTop - 0.5) break;
        const e0 = F.cvx0 ? -0.06 : 0, e1 = F.len + (F.cvx1 ? 0.06 : 0);
        for (const [a, b] of k === 1 ? clearRanges(F, e0, e1) : [[e0, e1]]) mb.box(T, a, b, y, y + 0.2, 0, 0.06, 61);
      }
    }
    if (quoins && F.len > 2.4 && H > 3) {
      mb.color(c.trimC);
      const bh = c.lite ? 0.6 : 0.42;
      for (const end of [0, 1]) {
        if (!(end ? F.cvx1 : F.cvx0)) continue;
        const g = end ? F.grd[F.grd.length - 1] : F.grd[1], top = (end ? F.top[F.top.length - 1] : F.top[1]) - 0.6;
        const n = Math.floor((top - g) / bh);
        for (let i = 0; i < n; i++) {
          const w = i % 2 ? 0.32 : 0.56;
          if (end) mb.box(T, F.len - w, F.len + 0.04, g + i * bh, g + (i + 1) * bh - 0.02, 0, 0.04, 29);
          else mb.box(T, -0.04, w, g + i * bh, g + (i + 1) * bh - 0.02, 0, 0.04, 29);
        }
      }
    }
    if (pil && F.len > 4 && H > 4 && !F.blank) {
      mb.color(c.trimC);
      const y0 = Math.max(c.f0, F.maxG + (plinth?.height ?? 0)), y1 = Math.min(F.minTop, c.eave) - (style.roof.edge === "cornice" || style.roof.edge === "bracketed_cornice" ? 0.86 : 0.25);
      for (const u of pierUs(F, pil.spacing)) {
        if (!isClear(F, u, 0.35)) continue;
        const w = 0.62;
        mb.box(T, u - w / 2, u + w / 2, y0 + 0.4, y1 - 0.4, 0, 0.12, 13);
        mb.box(T, u - w / 2 - 0.07, u + w / 2 + 0.07, y0, y0 + 0.4, 0, 0.18, 29);
        mb.box(T, u - w / 2 - 0.08, u + w / 2 + 0.08, y1 - 0.4, y1, 0, 0.2, 61);
      }
    }
    if (butt && F.len > 4 && H > 4) {
      const W = mb.bucket(F.wallB);
      const top = Math.min(F.minTop, c.eave);
      for (const u of pierUs(F, butt.spacing)) {
        if (!isClear(F, u, 0.5) || minPoly(F.top, u - 0.4, u + 0.4) < top - 0.1) continue;
        const g = evalPoly(F.grd, u) - 0.4, w = 0.38, hh = top - g;
        const y1 = g + hh * 0.5, y2 = g + hh * 0.84;
        mb.color(F.wallC);
        mb.box(W, u - w, u + w, g, y1, 0, 0.95, 13);
        mb.box(W, u - w, u + w, y1, y2, 0, 0.5, 13);
        mb.color(c.trimC);
        // weathered (sloped) offsets
        mb.q(T, u - w - 0.03, y1, 0.98, u + w + 0.03, y1, 0.98, u + w + 0.03, y1 + 0.5, 0.5, u - w - 0.03, y1 + 0.5, 0.5);
        mb.q(T, u - w - 0.03, y2, 0.53, u + w + 0.03, y2, 0.53, u + w + 0.03, y2 + 0.55, 0, u - w - 0.03, y2 + 0.55, 0);
        for (const sg of [-1, 1]) {
          const x = u + sg * (w + 0.03);
          if (sg > 0) { mb.t3(T, x, y1, 0.98, x, y1, 0.5, x, y1 + 0.5, 0.5); mb.t3(T, x, y2, 0.53, x, y2, 0, x, y2 + 0.55, 0); }
          else { mb.t3(T, x, y1, 0.5, x, y1, 0.98, x, y1 + 0.5, 0.5); mb.t3(T, x, y2, 0, x, y2, 0.53, x, y2 + 0.55, 0); }
        }
      }
    }
    if (band && c.n >= 1 && !F.blank && H > 3) {
      // polychrome bands at each storey's sill line and arch-spring line, broken around the openings
      mb.color(lin(band.color));
      for (let k = 0; k < c.n; k++) {
        const yb = rowBot(c, k), yt = rowBot(c, k + 1);
        if (yt > F.minTop + 0.05) break;
        const spec = rowSpec(c, F, k);
        const ops = openingsFor(c, F, spec, F.bays, 0, F.len, yb, yt);
        const sill = ops.length ? ops[0].ys : yb + (spec.sill ?? 0.9);
        const spring = ops.length ? ops[0].ys + ops[0].o.spring : sill + spec.h * 0.75;
        for (const [y, hgt] of [[sill - 0.32, 0.22], [spring - 0.05, 0.24], [yb + 0.02, 0.16]] as [number, number][]) {
          if (y + hgt > F.minTop - 0.2) continue;
          let cuts: [number, number][] = [[F.cvx0 ? -0.02 : 0, F.len + (F.cvx1 ? 0.02 : 0)]];
          if (y + hgt > sill - 0.1) for (const op of ops) {
            const a = op.uc - op.o.w / 2 - 0.12, b = op.uc + op.o.w / 2 + 0.12, nx: [number, number][] = [];
            for (const [r0, r1] of cuts) { if (b <= r0 || a >= r1) nx.push([r0, r1]); else { if (a - r0 > 0.05) nx.push([r0, a]); if (r1 - b > 0.05) nx.push([b, r1]); } }
            cuts = nx;
          }
          for (const [a0, b0] of cuts) for (const [a, b] of clearRanges(F, a0, b0)) mb.box(mb.bucket(F.wallB), a, b, y, y + hgt, 0, 0.012, 1);
        }
      }
    }
    if (giant && F.len > 6 && !F.blank && !F.interior && (giant.side === undefined || angDiff(F.bearing, sideBearing(giant.side)) <= 50)) {
      const ns = Math.max(1, Math.min(c.n, giant.storeys ?? 2));
      const y0 = Math.max(c.f0, F.maxG + (plinth?.height ?? 0) * 0.5), y1 = rowBot(c, ns);
      if (y1 < F.maxTop - 1.3 && y1 - y0 > 4) {
        const T2 = mb.bucket("trim");
        const g = Math.max(1, F.win.group ?? 1), gw = F.bays.length ? Math.min(F.s - 0.5, g * Math.min(F.win.w, F.s - 0.3) + (g - 1) * Math.max(0.2, 0.2 * F.win.w)) : 0;
        const pw = giant.pier ?? Math.max(0.6, Math.min(1.3, (F.s - gw) * 0.8));
        // the order only stands where the measured wall rises above its entablature (not in notches / low wings)
        const tall = (a: number, b: number) => minPoly(F.top, Math.max(0, a), Math.min(F.len, b)) > y1 + 1.3;
        mb.color(c.trimC);
        const piers = pierUs(F).filter((u) => isClear(F, u, pw / 2) && tall(u - pw / 2, u + pw / 2));
        for (const u of piers) {
          mb.box(T2, u - pw / 2, u + pw / 2, y0, y1, 0, 0.32, 13);
          mb.box(T2, u - pw / 2 - 0.08, u + pw / 2 + 0.08, y0 - 0.1, y0 + 0.7, 0, 0.42, 29);
        }
        // spandrels: the bay's windows read as one tall opening
        if (gw > 0) {
          mb.color(lin(giant.spandrel, "#3b3a36"));
          const P = mb.bucket("plain");
          for (let k = 1; k < ns; k++) {
            const sa = rowSpec(c, F, k - 1), sb = rowSpec(c, F, k);
            const ya = Math.min(rowBot(c, k) - 0.15, rowBot(c, k - 1) + (sa.sill ?? 0.9) + sa.h), yb = rowBot(c, k) + Math.max(0.2, sb.sill ?? 0.9);
            if (yb - ya < 0.2) continue;
            for (const u of F.bays) if (isClear(F, u, gw / 2) && tall(u - gw / 2, u + gw / 2)) mb.box(P, u - gw / 2, u + gw / 2, ya, yb, 0, 0.04, 1);
          }
        }
        // entablature + cornice over the order, in runs where the wall is tall enough
        mb.color(c.trimC);
        const e0 = F.cvx0 ? -0.3 : 0, e1 = F.len + (F.cvx1 ? 0.3 : 0);
        for (const [a0, b0] of clearRanges(F, e0, e1)) {
          const st = 1.5, runs: [number, number][] = [];
          for (let a = a0; a < b0 - 1e-3; a += st) {
            const b = Math.min(b0, a + st);
            if (!tall(a, b)) continue;
            const r = runs[runs.length - 1];
            if (r && Math.abs(r[1] - a) < 1e-3) r[1] = b; else runs.push([a, b]);
          }
          for (const [a, b] of runs) {
            if (b - a < 1) continue;
            mb.box(T2, a, b, y1, y1 + 0.95, 0, 0.36, 61);
            mb.box(T2, a, b, y1 + 0.95, y1 + 1.25, 0, 0.55, 61);
          }
        }
      }
    }
    const fins = F.fins !== undefined ? F.fins : fins0; // a zone (features/zone.ts) may set or clear fins on this wall
    if (fins && F.len > 4 && H > 4 && !F.blank) {
      const P = mb.bucket("plain");
      mb.color(lin(fins.color, style.trim?.color ?? "#b8bbbd"));
      // fins stand between the window bays when the spacing matches the bay rhythm (a mullion grid), else evenly
      const sp = Math.max(0.6, fins.spacing ?? F.s ?? 1.5);
      const nf = Math.max(1, Math.round(F.len / sp));
      const us: number[] = F.bays.length > 1 && Math.abs(sp - F.s) < 0.3 * F.s ? pierUs(F) : Array.from({ length: nf + 1 }, (_, i) => Math.min(F.len - 0.05, Math.max(0.05, (i * F.len) / nf)));
      const y0 = c.n > 1 ? rowBot(c, 1) : c.f0, y1 = Math.min(F.minTop, c.eave) - 0.1;
      const fd = (fins as { depth?: number }).depth ?? 0.42, fw = (fins as { width?: number }).width ?? 0.1;
      if (y1 - y0 > 2) for (const u of us) mb.box(P, u - fw / 2, u + fw / 2, y0, y1, 0, fd, 13);
    }
  }
  mb.noAO();
  const scales = (feats as { type: string }[]).find((f) => f.type === "scales") as { from?: number; color?: string; angle?: number; offset?: number; width?: number; perforated?: boolean } | undefined;
  if (scales && !c.far && c.n >= 2) scaleSkin(c, scales);
  for (const w of (feats as { type: string }[]).filter((f) => f.type === "wedges")) if (!c.far) wedges(c, w as WedgeSpec);
  mb.noAO();
}

function scaleSkin(c: Ctx, S: { from?: number; color?: string; angle?: number; offset?: number; width?: number; perforated?: boolean }) {
  // perforated stainless (Gates Hall): panels on the "perf" material (alpha-cut holes, double-sided); rails stay plain
  const { mb } = c, P = mb.bucket(S.perforated ? "perf" : "plain"), Rl = mb.bucket("plain");
  const col = lin(S.color, "#a9b0b5"), pw = S.width ?? 1.3, off = S.offset ?? 0.75, amax = S.angle ?? 38;
  const k0 = Math.max(1, Math.min(c.n - 1, S.from ?? 1));
  let seed = hashStr(c.rec.id);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  for (const F of [...c.fac, ...c.ifac]) {
    if (F.len < 6 || F.hole || F.blank) continue;
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.noAO();
    const n = Math.floor((F.len - 0.6) / (pw * 1.04));
    if (n < 2) continue;
    const st = (F.len - 0.6) / n;
    for (let k = k0; k < c.n; k++) {
      const yb = rowBot(c, k) + 0.12, yt = Math.min(rowBot(c, k + 1) - 0.12, F.minTop - 0.4);
      if (yt - yb < 1.6) continue;
      // a slow wave of panel angles along the wall + jitter: the skin ripples like scales
      for (let i = 0; i < n; i++) {
        const u = 0.3 + st * (i + 0.5);
        if (k === 0 && !isClear(F, u, pw / 2)) continue;
        // no skin in front of a cut (cantilever / void hole): the storeys there are open air
        if (F.doors.some((d) => d.hole && u + pw / 2 > d.a && u - pw / 2 < d.b && yb < d.hole.y1 - 0.1)) continue;
        const wave = Math.sin(u * 0.21 + k * 1.3) * 0.65 + (rnd() - 0.5) * 0.7;
        const a = (wave * amax * Math.PI) / 180, hw = pw / 2, cs = Math.cos(a) * hw, sn = Math.sin(a) * hw;
        // two tiers per storey, the upper one turned the other way: overlapping scales rather than louvres
        for (let t = 0; t < 2; t++) {
          const ya = yb + ((yt - yb) * t) / 2, yz = yb + ((yt - yb) * (t + 1)) / 2;
          const y0 = ya + rnd() * 0.1, y1 = yz - rnd() * 0.1, tilt = (rnd() - 0.3) * 0.3, sg = t ? -0.7 : 1;
          const c2 = cs, s2 = sn * sg, o2 = off + t * 0.12;
          mb.color(col, 0.8 + rnd() * 0.3);
          // front and back faces (the panels are thin plates seen from both sides)
          mb.q(P, u - c2, y0, o2 - s2, u + c2, y0, o2 + s2, u + c2, y1, o2 + s2 + tilt, u - c2, y1, o2 - s2 + tilt);
          mb.q(P, u + c2, y0, o2 + s2, u - c2, y0, o2 - s2, u - c2, y1, o2 - s2 + tilt, u + c2, y1, o2 + s2 + tilt);
        }
      }
      // slim rails carrying the panels at each floor line
      mb.color(col, 0.7);
      let rs: [number, number][] = [[0.2, F.len - 0.2]];
      for (const d of F.doors) if (d.hole && yb < d.hole.y1 - 0.1) rs = rs.flatMap(([a, b]): [number, number][] => (d.b <= a || d.a >= b ? [[a, b]] : ([[a, Math.max(a, d.a)], [Math.min(b, d.b), b]] as [number, number][]).filter(([p, q]) => q - p > 0.3)));
      for (const [a, b] of rs) mb.box(Rl, a, b, yb - 0.1, yb, 0, off + 0.35, 1 | 16 | 32);
    }
  }
}

type WedgeSpec = { type: "wedges"; side: FeatureSide; at?: [number, number]; count?: number; length?: number; h?: number; color?: string };
function wedges(c: Ctx, f: WedgeSpec) {
  const { mb } = c, P = mb.bucket("plain");
  let F: Facade | null, uc: number;
  if (f.at) { const r = pinnedFacade(c, f.side, f.at, 3); if (!r) return; [F, uc] = r; }
  else { F = pickFacade(c, f.side, 6); if (!F) return; uc = F.len / 2; }
  const n = Math.max(1, Math.min(14, f.count ?? 7)), L = f.length ?? 7, H = f.h ?? 3.2;
  const span = Math.min(Math.max(F.len * 0.7, n * 1.6), n * 2.6), st = span / n;
  let seed = hashStr(c.rec.id + "w");
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  mb.color(lin(f.color, "#dcdad3"));
  for (let i = 0; i < n; i++) {
    const u = uc - span / 2 + st * (i + 0.5) + (rnd() - 0.5) * st * 0.3;
    const g = evalPoly(F.grd, Math.max(0, Math.min(F.len, u))) - 0.25;
    const l = L * (0.65 + rnd() * 0.5), h = H * (0.6 + rnd() * 0.55), t = 0.32 + rnd() * 0.2;
    mb.frame(F.ax + F.tx * u, 0, F.az + F.tz * u, F.tx, F.tz);
    mb.rotate((rnd() - 0.5) * 34);
    mb.noAO();
    const d0 = 0.8 + rnd() * 1.5, d1 = d0 + l, dA = d0 + 0.5;
    // triangular fin: long sloped back from the ground out front up to a blunt top near the building
    for (const sg of [-1, 1]) {
      const x = sg * t;
      if (sg > 0) mb.t3(P, x, g, d1, x, g + h, dA, x, g, d0); else mb.t3(P, x, g, d0, x, g + h, dA, x, g, d1);
    }
    mb.q(P, -t, g, d1, t, g, d1, t, g + h, dA, -t, g + h, dA);
    mb.q(P, t, g, d0, -t, g, d0, -t, g + h, dA, t, g + h, dA);
    colBox(c, -t, t, d0, d1, g, g + h * 0.6);
  }
}
