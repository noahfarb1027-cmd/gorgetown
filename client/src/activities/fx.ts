/**
 * Shared mini-game feedback: score pops, screen flashes, coach banners (tutorial hints), and a read-only QA probe.
 * Everything renders into the activity's own `ctx.hud`, so the runner clears it after each run.
 */
import "./fx.css";

export type Tone = "good" | "bad" | "gold" | "info";

/** Floating "+120" (or any text) that rises and fades. x/y in % of the HUD (default: centre, a bit above middle). */
export function pop(hud: HTMLElement, text: string, tone: Tone = "good", x = 50, y = 38, big = false) {
  const el = document.createElement("div");
  el.className = `fx-pop is-${tone}${big ? " is-big" : ""}`;
  el.textContent = text;
  el.style.left = `${x}%`; el.style.top = `${y}%`;
  hud.appendChild(el);
  setTimeout(() => el.remove(), 1100);
}

/** Brief full-screen tint: green for good, red for a miss. */
export function flash(hud: HTMLElement, tone: Tone = "bad") {
  const el = document.createElement("div");
  el.className = `fx-flash is-${tone}`;
  hud.appendChild(el);
  setTimeout(() => el.remove(), 420);
}

/** Coach banner (tutorial / goal text) under the top HUD. Pass "" to hide. Persists until replaced unless `ms`. */
export function coach(hud: HTMLElement, html: string, ms = 0) {
  let el = hud.querySelector<HTMLElement>(":scope > .fx-coach");
  if (!el) { el = document.createElement("div"); el.className = "fx-coach"; hud.appendChild(el); }
  const box = el;
  box.innerHTML = html; box.classList.toggle("is-on", !!html);
  const id = String(Math.random()); box.dataset.id = id;
  if (ms && html) setTimeout(() => { if (box.dataset.id === id) box.classList.remove("is-on"); }, ms);
}

/** Short shake of the HUD-layer's parent stage (CSS only). */
export function shake(hud: HTMLElement) {
  hud.classList.remove("fx-shake"); void hud.offsetWidth; hud.classList.add("fx-shake");
}

/**
 * QA probe: games publish a small, read-only snapshot of their state here so bots (scripts/qa/games.cjs) can time
 * REAL inputs (they still press keys / tap). Never used by gameplay.
 */
export function qa(state: Record<string, unknown> | null) {
  (window as unknown as { __act?: unknown }).__act = state;
}

/** Touch layouts: move an on-screen button (ctx.button) to the bottom-LEFT corner (next to the pause button),
 *  so ◀ / ▶ sit under the left and right thumbs instead of stacking on the right. */
export function toLeftThumb(btn: HTMLElement | null | undefined) {
  if (!btn) return;
  btn.style.position = "fixed";
  btn.style.left = "calc(74px + var(--sal, 0px))";
  btn.style.bottom = "calc(22px + var(--sab, 0px))";
}
