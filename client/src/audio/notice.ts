/**
 * First-session sound cues, so the world audio isn't a mystery:
 *  - soundHint(): a small "🔊 Sound on · Settings" chip the first time audio starts (once per device), which opens
 *    Phone → Settings at the volume slider
 *  - caption(): a subtle, non-interactive line under the action ("McGraw Tower chimes the hour"), like a subtitle
 * Both live in #ui (the HUD root), respect reduced motion via the HUD's global rule, and never steal focus or keys.
 */

const CSS = `
.gt-snd { position: absolute; left: 50%; bottom: calc(92px + env(safe-area-inset-bottom, 0px)); transform: translate(-50%, 8px);
  display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,.22);
  background: rgba(30,31,27,.88); color: #f4f1ea; font: 500 calc(13px * var(--ts, 1))/1.2 var(--sans, system-ui, sans-serif); cursor: pointer;
  opacity: 0; transition: opacity .3s ease, transform .3s ease; white-space: nowrap; }
.gt-snd.is-in { opacity: 1; transform: translate(-50%, 0); }
.gt-snd u { text-decoration: none; border-bottom: 1px solid rgba(244,241,234,.5); }
.gt-snd:hover u { border-bottom-color: #f4f1ea; }
.gt-cap { position: absolute; left: 50%; bottom: calc(196px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%);
  max-width: min(86vw, 460px); padding: 4px 10px; border-radius: 3px; background: rgba(20,20,18,.55); color: rgba(244,241,234,.92);
  font: italic 400 calc(13px * var(--ts, 1))/1.3 var(--sans, system-ui, sans-serif); text-align: center; pointer-events: none !important;
  opacity: 0; transition: opacity .6s ease; }
.gt-cap.is-in { opacity: 1; }
.gt-phone .ph-vol.gt-flash { outline: 2px solid #e8c35a; outline-offset: 3px; border-radius: 4px; }
`;
let styled = false;
function root(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  if (!styled) { styled = true; const s = document.createElement("style"); s.textContent = CSS; document.head.appendChild(s); }
  return document.getElementById("ui") ?? document.body;
}
/** localStorage flag: true the first time `key` is asked for on this device (and remembered); true without storage. */
export function firstTime(key: string): boolean {
  try { if (localStorage.getItem(key)) return false; localStorage.setItem(key, "1"); } catch { /* private mode: show it */ }
  return true;
}

/** "🔊 Sound on · Settings" — once per device; click → `openSettings` (Phone → Settings, volume slider). */
export function soundHint(openSettings: () => void, ms = 8000) {
  if (!firstTime("gt_sound_hint")) return;
  const r = root(); if (!r) return;
  const b = document.createElement("button");
  b.className = "gt-snd"; b.type = "button";
  b.setAttribute("aria-label", "Sound is on. Open Settings to change the volume");
  b.innerHTML = `<span aria-hidden="true">🔊</span><span>Sound on · <u>Settings</u></span>`;
  r.appendChild(b);
  requestAnimationFrame(() => b.classList.add("is-in"));
  let gone = false;
  const hide = () => { if (gone) return; gone = true; b.classList.remove("is-in"); setTimeout(() => b.remove(), 350); };
  b.addEventListener("pointerdown", (e) => e.stopPropagation()); // not a world click (no camera grab)
  b.addEventListener("click", () => { hide(); openSettings(); });
  setTimeout(hide, ms);
}

/** Bring the volume slider of an open Phone → Settings into view and flash it briefly. */
export function focusVolume() {
  requestAnimationFrame(() => {
    const v = document.querySelector<HTMLInputElement>(".gt-phone [data-vol]");
    if (!v) return;
    v.scrollIntoView({ block: "center" }); v.focus({ preventScroll: true }); v.classList.add("gt-flash");
    setTimeout(() => v.classList.remove("gt-flash"), 1800);
  });
}

/** A subtle caption for a sound (subtitle style), shown after `delayMs` for `ms`. */
export function caption(text: string, delayMs = 0, ms = 5000) {
  setTimeout(() => {
    const r = root(); if (!r) return;
    const c = document.createElement("div");
    c.className = "gt-cap"; c.setAttribute("role", "status"); c.textContent = text;
    r.appendChild(c);
    requestAnimationFrame(() => c.classList.add("is-in"));
    setTimeout(() => { c.classList.remove("is-in"); setTimeout(() => c.remove(), 700); }, ms);
  }, Math.max(0, delayMs));
}
