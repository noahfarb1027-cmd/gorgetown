// Architecture preview: /dev/arch.html?fac=2013&az=250&el=12&dist=90&hour=14[&night=1][&lod=far][&grid=1][&q=low][&infer=1][&id=osm123][&set=2013,2020]
import * as THREE from "three";
import { createArch, type NearBuilding } from "../world/arch";
import type { BuildingRecord, BuildingStyle, BuildingsFile, RoofMesh, WorldLook } from "../world/types";

const p = new URLSearchParams(location.search);
const num = (k: string, d: number) => (p.has(k) ? Number(p.get(k)) : d);
const info = document.getElementById("info")!;
const canvas = document.getElementById("game") as HTMLCanvasElement;
const TEST = ["2013", "2010T", "2010", "2001", "3002", "2020", "2047", "2000", "3009", "1001", "2033A", "2087", "1027", "2004", "3003", "2086"];
/** Preferred view bearing per test building (camera sits at this compass bearing from the building). */
const VIEW: Record<string, [number, number, number?]> = { "2013": [250, 10], "2010T": [60, 14, 110], "2010": [70, 16], "2001": [80, 12], "3002": [200, 14], "2020": [80, 12], "2047": [20, 14], "2000": [330, 16], "3009": [200, 16], "1001": [300, 14], "2033A": [300, 14], "2087": [250, 12], "1027": [270, 12], "2004": [180, 14], "3003": [200, 16], "2086": [130, 12] };

async function j<T>(u: string): Promise<T | null> { try { const r = await fetch(u); return r.ok && (r.headers.get("content-type") ?? "").includes("json") ? ((await r.json()) as T) : null; } catch { return null; } }
async function bin(u: string) { try { const r = await fetch(u); return r.ok && !(r.headers.get("content-type") ?? "").includes("html") ? await r.arrayBuffer() : null; } catch { return null; } }

function adaptV1(b: any): BuildingRecord {
  const base = b.base ?? 0, h = Math.max(3, b.h ?? 10), top = base + h;
  return {
    id: "cu" + b.id + (b.part ? "." + b.part : ""), fac: b.code ?? undefined, name: b.name ?? null, kind: b.kind === "Bridge" ? "bridge" : b.kind === "Outline" ? "outline" : "cu",
    ring: b.ring, holes: b.holes, grade: b.ring.map(() => base), base, h, top, eave: top, rim: b.ring.map((q: number[]) => [q[0], q[1], top] as [number, number, number]),
    roof: { form: "flat", pitch: 0, color: "#6b6e73", v0: 0, vn: 0, i0: 0, in: 0 }, deck: b.deck,
  };
}

/** Tour mode (?tour=1&q=low&hour=15): loads the REAL game world once and exposes
 *  window.__go(fac|"x,z", az, el, dist, ty) → Promise that resolves when near buildings around it are built.
 *  Lets one browser session screenshot many buildings (scripts: /tmp/claude-0/arch/tour.cjs). */
async function tourMode() {
  const { World } = await import("../world/world");
  const { makeRenderer, Pipeline, pickQuality } = await import("../post");
  const quality = pickQuality();
  const renderer = makeRenderer(canvas, quality);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(num("fov", 55), innerWidth / innerHeight, 0.3, 30000);
  const world = new World(scene, renderer, quality);
  const pipe = new Pipeline(renderer, quality, scene, camera);
  const { installPerfStats } = await import("./perfstats");
  const perf = installPerfStats(renderer);
  await world.load("/campus", (pct, l) => (info.textContent = `${Math.round(pct * 100)}% ${l}`));
  for (const [k, g] of Object.entries({ buildings: world.buildings.group, props: world.props.group, water: world.water.group, backdrop: world.backdrop.group, collectibles: world.collectibles.group }))
    g.userData.perfTag = k;
  const focus = new THREE.Vector3(30, 0, -330);
  let last = performance.now(), frames = 0;
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    world.update(dt, focus, camera);
    pipe.setNight(world.look.night);
    pipe.render(scene, camera, dt);
    perf.frame();
    frames++;
    if (frames % 30 === 0) { const s = perf.last; info.textContent = `calls ${s.calls} (shadow ${s.shadowCalls})  tris ${(s.tris / 1000).toFixed(0)}k (shadow ${(s.shadowTris / 1000).toFixed(0)}k)  near ${world.buildings.nearCount}  q ${quality}`; }
    requestAnimationFrame(loop);
  };
  loop();
  if (p.get("noveg") === "1" && world.veg) world.veg.group.visible = false;
  (window as any).__world = world;
  (window as any).__stats = (n = 10) => perf.sample(n);
  (window as any).__go = async (at: string, azD: number, elD: number, dist: number, ty = 6) => {
    let x = 0, z = 0;
    if (at.includes(",")) [x, z] = at.split(",").map(Number);
    else { const b = world.buildings.byFac.get(at)?.[0] ?? world.buildings.find(at); if (!b) return "nofac " + at; x = b.cx; z = b.cz; }
    const az = THREE.MathUtils.degToRad(azD), el = THREE.MathUtils.degToRad(elD);
    const gy = world.terrain.heightAt(x, z);
    const target = new THREE.Vector3(x, gy + ty, z);
    camera.position.set(x + Math.sin(az) * Math.cos(el) * dist, target.y + Math.sin(el) * dist, z - Math.cos(az) * Math.cos(el) * dist);
    const minY = world.terrain.heightAt(camera.position.x, camera.position.z) + 1.6;
    if (camera.position.y < minY) camera.position.y = minY;
    camera.lookAt(target);
    focus.set(x, gy, z);
    const B = world.buildings as any;
    const f0 = frames;
    await new Promise<void>((res) => { const t = () => (frames - f0 > 12 && !B.queue.length ? res() : setTimeout(t, 200)); setTimeout(t, 500); });
    const f1 = frames;
    await new Promise<void>((res) => { const t = () => (frames - f1 > 8 ? res() : setTimeout(t, 100)); t(); });
    return `ok near=${B.nearCount}`;
  };
  (window as any).__ready = true;
}

(async () => {
  if (p.has("tour")) return tourMode();
  const quality = p.get("q") === "low" ? "low" : "high";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  const night = num("night", 0);
  const scene = new THREE.Scene();
  const skyDay = new THREE.Color("#b9cfe6"), skyNight = new THREE.Color("#0b1020");
  scene.background = skyDay.clone().lerp(skyNight, night);
  scene.fog = new THREE.Fog(scene.background as THREE.Color, 600, 4000);
  const hemi = new THREE.HemisphereLight("#cfe0f5", "#8a8672", 1.15 * (1 - night) + 0.1);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight("#fff1dc", 2.9 * (1 - night) + 0.12 * night);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const hour = num("hour", 14);
  const sa = ((hour - 12) / 12) * Math.PI, se = Math.max(0.12, Math.sin(((hour - 6) / 12) * Math.PI) * 0.72);
  const sunDir = new THREE.Vector3(Math.sin(sa) * Math.cos(se), Math.sin(se), Math.cos(sa) * Math.cos(se)).normalize(); // noon = south (+z)

  const t0 = performance.now();
  const arch = await createArch({ renderer, quality });
  const tInit = performance.now() - t0;
  const look: WorldLook = { night, sunDir, snow: num("snow", 0), wet: num("wet", 0), season: 4, time: 0 };
  arch.setLook(look);

  // data
  let recs: BuildingRecord[]; let pos: Float32Array | null = null, idx: Uint32Array | null = null, v2 = false;
  const f2 = p.get("v1") ? null : await j<BuildingsFile>("/campus/buildings2.json");
  if (f2?.buildings?.length) {
    recs = f2.buildings; v2 = true;
    const [a, b] = await Promise.all([bin("/campus/shells.pos.bin"), bin("/campus/shells.idx.bin")]);
    if (a && b) { pos = new Float32Array(a); idx = new Uint32Array(b); }
  } else recs = ((await j<{ buildings: any[] }>("/campus/buildings.json"))?.buildings ?? []).map(adaptV1);
  const styles: Record<string, BuildingStyle> = (await j<Record<string, BuildingStyle>>("/campus/styles.json")) ?? {};
  for (const f of ["central_north", "central_south", "east_central", "far_east", "north", "west"]) Object.assign(styles, (await j<Record<string, BuildingStyle>>(`/@fs/home/user/gorgetown/data/styles/${f}.styles.json`)) ?? {});
  const props = await j<{ entrances?: { x: number; z: number; fac?: string; main?: boolean }[] }>("/campus/props.json");
  const roofOf = (rec: BuildingRecord): RoofMesh | null => {
    const r = rec.roof;
    if (!pos || !idx || !r || !r.vn || !r.in) return null;
    return { positions: pos.subarray(r.v0 * 3, (r.v0 + r.vn) * 3), indices: idx.subarray(r.i0, r.i0 + r.in) };
  };

  const far = p.get("lod") === "far";
  const stats: any[] = [];
  const nears: NearBuilding[] = [];
  function add(rec: BuildingRecord) {
    const authored = p.get("infer") ? null : rec.fac ? styles[rec.fac] ?? null : null;
    const style = arch.resolveStyle(rec, authored);
    const ents = (props?.entrances ?? []).filter((e) => e.fac && rec.fac && String(e.fac) === rec.fac).map((e) => ({ x: e.x, z: e.z, main: e.main }));
    const t = performance.now();
    if (far) {
      const g = arch.buildFar(rec, roofOf(rec), style);
      const m = new THREE.Mesh(g, arch.farMaterial); m.castShadow = m.receiveShadow = true; scene.add(m);
      stats.push({ fac: rec.fac ?? rec.id, name: rec.name, tris: (g.index?.count ?? 0) / 3, roofTris: (rec.roof?.in ?? 0) / 3, ms: +(performance.now() - t).toFixed(1), calls: 1 });
    } else {
      const nb = arch.buildNear(rec, roofOf(rec), style, ents);
      nb.group.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.name !== "glass") o.castShadow = true; o.receiveShadow = true; });
      scene.add(nb.group); nears.push(nb);
      stats.push({ fac: rec.fac ?? rec.id, name: rec.name, arch: style.archetype, tris: nb.triangles, roofTris: (rec.roof?.in ?? 0) / 3, ms: +(performance.now() - t).toFixed(1), calls: nb.group.children.length, doors: nb.doors.length });
    }
  }
  function groundFor(rs: BuildingRecord[], cx: number, cz: number, R: number) {
    const pts: number[][] = [];
    for (const r of rs) r.ring.forEach((q, i) => { if (i % 2 === 0) pts.push([q[0], q[1], r.grade?.[i] ?? r.base]); });
    const N = 48, g = new THREE.PlaneGeometry(R * 2, R * 2, N, N); g.rotateX(-Math.PI / 2);
    const P = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i) + cx, z = P.getZ(i) + cz; let w = 0, y = 0;
      for (const q of pts) { const d2 = (q[0] - x) ** 2 + (q[1] - z) ** 2 + 4; const k = 1 / (d2 * d2); w += k; y += k * q[2]; }
      P.setXYZ(i, x, w ? y / w - 0.02 : 0, z);
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: night ? "#4d5547" : "#7d8463", roughness: 1 }));
    m.receiveShadow = true; scene.add(m);
  }
  const center = (rs: BuildingRecord[]) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const r of rs) { for (const q of r.ring) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); } y0 = Math.min(y0, r.base); y1 = Math.max(y1, r.top); }
    return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, y0, y1, r: Math.hypot(x1 - x0, z1 - z0) / 2 };
  };
  const camFor = (c: ReturnType<typeof center>, az: number, el: number, dist: number, aspect: number) => {
    const cam = new THREE.PerspectiveCamera(num("fov", 40), aspect, 0.5, 6000);
    const a = THREE.MathUtils.degToRad(az), e = THREE.MathUtils.degToRad(el);
    const ty = c.y0 + (c.y1 - c.y0) * 0.42;
    cam.position.set(c.x + Math.sin(a) * Math.cos(e) * dist, Math.max(ty + Math.sin(e) * dist, c.y0 + 1.7), c.z - Math.cos(a) * Math.cos(e) * dist);
    cam.lookAt(c.x, ty, c.z);
    return cam;
  };
  const aimSun = (c: ReturnType<typeof center>) => {
    sun.target.position.set(c.x, c.y0, c.z); sun.position.copy(sun.target.position).addScaledVector(sunDir, 400);
    const s = sun.shadow.camera; const R = c.r + 30; s.left = -R; s.right = R; s.top = R; s.bottom = -R; s.near = 50; s.far = 900; s.updateProjectionMatrix();
    sun.target.updateMatrixWorld();
  };

  const byFac = (f: string) => recs.filter((r) => r.fac === f && r.kind !== "underground");
  const views: { c: ReturnType<typeof center>; cam: THREE.PerspectiveCamera; label: string }[] = [];
  const grid = p.has("grid");
  if (grid) {
    let set = p.get("set") ? p.get("set")!.split(",") : TEST;
    if (p.get("grid") === "infer") {
      // a spread of un-specced buildings
      const un = recs.filter((r) => (!r.fac || !styles[r.fac]) && r.kind !== "bridge" && r.kind !== "underground");
      const st = Math.floor(un.length / 16); set = []; for (let i = 0; i < 16; i++) set.push("#" + un[(i * st + num("o", 7)) % un.length].id);
    }
    const cols = Math.ceil(Math.sqrt(set.length * 1.4)), rows = Math.ceil(set.length / cols);
    set.forEach((f, i) => {
      const rs = f.startsWith("#") ? recs.filter((r) => r.id === f.slice(1)) : byFac(f);
      if (!rs.length) return;
      rs.forEach(add);
      const c = center(rs); groundFor(rs, c.x, c.z, c.r * 2.5 + 40);
      const v = VIEW[f] ?? [num("az", 200), 14];
      const cam = camFor(c, v[0], v[1], v[2] ?? Math.max(c.r * 2.6, (c.y1 - c.y0) * 2.4) + 12, (innerWidth / cols) / (innerHeight / rows));
      views.push({ c, cam, label: `${rs[0].fac ?? rs[0].id} ${rs[0].name ?? ""}`.slice(0, 34) });
      const d = document.createElement("div"); d.className = "lab"; d.textContent = views[views.length - 1].label;
      d.style.left = ((i % cols) * 100) / cols + "%"; d.style.top = (Math.floor(i / cols) * 100) / rows + "%"; document.body.appendChild(d);
    });
    const draw = () => {
      renderer.setScissorTest(true);
      views.forEach((v, i) => {
        const w = innerWidth / cols, h = innerHeight / rows, x = (i % cols) * w, y = innerHeight - (Math.floor(i / cols) + 1) * h;
        renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h);
        aimSun(v.c); renderer.render(scene, v.cam);
      });
    };
    draw(); draw();
  } else {
    const fac = p.get("fac") ?? "2013";
    let rs = p.get("id") ? recs.filter((r) => r.id === p.get("id")) : byFac(fac);
    if (!rs.length) rs = recs.filter((r) => (r.name ?? "").toLowerCase().includes(fac.toLowerCase())).slice(0, 1);
    if (!rs.length) { info.textContent = "no building " + fac; (window as any).__ready = true; return; }
    const c = center(rs);
    if (p.has("ctx")) { const R = num("ctx", 120); for (const r of recs) if (!rs.includes(r) && r.kind !== "underground" && Math.hypot(r.ring[0][0] - c.x, r.ring[0][1] - c.z) < R) add(r); }
    rs.forEach(add);
    groundFor(rs, c.x, c.z, c.r * 3 + 150);
    const v = VIEW[fac] ?? [200, 14];
    const cam = camFor(c, num("az", v[0]), num("el", v[1]), num("dist", Math.max(c.r * 2.6, (c.y1 - c.y0) * 2.4) + 12), innerWidth / innerHeight);
    if (p.has("ty")) { cam.position.y += num("ty", 0); }
    aimSun(c);
    renderer.render(scene, cam); renderer.render(scene, cam);
    stats.forEach((s) => (s.frameCalls = renderer.info.render.calls));
  }
  (window as any).__stats = stats;
  info.textContent = `${v2 ? "v2 shells" : "v1"} · init ${tInit.toFixed(0)}ms · ` + stats.slice(0, 18).map((s) => `${s.fac}:${(s.tris / 1000).toFixed(1)}k/${s.ms}ms/${s.calls}dc`).join("  ");
  (window as any).__ready = true;
})().catch((e) => { info.textContent = "ERROR " + e.message + "\n" + e.stack; console.error(e); (window as any).__ready = true; });
