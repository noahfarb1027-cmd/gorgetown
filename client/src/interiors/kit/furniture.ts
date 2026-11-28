/**
 * More furniture and fittings at true human scale (metres): table 0.75, chair seat 0.45, bench 0.45, desk 0.74,
 * bookcase/stack 2.2, lab bench 0.92, counter 1.05, door 2.1–2.4. Everything that stands on the floor registers a
 * collider (boxL / circle) so a 0.3 m walker cannot pass through it. All pieces are emitted in the builder's current
 * local frame (use `R.b.at`), facing +z unless noted.
 */
import * as THREE from "three";
import type { Room } from "./room";
import type { RGB, V3 } from "./builder";
import { boxL, table, chair, sofa, bookcase, deskLamp, pendant, type Col, type Surf } from "./parts";
import { stand } from "./life";

const WHITE_GLOW: [RGB, RGB] = [[1.6, 1.6, 1.55], [1.9, 1.85, 1.7]];

/** World-space floor patch from a local rectangle (frame rotations by multiples of 90°). */
export function floorL(R: Room, x0: number, z0: number, x1: number, z1: number, y: number) {
  const a = R.b.world(x0, y, z0), c = R.b.world(x1, y, z1);
  R.space.floor(Math.min(a[0], c[0]), Math.min(a[2], c[2]), Math.max(a[0], c[0]), Math.max(a[2], c[2]), a[1]);
}
/** Circle collider at local (x,z). */
export function circL(R: Room, x: number, z: number, r: number, y0 = 0, y1 = 2) {
  const p = R.b.world(x, 0, z); R.space.circle(p[0], p[2], r, p[1] + y0, p[1] + y1);
}

export function stool(R: Room, h = 0.65, color: Col = "#2f3336", seat: Col = "#4a4f53") {
  const b = R.b, f = R.flat;
  b.color(color); b.cyl(f, 0, 0, 0, 0.035, h - 0.04, 6, { top: false }); b.cyl(f, 0, 0, 0, 0.2, 0.03, 10);
  b.color(seat); b.cyl(f, 0, h - 0.05, 0, 0.18, 0.05, 12);
  circL(R, 0, 0, 0.2, 0, h);
}
export function armchair(R: Room, color: Col) { sofa(R, 0.95, color); }

/** Low table (coffee / side). */
export function lowTable(R: Room, w: number, d: number, color: Col, h = 0.42) { table(R, w, d, h, color, { solid: false }); }

/** Bed (single 0.95 × 2.0 m). lofted: deck at 1.55 m over a desk + chair, ladder at the foot. Long axis along z. */
export function bed(R: Room, wood: Col, cover: Col, lofted = false) {
  const b = R.b, f = R.flat, y = lofted ? 1.55 : 0.3;
  b.color(wood);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cbox(f, sx * 0.45, (y + 0.25) / 2, sz * 0.97, 0.06, y + 0.25, 0.06, "xXzZ");
  b.box(f, -0.48, y - 0.12, -1.0, 0.48, y, 1.0, "xXyzZ");
  b.color(cover); b.box(f, -0.46, y, -0.98, 0.46, y + 0.2, 0.98, "xXYzZ");
  b.color("#f3f0e8"); b.box(f, -0.36, y + 0.2, -0.95, 0.36, y + 0.3, -0.6);
  if (lofted) {
    b.color(wood); b.box(f, -0.48, y + 0.2, -1.0, 0.48, y + 0.45, -0.96, "xXYzZ"); b.box(f, -0.5, y + 0.15, -0.6, -0.46, y + 0.4, 0.98, "xXYzZ");
    for (let i = 1; i <= 4; i++) b.box(f, 0.47, i * 0.36, 0.3, 0.52, i * 0.36 + 0.04, 0.9, "yYzZX");
    R.b.at(0, 0, -0.45, 0, () => { b.color(wood); b.box(f, -0.46, 0.7, -0.5, 0.46, 0.74, 0.25); });
    R.b.at(0, 0, 0.35, Math.PI, () => chair(R, wood, "#55606a"));
    deskLamp(R, -0.25, 0.74, -0.6, 0.35, "#d8d2c4");
  }
  boxL(R, 0, 0, 0.98, 2.04, 0, lofted ? 2.0 : 0.7);
}
export function wardrobe(R: Room, w: number, color: Col, h = 2.0, d = 0.6) {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -w / 2, 0, 0, w / 2, h, d, "xXYZ"); b.color(color, 0.85); b.box(f, -0.01, 0.1, d, 0.01, h - 0.1, d + 0.01, "Z");
  b.color("#b8a77a"); for (const s of [-1, 1]) b.cbox(f, s * 0.07, 1.05, d + 0.02, 0.02, 0.18, 0.03);
  boxL(R, 0, d / 2, w, d, 0, h);
}
export function monitor(R: Room, x: number, y: number, z: number, on = true) {
  const b = R.b, f = R.flat; b.occ = false;
  b.color("#2a2c2e"); b.box(f, x - 0.27, y + 0.12, z - 0.02, x + 0.27, y + 0.46, z + 0.02); b.cbox(f, x, y + 0.06, z - 0.03, 0.05, 0.12, 0.04); b.cbox(f, x, y + 0.01, z - 0.02, 0.22, 0.02, 0.16);
  if (on) { b.glow([0.55, 0.65, 0.8], [0.7, 0.85, 1.05]); b.box(f, x - 0.25, y + 0.14, z + 0.021, x + 0.25, y + 0.44, z + 0.022, "Z"); b.glow(null); }
  b.color("#3a3c3e"); b.box(f, x - 0.2, y, z + 0.12, x + 0.2, y + 0.02, z + 0.26, "Y"); b.occ = true;
}
/** Office / study desk with a modesty panel, optional monitor; sitter on +z side. */
export function desk(R: Room, w: number, d: number, color: Col, o: { pc?: boolean; chair?: Col; lamp?: boolean; top?: Col } = {}) {
  const b = R.b, f = R.flat, h = 0.74;
  b.color(o.top ?? color); b.box(f, -w / 2, h - 0.04, -d / 2, w / 2, h, d / 2);
  b.color(color, 0.85); b.box(f, -w / 2, 0, -d / 2, -w / 2 + 0.04, h - 0.04, d / 2, "xXzZ"); b.box(f, w / 2 - 0.04, 0, -d / 2, w / 2, h - 0.04, d / 2, "xXzZ"); b.box(f, -w / 2 + 0.04, 0.3, -d / 2 + 0.02, w / 2 - 0.04, h - 0.04, -d / 2 + 0.05, "zZ");
  if (o.pc) monitor(R, 0, h, -d / 2 + 0.18);
  if (o.lamp) deskLamp(R, w / 2 - 0.2, h, -d / 2 + 0.15, 0.4);
  boxL(R, 0, 0, w, d, 0, h);
  R.surface(-w / 2, -d / 2 + (o.pc ? 0.3 : 0), w / 2, d / 2, h);
  if (o.chair !== undefined) R.b.at(0, 0, d / 2 + 0.3, Math.PI, () => chair(R, "#2f3336", o.chair));
}
export function filing(R: Room, color: Col = "#8b9095", n = 4) {
  const b = R.b, f = R.flat, h = n * 0.33;
  b.color(color); b.box(f, -0.23, 0, 0, 0.23, h, 0.62, "xXYZ");
  b.color(color, 0.8); for (let i = 0; i < n; i++) b.box(f, -0.2, i * 0.33 + 0.04, 0.62, 0.2, i * 0.33 + 0.29, 0.63, "Z");
  b.color("#c9c9c4"); for (let i = 0; i < n; i++) b.cbox(f, 0, i * 0.33 + 0.24, 0.64, 0.12, 0.02, 0.02);
  boxL(R, 0, 0.31, 0.46, 0.62, 0, h);
}
/** Potted plant; size ≈ height (0.6 … 2.0 m). */
export function plant(R: Room, size: number, seed = 1, pot: Col = "#8a5a3c") {
  const b = R.b, f = R.flat, pr = Math.max(0.16, size * 0.16), ph = Math.max(0.25, size * 0.28);
  b.color(pot); b.cyl(f, 0, 0, 0, pr * 0.82, ph, 10, { r1: pr });
  b.color("#3b2c20"); b.cyl(f, 0, ph - 0.02, 0, pr * 0.95, 0.02, 10);
  const greens = ["#4f7a3a", "#5d8a44", "#456e36", "#6b9a4c"]; let s = (Math.abs(Math.round(seed)) * 97 + 3) % 233280; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  b.occ = false;
  if (size > 1.2) { b.color("#5a4632"); b.cyl(f, 0, ph, 0, 0.03, size * 0.55, 5, { top: false }); }
  const n = size > 1.2 ? 4 : 3;
  for (let i = 0; i < n; i++) {
    const cy = ph + (size - ph) * (0.35 + (0.6 * i) / n), rr = (size * 0.32) * (1 - i * 0.15), ox = (r() - 0.5) * 0.2, oz = (r() - 0.5) * 0.2;
    b.color(greens[(r() * 4) | 0]);
    b.at(ox, cy, oz, r() * 3, () => b.lathe(f, [[0.02, -rr * 0.55], [rr * 0.8, -rr * 0.3], [rr, 0], [rr * 0.7, rr * 0.4], [0.02, rr * 0.6]], 7, false));
  }
  b.occ = true;
  circL(R, 0, 0, Math.max(pr, size * 0.36), 0, size);
}
/** Cast-iron column radiator against a wall (local wall frame). */
export function radiator(R: Room, w: number, color: Col = "#d9d4c6", h = 0.75) {
  const b = R.b, f = R.flat, n = Math.max(4, Math.round(w / 0.065));
  b.color(color, 0.9); b.box(f, -w / 2, 0.1, 0.05, w / 2, 0.16, 0.2, "yYzZ"); b.box(f, -w / 2, h - 0.08, 0.05, w / 2, h - 0.02, 0.2, "yYZ");
  b.color(color); for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * (w / n); b.box(f, x - 0.022, 0.06, 0.04, x + 0.022, h, 0.21, "xXYZ"); }
  boxL(R, 0, 0.13, w, 0.26, 0, h);
}
/** Free-standing double-faced book stack, long axis along x, centred. */
export function stacks(R: Room, len: number, h = 2.2, color: Col = "#6b5640", endCol?: Col) {
  R.b.at(0, 0, 0, 0, () => bookcase(R, len, h, 0.3, color, { collide: false }));
  R.b.at(0, 0, 0, Math.PI, () => bookcase(R, len, h, 0.3, color, { collide: false }));
  R.b.color(endCol ?? color); for (const s of [-1, 1]) R.b.box(R.flat, s * len / 2 - 0.03, 0, -0.33, s * len / 2 + 0.03, h, 0.33, s < 0 ? "xzZY" : "XzZY");
  boxL(R, 0, 0, len + 0.06, 0.66, 0, h);
}
/** Study carrel: desk with side and back screens + lamp; sitter on +z. */
export function carrel(R: Room, w: number, color: Col, screen: Col = "#8a8f86") {
  const b = R.b, f = R.flat;
  desk(R, w, 0.65, color, { lamp: true, chair: "#5d6b5c" });
  b.color(screen); b.box(f, -w / 2, 0.74, -0.33, w / 2, 1.3, -0.29, "xXYzZ");
  for (const s of [-1, 1]) b.box(f, s * w / 2 - 0.02, 0.74, -0.33, s * w / 2 + 0.02, 1.25, 0.25, "xXYZ");
}
/** Architecture drafting table: tilted board, parallel rule, lamp; stool on +z. */
export function draftingTable(R: Room, color: Col = "#c9a271", seed = 1) {
  const b = R.b, f = R.flat;
  b.color("#3a3d40"); for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cbox(f, sx * 0.55, 0.42, sz * 0.32, 0.04, 0.84, 0.04, "xXzZ");
  R.b.at(0, 0.9, 0, 0, () => {
    R.b.push(new THREE.Matrix4().makeRotationX(0.28)); // tilt: raised at the back (−z), low edge toward the sitter
    b.color(color); b.box(f, -0.65, -0.02, -0.42, 0.65, 0.02, 0.42);
    b.color("#f4f1e8"); b.box(f, -0.45, 0.02, -0.3, 0.35, 0.025, 0.25, "Y");
    b.color(seed % 2 ? "#1f4e8c" : "#2b2b2b"); b.box(f, -0.62, 0.02, 0.1 + (seed % 3) * 0.08, 0.62, 0.04, 0.13 + (seed % 3) * 0.08, "Y");
    R.b.pop();
  });
  boxL(R, 0, 0, 1.4, 1.0, 0, 1.1);
  R.b.at(0.15, 0, 0.75, 0, () => stool(R, 0.7));
}
/** Painter's easel with a canvas (art studios). */
export function easel(R: Room, seed: number) {
  const b = R.b, f = R.flat;
  b.color("#8a6a45"); b.beam(f, [-0.3, 0, 0.25], [0, 1.9, 0], 0.04, 0.03); b.beam(f, [0.3, 0, 0.25], [0, 1.9, 0], 0.04, 0.03); b.beam(f, [0, 0, -0.45], [0, 1.75, 0.02], 0.04, 0.03);
  b.box(f, -0.35, 0.85, 0.12, 0.35, 0.9, 0.22);
  const lb = R.art(seed, 0.8); R.b.at(0, 0, 0.2, -0.12, () => { b.color("#efe9dc"); b.box(f, -0.36, 0.9, -0.03, 0.36, 1.8, 0, "xXyYZ"); R.sign(lb, 0, 1.35, 0.004, 0.86); });
  circL(R, 0, 0, 0.38, 0, 1.9);
}
/** Laboratory bench (island), long axis along z: cabinet base, epoxy top, reagent shelf, sinks, bottles; stools both sides. */
export function labBench(R: Room, len: number, seed = 1, base: Col = "#5f6b70", top: Col = "#2b2d2f") {
  const b = R.b, f = R.flat;
  b.color(base); b.box(f, -0.7, 0, -len / 2, 0.7, 0.87, len / 2, "xXzZ");
  b.color(base, 0.7); for (let i = 0; i < Math.floor(len / 0.6); i++) for (const s of [-1, 1]) b.box(f, s * 0.7, 0.12, -len / 2 + 0.05 + i * 0.6, s * 0.705, 0.8, -len / 2 + 0.6 + i * 0.6, s < 0 ? "x" : "X");
  b.color(top); b.box(f, -0.75, 0.87, -len / 2 - 0.03, 0.75, 0.92, len / 2 + 0.03);
  b.color("#d9dcd8"); b.box(f, -0.06, 0.92, -len / 2 + 0.1, 0.06, 1.55, len / 2 - 0.1, "xXzZ"); b.box(f, -0.3, 1.52, -len / 2 + 0.1, 0.3, 1.55, len / 2 - 0.1);
  const cols = ["#3b7fb0", "#b8862c", "#4a9a68", "#a04a3c", "#d8dbd8", "#6a4a8a"];
  let s = (Math.abs(Math.round(seed)) * 71 + 5) % 233280; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  b.occ = false;
  for (let i = 0; i < Math.floor(len / 0.45); i++) { if (r() < 0.3) continue; b.color(cols[(r() * 6) | 0]); b.cyl(f, r() < 0.5 ? 0.2 : -0.2, 1.55, -len / 2 + 0.3 + i * 0.45, 0.04, 0.12 + r() * 0.14, 8); }
  b.color("#b9bcc0"); for (const zz of [-len / 4, len / 4]) { b.box(f, -0.65, 0.92, zz - 0.25, -0.25, 0.925, zz + 0.25, "Y"); b.tube(f, [-0.3, 0.92, zz], [-0.3, 1.25, zz], 0.015, 5); b.tube(f, [-0.3, 1.25, zz], [-0.42, 1.25, zz], 0.015, 5); }
  b.color("#eae6da"); for (let i = 0; i < 3; i++) { const zz = -len / 2 + 0.6 + r() * (len - 1.2); b.cyl(f, 0.45, 0.92, zz, 0.06, 0.18, 10); }
  b.occ = true;
  boxL(R, 0, 0, 1.5, len + 0.06, 0, 1.55);
  const n = Math.max(1, Math.floor(len / 1.2));
  for (let i = 0; i < n; i++) for (const sx of [-1, 1]) R.b.at(sx * 1.05, 0, -len / 2 + (i + 0.5) * (len / n), 0, () => stool(R, 0.66));
}
/** Fume hood against a wall (local wall frame, centred). */
export function fumeHood(R: Room, w = 1.8) {
  const b = R.b, f = R.flat, d = 0.85;
  b.color("#e3e5e2"); b.box(f, -w / 2, 0, 0, w / 2, 0.9, d, "xXYZ"); b.box(f, -w / 2, 0.9, 0, -w / 2 + 0.1, 2.35, d, "xXZ"); b.box(f, w / 2 - 0.1, 0.9, 0, w / 2, 2.35, d, "xXZ"); b.box(f, -w / 2, 2.05, 0, w / 2, 2.6, d, "xXyYZ");
  b.color("#c9ccc8"); b.box(f, -w / 2 + 0.1, 0.9, 0.05, w / 2 - 0.1, 2.05, 0.06, "Z");
  b.glow([0.95, 1.0, 0.95], [1.3, 1.35, 1.25]); b.box(f, -w / 2 + 0.12, 1.15, 0.07, w / 2 - 0.12, 2.0, 0.08, "Z"); b.glow(null);
  b.color("#e0c23a"); b.box(f, -w / 2 + 0.12, 2.15, d + 0.001, -w / 2 + 0.5, 2.3, d + 0.002, "Z");
  b.color("#2b2d2f"); b.box(f, -w / 2 + 0.1, 1.1, d - 0.1, w / 2 - 0.1, 1.13, d + 0.02, "Y");
  boxL(R, 0, d / 2, w, d, 0, 2.6);
}
/** Projection screen / whiteboard on a wall (local wall frame). */
export function screen(R: Room, w: number, h: number, y: number, kind: "screen" | "white" | "chalk" = "screen") {
  const b = R.b, f = R.flat;
  if (kind === "screen") { b.color("#2b2d2f"); b.box(f, -w / 2 - 0.1, y + h, 0, w / 2 + 0.1, y + h + 0.12, 0.14); b.glow([1.25, 1.25, 1.27], [1.1, 1.1, 1.15]); b.box(f, -w / 2, y, 0.06, w / 2, y + h, 0.065, "Z"); b.glow(null); b.color("#2b2d2f"); b.box(f, -w / 2, y - 0.03, 0.05, w / 2, y, 0.08); }
  else { b.color(kind === "white" ? "#b9bcc0" : "#6a4f36"); b.box(f, -w / 2 - 0.05, y - 0.05, 0, w / 2 + 0.05, y + h + 0.05, 0.03, "xXyYZ"); b.color(kind === "white" ? "#f4f5f3" : "#2f3d36"); b.box(f, -w / 2, y, 0.03, w / 2, y + h, 0.035, "Z"); b.color("#9a9da0"); b.box(f, -w / 2, y - 0.06, 0.03, w / 2, y - 0.03, 0.1, "YZ"); }
}
export function lectern(R: Room, color: Col) {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -0.32, 0, -0.25, 0.32, 1.02, 0.25, "xXzZ"); b.color(color, 0.85);
  R.b.at(0, 1.02, 0, 0, () => { b.box(f, -0.36, 0, -0.3, 0.36, 0.06, 0.3); });
  b.color("#b8924e"); b.box(f, -0.02, 1.08, 0.1, 0.02, 1.35, 0.13, "xXzZ");
  boxL(R, 0, 0, 0.72, 0.6, 0, 1.1);
}
/** Church pew facing +z, long axis x, with carved end panels. */
export function pew(R: Room, w: number, color: Col, kneeler = true) {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -w / 2, 0.42, -0.24, w / 2, 0.46, 0.2); b.box(f, -w / 2, 0.46, -0.26, w / 2, 1.0, -0.2, "xXYzZ");
  b.box(f, -w / 2, 0.85, -0.42, w / 2, 0.9, -0.24, "yY"); // book ledge on the back
  b.color(color, 0.85); for (const s of [-1, 1]) b.box(f, s * w / 2 - 0.04, 0, -0.3, s * w / 2 + 0.04, 1.05, 0.24, "xXYzZ");
  if (kneeler) { b.color("#6b2a24"); b.box(f, -w / 2 + 0.05, 0.08, -0.62, w / 2 - 0.05, 0.16, -0.48); }
  boxL(R, 0, -0.08, w + 0.08, 0.6, 0, 1.05);
  for (let i = 0, n = Math.max(1, Math.floor(w / 0.6)); i < n; i++) R.seat(-w / 2 + ((i + 0.5) * w) / n, 0.46, -0.02, "pew");
}
/** Pipe organ: case with display pipes in towers (local wall frame, centred, case depth d). */
export function organ(R: Room, w: number, h: number, wood: Col = "#5a3a22", pipe: Col = "#c9b98c", d = 1.4) {
  const b = R.b, f = R.flat;
  b.color(wood); b.box(f, -w / 2, 0, 0, w / 2, h * 0.32, d, "xXYZ");
  b.color(wood, 0.85); b.box(f, -w / 2, h * 0.32, 0, w / 2, h, 0.4, "xXZ");
  // console
  b.color(wood); b.box(f, -0.8, 0, d, 0.8, 1.1, d + 0.7, "xXYZ"); b.color("#f3f0e6"); b.box(f, -0.65, 0.8, d + 0.7, 0.65, 0.84, d + 0.95, "YZ"); b.color("#2a2622"); b.box(f, -0.65, 0.84, d + 0.72, 0.65, 0.86, d + 0.8, "Y");
  const towers = Math.max(3, Math.round(w / 1.6)), tw = w / towers;
  b.occ = false;
  for (let t = 0; t < towers; t++) {
    const cx = -w / 2 + (t + 0.5) * tw, centre = 1 - Math.abs(t - (towers - 1) / 2) / ((towers - 1) / 2 + 0.01), np = 5;
    b.color(wood); b.box(f, cx - tw / 2 + 0.05, h * 0.32, 0.4, cx + tw / 2 - 0.05, h * 0.34, 0.75, "yYZ");
    for (let i = 0; i < np; i++) {
      const px = cx - tw / 2 + 0.18 + (i * (tw - 0.36)) / (np - 1), ph = h * (0.42 + 0.4 * centre) * (1 - Math.abs(i - 2) * 0.07), r = 0.05 + 0.035 * (1 - Math.abs(i - 2) / 2) + centre * 0.02;
      b.color(pipe); b.cyl(f, px, h * 0.34 + 0.25, 0.58, r, ph - 0.25, 8); b.cyl(f, px, h * 0.34, 0.58, 0.012, 0.25, 4, { r1: r, top: false });
    }
  }
  b.occ = true;
  boxL(R, 0, (d + 0.95) / 2, w, d + 0.95, 0, h);
}
/** Framed picture on a wall (local wall frame), centred at (x,y), height h. Returns width. */
export function painting(R: Room, x: number, y: number, h: number, seed: number, o: { aspect?: number; kind?: string; frame?: Col; light?: boolean; mat?: boolean } = {}) {
  const lb = R.art(seed, o.aspect ?? 1.3, o.kind), w = h * lb.aspect, b = R.b, fw = Math.max(0.04, h * 0.06);
  const mt = o.mat ? h * 0.12 : 0;
  b.color(o.frame ?? "#9a7a42"); b.box(R.flat, x - w / 2 - fw - mt, y - h / 2 - fw - mt, 0, x + w / 2 + fw + mt, y + h / 2 + fw + mt, 0.045, "xXyYZ");
  if (mt) { b.color("#f2efe6"); b.box(R.flat, x - w / 2 - mt, y - h / 2 - mt, 0.045, x + w / 2 + mt, y + h / 2 + mt, 0.05, "Z"); }
  R.sign(lb, x, y, 0.052, h);
  if (o.light) R.lamp([x, y + h / 2 + 0.5, 0.6], "#fff0d8", 0.5, 3, { size: 0.3, shadow: false });
  return w + 2 * (fw + mt);
}
/** Plinth with a sculpture (abstract lathe form or a plaster bust). */
export function plinth(R: Room, w: number, h: number, kind: "bust" | "form" | "vase" = "form", color: Col = "#efece6", seed = 1) {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -w / 2, 0, -w / 2, w / 2, h, w / 2, "xXYzZ");
  R.b.at(0, h, 0, seed, () => sculpture(R, kind, seed));
  boxL(R, 0, 0, w, w, 0, h + 0.5);
}
export function sculpture(R: Room, kind: "bust" | "form" | "vase", seed = 1) {
  const b = R.b, f = R.flat;
  if (kind === "bust") {
    b.color("#ece6d8"); b.lathe(f, [[0.1, 0], [0.14, 0.04], [0.06, 0.1], [0.18, 0.16], [0.22, 0.3], [0.08, 0.36], [0.06, 0.42]], 12);
    b.at(0, 0.53, 0.01, 0, () => b.lathe(f, [[0.01, -0.13], [0.08, -0.11], [0.1, 0], [0.09, 0.08], [0.05, 0.13], [0.01, 0.14]], 12));
  } else if (kind === "vase") {
    b.color(seed % 2 ? "#3f5f6f" : "#8a4a2a"); b.lathe(f, [[0.06, 0], [0.16, 0.12], [0.2, 0.3], [0.1, 0.48], [0.08, 0.55], [0.11, 0.6]], 14);
  } else {
    b.color(["#7a6a55", "#3a3f44", "#b08d57", "#d7d2c8"][seed % 4]);
    b.lathe(f, [[0.02, 0], [0.12 + (seed % 3) * 0.05, 0.15], [0.07, 0.35], [0.18, 0.6], [0.04, 0.85], [0.01, 0.9]], 10, seed % 2 === 0);
  }
}
/** Upright piano against a wall (local wall frame). */
export function piano(R: Room, color: Col = "#1e1b19") {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -0.75, 0, 0, 0.75, 1.3, 0.6, "xXYZ"); b.box(f, -0.75, 0.68, 0.6, 0.75, 0.78, 0.75, "xXYZ");
  b.color("#f3f0e6"); b.box(f, -0.65, 0.72, 0.62, 0.65, 0.74, 0.74, "Y"); b.color("#1e1b19"); for (let i = 0; i < 36; i++) if (i % 7 !== 2 && i % 7 !== 6) b.box(f, -0.63 + i * 0.036, 0.74, 0.62, -0.61 + i * 0.036, 0.755, 0.69, "Y");
  b.color(color); b.box(f, -0.4, 0, 0.95, 0.4, 0.48, 1.25, "xXYzZ");
  boxL(R, 0, 0.62, 1.5, 1.25, 0, 1.3);
}
/**
 * Raked seating, local frame: stage/front at z = 0, rows rise toward +z, seats face −z.
 * `aisles` = x-ranges kept clear. Each row is a floor patch; seat runs are solid.
 */
export function tiers(R: Room, w: number, rows: number, o: { depth?: number; rise?: number; seat?: Col; riser?: Surf; aisles?: [number, number][]; tablet?: boolean; y0?: number; curve?: number } = {}) {
  const b = R.b, f = R.flat, d = o.depth ?? 0.95, rise = o.rise ?? 0.3, y0 = o.y0 ?? 0, aisles = o.aisles ?? [[-0.6, 0.6]];
  const rs = o.riser ?? { mat: "carpet", color: "#6f6a62" }, rm = R.mat(rs.mat);
  for (let i = 0; i < rows; i++) {
    const y = y0 + i * rise, z0 = i * d, z1 = (i + 1) * d;
    if (i > 0) { b.color(rs.color, 0.85); b.box(rm, -w / 2, y0, z0, w / 2, y, z1, "Y"); b.color(rs.color, 0.7); b.quad(rm, [-w / 2, y - rise, z0], [w / 2, y - rise, z0], [w / 2, y, z0], [-w / 2, y, z0]); floorL(R, -w / 2, z0, w / 2, z1, y); }
    // seat runs between aisles
    const edges: [number, number][] = []; let x = -w / 2 + 0.1;
    for (const a of aisles.slice().sort((p, q) => p[0] - q[0])) { if (a[0] - x > 0.5) edges.push([x, a[0]]); x = a[1]; }
    if (w / 2 - 0.1 - x > 0.5) edges.push([x, w / 2 - 0.1]);
    for (const [xa, xb] of edges) {
      const sz = z1 - 0.55;
      b.color(o.seat ?? "#7a2a24"); b.box(f, xa, y + 0.4, sz, xb, y + 0.47, sz + 0.48); b.box(f, xa, y + 0.47, sz + 0.42, xb, y + 0.95, sz + 0.5, "xXYzZ");
      b.color("#2b2622"); const n = Math.max(1, Math.round((xb - xa) / 0.55));
      for (let k = 0; k <= n; k++) { const ax = xa + ((xb - xa) * k) / n; b.box(f, ax - 0.025, y, sz + 0.05, ax + 0.025, y + 0.68, sz + 0.45, "xXYz"); }
      if (o.tablet) { b.color("#8a6a45"); b.box(f, xa, y + 0.72, sz - 0.33, xb, y + 0.75, sz - 0.05); }
      const p = b.world((xa + xb) / 2, 0, 0); void p;
      boxL(R, (xa + xb) / 2, sz + 0.25 - (o.tablet ? 0.15 : 0), xb - xa, o.tablet ? 0.8 : 0.5, y, y + 0.95);
      for (let k = 0; k < n; k++) R.seat(xa + ((xb - xa) * (k + 0.5)) / n, y + 0.47, sz + 0.24, "tier", -1);
    }
  }
  // back wall of the rake above the top row
  segL0(R, -w / 2, 0, -w / 2, rows * d); segL0(R, w / 2, 0, w / 2, rows * d);
}
function segL0(R: Room, xa: number, za: number, xb: number, zb: number) {
  const a = R.b.world(xa, 0, za), c = R.b.world(xb, 0, zb); R.space.seg(a[0], a[2], c[0], c[2], 0.12, a[1] - 1, a[1] + 6);
}
/** Stage platform (local frame: front edge at z = 0, stage extends toward −z), proscenium optional. */
export function stage(R: Room, w: number, d: number, h: number, floor: Surf, o: { curtain?: Col; arch?: number; wall?: Surf } = {}) {
  const b = R.b, f = R.flat;
  b.color(floor.color); b.box(R.mat(floor.mat), -w / 2, h - 0.04, -d, w / 2, h, 0, "Y");
  b.color("#2b2622"); b.box(f, -w / 2, 0, -0.02, w / 2, h - 0.04, 0, "Z"); b.box(f, -w / 2, 0, -d, -w / 2, h, 0, "x"); b.box(f, w / 2, 0, -d, w / 2, h, 0, "X");
  floorL(R, -w / 2, -d, w / 2, 0, h);
  boxL(R, 0, -d / 2, w, d, 0, Math.max(0.2, h - 0.5));
  if (o.curtain) {
    const ch = o.arch ?? 5, n = 28;
    b.color(o.curtain);
    for (const s of [-1, 1]) for (let i = 0; i < n / 2; i++) {
      const x0 = s * (w / 2 - (i * w * 0.18) / (n / 2)), x1 = s * (w / 2 - ((i + 1) * w * 0.18) / (n / 2)), zz = -d * 0.35 + (i % 2 ? 0.06 : 0);
      b.quad(f, s > 0 ? [x1, h, zz] : [x0, h, zz], s > 0 ? [x0, h, zz] : [x1, h, zz], s > 0 ? [x0, h + ch, zz] : [x1, h + ch, zz], s > 0 ? [x1, h + ch, zz] : [x0, h + ch, zz]);
    }
    b.color(o.curtain, 0.8); b.box(f, -w / 2, h + ch - 0.9, -d * 0.35 - 0.05, w / 2, h + ch, -d * 0.35, "Z");
  }
}
/** Pitched timber roof over a rectangle (ridge along z) with trusses; `hammer` adds arched braces + hammer posts. */
export function trussRoof(R: Room, x0: number, x1: number, z0: number, z1: number, y: number, rise: number, s: Surf, n: number, wood: Col, o: { hammer?: boolean; gables?: Surf | null; boards?: boolean } = {}) {
  const b = R.b, f = R.flat, xm = (x0 + x1) / 2, m = R.mat(s.mat), g = R.mat("grain");
  b.color(s.color);
  b.quad(m, [x0, y, z0], [xm, y + rise, z0], [xm, y + rise, z1], [x0, y, z1]);
  b.quad(m, [xm, y + rise, z0], [x1, y, z0], [x1, y, z1], [xm, y + rise, z1]);
  if (o.gables !== null) { const gs = o.gables ?? s; b.color(gs.color); const gm = R.mat(gs.mat); b.tri(gm, [x0, y, z0], [x1, y, z0], [xm, y + rise, z0]); b.tri(gm, [x1, y, z1], [x0, y, z1], [xm, y + rise, z1]); }
  b.color(wood); b.box(g, xm - 0.12, y + rise - 0.3, z0, xm + 0.12, y + rise - 0.02, z1, "yxX");
  for (const t of [0.33, 0.66]) { const yy = y + rise * t - 0.25; for (const sx of [x0, x1]) { const xx = sx + (xm - sx) * t; b.box(g, xx - 0.1, yy - 0.2, z0, xx + 0.1, yy, z1, "yxX"); } }
  for (let i = 0; i < n; i++) {
    const z = z0 + ((i + 0.5) * (z1 - z0)) / n, up: V3 = [0, 0, 1];
    b.beam(g, [x0, y - 0.1, z], [xm, y + rise - 0.1, z], 0.22, 0.3, up, "xXyY"); b.beam(g, [x1, y - 0.1, z], [xm, y + rise - 0.1, z], 0.22, 0.3, up, "xXyY");
    const cy = y + rise * 0.55; b.beam(g, [x0 + (xm - x0) * 0.55, cy, z], [x1 - (x1 - xm) * 0.55, cy, z], 0.2, 0.25, up, "xXyY");
    if (o.hammer) {
      const hx = (x1 - x0) * 0.16;
      for (const sx of [-1, 1]) {
        const wx = sx < 0 ? x0 : x1, hxx = wx - sx * hx;
        b.beam(g, [wx, y - 0.2, z], [hxx, y - 0.2, z], 0.22, 0.28, up, "xXyY"); // hammer beam
        b.beam(g, [hxx, y - 0.2, z], [hxx, y + rise * 0.3, z], 0.2, 0.2, up, "xXyY"); // hammer post
        const pts: V3[] = []; for (let k = 0; k <= 6; k++) { const a = (k / 6) * Math.PI / 2; pts.push([wx - sx * Math.sin(a) * hx * 0.95, y - 2.2 + (1 - Math.cos(a)) * 2.0, z]); }
        for (let k = 0; k < 6; k++) b.beam(g, pts[k], pts[k + 1], 0.16, 0.2, up, "xXyY");
        b.beam(g, [wx - sx * 0.1, y - 2.4, z], [wx - sx * 0.1, y - 0.2, z], 0.2, 0.24, up, "xXyY"); // wall post
      }
      const pts: V3[] = []; for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; pts.push([xm - Math.cos(a) * (xm - x0 - hx) * 0.98, y + rise * 0.3 + Math.sin(a) * rise * 0.25, z]); }
      for (let k = 0; k < 8; k++) b.beam(g, pts[k], pts[k + 1], 0.14, 0.18, up, "xXyY");
    }
  }
}
/** Coffered (or waffle) ceiling: grid of deep ribs under a flat ceiling at y. */
export function coffers(R: Room, x0: number, z0: number, x1: number, z1: number, y: number, cell: number, depth: number, s: Surf, rosette?: Col) {
  const b = R.b, m = R.mat(s.mat), nx = Math.max(1, Math.round((x1 - x0) / cell)), nz = Math.max(1, Math.round((z1 - z0) / cell)), w = 0.22;
  b.color(s.color, 0.95);
  for (let i = 0; i <= nx; i++) { const x = x0 + ((x1 - x0) * i) / nx; b.box(m, x - w / 2, y - depth, z0, x + w / 2, y, z1, "yxX"); }
  for (let j = 0; j <= nz; j++) { const z = z0 + ((z1 - z0) * j) / nz; b.box(m, x0, y - depth, z - w / 2, x1, y, z + w / 2, "yzZ"); }
  if (rosette) { b.color(rosette); for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) b.cbox(R.flat, x0 + ((x1 - x0) * (i + 0.5)) / nx, y - 0.03, z0 + ((z1 - z0) * (j + 0.5)) / nz, 0.22, 0.06, 0.22, "yxXzZ"); }
}
/** Pilaster on a wall (local wall frame). */
export function pilaster(R: Room, x: number, h: number, w: number, s: Surf, cap: Col) {
  const b = R.b; b.color(s.color); b.box(R.mat(s.mat), x - w / 2, 0.3, 0, x + w / 2, h - 0.35, 0.14, "xXZ");
  b.color(cap); b.box(R.flat, x - w / 2 - 0.06, 0, 0, x + w / 2 + 0.06, 0.3, 0.2, "xXYZ"); b.box(R.flat, x - w / 2 - 0.08, h - 0.35, 0, x + w / 2 + 0.08, h, 0.24, "xXyYZ");
  boxL(R, x, 0.12, w + 0.16, 0.24, 0, Math.min(h, 2.5));
}
/** Servery station: counter with sneeze guard, pans and a hanging name sign. Local frame, served from −z, diners on +z. */
export function station(R: Room, w: number, name: string, o: { body?: Col; top?: Col; ink?: string; bg?: string; seed?: number } = {}) {
  const b = R.b, f = R.flat;
  b.color(o.body ?? "#6b5440"); b.box(R.mat("grain"), -w / 2, 0, -0.4, w / 2, 0.9, 0.4, "xXzZ");
  b.color(o.top ?? "#c9c5bb"); b.box(f, -w / 2 - 0.03, 0.9, -0.43, w / 2 + 0.03, 0.95, 0.43);
  b.color("#b9bcc0"); b.box(f, -w / 2, 0.82, 0.43, w / 2, 0.85, 0.75, "yYZ");
  b.occ = false; b.color("#9a9da0"); b.box(f, -w / 2, 1.42, -0.15, w / 2, 1.45, 0.25); for (const s of [-1, 1]) b.box(f, s * (w / 2 - 0.03) - 0.02, 0.95, 0.03, s * (w / 2 - 0.03) + 0.02, 1.42, 0.07, "xXzZ");
  const food = ["#c8782a", "#6a9a3a", "#d9c070", "#a8402a", "#e6dcc0", "#7a4a2a", "#c9a23a", "#5a8a4a"]; let s = (o.seed ?? 1) * 13;
  const n = Math.max(1, Math.floor(w / 0.6));
  for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * (w / n); b.color("#d6d8da"); b.box(f, x - 0.26, 0.95, -0.25, x + 0.26, 0.97, 0.25, "Y"); b.color(food[(s++) % 8]); b.box(f, x - 0.23, 0.97, -0.21, x + 0.23, 0.99, 0.21, "Y"); }
  b.occ = true;
  const lb = R.label(name, { font: "sans", bold: true, px: 40, ink: o.ink ?? "#f4efe2", bg: o.bg ?? "#2c2a27", pad: 16 });
  b.color("#2b2622"); for (const sx of [-0.4, 0.4]) b.box(f, sx - 0.01, 2.5, -0.01, sx + 0.01, 3.2, 0.01, "xXzZ");
  R.sign(lb, 0, 2.45, 0.02, 0.32);
  boxL(R, 0, 0.16, w + 0.06, 1.2, 0, 1.45);
}
/**
 * Espresso bar: front counter (z −0.38…0.38) with register at the −x end, a lit pastry case (or, `ice`, an ice-cream
 * dipping cabinet) at the +x end; back counter (z −1.6…−1.0) with espresso machine, grinder, cup stacks, a syrup shelf
 * and the menu board on the wall behind; baristas in the aisle between (kit/life.ts stand).
 */
export function cafeCounter(R: Room, w: number, name: string, menu: string[], o: { body?: Col; top?: Col; ice?: boolean; staff?: boolean } = {}) {
  const b = R.b, f = R.flat, body = o.body ?? "#4a3a2c";
  b.color(body); b.box(R.mat("slats"), -w / 2, 0, -0.35, w / 2, 1.05, 0.35, "xXzZ");
  b.color(o.top ?? "#d9d4c8"); b.box(f, -w / 2 - 0.03, 1.05, -0.38, w / 2 + 0.03, 1.1, 0.38);
  // register + card reader + tip jar at the −x end
  const rx = -w / 2 + 0.75;
  b.color("#2b2d2f"); b.box(f, rx - 0.2, 1.1, -0.2, rx + 0.2, 1.2, 0.1, "xXYzZ"); b.at(rx, 1.2, -0.05, 0, () => { b.box(f, -0.02, 0, -0.02, 0.02, 0.12, 0.02, "xXzZ"); b.box(f, -0.17, 0.12, -0.05, 0.17, 0.36, 0.02, "xXYzZ"); b.glow([0.5, 0.7, 1.0]); b.box(f, -0.15, 0.14, 0.021, 0.15, 0.34, 0.024, "Z"); b.glow(null); });
  b.color("#dfe6e8"); b.cyl(f, rx + 0.35, 1.1, 0.2, 0.06, 0.16, 8, { top: false }); b.color("#7a9a5a"); b.box(f, rx + 0.31, 1.12, 0.17, rx + 0.39, 1.18, 0.23);
  // the case: pastries, or tubs of ice cream under a curved glass front
  const cw = o.ice ? Math.min(w - 1.6, 3.2) : Math.min(1.5, w * 0.35), cx0 = w / 2 - 0.1 - cw;
  if (o.ice) {
    const cols = ["#f4ecd8", "#5a3a22", "#e8a0b0", "#a8d8a0", "#e8c860", "#7a3a5a", "#c8823a", "#f4f2ec", "#b5332e"];
    for (let i = 0; i < Math.floor(cw / 0.3); i++) for (const z of [-0.18, 0.12]) { const x = cx0 + 0.18 + i * 0.3; b.color("#d6d8da"); b.box(f, x - 0.13, 1.1, z - 0.12, x + 0.13, 1.12, z + 0.12, "Y"); b.color(cols[(i * 2 + (z > 0 ? 1 : 0)) % cols.length]); b.box(f, x - 0.11, 1.12, z - 0.1, x + 0.11, 1.16, z + 0.1, "xXYzZ"); }
    b.occ = false; b.color("#dfe6e8"); b.quad(R.mat("glass"), [cx0, 1.1, 0.38], [cx0 + cw, 1.1, 0.38], [cx0 + cw, 1.45, 0.08], [cx0, 1.45, 0.08], undefined, 99); b.box(R.mat("glass"), cx0, 1.43, -0.3, cx0 + cw, 1.45, 0.08, "Y"); b.occ = true;
    b.glow([1.4, 1.4, 1.35]); b.box(f, cx0 + 0.05, 1.42, -0.28, cx0 + cw - 0.05, 1.43, 0.05, "y"); b.glow(null);
    b.color("#c8823a"); for (let i = 0; i < 5; i++) b.at(rx + 0.65 + i * 0.12, 1.1, 0.15, 0, () => b.lathe(f, [[0.0, 0], [0.035, 0.14], [0.0, 0.14]], 6, false)); // cones
  } else {
    b.occ = false; b.color("#dfe6e8"); b.box(R.mat("glass"), cx0, 1.1, -0.3, cx0 + cw, 1.52, 0.33, "xXYzZ"); b.occ = true;
    b.glow([1.5, 1.4, 1.2], [1.8, 1.6, 1.3]); b.box(f, cx0 + 0.04, 1.5, -0.26, cx0 + cw - 0.04, 1.51, 0.29, "y"); b.glow(null);
    const pc = ["#c8823a", "#a86a2a", "#e0b060", "#7a3a2a", "#efe3c0", "#d98aa0"];
    for (const [y, z] of [[1.12, 0.12], [1.3, -0.08]] as [number, number][]) { b.color("#9a9da0"); b.box(f, cx0 + 0.04, y - 0.01, z - 0.2, cx0 + cw - 0.04, y, z + 0.14, "Y"); for (let i = 0; i < Math.floor((cw - 0.1) / 0.17); i++) { b.color(pc[(i + (y > 1.2 ? 3 : 0)) % pc.length]); b.cbox(f, cx0 + 0.13 + i * 0.17, y + 0.035, z - 0.03, 0.12, 0.07, 0.1); } }
  }
  // back counter: espresso machine, grinder, cups; shelf of syrups + cups on the wall
  b.color(body); b.box(f, -w / 2, 0, -1.6, w / 2, 0.92, -1.0, "xXYZ"); b.color("#d9d4c8"); b.box(f, -w / 2, 0.92, -1.62, w / 2, 0.95, -0.98, "Y");
  const ex = -w / 2 + 0.55, ew = Math.min(1.0, w * 0.25);
  b.color("#c9ccd0"); b.box(f, ex - ew / 2 + 0.3, 0.95, -1.5, ex + ew / 2 + 0.3, 1.42, -1.08, "xXYZ"); b.color("#8a1f1f"); b.box(f, ex - ew / 2 + 0.3, 1.18, -1.079, ex + ew / 2 + 0.3, 1.3, -1.075, "Z");
  b.color("#2b2d2f"); for (const gx of [-0.2, 0.2]) { b.box(f, ex + 0.3 + gx - 0.05, 1.08, -1.07, ex + 0.3 + gx + 0.05, 1.13, -0.95, "xXyYZ"); b.box(f, ex + 0.3 + gx - 0.01, 1.1, -0.95, ex + 0.3 + gx + 0.01, 1.12, -0.82); }
  b.color("#f4f2ec"); for (let i = 0; i < 6; i++) b.cyl(f, ex + 0.3 - ew / 2 + 0.1 + i * (ew - 0.2) / 5, 1.42, -1.3, 0.04, 0.06, 7);
  b.color("#2b2622"); b.cyl(f, ex + ew / 2 + 0.6, 0.95, -1.3, 0.08, 0.32, 8); b.color("#3a2416"); b.at(ex + ew / 2 + 0.6, 1.27, -1.3, 0, () => b.lathe(f, [[0.04, 0], [0.12, 0.18], [0.11, 0.2]], 8, true));
  b.color("#efece4"); for (let i = 0; i < 4; i++) b.cyl(f, w / 2 - 0.3 - i * 0.16, 0.95, -1.3, 0.045, 0.28, 8, { top: true });
  b.color("#7a5a3c"); b.box(f, -w / 2 + 0.1, 1.5, -1.6, w / 2 - 0.1, 1.53, -1.42, "yYZ");
  const syr = ["#b5332e", "#e8a030", "#6a3a2a", "#3f7d3a", "#d9c070", "#7a2a6a", "#c8823a", "#efe3c0"];
  for (let i = 0; i < Math.floor((w - 0.3) / 0.11); i++) { b.color(syr[i % syr.length]); b.cyl(f, -w / 2 + 0.2 + i * 0.11, 1.53, -1.51, 0.03, 0.26, 6, { top: true }); }
  boxL(R, 0, 0, w + 0.06, 0.76, 0, 1.1);
  boxL(R, 0, -1.3, w, 0.6, 0, 0.95);
  // menu boards on the wall behind
  const lb = R.label([[name, 1.2], ...menu], { font: "sans", px: 34, ink: "#f4efe2", bg: "#22211f", gap: 0.45 });
  const mh = Math.min(1.1, (w * 0.62) / lb.aspect); R.sign(lb, w > 4 ? -w * 0.12 : 0, 2.3, -1.58, mh);
  if (w > 4) { const lb2 = R.label([["Today", 1.1], o.ice ? "Flavour of the day" : "Seasonal latte", o.ice ? "Sundaes · Shakes" : "Soup of the day", "Fresh-baked pastries"], { font: "sans", px: 30, ink: "#f4efe2", bg: "#2f3a30", gap: 0.4 }); R.sign(lb2, w * 0.33, 2.3, -1.58, Math.min(0.8, mh)); }
  R.lamp([0, 2.3, -0.4], "#ffd9a0", 1.0, 5, { shadow: false });
  if (o.staff !== false) { stand(R, rx, -0.69, "staff", "cafe", "#3a2a1e"); if (w >= 3.6) R.b.at(ex + 0.3, 0, -0.69, Math.PI, () => stand(R, 0, 0, "staff", "cafe", "#3a2a1e")); }
}
/** Round café table with two or three chairs. */
export function cafeTable(R: Room, color: Col, chairCol: Col, n = 2, seed = 1) {
  const b = R.b, f = R.flat;
  b.color("#2b2622"); b.cyl(f, 0, 0, 0, 0.04, 0.72, 6, { top: false }); b.cyl(f, 0, 0, 0, 0.22, 0.03, 10);
  b.color(color); b.cyl(f, 0, 0.72, 0, 0.38, 0.03, 16); R.surface(-0.27, -0.27, 0.27, 0.27, 0.75);
  circL(R, 0, 0, n > 0 ? 0.92 : 0.4, 0, 0.75); // the chairs ring the table: one solid set (no wedging between table and chair)
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + seed; R.b.at(Math.sin(a) * 0.68, 0, Math.cos(a) * 0.68, a + Math.PI, () => chair(R, chairCol, chairCol)); }
}
/** Display case (vitrine) on a base. */
export function vitrine(R: Room, w: number, d: number, seed = 1) {
  const b = R.b, f = R.flat;
  b.color("#efece6"); b.box(f, -w / 2, 0, -d / 2, w / 2, 0.85, d / 2, "xXYzZ");
  b.occ = false; b.color("#4a3a2c"); b.at(0, 0.85, 0, 0, () => sculpture(R, seed % 2 ? "vase" : "form", seed));
  b.color("#dfe6e8"); b.box(R.mat("glass"), -w / 2, 0.85, -d / 2, w / 2, 1.75, d / 2, "xXYzZ"); b.occ = true;
  boxL(R, 0, 0, w, d, 0, 1.75);
}
/** Retail shelving unit (gondola) with merchandise blocks, long axis x. */
export function gondola(R: Room, len: number, seed = 1, color: Col = "#d9d6cf") {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -len / 2, 0, -0.05, len / 2, 1.6, 0.05, "xXYzZ");
  const cols = ["#b5332e", "#1f4e8c", "#e6dcc0", "#3f7d5a", "#2b2b2b", "#d9b12a", "#7a2e26"]; let s = seed * 31;
  for (const sd of [-1, 1]) for (let j = 0; j < 4; j++) {
    const y = 0.15 + j * 0.38; b.color(color); b.box(f, -len / 2, y, sd < 0 ? -0.45 : 0.05, len / 2, y + 0.03, sd < 0 ? -0.05 : 0.45, "yYzZ");
    for (let i = 0; i < Math.floor(len / 0.3); i++) { b.color(cols[(s++ * 5 + i + j * 3) % 7]); const x = -len / 2 + 0.05 + i * 0.3; b.box(f, x, y + 0.03, sd < 0 ? -0.4 : 0.1, x + 0.24, y + 0.03 + 0.18 + ((s * 3) % 5) * 0.03, sd < 0 ? -0.1 : 0.4, sd < 0 ? "xXYz" : "xXYZ"); }
  }
  boxL(R, 0, 0, len, 0.95, 0, 1.6);
}
/** Elevator doors (local wall frame). */
export function elevator(R: Room, x: number, metal: Col = "#a9acaf") {
  const b = R.b, f = R.flat;
  b.color("#6f7275"); b.box(f, x - 0.75, 0, 0, x + 0.75, 2.3, 0.05, "xXYZ");
  b.color(metal); b.box(f, x - 0.55, 0, 0.05, x - 0.005, 2.15, 0.06, "Z"); b.box(f, x + 0.005, 0, 0.05, x + 0.55, 2.15, 0.06, "Z");
  b.color("#2b2d2f"); b.box(f, x + 0.85, 1.05, 0, x + 0.95, 1.3, 0.04, "xXyYZ"); b.glow([1.6, 1.2, 0.6]); b.box(f, x + 0.88, 1.2, 0.04, x + 0.92, 1.24, 0.045, "Z"); b.glow(null);
}
/** Trophy / display shelf case flush with a wall. */
export function wallCase(R: Room, w: number, h: number, wood: Col, seed = 1) {
  const b = R.b, f = R.flat;
  b.color(wood); b.box(f, -w / 2, 0, 0, w / 2, h, 0.45, "xXYZ"); b.color("#efe9dc"); b.box(f, -w / 2 + 0.06, 0.8, 0.4, w / 2 - 0.06, h - 0.1, 0.41, "Z");
  b.occ = false; for (let j = 0; j < 2; j++) for (let i = 0; i < Math.floor(w / 0.5); i++) b.at(-w / 2 + 0.3 + i * 0.5, 0.82 + j * ((h - 0.9) / 2), 0.22, 0, () => { b.color(["#c9a35a", "#b9bcc0", "#8a4a2a"][(i + j + seed) % 3]); b.cyl(f, 0, 0, 0, 0.06, 0.25 + ((i * 7 + seed) % 3) * 0.08, 8); });
  b.color("#dfe6e8"); b.box(R.mat("glass"), -w / 2 + 0.05, 0.8, 0.44, w / 2 - 0.05, h - 0.08, 0.45, "Z"); b.occ = true;
  boxL(R, 0, 0.22, w, 0.45, 0, h);
}
/** Ceiling light kinds re-exported for room programmes. */
export { pendant };
export const GLOW = WHITE_GLOW;
