/**
 * Bespoke interiors for high-traffic buildings, built with the plan kit + era themes, each with its signature space:
 * Goldwin Smith (West Pediment room + Kaufmann Auditorium), Olin Library, Sage Chapel, Duffield atrium, Klarman atrium,
 * Statler lobby, Johnson Museum (galleries + view gallery), Mann Library reading room, Barnes Hall, Balch, Risley.
 * Fact cards only repeat data/raw/facilities/<fac>.json and places.json (see data/raw/SOURCES.interiors.md).
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { put, door, win, plaque, table, chair, bench, sofa, bookcase, counter, pendant, sconce, rug, fireplace, board, boxL, stair } from "../kit/parts";
import { cafeCounter, cafeTable, plant, painting, plinth, sculpture, vitrine, lectern, piano, stage, organ, pew, elevator, desk } from "../kit/furniture";
import { Plan, signage, stairUp, colm, T, type Cell } from "./plan";
import { furnish, frameFor } from "./furnish";
import { makeProfile, themeOf, type Era, type Profile } from "./profile";
import { TPL } from "./generic";
import { build as vbuild, chandelier, type VX } from "./vocab";
import { pal } from "./specdata";
import { trussRoof } from "../kit/furniture";
import { LINKS, linkId } from "./links";
import { servery, trayStand, swipeStand, dishReturn, drinkIsland, soupBar, queue } from "./eatery";
import { markEatery } from "../kit/life";

/** Exit through a door into a connected building (rooms/links.ts): `n` = which link of this room. */
const linkExit = (R: Room, key: string, n: number, p: [number, number, number], r = 1.2) => { const l = LINKS[key]?.[n]; if (l) R.exit(p, l.label, linkId(l, key.split(":")[0]), r); };
/** An exterior door in a cell's side wall (a second real entrance), drawn after render; `out` = its world door. */
function sideEntrance(s: Setup, c: Cell, side: "w" | "e" | "n", u: number, label: string, out: [number, number], w = 1.8, h = 2.5) {
  c.ops[side].push({ u, w, y0: 0, y1: h, r: 0.35 }); c.clear.push({ x0: side === "w" ? c.x0 : side === "e" ? c.x1 - 2.2 : u - w / 2 - 0.4, x1: side === "w" ? c.x0 + 2.2 : side === "e" ? c.x1 : u + w / 2 + 0.4, z0: side === "n" ? c.z0 : u - w / 2 - 0.4, z1: side === "n" ? c.z0 + 2.2 : u + w / 2 + 0.4 });
  return () => {
    const t = s.P.theme; put(s.R, c, side, u, () => door(s.R, w, h, { exit: true, color: t.wood, frame: t.trim, glass: true, double: w > 1.5 }));
    const p: [number, number, number] = side === "w" ? [c.x0 + 0.8, 0, u] : side === "e" ? [c.x1 - 0.8, 0, u] : [u, 0, c.z0 + 0.8];
    s.R.exit(p, label, "outside"); s.R.exits[s.R.exits.length - 1].out = { x: out[0], z: out[1] };
  };
}

interface Setup { P: Profile; R: Room; pl: Plan }
function setup(c: Ctx, id: string, title: string, era: Era, kind: string, o: { storeyH?: number; win?: Partial<Profile["win"]>; cafe?: string; amb?: [number, number, number]; floors?: number; tess?: number } = {}): Setup {
  const P = makeProfile(c, kind); P.era = era; P.theme = themeOf(c, era, P.r);
  { const dd = (P.theme as { door?: { w: number } }).door; if (dd) dd.w = 0; } // bespoke rooms keep their measured entrance widths
  if (o.storeyH) P.storeyH = o.storeyH; P.theme.storeyH = P.storeyH; if (o.win) Object.assign(P.win, o.win); if (o.cafe) P.cafe = o.cafe; if (o.floors) P.floors = o.floors;
  const R = new Room({ id, title, crumbs: [c.zone.toUpperCase(), c.name.toUpperCase()], quality: c.quality, bg: "#14110d", ambDay: o.amb ?? [0.36, 0.35, 0.33], ambNight: [0.05, 0.05, 0.065], tess: o.tess ?? 0.75, aoDist: 1.6 });
  return { P, R, pl: new Plan(R, P) };
}
const fin = (s: Setup, spawn: [number, number, number], ry = 0) => s.R.finish({ pos: spawn, ry });

// ───────────────────────── Goldwin Smith Hall (2013) ─────────────────────────
const GS_FACT = "Beaux-Arts hall by Carrère & Hastings, grown out of Charles Osborne's 1893 Dairy Building — the first state-financed agriculture building. Rough-cut ashlar walls, a freestanding four-column portico facing the western view between Morrill and McGraw, and a processional sequence ending in the rear-rounded auditorium.";
export function goldwinHall(c: Ctx): InteriorHandle {
  const s = setup(c, "2013:hall", "Entrance Hall", "beaux", "academic", { storeyH: 4.8 }), { P, R, pl } = s, t = P.theme;
  const E = pl.cell({ x0: -6, z0: -9, x1: 6, z1: 0 }, "lobby", "lobby", 6.4, { name: "Entrance Hall", ext: "s", ceilFeature: "coffers" });
  const C = pl.cell({ x0: -24, z0: -12.4, x1: 24, z1: -9.3 }, "corridor", "lobby", 4.4, { name: "Corridor", ext: "we", floor: { mat: "marble", color: "#d9d2c2" } });
  // the room off the corridor that keeps the full-size west pediment casts (172, A&S advising: data/interiors/2013.json);
  // white walls, dark floor and a band of cream relief casts, as photographed in the 1997-2016 Temple of Zeus café here
  const Z = pl.cell({ x0: -22, z0: -23.5, x1: -7.5, z1: -12.7 }, "room", "lounge", 4.4, { name: "West Pediment Room", ext: "w", floor: { mat: "carpet", color: "#4a4c50" }, wall: { mat: "flat", color: "#efe9dc" } });
  pl.entry(E, 0, 2.2, 3.0); pl.link(E, C, 0, 3.0, 3.4, "open"); pl.link(C, Z, -14.5, 2.4, 2.7, "open");
  for (const [u, l] of [[-18, "120"], [-3, "124"], [16, "132"], [21, "134"]] as [number, string][]) pl.closed(C, "s", u, l);
  for (const [u, l] of [[2.5, "141"], [17, "147"]] as [number, string][]) pl.closed(C, "n", u, l);
  // the rear (east) corridor door into Klarman Hall's atrium, and the real north / south end doors (connections.json)
  pl.closed(C, "n", -4, "Klarman Hall");
  const ends = [sideEntrance(s, C, "w", -10.85, "Exit by the north doors", [47, -288.7]), sideEntrance(s, C, "e", -10.85, "Exit by the south doors", [45, -171])];
  pl.render(); for (const f of ends) f();
  linkExit(R, "2013:hall", 0, [-4, 0, -11.65]);
  // Kaufmann Auditorium doors
  put(R, C, "n", 9, () => { door(R, 2.0, 2.6, { color: t.wood, frame: t.trim, double: true }); plaque(R, "Kaufmann Auditorium", 0, 3.05, 0.22, { font: "serif", px: 40, ink: "#2a2118", bg: "#e6dcc0" }, "#8a6a3a"); });
  R.exit([9, 0, -11.6], "Enter Kaufmann Auditorium", "kaufmann", 1.4);
  for (const x of [-3.6, 3.6]) for (const z of [-2.8, -6.4]) colm(R, P, x, z, 6.4, true);
  signage(pl, E, { nameSide: "n", dirSide: "w" }); furnish(R, P, E, "lobby"); pl.lights(E, "globe", 2.4, 5);
  furnish(R, P, C, "corridor"); pl.lights(C, "globe", 1.8, 5);
  // West Pediment room: the Lapiths-and-Centaurs pediment cast across the back wall, relief band, busts, advising seats
  const F = frameFor(R, Z);
  F.wall("back", 0, () => { const pw = Math.min(F.w - 1.2, 12.5), ph = 2.3, y0 = 1.75; R.b.color("#ddd3bf"); R.b.box(R.flat, -pw / 2 - 0.15, y0 - 0.18, 0, pw / 2 + 0.15, y0, 0.36, "xXyYZ");
    boxL(R, 0, 0.18, pw + 0.3, 0.36, 0, y0); // the cast's ledge overhangs head height: keep walkers out from under it
    // the pediment's raking field (stepped), then the figures in relief: tallest (Apollo) at the centre, reclining at the corners
    R.b.color("#cdbf9f"); for (let k = 0; k < 8; k++) { const f0 = k / 8, f1 = (k + 1) / 8, hw = (pw / 2) * (1 - f0); R.b.box(R.flat, -hw, y0 + ph * f0, 0, hw, y0 + ph * f1, 0.06, "xXyYZ"); }
    R.b.color("#f1ebdc"); for (let i = 0; i < 13; i++) { const u = -pw / 2 + (i + 0.5) * (pw / 13), room = ph * (1 - Math.abs(u) / (pw / 2)) - 0.1, hh = Math.max(0.25, room * (0.75 + 0.2 * Math.sin(i * 2.3))), fw = hh < 0.6 ? 0.75 : 0.36;
      if (room > 0.3) { R.b.box(R.flat, u - fw / 2, y0 + 0.02, 0.06, u + fw / 2, y0 + hh * 0.72, 0.24, "xXyYZ"); R.b.box(R.flat, u - fw * 0.3, y0 + hh * 0.72, 0.08, u + fw * 0.3, y0 + hh, 0.2, "xXyYZ"); } } });
  R.b.color("#d8cdb5"); for (const sd of ["right"] as const) F.wall(sd, -F.d / 2, () => R.b.box(R.flat, -F.d / 2 + 0.6, 3.05, 0, F.d / 2 - 0.6, 3.75, 0.08, "xXyYZ"));
  for (let i = 0; i < 6; i++) F.wall(i < 3 ? "left" : "right", -1.8 - (i % 3) * 2.6, () => { R.b.color("#e8e2d6"); R.b.box(R.flat, -0.35, 1.55, 0, 0.35, 1.62, 0.32, "xXyYZ"); R.b.at(0, 1.62, 0.16, Math.PI, () => sculpture(R, "bust", i)); boxL(R, 0, 0.17, 0.75, 0.34, 0, 2.2); });
  for (const [px, pz] of [[-F.w / 2 + 1.0, -F.d + 1.0], [-F.w * 0.1, -F.d * 0.55]] as [number, number][]) F.put(px, pz, 0.9, 0.9, 0, () => plinth(R, 0.75, 1.0, "bust", 3 + px), 0.3);
  for (const [x, z] of [[-F.w / 2 + 2.4, -F.d + 4.6], [F.w / 2 - 2.6, -F.d + 4.6], [-F.w / 2 + 2.4, -3.2], [F.w / 2 - 2.6, -3.2]] as [number, number][]) F.put(x, z, 2.2, 2.2, 0, () => cafeTable(R, "#efe9dc", "#3d5a4c", 3, x * 5 + z), 0.0);
  for (const sx of [-1, 1]) F.put(sx * 1.6, -F.d * 0.52, 2.3, 0.9, sx > 0 ? -Math.PI / 2 : Math.PI / 2, () => sofa(R, 2.0, "#3d5a4c"), 0.4);
  F.seal(); pl.lights(Z, "disc", 2.0, 4.2);
  R.fact("Goldwin Smith Hall", GS_FACT);
  R.fact("West Pediment Room", "Part of the full-size plaster cast of the Temple of Zeus at Olympia's west pediment (Lapiths and Centaurs) stayed in Goldwin Smith and gave the Temple of Zeus café its name. The café ran here from 1964 (in the basement room that is now Kaufmann Auditorium) and beside the main lobby from 1997; since 2016 it serves from Klarman Hall's atrium, through the rear doors.");
  // which door you came in by: Arts Quad portico (default), north or south end of the corridor
  return c.variant === "n" ? fin(s, [-21.6, 0, -10.85], -Math.PI / 2) : c.variant === "s" ? fin(s, [21.6, 0, -10.85], Math.PI / 2) : fin(s, [0, 0, -2.4]);
}
/** Kaufmann Auditorium: the rear-rounded hall — fan of curved rows stepping down to the stage. */
export function kaufmann(c: Ctx): InteriorHandle {
  const s = setup(c, "2013:kaufmann", "Kaufmann Auditorium", "beaux", "academic"), { R, P } = s, b = R.b, t = P.theme;
  const N = 10, RISE = 0.3, r0 = 3.2, DR = 0.95, rT = r0 + N * DR, rW = rT + 1.8, OZ = -rW, W1 = rW * Math.sin((55 * Math.PI) / 180), zArc = OZ + rW * Math.cos((55 * Math.PI) / 180), zF = OZ - 6.5, H = 7.2, pit = -N * RISE;
  const wall = R.mat("flat"), wc = "#e6dcc6", g = R.mat("grain");
  const P2 = (r: number, a: number): [number, number] => [r * Math.sin(a), OZ + r * Math.cos(a)];
  const tmax = (r: number) => (r <= W1 ? Math.PI / 2 : Math.asin(W1 / r));
  // walls: arc (cross-aisle level up), sides and front (from the pit)
  const NA = 28, A = (55 * Math.PI) / 180;
  for (let i = 0; i < NA; i++) {
    const a0 = -A + (2 * A * i) / NA, a1 = -A + (2 * A * (i + 1)) / NA, [x0, z0] = P2(rW, a0), [x1, z1] = P2(rW, a1);
    b.color(wc); b.quad(wall, [x1, 1.3, z1], [x0, 1.3, z0], [x0, H, z0], [x1, H, z1]); b.color("#6f4d31"); b.quad(g, [x1, 0, z1], [x0, 0, z0], [x0, 1.3, z0], [x1, 1.3, z1]);
    const [ox0, oz0] = P2(rW + 0.15, a0), [ox1, oz1] = P2(rW + 0.15, a1); R.space.seg(ox0, oz0, ox1, oz1, 0.3);
  }
  b.color(wc); b.quad(wall, [W1, pit, zF], [W1, pit, zArc], [W1, H, zArc], [W1, H, zF]); b.quad(wall, [-W1, pit, zArc], [-W1, pit, zF], [-W1, H, zF], [-W1, H, zArc]); b.quad(wall, [-W1, pit, zF], [W1, pit, zF], [W1, H, zF], [-W1, H, zF]);
  R.space.box(W1, zF - 1, W1 + 1, zArc + 0.5); R.space.box(-W1 - 1, zF - 1, -W1, zArc + 0.5); R.space.box(-W1 - 1, zF - 1, W1 + 1, zF);
  // ceiling (fan of triangles) with a moulded ring
  const ring: [number, number][] = [[-W1, zF], [W1, zF], [W1, zArc]]; for (let i = 0; i <= NA; i++) ring.push(P2(rW, A - (2 * A * i) / NA)); ring.push([-W1, zArc]);
  b.color("#f3efe4"); for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; b.tri(R.flat, [0, H, OZ], [p[0], H, p[1]], [q[0], H, q[1]]); }
  b.color(t.trim); for (let i = 0; i < 24; i++) { const a0 = (i / 24) * Math.PI * 2, a1 = ((i + 1) / 24) * Math.PI * 2; b.beam(R.flat, [Math.sin(a0) * 6.5, H - 0.15, OZ + Math.cos(a0) * 6.5], [Math.sin(a1) * 6.5, H - 0.15, OZ + Math.cos(a1) * 6.5], 0.35, 0.3); }
  // pit floor + stage
  b.color(t.roomFloor.color); b.quad(R.mat("planks"), [-W1, pit, OZ + r0], [W1, pit, OZ + r0], [W1, pit, zF], [-W1, pit, zF]); R.space.floor(-W1, zF, W1, OZ + r0 + 0.2, pit);
  b.at(0, pit, OZ - 1.4, 0, () => stage(R, 2 * W1, zF - (OZ - 1.4) < 0 ? OZ - 1.4 - zF : 4, 0.9, { mat: "planks", color: "#6a4a30" }));
  b.at(-2.2, pit + 0.9, OZ - 3.0, 0, () => lectern(R, t.wood)); b.at(3.5, pit + 0.9, zF, 0, () => piano(R));
  for (const x of [-W1 + 2, W1 - 2]) b.at(x, pit + 0.9, zF, 0, () => painting(R, 0, 3.4, 1.6, 40 + x, { kind: "portrait", aspect: 0.78 }));
  // rows: top surfaces, risers, seats; floors + colliders
  const rows: number[] = []; for (let k = 0; k < N; k++) rows.push(k);
  const tread = R.mat("carpet");
  // radius of the 26-segment polyline the tread / riser grids draw at radius r, along polar angle a
  const chordR = (r: number, a: number) => { const tm = tmax(r) * 0.999, d = (2 * tm) / 26, i = Math.max(0, Math.min(25, Math.floor((a + tm) / d))), am = -tm + (i + 0.5) * d; return (r * Math.cos(d / 2)) / Math.cos(Math.min(1.2, Math.abs(a - am))); };
  for (const k of [...rows, N]) {
    const ri = r0 + k * DR, ro = k === N ? rW : ri + DR, y = pit + (k + 1) * RISE - (k === N ? RISE : 0) * 0 , yy = k === N ? 0 : pit + (k + 1) * RISE, yPrev = k === 0 ? pit : pit + k * RISE;
    void y;
    b.color(k === N ? "#8a6a55" : "#7a5a48");
    b.grid(tread, 26, 1, (u, v) => { const r = ri + (ro - ri) * v, a = (u * 2 - 1) * tmax(r) * 0.999, [x, z] = P2(r, a); return [x, yy, z, 0, 1, 0]; }, true);
    b.color("#5e4334"); b.grid(R.flat, 26, 1, (u, v) => { const a = (u * 2 - 1) * tmax(ri) * 0.999, [x, z] = P2(ri, a); return [x, yPrev + (yy - yPrev) * v, z, -Math.sin(a), 0, -Math.cos(a)]; });
    // the tread is drawn as a 26-chord fan: bound the walkable patch by those chords, not the true circle, or a
    // walker within the chord sag (~1-2 cm) stands on the row below with the next tread's edge over their feet
    R.space.patch(-W1, OZ - 1, W1, 0.1, () => yy, (x, z) => { const r = Math.hypot(x, z - OZ), a = Math.atan2(x, z - OZ); return r >= chordR(ri, a) && (k === N ? r < ro : r < chordR(ro, a)) && z >= OZ - 0.01 && Math.abs(x) <= W1; });
    // solid under this row for walkers more than a step below
    const n = 30;
    for (let i = 0; i < n; i++) { const a0 = (-1 + (2 * i) / n) * tmax(ri + DR / 2), a1 = (-1 + (2 * (i + 1)) / n) * tmax(ri + DR / 2), am = (a0 + a1) / 2, rm = ri + (ro - ri) / 2, [x, z] = P2(rm, am), len = (a1 - a0) * ro + 0.12;
      R.space.obox(x, z, len, ro - ri + 0.12, am, -10, yy - 0.42); }
    if (k === N) continue;
    // seats: two radial aisles at ±0.42 rad
    const ns = 18, rs = ri + 0.62;
    for (let i = 0; i < ns; i++) {
      const tm = tmax(rs) * 0.97, a0 = -tm + (2 * tm * i) / ns, a1 = -tm + (2 * tm * (i + 1)) / ns, am = (a0 + a1) / 2;
      if (Math.abs(Math.abs(am) - 0.42) * rs < ((a1 - a0) * rs) / 2 + 0.6) continue; // radial aisles
      const len = (a1 - a0) * rs, [x, z] = P2(rs, am);
      if (Math.abs(x) + (len / 2) * Math.abs(Math.cos(am)) + 0.75 > W1) continue; // chord would run into the side wall
      b.at(x, yy, z, am, () => { b.color(t.seat); b.box(R.flat, -len / 2, 0.4, -0.22, len / 2, 0.47, 0.22); b.box(R.flat, -len / 2, 0.47, 0.16, len / 2, 0.95, 0.26, "xXYzZ"); b.color("#2b2622"); b.box(R.flat, -len / 2, 0, -0.18, -len / 2 + 0.05, 0.66, 0.22, "xXYz"); });
      { const rc = (ri + rs + 0.27) / 2, [cx, cz] = P2(rc, am); R.space.obox(cx, cz, len, rs + 0.27 - ri, am, yy, yy + 0.95); } // seat + legroom: solid
    }
  }
  // rail along the cross aisle edge (gaps at the aisles)
  const aEnd = Math.asin(Math.min(1, (W1 - 0.8) / rT));
  for (const [a0, a1] of [[-aEnd, -0.52], [-0.32, 0.32], [0.52, aEnd]]) { const m = 10; b.occ = false; b.color("#8a6f3c");
    for (let i = 0; i < m; i++) { const p = P2(rT, a0 + ((a1 - a0) * i) / m), q = P2(rT, a0 + ((a1 - a0) * (i + 1)) / m); b.beam(R.flat, [p[0], 0.95, p[1]], [q[0], 0.95, q[1]], 0.05, 0.05); b.box(R.flat, p[0] - 0.02, 0, p[1] - 0.02, p[0] + 0.02, 0.95, p[1] + 0.02, "xXzZ"); R.space.seg(p[0], p[1], q[0], q[1], 0.08, -0.3, 1.0); } b.occ = true; }
  // lights: pendants over the rows, stage spots, sconces on the arc
  for (const [r, a] of [[6, 0], [6, 0.9], [6, -0.9], [10.5, 0.4], [10.5, -0.4], [10.5, 1.1], [10.5, -1.1], [2, 0]] as [number, number][]) { const [x, z] = P2(r, a); pendant(R, x, H, z, 2.2, "globe", 3.0, 11, "#ffdcae", t.metal); }
  for (const a of [-0.8, -0.3, 0.3, 0.8]) { const [x, z] = P2(rW - 0.02, a); b.at(x, 0, z, Math.PI + a, () => sconce(R, 0, 2.6, 0.9, 5, "#8a6f3c")); }
  R.lamp([0, H - 0.5, OZ - 3], "#fff0d8", 4, 12, { dir: [0, -1, 0], cone: 0.4 });
  b.at(0, 0, 0, Math.PI, () => door(R, 2.0, 2.5, { exit: true, color: t.wood, frame: t.trim, depth: 0, double: true }));
  R.exit([0, 0, -1.1], "Back to the corridor", "hall", 1.4);
  R.space.box(-1.2, -0.2, 1.2, 0.5); // keep clear of the door leaves
  R.fact("Kaufmann Auditorium", "The facility record singles out Goldwin Smith's graceful entry and spatial sequence leading to its rear-rounded auditorium.");
  return fin(s, [0, 0, -1.5]);
}

// ───────────────────────── Olin Library (2047) ─────────────────────────
const OLIN_FACT = "Built 1960–61 by Warner, Burns, Toan & Lunde on the site of Boardman Hall, the old Law School. Yellow limestone masonry and sculpture from Boardman were set into the first floor; the stacks rise in the setback block above.";
export function olinLobby(c: Ctx): InteriorHandle {
  const s = setup(c, "2047:lobby", "First Floor", "midcentury", "library", { storeyH: 3.9, cafe: "Libe Café" }), { P, R, pl } = s, t = P.theme;
  const L = pl.cell({ x0: -15, z0: -20, x1: 15, z1: 0 }, "lobby", "lobby", 3.6, { name: "First Floor", ext: "swe", ceilFeature: "acoustic", ceil: { mat: "acoustic", color: "#ecebe4" } });
  pl.entry(L, 0, 2.4, 2.6); pl.closed(L, "n", 9, "Stacks · Stairs"); pl.closed(L, "n", 4, "Reference");
  // east end: the stair down into Kroch Library (underground) and Olin's east door (2047A-1, facing Stimson)
  pl.closed(L, "e", -13, "Kroch Library ↓");
  const east = sideEntrance(s, L, "e", -10, "Exit by the east door", [22.98, -103.24]);
  pl.render(); east();
  linkExit(R, "2047:lobby", 0, [14.2, 0, -13]);
  R.exit([9, 0, -18.9], "Stairs to the stacks", "stacks", 1.4);
  // limestone wall with carved stone from Boardman Hall
  put(R, L, "n", -7, () => { R.b.color("#d8c896"); R.b.box(R.mat("limestone"), -5.5, 0, 0, 5.5, 3.6, 0.08, "xXYZ"); R.b.at(0, 0, 0.08, 0, () => { painting(R, 0, 2.2, 1.1, 11, { kind: "relief", aspect: 3.2, frame: "#cdbb8a" }); plaque(R, ["Stone and sculpture from Boardman Hall,", "which stood on this site, set into the first floor"], 0, 1.05, 0.3, { font: "serif", px: 32, ink: "#2a2118", bg: "#e6dcc0" }, null); }); });
  put(R, L, "n", -7, () => boxL(R, 0, 0.05, 11, 0.12, 0, 3));
  for (const x of [-10, -4, 4, 10]) for (const z of [-7, -14]) colm(R, P, x, z, 3.6);
  signage(pl, L, { nameSide: "s", dirSide: "e" });
  const F = frameFor(R, L);
  F.put(8.5, -6.5, 7.2, 1.2, 0, () => { counter(R, 7, 0.9, 1.05, "#8a6a48", "#d9d4c8", "grain"); for (const x of [-2.5, 0, 2.5]) R.b.at(x, 1.05, -0.2, 0, () => { /* terminals */ R.b.color("#2a2c2e"); R.b.box(R.flat, -0.25, 0.1, -0.02, 0.25, 0.42, 0.02); }); }, 0.6);
  F.wall("back", 8.5, () => plaque(R, "Circulation", 0, 2.6, 0.26, { font: "sans", px: 40, ink: "#f2efe6", bg: "#33383c" }, null));
  F.put(-10.5, -16.6, 5, 2.2, 0, () => cafeCounter(R, 4.6, "Libe Café", ["Coffee  ·  Espresso  ·  Tea", "Pastries  ·  Sandwiches"], { body: "#4a3a2c" }), 0.6);
  for (let z = -12.5; z < -2; z += 2.1) for (let x = -13.5; x < -3.5; x += 2.2) F.put(x, z, 1.75, 1.75, 0, () => cafeTable(R, "#e9e4d8", t.seat, 2 + ((x * z) % 2 === 0 ? 1 : 0), x + z), 0);
  for (const [x, z] of [[4, -16], [11, -17.6]] as [number, number][]) F.put(x, z, 2.4, 0.9, 0, () => sofa(R, 2.2, t.seat), 0.4);
  F.seal(); pl.lights(L, "bar", 2.2, 4.6);
  R.fact("Olin Library", OLIN_FACT);
  return c.variant === "e" ? fin(s, [12.6, 0, -10], Math.PI / 2) : fin(s, [0, 0, -2.4]);
}
export function olinStacks(c: Ctx): InteriorHandle {
  const s = setup(c, "2047:stacks", "The Stacks", "midcentury", "library", { storeyH: 3.0, win: { w: 1.4, h: 1.5, sill: 0.95, spacing: 1.7 } }), { P, R, pl } = s, t = P.theme;
  const S = pl.cell({ x0: -16, z0: -22, x1: 16, z1: 0 }, "hall", "stacks", 2.75, { name: "Stacks", ext: "nwe", floor: { mat: "carpet", color: "#6e7a72" }, ceil: { mat: "acoustic", color: "#ecebe4" }, ceilFeature: "acoustic", dado: null, wall: { mat: "flat", color: "#e8e6de" } });
  pl.closed(S, "s", -10, "Stairs"); pl.closed(S, "s", 10, "Elevator"); pl.render();
  R.exit([-10, 0, -1.0], "Stairs down to the first floor", "lobby", 1.4);
  const F = frameFor(R, S);
  for (let z = -3.4; z > -F.d + 2.6; z -= 1.8) for (const x of [-6.5, 5.5]) F.put(x, z, 8.2, 0.7, 0, () => { R.b.at(0, 0, 0, 0, () => { bookcase(R, 8, 2.2, 0.3, "#8a8f8a", { collide: false }); }); R.b.at(0, 0, 0, Math.PI, () => bookcase(R, 8, 2.2, 0.3, "#8a8f8a", { collide: false })); R.b.color("#5f6b70"); for (const s2 of [-1, 1]) R.b.box(R.flat, s2 * 4 - 0.04, 0, -0.33, s2 * 4 + 0.04, 2.2, 0.33, "xXzZY"); boxL(R, 0, 0, 8.1, 0.66, 0, 2.2); }, 0.05);
  // carrels along the window walls
  for (const wh of ["left", "right"] as const) for (let z = -2.2; z > -F.d + 1.2; z -= 1.7) F.put(wh === "left" ? -F.w / 2 + 0.55 : F.w / 2 - 0.55, z, 1.1, 1.45, wh === "left" ? Math.PI / 2 : -Math.PI / 2, () => { desk(R, 1.0, 0.65, "#9a7046", { lamp: true, chair: "#5d6b5c" }); R.b.color("#8a8f86"); R.b.box(R.flat, -0.5, 0.74, -0.33, 0.5, 1.3, -0.29, "xXYzZ"); for (const q of [-1, 1]) R.b.box(R.flat, q * 0.5 - 0.02, 0.74, -0.33, q * 0.5 + 0.02, 1.25, 0.25, "xXYZ"); }, 0.02);
  for (const x of [-4, 4]) F.put(x, -F.d + 1.3, 3.4, 2.0, 0, () => { table(R, 3, 1.1, 0.75, "#9a7046"); for (const q of [-1, 0, 1]) { R.b.at(q, 0, -0.85, 0, () => chair(R, "#9a7046", t.seat)); R.b.at(q, 0, 0.85, Math.PI, () => chair(R, "#9a7046", t.seat)); } }, 0.3);
  F.wall("entry", 0, () => plaque(R, ["Olin Library", ["Stacks · quiet study", 0.6]], 0, 2.0, 0.42, { font: "sans", px: 40, ink: "#f2efe6", bg: "#33383c" }, null));
  F.seal(); pl.lights(S, "bar", 1.8, 3.6);
  R.fact("Olin Library", OLIN_FACT);
  return fin(s, [-0.4, 0, -1.6]);
}

// ───────────────────────── Sage Chapel (2005) ─────────────────────────
export function sageNave(c: Ctx): InteriorHandle {
  // modelled on the real chapel (data/interiors/2005.json): nave under a blue roof set with gilded stars, the 1898 gold
  // mosaic apse behind the altar, Tiffany-style stained glass, a rose window, low brass chandeliers, and the Memorial
  // Antechapel (20 × 32 ft: Ohio sandstone to the sills, yellow brick above, ribbed vault, red marble columns, marble
  // sarcophagi — the recumbent figure is a plain draped marble form, never a likeness)
  const s = setup(c, "2005:nave", "Sage Chapel", "victorian", "chapel", { storeyH: 9, tess: 1.1 }), { P, R, pl } = s, t = P.theme, b = R.b;
  Object.assign(t, { arch: "pointed", leaded: true, winFrame: "#7a6a58", ceilFeature: "trusses", columns: "none", crown: false });
  // coarser bake tessellation (1.1 m: the per-pixel volume AO carries the contact shading) frees ~9k triangles for a
  // seated congregation in the pews within the 40k budget
  R.o.crowd = "seated";
  const walls = { mat: "concrete", color: "#cdb48c" }, dado = { h: 1.8, mat: "brick", color: "#a8644a" }, BLUE = { mat: "flat", color: "#1f3a7a" };
  const N = pl.cell({ x0: -6.5, z0: -30, x1: 6.5, z1: 0 }, "hall", "chapel", 8.5, { name: "Nave", ext: "swe", wall: walls, dado, floor: { mat: "tile", color: "#a8695a" } });
  const TW = pl.cell({ x0: -12.5, z0: -27, x1: -6.8, z1: -20 }, "hall", "chapel", 8.5, { name: "Transept", ext: "wns", wall: walls, dado, floor: { mat: "tile", color: "#a8695a" } });
  const TE = pl.cell({ x0: 6.8, z0: -27, x1: 12.5, z1: -20 }, "hall", "chapel", 8.5, { name: "Transept", ext: "ens", wall: walls, dado, floor: { mat: "tile", color: "#a8695a" } });
  const CH = pl.cell({ x0: -5, z0: -39.5, x1: 5, z1: -30.3 }, "hall", "chapel", 8.5, { name: "Chancel", ext: "we", wall: walls, dado, floor: { mat: "marble", color: "#d9cfbf" }, y: 0.45, h: 8.05 } as Partial<Cell>);
  const M = pl.cell({ x0: -12.9, z0: -14.8, x1: -6.8, z1: -5 }, "room", "chapel", 7, { name: "Memorial Antechapel", ext: "wns", wall: { mat: "brick", color: "#c9a463" }, dado: { h: 1.6, mat: "sandstone", color: "#cbb48a" }, floor: { mat: "flags", color: "#c8bca6" }, ceil: { mat: "flat", color: "#e6dcc6" }, ceilFeature: "plain" });
  for (const x of [N, TW, TE, CH, M]) (x as any).stained = true;
  for (const x of [N, TW, TE]) { x.ceilFeature = "sage"; x.ceil = null; } CH.ceilFeature = "plain"; CH.ceil = BLUE;
  pl.entry(N, 0, 2.0, 3.0);
  pl.link(N, TW, -23.5, 5.0, 6.8, "arch"); pl.link(N, TE, -23.5, 5.0, 6.8, "arch"); pl.link(N, CH, 0, 8.4, 7.0, "arch"); pl.link(N, M, -8.5, 2.6, 3.8, "arch");
  pl.render();
  // hammer-beam roofs boarded and painted blue, set with gilded stars
  const stars = (x0: number, x1: number, z0: number, z1: number, y: number, rise: number, n: number, seed: number) => {
    let r = seed; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647), xm = (x0 + x1) / 2, D = R.mat("decal");
    b.occ = false; b.glow([1.4, 1.1, 0.4], [0.45, 0.35, 0.12]); b.color("#d4a62a");
    for (let i = 0; i < n; i++) { const side = rnd() < 0.5 ? -1 : 1, u = 0.08 + rnd() * 0.84, z = z0 + 0.3 + rnd() * (z1 - z0 - 0.6), xa = side < 0 ? x0 : x1, px = xa + (xm - xa) * u, py = y + rise * u - 0.03, sz = 0.07 + rnd() * 0.07, dx = side * 0.5;
      b.quad(D, [px - sz * (1 - dx), py - sz * 0.5 * side * 0 - sz * 0.3, z - sz], [px + sz * (1 - dx), py + sz * 0.3, z - sz], [px + sz * (1 - dx), py + sz * 0.3, z + sz], [px - sz * (1 - dx), py - sz * 0.3, z + sz]); }
    b.glow(null); b.occ = true;
  };
  for (const [x0, x1, z0, z1, ry] of [[-6.5, 6.5, -30, 0, 0]] as [number, number, number, number, number][]) { trussRoof(R, x0, x1, z0, z1, 8.5, 4.5, BLUE, 8, "#4a3323", { hammer: true, gables: walls }); stars(x0, x1, z0, z1, 8.5, 4.5, 240, 31); void ry; }
  for (const T of [TW, TE]) R.b.at((T.x0 + T.x1) / 2, 0, (T.z0 + T.z1) / 2, Math.PI / 2, () => { trussRoof(R, -3.5, 3.5, -2.85, 2.85, 8.5, 2.6, BLUE, 2, "#4a3323", { gables: walls }); stars(-3.5, 3.5, -2.85, 2.85, 8.5, 2.6, 40, 7); });
  // pews in two blocks, carpet aisle
  const F = frameFor(R, N);
  F.run(() => rug(R, -0.8, -29.5, 0.8, -1.6, "#7a2e26", "#c9a35a"));
  for (let z = -3.4; z > -19; z -= 1.15) for (const sx of [-1, 1]) F.put(sx * 3.4, z, 4.6, 0.72, Math.PI, () => pew(R, 4.4, "#5e3f27"), -0.3); // facing the chancel
  for (const T of [TW, TE]) { const G = frameFor(R, T); for (let z = -1.6; z > -G.d + 1.2; z -= 1.15) G.put(0, z, Math.min(4.4, G.w - 1.6), 0.72, 0, () => pew(R, Math.min(4.2, G.w - 1.8), "#5e3f27"), -0.3); G.seal(); }
  F.seal();
  const pal3 = pal(["#1f3a7a", "#d4a62a", "#8b1e1e", "#f2e6c8"]);
  const vx = (cell: Cell, Fr: ReturnType<typeof frameFor>, name: string, text: string): VX => ({ R, P, c: cell, F: Fr, r: () => 0.5, seed: 2005, h: cell.h, pal: pal3, text, flags: new Set(), fac: "2005", room: name });
  // rose window over the west door
  const nx = vx(N, F, "Nave", ""); nx.flags.add("apse"); vbuild(nx, ["circular rose window"]);
  // chancel: the gold mosaic apse (abstract gold field with arched panels: no figures), organ on the north wall
  const K = frameFor(R, CH), kx = vx(CH, K, "Chancel", "gold mosaic apse");
  vbuild(kx, ["gold mosaic apse behind the altar"]);
  K.put(-3.4, -1.4, 0.8, 0.7, 0, () => lectern(R, "#5e3f27"), 0.2);
  if (K.wallFree("right", -1.9, 1.3, 2.4)) K.wall("right", -1.9, () => organ(R, 2.6, 7.0, "#4a3323", "#c9b98c", 0.6));
  K.seal();
  // memorial antechapel
  const A = frameFor(R, M), ax = vx(M, A, "Memorial Antechapel", "ribbed vault");
  vbuild(ax, ["sarcophagi with recumbent effigy", "red marble columns", "ribbed vault"]);
  A.seal();
  put(R, N, "s", -4, () => plaque(R, [["Sage Chapel", 1.2], `Erected ${P.year ?? 1875}`], 0, 2.0, 0.5, { font: "serif", px: 44, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }, "#8a6a3a"));
  // Tiffany-style brass chandeliers hanging low over the pews
  for (const z of [-5, -11.5, -18]) for (const x of [-3.4, 3.4]) chandelier(R, x, 8.5, z, 5.0, 3.4, 2);
  for (const T of [TW, TE]) chandelier(R, (T.x0 + T.x1) / 2, 8.5, (T.z0 + T.z1) / 2, 5.0, 3.0, 2);
  chandelier(R, 0, 8.5, -26, 5.0, 3.2, 3); pl.lights(M, "globe", 1.6, 4);
  R.fact("Sage Chapel", "Designed by Charles Babcock, the university's first professor of architecture, on the model of an English parish church, with a high hammer-beam roof. The founders' Memorial Chapel was added on the north side in 1882 with funds from the estate of Jennie McGraw Fiske; the apse and transepts followed in 1898 and the elaborate decoration five years later.");
  R.fact("Decoration", "The apse is lined with gold mosaic behind the altar; the roof is painted blue and set with gilded stars and sunbursts; Tiffany windows and brass chandeliers. The antechapel's walls are Ohio stone to the sills and yellow brick above, under a ribbed vault, with red marble columns.");
  return fin(s, [0, 0, -2.4]);
}

// ───────────────────────── Duffield Hall (2000) / Klarman Hall (2013A) ─────────────────────────
export function duffieldAtrium(c: Ctx): InteriorHandle {
  const s = setup(c, "2000:atrium", "Duffield Atrium", "contemporary", "lab", { storeyH: 4.4, cafe: "Mattin's Café", floors: 3 }), { P, R, pl } = s;
  P.W = 38; P.D = 30; P.uses = ["lab", "office", "seminar", "computer", "cafe"]; P.depts = ["Cornell NanoScale Facility", "Atrium study space", "Mattin's Café"];
  const o = TPL.atrium(pl), A = pl.cells[0], D = A.z1 - A.z0;
  // the indoor street: Upson Hall (south) and Phillips Hall (east) open off the atrium
  pl.closed(A, "w", A.z1 - D * 0.62, "Upson Hall"); pl.closed(A, "n", A.x1 - 3.5, "Phillips Hall");
  pl.exterior(P.W, P.D); pl.render(); o.after();
  linkExit(R, "2000:atrium", 0, [A.x0 + 0.75, 0, A.z1 - D * 0.62]); linkExit(R, "2000:atrium", 1, [A.x1 - 3.5, 0, A.z0 + 0.75]);
  put(R, A, "n", -A.x1 + 3.4, () => plaque(R, [["Cornell NanoScale Facility", 1], ["Cleanroom labs", 0.7]], 0, 2.2, 0.34, { font: "sans", px: 40, ink: "#ffffff", bg: "#2b2e31" }, null));
  R.fact("Duffield Hall", "Opened 2004 as the home of Cornell's nanoscale science and engineering labs, including the Cornell NanoScale Facility; its glass atrium doubles as study space and Mattin's Café.");
  const h = fin(s, o.spawn); h.title = "Duffield Atrium"; return h;
}
export function klarmanAtrium(c: Ctx): InteriorHandle {
  const s = setup(c, "2013A:atrium", "Groos Family Atrium", "contemporary", "academic", { storeyH: 4.2 }), { P, R, pl } = s, b = R.b, t = P.theme;
  const A = pl.cell({ x0: -11, z0: -28, x1: 11, z1: 0 }, "atrium", "lobby", 13.0, { name: "Groos Family Atrium", ext: "sn", ceil: null, ceilFeature: "glass", floor: { mat: "tileBig", color: "#cfc9bd" } });
  pl.entry(A, 3, 2.4, 2.8);
  pl.closed(A, "e", -6, "Rhodes-Rawlings Auditorium"); pl.closed(A, "e", -14, "G22"); pl.closed(A, "e", -22, "G26");
  pl.render();
  // west wall: Goldwin Smith Hall's former rear facade — rusticated ashlar, a cornice, deep-set windows, and its
  // rounded rear bay swelling into the atrium
  const bz = -15, br = 3.2;
  b.color("#c6b79c"); b.box(R.mat("limestone"), -11, 0, -28, -10.6, 13, 0, "X");
  b.color("#8d8172"); for (let y = 0.6; y < 5.4; y += 0.6) b.box(R.flat, -10.62, y - 0.035, -28, -10.58, y + 0.035, 0, "XyY");
  b.color("#d9cfbd"); b.box(R.mat("limestone"), -10.6, 10.6, -28, -10.25, 11.1, 0, "XyY"); b.box(R.mat("limestone"), -10.6, 5.3, -28, -10.4, 5.55, 0, "XyY");
  for (let z = -26; z < -1; z += 3.8) { if (Math.abs(z - bz) < br + 0.9) continue; for (const y of [1.4, 6.4]) { if (y < 2 && Math.abs(z + 5.1) < 2.2) continue; b.color("#2f3336"); b.box(R.flat, -10.62, y, z - 0.65, -10.6, y + 2.6, z + 0.65, "X"); b.color("#d9cfbd"); b.box(R.mat("limestone"), -10.6, y - 0.18, z - 0.85, -10.42, y, z + 0.85, "XyY"); b.box(R.mat("limestone"), -10.6, y + 2.6, z - 0.85, -10.45, y + 2.85, z + 0.85, "XyY"); } }
  b.color("#c6b79c"); b.cyl(R.mat("limestone"), -10.6, 0, bz, br, 11.1, 20, { a0: -Math.PI / 2, top: false });
  b.color("#8d8172"); for (let y = 0.6; y < 5.4; y += 0.6) b.cyl(R.flat, -10.6, y - 0.035, bz, br + 0.02, 0.07, 20, { a0: -Math.PI / 2, top: false });
  b.color("#d9cfbd"); b.cyl(R.mat("limestone"), -10.6, 10.6, bz, br + 0.3, 0.5, 20, { a0: -Math.PI / 2, top: true });
  b.color("#2f3336"); for (const a of [-0.6, 0, 0.6]) for (const y of [1.4, 6.4]) { const px = -10.6 + Math.cos(a) * (br + 0.01), pz = bz - Math.sin(a) * (br + 0.01); R.b.at(px, 0, pz, a, () => R.b.box(R.flat, 0, y, -0.55, 0.01, y + 2.6, 0.55, "X")); }
  R.space.box(-12, -29, -10.6, 1); R.space.circle(-10.6, bz, br + 0.05);
  // passage cut through Goldwin Smith's old rear wall (connections.json: Goldwin Smith E = Klarman W)
  b.at(-10.58, 0, -5.1, Math.PI / 2, () => { door(R, 1.6, 2.6, { color: "#6e4b2e", frame: "#d9cfbd", glass: true, depth: 0.04 }); plaque(R, "Goldwin Smith Hall", 0, 3.0, 0.2, { font: "serif", px: 40, ink: "#2a2118", bg: "#e6dcc0" }, "#8a6a3a"); });
  linkExit(R, "2013A:atrium", 0, [-9.75, 0, -5.1]);
  // galleries on the east side at two levels, stair up from the floor
  const sh = 4.2, gx = 11 - 2.6;
  const zTop = -7 - sh * 1.62;
  stairUp(pl, A, gx - 1.1, -7, 1.7, sh);
  pl.gallery({ x0: gx - 2.0, z0: zTop - 1.8, x1: gx, z1: zTop }, sh, [[gx - 2.0, zTop - 1.8, gx - 2.0, zTop], [gx - 2.0, zTop - 1.8, gx, zTop - 1.8], [gx - 2.0, zTop, gx - 1.95, zTop]]);
  // the second gallery: a flight against the east wall on the first, rising north; the upper gallery is cut open over it
  const fw = 1.2, fxc = 11 - 0.05 - fw / 2, fz0 = -3.4, frun = sh * 1.62, fz1 = fz0 - frun, lane = 11 - 0.05 - fw;
  for (const k of [1, 2]) { const y = k * sh;
    if (k === 1) pl.gallery({ x0: gx, z0: -28, x1: 11, z1: -1.5 }, y, [[gx, -28, gx, zTop - 1.8], [gx, zTop, gx, -1.5], [gx, -1.5, 11, -1.5]], [[gx + 0.3, -22], [gx + 0.3, -6]]);
    else { pl.gallery({ x0: gx, z0: -28, x1: lane, z1: -1.5 }, y, [[gx, -28, gx, -1.5], [gx, -1.5, lane, -1.5], [lane, fz1, lane, -1.5]]); pl.gallery({ x0: lane, z0: -28, x1: 11, z1: fz1 }, y, []); }
    for (let z = -25; z < -4; z += 5) if (z < fz1 - 0.8) pl.closed(A, "e", z, `${k + 1}${10 + Math.round(-z)}`, y); }
  R.b.at(fxc, sh, fz0, 0, () => stair(R, fw, sh, frun, { color: "#e2ddd2", mat: "flat", rail: "#9aa0a4", sides: "lr" }));
  // glass roof on slender steel
  const yr = 13; b.glow([1.5, 1.66, 1.95], [0.035, 0.05, 0.1]); b.box(R.flat, -11, yr - 0.01, -28, 11, yr, 0, "y"); b.glow(null);
  b.color("#dcdcd8"); for (let x = -11; x <= 11.01; x += 2.2) b.box(R.flat, x - 0.05, yr - 0.6, -28, x + 0.05, yr, 0, "yxX"); for (let z = -28; z <= 0.01; z += 4) b.box(R.flat, -11, yr - 0.35, z - 0.05, 11, yr, z + 0.05, "yzZ");
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) R.daylight([-5.5 + i * 11, yr - 0.2, -4.6 - j * 9.3], [0, -1, 0], 11, 9.3, 0.55, false);
  signage(pl, A, { nameSide: "s", dirSide: "s" });
  put(R, A, "n", -1.5, () => { const sc = R.b; sc.color("#1d1f21"); sc.box(R.flat, -3.3, 5.1, 0, 3.3, 8.9, 0.12, "xXyYZ"); sc.glow([0.5, 0.62, 0.8], [0.7, 0.85, 1.05]); sc.box(R.flat, -3.15, 5.25, 0.12, 3.15, 8.75, 0.125, "Z"); sc.glow(null); }); // large screen facing the old stone wall (spec)
  const F = frameFor(R, A);
  // Temple of Zeus café (here since 2016, data/interiors/2013A.json + 2013.json): counter at the north end, round
  // wooden tables with red chairs across the floor in front of Goldwin Smith's rotunda, casts on plinths at its door
  markEatery(R, "cafe", true);
  F.put(3.6, -F.d + 1.6, 4.8, 1.8, 0, () => cafeCounter(R, 4.4, "Temple of Zeus", ["Soup  ·  Sandwiches  ·  Pastries", "Espresso  ·  Coffee  ·  Tea"], { body: "#5b3f2a", top: "#e8e2d6" }), 0.4);
  // the lunch line from the register end, and the soup kettles the café is known for beside the counter
  F.put(2.45, -F.d + 3.8, 1.6, 2.4, 0, () => R.b.at(-0.3, 0, -1.2, 0, () => queue(R, 3, "cafe", true)), 0.0);
  F.put(7.3, -F.d + 0.5, 2.0, 0.9, 0, () => soupBar(R, 1.8), 0.2);
  for (let z = -4.2; z > -25; z -= 2.9) for (const x of [-6.2, -3.2, -0.2]) F.put(x, z, 2.1, 2.1, 0, () => cafeTable(R, "#9a6c40", "#b0242a", 4, (x * 7 + z) | 0), 0.1);
  for (const z of [-10.6, -19.4]) F.put(-8.4, z, 0.9, 0.9, 0, () => plinth(R, 0.75, 1.1, "form", "#efece6", z | 0), 0.2);
  for (const z of [-8, -16, -24]) F.put(2.6, z, 2.4, 0.9, Math.PI / 2, () => sofa(R, 2.2, "#39566b"), 0.5);
  for (const z of [-1.6, -24]) F.put(-8.8, z, 0.9, 0.9, 0, () => plant(R, 2.0, z | 0), 0.3);
  F.seal(); pl.lights(A, "disc", 2.0, 6);
  // after dark the atrium is lit from low down, not only from its 13 m roof (whose fixtures barely reach the floor):
  // downlights in the gallery soffits and uplights washing Goldwin Smith's old stone wall (scripts/qa/interior_light.cjs)
  b.occ = false;
  for (const ys of [sh, sh * 2]) for (let z = -26; z <= -3; z += 3.4) {
    if (ys > sh && z > fz1 - 0.6) continue; // the upper gallery is cut open over its flight
    const x = ys > sh ? (gx + lane) / 2 : gx + 1.3;
    b.color("#f2efe8"); b.glow([1.4, 1.3, 1.15], [1.6, 1.45, 1.2]); b.box(R.flat, x - 0.14, ys - 0.12, z - 0.14, x + 0.14, ys - 0.1, z + 0.14, "y"); b.glow(null);
    R.lamp([x, ys - 0.25, z], "#ffe6c4", 2.6, 10, { day: 0.2, night: 1, size: 0.4, down: 0.9 });
  }
  for (let z = -26; z <= -2; z += 4) {
    if (Math.abs(z - bz) < br + 0.5) continue;
    b.color("#2b2e31"); b.box(R.flat, -10.5, 0, z - 0.12, -10.2, 0.12, z + 0.12, "xXyzZ");
    R.lamp([-10.25, 0.3, z], "#ffd9a8", 3.6, 15, { day: 0.15, night: 1, size: 0.3, dir: [0, 1, 0], cone: 0.15 });
  }
  b.occ = true;
  R.fact("Klarman Hall", "Opened in 2016 for Arts & Sciences humanities offices, with the glass-roofed Groos Family Atrium and the Rhodes-Rawlings Auditorium.");
  return fin(s, [3, 0, -2.4]);
}

// ───────────────────────── Statler Hall (2033) ─────────────────────────
export function statlerLobby(c: Ctx): InteriorHandle {
  // Statler Hall's Beck Center (data/interiors/2033.json): the stacked atria. The Feeney Way entrance opens into the
  // two-storey Tsai Family Atrium; through a tall portal behind it rises the three-storey Park Atrium (receptions), its
  // galleries stacked on every level under a glass roof, the Tsai gallery running on into the Park's first-floor ring.
  const SH = 4.3, s = setup(c, "2033:lobby", "Tsai Family Atrium", "contemporary", "academic", { storeyH: SH, cafe: "Mac's Café", tess: 1.05 }), { P, R, pl } = s, t = P.theme, b = R.b;
  Object.assign(t, { floor: { mat: "tileBig", color: "#d9d2c3" }, columns: "round", crown: false });
  const maple = { mat: "slats", color: "#c9a271" }, stone = { mat: "limestone", color: "#e2d9c8" };
  const A = pl.cell({ x0: -9, z0: -12, x1: 9, z1: 0 }, "atrium", "lobby", SH * 2, { name: "Tsai Family Atrium", ext: "swe", wall: stone, dado: null, ceil: maple, ceilFeature: "plain" });
  const K = pl.cell({ x0: -10, z0: -26.3, x1: 10, z1: -12.3 }, "atrium", "lobby", SH * 3, { name: "Park Atrium", ext: "nwe", wall: { mat: "flat", color: "#eeebe4" }, dado: null, ceil: null, ceilFeature: "glass" });
  pl.entry(A, 0, 2.6, 2.8);
  pl.link(A, K, 0, 9.0, SH * 2 - 1.0, "open");
  // the Tsai gallery passes through into the Park's first-floor ring (opening at gallery level, x −8.8 … −6.8)
  const gx = -6.6, gz = (A.z0 + K.z1) / 2;
  for (const [cc, sd] of [[A, "n"], [K, "s"]] as [Cell, "n" | "s"][]) cc.ops[sd].push({ u: -7.8, w: 2.0, y0: SH, y1: SH + 2.6, r: 0.15, walk: true });
  // clerestory: the Tsai atrium's upper storey glazed on the entrance side
  for (const u of [-6, -2.2, 2.2, 6]) A.ops.s.push({ u, w: 2.8, y0: SH + 0.5, y1: SH * 2 - 0.5 });
  pl.closed(K, "n", -6, "Alice Statler Auditorium"); pl.closed(K, "n", 6, "Statler Auditorium Lobby"); pl.closed(A, "e", -2, "Nolan School Offices");
  pl.closed(K, "e", -16, "The Statler Hotel");
  pl.render();
  linkExit(R, "2033:lobby", 0, [K.x1 - 0.75, 0, -16]);
  for (const u of [-6, -2.2, 2.2, 6]) put(R, A, "s", u, () => win(R, 2.8, SH - 1.0, SH + 0.5, { frame: "#9aa0a4", nx: 3, ny: 2, k: 0.7 }));
  b.color("#d9d2c3"); b.box(R.mat("tileBig"), -8.8, SH - 0.02, A.z0 - T, -6.8, SH, A.z0, "Y"); R.space.floor(-8.8, A.z0 - T - 0.02, -6.8, A.z0 + 0.02, SH);
  // Tsai: stair up the west side to the gallery
  const zTop = -2.6 - SH * 1.62;
  stairUp(pl, A, gx + 1.1, -2.6, 1.7, SH);
  pl.gallery({ x0: gx, z0: A.z0, x1: gx + 2.0, z1: zTop }, SH, [[gx + 2.0, A.z0, gx + 2.0, zTop], [gx + 1.95, zTop, gx + 2.0, zTop]]);
  pl.gallery({ x0: A.x0, z0: A.z0, x1: gx, z1: -1.5 }, SH, [[gx, zTop, gx, -1.5], [A.x0, -1.5, gx, -1.5]], [[gx - 0.3, -6], [gx - 0.3, -1.9]]);
  // Park: the stacked gallery rings (U on west, north and east) at the first and second floors
  const kw = K.x0 + 2.2, ke = K.x1 - 2.2, kn = K.z0 + 2.2;
  // the stair between the rings: a flight against the north wall on the first ring, rising east to the second ring,
  // which is cut open above it (the inner half of the north gallery runs past the stairwell behind a rail)
  const fw = 1.15, fz = K.z0 + 0.05 + fw / 2, fx0 = -4.5, frun = SH * 1.62, fx1 = fx0 + frun, lane = K.z0 + 0.05 + fw;
  for (const k of [1, 2]) {
    const y = k * SH;
    pl.gallery({ x0: K.x0, z0: K.z0, x1: kw, z1: K.z1 }, y, [[kw, kn, kw, K.z1]], k === 1 ? [[kw + 0.3, -16], [kw + 0.3, -21]] : []);
    if (k === 1) pl.gallery({ x0: kw, z0: K.z0, x1: ke, z1: kn }, y, [[kw, kn, ke, kn]], [[-3, kn + 0.3], [3, kn + 0.3]]);
    else {
      pl.gallery({ x0: kw, z0: K.z0, x1: fx0, z1: lane }, y, [[fx0, K.z0, fx0, lane]]);
      pl.gallery({ x0: fx1, z0: K.z0, x1: ke, z1: lane }, y, []);
      pl.gallery({ x0: kw, z0: lane, x1: ke, z1: kn }, y, [[kw, kn, ke, kn], [fx0, lane, fx1, lane]]);
    }
    pl.gallery({ x0: ke, z0: K.z0, x1: K.x1, z1: K.z1 }, y, [[ke, kn, ke, K.z1]], k === 1 ? [[ke - 0.3, -16], [ke - 0.3, -21]] : []);
    for (const z of [-15, -20]) { pl.closed(K, "w", z, `${k + 1}${z === -15 ? "15" : "20"}`, y); pl.closed(K, "e", z, `${k + 1}${z === -15 ? "16" : "21"}`, y); }
  }
  R.b.at(fx0, SH, fz, -Math.PI / 2, () => stair(R, fw, SH, frun, { color: "#e2d9c8", mat: "limestone", rail: "#9aa0a4", sides: "lr" }));
  // the Park's glass roof on slender steel; the Tsai's maple ceiling with a lit cove
  const yr = SH * 3; b.glow([1.5, 1.66, 1.95], [0.035, 0.05, 0.1]); b.box(R.flat, K.x0, yr - 0.01, K.z0, K.x1, yr, K.z1, "y"); b.glow(null);
  b.color("#dcdcd8"); for (let x = K.x0; x <= K.x1 + 0.01; x += 2.5) b.box(R.flat, x - 0.05, yr - 0.55, K.z0, x + 0.05, yr, K.z1, "yxX"); for (let z = K.z0; z <= K.z1 + 0.01; z += 3.5) b.box(R.flat, K.x0, yr - 0.3, z - 0.05, K.x1, yr, z + 0.05, "yzZ");
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) R.daylight([-5 + i * 10, yr - 0.2, K.z0 + 3.5 + j * 7], [0, -1, 0], 10, 7, 0.6, false);
  // furniture: Mac's Café along the Tsai east wall, café tables, reception lounge groups and high-tops in the Park
  const F = frameFor(R, A);
  F.put(F.w / 2 - 1.0, -6.5, 5.0, 1.6, -Math.PI / 2, () => cafeCounter(R, 4.6, "Mac's Café", ["Coffee  ·  Pastries  ·  Grab-and-go"], { body: "#7a5a3c" }), 0.4);
  for (const [x, z] of [[2.6, -4.2], [2.6, -7.4], [5.2, -2.6], [0.2, -9.6], [3.2, -10.2]] as [number, number][]) F.put(x, z, 1.7, 1.7, 0, () => cafeTable(R, "#e8e2d6", "#3a3d40", 2, (x * 7 + z) | 0), 0.3);
  F.put(-2.6, -10.4, 0.9, 0.9, 0, () => plant(R, 1.8, 11), 0.2); F.put(7.8, -1.2, 0.9, 0.9, 0, () => plant(R, 1.6, 7), 0.2);
  F.seal();
  const G = frameFor(R, K);
  for (const [x, z] of [[-4.2, -4.6], [4.2, -4.6]] as [number, number][]) {
    G.run(() => rug(R, x - 2.0, z - 1.7, x + 2.0, z + 1.7, "#6b4a33", "#c9a35a"));
    G.put(x, z - 1.15, 2.3, 0.85, 0, () => sofa(R, 2.2, "#3d4f5c"), 0.05); G.put(x, z + 0.1, 1.1, 0.6, 0, () => table(R, 1.1, 0.6, 0.42, "#7a5a3c"), 0.3);
    for (const q of [-1, 1]) G.put(x + q * 1.6, z + 0.25, 0.95, 0.85, -q * Math.PI / 2, () => sofa(R, 0.95, "#a8763e"), 0.05);
  }
  for (const [x, z] of [[-2.2, -9.8], [2.2, -9.8], [0, -7.6]] as [number, number][]) G.put(x, z, 1.0, 1.0, 0, () => { R.b.color("#2b2622"); R.b.cyl(R.flat, 0, 0, 0, 0.04, 1.08, 6, { top: false }); R.b.cyl(R.flat, 0, 0, 0, 0.24, 0.03, 10); R.b.color("#efe9dc"); R.b.cyl(R.flat, 0, 1.06, 0, 0.36, 0.04, 14); R.surface(-0.25, -0.25, 0.25, 0.25, 1.1); boxL(R, 0, 0, 0.6, 0.6, 0, 1.1); }, 0.6);
  G.put(-7.2, -2.0, 1.5, 1.9, Math.PI / 2, () => piano(R), 0.3);
  G.wall("back", 0, () => painting(R, 0, 2.6, 1.6, 21, { kind: "landscape", aspect: 1.8, light: true }));
  G.seal();
  for (const [x, z] of [[-3, -4], [3, -4], [0, -8.5]] as [number, number][]) pendant(R, x, SH * 2, z, 4.0, "globe", 4.0, 11, "#fff0dc", "#9aa0a4");
  for (const [x, z] of [[-4.5, -17], [4.5, -17], [0, -21.5]] as [number, number][]) { pendant(R, x, yr - 0.6, z, 6.4, "globe", 5.0, 14, "#ffe6c4", "#9aa0a4"); for (const a of [0, 2.1, 4.2]) pendant(R, x + Math.cos(a) * 0.6, yr - 0.6, z + Math.sin(a) * 0.6, 6.9 + (a > 3 ? 0.4 : 0), "globe", 0.5, 4, "#ffe6c4", "#9aa0a4"); }
  // gallery soffit downlights: the rings read as lit bands at night
  for (const k of [1, 2]) for (const [x, z] of [[-8.9, -15], [-8.9, -21], [8.9, -15], [8.9, -21], [-6.4, -24.6], [5.4, -25.2]] as [number, number][]) pendant(R, x, k * SH - 0.32, z, 0, "disc", 1.4, 6, "#ffe6c4", "#9aa0a4");
  for (const z of [-3, -7, -10.5]) pendant(R, -7.8, SH - 0.32, z, 0, "disc", 1.4, 6, "#ffe6c4", "#9aa0a4");
  signage(pl, A, { nameSide: "s", dirSide: "s" });
  void gz;
  R.fact("Statler Hall", "Begun in 1948 as one of the earliest post-war modern buildings at Cornell: creamy striated limestone under red-pink brick, with original aluminium window frames. The Alice Statler Auditorium was added in 1956.");
  R.fact("The Beck Center", "The 2004 addition stacked two atria into the building: the two-storey Tsai Family Atrium, the main entrance from Feeney Way, and the three-storey Park Atrium, used for receptions.");
  const h = fin(s, [0, 0, -2.0]); return h;
}

// ───────────────────────── Johnson Museum (2086) ─────────────────────────
const JM_FACT = "Designed by I. M. Pei and sited to capture the western vista. Its interiors are carved out of what reads as solid concrete; the walls carry the texture of the wood formwork, and windows frame views of campus and landscape alongside the art.";
export function johnsonGalleries(c: Ctx): InteriorHandle {
  const s = setup(c, "2086:galleries", "Galleries", "brutalist", "academic", { storeyH: 4.8 }), { P, R, pl } = s, t = P.theme;
  Object.assign(t, { floor: { mat: "flags", color: "#9c968c" }, roomFloor: { mat: "planks", color: "#a07a52" } });
  const L = pl.cell({ x0: -9, z0: -11, x1: 9, z1: 0 }, "lobby", "lobby", 8.5, { name: "Lobby", ext: "swe", ceilFeature: "waffle" });
  const G = pl.cell({ x0: -13, z0: -28, x1: 13, z1: -11.3 }, "room", "gallery", 5.0, { name: "Gallery", ext: "wen", wall: { mat: "boardform", color: "#dcd8d0" }, ceilFeature: "plain", dado: null });
  pl.entry(L, 0, 2.4, 2.8); pl.link(L, G, 0, 4.2, 3.6, "open"); pl.closed(L, "e", -4, "Elevator");
  // board-formed concrete stair up the west side of the lobby to a landing (Pei's concrete stairs)
  const run = stairUp(pl, L, -8.2, -2.2, 1.6, 3.4);
  pl.render();
  pl.gallery({ x0: -9, z0: -11, x1: -6.4, z1: -2.2 - run }, 3.4, [[-6.4, -2.2 - run, -6.4, -11], [-7.4, -2.2 - run, -6.4, -2.2 - run]], [[-6.6, -10.6]]);
  R.exit([7.9, 0, -4], "Elevator to the fifth-floor gallery", "view", 1.4);
  put(R, L, "e", -4, () => elevator(R, 0, "#8f8b83"));
  signage(pl, L, { nameSide: "n", dirSide: "w" }); furnish(R, P, L, "lobby"); pl.lights(L, "disc", 2.4, 5);
  const F = frameFor(R, G); furnish(R, P, G, "gallery", F);
  // free-standing white partitions hung with pictures
  for (const x of [-6.5, 6.5]) F.put(x, -F.d * 0.5, 0.4, 6, 0, () => { R.b.color("#f2f0ea"); R.b.box(R.flat, -0.15, 0, -3, 0.15, 3.4, 3, "xXYzZ"); for (const q of [-1, 1]) R.b.at(q * 0.15, 0, 0, q * Math.PI / 2, () => painting(R, 0, 1.6, 1.0, 70 + x * q, { aspect: 1.2, light: true, frame: "#2b2622" })); boxL(R, 0, 0, 0.3, 6, 0, 3.4); }, 1.0);
  F.seal(); pl.lights(G, "disc", 1.6, 4.5);
  R.fact("Herbert F. Johnson Museum of Art", JM_FACT);
  return fin(s, [0, 0, -2.4]);
}
export function johnsonView(c: Ctx): InteriorHandle {
  const s = setup(c, "2086:view", "Fifth-Floor Gallery", "brutalist", "academic", { storeyH: 4.4 }), { P, R, pl } = s, b = R.b;
  const V = pl.cell({ x0: -14, z0: -13, x1: 14, z1: 0 }, "room", "gallery", 4.3, { name: "Fifth-Floor Gallery", ext: "", wall: { mat: "boardform", color: "#d6d2ca" }, floor: { mat: "planks", color: "#8a6a4a" }, ceilFeature: "waffle", ceil: { mat: "concrete", color: "#cfcbc3" }, dado: null });
  V.ops.n.push({ u: 0, w: 25, y0: 0.5, y1: 3.8, r: 0.5 });
  pl.closed(V, "s", 9, "Elevator"); pl.render();
  R.exit([9, 0, -1.0], "Elevator down to the galleries", "galleries", 1.4);
  // the view: an original painted panorama behind the glass (lake between hills), glowing like daylight
  const lb = R.art(4242, 25 / 3.3, "lake", 300);
  b.tint = [1, 1, 1]; R.b.at(0, 0, -13.45, 0, () => R.sign(lb, 0, 2.15, 0, 3.3, [[1.25, 1.25, 1.25], [0.08, 0.09, 0.14]]));
  b.color("#3a3d40"); for (let x = -12.5; x <= 12.51; x += 2.5) b.box(R.flat, x - 0.04, 0.5, -13.42, x + 0.04, 3.8, -13.36, "xXZ");
  b.box(R.flat, -12.5, 0.45, -13.45, 12.5, 0.5, -13.0, "Y");
  R.daylight([0, 2.2, -13.3], [0, 0, 1], 25, 3.3, 0.9, true);
  R.space.box(-14, -14, 14, -13);
  const F = frameFor(R, V);
  for (const [i, x] of [-10.5, -4.5, 4.5, 10.5].entries()) F.put(x, -3.4, 1.3, 0.8, 0, () => vitrine(R, 1.2, 0.7, i + 3), 0.6);
  for (const x of [-6, 0, 6]) F.put(x, -F.d + 3.0, 2.4, 0.8, 0, () => { b.color("#4a4a48"); b.box(R.flat, -1.1, 0, -0.35, 1.1, 0.45, 0.35, "xXYzZ"); boxL(R, 0, 0, 2.2, 0.7, 0, 0.45); }, 0.8);
  for (const wh of ["left", "right"] as const) for (const z of [-3.5, -8.5]) F.wall(wh, z, () => painting(R, 0, 1.7, 1.2, 90 + z * 3 + wh.length, { kind: "landscape", aspect: 0.45, frame: "#2b2622", light: true }));
  F.seal(); pl.lights(V, "disc", 1.4, 4.6);
  R.fact("Herbert F. Johnson Museum of Art", JM_FACT);
  return fin(s, [0, 0, -1.6]);
}

// ───────────────────────── Mann Library (1027) ─────────────────────────
export function mannReading(c: Ctx): InteriorHandle {
  const s = setup(c, "1027:reading", "Reading Room", "deco", "library", { storeyH: 7.6, win: { w: 2.0, h: 5.0, sill: 1.4, spacing: 3.2 } }), { P, R, pl } = s, t = P.theme;
  const L = pl.cell({ x0: -15, z0: -18, x1: 15, z1: 0 }, "hall", "reading", 7.6, { name: "Reading Room", ext: "sn", ceilFeature: "coffers", floor: { mat: "terrazzo", color: "#cdbfa6" } });
  // the breezeway door to Plant Science (connections.json: off the Mann lobby on the SW, book drop in the breezeway)
  pl.entry(L, 0, 2.2, 2.8); pl.closed(L, "w", -4, "Plant Science"); pl.render();
  linkExit(R, "1027:reading", 0, [-14.2, 0, -4]);
  const F = frameFor(R, L); furnish(R, P, L, "reading", F);
  F.put(0, -3.0, 5.2, 1.1, 0, () => counter(R, 5, 0.8, 1.05, "#7a5232", "#e4dccb", "grain"), 0.8);
  F.seal();
  signage(pl, L, { nameSide: "s", dirSide: "s" });
  pl.lights(L, "shade", 3.0, 5);
  R.fact("Mann Library", "Built 1953 to a design by Cornelius White as the end point of the Ag Quad: a long block with a rusticated base and engraved pilasters, Art Deco details inside and out, and tall centre windows lighting the reading rooms.");
  void t;
  return fin(s, [0, 0, -2.4]);
}

// ───────────────────────── Barnes Hall (2009) ─────────────────────────
const BARNES_FACT = "William Henry Miller's Romanesque red-brick hall (1887), the first building in the country built for a college Christian Association and Cornell's first student union until Willard Straight Hall opened in 1925. Its lower floors were open public and meeting rooms; the upper floor is a magnificent hammer-beamed room, lit by fine stained glass.";
export function barnesHall(c: Ctx): InteriorHandle {
  const s = setup(c, "2009:hall", "Ground Floor", "romanesque", "academic", { storeyH: 4.4 }), { P, R, pl } = s, t = P.theme;
  const H = pl.cell({ x0: -9, z0: -14, x1: 9, z1: 0 }, "lobby", "office", 4.2, { name: "Ground Floor", ext: "swe", wall: { mat: "concrete", color: "#e2d6c0" }, dado: { h: 1.2, mat: "brick", color: "#a85a40" }, floor: { mat: "planks", color: "#8a5f3a" }, ceilFeature: "beams" });
  pl.entry(H, -3, 1.8, 2.6); pl.closed(H, "n", 6, "Stairs · Auditorium"); pl.closed(H, "n", -4, "Career Services"); pl.closed(H, "e", -9, "Interview rooms");
  pl.render(); R.exit([6, 0, -12.9], "Stairs up to the auditorium", "auditorium", 1.4);
  signage(pl, H, { nameSide: "w", dirSide: "n" });
  const F = frameFor(R, H);
  F.put(3.5, -6, 4.0, 1.0, 0, () => counter(R, 3.6, 0.8, 1.05, t.wood, "#d8cdb6", "grain"), 0.6);
  F.wall("back", -4, () => plaque(R, "Career Services", 0, 3.1, 0.22, { font: "serif", px: 40, ink: "#2a2118", bg: "#e6dcc0" }, "#8a6a3a"));
  for (let i = 0; i < 4; i++) F.put(-6.2, -4 - i * 1.1, 0.6, 0.6, Math.PI / 2, () => chair(R, t.wood, t.seat), 0.4);
  F.put(-3, -10.5, 2.6, 2.0, 0, () => { table(R, 2.2, 1.1, 0.75, t.wood); for (const q of [-0.6, 0.6]) { R.b.at(q, 0, -0.8, 0, () => chair(R, t.wood, t.seat)); R.b.at(q, 0, 0.8, Math.PI, () => chair(R, t.wood, t.seat)); } }, 0.4);
  F.wall("right", -3.5, () => board(R, 0, 1.6, 2.2, 1.1, "cork", 31));
  F.seal(); pl.lights(H, "globe", 2.4, 4.5);
  R.fact("Barnes Hall", BARNES_FACT);
  return fin(s, [-3, 0, -2.4]);
}
export function barnesAuditorium(c: Ctx): InteriorHandle {
  const s = setup(c, "2009:auditorium", "Barnes Hall Auditorium", "romanesque", "academic", { storeyH: 5.6, win: { w: 1.5, h: 3.4, sill: 1.6, spacing: 3.6 } }), { P, R, pl } = s, t = P.theme;
  Object.assign(t, { arch: "round", leaded: true });
  const A = pl.cell({ x0: -9, z0: -22, x1: 9, z1: 0 }, "hall", "music", 5.6, { name: "Auditorium", ext: "we", wall: { mat: "concrete", color: "#d9c7a6" }, dado: { h: 1.4, mat: "grain", color: "#5a3a26" }, floor: { mat: "planks", color: "#7a5232" }, ceilFeature: "trusses" });
  (A as any).stained = true;
  pl.closed(A, "s", 6, "Stairs"); pl.render(); R.exit([6, 0, -1.0], "Stairs down", "hall", 1.4);
  const F = frameFor(R, A);
  F.run(() => R.b.at(0, 0, -F.d + 4.0, 0, () => stage(R, 17.9, 4.0, 0.75, { mat: "planks", color: "#5a4030" })));
  F.run(() => R.b.at(4.5, 0.75, -F.d, 0, () => piano(R)));
  F.run(() => R.b.at(-3, 0.75, -F.d + 2.4, 0, () => lectern(R, t.wood)));
  for (let z = -F.d + 5.6; z < -3; z += 1.0) for (let x = -7; x <= 7.01; x += 0.62) { if (Math.abs(x) < 0.9) continue; F.put(x, z, 0.5, 0.5, Math.PI, () => chair(R, "#5a3a26", "#7a2e26"), 0.0); }
  F.seal();
  for (const z of [-5, -11, -17]) for (const x of [-4, 4]) pendant(R, x, 5.6, z, 1.4, "lantern", 2.6, 10);
  R.fact("Barnes Hall", BARNES_FACT);
  return fin(s, [6, 0, -1.8], Math.PI * 0.1);
}

// ───────────────────────── Balch Hall (3009) ─────────────────────────
const BALCH_FACT = "Collegiate Gothic residence hall, built 1929 — historically all-women — arranged as four units around courtyards.";
export function balchLounge(c: Ctx): InteriorHandle {
  const s = setup(c, "3009:lounge", "Balch Lounge", "gothic", "residence", { storeyH: 4.0 }), { P, R, pl } = s;
  const L = pl.cell({ x0: -8, z0: -12, x1: 8, z1: 0 }, "lobby", "lounge", 3.9, { name: "Lounge", ext: "swn", dado: { h: 2.3, mat: "grain", color: "#6e4b2e" }, floor: { mat: "planks", color: "#8a5f3a" }, ceilFeature: "beams", wall: { mat: "concrete", color: "#e8dfca" } });
  pl.entry(L, -4, 1.6, 2.4); pl.closed(L, "e", -9, "Unit 2 · Rooms"); pl.render();
  R.exit([7, 0, -9], "To a student room", "room", 1.3);
  furnish(R, P, L, "lounge"); signage(pl, L, { nameSide: "e", dirSide: "s" }); pl.lights(L, "lantern", 2.4, 4.4);
  R.fact("Balch Hall", BALCH_FACT);
  return fin(s, [-4, 0, -2.2]);
}
export function balchRoom(c: Ctx): InteriorHandle {
  const s = setup(c, "3009:room", "Student Room", "gothic", "residence", { storeyH: 3.2, win: { w: 1.3, h: 1.7, sill: 0.8, spacing: 2.0 } }), { P, R, pl } = s;
  const D = pl.cell({ x0: -2, z0: -5, x1: 2, z1: 0 }, "room", "dorm", 3.0, { name: "Student Room", ext: "n", floor: { mat: "planks", color: "#9a7048" }, ceilFeature: "plain", dado: null, wall: { mat: "flat", color: "#ece4d2" } });
  pl.closed(D, "s", 0.9, "Room"); pl.render(); R.exit([0.9, 0, -0.9], "Back to the lounge", "lounge", 1.1);
  D.clear.push({ x0: 0.1, x1: 1.7, z0: -1.4, z1: 0 });
  furnish(R, P, D, "dorm"); pl.lights(D, "shade", 1.6, 4);
  R.fact("Balch Hall", BALCH_FACT);
  return fin(s, [0.9, 0, -1.2]);
}

// ───────────────────────── Risley (3003) ─────────────────────────
const RISLEY_FACT = "Prudence Risley Residential College (1913) is home to the residential programme for the creative and performing arts, with its own theatre, studios and dining hall.";
export function risleyDining(c: Ctx): InteriorHandle {
  // photo-grounded (data/interiors/3003.json): dark oak panelling to about two-thirds height with portraits, white
  // plaster above, tall leaded windows above the panelling, dark timber roof, brass chandeliers, red-brown floor
  const s = setup(c, "3003:dining", "Risley Dining Hall", "gothic", "residence", { storeyH: 6.4, win: { w: 1.5, h: 2.5, sill: 3.75, spacing: 3.4 } }), { P, R, pl } = s, t = P.theme;
  Object.assign(t, { arch: "pointed", leaded: true });
  const D = pl.cell({ x0: -7.5, z0: -28, x1: 7.5, z1: 0 }, "hall", "dining", 6.4, { name: "Dining Hall", ext: "we", dado: { h: 3.6, mat: "grain", color: "#4e3220" }, wall: { mat: "concrete", color: "#efe8da" }, floor: { mat: "planks", color: "#6b3a2a" }, ceilFeature: "trusses" });
  pl.entry(D, -4.5, 1.6, 2.4); pl.closed(D, "s", 4.5, "Lounge"); pl.closed(D, "n", -5.2, "Servery"); pl.render();
  R.exit([4.5, 0, -0.9], "To the lounge", "lounge", 1.3);
  const F = frameFor(R, D);
  F.wall("back", 0, () => { fireplace(R, 2.8, 1.8, { mat: "limestone", color: "#d8cfb8" }, 1.4); painting(R, 0, 4.4, 1.3, 77, { kind: "landscape", aspect: 1.3 }); });
  // the serving line either side of the hearth (gluten- and nut-free kitchen: hot line, grill, deli, desserts),
  // trays and cutlery, drinks, a swipe stand at the door and the dish return by the lounge door
  markEatery(R, "dining", true);
  const RS: [string, "hot" | "grill" | "deli" | "dessert"][] = [["Hot Entrées", "hot"], ["Grill", "grill"]];
  RS.forEach(([nm, k], i) => F.put((i ? 1 : -1) * 4.7, -F.d + 1.31, 2.9, 2.62, 0, () => servery(R, 2.8, nm, k, { seed: 3 + i, body: "#4e3220", tile: "#e9e1cf", signY: 2.6 }), 0.0));
  for (const s2 of [-1, 1]) F.put(s2 * 4.2, -F.d + 2.95, 0.6, 0.6, Math.PI, () => R.b.at(0, 0, -0.3, 0, () => queue(R, 1)), 0.0);
  F.put(-F.w / 2 + 0.35, -F.d + 4.2, 1.4, 0.66, Math.PI / 2, () => trayStand(R), 0.1);
  F.put(F.w / 2 - 0.5, -F.d + 4.4, 2.4, 1.0, -Math.PI / 2, () => drinkIsland(R, 2.2, 5), 0.1);
  F.put(-1.9, -1.8, 1.1, 1.6, 0, () => swipeStand(R, "dining"), 0.15);
  F.put(F.w / 2 - 0.3, -5.6, 2.9, 0.62, -Math.PI / 2, () => R.b.at(0, 0, -0.31, 0, () => dishReturn(R, 2.4)), 0.2);
  for (const x of [-4.4, 0, 4.4]) F.put(x, -F.d * 0.5 + 0.6, 2.2, 15.5, 0, () => { table(R, 1.0, 14, 0.76, "#5a3a24"); for (const q of [-1, 1]) R.b.at(q * 0.75, 0, 0, -q * Math.PI / 2, () => { bench(R, 13.6, "#5a3a24", false); for (let i = 0; i < 20; i++) R.seat(-6.55 + i * 0.69, 0.46, 0, "bench"); }); }, 0.25);
  // portraits hung on the panelling along both long walls
  for (const wh of ["left", "right"] as const) for (const z of [-7, -14, -21]) F.wall(wh, z, () => painting(R, 0, 2.3, 0.9, 61 + z + wh.length, { kind: "portrait", aspect: 0.8, frame: "#3a2a1a" }));
  F.seal();
  for (let z = -4; z > -26; z -= 5.5) chandelier(R, 0, 6.4, z, 2.4, 3.2, 2);
  R.fact("Risley Hall", RISLEY_FACT);
  void P;
  return fin(s, [-4.5, 0, -2.0]);
}
export function risleyLounge(c: Ctx): InteriorHandle {
  const s = setup(c, "3003:lounge", "Risley Lounge", "tudor", "residence", { storeyH: 3.8 }), { P, R, pl } = s;
  const L = pl.cell({ x0: -7, z0: -11, x1: 7, z1: 0 }, "lobby", "lounge", 3.7, { name: "Lounge", ext: "sw", ceilFeature: "beams", floor: { mat: "planks", color: "#6b3a2a" }, dado: { h: 2.3, mat: "grain", color: "#4e3220" }, wall: { mat: "concrete", color: "#ece4d4" } });
  pl.entry(L, -3.5, 1.6, 2.3); pl.closed(L, "e", -3, "Dining Hall"); pl.closed(L, "n", 4, "Risley Theatre"); pl.render();
  R.exit([6, 0, -3], "To the dining hall", "dining", 1.3);
  furnish(R, P, L, "lounge"); signage(pl, L, { nameSide: "n", dirSide: "s" });
  put(R, L, "n", 4, () => plaque(R, ["Risley Theatre", ["performances & rehearsals", 0.6]], 1.6, 1.7, 0.3, { font: "serif", px: 36, ink: "#2a2118", bg: "#e6dcc0" }, "#8a6a3a"));
  pl.lights(L, "lantern", 2.2, 4.4);
  R.fact("Risley Hall", RISLEY_FACT);
  return fin(s, [-3.5, 0, -2.0]);
}
