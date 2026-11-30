/**
 * Cornell's standard room furniture at its published sizes (client/src/dorm/rooms.ts FURN) and a small wall-slot
 * placer that arranges it the way each hall's rooms really are (beds along the side walls, desks under the window or
 * at the foot of the beds, armoires / built-in closets and bureaus on what wall is left, a heater under each window).
 * Shared by the player's room (dorm.ts) and the residential floors (hallfloor.ts: the open bedroom of a cluster / suite).
 * Pieces are drawn in a wall frame: u along the wall (local x), v out from the wall (local z, 0 … depth), y up.
 */
import type { Room } from "../kit/room";
import { boxL, segL, chair, deskLamp, poly, SKY_DAY, SKY_NIGHT, WARM, type Col } from "../kit/parts";
import { radiator } from "../kit/furniture";
import { FURN, type RoomSpec, type DoorStyle } from "../../dorm/rooms";

export type Wall = "n" | "s" | "w" | "e";
export interface Box2 { x0: number; x1: number; z0: number; z1: number }
export interface Placed extends Box2 { y1: number; what: string; wall: Wall }
const hit = (a: Box2, b: Box2, e = 0.005) => a.x0 < b.x1 - e && a.x1 > b.x0 + e && a.z0 < b.z1 - e && a.z1 > b.z0 + e;

// ───────────────────────── pieces (wall frame: back at v = 0, facing +v) ─────────────────────────
/**
 * Extra-long twin on a frame, long axis along u; head at +u (head = 1) or −u (−1). top = mattress top height.
 * ladder: Cornell's oak bunkable frame as photographed (two square posts and three rails at each end, metal side rails
 * and deck); mattress: a bare mattress of that colour (vinyl / move-in protector), no bedding.
 */
export function dormBed(R: Room, wood: Col, cover: Col, top: number, head: 1 | -1, drawers = false, frame: Col = "#4a4f55", o: { ladder?: boolean; mattress?: Col } = {}) {
  const b = R.b, f = R.flat, L = FURN.bedL, W = FURN.bedW, deck = top - 0.2, metal = frame;
  b.color(wood);
  if (o.ladder) {
    for (const s of [-1, 1] as const) {
      const hh = s === head ? top + 0.14 : top + 0.05, x0 = s * L / 2 - (s > 0 ? 0.05 : 0), x1 = x0 + 0.05;
      b.color(wood); for (const v of [0.0, W - 0.05]) b.box(f, x0, 0, v, x1, hh, v + 0.05, "xXyYzZ");
      b.color(wood, 0.92); for (const y of [0.16, 0.42, deck - 0.07, ...(s === head ? [top + 0.04] : [])]) b.box(f, x0 + 0.01, y, 0.05, x1 - 0.01, y + 0.065, W - 0.05, "xXyY");
    }
  } else {
    // head- and footboards (wood panels on the Cornell frames)
    for (const s of [-1, 1] as const) { const hh = s === head ? top + 0.38 : top + 0.08; b.box(f, s * L / 2 - (s > 0 ? 0.04 : 0), 0, 0.02, s * L / 2 + (s > 0 ? 0 : 0.04), hh, W - 0.02, "xXyYzZ"); }
  }
  // side rails, deck
  b.color(metal); for (const v of [0.03, W - 0.05]) b.box(f, -L / 2 + 0.04, deck - 0.1, v, L / 2 - 0.04, deck, v + 0.02, "yYzZ");
  b.color(o.ladder ? metal : wood, 0.8); b.box(f, -L / 2 + 0.05, deck - 0.03, 0.04, L / 2 - 0.05, deck, W - 0.04, "yY");
  if (drawers) { b.color(wood, 0.95); b.box(f, -L / 2 + 0.06, 0.04, W - 0.06, L / 2 - 0.06, deck - 0.06, W - 0.04, "Z"); b.color("#2b2d2f"); for (const u of [-0.5, 0.5]) b.cbox(f, u, (deck - 0.02) / 2, W - 0.035, 0.18, 0.025, 0.02); }
  if (o.mattress) {
    b.color(o.mattress); b.box(f, -L / 2 + 0.06, deck, 0.03, L / 2 - 0.06, top - 0.012, W - 0.03, "xXYzZ");
    b.color(o.mattress, 0.9); b.box(f, -L / 2 + 0.07, top - 0.012, 0.04, L / 2 - 0.07, top, W - 0.04, "Y"); // the quilted top, a shade darker at the piping
  } else {
    b.color(cover); b.box(f, -L / 2 + 0.05, deck, 0.02, L / 2 - 0.05, top, W - 0.02, "xXYzZ");
    b.color("#f3f0e8"); b.box(f, head * (L / 2 - 0.42), top, 0.12, head * (L / 2 - 0.08), top + 0.11, W - 0.12);
  }
  boxL(R, 0, W / 2, L, W, 0, top + 0.15);
  R.seat(0, top, W * 0.6, "bench");
}
/** Cornell's oak hutch on a desk: an open bookshelf (sides, top, one shelf, back) on the back of the desk top. */
export function hutch(R: Room, wood: Col, w: number, y0: number, v0 = 0, h = 0.76, d = 0.3) {
  const b = R.b, f = R.flat;
  b.color(wood); for (const s of [-1, 1]) b.box(f, s > 0 ? w / 2 - 0.02 : -w / 2, y0, v0, s > 0 ? w / 2 : -w / 2 + 0.02, y0 + h, v0 + d, "xXYZ");
  b.box(f, -w / 2, y0 + h - 0.025, v0, w / 2, y0 + h, v0 + d, "yYZ");
  b.color(wood, 0.9); b.box(f, -w / 2 + 0.02, y0 + h * 0.48, v0 + 0.01, w / 2 - 0.02, y0 + h * 0.48 + 0.02, v0 + d - 0.01, "yYZ");
  b.color(wood, 0.78); b.box(f, -w / 2 + 0.02, y0, v0, w / 2 - 0.02, y0 + h - 0.025, v0 + 0.012, "Z");
}
/**
 * Cornell's oak sled-base desk chair (photographed in Mews): each side frame is a floor runner with a raked front leg
 * and back post rising from it; upholstered seat and back panel. Local frame as chair(): front +z, back −z.
 */
export function sledChair(R: Room, wood: Col, seat: Col) {
  const b = R.b, f = R.flat;
  b.color(wood);
  for (const sx of [-1, 1]) {
    const x = sx * 0.225;
    b.beam(f, [x, 0.02, -0.3], [x, 0.02, 0.27], 0.04, 0.035, [0, 1, 0], "xXyY");        // runner
    b.beam(f, [x, 0.02, 0.25], [x, 0.43, 0.15], 0.04, 0.04, [0, 0, 1], "xXyY");          // front leg, raked
    b.beam(f, [x, 0.02, -0.28], [x, 0.86, -0.2], 0.04, 0.04, [0, 0, 1], "xXyY");         // back post
    b.box(f, x - 0.02, 0.38, -0.22, x + 0.02, 0.43, 0.2, "xXyYzZ");                       // seat rail
  }
  b.color(wood, 0.9); b.box(f, -0.225, 0.08, -0.29, 0.225, 0.11, -0.26, "yYzZ"); b.box(f, -0.225, 0.07, 0.2, 0.225, 0.1, 0.23, "yYzZ");
  b.color(seat); b.box(f, -0.205, 0.43, -0.2, 0.205, 0.49, 0.21, "xXYzZ");
  b.beam(f, [0, 0.52, -0.215], [0, 0.84, -0.19], 0.4, 0.05, [0, 0, 1], "xXyYzZ");
  boxL(R, 0, 0, 0.5, 0.6, 0, 0.9);
  R.seat(0, 0.49, 0, "chair");
}
/** Cornell desk (45" × 24" × 30") with its chair pulled in front, optional desk lamp and hutch. Back edge on the wall. */
export function dormDesk(R: Room, wood: Col, o: { lamp?: boolean; chair?: Col; v0?: number; hutch?: boolean; sled?: Col } = {}) {
  const b = R.b, f = R.flat, w = FURN.deskW, d = FURN.deskD, h = 0.76, v0 = o.v0 ?? 0;
  b.color(wood); b.box(f, -w / 2, h - 0.035, v0, w / 2, h, v0 + d);
  b.color(wood, 0.85); for (const s of [-1, 1]) b.box(f, s * w / 2 - (s > 0 ? 0.03 : 0), 0, v0 + 0.02, s * w / 2 + (s > 0 ? 0 : 0.03), h - 0.035, v0 + d - 0.02, "xXzZ");
  // a drawer pedestal on the right, pencil drawer
  b.color(wood, 0.92); b.box(f, w / 2 - 0.42, 0.02, v0 + 0.04, w / 2 - 0.03, h - 0.035, v0 + d - 0.03, "xXZ");
  b.color("#2b2d2f"); for (const y of [0.18, 0.42, 0.62]) b.cbox(f, w / 2 - 0.225, y, v0 + d - 0.025, 0.12, 0.02, 0.015);
  boxL(R, 0, v0 + d / 2, w, d, 0, h);
  if (o.hutch) { hutch(R, wood, w, h, v0); R.surface(-w / 2, v0 + 0.3, w / 2, v0 + d, h); }
  else R.surface(-w / 2, v0, w / 2, v0 + d, h);
  if (o.lamp) deskLamp(R, -w / 2 + 0.2, h, v0 + (o.hutch ? 0.42 : 0.15), 0.35, "#3a3d40");
  // the sled chair stands tucked in at the desk as in the Mews photos (its runners reach under the desk top)
  if (o.sled) { R.b.at(-0.15, 0, v0 + d + 0.15, Math.PI, () => sledChair(R, wood, o.sled!)); boxL(R, -0.15, v0 + d + 0.2, 0.58, 0.5, 0, 0.95); }
  else { R.b.at(-0.15, 0, v0 + d + 0.28, Math.PI, () => chair(R, "#3a3c3e", o.chair ?? "#55606a")); boxL(R, -0.15, v0 + d + 0.25, 0.58, 0.6, 0, 0.95); } // the chair and the gap behind it are one solid: no wedging between chair and desk
}
/** Three-drawer bureau (36" × 20" × 30"); a mirror above it on the wall when asked. */
export function dresser(R: Room, wood: Col, mirror = false, wallTop = 2.4) {
  const b = R.b, f = R.flat, w = FURN.dresserW, d = FURN.dresserD, h = 0.76;
  b.color(wood); b.box(f, -w / 2, 0.03, 0, w / 2, h, d, "xXYZ");
  b.color(wood, 0.88); for (let i = 0; i < 3; i++) { const y0 = 0.06 + i * 0.235; b.box(f, -w / 2 + 0.03, y0, d, w / 2 - 0.03, y0 + 0.21, d + 0.012, "xXyYZ"); }
  b.color("#2b2d2f"); for (let i = 0; i < 3; i++) for (const u of [-0.24, 0.24]) b.cbox(f, u, 0.165 + i * 0.235, d + 0.02, 0.1, 0.02, 0.015);
  boxL(R, 0, d / 2, w, d, 0, h);
  R.surface(-w / 2, 0, w / 2, d, h);
  if (mirror) { b.occ = false; b.color("#8a8f94"); b.box(f, -0.36, h + 0.28, 0, 0.36, Math.min(wallTop, h + 1.1), 0.02, "xXyYZ"); b.color("#c9d3da"); b.box(R.mat("polish"), -0.33, h + 0.31, 0.02, 0.33, Math.min(wallTop, h + 1.1) - 0.03, 0.025, "Z"); b.occ = true; }
}
/** Free-standing armoire (36" × 24" × 78"). */
export function armoire(R: Room, wood: Col) {
  const b = R.b, f = R.flat, w = FURN.wardW, d = FURN.wardD, h = FURN.wardH;
  b.color(wood); b.box(f, -w / 2, 0.04, 0, w / 2, h, d, "xXYZ"); b.color(wood, 0.82); b.box(f, -w / 2, 0, 0.03, w / 2, 0.06, d - 0.03, "xXzZ");
  b.color(wood, 0.9); for (const s of [-1, 1]) b.box(f, s > 0 ? 0.005 : -w / 2 + 0.03, 0.12, d, s > 0 ? w / 2 - 0.03 : -0.005, h - 0.06, d + 0.012, "xXyYZ");
  b.color("#2b2d2f"); for (const s of [-1, 1]) b.cbox(f, s * 0.05, 1.05, d + 0.022, 0.02, 0.16, 0.02);
  boxL(R, 0, d / 2, w, d, 0, h);
}
/** Built-in closet: two doors in a frame, a soffit up to the ceiling in the wall colour. */
export function closet(R: Room, wood: Col, wall: Col, ceil: number) {
  const b = R.b, f = R.flat, w = FURN.closetW, d = FURN.closetD, h = Math.min(FURN.closetH, ceil - 0.15);
  b.color(wall); b.box(R.flat, -w / 2 - 0.04, 0, 0, w / 2 + 0.04, ceil, d, "xXZ");
  b.color("#efece4"); b.box(f, -w / 2, 0, d, w / 2, h + 0.04, d + 0.012, "Z");
  b.color(wood); for (const s of [-1, 1]) b.box(f, s > 0 ? 0.01 : -w / 2 + 0.035, 0.03, d + 0.012, s > 0 ? w / 2 - 0.035 : -0.01, h, d + 0.03, "xXyYZ");
  b.color("#b8b4aa"); for (const s of [-1, 1]) b.cbox(f, s * 0.06, 1.0, d + 0.04, 0.02, 0.14, 0.02);
  boxL(R, 0, d / 2, w + 0.08, d, 0, ceil);
}
export function nightstand(R: Room, wood: Col) {
  const b = R.b, f = R.flat; b.color(wood); b.box(f, -0.22, 0.03, 0, 0.22, 0.6, 0.42, "xXYZ"); b.color(wood, 0.85); b.box(f, -0.19, 0.38, 0.42, 0.19, 0.56, 0.432, "xXyYZ");
  boxL(R, 0, 0.21, 0.44, 0.42, 0, 0.6); R.surface(-0.22, 0, 0.22, 0.42, 0.6);
}
/** A heater under a window: steam radiator, perimeter fin-tube convector, fan-coil cabinet, or a through-wall unit. */
export function heater(R: Room, kind: RoomSpec["heat"], len: number) {
  const b = R.b, f = R.flat;
  if (kind === "none") return;
  if (kind === "radiator") { radiator(R, len, "#d6cfbd", 0.62); return; }
  const H = kind === "convector" ? 0.42 : kind === "fancoil" ? 0.62 : 0.46, D = kind === "convector" ? 0.16 : kind === "fancoil" ? 0.24 : 0.3;
  b.color(kind === "unit" ? "#dedcd4" : "#e9e7e0"); b.box(f, -len / 2, 0.02, 0, len / 2, H, D, "xXYZ");
  b.color("#9a9a94"); for (let i = 0; i < Math.floor(len / 0.05) - 1; i++) { const u = -len / 2 + 0.05 + i * 0.05; b.box(f, u, H - 0.16, D, u + 0.02, H - 0.04, D + 0.004, "Z"); }
  if (kind === "unit") { b.color("#5a5d60"); b.cbox(f, len / 2 - 0.14, H - 0.08, D + 0.005, 0.12, 0.05, 0.01, "Z"); }
  boxL(R, 0, D / 2, len, D, 0, H);
}
export const HEAT_D: Record<RoomSpec["heat"], number> = { radiator: 0.26, convector: 0.16, fancoil: 0.24, unit: 0.3, none: 0 };
export const HEAT_H: Record<RoomSpec["heat"], number> = { radiator: 0.62, convector: 0.42, fancoil: 0.62, unit: 0.46, none: 0 };
/** A plain timber mantel over a closed-up fireplace (Risley). */
export function mantel(R: Room, wood: Col) {
  const b = R.b, f = R.flat; b.color("#c9bfa8"); b.box(R.mat("limestone"), -0.7, 0, 0, -0.45, 1.15, 0.22, "xXYZ"); b.box(R.mat("limestone"), 0.45, 0, 0, 0.7, 1.15, 0.22, "xXYZ"); b.box(R.mat("limestone"), -0.45, 0.85, 0, 0.45, 1.15, 0.22, "yYZ");
  b.color("#3a3430"); b.box(f, -0.45, 0, 0.01, 0.45, 0.85, 0.02, "Z"); b.color(wood); b.box(f, -0.82, 1.15, 0, 0.82, 1.21, 0.3);
  boxL(R, 0, 0.15, 1.64, 0.3, 0, 1.21); R.surface(-0.82, 0, 0.82, 0.3, 1.21);
}

// ───────────────────────── pieces from player photos (docs/DORMS.md "From player photos") ─────────────────────────
const circle = (r: number, n = 20): [number, number][] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * r, Math.sin((i / n) * Math.PI * 2) * r] as [number, number]);
const ring = (R: Room, x: number, y: number, r: number, z0: number, z1: number, n = 16) => { for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2; R.b.beam(R.flat, [x + Math.cos(a) * r, y + Math.sin(a) * r, (z0 + z1) / 2], [x + Math.cos(a1) * r, y + Math.sin(a1) * r, (z0 + z1) / 2], 0.012, z1 - z0, [0, 0, 1], "xXyY"); } };
/** MicroFridge: black mini-fridge (freezer door above) with a microwave on top. Back on the wall. */
export function microFridge(R: Room) {
  const b = R.b, f = R.flat;
  b.color("#1d1e20"); b.box(f, -0.24, 0.02, 0, 0.24, 0.84, 0.5, "xXYZ"); b.color("#2a2c2f"); b.box(f, -0.235, 0.62, 0.5, 0.235, 0.625, 0.505, "Z");
  b.color("#8a8d90"); b.box(f, 0.19, 0.3, 0.5, 0.205, 0.56, 0.52, "xXZ"); b.box(f, 0.19, 0.66, 0.5, 0.205, 0.78, 0.52, "xXZ");
  b.color("#202124"); b.box(f, -0.24, 0.84, 0.02, 0.24, 1.12, 0.4, "xXYZ"); b.color("#0f1012"); b.box(f, -0.215, 0.87, 0.4, 0.1, 1.09, 0.405, "Z");
  b.color("#3a3d40"); b.box(f, 0.12, 0.87, 0.4, 0.22, 1.09, 0.405, "Z");
  boxL(R, 0, 0.25, 0.48, 0.5, 0, 1.12);
}
/** An open-top bin (wastebasket, recycling) of footprint w × d, height h, centred at the local origin. */
export function bin(R: Room, w: number, d: number, h: number, color: Col) {
  const b = R.b, f = R.flat, t = 0.012;
  b.color(color); b.box(f, -w / 2, 0, -d / 2, w / 2, h, -d / 2 + t, "xXyYzZ"); b.box(f, -w / 2, 0, d / 2 - t, w / 2, h, d / 2, "xXyYzZ");
  for (const s of [-1, 1]) b.box(f, s > 0 ? w / 2 - t : -w / 2, 0, -d / 2 + t, s > 0 ? w / 2 : -w / 2 + t, h, d / 2 - t, "xXY");
  b.color(color, 0.55); b.box(f, -w / 2 + t, 0, -d / 2 + t, w / 2 - t, 0.03, d / 2 - t, "Y");
  boxL(R, 0, 0, w, d, 0, h);
}
/** Closet recessed flush into the door wall: two oak-veneer doors in a painted frame (doors face +v). */
export function closetFlush(R: Room, wood: Col, frame: Col, w: number, h: number) {
  const b = R.b, f = R.flat;
  b.color(frame); b.box(f, -w / 2, 0, 0, w / 2, h + 0.05, 0.02, "Z");
  b.color(wood); for (const s of [-1, 1]) b.box(f, s > 0 ? 0.005 : -w / 2 + 0.05, 0.02, 0.02, s > 0 ? w / 2 - 0.05 : -0.005, h, 0.035, "xXyYZ");
  b.color("#b9bcbf"); for (const s of [-1, 1]) b.cbox(f, s * 0.05, 1.02, 0.045, 0.02, 0.14, 0.02);
}
/** Open-shelf wardrobe (McClintock photo): side panels, back, shelves on one side, a hanging rod and hooks on the other. */
export function openWardrobe(R: Room, wood: Col) {
  const b = R.b, f = R.flat, w = FURN.wardW, d = FURN.wardD, h = FURN.wardH;
  b.color(wood); for (const s of [-1, 1]) b.box(f, s > 0 ? w / 2 - 0.025 : -w / 2, 0, 0, s > 0 ? w / 2 : -w / 2 + 0.025, h, d, "xXYzZ");
  b.box(f, -w / 2, h - 0.025, 0, w / 2, h, d, "yYZ"); b.box(f, -w / 2 + 0.025, 0, 0.02, w / 2 - 0.025, 0.08, d, "YZ");
  b.color(wood, 0.8); b.box(f, -w / 2 + 0.025, 0.08, 0, w / 2 - 0.025, h - 0.025, 0.015, "Z");
  b.color(wood, 0.92); b.box(f, -0.012, 0.08, 0.015, 0.012, h - 0.025, d, "xXZ");
  for (const y of [0.45, 0.85, 1.25, 1.62]) b.box(f, -w / 2 + 0.025, y, 0.015, -0.012, y + 0.02, d - 0.01, "yYZ");
  b.color("#8a8d90"); b.beam(f, [0.012, 1.72, d / 2], [w / 2 - 0.025, 1.72, d / 2], 0.02, 0.02, [0, 1, 0], "yYzZ");
  b.color("#2b2d2f"); for (const x of [-0.36, -0.28, -0.2, -0.12]) b.cbox(f, x, 1.82, d - 0.01, 0.015, 0.06, 0.03);
  boxL(R, 0, d / 2, w, d, 0, h);
}
/** Round dome wall light (Mews: one on each long wall) with its bake light. Wall frame, centre height y. */
export function domeLamp(R: Room, y: number, k = 1.5) {
  const b = R.b, f = R.flat;
  b.occ = false; b.color("#e9e7e1"); b.at(0, y, 0, 0, () => poly(R, f, circle(0.175), 0.008)); ring(R, 0, y, 0.17, 0.0, 0.03);
  b.glow([WARM[0] * 0.85, WARM[1] * 0.85, WARM[2] * 0.85], WARM); b.at(0, y, 0, 0, () => poly(R, f, circle(0.152), 0.05)); ring(R, 0, y, 0.15, 0.025, 0.05); b.glow(null);
  b.occ = true;
  R.lamp([0, y, 0.35], "#ffe1b4", k, 7, { size: 0.4, day: 0.4 });
  R.halo(0, y, 0.06, [1, 0.82, 0.6], 0.7);
}
/** Bulkhead across a wall at the ceiling (it carries the heating / supply air over the windows), panel joints on its face. */
export function valance(R: Room, len: number, ceil: number, h: number, d: number, color: Col) {
  const b = R.b, f = R.flat;
  b.color(color); b.box(f, -len / 2, ceil - h, 0, len / 2, ceil, d, "yZ");
  b.color(color, 0.9); for (const u of [-len / 6, len / 6]) b.box(f, u - 0.004, ceil - h, d, u + 0.004, ceil, d + 0.003, "Z");
  b.color(color, 0.8); b.box(f, -len / 2 + 0.05, ceil - h - 0.002, d - 0.09, len / 2 - 0.05, ceil - h, d - 0.06, "y"); // the supply slot on its underside
}
/** Picture rail: a narrow moulding strip along a wall, top edge at y. */
export function pictureRail(R: Room, len: number, y: number, color: Col) {
  const b = R.b; b.occ = false; b.color(color); b.box(R.flat, -len / 2, y - 0.045, 0, len / 2, y, 0.022, "xXyYZ"); b.color(color, 0.8); b.box(R.flat, -len / 2, y - 0.012, 0.022, len / 2, y, 0.028, "yYZ"); b.occ = true;
}
export function thermostat(R: Room, y: number) {
  const b = R.b, f = R.flat; b.occ = false; b.color("#e6e3dc"); b.box(f, -0.05, y - 0.065, 0, 0.05, y + 0.065, 0.028, "xXyYZ"); b.color("#4a5054"); b.box(f, -0.03, y + 0.005, 0.028, 0.03, y + 0.04, 0.03, "Z"); b.occ = true;
}
/** In a window's wall frame (pane behind the wall plane, centred): a low transom bar and a roller / pleated shade down `down` of the height. */
export function windowDress(R: Room, w: number, h: number, sill: number, o: { frame?: Col; transom?: number; shade?: { color: Col; down: number; pleated?: boolean } }) {
  const b = R.b, f = R.flat, top = sill + h;
  if (o.transom) { b.color(o.frame ?? "#5b5f63"); b.box(f, -w / 2, sill + o.transom - 0.025, -0.36, w / 2, sill + o.transom + 0.025, -0.3, "yYZ"); }
  if (o.shade) {
    const y0 = top - Math.max(0.12, o.shade.down * h); b.occ = false;
    b.color(o.shade.color); b.box(f, -w / 2 + 0.01, y0, -0.07, w / 2 - 0.01, top, -0.06, "Z");
    if (o.shade.pleated) { b.color(o.shade.color, 0.9); for (let y = y0 + 0.04; y < top - 0.02; y += 0.045) b.box(f, -w / 2 + 0.01, y, -0.06, w / 2 - 0.01, y + 0.006, -0.056, "Z"); }
    b.color(o.shade.color, 0.75); b.box(f, -w / 2 + 0.01, y0 - 0.025, -0.075, w / 2 - 0.01, y0, -0.05, "yYZ");
    b.color("#d8d4cc"); b.box(f, -w / 2, top - 0.07, -0.09, w / 2, top, -0.03, "yZ");
    b.occ = true;
  }
}
/**
 * A bedroom door as photographed in CKB, drawn in a door's wall frame (+z faces the viewer's side): light oak-veneer
 * leaf, painted frame, satin lever on the latch side; from the corridor also a peephole and the dark grey room plate
 * (number, braille dots, paper-insert slot) on the hinge half. Draws its own collider (the kit door it replaces is
 * parked out of sight).
 */
export function dormDoor(R: Room, S: DoorStyle, o: { plate?: string; outside: boolean; w?: number; h?: number }) {
  const b = R.b, f = R.flat, w = o.w ?? 0.95, h = o.h ?? 2.13, hg = o.outside ? S.hinge : -S.hinge, z = 0.045;
  b.color(S.frame); b.box(f, -w / 2 - 0.07, 0, -0.02, -w / 2, h + 0.07, z + 0.012, "xXYZ"); b.box(f, w / 2, 0, -0.02, w / 2 + 0.07, h + 0.07, z + 0.012, "xXYZ"); b.box(f, -w / 2, h, -0.02, w / 2, h + 0.07, z + 0.012, "yYZ");
  b.color(S.frame, 0.85); b.box(f, -w / 2 - 0.07, 0, z + 0.012, -w / 2 - 0.06, h + 0.07, z + 0.016, "Z"); b.box(f, w / 2 + 0.06, 0, z + 0.012, w / 2 + 0.07, h + 0.07, z + 0.016, "Z");
  b.color(S.wood); b.box(f, -w / 2 + 0.005, 0.01, z - 0.04, w / 2 - 0.005, h - 0.004, z, "Z");
  b.color(S.wood, 0.97); b.box(f, -w / 2 + 0.005, 0.01, z, w / 2 - 0.005, 0.012, z + 0.001, "Z");
  // lever: round rose on the latch side, the handle pointing toward the hinge
  const lx = -hg * (w / 2 - 0.09); b.color("#b5b8ba"); poly(R, f, circle(0.032, 14).map(([x, y]) => [x + lx, y + 1.0] as [number, number]), z + 0.008);
  b.color("#a9acae"); b.box(f, lx - 0.012, 0.988, z, lx + 0.012, 1.012, z + 0.06, "xXyYZ"); b.box(f, Math.min(lx, lx + hg * 0.13), 0.987, z + 0.05, Math.max(lx, lx + hg * 0.13), 1.013, z + 0.07, "xXyYZ");
  if (o.outside) {
    b.color("#b5b8ba"); poly(R, f, circle(0.022, 12).map(([x, y]) => [x + hg * 0.12, y + 1.56] as [number, number]), z + 0.006); b.color("#2b2d2f"); poly(R, f, circle(0.009, 8).map(([x, y]) => [x + hg * 0.12, y + 1.56] as [number, number]), z + 0.01);
    if (S.plate && o.plate) {
      const px = hg * 0.2; b.color("#4f5154"); b.box(f, px - 0.12, 1.17, z, px + 0.12, 1.47, z + 0.008, "xXyYZ");
      b.color("#8f9294"); b.box(f, px - 0.115, 1.17, z + 0.008, px + 0.115, 1.27, z + 0.016, "yZ"); b.color("#c9ccce"); b.box(f, px - 0.11, 1.255, z + 0.008, px + 0.11, 1.262, z + 0.018, "Y");
      b.color("#c9cbcc"); for (let i = 0; i < 6; i++) b.cbox(f, px - 0.07 + i * 0.012, 1.3 + (i % 2) * 0.008, z + 0.01, 0.005, 0.005, 0.004);
      const lb = R.label(o.plate, { font: "sans", bold: true, px: 40, ink: "#f1efe9", bg: "#4f5154", pad: 6 });
      R.sign(lb, px - 0.02, 1.39, z + 0.0095, 0.08);
    }
  }
  segL(R, -w / 2, z - 0.1, w / 2, z - 0.1, 0.2, 0, h);
}
/** Recessed round downlight at a ceiling point (local x, y = ceiling, z). */
export function downlight(R: Room, x: number, y: number, z: number, k = 1.3) {
  const b = R.b, f = R.flat; b.occ = false;
  b.color("#f1f0ec"); b.at(x, y - 0.006, z, 0, () => b.cyl(f, 0, 0, 0, 0.11, 0.006, 16, { top: false, bot: true }));
  b.glow([WARM[0], WARM[1], WARM[2]], [WARM[0] * 1.2, WARM[1] * 1.2, WARM[2] * 1.2]); b.at(x, y - 0.008, z, 0, () => b.cyl(f, 0, 0, 0, 0.085, 0.003, 16, { top: false, bot: true })); b.glow(null);
  b.occ = true; R.lamp([x, y - 0.3, z], "#ffe4bc", k, 6, { size: 0.3, down: 0.45 });
}
/** Fire-alarm horn/strobe (red box with a clear lens), wall frame, centre height y. */
export function strobe(R: Room, y: number) {
  const b = R.b, f = R.flat; b.occ = false; b.color("#b3221f"); b.box(f, -0.065, y - 0.09, 0, 0.065, y + 0.09, 0.05, "xXyYZ");
  b.color("#e9e7e1"); b.box(f, -0.025, y - 0.075, 0.05, 0.025, y - 0.02, 0.065, "xXyYZ"); b.color("#f2efe6"); b.box(f, -0.04, y + 0.03, 0.05, 0.04, y + 0.045, 0.053, "Z"); b.occ = true;
}
/** Dark grey stairwell sign plate (word + floor number), wall frame. */
export function stairPlate(R: Room, y: number, floor: string) {
  const b = R.b, f = R.flat; b.occ = false; b.color("#45474a"); b.box(f, -0.1, y - 0.13, 0, 0.1, y + 0.13, 0.008, "xXyYZ"); b.occ = true;
  R.sign(R.label("STAIRWELL", { font: "sans", px: 22, ink: "#e9e7e1", bg: "#45474a", pad: 4 }), 0, y + 0.08, 0.0095, 0.03);
  R.sign(R.label(floor, { font: "sans", bold: true, px: 44, ink: "#e9e7e1", bg: "#45474a", pad: 4 }), -0.05, y - 0.03, 0.0095, 0.08);
}
/** Glass-and-grid window wall panel (Kay corridor end): dark frame, glazing with a fine square grid, wall frame, x0…x1, y0…y1. */
export function glassGrid(R: Room, x0: number, x1: number, y0: number, y1: number) {
  const b = R.b, f = R.flat; b.occ = false;
  b.glow(SKY_DAY, SKY_NIGHT); b.box(f, x0, y0, 0.004, x1, y1, 0.006, "Z"); b.glow(null);
  b.color("#2f3336"); for (let x = x0 + 0.1; x < x1 - 0.05; x += 0.1) b.box(f, x - 0.003, y0, 0.006, x + 0.003, y1, 0.01, "Z");
  for (let y = y0 + 0.1; y < y1 - 0.05; y += 0.1) b.box(f, x0, y - 0.003, 0.006, x1, y + 0.003, 0.01, "Z");
  b.color("#3a3d40"); b.box(f, x0, y0, 0, x0 + 0.05, y1, 0.05, "xXZ"); b.box(f, x1 - 0.05, y0, 0, x1, y1, 0.05, "xXZ"); b.box(f, x0, y1 - 0.05, 0, x1, y1, 0.05, "yZ"); b.box(f, x0, y0, 0, x1, y0 + 0.05, 0.05, "YZ");
  b.occ = true;
}

// ───────────────────────── placer ─────────────────────────
/**
 * Room box x ∈ [−w/2, w/2], z ∈ [−d, 0], door centred at x = door on the z = 0 wall. `wins` are the windows actually
 * cut (side, centre along the wall, width). Keep-clear boxes (door swing, the aisle from the door into the room) are
 * never furnished; each piece also keeps its own use zone (chair, doors) clear of other pieces.
 */
export class Placer {
  placed: Placed[] = []; keep: Box2[] = []; zones: Box2[] = [];
  W2: number;
  constructor(public R: Room, public w: number, public d: number, public door: number, public wins: { side: string; u: number; w: number; sill: number }[], o: { x0?: number; z1?: number; noDoor?: boolean; hinge?: -1 | 1 } = {}) {
    this.W2 = w / 2; this.ox = o.x0 ?? 0; this.oz = o.z1 ?? 0;
    if (o.noDoor) return;
    const dz = (x0: number, x1: number, z0: number, z1: number) => this.keep.push({ x0, x1, z0, z1 });
    // the door swing and the step in (a known hinge side: the latch side needs no swing room beyond the jamb)
    const lo = o.hinge === 1 ? 0.48 : 0.62, hi = o.hinge === -1 ? 0.48 : 0.62;
    dz(door - lo, door + hi, -1.1, 0);
    dz(-0.3, 0.3, -Math.min(d - 1.35, d * 0.66), -0.9); // a lane down the middle of the room
  }
  ox = 0; oz = 0;
  /** World box of a piece against wall `wall` at u (centre along the wall), length L, depth D, standing off the wall by v0. */
  box(wall: Wall, u: number, L: number, D: number, v0 = 0): Box2 {
    const W2 = this.W2, d = this.d;
    if (wall === "n") return { x0: u - L / 2, x1: u + L / 2, z0: -d + v0, z1: -d + v0 + D };
    if (wall === "s") return { x0: u - L / 2, x1: u + L / 2, z0: -v0 - D, z1: -v0 };
    if (wall === "w") return { x0: -W2 + v0, x1: -W2 + v0 + D, z0: u - L / 2, z1: u + L / 2 };
    return { x0: W2 - v0 - D, x1: W2 - v0, z0: u - L / 2, z1: u + L / 2 };
  }
  /** Run fn in the wall frame of `wall` at u (+ the room's offset). */
  at(wall: Wall, u: number, fn: () => void, v0 = 0) {
    const W2 = this.W2, d = this.d, x = this.ox, z = this.oz;
    if (wall === "n") this.R.b.at(x + u, 0, z - d + v0, 0, fn);
    else if (wall === "s") this.R.b.at(x + u, 0, z - v0, Math.PI, fn);
    else if (wall === "w") this.R.b.at(x - W2 + v0, 0, z + u, Math.PI / 2, fn);
    else this.R.b.at(x + W2 - v0, 0, z + u, -Math.PI / 2, fn);
  }
  /** Wall extent (along-wall coordinate range). */
  span(wall: Wall): [number, number] { return wall === "n" || wall === "s" ? [-this.W2, this.W2] : [-this.d, 0]; }
  /** Is this box free (inside, clear of keep-clear zones, other pieces and their use zones)? tall = must not cover a window. */
  free(bx: Box2, wall: Wall, H: number, use?: Box2): boolean {
    const m = 0.003;
    if (bx.x0 < -this.W2 - m || bx.x1 > this.W2 + m || bx.z0 < -this.d - m || bx.z1 > m) return false;
    if (this.keep.some((k) => hit(k, bx))) return false;
    if (this.placed.some((p) => hit(p, bx, 0.01)) || this.zones.some((z) => hit(z, bx, 0.01))) return false;
    if (use && this.placed.some((p) => hit(p, use, 0.01))) return false;
    for (const wv of this.wins) if (wv.side === wall && H > wv.sill + 0.05) { const [a, b] = wall === "n" || wall === "s" ? [bx.x0, bx.x1] : [bx.z0, bx.z1]; if (a < wv.u + wv.w / 2 + 0.05 && b > wv.u - wv.w / 2 - 0.05) return false; }
    return true;
  }
  /**
   * Put a piece of length L, depth D, height H against `wall`, scanning from `from` ("lo" = low end of the span, "hi",
   * or a target centre). use = depth of the clear zone in front. Returns the centre u, or null.
   */
  put(what: string, wall: Wall, L: number, D: number, H: number, from: "lo" | "hi" | number, draw: (u: number) => void, o: { use?: number; v0?: number } = {}): number | null {
    const [a, b] = this.span(wall), v0 = o.v0 ?? 0, step = 0.05;
    const cands: number[] = [];
    if (typeof from === "number") { for (let k = 0; k < 80; k++) for (const s of k ? [1, -1] : [1]) cands.push(from + s * k * step); }
    else for (let u = a + L / 2; u <= b - L / 2 + 1e-6; u += step) cands.push(u);
    if (from === "hi") cands.reverse();
    for (const u of cands) {
      if (u - L / 2 < a - 1e-6 || u + L / 2 > b + 1e-6) continue;
      const bx = this.box(wall, u, L, D, v0), use = o.use ? this.box(wall, u, L, o.use, v0 + D) : undefined;
      if (!this.free(bx, wall, H, use)) continue;
      this.placed.push({ ...bx, y1: H, what, wall }); if (use) this.zones.push(use);
      this.at(wall, u, () => draw(u), v0);
      return u;
    }
    return null;
  }
  /** Window centres on a wall. */
  winsOn(wall: Wall) { return this.wins.filter((w) => w.side === wall); }
}

/**
 * Furnish a student room from its spec (beds, desks, storage, bureaus, heaters, extras), the way that hall's rooms
 * are arranged. Returns the wall-mounted extras' boxes (mirrors, shelves) for the decor layer.
 */
export function furnishRoom(P: Placer, S: RoomSpec, covers: Col[], o: { beds?: number } = {}): { wallAB: { wall: Wall; u: number; y0: number; y1: number; L: number }[]; placed: string[] } {
  const R = P.R, wood = S.wood, beds = o.beds ?? S.beds, wallAB: { wall: Wall; u: number; y0: number; y1: number; L: number }[] = [];
  const ph = S.photo ?? {};
  const top = ph.bedTop ?? (S.bed === "raised" ? 0.86 : 0.58), L = FURN.bedL, BW = FURN.bedW;
  const winWall = S.win.side as Wall, sideWalls: Wall[] = winWall === "e" ? ["w", "n"] : ["w", "e"];
  const mid = (q: Placed) => (q.wall === "n" || q.wall === "s" ? (q.x0 + q.x1) / 2 : (q.z0 + q.z1) / 2);
  // heaters first: under every window (or beside a low one) — none where a bulkhead over the windows carries the heat
  const hd = HEAT_D[S.heat], hh = HEAT_H[S.heat];
  if (S.heat !== "none") for (const wv of P.winsOn(winWall)) {
    const len = Math.min(S.heat === "convector" ? wv.w : 1.05, wv.w + 0.2);
    if (wv.sill > hh + 0.05) P.put("heater", winWall, len, hd, hh, wv.u, () => heater(R, S.heat, len));
    else P.put("heater", winWall, 0.9, hd, hh, wv.u + wv.w / 2 + 0.6, () => heater(R, S.heat, 0.9));
  }
  // closets recessed flush into the door wall, either side of the door
  if (S.store === "recess") for (let i = 0; i < beds; i++) { const cw = 0.88, tgt = P.door + (i % 2 ? 1 : -1) * (0.62 + cw / 2); P.put("closet", "s", cw, 0.035, S.h, tgt, () => closetFlush(R, ph.door?.wood ?? wood, "#e9e6de", cw, Math.min(FURN.closetH, S.h - 0.2)), { use: 0.5 }); }
  // beds along the side walls, heads to the outside wall (the window end)
  // (wall frames: on the west wall local +u points to the back wall, on the east wall local −u does)
  const head = (wall: Wall, from: "lo" | "hi"): 1 | -1 => (wall === "w" ? 1 : wall === "e" ? -1 : from === "hi" ? 1 : -1);
  const bedOn = (wall: Wall, k: number, from: "lo" | "hi") => P.put("bed", wall, L, BW, top + 0.15, from, () => dormBed(R, wood, covers[k % covers.length], top, head(wall, from), S.drawers, undefined, { ladder: ph.ladder, mattress: ph.mattress }));
  const bedWalls: [Wall, "lo" | "hi"][] = winWall === "e" ? [["w", "lo"], ["n", "hi"], ["w", "hi"]] : [["w", "lo"], ["e", "lo"], ["w", "hi"], ["e", "hi"]];
  let nb = 0; for (const [wl, from] of bedWalls) { if (nb >= beds) break; if (bedOn(wl, nb, from) !== null) nb++; }
  // the MicroFridge between the beds, under the window(s) (its height is under the sill as far as the window check goes)
  if (ph.micro) P.put("micro", winWall, 0.5, 0.52, 0.5, 0, () => microFridge(R));
  // nightstands beside the bed heads
  if (S.nightstand) for (const p of P.placed.filter((q) => q.what === "bed" && (q.wall === "w" || q.wall === "e"))) { const u = p.wall === "w" ? p.x1 + 0.24 : p.x0 - 0.24; P.put("nightstand", "n", 0.44, 0.42, 0.6, u, () => nightstand(R, wood)); }
  // desks
  const nd = beds; let placedDesks = 0;
  const deskAt = (wall: Wall, from: "lo" | "hi" | number, v0 = 0) => P.put("desk", wall, FURN.deskW, FURN.deskD, ph.hutch ? 1.52 : 0.76, from, () => dormDesk(R, wood, { lamp: !!S.deskLamp, hutch: ph.hutch, sled: ph.sled }), { use: 0.75, v0 }) !== null;
  if (S.desk === "window") for (const wv of P.winsOn(winWall)) { if (placedDesks >= nd) break; const under = P.placed.some((q) => q.what === "heater" && q.wall === winWall && Math.abs((winWall === "n" ? (q.x0 + q.x1) / 2 : (q.z0 + q.z1) / 2) - wv.u) < 0.6); if (deskAt(winWall, wv.u, under ? hd + 0.02 : 0)) placedDesks++; }
  // any desk still to place: at the foot of a bed on the side walls, then any wall
  for (const wl of [...sideWalls, "n" as Wall, "s" as Wall]) { while (placedDesks < nd && deskAt(wl, wl === "n" ? 0 : wl === "s" ? "lo" : "lo")) placedDesks++; }
  if (ph.hutch) for (const q of P.placed.filter((p) => p.what === "desk")) wallAB.push({ wall: q.wall, u: mid(q), y0: 0.76, y1: 1.52, L: FURN.deskW });
  // storage and bureaus
  const per = beds;
  if (S.store !== "recess") for (let i = 0; i < per; i++) {
    const order: Wall[] = i % 2 ? ["e", "s", "w", "n"] : ["w", "s", "e", "n"];
    let ok = false;
    for (const wl of order) {
      if (S.store === "closet") ok = P.put("closet", wl, FURN.closetW + 0.08, FURN.closetD, S.h, wl === "s" ? (P.door > 0 ? "lo" : "hi") : "hi", () => closet(R, wood, S.wall.color, S.h), { use: 0.5 }) !== null;
      else ok = P.put("wardrobe", wl, FURN.wardW, FURN.wardD, FURN.wardH, wl === "s" ? (P.door > 0 ? "lo" : "hi") : "hi", () => (ph.openWard ? openWardrobe(R, S.woodStore ?? wood) : armoire(R, S.woodStore ?? wood)), { use: 0.5 }) !== null;
      if (ok) break;
    }
  }
  for (let i = 0; i < per; i++) {
    const order: Wall[] = i % 2 ? ["e", "n", "s", "w"] : ["w", "n", "s", "e"];
    for (const wl of order) {
      // packed: bed → desk → bureau down each long wall (Mews, CKB photos)
      const from = wl === "n" ? 0 : ph.pack && (wl === "w" || wl === "e") ? "lo" : "hi";
      const u = P.put("dresser", wl, FURN.dresserW, FURN.dresserD, 0.76, from, () => dresser(R, wood, !!S.mirror && wl !== winWall, S.h - 0.1), { use: 0.45 });
      if (u !== null) { if (S.mirror && wl !== winWall) wallAB.push({ wall: wl, u, y0: 1.0, y1: Math.min(S.h - 0.1, 1.86), L: 0.75 }); break; }
    }
  }
  // CKB: the grey wastebasket and blue recycling bin on the floor between the door and the bureau on the latch side
  if (ph.bins) {
    const side: Wall = ph.door?.hinge === 1 ? "w" : "e";
    const dr = P.placed.find((q) => q.what === "dresser" && q.wall === side);
    const xf = dr ? (side === "e" ? dr.x0 : dr.x1) : side === "e" ? P.W2 : -P.W2;
    const put = (z0: number, z1: number, w: number, h: number, col: Col) => { const x0 = side === "e" ? xf - w - 0.01 : xf + 0.01, x1 = x0 + w; P.placed.push({ x0, x1, z0, z1, y1: h, what: "bin", wall: side }); P.R.b.at(P.ox + (x0 + x1) / 2, 0, P.oz + (z0 + z1) / 2, 0, () => bin(R, w, z1 - z0, h, col)); };
    put(-0.34, -0.04, 0.24, 0.42, "#2f5fae"); put(-0.66, -0.37, 0.25, 0.38, "#8c8c88");
  }
  if (S.fireplace) for (const wl of ["s", "w", "e"] as Wall[]) if (P.put("mantel", wl, 1.64, 0.3, 1.21, wl === "s" ? (P.door > 0 ? "lo" : "hi") : -P.d / 2, () => mantel(R, wood)) !== null) break;
  // a shelf over a desk that has a wall above it
  if (S.shelf) { const dk = P.placed.find((q) => q.what === "desk" && !P.winsOn(q.wall).some((wv) => Math.abs((q.wall === "n" || q.wall === "s" ? (q.x0 + q.x1) / 2 : (q.z0 + q.z1) / 2) - wv.u) < wv.w / 2 + 0.6)); if (dk) { const u = dk.wall === "n" || dk.wall === "s" ? (dk.x0 + dk.x1) / 2 : (dk.z0 + dk.z1) / 2; P.at(dk.wall, u, () => { R.b.color(wood); R.b.box(R.flat, -0.5, 1.42, 0, 0.5, 1.45, 0.26, "xXyYzZ"); R.b.color(wood, 0.85); for (const s of [-1, 1]) R.b.box(R.flat, s * 0.47 - 0.015, 1.3, 0, s * 0.47 + 0.015, 1.45, 0.22, "xXyYZ"); }); wallAB.push({ wall: dk.wall, u, y0: 1.28, y1: 1.5, L: 1.0 }); } }
  // ── the shell details the photos show ──
  const longW = sideWalls.filter((w) => w !== "n"), wallLen = (wl: Wall) => (wl === "n" || wl === "s" ? P.w : P.d);
  if (ph.valance) P.at(winWall, 0, () => valance(R, wallLen(winWall), S.h, ph.valance!.h, ph.valance!.d, S.ceil.color));
  for (const wv of P.winsOn(winWall)) if (ph.transom || ph.shade) P.at(winWall, wv.u, () => windowDress(R, wv.w, S.win.h, wv.sill, { frame: ph.winFrame, transom: ph.transom, shade: ph.shade }));
  if (ph.rail) for (const wl of longW) { const a = -P.d + (ph.valance?.d ?? 0) + 0.05, b = -0.25; P.at(wl, (a + b) / 2, () => pictureRail(R, b - a, ph.rail!.y, ph.rail!.color)); }
  if (ph.wallLamp) for (const wl of longW) { const u = -P.d + L + 0.15; P.at(wl, u, () => domeLamp(R, ph.wallLamp!.y)); wallAB.push({ wall: wl, u, y0: ph.wallLamp.y - 0.18, y1: ph.wallLamp.y + 0.18, L: 0.36 }); }
  if (ph.thermostat) { const dk = P.placed.find((q) => q.what === "desk" && q.wall === "e"); if (dk) { const u = dk.z1 + 0.12; P.at("e", u, () => thermostat(R, 1.42)); wallAB.push({ wall: "e", u, y0: 1.35, y1: 1.49, L: 0.1 }); } }
  return { wallAB, placed: P.placed.map((p) => p.what) };
}
