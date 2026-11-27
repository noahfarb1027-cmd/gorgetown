/**
 * Tiny WebAudio synth for the activity contract's sfx kinds:
 *   "tick" | "good" | "bad" | "whistle" | "splash" | "chime:<midi>" | "cheer" | "crowd"
 * plus a few framework-only kinds ("count", "go", "coin", "fanfare").
 * Nothing is loaded from the network; every sound is synthesized on demand.
 */
export interface Sfx {
  play(kind: string): void;
  /** Call from a user gesture (first tap/click/key) — browsers keep audio locked until then. */
  unlock(): void;
  muted: boolean;
}

export function createSfx(): Sfx {
  let ac: AudioContext | null = null, master: GainNode | null = null, noise: AudioBuffer | null = null;
  const last = new Map<string, number>();
  let unlocked = false;

  function ctx(): AudioContext | null {
    if (ac) return ac;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    try { ac = new AC(); } catch { return null; }
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ac.createGain(); master.gain.value = 0.55;
    master.connect(comp).connect(ac.destination);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return ac;
  }

  const env = (g: GainNode, t: number, a: number, peak: number, dec: number) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  };
  function tone(type: OscillatorType, f: number, t: number, a: number, peak: number, dec: number, f2?: number, out?: AudioNode) {
    const a0 = ac!, o = a0.createOscillator(), g = a0.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + a + dec);
    env(g, t, a, peak, dec);
    o.connect(g).connect(out ?? master!);
    o.start(t); o.stop(t + a + dec + 0.05);
    return o;
  }
  function noiseBurst(t: number, dur: number, filter: BiquadFilterType, f0: number, f1: number, q: number, peak: number, attack: number) {
    const a0 = ac!, src = a0.createBufferSource(), bp = a0.createBiquadFilter(), g = a0.createGain();
    src.buffer = noise; src.loop = true;
    bp.type = filter; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(master!);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
    return { src, g };
  }
  const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

  /** Bell: two FM pairs with an inharmonic ratio + a struck partial, long exponential decay. */
  function bell(midi: number, t: number, vol = 0.32) {
    const a0 = ac!, f = hz(midi), dec = 2.6 + Math.max(0, (72 - midi) * 0.06);
    const out = a0.createGain(); out.gain.value = vol; out.connect(master!);
    for (const [ratio, idx, amp, d] of [[3.5, 2.2, 1, dec], [1.0, 0.6, 0.45, dec * 0.7]] as const) {
      const car = a0.createOscillator(), mod = a0.createOscillator(), mg = a0.createGain(), cg = a0.createGain();
      car.frequency.value = f; mod.frequency.value = f * ratio;
      mg.gain.setValueAtTime(f * idx, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + d * 0.6);
      env(cg, t, 0.004, amp, d);
      mod.connect(mg).connect(car.frequency); car.connect(cg).connect(out);
      car.start(t); mod.start(t); car.stop(t + d + 0.1); mod.stop(t + d + 0.1);
    }
    tone("sine", f * 2.76, t, 0.002, 0.18 * vol / 0.32, 0.5, undefined, out); // strike partial
    noiseBurst(t, 0.05, "highpass", 4000, 6000, 0.7, 0.05, 0.002);
  }

  function play(kind: string) {
    if (api.muted) return;
    if (!unlocked) return;
    const a0 = ctx(); if (!a0 || !master) return;
    if (a0.state !== "running") { a0.resume().catch(() => {}); return; }
    const t = a0.currentTime + 0.005;
    // de-dupe machine-gun calls of the same kind within 25 ms
    const now = performance.now(); if ((last.get(kind) ?? 0) > now - 25) return; last.set(kind, now);
    if (kind.startsWith("chime:")) { const m = parseFloat(kind.slice(6)); if (isFinite(m)) bell(Math.max(24, Math.min(108, m)), t); return; }
    switch (kind) {
      case "tick": tone("square", 1450, t, 0.002, 0.08, 0.035); break;
      case "count": tone("sine", 880, t, 0.004, 0.35, 0.18); tone("triangle", 1760, t, 0.004, 0.08, 0.1); break;
      case "go": tone("sine", 1320, t, 0.004, 0.4, 0.45); tone("triangle", 660, t, 0.004, 0.2, 0.4); break;
      case "good": tone("sine", 784, t, 0.004, 0.3, 0.12); tone("sine", 1175, t + 0.07, 0.004, 0.3, 0.22); tone("triangle", 2350, t + 0.07, 0.003, 0.05, 0.15); break;
      case "bad": {
        const lp = a0.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 900; lp.connect(master!);
        tone("sawtooth", 196, t, 0.006, 0.22, 0.32, 98, lp); tone("square", 185, t, 0.006, 0.08, 0.28, 92, lp); break;
      }
      case "whistle": { // pea whistle: high sine with a fast warble
        const o = a0.createOscillator(), lfo = a0.createOscillator(), lg = a0.createGain(), g = a0.createGain();
        o.type = "sine"; o.frequency.value = 2900; lfo.frequency.value = 34; lg.gain.value = 140;
        lfo.connect(lg).connect(o.frequency);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
        g.gain.setValueAtTime(0.22, t + 0.42); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        o.connect(g).connect(master!); o.start(t); lfo.start(t); o.stop(t + 0.6); lfo.stop(t + 0.6);
        noiseBurst(t, 0.5, "bandpass", 3000, 2800, 4, 0.04, 0.02);
        break;
      }
      case "splash":
        noiseBurst(t, 0.45, "bandpass", 2600, 380, 0.9, 0.5, 0.008);
        noiseBurst(t + 0.03, 0.25, "highpass", 5000, 2500, 0.5, 0.12, 0.004);
        tone("sine", 240, t, 0.004, 0.18, 0.12, 90);
        break;
      case "cheer": {
        const { g } = noiseBurst(t, 1.9, "bandpass", 1300, 1700, 1.4, 0.32, 0.25);
        // ragged crowd texture: amplitude wobble
        const lfo = a0.createOscillator(), lg = a0.createGain(); lfo.frequency.value = 7.5; lg.gain.value = 0.08;
        lfo.connect(lg).connect(g.gain); lfo.start(t); lfo.stop(t + 2);
        for (let i = 0; i < 5; i++) tone("sine", 1800 + Math.random() * 1400, t + 0.1 + Math.random() * 0.9, 0.01, 0.03, 0.12, 2200 + Math.random() * 1200);
        break;
      }
      case "crowd": noiseBurst(t, 2.4, "bandpass", 520, 700, 0.8, 0.22, 0.7); noiseBurst(t, 2.2, "lowpass", 300, 400, 0.5, 0.12, 0.6); break;
      case "coin": tone("square", 1568, t, 0.002, 0.07, 0.05); tone("square", 2093, t + 0.045, 0.002, 0.07, 0.09); break;
      case "fanfare": [72, 76, 79, 84].forEach((m, i) => { tone("triangle", hz(m), t + i * 0.09, 0.006, 0.22, i === 3 ? 0.6 : 0.16); tone("sine", hz(m + 12), t + i * 0.09, 0.006, 0.05, 0.12); }); break;
      default: tone("sine", 660, t, 0.004, 0.15, 0.08);
    }
  }

  const api: Sfx = {
    muted: false,
    play,
    unlock() { unlocked = true; const a0 = ctx(); if (a0 && a0.state !== "running") a0.resume().catch(() => {}); },
  };
  return api;
}
