/**
 * Traffic: boxy instanced cars wandering the real road graph near the player (College Ave, Campus Rd, Tower Rd,
 * Feeney Way / East Ave, University Ave, Thurston Ave …) and generic campus buses on fixed loops through real stops.
 * Vehicles keep right, follow each other, slow at crosswalks, stop for pedestrians there and for the player always.
 */
import * as THREE from "three";
import type { World } from "../world";
import { Grid, nearestNode, type Graph } from "./data";
import { carGeo, busGeo } from "./geo";
import { vehicleMaterial, inst4 } from "./shaders";
import type { Pedestrians } from "./pedestrians";

const RENDER = 260, KEEP = 300;
const PAINT = ["#f2f2f0", "#f2f2f0", "#e6e6e2", "#151618", "#151618", "#1f2022", "#a9adb2", "#8d9196", "#6b6f74", "#55595e", "#2c3e66", "#1e2f4f", "#8e1a1a", "#b0302a", "#4a5a3a", "#6b5a45", "#c7b59a", "#2d4f6e"]
  .map((s) => { const c = new THREE.Color(s); return [c.r, c.g, c.b] as const; });

class Vehicle {
  on = false; bus = false;
  a = 0; b = 0; next = -1; s = 0; len = 1; hx = 0; hz = 1; ya = 0; yb = 0; w = 8;
  x = 0; z = 0; y = 0; yaw = 0; pitch = 0; speed = 0; vmax = 10; brake = 0;
  paint: readonly number[] = PAINT[0]; sx = 1; sy = 1; sz = 1;
  // buses
  route = -1; rs = 0; dwell = 0; nextStop = 0;
  /** Seconds stopped at a busy crosswalk. */
  cwWait = 0;
  /** Seconds at a standstill (a junction claim held this long outside its box goes stale). */
  idle = 0;
  /** What last held it below its speed (debug/QA). */
  why = "";
}

/** A road junction (nodes of degree ≥ 3 within 12 m merged): one vehicle at a time may be inside it. */
interface Junction { x: number; z: number; r: number; owner: Vehicle | null }

interface Route { x: Float32Array; z: Float32Array; y: Float32Array; s: Float32Array; total: number; stops: number[]; names: string[] }

// Generic campus loops through real stops (order as a bus would serve them; Dijkstra on the real roads joins them).
const LOOPS = [
  ["Carpenter Hall", "Sage Hall", "Statler Hall", "Uris Hall", "Kennedy Hall", "Bradfield Hall", "Gates Hall", "Hoy @ Hoy Field"],
  ["Goldwin Smith Hall", "Sibley Hall", "Balch Hall @ Thurston", "RPCC @ Jameson", "Appel Commons", "Helen Newman", "Uris Hall", "Rockefeller Hall"],
];

export class Traffic {

  /** Push a circle (the player) out of every active vehicle's footprint (oriented box). Returns true if it moved. */
  pushOut(pos: { x: number; z: number }, r: number): boolean {
    let moved = false;
    for (const v of this.V) {
      if (!v.on) continue;
      const hw = (v.bus ? 1.3 : 0.92 * v.sx) + r, hl = (v.bus ? 6.0 : 2.18 * v.sz) + r;
      const dx = pos.x - v.x, dz = pos.z - v.z;
      if (dx * dx + dz * dz > (hl + 1) * (hl + 1)) continue;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
      // local frame: forward (sin yaw, cos yaw), right (cos yaw, -sin yaw)
      const lf = dx * s + dz * c, lr = dx * c - dz * s;
      if (Math.abs(lf) >= hl || Math.abs(lr) >= hw) continue;
      const pf = hl - Math.abs(lf), pr = hw - Math.abs(lr);
      let nf = lf, nr = lr;
      if (pr < pf) nr = Math.sign(lr || 1) * hw; else nf = Math.sign(lf || 1) * hl;
      pos.x = v.x + nf * s + nr * c; pos.z = v.z + nf * c - nr * s; moved = true;
    }
    return moved;
  }
  readonly cars: THREE.InstancedMesh;
  readonly buses: THREE.InstancedMesh;
  readonly night = { value: 0 };
  private V: Vehicle[] = [];
  private routes: Route[] = [];
  private cross = new Grid(30);
  private crossX: number[] = []; private crossZ: number[] = [];
  private rand = Math.random;
  private dtNow = 0;
  private J: Junction[] = [];
  private jGrid = new Map<number, number[]>();
  target = 0; active = 0;
  private px = 0; private pz = 0;

  constructor(private world: World, private road: Graph, private maxCars: number, crosswalks: [number, number][], stops: { x: number; z: number; name: string }[], busesPerLoop: number, shadows: boolean) {
    const mat = vehicleMaterial(this.night);
    const cg = carGeo(); cg.setAttribute("aPaint", inst4(maxCars));
    this.cars = new THREE.InstancedMesh(cg, mat, maxCars);
    const nb = LOOPS.length * busesPerLoop;
    const bg = busGeo(); bg.setAttribute("aPaint", inst4(Math.max(1, nb)));
    this.buses = new THREE.InstancedMesh(bg, mat, Math.max(1, nb));
    for (const m of [this.cars, this.buses]) { m.count = 0; m.frustumCulled = false; m.castShadow = shadows; m.receiveShadow = shadows; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.name = "life-traffic"; }
    for (let i = 0; i < maxCars; i++) this.V.push(new Vehicle());
    crosswalks.forEach(([x, z], i) => { this.crossX.push(x); this.crossZ.push(z); this.cross.add(x, z, i); });
    // buses
    this.buildJunctions();
    for (const loop of LOOPS) {
      const r = this.buildRoute(loop, stops);
      if (!r) continue;
      const ri = this.routes.push(r) - 1;
      for (let k = 0; k < busesPerLoop; k++) {
        const v = new Vehicle(); v.on = true; v.bus = true; v.route = ri; v.rs = (r.total * k) / busesPerLoop; v.vmax = 8.5;
        v.nextStop = r.stops.findIndex((s) => s > v.rs); if (v.nextStop < 0) v.nextStop = 0;
        this.V.push(v);
      }
    }
  }

  private buildJunctions() {
    const g = this.road, mem: number[][] = [];
    for (let n = 0; n < g.n; n++) {
      if (g.start[n + 1] - g.start[n] < 3) continue;
      let j = this.J.findIndex((q) => (q.x - g.x[n]) ** 2 + (q.z - g.z[n]) ** 2 < 12 * 12);
      if (j < 0) { j = this.J.push({ x: g.x[n], z: g.z[n], r: 0, owner: null }) - 1; mem.push([]); }
      mem[j].push(n); const q = this.J[j], k = mem[j].length;
      q.x += (g.x[n] - q.x) / k; q.z += (g.z[n] - q.z) / k;
    }
    this.J.forEach((q, j) => {
      let r = 0; for (const n of mem[j]) r = Math.max(r, Math.hypot(g.x[n] - q.x, g.z[n] - q.z));
      q.r = r + 6;
      const cx = Math.floor(q.x / 32), cz = Math.floor(q.z / 32);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const key = (cx + a) * 65536 + (cz + b); let l = this.jGrid.get(key); if (!l) this.jGrid.set(key, (l = [])); l.push(j); }
    });
  }
  /** The junction whose box contains (x,z), or −1. */
  private junctionAt(x: number, z: number): number {
    const l = this.jGrid.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32));
    if (l) for (const j of l) { const q = this.J[j]; if ((q.x - x) ** 2 + (q.z - z) ** 2 < q.r * q.r) return j; }
    return -1;
  }
  /** A point d metres ahead along the vehicle's path (cars: this edge then the next; buses: their route). */
  private pathAt(v: Vehicle, d: number): [number, number] {
    if (v.bus) {
      const r = this.routes[v.route], s = (v.rs + d) % r.total, i = this.routeIndex(r, s), t = (s - r.s[i]) / Math.max(0.01, r.s[i + 1] - r.s[i]);
      return [r.x[i] + (r.x[i + 1] - r.x[i]) * t, r.z[i] + (r.z[i + 1] - r.z[i]) * t];
    }
    const g = this.road, rem = v.len - v.s;
    if (d <= rem || v.next < 0) { const t = Math.min(1, (v.s + d) / v.len); return [g.x[v.a] + (g.x[v.b] - g.x[v.a]) * t, g.z[v.a] + (g.z[v.b] - g.z[v.a]) * t]; }
    const nb = g.adj[v.next], ex = g.x[nb] - g.x[v.b], ez = g.z[nb] - g.z[v.b], el = Math.hypot(ex, ez) || 1, u = Math.min(el, d - rem);
    return [g.x[v.b] + (ex / el) * u, g.z[v.b] + (ez / el) * u];
  }
  /**
   * Junction reservation (an all-way stop): a vehicle claims the next junction box on its path before entering it and
   * holds it until it is out; anyone else stops at the box edge. Two vehicles are never in a box together, so crossing
   * and turning traffic can't collide, and no one waits on someone who waits on them. Returns metres to a box it
   * must stop for, or −1.
   */
  private junctionGate(v: Vehicle, half: number, lead: number): number {
    const here = this.junctionAt(v.x, v.z);
    if (here >= 0 && !this.J[here].owner) this.J[here].owner = v; // inside a free box (spawned there): hold it
    const look = Math.max(10, (v.speed * v.speed) / (2 * 4.5) + half + 6);
    let next = -1, res = -1;
    for (let d = 2; d <= look; d += 2) {
      const [x, z] = this.pathAt(v, d), j = this.junctionAt(x, z);
      if (j < 0 || j === here) continue;
      next = j;
      const q = this.J[j], o = q.owner;
      // stale claims: the owner left, wandered off, or sat still outside the box for 5 s
      if (o && o !== v && (!o.on || (o.x - q.x) ** 2 + (o.z - q.z) ** 2 > (q.r + 25) ** 2 || (o.idle > 5 && this.junctionAt(o.x, o.z) !== j))) q.owner = null;
      if (q.owner === v) break;
      if (q.owner) { res = Math.max(0, d - 2); break; }
      // claim only when close and first in lane; anyone behind a leader waits at the edge until the leader is through
      if (d <= 10 && lead > d) q.owner = v; else res = Math.max(0, d - 2);
      break;
    }
    // released once out of the box and it's no longer the next one ahead
    for (let j = 0; j < this.J.length; j++) if (this.J[j].owner === v && j !== here && j !== next) this.J[j].owner = null;
    return res;
  }

  /** Bus routes: shortest drive (time-weighted) between consecutive stops, looped. */
  private buildRoute(names: string[], stops: { x: number; z: number; name: string }[]): Route | null {
    const g = this.road;
    const nodes: number[] = [];
    for (const nm of names) { const s = stops.find((q) => q.name === nm); if (!s) continue; const n = nearestNode(g, s.x, s.z, 40); if (n >= 0) nodes.push(n); }
    if (nodes.length < 3) return null;
    const path: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const seg = dijkstra(g, nodes[i], nodes[(i + 1) % nodes.length]);
      if (!seg) return null;
      if (path.length) seg.shift();
      path.push(...seg);
    }
    // drop immediate back-and-forth (a stop reached at a dead end) so buses never reverse in place
    for (let i = 1; i + 1 < path.length; i++) if (path[i - 1] === path[i + 1]) { path.splice(i, 2); i = Math.max(0, i - 2); }
    const n = path.length, x = new Float32Array(n + 1), z = new Float32Array(n + 1), y = new Float32Array(n + 1), s = new Float32Array(n + 1);
    for (let i = 0; i <= n; i++) { const k = path[i % n]; x[i] = g.x[k]; z[i] = g.z[k]; y[i] = g.y[k]; if (i) s[i] = s[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]); }
    const r: Route = { x, z, y, s, total: s[n], stops: [], names: [] };
    // every real stop beside the route on the kerb side the bus drives on
    for (const st of stops) {
      let best = 1e9, bs = 0, side = 0;
      for (let i = 0; i < n; i++) {
        const ax = x[i], az = z[i], dx = x[i + 1] - ax, dz = z[i + 1] - az, L2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((st.x - ax) * dx + (st.z - az) * dz) / L2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(st.x - px, st.z - pz);
        if (d < best) { best = d; bs = s[i] + Math.sqrt(L2) * t; side = ((st.x - ax) * -dz + (st.z - az) * dx) / Math.sqrt(L2); }
      }
      if (best < 14 && side > -3) { r.stops.push(bs); r.names.push(st.name); }
    }
    const order = r.stops.map((v, i) => i).sort((a, b) => r.stops[a] - r.stops[b]);
    const S: number[] = [], N: string[] = [];
    for (const i of order) if (!S.length || r.stops[i] - S[S.length - 1] > 30) { S.push(r.stops[i]); N.push(r.names[i]); }
    r.stops = S; r.names = N;
    return r;
  }

  update(dt: number, px: number, pz: number, level: number, peds: Pedestrians) {
    this.night.value = Math.min(1, this.world.look.night * 1.2);
    this.px = px; this.pz = pz; this.dtNow = dt;
    this.target = Math.round(this.maxCars * level);
    const g = this.road;
    // spawn / despawn cars around the player
    let tries = 2;
    if (this.active < this.target) for (const v of this.V) {
      if (v.bus || v.on) continue;
      if (tries-- <= 0 || this.active >= this.target) break;
      this.spawnCar(v, px, pz);
    }
    for (const v of this.V) {
      if (!v.on) continue;
      if (v.bus) { this.stepBus(v, dt, px, pz, peds); continue; }
      const d2 = (v.x - px) ** 2 + (v.z - pz) ** 2;
      if (d2 > KEEP * KEEP || (this.active > this.target + 2 && d2 > 200 * 200)) { v.on = false; this.active--; continue; }
      this.stepCar(v, dt, px, pz, peds, g);
    }
  }

  private spawnCar(v: Vehicle, px: number, pz: number) {
    const g = this.road;
    const cand: number[] = [];
    g.grid.each(px, pz, 230, (i) => { const d2 = (g.x[i] - px) ** 2 + (g.z[i] - pz) ** 2; if (d2 > 70 * 70 && d2 < 230 * 230 && g.start[i + 1] > g.start[i]) cand.push(i); });
    if (!cand.length) return;
    // prefer the through roads (tertiary and up: College Ave, Campus Rd, Tower Rd, Feeney Way, University Ave, Thurston Ave…)
    let n = -1, k = -1;
    for (let t = 0; t < 6; t++) {
      n = cand[Math.floor(this.rand() * cand.length)];
      k = g.start[n] + Math.floor(this.rand() * (g.start[n + 1] - g.start[n]));
      if (g.cls[k] >= 10) break;
    }
    // keep clear of other cars
    for (const o of this.V) if (o.on && (o.x - g.x[n]) ** 2 + (o.z - g.z[n]) ** 2 < 30 * 30) return;
    v.on = true; this.active++;
    v.paint = PAINT[Math.floor(this.rand() * PAINT.length)];
    const suv = this.rand() < 0.35;
    v.sx = suv ? 1.06 : 0.96 + this.rand() * 0.06; v.sy = suv ? 1.22 : 0.95 + this.rand() * 0.08; v.sz = suv ? 1.06 : 0.92 + this.rand() * 0.12;
    this.setEdge(v, n, g.adj[k], g.width[k], g.cls[k]);
    v.speed = v.vmax * 0.8; v.s = 0; v.yaw = Math.atan2(v.hx, v.hz);
    this.placeCar(v);
  }

  private setEdge(v: Vehicle, a: number, b: number, w: number, cls: number) {
    const g = this.road;
    v.a = a; v.b = b; v.w = w; v.vmax = cls * (0.85 + 0.25 * ((a * 7919) % 100) / 100);
    const dx = g.x[b] - g.x[a], dz = g.z[b] - g.z[a], L = Math.hypot(dx, dz) || 0.01;
    v.len = L; v.hx = dx / L; v.hz = dz / L; v.ya = g.y[a]; v.yb = g.y[b];
    v.next = this.chooseNext(v);
  }
  /** Prefer going straight on bigger roads; never U-turn unless it's a dead end. */
  private chooseNext(v: Vehicle): number {
    const g = this.road, n = v.b, s0 = g.start[n], s1 = g.start[n + 1];
    let best = -1, bs = -1e9;
    for (let k = s0; k < s1; k++) {
      const nb = g.adj[k]; if (nb === v.a) continue;
      const ex = g.x[nb] - g.x[n], ez = g.z[nb] - g.z[n], el = Math.hypot(ex, ez) || 1;
      // keep circulating near the player: past 120 m, lean toward turns that head back
      const tx = this.px - g.x[n], tz = this.pz - g.z[n], tl = Math.hypot(tx, tz) || 1;
      const home = tl > 120 ? ((ex * tx + ez * tz) / (el * tl)) * 0.6 : 0;
      const sc = (ex * v.hx + ez * v.hz) / el + this.rand() * 0.8 + g.cls[k] * 0.03 + home;
      if (sc > bs) { bs = sc; best = k; }
    }
    return best; // adjacency slot, or −1 at a dead end
  }

  private stepCar(v: Vehicle, dt: number, px: number, pz: number, peds: Pedestrians, g: Graph) {
    let limit = v.vmax;
    const remain = v.len - v.s;
    if (v.next >= 0) {
      const nb = g.adj[v.next], ex = g.x[nb] - g.x[v.b], ez = g.z[nb] - g.z[v.b], el = Math.hypot(ex, ez) || 1;
      const turn = (ex * v.hx + ez * v.hz) / el;
      if (turn < 0.75 && remain < 25) limit = Math.min(limit, 3.5 + Math.max(0, remain - 6) * 0.35 + turn * 2);
    } else if (remain < 20) limit = Math.min(limit, 3 + remain * 0.3);
    limit = Math.min(limit, this.obstacles(v, px, pz, peds));
    this.drive(v, limit, dt);
    v.s += v.speed * dt;
    while (v.s >= v.len) {
      v.s -= v.len;
      if (v.next < 0) {
        // dead end: turn around (out of sight) or leave
        if ((v.x - px) ** 2 + (v.z - pz) ** 2 < 120 * 120) { v.on = false; this.active--; return; }
        const k = this.slotOf(v.b, v.a); this.setEdge(v, v.b, v.a, g.width[k], g.cls[k]); v.yaw += Math.PI;
      } else { const k = v.next; this.setEdge(v, v.b, g.adj[k], g.width[k], g.cls[k]); }
    }
    this.placeCar(v);
    this.smoothYaw(v, Math.atan2(v.hx, v.hz), dt);
    v.pitch = -Math.atan2(v.yb - v.ya, v.len);
  }
  private slotOf(a: number, b: number) { const g = this.road; for (let k = g.start[a]; k < g.start[a + 1]; k++) if (g.adj[k] === b) return k; return g.start[a]; }

  private placeCar(v: Vehicle) {
    const g = this.road, t = Math.min(1, v.s / v.len);
    const lane = Math.min(2.6, Math.max(1.4, v.w / 4));
    // offset to the right of travel using the smoothed heading (continuous through corners)
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    v.x = g.x[v.a] + (g.x[v.b] - g.x[v.a]) * t + -fz * lane;
    v.z = g.z[v.a] + (g.z[v.b] - g.z[v.a]) * t + fx * lane;
    v.y = v.ya + (v.yb - v.ya) * t;
  }
  private smoothYaw(v: Vehicle, ty: number, dt: number) {
    let d = ty - v.yaw; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI;
    v.yaw += d * Math.min(1, dt * (2 + v.speed * 0.5));
  }
  private drive(v: Vehicle, limit: number, dt: number) {
    const dv = limit - v.speed;
    const a = dv > 0 ? Math.min(dv, 2.2 * dt) : Math.max(dv, -7 * dt);
    v.brake += ((dv < -0.3 ? 1 : 0) - v.brake) * Math.min(1, dt * 8);
    v.speed = Math.max(0, v.speed + a);
  }

  /** Speed limit from what's ahead: the player (always stop), pedestrians, crosswalks, the vehicle in front. */
  private obstacles(v: Vehicle, px: number, pz: number, peds: Pedestrians): number {
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), half = v.bus ? 6 : 2.3;
    let lim = 1e9;
    const stopAt = (dist: number, gap: number, why: string) => { const d = Math.max(0, dist - half - gap), l = Math.sqrt(2 * 4.5 * d); if (l < lim) { lim = l; v.why = why; } };
    v.why = ""; let atCross = false;
    const ahead = (x: number, z: number, reach: number, width: number) => {
      const rx = x - v.x, rz = z - v.z, f = rx * fx + rz * fz;
      if (f < -half * 0.5 || f > reach) return -1;
      return Math.abs(rx * fz - rz * fx) < width ? f : -1;
    };
    // the player: cars never hit the player
    let f = ahead(px, pz, 30, 2.4); if (f >= 0) stopAt(f, 2.5, "player");
    // other vehicles in the same lane and direction
    let lead = 1e9;
    for (const o of this.V) {
      if (!o.on || o === v) continue;
      if (Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz < 0.3) continue;
      f = ahead(o.x, o.z, 35, 1.6); if (f > 0) { stopAt(f - (o.bus ? 6 : 2.3), 2.5, "follow"); lead = Math.min(lead, f); }
    }
    // junctions: one vehicle in a box at a time
    const jd = this.junctionGate(v, half, lead); if (jd >= 0) stopAt(jd, 0.5, "junction");
    // pedestrians anywhere in the lane ahead
    const cx = v.x + fx * 9, cz = v.z + fz * 9;
    peds.grid.each(cx, cz, 10, (i) => { const p = peds.peds[i]; const q = ahead(p.x, p.z, 16, 1.7); if (q >= 0) stopAt(q, 2, "ped"); });
    // crosswalks: slow down; stop while someone is on or beside it
    this.cross.each(cx, cz, 14, (i) => {
      const x = this.crossX[i], z = this.crossZ[i], q = ahead(x, z, 22, 5);
      if (q < 0) return;
      lim = Math.min(lim, 4.2 + q * 0.25);
      let busy = false;
      peds.grid.each(x, z, 4, (k) => { const p = peds.peds[k]; if ((p.x - x) ** 2 + (p.z - z) ** 2 < 4.5 * 4.5) busy = true; });
      // people lingering beside a crosswalk shouldn't hold a car forever: after 12 s it goes (it still stops for anyone in its lane)
      if (busy && v.cwWait < 12) { stopAt(q, 3, "crosswalk"); atCross = true; }
    });
    v.cwWait = atCross && v.speed < 0.5 ? v.cwWait + this.dtNow : atCross ? v.cwWait : 0;
    v.idle = v.speed < 0.1 ? v.idle + this.dtNow : 0;
    return lim;
  }

  private stepBus(v: Vehicle, dt: number, px: number, pz: number, peds: Pedestrians) {
    const r = this.routes[v.route];
    let limit = v.vmax;
    if (v.dwell > 0) { v.dwell -= dt; limit = 0; }
    else if (r.stops.length) {
      let ds = r.stops[v.nextStop] - v.rs; if (ds < -1) ds += r.total;
      if (ds < 0.5) { v.dwell = 9 + this.rand() * 6; v.nextStop = (v.nextStop + 1) % r.stops.length; limit = 0; }
      else limit = Math.min(limit, Math.sqrt(2 * 1.6 * ds) + 0.3);
    }
    // corners: look at the heading change 20 m ahead
    const h0 = this.routeDir(r, v.rs), h1 = this.routeDir(r, v.rs + 20);
    if (h0[0] * h1[0] + h0[1] * h1[1] < 0.8) limit = Math.min(limit, 4.5);
    limit = Math.min(limit, this.obstacles(v, px, pz, peds));
    this.drive(v, limit, dt);
    v.rs = (v.rs + v.speed * dt) % r.total;
    // position
    const i = this.routeIndex(r, v.rs), t = (v.rs - r.s[i]) / Math.max(0.01, r.s[i + 1] - r.s[i]);
    const bx = r.x[i] + (r.x[i + 1] - r.x[i]) * t, bz = r.z[i] + (r.z[i + 1] - r.z[i]) * t;
    this.smoothYaw(v, Math.atan2(h0[0], h0[1]), dt);
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), lane = 2.1;
    v.x = bx - fz * lane; v.z = bz + fx * lane; v.y = r.y[i] + (r.y[i + 1] - r.y[i]) * t;
    v.pitch = -Math.atan2(r.y[i + 1] - r.y[i], Math.max(0.5, r.s[i + 1] - r.s[i])) * 0.8;
  }
  private routeIndex(r: Route, s: number) {
    let lo = 0, hi = r.s.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (r.s[m] <= s) lo = m; else hi = m - 1; }
    return lo;
  }
  private routeDir(r: Route, s: number): [number, number] {
    const i = this.routeIndex(r, s % r.total), dx = r.x[i + 1] - r.x[i], dz = r.z[i + 1] - r.z[i], L = Math.hypot(dx, dz) || 1;
    return [dx / L, dz / L];
  }

  render(cx: number, cz: number, frustum: THREE.Frustum | null) {
    let nc = 0, nb = 0;
    const cp = (this.cars.geometry.getAttribute("aPaint") as THREE.InstancedBufferAttribute).array as Float32Array;
    const bp = (this.buses.geometry.getAttribute("aPaint") as THREE.InstancedBufferAttribute).array as Float32Array;
    for (const v of this.V) {
      if (!v.on) continue;
      if ((v.x - cx) ** 2 + (v.z - cz) ** 2 > RENDER * RENDER) continue;
      if (frustum) { _sph.center.set(v.x, v.y + 1, v.z); _sph.radius = v.bus ? 7 : 3.5; if (!frustum.intersectsSphere(_sph)) continue; }
      _e.set(v.pitch, v.yaw, 0, "YXZ"); _q.setFromEuler(_e);
      _p.set(v.x, v.y, v.z);
      if (v.bus) { _s.set(1, 1, 1); _m.compose(_p, _q, _s); this.buses.setMatrixAt(nb, _m); bp[nb * 4 + 3] = v.brake; nb++; }
      else {
        _s.set(v.sx, v.sy, v.sz); _m.compose(_p, _q, _s); this.cars.setMatrixAt(nc, _m);
        cp.set(v.paint, nc * 4); cp[nc * 4 + 3] = v.brake; nc++;
      }
    }
    this.cars.count = nc; this.buses.count = nb;
    for (const m of [this.cars, this.buses]) if (m.count) { m.instanceMatrix.needsUpdate = true; m.geometry.getAttribute("aPaint").needsUpdate = true; }
    return { cars: nc, buses: nb };
  }

  stats() { return { routes: this.routes.map((r) => ({ km: +(r.total / 1000).toFixed(2), stops: r.names })) }; }
}

const _sph = new THREE.Sphere(new THREE.Vector3(), 3.5), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();

/** Time-weighted shortest path on the road graph (edge cost = length / class speed). */
function dijkstra(g: Graph, from: number, to: number): number[] | null {
  if (from === to) return [from];
  const dist = new Float64Array(g.n).fill(Infinity), prev = new Int32Array(g.n).fill(-1);
  const heap: [number, number][] = [[0, from]]; dist[from] = 0;
  const push = (e: [number, number]) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, u] = pop();
    if (u === to) break;
    if (d > dist[u]) continue;
    for (let k = g.start[u]; k < g.start[u + 1]; k++) {
      const v = g.adj[k], w = Math.hypot(g.x[v] - g.x[u], g.z[v] - g.z[u]) / Math.max(4, g.cls[k]);
      if (d + w < dist[v]) { dist[v] = d + w; prev[v] = u; push([d + w, v]); }
    }
  }
  if (prev[to] < 0) return null;
  const out: number[] = [];
  for (let u = to; u >= 0; u = prev[u]) out.push(u);
  return out.reverse();
}
