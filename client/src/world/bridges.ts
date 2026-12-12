import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BuildingRecord } from "./types";
import type { Terrain } from "./terrain";
import { pointInRing } from "./buildings";
import type { Profile, Span } from "./paths";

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
 * 4401 (Sackett Bridge, deck_from_dsm, 17.2): the 1 m LiDAR bare earth is 16.4 at both abutments, where the Beebe
 * Lake shore paths meet the bridge level (16.0–17.1 along them); the DSM median over the footprint (17.2–17.7) is the
 * parapet tops and overhanging trees. The deck is at abutment level: 16.6.
 */
const DECK_FIX: Record<string, number> = { "4406": 8.2, "4401": 16.6 };
/**
 * Approach slopes tried per end, gentlest first (|rise| / run); a slope is taken if it lands within REACH(s) metres.
 * 1:5 is the steepest: the bike stops at a rise of 0.2 m over its next ~0.8 m (the old bike model's "Too high to ride up" rule).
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

/** A centre-line point of a deck: position, deck height, unit horizontal normal (left of travel). */
interface CP { x: number; z: number; y: number; vx: number; vz: number }
interface DeckStyle { top: "deck" | "wood"; rail: "steel" | "stone" | "parapet" }
interface Geos { steel: THREE.BufferGeometry[]; deck: THREE.BufferGeometry[]; wood: THREE.BufferGeometry[]; stone: THREE.BufferGeometry[] }

/**
 * A continuous strip along centre-line points: a band `width` wide whose centre is `off(i)` to the left of the line,
 * from height lo(i) to hi(i) — top, both sides, end caps (and the underside with `bottom`) — over the runs where
 * on[i] holds. Non-indexed, flat-shaded, with the uv attribute the merged boxes carry.
 */
function strip(out: THREE.BufferGeometry[], C: CP[], off: (i: number) => number, width: number, lo: (i: number) => number, hi: (i: number) => number, on: boolean[], bottom: boolean) {
  const P: number[] = [];
  const corner = (i: number, side: number, up: boolean): [number, number, number] => {
    const l = off(i) + (side * width) / 2;
    return [C[i].x + C[i].vx * l, up ? hi(i) : lo(i), C[i].z + C[i].vz * l];
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { P.push(...a, ...b, ...c, ...a, ...c, ...d); };
  let start = -1;
  for (let i = 0; i <= C.length; i++) {
    const run = i < C.length && on[i];
    if (run && start < 0) start = i;
    if (run || start < 0) continue;
    const end = i - 1;
    if (end > start) {
      for (let k = start; k < end; k++) {
        const a = [-1, 1].map((s) => [corner(k, s, false), corner(k, s, true)]), b = [-1, 1].map((s) => [corner(k + 1, s, false), corner(k + 1, s, true)]);
        quad(a[0][1], a[1][1], b[1][1], b[0][1]); // top
        quad(a[1][0], b[1][0], b[1][1], a[1][1]); // left side
        quad(a[0][0], a[0][1], b[0][1], b[0][0]); // right side
        if (bottom) quad(a[0][0], b[0][0], b[1][0], a[1][0]);
      }
      for (const k of [start, end]) quad(corner(k, -1, false), corner(k, 1, false), corner(k, 1, true), corner(k, -1, true)); // caps
    }
    start = -1;
  }
  if (!P.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2), 2));
  g.computeVertexNormals();
  out.push(g);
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
  private steel = new THREE.MeshStandardMaterial({ color: "#3b4146", roughness: 0.5, metalness: 0.65, side: THREE.DoubleSide });
  private deckMat = new THREE.MeshStandardMaterial({ color: "#8d8a83", roughness: 0.85, side: THREE.DoubleSide });
  private wood = new THREE.MeshStandardMaterial({ color: "#7b6550", roughness: 0.8, side: THREE.DoubleSide });
  private stone = new THREE.MeshStandardMaterial({ color: "#8a8173", roughness: 0.92, side: THREE.DoubleSide });

  private under: BuildingRecord[] = [];

  constructor(private terrain: Terrain) {}

  build(recs: BuildingRecord[], spans: Span[] = [], paths: Profile[] = []) {
    const G: Geos = { steel: [], deck: [], wood: [], stone: [] };
    // buildings a bridge end can run into (skybridges), and walkable roofs it can land on
    const solids = recs.filter((r) => r.kind !== "bridge" && r.ring.length >= 3);
    this.under = solids.filter((r) => r.kind === "underground");
    const cornell: { A: Axis; used: Set<Span> }[] = [];
    for (const r of recs) {
      if (r.kind !== "bridge" || r.deck === undefined || r.ring.length < 3) continue;
      const A = axisOf(r.ring); if (A.len < 3 || A.wid < 0.8) continue;
      const fac = r.fac ?? "", y0 = DECK_FIX[fac] ?? r.deck;
      const susp = SUSPENSION.has(fac), masonry = STONE.has(fac);
      const half = A.len / 2, hw = A.wid / 2;
      // the deck's height at each end: the surveyed road / path deck over this footprint (LiDAR deck returns: a
      // bridge that rises from one bank to the other is drawn that way), else the footprint's one LiDAR height
      const over = new Set<Span>();
      let yEnd = DECK_FIX[fac] !== undefined ? [y0, y0] : this.endHeights(A, y0, spans, over);
      // a deck height from the DSM (no deck returns: trees, cables and handrails in it) and no surveyed deck over
      // it: the paths that meet its ends know better
      if (DECK_FIX[fac] === undefined && r.flags?.includes("deck_from_dsm") && yEnd[0] === y0 && yEnd[1] === y0) yEnd = this.pathEnds(A, y0, paths);
      cornell.push({ A, used: over });
      const D: BridgeDeck = { x: A.cx, z: A.cz, hx: half, hz: hw, rot: Math.atan2(A.uz, A.ux), y: (yEnd[0] + yEnd[1]) / 2, fac, name: r.name ?? fac,
        r: half + hw + 1, slabs: [], rails: [], ends: [] };
      this.decks.push(D);
      // how each end meets the world (an approach that climbs to a rim may start a few metres inside the footprint)
      // (the deck inside the footprint rises from each end toward the other: kin per metre inward)
      const ends = [-1, 1].map((end, k) => this.approach(A, yEnd[k], end, solids, r, (yEnd[1 - k] - yEnd[k]) / A.len));
      D.ends = ends;
      const style: DeckStyle = { top: susp ? "wood" : "deck", rail: masonry ? "stone" : "steel" };
      const P = (u: number, y: number): CP => ({ x: A.cx + A.ux * u, z: A.cz + A.uz * u, y, vx: A.vx, vz: A.vz });
      // the span: deck, kerbs, the beam under it, railings / parapets the whole length
      const u0 = -half + ends[0].inset, u1 = half - ends[1].inset, n = Math.max(1, Math.ceil((u1 - u0) / 2));
      const span: CP[] = [];
      // (straight from where one approach leaves it to where the other does: each approach starts at its end's height)
      const k0 = (yEnd[1] - yEnd[0]) / A.len, ya = yEnd[0] + k0 * ends[0].inset, yb = yEnd[1] - k0 * ends[1].inset;
      for (let i = 0; i <= n; i++) { const t = i / n; span.push(P(u0 + (u1 - u0) * t, ya + (yb - ya) * t)); }
      const all = span.map(() => true);
      this.deck(D, G, span, hw, hw, style, [all, all], "beam");
      // the approaches: the same deck and railings (while it stands proud of the ground beside it), carried on
      // retaining walls whose foot follows the ground, so they die away into the bank
      for (const [k, end] of [-1, 1].entries()) {
        const pts = ends[k].profile;
        if (pts.length < 2) continue;
        const cps: CP[] = [];
        for (let i = 0; i + 1 < pts.length; i++) {
          const [ta, ya] = pts[i], [tb, yb] = pts[i + 1], m = Math.max(1, Math.ceil(tb - ta));
          for (let q = i ? 1 : 0; q <= m; q++) { const t = ta + ((tb - ta) * q) / m; cps.push(P(end * (half + t), ya + ((yb - ya) * q) / m)); }
        }
        if (end < 0) cps.reverse(); // always in +u order
        // railed on each side while the approach stands proud of the ground beside it on that side (the other side
        // stays open where a path leaves it at its own level)
        const side = (c: CP, sd: number) => Math.min(...[0.2, 1, 2].map((o) => this.terrain.heightAt(c.x + c.vx * sd * (hw + o), c.z + c.vz * sd * (hw + o))));
        const railed = [1, -1].map((sd) => {
          const r = cps.map((c) => c.y - side(c, sd) >= 0.5);
          // a rail runs on a metre past the last proud point, and a lone unrailed gap of a metre is railed through
          return r.map((v, i) => v || (r[i - 1] ?? false) || (r[i + 1] ?? false));
        }) as [boolean[], boolean[]];
        this.deck(D, G, cps, hw, hw, style, railed, "walls");
        D.r = Math.max(D.r, half + Math.max(0, ends[k].ext) + hw + 1);
      }
      if (susp) this.suspension(A, D.y, G.steel);
    }
    // decks on the road / path network the Cornell list lacks (road bridges, footbridges over creeks)
    this.networkDecks(G, spans, cornell);
    const add = (gs: THREE.BufferGeometry[], m: THREE.Material) => {
      if (!gs.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(gs), m); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh);
    };
    add(G.steel, this.steel); add(G.deck, this.deckMat); add(G.wood, this.wood); add(G.stone, this.stone);
  }

  /**
   * Deck heights at the two footprint ends from the surveyed deck spans lying over this footprint (median of their
   * samples within 4 m of each end), when both ends have some and they agree with the footprint's own LiDAR height
   * (within 2.5 m, mean within 1 m). The spans used are noted (they are this bridge, not another to build).
   */
  private endHeights(A: Axis, y0: number, spans: Span[], used: Set<Span>): [number, number] {
    const half = A.len / 2, near: number[][] = [[], []];
    for (const sp of spans) {
      let inside = 0;
      for (const [x, z, y] of sp.pts) {
        const u = (x - A.cx) * A.ux + (z - A.cz) * A.uz, v = (x - A.cx) * A.vx + (z - A.cz) * A.vz;
        if (Math.abs(u) > half + 1.5 || Math.abs(v) > A.wid / 2 + 1.5) continue;
        inside++;
        if (u < -half + 4) near[0].push(y); else if (u > half - 4) near[1].push(y);
      }
      if (inside >= Math.max(2, sp.pts.length * 0.3)) used.add(sp);
    }
    const med = (a: number[]) => { const b = [...a].sort((p, q) => p - q); return b[b.length >> 1]; };
    if (!near[0].length || !near[1].length) return [y0, y0];
    const a = med(near[0]), b = med(near[1]);
    return Math.abs(a - y0) < 2.5 && Math.abs(b - y0) < 2.5 && Math.abs((a + b) / 2 - y0) < 1 ? [a, b] : [y0, y0];
  }

  /**
   * Deck heights at the two footprint ends from the surveyed way that crosses the bridge (runs through the footprint
   * along the axis, end to end): its heights on the ground just past each end, when both are within 3.5 m of y0
   * (else y0 for both). The DSM over a footbridge in a wooded gorge reads the canopy and the handrails: Stone Arch
   * footbridge's −64.6 against the gorge trail meeting its ends 2–3 m lower, the suspension bridge's −3.4 against
   * the paths at −4.5 / −4.8.
   */
  private pathEnds(A: Axis, y0: number, paths: Profile[]): [number, number] {
    const half = A.len / 2;
    let best: [number, number] | null = null, bestIn = 0;
    for (const p of paths) {
      if (p.way.tunnel || Math.abs(p.x[0] - A.cx) > 800) continue;
      let inside = 0, lo: number | null = null, hi: number | null = null, dLo = Infinity, dHi = Infinity;
      for (let i = 0; i < p.x.length; i++) {
        const u = (p.x[i] - A.cx) * A.ux + (p.z[i] - A.cz) * A.uz, v = (p.x[i] - A.cx) * A.vx + (p.z[i] - A.cz) * A.vz;
        if (Math.abs(v) > A.wid / 2 + 1.5) continue;
        if (Math.abs(u) <= half) { inside++; continue; }
        // the first sample on the ground past each end (within 4 m of it)
        const d = Math.abs(u) - half;
        if (d > 4 || p.f[i] & 1) continue;
        if (u < 0 && d < dLo) { dLo = d; lo = p.h[i]; }
        if (u > 0 && d < dHi) { dHi = d; hi = p.h[i]; }
      }
      // crossing: samples (every 2 m) along most of the footprint, and ground past both ends
      if (lo === null || hi === null || inside * 2 < half || inside <= bestIn) continue;
      if (Math.abs(lo - y0) > 3.5 || Math.abs(hi - y0) > 3.5) continue;
      best = [lo, hi]; bestIn = inside;
    }
    return best ?? [y0, y0];
  }



  /**
   * Network decks: each surveyed span not over a Cornell footprint, a deck along its centre line at its surveyed
   * heights — roads with concrete parapets, paths with steel railings — on a beam. A footway span alongside a road
   * span (its sidewalk) widens the road deck on that side instead of getting a deck of its own.
   */
  private networkDecks(G: Geos, spans: Span[], cornell: { A: Axis; used: Set<Span> }[]) {
    const VEH = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|unknown)/;
    const free = spans.filter((sp) => !cornell.some((c) => c.used.has(sp)) && sp.pts.length >= 3);
    const roads = free.filter((sp) => VEH.test(sp.kind)), wide = new Map<Span, [number, number]>();
    for (const r of roads) wide.set(r, [r.width / 2, r.width / 2]);
    const lateral = (r: Span, x: number, z: number) => {
      let best = Infinity, sgn = 0;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const [ax, az] = r.pts[i], dx = r.pts[i + 1][0] - ax, dz = r.pts[i + 1][1] - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)), ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.hypot(ex, ez);
        if (d < best) { best = d; sgn = Math.sign(dx * ez - dz * ex) || 1; }
      }
      return best * sgn;
    };
    const own: Span[] = [];
    for (const sp of free) {
      if (VEH.test(sp.kind)) { own.push(sp); continue; }
      let host: Span | null = null, off = 0;
      for (const r of roads) {
        const ds = sp.pts.map(([x, z]) => lateral(r, x, z));
        if (ds.every((d) => Math.abs(d) < r.width / 2 + 4) && ds.every((d) => Math.sign(d) === Math.sign(ds[0]))) { host = r; off = ds.reduce((a, b) => a + b, 0) / ds.length; break; }
      }
      if (!host) { own.push(sp); continue; }
      const w = wide.get(host)!, k = off < 0 ? 0 : 1; // 0: right of travel, 1: left
      w[k] = Math.max(w[k], Math.abs(off) + sp.width / 2 + 0.2);
    }
    for (const sp of own) {
      const P = sp.pts, cps: CP[] = [];
      for (let i = 0; i < P.length; i++) {
        // mitred normal (left of travel) from the neighbouring segments
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
        let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
        cps.push({ x: P[i][0], z: P[i][1], y: P[i][2], vx: -tz, vz: tx });
      }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (const c of cps) { x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); z0 = Math.min(z0, c.z); z1 = Math.max(z1, c.z); }
      const [wr, wl] = wide.get(sp) ?? [sp.width / 2, sp.width / 2], hw = Math.max(wr, wl);
      const D: BridgeDeck = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: Math.hypot(x1 - x0, z1 - z0) / 2, hz: hw, rot: Math.atan2(cps[cps.length - 1].z - cps[0].z, cps[cps.length - 1].x - cps[0].x),
        y: cps.reduce((a, c) => a + c.y, 0) / cps.length, fac: "net", name: sp.name ?? sp.kind, r: Math.hypot(x1 - x0, z1 - z0) / 2 + hw + 2, slabs: [], rails: [], ends: [] };
      this.decks.push(D);
      const all = cps.map(() => true);
      this.deck(D, G, cps, wl, wr, { top: "deck", rail: VEH.test(sp.kind) ? "parapet" : "steel" }, [all, all], "beam");
    }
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
  private approach(A: Axis, y: number, end: number, solids: BuildingRecord[], self: BuildingRecord, kin = 0): DeckEnd {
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
    /** The span's deck at index i inside the footprint (t < 0): y at the end, rising kin per metre inward. */
    const deckIn = (i: number) => y - kin * Math.min(0, T(i));
    const drop = +(y - Gmin[i0]).toFixed(2);
    /** Rideable past i: over the next 5 m the centre line nowhere climbs or drops faster than 1:5 (per 0.75 m, what
     *  the bike looks ahead), give or take 3 cm. */
    const gentle = (i: number) => { for (let k = i; k + 3 <= Math.min(N, i + 20); k++) if (Math.abs(Gc[k + 3] - Gc[k]) > smax * 3 * DT + 0.03) return false; return true; };
    // the ground meets the deck at the end — all across, or on the centre line with the edges within a step — and
    // carries on as the path network does from there (a flight of steps up a bank is the path's, not a ramp to add)
    // (unless the ground inside the footprint comes up over the deck short of its end: a climb is wanted there)
    let insideLow = true; for (let i = 0; i < i0; i++) if (Gc[i] > deckIn(i) + 0.05) insideLow = false;
    if (insideLow && Gmin[i0] >= y - 0.05 && gentle(i0)) return { kind: "ground", ext: 0, inset: 0, slope: 0, drop, land: 0, profile: [] };
    const nearEnd = insideLow && Math.abs(Gc[i0] - y) <= 0.5 && Gmin[i0] >= y - 1.5;
    // the floor the approach must stay on or above: the deck inside the footprint (or the ground where it is higher)
    const C = Gc.map((g, i) => (i <= i0 ? Math.max(deckIn(i), g - HUMP) : g - HUMP));
    /** Profile landing at index j with slope limit s, or null (cannot get down to the ground by j, or needs a climb
     *  starting further inside than IN). */
    const profile = (j: number, s: number) => {
      const P = C.slice(0, j + 1); P[0] = deckIn(0);
      for (let i = 1; i <= j; i++) P[i] = Math.max(P[i], P[i - 1] - s * DT);
      if (P[j] > Gc[j] + 0.02) return null;
      P[j] = Gc[j];
      for (let i = j - 1; i >= 0; i--) P[i] = Math.max(P[i], P[i + 1] - s * DT);
      return P[0] > deckIn(0) + 1e-3 ? null : P;
    };
    let best: { j: number; P: number[] } | null = null;
    const search = (s: number, reach: number, needGentle: boolean) => {
      for (let j = i0 + 1; j <= N - 20 && T(j) <= reach; j++) {
        if (needGentle && !gentle(j)) continue;
        const P = profile(j, s); if (P) return { j, P };
      }
      return null;
    };
    // the ground is right there at the end, steep only beyond (a flight of steps up a bank: the path's, not a ramp
    // to add): at most a short piece to meet it
    if (nearEnd) {
      best = search(smax, 4, false);
      if (!best) return { kind: "ground", ext: 0, inset: 0, slope: 0, drop, land: 0, profile: [] };
    }
    if (!best) for (const s of SLOPES) if ((best = search(s + 1e-9, REACH(s), true))) break;
    best ??= search(smax, MAX_EXT, true) ?? search(smax, MAX_EXT, false);
    if (!best) return { kind: "none", ext: 0, inset: 0, slope: 0, drop, land: 0, profile: [] };
    const { j, P } = best;
    // from where it leaves the deck to the landing, simplified to straight pieces (≤ 2 cm off)
    let i1 = 0; while (i1 < i0 && P[i1 + 1] <= deckIn(i1 + 1) + 1e-3) i1++;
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
   * A deck along centre-line points (in order; vx, vz the unit normal to the left of travel): the slab with its edges
   * and underside, kerbs (or parapets), railings where `rails` says (per side: [left, right] of travel), and under it either a beam (spans) or retaining walls
   * down to the ground (approaches). All continuous strips — no boxes overlapping at the joints. Walkable slabs and
   * railing colliders go on D. hl / hr: half-widths to the left / right of the centre line.
   */
  private deck(D: BridgeDeck, G: Geos, C: CP[], hl: number, hr: number, st: DeckStyle, rails: [boolean[], boolean[]], under: "beam" | "walls") {
    if (C.length < 2) return;
    const top = st.top === "wood" ? G.wood : G.deck, wallG = st.rail === "stone" ? G.stone : G.deck;
    const all = C.map(() => true);
    // slab: from the right edge to the left, 0.35 deep
    strip(top, C, () => (hl - hr) / 2, hl + hr, (i) => C[i].y - 0.35, (i) => C[i].y, all, true);
    if (under === "beam") strip(G.deck, C, () => (hl - hr) / 2, hl + hr + 0.3, (i) => C[i].y - 0.95, (i) => C[i].y - 0.35, all, true);
    else for (const sd of [-1, 1]) {
      // retaining walls under each edge, their foot 0.4 m into the ground: where the ground comes up to the deck the
      // wall shrinks to nothing, into the bank
      const off = sd > 0 ? hl - 0.2 : -(hr - 0.2);
      const foot = (i: number) => Math.min(this.terrain.heightAt(C[i].x + C[i].vx * off, C[i].z + C[i].vz * off), C[i].y - 0.35) - 0.4;
      strip(wallG, C, () => off, 0.4, foot, (i) => C[i].y - 0.35, all, false);
    }
    const kerbH = st.rail === "stone" ? 0 : 0.12;
    for (const sd of [-1, 1]) {
      const edge = sd > 0 ? hl : -hr, railed = rails[sd > 0 ? 0 : 1];
      if (st.rail === "stone") {
        // masonry parapet with a coping, the whole length (railed or not: coping stones where it is not)
        strip(G.stone, C, () => edge - sd * 0.225, 0.45, (i) => C[i].y - 0.05, (i) => C[i].y + (railed[i] ? 1.05 : 0.12), all, false);
      } else {
        strip(G.deck, C, () => edge - sd * 0.15, 0.3, (i) => C[i].y - 0.05, (i) => C[i].y + kerbH, all, false); // kerb
        if (st.rail === "parapet") strip(G.deck, C, () => edge - sd * 0.15, 0.3, (i) => C[i].y + kerbH, (i) => C[i].y + 0.95, railed, false);
        else {
          const o = edge - sd * 0.1;
          strip(G.steel, C, () => o, 0.06, (i) => C[i].y + 1.04, (i) => C[i].y + 1.1, railed, false);
          strip(G.steel, C, () => o, 0.04, (i) => C[i].y + 0.53, (i) => C[i].y + 0.57, railed, false);
          // posts every ~2 m along the railed runs
          let acc = 2;
          for (let i = 0; i < C.length; i++) {
            if (i) acc += Math.hypot(C[i].x - C[i - 1].x, C[i].z - C[i - 1].z);
            if (!railed[i] || (acc < 1.9 && i < C.length - 1 && railed[i + 1])) continue;
            acc = 0;
            const c = C[i];
            G.steel.push(box(0.06, 1.1 - kerbH, 0.06, c.x + c.vx * o, c.y + kerbH + (1.1 - kerbH) / 2, c.z + c.vz * o, -Math.atan2(-c.vx, c.vz)));
          }
        }
      }
    }
    // walkable slabs and railing colliders, one per piece between centre-line points
    const railH = st.rail === "stone" ? 1.05 : st.rail === "parapet" ? 0.95 : 1.1, railT = st.rail === "stone" ? 0.225 : st.rail === "parapet" ? 0.15 : 0.05;
    for (let i = 0; i + 1 < C.length; i++) {
      const a = C[i], b = C[i + 1], dx = b.x - a.x, dz = b.z - a.z, run = Math.hypot(dx, dz);
      if (run < 0.02) continue;
      const rot = Math.atan2(dz, dx), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, k = (b.y - a.y) / run, o = 0.03;
      // centred between the edges; walkable 3 cm longer at each end so pieces overlap (no floorless seam)
      const nx = -Math.sin(rot), nz = Math.cos(rot), c = (hl - hr) / 2;
      D.slabs.push({ x: mx + nx * c, z: mz + nz * c, hx: run / 2 + o, hz: (hl + hr) / 2, rot, y: a.y - k * o, y2: b.y + k * o });
      for (const sd of [-1, 1]) {
        const railed = rails[sd > 0 ? 0 : 1];
        if (!(railed[i] && railed[i + 1])) continue;
        const off = (sd > 0 ? hl : -hr) - sd * (st.rail === "steel" ? 0.1 : railT);
        D.rails.push({ x: mx + nx * off, z: mz + nz * off, hx: run / 2 + 0.02, hz: railT, rot, y0: Math.min(a.y, b.y) - 0.2, y1: Math.max(a.y, b.y) + railH });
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
