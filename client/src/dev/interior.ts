// Interior preview: /dev/interior.html?fac=2010T&room=stair | ?fac=<any> | ?name=Goldwin | ?kind=library | ?tpl=atrium
//   (+ night=1, temp=<°C>, rain=1, snow=1, x,y,z,yaw,pitch,fov, top=cx,cz,span[,ycut] for a plan view, q=low, arch=<archetype>, built=<year>, nostyle=1 to ignore styles/places data)
// Spec'd buildings (data/interiors → /campus/interiors.json): ?walktest=spec walks every room of every spec'd building
//   (entry + r<i>; bespoke + s<i>), ?walktest=spec:<from>-<to> a slice; window.__vocab = { misses, hits } (vocab.ts).
// Walk test: ?walktest=1 (default room list) | ?walktest=2013,2047:stacks,kind:lab,tpl:atrium@3003,dorm:gothic — random-walk bots per room;
//   dorm:<gothic|midcentury|modern|westhouse> walks a dorm template furnished with its demo decor layout (SPECS §10);
//   reports positions inside furniture (geometry within the walker's body), outside the floor, or over a void. Result in window.__walk.
// WASD / arrows walk, drag to look, E uses the nearest exit/hotspot.
import * as THREE from "three";
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from "three-mesh-bvh";
import { createInteriors, covered, type InteriorHandle } from "../interiors";
import { BESPOKE } from "../interiors/rooms/bespoke";
import { REAL_QA } from "../interiors/rooms/real";
import { loadSpecs } from "../interiors/rooms/specdata";
import { isDirect } from "../interiors/rooms/specroom";
import { vocabMisses, vocabHits } from "../interiors/rooms/vocab";
import type { BuildingRecord, BuildingStyle, PlaceFacts, WorldLook } from "../world/types";
import { gameNow } from "../world/sky";
import { Pipeline } from "../post";
import { Avatar } from "../avatar";
import { HALL, ROOMS, FLOORS } from "../dorm/rooms";

const p = new URLSearchParams(location.search);
const num = (k: string, d: number) => (p.has(k) ? Number(p.get(k)) : d);
const canvas = document.getElementById("game") as HTMLCanvasElement, info = document.getElementById("info")!, prompt = document.getElementById("prompt")!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
const camera = new THREE.PerspectiveCamera(num("fov", 70), innerWidth / innerHeight, 0.08, 600);
const interiors = createInteriors({ renderer, quality: p.get("q") === "low" ? "low" : "high" });
const look: WorldLook = { night: num("night", 0), sunDir: new THREE.Vector3(0.45, 0.62, 0.64).normalize(), snow: 0, wet: 0, season: 2, time: 0 };
if (p.has("hour")) { // real sun for Ithaca at ?hour= (sky.ts gameNow): game axes x east, z south, y up
  const d = gameNow(), doy = Math.floor((+d - +new Date(d.getUTCFullYear(), 0, 0)) / 864e5), decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10)) * Math.PI / 180;
  const utcH = d.getUTCHours() + d.getUTCMinutes() / 60, ha = ((utcH - 12) * 15 - 76.48) * Math.PI / 180, lat = 42.45 * Math.PI / 180;
  const alt = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha));
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)); // from south, positive west
  look.sunDir.set(-Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt)).normalize();
  if (!p.has("night")) look.night = alt > 0.05 ? 0 : alt < -0.1 ? 1 : (0.05 - alt) / 0.15;
}
const RADIUS = 0.3;
// ?temp=<°C>&rain=1&snow=1: the weather interior NPCs dress for (main.ts sets it from the live weather in the game)
Object.assign(Avatar.climate, { tempC: num("temp", Avatar.climate.tempC), raining: p.has("rain"), snowing: p.has("snow") }); Avatar.climate.warm = Avatar.climate.tempC >= 18;

async function json(u: string): Promise<any> { try { const r = await fetch(u); if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return null; return await r.json(); } catch { return null; } }
async function records(): Promise<BuildingRecord[]> {
  for (const u of ["/campus/buildings2.json", "/campus/buildings.json"]) {
    const d = await json(u); if (!d) continue; const list = (Array.isArray(d) ? d : d.buildings) as any[];
    return list.map((b) => ({ ...b, id: String(b.id), fac: b.fac ?? b.code, name: b.name ?? null, ring: b.ring ?? [], h: b.h ?? 10 })) as BuildingRecord[];
  }
  return [];
}

(async () => {
  const [recs, styles, places] = await Promise.all([records(), json("/campus/styles.json"), json("/campus/places.json")]);
  const data = (rec: BuildingRecord) => {
    const f = rec.fac ?? "", noData = p.has("nostyle");
    let style = (!noData && styles?.[f]) || null, facts: PlaceFacts | null = (!noData && places?.[f]) || null;
    if (p.has("arch")) style = { ...(style ?? {}), archetype: p.get("arch") } as unknown as BuildingStyle;
    if (p.has("built")) facts = { ...(facts ?? { name: rec.name ?? "Example Hall" }), built: num("built", 1900) };
    return { style: style as BuildingStyle | null, facts };
  };
  const find = (fac: string | null, nm?: string) => {
    let rec = recs.find((b) => (fac ? b.fac === fac : nm ? (b.name ?? "").toLowerCase().includes(nm) : false));
    if (rec && fac) { const parts = recs.filter((b) => b.fac === fac); rec = parts.sort((a, b) => area(b.ring) - area(a.ring))[0]; }
    return rec ?? ({ id: "dev", fac: fac ?? undefined, name: p.get("name") ?? "Example Hall", kind: "cu", ring: [[0, 0], [30, 0], [30, 20], [0, 20]], h: 12 } as unknown as BuildingRecord);
  };
  if (p.has("walktest")) { await walkTest(p.get("walktest")!, find, data, places); return; }
  const rec = find(p.get("fac"), p.get("name")?.toLowerCase()), { style, facts } = data(rec);
  let h: InteriorHandle = await interiors.enter(rec, style, facts, p.get("room") ?? p.get("tpl") ?? p.get("kind") ?? undefined);
  const pos = new THREE.Vector3(), vel = new THREE.Vector3(); let yaw = 0, pitch = 0;
  const place = (first: boolean) => {
    pos.copy(h.spawn.pos); yaw = h.spawn.ry; pitch = 0;
    if (first) { if (p.has("x")) pos.set(num("x", 0), num("y", 0), num("z", 0)); yaw = THREE.MathUtils.degToRad(num("yaw", THREE.MathUtils.radToDeg(yaw))); pitch = THREE.MathUtils.degToRad(num("pitch", 0)); }
    renderer.toneMappingExposure = h.scene.userData.exposure ?? 1;
  };
  place(true);
  // ?post=1: the game's "high" frame pipeline (post.ts: N8AO → ACES tone map → SMAA), as interiors are shown in-game
  const pipe = p.has("post") ? (renderer.toneMapping = THREE.NoToneMapping, new Pipeline(renderer, "high", h.scene, camera)) : null;
  // ?top=cx,cz,span[,ycut]: orthographic plan view (geometry above ycut clipped away) for layout debugging
  const top = p.has("top") ? (p.get("top")!.split(",").map(Number).concat([2.2]).slice(0, 4) as [number, number, number, number]) : null;
  const topCam = top ? new THREE.OrthographicCamera(-top[2] / 2 * innerWidth / innerHeight, top[2] / 2 * innerWidth / innerHeight, top[2] / 2, -top[2] / 2, 0.1, 200) : null;
  if (topCam && top) { topCam.position.set(top[0], 100, top[1]); topCam.up.set(0, 0, -1); topCam.lookAt(top[0], 0, top[1]); }
  const keys = new Set<string>();
  addEventListener("keydown", (e) => { keys.add(e.code); if (e.code === "KeyE") use(); if (e.code === "KeyN") look.night = look.night > 0.5 ? 0 : 1; });
  addEventListener("keyup", (e) => keys.delete(e.code));
  let drag = false; canvas.addEventListener("pointerdown", () => (drag = true)); addEventListener("pointerup", () => (drag = false));
  addEventListener("pointermove", (e) => { if (drag) { yaw -= e.movementX * 0.005; pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.005, -1.4, 1.4); } });
  addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  let near: { label: string; to?: string; id?: string } | null = null, busy = false;
  async function use() {
    if (!near || busy) return;
    if (near.to && near.to !== "outside") { busy = true; const old = h; h = await interiors.enter(rec, style, facts, near.to); old.dispose(); place(false); busy = false; }
    else info.textContent = near.to ? "→ outside" : `hotspot: ${near.id}`;
  }
  (window as any).__walk = (x: number, z: number, steps = 600) => { // scripted walk toward a point (for tests)
    for (let i = 0; i < steps; i++) { const dx = x - pos.x, dz = z - pos.z, d = Math.hypot(dx, dz); if (d < 0.1) break; pos.x += (dx / d) * 0.07; pos.z += (dz / d) * 0.07; h.space.collide(pos, RADIUS); pos.y = h.space.floorAt(pos.x, pos.z, pos.y); }
    return [pos.x, pos.y, pos.z].map((v) => Math.round(v * 100) / 100);
  };
  (window as any).__handle = () => h;
  // QA (scripts/qa/interior_light.cjs): swap to any building's room in this page, and the mean luma of a frame
  (window as any).__goto = async (fac: string, room?: string) => { const r = find(fac), d = data(r), old = h; h = await interiors.enter(r, d.style, d.facts, room); old.dispose(); place(false); return { id: h.id, title: h.title }; };
  (window as any).__look = (o: Partial<WorldLook>) => Object.assign(look, o);
  (window as any).__lum = () => {
    camera.position.set(pos.x, pos.y + 1.62, pos.z); camera.rotation.set(pitch, yaw, 0, "YXZ");
    for (let i = 0; i < 40; i++) h.update(0.05, look); // settle the smoothed night blend
    if (pipe) pipe.render(h.scene, camera, 0.016); else renderer.render(h.scene, camera);
    const gl = renderer.getContext(), w = gl.drawingBufferWidth, hh = gl.drawingBufferHeight, px = new Uint8Array(w * hh * 4);
    gl.readPixels(0, 0, w, hh, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let s = 0, n = 0; for (let i = 0; i < px.length; i += 16) { s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; n++; }
    return s / n;
  };
  let last = performance.now(), frames = 0, fly = p.has("y");
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now; look.time += dt;
    const f = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0), s = (keys.has("KeyD") ? 1 : 0) - (keys.has("KeyA") ? 1 : 0);
    if (keys.has("ArrowLeft")) yaw += dt * 1.8; if (keys.has("ArrowRight")) yaw -= dt * 1.8;
    if (f || s) {
      fly = false; const sp = keys.has("ShiftLeft") ? 7 : 3.6;
      vel.set((-Math.sin(yaw) * f + Math.cos(yaw) * s) * sp, 0, (-Math.cos(yaw) * f - Math.sin(yaw) * s) * sp);
      pos.addScaledVector(vel, dt); h.space.collide(pos, RADIUS);
    }
    if (!fly) { const fy = h.space.floorAt(pos.x, pos.z, pos.y); pos.y += (fy - pos.y) * Math.min(1, dt * 14); }
    camera.position.set(pos.x, pos.y + (fly ? 0 : 1.62), pos.z); camera.rotation.set(pitch, yaw, 0, "YXZ");
    h.update(dt, look);
    near = null; let bd = 1e9;
    for (const e of h.exits) { const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) + Math.abs(e.pos.y - pos.y) * 0.5; if (d < e.radius && d < bd) { bd = d; near = e; } }
    for (const e of h.hotspots) { const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z) + Math.abs(e.pos.y - pos.y) * 0.5; if (d < e.radius && d < bd) { bd = d; near = e; } }
    prompt.style.display = near ? "block" : "none"; if (near) prompt.textContent = `E — ${near.label}`;
    if (top) { renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), top[3])]; renderer.render(h.scene, topCam!); }
    else if (pipe) pipe.render(h.scene, camera, dt); else renderer.render(h.scene, camera);
    if (++frames % 20 === 0 && !p.has("clean")) { const st = h.scene.userData.stats ?? {}; info.textContent = `${h.crumbs.join(" › ")} › ${h.title}   [${h.id}]\ntris ${st.tris}  draws ${renderer.info.render.calls}  bake ${st.bakeMs} ms   pos ${pos.x.toFixed(1)} ${pos.y.toFixed(1)} ${pos.z.toFixed(1)}  yaw ${Math.round(THREE.MathUtils.radToDeg(yaw))}`; }
    if (p.has("clean")) info.style.display = "none";
    if (frames === 6) (window as any).__ready = true;
    requestAnimationFrame(loop);
  };
  loop();
})();

function area(r: [number, number][]) { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }

// ───────────────────────── walk test ─────────────────────────
/** A real hall per dorm template (client/src/dorm/halls.ts). */
const DORM_FAC: Record<string, string> = { gothic: "3009", midcentury: "3026", modern: "3221", westhouse: "3031" };
const DEFAULT_FACS = ["2001", "2004", "2008", "2014", "2016", "2019", "2021", "2026", "2044", "2049", "2081", "2087", "2088", "3001", "3002", "3018", "3026", "1022", "1024", "1062", "1076", "2015", "2040", "2702", "2611", "1170", "1043", "2707"];
interface Viol { kind: string; at: number[]; what?: string }
async function walkTest(spec: string, find: (fac: string | null, nm?: string) => BuildingRecord, data: (r: BuildingRecord) => { style: BuildingStyle | null; facts: PlaceFacts | null }, places: Record<string, unknown> | null) {
  (THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree; (THREE.BufferGeometry.prototype as any).disposeBoundsTree = disposeBoundsTree; THREE.Mesh.prototype.raycast = acceleratedRaycast;
  const jobs: { label: string; rec: BuildingRecord; room?: string }[] = [];
  const add = (fac: string, room?: string) => { const rec = find(fac); jobs.push({ label: fac + (room ? ":" + room : ""), rec, room }); };
  if (spec === "1" || spec === "all") {
    for (const [fac, b] of Object.entries(BESPOKE)) for (const room of Object.keys(b.rooms)) add(fac, room);
    for (const f of DEFAULT_FACS) if (!BESPOKE[f] && (!places || places[f])) add(f);
    // spaces rebuilt from their real-life fact sheets (docs/INTERIORS.md)
    for (const q of REAL_QA) { const [f, r] = q.split(":"); add(f, r); }
    for (const t of ["corridor", "hall", "atrium", "ell", "stairhall", "open", "enfilade"]) add("2016", t);
    for (const k of ["residence", "dining", "gym", "chapel", "house", "utility", "library", "lab"]) jobs.push({ label: "kind:" + k, rec: find(null, "zzz-none"), room: k });
    for (const t of Object.keys(DORM_FAC)) jobs.push({ label: "dorm:" + t, rec: find(DORM_FAC[t]), room: `dorm:${t}:demo` });
    // every hall's real room type (furnished with the demo decor, fitted) and every kind of residential floor (docs/DORMS.md)
    const byRoom = new Map<string, string>(), byFloor = new Map<string, string>();
    for (const [f, [r, fl]] of Object.entries(HALL)) { if (!byRoom.has(r)) byRoom.set(r, f); if (!byFloor.has(fl)) byFloor.set(fl, f); }
    for (const id of Object.keys(ROOMS)) if (!(id in DORM_FAC)) jobs.push({ label: `dorm:@${id}`, rec: find(byRoom.get(id) ?? "3009"), room: `dorm:@${id}:demo` });
    for (const [fl, f] of byFloor) { add(f, "floor"); if (FLOORS[fl].sig === "skylounge" || FLOORS[fl].sig === "pspace" || FLOORS[fl].sig === "theatre") add(f, "floor:sig"); }
  } else if (/^spec/.test(spec)) {
    const specs = await loadSpecs(), facs = Object.keys(specs).sort(), [a, b] = (spec.split(":")[1] ?? `0-${facs.length}`).split("-").map(Number);
    for (const f of facs.slice(a, b)) {
      const sp = specs[f], n = sp.rooms?.length || (BESPOKE[f] ? 0 : 3);
      if (BESPOKE[f]) { for (const room of Object.keys(BESPOKE[f].rooms)) add(f, room); const cv = covered(f, BESPOKE[f], sp); for (let i = 0; i < n; i++) if (!cv.has(i)) add(f, `s${i}`); }
      else { if (!isDirect(sp)) add(f, "entry"); for (let i = 0; i < n; i++) add(f, `r${i}`); }
    }
  } else for (const s of spec.split(",")) { const [a, ...bs] = s.split(":"), b = bs.join(":"); if (a === "dorm") jobs.push({ label: s, rec: find(DORM_FAC[b] ?? "3009"), room: `dorm:${b}:demo` }); else if (a === "kind" || a === "tpl") { const [k, f] = b.split("@"); jobs.push({ label: s, rec: f ? find(f) : find(null, "zzz-none"), room: k }); } else add(a, b); }
  if (p.has("parts")) { const n = num("parts", 1), k = num("part", 0), per = Math.ceil(jobs.length / n); jobs.splice(0, jobs.length, ...jobs.slice(k * per, (k + 1) * per)); }
  const out: any[] = []; (window as any).__walk = out;
  const raycaster = new THREE.Raycaster(); (raycaster as any).firstHitOnly = true;
  const dirs = Array.from({ length: 10 }, (_, i) => new THREE.Vector3(Math.cos((i / 10) * Math.PI * 2), 0, Math.sin((i / 10) * Math.PI * 2)));
  for (const job of jobs) {
    const t0 = performance.now(); let h: InteriorHandle;
    try { const { style, facts } = data(job.rec); h = await interiors.enter(job.rec, style, facts, job.room); } catch (e) { out.push({ room: job.label, error: String(e) }); continue; }
    const meshes: THREE.Mesh[] = [];
    h.scene.updateMatrixWorld(true); // nested groups (dorm decor) need their parents' world matrices
    h.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || !m.geometry.index && !m.geometry.getAttribute("position")) return; if (/decal|water|text/.test(m.name) || !m.name) return; (m.material as THREE.Material).side = THREE.DoubleSide; (m.geometry as any).computeBoundsTree(); m.updateMatrixWorld(true); meshes.push(m); });
    const S = h.space as any, viol = new Map<string, Viol>(), seen = new Set<string>();
    const hit = (o: THREE.Vector3, d: THREE.Vector3, far: number) => { raycaster.set(o, d); raycaster.far = far; const r = raycaster.intersectObjects(meshes, false); return r.length ? r[0] : null; };
    const flag = (kind: string, pos: THREE.Vector3, what?: string) => { const k = `${kind}:${Math.round(pos.x * 2)}:${Math.round(pos.z * 2)}:${Math.round(pos.y)}`; if (!viol.has(k)) viol.set(k, { kind, at: [pos.x, pos.y, pos.z].map((v) => Math.round(v * 100) / 100), what }); };
    const check = (pos: THREE.Vector3) => {
      if (S.has && !S.has(pos.x, pos.z)) { flag("outside", pos); return; }
      for (const hy of [0.45, 1.0, 1.5]) for (const d of dirs) { const r = hit(new THREE.Vector3(pos.x, pos.y + hy, pos.z), d, RADIUS - 0.09); if (r) { flag("inside", pos, `${(r.object as THREE.Mesh).name}@${hy} d${r.distance.toFixed(2)} n${r.face ? [r.face.normal.x, r.face.normal.z].map((v) => v.toFixed(1)).join("/") : ""}`); return; } }
      const up = hit(new THREE.Vector3(pos.x, pos.y + 1.75, pos.z), new THREE.Vector3(0, -1, 0), 1.45); if (up) { flag("under", pos, `${(up.object as THREE.Mesh).name}@${(up.point.y - pos.y).toFixed(2)}`); return; }
      const fl = hit(new THREE.Vector3(pos.x, pos.y + 0.5, pos.z), new THREE.Vector3(0, -1, 0), 0.75); if (!fl) flag("void", pos);
    };
    let rs = 12345; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
    let steps = 0;
    const bots = [[0.08, 2600], [0.08, 2600], [0.22, 1400], [0.14, 2000]];
    for (const [step, n] of bots) {
      const pos = h.spawn.pos.clone(); let a = h.spawn.ry + Math.PI + (rnd() - 0.5) * 2, stuck = 0;
      for (let i = 0; i < n; i++) {
        const px = pos.x, pz = pos.z;
        pos.x += -Math.sin(a) * step; pos.z += -Math.cos(a) * step;
        h.space.collide(pos, RADIUS); pos.y = h.space.floorAt(pos.x, pos.z, pos.y);
        steps++; seen.add(`${Math.round(pos.x * 2)},${Math.round(pos.z * 2)},${Math.round(pos.y)}`);
        check(pos);
        if (Math.hypot(pos.x - px, pos.z - pz) < step * 0.3) { stuck++; if (stuck > 2) { a += Math.PI * (0.5 + rnd()); stuck = 0; } } else stuck = 0;
        if (rnd() < 0.02) a += (rnd() - 0.5) * 2.5;
      }
    }
    // flood fill (0.3 m grid) from the spawn with the walker's own collision: which exits can actually be reached
    // cells stay on the lattice (a collider push used to shift the probe off-grid, so two cells shared a key and the
    // fill stopped short of open floor): step to the next lattice point, accept it if the walker's collision leaves it
    // within a quarter cell of that point (tighter, so no step can straddle a thin wall)
    const reachSet = new Set<string>(), qq: THREE.Vector3[] = [h.spawn.pos.clone()], G = 0.3, key = (v: THREE.Vector3) => `${Math.round(v.x / G)},${Math.round(v.z / G)},${Math.round(v.y)}`;
    reachSet.add(key(qq[0]));
    while (qq.length && reachSet.size < 60000) { const c = qq.pop()!; for (const [dx, dz] of [[G, 0], [-G, 0], [0, G], [0, -G]]) { const n = c.clone(); n.x = Math.round((c.x + dx) / G) * G; n.z = Math.round((c.z + dz) / G) * G; const tx = n.x, tz = n.z; h.space.collide(n, RADIUS); n.y = h.space.floorAt(n.x, n.z, c.y); if (Math.hypot(n.x - tx, n.z - tz) > G * 0.25 || (S.has && !S.has(n.x, n.z))) continue; n.x = tx; n.z = tz; const k = key(n); if (!reachSet.has(k)) { reachSet.add(k); qq.push(n); } } }
    const vs = [...viol.values()], st = h.scene.userData.stats ?? {}, levels: Record<string, number> = {};
    for (const c of seen) { const y = c.split(",")[2]; levels[y] = (levels[y] ?? 0) + 1; }
    renderer.render(h.scene, camera); const draws = renderer.info.render.calls;
    out.push({ room: job.label, id: h.id, title: h.title, tris: st.tris, people: st.people, draws, bake: st.bakeMs, steps, cells: seen.size, levels, inside: vs.filter((v) => v.kind === "inside").length, under: vs.filter((v) => v.kind === "under").length, outside: vs.filter((v) => v.kind === "outside").length, void: vs.filter((v) => v.kind === "void").length, exits: h.exits.map((e) => ({ to: e.to, at: [e.pos.x, e.pos.y, e.pos.z].map((v) => Math.round(v * 10) / 10), reach: [...reachSet].some((k) => { const [x, z, y] = k.split(",").map(Number); return Math.hypot(x * G - e.pos.x, z * G - e.pos.z) < 0.9 && Math.abs(y - e.pos.y) < 1.5; }), out: e.out })), spawn: [h.spawn.pos.x, h.spawn.pos.y, h.spawn.pos.z].map((v) => Math.round(v * 10) / 10), mood: h.scene.userData.mood ? { b: h.scene.userData.mood.bright, f: h.scene.userData.mood.feel, sc: h.scene.userData.mood.scale } : null, sample: [...vs.filter((v) => v.kind === "inside").slice(0, 8), ...vs.filter((v) => v.kind !== "inside").slice(0, 4)], ms: Math.round(performance.now() - t0) });
    info.textContent = out.map((o) => `${o.room.padEnd(16)} ${o.error ?? `in ${o.inside} under ${o.under} out ${o.outside} void ${o.void}  cells ${o.cells}  tris ${o.tris} draws ${o.draws}`}`).join("\n");
    for (const m of meshes) (m.geometry as any).disposeBoundsTree();
    h.dispose();
    await new Promise((r) => setTimeout(r, 0));
  }
  (window as any).__vocab = { misses: vocabMisses, hits: vocabHits };
  (window as any).__walkDone = true;
  const d = document.createElement("div"); d.id = "walkdone"; document.body.appendChild(d);
}
