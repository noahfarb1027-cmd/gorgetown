/**
 * The surveyed road / path network (ground/roads.json) with each way's height profile (ground/paths_h.*, built by
 * scripts/path_profiles.py from the 1 m LiDAR, smoothed the way a road is built). Two jobs:
 *
 *  grade()  The terrain is the LiDAR averaged into 4 m cells: along a road that average mixes in kerbs, verges and —
 *           at a gorge rim — metres of drop, and its 4 m triangles turn every change of grade into a kink (the "weird
 *           dips" on roads; banks between a bridge end and the path it leads onto). Before anything is built on the
 *           terrain (World.load: the ground mesh, buildings, bridges, the physics all read the same heights), every
 *           grid vertex near a way is pulled to the nearest way's profile: fully within FULL m of its edge, blending
 *           out over BLEND m more. Left alone: vertices in water (beyond 2.5 m of the way's edge), under a bridge's footprint, and stretches the LiDAR
 *           has no ground for (decks, tunnels, buildings).
 *  spans    Bridge decks on the network the Cornell bridge list lacks (road and footbridges over creeks), from the
 *           LiDAR deck returns: Bridges builds them.
 *  stepAt() Whether (x, z) is on a flight of outdoor steps (a `steps` way): the bike stops there ("Stairs ahead").
 */
import { campusJSON, takeEarly } from "./prefetch";
import type { Terrain } from "./terrain";

export interface Way { name: string | null; kind: string; width: number; pts: [number, number][]; bridge?: boolean; tunnel?: boolean }
/** A way sampled every `step` m: positions, heights, flags (bit 0 deck span, 1 tunnel / no LiDAR, 2 no ground under
 *  a bridge way, 3 long no-ground run). */
export interface Profile { way: Way; x: Float32Array; z: Float32Array; h: Float32Array; f: Uint8Array }
/** A deck on the network: centre-line points with heights, width, kind. */
export interface Span { name: string | null; kind: string; width: number; pts: [number, number, number][] }

/** Full grading within FULL m of a way's edge, blending out over BLEND m more; never by more than MAXMOVE m (the 4 m
 *  cells miss a gorge rim by up to ~4 m; more is a way over or under the vertex, not its ground). */
const FULL = 4.5, BLEND = 3, MAXMOVE = 12;
/** Largest move within 6 m of a building footprint (scripts/path_profiles.py flag bit 5). */
const NEAR_BUILDING = 1.0;
const VEHICLE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|unknown)/;

function pointInRing(x: number, z: number, r: [number, number][]) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > z) !== (r[j][1] > z) && x < ((r[j][0] - r[i][0]) * (z - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}

export class Paths {
  profiles: Profile[] = [];
  private steps: Profile[] = [];
  private stepGrid = new Map<string, Profile[]>();

  static async load(base: string): Promise<Paths | null> {
    try {
      const [ways, meta, bin] = await Promise.all([
        campusJSON<Way[]>(`${base}/ground/roads.json`),
        campusJSON<{ step: number; yScale: number; count: number[] }>(`${base}/ground/paths_h.json`),
        takeEarly(`${base}/ground/paths_h.bin`).then((r) => (r.ok ? r.arrayBuffer() : null)),
      ]);
      if (!ways || !meta || !bin || meta.count.length !== ways.length) return null;
      const n = meta.count.reduce((a, b) => a + b, 0);
      if (bin.byteLength < n * 3) return null;
      const H = new Int16Array(bin.slice(0, n * 2)), F = new Uint8Array(bin, n * 2, n);
      const P = new Paths();
      let o = 0;
      for (let w = 0; w < ways.length; w++) {
        const way = ways[w], c = meta.count[w];
        P.profiles.push(P.sample(way, meta.step, H.subarray(o, o + c), F.subarray(o, o + c), meta.yScale));
        o += c;
      }
      for (const p of P.profiles) if (p.way.kind === "steps") P.addStep(p);
      return P;
    } catch (e) { console.warn("paths", e); return null; }
  }

  private sample(way: Way, step: number, H: Int16Array, F: Uint8Array, k: number): Profile {
    const c = H.length, x = new Float32Array(c), z = new Float32Array(c), h = new Float32Array(c);
    const P = way.pts;
    let seg = 0, s0 = 0, L = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]);
    let total = 0; for (let i = 1; i < P.length; i++) total += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    for (let i = 0; i < c; i++) {
      const s = Math.min(i * step, total);
      while (seg < P.length - 2 && s > s0 + L) { s0 += L; seg++; L = Math.hypot(P[seg + 1][0] - P[seg][0], P[seg + 1][1] - P[seg][1]); }
      const t = L > 0 ? Math.min(1, (s - s0) / L) : 0;
      x[i] = P[seg][0] + (P[seg + 1][0] - P[seg][0]) * t; z[i] = P[seg][1] + (P[seg + 1][1] - P[seg][1]) * t; h[i] = H[i] * k;
    }
    return { way, x, z, h, f: new Uint8Array(F) };
  }

  private addStep(p: Profile) {
    this.steps.push(p);
    for (let i = 0; i < p.x.length; i++) {
      const key = `${Math.floor(p.x[i] / 16)},${Math.floor(p.z[i] / 16)}`;
      let a = this.stepGrid.get(key); if (!a) this.stepGrid.set(key, (a = []));
      if (!a.includes(p)) a.push(p);
    }
  }

  /** On a flight of outdoor steps (within its width of a `steps` centre-line)? */
  stepAt(x: number, z: number): boolean {
    for (let gx = Math.floor(x / 16) - 1; gx <= Math.floor(x / 16) + 1; gx++) for (let gz = Math.floor(z / 16) - 1; gz <= Math.floor(z / 16) + 1; gz++)
      for (const p of this.stepGrid.get(`${gx},${gz}`) ?? []) {
        const r = p.way.width / 2 + 0.1;
        for (let i = 0; i + 1 < p.x.length; i++) {
          const ax = p.x[i], az = p.z[i], dx = p.x[i + 1] - ax, dz = p.z[i + 1] - az, L2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
          if (Math.hypot(ax + dx * t - x, az + dz * t - z) <= r) return true;
        }
      }
    return false;
  }

  /** Deck spans (flag bit 0 runs) as centre-line polylines with heights. */
  spans(): Span[] {
    const out: Span[] = [];
    for (const p of this.profiles) {
      let a = -1;
      for (let i = 0; i <= p.f.length; i++) {
        const on = i < p.f.length && (p.f[i] & 1) !== 0;
        if (on && a < 0) a = i;
        if (!on && a >= 0) {
          // on to two samples (4 m) onto the ground each side: it meets the profile on both banks and covers the
          // last terrain triangles there, which lean down into the gorge the deck crosses
          const i0 = Math.max(0, a - 2), i1 = Math.min(p.f.length - 1, i + 1);
          const pts: [number, number, number][] = [];
          for (let k = i0; k <= i1; k++) pts.push([p.x[k], p.z[k], p.h[k]]);
          if (pts.length >= 2) out.push({ name: p.way.name, kind: p.way.kind, width: Math.max(1.5, p.way.width), pts });
          a = -1;
        }
      }
    }
    return out;
  }

  /**
   * Pull the terrain grid to the network's profiles (see the file comment). `skip(x, z)`: leave this vertex alone
   * (under a bridge). Returns how many vertices moved and the largest move.
   */
  grade(T: Terrain, water: { ring: [number, number][] }[], skip: (x: number, z: number) => boolean) {
    const m = T.meta, cs = m.cellSize, N = m.cols * m.rows;
    const best = new Float32Array(N).fill(Infinity), target = new Float32Array(N), weight = new Float32Array(N), near = new Uint8Array(N);
    for (const p of this.profiles) {
      const w = p.way;
      if (w.tunnel || p.x.length < 2) continue;
      const hw = Math.max(0.8, w.width / 2), r1 = hw + FULL, r2 = r1 + BLEND, veh = VEHICLE.test(w.kind);
      for (let i = 0; i + 1 < p.x.length; i++) {
        if ((p.f[i] | p.f[i + 1]) & 31) continue; // a deck, a tunnel, no ground, a Cornell bridge: not ground to grade
        const ax = p.x[i], az = p.z[i], dx = p.x[i + 1] - ax, dz = p.z[i + 1] - az, L2 = dx * dx + dz * dz;
        if (L2 < 1e-6) continue;
        // a steep stretch (a trail down a gorge wall) yields a contested vertex to a gentler way: a 4 m vertex can
        // hold one of them, and the steep one is the one that notices least
        const steep = Math.min(2, 4 * Math.max(0, Math.abs(p.h[i + 1] - p.h[i]) / Math.sqrt(L2) - 0.15));
        const c0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - r2 - m.minX) / cs)), c1 = Math.min(m.cols - 1, Math.ceil((Math.max(ax, ax + dx) + r2 - m.minX) / cs));
        const q0 = Math.max(0, Math.floor((Math.min(az, az + dz) - r2 - m.minZ) / cs)), q1 = Math.min(m.rows - 1, Math.ceil((Math.max(az, az + dz) + r2 - m.minZ) / cs));
        for (let r = q0; r <= q1; r++) for (let c = c0; c <= c1; c++) {
          const x = m.minX + c * cs, z = m.minZ + r * cs;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
          // roads win over a footway / sidewalk at the same distance (the carriageway is what you feel)
          const e = Math.hypot(ax + dx * t - x, az + dz * t - z) - hw, d = e + (veh ? 0 : 0.5) + steep;
          if (e > r2 - hw) continue;
          const v = r * m.cols + c;
          if (d >= best[v]) continue;
          best[v] = d; target[v] = p.h[i] + (p.h[i + 1] - p.h[i]) * t; near[v] = (p.f[i] | p.f[i + 1]) & 32 ? 1 : 0;
          weight[v] = e <= FULL ? 1 : Math.max(0, 1 - (e - FULL) / BLEND);
        }
      }
    }
    // water and bridge footprints stay as surveyed
    const wb = water.map((q) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const [x, z] of q.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return { r: q.ring, x0, z0, x1, z1 }; });
    let moved = 0, most = 0, mostAt: [number, number] = [0, 0];
    for (let v = 0; v < N; v++) {
      const k = weight[v]; if (!(k > 0)) continue;
      const c = v % m.cols, r = (v - c) / m.cols, x = m.minX + c * cs, z = m.minZ + r * cs;
      // (water is left alone beyond 2.5 m of a way's edge: a creek walled in beside a road is the road's embankment
      // up to there, else the creek's vertices make the road's own triangles dip)
      if (skip(x, z) || (best[v] > 2.5 && wb.some((q) => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1 && pointInRing(x, z, q.r)))) continue;
      // more than MAXMOVE off: not this vertex's ground (a way over or under it the survey missed): leave it
      if (Math.abs(target[v] - T.data[v]) > MAXMOVE) continue;
      let d = (target[v] - T.data[v]) * k;
      // by a building: smoothing only (its doors and landings were built at the ground's level)
      if (near[v]) d = Math.max(-NEAR_BUILDING, Math.min(NEAR_BUILDING, d));
      if (Math.abs(d) < 1e-3) continue;
      T.data[v] += d; moved++;
      if (Math.abs(d) > most) { most = Math.abs(d); mostAt = [x, z]; }
    }
    return { moved, most, mostAt };
  }
}
