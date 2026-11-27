// Stub harness for one activity: /dev/game-swim_test.html  (?auto=1 scripted bot, ?skip=<s> fast-forward, ?touch=1, ?night=1, ?seed=n)
// Also used by game-chimes.ts. Fakes ActivityContext; renders run.scene/run.camera.
import * as THREE from "three";
import type { Activity, ActivityContext, ActivityResult } from "../activities/types";
import swim from "../activities/games/swim_test";

export function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

let ac: AudioContext | null = null;
function blip(kind: string) {
  try {
    ac ??= new AudioContext(); const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    const f: Record<string, number> = { tick: 900, good: 660, bad: 160, whistle: 2800, splash: 220, cheer: 440, crowd: 300 };
    o.type = kind === "bad" ? "square" : kind === "whistle" ? "sine" : "triangle"; o.frequency.value = f[kind] ?? 500;
    g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === "whistle" ? 0.6 : 0.18));
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.7);
  } catch { /* ignore */ }
}

export async function harness(act: Activity) {
  const q = new URLSearchParams(location.search);
  const canvas = document.createElement("canvas"); document.body.appendChild(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  const hud = document.createElement("div"); hud.className = "gt-hud"; hud.style.cssText = "position:fixed;inset:0;pointer-events:none"; document.body.appendChild(hud);
  const bar = document.createElement("div"); bar.style.cssText = "position:fixed;left:0;right:0;bottom:calc(14px + env(safe-area-inset-bottom));display:flex;justify-content:space-between;gap:12px;padding:0 14px;pointer-events:none;z-index:5"; document.body.appendChild(bar);
  const keys = new Set<string>(), cbs = new Set<(c: string) => void>();
  const fire = (c: string) => { for (const f of [...cbs]) f(c); };
  addEventListener("keydown", (e) => { if (e.repeat) return; keys.add(e.code); fire(e.code); });
  addEventListener("keyup", (e) => keys.delete(e.code));
  const pointer = { x: 0, y: 0, down: false };
  const setP = (e: PointerEvent) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = -(e.clientY / innerHeight) * 2 + 1; };
  canvas.addEventListener("pointerdown", (e) => { setP(e); pointer.down = true; fire("Tap"); });
  addEventListener("pointermove", setP); addEventListener("pointerup", () => (pointer.down = false));
  const stick = { x: 0, y: 0 };
  let done = false;
  const look = { night: Number(q.get("night") ?? 0), sunDir: new THREE.Vector3(0.45, 0.62, 0.64).normalize(), snow: 0, wet: 0, season: 4 as const, time: 0 };
  const seed = Number(q.get("seed") ?? 7);
  const ctx: ActivityContext = {
    renderer, hud,
    input: { keys, onPress(cb) { cbs.add(cb); return () => cbs.delete(cb); }, pointer, stick, touch: q.has("touch") || "ontouchstart" in window },
    button(id, label, keyHint) {
      const b = document.createElement("button"); b.innerHTML = `${label}${keyHint ? ` <small style="opacity:.6">${keyHint}</small>` : ""}`;
      b.style.cssText = "pointer-events:auto;min-width:120px;height:64px;border-radius:32px;border:0;background:rgba(30,31,27,.82);color:#fff;font:600 17px 'DM Sans',sans-serif;touch-action:none";
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); fire("Btn:" + id); });
      bar.appendChild(b); return b;
    },
    rand: mulberry32(seed), seed, look, quality: q.get("q") === "low" ? "low" : "high", data: {},
    sfx: (k) => { if (!q.has("auto")) blip(k.startsWith("chime") ? "good" : k); },
    finish(r: ActivityResult) {
      if (done) return; done = true; console.log("FINISH", JSON.stringify(r)); (window as any).__result = r;
      const d = document.createElement("div"); d.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);background:#f3efe7;color:#1e1f1b;padding:18px 24px;border-radius:6px;font:16px 'DM Sans';z-index:9;min-width:240px";
      d.innerHTML = `<div style="font:34px 'Instrument Serif',serif">${r.display}</div><div>score ${r.score} · ${r.passed ? "passed" : "failed"}</div>${(r.stats ?? []).map(([a, b]) => `<div><b>${a}</b> ${b}</div>`).join("")}`;
      document.body.appendChild(d);
    },
  };
  const run = await act.start(ctx);
  (window as any).__run = run;
  const bot = q.has("auto") ? ((run as any).autoplay as ((dt: number) => string[]) | undefined) : undefined;
  const step = (dt: number) => { if (bot) for (const c of bot(dt)) fire(c); look.time += dt; run.update(dt); };
  const skip = Number(q.get("skip") ?? 0);
  for (let t = 0; t < skip; t += 1 / 60) step(1 / 60);
  const resize = () => { renderer.setSize(innerWidth, innerHeight); run.camera.aspect = innerWidth / innerHeight; run.camera.updateProjectionMatrix(); };
  resize(); addEventListener("resize", resize);
  let last = performance.now();
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    step(dt); renderer.render(run.scene, run.camera); requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

if (location.pathname.includes("game-swim_test")) void harness(swim);
