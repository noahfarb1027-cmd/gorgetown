/**
 * Gorge edges (content rule: nobody goes into gorge water). The campus terrain is a 4 m height field, and Fall Creek,
 * Cascadilla and Beebe Lake sit at the bottom of 20–45 m walls that are just steep terrain there: with nothing else in
 * the way any mover (walk, sprint, the 20 m/s scooter, the bike) followed the ground straight down a wall and into the
 * creek. One rule set, used by every mover (Player substeps — walk, run, sprint, scooter, Gorge mode — and the bike):
 *
 *   water   inside a creek / lake polygon (water.json kinds creek and lake: the gorges' creeks, Beebe and Cayuga Lake;
 *           the same set the Waterfall Run voids on) at ground level: never enterable
 *   steep   bare ground within NEAR m of that water whose grade is over SLOPE (≈ 35°): the gorge walls; the rim stops
 *           you like a railing (a move down onto it is undone, sliding along the rim). Climbing up one (out of a gorge,
 *           from a trail or a bridge at the bottom) is allowed
 *   free    a deck or building surface above the bare ground (bridges, stairs, terraces), a bridge's approach (APPROACH
 *           m past its deck ends, at deck level: World.groundAt) and the surveyed way network
 *           (ground/roads.json: roads, footways, gorge trails, outdoor steps — within half its width + WAY_PAD m) always
 *           pass: the gorge trails and the bridges stay open
 *
 * Away from the gorges (most of campus) a query is one array read. Built once in World.load after the terrain is graded.
 */
import type { Terrain } from "./terrain";
import type { Way } from "./paths";

export const EDGE = {
  /** Grade (rise / run) above which bare ground near gorge water is a wall: tan 35°. */
  SLOPE: 0.7,
  /** How far from the water (m) the slope rule reaches: the tallest gorge wall runs ~45 m out from its creek. */
  NEAR: 55,
  /** Extra width (m) either side of a way's surveyed half width that still counts as on it. */
  WAY_PAD: 0.6,
  /** A floor this far (m) above the bare terrain is a structure (bridge deck, terrace, stairs), not the gorge wall. */
  DECK: 0.25,
  /** A bridge's approach corridor (m past each deck end, m either side) is never a wall down to 1.5 m below its deck. */
  APPROACH: 15, APPROACH_SIDE: 3,
} as const;

/** What the ground at a point is, for a mover: OK, a gorge wall (STEEP) or gorge water (WATER). */
export const GROUND_OK = 0, GROUND_STEEP = 1, GROUND_WATER = 2;
export type GroundKind = 0 | 1 | 2;

interface Poly { ring: [number, number][]; holes: [number, number][][]; x0: number; z0: number; x1: number; z1: number }
interface Seg { ax: number; az: number; dx: number; dz: number; l2: number; r: number }

function crossings(x: number, z: number, r: [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}

export class Edges {
  /** Per terrain vertex: 0 far from gorge water, 1 within NEAR (slope rule), 2 within ~2 cells (exact water test too). */
  readonly zoneMap: Uint8Array;
  private polys: Poly[] = [];
  private polyGrid = new Map<number, Poly[]>();
  private wayGrid = new Map<number, Seg[]>();
  private static readonly PG = 64; private static readonly WG = 8;
  /** QA: how the build went. */
  stats = { polys: 0, waterVerts: 0, nearVerts: 0, segs: 0, ms: 0 };

  constructor(private T: Terrain, water: { kind?: string; ring?: [number, number][]; holes?: [number, number][][] }[], ways: Way[]) {
    const t0 = performance.now(), m = T.meta, cs = m.cellSize, C = m.cols, R = m.rows, N = C * R;
    // ── gorge water polygons, bucketed ──
    for (const w of water) {
      if ((w.kind !== "creek" && w.kind !== "lake") || !w.ring || w.ring.length < 3) continue;
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const [x, z] of w.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      const p: Poly = { ring: w.ring, holes: w.holes ?? [], x0, z0, x1, z1 };
      this.polys.push(p);
      const G = Edges.PG;
      for (let gx = Math.floor(x0 / G); gx <= Math.floor(x1 / G); gx++) for (let gz = Math.floor(z0 / G); gz <= Math.floor(z1 / G); gz++) {
        const k = gx * 65536 + gz; let a = this.polyGrid.get(k); if (!a) this.polyGrid.set(k, (a = [])); a.push(p);
      }
    }
    // ── distance from water on the vertex grid (seeds: vertices inside, and along every ring edge) ──
    const dist = new Float32Array(N).fill(1e9);
    const seed = (x: number, z: number) => {
      const c = Math.round((x - m.minX) / cs), r = Math.round((z - m.minZ) / cs);
      if (c >= 0 && r >= 0 && c < C && r < R) dist[r * C + c] = 0;
    };
    for (const p of this.polys) {
      for (const ring of [p.ring, ...p.holes]) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = ring[j][0], az = ring[j][1], bx = ring[i][0], bz = ring[i][1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
        for (let k = 0; k <= n; k++) seed(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
      }
      const r0 = Math.max(0, Math.ceil((p.z0 - m.minZ) / cs)), r1 = Math.min(R - 1, Math.floor((p.z1 - m.minZ) / cs));
      const xs: number[] = [];
      for (let r = r0; r <= r1; r++) {
        const z = m.minZ + r * cs; xs.length = 0;
        for (const ring of [p.ring, ...p.holes]) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[j], b = ring[i];
          if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + ((z - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const c0 = Math.max(0, Math.ceil((xs[k] - m.minX) / cs)), c1 = Math.min(C - 1, Math.floor((xs[k + 1] - m.minX) / cs));
          for (let c = c0; c <= c1; c++) dist[r * C + c] = 0;
        }
      }
    }
    // two-pass chamfer (3-4 style, in metres)
    const d1 = cs, d2 = cs * Math.SQRT2;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const v = r * C + c; let d = dist[v];
      if (c > 0) d = Math.min(d, dist[v - 1] + d1);
      if (r > 0) { d = Math.min(d, dist[v - C] + d1); if (c > 0) d = Math.min(d, dist[v - C - 1] + d2); if (c < C - 1) d = Math.min(d, dist[v - C + 1] + d2); }
      dist[v] = d;
    }
    for (let r = R - 1; r >= 0; r--) for (let c = C - 1; c >= 0; c--) {
      const v = r * C + c; let d = dist[v];
      if (c < C - 1) d = Math.min(d, dist[v + 1] + d1);
      if (r < R - 1) { d = Math.min(d, dist[v + C] + d1); if (c < C - 1) d = Math.min(d, dist[v + C + 1] + d2); if (c > 0) d = Math.min(d, dist[v + C - 1] + d2); }
      dist[v] = d;
    }
    const zone = (this.zoneMap = new Uint8Array(N));
    for (let v = 0; v < N; v++) { const d = dist[v]; zone[v] = d <= cs * 2.5 ? 2 : d <= EDGE.NEAR ? 1 : 0; if (d === 0) this.stats.waterVerts++; if (zone[v]) this.stats.nearVerts++; }
    // ── the way network near the gorges (corridors that always pass) ──
    const G = Edges.WG;
    for (const w of ways) {
      if (w.tunnel || !w.pts || w.pts.length < 2) continue;
      const r = Math.max(0.8, (w.width ?? 2) / 2) + EDGE.WAY_PAD;
      for (let i = 0; i + 1 < w.pts.length; i++) {
        const [ax, az] = w.pts[i], [bx, bz] = w.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        if (l2 < 1e-6) continue;
        let near = false;
        for (let k = 0, n = Math.max(1, Math.ceil(Math.sqrt(l2) / 4)); k <= n && !near; k++) near = this.zone(ax + (dx * k) / n, az + (dz * k) / n) > 0;
        if (!near) continue;
        const s: Seg = { ax, az, dx, dz, l2, r };
        this.stats.segs++;
        for (let gx = Math.floor((Math.min(ax, bx) - r) / G); gx <= Math.floor((Math.max(ax, bx) + r) / G); gx++)
          for (let gz = Math.floor((Math.min(az, bz) - r) / G); gz <= Math.floor((Math.max(az, bz) + r) / G); gz++) {
            const k = gx * 65536 + gz; let a = this.wayGrid.get(k); if (!a) this.wayGrid.set(k, (a = [])); a.push(s);
          }
      }
    }
    this.stats.polys = this.polys.length; this.stats.ms = Math.round(performance.now() - t0);
  }

  /** 0 far from gorge water, 1 near it (slope rule), 2 at its edge (exact water test). */
  zone(x: number, z: number): number {
    const m = this.T.meta, c = Math.round((x - m.minX) / m.cellSize), r = Math.round((z - m.minZ) / m.cellSize);
    if (c < 0 || r < 0 || c >= m.cols || r >= m.rows) return 0;
    return this.zoneMap[r * m.cols + c];
  }

  /** Inside gorge water (a creek / lake polygon, holes excepted)? */
  inWater(x: number, z: number): boolean {
    const G = Edges.PG;
    for (const p of this.polyGrid.get(Math.floor(x / G) * 65536 + Math.floor(z / G)) ?? []) {
      if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) continue;
      let c = crossings(x, z, p.ring);
      for (const h of p.holes) if (crossings(x, z, h)) c = !c;
      if (c) return true;
    }
    return false;
  }

  /** On the surveyed way network (a road, footway, trail or flight of steps), within its width + WAY_PAD? */
  onWay(x: number, z: number): boolean {
    const G = Edges.WG;
    for (const s of this.wayGrid.get(Math.floor(x / G) * 65536 + Math.floor(z / G)) ?? []) {
      const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.l2));
      const ex = s.ax + s.dx * t - x, ez = s.az + s.dz * t - z;
      if (ex * ex + ez * ez <= s.r * s.r) return true;
    }
    return false;
  }

  /** Grade (rise / run) of the bare terrain at (x,z), central differences over ±1.5 m. */
  grade(x: number, z: number): number {
    const T = this.T, e = 1.5;
    const gx = (T.heightAt(x + e, z) - T.heightAt(x - e, z)) / (2 * e), gz = (T.heightAt(x, z + e) - T.heightAt(x, z - e)) / (2 * e);
    return Math.hypot(gx, gz);
  }

  /** The bare ground at (x,z) (structures are the caller's: World.groundAt). */
  ground(x: number, z: number): GroundKind {
    const zn = this.zone(x, z);
    if (!zn) return GROUND_OK;
    if (this.onWay(x, z)) return GROUND_OK;
    if (zn === 2 && this.inWater(x, z)) return GROUND_WATER;
    return this.grade(x, z) > EDGE.SLOPE ? GROUND_STEEP : GROUND_OK;
  }
}
