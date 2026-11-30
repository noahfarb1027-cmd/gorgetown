/**
 * The Haunted House soundscape (interiors/rooms/haunted.ts): everything synthesised here, no audio files, in the style
 * of audio/synth.ts. Its own small AudioContext (like the activity sfx), started on the player's next key / pointer
 * press if the browser parked it, following the master Sound settings (audio/settings.ts).
 *
 *  - beds: a low detuned drone, a deeper sub layer and a dusty air bed that swell with `depth` (0 foyer … 1 cellar)
 *  - heartbeat: lub-dub thumps whose rate and level follow depth + `fear` (scares raise it, it settles back)
 *  - positional one-shots (HRTF panners at room positions): creaks, a slammed door, a door creaking open, piano notes,
 *    whispers (shaped noise, no words), the rocking chair, a candle catching
 *  - the jump-scare sting (in the head: a dissonant swell, no bright noise burst; `gentle` = soft)
 * Scary, not loud: every voice is limited by a compressor on the master and nothing exceeds the game's UI levels much.
 */
import { soundSettings } from "./settings";

type V = { x: number; y: number; z: number };
const MIDI = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function rnd(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Stick-slip wood creak: an irregular pulse train exciting two resonances, slow pitch drift. */
function creakBuffer(ctx: BaseAudioContext, seed: number, dur: number, f0: number, f1: number): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.floor(sr * dur), x = new Float32Array(n), r = rnd(seed);
  let t = 0, ph = 0;
  while (t < n) {
    const u = t / n, f = f0 + (f1 - f0) * u + (r() - 0.5) * 18;
    const amp = Math.sin(Math.PI * u) ** 0.6 * (0.6 + r() * 0.4);
    if (t < n) x[t] += amp; ph++;
    t += Math.max(8, Math.floor(sr / Math.max(20, f)));
  }
  void ph;
  const res = (fc: number, q: number, g: number) => {
    const w = (2 * Math.PI * fc) / sr, rr = Math.exp(-w / (2 * q)), a1 = 2 * rr * Math.cos(w), a2 = -rr * rr; let y1 = 0, y2 = 0; const out = new Float32Array(n);
    for (let i = 0; i < n; i++) { const y = x[i] * (1 - rr) + a1 * y1 + a2 * y2; y2 = y1; y1 = y; out[i] = y * g; }
    return out;
  };
  const a = res(620 + r() * 200, 18, 1), b = res(1450 + r() * 300, 14, 0.6), c = res(240 + r() * 60, 10, 0.8);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0); let m = 1e-9;
  for (let i = 0; i < n; i++) { d[i] = a[i] + b[i] + c[i]; m = Math.max(m, Math.abs(d[i])); }
  const fade = Math.floor(sr * 0.02);
  for (let i = 0; i < n; i++) { d[i] = (d[i] / m) * 0.9 * Math.min(1, i / fade, (n - 1 - i) / fade); }
  return buf;
}
function noiseBuffer(ctx: BaseAudioContext, sec: number, seed: number, brown = false): AudioBuffer {
  const sr = ctx.sampleRate, n = Math.floor(sr * sec), buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0), r = rnd(seed);
  let y = 0; for (let i = 0; i < n; i++) { const w = r() * 2 - 1; if (brown) { y = (y + w * 0.02) * 0.998; d[i] = y * 3.5; } else d[i] = w; }
  // seamless loop: crossfade the tail into the head
  const f = Math.floor(sr * 0.25); for (let i = 0; i < f; i++) { const t = i / f; d[i] = d[i] * t + d[n - f + i] * (1 - t); }
  return buf;
}

export class HauntAudio {
  ctx: AudioContext | null = null;
  private out!: GainNode; private bed!: GainNode;
  private droneG!: GainNode; private subG!: GainNode; private airG!: GainNode; private heartG!: GainNode;
  private creaks: AudioBuffer[] = []; private noise!: AudioBuffer;
  private hbT = 0; depth = 0; fear = 0; gentle = false;
  private off: (() => void) | null = null;
  private gesture = () => { void this.ctx?.resume().catch(() => {}); };
  /** QA: one-shots played by kind. */
  played: Record<string, number> = {};

  constructor() {
    const C = (typeof window !== "undefined" ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext : undefined) as typeof AudioContext | undefined;
    if (!C) return;
    try { this.ctx = new C({ latencyHint: "interactive" }); } catch { this.ctx = null; return; }
    try { this.build(this.ctx); } catch (e) { console.warn("haunt audio", e); try { void this.ctx.close(); } catch { /* ignore */ } this.ctx = null; return; }
    addEventListener("keydown", this.gesture, true); addEventListener("pointerdown", this.gesture, true); addEventListener("touchend", this.gesture, true);
    this.gesture();
  }
  private build(ctx: AudioContext) {
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.3;
    this.out = ctx.createGain(); this.out.gain.value = 0;
    this.out.connect(comp).connect(ctx.destination);
    const t = ctx.currentTime; this.out.gain.setValueAtTime(0, t); this.out.gain.linearRampToValueAtTime(soundSettings.gain * 0.9, t + 2.5); // fade in on entry
    this.off = soundSettings.on(() => { if (this.ctx) this.out.gain.setTargetAtTime(soundSettings.gain * 0.9, this.ctx.currentTime, 0.1); });
    this.bed = ctx.createGain(); this.bed.gain.value = 1; this.bed.connect(this.out);
    // drone: two detuned low tones through a slowly breathing low-pass
    this.droneG = ctx.createGain(); this.droneG.gain.value = 0.05; const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 220; lp.Q.value = 2;
    lp.connect(this.droneG).connect(this.bed);
    for (const [f, ty, g] of [[55, "sawtooth", 0.18], [55.6, "triangle", 0.5], [82.4, "sine", 0.22], [110.9, "sine", 0.06]] as const) { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = ty; o.frequency.value = f; og.gain.value = g; o.connect(og).connect(lp); o.start(); }
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 90; lfo.connect(lg).connect(lp.frequency); lfo.start();
    // sub: a deep slow beating pair, only felt in the cellar
    this.subG = ctx.createGain(); this.subG.gain.value = 0; this.subG.connect(this.bed);
    for (const f of [36.7, 37.3]) { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(this.subG); o.start(); }
    // air: dusty brown-noise bed
    this.noise = noiseBuffer(ctx, 4, 3);
    const air = ctx.createBufferSource(); air.buffer = noiseBuffer(ctx, 6, 9, true); air.loop = true;
    const alp = ctx.createBiquadFilter(); alp.type = "lowpass"; alp.frequency.value = 420;
    this.airG = ctx.createGain(); this.airG.gain.value = 0.05; air.connect(alp).connect(this.airG).connect(this.bed); air.start();
    this.heartG = ctx.createGain(); this.heartG.gain.value = 0; this.heartG.connect(this.out);
    for (let i = 0; i < 6; i++) this.creaks.push(creakBuffer(ctx, 11 + i * 7, 0.5 + (i % 3) * 0.35, 70 + i * 9, 140 - i * 6));
  }
  /** Per frame: listener at the camera; beds and heartbeat follow depth / fear. */
  update(dt: number, cam: V, fwd: V) {
    const ctx = this.ctx; if (!ctx || ctx.state !== "running") return;
    const L = ctx.listener, t = ctx.currentTime;
    if (L.positionX) { L.positionX.setTargetAtTime(cam.x, t, 0.02); L.positionY.setTargetAtTime(cam.y, t, 0.02); L.positionZ.setTargetAtTime(cam.z, t, 0.02); L.forwardX.setTargetAtTime(fwd.x, t, 0.02); L.forwardY.setTargetAtTime(fwd.y, t, 0.02); L.forwardZ.setTargetAtTime(fwd.z, t, 0.02); L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    else { L.setPosition(cam.x, cam.y, cam.z); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
    this.fear = Math.max(0, this.fear - dt * 0.06);
    const d = this.depth, f = Math.min(1, this.fear);
    this.droneG.gain.setTargetAtTime(0.045 + 0.06 * d + 0.04 * f, t, 0.6);
    this.subG.gain.setTargetAtTime(0.12 * Math.max(0, d - 0.5) * 2, t, 0.8);
    this.airG.gain.setTargetAtTime(0.05 + 0.04 * d, t, 0.8);
    const hb = Math.min(1, Math.max(0, d - 0.25) * 0.9 + f * 0.8);
    this.heartG.gain.setTargetAtTime(0.35 * hb, t, 0.4);
    if (hb > 0.05 && (this.hbT -= dt) <= 0) { const bpm = 58 + 46 * f + 14 * d; this.hbT = 60 / bpm; this.beat(t + 0.02); }
  }
  private beat(t: number) {
    const ctx = this.ctx!; for (const [dt, g] of [[0, 1], [0.27, 0.6]] as const) {
      const o = ctx.createOscillator(), e = ctx.createGain(); o.frequency.setValueAtTime(68, t + dt); o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.14);
      e.gain.setValueAtTime(0, t + dt); e.gain.linearRampToValueAtTime(g, t + dt + 0.012); e.gain.exponentialRampToValueAtTime(0.001, t + dt + 0.22);
      o.connect(e).connect(this.heartG); o.start(t + dt); o.stop(t + dt + 0.25);
    }
  }
  private panner(p: V, ref = 1.6): PannerNode {
    const ctx = this.ctx!, pn = ctx.createPanner(); pn.panningModel = "HRTF"; pn.distanceModel = "inverse"; pn.refDistance = ref; pn.rolloffFactor = 1.1; pn.maxDistance = 60;
    if (pn.positionX) { pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; } else pn.setPosition(p.x, p.y, p.z);
    pn.connect(this.out); return pn;
  }
  private live() { const c = this.ctx; return !!c && c.state !== "closed"; }
  private count(k: string) { this.played[k] = (this.played[k] ?? 0) + 1; }
  /** A wood creak at p (floorboards, the stair, the walls settling). */
  creak(p: V, level = 0.5, rate = 1) {
    this.count("creak"); if (!this.live()) return;
    const ctx = this.ctx!, s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = this.creaks[(Math.random() * this.creaks.length) | 0]; s.playbackRate.value = rate * (0.85 + Math.random() * 0.3); g.gain.value = level;
    s.connect(g).connect(this.panner(p)); s.start();
  }
  /** Door slammed shut at p: low thud, latch rattle. */
  slam(p: V) {
    this.count("slam"); this.fear += this.gentle ? 0.3 : 0.6; if (!this.live()) return;
    const ctx = this.ctx!, t = ctx.currentTime, pn = this.panner(p, 2.2), k = this.gentle ? 0.45 : 1;
    const n = ctx.createBufferSource(); n.buffer = this.noise; const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 260; const ng = ctx.createGain();
    ng.gain.setValueAtTime(1.4 * k, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.5); n.connect(lp).connect(ng).connect(pn); n.start(t); n.stop(t + 0.6);
    const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.3);
    og.gain.setValueAtTime(1.1 * k, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.45); o.connect(og).connect(pn); o.start(t); o.stop(t + 0.5);
    const r = ctx.createBufferSource(); r.buffer = this.noise; const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2400; bp.Q.value = 3; const rg = ctx.createGain();
    rg.gain.setValueAtTime(0, t + 0.05); rg.gain.linearRampToValueAtTime(0.25 * k, t + 0.07); rg.gain.exponentialRampToValueAtTime(0.001, t + 0.35); r.connect(bp).connect(rg).connect(pn); r.start(t + 0.05, 1.3); r.stop(t + 0.4);
  }
  /** A door swinging slowly open: one long creak. */
  doorCreak(p: V) {
    this.count("doorCreak"); if (!this.live()) return;
    const ctx = this.ctx!, s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = this.creaks[5]; s.playbackRate.value = 0.55; g.gain.value = 0.55;
    s.connect(g).connect(this.panner(p)); s.start();
  }
  /** A few slow notes from the parlour piano (A minor, the last one a little out of tune). */
  piano(p: V) {
    this.count("piano"); this.fear += 0.35; if (!this.live()) return;
    const ctx = this.ctx!, t0 = ctx.currentTime + 0.05, pn = this.panner(p, 2);
    const notes: [number, number, number][] = [[69, 0, 0.5], [72, 0.7, 0.45], [76, 1.4, 0.45], [75, 2.4, 0.5], [57, 3.6, 0.55]];
    for (const [m, dt, v] of notes) {
      const f = MIDI(m) * (m === 75 ? 1.012 : 1), t = t0 + dt, e = ctx.createGain();
      e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(v * 0.5, t + 0.008); e.gain.exponentialRampToValueAtTime(0.001, t + 2.8); e.connect(pn);
      [1, 2, 3, 4.02, 5.05].forEach((h, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f * h; g.gain.value = [1, 0.45, 0.22, 0.1, 0.05][i]; o.connect(g).connect(e); o.start(t); o.stop(t + 2.9); });
    }
  }
  /** Breathy whisper at p: band-passed noise with syllable-like bursts sweeping formants. No words. */
  whisper(p: V, level = 0.55) {
    this.count("whisper"); this.fear += 0.25; if (!this.live()) return;
    const ctx = this.ctx!, t = ctx.currentTime + 0.02, pn = this.panner(p, 1.2), src = ctx.createBufferSource(); src.buffer = this.noise;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 700;
    const f1 = ctx.createBiquadFilter(); f1.type = "bandpass"; f1.Q.value = 5; const f2 = ctx.createBiquadFilter(); f2.type = "bandpass"; f2.Q.value = 7;
    const g = ctx.createGain(); g.gain.value = 0; src.connect(hp); hp.connect(f1).connect(g); hp.connect(f2).connect(g); g.connect(pn);
    const r = rnd((Math.random() * 1e9) | 0); let u = t; const end = t + 1.6 + r() * 0.8;
    while (u < end) {
      const d = 0.09 + r() * 0.16;
      f1.frequency.setValueAtTime(900 + r() * 900, u); f2.frequency.setValueAtTime(2200 + r() * 1400, u);
      g.gain.setValueAtTime(0, u); g.gain.linearRampToValueAtTime(level * (0.4 + r() * 0.6), u + d * 0.35); g.gain.linearRampToValueAtTime(0, u + d);
      u += d + (r() < 0.25 ? 0.12 + r() * 0.2 : 0.02);
    }
    src.start(t, r() * 2); src.stop(end + 0.2);
  }
  /** One swing of the rocking chair (a short soft creak). */
  rock(p: V, level: number) { this.count("rock"); if (!this.live()) return; this.creak(p, 0.35 * level, 1.4); this.played.creak--; }
  /** A candle catching: soft breathy whoomp. */
  candle(p: V) {
    this.count("candle"); if (!this.live()) return;
    const ctx = this.ctx!, t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = this.noise; const lp = ctx.createBiquadFilter(); lp.type = "lowpass";
    lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(1600, t + 0.25); const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.4, t + 0.06); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    s.connect(lp).connect(g).connect(this.panner(p, 1)); s.start(t, 0.5); s.stop(t + 0.7);
  }
  /** Lights die: the drone drops away for a moment. */
  hush(sec: number) {
    if (!this.live()) return; const t = this.ctx!.currentTime;
    this.bed.gain.cancelScheduledValues(t); this.bed.gain.setValueAtTime(this.bed.gain.value, t); this.bed.gain.linearRampToValueAtTime(0.15, t + 0.4); this.bed.gain.setValueAtTime(0.15, t + sec); this.bed.gain.linearRampToValueAtTime(1, t + sec + 0.3);
  }
  /** The jump-scare sting: dissonant cluster swelling in fast, a low boom under it. `gentle`: soft and short. */
  sting() {
    this.count("sting"); this.fear = Math.max(this.fear, this.gentle ? 0.6 : 1.2); if (!this.live()) return;
    const ctx = this.ctx!, t = ctx.currentTime, k = this.gentle ? 0.35 : 1, g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.55 * k, t + 0.04); g.gain.setTargetAtTime(0.0001, t + 0.5, 0.5); g.connect(this.out);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(4500, t); lp.frequency.exponentialRampToValueAtTime(900, t + 1.8); lp.connect(g);
    for (const m of [61, 62, 66, 67, 73]) { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = "sawtooth"; o.frequency.value = MIDI(m); o.detune.setValueAtTime(0, t); o.detune.linearRampToValueAtTime(-60, t + 2); og.gain.value = 0.12; o.connect(og).connect(lp); o.start(t); o.stop(t + 2.6); }
    if (!this.gentle) { const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.9); og.gain.setValueAtTime(0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 1.2); o.connect(og).connect(this.out); o.start(t); o.stop(t + 1.3); }
  }
  private linger = 0;
  /** Got out: the drone resolves into a warm major chord and the house goes quiet slowly (dispose() lets it ring). */
  escape() {
    this.count("escape"); this.fear = 0; this.linger = 3200; if (!this.live()) return;
    const ctx = this.ctx!, t = ctx.currentTime;
    this.bed.gain.cancelScheduledValues(t); this.bed.gain.setValueAtTime(this.bed.gain.value, t); this.bed.gain.linearRampToValueAtTime(0, t + 1.5);
    this.heartG.gain.cancelScheduledValues(t); this.heartG.gain.setTargetAtTime(0, t, 0.2);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.22, t + 0.6); g.gain.setTargetAtTime(0, t + 1.6, 0.7); g.connect(this.out);
    [57, 64, 69, 73, 76].forEach((m, i) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = i ? "sine" : "triangle"; o.frequency.value = MIDI(m); og.gain.value = 0.22 / (1 + i * 0.4); o.connect(og).connect(g); o.start(t + i * 0.09); o.stop(t + 4); });
  }
  dispose() {
    removeEventListener("keydown", this.gesture, true); removeEventListener("pointerdown", this.gesture, true); removeEventListener("touchend", this.gesture, true);
    this.off?.(); this.off = null;
    const c = this.ctx; this.ctx = null;
    const ring = this.linger; if (c) { try { this.out.gain.setTargetAtTime(0, c.currentTime + ring / 1400, ring ? 0.5 : 0.08); } catch { /* ignore */ } setTimeout(() => { void c.close().catch(() => {}); }, 400 + ring); }
  }
}
