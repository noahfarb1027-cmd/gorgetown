/** Features applied along facades: plinth, belt courses, quoins, pilasters, buttresses, fins. */
import type { Ctx, Facade } from "../near";
import { evalPoly, minPoly, openingsFor, rowBot, rowSpec, strip } from "../near";
import { extrasOf } from "../extras";
import { lin } from "../util";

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
  const fins = has("fins") as { spacing?: number; color?: string } | undefined;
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
}
