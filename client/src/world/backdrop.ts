import * as THREE from "three";
import type { Terrain, TerrainMeta } from "./terrain";

/** Coarse real terrain + aerial imagery out to the horizon (West Hill, the valley, Cayuga Lake). */
export class Backdrop {
  group = new THREE.Group();
  lake: { rings: [number, number][][]; y: number } | null = null;
  mapImage: { url: string; minX: number; minZ: number; maxX: number; maxZ: number } | null = null;

  async load(base: string, campus: Terrain) {
    const j = async <T>(u: string): Promise<T | null> => { try { const r = await fetch(u); return r.ok && (r.headers.get("content-type") ?? "").includes("json") ? ((await r.json()) as T) : null; } catch { return null; } };
    const [meta, ob, lake, mapB] = await Promise.all([
      j<TerrainMeta & { lakeLevel?: number }>(`${base}/backdrop/terrain.json`), j<{ minX: number; minZ: number; maxX: number; maxZ: number }>(`${base}/backdrop/ortho.json`),
      j<any>(`${base}/backdrop/lake.json`), j<{ minX: number; minZ: number; maxX: number; maxZ: number }>(`${base}/ortho/central.json`),
    ]);
    if (mapB) this.mapImage = { url: `${base}/ortho/central.jpg`, ...mapB };
    if (!meta) return;
    const buf = await (await fetch(`${base}/backdrop/terrain.bin`)).arrayBuffer();
    const d = new Float32Array(buf);
    if (lake && meta.lakeLevel !== undefined) {
      const rings: [number, number][][] = Array.isArray(lake) ? (typeof lake[0]?.[0]?.[0] === "number" ? lake : lake.map((p: any) => p.ring ?? p)) : lake.rings ?? (lake.ring ? [lake.ring] : []);
      this.lake = { rings, y: meta.lakeLevel };
    }
    const step = 3, cs = meta.cellSize; // 90 m grid
    const nx = Math.floor((meta.cols - 1) / step), nz = Math.floor((meta.rows - 1) / step);
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2);
    const m = campus.meta, pad = 60;
    const inCampus = (x: number, z: number) => x > m.minX + pad && x < campus.maxX - pad && z > m.minZ + pad && z < campus.maxZ - pad;
    for (let j2 = 0; j2 <= nz; j2++) for (let i = 0; i <= nx; i++) {
      const c = i * step, r = j2 * step, x = meta.minX + c * cs, z = meta.minZ + r * cs, k = j2 * (nx + 1) + i;
      // sink the backdrop slightly under the detailed terrain so the two never z-fight
      const y = d[r * meta.cols + c] - (inCampus(x, z) ? 40 : x > m.minX - 200 && x < campus.maxX + 200 && z > m.minZ - 200 && z < campus.maxZ + 200 ? 2.5 : 0);
      pos.set([x, y, z], k * 3);
      if (ob) uv.set([(x - ob.minX) / (ob.maxX - ob.minX), 1 - (z - ob.minZ) / (ob.maxZ - ob.minZ)], k * 2);
    }
    const idx = new Uint32Array(nx * nz * 6); let q = 0;
    for (let j2 = 0; j2 < nz; j2++) for (let i = 0; i < nx; i++) {
      const nw = j2 * (nx + 1) + i, ne = nw + 1, sw = nw + nx + 1, se = sw + 1;
      idx[q++] = nw; idx[q++] = sw; idx[q++] = ne; idx[q++] = sw; idx[q++] = se; idx[q++] = ne;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: ob ? "#ffffff" : "#5f6f4a", roughness: 1 });
    if (ob) { try { const t = await new THREE.TextureLoader().loadAsync(`${base}/backdrop/ortho.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; mat.map = t; } catch { /* plain */ } }
    const mesh = new THREE.Mesh(g, mat); mesh.name = "backdrop"; mesh.receiveShadow = false;
    this.group.add(mesh);
  }
}
