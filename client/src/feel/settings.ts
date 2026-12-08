/**
 * Movement-feel settings (Settings → Display & sound: Vibration; Settings → Camera: look). Persisted in localStorage
 * like the other settings (audio/settings.ts, camera/rigs.ts); without storage the defaults apply.
 *   gt_vibrate "1"/"0" (default on) · gt_look_sens 0.5..2 (default 1) · gt_look_invert "1"/"0" · gt_mouselock "1"/"0"
 */
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

const sens0 = Number(get("gt_look_sens"));
export const clampSens = (v: number) => Math.min(2, Math.max(0.5, Number.isFinite(v) ? v : 1));

/** Look drag: read by Player's pointer drag (player.ts) and the pointer-lock mouselook (feel/look.ts). */
export const lookSettings = {
  /** Turn-per-pixel multiplier, 0.5×–2×. */
  sens: get("gt_look_sens") ? clampSens(sens0) : 1,
  invert: get("gt_look_invert") === "1",
  /** Desktop: click the view to lock the pointer, Esc releases (default off). */
  mouseLock: get("gt_mouselock") === "1",
  /** -1 when vertical look is inverted. */
  get ySign() { return this.invert ? -1 : 1; },
  setSens(v: number) { this.sens = clampSens(v); put("gt_look_sens", String(this.sens)); },
  setInvert(on: boolean) { this.invert = on; put("gt_look_invert", on ? "1" : "0"); },
  setMouseLock(on: boolean) { this.mouseLock = on; put("gt_mouselock", on ? "1" : "0"); if (!on) this.onLockOff?.(); },
  onLockOff: undefined as undefined | (() => void),
};

export const feelSettings = {
  vibrate: get("gt_vibrate") !== "0",
  setVibrate(on: boolean) { this.vibrate = on; put("gt_vibrate", on ? "1" : "0"); },
};

/** Phones that can buzz (iOS Safari can't: the row is hidden there). */
export const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
