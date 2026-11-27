/**
 * Floor-plan kit for generated interiors: rectangular cells (rooms, corridors, halls) separated by 0.3 m walls,
 * linked by openings, with exterior windows in the building's real window rhythm, mouldings, radiators, lights,
 * galleries and signage. A template (see generic.ts) lays out cells; `render` turns them into geometry + colliders.
 */
import type { Room } from "../kit/room";
import { rect, onWall, put, door, win, sill, railing, column, stair, archHead, plaque, board, pendant, beams, type Opening, type Surf, type Col } from "../kit/parts";
import { coffers, trussRoof, radiator, floorL, painting, elevator, pilaster } from "../kit/furniture";
import type { Profile, Use } from "./profile";

export const T = 0.3;
export type Side = "n" | "s" | "w" | "e";
export type Role = "lobby" | "corridor" | "hall" | "room" | "vestibule" | "atrium";
export interface Box { x0: number; z0: number; x1: number; z1: number }
export interface Cell extends Box {
  id: number; y: number; h: number; role: Role; use: Use; name: string; num?: string;
  ops: Record<Side, Opening[]>; ext: string;
  wall?: Surf; floor?: Surf; ceil?: Surf | null; dado?: { h: number; mat: string; color: Col } | null;
  /** Keep-clear zones in world XZ (in front of openings, stair feet, …). */
  clear: Box[];
  /** Main entry: side and world coordinate along that wall. */
  entry?: { side: Side; u: number; w: number };
  /** Closed doors drawn on walls (room numbers). */
  doors: { side: Side; u: number; label: string; y?: number }[];
  /** Windows actually placed (side, u, w, h, sill relative to cell floor). */
  wins: { side: Side; u: number; w: number; h: number; sill: number }[];
  ceilFeature?: string; tall?: boolean; noWin?: string; built?: boolean;
}
interface Link { a: Cell; b: Cell; sa: Side; sb: Side; u: number; w: number; h: number; y: number; kind: "open" | "door" | "arch" | "glass" }

const STAINED: [number, number, number][] = [[1, 0.72, 0.5], [0.6, 0.78, 1.1], [1, 0.9, 0.55], [0.75, 1, 0.7], [1.05, 0.62, 0.6]];
const OPP: Record<Side, Side> = { n: "s", s: "n", w: "e", e: "w" };

export class Plan {
  cells: Cell[] = [];
  links: Link[] = [];
  /** Exterior entrance (lobby south wall) */
  entrance?: { cell: Cell; u: number; w: number; h: number };
  constructor(public R: Room, public P: Profile) {}

  cell(b: Box, role: Role, use: Use, h: number, o: Partial<Cell> = {}): Cell {
    const c: Cell = { id: this.cells.length, ...b, y: 0, h, role, use, name: "", ops: { n: [], s: [], w: [], e: [] }, ext: "", clear: [], doors: [], wins: [], ...o };
    this.cells.push(c); return c;
  }
  /** Mark exterior sides automatically from the plan bounds. */
  exterior(W: number, D: number) {
    for (const c of this.cells) {
      let e = c.ext;
      if (c.x0 <= -W / 2 + 0.01 && !e.includes("w")) e += "w";
      if (c.x1 >= W / 2 - 0.01 && !e.includes("e")) e += "e";
      if (c.z0 <= -D + 0.01 && !e.includes("n")) e += "n";
      if (c.z1 >= -0.01 && !e.includes("s")) e += "s";
      c.ext = e;
    }
  }
  link(a: Cell, b: Cell, u: number, w: number, h: number, kind: Link["kind"] = "open"): Link | null {
    let sa: Side | null = null;
    const near = (p: number, q: number) => Math.abs(p - q) < 0.06;
    if (near(a.z0 - T, b.z1)) sa = "n"; else if (near(a.z1 + T, b.z0)) sa = "s"; else if (near(a.x0 - T, b.x1)) sa = "w"; else if (near(a.x1 + T, b.x0)) sa = "e";
    if (!sa) { console.warn("plan: cells not adjacent", a.id, b.id); return null; }
    const sb = OPP[sa], y = Math.max(a.y, b.y);
    for (const [c, s] of [[a, sa], [b, sb]] as [Cell, Side][]) {
      c.ops[s].push({ u, w, y0: y - c.y, y1: y - c.y + h, r: T / 2, walk: true });
      c.clear.push(zone(c, s, u, w + 0.5, 1.5));
    }
    const L: Link = { a, b, sa, sb, u, w, h, y, kind }; this.links.push(L); return L;
  }
  /** Add an exterior entrance on cell's south wall. */
  entry(c: Cell, u: number, w = 1.9, h = 2.4) {
    c.ops.s.push({ u, w, y1: h, r: 0.35 }); c.clear.push(zone(c, "s", u, w + 0.8, 2.2)); this.entrance = { cell: c, u, w, h }; c.entry = { side: "s", u, w };
  }
  closed(c: Cell, side: Side, u: number, label: string, y = 0) { c.doors.push({ side, u, label, y }); c.clear.push(zone(c, side, u, 1.4, 0.9)); }

  // ───────────────────────── render ─────────────────────────
  render() {
    const { R, P } = this, t = P.theme;
    for (const c of this.cells) this.windows(c);
    for (const c of this.cells) {
      const isHall = c.role === "hall" || c.role === "lobby" || c.role === "atrium";
      const wall = c.wall ?? (isHall ? t.hallWall : t.wall);
      const floor = c.floor ?? (c.role === "corridor" ? t.corrFloor : isHall || c.role === "vestibule" ? t.floor : t.roomFloor);
      let ceilF = c.ceilFeature ?? (isHall ? t.ceilFeature : c.role === "room" && /acoustic/.test(t.roomCeil.mat) ? "acoustic" : "plain");
      // an open timber roof needs height: in a low room its hammer posts and braces would hang into head height
      if (ceilF === "trusses" && c.h + Math.min(0, c.y) < 5.5) { ceilF = "beams"; if (c.ceil === null) c.ceil = undefined; }
      const ceil = c.ceil !== undefined ? c.ceil : ceilF === "trusses" ? null : isHall ? t.ceil : t.roomCeil;
      const dado = c.dado !== undefined ? c.dado : wall.mat === "llenroc" || wall.mat === "boardform" || wall.mat === "brick" || wall.mat === "limestone" ? null : t.dado;
      rect(R, { x0: c.x0, z0: c.z0, x1: c.x1, z1: c.z1, y: c.y, h: c.h, wall, floor, ceil, dado: dado ?? undefined, n: c.ops.n, s: c.ops.s, w: c.ops.w, e: c.ops.e });
      this.ceiling(c, ceilF);
      if (t.crown && c.role !== "atrium") this.trim(c);
      if (P.theme.columns === "pilaster" && isHall && c.h > 4.5) this.pilasters(c, wall);
    }
    for (const L of this.links) {
      sill(R, ...gap(L), { mat: t.corrFloor.mat, color: t.corrFloor.color }, L.y);
      for (const [c, s, other] of [[L.a, L.sa, L.b], [L.b, L.sb, L.a]] as [Cell, Side, Cell][]) {
        const pointed = L.kind === "arch" && t.arch !== "none";
        put(R, c, s, L.u, () => R.b.at(0, L.y - c.y, 0, 0, () => {
          if (pointed) archHead(R, L.w, L.h, t.arch === "pointed" ? L.w * 0.7 : t.arch === "round" ? L.w / 2 : L.w * 0.22, c.wall ?? (c.role === "room" ? t.wall : t.hallWall), T / 2, 10);
          else if (L.kind === "glass") glassDoor(R, L.w, L.h, t.trim);
          else door(R, L.w, L.h, { open: true, frame: t.trim, label: other.role === "room" && other.num && c.role !== "room" ? `${other.num}  ${other.name}` : undefined });
        }));
      }
    }
    for (const c of this.cells) for (const d of c.doors) put(R, c, d.side, d.u, () => R.b.at(0, d.y ?? 0, 0, 0, () => door(R, 0.95, 2.13, { color: t.wood, frame: t.trim, label: d.label, glass: t.era === "contemporary" || t.era === "midcentury" })));
    this.fit();
    if (this.entrance) { const e = this.entrance; put(R, e.cell, "s", e.u, () => door(R, e.w, e.h, { exit: true, color: t.wood, frame: t.trim, glass: true })); R.exit([e.u, 0, e.cell.z1 - 0.8], "Exit to campus"); }
  }

  /** Windows in the building's rhythm on exterior sides (registered before the walls are drawn). */
  private windows(c: Cell) {
    const { P } = this, t = P.theme, sp = P.win.spacing;
    for (const s of c.ext as unknown as Side[]) {
      if (c.noWin?.includes(s)) continue;
      const [a, b] = s === "n" || s === "s" ? [c.x0, c.x1] : [c.z0, c.z1], len = b - a;
      const n = Math.max(len > 2.6 ? 1 : 0, Math.floor((len - 0.8) / sp));
      const floor0 = -c.y; // world floor (0) relative to the cell floor
      const tallRoom = c.h - floor0 > 6.5;
      let w = Math.min(P.win.w * (tallRoom && /gothic|romanesque|tudor/.test(t.era) ? 1.1 : 1), len / Math.max(1, n) - 0.6), sillY = floor0 + P.win.sill;
      let h = Math.min(tallRoom ? c.h - floor0 - P.win.sill - 1.4 : P.win.h, c.h - sillY - 0.45);
      if (t.era === "contemporary" && c.role !== "room") { sillY = floor0 + 0.1; h = Math.min(c.h - floor0 - 0.6, Math.max(h, 3.2)); w = Math.min(len / Math.max(1, n) - 0.3, Math.max(w, 2.4)); }
      if (w < 0.6 || h < 0.8) continue;
      for (let i = 0; i < n; i++) {
        const u = a + ((i + 0.5) * len) / n;
        const hit = c.ops[s].some((o) => Math.abs(o.u - u) < (o.w + w) / 2 + 0.35) || (c.entry?.side === s && Math.abs(c.entry.u - u) < (c.entry.w + w) / 2 + 0.4);
        if (hit) continue;
        c.ops[s].push({ u, w, y0: sillY, y1: sillY + h, r: 0.4 }); c.wins.push({ side: s, u, w, h, sill: sillY });
      }
    }
  }
  /** Draw the window fittings (after walls) + radiators. */
  private fit() {
    const { R, P } = this, t = P.theme;
    for (const c of this.cells) for (const wv of c.wins) {
      const archRise = t.arch === "pointed" ? Math.min(wv.w * 0.75, wv.h * 0.4) : t.arch === "round" ? Math.min(wv.w / 2, wv.h * 0.35) : t.arch === "tudor" ? Math.min(wv.w * 0.2, wv.h * 0.2) : 0;
      const isHall = c.role !== "room" && c.role !== "corridor";
      const tint = (c as any).stained ? STAINED[(Math.round(wv.u * 7) % 5 + 5) % 5] : undefined;
      put(R, c, wv.side, wv.u, () => win(R, wv.w, wv.h, wv.sill, { tint, arch: archRise, leaded: t.leaded, frame: t.winFrame, wall: c.wall ?? (isHall ? t.hallWall : t.wall), depth: 0.4, k: 0.85, nx: (c as any).sash ? Math.max(3, Math.round(wv.w / 0.45)) : t.era === "contemporary" ? Math.max(1, Math.round(wv.w / 1.5)) : undefined, ny: (c as any).sash ? Math.max(4, Math.round(wv.h / 0.5)) : t.era === "victorian" || t.era === "georgian" ? 2 : undefined }));
      if (t.radiators && wv.sill > 0.7 + (-c.y) && wv.sill - (-c.y) < 1.3) put(R, c, wv.side, wv.u, () => radiator(R, Math.min(wv.w, 1.6), t.era === "victorian" || t.era === "gothic" ? "#cfc8b6" : "#e4e2dc", 0.62));
    }
  }

  private ceiling(c: Cell, f: string) {
    const { R, P } = this, t = P.theme, y = c.y + c.h;
    if (f === "trusses") {
      const rise = Math.min(5, (c.x1 - c.x0) * 0.35);
      // gable walls above the eaves
      trussRoof(R, c.x0, c.x1, c.z0, c.z1, y, rise, { mat: "planks", color: "#8a6a48" }, Math.max(2, Math.round((c.z1 - c.z0) / 3.6)), "#4a3323", { hammer: c.x1 - c.x0 > 8, gables: c.wall ?? t.hallWall });
    } else if (f === "beams" && c.x1 - c.x0 < 14) beams(R, c.x0, c.z0, c.x1, c.z1, y, Math.max(2, Math.round((c.z1 - c.z0) / 2.2)), "x", 0.26, 0.2, t.wood);
    else if (f === "coffers") coffers(R, c.x0, c.z0, c.x1, c.z1, y, 2.4, 0.35, { mat: "flat", color: "#f1ece0" }, "#d9c9a0");
    else if (f === "waffle") coffers(R, c.x0, c.z0, c.x1, c.z1, y, 1.5, 0.55, { mat: "concrete", color: "#cfcbc3" });
    else if (f === "slats" && c.role !== "room") { R.b.color(t.wood); R.b.box(R.mat("slats"), c.x0 + 0.6, y - 0.12, c.z0 + 0.6, c.x1 - 0.6, y - 0.1, c.z1 - 0.6, "y"); }
  }
  /** Crown moulding + skirting, skipping openings. */
  private trim(c: Cell) {
    const { R, P } = this, t = P.theme;
    for (const s of ["n", "s", "w", "e"] as Side[]) onWall(R, c, s, (len, u) => {
      const ops = c.ops[s].map((o) => ({ ...o, u: u(o.u) }));
      R.b.color(t.trim); R.b.box(R.flat, 0, c.h - 0.18, 0, len, c.h, 0.1, "yZ"); R.b.box(R.flat, 0, c.h - 0.28, 0, len, c.h - 0.18, 0.05, "yZ");
      R.b.color(t.base);
      let x = 0; for (const o of ops.filter((o) => (o.y0 ?? 0) < 0.2).sort((a, b) => a.u - b.u)) { const a = o.u - o.w / 2 - 0.1; if (a > x) R.b.box(R.flat, x, 0, 0, a, 0.16, 0.025, "YZ"); x = o.u + o.w / 2 + 0.1; }
      if (len > x) R.b.box(R.flat, x, 0, 0, len, 0.16, 0.025, "YZ");
    });
  }
  private pilasters(c: Cell, wall: Surf) {
    const { R, P } = this;
    for (const s of ["w", "e"] as Side[]) {
      const n = Math.floor((c.z1 - c.z0) / 4);
      for (let i = 1; i < n; i++) { const z = c.z0 + ((c.z1 - c.z0) * i) / n; if (c.ops[s].some((o) => Math.abs(o.u - z) < o.w / 2 + 0.5)) continue; put(R, c, s, z, () => pilaster(R, 0, c.h - 0.3, 0.5, { mat: wall.mat === "flat" ? "flat" : wall.mat, color: wall.color }, P.theme.trim)); }
    }
  }

  /** Grid of ceiling fixtures for a cell. */
  lights(c: Cell, kind?: string, k = 2.6, spacing = 4.2) {
    const { R, P } = this, t = P.theme, isHall = c.role !== "room" && c.role !== "corridor";
    const kd = kind ?? (c.role === "corridor" ? t.lamp[2] : isHall ? t.lamp[0] : t.lamp[1]);
    const W = c.x1 - c.x0, D = c.z1 - c.z0, nx = Math.max(1, Math.round(W / spacing)), nz = Math.max(1, Math.round(D / spacing)), y = c.y + c.h;
    const drop = kd === "bar" ? Math.min(1.6, Math.max(0.9, Math.min(W, D) * 0.25)) : kd === "disc" ? 0 : Math.max(0.3, Math.min(c.h - 0.6, c.h - Math.max(2.8, Math.min(c.h * 0.55, 4.5))));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = c.x0 + ((i + 0.5) * W) / nx, z = c.z0 + ((j + 0.5) * D) / nz;
      pendant(R, x, y, z, drop, kd, k * (c.h > 6 ? 1.6 : 1), c.h > 6 ? 14 : 9, kd === "bar" ? "#fff4e6" : "#ffdcae", t.metal);
    }
  }

  /**
   * Upper-floor gallery / landing / bridge slab at height y. `rails` = world segments [xa,za,xb,zb] (railing + collider);
   * `cols` = world points where a column carries the slab.
   */
  gallery(g: Box, y: number, rails: [number, number, number, number][], cols: [number, number][] = []) {
    const { R, P } = this, t = P.theme;
    R.b.color(t.era === "contemporary" ? "#f1f0ec" : t.wood); R.b.box(R.mat(t.era === "contemporary" || t.era === "brutalist" || t.era === "midcentury" ? "concrete" : "grain"), g.x0, y - 0.32, g.z0, g.x1, y - 0.02, g.z1, "yxXzZ");
    R.b.color(t.floor.color); R.b.box(R.mat(t.floor.mat), g.x0, y - 0.02, g.z0, g.x1, y, g.z1, "Y");
    R.space.floor(g.x0, g.z0, g.x1, g.z1, y);
    for (const [xa, za, xb, zb] of rails) { const len = Math.hypot(xb - xa, zb - za); if (len < 0.2) continue; R.b.at(xa, 0, za, -Math.atan2(zb - za, xb - xa), () => rail(R, 0, len, y, t.rail, t.metal)); }
    for (const [x, z] of cols) colm(R, P, x, z, y - 0.32);
  }
}

/** A column in the theme's order. */
export function colm(R: Room, P: Profile, x: number, z: number, h: number, big = false) {
  const t = P.theme, r = big ? 0.42 : 0.24;
  if (t.columns === "square" || t.columns === "pilaster") column(R, x, z, r, h, { mat: t.era === "brutalist" ? "boardform" : t.era === "midcentury" ? "glazed" : "flat", color: t.era === "midcentury" ? (t.dado?.color as string) ?? "#c9c3b4" : t.era === "brutalist" ? "#cfcbc3" : "#e6dfd0" }, 4, true);
  else if (t.columns === "octagon") { R.b.color("#c9c5ba"); R.b.cyl(R.mat("limestone"), x, 0, z, r * 1.15, h, 8, { smooth: false }); R.b.color("#b9b3a6"); R.b.cyl(R.flat, x, h - 0.3, z, r * 1.5, 0.3, 8, { smooth: false, r1: r * 1.15 }); R.space.circle(x, z, r * 1.15, -1, h); }
  else if (t.columns === "round") column(R, x, z, r, h, { mat: t.era === "beaux" ? "marble" : "flat", color: t.era === "beaux" ? "#efe9dc" : t.era === "contemporary" ? "#e9e9e6" : "#d9d2c0" }, 14);
  else column(R, x, z, r, h, { mat: "flat", color: "#e6dfd0" }, 4, true);
}
/** Railing in the theme's style along local x (wall frame), with collider. */
export function rail(R: Room, x0: number, x1: number, y: number, kind: string, metal: Col) {
  const b = R.b, len = x1 - x0;
  if (kind === "glass") {
    b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), x0, y + 0.05, -0.012, x1, y + 1.05, 0.012, "zZ");
    b.color("#b9bcc0"); b.box(R.flat, x0, y + 1.05, -0.03, x1, y + 1.1, 0.03); b.color("#8f9499"); b.box(R.flat, x0, y, -0.03, x1, y + 0.05, 0.03, "YzZ"); b.occ = true;
    const a = b.world(x0, 0, 0), c = b.world(x1, 0, 0); R.space.seg(a[0], a[2], c[0], c[2], 0.1, y - 0.3, y + 1.1);
  } else if (kind === "wood") {
    b.color("#5e3f27"); b.box(R.mat("grain"), x0, y + 0.95, -0.05, x1, y + 1.05, 0.05);
    const n = Math.max(2, Math.round(len / 0.14)); b.occ = false; b.color("#6b4a30");
    for (let i = 0; i <= n; i++) { const x = x0 + (len * i) / n; b.box(R.flat, x - 0.022, y, -0.022, x + 0.022, y + 0.95, 0.022, "xXzZ"); }
    b.box(R.flat, x0, y, -0.04, x1, y + 0.06, 0.04, "YzZ"); b.occ = true;
    const a = b.world(x0, 0, 0), c = b.world(x1, 0, 0); R.space.seg(a[0], a[2], c[0], c[2], 0.1, y - 0.3, y + 1.05);
  } else railing(R, x0, x1, y, { color: kind === "iron" ? "#2b2622" : metal, h: 1.05 });
}
/** Glazed door / storefront in a wall opening (local wall frame). */
export function glassDoor(R: Room, w: number, h: number, frame: Col) {
  const b = R.b; b.color(frame); b.box(R.flat, -w / 2 - 0.05, 0, -0.02, -w / 2, h + 0.05, 0.04, "xXZ"); b.box(R.flat, w / 2, 0, -0.02, w / 2 + 0.05, h + 0.05, 0.04, "xXZ"); b.box(R.flat, -w / 2, h, -0.02, w / 2, h + 0.05, 0.04, "yZ");
}

/** Wall zone (world box) in front of an opening on a cell side. */
export function zone(c: Box, s: Side, u: number, w: number, d: number): Box {
  if (s === "n") return { x0: u - w / 2, x1: u + w / 2, z0: c.z0, z1: c.z0 + d };
  if (s === "s") return { x0: u - w / 2, x1: u + w / 2, z0: c.z1 - d, z1: c.z1 };
  if (s === "w") return { x0: c.x0, x1: c.x0 + d, z0: u - w / 2, z1: u + w / 2 };
  return { x0: c.x1 - d, x1: c.x1, z0: u - w / 2, z1: u + w / 2 };
}
function gap(L: Link): [number, number, number, number] {
  const a = L.a, half = L.w / 2;
  if (L.sa === "n") return [L.u - half, a.z0 - T, L.u + half, a.z0];
  if (L.sa === "s") return [L.u - half, a.z1, L.u + half, a.z1 + T];
  if (L.sa === "w") return [a.x0 - T, L.u - half, a.x0, L.u + half];
  return [a.x1, L.u - half, a.x1 + T, L.u + half];
}
export function overlaps(a: Box, b: Box) { return a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0; }

// ───────────────────────── signage ─────────────────────────
/** Building name + dedication plaque (real built year), directory with real uses/departments, notice board. */
export function signage(plan: Plan, lobby: Cell, o: { nameSide?: Side; dirSide?: Side } = {}) {
  const { R, P } = plan, t = P.theme, st = { font: t.sign.font, ink: t.sign.ink, bg: t.sign.bg };
  const free = (s: Side, want: number, w: number) => { // find a wall position free of openings
    const [a, b] = s === "n" || s === "s" ? [lobby.x0, lobby.x1] : [lobby.z0, lobby.z1];
    const cands = [want, a + (b - a) * 0.25, a + (b - a) * 0.75, a + (b - a) * 0.5, a + 1.2 + w / 2, b - 1.2 - w / 2];
    for (const u of cands) if (u - w / 2 > a + 0.3 && u + w / 2 < b - 0.3 && !lobby.ops[s].some((op) => Math.abs(op.u - u) < op.w / 2 + w / 2 + 0.3 && (op.y0 ?? 0) < 2.6) && !lobby.doors.some((d) => d.side === s && Math.abs(d.u - u) < w / 2 + 0.8)) return u;
    return null;
  };
  const ns = o.nameSide ?? "n", ds = o.dirSide ?? (lobby.x1 - lobby.x0 > 9 ? "n" : "w");
  const nameLines: (string | [string, number])[] = [[P.name, 1.2]];
  if (P.year) nameLines.push(`Erected ${P.year}`);
  // signs only where real buildings have them: dedication tablets in older halls (when the year is known), donor
  // lettering in some new ones, directories in multi-storey academic buildings; never in houses or plant rooms
  const sd = (P.seed >>> 3) % 100, old = /gothic|romanesque|tudor|victorian|beaux|georgian|deco/.test(t.era), modern = /midcentury|brutalist|contemporary/.test(t.era);
  const named = t.era !== "house" && t.era !== "industrial" && ((old && !!P.year && sd < 60) || (modern && sd < 35));
  const directory = t.era !== "house" && t.era !== "industrial" && P.floors >= 2 && sd % 3 !== 0;
  const un = named ? free(ns, (lobby.x0 + lobby.x1) / 2 - 2.5, 2.4) : null;
  if (un !== null && modern) put(R, lobby, ns, un, () => plaque(R, [[P.name.toUpperCase(), 1]], 0, 2.6, 0.32, { font: "sans", px: 46, ink: t.sign.bg === "#2c2e30" ? "#3a3d40" : "#2b2e31", bg: (lobby.wall ?? t.hallWall).color as string, bold: true }, null));
  else if (un !== null) put(R, lobby, ns, un, () => plaque(R, nameLines, 0, 2.0, P.year ? 0.62 : 0.42, { ...st, px: 46, border: t.sign.ink }, t.sign.frame));
  // directory: floors + uses
  const useName: Partial<Record<Use, string>> = { classroom: "Classrooms", lecture: "Lecture hall", seminar: "Seminar rooms", lab: "Laboratories", computer: "Computer lab", studio: "Design studios", artstudio: "Art studios", library: "Library", reading: "Reading room", office: "Offices", lounge: "Lounge", dorm: "Student rooms", dining: "Dining", cafe: "Café", gallery: "Galleries", chapel: "Chapel", gym: "Gymnasium", theatre: "Theatre", music: "Music rooms", store: "Store", clinic: "Clinic", plant: "Plant room" };
  const lines: (string | [string, number])[] = [[P.short.toUpperCase(), 0.9], ["Directory", 0.75]];
  for (const d of P.depts.slice(0, 5)) lines.push(d);
  const fl = Math.min(P.floors, 7), order = P.uses.filter((u) => useName[u]);
  for (let f = fl; f >= 1; f--) lines.push(`Floor ${f}  ·  ${useName[order[(f - 1) % Math.max(1, order.length)]] ?? "Offices"}`);
  if (P.floors > 7) lines.splice(lines.length - fl, 0, `Floors 8–${P.floors}  ·  Offices`);
  const ud = !directory ? null : free(ds, ds === "n" ? (lobby.x0 + lobby.x1) / 2 + 2.6 : (lobby.z0 + lobby.z1) / 2, 1.4);
  if (ud !== null) put(R, lobby, ds, ud, () => plaque(R, lines, 0, 1.65, Math.min(1.5, 0.16 * lines.length + 0.2), { ...st, px: 30, align: "left", gap: 0.45 }, t.sign.frame ?? "#3a3d40"));
  // elevator in modern buildings with several floors
  if (P.floors >= 3 && /midcentury|brutalist|contemporary|deco/.test(t.era)) {
    const s: Side = ds === "w" ? "e" : "w", ue = free(s, lobby.z0 + 1.6, 2.2);
    if (ue !== null) put(R, lobby, s, ue, () => elevator(R, 0, t.metal));
  }
  // a portrait or landscape in older halls
  // a landscape in some older halls (no portraits: we never depict real people)
  if (/gothic|victorian|beaux|georgian|tudor|romanesque/.test(t.era) && sd % 2 === 0) {
    const s: Side = "e", up = free(s, (lobby.z0 + lobby.z1) / 2 + 1.5, 1.4);
    if (up !== null && lobby.h > 3.6) put(R, lobby, s, up, () => painting(R, 0, 2.1, 1.0, P.seed % 101, { kind: "landscape", aspect: 1.4, light: false }));
  }
}

/** Straight stair that registers keep-clear zones at both ends (local frame as kit `stair`). */
export function stairUp(plan: Plan, c: Cell, x: number, zStart: number, w: number, rise: number) {
  const { R, P } = plan, run = rise * 1.62;
  R.b.at(x, c.y, zStart, 0, () => stair(R, w, rise, run, { color: P.theme.stair.color, mat: P.theme.stair.mat, rail: P.theme.metal, sides: "lr" }));
  c.clear.push({ x0: x - w / 2 - 0.4, x1: x + w / 2 + 0.4, z0: zStart - run - 0.3, z1: zStart + 1.6 });
  return run;
}
export { floorL };
