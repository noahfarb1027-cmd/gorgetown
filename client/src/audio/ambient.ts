/**
 * World audio (docs/SPECS.md §8), all synthesized (audio/synth.ts: no audio files):
 *  - footsteps by surface (grass, turf, gravel, asphalt, concrete, pavers, snow; wood, tile, carpet, stone indoors)
 *  - ambient beds that follow place and time (bedMix): wind only when it is actually windy (live wind speed above
 *    WIND_CALM; a low rumble with slow gusts), rain only while raining, birds by day (not in winter), crickets on
 *    summer nights, the gorge waterfalls only near them (audio/places.ts FALLS), voices at Ho Plaza / the Straight /
 *    dining halls when they're busy (class changes, meal times), lamp hum near lamps at night. A calm, dry day away
 *    from those places has no bed at all: birds, footsteps and the tower only (no constant noise floor)
 *  - McGraw Tower: the hour struck on the real Ithaca hour after a short change (audio/chimes.ts), and the chimes
 *    concerts, louder and brighter near the tower, muffled indoors
 *  - light UI blips (clicks, phone open/close, toasts)
 *
 * Browser rules: the AudioContext is created on the first user gesture; it is suspended while the tab is hidden or
 * sound is muted. Hot path: update() per frame only counts strides; everything else (bed levels, panning, the bell
 * scheduler) runs in tick() at 10 Hz. Footstep and bird voices are pooled (gain + panner chains); a step or a song is
 * one AudioBufferSourceNode into a free voice. With no WebAudio (or a constructor that throws) every call is a no-op.
 */
import type { WorldLook } from "../world/types";
import { BEDS, SURFACES, bedRaw, bellStrike, birdsRaw, stepsRaw, toAudio, uiBlip, type Bed, type Raw, type Surface, type UiSound } from "./synth";
import type { BankItem } from "./bank.worker";
import { crowdAt, fallsAt } from "./places";
import type { Note } from "./chimes";
import { soundSettings } from "./settings";

export type { Surface } from "./synth";

/** What the engine needs to know, sampled at 10 Hz (see AmbientAudio.update). */
export interface AudioScene {
  x: number; z: number;
  /** Listener heading, radians, 0 = north (-z), clockwise (east = +π/2). */
  heading: number;
  surface: Surface;
  look: WorldLook;
  windMs: number; raining: boolean;
  indoors: boolean;
  /** 0..1 crowd inside the current building (dining hall at a meal, the Straight); 0 outdoors. */
  indoorCrowd: number;
  nearPlayers: number;
  lampDist: number;
  /** Ithaca clock (world/life/data.ts ithacaClock). */
  clock: { h: number; dow: number };
  /** Distance (m) and direction (radians, as heading) to McGraw Tower. */
  tower: { dist: number; dir: number };
}

interface BedNode { src: AudioBufferSourceNode | null; filter: BiquadFilterNode; pan: StereoPannerNode; gain: GainNode; level: number }
interface Voice { gain: GainNode; pan: StereoPannerNode; busyUntil: number }

const TICK = 0.1;
/** Time constants (s) for each bed's gain. */
const TC: Record<Bed, number> = { wind: 2, rain: 1.5, falls: 0.8, crowd: 1.2, crickets: 2.5 };

/** Wind is only heard when it is actually windy: silent below WIND_CALM m/s (10 m wind speed), full by WIND_FULL. */
export const WIND_CALM = 7, WIND_FULL = 16; // owner: the wind bed sounded odd — heard only in real gusts, and quietly
/**
 * Target gain, low-pass frequency and pan of every bed for a scene (pure: AmbientAudio.tick and the QA renders
 * use the same numbers). On a calm, dry day away from the falls and busy places every bed is at 0: what is left is
 * birds, footsteps and the tower.
 */
export function bedMix(s: AudioScene, now = 0): Record<Bed, { gain: number; freq: number; pan: number }> {
  const L = s.look, out = !s.indoors;
  const rel = (dir: number) => Math.max(-0.85, Math.min(0.85, Math.sin(dir - s.heading)));
  const night = Math.max(0, (L.night - 0.6) / 0.4);
  // wind: a threshold on the real wind speed, then a low rumble that grows with it; a slow gust swell on top
  const w = Math.max(0, Math.min(1, (s.windMs - WIND_CALM) / (WIND_FULL - WIND_CALM)));
  const gust = 0.8 + 0.2 * Math.sin(now * 0.045) * Math.sin(now * 0.017 + 1);
  const wind = { gain: 0 * w * gust, // owner: wind off completely (was 0.24 outdoors)
    freq: out ? 170 + 230 * w : 140, pan: 0 };
  // rain: only while it rains
  const rain = { gain: s.raining ? (out ? 0.14 : 0.03) : 0, freq: out ? 8000 : 900, pan: 0 };
  // waterfalls: only near one (fallsAt has a hard reach); a faint distant level is dropped rather than left as hiss
  const f = fallsAt(s.x, s.z), fLev = f.level < 0.03 ? 0 : f.level;
  const falls = { gain: fLev * (out ? 0.55 : 0.06), freq: out ? 700 + 9000 / (1 + f.dist / 70) : 500, pan: out ? rel(f.dir) * Math.min(1, f.dist / 40) : 0 };
  // crowd voices: busy places outdoors, a busy hall indoors, other players nearby (nothing at a quiet place)
  const c = out ? crowdAt(s.x, s.z, s.clock) : { level: s.indoorCrowd, dir: s.heading };
  const cLev = c.level < 0.12 ? 0 : c.level, players = Math.min(6, s.nearPlayers);
  const crowd = { gain: Math.min(MIX.crowdMax, cLev * (out ? MIX.crowdOut : MIX.crowdIn) + players * MIX.crowdPlayer), freq: out ? 3000 : 3400, pan: out ? rel(c.dir) * 0.5 : 0 };
  // crickets: summer nights (fewer in early fall), not in rain
  const crickets = { gain: out && !s.raining ? night * (L.season === 2 ? 0.16 : L.season === 3 ? 0.06 : 0) * (L.snow > 0.2 ? 0 : 1) : 0, freq: 16000, pan: 0 };
  return { wind, rain, falls, crowd, crickets };
}

/**
 * Mix (bus gains before the master volume), balanced with OfflineAudioContext renders of every layer at typical
 * levels (K-weighted loudness, pre-master): the tower bells (hour, concerts) on top (≈ −22 LUFS at 150 m), birds
 * ≈ −30, voices at Ho Plaza at a class change ≈ −37, footsteps ≈ −35, UI blips ≈ −42 momentary. Wind (bedMix): silent
 * below 5 m/s, ≈ −40 at 10 m/s, ≈ −33 in a 15 m/s gale. A calm clear day has no bed at all (was a constant ≈ −39 LUFS
 * wind/whistle noise floor everywhere outdoors). The waterfalls are loud only beside them (≈ −20 at Triphammer).
 */
export const MIX = {
  bed: 1, step: 0.42, bird: 0.75, ui: 0.32, bell: 1.35,
  /** Crowd murmur: per unit of place busyness outdoors / indoors, per nearby player, and its ceiling. */
  crowdOut: 0, // owner: the synthetic outdoor murmur (Ho Plaza / Willard Straight) sounded odd: off outdoors (was 0.17)
  crowdIn: 0, crowdPlayer: 0, crowdMax: 0, // owner: the synthetic murmur sounded odd indoors too (Willard Straight): off (was 0.22 / 0.015 / 0.22)
  /** Seconds over which the ambient beds and birds fade in after the first gesture (not everything at once). */
  fadeIn: 5,
};

export class AmbientAudio {
  ctx: AudioContext | null = null;
  muted = false;
  volume = 0.8;
  /** True once the context exists and the sound bank is generated. */
  ready = false;
  private failed = false;
  private master!: GainNode;
  private bedBus!: GainNode; private stepBus!: GainNode; private birdBus!: GainNode; private uiBus!: GainNode;
  private bellIn!: GainNode; private bellLp!: BiquadFilterNode; private bellPan!: StereoPannerNode; private bellOut!: GainNode;
  private humGain!: GainNode;
  private beds = new Map<Bed, BedNode>();
  private steps = new Map<Surface, AudioBuffer[]>();
  private birds: AudioBuffer[] = [];
  private stepVoices: Voice[] = []; private birdVoices: Voice[] = [];
  private jobs: (() => void)[] = [];
  private queue: { at: number; midi: number; vel: number }[] = [];
  private queueEnd = 0;
  private scene: AudioScene | null = null;
  private tickT = 0; private stepAcc = 0; private stepSide = 1; private lastStep = "";
  private birdT = 3;
  private uiLast = new Map<UiSound, number>();
  /** Debug/QA: the levels set by the last tick, footsteps played (by surface). */
  levels: Record<string, number> = {};
  stepsPlayed: Record<string, number> = {};

  constructor(opts: { autoStart?: boolean } = {}) {
    // master volume + mute live in audio/settings.ts (shared with the activity sfx, remembered in localStorage)
    this.muted = soundSettings.muted; this.volume = soundSettings.volume;
    soundSettings.on(() => this.sync());
    if (opts.autoStart === false || typeof addEventListener === "undefined") return;
    // every gesture (cheap once started): the first creates the context, later ones resume it if the browser parked it
    const start = () => this.start();
    addEventListener("pointerdown", start, true); addEventListener("keydown", start, true); addEventListener("touchend", start, true);
    document.addEventListener("visibilitychange", () => this.applyRunState());
  }

  /** Create (or resume) the context. Must run inside a user gesture the first time. */
  start() {
    if (this.failed) return;
    if (this.ctx) { this.applyRunState(); return; }
    const C = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext) as typeof AudioContext | undefined;
    if (!C) { this.failed = true; return; }
    try { this.ctx = new C({ latencyHint: "interactive" }); } catch { this.failed = true; this.ctx = null; return; }
    try { this.build(this.ctx); } catch (e) { console.warn("audio unavailable", e); this.failed = true; try { void this.ctx.close(); } catch { /* ignore */ } this.ctx = null; return; }
    this.applyRunState();
    try { this.onStart?.(); } catch (e) { console.warn("audio onStart", e); }
  }
  /** Called once, right after the context is created by the first gesture (the "Sound on" hint). */
  onStart?: () => void;
  /** Seconds of audio-clock time since the first gesture (0 before; does not advance while suspended / muted). */
  get age() { return this.ctx?.currentTime ?? 0; }
  /** Seconds from now until the first note of the last playNotes() call (to caption the bells as they start). */
  lastQueuedIn = 0;

  /** Graph, then the sound bank: generated in a worker (main-thread jobs, a few ms per frame, if workers fail). */
  private build(ctx: AudioContext) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.25;
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(comp).connect(ctx.destination);
    const bus = (g: number) => { const n = ctx.createGain(); n.gain.value = g; n.connect(this.master); return n; };
    this.bedBus = bus(0); this.stepBus = bus(MIX.step); this.birdBus = bus(0); this.uiBus = bus(MIX.ui);
    // the world fades in: beds and birds ramp up over a few seconds after the first gesture instead of all at once
    const t0 = ctx.currentTime + 0.4;
    for (const [b, g] of [[this.bedBus, MIX.bed], [this.birdBus, MIX.bird]] as const) { b.gain.setValueAtTime(0, t0); b.gain.linearRampToValueAtTime(g, t0 + MIX.fadeIn); }
    // tower bells: in → low-pass (distance) → pan → out (distance gain); a lightly filtered echo for the open campus
    this.bellIn = ctx.createGain(); this.bellLp = ctx.createBiquadFilter(); this.bellLp.type = "lowpass"; this.bellLp.frequency.value = 6000;
    this.bellPan = ctx.createStereoPanner(); this.bellOut = ctx.createGain(); this.bellOut.gain.value = 0;
    this.bellIn.connect(this.bellLp).connect(this.bellPan).connect(this.bellOut).connect(bus(MIX.bell));
    const dl = ctx.createDelay(1), fb = ctx.createGain(), dlp = ctx.createBiquadFilter(), wet = ctx.createGain();
    dl.delayTime.value = 0.29; fb.gain.value = 0.28; dlp.type = "lowpass"; dlp.frequency.value = 2200; wet.gain.value = 0.3;
    this.bellLp.connect(dl); dl.connect(dlp).connect(fb).connect(dl); dlp.connect(wet).connect(this.bellPan);
    // lamp hum
    this.humGain = ctx.createGain(); this.humGain.gain.value = 0; this.humGain.connect(this.bedBus);
    for (const [f, a] of [[120, 1], [240, 0.35]] as const) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = a; o.connect(g).connect(this.humGain); o.start(); }
    // pooled voices
    const voice = (out: AudioNode): Voice => { const gain = ctx.createGain(), pan = ctx.createStereoPanner(); gain.connect(pan).connect(out); return { gain, pan, busyUntil: 0 }; };
    for (let i = 0; i < 4; i++) this.stepVoices.push(voice(this.stepBus));
    for (let i = 0; i < 3; i++) this.birdVoices.push(voice(this.birdBus));
    // bed chains (sources start when their buffer is generated)
    for (const b of BEDS) {
      const filter = ctx.createBiquadFilter(), pan = ctx.createStereoPanner(), gain = ctx.createGain();
      filter.type = "lowpass"; filter.frequency.value = 16000; gain.gain.value = 0;
      filter.connect(pan).connect(gain).connect(this.bedBus);
      this.beds.set(b, { src: null, filter, pan, gain, level: 0 });
    }
    // sound bank: footsteps first (the player is about to walk), then beds, birds
    const take = (m: BankItem) => {
      if (m.kind === "steps") this.steps.set(m.surface, m.raws.map((r) => toAudio(ctx, r)));
      else if (m.kind === "bed") this.startBed(m.bed, m.raws[0]);
      else if (m.kind === "birds") this.birds = m.raws.map((r) => toAudio(ctx, r));
      else if (m.kind === "done") this.ready = true;
    };
    const fallback = () => {
      if (this.jobs.length || this.ready) return;
      for (const surface of SURFACES) if (!this.steps.has(surface)) this.jobs.push(() => take({ kind: "steps", surface, raws: stepsRaw(surface) }));
      for (const bed of BEDS) if (!this.beds.get(bed)!.src) this.jobs.push(() => take({ kind: "bed", bed, raws: [bedRaw(bed)] }));
      this.jobs.push(() => take({ kind: "birds", raws: birdsRaw() }), () => take({ kind: "done" }));
    };
    try {
      const w = new Worker(new URL("./bank.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<BankItem>) => { if (e.data.kind === "error") { w.terminate(); fallback(); return; } take(e.data); if (e.data.kind === "done") w.terminate(); };
      w.onerror = () => { w.terminate(); fallback(); };
      w.postMessage(0);
    } catch { fallback(); }
  }

  private startBed(b: Bed, raw: Raw) {
    const ctx = this.ctx!, n = this.beds.get(b)!; if (n.src) return;
    const src = ctx.createBufferSource();
    src.buffer = toAudio(ctx, raw); src.loop = true; src.connect(n.filter); src.start(0, Math.random() * src.buffer.duration); n.src = src;
  }

  /** Running only while visible, unmuted and started. */
  private applyRunState() {
    const ctx = this.ctx; if (!ctx) return;
    const want = !this.muted && !(typeof document !== "undefined" && document.hidden);
    try {
      if (want && ctx.state !== "running") void ctx.resume().catch(() => {});
      if (!want && ctx.state === "running") { this.queue.length = 0; void ctx.suspend().catch(() => {}); }
    } catch { /* ignore */ }
  }
  private fxGain: GainNode | null = null;
  /** Movement feel sfx (feel/sound.ts): this context (no second one), through the master volume / mute. Null until the first gesture. */
  fxBus(): { ctx: AudioContext; out: AudioNode } | null {
    if (!this.ctx || !this.master || !this.running) return null;
    if (!this.fxGain) { this.fxGain = this.ctx.createGain(); this.fxGain.gain.value = MIX.step; this.fxGain.connect(this.master); }
    return { ctx: this.ctx, out: this.fxGain };
  }
  get running() { return !!this.ctx && this.ctx.state === "running"; }

  setMuted(m: boolean) { soundSettings.set({ muted: m }); this.sync(); }
  setVolume(v: number) { soundSettings.set({ volume: v }); this.sync(); }
  /** Follow the shared settings (Phone → Settings here, or another tab). */
  private sync() {
    this.muted = soundSettings.muted; this.volume = soundSettings.volume;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    this.applyRunState();
  }

  /**
   * Per frame: counts strides and fires footsteps. `sense` is only called at 10 Hz (bed levels, panning, bells),
   * so it may do a little work (surface lookup, place distances).
   */
  update(dt: number, speed: number, grounded: boolean, sense: () => AudioScene) {
    if (!this.ctx) return;
    if (this.jobs.length) { try { this.jobs.shift()!(); } catch (e) { console.warn("audio bank", e); } } // worker fallback: one item per frame
    if (!this.running) return;
    if ((this.tickT -= dt) <= 0) { this.tickT = TICK; try { this.scene = sense(); this.tick(this.scene); } catch (e) { console.warn("audio tick", e); } }
    const s = this.scene; if (!s) return;
    // cadence, not stride length (game speeds: indoor jog 4.6, jog 7, boost 14.5 m/s; scooter 20 has no steps)
    if (grounded && speed > 0.6 && speed < 17) {
      this.stepAcc += dt * Math.min(3.6, 1.7 + speed * 0.19);
      if (this.stepAcc >= 1) { this.stepAcc = this.stepAcc >= 2 ? 0 : this.stepAcc - 1; this.step(s.surface, speed > 10); }
    } else this.stepAcc = 0.7; // first step comes quickly after starting to move
  }

  private set(p: AudioParam, v: number, tc: number) { const ctx = this.ctx!; if (Math.abs(p.value - v) > 1e-4) p.setTargetAtTime(v, ctx.currentTime, tc); }

  private tick(s: AudioScene) {
    const ctx = this.ctx!, L = s.look, now = ctx.currentTime;
    const rel = (dir: number) => Math.max(-0.85, Math.min(0.85, Math.sin(dir - s.heading)));
    const day = 1 - Math.min(1, L.night / 0.6);
    const out = !s.indoors;
    const m = bedMix(s, now);
    for (const b of BEDS) {
      const n = this.beds.get(b)!, v = m[b];
      this.set(n.gain.gain, v.gain, TC[b]); this.set(n.filter.frequency, v.freq, b === "rain" ? 0.5 : 1.2); this.set(n.pan.pan, v.pan, 0.4);
    }
    const wl = m.wind.gain, rl = m.rain.gain, fl = m.falls.gain, cl = m.crowd.gain, crl = m.crickets.gain;
    // lamp hum
    const hum = out && L.night > 0.6 ? Math.max(0, 1 - s.lampDist / 6) : 0;
    this.set(this.humGain.gain, hum * 0.006, 0.6);
    // birds by day, spring to fall (none in winter, fewer in late fall), not in rain
    const birdRate = out && !s.raining && L.season !== 0 && L.snow < 0.3 ? day * (L.season === 1 ? 1.4 : L.season === 4 ? 0.35 : 1) : 0;
    if (birdRate > 0.05 && (this.birdT -= TICK * birdRate) <= 0) { this.birdT = 1.5 + Math.random() * 5.5; this.bird(s); }
    // tower: louder and brighter near it, muffled indoors
    const d = s.tower.dist;
    this.set(this.bellOut.gain, (out ? 1 : 0.35) / (1 + d / 110), 0.3);
    this.set(this.bellLp.frequency, out ? 9000 / (1 + d / 300) + 700 : 800, 0.3);
    this.set(this.bellPan.pan, rel(s.tower.dir) * Math.min(1, d / 60), 0.3);
    this.levels = { wind: wl, rain: rl, falls: fl, crowd: cl, crickets: crl, hum: hum * 0.006, birdRate, bell: (out ? 1 : 0.35) / (1 + d / 110) };
    // bell scheduler: a 0.35 s lookahead window
    while (this.queue.length && this.queue[0].at < now + 0.35) { const q = this.queue.shift()!; if (q.at > now - 0.5) bellStrike(ctx, this.bellIn, q.midi, Math.max(now, q.at), q.vel); }
  }

  private voice(pool: Voice[]): Voice {
    const now = this.ctx!.currentTime;
    let v = pool.find((p) => p.busyUntil <= now);
    if (!v) v = pool.reduce((a, b) => (a.busyUntil < b.busyUntil ? a : b));
    return v;
  }

  private step(s: Surface, run: boolean) {
    const ctx = this.ctx!, bufs = this.steps.get(s); if (!bufs) return;
    const now = ctx.currentTime, v = this.voice(this.stepVoices), src = ctx.createBufferSource();
    let b = bufs[Math.floor(Math.random() * bufs.length)];
    if (bufs.length > 1 && `${s}:${b.length}` === this.lastStep) b = bufs[(bufs.indexOf(b) + 1) % bufs.length];
    this.lastStep = `${s}:${b.length}`;
    src.buffer = b; src.playbackRate.value = (run ? 1.06 : 1) * (0.93 + Math.random() * 0.14);
    const soft = s === "grass" || s === "carpet" || s === "turf" ? 0.6 : s === "snow" ? 0.8 : 1;
    v.gain.gain.setValueAtTime((run ? 0.42 : 0.3) * soft * (0.85 + Math.random() * 0.3), now);
    this.stepSide = -this.stepSide; v.pan.pan.setValueAtTime(this.stepSide * 0.08, now);
    src.connect(v.gain); src.start(now); v.busyUntil = now + b.duration / src.playbackRate.value;
    this.stepsPlayed[s] = (this.stepsPlayed[s] ?? 0) + 1;
  }

  private bird(s: AudioScene) {
    const ctx = this.ctx!; if (!this.birds.length) return;
    const now = ctx.currentTime, v = this.voice(this.birdVoices), src = ctx.createBufferSource();
    src.buffer = this.birds[Math.floor(Math.random() * this.birds.length)];
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    const dist = 0.3 + Math.random() * 0.7; // near tree … far tree
    v.gain.gain.setValueAtTime(0.11 * dist * (s.look.season === 1 ? 1.2 : 1), now);
    v.pan.pan.setValueAtTime(Math.random() * 1.6 - 0.8, now);
    src.connect(v.gain); src.start(now + 0.01); v.busyUntil = now + src.buffer.duration;
  }

  /** Queue bell notes ([seconds, midi, velocity]) on the tower, after anything already queued. Returns seconds until the end. */
  playNotes(notes: Note[], gap = 1.5): number {
    const ctx = this.ctx; if (!ctx || !this.running || !notes.length) return 0;
    const t0 = Math.max(ctx.currentTime + 0.2, this.queueEnd + gap);
    this.lastQueuedIn = t0 + notes[0][0] - ctx.currentTime;
    for (const [t, midi, vel] of notes) this.queue.push({ at: t0 + t, midi, vel });
    this.queue.sort((a, b) => a.at - b.at);
    this.queueEnd = t0 + notes[notes.length - 1][0] + 2;
    return this.queueEnd - ctx.currentTime;
  }

  /** One UI blip (throttled per kind). */
  ui(kind: UiSound) {
    const ctx = this.ctx; if (!ctx || !this.running) return;
    const now = ctx.currentTime, last = this.uiLast.get(kind) ?? -9;
    if (now - last < (kind === "toast" ? 1.2 : 0.05)) return;
    this.uiLast.set(kind, now);
    try { uiBlip(ctx, this.uiBus, kind, now + 0.005); } catch { /* ignore */ }
  }

  /** QA / debug snapshot. */
  state() {
    return { ctx: this.ctx?.state ?? null, failed: this.failed, ready: this.ready, muted: this.muted, volume: this.volume, surface: this.scene?.surface ?? null, levels: this.levels, queued: this.queue.length, steps: this.stepsPlayed };
  }
}
