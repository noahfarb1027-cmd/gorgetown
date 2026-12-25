/**
 * The Haunted House at run time (rooms/haunted.ts builds the static house): light, props that move, the scare
 * director, the soundscape and the candle objective.
 *
 * Light. The room bake (vertex colours) is the house's albedo under a soft even light. A shader patch on every room
 * material multiplies it by (dim + the player's light cone + up to 6 flickering point lights), so the house is dark,
 * pools of candle / ember / bulb light flicker, and the player's own small light cone shows what is ahead. Flicker is
 * slow (a few hundredths per frame at most; dips last ≥ 0.25 s down and longer back up): no strobing anywhere.
 *
 * Scares. Each fires at most once per visit, from the player's position, view direction and time spent somewhere,
 * with COOLDOWN seconds between any two (the blackout wants a little longer), so they never stack:
 *   slam     the parlour door slams shut behind you (and creaks open again a few seconds later)
 *   figure   a figure stands at the end of the hallway; it is gone once you come closer (the hall lights dip)
 *   eyes     the hallway portraits' eyes turn to you once you look at one up close, and keep following
 *   piano    the parlour piano plays a few notes while your back is turned
 *   whisper  a whisper right behind you (positional audio) in the hallway / cellar stair
 *   blackout the cellar lights die, a few seconds of dark and heartbeat, lights back, a figure in front of you + sting
 *   rock     the rocking chair starts rocking when you look at it
 *   mirror   writing appears on the parlour mirror as you look into it
 * Gentle mode (an exit by the front door switches it; remembered) keeps the atmosphere but drops the jump scare and
 * the camera shakes and softens the slam and sting. Reduced motion (the camera setting, or the system preference)
 * drops every camera shake. Captions name every scare sound.
 *
 * Objective (open world; Story Mode's activity lock is honoured, story/lock.ts): light the three candles —
 * on the landing, in the parlour, in the cellar — then get out through the front door. HUD: candles lit n/3. The scares
 * build up with it (LEVEL): the hallway ones from the start, the parlour's after the first candle, the cellar blackout
 * after the second; light dips come faster and the heartbeat sits higher with every candle. Getting out: the drone
 * resolves into a warm chord, a finish card (time, Bux). Pays a few Bux through the activity wallet
 * (activities/wallet.ts, key "haunted_house", rate-limited per hour like every activity).
 *
 * QA: window.__haunt (log of fired scares, candle state, anchors) — scripts/qa/haunted.cjs.
 */
import * as THREE from "three";
import type { InteriorHandle } from "../index";
import type { Room } from "../kit/room";
import { HauntAudio } from "../../audio/haunt";
import { caption } from "../../audio/notice";
import { createWallet, type WalletSession, type Outcome } from "../../activities/wallet";
import type { Activity } from "../../activities/types";
import { featureLocked } from "../../story/lock";
import { keymap, typingOrChord } from "../../input/keymap";

export interface Anchors {
  door: { hinge: THREE.Vector3; w: number; h: number };
  figure: THREE.Vector3;
  portraits: { p: THREE.Vector3; n: THREE.Vector3 }[];
  piano: THREE.Vector3; chair: { p: THREE.Vector3; ry: number }; mirror: { p: THREE.Vector3; n: THREE.Vector3; w: number; h: number };
  candles: { p: THREE.Vector3; where: string }[];
  exit: THREE.Vector3;
  lights: { p: THREE.Vector3; color: string; k: number; range: number; zone: string }[];
  zone(p: THREE.Vector3): string;
  stairs: ((p: THREE.Vector3) => boolean)[];
}

export const COOLDOWN = 8;
const BLACKOUT_GAP = 10;
/** Candles that must burn before a scare can fire (haunt() header: the scares build up with the hunt). */
export const LEVEL: Record<string, number> = { figure: 0, whisper: 0, eyes: 0, slam: 1, piano: 1, rock: 1, mirror: 1, blackout: 2 };
export const GENTLE_KEY = "gt_haunt_gentle";
const WHERE: Record<string, string> = { landing: "the landing", "parlour mantel": "the parlour", cellar: "the cellar" };
/** Shown (with an arrow) once the player has wandered WANDER seconds without lighting one. */
const HINT: Record<string, string> = { landing: "A candle glows at the top of the stairs, on the left.", "parlour mantel": "A candle on the parlour mantel, through the door on the right.", cellar: "The last candle is in the cellar: end of the hallway, then down." };
const ACT = { key: "haunted_house", title: "The Haunted House", higherIsBetter: false, minDurationMs: 7500, maxScore: 36000, units: "seconds" } as unknown as Activity;

// ───────────────────────── light: shader patch ─────────────────────────
const NL = 6;
interface HU { uHK: { value: THREE.Vector4 }; uFP: { value: THREE.Vector3 }; uFD: { value: THREE.Vector3 }; uLP: { value: THREE.Vector4[] }; uLC: { value: THREE.Vector3[] } }
const FRAG_DECL = `
uniform vec4 uHK; uniform vec3 uFP; uniform vec3 uFD; uniform vec4 uLP[${NL}]; uniform vec3 uLC[${NL}];
vec3 hauntLight(vec3 p, vec3 n) {
  vec3 L = p - uFP; float d = length(L); vec3 Ld = L / max(d, 1e-3);
  float cone = smoothstep(0.80, 0.955, dot(Ld, uFD));
  float lam = clamp(dot(n, -Ld), 0.0, 1.0) * 0.7 + 0.3;
  vec3 add = vec3(1.0, 0.9, 0.74) * uHK.y * cone * lam / (1.0 + 0.11 * d * d);
  add += vec3(0.5, 0.45, 0.38) * uHK.y * 0.14 / (1.0 + 0.6 * d * d); // spill around the player
  for (int i = 0; i < ${NL}; i++) {
    vec3 l = uLP[i].xyz - p; float dl = length(l); float a = max(0.0, 1.0 - dl / max(uLP[i].w, 1e-3));
    add += uLC[i] * a * a * (clamp(dot(n, l / max(dl, 1e-3)), 0.0, 1.0) * 0.65 + 0.35);
  }
  return vec3(uHK.x) + add;
}`;
function inject(sh: THREE.WebGLProgramParametersWithUniforms, U: HU, chained: boolean) {
  Object.assign(sh.uniforms, U);
  if (!chained) {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGtP; varying vec3 vGtN;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvGtP = (modelMatrix * vec4(transformed, 1.0)).xyz; vGtN = normalize(mat3(modelMatrix) * normal);");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vGtP; varying vec3 vGtN;");
  }
  sh.fragmentShader = sh.fragmentShader
    .replace("#include <common>", "#include <common>" + FRAG_DECL)
    .replace("#include <opaque_fragment>", "{ vec3 hn = normalize(vGtN); if (!gl_FrontFacing) hn = -hn; outgoingLight *= hauntLight(vGtP, hn); }\n#include <opaque_fragment>");
}
function patchBaked(m: THREE.MeshBasicMaterial, U: HU) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); inject(sh, U, true); };
  m.customProgramCacheKey = () => "gt-haunt1";
  m.needsUpdate = true;
}
/** Material for the moving props: lit by the same lights (albedo `color`). */
function propMat(U: HU, color: THREE.ColorRepresentation, o: THREE.MeshBasicMaterialParameters = {}) {
  const m = new THREE.MeshBasicMaterial({ color, ...o });
  m.onBeforeCompile = (sh) => inject(sh, U, false);
  m.customProgramCacheKey = () => "gt-haunt-prop" + (o.transparent ? "t" : "") + (o.map ? "m" : "");
  return m;
}

// ───────────────────────── small canvas textures ─────────────────────────
function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function glowTex(inner: string, outer: string) {
  return canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, inner); gr.addColorStop(0.35, outer); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); });
}
/** A dark oil portrait of nobody in particular: shoulders, a pale face, the eyes left for the moving ones. */
function portraitTex(seed: number) {
  return canvasTex(192, 256, (g) => {
    const hue = [28, 90, 200, 340, 18][seed % 5];
    const bg = g.createRadialGradient(96, 100, 10, 96, 120, 170); bg.addColorStop(0, `hsl(${hue},18%,20%)`); bg.addColorStop(1, `hsl(${hue},25%,5%)`); g.fillStyle = bg; g.fillRect(0, 0, 192, 256);
    g.fillStyle = `hsl(${(hue + 180) % 360},10%,9%)`; g.beginPath(); g.ellipse(96, 268, 92, 120, 0, 0, Math.PI * 2); g.fill(); // coat
    g.fillStyle = "#c9c2b0"; g.beginPath(); g.moveTo(80, 160); g.lineTo(96, 196); g.lineTo(112, 160); g.fill(); // collar
    const skin = g.createRadialGradient(90, 98, 4, 96, 108, 46); skin.addColorStop(0, "#b9b09a"); skin.addColorStop(1, "#5b574a"); g.fillStyle = skin;
    g.beginPath(); g.ellipse(96, 106, 34, 46, 0, 0, Math.PI * 2); g.fill(); g.fillRect(84, 140, 24, 24);
    g.fillStyle = "#16120f"; g.beginPath(); g.ellipse(96, 72, 38, 22, 0, Math.PI, Math.PI * 2); g.fill(); // hair
    if (seed % 2) { g.beginPath(); g.ellipse(96, 66, 44, 26, 0, Math.PI * 0.95, Math.PI * 2.05); g.fill(); }
    g.fillStyle = "#2a2018"; for (const x of [82, 110]) { g.beginPath(); g.ellipse(x, 102, 9, 6, 0, 0, Math.PI * 2); g.fill(); } // sockets (eyes sit here)
    g.strokeStyle = "#3a2c24"; g.lineWidth = 2; g.beginPath(); g.moveTo(86, 134); g.quadraticCurveTo(96, 131, 106, 134); g.stroke();
    g.strokeStyle = "rgba(40,30,20,0.5)"; g.beginPath(); g.moveTo(96, 106); g.lineTo(93, 122); g.lineTo(99, 123); g.stroke();
    const vig = g.createRadialGradient(96, 128, 60, 96, 128, 160); vig.addColorStop(0, "rgba(0,0,0,0)"); vig.addColorStop(1, "rgba(0,0,0,0.65)"); g.fillStyle = vig; g.fillRect(0, 0, 192, 256);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? "255,240,210" : "0,0,0"},${Math.random() * 0.05})`; g.fillRect(Math.random() * 192, Math.random() * 256, 2, 2); } // craquelure
  });
}

// ───────────────────────── props ─────────────────────────
function figureMesh(U: HU, h = 1.92) {
  const g = new THREE.Group(); g.name = "decal:figure";
  const robe = propMat(U, "#0c0b0b", { transparent: true, opacity: 1, depthWrite: true, side: THREE.DoubleSide });
  const face = propMat(U, "#bdbdb2", { transparent: true, opacity: 1, fog: false }) /* a pale face reads through the dark */, dark = propMat(U, "#000000", { transparent: true, opacity: 1 });
  const prof = [[0.36, 0], [0.33, 0.25], [0.27, 0.7], [0.22, 1.15], [0.2, 1.4], [0.13, 1.52], [0.02, 1.55]].map(([r, y]) => new THREE.Vector2(r * h / 1.92, y * h / 1.92));
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 18), robe); g.add(body);
  const hood = new THREE.Mesh(new THREE.SphereGeometry(0.2 * h / 1.92, 16, 12, Math.PI * 0.8, Math.PI * 1.4, 0, Math.PI * 0.62), robe) /* open at the front (+z): the face shows */; hood.position.y = 1.66 * h / 1.92; hood.scale.set(1, 1.15, 1.05); g.add(hood);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.125 * h / 1.92, 16, 12), face); head.position.set(0, 1.63 * h / 1.92, 0.07); head.scale.set(0.9, 1.15, 0.9); g.add(head);
  for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.CircleGeometry(0.03 * h / 1.92, 12), dark); e.position.set(sx * 0.045 * h / 1.92, 1.66 * h / 1.92, 0.18 * h / 1.92); e.scale.set(1, 1.35, 1); g.add(e); }
  const mouth = new THREE.Mesh(new THREE.CircleGeometry(0.022 * h / 1.92, 12), dark); mouth.position.set(0, 1.56 * h / 1.92, 0.174 * h / 1.92); mouth.scale.set(1, 1.7, 1); g.add(mouth);
  const mats = [robe, face, dark];
  return { g, setOpacity(o: number) { for (const m of mats) { m.opacity = o; m.depthWrite = o > 0.98; } g.visible = o > 0.01; }, mats };
}
function rockingChair(U: HU) {
  const g = new THREE.Group(), pivot = new THREE.Group(); g.add(pivot); g.name = "decal:rocker";
  const wood = propMat(U, "#3b2618"), cushion = propMat(U, "#4a2226");
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.rotation.x = rx; pivot.add(me); return me; };
  for (const sx of [-0.24, 0.24]) {
    const rk = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.022, 6, 24, 0.9), wood); rk.rotation.set(0, Math.PI / 2, Math.PI / 2 + Math.PI - 0.45); rk.position.set(sx, 1.1, 0.05); pivot.add(rk);
    add(new THREE.BoxGeometry(0.04, 0.45, 0.04), wood, sx, 0.25, 0.22); add(new THREE.BoxGeometry(0.04, 1.05, 0.04), wood, sx, 0.52, -0.22, -0.16);
    add(new THREE.BoxGeometry(0.04, 0.04, 0.46), wood, sx, 0.66, 0.02);
  }
  add(new THREE.BoxGeometry(0.52, 0.05, 0.48), wood, 0, 0.45, 0); add(new THREE.BoxGeometry(0.46, 0.05, 0.42), cushion, 0, 0.49, 0.01);
  for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(0.035, 0.6, 0.025), wood, -0.18 + i * 0.09, 0.78, -0.27, -0.16);
  add(new THREE.BoxGeometry(0.52, 0.07, 0.05), wood, 0, 1.08, -0.31, -0.16);
  return { g, pivot, mats: [wood, cushion] };
}
function candleMesh(U: HU, glowLit: THREE.Texture, glowCold: THREE.Texture) {
  const g = new THREE.Group(); g.name = "decal:candle";
  const wax = propMat(U, "#d9d0b8"), brass = propMat(U, "#6a5530"), wick = propMat(U, "#111111");
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.02, 14), brass); dish.position.y = 0.01; g.add(dish);
  const c = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.17, 12), wax); c.position.y = 0.105; g.add(c);
  const w = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.02, 4), wick); w.position.y = 0.2; g.add(w);
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowLit, color: "#ffcf80", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  flame.scale.set(0.07, 0.12, 1); flame.position.y = 0.245; flame.visible = false; g.add(flame);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowLit, color: "#ff9a40", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 }));
  halo.scale.set(0.6, 0.6, 1); halo.position.y = 0.24; halo.visible = false; g.add(halo);
  // unlit: a faint cold glint so it can be found in the dark
  // unlit: a warm pulsing beacon, readable across a dark room (and from the foot of a stair)
  const hint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowCold, color: "#ffd9a0", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
  hint.scale.set(0.9, 0.9, 1); hint.position.y = 0.2; g.add(hint);
  return { g, flame, halo, hint, mats: [wax, brass, wick, flame.material, halo.material, hint.material] };
}

// ───────────────────────── the run-time house ─────────────────────────
export function haunt(R: Room, h: InteriorHandle, A: Anchors, gentle: boolean): void {
  const scene = R.scene;
  const U: HU = { uHK: { value: new THREE.Vector4(0.34, 0, 0, 0) }, uFP: { value: new THREE.Vector3() }, uFD: { value: new THREE.Vector3(0, 0, -1) }, uLP: { value: Array.from({ length: NL }, () => new THREE.Vector4()) }, uLC: { value: Array.from({ length: NL }, () => new THREE.Vector3()) } };
  const trash: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => { trash.push(x); return x; };
  // patch the baked room as soon as its meshes exist (before the host warms the GPU programs)
  const patchAll = () => scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || m.userData.haunted) return; const mt = m.material as THREE.MeshBasicMaterial; if (!(mt as THREE.MeshBasicMaterial).isMeshBasicMaterial || /^decal:(halos|backdrop)/.test(m.name) || m.userData.prop) return; if (mt.customProgramCacheKey() === "gt-interior2") patchBaked(mt, U); m.userData.haunted = true; });
  if (h.ready) h.ready.then(patchAll, () => {}); else patchAll();

  const glowLit = own(glowTex("rgba(255,240,200,1)", "rgba(255,150,50,0.5)")), glowCold = own(glowTex("rgba(200,220,255,0.7)", "rgba(80,110,160,0.18)"));
  const props = new THREE.Group(); props.name = "decal:haunt"; scene.add(props);
  const mark = (o: THREE.Object3D) => o.traverse((c) => { c.userData.prop = true; if ((c as THREE.Mesh).isMesh) { trash.push((c as THREE.Mesh).geometry); const mm = (c as THREE.Mesh).material; trash.push(...(Array.isArray(mm) ? mm : [mm])); } else if ((c as THREE.Sprite).isSprite) trash.push((c as THREE.Sprite).material); });

  // parlour door (hinged at A.door.hinge, closed = in the wall plane along +z, open = swung into the parlour)
  const door = new THREE.Group(); door.position.copy(A.door.hinge); props.add(door);
  { const wood = propMat(U, "#3a2418"), dark = propMat(U, "#24160f"), brass = propMat(U, "#7a6030");
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.05, A.door.h, A.door.w - 0.04), wood); leaf.position.set(0.03, A.door.h / 2, A.door.w / 2); door.add(leaf);
    for (const y of [0.55, 1.55]) for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.75, 0.38), dark); p.position.set(0.03 + s * 0.03, y, A.door.w / 2); door.add(p); }
    const k = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), brass); k.position.set(0.09, 1.0, A.door.w - 0.12); door.add(k); }
  mark(door);
  const OPEN = Math.PI / 2 * 0.92;
  let doorA = OPEN; door.rotation.y = doorA;
  const doorSolid = { k: 0 as const, x0: A.door.hinge.x - 0.12, z0: A.door.hinge.z, x1: A.door.hinge.x + 0.12, z1: A.door.hinge.z + A.door.w, y0: A.door.hinge.y - 1, y1: A.door.hinge.y + A.door.h };
  const solids = (h.space as unknown as { solids: unknown[] }).solids;

  // the figure (hallway, then the cellar jump scare)
  const fig = figureMesh(U); fig.setOpacity(0); props.add(fig.g); mark(fig.g);
  fig.g.position.copy(A.figure); fig.g.rotation.y = Math.atan2(0, 1); // faces +z (down the hall toward the foyer)

  // portraits with moving eyes
  const eyes: { p: THREE.Vector3; n: THREE.Vector3; pupils: THREE.Mesh[]; base: THREE.Vector3[]; aim: THREE.Vector2 }[] = [];
  A.portraits.forEach((pt, i) => {
    const g = new THREE.Group(); g.position.copy(pt.p); g.lookAt(pt.p.clone().add(pt.n)); props.add(g);
    const tex = own(portraitTex(i)), W = 0.62, H = 0.83;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + 0.14, H + 0.14, 0.05), propMat(U, "#4a3416")); frame.position.z = 0.025; g.add(frame);
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(W, H), propMat(U, "#ffffff", { map: tex })); pic.position.z = 0.052; g.add(pic);
    const white = propMat(U, "#8f8a76"), black = propMat(U, "#050403"), pupils: THREE.Mesh[] = [], base: THREE.Vector3[] = [];
    for (const ex of [-0.0452, 0.0452]) { // eye sockets drawn at (82|110, 102) of 192×256
      const cy = (0.5 - 102 / 256) * H;
      const w = new THREE.Mesh(new THREE.CircleGeometry(0.0135, 14), white); w.scale.set(1.25, 0.8, 1); w.position.set(ex, cy, 0.054); g.add(w);
      const p = new THREE.Mesh(new THREE.CircleGeometry(0.0072, 10), black); p.position.set(ex, cy, 0.056); g.add(p); pupils.push(p); base.push(p.position.clone());
    }
    mark(g);
    eyes.push({ p: pt.p.clone(), n: pt.n.clone(), pupils, base, aim: new THREE.Vector2() });
  });

  // rocking chair
  const rk = rockingChair(U); rk.g.position.copy(A.chair.p); rk.g.rotation.y = A.chair.ry; props.add(rk.g); mark(rk.g);
  (h.space as unknown as { circle(x: number, z: number, r: number, y0?: number, y1?: number): void }).circle(A.chair.p.x, A.chair.p.z, 0.42, A.chair.p.y - 1, A.chair.p.y + 1.1);

  // mirror writing (condensation, letter by letter)
  const mc = document.createElement("canvas"); mc.width = 256; mc.height = 320;
  const mg = mc.getContext("2d")!, mtex = own(new THREE.CanvasTexture(mc)); mtex.colorSpace = THREE.SRGBColorSpace;
  const mirrorMesh = new THREE.Mesh(new THREE.PlaneGeometry(A.mirror.w * 0.92, A.mirror.h * 0.92), propMat(U, "#ffffff", { map: mtex, transparent: true, depthWrite: false }));
  mirrorMesh.position.copy(A.mirror.p).addScaledVector(A.mirror.n, 0.012); mirrorMesh.lookAt(mirrorMesh.position.clone().add(A.mirror.n)); props.add(mirrorMesh); mark(mirrorMesh);
  let mirrorT = -1; const MSG = ["GET", "OUT"];
  const drawMirror = (k: number) => {
    mg.clearRect(0, 0, 256, 320); if (k <= 0) { mtex.needsUpdate = true; return; }
    mg.font = "bold 92px Georgia, serif"; mg.textAlign = "center"; mg.textBaseline = "middle"; mg.lineJoin = "round";
    const total = MSG.join("").length; let shown = Math.floor(k * total + 0.001), done = 0;
    MSG.forEach((w, row) => { let x = 128 - mg.measureText(w).width / 2; mg.textAlign = "left";
      for (const ch of w) { if (done >= shown) return; const a = Math.min(1, (k * total - done)); mg.fillStyle = `rgba(225,232,236,${0.78 * a})`; mg.shadowColor = "rgba(220,230,240,0.6)"; mg.shadowBlur = 8;
        mg.save(); mg.translate(x, 120 + row * 110); mg.rotate((done % 3 - 1) * 0.06); mg.fillText(ch, 0, 0); mg.restore(); x += mg.measureText(ch).width; done++; } });
    for (let i = 0; i < 26; i++) { const x = 30 + ((i * 53) % 200), y = 150 + (i % 2) * 110; mg.fillStyle = `rgba(220,230,240,${0.25 * Math.min(1, k * 1.5)})`; mg.fillRect(x, y, 2, 12 + (i % 5) * 9 * k); } // drips of condensation
    mtex.needsUpdate = true;
  };
  drawMirror(0);

  // candles (the objective)
  const candles = A.candles.map((c) => { const m = candleMesh(U, glowLit, glowCold); m.g.position.copy(c.p); props.add(m.g); mark(m.g); return { ...c, m, lit: false }; });

  // dust motes: a box of drifting specks around the player, bright only inside the light cone
  const NM = 700, BOX = 9, mpos = new Float32Array(NM * 3), mseed = new Float32Array(NM);
  for (let i = 0; i < NM; i++) { mpos[i * 3] = Math.random() * BOX; mpos[i * 3 + 1] = Math.random() * BOX * 0.5; mpos[i * 3 + 2] = Math.random() * BOX; mseed[i] = Math.random(); }
  const mgeo = own(new THREE.BufferGeometry()); mgeo.setAttribute("position", new THREE.BufferAttribute(mpos, 3)); mgeo.setAttribute("seed", new THREE.BufferAttribute(mseed, 1));
  const motesMat = own(new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uC: { value: new THREE.Vector3() }, uFP: U.uFP, uFD: U.uFD, uHK: U.uHK, uPx: { value: 300 } },
    vertexShader: `uniform float uT; uniform vec3 uC; uniform vec3 uFP; uniform vec3 uFD; uniform vec4 uHK; uniform float uPx; attribute float seed; varying float vB;
      void main() { vec3 hb = vec3(${(BOX / 2).toFixed(2)}, ${(BOX / 4).toFixed(2)}, ${(BOX / 2).toFixed(2)}); vec3 box = hb * 2.0;
        vec3 q = position + vec3(sin(uT * 0.13 + seed * 40.0) * 0.4, -uT * 0.025 * (0.5 + seed) + sin(uT * 0.21 + seed * 17.0) * 0.15, cos(uT * 0.11 + seed * 23.0) * 0.4);
        vec3 p = mod(q - (uC - hb), box) + (uC - hb);
        vec3 L = p - uFP; float d = length(L); float cone = smoothstep(0.86, 0.97, dot(L / max(d, 1e-3), uFD));
        vB = (cone * uHK.y / (1.0 + 0.25 * d * d) + 0.03 * uHK.x) * (0.5 + seed);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uPx * (0.012 + 0.012 * seed) / -mv.z, 1.0, 6.0); }`,
    fragmentShader: `varying float vB; void main() { vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.1, length(c)); gl_FragColor = vec4(vec3(1.0, 0.9, 0.75) * vB * a, 1.0); }`,
    transparent: false, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const motes = new THREE.Points(mgeo, motesMat); motes.name = "decal:dust"; motes.frustumCulled = false; motes.userData.prop = true; props.add(motes);

  // light for the avatar: a small warm spot that follows the view (the avatar uses lit materials)
  const spot = new THREE.SpotLight("#ffe2b8", 0, 9, 0.5, 0.6, 1.4); spot.name = "haunt:spot"; props.add(spot, spot.target);

  // ── state ──
  const reduced = (() => { try { const s = JSON.parse(localStorage.getItem("gt_cam") ?? "null"); if (s?.reduce === "on") return true; if (s?.reduce === "off") return false; } catch { /* default */ } try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();
  const log: { id: string; t: number }[] = [], fired: Record<string, number> = {};
  let audio: HauntAudio | null = null, active = false, T = 0, lastScare = -1e9;
  const zoneT: Record<string, number> = {};
  let zone = "foyer", prevZone = "";
  const P = new THREE.Vector3(), F = new THREE.Vector3(0, 0, -1), CAM = new THREE.Vector3(), tmp = new THREE.Vector3();
  let cam: THREE.Camera | null = null;
  let blackout = 1, flashK = 1, shakeA = 0; const shakeOff = new THREE.Vector3(); let shaken = false;
  const lights = A.lights.map((l, i) => ({ ...l, c: new THREE.Color(l.color), seed: i * 1.7 + 0.3, dipT: 6 + i * 3.1, dip: 1, dipV: 0, mul: 1 }));
  const candleLights = candles.map((c) => ({ p: c.p.clone().add(new THREE.Vector3(0, 0.3, 0)), c: new THREE.Color("#ff9440"), k: 0, range: 3.4, seed: Math.random() * 10 }));
  let objective: { state: "off" | "on" | "done" | "paid"; why: string | null; t0: number; sess: Promise<WalletSession | null> | null; out: Outcome | null } = { state: "on", why: null, t0: 0, sess: null, out: null };
  let ui: HTMLDivElement | null = null, intro: HTMLDivElement | null = null, prompt: HTMLDivElement | null = null;
  /** The framing card was answered (Start / E / walking off); seconds since the hunt last moved on (lost-player hint). */
  let started = false, wander = 0; let nextC: (typeof candles)[number] | null = null, near: (typeof candles)[number] | null = null;
  const WANDER = 40;
  const exitGlow = A.exit.clone().add(new THREE.Vector3(0, 1.6, -0.6)), exitCol = new THREE.Color("#dfe9ff");
  const doorBeacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowCold, color: "#e8f0ff", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
  doorBeacon.scale.set(2.2, 3.0, 1); doorBeacon.position.copy(A.exit).add(new THREE.Vector3(0, 1.3, 0.35)); doorBeacon.visible = false; props.add(doorBeacon); mark(doorBeacon);
  let creakT = 5, stairAcc = 0; const lastP = new THREE.Vector3(1e9, 0, 0);
  // scare timelines
  const S = {
    slam: { t: -1, solid: false }, figure: { t: -1, gone: false }, eyes: { on: false, t: -1 }, rock: { t: -1, amp: 0, ph: 0, lastSide: 0 },
    blackout: { t: -1, figShown: false }, mirror: { t: -1 },
  };
  const hallDip = { v: 1 };
  const figLight = new THREE.Vector3(), figCol = new THREE.Color("#9fb2d8");

  const fire = (id: string) => { fired[id] = (fired[id] ?? 0) + 1; log.push({ id, t: T }); lastScare = T; };
  const litN = () => candles.filter((c) => c.lit).length;
  // the house builds up with the candle hunt: the first scares come at once, the parlour wakes after the first
  // candle, the cellar's blackout waits for the second (all from level 0 when the hunt is off: Story lock)
  const canScare = (id: string, gap = COOLDOWN) => !fired[id] && T - lastScare >= gap && (objective.state === "off" || litN() >= (LEVEL[id] ?? 0));
  const shake = (a: number) => { if (!reduced && !gentle) shakeA = Math.max(shakeA, a); };
  const dirTo = (p: THREE.Vector3) => tmp.copy(p).sub(CAM).normalize().dot(F);
  const flat = (p: THREE.Vector3) => Math.hypot(p.x - P.x, p.z - P.z);
  /** Facing, on the floor plane, from the player (the third-person camera sits high behind them, pitched down). */
  const face = (p: THREE.Vector3) => { const dx = p.x - P.x, dz = p.z - P.z, l = Math.hypot(dx, dz) || 1, fl = Math.hypot(F.x, F.z) || 1; return (dx * F.x + dz * F.z) / (l * fl); };

  let uiKey = "";
  const subLine = () => objective.state === "on" ? (started && wander > WANDER && nextC ? HINT[nextC.where] ?? "" : `Find them: ${candles.filter((c) => !c.lit).map((c) => WHERE[c.where] ?? c.where).join(", ")}. Walk up and press ${keymap.short("interact")}.`) : objective.state === "done" ? "Follow the light to the front door." : "";
  const showArrow = () => (objective.state === "on" && started && wander > WANDER) || objective.state === "done";
  const setUi = () => {
    if (!ui) return;
    const n = litN(), dots = candles.map((c) => `<i class="hh-c${c.lit ? " lit" : ""}"></i>`).join("");
    const line = objective.state === "off" ? (objective.why ?? "") : objective.state === "on" ? `Candles lit <b>${n}/3</b>` : objective.state === "done" ? "All three burn. <b>GET OUT</b> — the front door" : "You escaped!";
    const sub = subLine(), arrow = showArrow();
    ui.innerHTML = `<div class="hh-k">THE HAUNTED HOUSE${gentle ? " · gentle mode" : ""}</div>${objective.state === "off" ? "" : `<div class="hh-cs">${dots}</div>`}<div class="hh-o">${line}</div>${sub ? `<div class="hh-s">${sub}</div>` : ""}${arrow ? `<div class="hh-a" aria-hidden="true">↑</div>` : ""}`;
    uiKey = `${objective.state}|${n}|${sub}|${arrow}`;
  };
  const mountUi = () => {
    if (ui || typeof document === "undefined") return;
    if (!document.getElementById("gt-haunt-css")) { const st = document.createElement("style"); st.id = "gt-haunt-css"; st.textContent = `#gt-haunt{position:fixed;left:50%;top:76px;transform:translateX(-50%);z-index:30;pointer-events:none;text-align:center;font-family:Georgia,'Times New Roman',serif;color:#d9cfbd;text-shadow:0 1px 3px #000,0 0 14px #000;transition:opacity .8s;max-width:92vw}#gt-haunt .hh-k{font-size:calc(12px * var(--ts, 1));letter-spacing:.32em;opacity:.75}#gt-haunt .hh-o{font-size:calc(19px * var(--ts, 1));margin-top:3px}#gt-haunt .hh-s{font-size:calc(14px * var(--ts, 1));margin-top:3px;opacity:.85;font-style:italic}#gt-haunt .hh-a{font:600 calc(26px * var(--ts, 1))/1 system-ui,sans-serif;color:#ffe2a8;margin:4px auto 0;width:30px;transition:transform .15s linear}#gt-haunt-intro{position:fixed;inset:0;z-index:45;display:grid;place-items:center;background:radial-gradient(ellipse at center,rgba(0,0,0,.45),rgba(0,0,0,.75));font-family:Georgia,'Times New Roman',serif;color:#efe3c8;text-align:center;opacity:0;transition:opacity .5s}#gt-haunt-intro.in{opacity:1}#gt-haunt-intro .c{max-width:min(440px,88vw);padding:26px 28px 22px;border:1px solid rgba(239,227,200,.25);background:rgba(12,9,7,.86);border-radius:6px;box-shadow:0 20px 60px #000}#gt-haunt-intro .k{font-size:calc(12px * var(--ts, 1));letter-spacing:.4em;opacity:.7}#gt-haunt-intro .h{font-size:calc(30px * var(--ts, 1));line-height:1.2;margin:10px 0 8px}#gt-haunt-intro .s{font-size:calc(15px * var(--ts, 1));opacity:.85;line-height:1.45}#gt-haunt-intro .s kbd{font:600 calc(12px * var(--ts, 1)) system-ui,sans-serif;background:#e8d6a8;color:#1a120c;border-radius:3px;padding:1px 6px}#gt-haunt-intro button{margin-top:18px;font:600 calc(16px * var(--ts, 1)) Georgia,serif;padding:10px 26px;border-radius:4px;border:0;background:#e8d6a8;color:#1a120c;cursor:pointer}#gt-haunt-intro button kbd{font:600 calc(12px * var(--ts, 1)) system-ui,sans-serif;background:#1a120c;color:#e8d6a8;border-radius:3px;padding:1px 6px;margin-right:8px}#gt-haunt-prompt{position:fixed;left:50%;bottom:calc(150px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:31;display:none;align-items:center;gap:10px;padding:8px 18px 8px 9px;border-radius:4px;background:rgba(20,14,9,.92);color:#f6e7c4;font:500 calc(16px * var(--ts, 1)) Georgia,serif;border:1px solid rgba(255,200,120,.45);box-shadow:0 0 24px rgba(255,160,60,.35);cursor:pointer;pointer-events:auto}#gt-haunt-prompt.on{display:inline-flex}#gt-haunt-prompt kbd{display:inline-grid;place-items:center;min-width:28px;height:28px;padding:0 7px;font:600 calc(12.5px * var(--ts, 1)) system-ui,sans-serif;border-radius:3px;background:#f6e7c4;color:#1a120c}#gt-haunt .hh-cs{margin-top:5px;display:flex;gap:10px;justify-content:center}#gt-haunt .hh-c{display:block;width:7px;height:16px;border-radius:2px;background:#5a564c;position:relative;box-shadow:0 0 0 1px #000}#gt-haunt .hh-c.lit{background:#e8dcc0}#gt-haunt .hh-c.lit::after{content:'';position:absolute;left:-2px;top:-9px;width:11px;height:9px;border-radius:50% 50% 45% 45%;background:radial-gradient(#fff4c8,#ff9a30 60%,transparent 70%)}#gt-haunt-end{position:fixed;inset:0;display:grid;place-items:center;z-index:40;pointer-events:none;background:radial-gradient(ellipse at center,rgba(20,14,8,.55),rgba(0,0,0,.0) 70%);opacity:0;transition:opacity 1.2s;font-family:Georgia,'Times New Roman',serif;color:#efe3c8;text-align:center;text-shadow:0 2px 6px #000,0 0 24px #000}#gt-haunt-end.in{opacity:1}#gt-haunt-end .k{font-size:calc(13px * var(--ts, 1));letter-spacing:.4em;opacity:.8}#gt-haunt-end .h{font-size:calc(44px * var(--ts, 1));margin:6px 0 4px;letter-spacing:.06em}#gt-haunt-end .s{font-size:calc(17px * var(--ts, 1));opacity:.9}`; document.head.appendChild(st); }
    ui = document.createElement("div"); ui.id = "gt-haunt"; ui.setAttribute("role", "status"); document.body.appendChild(ui);
    const why = featureLocked("activities", "haunted_house");
    if (why) objective = { ...objective, state: "off", why: "Explore freely: the candle hunt opens once the orientation is done." };
    prompt = document.createElement("div"); prompt.id = "gt-haunt-prompt"; prompt.setAttribute("role", "button");
    prompt.addEventListener("click", () => { if (near) lightCandle(near); }); document.body.appendChild(prompt);
    addEventListener("keydown", onKey, true);
    setUi();
    if (objective.state === "on") showIntro();
  };
  /** The framing card: what to do, one tap (or the interact key) to start. Walking off starts it too. */
  const showIntro = () => {
    intro = document.createElement("div"); intro.id = "gt-haunt-intro"; intro.setAttribute("role", "dialog"); intro.setAttribute("aria-label", "The Haunted House");
    intro.innerHTML = `<div class="c"><div class="k">THE HAUNTED HOUSE</div><div class="h">Three candles.<br>Light them all.<br>Then get out.</div><div class="s">One on the landing, one in the parlour, one in the cellar. Walk up to a glowing candle and press ${keymap.kbd("interact")}.${gentle ? "" : " Too scary? The brass plate by the front door switches gentle mode."}</div><button type="button">${keymap.kbd("interact")}Light the first candle</button></div>`;
    intro.querySelector("button")!.addEventListener("click", () => start());
    intro.addEventListener("click", (e) => { if (e.target === intro) start(); });
    document.body.appendChild(intro); requestAnimationFrame(() => intro?.classList.add("in"));
  };
  const start = () => {
    if (started) return; started = true; wander = 0;
    if (intro) { const el = intro; intro = null; el.classList.remove("in"); setTimeout(() => el.remove(), 500); }
    if (objective.state === "on" && !objective.sess) { objective.t0 = T; objective.sess = createWallet().start(ACT).catch(() => null); }
    setUi();
  };
  const onKey = (e: KeyboardEvent) => {
    if (!active || typingOrChord(e) || e.repeat) return;
    const go = keymap.matches("interact", e) || (!!intro && (e.code === "Enter" || e.code === "Space"));
    if (!go) return;
    if (intro) { start(); e.preventDefault(); e.stopPropagation(); return; }
    if (near) { lightCandle(near); e.preventDefault(); e.stopPropagation(); }
  };
  const lightCandle = (c: (typeof candles)[number]) => {
    if (c.lit || (objective.state !== "on" && objective.state !== "done") || !audio) return;
    if (!started) start();
    c.lit = true; c.m.flame.visible = c.m.halo.visible = true; audio.candle(c.p); wander = 0;
    const n = litN();
    if (n === candles.length) { objective.state = "done"; caption("The last candle catches. Somewhere below, a lock clicks open. Get out!", 0, 4500); }
    else caption(`A candle flickers to life (${n}/3)`, 0, 3000);
    setUi();
  };

  // camera capture + (optional) shake: applied just for this scene's draw, restored after
  scene.onBeforeRender = (_r, _s, c) => {
    cam = c;
    if (shakeA > 0.001 && !shaken) { shaken = true; c.position.add(shakeOff); c.updateMatrixWorld(); }
  };
  scene.onAfterRender = (_r, _s, c) => { if (shaken) { shaken = false; c.position.sub(shakeOff); c.updateMatrixWorld(); } };

  const gtPlayer = () => { const g = (window as unknown as { __gt?: { player?: { pos: THREE.Vector3; space: unknown } } }).__gt; return g?.player && g.player.space === h.space ? g.player.pos : null; };
  const flick = (t: number, s: number) => 0.9 + 0.06 * Math.sin(t * 1.3 + s) + 0.03 * Math.sin(t * 2.9 + s * 2.1) + 0.012 * Math.sin(t * 7.1 + s * 3.3);

  /** Out through the front door with all three lit (also if the house is left some other way once all are lit). */
  const escape = () => {
    if (objective.state !== "done") return;
    objective.state = "paid"; setUi(); audio?.escape(); prompt?.classList.remove("on");
    const ms = (T - objective.t0) * 1000, s0 = objective.sess;
    // the finish card: outlives the house (walking out disposes it), fills in the Bux when the wallet answers
    const card = document.createElement("div"); card.id = "gt-haunt-end"; card.setAttribute("role", "status");
    const secs = Math.round(ms / 1000), mm = Math.floor(secs / 60), ss = secs % 60; // round once: 119.6 s is 2:00, not 1:60
    card.innerHTML = `<div><div class="k">THE HAUNTED HOUSE</div><div class="h">You escaped.</div><div class="s">Three candles lit in ${mm}:${String(ss).padStart(2, "0")}<span class="b"></span></div></div>`;
    document.getElementById("gt-haunt-end")?.remove(); document.body.appendChild(card); requestAnimationFrame(() => card.classList.add("in"));
    setTimeout(() => { card.classList.remove("in"); setTimeout(() => card.remove(), 1400); }, 6500);
    caption("[the house lets out a long, tired sigh]", 1800, 3500);
    if (ui) ui.style.opacity = "0"; // the finish card takes over
    void (async () => {
      const s = await s0; if (!s) return;
      const out = await createWallet().finish(ACT, s, { score: Math.round(ms / 1000) } as never, ms).catch(() => null);
      objective.out = out; setUi();
      const bs = card.querySelector(".b"); if (bs) bs.textContent = out && out.payout > 0 ? ` · +${out.payout} Bux${out.full != null && out.payout < out.full ? " (reduced: lots of haunting this hour)" : ""}${out.balance != null ? ` · balance ${out.balance.toLocaleString("en-US")}` : ""}` : out?.rejected === "hourly_cap" ? " · (no Bux: that's enough haunting for this hour)" : "";
      const gt = (window as unknown as { __gt?: { hud?: { setBux?(n: number): void; toast?(t: string, ms?: number): void } } }).__gt;
      if (out?.balance != null) gt?.hud?.setBux?.(out.balance);
    })();
  };

  const tick = (dt: number) => {
    if (!cam) return;
    if (!active) { active = true; audio = new HauntAudio(); audio.gentle = gentle; mountUi(); }
    T += dt;
    // where the player is and where they look
    cam.getWorldPosition(CAM); cam.getWorldDirection(F);
    const pp = gtPlayer(); if (pp) P.copy(pp); else P.copy(CAM).add(new THREE.Vector3(0, -1.62, 0));
    zone = A.zone(P); zoneT[zone] = zone === prevZone ? (zoneT[zone] ?? 0) + dt : 0; prevZone = zone;
    // the player's light: from the head, along the view
    const head = tmp.copy(P).add(new THREE.Vector3(0, 1.55, 0));
    U.uFP.value.copy(head).addScaledVector(F, 0.15); U.uFD.value.copy(F);
    // blackout and flashlight levels (blackout timeline below)
    U.uHK.value.set((objective.state === "done" || objective.state === "paid" ? 0.46 : 0.36) * blackout * (0.94 + 0.06 * Math.sin(T * 0.7)), 1.8 * flashK * blackout, 0, 0);
    spot.position.copy(CAM); spot.target.position.copy(CAM).addScaledVector(F, 4); spot.intensity = 6 * flashK * blackout;
    for (const o of scene.children) { const l = o as THREE.Light; if ((l as THREE.HemisphereLight).isHemisphereLight || (l as THREE.DirectionalLight).isDirectionalLight) l.intensity *= 0.18 * blackout + 0.02; }
    // flickering lights: slow drift + occasional slow dips; the 6 nearest feed the shader
    const all: { p: THREE.Vector3; c: THREE.Color; k: number; range: number }[] = [];
    for (const l of lights) {
      l.dipT -= dt; if (l.dipT <= 0) { l.dipT = (9 + Math.random() * 14) / (1 + 0.6 * litN()); l.dipV = -1; }
      if (l.dipV < 0) { l.dip -= dt / 0.35; if (l.dip <= 0.35) { l.dip = 0.35; l.dipV = 1; } } else if (l.dipV > 0) { l.dip += dt / 0.6; if (l.dip >= 1) { l.dip = 1; l.dipV = 0; } }
      const hall = l.zone === "hall" ? hallDip.v : 1;
      all.push({ p: l.p, c: l.c, k: l.k * flick(T, l.seed) * l.dip * hall * blackout, range: l.range });
    }
    for (let i = 0; i < candles.length; i++) { const c = candles[i], cl = candleLights[i]; cl.k += ((c.lit ? 0.75 : objective.state === "on" ? 0.16 : 0) - cl.k) * Math.min(1, dt * 3); if (cl.k > 0.01) all.push({ p: cl.p, c: cl.c, k: cl.k * (0.92 + 0.08 * Math.sin(T * 9 + cl.seed) * Math.sin(T * 5.3 + cl.seed)) * Math.max(0.25, blackout), range: cl.range });
      const fl = c.m.flame; if (c.lit) { fl.scale.set(0.07, 0.12 * (0.9 + 0.1 * Math.sin(T * 11 + i)), 1); (c.m.halo.material as THREE.SpriteMaterial).opacity = 0.35 + 0.08 * Math.sin(T * 7 + i); }
      const lost = !c.lit && wander > WANDER && nextC === c; (c.m.hint.material as THREE.SpriteMaterial).opacity = c.lit || objective.state === "off" ? 0 : (lost ? 0.85 : 0.55) + (lost ? 0.15 : 0.12) * Math.sin(T * (lost ? 4 : 1.8) + i); c.m.hint.scale.setScalar(lost ? 1.3 : 0.9); }
    // all three lit: the way out glows
    if (objective.state === "done") all.push({ p: exitGlow, c: exitCol, k: 1.4 * (0.85 + 0.15 * Math.sin(T * 2.2)) * Math.max(0.3, blackout), range: 6 });
    doorBeacon.visible = objective.state === "done"; (doorBeacon.material as THREE.SpriteMaterial).opacity = 0.55 + 0.2 * Math.sin(T * 2.2);
    // a cold light on whatever is standing there, so the figure reads as a silhouette
    if (fig.g.visible) all.push({ p: figLight.copy(fig.g.position).add(new THREE.Vector3(0, 2.3, 0)).addScaledVector(new THREE.Vector3(Math.sin(fig.g.rotation.y), 0, Math.cos(fig.g.rotation.y)), 0.5), c: figCol, k: 1.6 * (fig.mats[0].opacity), range: 3.6 });
    all.sort((a, b) => a.p.distanceToSquared(P) - b.p.distanceToSquared(P));
    if (fig.g.visible) { const i = all.findIndex((l) => l.c === figCol); if (i > 0) all.unshift(...all.splice(i, 1)); }
    for (let i = 0; i < NL; i++) { const l = all[i]; if (l) { U.uLP.value[i].set(l.p.x, l.p.y, l.p.z, l.range); U.uLC.value[i].set(l.c.r * l.k, l.c.g * l.k, l.c.b * l.k); } else { U.uLP.value[i].set(0, -999, 0, 0.001); U.uLC.value[i].set(0, 0, 0); } }
    // dust
    motesMat.uniforms.uT.value = T; (motesMat.uniforms.uC.value as THREE.Vector3).copy(P).add(new THREE.Vector3(0, 1.3, 0));
    // eyes: straight ahead until noticed, then they follow (with a little lag)
    for (const e of eyes) {
      let ax = 0, ay = 0;
      if (S.eyes.on) { tmp.copy(CAM).sub(e.p); const n = e.n, side = new THREE.Vector3(-n.z, 0, n.x); const fw = tmp.dot(n); if (fw > 0.05) { ax = THREE.MathUtils.clamp(tmp.dot(side) / Math.max(0.8, fw), -1, 1); ay = THREE.MathUtils.clamp((CAM.y - e.p.y) / Math.max(1.2, fw), -1, 1); } }
      e.aim.x += (ax - e.aim.x) * Math.min(1, dt * 2.2); e.aim.y += (ay - e.aim.y) * Math.min(1, dt * 2.2);
      // local frame of the portrait group: +x is to the viewer's right when facing it
      e.pupils.forEach((p, k) => { p.position.set(e.base[k].x - e.aim.x * 0.0075, e.base[k].y + e.aim.y * 0.004, e.base[k].z); });
    }
    if (!audio) return;
    audio.depth += ((({ foyer: 0.12, landing: 0.3, hall: 0.3 + 0.35 * THREE.MathUtils.clamp(-P.z / 11, 0, 1), parlour: 0.45, stairs: 0.75, cellar: 1 } as Record<string, number>)[zone] ?? 0.2) - audio.depth) * Math.min(1, dt * 0.5);
    audio.fear = Math.max(audio.fear, objective.state === "done" ? 0.55 : 0.14 * litN()); // dread grows with every candle
    audio.update(dt, CAM, F);
    // ambient creaks (not scares): the house settling somewhere near, and every few steps on a stair
    if ((creakT -= dt) <= 0) { creakT = 6 + Math.random() * 10; const a = Math.random() * Math.PI * 2; audio.creak({ x: P.x + Math.cos(a) * 4, y: P.y + 2.2, z: P.z + Math.sin(a) * 4 }, 0.25 + Math.random() * 0.2); }
    if (lastP.x < 1e8 && A.stairs.some((f) => f(P))) { stairAcc += P.distanceTo(lastP); if (stairAcc > 0.9) { stairAcc = 0; if (Math.random() < 0.7) audio.creak({ x: P.x, y: P.y, z: P.z }, 0.5, 0.8); } }
    lastP.copy(P);

    // ── objective ──
    if (objective.state === "on" || objective.state === "done") {
      if (!started && intro && flat(A.exit) > 3.4) start(); // walked off without answering the card
      if (started) wander += dt;
      // the candle in reach (and roughly in front of you): the light prompt
      near = null; let bd = 1e9;
      for (const c of candles) { const d = flat(c.p); if (!c.lit && d < 1.7 && Math.abs(c.p.y - P.y) < 1.9 && d < bd && (d < 0.9 || face(c.p) > -0.2)) { bd = d; near = c; } }
      if (prompt) { const want = near ? `${keymap.kbd("interact")}<span>Light the candle</span>` : ""; if (prompt.innerHTML !== want) prompt.innerHTML = want; prompt.classList.toggle("on", !!near && !intro); }
      // the nearest unlit candle (lost-player hint), and the arrow toward it / the door
      nextC = null; let nd = 1e9; for (const c of candles) if (!c.lit) { const d = c.p.distanceTo(P) + Math.abs(c.p.y - P.y) * 2; if (d < nd) { nd = d; nextC = c; } }
      if (ui) {
        if (`${objective.state}|${litN()}|${subLine()}|${showArrow()}` !== uiKey) setUi();
        const a = ui.querySelector<HTMLElement>(".hh-a"), tgt = objective.state === "done" ? A.exit : nextC?.p;
        if (a && tgt) { const dx = tgt.x - P.x, dz = tgt.z - P.z, fl = Math.hypot(F.x, F.z) || 1, fx = F.x / fl, fz = F.z / fl; a.style.transform = `rotate(${Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz)}rad)`; }
      }
      if (objective.state === "done" && Math.hypot(A.exit.x - P.x, A.exit.z - P.z) < 1.5 && Math.abs(P.y - A.exit.y) < 1) escape();
    }

    // ── the scares ──
    const inParlour = zone === "parlour";
    // slam: well inside the parlour, the door behind you
    if (inParlour && canScare("slam") && (zoneT.parlour ?? 0) > 1.2 && P.x > A.door.hinge.x + 1.6 && face(tmp.copy(A.door.hinge).add(new THREE.Vector3(0, 1, A.door.w / 2))) < -0.3) { fire("slam"); S.slam.t = 0; }
    if (S.slam.t >= 0) {
      const t = (S.slam.t += dt);
      if (t < 0.22) doorA = OPEN * (1 - (t / 0.22) ** 2);
      else if (t < 4.2) { if (doorA !== 0) { doorA = 0; audio.slam({ x: A.door.hinge.x, y: 1.2, z: A.door.hinge.z + A.door.w / 2 }); caption("[a door slams shut]", 0, 3000); shake(0.06); if (!S.slam.solid) { solids.push(doorSolid); S.slam.solid = true; } } }
      else if (t < 7.2) { if (t - dt < 4.2) audio.doorCreak({ x: A.door.hinge.x, y: 1.2, z: A.door.hinge.z + A.door.w / 2 }); const u = (t - 4.2) / 3; doorA = OPEN * (1 - (1 - u) ** 2); if (doorA > 0.5 && S.slam.solid) { solids.splice(solids.indexOf(doorSolid), 1); S.slam.solid = false; } }
      else { doorA = OPEN; S.slam.t = -1; }
      door.rotation.y = doorA;
    }
    // the figure at the end of the hall
    if (zone === "hall" && canScare("figure") && P.z > A.figure.z + 5.2 && flat(A.figure) > 5.2 && face(A.figure) > 0.96) { fire("figure"); S.figure.t = 0; fig.g.position.copy(A.figure); fig.g.rotation.y = 0; }
    if (S.figure.t >= 0) {
      const t = (S.figure.t += dt);
      if (!S.figure.gone) {
        fig.setOpacity(Math.min(1, t / 0.6));
        if (flat(A.figure) < 4.3 || t > 2.8) { S.figure.gone = true; S.figure.t = 0; }
      } else {
        // lights dip (0.3 s down), the figure is gone at the dark point, back up over 0.8 s
        if (t < 0.3) hallDip.v = 1 - t / 0.3 * 0.92; else if (t < 1.1) { if (fig.g.visible) { fig.setOpacity(0); audio.whisper(tmp.copy(CAM).addScaledVector(F, -1.1)); caption("[a whisper, right behind you]", 0, 3000); } hallDip.v = 0.08 + (t - 0.3) / 0.8 * 0.92; }
        else { hallDip.v = 1; S.figure.t = -1; }
      }
    }
    // portrait eyes: you notice them move
    if (!S.eyes.on && canScare("eyes")) for (const e of eyes) { const d = CAM.distanceTo(e.p); if (d < 3.2 && dirTo(e.p) > 0.85 && tmp.copy(CAM).sub(e.p).dot(e.n) > 0.4) { fire("eyes"); S.eyes.on = true; audio.creak({ x: e.p.x, y: e.p.y, z: e.p.z }, 0.3, 1.6); audio.fear += 0.3; break; } }
    // the piano, while your back is turned
    if (inParlour && canScare("piano") && (zoneT.parlour ?? 0) > 2.5 && flat(A.piano) > 2.2 && face(A.piano) < 0) { fire("piano"); audio.piano(A.piano); caption("[the piano plays a few notes by itself]", 300, 4500); }
    // a whisper behind you in the hallway / on the cellar stair
    if ((zone === "hall" || zone === "stairs") && canScare("whisper") && (zoneT[zone] ?? 0) > 3.5) { fire("whisper"); audio.whisper(tmp.copy(CAM).addScaledVector(F, -1.2).add(new THREE.Vector3(0.4, 0, 0))); caption("[someone whispers behind you]", 0, 3000); }
    // the rocking chair starts when you look at it
    if (inParlour && canScare("rock") && flat(A.chair.p) > 1.8 && flat(A.chair.p) < 6.5 && face(A.chair.p) > 0.93) { fire("rock"); S.rock.t = 0; S.rock.amp = 0.2; caption("[a chair creaks, rocking]", 0, 3000); }
    if (S.rock.t >= 0) {
      const t = (S.rock.t += dt); S.rock.amp = 0.2 * Math.exp(-t / 9); const a = S.rock.amp * Math.sin(t * 2.4);
      rk.pivot.rotation.x = a; const side = Math.sign(Math.cos(t * 2.4)); if (side !== S.rock.lastSide) { S.rock.lastSide = side; if (S.rock.amp > 0.03) audio.rock(A.chair.p, S.rock.amp / 0.2); }
      if (t > 30) { S.rock.t = -1; rk.pivot.rotation.x = 0; }
    }
    // writing on the mirror
    if (inParlour && canScare("mirror") && flat(A.mirror.p) < 2.6 && face(A.mirror.p) > 0.8) { fire("mirror"); S.mirror.t = 0; audio.whisper(A.mirror.p, 0.3); caption("[letters squeak across the glass]", 0, 3000); }
    if (S.mirror.t >= 0) { S.mirror.t += dt; drawMirror(Math.min(1, S.mirror.t / 3.2)); if (S.mirror.t > 3.3) S.mirror.t = -2; }
    // cellar: the lights die, then come back with something right in front of you
    if (zone === "cellar" && canScare("blackout", BLACKOUT_GAP) && P.x > 8.6) { fire("blackout"); S.blackout.t = 0; audio.hush(gentle ? 2.2 : 3.4); caption("[the lights die]", 0, 2500); }
    if (S.blackout.t >= 0) {
      const t = (S.blackout.t += dt), dark = gentle ? 2.2 : 3.2;
      if (t < 0.9) { blackout = 1 - t / 0.9; flashK = 1 - Math.min(1, t / 0.6); }
      else if (t < dark) { blackout = 0; flashK = 0; audio.fear = Math.max(audio.fear, 0.9); }
      else if (t < dark + 0.6) {
        if (!S.blackout.figShown) { S.blackout.figShown = true; audio.sting(); caption(gentle ? "[a sharp chord]" : "[a shriek of strings]", 0, 2500); shake(0.12);
          if (!gentle) { { const fw = new THREE.Vector3(F.x, 0, F.z).normalize(); fig.g.position.copy(P).addScaledVector(fw, 1.5).add(new THREE.Vector3(-fw.z, 0, fw.x).multiplyScalar(0.75)); } /* a little to the side: not hidden behind the avatar */ fig.g.position.y = P.y; fig.g.rotation.y = Math.atan2(P.x - fig.g.position.x, P.z - fig.g.position.z); fig.setOpacity(1); } }
        const u = (t - dark) / 0.6; blackout = u; flashK = u;
      } else if (t < dark + 2.4) { blackout = 1; flashK = 1; if (!gentle) fig.setOpacity(Math.max(0, 1 - (t - dark - 1.0) / 1.2)); }
      else { blackout = 1; flashK = 1; fig.setOpacity(0); S.blackout.t = -1; }
    }
    // shake: a short decaying jitter (never with reduced motion / gentle mode)
    if (shakeA > 0.001) { shakeA *= Math.exp(-dt * 7); shakeOff.set(Math.sin(T * 37) * shakeA, Math.sin(T * 41 + 1) * shakeA * 0.6, Math.cos(T * 33) * shakeA); } else shakeOff.set(0, 0, 0);
  };
  R.tick.push((dt) => { try { tick(dt); } catch (e) { console.warn("haunt", e); } });

  // QA handle
  const api = {
    log, fired, cooldown: COOLDOWN, level: LEVEL, gentle, reduced,
    zone: () => zone, time: () => T, active: () => active, started: () => started, intro: () => !!intro, prompt: () => (prompt?.classList.contains("on") ? prompt.textContent : null), wander: () => wander,
    candles: () => candles.map((c) => ({ x: c.p.x, y: c.p.y, z: c.p.z, where: c.where, lit: c.lit })),
    objective: () => ({ state: objective.state, why: objective.why, payout: objective.out?.payout ?? null, rejected: objective.out?.rejected ?? null }),
    anchors: () => ({ door: A.door.hinge.toArray(), figure: A.figure.toArray(), portraits: A.portraits.map((p) => ({ p: p.p.toArray(), n: p.n.toArray() })), piano: A.piano.toArray(), chair: A.chair.p.toArray(), mirror: { p: A.mirror.p.toArray(), n: A.mirror.n.toArray() }, exit: A.exit.toArray() }),
    state: () => ({ door: doorA, figure: fig.g.visible, eyes: S.eyes.on, rock: rk.pivot.rotation.x, mirror: S.mirror.t, blackout, flash: flashK, light: U.uHK.value.x }),
    audio: () => audio?.played ?? {},
    view: () => ({ p: P.toArray().map((v) => +v.toFixed(2)), cam: CAM.toArray().map((v) => +v.toFixed(2)), fwd: F.toArray().map((v) => +v.toFixed(2)), lit: litN(), since: +(T - lastScare).toFixed(1) }),
  };
  (window as unknown as { __haunt?: typeof api }).__haunt = api;
  const dsp = h.dispose.bind(h);
  h.dispose = () => {
    if (objective.state === "done") escape(); // all three lit and out some other way: still counts
    removeEventListener("keydown", onKey, true); intro?.remove(); intro = null; prompt?.remove(); prompt = null;
    audio?.dispose(); audio = null; ui?.remove(); ui = null;
    if (S.slam.solid) solids.splice(solids.indexOf(doorSolid), 1);
    if ((window as unknown as { __haunt?: unknown }).__haunt === api) delete (window as unknown as { __haunt?: unknown }).__haunt;
    scene.onBeforeRender = () => {}; scene.onAfterRender = () => {};
    for (const t of trash) t.dispose();
    dsp();
  };
}
