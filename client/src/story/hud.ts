/**
 * Story HUD tracker (docs/STORY.md §9): chapter kicker, quest, objective, distance + bearing arrow, action buttons.
 * Sits top-left under the place title; collapses to the quest line.
 */
import "./story.css";
import { esc } from "./ui";

export interface TrackerView {
  kicker: string; quest: string; obj: string;
  dist?: number | null; inside?: boolean;
  buttons: { id: string; label: string; go?: boolean }[];
}

export class Tracker {
  el = document.createElement("div");
  private arrow: HTMLElement | null = null;
  private last = "";
  private min = false;
  onButton: (id: string) => void = () => {};
  onOpen: () => void = () => {};

  constructor() {
    this.el.className = "sy-tracker"; this.el.hidden = true; this.el.setAttribute("aria-live", "polite");
    try { this.min = localStorage.getItem("gt_story_tk_min") === "1"; } catch { /* ignore */ }
    (document.getElementById("ui") ?? document.body).appendChild(this.el);
    for (const ev of ["pointerdown", "wheel", "touchstart"]) this.el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button"); if (!b) return;
      if (b.dataset.a === "min") { this.min = !this.min; try { localStorage.setItem("gt_story_tk_min", this.min ? "1" : "0"); } catch { /* ignore */ } this.last = ""; this.el.classList.toggle("min", this.min); return; }
      if (b.dataset.a === "open") return this.onOpen();
      if (b.dataset.b) this.onButton(b.dataset.b);
    });
  }

  set(v: TrackerView | null) {
    if (!v) { this.el.hidden = true; this.last = ""; return; }
    this.el.hidden = false;
    const dist = v.inside ? "Indoors" : v.dist == null ? "" : v.dist < 15 ? "You're here" : v.dist < 1000 ? `${Math.round(v.dist)} m` : `${(v.dist / 1000).toFixed(1)} km`;
    const key = JSON.stringify([v.kicker, v.quest, v.obj, dist, v.buttons, this.min]);
    if (key === this.last) return; this.last = key;
    this.el.classList.toggle("min", this.min);
    this.el.innerHTML = `<div class="sy-tk-k"><button data-a="open" title="Open Phone → Story">${esc(v.kicker)}</button><button data-a="min" aria-label="${this.min ? "Expand" : "Collapse"} tracker">${this.min ? "▸" : "▾"}</button></div>
      <div class="sy-tk-q">${esc(v.quest)}</div>
      <div class="sy-tk-o"><i></i><span>${esc(v.obj)}</span></div>
      ${dist ? `<div class="sy-tk-d">${v.dist != null && !v.inside ? `<span class="sy-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 3l6 15-6-4-6 4z" fill="#fff"/></svg></span>` : ""}<span>${esc(dist)}</span></div>` : ""}
      ${v.buttons.length ? `<div class="sy-tk-b">${v.buttons.map((b) => `<button data-b="${esc(b.id)}" class="${b.go ? "go" : ""}">${esc(b.label)}</button>`).join("")}</div>` : ""}`;
    this.arrow = this.el.querySelector(".sy-arrow");
  }
  /** Bearing to the target relative to where the camera looks, radians clockwise. */
  setArrow(rad: number | null) { if (this.arrow) this.arrow.style.transform = rad == null ? "" : `rotate(${rad}rad)`; }
  hide() { this.set(null); }
}
