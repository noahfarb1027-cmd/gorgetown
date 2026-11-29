import * as THREE from "three";
import { loadEncoded } from "./bindecode";
import { loadTextureOffThread, uploadBitmapSliced } from "./texload";
import type { Terrain, TerrainMeta } from "./terrain";

/** Coarse real terrain + aerial imagery out to the horizon (West Hill, the valley, Cayuga Lake). */
export class Backdrop {
  group = new THREE.Group();
  lake: { rings: [number, number][][]; y: number } | null = null;
  mapImage: { url: string; minX: number; minZ: number; maxX: number; maxZ: number } | null = null;

  /** Resolves once the aerial is on the GPU and the backdrop meshes are in the group (load() resolves before that). */
  textured: Promise<void> = Promise.resolve();

  /**
   * `renderer`: upload the 4096² aerial in bands (uploadBitmapSliced) instead of whole at its first draw; `prepare`:
   * compile the textured meshes' programs (World.precompile) before they join the scene.
   */
  async load(base: string, campus: Terrain, renderer?: THREE.WebGLRenderer, prepare?: (o: THREE.Object3D) => Promise<void>) {
    const j = async <T>(u: string): Promise<T | null> => { try { const r = await fetch(u); return r.ok && (r.headers.get("content-type") ?? "").includes("json") ? ((await r.json()) as T) : null; } catch { return null; } };
    const [meta, ob, lake, mapB] = await Promise.all([
      j<TerrainMeta & { lakeLevel?: number }>(`${base}/backdrop/terrain.json`), j<{ minX: number; minZ: number; maxX: number; maxZ: number }>(`${base}/backdrop/ortho.json`),
      j<any>(`${base}/backdrop/lake.json`), j<{ minX: number; minZ: number; maxX: number; maxZ: number }>(`${base}/ortho/central.json`),
    ]);
    if (mapB) this.mapImage = { url: `${base}/ortho/central.jpg`, ...mapB };
    if (!meta) return;
    // pre-compressed (the CDN does not compress .bin), unpacked in a worker; raw float32 fallback
    const enc = await loadEncoded(`${base}/backdrop/terrain.enc.bin`);
    const d = new Float32Array(enc && "bytes" in enc ? enc.bytes : await (await fetch(`${base}/backdrop/terrain.bin`)).arrayBuffer());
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
    const hidden = (k: number) => inCampus(pos[k * 3], pos[k * 3 + 2]);
    // quads are written chunk by chunk (CH × CH chunks) so each chunk is one frustum-culled draw over shared buffers
    const CH = 6, ranges: [number, number][] = [];
    for (let cj = 0; cj < CH; cj++) for (let ci = 0; ci < CH; ci++) {
      const q0 = q;
      for (let j2 = Math.floor((cj * nz) / CH); j2 < Math.floor(((cj + 1) * nz) / CH); j2++) for (let i = Math.floor((ci * nx) / CH); i < Math.floor(((ci + 1) * nx) / CH); i++) {
        const nw = j2 * (nx + 1) + i, ne = nw + 1, sw = nw + nx + 1, se = sw + 1;
        // quads sunk 40 m under the detailed campus terrain can never be seen: leave them out
        if (hidden(nw) && hidden(ne) && hidden(sw) && hidden(se)) continue;
        idx[q++] = nw; idx[q++] = sw; idx[q++] = ne; idx[q++] = sw; idx[q++] = se; idx[q++] = ne;
      }
      if (q > q0) ranges.push([q0, q - q0]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx.slice(0, q), 1));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: ob ? "#ffffff" : "#5f6f4a", roughness: 1 });
    const v = new THREE.Vector3(), I = g.index!.array as Uint32Array, meshes: THREE.Mesh[] = [];
    for (const [start, count] of ranges) {
      const cg = new THREE.BufferGeometry();
      for (const k of Object.keys(g.attributes)) cg.setAttribute(k, g.attributes[k]);
      cg.setIndex(g.index); cg.setDrawRange(start, count);
      const box = new THREE.Box3();
      for (let i = start; i < start + count; i++) box.expandByPoint(v.fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, I[i]));
      cg.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); cg.boundingBox = box;
      const mesh = new THREE.Mesh(cg, mat); mesh.name = "backdrop"; mesh.receiveShadow = false;
      meshes.push(mesh);
    }
    // the meshes join the scene once their aerial is complete on the GPU (never drawn half-uploaded or untextured)
    this.textured = (async () => {
      if (ob) {
        try {
          const t = await loadTextureOffThread(`${base}/backdrop/ortho.jpg`); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
          if (renderer) await uploadBitmapSliced(renderer, t);
          mat.map = t;
        } catch { /* plain */ }
      }
      const g = new THREE.Group(); g.add(...meshes);
      if (prepare) await prepare(g).catch(() => { /* compiled on first draw instead */ });
      this.group.add(...meshes);
    })().catch((e) => console.warn("backdrop texture", e));
  }
}
