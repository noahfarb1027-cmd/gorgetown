/**
 * Floor-plan kit for generated interiors: rectangular cells (rooms, corridors, halls) separated by 0.3 m walls,
 * linked by openings, with exterior windows in the building's real window rhythm, mouldings, radiators, lights,
 * galleries and signage. A template (see generic.ts) lays out cells; `render` turns them into geometry + colliders.
 */
import { moodLamp } from "../kit/mood";
import type { Room } from "../kit/room";
import { rect, onWall, put, door, win, sill, railing, column, stair, archHead, plaque, board, pendant, beams, boxL, type Opening, type Surf, type Col } from "../kit/parts";
import { coffers, trussRoof, radiator, floorL, painting, elevator, pilaster } from "../kit/furniture";
import type { Profile, Use } from "./profile";

export const T = 0.3;
const lum2 = (c: string) => { const n = parseInt(c.slice(1), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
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
    const dw = (this.P.theme as { door?: { w: number } }).door?.w ?? w; if (dw > w && c.x1 - c.x0 > dw + 3 && u - dw / 2 > c.x0 + 0.6 && u + dw / 2 < c.x1 - 0.6) w = dw; // a wider pair of doors in some buildings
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
      const roomCF = (t as { roomCF?: string }).roomCF;
      let ceilF = c.ceilFeature ?? (isHall ? t.ceilFeature : c.role === "room" ? roomCF ?? (/acoustic/.test(t.roomCeil.mat) ? "acoustic" : "plain") : c.role === "corridor" && roomCF ? (roomCF === "exposed" || roomCF === "acoustic" ? roomCF : "plain") : "plain");
      // an open timber roof needs height: in a low room its hammer posts and braces would hang into head height
      if (ceilF === "trusses" && c.h + Math.min(0, c.y) < 5.5) { ceilF = "beams"; if (c.ceil === null) c.ceil = undefined; }
      if (ceilF === "tin" && (c.x1 - c.x0) * (c.z1 - c.z0) > 170) ceilF = "plain";
      if (ceilF === "exposed" && c.h + Math.min(0, c.y) < 3.0) ceilF = "plain";
      const ceil = c.ceil !== undefined ? c.ceil : ceilF === "trusses" ? null : ceilF === "acoustic" ? { mat: "acoustic", color: (isHall ? t.ceil : t.roomCeil).mat === "acoustic" ? (isHall ? t.ceil : t.roomCeil).color : "#efeee8" } : ceilF === "exposed" ? { mat: "concrete", color: (t as { exposedCol?: string }).exposedCol ?? "#5a5e62" } : ceilF === "tin" ? { mat: "flat", color: "#ebe7dc" } : isHall ? t.ceil : t.roomCeil;
      if (c.ceil === undefined && ceil && (ceilF === "acoustic" || ceilF === "exposed" || ceilF === "tin")) c.ceil = ceil;
      const dado = c.dado !== undefined ? c.dado : wall.mat === "llenroc" || wall.mat === "boardform" || wall.mat === "brick" || wall.mat === "limestone" ? null : t.dado;
      rect(R, { x0: c.x0, z0: c.z0, x1: c.x1, z1: c.z1, y: c.y, h: c.h, wall, floor, ceil, dado: dado ?? undefined, n: c.ops.n, s: c.ops.s, w: c.ops.w, e: c.ops.e });
      this.ceiling(c, ceilF);
      this.trim(c, wall, dado);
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
    for (const c of this.cells) for (const d of c.doors) put(R, c, d.side, d.u, () => R.b.at(0, d.y ?? 0, 0, 0, () => door(R, 0.95, 2.13, { color: (t as { doorCol?: string }).doorCol ?? t.wood, frame: t.trim, label: d.label, glass: t.era === "contemporary" || t.era === "midcentury" })));
    this.fit();
    for (const c of this.cells) this.details(c);
    if (this.entrance) { const e = this.entrance, dd = (t as { door?: { style: "glazed" | "storefront" | "solid"; color: string } }).door; put(R, e.cell, "s", e.u, () => door(R, e.w, e.h, { exit: true, color: dd?.color ?? t.wood, frame: dd?.style === "storefront" ? dd.color : t.trim, glass: true, style: dd?.style })); R.exit([e.u, 0, e.cell.z1 - 0.8], "Exit to campus"); this.entryDress(e.cell, e.u, e.w); }
  }

  /**
   * What hangs beside a building's front door, inside (per building): a notice board, a framed campus poster, a
   * directory panel, coat hooks, a donor plaque, or nothing — plus a coloured entrance mat. Wall-mounted only (no
   * colliders), clear of the door's approach.
   */
  private entryDress(c: Cell, u: number, w: number) {
    const { R, P } = this, t = P.theme, k = (t as { entryDress?: number }).entryDress ?? 0, b = R.b;
    const mat = (["#3a3d40", "#5a1f22", "#2f4a3a", "#6b5440", "#2f3a4a"] as Col[])[(P.seed >>> 4) % 5];
    R.b.color(mat); b.occ = false; b.box(R.mat("carpet"), u - w / 2 - 0.2, c.y + 0.004, c.z1 - 1.5, u + w / 2 + 0.2, c.y + 0.012, c.z1 - 0.05, "Y"); b.occ = true;
    const side = (P.seed >>> 9) & 1 ? 1 : -1, off = w / 2 + 1.1 + ((P.seed >>> 11) % 3) * 0.35;
    for (const sd of [side, -side]) {
      const uu = u + sd * off; if (uu - 0.9 < c.x0 + 0.3 || uu + 0.9 > c.x1 - 0.3 || c.ops.s.some((o) => o !== undefined && Math.abs(o.u - u) > 0.05 && Math.abs(o.u - uu) < o.w / 2 + 1.0)) continue;
      if (k < 5) put(R, c, "s", uu, () => boxL(R, 0, 0.09, 1.7, 0.18, 0, 2.3)); // walkers keep off what hangs on the wall
      put(R, c, "s", uu, () => {
        if (k === 0) board(R, 0, 1.5, 1.4, 0.9, "cork", P.seed);
        else if (k === 1) painting(R, 0, 1.6, 0.9, P.seed, { kind: "landscape", aspect: 1.4, frame: t.trim });
        else if (k === 2) plaque(R, [[P.short, 1.1], ["Directory", 0.7], ...P.depts.slice(0, 3).map((d) => [d, 0.55] as [string, number])], 0, 1.6, 0.85, { ...t.sign, px: 30 } as never, t.sign.frame);
        else if (k === 3) { b.color(t.metal); b.box(R.flat, -0.7, 1.62, 0, 0.7, 1.68, 0.04, "xXyYZ"); for (let i = 0; i < 5; i++) b.box(R.flat, -0.6 + i * 0.3 - 0.015, 1.5, 0.02, -0.6 + i * 0.3 + 0.015, 1.65, 0.12, "xXyYZ"); }
        else if (k === 4) plaque(R, [P.name, P.year ? `${P.year}` : ""].filter(Boolean) as string[], 0, 1.55, 0.45, { font: "serif", px: 36, ink: "#3a2c18", bg: "#c9a35a" }, "#8a6f3c");
      });
      break;
    }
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
      let nn = n;
      if ((c as any).tallWin) { w = Math.min(w, 0.95); sillY = floor0 + Math.min(P.win.sill, 0.6); h = Math.max(h, Math.min(c.h - floor0 - sillY + floor0 - 0.5, 4.8)); nn = Math.max(n, Math.floor((len - 0.8) / Math.max(1.6, sp * 0.6))); }
      if (w < 0.6 || h < 0.8) continue;
      for (let i = 0; i < nn; i++) {
        const u = a + ((i + 0.5) * len) / nn;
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
      put(R, c, wv.side, wv.u, () => win(R, wv.w, wv.h, wv.sill, { block: !!(c as any).glassBlock, tint, arch: archRise, leaded: t.leaded, frame: t.winFrame, wall: c.wall ?? (isHall ? t.hallWall : t.wall), depth: 0.4, k: 0.85, nx: (c as any).sash ? Math.max(3, Math.round(wv.w / 0.45)) : t.era === "contemporary" ? Math.max(1, Math.round(wv.w / 1.5)) : undefined, ny: (c as any).sash ? Math.max(4, Math.round(wv.h / 0.5)) : t.era === "victorian" || t.era === "georgian" ? 2 : undefined }));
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
    else if (f === "tin") coffers(R, c.x0, c.z0, c.x1, c.z1, y, 0.61, 0.035, { mat: "polish", color: "#e4e0d4" });
    else if (f === "exposed") {
      // open structure: steel joists across the short span, a round supply duct and a cable tray along the long one
      const b = R.b, dark = lum2((t as { exposedCol?: string }).exposedCol ?? "#5a5e62") < 0.5, W = c.x1 - c.x0, D = c.z1 - c.z0, alongX = W >= D;
      b.occ = false; b.color(dark ? "#2f3236" : "#c9c6be");
      const span = alongX ? D : W, len = alongX ? W : D, n = Math.max(2, Math.round(len / 1.8));
      for (let i = 1; i < n; i++) { const v = (alongX ? c.x0 : c.z0) + (i * len) / n; if (alongX) b.box(R.flat, v - 0.05, y - 0.42, c.z0, v + 0.05, y, c.z1, "xXy"); else b.box(R.flat, c.x0, y - 0.42, v - 0.05, c.x1, y, v + 0.05, "zZy"); }
      b.color(dark ? "#8f9499" : "#b9bcc0");
      const off = span * (0.25 + ((c.id * 37) % 10) / 40), dy = y - 0.75;
      if (span > 3.2) { if (alongX) b.tube(R.flat, [c.x0 + 0.3, dy, c.z0 + off], [c.x1 - 0.3, dy, c.z0 + off], 0.22, 10); else b.tube(R.flat, [c.x0 + off, dy, c.z0 + 0.3], [c.x0 + off, dy, c.z1 - 0.3], 0.22, 10); }
      b.color("#6f7478"); if (span > 4) { const o2 = span - off * 0.8; if (alongX) b.box(R.flat, c.x0 + 0.2, y - 0.6, c.z0 + o2 - 0.15, c.x1 - 0.2, y - 0.55, c.z0 + o2 + 0.15, "yYzZ"); else b.box(R.flat, c.x0 + o2 - 0.15, y - 0.6, c.z0 + 0.2, c.x0 + o2 + 0.15, y - 0.55, c.z1 - 0.2, "yYxX"); }
      b.occ = true;
    }
    else if (f === "slats" && c.role !== "room") { R.b.color(t.wood); R.b.box(R.mat("slats"), c.x0 + 0.6, y - 0.12, c.z0 + 0.6, c.x1 - 0.6, y - 0.1, c.z1 - 0.6, "y"); }
  }
  /**
   * Mouldings by era: crown (where the theme has one), a skirting on every plastered or panelled wall (timber base in
   * older buildings, a dark rubber cove base in modern ones), a chair rail in Victorian/Georgian rooms without a dado.
   */
  private trim(c: Cell, wall: Surf, dado: { h: number; mat: string; color: Col } | null | undefined) {
    const { R, P } = this, t = P.theme, modern = /midcentury|brutalist|contemporary|industrial/.test(t.era);
    const bare = /llenroc|limestone|brick|boardform|sandstone/.test(wall.mat) && !dado;
    const crown = t.crown && c.role !== "atrium", rail = !dado && /victorian|georgian|house/.test(t.era) && c.role !== "atrium";
    const bh = modern ? 0.1 : t.era === "house" || t.era === "georgian" ? 0.2 : 0.17;
    for (const s of ["n", "s", "w", "e"] as Side[]) onWall(R, c, s, (len, u) => {
      const ops = c.ops[s].map((o) => ({ ...o, u: u(o.u) }));
      if (crown) { R.b.color(t.trim); R.b.box(R.flat, 0, c.h - 0.18, 0, len, c.h, 0.1, "yZ"); R.b.box(R.flat, 0, c.h - 0.28, 0, len, c.h - 0.18, 0.05, "yZ"); }
      const runs = (y: number, fn: (a: number, b: number) => void) => { let x = 0; for (const o of ops.filter((o) => (o.y0 ?? 0) < y && o.y1 > y - 0.1).sort((a, b) => a.u - b.u)) { const a = o.u - o.w / 2 - 0.1; if (a > x) fn(x, a); x = Math.max(x, o.u + o.w / 2 + 0.1); } if (len > x) fn(x, len); };
      if (!bare) runs(0.1, (a, b) => {
        if (modern) { R.b.color("#3a3836"); R.b.box(R.flat, a, 0, 0, b, bh, 0.012, "YZ"); }
        else { R.b.color(t.base); R.b.box(R.flat, a, 0, 0, b, bh, 0.022, "YZ"); R.b.color(t.base, 1.15); R.b.box(R.flat, a, bh, 0, b, bh + 0.025, 0.032, "yYZ"); }
      });
      if (rail) runs(0.9, (a, b) => { R.b.color(t.trim); R.b.box(R.flat, a, 0.86, 0, b, 0.92, 0.035, "yYZ"); });
    });
  }
  /**
   * Building-services details real rooms have, by role and era: exit signs over the doors out of rooms, light switches
   * beside doorways, a fire-extinguisher cabinet and pull station in corridors and halls, supply diffusers in
   * suspended ceilings.
   */
  private details(c: Cell) {
    const { R, P } = this, t = P.theme, b = R.b, house = t.era === "house";
    if (c.built) return;
    const free = (s: Side, want: number, w: number) => {
      const [a, z] = s === "n" || s === "s" ? [c.x0, c.x1] : [c.z0, c.z1];
      for (const u of [want, a + (z - a) * 0.3, a + (z - a) * 0.7, a + (z - a) * 0.5]) if (u - w / 2 > a + 0.4 && u + w / 2 < z - 0.4 && !c.ops[s].some((o) => Math.abs(o.u - u) < o.w / 2 + w / 2 + 0.25 && (o.y0 ?? 0) < 2.4) && !c.doors.some((d) => d.side === s && Math.abs(d.u - u) < w / 2 + 0.8) && !c.clear.some((q) => q.x0 < (s === "e" ? c.x1 : s === "w" ? c.x0 + 0.5 : u + w / 2) && q.x1 > (s === "w" ? c.x0 : s === "e" ? c.x1 - 0.5 : u - w / 2) && q.z0 < (s === "s" ? c.z1 : s === "n" ? c.z0 + 0.5 : u + w / 2) && q.z1 > (s === "n" ? c.z0 : s === "s" ? c.z1 - 0.5 : u - w / 2))) return u;
      return null;
    };
    // light switch beside every walk-through opening (latch side), exit sign over doors leading out of rooms
    let exitSigns = 0;
    for (const s of ["n", "s", "w", "e"] as Side[]) for (const o of c.ops[s]) {
      if (!o.walk || (o.y0 ?? 0) > 0.05 || o.w > 3.2) continue;
      put(R, c, s, o.u, () => { b.color("#efede6"); b.box(R.flat, o.w / 2 + 0.16, 1.15, 0, o.w / 2 + 0.24, 1.27, 0.012, "xXyYZ"); b.color("#d9d6cc"); b.box(R.flat, o.w / 2 + 0.19, 1.19, 0.012, o.w / 2 + 0.21, 1.23, 0.022, "xXyYZ"); });
      if (!house && c.role === "room" && exitSigns < 1 && o.y1 < c.h - 0.5) { exitSigns++; put(R, c, s, o.u, () => exitSign(R, o.y1 + 0.28)); }
    }
    // corridor / hall safety kit
    // (which wall and where varies per building and cell; halls and lobbies often keep it out of the main view)
    const hv = ((P.seed >>> 3) + c.id * 2654435761) >>> 0, hr = (k: number) => ((hv >>> (k * 4)) & 15) / 15;
    if (!house && (c.role === "corridor" || ((c.role === "lobby" || c.role === "hall") && hr(0) < 0.55)) && c.x1 - c.x0 > 2 && c.z1 - c.z0 > 2) {
      const sides: Side[] = c.x1 - c.x0 > c.z1 - c.z0 ? (hv & 256 ? ["s", "n"] : ["n", "s"]) : (hv & 256 ? ["e", "w"] : ["w", "e"]);
      for (const s of sides) {
        const [a, z] = s === "n" || s === "s" ? [c.x0, c.x1] : [c.z0, c.z1], u = free(s, a + (z - a) * (0.15 + 0.7 * hr(1)), 1.2);
        if (u === null) continue;
        put(R, c, s, u, () => { extinguisherCab(R); pullStation(R, 0.55); });
        break;
      }
    }
    // supply-air diffusers in suspended acoustic ceilings
    const ceil = c.ceil !== undefined ? c.ceil : c.role === "room" ? t.roomCeil : t.ceil;
    if (ceil && ceil.mat === "acoustic" && c.h + Math.min(0, c.y) < 6) {
      const y = c.y + c.h - 0.004, W = c.x1 - c.x0, D = c.z1 - c.z0, nx = Math.max(1, Math.floor(W / 4.8)), nz = Math.max(1, Math.floor(D / 4.8));
      b.occ = false;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const x = Math.round((c.x0 + ((i + 0.5) * W) / nx + 1.2) / 0.6) * 0.6 - 0.3, z = Math.round((c.z0 + ((j + 0.5) * D) / nz + 1.2) / 0.6) * 0.6 - 0.3;
        if (x < c.x0 + 0.4 || x > c.x1 - 0.4 || z < c.z0 + 0.4 || z > c.z1 - 0.4) continue;
        for (let k = 0; k < 3; k++) { const r = 0.29 - k * 0.075; b.color(k % 2 ? "#cfcdc6" : "#efeee9"); b.box(R.flat, x - r, y - 0.012 - k * 0.012, z - r, x + r, y - k * 0.012, z + r, k ? "y" : "yxXzZ"); }
      }
      b.occ = true;
    }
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
    // the photographed fixture type wins over the era default (troffer grid, pendants, downlights, chandeliers, track)
    const ml = moodLamp(R.mood, c.y < -0.4), k0 = kind ?? (c.role === "corridor" ? t.lamp[2] : isHall ? t.lamp[0] : t.lamp[1]);
    const kd = ml && /^(globe|lantern|shade|disc|bar)$/.test(k0) ? (ml === "lantern" && c.h < 4 ? "globe" : ml) : k0;
    if (ml === "disc" && R.mood?.ceil === "track") spacing *= 0.75;
    if (R.mood?.ceil === "skylight" && R.mood.real && isHall && c.h >= 3.4 && c.y > -0.4 && !R.b.lights.some((l) => l.lambert && l.dir && l.dir[1] < -0.8)) skylight(R, c);
    const W = c.x1 - c.x0, D = c.z1 - c.z0, nx = Math.max(1, Math.round(W / spacing)), nz = Math.max(1, Math.round(D / spacing)), y = c.y + c.h;
    const drop = kd === "bar" ? Math.min(1.6, Math.max(0.9, Math.min(W, D) * 0.25)) : kd === "disc" ? 0 : Math.max(0.3, Math.min(c.h - 0.6, c.h - Math.max(2.8, Math.min(c.h * 0.55, 4.5))));
    const ceil = c.ceil !== undefined ? c.ceil : isHall ? t.ceil : t.roomCeil, grid = ceil?.mat === "acoustic" && (kd === "bar" || kd === "disc") && c.h + Math.min(0, c.y) < 6;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = c.x0 + ((i + 0.5) * W) / nx, z = c.z0 + ((j + 0.5) * D) / nz;
      if (grid) troffer(R, Math.round(x / 0.6 - 0.5) * 0.6 + 0.3, y, Math.round(z / 0.6) * 0.6, k, kd === "bar" ? "#fff4e6" : "#ffe6c4");
      else {
        // never hang a fixture into head height over a gallery / landing below it
        const fy = Math.max(...[[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]].map(([ox, oz]) => R.space.floorAt(x + ox, z + oz, y - 0.2))), dr = kd === "disc" || kd === "bar" ? drop : Math.min(drop, y - fy - 2.6);
        // reach: a fixture in a tall space must light the floor under it (a 14 m range from a 13 m atrium roof left
        // Klarman's floor almost unlit at night: scripts/qa/interior_light.cjs)
        const reach = (d: number) => (c.h > 6 ? Math.max(14, y - d - fy + 8) : 9);
        if (dr < 0.3 && kd !== "disc" && kd !== "bar") pendant(R, x, y, z, 0, "disc", k, reach(0), "#ffdcae", t.metal);
        else { const d1 = kd === "bar" ? Math.min(dr, Math.max(0.05, y - fy - 2.5)) : dr; pendant(R, x, y, z, d1, kd, k * (c.h > 6 ? 1.6 : 1), reach(d1), kd === "bar" ? "#fff4e6" : "#ffdcae", t.metal); }
      }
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
  // the side panels / rails end at the landing: keep upper-level walkers off their top ends
  const S = R.space, zt = zStart - run, yt = c.y + rise;
  for (const sx of [-1, 1]) { const ex = x + sx * w / 2; S.box(ex - 0.12, zt - 0.3, ex + 0.12, zt + 0.25, yt - 0.3, yt + 1.4); }
  return run;
}
export { floorL };

/** Illuminated EXIT sign (red letters, NYS style) above a door head at height y (local wall frame). */
export function exitSign(R: Room, y: number) {
  const b = R.b; b.occ = false; b.color("#efede6"); b.box(R.flat, -0.19, y - 0.11, 0, 0.19, y + 0.11, 0.06, "xXyYZ");
  const lb = R.label("EXIT", { font: "sans", bold: true, px: 40, ink: "#e0281e", bg: "#f6f3ec", pad: 10 });
  R.sign(lb, 0, y, 0.062, 0.15, [[1.25, 1.2, 1.15], [1.6, 1.5, 1.4]]); b.occ = true;
}
/** Recessed fire-extinguisher cabinet with a glazed door and the red cylinder inside (local wall frame). */
export function extinguisherCab(R: Room) {
  const b = R.b, f = R.flat; b.color("#e9e7e1"); b.box(f, -0.24, 0.95, 0, 0.24, 1.72, 0.06, "xXyYZ");
  b.color("#b5332e"); b.cyl(f, 0, 1.03, 0.03, 0.05, 0.48, 10, { top: true }); b.color("#2b2622"); b.box(f, -0.02, 1.51, 0.02, 0.02, 1.6, 0.05, "xXzZ");
  b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), -0.21, 0.98, 0.058, 0.21, 1.69, 0.062, "Z"); b.occ = true;
  const lb = R.label("FIRE EXTINGUISHER", { font: "sans", bold: true, px: 26, ink: "#ffffff", bg: "#b5332e", pad: 8 });
  R.sign(lb, 0, 1.84, 0.01, 0.07);
}
/** Red manual fire-alarm pull station at x (local wall frame). */
export function pullStation(R: Room, x: number) {
  const b = R.b; b.color("#c62a20"); b.box(R.flat, x - 0.07, 1.12, 0, x + 0.07, 1.32, 0.05, "xXyYZ"); b.color("#f4f1ea"); b.box(R.flat, x - 0.04, 1.17, 0.05, x + 0.04, 1.22, 0.06, "xXyYZ");
}

/** Recessed 2 × 4 ft troffer in a suspended-ceiling grid (centre on a 0.6 m grid line), parabolic louvre look. */
export function troffer(R: Room, x: number, y: number, z: number, k: number, color: Col) {
  const b = R.b, f = R.flat; b.occ = false;
  b.color("#e6e5e0"); b.box(f, x - 0.3, y - 0.012, z - 0.6, x + 0.3, y, z + 0.6, "y");
  b.glow([2.1, 2.1, 2.0], [2.5, 2.45, 2.3]); b.box(f, x - 0.27, y - 0.008, z - 0.57, x + 0.27, y - 0.006, z + 0.57, "y"); b.glow(null);
  b.color("#d6d5cf"); for (const u of [-0.09, 0.09]) b.box(f, x + u - 0.008, y - 0.03, z - 0.57, x + u + 0.008, y - 0.006, z + 0.57, "xXy"); for (let i = -3; i <= 3; i++) b.box(f, x - 0.27, y - 0.03, z + i * 0.16 - 0.006, x + 0.27, y - 0.006, z + i * 0.16 + 0.006, "yzZ");
  b.occ = true;
  R.lamp([x, y - 0.4, z], color, k * 1.2, 9, { size: 0.6, down: 0.6 });
}

/** A daylit ceiling light well (mood ceil = skylight): glazed panel just under the ceiling + downward daylight. */
function skylight(R: Room, c: Cell) {
  const W = c.x1 - c.x0, D = c.z1 - c.z0, w = Math.min(W * 0.5, 10), d = Math.min(D * 0.5, 14), cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2, y = c.y + c.h - 0.03, b = R.b;
  b.occ = false; b.glow([1.45, 1.6, 1.85], [0.03, 0.045, 0.09]); b.box(R.flat, cx - w / 2, y - 0.01, cz - d / 2, cx + w / 2, y, cz + d / 2, "y"); b.glow(null);
  b.color("#d9d9d4"); for (let x = cx - w / 2; x <= cx + w / 2 + 0.01; x += w / Math.max(1, Math.round(w / 1.8))) b.box(R.flat, x - 0.04, y - 0.12, cz - d / 2, x + 0.04, y - 0.005, cz + d / 2, "yxX");
  b.box(R.flat, cx - w / 2 - 0.15, y - 0.2, cz - d / 2 - 0.15, cx + w / 2 + 0.15, y - 0.005, cz - d / 2, "yzZ"); b.box(R.flat, cx - w / 2 - 0.15, y - 0.2, cz + d / 2, cx + w / 2 + 0.15, y - 0.005, cz + d / 2 + 0.15, "yzZ");
  b.occ = true;
  R.daylight([cx, y - 0.1, cz], [0, -1, 0], w, d, 0.55, false);
}
