/**
 * Gable-end vocabulary: rose windows and big traceried windows set in a gable.
 *
 * Gables are found from the measured shell: walk an outer facade and sample the roof surface just inside it. A gable
 * end is a facade whose roof profile rises to a peak somewhere inside its length (the ridge runs into the wall), as
 * opposed to an eave side where the roof just inside is flat at the wall top.
 *
 * Spec keys (loose `features` entries; types.ts has no slot for them yet):
 *   { type: "rose_window", side?: FeatureSide | "all", r?: number, count?: number, color?: "#hex" }
 *       circular traceried window centred under each gable peak (largest gables first): stone ring, radial mullions,
 *       a ring of foils; the glass always glows at night (stained glass lit from inside).
 *   { type: "tracery_window", side?: FeatureSide, w?: number, h?: number, lights?: number, gable?: boolean }
 *       one big pointed-arch window with vertical mullions, transoms and Y/curvilinear tracery in the head, centred
 *       under the gable peak on the chosen side (or on the facade midpoint when that side has no gable).
 */
import type { FeatureSide } from "../../types";
import type { Ctx, Facade } from "../near";
import { evalPoly, rowBot } from "../near";
import { angDiff, sideBearing } from "../util";
import { glassPoly, offset, outline, type KitCtx } from "../windows";
import { lin } from "../util";

export interface Gable { F: Facade; u: number; peak: number; base: number; prof: (u: number) => number }

const cache = new WeakMap<Ctx, Gable[]>();

/** Roof/wall-top profile along a facade: the wall top, or the roof surface just inside it when that is higher. */
function profileOf(c: Ctx, F: Facade): { us: number[]; hs: number[]; at: (u: number) => number } {
  const field = c.roofField;
  const n = Math.max(4, Math.ceil(F.len / 0.5)), us: number[] = [], hs: number[] = [];
  for (let i = 0; i <= n; i++) {
    const u = (F.len * i) / n;
    let h = evalPoly(F.top, u);
    if (field) for (const o of [0.45, 2.0]) {
      const r = field.at(F.ax + F.tx * u - F.nx * o, F.az + F.tz * u - F.nz * o);
      if (Number.isFinite(r) && r > h - 0.5 && r < h + 12) h = Math.max(h, r);
    }
    us.push(u); hs.push(h);
  }
  const at = (u: number) => { const t = Math.max(0, Math.min(n, (u / F.len) * n)), i = Math.min(n - 1, Math.floor(t)); return hs[i] + (hs[i + 1] - hs[i]) * (t - i); };
  return { us, hs, at };
}

/**
 * Gable ends, biggest first: outer facades and vertical roof-mesh faces (LiDAR shells often carry the gable
 * triangle as a vertical face above a flat collar) whose top profile peaks inside their length.
 */
export function findGables(c: Ctx, minRise = 2.2): Gable[] {
  const hit = cache.get(c);
  if (hit) return hit;
  const out: Gable[] = [];
  for (const F of [...c.fac, ...c.ifac]) {
    if (F.hole || F.len < 3.2) continue;
    const { us, hs, at } = profileOf(c, F), n = us.length - 1;
    let k = 0;
    for (let i = 1; i <= n; i++) if (hs[i] > hs[k]) k = i;
    const peak = hs[k], base = Math.min(hs[0], hs[n]);
    // the peak must be well inside the wall and both flanks must fall away from it (a ridge, not a step)
    if (us[k] < 1.4 || us[k] > F.len - 1.4 || peak - base < minRise) continue;
    if (peak - hs[0] < minRise * 0.6 || peak - hs[n] < minRise * 0.6) continue;
    // the peak plateau's middle (flat-topped LiDAR ridges)
    let k0 = k, k1 = k;
    while (k0 > 0 && hs[k0 - 1] > peak - 0.15) k0--;
    while (k1 < n && hs[k1 + 1] > peak - 0.15) k1++;
    out.push({ F, u: (us[k0] + us[k1]) / 2, peak, base, prof: at });
  }
  out.sort((a, b) => (b.peak - b.base) * b.F.len - (a.peak - a.base) * a.F.len);
  // one gable per wall plane (outer facade + its roof-mesh twin)
  const keep: Gable[] = [];
  for (const g of out) if (!keep.some((q) => Math.hypot(q.F.ax + q.F.tx * q.u - g.F.ax - g.F.tx * g.u, q.F.az + q.F.tz * q.u - g.F.az - g.F.tz * g.u) < 3)) keep.push(g);
  cache.set(c, keep);
  return keep;
}

const want = (side: FeatureSide | "all" | undefined, F: Facade) => side === undefined || side === "all" || angDiff(F.bearing, sideBearing(side)) <= 50;

/** Largest circle (centre y, radius) that fits under the gable profile around u, with its bottom at or above yMin. */
function fitCircle(g: Gable, rMax: number, yMin: number, margin: number): [number, number] | null {
  for (let r = rMax; r >= 0.7; r -= 0.1) {
    if (g.u - r < 0.4 || g.u + r > g.F.len - 0.4) continue;
    // highest centre that clears the profile everywhere across the circle
    let yc = Infinity;
    for (let i = -8; i <= 8; i++) { const du = (i / 8) * r; yc = Math.min(yc, g.prof(g.u + du) - margin - Math.sqrt(Math.max(0, r * r - du * du))); }
    if (yc - r >= yMin) return [Math.max(yMin + r, Math.min(yc, yMin + r + 0.6)), r];
  }
  return null;
}

export function roseWindows(c: Ctx, f: { side?: FeatureSide | "all"; r?: number; count?: number; color?: string }) {
  const gs = findGables(c).filter((g) => want(f.side, g.F));
  const max = f.count ?? 6;
  const yMin = c.n >= 1 ? Math.max(rowBot(c, c.n) - (c.n === 1 ? c.fh * 0.3 : 0.4), c.f0 + 3) : c.f0 + 2.5;
  let done = 0;
  for (const g of gs) {
    if (done >= max) break;
    const fit = fitCircle(g, f.r ?? Math.min(3.2, (g.peak - g.base) * 0.42 + 0.6), Math.min(yMin, g.base - 1.2), 0.55);
    if (!fit) continue;
    rose(c, g.F, g.u, fit[0], fit[1], f.color);
    done++;
  }
}

function rose(c: Ctx, F: Facade, u: number, yc: number, r: number, color?: string) {
  if (c.far) { farRose(c, F, u, yc, r, color); return; }
  const { mb } = c, kit = c.kit, T = mb.bucket("trim");
  const segs = c.lite ? 20 : 32, d = 0.06;
  mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.shift(u, yc, 0); mb.uvU = F.u0 + u; mb.uvV = yc;
  mb.noAO();
  const ring = (rad: number): number[] => { const p: number[] = []; for (let i = 0; i < segs; i++) { const a = (i / segs) * Math.PI * 2; p.push(Math.cos(a) * rad, Math.sin(a) * rad); } return p; };
  const gl = ring(r * 0.9);
  // stained glass: always lit at night (glow flag), coloured by the spec or a warm jewel default
  const k2: KitCtx = { ...kit, mb };
  glassPoly(k2, gl, d - 0.02, "leaded", r * 1.8, -r * 0.9, true, color);
  // outer moulding: a polychrome voussoir ring (accent) inside a stone ring
  mb.color(c.accentC);
  mb.band(mb.bucket(F.wallB), ring(r * 0.98), ring(r * 1.22), true, d + 0.01);
  mb.color(c.trimC);
  mb.band(T, gl, ring(r * 0.98), true, d + 0.03);
  if (!c.lite) mb.extrude(T, ring(r * 0.98), true, d - 0.02, d + 0.03, true);
  mb.band(T, ring(r * 1.22), ring(r * 1.32), true, d + 0.04);
  // hub
  mb.fan(T, ring(r * 0.2), d + 0.04);
  // radial mullions (spokes) and a ring of foils between them
  const sp = r > 1.6 ? 8 : 6, tk = Math.max(0.07, r * 0.05);
  for (let i = 0; i < sp; i++) {
    const a = (i / sp) * Math.PI * 2 + Math.PI / 2, ca = Math.cos(a), sa = Math.sin(a), pu = -sa * tk * 0.5, pv = ca * tk * 0.5;
    const r0 = r * 0.2, r1 = r * 0.9;
    mb.q(T, ca * r0 - pu, sa * r0 - pv, d + 0.035, ca * r1 - pu, sa * r1 - pv, d + 0.035, ca * r1 + pu, sa * r1 + pv, d + 0.035, ca * r0 + pu, sa * r0 + pv, d + 0.035);
  }
  if (!c.lite) {
    // foils: small rings at mid-radius between spokes (tracery circles)
    const fr = r * 0.2, fs = 10;
    for (let i = 0; i < sp; i++) {
      const a = ((i + 0.5) / sp) * Math.PI * 2 + Math.PI / 2, cx = Math.cos(a) * r * 0.6, cy = Math.sin(a) * r * 0.6;
      const inner: number[] = [], outer: number[] = [];
      for (let j = 0; j < fs; j++) { const b = (j / fs) * Math.PI * 2; inner.push(cx + Math.cos(b) * fr, cy + Math.sin(b) * fr); outer.push(cx + Math.cos(b) * (fr + tk * 0.7), cy + Math.sin(b) * (fr + tk * 0.7)); }
      mb.band(T, inner, outer, true, d + 0.033);
    }
    // inner ring joining the foils
    mb.band(T, ring(r * 0.37), ring(r * 0.37 + tk * 0.6), true, d + 0.034);
  }
}

export function traceryWindow(c: Ctx, f: { side?: FeatureSide; w?: number; h?: number; lights?: number }) {
  const gs = findGables(c).filter((g) => want(f.side, g.F));
  let F: Facade | null = null, u = 0, prof: ((u: number) => number) | null = null;
  if (gs.length) { F = gs[0].F; u = gs[0].u; prof = gs[0].prof; }
  else {
    let bl = 0;
    for (const G of c.fac) if (!G.hole && want(f.side, G) && G.len > bl) { bl = G.len; F = G; }
    if (!F) return;
    u = F.len / 2;
  }
  const { mb } = c, T = mb.bucket("trim");
  const top = prof ?? ((q: number) => evalPoly(F!.top, q));
  // size: requested, then shrunk to fit under the gable / wall top with a margin
  let w = Math.min(f.w ?? 4.5, F.len - 1.6), h = f.h ?? 8;
  const y0 = Math.max(c.f0 + Math.min(c.fh, 4.6) + 0.4, evalPoly(F.grd, u) + 3.2);
  for (let it = 0; it < 30; it++) {
    const o = outline("pointed", w, h, 4);
    let ok = true;
    for (let i = -6; i <= 6; i++) { const du = (i / 6) * (w / 2 + 0.4); if (y0 + o.topAt(Math.max(-w / 2, Math.min(w / 2, du))) + 0.7 > top(u + du)) { ok = false; break; } }
    if (ok) break;
    h *= 0.94; if (h < w * 1.3) w *= 0.95;
  }
  if (h < 2.5 || w < 1.2) return;
  if (c.far) { farTracery(c, F, u, y0, w, h, f.lights); return; }
  const o = outline("pointed", w, h, c.lite ? 8 : 14);
  const d = 0.05;
  mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.shift(u, y0, 0); mb.uvU = F.u0 + u; mb.uvV = y0;
  mb.noAO();
  // recessed glass behind a stone reveal (overlay on the wall plane)
  const rv = 0.35;
  const k2: KitCtx = { ...c.kit, mb };
  glassPoly(k2, o.pts, d - 0.02, "leaded", h, 0, false);
  mb.color(c.trimC);
  // surround: chamfered stone frame + hood mould
  const path: number[] = [], outer: number[] = [];
  for (let i = 1; i < o.pts.length / 2; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1]);
  path.push(o.pts[0], o.pts[1]);
  for (let i = 0; i < path.length; i += 2) { const pu = path[i], pv = path[i + 1]; outer.push(pu * (1 + 0.9 / w), pv > o.spring ? o.spring + (pv - o.spring) * (1 + 0.45 / (h - o.spring)) : pv); }
  mb.band(T, path, outer, false, d + rv * 0.3);
  if (!c.lite) { mb.extrude(T, outer, false, d, d + rv * 0.3, false); mb.extrude(T, path, false, d, d + rv * 0.3, true); }
  mb.box(T, -w / 2 - 0.5, w / 2 + 0.5, -0.3, 0.02, d, d + 0.28, 61); // sill
  // mullions (lights) up to the spring, then curving into the head
  const L = Math.max(2, f.lights ?? Math.max(3, Math.round(w / 0.9))), lw = w / L, tk = 0.12, fd = d + 0.06;
  const bar = (u0: number, v0: number, u1: number, v1: number, t: number) => {
    const du = u1 - u0, dv = v1 - v0, l = Math.hypot(du, dv) || 1, pu = (-dv / l) * t * 0.5, pv = (du / l) * t * 0.5;
    mb.q(T, u0 - pu, v0 - pv, fd, u1 - pu, v1 - pv, fd, u1 + pu, v1 + pv, fd, u0 + pu, v0 + pv, fd);
  };
  for (let i = 1; i < L; i++) bar(-w / 2 + lw * i, 0, -w / 2 + lw * i, o.spring, tk);
  // transoms
  const nt = Math.max(1, Math.round(o.spring / 2.2));
  for (let k = 1; k <= nt; k++) { const v = (o.spring * k) / (nt + 1); bar(-w / 2, v, w / 2, v, tk * 0.8); }
  // head tracery: each mullion continues as an arc to the apex region (curvilinear / Y tracery), plus a central circle
  const steps = c.lite ? 3 : 6, apex = h;
  for (let i = 1; i < L; i++) {
    const u0 = -w / 2 + lw * i, sg = Math.sign(u0) || 0;
    let pu = u0, pv = o.spring;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps, nu = u0 * (1 - t) + sg * -lw * 0.15 * t * (Math.abs(u0) > lw ? 1 : 0), nv = o.spring + (apex - o.spring) * 0.78 * Math.sin((t * Math.PI) / 2);
      bar(pu, pv, nu, Math.min(nv, o.topAt(nu) - 0.1), tk * 0.8); pu = nu; pv = Math.min(nv, o.topAt(nu) - 0.1);
    }
  }
  if (!c.lite) {
    const cr = Math.min(w * 0.18, (apex - o.spring) * 0.22), cy = o.spring + (apex - o.spring) * 0.55;
    const inner: number[] = [], outer2: number[] = [];
    for (let j = 0; j < 14; j++) { const b = (j / 14) * Math.PI * 2; inner.push(Math.cos(b) * cr, cy + Math.sin(b) * cr); outer2.push(Math.cos(b) * (cr + tk * 0.7), cy + Math.sin(b) * (cr + tk * 0.7)); }
    mb.band(T, inner, outer2, true, fd + 0.003);
  }
  // keep other facade features clear of it, and drop the ordinary windows it replaces (call before emitWalls)
  F.keep.push([u - w / 2 - 0.6, u + w / 2 + 0.6]);
  F.bays = F.bays.filter((q) => Math.abs(q - u) > w / 2 + Math.max(0.4, F.s / 2 - 0.3));
}

/** Default jewel tone of a rose window (the near glass shader's leaded default, `glassPoly`). */
const ROSE = "#6a4a5a";

/**
 * Far LOD rose: a flat glass disc (glows by its colour at night through the far shader's "farglow" bucket) inside a
 * dark-and-stone ring and a few spokes. ~40 triangles.
 */
function farRose(c: Ctx, F: Facade, u: number, yc: number, r: number, color?: string) {
  const { mb } = c, T = mb.bucket("trim"), segs = 12, d = 0.08;
  mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.shift(u, yc, 0); mb.noAO();
  const ring = (rad: number): number[] => { const p: number[] = []; for (let i = 0; i < segs; i++) { const a = (i / segs) * Math.PI * 2; p.push(Math.cos(a) * rad, Math.sin(a) * rad); } return p; };
  mb.color(lin(color ?? ROSE));
  mb.fan(mb.bucket("farglow"), ring(r * 0.92), d);
  mb.color(c.accentC);
  mb.band(mb.bucket(F.wallB), ring(r * 0.92), ring(r * 1.22), true, d + 0.01);
  mb.color(c.trimC);
  mb.band(T, ring(r * 1.22), ring(r * 1.32), true, d + 0.02);
  mb.fan(T, ring(r * 0.2), d + 0.02);
  const tk = Math.max(0.12, r * 0.07);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI, ca = Math.cos(a), sa = Math.sin(a), pu = -sa * tk * 0.5, pv = ca * tk * 0.5, R = r * 0.92;
    mb.q(T, -ca * R - pu, -sa * R - pv, d + 0.015, ca * R - pu, sa * R - pv, d + 0.015, ca * R + pu, sa * R + pv, d + 0.015, -ca * R + pu, -sa * R + pv, d + 0.015);
  }
}

/** Far LOD tracery window: a pointed glass panel (lit at night) in a stone frame, with its mullions. */
function farTracery(c: Ctx, F: Facade, u: number, y0: number, w: number, h: number, lights?: number) {
  const { mb } = c, T = mb.bucket("trim"), d = 0.08;
  const o = outline("pointed", w, h, 6);
  mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.shift(u, y0, 0); mb.noAO();
  // warm amber glass: the far shader glows "farglow" by its colour at night
  mb.color(lin("#5a4636"));
  mb.fan(mb.bucket("farglow"), o.pts, d);
  mb.color(c.trimC);
  const path: number[] = [];
  for (let i = 1; i < o.pts.length / 2; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1]);
  path.push(o.pts[0], o.pts[1]);
  mb.band(T, path, offset(path, 0.45, false), false, d + 0.02);
  mb.box(T, -w / 2 - 0.5, w / 2 + 0.5, -0.3, 0.02, d, d + 0.28, 17);
  const L = Math.max(2, lights ?? Math.max(3, Math.round(w / 0.9))), lw = w / L, tk = 0.16;
  for (let i = 1; i < L; i++) { const q = -w / 2 + lw * i; mb.box(T, q - tk / 2, q + tk / 2, 0, o.topAt(q) - 0.2, d, d + 0.03, 1); }
  const nt = Math.max(1, Math.round(o.spring / 2.2));
  for (let k = 1; k <= nt; k++) { const v = (o.spring * k) / (nt + 1); mb.box(T, -w / 2, w / 2, v - tk / 2, v + tk / 2, d, d + 0.03, 1); }
}

type Loose = { type: string; [k: string]: unknown };
/** Gable features that replace ordinary windows: run after planDoors, before emitWalls. */
/** Far LOD: cheap rose and tracery windows (flat glowing glass + stone ring / mullions). */
export function farGableFeatures(c: Ctx) {
  for (const f of (c.style.features ?? []) as Loose[]) {
    try {
      if (f.type === "rose_window") roseWindows(c, f as Parameters<typeof roseWindows>[1]);
      else if (f.type === "tracery_window") traceryWindow(c, f as Parameters<typeof traceryWindow>[1]);
    } catch (e) { console.warn("arch far gable", c.rec.id, e); }
  }
}
export function gableFeaturesBeforeWalls(c: Ctx) {
  if (c.far) return;
  for (const f of (c.style.features ?? []) as Loose[]) if (f.type === "tracery_window") { try { traceryWindow(c, f as Parameters<typeof traceryWindow>[1]); } catch (e) { console.warn("arch tracery", c.rec.id, e); } }
}
/** Overlays set into gables above the windows: run after emitWalls. */
export function gableFeatures(c: Ctx) {
  if (c.far) return;
  for (const f of (c.style.features ?? []) as Loose[]) if (f.type === "rose_window") { try { roseWindows(c, f as Parameters<typeof roseWindows>[1]); } catch (e) { console.warn("arch rose", c.rec.id, e); } }
}
