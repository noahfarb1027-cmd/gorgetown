import type * as THREE from "three";
import { COLLIDE, pushOutBox } from "./buildings";

/** One solid obstacle: a circle (r) or an oriented box (hx along (cos rot, sin rot), hz across), y0..y1 above its base. */
export interface Obstacle { x: number; z: number; r?: number; hx?: number; hz?: number; rot?: number; kind?: string; legacy?: boolean }

/**
 * Small obstacles (tree trunks, lamp posts, benches, racks, bus-stop posts, statue plinths) in a uniform grid;
 * circle-vs-circle / circle-vs-box push-out. Anything up to ~3 m across (registered in every cell it overlaps).
 */
export class Obstacles {
  private cells = new Map<number, number[]>();
  list: Obstacle[] = [];
  private readonly C = 8;
  private key(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }

  private put(o: Obstacle) {
    const id = this.list.length; this.list.push(o);
    const e = o.r ?? Math.hypot(o.hx ?? 0, o.hz ?? 0);
    for (let i = Math.floor((o.x - e) / this.C); i <= Math.floor((o.x + e) / this.C); i++)
      for (let j = Math.floor((o.z - e) / this.C); j <= Math.floor((o.z + e) / this.C); j++) {
        const k = this.key(i, j); let c = this.cells.get(k); if (!c) this.cells.set(k, (c = [])); c.push(id);
      }
  }
  add(x: number, z: number, r: number, kind?: string, legacy?: boolean) { this.put({ x, z, r, kind, legacy }); }
  addBox(x: number, z: number, hx: number, hz: number, rot: number, kind?: string) { this.put({ x, z, hx, hz, rot, kind, legacy: false }); }
  get count() { return this.list.length; }

  /** Obstacles whose cell is that of (x,z) (QA). */
  at(x: number, z: number): Obstacle[] { return (this.cells.get(this.key(Math.floor(x / this.C), Math.floor(z / this.C))) ?? []).map((i) => this.list[i]); }

  collide(pos: THREE.Vector3, radius: number) {
    const c = COLLIDE.obstacles ? this.cells.get(this.key(Math.floor(pos.x / this.C), Math.floor(pos.z / this.C))) : undefined;
    if (!c) return;
    for (const id of c) {
      const o = this.list[id];
      if (o.legacy !== undefined && o.legacy === COLLIDE.props) continue; // legacy circles stand in only with the fix off
      if (o.r === undefined) { pushOutBox(pos, radius, o as Required<Obstacle>); continue; }
      const dx = pos.x - o.x, dz = pos.z - o.z, R = o.r + radius, d2 = dx * dx + dz * dz;
      if (d2 >= R * R) continue;
      const d = Math.sqrt(d2) || 1e-4;
      pos.x = o.x + (dx / d) * R; pos.z = o.z + (dz / d) * R;
    }
  }
}
