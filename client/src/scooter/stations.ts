/**
 * Scooter stations (Story Mode, scooter/index.ts): electric scooter docks on real campus bike racks
 * (client/public/campus/props.json `bikeRacks`, from OSM amenity=bicycle_parking): one station beside the real rack
 * nearest each of a set of everyday destinations (libraries, dining, quads, North and West Campus). Each station is a
 * row of five docks, a charging post each, and a kiosk with a small board ("SCOOTERS · 3 here · 2 free docks").
 *
 * Drawing: two InstancedMeshes — the station furniture (one instance per station) and every scooter standing in the
 * world (docked or left somewhere), both one baked vertex-coloured geometry with one material.
 *
 * Station space: x along the row, scooters face −z with their front wheel at the charging post (z = −0.55). You take
 * one from behind the row; the kiosk sits at the row's right end.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { campusJSON } from "../world/prefetch";

export const SLOTS = 5, SLOT_W = 0.62;
/** Destinations (facility code, name): the station goes on the real rack nearest the building. */
const SITES: [string, string][] = [
  ["2010", "Uris Library"], ["2047", "Olin Library"], ["2013", "Goldwin Smith Hall"], ["2020", "Willard Straight Hall"],
  ["2026", "Day Hall"], ["2033A", "Statler Hall"], ["2000", "Duffield Hall"], ["2044", "Gates Hall"], ["1001", "Barton Hall"],
  ["1027", "Mann Library"], ["1080S", "Kennedy Hall"], ["2076", "Physical Sciences"], ["2086", "Johnson Museum"],
  ["3003", "Risley Hall"], ["3212", "Robert Purcell"], ["3204", "Appel Commons"], ["3004T", "Baker Tower"], ["3036", "Noyes Center"],
];

export interface Station {
  id: number; name: string;
  /** Row centre (ground) and the heading the docked scooters face (Player.ry convention). */
  x: number; z: number; y: number; ry: number;
  /** Dock centres (scooter origin: ground under the deck's middle) in world space. */
  slots: { x: number; y: number; z: number }[];
  /** The real rack this station sits beside. */
  rack: [number, number];
}

export interface StationWorld {
  floorAt(x: number, z: number, y: number): number;
  /** Push a circle out of solids (no sweep). */
  collideAt(pos: THREE.Vector3, r: number): void;
  stepAt(x: number, z: number, y: number): boolean;
  building(fac: string): { cx: number; cz: number } | null;
  addSolid(x: number, z: number, hx: number, hz: number, rot: number): void;
}

/** A scooter drawn standing in the world (docked or left somewhere). */
export interface Standing { x: number; y: number; z: number; ry: number }

const _p = new THREE.Vector3();
/** Clear, level ground for a scooter at (x, z) facing ry (both wheels free of solids and steps). */
export function scooterFits(W: StationWorld, x: number, z: number, ry: number, yHint: number): number | null {
  const fx = -Math.sin(ry), fz = -Math.cos(ry);
  let yF = 0, yR = 0;
  for (const [k, r] of [[0.4, 0.24], [-0.4, 0.24]] as const) {
    const px = x + fx * k, pz = z + fz * k;
    _p.set(px, yHint, pz); W.collideAt(_p, r);
    if (Math.hypot(_p.x - px, _p.z - pz) > 0.02) return null;
    const y = W.floorAt(px, pz, yHint + 0.5);
    if (!Number.isFinite(y) || W.stepAt(px, pz, y)) return null;
    if (k > 0) yF = y; else yR = y;
  }
  if (Math.abs(yF - yR) > 0.15) return null;
  return (yF + yR) / 2;
}

export class Stations {
  list: Station[] = [];
  readonly group = new THREE.Group();
  private scooters: THREE.InstancedMesh | null = null;
  private labels: (THREE.Sprite | null)[] = [];
  private labelKey: string[] = [];
  private _m = new THREE.Matrix4(); private _q = new THREE.Quaternion(); private _s = new THREE.Vector3(1, 1, 1);
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor(private W: StationWorld) { this.group.name = "scooter-stations"; }

  async load(capacity: (n: number) => number) {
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
    this.build(capacity(this.list.length));
    return this;
  }

  /** A station beside rack r: try headings and sides until the whole row (docks, posts, kiosk) is on clear level ground. */
  private place(r: [number, number], name: string): Station | null {
    const W = this.W, y0 = W.floorAt(r[0], r[1], 999);
    for (let k = 0; k < 16; k++) {
      const ry = (k * Math.PI) / 8 + ((r[0] * 3.7) % 0.4);
      const fx = -Math.sin(ry), fz = -Math.cos(ry), ax = Math.cos(ry), az = -Math.sin(ry); // forward, along the row
      for (const off of [1.4, -1.4, 2.2, -2.2]) {
        const cx = r[0] - fx * off, cz = r[1] - fz * off;
        const slots: { x: number; y: number; z: number }[] = [];
        let ok = true;
        for (let i = 0; i < SLOTS && ok; i++) {
          const t = (i - (SLOTS - 1) / 2) * SLOT_W, sx = cx + ax * t, sz = cz + az * t;
          const y = scooterFits(W, sx, sz, ry, y0);
          // and room behind the row, where you stand to take one
          const yb = y === null ? null : scooterFits(W, sx - fx * 1.3, sz - fz * 1.3, ry, y);
          if (y === null || yb === null || Math.abs(y - y0) > 0.6 || Math.abs(yb - y) > 0.4) ok = false; else slots.push({ x: sx, y, z: sz });
        }
        if (!ok) continue;
        const kx = cx + ax * ((SLOTS / 2) * SLOT_W + 0.3) + fx * 0.3, kz = cz + az * ((SLOTS / 2) * SLOT_W + 0.3) + fz * 0.3;
        _p.set(kx, y0, kz); W.collideAt(_p, 0.3); if (Math.hypot(_p.x - kx, _p.z - kz) > 0.02) continue;
        const y = slots.reduce((s, q) => s + q.y, 0) / slots.length;
        // solid: the row of posts and docked scooters plus the kiosk (walkers go round it)
        W.addSolid(cx + ax * 0.15, cz + az * 0.15, (SLOTS * SLOT_W) / 2 + 0.45, 0.7, Math.atan2(az, ax));
        return { id: this.list.length, name, x: cx, z: cz, y, ry, slots, rack: r };
      }
    }
    return null;
  }

  private build(cap: number) {
    const n = this.list.length; if (!n) return;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
    const fm = new THREE.InstancedMesh(stationGeometry(), mat, n); fm.name = "scooter-station"; fm.castShadow = true; fm.receiveShadow = true;
    this.list.forEach((d, i) => fm.setMatrixAt(i, this.mat(d.x, d.y, d.z, d.ry)));
    fm.computeBoundingSphere();
    this.group.add(fm);
    const sm = new THREE.InstancedMesh(scooterGeometry(), mat, Math.max(1, cap)); sm.name = "scooter-standing"; sm.castShadow = true; sm.count = 0;
    this.scooters = sm; this.group.add(sm);
    this.labels = this.list.map(() => null);
    this.labelKey = this.list.map(() => "");
  }
  private mat(x: number, y: number, z: number, ry: number) { return this._m.compose(_p.set(x, y, z), this._q.setFromAxisAngle(Stations.UP, ry), this._s); }

  /** Redraw every standing scooter (docked and left about) after a change. */
  draw(all: readonly Standing[]) {
    const sm = this.scooters; if (!sm) return;
    const n = Math.min(all.length, sm.instanceMatrix.count);
    for (let i = 0; i < n; i++) { const s = all[i]; sm.setMatrixAt(i, this.mat(s.x, s.y, s.z, s.ry)); }
    sm.count = n; sm.instanceMatrix.needsUpdate = true; sm.computeBoundingSphere();
  }

  /** Nearest station within r of (x, z). */
  nearest(x: number, z: number, r: number): Station | null {
    let best: Station | null = null, bd = r;
    for (const d of this.list) { const dd = Math.hypot(d.x - x, d.z - z); if (dd < bd) { bd = dd; best = d; } }
    return best;
  }

  /** Every frame (cheap): the kiosk boards near the viewer, with the live count. */
  update(viewer: THREE.Vector3, count: (s: Station) => { here: number; free: number; best: number }) {
    this.list.forEach((d, i) => {
      const near = Math.hypot(d.x - viewer.x, d.z - viewer.z) < 45;
      let s = this.labels[i];
      if (!near) { if (s) s.visible = false; return; }
      const c = count(d), key = `${c.here}|${c.free}|${c.here ? Math.floor(c.best * 10) : 0}`;
      if (!s) {
        s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false })); s.renderOrder = 3; s.name = "decal:station-board";
        const ax = Math.cos(d.ry), az = -Math.sin(d.ry), fx = -Math.sin(d.ry), fz = -Math.cos(d.ry), e = (SLOTS / 2) * SLOT_W + 0.3;
        s.position.set(d.x + ax * e + fx * 0.3, d.y + 2.2, d.z + az * e + fz * 0.3); s.scale.set(1.9, 0.67, 1);
        this.labels[i] = s; this.group.add(s);
      }
      s.visible = true;
      if (this.labelKey[i] !== key) { this.labelKey[i] = key; board(s, c.here, c.free, c.best); }
    });
  }
}

/** The kiosk board: an editorial paper card with a green rule (docs/ART_DIRECTION.md), the live count. */
function board(s: THREE.Sprite, here: number, free: number, best: number) {
  const c = document.createElement("canvas"); c.width = 260; c.height = 92;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(243,239,230,0.94)"; g.beginPath(); g.roundRect(0, 0, 260, 92, 12); g.fill();
  g.fillStyle = "#2f8f57"; g.fillRect(14, 14, 4, 64);
  g.fillStyle = "#1e1f1b"; g.font = "700 17px Inter, system-ui, sans-serif"; g.textBaseline = "top";
  g.fillText("SCOOTERS", 28, 14);
  if (here) { g.font = "600 15px Inter, system-ui, sans-serif"; g.fillStyle = "#2f8f57"; g.fillText(`⚡ ${Math.round(best * 100)}%`, 186, 15); }
  g.font = "600 24px Inter, system-ui, sans-serif"; g.fillStyle = here ? "#1e1f1b" : "#8a8478";
  g.fillText(`${here} here · ${free} free dock${free === 1 ? "" : "s"}`, 28, 46);
  const old = s.material.map; s.material.map = new THREE.CanvasTexture(c); s.material.map.colorSpace = THREE.SRGBColorSpace; s.material.needsUpdate = true; old?.dispose();
}

const tint = (parts: THREE.BufferGeometry[], g: THREE.BufferGeometry, hex: string) => {
  if (g.attributes.uv) g.deleteAttribute("uv");
  const ng = g.index ? g.toNonIndexed() : g; if (ng !== g) g.dispose();
  const c = new THREE.Color(hex), a = new Float32Array(ng.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  ng.setAttribute("color", new THREE.BufferAttribute(a, 3)); parts.push(ng);
};
const merged = (parts: THREE.BufferGeometry[]) => { const g = mergeGeometries(parts)!; for (const p of parts) p.dispose(); return g; };

/** Station furniture in station space: a concrete pad, a charging post per dock (green light), a kiosk with a green cap. */
function stationGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], col = (g: THREE.BufferGeometry, hex: string) => tint(parts, g, hex);
  const L = SLOTS * SLOT_W + 0.4;
  col(new THREE.BoxGeometry(L, 0.05, 1.3).translate(0, 0.025, -0.05), "#a29d92"); // pad
  col(new THREE.BoxGeometry(L, 0.04, 0.1).translate(0, 0.07, -0.66), "#3a3b3d"); // cable rail
  for (let i = 0; i < SLOTS; i++) {
    const x = (i - (SLOTS - 1) / 2) * SLOT_W;
    col(new THREE.BoxGeometry(0.12, 0.95, 0.12).translate(x, 0.5, -0.66), "#2b2c2f"); // charging post
    col(new THREE.BoxGeometry(0.14, 0.05, 0.14).translate(x, 1.0, -0.66), "#2f8f57"); // green cap
    col(new THREE.BoxGeometry(0.07, 0.07, 0.02).translate(x, 0.8, -0.595), "#9ff0b4"); // charge light
    col(new THREE.BoxGeometry(0.03, 0.03, 0.12).translate(x, 0.62, -0.55), "#16171a"); // plug
  }
  const kx = (SLOTS / 2) * SLOT_W + 0.3;
  col(new THREE.BoxGeometry(0.4, 0.06, 0.4).translate(kx, 0.03, -0.3), "#a29d92");
  col(new THREE.BoxGeometry(0.2, 1.5, 0.18).translate(kx, 0.78, -0.3), "#2b2c2f"); // kiosk column
  col(new THREE.BoxGeometry(0.42, 0.52, 0.12).translate(kx, 1.5, -0.3), "#2b2c2f"); // head
  col(new THREE.BoxGeometry(0.34, 0.38, 0.01).translate(kx, 1.5, -0.235), "#e9e3d4"); // panel, both faces
  col(new THREE.BoxGeometry(0.34, 0.38, 0.01).translate(kx, 1.5, -0.365), "#e9e3d4");
  col(new THREE.BoxGeometry(0.46, 0.07, 0.16).translate(kx, 1.79, -0.3), "#2f8f57"); // green cap
  return merged(parts);
}

/** A standing e-scooter (front = −z), the same proportions as the one you ride (avatar.ts setScooter). */
export function scooterGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], col = (g: THREE.BufferGeometry, hex: string) => tint(parts, g, hex);
  col(new THREE.BoxGeometry(0.16, 0.05, 0.86).translate(0, 0.11, 0.02), "#2a2d33"); // deck
  col(new THREE.BoxGeometry(0.13, 0.05, 0.5).translate(0, 0.065, 0), "#3c4048"); // battery
  col(new THREE.CylinderGeometry(0.022, 0.022, 1.0, 6).rotateX(0.12).translate(0, 0.6, -0.42), "#2f8f57"); // stem (station green)
  col(new THREE.CylinderGeometry(0.018, 0.018, 0.5, 6).rotateZ(Math.PI / 2).translate(0, 1.09, -0.48), "#b8bcc4"); // bar
  col(new THREE.BoxGeometry(0.06, 0.04, 0.03).translate(0, 0.86, -0.49), "#fff6d8"); // headlight
  for (const z of [-0.42, 0.4]) col(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10).rotateZ(Math.PI / 2).translate(0, 0.09, z), "#16171a");
  return merged(parts);
}
