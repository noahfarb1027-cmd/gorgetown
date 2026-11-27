import type * as THREE from "three";

/** Small round obstacles (tree trunks, lamp posts, benches, racks) in a uniform grid; circle-vs-circle push-out. */
export class Obstacles {
  private cells = new Map<number, number[]>();
  private xs: number[] = []; private zs: number[] = []; private rs: number[] = [];
  private readonly C = 8;
  private key(i: number, j: number) { return (i + 4096) * 8192 + (j + 4096); }

  add(x: number, z: number, r: number) {
    const id = this.xs.length; this.xs.push(x); this.zs.push(z); this.rs.push(r);
    const k = this.key(Math.floor(x / this.C), Math.floor(z / this.C));
    let c = this.cells.get(k); if (!c) this.cells.set(k, (c = [])); c.push(id);
  }
  get count() { return this.xs.length; }

  collide(pos: THREE.Vector3, radius: number) {
    const ci = Math.floor(pos.x / this.C), cj = Math.floor(pos.z / this.C);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const c = this.cells.get(this.key(ci + di, cj + dj)); if (!c) continue;
      for (const id of c) {
        const dx = pos.x - this.xs[id], dz = pos.z - this.zs[id], R = this.rs[id] + radius, d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        const d = Math.sqrt(d2) || 1e-4;
        pos.x = this.xs[id] + (dx / d) * R; pos.z = this.zs[id] + (dz / d) * R;
      }
    }
  }
}
