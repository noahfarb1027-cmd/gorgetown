/**
 * Personal dorm room (docs/SPECS.md §10). Room ids handled here (see interiors/index.ts):
 *   "dorm"            your room in this building (your home dorm)        "dorm:movein"  make this building home, then enter
 *   "dorm:visit"      a friend's room (dormState.visit, read-only)       "dorm:<template>[:demo]" | "dorm:@<room id>[:demo]"  dev / walk test
 * Each hall has its real room type (client/src/dorm/rooms.ts ROOMS, docs/DORMS.md): its own box (shared/dorm.ts
 * ROOM_DIMS — the Donlon 12' × 18' double, a Low Rise cluster double, a Risley double, a tall Cascadilla single …),
 * finishes, windows and heater, and Cornell's furniture (XL twin, desk, bureau, armoire or built-in closet) arranged
 * the way that hall's rooms are (rooms/dormfurn.ts). The four templates (gothic / midcentury / modern / westhouse) stay
 * the save key: a layout saved in one room of a template is fitted into another (DecorLayer.fit: clamped, nudged off
 * the built-ins, or put back in storage) and re-saved. Shell + built-ins are baked like every interior; each window
 * gets a painted view (sky + distant campus, day/night). The door leads out to the hall's floor (rooms/hallfloor.ts).
 * Decor (shared/decor.ts) is a live layer on top: placement mode snaps a ghost to a 0.25 m floor/wall grid (R rotates,
 * click/tap places, pick up / move / store), and every placed piece adds colliders to the room's RoomSpace — with the
 * same "seal narrow gaps" rule as furnish.ts so walkers can never wedge between furniture (walk test stays clean).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import type { RoomSpace } from "../kit/space";
import { Plan, type Cell } from "./plan";
import { frameFor } from "./furnish";
import { makeProfile, themeOf } from "./profile";
import { TEMPLATES, TEMPLATE_IDS, DORM, sanitizeLayout, emptyLayout, type TemplateId, type DormLayout, type PlacedDecor, type DormTemplate } from "../../../../shared/dorm";
import { hallRoom, roomById, roomNumber, type RoomSpec } from "../../dorm/rooms";
import { Placer, furnishRoom, dormDoor } from "./dormfurn";
import { put } from "../kit/parts";
import { DECOR, DECOR_BY_ID, DECOR_CATS, type Decor } from "../../../../shared/decor";
import { dormState } from "../../dorm/state";
import { hall as hallOf } from "../../dorm/halls";
import { decorMesh, disposeDecor, ghostify } from "../../dorm/decor_mesh";
import { dormCss } from "../../dorm/ui";

let canvasEl: HTMLCanvasElement | null = null;
/** The game canvas (pointer events + raycasts for placement). Set by createInteriors. */
export function setDormCanvas(c: HTMLCanvasElement) { canvasEl = c; }

type Side = "n" | "e" | "w";
interface AB { x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }
const COVERS = ["#3d5a78", "#8a3b34", "#4a6a4a", "#7a6a8a", "#c9a23a"];

/** Demo layouts for the dev page / walk test ("dorm:<template>:demo"). */
const DEMO: Record<TemplateId, PlacedDecor[]> = {
  gothic: [
    { d: "rug_round_cream", x: 0, y: 0, z: -1.75, r: 0 }, { d: "beanbag_red", x: -0.25, y: 0, z: -1.0, r: 0 }, { d: "plant_monstera", x: 0, y: 0, z: -2.75, r: 0 },
    { d: "lamp_desk", x: 1.25, y: 0.74, z: -2.25, r: 1 }, { d: "lava_lamp", x: 1.3, y: 0.74, z: -2.85, r: 1 }, { d: "poster_lake", x: -1.6, y: 1.5, z: -2.5, r: 0, s: "w" }, { d: "lights_warm", x: -0.25, y: 2.85, z: -3.6, r: 0, s: "n" },
  ],
  midcentury: [
    { d: "rug_checker", x: 0, y: 0, z: -2.25, r: 0 }, { d: "fridge_mini", x: 0, y: 0, z: -0.25, r: 2 }, { d: "bookshelf", x: -1.85, y: 0, z: -2.05, r: 1 }, { d: "beanbag_navy", x: 0.25, y: 0, z: -2.5, r: 0 },
    { d: "tapestry_sunset", x: -2.0, y: 1.5, z: -3.5, r: 0, s: "w" }, { d: "scarf_hockey", x: 2.0, y: 1.75, z: -3.5, r: 0, s: "e" }, { d: "record_player", x: 0.5, y: 0.74, z: -4.25, r: 0 },
  ],
  modern: [
    { d: "rug_shag_red", x: 0, y: 0, z: -2.25, r: 0 }, { d: "chair_papasan", x: 0, y: 0, z: -3.25, r: 0 }, { d: "lamp_floor", x: -0.75, y: 0, z: -2.0, r: 0 },
    { d: "plant_cactus", x: 0.5, y: 0, z: -4.5, r: 0 }, { d: "poster_tower", x: -1.9, y: 1.6, z: -2.25, r: 0, s: "w" }, { d: "poster_space", x: 1.9, y: 1.5, z: -2.375, r: 0, s: "e" },
  ],
  westhouse: [
    { d: "rug_runner_lake", x: 0.25, y: 0, z: -2.0, r: 0 }, { d: "beanbag_red", x: 0.25, y: 0, z: -1.75, r: 0 }, { d: "plant_pothos", x: 0.5, y: 0.74, z: -3.4, r: 0 },
    { d: "lights_color", x: -1.65, y: 2.4, z: -2.25, r: 0, s: "w" }, { d: "poster_gig", x: -1.65, y: 1.5, z: -2.5, r: 0, s: "w" }, { d: "mirror_floor", x: 1.45, y: 0, z: -2.0, r: 3 },
  ],
};

// ───────────────────────── view through the window ─────────────────────────
function viewCanvas(seed: number, night: boolean, campus: string) {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 512; const g = c.getContext("2d")!, W = 1024, H = 512;
  let s = seed >>> 0 || 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const sky = g.createLinearGradient(0, 0, 0, H * 0.62);
  if (night) { sky.addColorStop(0, "#0b1226"); sky.addColorStop(1, "#22304e"); } else { sky.addColorStop(0, "#7fa9d6"); sky.addColorStop(1, "#d6e4ee"); }
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  if (night) { g.fillStyle = "#e9eef7"; for (let i = 0; i < 160; i++) g.fillRect(r() * W, r() * H * 0.5, r() < 0.1 ? 2 : 1, r() < 0.1 ? 2 : 1); g.fillStyle = "#f2ecd0"; g.beginPath(); g.arc(W * 0.78, H * 0.16, 16, 0, 7); g.fill(); }
  else { g.fillStyle = "rgba(255,255,255,.85)"; for (let i = 0; i < 6; i++) { const x = r() * W, y = H * (0.08 + r() * 0.25); for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + k * 26, y + Math.sin(k) * 6, 38, 14, 0, 0, 7); g.fill(); } } }
  // far hills across the lake (West Hill), the lake (North/West views look toward Cayuga), near hill
  g.fillStyle = night ? "#1a2236" : "#8ea2ae"; g.beginPath(); g.moveTo(0, H * 0.5); for (let x = 0; x <= W; x += 32) g.lineTo(x, H * (0.46 + Math.sin(x * 0.006 + seed) * 0.03 + r() * 0.01)); g.lineTo(W, H); g.lineTo(0, H); g.fill();
  if (campus !== "North" || seed % 2) { g.fillStyle = night ? "#2a3a5a" : "#9fb8c6"; g.fillRect(0, H * 0.53, W, H * 0.04); }
  g.fillStyle = night ? "#121a2a" : "#6f8f5a"; g.beginPath(); g.moveTo(0, H * 0.6); for (let x = 0; x <= W; x += 24) g.lineTo(x, H * (0.57 + Math.sin(x * 0.011 + seed * 2) * 0.02)); g.lineTo(W, H); g.lineTo(0, H); g.fill();
  // distant campus: stone and brick blocks, gables, a clock tower, trees
  const stone = night ? ["#1c2130", "#23283a"] : ["#a59a84", "#8f8672", "#b9735a", "#c9bfa6"];
  for (let i = 0; i < 16; i++) {
    const x = r() * W, w = 50 + r() * 110, h = 30 + r() * 60, y = H * 0.66 - h;
    g.fillStyle = stone[(r() * stone.length) | 0]; g.fillRect(x, y, w, h + H * 0.1);
    g.fillStyle = night ? "#151a26" : "#5d6266"; g.beginPath(); g.moveTo(x - 4, y); g.lineTo(x + w / 2, y - 16 - r() * 18); g.lineTo(x + w + 4, y); g.fill();
    for (let k = 0; k < Math.floor(w / 16); k++) for (let j = 0; j < Math.floor(h / 18); j++) { const lit = night && r() < 0.45; if (!night && r() < 0.5) continue; g.fillStyle = lit ? "#ffd38a" : night ? "#20283a" : "rgba(40,50,60,.5)"; g.fillRect(x + 6 + k * 16, y + 8 + j * 18, 6, 9); }
  }
  const tx = W * (0.3 + (seed % 5) * 0.1), ty = H * 0.66;
  g.fillStyle = night ? "#1a1f2c" : "#9a8f78"; g.fillRect(tx - 12, ty - 150, 24, 150); g.beginPath(); g.moveTo(tx - 15, ty - 150); g.lineTo(tx, ty - 186); g.lineTo(tx + 15, ty - 150); g.fill();
  g.fillStyle = night ? "#ffe2a0" : "#f1ead8"; g.beginPath(); g.arc(tx, ty - 128, 6, 0, 7); g.fill();
  for (let i = 0; i < 40; i++) { const x = r() * W, y = H * (0.66 + r() * 0.12), rr = 18 + r() * 26; g.fillStyle = night ? "#0d1420" : ["#4f7a3a", "#5d8a44", "#456e36", "#6b9a4c"][(r() * 4) | 0]; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); }
  if (night) for (let i = 0; i < 14; i++) { const x = r() * W, y = H * (0.72 + r() * 0.2), gr = g.createRadialGradient(x, y, 0, x, y, 22); gr.addColorStop(0, "rgba(255,214,150,.9)"); gr.addColorStop(1, "rgba(255,214,150,0)"); g.fillStyle = gr; g.fillRect(x - 22, y - 22, 44, 44); }
  g.fillStyle = night ? "#0a0f18" : "#56713f"; g.fillRect(0, H * 0.86, W, H * 0.14);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ───────────────────────── build ─────────────────────────
export function buildDorm(c: Ctx, room: string, back: string): InteriorHandle {
  const parts = room.split(":"), fac = c.rec.fac ?? "";
  let mode: "own" | "visit" | "dev" = "own", t: TemplateId, S: RoomSpec;
  if (parts[1] === "visit" && dormState.visit) { mode = "visit"; t = dormState.visit.layout.t; S = hallRoom(fac, t); }
  // dev / walk test: "dorm:<template>[:demo]" (that template's room in this hall) or "dorm:@<room id>[:demo]"
  else if (parts[1]?.startsWith("@") && roomById(parts[1].slice(1))) { mode = "dev"; S = roomById(parts[1].slice(1))!; t = S.t; }
  else if (parts[1] && (TEMPLATE_IDS as string[]).includes(parts[1])) { mode = "dev"; t = parts[1] as TemplateId; S = hallRoom(fac, t); }
  else { if (parts[1] === "movein" && hallOf(fac)) dormState.moveIn(fac); t = hallOf(fac)?.t ?? dormState.home()?.t ?? "gothic"; S = hallRoom(fac, t); }
  // the room's own box (shared/dorm.ts ROOM_DIMS) under the template's id: layouts are saved per template
  const T: DormTemplate = { ...TEMPLATES[t], w: S.w, d: S.d, h: S.h, door: S.door, beds: S.beds, name: S.name, blurb: S.blurb }, H = hallOf(fac);
  const hallName = H?.name ?? c.name, campus = H?.campus ?? (/west/i.test(c.zone) ? "West" : "North");
  const seed = [...fac].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const num = roomNumber(fac);
  const owner = mode === "visit" ? dormState.visit!.ownerName.replace(/ \(guest\)$/, "") : null;

  // shell: the hall's finishes, window(s) on its outside wall, ceiling height
  const P = makeProfile(c, "residence"); P.era = S.era; P.theme = themeOf(c, S.era, P.r); P.theme.radiators = false; P.theme.leaded = !!S.win.leaded;
  const ph = S.photo ?? {};
  if (ph.winFrame) P.theme.winFrame = ph.winFrame;
  const wallLen = S.win.side === "n" ? T.w : T.d;
  P.storeyH = T.h + 0.35; P.theme.storeyH = P.storeyH; P.win = { w: S.win.w, h: S.win.h, sill: S.win.sill, spacing: S.win.n > 1 ? ((wallLen - 0.8) / S.win.n) * 0.98 : 20 };
  const R = new Room({ people: false, id: `${fac || "dev"}:dorm:${S.id}`, title: owner ? `${owner}'s room` : mode === "dev" ? T.name : "Your room", crumbs: [`${campus.toUpperCase()} CAMPUS`, hallName.toUpperCase()], quality: c.quality, bg: "#14110d", ambDay: [0.4, 0.39, 0.37], ambNight: [0.07, 0.065, 0.075], tess: 0.6, aoDist: 1.2 });
  const pl = new Plan(R, P), W2 = T.w / 2;
  const D = pl.cell({ x0: -W2, z0: -T.d, x1: W2, z1: 0 }, "room", "dorm", T.h, { name: "Student Room", ext: S.win.side, floor: S.floor, wall: S.wall, ceil: S.ceil, ceilFeature: "plain", dado: null });
  if (S.win.sash) (D as Cell & { sash?: boolean }).sash = true;
  // a photographed door (oak leaf, painted frame, lever) replaces the kit's door: the kit one is parked out of sight
  pl.closed(D, "s", T.door, ph.door ? "" : num, ph.door ? -50 : 0);
  pl.render();
  if (ph.door) put(R, D, "s", T.door, () => dormDoor(R, ph.door!, { outside: false }));
  if (mode === "visit") R.exit([T.door, 0, -0.7], `Leave ${owner}'s room`, "outside", 1.0);
  else R.exit([T.door, 0, -0.7], mode === "dev" ? "Back" : H ? "Out to the corridor" : "Back to the lobby", mode === "dev" || !H ? back : "floor", 1.0);
  const extra = builtins(R, D, T, S, seed);
  if (!ph.wallLamp) pl.lights(D, S.lamp, 1.5, 4); // (photographed rooms with dome wall lights have no ceiling fixture)
  const tops = R.surfaces.map((q) => ({ x0: q.x0, z0: q.z0, x1: q.x1, z1: q.z1, y: q.y })); // desk / bureau tops: what surface decor can stand on
  R.fact(S.name, `${S.blurb} ${T.w.toFixed(1)} × ${T.d.toFixed(1)} m (about ${Math.round(T.w * T.d * 10.764)} sq ft), ${T.h.toFixed(1)} m ceiling. Source: ${S.src}.`);
  if (H) R.fact(hallName, `${H.campus} Campus residence, room ${num}. ${mode === "visit" ? "Visiting by invitation." : "Your room — decorate it with things from the Phone Store."}`);
  const h = R.finish({ pos: [T.door, 0, -1.25], ry: 0 });
  h.title = R.o.title;
  const scene = h.scene, space = h.space as unknown as RoomSpace;
  // the room's own surfaces (decor placement raycasts): once its meshes exist (after the bake when it runs in the worker)
  // (what finish() put in the scene: the children now, plus those its later steps add after this builder is done)
  const roomMeshes: THREE.Mesh[] = [], shell0 = [...scene.children];
  let built: Set<THREE.Object3D> | null = null;
  const pickRoom = () => { roomMeshes.push(...[...shell0, ...(built ? scene.children.filter((o) => !built!.has(o)) : [])].filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && !((o as THREE.Mesh).material as THREE.Material).transparent && !/glass|water|lace|text|decal/.test(o.name))); };

  // painted views through each window (day + night layers, crossfaded)
  const views: THREE.MeshBasicMaterial[] = [], trash: { dispose(): void }[] = [];
  const dayT = viewCanvas(seed, false, campus), nightT = viewCanvas(seed, true, campus); trash.push(dayT, nightT);
  for (const wv of D.wins) {
    const plane = new THREE.PlaneGeometry(wv.w, wv.h), uv = plane.getAttribute("uv") as THREE.BufferAttribute;
    const span = (wv.side === "n" || wv.side === "s" ? T.w : T.d) + 2, base = wv.side === "n" ? 0 : 0.5;
    const u0 = base + ((wv.u - wv.w / 2 + span / 2) / span) * 0.5, u1 = base + ((wv.u + wv.w / 2 + span / 2) / span) * 0.5, v0 = 0.12 + (wv.sill - 0.4) / 4, v1 = v0 + wv.h / 4;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
    trash.push(plane);
    for (const night of [false, true]) {
      const m = new THREE.MeshBasicMaterial({ map: night ? nightT : dayT, color: new THREE.Color(1.35, 1.35, 1.35), transparent: night, opacity: night ? 0 : 1, depthWrite: !night, fog: false });
      const mesh = new THREE.Mesh(plane, m); mesh.name = "decal:view";
      const off = 0.344 - (night ? 0.002 : 0), yc = wv.sill + wv.h / 2;
      if (wv.side === "n") { mesh.position.set(wv.u, yc, D.z0 - off); }
      else if (wv.side === "e") { mesh.position.set(D.x1 + off, yc, wv.u); mesh.rotation.y = -Math.PI / 2; }
      else if (wv.side === "w") { mesh.position.set(D.x0 - off, yc, wv.u); mesh.rotation.y = Math.PI / 2; }
      scene.add(mesh); trash.push(m); if (night) views.push(m);
    }
  }

  // decor layer
  const winAB: (AB & { s: Side })[] = D.wins.filter((w) => w.side !== "s").map((w) => wallAB(w.side as Side, w.u, w.sill + w.h / 2, w.w + 0.1, w.h + 0.1, 0.05, T));
  const layer = new DecorLayer(scene, space, T, baseObstacles(space, T).concat(extra), winAB, D.clear.map((b) => ({ ...b, y0: 0, y1: 3 })));
  const initial = mode === "visit" ? dormState.visit!.layout : mode === "dev" ? (parts[2] === "demo" ? { v: 1 as const, t, items: DEMO[t] } : emptyLayout(t)) : dormState.layout(t);
  // a layout saved in another room of this template (another hall, or this hall before its room was measured):
  // clamp each piece into this room, nudge it off the built-ins, or put it back in storage — and keep the result
  const fitted = layer.fit(initial, tops);
  if (mode === "own" && fitted.changed) dormState.saveLayout(fitted.layout);
  if (mode === "dev" && parts[2] === "demo") for (const it of layer.items) if (!layer.valid(it.def, it.it, it, true)) console.warn("dorm demo: invalid placement", t, it.it);
  const editor = mode === "visit" ? null : new Editor(layer, scene, roomMeshes, mode === "own" ? (L) => dormState.saveLayout(L) : mode === "dev" && parts[2] !== "demo" ? () => {} : null);
  const ui = roomUi({ mode, owner, editor, layer, T });

  // multiplayer
  const link = dormState.link;
  if (mode === "visit" && link) {
    link.onLayout = (L) => { const S2 = sanitizeLayout(L); if (S2 && S2.t === t) layer.fit(S2, tops); };
    link.onClosed = () => { dormState.hooks?.toast(`${owner} closed their room.`); dormState.visit = null; setTimeout(() => dormState.hooks?.leaveInterior(), 50); };
  }
  if (link && mode !== "dev") { link.bindScene(scene); link.onPeople = (n) => ui.people(n); }

  const baseUpdate = h.update.bind(h), baseDispose = h.dispose.bind(h);
  h.update = (dt, look) => {
    baseUpdate(dt, look);
    const n = THREE.MathUtils.clamp(look.night, 0, 1); for (const m of views) m.opacity = n;
    editor?.frame();
    if (link?.room && mode !== "dev" && dormState.hooks) link.tick(dt, dormState.hooks.player());
  };
  h.dispose = () => {
    if (dormState.current === mode) dormState.current = null;
    editor?.dispose(); ui.dispose(); layer.dispose();
    if (link && mode !== "dev") {
      link.bindScene(null); link.onPeople = undefined;
      if (mode === "visit") { link.onLayout = undefined; link.onClosed = undefined; dormState.visit = null; void link.leave(); }
      else if (link.role === "owner") void link.leave(); // host leaving closes the room for visitors
    }
    for (const q of trash) q.dispose();
    baseDispose();
  };
  scene.userData.dorm = { layer, editor, template: t, mode };
  dormState.current = mode;
  if (h.ready) { built = new Set(scene.children); h.ready.then(pickRoom, () => {}); } else pickRoom();
  return h;
}

/** Cornell's furniture for this room type, arranged as in that hall (dormfurn.ts). Returns wall-mounted obstacles (mirrors, shelves). */
function builtins(R: Room, D: Cell, T: DormTemplate, S: RoomSpec, seed: number): AB[] {
  const F = frameFor(R, D), cover = S.photo?.mattress ?? COVERS[seed % 5], cover2 = S.photo?.mattress ?? COVERS[(seed + 2) % 5], extra: AB[] = [];
  const pc = new Placer(R, T.w, T.d, T.door, D.wins.map((w) => ({ side: w.side, u: w.u, w: w.w, sill: w.sill })), { hinge: S.photo?.door?.hinge });
  if (S.ensuite) ensuite(R, pc, T, S);
  const { wallAB } = furnishRoom(pc, S, [cover, cover2]);
  for (const q of wallAB) { const ab = wallAB0(q.wall as Side, q.u, (q.y0 + q.y1) / 2, q.L, q.y1 - q.y0, 0.3, T); extra.push(ab); }
  F.seal();
  return extra;
}
/** Ecology House: the private bathroom is a box in the corner beside the entry, with its own door. */
function ensuite(R: Room, pc: Placer, T: DormTemplate, S: RoomSpec) {
  const W2 = T.w / 2, bw = 1.55, bd = 1.95, left = T.door > 0, x0 = left ? -W2 : W2 - bw, x1 = x0 + bw, z0 = -bd, b = R.b, f = R.flat;
  b.color(S.wall.color); b.box(R.mat(S.wall.mat), x0, 0, z0, x1, T.h, z0 + 0.1, "xXzZ"); b.box(R.mat(S.wall.mat), left ? x1 - 0.1 : x0, 0, z0, left ? x1 : x0 + 0.1, T.h, 0, "xXzZ");
  // the bathroom door, closed, on the side facing the room
  const dx = left ? x1 + 0.005 : x0 - 0.005, dz = (z0 + 0) / 2 - 0.1;
  b.color("#d9d4c8"); b.box(f, Math.min(dx, dx + (left ? 0.03 : -0.03)), 0, dz - 0.42, Math.max(dx, dx + (left ? 0.03 : -0.03)), 2.05, dz + 0.42); b.color("#8a8f94"); b.cbox(f, dx + (left ? 0.04 : -0.04), 1.0, dz + 0.3, 0.03, 0.03, 0.12);
  R.space.box(x0, z0, x1, 0, -0.5, T.h);
  pc.placed.push({ x0, x1, z0, z1: 0, y1: T.h, what: "bath", wall: "s" });
  pc.keep.push({ x0: left ? x1 : x0 - 0.8, x1: left ? x1 + 0.8 : x0, z0: dz - 0.5, z1: dz + 0.5 });
}
function wallAB0(s: Side | "s", along: number, y: number, w: number, h: number, d: number, T: DormTemplate): AB {
  if (s === "s") return { x0: along - w / 2, x1: along + w / 2, z0: -d, z1: 0, y0: y - h / 2, y1: y + h / 2 };
  return wallAB(s, along, y, w, h, d, T);
}

/** AABBs of the baked room's furniture colliders (solids whose centre is inside the room). */
function baseObstacles(space: RoomSpace, T: DormTemplate): AB[] {
  const out: AB[] = [], W2 = T.w / 2;
  for (const q of space.solids as any[]) {
    let b: AB | null = null;
    if (q.k === 0) b = { x0: q.x0, x1: q.x1, z0: q.z0, z1: q.z1, y0: q.y0, y1: q.y1 };
    else if (q.k === 1) b = { x0: q.x - q.r, x1: q.x + q.r, z0: q.z - q.r, z1: q.z + q.r, y0: q.y0, y1: q.y1 };
    else if (q.k === 3) { const ex = Math.abs(q.c) * q.hx + Math.abs(q.s) * q.hz, ez = Math.abs(q.s) * q.hx + Math.abs(q.c) * q.hz; b = { x0: q.x - ex, x1: q.x + ex, z0: q.z - ez, z1: q.z + ez, y0: q.y0, y1: q.y1 }; }
    if (!b) continue;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    if (cx > -W2 + 0.02 && cx < W2 - 0.02 && cz > -T.d + 0.02 && cz < -0.02) out.push({ ...b, y0: Math.max(-0.5, b.y0), y1: Math.min(T.h, b.y1) });
  }
  return out;
}

function wallAB(s: Side, along: number, y: number, w: number, h: number, d: number, T: DormTemplate): AB & { s: Side } {
  const W2 = T.w / 2;
  if (s === "n") return { s, x0: along - w / 2, x1: along + w / 2, z0: -T.d, z1: -T.d + d, y0: y - h / 2, y1: y + h / 2 };
  if (s === "e") return { s, x0: W2 - d, x1: W2, z0: along - w / 2, z1: along + w / 2, y0: y - h / 2, y1: y + h / 2 };
  return { s, x0: -W2, x1: -W2 + d, z0: along - w / 2, z1: along + w / 2, y0: y - h / 2, y1: y + h / 2 };
}
const hit3 = (a: AB, b: AB, e = 0.005) => a.x0 < b.x1 - e && a.x1 > b.x0 + e && a.z0 < b.z1 - e && a.z1 > b.z0 + e && a.y0 < b.y1 - e && a.y1 > b.y0 + e;
const snap = (v: number) => Math.round(v / DORM.grid) * DORM.grid;

// ───────────────────────── decor layer ─────────────────────────
interface Item { it: PlacedDecor; def: Decor; obj: THREE.Group }
/**
 * Placed decor. Each item keeps its own mesh group, but those live in `pick` (never rendered: raycast target for
 * select / move / store and the selection box); what is drawn is `group`, a handful of merged batches — one per
 * material *kind* (material colour moves into vertex colours, so every plain Lambert part shares one draw). Batches
 * are rebuilt whenever the layout changes (set / add / remove / move / rotate / hide-while-moving).
 */
export class DecorLayer {
  items: Item[] = [];
  /** Rendered: merged per-material batches. */
  group = new THREE.Group();
  /** Not in the scene: per-item groups used for picking. */
  pick = new THREE.Group();
  private baseN: number;
  private hidden: Item | null = null;
  private batchMats = new Map<string, THREE.Material>();
  constructor(public scene: THREE.Scene, public space: RoomSpace, public T: DormTemplate, public base: AB[], public wins: (AB & { s: Side })[], public clear: AB[]) {
    this.baseN = space.solids.length; scene.add(this.group); this.group.name = "decor";
  }
  layout(): DormLayout { return { v: 1, t: this.T.id, items: this.items.map((i) => ({ ...i.it })) }; }
  set(L: DormLayout) {
    for (const i of this.items) disposeDecor(i.obj);
    this.items = []; this.hidden = null;
    for (const it of L.items) { const def = DECOR_BY_ID.get(it.d); if (def) this.items.push(this.make(def, it)); }
    this.colliders(); this.rebuild();
  }
  make(def: Decor, it: PlacedDecor): Item {
    const obj = decorMesh(def, Math.round(it.x * 17 + it.z * 31) + 5); this.place(obj, def, it); this.pick.add(obj);
    return { it, def, obj };
  }
  place(obj: THREE.Object3D, def: Decor, it: PlacedDecor) {
    if (def.kind === "wall") {
      const s = it.s ?? "n", W2 = this.T.w / 2;
      if (s === "n") { obj.position.set(it.x, it.y, -this.T.d); obj.rotation.set(0, 0, 0); }
      else if (s === "e") { obj.position.set(W2, it.y, it.z); obj.rotation.set(0, -Math.PI / 2, 0); }
      else { obj.position.set(-W2, it.y, it.z); obj.rotation.set(0, Math.PI / 2, 0); }
    } else { obj.position.set(it.x, it.y + 0.002, it.z); obj.rotation.set(0, it.r * Math.PI / 2, 0); }
    obj.updateMatrixWorld(true);
  }
  add(def: Decor, it: PlacedDecor) { const i = this.make(def, it); this.items.push(i); this.colliders(); this.rebuild(); return i; }
  remove(i: Item) { const k = this.items.indexOf(i); if (k >= 0) this.items.splice(k, 1); if (this.hidden === i) this.hidden = null; disposeDecor(i.obj); this.colliders(); this.rebuild(); }
  /** Leave one item out of the drawn batches (it is being moved: the ghost stands in for it). */
  hide(i: Item | null) { if (this.hidden === i) return; this.hidden = i; this.rebuild(); }
  /** Re-merge the drawn batches from the per-item groups. */
  rebuild() {
    for (const m of this.group.children as THREE.Mesh[]) m.geometry.dispose();
    this.group.clear();
    const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
    const col = new THREE.Color();
    for (const i of this.items) {
      if (i === this.hidden) continue;
      i.obj.updateMatrixWorld(true);
      i.obj.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh || Array.isArray(m.material)) return;
        const src = m.material as THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null; emissive?: THREE.Color; toneMapped: boolean };
        const key = [src.type, src.map?.uuid ?? "", src.side, src.transparent, src.opacity, src.toneMapped, src.depthWrite, src.emissive?.getHexString() ?? ""].join("|");
        let b = buckets.get(key);
        if (!b) {
          let mat = this.batchMats.get(key);
          if (!mat) { mat = src.clone(); const mc = mat as unknown as { color?: THREE.Color }; if (mc.color) mc.color.set(1, 1, 1); mat.vertexColors = true; this.batchMats.set(key, mat); }
          b = { mat, geos: [] }; buckets.set(key, b);
        }
        const s = m.geometry, g = new THREE.BufferGeometry(), n = s.getAttribute("position").count;
        g.setAttribute("position", s.getAttribute("position").clone());
        if (s.getAttribute("normal")) g.setAttribute("normal", s.getAttribute("normal").clone()); else g.computeVertexNormals();
        g.setAttribute("uv", s.getAttribute("uv") ? s.getAttribute("uv").clone() : new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
        col.copy(src.color ?? col.set(1, 1, 1));
        const c = new Float32Array(n * 3); for (let k = 0; k < n; k++) { c[k * 3] = col.r; c[k * 3 + 1] = col.g; c[k * 3 + 2] = col.b; }
        g.setAttribute("color", new THREE.BufferAttribute(c, 3));
        if (s.index) g.setIndex(s.index.clone()); else { const ix = new Uint32Array(n); for (let k = 0; k < n; k++) ix[k] = k; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
        g.applyMatrix4(m.matrixWorld);
        if (m.matrixWorld.determinant() < 0) { const ix = g.index!; for (let k = 0; k < ix.count; k += 3) { const t = ix.getX(k + 1); ix.setX(k + 1, ix.getX(k + 2)); ix.setX(k + 2, t); } }
        b.geos.push(g);
      });
    }
    for (const [key, b] of buckets) {
      const g = mergeGeometries(b.geos, false); for (const q of b.geos) q.dispose(); if (!g) continue;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, b.mat); mesh.name = "decor:batch:" + key.split("|")[0]; mesh.matrixAutoUpdate = false;
      if (b.mat.transparent) mesh.renderOrder = 1;
      this.group.add(mesh);
    }
  }
  /**
   * Put a saved layout into this room: each piece where it was if it still fits, else clamped inside the walls and
   * nudged along the 0.25 m grid (wall pieces along their wall) until it fits, a surface piece onto a desk / bureau
   * top or the floor — or, if nothing fits, back into storage. changed = the layout differs from what was saved.
   */
  fit(L: DormLayout, tops: { x0: number; z0: number; x1: number; z1: number; y: number }[]): { layout: DormLayout; changed: boolean } {
    for (const i of this.items) disposeDecor(i.obj);
    this.items = []; this.hidden = null;
    const T = this.T, W2 = T.w / 2, g = DORM.grid, cl = THREE.MathUtils.clamp, r3 = (v: number) => Math.round(v * 1000) / 1000;
    let changed = false;
    const onTop = (def: Decor, it: PlacedDecor) => {
      if (def.kind !== "floor" || it.y < 0.05) return true; // wall pieces hang, rugs lie on the floor
      const f = this.foot(def, it), inR = (q: { x0: number; z0: number; x1: number; z1: number }) => f.x0 >= q.x0 - 0.02 && f.x1 <= q.x1 + 0.02 && f.z0 >= q.z0 - 0.02 && f.z1 <= q.z1 + 0.02;
      return tops.some((q) => Math.abs(q.y - it.y) < 0.025 && inR(q)) || this.items.some((o) => o.def.kind === "floor" && Math.abs(o.it.y + o.def.h - it.y) < 0.025 && inR(this.foot(o.def, o.it)));
    };
    for (const it0 of L.items) {
      const def = DECOR_BY_ID.get(it0.d); if (!def) { changed = true; continue; }
      const cands: PlacedDecor[] = [{ ...it0 }];
      if (def.kind === "wall") {
        const s = it0.s ?? "n", len = s === "n" ? T.w : T.d, a0 = s === "n" ? -W2 : -T.d, along0 = s === "n" ? it0.x : it0.z;
        const y0 = cl(it0.y, def.h / 2 + 0.2, T.h - def.h / 2 - 0.06);
        for (let k = 0; k <= 16; k++) for (const sg of k ? [1, -1] : [1]) for (const dy of [0, -0.25, 0.25, -0.5]) {
          const u = cl(along0 + sg * k * g, a0 + def.w / 2, a0 + len - def.w / 2), y = cl(y0 + dy, def.h / 2 + 0.2, T.h - def.h / 2 - 0.06);
          cands.push(s === "n" ? { ...it0, x: r3(u), z: -T.d, y: r3(y) } : { ...it0, z: r3(u), x: s === "e" ? W2 : -W2, y: r3(y) });
        }
      } else {
        const ys = it0.y > 0.05 ? [...tops.map((q) => q.y), 0] : [0];
        for (const r of [it0.r, (it0.r + 1) % 4]) {
          const q = r % 2 === 1, hx = (q ? def.d : def.w) / 2, hz = (q ? def.w : def.d) / 2;
          const x0 = cl(it0.x, -W2 + hx, W2 - hx), z0 = cl(it0.z, -T.d + hz, -hz);
          for (const y of ys) {
            if (y > 0.05) for (const tp of tops) if (Math.abs(tp.y - y) < 0.001) cands.push({ ...it0, r, y: r3(y), x: r3(cl(Math.round(((tp.x0 + tp.x1) / 2) / g) * g, tp.x0 + hx, tp.x1 - hx)), z: r3(cl(Math.round(((tp.z0 + tp.z1) / 2) / g) * g, tp.z0 + hz, tp.z1 - hz)) });
            for (let k = 0; k <= 5; k++) for (let dx = -k; dx <= k; dx++) for (let dz = -k; dz <= k; dz++) {
              if (Math.max(Math.abs(dx), Math.abs(dz)) !== k) continue;
              cands.push({ ...it0, r, y: r3(y), x: r3(cl(x0 + dx * g, -W2 + hx, W2 - hx)), z: r3(cl(z0 + dz * g, -T.d + hz, -hz)) });
            }
          }
        }
      }
      const ok = cands.find((c) => this.valid(def, c, undefined, true) && onTop(def, c));
      if (!ok) { changed = true; continue; }
      if (ok.x !== it0.x || ok.y !== it0.y || ok.z !== it0.z || ok.r !== it0.r || ok.s !== it0.s) changed = true;
      this.items.push(this.make(def, ok));
    }
    this.colliders(); this.rebuild();
    return { layout: this.layout(), changed };
  }
  foot(def: Decor, it: PlacedDecor): AB {
    if (def.kind === "wall") { const s = it.s ?? "n"; return wallAB(s, s === "n" ? it.x : it.z, it.y, def.w, def.h, Math.max(0.02, def.d), this.T); }
    const q = it.r % 2 === 1, hx = (q ? def.d : def.w) / 2, hz = (q ? def.w : def.d) / 2;
    return { x0: it.x - hx, x1: it.x + hx, z0: it.z - hz, z1: it.z + hz, y0: it.y, y1: it.y + Math.max(def.h, 0.01) };
  }
  /** Can `def` go at `it` (ignoring item `skip`, e.g. the one being moved)? */
  valid(def: Decor, it: PlacedDecor, skip?: Item, ignorePlayer = false): boolean {
    const f = this.foot(def, it), W2 = this.T.w / 2, e = 0.002;
    if (f.x0 < -W2 - e || f.x1 > W2 + e || f.z0 < -this.T.d - e || f.z1 > e || f.y1 > this.T.h - 0.04) return false;
    const others = this.items.filter((i) => i !== skip);
    if (def.kind === "wall") {
      if (f.y0 < 0.15) return false;
      if (this.wins.some((w) => w.s === it.s && hit3(w, f))) return false;
      if (this.base.some((b) => hit3(b, { ...f, x0: f.x0 - 0.03, x1: f.x1 + 0.03, z0: f.z0 - 0.03, z1: f.z1 + 0.03 }))) return false;
      return !others.some((o) => o.def.kind === "wall" && o.it.s === it.s && hit3(this.foot(o.def, o.it), f));
    }
    if (def.kind === "rug") return it.y < 0.01 && !others.some((o) => o.def.kind === "rug" && hit3({ ...this.foot(o.def, o.it), y0: 0, y1: 0.1 }, { ...f, y0: 0, y1: 0.1 }));
    if (it.y > 0.05 && !def.surface) return false;
    if (it.y < 0.05 && this.clear.some((c) => hit3(c, f))) return false;
    if (this.base.some((b) => hit3(b, f, 0.012))) return false;
    if (others.some((o) => o.def.kind === "floor" && hit3(this.foot(o.def, o.it), f, 0.012))) return false;
    // never drop furniture onto someone standing there
    const me = ignorePlayer ? null : dormState.hooks?.player().pos;
    if (me && it.y < 0.05 && def.h > 0.14) { const cx = Math.max(f.x0, Math.min(f.x1, me.x)), cz = Math.max(f.z0, Math.min(f.z1, me.z)); if (Math.hypot(me.x - cx, me.z - cz) < 0.36) return false; }
    return true;
  }
  /** Re-derive decor colliders: one box per standing piece + fillers for gaps a walker could wedge into (< 0.65 m). */
  colliders() {
    const S = this.space; S.solids.length = this.baseN;
    const W2 = this.T.w / 2, D = this.T.d, G = 0.65, boxes: AB[] = [];
    for (const i of this.items) {
      if (i.def.kind !== "floor" || i.it.y > 0.05 || i.def.h < 0.14) continue;
      const f = this.foot(i.def, i.it); boxes.push(f); S.box(f.x0, f.z0, f.x1, f.z1, -0.5, f.y1);
    }
    const fill = (x0: number, z0: number, x1: number, z1: number) => { if (x1 - x0 > 0.005 && z1 - z0 > 0.005) S.box(x0, z0, x1, z1, -0.5, 1.0); };
    const body = this.base.filter((b) => b.y0 < 1.6 && b.y1 > 0.14);
    for (const f of boxes) {
      if (f.x0 + W2 < G && f.x0 > -W2) fill(-W2, f.z0, f.x0, f.z1); if (W2 - f.x1 < G && f.x1 < W2) fill(f.x1, f.z0, W2, f.z1);
      if (f.z0 + D < G && f.z0 > -D) fill(f.x0, -D, f.x1, f.z0); if (-f.z1 < G && f.z1 < 0) fill(f.x0, f.z1, f.x1, 0);
      for (const b of [...boxes, ...body]) {
        if (b === f) continue;
        const ox0 = Math.max(f.x0, b.x0), ox1 = Math.min(f.x1, b.x1), oz0 = Math.max(f.z0, b.z0), oz1 = Math.min(f.z1, b.z1);
        if (b.x0 >= f.x1 && b.x0 - f.x1 < G && oz1 > oz0) fill(f.x1, oz0, b.x0, oz1);
        if (f.x0 >= b.x1 && f.x0 - b.x1 < G && oz1 > oz0) fill(b.x1, oz0, f.x0, oz1);
        if (b.z0 >= f.z1 && b.z0 - f.z1 < G && ox1 > ox0) fill(ox0, f.z1, ox1, b.z0);
        if (f.z0 >= b.z1 && f.z0 - b.z1 < G && ox1 > ox0) fill(ox0, b.z1, ox1, f.z0);
      }
    }
  }
  dispose() {
    for (const i of this.items) disposeDecor(i.obj); this.items = [];
    for (const m of this.group.children as THREE.Mesh[]) m.geometry.dispose(); this.group.clear(); this.group.removeFromParent();
    for (const m of this.batchMats.values()) m.dispose(); this.batchMats.clear(); this.space.solids.length = this.baseN;
  }
}

// ───────────────────────── placement editor ─────────────────────────
class Editor {
  on = false;
  ghost: { def: Decor; it: PlacedDecor; obj: THREE.Group; ok: boolean; moving?: Item } | null = null;
  selected: Item | null = null;
  onChange?: () => void;
  private ray = new THREE.Raycaster();
  private cam: THREE.Camera | null = null;
  private ndc = new THREE.Vector2(); private ndcDirty = false;
  private down: { x: number; y: number; t: number } | null = null;
  private ghostMats = { ok: new THREE.MeshBasicMaterial({ color: "#6adf8a", transparent: true, opacity: 0.55, depthWrite: false }), bad: new THREE.MeshBasicMaterial({ color: "#ff5a4a", transparent: true, opacity: 0.55, depthWrite: false }) };
  private sel = new THREE.BoxHelper(new THREE.Object3D(), "#f2c14e");
  readonly coarse = matchMedia("(pointer: coarse)").matches;
  private off: (() => void)[] = [];

  constructor(public layer: DecorLayer, scene: THREE.Scene, private meshes: THREE.Mesh[], private save: ((L: DormLayout) => void) | null) {
    const prev = scene.onBeforeRender;
    scene.onBeforeRender = (r, s, cam, ...rest) => { this.cam = cam; (prev as any)?.call(scene, r, s, cam, ...rest); };
    this.sel.visible = false; scene.add(this.sel);
    const el = canvasEl;
    if (el) {
      const mv = (e: PointerEvent) => { if (!this.on) return; this.setNdc(e); };
      const dn = (e: PointerEvent) => { if (!this.on) return; this.down = { x: e.clientX, y: e.clientY, t: performance.now() }; if (this.coarse && this.ghost) this.setNdc(e); };
      const up = (e: PointerEvent) => { const d = this.down; this.down = null; if (!this.on || !d) return; if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 600) return; this.setNdc(e); this.click(); };
      el.addEventListener("pointermove", mv); el.addEventListener("pointerdown", dn); el.addEventListener("pointerup", up);
      this.off.push(() => { el.removeEventListener("pointermove", mv); el.removeEventListener("pointerdown", dn); el.removeEventListener("pointerup", up); });
    }
    const key = (e: KeyboardEvent) => {
      if (!this.on || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.code === "KeyR") { this.rotate(); e.preventDefault(); }
      else if (e.code === "Escape" && (this.ghost || this.selected)) { this.cancel(); e.preventDefault(); }
      else if ((e.code === "Delete" || e.code === "Backspace") && this.selected) { this.store(); e.preventDefault(); }
      else if (e.code === "Enter" && this.ghost) { this.commit(); e.preventDefault(); }
    };
    addEventListener("keydown", key); this.off.push(() => removeEventListener("keydown", key));
  }
  get canEdit() { return !!this.save; }
  private setNdc(e: PointerEvent) { const r = (e.target as HTMLElement).getBoundingClientRect(); this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); this.ndcDirty = true; }
  /** Owned minus placed, per decor id. */
  available(id: string) { const placed = this.layer.items.filter((i) => i.it.d === id && i !== this.ghost?.moving).length; return dormState.inv.count(id) - placed; }

  start(def: Decor, moving?: Item) {
    this.clearGhost(); this.select(null);
    if (!moving && this.available(def.id) <= 0) return dormState.hooks?.toast(`You don't have a spare ${def.name}. Buy one in Phone → Store → Decor.`);
    const obj = decorMesh(def, 3); ghostify(obj, this.ghostMats.bad); this.layer.scene.add(obj);
    const it: PlacedDecor = moving ? { ...moving.it } : { d: def.id, x: 0, y: 0, z: -this.layer.T.d / 2, r: 0, ...(def.kind === "wall" ? { s: "n" as const, y: 1.5 } : {}) };
    if (moving) this.layer.hide(moving);
    this.ghost = { def, it, obj, ok: false, moving };
    if (!moving && dormState.hooks) { // start in front of the player
      const p = dormState.hooks.player(); it.x = snap(THREE.MathUtils.clamp(p.pos.x - Math.sin(p.ry) * 1.2, -1, 1)); it.z = snap(THREE.MathUtils.clamp(p.pos.z - Math.cos(p.ry) * 1.2, -this.layer.T.d + 0.5, -0.5));
      if (def.kind === "wall") { it.s = "n"; it.x = snap(p.pos.x); it.z = -this.layer.T.d; }
    }
    this.refresh(); this.onChange?.();
  }
  private refresh() {
    const g = this.ghost; if (!g) return;
    g.ok = this.layer.valid(g.def, g.it, g.moving);
    this.layer.place(g.obj, g.def, g.it); ghostify(g.obj, g.ok ? this.ghostMats.ok : this.ghostMats.bad);
  }
  /** Move the ghost to what the pointer is over (floor/surface/wall), snapped to the 0.25 m grid. */
  private track() {
    const g = this.ghost; if (!g || !this.cam) return;
    this.ray.setFromCamera(this.ndc, this.cam);
    // the third-person camera usually sits behind the door wall: ignore the door, its frame and anything on that wall
    const T = this.layer.T, W2 = T.w / 2, d = g.def, it = g.it;
    const hits = this.ray.intersectObjects(this.meshes, false).filter((q) => q.point.z < -0.05 && q.face);
    const sideOf = (q: THREE.Intersection): Side | null => {
      const p = q.point, n = q.face!.normal;
      if (Math.abs(n.y) > 0.3) return null;
      return Math.abs(p.z + T.d) < 0.06 && n.z > 0.7 ? "n" : Math.abs(p.x - W2) < 0.06 && n.x < -0.7 ? "e" : Math.abs(p.x + W2) < 0.06 && n.x > 0.7 ? "w" : null;
    };
    const hit = d.kind === "wall" ? hits.find((q) => sideOf(q)) : hits[0];
    const n = hit?.face ? hit.face.normal : null;
    if (d.kind === "wall") {
      if (!hit) return;
      const p = hit.point, s = sideOf(hit)!;
      const along = s === "n" ? p.x : p.z, [a0, a1] = s === "n" ? [-W2, W2] : [-T.d, 0];
      const u = THREE.MathUtils.clamp(snap(along), a0 + d.w / 2, a1 - d.w / 2), y = THREE.MathUtils.clamp(snap(p.y), d.h / 2 + 0.2, T.h - d.h / 2 - 0.06);
      it.s = s; it.y = y; if (s === "n") { it.x = u; it.z = -T.d; } else { it.z = u; it.x = s === "e" ? W2 : -W2; }
    } else {
      let p: THREE.Vector3 | null = null;
      if (hit && n && n.y > 0.7 && (d.surface || hit.point.y < 0.05) && d.kind !== "rug") p = hit.point.clone();
      if (!p) { p = new THREE.Vector3(); if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), p)) return; p.y = 0; }
      const q = it.r % 2 === 1, hx = (q ? d.d : d.w) / 2, hz = (q ? d.w : d.d) / 2;
      it.x = THREE.MathUtils.clamp(snap(p.x), -W2 + hx, W2 - hx); it.z = THREE.MathUtils.clamp(snap(p.z), -T.d + hz, -hz);
      it.y = p.y > 0.05 ? this.surfaceY(it.x, it.z, hx, hz, p.y) : 0;
      delete it.s;
    }
    this.refresh();
  }
  /** Height of a flat surface under the whole footprint, or −1 if it isn't level / doesn't exist. */
  private surfaceY(x: number, z: number, hx: number, hz: number, near: number) {
    const down = new THREE.Vector3(0, -1, 0); let y0 = NaN;
    for (const [dx, dz] of [[0, 0], [-hx + 0.02, -hz + 0.02], [hx - 0.02, -hz + 0.02], [-hx + 0.02, hz - 0.02], [hx - 0.02, hz - 0.02]]) {
      this.ray.set(new THREE.Vector3(x + dx, near + 0.35, z + dz), down); this.ray.far = 0.7;
      const h = this.ray.intersectObjects(this.meshes, false)[0]; this.ray.far = Infinity;
      if (!h) return -1; if (isNaN(y0)) y0 = h.point.y; else if (Math.abs(h.point.y - y0) > 0.02) return -1;
    }
    return y0 < 0.05 ? 0 : y0;
  }
  rotate() {
    const g = this.ghost;
    if (g && g.def.kind !== "wall") { g.it.r = (g.it.r + 1) % 4; this.refresh(); return; }
    const s = this.selected;
    if (s && s.def.kind !== "wall" && this.save) {
      const nx = { ...s.it, r: (s.it.r + 1) % 4 };
      if (this.layer.valid(s.def, nx, s)) { s.it = nx; this.layer.place(s.obj, s.def, s.it); this.layer.colliders(); this.layer.rebuild(); this.commitLayout(); this.select(s); }
      else dormState.hooks?.toast("No room to turn it there.");
    }
  }
  commit() {
    const g = this.ghost; if (!g) return;
    if (!g.ok) { dormState.hooks?.toast(g.def.kind === "wall" ? "Point at a clear bit of wall." : "That spot's blocked — try somewhere else."); return; }
    if (g.moving) { g.moving.it = { ...g.it }; this.layer.place(g.moving.obj, g.def, g.moving.it); this.layer.colliders(); this.layer.hide(null); }
    else this.layer.add(g.def, { ...g.it });
    const moving = g.moving; this.ghost = null; disposeDecor(g.obj);
    this.commitLayout(); if (moving) this.select(moving); this.onChange?.();
  }
  store() { const s = this.selected; if (!s || !this.save) return; this.select(null); this.layer.remove(s); this.commitLayout(); this.onChange?.(); }
  cancel() { this.clearGhost(); this.select(null); this.onChange?.(); }
  private clearGhost() { const g = this.ghost; if (!g) return; if (g.moving) this.layer.hide(null); disposeDecor(g.obj); this.ghost = null; }
  select(i: Item | null) { this.selected = i; this.sel.visible = !!i; if (i) this.sel.setFromObject(i.obj); this.onChange?.(); }
  private click() {
    if (this.ghost) { this.track(); if (this.coarse) return; this.commit(); return; }
    if (!this.cam) return;
    this.ray.setFromCamera(this.ndc, this.cam);
    const h = this.ray.intersectObject(this.layer.pick, true)[0];
    let o: THREE.Object3D | null = h?.object ?? null; while (o && !o.userData.decor) o = o.parent;
    this.select(o ? this.layer.items.find((i) => i.obj === o) ?? null : null);
  }
  private commitLayout() { this.save?.(this.layer.layout()); }
  frame() { if (this.ndcDirty && this.ghost) { this.ndcDirty = false; this.track(); } }
  setOn(v: boolean) { this.on = v; if (!v) this.cancel(); }
  dispose() { this.clearGhost(); for (const f of this.off) f(); this.sel.removeFromParent(); this.sel.geometry.dispose(); this.ghostMats.ok.dispose(); this.ghostMats.bad.dispose(); }
}

// ───────────────────────── in-room HUD ─────────────────────────
function roomUi(o: { mode: "own" | "visit" | "dev"; owner: string | null; editor: Editor | null; layer: DecorLayer; T: DormTemplate }) {
  dormCss();
  const root = document.createElement("div"); root.className = "dm-ui";
  (document.getElementById("ui") ?? document.body).appendChild(root);
  for (const ev of ["pointerdown", "wheel", "touchstart"]) root.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
  const ed = o.editor;
  let open = false, cat = "all", people: string[] = [];
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  function render() {
    const who = people.length ? `<div class="dm-people">${o.mode === "visit" ? "Here" : "Visiting"}: ${people.map(esc).join(", ")}</div>` : "";
    if (o.mode === "visit") { root.innerHTML = `<div class="dm-card"><div class="dm-k">VISITING · READ-ONLY</div><div class="dm-t">${esc(o.owner ?? "")}'s room</div>${who}</div>`; return; }
    if (!ed || !ed.canEdit) { root.innerHTML = ""; return; }
    const g = ed.ghost, s = ed.selected;
    let tool = "";
    if (g) tool = `<div class="dm-tool"><span>${esc(g.def.name)}${g.def.kind === "wall" ? " · point at a wall" : ""}</span>${g.def.kind !== "wall" ? `<button data-a="rot">Rotate (R)</button>` : ""}<button data-a="place" class="dm-go">Place${ed.coarse ? "" : " (click)"}</button><button data-a="cancel">Cancel</button></div>`;
    else if (s) tool = `<div class="dm-tool"><span>${esc(s.def.name)}</span><button data-a="move">Move</button>${s.def.kind !== "wall" ? `<button data-a="rot">Rotate (R)</button>` : ""}<button data-a="store">Put away</button><button data-a="cancel">Done</button></div>`;
    const counts = dormState.inv.counts(), owned = DECOR.filter((d) => (counts[d.id] ?? 0) > 0 && (cat === "all" || d.cat === cat));
    const list = owned.map((d) => { const a = ed.available(d.id); return `<button class="dm-item" data-d="${d.id}" ${a <= 0 ? "disabled" : ""}><b>${esc(d.name)}</b><i>${a} of ${counts[d.id]} to place</i></button>`; }).join("")
      || `<p class="dm-empty">Nothing to place yet. Buy decor in Phone → Store → Decor (Tab opens the phone).</p>`;
    root.innerHTML = `${who}${tool}
      <button class="dm-btn ${open ? "on" : ""}" data-a="toggle">${open ? "Done decorating" : "Decorate"}</button>
      ${open && !g && !s ? `<div class="dm-panel"><div class="dm-k">YOUR DECOR · ${o.layer.items.length} PLACED</div>
        <div class="dm-chips"><button data-c="all" class="${cat === "all" ? "on" : ""}">All</button>${DECOR_CATS.map((c) => `<button data-c="${c.cat}" class="${cat === c.cat ? "on" : ""}">${c.label}</button>`).join("")}</div>
        <div class="dm-list">${list}</div><p class="dm-hint">Pick something, then click the floor or a wall to place it (snaps to 25 cm). R rotates. Click a placed piece to move or put it away.</p></div>` : ""}`;
  }
  root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest("button"); if (!b || !ed) return;
    if (b.dataset.c) { cat = b.dataset.c; return render(); }
    if (b.dataset.d) { const d = DECOR_BY_ID.get(b.dataset.d); if (d) ed.start(d); return; }
    const a = b.dataset.a;
    if (a === "toggle") { open = !open; ed.setOn(open); }
    else if (a === "rot") ed.rotate();
    else if (a === "place") ed.commit();
    else if (a === "cancel") ed.cancel();
    else if (a === "store") ed.store();
    else if (a === "move" && ed.selected) ed.start(ed.selected.def, ed.selected);
    render();
  });
  if (ed) ed.onChange = render;
  const unInv = dormState.inv.onChange(render);
  render();
  return { people(n: string[]) { people = n; render(); }, dispose() { unInv(); root.remove(); } };
}
