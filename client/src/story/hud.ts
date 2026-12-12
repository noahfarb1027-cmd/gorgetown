/**
 * Story HUD tracker (docs/STORY.md §9): chapter kicker, quest, objective, distance + bearing arrow, action buttons.
 * Sits top-left under the place title; collapses to the quest line.
 */
import * as THREE from "three";
import "./story.css";
import { esc } from "./ui";

export interface TrackerView {
  kicker: string; quest: string; obj: string;
  dist?: number | null; inside?: boolean;
  /** the exact action ("Press E at the glowing marker…"), and what a gated step is waiting for */
  how?: string; wait?: string;
  /** one short line where Travel would be when you haven't been there yet ("First time: walk there…") */
  note?: string;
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
    const key = JSON.stringify([v.kicker, v.quest, v.obj, dist, v.buttons, this.min, v.how, v.wait, v.note]);
    if (key === this.last) return; this.last = key;
    this.el.classList.toggle("min", this.min);
    this.el.innerHTML = `<div class="sy-tk-k"><button data-a="open" title="Open Phone → Story">${esc(v.kicker)}</button><button data-a="min" aria-label="${this.min ? "Expand" : "Collapse"} tracker">${this.min ? "▸" : "▾"}</button></div>
      <div class="sy-tk-q">${esc(v.quest)}</div>
      <div class="sy-tk-o"><i></i><span>${esc(v.obj)}</span></div>
      ${v.how ? `<div class="sy-tk-how">${esc(v.how)}</div>` : ""}${v.wait ? `<div class="sy-tk-wait">⏳ ${esc(v.wait)}</div>` : ""}
      ${dist ? `<div class="sy-tk-d">${v.dist != null && !v.inside ? `<span class="sy-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M12 3l6 15-6-4-6 4z" fill="#fff"/></svg></span>` : ""}<span>${esc(dist)}</span></div>` : ""}
      ${v.note ? `<div class="sy-tk-walk">${esc(v.note)}</div>` : ""}
      ${v.buttons.length ? `<div class="sy-tk-b">${v.buttons.map((b) => `<button data-b="${esc(b.id)}" class="${b.go ? "go" : ""}">${esc(b.label)}</button>`).join("")}</div>` : ""}`;
    this.arrow = this.el.querySelector(".sy-arrow");
  }
  /** Bearing to the target relative to where the camera looks, radians clockwise. */
  setArrow(rad: number | null) { if (this.arrow) this.arrow.style.transform = rad == null ? "" : `rotate(${rad}rad)`; }
  hide() { this.set(null); }
}

/**
 * The on-screen pin for the current objective's exact interaction point (a door, an NPC, an activity marker, an
 * indoor hotspot or the way through to it): a label + distance floating over the spot, or an arrow clamped to the
 * screen edge when it's off-screen / behind you. Projected every frame with the world camera.
 */
export class ScreenPin {
  el = document.createElement("div");
  private v = new THREE.Vector3();
  private key = "";
  constructor() {
    this.el.className = "sy-pin"; this.el.hidden = true; this.el.setAttribute("aria-hidden", "true");
    this.el.innerHTML = `<span class="sy-pin-a"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3l6 15-6-4-6 4z" fill="currentColor"/></svg></span><b></b><small></small>`;
    (document.getElementById("ui") ?? document.body).appendChild(this.el);
  }
  /** p: world point (already lifted to where the pin should float); null hides. */
  update(cam: THREE.Camera | null, p: { x: number; y: number; z: number; label: string; dist: number } | null) {
    if (!cam || !p) { this.el.hidden = true; return; }
    const W = innerWidth, H = innerHeight;
    const v = this.v.set(p.x, p.y, p.z).applyMatrix4(cam.matrixWorldInverse);
    const behind = v.z > -0.1;
    v.applyMatrix4((cam as THREE.PerspectiveCamera).projectionMatrix);
    let sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    if (behind) { sx = W - sx; sy = H - 40; } // behind: mirror horizontally, park at the bottom edge
    const m = 46, top = 150, on = !behind && sx > m && sx < W - m && sy > top && sy < H - m;
    let ang = 0;
    if (!on) {
      const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy;
      ang = Math.atan2(dx, -dy); // 0 = up
      const kx = dx ? (dx > 0 ? (W - m - cx) / dx : (m - cx) / dx) : Infinity, ky = dy ? (dy > 0 ? (H - m - cy) / dy : (top - cy) / dy) : Infinity;
      const k = Math.min(kx, ky, 1); sx = cx + dx * k; sy = cy + dy * k;
    }
    this.el.hidden = false;
    this.el.classList.toggle("edge", !on);
    this.el.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
    const d = p.dist < 1000 ? `${Math.round(p.dist)} m` : `${(p.dist / 1000).toFixed(1)} km`;
    const key = `${p.label}|${d}|${on ? 0 : Math.round(ang * 20)}`;
    if (key !== this.key) {
      this.key = key;
      this.el.querySelector("b")!.textContent = p.label; this.el.querySelector("small")!.textContent = d;
      this.el.querySelector<HTMLElement>(".sy-pin-a")!.style.transform = on ? "rotate(180deg)" : `rotate(${ang}rad)`;
    }
  }
}

/** Arrival banner: "You're at Olin Library — Walk in through the door under the beacon." Non-blocking, fades out. */
export class ArrivalBanner {
  el = document.createElement("div");
  private t = 0;
  /** QA: how many banners have shown, and the last one's text */
  count = 0; last = "";
  constructor() {
    this.el.className = "sy-arrive"; this.el.hidden = true; this.el.setAttribute("role", "status"); this.el.setAttribute("aria-live", "polite");
    (document.getElementById("ui") ?? document.body).appendChild(this.el);
  }
  show(kicker: string, action: string, sub = "", ms = 7000) {
    this.el.innerHTML = `<div class="sy-k">${esc(kicker)}</div><p>${esc(action)}</p>${sub ? `<small>${esc(sub)}</small>` : ""}`;
    this.count++; this.last = `${kicker} · ${action}`;
    this.el.hidden = false; this.el.classList.remove("out"); void this.el.offsetWidth; this.el.classList.add("in");
    clearTimeout(this.t); this.t = window.setTimeout(() => this.hide(), ms);
  }
  hide() { this.el.classList.remove("in"); this.el.hidden = true; }
  get text() { return this.el.hidden ? "" : this.el.textContent ?? ""; }
}
