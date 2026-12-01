import * as THREE from "three";
import { loadEncoded } from "./bindecode";
import { campusJSON, takeEarly } from "./prefetch";
import { loadTextureOffThread } from "./texload";
import type { WorldLook } from "./types";

export interface TerrainMeta { cols: number; rows: number; cellSize: number; minX: number; minZ: number }

/** Bare-earth height field. Surface = each cell split along its SW–NE diagonal (see docs/WORLD_FORMAT.md). */
export class Terrain {
  readonly maxX: number;
  readonly maxZ: number;
  constructor(public meta: TerrainMeta, public data: Float32Array) {
    this.maxX = meta.minX + (meta.cols - 1) * meta.cellSize;
    this.maxZ = meta.minZ + (meta.rows - 1) * meta.cellSize;
  }

  static async load(base = "/campus"): Promise<Terrain> {
    const [meta, enc] = await Promise.all([takeEarly(`${base}/terrain.json`).then((r) => r.json() as Promise<TerrainMeta>), loadEncoded(`${base}/terrain.enc.bin`)]);
    // Prefer the pre-compressed heightmap (terrain.enc.bin: the 16-bit heights, predictor-coded and gzipped, decoded in a
    // worker), then the packed 16-bit file, then raw float32 — all three give the same heights.
    if (enc?.tag === "TER1" && enc.cols === meta.cols && enc.rows === meta.rows) return new Terrain(meta, enc.heights);
    try {
      const pack = await campusJSON<{ terrain: { min: number; scale: number } }>(`${base}/pack.json`); // (shared with buildings.ts)
      if (pack) {
        const pk = pack.terrain;
        const u = new Uint16Array(await (await fetch(`${base}/terrain.u16.bin`)).arrayBuffer());
        const f = new Float32Array(u.length);
        for (let i = 0; i < u.length; i++) f[i] = pk.min + u[i] * pk.scale;
        return new Terrain(meta, f);
      }
    } catch { /* fall through */ }
    const buf = await (await fetch(`${base}/terrain.bin`)).arrayBuffer();
    return new Terrain(meta, new Float32Array(buf));
  }

  h(c: number, r: number): number {
    const m = this.meta;
    c = c < 0 ? 0 : c >= m.cols ? m.cols - 1 : c;
    r = r < 0 ? 0 : r >= m.rows ? m.rows - 1 : r;
    return this.data[r * m.cols + c];
  }

  heightAt(x: number, z: number): number {
    const m = this.meta;
    let fx = (x - m.minX) / m.cellSize, fz = (z - m.minZ) / m.cellSize;
    fx = fx < 0 ? 0 : fx > m.cols - 1.0001 ? m.cols - 1.0001 : fx;
    fz = fz < 0 ? 0 : fz > m.rows - 1.0001 ? m.rows - 1.0001 : fz;
    const c = Math.floor(fx), r = Math.floor(fz), tx = fx - c, tz = fz - r;
    const i = r * m.cols + c, d = this.data;
    const nw = d[i], ne = d[i + 1], sw = d[i + m.cols], se = d[i + m.cols + 1];
    return tx + tz <= 1 ? nw + tx * (ne - nw) + tz * (sw - nw) : se + (1 - tx) * (sw - se) + (1 - tz) * (ne - se);
  }

  /** Smooth normal from central differences. */
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const e = this.meta.cellSize;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return out.set(-dx, 2 * e, -dz).normalize();
  }
}

// ───────────────────────── SDF surface tiles (roads, walks, plazas…) ─────────────────────────

/** A ground PNG, preferring its lossless WebP twin (pack_campus.py; pixel-identical, ~40 % smaller); PNG if absent. */
async function fetchImage(url: string): Promise<Blob> {
  if (url.endsWith(".png")) {
    try {
      const r = await fetch(url.slice(0, -4) + ".webp");
      if (r.ok && (r.headers.get("content-type") ?? "").startsWith("image/")) return await r.blob();
    } catch { /* PNG below */ }
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.blob();
}

interface TileEntry { ix: number; iz: number; minX: number; minZ: number; a: string; b: string }
interface Manifest { tileSize: number; px: number; range: number; tiles: TileEntry[] }

class SurfaceTiles {
  manifest: Manifest | null = null;
  layers: number;
  px: number;
  texA: THREE.DataArrayTexture;
  texB: THREE.DataArrayTexture;
  tileMap: THREE.DataTexture;
  grid = new THREE.Vector4(0, 0, 512, 16); // originX, originZ, tileSize, N
  private byKey = new Map<string, TileEntry>();
  private slot = new Map<string, number>(); // tile key -> layer
  private loading = new Set<string>();
  private busy = false;
  /** A tile around the last update() point is not resident yet. */
  missing = false;
  private readonly N = 16;

  constructor(private base: string, quality: "high" | "low") {
    this.layers = quality === "high" ? 9 : 4;
    this.px = quality === "high" ? 1024 : 512;
    const mk = () => {
      const t = new THREE.DataArrayTexture(new Uint8Array(this.px * this.px * 4 * this.layers), this.px, this.px, this.layers);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; t.anisotropy = 4;
      t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true;
      return t;
    };
    this.texA = mk(); this.texB = mk();
    this.tileMap = new THREE.DataTexture(new Uint8Array(this.N * this.N * 4).fill(255), this.N, this.N, THREE.RGBAFormat);
    this.tileMap.minFilter = this.tileMap.magFilter = THREE.NearestFilter; this.tileMap.needsUpdate = true;
  }

  async init() {
    try {
      const r = await takeEarly(`${this.base}/ground/manifest.json`);
      if (!r.ok) return;
      this.manifest = (await r.json()) as Manifest;
    } catch { return; }
    const m = this.manifest!;
    if (!m.tiles?.length) { this.manifest = null; return; }
    const ox = Math.min(...m.tiles.map((t) => t.minX - 0)), oz = Math.min(...m.tiles.map((t) => t.minZ));
    this.grid.set(ox, oz, m.tileSize, this.N);
    for (const t of m.tiles) this.byKey.set(this.key(Math.round((t.minX - ox) / m.tileSize), Math.round((t.minZ - oz) / m.tileSize)), t);
  }

  private key(i: number, j: number) { return `${i},${j}`; }

  /** Surface class under (x,z) from the resident SDF tiles (CPU copy), for footsteps etc. */
  classAt(x: number, z: number): "asphalt" | "concrete" | "pavers" | "turf" | "dirt" | "grass" {
    const m = this.manifest; if (!m) return "grass";
    const fi = (x - this.grid.x) / m.tileSize, fj = (z - this.grid.y) / m.tileSize, i = Math.floor(fi), j = Math.floor(fj);
    const layer = this.slot.get(this.key(i, j)); if (layer === undefined) return "grass";
    const px = Math.min(this.px - 1, Math.floor((fi - i) * this.px)), py = Math.min(this.px - 1, Math.floor((fj - j) * this.px));
    const o = (layer * this.px * this.px + py * this.px + px) * 4, A = this.texA.image.data as Uint8Array, B = this.texB.image.data as Uint8Array;
    const inside = (v: number) => v > 128;
    if (inside(A[o + 2])) return "pavers"; if (inside(A[o + 1])) return "concrete"; if (inside(A[o])) return "asphalt";
    if (inside(B[o])) return "turf"; if (inside(B[o + 2])) return "dirt"; return "grass";
  }

  /** Keep the tiles around the player resident. */
  update(px: number, pz: number) {
    const m = this.manifest;
    if (!m) return;
    const ci = Math.floor((px - this.grid.x) / m.tileSize), cj = Math.floor((pz - this.grid.y) / m.tileSize);
    const want: { k: string; d: number }[] = [];
    const R = this.layers >= 9 ? 1 : 0;
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
      const k = this.key(ci + di, cj + dj);
      if (this.byKey.has(k)) want.push({ k, d: Math.abs(di) + Math.abs(dj) });
    }
    if (R === 0) {
      // low tier: centre tile + the three nearest neighbours by fractional position
      const fx = (px - this.grid.x) / m.tileSize - ci, fz = (pz - this.grid.y) / m.tileSize - cj;
      const sx = fx > 0.5 ? 1 : -1, sz = fz > 0.5 ? 1 : -1;
      for (const [di, dj] of [[sx, 0], [0, sz], [sx, sz]]) { const k = this.key(ci + di, cj + dj); if (this.byKey.has(k)) want.push({ k, d: 1 }); }
    }
    want.sort((a, b) => a.d - b.d);
    const wanted = new Set(want.map((w) => w.k));
    this.missing = want.some((w) => !this.slot.has(w.k));
    if (this.busy) return;
    const next = want.find((w) => !this.slot.has(w.k) && !this.loading.has(w.k));
    if (!next) return;
    // find a free layer or evict a tile we no longer want
    let layer = -1;
    const used = new Set(this.slot.values());
    for (let l = 0; l < this.layers; l++) if (!used.has(l)) { layer = l; break; }
    if (layer < 0) {
      for (const [k, l] of this.slot) if (!wanted.has(k)) { layer = l; this.slot.delete(k); this.setMap(k, 255); break; }
    }
    if (layer < 0) return;
    this.load(next.k, layer);
  }

  private setMap(k: string, v: number) {
    const [i, j] = k.split(",").map(Number);
    if (i < 0 || j < 0 || i >= this.N || j >= this.N) return;
    (this.tileMap.image.data as Uint8Array)[(j * this.N + i) * 4] = v;
    this.tileMap.needsUpdate = true;
  }

  private async load(k: string, layer: number) {
    this.busy = true; this.loading.add(k);
    const t = this.byKey.get(k)!;
    try {
      const [a, b] = await Promise.all([this.decode(`${this.base}/${t.a}`), this.decode(`${this.base}/${t.b}`)]);
      const n = this.px * this.px * 4;
      (this.texA.image.data as Uint8Array).set(a, layer * n); this.texA.addLayerUpdate(layer); this.texA.needsUpdate = true;
      (this.texB.image.data as Uint8Array).set(b, layer * n); this.texB.addLayerUpdate(layer); this.texB.needsUpdate = true;
      this.slot.set(k, layer); this.setMap(k, layer);
    } catch (e) { console.warn("ground tile failed", k, e); }
    this.loading.delete(k); this.busy = false;
  }

  private canvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private async decode(url: string): Promise<Uint8ClampedArray> {
    const blob = await fetchImage(url);
    const bmp = await createImageBitmap(blob, { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    if (!this.canvas) this.canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(this.px, this.px) : Object.assign(document.createElement("canvas"), { width: this.px, height: this.px });
    const g = (this.canvas as OffscreenCanvas).getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
    g.imageSmoothingQuality = "high";
    g.clearRect(0, 0, this.px, this.px);
    g.drawImage(bmp, 0, 0, this.px, this.px);
    bmp.close();
    return g.getImageData(0, 0, this.px, this.px).data;
  }
}

// ───────────────────────── Ground mesh with distance LOD ─────────────────────────

const CHUNK = 32; // cells per chunk side (128 m)
/** Chunks per side of one draw (frustum-culled on its own): 8 → ~1 km squares. */
const SUPER = 8;

function lodStep(d: number) { return d < 230 ? 1 : d < 560 ? 2 : d < 1150 ? 4 : 8; }

export class Ground {
  /** One mesh per SUPER×SUPER chunk square, all drawing ranges of one shared geometry. */
  mesh = new THREE.Group();
  private parts: THREE.Mesh[] = [];
  material: THREE.MeshStandardMaterial;
  tiles: SurfaceTiles;
  private geo = new THREE.BufferGeometry();
  private cap = 0;
  private lastX = 1e9; private lastZ = 1e9;
  private uniforms = {
    uSdfA: { value: null as THREE.Texture | null }, uSdfB: { value: null as THREE.Texture | null }, uTileMap: { value: null as THREE.Texture | null },
    uTileGrid: { value: new THREE.Vector4() }, uSdfRange: { value: 4 }, uHasTiles: { value: 0 },
    uFar: { value: null as THREE.Texture | null }, uFarRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uHasFar: { value: 0 },
    uSnow: { value: 0 }, uWet: { value: 0 }, uSeason: { value: 4 },
  };

  constructor(private terrain: Terrain, base: string, quality: "high" | "low") {
    this.tiles = new SurfaceTiles(base, quality);
    this.material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
    this.material.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNor;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNor = normal;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\n" + GROUND_PARS)
        .replace("vec4 diffuseColor = vec4( diffuse, opacity );", "vec4 diffuseColor = vec4( diffuse, opacity );\n" + GROUND_COLOR)
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = gRough;");
    };
    this.material.customProgramCacheKey = () => "gt-ground-1";
    this.mesh.name = "ground";
  }

  async init(base: string) {
    await this.tiles.init();
    const u = this.uniforms;
    u.uSdfA.value = this.tiles.texA; u.uSdfB.value = this.tiles.texB; u.uTileMap.value = this.tiles.tileMap;
    u.uTileGrid.value.copy(this.tiles.grid); u.uHasTiles.value = this.tiles.manifest ? 1 : 0;
    if (this.tiles.manifest) u.uSdfRange.value = this.tiles.manifest.range;
    // Far class-colour map (whole extent). Optional.
    try {
      const tex = await loadTextureOffThread(`${base}/ground/preview_full.png`, true);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const t = this.terrain;
      u.uFar.value = tex; u.uFarRect.value.set(t.meta.minX, t.meta.minZ, t.maxX - t.meta.minX, t.maxZ - t.meta.minZ); u.uHasFar.value = 1;
    } catch { /* no far map yet */ }
  }

  setLook(look: WorldLook) {
    this.uniforms.uSnow.value = look.snow; this.uniforms.uWet.value = look.wet; this.uniforms.uSeason.value = look.season;
  }

  surfaceAt(x: number, z: number) { return this.tiles.classAt(x, z); }

  update(px: number, pz: number) {
    this.tiles.update(px, pz);
    if (Math.hypot(px - this.lastX, pz - this.lastZ) > 40) {
      // the first build is whole (nothing to show yet); later ones are built in ≤ 4 ms slices into a scratch copy
      // and swapped in when done (a whole rebuild is a 30–80 ms task, every 40 m walked and after every teleport)
      const first = this.lastX > 1e8;
      this.lastX = px; this.lastZ = pz;
      this.job = this.rebuild(px, pz, !first);
      if (first) { while (!this.job.next().done) { /* whole */ } this.job = null; }
    }
    if (this.job) { const t0 = performance.now(); while (performance.now() - t0 < 4) if (this.job.next().done) { this.job = null; break; } }
  }
  private job: Generator<void, void, void> | null = null;
  /** The mesh and surface tiles around the last update() point are in (title flyover: hold a cut until then). */
  get settled() { return !this.job && !this.tiles.missing; }
  private scratch: { pos: Float32Array; nor: Float32Array; idx: Uint32Array } | null = null;

  private *rebuild(px: number, pz: number, sliced: boolean): Generator<void, void, void> {
    let tY = performance.now();
    const t = this.terrain, m = t.meta, cs = m.cellSize;
    const ncx = Math.ceil((m.cols - 1) / CHUNK), ncz = Math.ceil((m.rows - 1) / CHUNK);
    // pass 1: sizes
    let nv = 0, ni = 0;
    const steps = new Uint8Array(ncx * ncz);
    for (let cz = 0; cz < ncz; cz++) for (let cx = 0; cx < ncx; cx++) {
      const x0 = m.minX + (cx + 0.5) * CHUNK * cs, z0 = m.minZ + (cz + 0.5) * CHUNK * cs;
      const s = lodStep(Math.hypot(x0 - px, z0 - pz));
      steps[cz * ncx + cx] = s;
      const c1 = Math.min((cx + 1) * CHUNK, m.cols - 1), r1 = Math.min((cz + 1) * CHUNK, m.rows - 1);
      const nx = Math.ceil((c1 - cx * CHUNK) / s), nz = Math.ceil((r1 - cz * CHUNK) / s);
      nv += (nx + 1) * (nz + 1) + 2 * (nx + 1) + 2 * (nz + 1);
      ni += nx * nz * 6 + (2 * nx + 2 * nz) * 6;
    }
    const nsx = Math.ceil(ncx / SUPER), nsz = Math.ceil(ncz / SUPER);
    if (nv > this.cap) {
      sliced = false; // new buffers: build them whole (the old ones are gone)
      this.cap = Math.ceil(nv * 1.25);
      this.geo.dispose(); this.geo = new THREE.BufferGeometry();
      this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.cap * 3), 3));
      this.geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.cap * 3), 3));
      this.geo.setIndex(new THREE.BufferAttribute(new Uint32Array(this.cap * 7), 1));
      for (const p of this.parts) { this.mesh.remove(p); p.geometry.dispose(); }
      this.parts = [];
      for (let i = 0; i < nsx * nsz; i++) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", this.geo.attributes.position); g.setAttribute("normal", this.geo.attributes.normal); g.setIndex(this.geo.index);
        g.boundingSphere = new THREE.Sphere();
        const p = new THREE.Mesh(g, this.material); p.receiveShadow = true; p.matrixAutoUpdate = false; p.name = "ground";
        this.parts.push(p); this.mesh.add(p);
      }
    }
    // a skirt is only needed where the neighbouring chunk has another step (equal steps share their edge vertices
    // exactly) or at the outer edge
    const stepAt = (cx: number, cz: number) => (cx < 0 || cz < 0 || cx >= ncx || cz >= ncz ? 0 : steps[cz * ncx + cx]);
    const livePos = (this.geo.attributes.position as THREE.BufferAttribute).array as Float32Array;
    const liveNor = (this.geo.attributes.normal as THREE.BufferAttribute).array as Float32Array;
    const liveIdx = this.geo.index!.array as Uint32Array;
    if (sliced && (!this.scratch || this.scratch.pos.length !== livePos.length)) this.scratch = { pos: new Float32Array(livePos.length), nor: new Float32Array(liveNor.length), idx: new Uint32Array(liveIdx.length) };
    const pos = sliced ? this.scratch!.pos : livePos, nor = sliced ? this.scratch!.nor : liveNor, idx = sliced ? this.scratch!.idx : liveIdx;
    const ranges: { k0: number; k: number; sx: number; sz: number; yLo: number; yHi: number }[] = [];
    let v = 0, k = 0, yLo = Infinity, yHi = -Infinity;
    const put = (c: number, r: number, drop: number) => {
      const x = m.minX + c * cs, z = m.minZ + r * cs, y = t.h(c, r) - drop;
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
      if (y < yLo) yLo = y; if (y > yHi) yHi = y;
      const dx = t.h(c + 1, r) - t.h(c - 1, r), dz = t.h(c, r + 1) - t.h(c, r - 1);
      const il = 1 / Math.hypot(dx, 2 * cs, dz);
      nor[v * 3] = -dx * il; nor[v * 3 + 1] = 2 * cs * il; nor[v * 3 + 2] = -dz * il;
      return v++;
    };
    for (let sz = 0; sz < nsz; sz++) for (let sx = 0; sx < nsx; sx++) {
    const k0 = k; yLo = Infinity; yHi = -Infinity;
    for (let cz = sz * SUPER; cz < Math.min(ncz, (sz + 1) * SUPER); cz++) for (let cx = sx * SUPER; cx < Math.min(ncx, (sx + 1) * SUPER); cx++) {
      if (sliced && performance.now() - tY > 3) { yield; tY = performance.now(); }
      const s = steps[cz * ncx + cx];
      const c0 = cx * CHUNK, r0 = cz * CHUNK;
      const c1 = Math.min(c0 + CHUNK, m.cols - 1), r1 = Math.min(r0 + CHUNK, m.rows - 1);
      const nx = Math.ceil((c1 - c0) / s), nz = Math.ceil((r1 - r0) / s);
      const base = v;
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) put(Math.min(c0 + i * s, c1), Math.min(r0 + j * s, r1), 0);
      const W = nx + 1;
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const nw = base + j * W + i, ne = nw + 1, sw = nw + W, se = sw + 1;
        idx[k++] = nw; idx[k++] = sw; idx[k++] = ne; idx[k++] = sw; idx[k++] = se; idx[k++] = ne; // SW–NE diagonal
      }
      // skirts hide cracks between LOD levels
      const drop = s * cs * 0.75 + 1;
      const skirt = (n: number, at: (q: number) => [number, number, number], flip: boolean) => {
        const sb = v;
        for (let q = 0; q <= n; q++) { const [c, r] = at(q); put(c, r, drop); }
        for (let q = 0; q < n; q++) {
          const a = at(q)[2], b = at(q + 1)[2], c2 = sb + q, d2 = sb + q + 1;
          if (flip) { idx[k++] = a; idx[k++] = c2; idx[k++] = b; idx[k++] = b; idx[k++] = c2; idx[k++] = d2; }
          else { idx[k++] = a; idx[k++] = b; idx[k++] = c2; idx[k++] = b; idx[k++] = d2; idx[k++] = c2; }
        }
      };
      if (stepAt(cx, cz - 1) !== s) skirt(nx, (q) => [Math.min(c0 + q * s, c1), r0, base + q], false); // north edge
      if (stepAt(cx, cz + 1) !== s) skirt(nx, (q) => [Math.min(c0 + q * s, c1), r1, base + nz * W + q], true); // south
      if (stepAt(cx - 1, cz) !== s) skirt(nz, (q) => [c0, Math.min(r0 + q * s, r1), base + q * W], true); // west
      if (stepAt(cx + 1, cz) !== s) skirt(nz, (q) => [c1, Math.min(r0 + q * s, r1), base + q * W + nx], false); // east
    }
    ranges.push({ k0, k, sx, sz, yLo, yHi });
    }
    if (sliced) { yield; livePos.set(pos.subarray(0, v * 3)); liveNor.set(nor.subarray(0, v * 3)); liveIdx.set(idx.subarray(0, k)); }
    // each square's draw
    for (const R of ranges) {
    const { k0, sx, sz } = R;
    const part = this.parts[sz * nsx + sx], g = part.geometry;
    g.setDrawRange(k0, R.k - k0);
    part.visible = R.k > k0;
    const x0 = m.minX + sx * SUPER * CHUNK * cs, z0 = m.minZ + sz * SUPER * CHUNK * cs, w = SUPER * CHUNK * cs;
    if (R.k > k0) {
      const bx = Math.min(w, m.minX + (m.cols - 1) * cs - x0), bz = Math.min(w, m.minZ + (m.rows - 1) * cs - z0);
      g.boundingSphere!.center.set(x0 + bx / 2, (R.yLo + R.yHi) / 2, z0 + bz / 2);
      g.boundingSphere!.radius = Math.hypot(bx / 2, (R.yHi - R.yLo) / 2, bz / 2) + 1;
    }
    }
    const pa = this.geo.attributes.position as THREE.BufferAttribute, na = this.geo.attributes.normal as THREE.BufferAttribute, ia = this.geo.index!;
    // upload only what this build wrote
    pa.clearUpdateRanges(); pa.addUpdateRange(0, v * 3); na.clearUpdateRanges(); na.addUpdateRange(0, v * 3); ia.clearUpdateRanges(); ia.addUpdateRange(0, k);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.index!.needsUpdate = true;
    void ni;
  }
}

const GROUND_PARS = /* glsl */ `
precision highp sampler2DArray;
varying vec3 vWPos; varying vec3 vWNor;
uniform sampler2DArray uSdfA; uniform sampler2DArray uSdfB; uniform sampler2D uTileMap; uniform vec4 uTileGrid;
uniform float uSdfRange; uniform float uHasTiles;
uniform sampler2D uFar; uniform vec4 uFarRect; uniform float uHasFar;
uniform float uSnow; uniform float uWet; uniform float uSeason;
float gRough = 1.0;
float gHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float gNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(gHash(i), gHash(i+vec2(1,0)), f.x), mix(gHash(i+vec2(0,1)), gHash(i+vec2(1,1)), f.x), f.y); }
float gFbm(vec2 p){ return 0.5*gNoise(p) + 0.3*gNoise(p*2.13+7.1) + 0.2*gNoise(p*4.31+3.7); }
float gCov(float v){ float d = (v - 0.5) * 2.0 * uSdfRange; float aa = clamp(fwidth(d), 0.02, 1.5); return smoothstep(-aa, aa, d); }
float gDist(float v){ return (v - 0.5) * 2.0 * uSdfRange; }
`;

const GROUND_COLOR = /* glsl */ `
{
  vec2 wp = vWPos.xz;
  float dist = distance(cameraPosition, vWPos);
  float slope = 1.0 - clamp(normalize(vWNor).y, 0.0, 1.0);
  float nA = gFbm(wp * 0.035), nB = gFbm(wp * 0.6), nC = gNoise(wp * 7.0);
  float fine = 1.0 - smoothstep(25.0, 90.0, dist); // fade high-frequency detail with distance

  // ── lawn ──
  vec3 gSummer = vec3(0.235, 0.36, 0.13), gSpring = vec3(0.30, 0.42, 0.15), gFall = vec3(0.33, 0.37, 0.15),
       gLate = vec3(0.34, 0.36, 0.17), gWinter = vec3(0.40, 0.39, 0.22);
  vec3 grass = uSeason < 0.5 ? gWinter : uSeason < 1.5 ? gSpring : uSeason < 2.5 ? gSummer : uSeason < 3.5 ? gFall : gLate;
  grass *= 0.86 + 0.28 * nA;                       // big soft patches
  grass *= 0.94 + 0.12 * nB;                       // medium mottling
  grass *= 1.0 + fine * 0.10 * (nC - 0.5);         // blade-scale grain up close
  vec3 dirt = vec3(0.26, 0.21, 0.15) * (0.8 + 0.4 * nB);
  vec3 col = mix(grass, dirt, smoothstep(0.16, 0.30, slope)); // steep banks go to earth…
  // …and gorge walls to Ithaca shale: thin grey-brown horizontal beds, darker seams, a little iron staining.
  float bed = vWPos.y * 2.3 + gNoise(wp * 0.08) * 2.0;
  float strata = 0.5 + 0.5 * sin(bed * 6.2831) * (0.55 + 0.45 * gNoise(wp * 0.21 + vWPos.y));
  float seam = smoothstep(0.92, 1.0, fract(vWPos.y * 0.55 + gNoise(wp * 0.05) * 0.6));
  vec3 shale = mix(vec3(0.15, 0.15, 0.15), vec3(0.24, 0.23, 0.22), strata * 0.45 + 0.55 * nB); // dark grey Ithaca shale
  shale = mix(shale, vec3(0.30, 0.22, 0.16), 0.2 * gNoise(wp * 0.11 + vWPos.y * 0.3));
  shale *= 1.0 - 0.35 * seam;
  col = mix(col, shale, smoothstep(0.30, 0.48, slope));
  float rough = 0.96;
  float snowHold = 1.0;

  // ── paved surfaces from SDF tiles ──
  vec2 tc = (wp - uTileGrid.xy) / uTileGrid.z; vec2 ti = floor(tc); vec2 uv = tc - ti;
  float layer = -1.0;
  if (uHasTiles > 0.5 && ti.x >= 0.0 && ti.y >= 0.0 && ti.x < uTileGrid.w && ti.y < uTileGrid.w) {
    float lv = texelFetch(uTileMap, ivec2(ti), 0).r * 255.0; if (lv < 254.5) layer = lv;
  }
  float haveNear = 0.0;
  if (layer >= 0.0) {
    haveNear = 1.0;
    vec2 ddx = dFdx(tc), ddy = dFdy(tc);
    vec3 a = textureGrad(uSdfA, vec3(uv, layer), ddx, ddy).rgb;
    vec3 b = textureGrad(uSdfB, vec3(uv, layer), ddx, ddy).rgb;
    float cAsph = gCov(a.r), cWalk = gCov(a.g), cPave = gCov(a.b), cAth = gCov(b.r), cLine = gCov(b.g), cDirt = gCov(b.b);

    // unpaved paths / beds
    vec3 dirtPath = vec3(0.40, 0.34, 0.25) * (0.85 + 0.3 * nB) * (1.0 + fine * 0.2 * (nC - 0.5));
    col = mix(col, dirtPath, cDirt); rough = mix(rough, 0.98, cDirt);

    // athletic turf with mowing bands
    float band = step(0.5, fract(wp.x / 9.144)); // 10-yard bands
    vec3 turf = mix(vec3(0.13, 0.36, 0.17), vec3(0.16, 0.41, 0.20), band) * (0.95 + 0.1 * nB);
    col = mix(col, turf, cAth); rough = mix(rough, 0.9, cAth);

    // asphalt: dark, fine aggregate, soft worn tracks
    vec3 asph = vec3(0.115, 0.118, 0.125) * (0.9 + 0.22 * nA) * (1.0 + fine * 0.35 * (nC - 0.5));
    float dA = gDist(a.r);
    vec3 curb = vec3(0.52, 0.51, 0.48);
    float curbBand = smoothstep(-0.02, 0.03, dA) * (1.0 - smoothstep(0.16, 0.22, dA)) * fine; // kerb stone just inside the road edge
    col = mix(col, asph, cAsph);
    col = mix(col, curb, curbBand * cAsph * (1.0 - cWalk));
    rough = mix(rough, 0.88, cAsph); snowHold = mix(snowHold, 0.35, cAsph);

    // concrete walks: warm light grey, scored joints, darker edges
    vec3 conc = vec3(0.50, 0.485, 0.45) * (0.92 + 0.16 * nA) * (1.0 + fine * 0.10 * (nC - 0.5));
    vec2 jg = abs(fract(wp / 1.524) - 0.5);                       // 5 ft scoring
    float jw = clamp(fwidth(wp.x) / 1.524 * 1.5, 0.004, 0.2);
    float joint = (1.0 - smoothstep(0.5 - jw * 1.2 - 0.006, 0.5 - 0.004, max(jg.x, jg.y)));
    conc *= mix(0.80, 1.0, mix(1.0, joint, fine));
    float dW = gDist(a.g);
    conc *= 0.90 + 0.10 * smoothstep(0.0, 0.35, dW);              // soft edge darkening
    col = mix(col, conc, cWalk); rough = mix(rough, 0.82, cWalk); snowHold = mix(snowHold, 0.55, cWalk);

    // special paving: brick / stone pavers in a herringbone-ish weave
    vec2 pq = wp / vec2(0.22, 0.11); float row = floor(pq.y); pq.x += 0.5 * mod(row, 2.0);
    vec2 pf = abs(fract(pq) - 0.5); float mortar = smoothstep(0.42, 0.48, max(pf.x, pf.y));
    vec3 brick = mix(vec3(0.36, 0.20, 0.15), vec3(0.44, 0.26, 0.19), gHash(floor(pq))) ;
    brick = mix(brick, vec3(0.42, 0.40, 0.36), mortar * fine * 0.8) * (0.92 + 0.16 * nA);
    col = mix(col, brick, cPave); rough = mix(rough, 0.86, cPave); snowHold = mix(snowHold, 0.55, cPave);

    // painted lines
    col = mix(col, vec3(0.86, 0.86, 0.83), cLine * 0.92); rough = mix(rough, 0.6, cLine);
  }

  // ── far: class-colour map of the whole extent ──
  if (uHasFar > 0.5) {
    vec2 fuv = (wp - uFarRect.xy) / uFarRect.zw;
    if (fuv.x > 0.0 && fuv.y > 0.0 && fuv.x < 1.0 && fuv.y < 1.0) {
      vec3 farC = texture2D(uFar, vec2(fuv.x, 1.0 - fuv.y)).rgb;
      farC = mix(farC, col, 0.25) * (0.9 + 0.2 * nA);
      float f = max(1.0 - haveNear, smoothstep(330.0, 480.0, dist));
      col = mix(col, farC, f * 0.9);
    }
  }

  // ── weather ──
  float sn = clamp(uSnow * snowHold * (0.75 + 0.5 * nA), 0.0, 1.0);
  col = mix(col, vec3(0.86, 0.89, 0.93), sn); rough = mix(rough, 0.75, sn);
  col *= 1.0 - 0.22 * uWet * (1.0 - sn); rough = mix(rough, rough * 0.45, uWet * (1.0 - sn));
  diffuseColor.rgb = col;
  gRough = rough;
}
`;
