/**
 * Wildlife: a few small flocks of Canada geese on the grass at the water's edge (Beebe Lake, Fall Creek above the lake,
 * Cascadilla Creek) and grey squirrels foraging under, darting between and climbing the real inventory trees
 * (trees.bin). Two InstancedMeshes. Geese stay by the water: none on the quads, paths or in the gorges.
 */
import * as THREE from "three";
import type { World } from "../world";
import { Grid, type Spot } from "./data";
import { gooseGeo, squirrelGeo } from "./geo";
import { critterMaterial, inst4 } from "./shaders";

const enum GS { Graze, Walk, Alert, Flee, Rest }
class Goose { x = 0; z = 0; yaw = 0; s = GS.Graze; t = 0; tx = 0; tz = 0; head = 1; ph = Math.random() * 6; }
interface Flock {
  name: string; cx: number; cz: number;
  /** The water this flock lives by (polygons) and the stretch of its shore it uses (every few vertices). */
  water: [number, number][][]; shore: [number, number][];
  home: [number, number] | null; tried: number; geese: Goose[]; on: boolean;
}
/** Canada geese only where there is water: [name, water-body name, shore filter (game x, z), flock size]. */
const FLOCKS: [string, RegExp, (x: number, z: number) => boolean, number][] = [
  ["Beebe Lake (west)", /beebe/i, (x) => x < 620, 6],
  ["Beebe Lake (east)", /beebe/i, (x) => x >= 620, 5],
  ["Fall Creek", /fall creek/i, (x) => x > 900 && x < 1500, 5],
  ["Cascadilla Creek", /cascadilla/i, (x) => x > 690 && x < 1250, 4],
];

const enum QS { Off, Forage, Dash, Climb, Down }
class Squirrel { s = QS.Off; x = 0; z = 0; y = 0; yaw = 0; t = 0; tree = -1; tx = 0; tz = 0; h = 0; ph = 0; tail = 0; flee = false; }

export class Wildlife {

  /** Geese are solid (small circles); squirrels are too small to matter. */
  pushOut(pos: { x: number; z: number }, r: number): boolean {
    let moved = false; const R = r + 0.25;
    for (const f of this.flocks) {
      if (!f.on) continue;
      for (const g of f.geese) {
        const dx = pos.x - g.x, dz = pos.z - g.z, d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2) || 1e-4, k = (R - d) / d;
        pos.x += (d2 ? dx : 1) * k; pos.z += (d2 ? dz : 0) * k; moved = true;
      }
    }
    return moved;
  }
  readonly geese: THREE.InstancedMesh;
  readonly squirrels: THREE.InstancedMesh;
  private flocks: Flock[] = [];
  private sq: Squirrel[] = [];
  private trees: Float32Array;
  private treeGrid = new Grid(20);
  private rand = Math.random;

  constructor(private world: World, spots: Spot[], water: { name: string; ring: [number, number][] }[], trees: Float32Array | null, private foot: { grid: Grid; x: Float32Array; z: Float32Array }, maxSquirrels: number, shadows: boolean) {
    void spots;
    for (const [name, re, keep, n] of FLOCKS) {
      const rings = water.filter((w) => re.test(w.name) && w.ring?.length >= 3).map((w) => w.ring);
      const shore: [number, number][] = [];
      for (const r of rings) for (let i = 0; i < r.length; i += 2) if (keep(r[i][0], r[i][1])) shore.push(r[i]);
      if (!shore.length) continue;
      let cx = 0, cz = 0; for (const p of shore) { cx += p[0]; cz += p[1]; } cx /= shore.length; cz /= shore.length;
      const geese: Goose[] = []; for (let i = 0; i < n; i++) geese.push(new Goose());
      this.flocks.push({ name, cx, cz, water: rings, shore, home: null, tried: 0, geese, on: false });
    }
    const ng = this.flocks.reduce((a, f) => a + f.geese.length, 0);
    const gg = gooseGeo(); gg.setAttribute("aPose", inst4(ng));
    this.geese = new THREE.InstancedMesh(gg, critterMaterial("goose"), ng);
    const sg = squirrelGeo(); sg.setAttribute("aPose", inst4(maxSquirrels));
    this.squirrels = new THREE.InstancedMesh(sg, critterMaterial("squirrel"), maxSquirrels);
    for (const m of [this.geese, this.squirrels]) { m.count = 0; m.frustumCulled = false; m.receiveShadow = shadows; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.name = "life-wildlife"; }
    this.geese.castShadow = shadows;
    for (let i = 0; i < maxSquirrels; i++) this.sq.push(new Squirrel());
    // squirrel trees: real deciduous / ornamental trees ≥ 5 m (no conifers, no shrubs)
    this.trees = trees ?? new Float32Array(0);
    for (let i = 0; i + 7 < this.trees.length; i += 8) {
      const kind = this.trees[i + 5];
      if ((kind === 0 || kind === 2 || kind === 3) && this.trees[i + 3] >= 5) this.treeGrid.add(this.trees[i], this.trees[i + 1], i);
    }
  }

  // ───────────── geese ─────────────
  /** A lawn spot: grass all round, off the footways, clear of buildings. */
  private lawn(x: number, z: number): boolean {
    const G = this.world.ground;
    for (const [dx, dz] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [3.5, 3.5], [-3.5, -3.5]]) if (G.surfaceAt(x + dx, z + dz) !== "grass") return false;
    let path = false;
    this.foot.grid.each(x, z, 6, (i) => { if ((this.foot.x[i] - x) ** 2 + (this.foot.z[i] - z) ** 2 < 6 * 6) path = true; });
    if (path) return false;
    const T = this.world.terrain;
    if (Math.abs(T.heightAt(x + 4, z) - T.heightAt(x - 4, z)) > 3 || Math.abs(T.heightAt(x, z + 4) - T.heightAt(x, z - 4)) > 3) return false;
    return !this.world.buildings.nearest(x, z, 4);
  }
  /** Inside one of the flock's water polygons (even-odd), or within ~5 m of it. */
  private wet(f: Flock, x: number, z: number): boolean {
    for (const [dx, dz] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) {
      const qx = x + dx, qz = z + dz;
      for (const r of f.water) {
        let inside = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, zi] = r[i], [xj, zj] = r[j];
          if ((zi > qz) !== (zj > qz) && qx < ((xj - xi) * (qz - zi)) / (zj - zi) + xi) inside = !inside;
        }
        if (inside) return true;
      }
    }
    return false;
  }
  /** A lawn 10–24 m back from this flock's stretch of shore (either bank of a creek), nearest the player first. */
  private findHome(f: Flock, px: number, pz: number): [number, number] | null {
    const cands: [number, number][] = [], S = f.shore;
    for (let i = 0; i < S.length; i++) {
      const a = S[Math.max(0, i - 1)], b = S[Math.min(S.length - 1, i + 1)], tx = b[0] - a[0], tz = b[1] - a[1], L = Math.hypot(tx, tz) || 1;
      for (const o of [10, 16, 24]) for (const sgn of [1, -1]) cands.push([S[i][0] - (tz / L) * o * sgn, S[i][1] + (tx / L) * o * sgn]);
    }
    cands.sort((a, b) => (a[0] - px) ** 2 + (a[1] - pz) ** 2 - ((b[0] - px) ** 2 + (b[1] - pz) ** 2));
    for (const c of cands.slice(0, 160)) if (!this.wet(f, c[0], c[1]) && this.lawn(c[0], c[1])) return c;
    return null;
  }
  private shoreDist(f: Flock, px: number, pz: number) {
    let d2 = Infinity; for (const p of f.shore) d2 = Math.min(d2, (p[0] - px) ** 2 + (p[1] - pz) ** 2);
    return Math.sqrt(d2);
  }

  private updateGeese(dt: number, px: number, pz: number, night: number) {
    for (const f of this.flocks) {
      if (f.home ? Math.hypot(f.home[0] - px, f.home[1] - pz) > 260 : this.shoreDist(f, px, pz) > 220) { f.on = false; f.home = null; continue; }
      if (!f.home) {
        if ((f.tried -= dt) > 0) continue;
        f.tried = 10; f.home = this.findHome(f, px, pz);
        if (!f.home) continue;
        for (const g of f.geese) { const a = this.rand() * 6.28, r = Math.sqrt(this.rand()) * 7; g.x = f.home[0] + Math.cos(a) * r; g.z = f.home[1] + Math.sin(a) * r; g.yaw = this.rand() * 6.28; g.t = this.rand() * 5; }
      }
      f.on = true;
      const [hx, hz] = f.home!;
      for (const g of f.geese) {
        const dx = g.x - px, dz = g.z - pz, dp = Math.hypot(dx, dz);
        g.t -= dt; g.ph += dt;
        if (dp < 4) { g.s = GS.Flee; }
        else if (night > 0.6 && g.s !== GS.Flee) g.s = GS.Rest;
        else if (dp < 9 && g.s !== GS.Flee) { g.s = GS.Alert; }
        else if (g.s === GS.Flee && dp > 8) { g.s = GS.Alert; g.t = 2 + this.rand() * 3; }
        else if (g.s === GS.Rest && night <= 0.6) g.s = GS.Graze;
        else if (g.s === GS.Alert && g.t <= 0) { g.s = GS.Graze; g.t = 3 + this.rand() * 8; }
        let speed = 0, ty = g.yaw, head = 1;
        if (g.s === GS.Graze) {
          speed = 0.08; head = 1; ty = g.yaw + Math.sin(g.ph * 0.7) * 0.6;
          if (g.t <= 0) { g.s = GS.Walk; const a = this.rand() * 6.28, r = Math.sqrt(this.rand()) * 9; g.tx = hx + Math.cos(a) * r; g.tz = hz + Math.sin(a) * r; g.t = 12; }
        } else if (g.s === GS.Walk) {
          speed = 0.45; head = 0.1; ty = Math.atan2(g.tx - g.x, g.tz - g.z);
          if (Math.hypot(g.tx - g.x, g.tz - g.z) < 0.4 || g.t <= 0) { g.s = GS.Graze; g.t = 4 + this.rand() * 10; }
        } else if (g.s === GS.Alert) { head = 0; ty = Math.atan2(-dx, -dz); }
        else if (g.s === GS.Flee) { speed = 1.5; head = 0; ty = Math.atan2(dx, dz); }
        else { head = 0.55; }
        let dy = ty - g.yaw; dy -= Math.round(dy / 6.2832) * 6.2832;
        g.yaw += dy * Math.min(1, dt * (g.s === GS.Flee ? 6 : 2.5));
        const nx = g.x + Math.sin(g.yaw) * speed * dt, nz = g.z + Math.cos(g.yaw) * speed * dt;
        // stay within ~12 m of the lawn spot (fleeing geese circle back rather than wander onto paths)
        if (Math.hypot(nx - hx, nz - hz) < 12 || (g.s === GS.Flee && Math.hypot(nx - hx, nz - hz) < 22)) { g.x = nx; g.z = nz; }
        else g.yaw += dt * 2;
        g.head += (head - g.head) * Math.min(1, dt * 3);
      }
    }
  }

  // ───────────── squirrels ─────────────
  private nearTree(x: number, z: number, rMin: number, rMax: number): number {
    const ids: number[] = [];
    this.treeGrid.each(x, z, rMax, (i) => { const d2 = (this.trees[i] - x) ** 2 + (this.trees[i + 1] - z) ** 2; if (d2 >= rMin * rMin && d2 <= rMax * rMax) ids.push(i); });
    return ids.length ? ids[Math.floor(this.rand() * ids.length)] : -1;
  }
  private updateSquirrels(dt: number, px: number, pz: number, active: boolean) {
    const T = this.world.terrain;
    for (const q of this.sq) {
      if (q.s === QS.Off) {
        if (!active || this.rand() > dt * 2) continue;
        const t = this.nearTree(px, pz, 12, 55); if (t < 0) continue;
        q.tree = t; q.s = QS.Forage; q.t = 1 + this.rand() * 3; q.flee = false;
        const a = this.rand() * 6.28, r = 0.6 + this.rand() * 3;
        q.x = this.trees[t] + Math.cos(a) * r; q.z = this.trees[t + 1] + Math.sin(a) * r; q.h = 0; q.yaw = this.rand() * 6.28;
        continue;
      }
      const dP = Math.hypot(q.x - px, q.z - pz);
      if (dP > 75 || (!active && q.s !== QS.Climb)) { q.s = QS.Off; continue; }
      q.t -= dt; q.ph += dt * 14;
      const tx = this.trees[q.tree], tz = this.trees[q.tree + 1];
      if (dP < 3.5 && !q.flee && q.s !== QS.Climb && q.s !== QS.Down) { q.flee = true; this.dashTo(q, q.tree); }
      if (q.s === QS.Forage) {
        q.tail = Math.max(0, Math.sin(q.ph * 0.4)) * 0.5;
        if (q.t <= 0) {
          const r = this.rand();
          if (r < 0.35) { const a = this.rand() * 6.28, rr = 0.6 + this.rand() * 3; q.tx = tx + Math.cos(a) * rr; q.tz = tz + Math.sin(a) * rr; q.s = QS.Dash; q.t = 3; }
          else if (r < 0.75) { const n = this.nearTree(tx, tz, 5, 18); if (n >= 0 && this.world.buildings.segmentHit(q.x, q.z, this.trees[n], this.trees[n + 1], T.heightAt(q.x, q.z) + 0.5) >= 1) this.dashTo(q, n); else q.t = 1; }
          else { q.s = QS.Climb; q.t = 2 + this.rand() * 4; this.toTrunk(q); }
          if (q.s === QS.Forage) q.t = 0.8 + this.rand() * 3;
        }
      } else if (q.s === QS.Dash) {
        const dx = q.tx - q.x, dz = q.tz - q.z, d = Math.hypot(dx, dz);
        q.yaw = Math.atan2(dx, dz); q.tail = 0.1;
        const v = 4.2 * dt;
        if (d <= v || q.t <= 0) { q.x = q.tx; q.z = q.tz; if (q.flee) { q.s = QS.Climb; q.t = 4 + this.rand() * 5; } else { q.s = QS.Forage; q.t = 0.5 + this.rand() * 2.5; } }
        else { q.x += (dx / d) * v; q.z += (dz / d) * v; }
      } else if (q.s === QS.Climb) {
        const top = Math.min(4.5, this.trees[q.tree + 3] * 0.4);
        q.h = Math.min(top, q.h + dt * 2.2);
        if (q.t <= 0 && !(dP < 6)) { q.s = QS.Down; q.flee = false; }
      } else if (q.s === QS.Down) {
        q.h -= dt * 1.6;
        if (q.h <= 0) { q.h = 0; q.s = QS.Forage; q.t = 1 + this.rand() * 2; const a = Math.atan2(q.x - tx, q.z - tz); q.x = tx + Math.sin(a) * 0.9; q.z = tz + Math.cos(a) * 0.9; }
      }
      q.y = T.heightAt(q.x, q.z) + q.h + (q.s === QS.Dash ? Math.abs(Math.sin(q.ph)) * 0.12 : 0);
    }
  }
  private dashTo(q: Squirrel, tree: number) {
    q.tree = tree; q.s = QS.Dash; q.t = 6;
    const tx = this.trees[tree], tz = this.trees[tree + 1], a = Math.atan2(q.x - tx, q.z - tz);
    q.tx = tx + Math.sin(a) * 0.3; q.tz = tz + Math.cos(a) * 0.3;
  }
  private toTrunk(q: Squirrel) {
    const tx = this.trees[q.tree], tz = this.trees[q.tree + 1], a = Math.atan2(q.x - tx, q.z - tz);
    q.x = tx + Math.sin(a) * 0.3; q.z = tz + Math.cos(a) * 0.3; q.yaw = a + Math.PI;
  }

  update(dt: number, px: number, pz: number, look: { night: number }, raining: boolean) {
    this.updateGeese(dt, px, pz, look.night);
    this.updateSquirrels(dt, px, pz, look.night < 0.45 && !raining);
  }

  render(cx: number, cz: number, frustum: THREE.Frustum | null) {
    const T = this.world.terrain;
    let ng = 0, ns = 0;
    const gp = (this.geese.geometry.getAttribute("aPose") as THREE.InstancedBufferAttribute).array as Float32Array;
    const sp = (this.squirrels.geometry.getAttribute("aPose") as THREE.InstancedBufferAttribute).array as Float32Array;
    for (const f of this.flocks) {
      if (!f.on) continue;
      for (const g of f.geese) {
        if ((g.x - cx) ** 2 + (g.z - cz) ** 2 > 130 * 130) continue;
        const y = T.heightAt(g.x, g.z) - (g.s === GS.Rest ? 0.17 : 0);
        if (frustum) { _sph.center.set(g.x, y + 0.4, g.z); _sph.radius = 0.8; if (!frustum.intersectsSphere(_sph)) continue; }
        const waddle = g.s === GS.Walk || g.s === GS.Flee ? Math.sin(g.ph * 9) * 0.08 : 0;
        _e.set(0, g.yaw, waddle, "YXZ"); _q.setFromEuler(_e); _p.set(g.x, y, g.z); _s.setScalar(1);
        _m.compose(_p, _q, _s); this.geese.setMatrixAt(ng, _m); gp[ng * 4] = g.head; ng++;
      }
    }
    for (const q of this.sq) {
      if (q.s === QS.Off || (q.x - cx) ** 2 + (q.z - cz) ** 2 > 55 * 55) continue;
      if (frustum) { _sph.center.set(q.x, q.y, q.z); _sph.radius = 0.5; if (!frustum.intersectsSphere(_sph)) continue; }
      const climbing = q.s === QS.Climb || q.s === QS.Down;
      _e.set(climbing ? (q.s === QS.Down ? Math.PI / 2 : -Math.PI / 2) : 0, q.s === QS.Down ? q.yaw + Math.PI : q.yaw, 0, "YXZ");
      _q.setFromEuler(_e); _p.set(q.x, q.y, q.z); _s.setScalar(1);
      _m.compose(_p, _q, _s); this.squirrels.setMatrixAt(ns, _m); sp[ns * 4] = q.tail; ns++;
    }
    this.geese.count = ng; this.squirrels.count = ns;
    for (const m of [this.geese, this.squirrels]) if (m.count) { m.instanceMatrix.needsUpdate = true; m.geometry.getAttribute("aPose").needsUpdate = true; }
    return { geese: ng, squirrels: ns };
  }

  stats() { return this.flocks.map((f) => ({ name: f.name, home: f.home?.map(Math.round) ?? null })); }
}
const _sph = new THREE.Sphere(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();
