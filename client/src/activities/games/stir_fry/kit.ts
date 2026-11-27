/** Small shared helpers for the stir_fry and lynah_shootout stages: vertex-coloured geometry batching,
 *  canvas textures, and a tiny DOM toolkit for the activity HUD (editorial look: Instrument Serif + DM Sans). */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Accumulates static geometry with per-piece colours, merged into ONE mesh (one draw call per material). */
export class Batch {
  private parts: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private p = new THREE.Vector3();
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, pos: [number, number, number] = [0, 0, 0], rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) {
    const geo = (g.index ? g.toNonIndexed() : g.clone());
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") geo.deleteAttribute(k);
    if (!geo.attributes.uv) geo.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    this.e.set(rot[0], rot[1], rot[2]); this.q.setFromEuler(this.e); this.p.set(...pos); this.s.set(...scale);
    this.m.compose(this.p, this.q, this.s); geo.applyMatrix4(this.m);
    const c = new THREE.Color(color), n = geo.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.parts.push(geo);
    return this;
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: THREE.ColorRepresentation) {
    return this.add(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), color, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]);
  }
  get count() { return this.parts.length; }
  build(mat: THREE.Material): THREE.Mesh {
    const g = this.parts.length ? mergeGeometries(this.parts, false)! : new THREE.BufferGeometry();
    for (const p of this.parts) p.dispose();
    this.parts = [];
    const mesh = new THREE.Mesh(g, mat); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    return mesh;
  }
}

export function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** A soft round sprite texture (white, alpha falloff) for steam / flames / glows. */
let _soft: THREE.Texture | null = null;
export function softTex(): THREE.Texture {
  return (_soft ??= canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.45, "rgba(255,255,255,0.55)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }));
}

/** Simple pooled billboard particles (one Points draw call). */
export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array; private col: Float32Array; private size: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array; private grow: Float32Array; private c0: Float32Array;
  private next = 0;
  constructor(public n: number, additive: boolean, private gravity = 0, private drag = 0.6) {
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.vel = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.grow = new Float32Array(n); this.c0 = new Float32Array(n * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3)); g.setAttribute("color", new THREE.BufferAttribute(this.col, 4)); g.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: softTex() }, scale: { value: 400 }, maxSize: { value: 160 } }, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vC; uniform float scale, maxSize;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = min(size * scale / -mv.z, maxSize); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC.rgb, vC.a * t.a); if (gl_FragColor.a < 0.01) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    });
    this.points = new THREE.Points(g, mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
  }
  set viewScale(px: number) { (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = px; }
  set maxSize(px: number) { (this.points.material as THREE.ShaderMaterial).uniforms.maxSize.value = px; }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: THREE.Color, alpha = 1, grow = 1) {
    const i = this.next; this.next = (this.next + 1) % this.n;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.size[i] = size; this.life[i] = life; this.max[i] = life; this.grow[i] = grow;
    this.c0.set([color.r, color.g, color.b, alpha], i * 4);
  }
  update(dt: number) {
    const k = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt; const u = Math.max(0, this.life[i] / this.max[i]);
      this.vel[i * 3 + 1] += this.gravity * dt;
      for (let j = 0; j < 3; j++) { this.vel[i * 3 + j] *= k; this.pos[i * 3 + j] += this.vel[i * 3 + j] * dt; }
      this.size[i] *= 1 + (this.grow[i] - 1) * dt;
      this.col[i * 4] = this.c0[i * 4]; this.col[i * 4 + 1] = this.c0[i * 4 + 1]; this.col[i * 4 + 2] = this.c0[i * 4 + 2];
      this.col[i * 4 + 3] = this.c0[i * 4 + 3] * Math.min(1, u * 2.5) * Math.min(1, (1 - u) * 8 + 0.15);
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = true; g.attributes.color.needsUpdate = true; g.attributes.size.needsUpdate = true;
  }
  dispose() { this.points.geometry.dispose(); (this.points.material as THREE.Material).dispose(); }
}

// ───────────── DOM ─────────────
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement | null, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; if (parent) parent.appendChild(e); return e;
}

/** Inject a stylesheet once per id; returns a remover. */
export function css(id: string, text: string): () => void {
  let s = document.getElementById(id) as HTMLStyleElement | null;
  if (!s) { s = document.createElement("style"); s.id = id; s.textContent = text; document.head.appendChild(s); }
  if (!document.getElementById("gt-act-fonts")) {
    const l = document.createElement("link"); l.id = "gt-act-fonts"; l.rel = "stylesheet";
    l.href = "https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&family=Instrument+Serif&display=swap";
    document.head.appendChild(l);
  }
  return () => s?.remove();
}

export const SERIF = `"Instrument Serif", Georgia, "Times New Roman", serif`;
export const SANS = `"DM Sans", system-ui, -apple-system, "Segoe UI", sans-serif`;
export const INK = "#1d1f21", PAPER = "#f4efe3", RED = "#b31b1b";

/** Floating text that pops and drifts up (DOM, positioned in px). */
export function popText(parent: HTMLElement, text: string, x: number, y: number, color = INK, size = 28, cls = "") {
  const e = h("div", cls, parent, text);
  Object.assign(e.style, { position: "absolute", left: `${x}px`, top: `${y}px`, transform: "translate(-50%,-50%) scale(0.6)", font: `${size}px ${SERIF}`, color, pointerEvents: "none", whiteSpace: "nowrap",
    textShadow: "0 1px 0 rgba(255,255,255,0.7), 0 2px 10px rgba(0,0,0,0.25)", transition: "transform 0.9s cubic-bezier(.2,1.6,.4,1), opacity 0.9s ease, top 0.9s ease", opacity: "1", zIndex: "20" });
  requestAnimationFrame(() => requestAnimationFrame(() => { e.style.transform = "translate(-50%,-50%) scale(1)"; e.style.top = `${y - 46}px`; e.style.opacity = "0"; e.style.transitionDelay = "0s, 0.35s, 0s"; }));
  setTimeout(() => e.remove(), 1400);
}

/** Project a world point to HUD pixel coords. */
export function toScreen(p: THREE.Vector3, cam: THREE.Camera, w: number, h: number): [number, number, boolean] {
  const v = p.clone().project(cam);
  return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h, v.z < 1];
}

export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));

/** Where the framework's own chrome (the pause button bar) sits relative to our HUD root, so we can keep clear of it.
 *  Returns null when there is none (e.g. the standalone dev harness). */
export function chromeRect(root: HTMLElement): { left: number; top: number; right: number; bottom: number; w: number; h: number } | null {
  const ga = root.closest(".ga"), bar = ga?.querySelector(".ga-bar") as HTMLElement | null;
  if (!bar) return null;
  const b = bar.getBoundingClientRect(), r = root.getBoundingClientRect();
  if (!b.width || !b.height) return null;
  return { left: b.left - r.left, top: b.top - r.top, right: b.right - r.left, bottom: b.bottom - r.top, w: r.width, h: r.height };
}
