/**
 * Tree form definitions. Each variant is a parameter set for the procedural generator in treegen.ts.
 * Dimensions are metres at the variant's design size; instances are scaled from each tree record
 * (height → Y scale, crownRadius → XZ scale) so one variant covers a range of real trees.
 */
import { TreeKind } from "../types";
import { TILES } from "./textures";

export type CrownShape = "dome" | "oval" | "vase" | "cone" | "softcone" | "column" | "round" | "pine" | "flat";

export interface LevelDef {
  /** Segment length (m). */
  seg: number;
  /** Tube sides at LOD0 / LOD1 (0 = no tube at that LOD). */
  sides: [number, number];
  /** Max tube segments at LOD1. */
  maxSeg1: number;
  /** Smooth bend (rad/m), random kink (rad/segment). */
  curve: number;
  wobble: number;
  /** Tropism per metre: constant, growing toward the tip, and gravity sag on horizontal reach. */
  up: number;
  tipUp: number;
  sag: number;
  /** End radius / start radius. */
  taper: number;
  /** Lateral children (next level or cards): placed between kidStart..kidEnd, one every kidEvery metres. */
  kidStart: number;
  kidEnd: number;
  kidEvery: number;
  kidMin: number;
  /** Children per node arranged evenly around the axis (conifer whorls); 1 = spiral. */
  whorl: number;
  /** Angle from the parent axis at the base → at the tip (deg). */
  kidAng: [number, number];
  /** Child length relative to this axis (ignored for trunk children: those reach for the crown envelope). */
  kidLen: number;
  kidLenTip: number;
  kidRad: number;
  /** Azimuth advance per child (deg). */
  phyllo: number;
  opposite: boolean;
  /** 0 = children all around the axis, 1 = two-ranked in the horizontal plane (layered habit). */
  planar: number;
  /** Terminal fork: number of continuing axes, divergence (deg), length relative to this axis. */
  fork: number;
  forkAng: number;
  forkLen: number;
}

export interface CardDef {
  /** Spray length (m) and width/length. */
  len: number;
  aspect: number;
  tiles: readonly number[];
  /** One spray every `every` metres along the last-level branches. */
  every: number;
  start: number;
  ang: [number, number];
  /** 0 random roll about the spray axis, 1 lying flat (normal up). */
  flat: number;
  /** How strictly lateral sprays keep to the branch's horizontal plane (0 all around .. 1 two-ranked); default = flat. */
  plane?: number;
  /** Random spread of spray length (± fraction). */
  lenVar?: number;
  /** Extra downward tilt of lateral sprays (deg) — hanging spruce branchlets. */
  droop: number;
  /** Probability that a lateral spray is a crossed pair. */
  cross: number;
  /** Leaf-only filler shingles per terminal spray (summer crown mass). */
  fill: number;
  /** Leaf card scale when in full leaf. */
  leafScale: number;
}

export interface VariantDef {
  name: string;
  kind: number;
  /** Design height and crown radius (m). */
  H: number;
  R: number;
  crown: { base: number; shape: CrownShape };
  trunk: { r: number; len: number; lean: number; stems: number; spread: number };
  lv: LevelDef[];
  card: CardDef;
  /** Impostor: views around the tree and tile height in px at "high". */
  views: number;
  tilePx: number;
  evergreen: boolean;
  seed: number;
}

const LV: LevelDef = {
  seg: 1, sides: [6, 4], maxSeg1: 3, curve: 0.03, wobble: 0.05, up: 0.03, tipUp: 0, sag: 0.02, taper: 0.4,
  kidStart: 0.2, kidEnd: 0.92, kidEvery: 1, kidMin: 2, whorl: 1, kidAng: [60, 40], kidLen: 0.5, kidLenTip: 0.5,
  kidRad: 0.5, phyllo: 137.5, opposite: false, planar: 0, fork: 2, forkAng: 28, forkLen: 0.4,
};
const CARD: CardDef = {
  len: 2.4, aspect: 0.8, tiles: TILES.oak, every: 0.65, start: 0.15, ang: [60, 40], flat: 0, droop: 0, cross: 0.25,
  fill: 1, leafScale: 1.3,
};
const lv = (o: Partial<LevelDef>): LevelDef => ({ ...LV, ...o });
const card = (o: Partial<CardDef>): CardDef => ({ ...CARD, ...o });

export const VARIANTS: VariantDef[] = [
  // ───────── broad deciduous shade trees ─────────
  {
    name: "oak", kind: TreeKind.Deciduous, H: 19, R: 9.6, crown: { base: 0.2, shape: "dome" },
    trunk: { r: 0.46, len: 0.38, lean: 0.03, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.2, sides: [10, 6], maxSeg1: 3, curve: 0.012, wobble: 0.015, up: 0.1, sag: 0, taper: 0.74, kidStart: 0.5, kidEnd: 0.95, kidEvery: 0.85, kidMin: 3, kidAng: [80, 52], kidRad: 0.55, fork: 3, forkAng: 30 }),
      lv({ seg: 1.1, sides: [6, 4], maxSeg1: 4, curve: 0.04, wobble: 0.06, up: 0.03, tipUp: 0.05, sag: 0.035, taper: 0.3, kidStart: 0.2, kidEvery: 1.0, kidMin: 3, kidAng: [66, 40], kidLen: 0.48, kidLenTip: 0.5, kidRad: 0.5, fork: 2, forkAng: 28, forkLen: 0.38 }),
      lv({ seg: 0.9, sides: [4, 3], maxSeg1: 1, curve: 0.08, wobble: 0.11, up: 0.05, sag: 0.02, taper: 0.35 }),
    ],
    card: card({ len: 2.7, aspect: 0.82, tiles: TILES.oak, every: 0.65 }),
    views: 8, tilePx: 200, evergreen: false, seed: 11,
  },
  {
    name: "maple", kind: TreeKind.Deciduous, H: 17, R: 7.2, crown: { base: 0.2, shape: "oval" },
    trunk: { r: 0.36, len: 0.3, lean: 0.02, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.1, sides: [10, 6], maxSeg1: 3, curve: 0.01, wobble: 0.015, up: 0.1, sag: 0, taper: 0.72, kidStart: 0.55, kidEnd: 0.95, kidEvery: 0.8, kidMin: 3, kidAng: [58, 38], kidRad: 0.55, fork: 3, forkAng: 22 }),
      lv({ seg: 1.1, sides: [6, 4], maxSeg1: 4, curve: 0.025, wobble: 0.04, up: 0.07, tipUp: 0.02, sag: 0.02, taper: 0.28, kidStart: 0.22, kidEvery: 1.7, kidMin: 2, kidAng: [48, 32], kidLen: 0.46, kidLenTip: 0.55, kidRad: 0.48, phyllo: 90, opposite: true, fork: 2, forkAng: 22, forkLen: 0.36 }),
      lv({ seg: 0.8, sides: [4, 3], maxSeg1: 1, curve: 0.05, wobble: 0.07, up: 0.09, sag: 0.01, taper: 0.35 }),
    ],
    card: card({ len: 2.3, aspect: 0.78, tiles: TILES.maple, every: 0.55, ang: [48, 30] }),
    views: 8, tilePx: 200, evergreen: false, seed: 23,
  },
  {
    name: "elm", kind: TreeKind.Deciduous, H: 21, R: 9, crown: { base: 0.3, shape: "vase" },
    trunk: { r: 0.42, len: 0.34, lean: 0.02, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.2, sides: [10, 6], maxSeg1: 3, curve: 0.01, wobble: 0.012, up: 0.1, sag: 0, taper: 0.76, kidStart: 0.7, kidEnd: 0.96, kidEvery: 1.0, kidMin: 2, kidAng: [42, 30], kidRad: 0.55, fork: 4, forkAng: 20 }),
      lv({ seg: 1.2, sides: [6, 4], maxSeg1: 5, curve: 0.03, wobble: 0.04, up: 0.05, tipUp: -0.12, sag: 0.045, taper: 0.28, kidStart: 0.38, kidEvery: 1.0, kidMin: 3, kidAng: [50, 38], kidLen: 0.42, kidLenTip: 0.6, kidRad: 0.48, fork: 2, forkAng: 26, forkLen: 0.36 }),
      lv({ seg: 0.8, sides: [4, 3], maxSeg1: 1, curve: 0.07, wobble: 0.1, up: -0.03, tipUp: -0.06, sag: 0.05, taper: 0.35 }),
    ],
    card: card({ len: 2.5, aspect: 0.7, tiles: TILES.fine, every: 0.55, ang: [55, 35] }),
    views: 8, tilePx: 200, evergreen: false, seed: 37,
  },
  {
    name: "locust", kind: TreeKind.Deciduous, H: 16, R: 8, crown: { base: 0.3, shape: "flat" },
    trunk: { r: 0.3, len: 0.36, lean: 0.05, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.1, sides: [8, 5], maxSeg1: 3, curve: 0.02, wobble: 0.03, up: 0.1, sag: 0, taper: 0.72, kidStart: 0.6, kidEnd: 0.95, kidEvery: 1.2, kidMin: 2, kidAng: [70, 48], kidRad: 0.55, fork: 3, forkAng: 36 }),
      lv({ seg: 1.0, sides: [5, 4], maxSeg1: 4, curve: 0.07, wobble: 0.13, up: 0.02, tipUp: 0.04, sag: 0.03, taper: 0.3, kidStart: 0.25, kidEvery: 1.5, kidMin: 2, kidAng: [70, 45], kidLen: 0.5, kidLenTip: 0.5, kidRad: 0.5, phyllo: 160, fork: 2, forkAng: 38, forkLen: 0.4 }),
      lv({ seg: 0.8, sides: [4, 3], maxSeg1: 1, curve: 0.1, wobble: 0.18, up: 0.03, sag: 0.02, taper: 0.35 }),
    ],
    card: card({ len: 2.4, aspect: 0.8, tiles: TILES.locust, every: 0.8, ang: [65, 40], leafScale: 1.4 }),
    views: 8, tilePx: 184, evergreen: false, seed: 41,
  },
  {
    // tall bole, high crown: London plane, tuliptree, linden — and every forest-grown tree in the gorge woods
    name: "tall", kind: TreeKind.Deciduous, H: 25, R: 7.6, crown: { base: 0.42, shape: "oval" },
    trunk: { r: 0.44, len: 0.66, lean: 0.03, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.4, sides: [10, 6], maxSeg1: 4, curve: 0.01, wobble: 0.012, up: 0.1, sag: 0, taper: 0.6, kidStart: 0.6, kidEnd: 0.97, kidEvery: 0.95, kidMin: 4, kidAng: [72, 42], kidRad: 0.5, fork: 3, forkAng: 26 }),
      lv({ seg: 1.1, sides: [6, 4], maxSeg1: 4, curve: 0.04, wobble: 0.06, up: 0.05, tipUp: 0.03, sag: 0.03, taper: 0.3, kidStart: 0.22, kidEvery: 1.05, kidMin: 3, kidAng: [60, 40], kidLen: 0.46, kidLenTip: 0.5, kidRad: 0.5, fork: 2, forkAng: 26, forkLen: 0.36 }),
      lv({ seg: 0.9, sides: [4, 3], maxSeg1: 1, curve: 0.07, wobble: 0.1, up: 0.05, sag: 0.02, taper: 0.35 }),
    ],
    card: card({ len: 2.6, aspect: 0.8, tiles: [...TILES.oak.slice(0, 2), ...TILES.fine], every: 0.65 }),
    views: 8, tilePx: 216, evergreen: false, seed: 53,
  },
  {
    name: "birch", kind: TreeKind.Deciduous, H: 15, R: 4.6, crown: { base: 0.28, shape: "oval" },
    trunk: { r: 0.17, len: 0.8, lean: 0.05, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.2, sides: [8, 5], maxSeg1: 4, curve: 0.02, wobble: 0.03, up: 0.1, sag: 0, taper: 0.25, kidStart: 0.34, kidEnd: 0.97, kidEvery: 0.55, kidMin: 8, kidAng: [52, 30], kidRad: 0.42, fork: 2, forkAng: 16 }),
      lv({ seg: 0.9, sides: [4, 3], maxSeg1: 2, curve: 0.04, wobble: 0.06, up: 0.05, tipUp: -0.14, sag: 0.05, taper: 0.25 }),
    ],
    card: card({ len: 1.9, aspect: 0.62, tiles: TILES.fine, every: 0.6, ang: [50, 30], cross: 0.15, leafScale: 1.25 }),
    views: 8, tilePx: 184, evergreen: false, seed: 67,
  },
  {
    name: "young", kind: TreeKind.Deciduous, H: 7, R: 2.4, crown: { base: 0.32, shape: "oval" },
    trunk: { r: 0.075, len: 0.62, lean: 0.03, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 0.8, sides: [7, 5], maxSeg1: 3, curve: 0.02, wobble: 0.02, up: 0.1, sag: 0, taper: 0.4, kidStart: 0.5, kidEnd: 0.96, kidEvery: 0.3, kidMin: 5, kidAng: [56, 34], kidRad: 0.5, fork: 3, forkAng: 22 }),
      lv({ seg: 0.6, sides: [4, 3], maxSeg1: 2, curve: 0.05, wobble: 0.07, up: 0.08, sag: 0.02, taper: 0.3 }),
    ],
    card: card({ len: 1.25, aspect: 0.8, tiles: [...TILES.maple, ...TILES.fine], every: 0.42, ang: [50, 32] }),
    views: 6, tilePx: 144, evergreen: false, seed: 71,
  },
  {
    name: "youngwide", kind: TreeKind.Deciduous, H: 6.5, R: 3.0, crown: { base: 0.3, shape: "round" },
    trunk: { r: 0.08, len: 0.42, lean: 0.04, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 0.7, sides: [7, 5], maxSeg1: 3, curve: 0.02, wobble: 0.03, up: 0.1, sag: 0, taper: 0.6, kidStart: 0.6, kidEnd: 0.95, kidEvery: 0.35, kidMin: 3, kidAng: [70, 45], kidRad: 0.55, fork: 3, forkAng: 34 }),
      lv({ seg: 0.6, sides: [4, 3], maxSeg1: 2, curve: 0.07, wobble: 0.1, up: 0.04, tipUp: 0.04, sag: 0.03, taper: 0.3 }),
    ],
    card: card({ len: 1.35, aspect: 0.82, tiles: TILES.oak, every: 0.45 }),
    views: 6, tilePx: 144, evergreen: false, seed: 79,
  },
  // ───────── conifers ─────────
  {
    name: "spruce", kind: TreeKind.Conifer, H: 23, R: 5.4, crown: { base: 0.07, shape: "cone" },
    trunk: { r: 0.3, len: 1.0, lean: 0.01, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.5, sides: [8, 5], maxSeg1: 4, curve: 0.002, wobble: 0.004, up: 0.2, sag: 0, taper: 0.06, kidStart: 0.08, kidEnd: 0.97, kidEvery: 0.24, kidMin: 20, kidAng: [98, 52], kidRad: 0.22, fork: 0 }),
      lv({ seg: 0.9, sides: [3, 0], maxSeg1: 1, curve: 0.01, wobble: 0.03, up: 0, tipUp: 0.14, sag: 0.05, taper: 0.3 }),
    ],
    card: card({ len: 1.2, aspect: 0.9, tiles: TILES.spruce, every: 0.32, start: 0.15, ang: [66, 44], flat: 0.55, plane: 0.25, lenVar: 0.35, droop: 34, cross: 0, fill: 0, leafScale: 1 }),
    views: 4, tilePx: 208, evergreen: true, seed: 83,
  },
  {
    name: "pine", kind: TreeKind.Conifer, H: 25, R: 7.0, crown: { base: 0.3, shape: "pine" },
    trunk: { r: 0.34, len: 1.0, lean: 0.02, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.5, sides: [8, 5], maxSeg1: 4, curve: 0.004, wobble: 0.008, up: 0.2, sag: 0, taper: 0.07, kidStart: 0.3, kidEnd: 0.96, kidEvery: 1.25, kidMin: 8, whorl: 5, kidAng: [86, 58], kidRad: 0.26, fork: 0 }),
      lv({ seg: 1.0, sides: [4, 3], maxSeg1: 2, curve: 0.02, wobble: 0.05, up: 0.0, tipUp: 0.12, sag: 0.02, taper: 0.3 }),
    ],
    card: card({ len: 1.6, aspect: 0.95, tiles: TILES.pine, every: 0.46, start: 0.3, ang: [56, 34], flat: 0.65, plane: 0.45, lenVar: 0.3, droop: -14, cross: 0.12, fill: 0, leafScale: 1 }),
    views: 6, tilePx: 208, evergreen: true, seed: 89,
  },
  {
    // Austrian / Scots pine: bare lower bole, dense rounded head
    name: "blackpine", kind: TreeKind.Conifer, H: 15, R: 5.4, crown: { base: 0.42, shape: "flat" },
    trunk: { r: 0.3, len: 0.98, lean: 0.04, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.3, sides: [8, 5], maxSeg1: 4, curve: 0.012, wobble: 0.02, up: 0.2, sag: 0, taper: 0.1, kidStart: 0.42, kidEnd: 0.96, kidEvery: 0.85, kidMin: 7, whorl: 4, kidAng: [82, 46], kidRad: 0.3, fork: 0 }),
      lv({ seg: 0.9, sides: [4, 3], maxSeg1: 2, curve: 0.03, wobble: 0.07, up: 0.02, tipUp: 0.16, sag: 0.01, taper: 0.3 }),
    ],
    card: card({ len: 1.45, aspect: 1.0, tiles: TILES.pine, every: 0.38, start: 0.3, ang: [58, 35], flat: 0.55, plane: 0.35, lenVar: 0.3, droop: -20, cross: 0.2, fill: 0, leafScale: 1 }),
    views: 6, tilePx: 176, evergreen: true, seed: 97,
  },
  {
    // hemlock / fir / douglas-fir: soft, feathery, flat sprays
    name: "hemlock", kind: TreeKind.Conifer, H: 22, R: 5.8, crown: { base: 0.1, shape: "softcone" },
    trunk: { r: 0.27, len: 1.0, lean: 0.015, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.4, sides: [8, 5], maxSeg1: 4, curve: 0.004, wobble: 0.006, up: 0.2, sag: 0, taper: 0.05, kidStart: 0.1, kidEnd: 0.97, kidEvery: 0.27, kidMin: 20, kidAng: [92, 60], kidRad: 0.22, fork: 0 }),
      lv({ seg: 0.9, sides: [3, 0], maxSeg1: 1, curve: 0.02, wobble: 0.04, up: 0.0, tipUp: -0.05, sag: 0.05, taper: 0.3 }),
    ],
    card: card({ len: 1.15, aspect: 0.95, tiles: TILES.hemlock, every: 0.3, start: 0.12, ang: [64, 40], flat: 0.75, plane: 0.55, lenVar: 0.35, droop: 18, cross: 0, fill: 0, leafScale: 1 }),
    views: 4, tilePx: 200, evergreen: true, seed: 101,
  },
  // ───────── small ornamentals ─────────
  {
    name: "crabapple", kind: TreeKind.Ornamental, H: 5.6, R: 3.5, crown: { base: 0.24, shape: "round" },
    trunk: { r: 0.11, len: 0.3, lean: 0.06, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 0.5, sides: [8, 5], maxSeg1: 2, curve: 0.03, wobble: 0.03, up: 0.1, sag: 0, taper: 0.8, kidStart: 0.6, kidEnd: 0.95, kidEvery: 0.3, kidMin: 2, kidAng: [72, 50], kidRad: 0.58, fork: 3, forkAng: 38 }),
      lv({ seg: 0.5, sides: [5, 4], maxSeg1: 3, curve: 0.1, wobble: 0.13, up: 0.03, tipUp: 0.04, sag: 0.04, taper: 0.3, kidStart: 0.2, kidEvery: 0.5, kidMin: 3, kidAng: [62, 42], kidLen: 0.5, kidLenTip: 0.55, kidRad: 0.5, fork: 2, forkAng: 32, forkLen: 0.4 }),
      lv({ seg: 0.4, sides: [3, 3], maxSeg1: 1, curve: 0.12, wobble: 0.16, up: 0.05, sag: 0.03, taper: 0.35 }),
    ],
    card: card({ len: 1.0, aspect: 0.85, tiles: TILES.orn, every: 0.4, ang: [65, 40], leafScale: 1.25 }),
    views: 6, tilePx: 128, evergreen: false, seed: 107,
  },
  {
    name: "cherry", kind: TreeKind.Ornamental, H: 6.6, R: 3.3, crown: { base: 0.26, shape: "vase" },
    trunk: { r: 0.12, len: 0.28, lean: 0.04, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 0.5, sides: [8, 5], maxSeg1: 2, curve: 0.02, wobble: 0.02, up: 0.1, sag: 0, taper: 0.8, kidStart: 0.7, kidEnd: 0.95, kidEvery: 0.3, kidMin: 1, kidAng: [50, 35], kidRad: 0.58, fork: 4, forkAng: 26 }),
      lv({ seg: 0.6, sides: [5, 4], maxSeg1: 3, curve: 0.05, wobble: 0.06, up: 0.05, tipUp: -0.05, sag: 0.03, taper: 0.3, kidStart: 0.3, kidEvery: 0.6, kidMin: 3, kidAng: [52, 38], kidLen: 0.45, kidLenTip: 0.6, kidRad: 0.5, fork: 2, forkAng: 26, forkLen: 0.4 }),
      lv({ seg: 0.45, sides: [3, 3], maxSeg1: 1, curve: 0.08, wobble: 0.1, up: 0.03, sag: 0.03, taper: 0.35 }),
    ],
    card: card({ len: 1.1, aspect: 0.8, tiles: [...TILES.orn, ...TILES.fine], every: 0.42, ang: [55, 35], leafScale: 1.25 }),
    views: 6, tilePx: 128, evergreen: false, seed: 109,
  },
  {
    // dogwood / redbud: several stems, wide tiered crown
    name: "dogwood", kind: TreeKind.Ornamental, H: 5, R: 3.7, crown: { base: 0.22, shape: "flat" },
    trunk: { r: 0.075, len: 0.42, lean: 0.1, stems: 3, spread: 22 },
    lv: [
      lv({ seg: 0.5, sides: [6, 4], maxSeg1: 2, curve: 0.05, wobble: 0.05, up: 0.1, sag: 0, taper: 0.7, kidStart: 0.5, kidEnd: 0.95, kidEvery: 0.4, kidMin: 2, kidAng: [78, 58], kidRad: 0.6, fork: 2, forkAng: 40 }),
      lv({ seg: 0.5, sides: [4, 3], maxSeg1: 3, curve: 0.06, wobble: 0.1, up: -0.02, tipUp: 0.1, sag: 0.03, taper: 0.3, kidStart: 0.2, kidEvery: 0.55, kidMin: 3, kidAng: [60, 42], kidLen: 0.5, kidLenTip: 0.55, kidRad: 0.5, planar: 0.8, fork: 2, forkAng: 34, forkLen: 0.4 }),
      lv({ seg: 0.4, sides: [3, 3], maxSeg1: 1, curve: 0.08, wobble: 0.12, up: 0.02, tipUp: 0.08, sag: 0.02, taper: 0.35 }),
    ],
    card: card({ len: 1.0, aspect: 0.9, tiles: [...TILES.orn, ...TILES.fine], every: 0.42, ang: [60, 40], flat: 0.7, leafScale: 1.25 }),
    views: 6, tilePx: 120, evergreen: false, seed: 113,
  },
  {
    // serviceberry / magnolia / lilac: clump of upright stems
    name: "clump", kind: TreeKind.Ornamental, H: 6, R: 2.7, crown: { base: 0.18, shape: "oval" },
    trunk: { r: 0.06, len: 0.6, lean: 0.05, stems: 5, spread: 16 },
    lv: [
      lv({ seg: 0.6, sides: [6, 4], maxSeg1: 3, curve: 0.04, wobble: 0.04, up: 0.12, sag: 0, taper: 0.4, kidStart: 0.35, kidEnd: 0.95, kidEvery: 0.4, kidMin: 4, kidAng: [50, 30], kidRad: 0.5, fork: 2, forkAng: 22 }),
      lv({ seg: 0.5, sides: [3, 3], maxSeg1: 2, curve: 0.06, wobble: 0.08, up: 0.08, sag: 0.02, taper: 0.3 }),
    ],
    card: card({ len: 1.05, aspect: 0.8, tiles: [...TILES.fine, ...TILES.orn], every: 0.42, ang: [50, 30], leafScale: 1.25 }),
    views: 6, tilePx: 128, evergreen: false, seed: 127,
  },
  // ───────── columnar ─────────
  {
    name: "fastigiate", kind: TreeKind.Columnar, H: 13, R: 2.1, crown: { base: 0.12, shape: "column" },
    trunk: { r: 0.17, len: 0.95, lean: 0.01, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.1, sides: [8, 5], maxSeg1: 4, curve: 0.004, wobble: 0.01, up: 0.2, sag: 0, taper: 0.15, kidStart: 0.13, kidEnd: 0.97, kidEvery: 0.3, kidMin: 14, kidAng: [30, 18], kidRad: 0.42, fork: 2, forkAng: 10 }),
      lv({ seg: 0.8, sides: [4, 3], maxSeg1: 2, curve: 0.02, wobble: 0.04, up: 0.12, sag: 0, taper: 0.25 }),
    ],
    card: card({ len: 1.5, aspect: 0.6, tiles: [...TILES.fine, ...TILES.oak.slice(0, 1)], every: 0.5, ang: [30, 18], cross: 0.3, fill: 0.5, leafScale: 1.25 }),
    views: 4, tilePx: 200, evergreen: false, seed: 131,
  },
  {
    name: "arborvitae", kind: TreeKind.Columnar, H: 7.5, R: 1.3, crown: { base: 0.03, shape: "column" },
    trunk: { r: 0.09, len: 0.97, lean: 0.01, stems: 1, spread: 0 },
    lv: [
      lv({ seg: 1.0, sides: [5, 4], maxSeg1: 3, curve: 0.003, wobble: 0.006, up: 0.2, sag: 0, taper: 0.1, kidStart: 0.04, kidEnd: 0.97, kidEvery: 0.17, kidMin: 20, kidAng: [52, 28], kidRad: 0.3, fork: 0 }),
      lv({ seg: 0.6, sides: [0, 0], maxSeg1: 1, curve: 0.02, wobble: 0.03, up: 0.2, sag: 0, taper: 0.3 }),
    ],
    card: card({ len: 1.2, aspect: 0.9, tiles: TILES.scale, every: 0.45, start: 0.3, ang: [40, 25], flat: 0, cross: 0.5, fill: 0, leafScale: 1 }),
    views: 4, tilePx: 160, evergreen: true, seed: 137,
  },
  // ───────── shrubs ─────────
  {
    name: "shrub", kind: TreeKind.Shrub, H: 1.9, R: 1.4, crown: { base: 0.04, shape: "round" },
    trunk: { r: 0.022, len: 0.85, lean: 0.1, stems: 10, spread: 34 },
    lv: [
      lv({ seg: 0.35, sides: [3, 3], maxSeg1: 2, curve: 0.2, wobble: 0.12, up: 0.25, sag: 0, taper: 0.35 }),
    ],
    card: card({ len: 0.78, aspect: 0.9, tiles: TILES.shrub, every: 0.33, start: 0.25, ang: [50, 30], cross: 0.3, fill: 0.6, leafScale: 1.2 }),
    views: 2, tilePx: 72, evergreen: false, seed: 139,
  },
  {
    name: "evergreenshrub", kind: TreeKind.Shrub, H: 1.5, R: 1.25, crown: { base: 0.02, shape: "round" },
    trunk: { r: 0.02, len: 0.8, lean: 0.1, stems: 9, spread: 42 },
    lv: [
      lv({ seg: 0.3, sides: [0, 0], maxSeg1: 2, curve: 0.2, wobble: 0.1, up: 0.2, sag: 0, taper: 0.35 }),
    ],
    card: card({ len: 0.72, aspect: 1.0, tiles: TILES.scale, every: 0.24, start: 0.15, ang: [55, 30], cross: 0.5, fill: 0, leafScale: 1 }),
    views: 2, tilePx: 72, evergreen: true, seed: 149,
  },
];

export const VARIANT_INDEX: Record<string, number> = Object.fromEntries(VARIANTS.map((v, i) => [v.name, i]));
