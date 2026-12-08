/**
 * Movement-feel settings (Settings → Display & sound: Vibration; Settings → Camera: look). Persisted in localStorage
 * like the other settings (audio/settings.ts, camera/rigs.ts); without storage the defaults apply.
 *   gt_vibrate "1"/"0" (default on)
 */
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export const feelSettings = {
  vibrate: get("gt_vibrate") !== "0",
  setVibrate(on: boolean) { this.vibrate = on; put("gt_vibrate", on ? "1" : "0"); },
};

/** Phones that can buzz (iOS Safari can't: the row is hidden there). */
export const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
