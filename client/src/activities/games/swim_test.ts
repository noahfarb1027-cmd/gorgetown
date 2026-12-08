/**
 * THE SWIM TEST — Helen Newman Hall pool (fac 2616, hotspot "swimtest").
 * Jump in feet-first at the deep end, tread water, then swim to the shallow wall and back.
 * Rhythm-and-stamina swimming: alternate arms on the beat to build speed; mashing drains stamina; a timed wall turn.
 * Stage = the Helen Newman pool room (client/src/interiors/rooms/halls.ts newmanPool): six-lane 25-yd basin, tile walls with a
 * teal dado, plank ceiling with bar pendants, west windows, bleachers on the east deck, lifeguard chair, backstroke flags.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { qa, toLeftThumb } from "../fx";

// ---- room / pool geometry (same frame as halls.ts newmanPool) ----
const PX = 6.86, PZ0 = -29, PZ1 = PZ0 + 22.86, WY = -0.22, LANE_W = (2 * PX) / 6, RX0 = -12, RX1 = 12, RZ0 = -34, RZ1 = 0, RH = 7;
const LANE_X = -PX + 1.5 * LANE_W; // the player's lane (lane 2)
const CHAIR = { x: PX + 1.35, z: -22 };
const TREAD_T = 10, LIMIT_T = 150, LENGTHS = 2, PAR_T = 36;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => t * t * (3 - 2 * t);
const bottomY = (z: number) => -3.4 + (-1.1 + 3.4) * clamp((z - (PZ0 + 6)) / 10, 0, 1);
const fmt = (s: number) => { const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r < 10 ? "0" : ""}${r.toFixed(1)}`; };

// ---------------------------------------------------------------- geometry batching (one draw call per material)
class Batch {
  parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4) {
    const geo = g.index ? g.toNonIndexed() : g.clone(); g.dispose();
    if (m) geo.applyMatrix4(m);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
    const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
    this.parts.push(geo);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: THREE.ColorRepresentation) {
    this.add(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), color, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  }
  /** Grid surface from a parametric function (u,v in 0..1) → [x,y,z]. */
  surf(nu: number, nv: number, f: (u: number, v: number) => [number, number, number], color: THREE.ColorRepresentation, flip = false) {
    const pos: number[] = [];
    const P = (i: number, j: number) => f(i / nu, j / nv);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      if (flip) pos.push(...a, ...c, ...b, ...a, ...d, ...c); else pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    this.add(g, color);
  }
  mesh(mat: THREE.Material) { const m = new THREE.Mesh(mergeGeometries(this.parts), mat); this.parts = []; m.matrixAutoUpdate = false; return m; }
}

// ---------------------------------------------------------------- shaders
const CAUSTIC_GLSL = /* glsl */ `
vec2 stH2(vec2 p){ p = vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
float stCaus(vec2 p, float t){
  p += 0.18*vec2(sin(p.y*1.7+t*0.8), cos(p.x*1.9+t*0.7));
  vec2 ip = floor(p), fp = fract(p); float f1 = 8.0, f2 = 8.0;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){ vec2 g = vec2(float(i),float(j)); vec2 o = stH2(ip+g); o = 0.5+0.42*sin(t*0.9+6.2831*o); float d = length(g+o-fp); if (d<f1){ f2=f1; f1=d; } else if (d<f2) f2=d; }
  return pow(1.0 - smoothstep(0.0, 0.22, f2-f1), 3.0);
}`;

/** Lit vertex-colour material; `tile` adds a crisp world-space tile grid; everything under the waterline gets caustics + a blue cast. */
function litMat(uTime: { value: number }, tile: number, rough = 0.55) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vWN;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWP = (modelMatrix*vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix)*objectNormal);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nuniform float uTime; varying vec3 vWP; varying vec3 vWN;\n${CAUSTIC_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        ${tile > 0 ? `{ vec3 an = abs(vWN); vec2 tp = (an.y > 0.5 ? vWP.xz : (an.x > 0.5 ? vWP.zy : vWP.xy)) / ${tile.toFixed(3)};
          vec2 fw = fwidth(tp); vec2 g = abs(fract(tp - 0.5) - 0.5) / max(fw, vec2(1e-4)); float line = 1.0 - min(min(g.x, g.y), 1.0);
          float fade = 1.0 - smoothstep(0.15, 0.5, max(fw.x, fw.y)); diffuseColor.rgb *= 1.0 - 0.22*line*fade; }` : ""}
        float stUnder = smoothstep(-0.26, -0.34, vWP.y);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.92, 0.98), stUnder);`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        if (vWP.y < -0.26) { float c = stCaus(vWP.xz*1.5, uTime*1.1); totalEmissiveRadiance += vec3(0.42,0.62,0.66)*c*0.36*stUnder; }`);
  };
  return m;
}

function waterMat(uTime: { value: number }, uSwim: { value: THREE.Vector3 }) {
  const WAVE = /* glsl */ `
    uniform float uTime; uniform vec3 uSwim;
    float wave(vec2 p){
      float w = 0.010*sin(p.x*1.3+uTime*1.1) + 0.008*sin(p.y*1.7-uTime*1.4+p.x*0.4) + 0.005*sin((p.x+p.y)*3.1+uTime*2.3);
      float d = distance(p, uSwim.xy); w += 0.035*uSwim.z*sin(d*8.0-uTime*7.0)*exp(-d*0.8);
      return w;
    }`;
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime, uSwim },
    vertexShader: /* glsl */ `${WAVE}
      varying vec3 vWP;
      void main(){ vec4 w = modelMatrix*vec4(position,1.0); w.y += wave(w.xz); vWP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `${WAVE}
      varying vec3 vWP;
      float bottomY(float z){ return -3.4 + 2.3*clamp((z-(${(PZ0 + 6).toFixed(2)}))/10.0, 0.0, 1.0); }
      void main(){
        vec2 p = vWP.xz; float e = 0.06;
        vec3 n = normalize(vec3(-(wave(p+vec2(e,0.))-wave(p-vec2(e,0.)))/(2.*e), 1.0, -(wave(p+vec2(0.,e))-wave(p-vec2(0.,e)))/(2.*e)));
        n.xz += 0.018*vec2(sin(p.x*7.0+uTime*2.0)+sin(p.y*9.3-uTime*1.7), cos(p.y*8.1+uTime*1.9)+cos(p.x*6.7-uTime*2.3));
        n = normalize(n);
        vec3 v = normalize(cameraPosition - vWP);
        float fr = 0.03 + 0.97*pow(1.0 - max(dot(n, v), 0.0), 5.0);
        float depth = -bottomY(vWP.z);
        vec3 body = mix(vec3(0.16, 0.56, 0.64), vec3(0.03, 0.22, 0.33), smoothstep(1.0, 3.4, depth));
        vec3 r = reflect(-v, n);
        vec3 refl = mix(vec3(0.62, 0.58, 0.50), vec3(0.80, 0.70, 0.52), smoothstep(0.15, 0.8, r.y));
        float spec = 0.0;
        for (int i = 0; i < 3; i++) for (int k = 0; k < 4; k++) {
          vec3 L = vec3(-7.5 + 7.5*float(i), 6.2, -28.0 + 8.3*float(k));
          vec3 h = normalize(normalize(L - vWP) + v); spec += pow(max(dot(n, h), 0.0), 900.0);
        }
        float d = distance(p, uSwim.xy);
        float foam = uSwim.z*smoothstep(1.3, 0.1, d)*smoothstep(0.2, 0.9, 0.5+0.5*sin(d*18.0-uTime*9.0+n.x*40.0));
        vec3 col = mix(body, refl, clamp(fr*0.9, 0.0, 1.0)) + spec*vec3(1.4, 1.35, 1.2) + foam*vec3(0.55);
        float a = clamp(0.48 + fr*0.5 + foam*0.5 + spec*0.3, 0.0, 0.96);
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Soft round particles (splash spray). */
class Spray {
  N = 420; pos = new Float32Array(this.N * 3); vel = new Float32Array(this.N * 3); life = new Float32Array(this.N); span = new Float32Array(this.N); size = new Float32Array(this.N);
  geo = new THREE.BufferGeometry(); i = 0; points: THREE.Points; uScale = { value: 600 };
  constructor() {
    this.pos.fill(-100);
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute("aLife", new THREE.BufferAttribute(this.life, 1));
    this.geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uScale: this.uScale },
      vertexShader: `attribute float aLife; attribute float aSize; uniform float uScale; varying float vA;
        void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vA = aLife; gl_PointSize = aSize*uScale/max(0.1,-mv.z)*(0.6+0.4*aLife); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5, 0.15, d)*min(1.0, vA*1.6)*0.85; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.93,0.97,1.0), a); }`,
    });
    this.points = new THREE.Points(this.geo, mat); this.points.frustumCulled = false;
  }
  emit(x: number, y: number, z: number, n: number, power: number, rand: () => number, spread = 0.25) {
    for (let k = 0; k < n; k++) {
      const i = this.i = (this.i + 1) % this.N, a = rand() * Math.PI * 2, s = (0.3 + rand() * 0.7) * power;
      this.pos[i * 3] = x + (rand() - 0.5) * spread; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z + (rand() - 0.5) * spread;
      this.vel[i * 3] = Math.cos(a) * s * 0.55; this.vel[i * 3 + 1] = (1.2 + rand() * 1.8) * power; this.vel[i * 3 + 2] = Math.sin(a) * s * 0.55;
      this.span[i] = 0.5 + rand() * 0.6; this.life[i] = 1; this.size[i] = 0.05 + rand() * 0.09;
    }
  }
  update(dt: number) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt / this.span[i];
      this.vel[i * 3 + 1] -= 9.8 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < WY - 0.05 || this.life[i] <= 0) { this.life[i] = 0; this.pos[i * 3 + 1] = -100; }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aLife.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- people (simple, faceless, no likenesses)
interface Person { root: THREE.Group; body: THREE.Group; head: THREE.Object3D; armL: THREE.Group; armR: THREE.Group; legL: THREE.Group; legR: THREE.Group; foreR: THREE.Group }
function makePerson(mat: (c: string) => THREE.Material, c: { skin: string; top: string; bottom: string; cap?: string; hair?: string }, seated = false): Person {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 3, 8);
  const torso = new THREE.Mesh(cap(0.145, 0.32), mat(c.top)); torso.position.y = 0.33; body.add(torso);
  const hips = new THREE.Mesh(cap(0.15, 0.08), mat(c.bottom)); hips.position.y = 0.08; body.add(hips);
  const head = new THREE.Group(); head.position.y = 0.76; body.add(head);
  head.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), mat(c.skin)));
  if (c.cap || c.hair) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(c.cap ?? c.hair!)); h.rotation.x = -0.25; head.add(h); }
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8), mat(c.skin)); neck.position.y = 0.64; body.add(neck);
  const arm = (sx: number) => {
    const g = new THREE.Group(); g.position.set(sx * 0.2, 0.56, 0); body.add(g);
    const up = new THREE.Mesh(cap(0.05, 0.24), mat(c.skin)); up.position.y = -0.15; g.add(up);
    const fore = new THREE.Group(); fore.position.y = -0.3; g.add(fore);
    const lo = new THREE.Mesh(cap(0.045, 0.22), mat(c.skin)); lo.position.y = -0.13; fore.add(lo);
    return { g, fore };
  };
  const L = arm(-1), R = arm(1);
  const leg = (sx: number) => {
    const g = new THREE.Group(); g.position.set(sx * 0.085, 0.04, 0); body.add(g);
    if (!seated) { const m = new THREE.Mesh(cap(0.066, 0.66), mat(c.skin)); m.position.y = -0.4; g.add(m); }
    else {
      g.rotation.x = -Math.PI / 2;
      const th = new THREE.Mesh(cap(0.072, 0.32), mat(c.bottom)); th.position.y = -0.22; g.add(th);
      const sh = new THREE.Mesh(cap(0.058, 0.36), mat(c.skin)); sh.position.set(0, -0.44, -0.25); sh.rotation.x = Math.PI / 2; g.add(sh);
    }
    return g;
  };
  const legL = leg(-1), legR = leg(1);
  return { root, body, head, armL: L.g, armR: R.g, legL, legR, foreR: R.fore };
}
/** Bake a posed person into a batch (static spectators: one draw call). */
function bakePerson(p: Person, batch: Batch, colorOf: (m: THREE.Material) => THREE.Color) {
  p.root.updateMatrixWorld(true);
  p.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) batch.add(m.geometry.clone(), colorOf(m.material as THREE.Material), m.matrixWorld); });
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const g = cv.getContext("2d")!; draw(g);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return { t, g, cv };
}

// ---------------------------------------------------------------- HUD
const CSS = `
.st-root{position:absolute;inset:0;pointer-events:none;font-family:var(--sans,"DM Sans",system-ui,sans-serif);color:#fff}
.st-tl{position:absolute;left:calc(16px + env(safe-area-inset-left));top:calc(14px + env(safe-area-inset-top))}
.st-k{font-size:calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.16em;text-transform:uppercase;font-weight:600;opacity:.92;text-shadow:0 1px 3px rgba(0,0,0,.5)}
.st-t{font-family:var(--serif,"Instrument Serif",Georgia,serif);font-size:calc(34px * var(--ts, 1));line-height:1.02;margin-top:4px;text-shadow:0 1px 2px rgba(0,0,0,.45),0 2px 18px rgba(0,0,0,.35)}
.st-clock{position:absolute;right:calc(16px + env(safe-area-inset-right));top:calc(12px + env(safe-area-inset-top));text-align:right;background:#f3efe7;color:#1e1f1b;border-radius:4px;padding:6px 12px 5px;box-shadow:0 4px 18px rgba(0,0,0,.25)}
.st-clock b{display:block;font-family:var(--serif,"Instrument Serif",Georgia,serif);font-weight:400;font-size:calc(34px * var(--ts, 1));line-height:1;font-variant-numeric:tabular-nums}
.st-clock span{font-size:calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.14em;text-transform:uppercase;color:#6c675c;font-weight:600}
.st-meters{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(98px + env(safe-area-inset-bottom));width:min(300px,78vw);display:flex;flex-direction:column;gap:7px;transition:opacity .3s}
.st-row{display:flex;align-items:center;gap:8px;font-size:calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.14em;text-transform:uppercase;font-weight:600;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.st-row label{width:62px;flex:none}
.st-bar{position:relative;flex:1;height:10px;border-radius:5px;background:rgba(20,22,24,.55);box-shadow:inset 0 0 0 1px rgba(255,255,255,.25);overflow:hidden}
.st-fill{position:absolute;left:0;top:0;bottom:0;border-radius:5px;background:linear-gradient(90deg,#e9c46a,#f3efe7);transition:background .2s}
.st-zone{position:absolute;top:0;bottom:0;background:rgba(120,210,150,.55)}
.st-zone.p{background:rgba(250,214,120,.9)}
.st-needle{position:absolute;top:-3px;bottom:-3px;width:3px;margin-left:-1px;background:#fff;border-radius:2px;box-shadow:0 0 6px rgba(0,0,0,.6)}
.st-pop{position:absolute;left:50%;top:34%;transform:translate(-50%,-50%);font-family:var(--serif,"Instrument Serif",Georgia,serif);font-size:calc(44px * var(--ts, 1));font-style:italic;white-space:nowrap;text-shadow:0 2px 14px rgba(0,0,0,.45);opacity:0}
.st-prompt{position:absolute;left:50%;top:58%;transform:translate(-50%,-50%);background:#f3efe7;color:#1e1f1b;border-radius:999px;padding:9px 18px;font-size:calc(15px * var(--ts, 1));font-weight:600;white-space:nowrap;box-shadow:0 6px 24px rgba(0,0,0,.3);transition:opacity .25s}
.st-tread{position:absolute;right:calc(22px + env(safe-area-inset-right));top:50%;transform:translateY(-50%);width:22px;height:min(240px,36vh);border-radius:11px;background:rgba(20,22,24,.55);box-shadow:inset 0 0 0 1px rgba(255,255,255,.3);transition:opacity .3s}
.st-band{position:absolute;left:0;right:0;background:rgba(120,210,150,.6);border-radius:4px}
.st-bob{position:absolute;left:50%;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;background:#b31b1b;border:3px solid #f3efe7;box-shadow:0 2px 8px rgba(0,0,0,.4)}
.st-tread i{position:absolute;right:30px;font-style:normal;font-size:calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.12em;text-transform:uppercase;font-weight:600;white-space:nowrap;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.st-ring{position:absolute;left:50%;top:46%;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;border:4px solid #f3efe7;opacity:0;box-shadow:0 0 0 2px rgba(0,0,0,.25)}
.st-ringc{position:absolute;left:50%;top:46%;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;background:#f3efe7;color:#1e1f1b;font-weight:700;font-size:calc(13px * var(--ts, 1));display:flex;align-items:center;justify-content:center;letter-spacing:.08em;opacity:0}
.st-warn{position:absolute;inset:0;box-shadow:inset 0 0 120px 30px rgba(179,27,27,.0);transition:box-shadow .2s}
`;

const swimTest: Activity = {
  key: "swim_test",
  title: "The Swim Test",
  kicker: "HELEN NEWMAN HALL · GRADUATION REQUIREMENT",
  headline: "Can You Pass the Swim Test?",
  dek: "Every Cornell undergrad has to pass it to graduate: jump in feet-first at the deep end, tread water, then swim to the wall and back.",
  goal: "Jump in, tread water in the green band, then swim to the wall and back without sinking or running out of time.",
  controls: [
    { key: "← / → (or A / D) · tap Left / Right", does: "Alternate arms — keep the rhythm" },
    { key: "Any arm in the tread", does: "Kick to keep your head in the band" },
    { key: "Arm as you reach the wall", does: "Flip turn — time it for a big push-off" },
  ],
  venue: { hotspot: "swimtest", fac: "2616" },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 12500,
  maxScore: 1000,

  start(ctx: ActivityContext): ActivityRun {
    const R = ctx.rand, night = clamp(ctx.look.night, 0, 1), low = ctx.quality === "low";
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#0e1012");
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 120);
    const uTime = { value: 0 }, uSwim = { value: new THREE.Vector3(LANE_X, PZ0 + 1, 0) };
    const disposables: { dispose(): void }[] = [];
    const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

    // ---------- lights
    scene.add(new THREE.HemisphereLight(new THREE.Color("#f6f2ea"), new THREE.Color("#5f8288"), lerp(1.55, 0.7, night)));
    const sun = new THREE.DirectionalLight(new THREE.Color(night > 0.5 ? "#9fb4d8" : "#fff1dc"), lerp(1.5, 0.25, night)); sun.position.set(-10, 8, -6); scene.add(sun);
    const fill = new THREE.DirectionalLight(new THREE.Color("#e8f2ff"), lerp(0.55, 0.9, night)); fill.position.set(4, 10, 6); scene.add(fill);

    // ---------- materials
    const tileM = track(litMat(uTime, 0.25, 0.35)), deckM = track(litMat(uTime, 0.3, 0.6)), plainM = track(litMat(uTime, 0, 0.7));
    const glowM = track(new THREE.MeshBasicMaterial({ color: new THREE.Color(night > 0.5 ? "#fff4dc" : "#f4f8ff").multiplyScalar(1.6), toneMapped: false }));
    const winM = track(new THREE.MeshBasicMaterial({ color: night > 0.5 ? "#1a2638" : "#dfeaf0" }));
    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const mat = (c: string) => { let m = matCache.get(c); if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }); matCache.set(c, m); } return m; };

    // ---------- room shell
    const tiles = new Batch(), deck = new Batch(), plain = new Batch(), glow = new Batch(), wins = new Batch();
    const WALL = "#e3ebe8", DADO = "#5d9aa6";
    // walls with dado (west wall gets window openings)
    for (const [x0, z0, x1, z1] of [[RX1, RZ0, RX1 + 0.2, RZ1], [RX0, RZ0, RX1, RZ0 - 0.2], [RX0, RZ1, RX1, RZ1 + 0.2]] as const) {
      tiles.box(x0, 0, z0, x1, 1.2, z1, DADO); tiles.box(x0, 1.2, z0, x1, RH, z1, WALL);
    }
    {
      const wx = RX0 - 0.2, ws = [-28, -22, -16, -10];
      tiles.box(wx, 0, RZ0, RX0, 1.2, RZ1, DADO); tiles.box(wx, 5.6, RZ0, RX0, RH, RZ1, WALL);
      let z = RZ0; for (const u of ws) { tiles.box(wx, 1.2, z, RX0, 5.6, u - 2.2, WALL); z = u + 2.2; } tiles.box(wx, 1.2, z, RX0, 5.6, RZ1, WALL);
      for (const u of ws) {
        wins.box(wx - 0.05, 1.2, u - 2.2, wx, 5.6, u + 2.2, "#ffffff");
        for (let i = 0; i <= 4; i++) plain.box(RX0 - 0.12, 1.2, u - 2.2 + i * 1.1 - 0.04, RX0 - 0.02, 5.6, u - 2.2 + i * 1.1 + 0.04, "#8f9499");
        for (let j = 0; j <= 3; j++) plain.box(RX0 - 0.12, 1.2 + j * 1.4667 - 0.04, u - 2.2, RX0 - 0.02, 1.2 + j * 1.4667 + 0.04, u + 2.2, "#8f9499");
        deck.box(RX0, 1.12, u - 2.3, RX0 + 0.25, 1.2, u + 2.3, "#cfd3d1");
      }
    }
    // plank ceiling + beams
    plain.box(RX0, RH, RZ0, RX1, RH + 0.1, RZ1, "#c9a878");
    for (let z = RZ0 + 2; z < RZ1; z += 4) plain.box(RX0, RH - 0.38, z - 0.12, RX1, RH, z + 0.12, "#9f7f56");
    // pendants
    for (const z of [-28, -19.7, -11.4, -3.1]) for (const x of [-7.5, 0, 7.5]) {
      plain.box(x - 0.01, 6.3, z - 0.01, x + 0.01, RH - 0.38, z + 0.01, "#3a3d40");
      plain.box(x - 0.9, 6.22, z - 0.16, x + 0.9, 6.32, z + 0.16, "#d7dadc"); glow.box(x - 0.85, 6.19, z - 0.12, x + 0.85, 6.22, z + 0.12, "#fff");
    }
    // deck around the basin + coping
    deck.box(RX0, -0.1, RZ0, RX1, 0, PZ0 - 0.3, "#d9d3c2"); deck.box(RX0, -0.1, PZ1 + 0.3, RX1, 0, RZ1, "#d9d3c2");
    deck.box(RX0, -0.1, PZ0 - 0.3, -PX - 0.3, 0, PZ1 + 0.3, "#d9d3c2"); deck.box(PX + 0.3, -0.1, PZ0 - 0.3, RX1, 0, PZ1 + 0.3, "#d9d3c2");
    plain.box(-PX - 0.3, -0.06, PZ0 - 0.3, PX + 0.3, 0.03, PZ0, "#efe9da"); plain.box(-PX - 0.3, -0.06, PZ1, PX + 0.3, 0.03, PZ1 + 0.3, "#efe9da");
    plain.box(-PX - 0.3, -0.06, PZ0, -PX, 0.03, PZ1, "#efe9da"); plain.box(PX, -0.06, PZ0, PX + 0.3, 0.03, PZ1, "#efe9da");
    // depth-edge stripe on the coping at the deep end
    plain.box(-PX - 0.3, 0.031, PZ0 - 0.12, PX + 0.3, 0.035, PZ0 - 0.04, "#2c56a8");
    // basin: floor follows the deep-end slope, walls, lane stripes + T targets
    tiles.surf(12, 40, (u, v) => { const z = lerp(PZ0, PZ1, v); return [lerp(-PX, PX, u), bottomY(z), z]; }, "#86c9d4", true);
    tiles.surf(1, 40, (u, v) => { const z = lerp(PZ0, PZ1, v); return [-PX, lerp(bottomY(z), -0.06, u), z]; }, "#93d3de", true);
    tiles.surf(1, 40, (u, v) => { const z = lerp(PZ0, PZ1, v); return [PX, lerp(bottomY(z), -0.06, u), z]; }, "#93d3de");
    tiles.box(-PX, -3.4, PZ0 - 0.05, PX, -0.06, PZ0, "#93d3de"); tiles.box(-PX, -1.1, PZ1, PX, -0.06, PZ1 + 0.05, "#93d3de");
    for (let i = 0; i < 6; i++) {
      const x = -PX + (i + 0.5) * LANE_W;
      tiles.surf(1, 30, (u, v) => { const z = lerp(PZ0 + 2, PZ1 - 2, v); return [x - 0.13 + 0.26 * u, bottomY(z) + 0.015, z]; }, "#1f3f6a", true);
      tiles.box(x - 0.5, bottomY(PZ0 + 2) + 0.01, PZ0 + 1.87, x + 0.5, bottomY(PZ0 + 2) + 0.03, PZ0 + 2.13, "#1f3f6a");
      tiles.box(x - 0.5, bottomY(PZ1 - 2) + 0.01, PZ1 - 2.13, x + 0.5, bottomY(PZ1 - 2) + 0.03, PZ1 - 1.87, "#1f3f6a");
      tiles.box(x - 0.13, -1.6, PZ0 + 0.0, x + 0.13, -0.5, PZ0 + 0.02, "#1f3f6a"); tiles.box(x - 0.4, -0.7, PZ0, x + 0.4, -0.5, PZ0 + 0.02, "#1f3f6a");
      tiles.box(x - 0.13, -1.0, PZ1 - 0.02, x + 0.13, -0.5, PZ1, "#1f3f6a"); tiles.box(x - 0.4, -0.7, PZ1 - 0.02, x + 0.4, -0.5, PZ1, "#1f3f6a");
      // starting blocks at the deep end
      plain.box(x - 0.3, 0, PZ0 - 0.75, x + 0.3, 0.55, PZ0 - 0.1, "#d9dcdc"); plain.box(x - 0.32, 0.55, PZ0 - 0.78, x + 0.32, 0.62, PZ0 - 0.05, "#2c56a8");
    }
    // backstroke flags
    for (const z of [PZ0 + 5, PZ1 - 5]) {
      plain.box(-PX - 1, 2.59, z - 0.01, PX + 1, 2.61, z + 0.01, "#3a3d40");
      for (const sx of [-1, 1]) plain.box(sx * (PX + 1) - 0.03, 0, z - 0.03, sx * (PX + 1) + 0.03, 2.62, z + 0.03, "#9a9da0");
      for (let k = 0; k < 28; k++) {
        const x = -PX + 0.25 + k * 0.5, g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute([x - 0.18, 2.6, z, x + 0.18, 2.6, z, x, 2.25, z], 3)); g.computeVertexNormals();
        plain.add(g, ["#c2332d", "#f1f1ee", "#2c56a8"][k % 3]);
      }
    }
    // bleachers along the east wall (3 rows) + lifeguard chair
    for (let i = 0; i < 3; i++) {
      const x = 9.2 + i * 0.85, y = 0.45 + i * 0.42;
      deck.box(x, 0, -27, RX1, y, -7, "#b9b6ac"); plain.box(x + 0.08, y, -27, x + 0.45, y + 0.06, -7, "#5d9aa6");
    }
    {
      const { x, z } = CHAIR;
      const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, col: string) => {
        const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8); const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0.001));
        const q = new THREE.Quaternion().setFromRotationMatrix(m).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
        plain.add(g, col, new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
      };
      for (const sz of [-0.42, 0.42]) { tube(new THREE.Vector3(x - 0.55, 0, z + sz), new THREE.Vector3(x - 0.1, 1.9, z + sz * 0.8), 0.035, "#e9e9e4"); tube(new THREE.Vector3(x + 0.45, 0, z + sz), new THREE.Vector3(x + 0.2, 2.6, z + sz * 0.8), 0.035, "#e9e9e4"); }
      for (let k = 1; k < 5; k++) plain.box(x - 0.52 + k * 0.08, k * 0.36, z - 0.36, x - 0.45 + k * 0.08, k * 0.36 + 0.035, z + 0.36, "#e9e9e4");
      plain.box(x - 0.2, 1.9, z - 0.38, x + 0.3, 1.97, z + 0.38, "#c2332d"); plain.box(x + 0.24, 1.97, z - 0.38, x + 0.3, 2.6, z + 0.38, "#c2332d");
      plain.box(x - 0.7, 0, z - 0.6, x + 0.6, 0.02, z + 0.6, "#2c56a8");
    }
    // scoreboard frame (north wall) — the face is a live canvas
    plain.box(-1.7, 3.5, RZ0, 1.7, 4.9, RZ0 + 0.14, "#1c1f22");
    scene.add(tiles.mesh(tileM), deck.mesh(deckM), plain.mesh(plainM), glow.mesh(glowM), wins.mesh(winM));
    const board = canvasTex(512, 200, () => {});
    const drawBoard = (t: number, lane: string) => {
      const g = board.g; g.fillStyle = "#131517"; g.fillRect(0, 0, 512, 200); g.fillStyle = "#ffb43a"; g.textAlign = "center";
      g.font = "bold 40px 'DM Sans',sans-serif"; g.fillText("LANE  TIME", 256, 62); g.font = "bold 84px 'DM Sans',sans-serif"; g.fillText(`${lane}  ${fmt(t)}`, 256, 160); board.t.needsUpdate = true;
    };
    drawBoard(0, "2");
    const boardMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.25), track(new THREE.MeshBasicMaterial({ map: track(board.t), toneMapped: false })));
    boardMesh.position.set(0, 4.2, RZ0 + 0.15); scene.add(boardMesh);
    const deckLabel = (txt: string, z: number) => {
      const c = canvasTex(1024, 96, (g) => { g.fillStyle = "#f1ede2"; g.fillRect(0, 0, 1024, 96); g.fillStyle = "#1d1f21"; g.font = "bold 56px 'DM Sans',sans-serif"; g.textAlign = "center"; g.fillText(txt, 512, 68); });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.43), track(new THREE.MeshStandardMaterial({ map: track(c.t), roughness: 0.8 }))); m.rotation.x = -Math.PI / 2; m.position.set(0, 0.012, z); scene.add(m);
    };
    deckLabel("DEEP END · NO DIVING FROM THE SIDE", PZ0 - 1.6); deckLabel("SHALLOW END", PZ1 + 0.8);

    // water
    const water = new THREE.Mesh(new THREE.PlaneGeometry(2 * PX, PZ1 - PZ0, low ? 24 : 48, low ? 60 : 120), track(waterMat(uTime, uSwim)));
    water.rotation.x = -Math.PI / 2; water.position.set(0, WY, (PZ0 + PZ1) / 2); water.renderOrder = 2; scene.add(water);
    // lane-line floats (instanced, bobbing)
    const nSeg = 38, floats = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.075, 0.52, 10), new THREE.MeshStandardMaterial({ roughness: 0.4 }), 5 * nSeg);
    const fM = new THREE.Matrix4(), fQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), fP = new THREE.Vector3(), fS = new THREE.Vector3(1, 1, 1);
    for (let i = 1; i < 6; i++) for (let k = 0; k < nSeg; k++) floats.setColorAt((i - 1) * nSeg + k, new THREE.Color(k % 4 < 2 ? "#f1f1ee" : i % 2 ? "#2c56a8" : "#c2332d"));
    const placeFloats = (t: number) => {
      for (let i = 1; i < 6; i++) for (let k = 0; k < nSeg; k++) {
        const x = -PX + i * LANE_W, z = PZ0 + 0.35 + k * 0.6;
        fP.set(x, WY + 0.02 + 0.018 * Math.sin(t * 1.6 + k * 0.7 + i), z); fM.compose(fP, fQ, fS); floats.setMatrixAt((i - 1) * nSeg + k, fM);
      }
      floats.instanceMatrix.needsUpdate = true;
    };
    placeFloats(0); scene.add(floats);

    // ---------- people
    const skins = ["#f1c9a5", "#d9a57a", "#b97f55", "#8d5a3b", "#5e3b26", "#e8b48f"], pick = <T,>(a: T[]) => a[Math.floor(R() * a.length)];
    const mySkin = pick(skins), me = makePerson(mat, { skin: mySkin, top: mySkin, bottom: "#1d2a44", cap: "#b31b1b" });
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.05), mat("#1a1c20")); goggles.position.set(0, 0.015, 0.095); me.head.add(goggles);
    scene.add(me.root);
    const guard = makePerson(mat, { skin: pick(skins), top: "#c2332d", bottom: "#c2332d", hair: "#2a1f18" }, true);
    guard.root.position.set(CHAIR.x + 0.05, 1.97 + 0.12, CHAIR.z); guard.root.rotation.y = -Math.PI / 2; scene.add(guard.root);
    const whistle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.06), mat("#f2c14e")); guard.foreR.add(whistle); whistle.position.set(0, -0.27, 0.03);
    const specs: THREE.Mesh[] = [];
    const cols = ["#b31b1b", "#2c3e50", "#e0b04a", "#6c8e5a", "#f1ede2", "#3a5a8a", "#8a4a6a", "#d2691e"];
    const specSpots: [number, number][] = [[0, -25.2], [1, -24.6], [0, -17.5], [2, -15.8], [1, -12.4], [0, -10.6], [2, -9.2], [1, -19.3]];
    const colorOf = (m: THREE.Material) => (m as THREE.MeshStandardMaterial).color;
    for (let s = 0; s < (low ? 5 : specSpots.length); s++) {
      const [row, z] = specSpots[s], p = makePerson(mat, { skin: pick(skins), top: cols[s % cols.length], bottom: pick(["#2b2c27", "#41506a", "#6b6250"]), hair: pick(["#2a1f18", "#5a3b22", "#c9a36a", "#111"]) }, true);
      p.armL.rotation.x = -0.5; p.armR.rotation.x = -0.5; p.armL.rotation.z = 0.15; p.armR.rotation.z = -0.15;
      const b = new Batch(); bakePerson(p, b, colorOf);
      const m = b.mesh(plainM); m.matrixAutoUpdate = true; m.position.set(9.2 + row * 0.85 + 0.42, 0.45 + row * 0.42 + 0.12, z); m.rotation.y = -Math.PI / 2;
      m.userData = { base: m.position.y, ph: R() * 6.28 }; scene.add(m); specs.push(m);
    }
    const spray = new Spray(); scene.add(spray.points); track(spray.geo); track(spray.points.material as THREE.Material);

    // ---------- HUD
    const root = document.createElement("div"); root.className = "st-root"; ctx.hud.appendChild(root);
    root.innerHTML = `<style>${CSS}</style><div class="st-warn"></div>
      <div class="st-tl"><div class="st-k">Helen Newman Pool · Lane 2</div><div class="st-t">The Swim Test</div></div>
      <div class="st-clock"><span>Time</span><b>0:00.0</b></div>
      <div class="st-tread" style="opacity:0"><div class="st-band"></div><div class="st-bob"></div><i style="top:-4px">Too high</i><i style="bottom:-4px">Sinking</i></div>
      <div class="st-ring"></div><div class="st-ringc">TURN</div>
      <div class="st-meters" style="opacity:0">
        <div class="st-row"><label>Rhythm</label><div class="st-bar st-rh"><div class="st-zone" style="left:28%;width:47%"></div><div class="st-zone p" style="left:40%;width:22%"></div><div class="st-needle"></div></div></div>
        <div class="st-row"><label>Stamina</label><div class="st-bar"><div class="st-fill st-stam" style="width:100%"></div></div></div>
      </div>
      <div class="st-pop"></div><div class="st-prompt">Tap Left or Right to jump in — feet first</div>`;
    const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
    const elTitle = $(".st-t"), elClock = $(".st-clock b"), elTread = $(".st-tread"), elBand = $(".st-band"), elBob = $(".st-bob"), elMeters = $(".st-meters");
    const elNeedle = $(".st-needle"), elStam = $(".st-stam"), elPop = $(".st-pop"), elPrompt = $(".st-prompt"), elRing = $(".st-ring"), elRingC = $(".st-ringc"), elWarn = $(".st-warn");
    const bL = ctx.button("L", "Left arm", "←"), bR = ctx.button("R", "Right arm", "→");
    if (ctx.input.touch) toLeftThumb(bL); // left arm under the left thumb, right arm under the right
    let popT = 9;
    const pop = (txt: string, color = "#fff") => { elPop.textContent = txt; elPop.style.color = color; popT = 0; };
    const prompt = (txt: string | null) => { if (txt) elPrompt.textContent = txt; elPrompt.style.opacity = txt ? "1" : "0"; };

    // ---------- state
    type Phase = "ready" | "jump" | "tread" | "swim" | "turn" | "done" | "fail";
    let phase: Phase = "ready", phaseT = 0, t = 0, clock = 0, finished = false;
    let z = PZ0 - 0.25, x = LANE_X + 0.65, dir = 1, v = 0, lengthNo = 1;
    let stamina = 100, sink = 0, lastSide: "L" | "R" | null = null, sinceStroke = 9, idleT = 0;
    let strokes = 0, rhythmStrokes = 0, perfects = 0, combo = 0;
    let treadH = 0.55, treadV = 0, bandC = 0.58, treadIn = 0, treadAll = 0;
    let turnPressed = false, turnQuality = "", turnFrom = 0, bonk = 0;
    const armPh = { L: 1, R: 1 }; // 0..1 stroke cycle progress (1 = resting overhead)
    let whistleT = -1, thumbsT = -1, cheerT = -1, failReason = "";
    const camPos = new THREE.Vector3(-8.6, 2.6, PZ0 + 4.4), camLook = new THREE.Vector3(LANE_X, 0.6, PZ0), tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();
    let snapCam = false; // entry.settle: jump straight to the framing update() eases toward
    camera.position.copy(camPos); camera.lookAt(camLook);
    const headZ = () => z + dir * 0.86;
    const whistle2 = () => { ctx.sfx("whistle"); whistleT = 0; };
    whistleT = -0.6; // lifeguard blows the whistle shortly after the start

    let lastBtn = -1;
    const off = ctx.input.onPress((code) => {
      let side: "L" | "R" | null = null;
      if (code === "Btn:L" || code === "ArrowLeft" || code === "KeyA" || code === "KeyF") side = "L";
      else if (code === "Btn:R" || code === "ArrowRight" || code === "KeyD" || code === "KeyJ") side = "R";
      else if (code === "Tap") { if (t - lastBtn < 0.12) return; side = ctx.input.pointer.x < 0 ? "L" : "R"; }
      else if (code === "Space" || code === "Enter") side = lastSide === "L" ? "R" : "L";
      if (code.startsWith("Btn:")) lastBtn = t;
      if (side) press(side);
    });

    function press(side: "L" | "R") {
      if (phase === "ready") {
        if (whistleT < 0.3) return; // wait for the whistle
        phase = "jump"; phaseT = 0; prompt(null); ctx.sfx("tick"); return;
      }
      if (phase === "tread") { treadV += 0.95; armPh[side] = 0; stamina -= 1.2; if (R() < 0.6) spray.emit(x + (side === "L" ? -0.25 : 0.25), WY, z, 3, 0.4, R); ctx.sfx("tick"); return; }
      if (phase === "swim") {
        const head = headZ(), dist = dir > 0 ? PZ1 - head : head - PZ0;
        if (lengthNo < LENGTHS && dist < 1.7 && !turnPressed && v > 0.45) { // wall turn timing (stalled short of the wall: that press is a stroke)
          turnPressed = true;
          if (dist <= 0.85) { turnQuality = dist < 0.25 ? "Good turn" : "Great turn!"; startTurn(dist < 0.25 ? 1.7 : 2.6); pop(turnQuality, "#fbe3a0"); ctx.sfx("good"); cheerT = 0; }
          else { turnQuality = "Early turn"; pop("Too early", "#f2b8a8"); ctx.sfx("bad"); }
          return;
        }
        stroke(side);
      }
    }
    function stroke(side: "L" | "R") {
      const dt = sinceStroke; sinceStroke = 0; idleT = 0; strokes++;
      const eff = stamina <= 0 ? 0.08 : 0.4 + 0.6 * Math.sqrt(stamina / 100);
      let imp: number, txt = "", col = "#fff";
      if (lastSide === side && dt < 1.2) { imp = 0.3; stamina -= 9; combo = 0; txt = "Same arm!"; col = "#f2b8a8"; ctx.sfx("bad"); }
      else if (dt < 0.28) { imp = 0.2; stamina -= 7; combo = 0; txt = "Rushed"; col = "#f2b8a8"; }
      else if (dt <= 0.75) {
        const perfect = dt >= 0.4 && dt <= 0.62; rhythmStrokes++; combo++;
        imp = perfect ? 1.0 : 0.8; stamina += perfect ? 5 : 3; if (perfect) { perfects++; if (combo % 6 === 0) { txt = `${combo} in rhythm`; col = "#fbe3a0"; } }
        ctx.sfx(perfect ? "good" : "tick");
      } else { imp = 0.65; stamina += 1; combo = 0; }
      if (stamina <= 0) { sink += 0.12; txt = "Exhausted — float!"; col = "#f2b8a8"; }
      v = Math.min(2.7, v + imp * eff); lastSide = side; armPh[side] = 0;
      if (txt) pop(txt, col);
      const hx = x + (side === "L" ? -0.28 : 0.28) * dir, hz = z + dir * 1.15;
      spray.emit(hx, WY, hz, low ? 6 : 12, 0.55 + v * 0.15, R, 0.2); ctx.sfx("splash");
      stamina = clamp(stamina, 0, 100);
    }
    function startTurn(push: number) { phase = "turn"; phaseT = 0; turnFrom = dir; v = push; spray.emit(x, WY, headZ(), low ? 18 : 34, 0.9, R, 0.5); ctx.sfx("splash"); }
    function fail(reason: string) { if (phase === "fail" || phase === "done") return; phase = "fail"; phaseT = 0; failReason = reason; whistle2(); pop(reason.split(" —")[0], "#f2b8a8"); prompt(null); }

    function finishRun() {
      if (finished) return; finished = true;
      const passed = phase === "done";
      const score = passed ? clamp(Math.round(1000 - Math.max(0, clock - PAR_T) * 9), 50, 1000) : 0;
      const rhythm = strokes ? Math.round((rhythmStrokes / strokes) * 100) : 0, tread = treadAll ? Math.round((treadIn / treadAll) * 100) : 0;
      ctx.finish({
        score, passed, display: passed ? fmt(clock) : failReason || "Didn't finish",
        stats: [["Strokes in rhythm", `${rhythm}%`], ["Tread", `${tread}% steady`], ["Turn", turnQuality || "—"]],
      });
    }

    // ---------- pose helpers
    const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), eul = new THREE.Euler();
    function poseStand() { me.root.rotation.set(0, 0, 0); me.body.rotation.set(0, 0, 0); me.armL.rotation.set(0, 0, 0.12); me.armR.rotation.set(0, 0, -0.12); me.legL.rotation.set(0, 0, 0); me.legR.rotation.set(0, 0, 0); }
    /** Freestyle arm angle for cycle progress p (0 = start of pull with arm overhead, 1 = back overhead). */
    const armAngle = (p: number) => Math.PI + p * 2 * Math.PI;

    function update(dtRaw: number) {
      const dt = Math.min(dtRaw, 0.05); t += dt; phaseT += dt; uTime.value = t; popT += dt;
      if (whistleT > -1) { whistleT += dt; if (whistleT >= 0 && whistleT - dt < 0) ctx.sfx("whistle"); }
      if (phase !== "ready" && phase !== "done" && phase !== "fail") clock += dt;
      if (clock > LIMIT_T && phase !== "done" && phase !== "fail") fail("Time's up — the lifeguard waved you in");

      let swimming = false, speedVis = 0;
      if (phase === "ready") {
        poseStand(); me.root.position.set(x, 0.85, z); me.root.rotation.y = 0;
        me.armL.rotation.z = 0.12 + 0.05 * Math.sin(t * 2); me.armR.rotation.z = -0.12 - 0.05 * Math.sin(t * 2);
        const want = whistleT < 0.3 ? "Wait for the whistle…" : "Tap Left or Right to jump in — feet first";
        if (elPrompt.textContent !== want) prompt(want);
      } else if (phase === "jump") {
        const k = clamp(phaseT / 0.75, 0, 1);
        poseStand(); me.armL.rotation.z = 0.12 + k * 2.6; me.armR.rotation.z = -0.12 - k * 2.6;
        const zz = lerp(PZ0 - 0.25, PZ0 + 1.0, ease(k)), yy = 0.85 + 0.35 * Math.sin(Math.PI * Math.min(1, k * 1.4)) - (k > 0.55 ? (k - 0.55) * 4.2 : 0);
        me.root.position.set(lerp(LANE_X + 0.65, LANE_X, k), yy, zz); z = zz; x = me.root.position.x;
        if (k >= 1) {
          spray.emit(x, WY, z, low ? 40 : 90, 1.25, R, 0.6); ctx.sfx("splash"); phase = "tread"; phaseT = 0; elTitle.textContent = "Tread water";
          treadH = 0.25; treadV = 0.6; elTread.style.opacity = "1"; elMeters.style.opacity = "1"; prompt("Kick to keep your head in the green band");
        }
      } else if (phase === "tread") {
        if (phaseT > 2.5) prompt(null);
        bandC = 0.58 + 0.12 * Math.sin(phaseT * 0.9) + 0.05 * Math.sin(phaseT * 2.3);
        treadV -= (1.25 + 0.25 * Math.sin(phaseT * 1.7)) * dt; treadV *= Math.exp(-2.2 * dt); treadH = clamp(treadH + treadV * dt, 0, 1);
        if (treadH <= 0 || treadH >= 1) treadV = 0;
        const inBand = Math.abs(treadH - bandC) < 0.12; treadAll += dt; if (inBand) treadIn += dt;
        if (treadH < 0.2) { stamina -= 14 * dt; sink += 0.16 * dt; if (Math.floor(t * 3) !== Math.floor((t - dt) * 3)) { pop("Gulp!", "#f2b8a8"); spray.emit(x, WY, z, 4, 0.5, R); } }
        else if (treadH > 0.9) stamina -= 9 * dt;
        else { stamina += (inBand ? 7 : 2) * dt; sink = Math.max(0, sink - 0.2 * dt); }
        const remain = Math.max(0, TREAD_T - phaseT); elTitle.textContent = `Tread water · ${Math.ceil(remain)}`;
        elBand.style.top = `${(1 - bandC - 0.12) * 100}%`; elBand.style.height = "24%"; elBob.style.top = `${(1 - treadH) * 100}%`;
        elBob.style.background = inBand ? "#3f9a62" : treadH < 0.2 ? "#b31b1b" : "#c98a2a";
        // pose: upright, sculling arms, eggbeater legs, bobbing
        poseStand(); x = lerp(x, LANE_X, dt * 0.8);
        const headY = WY - 0.27 + treadH * 0.5;
        me.root.position.set(x, headY - 0.76, z); me.root.rotation.y = 0.5 + 0.15 * Math.sin(t * 0.7); me.body.rotation.x = 0.12;
        const sc = Math.sin(t * 5.5); me.armL.rotation.set(-0.9, 0, 0.9 + 0.35 * sc); me.armR.rotation.set(-0.9, 0, -0.9 - 0.35 * sc);
        me.legL.rotation.set(0.35 + 0.35 * Math.sin(t * 7), 0, 0.2); me.legR.rotation.set(0.35 - 0.35 * Math.sin(t * 7), 0, -0.2);
        for (const s of ["L", "R"] as const) armPh[s] = Math.min(1, armPh[s] + dt * 3);
        if (phaseT >= TREAD_T) {
          phase = "swim"; phaseT = 0; dir = 1; v = 0.6; elTread.style.opacity = "0"; elTitle.textContent = `Length 1 of ${LENGTHS}`; whistle2();
          prompt("Swim! Alternate Left / Right on the beat"); lastSide = null; sinceStroke = 0.5; armPh.L = armPh.R = 1;
        }
      } else if (phase === "swim" || phase === "turn") {
        swimming = true;
        if (phase === "swim" && phaseT > 2.5 && lengthNo === 1) prompt(null);
        sinceStroke += dt; idleT += dt;
        if (idleT > 0.8) { stamina += 9 * dt; sink = Math.max(0, sink - 0.35 * dt); }
        if (stamina > 25 && sink > 0) sink = Math.max(0, sink - 0.2 * dt);
        stamina = clamp(stamina, 0, 100);
        if (phase === "swim") {
          v -= v * 1.2 * dt; if (bonk > 0) { bonk -= dt; v = 0; }
          z += dir * v * dt; speedVis = v;
          const head = headZ(), dist = dir > 0 ? PZ1 - head : head - PZ0;
          // wall approach
          if (lengthNo < LENGTHS) {
            const show = dist < 2.6 && !turnPressed; elRing.style.opacity = elRingC.style.opacity = show ? "1" : "0";
            if (show) { const s = 0.4 + clamp((dist - 0.25) / 2.3, 0, 1) * 1.6; elRing.style.transform = `scale(${s})`; elRing.style.borderColor = dist <= 0.85 && dist >= 0.25 ? "#7fd39a" : "#f3efe7"; }
            if (dist <= 0.02) {
              z = dir > 0 ? PZ1 - 0.86 : PZ0 + 0.86;
              if (!turnPressed) { turnQuality = "Bonk!"; pop("Bonk!", "#f2b8a8"); bonk = 0.5; turnPressed = true; ctx.sfx("bad"); }
              else if (turnQuality === "Early turn" || bonk <= 0) startTurn(turnQuality === "Early turn" ? 1.1 : 0.9);
            }
          } else if (dist <= 0.02) {
            z = PZ0 + 0.86; phase = "done"; phaseT = 0; v = 0; whistle2(); thumbsT = 0; cheerT = 0; ctx.sfx("cheer"); ctx.sfx("good");
            pop("Passed!", "#fbe3a0"); elTitle.textContent = "Swim Test passed"; spray.emit(x, WY, PZ0 + 0.1, 40, 1.0, R, 0.5); elMeters.style.opacity = "0";
          }
        } else { // turn animation
          const k = clamp(phaseT / 0.45, 0, 1); z += turnFrom * Math.max(0, 0.6 - k) * dt;
          if (k >= 1) { dir = -turnFrom; phase = "swim"; phaseT = 0; lengthNo++; turnPressed = false; elTitle.textContent = `Length ${lengthNo} of ${LENGTHS}`; elRing.style.opacity = elRingC.style.opacity = "0"; bonk = 0; }
        }
        if (sink >= 1) fail("Sinking — the lifeguard pulled you out");
        // pose
        const k = phase === "turn" ? ease(clamp(phaseT / 0.45, 0, 1)) : 0;
        const yaw = (phase === "turn" ? turnFrom : dir) > 0 ? 0 : Math.PI;
        eul.set(Math.PI / 2 - (phase === "turn" ? Math.sin(k * Math.PI) * 1.2 : 0), yaw + (phase === "turn" ? k * Math.PI : 0), 0, "YXZ");
        me.root.quaternion.setFromEuler(eul);
        me.root.position.set(x, WY - 0.1 - (sink * 0.4) + 0.02 * Math.sin(t * 6), z);
        for (const s of ["L", "R"] as const) armPh[s] = Math.min(1, armPh[s] + dt / 0.55);
        me.armL.rotation.set(armAngle(armPh.L), 0, 0.12); me.armR.rotation.set(armAngle(armPh.R), 0, -0.12);
        const roll = 0.45 * (Math.sin(Math.PI * Math.min(1, armPh.R * 2)) - Math.sin(Math.PI * Math.min(1, armPh.L * 2)));
        me.body.rotation.set(0, roll, 0);
        const kick = Math.sin(t * 13) * (0.15 + Math.min(0.25, v * 0.12));
        me.legL.rotation.set(kick, 0, 0.04); me.legR.rotation.set(-kick, 0, -0.04);
        if (v > 0.5 && R() < dt * 30) spray.emit(x + (R() - 0.5) * 0.3, WY, z - dir * 0.85, 1, 0.35, R, 0.2);
      } else if (phase === "done") {
        // hanging on the wall, one arm up
        poseStand(); me.root.position.set(x, WY - 0.86 + 0.04 * Math.sin(t * 2), PZ0 + 0.42); me.root.rotation.y = 0.9; me.armR.rotation.set(-2.6 + 0.2 * Math.sin(t * 7), 0, -0.35); me.armL.rotation.set(-1.9, 0, 0.5);
        if (phaseT > 2.4) finishRun();
      } else if (phase === "fail") {
        me.root.position.y = lerp(me.root.position.y, WY - 0.9, dt * 2);
        if (phaseT > 2.2) finishRun();
      }
      uSwim.value.set(x, headZ(), swimming ? clamp(0.25 + speedVis * 0.35, 0, 1) : phase === "tread" ? 0.35 : 0);

      // lifeguard: whistle up, thumbs up at the finish
      guard.armR.rotation.set(-0.5, 0, -0.15); guard.foreR.rotation.set(0, 0, 0);
      if (whistleT >= 0 && whistleT < 1.1) { guard.armR.rotation.set(-2.2, 0, -0.35); guard.foreR.rotation.set(-1.6, 0, 0); }
      else if (whistleT < 0 && whistleT > -0.6) { guard.armR.rotation.set(-2.2 * (1 + whistleT / 0.6), 0, -0.35); }
      if (thumbsT >= 0) { thumbsT += dt; if (whistleT > 1.1) { guard.armR.rotation.set(-1.5, 0, -0.6 - 0.1 * Math.sin(t * 5)); guard.foreR.rotation.set(-1.3, 0, 0); } }
      guard.head.rotation.y = clamp(Math.atan2(z - CHAIR.z, -(x - CHAIR.x)), -1, 1);
      // spectators
      if (cheerT >= 0) cheerT += dt;
      for (const s of specs) { const c = cheerT >= 0 && cheerT < 2.5 ? Math.abs(Math.sin(t * 9 + s.userData.ph)) * 0.18 : 0.01 * Math.sin(t * 1.3 + s.userData.ph); s.position.y = s.userData.base + c; }
      placeFloats(t); spray.update(dt);

      // ---------- camera
      const aspect = camera.aspect, portrait = aspect < 0.9;
      camera.fov = portrait ? 62 : 46;
      if (phase === "ready" || phase === "jump") { tmpP.set(-8.6, 2.6, PZ0 + 4.4); tmpL.set(LANE_X + 1.6, 0.3, PZ0 - 0.6); }
      else if (phase === "tread") { tmpP.set(-8.4, 3.0, z + 7.2); tmpL.set(x + 1.0, -0.2, z + 0.4); }
      else if (phase === "done" || phase === "fail") { if (portrait) { tmpP.set(-5.2, 1.6, PZ0 + 8.5); tmpL.set(LANE_X + 2.2, 0.2, PZ0 + 0.5); } else { tmpP.set(-8.2, 3.4, PZ0 + 10); tmpL.set(2.2, 0.4, PZ0 + 1.5); } }
      else { const d = phase === "turn" ? turnFrom : dir; tmpP.set(-8.8, 3.6, z - d * 4.2); tmpL.set(x + 2.0, -0.4, z + d * 3.4); }
      if (portrait) { tmpP.x -= 1.5; tmpP.y += 1.6; }
      const k = snapCam ? 1 : 1 - Math.exp(-dt * (phase === "swim" ? 3.2 : 1.8)); snapCam = false;
      camPos.lerp(tmpP, k); camLook.lerp(tmpL, k); camera.position.copy(camPos); camera.lookAt(camLook); camera.updateProjectionMatrix();
      spray.uScale.value = ctx.renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));

      // ---------- HUD
      elClock.textContent = fmt(clock);
      if (Math.floor(clock * 10) !== Math.floor((clock - dt) * 10) || phase === "done") drawBoard(clock, "2");
      elStam.style.width = `${stamina}%`;
      elStam.style.background = stamina < 25 ? "linear-gradient(90deg,#b31b1b,#e46a4a)" : "linear-gradient(90deg,#e9c46a,#f3efe7)";
      elWarn.style.boxShadow = `inset 0 0 120px 30px rgba(179,27,27,${(sink * 0.55).toFixed(2)})`;
      elNeedle.style.left = `${clamp(sinceStroke, 0, 1) * 100}%`;
      elNeedle.style.opacity = phase === "swim" ? "1" : "0.3"; (elNeedle.parentElement!.parentElement as HTMLElement).style.visibility = phase === "tread" ? "hidden" : "visible";
      const next = phase === "swim" ? (lastSide === "L" ? "R" : lastSide === "R" ? "L" : null) : null, glowOn = sinceStroke > 0.38;
      bL.style.boxShadow = next === "L" && glowOn ? "0 0 0 3px #f3efe7, 0 0 22px rgba(243,239,231,.8)" : "none";
      bR.style.boxShadow = next === "R" && glowOn ? "0 0 0 3px #f3efe7, 0 0 22px rgba(243,239,231,.8)" : "none";
      const pk = clamp(popT / 0.9, 0, 1);
      elPop.style.opacity = String(pk < 1 ? 1 - pk * pk : 0); elPop.style.transform = `translate(-50%,-50%) scale(${1 + 0.25 * (1 - Math.min(1, popT * 6))}) translateY(${-pk * 24}px)`;
      { const head = headZ(); qa({ phase, whistle: whistleT, treadH, bandC, treadV, dist: dir > 0 ? PZ1 - head : head - PZ0, turnPressed, lengthNo, lengths: LENGTHS, stamina, sinceStroke, v }); }
    }

    // scripted bot (dev harness ?auto=1): presses on the beat, treads in the band, times the turn
    let botT = 0, botSide: "L" | "R" = "L";
    const autoplay = (dt: number): string[] => {
      botT += dt;
      if (phase === "ready") return whistleT > 0.8 ? ["Btn:L"] : [];
      if (phase === "tread") { if (treadH < bandC - 0.02 && treadV < 0.25 && botT > 0.18) { botT = 0; return ["Btn:R"]; } return []; }
      if (phase === "swim") {
        const head = headZ(), dist = dir > 0 ? PZ1 - head : head - PZ0;
        if (lengthNo < LENGTHS && !turnPressed && dist < 0.6) { botT = 0; return ["Btn:L"]; }
        if (lengthNo < LENGTHS && !turnPressed && dist < 1.7) return [];
        if (botT > 0.5 && stamina > 5) { botT = 0; botSide = botSide === "L" ? "R" : "L"; return [`Btn:${botSide}`]; }
      }
      return [];
    };

    const run: ActivityRun & { autoplay: typeof autoplay } = {
      scene, camera, update, autoplay,
      // the opening: the whole natatorium from the far corner, then down to lane 2's block
      entry: { settle: () => { snapCam = true; update(0); }, establish: { pos: { x: 10.5, y: 6.0, z: -1.5 }, look: { x: -2, y: 0, z: -20 }, fov: 60 } },
      dispose() {
        off(); root.remove();
        scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
        for (const d of disposables) d.dispose(); for (const m of matCache.values()) m.dispose(); (floats.material as THREE.Material).dispose(); floats.dispose();
      },
    };
    return run;
  },
};

export default swimTest;
