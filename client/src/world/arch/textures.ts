/**
 * Procedural, tileable material textures generated at runtime (no shipped image files).
 *
 * Every surface texture is a pair:
 *   map    RGBA8, linear data. rgb = multiplicative colour variation (128 = ×1.0, so the per-building tint in the
 *          vertex colours is what you actually see on average), a = 255 on the unit (stone/brick/board), 0 in the joint.
 *   normal RGBA8. rgb = tangent-space normal, a = roughness variation.
 * UVs are in metres; `tile` is the edge length in metres that one repeat covers.
 */
import * as THREE from "three";
import type { RoofMaterial, WallMaterial } from "../types";
import { clamp, hash01, rng } from "./util";

export interface TexSet {
  map: THREE.DataTexture;
  normal: THREE.DataTexture;
  /** Metres covered by one repeat. */
  tile: number;
  /** Mean joint (mortar) coverage 0..1, used to compensate the tint so the average wall colour equals the spec. */
  jointFrac: number;
}

interface Rect { x: number; y: number; w: number; h: number }
type Prof = "bevel" | "pillow" | "lap" | "flat";

interface SurfOpts {
  rects: Rect[];
  /** Joint width in pixels (at N = 1024). */
  joint: number;
  /** false → joints keep the unit colour (painted brick, wood laps, metal seams). */
  mortar: boolean;
  prof: Prof;
  bevel: number;
  /** Normal-map strength. */
  relief: number;
  /** Per-unit colour multiplier. */
  color: (r: () => number, i: number) => [number, number, number];
  grain: number;
  mottle: number;
  /** Height noise inside a unit (rock face, brick pits). */
  bump: number;
  edgeDark?: number;
  /** Darkened strip at the top of each unit (shadow of the lap above). */
  lapShadow?: number;
  /** Vertical weather streaks amplitude. */
  streak?: number;
  /** Horizontal grain stretch for wood/board marks (1 = isotropic). */
  grainStretchX?: number;
  roughBase?: number;
  roughVar?: number;
  /** Extra per-pixel hook: (x, y, unitIndex, lx, ly, rect) → colour multiplier and height delta. */
  extra?: (x: number, y: number, lx: number, ly: number, r: Rect, rv: number, out: Float32Array) => void;
}

/** Tileable fbm in roughly [-1, 1], N×N. */
function fbm(N: number, cellsX: number, cellsY: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(N * N);
  let amp = 1, tot = 0;
  for (let o = 0; o < octaves; o++) {
    const cx = Math.min(N, cellsX << o), cy = Math.min(N, cellsY << o);
    const g = new Float32Array(cx * cy);
    const r = rng(seed * 7919 + o * 104729 + 13);
    for (let i = 0; i < g.length; i++) g[i] = r() * 2 - 1;
    const sx = cx / N, sy = cy / N;
    for (let y = 0; y < N; y++) {
      const fy = y * sy, y0 = Math.floor(fy), ty0 = fy - y0, ty = ty0 * ty0 * (3 - 2 * ty0);
      const ya = (y0 % cy) * cx, yb = ((y0 + 1) % cy) * cx;
      const row = y * N;
      for (let x = 0; x < N; x++) {
        const fx = x * sx, x0 = Math.floor(fx), tx0 = fx - x0, tx = tx0 * tx0 * (3 - 2 * tx0);
        const xa = x0 % cx, xb = (x0 + 1) % cx;
        const a = g[ya + xa], b = g[ya + xb], c = g[yb + xa], d = g[yb + xb];
        out[row + x] += amp * (a + (b - a) * tx + (c - a + (a - b - c + d) * tx) * ty);
      }
    }
    tot += amp;
    amp *= 0.5;
  }
  const k = 1 / tot;
  for (let i = 0; i < out.length; i++) out[i] *= k * 1.6;
  return out;
}

function makeTextures(N: number, o: SurfOpts, seed: number): { map: Uint8Array; normal: Uint8Array; jointFrac: number } {
  const S = N / 1024;
  const rects = o.rects;
  const ids = new Int32Array(N * N).fill(-1);
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    for (let y = 0; y < r.h; y++) {
      const row = ((r.y + y) % N) * N;
      for (let x = 0; x < r.w; x++) ids[row + ((r.x + x) % N)] = i;
    }
  }
  const rnd = rng(seed + 1);
  const cols = new Float32Array(rects.length * 3), rvs = new Float32Array(rects.length), offs = new Int32Array(rects.length * 2);
  for (let i = 0; i < rects.length; i++) {
    const c = o.color(rnd, i);
    cols[i * 3] = c[0]; cols[i * 3 + 1] = c[1]; cols[i * 3 + 2] = c[2];
    rvs[i] = rnd();
    offs[i * 2] = Math.floor(rnd() * N); offs[i * 2 + 1] = Math.floor(rnd() * N);
  }
  const sx = o.grainStretchX ?? 1;
  const fine = fbm(N, Math.max(2, Math.round(160 / sx)), 160, 2, seed + 11);
  const mid = fbm(N, Math.max(2, Math.round(24 / sx)), 24, 3, seed + 23);
  const streakN = o.streak ? fbm(N, 96, 3, 2, seed + 37) : null;
  const height = new Float32Array(N * N);
  const vr = new Float32Array(N * N * 3);
  const jt = new Float32Array(N * N);
  const rough = new Float32Array(N * N);
  const jw = o.joint * S * 0.5, bev = Math.max(0.5, o.bevel * S);
  const ex = new Float32Array(4);
  let jointSum = 0;
  const edgeDark = o.edgeDark ?? 0, lapSh = o.lapShadow ?? 0, rb = o.roughBase ?? 0.8, rvAmp = o.roughVar ?? 0.15;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const p = y * N + x;
      const id = ids[p];
      if (id < 0) { jt[p] = 1; jointSum++; vr[p * 3] = vr[p * 3 + 1] = vr[p * 3 + 2] = 1; rough[p] = 0.95; continue; }
      const r = rects[id];
      const lx = ((x - r.x + N) % N) + 0.5, ly = ((y - r.y + N) % N) + 0.5;
      const dxe = Math.min(lx, r.w - lx), dye = Math.min(ly, r.h - ly);
      const de = Math.min(dxe, dye);
      const j = clamp(jw - de + 0.5, 0, 1);
      // noise sampled with a per-unit offset so patterns don't run across joints
      const np = ((y + offs[id * 2 + 1]) % N) * N + ((x + offs[id * 2]) % N);
      const nf = fine[np], nm = mid[np];
      let hp: number;
      const t = clamp((de - jw) / bev, 0, 1);
      const sm = t * t * (3 - 2 * t);
      if (o.prof === "bevel") hp = sm;
      else if (o.prof === "pillow") {
        // rock-faced: drafted margin then an irregular raised face
        const ux = (lx / r.w) * 2 - 1, uy = (ly / r.h) * 2 - 1;
        hp = sm * (0.55 + 0.45 * (1 - 0.5 * (ux * ux + uy * uy)) + nm * 0.55);
      } else if (o.prof === "lap") {
        const tx = clamp((dxe - jw) / Math.max(1, bev * 0.5), 0, 1);
        hp = (1 - ly / r.h) * (0.25 + 0.75 * tx) + 0.15 * tx;
      } else hp = 1;
      ex[0] = 1; ex[1] = 1; ex[2] = 1; ex[3] = 0;
      if (o.extra) o.extra(x, y, lx, ly, r, rvs[id], ex);
      let h = hp + nf * o.bump + nm * o.bump * 0.6 + ex[3];
      let cm = 1 + nf * o.grain + nm * o.mottle;
      if (edgeDark) cm *= 1 - edgeDark * (1 - sm);
      if (lapSh) { const tt = clamp((r.h - ly) / (lapSh * S), 0, 1); cm *= 0.62 + 0.38 * tt; }
      if (streakN) cm *= 1 + streakN[y * N + x] * (o.streak as number);
      if (o.mortar) { h *= 1 - j; jointSum += j; jt[p] = j; } else { h *= 1 - j * 0.85; cm *= 1 - j * 0.45; }
      height[p] = h;
      vr[p * 3] = cols[id * 3] * cm * ex[0]; vr[p * 3 + 1] = cols[id * 3 + 1] * cm * ex[1]; vr[p * 3 + 2] = cols[id * 3 + 2] * cm * ex[2];
      rough[p] = clamp(rb + (rvs[id] - 0.5) * rvAmp + nf * rvAmp * 0.6 + (o.mortar ? j * 0.15 : 0), 0, 1);
    }
  }
  // normalise the mean variation of the non-joint area to 1 per channel so the tint is exact
  const mean = [0, 0, 0];
  let wsum = 0;
  for (let p = 0; p < N * N; p++) { const w = 1 - jt[p]; wsum += w; mean[0] += vr[p * 3] * w; mean[1] += vr[p * 3 + 1] * w; mean[2] += vr[p * 3 + 2] * w; }
  const k = [wsum / mean[0], wsum / mean[1], wsum / mean[2]];
  const map = new Uint8Array(N * N * 4), normal = new Uint8Array(N * N * 4);
  const rel = o.relief * S;
  for (let y = 0; y < N; y++) {
    const yu = ((y + 1) % N) * N, yd = ((y + N - 1) % N) * N, row = y * N;
    for (let x = 0; x < N; x++) {
      const p = row + x, q = p * 4;
      map[q] = clamp(vr[p * 3] * k[0] * 127.5, 0, 255);
      map[q + 1] = clamp(vr[p * 3 + 1] * k[1] * 127.5, 0, 255);
      map[q + 2] = clamp(vr[p * 3 + 2] * k[2] * 127.5, 0, 255);
      map[q + 3] = (1 - jt[p]) * 255;
      const xr = (x + 1) % N, xl = (x + N - 1) % N;
      const dx = (height[row + xl] - height[row + xr]) * rel, dy = (height[yd + x] - height[yu + x]) * rel;
      const il = 1 / Math.hypot(dx, dy, 1);
      normal[q] = (dx * il * 0.5 + 0.5) * 255;
      normal[q + 1] = (dy * il * 0.5 + 0.5) * 255;
      normal[q + 2] = (il * 0.5 + 0.5) * 255;
      normal[q + 3] = rough[p] * 255;
    }
  }
  return { map, normal, jointFrac: jointSum / (N * N) };
}

// ───────────────────────── unit layouts (all in 1024-px space, scaled later) ─────────────────────────

/** Random (broken-course) ashlar on a G×G grid: the Llenroc look. */
function randomAshlar(G: number, seed: number, maxH = 3, maxW = 7): Rect[] {
  const occ = new Uint8Array(G * G);
  const r = rng(seed);
  const cell = 1024 / G;
  const out: Rect[] = [];
  for (let y = 0; y < G; y++)
    for (let x = 0; x < G; x++) {
      if (occ[y * G + x]) continue;
      const q = r();
      let h = q < 0.3 ? 1 : q < 0.75 ? 2 : maxH;
      let w = Math.max(1, Math.round(h * (1.2 + r() * 2.2)));
      if (w > maxW) w = maxW;
      if (h === 1 && w < 2) w = 2;
      // shrink to the free block (wrapping)
      const free = (ww: number, hh: number) => {
        for (let j = 0; j < hh; j++) for (let i = 0; i < ww; i++) if (occ[((y + j) % G) * G + ((x + i) % G)]) return false;
        return true;
      };
      while (h > 1 && !free(1, h)) h--;
      while (w > 1 && !free(w, h)) w--;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) occ[((y + j) % G) * G + ((x + i) % G)] = 1;
      out.push({ x: Math.round(x * cell), y: Math.round(y * cell), w: Math.round((x + w) * cell) - Math.round(x * cell), h: Math.round((y + h) * cell) - Math.round(y * cell) });
    }
  return out;
}

/** Courses of given heights (px, must sum to 1024) with random unit lengths. */
function coursed(heights: number[], minLen: number, maxLen: number, seed: number): Rect[] {
  const r = rng(seed);
  const out: Rect[] = [];
  let y = 0;
  for (const h of heights) {
    let x = Math.round(r() * maxLen);
    const start = x;
    while (x < start + 1024) {
      let w = Math.round(minLen + r() * (maxLen - minLen));
      if (start + 1024 - (x + w) < minLen) w = start + 1024 - x;
      out.push({ x: x % 1024, y, w, h });
      x += w;
    }
    y += h;
  }
  return out;
}

/** Regular bond: `cols` × `rows` units, each row offset by `offset` of a unit. */
function bond(cols: number, rows: number, offset = 0.5, headerEvery = 0): Rect[] {
  const out: Rect[] = [];
  for (let j = 0; j < rows; j++) {
    const y0 = Math.round((j * 1024) / rows), y1 = Math.round(((j + 1) * 1024) / rows);
    const header = headerEvery > 0 && j % headerEvery === headerEvery - 1;
    const n = header ? cols * 2 : cols;
    const off = header ? 0.25 : (j % 2) * offset + (offset !== 0.5 ? (j * offset) % 1 : 0);
    for (let i = 0; i < n; i++) {
      const x0 = Math.round(((i + off) * 1024) / n), x1 = Math.round(((i + 1 + off) * 1024) / n);
      out.push({ x: x0 % 1024, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  }
  return out;
}

/** Integer course heights proportional to `weights`, summing to exactly 1024. */
function rows(weights: number[]): number[] {
  const tot = weights.reduce((a, b) => a + b, 0);
  const out: number[] = [];
  let acc = 0, prev = 0;
  for (const w of weights) { acc += w; const y = Math.round((acc / tot) * 1024); out.push(y - prev); prev = y; }
  return out;
}
const rep = (n: number, pattern: number[]): number[] => new Array(n).fill(0).map((_, i) => pattern[i % pattern.length]);

function scaleRects(rs: Rect[], N: number): Rect[] {
  if (N === 1024) return rs;
  const s = N / 1024;
  return rs.map((r) => {
    const x = Math.round(r.x * s), y = Math.round(r.y * s);
    return { x: x % N, y: y % N, w: Math.max(1, Math.round((r.x + r.w) * s) - x), h: Math.max(1, Math.round((r.y + r.h) * s) - y) };
  });
}

const grey = (r: () => number, amp: number): [number, number, number] => { const b = 1 + (r() - 0.5) * 2 * amp; return [b, b, b]; };

interface Recipe { tile: number; build: (seed: number) => SurfOpts }

const brick = (amp: number, hueAmp: number, mortar: boolean, flash = 0): Recipe => ({
  tile: 3.6,
  build: () => ({
    rects: bond(16, 48, 0.5),
    joint: 3.1, mortar, prof: "bevel", bevel: 1.6, relief: 1.7,
    color: (r) => {
      const b = 1 + (r() - 0.5) * 2 * amp, h = (r() - 0.5) * 2 * hueAmp;
      const f = flash > 0 && r() < flash ? 0.72 : 1; // occasional dark "flashed" brick
      return [b * (1 + h) * f, b * f, b * (1 - h) * f];
    },
    grain: 0.035, mottle: 0.05, bump: 0.1, edgeDark: 0.05, roughBase: 0.86, roughVar: 0.12,
  }),
});

const WALL: Record<WallMaterial, Recipe> = {
  llenroc: {
    tile: 4.8,
    build: (seed) => ({
      rects: randomAshlar(48, seed + 5),
      joint: 3.4, mortar: true, prof: "pillow", bevel: 5, relief: 2.6,
      color: (r) => {
        const q = r(), b = 1 + (r() - 0.5) * 0.3;
        if (q < 0.58) return [0.93 * b, 0.985 * b, 1.07 * b]; // grey-blue
        if (q < 0.8) return [1.2 * b, 1.02 * b, 0.8 * b]; // rust / ochre
        if (q < 0.92) return [1.1 * b, 1.05 * b, 0.92 * b]; // tan
        return [0.74 * b, 0.76 * b, 0.8 * b]; // dark
      },
      grain: 0.03, mottle: 0.09, bump: 0.22, edgeDark: 0.08, roughBase: 0.9, roughVar: 0.1,
    }),
  },
  bluestone_ashlar: {
    tile: 4.8,
    build: (seed) => ({
      rects: coursed(rows(rep(20, [3, 2])), 70, 190, seed + 3),
      joint: 2.8, mortar: true, prof: "pillow", bevel: 4, relief: 2.0,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.22, w = (r() - 0.5) * 0.08; return [b * (1 + w), b, b * (1 - w)]; },
      grain: 0.03, mottle: 0.07, bump: 0.16, edgeDark: 0.07, roughBase: 0.88, roughVar: 0.1,
    }),
  },
  limestone: {
    tile: 4.8,
    build: () => ({
      rects: bond(4, 12, 0.5),
      joint: 1.7, mortar: true, prof: "bevel", bevel: 1.2, relief: 0.9,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.07, w = (r() - 0.5) * 0.03; return [b * (1 + w), b, b * (1 - w)]; },
      grain: 0.015, mottle: 0.03, bump: 0.03, streak: 0.035, roughBase: 0.78, roughVar: 0.06,
    }),
  },
  sandstone_red: {
    tile: 4.8,
    build: (seed) => ({
      rects: coursed(rows(rep(16, [9, 7])), 90, 230, seed + 9),
      joint: 2.6, mortar: true, prof: "pillow", bevel: 4, relief: 1.8,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.2, w = (r() - 0.5) * 0.1; return [b * (1 + w * 0.5), b * (1 - w * 0.3), b * (1 - w)]; },
      grain: 0.035, mottle: 0.08, bump: 0.15, edgeDark: 0.06, roughBase: 0.9, roughVar: 0.08,
    }),
  },
  brick_red: brick(0.14, 0.05, true, 0.07),
  brick_buff: brick(0.1, 0.035, true, 0.04),
  brick_brown: brick(0.16, 0.05, true, 0.1),
  brick_painted: brick(0.02, 0, false),
  concrete: {
    tile: 4.8,
    build: () => ({
      rects: bond(2, 4, 0),
      joint: 2.2, mortar: false, prof: "bevel", bevel: 1.5, relief: 0.8,
      color: (r) => grey(r, 0.035),
      grain: 0.02, mottle: 0.05, bump: 0.035, streak: 0.045, roughBase: 0.82, roughVar: 0.08,
      extra: (_x, _y, lx, ly, r, _rv, out) => {
        // form-tie holes
        const S = r.w / 512;
        const fx = (lx / r.w) * 4, fy = (ly / r.h) * 2;
        const dx = (fx - Math.floor(fx) - 0.5) * (r.w / 4), dy = (fy - Math.floor(fy) - 0.5) * (r.h / 2);
        const d = Math.hypot(dx, dy);
        if (d < 3.2 * S) { out[3] = -0.5; out[0] = out[1] = out[2] = 0.8; }
      },
    }),
  },
  concrete_board: {
    tile: 3.6,
    build: (seed) => ({
      rects: coursed(rows(rep(24, [1])), 500, 1024, seed + 4),
      joint: 1.6, mortar: false, prof: "bevel", bevel: 1, relief: 1.3,
      color: (r) => grey(r, 0.06),
      grain: 0.05, mottle: 0.04, bump: 0.14, grainStretchX: 14, streak: 0.03, roughBase: 0.84, roughVar: 0.1,
    }),
  },
  stucco: {
    tile: 3.0,
    build: () => ({
      rects: [{ x: 0, y: 0, w: 1024, h: 1024 }],
      joint: 0, mortar: false, prof: "flat", bevel: 1, relief: 1.2,
      color: () => [1, 1, 1],
      grain: 0.02, mottle: 0.035, bump: 0.2, streak: 0.02, roughBase: 0.92, roughVar: 0.05,
    }),
  },
  clapboard: {
    tile: 2.64,
    build: (seed) => ({
      rects: coursed(rows(rep(24, [1])), 600, 1024, seed + 2),
      joint: 1.0, mortar: false, prof: "lap", bevel: 1, relief: 2.4,
      color: (r) => grey(r, 0.025),
      grain: 0.02, mottle: 0.012, bump: 0.03, grainStretchX: 18, lapShadow: 4.5, roughBase: 0.7, roughVar: 0.06,
    }),
  },
  shingle: {
    tile: 2.6,
    build: (seed) => ({
      rects: coursed(rows(rep(20, [1])), 34, 82, seed + 6),
      joint: 1.5, mortar: false, prof: "lap", bevel: 1.5, relief: 2.6,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.22, w = (r() - 0.5) * 0.06; return [b * (1 + w), b, b * (1 - w)]; },
      grain: 0.05, mottle: 0.03, bump: 0.08, lapShadow: 5, roughBase: 0.88, roughVar: 0.1,
    }),
  },
  metal_panel: {
    tile: 4.8,
    build: () => ({
      rects: bond(4, 8, 0),
      joint: 2.4, mortar: false, prof: "bevel", bevel: 1.2, relief: 1.6,
      color: (r) => grey(r, 0.02),
      grain: 0.006, mottle: 0.012, bump: 0.008, roughBase: 0.42, roughVar: 0.06,
    }),
  },
  corten: {
    tile: 4.8,
    build: () => ({
      rects: bond(4, 4, 0),
      joint: 2.2, mortar: false, prof: "bevel", bevel: 1.2, relief: 1.2,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.1, w = (r() - 0.5) * 0.08; return [b * (1 + w), b, b * (1 - w * 1.5)]; },
      grain: 0.05, mottle: 0.14, bump: 0.05, streak: 0.08, roughBase: 0.9, roughVar: 0.08,
    }),
  },
  terracotta: {
    tile: 3.6,
    build: () => ({
      rects: bond(3, 12, 0),
      joint: 2.6, mortar: false, prof: "bevel", bevel: 1.5, relief: 1.8,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.09, w = (r() - 0.5) * 0.04; return [b * (1 + w), b, b * (1 - w)]; },
      grain: 0.015, mottle: 0.02, bump: 0.02, roughBase: 0.72, roughVar: 0.06,
    }),
  },
  marble: {
    tile: 4.8,
    build: () => ({
      rects: bond(4, 8, 0.5),
      joint: 1.4, mortar: true, prof: "bevel", bevel: 1, relief: 0.6,
      color: (r) => grey(r, 0.03),
      grain: 0.01, mottle: 0.05, bump: 0.01, streak: 0.02, roughBase: 0.45, roughVar: 0.08,
    }),
  },
  glass_curtain: {
    tile: 4.8,
    build: () => ({
      rects: bond(4, 8, 0),
      joint: 2, mortar: false, prof: "bevel", bevel: 1, relief: 1.0,
      color: (r) => grey(r, 0.015),
      grain: 0.004, mottle: 0.008, bump: 0.004, roughBase: 0.35, roughVar: 0.05,
    }),
  },
};

const slate = (amp: number, hue: number): Recipe => ({
  tile: 3.84,
  build: (seed) => ({
    rects: coursed(rows(rep(20, [1])), 62, 92, seed + 8),
    joint: 1.3, mortar: false, prof: "lap", bevel: 1.4, relief: 2.2,
    color: (r) => { const b = 1 + (r() - 0.5) * 2 * amp, w = (r() - 0.5) * 2 * hue; return [b * (1 + w), b * (1 + w * 0.2), b * (1 - w)]; },
    grain: 0.03, mottle: 0.04, bump: 0.05, lapShadow: 3.5, roughBase: 0.72, roughVar: 0.14,
  }),
});

const ROOF: Record<RoofMaterial, Recipe> = {
  slate: slate(0.13, 0.035),
  slate_green: slate(0.12, 0.05),
  asphalt_shingle: {
    tile: 3.9,
    build: (seed) => ({
      rects: coursed(rows(rep(26, [1])), 78, 84, seed + 12),
      joint: 1.0, mortar: false, prof: "lap", bevel: 1, relief: 1.5,
      color: (r) => grey(r, 0.09),
      grain: 0.07, mottle: 0.03, bump: 0.12, lapShadow: 2.5, roughBase: 0.95, roughVar: 0.04,
    }),
  },
  tile_red: {
    tile: 3.2,
    build: () => ({
      rects: bond(16, 10, 0),
      joint: 1.5, mortar: false, prof: "lap", bevel: 6, relief: 3.2,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.2, w = (r() - 0.5) * 0.08; return [b * (1 + w), b, b * (1 - w)]; },
      grain: 0.03, mottle: 0.04, bump: 0.04, lapShadow: 5, roughBase: 0.8, roughVar: 0.1,
      extra: (_x, _y, lx, _ly, r, _rv, out) => { const t = lx / r.w; out[3] = Math.sin(t * Math.PI) * 0.8; const s = 0.82 + 0.18 * Math.sin(t * Math.PI); out[0] = out[1] = out[2] = s; },
    }),
  },
  metal_standing_seam: {
    tile: 3.6,
    build: () => ({
      rects: bond(8, 1, 0),
      joint: 0, mortar: false, prof: "flat", bevel: 1, relief: 3.0,
      color: (r) => grey(r, 0.018),
      grain: 0.006, mottle: 0.015, bump: 0.006, roughBase: 0.45, roughVar: 0.06,
      extra: (_x, _y, lx, _ly, r, _rv, out) => {
        const d = Math.min(lx, r.w - lx);
        const S = r.w / 128;
        if (d < 4.5 * S) { const t = 1 - d / (4.5 * S); out[3] = t * 1.6; const s = 1 + 0.12 * t - (d > 3 * S ? 0.2 : 0); out[0] = out[1] = out[2] = s; }
      },
    }),
  },
  copper_green: {
    tile: 3.6,
    build: () => ({
      rects: bond(6, 1, 0),
      joint: 0, mortar: false, prof: "flat", bevel: 1, relief: 2.6,
      color: (r) => { const b = 1 + (r() - 0.5) * 0.05; return [b, b, b]; },
      grain: 0.02, mottle: 0.07, bump: 0.02, streak: 0.06, roughBase: 0.75, roughVar: 0.1,
      extra: (_x, _y, lx, _ly, r, _rv, out) => {
        const d = Math.min(lx, r.w - lx);
        const S = r.w / 170;
        if (d < 5 * S) { const t = 1 - d / (5 * S); out[3] = t * 1.5; const s = 1 + 0.1 * t - (d > 3.2 * S ? 0.16 : 0); out[0] = out[1] = out[2] = s; }
      },
    }),
  },
  membrane_light: {
    tile: 6.0,
    build: () => ({
      rects: bond(2, 2, 0),
      joint: 1.2, mortar: false, prof: "bevel", bevel: 1, relief: 0.6,
      color: (r) => grey(r, 0.02),
      grain: 0.012, mottle: 0.05, bump: 0.02, roughBase: 0.9, roughVar: 0.05,
    }),
  },
  membrane_dark: {
    tile: 6.0,
    build: () => ({
      rects: bond(2, 4, 0),
      joint: 1.2, mortar: false, prof: "bevel", bevel: 1, relief: 0.6,
      color: (r) => grey(r, 0.03),
      grain: 0.02, mottle: 0.07, bump: 0.03, roughBase: 0.92, roughVar: 0.05,
    }),
  },
  gravel: {
    tile: 3.0,
    build: () => ({
      rects: [{ x: 0, y: 0, w: 1024, h: 1024 }],
      joint: 0, mortar: false, prof: "flat", bevel: 1, relief: 1.6,
      color: () => [1, 1, 1],
      grain: 0.06, mottle: 0.05, bump: 0.3, roughBase: 0.96, roughVar: 0.03,
    }),
  },
  glass: {
    tile: 3.0,
    build: () => ({
      rects: bond(3, 2, 0),
      joint: 3, mortar: false, prof: "bevel", bevel: 1, relief: 1.2,
      color: (r) => grey(r, 0.02),
      grain: 0.004, mottle: 0.01, bump: 0.004, roughBase: 0.2, roughVar: 0.04,
    }),
  },
  concrete: {
    tile: 4.8,
    build: () => ({
      rects: bond(2, 2, 0),
      joint: 1.6, mortar: false, prof: "bevel", bevel: 1, relief: 0.7,
      color: (r) => grey(r, 0.03),
      grain: 0.025, mottle: 0.06, bump: 0.05, streak: 0.03, roughBase: 0.88, roughVar: 0.06,
    }),
  },
};

function toTex(data: Uint8Array, N: number, aniso: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** A texture pair as raw RGBA8 arrays (made on the main thread or in the near-build worker; same result). */
export interface TexData { key: string; map: Uint8Array; normal: Uint8Array; tile: number; jointFrac: number }

/** Generate the texture pair for "w:<WallMaterial>" / "r:<RoofMaterial>" at N×N. Pure (no DOM, no GPU). */
export function texData(key: string, N: number): TexData {
  const wall = key.startsWith("w:"), m = key.slice(2);
  const rc = wall ? WALL[m as WallMaterial] ?? WALL.concrete : ROOF[m as RoofMaterial] ?? ROOF.membrane_light;
  const seed = Math.floor((wall ? hash01(m.length, m.charCodeAt(0), m.charCodeAt(m.length - 1)) : hash01(m.length * 3, m.charCodeAt(0), m.charCodeAt(m.length - 1))) * 1e6);
  const o = rc.build(seed);
  o.rects = scaleRects(o.rects, N);
  const r = makeTextures(N, o, seed);
  return { key, map: r.map, normal: r.normal, tile: rc.tile, jointFrac: o.mortar ? r.jointFrac : 0 };
}

export class TextureLib {
  private cache = new Map<string, TexSet>();
  constructor(readonly N: number, private aniso: number) {}
  wall(m: WallMaterial): TexSet { return this.get("w:" + m); }
  roof(m: RoofMaterial): TexSet { return this.get("r:" + m); }
  has(key: string) { return this.cache.has(key); }
  /** Add a pair generated elsewhere (the near-build worker). */
  put(d: TexData) { if (!this.cache.has(d.key)) this.cache.set(d.key, this.make(d)); }
  private make(d: TexData): TexSet {
    const t = { map: toTex(d.map, this.N, this.aniso), normal: toTex(d.normal, this.N, this.aniso), tile: d.tile, jointFrac: d.jointFrac };
    t.map.repeat.set(1 / d.tile, 1 / d.tile);
    t.normal.repeat.set(1 / d.tile, 1 / d.tile);
    return t;
  }
  private get(key: string): TexSet {
    let t = this.cache.get(key);
    if (t) return t;
    t = this.make(texData(key, this.N));
    this.cache.set(key, t);
    return t;
  }
  dispose() { for (const t of this.cache.values()) { t.map.dispose(); t.normal.dispose(); } this.cache.clear(); }
}
