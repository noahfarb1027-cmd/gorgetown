// Interior preview: /dev/interior.html?fac=2010T&room=stair | ?fac=<any> | ?name=Goldwin | ?kind=library   (+ night=1, x,y,z,yaw,pitch,fov, q=low, arch=<archetype>)
// WASD / arrows walk, drag to look, E uses the nearest exit/hotspot.
import * as THREE from "three";
import { createInteriors, type InteriorHandle } from "../interiors";
import type { BuildingRecord, BuildingStyle, WorldLook } from "../world/types";

const p = new URLSearchParams(location.search);
const num = (k: string, d: number) => (p.has(k) ? Number(p.get(k)) : d);
const canvas = document.getElementById("game") as HTMLCanvasElement, info = document.getElementById("info")!, prompt = document.getElementById("prompt")!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
const camera = new THREE.PerspectiveCamera(num("fov", 70), innerWidth / innerHeight, 0.08, 600);
const interiors = createInteriors({ renderer, quality: p.get("q") === "low" ? "low" : "high" });
const look: WorldLook = { night: num("night", 0), sunDir: new THREE.Vector3(0.45, 0.62, 0.64).normalize(), snow: 0, wet: 0, season: 2, time: 0 };

async function records(): Promise<BuildingRecord[]> {
  for (const u of ["/campus/buildings2.json", "/campus/buildings.json"]) {
    try {
      const r = await fetch(u); if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) continue;
      const d = await r.json(), list = (Array.isArray(d) ? d : d.buildings) as any[];
      return list.map((b) => ({ ...b, id: String(b.id), fac: b.fac ?? b.code, name: b.name ?? null, ring: b.ring ?? [], h: b.h ?? 10 })) as BuildingRecord[];
    } catch { /* next */ }
  }
  return [];
}

(async () => {
  const recs = await records(), fac = p.get("fac"), nm = p.get("name")?.toLowerCase();
  let rec = recs.find((b) => (fac ? b.fac === fac : nm ? (b.name ?? "").toLowerCase().includes(nm) : false));
  if (!rec) rec = { id: "dev", fac: fac ?? undefined, name: p.get("name") ?? "Example Hall", kind: "cu", ring: [[0, 0], [30, 0], [30, 20], [0, 20]], h: 12 } as unknown as BuildingRecord;
  const style = p.has("arch") ? ({ archetype: p.get("arch") } as unknown as BuildingStyle) : null;
  const facts = p.has("built") ? { name: rec.name ?? "Example Hall", built: num("built", 1900) } : null;
  let h: InteriorHandle = await interiors.enter(rec, style, facts, p.get("room") ?? p.get("kind") ?? undefined);
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(); let yaw = 0, pitch = 0;
  const place = (first: boolean) => {
    pos.copy(h.spawn.pos); yaw = h.spawn.ry; pitch = 0;
    if (first) { if (p.has("x")) pos.set(num("x", 0), num("y", 0), num("z", 0)); yaw = THREE.MathUtils.degToRad(num("yaw", THREE.MathUtils.radToDeg(yaw))); pitch = THREE.MathUtils.degToRad(num("pitch", 0)); }
    renderer.toneMappingExposure = h.scene.userData.exposure ?? 1;
  };
  place(true);
  const keys = new Set<string>();
  addEventListener("keydown", (e) => { keys.add(e.code); if (e.code === "KeyE") use(); if (e.code === "KeyN") look.night = look.night > 0.5 ? 0 : 1; });
  addEventListener("keyup", (e) => keys.delete(e.code));
  let drag = false; canvas.addEventListener("pointerdown", () => (drag = true)); addEventListener("pointerup", () => (drag = false));
  addEventListener("pointermove", (e) => { if (drag) { yaw -= e.movementX * 0.005; pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.005, -1.4, 1.4); } });
  addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  let near: { label: string; to?: string; id?: string } | null = null, busy = false;
  async function use() {
    if (!near || busy) return;
    if (near.to && near.to !== "outside") { busy = true; const old = h; h = await interiors.enter(rec!, style, facts, near.to); old.dispose(); place(false); busy = false; }
    else info.textContent = near.to ? "→ outside" : `hotspot: ${near.id}`;
  }
  (window as any).__walk = (x: number, z: number, steps = 600) => { // scripted walk toward a point (for tests)
    for (let i = 0; i < steps; i++) { const dx = x - pos.x, dz = z - pos.z, d = Math.hypot(dx, dz); if (d < 0.1) break; pos.x += (dx / d) * 0.07; pos.z += (dz / d) * 0.07; h.space.collide(pos, 0.45); pos.y = h.space.floorAt(pos.x, pos.z, pos.y); }
    return [pos.x, pos.y, pos.z].map((v) => Math.round(v * 100) / 100);
  };
  (window as any).__handle = () => h;
  let last = performance.now(), frames = 0, fly = p.has("y");
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; look.time += dt;
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0), s = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    if (keys.has("ArrowLeft")) yaw += dt * 1.8; if (keys.has("ArrowRight")) yaw -= dt * 1.8;
    if (f || s) {
      fly = false; const sp = keys.has("ShiftLeft") ? 7 : 3.6;
      vel.set((-Math.sin(yaw) * f + Math.cos(yaw) * s) * sp, 0, (-Math.cos(yaw) * f - Math.sin(yaw) * s) * sp);
      pos.addScaledVector(vel, dt); h.space.collide(pos, 0.45);
    }
    if (!fly) { const fy = h.space.floorAt(pos.x, pos.z, pos.y); pos.y += (fy - pos.y) * Math.min(1, dt * 14); }
    camera.position.set(pos.x, pos.y + (fly ? 0 : 1.62), pos.z); camera.rotation.set(pitch, yaw, 0, "YXZ");
    h.update(dt, look);
    near = null; let bd = 1e9;
    for (const e of h.exits) { const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) + Math.abs(e.pos.y - pos.y) * 0.5; if (d < e.radius && d < bd) { bd = d; near = e; } }
    for (const e of h.hotspots) { const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) + Math.abs(e.pos.y - pos.y) * 0.5; if (d < e.radius && d < bd) { bd = d; near = e; } }
    prompt.style.display = near ? "block" : "none"; if (near) prompt.textContent = `E — ${near.label}`;
    renderer.render(h.scene, camera);
    if (++frames % 20 === 0) { const st = h.scene.userData.stats ?? {}; info.textContent = `${h.crumbs.join(" › ")} › ${h.title}   [${h.id}]\ntris ${st.tris}  draws ${renderer.info.render.calls}  bake ${st.bakeMs} ms   pos ${pos.x.toFixed(1)} ${pos.y.toFixed(1)} ${pos.z.toFixed(1)}  yaw ${Math.round(THREE.MathUtils.radToDeg(yaw))}`; }
    if (frames === 6) (window as any).__ready = true;
    requestAnimationFrame(loop);
  };
  loop();
})();
