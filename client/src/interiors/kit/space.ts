/** Walkable space for an interior: floor patches (flat, ramps, helical) + solid colliders with vertical extents. */
import type * as THREE from "three";
import type { Space } from "../../world/types";

interface Floor { x0: number; z0: number; x1: number; z1: number; h: (x: number, z: number) => number; inside?: (x: number, z: number) => boolean }
type Solid =
  | { k: 0; x0: number; z0: number; x1: number; z1: number; y0: number; y1: number }
  | { k: 1; x: number; z: number; r: number; y0: number; y1: number }
  | { k: 2; x: number; z: number; r: number; y0: number; y1: number } // keep inside circle
  | { k: 3; x: number; z: number; hx: number; hz: number; c: number; s: number; y0: number; y1: number }; // oriented box

/** Max step-up height; solids lower than KERB above the feet are ignored (thresholds, rugs). */
const STEP = 0.55, BODY = 1.6, KERB = 0.14;

export class RoomSpace implements Space {
  floors: Floor[] = [];
  solids: Solid[] = [];
  /** Height returned where no floor patch exists. */
  base = 0;

  floor(x0: number, z0: number, x1: number, z1: number, y: number) {
    this.floors.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), h: () => y });
  }
  /** Ramp (stairs): height goes from ya at (xa,za) to yb at (xb,zb) along that axis, clamped; `w` = half width. */
  ramp(xa: number, za: number, ya: number, xb: number, zb: number, yb: number, w: number) {
    const dx = xb - xa, dz = zb - za, l2 = dx * dx + dz * dz, l = Math.sqrt(l2), px = -dz / l, pz = dx / l;
    const xs = [xa + px * w, xa - px * w, xb + px * w, xb - px * w], zs = [za + pz * w, za - pz * w, zb + pz * w, zb - pz * w];
    this.floors.push({
      x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs),
      inside: (x, z) => { const t = ((x - xa) * dx + (z - za) * dz) / l2, s = (x - xa) * px + (z - za) * pz; return t >= -0.02 && t <= 1.02 && Math.abs(s) <= w; },
      h: (x, z) => { const t = Math.min(1, Math.max(0, ((x - xa) * dx + (z - za) * dz) / l2)); return ya + (yb - ya) * t; },
    });
  }
  /** Arbitrary patch. */
  patch(x0: number, z0: number, x1: number, z1: number, h: (x: number, z: number) => number, inside?: (x: number, z: number) => boolean) {
    this.floors.push({ x0, z0, x1, z1, h, inside });
  }
  box(x0: number, z0: number, x1: number, z1: number, y0 = -1e9, y1 = 1e9) {
    this.solids.push({ k: 0, x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y0, y1 });
  }
  /** Thin wall segment from (xa,za) to (xb,zb), thickness t. */
  seg(xa: number, za: number, xb: number, zb: number, t = 0.16, y0 = -1e9, y1 = 1e9) {
    const dx = xb - xa, dz = zb - za, l = Math.hypot(dx, dz) || 1;
    const ax = Math.abs(dx) < 1e-6, az = Math.abs(dz) < 1e-6; // (rotated frames leave ~1e-16 residue: test magnitudes, not truthiness)
    if (ax || az) { this.box(Math.min(xa, xb) - (ax ? t / 2 : 0), Math.min(za, zb) - (az ? t / 2 : 0), Math.max(xa, xb) + (ax ? t / 2 : 0), Math.max(za, zb) + (az ? t / 2 : 0), y0, y1); return; }
    this.solids.push({ k: 3, x: (xa + xb) / 2, z: (za + zb) / 2, hx: l / 2, hz: t / 2, c: dx / l, s: dz / l, y0, y1 });
  }
  obox(x: number, z: number, sx: number, sz: number, ry: number, y0 = -1e9, y1 = 1e9) {
    this.solids.push({ k: 3, x, z, hx: sx / 2, hz: sz / 2, c: Math.cos(ry), s: -Math.sin(ry), y0, y1 });
  }
  circle(x: number, z: number, r: number, y0 = -1e9, y1 = 1e9) { this.solids.push({ k: 1, x, z, r, y0, y1 }); }
  /** Keep the walker inside a circle (round rooms). */
  inside(x: number, z: number, r: number, y0 = -1e9, y1 = 1e9) { this.solids.push({ k: 2, x, z, r, y0, y1 }); }
  /** Four walls of a rectangular room (keep-inside), each 1 m thick outward. */
  bounds(x0: number, z0: number, x1: number, z1: number, y0 = -1e9, y1 = 1e9) {
    this.box(x0 - 2, z0 - 2, x0, z1 + 2, y0, y1); this.box(x1, z0 - 2, x1 + 2, z1 + 2, y0, y1);
    this.box(x0 - 2, z0 - 2, x1 + 2, z0, y0, y1); this.box(x0 - 2, z1, x1 + 2, z1 + 2, y0, y1);
  }

  /** Is (x,z) over any walkable floor patch? (walk-test: "outside the room") */
  has(x: number, z: number): boolean {
    for (const f of this.floors) if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1 && (!f.inside || f.inside(x, z))) return true;
    return false;
  }
  /** Bounds of all floor patches. */
  extent() {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const f of this.floors) { x0 = Math.min(x0, f.x0); z0 = Math.min(z0, f.z0); x1 = Math.max(x1, f.x1); z1 = Math.max(z1, f.z1); }
    return { x0, z0, x1, z1 };
  }

  floorAt(x: number, z: number, currentY: number): number {
    let best = -1e9, low = 1e9;
    for (const f of this.floors) {
      if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1) continue;
      if (f.inside && !f.inside(x, z)) continue;
      const h = f.h(x, z);
      if (h <= currentY + STEP && h > best) best = h;
      if (h < low) low = h;
    }
    return best > -1e8 ? best : low < 1e8 ? low : this.base;
  }

  collide(pos: THREE.Vector3, radius: number): void {
    const ya = pos.y + KERB, yb = pos.y + BODY;
    for (let it = 0; it < 2; it++) for (const s of this.solids) {
      if (s.y1 < ya || s.y0 > yb) continue;
      if (s.k === 0) {
        const cx = Math.max(s.x0, Math.min(s.x1, pos.x)), cz = Math.max(s.z0, Math.min(s.z1, pos.z));
        let dx = pos.x - cx, dz = pos.z - cz; const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (radius - d) / d; pos.x += dx * k; pos.z += dz * k; }
        else { // centre is inside the box: leave by the nearest face
          const l = pos.x - s.x0, r = s.x1 - pos.x, t = pos.z - s.z0, b = s.z1 - pos.z, m = Math.min(l, r, t, b);
          if (m === l) pos.x = s.x0 - radius; else if (m === r) pos.x = s.x1 + radius; else if (m === t) pos.z = s.z0 - radius; else pos.z = s.z1 + radius;
        }
      } else if (s.k === 1) {
        const dx = pos.x - s.x, dz = pos.z - s.z, d = Math.hypot(dx, dz), R = s.r + radius;
        if (d < R) { if (d > 1e-5) { pos.x = s.x + (dx / d) * R; pos.z = s.z + (dz / d) * R; } else pos.x = s.x + R; }
      } else if (s.k === 2) {
        const dx = pos.x - s.x, dz = pos.z - s.z, d = Math.hypot(dx, dz), R = s.r - radius;
        if (d > R && d > 1e-5) { pos.x = s.x + (dx / d) * R; pos.z = s.z + (dz / d) * R; }
      } else {
        const rx = pos.x - s.x, rz = pos.z - s.z, lx = rx * s.c + rz * s.s, lz = -rx * s.s + rz * s.c;
        const cx = Math.max(-s.hx, Math.min(s.hx, lx)), cz = Math.max(-s.hz, Math.min(s.hz, lz));
        let dx = lx - cx, dz = lz - cz; const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        let nx = lx, nz = lz;
        if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (radius - d) / d; nx += dx * k; nz += dz * k; }
        else { const l = lx + s.hx, r = s.hx - lx, t = lz + s.hz, b = s.hz - lz, m = Math.min(l, r, t, b); if (m === l) nx = -s.hx - radius; else if (m === r) nx = s.hx + radius; else if (m === t) nz = -s.hz - radius; else nz = s.hz + radius; }
        pos.x = s.x + nx * s.c - nz * s.s; pos.z = s.z + nx * s.s + nz * s.c;
      }
    }
  }
}
