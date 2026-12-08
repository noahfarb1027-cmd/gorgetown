/**
 * Big Red Bikes — small synthesized sounds on their own AudioContext (started on the first ring / shift, which always
 * follows a key press): the bell (two inharmonic partials, a quick double "ding-ding"), a gear click, a soft thud on a
 * bump, and the freewheel's ticking while coasting. Honours Phone → Settings sound (audio/settings.ts).
 */
import { soundSettings } from "../audio/settings";
import { bump } from "../feel/juice";

let ctx: AudioContext | null = null, out: GainNode | null = null;
function ac(): AudioContext | null {
  if (ctx) { if (ctx.state === "suspended") ctx.resume().catch(() => {}); return ctx; }
  try {
    const C = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C(); out = ctx.createGain(); out.gain.value = soundSettings.gain; out.connect(ctx.destination);
    soundSettings.on(() => { if (out && ctx) out.gain.setTargetAtTime(soundSettings.gain, ctx.currentTime, 0.05); });
  } catch { ctx = null; }
  return ctx;
}

/** Bell: `vol` 0..1 (distance falloff for other riders), `pan` −1..1. */
export function bell(vol = 1, pan = 0) {
  const c = ac(); if (!c || !out || vol <= 0.01) return;
  const p = c.createStereoPanner ? c.createStereoPanner() : null;
  if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(out); }
  const dst = p ?? out;
  for (const [dt, v] of [[0, 1], [0.17, 0.85]] as const) {
    const t = c.currentTime + dt;
    for (const [f, a, d] of [[2310, 0.22, 0.9], [3720, 0.09, 0.5], [5380, 0.04, 0.25]] as const) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * v * vol, t + 0.004); g.gain.exponentialRampToValueAtTime(1e-4, t + d);
      o.connect(g); g.connect(dst); o.start(t); o.stop(t + d + 0.05);
    }
  }
}

function noiseBurst(dur: number, freq: number, q: number, vol: number, at = 0) {
  const c = ac(); if (!c || !out) return;
  const n = Math.max(1, Math.floor(c.sampleRate * dur)), buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = buf; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol;
  s.connect(f); f.connect(g); g.connect(out); s.start(c.currentTime + at);
}
/** Gear change: a short metallic click. */
export function click() { noiseBurst(0.035, 3800, 6, 0.35); noiseBurst(0.03, 2400, 5, 0.2, 0.05); }
/** Bump into something: a dull thud (and the camera shake + buzz, feel/juice.ts). */
export function thud(k = 1) { bump(k); noiseBurst(0.16, 160, 1.2, 0.8 * Math.min(1, k)); noiseBurst(0.05, 900, 2, 0.15 * k); }
/** Kickstand / dock latch: a clack. */
export function clack() { noiseBurst(0.05, 1500, 4, 0.3); }

/** Freewheel ticks while coasting: call every frame with the wheel speed (rad/s) and whether pedalling. */
let tickAcc = 0;
export function freewheel(dt: number, wheelRate: number, coasting: boolean) {
  if (!ctx || !coasting || wheelRate < 2) { tickAcc = 0; return; }
  // a pawl clicks ~ 18 times per wheel turn, but quietly and rate-limited (never a buzz)
  tickAcc += dt * Math.min(40, (wheelRate / (Math.PI * 2)) * 18);
  if (tickAcc >= 1) { tickAcc = tickAcc >= 3 ? 0 : tickAcc - 1; noiseBurst(0.008, 5200, 8, 0.05); }
}
