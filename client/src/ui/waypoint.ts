/**
 * Waypoints in the world (docs/REFERENCE_SSIM.md (c)): a soft light column + ground ring at the waypoint (the same
 * visual language as the Story objective beacon, in waypoint gold), an on-screen pin with the distance that clamps to
 * the screen edge as an arrow when the spot is off-screen or behind you, and arrival (clears within 8 m).
 * `setupNav` wires the minimap, the waypoint and the shared nav hooks into the game with one call from main.ts.
 */
import { keymap } from "../input/keymap";
import * as THREE from "three";
import { featureLocked } from "../story/lock";
import { Minimap, onBuilding, type MinimapHost } from "./minimap";
import { relayout } from "./clear";
import { nav, navHooks, navStats, fmtDist, type NavMark } from "./nav";
import type { Hud } from "./index";
import { labelUnderCard, labelHalfW } from "./clear";
import { nextHop, planRoute, buildNow, setRouteWorld, routeStats, type RouteWorld } from "./route";

export const ARRIVE_M = 8;

/** The light column at the waypoint. */
class Beam {
  group = new THREE.Group();
  private col: THREE.Mesh; private colMat: THREE.MeshBasicMaterial; private ringMat: THREE.MeshBasicMaterial;
  private t = 0;
  constructor(scene: THREE.Scene) {
    this.group.name = "waypoint-beam"; this.group.visible = false;
    const geo = new THREE.CylinderGeometry(1, 1.5, 120, 20, 1, true); geo.translate(0, 60, 0);
    this.colMat = new THREE.MeshBasicMaterial({ color: 0xffc56a, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.col = new THREE.Mesh(geo, this.colMat); this.col.frustumCulled = false; this.col.renderOrder = 5;
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xfff1cf, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(ARRIVE_M - 0.5, ARRIVE_M, 56), this.ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.15; ring.renderOrder = 5;
    this.group.add(this.col, ring);
    scene.add(this.group);
  }
  place(x: number, y: number, z: number) { this.group.position.set(x, y, z); }
  update(dt: number, dist: number, visible: boolean) {
    this.group.visible = visible;
    if (!visible) return;
    this.t += dt;
    // wider with distance so it still reads as a column from 300 m+, gentler when you're under it
    const w = THREE.MathUtils.clamp(dist / 110, 1, 6);
    this.col.scale.set(w, 1, w);
    this.colMat.opacity = (dist < 20 ? 0.12 : 0.2) + Math.sin(this.t * 2.1) * 0.04;
    this.ringMat.opacity = 0.55 + Math.sin(this.t * 3) * 0.18;
  }
  dispose() { this.group.parent?.remove(this.group); }
}

/** The on-screen waypoint pin: over the spot when it's in view, an edge arrow otherwise. */
class ScreenArrow {
  el = document.createElement("div");
  private v = new THREE.Vector3();
  private key = ""; private tr = "";
  /** Last projected state (QA): on-screen, screen angle of the edge arrow (0 = up, clockwise). */
  state = { on: false, ang: 0, x: 0, y: 0, shown: false };
  constructor(parent: HTMLElement) {
    this.el.className = "gt-wp-pin"; this.el.hidden = true; this.el.setAttribute("aria-hidden", "true");
    this.el.innerHTML = `<span class="gt-wp-a"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3l6 15-6-4-6 4z" fill="currentColor"/></svg></span><b></b><small></small>`;
    parent.appendChild(this.el);
  }
  /** Screen rect the edge arrow steps around (the minimap), refreshed by the owner a few times a second. */
  avoid: DOMRect | null = null;
  update(cam: THREE.Camera, p: { x: number; y: number; z: number; label: string; dist: number } | null) {
    if (!p) { if (!this.el.hidden) this.el.hidden = true; this.state.shown = false; return; }
    const W = innerWidth, H = innerHeight;
    const v = this.v.set(p.x, p.y, p.z).applyMatrix4(cam.matrixWorldInverse);
    const behind = v.z > -0.1;
    v.applyMatrix4((cam as THREE.PerspectiveCamera).projectionMatrix);
    let sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    if (behind) { sx = W - sx; sy = H; }
    const m = 44, top = 120, on = !behind && sx > m && sx < W - m && sy > top && sy < H - m;
    let ang = 0;
    if (!on) {
      const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy;
      ang = Math.atan2(dx, -dy);
      const kx = dx ? (dx > 0 ? (W - m - cx) / dx : (m - cx) / dx) : Infinity, ky = dy ? (dy > 0 ? (H - m - cy) / dy : (top - cy) / dy) : Infinity;
      const k = Math.min(kx, ky, 1); sx = cx + dx * k; sy = cy + dy * k;
      const a = this.avoid; // slide down the edge, below the minimap, rather than sit on it
      if (a && a.width && sx > a.left - 30 && sx < a.right + 30 && sy > a.top - 30 && sy < a.bottom + 30) sy = a.bottom + 34;
    }
    this.state = { on, ang, x: sx, y: sy, shown: true };
    if (this.el.hidden) this.el.hidden = false;
    if (on === this.el.classList.contains("is-edge")) this.el.classList.toggle("is-edge", !on);
    const tr = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
    if (tr !== this.tr) { this.tr = tr; this.el.style.transform = tr; }
    // never over the snowball scoreboard / a challenge card / the Story tracker: fade out there (ui/clear.ts)
    const under = on ? labelUnderCard(sx, sy - 52, sy + 14, labelHalfW(p.label.length, 60)) : labelUnderCard(sx, sy - 26, sy + 20, 34);
    if (under !== this.el.classList.contains("is-under")) this.el.classList.toggle("is-under", under);
    const d = fmtDist(p.dist), key = `${p.label}|${d}|${on ? 0 : Math.round(ang * 20)}`;
    if (key === this.key) return;
    this.key = key;
    this.el.querySelector("b")!.textContent = p.label; this.el.querySelector("small")!.textContent = d;
    this.el.querySelector<HTMLElement>(".gt-wp-a")!.style.transform = on ? "rotate(180deg)" : `rotate(${ang}rad)`;
  }
}

export interface NavSetup {
  scene: THREE.Scene; camera: THREE.Camera; hud: Hud;
  player: { pos: THREE.Vector3; ry: number };
  floorAt(x: number, z: number): number;
  online(): { name: string; x: number; z: number }[];
  buildings(): { ring: [number, number][]; named: boolean }[];
  lake(): [number, number][][];
  riding(): boolean;
  /** Indoors (an interior is the active scene). */
  inside(): boolean;
  /** A minigame is running or a door transition is under way. */
  busy(): boolean;
  objective(): { x: number; z: number; indoor?: boolean } | null;
  activities(): NavMark[];
  /** main.ts approach() + arrive(): out of any interior onto the ground near (x, z). */
  travel(x: number, z: number): void;
  /** Gorge data for route-aware guiding (ui/route.ts; ?straight = straight lines). */
  route?: RouteWorld;
}

export function setupNav(o: NavSetup) {
  if (o.route) setRouteWorld(o.route);
  navHooks.travel = o.travel; navHooks.objective = o.objective; navHooks.activities = o.activities; navHooks.busy = () => o.inside() || o.busy(); navHooks.solid = onBuilding;
  const dir = new THREE.Vector3();
  const camBearing = () => { o.camera.getWorldDirection(dir); return Math.atan2(dir.x, -dir.z); };
  const host: MinimapHost = {
    player: () => ({ x: o.player.pos.x, z: o.player.pos.z, ry: o.player.ry }),
    camBearing, online: o.online, buildings: o.buildings, lake: o.lake, riding: o.riding,
    openMap: () => o.hud.openMap(),
  };
  const mm = new Minimap(host);
  const hudRoot = document.querySelector<HTMLElement>(".gt-hud");
  // under the status chips, top right: it moves aside with the rest of the chrome when a sheet opens
  const slot = hudRoot?.querySelector(".gt-tr");
  if (slot) slot.appendChild(mm.el); else (hudRoot ?? document.body).appendChild(mm.el);
  const arrow = new ScreenArrow(hudRoot ?? document.body);
  const beam = new Beam(o.scene);

  // where the beam stands (ground height is looked up once per waypoint)
  let wpY = 0;
  const onWp = () => { const w = nav.get(); if (w) { wpY = o.floorAt(w.x, w.z); beam.place(w.x, wpY, w.z); } };
  nav.on(onWp);

  // visibility, re-checked 4× a second (DOM queries stay out of the per-frame path)
  let shown = false, why = "";
  const check = () => {
    const b = document.body;
    why = o.inside() ? "inside" : o.busy() ? "busy" : b.classList.contains("gt-shooting") ? "photo" : b.classList.contains("sy-cine-on") || !!document.querySelector(".sy-cine") ? "cinematic"
      : featureLocked("map") ? "locked" : hudRoot?.classList.contains("has-sheet") ? "sheet" : document.querySelector(".gt-phone:not([hidden])") ? "phone" : "";
    const was = shown; shown = !why;
    mm.el.classList.toggle("is-off", !shown);
    if (shown !== was) relayout(); // toasts / cards placed while it was off move off it now (ui/clear.ts)
    arrow.avoid = shown ? mm.el.getBoundingClientRect() : null;
  };
  check();
  const timer = window.setInterval(check, 250);

  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (keymap.matches("minimap", e) && shown) { mm.toggle(); e.preventDefault(); } // keymap.ts (default N)
  };
  addEventListener("keydown", onKey);

  let last = performance.now(), raf = 0, hopKey = "", hopY = 0;
  const tick = (now: number) => {
    raf = requestAnimationFrame(tick);
    const t0 = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    mm.frame(now, shown);
    const w = nav.get(), P = o.player.pos;
    let pin: { x: number; y: number; z: number; label: string; dist: number } | null = null;
    if (w) {
      const dist = Math.hypot(w.x - P.x, w.z - P.z);
      if (dist < ARRIVE_M && !o.inside() && !o.busy()) { nav.clear(); o.hud.toast(`You're at your waypoint${w.label && w.label !== "Waypoint" ? ` — ${w.label}` : ""}.`); }
      else if (why !== "inside" && why !== "busy" && why !== "cinematic") {
        // across a gorge the pin stands at the next bridge end (route.ts), labelled with the bridge, until you're over
        const h = o.inside() ? null : nextHop(P, w);
        if (h && h.bent) {
          const hk = `${Math.round(h.x)},${Math.round(h.z)}`;
          if (hk !== hopKey) { hopKey = hk; hopY = o.floorAt(h.x, h.z); }
          pin = { x: h.x, y: hopY + 3.2, z: h.z, label: h.via ? `via ${h.via}` : w.label, dist: h.len };
        } else pin = { x: w.x, y: wpY + 3.2, z: w.z, label: w.label, dist: h?.len ?? dist };
      }
    }
    // the column stays in photographs (it is part of the world); the HUD pin hides with the rest of the chrome
    beam.update(dt, pin?.dist ?? 0, !!nav.get() && !o.inside());
    arrow.update(o.camera, why === "photo" ? null : pin);
    const ms = performance.now() - t0;
    navStats.frames++; navStats.ms += ms; if (ms > navStats.maxMs) navStats.maxMs = ms;
  };
  raf = requestAnimationFrame(tick);

  const api = {
    minimap: mm, beam: beam.group, arrow, nav, stats: navStats, routeStats, planRoute, buildRoutes: buildNow,
    why: () => why,
    dispose() { cancelAnimationFrame(raf); clearInterval(timer); removeEventListener("keydown", onKey); beam.dispose(); arrow.el.remove(); mm.el.remove(); },
  };
  (window as unknown as { __gtNav?: typeof api }).__gtNav = api; // QA: scripts/qa/minimap.cjs
  return api;
}
