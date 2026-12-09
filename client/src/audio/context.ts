/**
 * The game's one AudioContext (B4). iOS Safari allows only a few per page and each one costs a hardware stream, so the
 * world audio (ambient.ts, and feel/ on its fxBus), the activity sfx, the bikes, the haunted house and the minigames
 * all build their sub-graphs into this one. Created lazily (the first time inside a user gesture), resumed on every
 * gesture (iOS parks it after calls / Siri: "interrupted"), suspended while the tab is hidden or sound is muted.
 * Nobody else closes or suspends it: a module that is done disconnects its own nodes.
 */
import { soundSettings } from "./settings";

let ctx: AudioContext | null = null, failed = false, wired = false;
/** QA: how many contexts were made (must stay ≤ 1). */
export const audioStats = { made: 0 };

/** The shared context, created on first use; null when WebAudio is missing or refused. */
export function audioCtx(): AudioContext | null {
  if (ctx || failed) return ctx;
  const C = typeof window === "undefined" ? undefined : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
  if (!C) { failed = true; return null; }
  try { ctx = new C({ latencyHint: "interactive" }); } catch { try { ctx = new C(); } catch { failed = true; return null; } }
  audioStats.made++;
  wire(); syncAudio();
  return ctx;
}

/** The shared context if it exists already (never creates one). */
export const peekAudio = () => ctx;

/** Running when the player can hear it (visible, not muted), suspended otherwise. Safe to call any time. */
export function syncAudio() {
  const c = ctx; if (!c) return;
  const want = !soundSettings.muted && !(typeof document !== "undefined" && document.hidden);
  try {
    if (want && c.state !== "running") void c.resume().catch(() => {});
    else if (!want && c.state === "running") void c.suspend().catch(() => {});
  } catch { /* ignore */ }
}

function wire() {
  if (wired || typeof addEventListener === "undefined") return;
  wired = true;
  for (const e of ["pointerdown", "keydown", "touchend"]) addEventListener(e, syncAudio, true);
  document.addEventListener("visibilitychange", syncAudio);
  soundSettings.on(syncAudio);
}
