import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BuildingRecord } from "./types";
import type { Terrain } from "./terrain";
import { pointInRing } from "./buildings";

/**
 * Bridges built from their real footprints and LiDAR deck heights.
 * Every bridge gets a deck slab, fascia and railings along its long sides; the Fall Creek suspension
 * footbridge (fac 4409) also gets its towers, catenary main cables and hangers.
 *
 * Approaches: a Facilities footprint stops where the structure stops, but the terrain grid (4 m cells) rounds the
 * gorge rims off, so at most ends the ground just past the footprint is metres below the deck (Thurston Ave 4.7 m,
 * Sackett 10 m, the suspension bridge 1.1–1.5 m): you could not step on, and walking off the end dropped you into the
 * gorge; elsewhere the rim bends up steeper than a bike rides right at the deck's end. Each end therefore gets an
 * approach (see approach()): straight pieces from the deck to where it lands on rideable ground, never steeper than
 * 1:5 up or down (level when the rim comes up to the deck within a few metres; a climb may start a few metres inside
 * the footprint), with an abutment under it, railings while it stands proud of the ground, and the same walkable
 * floor (deckAt) as the span. An end that runs into a building (skybridges) stops at the wall. scripts/qa/bridges.cjs
 * walks, sprints and rides every bridge end to end and into its rails.
 */
const SUSPENSION = new Set(["4409"]);
const STONE = new Set(["4402", "4408", "4401"]); // stone-arch bridges: masonry parapets instead of rails
/**
 * Deck heights the LiDAR got wrong. 4406 (Olin Hall footbridge, deck_from_dsm): the DSM median is the tree canopy
 * over the ravine (19.3), 11 m above both rims (8.0–8.4 west, 6.4–6.6 east); the footbridge spans rim to rim.
 */
const DECK_FIX: Record<string, number> = { "4406": 8.2 };
/**
 * Approach slopes tried per end, gentlest first (|rise| / run); a slope is taken if it lands within REACH(s) metres.
 * 1:5 is the steepest: the bike stops at a rise of 0.2 m over its next ~0.8 m (bike/index.ts "Too high to ride up").
 */
const SLOPES = [0.02, 0.05, 0.1, 0.15, 0.2];
const REACH = (s: number) => 6 + 40 * s;
/**
 * Longest approach searched (m); how far an approach runs on into the ground past where it lands; how much higher a
 * hump of ground may be than the approach over it (a bump underfoot: kept tiny, a steep hump even 15 cm proud stops
 * the bike).
 */
const MAX_EXT = 26, BURY = 0.6, HUMP = 0.02;

interface Axis { cx: number; cz: number; ux: number; uz: number; vx: number; vz: number; len: number; wid: number }

function axisOf(ring: [number, number][]): Axis {
  let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x; cz += z; } cx /= ring.length; cz /= ring.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const [x, z] of ring) { const dx = x - cx, dz = z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of ring) { const u = (x - cx) * ux + (z - cz) * uz, v = (x - cx) * vx + (z - cz) * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
  return { cx: cx + ux * mu + vx * mv, cz: cz + uz * mu + vz * mv, ux, uz, vx, vz, len: u1 - u0, wid: v1 - v0 };
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rotY: number) {
  const g = new THREE.BoxGeometry(w, h, d); g.rotateY(rotY); g.translate(x, y, z); return g.toNonIndexed();
}
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg, 1, true);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(a.x, a.y, a.z);
  return g.toNonIndexed();
}

/** Walkable slab: top y at local -hx → y2 at +hx (level when equal). */
export interface DeckSlab { x: number; z: number; hx: number; hz: number; rot: number; y: number; y2: number }
export interface DeckRail { x: number; z: number; hx: number; hz: number; rot: number; y0: number; y1: number }
/** How one end of a bridge meets the world (QA readout). */
export interface DeckEnd {
  kind: "ground" | "building" | "none";
  /** Approach length past the footprint end (m), and how far inside the footprint it starts (a climb). */
  ext: number; inset: number;
  /** Slope of the approach's last piece, rise per metre outward (+ up, − down). */
  slope: number;
  /** Deck height above the ground just past the footprint end (the gap there was before). */
  drop: number;
  /** Where (m past the footprint end) the approach meets the ground in the middle of the width. */
  land: number;
  /** The approach as drawn and walked: (t past the footprint end, height) points, straight between. */
  profile: [number, number][];
}

/**
 * A bridge as drawn: the span's deck box (walkable top y, kept for QA / callers), every walkable slab (span plus the
 * approach slabs), and the railings / parapets along the long edges (span and approaches). r: bounding radius
 * around (x,z) of everything that collides.
 */
export interface BridgeDeck { x: number; z: number; hx: number; hz: number; rot: number; y: number; fac: string; name: string;
  r: number; slabs: DeckSlab[]; rails: DeckRail[]; ends: DeckEnd[] }

export class Bridges {
  group = new THREE.Group();
  decks: BridgeDeck[] = [];

  /** Deck top under (x,z) reachable from currentY (within `reach` above the feet), or -Infinity. */
  deckAt(x: number, z: number, currentY: number, reach = 1.3): number {
    let y = -Infinity;
    for (const d of this.decks) {
      if (Math.abs(x - d.x) > d.r || Math.abs(z - d.z) > d.r) continue;
      for (const s of d.slabs) {
        const co = Math.cos(s.rot), si = Math.sin(s.rot), rx = x - s.x, rz = z - s.z, lx = rx * co + rz * si;
        if (Math.abs(lx) > s.hx || Math.abs(-rx * si + rz * co) > s.hz) continue;
        const t = s.y + (s.y2 - s.y) * (lx + s.hx) / (2 * s.hx);
        if (t > y && t <= currentY + reach) y = t;
      }
    }
    return y;
  }
  private steel = new THREE.MeshStandardMaterial({ color: "#3b4146", roughness: 0.5, metalness: 0.65 });
  private deckMat = new THREE.MeshStandardMaterial({ color: "#8d8a83", roughness: 0.85 });
  private wood = new THREE.MeshStandardMaterial({ color: "#7b6550", roughness: 0.8 });
  private stone = new THREE.MeshStandardMaterial({ color: "#8a8173", roughness: 0.92 });

  private under: BuildingRecord[] = [];

  constructor(private terrain: Terrain) {}

  build(recs: BuildingRecord[]) {
    const steel: THREE.BufferGeometry[] = [], deck: THREE.BufferGeometry[] = [], wood: THREE.BufferGeometry[] = [], stone: THREE.BufferGeometry[] = [];
    // buildings a bridge end can run into (skybridges), and walkable roofs it can land on
    const solids = recs.filter((r) => r.kind !== "bridge" && r.ring.length >= 3);
    this.under = solids.filter((r) => r.kind === "underground");
    for (const r of recs) {
      if (r.kind !== "bridge" || r.deck === undefined || r.ring.length < 3) continue;
      const A = axisOf(r.ring); if (A.len < 3 || A.wid < 0.8) continue;
      const fac = r.fac ?? "", y = DECK_FIX[fac] ?? r.deck;
      const rot = -Math.atan2(A.uz, A.ux);
      const susp = SUSPENSION.has(fac), masonry = STONE.has(fac);
      const D: BridgeDeck = { x: A.cx, z: A.cz, hx: A.len / 2, hz: A.wid / 2, rot: Math.atan2(A.uz, A.ux), y, fac, name: r.name ?? fac,
        r: A.len / 2 + A.wid / 2 + 1, slabs: [], rails: [], ends: [] };
      this.decks.push(D);
      // how each end meets the world, then the span between the approaches (an approach that climbs to a rim may
      // start a few metres inside the footprint), then the approaches
      const ends = [-1, 1].map((end) => this.approach(A, y, end, solids, r));
      D.ends = ends;
      const half = A.len / 2, lo = susp ? wood : deck;
      // the span: deck slab + fascia, railings / parapets on both long edges
      this.segment(D, A, -half + ends[0].inset, y, half - ends[1].inset, y, true, masonry, lo, deck, steel, stone);
      for (const [k, end] of [-1, 1].entries()) {
        const E = ends[k], pts = E.profile;
        if (pts.length < 2) continue;
        const U = (t: number) => end * (half + t);
        // railings while the approach stands proud of the ground beside it (≥ 0.5 m); a piece of approach gets them
        // when any of it is proud
        const proud = (t: number, yy: number) => yy - Math.min(...[-1, 1].map((sd) => this.ground(A, U(t), sd * (A.wid / 2 - 0.1)))) >= 0.5;
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ta, ya] = pts[i], [tb, yb] = pts[i + 1];
          let railed = false;
          for (let t = ta; t <= tb + 1e-6 && !railed; t += 0.25) railed = proud(t, ya + ((yb - ya) * (t - ta)) / (tb - ta || 1));
          this.segment(D, A, U(ta), ya, U(tb), yb, railed, masonry, lo, deck, steel, stone);
          // abutment: masonry / concrete under the piece past the footprint, down to the lowest ground beneath it
          const t0 = Math.max(ta, 0);
          if (tb - t0 > 0.3) {
            let gmin = Infinity;
            for (let t = t0; t <= tb; t += 0.5) for (const sd of [-1, 0, 1]) gmin = Math.min(gmin, this.ground(A, U(t), sd * (A.wid / 2)));
            const top = Math.min(ya, yb) - 0.9;
            if (top - gmin > 0.2) {
              const h = Math.min(top - gmin + 0.5, 30), um = U((t0 + tb) / 2);
              (masonry ? stone : deck).push(box(tb - t0, h, A.wid + 0.3, A.cx + A.ux * um, top - h / 2, A.cz + A.uz * um, rot));
            }
          }
        }
        D.r = Math.max(D.r, half + Math.max(0, E.ext) + A.wid / 2 + 1);
      }
      if (susp) this.suspension(A, y, steel);
    }
    const add = (gs: THREE.BufferGeometry[], m: THREE.Material) => {
      if (!gs.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(gs), m); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh);
    };
    add(steel, this.steel); add(deck, this.deckMat); add(wood, this.wood); add(stone, this.stone);
  }

  /** Walkable ground at axis coords (u along, v across): terrain, or the roof of an underground block there. */
  private ground(A: Axis, u: number, v: number) {
    const x = A.cx + A.ux * u + A.vx * v, z = A.cz + A.uz * u + A.vz * v;
    let g = this.terrain.heightAt(x, z);
    for (const b of this.under) if (b.top > g && Math.abs(b.ring[0][0] - x) < 400 && pointInRing(x, z, b.ring)) g = b.top;
    return g;
  }

  /**
   * How the end `end` (±1 along the axis) of a deck at height y meets the world, as an approach profile: points
   * (t, height) with t the distance past the footprint end (negative = inside it).
   *   - A building in the way (skybridge): the deck runs 0.4 m on into its wall.
   *   - Ground already at the deck across the width, and no steeper than a bike rides just past it: nothing to add.
   *   - Else the profile is the slope-limited upper envelope of the ground along the centre line (less HUMP: a hump
   *     that little higher stays under it) from the deck, pinned to the ground at the nearest landing past which the
   *     ground is rideable (5 m of it no steeper than 1:5): it never falls or climbs faster than the slope s, so the floor under the feet is
   *     the approach, not a bank. A climb onto a rim may start up to IN metres inside the footprint (never a fall:
   *     the footprint's own floor is the deck). Gentlest s first (SLOPES, landing within REACH(s)), then any landing.
   *   - Past the landing it runs on at its last slope until the low edge of a cross-sloping approach is near the
   *     ground too, and on into the ground where there is ground to take it.
   */
  private approach(A: Axis, y: number, end: number, solids: BuildingRecord[], self: BuildingRecord): DeckEnd {
    const half = A.len / 2, at = (t: number) => { const u = end * (half + t); return [A.cx + A.ux * u, A.cz + A.uz * u]; };
    const [bx, bz] = at(0.6);
    for (const b of solids) {
      if (b === self || b.kind === "underground" || b.top < y + 2 || Math.abs(b.ring[0][0] - bx) > 400) continue;
      if (pointInRing(bx, bz, b.ring)) return { kind: "building", ext: 0.4, inset: 0, slope: 0, drop: 0, land: 0, profile: [[0, y], [0.4, y]] };
    }
    const IN = Math.min(10, A.len / 3), DT = 0.25, i0 = Math.round(IN / DT), N = i0 + Math.round((MAX_EXT + 6) / DT);
    // ground at t = (i - i0)·DT on the centre line (the line people walk and ride: what the approach must clear and
    // lands on; a cross-sloping bank buries the high edge, rails line the low one), and lowest across the whole width
    const Gc: number[] = [], Gmin: number[] = [], w = Math.max(0, A.wid / 2 - 0.3);
    for (let i = 0; i <= N; i++) {
      const u = end * (half + (i - i0) * DT), gv = (v: number) => this.ground(A, u, v), c = gv(0);
      Gc.push(c); Gmin.push(Math.min(gv(-w), gv(-w / 2), c, gv(w / 2), gv(w)));
    }
    const T = (i: number) => (i - i0) * DT, smax = SLOPES[SLOPES.length - 1];
    const drop = +(y - Gmin[i0]).toFixed(2);
    /** Rideable past i: over the next 5 m the centre line nowhere climbs or drops faster than 1:5 (per 0.75 m, what
     *  the bike looks ahead), give or take 3 cm. */
    const gentle = (i: number) => { for (let k = i; k + 3 <= Math.min(N, i + 20); k++) if (Math.abs(Gc[k + 3] - Gc[k]) > smax * 3 * DT + 0.03) return false; return true; };
    if (Gmin[i0] >= y - 0.05 && gentle(i0)) return { kind: "ground", ext: 0, inset: 0, slope: 0, drop, land: 0, profile: [] };
    // the floor the approach must stay on or above: the deck inside the footprint (or the ground where it is higher)
    const C = Gc.map((g, i) => (i <= i0 ? Math.max(y, g - HUMP) : g - HUMP));
    /** Profile landing at index j with slope limit s, or null (cannot get down to the ground by j, or needs a climb
     *  starting further inside than IN). */
    const profile = (j: number, s: number) => {
      const P = C.slice(0, j + 1); P[0] = y;
      for (let i = 1; i <= j; i++) P[i] = Math.max(P[i], P[i - 1] - s * DT);
      if (P[j] > Gc[j] + 0.02) return null;
      P[j] = Gc[j];
      for (let i = j - 1; i >= 0; i--) P[i] = Math.max(P[i], P[i + 1] - s * DT);
      return P[0] > y + 1e-3 ? null : P;
    };
    let best: { j: number; P: number[] } | null = null;
    const search = (s: number, reach: number, needGentle: boolean) => {
      for (let j = i0 + 1; j <= N - 20 && T(j) <= reach; j++) {
        if (needGentle && !gentle(j)) continue;
        const P = profile(j, s); if (P) return { j, P };
      }
      return null;
    };
    for (const s of SLOPES) if ((best = search(s + 1e-9, REACH(s), true))) break;
    best ??= search(smax, MAX_EXT, true) ?? search(smax, MAX_EXT, false);
    if (!best) return { kind: "none", ext: 0, inset: 0, slope: 0, drop, land: 0, profile: [] };
    const { j, P } = best;
    // from where it leaves the deck to the landing, simplified to straight pieces (≤ 2 cm off)
    let i1 = 0; while (i1 < i0 && P[i1 + 1] <= y + 1e-3) i1++;
    const keep = new Set([i1, j]);
    const dp = (a: number, b: number) => {
      let worst = -1, wi = -1;
      for (let i = a + 1; i < b; i++) { const e = Math.abs(P[i] - (P[a] + ((P[b] - P[a]) * (i - a)) / (b - a))); if (e > worst) { worst = e; wi = i; } }
      if (worst > 0.02) { keep.add(wi); dp(a, wi); dp(wi, b); }
    };
    dp(i1, j);
    const idx = [...keep].sort((p, q) => p - q), pts: [number, number][] = idx.map((i) => [T(i), P[i]]);
    // run on past the landing at the last slope: until the low edge is within a step of it, as long as the centre
    // line holds it up (never standing proud of it), then on into the ground where the ground is there to take it
    const [ta, ya] = pts[pts.length - 2], [tb, yb] = pts[pts.length - 1], k = (yb - ya) / (tb - ta), line = (i: number) => yb + k * (T(i) - tb);
    let e = j;
    while (e < Math.min(N - 3, j + 24) && Gmin[e] < line(e) - 0.3 && Gc[e + 1] >= line(e + 1) - 0.05) e++;
    const eb = Math.min(N, e + Math.round(BURY / DT)), last = Gc[eb] >= line(eb) - 0.05 ? eb : Math.min(N, e + 1);
    if (last > j) pts.push([T(last), line(last)]);
    return { kind: "ground", ext: T(last), inset: -T(i1), slope: k, drop, land: T(j), profile: pts };
  }

  /**
   * One straight piece of deck from (uA, yA) to (uB, yB) along the axis: slab + fascia (drawn), its walkable slab,
   * and (rails) railings / parapets on both long edges with their colliders.
   */
  private segment(D: BridgeDeck, A: Axis, uA: number, yA: number, uB: number, yB: number, rails: boolean, masonry: boolean,
    top: THREE.BufferGeometry[], fascia: THREE.BufferGeometry[], steel: THREE.BufferGeometry[], stone: THREE.BufferGeometry[]) {
    if (uB < uA) { [uA, uB] = [uB, uA]; [yA, yB] = [yB, yA]; }
    const run = uB - uA; if (run < 0.05) return;
    const um = (uA + uB) / 2, ym = (yA + yB) / 2, pitch = Math.atan2(yB - yA, run), L = Math.hypot(run, yB - yA), rot = -Math.atan2(A.uz, A.ux);
    const piece = (h: number, d: number, v: number, dy: number, len = L) => {
      const g = new THREE.BoxGeometry(len, h, d); g.translate(0, dy, v); g.rotateZ(pitch); g.rotateY(rot);
      g.translate(A.cx + A.ux * um, ym, A.cz + A.uz * um); return g.toNonIndexed();
    };
    top.push(piece(0.35, A.wid, 0, -0.175));
    fascia.push(piece(0.6, A.wid + 0.3, 0, -0.65));
    // walkable: 3 cm longer at each end (same slope) so pieces overlap and no seam between two is ever floorless
    const k = (yB - yA) / run, o = 0.03;
    D.slabs.push({ x: A.cx + A.ux * um, z: A.cz + A.uz * um, hx: run / 2 + o, hz: A.wid / 2, rot: D.rot, y: yA - k * o, y2: yB + k * o });
    if (!rails) return;
    for (const side of [-1, 1]) {
      const vo = side * (A.wid / 2 - 0.1), ox = A.vx * vo, oz = A.vz * vo;
      D.rails.push({ x: A.cx + A.ux * um + ox, z: A.cz + A.uz * um + oz, hx: run / 2, hz: masonry ? 0.225 : 0.05, rot: D.rot,
        y0: Math.min(yA, yB) - 0.2, y1: Math.max(yA, yB) + (masonry ? 1.05 : 1.1) });
      if (masonry) { stone.push(piece(1.05, 0.45, vo, 0.52)); continue; }
      steel.push(piece(0.06, 0.06, vo, 1.07));
      steel.push(piece(0.04, 0.04, vo, 0.55));
      const n = Math.max(2, Math.round(run / 2));
      for (let i = 0; i <= n; i++) {
        const t = uA + (run * i) / n, yy = yA + (yB - yA) * (i / n);
        steel.push(box(0.06, 1.1, 0.06, A.cx + A.ux * t + ox, yy + 0.55, A.cz + A.uz * t + oz, rot));
      }
    }
  }

  /** Towers at both ends, two main cables sagging between them, vertical hangers to the deck edges. */
  private suspension(A: Axis, y: number, out: THREE.BufferGeometry[]) {
    const towerH = 7.5, half = A.len / 2 - 0.6, sag = 4.6, w = A.wid / 2 + 0.25;
    const rot = -Math.atan2(A.uz, A.ux);
    const P = (t: number, side: number, h: number) => new THREE.Vector3(A.cx + A.ux * t + A.vx * side * w, h, A.cz + A.uz * t + A.vz * side * w);
    for (const end of [-1, 1]) {
      const t = end * half, gy = Math.min(this.terrain.heightAt(P(t, 0, 0).x, P(t, 0, 0).z), y);
      for (const side of [-1, 1]) {
        const p = P(t, side, 0);
        out.push(box(0.32, towerH + (y - gy), 0.32, p.x, (gy + y + towerH) / 2, p.z, rot));
      }
      const top = P(t, 0, y + towerH - 0.2);
      out.push(box(0.3, 0.3, A.wid + 0.9, top.x, top.y, top.z, rot)); // portal beam
      // back-stays down to the anchorage
      for (const side of [-1, 1]) {
        const a = P(t, side, y + towerH), b = P(t + end * 6, side, this.terrain.heightAt(P(t + end * 6, side, 0).x, P(t + end * 6, side, 0).z));
        out.push(rod(a, b, 0.05));
      }
    }
    const N = 40;
    for (const side of [-1, 1]) {
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i <= N; i++) {
        const s = i / N, t = -half + 2 * half * s;
        const h = y + towerH - sag * (1 - (2 * s - 1) ** 2); // parabolic sag ≈ catenary for this span
        const p = P(t, side, h);
        if (prev) out.push(rod(prev, p, 0.045));
        if (i > 0 && i < N && i % 2 === 0) out.push(rod(P(t, side, y + 1.1), p, 0.015, 4));
        prev = p;
      }
    }
  }
}
