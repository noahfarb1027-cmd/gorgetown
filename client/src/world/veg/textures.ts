/**
 * Procedural vegetation textures (drawn once at init with Canvas2D — nothing is downloaded, nothing is a photo).
 *
 * ATLAS (RGBA8, 4×4 tiles). Every tile is one "spray": a branchlet with its side twigs, drawn bottom-centre → top.
 *   R = twig coverage        G = leaf / needle coverage
 *   B = per-leaf id (0..1)   A = per-leaf shade
 * The per-leaf id lets the shader drop individual leaves (density), so one tile serves summer (all leaves),
 * fall (most), late fall (a few clinging brown ones) and winter (twigs only) with no geometry change.
 *
 * BARK (RGBA8, tiling): R = furrowed bark, G = smooth bark with horizontal lenticels (birch, cherry),
 * B = mottled plates (London plane, pine).
 */
import * as THREE from "three";
import { Rng } from "./rng";

export const ATLAS_COLS = 4;
export const ATLAS_ROWS = 4;

/** Tile indices by style (see species.ts for which variant uses which). */
export const TILES = {
  oak: [0, 1, 2, 3],
  maple: [4, 5],
  fine: [6, 7],
  orn: [8, 9],
  shrub: [10],
  locust: [11],
  spruce: [12],
  hemlock: [13],
  pine: [14],
  scale: [15],
} as const;

export interface VegTextures {
  atlas: THREE.DataTexture;
  bark: THREE.DataTexture;
  atlasPx: number;
  dispose(): void;
}

type Ctx = CanvasRenderingContext2D; // (an OffscreenCanvas 2D context in the texture worker: same API)
type LeafShape = "ovate" | "oak" | "maple" | "round";

interface SprayStyle {
  nodes: [number, number, number];
  width: [number, number, number];
  ratio: [number, number];
  ang: [number, number];
  zig: number;
  zigAlt: number;
  opposite: boolean;
  /** Side-twig curvature per node: + sweeps toward the tip, − droops. */
  curve: number;
  depth: 1 | 2;
  sideFrom: number;
  leaf: { shape: LeafShape; size: number; n: number; spread: number } | null;
}

const TAU = Math.PI * 2;

function leafPoly(shape: LeafShape, x: number, y: number, ang: number, size: number, out: number[]): void {
  out.length = 0;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const put = (lx: number, ly: number) => {
    out.push(x + (lx * ca - ly * sa) * size, y + (lx * sa + ly * ca) * size);
  };
  if (shape === "maple") {
    // palmate, five pointed lobes, polar around the leaf centre
    const cx = 0.4;
    const lobes: [number, number, number][] = [
      [0, 0.6, 0.5], [1.05, 0.52, 0.5], [-1.05, 0.52, 0.5], [2.15, 0.36, 0.55], [-2.15, 0.36, 0.55],
    ];
    const N = 44;
    for (let i = 0; i < N; i++) {
      const th = -Math.PI + (i / N) * TAU;
      let r = 0.17;
      for (const [t0, L, hw] of lobes) {
        let d = Math.abs(th - t0);
        if (d > Math.PI) d = TAU - d;
        const k = 1 - d / hw;
        if (k > 0) r = Math.max(r, 0.17 + (L - 0.17) * Math.pow(k, 0.75));
      }
      if (Math.abs(Math.abs(th) - Math.PI) < 0.22) r *= 0.55; // petiole notch
      put(cx + Math.cos(th) * r, Math.sin(th) * r);
    }
    return;
  }
  const N = shape === "oak" ? 26 : 10;
  const half = (s: number): number => {
    if (shape === "ovate") return 0.3 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.72)), 0.9);
    if (shape === "round") return 0.42 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.9)), 0.7);
    // red-oak: pointed lobes, deep sinuses, widest past the middle
    const base = 0.4 * Math.pow(Math.sin(Math.PI * (0.06 + 0.94 * Math.pow(s, 1.15))), 0.7);
    const tri = 1 - Math.abs(((s * 3.6 + 0.35) % 1) * 2 - 1);
    return base * (0.4 + 0.6 * Math.pow(tri, 0.8));
  };
  for (let i = 0; i <= N; i++) { const s = i / N; put(s, half(s)); }
  for (let i = N - 1; i >= 1; i--) { const s = i / N; put(s, -half(s)); }
}

function grey(v: number): string {
  const c = Math.max(0, Math.min(255, Math.round(v * 255)));
  return `rgb(${c},${c},${c})`;
}

class TilePainter {
  tw: Ctx; lc: Ctx; li: Ctx; ls: Ctx;
  private canvases: (HTMLCanvasElement | OffscreenCanvas)[] = [];
  private poly: number[] = [];
  constructor(public S: number) {
    const mk = (): Ctx => {
      const c = typeof document !== "undefined" ? document.createElement("canvas") : new OffscreenCanvas(S, S);
      c.width = c.height = S;
      this.canvases.push(c);
      const ctx = c.getContext("2d", { willReadFrequently: true }) as Ctx;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      return ctx;
    };
    this.tw = mk(); this.lc = mk(); this.li = mk(); this.ls = mk();
  }
  begin(): void {
    const S = this.S;
    for (const c of [this.tw, this.lc, this.li, this.ls]) {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalAlpha = 1;
    }
    this.tw.fillStyle = "#000"; this.tw.fillRect(0, 0, S, S);
    this.lc.fillStyle = "#000"; this.lc.fillRect(0, 0, S, S);
    this.li.fillStyle = "#fff"; this.li.fillRect(0, 0, S, S); // id 1 = never shown
    this.ls.fillStyle = grey(0.82); this.ls.fillRect(0, 0, S, S);
  }
  /** px scale relative to the 512 reference tile */
  get k(): number { return this.S / 512; }

  twigSeg(x0: number, y0: number, x1: number, y1: number, w: number): void {
    const c = this.tw;
    c.strokeStyle = "#fff";
    c.lineWidth = Math.max(0.9, w * this.k);
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  }

  leaf(shape: LeafShape, x: number, y: number, ang: number, size: number, id: number, shade: number): void {
    const p = this.poly;
    // never let a leaf run off the tile: a clipped leaf leaves a straight edge that reads as the card's rectangle
    const lo = Math.max(3, this.S / 64), hi = this.S - lo;
    for (let tries = 0; ; tries++) {
      leafPoly(shape, x, y, ang, size, p);
      let inside = true;
      for (let i = 0; i < p.length; i++) if (p[i] < lo || p[i] > hi) { inside = false; break; }
      if (inside) break;
      if (tries >= 2) return;
      size *= 0.7;
    }
    const path = (c: Ctx) => {
      c.beginPath();
      c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.closePath();
    };
    this.lc.fillStyle = "#fff"; path(this.lc); this.lc.fill();
    const gi = grey(id);
    this.li.fillStyle = gi; this.li.strokeStyle = gi; this.li.lineWidth = 3; path(this.li); this.li.fill(); this.li.stroke();
    const gs = grey(shade);
    this.ls.fillStyle = gs; this.ls.strokeStyle = gs; this.ls.lineWidth = 3; path(this.ls); this.ls.fill(); this.ls.stroke();
    // midrib, slightly darker — keeps leaves reading as leaves up close without adding noise
    if (size > 9) {
      this.ls.strokeStyle = grey(shade * 0.8);
      this.ls.lineWidth = Math.max(0.8, size * 0.035);
      this.ls.beginPath(); this.ls.moveTo(x, y);
      this.ls.lineTo(x + Math.cos(ang) * size * 0.9, y + Math.sin(ang) * size * 0.9); this.ls.stroke();
    }
  }

  /** Five-petalled blossom: one id for the whole flower so it appears / disappears as a unit. */
  flower(x: number, y: number, size: number, id: number, shade: number, rot: number): void {
    for (let k = 0; k < 5; k++) {
      const a = rot + (k * Math.PI * 2) / 5;
      this.leaf("round", x + Math.cos(a) * size * 0.08, y + Math.sin(a) * size * 0.08, a, size * 0.55, id, shade);
    }
  }

  /** A soft green stroke in the leaf layer (needles, scale foliage). */
  green(x0: number, y0: number, x1: number, y1: number, w: number, shade: number): void {
    const k = this.k;
    this.lc.strokeStyle = "#fff"; this.lc.lineWidth = Math.max(0.9, w * k);
    this.lc.beginPath(); this.lc.moveTo(x0, y0); this.lc.lineTo(x1, y1); this.lc.stroke();
    this.li.strokeStyle = "#000"; this.li.lineWidth = Math.max(0.9, w * k) + 3;
    this.li.beginPath(); this.li.moveTo(x0, y0); this.li.lineTo(x1, y1); this.li.stroke();
    this.ls.strokeStyle = grey(shade); this.ls.lineWidth = Math.max(0.9, w * k) + 2;
    this.ls.beginPath(); this.ls.moveTo(x0, y0); this.ls.lineTo(x1, y1); this.ls.stroke();
  }

  /** Copy the four layers into the atlas at tile (col,row). */
  commit(dst: Uint8Array, atlasW: number, col: number, row: number): void {
    const S = this.S;
    const a = this.tw.getImageData(0, 0, S, S).data;
    const b = this.lc.getImageData(0, 0, S, S).data;
    const c = this.li.getImageData(0, 0, S, S).data;
    const d = this.ls.getImageData(0, 0, S, S).data;
    const M = Math.max(2, Math.round(S / 128)); // transparent gutter so tiles never bleed into each other
    for (let y = 0; y < S; y++) {
      const edgeY = y < M || y >= S - M;
      let o = ((row * S + y) * atlasW + col * S) * 4;
      let i = y * S * 4;
      for (let x = 0; x < S; x++, o += 4, i += 4) {
        if (edgeY || x < M || x >= S - M) { dst[o] = 0; dst[o + 1] = 0; dst[o + 2] = 255; dst[o + 3] = 200; continue; }
        dst[o] = a[i]; dst[o + 1] = b[i]; dst[o + 2] = c[i]; dst[o + 3] = d[i];
      }
    }
  }
  dispose(): void {
    for (const c of this.canvases) c.width = c.height = 0;
  }
}

interface LeafPt { x: number; y: number; ang: number; depth: number; tip: boolean }

function drawSpray(P: TilePainter, st: SprayStyle, rng: Rng, lenFrac = 0.9): LeafPt[] {
  const S = P.S;
  const pts: LeafPt[] = [];
  const twig = (x: number, y: number, ang: number, len: number, w: number, depth: number, side: number): void => {
    const n = st.nodes[depth];
    const seg = len / n;
    let a = ang;
    let sgn = rng.chance(0.5) ? 1 : -1;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      a += rng.sym(st.zig) + sgn * st.zigAlt;
      if (depth > 0) a -= side * st.curve; // sweep toward the tip (side = +1 right / −1 left)
      sgn = -sgn;
      const x1 = x + Math.sin(a) * seg, y1 = y - Math.cos(a) * seg;
      const w0 = w * (1 - 0.7 * (i - 1) / n), w1 = w * (1 - 0.7 * t);
      P.twigSeg(x, y, x1, y1, (w0 + w1) * 0.5);
      x = x1; y = y1;
      if (depth < st.depth && i >= st.sideFrom && i < n) {
        const sides = st.opposite ? [1, -1] : [sgn];
        for (const sd of sides) {
          const ca = a + sd * rng.range(st.ang[0], st.ang[1]);
          const cl = len * st.ratio[depth] * (1 - 0.6 * t) * rng.range(0.7, 1.12);
          if (cl > 5 * P.k) twig(x, y, ca, cl, Math.max(st.width[depth + 1], w1 * 0.62), depth + 1, sd);
        }
      }
      if (depth >= 1 || t > 0.55) pts.push({ x, y, ang: a, depth, tip: i === n });
    }
  };
  twig(S * 0.5, S * 0.985, rng.sym(0.05), S * lenFrac, st.width[0], 0, 0);
  return pts;
}

function addLeaves(P: TilePainter, st: SprayStyle, pts: LeafPt[], rng: Rng, spring: boolean, blossom: boolean): void {
  const lf = st.leaf;
  if (!lf) return;
  const k = P.k;
  if (spring && blossom) {
    // flowers crowd the spurs before the leaves are out
    for (const p of pts) {
      const n = 2 + (p.tip ? 2 : 0) + rng.int(2);
      for (let j = 0; j < n; j++) {
        const size = 21 * k * rng.range(0.8, 1.15);
        P.flower(p.x + rng.sym(13 * k), p.y + rng.sym(13 * k), size, rng.range(0.02, 0.97), rng.range(0.78, 1.0), rng.range(0, 6.28));
      }
    }
    return;
  }
  const sizeK = spring ? 0.58 : 1;
  // back-to-front shuffle so ids are spatially uncorrelated
  for (let i = pts.length - 1; i > 0; i--) { const j = rng.int(i + 1); const t = pts[i]; pts[i] = pts[j]; pts[j] = t; }
  for (const p of pts) {
    const n = lf.n + (p.tip ? 2 : 0);
    for (let j = 0; j < n; j++) {
      const sd = j % 2 ? 1 : -1;
      const a = p.ang - Math.PI / 2 + sd * rng.range(0.35, lf.spread) + rng.sym(0.25);
      const size = lf.size * k * sizeK * rng.range(0.72, 1.12);
      const off = rng.range(0.05, 0.35) * size;
      P.leaf(lf.shape, p.x + Math.cos(a) * off + rng.sym(2 * k), p.y + Math.sin(a) * off + rng.sym(2 * k), a, size,
        rng.range(0.02, 0.97), rng.range(0.66, 1.0));
    }
  }
}

type ConKind = "spruce" | "hemlock" | "pine" | "scale";

/**
 * Conifer foliage tiles. A tile is the tip of a bough: a short brown axis carrying a fan of small sprays, each a finely
 * needled shoot with its own side shoots — so a ~1.3 m card reads as many small overlapping sprays with a ragged,
 * feathery edge, never as one big frond. Sprays drawn first (underneath) are darker, giving depth inside the card.
 */
function drawConifer(P: TilePainter, kind: ConKind, rng: Rng): void {
  const S = P.S, k = P.k;
  const flat = kind === "hemlock" || kind === "scale";
  // needle strokes along one shoot segment
  const brush = (x: number, y: number, x1: number, y1: number, a: number, t: number, depth: number, shade: number): void => {
    if (kind === "scale") {
      P.green(x, y, x1, y1, depth === 0 ? 7 : 6, shade * (0.92 + 0.16 * t));
      return;
    }
    const seg = Math.hypot(x1 - x, y1 - y);
    if (kind === "pine") {
      if (t < 0.35) return;
      // bundles of long soft needles, swept forward, all around the shoot
      const m = Math.max(1, Math.round(seg / (5 * k)));
      for (let j = 0; j < m; j++) {
        const f = (j + rng.next()) / m;
        const px = x + (x1 - x) * f, py = y + (y1 - y) * f;
        for (let q = 0; q < 3; q++) {
          const na = a + rng.sym(0.95);
          const nl = rng.range(18, 30) * k * (0.75 + 0.35 * t);
          P.green(px, py, px + Math.sin(na) * nl, py - Math.cos(na) * nl, 1.7, shade * rng.range(0.85, 1.08));
        }
      }
      return;
    }
    // spruce: short stiff needles all round (bottle-brush); hemlock: short flat two-ranked rows
    const nl0 = kind === "hemlock" ? 6.5 : 7.5;
    P.green(x, y, x1, y1, (depth === 0 ? 4.2 : 3.4), shade * 0.7);
    const m = Math.max(2, Math.round(seg / ((kind === "hemlock" ? 2.4 : 2.1) * k)));
    for (let j = 0; j < m; j++) {
      const f = (j + rng.next()) / m;
      const px = x + (x1 - x) * f, py = y + (y1 - y) * f;
      for (const sd of [1, -1]) {
        const na = a + sd * (kind === "hemlock" ? rng.range(1.15, 1.45) : rng.range(0.55, 1.05));
        const nl = rng.range(0.75, 1.15) * nl0 * k * (1 - 0.35 * t) * (depth === 0 ? 1.1 : 1);
        P.green(px, py, px + Math.sin(na) * nl, py - Math.cos(na) * nl, 1.6, shade * rng.range(0.9, 1.06) * (0.94 + 0.14 * t));
      }
    }
  };
  const shoot = (x: number, y: number, ang: number, len: number, w: number, depth: number, side: number, shade: number, maxD: number): void => {
    const n = depth === 0 ? (kind === "pine" ? 6 : 9) : depth === 1 ? 5 : 3;
    const seg = len / n;
    let a = ang;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      a += rng.sym(kind === "pine" ? 0.12 : 0.06) - side * (flat ? 0.035 : 0.05);
      const x1 = x + Math.sin(a) * seg, y1 = y - Math.cos(a) * seg;
      P.twigSeg(x, y, x1, y1, w * (1 - 0.6 * t));
      brush(x, y, x1, y1, a, t, depth, Math.min(1, shade + 0.16 * t));
      x = x1; y = y1;
      if (depth < maxD && i < n && (kind !== "pine" || i % 2 === 0)) {
        const sides = flat || kind === "pine" ? [i % 2 ? 1 : -1, ...(rng.chance(0.55) ? [i % 2 ? -1 : 1] : [])] : [1, -1];
        for (const sd of sides) {
          const sp = flat ? rng.range(0.6, 0.95) : rng.range(0.55, 0.95);
          const cl = len * (depth === 0 ? 0.42 : 0.45) * (1 - 0.6 * t) * rng.range(0.7, 1.15);
          if (cl > 7 * k) shoot(x, y, a + sd * sp, cl, Math.max(1, w * 0.55), depth + 1, sd, shade * rng.range(0.94, 1.05), maxD);
        }
      }
    }
    if (kind === "pine") {
      // terminal tuft
      const m = depth === 0 ? 22 : 14;
      for (let j = 0; j < m; j++) {
        const na = a + rng.sym(1.4);
        const nl = rng.range(20, 32) * k;
        P.green(x, y, x + Math.sin(na) * nl, y - Math.cos(na) * nl, 1.7, (shade + 0.1) * rng.range(0.88, 1.06));
      }
    }
  };
  if (kind === "spruce" || kind === "hemlock") {
    // a ragged cluster: a wandering bough with two or three side limbs, carrying many small sprays in all directions.
    // No overall leaf-like outline, and sky shows between the sprays.
    const nodes: { x: number; y: number; a: number }[] = [];
    const limb = (x: number, y: number, a: number, len: number, w: number, steps: number): void => {
      const st = len / steps;
      for (let i = 0; i < steps; i++) {
        a += rng.sym(0.16);
        const x1 = x + Math.sin(a) * st, y1 = y - Math.cos(a) * st;
        P.twigSeg(x, y, x1, y1, w * (1 - 0.5 * i / steps));
        x = x1; y = y1;
        nodes.push({ x, y, a });
      }
    };
    limb(S * 0.5, S * 0.985, rng.sym(0.06), S * 0.72, 4, 9);
    const nSide = 2 + rng.int(2);
    for (let j = 0; j < nSide; j++) {
      const b = nodes[1 + rng.int(Math.max(1, nodes.length - 4))];
      limb(b.x, b.y, b.a + (j % 2 ? 1 : -1) * rng.range(0.55, 1.0), S * rng.range(0.25, 0.4), 2.6, 5);
    }
    const lo = S * 0.05, hi = S * 0.95;
    const sprays: { x: number; y: number; a: number; len: number }[] = [];
    const nS = kind === "hemlock" ? 22 : 21;
    for (let i = 0; i < nS; i++) {
      const b = nodes[rng.int(nodes.length)];
      const a = b.a + (rng.chance(0.5) ? 1 : -1) * rng.range(0.25, 1.3);
      let len = S * rng.range(0.13, 0.27);
      for (let t = 0; t < 4; t++) {
        const ex = b.x + Math.sin(a) * len, ey = b.y - Math.cos(a) * len;
        if (ex > lo && ex < hi && ey > lo && ey < hi) break;
        len *= 0.65;
      }
      if (len > S * 0.05) sprays.push({ x: b.x, y: b.y, a, len });
    }
    sprays.forEach((sp, i) => {
      const shade = 0.4 + 0.5 * (i / Math.max(1, sprays.length - 1)) + rng.sym(0.06);
      shoot(sp.x, sp.y, sp.a, sp.len, 2.2, 0, 0, shade, 1);
    });
    return;
  }
  // the bough tip: a short axis carrying a fan of sprays, back (dark) to front (light)
  const n = kind === "pine" ? 6 : kind === "scale" ? 4 : 7;
  let bx = S * 0.5, by = S * 0.985, ba = rng.sym(0.05);
  const axisLen = S * (kind === "pine" ? 0.5 : 0.42);
  const sprays: { x: number; y: number; a: number; len: number }[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 1) / n;
    const step = axisLen / n;
    ba += rng.sym(0.08);
    const x1 = bx + Math.sin(ba) * step, y1 = by - Math.cos(ba) * step;
    P.twigSeg(bx, by, x1, y1, (kind === "pine" ? 5 : 4) * (1 - 0.5 * t));
    bx = x1; by = y1;
    const sd = i % 2 ? 1 : -1;
    const last = i === n - 1;
    const sa = last ? ba + rng.sym(0.1) : ba + sd * rng.range(0.45, 0.85);
    // reach the tile edge but not beyond: base sprays are longer, the leader spray reaches the top
    const len = (last ? by - S * 0.02 : S * rng.range(0.4, 0.5) * (1 - 0.35 * t)) * (kind === "pine" ? 0.82 : 0.96);
    sprays.push({ x: bx, y: by, a: sa, len });
  }
  // draw in shuffled order so overlaps vary, darker first
  for (let i = sprays.length - 1; i > 0; i--) { const j = rng.int(i + 1); const t = sprays[i]; sprays[i] = sprays[j]; sprays[j] = t; }
  sprays.forEach((s, i) => {
    const shade = 0.42 + 0.42 * (i / Math.max(1, sprays.length - 1)) + rng.sym(0.05);
    shoot(s.x, s.y, s.a, s.len, kind === "pine" ? 3.2 : 2.8, 0, 0, shade, kind === "pine" ? 1 : 2);
  });
}

const STYLES: Record<string, SprayStyle> = {
  // coarse, angular, irregular: oak / plane / walnut
  oak: {
    nodes: [9, 5, 3], width: [8, 3.2, 1.5], ratio: [0.5, 0.5], ang: [0.6, 1.05], zig: 0.16, zigAlt: 0.1,
    opposite: false, curve: 0.05, depth: 2, sideFrom: 1, leaf: { shape: "oak", size: 34, n: 2, spread: 1.2 },
  },
  // opposite pairs, upswept: maple / ash
  maple: {
    nodes: [8, 4, 3], width: [7, 2.8, 1.4], ratio: [0.46, 0.5], ang: [0.55, 0.85], zig: 0.07, zigAlt: 0.02,
    opposite: true, curve: 0.09, depth: 2, sideFrom: 2, leaf: { shape: "maple", size: 34, n: 2, spread: 1.3 },
  },
  // fine zig-zag, many slender twigs: elm / birch / linden / beech
  fine: {
    nodes: [13, 7, 3], width: [6, 2.2, 1.2], ratio: [0.42, 0.45], ang: [0.6, 0.95], zig: 0.1, zigAlt: 0.16,
    opposite: false, curve: -0.02, depth: 2, sideFrom: 1, leaf: { shape: "ovate", size: 24, n: 1, spread: 1.1 },
  },
  // stubby spur shoots: crabapple / cherry / hawthorn
  orn: {
    nodes: [12, 5, 2], width: [8, 2.8, 1.5], ratio: [0.4, 0.34], ang: [0.75, 1.25], zig: 0.14, zigAlt: 0.12,
    opposite: false, curve: 0.08, depth: 2, sideFrom: 1, leaf: { shape: "ovate", size: 26, n: 2, spread: 1.3 },
  },
  shrub: {
    nodes: [10, 5, 3], width: [6, 2.6, 1.4], ratio: [0.55, 0.5], ang: [0.4, 0.8], zig: 0.12, zigAlt: 0.08,
    opposite: true, curve: 0.1, depth: 2, sideFrom: 1, leaf: { shape: "round", size: 26, n: 2, spread: 1.3 },
  },
  // long zig-zag shoots with tiny leaflets: honeylocust / black locust / kentucky coffeetree
  locust: {
    nodes: [11, 5, 2], width: [7, 2.6, 1.3], ratio: [0.45, 0.4], ang: [0.7, 1.15], zig: 0.12, zigAlt: 0.2,
    opposite: false, curve: 0.0, depth: 2, sideFrom: 1, leaf: { shape: "ovate", size: 13, n: 5, spread: 1.4 },
  },
};

function makeNoise(P: number, seed: number): (x: number, y: number) => number {
  const rng = new Rng(seed);
  const g = new Float32Array(P * P);
  for (let i = 0; i < g.length; i++) g[i] = rng.next();
  return (x: number, y: number): number => {
    x = ((x % P) + P) % P; y = ((y % P) + P) % P;
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = (x0 + 1) % P, y1 = (y0 + 1) % P;
    let fx = x - x0, fy = y - y0;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = g[y0 * P + x0], b = g[y0 * P + x1], c = g[y1 * P + x0], d = g[y1 * P + x1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
}

const BARK_PX = 256;
/** Bark texels (RGBA8, BARK_PX²): pure math, so the texture worker computes it alongside the atlas. */
export function barkData(): Uint8Array {
  const W = BARK_PX, H = BARK_PX;
  const data = new Uint8Array(W * H * 4);
  const n1 = makeNoise(16, 11), n2 = makeNoise(32, 12), n3 = makeNoise(8, 13), n4 = makeNoise(64, 14);
  const rng = new Rng(77);
  // lenticel dashes for smooth bark
  const dash = new Float32Array(W * H);
  for (let i = 0; i < 70; i++) {
    const y = rng.int(H), x = rng.int(W), len = 8 + rng.int(40), th = 1 + rng.int(2);
    for (let dy = 0; dy < th; dy++) for (let dx = 0; dx < len; dx++) {
      const e = Math.min(dx, len - dx) / 4;
      const idx = ((y + dy) % H) * W + ((x + dx) % W);
      dash[idx] = Math.max(dash[idx], Math.min(1, e));
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H;
    // furrows: ridged noise stretched along the trunk, wandering sideways
    const wob = n3(u * 8, v * 8) * 1.6;
    const r1 = 1 - Math.abs(n1(u * 16 + wob, v * 3) * 2 - 1);
    const r2 = 1 - Math.abs(n2(u * 32 + wob * 2, v * 6) * 2 - 1);
    const fur = Math.min(1, Math.max(0, 0.25 + 0.55 * Math.pow(r1, 1.6) + 0.25 * r2));
    const smooth = 0.86 + 0.14 * n2(u * 4, v * 32) - 0.72 * dash[y * W + x];
    const pl = n3(u * 8, v * 8) * 0.7 + n1(u * 16, v * 16) * 0.3;
    const plate = pl < 0.38 ? 0.15 : pl < 0.56 ? 0.55 : 1.0;
    const o = (y * W + x) * 4;
    data[o] = Math.round(fur * 255);
    data[o + 1] = Math.round(Math.max(0, Math.min(1, smooth)) * 255);
    data[o + 2] = Math.round((plate * 0.85 + 0.15 * n4(u * 64, v * 64)) * 255);
    data[o + 3] = 255;
  }
  return data;
}

function makeBark(data: Uint8Array = barkData()): THREE.DataTexture {
  const W = BARK_PX, H = BARK_PX;
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

export function makeVegTextures(tilePx: number, maxAniso: number, spring = false): VegTextures {
  const it = vegTextureSteps(tilePx, maxAniso, spring);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}

/**
 * As makeVegTextures, but the atlas and the bark are computed in the texture worker (veg/tex.worker.ts,
 * OffscreenCanvas) and the atlas reaches the GPU one atlas row (4 tiles) per frame, mipmapped on the GPU at the end
 * (uploadSliced): the whole 2048² atlas was one upload block. Without a worker, painted here one tile per event-loop
 * turn (≈ 40 ms each) and uploaded whole, so loading never freezes either way.
 */
export async function makeVegTexturesAsync(renderer: THREE.WebGLRenderer, tilePx: number, maxAniso: number, spring = false, pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0))): Promise<VegTextures> {
  const out = await paintAtlasOffThread(tilePx, spring);
  if (out) {
    await pause();
    const t = wrapTextures(atlasTexture(out.data, tilePx, maxAniso, true), makeBark(out.bark ?? undefined), maxAniso);
    await uploadSliced(renderer, t.atlas, tilePx);
    renderer.initTexture(t.bark); await pause();
    return t;
  }
  const it = vegTextureSteps(tilePx, maxAniso, spring);
  let t: VegTextures;
  for (;;) { const r = it.next(); if (r.done) { t = r.value; break; } await pause(); }
  renderer.initTexture(t.atlas); await pause();
  renderer.initTexture(t.bark); await pause();
  return t;
}

/** Just the leaf atlas for `spring` (season change: the bark never changes), painted off the main thread when possible and uploaded in bands. */
export async function makeAtlasAsync(renderer: THREE.WebGLRenderer, tilePx: number, maxAniso: number, spring: boolean): Promise<THREE.DataTexture> {
  const out = await paintAtlasOffThread(tilePx, spring, false);
  if (out) { const t = atlasTexture(out.data, tilePx, maxAniso, true); await uploadSliced(renderer, t, tilePx); return t; }
  const it = atlasSteps(tilePx, spring);
  for (;;) { const r = it.next(); if (r.done) return atlasTexture(r.value, tilePx, maxAniso); await new Promise((res) => setTimeout(res, 0)); }
}

/** Wait for the next frame, then until the GPU has done everything queued so far (a fence polled between turns; at
 * most 300 ms, so a GPU that is slow anyway does not hold the trees back further). */
async function nextFrameAndGpu(gl: WebGL2RenderingContext): Promise<void> {
  await new Promise<void>((r) => { let done = false; const go = () => { if (!done) { done = true; setTimeout(r, 0); } }; requestAnimationFrame(go); setTimeout(go, 100); });
  const f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  if (!f) return;
  const t = performance.now();
  while (performance.now() - t < 300) {
    const r = gl.clientWaitSync(f, 0, 0);
    if (r === gl.ALREADY_SIGNALED || r === gl.CONDITION_SATISFIED || r === gl.WAIT_FAILED) break;
    await new Promise<void>((res) => setTimeout(res, 4));
  }
  gl.deleteSync(f);
}

/**
 * Upload a staged texture (atlasTexture(…, staged)) a band at a time: storage for the whole mip chain is allocated
 * first (nothing uploaded), then `rows` level-0 rows go up per frame with the GPU drained in between, and the
 * mipmaps are generated on the GPU last (the same generateMipmap as a whole upload: identical texels). The texture is
 * complete when this resolves; it must not be drawn before.
 */
export async function uploadSliced(renderer: THREE.WebGLRenderer, tex: THREE.DataTexture, rows: number): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const { data, width: W, height: H } = tex.image as { data: Uint8Array; width: number; height: number };
  tex.source.dataReady = false;
  renderer.initTexture(tex); // texStorage2D(levels = the placeholder mipmaps); nothing uploaded
  tex.source.dataReady = true;
  const wt = (renderer.properties.get(tex) as { __webglTexture?: WebGLTexture }).__webglTexture;
  if (!wt || typeof gl.fenceSync !== "function") { tex.mipmaps = []; tex.generateMipmaps = true; tex.needsUpdate = true; return; } // whole, at first use
  const st = renderer.state;
  rows = Math.max(1, Math.min(H, rows));
  const bind = () => {
    st.bindTexture(gl.TEXTURE_2D, wt, gl.TEXTURE0);
    st.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); st.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); st.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  };
  for (let y = 0; y < H; y += rows) {
    await nextFrameAndGpu(gl);
    const h = Math.min(rows, H - y);
    bind();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, W, h, gl.RGBA, gl.UNSIGNED_BYTE, data.subarray(y * W * 4, (y + h) * W * 4));
  }
  await nextFrameAndGpu(gl);
  bind(); gl.generateMipmap(gl.TEXTURE_2D);
  await nextFrameAndGpu(gl);
}

let texWorker: Worker | null | undefined, texSeq = 0;
interface Painted { data: Uint8Array; bark: Uint8Array | null }
const texWait = new Map<number, (d: Painted | null) => void>();
function paintAtlasOffThread(S: number, spring: boolean, bark = true): Promise<Painted | null> {
  if (texWorker === undefined) {
    try {
      texWorker = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && !(typeof location !== "undefined" && new URLSearchParams(location.search).get("vegworker") === "0")
        ? new Worker(new URL("./tex.worker.ts", import.meta.url), { type: "module" }) : null;
      if (texWorker) {
        texWorker.onmessage = (e: MessageEvent<{ id: number; data: Uint8Array | null; bark: Uint8Array | null }>) => { const f = texWait.get(e.data.id); texWait.delete(e.data.id); f?.(e.data.data ? { data: e.data.data, bark: e.data.bark } : null); };
        texWorker.onerror = (e) => { console.warn("veg texture worker", e.message); texWorker = null; for (const f of texWait.values()) f(null); texWait.clear(); };
      }
    } catch { texWorker = null; }
  }
  const w = texWorker;
  if (!w) return Promise.resolve(null);
  const id = ++texSeq;
  return new Promise((r) => { texWait.set(id, r); w.postMessage({ id, S, spring, bark }); });
}

/** Paint the atlas (RGBA8, ATLAS_COLS × ATLAS_ROWS tiles of S px), one tile per step. */
export function* atlasSteps(S: number, spring: boolean): Generator<void, Uint8Array, void> {
  const W = S * ATLAS_COLS;
  const data = new Uint8Array(W * S * ATLAS_ROWS * 4);
  const P = new TilePainter(S);
  const broad = (tile: number, style: string, seed: number, lenFrac = 0.9): void => {
    const rng = new Rng(seed);
    const st = STYLES[style];
    P.begin();
    const pts = drawSpray(P, st, rng, lenFrac);
    addLeaves(P, st, pts, rng, spring, style === "orn" || style === "shrub");
    P.commit(data, W, tile % ATLAS_COLS, Math.floor(tile / ATLAS_COLS));
  };
  const conif = (tile: number, kind: ConKind, seed: number): void => {
    P.begin();
    drawConifer(P, kind, new Rng(seed));
    P.commit(data, W, tile % ATLAS_COLS, Math.floor(tile / ATLAS_COLS));
  };
  for (const [i, t] of TILES.oak.entries()) { broad(t, "oak", 101 + i * 7); yield; }
  for (const [i, t] of TILES.maple.entries()) { broad(t, "maple", 201 + i * 7); yield; }
  for (const [i, t] of TILES.fine.entries()) { broad(t, "fine", 301 + i * 7); yield; }
  for (const [i, t] of TILES.orn.entries()) { broad(t, "orn", 401 + i * 7); yield; }
  for (const [i, t] of TILES.shrub.entries()) { broad(t, "shrub", 501 + i * 7); yield; }
  for (const [i, t] of TILES.locust.entries()) { broad(t, "locust", 601 + i * 7); yield; }
  for (const [i, t] of TILES.spruce.entries()) { conif(t, "spruce", 701 + i * 7); yield; }
  for (const [i, t] of TILES.hemlock.entries()) { conif(t, "hemlock", 751 + i * 7); yield; }
  for (const [i, t] of TILES.pine.entries()) { conif(t, "pine", 801 + i * 7); yield; }
  for (const [i, t] of TILES.scale.entries()) { conif(t, "scale", 901 + i * 7); }
  P.dispose();
  return data;
}

/** The leaf atlas texture. staged: for uploadSliced (placeholder mip levels, so storage for the chain is allocated). */
function atlasTexture(data: Uint8Array, S: number, maxAniso: number, staged = false): THREE.DataTexture {
  const atlas = new THREE.DataTexture(data, S * ATLAS_COLS, S * ATLAS_ROWS, THREE.RGBAFormat, THREE.UnsignedByteType);
  atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = !staged;
  if (staged) {
    const levels: { data: null; width: number; height: number }[] = [];
    for (let w = S * ATLAS_COLS, h = S * ATLAS_ROWS; ; w = Math.max(1, w >> 1), h = Math.max(1, h >> 1)) { levels.push({ data: null, width: w, height: h }); if (w === 1 && h === 1) break; }
    atlas.mipmaps = levels as unknown as THREE.DataTexture["mipmaps"];
  }
  atlas.anisotropy = Math.max(1, Math.min(4, maxAniso));
  atlas.colorSpace = THREE.NoColorSpace;
  atlas.needsUpdate = true;
  return atlas;
}

function wrapTextures(atlas: THREE.DataTexture, bark: THREE.DataTexture, maxAniso: number): VegTextures {
  const S = atlas.image.width / ATLAS_COLS;
  bark.anisotropy = Math.max(1, Math.min(4, maxAniso));
  return { atlas, bark, atlasPx: S * ATLAS_COLS, dispose() { atlas.dispose(); bark.dispose(); } };
}

function* vegTextureSteps(tilePx: number, maxAniso: number, spring: boolean): Generator<void, VegTextures, void> {
  const data = yield* atlasSteps(tilePx, spring);
  yield;
  return wrapTextures(atlasTexture(data, tilePx, maxAniso), makeBark(), maxAniso);
}

/** UV rect of a tile: [u0, vTip, u1, vBase] (v grows downward in the image; base of the spray is at the bottom). */
export function tileUV(tile: number, out: number[]): void {
  const c = tile % ATLAS_COLS, r = Math.floor(tile / ATLAS_COLS);
  out[0] = c / ATLAS_COLS; out[1] = r / ATLAS_ROWS; out[2] = (c + 1) / ATLAS_COLS; out[3] = (r + 1) / ATLAS_ROWS;
}
