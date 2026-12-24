/**
 * Pedestrians: a pool of instanced low-poly students walking the real footway graph around the player.
 * Two InstancedMeshes (near / far LOD); posing (leg + arm swing, knees, sitting, umbrella arm) is in the vertex shader.
 */
import * as THREE from "three";
import type { World } from "../world";
import { Grid, nearestNode, field, type Graph, type Spot, type Entrance, type WeatherNow } from "./data";
import { personNear, personFar } from "./geo";
import { personMaterials, inst4, PERSON_ATTRS } from "./shaders";
import { RIG } from "../../avatar_rig";

const SCALE = 0.76; // Avatar.SCALE: body units → metres (≈ 1.78 m tall)
const ORIGIN = 0.95 * SCALE; // body pivot height above the shoes (Avatar body.position.y)
const NEAR = 45, FAR = 180, KEEP = 205, SPAWN_R = 175;

const enum M { Off, Walk, Leg, Sit, Idle }
const enum Then { Node, Enter, Sit, Idle }
const enum Goal { Wander, Door, Bench }

export const hex = (s: string) => { const c = new THREE.Color(s); return [c.r, c.g, c.b] as const; };
export const TOPS = ["#b31b1b", "#1f2a44", "#222222", "#8a8d91", "#2f4f3a", "#6b2a33", "#c8b79a", "#5a5f3a", "#e9e6df", "#7fa7c9", "#c99a2e", "#4b3b6b", "#d98aa0", "#3a6ea5", "#9b3d2a", "#556b78", "#2d2d33", "#a3a7ad"].map(hex);
export const PUFFERS = ["#151515", "#151515", "#1d2638", "#3b4a2c", "#5a1f2a", "#b9a07a", "#9aa0a6", "#c4561d", "#1f6f6b", "#e8e4dc", "#2e3a59", "#6e2f8a"].map(hex);
const SPORT = ["#e8452c", "#1aa3c9", "#f2c12e", "#22252b", "#e9e6df", "#8bc34a", "#ff6f91"].map(hex);
export const PANTS = ["#2b3a55", "#3c4f73", "#1d1d22", "#c9b89a", "#5c5c62", "#4a3c30", "#6b7280", "#22324d", "#1d1d22", "#7a6a55"].map(hex);
export const ACC = ["#141414", "#141414", "#1f2a44", "#7a1a1a", "#2f4f3a", "#5a5a5a", "#c9a227", "#3a6ea5", "#b31b1b", "#d9d4c7"].map(hex);
export const pick = <T>(a: readonly T[], r: number) => a[Math.min(a.length - 1, Math.floor(r * a.length))];

class Ped {
  m = M.Off; x = 0; z = 0; y = 0; yaw = 0; hx = 0; hz = -1;
  /** Where the body is drawn: the path position plus the keep-right / side-step offset (what vehicles look out for). */
  rx = 0; rz = 0;
  /** Walking (not waiting, sitting or idling) this frame. */
  mv = false;
  a = 0; b = 0; s = 0; len = 1; ya = 0; yb = 0;
  // straight leg off the graph (to a door / bench, or from a door to the footway)
  lx0 = 0; lz0 = 0; ly0 = 0; lx1 = 0; lz1 = 0; ly1 = 0; lt = 0; lL = 1; then = Then.Node; thenId = 0;
  speed = 1.3; phase = 0; amp = 0; sit = 0; timer = 0; lane = 0.4; avoid = 0; sitYaw = 0;
  goal = Goal.Wander; gx = 0; gz = 0; gNode = -1; gId = -1; steps = 0; leaving = false;
  hist = new Int32Array(6).fill(-1); hi = 0;
  wait = 0; // seconds spent waiting at the kerb for a vehicle
  back = false; // turned back from a standing vehicle: pause at the next node (else they walk straight back to it)
  yw = 0; // seconds waiting at the kerb for a vehicle's turn at a crossing (< 0: went anyway, ignores turns a while)
  jog = false; flags = 0; sc = 1; st = 0; hw = 0;
  top = [0, 0, 0] as readonly number[]; pants = [0, 0, 0] as readonly number[]; acc = [0, 0, 0] as readonly number[]; skin = 0;
}

export interface PedCtx {
  world: World; foot: Graph; spots: Spot[]; spotW: () => Float32Array;
  entrances: Entrance[]; entGrid: Grid; benches: [number, number, number][];
}

export class Pedestrians {

  /** Push a circle (the player) out of nearby students (r 0.3); seated students count too. */
  pushOut(pos: { x: number; z: number }, r: number): boolean {
    let moved = false; const R = r + 0.3;
    for (const p of this.peds) {
      if (p.m === M.Off) continue;
      const dx = pos.x - p.x, dz = pos.z - p.z, d2 = dx * dx + dz * dz;
      if (d2 >= R * R) continue;
      const d = Math.sqrt(d2) || 1e-4, k = (R - d) / d;
      pos.x += (d2 ? dx : 1) * k; pos.z += (d2 ? dz : 0) * k; moved = true;
    }
    return moved;
  }
  /** Someone seated (or walking the last leg to a seat) within r of (x, z). */
  sittingNear(x: number, z: number, r: number): boolean {
    for (const p of this.peds) {
      if (p.m === M.Sit && (p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
      if (p.m === M.Leg && p.then === Then.Sit && (p.lx1 - x) ** 2 + (p.lz1 - z) ** 2 < r * r) return true;
    }
    return false;
  }
  readonly near: THREE.InstancedMesh;
  readonly far: THREE.InstancedMesh;
  readonly peds: Ped[] = [];
  /** Active pedestrians' drawn positions (rx, rz) bucketed in 8 m cells (cars query it at crosswalks). */
  readonly grid = new Grid(8);
  /** Vehicles (set by CampusLife): walkers wait rather than step into a car's or bus's path. */
  cars: { blocks(x: number, z: number, r: number, look?: number): boolean; yields(x0: number, z0: number, x1: number, z1: number): boolean } | null = null;
  target = 0; active = 0;
  private rand = Math.random;
  private cand = new Int32Array(0); private candW = new Float32Array(0); private candN = 0; private candX = 1e9; private candZ = 1e9; private candT = 0; private meanField = 0.5;
  private entNode: Int32Array; private benchNode: Int32Array; private seatUsed: Uint8Array;
  private lastPX = 1e9; private lastPZ = 1e9;
  private change = 0;
  private filling = false;
  private wx: WeatherNow | null = null;

  constructor(private c: PedCtx, readonly max: number, shadows: boolean) {
    const { mat, depth } = personMaterials();
    const mk = (geo: THREE.BufferGeometry, shadow: boolean) => {
      for (const n of PERSON_ATTRS) geo.setAttribute(n, inst4(max));
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = shadows;
      m.customDepthMaterial = depth; m.name = "life-people";
      return m;
    };
    this.near = mk(personNear(), shadows);
    this.far = mk(personFar(), false);
    for (let i = 0; i < max; i++) this.peds.push(new Ped());
    this.entNode = new Int32Array(c.entrances.length).fill(-2);
    this.benchNode = new Int32Array(c.benches.length).fill(-2);
    this.seatUsed = new Uint8Array(c.benches.length * 2);
  }

  // ───────────── population ─────────────
  /** level: foot-traffic 0..1 (clock × weather); change: class-change pulse 0..1. */
  update(dt: number, px: number, pz: number, level: number, change: number, wx: WeatherNow) {
    this.change = change; this.wx = wx;
    const jumped = Math.hypot(px - this.lastPX, pz - this.lastPZ) > 60;
    this.lastPX = px; this.lastPZ = pz;
    if ((this.candT -= dt) <= 0 || Math.hypot(px - this.candX, pz - this.candZ) > 15 || jumped) this.refreshCandidates(px, pz);
    this.target = Math.round(this.max * Math.min(1, level * Math.min(1, Math.max(0.2, 0.3 + 0.9 * this.meanField))));
    if (jumped) for (const p of this.peds) if (p.m !== M.Off) this.despawn(p);
    // spawn toward the target: instantly after a jump/first frame, otherwise a few per frame
    let deficit = this.target - this.active;
    if (jumped || this.active === 0) this.filling = true;
    const initial = this.filling;
    // first fill / after a teleport: 60 a frame (spreads the one-off door look-ups); then a trickle
    let budget = Math.min(deficit, initial ? 60 : Math.max(2, Math.ceil(deficit * 0.05)));
    for (let i = 0; i < this.max && budget > 0; i++) if (this.peds[i].m === M.Off) { if (this.spawn(this.peds[i], px, pz, initial)) budget--; }
    if (this.active >= this.target) this.filling = false;
    // over target: some walkers make for a door
    deficit = this.target - this.active;
    if (deficit < -4 && this.rand() < 0.3) { const p = this.peds[Math.floor(this.rand() * this.max)]; if (p.m === M.Walk && !p.leaving) { p.leaving = true; this.newGoal(p); } }

    this.grid.clear();
    for (let i = 0; i < this.max; i++) {
      const p = this.peds[i]; if (p.m === M.Off) continue;
      this.step(p, dt, px, pz);
      if ((p.m as M) === M.Off) continue;
      if ((p.x - px) ** 2 + (p.z - pz) ** 2 > KEEP * KEEP) { this.despawn(p); continue; }
      this.drawn(p);
      this.grid.add(p.rx, p.rz, i);
    }
  }

  private despawn(p: Ped) {
    if (p.m === M.Off) return;
    if (p.goal === Goal.Bench && p.gId >= 0) this.seatUsed[p.gId] = 0;
    p.goal = Goal.Wander; p.gId = -1;
    p.m = M.Off; this.active--;
  }

  private refreshCandidates(px: number, pz: number) {
    const g = this.c.foot, w = this.c.spotW();
    this.candX = px; this.candZ = pz; this.candT = 5;
    if (this.cand.length < 4096) { this.cand = new Int32Array(8192); this.candW = new Float32Array(8192); }
    let n = 0, acc = 0, fsum = 0;
    g.grid.each(px, pz, SPAWN_R, (i) => {
      const d2 = (g.x[i] - px) ** 2 + (g.z[i] - pz) ** 2;
      if (d2 > SPAWN_R * SPAWN_R || n >= this.cand.length) return;
      const f = field(this.c.spots, w, g.x[i], g.z[i]);
      fsum += f; acc += 0.1 + f;
      this.cand[n] = i; this.candW[n] = acc; n++;
    });
    this.candN = n; this.meanField = n ? fsum / n : 0;
  }
  private sampleNode(): number {
    const n = this.candN; if (!n) return -1;
    const r = this.rand() * this.candW[n - 1];
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.candW[mid] < r) lo = mid + 1; else hi = mid; }
    return this.cand[lo];
  }

  private dress(p: Ped) {
    const r = this.rand, wx = this.wx!;
    const night = wx.night > 0.6;
    p.jog = !wx.raining && r() < (night ? 0.015 : 0.05);
    p.speed = p.jog ? 2.6 + r() * 0.7 : 1.2 + r() * 0.3;
    p.sc = 0.92 + r() * 0.13;
    p.skin = Math.floor(r() * 6);
    p.lane = 0.25 + r() * 0.45;
    const cold = Math.min(0.85, Math.max(0, (9 - wx.tempC) / 11));
    const puffer = !p.jog && r() < cold;
    const beanie = r() < Math.min(0.65, Math.max(0, (4 - wx.tempC) / 8)) * (p.jog ? 0.6 : 1);
    const umbrella = !p.jog && wx.raining && r() < 0.7;
    const pack = !p.jog && r() < (night ? 0.4 : 0.72);
    p.flags = (umbrella ? 1 : 0) | (beanie ? 2 : 0) | (pack ? 4 : 0) | (puffer ? 8 : 0);
    // clothes for the weather: tees and shorts when warm, hoodies / jackets / crewnecks otherwise (puffers above)
    const warm = Math.min(1, Math.max(0, (wx.tempC - 15) / 9));
    const top = p.jog ? (r() < 0.7 + warm * 0.3 ? 2 : 0) : r() < warm * 0.75 ? 2 : pick([0, 0, 0, 1, 1, 3], r());
    const shorts = !puffer && (p.jog ? wx.tempC > 6 : r() < warm * 0.7);
    p.st = top | (shorts ? 4 : 0) | (r() < 0.35 ? 8 : 0);
    // hair: style (geo.ts PED_HAIR) and colour, darker hair more likely with darker skin
    const dark = p.skin >= 3;
    p.hw = Math.floor(r() * 5) + 8 * (dark ? (r() < 0.85 ? 0 : 1) : pick([0, 1, 1, 2, 2, 3, 4, 4, 5, 6], r()));
    p.top = p.jog ? pick(SPORT, r()) : puffer ? pick(PUFFERS, r()) : pick(TOPS, r());
    p.pants = p.jog ? (r() < 0.6 ? PANTS[2] : PANTS[4]) : pick(PANTS, r());
    p.acc = pick(ACC, r());
    p.leaving = false; p.back = false; p.wait = 0; p.yw = 0; p.avoid = 0; p.sit = 0; p.amp = 0; p.phase = r() * 6.28; p.steps = 0; p.hist.fill(-1);
  }

  private spawn(p: Ped, px: number, pz: number, initial: boolean): boolean {
    const g = this.c.foot;
    this.dress(p);
    // out of a door: people leaving class / dorms (more during class changes)
    if (this.rand() < (initial ? 0.12 : 0.3 + 0.5 * this.change)) {
      const e = this.pickEntrance(px, pz, initial ? 0 : 25, SPAWN_R - 10);
      if (e >= 0) {
        const E = this.c.entrances[e], n = this.entNode[e];
        this.activate(p);
        this.startLeg(p, E.x, E.z, g.x[n], g.z[n], g.y[n], Then.Node, n);
        p.yaw = Math.atan2(-p.hx, -p.hz);
        this.newGoal(p);
        return true;
      }
    }
    let node = -1;
    for (let t = 0; t < 6; t++) {
      node = this.sampleNode(); if (node < 0) return false;
      if (initial || (g.x[node] - px) ** 2 + (g.z[node] - pz) ** 2 > 110 * 110) break;
    }
    if (node < 0 || g.start[node + 1] === g.start[node]) return false;
    const k = g.start[node] + Math.floor(this.rand() * (g.start[node + 1] - g.start[node]));
    this.setEdge(p, node, g.adj[k]); p.s = this.rand() * p.len;
    this.place(p);
    // (not in a vehicle's footprint or the road it covers in the next 1.5 s: someone used to appear in front of a car)
    if (this.cars?.blocks(p.x, p.z, 1.2, 1.5)) return false;
    this.activate(p);
    p.yaw = Math.atan2(-p.hx, -p.hz);
    this.newGoal(p);
    if (initial && this.rand() < 0.08) this.idle(p, 3 + this.rand() * 15);
    return true;
  }
  private activate(p: Ped) { p.m = M.Walk; this.active++; }

  // ───────────── goals ─────────────
  private newGoal(p: Ped) {
    if (p.goal === Goal.Bench && p.gId >= 0) this.seatUsed[p.gId] = 0;
    p.goal = Goal.Wander; p.gId = -1; p.steps = 0;
    const r = this.rand(), g = this.c.foot;
    const pDoor = p.leaving ? 1 : p.jog ? 0 : 0.22 + 0.45 * this.change;
    const pBench = p.jog || this.wx!.raining || this.wx!.tempC < 3 ? 0 : 0.12;
    if (r < pDoor) {
      const e = this.pickEntrance(p.x, p.z, 0, 130);
      if (e >= 0) { p.goal = Goal.Door; p.gId = e; p.gNode = this.entNode[e]; p.gx = g.x[p.gNode]; p.gz = g.z[p.gNode]; return; }
    } else if (r < pDoor + pBench) {
      const s = this.pickSeat(p.x, p.z);
      if (s >= 0) { p.goal = Goal.Bench; p.gId = s; this.seatUsed[s] = 1; p.gNode = this.benchNode[s >> 1]; p.gx = g.x[p.gNode]; p.gz = g.z[p.gNode]; return; }
    }
    // wander toward a busy spot nearby
    for (let t = 0; t < 4; t++) {
      const n = this.sampleNode(); if (n < 0) break;
      const d = Math.hypot(g.x[n] - p.x, g.z[n] - p.z);
      if (d > 35 || t === 3) { p.gNode = n; p.gx = g.x[n]; p.gz = g.z[n]; return; }
    }
    p.gNode = -1; p.gx = p.x + (this.rand() - 0.5) * 200; p.gz = p.z + (this.rand() - 0.5) * 200;
  }

  /** A real (non-service) entrance with a clear walk from the footway to the door. */
  private pickEntrance(x: number, z: number, rMin: number, rMax: number): number {
    const ids: number[] = [];
    this.c.entGrid.each(x, z, rMax, (i) => { const e = this.c.entrances[i], d2 = (e.x - x) ** 2 + (e.z - z) ** 2; if (d2 < rMax * rMax && d2 >= rMin * rMin) ids.push(i); });
    for (let t = 0; t < 5 && ids.length; t++) {
      const i = ids[Math.floor(this.rand() * ids.length)];
      if (this.entNode[i] === -2) this.entNode[i] = this.approach(this.c.entrances[i].x, this.c.entrances[i].z, true);
      if (this.entNode[i] >= 0 && (this.c.entrances[i].main || this.rand() < 0.6)) return i;
    }
    return -1;
  }
  private pickSeat(x: number, z: number): number {
    const B = this.c.benches;
    for (let i = 0; i < B.length; i++) {
      if ((B[i][0] - x) ** 2 + (B[i][1] - z) ** 2 > 120 * 120) continue;
      for (let s = 0; s < 2; s++) {
        const k = i * 2 + s; if (this.seatUsed[k]) continue;
        if (this.benchNode[i] === -2) this.benchNode[i] = this.approach(B[i][0], B[i][1], false);
        if (this.benchNode[i] >= 0) return k;
      }
    }
    return -1;
  }
  /** Nearest footway node from which (x, z) is reachable in a straight line without crossing a wall. */
  private approach(x: number, z: number, door: boolean): number {
    const g = this.c.foot, B = this.c.world.buildings;
    const best: [number, number][] = [];
    g.grid.each(x, z, 24, (i) => { const d = Math.hypot(g.x[i] - x, g.z[i] - z); if (d < 24) best.push([d, i]); });
    best.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < Math.min(6, best.length); k++) {
      const [d, i] = best[k];
      if (g.start[i + 1] === g.start[i]) continue;
      const t = B.segmentHit(g.x[i], g.z[i], x, z, g.y[i] + 1);
      if ((1 - t) * d < (door ? 1.6 : 0.05)) return i;
    }
    return -1;
  }

  // ───────────── motion ─────────────
  private setEdge(p: Ped, a: number, b: number) {
    const g = this.c.foot;
    p.a = a; p.b = b; p.s = 0;
    const dx = g.x[b] - g.x[a], dz = g.z[b] - g.z[a], L = Math.hypot(dx, dz) || 0.01;
    p.len = L; p.hx = dx / L; p.hz = dz / L; p.ya = g.y[a]; p.yb = g.y[b];
    p.hist[p.hi] = a; p.hi = (p.hi + 1) % p.hist.length;
  }
  private startLeg(p: Ped, x0: number, z0: number, x1: number, z1: number, y1: number, then: Then, id: number) {
    const T = this.c.world.terrain;
    p.m = M.Leg; p.lx0 = x0; p.lz0 = z0; p.ly0 = T.heightAt(x0, z0); p.lx1 = x1; p.lz1 = z1; p.ly1 = then === Then.Node ? y1 : T.heightAt(x1, z1);
    p.lL = Math.hypot(x1 - x0, z1 - z0) || 0.01; p.lt = 0; p.then = then; p.thenId = id;
    p.hx = (x1 - x0) / p.lL; p.hz = (z1 - z0) / p.lL;
    p.x = x0; p.z = z0; p.y = p.ly0;
  }
  private idle(p: Ped, t: number) { p.m = M.Idle; p.timer = t; }

  private choose(p: Ped, from: number): number {
    const g = this.c.foot, s0 = g.start[from], s1 = g.start[from + 1];
    if (s1 - s0 === 1) return g.adj[s0];
    const fx = g.x[from], fz = g.z[from], dgx = p.gx - fx, dgz = p.gz - fz, dl = Math.hypot(dgx, dgz) || 1;
    let best = g.adj[s0], bs = -1e9;
    for (let k = s0; k < s1; k++) {
      const nb = g.adj[k], ex = g.x[nb] - fx, ez = g.z[nb] - fz, el = Math.hypot(ex, ez) || 1;
      let sc = (ex * dgx + ez * dgz) / (el * dl) + this.rand() * 0.55;
      if (nb === p.a) sc -= 2.5;
      for (let h = 0; h < p.hist.length; h++) if (p.hist[h] === nb) { sc -= 1.2; break; }
      if (sc > bs) { bs = sc; best = nb; }
    }
    return best;
  }

  private arrive(p: Ped, node: number) {
    const g = this.c.foot;
    p.steps++;
    if (p.goal !== Goal.Wander && node === p.gNode) {
      if (p.goal === Goal.Door) { const E = this.c.entrances[p.gId]; this.startLeg(p, g.x[node], g.z[node], E.x, E.z, 0, Then.Enter, p.gId); return; }
      const [bx, bz, deg] = this.c.benches[p.gId >> 1], th = -THREE.MathUtils.degToRad(deg), lx = (p.gId & 1 ? 0.42 : -0.42), lz = 0.12;
      const sx = bx + lx * Math.cos(th) + lz * Math.sin(th), sz = bz - lx * Math.sin(th) + lz * Math.cos(th);
      p.sitYaw = th;
      this.startLeg(p, g.x[node], g.z[node], sx, sz, 0, Then.Sit, p.gId); return;
    }
    if (p.back) { p.back = false; this.setEdge(p, node, this.choose(p, node)); this.idle(p, 5 + this.rand() * 4); return; }
    const dg = Math.hypot(p.gx - g.x[node], p.gz - g.z[node]);
    if ((p.goal === Goal.Wander && dg < 10) || p.steps > 90) {
      if (p.goal === Goal.Wander && !p.jog && this.rand() < 0.18) { this.newGoal(p); this.setEdge(p, node, this.choose(p, node)); this.idle(p, 3 + this.rand() * 12); return; }
      this.newGoal(p);
    }
    this.setEdge(p, node, this.choose(p, node));
  }

  private step(p: Ped, dt: number, px: number, pz: number) {
    const g = this.c.foot;
    let moving = true;
    // player avoidance: step aside (lateral offset) when they come within ~2.5 m, fully by 1.5 m
    const tx = px - p.x, tz = pz - p.z, dP = Math.hypot(tx, tz);
    let want = 0, slow = 1;
    if (dP < 2.6 && (p.m === M.Walk || p.m === M.Leg) && tx * p.hx + tz * p.hz > -0.6) {
      const lat = tx * -p.hz + tz * p.hx; // player's offset to my right
      want = -(lat >= 0 ? 1 : -1) * 1.25 * Math.min(1, (2.6 - dP) / 1.1);
      if (dP < 1.1) slow = 0.6;
    }
    p.avoid += (want - p.avoid) * Math.min(1, dt * 4);
    // traffic: don't step into a moving vehicle's path (the road it covers in the next ~1 s) or into a standing one; if
    // already in a path, keep going to clear it. A standing vehicle is waited out for 8 s at most (it may be waiting for
    // us): then they turn back and wait a little at the last corner (they used to walk through it). Checked where the
    // body is drawn (keep-right offset in).
    // A vehicle that has waited its turn at a crossing claims it: people not on it yet wait at the kerb, those on it
    // walk on and clear it (Traffic.yields). After 15 s they go anyway (the car still stops for them).
    const C = this.cars;
    if (C && (p.m === M.Walk || p.m === M.Leg)) {
      this.drawn(p);
      const ox = p.rx, oz = p.rz, qx = ox + p.hx * 0.9, qz = oz + p.hz * 0.9;
      let kerb = false;
      if (p.yw < 0) p.yw = Math.min(0, p.yw + dt);
      else if (C.yields(ox, oz, qx, qz)) { p.yw += dt; if (p.yw > 15) p.yw = -6; else kerb = true; }
      else p.yw = 0;
      const body = C.blocks(qx, qz, 0.35, 0);
      if (kerb) { slow = 0; moving = false; }
      else if (!(body || C.blocks(qx, qz, 0.35)) || C.blocks(ox, oz, 0.3)) p.wait = 0;
      else if (!body || p.wait < 8) { p.wait += dt; slow = 0; moving = false; }
      else if (p.m === M.Walk) { p.wait = 0; p.back = true; const s = p.s; this.setEdge(p, p.b, p.a); p.s = Math.max(0, p.len - s); this.place(p); }
    }

    if (p.m === M.Walk) {
      p.s += p.speed * slow * dt;
      let guard = 0;
      while (p.s >= p.len && p.m === M.Walk && guard++ < 4) { const over = p.s - p.len; this.arrive(p, p.b); if (p.m === M.Walk) p.s = Math.min(over, p.len); }
      if (p.m === M.Walk) this.place(p);
    } else if (p.m === M.Leg) {
      p.lt += p.speed * slow * dt;
      const t = Math.min(1, p.lt / p.lL);
      p.x = p.lx0 + (p.lx1 - p.lx0) * t; p.z = p.lz0 + (p.lz1 - p.lz0) * t; p.y = p.ly0 + (p.ly1 - p.ly0) * t;
      if (t >= 1) {
        if (p.then === Then.Enter) { this.despawn(p); return; }
        if (p.then === Then.Sit) { p.m = M.Sit; p.timer = 25 + this.rand() * 90; }
        else { const n = p.thenId; p.a = n; this.setEdge(p, n, this.choose(p, n)); p.m = M.Walk; this.place(p); }
      }
    } else if (p.m === M.Sit) {
      moving = false;
      p.sit = Math.min(1, p.sit + dt * 1.6);
      if ((p.timer -= dt) <= 0) {
        p.sit = 0; const n = p.gNode; const seat = p.gId;
        this.seatUsed[seat] = 0; p.goal = Goal.Wander; p.gId = -1;
        this.startLeg(p, p.x, p.z, g.x[n], g.z[n], g.y[n], Then.Node, n);
        this.newGoal(p);
      }
    } else if (p.m === M.Idle) {
      moving = false;
      if ((p.timer -= dt) <= 0) { p.m = M.Walk; this.place(p); }
    }
    p.mv = moving && slow > 0 && (p.m === M.Walk || p.m === M.Leg);
    // heading
    const ty = p.m === M.Sit ? p.sitYaw : Math.atan2(-p.hx, -p.hz);
    let dy = ty - p.yaw; dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
    p.yaw += dy * Math.min(1, dt * 7);
    // legs
    // Avatar v3 legs (hip → sole 0.91 m): swing ±amp at 2π·cadence/2 so the planted foot moves with the ground
    // (≈ 1.9 steps/s walking at 1.35 m/s, 2.7 jogging at 2.9 m/s)
    const ampT = moving ? (p.jog ? 0.42 : 0.28) : 0;
    p.amp += (ampT - p.amp) * Math.min(1, dt * 6);
    if (moving) p.phase += dt * p.speed * slow * (p.jog ? 2.9 : 4.4);
  }

  /** Where the body is drawn (rx, rz): to the right of the path position by the lane offset plus any side-step. */
  private drawn(p: Ped) {
    const off = p.m === M.Sit || p.m === M.Idle ? 0 : p.m === M.Leg ? p.avoid : p.lane + p.avoid;
    p.rx = p.x + Math.cos(p.yaw) * off; p.rz = p.z - Math.sin(p.yaw) * off;
  }
  /** Position on the current edge, keeping to the right of the path (plus any side-step). */
  private place(p: Ped) {
    const g = this.c.foot, t = Math.min(1, p.s / p.len);
    p.x = g.x[p.a] + (g.x[p.b] - g.x[p.a]) * t; p.z = g.z[p.a] + (g.z[p.b] - g.z[p.a]) * t;
    p.y = p.ya + (p.yb - p.ya) * t;
  }

  /** How many are walking / on a door-or-bench leg / sitting / idling, and how many carry umbrellas or puffers. */
  modes() {
    const o = { walk: 0, leg: 0, sit: 0, idle: 0, jog: 0, umbrella: 0, puffer: 0, toDoor: 0 };
    for (const p of this.peds) {
      if (p.m === M.Off) continue;
      if (p.m === M.Walk) o.walk++; else if (p.m === M.Leg) o.leg++; else if (p.m === M.Sit) o.sit++; else o.idle++;
      if (p.jog) o.jog++; if (p.flags & 1) o.umbrella++; if (p.flags & 8) o.puffer++; if (p.goal === Goal.Door) o.toDoor++;
    }
    return o;
  }

  // ───────────── rendering ─────────────
  /** Write instances within FAR of the camera (and inside its frustum, when known). Returns triangles drawn. */
  render(cx: number, cz: number, frustum: THREE.Frustum | null) {
    const N = this.near, F = this.far;
    const nm = N.instanceMatrix.array as Float32Array, fm = F.instanceMatrix.array as Float32Array;
    const nA = PERSON_ATTRS.map((n) => (N.geometry.getAttribute(n) as THREE.InstancedBufferAttribute).array as Float32Array);
    const fA = PERSON_ATTRS.map((n) => (F.geometry.getAttribute(n) as THREE.InstancedBufferAttribute).array as Float32Array);
    let nn = 0, nf = 0;
    const sph = _sph;
    for (const p of this.peds) {
      if ((p.m as M) === M.Off) continue;
      // lateral offset uses the smoothed facing so corners stay continuous
      this.drawn(p);
      const x = p.rx, z = p.rz;
      const d2 = (x - cx) ** 2 + (z - cz) ** 2;
      if (d2 > FAR * FAR) continue;
      if (frustum) { sph.center.set(x, p.y + 1, z); if (!frustum.intersectsSphere(sph)) continue; }
      const near = d2 < NEAR * NEAR;
      const k = near ? nn++ : nf++, M16 = near ? nm : fm, A = near ? nA : fA;
      const s = SCALE * p.sc, c = Math.cos(p.yaw), sn = Math.sin(p.yaw);
      const bob = Math.abs(Math.cos(p.phase)) * 0.06 * p.amp * s;
      const standY = p.y + ORIGIN * p.sc + bob, sitY = p.y + 0.54 - RIG.hipY * s; // hips 7.5 cm above the 0.47 m seat
      const y = p.sit > 0 ? standY + (sitY - standY) * p.sit : standY;
      const o = k * 16;
      M16[o] = c * s; M16[o + 1] = 0; M16[o + 2] = -sn * s; M16[o + 3] = 0;
      M16[o + 4] = 0; M16[o + 5] = s; M16[o + 6] = 0; M16[o + 7] = 0;
      M16[o + 8] = sn * s; M16[o + 9] = 0; M16[o + 10] = c * s; M16[o + 11] = 0;
      M16[o + 12] = x; M16[o + 13] = y; M16[o + 14] = z; M16[o + 15] = 1;
      const q = k * 4;
      A[0][q] = p.top[0]; A[0][q + 1] = p.top[1]; A[0][q + 2] = p.top[2]; A[0][q + 3] = p.hw;
      A[1][q] = p.pants[0]; A[1][q + 1] = p.pants[1]; A[1][q + 2] = p.pants[2]; A[1][q + 3] = p.skin;
      A[2][q] = p.acc[0]; A[2][q + 1] = p.acc[1]; A[2][q + 2] = p.acc[2]; A[2][q + 3] = p.st;
      A[3][q] = p.phase; A[3][q + 1] = p.amp; A[3][q + 2] = p.sit; A[3][q + 3] = p.flags;
    }
    for (const [m, n] of [[N, nn], [F, nf]] as const) {
      m.count = n;
      if (!n) continue;
      m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, n * 16); m.instanceMatrix.needsUpdate = true;
      for (const a of PERSON_ATTRS) { const at = m.geometry.getAttribute(a) as THREE.InstancedBufferAttribute; at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true; }
    }
    return { near: nn, far: nf };
  }
}
const _sph = new THREE.Sphere(new THREE.Vector3(), 2.5);
