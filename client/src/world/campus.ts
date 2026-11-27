import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { facadeMaterials, pickFacade, type FacadeKind } from "./materials";

export interface Building {
  id: number;
  part?: number;
  code?: string;
  name: string;
  kind: "Yes" | "Outline" | "Bridge";
  h?: number;
  roofMax?: number;
  base?: number;
  deck?: number;
  ring: [number, number][];
  holes?: [number, number][][];
}

interface TerrainMeta {
  cols: number;
  rows: number;
  cellSize: number;
  minX: number;
  minZ: number;
}

export class Terrain {
  constructor(
    public meta: TerrainMeta | null,
    public data: Float32Array | null,
  ) {}
  /** Bilinear ground height in game y. */
  heightAt(x: number, z: number): number {
    const m = this.meta, d = this.data;
    if (!m || !d) return 0;
    const fx = (x - m.minX) / m.cellSize, fz = (z - m.minZ) / m.cellSize;
    const cx = Math.min(Math.max(fx, 0), m.cols - 1.001), cz = Math.min(Math.max(fz, 0), m.rows - 1.001);
    const x0 = Math.floor(cx), z0 = Math.floor(cz), tx = cx - x0, tz = cz - z0;
    const i = z0 * m.cols + x0;
    const a = d[i], b = d[i + 1], c = d[i + m.cols], e = d[i + m.cols + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + e * tx) * tz;
  }
}

/** Uniform grid of building indexes for fast collision lookup. */
class Grid {
  cells = new Map<string, number[]>();
  constructor(public size = 24) {}
  key(x: number, z: number) {
    return `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
  }
  add(i: number, minX: number, minZ: number, maxX: number, maxZ: number) {
    for (let gx = Math.floor(minX / this.size); gx <= Math.floor(maxX / this.size); gx++)
      for (let gz = Math.floor(minZ / this.size); gz <= Math.floor(maxZ / this.size); gz++) {
        const k = `${gx},${gz}`;
        let c = this.cells.get(k);
        if (!c) this.cells.set(k, (c = []));
        c.push(i);
      }
  }
  query(x: number, z: number) {
    return this.cells.get(this.key(x, z)) ?? [];
  }
}

function pointInRing(x: number, z: number, r: [number, number][]) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function closestOnSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return [ax + t * dx, az + t * dz] as const;
}

export class Campus {
  group = new THREE.Group();
  buildings: Building[] = [];
  terrain = new Terrain(null, null);
  private grid = new Grid();
  private solid: boolean[] = [];

  async load(base = "/campus") {
    const [bj, tm] = await Promise.all([
      fetch(`${base}/buildings.json`).then((r) => r.json()),
      fetch(`${base}/terrain.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    let tdata: Float32Array | null = null;
    if (tm) {
      const buf = await fetch(`${base}/terrain.bin`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
      if (buf && buf.byteLength === tm.cols * tm.rows * 4) tdata = new Float32Array(buf);
    }
    this.terrain = new Terrain(tdata ? tm : null, tdata);
    this.buildings = (bj.buildings as Building[]).filter((b) => b.ring?.length >= 3);
    this.buildTerrainMesh();
    this.buildBuildings();
  }

  find(name: string) {
    const n = name.toLowerCase();
    return this.buildings.find((b) => b.name?.toLowerCase().includes(n));
  }

  centroid(b: Building): [number, number] {
    let x = 0, z = 0;
    for (const [px, pz] of b.ring) { x += px; z += pz; }
    return [x / b.ring.length, z / b.ring.length];
  }

  groundAt(b: Building) {
    if (b.base !== undefined && b.base !== null) return b.base;
    const [cx, cz] = this.centroid(b);
    return this.terrain.heightAt(cx, cz);
  }

  private buildTerrainMesh() {
    const m = this.terrain.meta;
    let geo: THREE.BufferGeometry;
    if (m && this.terrain.data) {
      const w = (m.cols - 1) * m.cellSize, d = (m.rows - 1) * m.cellSize;
      geo = new THREE.PlaneGeometry(w, d, m.cols - 1, m.rows - 1);
      geo.rotateX(-Math.PI / 2);
      geo.translate(m.minX + w / 2, 0, m.minZ + d / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) pos.setY(i, this.terrain.heightAt(pos.getX(i), pos.getZ(i)));
      geo.computeVertexNormals();
    } else {
      geo = new THREE.PlaneGeometry(4000, 4000, 1, 1);
      geo.rotateX(-Math.PI / 2);
    }
    // Vertex colors: grass, darker in steep spots (gorges), lighter on flats.
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nor = geo.attributes.normal as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const grass = new THREE.Color("#6f8f4e"), steep = new THREE.Color("#4d5a3a"), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const s = 1 - nor.getY(i);
      const n = (Math.sin(pos.getX(i) * 0.05) + Math.cos(pos.getZ(i) * 0.043)) * 0.03;
      c.copy(grass).lerp(steep, Math.min(1, s * 4)).offsetHSL(0, 0, n);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = "terrain";
    this.group.add(mesh);
  }

  private buildBuildings() {
    const walls: Record<FacadeKind, THREE.BufferGeometry[]> = { stone: [], brick: [], glass: [], limestone: [], concrete: [] };
    const roofs: THREE.BufferGeometry[] = [];
    const bridges: THREE.BufferGeometry[] = [];

    this.buildings.forEach((b, i) => {
      let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
      for (const [x, z] of b.ring) {
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      }
      this.grid.add(i, minX - 1, minZ - 1, maxX + 1, maxZ + 1);
      const ground = this.groundAt(b);

      // Shape in XY plane where y = -z so that after rotateX(-90°) it lands on x/z correctly.
      const shape = new THREE.Shape(b.ring.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const hole of b.holes ?? []) shape.holes.push(new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))));

      if (b.kind === "Bridge") {
        this.solid[i] = false;
        const deck = b.deck ?? ground + 0.3;
        const g = new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false });
        g.rotateX(-Math.PI / 2);
        g.translate(0, deck - 0.6, 0);
        bridges.push(g);
        return;
      }
      this.solid[i] = true;
      const h = Math.max(3, b.h ?? (b.kind === "Outline" ? 6 : 12));
      const depth = h + 3; // sink 3 m below grade to hide slope gaps
      const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
      g.rotateX(-Math.PI / 2);
      g.translate(0, ground - 3, 0);
      // Split: ExtrudeGeometry groups 0 = caps, 1 = sides.
      const sides = extractGroup(g, 1);
      const caps = extractGroup(g, 0);
      wallUVs(sides, ground - 3);
      walls[pickFacade(b.name, b.code, h)].push(sides);
      roofs.push(caps);
      g.dispose();
    });

    const mats = facadeMaterials();
    for (const k of Object.keys(walls) as FacadeKind[]) {
      if (!walls[k].length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(walls[k]), mats[k]);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = `walls-${k}`;
      this.group.add(mesh);
    }
    if (roofs.length) {
      const mesh = new THREE.Mesh(mergeGeometries(roofs), mats.roof);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (bridges.length) {
      const mesh = new THREE.Mesh(mergeGeometries(bridges), mats.bridge);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** Walkable surface height at x,z: terrain or a bridge deck within reach of currentY. */
  floorAt(x: number, z: number, currentY: number) {
    let y = this.terrain.heightAt(x, z);
    for (const i of this.grid.query(x, z)) {
      const b = this.buildings[i];
      if (b.kind !== "Bridge" || b.deck === undefined) continue;
      if (b.deck > y && b.deck < currentY + 1.2 && pointInRing(x, z, b.ring)) y = b.deck;
    }
    return y;
  }

  /** Push a circle (player) out of solid footprints. Mutates pos. */
  collide(pos: THREE.Vector3, radius = 0.45) {
    for (let iter = 0; iter < 2; iter++) {
      for (const i of this.grid.query(pos.x, pos.z)) {
        if (!this.solid[i]) continue;
        const b = this.buildings[i];
        if (pos.y > this.groundAt(b) + Math.max(3, b.h ?? 12)) continue; // on a roof
        const r = b.ring;
        const inside = pointInRing(pos.x, pos.z, r);
        let best = Infinity, bx = 0, bz = 0;
        for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
          const [cx, cz] = closestOnSeg(pos.x, pos.z, r[j][0], r[j][1], r[k][0], r[k][1]);
          const d = (cx - pos.x) ** 2 + (cz - pos.z) ** 2;
          if (d < best) { best = d; bx = cx; bz = cz; }
        }
        const d = Math.sqrt(best);
        if (inside) {
          const nx = (bx - pos.x) / (d || 1), nz = (bz - pos.z) / (d || 1);
          pos.x = bx + nx * radius; pos.z = bz + nz * radius;
        } else if (d < radius) {
          const nx = (pos.x - bx) / (d || 1), nz = (pos.z - bz) / (d || 1);
          pos.x = bx + nx * radius; pos.z = bz + nz * radius;
        }
      }
    }
  }

  /** Building the point is next to (for "you are at ___" HUD). */
  nearest(x: number, z: number, maxDist = 30): Building | null {
    let best: Building | null = null, bd = maxDist;
    for (const b of this.buildings) {
      if (b.kind !== "Yes" || !b.name) continue;
      const [cx, cz] = this.centroid(b);
      const d = Math.hypot(cx - x, cz - z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }
}

function extractGroup(g: THREE.BufferGeometry, groupIndex: number) {
  // ExtrudeGeometry is non-indexed with groups: 0 = caps, 1 = sides.
  const out = new THREE.BufferGeometry();
  const ranges = g.groups.filter((gr) => gr.materialIndex === groupIndex);
  for (const name of ["position", "normal", "uv"]) {
    const a = g.attributes[name] as THREE.BufferAttribute;
    if (!a) continue;
    const n = ranges.reduce((s, r) => s + r.count, 0);
    const arr = new Float32Array(n * a.itemSize);
    let o = 0;
    for (const r of ranges) {
      arr.set((a.array as Float32Array).subarray(r.start * a.itemSize, (r.start + r.count) * a.itemSize), o);
      o += r.count * a.itemSize;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return out;
}

/** World-scale UVs for walls: u = distance along wall (m), v = height (m). Textures tile per ~3.5 m floor. */
function wallUVs(g: THREE.BufferGeometry, y0: number) {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = nor.getX(i), nz = nor.getZ(i);
    // Project onto wall tangent (perpendicular to normal in XZ).
    const u = pos.getX(i) * -nz + pos.getZ(i) * nx;
    uv[i * 2] = u / 4;
    uv[i * 2 + 1] = (pos.getY(i) - y0) / 3.6;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}
