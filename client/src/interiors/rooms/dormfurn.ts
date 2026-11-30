/**
 * Cornell's standard room furniture at its published sizes (client/src/dorm/rooms.ts FURN) and a small wall-slot
 * placer that arranges it the way each hall's rooms really are (beds along the side walls, desks under the window or
 * at the foot of the beds, armoires / built-in closets and bureaus on what wall is left, a heater under each window).
 * Shared by the player's room (dorm.ts) and the residential floors (hallfloor.ts: the open bedroom of a cluster / suite).
 * Pieces are drawn in a wall frame: u along the wall (local x), v out from the wall (local z, 0 … depth), y up.
 */
import type { Room } from "../kit/room";
import { boxL, chair, deskLamp, type Col } from "../kit/parts";
import { radiator } from "../kit/furniture";
import { FURN, type RoomSpec } from "../../dorm/rooms";

export type Wall = "n" | "s" | "w" | "e";
export interface Box2 { x0: number; x1: number; z0: number; z1: number }
export interface Placed extends Box2 { y1: number; what: string; wall: Wall }
const hit = (a: Box2, b: Box2, e = 0.005) => a.x0 < b.x1 - e && a.x1 > b.x0 + e && a.z0 < b.z1 - e && a.z1 > b.z0 + e;

// ───────────────────────── pieces (wall frame: back at v = 0, facing +v) ─────────────────────────
/** Extra-long twin on a frame, long axis along u; head at +u (head = 1) or −u (−1). top = mattress top height. */
export function dormBed(R: Room, wood: Col, cover: Col, top: number, head: 1 | -1, drawers = false, frame: Col = "#4a4f55") {
  const b = R.b, f = R.flat, L = FURN.bedL, W = FURN.bedW, deck = top - 0.2, metal = frame;
  b.color(wood);
  // head- and footboards (wood panels on the Cornell frames), side rails, deck
  for (const s of [-1, 1] as const) { const hh = s === head ? top + 0.38 : top + 0.08; b.box(f, s * L / 2 - (s > 0 ? 0.04 : 0), 0, 0.02, s * L / 2 + (s > 0 ? 0 : 0.04), hh, W - 0.02, "xXyYzZ"); }
  b.color(metal); for (const v of [0.03, W - 0.05]) b.box(f, -L / 2 + 0.04, deck - 0.1, v, L / 2 - 0.04, deck, v + 0.02, "yYzZ");
  b.color(wood, 0.8); b.box(f, -L / 2 + 0.04, deck - 0.03, 0.04, L / 2 - 0.04, deck, W - 0.04, "yY");
  if (drawers) { b.color(wood, 0.95); b.box(f, -L / 2 + 0.06, 0.04, W - 0.06, L / 2 - 0.06, deck - 0.06, W - 0.04, "Z"); b.color("#2b2d2f"); for (const u of [-0.5, 0.5]) b.cbox(f, u, (deck - 0.02) / 2, W - 0.035, 0.18, 0.025, 0.02); }
  b.color(cover); b.box(f, -L / 2 + 0.05, deck, 0.02, L / 2 - 0.05, top, W - 0.02, "xXYzZ");
  b.color("#f3f0e8"); b.box(f, head * (L / 2 - 0.42), top, 0.12, head * (L / 2 - 0.08), top + 0.11, W - 0.12);
  boxL(R, 0, W / 2, L, W, 0, top + 0.15);
  R.seat(0, top, W * 0.6, "bench");
}
/** Cornell desk (45" × 24" × 30") with its chair pulled in front, optional desk lamp. Back edge on the wall. */
export function dormDesk(R: Room, wood: Col, o: { lamp?: boolean; chair?: Col; v0?: number } = {}) {
  const b = R.b, f = R.flat, w = FURN.deskW, d = FURN.deskD, h = 0.76, v0 = o.v0 ?? 0;
  b.color(wood); b.box(f, -w / 2, h - 0.035, v0, w / 2, h, v0 + d);
  b.color(wood, 0.85); for (const s of [-1, 1]) b.box(f, s * w / 2 - (s > 0 ? 0.03 : 0), 0, v0 + 0.02, s * w / 2 + (s > 0 ? 0 : 0.03), h - 0.035, v0 + d - 0.02, "xXzZ");
  // a drawer pedestal on the right, pencil drawer
  b.color(wood, 0.92); b.box(f, w / 2 - 0.42, 0.02, v0 + 0.04, w / 2 - 0.03, h - 0.035, v0 + d - 0.03, "xXZ");
  b.color("#2b2d2f"); for (const y of [0.18, 0.42, 0.62]) b.cbox(f, w / 2 - 0.225, y, v0 + d - 0.025, 0.12, 0.02, 0.015);
  boxL(R, 0, v0 + d / 2, w, d, 0, h);
  R.surface(-w / 2, v0, w / 2, v0 + d, h);
  if (o.lamp) deskLamp(R, -w / 2 + 0.2, h, v0 + 0.15, 0.35, "#3a3d40");
  R.b.at(-0.15, 0, v0 + d + 0.28, Math.PI, () => chair(R, "#3a3c3e", o.chair ?? "#55606a"));
  boxL(R, -0.15, v0 + d + 0.25, 0.58, 0.6, 0, 0.95); // the chair and the gap behind it are one solid: no wedging between chair and desk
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
  if (kind === "radiator") { radiator(R, len, "#d6cfbd", 0.62); return; }
  const H = kind === "convector" ? 0.42 : kind === "fancoil" ? 0.62 : 0.46, D = kind === "convector" ? 0.16 : kind === "fancoil" ? 0.24 : 0.3;
  b.color(kind === "unit" ? "#dedcd4" : "#e9e7e0"); b.box(f, -len / 2, 0.02, 0, len / 2, H, D, "xXYZ");
  b.color("#9a9a94"); for (let i = 0; i < Math.floor(len / 0.05) - 1; i++) { const u = -len / 2 + 0.05 + i * 0.05; b.box(f, u, H - 0.16, D, u + 0.02, H - 0.04, D + 0.004, "Z"); }
  if (kind === "unit") { b.color("#5a5d60"); b.cbox(f, len / 2 - 0.14, H - 0.08, D + 0.005, 0.12, 0.05, 0.01, "Z"); }
  boxL(R, 0, D / 2, len, D, 0, H);
}
export const HEAT_D: Record<RoomSpec["heat"], number> = { radiator: 0.26, convector: 0.16, fancoil: 0.24, unit: 0.3 };
export const HEAT_H: Record<RoomSpec["heat"], number> = { radiator: 0.62, convector: 0.42, fancoil: 0.62, unit: 0.46 };
/** A plain timber mantel over a closed-up fireplace (Risley). */
export function mantel(R: Room, wood: Col) {
  const b = R.b, f = R.flat; b.color("#c9bfa8"); b.box(R.mat("limestone"), -0.7, 0, 0, -0.45, 1.15, 0.22, "xXYZ"); b.box(R.mat("limestone"), 0.45, 0, 0, 0.7, 1.15, 0.22, "xXYZ"); b.box(R.mat("limestone"), -0.45, 0.85, 0, 0.45, 1.15, 0.22, "yYZ");
  b.color("#3a3430"); b.box(f, -0.45, 0, 0.01, 0.45, 0.85, 0.02, "Z"); b.color(wood); b.box(f, -0.82, 1.15, 0, 0.82, 1.21, 0.3);
  boxL(R, 0, 0.15, 1.64, 0.3, 0, 1.21); R.surface(-0.82, 0, 0.82, 0.3, 1.21);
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
  constructor(public R: Room, public w: number, public d: number, public door: number, public wins: { side: string; u: number; w: number; sill: number }[], o: { x0?: number; z1?: number; noDoor?: boolean } = {}) {
    this.W2 = w / 2; this.ox = o.x0 ?? 0; this.oz = o.z1 ?? 0;
    if (o.noDoor) return;
    const dz = (x0: number, x1: number, z0: number, z1: number) => this.keep.push({ x0, x1, z0, z1 });
    dz(door - 0.62, door + 0.62, -1.1, 0); // the door swing and the step in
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
  const top = S.bed === "raised" ? 0.86 : 0.58, L = FURN.bedL, BW = FURN.bedW;
  const winWall = S.win.side as Wall, sideWalls: Wall[] = winWall === "e" ? ["w", "n"] : ["w", "e"];
  // heaters first: under every window (or beside a low one)
  const hd = HEAT_D[S.heat], hh = HEAT_H[S.heat];
  for (const wv of P.winsOn(winWall)) {
    const len = Math.min(S.heat === "convector" ? wv.w : 1.05, wv.w + 0.2);
    if (wv.sill > hh + 0.05) P.put("heater", winWall, len, hd, hh, wv.u, () => heater(R, S.heat, len));
    else P.put("heater", winWall, 0.9, hd, hh, wv.u + wv.w / 2 + 0.6, () => heater(R, S.heat, 0.9));
  }
  // beds along the side walls, heads to the outside wall (the window end)
  // (wall frames: on the west wall local +u points to the back wall, on the east wall local −u does)
  const head = (wall: Wall, from: "lo" | "hi"): 1 | -1 => (wall === "w" ? 1 : wall === "e" ? -1 : from === "hi" ? 1 : -1);
  const bedOn = (wall: Wall, k: number, from: "lo" | "hi") => P.put("bed", wall, L, BW, top + 0.15, from, () => dormBed(R, wood, covers[k % covers.length], top, head(wall, from), S.drawers));
  const bedWalls: [Wall, "lo" | "hi"][] = winWall === "e" ? [["w", "lo"], ["n", "hi"], ["w", "hi"]] : [["w", "lo"], ["e", "lo"], ["w", "hi"], ["e", "hi"]];
  let nb = 0; for (const [wl, from] of bedWalls) { if (nb >= beds) break; if (bedOn(wl, nb, from) !== null) nb++; }
  // nightstands beside the bed heads
  if (S.nightstand) for (const p of P.placed.filter((q) => q.what === "bed" && (q.wall === "w" || q.wall === "e"))) { const u = p.wall === "w" ? p.x1 + 0.24 : p.x0 - 0.24; P.put("nightstand", "n", 0.44, 0.42, 0.6, u, () => nightstand(R, wood)); }
  // desks
  const nd = beds; let placedDesks = 0;
  const deskAt = (wall: Wall, from: "lo" | "hi" | number, v0 = 0) => P.put("desk", wall, FURN.deskW, FURN.deskD, 0.76, from, () => dormDesk(R, wood, { lamp: !!S.deskLamp }), { use: 0.75, v0 }) !== null;
  if (S.desk === "window") for (const wv of P.winsOn(winWall)) { if (placedDesks >= nd) break; const under = P.placed.some((q) => q.what === "heater" && q.wall === winWall && Math.abs((winWall === "n" ? (q.x0 + q.x1) / 2 : (q.z0 + q.z1) / 2) - wv.u) < 0.6); if (deskAt(winWall, wv.u, under ? hd + 0.02 : 0)) placedDesks++; }
  // any desk still to place: at the foot of a bed on the side walls, then any wall
  for (const wl of [...sideWalls, "n" as Wall, "s" as Wall]) { while (placedDesks < nd && deskAt(wl, wl === "n" ? 0 : wl === "s" ? "lo" : "lo")) placedDesks++; }
  // storage and bureaus
  const per = beds;
  for (let i = 0; i < per; i++) {
    const order: Wall[] = i % 2 ? ["e", "s", "w", "n"] : ["w", "s", "e", "n"];
    let ok = false;
    for (const wl of order) {
      if (S.store === "closet") ok = P.put("closet", wl, FURN.closetW + 0.08, FURN.closetD, S.h, wl === "s" ? (P.door > 0 ? "lo" : "hi") : "hi", () => closet(R, wood, S.wall.color, S.h), { use: 0.5 }) !== null;
      else ok = P.put("wardrobe", wl, FURN.wardW, FURN.wardD, FURN.wardH, wl === "s" ? (P.door > 0 ? "lo" : "hi") : "hi", () => armoire(R, S.woodStore ?? wood), { use: 0.5 }) !== null;
      if (ok) break;
    }
  }
  for (let i = 0; i < per; i++) {
    const order: Wall[] = i % 2 ? ["e", "n", "s", "w"] : ["w", "n", "s", "e"];
    for (const wl of order) {
      const u = P.put("dresser", wl, FURN.dresserW, FURN.dresserD, 0.76, wl === "n" ? 0 : "hi", () => dresser(R, wood, !!S.mirror && wl !== winWall, S.h - 0.1), { use: 0.45 });
      if (u !== null) { if (S.mirror && wl !== winWall) wallAB.push({ wall: wl, u, y0: 1.0, y1: Math.min(S.h - 0.1, 1.86), L: 0.75 }); break; }
    }
  }
  if (S.fireplace) for (const wl of ["s", "w", "e"] as Wall[]) if (P.put("mantel", wl, 1.64, 0.3, 1.21, wl === "s" ? (P.door > 0 ? "lo" : "hi") : -P.d / 2, () => mantel(R, wood)) !== null) break;
  // a shelf over a desk that has a wall above it
  if (S.shelf) { const dk = P.placed.find((q) => q.what === "desk" && !P.winsOn(q.wall).some((wv) => Math.abs((q.wall === "n" || q.wall === "s" ? (q.x0 + q.x1) / 2 : (q.z0 + q.z1) / 2) - wv.u) < wv.w / 2 + 0.6)); if (dk) { const u = dk.wall === "n" || dk.wall === "s" ? (dk.x0 + dk.x1) / 2 : (dk.z0 + dk.z1) / 2; P.at(dk.wall, u, () => { R.b.color(wood); R.b.box(R.flat, -0.5, 1.42, 0, 0.5, 1.45, 0.26, "xXyYzZ"); R.b.color(wood, 0.85); for (const s of [-1, 1]) R.b.box(R.flat, s * 0.47 - 0.015, 1.3, 0, s * 0.47 + 0.015, 1.45, 0.22, "xXyYZ"); }); wallAB.push({ wall: dk.wall, u, y0: 1.28, y1: 1.5, L: 1.0 }); } }
  return { wallAB, placed: P.placed.map((p) => p.what) };
}
