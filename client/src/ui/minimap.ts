/**
 * The HUD minimap (docs/REFERENCE_SSIM.md (c), our own design): a rounded paper square under the status chips, drawn
 * from our own vector data (building footprints, the road and footway survey in ground/roads.json, water.json and the
 * lake) in the editorial paper palette. North-up by default (Cornell's maps are north-up), heading-up as an option.
 *
 * Cost: the vectors are rasterised once into a cache canvas around the player (re-rendered only after walking a few
 * hundred metres or changing zoom); the visible canvas is redrawn at most 10 times a second as one drawImage with a
 * transform plus a handful of markers. No second 3D render.
 */
import "./nav.css";
import { navHooks, nav, fmtDist, navStats } from "./nav";
import { bearing } from "./dom";
import { routeFor, nextHop } from "./route";

export interface MinimapHost {
  player(): { x: number; z: number; ry: number };
  /** Camera look bearing, radians clockwise from north (heading-up rotation, the guide arrow). */
  camBearing(): number;
  online(): { name: string; x: number; z: number }[];
  /** Footprints for the map: [x, z] rings and whether it is a named place. */
  buildings(): { ring: [number, number][]; named: boolean }[];
  lake(): [number, number][][];
  riding(): boolean;
  openMap(): void;
}

const SPANS = [120, 220, 400, 800]; // metres across the face
const KEY_ROT = "gt_mm_heading", KEY_ZOOM = "gt_mm_zoom", KEY_OPEN = "gt_mm_open";
const ls = { get(k: string) { try { return localStorage.getItem(k); } catch { return null; } }, set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* ignore */ } } };

// palette: paper land, cream walks, warm stone buildings, grey-teal water (ART_DIRECTION.md: paper + Cornell red)
const C = {
  land: "#e4ddcd", water: "#a7bec0", waterEdge: "#8eaaad", road: "#fbf8f1", casing: "#cbc1ab", walk: "#f4efe3", steps: "#f4efe3",
  bldg: "#bfb5a1", bldgNamed: "#a89c85", bldgEdge: "#8b826f",
};
const ROAD_KINDS = /^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|road)/;
const FOOT_KINDS = /^(footway|path|pedestrian|cycleway|track|bridleway)/;

interface Feat { x0: number; z0: number; x1: number; z1: number; pts: Float32Array; kind: 0 | 1 | 2 | 3 | 4 | 5; w: number }
// kind: 0 building, 1 named building, 2 water polygon, 3 road, 4 footway, 5 steps
const CELL = 200;

class MapVectors {
  feats: Feat[] = [];
  private grid = new Map<string, number[]>();
  ready = false;
  version = 0;

  add(pts: [number, number][], kind: Feat["kind"], w = 0) {
    if (pts.length < 2) return;
    const a = new Float32Array(pts.length * 2);
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    pts.forEach(([x, z], i) => { a[i * 2] = x; a[i * 2 + 1] = z; if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; });
    const id = this.feats.push({ x0, z0, x1, z1, pts: a, kind, w }) - 1;
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = `${i},${j}`; const l = this.grid.get(k); if (l) l.push(id); else this.grid.set(k, [id]);
    }
  }
  /** Feature ids overlapping the rectangle, in draw order. */
  query(x0: number, z0: number, x1: number, z1: number): Feat[] {
    const seen = new Set<number>();
    for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) for (const id of this.grid.get(`${i},${j}`) ?? []) seen.add(id);
    const out: Feat[] = [];
    for (const id of seen) { const f = this.feats[id]; if (f.x1 >= x0 && f.x0 <= x1 && f.z1 >= z0 && f.z0 <= z1) out.push(f); }
    return out.sort((a, b) => order(a) - order(b));
  }
}
const order = (f: Feat) => [5, 6, 1, 2, 3, 4][f.kind]; // water, roads, walks, steps, then buildings on top

let shared: MapVectors | null = null;
let loading: Promise<MapVectors> | null = null;
/** Load (once) and index the vector layers. */
function vectors(host: MinimapHost): Promise<MapVectors> {
  if (shared?.ready) return Promise.resolve(shared);
  return (loading ??= (async () => {
    const v = (shared ??= new MapVectors());
    const j = async <T>(u: string, d: T): Promise<T> => { try { const r = await fetch(u); return r.ok ? ((await r.json()) as T) : d; } catch { return d; } };
    // the same files the campus-life layer reads (world/life/data.ts): served from the HTTP cache
    const [roads, water] = await Promise.all([
      j<{ kind: string; pts: [number, number][]; width?: number; tunnel?: boolean }[]>("/campus/ground/roads.json", []),
      j<{ ring: [number, number][] }[]>("/campus/water.json", []),
    ]);
    for (const r of host.lake()) v.add(r, 2);
    for (const w of water) if (w.ring?.length > 2) v.add(w.ring, 2);
    for (const r of roads) {
      if (r.tunnel || !r.pts?.length) continue;
      if (r.kind === "steps") v.add(r.pts, 5, 1.6);
      else if (FOOT_KINDS.test(r.kind)) v.add(r.pts, 4, Math.max(1.4, r.width ?? 2));
      else if (ROAD_KINDS.test(r.kind) && !/parking_aisle|driveway/.test(r.kind)) v.add(r.pts, 3, Math.max(3, r.width ?? 6));
    }
    for (const b of host.buildings()) if (b.ring.length > 2) v.add(b.ring, b.named ? 1 : 0);
    v.ready = true; v.version++;
    return v;
  })());
}

/** Is (x, z) inside a building footprint (from the loaded map vectors; false until they load)? */
export function onBuilding(x: number, z: number): boolean {
  if (!shared?.ready) return false;
  for (const f of shared.query(x, z, x, z)) {
    if (f.kind > 1) continue;
    const p = f.pts, n = p.length / 2; let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

/** Rasterise the vectors around (cx, cz) into a size×size canvas at k px per metre. */
function rasterise(v: MapVectors, cv: HTMLCanvasElement, cx: number, cz: number, k: number) {
  const n = cv.width, g = cv.getContext("2d")!;
  const half = n / 2 / k, x0 = cx - half, z0 = cz - half;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = C.land; g.fillRect(0, 0, n, n);
  g.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
  g.lineJoin = "round"; g.lineCap = "round";
  const feats = v.query(x0, z0, x0 + 2 * half, z0 + 2 * half);
  const path = (f: Feat, close: boolean) => {
    const p = f.pts; g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    if (close) g.closePath();
  };
  // water
  g.beginPath(); for (const f of feats) if (f.kind === 2) path(f, true);
  g.fillStyle = C.water; g.fill("evenodd"); g.strokeStyle = C.waterEdge; g.lineWidth = 1 / k; g.stroke();
  // roads: casing, then fill, batched by width (quantised to 1 m)
  const byW = new Map<number, Feat[]>();
  for (const f of feats) if (f.kind === 3) { const w = Math.round(f.w); const l = byW.get(w); if (l) l.push(f); else byW.set(w, [f]); }
  for (const pass of [0, 1]) for (const [w, list] of byW) {
    g.beginPath(); for (const f of list) path(f, false);
    g.strokeStyle = pass ? C.road : C.casing;
    g.lineWidth = Math.max(pass ? 1.6 : 2.8, w * k + (pass ? 0 : 1.6)) / k; g.stroke();
  }
  // footways and steps
  g.beginPath(); for (const f of feats) if (f.kind === 4) path(f, false);
  g.strokeStyle = C.walk; g.lineWidth = Math.max(1.1, 1.8 * k) / k; g.stroke();
  g.beginPath(); for (const f of feats) if (f.kind === 5) path(f, false);
  g.setLineDash([1.2, 1.2]); g.strokeStyle = C.steps; g.lineWidth = Math.max(1.6, 2.4 * k) / k; g.stroke(); g.setLineDash([]);
  // buildings
  for (const named of [0, 1]) {
    g.beginPath(); for (const f of feats) if (f.kind === named) path(f, true);
    g.fillStyle = named ? C.bldgNamed : C.bldg; g.fill();
    g.strokeStyle = C.bldgEdge; g.lineWidth = Math.min(1, 0.6 + k * 0.2) / k; g.stroke();
  }
}

export class Minimap {
  el: HTMLElement;
  private face: HTMLElement;
  private cv: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private guide: HTMLElement;
  private cache = document.createElement("canvas");
  private cacheAt = { x: 0, z: 0, k: 0, v: -1 };
  private size = 0; private dpr = 1;
  private zoom = 1; heading = false; open = true;
  private vec: MapVectors | null = null;
  private lastDraw = 0;
  private dirty = true;
  private faceW = 0; // CSS px, from a ResizeObserver (no layout reads in the frame path)
  private idleQueued = false;
  /** Last drawn frame (QA): centre, rotation, px per metre on the canvas, and what was shown. */
  state = { x: 0, z: 0, rot: 0, k: 0, size: 0, span: 0, shown: false, marks: { objective: false, waypoint: false, activities: 0, players: 0 }, heading: false, route: 0 };

  constructor(private host: MinimapHost) {
    this.zoom = Math.min(SPANS.length - 1, Math.max(0, +(ls.get(KEY_ZOOM) ?? 1) || 0));
    this.heading = ls.get(KEY_ROT) === "1";
    this.open = ls.get(KEY_OPEN) !== "0";
    this.el = document.createElement("div");
    this.el.className = "gt-mm";
    this.el.innerHTML = `
      <div class="gt-mm-card">
        <button type="button" class="gt-mm-face" aria-label="Minimap — open the campus map"><canvas aria-hidden="true"></canvas></button>
        <div class="gt-mm-bar">
          <button type="button" data-mm="out" aria-label="Zoom the minimap out">−</button>
          <button type="button" data-mm="in" aria-label="Zoom the minimap in">+</button>
          <button type="button" data-mm="rot" class="gt-mm-rot" aria-pressed="false" title="North up / heading up"><span>N</span></button>
          <button type="button" data-mm="hide" aria-label="Hide the minimap (N)" title="Hide (N)">
            <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M6 15l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        </div>
      </div>
      <button type="button" class="gt-mm-show" aria-label="Show the minimap (N)" title="Minimap (N)">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 7l3.2 9L12 14l-3.2 2z" fill="currentColor"/></svg></button>
      <div class="gt-mm-guide" hidden><i class="gt-mm-arrow"><svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M12 3l6 15-6-4-6 4z" fill="currentColor"/></svg></i><b></b><span></span><button type="button" data-mm="clear" aria-label="Clear waypoint">×</button></div>`;
    this.face = this.el.querySelector(".gt-mm-face")!;
    this.cv = this.el.querySelector("canvas")!;
    this.g = this.cv.getContext("2d", { alpha: false })!;
    this.guide = this.el.querySelector(".gt-mm-guide")!;
    this.el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-mm], .gt-mm-face, .gt-mm-show");
      if (!b) return;
      if (b.classList.contains("gt-mm-face")) return host.openMap();
      if (b.classList.contains("gt-mm-show")) return this.setOpen(true);
      const a = b.dataset.mm;
      if (a === "in" || a === "out") this.setZoom(this.zoom + (a === "in" ? -1 : 1));
      else if (a === "rot") this.setHeading(!this.heading);
      else if (a === "hide") this.setOpen(false);
      else if (a === "clear") nav.clear();
    });
    new ResizeObserver(() => { this.faceW = this.face.clientWidth; this.dirty = true; }).observe(this.face);
    this.face.addEventListener("wheel", (e) => { e.preventDefault(); this.setZoom(this.zoom + (e.deltaY > 0 ? 1 : -1)); }, { passive: false });
    this.syncUi();
    vectors(host).then((v) => { this.vec = v; this.dirty = true; }).catch((e) => console.warn("minimap data", e));
  }

  setZoom(z: number) { this.zoom = Math.min(SPANS.length - 1, Math.max(0, z)); ls.set(KEY_ZOOM, String(this.zoom)); this.dirty = true; this.syncUi(); }
  setHeading(on: boolean) { this.heading = on; ls.set(KEY_ROT, on ? "1" : "0"); this.dirty = true; this.syncUi(); }
  setOpen(on: boolean) { this.open = on; ls.set(KEY_OPEN, on ? "1" : "0"); this.dirty = true; this.syncUi(); }
  toggle() { this.setOpen(!this.open); }
  private syncUi() {
    this.el.classList.toggle("is-closed", !this.open);
    const r = this.el.querySelector<HTMLElement>(".gt-mm-rot")!;
    r.setAttribute("aria-pressed", String(this.heading));
    r.setAttribute("aria-label", this.heading ? "Heading up — switch to north up" : "North up — switch to heading up");
    this.el.querySelector<HTMLButtonElement>('[data-mm="in"]')!.disabled = this.zoom === 0;
    this.el.querySelector<HTMLButtonElement>('[data-mm="out"]')!.disabled = this.zoom === SPANS.length - 1;
  }

  /** The metres across the face right now (riding the scooter widens it one step). */
  span() { return SPANS[Math.min(SPANS.length - 1, this.host.riding() ? Math.max(this.zoom, 2) : this.zoom)]; }

  /** Canvas px of world point (x, z) on the last drawn frame (QA / tests); null before the first draw. */
  project(x: number, z: number) {
    const s = this.state; if (!s.k) return null;
    const dx = (x - s.x) * s.k, dz = (z - s.z) * s.k, c = Math.cos(-s.rot), sn = Math.sin(-s.rot);
    return { x: s.size / 2 + dx * c - dz * sn, y: s.size / 2 + dx * sn + dz * c };
  }

  /** Per frame (cheap): redraws at most every 100 ms, or at once after a setting changed. `shown` = visible on screen. */
  frame(now: number, shown: boolean) {
    this.state.shown = shown && this.open;
    if (!shown) { this.guide.hidden = true; return; }
    this.paintGuide(now);
    if (!this.open) return;
    if (!this.dirty && now - this.lastDraw < 100) return;
    const w = this.faceW;
    if (!w) return;
    this.lastDraw = now; this.dirty = false;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (w !== this.size || dpr !== this.dpr) { this.size = w; this.dpr = dpr; this.cv.width = this.cv.height = Math.round(w * dpr); this.cacheAt.k = 0; }
    const t0 = performance.now();
    this.draw();
    navStats.drawMs += performance.now() - t0;
  }

  private draw() {
    const g = this.g, n = this.cv.width, P = this.host.player(), span = this.span(), k = n / span;
    const rot = this.heading ? this.host.camBearing() : 0;
    navStats.draws++;
    // cache: re-render when the face would run off it (rotation needs the half-diagonal), on zoom or new data
    const v = this.vec;
    const N = Math.min(2048, Math.ceil(n * 3.2));
    const reach = (n * 0.72) / k, margin = N / 2 / k - reach;
    const off = Math.max(Math.abs(P.x - this.cacheAt.x), Math.abs(P.z - this.cacheAt.z));
    const render = () => {
      const t0 = performance.now(), Q = this.host.player();
      if (this.cache.width !== N) this.cache.width = this.cache.height = N;
      rasterise(v!, this.cache, Q.x, Q.z, k);
      this.cacheAt = { x: Q.x, z: Q.z, k, v: v!.version };
      navStats.cacheRenders++; navStats.cacheMs += performance.now() - t0;
    };
    if (v && (this.cacheAt.k !== k || this.cacheAt.v !== v.version || off > margin)) render(); // nothing usable: now
    else if (v && off > margin * 0.5 && !this.idleQueued) {
      // walking toward the cache's edge: re-centre it in idle time, long before the face could run off it
      this.idleQueued = true;
      const ri = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      const go = () => { this.idleQueued = false; if (this.cacheAt.k === k) { render(); this.dirty = true; } };
      if (ri) ri(go, { timeout: 1500 }); else setTimeout(go, 50);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = C.land; g.fillRect(0, 0, n, n);
    g.save();
    g.translate(n / 2, n / 2); g.rotate(-rot);
    if (v && this.cacheAt.k) g.drawImage(this.cache, (this.cacheAt.x - P.x) * k - this.cache.width / 2, (this.cacheAt.z - P.z) * k - this.cache.height / 2);
    g.restore();
    this.state = { ...this.state, x: P.x, z: P.z, rot, k, size: n, span, heading: this.heading };
    const d = this.dpr, marks = { objective: false, waypoint: false, activities: 0, players: 0 };
    const at = (x: number, z: number) => this.project(x, z)!;
    const inside = (p: { x: number; y: number }, m = 0) => p.x >= m && p.y >= m && p.x <= n - m && p.y <= n - m;
    // activity markers: a star (the big map's ★), so they differ from players (dots), the objective (diamond) and the
    // waypoint (ring) by shape as well as colour (A12: colour-blind friendly)
    for (const a of navHooks.activities()) {
      const p = at(a.x, a.z); if (!inside(p, -6 * d)) continue;
      marks.activities++;
      g.beginPath();
      for (let i = 0; i < 10; i++) { const r = (i % 2 ? 2.2 : 5.2) * d, t = -Math.PI / 2 + (i * Math.PI) / 5; if (i) g.lineTo(p.x + Math.cos(t) * r, p.y + Math.sin(t) * r); else g.moveTo(p.x + Math.cos(t) * r, p.y + Math.sin(t) * r); }
      g.closePath(); g.fillStyle = "#e0563f"; g.fill(); g.lineJoin = "round"; g.lineWidth = 1.3 * d; g.strokeStyle = "#fffdf9"; g.stroke();
    }
    // Story Mode scooter stations: a small green rounded square with a bolt (they differ from stars / dots by shape)
    for (const st of navHooks.stations()) {
      const p = at(st.x, st.z); if (!inside(p, -6 * d)) continue;
      const r = 4.2 * d;
      g.beginPath(); g.roundRect(p.x - r, p.y - r, r * 2, r * 2, 1.6 * d); g.fillStyle = "#2f8f57"; g.fill(); g.lineWidth = 1.2 * d; g.strokeStyle = "#fffdf9"; g.stroke();
      g.beginPath(); g.moveTo(p.x + 0.6 * d, p.y - 3 * d); g.lineTo(p.x - 1.8 * d, p.y + 0.4 * d); g.lineTo(p.x, p.y + 0.4 * d); g.lineTo(p.x - 0.6 * d, p.y + 3 * d); g.lineTo(p.x + 1.8 * d, p.y - 0.4 * d); g.lineTo(p.x, p.y - 0.4 * d); g.closePath();
      g.fillStyle = "#fffdf9"; g.fill();
    }
    // other players (everyone live, open world and Story alike)
    for (const o of this.host.online()) {
      const p = at(o.x, o.z); if (!inside(p)) continue;
      marks.players++;
      g.beginPath(); g.arc(p.x, p.y, 3 * d, 0, Math.PI * 2); g.fillStyle = "#fffdf9"; g.fill(); g.lineWidth = 1.3 * d; g.strokeStyle = "#1e1f1b"; g.stroke();
    }
    // objective (gold diamond) and waypoint (gold ring + ink dot): clamped to the rim with an arrow when off the face
    const rim = (x: number, z: number, drawIt: (p: { x: number; y: number }) => void) => {
      const p = at(x, z), m = 9 * d;
      if (inside(p, m)) { drawIt(p); return; }
      const cx = n / 2, dx = p.x - cx, dy = p.y - cx, s = Math.min((cx - m) / Math.abs(dx || 1e-6), (cx - m) / Math.abs(dy || 1e-6));
      const q = { x: cx + dx * s, y: cx + dy * s }, a = Math.atan2(dy, dx);
      drawIt(q);
      g.save(); g.translate(q.x + Math.cos(a) * 7 * d, q.y + Math.sin(a) * 7 * d); g.rotate(a);
      g.beginPath(); g.moveTo(3.5 * d, 0); g.lineTo(-2.5 * d, -3.5 * d); g.lineTo(-2.5 * d, 3.5 * d); g.closePath(); g.fillStyle = "#1e1f1b"; g.fill(); g.restore();
    };
    const o = navHooks.objective();
    // the route to the waypoint (else the objective): a dashed gold line over the bridges (route.ts)
    const rt = nav.get() ?? (o && !o.indoor ? o : null);
    if (rt) {
      const r = routeFor(P, rt);
      g.save(); g.beginPath();
      r.pts.forEach((q, i) => { const p = at(q.x, q.z); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); });
      g.lineJoin = "round"; g.lineCap = "round"; g.setLineDash([4 * d, 3 * d]);
      g.strokeStyle = "rgba(30,31,27,.55)"; g.lineWidth = 3.6 * d; g.stroke();
      g.strokeStyle = "#f6d58e"; g.lineWidth = 2 * d; g.stroke(); g.restore();
      this.state.route = r.pts.length;
    } else this.state.route = 0;
    if (o && !o.indoor) {
      marks.objective = true;
      rim(o.x, o.z, (p) => {
        g.save(); g.translate(p.x, p.y); g.rotate(Math.PI / 4);
        g.fillStyle = "#e3a93b"; g.strokeStyle = "#1e1f1b"; g.lineWidth = 1.4 * d;
        g.fillRect(-4.2 * d, -4.2 * d, 8.4 * d, 8.4 * d); g.strokeRect(-4.2 * d, -4.2 * d, 8.4 * d, 8.4 * d); g.restore();
      });
    }
    const w = nav.get();
    if (w) {
      marks.waypoint = true;
      rim(w.x, w.z, (p) => {
        g.beginPath(); g.arc(p.x, p.y, 5.6 * d, 0, Math.PI * 2); g.fillStyle = "#f6d58e"; g.fill(); g.lineWidth = 1.6 * d; g.strokeStyle = "#1e1f1b"; g.stroke();
        g.beginPath(); g.arc(p.x, p.y, 1.8 * d, 0, Math.PI * 2); g.fillStyle = "#1e1f1b"; g.fill();
      });
    }
    this.state.marks = marks;
    // you: a carnelian chevron at the centre, pointing where you face
    const pb = -P.ry - rot;
    g.save(); g.translate(n / 2, n / 2); g.rotate(pb);
    g.beginPath(); g.moveTo(0, -8 * d); g.lineTo(5.6 * d, 6 * d); g.lineTo(0, 3.2 * d); g.lineTo(-5.6 * d, 6 * d); g.closePath();
    g.fillStyle = "#b31b1b"; g.fill(); g.lineJoin = "round"; g.lineWidth = 1.6 * d; g.strokeStyle = "#fffdf9"; g.stroke(); g.restore();
    // north tick on the frame (moves round the rim when heading-up)
    const nx = Math.sin(-rot), ny = -Math.cos(-rot), cx = n / 2, m = 8 * d, s = Math.min((cx - m) / Math.abs(nx || 1e-6), (cx - m) / Math.abs(ny || 1e-6));
    const tx = cx + nx * s, ty = cx + ny * s;
    g.beginPath(); g.arc(tx, ty, 6.5 * d, 0, Math.PI * 2); g.fillStyle = "rgba(30,31,27,.86)"; g.fill();
    g.fillStyle = "#fffdf9"; g.font = `600 ${8.5 * d}px "DM Sans", system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("N", tx, ty + 0.4 * d);
  }

  /** The guide line under the minimap: arrow (relative to where the camera looks) + distance to the waypoint, else the objective. */
  private guideKey = "";
  private paintGuide(_now: number) {
    const P = this.host.player(), w = nav.get(), o = navHooks.objective();
    const t = w ? { x: w.x, z: w.z, label: w.label, wp: true } : o && !o.indoor ? { x: o.x, z: o.z, label: "Objective", wp: false } : null;
    if (!t) { if (!this.guide.hidden) { this.guide.hidden = true; this.guideKey = ""; } return; }
    const h = nextHop(P, t), dist = h.len; // route.ts: toward the next bridge when a gorge is in the way
    const rel = (bearing(P.x, P.z, h.x, h.z) * Math.PI) / 180 - this.host.camBearing();
    const label = h.via ? `${t.label} · via ${h.via}` : t.label;
    const key = `${label}|${fmtDist(dist)}|${t.wp}|${Math.round(rel * 24)}`;
    if (key === this.guideKey) return;
    this.guideKey = key;
    this.guide.hidden = false;
    this.guide.classList.toggle("is-wp", t.wp);
    this.guide.querySelector("b")!.textContent = fmtDist(dist);
    this.guide.querySelector("span")!.textContent = label;
    this.guide.querySelector<HTMLElement>(".gt-mm-arrow")!.style.transform = `rotate(${rel}rad)`;
  }
}
