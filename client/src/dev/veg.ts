/**
 * Vegetation preview page  —  /dev/veg.html
 *
 *   season=0..4   snow=0..1   night=1         look
 *   x, z, az, el, dist                         orbit a point of the real campus (az = bearing looked along, el = degrees above)
 *   fp=1                                       first-person: stand at x,z (1.7 m), look along az, pitch el
 *   kind=0..4 | variant=name                   single-specimen turntable (h, r, seed, species optional)
 *   grid=1 [&kind=k]                           specimen sheet: every variant (or every variant of one kind, ×3 sizes)
 *   lod=0|1|2                                  force LOD (0/1 mesh, 2 impostor)       q=low      aa=0      wind=0..1
 *   synth=1                                    force the synthetic test forest even if /campus/trees.bin exists
 *   show=atlas|imp                             show the twig/leaf atlas or the baked impostor atlas
 *
 * Sets window.__ready = true (and adds <i id="ready">) once the view has settled.
 */
import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { TREE_STRIDE, type WorldLook } from "../world/types";
import { SHADOW_LAYER } from "../world/layers";
import { createVegetation, VARIANTS, type VegDebug, type Vegetation } from "../world/veg";

const Q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (Q.has(k) && Q.get(k) !== "" && isFinite(Number(Q.get(k))) ? Number(Q.get(k)) : d);
const season = Math.min(4, Math.max(0, Math.round(num("season", 4)))) as WorldLook["season"];
const snow = num("snow", 0);
const night = num("night", 0) > 0;
const gridMode = num("grid", 0) > 0;
const kindParam = Q.has("kind") ? Math.round(num("kind", 0)) : -1;
const variantParam = Q.get("variant");
const specimen = !gridMode && (kindParam >= 0 || !!variantParam);
const flat = gridMode || specimen;
const quality = Q.get("q") === "low" ? "low" : "high";

/** Representative species per form, so the specimen sheet shows real bark / bloom / fall colour. */
const SPECIMEN: Record<string, string[]> = {
  oak: ["Quercus rubra"], maple: ["Acer saccharum", "Acer rubrum"], elm: ["Ulmus americana"], locust: ["Gleditsia triacanthos"],
  tall: ["Platanus x acerifolia", "Liriodendron tulipifera"], birch: ["Betula papyrifera"], young: ["Acer rubrum", "Ginkgo biloba"],
  youngwide: ["Quercus bicolor"], spruce: ["Picea abies"], pine: ["Pinus strobus"], blackpine: ["Pinus nigra"], hemlock: ["Tsuga canadensis"],
  crabapple: ["Malus species"], cherry: ["Prunus serrulata"], dogwood: ["Cornus florida", "Cercis canadensis"], clump: ["Amelanchier species", "Magnolia x soulangeana"],
  fastigiate: ["Carpinus betulus"], arborvitae: ["Thuja occidentalis"], shrub: [], evergreenshrub: ["Taxus baccata"],
};
const specimenNames: string[] = [];
function specimenSpecies(variant: string, n: number): number {
  const list = SPECIMEN[variant] ?? [];
  if (!list.length) return -1;
  const name = Q.get("species") ?? list[n % list.length];
  let i = specimenNames.indexOf(name);
  if (i < 0) { specimenNames.push(name); i = specimenNames.length - 1; }
  return i;
}

const canvas = document.getElementById("c") as HTMLCanvasElement;
const statsEl = document.getElementById("stats") as HTMLPreElement;
const labelEl = document.getElementById("label") as HTMLDivElement;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: num("aa", 1) > 0, powerPreference: "high-performance" });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.55;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(gridMode ? 13 : specimen ? 30 : 60, innerWidth / innerHeight, 0.3, 6000);

// ── sky + light, mirroring the game's Environment so colours here are the colours there
const sky = new Sky();
sky.scale.setScalar(10000);
scene.add(sky);
const sunEl = num("sunEl", night ? -25 : flat ? 36 : 27) * (Math.PI / 180);
const sunAz = num("sunAz", flat ? 235 : 205) * (Math.PI / 180);
const sunDir = new THREE.Vector3(Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), -Math.cos(sunAz) * Math.cos(sunEl));
const day = THREE.MathUtils.smoothstep(sunEl, -0.12, 0.25);
{
  const u = sky.material.uniforms;
  u.sunPosition.value.copy(sunDir);
  u.turbidity.value = 4;
  u.rayleigh.value = 1.2 + (1 - Math.min(1, Math.max(sunEl, -0.05) * 4)) * 1.5;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.85;
}
const hemi = new THREE.HemisphereLight("#cfe4ff", "#5b6b45", 1.1 + 0.15 * day);
hemi.color.set("#7d8fc4").lerp(new THREE.Color("#cfe4ff"), day);
hemi.groundColor.set("#3a4560").lerp(new THREE.Color("#5b6b45"), day);
const sun = new THREE.DirectionalLight("#fff4e0", 3.2 * day);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const shadowHalf = gridMode ? 80 : 70;
{
  const s = sun.shadow.camera;
  s.left = s.bottom = -shadowHalf; s.right = s.top = shadowHalf; s.near = 1; s.far = 600;
  s.layers.enable(SHADOW_LAYER);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
}
const moon = new THREE.DirectionalLight("#9fb4ff", 1.0 * (1 - day));
moon.position.set(-200, 300, 150);
scene.add(hemi, sun, sun.target, moon);
if (!flat) scene.fog = new THREE.Fog(new THREE.Color("#1b2540").lerp(new THREE.Color("#c9d6e3"), day), 250, 1400);

// ── terrain
interface TerrainMeta { cols: number; rows: number; cellSize: number; minX: number; minZ: number }
let tMeta: TerrainMeta | null = null;
let tData: Float32Array | null = null;
/** WORLD_FORMAT surface rule: each cell split along its SW→NE diagonal. */
function heightAt(x: number, z: number): number {
  const m = tMeta, d = tData;
  if (!m || !d) return 0;
  const fx = Math.min(m.cols - 1.001, Math.max(0, (x - m.minX) / m.cellSize));
  const fz = Math.min(m.rows - 1.001, Math.max(0, (z - m.minZ) / m.cellSize));
  const x0 = Math.floor(fx), z0 = Math.floor(fz), tx = fx - x0, tz = fz - z0;
  const i = z0 * m.cols + x0;
  const nw = d[i], ne = d[i + 1], sw = d[i + m.cols], se = d[i + m.cols + 1];
  // row 0 is north; SW = (x0, z0+1), NE = (x0+1, z0)
  if (tx + tz <= 1) return nw + (ne - nw) * tx + (sw - nw) * tz;
  return se + (sw - se) * (1 - tx) + (ne - se) * (1 - tz);
}

const LAWN = ["#8a8767", "#6f8d48", "#5c843c", "#73823f", "#757a4a"][season];
function groundColor(out: THREE.Color, slope: number, n: number): void {
  out.set(LAWN);
  const hsl = { h: 0, s: 0, l: 0 };
  out.getHSL(hsl);
  out.setHSL(hsl.h + (n - 0.5) * 0.02, hsl.s * (0.9 + n * 0.2), hsl.l * (0.94 + n * 0.12));
  if (slope > 0.5) out.lerp(new THREE.Color("#6d675c"), Math.min(1, (slope - 0.5) * 1.6));
  if (snow > 0) out.lerp(new THREE.Color("#eef2f6"), Math.min(1, snow * 1.1) * (slope > 0.9 ? 0.4 : 1));
}

function terrainPatch(cx: number, cz: number, half: number, step: number, drop: number): THREE.Mesh {
  const n = Math.floor((half * 2) / step) + 1;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3);
  const c = new THREE.Color();
  const x0 = Math.round((cx - half) / step) * step, z0 = Math.round((cz - half) / step) * step;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = x0 + i * step, z = z0 + j * step, o = (j * n + i) * 3;
    const y = heightAt(x, z);
    pos[o] = x; pos[o + 1] = y - drop; pos[o + 2] = z;
    const sl = Math.hypot(heightAt(x + 2, z) - heightAt(x - 2, z), heightAt(x, z + 2) - heightAt(x, z - 2)) / 4;
    const nn = (Math.sin(x * 0.071) * Math.cos(z * 0.053) + Math.sin(x * 0.013 + z * 0.017)) * 0.25 + 0.5;
    groundColor(c, sl, nn);
    col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let k = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
    idx[k++] = a; idx[k++] = d; idx[k++] = b; idx[k++] = b; idx[k++] = d; idx[k++] = e;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.receiveShadow = true;
  return mesh;
}

// ── tree data
function synthTrees(cx: number, cz: number): { data: Float32Array; species: string[] } {
  const species = ["Quercus rubra", "Acer rubrum", "Acer saccharum", "Ulmus americana", "Gleditsia triacanthos", "Platanus x acerifolia",
    "Betula papyrifera", "Picea abies", "Pinus strobus", "Tsuga canadensis", "Malus species", "Prunus serrulata", "Cornus florida",
    "Amelanchier species", "Thuja occidentalis", "Carpinus betulus", "Pinus nigra", "Fagus grandifolia", "Ginkgo biloba", "Cercis canadensis"];
  const rows: number[] = [];
  let s = 12345;
  const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const add = (x: number, z: number, h: number, r: number, kind: number, sp: number): void => {
    rows.push(x, z, heightAt(x, z), h, r, kind, sp, rnd());
  };
  // an allée of big shade trees, east–west
  for (let i = -8; i <= 8; i++) for (const side of [-1, 1]) {
    const sp = [0, 1, 2, 3, 5, 4][Math.abs(i) % 6];
    add(cx + i * 15 + rnd() * 2, cz + side * 9 + rnd(), 15 + rnd() * 8, 6 + rnd() * 3.5, 0, sp);
  }
  // quad specimens
  for (let i = 0; i < 40; i++) {
    const sp = [0, 0, 1, 2, 3, 4, 5, 6, 17, 18][Math.floor(rnd() * 10)];
    add(cx + (rnd() - 0.5) * 260, cz - 30 - rnd() * 150, 9 + rnd() * 16, 3.5 + rnd() * 6.5, 0, sp);
  }
  // ornamentals in clumps, a shrub border, a columnar screen
  for (let c = 0; c < 6; c++) {
    const ox = cx + (rnd() - 0.5) * 220, oz = cz + 30 + rnd() * 70;
    for (let i = 0; i < 5; i++) add(ox + (rnd() - 0.5) * 16, oz + (rnd() - 0.5) * 16, 3.5 + rnd() * 3.5, 2 + rnd() * 2, 2, [10, 11, 12, 13, 19][Math.floor(rnd() * 5)]);
  }
  for (let i = 0; i < 40; i++) add(cx - 60 + i * 2.4, cz + 20 + Math.sin(i * 0.4) * 1.5, 1.2 + rnd() * 1.2, 0.9 + rnd() * 0.6, 4, rnd() < 0.5 ? -1 : 14);
  for (let i = 0; i < 14; i++) add(cx + 70 + i * 3.2, cz + 24, 8 + rnd() * 6, 1.2 + rnd() * 1.1, 3, rnd() < 0.5 ? 14 : 15);
  // conifer stand
  for (let i = 0; i < 60; i++) add(cx - 150 + (rnd() - 0.5) * 90, cz - 60 + (rnd() - 0.5) * 110, 10 + rnd() * 16, 2.6 + rnd() * 3, 1, [7, 8, 9, 16][Math.floor(rnd() * 4)]);
  // a dense wood (gorge-edge density), species unknown
  for (let i = 0; i < 2600; i++) {
    const x = cx + 140 + rnd() * 380, z = cz - 320 + rnd() * 420;
    const con = rnd() < 0.16;
    add(x, z, con ? 12 + rnd() * 16 : 13 + rnd() * 15, con ? 2.4 + rnd() * 2.5 : 3 + rnd() * 4.5, con ? 1 : 0, -1);
  }
  // scattered far trees so the horizon is populated
  for (let i = 0; i < 6000; i++) {
    const a = rnd() * Math.PI * 2, d = 320 + rnd() * 1300;
    const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
    const con = rnd() < 0.2;
    add(x, z, 8 + rnd() * 18, 3 + rnd() * 5, con ? 1 : 0, rnd() < 0.5 ? -1 : Math.floor(rnd() * 10));
  }
  return { data: new Float32Array(rows), species };
}

async function loadReal(): Promise<{ data: Float32Array; species: string[] } | null> {
  if (num("synth", 0) > 0) return null;
  try {
    const [jr, br] = await Promise.all([fetch("/campus/trees.json"), fetch("/campus/trees.bin")]);
    if (!jr.ok || !br.ok || !(jr.headers.get("content-type") ?? "").includes("json")) return null;
    const j = await jr.json();
    const buf = await br.arrayBuffer();
    if (buf.byteLength < TREE_STRIDE * 4 || buf.byteLength % (TREE_STRIDE * 4) !== 0) return null;
    return { data: new Float32Array(buf), species: (j.species as string[]) ?? [] };
  } catch {
    return null;
  }
}

function overlayTexture(tex: THREE.Texture, mode: number): void {
  const m = new THREE.ShaderMaterial({
    uniforms: { t: { value: tex }, mode: { value: mode } }, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: `uniform sampler2D t; uniform float mode; varying vec2 vUv;
      void main(){ vec4 s = texture2D(t, mode > 0.5 ? vUv : vec2(vUv.x, 1.0 - vUv.y));
        vec3 c = mode > 0.5 ? mix(vec3(0.75, 0.82, 0.9), vec3(s.g * 0.6 + s.r * 0.1, s.r * 0.8 + s.g * 0.5, s.g * 0.5) / max(s.a, 0.01), s.a)
                            : mix(mix(vec3(0.8, 0.86, 0.92), vec3(0.25, 0.2, 0.17), s.r), vec3(0.25, 0.5, 0.2) * s.a, s.g);
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false; q.renderOrder = 999;
  scene.add(q);
}

async function main(): Promise<void> {
  // terrain (optional)
  if (!flat) {
    try {
      const mr = await fetch("/campus/terrain.json");
      if (mr.ok) {
        const m = (await mr.json()) as TerrainMeta;
        const b = await (await fetch("/campus/terrain.bin")).arrayBuffer();
        if (b.byteLength === m.cols * m.rows * 4) { tMeta = m; tData = new Float32Array(b); }
      }
    } catch { /* flat ground */ }
  }
  const tx = num("x", 30), tz = num("z", -330);

  const veg = (await createVegetation({ renderer, quality })) as Vegetation & { debug: VegDebug & { variantOverride?: Int16Array | null } };
  scene.add(veg.group);
  const dbg = veg.debug;
  dbg.forceLod = Q.has("lod") ? Math.round(num("lod", -1)) : gridMode ? 0 : -1;
  dbg.wind.y = num("wind", 0.35);
  const info = dbg.variantInfo();

  let label = "";
  let target = new THREE.Vector3(tx, 0, tz);
  let camPos = new THREE.Vector3();

  if (flat) {
    const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(LAWN).lerp(new THREE.Color("#eef2f6"), Math.min(1, snow)) });
    const recs: number[] = [];
    const over: number[] = [];
    const strips: { y: number; x0: number; x1: number }[] = [];
    if (gridMode) {
      const rowsDef: number[][] = kindParam >= 0
        ? [VARIANTS.map((_, i) => i).filter((i) => VARIANTS[i].kind === kindParam)]
        : [VARIANTS.map((_, i) => i).filter((i) => VARIANTS[i].kind === 0), VARIANTS.map((_, i) => i).filter((i) => VARIANTS[i].kind !== 0)];
      let y = 0;
      let maxW = 0;
      rowsDef.forEach((row) => {
        const sizes = kindParam >= 0 ? [1, 0.72, 1.18] : [1];
        let x = 0;
        let rowH = 0;
        const startIdx = recs.length;
        let nth = 0;
        for (const sc of sizes) { for (const vi of row) {
          const g = info[vi];
          const h = g.height * sc, r = g.radius * sc * (sc < 1 ? 1.1 : 0.95);
          x += r + 2.2;
          recs.push(x, 0, y, h, r, VARIANTS[vi].kind, specimenSpecies(VARIANTS[vi].name, nth), 0.137 + vi * 0.071 + sc * 0.31);
          over.push(vi);
          x += r + 2.2;
          rowH = Math.max(rowH, h);
        } nth++; }
        for (let i = startIdx; i < recs.length; i += TREE_STRIDE) recs[i] -= x / 2;
        strips.push({ y, x0: -x / 2 - 6, x1: x / 2 + 6 });
        maxW = Math.max(maxW, x);
        y -= rowH + 9;
      });
      for (const s of strips) {
        const g = new THREE.PlaneGeometry(s.x1 - s.x0, 46);
        g.rotateX(-Math.PI / 2);
        const m = new THREE.Mesh(g, mat);
        m.position.set((s.x0 + s.x1) / 2, s.y, -6);
        m.receiveShadow = true;
        scene.add(m);
      }
      const top = info.reduce((a, g) => Math.max(a, g.height), 0);
      const midY = (top + y + 9) / 2;
      target.set(0, midY, 0);
      const spanY = top - (y + 9) + 10;
      const d = Math.max((maxW + 14) / (2 * Math.tan((camera.fov * camera.aspect * Math.PI) / 360)), spanY / (2 * Math.tan((camera.fov * Math.PI) / 360)));
      const el = num("el", 4) * (Math.PI / 180);
      camPos.set(0, midY + Math.sin(el) * d, Math.cos(el) * d);
      label = `specimen sheet · season ${season}${snow ? " · snow " + snow : ""} · LOD ${dbg.forceLod}`;
    } else {
      let vi = variantParam ? VARIANTS.findIndex((v) => v.name === variantParam) : VARIANTS.findIndex((v) => v.kind === kindParam);
      if (vi < 0) vi = 0;
      const g = info[vi];
      const h = num("h", g.height), r = num("r", g.radius * (h / g.height));
      recs.push(0, 0, 0, h, r, VARIANTS[vi].kind, specimenSpecies(VARIANTS[vi].name, Math.round(num("n", 0))), num("seed", 0.4321));
      over.push(vi);
      const gg = new THREE.CircleGeometry(400, 48);
      gg.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(gg, mat);
      m.receiveShadow = true;
      scene.add(m);
      const az = num("az", 20) * (Math.PI / 180), el = num("el", 6) * (Math.PI / 180);
      const d = num("dist", h * 2.3 + 4);
      target.set(0, h * 0.5, 0);
      camPos.set(Math.sin(az) * Math.cos(el) * d, h * 0.5 + Math.sin(el) * d, Math.cos(az) * Math.cos(el) * d);
      label = `${VARIANTS[vi].name} · ${h.toFixed(1)} m · season ${season}`;
    }
    dbg.variantOverride = new Int16Array(over);
    veg.setTrees(new Float32Array(recs), specimenNames);
  } else {
    const real = await loadReal();
    const trees = real ?? synthTrees(tx, tz);
    veg.setTrees(trees.data, trees.species);
    const ty = heightAt(tx, tz);
    scene.add(terrainPatch(tx, tz, 220, 4, 0));
    scene.add(terrainPatch(tx, tz, 1800, 24, 0.6));
    const az = num("az", 0) * (Math.PI / 180), el = num("el", 14) * (Math.PI / 180);
    if (num("fp", 0) > 0) {
      camPos.set(tx, ty + 1.7, tz);
      target.set(tx + Math.sin(az) * Math.cos(el) * 50, ty + 1.7 + Math.sin(el) * 50, tz - Math.cos(az) * Math.cos(el) * 50);
    } else {
      const d = num("dist", 90);
      target.set(tx, ty + num("ty", 6), tz);
      camPos.set(tx - Math.sin(az) * Math.cos(el) * d, target.y + Math.sin(el) * d, tz + Math.cos(az) * Math.cos(el) * d);
      const gy = heightAt(camPos.x, camPos.z) + 1.5;
      if (camPos.y < gy) camPos.y = gy;
    }
    label = `${real ? "campus trees.bin" : "synthetic test forest"} · x ${tx} z ${tz} · season ${season}${snow ? " · snow " + snow : ""}${night ? " · night" : ""}`;
  }
  camera.position.copy(camPos);
  camera.lookAt(target);
  labelEl.textContent = label;

  const show = Q.get("show");
  const look: WorldLook = { night: night ? 1 : 0, sunDir, snow, wet: 0, season, time: num("t", 0) };
  const shadowCenter = flat ? target.clone().setY(0) : (num("fp", 0) > 0 ? camPos.clone() : target.clone());
  if (gridMode) shadowCenter.set(0, target.y, 0);
  sun.position.copy(shadowCenter).addScaledVector(sunDir.y > 0.05 ? sunDir : new THREE.Vector3(0, 1, 0), 250);
  sun.target.position.copy(shadowCenter);

  let frames = 0;
  let last = performance.now();
  let acc = 0;
  const fixedT = Q.has("t");
  const tick = (): void => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc = acc * 0.9 + dt * 0.1;
    if (!fixedT) look.time += dt;
    veg.update(camera, look, dt);
    if (show && frames === 1) overlayTexture(show === "imp" ? dbg.impostorTexture()! : dbg.atlasTexture()!, show === "imp" ? 1 : 0);
    renderer.render(scene, camera);
    frames++;
    if (frames % 10 === 2) {
      const s = veg.stats(), d = dbg.detail();
      statsEl.textContent =
        `trees ${s.trees}   near ${s.near}  mid ${s.mid}  far ${s.far}\n` +
        `veg triangles ${s.triangles}  (lod0 ${d.tris0}  lod1 ${d.tris1}  shadow ${d.trisShadow}  impostor ${d.trisImp})\n` +
        `veg draw calls ${s.drawCalls}  (lod0 ${d.calls0}  lod1 ${d.calls1}  shadow ${d.callsShadow}  impostor 1)   lodScale ${d.lodScale.toFixed(2)}\n` +
        `renderer: calls ${renderer.info.render.calls}  tris ${renderer.info.render.triangles}   ${quality}  ${(acc * 1000).toFixed(0)} ms/frame`;
    }
    if (frames === 14 && !(window as unknown as { __ready?: boolean }).__ready) {
      (window as unknown as { __ready?: boolean; __veg?: unknown }).__ready = true;
      (window as unknown as { __veg?: unknown }).__veg = { stats: veg.stats(), detail: dbg.detail(), info: renderer.info.render };
      const i = document.createElement("i");
      i.id = "ready";
      document.body.appendChild(i);
    }
    requestAnimationFrame(tick);
  };
  addEventListener("resize", () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  });
  tick();
}

main().catch((e) => {
  statsEl.textContent = "error: " + (e as Error).message;
  console.error(e);
});
