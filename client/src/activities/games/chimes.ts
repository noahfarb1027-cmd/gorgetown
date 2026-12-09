/**
 * THE CHIMES — McGraw Tower playing cabin (fac 2010T, hotspot "chimes").
 * A rhythm game on the chimes stand: notes fall toward a row of wooden hand levers; pull the right lever on the beat and the
 * bell above rings (bell tones are synthesized here with WebAudio: inharmonic partials, long decays, a little tower reverb).
 * Set list (all public domain, encoded by hand): Westminster Quarters (1793), "Far Above Cayuga's Waters" (Cornell's 1870
 * alma mater, sung to H. S. Thompson's 1857 "Annie Lisle"), and Beethoven's "Ode to Joy" (1824).
 * Stage = the playing cabin + belfry of client/src/interiors/rooms/mcgraw.ts, shown as an architectural section cut.
 */
import { audioCtx, syncAudio } from "../../audio/context";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { qa } from "../fx";

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- the eight playable bells (B-flat major, F to F)
const MIDI = [65, 67, 69, 70, 72, 74, 75, 77];
const NAMES = ["F", "G", "A", "B♭", "C", "D", "E♭", "F"];
const KEYS = ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK"];
const KEYL = ["A", "S", "D", "F", "G", "H", "J", "K"];
const LANE_COL = ["#b31b1b", "#cf4f2b", "#e08a2e", "#e9c46a", "#93b36a", "#4f9a8e", "#3d6fa3", "#6a4fa0"];

// ---------------------------------------------------------------- tunes: [lane (−1 = rest), beats]
type Tune = { title: string; sub: string; bpm: [number, number]; notes: [number, number][]; warm?: boolean };
const A1: [number, number][] = [[3, .5], [4, .5], [5, .75], [4, .25], [3, .5], [1, .5], [1, .5], [0, .5], [4, .75], [3, .25], [2, .5], [3, .5], [4, 2]];
const A2: [number, number][] = [[3, .5], [4, .5], [5, .75], [4, .25], [3, .5], [1, .5], [1, .5], [0, .5], [4, .75], [5, .25], [4, .5], [2, .5], [3, 1.5], [-1, .5]];
// Fair for a first-timer (scripts/qa/games.cjs --only=chimes --jitter=80): an unscored warm-up, then the set ramps up —
// Westminster (slow, four-note phrases) → Ode to Joy (steady quarter notes) → the alma mater (dotted rhythms, 16ths) last.
const TUNES: Tune[] = [
  { title: "Warm-up", sub: "Not scored · pull each lever as its note reaches the line", bpm: [66, 60], warm: true, notes: [[0, 2], [4, 2], [7, 2], [4, 2], [0, 2]] },
  { title: "Westminster Quarters", sub: "The hour chime · 1793", bpm: [84, 72],
    notes: ([[3, 5, 4, 0], [3, 4, 5, 3], [5, 3, 4, 0], [0, 4, 5, 3]] as number[][]).flatMap((c) => [[c[0], 1], [c[1], 1], [c[2], 1], [c[3], 3]] as [number, number][]) },
  { title: "Ode to Joy", sub: "Beethoven · Symphony No. 9 · 1824", bpm: [104, 88],
    notes: [[5, 1], [5, 1], [6, 1], [7, 1], [7, 1], [6, 1], [5, 1], [4, 1], [3, 1], [3, 1], [4, 1], [5, 1], [5, 1.5], [4, .5], [4, 2],
      [5, 1], [5, 1], [6, 1], [7, 1], [7, 1], [6, 1], [5, 1], [4, 1], [3, 1], [3, 1], [4, 1], [5, 1], [4, 1.5], [3, .5], [3, 2]] },
  { title: "Far Above Cayuga's Waters", sub: "Alma mater · 1870 · tune “Annie Lisle” (H. S. Thompson, 1857)", bpm: [72, 60], notes: [...A1, ...A2, ...A1, ...A2] },
];
/** Hit windows (s, ±): Perfect / Great / Good. (Before the fairness pass: Normal 60 / 110 / 170 ms, Easy 90 / 150 / 220.) */
export const CHIME_WINDOWS = { normal: { p: 0.075, g: 0.13, o: 0.2 }, easy: { p: 0.1, g: 0.17, o: 0.25 } };
/** Credit per judgement, and what a press on no note costs (was 0.4 for Good and 0.25 per stray). */
export const CHIME_CREDIT = { p: 1, g: 0.8, o: 0.55, stray: 0.1 };
/** Pass = ring at least this share of the (scored) notes, any timing; the score still rewards timing and combos. */
export const CHIME_PASS = 0.5;
interface Note { t: number; lane: number; ghost: boolean; judged: boolean; hit: number; tune: number; warm: boolean }

// ---------------------------------------------------------------- bell synthesis
class Bells {
  ac: AudioContext | null = null; out!: GainNode; noise!: AudioBuffer; private comp: DynamicsCompressorNode | null = null;
  constructor() {
    try {
      const ac = audioCtx(); this.ac = ac; // the game's one context (audio/context.ts)
      if (!ac) return;
      const comp = this.comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(ac.destination);
      this.out = ac.createGain(); this.out.gain.value = 0.32; this.out.connect(comp);
      // tower reverb: decaying stereo noise impulse
      const len = Math.floor(ac.sampleRate * 2.8), ir = ac.createBuffer(2, len, ac.sampleRate);
      for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let s = 12345 + c * 777; for (let i = 0; i < len; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = ((s / 0x7fffffff) * 2 - 1) * Math.pow(1 - i / len, 3.2); } }
      const rev = ac.createConvolver(); rev.buffer = ir; const wet = ac.createGain(); wet.gain.value = 0.42; this.out.connect(rev); rev.connect(wet); wet.connect(comp);
      this.noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.05), ac.sampleRate);
      const nd = this.noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = (Math.random() * 2 - 1) * (1 - i / nd.length);
    } catch { this.ac = null; }
  }
  resume() { syncAudio(); }
  /** One bell stroke. Partials relative to the strike note: hum, prime, minor-third tierce, quint, nominal, upper partials. */
  strike(midi: number, vel = 1) {
    const ac = this.ac; if (!ac || ac.state !== "running") return;
    const f = 440 * Math.pow(2, (midi - 69) / 12), now = ac.currentTime + 0.005, size = clamp(1.25 - (midi - 65) / 24, 0.7, 1.3);
    const P: [number, number, number][] = [[0.5, 0.30, 4.2], [1.0, 0.42, 3.2], [1.2, 0.26, 2.2], [1.5, 0.12, 1.6], [2.0, 0.34, 2.0], [2.51, 0.10, 0.9], [2.66, 0.09, 0.8], [3.01, 0.07, 0.6], [4.07, 0.05, 0.4]];
    const g = ac.createGain(); g.gain.value = vel; g.connect(this.out);
    let stop = 0;
    for (const [r, a, d] of P) {
      const fr = f * r; if (fr > 9000) continue;
      const dec = d * size, o = ac.createOscillator(), e = ac.createGain();
      o.frequency.value = fr * (1 + (r === 0.5 || r === 1 ? 0.0009 : 0)); o.type = "sine";
      e.gain.setValueAtTime(0, now); e.gain.linearRampToValueAtTime(a, now + 0.003); e.gain.exponentialRampToValueAtTime(0.0008, now + dec);
      o.connect(e); e.connect(g); o.start(now); o.stop(now + dec + 0.05); stop = Math.max(stop, dec);
      if (r <= 1) { const o2 = ac.createOscillator(), e2 = ac.createGain(); o2.frequency.value = fr * 0.9985; e2.gain.setValueAtTime(0, now); e2.gain.linearRampToValueAtTime(a * 0.4, now + 0.004); e2.gain.exponentialRampToValueAtTime(0.0008, now + dec * 0.9); o2.connect(e2); e2.connect(g); o2.start(now); o2.stop(now + dec); }
    }
    // clapper strike transient
    const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), ne = ac.createGain();
    n.buffer = this.noise; bp.type = "bandpass"; bp.frequency.value = Math.min(8000, f * 5); bp.Q.value = 1.2; ne.gain.value = 0.35;
    n.connect(bp); bp.connect(ne); ne.connect(g); n.start(now);
    setTimeout(() => g.disconnect(), (stop + 0.3) * 1000);
  }
  /** Wooden lever knock (no bell): for the count-in. */
  knock() {
    const ac = this.ac; if (!ac || ac.state !== "running") return;
    const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), e = ac.createGain(); n.buffer = this.noise; bp.type = "bandpass"; bp.frequency.value = 900; bp.Q.value = 3; e.gain.value = 0.6;
    n.connect(bp); bp.connect(e); e.connect(this.out); n.start();
  }
  /** Shared context: unplug this game's graph (never close the context). */
  close() { try { this.comp?.disconnect(); } catch { /* ignore */ } this.ac = null; }
}

// ---------------------------------------------------------------- geometry batching
class Batch {
  parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4) {
    const geo = g.index ? g.toNonIndexed() : g.clone(); g.dispose();
    if (m) geo.applyMatrix4(m);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    for (const k of Object.keys(geo.attributes)) if (k !== "position" && k !== "normal") geo.deleteAttribute(k);
    const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    geo.setAttribute("color", new THREE.BufferAttribute(a, 3)); this.parts.push(geo);
  }
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: THREE.ColorRepresentation) {
    this.add(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)), color, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  }
  mesh(mat: THREE.Material) { const m = new THREE.Mesh(mergeGeometries(this.parts), mat); this.parts = []; return m; }
}

/** Vertex-colour lit material with an optional procedural surface: "wood" boards + grain, "stone" ashlar courses. */
function surfMat(kind: "plain" | "wood" | "stone" | "floor", rough = 0.7, metal = 0) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal });
  if (kind === "plain") return m;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vWN;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWP = (modelMatrix*vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix)*objectNormal);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWP; varying vec3 vWN;\nfloat chLine(float x, float s){ float f = abs(fract(x/s - 0.5) - 0.5)*s; float w = fwidth(x)*0.9 + 0.002; return 1.0 - smoothstep(0.0, w, f - 0.004); }")
      .replace("#include <color_fragment>", `#include <color_fragment>
      { vec3 an = abs(vWN);
        ${kind === "stone" ? `
        vec2 p = an.y > 0.5 ? vWP.xz : (an.x > 0.5 ? vWP.zy : vWP.xy);
        float row = floor(p.y/0.34); float off = mod(row, 2.0)*0.36;
        float j = max(chLine(p.y, 0.34), chLine(p.x + off, 0.72));
        float h = fract(sin(dot(floor(vec2((p.x+off)/0.72, row)), vec2(12.9898,78.233)))*43758.5453);
        diffuseColor.rgb *= (0.9 + 0.14*h) * (1.0 - 0.28*j);` : kind === "wood" ? `
        float u = an.x > 0.5 ? vWP.z : vWP.x;
        float board = floor(u/0.16); float h = fract(sin(board*91.7)*4375.85);
        float grain = 0.5 + 0.5*sin(vWP.y*38.0 + sin(u*9.0 + board)*3.0 + h*20.0);
        diffuseColor.rgb *= (0.9 + 0.12*h) * (0.95 + 0.06*grain) * (1.0 - 0.35*chLine(u, 0.16));` : `
        float board = floor(vWP.x/0.14); float h = fract(sin(board*57.3)*4375.85);
        float seam = max(chLine(vWP.x, 0.14), chLine(vWP.z + h*3.0, 2.4));
        float grain = 0.5 + 0.5*sin(vWP.z*22.0 + sin(vWP.x*30.0)*2.0 + h*30.0);
        diffuseColor.rgb *= (0.88 + 0.16*h) * (0.95 + 0.07*grain) * (1.0 - 0.4*seam);`}
      }`);
  };
  return m;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const g = cv.getContext("2d")!; draw(g);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return { t, g };
}

// ---------------------------------------------------------------- HUD styles
const CSS = `
.ch-root{position:absolute;inset:0;pointer-events:none;font-family:var(--sans,"DM Sans",system-ui,sans-serif);color:#fff}
.ch-tl{position:absolute;left:calc(16px + env(safe-area-inset-left));top:calc(14px + env(safe-area-inset-top));max-width:60vw}
.ch-k{font-size:calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.16em;text-transform:uppercase;font-weight:600;opacity:.92;text-shadow:0 1px 3px rgba(0,0,0,.55)}
.ch-t{font-family:var(--serif,"Instrument Serif",Georgia,serif);font-size:calc(32px * var(--ts, 1));line-height:1.02;margin-top:4px;text-shadow:0 1px 2px rgba(0,0,0,.5),0 2px 18px rgba(0,0,0,.4);text-wrap:balance}
.ch-s{font-size:calc(12px * var(--ts, 1));margin-top:4px;opacity:.9;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.ch-card{position:absolute;right:calc(16px + env(safe-area-inset-right));top:calc(12px + env(safe-area-inset-top));text-align:right;background:#f3efe7;color:#1e1f1b;border-radius:4px;padding:6px 12px 6px;box-shadow:0 4px 18px rgba(0,0,0,.25);min-width:92px}
.ch-card b{display:block;font-family:var(--serif,"Instrument Serif",Georgia,serif);font-weight:400;font-size:calc(32px * var(--ts, 1));line-height:1;font-variant-numeric:tabular-nums}
.ch-card span{font-size:calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.14em;text-transform:uppercase;color:#6c675c;font-weight:600}
.ch-prog{position:absolute;left:0;right:0;top:0;height:3px;background:rgba(0,0,0,.25)} .ch-prog i{display:block;height:100%;width:0;background:#b31b1b}
.ch-pop{position:absolute;left:50%;transform:translate(-50%,-50%);font-family:var(--serif,"Instrument Serif",Georgia,serif);font-size:calc(40px * var(--ts, 1));font-style:italic;white-space:nowrap;text-shadow:0 2px 14px rgba(0,0,0,.55);opacity:0}
.ch-combo{position:absolute;left:50%;transform:translate(-50%,-50%);font-size:calc(12px * var(--ts, 1));letter-spacing:.16em;text-transform:uppercase;font-weight:700;text-shadow:0 1px 4px rgba(0,0,0,.7);white-space:nowrap}
.ch-key{position:absolute;transform:translate(-50%,0);text-align:center;line-height:1}
.ch-key b{display:block;min-width:26px;padding:5px 0 4px;border-radius:5px;background:#f3efe7;color:#1e1f1b;font-size:calc(14px * var(--ts, 1));font-weight:700;box-shadow:0 2px 0 #b9ae98,0 3px 10px rgba(0,0,0,.3);transition:transform .06s}
.ch-key small{display:block;margin-top:5px;font-size:calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1));font-weight:600;text-shadow:0 1px 3px rgba(0,0,0,.8)}
.ch-key.cue b{box-shadow:0 2px 0 #b9ae98,0 0 0 2px #fbe3a0,0 0 16px rgba(251,227,160,.85)} .ch-key.cue small{color:#fbe3a0}
.ch-key.on b{transform:translateY(2px);box-shadow:0 0 0 #b9ae98,0 0 14px rgba(255,236,190,.9)}
.ch-pick{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);background:#f3efe7;color:#1e1f1b;border-radius:6px;padding:16px 22px 16px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.35);width:min(330px,84vw);transition:opacity .3s}
.ch-pick h3{margin:0;font-family:var(--serif,"Instrument Serif",Georgia,serif);font-weight:400;font-size:calc(30px * var(--ts, 1));line-height:1.05}
.ch-pick p{margin:8px 0 0;font-size:calc(13.5px * var(--ts, 1));line-height:1.35;color:#35362f}
.ch-pick .row{display:flex;gap:10px;margin-top:14px;justify-content:center}
.ch-pick .opt{pointer-events:auto;cursor:pointer;flex:1;border:1px solid #d9d3c5;border-radius:4px;padding:8px 6px;background:#fffdf9}
.ch-pick .opt b{display:block;font-size:calc(15px * var(--ts, 1))} .ch-pick .opt span{font-size:calc(max(11.5px, var(--fs-min, 0px)) * var(--ts, 1));color:#6c675c}
.ch-count{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);font-family:var(--serif,"Instrument Serif",Georgia,serif);font-size:calc(84px * var(--ts, 1));text-shadow:0 3px 20px rgba(0,0,0,.5);opacity:0}
.ch-next{position:absolute;left:50%;top:30%;transform:translate(-50%,-50%);text-align:center;background:rgba(243,239,231,.95);color:#1e1f1b;border-radius:4px;padding:10px 18px;opacity:0;transition:opacity .4s;box-shadow:0 8px 30px rgba(0,0,0,.3);max-width:86vw}
.ch-next small{display:block;font-size:calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.16em;text-transform:uppercase;color:#6c675c;font-weight:700} .ch-next b{display:block;font-family:var(--serif,"Instrument Serif",Georgia,serif);font-weight:400;font-size:calc(26px * var(--ts, 1));line-height:1.1;margin-top:3px}
@media (max-width:520px){.ch-t{font-size:calc(25px * var(--ts, 1))}.ch-s{font-size:calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1));max-width:58vw}.ch-card b{font-size:calc(26px * var(--ts, 1))}}
`;

const STAND_Z = -2.2, PIVOT_Y = 1.07, HIT_Y = 1.13, TOP_Y = 3.38, LANE_Z = -1.44, LEVER_DX = 0.3;
const laneX = (i: number) => (i - 3.5) * LEVER_DX;

const chimes: Activity = {
  key: "chimes",
  title: "The Chimes",
  kicker: "MCGRAW TOWER · 161 STEPS UP",
  headline: "Can You Play the Chimes?",
  dek: "Cornell's chimes are played by hand from a stand of wooden levers below the bells. Pull the right lever on the beat and ring out the alma mater over campus.",
  goal: "Ring at least half the notes through three tunes (Westminster, Ode to Joy, the alma mater). A short unscored warm-up comes first; good timing and combos make the score.",
  controls: [
    { key: "A S D F G H J K", does: "Pull a lever (low F → high F)" },
    { key: "Tap a lever", does: "Pull it (touch)" },
    { key: "1 / 2", does: "Pick Easy or Normal" },
  ],
  venue: { hotspot: "chimes", fac: "2010T" },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 20000,
  maxScore: 5000,

  start(ctx: ActivityContext): ActivityRun {
    const night = clamp(ctx.look.night, 0, 1), low = ctx.quality === "low";
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200);
    const bells = new Bells();
    const own: { dispose(): void }[] = []; const track = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    // ---------- backdrop: sky, hills and the lake far below (seen through the arches and beside the section)
    const sky = canvasTex(64, 512, (g) => {
      const gr = g.createLinearGradient(0, 0, 0, 512);
      if (night > 0.5) { gr.addColorStop(0, "#070b16"); gr.addColorStop(0.55, "#16213a"); gr.addColorStop(0.62, "#1e2a40"); gr.addColorStop(0.63, "#0e1420"); gr.addColorStop(1, "#06080c"); }
      else { gr.addColorStop(0, "#7fa6cf"); gr.addColorStop(0.55, "#c9d9e6"); gr.addColorStop(0.62, "#e4e6e0"); gr.addColorStop(0.63, "#7f8a7a"); gr.addColorStop(1, "#59614f"); }
      g.fillStyle = gr; g.fillRect(0, 0, 64, 512);
    });
    scene.background = new THREE.Color(night > 0.5 ? "#0b1120" : "#b8cde0");
    const back = new THREE.Mesh(new THREE.PlaneGeometry(260, 120), track(new THREE.MeshBasicMaterial({ map: track(sky.t), fog: false })));
    back.position.set(0, -6, -70); scene.add(back);
    const hills = canvasTex(1024, 128, (g) => {
      g.clearRect(0, 0, 1024, 128);
      const ridge = (y0: number, amp: number, col: string, seed: number) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, 128); for (let x = 0; x <= 1024; x += 8) g.lineTo(x, y0 - amp * (0.5 + 0.3 * Math.sin(x * 0.006 + seed) + 0.2 * Math.sin(x * 0.019 + seed * 2))); g.lineTo(1024, 128); g.fill(); };
      ridge(70, 40, night > 0.5 ? "#101722" : "#8c9a92", 1); ridge(96, 30, night > 0.5 ? "#0b1018" : "#6f7d6a", 3);
      g.fillStyle = night > 0.5 ? "#1a2436" : "#9fb6c8"; g.fillRect(0, 100, 1024, 12); // Cayuga Lake
      g.fillStyle = night > 0.5 ? "#090c12" : "#5d6650"; g.fillRect(0, 112, 1024, 16);
    });
    const hillM = new THREE.Mesh(new THREE.PlaneGeometry(240, 30), track(new THREE.MeshBasicMaterial({ map: track(hills.t), transparent: true, fog: false })));
    hillM.position.set(0, -6, -68); scene.add(hillM);

    // ---------- lights
    scene.add(new THREE.HemisphereLight(new THREE.Color(night > 0.5 ? "#33405c" : "#dfe8f2"), new THREE.Color("#4a3626"), lerp(1.1, 0.35, night)));
    const day = new THREE.DirectionalLight(new THREE.Color(night > 0.5 ? "#8fa4d0" : "#fff0d8"), lerp(1.6, 0.25, night)); day.position.set(-4, 7, 5); scene.add(day);
    const lamp = new THREE.PointLight(new THREE.Color("#ffcf96"), lerp(6, 10, night), 10, 1.5); lamp.position.set(0, 2.5, 0.6); scene.add(lamp);
    const bellLamp = new THREE.PointLight(new THREE.Color("#ffd9a8"), lerp(1.5, 7, night), 7, 1.6); bellLamp.position.set(0, 5.9, 0.4); scene.add(bellLamp);

    // ---------- materials
    const woodM = track(surfMat("wood", 0.75)), floorM = track(surfMat("floor", 0.7)), stoneM = track(surfMat("stone", 0.9)), plainM = track(surfMat("plain", 0.65));
    const steelM = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 }));
    const winM = track(new THREE.MeshBasicMaterial({ color: night > 0.5 ? "#223150" : "#d9e6ee" }));

    // ---------- the section: tower walls (cut), playing cabin, slab, belfry
    const wood = new Batch(), floor = new Batch(), stone = new Batch(), plain = new Batch(), steel = new Batch(), wins = new Batch();
    const W0 = -2.7, W1 = 2.7, Z0 = -2.7, Z1 = 2.7, H = 3.5, T = 0.6, SL = 0.32, BF = H + SL, BH = 6.4;
    const POCHE = "#2a221c";
    // tower stone shell (outside faces), cut faces at the section plane
    stone.box(W0 - T, -4, Z0 - T, W1 + T, BF + 5.2, Z0, "#cfc4ab");            // north wall (both storeys)
    for (const sx of [-1, 1]) {
      const x0 = sx < 0 ? W0 - T : W1, x1 = sx < 0 ? W0 : W1 + T;
      // cabin storey with a window opening (z −0.55..0.55, y 1.2..2.6)
      stone.box(x0, -4, Z0, x1, 1.2, Z1, "#cfc4ab"); stone.box(x0, 2.6, Z0, x1, BF, Z1, "#cfc4ab");
      stone.box(x0, 1.2, Z0, x1, 2.6, -0.55, "#cfc4ab"); stone.box(x0, 1.2, 0.55, x1, 2.6, Z1, "#cfc4ab");
      wins.box(x0 + T * 0.45, 1.2, -0.55, x1 - T * 0.45, 2.6, 0.55, "#fff");
      plain.box(x0 + T * 0.4, 1.88, -0.55, x1 - T * 0.4, 1.92, 0.55, "#4a3626"); plain.box(x0 + T * 0.4, 1.2, -0.02, x1 - T * 0.4, 2.6, 0.02, "#4a3626");
      // belfry storey: piers between two arched openings
      stone.box(x0, BF, Z0, x1, BF + 1.05, Z1, "#d9cfb8");
      for (const [a, b] of [[Z0, -2.15], [-0.45, 0.45], [2.15, Z1]] as const) stone.box(x0, BF + 1.05, a, x1, BF + 5.2, b, "#d9cfb8");
      // section cut faces (poché)
      plain.box(x0, -4, Z1, x1, BF + 5.2, Z1 + 0.02, POCHE);
    }
    plain.box(W0 - T, -4, Z1, W1 + T, 0, Z1 + 0.02, POCHE);
    // north belfry arches: openings in the north wall above the sill (cut out by drawing piers in front of a hole)
    // (north wall is solid stone; carve the two openings by overlaying sky-coloured "voids" — they read as openings to the backdrop)
    // cabin: floor, panelled north wall with dado, ceiling beams
    floor.box(W0, -0.06, Z0, W1, 0, Z1, "#8a643e");
    wood.box(W0, 0, Z0, W1, 1.0, Z0 + 0.04, "#6e4b2e"); wood.box(W0, 1.0, Z0, W1, H, Z0 + 0.03, "#9a7650");
    for (const sx of [-1, 1]) { const x = sx < 0 ? W0 : W1 - 0.04; wood.box(x, 0, Z0, x + 0.04, 1.0, Z1, "#6e4b2e"); wood.box(x, 1.0, Z0, x + 0.03, 1.2, Z1, "#9a7650"); wood.box(x, 2.6, Z0, x + 0.03, H, Z1, "#9a7650"); wood.box(x, 1.2, Z0, x + 0.03, 2.6, -0.55, "#9a7650"); wood.box(x, 1.2, 0.55, x + 0.03, 2.6, Z1, "#9a7650"); }
    plain.box(W0, 0.98, Z0, W1, 1.02, Z0 + 0.06, "#4a3626");
    // the floor between cabin and belfry, cut back (section) so the bells read above the stand
    wood.box(W0, H, Z0, W1, BF, -1.05, "#7a5a3c"); plain.box(W0, H - 0.02, -1.05, W1, BF + 0.02, -1.03, POCHE);
    for (const sx of [-1, 1]) plain.box(sx < 0 ? W0 - T : W1, H, -1.03, sx < 0 ? W0 : W1 + T, BF, Z1 + 0.02, POCHE);
    plain.box(W0, H - 0.2, -1.6, W1, H, -1.44, "#4a3626");
    // belfry floor + bell frame
    floor.box(W0, BF - 0.02, Z0, W1, BF, -1.05, "#7d6248");
    // ---------- the playing stand (mcgraw.ts): posts, rails, platform, pedals, music rack
    const z0 = STAND_Z, SW = 2.66;
    for (const sx of [-1, 1]) { wood.box(sx * SW / 2 - 0.07, 0, z0 - 0.07, sx * SW / 2 + 0.07, 2.25, z0 + 0.07, "#5a3d28"); wood.box(sx * SW / 2 - 0.06, 0, z0 - 0.07, sx * SW / 2 + 0.06, 0.1, z0 + 0.75, "#5a3d28"); }
    wood.box(-SW / 2, 2.15, z0 - 0.07, SW / 2, 2.28, z0 + 0.07, "#5a3d28"); wood.box(-SW / 2, PIVOT_Y - 0.07, z0 - 0.12, SW / 2, PIVOT_Y - 0.02, z0 + 0.02, "#5a3d28");
    wood.box(-SW / 2, 0.22, z0 - 0.05, SW / 2, 0.3, z0 + 0.05, "#5a3d28"); floor.box(-SW / 2, 0, z0 - 0.3, SW / 2, 0.06, z0 + 0.75, "#6e4b2e");
    for (let i = 0; i < 7; i++) { const x = -SW / 2 + 0.3 + (i * (SW - 0.6)) / 6; wood.box(x - 0.05, 0.24, z0 - 0.05, x + 0.05, 0.29, z0 + 0.62, "#b8946a"); plain.box(x - 0.07, 0.29, z0 + 0.42, x + 0.07, 0.31, z0 + 0.62, "#3a2a1e"); plain.box(x - 0.006, 0.29, z0 + 0.02, x + 0.006, 1.0, z0 + 0.032, "#8f9092"); }
    wood.box(-0.75, 1.45, z0 - 0.06, 0.75, 1.5, z0 + 0.1, "#5a3d28"); wood.box(-0.75, 1.5, z0 - 0.06, 0.75, 2.05, z0 - 0.03, "#5a3d28");
    // bell frame (steel) carrying two rows of bells
    const ROWZ = [-1.7, -2.3], BEAM_Y = BF + 1.5;
    for (const z of ROWZ) steel.box(-2.5, BEAM_Y, z - 0.07, 2.5, BEAM_Y + 0.18, z + 0.07, "#3d4a44");
    for (const x of [-2.5, 2.5]) for (const z of [-2.45, -1.6]) steel.box(x - 0.08, BF, z - 0.08, x + 0.08, BEAM_Y + 0.18, z + 0.08, "#3d4a44");
    steel.box(-2.5, BF + 0.55, -2.5, 2.5, BF + 0.68, -2.4, "#3d4a44");
    // plaque on the west wall
    const plaque = canvasTex(256, 200, (g) => { g.fillStyle = "#e6dcc0"; g.fillRect(0, 0, 256, 200); g.strokeStyle = "#2a241c"; g.lineWidth = 4; g.strokeRect(6, 6, 244, 188); g.fillStyle = "#2a241c"; g.textAlign = "center"; g.font = "40px 'Instrument Serif',Georgia,serif"; g.fillText("CHIMES", 128, 66); g.font = "20px 'DM Sans',sans-serif"; g.fillText("21 bells", 128, 104); g.fillText("Played by hand and foot", 128, 134); g.fillText("Three concerts a day in term", 128, 164); });
    const plaqueM = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.625), track(new THREE.MeshStandardMaterial({ map: track(plaque.t), roughness: 0.8 })));
    plaqueM.position.set(W0 + 0.05, 1.75, -1.6); plaqueM.rotation.y = Math.PI / 2; scene.add(plaqueM);
    // pendant lamp
    // wall lanterns either side of the stand
    for (const sx of [-1, 1]) {
      plain.box(sx * 2.62, 2.18, -1.62, sx * 2.69, 2.22, -1.38, "#26221e");
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.12), track(new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffd9a0").multiplyScalar(1.8), toneMapped: false }))); bulb.position.set(sx * 2.58, 2.06, -1.5); scene.add(bulb);
      plain.box(sx * 2.58 - 0.08, 2.16, -1.58, sx * 2.58 + 0.08, 2.2, -1.42, "#26221e");
    }
    scene.add(wood.mesh(woodM), floor.mesh(floorM), stone.mesh(stoneM), plain.mesh(plainM), steel.mesh(steelM), wins.mesh(winM));
    // arched openings in the north belfry wall (sky voids) with limestone surrounds
    const archShape = (w: number, y0: number, ys: number) => { const s = new THREE.Shape(); s.moveTo(-w / 2, y0); s.lineTo(w / 2, y0); s.lineTo(w / 2, ys); s.absarc(0, ys, w / 2, 0, Math.PI, false); s.lineTo(-w / 2, y0); return s; };
    for (const ax of [-1.3, 1.3]) {
      const sh = archShape(1.7, BF + 1.05, BF + 4.2);
      const v = new THREE.Mesh(new THREE.ShapeGeometry(sh, 16), track(new THREE.MeshBasicMaterial({ color: night > 0.5 ? "#16213a" : "#c3d6e6" })));
      v.position.set(ax, 0, Z0 + 0.005); scene.add(v);
      const ring = new THREE.Mesh(new THREE.ShapeGeometry((() => { const o = archShape(1.92, BF + 0.97, BF + 4.2); o.holes.push(new THREE.Path(sh.getPoints(24).reverse())); return o; })(), 16), track(new THREE.MeshStandardMaterial({ color: "#cfc4aa", roughness: 0.85 })));
      ring.position.set(ax, 0, Z0 + 0.01); scene.add(ring);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.08, 0.3), ring.material); sill.position.set(ax, BF + 1.01, Z0 + 0.15); scene.add(sill);
    }

    // ---------- bells, clappers, wires, levers
    const bellProfile: [number, number][] = [[1, 0], [0.97, 0.04], [0.84, 0.16], [0.68, 0.38], [0.58, 0.62], [0.52, 0.84], [0.4, 0.95], [0.1, 1.0]];
    const bellObjs: { g: THREE.Group; clap: THREE.Group; mat: THREE.MeshStandardMaterial; wave: THREE.Mesh; swing: number; vel: number; flash: number; waveT: number; r: number }[] = [];
    const wireMats: THREE.MeshBasicMaterial[] = [];
    const levers: { g: THREE.Group; ang: number; vel: number; flash: number; mat: THREE.MeshStandardMaterial }[] = [];
    const waveGeo = track(new THREE.RingGeometry(0.9, 1.0, 48));
    for (let i = 0; i < 8; i++) {
      const x = laneX(i) * 1.45, z = ROWZ[i % 2], r = 0.31 - i * 0.019, h = r * 1.55, top = BEAM_Y - 0.06;
      const g = new THREE.Group(); g.position.set(x, top, z); scene.add(g);
      const b = new Batch();
      b.add(new THREE.LatheGeometry(bellProfile.map(([u, v]) => new THREE.Vector2(u * r, -(1 - v) * h)), low ? 14 : 22), i % 3 === 0 ? "#7a6a46" : "#86663a");
      b.add(new THREE.LatheGeometry(bellProfile.slice(0, 6).map(([u, v]) => new THREE.Vector2(u * r * 0.93, -(1 - v) * h * 0.97 - 0.01)), low ? 12 : 18), "#2a2520");
      b.add(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10), "#2b2622", new THREE.Matrix4().makeTranslation(0, 0.02, 0));
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.55, emissive: new THREE.Color(LANE_COL[i]), emissiveIntensity: 0, side: THREE.DoubleSide });
      track(mat); const bm = b.mesh(mat); bm.position.y = -0.0; g.add(bm);
      // lip band in the lane colour so each bell reads with its lever
      const band = new THREE.Mesh(new THREE.TorusGeometry(r * 0.985, 0.014, 6, 32), track(new THREE.MeshStandardMaterial({ color: LANE_COL[i], roughness: 0.5 })));
      band.rotation.x = Math.PI / 2; band.position.y = -h + 0.012; g.add(band);
      const clap = new THREE.Group(); clap.position.y = -0.08; g.add(clap);
      const cb = new Batch(); cb.add(new THREE.CylinderGeometry(0.008, 0.008, h * 0.78, 5), "#2b2622", new THREE.Matrix4().makeTranslation(0, -h * 0.39, 0)); cb.add(new THREE.SphereGeometry(r * 0.17, 10, 8), "#2b2622", new THREE.Matrix4().makeTranslation(0, -h * 0.8, 0));
      clap.add(cb.mesh(plainM));
      const wave = new THREE.Mesh(waveGeo, track(new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffe8b8"), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })));
      wave.position.set(x, top - h * 0.55, z + 0.4); scene.add(wave);
      bellObjs.push({ g, clap, mat, wave, swing: 0, vel: 0, flash: 0, waveT: 9, r });
      // wire from the lever's tail up through the ceiling to the clapper
      const lx = laneX(i), a = new THREE.Vector3(lx, PIVOT_Y + 0.02, z0 + 0.0), bpt = new THREE.Vector3(x, top - h * 0.6, z);
      const wm = track(new THREE.MeshBasicMaterial({ color: "#9a9a96" })); wireMats.push(wm);
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, a.distanceTo(bpt), 4), wm);
      wire.position.copy(a).add(bpt).multiplyScalar(0.5); wire.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bpt.clone().sub(a).normalize()); scene.add(wire);
      // lever: oak bar pivoting at the back rail, turned knob at the player's end
      const lg = new THREE.Group(); lg.position.set(lx, PIVOT_Y, z0 - 0.06); scene.add(lg);
      const lb = new Batch(); lb.box(-0.024, -0.022, 0, 0.024, 0.022, 0.62, "#c9a878");
      lb.add(new THREE.CylinderGeometry(0.042, 0.046, 0.15, 14), "#8a5a34", new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0, 0.68));
      lb.add(new THREE.SphereGeometry(0.046, 14, 8), "#8a5a34", new THREE.Matrix4().makeTranslation(0, 0, 0.755));
      const lmat = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, emissive: new THREE.Color(LANE_COL[i]), emissiveIntensity: 0 }));
      lg.add(lb.mesh(lmat));
      levers.push({ g: lg, ang: 0, vel: 0, flash: 0, mat: lmat });
    }

    // ---------- note highway: backing, lane guides, hit targets, falling notes (instanced)
    const highway = new Batch();
    for (let i = 0; i < 8; i++) highway.box(laneX(i) - 0.004, HIT_Y, LANE_Z - 0.02, laneX(i) + 0.004, TOP_Y, LANE_Z - 0.015, "#f3efe7");
    highway.box(-1.25, HIT_Y - 0.006, LANE_Z - 0.01, 1.25, HIT_Y + 0.006, LANE_Z - 0.005, "#f3efe7");
    const guideMat = track(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false }));
    scene.add(highway.mesh(guideMat));
    const shadeTex = canvasTex(4, 128, (g) => { const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, "rgba(14,10,8,0)"); gr.addColorStop(0.25, "rgba(14,10,8,0.42)"); gr.addColorStop(1, "rgba(14,10,8,0.5)"); g.fillStyle = gr; g.fillRect(0, 0, 4, 128); });
    const shadeM = new THREE.Mesh(new THREE.PlaneGeometry(2.56, TOP_Y - HIT_Y + 0.5), track(new THREE.MeshBasicMaterial({ map: track(shadeTex.t), transparent: true, depthWrite: false })));
    shadeM.position.set(0, (TOP_Y + HIT_Y) / 2 + 0.2, LANE_Z - 0.03); scene.add(shadeM);
    const targets: THREE.Mesh[] = [];
    const tgGeo = track(new THREE.RingGeometry(0.085, 0.11, 32));
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(tgGeo, track(new THREE.MeshBasicMaterial({ color: new THREE.Color(LANE_COL[i]).lerp(new THREE.Color("#ffffff"), 0.35), transparent: true, opacity: 0.85, depthWrite: false })));
      m.position.set(laneX(i), HIT_Y, LANE_Z); scene.add(m); targets.push(m);
    }
    const NOTE_MAX = 96;
    const noteGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.04, 24); noteGeo.rotateX(Math.PI / 2);
    const notesMesh = new THREE.InstancedMesh(noteGeo, track(new THREE.MeshBasicMaterial({ color: "#ffffff" })), NOTE_MAX); notesMesh.frustumCulled = false; scene.add(notesMesh);
    const rimGeo = new THREE.TorusGeometry(0.1, 0.016, 6, 24);
    const rimMesh = new THREE.InstancedMesh(rimGeo, track(new THREE.MeshBasicMaterial({ color: "#fff6e0" })), NOTE_MAX); rimMesh.frustumCulled = false; scene.add(rimMesh);
    track(noteGeo); track(rimGeo);
    const laneCols = LANE_COL.map((c) => new THREE.Color(c)), missCol = new THREE.Color("#6b625a"), tmpC = new THREE.Color(), tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3();
    // burst sparks at the target on a hit
    const sparks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.022), track(new THREE.MeshBasicMaterial({ color: "#ffe8b8" })), 80); sparks.frustumCulled = false; scene.add(sparks); track(sparks.geometry);
    const sp = Array.from({ length: 80 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 })); let spI = 0;
    const burst = (x: number, y: number, n: number, col: string) => { for (let k = 0; k < n; k++) { const s = sp[spI = (spI + 1) % sp.length]; s.p.set(x, y, LANE_Z + 0.02); const a = Math.random() * Math.PI * 2, m = 0.6 + Math.random() * 1.2; s.v.set(Math.cos(a) * m, Math.sin(a) * m + 0.6, 0.2); s.life = 1; sparks.setColorAt(spI, tmpC.set(col).lerp(new THREE.Color("#fff"), 0.5)); } if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true; };

    // music-rack sheet with the current tune's title and its first notes on a staff
    const sheet = canvasTex(512, 200, () => {});
    const drawSheet = (ti: number) => {
      const g = sheet.g, tune = TUNES[ti]; g.fillStyle = "#f4efe0"; g.fillRect(0, 0, 512, 200); g.fillStyle = "#2a241c"; g.textAlign = "center"; g.font = "32px 'Instrument Serif',Georgia,serif"; g.fillText(tune.title, 256, 40);
      g.strokeStyle = "#2a241c"; g.lineWidth = 1.5; for (let s = 0; s < 2; s++) for (let l = 0; l < 5; l++) { g.beginPath(); g.moveTo(24, 74 + s * 64 + l * 9); g.lineTo(488, 74 + s * 64 + l * 9); g.stroke(); }
      let k = 0; for (const [ln] of tune.notes) { if (ln < 0) continue; if (k >= 32) break; const s = Math.floor(k / 16), x = 46 + (k % 16) * 28, y = 74 + s * 64 + 36 - ln * 4.5; g.beginPath(); g.ellipse(x, y, 5.5, 4, -0.3, 0, Math.PI * 2); g.fill(); g.fillRect(x + 4.5, y - 26, 1.5, 26); k++; }
      sheet.t.needsUpdate = true;
    };
    drawSheet(0);
    const sheetM = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.55), track(new THREE.MeshStandardMaterial({ map: track(sheet.t), roughness: 0.9 })));
    sheetM.position.set(0, 1.78, z0 - 0.025); sheetM.rotation.x = -0.12; scene.add(sheetM);

    // ---------- HUD
    // first time at the stand: Enter / Space / the 12 s idle pick choose Easy (afterwards Normal)
    let firstTime = true; try { firstTime = !localStorage.getItem("gt_chimes_played"); } catch { /* private mode */ }
    const root = document.createElement("div"); root.className = "ch-root"; ctx.hud.appendChild(root);
    root.innerHTML = `<style>${CSS}</style><div class="ch-prog"><i></i></div>
      <div class="ch-tl"><div class="ch-k">McGraw Tower · Playing Cabin</div><div class="ch-t">The Chimes</div><div class="ch-s">21 bells · played by hand</div></div>
      <div class="ch-card"><span>Score</span><b>0</b><span class="ch-cb">&nbsp;</span></div>
      <div class="ch-pop"></div><div class="ch-combo"></div><div class="ch-count"></div><div class="ch-next"><small>Next</small><b></b></div>
      <div class="ch-pick"><h3>Take the stand</h3><p>Notes fall toward the levers. Pull each one as its note reaches the line — the bell above rings.</p>
        <div class="row"><div class="opt"><b>Easy</b><span>${firstTime ? "Recommended first time · " : ""}Slower, fewer notes</span></div><div class="opt"><b>Normal</b><span>Every note, full tempo</span></div></div></div>`;
    const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
    const elTitle = $(".ch-t"), elSub = $(".ch-s"), elScore = $(".ch-card b"), elCb = $(".ch-cb"), elPop = $(".ch-pop"), elCombo = $(".ch-combo"), elCount = $(".ch-count"), elNext = $(".ch-next"), elNextB = $(".ch-next b"), elProg = $(".ch-prog i"), elPick = $(".ch-pick");
    const keyEls = MIDI.map((_, i) => { const d = document.createElement("div"); d.className = "ch-key"; d.innerHTML = ctx.input.touch ? `<small>${NAMES[i]}</small>` : `<b>${KEYL[i]}</b><small>${NAMES[i]}</small>`; root.appendChild(d); return d; });
    const bEasy = ctx.button("easy", "Easy", "1"), bNorm = ctx.button("normal", "Normal", "2");
    root.querySelectorAll<HTMLElement>(".ch-pick .opt").forEach((o, i) => o.addEventListener("pointerdown", (e) => { e.stopPropagation(); choose(i === 0); }));

    // ---------- state
    let phase: "pick" | "count" | "play" | "end" = "pick", phaseT = 0, songT = -3, easy = false, finished = false;
    let notes: Note[] = [], sections: { t: number; tune: number }[] = [], endT = 0, nextIdx = 0, curTune = -1;
    let combo = 0, maxCombo = 0, sum = 0, strays = 0, perfect = 0, great = 0, good = 0, miss = 0, nPlay = 0, rung = 0, popT = 9, beat = 0.6, lastCount = 99;
    const W = () => (easy ? CHIME_WINDOWS.easy : CHIME_WINDOWS.normal);
    const LEAD = () => (easy ? 2.6 : 2.1);
    const warmEnd = () => sections[1]?.t ?? 0; // warm-up presses / misses cost nothing
    const screen: number[] = new Array(8).fill(0), cueIn: number[] = new Array(8).fill(9);

    function build() {
      notes = []; sections = []; let t = 0;
      TUNES.forEach((tune, ti) => {
        const spb = 60 / tune.bpm[easy ? 1 : 0];
        if (ti > 0) t += spb * 3; // breath between tunes
        sections.push({ t, tune: ti });
        for (const [lane, beats] of tune.notes) {
          if (lane >= 0) notes.push({ t, lane, ghost: easy && beats < 0.5, judged: false, hit: 0, tune: ti, warm: !!tune.warm });
          t += beats * spb;
        }
      });
      endT = t + 1.2; nPlay = notes.filter((n) => !n.ghost && !n.warm).length; beat = 60 / TUNES[0].bpm[easy ? 1 : 0];
    }
    function choose(e: boolean) {
      if (phase !== "pick") return;
      easy = e; bells.resume(); build(); try { localStorage.setItem("gt_chimes_played", "1"); } catch { /* ignore */ } phase = "count"; phaseT = 0; songT = -beat * 4 - 0.6; elPick.style.opacity = "0";
      bEasy.style.display = bNorm.style.display = "none"; ctx.sfx("tick");
    }
    const pop = (txt: string, col: string) => { elPop.textContent = txt; elPop.style.color = col; popT = 0; };
    function ring(lane: number, vel: number) {
      bells.strike(MIDI[lane], vel);
      const b = bellObjs[lane]; b.vel += 0.9 * vel; b.flash = 1; b.waveT = 0; wireMats[lane].color.set("#ffe8b8");
      const l = levers[lane]; l.vel -= 9; l.flash = 1;
    }
    function judge(n: Note, dt: number) {
      const w = W(), a = Math.abs(dt); n.judged = true;
      let txt: string, col: string, s: number;
      if (a <= w.p) { s = CHIME_CREDIT.p; txt = "Perfect"; col = "#fbe3a0"; }
      else if (a <= w.g) { s = CHIME_CREDIT.g; txt = "Great"; col = "#ffffff"; }
      else { s = CHIME_CREDIT.o; txt = dt < 0 ? "A bit early" : "A bit late"; col = "#e9d8c0"; }
      n.hit = s;
      if (n.warm) { pop(txt, col); burst(laneX(n.lane), HIT_Y, 5, LANE_COL[n.lane]); ring(n.lane, 0.75 + 0.25 * s); return; } // warm-up: feedback only
      if (s >= 1) perfect++; else if (s >= CHIME_CREDIT.g) great++; else good++;
      sum += s; rung++; combo++; maxCombo = Math.max(maxCombo, combo);
      pop(txt, col); burst(laneX(n.lane), HIT_Y, s >= 1 ? 10 : 5, LANE_COL[n.lane]);
      ring(n.lane, 0.75 + 0.25 * s);
    }
    function pull(lane: number) {
      if (phase === "pick") return;
      const l = levers[lane]; keyEls[lane].classList.add("on"); setTimeout(() => keyEls[lane].classList.remove("on"), 110);
      if (phase !== "play" && !(phase === "count" && songT > -W().o)) { ring(lane, 0.5); return; }
      const w = W(); let best: Note | null = null, bd = 9;
      for (const n of notes) { if (n.judged || n.ghost || n.lane !== lane) continue; const d = songT - n.t; if (d < -w.o) break; if (Math.abs(d) <= w.o && Math.abs(d) < bd) { bd = Math.abs(d); best = n; } }
      if (best) judge(best, songT - best.t);
      else {
        ring(lane, 0.5);
        if (songT < warmEnd()) return; // warm-up: free
        // a press on the wrong lever while a note is due elsewhere says so (the right lever lights up), else "Off the beat"
        const due = notes.find((n) => !n.judged && !n.ghost && Math.abs(songT - n.t) <= w.o);
        strays++; combo = 0; pop(due ? `Wrong lever · ${NAMES[due.lane]}` : "Off the beat", "#f2b8a8");
        if (due) levers[due.lane].flash = 1;
      }
    }

    let lastTap = -1;
    const off = ctx.input.onPress((code) => {
      if (code === "Btn:easy" || code === "Digit1" || code === "Numpad1") { choose(true); return; }
      if (phase === "pick" && (code === "Enter" || code === "Space")) { choose(firstTime); return; }
      if (code === "Btn:normal" || code === "Digit2" || code === "Numpad2") { choose(false); return; }
      bells.resume();
      const k = KEYS.indexOf(code); if (k >= 0) { pull(k); return; }
      if (code === "Tap" && phase !== "pick") {
        if (performance.now() - lastTap < 25) return; lastTap = performance.now();
        const px = ctx.input.pointer.x; let bi = -1, bd = 9;
        for (let i = 0; i < 8; i++) { const d = Math.abs(px - screen[i]); if (d < bd) { bd = d; bi = i; } }
        const sp2 = Math.abs(screen[1] - screen[0]); if (bi >= 0 && bd < sp2 * 1.2) pull(bi);
      }
    });

    function finishRun() {
      if (finished) return; finished = true;
      const acc = clamp((sum - CHIME_CREDIT.stray * strays) / Math.max(1, nPlay), 0, 1), pct = Math.round(acc * 100);
      const score = clamp(Math.round((4000 * acc + (1000 * maxCombo) / Math.max(1, nPlay)) * (easy ? 0.8 : 1)), 0, 5000);
      const grade = acc >= 0.95 ? "Chimesmaster" : acc >= 0.85 ? "Encore!" : acc >= 0.7 ? "A fine concert" : acc >= 0.5 ? "Ringing true" : "Off the beam";
      // no instant fail, partial credit: ringing half the notes (any timing) passes; timing and combos make the score
      ctx.finish({ score, passed: rung >= Math.ceil(nPlay * CHIME_PASS), display: `${pct}% · ${grade}`, stats: [["Bells rung", `${rung} of ${nPlay}`], ["Perfect", `${perfect}`], ["Best combo", `${maxCombo}`], ["Part", easy ? "Easy" : "Normal"]] });
    }

    const camT = new THREE.Vector3(), camL = new THREE.Vector3(0, 3.02, STAND_Z); let shake = 0, pickT = 0;
    function update(dtRaw: number) {
      const dt = Math.min(dtRaw, 0.05); phaseT += dt; popT += dt;
      if (phase === "pick") { pickT += dt; if (pickT > 12) choose(firstTime); }
      if (phase === "count" || phase === "play") songT += dt;
      if (phase === "count") {
        const k = Math.ceil(-songT / beat - 0.15);
        if (songT < -0.15 && k <= 4 && k !== lastCount) { lastCount = k; if (k <= 3 && k >= 1) { elCount.textContent = String(k); elCount.style.opacity = "1"; bells.knock(); ctx.sfx("tick"); } }
        if (songT >= -0.4) { elCount.style.opacity = "0"; }
        if (songT >= 0) phase = "play";
      }
      // section titles + "next" card
      if (phase === "play" || phase === "count") {
        let si = 0; for (let i = 0; i < sections.length; i++) if (songT >= sections[i].t - 1.2) si = i;
        if (si !== curTune) { curTune = si; const tune = TUNES[si]; elTitle.textContent = tune.title; elSub.textContent = tune.sub; drawSheet(si); beat = 60 / tune.bpm[easy ? 1 : 0]; if (si > 0) ctx.sfx("good"); }
        const nx = sections.find((s) => s.t > songT && s.t - songT < 3.2 && s.tune > 0);
        elNext.style.opacity = nx ? "1" : "0"; if (nx) elNextB.textContent = TUNES[nx.tune].title;
        elProg.style.width = `${clamp(songT / endT, 0, 1) * 100}%`;
      }
      // auto-ring ghost notes (Easy), judge misses
      if (phase === "play") {
        const w = W();
        for (let i = nextIdx; i < notes.length; i++) {
          const n = notes[i]; if (n.t > songT + 0.05) break;
          if (n.ghost && !n.judged && songT >= n.t) { n.judged = true; ring(n.lane, 0.6); }
          if (!n.judged && songT - n.t > w.o) { n.judged = true; n.hit = -1; if (n.warm) continue; miss++; combo = 0; pop(`Missed ${NAMES[n.lane]}`, "#f2b8a8"); }
        }
        while (nextIdx < notes.length && notes[nextIdx].judged && notes[nextIdx].t < songT - 1) nextIdx++;
        if (songT >= endT) { phase = "end"; phaseT = 0; ctx.sfx("cheer"); const acc = (sum - CHIME_CREDIT.stray * strays) / Math.max(1, nPlay); pop(acc >= 0.85 ? "Bravo!" : acc >= 0.5 ? "Well rung" : "Keep practising", "#fbe3a0"); elNext.style.opacity = "0"; }
      }
      if (phase === "end" && phaseT > 2.6) finishRun();

      // notes
      let k = 0; const lead = LEAD();
      for (let i = nextIdx; i < notes.length && k < NOTE_MAX; i++) {
        const n = notes[i], dtn = n.t - songT; if (dtn > lead) break;
        if (n.ghost || n.hit > 0) continue;
        const y = HIT_Y + (dtn / lead) * (TOP_Y - HIT_Y); if (y < 0.55) continue;
        const sc = clamp((TOP_Y + 0.05 - y) / 0.25, 0, 1);
        tmpM.compose(tmpV.set(laneX(n.lane), y, LANE_Z), tmpQ.identity(), tmpS.set(sc, sc, sc));
        notesMesh.setMatrixAt(k, tmpM); rimMesh.setMatrixAt(k, tmpM);
        notesMesh.setColorAt(k, n.hit < 0 ? missCol : tmpC.copy(laneCols[n.lane]).multiplyScalar(dtn < 0.25 && dtn > -0.1 ? 1.25 : 1));
        k++;
      }
      notesMesh.count = k; rimMesh.count = k; notesMesh.instanceMatrix.needsUpdate = true; rimMesh.instanceMatrix.needsUpdate = true; if (notesMesh.instanceColor) notesMesh.instanceColor.needsUpdate = true;
      // sparks
      let si2 = 0;
      for (let i = 0; i < sp.length; i++) { const s = sp[i]; if (s.life <= 0) { tmpM.makeScale(0, 0, 0); sparks.setMatrixAt(i, tmpM); continue; } s.life -= dt * 2.2; s.v.y -= 4 * dt; s.p.addScaledVector(s.v, dt); tmpM.compose(s.p, tmpQ.setFromAxisAngle(tmpV.set(0, 0, 1), s.life * 6), tmpS.setScalar(Math.max(0, s.life))); sparks.setMatrixAt(i, tmpM); si2++; }
      sparks.instanceMatrix.needsUpdate = true;
      // levers, bells, wires, targets
      cueIn.fill(9); for (let i = nextIdx; i < notes.length; i++) { const n = notes[i], d = n.t - songT; if (d > 0.6) break; if (!n.judged && !n.ghost && d > -0.1) cueIn[n.lane] = Math.min(cueIn[n.lane], Math.max(0, d)); }
      for (let i = 0; i < 8; i++) {
        const l = levers[i]; l.vel += (-l.ang * 160 - l.vel * 16) * dt; l.ang += l.vel * dt; l.ang = Math.max(-0.32, l.ang); l.g.rotation.x = -l.ang;
        l.flash = Math.max(0, l.flash - dt * 4); l.mat.emissiveIntensity = l.flash * 0.6;
        const b = bellObjs[i]; b.vel += (-b.swing * 30 - b.vel * 1.6) * dt; b.swing += b.vel * dt; b.g.rotation.x = b.swing * 0.12; b.g.rotation.z = b.swing * 0.04;
        b.clap.rotation.x = clamp(b.flash * 1.4 - 0.25, 0, 1) * 0.5; b.flash = Math.max(0, b.flash - dt * 1.4); b.mat.emissiveIntensity = b.flash * 0.45;
        b.waveT += dt; const wk = b.waveT / 1.3; (b.wave.material as THREE.MeshBasicMaterial).opacity = wk < 1 ? (1 - wk) * 0.5 : 0; b.wave.scale.setScalar(b.r * (1 + wk * 2.4));
        wireMats[i].color.lerp(tmpC.set("#9a9a96"), 1 - Math.exp(-dt * 6));
        // cue: the target ring (and its key label) swells as this lever's next note closes in (0.6 s), so you know which to pull
        const cue = cueIn[i] < 0.6 ? 1 - cueIn[i] / 0.6 : 0;
        const tg = targets[i]; tg.scale.setScalar(1 + l.flash * 0.35 + cue * 0.45); (tg.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.max(l.flash, cue) * 0.45;
        keyEls[i].classList.toggle("cue", cue > 0.35);
      }
      // camera: frame the stand (levers to bells) for any aspect
      const fov = 50, aspect = camera.aspect, tv = Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const portrait = aspect < 0.8, dV = (portrait ? 3.3 : 2.95) / tv, dH = 1.45 / (tv * aspect), d = Math.max(dV, dH);
      shake = Math.max(0, shake - dt * 3);
      camT.set(0.12 * Math.sin(phaseT * 0.3), 3.1 + (portrait ? 0.22 : 0) + 0.03 * Math.sin(phaseT * 0.5), STAND_Z + d); camL.y = portrait ? 3.24 : 3.02;
      camera.fov = fov; camera.position.copy(camT); camera.lookAt(camL); camera.updateProjectionMatrix();
      // project levers to the screen for taps + key labels
      for (let i = 0; i < 8; i++) {
        tmpV.set(laneX(i), HIT_Y, LANE_Z).project(camera); screen[i] = tmpV.x;
        const kl = keyEls[i]; kl.style.left = `${(tmpV.x * 0.5 + 0.5) * 100}%`;
        tmpV.set(laneX(i), PIVOT_Y - 0.18, LANE_Z + 0.2).project(camera); kl.style.top = `${(-tmpV.y * 0.5 + 0.5) * 100}%`;
      }
      tmpV.set(0, HIT_Y + 1.1, LANE_Z).project(camera); elPop.style.top = `${(-tmpV.y * 0.5 + 0.5) * 100}%`;
      tmpV.set(0, HIT_Y + 0.32, LANE_Z).project(camera); elCombo.style.top = `${(-tmpV.y * 0.5 + 0.5) * 100}%`;
      // HUD
      const acc = nPlay ? clamp((sum - CHIME_CREDIT.stray * strays) / nPlay, 0, 1) : 0;
      elScore.textContent = String(Math.round((4000 * acc + (1000 * maxCombo) / Math.max(1, nPlay)) * (easy ? 0.8 : 1)));
      elCb.textContent = combo >= 2 ? `Combo ×${combo}` : " ";
      elCombo.textContent = combo >= 5 ? `${combo} in a row` : "";
      const pk = clamp(popT / 0.7, 0, 1); elPop.style.opacity = String(pk < 1 ? 1 - pk * pk : 0); elPop.style.transform = `translate(-50%,-50%) scale(${1 + 0.22 * (1 - Math.min(1, popT * 7))}) translateY(${-pk * 18}px)`;
      void si2; void good; void great; void miss;
      const up: [number, number][] = []; for (let i = nextIdx; i < notes.length && up.length < 6; i++) { const n = notes[i]; if (!n.judged && !n.ghost) up.push([n.lane, n.t]); }
      qa({ phase, songT, up, screen: screen.slice(), acc, part: easy ? "easy" : "normal", judge: { perfect, great, good, miss, strays, rung, nPlay } });
    }

    // scripted bot (dev harness ?auto=1)
    let botI = 0;
    const autoplay = (_dt: number): string[] => {
      if (phase === "pick") return pickT > 0.8 ? ["Btn:normal"] : [];
      const out: string[] = [];
      while (botI < notes.length && (notes[botI].ghost || notes[botI].t <= songT + 0.01)) { const n = notes[botI++]; if (!n.ghost && Math.abs(songT - n.t) < 0.12) out.push(KEYS[n.lane]); }
      return out;
    };

    const run: ActivityRun & { autoplay: typeof autoplay } = {
      scene, camera, update, autoplay,
      // the camera (and the lever key labels) are placed by update(); the opening frames the whole tower section first
      entry: { settle: () => update(0), establish: { pos: { x: 0, y: 6.6, z: STAND_Z + 15.5 }, look: { x: 0, y: 4.1, z: STAND_Z }, fov: 50 } },
      dispose() {
        off(); root.remove(); bells.close();
        scene.traverse((o) => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); });
        for (const d of own) d.dispose(); notesMesh.dispose(); rimMesh.dispose(); sparks.dispose();
      },
    };
    return run;
  },
};

/** Shared with world audio (audio/ambient.ts) so the tower plays the same encoding campus-wide. */
export const CHIME_MIDI = MIDI;
export const ALMA_MATER: [number, number][] = [...A1, ...A2];
export const ALMA_BPM = 72;
export default chimes;
