/** Room = builder + space + scene + materials + text atlas + lighting recipe → InteriorHandle. */
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import type { WorldLook } from "../../world/types";
import { Builder, type BakeOpts, type MatDef, type RGB, type V3, hex, mul, rng } from "./builder";
import { RoomSpace } from "./space";
import { makeTexture, photoTile } from "./tex";
import type { Exit, Hotspot, InteriorHandle } from "../index";
import { addClutter, addPeople, type Seat, type Surface } from "./life";
import { curMood, feelLife, kelvinRGB, targetIrr, type Mood } from "./mood";

interface MatSpec { tex?: string; uv?: number; occ?: boolean; sheen?: number; p?: THREE.MeshBasicMaterialParameters }
const DS = THREE.DoubleSide;
const MATS: Record<string, MatSpec> = {
  flat: {},
  flatDS: { p: { side: DS }, occ: false },
  decal: { p: { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }, occ: false },
  polish: { sheen: 0.14 },
  ice: { sheen: 0.4 },
  planks: { tex: "planks", uv: 2.4, sheen: 0.05 },
  chevron: { tex: "chevron", uv: 1.6, sheen: 0.07 },
  grain: { tex: "grain", uv: 1.2 },
  llenroc: { tex: "llenroc", uv: 3.2 },
  sandstone: { tex: "sandstone", uv: 3.2 },
  limestone: { tex: "limestone", uv: 3.2 },
  brick: { tex: "brick", uv: 1.6 },
  cmu: { tex: "cmu", uv: 1.6 },
  terrazzo: { tex: "terrazzo", uv: 1.2, sheen: 0.1 },
  tile: { tex: "tile", uv: 1.2 },
  tileBig: { tex: "tile", uv: 4.8, sheen: 0.08 },
  weave: { tex: "weave", uv: 0.8 },
  concrete: { tex: "concrete", uv: 4 },
  books: { tex: "books", uv: 1, occ: false },
  leaded: { tex: "leaded", uv: 0.6, occ: false },
  lace: { tex: "lace", uv: 1, occ: false, p: { alphaTest: 0.5, side: DS } },
  glass: { occ: false, p: { transparent: true, opacity: 0.2, depthWrite: false, side: DS } },
  water: { occ: false, sheen: 0.55, p: { transparent: true, opacity: 0.62, depthWrite: false } },
  text: { uv: 1, occ: false },
  marble: { tex: "marble", uv: 2.4, sheen: 0.16 },
  acoustic: { tex: "acoustic", uv: 2.4 },
  boardform: { tex: "boardform", uv: 2.4 },
  carpet: { tex: "carpet", uv: 2 },
  turf: { tex: "turf", uv: 9 },
  slats: { tex: "slats", uv: 1.2 },
  glazed: { tex: "glazed", uv: 1.6, sheen: 0.12 },
  flags: { tex: "flags", uv: 2.4, sheen: 0.04 },
  checker: { tex: "checker", uv: 1.2, sheen: 0.12 },
  encaustic: { tex: "encaustic", uv: 0.8, sheen: 0.06 },
  glassblock: { tex: "glassblock", uv: 1.6, occ: false },
  inlay: { tex: "glassblock", uv: 0.8, occ: false, p: { polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 } },
  // White Hall style (kit/stonerow.ts): raised-panel oak wainscot (explicit UVs, one bay per tile), beadboard, slate
  oakpanel: { tex: "oakpanel", uv: 1, sheen: 0.09 },
  beadboard: { tex: "beadboard", uv: 0.6, sheen: 0.07 },
  slate: { tex: "slate", uv: 2.4, sheen: 0.12 },
  slateDiag: { tex: "slateDiag", uv: 2.4, sheen: 0.12 },
};

/** Per-room volume-AO uniforms (see Builder.aoVolume): occupancy 3D texture + its world box. */
export interface AOU { uOcc: { value: THREE.Data3DTexture | null }; uOccMin: { value: THREE.Vector3 }; uOccInv: { value: THREE.Vector3 }; uOccCell: { value: number }; uAOk: { value: number } }

function patch(m: THREE.MeshBasicMaterial, uNight: { value: number }, sheen: number, ao: AOU | null) {
  if (sheen) m.defines = { ...(m.defines ?? {}), GT_SHEEN: "" };
  if (ao) m.defines = { ...(m.defines ?? {}), GT_VAO: "" };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = uNight; sh.uniforms.uSheen = { value: sheen };
    if (ao) Object.assign(sh.uniforms, ao);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 colorN;\nattribute float aoMask;\nuniform float uNight;\nvarying vec3 vGtN; varying vec3 vGtP; varying float vGtM;")
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = mix(color.rgb, colorN, uNight);")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvGtP = (modelMatrix * vec4(transformed, 1.0)).xyz; vGtN = normalize(mat3(modelMatrix) * normal); vGtM = aoMask;");
    // Volume AO: multi-scale occupancy taps along the normal (mip levels of the bake's voxel grid) — crisp contact
    // and corner darkening per pixel, independent of the vertex-lighting tessellation.
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vGtN; varying vec3 vGtP; varying float vGtM;
#ifdef GT_SHEEN
uniform float uSheen;
#endif
#ifdef GT_VAO
precision highp sampler3D;
uniform sampler3D uOcc; uniform vec3 uOccMin; uniform vec3 uOccInv; uniform float uOccCell; uniform float uAOk;
float gtOcc(vec3 p, float l) { return textureLod(uOcc, (p - uOccMin) * uOccInv, l).r; }
#endif`)
      .replace("#include <opaque_fragment>", `#ifdef GT_SHEEN
{ float fr = pow(1.0 - abs(dot(normalize(vGtN), normalize(cameraPosition - vGtP))), 3.0); outgoingLight += uSheen * fr * (vColor.rgb * 0.9 + 0.04); }
#endif
#ifdef GT_VAO
if (vGtM > 0.5) {
  vec3 n = normalize(vGtN); if (!gl_FrontFacing) n = -n;
  float c = uOccCell, o = 0.0;
  o += max(0.0, gtOcc(vGtP + n * (1.45 * c), 0.0) - 0.03) * 0.9;
  o += max(0.0, gtOcc(vGtP + n * (2.9 * c), 1.0) - 0.03) * 0.75;
  o += max(0.0, gtOcc(vGtP + n * (5.8 * c), 2.0) - 0.03) * 0.6;
  o += max(0.0, gtOcc(vGtP + n * (11.6 * c), 3.0) - 0.03) * 0.45;
  outgoingLight *= clamp(1.0 - o * uAOk, 0.3, 1.0);
}
#endif
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "gt-interior2";
}

export interface Label { u0: number; v0: number; u1: number; v1: number; aspect: number }
export interface LabelStyle { font?: "serif" | "sans"; px?: number; ink?: string; bg?: string; pad?: number; bold?: boolean; border?: string; align?: "center" | "left"; minW?: number; gap?: number }

export interface RoomOpts {
  id: string; title: string; crumbs: string[];
  quality: "high" | "low";
  bg?: number | string;
  fog?: [number | string, number, number];
  ambDay?: RGB; ambNight?: RGB;
  aoDist?: number; ao?: number; bounce?: number; tess?: number; cell?: number;
  /** Generic students in the room's seats / open floor (default true; personal rooms turn it off). */
  people?: boolean;
  /** "seated": everyone sits (pews, auditoria) — no standing pairs, every figure the budget allows goes to a seat. */
  crowd?: "seated";
  /** Standing pairs to place (overrides the floor-area rule; small rooms otherwise get none). */
  pairs?: number;
  /** Strength of the per-pixel volume AO (0 = off). */
  vao?: number;
  /** Recommended renderer.toneMappingExposure (ACES). */
  exposure?: number;
  floorY?: number;
}

/** Global vertex-lighting coarseness (interiors/index.ts raises it to rebuild a room that went over budget). */
let TESS_K = 1;
/** Set by interiors/index.ts around a room build: finish() bakes in the worker (handle.ready resolves when lit). */
export const ASYNC_BAKE = { on: false };
export function setTessK(k: number) { TESS_K = k; }

interface SunWin { c: V3; n: V3; w: number; h: number; ax: V3 }

export class Room {
  b = new Builder();
  space = new RoomSpace();
  scene = new THREE.Scene();
  uNight = { value: 0 };
  exits: Exit[] = [];
  hotspots: Hotspot[] = [];
  facts: { heading: string; body: string }[] = [];
  /** Per-frame callbacks (dt seconds, look, smoothed night). */
  tick: ((dt: number, look: WorldLook, night: number) => void)[] = [];
  /** Extra disposables (dynamic meshes add their geometry/material here). */
  trash: { dispose(): void }[] = [];
  private mats = new Map<string, MatDef>();
  private tex = new Map<string, THREE.Texture>();
  private atlas: HTMLCanvasElement | null = null;
  private ag!: CanvasRenderingContext2D;
  private ax = 4; private ay = 4; private arow = 0;
  private suns: SunWin[] = [];
  private night = -1;
  /** Seats and table tops registered by the furniture kit (for people and clutter), lamp halos. */
  seats: Seat[] = [];
  surfaces: Surface[] = [];
  halos: { p: V3; c: RGB; s: number }[] = [];
  /** Volume-AO uniforms shared by every material of this room (texture set by finish()). */
  aoU: AOU = { uOcc: { value: null }, uOccMin: { value: new THREE.Vector3() }, uOccInv: { value: new THREE.Vector3() }, uOccCell: { value: 0.25 }, uAOk: { value: 1.5 } };

  /** Photo-grounded mood of this room (kit/mood.ts), captured when the room is created. */
  mood: Mood | null = curMood();
  constructor(public o: RoomOpts) {
    if (o.quality === "low") this.b.tess = (o.tess ?? 0.6) * 1.6; else this.b.tess = o.tess ?? 0.6;
    this.b.tessK = TESS_K;
  }

  texture(name: string): THREE.Texture {
    let t = this.tex.get(name);
    if (!t) { t = makeTexture(name, this.o.quality === "low" ? 4 : 8); this.tex.set(name, t); }
    return t;
  }

  /** Material by kit name (see MATS). */
  mat(name: keyof typeof MATS | string): MatDef {
    let d = this.mats.get(name);
    if (d) return d;
    const s = MATS[name]; if (!s) throw new Error("unknown interior material " + name);
    d = {
      key: name, uv: s.tex || name === "text" ? (s.tex ? photoTile(s.tex) : undefined) ?? s.uv ?? 1 : 0, occlude: s.occ ?? true,
      make: (uNight) => {
        const m = new THREE.MeshBasicMaterial({ vertexColors: true, ...(s.p ?? {}) });
        if (s.tex) m.map = this.texture(s.tex);
        if (name === "text") { const t = new THREE.CanvasTexture(this.atlas!); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; this.tex.set("__atlas", t); m.map = t; }
        patch(m, uNight, s.sheen ?? 0, this.aoU.uOcc.value && (s.occ ?? true) && !m.transparent ? this.aoU : null);
        return m;
      },
    };
    this.mats.set(name, d);
    return d;
  }
  get flat() { return this.mat("flat"); }

  /** Draw text into the room's atlas; returns its UV rectangle. Lines may carry a relative size: ["McGraw Tower", 1.4]. */
  label(lines: string | (string | [string, number])[], st: LabelStyle = {}): Label {
    this.ensureAtlas();
    const g = this.ag, px = st.px ?? 44, pad = st.pad ?? px * 0.6, fam = st.font === "sans" ? "Helvetica, Arial, sans-serif" : "Georgia, 'Times New Roman', serif";
    const L = (typeof lines === "string" ? [lines] : lines).map((l) => (typeof l === "string" ? { t: l, s: 1 } : { t: l[0], s: l[1] }));
    const font = (s: number) => `${st.bold ? "bold " : ""}${Math.round(px * s)}px ${fam}`;
    let w = st.minW ?? 0, h = pad * 2;
    for (const l of L) { g.font = font(l.s); w = Math.max(w, g.measureText(l.t).width + pad * 2); h += px * l.s * (1 + (st.gap ?? 0.35)); }
    h -= px * (st.gap ?? 0.35) * 0.6; w = Math.ceil(w); h = Math.ceil(h);
    const [x, y] = this.alloc(w, h);
    g.fillStyle = st.bg ?? "#efe8d8"; g.fillRect(x - 2, y - 2, w + 4, h + 4);
    if (st.border) { g.strokeStyle = st.border; g.lineWidth = Math.max(2, px * 0.07); g.strokeRect(x + px * 0.18, y + px * 0.18, w - px * 0.36, h - px * 0.36); }
    g.fillStyle = st.ink ?? "#2a241c"; g.textBaseline = "top"; g.textAlign = st.align === "left" ? "left" : "center";
    let cy = y + pad;
    for (const l of L) { g.font = font(l.s); g.fillText(l.t, st.align === "left" ? x + pad : x + w / 2, cy + px * l.s * 0.08); cy += px * l.s * (1 + (st.gap ?? 0.35)); }
    return { u0: x / 2048, v0: 1 - (y + h) / 2048, u1: (x + w) / 2048, v1: 1 - y / 2048, aspect: w / h };
  }

  private ensureAtlas() {
    if (!this.atlas) { this.atlas = document.createElement("canvas"); this.atlas.width = this.atlas.height = 2048; this.ag = this.atlas.getContext("2d")!; this.ag.fillStyle = "#777"; this.ag.fillRect(0, 0, 2048, 2048); }
  }
  private alloc(w: number, h: number): [number, number] {
    if (this.ax + w + 4 > 2048) { this.ax = 4; this.ay += this.arow + 6; this.arow = 0; }
    if (this.ay + h > 2044) { this.ax = 4; this.ay = 4; this.arow = 0; } // atlas full: overwrite (never expected)
    const x = this.ax, y = this.ay; this.ax += w + 6; this.arow = Math.max(this.arow, h);
    return [x, y];
  }

  /**
   * Paint an original, procedural picture into the atlas (never a reproduction of a real artwork).
   * kind: landscape | abstract | field (colour-field) | portrait | still | lake (wide view of a lake between hills) | relief (plaster)
   */
  art(seed: number, aspect = 1.3, kind?: string, px = 170): Label {
    this.ensureAtlas();
    const r = rng(seed * 7919 + 13), kinds = ["landscape", "abstract", "field", "portrait", "still", "landscape"], k = kind ?? kinds[(r() * kinds.length) | 0];
    const h = px, w = Math.round(px * aspect), [x, y] = this.alloc(w, h), g = this.ag;
    const hsl = (hh: number, ss: number, ll: number) => `hsl(${hh | 0},${ss | 0}%,${ll | 0}%)`;
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    if (k === "landscape" || k === "lake") {
      const hue = 190 + r() * 40, warm = r() < 0.4, sky = g.createLinearGradient(0, y, 0, y + h * 0.6);
      sky.addColorStop(0, hsl(hue, 35, 62)); sky.addColorStop(1, warm ? hsl(35, 55, 80) : hsl(hue, 25, 82)); g.fillStyle = sky; g.fillRect(x, y, w, h);
      const horizon = y + h * (k === "lake" ? 0.5 : 0.45 + r() * 0.15);
      for (let l = 0; l < 3; l++) { g.fillStyle = hsl(95 + r() * 40 - l * 10, 22 + l * 6, 58 - l * 13); g.beginPath(); g.moveTo(x, y + h);
        let yy = horizon + l * h * 0.08 - r() * h * 0.08; g.lineTo(x, yy); for (let i = 0; i <= 12; i++) { yy += (r() - 0.5) * h * 0.05; g.lineTo(x + (w * i) / 12, yy); } g.lineTo(x + w, y + h); g.fill();
        if (k === "lake" && l === 0) { g.fillStyle = hsl(hue, 30, 55); g.fillRect(x + w * 0.08, horizon + h * 0.06, w * 0.84, h * 0.07); } }
      if (k !== "lake") for (let i = 0; i < 5; i++) { const tx = x + r() * w, ty = horizon + h * (0.15 + r() * 0.2); g.fillStyle = hsl(110, 25, 26 + r() * 10); g.beginPath(); g.ellipse(tx, ty, w * 0.03, h * 0.1, 0, 0, 6.3); g.fill(); }
    } else if (k === "field") {
      const hue = r() * 360; g.fillStyle = hsl(hue, 45, 40); g.fillRect(x, y, w, h);
      for (let i = 0; i < 2; i++) { g.fillStyle = hsl(hue + 20 + r() * 60, 55, 45 + r() * 25); g.globalAlpha = 0.9; g.fillRect(x + w * 0.08, y + h * (0.08 + i * 0.47), w * 0.84, h * 0.38); }
      g.globalAlpha = 1;
    } else if (k === "abstract") {
      g.fillStyle = hsl(40, 25, 90); g.fillRect(x, y, w, h);
      for (let i = 0; i < 7; i++) { g.fillStyle = ["#b5332e", "#1f4e8c", "#e2b63a", "#2b2b2b", "#d8d2c4", "#3f7d5a"][(r() * 6) | 0]; const rw = w * (0.1 + r() * 0.4), rh = h * (0.1 + r() * 0.4); g.fillRect(x + r() * (w - rw), y + r() * (h - rh), rw, rh); }
      g.strokeStyle = "#1d1d1d"; g.lineWidth = 3; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(x + r() * w, y); g.lineTo(x + r() * w, y + h); g.stroke(); }
    } else if (k === "portrait") {
      const bg = g.createRadialGradient(x + w / 2, y + h * 0.4, 5, x + w / 2, y + h / 2, h * 0.8); bg.addColorStop(0, hsl(30, 25, 30)); bg.addColorStop(1, hsl(25, 30, 10)); g.fillStyle = bg; g.fillRect(x, y, w, h);
      g.fillStyle = hsl(15, 20, 14); g.beginPath(); g.ellipse(x + w / 2, y + h * 1.02, w * 0.36, h * 0.42, 0, 0, 6.3); g.fill();
      g.fillStyle = hsl(25, 35, 62); g.beginPath(); g.ellipse(x + w / 2, y + h * 0.42, w * 0.13, h * 0.17, 0, 0, 6.3); g.fill();
      g.fillStyle = hsl(30, 25, 22 + r() * 30); g.beginPath(); g.ellipse(x + w / 2, y + h * 0.31, w * 0.15, h * 0.09, 0, 3.14, 6.3); g.fill();
      g.fillStyle = "#e9e2d4"; g.fillRect(x + w * 0.44, y + h * 0.6, w * 0.12, h * 0.06);
    } else if (k === "relief") {
      g.fillStyle = "#e4ddcf"; g.fillRect(x, y, w, h);
      for (let i = 0; i < 4; i++) { const cx = x + w * (0.15 + i * 0.23); g.fillStyle = "#cfc6b4"; g.beginPath(); g.ellipse(cx, y + h * 0.35, w * 0.05, h * 0.09, 0, 0, 6.3); g.fill(); g.fillRect(cx - w * 0.05, y + h * 0.45, w * 0.1, h * 0.42); }
    } else { // still life
      g.fillStyle = hsl(30, 20, 18); g.fillRect(x, y, w, h); g.fillStyle = hsl(30, 25, 30); g.fillRect(x, y + h * 0.65, w, h * 0.35);
      for (let i = 0; i < 4; i++) { g.fillStyle = hsl([10, 40, 90, 0][i] + r() * 20, 55, 45 + r() * 15); g.beginPath(); g.ellipse(x + w * (0.25 + i * 0.17), y + h * (0.6 - (i === 1 ? 0.15 : 0)), w * 0.07, h * (i === 1 ? 0.22 : 0.09), 0, 0, 6.3); g.fill(); }
    }
    // subtle canvas texture / varnish
    g.globalAlpha = 0.06; for (let i = 0; i < w; i += 3) { g.fillStyle = i % 6 ? "#000" : "#fff"; g.fillRect(x + i, y, 1, h); } g.globalAlpha = 1;
    g.restore();
    return { u0: x / 2048, v0: 1 - (y + h) / 2048, u1: (x + w) / 2048, v1: 1 - y / 2048, aspect: w / h };
  }

  /** Place a label as an upright panel centred at local (x,y,z), facing +z of the current builder frame. */
  sign(lb: Label, x: number, y: number, z: number, height: number, glow?: [RGB, RGB]) {
    const b = this.b, w = height * lb.aspect, t = b.tint, e = [b.emitDay, b.emitNight, b.emitKeep] as const;
    b.tint = [1, 1, 1]; if (glow) b.glow(glow[0], glow[1]);
    b.quad(this.mat("text"), [x - w / 2, y - height / 2, z], [x + w / 2, y - height / 2, z], [x + w / 2, y + height / 2, z], [x - w / 2, y + height / 2, z], [lb.u0, lb.v0, lb.u1, lb.v1], 99);
    b.tint = t; b.emitDay = e[0]; b.emitNight = e[1]; b.emitKeep = e[2];
    return w;
  }

  /** Fixture light for the bake. `k` ≈ irradiance at 1 m. Colours are sRGB hex. */
  lamp(p: V3, color: number | string, k: number, range = 9, o: Partial<{ day: number; night: number; size: number; dir: V3; cone: number; shadow: boolean; down: number }> = {}) {
    const c = hex(color);
    this.b.light({ p, day: mul(c, k * (o.day ?? 0.55)), night: mul(c, k * (o.night ?? 1)), range, size: o.size, dir: o.dir, cone: o.cone, shadow: o.shadow, down: o.down });
  }

  /** Register a window for daylight: bake emitters + a moving sun patch. c = pane centre, n = inward normal (local frame). */
  daylight(c: V3, n: V3, w: number, h: number, k = 1, sun = true) {
    const b = this.b, wc = b.world(c[0], c[1], c[2]), o = b.world(0, 0, 0), wn0 = b.world(n[0], n[1], n[2]);
    const wn: V3 = [wn0[0] - o[0], wn0[1] - o[1], wn0[2] - o[2]];
    const area = w * h, rows = Math.max(1, Math.round(h / 2.2)), cols = Math.max(1, Math.round(w / 2.2));
    const ax: V3 = Math.abs(wn[1]) > 0.9 ? [1, 0, 0] : [-wn[2], 0, wn[0]]; // horizontal axis of the pane
    const up: V3 = Math.abs(wn[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const su = ((i + 0.5) / cols - 0.5) * w, sv = ((j + 0.5) / rows - 0.5) * h;
      const p: V3 = [wc[0] + ax[0] * su + up[0] * sv + wn[0] * 0.25, wc[1] + ax[1] * su + up[1] * sv + wn[1] * 0.25, wc[2] + ax[2] * su + up[2] * sv + wn[2] * 0.25];
      const s = (area / (rows * cols)) * k;
      b.lights.push({ p, day: [0.95 * s, 1.0 * s, 1.08 * s], night: [0.012 * s, 0.016 * s, 0.03 * s], range: 9 + Math.sqrt(area) * 5, size: Math.max(0.6, Math.sqrt(area / (rows * cols)) * 0.6), dir: wn, lambert: true });
    }
    if (sun && Math.abs(wn[1]) < 0.9) this.suns.push({ c: wc, n: wn, w, h, ax });
  }

  /** Register a seat at local (x, y = seat top, z) of the current builder frame; the sitter faces local +z (dir 1) or −z (−1). */
  seat(x: number, y: number, z: number, kind: Seat["kind"], dir = 1) {
    const b = this.b, p = b.world(x, y, z), f = b.world(x, y, z + dir), ry = Math.atan2(f[0] - p[0], f[2] - p[2]);
    this.seats.push({ x: p[0], y: p[1], z: p[2], ry, kind });
  }
  /** Register a table top (local rectangle at height y) for clutter. */
  surface(x0: number, z0: number, x1: number, z1: number, y: number) {
    const b = this.b, a = b.world(x0, y, z0), c = b.world(x1, y, z1), o = b.world(0, 0, 0), u = b.world(1, 0, 0), ry = Math.atan2(-(u[2] - o[2]), u[0] - o[0]);
    this.surfaces.push({ x0: Math.min(a[0], c[0]), z0: Math.min(a[2], c[2]), x1: Math.max(a[0], c[0]), z1: Math.max(a[2], c[2]), y: a[1], ry });
  }
  /** Soft glow sprite around a light fixture (world-space size `s` m). */
  halo(x: number, y: number, z: number, color: RGB = [1, 0.78, 0.5], s = 0.9) { this.halos.push({ p: this.b.world(x, y, z), c: color, s }); }

  exit(pos: V3, label: string, to: "outside" | string = "outside", radius = 1.3) { this.exits.push({ pos: new THREE.Vector3(...pos), radius, label, to }); }
  hotspot(id: string, pos: V3, label: string, radius = 1.6) { this.hotspots.push({ id, pos: new THREE.Vector3(...pos), radius, label }); }
  fact(heading: string, body: string) { this.facts.push({ heading, body }); }

  /**
   * Mood → bake inputs: fixture colour from the real colour temperature, window strength from the daylight share,
   * ambient / bounce from the contrast, surface tints pulled toward the photographed palette, worn + flat for grim.
   */
  private applyMood(m: Mood, ambDay: RGB, ambNight: RGB, bounce: number) {
    const b = this.b, k0 = kelvinRGB(m.k), kc = k0.map((v) => 1 + (v - 1) * 0.55) as RGB, lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const recol = (c: RGB, t: number): RGB => { const l = lum(c); return [c[0] + (kc[0] * l - c[0]) * t, c[1] + (kc[1] * l - c[1]) * t, c[2] + (kc[2] * l - c[2]) * t]; };
    const dayK = 0.5 + 1.15 * m.day;
    for (const l of b.lights) {
      if (l.lambert) { l.day = [l.day[0] * dayK, l.day[1] * dayK, l.day[2] * dayK]; continue; }
      l.day = recol(l.day, 0.8); l.night = recol(l.night, 0.85);
    }
    const ck = m.contrast === "low" ? 1.45 : m.contrast === "high" ? 0.55 : 1, bk = m.contrast === "low" ? 1.35 : m.contrast === "high" ? 0.7 : 1;
    // daytime fill: the sky's colour in daylit rooms, the fixtures' colour in windowless ones
    const sky: RGB = [0.92, 0.98, 1.1], fill = (a: RGB, t: number): RGB => { const r = recol(a, 1), w = Math.min(1, m.day * 1.3) * t; return [(r[0] + (sky[0] * lum(a) - r[0]) * w) * ck, (r[1] + (sky[1] * lum(a) - r[1]) * w) * ck, (r[2] + (sky[2] * lum(a) - r[2]) * w) * ck]; };
    // palette: pull each surface tint toward its nearest photographed colour
    const pal = m.pal.map((h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b] as RGB; }), pull = m.real ? 0.3 : 0.18;
    const lightest = pal.filter((p) => lum(p) > 0.45).sort((p, q) => lum(q) - lum(p))[0] ?? null;
    const sat = m.feel === "grim" ? 0.62 : m.feel === "austere" ? 0.8 : m.feel === "cheerful" || m.feel === "lively" ? 1.12 : 1, dim = m.feel === "grim" ? 0.9 : 1;
    b.eachTint((cd, cn, i, emit, keep) => {
      const c: RGB = [cd[i], cd[i + 1], cd[i + 2]];
      if (emit) { // warm lamp glows take the real colour temperature (windows / screens / coloured glass stay as they are)
        if (!keep && c[0] > c[2] * 1.15) for (const arr of [cd, cn]) { const q: RGB = [arr[i], arr[i + 1], arr[i + 2]], r = recol(q, 0.75); arr[i] = r[0]; arr[i + 1] = r[1]; arr[i + 2] = r[2]; }
        return;
      }
      let o: RGB = c;
      if (pal.length) {
        let best = pal[0], bd = 1e9;
        for (const p of pal) { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; best = p; } }
        let t = bd < 0.02 ? pull : bd < 0.06 ? pull * 0.5 : 0;
        if (!t && lum(c) > 0.3 && lightest) { best = lightest; t = pull * 0.6; } // pale walls / ceilings take the real wall colour
        o = [c[0] + (best[0] - c[0]) * t, c[1] + (best[1] - c[1]) * t, c[2] + (best[2] - c[2]) * t];
      }
      if (sat !== 1 || dim !== 1) { const l = lum(o); o = [(l + (o[0] - l) * sat) * dim, (l + (o[1] - l) * sat) * dim, (l + (o[2] - l) * sat) * dim]; }
      cd[i] = cn[i] = Math.max(0, o[0]); cd[i + 1] = cn[i + 1] = Math.max(0, o[1]); cd[i + 2] = cn[i + 2] = Math.max(0, o[2]);
    });
    return { ambDay: fill(ambDay, 1), ambNight: recol(ambNight, 0.6).map((v) => v * ck) as RGB, bounce: bounce * bk };
  }

  finish(spawn: { pos: V3; ry: number }): InteriorHandle {
    const o = this.o, scene = this.scene, self = this;
    const meshes: THREE.Mesh[] = [];
    let upd: ((dt: number, look: WorldLook) => void) | null = null;
    scene.userData.stats = { tris: this.b.tris, bakeMs: 0, meshes: 0, people: 0 };
    const steps = this.finishSteps(spawn, meshes, (f) => (upd = f));
    // ASYNC_BAKE (index.ts): the steps run across tasks with the bake in the worker (handle.ready); else all here
    let ready: Promise<void> | undefined;
    if (ASYNC_BAKE.on) ready = (async () => { for (let r = steps.next(); !r.done; r = steps.next()) { if (r.value) await this.b.bakeAsync(r.value); else await new Promise<void>((res) => setTimeout(res, 0)); } })();
    else for (let r = steps.next(); !r.done; r = steps.next()) if (r.value) this.b.bake(r.value);
    const handle: InteriorHandle = {
      id: o.id, title: o.title, crumbs: o.crumbs, scene, space: this.space, ready,
      spawn: { pos: new THREE.Vector3(...spawn.pos), ry: spawn.ry },
      exits: this.exits, hotspots: this.hotspots, seats: this.seats, facts: this.facts.length ? this.facts : undefined,
      update(dt, look) { upd?.(dt, look); },
      dispose() {
        for (const m of meshes) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
        for (const t of self.tex.values()) t.dispose();
        for (const t of self.trash) t.dispose();
        scene.clear();
      },
    };
    return handle;
  }

  /** finish() in steps: yields the bake options when it is time to bake, null where it may give the event loop a turn. */
  private *finishSteps(spawn: { pos: V3; ry: number }, meshes: THREE.Mesh[], setUpd: (f: (dt: number, look: WorldLook) => void) => void): Generator<BakeOpts | null, void, void> {
    const o = this.o, b = this.b, scene = this.scene;
    yield null; // (async: the room's geometry was this task; clutter, bake, meshes and people follow in their own)
    let ambDay = o.ambDay ?? [0.34, 0.33, 0.32], ambNight = o.ambNight ?? [0.035, 0.04, 0.06], bounce = o.bounce ?? 0.35;
    const mood = this.mood, life = feelLife(mood);
    // lived-in clutter on the room's tables, baked with everything else (keeps the room ≤ 40k triangles)
    const seed = Math.abs([...o.id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7));
    addClutter(this, Math.min(3000, 38500 - b.tris) * Math.min(1, life.clutter), seed);
    if (mood) ({ ambDay, ambNight, bounce } = this.applyMood(mood, ambDay, ambNight, bounce));
    const t0 = performance.now();
    const bo = { ambDay, ambNight, aoDist: o.aoDist ?? 1.8, ao: o.ao ?? 0.55, bounce, cell: o.cell, quality: o.quality };
    const tris = b.tris;
    let raw = { ...b.irr }, lit = { day: 1, night: 1 }, bakeMs = 0;
    const afterBake = () => {
      raw = { ...b.irr };
      if (mood && !new URLSearchParams(location.search).has("nomood")) {
        // normalise the baked light to the room's real brightness: grim rooms are dim on purpose, skylit atria glow
        const T = targetIrr(mood), ref = (a: number, m: number) => Math.max(1e-3, a * 0.6 + m * 0.4);
        lit = { day: THREE.MathUtils.clamp(T.day / ref(raw.day, raw.medDay), 0.3, 4), night: THREE.MathUtils.clamp(T.night / ref(raw.night, raw.medNight), 0.3, 4) };
        b.scaleLit(lit.day, lit.night);
      }
      bakeMs = performance.now() - t0;
      if (b.vol && !new URLSearchParams(location.search).has("novao")) {
        const v = b.vol, t = new THREE.Data3DTexture(v.data, v.nx, v.ny, v.nz);
        t.format = THREE.RedFormat; t.type = THREE.UnsignedByteType; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
        t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.generateMipmaps = true; t.unpackAlignment = 1; t.needsUpdate = true;
        this.aoU.uOcc.value = t; this.aoU.uOccMin.value.set(v.x0, v.y0, v.z0); this.aoU.uOccInv.value.set(1 / (v.nx * v.cell), 1 / (v.ny * v.cell), 1 / (v.nz * v.cell));
        this.aoU.uOccCell.value = v.cell; this.aoU.uAOk.value = o.vao ?? 1.5; this.trash.push(t); b.vol = null;
      }
    };
    // the bake: in place, or in the bake worker (ASYNC_BAKE: finish() drives these steps across tasks)
    yield bo;
    yield null;
    afterBake();
    for (const m of b.meshes(this.uNight)) { meshes.push(m); scene.add(m); }
    // the camera's collision hulls (doorway.ts RoomCamera), a mesh per step: same filter, same build
    for (const m of meshes) {
      const mt = m.material as THREE.Material;
      if (m.name.startsWith("decal:") || mt.transparent || mt.blending !== THREE.NormalBlending || mt.depthWrite === false || !mt.visible) continue;
      yield null;
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", m.geometry.attributes.position);
      if (m.geometry.index) g.setIndex(m.geometry.index.clone());
      try { m.userData.hull = { bvh: new MeshBVH(g), geo: g }; } catch { g.dispose(); }
    }
    yield null;
    // generic students (instanced; colliders added to the room space)
    const ppl = addPeople(this, spawn, seed, Math.max(0, 39500 - tris), life.people);
    for (const m of ppl.meshes) { scene.add(m); this.trash.push(m.geometry); }
    this.trash.push(...ppl.mats);
    if (ppl.tick) { const t = ppl.tick; this.tick.push(() => t()); }
    // halos: soft additive glow around light fixtures, strongest at night (one draw call)
    let haloMat: THREE.ShaderMaterial | null = null;
    if (this.halos.length) {
      // camera-facing quads (one draw call), analytic radial falloff, additive
      const n = this.halos.length, pos = new Float32Array(n * 12), col = new Float32Array(n * 12), cor = new Float32Array(n * 8), idx: number[] = [];
      this.halos.forEach((h, i) => { for (let k = 0; k < 4; k++) { pos.set(h.p, i * 12 + k * 3); col.set(h.c, i * 12 + k * 3); cor.set([(k === 1 || k === 2 ? 1 : -1) * h.s, (k >= 2 ? 1 : -1) * h.s], i * 8 + k * 2); } idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setAttribute("corner", new THREE.BufferAttribute(cor, 2)); g.setIndex(idx);
      haloMat = new THREE.ShaderMaterial({
        uniforms: { uK: { value: 0.3 } }, transparent: false, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, // not "transparent": N8AO (post.ts) would cut its AO out around each quad
        vertexShader: "attribute vec2 corner; varying vec2 vC; varying vec3 vCol; void main() { vC = corner / max(abs(corner.x), 1e-4); vCol = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); mv.xy += corner * 0.5; mv.z += 0.2; gl_Position = projectionMatrix * mv; }",
        fragmentShader: "uniform float uK; varying vec2 vC; varying vec3 vCol; void main() { float d = dot(vC, vC); float a = (exp(-d * 7.0) * 0.7 + exp(-d * 2.5) * 0.12) * (1.0 - smoothstep(0.6, 1.0, d)); gl_FragColor = vec4(vCol * a * uK, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}",
      });
      const hm = new THREE.Mesh(g, haloMat); hm.name = "decal:halos"; hm.frustumCulled = false; hm.renderOrder = 3; scene.add(hm); this.trash.push(g, haloMat);
    }
    scene.background = new THREE.Color(o.bg ?? "#17140f");
    if (o.fog) scene.fog = new THREE.Fog(o.fog[0], o.fog[1], o.fog[2]);
    // lights for dynamic lit objects (the avatar); the room itself is unlit + baked
    const hemi = new THREE.HemisphereLight("#fff4e4", "#6a5a4a", 2), key = new THREE.DirectionalLight("#fff1dc", 1.5);
    key.position.set(0.4, 1, 0.6); scene.add(hemi, key);
    // sun patches
    let sunMesh: THREE.Mesh | null = null;
    const floorY = o.floorY ?? 0;
    if (this.suns.length) {
      const g = new THREE.BufferGeometry(), n = this.suns.length;
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 12), 3));
      const uv = new Float32Array(n * 8), idx: number[] = [];
      for (let i = 0; i < n; i++) { uv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8); idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); }
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
      const m = new THREE.MeshBasicMaterial({ map: this.texture("soft"), color: "#ffd8a0", transparent: false, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: DS, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, toneMapped: true });
      sunMesh = new THREE.Mesh(g, m); sunMesh.frustumCulled = false; sunMesh.renderOrder = 1; scene.add(sunMesh);
      this.trash.push(g, m);
    }
    const suns = this.suns;
    const setSun = (look: WorldLook, night: number) => {
      if (!sunMesh) return;
      const P = sunMesh.geometry.getAttribute("position") as THREE.BufferAttribute, s = look.sunDir;
      let any = 0;
      for (let i = 0; i < suns.length; i++) {
        const w = suns[i], into = -(s.x * w.n[0] + s.y * w.n[1] + s.z * w.n[2]);
        const ok = s.y > 0.08 && into > 0.12 && w.c[1] - floorY < 4.5; // upper-storey windows light upper floors, not this one
        for (let k = 0; k < 4; k++) {
          const su = (k === 0 || k === 3 ? -0.5 : 0.5) * w.w, sv = (k < 2 ? -0.5 : 0.5) * w.h;
          let x = w.c[0] + w.ax[0] * su, y = w.c[1] + sv, z = w.c[2] + w.ax[2] * su;
          if (ok) { const t = Math.min((y - floorY) / s.y, 30); x -= s.x * t; z -= s.z * t; y -= s.y * t; } else { x = y = z = 0; }
          P.setXYZ(i * 4 + k, x, ok ? y + 0.012 : 0, z);
        }
        if (ok) any++;
      }
      P.needsUpdate = true;
      (sunMesh.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - night) * Math.min(1, s.y * 4) * (mood ? 0.35 + 0.8 * mood.day : 1);
      sunMesh.visible = any > 0 && night < 0.95;
    };
    const mean = (a: RGB) => (a[0] + a[1] + a[2]) / 3;
    // avatar / people light follows the room's real brightness
    const mb = mood ? 0.55 + 0.75 * mood.bright : 1;
    const eDay = (mood ? 0.62 : mean(ambDay) * 2.2 + 0.25) * mb, eNight = (mood ? 0.42 : mean(ambNight) * 2 + 0.3) * mb;
    const kc = mood ? kelvinRGB(mood.k).map((v) => 1 + (v - 1) * 0.55) : null;
    scene.userData.exposure = o.exposure ?? 1;
    const stats = () => {
      scene.userData.mood = mood ? { ...mood, irr: { day: +raw.day.toFixed(3), med: +raw.medDay.toFixed(3), night: +raw.night.toFixed(3) }, scale: { day: +lit.day.toFixed(2), night: +lit.night.toFixed(2) } } : null;
      scene.userData.stats = { tris: tris + ppl.tris, bakeMs: Math.round(bakeMs), meshes: meshes.length + ppl.meshes.length + (haloMat ? 1 : 0) + (sunMesh ? 1 : 0), people: ppl.people };
    };
    stats();
    const self = this;
    setUpd((dt, look) => {
      const target = THREE.MathUtils.clamp(look.night, 0, 1);
      self.night = self.night < 0 ? target : self.night + (target - self.night) * Math.min(1, dt * 3);
      const n = self.night; self.uNight.value = n;
      const e = eDay + (eNight - eDay) * n;
      hemi.intensity = Math.PI * e * 0.75; key.intensity = Math.PI * e * 0.55;
      hemi.color.set(n > 0.5 ? "#ffe6c4" : "#fff4e6");
      if (kc) { const c = new THREE.Color(kc[0], kc[1], kc[2]); c.multiplyScalar(1 / Math.max(c.r, c.g, c.b)); hemi.color.lerp(c, 0.6); key.color.copy(hemi.color); }
      if (haloMat) haloMat.uniforms.uK.value = 0.1 + 0.32 * n;
      setSun(look, n);
      for (const f of self.tick) f(dt, look, n);
    });
  }
}
