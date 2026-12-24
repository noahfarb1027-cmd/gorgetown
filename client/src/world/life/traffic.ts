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
  a = 0; b = 0; next = -1; nn = -1; jw = 0; // jw: seconds waiting at a junction box edge (reset on taking it)
  hj: number[] = []; // junction boxes it holds
  // nn: the turn after next, chosen early so the path ahead is known through it
  s = 0; len = 1; hx = 0; hz = 1; ya = 0; yb = 0; w = 8;
  x = 0; z = 0; y = 0; yaw = 0; pitch = 0; speed = 0; vmax = 10; brake = 0;
  held = 0; // seconds since last really moving (> 3 m/s): after 10 s a crosswalk only stops it for people in its lane
  paint: readonly number[] = PAINT[0]; sx = 1; sy = 1; sz = 1;
  // buses
  route = -1; rs = 0; dwell = 0; nextStop = 0;
  /** Seconds at a standstill (a junction claim held this long outside its box goes stale). */
  idle = 0;
  /** When it last took a box (sim seconds): a fresh claim isn't stale however long it stood waiting for it. */
  tk = -1e9;
  /** What last held it below its speed (debug/QA). */
  why = "";
  /** Why it last waited at a junction box edge (debug/QA): "clash" (a holder's path, or that of someone waiting longer), "room", "ped", "near". */
  jwhy = "";
  /** The box it last waited for on a clash, and whose path (a holder's, or a longer waiter's) it crossed (debug/QA). */
  jbox = -1; jblk: Vehicle | null = null;
  /**
   * Its turn at a crosswalk: after waiting YIELD_AFTER s for people it claims the road just ahead of its nose (a box,
   * kerb to kerb, fixed when taken): people who haven't stepped onto it yet wait at the kerb, those on it finish
   * crossing, then it goes. yc: claimed; yx/yz origin, yfx/yfz along, ylo..yhi: the box across (offset
   * to its (fz, −fx) side), y0..y1: the box along; yt: when taken; yo: seconds stood with the crossing clear;
   * ycool: no new claim before this (sim seconds), so people get their turn back.
   */
  yc = false; yx = 0; yz = 0; yfx = 0; yfz = 1; ylo = 0; yhi = 0; y0 = 0; y1 = 0; yt = 0; yo = 0; ycool = -1e9;
}
/** Seconds a vehicle waits for people at a crosswalk before it takes its turn (see Vehicle.yc). */
const YIELD_AFTER = 6;

/**
 * A vehicle's swept corridor through a junction box: segments (x0,z0,x1,z1 each) covering where its body goes from just
 * before it enters to a body length past the exit (its lane-offset path, plus at each corner the body still lined up
 * with the way it came, nose overhanging), and the half-width its body needs round them. `all`: the path isn't known
 * that far (the turn after it isn't chosen yet), so it may need any of the box.
 */
interface Corridor { s: Float32Array; m: number; w: number; all: boolean; x0: number; z0: number; x1: number; z1: number }
/**
 * A road junction (nodes of degree ≥ 3 within 12 m merged). Several vehicles may hold it at once (hold, with their
 * corridors cor) when their corridors through it don't touch: two straight on past each other, two opposite right
 * turns. wv/wc/wt: vehicles waiting at its edge on a crossing path (first in their lane), their corridors and when
 * they last asked: no one takes a corridor across that of someone who has waited longer (first come, first served).
 */
interface Junction { x: number; z: number; r: number; hold: Vehicle[]; cor: Corridor[]; wv: Vehicle[]; wc: Corridor[]; wt: number[] }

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
  /** Is (x, z) within r of a vehicle's footprint, or of the road it covers in the next `look` s? People wait at the kerb. */
  blocks(x: number, z: number, r: number, look = 1.2): boolean {
    for (const v of this.V) {
      if (!v.on) continue;
      const hw = (v.bus ? 1.3 : 0.92 * v.sx) + r, hl = (v.bus ? 6.0 : 2.18 * v.sz) + r, ext = v.speed * look;
      const dx = x - v.x, dz = z - v.z, R = hl + ext + hw;
      if (dx * dx + dz * dz > R * R) continue;
      const c = Math.cos(v.yaw), s = Math.sin(v.yaw), lf = dx * s + dz * c, lr = dx * c - dz * s;
      if (Math.abs(lr) < hw && lf > -hl && lf < hl + ext) return true;
    }
    return false;
  }
  /** Is (x, z) in the road ahead of a vehicle taking its turn at a crosswalk (see Vehicle.yc)? */
  private inYield(v: Vehicle, x: number, z: number) {
    const rx = x - v.yx, rz = z - v.yz, f = rx * v.yfx + rz * v.yfz, l = rx * v.yfz - rz * v.yfx;
    return f > v.y0 && f < v.y1 && l > v.ylo && l < v.yhi;
  }
  /** Would a step from (x0, z0) to (x1, z1) take someone onto a crossing a vehicle is taking its turn at? (Someone
   *  already on one walks on: they clear it. That includes one claimed by a car the other way: people between two
   *  claims used to stand in one car's lane, waiting for the other's.) */
  yields(x0: number, z0: number, x1: number, z1: number): boolean {
    let into = false;
    for (const v of this.V) if (v.on && v.yc) { if (this.inYield(v, x0, z0)) return false; if (!into && this.inYield(v, x1, z1)) into = true; }
    return into;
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
  private time = 0;
  private J: Junction[] = [];
  private pw = 8; // road width at the last pathAt point (its lane offset)
  private baD = 0; // where boxAfter's box starts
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
    const g = this.road;
    // seed one box per junction node (degree ≥ 3), then merge boxes that overlap or sit closer than a car length apart
    // (two boxes joined by a stub shorter than a car would let two vehicles each hold one and wait on the other)
    let B: { x: number; z: number; n: number[] }[] = [];
    // a hairpin (a plain road doubling back on itself within 60°) gets a box too: the two lanes overlap round the bend,
    // so cars coming up and going down it must take turns there like at any junction
    const hairpin = (n: number) => {
      if (g.start[n + 1] - g.start[n] !== 2) return false;
      const a = g.adj[g.start[n]], b = g.adj[g.start[n] + 1];
      const ax = g.x[a] - g.x[n], az = g.z[a] - g.z[n], bx = g.x[b] - g.x[n], bz = g.z[b] - g.z[n];
      return ax * bx + az * bz > 0.5 * Math.hypot(ax, az) * Math.hypot(bx, bz);
    };
    for (let n = 0; n < g.n; n++) if (g.start[n + 1] - g.start[n] >= 3 || hairpin(n)) B.push({ x: g.x[n], z: g.z[n], n: [n] });
    const rad = (b: { x: number; z: number; n: number[] }) => { let r = 0; for (const n of b.n) r = Math.max(r, Math.hypot(g.x[n] - b.x, g.z[n] - b.z)); return r + 9; };
    for (let merged = true; merged; ) {
      merged = false;
      const grid = new Map<number, number[]>();
      B.forEach((b, i) => { const k = Math.floor(b.x / 64) * 65536 + Math.floor(b.z / 64); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i); });
      const dead = new Set<number>();
      for (let i = 0; i < B.length; i++) {
        if (dead.has(i)) continue;
        const a = B[i], cx = Math.floor(a.x / 64), cz = Math.floor(a.z / 64);
        for (let u = -1; u <= 1; u++) for (let w = -1; w <= 1; w++) for (const j of grid.get((cx + u) * 65536 + (cz + w)) ?? []) {
          if (j <= i || dead.has(j)) continue;
          const b = B[j];
          if (Math.hypot(a.x - b.x, a.z - b.z) >= rad(a) + rad(b) + 6) continue; // apart, with more than a car length between
          a.n.push(...b.n); dead.add(j); merged = true;
          a.x = a.n.reduce((t, n) => t + g.x[n], 0) / a.n.length; a.z = a.n.reduce((t, n) => t + g.z[n], 0) / a.n.length;
        }
      }
      B = B.filter((_, i) => !dead.has(i));
    }
    // narrow forks: two roads leaving a node at a shallow angle keep overlapping lanes for a while; the box reaches out
    // along them until they are 8 m apart (this only sizes the final box, it doesn't make boxes merge)
    const fork = (n: number) => {
      const arms: number[][] = [];
      for (let k = g.start[n]; k < g.start[n + 1]; k++) {
        const pts: number[] = []; let a = n, b = g.adj[k], t = 0, run = 0;
        for (let hop = 0; hop < 40 && t <= 20; hop++) {
          const L = Math.hypot(g.x[b] - g.x[a], g.z[b] - g.z[a]) || 0.01;
          for (; t <= Math.min(20, run + L); t += 2) { const u = (t - run) / L; pts.push(g.x[a] + (g.x[b] - g.x[a]) * u, g.z[a] + (g.z[b] - g.z[a]) * u); }
          run += L; if (g.start[b + 1] - g.start[b] !== 2) break;
          const s0 = g.start[b], c = g.adj[s0] === a ? g.adj[s0 + 1] : g.adj[s0]; a = b; b = c;
        }
        arms.push(pts);
      }
      let e = 0;
      for (let i = 0; i < arms.length; i++) for (let j = i + 1; j < arms.length; j++) {
        const A = arms[i], C = arms[j], m = Math.min(A.length, C.length);
        for (let p = 2; p < m; p += 2) { if (Math.hypot(A[p] - C[p], A[p + 1] - C[p + 1]) >= 8) break; e = Math.max(e, p + 2); } // point p/2 is p metres out
      }
      return e;
    };
    for (const b of B) {
      let r = rad(b); const r0 = r;
      for (const n of b.n) r = Math.max(r, Math.min(14, Math.hypot(g.x[n] - b.x, g.z[n] - b.z) + fork(n) + 3));
      // ...but never into a neighbouring box (overlapping boxes let two holders wait on each other)
      for (const o of B) if (o !== b) r = Math.max(r0, Math.min(r, Math.hypot(o.x - b.x, o.z - b.z) / 2 - 4));
      const j = this.J.push({ x: b.x, z: b.z, r, hold: [], cor: [], wv: [], wc: [], wt: [] }) - 1, q = this.J[j];
      const c = Math.ceil(q.r / 32), cx = Math.floor(q.x / 32), cz = Math.floor(q.z / 32);
      for (let a = -c; a <= c; a++) for (let w = -c; w <= c; w++) { const key = (cx + a) * 65536 + (cz + w); let l = this.jGrid.get(key); if (!l) this.jGrid.set(key, (l = [])); l.push(j); }
    }
  }
  /** The junction whose box contains (x,z), or −1. */
  private junctionAt(x: number, z: number): number {
    const l = this.jGrid.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32));
    if (l) for (const j of l) { const q = this.J[j]; if ((q.x - x) ** 2 + (q.z - z) ** 2 < q.r * q.r) return j; }
    return -1;
  }
  /** Is any of the vehicle's body (centre, nose, tail) in junction j? */
  private inBox(o: Vehicle, j: number): boolean {
    const q = this.J[j], fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), h = o.bus ? 6 : 2.3;
    for (const k of [0, h, -h]) if ((o.x + fx * k - q.x) ** 2 + (o.z + fz * k - q.z) ** 2 < q.r * q.r) return true;
    return false;
  }
  /** A point d metres ahead along the vehicle's path (cars: this edge then the next; buses: their route). */
  private pathAt(v: Vehicle, d: number): [number, number] {
    this.pw = v.w;
    if (v.bus) {
      const r = this.routes[v.route], s = (((v.rs + d) % r.total) + r.total) % r.total, i = this.routeIndex(r, s), t = (s - r.s[i]) / Math.max(0.01, r.s[i + 1] - r.s[i]);
      return [r.x[i] + (r.x[i + 1] - r.x[i]) * t, r.z[i] + (r.z[i + 1] - r.z[i]) * t];
    }
    const g = this.road, rem = v.len - v.s;
    if (d <= rem || v.next < 0) { const t = Math.min(1, (v.s + d) / v.len); return [g.x[v.a] + (g.x[v.b] - g.x[v.a]) * t, g.z[v.a] + (g.z[v.b] - g.z[v.a]) * t]; }
    // then the next edge, then on along plain (degree-2) road: segments are only ~4–6 m, so the walk goes on until the
    // distance is covered or the road meets a junction (a short cap here cut the path off between two close boxes, and
    // a car didn't see that the box after the next one had to be taken with it)
    let a = v.b, b = g.adj[v.next], left = d - rem;
    this.pw = g.width[v.next];
    for (let n = 0; n < 40; n++) {
      const ex = g.x[b] - g.x[a], ez = g.z[b] - g.z[a], el = Math.hypot(ex, ez) || 1;
      if (n === 0 && left > el && v.nn >= 0) { left -= el; a = b; b = g.adj[v.nn]; this.pw = g.width[v.nn]; continue; } // through the junction after next
      if (left <= el || g.start[b + 1] - g.start[b] !== 2) { const u = Math.min(el, left); return [g.x[a] + (ex / el) * u, g.z[a] + (ez / el) * u]; }
      left -= el; const k = g.start[b], kk = g.adj[k] === a ? k + 1 : k, c = g.adj[kk]; this.pw = g.width[kk]; a = b; b = c;
    }
    return [g.x[b], g.z[b]];
  }
  /**
   * Junction reservation: a vehicle claims the next junction box on its path before entering it and holds it until it
   * is out; anyone whose corridor through the box would touch a holder's stops at the box edge. Vehicles share a box
   * only on paths that keep apart (two straight on past each other, opposite right turns), so crossing and turning
   * traffic can't collide, and no one waits on someone who waits on them. Returns metres to a box it must stop for, or −1.
   */
  private junctionGate(v: Vehicle, half: number, room: number, rv: Vehicle | null, laneLead: number, pedD: number): number {
    // boxes the body is in (centre, nose, tail): held until the whole vehicle is out (a 12 m bus included)
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), inn = _inn; inn.length = 0;
    for (const k of [0, half, -half]) { const j = this.junctionAt(v.x + fx * k, v.z + fz * k); if (j >= 0 && !inn.includes(j)) inn.push(j); }
    let res = -1;
    for (const j of inn) {
      const q = this.J[j];
      if (q.hold.includes(v)) continue;
      // in a box without a claim (came in too fast to stop, spawned there, or its claim was taken): it joins if its
      // corridor is clear of everyone actually in the box (claims of those still outside that cross it are dropped);
      // else it stops until they're through. One on its way out (only its tail still in) just goes: stopping there
      // can't make room for anyone, it only shuts the box for good (whoever follows it waits on it, it on them)
      const c = this.corridor(v, -half - 0.5, this.exitOf(v, 0, j) + half + 1);
      let leaving = true;
      for (let k = 0; k <= half + 1 && leaving; k += 1.5) if (this.junctionAt(...this.pathAt(v, k)) === j) leaving = false;
      if (leaving) { this.take(j, v, c); continue; }
      // (a holder in the box that has stood still a while is waiting on something else — often this very vehicle,
      // in its way: it joins too, and its own look along its path keeps it off the holder's body)
      let ok = true;
      for (let i = q.hold.length - 1; i >= 0; i--) {
        const o = q.hold[i];
        if (!clash(c, q.cor[i])) continue;
        if (o.on && this.inBox(o, j)) { if (o.idle < 2 || v.idle < 2) ok = false; } else this.drop(j, o);
      }
      if (ok) this.take(j, v, c); else res = 0;
    }
    const look = Math.max(10, (v.speed * v.speed) / (2 * 4.5) + half + 6);
    for (let d = 2; d <= look; d += 2) {
      const [x, z] = this.pathAt(v, d), j = this.junctionAt(x, z);
      if (j < 0 || inn.includes(j)) continue;
      // a box whose exit runs straight into another box (too short a road between to stop clear of both): the two are
      // taken together, and so on along the path — a chain (holding one while waiting on the next is how two boxes
      // joined by a short road lock up; a bus loop round three close boxes is one chain of three)
      const cb = _cb, ca = _ca, ce = _ce; cb.length = 0; ca.length = 0; ce.length = 0;
      cb.push(j); ca.push(d - 2); ce.push(this.exitOf(v, d, j));
      while (cb.length < 4) {
        const b = this.boxAfter(v, ce[ce.length - 1], cb[cb.length - 1], 2 * half + 6);
        if (b < 0 || cb.includes(b)) break;
        cb.push(b); ca.push(this.baD); ce.push(this.exitOf(v, this.baD, b));
      }
      if (cb.every((b) => this.J[b].hold.includes(v))) break;
      const out = ce[ce.length - 1], cc = _cc; cc.length = 0;
      for (let i = 0; i < cb.length; i++) cc.push(this.J[cb[i]].hold.includes(v) ? null : this.corridor(v, ca[i] - half - 0.5, ce[i] + half + 1));
      let free = true;
      for (let i = 0; free && i < cb.length; i++) { const c = cc[i]; if (c && !this.mayTake(v, cb[i], laneLead, d, c)) free = false; }
      if (!free) {
        // can't have the whole chain: don't sit on part of it — unless it is already in a box, when what it holds
        // ahead came with that box (letting go of it would leave it in one box waiting on the next)
        if (!inn.length) for (const b of cb) this.drop(b, v);
        res = Math.max(0, d - 2); if (laneLead > d) v.jw += this.dtNow; v.jwhy = "clash"; break; // (a queue's wait counts for its first car only)
      }
      // claim only when close and first in lane, and with room to get the whole body out the far side (don't block
      // the box): `room` is where its nose would stop behind whoever is ahead, which must leave its tail clear of the
      // box. One ahead that is still moving towards another box it hasn't got will stop at that box's edge, so count
      // the space up to there (else the car is let in, the one ahead stops, and its tail is left in the box: two
      // boxes a short road apart then lock, each queue waiting on the other). Anyone behind a leader waits at the
      // edge until the leader is through
      // (The look-ahead for whoever is ahead only reaches ~34 m: a bus taking two boxes at once needs further, so the
      // lane up to the far exit is checked here too — a car waiting between the two boxes would otherwise wait on the
      // bus's claim while the bus waits behind it.)
      const close = pedD > d + 1 && d <= Math.max(10, (v.speed * v.speed) / 9 + 4);
      let rm = room, lv = rv;
      if (close) {
        // (looking as far as the next box past the exit, where anyone in between may yet have to stop)
        const nb = this.boxAfter(v, out, cb[cb.length - 1], 4 * half + 22), nbD = this.baD;
        const pb = this.pathBlock(v, Math.max(out + 2 * half + 8, nb >= 0 ? nbD + 1 : 0)); if (pb < rm) { rm = pb; lv = this.pbV; }
        if (lv && lv.speed > 0.5 && nb >= 0 && rm < nbD && !this.J[nb].hold.includes(lv)) rm = Math.min(rm, nbD - 5 - 2 * (lv.bus ? 6 : 2.3));
      }
      const roomy = rm > out + 2 * half + 1;
      if (close && roomy) {
        for (let i = 0; i < cb.length; i++) { const c = cc[i]; if (c) this.take(cb[i], v, c); }
        v.jw = 0;
      }
      else { res = Math.max(0, d - 2); if (laneLead > d) v.jw += this.dtNow; v.jwhy = pedD <= d + 1 ? "ped" : !roomy ? "room" : "near"; }
      break;
    }
    // released once out of the box and it's no longer on the path ahead; else its corridor shrinks to what is still
    // ahead of its tail (a crossing path it has got past is free again). (A box ahead is kept however far off it now is:
    // the look-ahead above shrinks as the vehicle slows, and a bus stopped in one box used to let go of the next one it
    // had taken with it, which a car then took from the other side: each waited on the other for good.)
    for (let i = v.hj.length - 1; i >= 0; i--) {
      const j = v.hj[i];
      const q = this.J[j], k = q.hold.indexOf(v);
      let e = -half - 0.5, a = 1e9;
      for (; e < 60; e += 1.5) { const b = this.junctionAt(...this.pathAt(v, e)); if (b === j && a > 1e8) a = e; else if (b !== j && a < 1e8) break; }
      if (!inn.includes(j) && !(a < 1e8 && e > 0)) { this.drop(j, v); continue; }
      if (a < 1e8 && e < 60) q.cor[k] = this.corridor(v, Math.max(-half - 0.5, a - 2 - half - 0.5), e + half + 1);
    }
    return res;
  }
  private take(j: number, v: Vehicle, c: Corridor) {
    const q = this.J[j], i = q.hold.indexOf(v);
    this.unwait(j, v);
    if (i >= 0) { q.cor[i] = c; return; }
    q.hold.push(v); q.cor.push(c); v.hj.push(j); v.tk = this.time;
  }
  private drop(j: number, v: Vehicle) {
    const q = this.J[j], i = q.hold.indexOf(v);
    if (i >= 0) { q.hold.splice(i, 1); q.cor.splice(i, 1); }
    const k = v.hj.indexOf(j); if (k >= 0) v.hj.splice(k, 1);
  }
  private unwait(j: number, v: Vehicle) {
    const q = this.J[j], i = q.wv.indexOf(v);
    if (i >= 0) { q.wv.splice(i, 1); q.wc.splice(i, 1); q.wt.splice(i, 1); }
  }
  /** Let go of every box (despawned). */
  private dropAll(v: Vehicle) { while (v.hj.length) this.drop(v.hj[v.hj.length - 1], v); }
  /** Take a car off the road: its claims and its place in any queue at a box edge go with it. */
  private despawn(v: Vehicle) {
    v.on = false; this.active--; this.dropAll(v); v.yc = false;
    for (let j = 0; j < this.J.length; j++) if (this.J[j].wv.length) this.unwait(j, v);
  }
  /** The vehicle's corridor along its path from d0 to d1 (a path not known that far makes it take the whole box). */
  private corridor(v: Vehicle, d0: number, d1: number): Corridor {
    const n = Math.max(2, Math.ceil((d1 - d0) / 1.5) + 1), step = (d1 - d0) / (n - 1), hl = v.bus ? 6 : 2.18 * v.sz;
    const C = _cp, T = _ct; C.length = 0; T.length = 0;
    let all = v.bus ? false : v.next < 0, turn = 0;
    for (let i = 0; i < n; i++) { const [x, z] = this.pathAt(v, d0 + step * i); C.push(x, z, v.bus ? 2.1 : Math.min(2.6, Math.max(1.4, this.pw / 4))); }
    // tangents (from each point to the next; a stretch the path doesn't reach keeps the last one)
    let px = 0, pz = 1;
    for (let i = 0; i < n; i++) {
      const k = Math.min(i, n - 2), tx = C[k * 3 + 3] - C[k * 3], tz = C[k * 3 + 4] - C[k * 3 + 1], tl = Math.hypot(tx, tz);
      if (tl < 0.2) { if (i < n - 1) all = true; T.push(px, pz); continue; }
      if (i) turn += Math.abs(Math.atan2(px * tz / tl - pz * tx / tl, (px * tx + pz * tz) / tl));
      px = tx / tl; pz = tz / tl; T.push(px, pz);
    }
    const S = _cs; S.length = 0;
    const seg = (ax: number, az: number, bx: number, bz: number) => {
      // straight on from the last segment: extend it (most of a corridor is one or two straight runs)
      const m = S.length;
      if (m && S[m - 2] === ax && S[m - 1] === az) {
        const ux = S[m - 2] - S[m - 4], uz = S[m - 1] - S[m - 3], vx = bx - ax, vz = bz - az;
        if (Math.abs(ux * vz - uz * vx) < 1e-3 * Math.hypot(ux, uz) * Math.hypot(vx, vz) && ux * vx + uz * vz > 0) { S[m - 2] = bx; S[m - 1] = bz; return; }
      }
      S.push(ax, az, bx, bz);
    };
    let lx = 0, lz = 0;
    for (let i = 0; i < n; i++) {
      const cx = C[i * 3], cz = C[i * 3 + 1], ln = C[i * 3 + 2], tx = T[i * 2], tz = T[i * 2 + 1];
      const x = cx - tz * ln, z = cz + tx * ln; // in its lane, right of the path
      if (i) seg(lx, lz, x, z);
      const ix = i ? T[i * 2 - 2] : tx, iz = i ? T[i * 2 - 1] : tz;
      if (ix * tx + iz * tz < 0.995) {
        // a corner: the body is still lined up with the way in when it gets here (its heading lags), nose overhanging
        const ax = cx - iz * ln, az = cz + ix * ln;
        S.push(ax - ix * hl, az - iz * hl, ax + ix * hl, az + iz * hl, x - tx * hl, z - tz * hl, x + tx * hl, z + tz * hl, ax, az, x, z);
      }
      lx = x; lz = z;
    }
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (let i = 0; i < S.length; i += 2) { x0 = Math.min(x0, S[i]); x1 = Math.max(x1, S[i]); z0 = Math.min(z0, S[i + 1]); z1 = Math.max(z1, S[i + 1]); }
    // a turning body sweeps wider than its lane (a 12 m bus cuts the corner by ~2 m)
    const sweep = turn > 0.4 ? (v.bus ? 2.2 : 0.3) : v.bus ? 0.4 : 0;
    return { s: Float32Array.from(S), m: S.length / 4, w: (v.bus ? 1.3 : 0.92 * v.sx) + 0.5 + sweep, all, x0, z0, x1, z1 };
  }

  /**
   * Where the vehicle's nose would stop (path distance) behind the first other vehicle whose body is in its lane along
   * its path, looking up to `reach` metres ahead (oncoming traffic in the other lane skipped); 1e9 if none (pbV: who).
   */
  private pathBlock(v: Vehicle, reach: number): number {
    this.pbV = null;
    const ln = v.bus ? 2.1 : Math.min(2.6, Math.max(1.4, v.w / 4)), vw = v.bus ? 1.3 : 0.92 * v.sx, R = reach + 8;
    const near = _pb; near.length = 0;
    for (const o of this.V) if (o.on && o !== v && (o.x - v.x) ** 2 + (o.z - v.z) ** 2 < R * R) near.push(o);
    if (!near.length) return 1e9;
    let [qx, qz] = this.pathAt(v, 0.5);
    for (let d = 2; d <= reach; d += 1.5) {
      const [cx, cz] = this.pathAt(v, d), tl = Math.hypot(cx - qx, cz - qz);
      if (tl < 0.2) break;
      const tx = (cx - qx) / tl, tz = (cz - qz) / tl, sx = cx - tz * ln, sz = cz + tx * ln; qx = cx; qz = cz;
      for (const o of near) {
        const ox = Math.sin(o.yaw), oz = Math.cos(o.yaw);
        if (ox * tx + oz * tz < -0.3) continue;
        const hl = o.bus ? 6 : 2.3, hw = o.bus ? 1.3 : 0.92 * o.sx, rx = sx - o.x, rz = sz - o.z;
        const along = Math.max(-hl, Math.min(hl, rx * ox + rz * oz)), dx = rx - ox * along, dz = rz - oz * along;
        if (dx * dx + dz * dz < (hw + vw + 0.3) ** 2) { this.pbV = o; return d - 1.5; }
      }
    }
    return 1e9;
  }
  private pbV: Vehicle | null = null;
  /** Path distance at which the vehicle's path leaves box j (searching on from d, inside it). */
  private exitOf(v: Vehicle, d: number, j: number): number {
    let e = d; while (e < d + 40 && this.junctionAt(...this.pathAt(v, e)) === j) e += 1.5;
    return e;
  }
  /** A different box the path enters within `room` metres after e (at path distance baD), or −1. */
  private boxAfter(v: Vehicle, e: number, j: number, room: number): number {
    for (let k = e; k <= e + room; k += 1.5) { const b = this.junctionAt(...this.pathAt(v, k)); if (b >= 0 && b !== j) { this.baD = k; return b; } }
    return -1;
  }
  /**
   * May v take box j along corridor c now? Clears stale claims and waiters. Blocked by a holder's corridor, or by that
   * of anyone waiting longer at the edge; then v (if first in its lane) waits its turn the same way.
   */
  private mayTake(v: Vehicle, j: number, lead: number, d: number, c: Corridor): boolean {
    const q = this.J[j];
    // stale claims: the holder left or wandered off, or has stood still for a while short of the box (people on a
    // crosswalk in front of it, say) without being in any box it holds. (One in a box keeps what it took with that box:
    // a car held up between two boxes it took together would lose the second, and the pair locks.)
    for (let i = q.hold.length - 1; i >= 0; i--) {
      const o = q.hold[i];
      if (o === v) continue;
      if (!o.on || (o.x - q.x) ** 2 + (o.z - q.z) ** 2 > (q.r + 25) ** 2 || (o.idle > 4 && this.time - o.tk > 4 && !o.hj.some((b) => this.inBox(o, b)))) this.drop(j, o);
    }
    for (let i = q.wv.length - 1; i >= 0; i--) { const o = q.wv[i]; if (o === v || !o.on || this.time - q.wt[i] > 0.5) this.unwait(j, o); }
    let blk: Vehicle | null = null;
    for (let i = 0; !blk && i < q.hold.length; i++) if (q.hold[i] !== v && clash(c, q.cor[i])) blk = q.hold[i];
    // whoever has waited longer goes first (else a busy box can starve a car)
    for (let i = 0; !blk && i < q.wv.length; i++) if (q.wv[i].jw > v.jw + 0.5 && clash(c, q.wc[i])) blk = q.wv[i];
    if (!blk) return true;
    v.jbox = j; v.jblk = blk;
    if (lead > d) { q.wv.push(v); q.wc.push(c); q.wt.push(this.time); } // (first in its lane only)
    return false;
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
    // drop immediate back-and-forth (a stop reached at a dead end) so buses never reverse in place. The path is a loop
    // (it ends where it starts): drop the repeated end, clean, then clean again rotated by half so a spur at the
    // start/end seam (the first stop up a side road) is removed too — a bus used to spin 180° there across the other lane.
    if (path.length > 1 && path[path.length - 1] === path[0]) path.pop();
    const unspur = () => { for (let i = 1; i + 1 < path.length; i++) if (path[i - 1] === path[i + 1]) { path.splice(i, 2); i = Math.max(0, i - 2); } };
    unspur(); path.push(...path.splice(0, path.length >> 1)); unspur();
    if (path.length < 3) return null;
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
    this.px = px; this.pz = pz; this.dtNow = dt; this.time += dt;
    this.target = Math.round(this.maxCars * level);
    const g = this.road;
    // spawn / despawn cars around the player
    let tries = 2;
    if (this.active < this.target) for (const v of this.V) {
      if (v.bus || v.on) continue;
      if (tries-- <= 0 || this.active >= this.target) break;
      this.spawnCar(v, px, pz, peds);
    }
    for (const v of this.V) {
      if (!v.on) continue;
      v.held = v.speed > 3 ? 0 : v.held + dt;
      if (v.bus) { this.stepBus(v, dt, px, pz, peds); continue; }
      const d2 = (v.x - px) ** 2 + (v.z - pz) ** 2;
      if (d2 > KEEP * KEEP || (this.active > this.target + 2 && d2 > 200 * 200)) { this.despawn(v); continue; }
      this.stepCar(v, dt, px, pz, peds, g);
    }
  }

  private spawnCar(v: Vehicle, px: number, pz: number, peds: Pedestrians) {
    const g = this.road;
    const cand: number[] = [];
    g.grid.each(px, pz, 230, (i) => { const d2 = (g.x[i] - px) ** 2 + (g.z[i] - pz) ** 2; if (d2 > 70 * 70 && d2 < 230 * 230 && g.start[i + 1] > g.start[i]) cand.push(i); });
    if (!cand.length) return;
    // prefer the through roads (tertiary and up: College Ave, Campus Rd, Tower Rd, Feeney Way, University Ave, Thurston Ave…)
    let n = -1, k = -1;
    // (never in or just short of a junction box: a car that appears in one, or too close to stop for it, holds no
    // claim on it and can lock it with whoever does)
    const nearBox = (n: number) => this.J.some((q) => (q.x - g.x[n]) ** 2 + (q.z - g.z[n]) ** 2 < (q.r + 20) ** 2);
    for (let t = 0; t < 6; t++) {
      n = cand[Math.floor(this.rand() * cand.length)];
      k = g.start[n] + Math.floor(this.rand() * (g.start[n + 1] - g.start[n]));
      if (g.cls[k] >= 10 && !nearBox(n)) break;
    }
    if (nearBox(n)) return;
    // keep clear of other cars
    for (const o of this.V) if (o.on && (o.x - g.x[n]) ** 2 + (o.z - g.z[n]) ** 2 < 30 * 30) return;
    // and of people, round it and on the road it drives on at once (a car used to appear on top of someone crossing,
    // or too close to stop for them)
    const b0 = g.adj[k], el = Math.hypot(g.x[b0] - g.x[n], g.z[b0] - g.z[n]) || 1, ax = g.x[n] + (g.x[b0] - g.x[n]) / el * 12, az = g.z[n] + (g.z[b0] - g.z[n]) / el * 12;
    let ped = false;
    for (const [x, z] of [[g.x[n], g.z[n]], [ax, az]]) peds.grid.each(x, z, 8, (i) => { const p = peds.peds[i]; if ((p.rx - x) ** 2 + (p.rz - z) ** 2 < 8 * 8) ped = true; });
    if (ped) return;
    v.on = true; this.active++; this.dropAll(v); v.jw = 0; v.yc = false;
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
    // the turn after next was already picked (so the path check could see through it): use it
    const pk = v.nn; v.nn = -1;
    v.next = pk >= 0 && pk >= g.start[b] && pk < g.start[b + 1] && g.adj[pk] !== a ? pk : this.chooseNext(v.a, v.b, v.hx, v.hz);
    if (v.next >= 0) { const c = g.adj[v.next], ex = g.x[c] - g.x[b], ez = g.z[c] - g.z[b], el = Math.hypot(ex, ez) || 1; v.nn = this.chooseNext(b, c, ex / el, ez / el); }
  }
  /** Prefer going straight on bigger roads; never U-turn unless it's a dead end. */
  private chooseNext(from: number, n: number, hx: number, hz: number): number {
    const g = this.road, s0 = g.start[n], s1 = g.start[n + 1];
    let best = -1, bs = -1e9;
    for (let k = s0; k < s1; k++) {
      const nb = g.adj[k]; if (nb === from) continue;
      const ex = g.x[nb] - g.x[n], ez = g.z[nb] - g.z[n], el = Math.hypot(ex, ez) || 1;
      // keep circulating near the player: past 120 m, lean toward turns that head back
      const tx = this.px - g.x[n], tz = this.pz - g.z[n], tl = Math.hypot(tx, tz) || 1;
      const home = tl > 120 ? ((ex * tx + ez * tz) / (el * tl)) * 0.6 : 0;
      const sc = (ex * hx + ez * hz) / el + this.rand() * 0.8 + g.cls[k] * 0.03 + home;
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
        if ((v.x - px) ** 2 + (v.z - pz) ** 2 < 120 * 120) { this.despawn(v); return; }
        // the way back out is only taken once its start is clear (another car may have just turned there)
        // (and of people: it swings round into the other lane. Someone who stays there, it leaves to: it's out of sight)
        let ped = false; peds.grid.each(g.x[v.b], g.z[v.b], 6, (i) => { const p = peds.peds[i]; if ((p.rx - g.x[v.b]) ** 2 + (p.rz - g.z[v.b]) ** 2 < 6 * 6) ped = true; });
        if (ped && v.idle > 4) { this.despawn(v); return; }
        if (ped || this.V.some((o) => o.on && o !== v && (o.x - g.x[v.b]) ** 2 + (o.z - g.z[v.b]) ** 2 < 7 * 7)) { v.s = v.len - 0.01; v.speed = 0; break; }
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
    v.why = "";
    const ahead = (x: number, z: number, reach: number, width: number) => {
      const rx = x - v.x, rz = z - v.z, f = rx * fx + rz * fz;
      if (f < -half * 0.5 || f > reach) return -1;
      return Math.abs(rx * fz - rz * fx) < width ? f : -1;
    };
    // the player: cars never hit the player
    let pedD = 1e9; // nearest person/player/busy crosswalk stop ahead: don't take a junction beyond it yet
    let f = ahead(px, pz, 30, 2.4); if (f >= 0) { stopAt(f, 2.5, "player"); pedD = Math.min(pedD, f); }
    // other vehicles in the same lane and direction
    let lead = 1e9;
    // room: where its nose would come to a stop behind the nearest vehicle ahead (rv), for the junction check
    let room = 1e9, rv: Vehicle | null = null;
    for (const o of this.V) {
      if (!o.on || o === v) continue;
      if (Math.sin(o.yaw) * fx + Math.cos(o.yaw) * fz < 0.3) continue;
      f = ahead(o.x, o.z, 35, 1.6);
      if (f > 0) { const oh = o.bus ? 6 : 2.3; stopAt(f - oh, 2.5, "follow"); lead = Math.min(lead, f); if (f - oh - 2.5 < room) { room = f - oh - 2.5; rv = o; } }
    }
    const laneLead = lead; // (same-lane leader only: who is first in line at a junction)
    // anyone on the path ahead, round bends and through junctions too (the straight-ahead check above misses a car
    // stopped just past a turn); oncoming traffic in the other lane is skipped
    const near = _near; near.length = 0;
    for (const o of this.V) if (o.on && o !== v && (o.x - v.x) ** 2 + (o.z - v.z) ** 2 < 32 * 32 && (o.x - v.x) * fx + (o.z - v.z) * fz > 0) near.push(o);
    if (near.length) {
      const ln = v.bus ? 2.1 : Math.min(2.6, Math.max(1.4, v.w / 4)), vw = v.bus ? 1.3 : 0.92 * v.sx, reach = 34; // far enough to see the space past a junction (see junctionGate)
      let [qx, qz] = this.pathAt(v, 0.5);
      for (let d = 2; d <= reach; d += 1.5) {
        const [cx, cz] = this.pathAt(v, d), tl = Math.hypot(cx - qx, cz - qz);
        if (tl < 0.2) break; // the path ends here (dead end, or the route isn't chosen yet)
        const tx = (cx - qx) / tl, tz = (cz - qz) / tl;
        const sx = cx - tz * ln, sz = cz + tx * ln; qx = cx; qz = cz;
        let hitD = -1, hit: Vehicle | null = null;
        for (const o of near) {
          const ox = Math.sin(o.yaw), oz = Math.cos(o.yaw);
          if (ox * tx + oz * tz < -0.3) continue;
          const hl = o.bus ? 6 : 2.3, hw = o.bus ? 1.3 : 0.92 * o.sx, rx = sx - o.x, rz = sz - o.z;
          const along = Math.max(-hl, Math.min(hl, rx * ox + rz * oz)), dx = rx - ox * along, dz = rz - oz * along;
          if (dx * dx + dz * dz < (hw + vw + 0.3) ** 2) { hitD = d; hit = o; break; }
        }
        if (hitD > 0) { stopAt(hitD, 1.5, "path"); if (hitD - 1.5 < room) { room = hitD - 1.5; rv = hit; } break; }
      }
    }
    // pedestrians anywhere in the lane ahead
    const cx = v.x + fx * 9, cz = v.z + fz * 9;
    // (held 6 s: only people actually in its path count; someone waiting at the kerb beside it would wait for it forever)
    const pw = v.held > 6 ? (v.bus ? 1.3 : 0.92 * v.sx) + 0.3 : 1.7;
    let pedQ = -1; // nearest person in its path (where its turn at a crossing is taken, if it comes to that)
    // (someone walking toward its lane counts from further out: they may be about to step in front of it)
    const narrow = pw < 1.7, sx = fz, sz = -fx, bend = _bend; bend.length = 0;
    peds.grid.each(cx, cz, 10, (i) => {
      const p = peds.peds[i]; let q = ahead(p.rx, p.rz, 16, pw);
      if (q < 0 && narrow && p.mv) { const l = (p.rx - v.x) * sx + (p.rz - v.z) * sz; if (l * (p.hx * sx + p.hz * sz) < 0) q = ahead(p.rx, p.rz, 16, 2.6); }
      if (q >= 0) { stopAt(q, 2, "ped"); pedD = Math.min(pedD, q); if (pedQ < 0 || q < pedQ) pedQ = q; }
      else if ((p.rx - v.x) * fx + (p.rz - v.z) * fz > 0) bend.push(p.rx, p.rz);
    });
    // and anyone on its path round a bend or a turn (the straight look above sees them too late to stop)
    if (bend.length && pedQ < 0) {
      const ln = v.bus ? 2.1 : Math.min(2.6, Math.max(1.4, v.w / 4));
      let [qx, qz] = this.pathAt(v, 0.5);
      walk: for (let d = 2; d <= 16; d += 1.5) {
        const [ux, uz] = this.pathAt(v, d), tl = Math.hypot(ux - qx, uz - qz);
        if (tl < 0.2) break;
        const tx = (ux - qx) / tl, tz = (uz - qz) / tl, ox = ux - tz * ln, oz = uz + tx * ln; qx = ux; qz = uz;
        for (let k = 0; k < bend.length; k += 2) if ((bend[k] - ox) ** 2 + (bend[k + 1] - oz) ** 2 < pw * pw) { stopAt(d, 2, "ped"); pedD = Math.min(pedD, d); pedQ = d; break walk; }
      }
    }
    // crosswalks: slow down; stop while someone is on or beside it (a car already in a junction box gives up waiting
    // sooner: everyone else at the junction is waiting on it)
    const inJ = this.junctionAt(v.x, v.z) >= 0;
    let cwQ = -1; // nearest busy crosswalk it stops at
    this.cross.each(cx, cz, 14, (i) => {
      const x = this.crossX[i], z = this.crossZ[i], q = ahead(x, z, 22, 5);
      if (q < 0) return;
      lim = Math.min(lim, 4.2 + q * 0.25);
      // (once it has taken its turn, people waiting at the kerb don't count: only those still on the crossing)
      let busy = false;
      peds.grid.each(x, z, 4, (k) => { const p = peds.peds[k]; if ((p.rx - x) ** 2 + (p.rz - z) ** 2 < 4.5 * 4.5 && (!v.yc || this.inYield(v, p.rx, p.rz))) busy = true; });
      // a steady stream of people beside a crosswalk would hold traffic for ever: after 10 s the car edges on (it still
      // stops for anyone in its lane, and people wait at the kerb for a moving car)
      if (busy && v.held < (inJ ? 3 : 10)) { stopAt(q, 3, "crosswalk"); pedD = Math.min(pedD, q); if (cwQ < 0 || q < cwQ) cwQ = q; }
    });
    this.yieldTurn(v, half, pedQ, cwQ, peds);
    // junctions: one vehicle in a box at a time. Last, so a car held up by people or the player doesn't take a box it
    // can't use yet (it would hold everyone else up with it)
    const jd = this.junctionGate(v, half, room, rv, laneLead, pedD); if (jd >= 0) stopAt(jd, 0.5, "junction");
    v.idle = v.speed < 0.1 ? v.idle + this.dtNow : 0;
    return lim;
  }

  /**
   * Cars and people take turns at a crossing: a vehicle held YIELD_AFTER s by people ahead (pedQ: the nearest in its
   * path, cwQ: a busy crosswalk it stops at; −1 if none) claims the road in front of it, kerb to kerb, so no one else
   * steps out; those already crossing finish and it drives on. The claim ends once its tail is past the box, after 20 s,
   * or once it has stood 2 s with the crossing clear (something else holds it up: a junction ahead, the car in front —
   * people shouldn't wait at the kerb for a car that isn't going).
   */
  private yieldTurn(v: Vehicle, half: number, pedQ: number, cwQ: number, peds: Pedestrians) {
    const dt = this.dtNow, byPeople = v.why === "ped" || v.why === "crosswalk";
    if (v.yc) {
      const along = (v.x - v.yx) * v.yfx + (v.z - v.yz) * v.yfz;
      let on = false;
      if (v.speed < 0.5) {
        const m = (v.y0 + v.y1) / 2, ml = (v.ylo + v.yhi) / 2, cx = v.yx + v.yfx * m + v.yfz * ml, cz = v.yz + v.yfz * m - v.yfx * ml;
        peds.grid.each(cx, cz, (v.y1 - v.y0) / 2 + (v.yhi - v.ylo) / 2, (i) => { const p = peds.peds[i]; if (!on && this.inYield(v, p.rx, p.rz)) on = true; });
      }
      v.yo = v.speed >= 0.5 || on ? 0 : v.yo + dt;
      if (along - half > v.y1 || this.time - v.yt > 20 || v.yo > 2) { v.yc = false; v.ycool = this.time + 8; }
      return;
    }
    if (!byPeople || v.held < YIELD_AFTER || this.time < v.ycool) return;
    const q = Math.max(pedQ, cwQ); if (q < 0) return;
    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw), lane = v.bus ? 2.1 : Math.min(2.6, Math.max(1.4, v.w / 4));
    v.yc = true; v.yt = this.time; v.yo = 0;
    v.yx = v.x; v.yz = v.z; v.yfx = fx; v.yfz = fz;
    // kerb to kerb: placeCar puts it `lane` off the centre line to its (−fz, fx) side, so the road spans lane ± w/2 to
    // the other; at least its own body's width plus a step on its kerb side (a narrow road's lane runs to the kerb,
    // and someone waiting there beside its bonnet is in its way)
    const hw = v.bus ? 1.3 : 0.92 * v.sx;
    v.ylo = Math.min(lane - v.w / 2, -hw - 0.6) - 0.2; v.yhi = lane + v.w / 2 + 0.2;
    v.y0 = half - 1; v.y1 = Math.min(28, Math.max(half + 8, q + 4.5));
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

const _inn: number[] = [], _cb: number[] = [], _ca: number[] = [], _ce: number[] = [], _cc: (Corridor | null)[] = [];
const _cp: number[] = [], _ct: number[] = [], _cs: number[] = [];
/** Squared distance from (x,z) to the segment a→b. */
function ptSeg2(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const ux = bx - ax, uz = bz - az, L = ux * ux + uz * uz || 1e-9, t = Math.max(0, Math.min(1, ((x - ax) * ux + (z - az) * uz) / L));
  return (ax + ux * t - x) ** 2 + (az + uz * t - z) ** 2;
}
/** Do two corridors touch (two of their segments closer than both half-widths)? */
function clash(A: Corridor, B: Corridor): boolean {
  if (A.all || B.all) return true;
  const lim = A.w + B.w, l2 = lim * lim, a = A.s, b = B.s;
  if (A.x0 - lim > B.x1 || B.x0 - lim > A.x1 || A.z0 - lim > B.z1 || B.z0 - lim > A.z1) return false;
  for (let i = 0; i < A.m * 4; i += 4) {
    const ax = a[i], az = a[i + 1], bx = a[i + 2], bz = a[i + 3];
    const sx0 = Math.min(ax, bx) - lim, sx1 = Math.max(ax, bx) + lim, sz0 = Math.min(az, bz) - lim, sz1 = Math.max(az, bz) + lim;
    if (sx0 > B.x1 || sx1 < B.x0 || sz0 > B.z1 || sz1 < B.z0) continue;
    for (let k = 0; k < B.m * 4; k += 4) {
      const cx = b[k], cz = b[k + 1], dx = b[k + 2], dz = b[k + 3];
      if (Math.max(cx, dx) < sx0 || Math.min(cx, dx) > sx1 || Math.max(cz, dz) < sz0 || Math.min(cz, dz) > sz1) continue;
      // crossing segments, else the nearest end to the other segment
      const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
      const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
      if (Math.min(ptSeg2(ax, az, cx, cz, dx, dz), ptSeg2(bx, bz, cx, cz, dx, dz), ptSeg2(cx, cz, ax, az, bx, bz), ptSeg2(dx, dz, ax, az, bx, bz)) < l2) return true;
    }
  }
  return false;
}
const _near: Vehicle[] = [], _pb: Vehicle[] = [];
const _bend: number[] = [];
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
