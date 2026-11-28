/**
 * Signature-feature vocabulary: maps the phrases real-life interior specs use ("cast-iron stack tiers",
 * "gold mosaic apse", "Tiffany-designed brass chandeliers", "exposed concrete waffle slab", "pool lanes"…) to geometry.
 * Two phases: `prepare` (cell configuration before the plan renders: ceilings, floors, stained glass, raked floors,
 * panoramic glazing, reserved walls) and `build` (geometry + colliders in the room frame). Phrases nothing matches
 * render nothing (never a wrong guess) and are logged in `vocabMisses` so the vocabulary can grow.
 * Policy: no depictions of real people — portraits, busts and caricatures are recognised and deliberately skipped;
 * an effigy becomes a draped marble form with no face.
 */
import type { Room } from "../kit/room";
import { rng } from "../kit/builder";
import { table, chair, bench, sofa, bookcase, counter, fireplace, board, boxL, segL, railing, column, rug, pendant, sconce, door, stair, type Col, type Surf } from "../kit/parts";
import { organ, painting, plinth, vitrine, carrel, station, cafeCounter, stage, screen, piano, plant, wallCase, floorL, circL, lectern, trussRoof, coffers, gondola, elevator } from "../kit/furniture";
import type { Cell } from "./plan";
import type { Fx } from "./furnish";
import { lum, pal } from "./specdata";

export interface VX extends Fx { h: number; pal: ReturnType<typeof pal>; text: string; flags: Set<string>; fac: string; room: string; /** the matched phrase, original case */ textRaw?: string }
type Prep = (c: Cell, x: { flags: Set<string>; text: string }) => void;
interface Word { id: string; re: RegExp; prep?: Prep; build?: (x: VX, t: string) => void; skip?: string }

/** Misses: fac → phrases nothing in the vocabulary matched (dev page lists them; `window.__vocabMisses`). */
export const vocabMisses: Record<string, string[]> = {};
(globalThis as any).__vocabMisses = vocabMisses;
export const vocabHits: Record<string, string[]> = {};
(globalThis as any).__vocabHits = vocabHits;

const GOLD = "#c9a24a", IRON = "#2b2622", BRASS = "#b8924e";
const glowC = (c: string, k = 1): [number, number, number] => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255 * 1.6 * k, ((n >> 8) & 255) / 255 * 1.6 * k, (n & 255) / 255 * 1.6 * k]; };
const STAINED = ["#c23b2e", "#2f5fae", "#e0b33a", "#3f8a4a", "#8a3fa0", "#d9772a"];

// ───────────────────────── geometry helpers ─────────────────────────
/** Brass/iron chandelier hanging from ceiling point (x, y, z); tiers of bulbs. */
export function chandelier(R: Room, x: number, y: number, z: number, drop: number, k = 3.2, tiers = 2, metal: Col = BRASS) {
  const b = R.b, f = R.flat, yb = y - drop; b.occ = false;
  b.color(metal); b.box(f, x - 0.02, yb, z - 0.02, x + 0.02, y, z + 0.02, "xXzZ");
  for (let t = 0; t < tiers; t++) {
    const r = 0.55 - t * 0.2, yy = yb - 0.1 + t * 0.32, n = 8 - t * 2;
    b.color(metal); b.cyl(f, x, yy - 0.03, z, r, 0.05, 12, { top: true, bot: true });
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      b.color("#efe6cf"); b.box(f, px - 0.025, yy + 0.02, pz - 0.025, px + 0.025, yy + 0.12, pz + 0.025, "xXzZ");
      b.glow([2.4, 1.9, 1.2], [2.8, 2.1, 1.3]); b.box(f, px - 0.035, yy + 0.12, pz - 0.035, px + 0.035, yy + 0.2, pz + 0.035); b.glow(null); if (i % 2 === 0) R.halo(px, yy + 0.16, pz, [1, 0.78, 0.5], 0.8); }
  }
  b.color(metal); b.at(x, yb - 0.3, z, 0, () => b.lathe(f, [[0.01, 0], [0.12, 0.1], [0.05, 0.25], [0.02, 0.3]], 8));
  b.occ = true;
  R.lamp([x, yb, z], "#ffd9a0", k, 13, { size: 0.7 });
}
/** Lights for a cell by kind (chandelier / sconce handled here; others via Plan.lights). */
export function specLights(R: Room, c: Cell, kind: string, metal: Col, low = false) {
  const W = c.x1 - c.x0, D = c.z1 - c.z0, y = c.y + c.h;
  if (kind === "chandelier") {
    const nz = Math.max(1, Math.round(D / 7)), nx = W > 14 ? 2 : 1, drop = Math.max(0.6, Math.min(c.h - (low ? 3.2 : Math.max(3.4, c.h * 0.55)), y - 3.2)); // raked rooms: clear the top row (world y 0)
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) chandelier(R, c.x0 + ((i + 0.5) * W) / nx, y, c.z0 + ((j + 0.5) * D) / nz, drop, c.h > 7 ? 4.5 : 3.0, c.h > 6 ? 3 : 2);
    return true;
  }
  if (kind === "sconce") {
    for (const s of [-1, 1]) for (let z = c.z0 + 2; z < c.z1 - 1.5; z += 4) R.b.at(s < 0 ? c.x0 : c.x1, c.y, z, s < 0 ? Math.PI / 2 : -Math.PI / 2, () => sconce(R, 0, 2.3, 1.1, 6, metal));
    pendant(R, (c.x0 + c.x1) / 2, y, (c.z0 + c.z1) / 2, Math.min(1.2, c.h - 3), "globe", 2.0, 10);
    return true;
  }
  return false;
}
/** Wall span (frame-local, along a side wall) free of openings up to `maxY`, scanning candidate centres. */
function spans(x: VX, which: "left" | "right" | "back", hw: number, maxY: number, n: number): number[] {
  const { F } = x, L = which === "back" ? F.w : F.d, out: number[] = [], m = Math.max(1, Math.floor(L / (hw * 2 + 0.6)));
  for (let i = 0; i < m && out.length < n; i++) { const t = which === "back" ? -L / 2 + ((i + 0.5) * L) / m : -((i + 0.5) * L) / m; if (F.wallFree(which, t, hw, maxY)) out.push(t); }
  return out;
}
const reserveBack = (x: VX, depth: number) => { x.F.placed.push(x.F.foot(0, -x.F.d + depth / 2, x.F.w, depth)); };


// ───────────────────────── third-pass features (FEATURES.md ❌ → geometry) ─────────────────────────
/** Find a free stretch of side wall (left, then right) at depth fractions; returns [which, t] or null. */
function sideSpot(x: VX, hw: number, maxY = 2.6, fr = [0.5, 0.35, 0.65, 0.25, 0.75]): ["left" | "right", number] | null {
  for (const f of fr) for (const wh of ["left", "right"] as const) if (x.F.wallFree(wh, -x.F.d * f, hw, maxY)) return [wh, -x.F.d * f];
  return null;
}
/** Labelled door to a linked building / suite (closed; a real door the plan does not model as a room). */
function linkDoor(x: VX, t: string) {
  const { R } = x, m = /(?:to|into|with|signed '?)\s*((?:the )?[A-Z][\w.'’-]+(?:[ -][A-Z][\w.'’-]+)*(?: (?:Hall|Library|Center|Centre|Building|Lab|Laboratory))?)/.exec(x.textRaw ?? "");
  const lower = /baker-clark-rockefeller/.test(t) ? "To Clark Hall · Rockefeller Hall" : /stair signed/.test(t) ? "Stair · Clark Hall" : /bath|en-suite/.test(t) ? "Bathroom" : m ? `To ${m[1].replace(/^the /, "")}` : "Link";
  const sp = sideSpot(x, 1.2, 2.6); if (!sp) return;
  x.F.wall(sp[0], sp[1], () => door(R, /bath|en-suite/.test(t) ? 0.9 : 1.8, 2.3, { color: x.P.theme.wood, frame: x.P.theme.trim, label: lower, glass: /glaz|glass|loggia/.test(t), depth: 0.02 }));
}
/** Directory board listing named offices with room numbers ("Financial Aid (203), Registrar (245)…"). */
function officeDir(x: VX, t: string) {
  const { R } = x, raw = x.textRaw ?? t, items = [...raw.matchAll(/([A-Z][A-Za-z &]+?) \((\d{3})\)/g)].map((m) => `${m[2]}   ${m[1].trim()}`);
  if (!items.length) return; const sp = sideSpot(x, 0.8, 2.4); if (!sp) return;
  x.F.wall(sp[0], sp[1], () => { R.b.color("#2b2e31"); R.b.box(R.flat, -0.6, 1.25, 0, 0.6, 2.05, 0.03, "xXyYZ"); const lb = R.label([["Offices", 1.1], ...items, /second floor/.test(t) ? "Second floor  ↑" : ""].filter(Boolean) as any, { font: "sans", px: 30, ink: "#f4f1ea", bg: "#2b2e31", align: "left" }); R.sign(lb, 0, 1.65, 0.032, 0.66); });
}
/** Glass-block window panels: a grid of 0.2 m blocks glowing with diffused daylight (in the room's windows). */
const glassBlockPrep: Prep = (c) => { (c as any).glassBlock = true; };
/** Tall, narrow windows (the plan reads the flag). */
const tallPrep: Prep = (c) => { (c as any).tallWin = true; };
/** Board-marked concrete throughout. */
const boardPrep: Prep = (c) => { c.wall = { mat: "boardform", color: "#cfcbc3" }; c.dado = null; };
/** A straight concrete stair along a side wall (board-formed stringer, steel rail). */
function concreteStair(x: VX) {
  const { F, R } = x, rise = Math.min(3.2, x.h - 2.4), run = rise * 1.7; if (rise < 1.8 || F.d < run + 4.5) return;
  for (const s of [-1, 1]) {
    const xx = s * (F.w / 2 - 0.75), z0 = -2.2, foot = F.foot(xx, z0 - run / 2, 1.5, run + 1.4);
    if (!F.ok(foot)) continue; F.placed.push(foot);
    F.run(() => R.b.at(xx, 0, z0, 0, () => stair(R, 1.3, rise, run, { color: "#c9c5bc", mat: "boardform", rail: "#3a3d40", sides: s < 0 ? "r" : "l" })));
    F.run(() => { R.b.color("#c9c5bc"); R.b.box(R.mat("boardform"), xx - 0.65, rise - 0.3, z0 - run - 1.4, xx + 0.65, rise, z0 - run, "yYxXz"); R.space.floor(xx - 0.65, 0, xx + 0.65, 0, 0); });
    const a = F.wxz(xx - 0.65, z0 - run - 1.4), c = F.wxz(xx + 0.65, z0 - run); R.space.floor(Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1]), x.c.y + rise);
    F.run(() => { boxL(R, xx, z0 - run - 0.7, 1.3, 1.4, -1, rise - 0.35); R.b.at(xx, 0, z0 - run - 1.4, 0, () => railing(R, -0.65, 0.65, rise, { color: "#3a3d40" })); R.b.at(xx - s * 0.65, 0, z0 - run, Math.PI / 2, () => railing(R, 0, 1.4, rise, { color: "#3a3d40" })); });
    return;
  }
}
/** Acoustically isolated booth (sound / recording): heavy walls, a window, a sealed door, mic and chair inside. */
function booth(x: VX) {
  const { F, R } = x, b = R.b, w = 2.4, d = 2.0, h = Math.min(2.5, x.h - 0.3);
  for (const s of [1, -1]) {
    const cx = s * (F.w / 2 - w / 2 - 0.05), cz = -F.d + d / 2 + 0.05;
    if (!F.put(cx, cz, w, d, 0, () => {
      b.color("#d9d6cc"); b.box(R.flat, -w / 2, 0, -d / 2, w / 2, h, d / 2, "xXYZ");
      b.color("#5a5d60"); b.box(R.mat("carpet"), -w / 2 + 0.1, h - 0.06, -d / 2 + 0.1, w / 2 - 0.1, h, d / 2 - 0.1, "Y");
      b.occ = false; b.color("#3a4a52"); b.box(R.mat("glass"), -0.9, 1.0, d / 2 + 0.002, 0.1, 1.8, d / 2 + 0.006, "Z"); b.occ = true;
      b.color("#2b2d2f"); b.box(R.flat, -0.95, 0.95, d / 2, 0.15, 1.85, d / 2 + 0.02, "Z"); b.color("#1d1f21"); b.box(R.flat, 0.35, 0.05, d / 2, 1.1, 2.1, d / 2 + 0.06, "xXYZ"); b.color("#b9bcc0"); b.box(R.flat, 0.42, 1.0, d / 2 + 0.06, 0.48, 1.15, d / 2 + 0.1, "xXyYZ");
      b.glow([2.2, 0.3, 0.25], [2.6, 0.35, 0.3]); b.box(R.flat, 0.55, 2.18, d / 2, 0.9, 2.3, d / 2 + 0.03, "xXyYZ"); b.glow(null);
      const lb = R.label("ON AIR", { font: "sans", bold: true, px: 30, ink: "#ffffff", bg: "#b5332e", pad: 6 }); R.sign(lb, 0.725, 2.24, d / 2 + 0.032, 0.1);
      boxL(R, 0, 0, w, d, 0, h);
    }, 0.3)) continue;
    return;
  }
}
/** Decommissioned research-reactor pool: raised concrete tank, blue-lit water over the core grid, steel safety rail. */
function reactorPool(x: VX, t: string) {
  const { F, R } = x, b = R.b, zpr = /zero-power|zpr/.test(t), pw = zpr ? 2.6 : Math.min(4.2, F.w * 0.4), pl = zpr ? 2.6 : Math.min(6.5, F.d * 0.45), cz = -F.d * 0.5, rimH = zpr ? 0.75 : 0.95, xs = zpr ? F.w * 0.25 : 0;
  if (pw < 2) return; x.flags.add("reactor");
  for (const dz of [-0.6, 0, -1.2, 0.6]) if (F.put(xs, cz + dz, pw + 1.4, pl + 1.4, 0, () => {
    const x0 = -pw / 2, x1 = pw / 2, z0 = -pl / 2, z1 = pl / 2, wt = 0.35;
    b.color("#c9c5bc"); for (const [a0, a1, c0, c1] of [[x0 - wt, x1 + wt, z0 - wt, z0], [x0 - wt, x1 + wt, z1, z1 + wt], [x0 - wt, x0, z0, z1], [x1, x1 + wt, z0, z1]] as const) b.box(R.mat("concrete"), a0, 0, c0, a1, rimH, c1, "xXYzZ");
    b.color("#cfd2cc"); b.box(R.mat("tile"), x0, rimH - 0.9, z0, x1, rimH - 0.02, z0 + 0.01, "Z"); b.box(R.mat("tile"), x0, rimH - 0.9, z1 - 0.01, x1, rimH - 0.02, z1, "z"); b.box(R.mat("tile"), x0, rimH - 0.9, z0, x0 + 0.01, rimH - 0.02, z1, "X"); b.box(R.mat("tile"), x1 - 0.01, rimH - 0.9, z0, x1, rimH - 0.02, z1, "x");
    // the core: hexagonal fuel-element grid deep in the water, glowing Cherenkov blue (a lit pool, not a live core)
    b.occ = false; b.glow([0.35, 0.95, 2.2], [0.45, 1.2, 2.8]); b.color("#4a9fe0"); b.box(R.flat, x0 + 0.02, rimH - 0.88, z0 + 0.02, x1 - 0.02, rimH - 0.86, z1 - 0.02, "Y");
    b.glow([0.9, 1.9, 3.2], [1.1, 2.4, 3.8]); for (let i = 0; i < 19; i++) { const a = (i / 6) * Math.PI * 2, rr = i === 0 ? 0 : i < 7 ? 0.17 : 0.34; b.at(Math.cos(a + (i > 6 ? 0.26 : 0)) * rr, rimH - 0.86, Math.sin(a + (i > 6 ? 0.26 : 0)) * rr, 0, () => b.cyl(R.flat, 0, 0, 0, 0.07, 0.35, 6, { smooth: false })); }
    b.glow(null); b.color("#2f7fd6"); b.quad(R.mat("water"), [x0, rimH - 0.08, z1], [x1, rimH - 0.08, z1], [x1, rimH - 0.08, z0], [x0, rimH - 0.08, z0]); b.occ = true;
    // safety rail on the rim + a bridge across with its own rails
    for (const [ax, az, bx2, bz] of [[x0 - wt / 2, z0 - wt / 2, x1 + wt / 2, z0 - wt / 2], [x1 + wt / 2, z1 + wt / 2, x0 - wt / 2, z1 + wt / 2], [x0 - wt / 2, z1 + wt / 2, x0 - wt / 2, z0 - wt / 2], [x1 + wt / 2, z0 - wt / 2, x1 + wt / 2, z1 + wt / 2]] as const) { const len = Math.hypot(bx2 - ax, bz - az); b.at(ax, 0, az, -Math.atan2(bz - az, bx2 - ax), () => railing(R, 0, len, rimH, { color: "#d9b12a", collide: false })); }
    if (!zpr) { b.color("#6f7478"); b.box(R.flat, x0 - wt, rimH + 0.05, -0.45, x1 + wt, rimH + 0.2, 0.45, "xXyYzZ"); b.color("#d9b12a"); for (const sz of [-0.45, 0.45]) b.at(x0 - wt, 0, sz, 0, () => railing(R, 0, pw + 2 * wt, rimH + 0.2, { color: "#d9b12a", collide: false })); }
    boxL(R, 0, 0, pw + 2 * wt, pl + 2 * wt, -1, rimH + 1.1);
    R.lamp([0, rimH + 0.6, 0], "#7fc8ff", 3.2, 8, { size: 1.2, day: 0.4, night: 1 });
    const lb = R.label([["CAUTION", 1.1], "RADIATION AREA", ["decommissioned · site released 2007", 0.55]], { font: "sans", bold: true, px: 34, ink: "#7a1f6a", bg: "#f2d23a" }); b.at(0, 0, z1 + wt + 0.01, 0, () => R.sign(lb, 0, rimH - 0.45, 0, 0.36));
  }, 0.4)) return;
}
/** Shielded dry irradiation cell: board-formed concrete vault against the back wall with a steel plug door. */
function irradiator(x: VX) {
  const { F, R } = x, b = R.b, w = Math.min(4, F.w * 0.4), d = 2.6, h = Math.min(3, x.h - 0.4);
  for (const xs of [F.w / 2 - w / 2 - 0.1, -(F.w / 2 - w / 2 - 0.1)]) if (F.put(xs, -F.d + d / 2 + 0.05, w, d, 0, () => {
    b.color("#cbc7be"); b.box(R.mat("boardform"), -w / 2, 0, -d / 2, w / 2, h, d / 2, "xXYZ");
    b.color("#6f7478"); b.box(R.flat, -0.7, 0, d / 2, 0.7, 2.2, d / 2 + 0.25, "xXYZ"); b.color("#3a3d40"); for (const yy of [0.5, 1.1, 1.7]) b.box(R.flat, -0.75, yy, d / 2 + 0.25, 0.75, yy + 0.08, d / 2 + 0.3, "yYZ");
    const lb = R.label([["CAUTION", 1.1], "RADIATION AREA"], { font: "sans", bold: true, px: 34, ink: "#7a1f6a", bg: "#f2d23a" }); R.sign(lb, 0, 2.5, d / 2 + 0.01, 0.3);
    b.glow([2.2, 0.3, 0.25], [2.6, 0.4, 0.3]); b.box(R.flat, 0.9, 2.2, d / 2, 1.1, 2.35, d / 2 + 0.05, "xXyYZ"); b.glow(null);
    boxL(R, 0, 0.13, w, d + 0.3, 0, h);
  }, 0.4)) return;
}
/** Giant milk bottle (a campus photo spot): 2.4 m glass-white bottle with a red cap and a plain "MILK" label. */
function milkBottle(x: VX) {
  const { F, R } = x, b = R.b;
  for (const [px, pz] of [[F.w * 0.25, -F.d * 0.4], [-F.w * 0.25, -F.d * 0.4], [0, -F.d * 0.55], [F.w * 0.3, -F.d * 0.7]]) if (F.put(px, pz, 1.4, 1.4, 0, () => {
    b.color("#f4f3ee"); b.lathe(R.mat("polish"), [[0.001, 0], [0.5, 0.02], [0.55, 0.12], [0.56, 1.2], [0.52, 1.5], [0.32, 1.85], [0.24, 2.1], [0.25, 2.22], [0.001, 2.24]], 20);
    b.color("#b5332e"); b.at(0, 2.18, 0, 0, () => b.cyl(R.flat, 0, 0, 0, 0.27, 0.14, 16, { top: true }));
    b.color("#2f5fae"); b.cyl(R.flat, 0, 0.55, 0, 0.565, 0.5, 20, { top: false });
    const lb = R.label("MILK", { font: "serif", bold: true, px: 60, ink: "#ffffff", bg: "#2f5fae", pad: 8 }); R.sign(lb, 0, 0.8, 0.57, 0.3);
    b.color("#7a6a58"); b.cyl(R.mat("limestone"), 0, 0, 0, 0.65, 0.06, 16);
    circL(R, 0, 0, 0.62, 0, 2.3);
  }, 0.8)) return;
}
/** Stair up a side wall to a raised observation deck with a long viewing window into the plant beyond. */
function obsDeck(x: VX) {
  const { F, R } = x, b = R.b, rise = Math.min(3.0, x.h - 2.6), run = rise * 1.6, dw = 2.6, dd = 2.6; if (rise < 2.2 || F.d < run + dd + 3.5 || F.w < 8) return;
  for (const s of [-1, 1] as const) {
    const wh = s < 0 ? "left" : "right", sx = s * (F.w / 2 - 0.7), z0 = -2.2, zt = z0 - run, dz0 = zt - dd, ex = s * (F.w / 2 - dw);
    const fs = F.foot(sx, z0 - run / 2, 1.4, run + 0.6), fd = F.foot(s * (F.w / 2 - dw / 2), zt - dd / 2, dw, dd);
    if (!F.ok(fs) || !F.ok(fd) || !F.wallFree(wh, zt - dd / 2, dd / 2, rise + 2.2)) continue;
    F.placed.push(fs, fd);
    F.run(() => {
      b.at(sx, 0, z0, 0, () => stair(R, 1.2, rise, run, { color: "#8f9499", mat: "flat", rail: "#3a3d40", sides: s < 0 ? "r" : "l", closed: false }));
      b.color("#9aa0a4"); b.box(R.flat, Math.min(s * F.w / 2, ex), rise - 0.25, dz0, Math.max(s * F.w / 2, ex), rise, zt, "xXyYzZ"); b.color("#7d8285"); b.box(R.mat("tile"), Math.min(s * F.w / 2, ex), rise, dz0, Math.max(s * F.w / 2, ex), rise + 0.005, zt, "Y");
      for (const zz of [dz0 + 0.1, zt - 0.1]) { b.color("#6f7478"); b.cyl(R.flat, ex + s * 0.1, 0, zz, 0.07, rise - 0.25, 8, { top: false }); circL(R, ex + s * 0.1, zz, 0.08, 0, rise - 0.3); }
      b.at(ex, 0, zt, Math.PI / 2, () => railing(R, 0, dd, rise, { color: "#3a3d40" }));
      b.at(ex, 0, dz0, 0, () => railing(R, Math.min(0, s * dw), Math.max(0, s * dw), rise, { color: "#3a3d40" }));
      b.at(ex, 0, zt, 0, () => railing(R, Math.min(0, s * (dw - 1.4)), Math.max(0, s * (dw - 1.4)), rise, { color: "#3a3d40" }));
    });
    const a = F.wxz(Math.min(s * F.w / 2, ex), dz0), c = F.wxz(Math.max(s * F.w / 2, ex), zt); R.space.floor(Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1]), x.c.y + rise);
    F.wall(wh, zt - dd / 2, () => { b.glow([1.3, 1.35, 1.35], [0.9, 0.95, 1.0]); b.box(R.flat, -dd / 2 + 0.15, rise + 0.9, 0.01, dd / 2 - 0.15, rise + 2.3, 0.015, "Z"); b.glow(null); b.color("#b9bcc0"); for (const px of [-0.7, 0.5]) b.box(R.flat, px - 0.35, rise + 0.95, 0.016, px + 0.35, rise + 2.1, 0.018, "Z"); b.color("#3a3d40"); b.box(R.flat, -dd / 2 + 0.1, rise + 0.82, 0, dd / 2 - 0.1, rise + 0.9, 0.1, "xXyYZ"); });
    const lb = R.label("Observation deck ↑", { font: "sans", px: 30, ink: "#f4f1ea", bg: "#2b2e31", pad: 10 }); F.run(() => b.at(sx, 0, z0 + 0.3, 0, () => R.sign(lb, 0, 2.3, 0, 0.16)));
    return;
  }
}
/** Cruciform plan: solid masonry blocks fill the four corners, leaving nave, transepts and crossing. */
function cruciform(x: VX) {
  const { F, R } = x, b = R.b, cw = Math.min(F.w * 0.28, 4.5), cd = Math.min(F.d * 0.26, 5), wall = { mat: x.pal.light ? "concrete" : "limestone", color: x.pal.light ?? "#ddd5c4" };
  for (const [sx, zc] of [[-1, -cd / 2 - 0.02], [1, -cd / 2 - 0.02], [-1, -F.d + cd / 2 + 0.02], [1, -F.d + cd / 2 + 0.02]] as const) {
    const xc = sx * (F.w / 2 - cw / 2 - 0.02), foot = F.foot(xc, zc, cw, cd); if (!F.ok(foot)) continue;
    if (!F.wallFree(sx < 0 ? "left" : "right", zc, cd / 2, 3) || (zc < -F.d / 2 && !F.wallFree("back", xc, cw / 2, 3))) continue;
    F.placed.push(foot);
    F.run(() => { b.color(wall.color); b.box(R.mat(wall.mat), xc - cw / 2, 0, zc - cd / 2, xc + cw / 2, x.h, zc + cd / 2, "xXzZ"); b.color(x.P.theme.trim); b.box(R.flat, xc - cw / 2 - 0.03, 0, zc - cd / 2 - 0.03, xc + cw / 2 + 0.03, 0.18, zc + cd / 2 + 0.03, "xXYzZ"); boxL(R, xc, zc, cw, cd, -1, x.h); });
  }
}
/** Wrought-iron screens: scrolled panels between posts on the side walls. */
function wroughtIron(x: VX) {
  const { F, R } = x, b = R.b; let k = 0;
  for (const f of [0.3, 0.55, 0.8]) for (const wh of ["left", "right"] as const) { if (k >= 4 || !F.wallFree(wh, -F.d * f, 0.9, 2.6)) continue; k++;
    F.wall(wh, -F.d * f, () => { b.occ = false; b.color(IRON); b.quad(R.mat("lace"), [-0.8, 0.9, 0.06], [0.8, 0.9, 0.06], [0.8, 2.5, 0.06], [-0.8, 2.5, 0.06], [0, 0, 1.6, 1.6]); for (const px of [-0.82, 0.82]) b.box(R.flat, px - 0.025, 0.8, 0.03, px + 0.025, 2.6, 0.08, "xXYzZ"); b.box(R.flat, -0.85, 2.5, 0.03, 0.85, 2.56, 0.09, "xXyYZ"); b.occ = true; }); }
}
/** Octagonal steel training frame in the centre of the floor (rings and posts). */
function octFrame(x: VX) {
  const { F, R } = x, b = R.b, r = Math.min(3, F.w * 0.18, F.d * 0.18), h = Math.min(3.2, x.h - 0.5);
  F.put(0, -F.d / 2, 2 * r + 0.4, 2 * r + 0.4, 0, () => { b.color("#3a3d40"); for (let i = 0; i < 8; i++) { const a0 = (i / 8) * Math.PI * 2 + Math.PI / 8, a1 = ((i + 1) / 8) * Math.PI * 2 + Math.PI / 8; b.cyl(R.flat, Math.cos(a0) * r, 0, Math.sin(a0) * r, 0.06, h, 8, { top: true }); circL(R, Math.cos(a0) * r, Math.sin(a0) * r, 0.08, 0, h); for (const yy of [h, Math.min(h - 0.3, 2.3)]) b.tube(R.flat, [Math.cos(a0) * r, yy, Math.sin(a0) * r], [Math.cos(a1) * r, yy, Math.sin(a1) * r], 0.04, 6); }
    b.color("#c23b2e"); b.quad(R.mat("decal"), [-r * 0.7, 0.005, r * 0.7], [r * 0.7, 0.005, r * 0.7], [r * 0.7, 0.005, -r * 0.7], [-r * 0.7, 0.005, -r * 0.7]); }, 0.4);
}
/** Blind arcade of round arches along the back wall. */
function rearArches(x: VX) {
  const { F, R } = x, b = R.b, n = Math.max(3, Math.floor(F.w / 2.6)), aw = F.w / n, wall = { mat: "limestone", color: x.pal.light ?? "#ddd5c4" }, hs = Math.min(x.h - 1.2, 3.4);
  F.wall("back", 0, () => { for (let i = 0; i < n; i++) { const cx = -F.w / 2 + (i + 0.5) * aw, r = aw * 0.36; b.color(wall.color); for (let k = 0; k < 10; k++) { const a0 = (k / 10) * Math.PI, a1 = ((k + 1) / 10) * Math.PI; b.beam(R.mat(wall.mat), [cx + Math.cos(a0) * (r + 0.08), hs + Math.sin(a0) * (r + 0.08), 0.06], [cx + Math.cos(a1) * (r + 0.08), hs + Math.sin(a1) * (r + 0.08), 0.06], 0.16, 0.12); } b.color(wall.color, 0.96); b.box(R.mat(wall.mat), cx - r - 0.12, 0, 0, cx - r + 0.04, hs, 0.12, "xXZ"); b.box(R.mat(wall.mat), cx + r - 0.04, 0, 0, cx + r + 0.12, hs, 0.12, "xXZ"); } boxL(R, 0, 0.07, F.w, 0.14, 0, hs); });
}
/** A large single window (e.g. the north window facing a tower) high on the back wall. */
function bigWindow(x: VX) {
  const { F, R } = x, b = R.b, w = Math.min(3.2, F.w * 0.35), h = Math.min(x.h - 2.2, 5), y0 = Math.max(1.4, x.h - h - 0.8);
  if (h < 2) return;
  F.wall("back", 0, () => { b.glow([1.55, 1.75, 2.05], [0.04, 0.05, 0.1]); b.box(R.flat, -w / 2, y0, 0.01, w / 2, y0 + h, 0.015, "Z"); b.glow(null); b.color("#d8d0bd"); for (let i = 1; i < 4; i++) { const xx = -w / 2 + (i * w) / 4; b.box(R.flat, xx - 0.04, y0, 0.016, xx + 0.04, y0 + h, 0.06, "xXZ"); } for (let j = 1; j < 4; j++) b.box(R.flat, -w / 2, y0 + (j * h) / 4 - 0.03, 0.016, w / 2, y0 + (j * h) / 4 + 0.03, 0.06, "yYZ"); b.color("#b9b0a0"); b.box(R.mat("limestone"), -w / 2 - 0.2, y0 - 0.15, 0, w / 2 + 0.2, y0, 0.18, "xXyYZ"); });
  F.run(() => R.daylight([0, y0 + h / 2, -F.d + 0.05], [0, 0, 1], w, h, 0.9));
}
/** Wide double doors (livestock entry) on a side wall, with a ramp-flat sill. */
function animalDoor(x: VX) {
  const { R } = x, sp = sideSpot(x, 1.6, 3.2, [0.2, 0.3, 0.5]); if (!sp) return;
  x.F.wall(sp[0], sp[1], () => { door(R, 2.8, 3.0, { color: "#6b4a30", frame: x.P.theme.trim, label: "Animal entrance", double: true, depth: 0.02 }); R.b.color("#8a8378"); R.b.box(R.mat("concrete"), -1.6, 0, 0, 1.6, 0.02, 1.2, "Y"); });
}
/** A cork board with a printed rota (residents' cleaning schedule). */
function rota(x: VX) {
  const { R } = x, sp = sideSpot(x, 0.6, 2.2); if (!sp) return;
  x.F.wall(sp[0], sp[1], () => { board(R, 0, 1.5, 1.0, 0.75, "cork", x.seed); const lb = R.label([["Cleaning rota", 1.1], "Mon · Kitchen", "Wed · Bathrooms", "Fri · Common room", "Sun · Recycling"], { font: "sans", px: 26, ink: "#2b2622", bg: "#f6f3ea", align: "left" }); R.sign(lb, -0.1, 1.5, 0.035, 0.5); });
}

// ───────────────────────── features ─────────────────────────
function apse(x: VX, t: string) {
  const { F, R } = x, b = R.b, ra = Math.min(5.5, Math.max(2.4, F.w * 0.3)), ah = Math.min(x.h - 0.6, ra * 2.3), zc = -F.d + ra, n = 14;
  const gold = /gold|mosaic|gilt/.test(t), field = gold ? GOLD : x.pal.light ?? "#e6dcc6", band = x.pal.accent ?? "#8b1e1e", ws = ah - ra; // wall springing height
  const P = (a: number, r = ra): [number, number] => [Math.cos(a) * r, zc - Math.sin(a) * r];
  F.run(() => {
    const m = R.mat(gold ? "glazed" : "flat");
    // semicircular wall (concave toward the room) + quarter dome
    for (const [y0, y1, col] of [[0, 1.4, band], [1.4, ws, field]] as [number, number, string][]) { b.color(col); b.grid(y0 === 0 ? R.mat("marble") : m, n, 2, (u, v) => { const a = u * Math.PI, [px, pz] = P(a); return [px, y0 + (y1 - y0) * v, pz, -Math.cos(a), 0, Math.sin(a)]; }, true); }
    b.color(gold ? "#b98f3a" : field); b.grid(m, n, 5, (u, v) => { const a = u * Math.PI, e = v * Math.PI / 2, r = Math.cos(e) * ra, [px, pz] = P(a, r); return [px, ws + Math.sin(e) * ra, pz, -Math.cos(a) * Math.cos(e), -Math.sin(e), Math.sin(a) * Math.cos(e)]; }, true);
    // tall arched panels in the mosaic (abstract niches; no figures)
    if (gold) for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI, [px, pz] = P(a, ra - 0.03), nx = -Math.cos(a), nz = Math.sin(a), tx = Math.sin(a), tz = Math.cos(a), hw = 0.42;
      b.color(i === 3 ? "#f2e6c8" : STAINED[i % STAINED.length], 0.75); b.quad(R.mat("decal"), [px - tx * hw, 1.9, pz - tz * hw], [px + tx * hw, 1.9, pz + tz * hw], [px + tx * hw, ws - 0.5, pz + tz * hw], [px - tx * hw, ws - 0.5, pz - tz * hw]); void nx; void nz; }
    // chancel wall with the apse arch
    const wall = { mat: "flat", color: x.pal.light ?? "#e6dcc6" };
    b.color(wall.color); b.box(R.flat, -F.w / 2, 0, zc - 0.02, -ra, x.h, zc, "Z"); b.box(R.flat, ra, 0, zc - 0.02, F.w / 2, x.h, zc, "Z"); b.box(R.flat, -ra, ah + 0.02, zc - 0.02, ra, x.h, zc, "Z");
    b.color(gold ? GOLD : "#c9b98c"); for (let i = 0; i < 12; i++) { const a0 = (i / 12) * Math.PI, a1 = ((i + 1) / 12) * Math.PI; b.beam(R.flat, [Math.cos(a0) * (ra + 0.1), ws + Math.sin(a0) * ra, zc + 0.02], [Math.cos(a1) * (ra + 0.1), ws + Math.sin(a1) * ra, zc + 0.02], 0.25, 0.08); }
    // sanctuary dais, communion rail, altar
    b.color("#d9cfbf"); b.box(R.mat("marble"), -ra, 0, -F.d, ra, 0.3, zc + 1.2, "YZ"); floorL(R, -ra, -F.d, ra, zc + 1.2, 0.3);
    R.b.at(0, 0.3, zc - ra * 0.45, 0, () => table(R, 2.2, 0.85, 1.0, "#5e3f27", { solid: true, top: "#efe9da" }));
    b.color("#5e3f27"); b.box(R.flat, -ra + 0.2, 0.3, zc + 1.0, -0.7, 1.05, zc + 1.12); b.box(R.flat, 0.7, 0.3, zc + 1.0, ra - 0.2, 1.05, zc + 1.12);
    segL(R, -F.w / 2, zc + 1.06, -0.7, zc + 1.06, 0.12, -1, 2); segL(R, 0.7, zc + 1.06, F.w / 2, zc + 1.06, 0.12, -1, 2);
    boxL(R, 0, (-F.d + zc + 0.9) / 2, F.w, zc + 0.9 + F.d, -1, ah);
    R.lamp([0, ws, zc - 0.5], "#ffe0a8", 2.4, 9, { size: 1 });
  });
  reserveBack(x, ra + 1.8);
  x.flags.add("apse");
}
function roseWindow(x: VX) {
  const { F, R } = x, b = R.b, onEntry = x.flags.has("apse") || x.flags.has("stage") || x.flags.has("screen"), rr = Math.min(2.2, F.w * 0.14, (x.h - 4.2) / 2);
  if (rr < 0.7) return;
  const y = x.h - rr - Math.min(1.2, x.h * 0.08);
  F.wall(onEntry ? "entry" : "back", 0, () => {
    b.color("#b9b0a0"); for (let i = 0; i < 24; i++) { const a0 = (i / 24) * Math.PI * 2, a1 = ((i + 1) / 24) * Math.PI * 2; b.beam(R.mat("limestone"), [Math.cos(a0) * (rr + 0.15), y + Math.sin(a0) * (rr + 0.15), 0.06], [Math.cos(a1) * (rr + 0.15), y + Math.sin(a1) * (rr + 0.15), 0.06], 0.3, 0.12); }
    const n = 12; b.occ = false;
    for (let i = 0; i < n; i++) { const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2, c = STAINED[i % STAINED.length];
      b.glow(glowC(c, 0.9), glowC(c, 0.08)); b.color(c); b.tri(R.flat, [Math.cos(a0) * rr * 0.32, y + Math.sin(a0) * rr * 0.32, 0.03], [Math.cos(a1) * rr * 0.32, y + Math.sin(a1) * rr * 0.32, 0.03], [Math.cos(a1) * rr, y + Math.sin(a1) * rr, 0.03]);
      b.tri(R.flat, [Math.cos(a0) * rr * 0.32, y + Math.sin(a0) * rr * 0.32, 0.03], [Math.cos(a1) * rr, y + Math.sin(a1) * rr, 0.03], [Math.cos(a0) * rr, y + Math.sin(a0) * rr, 0.03]); }
    b.glow(glowC("#e0b33a"), glowC("#e0b33a", 0.08)); b.cyl(R.flat, 0, 0, 0, 0.01, 0.01, 4); for (let i = 0; i < 10; i++) { const a0 = (i / 10) * Math.PI * 2, a1 = ((i + 1) / 10) * Math.PI * 2; b.tri(R.flat, [0, y, 0.035], [Math.cos(a0) * rr * 0.3, y + Math.sin(a0) * rr * 0.3, 0.035], [Math.cos(a1) * rr * 0.3, y + Math.sin(a1) * rr * 0.3, 0.035]); }
    b.glow(null); b.occ = true;
    b.color("#3a3430"); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; b.beam(R.flat, [Math.cos(a) * rr * 0.3, y + Math.sin(a) * rr * 0.3, 0.045], [Math.cos(a) * rr, y + Math.sin(a) * rr, 0.045], 0.06, 0.04); }
  });
  F.run(() => R.lamp([0, y, onEntry ? -1.2 : -F.d + 1.2], "#f0c890", 1.6, 9, { size: 1 }));
}
function organFeat(x: VX) {
  const { F, R } = x, w = Math.min(5.5, F.w * 0.38), h = Math.min(x.h - 0.8, 8), d = 1.0, D = d + 0.95;
  if (!x.flags.has("apse") && !x.flags.has("stage") && !x.flags.has("screen") && F.wallFree("back", 0, w / 2, 2.4)) { F.wall("back", 0, () => organ(R, w, h, "#4a3323", "#c9b98c", d)); reserveBack(x, D + 0.3); x.flags.add("backUsed"); return; }
  for (const which of ["right", "left"] as const) {
    const t = -F.d * (x.flags.has("apse") ? 0.62 : 0.75), s = which === "right" ? 1 : -1, foot = F.foot(s * (F.w / 2 - D / 2), t, D, w);
    if (!F.wallFree(which, t, w / 2, 2.4) || !F.ok(foot)) continue;
    F.placed.push(foot); F.wall(which, t, () => organ(R, w, h, "#4a3323", "#c9b98c", d)); return;
  }
}
/**
 * Walkable atrium galleries: a switchback stair standing in the void beside the side gallery of side `s` — flights in
 * two lanes (A against the gallery edge, B further out), alternating direction, with a landing at every level that
 * opens onto that level's gallery (back landings on odd levels, front landings on even ones). Null when it will not
 * fit (too shallow for a flight plus two landings, too narrow to stay clear of the entry lane, over a keep-clear zone).
 */
interface Core { s: number; edge: number; la: number; lb: number; xin: number; sw: number; zf: number; run: number; ld: number }
function atriumCore(x: VX, TH: number, gd: number, sides: number[], zBack: number): Core | null {
  const { F } = x, sw = 1.2, ld = 1.5, run = TH * 1.62, zf = -1.0 - ld;
  if (zf - run - ld < zBack + 0.4) return null;
  for (const s of sides) {
    const edge = s * (F.w / 2 - gd), la = edge - s * (0.1 + sw / 2), lb = la - s * (sw + 0.12), xin = lb - s * sw / 2;
    if (Math.abs(xin) < 2.0) continue;
    const f = F.foot((edge + xin) / 2, zf - (run + ld) / 2 + ld / 2, Math.abs(edge - xin) + 0.5, run + 2 * ld + 0.6);
    if (x.c.clear.some((z) => overlaps(z, f)) || F.placed.some((q) => overlaps(q, f))) continue;
    F.placed.push(f);
    return { s, edge, la, lb, xin, sw, zf, run, ld };
  }
  return null;
}
const overlaps = (a: { x0: number; x1: number; z0: number; z1: number }, b: { x0: number; x1: number; z0: number; z1: number }) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
/** Rail segments along a side-gallery edge from z = −0.3 back to zEnd, leaving `gaps` ([z0, z1]) open. */
function edgeRuns(zEnd: number, gaps: [number, number][]): [number, number][] {
  const out: [number, number][] = []; let za = -0.3;
  for (const [g0, g1] of gaps.slice().sort((a, b) => b[1] - a[1])) { if (za - g1 > 0.2) out.push([za, g1]); za = Math.min(za, g0); }
  if (za - zEnd > 0.2) out.push([za, zEnd]);
  return out;
}

function tiers(x: VX, t: string) {
  const { F, R } = x, b = R.b, books = /book|stack|librar|reading/.test(t + " " + x.text) && !/auditorium|theat|horseshoe|atrium|lounge/.test(t);
  const hh = x.h - Math.max(0, -x.c.y), n = Math.max(1, Math.min(3, Math.floor(hh / 3.0) - 1)), TH = Math.max(2.7, hh / (n + 1)), gd = Math.min(1.6, F.w * 0.14), modernA = /atrium/.test(t) && /contemporary|midcentury|brutalist/.test(x.P.era), iron = /iron|cast/.test(t) || books ? IRON : modernA ? "#ecebe6" : "#8f9499", deck = modernA ? "#cfcbc3" : "#7a5a3c";
  if (hh < 5.6) return;
  let GS = ((x as any).galSides as string | undefined) ?? "lrb";
  const y0 = Math.max(0, -x.c.y), raked = y0 > 0;
  // a spec atrium's galleries are walkable, reached by a stair (a back-only ring gains a side gallery to carry it)
  let core: Core | null = null;
  if ((x as any).galSides !== undefined && !raked && !books && gd >= 1.2) {
    if (!/[lr]/.test(GS)) GS = (x.seed % 2 ? "l" : "r") + GS;
    const zBack = GS.includes("b") ? -F.d + gd : -F.d + 0.3, sides = GS.includes("l") && GS.includes("r") ? (x.seed % 2 ? [-1, 1] : [1, -1]) : GS.includes("l") ? [-1] : [1];
    core = atriumCore(x, TH, gd, sides, zBack);
    if (!core) GS = ((x as any).galSides as string);
  }
  const walk = !!core, gL = GS.includes("l"), gR = GS.includes("r"), gB = GS.includes("b");
  const lace = /scroll|wrought|ornate|lace/.test(t), sides = (["left", "right", "back"] as const).filter((w) => (w === "left" ? gL : w === "right" ? gR : gB));
  const bx0 = gL ? -F.w / 2 + gd : -F.w / 2, bx1 = gR ? F.w / 2 - gd : F.w / 2, zEnd = gB ? -F.d + gd : -F.d;
  // landings of the stair core per level: back (odd levels) or front (even levels)
  const landing = (k: number): [number, number] | null => !core || k < 1 || k > n ? null : k % 2 ? [core.zf - core.run - core.ld, core.zf - core.run] : [core.zf, core.zf + core.ld];
  F.run(() => R.b.at(0, y0, 0, 0, () => {
    for (let k = 1; k <= n; k++) {
      const y = k * TH, back = -F.d + gd;
      b.color(iron);
      if (gL) b.box(R.flat, -F.w / 2, y - 0.18, -F.d, -F.w / 2 + gd, y, -0.3, "yxXzZ");
      if (gR) b.box(R.flat, F.w / 2 - gd, y - 0.18, -F.d, F.w / 2, y, -0.3, "yxXzZ");
      if (gB) b.box(R.flat, bx0, y - 0.18, -F.d, bx1, y, back, "yxXzZ");
      b.color(deck);
      if (gL) b.box(R.mat("planks"), -F.w / 2, y, -F.d, -F.w / 2 + gd, y + 0.004, -0.3, "Y");
      if (gR) b.box(R.mat("planks"), F.w / 2 - gd, y, -F.d, F.w / 2, y + 0.004, -0.3, "Y");
      if (gB) b.box(R.mat("planks"), bx0, y, -F.d, bx1, y + 0.004, back, "Y");
      b.color(BRASS);
      if (gL) b.box(R.flat, -F.w / 2 + gd - 0.02, y - 0.24, zEnd, -F.w / 2 + gd + 0.02, y - 0.18, -0.3, "xXy");
      if (gR) b.box(R.flat, F.w / 2 - gd - 0.02, y - 0.24, zEnd, F.w / 2 - gd + 0.02, y - 0.18, -0.3, "xXy");
      const lg = landing(k);
      for (const sd of [-1, 1]) {
        if (sd < 0 ? !gL : !gR) continue;
        const runs = edgeRuns(zEnd, core && core.s === sd && lg ? [lg] : []);
        for (const [za, zb] of runs) R.b.at(sd * (F.w / 2 - gd), 0, za, Math.PI / 2, () => railing(R, 0, za - zb, y, { color: iron, lace, h: 1.0, collide: walk }));
        if (walk) R.b.at(sd < 0 ? -F.w / 2 : F.w / 2 - gd, 0, -0.3, 0, () => railing(R, 0, gd, y, { color: iron, lace, h: 1.0, collide: true }));
      }
      if (gB) R.b.at(0, 0, back, 0, () => railing(R, bx0, bx1, y, { color: iron, lace, h: 1.0, collide: walk }));
      if (walk) {
        const S = R.space, fl = (x0: number, z0: number, x1: number, z1: number) => { const f = F.foot((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0); S.floor(f.x0, f.z0, f.x1, f.z1, x.c.y + y0 + y); };
        if (gL) fl(-F.w / 2, -F.d, -F.w / 2 + gd, -0.3);
        if (gR) fl(F.w / 2 - gd, -F.d, F.w / 2, -0.3);
        if (gB) fl(bx0, -F.d, bx1, back);
      }
    }
    // the stair core: flights (lane A even, lane B odd), a landing slab with rails at every level
    if (core) {
      const C = core, st = x.P.theme.stair, xs = [Math.min(C.edge, C.xin), Math.max(C.edge, C.xin)];
      for (let k = 0; k < n; k++) {
        const lane = k % 2 ? C.lb : C.la;
        R.b.at(lane, k * TH, k % 2 ? C.zf - C.run : C.zf, k % 2 ? Math.PI : 0, () => {
          stair(R, C.sw, TH, C.run, { color: k ? deck : st.color, mat: k ? "planks" : st.mat, rail: iron, sides: "lr", closed: k === 0 });
          if (k) { b.color(iron); for (const sx of [-1, 1]) b.beam(R.flat, [sx * (C.sw / 2 - 0.04), -0.12, 0.1], [sx * (C.sw / 2 - 0.04), TH - 0.12, -C.run], 0.08, 0.26); }
        });
      }
      for (let k = 1; k <= n; k++) {
        const [z0, z1] = landing(k)!, y = k * TH, far = k % 2 ? z0 : z1;
        b.color(iron); b.box(R.flat, xs[0], y - 0.3, z0, xs[1], y - 0.004, z1, "yxXzZ");
        b.color(deck); b.box(R.mat("planks"), xs[0], y - 0.004, z0, xs[1], y + 0.004, z1, "Y");
        const f = F.foot((xs[0] + xs[1]) / 2, (z0 + z1) / 2, xs[1] - xs[0], z1 - z0); R.space.floor(f.x0, f.z0, f.x1, f.z1, x.c.y + y0 + y);
        R.b.at(C.xin, 0, z1, Math.PI / 2, () => railing(R, 0, z1 - z0, y, { color: iron, h: 1.0 }));
        R.b.at(xs[0], 0, far, 0, () => railing(R, 0, xs[1] - xs[0], y, { color: iron, h: 1.0 }));
      }
      // posts carrying the landings
      for (let k = 1; k <= n; k++) { const [z0, z1] = landing(k)!; for (const zz of [z0 + 0.1, z1 - 0.1]) { b.color(iron); b.cyl(R.flat, C.xin + C.s * 0.06, 0, zz, 0.06, k * TH - 0.3, 8, { top: false }); circL(R, C.xin + C.s * 0.06, zz, 0.07, 0, k * TH - 0.3); } }
    }
    // slender iron columns at the gallery edges, ground floor to the top tier
    if (!raked) {
      const inCore = (sd: number, z: number) => !!core && core.s === sd && z > core.zf - core.run - core.ld - 0.6 && z < -0.3;
      for (const s of [-1, 1]) { if (s < 0 ? !gL : !gR) continue; for (let z = -0.3 - 3; z > zEnd + 0.5; z -= 3.4) { if (inCore(s, z)) continue; const xx = s * (F.w / 2 - gd); b.color(iron); b.cyl(R.flat, xx, 0, z, 0.07, n * TH - 0.18, 8, { top: false }); b.color(BRASS); b.cyl(R.flat, xx, 0, z, 0.12, 0.25, 8); circL(R, xx, z, 0.12, 0, n * TH); } }
      if (gB && !gL && !gR) for (const xx of [-F.w / 4, F.w / 4]) { b.color(iron); b.cyl(R.flat, xx, 0, -F.d + gd, 0.07, n * TH - 0.18, 8, { top: false }); circL(R, xx, -F.d + gd, 0.12, 0, n * TH); }
    }
  }));
  if (books) for (let k = 1; k <= n; k++) for (const wh of sides) { const y = y0 + k * TH, L = wh === "back" ? F.w - 2 * gd : F.d - 0.6, m = Math.max(1, Math.floor(L / 2.6));
    for (let i = 0; i < m; i++) { const tt = wh === "back" ? -L / 2 + ((i + 0.5) * L) / m : -0.3 - ((i + 0.5) * L) / m; F.wall(wh, tt, () => bookcase(R, Math.min(2.4, L / m - 0.1), Math.min(2.3, TH - 0.4), 0.3, "#5a3a24", { collide: false, y })); } }
  // ground-level bookcases along the walls (with colliders), clear of openings
  if (books && !raked) for (const wh of sides) for (const tt of spans(x, wh, 1.3, 2.3, 8)) {
    const foot = wh === "back" ? F.foot(tt, -F.d + 0.17, 2.6, 0.34) : F.foot(wh === "left" ? -F.w / 2 + 0.17 : F.w / 2 - 0.17, tt, 0.34, 2.6);
    if (!F.ok(foot)) continue; F.placed.push(foot); F.wall(wh, tt, () => bookcase(R, 2.5, 2.4, 0.32, "#5a3a24"));
  }
  x.flags.add("tiers"); (x as any).tierY = TH;
  if (walk) x.flags.add("tiersWalk");
}
function bridges(x: VX) {
  const { F, R } = x, b = R.b, y = (x as any).tierY ?? Math.max(3.4, x.h * 0.5); if (x.h < 5.6 || x.flags.has("tiersWalk")) return;
  const gw = 1.4, zs = x.flags.has("tiers") ? [-F.d * 0.5] : [-F.d * 0.45];
  F.run(() => { for (const z of zs) {
    b.color(IRON); b.box(R.flat, -F.w / 2, y - 0.2, z - gw / 2, F.w / 2, y, z + gw / 2, "yzZ"); b.color("#7a5a3c"); b.box(R.mat("planks"), -F.w / 2, y, z - gw / 2, F.w / 2, y + 0.004, z + gw / 2, "Y");
    for (const s of [-1, 1]) R.b.at(0, 0, z + s * gw / 2, 0, () => railing(R, -F.w / 2, F.w / 2, y, { color: IRON, lace: true, h: 1.0, collide: false }));
  } });
}
function spiral(x: VX, t: string) {
  const { F, R } = x, b = R.b, top = Math.min(x.h - 0.4, ((x as any).tierY ?? 3.2) * (x.flags.has("tiers") ? 2 : 1)), r = 0.95, corners = /each corner|corners|four/.test(t) ? [-1, 1] : [-1];
  for (const s of corners) {
    const cx = s * (F.w / 2 - r - 0.25), cz = -F.d + r + 0.25 + (x.flags.has("apse") ? 0 : 0), foot = F.foot(cx, cz, 2 * r + 0.2, 2 * r + 0.2);
    if (!F.ok(foot)) continue; F.placed.push(foot);
    F.run(() => {
      b.color(IRON); b.cyl(R.flat, cx, 0, cz, 0.07, top + 1, 8);
      const n = Math.round(top / 0.2);
      for (let i = 0; i < n; i++) b.at(cx, (i + 1) * (top / n), cz, i * 0.42, () => { b.color(IRON); b.box(R.flat, 0, -0.04, -0.2, r, 0, 0.2, "yYzZX"); });
      b.occ = false; for (let i = 0; i <= n; i += 2) { const a = i * 0.42, px = cx + Math.cos(a) * r, pz = cz - Math.sin(a) * r; b.box(R.flat, px - 0.015, (i + 1) * (top / n), pz - 0.015, px + 0.015, (i + 1) * (top / n) + 0.95, pz + 0.015, "xXzZ"); } b.occ = true;
      circL(R, cx, cz, r + 0.05, 0, top + 1);
    });
  }
}
function vault(x: VX) {
  const { F, R } = x, b = R.b, rise = Math.min(F.w * 0.42, x.h * 0.4, 5), ys = x.h - rise, n = 10;
  F.run(() => { b.color("#c9bfae");
    for (let z = -1.2; z > -F.d + 0.6; z -= 3.4) for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI, a1 = ((i + 1) / n) * Math.PI, p = (a: number): [number, number, number] => [-Math.cos(a) * F.w / 2, ys + Math.pow(Math.sin(a), 0.8) * rise - 0.12, z];
      b.beam(R.mat("limestone"), p(a0), p(a1), 0.22, 0.2, [0, 0, 1]);
    }
    b.box(R.mat("limestone"), -0.1, x.h - 0.25, -F.d, 0.1, x.h, 0, "yxX");
  });
}
function stars(x: VX) {
  const { F, R } = x, b = R.b, r = rng(x.seed + 77), n = Math.min(260, Math.round((F.w * F.d) / 2.5));
  F.run(() => { b.occ = false; b.glow([1.4, 1.1, 0.4], [0.5, 0.4, 0.15]); b.color(GOLD);
    for (let i = 0; i < n; i++) { const px = (r() - 0.5) * (F.w - 0.6), pz = -0.3 - r() * (F.d - 0.6), s = 0.06 + r() * 0.08, y = x.h - 0.01; b.quad(R.mat("decal"), [px - s, y, pz + s], [px - s, y, pz - s], [px + s, y, pz - s], [px + s, y, pz + s]); }
    b.glow(null); b.occ = true; });
}
function dome(x: VX, t: string) {
  // the cell's ceiling is replaced (prepare sets ceil null): a flat ring at the springing + a dome with an oculus
  const { F, R } = x, b = R.b, cz = -F.d / 2, rd = Math.min(F.w, F.d) / 2 - 0.05, ys = x.h, hd = Math.min(rd * 0.75, 6), n = 20, oc = /oculus/.test(t) ? rd * 0.14 : 0;
  F.run(() => {
    b.color("#f1eee6");
    b.grid(R.flat, 32, 1, (u, v) => { const a = u * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), k = Math.min(F.w / 2 / Math.max(1e-3, Math.abs(ca)), F.d / 2 / Math.max(1e-3, Math.abs(sa))), rr = rd + (k - rd) * v; return [ca * rr, ys, cz - sa * rr, 0, -1, 0]; });
    b.grid(R.flat, n, 6, (u, v) => { const a = u * Math.PI * 2, e = (v * (Math.PI / 2)) * (1 - (oc / rd) * 0.9), r = Math.cos(e) * rd, ca = Math.cos(a), sa = Math.sin(a); return [ca * r, ys + Math.sin(e) * hd, cz - sa * r, -ca * Math.cos(e), -Math.sin(e), sa * Math.cos(e)]; }, true);
    if (oc) { b.glow([1.7, 1.8, 2.0], [0.05, 0.06, 0.1]); b.cyl(R.flat, 0, ys + hd - 0.05, cz, oc, 0.02, 16, { top: false, bot: true }); b.glow(null); R.daylight([0, ys + hd - 0.2, cz], [0, -1, 0], oc * 1.6, oc * 1.6, 0.9, false); }
    b.color("#d9d2c0"); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; b.beam(R.flat, [Math.cos(a) * rd, ys, cz - Math.sin(a) * rd], [Math.cos(a) * (oc || 0.3), ys + hd - 0.1, cz - Math.sin(a) * (oc || 0.3)], 0.12, 0.08); }
  });
}
function skylight(x: VX) {
  const { F, R } = x, b = R.b, y = x.h, sw = Math.min(F.w - 2, Math.max(2, F.w * 0.5)), sd = Math.min(F.d - 2, Math.max(2, F.d * 0.6)), cz = -F.d / 2;
  if (x.flags.has("dome")) return;
  F.run(() => {
    b.glow([1.5, 1.68, 1.95], [0.035, 0.05, 0.1]); b.box(R.flat, -sw / 2, y - 0.015, cz - sd / 2, sw / 2, y - 0.005, cz + sd / 2, "y"); b.glow(null);
    b.color("#8f9499"); for (let i = 0; i <= 6; i++) { const xx = -sw / 2 + (i * sw) / 6; b.box(R.flat, xx - 0.05, y - 0.25, cz - sd / 2, xx + 0.05, y - 0.01, cz + sd / 2, "yxX"); }
    for (let i = 0; i <= 3; i++) { const zz = cz - sd / 2 + (i * sd) / 3; b.box(R.flat, -sw / 2, y - 0.18, zz - 0.04, sw / 2, y - 0.01, zz + 0.04, "yzZ"); }
  });
  F.run(() => R.daylight([0, y - 0.2, cz], [0, -1, 0], sw, sd, 0.75, false));
}
function murals(x: VX, t: string) {
  const { F, R } = x, h = Math.min(3.2, x.h - 2.9); if (h < 1.0) return;
  const y = 2.3 + h / 2, kinds = /lake|landscape|scene|view|garden|paint/.test(t) ? ["landscape", "lake"] : ["landscape", "field", "abstract"]; let k = 0;
  for (const wh of ["left", "right"] as const) for (const tt of spans(x, wh, 1.8, x.h, 3)) F.wall(wh, tt, () => painting(R, 0, y, h, x.seed * 7 + k++, { kind: kinds[k % kinds.length], aspect: 3.4 / h + 0.2, frame: "#8a6f3c" }));
  if (!k && x.h > 7) for (const wh of ["left", "right"] as const) F.wall(wh, -F.d / 2, () => painting(R, 0, x.h - 1.4, 1.4, x.seed * 7 + k++, { kind: "landscape", aspect: Math.min(8, F.d * 0.7 / 1.4), frame: "#8a6f3c" }));
}
function banners(x: VX) {
  const { F, R } = x, b = R.b, len = Math.min(2.8, x.h - 3.0); if (len < 1.0) return;
  const cols = [...(x.pal.all.length ? x.pal.all : []), "#b31b1b", "#2f4a5e", "#3d5a4c", "#c9a23a", "#5a3a4a", "#2f5a5e"], n = Math.max(3, Math.min(9, Math.round(F.d / 3.2)));
  F.run(() => { b.occ = false; for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const xx = s * Math.min(F.w * 0.28, 4), z = -1.8 - (i * (F.d - 3)) / Math.max(1, n - 1), y1 = x.h - 0.4, y0 = y1 - len, c = cols[(i * 2 + (s > 0 ? 1 : 0)) % cols.length];
    b.color(IRON); b.box(R.flat, xx - 0.5, y1, z - 0.015, xx + 0.5, y1 + 0.04, z + 0.015); b.box(R.flat, xx - 0.01, y1, z - 0.01, xx + 0.01, x.h, z + 0.01, "xXzZ");
    b.color(c); b.quad(R.mat("flatDS"), [xx - 0.45, y0 + 0.25, z], [xx + 0.45, y0 + 0.25, z], [xx + 0.45, y1, z], [xx - 0.45, y1, z]); b.tri(R.mat("flatDS"), [xx - 0.45, y0 + 0.25, z], [xx, y0, z], [xx + 0.45, y0 + 0.25, z]);
    b.color(lum(c) > 0.5 ? "#2a2622" : "#efe6cf"); b.quad(R.mat("flatDS"), [xx - 0.2, y0 + len * 0.45, z + 0.003], [xx + 0.2, y0 + len * 0.45, z + 0.003], [xx + 0.2, y0 + len * 0.45 + 0.4, z + 0.003], [xx - 0.2, y0 + len * 0.45 + 0.4, z + 0.003]);
  } b.occ = true; });
}
function frieze(x: VX) {
  const { F, R } = x, b = R.b, y0 = x.h - 1.1, y1 = x.h - 0.55; if (x.h < 4.5) return;
  F.run(() => { for (const [ax, az, bx, bz] of [[-F.w / 2, 0, -F.w / 2, -F.d], [F.w / 2, -F.d, F.w / 2, 0], [-F.w / 2, -F.d, F.w / 2, -F.d]] as const) {
    const len = Math.hypot(bx - ax, bz - az), ry = -Math.atan2(bz - az, bx - ax);
    R.b.at(ax, 0, az, ry, () => { b.color("#cfc6b2"); b.box(R.mat("limestone"), 0, y0, 0, len, y1, 0.08, "yYZ"); b.color("#8f8574"); for (let u = 0.4; u < len - 0.4; u += 0.32) b.box(R.flat, u, y0 + 0.17, 0.081, u + 0.2, y1 - 0.17, 0.082, "Z"); });
  } });
}
function corbels(x: VX) {
  const { F, R } = x, b = R.b, y = x.h, wood = "#5a3e2a";
  F.run(() => { for (let z = -1.6; z > -F.d + 0.8; z -= 2.8) { b.color(wood); b.box(R.mat("grain"), -F.w / 2, y - 0.4, z - 0.15, F.w / 2, y, z + 0.15, "yzZ");
    for (const s of [-1, 1]) { b.color("#6e4b2e"); b.box(R.mat("grain"), s * F.w / 2 - (s > 0 ? 0.55 : -0.55), y - 0.95, z - 0.18, s * F.w / 2, y - 0.4, z + 0.18, "xXyzZ"); } } });
}
function fireplaceFeat(x: VX, t: string) {
  const { F, R } = x, stone: Surf = /marble/.test(t) ? { mat: "marble", color: "#e6e0d4" } : /brick/.test(t) ? { mat: "brick", color: "#a5563e" } : { mat: "limestone", color: "#ddd2bc" }, w = Math.min(3.4, Math.max(2.0, F.w * 0.22)), hgt = /large|grand|great/.test(t) ? 2.0 : 1.5, D = 0.7;
  const tryWall = (wh: "back" | "left" | "right", tt: number) => {
    if (!F.wallFree(wh, tt, w / 2 + 0.2, 2.6)) return false;
    const foot = wh === "back" ? F.foot(tt, -F.d + D / 2, w + 0.3, D) : F.foot(wh === "left" ? -F.w / 2 + D / 2 : F.w / 2 - D / 2, tt, D, w + 0.3);
    if (!F.ok(foot)) return false; F.placed.push(foot);
    F.wall(wh, tt, () => { fireplace(R, w, hgt, stone, x.h > 5 ? Math.min(2.2, x.h - hgt - 1.2) : 0); if (/inscription|carved/.test(t)) { R.b.color("#8f8574"); for (let i = 0; i < 3; i++) R.b.box(R.flat, -w * 0.32, hgt + 0.5 + i * 0.22, 0.34, w * 0.32, hgt + 0.56 + i * 0.22, 0.345, "Z"); } });
    F.run(() => { const p = wh === "back" ? [tt, -F.d + 2.2] : [wh === "left" ? -F.w / 2 + 2.2 : F.w / 2 - 2.2, tt]; R.b.at(p[0], 0, p[1], 0, () => rug(R, -1.2, -0.9, 1.2, 0.9, x.pal.accent ?? "#7a2a24", "#c9a35a")); });
    return true;
  };
  if (!x.flags.has("backUsed") && !x.flags.has("apse") && tryWall("back", 0)) { x.flags.add("backUsed"); return; }
  for (const wh of ["left", "right"] as const) if (tryWall(wh, -F.d * 0.5) || tryWall(wh, -F.d * 0.3)) return;
}
function columns(x: VX, t: string) {
  const { F, R, P } = x, red = /red marble/.test(t), iron = /cast[- ]iron|iron/.test(t), metal = /steel|aluminium|aluminum/.test(t), lime = /limestone|stone/.test(t);
  const s: Surf = red ? { mat: "marble", color: "#8e2f2a" } : lime ? { mat: "limestone", color: "#ddd2b8" } : metal ? { mat: "flat", color: "#b9bcc0" } : /marble/.test(t) ? { mat: "marble", color: "#ece8df" } : { mat: "flat", color: "#e6dfd0" };
  const r = iron ? 0.12 : red ? 0.2 : 0.28, off = Math.min(F.w * 0.22, 3.2); if (F.w < 6) return;
  for (const sx of [-1, 1]) for (let z = -3; z > -F.d + 2; z -= Math.max(3.6, F.d / 5)) { const xx = sx * (F.w / 2 - off);
    F.put(xx, z, r * 2.6, r * 2.6, 0, () => { if (iron) { R.b.color(IRON); R.b.cyl(R.flat, 0, 0, 0, r, x.h, 10); R.b.color(BRASS); R.b.cyl(R.flat, 0, x.h - 0.5, 0, r * 1.2, 0.5, 10, { r1: r * 2.2 }); circL(R, 0, 0, r, 0, x.h); } else column(R, 0, 0, r, x.h, s, metal ? 4 : 14, metal); }, 0.6); }
  void P;
}
function partitions(x: VX) {
  const { F, R } = x, b = R.b, h = Math.min(3.2, x.h - 0.5), len = Math.min(F.w * 0.42, 6); let k = 0;
  for (const [i, z] of [-F.d * 0.38, -F.d * 0.7].entries()) { const xx = (i % 2 ? 1 : -1) * (F.w / 2 - len / 2 - 1.6);
    F.put(xx, z, len, 0.3, 0, () => { b.color("#f2f0ea"); b.box(R.flat, -len / 2, 0, -0.12, len / 2, h, 0.12); boxL(R, 0, 0, len, 0.24, 0, h);
      for (const side of [0, Math.PI]) R.b.at(0, 0, side ? -0.12 : 0.12, side, () => painting(R, 0, 1.6, 1.0, x.seed * 3 + k++, { aspect: 1.2, frame: "#2b2622", light: true })); }, 1.2); }
}
function carrels(x: VX) {
  const { F, R, P } = x;
  for (let z = -2; z > -F.d + 1.2; z -= 1.5) F.put(F.w / 2 - 0.55, z, 1.1, 1.4, -Math.PI / 2, () => carrel(R, 1.0, P.theme.wood), 0.02);
}
function catalogue(x: VX) {
  const { F, R } = x, b = R.b;
  F.put(-F.w * 0.25, -F.d * 0.3, 1.9, 0.8, 0, () => { b.color("#6e4b2e"); b.box(R.mat("grain"), -0.9, 0, -0.3, 0.9, 1.3, 0.3, "xXYzZ"); b.color("#8a6238"); for (let j = 0; j < 6; j++) for (let i = 0; i < 9; i++) { const px = -0.85 + i * 0.19; b.box(R.flat, px, 0.25 + j * 0.17, 0.3, px + 0.16, 0.39 + j * 0.17, 0.32, "Z"); }
    b.color(BRASS); for (let j = 0; j < 6; j++) for (let i = 0; i < 9; i++) { const px = -0.78 + i * 0.19; b.box(R.flat, px, 0.3 + j * 0.17, 0.32, px + 0.03, 0.33 + j * 0.17, 0.33, "Z"); } boxL(R, 0, 0, 1.8, 0.6, 0, 1.3); }, 0.6);
}
function stations(x: VX) {
  const { F, R } = x, names = ["Grill", "Hot Entrées", "Salad Bar", "Deli", "Pizza", "Soup", "Bakery"], ns = Math.max(2, Math.min(4, Math.floor((F.w - 2) / 3.4)));
  if (x.flags.has("dining") || x.flags.has("eatery")) return;
  for (let i = 0; i < ns; i++) F.put(-((ns - 1) * 3.4) / 2 + i * 3.4, -F.d + 1.2, 3.0, 0.9, 0, () => station(R, 2.8, names[(i + x.seed) % names.length], { seed: x.seed + i }), 0.25);
}
function pool(x: VX, t: string) {
  if (x.flags.has("reactor")) return; // a reactor pool is not a swimming pool
  const { F, R } = x, b = R.b, lanes = /(\d+)\s*lane/.exec(t) ? Math.min(10, +/(\d+)\s*lane/.exec(t)![1]) : 6, pw = Math.min(F.w - 4.4, lanes * 2.3), pl = Math.min(F.d - 5.5, 25), cz = -F.d / 2 - 0.5;
  if (pw < 5 || pl < 8) return;
  F.placed.push(F.foot(0, cz, pw + 1, pl + 1));
  F.run(() => {
    const x0 = -pw / 2, x1 = pw / 2, z0 = cz - pl / 2, z1 = cz + pl / 2;
    // the room floor is one slab, so the basin reads from its tiled bottom colour, lane lines and a raised coping
    b.color("#4f9fb8"); b.quad(R.mat("tile"), [x0, 0.012, z1], [x1, 0.012, z1], [x1, 0.012, z0], [x0, 0.012, z0]);
    const lw = pw / lanes; b.color("#1d3a5a"); for (let i = 0; i < lanes; i++) { const cx = x0 + (i + 0.5) * lw; b.quad(R.mat("decal"), [cx - 0.12, 0.02, z1 - 2], [cx + 0.12, 0.02, z1 - 2], [cx + 0.12, 0.02, z0 + 2], [cx - 0.12, 0.02, z0 + 2]); }
    b.color("#7fc4d6"); b.quad(R.mat("water"), [x0, 0.06, z1], [x1, 0.06, z1], [x1, 0.06, z0], [x0, 0.06, z0]);
    b.color("#e9e6de"); b.box(R.flat, x0 - 0.3, 0, z0 - 0.3, x1 + 0.3, 0.12, z0, "yYzZ"); b.box(R.flat, x0 - 0.3, 0, z1, x1 + 0.3, 0.12, z1 + 0.3, "yYzZ"); b.box(R.flat, x0 - 0.3, 0, z0, x0, 0.12, z1, "xXY"); b.box(R.flat, x1, 0, z0, x1 + 0.3, 0.12, z1, "xXY");
    b.occ = false; for (let i = 1; i < lanes; i++) { const xx = x0 + i * lw; for (let k = 0; k < 10; k++) { b.color(k % 2 ? "#c23b2e" : "#2f5fae"); b.box(R.flat, xx - 0.04, 0.06, z0 + (k * pl) / 10, xx + 0.04, 0.12, z0 + ((k + 1) * pl) / 10); } } b.occ = true;
    b.color("#efece6"); for (let i = 0; i < lanes; i++) { const cx = x0 + (i + 0.5) * lw; b.box(R.flat, cx - 0.25, 0, z1 + 0.05, cx + 0.25, 0.7, z1 + 0.55, "xXYzZ"); }
    boxL(R, 0, cz, pw, pl, -3, 3); boxL(R, 0, z1 + 0.3, pw, 0.55, 0, 0.7);
  });
}
function rink(x: VX) {
  const { F, R } = x, b = R.b, rl = Math.min(F.d - 6, 56), rw = Math.min(F.w - 5, 26), cz = -F.d / 2 - 0.6;
  if (rl < 12 || rw < 8) return;
  F.placed.push(F.foot(0, cz, rw + 1, rl + 1));
  F.run(() => {
    const x0 = -rw / 2, x1 = rw / 2, z0 = cz - rl / 2, z1 = cz + rl / 2;
    b.color("#eef4f7"); b.quad(R.mat("ice"), [x0, 0.02, z1], [x1, 0.02, z1], [x1, 0.02, z0], [x0, 0.02, z0]);
    const ln = (za: number, zb: number, c: string) => { b.color(c); b.quad(R.mat("decal"), [x0, 0.03, zb], [x1, 0.03, zb], [x1, 0.03, za], [x0, 0.03, za]); };
    ln(cz - 0.15, cz + 0.15, "#c23b2e"); ln(cz - rl * 0.17 - 0.15, cz - rl * 0.17 + 0.15, "#2f5fae"); ln(cz + rl * 0.17 - 0.15, cz + rl * 0.17 + 0.15, "#2f5fae");
    for (const zz of [z0 + 3.4, z1 - 3.4]) ln(zz - 0.03, zz + 0.03, "#c23b2e");
    b.color("#c23b2e"); for (const [cx, cc] of [[0, cz], [-rw * 0.28, cz - rl * 0.32], [rw * 0.28, cz - rl * 0.32], [-rw * 0.28, cz + rl * 0.32], [rw * 0.28, cz + rl * 0.32]] as [number, number][]) for (let i = 0; i < 24; i++) { const a0 = (i / 24) * Math.PI * 2, a1 = ((i + 1) / 24) * Math.PI * 2, r0 = 4.4, r1 = 4.5; b.quad(R.mat("decal"), [cx + Math.cos(a0) * r1, 0.031, cc + Math.sin(a0) * r1], [cx + Math.cos(a1) * r1, 0.031, cc + Math.sin(a1) * r1], [cx + Math.cos(a1) * r0, 0.031, cc + Math.sin(a1) * r0], [cx + Math.cos(a0) * r0, 0.031, cc + Math.sin(a0) * r0]); }
    // dasher boards + glass
    for (const [ax, az, bx, bz] of [[x0, z0, x0, z1], [x1, z0, x1, z1], [x0, z0, x1, z0], [x0, z1, x1, z1]] as const) {
      const len = Math.hypot(bx - ax, bz - az), ry = -Math.atan2(bz - az, bx - ax);
      R.b.at(ax, 0, az, ry, () => { b.color("#f4f4f0"); b.box(R.flat, 0, 0, -0.08, len, 1.07, 0.08); b.color("#d9b12a"); b.box(R.flat, 0, 0, -0.085, len, 0.22, 0.085, "zZ"); b.color("#2b2622"); b.box(R.flat, 0, 1.07, -0.09, len, 1.12, 0.09, "Y"); b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), 0, 1.12, -0.01, len, 2.6, 0.01, "zZ"); b.occ = true; });
    }
    boxL(R, 0, cz, rw + 0.2, rl + 0.2, -1, 2.6);
  });
}
function mirrors(x: VX, t: string) {
  const { F, R } = x, b = R.b, barre = /barre/.test(t) || x.text.includes("barre");
  F.wall("back", 0, () => { b.color("#b9c4c8"); b.box(R.mat("polish"), -F.w / 2 + 0.3, 0.3, 0.01, F.w / 2 - 0.3, Math.min(2.6, x.h - 0.4), 0.03, "Z"); b.color("#8f9499"); for (let u = -F.w / 2 + 0.3; u <= F.w / 2 - 0.3 + 0.01; u += (F.w - 0.6) / Math.max(1, Math.round((F.w - 0.6) / 1.2))) b.box(R.flat, u - 0.015, 0.3, 0.03, u + 0.015, Math.min(2.6, x.h - 0.4), 0.035, "Z");
    if (barre) { b.color("#c9a271"); b.tube(R.flat, [-F.w / 2 + 0.5, 1.0, 0.25], [F.w / 2 - 0.5, 1.0, 0.25], 0.025, 6); for (let u = -F.w / 2 + 0.6; u < F.w / 2 - 0.5; u += 1.5) { b.color("#8f9499"); b.box(R.flat, u - 0.02, 0.98, 0.03, u + 0.02, 1.02, 0.25); } }
    boxL(R, 0, 0.16, F.w, 0.32, 0, 1.2); });
  reserveBack(x, 0.4); x.flags.add("backUsed");
}
function shelves(x: VX) {
  const { F, R, P } = x; if (x.flags.has("tiers")) return;
  for (const wh of ["left", "right", "back"] as const) for (const tt of spans(x, wh, 1.3, 2.3, 4)) {
    const foot = wh === "back" ? F.foot(tt, -F.d + 0.17, 2.6, 0.34) : F.foot(wh === "left" ? -F.w / 2 + 0.17 : F.w / 2 - 0.17, tt, 0.34, 2.6);
    if (!F.ok(foot)) continue; F.placed.push(foot); F.wall(wh, tt, () => bookcase(R, 2.5, Math.min(2.4, x.h - 0.6), 0.32, P.theme.wood));
  }
}
function sarcophagi(x: VX, t: string) {
  const { F, R } = x, b = R.b, n = /sarcophagi|tombs|chests/.test(t) || /and the/.test(t) ? 3 : 1, mar = R.mat("marble");
  const xs = n === 1 ? [0] : [-Math.min(F.w * 0.3, 1.9), 0, Math.min(F.w * 0.3, 1.9)];
  xs.forEach((xx, i) => F.put(xx, -F.d * 0.6, 1.3, 2.6, 0, () => {
    b.color(i === 1 || n === 1 ? "#f1ede4" : "#e2dccf"); b.box(mar, -0.55, 0, -1.15, 0.55, 0.9, 1.15, "xXYzZ"); b.color("#d9d0bf"); b.box(mar, -0.62, 0.9, -1.22, 0.62, 1.0, 1.22, "xXYzZ");
    b.color("#c9bfae"); for (const s of [-1, 1]) b.box(mar, s * 0.56 - 0.01, 0.15, -0.9, s * 0.56 + 0.01, 0.75, 0.9, s < 0 ? "x" : "X");
    if (i === 1 || n === 1) { // recumbent figure under a drape: soft rounded mass, no face
      b.color("#f4f1ea"); b.box(mar, -0.32, 1.0, -0.95, 0.32, 1.22, 0.75, "xXYzZ"); b.box(mar, -0.26, 1.22, -0.8, 0.26, 1.32, 0.55, "xXYzZ"); b.at(0, 1.0, -0.98, 0, () => b.lathe(mar, [[0.02, 0], [0.2, 0.05], [0.22, 0.2], [0.14, 0.32], [0.02, 0.34]], 10));
      b.color("#e9e4d8"); b.box(mar, -0.34, 1.0, 0.75, 0.34, 1.12, 1.05, "xXYzZ"); }
    boxL(R, 0, 0, 1.3, 2.5, 0, 1.4);
  }, 0.5));
}
function sculptures(x: VX) {
  const { F, R } = x; let k = 0;
  for (const [px, pz] of [[-F.w * 0.3, -F.d * 0.35], [F.w * 0.3, -F.d * 0.35], [-F.w * 0.3, -F.d * 0.7], [F.w * 0.3, -F.d * 0.7]] as [number, number][]) if (F.put(px, pz, 0.9, 0.9, 0, () => plinth(R, 0.7, 1.0, k % 2 ? "vase" : "form", "#efece6", x.seed + k), 0.6)) k++;
}
function pediment(x: VX) {
  const { F, R } = x, b = R.b, w = Math.min(F.w * 0.6, 8), y = Math.max(2.6, x.h - 2.6); if (x.h < 4) return;
  const wh = x.flags.has("backUsed") ? (F.wallFree("left", -F.d / 2, w / 2, x.h) ? "left" : "right") : "back";
  F.wall(wh, wh === "back" ? 0 : -F.d / 2, () => { const lb = R.art(x.seed + 5, 4, "relief"); b.color("#e4ddcf"); b.tri(R.flat, [-w / 2, y, 0.06], [w / 2, y, 0.06], [0, y + w * 0.16, 0.06]); R.sign(lb, 0, y + w * 0.05, 0.07, w * 0.09); b.color("#d8cfb8"); b.box(R.flat, -w / 2 - 0.2, y - 0.25, 0, w / 2 + 0.2, y, 0.25, "yYZ"); });
}
function vitrines(x: VX) { const { F, R } = x; for (let i = 0; i < 3; i++) { const vx = -F.w * 0.25 + i * F.w * 0.25; if (!F.onAxis(vx, 0.65)) F.put(vx, -F.d * 0.5, 1.3, 0.8, 0, () => vitrine(R, 1.2, 0.7, x.seed + i), 0.6); } }
function grandPiano(x: VX, t: string) {
  const { F, R } = x, b = R.b, n = /two|pair/.test(t) ? 2 : 1;
  for (let i = 0; i < n; i++) F.put((i ? 1 : -1) * Math.min(2.4, F.w * 0.2) * (n - 1), x.flags.has("stage") ? -F.d + 2.6 : -F.d * 0.5, 1.6, 2.2, 0.3, () => {
    b.color("#1e1b19"); b.box(R.mat("polish"), -0.75, 0.62, -1.0, 0.75, 0.95, 0.75, "xXyYzZ"); b.box(R.flat, -0.75, 0.62, 0.75, 0.75, 0.82, 1.0, "xXYZ");
    b.color("#f3f0e6"); b.box(R.flat, -0.7, 0.82, 0.75, 0.7, 0.84, 0.98, "Y"); for (const [lx, lz] of [[-0.6, -0.85], [0.6, -0.85], [0, 0.8]]) { b.color("#1e1b19"); b.box(R.flat, lx - 0.05, 0, lz - 0.05, lx + 0.05, 0.62, lz + 0.05, "xXzZ"); }
    b.quad(R.flat, [0.75, 0.95, -1.0], [0.75, 0.95, 0.7], [-0.2, 1.75, 0.7], [-0.2, 1.75, -1.0]); boxL(R, 0, 0, 1.5, 2.0, 0, 1.0);
  }, 0.5);
}
function bell(x: VX) {
  const { F, R } = x, b = R.b;
  F.put(F.w * 0.3, -F.d * 0.25, 1.8, 1.4, 0, () => { b.color("#5a3a24"); for (const s of [-1, 1]) b.box(R.mat("grain"), s * 0.8 - 0.08, 0, -0.08, s * 0.8 + 0.08, 1.9, 0.08); b.box(R.mat("grain"), -0.9, 1.9, -0.1, 0.9, 2.05, 0.1);
    b.color("#7a6a3e"); b.at(0, 0.75, 0, 0, () => b.lathe(R.mat("polish"), [[0.6, 0], [0.55, 0.1], [0.42, 0.45], [0.36, 0.9], [0.2, 1.05], [0.02, 1.1]], 16)); b.color("#5a3a24"); b.box(R.flat, -0.05, 1.85, -0.05, 0.05, 1.9, 0.05); boxL(R, 0, 0, 1.8, 1.3, 0, 2.05); }, 0.6);
}
function mapCabinet(x: VX) {
  const { F, R } = x, b = R.b;
  F.put(-F.w * 0.3, -F.d * 0.25, 2.3, 1.1, 0, () => { b.color("#4a3323"); b.box(R.mat("grain"), -1.1, 0, -0.45, 1.1, 1.0, 0.45, "xXYzZ"); b.color("#6e4b2e"); for (let i = 0; i < 4; i++) b.box(R.mat("grain"), -1.0 + i * 0.52, 0.12, 0.45, -0.56 + i * 0.52, 0.88, 0.48, "xXyYZ"); b.color("#7a5a3c"); b.box(R.mat("grain"), -1.15, 1.0, -0.5, 1.15, 1.06, 0.5); boxL(R, 0, 0, 2.2, 0.9, 0, 1.06); }, 0.6);
}
function deskFeat(x: VX, t: string) {
  const { F, R, P } = x, w = /single|central|merged|long/.test(t) ? Math.min(7, F.w * 0.4) : 3.2;
  F.put(0, -Math.min(F.d * 0.42, 7), w + 0.4, 1.6, 0, () => { counter(R, w, 0.8, 1.05, P.theme.wood, "#e4e2dc", "grain"); for (let i = 0; i < Math.max(1, Math.round(w / 2.4)); i++) R.b.at(-w / 2 + 1.2 + i * 2.4, 0, -0.8, 0, () => chair(R, "#2f3336", "#3a3f44")); }, 0.8);
}
function cafeFeat(x: VX, t: string) {
  if (x.flags.has("eatery")) return; // the eatery programme builds the counter (rooms/eatery.ts)
  const { F, R, P } = x, cw = Math.min(5, F.w * 0.45), m = /(?:'|‘|")?([A-Z][\w'’ ]{3,28}(?:Café|Cafe|Deli|Coffee))/.exec(t);
  F.put(F.w / 2 - cw / 2 - 0.6, -F.d + 1.9, cw, 2.0, 0, () => cafeCounter(R, cw, m ? m[1].trim() : P.cafe ?? "Café", ["Coffee  ·  Espresso  ·  Tea", "Pastries  ·  Sandwiches"], { body: P.theme.wood as string }), 0.4);
}
function bleachers(x: VX) {
  const { F, R } = x, b = R.b, rows = Math.min(6, Math.floor((F.w * 0.2) / 0.8)); if (rows < 2 || x.c.y < 0) return; // a raked room already is the seating
  // a side wall's run between its doors: the stands never stand in a door's approach (closed doors to other rooms,
  // links, side entrances), so pick the longer clear stretch of the left or right wall, sampled in 0.25 m slices
  const dep = rows * 0.8, st = 0.25, za = -F.d + 2, zb = -2;
  let best: [number, number, number] | null = null; // [side, z0, z1]
  for (const sd of [-1, 1]) {
    const xc = sd * (F.w / 2 - dep / 2); let run0: number | null = null;
    for (let z = za; z <= zb + 1e-6; z += st) {
      const free = z + st <= zb + 1e-6 && F.ok(F.foot(xc, z + st / 2, dep, st));
      if (free && run0 === null) run0 = z;
      if (!free && run0 !== null) { if (!best || z - run0 > best[2] - best[1]) best = [sd, run0, z]; run0 = null; }
    }
  }
  if (!best || best[2] - best[1] < 4) return;
  const [sd, z0, z1] = best, zm = (z0 + z1) / 2, len = z1 - z0;
  F.placed.push(F.foot(sd * (F.w / 2 - dep / 2), zm, dep, len));
  // tiers rise toward the wall, facing into the room
  F.run(() => { for (let i = 0; i < rows; i++) { const xa = sd * (F.w / 2 - i * 0.8), xb = sd * (F.w / 2 - (i + 1) * 0.8), top = 0.42 * (rows - i); b.color(i % 2 ? "#8a6a45" : "#9a7650"); b.box(R.mat("grain"), Math.min(xa, xb), 0, z0, Math.max(xa, xb), top, z1, sd < 0 ? "XYzZ" : "xYzZ"); boxL(R, (xa + xb) / 2, zm, 0.8, len, -1, top); } });
}
function scaffold(x: VX) {
  const { F, R } = x, b = R.b;
  for (const [px, pz] of [[-F.w * 0.25, -F.d * 0.35], [F.w * 0.25, -F.d * 0.65]] as [number, number][]) F.put(px, pz, 2.6, 1.6, 0, () => {
    const H = Math.min(x.h - 0.3, 3.6); b.color("#8f9499"); for (const sx of [-1.2, 1.2]) for (const sz of [-0.7, 0.7]) b.tube(R.flat, [sx, 0, sz], [sx, H, sz], 0.03, 6);
    for (const y of [1.8, H - 0.05]) { b.tube(R.flat, [-1.2, y, -0.7], [1.2, y, -0.7], 0.025, 6); b.tube(R.flat, [-1.2, y, 0.7], [1.2, y, 0.7], 0.025, 6); b.color("#b88a4a"); b.box(R.mat("grain"), -1.25, y, -0.7, 1.25, y + 0.05, 0.7); b.color("#8f9499"); }
    b.tube(R.flat, [-1.2, 0.2, -0.7], [1.2, 1.8, -0.7], 0.02, 5); for (const sx of [-1.2, 1.2]) for (const sz of [-0.7, 0.7]) circL(R, sx, sz, 0.08, 0, H);
    boxL(R, 0, 0, 2.5, 1.5, -0.2, H + 0.05); // the whole frame is solid (no walking through the bracing)
  }, 0.7);
}
function clock(x: VX) { const { F, R } = x, b = R.b, wh = F.wallFree("back", F.w * 0.3, 0.4, 3.5) ? "back" : "left"; F.wall(wh, wh === "back" ? F.w * 0.3 : -F.d * 0.5, () => { b.color("#2b2622"); b.cyl(R.flat, 0, 2.6, 0.02, 0.32, 0.01, 20); b.color("#f3efe4"); b.at(0, 0, 0.04, 0, () => {}); b.quad(R.flat, [-0.25, 2.35, 0.05], [0.25, 2.35, 0.05], [0.25, 2.85, 0.05], [-0.25, 2.85, 0.05]); }); }
function plants(x: VX) { const { F, R } = x; let k = 0; for (const [px, pz] of [[-F.w / 2 + 0.7, -F.d + 0.7], [F.w / 2 - 0.7, -F.d + 0.7], [-F.w / 2 + 0.7, -F.d / 2], [F.w / 2 - 0.7, -F.d / 2]] as [number, number][]) if (F.put(px, pz, 0.8, 0.8, 0, () => plant(R, 1.4 + (k % 2) * 0.6, x.seed + k), 0.1)) k++; }
function trophies(x: VX) { const { F, R, P } = x; for (const t of spans(x, "left", 1.4, 2.3, 2)) F.wall("left", t, () => wallCase(R, 2.6, 2.2, P.theme.wood, x.seed + (t | 0))); }
function tvScreen(x: VX) { const { F, R } = x; const wh = x.flags.has("backUsed") ? "left" : "back"; F.wall(wh, wh === "back" ? 0 : -F.d * 0.5, () => screen(R, Math.min(6, F.w * 0.35), Math.min(3.4, x.h * 0.3), Math.max(1.6, x.h * 0.3), "screen")); }
function stageFeat(x: VX) {
  const { F, R } = x, sd = Math.min(6, F.d * 0.26), sw = F.w - 0.2;
  F.run(() => R.b.at(0, 0, -F.d + sd, 0, () => stage(R, sw, sd, 0.95, { mat: "planks", color: "#5a4030" }, { curtain: x.pal.accent && lum(x.pal.accent) < 0.4 ? x.pal.accent : "#7a1f22", arch: Math.min(6, x.h - 2) })));
  reserveBack(x, sd + 0.6); x.flags.add("stage"); x.flags.add("backUsed");
}
function cinemaScreen(x: VX) {
  const { F, R } = x; if (x.flags.has("stage")) { F.wall("back", 0, () => screen(R, Math.min(12, F.w * 0.7), Math.min(6, x.h * 0.5), 2.2, "screen")); return; }
  F.wall("back", 0, () => screen(R, Math.min(12, F.w * 0.7), Math.min(6, x.h * 0.5), 1.4, "screen")); x.flags.add("screen"); x.flags.add("backUsed");
}
function clouds(x: VX) {
  const { F, R } = x, b = R.b, y = x.h - 0.5;
  F.run(() => { for (let i = 0; i < 6; i++) { const px = ((i % 3) - 1) * F.w * 0.28, pz = -F.d * (0.25 + 0.45 * Math.floor(i / 3)), w = Math.min(4, F.w * 0.2), d = Math.min(3, F.d * 0.18); b.color("#c9a271"); b.box(R.mat("slats"), px - w / 2, y - 0.06, pz - d / 2, px + w / 2, y, pz + d / 2, "yxXzZ"); R.lamp([px, y - 0.3, pz], "#ffe6c2", 1.4, 7, { size: 1 }); } });
}
function pod(x: VX) {
  const { F, R } = x, b = R.b, r = Math.min(F.w, F.d) * 0.3, y0 = Math.max(3.6, x.h * 0.45), cz = -F.d / 2; if (x.h < 7) return;
  F.run(() => { b.color("#f1eee6"); b.at(0, y0, cz, 0, () => b.lathe(R.flat, [[0.05, 0], [r * 0.6, 0.15], [r * 0.92, 0.6], [r, 1.4], [r, x.h - y0 - 0.6]], 24)); b.color("#3a3d40"); b.cyl(R.flat, 0, y0 + 1.2, cz, r * 1.01, 0.35, 24, { top: false }); });
}
function steelTruss(x: VX) {
  const { F, R } = x, b = R.b, y = x.h, dpt = Math.min(1.5, x.h * 0.12);
  F.run(() => { b.color("#6f7478"); for (let z = -2; z > -F.d + 1; z -= 4) { b.beam(R.flat, [-F.w / 2, y - 0.1, z], [F.w / 2, y - 0.1, z], 0.16, 0.16, [0, 1, 0]); b.beam(R.flat, [-F.w / 2, y - dpt, z], [F.w / 2, y - dpt, z], 0.14, 0.14); const n = Math.max(4, Math.round(F.w / 1.6)); for (let i = 0; i < n; i++) { const xa = -F.w / 2 + (i * F.w) / n, xb = -F.w / 2 + ((i + 1) * F.w) / n; b.beam(R.flat, [xa, i % 2 ? y - 0.1 : y - dpt, z], [xb, i % 2 ? y - dpt : y - 0.1, z], 0.08, 0.08); } } });
}
function stoneWall(x: VX, t: string) {
  const { F, R } = x, b = R.b, lime = /limestone|indiana/.test(t), h = x.h;
  if (x.flags.has("backUsed")) return;
  F.wall("back", 0, () => { b.color(lime ? "#ddd2b8" : "#a49d90"); b.box(R.mat(lime ? "limestone" : "llenroc"), -F.w / 2, 0, 0, F.w / 2, h, 0.18, "Z");
    b.color("#3a3d40"); for (let i = 0; i < Math.floor(F.w / 4); i++) for (const y of [1.2, 4.6]) if (y + 2.4 < h) { const u = -F.w / 2 + 2 + i * 4; b.box(R.flat, u - 0.6, y, 0.181, u + 0.6, y + 2.2, 0.19, "Z"); }
    boxL(R, 0, 0.09, F.w, 0.18, 0, h); });
  x.flags.add("backUsed");
}

function portraits(x: VX) {
  // portraits of real people → generic framed dark canvases (no faces, no likenesses)
  const { F, R } = x, b = R.b; let k = 0;
  for (const wh of ["left", "right", "back"] as const) for (const tt of spans(x, wh, 0.6, x.h, 3)) { if (k >= 6) return; F.wall(wh, tt, () => { b.color("#8a6a3a"); b.box(R.flat, -0.5, 1.35, 0, 0.5, 2.65, 0.06, "xXyYZ"); b.color("#2a221c"); b.box(R.flat, -0.42, 1.43, 0.06, 0.42, 2.57, 0.065, "Z"); b.color("#3a2e24"); b.box(R.flat, -0.3, 1.6, 0.066, 0.3, 2.4, 0.068, "Z"); }); k++; }
}
function fritted(x: VX) {
  const { F, R } = x, b = R.b, h = x.h - 0.4, c = /orange/.test(x.text) ? "#e0782a" : "#d8d2c4";
  F.wall("left", -F.d / 2, () => { b.occ = false; b.glow(glowC(c, 0.7), glowC(c, 0.04)); b.color(c); for (let i = 0; i < 5; i++) { const w = F.d * 0.16; b.box(R.flat, -F.d / 2 + 0.4 + i * F.d * 0.19, 2.6, 0.02, -F.d / 2 + 0.4 + i * F.d * 0.19 + w, h, 0.03, "Z"); } b.glow(null); b.occ = true; });
  F.run(() => R.lamp([-F.w / 2 + 1.5, x.h * 0.6, -F.d / 2], "#ffb070", 2.2, 14, { size: 2 }));
}
function hump(x: VX) {
  const { F, R } = x, b = R.b, r = Math.min(F.w, F.d) * 0.22, cz = -F.d * 0.6, cx = F.w * 0.18, hh = Math.min(2.4, x.h * 0.35);
  if (r < 2) return; if (!F.put(cx, cz, r * 2, r * 2, 0, () => { b.color("#b7b3aa"); b.lathe(R.mat("concrete"), [[r, 0], [r * 0.85, hh * 0.45], [r * 0.55, hh * 0.85], [0.02, hh]], 24); circL(R, 0, 0, r, -1, hh); }, 0.4)) return;
}
function lanesBowl(x: VX, t: string) {
  const { F, R } = x, b = R.b, n = Math.min(10, Math.floor((F.w - 2) / 1.9)), len = Math.min(F.d - 6, 19);
  if (n < 2 || len < 8) return; F.placed.push(F.foot(0, -F.d + 0.6 + len / 2, F.w, len + 1.2));
  F.run(() => { for (let i = 0; i < n; i++) { const cx = -F.w / 2 + 1 + (i + 0.5) * ((F.w - 2) / n); b.color("#c9a271"); b.box(R.mat("planks"), cx - 0.55, 0, -F.d + 0.6, cx + 0.55, 0.05, -F.d + 0.6 + len, "Y"); b.color("#2b2622"); b.box(R.flat, cx - 0.8, 0, -F.d + 0.6, cx - 0.55, 0.03, -F.d + 0.6 + len, "Y");
    b.color("#f4f1ea"); for (let k = 0; k < 4; k++) for (let j = 0; j <= k; j++) b.cyl(R.flat, cx + (j - k / 2) * 0.18, 0.05, -F.d + 1.2 + k * 0.18, 0.05, 0.38, 6); }
    b.color("#3a3d40"); b.box(R.flat, -F.w / 2, 2.2, -F.d + 0.6, F.w / 2, Math.min(x.h, 3.2), -F.d + 0.8, "Z");
    if (/light|neon|rock/.test(t)) { b.glow([0.9, 0.3, 1.6], [1.4, 0.4, 2.2]); b.box(R.flat, -F.w / 2, 2.15, -F.d + 0.82, F.w / 2, 2.2, -F.d + 0.84, "Z"); b.glow(null); }
    boxL(R, 0, -F.d + 0.6 + len / 2, F.w, len, -1, 3); });
}
function track(x: VX) {
  const { F, R } = x, b = R.b, w = F.w - 3, d = F.d - 4, cz = -F.d / 2 - 0.5;
  F.run(() => { b.color("#a8452e"); for (const [x0, z0, x1, z1] of [[-w / 2, cz - d / 2, w / 2, cz - d / 2 + 5], [-w / 2, cz + d / 2 - 5, w / 2, cz + d / 2], [-w / 2, cz - d / 2 + 5, -w / 2 + 5, cz + d / 2 - 5], [w / 2 - 5, cz - d / 2 + 5, w / 2, cz + d / 2 - 5]]) rug(R, x0, z0, x1, z1, "#a8452e", undefined, 0, "decal");
    b.color("#f4f1e8"); for (let i = 1; i < 5; i++) { const o = i; rug(R, -w / 2 + o, cz - d / 2 + o - 0.03, w / 2 - o, cz - d / 2 + o + 0.03, "#f4f1e8", undefined, 0.002, "decal"); rug(R, -w / 2 + o, cz + d / 2 - o - 0.03, w / 2 - o, cz + d / 2 - o + 0.03, "#f4f1e8", undefined, 0.002, "decal"); } });
}
function dichroic(x: VX) {
  const { F, R } = x, b = R.b, cz = -F.d / 2, top = x.h - 0.3, len = Math.min(x.h - 3, 10);
  F.run(() => { b.occ = false; const cols = ["#e04a8a", "#3ab0d0", "#e0c040", "#6ad06a"]; for (let i = 0; i < 9; i++) { const a = i * 0.7, r = 0.6 + (i % 3) * 0.4, c = cols[i % 4]; b.glow(glowC(c, 0.5), glowC(c, 0.3)); b.color(c); b.at(Math.cos(a) * r, 0, cz + Math.sin(a) * r, a, () => b.quad(R.mat("flatDS"), [-0.3, top - len + i * 0.3, 0], [0.3, top - len + i * 0.3, 0], [0.3, top - len + i * 0.3 + 1.6, 0], [-0.3, top - len + i * 0.3 + 1.6, 0])); } b.glow(null); b.occ = true; });
}
function cowspots(x: VX) {
  const { F, R } = x, b = R.b, r = rng(x.seed + 3);
  F.wall("left", -F.d / 2, () => { b.color("#f6f4ee"); b.box(R.flat, -F.d / 2 + 0.5, 0.2, 0.01, F.d / 2 - 0.5, Math.min(x.h - 0.3, 3), 0.02, "Z"); b.color("#1d1b19"); for (let i = 0; i < Math.round(F.d * 1.2); i++) { const cx = (r() - 0.5) * (F.d - 1.6), cy = 0.6 + r() * (Math.min(x.h - 0.3, 3) - 1), s = 0.2 + r() * 0.35; b.quad(R.mat("decal"), [cx - s, cy - s * 0.7, 0.025], [cx + s * 0.8, cy - s, 0.025], [cx + s, cy + s * 0.6, 0.025], [cx - s * 0.6, cy + s, 0.025]); } });
}
function telescope(x: VX) {
  const { F, R } = x, b = R.b, cz = -F.d / 2;
  F.put(0, cz, 1.6, 1.6, 0, () => { b.color("#3a3d40"); b.cyl(R.flat, 0, 0, 0, 0.35, 1.6, 12); b.box(R.flat, -0.2, 1.6, -0.2, 0.2, 2.0, 0.2); b.color("#b8924e"); b.beam(R.mat("polish"), [0, 2.0, 1.6], [0, 3.6, -1.8], 0.32, 0.32, [0, 1, 0], "xXyYzZ"); circL(R, 0, 0, 0.45, 0, 2.0); }, 0.5);
}
function implements_(x: VX) {
  const { F, R } = x, b = R.b; let k = 0;
  for (const wh of ["left", "right"] as const) for (const tt of spans(x, wh, 0.9, x.h, 3)) F.wall(wh, tt, () => { b.color(k++ % 2 ? "#5a4a3a" : "#6f6a60"); b.beam(R.flat, [-0.8, 2.2, 0.06], [0.8, 2.6, 0.06], 0.08, 0.06, [0, 0, 1]); b.box(R.flat, 0.5, 1.9, 0.03, 0.9, 2.4, 0.09); b.color("#3a3430"); b.cyl(R.flat, -0.6, 2.0, 0.06, 0.35, 0.04, 14); });
}
function ledDots(x: VX) {
  const { F, R } = x, b = R.b, r = rng(x.seed + 9), n = Math.min(400, Math.round(F.w * F.d * 0.8));
  F.run(() => { b.occ = false; b.glow([2.2, 2.2, 2.1], [2.6, 2.6, 2.5]); b.color("#ffffff"); for (let i = 0; i < n; i++) { const px = (r() - 0.5) * (F.w - 0.4), pz = -0.2 - r() * (F.d - 0.4), s = 0.035, y = x.h - 0.01; b.quad(R.mat("decal"), [px - s, y, pz + s], [px - s, y, pz - s], [px + s, y, pz - s], [px + s, y, pz + s]); } b.glow(null); b.occ = true; });
}
function communal(x: VX) {
  const { F, R, P } = x, len = Math.min(F.w - 4, 9);
  F.put(0, -F.d * 0.5, len + 1.4, 2.6, 0, () => { table(R, len, 1.2, 0.76, "#7a5232", { solid: true }); for (let i = 0; i < Math.floor(len / 0.8); i++) for (const s of [-1, 1]) R.b.at(-len / 2 + 0.4 + i * 0.8, 0, s * 0.95, s > 0 ? Math.PI : 0, () => chair(R, P.theme.wood, P.theme.seat)); }, 0.3);
}
function glassBricks(x: VX) {
  // glass-brick floor inserts lighting the level below (e.g. Sage Hall's Dyson Atrium): a row of steel-framed panels of
  // translucent block flush with the floor down the room's main walk — textured, softly lit from below at night, kept
  // clear of furniture (they were bare white emissive squares scattered under the café tables: read as stray decals)
  const { F, R } = x, b = R.b, n = Math.max(2, Math.min(5, Math.floor((F.d - 4) / 3.2))), S = 1.3;
  for (let i = 0; i < n; i++) {
    const pz = -2.6 - S / 2 - (i * (F.d - 5.2 - S)) / Math.max(1, n - 1);
    F.put(0, pz, S, S, 0, () => {
      b.color("#5d6266"); b.box(R.mat("decal"), -S / 2, 0, -S / 2, S / 2, 0.006, S / 2, "Y");
      b.occ = false; b.glow([0.62, 0.68, 0.7], [0.95, 0.9, 0.72]); b.color("#cfe0dc");
      b.quad(R.mat("inlay"), [-S / 2 + 0.06, 0.008, S / 2 - 0.06], [S / 2 - 0.06, 0.008, S / 2 - 0.06], [S / 2 - 0.06, 0.008, -S / 2 + 0.06], [-S / 2 + 0.06, 0.008, -S / 2 + 0.06]);
      b.glow(null); b.occ = true;
    }, 0.35);
  }
}
function crossStairs(x: VX) {
  // open stairs criss-crossing the upper void (above head height; the ground-floor stair is the spec room's walk)
  const { F, R } = x, b = R.b; if (x.h < 9) return;
  F.run(() => { for (const [k, s] of [[1, 1], [2, -1]] as [number, number][]) { const y0 = k * 4, run = Math.min(F.w * 0.6, 7); b.color("#f1f0ec"); for (let i = 0; i < 22; i++) { const xx = s * (-run / 2 + (i * run) / 22); b.box(R.flat, xx - run / 44, y0 + i * 0.18 - 0.05, -F.d * 0.5 - 0.6, xx + run / 44, y0 + i * 0.18, -F.d * 0.5 + 0.6, "yYxXzZ"); }
    b.occ = false; b.color("#dfe8ea"); b.quad(R.mat("glass"), [-s * run / 2, y0 + 0.9, -F.d * 0.5 - 0.62], [s * run / 2, y0 + 4.9, -F.d * 0.5 - 0.62], [s * run / 2, y0 + 3.9, -F.d * 0.5 - 0.62], [-s * run / 2, y0 - 0.1, -F.d * 0.5 - 0.62]); b.occ = true; } });
}
function cables(x: VX) {
  const { F, R } = x, b = R.b, y = (x as any).tierY ?? 3; if (!x.flags.has("tiers") || x.flags.has("tiersWalk")) return;
  F.run(() => { b.occ = false; b.color("#3a3d40"); for (const s of [-1, 1]) for (let z = -2; z > -F.d + 1; z -= 3) { const xx = s * (F.w / 2 - 1.2); b.box(R.flat, xx - 0.01, y, z - 0.01, xx + 0.01, x.h, z + 0.01, "xXzZ"); } b.occ = true; });
}

function pilasters(x: VX, t: string) {
  const { F, R } = x, b = R.b, col = /marble/.test(t) ? "#d9d6cf" : x.pal.light ?? "#e6dfd0", fl = /flut/.test(t);
  for (const wh of ["left", "right"] as const) for (let tt = -1.5; tt > -F.d + 1; tt -= 3.2) { if (!F.wallFree(wh, tt, 0.4, x.h)) continue;
    F.wall(wh, tt, () => { b.color(col); b.box(R.mat(/marble/.test(t) ? "marble" : "flat"), -0.3, 0, 0, 0.3, x.h - 0.3, 0.1, "xXZ"); if (fl) { b.color(col, 0.78); for (let i = 0; i < 5; i++) b.box(R.flat, -0.22 + i * 0.11, 0.3, 0.1, -0.19 + i * 0.11, x.h - 0.6, 0.102, "Z"); } boxL(R, 0, 0.06, 0.62, 0.12, 0, x.h); }); }
}

function climbWall(x: VX, t: string) {
  // natural-rock-style climbing wall: faceted grey-brown panels with coloured holds, ropes, pads at the foot
  const { F, R } = x, b = R.b, r = rng(x.seed + 41), h = Math.min(x.h - 0.4, /boulder/.test(t) ? 4.2 : 12), w = Math.min(F.w - 1.0, /boulder/.test(t) ? 9 : 16), wh = x.flags.has("backUsed") ? "left" : "back";
  if (!F.wallFree(wh, wh === "back" ? 0 : -F.d / 2, 1.0, 2.4)) return;
  F.wall(wh, wh === "back" ? 0 : -F.d / 2, () => {
    const nx = Math.max(3, Math.round(w / 1.6)), ny = Math.max(2, Math.round(h / 1.6)), dz = (i: number, j: number) => 0.12 + 0.28 * Math.abs(Math.sin(i * 1.7 + j * 2.3 + x.seed));
    b.color("#9a8c7c"); b.grid(R.mat("concrete"), nx, ny, (u, v) => { const i = Math.round(u * nx), j = Math.round(v * ny), z = dz(i, j); return [-w / 2 + u * w, 0.15 + v * (h - 0.15), z, 0, 0, 1]; });
    const cols = ["#d63a2f", "#2f6fd6", "#e0c03a", "#3aa04a", "#e07a2a", "#9a3fc0", "#f2f2f2"];
    for (let k = 0; k < Math.round(w * h * 1.2); k++) { const px = -w / 2 + 0.3 + r() * (w - 0.6), py = 0.4 + r() * (h - 0.6), c = cols[(r() * cols.length) | 0]; b.color(c); b.box(R.flat, px - 0.07, py - 0.05, 0.38, px + 0.07, py + 0.06, 0.48, "xXyYZ"); }
    if (h > 6) { b.occ = false; b.color("#e8e2d0"); for (let i = 0; i < 4; i++) { const px = -w / 2 + (i + 0.5) * (w / 4); b.box(R.flat, px - 0.012, 0.3, 0.6, px + 0.012, h, 0.62, "xXzZ"); } b.occ = true; }
    b.color("#2f4a6a"); b.box(R.flat, -w / 2, 0, 0.5, w / 2, 0.32, 2.3, "xXYZ"); boxL(R, 0, 0.3, w, 0.6, 0, h);
    floorL(R, -w / 2, 0.5, w / 2, 2.3, 0.32); // the crash pads are walkable (a step up), not a slab to sink into
  });
  F.placed.push(wh === "back" ? F.foot(0, -F.d + 1.4, w, 1.8) : F.foot(-F.w / 2 + 1.4, -F.d / 2, 1.8, w)); // nothing stands on the pads
  x.flags.add("backUsed");
}
function mats(x: VX, t: string) {
  // wrestling / crash mats: a big padded floor with competition circles
  const { F, R } = x, b = R.b, mw = Math.min(F.w - 2, 16), md = Math.min(F.d - 3, 16), cz = -F.d / 2 - 0.3, circles = /wrestl/.test(t);
  F.run(() => {
    b.color(circles ? "#b31b1b" : "#2f4a6a"); b.box(R.flat, -mw / 2, 0, cz - md / 2, mw / 2, 0.06, cz + md / 2, "xXYzZ"); floorL(R, -mw / 2, cz - md / 2, mw / 2, cz + md / 2, 0.06);
    if (circles) for (const cx of mw > 12 ? [-mw / 4, mw / 4] : [0]) { b.color("#f2efe6"); for (let i = 0; i < 32; i++) { const a0 = (i / 32) * Math.PI * 2, a1 = ((i + 1) / 32) * Math.PI * 2, r0 = Math.min(4.3, mw / 4 - 0.3), r1 = r0 + 0.12; b.quad(R.mat("decal"), [cx + Math.cos(a0) * r1, 0.065, cz + Math.sin(a0) * r1], [cx + Math.cos(a1) * r1, 0.065, cz + Math.sin(a1) * r1], [cx + Math.cos(a1) * r0, 0.065, cz + Math.sin(a1) * r0], [cx + Math.cos(a0) * r0, 0.065, cz + Math.sin(a0) * r0], undefined, 99); } b.color("#c9a24a"); b.cyl(R.mat("decal"), cx, 0.066, cz, 0.5, 0.001, 16, { top: true }); }
  });
  F.placed.push(F.foot(0, cz, mw, md));
}
function steppedCourt(x: VX) {
  // a stepped, skylit courtyard of daylight sunk through the floors: three terraces down to a planted floor
  const { F, R } = x, b = R.b, cz = -F.d * 0.5, s0 = Math.min(F.w, F.d) * 0.36; if (s0 < 3) return;
  if (!F.put(0, cz, s0 * 2 + 0.4, s0 * 2 + 0.4, 0, () => {
    for (let k = 0; k < 3; k++) { const sz = s0 - k * s0 * 0.26, y = 0.45 * (k + 1); b.color(k % 2 ? "#cfcbc3" : "#bdb9b0"); b.box(R.mat("concrete"), -sz, 0, -sz, sz, y, sz, "xXYzZ"); }
    plant(R, 1.6, x.seed); boxL(R, 0, 0, s0 * 2, s0 * 2, 0, 1.4);
  }, 0.4)) return;
  skylight(x);
}
function voids(x: VX) {
  // double-height voids carved through the floor above: an opening in the ceiling ringed by a glass rail, daylight
  const { F, R } = x, b = R.b, y = x.h, vw = Math.min(F.w * 0.5, 6), vd = Math.min(F.d * 0.3, 5), cz = -F.d * 0.45;
  F.run(() => {
    b.color("#f2f1ec"); for (const s of [-1, 1]) b.box(R.flat, -vw / 2, y, cz + s * vd / 2 - 0.01, vw / 2, y + 3.2, cz + s * vd / 2 + 0.01, s < 0 ? "Z" : "z");
    for (const s of [-1, 1]) b.box(R.flat, s * vw / 2 - 0.01, y, cz - vd / 2, s * vw / 2 + 0.01, y + 3.2, cz + vd / 2, s < 0 ? "X" : "x");
    b.glow([1.4, 1.55, 1.8], [0.06, 0.07, 0.1]); b.box(R.flat, -vw / 2, y + 3.2, cz - vd / 2, vw / 2, y + 3.21, cz + vd / 2, "y"); b.glow(null);
    b.occ = false; b.color("#dfe8ea"); for (const s of [-1, 1]) b.box(R.mat("glass"), -vw / 2, y + 0.3, cz + s * vd / 2 - 0.01, vw / 2, y + 1.3, cz + s * vd / 2 + 0.01, "zZ"); b.occ = true;
    R.daylight([0, y + 3.0, cz], [0, -1, 0], vw, vd, 0.6, false);
  });
}
function shopBenches(x: VX) {
  // project / maker shops: heavy workbenches with vices, machine tools, storage cages
  const { F, R } = x, b = R.b;
  for (let i = 0; i < 4; i++) F.put(-F.w * 0.22 + (i % 2) * F.w * 0.44, -F.d * (0.35 + Math.floor(i / 2) * 0.3), 2.6, 1.2, 0, () => { table(R, 2.4, 0.9, 0.92, "#8a6a45", { solid: true, top: "#c9a271" }); b.color("#3a3d40"); b.box(R.flat, -1.0, 0.92, -0.2, -0.7, 1.08, 0.2); b.box(R.flat, 0.6, 0.92, -0.3, 1.0, 1.25, 0.1); }, 0.5);
  for (const t of [-F.d * 0.3, -F.d * 0.65]) if (F.wallFree("right", t, 0.8)) F.put(F.w / 2 - 0.6, t, 1.0, 1.4, 0, () => { b.color("#d9d6cf"); b.box(R.flat, -0.45, 0, -0.65, 0.45, 1.5, 0.65, "xXYzZ"); b.color("#2b2d2f"); b.box(R.flat, -0.47, 1.0, -0.4, -0.45, 1.3, 0.4, "x"); boxL(R, 0, 0, 0.9, 1.3, 0, 1.5); }, 0.2);
}
function honorWall(x: VX) {
  // a Wall of Honor: rows of etched crystal plates on a dark panel
  const { F, R } = x, b = R.b, wh = F.wallFree("left", -F.d * 0.5, 2.0, 3) ? "left" : "right";
  F.wall(wh, -F.d * 0.5, () => { b.color("#2a2622"); b.box(R.flat, -2.0, 0.9, 0, 2.0, 2.7, 0.04, "xXyYZ"); b.occ = false; b.glow([1.5, 1.55, 1.6], [0.9, 0.9, 1.0]); for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) b.box(R.flat, -1.85 + i * 0.47, 1.05 + j * 0.42, 0.04, -1.5 + i * 0.47, 1.35 + j * 0.42, 0.05, "Z"); b.glow(null); b.occ = true; });
}
function viewWindow(x: VX) {
  // a viewing window into a working plant: stainless tanks and pipework behind glass
  const { F, R } = x, b = R.b, wh = F.wallFree("right", -F.d * 0.5, 2.2, 3) ? "right" : "left";
  F.wall(wh, -F.d * 0.5, () => { b.glow([1.3, 1.35, 1.35], [0.9, 0.95, 1.0]); b.box(R.flat, -2.2, 0.9, 0.01, 2.2, 2.7, 0.015, "Z"); b.glow(null); b.color("#b9bcc0"); for (const px of [-1.4, 0, 1.4]) b.box(R.flat, px - 0.45, 0.95, 0.016, px + 0.45, 2.5, 0.018, "Z"); b.color("#8f9499"); b.box(R.flat, -2.2, 2.2, 0.019, 2.2, 2.28, 0.02, "Z"); b.color("#3a3d40"); b.box(R.flat, -2.3, 0.8, 0, 2.3, 0.9, 0.12, "xXyYZ"); b.box(R.flat, -2.3, 2.7, 0, 2.3, 2.8, 0.08); for (const px of [-2.25, 2.25]) b.box(R.flat, px - 0.05, 0.9, 0, px + 0.05, 2.7, 0.08); });
}
function storeRows(x: VX) {
  if (x.flags.has("eatery")) return;
  const { F, R } = x; for (let z = -2.6; z > -F.d + 1.6; z -= 2.2) for (const s of [-1, 1]) F.put(s * F.w * 0.22, z, Math.min(4, F.w * 0.3) + 0.1, 0.9, 0, () => gondola(R, Math.min(4, F.w * 0.3), x.seed + Math.round(z * 3 + s)), 0.4);
}
function mailWall(x: VX) {
  const { F, R } = x, b = R.b, wh = F.wallFree("left", -F.d * 0.4, 1.5, 2.2) ? "left" : "right", w = 2.8, n = Math.round(w / 0.3);
  F.wall(wh, -F.d * 0.4, () => { b.color("#b8924e"); b.box(R.flat, -w / 2, 0.5, 0, w / 2, 2.0, 0.3, "xXyYZ"); b.color("#2b2622"); for (let j = 0; j < 5; j++) for (let i = 0; i < n; i++) { const x0 = -w / 2 + 0.04 + (i * (w - 0.08)) / n; b.box(R.flat, x0, 0.58 + j * 0.28, 0.3, x0 + (w - 0.08) / n - 0.03, 0.8 + j * 0.28, 0.305, "Z"); } boxL(R, 0, 0.15, w, 0.3, 0, 2.0); });
}
function ibeams(x: VX) {
  // exposed riveted steel I-beam grid under the slab
  const { F, R } = x, b = R.b, H = x.h;
  F.run(() => { b.color("#3a3d40"); const ib = (p: [number, number, number], q: [number, number, number], d: number) => { b.beam(R.flat, [p[0], p[1] - d / 2, p[2]], [q[0], q[1] - d / 2, q[2]], 0.07, d); b.beam(R.flat, [p[0], p[1] - d + 0.03, p[2]], [q[0], q[1] - d + 0.03, q[2]], 0.26, 0.06); };
    for (let z = -F.d / 3; z > -F.d + 0.5; z -= F.d / 3) ib([-F.w / 2, H, z], [F.w / 2, H, z], 0.5);
    for (let x0 = -F.w / 2 + 1.5; x0 < F.w / 2; x0 += 3) ib([x0, H - 0.5, -F.d], [x0, H - 0.5, 0], 0.28); });
}

// ───────────────────────── vocabulary ─────────────────────────
/** Ordered: earlier entries claim space first. A phrase may trigger several entries (each at most once per room). */
const WORDS: Word[] = [
  // phrases that would depict real people: recognised, deliberately not rendered
  { id: "people", re: /portrait|caricature|likeness|statue of|figure of (?!.*philosoph)/, build: (x, t) => { if (/portrait/.test(t) && !/bust/.test(t)) portraits(x); } },
  // cell configuration (before the plan renders)
  { id: "reactor", re: /reactor|cherenkov|zero-power|\bzpr\b/, build: reactorPool },
  { id: "irradiator", re: /irradiation|irradiator|gamma cell/, build: irradiator },
  { id: "booth", re: /sound booth|recording booth|isolation booth|booth used for|soundproof (booth|room)/, build: booth },
  { id: "milkbottle", re: /milk bottle/, build: milkBottle },
  { id: "obsdeck", re: /observation deck|viewing deck|staircase to .*deck/, build: obsDeck },
  { id: "cruciform", re: /cruciform|cross-shaped/, build: cruciform },
  { id: "wrought", re: /wrought[- ]iron|ironwork/, build: wroughtIron },
  { id: "glassblock", re: /glass[- ]block/, prep: glassBlockPrep },
  { id: "tallwin", re: /tall (vertical |narrow )?windows|vertical windows|tall, narrow windows/, prep: tallPrep },
  { id: "boardform", re: /board-?(marked|formed) concrete|raw concrete|b[eé]ton brut/, prep: boardPrep },
  { id: "cstair", re: /concrete stair|stairs? of concrete/, build: concreteStair },
  { id: "link", re: /internal link|underground link|archway passage|enclosed loggia connecting|glazed connection|connector between|connects into|stair signed|en-suite|ensuite|private bath/, build: linkDoor },
  { id: "offices", re: /\(\d{3}\)/, build: officeDir },
  { id: "octframe", re: /octagonal (training )?frame/, build: octFrame },
  { id: "arcade", re: /series of (rear )?arches|blind arcade|arcade of arches/, build: rearArches },
  { id: "bigwin", re: /north window|great window|east window|west window|window facing/, build: bigWindow },
  { id: "animals", re: /live animals|animals could be brought|livestock .*(entrance|door)/, build: animalDoor },
  { id: "rota", re: /cleaning schedule|chore (chart|rota)|rota\b/, build: rota },
  { id: "stained", re: /stained|tiffany|leaded|memorial window|chancel window|parables|lancet/, prep: (c) => { (c as any).stained = true; } },
  { id: "hammer", re: /hammer[- ]?beam|open timber roof|timber truss|scissor truss|replica of christ church/, prep: (c) => { c.ceilFeature = "trusses"; c.ceil = null; } },
  { id: "coffers", re: /coffer/, prep: (c) => { if (!/waffle/.test(c.ceilFeature ?? "")) c.ceilFeature = "coffers"; } },
  { id: "waffle", re: /waffle/, prep: (c) => { c.ceilFeature = "waffle"; } },
  { id: "beams", re: /exposed (timber |wood(en)? )?beams|beamed ceiling|timber beams/, prep: (c, x) => { if (!c.ceilFeature || c.ceilFeature === "plain") { c.ceilFeature = "plain"; x.flags.add("corbels"); } } },
  { id: "stars", re: /star/, prep: (c, x) => { if (/blue|gild|gold|painted/.test(x.text)) { c.ceil = { mat: "flat", color: "#1f3a7a" }; c.ceilFeature = "plain"; x.flags.add("stars"); } } },
  { id: "blueceil", re: /thistle|(blue|sky)[- ](painted )?ceiling/, prep: (c) => { c.ceil = { mat: "flat", color: "#b9c4d8" }; } },
  { id: "barrel", re: /barrel[- ]vault|quonset|arch(ed)? roof|curved .*roof|longhouse/, prep: (c, x) => { x.flags.add("barrel"); } },
  { id: "dome", re: /dome|oculus|rotunda/, build: (x, t) => { if (x.flags.has("dome")) dome(x, t); }, prep: (c, x) => { if (!/hump|bump|landscape|slope/.test(x.text) && Math.min(c.x1 - c.x0, c.z1 - c.z0) > 6) { c.ceil = null; c.ceilFeature = "plain"; x.flags.add("dome"); } } },
  { id: "pano", re: /panoramic|floor-to-ceiling window|glass wall|curtain wall|window wall|views? (of|over|toward|across)|overlook|glass ground floor|panorama|lake views|windows over|heavily glazed|'beacon' glazing|curtainwall|glimpses of|through glass/, prep: (c, x) => { x.flags.add("pano"); } },
  { id: "arched", re: /lunette|round[- ]arched window|arched window/, prep: (c, x) => { x.flags.add("roundArch"); } },
  { id: "gothicwin", re: /gothic window|pointed window|tracery/, prep: (c, x) => { x.flags.add("pointArch"); } },
  { id: "panel", re: /panel(l)?ing|panel(l)?ed|wainscot/, prep: (c) => { c.dado = { h: 2.2, mat: "grain", color: "#6e4b2e" }; } },
  { id: "terrazzo", re: /terrazzo/, prep: (c) => { c.floor = { mat: "terrazzo", color: "#cdc5b3" }; } },
  { id: "marblefloor", re: /marble floor|marble-floor|recycled-marble/, prep: (c) => { c.floor = { mat: "marble", color: "#e2ddd2" }; } },
  { id: "greencarpet", re: /green carpet/, prep: (c) => { c.floor = { mat: "carpet", color: "#4f8a3a" }; } },
  { id: "metalceil", re: /metal (entry )?ceiling|bronze ceiling/, prep: (c) => { c.ceil = { mat: "polish", color: "#b9a27a" }; c.ceilFeature = "coffers"; } },
  { id: "sash", re: /sash window|steel-sash|industrial window|factory window/, prep: (c) => { (c as any).sash = true; } },
  { id: "dancefloor", re: /dance floor|sprung (wood )?floor|wood(en)? floors?/, prep: (c) => { c.floor = { mat: "planks", color: "#b08a5a" }; } },
  // claimers (space-taking geometry), in claiming order
  { id: "apse", re: /apse|mosaic/, build: apse },
  { id: "stage", re: /\bstage\b|proscenium|orchestra pit|chamber organ on stage/, build: stageFeat },
  { id: "screen", re: /cinema|film screen|projection screen|movie/, build: cinemaScreen },
  { id: "mirrors", re: /mirror/, build: mirrors },
  { id: "stoneWall", re: /(old|historic|original) (exterior )?(stone )?wall|exterior wall (as|enclosed|inside)|stone wall as interior/, build: stoneWall },
  { id: "pool", re: /\bpool\b|swim|natatorium|diving|deep end|pool basins/, build: pool },
  { id: "climb", re: /climbing wall|bouldering|belay/, build: climbWall },
  { id: "mats", re: /wrestling mats|crash mats|\bmats\b/, build: mats },
  { id: "court", re: /stepped .*courtyard|courtyard of daylight/, build: steppedCourt },
  { id: "rink", re: /\brink\b|ice sheet|hockey/, build: rink },
  { id: "tiers", re: /opera-house|tier|hung steel mezzanine|mezzanines|stacked lounge balconies|horseshoe balcony|stack balcon|cast-iron stack|balcon|galler(y|ies) level|mezzanine|multi-storey void|multi-story void|atrium galleries|ring of galleries|stacked atria|two-level|two-storey food/, build: tiers },
  { id: "spiral", re: /spiral|winding stair|helical stair|glass drum with stairs|stair tower/, build: spiral },
  { id: "hump", re: /\bbump\b|\bhump\b|dome .*landscape/, build: hump },
  { id: "bowling", re: /bowling|\d+ lanes/, build: lanesBowl },
  { id: "track", re: /track oval|\btrack\b/, build: track },
  { id: "telescope", re: /refractor|telescope/, build: telescope },
  { id: "communal", re: /communal table|single-tree/, build: communal },
  { id: "organ", re: /organ|pipes/, build: organFeat },
  { id: "fireplace", re: /fireplace|hearth|mantel|inglenook/, build: fireplaceFeat },
  { id: "sarcophagi", re: /sarcophag|effigy|tomb|crypt slab/, build: sarcophagi },
  { id: "pilasters", re: /pilaster/, build: pilasters },
  { id: "columns", re: /column|pillar|\bpiers?\b|colonnade/, build: columns },
  { id: "partitions", re: /partition|freestanding wall|movable wall|exhibition wall/, build: partitions },
  { id: "carrels", re: /carrel/, build: carrels },
  { id: "catalogue", re: /card catalog/, build: catalogue },
  { id: "stations", re: /servery|serving station|food station|buffet|all-you-care|(?<!belay )stations/, build: stations },
  { id: "desk", re: /service desk|circulation desk|reception desk|reception area|information desk|front desk|help desk|check-?in desk|reference desk|ticket office|house office/, build: deskFeat },
  { id: "cafe", re: /café|cafe|coffee bar|snack counter|espresso|ice cream counter|open kitchen/, build: cafeFeat },
  { id: "grand", re: /grand piano|concert grand|steinway/, build: grandPiano },
  { id: "bell", re: /\bbell\b/, build: bell },
  { id: "mapcab", re: /map cabinet|folding .*cabinet|carved .*cabinet/, build: mapCabinet },
  { id: "vitrines", re: /display case|vitrine|exhibit case|gem-cast|cases of|specimen|invertebrate|conservation display|antique instruments/, build: vitrines },
  { id: "shop", re: /workbench|machine tool|maker|3d printer|laser cutter|cnc/, build: shopBenches },
  { id: "honor", re: /wall of honou?r|honou?r roll|roll of honou?r|donor wall/, build: honorWall },
  { id: "viewwin", re: /viewing window|viewing gallery|observed from|glass-walled (rooms|labs|offices)|views to the|transparency between/, build: viewWindow },
  { id: "storeRows", re: /convenience store|merchandise|sales floor|textbooks/, build: storeRows },
  { id: "mail", re: /mailbox/, build: mailWall },
  { id: "elevator", re: /\belevator\b(?! shafts)/, build: (x) => { const { F, R, P } = x, wh = F.wallFree("right", -1.8, 1.2, 2.4) ? "right" : "left"; if (F.wallFree(wh, -1.8, 1.2, 2.4)) F.wall(wh, -1.8, () => elevator(R, 0, P.theme.metal)); } },
  { id: "casts", re: /plaster cast|sculpture|statuary|casts? of/, build: sculptures },
  { id: "pediment", re: /pediment|relief|frieze of figures/, build: pediment },
  { id: "bleachers", re: /bleacher|grandstand|spectator seat|stands\b/, build: bleachers },
  { id: "scaffold", re: /scaffold|shoring|under (re)?construction/, build: scaffold },
  { id: "shelves", re: /library fittings|book-lined|bookshel|bookcase|lined with books|shelving|leisure reading collection|browsing collection|storage wall/, build: shelves },
  { id: "trophy", re: /trophy|trophies/, build: trophies },
  { id: "tv", re: /\btv\b|large screen|video wall|media wall/, build: tvScreen },
  { id: "plants", re: /plant(s|ings)\b|living wall|green wall|indoor garden|greenhouse|plant exhibits/, build: plants },
  // overhead / wall decor (no footprint)
  { id: "bridges", re: /bridge|crosswalk|catwalk|walkway across/, build: bridges },
  { id: "rose", re: /rose window|circular window|wheel window|round window/, build: roseWindow },
  { id: "vault", re: /vault|ribbed/, build: vault },
  { id: "murals", re: /mural|fresco|painted wall|wall painting|paintings?\b|photograph|student exhibitions/, build: murals },
  { id: "banners", re: /banner|flags hang|hanging flags/, build: banners },
  { id: "frieze", re: /frieze|carved in stone|names carved|inscription band|carved ornament|inscribed (entry|lintel|doorway)|inscription above/, build: frieze },
  { id: "ibeams", re: /i-beam|exposed steel framing|steel grid/, build: ibeams },
  { id: "voids", re: /vertical voids?|open shafts?|voids? carved|double-height .*carved/, build: voids },
  { id: "corbelsW", re: /beam[- ]end|corbel|carved beam/, build: corbels },
  { id: "skylight", re: /skylight|glass roof|translucent roof|clerestor|roof lantern|glazed roof|daylit|top-?lit/, build: skylight },
  { id: "clouds", re: /cloud/, build: clouds },
  { id: "pod", re: /suspended|hangs from|hanging (lecture|pod|volume)/, build: pod },
  { id: "steeltruss", re: /steel truss|exposed truss|space frame/, build: steelTruss },
  { id: "fritted", re: /fritted|frit/, build: fritted },
  { id: "cables", re: /cable/, build: cables },
  { id: "dichroic", re: /dichroic|hanging sculpture|hanging mobile/, build: dichroic },
  { id: "cowspots", re: /cow-spot|cow spot/, build: cowspots },
  { id: "implements", re: /farm implements|antique tools/, build: implements_ },
  { id: "leds", re: /led-dotted|leds?\b.*ceiling|white leds/, build: ledDots },
  { id: "glassbrick", re: /glass[- ]brick/, build: glassBricks },
  { id: "crossstairs", re: /criss-?cross|open stairs|open stairways|windowed stair|intersecting stairs/, build: crossStairs },
  { id: "plaque", re: /plaque|dedication|tablet/, build: (x) => { const { F, R, P } = x, wh = F.wallFree("left", -1.6, 0.6) ? "left" : "right"; F.wall(wh, -1.6, () => { R.b.color("#8a6f3c"); R.b.box(R.flat, -0.5, 1.2, 0, 0.5, 1.9, 0.03, "xXyYZ"); const lb = R.label([[P.name, 1.1], P.year ? `${P.year}` : ""].filter(Boolean) as any, { font: "serif", px: 40, ink: "#3a2c18", bg: "#c9a35a" }); R.sign(lb, 0, 1.55, 0.035, 0.36); }); } },
  { id: "clock", re: /\bclock\b/, build: clock },
  // recognised, handled by lighting / the room programme (no separate geometry)
  { id: "chandelier", re: /chandelier|lantern|sconce|light box|light fixture|fixtures|uplight|lighting|lights\b/ },
  { id: "programme", re: /pew|lecture seat|raked|tiered seat|auditorium seat|theatre seat|theater seat|risers|reading table|study table|lounge|sofa|armchair|dining|tables?\b|desks?\b|chairs?\b|seating|bench|lab bench|fume hood|computer|workstation|studio|easel|drafting|whiteboard|chalkboard|blackboard|court|gym|wood dance floor|altar|chancel|nave|aisle|transept|choir|stacks|book stacks|reading room|collection|atrium|void|central (hall|space)|doors?\b|entrance|whiteness|white|daylight|shadows|polish|wood|detail/ },
  // recognised and deliberately not modelled: exterior features, social descriptions, programme notes, hidden marks
  { id: "noted", re: /program house|closed to the public|members only|officials present|college 'heart'|social space|student-run|signed '|library tower|basement hall|linked atria|conference rooms|livestock|exterior\/tower|\(exterior|stonemason|polychrome brick facades|facades turned|only stand-alone|largest|underground link|junction|climate-controlled|air-conditioned|tour departure|condensed-matter|planetary image|maze-like|labyrinthine|buried|grass-topped|naturally lit|long corridors?|midway|opens to|study rooms opening|open to campus|drumsticks|divides into|extra large|tour groups|classes meet|open-air|semicircular|shared by|also used by|angled elevator|no outside view|archway passage|flexible|layered|seam between|adjoining|gift of|curved (plan|interior walls)|marching band|storage shortage|canopy|entire lower floor|chance encounters|copper exterior|academic materials|rear arches|dormer|octagonal training frame|below street level/ },
  { id: "scale", re: /\d+ ?(ft|feet)\b|\d+ ?x ?\d+|two floors|scale|sq ft|m²|square feet|storey|story|stories|floor plate|seats?\b|capacity|\d{2,} (people|students)|open (plan|study)|study space|24\/7|reservable|renovat|restor|former|original|historic|built|added|merged|absorbed|named|reached from|entirely below|first door|adjacent|axis|occupies|site of|leads|connect/ },
];

/** Run `prepare` for every phrase on a cell (before Plan.render). */
export function prepare(c: Cell, phrases: string[], flags: Set<string>) {
  for (const p of phrases) { const t = p.toLowerCase(); for (const w of WORDS) if (w.prep && w.re.test(t)) w.prep(c, { flags, text: t }); }
}
/** Build geometry for every phrase (claimers first, in vocabulary order). Unmatched phrases are logged. */
export function build(x: VX, feats: string[], furn: string[] = []) {
  const done = new Set<string>(), all = [...feats.map((t) => ({ t, f: true })), ...furn.map((t) => ({ t, f: false }))], matched = new Set<string>();
  // flag-driven features from prepare
  const flagged: Record<string, string> = { stars: "stars", dome: "dome", corbels: "corbelsW", barrel: "vault" };
  for (const w of WORDS) {
    for (const { t } of all) {
      const s = t.toLowerCase();
      if (!w.re.test(s)) continue; matched.add(t);
      if (w.skip || !w.build || done.has(w.id)) continue;
      done.add(w.id);
      try { x.textRaw = t; w.build(x, s); (vocabHits[x.fac] ??= []).push(`${x.room}: ${w.id}`); } catch (e) { console.warn("vocab", w.id, e); }
    }
    for (const [fl, id] of Object.entries(flagged)) if (id === w.id && x.flags.has(fl) && !done.has(id)) { done.add(id); if (w.build) w.build(x, x.text); }
  }
  for (const { t, f } of all) if (f && !matched.has(t) && !WORDS.some((w) => w.prep && w.re.test(t.toLowerCase()))) { const l = (vocabMisses[x.fac] ??= []); if (!l.includes(t)) l.push(t); }
}
export { trussRoof, coffers, lectern, bench, sofa, board, BRASS, IRON };
