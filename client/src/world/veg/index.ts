/**
 * Gorge Town vegetation: every tree, shrub and conifer on campus.
 *
 *   createVegetation({ renderer, quality }) → Vegetation
 *     .setTrees(Float32Array of TREE_STRIDE records, species names)
 *     .update(camera, look, dt)   every frame
 *
 * Rendering (see treegen.ts / material.ts / impostor.ts):
 *   LOD0  full mesh (limb tubes + twig/leaf spray cards)          — "high" only, the nearest trees
 *   LOD1  same skeleton and cards, coarse tubes                   — out to where a tree is ~tile-sized on screen
 *   far   camera-facing impostors baked from the same meshes      — everything else, one draw call
 * Shadows are cast by a cheap prefix of the LOD1 index buffer for trees near the camera (all around, not only in view).
 * Trees are bucketed into 64 m chunks; per frame only chunks near the camera are walked, and the impostor buffer is
 * rebuilt only when the camera has moved or turned enough to change what is visible. No per-frame allocations.
 */
import * as THREE from "three";
import { SHADOW_LAYER } from "../layers";
import { TREE_STRIDE, type WorldLook } from "../types";
import { ImpostorAtlas } from "./impostor";
import { makeDepthMaterial, makeImpostorMaterial, makeTreeMaterial, makeUniforms, type VegUniforms } from "./material";
import { classify, seasonLeafGrow, seasonLook, seasonMaxDensity, type Classified, type Profile, type SeasonLook } from "./species";
import { makeAtlasAsync, makeVegTexturesAsync, type VegTextures } from "./textures";
import { generateVariant, type GeoData, type VariantGeo } from "./treegen";
import { VARIANTS, type VariantDef } from "./variants";

export interface Vegetation {
  group: THREE.Group;
  /** Float32 records of TREE_STRIDE (x, z, groundY, height, crownRadius, kind, species, seed); species = optional name table. */
  setTrees(data: Float32Array, species?: string[]): void;
  /** Call every frame: LOD/culling around the camera, wind, look (season, snow, night). */
  update(camera: THREE.PerspectiveCamera, look: WorldLook, dt: number): void;
  stats(): { trees: number; near: number; mid: number; far: number; triangles: number; drawCalls: number };
  dispose(): void;
}

/** Extras beyond the contract (dev page, tuning). Safe to ignore. */
export interface VegetationDebug {
  /** Force every tree to one LOD: 0 / 1 mesh, 2 impostor, -1 automatic. */
  forceLod: number;
  /** Per input record: variant index to use instead of the classifier's choice (-1 = automatic). Read by setTrees. */
  variantOverride: Int16Array | null;
  /** Wind strength 0..1 (default 0.35) and direction (x, z). */
  wind: THREE.Vector3;
  shadowRange: number;
  variants: VariantDef[];
  variantInfo(): { name: string; kind: number; height: number; radius: number; tris0: number; tris1: number; trisShadow: number }[];
  atlasTexture(): THREE.Texture | null;
  impostorTexture(): THREE.Texture | null;
  /** Mesh instances per variant this frame: [name, lod0, lod1]. */
  counts(): [string, number, number][];
  detail(): { tris0: number; tris1: number; trisShadow: number; trisImp: number; calls0: number; calls1: number; callsShadow: number; lodScale: number };
}

const INST = 20;
const IMP = 20;
const CHUNK = 64;

interface Quality {
  tilePx: number; impScale: number; impSS: number; lod0: boolean; triBudget: number; shadowRange: number; farDist: number; lod0Ratio: number;
}
const QUALITY: Record<"high" | "low", Quality> = {
  high: { tilePx: 512, impScale: 1, impSS: 4, lod0: true, triBudget: 340000, shadowRange: 85, farDist: 1700, lod0Ratio: 3.2 },
  low: { tilePx: 256, impScale: 0.5, impSS: 3, lod0: false, triBudget: 170000, shadowRange: 50, farDist: 1100, lod0Ratio: 0 },
};

interface Pool {
  geo: THREE.InstancedBufferGeometry;
  buf: THREE.InstancedInterleavedBuffer;
  arr: Float32Array;
  cap: number;
  n: number;
  mesh: THREE.Mesh;
  tris: number;
}

function baseGeometry(g: GeoData): THREE.BufferGeometry {
  const b = new THREE.BufferGeometry();
  b.setAttribute("position", new THREE.BufferAttribute(g.position, 3));
  b.setAttribute("normal", new THREE.BufferAttribute(g.normal, 3));
  b.setAttribute("uv", new THREE.BufferAttribute(g.uv, 2));
  b.setAttribute("aAnchor", new THREE.BufferAttribute(g.anchor, 3));
  b.setAttribute("aParams", new THREE.BufferAttribute(g.params, 4));
  b.setIndex(new THREE.BufferAttribute(g.index, 1));
  return b;
}

function makePool(base: THREE.BufferGeometry, cap: number, material: THREE.Material, start: number, count: number): Pool {
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  for (const name of ["position", "normal", "uv", "aAnchor", "aParams"]) geo.setAttribute(name, base.getAttribute(name));
  const arr = new Float32Array(cap * INST);
  const buf = new THREE.InstancedInterleavedBuffer(arr, INST, 1);
  buf.setUsage(THREE.DynamicDrawUsage);
  ["iA", "iB", "iC", "iD", "iE"].forEach((n, k) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, k * 4)));
  geo.setDrawRange(start, count);
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  return { geo, buf, arr, cap, n: 0, mesh, tris: count / 3 };
}

export async function createVegetation(opts: { renderer: THREE.WebGLRenderer; quality: "high" | "low" }): Promise<Vegetation> {
  const { renderer } = opts;
  const Q = QUALITY[opts.quality];
  const group = new THREE.Group();
  group.name = "vegetation";
  const defs = VARIANTS;
  const NV = defs.length;
  const U: VegUniforms = makeUniforms(NV);
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const ctxAA = !!renderer.getContext().getContextAttributes()?.antialias;

  // painted a tile per event-loop turn, then uploaded one texture per turn (no multi-second load freeze)
  const pause = () => new Promise<void>((r) => setTimeout(r, 0));
  let tex: VegTextures = await makeVegTexturesAsync(Q.tilePx, maxAniso, false, pause);
  renderer.initTexture(tex.atlas); await pause();
  renderer.initTexture(tex.bark); await pause();
  let texSpring = false;
  U.uAtlas.value = tex.atlas;
  U.uBark.value = tex.bark;
  U.uAtlasPx.value = tex.atlasPx;

  // ── generate the variants (a few ms each; yield so the page stays responsive)
  const geos: VariantGeo[] = [];
  for (let i = 0; i < NV; i++) {
    geos.push(generateVariant(defs[i]));
    if (i % 4 === 3) await new Promise<void>((r) => setTimeout(r, 0));
  }

  const mat0 = makeTreeMaterial(U, 0);
  const mat1 = makeTreeMaterial(U, 1);
  const mat1solo = makeTreeMaterial(U, 4);
  const matDepth = makeDepthMaterial(U);
  const base0: THREE.BufferGeometry[] = [], base1: THREE.BufferGeometry[] = [];
  const pool0: (Pool | null)[] = [], pool1: Pool[] = [], poolS: Pool[] = [];
  const onRender = (r: THREE.WebGLRenderer): void => {
    const rt = r.getRenderTarget();
    void rt; void ctxAA;
    U.uA2C.value = 0;
  };
  for (let i = 0; i < NV; i++) {
    const g = geos[i];
    const b1 = baseGeometry(g.lod1);
    base1.push(b1);
    const useLod0 = Q.lod0 && g.lod0.tris > g.lod1.tris * 1.25;
    if (useLod0) {
      const b0 = baseGeometry(g.lod0);
      base0.push(b0);
      const p0 = makePool(b0, 32, mat0, 0, g.lod0.index.length);
      p0.mesh.receiveShadow = true;
      p0.mesh.onBeforeRender = onRender;
      pool0.push(p0);
      group.add(p0.mesh);
    } else {
      base0.push(b1);
      pool0.push(null);
    }
    const mainCount = g.lod1.index.length - g.mainStart;
    const p1 = makePool(b1, 256, useLod0 ? mat1 : mat1solo, g.mainStart, mainCount);
    p1.mesh.receiveShadow = true;
    p1.mesh.onBeforeRender = onRender;
    pool1.push(p1);
    group.add(p1.mesh);
    // shadow-only pool: drawn in the shadow pass, zero instances in the colour pass
    const ps = makePool(b1, 256, mat1, 0, g.shadowCount);
    ps.mesh.castShadow = true;
    ps.mesh.layers.set(SHADOW_LAYER); // never visited by the colour pass
    ps.mesh.customDepthMaterial = matDepth;
    ps.mesh.onBeforeShadow = () => { ps.geo.instanceCount = ps.n; };
    ps.mesh.onAfterShadow = () => { ps.geo.instanceCount = 0; };
    poolS.push(ps);
    group.add(ps.mesh);
  }

  // ── impostors
  const atlas = new ImpostorAtlas(renderer, U, defs, geos, Q.lod0 ? base0 : base1, Q.impScale, Q.impSS);
  const impMat = makeImpostorMaterial(U, NV);
  const impQuad = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]);
  let impGeo = new THREE.InstancedBufferGeometry();
  let impBuf: THREE.InstancedInterleavedBuffer | null = null;
  let impArr = new Float32Array(0);
  const impMesh = new THREE.Mesh(impGeo, impMat);
  impMesh.frustumCulled = false;
  impMesh.matrixAutoUpdate = false;
  impMesh.receiveShadow = true;
  impMesh.renderOrder = 10;
  impMesh.visible = false;
  group.add(impMesh);
  let impCount = 0;

  // ── tree store (filled by setTrees), sorted by chunk
  let nTrees = 0;
  let inst = new Float32Array(0);
  let imp = new Float32Array(0);
  let tVar = new Uint8Array(0);
  let tH = new Float32Array(0);
  let tSeed = new Float32Array(0);
  let tProf: Profile[] = [];
  let permX = new Int32Array(0);
  let permZ = new Int32Array(0);
  let gx0 = 0, gz0 = 0, gnx = 0, gnz = 0;
  let cStart = new Int32Array(0), cCount = new Int32Array(0);
  let cMinY = new Float32Array(0), cMaxY = new Float32Array(0);
  let visChunks = new Int32Array(0);
  let visDist = new Float32Array(0);

  let season = -1;
  let needBake = true;
  let needImpFill = true;
  let lodScale = 1;
  const dbg: VegetationDebug = {
    forceLod: -1,
    variantOverride: null,
    wind: new THREE.Vector3(0.8, 0.35, 0.6),
    shadowRange: Q.shadowRange,
    variants: defs,
    variantInfo: () => defs.map((d, i) => ({
      name: d.name, kind: d.kind, height: geos[i].height, radius: geos[i].radius,
      tris0: pool0[i] ? geos[i].lod0.tris : geos[i].lod1.tris - geos[i].mainStart / 3, tris1: geos[i].lod1.tris - geos[i].mainStart / 3, trisShadow: geos[i].shadowCount / 3,
    })),
    atlasTexture: () => tex.atlas,
    impostorTexture: () => atlas.target.texture,
    detail: () => detail,
    counts: () => defs.map((d, i) => [d.name, pool0[i]?.n ?? 0, pool1[i].n] as [string, number, number]),
  };
  const detail = { tris0: 0, tris1: 0, trisShadow: 0, trisImp: 0, calls0: 0, calls1: 0, callsShadow: 0, lodScale: 1 };
  const statsOut = { trees: 0, near: 0, mid: 0, far: 0, triangles: 0, drawCalls: 0 };

  const _cls: Classified = { variant: 0, profile: null as unknown as Profile };
  const _look: SeasonLook = { leafA: new Float32Array(3), leafB: new Float32Array(3), density: 0, mix: 0, bark: new Float32Array(3) };

  /** Reference projected height (px) at which a tree with lodSize = its height hands over to the impostor. */
  const REF_PX = 78;

  function setTrees(data: Float32Array, species?: string[]): void {
    const n = Math.floor(data.length / TREE_STRIDE);
    nTrees = n;
    // bounds → chunk grid
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = data[i * TREE_STRIDE], z = data[i * TREE_STRIDE + 1];
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    if (n === 0) { minX = maxX = minZ = maxZ = 0; }
    gx0 = Math.floor(minX / CHUNK) * CHUNK; gz0 = Math.floor(minZ / CHUNK) * CHUNK;
    gnx = Math.max(1, Math.floor((maxX - gx0) / CHUNK) + 1); gnz = Math.max(1, Math.floor((maxZ - gz0) / CHUNK) + 1);
    const nc = gnx * gnz;
    cStart = new Int32Array(nc); cCount = new Int32Array(nc);
    cMinY = new Float32Array(nc).fill(Infinity); cMaxY = new Float32Array(nc).fill(-Infinity);
    visChunks = new Int32Array(nc); visDist = new Float32Array(nc);
    const chunkOf = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const cx = Math.min(gnx - 1, Math.floor((data[i * TREE_STRIDE] - gx0) / CHUNK));
      const cz = Math.min(gnz - 1, Math.floor((data[i * TREE_STRIDE + 1] - gz0) / CHUNK));
      const c = cz * gnx + cx;
      chunkOf[i] = c; cCount[c]++;
    }
    let acc = 0;
    for (let c = 0; c < nc; c++) { cStart[c] = acc; acc += cCount[c]; }
    const fill = new Int32Array(nc);
    const order = new Int32Array(n);
    for (let i = 0; i < n; i++) { const c = chunkOf[i]; order[cStart[c] + fill[c]++] = i; }

    inst = new Float32Array(n * INST);
    imp = new Float32Array(n * IMP);
    tVar = new Uint8Array(n); tH = new Float32Array(n); tSeed = new Float32Array(n);
    tProf = new Array(n);
    permX = new Int32Array(n); permZ = new Int32Array(n);
    for (let k = 0; k < n; k++) {
      const s = order[k] * TREE_STRIDE;
      const x = data[s], z = data[s + 1], y = data[s + 2];
      let h = data[s + 3], cr = data[s + 4];
      const kind = Math.round(data[s + 5]), sp = Math.round(data[s + 6]), seed = data[s + 7];
      if (!(h > 0.3)) h = 6;
      if (!(cr > 0.15)) cr = h * 0.3;
      const name = species && sp >= 0 && sp < species.length ? species[sp] : null;
      // seeds may be 0..1 or arbitrary integers — fold to a stable unit value
      const su = Math.abs(seed) > 1 ? ((Math.abs(seed) * 0.6180339887) % 1) : Math.abs(seed) + ((x * 0.137 + z * 0.291) % 1) * 1e-3;
      classify(kind, h, cr, name, su, _cls);
      const ov = dbg.variantOverride;
      if (ov && order[k] < ov.length && ov[order[k]] >= 0) _cls.variant = ov[order[k]];
      const v = _cls.variant, g = geos[v], def = defs[v];
      const sY = h / g.height;
      const sXZ = Math.min(sY * 1.6, Math.max(sY * 0.6, cr / g.radius));
      const rot = su * 97.13 % (Math.PI * 2);
      const pxImp = atlas.rects[v].h * 0.92 * (g.height / atlas.rects[v].worldH);
      const lodSize = h * (REF_PX / pxImp);
      tVar[k] = v; tH[k] = h; tSeed[k] = su; tProf[k] = _cls.profile;
      const o = k * INST;
      inst[o] = x; inst[o + 1] = y; inst[o + 2] = z; inst[o + 3] = sY;
      inst[o + 4] = rot; inst[o + 5] = sXZ; inst[o + 6] = su; inst[o + 7] = lodSize;
      inst[o + 19] = _cls.profile.barkType;
      const p = k * IMP;
      imp[p] = x; imp[p + 1] = y; imp[p + 2] = z; imp[p + 3] = sY;
      imp[p + 4] = sXZ; imp[p + 5] = rot; imp[p + 6] = v; imp[p + 7] = lodSize;
      imp[p + 15] = su;
      const c = chunkOf[order[k]];
      if (y < cMinY[c]) cMinY[c] = y;
      if (y + h > cMaxY[c]) cMaxY[c] = y + h;
      void def;
    }
    // per-chunk orderings along x and z for back-to-front impostor fills
    const tmp: number[] = [];
    for (let c = 0; c < nc; c++) {
      const s = cStart[c], m = cCount[c];
      if (!m) continue;
      tmp.length = 0;
      for (let i = 0; i < m; i++) tmp.push(s + i);
      tmp.sort((a, b) => inst[a * INST] - inst[b * INST]);
      for (let i = 0; i < m; i++) permX[s + i] = tmp[i];
      tmp.sort((a, b) => inst[a * INST + 2] - inst[b * INST + 2]);
      for (let i = 0; i < m; i++) permZ[s + i] = tmp[i];
    }
    // impostor instance buffer sized for everything (most views use a fraction of it)
    impGeo.dispose();
    impGeo = new THREE.InstancedBufferGeometry();
    impGeo.setAttribute("position", new THREE.BufferAttribute(impQuad, 3));
    impGeo.setIndex([0, 1, 2, 0, 2, 3]);
    impArr = new Float32Array(Math.max(1, n) * IMP);
    impBuf = new THREE.InstancedInterleavedBuffer(impArr, IMP, 1);
    impBuf.setUsage(THREE.DynamicDrawUsage);
    ["jA", "jB", "jC", "jD", "jE"].forEach((nm, k) => impGeo.setAttribute(nm, new THREE.InterleavedBufferAttribute(impBuf!, 4, k * 4)));
    impGeo.instanceCount = 0;
    impMesh.geometry = impGeo;
    statsOut.trees = n;
    seasonJob = null;
    if (season >= 0) applySeason();
    needImpFill = true;
  }

  function applySeason(): void {
    const it = applySeasonSteps();
    while (!it.next().done) { /* all at once */ }
  }
  let seasonJob: Generator<void, void, void> | null = null, firstLook = true;
  function* applySeasonSteps(): Generator<void, void, void> {
    for (let k = 0; k < nTrees; k++) {
      if ((k & 255) === 255) yield;
      const v = tVar[k];
      const everg = defs[v].evergreen;
      seasonLook(tProf[k], everg, season, tSeed[k], _look);
      const o = k * INST;
      inst[o + 8] = _look.leafA[0]; inst[o + 9] = _look.leafA[1]; inst[o + 10] = _look.leafA[2]; inst[o + 11] = _look.density;
      inst[o + 12] = _look.leafB[0]; inst[o + 13] = _look.leafB[1]; inst[o + 14] = _look.leafB[2]; inst[o + 15] = _look.mix;
      inst[o + 16] = _look.bark[0]; inst[o + 17] = _look.bark[1]; inst[o + 18] = _look.bark[2];
      const p = k * IMP;
      const m = _look.mix;
      imp[p + 8] = _look.leafA[0] * (1 - m) + _look.leafB[0] * m;
      imp[p + 9] = _look.leafA[1] * (1 - m) + _look.leafB[1] * m;
      imp[p + 10] = _look.leafA[2] * (1 - m) + _look.leafB[2] * m;
      imp[p + 11] = Math.min(1, _look.density / seasonMaxDensity(season, everg));
      // fine twigs and limbs/trunk, as the mesh shader colours them (see FRAG_COLOR in material.ts), before shading
      const bk = _look.bark;
      imp[p + 12] = (bk[0] * 0.3 + 0.0735); imp[p + 13] = (bk[1] * 0.3 + 0.056) * 0.95; imp[p + 14] = (bk[2] * 0.3 + 0.046) * 0.9;
      const bt = tProf[k].barkType;
      for (let c = 0; c < 3; c++) {
        imp[p + 16 + c] = bt === 2 ? (bk[c] * 0.8 * 0.6 + [0.62, 0.6, 0.5][c] * 0.4) / 0.95 : bk[c] * (bt === 1 ? 0.92 : 1.0);
      }
    }
    needImpFill = true;
  }

  function growPool(p: Pool, base: THREE.BufferGeometry, need: number): void {
    let cap = p.cap;
    while (cap < need) cap *= 2;
    const start = p.geo.drawRange.start, count = p.geo.drawRange.count;
    const old = p.geo;
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    for (const name of ["position", "normal", "uv", "aAnchor", "aParams"]) geo.setAttribute(name, base.getAttribute(name));
    const arr = new Float32Array(cap * INST);
    arr.set(p.arr.subarray(0, p.n * INST));
    const buf = new THREE.InstancedInterleavedBuffer(arr, INST, 1);
    buf.setUsage(THREE.DynamicDrawUsage);
    ["iA", "iB", "iC", "iD", "iE"].forEach((n, k) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buf, 4, k * 4)));
    geo.setDrawRange(start, count);
    geo.instanceCount = 0;
    p.geo = geo; p.buf = buf; p.arr = arr; p.cap = cap;
    p.mesh.geometry = geo;
    // free only the instance buffer wrapper; vertex buffers are shared with the other pools
    old.index = null;
    for (const name of ["position", "normal", "uv", "aAnchor", "aParams"]) old.deleteAttribute(name);
    old.dispose();
  }

  const _frustum = new THREE.Frustum();
  const _frustumWide = new THREE.Frustum();
  const _m = new THREE.Matrix4();
  const _p = new THREE.Matrix4();
  const _sphere = new THREE.Sphere();
  const _box = new THREE.Box3();
  const _cam = new THREE.Vector3();
  const _dir = new THREE.Vector3();
  const _lastPos = new THREE.Vector3(1e9, 0, 0);
  const _lastDir = new THREE.Vector3();
  let lastProj = 0;
  const grow0: number[] = new Array(NV).fill(0), grow1: number[] = new Array(NV).fill(0), growS: number[] = new Array(NV).fill(0);

  function fillImpostors(far: number): void {
    // chunks in the widened frustum, far → near
    let nv = 0;
    const nc = gnx * gnz;
    for (let c = 0; c < nc; c++) {
      if (!cCount[c]) continue;
      const cx = gx0 + ((c % gnx) + 0.5) * CHUNK, cz = gz0 + (Math.floor(c / gnx) + 0.5) * CHUNK;
      const dx = cx - _cam.x, dz = cz - _cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > (far + CHUNK) * (far + CHUNK)) continue;
      _sphere.center.set(cx, (cMinY[c] + cMaxY[c]) * 0.5, cz);
      _sphere.radius = Math.hypot(CHUNK * 0.71 + 14, (cMaxY[c] - cMinY[c]) * 0.5);
      if (!_frustumWide.intersectsSphere(_sphere)) continue;
      visChunks[nv] = c; visDist[c] = d2; nv++;
    }
    // insertion sort by distance, descending (the list is nearly sorted frame to frame; a few hundred entries)
    for (let i = 1; i < nv; i++) {
      const c = visChunks[i], d = visDist[c];
      let j = i - 1;
      while (j >= 0 && visDist[visChunks[j]] < d) { visChunks[j + 1] = visChunks[j]; j--; }
      visChunks[j + 1] = c;
    }
    let w = 0;
    for (let i = 0; i < nv; i++) {
      const c = visChunks[i];
      const s = cStart[c], m = cCount[c];
      const cx = gx0 + ((c % gnx) + 0.5) * CHUNK, cz = gz0 + (Math.floor(c / gnx) + 0.5) * CHUNK;
      const dx = cx - _cam.x, dz = cz - _cam.z;
      const useX = Math.abs(dx) > Math.abs(dz);
      const perm = useX ? permX : permZ;
      const descending = (useX ? dx : dz) > 0; // farthest first
      for (let q = 0; q < m; q++) {
        const k = perm[descending ? s + m - 1 - q : s + q];
        const src = k * IMP;
        for (let e = 0; e < IMP; e++) impArr[w + e] = imp[src + e];
        w += IMP;
      }
    }
    impCount = w / IMP;
    if (impBuf) {
      impBuf.clearUpdateRanges();
      impBuf.addUpdateRange(0, w);
      impBuf.needsUpdate = true;
    }
    impGeo.instanceCount = impCount;
  }

  function update(camera: THREE.PerspectiveCamera, look: WorldLook, _dt: number): void {
    // ── look: season / textures / impostor bake
    if (look.season !== season) {
      season = look.season;
      const spring = season === 1;
      if (spring !== texSpring) {
        // the spring / other leaf atlas is painted off the main thread (a 1–1.5 s paint here); swapped in when ready
        texSpring = spring;
        makeAtlasAsync(Q.tilePx, maxAniso, spring).then((atlas) => {
          if (texSpring !== spring || disposed) { atlas.dispose(); return; }
          const old = tex.atlas, bark = tex.bark;
          old.dispose();
          tex = { atlas, bark, atlasPx: tex.atlasPx, dispose() { atlas.dispose(); bark.dispose(); } };
          U.uAtlas.value = atlas;
          needBake = true;
        }).catch((e) => console.warn("veg atlas", e));
      }
      U.uLeafGrow.value = seasonLeafGrow(season);
      // per-tree colours for the new season: a few thousand trees per frame (one pass is a 60–120 ms task); the very
      // first colours (just loaded) are hidden until complete, so no tree is ever drawn without them
      if (!seasonJob && firstLook) group.visible = false;
      const job = (seasonJob = applySeasonSteps());
      // pumped in its own short tasks (not per frame: a slow-frame device would take seconds)
      const pump = () => {
        if (seasonJob !== job) return;
        const t0 = performance.now(), budget = firstLook ? 40 : 6; // first look: few tasks, each under the 50 ms mark
        while (performance.now() - t0 < budget) if (job.next().done) { seasonJob = null; needBake = true; if (firstLook) { firstLook = false; group.visible = true; } return; }
        setTimeout(pump, 0);
      };
      pump();
    }
    if (needBake) {
      atlas.bake((i) => seasonMaxDensity(season, defs[i].evergreen));
      needBake = false;
    }
    camera.updateMatrixWorld();
    _cam.setFromMatrixPosition(camera.matrixWorld);
    camera.getWorldDirection(_dir);
    U.uTime.value = look.time;
    U.uCamPos.value.copy(_cam);
    U.uSnow.value = look.snow;
    U.uNight.value = look.night;
    U.uSunDir.value.copy(look.sunDir);
    const day = Math.max(0, 1 - look.night) * Math.min(1, Math.max(0, look.sunDir.y * 6));
    U.uSunCol.value.setRGB(1.6 * day, 1.5 * day, 1.3 * day);
    const wl = Math.hypot(dbg.wind.x, dbg.wind.z) || 1;
    U.uWind.value.set(dbg.wind.x / wl, dbg.wind.z / wl, dbg.wind.y, 0);
    U.uTune.value.set(0.62, U.uA2C.value > 0.5 ? 0.45 : 0.5, 0.36, 0);

    // ── LOD distances from projected size
    const vh = renderer.domElement.height || 800;
    const focal = vh / (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(0.01, camera.zoom);
    let k1 = (focal / REF_PX) * lodScale;
    let k0 = Q.lod0 ? k1 / Q.lod0Ratio : 0;
    const d0max = 48, d1min = 9, d1max = 260;
    let shadowR = dbg.shadowRange * Math.min(1, lodScale + 0.25);
    if (dbg.forceLod === 0) { k0 = 1e6; k1 = 2e6; }
    else if (dbg.forceLod === 1) { k0 = 0; k1 = 2e6; }
    else if (dbg.forceLod === 2) { k0 = 0; k1 = 0; }
    const forced = dbg.forceLod >= 0;
    U.uLodK.value.set(k0, k1, shadowR, 0);
    U.uLodC.value.set(forced ? 1e9 : d0max, forced ? (dbg.forceLod === 2 ? 0.0001 : 1e9) : d1min, forced ? (dbg.forceLod === 2 ? 0.0001 : 1e9) : d1max, 0);

    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m);

    // ── mesh LODs: walk chunks around the camera
    for (let v = 0; v < NV; v++) {
      const p0 = pool0[v];
      if (p0) p0.n = 0;
      pool1[v].n = 0; poolS[v].n = 0;
      grow0[v] = 0; grow1[v] = 0; growS[v] = 0;
    }
    if (nTrees > 0) {
      const meshR = forced ? 1e9 : Math.max(Math.min(d1max, 40 * k1), shadowR);
      const ix0 = Math.max(0, Math.floor((_cam.x - meshR - gx0) / CHUNK)), ix1 = Math.min(gnx - 1, Math.floor((_cam.x + meshR - gx0) / CHUNK));
      const iz0 = Math.max(0, Math.floor((_cam.z - meshR - gz0) / CHUNK)), iz1 = Math.min(gnz - 1, Math.floor((_cam.z + meshR - gz0) / CHUNK));
      for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
        const c = iz * gnx + ix;
        const m = cCount[c];
        if (!m) continue;
        const bx0 = gx0 + ix * CHUNK, bz0 = gz0 + iz * CHUNK;
        // distance from camera to the chunk footprint
        const ddx = Math.max(bx0 - _cam.x, 0, _cam.x - (bx0 + CHUNK)), ddz = Math.max(bz0 - _cam.z, 0, _cam.z - (bz0 + CHUNK));
        const cd = Math.hypot(ddx, ddz);
        if (cd > meshR) continue;
        _box.min.set(bx0 - 12, cMinY[c] - 1, bz0 - 12); _box.max.set(bx0 + CHUNK + 12, cMaxY[c] + 2, bz0 + CHUNK + 12);
        const chunkVisible = _frustum.intersectsBox(_box);
        if (!chunkVisible && cd > shadowR) continue;
        const s = cStart[c];
        for (let k = s; k < s + m; k++) {
          const o = k * INST;
          const x = inst[o], y = inst[o + 1], z = inst[o + 2];
          const dx = x - _cam.x, dy = y - _cam.y, dz = z - _cam.z;
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const ls = inst[o + 7];
          const d1 = forced ? (dbg.forceLod === 2 ? 0 : 1e9) : Math.min(d1max, Math.max(d1min, ls * k1));
          const h = tH[k];
          const sr = shadowR * Math.min(1, 0.35 + h * 0.11);
          const inShadow = dist < sr && dbg.forceLod !== 2;
          if (dist >= d1 && !inShadow) continue;
          const v = tVar[k];
          if (inShadow) {
            const ps = poolS[v];
            if (ps.n < ps.cap) {
              const w = ps.n * INST;
              for (let e = 0; e < INST; e++) ps.arr[w + e] = inst[o + e];
              ps.arr[w + 7] = sr / Math.max(1, shadowR); // per-instance shadow range factor (see depth shader)
              ps.n++;
            } else growS[v]++;
          }
          if (dist >= d1 || !chunkVisible) continue;
          _sphere.center.set(x, y + h * 0.5, z);
          _sphere.radius = h * 0.75 + 2;
          if (!_frustum.intersectsSphere(_sphere)) continue;
          const d0 = forced ? (dbg.forceLod === 0 ? 1e9 : 0) : Math.min(d0max, ls * k0);
          const p0 = pool0[v];
          if (p0 && dist < d0) {
            if (p0.n < p0.cap) {
              const w = p0.n * INST;
              for (let e = 0; e < INST; e++) p0.arr[w + e] = inst[o + e];
              p0.n++;
            } else grow0[v]++;
          }
          if (!p0 || dist > d0 * 0.93 - 0.01) {
            const p1 = pool1[v];
            if (p1.n < p1.cap) {
              const w = p1.n * INST;
              for (let e = 0; e < INST; e++) p1.arr[w + e] = inst[o + e];
              p1.n++;
            } else grow1[v]++;
          }
        }
      }
    }
    // upload + accounting
    let t0 = 0, t1 = 0, ts = 0, c0 = 0, c1 = 0, cs = 0, n0 = 0, n1 = 0;
    for (let v = 0; v < NV; v++) {
      const p0 = pool0[v], p1 = pool1[v], ps = poolS[v];
      if (p0) {
        if (grow0[v]) growPool(p0, base0[v], p0.cap + grow0[v]);
        p0.geo.instanceCount = p0.n; p0.mesh.visible = p0.n > 0;
        if (p0.n) { p0.buf.clearUpdateRanges(); p0.buf.addUpdateRange(0, p0.n * INST); p0.buf.needsUpdate = true; t0 += p0.n * p0.tris; c0++; n0 += p0.n; }
      }
      if (grow1[v]) growPool(p1, base1[v], p1.cap + grow1[v]);
      p1.geo.instanceCount = p1.n; p1.mesh.visible = p1.n > 0;
      if (p1.n) { p1.buf.clearUpdateRanges(); p1.buf.addUpdateRange(0, p1.n * INST); p1.buf.needsUpdate = true; t1 += p1.n * p1.tris; c1++; n1 += p1.n; }
      if (growS[v]) growPool(ps, base1[v], ps.cap + growS[v]);
      ps.geo.instanceCount = 0; ps.mesh.visible = ps.n > 0;
      if (ps.n) { ps.buf.clearUpdateRanges(); ps.buf.addUpdateRange(0, ps.n * INST); ps.buf.needsUpdate = true; ts += ps.n * ps.tris; cs++; }
    }

    // ── impostors: refill only when the view has changed enough
    const projKey = camera.fov * 1000 + camera.aspect;
    if (needImpFill || _lastPos.distanceToSquared(_cam) > 36 || _lastDir.dot(_dir) < 0.9925 || projKey !== lastProj) {
      _p.copy(camera.projectionMatrix);
      _p.elements[0] *= 0.72; _p.elements[5] *= 0.72; // widen so small turns don't need a refill
      _m.multiplyMatrices(_p, camera.matrixWorldInverse);
      _frustumWide.setFromProjectionMatrix(_m);
      fillImpostors(Q.farDist);
      _lastPos.copy(_cam); _lastDir.copy(_dir); lastProj = projKey;
      needImpFill = false;
    }
    impMesh.visible = impCount > 0 && dbg.forceLod !== 0 && dbg.forceLod !== 1;

    // ── keep within the triangle budget by pulling LOD distances in (dense woods) and letting them back out
    const total = t0 + t1 + ts + impCount * 2;
    if (!forced) {
      if (total > Q.triBudget) lodScale = Math.max(0.3, lodScale * (total > Q.triBudget * 1.3 ? 0.9 : 0.97));
      else if (total < Q.triBudget * 0.7 && lodScale < 1) lodScale = Math.min(1, lodScale * 1.02);
    }
    detail.tris0 = t0; detail.tris1 = t1; detail.trisShadow = ts; detail.trisImp = impCount * 2;
    detail.calls0 = c0; detail.calls1 = c1; detail.callsShadow = cs; detail.lodScale = lodScale;
    statsOut.near = n0; statsOut.mid = n1; statsOut.far = impCount;
    statsOut.triangles = total;
    statsOut.drawCalls = c0 + c1 + cs + (impMesh.visible ? 1 : 0);
  }

  let disposed = false;
  function dispose(): void {
    disposed = true;
    for (const b of base1) b.dispose();
    for (let i = 0; i < NV; i++) if (pool0[i]) base0[i].dispose();
    for (const p of [...pool0, ...pool1, ...poolS]) if (p) { p.geo.index = null; p.geo.dispose(); }
    impGeo.dispose();
    mat0.dispose(); mat1.dispose(); mat1solo.dispose(); matDepth.dispose(); impMat.dispose();
    atlas.dispose();
    tex.dispose();
    group.removeFromParent();
  }

  const api: Vegetation & { debug: VegetationDebug } = { group, setTrees, update, stats: () => statsOut, dispose, debug: dbg };
  return api;
}

export type { VegetationDebug as VegDebug };
export { VARIANTS } from "./variants";
