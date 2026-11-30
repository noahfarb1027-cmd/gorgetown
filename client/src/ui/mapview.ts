import { ICON, el, esc, placeName, placeZone } from "./dom";
import { navHooks } from "./nav";
import { featureLocked } from "../story/lock";
import type { HudHost, PlaceEntry } from "./index";

interface Bounds { minX: number; minZ: number; maxX: number; maxZ: number }
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** North-up pan/zoom map: image (or a quiet grid when there is none), pins, the player and other players. */
export class MapView {
  el: HTMLElement;
  private world: HTMLElement; private layer: HTMLElement; private me: HTMLElement; private others: HTMLElement;
  /** Minigame highlights (navHooks.activities): always-on gold badges so open-world players can see where to play. */
  private acts: HTMLElement; private actList: { x: number; z: number; n: HTMLElement }[] = [];
  private b: Bounds; private s = 0.4; private cx = 0; private cz = 0; private W = 0; private H = 0;
  private places: PlaceEntry[] = []; private pins = new Map<string, HTMLElement>(); private sel: string | null = null;
  private pending: (() => void) | null = null; private ro: ResizeObserver; private dragged = false;
  /** Navigation marks (ui/nav.ts): a dropped pin, the active waypoint and the objective. */
  private marks: Record<"drop" | "wp" | "obj", { n: HTMLElement; x: number; z: number } | null> = { drop: null, wp: null, obj: null };

  constructor(private host: HudHost, private opts: { interactive?: boolean; onPick?: (id: string) => void; onDrop?: (x: number, z: number) => void } = {}) {
    const interactive = opts.interactive !== false;
    this.el = el("div", "gt-map" + (interactive ? "" : " is-static"));
    this.world = el("div", "gt-map-world");
    this.layer = el("div", "gt-map-layer");
    this.others = el("div", "gt-map-others");
    this.me = el("div", "gt-me", `<i></i>`);
    this.acts = el("div", "gt-map-acts");
    this.layer.append(this.acts, this.others, this.me);
    this.el.append(this.world, this.layer, el("div", "gt-map-north", "N"));
    const m = host.map;
    if (m) {
      this.b = m;
      const img = new Image();
      img.alt = ""; img.draggable = false; img.decoding = "async"; img.src = m.url;
      img.style.width = `${m.maxX - m.minX}px`; img.style.height = `${m.maxZ - m.minZ}px`;
      this.world.appendChild(img);
    } else {
      const ps = host.places(), me = host.player();
      const xs = ps.map((p) => p.x).concat(me.x), zs = ps.map((p) => p.z).concat(me.z);
      this.b = { minX: Math.min(...xs) - 250, maxX: Math.max(...xs) + 250, minZ: Math.min(...zs) - 250, maxZ: Math.max(...zs) + 250 };
      this.el.classList.add("is-blank");
      this.world.style.width = `${this.b.maxX - this.b.minX}px`; this.world.style.height = `${this.b.maxZ - this.b.minZ}px`;
      // zone names stand in for the missing picture
      const zones = new Map<string, { x: number; z: number; n: number }>();
      for (const p of ps) { const k = placeZone(p); if (!k) continue; const a = zones.get(k) ?? { x: 0, z: 0, n: 0 }; a.x += p.x; a.z += p.z; a.n++; zones.set(k, a); }
      for (const [k, a] of zones) { const t = el("span", "gt-map-zone", esc(k)); t.dataset.x = String(a.x / a.n); t.dataset.z = String(a.z / a.n); this.layer.prepend(t); }
    }
    this.cx = (this.b.minX + this.b.maxX) / 2; this.cz = (this.b.minZ + this.b.maxZ) / 2;
    if (interactive) this.bind();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
  }

  private bind() {
    const ctl = el("div", "gt-map-ctl", `<button type="button" data-z="me" aria-label="Centre on me">${ICON.locate}</button><button type="button" data-z="out" aria-label="Zoom out">${ICON.minus}</button><button type="button" data-z="in" aria-label="Zoom in">${ICON.plus}</button>`);
    this.el.appendChild(ctl);
    ctl.addEventListener("pointerdown", (e) => e.stopPropagation());
    ctl.addEventListener("click", (e) => {
      const z = (e.target as HTMLElement).closest<HTMLElement>("[data-z]")?.dataset.z;
      if (z === "me") { const p = this.host.player(); this.centerOn(p.x, p.z, 1.1); }
      else if (z) this.zoomAt(z === "in" ? 1.6 : 1 / 1.6, this.W / 2, this.H / 2);
    });
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    this.el.addEventListener("pointerdown", (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (pts.size === 1) this.dragged = false; pinch = 0; });
    this.el.addEventListener("pointermove", (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!this.dragged && Math.hypot(dx, dy) < 5 && pts.size === 1) return;
      if (!this.dragged) { this.dragged = true; this.el.setPointerCapture(e.pointerId); this.el.classList.add("is-drag"); }
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size >= 2) {
        const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), r = this.el.getBoundingClientRect();
        if (pinch) this.zoomAt(d / pinch, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        pinch = d;
      } else { this.cx -= dx / this.s; this.cz -= dy / this.s; this.paint(); }
    });
    const up = (e: PointerEvent) => {
      const single = pts.size === 1;
      pts.delete(e.pointerId); pinch = 0; this.el.classList.remove("is-drag");
      // touch: a tap on open ground (not a pin, not the buttons) drops a pin; the mouse uses right-click (below)
      if (e.type === "pointerup" && single && !this.dragged && e.pointerType !== "mouse" && this.opts.onDrop && !(e.target as HTMLElement).closest("[data-id], .gt-map-ctl")) this.drop(e.clientX, e.clientY);
    };
    this.el.addEventListener("pointerup", up); this.el.addEventListener("pointercancel", up);
    this.el.addEventListener("contextmenu", (e) => { e.preventDefault(); if (this.opts.onDrop) this.drop(e.clientX, e.clientY); });
    this.el.addEventListener("wheel", (e) => { e.preventDefault(); const r = this.el.getBoundingClientRect(); this.zoomAt(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    this.el.addEventListener("dblclick", (e) => { const r = this.el.getBoundingClientRect(); this.zoomAt(1.8, e.clientX - r.left, e.clientY - r.top); });
    this.layer.addEventListener("click", (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
      if (id && !this.dragged) this.opts.onPick?.(id);
    });
  }

  /** Client px → world x/z on the current view. */
  toWorld(clientX: number, clientY: number) {
    const r = this.el.getBoundingClientRect();
    return { x: this.cx + (clientX - r.left - this.W / 2) / this.s, z: this.cz + (clientY - r.top - this.H / 2) / this.s };
  }
  private drop(clientX: number, clientY: number) {
    const w = this.toWorld(clientX, clientY), b = this.b;
    if (w.x < b.minX || w.x > b.maxX || w.z < b.minZ || w.z > b.maxZ) return;
    this.opts.onDrop?.(w.x, w.z);
  }
  /** Show / move / remove a navigation mark (null removes it). */
  setMark(kind: "drop" | "wp" | "obj", p: { x: number; z: number } | null) {
    const m = this.marks[kind];
    if (!p) { m?.n.remove(); this.marks[kind] = null; return; }
    if (m) { m.x = p.x; m.z = p.z; } else { const n = el("div", `gt-map-${kind}`); this.layer.insertBefore(n, this.me); this.marks[kind] = { n, x: p.x, z: p.z }; }
    this.placeMarks();
  }
  /** Rebuild the minigame highlights (cheap: a couple of dozen markers). Hidden while Story Mode locks activities. */
  private buildActs() {
    this.acts.textContent = ""; this.actList = [];
    if (featureLocked("activities")) return;
    for (const a of navHooks.activities()) {
      const n = el("button", "gt-map-act", `<b aria-hidden="true">★</b><span>${esc(a.label ?? "Minigame")}</span>`) as HTMLButtonElement;
      n.title = `${a.label ?? "Minigame"} · tap to set a waypoint`;
      n.addEventListener("click", (e) => { e.stopPropagation(); this.opts.onDrop?.(a.x, a.z); });
      this.acts.appendChild(n); this.actList.push({ x: a.x, z: a.z, n });
    }
  }
  private placeActs() {
    // labels never collide: a badge whose label would overlap an earlier one shows just its star (hover reveals it)
    const s = this.s, boxes: { x: number; y: number }[] = [];
    for (const a of this.actList) {
      const x = a.x * s, y = a.z * s;
      a.n.style.transform = `translate(${x}px, ${y}px)`;
      const clash = boxes.some((b) => Math.abs(b.y - y) < 24 && x > b.x - 150 && x < b.x + 150);
      a.n.classList.toggle("is-tight", clash);
      if (!clash) boxes.push({ x, y });
    }
  }
  private placeMarks() { const s = this.s; for (const m of Object.values(this.marks)) if (m) m.n.style.transform = `translate(${m.x * s}px, ${m.z * s}px)`; }
  private minS() { return Math.min(this.W / (this.b.maxX - this.b.minX), this.H / (this.b.maxZ - this.b.minZ)) || 0.05; }
  private resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    const first = !this.W;
    this.W = w; this.H = h;
    if (this.pending) { const f = this.pending; this.pending = null; f(); }
    else if (first) this.fit(this.places);
    else this.rescale();
  }
  private zoomAt(f: number, px: number, py: number) {
    const s0 = this.s, s1 = clamp(s0 * f, this.minS(), 5);
    const wx = this.cx + (px - this.W / 2) / s0, wz = this.cz + (py - this.H / 2) / s0;
    this.s = s1; this.cx = wx - (px - this.W / 2) / s1; this.cz = wz - (py - this.H / 2) / s1;
    this.rescale();
  }

  setPlaces(list: PlaceEntry[]) {
    this.places = list;
    const keep = new Set(list.map((p) => p.id));
    for (const [id, n] of this.pins) if (!keep.has(id)) { n.remove(); this.pins.delete(id); }
    for (const p of list) {
      if (this.pins.has(p.id)) continue;
      const n = el("button", "gt-pin", `<b></b><span>${esc(placeName(p))}</span>`) as HTMLButtonElement;
      n.type = "button"; n.dataset.id = p.id; n.title = placeName(p); n.tabIndex = -1;
      if (this.opts.interactive === false) n.disabled = true;
      this.layer.insertBefore(n, this.others);
      this.pins.set(p.id, n);
    }
    this.rescale();
  }
  select(id: string | null) {
    this.sel = id;
    for (const [k, n] of this.pins) n.classList.toggle("is-sel", k === id);
    this.rescale();
  }
  /** Frame a set of places (and nothing wider than needed). */
  fit(list: PlaceEntry[], pad = 44) {
    if (!this.W) { this.pending = () => this.fit(list, pad); return; }
    if (!list.length) { this.s = this.minS(); this.rescale(); return; }
    const xs = list.map((p) => p.x), zs = list.map((p) => p.z);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    this.s = clamp(Math.min((this.W - pad * 2) / Math.max(1, x1 - x0), (this.H - pad * 2) / Math.max(1, z1 - z0)), this.minS(), 1.4);
    this.cx = (x0 + x1) / 2; this.cz = (z0 + z1) / 2;
    this.rescale();
  }
  centerOn(x: number, z: number, minScale = 0) {
    if (!this.W) { this.pending = () => this.centerOn(x, z, minScale); return; }
    this.cx = x; this.cz = z; this.s = clamp(Math.max(this.s, minScale), this.minS(), 5);
    this.rescale();
  }

  /** Scale changed: re-place pins and thin them so they never pile up. */
  private rescale() {
    if (!this.W) return;
    this.s = clamp(this.s, this.minS(), 5);
    const s = this.s, taken = new Set<string>(), cell = 20;
    const order = this.sel ? [...this.places].sort((a, b) => +(b.id === this.sel) - +(a.id === this.sel)) : this.places;
    for (const p of order) {
      const n = this.pins.get(p.id)!;
      const k = `${Math.round((p.x * s) / cell)},${Math.round((p.z * s) / cell)}`;
      const hide = taken.has(k) && p.id !== this.sel;
      taken.add(k);
      n.hidden = hide;
      n.style.transform = `translate(${p.x * s}px, ${p.z * s}px)`;
    }
    this.layer.querySelectorAll<HTMLElement>(".gt-map-zone").forEach((t) => {
      t.style.transform = `translate(${+t.dataset.x! * s}px, ${+t.dataset.z! * s}px) translate(-50%, -50%)`;
      t.style.opacity = s < 0.5 ? "1" : "0.45";
    });
    this.el.classList.toggle("is-near", s > 0.75);
    if (!this.actList.length) this.buildActs();
    this.placeActs();
    this.el.classList.toggle("is-far", s < 0.35);
    this.placeMarks();
    this.tick();
    this.paint();
  }
  private paint() {
    const { b, s, W, H } = this;
    const hx = W / 2 / s, hz = H / 2 / s;
    this.cx = b.maxX - b.minX <= 2 * hx ? (b.minX + b.maxX) / 2 : clamp(this.cx, b.minX + hx, b.maxX - hx);
    this.cz = b.maxZ - b.minZ <= 2 * hz ? (b.minZ + b.maxZ) / 2 : clamp(this.cz, b.minZ + hz, b.maxZ - hz);
    this.world.style.transform = `translate(${W / 2 - (this.cx - b.minX) * s}px, ${H / 2 - (this.cz - b.minZ) * s}px) scale(${s})`;
    this.layer.style.transform = `translate(${W / 2 - this.cx * s}px, ${H / 2 - this.cz * s}px)`;
    if (this.el.classList.contains("is-blank")) this.world.style.backgroundSize = `100px 100px`;
  }
  /** Live positions (call a few times a second while visible). */
  tick() {
    const s = this.s, p = this.host.player();
    this.me.style.transform = `translate(${p.x * s}px, ${p.z * s}px) rotate(${-p.ry}rad)`;
    const on = this.host.online();
    while (this.others.children.length > on.length) this.others.lastChild!.remove();
    while (this.others.children.length < on.length) this.others.appendChild(el("i"));
    on.forEach((o, i) => { const d = this.others.children[i] as HTMLElement; d.style.transform = `translate(${o.x * s}px, ${o.z * s}px)`; d.title = o.name; });
  }
  dispose() { this.ro.disconnect(); this.el.remove(); }
}
