import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { Avatar } from "../../avatar";
import { coach, flash, pop, qa } from "../fx";
import { makeStage, isSnowy } from "./slope_sprint/common";

/**
 * CAMPUS TOUR GUIDE — on the real campus (ctx.world): walk BACKWARDS in front of a tour group along a real route,
 * reach each stop, and answer the group's question about it. Every run picks a new route: 4 stops from a pool of
 * real landmarks within ~260 m of the start marker, ordered as the shortest loop, never the previous run's route
 * (localStorage `gt_tour_last`). Questions are generated from client/public/campus/places.json (fact-checked:
 * docs/FACTCHECK.md): what is in it today, where on campus it is, the decade it opened ("who designed it" only for I. M. Pei / Richard Meier). The time limit scales with the
 * route's length. Walking too fast loses the group. Score ≤ 1000 (server: tour_guide).
 * Solid like the free-roam walk: the guide and the group are resolved against the campus's own collision every substep
 * (buildings, trunks, benches, lamp posts, signs, statue plinths, bridge rails: ctx.world.collide, world.ts); without
 * a campus that offers one (dev harness) the stand-in stage of slope_sprint/common.ts draws the real footprints and
 * trunks and collides against exactly those. The group are bodies too: walking into them nudges you (and them) aside.
 */
export interface Stop { fac: string; name: string; x: number; z: number }
/** The Tour Guide marker (east side of the Arts Quad, by Goldwin Smith). */
export const START = { x: 15, z: -205 };
/**
 * Route pool (game coords): every building here is in docs/FACTCHECK.md's checked table. Each stop point is ~5 m
 * outside the building's footprint (client/public/campus/buildings.json), on the side that keeps the most straight
 * walks to the other stops clear of other footprints. Generated offline (see CLEAR).
 */
export const POOL: Stop[] = [
  { fac: "2013", name: "Goldwin Smith Hall", x: 29.3, z: -205.2 },
  { fac: "2013A", name: "Klarman Hall", x: 94.5, z: -286.1 },
  { fac: "2047", name: "Olin Library", x: 27.7, z: -116.5 },
  { fac: "2001", name: "Morrill Hall", x: -91.6, z: -172.3 },
  { fac: "2011", name: "Stimson Hall", x: 69.9, z: -67.8 },
  { fac: "2003", name: "McGraw Hall", x: -93.6, z: -263.6 },
  { fac: "2008", name: "Lincoln Hall", x: 20.6, z: -373.6 },
  { fac: "2014", name: "Rockefeller Hall", x: 155.5, z: -208.6 },
  { fac: "2010T", name: "McGraw Tower", x: -76.1, z: -66.2 },
  { fac: "2010", name: "Uris Library", x: -127.4, z: -57.7 },
  { fac: "2006", name: "Andrew Dickson White House", x: 157.3, z: -133.3 },
  { fac: "2005", name: "Sage Chapel", x: -67.1, z: -23.3 },
  { fac: "2026", name: "Day Hall", x: 38.5, z: 10.8 },
  { fac: "2002", name: "White Hall", x: -95.6, z: -343.2 },
  { fac: "2076", name: "Physical Sciences Building", x: 156.1, z: -295.7 },
  { fac: "2087", name: "Uris Hall", x: 129.4, z: -52.7 },
  { fac: "2004", name: "Sibley Hall", x: -46, z: -421.8 },
  { fac: "2040", name: "Big Red Barn", x: 235.7, z: -150 },
  { fac: "2082", name: "Clark Hall", x: 210.3, z: -277.3 },
  { fac: "2019", name: "Baker Laboratory", x: 152.8, z: -391.8 },
  { fac: "3802", name: "Milstein Hall", x: 66.9, z: -426.7 },
  { fac: "2009", name: "Barnes Hall", x: -44.2, z: 53.3 },
  { fac: "2017", name: "Rand Hall", x: 119.8, z: -456.8 },
  { fac: "2020", name: "Willard Straight Hall", x: -118.8, z: 11.3 },
  { fac: "2086", name: "Herbert F. Johnson Museum of Art", x: -189.9, z: -408 },
  { fac: "2007", name: "Olive Tjaden Hall", x: -95.1, z: -423.4 },
];
/** Pairs of stops ("i-j", indices into POOL, i < j; "s-i" from START) whose straight walk crosses no other footprint. */
const CLEAR = new Set<string>([
  "s-0 0-1 0-2 0-3 0-4 0-5 0-6 0-9 0-10 0-13 0-15 0-16 0-25 1-4 1-6 1-7 1-10 1-13 1-14 1-15 1-18 1-19 1-20 1-22",
  "s-2 2-3 2-4 2-5 2-6 2-7 2-8 2-9 2-10 2-11 2-12 2-13 2-16 2-21 2-23 2-25 s-3 3-5 3-6 3-8 3-9 3-10 3-11 3-13",
  "3-16 3-24 3-25 s-4 4-5 4-7 4-8 4-9 4-10 4-11 4-12 4-13 4-14 4-15 4-19 s-5 5-6 5-8 5-11 5-13 5-16 5-20 5-24",
  "5-25 s-6 6-7 6-9 6-13 6-14 6-16 6-19 6-20 6-22 6-24 6-25 7-10 7-12 7-14 7-15 7-17 7-18 7-19 7-20 7-22 8-9",
  "8-11 8-13 8-15 8-16 8-21 8-23 8-25 s-9 9-11 9-15 9-21 9-23 9-24 10-12 10-14 10-15 10-17 10-19 10-20 10-22",
  "11-12 11-13 11-16 11-21 11-23 11-25 s-12 12-15 12-17 12-21 12-23 s-13 13-14 13-16 13-18 13-20 13-22 13-24",
  "13-25 14-15 14-18 14-19 14-20 14-22 15-17 15-19 15-20 15-22 15-24 s-16 16-19 16-20 16-24 16-25 19-20 19-22",
  "19-24 19-25 20-22 20-24 21-23 s-24 24-25 s-25",
].join(" ").split(" "));
const WALK = 4.6; // m/s, the guide's walking speed
const BODY = 0.32, GUEST = 0.3, SUB = 0.15; // body radii (player.ts RADIUS) and the collision substep (< any radius)
/** Every route stop + START with a margin: the stand-in stage's extent when there is no campus world. */
const AREA = { x0: -235, z0: -495, x1: 285, z1: 95 };
const LAST_KEY = "gt_tour_last";
const QA = import.meta.env.MODE !== "production"; // window.__tourQA (scripts/qa/tour_solid.cjs)
export interface Route { stops: Stop[]; walk: number }
let ROUTES: { s: number[]; walk: number }[] | null = null;
/** Every valid 4-stop route: the shortest loop START → a → b → c → d → START over the 24 orders, with every walked leg
 *  clear of buildings, 40–260 m long, and 350–900 m of walking in all. */
function allRoutes() {
  if (ROUTES) return ROUTES;
  const n = POOL.length, P = (i: number) => (i < 0 ? START : POOL[i]);
  const d = (a: number, b: number) => Math.hypot(P(a).x - P(b).x, P(a).z - P(b).z);
  const clear = (a: number, b: number) => CLEAR.has(a < 0 ? `s-${b}` : b < 0 ? `s-${a}` : a < b ? `${a}-${b}` : `${b}-${a}`);
  const perms: number[][] = []; const perm = (arr: number[], k = 0) => { if (k === arr.length) { perms.push(arr.slice()); return; } for (let i = k; i < arr.length; i++) { [arr[k], arr[i]] = [arr[i], arr[k]]; perm(arr, k + 1); [arr[k], arr[i]] = [arr[i], arr[k]]; } }; perm([0, 1, 2, 3]);
  const out: { s: number[]; walk: number }[] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let e = c + 1; e < n; e++) {
    const q = [a, b, c, e]; let best: number[] | null = null, bl = Infinity;
    for (const p of perms) { const s = p.map((i) => q[i]); const loop = d(-1, s[0]) + d(s[0], s[1]) + d(s[1], s[2]) + d(s[2], s[3]) + d(s[3], -1); if (loop < bl) { bl = loop; best = s; } }
    const s = best!, seq = [-1, ...s]; let walk = 0, ok = true;
    for (let i = 0; i < 4 && ok; i++) { const L = d(seq[i], seq[i + 1]); walk += L; ok = L >= 40 && L <= 260 && clear(seq[i], seq[i + 1]); }
    if (ok && walk >= 350 && walk <= 900) out.push({ s, walk });
  }
  return (ROUTES = out);
}
/** Pick this run's route: shares at most one stop with the previous route (else just differs from it). */
export function planRoute(rand: () => number, prev: string[] = []): Route {
  const all = allRoutes(), was = new Set(prev), key = (r: { s: number[] }) => r.s.map((i) => POOL[i].fac).sort().join(",");
  const prevKey = [...was].sort().join(",");
  let pool = all.filter((r) => r.s.filter((i) => was.has(POOL[i].fac)).length <= 1);
  if (!pool.length) pool = all.filter((r) => key(r) !== prevKey);
  if (!pool.length) pool = all;
  const r = pool[Math.floor(rand() * pool.length)];
  return { stops: r.s.map((i) => POOL[i]), walk: r.walk };
}
const lastRoute = (): string[] => { try { const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const saveRoute = (r: Route) => { try { localStorage.setItem(LAST_KEY, JSON.stringify(r.stops.map((s) => s.fac))); } catch { /* private mode */ } };
/** Time limit (s) for a route: a relaxed walk (1.6× the straight walking time) + time at the 4 stops + slack. */
export const timeLimit = (walk: number) => Math.round(60 + (walk / WALK) * 1.6 + 4 * 10);

// ───────────────────────── a way round the buildings ─────────────────────────
type Ring = [number, number][];
const segSeg = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) => {
  const pt = (px: number, pz: number, x0: number, z0: number, x1: number, z1: number) => { const ex = x1 - x0, ez = z1 - z0, l = ex * ex + ez * ez, t = l ? Math.max(0, Math.min(1, ((px - x0) * ex + (pz - z0) * ez) / l)) : 0; return Math.hypot(px - x0 - t * ex, pz - z0 - t * ez); };
  const o = (px: number, pz: number, qx: number, qz: number, rx: number, rz: number) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  if (o(ax, az, bx, bz, cx, cz) * o(ax, az, bx, bz, dx, dz) < 0 && o(cx, cz, dx, dz, ax, az) * o(cx, cz, dx, dz, bx, bz) < 0) return 0;
  return Math.min(pt(ax, az, cx, cz, dx, dz), pt(bx, bz, cx, cz, dx, dz), pt(cx, cz, ax, az, bx, bz), pt(dx, dz, ax, az, bx, bz));
};
const inRing = (r: Ring, x: number, z: number) => { let s = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, zi] = r[i], [xj, zj] = r[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s; } return s; };
/**
 * Walking paths round building footprints (client/public/campus/buildings.json, as drawn and as solid). Some route legs
 * aim straight through the next stop's own building (its stop is on the far side) or clip a wing on the way: the
 * guide's walk follows the shortest way round them (a visibility graph over the footprints' corners, pushed out
 * 2.4 m, walks kept 1.1 m off the walls: porches, steps and buttresses stand out of the footprint), string-pulled as you go, so W still means "toward the beacon" and the time limits stay fair.
 */
export class FootNav {
  private fp: { ring: Ring; x0: number; x1: number; z0: number; z1: number }[] = [];
  constructor(rings: Ring[]) {
    for (const ring of rings) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
      this.fp.push({ ring, x0, x1, z0, z1 });
    }
  }
  /** Is the straight walk a → b at least m from every footprint? */
  clear(ax: number, az: number, bx: number, bz: number, m = 1.1): boolean {
    const lx = Math.min(ax, bx) - m, hx = Math.max(ax, bx) + m, lz = Math.min(az, bz) - m, hz = Math.max(az, bz) + m;
    for (const f of this.fp) {
      if (f.x1 < lx || f.x0 > hx || f.z1 < lz || f.z0 > hz) continue;
      if (inRing(f.ring, ax, az) || inRing(f.ring, bx, bz)) return false;
      const r = f.ring;
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (segSeg(ax, az, bx, bz, r[j][0], r[j][1], r[i][0], r[i][1]) < m) return false;
    }
    return true;
  }
  /** Shortest way a → b round the footprints: the corners to walk via, then b. */
  path(ax: number, az: number, bx: number, bz: number): [number, number][] {
    if (this.clear(ax, az, bx, bz)) return [[bx, bz]];
    const pad = 60, lx = Math.min(ax, bx) - pad, hx = Math.max(ax, bx) + pad, lz = Math.min(az, bz) - pad, hz = Math.max(az, bz) + pad;
    const nodes: [number, number][] = [[ax, az], [bx, bz]];
    for (const f of this.fp) {
      if (f.x1 < lx || f.x0 > hx || f.z1 < lz || f.z0 > hz) continue;
      const r = f.ring, n = r.length;
      for (let i = 0; i < n; i++) {
        const p = r[(i + n - 1) % n], c = r[i], q = r[(i + 1) % n];
        const nrm = (x0: number, z0: number, x1: number, z1: number) => { const l = Math.hypot(x1 - x0, z1 - z0) || 1; let nx = (z1 - z0) / l, nz = -(x1 - x0) / l; const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2; if (inRing(r, mx + nx * 0.05, mz + nz * 0.05)) { nx = -nx; nz = -nz; } return [nx, nz]; };
        const [n1x, n1z] = nrm(p[0], p[1], c[0], c[1]), [n2x, n2z] = nrm(c[0], c[1], q[0], q[1]);
        let ox = n1x + n2x, oz = n1z + n2z; const ol = Math.hypot(ox, oz); if (ol < 0.3) continue; ox /= ol; oz /= ol;
        const x = c[0] + ox * 2.4, z = c[1] + oz * 2.4;
        if (this.clear(x, z, x, z, 1.5)) nodes.push([x, z]);
      }
    }
    // A* on the visibility graph (edges tested only from the corners it expands)
    const N = nodes.length, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    dist[0] = 0;
    for (;;) {
      const f = (i: number) => dist[i] + Math.hypot(nodes[i][0] - bx, nodes[i][1] - bz);
      let u = -1; for (let i = 0; i < N; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || f(i) < f(u))) u = i;
      if (u < 0 || u === 1) break;
      done[u] = 1;
      for (let v = 0; v < N; v++) {
        if (done[v]) continue;
        const d = dist[u] + Math.hypot(nodes[v][0] - nodes[u][0], nodes[v][1] - nodes[u][1]);
        if (d < dist[v] && this.clear(nodes[u][0], nodes[u][1], nodes[v][0], nodes[v][1])) { dist[v] = d; prev[v] = u; }
      }
    }
    if (prev[1] < 0) return [[bx, bz]]; // no way found: straight (the slide and the edge-follow do what they can)
    const out: [number, number][] = []; for (let v = 1; v > 0; v = prev[v]) out.unshift(nodes[v]);
    return out;
  }
}
let navP: Promise<FootNav> | null = null;
const loadNav = () => (navP ??= fetch("/campus/buildings.json").then((r) => r.json())
  .then((j: { buildings: { ring: Ring; h: number; kind: string; deck?: number }[] }) => new FootNav(j.buildings.filter((b) => b.deck === undefined && b.kind !== "underground" && b.h >= 2).map((b) => b.ring)))
  .catch(() => new FootNav([])));

// ───────────────────────── questions from places.json ─────────────────────────
interface Place { name: string; built?: number | null; architect?: string | null; use?: string | null; zone?: string | null; sources?: string[] }
/** "Who designed it?" only for the household-name architects; for everything else the visitors ask what's inside,
 *  where it is or when it opened (players: "nobody knows these"). */
const FAMOUS_ARCHITECT = /\bI\.? ?M\.? Pei\b|\bRichard Meier\b/i;
// the quads and the athletic fields are all part of Central Campus: never a wrong answer that overlaps the right one
const QUADS = new Set(["Arts Quad", "Ag Quad", "Engineering Quad"]);
const ZONES = new Set(["North Campus", "West Campus", "Central Campus", "Arts Quad", "Ag Quad", "Engineering Quad", "Collegetown", "Athletics"]); // the parts of campus a visitor would know
const overlaps = (a: string, b: string) => (a === "Central Campus" && (QUADS.has(b) || b === "Athletics")) || (b === "Central Campus" && (QUADS.has(a) || a === "Athletics"));
export interface Question { q: string; options: string[]; answer: number; source: string }
const STOPW = new Set(["and", "the", "of", "for", "with", "other", "new", "york", "state", "architect", "architects", "partners", "associates", "addition", "later", "additions"]);
const words = (t: string) => new Set(t.toLowerCase().replace(/&/g, " ").split(/[^a-zà-ÿ]+/).filter((w) => w.length > 2 && !STOPW.has(w)).map((w) => w.replace(/s$/, "")));
const shares = (a: string, b: string) => { const A = words(a); for (const w of words(b)) if (A.has(w)) return true; return false; };
function shuffle<T>(a: T[], rand: () => number) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function mc(q: string, right: string, wrong: string[], src: string, rand: () => number): Question | null {
  if (wrong.length < 3) return null;
  const opts = shuffle([right, ...shuffle(wrong.slice(), rand).slice(0, 3)], rand);
  return { q, options: opts, answer: opts.indexOf(right), source: src };
}
/**
 * One question about `fac`, of a kind not used yet on this tour where possible. Distractors come from the other
 * pool buildings and never share a meaningful word with the right answer (two "… Library" uses, two firms with
 * the same partner), so exactly one option is true for this building.
 */
export function questionFor(fac: string, places: Record<string, Place>, rand: () => number, used: Set<string>): Question | null {
  const p = places[fac]; if (!p) return null;
  const others = POOL.map((s) => places[s.fac]).filter((o): o is Place => !!o && o !== p);
  const src = `places.json ${fac}${p.sources?.[0] ? ` · ${p.sources[0]}` : ""}`;
  const make: Record<string, () => Question | null> = {
    architect: () => {
      const a = p.architect; if (!a || !FAMOUS_ARCHITECT.test(a)) return null;
      const wrong = [...new Set(others.map((o) => o.architect).filter((x): x is string => !!x && !/^cornell university$/i.test(x) && !shares(x, a)))];
      return mc(`Who designed ${p.name}?`, a, wrong, src, rand);
    },
    zone: () => {
      const z = p.zone; if (!z || !ZONES.has(z)) return null;
      const wrong = [...ZONES].filter((x) => x !== z && !overlaps(x, z));
      return mc(`Which part of campus is ${p.name} in?`, z, wrong, src, rand);
    },
    decade: () => {
      if (!p.built) return null;
      const dec = Math.floor(p.built / 10) * 10, wrong: string[] = [];
      for (let k = 2; k <= 15; k++) for (const sg of [-1, 1]) { const d = dec + sg * k * 10; if (d >= 1860 && d <= 2020) wrong.push(`${d}s`); }
      return mc(`In which decade did ${p.name} open?`, `${dec}s`, shuffle(wrong, rand).slice(0, 6), src, rand);
    },
    use: () => {
      const u = p.use; if (!u) return null;
      const wrong = [...new Set(others.map((o) => o.use).filter((x): x is string => !!x && !shares(x, u)))];
      return mc(`What will you find in ${p.name} today?`, u, wrong, src, rand);
    },
  };
  const kinds = shuffle(Object.keys(make), rand).sort((a, b) => Number(used.has(a)) - Number(used.has(b)));
  for (const k of kinds) { const q = make[k](); if (q) { used.add(k); return q; } }
  return null;
}

const tourGuide: Activity = {
  key: "tour_guide",
  title: "Campus Tour Guide",
  kicker: "ARTS QUAD · STUDENT JOB",
  headline: "Walk Backwards. Know Everything. Don't Trip.",
  dek: "Lead a group of visiting families on a real route across campus, a different one every time. Every question they ask has a sourced answer.",
  goal: "Lead the group to all 4 stops (follow the gold beacon) and answer at least 3 visitors' questions right.",
  controls: [{ key: "W / ↑ / stick up", does: "Walk (backwards!) toward the next stop" }, { key: "A D / ← → / stick", does: "Step sideways" }, { key: "1–4 / tap", does: "Answer a visitor's question" }],
  venue: { marker: { x: 15, z: -205, label: "Tour Guide" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 30000,
  maxScore: 1000,

  async start(ctx: ActivityContext): Promise<ActivityRun> {
    // the real campus when it can collide, else a stand-in of the real footprints + trunks that is solid where drawn
    const stage = await makeStage(ctx, AREA, { snow: isSnowy(ctx.look), roads: true, solid: true });
    const scene = stage.scene;
    const h = (x: number, z: number) => stage.floorAt(x, z, 999);
    const guard = stage.own ? null : ctx.world?.edgeGuard;
    /** Walk a body by (mx, mz): substeps, each pushed out of everything solid, feet on the floor (steps up ≤ 0.5 m). */
    const walk = (p: THREE.Vector3, mx: number, mz: number, r: number) => {
      const n = Math.max(1, Math.ceil(Math.hypot(mx, mz) / SUB));
      for (let i = 0; i < n; i++) {
        const px = p.x, pz = p.z, py = p.y; p.x += mx / n; p.z += mz / n; stage.collide(p, r);
        guard?.(px, pz, py, p); // gorge walls and water hold you back like a railing (world.ts edgeGuard)
        p.y = stage.floorAt(p.x, p.z, p.y + 0.5);
      }
    };
    const [places, nav] = await Promise.all([fetch("/campus/places.json").then((r) => r.json() as Promise<Record<string, Place>>).catch(() => ({} as Record<string, Place>)), loadNav()]);
    /** Where to walk now on the way to (bx, bz): the next corner of the way round, string-pulled from where you are. */
    let way: [number, number][] = [], wayTo = "", wayT = 0;
    const aim = (bx: number, bz: number, dt: number): [number, number] => {
      const key = `${bx},${bz}`;
      if (key !== wayTo || (wayT += dt) > 2 && !nav.clear(pos.x, pos.z, way[0][0], way[0][1])) { way = nav.path(pos.x, pos.z, bx, bz); wayTo = key; wayT = 0; }
      while (way.length > 1 && (Math.hypot(way[0][0] - pos.x, way[0][1] - pos.z) < 1.2 || nav.clear(pos.x, pos.z, way[1][0], way[1][1]))) way.shift();
      return way[0];
    };
    const route = planRoute(ctx.rand, lastRoute()); saveRoute(route);
    const STOPS = route.stops, LIMIT = timeLimit(route.walk), usedKinds = new Set<string>();
    const added: THREE.Object3D[] = [];
    const me = new Avatar({ hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 2, goose: false, jersey: 0 }, "Guide");
    scene.add(me.root); added.push(me.root);
    const group = Array.from({ length: 6 }, (_, i) => {
      const a = new Avatar({ hoodie: ["#2f6db3", "#d9d2c3", "#3e6b4f", "#c9772b", "#6b4fa0", "#3a3a3a"][i], pants: "#6d6a63", skin: ["#f1c9a5", "#c68c5e", "#e0ac69", "#7a4b2a", "#f1c9a5", "#a56b43"][i], hat: i % 3 === 0 ? 2 : 0, goose: i === 4, jersey: 0 });
      scene.add(a.root); added.push(a.root); return { a, off: new THREE.Vector2((i % 3) - 1, 1.6 + Math.floor(i / 3) * 1.2) };
    });
    // stop markers: soft rings + a tall light beacon on the NEXT stop
    const stopRings = STOPS.map((s) => { const r = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.8, 40), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.8, side: THREE.DoubleSide })); r.rotation.x = -Math.PI / 2; r.position.set(s.x, h(s.x, s.z) + 0.08, s.z); scene.add(r); added.push(r); return r; });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(beacon); added.push(beacon);
    const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.2, 4000);
    /**
     * The guide's move, sliding along whatever it meets. The walk is auto-aimed at the stop, so pressing on would hold
     * you dead against a trunk or post on the line, in the inside corner of a wing or porch, or against the next stop's
     * own building when its stop is on the far side. When the straight move is mostly blocked, follow that obstacle's
     * edge (always keeping it on the same hand, hugging it) until the way to the stop is free again from a point closer
     * than where you met it — the classic way round an obstacle, which can't circle back to where it started.
     */
    const tryP = new THREE.Vector3();
    let hand = 0, turn = 0, hitD = 0, handT = 0; // following: which hand (±1, 0 = not), heading off the stop's (rad), distance when met, time
    const step = (mx: number, mz: number, dt: number, dist: number) => {
      const want = Math.hypot(mx, mz), x0 = pos.x, z0 = pos.z, y0 = pos.y;
      if (want < 1e-4) { walk(pos, mx, mz, BODY); return; }
      const go = (a: number, k = 0.6) => {
        const c = Math.cos(a), s = Math.sin(a), ux = mx * c - mz * s, uz = mx * s + mz * c;
        tryP.set(x0, y0, z0); walk(tryP, ux, uz, BODY);
        return ((tryP.x - x0) * ux + (tryP.z - z0) * uz) / want > k * want;
      };
      if (hand && (handT += dt) > 6) hand = 0; // trunks, posts, a porch take seconds to get round: past that, start over
      if (!hand) {
        if (go(0, 0.25)) { pos.copy(tryP); return; } // free, or sliding along it, or closing the last bit to touch it
        // still getting somewhere straight on (the last few cm up to a post, a steep slide along a wall): take it, so the
        // guide meets the surface it can see before going round (it used to turn away 0.4–1.1 m short: tour_solid probes)
        if (((tryP.x - x0) * mx + (tryP.z - z0) * mz) / want > 0.01) { pos.copy(tryP); return; }
        for (const a of [0.3, 0.6, 0.9, 1.2, 1.5, 1.8, 2.1, 2.4, 2.7, 3.0]) for (const sd of [1, -1])
          if (go(sd * a)) { hand = sd; turn = a; hitD = dist; handT = 0; pos.copy(tryP); return; }
        walk(pos, mx, mz, BODY); return; // boxed in: the plain slide
      }
      // free to head straight for the stop from closer than where the obstacle was met: done going round
      if (dist < hitD - 0.5 && go(0)) { hand = 0; pos.copy(tryP); return; }
      // hug: first try a little back toward the obstacle, then turn away from it only as far as it demands
      for (let a = Math.max(0, turn - 0.3); a < turn + 3.2 && a < 6.2; a += 0.15)
        if (go(hand * a)) { turn = a; pos.copy(tryP); return; }
      hand = 0; walk(pos, mx, mz, BODY);
    };
    const pos = new THREE.Vector3(START.x, 0, START.z); pos.y = stage.floorAt(pos.x, pos.z, stage.heightAt(pos.x, pos.z) + 0.5); stage.collide(pos, BODY);
    const camDir = new THREE.Vector2(), heading = new THREE.Vector2(); // heading: where W walks this frame (QA)
    let face = 0, snap = false; // the guide FACES the group (so walks backwards toward the next stop); snap: entry.settle
    let qaDir: THREE.Vector2 | null = null; // QA: a fixed heading instead of the way to the stop (__tourQA.fixHeading)
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;max-width:calc(60% - 24px);background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c">NEXT STOP</div><div class="tg-n" style="font-family:var(--serif,Georgia);font-size:clamp(18px,5vw,22px);line-height:1.1"></div><div class="tg-d" style="font:500 calc(12px * var(--ts, 1)) var(--sans)"></div><div class="tg-p" style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.12em;color:#7a776c;margin-top:4px"></div></div>
      <div style="position:absolute;top:16px;right:16px;max-width:calc(40% - 16px);background:#f3efe7;padding:10px 14px;border-radius:3px;text-align:right"><div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c">SCORE · GROUP</div><div class="tg-s" style="font-family:var(--serif,Georgia);font-size:calc(22px * var(--ts, 1))">0</div><div class="tg-g" style="font:500 calc(12px * var(--ts, 1)) var(--sans)"></div></div>
      <div class="tg-q" style="position:absolute;left:50%;bottom:${ctx.input.touch ? "calc(72px + var(--sab,0px))" : "16px"};transform:translateX(-50%);width:min(640px,94vw);pointer-events:auto"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let stop = 0, score = 0, t = 0, asking = false, atStop = false, lostT = 0, stumbles = 0, done = false, correct = 0, curAns = -1;
    const ask = () => {
      const s = STOPS[stop], q = questionFor(s.fac, places, ctx.rand, usedKinds);
      atStop = true; ctx.sfx("whistle"); coach(hud, "");
      if (!q) { score += 80; pop(hud, `${s.name} ✓  +80`, "gold"); setTimeout(next, 900); return; }
      asking = true; curAns = q.answer;
      $(".tg-q").innerHTML = `<div style="background:#f8f5ee;border-top:3px solid #b31b1b;border-radius:4px;padding:14px 16px;box-shadow:0 20px 50px rgba(0,0,0,.3)">
        <div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c">A VISITOR ASKS</div><div style="font-family:var(--serif,Georgia);font-size:calc(22px * var(--ts, 1));margin:4px 0 10px">${q.q}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${q.options.map((o, k) => `<button data-k="${k}" style="min-height:48px;text-align:left;padding:8px 10px;border:1px solid #1e1f1b;border-radius:3px;background:#fffdf9;font:500 calc(14px * var(--ts, 1)) var(--sans);cursor:pointer">${k + 1}. ${o}</button>`).join("")}</div></div>`;
      const answer = (k: number) => {
        if (!asking) return; asking = false;
        const ok = k === q.answer; if (ok) { correct++; score += 160; ctx.sfx("good"); flash(hud, "good"); pop(hud, "+160", "gold", 50, 40); } else { score += 20; ctx.sfx("bad"); flash(hud, "bad"); pop(hud, "+20", "bad", 50, 40); }
        $(".tg-q").innerHTML = `<div style="background:#f8f5ee;border-radius:4px;padding:12px 16px;font-family:var(--serif,Georgia);font-size:calc(20px * var(--ts, 1))">${ok ? "“Oh, neat!”" : `“Hm, I read it was ${q.options[q.answer]}.”`} <span style="font:400 calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);color:#8a877c">Source: ${q.source}</span></div>`;
        setTimeout(() => { $(".tg-q").innerHTML = ""; next(); }, 1600);
      };
      hud.querySelectorAll<HTMLButtonElement>("[data-k]").forEach((b) => (b.onclick = () => answer(+b.dataset.k!)));
      unsubQ = ctx.input.onPress((c) => { const m = /^Digit([1-4])$/.exec(c); if (m) answer(+m[1] - 1); });
    };
    let unsubQ: () => void = () => {};
    coach(hud, ctx.input.touch ? "Drag up on the left side to walk toward the <b>gold beacon</b>. You walk backwards, facing your group." : "Hold <kbd>W</kbd> / <kbd>↑</kbd> to walk toward the <b>gold beacon</b>. You walk backwards, facing your group.");
    const next = () => { unsubQ(); atStop = false; stop++; if (stop >= STOPS.length) finish(); else pop(hud, `Next: ${STOPS[stop].name}`, "info", 50, 30); };
    const finish = () => {
      if (done) return; done = true; coach(hud, "");
      // time bonus as on the original ~480 m route (200 − seconds), normalised to this route's length
      const final = Math.max(0, Math.min(1000, score + Math.max(0, 200 - Math.round(t * 480 / route.walk)) - stumbles * 25));
      ctx.finish({ score: final, passed: correct >= 3, display: `${correct} of ${STOPS.length} questions nailed`, stats: [["Route", STOPS.map((x) => x.name).join(" → ")], ["Stumbles", String(stumbles)], ["Time", `${Math.round(t)} of ${LIMIT} s`]] });
    };
    const run: ActivityRun = {
      scene, camera,
      update(dt) {
        if (done) return;
        t += dt;
        const target = STOPS[Math.min(stop, STOPS.length - 1)];
        const st = ctx.input.stick, toStop = new THREE.Vector2(target.x - pos.x, target.z - pos.z);
        $(".tg-n").textContent = target.name; $(".tg-d").textContent = `${Math.round(toStop.length())} m · follow the gold beacon`; $(".tg-p").textContent = `STOP ${Math.min(stop + 1, STOPS.length)} OF ${STOPS.length} · ${Math.max(0, Math.ceil(LIMIT - t))} S LEFT`;
        beacon.position.set(target.x, h(target.x, target.z) + 30, target.z);
        stopRings.forEach((r, i) => (r.visible = i >= stop));
        const [wx, wz] = aim(target.x, target.z, dt), dir = qaDir ? qaDir.clone() : new THREE.Vector2(wx - pos.x, wz - pos.z).normalize(), side = new THREE.Vector2(-dir.y, dir.x);
        heading.copy(dir);
        if (!atStop) {
          // movement: stick y = walk (backwards) toward the stop, round any building in the way; the guide faces the group
          const speed = 4.6, mv = dir.clone().multiplyScalar(st.y * speed * dt).add(side.clone().multiplyScalar(st.x * speed * dt));
          // slides along walls, trunks and posts like the free-roam walk; walking on toward the stop also finds the way round
          if (st.y > 0.5 && Math.abs(st.x) < 0.3) step(mv.x, mv.y, dt, toStop.length()); else { walk(pos, mv.x, mv.y, BODY); hand = 0; }
          face = Math.atan2(dir.x, dir.y);
          if (toStop.length() < 3.6) ask();
        }
        me.root.position.copy(pos); me.root.rotation.y = face; me.anim = Math.hypot(st.x, st.y) > 0.1 && !atStop ? 1 : 0; me.tick(dt, 2);
        // the group follows at a polite distance, facing the guide
        let lost = 0;
        group.forEach(({ a, off }, i) => {
          const ang = face, gx = pos.x + Math.sin(ang) * (-off.y) + Math.cos(ang) * off.x, gz = pos.z + Math.cos(ang) * (-off.y) - Math.sin(ang) * off.x;
          const rp = a.root.position, d = Math.hypot(gx - rp.x, gz - rp.z), k = snap ? 1 : Math.min(1, dt * (1.5 + i * 0.1));
          if (snap) { rp.set(gx, stage.floorAt(gx, gz, pos.y + 0.5), gz); stage.collide(rp, GUEST); } else walk(rp, (gx - rp.x) * k, (gz - rp.z) * k, GUEST);
          // bodies: a guest you back into steps aside and you are eased off them (no walking through the group)
          const ox = pos.x - rp.x, oz = pos.z - rp.z, od = Math.hypot(ox, oz), over = BODY + GUEST - od;
          if (over > 0) {
            const ux = od > 1e-4 ? ox / od : Math.sin(face), uz = od > 1e-4 ? oz / od : Math.cos(face), e = over * (snap ? 1 : Math.min(1, dt * 12)) / 2;
            const bx = pos.x, bz = pos.z;
            walk(rp, -ux * e, -uz * e, GUEST); walk(pos, ux * e, uz * e, BODY);
            // you're against a wall: the guest makes all the room
            const short = e - ((pos.x - bx) * ux + (pos.z - bz) * uz); if (short > 1e-3) walk(rp, -ux * short, -uz * short, GUEST);
          }
          a.root.lookAt(pos.x, rp.y, pos.z); a.root.rotateY(Math.PI); a.anim = d > 0.3 ? 1 : 0; a.tick(dt, 1);
          if (Math.hypot(pos.x - rp.x, pos.z - rp.z) > 8) lost++;
        });
        if (lost > 2) { lostT += dt; if (lostT > 1.5) { stumbles++; score = Math.max(0, score - 15); lostT = 0; ctx.sfx("bad"); pop(hud, "Wait for them!  −15", "bad", 50, 55); } }
        $(".tg-s").textContent = String(Math.min(1000, score)); $(".tg-g").textContent = lost > 2 ? "Slow down! You're losing them" : "Group with you";
        // camera: behind the group, looking past the guide toward the next stop, so "up" on the stick is "toward the beacon"
        const back = -8.5 - (camera.aspect < 0.8 ? 4 : 0);
        // (eased: rounding a corner of the way round a building turns the view, it doesn't cut it)
        if (snap || camDir.lengthSq() < 0.5) camDir.copy(dir); else camDir.lerp(dir, Math.min(1, dt * 4)).normalize();
        const cam = new THREE.Vector3(pos.x + camDir.x * back, pos.y + 5.6, pos.z + camDir.y * back);
        camera.position.lerp(cam, snap ? 1 : Math.min(1, dt * 3)); camera.lookAt(pos.x + camDir.x * 14, pos.y + 0.8, pos.z + camDir.y * 14); snap = false;
        qa({ stop, n: STOPS.length, dist: toStop.length(), asking, answer: curAns, correct, lost, route: STOPS.map((x) => x.fac), walk: Math.round(route.walk), limit: LIMIT, t });
        if (t > LIMIT) finish();
      },
      dispose() { unsubQ(); for (const o of added) scene.remove(o); stage.dispose(); hud.innerHTML = ""; if (QA) delete (window as unknown as { __tourQA?: unknown }).__tourQA; },
      // the group in formation around you and the camera behind them before the first frame (update() eases both)
      entry: { settle: () => { snap = true; run.update(0); } },
    };
    if (QA) (window as unknown as { __tourQA?: unknown }).__tourQA = {
      pos, group: group.map((g) => g.a.root.position), BODY, GUEST, own: stage.own, stop: () => STOPS[Math.min(stop, STOPS.length - 1)], heading: () => [heading.x, heading.y],
      /** Teleport the guide (and the group into formation): scripts/qa/tour_solid.cjs. The way to the stop is planned
       *  afresh from the new spot: a corner kept from where the guide was before (still "clear" from here) turned the
       *  heading, and so the strafe, partway through a probe, and the bot read the slide along a wall as stopping short. */
      place: (x: number, z: number) => { pos.set(x, stage.floorAt(x, z, stage.heightAt(x, z) + 0.5), z); stage.collide(pos, BODY); wayTo = ""; snap = true; run.update(0); },
      /** Hold the heading (and so the strafe: D walks along (−hz, hx)) fixed, or null to follow the way to the stop
       *  again. The probes walk the guide in one straight line at what they measure; the way's next corner turns the
       *  heading as the guide moves, which curved the strafe off the probe line (scripts/qa/tour_solid.cjs). */
      fixHeading: (hx: number | null, hz = 0) => { qaDir = hx === null ? null : new THREE.Vector2(hx, hz).normalize(); },
      /** Every leg a route may walk ("s" = START): [from, to]. */
      legs: () => [...CLEAR].map((k) => k.split("-")).map(([a, b]) => [a === "s" ? START : POOL[+a], POOL[+b]]),
      /** Simulate the guide (held W, 30 Hz, no rendering) from (ax, az) toward (bx, bz) until within the 3.6 m stop ring. */
      leg: (ax: number, az: number, bx: number, bz: number, maxT = 200) => {
        const x0 = pos.x, y0 = pos.y, z0 = pos.z, dt = 1 / 30;
        pos.set(ax, stage.floorAt(ax, az, stage.heightAt(ax, az) + 0.5), az); stage.collide(pos, BODY);
        let t = 0, ok = false, k = 0; const path: number[][] = [];
        for (; t < maxT; t += dt) {
          if (k++ % 15 === 0 && path.length < 400) path.push([+pos.x.toFixed(2), +pos.z.toFixed(2), hand]);
          if (Math.hypot(bx - pos.x, bz - pos.z) < 3.6) { ok = true; break; }
          const [wx, wz] = aim(bx, bz, dt), dx = wx - pos.x, dz = wz - pos.z, L = Math.hypot(dx, dz) || 1;
          step((dx / L) * WALK * dt, (dz / L) * WALK * dt, dt, Math.hypot(bx - pos.x, bz - pos.z));
        }
        const out = { ok, t, x: pos.x, z: pos.z, path }; wayTo = "";
        pos.set(x0, y0, z0);
        return out;
      },
      /** First visible, non-ground mesh along a horizontal ray (not the guide, the group or the beacon): distance, hit point, face normal. */
      ray: (ox: number, oy: number, oz: number, dx: number, dz: number, far = 40) => {
        const rc = new THREE.Raycaster(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, 0, dz).normalize(), 0, far), mine = new Set<THREE.Object3D>();
        rc.camera = camera; // sprites (name tags) need it
        for (const o of added) o.traverse((c) => mine.add(c));
        const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
        for (const hit of rc.intersectObject(scene, true)) {
          const m = hit.object as THREE.Mesh;
          if (mine.has(m) || !(m as THREE.Mesh).isMesh || !shown(m)) continue;
          const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material | undefined;
          if (!mat || (mat.transparent && mat.opacity < 0.5) || !hit.face) continue;
          const n = hit.face.normal.clone().transformDirection(m.matrixWorld);
          if (Math.abs(n.y) > 0.7) continue; // ground, paths, roofs: not a wall
          return { d: hit.distance, x: hit.point.x, y: hit.point.y, z: hit.point.z, nx: n.x, nz: n.z, name: m.name || m.parent?.name || m.type, inst: hit.instanceId ?? null };
        }
        return null;
      },
    };
    return run;
  },
};
export default tourGuide;
