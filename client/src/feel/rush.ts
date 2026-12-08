/**
 * Air rush (docs/GAME-IMPROVEMENT-PLAN.md A11): the sound of moving air while you ride the scooter, a bike or the
 * gorge glider. It follows your own speed only (silent at a jog, full at ~18 m/s): it is not the ambient wind bed,
 * which stays off (owner). Looped noise → band-pass (brighter as you go faster) → low-pass → gain, on the world
 * audio's context (audio/ambient.ts fxBus: no second AudioContext), through the master volume / mute. The nodes are
 * made on the first ride and released after a few silent seconds. `?norush` switches it off. No music.
 */
let noise: AudioBuffer | null = null;
function loopNoise(ctx: AudioContext) {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise;
  // 2 s of pink-ish noise (a one-pole low-pass on white), looped
  const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  let y = 0;
  for (let i = 0; i < n; i++) { y = 0.85 * y + 0.15 * (Math.random() * 2 - 1); d[i] = y * 2.4; }
  return (noise = b);
}

export interface RushHost {
  /** The world audio's context + an output (fxBus), null before the first gesture. */
  audio(): { ctx: AudioContext; out: AudioNode } | null;
  /** Current speed (m/s) when on the scooter / a bike / the glider; 0 on foot, indoors or in a minigame. */
  speed(): number;
}

export const rushOn = typeof location === "undefined" || !new URLSearchParams(location.search).has("norush");
/** Speed (m/s) where the rush starts and where it is full. Walk 2.8, sprint 7.8, glider 11, bike ≤16, scooter 20. */
export const RUSH = { from: 4, full: 18, gain: 0.22 } as const;
/** 0..1 loudness for a speed (pure; QA checks the curve). */
export const rushLevel = (v: number) => { const k = Math.max(0, Math.min(1, (v - RUSH.from) / (RUSH.full - RUSH.from))); return k * Math.sqrt(k); };
/** QA (scripts/qa/feel_fx.cjs / audio.cjs): the last level, filter frequency, node builds. */
export const rushStats = { on: rushOn, speed: 0, level: 0, freq: 0, builds: 0, live: false };

let host: RushHost | null = null;
let nodes: { ctx: AudioContext; src: AudioBufferSourceNode; bp: BiquadFilterNode; lp: BiquadFilterNode; g: GainNode } | null = null;
let quietT = 0, t = 0, acc = 0;

export function setupRush(h: RushHost) { if (rushOn) host = h; }

function build(a: { ctx: AudioContext; out: AudioNode }) {
  const { ctx, out } = a;
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = loopNoise(ctx); src.loop = true;
  bp.type = "bandpass"; bp.Q.value = 0.7; bp.frequency.value = 400;
  lp.type = "lowpass"; lp.frequency.value = 2600;
  g.gain.value = 0;
  src.connect(bp).connect(lp).connect(g).connect(out); src.start();
  nodes = { ctx, src, bp, lp, g }; rushStats.builds++; rushStats.live = true;
}
function release() {
  if (!nodes) return;
  try { nodes.src.stop(); nodes.src.disconnect(); nodes.g.disconnect(); } catch { /* ignore */ }
  nodes = null; rushStats.live = false;
}

/** Per frame. Parameters are set at ~20 Hz with smoothing (setTargetAtTime), so this stays cheap. */
export function rushTick(dt: number) {
  if (!host) return;
  t += dt; acc += dt; if (acc < 0.05) return; acc = 0;
  const v = host.speed(), k = rushLevel(v);
  rushStats.speed = v; rushStats.level = k;
  if (k <= 0.001) {
    if (nodes) { nodes.g.gain.setTargetAtTime(0, nodes.ctx.currentTime, 0.12); quietT += 0.05; if (quietT > 3) release(); }
    return;
  }
  quietT = 0;
  const a = host.audio(); if (!a) return;
  if (nodes && nodes.ctx !== a.ctx) release();
  if (!nodes) build(a);
  const n = nodes!, now = n.ctx.currentTime;
  // a slow, irregular flutter so it reads as air moving past, not a steady hiss
  const flutter = 1 + 0.12 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 1);
  const freq = (380 + 1500 * k) * flutter;
  n.bp.frequency.setTargetAtTime(freq, now, 0.15);
  n.lp.frequency.setTargetAtTime(1800 + 3200 * k, now, 0.2);
  n.g.gain.setTargetAtTime(RUSH.gain * k * flutter, now, 0.18);
  rushStats.freq = Math.round(freq);
}

export const rushDebug = () => ({ ...rushStats });
