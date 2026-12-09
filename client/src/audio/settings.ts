/**
 * The player's master sound settings (Phone → Settings: Sound On/Off + Volume), shared by the world audio
 * (audio/ambient.ts) and the activity sfx (activities/sfx.ts), which share one AudioContext (audio/context.ts).
 * Persisted in localStorage (`gt_volume` 0..1, `gt_muted` "1"/"0"); changes made in another tab are picked up too.
 * Without localStorage (private mode, blocked storage) the defaults apply and nothing is remembered.
 */
export interface SoundSettings { muted: boolean; volume: number }
type Listener = (s: Readonly<SoundSettings>) => void;

export const VOL_KEY = "gt_volume", MUTE_KEY = "gt_muted";
const DEFAULT_VOLUME = 0.7; // first-session level: the master leaves headroom (Phone → Settings to change it)

function read(): SoundSettings {
  const s: SoundSettings = { muted: false, volume: DEFAULT_VOLUME };
  try {
    const v = localStorage.getItem(VOL_KEY), n = Number(v);
    if (v !== null && v !== "" && isFinite(n)) s.volume = Math.min(1, Math.max(0, n));
    s.muted = localStorage.getItem(MUTE_KEY) === "1";
  } catch { /* private mode */ }
  return s;
}

const state = read();
const listeners = new Set<Listener>();
const emit = () => { for (const f of listeners) { try { f(state); } catch (e) { console.warn("sound settings listener", e); } } };

if (typeof addEventListener !== "undefined") {
  addEventListener("storage", (e) => {
    if (e.key !== VOL_KEY && e.key !== MUTE_KEY && e.key !== null) return;
    const s = read(); if (s.muted === state.muted && s.volume === state.volume) return;
    Object.assign(state, s); emit();
  });
}

export const soundSettings = {
  get muted() { return state.muted; },
  get volume() { return state.volume; },
  /** Effective master gain (0 while muted). */
  get gain() { return state.muted ? 0 : state.volume; },
  /** Update (and remember) the settings; listeners hear about real changes only. */
  set(p: Partial<SoundSettings>) {
    const muted = p.muted ?? state.muted, volume = p.volume === undefined ? state.volume : Math.min(1, Math.max(0, Number(p.volume) || 0));
    if (muted === state.muted && volume === state.volume) return;
    state.muted = muted; state.volume = volume;
    try { localStorage.setItem(VOL_KEY, String(volume)); localStorage.setItem(MUTE_KEY, muted ? "1" : "0"); } catch { /* ignore */ }
    emit();
  },
  /** Subscribe; returns the unsubscribe function. */
  on(f: Listener): () => void { listeners.add(f); return () => { listeners.delete(f); }; },
};
