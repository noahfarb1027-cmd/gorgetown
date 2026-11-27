import type { PlaceEntry } from "./index";

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll<T>(sel));
export const uiRoot = () => document.getElementById("ui") ?? document.body.appendChild(Object.assign(document.createElement("div"), { id: "ui" }));
export function el(tag: string, cls = "", html = ""): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

const svg = (d: string, extra = "") => `<svg class="gt-ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const ICON = {
  map: svg(`<path d="M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20z"/><path d="M9 4v13.5M15 6.5V20"/>`),
  close: svg(`<path d="M6 6l12 12M18 6 6 18"/>`),
  out: svg(`<path d="M8 16 16 8M9.5 8H16v6.5"/>`, `style="width:14px;height:14px"`),
  plus: svg(`<path d="M12 6v12M6 12h12"/>`),
  minus: svg(`<path d="M6 12h12"/>`),
  locate: svg(`<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>`),
  say: svg(`<path d="M4.5 5.5h15v10h-8l-4 3.5v-3.5h-3z"/>`),
  needle: `<svg class="gt-needle" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3l5 16-5-3.6L7 19z" fill="currentColor"/></svg>`,
};

// ── geometry: x east, z south, bearing 0° = north ──
const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const DIR_WORDS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export const WALK_M_PER_MIN = 80;
export function bearing(fx: number, fz: number, tx: number, tz: number) { return (Math.atan2(tx - fx, -(tz - fz)) * 180 / Math.PI + 360) % 360; }
export const compass = (deg: number) => DIRS[Math.round(deg / 45) % 8];
export const compassWord = (deg: number) => DIR_WORDS[Math.round(deg / 45) % 8];
export const dist = (ax: number, az: number, bx: number, bz: number) => Math.hypot(ax - bx, az - bz);
export const walkMin = (m: number) => Math.max(1, Math.round(m / WALK_M_PER_MIN));
export const placeName = (p: PlaceEntry) => p.facts?.name || p.name;
export const placeZone = (p: PlaceEntry) => p.facts?.zone || p.zone || "";
export const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
