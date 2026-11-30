/**
 * Furnishing programmes, one per use. Each works in a "room frame": origin on the entry wall, local −z pointing
 * into the room, x across it; `Placer` rejects pieces that would block doorways/keep-clear zones or overlap other
 * furniture, so aisles and door approaches stay ≥ 1.1 m clear. Seeded per building + room.
 */
import type { Room } from "../kit/room";
import { rng } from "../kit/builder";
import { table, chair, bench, sofa, bookcase, deskLamp, fireplace, board, counter, rug, segL, boxL, type Col } from "../kit/parts";
import { stool, lowTable, bed, wardrobe, desk, filing, plant, stacks, carrel, draftingTable, easel, labBench, fumeHood, screen, lectern, pew, organ, painting, plinth, piano, stage, station, cafeCounter, cafeTable, vitrine, gondola, wallCase, floorL, circL } from "../kit/furniture";
import type { Cell, Side, Box } from "./plan";
import { overlaps, zone } from "./plan";
import { entryComposition } from "./entries";
import { furnishEatery, placeOf } from "./eatery";
import type { Profile } from "./profile";

const ROT: Record<Side, number> = { s: 0, n: Math.PI, w: -Math.PI / 2, e: Math.PI / 2 };
const SIDES: Side[] = ["s", "n", "w", "e"];
/** Keep-clear approach in front of every door (see Frame.approaches): depth into the room × minimum width. */
export const DOOR_D = 3.0, DOOR_W = 2.5;

export class Frame {
  /** Room width (local x) and depth (local −z). */
  w: number; d: number; ry: number; ox: number; oz: number; ex: number; placed: Box[] = []; s0: number;
  constructor(public R: Room, public c: Cell, public side: Side, u: number) {
    this.ry = ROT[side]; this.s0 = R.space.solids.length;
    const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
    if (side === "s") { this.ox = cx; this.oz = c.z1; this.w = c.x1 - c.x0; this.d = c.z1 - c.z0; this.ex = u - cx; }
    else if (side === "n") { this.ox = cx; this.oz = c.z0; this.w = c.x1 - c.x0; this.d = c.z1 - c.z0; this.ex = -(u - cx); }
    else if (side === "w") { this.ox = c.x0; this.oz = cz; this.w = c.z1 - c.z0; this.d = c.x1 - c.x0; this.ex = u - cz; }
    else { this.ox = c.x1; this.oz = cz; this.w = c.z1 - c.z0; this.d = c.x1 - c.x0; this.ex = -(u - cz); }
  }
  /** local → world XZ */
  wxz(x: number, z: number): [number, number] { const c = Math.cos(this.ry), s = Math.sin(this.ry); return [this.ox + x * c + z * s, this.oz - x * s + z * c]; }
  /** World box of a local rectangle centred at (x,z) with size sx × sz rotated by local ry (multiples of π/2). */
  foot(x: number, z: number, sx: number, sz: number, ry = 0): Box {
    const q = Math.abs(Math.round(ry / (Math.PI / 2))) % 2 === 1;
    const hx = (q ? sz : sx) / 2, hz = (q ? sx : sz) / 2, a = this.wxz(x - hx, z - hz), b = this.wxz(x + hx, z + hz);
    return { x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[1], b[1]), z1: Math.max(a[1], b[1]) };
  }
  ok(f: Box, pad = 0) {
    const c = this.c, m = 0.02;
    if (f.x0 < c.x0 - m || f.x1 > c.x1 + m || f.z0 < c.z0 - m || f.z1 > c.z1 + m) return false;
    const g = { x0: f.x0 - pad, x1: f.x1 + pad, z0: f.z0 - pad, z1: f.z1 + pad };
    return !c.clear.some((z) => overlaps(z, f)) && !this.approaches().some((z) => overlaps(z, f)) && !this.placed.some((p) => overlaps(p, g));
  }
  /**
   * Door approaches: no furniture within DOOR_D (3 m) of a door, across ≥ DOOR_W (2.5 m) centred on it — the main
   * entry, every door-sized walk-through opening at floor level and every wall door with an exit (rooms behind closed
   * doors, side entrances, links to other buildings). Wide arches between parts of one hall (> 3.2 m) keep the
   * builders' own, shallower zones. Recomputed per call: exits are often registered after the frame is made.
   */
  approaches(): Box[] {
    const c = this.c, out: Box[] = [], W = (w: number) => Math.max(DOOR_W, w + 0.5);
    for (const s of SIDES) for (const o of c.ops[s]) {
      const entry = !!c.entry && c.entry.side === s && Math.abs(c.entry.u - o.u) < 0.05;
      if ((entry || o.walk) && o.w <= 3.2 && (o.y0 ?? 0) < 0.6) out.push(zone(c, s, o.u, W(o.w), DOOR_D));
    }
    for (const e of this.R.exits) {
      const p = e.pos;
      if (p.x < c.x0 - 0.05 || p.x > c.x1 + 0.05 || p.z < c.z0 - 0.05 || p.z > c.z1 + 0.05 || Math.abs(p.y - c.y) > 1.2) continue;
      const d: [Side, number, number][] = [["w", p.x - c.x0, p.z], ["e", c.x1 - p.x, p.z], ["n", p.z - c.z0, p.x], ["s", c.z1 - p.z, p.x]];
      d.sort((a, b) => a[1] - b[1]);
      if (d[0][1] <= 1.3) out.push(zone(c, d[0][0], d[0][2], DOOR_W, DOOR_D));
    }
    return out;
  }
  /** Would a piece of half-width hx at local x stand in the entry's line of approach (the DOOR_W lane on its axis)? */
  onAxis(x: number, hx: number) { return Math.abs(x - this.ex) < DOOR_W / 2 + hx; }
  /** Place a piece if its footprint is free (pad = extra clearance to other furniture). Runs fn in the local frame. */
  put(x: number, z: number, sx: number, sz: number, ry: number, fn: () => void, pad = 0.25): boolean {
    const f = this.foot(x, z, sx, sz, ry); if (!this.ok(f, pad)) return false;
    this.placed.push(f); this.run(() => this.R.b.at(x, 0, z, ry, fn)); return true;
  }
  /**
   * Fill gaps narrower than a walker (≤ 0.65 m) between placed pieces and the walls / each other, so nobody can
   * wedge into them (the push-out solver cannot resolve a body squeezed between two solids).
   */
  seal(h = 1.0) {
    const c = this.c, S = this.R.space, G = 0.65, y0 = c.y - 0.5, y1 = c.y + h, by0 = c.y + 0.14, by1 = c.y + 1.6;
    // world AABBs of every solid added since this frame was created (the furniture), within body height
    const boxes: Box[] = [];
    // furniture placed through this frame, plus wall-fixed solids already in the room (radiators, cases, columns):
    // a gap between a table and a radiator wedges a walker as surely as one between two tables
    const fixed = (S.solids.slice(0, this.s0) as any[]).filter((q) => q.y1 - q.y0 < 4 && q.y1 < 1e8 && (q.k !== 0 || (q.x1 - q.x0 < 3.5 && q.z1 - q.z0 < 3.5)));
    for (const q of [...S.solids.slice(this.s0), ...fixed] as any[]) {
      if (q.y1 < by0 || q.y0 > by1) continue;
      if (q.k === 0) boxes.push({ x0: q.x0, z0: q.z0, x1: q.x1, z1: q.z1 });
      else if (q.k === 1) boxes.push({ x0: q.x - q.r, z0: q.z - q.r, x1: q.x + q.r, z1: q.z + q.r });
      else if (q.k === 3) { const ex = Math.abs(q.c) * q.hx + Math.abs(q.s) * q.hz, ez = Math.abs(q.s) * q.hx + Math.abs(q.c) * q.hz; boxes.push({ x0: q.x - ex, z0: q.z - ez, x1: q.x + ex, z1: q.z + ez }); }
    }
    const inCell = (f: Box) => f.x1 > c.x0 && f.x0 < c.x1 && f.z1 > c.z0 && f.z0 < c.z1;
    const fill = (x0: number, z0: number, x1: number, z1: number) => { if (x1 - x0 > 0.005 && z1 - z0 > 0.005) S.box(x0, z0, x1, z1, y0, y1); };
    const B = boxes.filter(inCell);
    for (const f of B) {
      if (f.x0 - c.x0 < G && f.x0 > c.x0) fill(c.x0, f.z0, f.x0, f.z1); if (c.x1 - f.x1 < G && f.x1 < c.x1) fill(f.x1, f.z0, c.x1, f.z1);
      if (f.z0 - c.z0 < G && f.z0 > c.z0) fill(f.x0, c.z0, f.x1, f.z0); if (c.z1 - f.z1 < G && f.z1 < c.z1) fill(f.x0, f.z1, f.x1, c.z1);
    }
    for (let i = 0; i < B.length; i++) for (let j = 0; j < B.length; j++) {
      if (i === j) continue; const a = B[i], b = B[j];
      const ox0 = Math.max(a.x0, b.x0), ox1 = Math.min(a.x1, b.x1), oz0 = Math.max(a.z0, b.z0), oz1 = Math.min(a.z1, b.z1);
      if (b.x0 >= a.x1 && b.x0 - a.x1 < G && oz1 > oz0) fill(a.x1, oz0, b.x0, oz1);
      if (b.z0 >= a.z1 && b.z0 - a.z1 < G && ox1 > ox0) fill(ox0, a.z1, ox1, b.z0);
      // diagonal pockets: corners closer than a body (no overlap on either axis) — fill the box between the corners
      const dx = Math.max(b.x0 - a.x1, a.x0 - b.x1), dz = Math.max(b.z0 - a.z1, a.z0 - b.z1);
      if (i < j && dx >= 0 && dz >= 0 && (dx > 0.005 || dz > 0.005) && Math.hypot(dx, dz) < G) {
        let x0 = b.x0 >= a.x1 ? a.x1 : b.x1, x1 = b.x0 >= a.x1 ? b.x0 : a.x0, z0 = b.z0 >= a.z1 ? a.z1 : b.z1, z1 = b.z0 >= a.z1 ? b.z0 : a.z0;
        if (x1 - x0 < 0.2) { const m = (x0 + x1) / 2; x0 = m - 0.1; x1 = m + 0.1; } if (z1 - z0 < 0.2) { const m = (z0 + z1) / 2; z0 = m - 0.1; z1 = m + 0.1; }
        fill(x0, z0, x1, z1);
      }
    }
  }
  /** Run fn in the room frame without a footprint check (wall-mounted things). */
  run(fn: () => void) { this.R.b.at(this.ox, this.c.y, this.oz, this.ry, fn); }
  /** Wall-mounted thing on local wall: "back" (z = −d, facing +z), "left" (x = −w/2), "right" (x = +w/2), at local coordinate t along it. */
  wall(which: "back" | "left" | "right" | "entry", t: number, fn: () => void) {
    // never hang anything off the end of a wall (an anchor outside the room would float in the next space)
    if (which === "back" || which === "entry" ? Math.abs(t) > this.w / 2 + 0.01 : t > 0.01 || t < -this.d - 0.01) return;
    this.run(() => {
      if (which === "back") this.R.b.at(t, 0, -this.d, 0, fn);
      else if (which === "left") this.R.b.at(-this.w / 2, 0, t, Math.PI / 2, fn);
      else if (which === "right") this.R.b.at(this.w / 2, 0, t, -Math.PI / 2, fn);
      else this.R.b.at(t, 0, 0, Math.PI, fn);
    });
  }
  /** Is the wall stretch free of openings? which as in wall(), t centre, half-width hw. */
  wallFree(which: "back" | "left" | "right" | "entry", t: number, hw: number, maxY = 2.4) {
    const side = this.sideOf(which), c = this.c;
    const [wx, wz] = which === "back" ? this.wxz(t, -this.d) : which === "left" ? this.wxz(-this.w / 2, t) : which === "right" ? this.wxz(this.w / 2, t) : this.wxz(t, 0);
    const u = side === "n" || side === "s" ? wx : wz;
    return !c.ops[side].some((o) => (o.y0 ?? 0) - 0 < maxY && Math.abs(o.u - u) < o.w / 2 + hw + 0.1) && !c.doors.some((d) => d.side === side && Math.abs(d.u - u) < hw + 0.7);
  }
  sideOf(which: "back" | "left" | "right" | "entry"): Side {
    const order: Side[] = ["s", "w", "n", "e"], i = order.indexOf(this.side); // entry, then clockwise seen from above
    return which === "entry" ? this.side : which === "back" ? order[(i + 2) % 4] : which === "left" ? order[(i + 1) % 4] : order[(i + 3) % 4];
  }
}

export interface Fx { R: Room; P: Profile; c: Cell; F: Frame; r: () => number; seed: number; /** Vocabulary flags of a spec room (e.g. "backUsed": a feature took the back wall). */ flags?: Set<string> }

/** Choose the frame: entry side of the cell (first walk-through opening) or a given one. */
export function frameFor(R: Room, c: Cell): Frame {
  if (c.entry) return new Frame(R, c, c.entry.side, c.entry.u);
  for (const s of ["s", "n", "w", "e"] as Side[]) { const o = c.ops[s].find((p) => p.walk); if (o) return new Frame(R, c, s, o.u); }
  return new Frame(R, c, "s", (c.x0 + c.x1) / 2);
}

// ───────────────────────── wall decor helpers ─────────────────────────
function boards(x: Fx, n = 1, kind: "cork" | "white" | "chalk" = "cork") {
  const { F, R } = x; let k = 0;
  for (const wh of ["left", "right", "back"] as const) for (const t of wh === "back" ? [-F.w * 0.3, F.w * 0.3] : [-F.d * 0.35, -F.d * 0.7]) {
    if (k >= n) return; if (!F.wallFree(wh, t, 1.1)) continue; F.wall(wh, t, () => board(R, 0, 1.55, 1.8, 1.0, kind, x.seed + k)); k++;
  }
}
function pictures(x: Fx, n: number, kind?: string, h = 0.8, y = 1.7, frame?: Col) {
  const { F, R, r } = x; let k = 0;
  for (const wh of ["left", "right", "back"] as const) {
    const L = wh === "back" ? F.w : F.d, m = Math.max(1, Math.floor(L / 3));
    for (let i = 0; i < m && k < n; i++) { const t = wh === "back" ? -L / 2 + ((i + 0.5) * L) / m : -((i + 0.5) * L) / m; if (!F.wallFree(wh, t, h * 0.8, 3)) continue; F.wall(wh, t, () => painting(R, 0, y, h * (0.8 + r() * 0.4), x.seed * 13 + k * 7, { kind, aspect: 0.75 + r() * 0.7, frame })); k++; }
  }
}
function plants(x: Fx, n: number) {
  const { F, R, r } = x; const spots: [number, number][] = [[-F.w / 2 + 0.6, -F.d + 0.6], [F.w / 2 - 0.6, -F.d + 0.6], [-F.w / 2 + 0.6, -0.9], [F.w / 2 - 0.6, -0.9]];
  let k = 0; for (const [px, pz] of spots) { if (k >= n) break; const s = 0.8 + r() * 1.0; if (F.put(px, pz, s * 0.72, s * 0.72, 0, () => plant(R, s, x.seed + k), 0.1)) k++; }
}

// ───────────────────────── programmes ─────────────────────────
export const FURNISH: Record<string, (x: Fx) => void> = {
  /** Entrance room: one of several real-world compositions, chosen per building (see entries.ts). */
  lobby(x) { entryComposition(x); },
  corridor(x) {
    const { F, R, P, r } = x, t = P.theme;
    // notice boards and benches along walls between doors
    for (const wh of ["left", "right"] as const) for (let i = 0; i < 3; i++) {
      const tt = -F.d * (0.2 + i * 0.3); if (!F.wallFree(wh, tt, 1.1)) continue;
      if ((i + (wh === "left" ? 0 : 1)) % 2) F.wall(wh, tt, () => board(R, 0, 1.55, 1.6, 0.9, r() < 0.8 ? "cork" : "white", x.seed + i));
      else if (F.w > 2.8 && P.theme.era !== "midcentury") F.put(wh === "left" ? -F.w / 2 + 0.3 : F.w / 2 - 0.3, tt, 1.6, 0.46, wh === "left" ? -Math.PI / 2 * -1 : -Math.PI / 2, () => bench(R, 1.5, t.wood, false), 0.1);
      else if (P.theme.era === "midcentury") F.wall(wh, tt, () => lockers(R, 1.8, P.theme.seat));
    }
  },
  classroom(x) {
    const { F, R, P, r } = x, t = P.theme;
    F.wall("back", 0, () => screen(R, Math.min(4.2, F.w * 0.5), 1.25, 0.95, t.era === "gothic" || t.era === "victorian" || t.era === "beaux" ? "chalk" : r() < 0.5 ? "white" : "chalk"));
    if (F.w > 7) F.wall("back", 0, () => screen(R, 2.4, 1.5, 2.35, "screen"));
    F.put(F.w * 0.3, -F.d + 1.1, 1.5, 0.75, 0, () => desk(R, 1.4, 0.7, t.wood), 0.2);
    F.put(-F.w * 0.3, -F.d + 1.3, 0.7, 0.6, 0, () => lectern(R, t.wood), 0.2);
    const rowsZ: number[] = []; for (let z = -F.d + 3.0; z < -1.3; z += 1.3) rowsZ.push(z);
    const tw = 1.5, n = Math.max(1, Math.floor((F.w / 2 - 0.9) / (tw + 0.15)));
    for (const z of rowsZ) for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const cx = s * (0.75 + tw / 2 + i * (tw + 0.15));
      F.put(cx, z, tw, 1.15, 0, () => { table(R, tw, 0.5, 0.75, t.wood); for (const sx of [-0.38, 0.38]) R.b.at(sx, 0, 0.45, Math.PI, () => chair(R, t.wood, t.seat)); }, 0.02);
    }
    boards(x, 1);
  },
  seminar(x) {
    const { F, R, P } = x, t = P.theme, tw = Math.min(F.w - 2.6, 5), td = 1.3, cz = -F.d / 2;
    F.put(0, cz, tw + 1.1, td + 1.1, 0, () => { table(R, tw, td, 0.75, t.wood); const n = Math.max(1, Math.floor(tw / 0.8)); for (let i = 0; i < n; i++) { const cx = -tw / 2 + (i + 0.5) * (tw / n); R.b.at(cx, 0, -td / 2 - 0.32, 0, () => chair(R, t.wood, t.seat)); R.b.at(cx, 0, td / 2 + 0.32, Math.PI, () => chair(R, t.wood, t.seat)); } }, 0.2);
    for (const wh of ["left", "right"] as const) if (F.wallFree(wh, -F.d / 2, 1.3)) F.wall(wh, -F.d / 2, () => bookcase(R, 2.4, 2.2, 0.32, t.wood));
    if (F.wallFree("back", 0, 1.2)) F.wall("back", 0, () => screen(R, 2.6, 1.1, 0.95, "white"));
    pictures(x, 2);
  },
  lab(x) {
    // bench layout, casework colours and hood wall vary per building: islands front-to-back or rows across, black
    // epoxy / white resin / grey phenolic tops, painted or wood base cabinets
    const { F, R, r } = x, v = x.seed % 2, base = (["#5f6b70", "#2f5a7a", "#8a6a45", "#3d5a6a", "#7a8a6a"] as Col[])[(x.seed >>> 2) % 5], top = (["#2b2d2f", "#e9e8e4", "#5a5e62"] as Col[])[(x.seed >>> 5) % 3];
    if (v === 0) { const len = Math.min(F.d - 4.2, 7.5); if (len > 2) { const n = Math.max(1, Math.floor((F.w - 1.4) / 3.3)); for (let i = 0; i < n; i++) F.put(-((n - 1) * 3.3) / 2 + i * 3.3, -F.d / 2 - 0.2, 2.6, len + 0.3, 0, () => labBench(R, len, x.seed + i, base, top), 0.05); } }
    else { const len = Math.min(F.w - 3.2, 7); if (len > 2) for (let z = -F.d + 2.4; z < -3.6; z += 3.6) F.put(0.4, z, 2.6, len + 0.3, Math.PI / 2, () => labBench(R, len, x.seed + Math.round(z), base, top), 0.05); }
    const hw = v === 0 ? "back" : (x.seed >>> 7) & 1 ? "left" : "right", nh = Math.max(1, Math.floor(((hw === "back" ? F.w : F.d) - 2) / 2.3));
    for (let i = 0; i < Math.min(nh, 4); i++) { const tt = hw === "back" ? -F.w / 2 + 1.2 + i * 2.3 : -F.d + 1.4 + i * 2.3; if (F.wallFree(hw, tt, 1)) F.wall(hw, tt, () => fumeHood(R, 1.8)); }
    for (const wh of ["left", "right"] as const) if (wh !== hw && F.wallFree(wh, -1.6, 1.3)) F.wall(wh, -1.6, () => { R.b.color(base); R.b.box(R.flat, -1.2, 0, 0, 1.2, 0.9, 0.65, "xXYZ"); R.b.color(top); R.b.box(R.flat, -1.22, 0.9, 0, 1.22, 0.94, 0.68); boxL(R, 0, 0.33, 2.44, 0.68, 0, 0.94); });
    F.wall("entry", F.ex + (F.ex > 0 ? -1.8 : 1.8), () => { const lb = R.label(["SAFETY GLASSES", ["required beyond this point", 0.6]], { font: "sans", bold: true, px: 34, ink: "#1d1f21", bg: "#e0c23a" }); R.sign(lb, 0, 1.9, 0.02, 0.26); });
    void r;
  },
  computer(x) {
    const { F, R, P } = x, t = P.theme;
    for (let z = -F.d + 1.4; z < -1.6; z += 2.1) { const n = Math.max(1, Math.floor((F.w - 1.6) / 1.3)); for (let i = 0; i < n; i++) F.put(-((n - 1) * 1.3) / 2 + i * 1.3, z, 1.25, 1.3, 0, () => desk(R, 1.2, 0.7, t.wood, { pc: true, chair: t.seat, top: "#e4e2dc" }), 0.02); }
    boards(x, 1, "white");
  },
  studio(x) {
    const { F, R, r } = x;
    for (let z = -F.d + 1.6; z < -1.8; z += 2.2) for (let xx = -F.w / 2 + 1.4; xx < F.w / 2 - 1.2; xx += 2.1) F.put(xx, z, 1.35, 1.7, 0, () => draftingTable(R, "#c9a271", (xx * 7 + z * 3) | 0), 0.05);
    for (const wh of ["left", "right", "back"] as const) for (const tt of wh === "back" ? [-F.w * 0.25, F.w * 0.25] : [-F.d * 0.3, -F.d * 0.7]) if (F.wallFree(wh, tt, 1.3)) F.wall(wh, tt, () => { board(R, 0, 1.6, 2.4, 1.5, "cork", (tt * 10) | 0); });
    if (r() < 0.7) F.put(F.w / 2 - 1.1, -F.d / 2, 0.9, 0.9, 0, () => plinth(R, 0.8, 0.9, "form", x.seed), 0.2);
  },
  artstudio(x) {
    const { F, R } = x, cx = 0, cz = -F.d / 2;
    F.put(cx, cz, 0.8, 0.8, 0, () => plinth(R, 0.7, 0.8, "vase", x.seed), 0.3);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, rr = Math.min(F.w, F.d) * 0.32; F.put(cx + Math.sin(a) * rr, cz + Math.cos(a) * rr, 0.8, 0.8, a + Math.PI, () => easel(R, x.seed * 5 + i), 0.15); }
    pictures(x, 5, undefined, 0.7);
    F.put(-F.w / 2 + 0.6, -1.4, 1.0, 2.0, Math.PI / 2, () => table(R, 2.0, 0.9, 0.9, "#a08a6a"), 0.2);
  },
  library(x) { FURNISH.reading(x); },
  reading(x) {
    const { F, R, P } = x, t = P.theme;
    const tz: number[] = []; for (let z = -2.4; z > -F.d * 0.55; z -= 2.6) tz.push(z);
    for (const z of tz) for (const s of [-1, 1]) { const tw = Math.min(3.6, F.w / 2 - 2.2); if (tw < 1.6) continue; F.put(s * (0.9 + tw / 2 + 0.6), z, tw + 0.2, 1.9, 0, () => { table(R, tw, 1.1, 0.75, t.wood); const n = Math.max(1, Math.floor(tw / 0.9)); for (let i = 0; i < n; i++) { const cx = -tw / 2 + (i + 0.5) * (tw / n); R.b.at(cx, 0, -0.85, 0, () => chair(R, t.wood, t.seat)); R.b.at(cx, 0, 0.85, Math.PI, () => chair(R, t.wood, t.seat)); } for (const lx of [-tw / 4, tw / 4]) deskLamp(R, lx, 0.75, 0, 0.45); }, 0.05); }
    // stacks in the back
    for (let z = -F.d * 0.62; z > -F.d + 1.4; z -= 1.75) { const len = Math.min(5, F.w / 2 - 1.6); if (len < 1.5) continue; for (const s of [-1, 1]) F.put(s * (0.8 + len / 2), z, len + 0.1, 0.7, 0, () => stacks(R, len, 2.2, t.wood), 0.05); }
    for (const wh of ["left", "right"] as const) for (let i = 0; i < 3; i++) { const tt = -F.d * (0.25 + i * 0.25); if (F.wallFree(wh, tt, 1.6, 2.3)) F.wall(wh, tt, () => bookcase(R, 3, 2.2, 0.34, t.wood)); }
  },
  stacks(x) {
    const { F, R, P } = x, t = P.theme;
    for (let z = -2.4; z > -F.d + 1.2; z -= 1.75) F.put(-F.w * 0.12, z, Math.min(F.w * 0.6, 6) + 0.1, 0.7, 0, () => stacks(R, Math.min(F.w * 0.6, 6), 2.2, "#8a8f8a", t.wood), 0.05);
    for (let z = -1.6; z > -F.d + 1; z -= 1.5) F.put(F.w / 2 - 0.55, z, 1.1, 1.4, -Math.PI / 2, () => carrel(R, 1.0, t.wood), 0.02);
  },
  office(x) {
    const { F, R, P, r } = x, t = P.theme;
    const n = Math.max(1, Math.floor((F.d - 2) / 2.6));
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) F.put(s * (F.w / 2 - 1.1), -1.9 - i * 2.6, 1.5, 1.6, -s * Math.PI / 2, () => desk(R, 1.4, 0.75, t.wood, { pc: r() < 0.8, chair: t.seat, lamp: r() < 0.4 }), 0.1);
    if (F.wallFree("back", 0, 1.3)) F.wall("back", 0, () => bookcase(R, 2.4, 2.2, 0.34, t.wood));
    for (const tt of [-F.w / 2 + 0.5, F.w / 2 - 0.5]) F.put(tt, -F.d + 0.45, 0.5, 0.65, 0, () => filing(R), 0.05);
    plants(x, 1); pictures(x, 1);
  },
  lounge(x) {
    const { F, R, P, r } = x, t = P.theme, cz = -F.d * 0.5, old = /gothic|tudor|victorian|georgian|beaux|romanesque|house|deco/.test(t.era);
    F.run(() => rug(R, -1.9, cz - 1.6, 1.9, cz + 1.6, t.rug, old ? "#d9c9a0" : undefined));
    if (old && F.wallFree("back", 0, 1.3, 2)) { F.wall("back", 0, () => fireplace(R, 2.2, 1.45)); F.wall("back", 0, () => painting(R, 0, 2.35, 0.75, x.seed, { kind: "landscape", aspect: 1.5 })); }
    F.put(0, cz - 1.3, 2.3, 0.85, 0, () => sofa(R, 2.2, t.seat), 0.05);
    F.put(0, cz, 1.2, 0.6, 0, () => lowTable(R, 1.2, 0.6, t.wood), 0.3);
    for (const s of [-1, 1]) F.put(s * 1.85, cz + 0.2, 0.95, 0.85, s * -Math.PI / 2, () => sofa(R, 0.95, t.seat), 0.05);
    F.put(0, cz + 1.4, 2.3, 0.85, Math.PI, () => sofa(R, 2.0, t.seat), 0.05);
    // noPiano: a residence-hall lounge whose hall has no documented piano (rooms/hallfloor.ts, docs/DORMS.md)
    if (!(x.c as { noPiano?: boolean }).noPiano && r() < 0.6 && F.wallFree("left", -F.d * 0.25, 0.9)) F.wall("left", -F.d * 0.25, () => piano(R));
    else if (F.wallFree("left", -F.d * 0.3, 1.2)) F.wall("left", -F.d * 0.3, () => bookcase(R, 2.2, 2.0, 0.32, t.wood));
    F.put(F.w / 2 - 1.4, -1.8, 1.8, 1.8, 0, () => { table(R, 1.0, 1.0, 0.75, t.wood); for (const a of [0, Math.PI]) R.b.at(Math.sin(a) * 0.7, 0, Math.cos(a) * 0.7, a + Math.PI, () => chair(R, t.wood, t.seat)); }, 0.2);
    plants(x, 2); pictures(x, 2, undefined, 0.7);
  },
  dorm(x) {
    const { F, R, P, r } = x, t = P.theme, loft = r() < 0.6, cover = ["#3d5a78", "#8a3b34", "#4a6a4a", "#7a6a8a", "#c9a23a"];
    for (const s of [-1, 1]) {
      F.put(s * (F.w / 2 - 0.55), -F.d + 1.1, 1.0, 2.1, 0, () => bed(R, t.wood, cover[(x.seed + s + 2) % 5], loft), 0.05);
      if (!loft) F.put(s * (F.w / 2 - 0.45), -F.d + 2.8, 0.7, 1.2, s * Math.PI / 2 * -1, () => desk(R, 1.1, 0.6, t.wood, { lamp: true, chair: "#55606a" }), 0.05);
      F.put(s * (F.w / 2 - 0.32), -1.3, 0.62, 1.0, s * -Math.PI / 2, () => R.b.at(0, 0, -0.3, 0, () => wardrobe(R, 0.95, t.wood)), 0.05);
    }
    F.run(() => rug(R, -0.8, -F.d * 0.55 - 0.9, 0.8, -F.d * 0.55 + 0.9, cover[x.seed % 5]));
    pictures(x, 2, "abstract", 0.5);
  },
  /** Food places: servery line, islands, mixed seating, staff and diners (rooms/eatery.ts). */
  dining(x) {
    const { F, R, P } = x, t = P.theme;
    // a house's dining room (or any small one) is a family table, not a servery
    if (!placeOf(P.fac ?? "", "dining") && (F.w * F.d < 70 || P.era === "house")) {
      const tw = Math.min(F.w - 2.6, 3.2); F.put(0, -F.d / 2, tw + 1.2, 2.4, 0, () => { table(R, tw, 1.0, 0.75, t.wood); const n = Math.max(1, Math.floor(tw / 0.75)); for (let i = 0; i < n; i++) { const cx = -tw / 2 + (i + 0.5) * (tw / n); R.b.at(cx, 0, -0.8, 0, () => chair(R, t.wood, t.seat)); R.b.at(cx, 0, 0.8, Math.PI, () => chair(R, t.wood, t.seat)); } }, 0.3);
      if (F.wallFree("back", 0, 1.0)) F.wall("back", 0, () => counter(R, 1.8, 0.5, 0.9, t.wood, "#d8cdb6", "grain")); pictures(x, 2); return;
    }
    const pl = placeOf(x.P.fac ?? "", "dining"); furnishEatery(x, { kind: pl?.kind && pl.kind !== "cafe" && pl.kind !== "icecream" ? pl.kind : "dining", fac: x.P.fac ?? "", name: x.P.name, place: pl?.kind === "cafe" ? undefined : pl }); },
  cafe(x) { const pl = placeOf(x.P.fac ?? "", "café"); furnishEatery(x, { kind: pl?.kind === "icecream" ? "icecream" : "cafe", fac: x.P.fac ?? "", place: pl?.kind === "cafe" || pl?.kind === "icecream" ? pl : undefined }); },
  market(x) { furnishEatery(x, { kind: "market", fac: x.P.fac ?? "", place: placeOf(x.P.fac ?? "", "market") }); },
  gallery(x) {
    const { F, R, r } = x;
    for (const wh of ["left", "right", "back"] as const) {
      const L = wh === "back" ? F.w : F.d, m = Math.max(1, Math.floor(L / 3.2));
      for (let i = 0; i < m; i++) { const tt = wh === "back" ? -L / 2 + ((i + 0.5) * L) / m : -((i + 0.5) * L) / m; if (!F.wallFree(wh, tt, 1.2, 3.2)) continue; F.wall(wh, tt, () => painting(R, 0, 1.65, 0.9 + r() * 0.6, x.seed * 31 + i * 7 + wh.length, { aspect: 0.7 + r() * 0.8, frame: r() < 0.5 ? "#b8924e" : "#2b2622", light: true, mat: r() < 0.3 })); }
    }
    F.put(0, -F.d * 0.5, 2.6, 0.9, 0, () => { const b = R.b; b.color("#4a4a48"); b.box(R.flat, -1.2, 0, -0.35, 1.2, 0.45, 0.35, "xXYzZ"); boxL(R, 0, 0, 2.4, 0.7, 0, 0.45); }, 1.2);
    if (F.d > 9) for (const z of [-F.d * 0.25, -F.d * 0.75]) F.put(F.w * 0.22 * (z > -F.d / 2 ? 1 : -1), z, 0.9, 0.9, 0, () => plinth(R, 0.7, 1.0, r() < 0.5 ? "form" : "bust", x.seed + ((z * 3) | 0)), 0.8);
  },
  chapel(x) {
    const { F, R, P } = x, t = P.theme, dz = Math.min(4.5, F.d * 0.2), pw = Math.min(4.4, F.w / 2 - 1.6);
    // chancel dais at the far end
    F.run(() => { R.b.color("#8a7a66"); R.b.box(R.mat("limestone"), -F.w / 2, 0, -F.d, F.w / 2, 0.45, -F.d + dz, "YZ"); floorL(R, -F.w / 2, -F.d, F.w / 2, -F.d + dz, 0.45);
      R.b.box(R.mat("limestone"), -2, 0, -F.d + dz, 2, 0.22, -F.d + dz + 0.4, "YZxX"); floorL(R, -2, -F.d + dz, 2, -F.d + dz + 0.4, 0.22);
      // altar table + lectern + organ
      R.b.at(0, 0.45, -F.d + 1.4, 0, () => table(R, 2.4, 0.9, 1.0, "#5e3f27", { solid: true, top: "#efe9da" }));
      R.b.at(-F.w / 2 + 1.6, 0.45, -F.d + dz - 0.8, 0, () => lectern(R, "#5e3f27"));
      R.b.at(F.w / 2, 0.45, -F.d + dz / 2, -Math.PI / 2, () => organ(R, Math.min(dz - 0.4, 4), Math.min(7, x.c.h - 1.5), "#4a3323", "#c9b98c", 0.9));
    });
    F.run(() => rug(R, -0.8, -F.d + dz + 0.4, 0.8, -1.2, "#7a2e26", "#c9a35a"));
    for (let z = -F.d + dz + 2.0; z < -2.0; z += 1.15) for (const s of [-1, 1]) F.put(s * (1.0 + pw / 2), z, pw + 0.1, 0.7, Math.PI, () => pew(R, pw, t.wood), -0.25); // facing the altar (−z), back to the door
  },
  gym(x) {
    // a feature on the back wall (climbing wall + crash pads, x.flags "backUsed"): the court turns crosswise so its
    // hoops face the side walls, in the clear floor between the entrance and the pads (no backboard against the wall)
    const { F, R, P } = x, cross = !!x.flags?.has("backUsed");
    const zf = -2.5, zb = cross ? -F.d + 3.6 : -F.d + 1.5, cz = cross ? (zf + zb) / 2 : -F.d / 2 - 0.5;
    const cd = cross ? Math.min(28, F.w - 8.6) : Math.min(28, F.d - 4), cw = cross ? Math.min(15, zf - zb - 1.0) : Math.min(15, F.w - 6);
    if (cd < 10 || cw < 7) return;
    F.run(() => R.b.at(0, 0, cz, cross ? Math.PI / 2 : 0, () => {
      const ln = (x0: number, z0: number, x1: number, z1: number, c: Col = "#f4f1e8") => rug(R, x0, z0, x1, z1, c, undefined, 0, "decal");
      ln(-cw / 2, -cd / 2, cw / 2, -cd / 2 + 0.08); ln(-cw / 2, cd / 2 - 0.08, cw / 2, cd / 2); ln(-cw / 2, -cd / 2, -cw / 2 + 0.08, cd / 2); ln(cw / 2 - 0.08, -cd / 2, cw / 2, cd / 2); ln(-cw / 2, -0.04, cw / 2, 0.04);
      for (const s of [-1, 1]) { const z = s * cd / 2; rug(R, -2.45, Math.min(z, z - s * 5.8), 2.45, Math.max(z, z - s * 5.8), P.theme.accent, "#f4f1e8", 0, "decal");
        R.b.at(0, 0, z + s * 1.0, s > 0 ? Math.PI : 0, () => { const b = R.b; b.occ = false; b.color("#6f7478"); b.box(R.flat, -0.08, 3.4, -1.2, 0.08, 3.56, 1.2); b.box(R.flat, -0.08, 3.5, -1.2, 0.08, x.c.h, -1.04, "xXzZ");
          b.color("#f4f4f0"); b.box(R.flat, -0.9, 2.9, 1.2, 0.9, 3.95, 1.24); b.color("#d9541e"); b.at(0, 3.05, 1.47, 0, () => b.cyl(R.flat, 0, 0, 0, 0.23, 0.02, 12, { top: false })); b.occ = true; }); }
    }));
    if (cross) return;
    // bleachers along the left wall
    F.run(() => { for (let i = 0; i < 4; i++) { const x0 = -F.w / 2 + i * 0.8; R.b.color(i % 2 ? "#8a6a45" : "#9a7650"); R.b.box(R.mat("grain"), x0, 0, -F.d + 2, x0 + 0.8, 0.42 + i * 0.42, -3, "XYzZ"); boxL(R, x0 + 0.4, (-F.d - 1) / 2, 0.8, F.d - 5, -1, 0.42 + i * 0.42); } });
    x.c.clear.push(F.foot(-F.w / 2 + 1.6, (-F.d - 1) / 2, 3.2, F.d - 5));
  },
  theatre(x) {
    const { F, R, P } = x, t = P.theme, sd = Math.min(6, F.d * 0.28);
    F.run(() => R.b.at(0, 0, -F.d + sd, 0, () => stage(R, F.w - 0.2, sd, 0.95, { mat: "planks", color: "#5a4030" }, { curtain: "#7a1f22", arch: Math.min(6, x.c.h - 2) })));
    F.run(() => rug(R, -F.w / 2, -F.d + sd, F.w / 2, -F.d + sd + 0.15, "#2b2622", undefined, 0, "decal"));
    void t;
  },
  music(x) {
    const { F, R, P } = x, t = P.theme;
    if (F.wallFree("back", -F.w * 0.25, 0.9)) F.wall("back", -F.w * 0.25, () => piano(R));
    for (let i = 0; i < 7; i++) { const a = -0.9 + (i / 6) * 1.8, rr = Math.min(F.d * 0.45, 3.2); F.put(Math.sin(a) * rr, -F.d * 0.45 + Math.cos(a) * rr * 0.6, 0.6, 1.25, a + Math.PI, () => { chair(R, t.wood, t.seat); R.b.color("#2b2622"); R.b.box(R.flat, -0.01, 0, 0.55, 0.01, 1.1, 0.57, "xXzZ"); R.b.box(R.flat, -0.22, 1.05, 0.5, 0.22, 1.35, 0.52, "zZ"); boxL(R, 0, 0.53, 0.46, 0.1, 0, 1.35); }, 0.05); }
    pictures(x, 2, "portrait", 0.7);
  },
  store(x) {
    // a shop's fixtures vary per building: aisle direction, shelf colour, display tables, where the till is
    const { F, R, P, r } = x, t = P.theme, v = x.seed % 3, col = (["#d9d6cf", "#3a3d40", "#c9a271", "#e8e4dc", "#7a8a8a", "#8a3a2c"] as Col[])[(x.seed >>> 3) % 6], side = (x.seed >>> 6) & 1 ? 1 : -1;
    const gl = Math.min(3.6, F.w * 0.32);
    if (v === 0) for (let z = -F.d + 2.4; z < -3.4; z += 2.2) for (const s of [-1, 1]) F.put(s * (F.w * 0.22 + 0.4), z, gl + 0.1, 1.0, 0, () => gondola(R, gl, x.seed + ((z * 7) | 0) + s, col), 0.4);
    else if (v === 1) { const len = Math.min(5, F.d - 6); if (len > 2) for (let xx = -F.w / 2 + 2.2; xx < F.w / 2 - 1.8; xx += 2.3) if (Math.abs(xx) > 1.6) F.put(xx, -F.d / 2 - 0.8, 1.0, len + 0.1, Math.PI / 2, () => gondola(R, len, x.seed + ((xx * 5) | 0), col), 0.4); }
    else for (let z = -F.d + 2.6; z < -3.6; z += 2.8) for (const s of [-1, 1]) F.put(s * F.w * 0.2, z, 2.0, 1.2, 0, () => { table(R, 1.8, 1.0, 0.8, t.wood, { solid: true }); const b = R.b; for (let i = 0; i < 6; i++) { b.color(["#b5332e", "#1f4e8c", "#e6dcc0", "#3f7d5a", "#2b2b2b", "#d9b12a"][(i + x.seed) % 6]); b.box(R.flat, -0.75 + i * 0.26, 0.8, -0.3, -0.55 + i * 0.26, 0.86 + r() * 0.12, 0.3, "xXYzZ"); } }, 0.4);
    F.put(side * (F.w / 2 - 2.2), -1.8, 2.6, 0.8, 0, () => counter(R, 2.4, 0.7, 1.0, t.wood, "#d8cdb6", "grain"), 0.3);
    for (const wh of ["left", "right", "back"] as const) for (const tt of wh === "back" ? [-F.w * 0.25, F.w * 0.25] : [-F.d * 0.4, -F.d * 0.75]) if (F.wallFree(wh, tt, 1.3)) F.wall(wh, tt, () => wallCase(R, 2.4, 2.1, v === 1 ? col : t.wood, x.seed));
  },
  clinic(x) {
    const { F, R, P } = x, t = P.theme;
    F.put(0, -F.d + 1.4, 3.2, 0.8, 0, () => counter(R, 3, 0.7, 1.05, t.wood, "#e4e2dc"), 0.4);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) F.put(s * (F.w / 2 - 0.45), -2.2 - i * 0.65, 0.55, 0.55, -s * Math.PI / 2, () => chair(R, t.wood, t.seat), 0.05);
    plants(x, 2); pictures(x, 2, "landscape");
  },
  plant(x) {
    const { F, R } = x;
    for (let i = 0; i < 3; i++) { const z = -F.d * (0.25 + i * 0.25), xx = -F.w / 2 + 2.2; F.put(xx, z, 2.8, 2.8, 0, () => { R.b.color(i < 2 ? "#3f7d6a" : "#b8862c"); R.b.cyl(R.flat, 0, 0.3, 0, 1.2, 2.4, 18); R.b.at(0, 2.7, 0, 0, () => R.b.lathe(R.flat, [[1.2, 0], [1.0, 0.3], [0.5, 0.48], [0.02, 0.52]], 18)); R.b.color("#3a3f44"); R.b.cyl(R.flat, 0, 0, 0, 1.0, 0.3, 12, { top: false }); circL(R, 0, 0, 1.25, 0, 3.2); R.b.color("#9aa0a4"); R.b.tube(R.flat, [0, 3.2, 0], [0, x.c.h - 0.4, 0], 0.12, 8); }, 0.4); }
    for (let i = 0; i < 4; i++) { const tt = -F.d * (0.2 + i * 0.2); if (F.wallFree("right", tt, 0.7)) F.wall("right", tt, () => { R.b.color("#7d8a86"); R.b.box(R.flat, -0.6, 0, 0, 0.6, 2.2, 0.7, "xXYZ"); R.b.color("#56606a"); R.b.box(R.flat, -0.5, 0.2, 0.7, 0.5, 2.0, 0.71, "Z"); R.b.glow([0.2, 1.6, 0.4]); R.b.box(R.flat, -0.3, 1.7, 0.71, -0.2, 1.8, 0.72, "Z"); R.b.glow(null); boxL(R, 0, 0.35, 1.2, 0.7, 0, 2.2); }); }
    F.run(() => { R.b.color("#9aa0a4"); R.b.tube(R.flat, [-F.w / 2 + 0.3, x.c.h - 0.6, -0.4], [-F.w / 2 + 0.3, x.c.h - 0.6, -F.d + 0.3], 0.14, 8); R.b.color("#2f6aa0"); R.b.tube(R.flat, [-F.w / 2 + 0.2, x.c.h - 1.0, -F.d * 0.5], [F.w / 2 - 0.2, x.c.h - 1.0, -F.d * 0.5], 0.11, 8); });
  },
  greenhouse(x) {
    const { F, R, r } = x;
    for (let z = -F.d + 1.2; z < -1.5; z += 2.4) F.put(0, z, Math.min(F.w - 3, 8), 1.0, 0, () => { const len = Math.min(F.w - 3, 8); table(R, len, 0.9, 0.8, "#8f9499", { top: "#6f7478" }); for (let i = 0; i < Math.floor(len / 0.5); i++) R.b.at(-len / 2 + 0.25 + i * 0.5, 0.8, (r() - 0.5) * 0.4, 0, () => { R.b.color("#8a5a3c"); R.b.cyl(R.flat, 0, 0, 0, 0.09, 0.14, 8); R.b.color("#5d8a44"); R.b.at(0, 0.24, 0, 0, () => R.b.lathe(R.flat, [[0.02, -0.1], [0.14, 0], [0.02, 0.12]], 6, false)); }); }, 0.3);
  },
  lecture(x) { FURNISH.classroom(x); },
};

function lockers(R: Room, w: number, color: Col) {
  const b = R.b, f = R.flat, n = Math.max(2, Math.round(w / 0.38));
  b.color(color); b.box(f, -w / 2, 0.1, 0, w / 2, 1.85, 0.42, "xXYZ"); b.color("#2b2d2f"); b.box(f, -w / 2, 0, 0, w / 2, 0.1, 0.4, "Z");
  b.color(color, 0.8); for (let i = 1; i < n; i++) { const xx = -w / 2 + (i * w) / n; b.box(f, xx - 0.006, 0.1, 0.42, xx + 0.006, 1.85, 0.425, "Z"); }
  b.color("#d9dcd8"); for (let i = 0; i < n; i++) b.box(f, -w / 2 + ((i + 0.85) * w) / n - 0.015, 1.0, 0.42, -w / 2 + ((i + 0.85) * w) / n + 0.015, 1.15, 0.44, "Z");
  boxL(R, 0, 0.21, w, 0.42, 0, 1.85);
}

/**
 * Sunken raked seating in the room frame: cross aisle at the entry (y = 0, depth `ca`), rows stepping down
 * toward the front by `rise`; front pit floor at −rows·rise. Seats face −z. Aisles at the sides and centre.
 */
export function rake(x: Fx, rows: number, rise: number, o: { ca?: number; depth?: number; seat?: Col; tablet?: boolean; riser?: Col } = {}) {
  const { F, R } = x, ca = o.ca ?? 1.6, d = o.depth ?? (o.tablet ? 1.05 : 0.95), w = F.w, rm = R.mat("carpet");
  const pit = -rows * rise, ax = Math.max(1.1, Math.min(1.4, w * 0.08));
  F.run(() => {
    const b = R.b;
    for (let k = 0; k <= rows - 1; k++) {
      const y = -k * rise - pit, z1 = k === 0 ? 0 : -ca - (k - 1) * d, z0 = k === 0 ? -ca : -ca - k * d;
      // world floor: the cell floor is the pit (cell.y); this row is `y` above it
      b.color(o.riser ?? "#6f6a62", 0.9); b.box(rm, -w / 2, 0, z0, w / 2, y, z1, "Yz");
      floorL(R, -w / 2, z0, w / 2, z1, y);
      boxL(R, 0, (z0 + z1) / 2, w, z1 - z0, -1, y - 0.42);
      if (k === 0) continue;
      const runs: [number, number][] = [[-w / 2 + ax, -ax / 2], [ax / 2, w / 2 - ax]];
      for (const [xa, xb] of runs) {
        if (xb - xa < 0.6) continue;
        const sz = z1 - 0.55;
        b.color(o.seat ?? "#7a2a24"); b.box(R.flat, xa, y + 0.4, sz, xb, y + 0.47, sz + 0.48); b.box(R.flat, xa, y + 0.47, sz + 0.42, xb, y + 0.95, sz + 0.52, "xXYzZ");
        b.color("#2b2622"); const n = Math.max(1, Math.round((xb - xa) / 0.55));
        for (let q = 0; q <= n; q++) { const px = xa + ((xb - xa) * q) / n; b.box(R.flat, px - 0.025, y, sz + 0.05, px + 0.025, y + 0.66, sz + 0.45, "xXYz"); }
        if (o.tablet) { b.color("#8a6a45"); b.box(R.flat, xa, y + 0.72, sz - 0.4, xb, y + 0.75, sz - 0.1); }
        boxL(R, (xa + xb) / 2, (z0 + z1) / 2, xb - xa, z1 - z0, y, y + 0.95); // whole row solid: seats are reached from the aisles (no wedging between rows)
        for (let q = 0; q < n; q++) R.seat(xa + ((xb - xa) * (q + 0.5)) / n, y + 0.47, sz + 0.24, "tier", -1);
      }
    }
    // rail at the cross-aisle edge, except the aisles
    for (const [xa, xb] of [[-w / 2 + ax, -ax / 2], [ax / 2, w / 2 - ax]] as [number, number][]) { R.b.occ = false; R.b.color("#2b2622"); R.b.box(R.flat, xa, -pit + 0.95, -ca - 0.03, xb, -pit + 1.0, -ca + 0.03); for (const px of [xa, (xa + xb) / 2, xb]) R.b.box(R.flat, px - 0.02, -pit, -ca - 0.02, px + 0.02, -pit + 0.95, -ca + 0.02, "xXzZ"); R.b.occ = true; segL(R, xa, -ca, xb, -ca, 0.08, -pit - 0.3, -pit + 1); }
  });
  return { pit, front: -ca - (rows - 1) * d };
}

export function furnish(R: Room, P: Profile, c: Cell, use?: string, F?: Frame, text = "", flags?: Set<string>) {
  const fr = F ?? frameFor(R, c), seed = (P.seed + c.id * 7919) >>> 0, x: Fx = { R, P, c, F: fr, r: rng(seed), seed: seed % 100000, flags };
  (FURNISH[use ?? c.use] ?? FURNISH.office)(x);
  if (use !== "corridor" && use !== "none" && (use !== "lobby" || text)) topUp(x, `${use ?? c.use} ${text}`.toLowerCase());
  fr.seal();
  return x;
}

/**
 * Furniture the room's description lists that its programme did not place (a lounge's mini-kitchen, a piano, beds,
 * lockers, a TV), and — when the programme could not place much (small rooms, where the 3 m door approaches leave
 * little floor) — a scan of the free floor for pieces that fit the room's use, so no room renders empty.
 */
export function topUp(x: Fx, text: string) {
  const { F, R, P, r } = x, t = P.theme, area = F.w * F.d;
  if (area < 9) return;
  const wallRun = (len: number, fn: () => void) => { for (const wh of ["left", "right", "back"] as const) for (const tt of wh === "back" ? [-F.w * 0.3, F.w * 0.3, 0] : [-F.d * 0.55, -F.d * 0.8, -F.d * 0.35]) if (F.wallFree(wh, tt, len / 2 + 0.1, 2.0)) { const s = wh === "left" ? -1 : wh === "right" ? 1 : 0, px = wh === "back" ? tt : s * (F.w / 2 - 0.35), pz = wh === "back" ? -F.d + 0.35 : tt, ry = wh === "back" ? 0 : -s * Math.PI / 2; if (F.put(px, pz, len, 0.7, ry, () => R.b.at(0, 0, -0.0, 0, fn), 0.1)) return true; } return false; };
  // listed pieces
  if (/kitchen|kitchenette|counter, range|sink|range\b|fridge/.test(text)) wallRun(2.6, () => { counter(R, 2.4, 0.6, 0.92, t.wood, "#d8d4ca", "grain"); R.b.color("#d9dcdc"); R.b.box(R.flat, 0.9, 0.92, -0.2, 1.1, 0.95, 0.2, "Y"); R.b.color("#e8e8e4"); R.b.at(-1.55, 0, 0, 0, () => { R.b.box(R.flat, -0.35, 0, -0.3, 0.35, 1.8, 0.3, "xXYZ"); R.b.color("#9a9da0"); R.b.box(R.flat, 0.25, 0.9, 0.3, 0.28, 1.5, 0.33, "Z"); boxL(R, 0, 0, 0.7, 0.6, 0, 1.8); }); });
  if (/\bpiano\b/.test(text) && !/grand/.test(text)) { for (const wh of ["left", "right", "back"] as const) if (F.wallFree(wh, wh === "back" ? F.w * 0.25 : -F.d * 0.5, 0.9)) { F.wall(wh, wh === "back" ? F.w * 0.25 : -F.d * 0.5, () => piano(R)); break; } }
  if (/locker/.test(text)) for (const wh of ["left", "right"] as const) if (F.wallFree(wh, -F.d * 0.5, 1.0)) { F.wall(wh, -F.d * 0.5, () => lockers(R, 1.8, t.seat)); break; }
  if (/\bbeds?\b|bunk|bedroom/.test(text) && !/bedside/.test(text)) { for (const s of [-1, 1]) F.put(s * (F.w / 2 - 0.55), -F.d + 1.1, 1.0, 2.1, 0, () => bed(R, t.wood, ["#3d5a78", "#8a3b34", "#4a6a4a", "#c9a23a"][(x.seed + s + 2) % 4], false), 0.05); }
  if (/book|shel/.test(text)) for (const wh of ["left", "right", "back"] as const) { const tt = wh === "back" ? -F.w * 0.2 : -F.d * 0.45; if (F.wallFree(wh, tt, 1.3, 2.3)) { F.wall(wh, tt, () => bookcase(R, 2.4, 2.1, 0.34, t.wood)); break; } }
  // sparse: fill free floor with pieces for the use
  const lob = /^lobby/.test(text), want = lob ? Math.min(3, Math.round(area / 30)) : Math.max(2, Math.min(9, Math.round(area / 14)));
  if (F.placed.length >= want) return;
  const lounge = /lounge|common|living|commons|social|soft|sofa|couch|tv|family|parlou?r|music|reception|waiting/.test(text), office = /office|admin|staff|workstation|desk|clinic|reception desk/.test(text), study = /study|reading|library|seminar|meeting|conference|classroom|table/.test(text), store = /storage|archive|collection|stor(e|age) room/.test(text);
  const pieces: [number, number, () => void][] = [];
  const sofaSet: [number, number, () => void] = [2.5, 2.3, () => { sofa(R, 2.1, t.seat); R.b.at(0, 0, 1.0, 0, () => lowTable(R, 1.0, 0.5, t.wood)); }];
  const chairs: [number, number, () => void] = [2.4, 1.0, () => { for (const sx of [-0.6, 0.6]) R.b.at(sx, 0, 0, 0, () => sofa(R, 0.9, t.accent)); }];
  const table4: [number, number, () => void] = [1.9, 1.9, () => { table(R, 1.2, 0.8, 0.75, t.wood); for (const [cx, cz, ry] of [[-0.3, -0.7, 0], [0.3, -0.7, 0], [-0.3, 0.7, Math.PI], [0.3, 0.7, Math.PI]] as [number, number, number][]) R.b.at(cx, 0, cz, ry, () => chair(R, t.wood, t.seat)); }];
  const deskP: [number, number, () => void] = [1.6, 1.6, () => desk(R, 1.4, 0.7, t.wood, { pc: r() < 0.8, chair: t.seat, lamp: r() < 0.3 })];
  const shelf: [number, number, () => void] = [2.6, 0.8, () => stacks(R, 2.4, 2.0, "#8a8f8a", t.wood)];
  const cycle = lob ? [sofaSet, chairs] : store ? [shelf, shelf, table4] : lounge ? [sofaSet, table4, chairs] : office ? [deskP, deskP, table4] : study ? [table4, table4, chairs] : [table4, sofaSet, deskP];
  for (const p of cycle) pieces.push(p);
  let k = 0, n = F.placed.length;
  // scan positions back → front, sides alternating (an asymmetric layout per room seed)
  const sx0 = r() < 0.5 ? -1 : 1;
  for (let z = -F.d + 1.2; z < -1.0 && n < want; z += 0.6) for (const fx of [0.2, 0.8, 0.5, 0.35, 0.65]) {
    if (n >= want) break;
    const [pw, pd, fn] = pieces[k % pieces.length], xx = sx0 * (-F.w / 2 + pw / 2 + 0.4 + (F.w - pw - 0.8) * fx);
    if (Math.abs(xx) + pw / 2 > F.w / 2 - 0.05) continue;
    if (F.put(xx, z, pw, pd, 0, fn, 0.35)) { n++; k++; }
  }
}
export { stool, plant, painting };
