/**
 * Route-aware wayfinding (A7, docs/GAME-IMPROVEMENT-PLAN.md): the guide arrows (minimap guide, waypoint pin, Story
 * tracker) and the minimap line go the way a player can walk — over the right bridge across Fall Creek, Cascadilla or
 * Beebe — instead of straight across a gorge. `?straight` restores the old straight-line guide.
 *
 * A straight line that a 2 m sampled check finds clear of gorge water and gorge walls (World.groundAt: decks,
 * approaches and the surveyed trails pass) is used as is (most of campus). Otherwise A* on a coarse 6 m grid over the
 * terrain — cells near gorge water classified once, lazily, the first time a line is blocked; every gorge bridge
 * deck burned in as open cells along its centre line — then string-pulled into a few straight legs that pass the
 * same 2 m check. Re-planned only when the target changes or the next hop is out of a straight line's reach (checked
 * at most 3× a second), so the per-frame cost is a cache read.
 */
import { GROUND_OK, GROUND_WATER, type GroundKind } from "../world/edges";

export interface RouteWorld {
  edges: { zone(x: number, z: number): number } | null;
  bridges: { decks: { x: number; z: number; hx: number; hz: number; rot: number; name: string }[] } | null;
  terrain: { meta: { minX: number; minZ: number; cols: number; rows: number; cellSize: number } };
  groundAt(x: number, z: number, y: number): GroundKind;
  floorAt(x: number, z: number, y: number): number;
}
export interface Pt { x: number; z: number }
export interface Route { pts: Pt[]; via: string[]; /** per point i ≥ 1: the bridge the leg into it crosses ('' none) */ legs: string[]; len: number; straight: boolean; /** planned with walls relaxed (only water blocks): no strict route exists */ relaxed?: boolean }

export const ROUTE_OFF = typeof location !== "undefined" && new URLSearchParams(location.search).has("straight");
const STEP = 2, CELL = 6, END_SLACK = 14;

let W: RouteWorld | null = null;
interface Grid { x0: number; z0: number; C: number; R: number; block: Uint8Array; deck: Int16Array; px: Float32Array; pz: Float32Array; names: string[] }
let grid: Grid | null = null;
/** QA counters. */
export const routeStats = { builds: 0, buildMs: 0, plans: 0, planMs: 0, cells: 0, blocked: 0, bridges: 0, expanded: 0 };

export function setRouteWorld(w: RouteWorld) { W = w; grid = null; building = null; cache.clear(); if (!ROUTE_OFF) startBuild(); }

const kindAt = (x: number, z: number): GroundKind => (W!.edges!.zone(x, z) ? W!.groundAt(x, z, W!.floorAt(x, z, 999)) : GROUND_OK);

/** Is the straight leg a→b walkable? strict: walls block too (not only water); the first / last END_SLACK m of a leg
 *  that starts or ends off the graph may touch a wall (a goal down on a gorge trail, a start beside a rim). */
function open(a: Pt, b: Pt, strict: boolean, slackA: boolean, slackB: boolean): boolean {
  const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(L / STEP));
  for (let k = 1; k < n; k++) {
    const t = k / n, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (!W!.edges!.zone(x, z)) continue;
    const g = kindAt(x, z);
    if (g === GROUND_WATER) return false;
    if (g !== GROUND_OK && strict && !(slackA && t * L < END_SLACK) && !(slackB && (1 - t) * L < END_SLACK)) return false;
  }
  return true;
}

/** The coarse grid: a cell near gorge water is blocked when any of its 9 lattice points (centre, edge midpoints,
 *  corners: 3 m apart, shared with the neighbours) is a wall / water, so the line between two open neighbours' centres
 *  stays on good ground. Gorge bridges are burned in open along their centre lines (the cell's point moved onto the
 *  deck). Built in idle-time slices after the world loads (~0.3–0.6 s of work in all); until then routes are straight. */
function* build(): Generator<void, void, void> {
  const t0 = performance.now(), m = W!.terrain.meta, E = W!.edges!;
  const x0 = m.minX, z0 = m.minZ, C = Math.ceil((m.cols * m.cellSize) / CELL), R = Math.ceil((m.rows * m.cellSize) / CELL), N = C * R;
  const g: Grid = { x0, z0, C, R, block: new Uint8Array(N), deck: new Int16Array(N).fill(-1), px: new Float32Array(N), pz: new Float32Array(N), names: [] };
  const LC = 2 * C + 1, lat = new Uint8Array(LC * (2 * R + 1)), h = CELL / 2; // 0 unknown, 1 ok, 2 bad
  const bad = (i: number, j: number) => {
    const k = j * LC + i;
    if (!lat[k]) { const x = x0 + i * h, z = z0 + j * h; lat[k] = E.zone(x, z) && kindAt(x, z) !== GROUND_OK ? 2 : 1; }
    return lat[k] === 2;
  };
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) {
      const v = r * C + c, x = x0 + (c + 0.5) * CELL, z = z0 + (r + 0.5) * CELL;
      g.px[v] = x; g.pz[v] = z;
      if (!E.zone(x, z) && !E.zone(x - h, z - h) && !E.zone(x + h, z + h) && !E.zone(x - h, z + h) && !E.zone(x + h, z - h)) continue;
      let b = false;
      for (let j = 2 * r; j <= 2 * r + 2 && !b; j++) for (let i = 2 * c; i <= 2 * c + 2 && !b; i++) b = bad(i, j);
      if (b) { g.block[v] = 1; routeStats.blocked++; }
    }
    if ((r & 7) === 7) yield;
  }
  for (const D of W!.bridges?.decks ?? []) {
    const co = Math.cos(D.rot), si = Math.sin(D.rot), long = D.hx >= D.hz, hl = long ? D.hx : D.hz;
    if (hl < 4) continue;
    const ux = long ? co : -si, uz = long ? si : co; // the deck's long axis in world x/z
    let near = false;
    for (let u = -hl; u <= hl && !near; u += 4) near = E.zone(D.x + ux * u, D.z + uz * u) > 0;
    if (!near) continue;
    const id = g.names.length; g.names.push(D.name.replace(/^Bridge\s+/i, "").replace(/\bCrk\b/, "Creek").replace(/\bRr\b/, "Railroad")); routeStats.bridges++;
    for (let u = -hl - 8; u <= hl + 8; u += 1) {
      const x = D.x + ux * u, z = D.z + uz * u, c = Math.floor((x - x0) / CELL), r = Math.floor((z - z0) / CELL);
      if (c < 0 || r < 0 || c >= C || r >= R) continue;
      const v = r * C + c;
      if (g.deck[v] >= 0 && g.deck[v] !== id) continue;
      if (g.deck[v] < 0) { g.px[v] = x; g.pz[v] = z; } // the cell's point sits on the deck (first touch)
      g.deck[v] = id; g.block[v] = 0;
    }
  }
  grid = g; routeStats.cells = N; routeStats.builds++; routeStats.buildMs = Math.round(performance.now() - t0); cache.clear();
}

/** Run the build in idle slices (≤ 8 ms each); a setTimeout fallback where requestIdleCallback is missing (Safari). */
let building: Generator<void, void, void> | null = null;
function startBuild() {
  if (building || grid || !W?.edges) return;
  const it = (building = build());
  const ric = (window as { requestIdleCallback?: (f: (d: { timeRemaining(): number }) => void, o?: { timeout: number }) => number }).requestIdleCallback;
  const slice = (d?: { timeRemaining(): number }) => {
    if (building !== it) return;
    const t0 = performance.now(), budget = Math.min(8, d ? Math.max(2, d.timeRemaining()) : 6);
    while (performance.now() - t0 < budget) if (it.next().done) { building = null; return; }
    if (ric) ric(slice, { timeout: 500 }); else setTimeout(slice, 16);
  };
  if (ric) ric(slice, { timeout: 500 }); else setTimeout(slice, 16);
}
/** QA: finish the build now. */
export function buildNow() { startBuild(); if (building) { while (!building.next().done); building = null; } }

/** A* over the grid (8-neighbour, no corner cutting); cells within END_SLACK of s / g always pass. */
function astar(s: Pt, t: Pt): number[] | null {
  const g = grid!, { C, R, block } = g, N = C * R;
  const cell = (p: Pt) => Math.min(R - 1, Math.max(0, Math.floor((p.z - g.z0) / CELL))) * C + Math.min(C - 1, Math.max(0, Math.floor((p.x - g.x0) / CELL)));
  const S = cell(s), G = cell(t), gx = G % C, gr = (G / C) | 0, sl = Math.floor(END_SLACK / CELL);
  const sx = S % C, sr = (S / C) | 0;
  const pass = (v: number) => {
    if (!block[v]) return true;
    const c = v % C, r = (v / C) | 0;
    return (Math.abs(c - sx) <= sl && Math.abs(r - sr) <= sl) || (Math.abs(c - gx) <= sl && Math.abs(r - gr) <= sl);
  };
  const cost = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), shut = new Uint8Array(N);
  const heap: number[] = [], key: number[] = [];
  const push = (v: number, k: number) => { heap.push(v); key.push(k); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (key[p] <= key[i]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; [key[p], key[i]] = [key[i], key[p]]; i = p; } };
  const pop = () => { const v = heap[0], lv = heap.pop()!, lk = key.pop()!; if (heap.length) { heap[0] = lv; key[0] = lk; let i = 0; for (;;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < heap.length && key[a] < key[m]) m = a; if (b < heap.length && key[b] < key[m]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; [key[m], key[i]] = [key[i], key[m]]; i = m; } } return v; };
  const h = (v: number) => 1.15 * Math.hypot((v % C) - gx, ((v / C) | 0) - gr); // a little greedy: far fewer cells opened
  cost[S] = 0; push(S, h(S));
  let n = 0;
  while (heap.length) {
    const u = pop();
    if (shut[u]) continue;
    shut[u] = 1; n++;
    if (u === G) break;
    const c = u % C, r = (u / C) | 0;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dc && !dr) continue;
      const cc = c + dc, rr = r + dr; if (cc < 0 || rr < 0 || cc >= C || rr >= R) continue;
      const v = rr * C + cc; if (shut[v] || !pass(v)) continue;
      if (dc && dr && !pass(r * C + cc) && !pass(rr * C + c)) continue;
      const k = cost[u] + (dc && dr ? Math.SQRT2 : 1);
      if (k < cost[v]) { cost[v] = k; from[v] = u; push(v, k + h(v)); }
    }
  }
  routeStats.expanded += n;
  if (from[G] < 0 && G !== S) return null;
  const path: number[] = [];
  for (let v = G; v >= 0; v = from[v]) path.unshift(v);
  return path;
}

/** Cells → a few straight legs that pass the 2 m check (bridges named in order). */
function pull(s: Pt, t: Pt, cells: number[], strict: boolean): Route {
  const g = grid!, P: Pt[] = [s, ...cells.slice(1, -1).map((v) => ({ x: g.px[v], z: g.pz[v] })), t];
  const out: Pt[] = [s], at: number[] = [0]; let a = 0;
  for (let j = 2; j < P.length; j++) {
    if (open(P[a], P[j], strict, a === 0, j === P.length - 1)) continue;
    a = j - 1; out.push(P[a]); at.push(a);
  }
  out.push(t); at.push(P.length - 1);
  const via: string[] = [], legs: string[] = [""];
  for (const v of cells) { const d = g.deck[v]; if (d >= 0 && via[via.length - 1] !== g.names[d]) via.push(g.names[d]); }
  for (let i = 1; i < at.length; i++) { let n = ""; for (let k = at[i - 1]; k <= at[i] && !n; k++) { const d = g.deck[cells[k]]; if (d >= 0) n = g.names[d]; } legs.push(n); }
  let len = 0; for (let i = 1; i < out.length; i++) len += Math.hypot(out[i].x - out[i - 1].x, out[i].z - out[i - 1].z);
  return { pts: out.map((p) => ({ x: p.x, z: p.z })), via, legs, len, straight: false, relaxed: !strict };
}

const straight = (s: Pt, g: Pt): Route => ({ pts: [{ x: s.x, z: s.z }, { x: g.x, z: g.z }], via: [], legs: ["", ""], len: Math.hypot(g.x - s.x, g.z - s.z), straight: true });

/** Plan a walking route from s to g (no cache). */
export function planRoute(s: Pt, g: Pt): Route {
  if (ROUTE_OFF || !W || !W.edges) return straight(s, g);
  const t0 = performance.now();
  routeStats.plans++;
  try {
    if (open(s, g, true, true, true)) return straight(s, g);
    if (!grid) { startBuild(); return straight(s, g); } // re-planned when the grid lands (cache cleared)
    const cells = astar(s, g);
    return cells ? pull(s, g, cells, true) : straight(s, g);
  } finally { routeStats.planMs += performance.now() - t0; }
}

interface Entry { at: Pt; t: number; r: Route; used: number }
/** One entry per target (the waypoint and the Story objective can both be live). */
const cache = new Map<string, Entry>();

/** The current route from the player to a target (cached; re-planned on a new target or after 12 m / a reached hop). */
export function routeFor(P: Pt, t: Pt): Route {
  const key = `${Math.round(t.x)},${Math.round(t.z)}`, now = performance.now();
  let e = cache.get(key);
  let replan = !e;
  if (e && now - e.t > 330 && Math.hypot(P.x - e.at.x, P.z - e.at.z) > 3) {
    e.t = now; e.at = { x: P.x, z: P.z };
    // drop hops already in a straight line's reach; re-plan when the next one is not (strayed, or round a corner)
    const pts = e.r.pts;
    let k = 1; while (k < pts.length - 1 && !ROUTE_OFF && W?.edges && open(P, pts[k + 1], true, true, k + 1 === pts.length - 1)) k++;
    if (k > 1) e.r = { ...e.r, pts: [pts[0], ...pts.slice(k)], legs: ["", ...e.r.legs.slice(k)] };
    else if (!e.r.straight && !(W?.edges && open(P, pts[1], true, true, pts.length === 2))) replan = true;
    else if (e.r.straight && pts.length === 2 && W?.edges && !ROUTE_OFF && !open(P, pts[1], true, true, true)) replan = true;
  }
  if (replan) {
    if (!e && cache.size >= 4) { let old = ""; let o = Infinity; for (const [k, v] of cache) if (v.used < o) { o = v.used; old = k; } cache.delete(old); }
    e = { at: { x: P.x, z: P.z }, t: now, r: planRoute(P, t), used: now }; cache.set(key, e);
  }
  e!.used = now;
  const R = e!.r;
  // keep the first point on the player and the length current between checks
  let len = Math.hypot(R.pts[1].x - P.x, R.pts[1].z - P.z);
  for (let i = 2; i < R.pts.length; i++) len += Math.hypot(R.pts[i].x - R.pts[i - 1].x, R.pts[i].z - R.pts[i - 1].z);
  return { ...R, pts: [{ x: P.x, z: P.z }, ...R.pts.slice(1)], len };
}

/** Where to point now: the next hop of the route (the target itself when the way is straight); via = the next bridge. */
export function nextHop(P: Pt, t: Pt): { x: number; z: number; len: number; via: string | null; bent: boolean } {
  const r = routeFor(P, t);
  return { x: r.pts[1].x, z: r.pts[1].z, len: r.len, via: r.pts.length > 2 ? r.legs.slice(1).find(Boolean) || null : null, bent: r.pts.length > 2 };
}
