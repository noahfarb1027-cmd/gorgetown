/** Room = builder + space + scene + materials + text atlas + lighting recipe → InteriorHandle. */
import * as THREE from "three";
import type { WorldLook } from "../../world/types";
import { Builder, type MatDef, type RGB, type V3, hex, mul } from "./builder";
import { RoomSpace } from "./space";
import { makeTexture } from "./tex";
import type { Exit, Hotspot, InteriorHandle } from "../index";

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
};

function patch(m: THREE.MeshBasicMaterial, uNight: { value: number }, sheen: number) {
  if (sheen) m.defines = { ...(m.defines ?? {}), GT_SHEEN: "" };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = uNight; sh.uniforms.uSheen = { value: sheen };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 colorN;\nuniform float uNight;\n#ifdef GT_SHEEN\nvarying vec3 vGtN; varying vec3 vGtP;\n#endif")
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb = mix(color.rgb, colorN, uNight);")
      .replace("#include <project_vertex>", "#include <project_vertex>\n#ifdef GT_SHEEN\nvGtP = (modelMatrix * vec4(transformed, 1.0)).xyz; vGtN = normalize(mat3(modelMatrix) * normal);\n#endif");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\n#ifdef GT_SHEEN\nuniform float uSheen; varying vec3 vGtN; varying vec3 vGtP;\n#endif")
      .replace("#include <opaque_fragment>", "#ifdef GT_SHEEN\n{ float fr = pow(1.0 - abs(dot(normalize(vGtN), normalize(cameraPosition - vGtP))), 3.0); outgoingLight += uSheen * fr * (vColor.rgb * 0.9 + 0.04); }\n#endif\n#include <opaque_fragment>");
  };
  m.customProgramCacheKey = () => "gt-interior";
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
  /** Recommended renderer.toneMappingExposure (ACES). */
  exposure?: number;
  floorY?: number;
}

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

  constructor(public o: RoomOpts) {
    if (o.quality === "low") this.b.tess = (o.tess ?? 0.6) * 1.6; else this.b.tess = o.tess ?? 0.6;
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
      key: name, uv: s.tex || name === "text" ? s.uv ?? 1 : 0, occlude: s.occ ?? true,
      make: (uNight) => {
        const m = new THREE.MeshBasicMaterial({ vertexColors: true, ...(s.p ?? {}) });
        if (s.tex) m.map = this.texture(s.tex);
        if (name === "text") { const t = new THREE.CanvasTexture(this.atlas!); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; this.tex.set("__atlas", t); m.map = t; }
        patch(m, uNight, s.sheen ?? 0);
        return m;
      },
    };
    this.mats.set(name, d);
    return d;
  }
  get flat() { return this.mat("flat"); }

  /** Draw text into the room's atlas; returns its UV rectangle. Lines may carry a relative size: ["McGraw Tower", 1.4]. */
  label(lines: string | (string | [string, number])[], st: LabelStyle = {}): Label {
    if (!this.atlas) { this.atlas = document.createElement("canvas"); this.atlas.width = this.atlas.height = 2048; this.ag = this.atlas.getContext("2d")!; this.ag.fillStyle = "#777"; this.ag.fillRect(0, 0, 2048, 2048); }
    const g = this.ag, px = st.px ?? 44, pad = st.pad ?? px * 0.6, fam = st.font === "sans" ? "Helvetica, Arial, sans-serif" : "Georgia, 'Times New Roman', serif";
    const L = (typeof lines === "string" ? [lines] : lines).map((l) => (typeof l === "string" ? { t: l, s: 1 } : { t: l[0], s: l[1] }));
    const font = (s: number) => `${st.bold ? "bold " : ""}${Math.round(px * s)}px ${fam}`;
    let w = st.minW ?? 0, h = pad * 2;
    for (const l of L) { g.font = font(l.s); w = Math.max(w, g.measureText(l.t).width + pad * 2); h += px * l.s * (1 + (st.gap ?? 0.35)); }
    h -= px * (st.gap ?? 0.35) * 0.6; w = Math.ceil(w); h = Math.ceil(h);
    if (this.ax + w + 4 > 2048) { this.ax = 4; this.ay += this.arow + 6; this.arow = 0; }
    const x = this.ax, y = this.ay; this.ax += w + 6; this.arow = Math.max(this.arow, h);
    g.fillStyle = st.bg ?? "#efe8d8"; g.fillRect(x - 2, y - 2, w + 4, h + 4);
    if (st.border) { g.strokeStyle = st.border; g.lineWidth = Math.max(2, px * 0.07); g.strokeRect(x + px * 0.18, y + px * 0.18, w - px * 0.36, h - px * 0.36); }
    g.fillStyle = st.ink ?? "#2a241c"; g.textBaseline = "top"; g.textAlign = st.align === "left" ? "left" : "center";
    let cy = y + pad;
    for (const l of L) { g.font = font(l.s); g.fillText(l.t, st.align === "left" ? x + pad : x + w / 2, cy + px * l.s * 0.08); cy += px * l.s * (1 + (st.gap ?? 0.35)); }
    return { u0: x / 2048, v0: 1 - (y + h) / 2048, u1: (x + w) / 2048, v1: 1 - y / 2048, aspect: w / h };
  }

  /** Place a label as an upright panel centred at local (x,y,z), facing +z of the current builder frame. */
  sign(lb: Label, x: number, y: number, z: number, height: number, glow?: [RGB, RGB]) {
    const b = this.b, w = height * lb.aspect, t = b.tint, e = [b.emitDay, b.emitNight] as const;
    b.tint = [1, 1, 1]; if (glow) b.glow(glow[0], glow[1]);
    b.quad(this.mat("text"), [x - w / 2, y - height / 2, z], [x + w / 2, y - height / 2, z], [x + w / 2, y + height / 2, z], [x - w / 2, y + height / 2, z], [lb.u0, lb.v0, lb.u1, lb.v1], 99);
    b.tint = t; b.emitDay = e[0]; b.emitNight = e[1];
    return w;
  }

  /** Fixture light for the bake. `k` ≈ irradiance at 1 m. Colours are sRGB hex. */
  lamp(p: V3, color: number | string, k: number, range = 9, o: Partial<{ day: number; night: number; size: number; dir: V3; cone: number; shadow: boolean }> = {}) {
    const c = hex(color);
    this.b.light({ p, day: mul(c, k * (o.day ?? 0.55)), night: mul(c, k * (o.night ?? 1)), range, size: o.size, dir: o.dir, cone: o.cone, shadow: o.shadow });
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

  exit(pos: V3, label: string, to: "outside" | string = "outside", radius = 1.3) { this.exits.push({ pos: new THREE.Vector3(...pos), radius, label, to }); }
  hotspot(id: string, pos: V3, label: string, radius = 1.6) { this.hotspots.push({ id, pos: new THREE.Vector3(...pos), radius, label }); }
  fact(heading: string, body: string) { this.facts.push({ heading, body }); }

  finish(spawn: { pos: V3; ry: number }): InteriorHandle {
    const o = this.o, b = this.b, scene = this.scene;
    const ambDay = o.ambDay ?? [0.34, 0.33, 0.32], ambNight = o.ambNight ?? [0.035, 0.04, 0.06];
    const t0 = performance.now();
    b.bake({ ambDay, ambNight, aoDist: o.aoDist ?? 1.8, ao: o.ao ?? 0.75, bounce: o.bounce ?? 0.35, cell: o.cell, quality: o.quality });
    const bakeMs = performance.now() - t0, tris = b.tris;
    const meshes = b.meshes(this.uNight);
    for (const m of meshes) scene.add(m);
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
      const m = new THREE.MeshBasicMaterial({ map: this.texture("soft"), color: "#ffe2b0", transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: DS, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6, toneMapped: true });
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
        const ok = s.y > 0.08 && into > 0.12;
        for (let k = 0; k < 4; k++) {
          const su = (k === 0 || k === 3 ? -0.5 : 0.5) * w.w, sv = (k < 2 ? -0.5 : 0.5) * w.h;
          let x = w.c[0] + w.ax[0] * su, y = w.c[1] + sv, z = w.c[2] + w.ax[2] * su;
          if (ok) { const t = Math.min((y - floorY) / s.y, 30); x -= s.x * t; z -= s.z * t; y -= s.y * t; } else { x = y = z = 0; }
          P.setXYZ(i * 4 + k, x, ok ? y + 0.012 : 0, z);
        }
        if (ok) any++;
      }
      P.needsUpdate = true;
      (sunMesh.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - night) * Math.min(1, s.y * 4);
      sunMesh.visible = any > 0 && night < 0.95;
    };
    const mean = (a: RGB) => (a[0] + a[1] + a[2]) / 3;
    const eDay = mean(ambDay) * 2.2 + 0.25, eNight = mean(ambNight) * 2 + 0.3;
    const self = this;
    scene.userData.exposure = o.exposure ?? 1;
    scene.userData.stats = { tris, bakeMs: Math.round(bakeMs), meshes: meshes.length };
    const handle: InteriorHandle = {
      id: o.id, title: o.title, crumbs: o.crumbs, scene, space: this.space,
      spawn: { pos: new THREE.Vector3(...spawn.pos), ry: spawn.ry },
      exits: this.exits, hotspots: this.hotspots, facts: this.facts.length ? this.facts : undefined,
      update(dt, look) {
        const target = THREE.MathUtils.clamp(look.night, 0, 1);
        self.night = self.night < 0 ? target : self.night + (target - self.night) * Math.min(1, dt * 3);
        const n = self.night; self.uNight.value = n;
        const e = eDay + (eNight - eDay) * n;
        hemi.intensity = Math.PI * e * 0.75; key.intensity = Math.PI * e * 0.55;
        hemi.color.set(n > 0.5 ? "#ffe6c4" : "#fff4e6");
        setSun(look, n);
        for (const f of self.tick) f(dt, look, n);
      },
      dispose() {
        for (const m of meshes) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
        for (const t of self.tex.values()) t.dispose();
        for (const t of self.trash) t.dispose();
        scene.clear();
      },
    };
    return handle;
  }
}
