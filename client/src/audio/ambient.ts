/**
 * World audio (docs/SPECS.md §8), all synthesized with WebAudio (no assets):
 *  - footsteps by surface (grass, concrete, asphalt, pavers, dirt, snow), cadence from walking speed
 *  - ambient bed: wind (scaled by live wind), birds by day (not in winter), crickets on warm nights, rain hiss
 *  - campus bell: McGraw Tower's bells audible campus-wide, louder near the tower (hook for chimes concerts)
 * Audio starts only after a user gesture (browser policy).
 */
import type { WorldLook } from "../world/types";

type Surface = "asphalt" | "concrete" | "pavers" | "turf" | "dirt" | "grass" | "snow" | "wood" | "stone";

export class AmbientAudio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private rainGain!: GainNode;
  private crowdGain!: GainNode;
  private humGain!: GainNode;
  private noise!: AudioBuffer;
  private stepAcc = 0;
  private birdT = 2;
  private cricketT = 1;
  muted = false;

  constructor() {
    const start = () => { this.init(); removeEventListener("pointerdown", start); removeEventListener("keydown", start); };
    addEventListener("pointerdown", start); addEventListener("keydown", start);
  }

  private init() {
    if (this.ctx) return;
    const C = (window.AudioContext ?? (window as any).webkitAudioContext) as typeof AudioContext | undefined;
    if (!C) return;
    const ctx = (this.ctx = new C());
    this.master = ctx.createGain(); this.master.gain.value = 0.7; this.master.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    // wind bed: looping noise → low-pass, slowly modulated
    const wind = ctx.createBufferSource(); wind.buffer = buf; wind.loop = true;
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = "lowpass"; this.windFilter.frequency.value = 380;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.02;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.master); wind.start();
    // rain hiss bed
    const rain = ctx.createBufferSource(); rain.buffer = buf; rain.loop = true; rain.playbackRate.value = 0.7;
    const rf = ctx.createBiquadFilter(); rf.type = "highpass"; rf.frequency.value = 2400;
    this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
    rain.connect(rf).connect(this.rainGain).connect(this.master); rain.start();
    // crowd murmur bed: band-passed noise with a slow syllabic wobble, scaled by nearby players
    const crowd = ctx.createBufferSource(); crowd.buffer = buf; crowd.loop = true; crowd.playbackRate.value = 0.5;
    const cf = ctx.createBiquadFilter(); cf.type = "bandpass"; cf.frequency.value = 520; cf.Q.value = 0.9;
    const wob = ctx.createOscillator(), wobG = ctx.createGain(); wob.frequency.value = 3.1; wobG.gain.value = 180; wob.connect(wobG).connect(cf.frequency); wob.start();
    this.crowdGain = ctx.createGain(); this.crowdGain.gain.value = 0;
    crowd.connect(cf).connect(this.crowdGain).connect(this.master); crowd.start();
    // sodium/LED lamp hum (120 Hz + a little 240 Hz) near lamps at night
    this.humGain = ctx.createGain(); this.humGain.gain.value = 0; this.humGain.connect(this.master);
    for (const [f, a] of [[120, 1], [240, 0.35]] as const) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = a; o.connect(g).connect(this.humGain); o.start(); }
  }

  setMuted(m: boolean) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.7; }

  /** speed in m/s; surface under the player; indoors switches surface to wood/stone and silences weather. */
  update(dt: number, o: { speed: number; grounded: boolean; surface: Surface; look: WorldLook; windMs: number; raining: boolean; indoors: boolean; nearPlayers?: number; lampDist?: number }) {
    const ctx = this.ctx; if (!ctx || this.muted) return;
    const t = ctx.currentTime, L = o.look;
    // ambience levels
    const windTarget = o.indoors ? 0.004 : 0.012 + Math.min(0.06, o.windMs * 0.006);
    this.windGain.gain.setTargetAtTime(windTarget, t, 1.5);
    this.windFilter.frequency.setTargetAtTime(260 + 140 * Math.sin(t * 0.13) + o.windMs * 25, t, 2);
    this.rainGain.gain.setTargetAtTime(o.raining && !o.indoors ? 0.05 : 0, t, 2);
    this.crowdGain.gain.setTargetAtTime(Math.min(0.05, (o.nearPlayers ?? 0) * 0.008), t, 1.5);
    const hum = !o.indoors && L.night > 0.6 && o.lampDist != null ? Math.max(0, 1 - o.lampDist / 6) : 0;
    this.humGain.gain.setTargetAtTime(hum * 0.006, t, 0.6);
    // footsteps
    if (o.grounded && o.speed > 0.5) {
      this.stepAcc += o.speed * dt;
      const stride = o.speed > 5 ? 1.25 : 0.72;
      if (this.stepAcc > stride) { this.stepAcc = 0; this.step(L.snow > 0.3 && !o.indoors && o.surface !== "asphalt" ? "snow" : o.surface, o.speed > 5); }
    }
    if (o.indoors) return;
    // birds by day (spring–fall), crickets on warm nights (summer)
    if (L.night < 0.3 && L.season !== 0 && (this.birdT -= dt) <= 0) { this.birdT = 2 + Math.random() * 7; this.chirp(); }
    if (L.night > 0.7 && L.season === 2 && (this.cricketT -= dt) <= 0) { this.cricketT = 0.6 + Math.random() * 1.2; this.cricket(); }
  }

  private step(s: Surface, run: boolean) {
    const ctx = this.ctx!, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    const P: Record<Surface, [BiquadFilterType, number, number, number]> = { // filter type, freq, Q, decay
      grass: ["lowpass", 900, 0.7, 0.09], dirt: ["lowpass", 700, 0.8, 0.08], turf: ["lowpass", 1100, 0.7, 0.07],
      concrete: ["bandpass", 1800, 1.2, 0.05], asphalt: ["bandpass", 1300, 1.0, 0.05], pavers: ["bandpass", 2200, 1.6, 0.05],
      snow: ["bandpass", 3200, 0.6, 0.14], wood: ["bandpass", 600, 2.5, 0.07], stone: ["bandpass", 1600, 2.0, 0.06],
    };
    const [type, freq, q, dec] = P[s];
    f.type = type; f.frequency.value = freq * (0.9 + Math.random() * 0.2); f.Q.value = q;
    const vol = (run ? 0.16 : 0.1) * (s === "grass" ? 0.6 : 1);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + dec);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random()); src.stop(t + dec + 0.02);
  }

  private chirp() {
    const ctx = this.ctx!, t = ctx.currentTime, n = 2 + Math.floor(Math.random() * 4), base = 2600 + Math.random() * 1800;
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t + i * (0.09 + Math.random() * 0.05);
      o.type = "sine"; o.frequency.setValueAtTime(base, s); o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), s + 0.06);
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.012, s + 0.01); g.gain.exponentialRampToValueAtTime(0.0003, s + 0.08);
      o.connect(g).connect(this.master); o.start(s); o.stop(s + 0.1);
    }
  }

  private cricket() {
    const ctx = this.ctx!, t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t + i * 0.05;
      o.type = "square"; o.frequency.value = 4400;
      g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.004, s + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.035);
      o.connect(g).connect(this.master); o.start(s); o.stop(s + 0.04);
    }
  }

  /** One bell strike (inharmonic partials, long decay), panned/attenuated by distance in metres from the tower. */
  bell(midi: number, distance: number, at = 0) {
    const ctx = this.ctx; if (!ctx || this.muted) return;
    const t = ctx.currentTime + at, f0 = 440 * Math.pow(2, (midi - 69) / 12);
    const vol = 0.22 / (1 + distance / 120);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 6000 / (1 + distance / 400);
    lp.connect(this.master);
    for (const [ratio, amp, dec] of [[0.5, 0.6, 5], [1, 1, 4], [1.19, 0.5, 2.5], [1.5, 0.35, 2], [2, 0.4, 1.6], [2.74, 0.2, 1.1], [3.76, 0.1, 0.8]] as const) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f0 * ratio;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * amp, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      o.connect(g).connect(lp); o.start(t); o.stop(t + dec + 0.05);
    }
  }

  /**
   * A chimes concert from McGraw Tower: plays [lane, beats] notes (lane → midi via `midi`) at `bpm`,
   * attenuated by `distance()` (metres from the tower, re-evaluated per note so walking toward the tower gets louder).
   */
  concert(notes: [number, number][], midi: number[], bpm: number, distance: () => number) {
    if (!this.ctx || this.muted) return;
    let at = 0.2;
    for (const [lane, beats] of notes) {
      const when = at;
      if (lane >= 0) setTimeout(() => this.bell(midi[lane], distance()), when * 1000);
      at += (beats * 60) / bpm;
    }
    return at;
  }
}
