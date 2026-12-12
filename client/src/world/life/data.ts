/**
 * Campus life data: the real footway and road graphs (ground/roads.json), entrances + benches + bus stops
 * (props.json), tree positions (trees.bin), the busy places, and real Ithaca clock / weather → crowd density.
 */
import type { World } from "../world";
import { loadTrees } from "../bindecode";
import { pointInRing } from "../buildings";
import { gameNow } from "../sky";

export interface RoadWay { name: string | null; kind: string; pts: [number, number][]; width: number; bridge?: boolean; tunnel?: boolean }
export interface Entrance { x: number; z: number; fac?: string; main?: boolean; service?: boolean }
export interface PropsFile { benches?: [number, number, number][]; busStops?: { x: number; z: number; name: string }[]; entrances?: Entrance[] }

// ───────────────────────── spatial grid ─────────────────────────
export class Grid {
  private cells = new Map<number, number[]>();
  constructor(public size: number) {}
  private key(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }
  add(x: number, z: number, id: number) {
    const k = this.key(Math.floor(x / this.size), Math.floor(z / this.size));
    let c = this.cells.get(k); if (!c) this.cells.set(k, (c = [])); c.push(id);
  }
  clear() { this.cells.clear(); }
  /** Calls fn(id) for every id in cells overlapping the square of half-size r around (x, z). */
  each(x: number, z: number, r: number, fn: (id: number) => void) {
    const s = this.size, i0 = Math.floor((x - r) / s), i1 = Math.floor((x + r) / s), j0 = Math.floor((z - r) / s), j1 = Math.floor((z + r) / s);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c = this.cells.get(this.key(i, j)); if (c) for (let q = 0; q < c.length; q++) fn(c[q]); }
  }
}

// ───────────────────────── graphs ─────────────────────────
export interface Graph {
  n: number;
  x: Float32Array; z: Float32Array; y: Float32Array;
  /** CSR adjacency: neighbours of i are adj[start[i] .. start[i+1]). */
  start: Int32Array; adj: Int32Array;
  /** Per adjacency entry: way width (m) and class (cars: cruise speed m/s). */
  width: Float32Array; cls: Float32Array;
  grid: Grid;
}

/**
 * Build a graph from centre-lines. Vertices within 0.5 m merge (OSM ways share their junction nodes);
 * segments are split to ≤ maxSeg so node heights follow the terrain. Bridges interpolate between their landfalls.
 */
export function buildGraph(ways: RoadWay[], world: World, maxSeg: number, cls: (w: RoadWay) => number): Graph {
  const it = buildGraphSteps(ways, world, maxSeg, cls);
  for (;;) { const r = it.next(); if (r.done) return r.value; }
}
/** buildGraph in ≤ ~8 ms steps (loading yields between them: the whole campus graph is a 90–170 ms task). */
export async function buildGraphAsync(ways: RoadWay[], world: World, maxSeg: number, cls: (w: RoadWay) => number): Promise<Graph> {
  const it = buildGraphSteps(ways, world, maxSeg, cls);
  for (;;) { const r = it.next(); if (r.done) return r.value; await new Promise<void>((res) => setTimeout(res, 0)); }
}
function* buildGraphSteps(ways: RoadWay[], world: World, maxSeg: number, cls: (w: RoadWay) => number): Generator<void, Graph, void> {
  let tY = performance.now();
  const ids = new Map<number, number>();
  const X: number[] = [], Z: number[] = [], Y: number[] = [];
  const ea: number[] = [], eb: number[] = [], ew: number[] = [], ec: number[] = [];
  const T = world.terrain;
  const ground = (x: number, z: number) => { const t = T.heightAt(x, z); return world.floorAt(x, z, t + 0.6); };
  const node = (x: number, z: number, y: number, snap: boolean) => {
    if (snap) {
      const k = (Math.round(x * 2) + 20000) * 40000 + (Math.round(z * 2) + 20000);
      const f = ids.get(k); if (f !== undefined) return f;
      ids.set(k, X.length);
    }
    X.push(x); Z.push(z); Y.push(y); return X.length - 1;
  };
  for (const w of ways) {
    if (performance.now() - tY > 8) { yield; tY = performance.now(); }
    const P = w.pts; if (P.length < 2) continue;
    const c = cls(w);
    if (w.bridge) {
      // A way tagged bridge can run far past the actual span (all 615 m of Hoy Road is tagged), so a straight line
      // between its two ends floats cars over every dip. Deck = the ground profile with only the valleys filled,
      // bank to bank, by a straight line: hills and slopes follow the ground, the gorge itself is spanned.
      const sx: number[] = [P[0][0]], sz: number[] = [P[0][1]], last: boolean[] = [true];
      for (let i = 1; i < P.length; i++) {
        const ax = P[i - 1][0], az = P[i - 1][1], bx = P[i][0], bz = P[i][1], L = Math.hypot(bx - ax, bz - az);
        const k = Math.max(1, Math.ceil(L / maxSeg));
        for (let s = 1; s <= k; s++) { const t = s / k; sx.push(ax + (bx - ax) * t); sz.push(az + (bz - az) * t); last.push(s === k); }
      }
      const m = sx.length, g = new Float64Array(m), along = new Float64Array(m), y = new Float64Array(m);
      for (let i = 0; i < m; i++) { g[i] = ground(sx[i], sz[i]); if (i) along[i] = along[i - 1] + Math.hypot(sx[i] - sx[i - 1], sz[i] - sz[i - 1]); }
      const lm = new Float64Array(m), rm = new Float64Array(m);
      for (let i = 0; i < m; i++) lm[i] = Math.max(g[i], i ? lm[i - 1] : -Infinity);
      for (let i = m - 1; i >= 0; i--) rm[i] = Math.max(g[i], i < m - 1 ? rm[i + 1] : -Infinity);
      for (let i = 0; i < m; i++) y[i] = g[i];
      for (let i = 1; i < m - 1; i++) {
        if (Math.min(lm[i], rm[i]) <= g[i] + 0.05) continue;
        let a = i - 1; while (a > 0 && Math.min(lm[a], rm[a]) > g[a] + 0.05) a--;
        let b = i + 1; while (b < m - 1 && Math.min(lm[b], rm[b]) > g[b] + 0.05) b++;
        // only a gorge-like valley (≥ 4 m deep, steep for its width, ≤ 250 m across) is spanned; a gentle sag is driven
        let deep = 0; const span = along[b] - along[a];
        for (let j = a + 1; j < b; j++) deep = Math.max(deep, g[a] + (g[b] - g[a]) * ((along[j] - along[a]) / (span || 1)) - g[j]);
        if (deep >= 4 && span <= 250 && deep / (span || 1) >= 0.08)
          for (let j = a + 1; j < b; j++) y[j] = Math.max(g[j], g[a] + (g[b] - g[a]) * ((along[j] - along[a]) / (span || 1)));
        i = b;
      }
      // ride on the real bridge deck where there is one (the line above is only the terrain; a deck can sit higher)
      for (let i = 0; i < m; i++) { const d = world.floorAt(sx[i], sz[i], y[i] + 3); if (d > y[i] && d - y[i] <= 3) y[i] = d; }
      let prev = node(sx[0], sz[0], y[0], true);
      for (let i = 1; i < m; i++) {
        const id = node(sx[i], sz[i], y[i], last[i]);
        if (id !== prev) { ea.push(prev); eb.push(id); ew.push(w.width); ec.push(c); }
        prev = id;
      }
      continue;
    }
    let prev = node(P[0][0], P[0][1], ground(P[0][0], P[0][1]), true);
    for (let i = 1; i < P.length; i++) {
      const ax = P[i - 1][0], az = P[i - 1][1], bx = P[i][0], bz = P[i][1], L = Math.hypot(bx - ax, bz - az);
      const k = Math.max(1, Math.ceil(L / maxSeg));
      for (let s = 1; s <= k; s++) {
        const t = s / k, x = ax + (bx - ax) * t, z = az + (bz - az) * t, last = s === k;
        const id = node(x, z, ground(x, z), last);
        if (id !== prev) { ea.push(prev); eb.push(id); ew.push(w.width); ec.push(c); }
        prev = id;
      }
    }
  }
  const n = X.length, deg = new Int32Array(n + 1);
  for (let i = 0; i < ea.length; i++) { deg[ea[i]]++; deg[eb[i]]++; }
  const start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + deg[i];
  const fill = start.slice(0, n), m = start[n];
  const adj = new Int32Array(m), width = new Float32Array(m), clsA = new Float32Array(m);
  for (let i = 0; i < ea.length; i++) {
    let p = fill[ea[i]]++; adj[p] = eb[i]; width[p] = ew[i]; clsA[p] = ec[i];
    p = fill[eb[i]]++; adj[p] = ea[i]; width[p] = ew[i]; clsA[p] = ec[i];
  }
  const grid = new Grid(25);
  for (let i = 0; i < n; i++) if (start[i + 1] > start[i]) grid.add(X[i], Z[i], i);
  return { n, x: Float32Array.from(X), z: Float32Array.from(Z), y: Float32Array.from(Y), start, adj, width, cls: clsA, grid };
}

// ───────────────────────── footways vs building footprints ─────────────────────────
type Bld = World["buildings"]["list"][number];
/** Inside depth (m) of (x, z) in ring r (> 0 inside, ≤ 0 outside) and the nearest point on its outline. */
function ringDepth(x: number, z: number, r: [number, number][]): { d: number; bx: number; bz: number } {
  let inside = false, best = Infinity, bx = x, bz = z;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const ax = r[j][0], az = r[j][1], ex = r[i][0] - ax, ez = r[i][1] - az;
    if (az > z !== r[i][1] > z && x < (ex * (z - az)) / ez + ax) inside = !inside;
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    const cx = ax + ex * t, cz = az + ez * t, d2 = (cx - x) ** 2 + (cz - z) ** 2;
    if (d2 < best) { best = d2; bx = cx; bz = cz; }
  }
  const d = Math.sqrt(best);
  return { d: inside ? d : -d, bx, bz };
}
/**
 * Is the ground at (x, z), inside b's footprint, open air under the upper storeys? The footprint is the roof outline,
 * so a cantilever's overhang (Milstein Hall's 12 m plate over University Ave, Gates Hall's lifted west end) and an
 * arch passage (Baker Tower) are inside it but walkable — the same zones arch/features/cantilever.ts and passage.ts
 * open in the collision (depth capped at 12 m, or 14 m for a `deep` one), worked out from the style alone because the
 * near builds that carry the exact colliders only exist around the player.
 */
export function openBelow(b: Bld, x: number, z: number): boolean {
  const fs = b.style?.features as unknown as { type: string; side?: number | string }[] | undefined; if (!fs) return false;
  const r = b.rec.ring;
  for (const f of fs) {
    if (f.type !== "cantilever" && f.type !== "passage") continue;
    const s = f.side; if (s === undefined) continue;
    const br = ((typeof s === "number" ? s : s === "N" ? 0 : s === "E" ? 90 : s === "S" ? 180 : 270) * Math.PI) / 180;
    const wx = Math.sin(br), wz = -Math.cos(br); // the way the feature faces (bearing 0 = north = -z)
    if (f.type === "passage") {
      const sp = f as unknown as { at?: [number, number]; w?: number };
      if (!sp.at) continue;
      // a straight bore in from `at`, against the facing, up to 60 m
      const rx = x - sp.at[0], rz = z - sp.at[1], along = -(rx * wx + rz * wz), lat = Math.abs(rx * wz - rz * wx);
      if (along > -1 && along < 60 && lat <= (sp.w ?? 3.2) / 2 + 0.3) return true;
      continue;
    }
    const cs = f as unknown as { depth?: number; deep?: boolean };
    const dMax = Math.min(cs.depth ?? 3, cs.deep ? 14 : 12);
    // outline edges facing that way (outward normal within 40°): (x, z) up to dMax behind one of them is under it
    let area = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) area += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    const sg = area > 0 ? -1 : 1;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const ax = r[j][0], az = r[j][1], ex = r[i][0] - ax, ez = r[i][1] - az, L = Math.hypot(ex, ez);
      if (L < 2) continue;
      const tx = ex / L, tz = ez / L, nx = -tz * sg, nz = tx * sg;
      if (nx * wx + nz * wz < 0.766) continue;
      const u = (x - ax) * tx + (z - az) * tz, behind = -((x - ax) * nx + (z - az) * nz);
      if (u > -0.6 && u < L + 0.6 && behind >= -0.5 && behind <= dMax) return true;
    }
  }
  return false;
}

const CLEAR = 0.9; // a footway pushed out of a footprint runs this far off the wall (walkers keep 0.25–0.7 m to its right)
const PUSH = 2.5; // deeper than this inside a footprint the way goes through the building, not along its wall
/**
 * OSM footways are drawn where people walk in the real town, which includes indoor corridors (Milstein Hall's ground
 * floor, between Rand and Sibley) and the open ground under overhangs the game builds solid. Walkers only follow the
 * graph (no collision), so a way through an enclosed footprint had them walking through walls. Per way:
 *   - a stretch just inside a solid footprint (≤ PUSH m: a sidewalk hugging an eave line) is pushed out to CLEAR m
 *     off the wall,
 *   - a stretch deeper in, or whose push would land in a neighbouring building, is cut (the way splits there),
 *   - ground open under a cantilever / arch passage (openBelow) is left alone.
 * Doors are unaffected: entering is a straight leg from the nearest node with a clear line to the door (pedestrians.ts
 * approach). Junction vertices move identically in every way that shares them, so they still merge in buildGraph.
 */
export async function clearOfBuildings(ways: RoadWay[], world: World, cost?: { ms: number }): Promise<RoadWay[]> {
  const B = world.buildings; if (!B?.list?.length) return ways;
  const STEP = 1.5;
  let px = 0, pz = 0;
  // solid footprints' bounds, padded 0.5 m (most samples are rejected here, before any ring maths)
  const box = new Map<Bld, [number, number, number, number]>();
  for (const b of B.list) {
    if (!b.solid) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of b.rec.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    box.set(b, [x0 - 0.5, z0 - 0.5, x1 + 0.5, z1 + 0.5]);
  }
  const inBox = (b: Bld, x: number, z: number) => { const q = box.get(b); return !!q && x >= q[0] && x <= q[2] && z >= q[1] && z <= q[3]; };
  const inSolid = (x: number, z: number, margin: number): Bld | null => {
    for (const b of B.around(x, z)) if (inBox(b, x, z) && ringDepth(x, z, b.rec.ring).d > margin && !openBelow(b, x, z)) return b;
    return null;
  };
  /** 0 clear (or open below), 1 pushed out to (px, pz), 2 blocked */
  const classify = (x: number, z: number): number => {
    let deepest: Bld | null = null, dd = 0, bx = 0, bz = 0;
    for (const b of B.around(x, z)) {
      if (!inBox(b, x, z) || !pointInRing(x, z, b.rec.ring)) continue;
      const q = ringDepth(x, z, b.rec.ring);
      if (q.d <= 0 || q.d <= dd || openBelow(b, x, z)) continue;
      deepest = b; dd = q.d; bx = q.bx; bz = q.bz;
    }
    if (!deepest) return 0;
    if (dd > PUSH) return 2;
    const ux = (bx - x) / dd, uz = (bz - z) / dd;
    px = bx + ux * CLEAR; pz = bz + uz * CLEAR;
    // still in this footprint (a concave corner) or in the building next door: no way along here
    return inSolid(px, pz, -0.2) ? 2 : 1;
  };
  const out: RoadWay[] = [];
  let tY = performance.now();
  for (const w of ways) {
    if (performance.now() - tY > 8) { if (cost) cost.ms += performance.now() - tY; await new Promise<void>((res) => setTimeout(res, 0)); tY = performance.now(); }
    const P = w.pts; if (P.length < 2) continue;
    // fast path: no vertex or sample near any solid footprint
    let touched = false;
    for (let i = 0; i < P.length && !touched; i++) {
      const ax = P[i][0], az = P[i][1];
      const bx = i + 1 < P.length ? P[i + 1][0] : ax, bz = i + 1 < P.length ? P[i + 1][1] : az, L = Math.hypot(bx - ax, bz - az), k = Math.max(1, Math.ceil(L / STEP));
      for (let s = 0; s < k && !touched; s++) { const x = ax + ((bx - ax) * s) / k, z = az + ((bz - az) * s) / k; if (classify(x, z) !== 0) touched = true; }
    }
    if (!touched) { out.push(w); continue; }
    let cur: [number, number][] = [];
    const flush = () => { if (cur.length >= 2) out.push({ ...w, pts: cur }); cur = []; };
    const emit = (x: number, z: number) => {
      const l = cur[cur.length - 1];
      if (l) {
        const L = Math.hypot(l[0] - x, l[1] - z); if (L < 0.3) return;
        // the hop itself must not cut a corner of a footprint
        for (let s = 1, k = Math.ceil(L); s < k; s++) if (inSolid(l[0] + ((x - l[0]) * s) / k, l[1] + ((z - l[1]) * s) / k, 0.3)) { flush(); break; }
      }
      cur.push([x, z]);
    };
    for (let i = 0; i < P.length; i++) {
      const ax = P[i][0], az = P[i][1];
      const last = i === P.length - 1;
      const bx = last ? ax : P[i + 1][0], bz = last ? az : P[i + 1][1], L = Math.hypot(bx - ax, bz - az), k = last ? 1 : Math.max(1, Math.ceil(L / STEP));
      let prevC = -1;
      for (let s = 0; s < k; s++) {
        const x = ax + ((bx - ax) * s) / k, z = az + ((bz - az) * s) / k, c = classify(x, z);
        if (c === 2) flush();
        else if (c === 1) emit(px, pz);
        // a clear sample is kept where the way bends (its own vertex) or where it leaves / rejoins the wall
        else if (s === 0 || prevC !== 0) emit(x, z);
        else { const nx = ax + ((bx - ax) * (s + 1)) / k, nz = az + ((bz - az) * (s + 1)) / k; if (s + 1 < k && classify(nx, nz) !== 0) emit(x, z); }
        prevC = c;
      }
    }
    flush();
  }
  if (cost) cost.ms += performance.now() - tY;
  return out;
}

export function nearestNode(g: Graph, x: number, z: number, r: number): number {
  let best = -1, bd = r * r;
  g.grid.each(x, z, r, (i) => { const d = (g.x[i] - x) ** 2 + (g.z[i] - z) ** 2; if (d < bd) { bd = d; best = i; } });
  return best;
}

export const FOOT_KINDS = new Set(["footway", "footway:sidewalk", "footway:crosswalk", "path", "pedestrian", "steps", "cycleway"]);
/** Cruise speed (m/s) by road class; 0 = not for through traffic. */
export function carSpeed(kind: string): number {
  if (kind === "primary" || kind === "trunk" || kind === "secondary") return 12;
  if (kind === "tertiary" || kind === "tertiary:link") return 10;
  if (kind === "residential" || kind === "unclassified") return 7.5;
  return 0;
}

// ───────────────────────── busy places ─────────────────────────
/** Crowd hotspots: centroid of real buildings (main.ts ZONES groups) where that is the place itself, else a fixed spot (Ho Plaza: between Willard Straight and Sage Chapel; Libe Slope: below Uris / McGraw Tower). */
interface SpotDef { name: string; facs: string[]; at: [number, number]; sigma: number; day: number; eve: number; night: number }
const SPOTS: SpotDef[] = [
  { name: "Ho Plaza", facs: [], at: [-88, 25], sigma: 55, day: 1.25, eve: 0.5, night: 0.2 },
  { name: "Arts Quad", facs: ["2013", "2003", "2004", "2002", "2001", "2007", "2008"], at: [-25, -320], sigma: 95, day: 1.0, eve: 0.4, night: 0.12 },
  { name: "Libe Slope", facs: [], at: [-165, -105], sigma: 70, day: 0.75, eve: 0.35, night: 0.1 },
  { name: "Collegetown", facs: [], at: [-115, 590], sigma: 120, day: 0.7, eve: 0.95, night: 1.1 },
  { name: "North Campus", facs: ["3009", "3003", "3212", "3221", "3204"], at: [540, -820], sigma: 160, day: 0.55, eve: 0.85, night: 0.4 },
  { name: "Engineering Quad", facs: ["2000", "2045", "2051", "2039H"], at: [80, 330], sigma: 90, day: 0.8, eve: 0.3, night: 0.08 },
  { name: "Ag Quad", facs: ["1027", "1026", "1080S", "1022"], at: [460, -100], sigma: 100, day: 0.65, eve: 0.2, night: 0.05 },
  { name: "West Campus", facs: ["3004T", "3011", "3033", "3034"], at: [-330, 60], sigma: 110, day: 0.45, eve: 0.6, night: 0.3 },
];
export interface Spot { name: string; x: number; z: number; s2: number; day: number; eve: number; night: number }

export function hotspots(world: World): Spot[] {
  return SPOTS.map((d) => {
    let x = 0, z = 0, n = 0;
    for (const f of d.facs) { const b = world.buildings?.byFac.get(f)?.[0]; if (b) { x += b.cx; z += b.cz; n++; } }
    if (n < 2) { x = d.at[0]; z = d.at[1]; } else { x /= n; z /= n; }
    return { name: d.name, x, z, s2: 2 * d.sigma * d.sigma, day: d.day, eve: d.eve, night: d.night };
  });
}

/** Weight of each hotspot at Ithaca hour h. */
export function spotWeights(spots: Spot[], h: number): Float32Array {
  const w = new Float32Array(spots.length);
  // day 8–17, evening 17–22, night otherwise; smooth one-hour blends
  const day = smooth(7, 8.5, h) * (1 - smooth(16.5, 18, h)), night = smooth(21, 23, h) + (1 - smooth(5, 7, h)), eve = Math.max(0, 1 - day - night);
  spots.forEach((s, i) => (w[i] = s.day * day + s.eve * eve + s.night * Math.min(1, night)));
  return w;
}
export function field(spots: Spot[], w: Float32Array, x: number, z: number): number {
  let f = 0;
  for (let i = 0; i < spots.length; i++) { const s = spots[i], d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < s.s2 * 4) f += w[i] * Math.exp(-d / s.s2); }
  return f;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ───────────────────────── clock + weather → density ─────────────────────────
export interface Clock { h: number; dow: number }
/** Real Ithaca local time (honours ?hour= / ?date= through gameNow()). */
export function ithacaClock(): Clock {
  const d = gameNow();
  const ny = new Date(d.toLocaleString("en-US", { timeZone: "America/New_York" }));
  return { h: ny.getHours() + ny.getMinutes() / 60 + ny.getSeconds() / 3600, dow: ny.getDay() };
}

const WEEKDAY: [number, number][] = [[0, 0.1], [2, 0.05], [5, 0.03], [7, 0.1], [8, 0.3], [9, 0.38], [12, 0.46], [13, 0.44], [16, 0.42], [17, 0.4], [19, 0.3], [21, 0.22], [23, 0.14], [24, 0.1]];
const WEEKEND: [number, number][] = [[0, 0.15], [2, 0.08], [5, 0.03], [8, 0.06], [10, 0.15], [13, 0.28], [17, 0.26], [20, 0.22], [23, 0.17], [24, 0.15]];
const lerpTable = (t: [number, number][], h: number) => { for (let i = 1; i < t.length; i++) if (h <= t[i][0]) { const [a, va] = t[i - 1], [b, vb] = t[i]; return va + (vb - va) * ((h - a) / (b - a)); } return t[t.length - 1][1]; };

/**
 * Foot traffic 0..1 across campus. Weekdays, classes start on the hour and half hour (08:00–17:30): the paths fill in
 * the ~10 minutes before each start, peak about 10 minutes before, and go quiet just after while everyone is inside.
 */
export function footTraffic(c: Clock): { level: number; change: number } {
  const weekend = c.dow === 0 || c.dow === 6;
  let base = lerpTable(weekend ? WEEKEND : WEEKDAY, c.h), change = 0;
  if (!weekend) {
    for (let start = 8; start <= 17.5; start += 0.5) {
      const dm = (c.h - start) * 60; // minutes from class start
      const amp = start % 1 === 0 ? 0.62 : 0.4;
      change = Math.max(change, amp * Math.exp(-((dm + 10) ** 2) / (2 * 4.5 * 4.5)));
      if (dm > 0 && dm < 12) base *= 0.7 + 0.3 * (dm / 12); // just after start: in class
    }
  }
  return { level: Math.min(1, base + change), change };
}

export interface WeatherNow { raining: boolean; snowing: boolean; tempC: number; snow: number; night: number; season: number }
export function weatherNow(world: World): WeatherNow {
  const w = world.env?.weather, L = world.look;
  const seasonTemp = [-4, 9, 22, 12, 4][L.season] ?? 10;
  return { raining: !!w?.raining, snowing: !!w?.snowing, tempC: w?.tempC ?? seasonTemp, snow: L.snow, night: L.night, season: L.season };
}
export function weatherFactor(w: WeatherNow): number {
  let f = 1;
  if (w.raining) f *= 0.6;
  if (w.snowing) f *= 0.72;
  if (w.tempC < -8) f *= 0.8;
  return f;
}

// ───────────────────────── loading ─────────────────────────
export interface LifeData { roads: RoadWay[]; props: PropsFile; trees: Float32Array | null; water: { name: string; ring: [number, number][] }[] }
export async function loadLifeData(base = "/campus"): Promise<LifeData> {
  const j = async <T>(p: string, d: T): Promise<T> => { try { const r = await fetch(`${base}/${p}`); return r.ok ? ((await r.json()) as T) : d; } catch { return d; } };
  const [roads, props, water, trees] = await Promise.all([
    j<RoadWay[]>("ground/roads.json", []), j<PropsFile>("props.json", {}), j<{ name: string; ring: [number, number][] }[]>("water.json", []),
    loadTrees(base), // shared with the vegetation (one download, decoded off the main thread)
  ]);
  return { roads, props, trees, water };
}

/** Small deterministic RNG so the crowd's look is stable per slot. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}
