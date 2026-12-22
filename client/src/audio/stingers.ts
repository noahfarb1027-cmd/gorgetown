/**
 * Music stingers (A11, docs/GAME-IMPROVEMENT-PLAN.md; owner: "light music stingers"): short, quiet mallet phrases
 * (0.5–2 s) for a Story step or quest done, a minigame medal (bronze / silver / gold, on the results card), a
 * "Discovered: <place>" stamp, and opening the gorge glider. No files: a few sine partials per note on the game's one
 * AudioContext (audio/context.ts), through the master volume / mute (audio/settings.ts). No ambience beds here.
 *
 * Off with `?nomusic`, or Settings → Display & sound → Music cues (localStorage gt_music "0"). Never creates the
 * context itself before a gesture: a cue before the first click/tap is simply skipped.
 * QA: window.__gtMusic (stats: requested / played per cue), scripts/qa/audio.cjs ONLY=music.
 */
import { audioCtx, peekAudio } from "./context";
import { soundSettings } from "./settings";

export type Stinger = "step" | "quest" | "bronze" | "silver" | "gold" | "discover" | "glide";
export const STINGERS: Stinger[] = ["step", "quest", "bronze", "silver", "gold", "discover", "glide"];

export const MUSIC_OFF_URL = typeof location !== "undefined" && new URLSearchParams(location.search).has("nomusic");
const KEY = "gt_music";
let on = (() => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } })();

/** The "Music cues" setting (separate from Sound On/Off, which silences everything). */
export const musicSettings = {
  /** Cues play: the setting is on and the URL didn't turn them off. */
  get enabled() { return on && !MUSIC_OFF_URL; },
  get on() { return on; },
  set(v: boolean) { on = v; try { localStorage.setItem(KEY, v ? "1" : "0"); } catch { /* private mode */ } },
  urlOff: MUSIC_OFF_URL,
};

/** [seconds from start, midi, velocity 0..1, ring seconds]. F major, like the McGraw chimes (audio/chimes.ts). */
type N = [number, number, number, number];
const F4 = 65, A4 = 69, C5 = 72, D5 = 74, E5 = 76, F5 = 77, G5 = 79, A5 = 81, C6 = 84, F6 = 89;
export function stingerNotes(k: Stinger): N[] {
  switch (k) {
    case "step": return [[0, C5, 0.6, 0.45], [0.11, F5, 0.75, 0.6]];
    case "quest": return [[0, F4, 0.6, 0.5], [0.12, A4, 0.6, 0.5], [0.24, C5, 0.7, 0.5], [0.36, F5, 0.85, 1.3], [0.36, A4, 0.4, 1.3], [0.36, C5, 0.4, 1.3]];
    case "bronze": return [[0, C5, 0.6, 0.4], [0.12, F5, 0.7, 0.8]];
    case "silver": return [[0, A4, 0.6, 0.4], [0.11, C5, 0.6, 0.4], [0.22, F5, 0.75, 0.9]];
    case "gold": return [[0, F4, 0.55, 0.35], [0.1, A4, 0.6, 0.35], [0.2, C5, 0.65, 0.35], [0.3, F5, 0.8, 1.4], [0.3, A5, 0.45, 1.4], [0.42, C6, 0.5, 1.2], [0.54, F6, 0.35, 1.0]];
    case "discover": return [[0, D5, 0.5, 0.7], [0.16, A5, 0.55, 0.7], [0.32, E5, 0.45, 1.1], [0.32, G5, 0.35, 1.1]];
    case "glide": return [[0, C5, 0.45, 0.5], [0.08, G5, 0.5, 0.5], [0.16, C6, 0.45, 0.8]];
  }
}
/** Length of a cue in seconds (last note's start + ring). */
export const stingerLength = (k: Stinger) => Math.max(...stingerNotes(k).map((n) => n[0] + n[3]));

/**
 * Schedule cue `k` into `out` at audio time `t` (also used with an OfflineAudioContext). A soft mallet: a sine
 * fundamental, a quiet octave and a faint 3rd partial, fast attack, exponential ring; a short echo for air.
 */
export function renderStinger(ctx: BaseAudioContext, out: AudioNode, k: Stinger, t: number, level = 1) {
  const bus = ctx.createGain(); bus.gain.value = level;
  const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 4200;
  const dl = ctx.createDelay(0.5), fb = ctx.createGain(), wet = ctx.createGain();
  dl.delayTime.value = 0.17; fb.gain.value = 0.22; wet.gain.value = 0.18;
  bus.connect(lp).connect(out); lp.connect(dl); dl.connect(fb).connect(dl); dl.connect(wet).connect(out);
  let end = t;
  for (const [at, midi, vel, ring] of stingerNotes(k)) {
    const f = 440 * Math.pow(2, (midi - 69) / 12), t0 = t + at;
    for (const [mul, amp, dk] of [[1, 1, 1], [2, 0.22, 0.55], [3, 0.06, 0.35]] as const) {
      const o = ctx.createOscillator(), g = ctx.createGain(), d = ring * dk;
      o.type = "sine"; o.frequency.value = f * mul;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.16 * vel * amp, t0 + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      o.connect(g).connect(bus); o.start(t0); o.stop(t0 + d + 0.03);
      end = Math.max(end, t0 + d);
    }
  }
  return { bus, end: end + 0.8, nodes: [bus, lp, dl, fb, wet] };
}

const stats = { requested: {} as Record<string, number>, played: {} as Record<string, number>, skipped: {} as Record<string, number>, last: "" };
const lastAt = new Map<Stinger, number>();
let master: GainNode | null = null;

function masterFor(ctx: AudioContext) {
  if (master && master.context === ctx) return master;
  master = ctx.createGain(); master.gain.value = soundSettings.gain; master.connect(ctx.destination);
  soundSettings.on(() => { if (master) master.gain.setTargetAtTime(soundSettings.gain, ctx.currentTime, 0.03); });
  return master;
}

/** Play cue `k` now (if music cues are on, sound isn't muted and audio has started). Same cue within 1.2 s: once. */
export function stinger(k: Stinger) {
  stats.requested[k] = (stats.requested[k] ?? 0) + 1;
  const skip = (why: string) => { stats.skipped[k] = (stats.skipped[k] ?? 0) + 1; stats.last = `${k}: ${why}`; };
  if (!musicSettings.enabled) return skip("music off");
  if (soundSettings.muted || soundSettings.volume <= 0) return skip("muted");
  const ctx = peekAudio() ?? (navigator.userActivation?.hasBeenActive ? audioCtx() : null);
  if (!ctx || ctx.state !== "running") return skip("no audio yet");
  const now = performance.now();
  if (now - (lastAt.get(k) ?? -1e9) < 1200) return skip("repeat");
  lastAt.set(k, now);
  try {
    const r = renderStinger(ctx, masterFor(ctx), k, ctx.currentTime + 0.02, 1);
    setTimeout(() => { for (const n of r.nodes) { try { n.disconnect(); } catch { /* ignore */ } } }, (r.end - ctx.currentTime + 0.2) * 1000);
    stats.played[k] = (stats.played[k] ?? 0) + 1; stats.last = `${k}: played`;
  } catch { skip("error"); }
}

if (typeof window !== "undefined") (window as unknown as { __gtMusic?: unknown }).__gtMusic = { stats, settings: musicSettings, play: stinger, length: stingerLength, reset() { for (const o of [stats.requested, stats.played, stats.skipped]) for (const k of Object.keys(o)) delete o[k]; lastAt.clear(); } };
