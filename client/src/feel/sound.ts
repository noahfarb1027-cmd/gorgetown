/**
 * Jump whoosh and landing thud, synthesized on the world audio's context (audio/ambient.ts fxBus: no second
 * AudioContext), like the rest of the game's sound. Each call builds a few short-lived nodes.
 */
let noise: AudioBuffer | null = null;
function noiseBuf(ctx: AudioContext) {
  if (noise && noise.sampleRate === ctx.sampleRate) return noise;
  const n = Math.floor(ctx.sampleRate * 0.4), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return (noise = b);
}

/** A soft airy whoosh: band-passed noise sweeping up. Returns the number of nodes made. */
export function whoosh(ctx: AudioContext, out: AudioNode, k = 1): number {
  const t = ctx.currentTime, src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf(ctx);
  bp.type = "bandpass"; bp.Q.value = 1.2; bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(1800, t + 0.2);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 * k, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
  src.connect(bp).connect(g).connect(out); src.start(t); src.stop(t + 0.26);
  return 3;
}

/** A landing thud: a falling low sine plus a short low-passed scuff; k 0..1 from the fall speed. */
export function thud(ctx: AudioContext, out: AudioNode, k: number): number {
  const t = ctx.currentTime, o = ctx.createOscillator(), og = ctx.createGain();
  o.type = "sine"; o.frequency.setValueAtTime(95 + 30 * k, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.55 * k, t + 0.006); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  o.connect(og).connect(out); o.start(t); o.stop(t + 0.22);
  const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), ng = ctx.createGain();
  src.buffer = noiseBuf(ctx); lp.type = "lowpass"; lp.frequency.value = 380 + 500 * k;
  ng.gain.setValueAtTime(0.3 * k, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
  src.connect(lp).connect(ng).connect(out); src.start(t); src.stop(t + 0.1);
  return 5;
}
