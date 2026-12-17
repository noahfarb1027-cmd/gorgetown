/**
 * Open world, first visit (mode.ts): a short, NON-BLOCKING intro to what Gorge Town is and what to try — no clicks
 * needed. A small card in the top left steps through a few tips on its own (minimap, markers + minigames, the scooter,
 * camera views), and fades away once the player has moved around and seen them (or after ~40 s). The controls chips
 * and the Quick Tour trail (onboarding.ts) do the rest, marking themselves done as each control is used.
 * Touch devices get touch wording. Shown once per device (localStorage "gt_ow_intro"); Help → "Show the intro again"
 * (or the "gt:welcome" event) brings it back.
 */
import { keymap } from "../input/keymap";
import { esc } from "./dom";
import { keepAside } from "./clear";

const KEY = "gt_ow_intro";
export const welcomeSeen = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return true; } };

export function setupWelcome(h: { pos(): { x: number; z: number }; busy(): boolean; tips: boolean; live(): string | null }) {
  const touch = matchMedia("(pointer: coarse)").matches;
  const k = (a: Parameters<typeof keymap.short>[0]) => `<kbd>${esc(keymap.short(a))}</kbd>`;
  const tips: [string, string][] = touch ? [
    ["Gorge Town", "The real Cornell campus, building for building — and everyone you see is another player, live."],
    ["Move", "Drag the joystick (bottom left) to walk; drag anywhere else to look around."],
    ["Minimap", "Top right: you're the red arrow, other players are white dots. Tap it for the full campus map."],
    ["Minigames", "Orange markers on the map are minigames. Walk up and tap the prompt to play."],
    ["Get around faster", "The scooter button (bottom right) — and the camera button switches views."],
  ] : [
    ["Gorge Town", "The real Cornell campus, building for building — and everyone you see is another player, live."],
    ["Move", `${k("forward")}${k("left")}${k("back")}${k("right")} to walk, hold ${k("run")} to run, drag the mouse to look.`],
    ["Minimap", `Top right: you're the red arrow, other players are white dots. ${k("map")} opens the full campus map.`],
    ["Minigames", `Orange markers are minigames: walk up and press ${k("interact")} to play. Bux you win stay on this device.`],
    ["Get around", `${k("scooter")} hops on the scooter, ${k("view")} switches camera views. Phone → Settings changes your look.`],
  ];
  const el = document.createElement("aside");
  el.className = "gt-welcome"; el.hidden = true; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
  (document.getElementById("ui") ?? document.body).appendChild(el);
  keepAside(el, true, "is-tight"); // never over the Quick Tour card, minimap or touch controls (ui/clear.ts); compact when that's all that fits
  let lastT = 0, i = 0, t = 0, shownT = 0, on = false, walked = 0, last: { x: number; z: number } | null = null;
  const paint = () => {
    const [h1, body0] = tips[i], lv = i === 0 ? h.live() : null;
    const body = lv ? `${body0} <span class="gt-welcome-live"><i class="gt-live-dot"></i>${esc(lv)}</span>` : body0;
    el.classList.remove("line");
    el.innerHTML = `<div class="gt-welcome-k">${i === 0 ? "WELCOME" : `TIP ${i} OF ${tips.length - 1}`}</div><b>${esc(h1)}</b><p>${body}</p><button type="button" class="gt-welcome-x" aria-label="Hide tips">✕</button><i class="gt-welcome-bar" style="--n:${tips.length};--i:${i}"></i>`;
    el.querySelector<HTMLButtonElement>(".gt-welcome-x")!.onclick = () => close();
  };
  function open() { i = 0; t = 0; shownT = 0; on = true; walked = 0; last = null; el.hidden = false; el.className = "gt-welcome"; paint(); try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ } }
  function close() {
    if (!on) return; on = false; el.classList.add("out");
    setTimeout(() => { if (!on) el.hidden = true; }, 600);
    try { localStorage.setItem(KEY, "1"); } catch { /* ignore */ }
  }
  addEventListener("gt:welcome", () => open());
  if (h.tips && !welcomeSeen()) setTimeout(open, 1800);
  /** Everyone else, once on entering: the live count as one calm line that fades by itself (no tips, no buttons). */
  else setTimeout(() => {
    const lv = h.live(); if (!lv || on) return;
    el.className = "gt-welcome line"; el.hidden = false;
    el.innerHTML = `<p><i class="gt-live-dot"></i>${esc(lv)}</p>`;
    setTimeout(() => { if (!on) { el.classList.add("out"); setTimeout(() => { if (!on) el.hidden = true; }, 600); } }, 5000);
  }, 3500);
  return {
    open, close,
    update(_dt: number) {
      // wall-clock seconds (a slow device's frame dt is clamped; the tips should still read at reading speed)
      const now = performance.now(), dt = Math.min(1, (now - (lastT || now)) / 1000); lastT = now;
      if (!on) return;
      el.classList.toggle("dim", h.busy());
      if (h.busy()) return;
      t += dt; shownT += dt;
      const p = h.pos(); if (last) { const d = Math.hypot(p.x - last.x, p.z - last.z); if (d < 20) walked += d; } last = { x: p.x, z: p.z };
      // each tip holds ~6 s; after the last one, or once you've walked ~25 m and seen half of them, it fades out
      if (t > 6.5) { t = 0; if (i < tips.length - 1) { i++; paint(); } else close(); }
      if ((walked > 25 && i >= 2 && t > 4) || shownT > 45) close();
    },
    debug: () => ({ on, i, n: tips.length }),
    /** QA (scripts/qa/touch_layout.cjs): show tip `n` now (opening the card if needed), its timer restarted. */
    tip(n: number) { if (!on) open(); i = Math.max(0, Math.min(tips.length - 1, n)); t = 0; shownT = 0; paint(); },
  };
}
