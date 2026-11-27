import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BuildingRecord } from "./types";
import type { Terrain } from "./terrain";

/**
 * Bridges built from their real footprints and LiDAR deck heights.
 * Every bridge gets a deck slab, fascia and railings along its long sides; the Fall Creek suspension
 * footbridge (fac 4409) also gets its towers, catenary main cables and hangers.
 */
const SUSPENSION = new Set(["4409"]);
const STONE = new Set(["4402", "4408", "4401"]); // stone-arch bridges: masonry parapets instead of rails

interface Axis { cx: number; cz: number; ux: number; uz: number; vx: number; vz: number; len: number; wid: number }

function axisOf(ring: [number, number][]): Axis {
  let cx = 0, cz = 0; for (const [x, z] of ring) { cx += x; cz += z; } cx /= ring.length; cz /= ring.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const [x, z] of ring) { const dx = x - cx, dz = z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const [x, z] of ring) { const u = (x - cx) * ux + (z - cz) * uz, v = (x - cx) * vx + (z - cz) * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
  return { cx: cx + ux * mu + vx * mv, cz: cz + uz * mu + vz * mv, ux, uz, vx, vz, len: u1 - u0, wid: v1 - v0 };
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, rotY: number) {
  const g = new THREE.BoxGeometry(w, h, d); g.rotateY(rotY); g.translate(x, y, z); return g.toNonIndexed();
}
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.CylinderGeometry(r, r, L, seg, 1, true);
  g.translate(0, L / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(a.x, a.y, a.z);
  return g.toNonIndexed();
}

/** A bridge as drawn: deck slab box (walkable top y) and its two railings / parapets along the long edges. */
export interface BridgeDeck { x: number; z: number; hx: number; hz: number; rot: number; y: number; fac: string;
  rails: { x: number; z: number; hx: number; hz: number; rot: number; y0: number; y1: number }[] }

export class Bridges {
  group = new THREE.Group();
  decks: BridgeDeck[] = [];

  /** Deck top under (x,z) reachable from currentY (within `reach` above the feet), or -Infinity. */
  deckAt(x: number, z: number, currentY: number, reach = 1.3): number {
    let y = -Infinity;
    for (const d of this.decks) {
      if (d.y > currentY + reach || d.y <= y) continue;
      const co = Math.cos(d.rot), si = Math.sin(d.rot), rx = x - d.x, rz = z - d.z;
      if (Math.abs(rx * co + rz * si) <= d.hx && Math.abs(-rx * si + rz * co) <= d.hz) y = d.y;
    }
    return y;
  }
  private steel = new THREE.MeshStandardMaterial({ color: "#3b4146", roughness: 0.5, metalness: 0.65 });
  private deckMat = new THREE.MeshStandardMaterial({ color: "#8d8a83", roughness: 0.85 });
  private wood = new THREE.MeshStandardMaterial({ color: "#7b6550", roughness: 0.8 });
  private stone = new THREE.MeshStandardMaterial({ color: "#8a8173", roughness: 0.92 });

  constructor(private terrain: Terrain) {}

  build(recs: BuildingRecord[]) {
    const steel: THREE.BufferGeometry[] = [], deck: THREE.BufferGeometry[] = [], wood: THREE.BufferGeometry[] = [], stone: THREE.BufferGeometry[] = [];
    for (const r of recs) {
      if (r.kind !== "bridge" || r.deck === undefined || r.ring.length < 3) continue;
      const A = axisOf(r.ring); if (A.len < 3 || A.wid < 0.8) continue;
      const rot = -Math.atan2(A.uz, A.ux), y = r.deck, fac = r.fac ?? "";
      const susp = SUSPENSION.has(fac), masonry = STONE.has(fac);
      // deck slab + fascia
      (susp ? wood : deck).push(box(A.len, 0.35, A.wid, A.cx, y - 0.175, A.cz, rot));
      deck.push(box(A.len, 0.6, A.wid + 0.3, A.cx, y - 0.65, A.cz, rot));
      const D: BridgeDeck = { x: A.cx, z: A.cz, hx: A.len / 2, hz: A.wid / 2, rot: Math.atan2(A.uz, A.ux), y, fac, rails: [] };
      this.decks.push(D);
      // railings / parapets on both long edges
      for (const side of [-1, 1]) {
        const ox = A.vx * side * (A.wid / 2 - 0.1), oz = A.vz * side * (A.wid / 2 - 0.1);
        D.rails.push({ x: A.cx + ox, z: A.cz + oz, hx: A.len / 2, hz: masonry ? 0.225 : 0.05, rot: D.rot, y0: y - 0.2, y1: y + (masonry ? 1.05 : 1.1) });
        if (masonry) { stone.push(box(A.len, 1.05, 0.45, A.cx + ox, y + 0.52, A.cz + oz, rot)); continue; }
        steel.push(box(A.len, 0.06, 0.06, A.cx + ox, y + 1.07, A.cz + oz, rot));
        steel.push(box(A.len, 0.04, 0.04, A.cx + ox, y + 0.55, A.cz + oz, rot));
        const n = Math.max(2, Math.round(A.len / 2));
        for (let i = 0; i <= n; i++) {
          const t = -A.len / 2 + (A.len * i) / n;
          steel.push(box(0.06, 1.1, 0.06, A.cx + A.ux * t + ox, y + 0.55, A.cz + A.uz * t + oz, rot));
        }
      }
      if (susp) this.suspension(A, y, steel);
    }
    const add = (gs: THREE.BufferGeometry[], m: THREE.Material) => {
      if (!gs.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(gs), m); mesh.castShadow = mesh.receiveShadow = true; this.group.add(mesh);
    };
    add(steel, this.steel); add(deck, this.deckMat); add(wood, this.wood); add(stone, this.stone);
  }

  /** Towers at both ends, two main cables sagging between them, vertical hangers to the deck edges. */
  private suspension(A: Axis, y: number, out: THREE.BufferGeometry[]) {
    const towerH = 7.5, half = A.len / 2 - 0.6, sag = 4.6, w = A.wid / 2 + 0.25;
    const rot = -Math.atan2(A.uz, A.ux);
    const P = (t: number, side: number, h: number) => new THREE.Vector3(A.cx + A.ux * t + A.vx * side * w, h, A.cz + A.uz * t + A.vz * side * w);
    for (const end of [-1, 1]) {
      const t = end * half, gy = Math.min(this.terrain.heightAt(P(t, 0, 0).x, P(t, 0, 0).z), y);
      for (const side of [-1, 1]) {
        const p = P(t, side, 0);
        out.push(box(0.32, towerH + (y - gy), 0.32, p.x, (gy + y + towerH) / 2, p.z, rot));
      }
      const top = P(t, 0, y + towerH - 0.2);
      out.push(box(0.3, 0.3, A.wid + 0.9, top.x, top.y, top.z, rot)); // portal beam
      // back-stays down to the anchorage
      for (const side of [-1, 1]) {
        const a = P(t, side, y + towerH), b = P(t + end * 6, side, this.terrain.heightAt(P(t + end * 6, side, 0).x, P(t + end * 6, side, 0).z));
        out.push(rod(a, b, 0.05));
      }
    }
    const N = 40;
    for (const side of [-1, 1]) {
      let prev: THREE.Vector3 | null = null;
      for (let i = 0; i <= N; i++) {
        const s = i / N, t = -half + 2 * half * s;
        const h = y + towerH - sag * (1 - (2 * s - 1) ** 2); // parabolic sag ≈ catenary for this span
        const p = P(t, side, h);
        if (prev) out.push(rod(prev, p, 0.045));
        if (i > 0 && i < N && i % 2 === 0) out.push(rod(P(t, side, y + 1.1), p, 0.015, 4));
        prev = p;
      }
    }
  }
}
