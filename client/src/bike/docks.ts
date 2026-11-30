/**
 * Big Red Bikes — bike-share docks on real campus bike racks (client/public/campus/props.json `bikeRacks`, from OSM
 * amenity=bicycle_parking): one dock beside the real rack nearest each of a set of everyday destinations (libraries,
 * dining, quads, North and West Campus). Each dock is a row of five slots with a lock post each and a kiosk with a
 * small board ("BIG RED BIKES · 3 bikes · 2 free"); docked bikes are drawn with one InstancedMesh of the baked share
 * bike, the dock furniture with another. Dock contents are local (every player, in either mode, sees their own fleet).
 *
 * Dock space: x along the row, bikes face −z, their front wheels at the lock posts (z = −0.53). You take a bike from
 * behind the row (it rolls out backwards) and the kiosk's map panel faces that side.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { campusJSON } from "../world/prefetch";
import { BIKE_MATERIAL, SHARE_PAINT, bakedBike } from "./mesh";

export const SLOTS = 5, SLOT_W = 0.78;
/** Destinations (facility code, name): the dock goes on the real rack nearest the building. */
const SITES: [string, string][] = [
  ["2010", "Uris Library"], ["2047", "Olin Library"], ["2013", "Goldwin Smith Hall"], ["2020", "Willard Straight Hall"],
  ["2026", "Day Hall"], ["2033A", "Statler Hall"], ["2000", "Duffield Hall"], ["2044", "Gates Hall"], ["1001", "Barton Hall"],
  ["1027", "Mann Library"], ["1080S", "Kennedy Hall"], ["2076", "Physical Sciences"], ["2086", "Johnson Museum"],
  ["3003", "Risley Hall"], ["3212", "Robert Purcell"], ["3204", "Appel Commons"], ["3004T", "Baker Tower"], ["3036", "Noyes Center"],
];

export interface Dock {
  id: number; name: string;
  /** Row centre (ground) and heading the docked bikes face (Player.ry convention). */
  x: number; z: number; y: number; ry: number;
  /** Slot centres (bike origin: ground midway between the wheels) in world space and whether a bike is docked. */
  slots: { x: number; y: number; z: number }[]; full: boolean[];
  /** The real rack this dock sits beside. */
  rack: [number, number];
}

export interface DockWorld {
  floorAt(x: number, z: number, y: number): number;
  /** Push a circle out of solids (no sweep). */
  collideAt(pos: THREE.Vector3, r: number): void;
  stepAt(x: number, z: number, y: number): boolean;
  building(fac: string): { cx: number; cz: number } | null;
  addSolid(x: number, z: number, hx: number, hz: number, rot: number): void;
}

const _p = new THREE.Vector3();
/** Clear, level ground for a bike at (x, z) facing ry (both wheels free of solids and steps, ≤ 0.2 m between them). */
export function bikeFits(W: DockWorld, x: number, z: number, ry: number, yHint: number): number | null {
  const fx = -Math.sin(ry), fz = -Math.cos(ry);
  let yF = 0, yR = 0;
  for (const [k, r] of [[0.55, 0.3], [-0.55, 0.3], [0, 0.32]] as const) {
    const px = x + fx * k, pz = z + fz * k;
    _p.set(px, yHint, pz); W.collideAt(_p, r);
    if (Math.hypot(_p.x - px, _p.z - pz) > 0.02) return null;
    const y = W.floorAt(px, pz, yHint + 0.5);
    if (!Number.isFinite(y) || W.stepAt(px, pz, y)) return null;
    if (k > 0) yF = y; else if (k < 0) yR = y;
  }
  if (Math.abs(yF - yR) > 0.2) return null;
  return (yF + yR) / 2;
}

export class Docks {
  list: Dock[] = [];
  readonly group = new THREE.Group();
  private bikes: THREE.InstancedMesh | null = null;
  private labels: (THREE.Sprite | null)[] = [];
  private labelKey: string[] = [];
  private _m = new THREE.Matrix4(); private _q = new THREE.Quaternion(); private _s = new THREE.Vector3(1, 1, 1);

  constructor(private W: DockWorld) { this.group.name = "bike-docks"; }

  async load() {
    const f = await campusJSON<{ bikeRacks?: [number, number][] }>("/campus/props.json");
    const racks = f?.bikeRacks ?? [];
    const used = new Set<number>();
    for (const [fac, name] of SITES) {
      const b = this.W.building(fac); if (!b) continue;
      // real racks near the building, nearest first
      const near = racks.map((r, i) => ({ r, i, d: Math.hypot(r[0] - b.cx, r[1] - b.cz) })).filter((q) => q.d < 110 && !used.has(q.i)).sort((a, c) => a.d - c.d);
      for (const q of near.slice(0, 6)) {
        const d = this.place(q.r, name);
        if (d) { used.add(q.i); this.list.push(d); break; }
      }
    }
    // fill: 2–4 bikes per dock (deterministic per dock)
    for (const d of this.list) { const n = 2 + ((d.id * 7 + 3) % 3); d.full = d.slots.map((_, i) => i < n); }
    this.build();
    return this;
  }

  /** A dock beside rack r: try headings and sides until the whole row (bikes, posts, kiosk) is on clear level ground. */
  private place(r: [number, number], name: string): Dock | null {
    const W = this.W, y0 = W.floorAt(r[0], r[1], 999);
    for (let k = 0; k < 16; k++) {
      const ry = (k * Math.PI) / 8 + ((r[0] * 3.7) % 0.4);
      const fx = -Math.sin(ry), fz = -Math.cos(ry), ax = Math.cos(ry), az = -Math.sin(ry); // forward, along the row
      for (const off of [1.6, -1.6, 2.4, -2.4]) {
        // row centre: beside the rack (along the row normal), bikes facing it
        const cx = r[0] - fx * off, cz = r[1] - fz * off;
        const slots: { x: number; y: number; z: number }[] = [];
        let ok = true;
        for (let i = 0; i < SLOTS && ok; i++) {
          const t = (i - (SLOTS - 1) / 2) * SLOT_W, sx = cx + ax * t, sz = cz + az * t;
          const y = bikeFits(W, sx, sz, ry, y0);
          // and room behind the row to pull a bike out backwards (where you stand to take one)
          const yb = y === null ? null : bikeFits(W, sx - fx * 1.7, sz - fz * 1.7, ry, y);
          if (y === null || yb === null || Math.abs(y - y0) > 0.6 || Math.abs(yb - y) > 0.4) ok = false; else slots.push({ x: sx, y, z: sz });
        }
        if (!ok) continue;
        // kiosk at the row's right end, just ahead of the posts
        const kx = cx + ax * ((SLOTS / 2) * SLOT_W + 0.35) + fx * 0.45, kz = cz + az * ((SLOTS / 2) * SLOT_W + 0.35) + fz * 0.45;
        _p.set(kx, y0, kz); W.collideAt(_p, 0.3); if (Math.hypot(_p.x - kx, _p.z - kz) > 0.02) continue;
        const y = slots.reduce((s, q) => s + q.y, 0) / slots.length;
        const d: Dock = { id: this.list.length, name, x: cx, z: cz, y, ry, slots, full: slots.map(() => false), rack: r };
        // solid: the row of bikes and posts plus the kiosk (riders and walkers go round it)
        W.addSolid(cx + ax * 0.2 + fx * 0.05, cz + az * 0.2 + fz * 0.05, (SLOTS * SLOT_W) / 2 + 0.55, 0.9, Math.atan2(az, ax));
        return d;
      }
    }
    return null;
  }

  private build() {
    const n = this.list.length; if (!n) return;
    // dock furniture: one geometry (pad, five lock posts, kiosk) in dock space, instanced per dock
    const furn = dockGeometry();
    const fm = new THREE.InstancedMesh(furn, BIKE_MATERIAL, n); fm.name = "bike-dock"; fm.castShadow = true; fm.receiveShadow = true;
    this.list.forEach((d, i) => fm.setMatrixAt(i, this.mat(d.x, d.y, d.z, d.ry)));
    fm.computeBoundingSphere();
    this.group.add(fm);
    const bm = new THREE.InstancedMesh(bakedBike(SHARE_PAINT), BIKE_MATERIAL, n * SLOTS); bm.name = "bike-docked"; bm.castShadow = true;
    this.bikes = bm; this.group.add(bm);
    this.labels = this.list.map(() => null);
    this.refresh();
  }
  private mat(x: number, y: number, z: number, ry: number) { return this._m.compose(_p.set(x, y, z), this._q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), this._s); }

  /** Redraw the docked bikes after a take / return. */
  refresh() {
    const bm = this.bikes; if (!bm) return;
    let k = 0;
    for (const d of this.list) d.slots.forEach((s, i) => { if (d.full[i]) bm.setMatrixAt(k++, this.mat(s.x, s.y, s.z, d.ry)); });
    bm.count = k; bm.instanceMatrix.needsUpdate = true; bm.computeBoundingSphere();
    this.labelKey = this.list.map(() => "");
  }

  count(d: Dock) { return d.full.filter(Boolean).length; }
  /** Nearest dock within r of (x, z). */
  nearest(x: number, z: number, r: number): Dock | null {
    let best: Dock | null = null, bd = r;
    for (const d of this.list) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; best = d; } }
    return best;
  }
  /** Take a bike out of dock d: its slot (or null when empty). */
  take(d: Dock): { x: number; y: number; z: number } | null {
    for (let i = d.slots.length - 1; i >= 0; i--) if (d.full[i]) { d.full[i] = false; this.refresh(); return d.slots[i]; }
    return null;
  }
  /** Return a bike into dock d (false when full). */
  put(d: Dock): boolean {
    const i = d.full.indexOf(false); if (i < 0) return false;
    d.full[i] = true; this.refresh(); return true;
  }

  /** Every frame (cheap): the kiosk boards near the viewer, with the live count. */
  update(viewer: THREE.Vector3) {
    this.list.forEach((d, i) => {
      const near = Math.hypot(d.x - viewer.x, d.z - viewer.z) < 45;
      let s = this.labels[i];
      if (!near) { if (s) s.visible = false; return; }
      const n = this.count(d), key = `${n}`;
      if (!s) {
        s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })); s.renderOrder = 3; s.name = "decal:dock-board";
        const ax = Math.cos(d.ry), az = -Math.sin(d.ry), fx = -Math.sin(d.ry), fz = -Math.cos(d.ry), e = (SLOTS / 2) * SLOT_W + 0.35;
        s.position.set(d.x + ax * e + fx * 0.45, d.y + 2.25, d.z + az * e + fz * 0.45); s.scale.set(1.9, 0.67, 1);
        this.labels[i] = s; this.group.add(s);
      }
      s.visible = true;
      if (this.labelKey[i] !== key) { this.labelKey[i] = key; board(s, n, SLOTS - n); }
    });
  }
}

/** The kiosk board: an editorial paper card with a red rule (docs/ART_DIRECTION.md), the live count. */
function board(s: THREE.Sprite, bikes: number, free: number) {
  const c = document.createElement("canvas"); c.width = 260; c.height = 92;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(243,239,230,0.94)"; g.beginPath(); g.roundRect(0, 0, 260, 92, 12); g.fill();
  g.fillStyle = "#b31b1b"; g.fillRect(14, 14, 4, 64);
  g.fillStyle = "#1e1f1b"; g.font = "700 17px Inter, system-ui, sans-serif"; g.textBaseline = "top";
  g.fillText("BIG RED BIKES", 28, 14);
  g.font = "600 26px Inter, system-ui, sans-serif"; g.fillStyle = bikes ? "#1e1f1b" : "#8a8478";
  g.fillText(`${bikes} bike${bikes === 1 ? "" : "s"} · ${free} free`, 28, 44);
  const old = s.material.map; s.material.map = new THREE.CanvasTexture(c); s.material.map.colorSpace = THREE.SRGBColorSpace; s.material.needsUpdate = true; old?.dispose();
}

/** Dock furniture in dock space: concrete pad, a lock post per slot (front wheels), a kiosk with a red cap. */
function dockGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const col = (g: THREE.BufferGeometry, hex: string) => {
    if (g.attributes.uv) g.deleteAttribute("uv");
    const c = new THREE.Color(hex), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute("color", new THREE.BufferAttribute(a, 3)); parts.push(g); return g;
  };
  const L = SLOTS * SLOT_W + 0.4;
  col(new THREE.BoxGeometry(L, 0.06, 0.5).translate(0, 0.03, -0.53), "#9b978e"); // pad under the front wheels
  col(new THREE.BoxGeometry(L, 0.05, 0.12).translate(0, 0.08, -0.82), "#3a3b3d"); // rail
  for (let i = 0; i < SLOTS; i++) {
    const x = (i - (SLOTS - 1) / 2) * SLOT_W;
    col(new THREE.BoxGeometry(0.1, 0.62, 0.12).translate(x, 0.39, -0.83), "#2b2c2f"); // lock post
    col(new THREE.BoxGeometry(0.12, 0.06, 0.14).translate(x, 0.73, -0.83), "#b31b1b"); // red cap
    col(new THREE.BoxGeometry(0.06, 0.06, 0.03).translate(x, 0.52, -0.76), "#7fd18a"); // status light
  }
  const kx = (SLOTS / 2) * SLOT_W + 0.35;
  col(new THREE.BoxGeometry(0.42, 0.08, 0.42).translate(kx, 0.04, -0.45), "#9b978e");
  col(new THREE.BoxGeometry(0.22, 1.5, 0.2).translate(kx, 0.79, -0.45), "#2b2c2f"); // kiosk column
  col(new THREE.BoxGeometry(0.42, 0.56, 0.12).translate(kx, 1.55, -0.45), "#2b2c2f"); // head
  col(new THREE.BoxGeometry(0.34, 0.4, 0.01).translate(kx, 1.55, -0.385), "#e9e3d4"); // map panel (plain), both faces
  col(new THREE.BoxGeometry(0.34, 0.4, 0.01).translate(kx, 1.55, -0.515), "#e9e3d4");
  col(new THREE.BoxGeometry(0.46, 0.07, 0.16).translate(kx, 1.86, -0.45), "#b31b1b"); // red cap
  const g = mergeGeometries(parts)!; for (const p of parts) p.dispose();
  return g;
}
