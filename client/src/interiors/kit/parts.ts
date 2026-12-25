/** Parametric interior pieces. Everything is emitted in the builder's current local frame (use `R.b.at`). */
import * as THREE from "three";
import type { Room, LabelStyle } from "./room";
import type { MatDef, RGB, V3 } from "./builder";

export type Col = number | string;
export interface Surf { mat: string; color: Col }
/** Opening in a wall: `u` = centre along the wall, `w` wide, from `y0` (default floor) to `y1`. */
export interface Opening { u: number; w: number; y0?: number; y1: number; /** reveal depth override */ r?: number; /** walk-through: always cut from the wall's collider */ walk?: boolean }

export const SKY_DAY: RGB = [1.55, 1.75, 2.05], SKY_NIGHT: RGB = [0.035, 0.05, 0.1];
export const WARM: RGB = [2.6, 2.0, 1.25];

/** World-space collision segment from two points in the current local frame. */
export function segL(R: Room, xa: number, za: number, xb: number, zb: number, t = 0.2, y0 = -1e9, y1 = 1e9) {
  const a = R.b.world(xa, 0, za), b = R.b.world(xb, 0, zb);
  R.space.seg(a[0], a[2], b[0], b[2], t, y0 === -1e9 ? y0 : a[1] + y0, y1 === 1e9 ? y1 : a[1] + y1);
}
/** World-space oriented collision box centred at local (x,z). */
export function boxL(R: Room, x: number, z: number, sx: number, sz: number, y0 = 0, y1 = 2) {
  const a = R.b.world(x - sx / 2, 0, 0 + z), b = R.b.world(x + sx / 2, 0, z);
  R.space.seg(a[0], a[2], b[0], b[2], sz, a[1] + y0, a[1] + y1);
}

/** Flat polygon in the local XY plane at depth z, facing +z (or −z with `back`). Any winding. */
export function poly(R: Room, mat: MatDef, pts: [number, number][], z: number, back = false) {
  const tr = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p[0], p[1])), []);
  for (const t of tr) {
    const a = pts[t[0]], b = pts[t[1]], c = pts[t[2]];
    const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
    if (ccw !== back) R.b.tri(mat, [a[0], a[1], z], [b[0], b[1], z], [c[0], c[1], z]); else R.b.tri(mat, [a[0], a[1], z], [c[0], c[1], z], [b[0], b[1], z]);
  }
}

/** Arch profile from the right spring (w/2,0) over the apex to the left spring. rise = w/2 → round; larger → pointed. */
export function archPts(w: number, rise: number, n = 10): [number, number][] {
  const cx = Math.max(0, (rise * rise - (w * w) / 4) / w), r = cx + w / 2, a1 = Math.atan2(rise, cx), out: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const a = (a1 * i) / n; out.push([-cx + Math.cos(a) * r, Math.sin(a) * r]); }
  for (let i = n - 1; i >= 0; i--) { const a = (a1 * i) / n; out.push([cx - Math.cos(a) * r, Math.sin(a) * r]); }
  return out;
}

/** Wall in the local plane z = 0 from x = 0..len, facing +z, between yb..yt, with rectangular openings and reveals. */
export function wallRun(R: Room, s: Surf, len: number, yb: number, yt: number, ops: Opening[] = [], o: { reveal?: number; collide?: boolean; thick?: number } = {}) {
  const b = R.b, m = R.mat(s.mat), d0 = o.reveal ?? 0.3;
  b.color(s.color);
  const O = ops.filter((p) => (p.y0 ?? 0) < yt && p.y1 > yb).sort((p, q) => p.u - q.u);
  let x = 0;
  const q = (x0: number, x1: number, y0: number, y1: number) => { if (x1 - x0 > 0.005 && y1 - y0 > 0.005) b.quad(m, [x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]); };
  // openings sharing the same u/w are stacked vertically in one column
  const cols: Opening[][] = [];
  for (const p of O) { const c = cols[cols.length - 1]; if (c && Math.abs(c[0].u - p.u) < 1e-4 && Math.abs(c[0].w - p.w) < 1e-4) c.push(p); else cols.push([p]); }
  for (const col of cols) {
    col.sort((p, q2) => (p.y0 ?? 0) - (q2.y0 ?? 0));
    const xa = col[0].u - col[0].w / 2, xb = col[0].u + col[0].w / 2;
    q(x, xa, yb, yt);
    let yc = yb;
    for (const p of col) {
      const y0 = Math.max(yb, p.y0 ?? 0), y1 = Math.min(yt, p.y1), d = p.r ?? d0;
      q(xa, xb, yc, y0); yc = y1;
      if (d > 0) {
        b.quad(m, [xa, y0, 0], [xa, y0, -d], [xa, y1, -d], [xa, y1, 0]); b.quad(m, [xb, y0, -d], [xb, y0, 0], [xb, y1, 0], [xb, y1, -d]);
        if (p.y1 <= yt) b.quad(m, [xa, y1, -d], [xb, y1, -d], [xb, y1, 0], [xa, y1, 0]);
        if ((p.y0 ?? 0) >= yb && (p.y0 ?? 0) > 0) b.quad(m, [xa, y0, 0], [xb, y0, 0], [xb, y0, -d], [xa, y0, -d]);
      }
    }
    q(xa, xb, yc, yt);
    x = xb;
  }
  q(x, len, yb, yt);
  if (o.collide ?? yb < 0.5) {
    const t = o.thick ?? 0.3; let c = 0;
    for (const p of ops.slice().sort((p, q2) => p.u - q2.u)) {
      if ((p.y0 ?? 0) > 0.01 && !p.walk) continue; // windows (any sill) keep the wall solid; doorways cut it
      if (p.u - p.w / 2 > c) segL(R, c, -t / 2, p.u - p.w / 2, -t / 2, t);
      segL(R, p.u - p.w / 2, -t / 2, p.u + p.w / 2, -t / 2, t, p.y1 + 0.05, 1e9); // wall above the doorway (galleries)
      if ((p.y0 ?? 0) > 0.6) segL(R, p.u - p.w / 2, -t / 2, p.u + p.w / 2, -t / 2, t, -1e9 + 1, (p.y0 ?? 0) - 0.5); // below a raised doorway
      c = p.u + p.w / 2;
    }
    if (len > c) segL(R, c, -t / 2, len, -t / 2, t);
  }
}

export interface RectOpts {
  x0: number; z0: number; x1: number; z1: number; h: number; y?: number;
  wall: Surf; floor?: Surf; ceil?: Surf | null;
  /** Openings per side, in world x (n,s) or z (w,e). n = wall at z0, s = z1, w = x0, e = x1. */
  n?: Opening[]; s?: Opening[]; w?: Opening[]; e?: Opening[];
  dado?: { h: number; mat: string; color: Col };
  /** Sides to skip (e.g. "n" when another room's wall is shared). */
  skip?: string; reveal?: number;
}
/** Run `fn` in the frame of one wall of a rectangle. `u(v)` converts a world coordinate to the wall's local x. */
export function onWall(R: Room, r: { x0: number; z0: number; x1: number; z1: number; y?: number }, side: string, fn: (len: number, u: (v: number) => number) => void) {
  const y = r.y ?? 0, W = r.x1 - r.x0, D = r.z1 - r.z0;
  if (side === "n") R.b.at(r.x0, y, r.z0, 0, () => fn(W, (v) => v - r.x0));
  else if (side === "s") R.b.at(r.x1, y, r.z1, Math.PI, () => fn(W, (v) => r.x1 - v));
  else if (side === "w") R.b.at(r.x0, y, r.z1, Math.PI / 2, () => fn(D, (v) => r.z1 - v));
  else R.b.at(r.x1, y, r.z0, -Math.PI / 2, () => fn(D, (v) => v - r.z0));
}
/** Rectangular room shell: floor, ceiling, four walls with openings, optional dado band. */
export function rect(R: Room, o: RectOpts) {
  const b = R.b, y = o.y ?? 0;
  if (o.floor) { b.color(o.floor.color); b.quad(R.mat(o.floor.mat), [o.x0, y, o.z1], [o.x1, y, o.z1], [o.x1, y, o.z0], [o.x0, y, o.z0]); R.space.floor(o.x0, o.z0, o.x1, o.z1, y); }
  if (o.ceil) { b.color(o.ceil.color); b.quad(R.mat(o.ceil.mat), [o.x0, y + o.h, o.z0], [o.x1, y + o.h, o.z0], [o.x1, y + o.h, o.z1], [o.x0, y + o.h, o.z1]); }
  for (const side of "nswe") {
    if (o.skip?.includes(side)) continue;
    onWall(R, o, side, (len, u) => {
      const ops = ((o as any)[side] as Opening[] | undefined ?? []).map((p) => ({ ...p, u: u(p.u) }));
      if (o.dado) { wallRun(R, o.dado, len, 0, o.dado.h, ops, { reveal: o.reveal }); wallRun(R, o.wall, len, o.dado.h, o.h, ops, { reveal: o.reveal, collide: false }); }
      else wallRun(R, o.wall, len, 0, o.h, ops, { reveal: o.reveal });
    });
  }
}

/** Door set in an opening (local frame: wall plane z = 0, opening centred on x = 0, floor y = 0). */
export function door(R: Room, w: number, h: number, o: { color?: Col; frame?: Col; glass?: boolean; exit?: boolean; double?: boolean; label?: string; depth?: number; open?: boolean; style?: "glazed" | "storefront" | "solid" } = {}) {
  const b = R.b, f = R.flat, z = o.label && o.depth === undefined && !o.exit ? 0.045 : -(o.depth ?? 0.3) + 0.06, fr = o.frame ?? o.color ?? "#5a4030";
  b.color(fr); b.box(f, -w / 2 - 0.09, 0, -0.02, -w / 2, h + 0.09, 0.035, "xXYZ"); b.box(f, w / 2, 0, -0.02, w / 2 + 0.09, h + 0.09, 0.035, "xXYZ"); b.box(f, -w / 2, h, -0.02, w / 2, h + 0.09, 0.035, "yYZ");
  if (!o.open && o.style === "storefront") {
    // aluminium storefront: full-height glass leaves in thin frames, a push bar across each
    const n = w > 1.5 ? 2 : 1, lw = w / n;
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + i * lw, x1 = x0 + lw; b.color(o.color ?? "#8f9499");
      b.box(f, x0 + 0.01, 0, z - 0.05, x0 + 0.08, h, z, "xXZ"); b.box(f, x1 - 0.08, 0, z - 0.05, x1 - 0.01, h, z, "xXZ"); b.box(f, x0 + 0.08, 0, z - 0.05, x1 - 0.08, 0.22, z, "YZ"); b.box(f, x0 + 0.08, h - 0.08, z - 0.05, x1 - 0.08, h, z, "yZ");
      b.glow(SKY_DAY, SKY_NIGHT); b.box(f, x0 + 0.08, 0.22, z - 0.03, x1 - 0.08, h - 0.08, z - 0.02, "Z"); b.glow(null);
      b.color("#c9ccd0"); b.box(f, x0 + 0.1, 0.98, z + 0.01, x1 - 0.1, 1.04, z + 0.05, "yYZ");
    }
    if (o.exit) segL(R, -w / 2 - 0.1, -0.1, w / 2 + 0.1, -0.1, 0.2, 0, h); else segL(R, -w / 2, z - 0.1, w / 2, z - 0.1, 0.2, 0, h);
  } else if (!o.open) {
    const n = o.double ?? w > 1.5 ? 2 : 1, lw = w / n;
    for (let i = 0; i < n; i++) {
      const x0 = -w / 2 + i * lw, x1 = x0 + lw;
      b.color(o.color ?? "#6b4a30"); b.box(f, x0 + 0.01, 0, z - 0.05, x1 - 0.01, h, z, "Z");
      const gl = o.style === "solid" ? false : o.glass || o.exit;
      b.color(o.color ?? "#6b4a30", 0.8); b.box(f, x0 + 0.14, 0.2, z, x1 - 0.14, gl ? 0.95 : h * 0.45, z + 0.012, "Z");
      if (gl) { b.glow(SKY_DAY, SKY_NIGHT); b.box(f, x0 + 0.14, 1.1, z, x1 - 0.14, h - 0.16, z + 0.012, "Z"); b.glow(null); }
      else b.box(f, x0 + 0.14, h * 0.45 + 0.12, z, x1 - 0.14, h - 0.16, z + 0.012, "Z");
      b.color("#c9a35a"); b.cbox(f, i === 0 && n === 2 ? x1 - 0.08 : x0 + (n === 2 ? 0.08 : lw - 0.09), 1.02, z + 0.04, 0.03, 0.16, 0.05);
    }
    if (o.exit) segL(R, -w / 2 - 0.1, -0.1, w / 2 + 0.1, -0.1, 0.2, 0, h); // keep walkers out of the exterior door reveal
    else segL(R, -w / 2, z - 0.1, w / 2, z - 0.1, 0.2, 0, h);
  }
  if (o.exit) {
    const lb = R.label("EXIT", { font: "sans", bold: true, px: 40, ink: "#ffffff", bg: "#1f7a46", pad: 14 });
    R.sign(lb, 0, h + 0.3, 0.03, 0.17, [[1.2, 1.2, 1.2], [1.5, 1.5, 1.5]]);
    R.lamp([0, h + 0.2, 0.7], "#fff0d8", 1.6, 5, { day: 0.8, shadow: false });
    if (o.exit) R.daylight([0, h * 0.62, z + 0.1], [0, 0, 1], w * 0.7, h * 0.5, 0.9, false);
  } else if (o.label) {
    const lb = R.label(o.label, { font: "sans", px: 30, ink: "#f4efe2", bg: "#2c2a27", pad: 12 });
    R.sign(lb, 0, h + 0.26, 0.02, 0.13);
  }
}

export interface WinOpts { block?: boolean; arch?: number; leaded?: boolean; nx?: number; ny?: number; frame?: Col; k?: number; depth?: number; sun?: boolean; wall?: Surf; tint?: RGB; transom?: number }
/**
 * Window in an opening (local frame as `door`): glowing pane, frame and bars, daylight for the bake.
 * `arch` = rise of an arched head; the wall opening must be rectangular up to sill + h and `wall` given so the spandrels are filled.
 */
export function win(R: Room, w: number, h: number, sill: number, o: WinOpts = {}) {
  const b = R.b, f = R.flat, z = -(o.depth ?? 0.3) + 0.05, top = sill + h, fr = o.frame ?? "#e9e4d8";
  const pm = o.block ? R.mat("glassblock") : o.leaded ? R.mat("leaded") : f, t = o.tint ?? (o.block ? [0.8, 0.82, 0.8] as RGB : [1, 1, 1]);
  const day: RGB = [SKY_DAY[0] * t[0], SKY_DAY[1] * t[1], SKY_DAY[2] * t[2]], night: RGB = [SKY_NIGHT[0] * t[0], SKY_NIGHT[1] * t[1], SKY_NIGHT[2] * t[2]];
  const nx = o.block ? 1 : o.nx ?? Math.max(1, Math.round(w / 0.9)), bar = o.leaded ? 0.07 : 0.045;
  if (o.arch) {
    const ys = top - o.arch, ap = archPts(w, o.arch).map((p) => [p[0], p[1] + ys] as [number, number]);
    b.glow(day, night); poly(R, pm, [[-w / 2, sill], [w / 2, sill], ...ap], z); b.glow(null);
    if (o.wall) {
      const half = ap.slice(0, ap.length / 2 + 1), wm = R.mat(o.wall.mat); b.color(o.wall.color);
      poly(R, wm, [[w / 2, ys], [w / 2, top + 0.001], [0, top + 0.001], ...half.slice(1, -1).reverse()], 0);
      poly(R, wm, [[-w / 2, ys], [-w / 2, top + 0.001], [0, top + 0.001], ...half.slice(1, -1).reverse().map((p) => [-p[0], p[1]] as [number, number])], 0);
      // arch soffit
      for (let i = 0; i < ap.length - 1; i++) { const p = ap[i], q = ap[i + 1]; b.quad(wm, [q[0], q[1], 0], [p[0], p[1], 0], [p[0], p[1], z - 0.05], [q[0], q[1], z - 0.05], undefined, 9); }
    }
    b.color(fr);
    for (let i = 1; i < nx; i++) { const x = -w / 2 + (i * w) / nx, hh = archY(w, o.arch, x) + ys; b.box(f, x - bar / 2, sill, z, x + bar / 2, hh, z + 0.05, "xXZ"); }
    b.box(f, -w / 2, ys - bar / 2, z, w / 2, ys + bar / 2, z + 0.05, "yYZ");
  } else {
    // the view out: plain glass shows campus below a horizon (lawn and trees, sometimes a neighbouring building) and
    // sky above it, rather than a blank white pane; the horizon height and the scene vary window to window
    const wp = b.world(0, 0, 0), hh = (Math.imul(Math.round(wp[0] * 7) | 0, 73856093) ^ Math.imul(Math.round(wp[2] * 7) | 0, 19349663)) >>> 0;
    const yh = 1.15 + ((hh % 97) / 97) * 1.2, plain = !o.block && !o.leaded && !o.tint && w > 0.5;
    if (plain && yh > sill + 0.15 && yh < top - 0.2) {
      const g: RGB[] = [[0.045, 0.11, 0.02], [0.07, 0.14, 0.03], [0.15, 0.07, 0.045], [0.12, 0.12, 0.11]], gc = g[(hh >>> 8) % 4], gn: RGB = [0.01, 0.012, 0.015];
      b.glow(gc, gn); b.quad(pm, [-w / 2, sill, z], [w / 2, sill, z], [w / 2, yh, z], [-w / 2, yh, z], undefined, 99);
      if ((hh >>> 12) % 3 === 0) { b.glow([gc[0] * 1.3, gc[1] * 1.15, gc[2] * 1.05], gn); const x0 = -w / 2 + ((hh >>> 14) % 10) / 10 * w * 0.5, x1 = Math.min(w / 2, x0 + w * 0.45); b.quad(pm, [x0, yh, z + 0.001], [x1, yh, z + 0.001], [x1, Math.min(top, yh + 0.35), z + 0.001], [x0, Math.min(top, yh + 0.35), z + 0.001], undefined, 99); }
      b.glow(day, night); b.quad(pm, [-w / 2, yh, z], [w / 2, yh, z], [w / 2, top, z], [-w / 2, top, z], undefined, 99); b.glow(null);
    } else { b.glow(day, night); b.quad(pm, [-w / 2, sill, z], [w / 2, sill, z], [w / 2, top, z], [-w / 2, top, z], undefined, 99); b.glow(null); }
    b.color(fr);
    for (let i = 1; i < nx; i++) { const x = -w / 2 + (i * w) / nx; b.box(f, x - bar / 2, sill, z, x + bar / 2, top, z + 0.05, "xXZ"); }
  }
  const ny = o.block ? 1 : o.ny ?? Math.max(1, Math.round((h - (o.arch ?? 0)) / 1.1));
  for (let j = 1; j < ny; j++) { const y = sill + ((h - (o.arch ?? 0)) * j) / ny; b.box(f, -w / 2, y - bar / 2, z, w / 2, y + bar / 2, z + 0.05, "yYZ"); }
  b.color(fr); b.box(f, -w / 2 - 0.04, sill - 0.05, z, w / 2 + 0.04, sill, 0.06, "xXYZy");
  R.daylight([0, sill + h / 2, z + 0.05], [0, 0, 1], w, h, o.k ?? 1, o.sun ?? true);
}
function archY(w: number, rise: number, x: number) {
  const cx = Math.max(0, (rise * rise - (w * w) / 4) / w), r = cx + w / 2, ax = Math.abs(x);
  return Math.sqrt(Math.max(0, r * r - (ax + cx) * (ax + cx)));
}

// ───────────────────────── furniture ─────────────────────────
export function table(R: Room, w: number, d: number, h = 0.75, color: Col = "#7a5636", o: { solid?: boolean; top?: Col } = {}) {
  const b = R.b, f = R.flat;
  b.color(o.top ?? color); b.box(f, -w / 2, h - 0.06, -d / 2, w / 2, h, d / 2);
  b.color(color, 0.8);
  if (o.solid) b.box(f, -w / 2 + 0.05, 0, -d / 2 + 0.05, w / 2 - 0.05, h - 0.06, d / 2 - 0.05, "xXzZ");
  else for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cbox(f, sx * (w / 2 - 0.08), (h - 0.06) / 2, sz * (d / 2 - 0.08), 0.07, h - 0.06, 0.07, "xXzZ");
  boxL(R, 0, 0, w, d, 0, h);
  if (!o.solid && h > 0.6 && h < 0.95) R.surface(-w / 2, -d / 2, w / 2, d / 2, h);
}
/** Chair facing +z (sitter looks toward +z). */
export function chair(R: Room, color: Col = "#6a4a30", seat?: Col) {
  const b = R.b, f = R.flat;
  // slender frame: thin seat with an upholstered pad, two back posts and a slightly reclined back rail
  b.color(color); b.box(f, -0.21, 0.42, -0.2, 0.21, 0.445, 0.21, "xXyzZ");
  b.color(seat ?? color); b.box(f, -0.2, 0.445, -0.19, 0.2, 0.47, 0.2, "xXYzZ");
  b.color(color, 0.85); for (const sx of [-1, 1]) { b.cbox(f, sx * 0.185, 0.21, 0.175, 0.032, 0.42, 0.032, "xXzZ"); b.beam(f, [sx * 0.185, 0, -0.185], [sx * 0.185, 0.9, -0.235], 0.032, 0.032, [0, 0, 1], "xXyY"); }
  b.color(color); b.beam(f, [0, 0.6, -0.208], [0, 0.88, -0.233], 0.4, 0.024, [0, 0, 1], "xXyY");
  boxL(R, 0, 0, 0.46, 0.46, 0, 0.92);
  R.seat(0, 0.47, 0, "chair");
}
export function bench(R: Room, w: number, color: Col = "#6a4a30", back = true) {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -w / 2, 0.4, -0.22, w / 2, 0.46, 0.22);
  if (back) b.box(f, -w / 2, 0.46, -0.22, w / 2, 0.95, -0.16, "xXYzZ");
  b.color(color, 0.75); for (const sx of [-1, 1]) b.box(f, sx * (w / 2 - 0.1) - 0.04, 0, -0.2, sx * (w / 2 - 0.1) + 0.04, 0.4, 0.2, "xXzZ");
  boxL(R, 0, 0, w, 0.44, 0, 0.9);
  if (back) for (let i = 0, n = Math.max(1, Math.floor(w / 0.6)); i < n; i++) R.seat(-w / 2 + ((i + 0.5) * w) / n, 0.46, 0, "bench");
}
/** Sofa / armchair facing +z. */
export function sofa(R: Room, w: number, color: Col = "#7d3b32") {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -w / 2, 0.1, -0.4, w / 2, 0.45, 0.4, "xXYzZ"); b.box(f, -w / 2, 0.45, -0.4, w / 2, 0.9, -0.2, "xXYzZ");
  b.color(color, 0.9); b.box(f, -w / 2, 0.45, -0.2, -w / 2 + 0.18, 0.66, 0.4, "xXYZ"); b.box(f, w / 2 - 0.18, 0.45, -0.2, w / 2, 0.66, 0.4, "xXYZ");
  boxL(R, 0, 0, w, 0.8, 0, 0.9);
  for (let i = 0, n = Math.max(1, Math.floor((w - 0.3) / 0.65)); i < n; i++) R.seat(-w / 2 + 0.15 + ((i + 0.5) * (w - 0.3)) / n, 0.45, 0.02, "sofa");
}
/** Bookcase with its back on z = 0, facing +z, centred on x = 0. */
export function bookcase(R: Room, w: number, h: number, d = 0.32, color: Col = "#5d3f28", o: { collide?: boolean; y?: number } = {}) {
  const b = R.b, f = R.flat, bk = R.mat("books"), y = o.y ?? 0, n = Math.max(1, Math.floor((h - 0.16) / 0.36)), sh = (h - 0.16) / n;
  b.color(color); b.box(f, -w / 2, y, 0, -w / 2 + 0.05, y + h, d, "xXZ"); b.box(f, w / 2 - 0.05, y, 0, w / 2, y + h, d, "xXZ");
  b.box(f, -w / 2, y + h - 0.06, 0, w / 2, y + h, d + 0.03, "yYZ"); b.box(f, -w / 2, y, 0, w / 2, y + 0.1, d, "YZ");
  for (let j = 0; j < n; j++) {
    const y0 = y + 0.1 + j * sh;
    b.color(color); if (j) b.box(f, -w / 2 + 0.05, y0 - 0.03, 0, w / 2 - 0.05, y0, d, "Z");
    b.color("#ffffff", 0.95); const u0 = (j * 0.37) % 1;
    b.quad(bk, [-w / 2 + 0.05, y0, d - 0.05], [w / 2 - 0.05, y0, d - 0.05], [w / 2 - 0.05, y0 + sh - 0.03, d - 0.05], [-w / 2 + 0.05, y0 + sh - 0.03, d - 0.05], [u0, 0.02, u0 + (w - 0.1) / 1.6, 0.98], Math.max(0.8, R.b.tess));
  }
  if (o.collide ?? true) boxL(R, 0, d / 2, w, d, y, y + h);
}
/** Hanging light at local (x,y,z) = ceiling point. kind: globe | lantern | shade | disc | bar */
export function pendant(R: Room, x: number, y: number, z: number, drop: number, kind = "globe", k = 2.2, range = 9, color: Col = "#ffd9a0", metal: Col = "#2b2622") {
  const b = R.b, f = R.flat, yb = y - drop, day: RGB = [WARM[0] * 0.8, WARM[1] * 0.8, WARM[2] * 0.8];
  b.occ = false; b.color(metal);
  if (kind !== "disc" && kind !== "bar") b.box(f, x - 0.015, yb, z - 0.015, x + 0.015, y, z + 0.015, "xXzZ");
  if (kind === "globe") { b.glow(day, WARM); b.at(x, yb - 0.17, z, 0, () => b.lathe(f, [[0.02, -0.17], [0.13, -0.11], [0.18, 0], [0.13, 0.11], [0.04, 0.17]], 10)); b.glow(null); R.halo(x, yb - 0.17, z, [1, 0.8, 0.55], 1.3); }
  else if (kind === "lantern") {
    b.box(f, x - 0.17, yb - 0.02, z - 0.17, x + 0.17, yb + 0.03, z + 0.17); b.box(f, x - 0.15, yb - 0.5, z - 0.15, x + 0.15, yb - 0.46, z + 0.15);
    b.glow(day, WARM); b.box(f, x - 0.13, yb - 0.46, z - 0.13, x + 0.13, yb - 0.02, z + 0.13, "xXzZ"); b.glow(null); R.halo(x, yb - 0.24, z, [1, 0.78, 0.5], 1.4);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cbox(f, x + sx * 0.14, yb - 0.24, z + sz * 0.14, 0.025, 0.46, 0.025, "xXzZ");
  } else if (kind === "shade") {
    b.color(metal); b.at(x, yb - 0.22, z, 0, () => b.lathe(f, [[0.3, 0], [0.12, 0.16], [0.03, 0.22]], 12));
    b.glow(day, WARM); b.at(x, yb - 0.22, z, 0, () => b.cyl(f, 0, 0, 0, 0.29, 0.005, 12, { top: false, bot: true })); b.glow(null); R.halo(x, yb - 0.3, z, [1, 0.8, 0.55], 1.0);
  } else if (kind === "disc") { b.glow(day, WARM); b.at(x, y - 0.04, z, 0, () => b.cyl(f, 0, 0, 0, 0.32, 0.03, 14, { top: false, bot: true })); b.glow(null); }
  else { b.glow([2, 2, 1.9], [2.4, 2.3, 2.1]); b.box(f, x - drop / 2, y - 0.05, z - 0.09, x + drop / 2, y - 0.01, z + 0.09, "yxXzZ"); b.glow(null); }
  b.occ = true;
  const ly = kind === "disc" || kind === "bar" ? y - 0.35 : yb - 0.35;
  // pooled light under the fixture: shades and flush discs throw most of it down, open globes and lanterns less
  R.lamp([x, ly, z], color, k * (kind === "shade" ? 1.35 : 1.2), range, { size: 0.5, down: kind === "shade" ? 0.8 : kind === "disc" || kind === "bar" ? 0.65 : 0.55 });
}
/** Wall sconce: local frame of a wall (z = 0, facing +z). */
export function sconce(R: Room, x: number, y: number, k = 0.9, range = 5, metal: Col = "#3a2f25") {
  const b = R.b, f = R.flat; b.occ = false;
  b.color(metal); b.box(f, x - 0.05, y - 0.12, 0, x + 0.05, y + 0.02, 0.14, "xXyYZ");
  b.glow([WARM[0] * 0.8, WARM[1] * 0.8, WARM[2] * 0.8], WARM); b.box(f, x - 0.07, y + 0.02, 0.05, x + 0.07, y + 0.24, 0.19); b.glow(null); b.occ = true; R.halo(x, y + 0.13, 0.13, [1, 0.76, 0.48], 0.9);
  R.lamp([x, y + 0.15, 0.45], "#ffd29a", k, range, { size: 0.4 });
}
/** Table lamp (green shade) standing at local (x,y,z). */
export function deskLamp(R: Room, x: number, y: number, z: number, k = 0.5, shade: Col = "#2f6a48") {
  const b = R.b, f = R.flat; b.occ = false;
  b.color("#b8924e"); b.cbox(f, x, y + 0.16, z, 0.03, 0.32, 0.03, "xXzZ"); b.cbox(f, x, y + 0.015, z, 0.14, 0.03, 0.1);
  b.color(shade); b.box(f, x - 0.2, y + 0.32, z - 0.08, x + 0.2, y + 0.4, z + 0.08, "xXYzZ");
  b.glow([1.6, 1.4, 1.0], WARM); b.box(f, x - 0.19, y + 0.318, z - 0.07, x + 0.19, y + 0.32, z + 0.07, "y"); b.glow(null); b.occ = true; R.halo(x, y + 0.3, z, [1, 0.82, 0.55], 0.7);
  R.lamp([x, y + 0.28, z], "#ffdca8", k, 3.2, { size: 0.3, shadow: false });
}
/** Straight stair from the local origin rising toward −z. Returns nothing; adds ramp, side collisions and rails. */
/** `open`: leave that side's wall + handrail off the first `len` m of the run (at most as far as the treads are an easy step
 * from the floor), so a stair whose foot is close to a wall can be stepped onto from the side. */
export function stair(R: Room, w: number, rise: number, run: number, o: { color?: Col; mat?: string; rail?: Col | null; n?: number; sides?: string; closed?: boolean; open?: { side: "l" | "r"; len: number } } = {}) {
  const b = R.b, m = R.mat(o.mat ?? "flat"), n = o.n ?? Math.round(rise / 0.17), sh = rise / n, sd = run / n;
  for (let i = 0; i < n; i++) {
    b.color(o.color ?? "#8a8378"); b.box(m, -w / 2, o.closed === false ? (i + 1) * sh - 0.06 : 0, -(i + 1) * sd, w / 2, (i + 1) * sh, -i * sd, o.closed === false ? "xXyYZ" : "YZxX");
  }
  if (o.closed !== false) { b.color(o.color ?? "#8a8378", 0.8); b.box(m, -w / 2, 0, -run - 0.001, w / 2, rise, -run, "z"); }
  const a = b.world(0, 0, sd * 0.5), c = b.world(0, rise, -run + sd * 0.5);
  R.space.ramp(a[0], a[2], a[1], c[0], c[2], c[1], w / 2);
  { const p = b.world(-w / 2, rise, -run - 0.35), q2 = b.world(w / 2, rise, -run + sd); R.space.floor(p[0], p[2], q2[0], q2[2], p[1]); }
  segL(R, -w / 2, -run - 0.05, w / 2, -run - 0.05, 0.1, -1, rise - 0.45); // solid underneath the top end
  const sides = o.sides ?? "lr";
  for (const s of sides) {
    // the opening stops where the ramp is still an easy step from the floor (≤ 0.35 m): past that a walker on the floor
    // slipped in under the higher treads (inside the stair), and one stepping off the side dropped through the tread face
    const climb = 0.35, uc = Math.max(sd, (climb * run) / rise - sd / 2);
    const x = s === "l" ? -w / 2 : w / 2, op = o.open?.side === s ? Math.min(run - sd, o.open.len, uc) : 0, i0 = op ? Math.ceil(op / sd) : 0;
    segL(R, x, op ? -op : 0.2, x, -run, 0.22, -1, rise + 1.1); // wide enough that a walker on the treads keeps clear of the handrail
    if (o.rail !== null) {
      b.occ = false; b.color(o.rail ?? "#2b2622");
      const xi = x + (s === "l" ? 0.05 : -0.05);
      b.tube(R.flat, [xi, 0.95 + (i0 + 1) * sh, -i0 * sd], [xi, rise + 0.95, -run], 0.03, 6);
      for (let i = i0; i <= n; i += 2) b.box(R.flat, xi - 0.015, Math.min(rise, (i + 1) * sh), -i * sd - 0.015, xi + 0.015, i * sh + 0.95 + sh, -i * sd + 0.015, "xXzZ");
      b.occ = true;
    }
  }
}
/** Railing along local x from x0..x1 at z = 0 (posts + top rail + mid rail). */
export function railing(R: Room, x0: number, x1: number, y: number, o: { color?: Col; h?: number; lace?: boolean; collide?: boolean } = {}) {
  const b = R.b, f = R.flat, h = o.h ?? 1.0, len = x1 - x0; b.occ = false;
  b.color(o.color ?? "#2b2622");
  b.box(f, x0, y + h - 0.05, -0.035, x1, y + h, 0.035);
  const n = Math.max(1, Math.round(len / 1.2));
  for (let i = 0; i <= n; i++) { const x = x0 + (len * i) / n; b.box(f, x - 0.025, y, -0.025, x + 0.025, y + h - 0.05, 0.025, "xXzZ"); }
  if (o.lace) { b.quad(R.mat("lace"), [x0, y + 0.04, 0], [x1, y + 0.04, 0], [x1, y + h - 0.05, 0], [x0, y + h - 0.05, 0], [0, 0, len / 1.0, 1], 1.2); }
  else { b.box(f, x0, y + h * 0.5 - 0.015, -0.015, x1, y + h * 0.5 + 0.015, 0.015, "yYzZ"); b.box(f, x0, y + 0.1, -0.015, x1, y + 0.13, 0.015, "yYzZ"); }
  b.occ = true;
  if (o.collide ?? true) segL(R, x0, 0, x1, 0, 0.1, y - 0.3, y + h);
}
export function column(R: Room, x: number, z: number, r: number, h: number, s: Surf = { mat: "flat", color: "#e6dfd0" }, seg = 14, square = false) {
  const b = R.b, m = R.mat(s.mat); b.color(s.color);
  if (square) { b.box(m, x - r, 0, z - r, x + r, h, z + r, "xXzZ"); boxL(R, x, z, r * 2, r * 2, 0, h); return; }
  b.cyl(m, x, 0.25, z, r, h - 0.5, seg, { top: false });
  b.cbox(R.flat, x, 0.125, z, r * 2.5, 0.25, r * 2.5, "xXYzZ"); b.cbox(R.flat, x, h - 0.125, z, r * 2.6, 0.25, r * 2.6, "xXyzZ");
  const p = b.world(x, 0, z); R.space.circle(p[0], p[2], r, p[1] - 1, p[1] + h);
}
/** Framed sign / plaque on a wall (local wall frame). */
export function plaque(R: Room, lines: string | (string | [string, number])[], x: number, y: number, h: number, st: LabelStyle = {}, frame: Col | null = "#8a6a3a") {
  const lb = R.label(lines, st), w = h * lb.aspect, b = R.b;
  if (frame) { b.color(frame); b.box(R.flat, x - w / 2 - 0.04, y - h / 2 - 0.04, 0, x + w / 2 + 0.04, y + h / 2 + 0.04, 0.025, "xXyYZ"); }
  R.sign(lb, x, y, 0.032, h);
  return w;
}
/** Flat rug / floor marking in world XZ (drawn as a decal just above floor y). */
export function rug(R: Room, x0: number, z0: number, x1: number, z1: number, color: Col, border?: Col, y = 0, mat = "weave") {
  const b = R.b, d = R.mat("decal"), m = mat === "weave" ? R.mat("weave") : d, e = 0.006;
  const occ = b.occ; b.occ = false;
  if (border) { b.color(border); const q = (a0: number, c0: number, a1: number, c1: number) => b.quad(d, [a0, y + e, c1], [a1, y + e, c1], [a1, y + e, c0], [a0, y + e, c0]);
    q(x0, z0, x1, z0 + 0.18); q(x0, z1 - 0.18, x1, z1); q(x0, z0 + 0.18, x0 + 0.18, z1 - 0.18); q(x1 - 0.18, z0 + 0.18, x1, z1 - 0.18); x0 += 0.18; x1 -= 0.18; z0 += 0.18; z1 -= 0.18; }
  b.color(color); b.quad(m, [x0, y + e * 2, z1], [x1, y + e * 2, z1], [x1, y + e * 2, z0], [x0, y + e * 2, z0]); b.occ = occ;
}
/** Exposed ceiling beams across a rectangle (world axes). dir "x" = beams run along x. */
export function beams(R: Room, x0: number, z0: number, x1: number, z1: number, y: number, n: number, dir: "x" | "z", depth = 0.25, w = 0.2, color: Col = "#4a3323") {
  const b = R.b; b.color(color);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    if (dir === "x") { const z = z0 + (z1 - z0) * t; b.box(R.mat("grain"), x0, y - depth, z - w / 2, x1, y, z + w / 2, "yzZ"); }
    else { const x = x0 + (x1 - x0) * t; b.box(R.mat("grain"), x - w / 2, y - depth, z0, x + w / 2, y, z1, "yxX"); }
  }
}
/** Fireplace on a wall (local wall frame, centred x = 0): stone surround, dark firebox, ember glow. */
export function fireplace(R: Room, w: number, h: number, s: Surf = { mat: "limestone", color: "#e8dfcc" }, hood = 0) {
  const b = R.b, m = R.mat(s.mat), f = R.flat, ow = w * 0.56, oh = h * 0.62, d = 0.55;
  b.color(s.color); b.box(m, -w / 2, 0, 0, -ow / 2, h, d, "xXZ"); b.box(m, ow / 2, 0, 0, w / 2, h, d, "xXZ"); b.box(m, -ow / 2, oh, 0, ow / 2, h, d, "yZ");
  b.box(m, -w / 2 - 0.12, h, 0, w / 2 + 0.12, h + 0.14, d + 0.12);
  if (hood) b.box(m, -w / 2 + 0.15, h + 0.14, 0, w / 2 - 0.15, h + 0.14 + hood, d * 0.6, "xXZ");
  b.color("#1b1614"); b.box(f, -ow / 2, 0, 0.02, ow / 2, oh, 0.03, "Z"); b.color("#2a2420"); b.box(f, -ow / 2, 0, 0.03, ow / 2, 0.02, d + 0.25, "Y");
  b.color("#3a2a1e"); b.cbox(f, 0, 0.14, 0.3, ow * 0.6, 0.1, 0.12); b.cbox(f, 0.05, 0.24, 0.26, ow * 0.5, 0.1, 0.1);
  b.glow([1.2, 0.5, 0.15], [2.2, 0.9, 0.25]); b.cbox(f, 0, 0.09, 0.3, ow * 0.5, 0.03, 0.2, "YZ"); b.glow(null);
  R.lamp([0, 0.4, 0.9], "#ff9a4a", 1.4, 6, { day: 0.5, size: 0.5 });
  boxL(R, 0, (d + 0.12) / 2, w + 0.24, d + 0.12, 0, h + 0.14);
}
/** Notice board with coloured sheets (local wall frame). */
export function board(R: Room, x: number, y: number, w: number, h: number, kind: "cork" | "chalk" | "white" = "cork", seed = 1) {
  const b = R.b, f = R.flat;
  b.color(kind === "white" ? "#b9bcc0" : "#5d4532"); b.box(f, x - w / 2 - 0.05, y - h / 2 - 0.05, 0, x + w / 2 + 0.05, y + h / 2 + 0.05, 0.03, "xXyYZ");
  b.color(kind === "cork" ? "#b48a5a" : kind === "chalk" ? "#2f3d36" : "#f2f3f1"); b.box(f, x - w / 2, y - h / 2, 0.03, x + w / 2, y + h / 2, 0.036, "Z");
  if (kind === "cork") {
    let s = (Math.abs(Math.round(seed)) * 9301 + 7) % 233280; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280); // (a negative seed made r() negative: sheets floated off the board)
    const cols = ["#f3efe2", "#e9d98a", "#a8c8de", "#e8b0a0", "#bcd9a8", "#f6f3ea"];
    for (let i = 0; i < Math.floor(w * h * 5); i++) { const px = x - w / 2 + 0.15 + r() * (w - 0.3), py = y - h / 2 + 0.17 + r() * (h - 0.34); b.color(cols[(r() * cols.length) | 0]); b.box(f, px - 0.1, py - 0.14, 0.036, px + 0.1, py + 0.14, 0.04 + i * 0.0004, "Z"); }
  } else if (kind === "chalk") { b.color("#8a6a4a"); b.box(f, x - w / 2, y - h / 2 - 0.05, 0.03, x + w / 2, y - h / 2 - 0.02, 0.1, "YZ"); }
}
/** Counter / desk block with a top (local frame, centred). */
export function counter(R: Room, w: number, d: number, h: number, body: Col, top: Col, mat = "flat") {
  const b = R.b; b.color(body); b.box(R.mat(mat), -w / 2, 0, -d / 2, w / 2, h - 0.05, d / 2, "xXzZ");
  b.color(top); b.box(R.flat, -w / 2 - 0.03, h - 0.05, -d / 2 - 0.03, w / 2 + 0.03, h, d / 2 + 0.03);
  boxL(R, 0, 0, w, d, 0, h);
}
export const V = (x: number, y: number, z: number): V3 => [x, y, z];
/** Run `fn` in a wall frame centred on world coordinate `v` along side `side` of rectangle `r`. */
export function put(R: Room, r: { x0: number; z0: number; x1: number; z1: number; y?: number }, side: string, v: number, fn: () => void) {
  onWall(R, r, side, (_l, u) => R.b.at(u(v), 0, 0, 0, fn));
}
/** Floor strip joining two rooms through a wall gap (world rectangle). */
export function sill(R: Room, x0: number, z0: number, x1: number, z1: number, s: Surf, y = 0) {
  R.b.color(s.color); R.b.quad(R.mat(s.mat), [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]); R.space.floor(x0, z0, x1, z1, y);
}
/** Arched head for an open (unglazed) rectangular opening: fills the spandrels between the springing `ys` and `ys + rise`, plus the soffit. Local wall frame, centred x = 0. */
export function archHead(R: Room, w: number, ys: number, rise: number, wall: Surf, depth = 0.3, n = 10) {
  const b = R.b, wm = R.mat(wall.mat), top = ys + rise + 0.001, ap = archPts(w, rise, n).map((p) => [p[0], p[1] + ys] as [number, number]), half = ap.slice(0, n + 1);
  b.color(wall.color);
  poly(R, wm, [[w / 2, ys], [w / 2, top], [0, top], ...half.slice(1, -1).reverse()], 0);
  poly(R, wm, [[-w / 2, ys], [-w / 2, top], [0, top], ...half.slice(1, -1).reverse().map((p) => [-p[0], p[1]] as [number, number])], 0);
  for (let i = 0; i < ap.length - 1; i++) { const p = ap[i], q = ap[i + 1]; b.quad(wm, [q[0], q[1], 0], [p[0], p[1], 0], [p[0], p[1], -depth], [q[0], q[1], -depth], undefined, 9); }
}
