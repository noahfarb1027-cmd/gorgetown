// Roof-shell preview: /dev/shells.html?fac=2013[,2010T,...]&dist=120&az=200&el=35   or ?x=&z=&dist=&az=&el=
// Several comma-separated fac codes / ids -> contact sheet (one tile per building). &walls=0 hides walls, &wire=1 edges.
import * as THREE from "three";
import type { BuildingRecord, BuildingsFile } from "../world/types";

const q = new URLSearchParams(location.search);
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.setScissorTest(true);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xcfd6dc);
scene.add(new THREE.HemisphereLight(0xdfe8f2, 0x8a8478, 1.1));
const sun = new THREE.DirectionalLight(0xfff2de, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);
const ground = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8f957f }));
ground.receiveShadow = true;
scene.add(ground);

type Target = { x: number; z: number; y: number; r: number; label: string };

(async () => {
  const [file, posBuf, idxBuf] = await Promise.all([
    fetch("/campus/buildings2.json").then((r) => r.json() as Promise<BuildingsFile>),
    fetch("/campus/shells.pos.bin").then((r) => r.arrayBuffer()),
    fetch("/campus/shells.idx.bin").then((r) => r.arrayBuffer()),
  ]);
  const POS = new Float32Array(posBuf), IDX = new Uint32Array(idxBuf);
  const tm = await fetch("/campus/terrain.json").then((r) => r.json());
  const TH = new Float32Array(await fetch("/campus/terrain.bin").then((r) => r.arrayBuffer()) as ArrayBuffer);
  const terrainPatch = (cx: number, cz: number, half: number) => {
    const c0 = Math.max(0, Math.floor((cx - half - tm.minX) / tm.cellSize)), c1 = Math.min(tm.cols - 1, Math.ceil((cx + half - tm.minX) / tm.cellSize));
    const r0 = Math.max(0, Math.floor((cz - half - tm.minZ) / tm.cellSize)), r1 = Math.min(tm.rows - 1, Math.ceil((cz + half - tm.minZ) / tm.cellSize));
    const nc = c1 - c0 + 1, nr = r1 - r0 + 1;
    if (nc < 2 || nr < 2) return;
    const pos = new Float32Array(nc * nr * 3), idx: number[] = [];
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) {
      const o = (r * nc + c) * 3;
      pos[o] = tm.minX + (c0 + c) * tm.cellSize; pos[o + 1] = TH[(r0 + r) * tm.cols + c0 + c]; pos[o + 2] = tm.minZ + (r0 + r) * tm.cellSize;
    }
    for (let r = 0; r < nr - 1; r++) for (let c = 0; c < nc - 1; c++) {
      const a = r * nc + c, b2 = a + 1, d = a + nc, e = d + 1;
      idx.push(a, d, b2, b2, d, e);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x8f957f }));
    m.receiveShadow = true;
    scene.add(m);
  };
  const B = file.buildings;
  const targets: Target[] = [];
  const centre = (b: BuildingRecord) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: Math.hypot(x1 - x0, z1 - z0) / 2 };
  };
  const facs = (q.get("fac") ?? "").split(",").filter(Boolean);
  for (const f of facs) {
    const bs = B.filter((b) => b.fac === f || b.id === f);
    if (!bs.length) { console.warn("no building", f); continue; }
    const b = bs.reduce((a, c) => (centre(c).r > centre(a).r ? c : a));
    const c = centre(b);
    targets.push({ x: c.x, z: c.z, y: b.base, r: Math.max(c.r, b.h * 0.8, 8), label: `${b.fac ?? b.id} ${b.name ?? ""} · ${b.kind} · ${b.roof.form} ${b.roof.pitch}° · h ${b.h} · ${b.roof.in / 3} tris${b.flags ? " · " + b.flags.join(",") : ""}` });
  }
  if (!targets.length) targets.push({ x: num("x", 30), z: num("z", -330), y: num("y", 0), r: num("dist", 150) / 2.4, label: "" });
  const range = q.has("dist") ? num("dist", 150) * 1.5 : 0;
  for (const t of targets) terrainPatch(t.x, t.z, Math.max(range, t.r * 3.2) + 60);
  ground.visible = false;
  const near = (b: BuildingRecord) => targets.some((t) => { const c = centre(b); return Math.hypot(c.x - t.x, c.z - t.z) < Math.max(range, t.r * 3.2) + c.r; });

  // merged geometry: roofs (vertex colours), walls
  const rp: number[] = [], rc: number[] = [], wp: number[] = [];
  const col = new THREE.Color();
  const showWalls = q.get("walls") !== "0", mono = q.get("mono") === "1";
  for (const b of B) {
    if (!near(b)) continue;
    if (mono) col.set(0xb9bcc0); else col.set(b.roof.color); col.convertSRGBToLinear();
    const { v0, i0 } = b.roof;
    for (let i = 0; i < b.roof.in; i++) {
      const v = (v0 + IDX[i0 + i]) * 3;
      rp.push(POS[v], POS[v + 1], POS[v + 2]);
      rc.push(col.r, col.g, col.b);
    }
    if (!showWalls) continue;
    const bottom = b.kind === "bridge" ? (b.deck ?? b.base) - 1.2 : b.base - 0.5;
    if (b.kind === "underground") continue;
    const wall = (rim: [number, number, number][]) => {
      for (let i = 0; i < rim.length; i++) {
        const a = rim[i], c = rim[(i + 1) % rim.length];
        if (a[0] === c[0] && a[1] === c[1]) continue;
        // outward-facing for a CCW (seen from above) ring
        wp.push(a[0], bottom, a[1], a[0], a[2], a[1], c[0], c[2], c[1], a[0], bottom, a[1], c[0], c[2], c[1], c[0], bottom, c[1]);
      }
    };
    wall(b.rim);
    for (const h of b.holeRims ?? []) wall(h);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3));
  rg.setAttribute("color", new THREE.Float32BufferAttribute(rc, 3));
  rg.computeVertexNormals();
  const roofs = new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  roofs.castShadow = roofs.receiveShadow = true;
  scene.add(roofs);
  if (q.get("wire") === "1") scene.add(new THREE.LineSegments(new THREE.EdgesGeometry(rg, 1), new THREE.LineBasicMaterial({ color: 0x111111 })));
  const wg = new THREE.BufferGeometry();
  wg.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3));
  wg.computeVertexNormals();
  const walls = new THREE.Mesh(wg, new THREE.MeshLambertMaterial({ color: 0xd9d6cf, side: THREE.DoubleSide }));
  walls.castShadow = walls.receiveShadow = true;
  scene.add(walls);

  const n = targets.length, cols = Math.min(n, Math.ceil(Math.sqrt(n * (innerWidth / innerHeight) / 1.3))), rows = Math.ceil(n / cols);
  const cw = Math.floor(innerWidth / cols), ch = Math.floor(innerHeight / rows);
  const cam = new THREE.PerspectiveCamera(num("fov", 35), cw / ch, 1, 20000);
  const az = THREE.MathUtils.degToRad(num("az", 200)), el = THREE.MathUtils.degToRad(num("el", 35));
  const sunAz = THREE.MathUtils.degToRad(num("sunaz", 235)), sunEl = THREE.MathUtils.degToRad(num("sunel", 38));
  targets.forEach((t, i) => {
    if (!t.label) return;
    const d = document.createElement("div");
    d.className = "lab";
    d.textContent = t.label;
    d.style.left = (i % cols) * cw + 4 + "px";
    d.style.top = Math.floor(i / cols) * ch + 4 + "px";
    d.style.maxWidth = cw - 16 + "px";
    document.body.appendChild(d);
  });
  const draw = () => {
    targets.forEach((t, i) => {
      const dist = num("dist", t.r * 4.4);
      const ty = t.y + num("ty", t.r * 0.25);
      cam.position.set(t.x + Math.sin(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, t.z - Math.cos(az) * Math.cos(el) * dist);
      cam.lookAt(t.x, ty, t.z);
      ground.position.set(t.x, t.y - 0.05, t.z);
      ground.scale.setScalar(Math.max(dist * 1.6, 200));
      const R = Math.max(dist * 0.7, t.r * 1.6);
      sun.target.position.set(t.x, t.y, t.z);
      sun.position.set(t.x + Math.sin(sunAz) * Math.cos(sunEl) * 600, t.y + Math.sin(sunEl) * 600, t.z - Math.cos(sunAz) * Math.cos(sunEl) * 600);
      const sc = sun.shadow.camera;
      sc.left = -R; sc.right = R; sc.top = R; sc.bottom = -R; sc.near = 50; sc.far = 1400;
      sc.updateProjectionMatrix();
      sun.target.updateMatrixWorld();
      const x = (i % cols) * cw, y = innerHeight - (Math.floor(i / cols) + 1) * ch;
      renderer.setViewport(x, y, cw, ch);
      renderer.setScissor(x, y, cw, ch);
      renderer.render(scene, cam);
    });
  };
  draw();
  requestAnimationFrame(() => { draw(); (window as any).__ready = true; });
})();
