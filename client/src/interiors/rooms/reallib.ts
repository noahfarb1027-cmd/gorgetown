/**
 * Real-life rebuilds (docs/INTERIORS.md), part two: Uris Library's Cocktail Lounge, Willard Straight Hall's Browsing
 * Library and Bailey Hall's auditorium. Registered in real.ts (REAL), which index.ts consults before the spec programme.
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import type { RGB } from "../kit/builder";
import { rect, put, door, win, wallRun, plaque, pendant, segL, boxL, rug, column, table, chair, sofa, bookcase, deskLamp, SKY_DAY, SKY_NIGHT, type Opening, type Surf, type Col } from "../kit/parts";
import { coffers, painting, lowTable, plant, tiers, stage, floorL } from "../kit/furniture";
import type { RealOpts } from "./real";

// ───────────────────────── Uris Library: the Cocktail Lounge ─────────────────────────
/**
 * The Cocktail Lounge (docs/INTERIORS.md §Uris Cocktail Lounge): Gunnar Birkerts' 1982 underground addition, a 24-hour
 * study lounge for about 200 that wraps around the base of the 1891 library, set into Libe Slope but facing out of it —
 * one continuous band of windows looking west down the slope toward Cayuga Lake. Refurnished 2018 (upholstered study
 * pods, grey-blue patterned carpet), renovated 2018-19 with the views kept the priority; curved white ceiling coves with
 * cove light and white globe pendants, one red-orange feature wall. The name is the students' nickname from 1982.
 */
export function cocktailLounge(c: Ctx, o: RealOpts): InteriorHandle {
  const R = new Room({ id: `2010:${o.id}`, title: "Cocktail Lounge", crumbs: ["CENTRAL CAMPUS", "URIS LIBRARY"], quality: c.quality, bg: "#0e1012", ambDay: [0.42, 0.43, 0.45], ambNight: [0.06, 0.06, 0.075], tess: 1.0, aoDist: 1.4 });
  const b = R.b, f = R.flat, CX = 0, CZ = 6, RI = 10.5, RO = 19, RM = 14.4, A0 = (200 * Math.PI) / 180, A1 = (340 * Math.PI) / 180, N = 28, HL = 2.75, HH = 3.45;
  const RF = RI * Math.cos(Math.PI / 18) - 0.08, P = (r: number, a: number): [number, number] => [CX + r * Math.cos(a), CZ + r * Math.sin(a)];
  const ang = (u: number) => A0 + (A1 - A0) * u;
  const carpet = "#5f6f80", wallC = "#e9e6df", feature = "#d2552e";
  // floor and the two ceiling rings (the low ring along the library's foundation wall, the high cove ring over the band of glass)
  b.color(carpet); b.grid(R.mat("carpet"), N, 4, (u, v) => { const [x, z] = P(RF + (RO - RF) * v, ang(u)); return [x, 0, z, 0, 1, 0]; });
  b.color("#f2f1ee"); b.grid(R.mat("flat"), N, 1, (u, v) => { const [x, z] = P(RF + (RM - RF) * v, ang(u)); return [x, HL, z, 0, -1, 0]; }, true);
  b.grid(R.mat("flat"), N, 2, (u, v) => { const [x, z] = P(RM + (RO - RM) * v, ang(u)); return [x, HH, z, 0, -1, 0]; }, true);
  R.space.patch(CX - RO - 1, CZ - RO - 1, CX + RO + 1, CZ, () => 0, (x, z) => { const r = Math.hypot(x - CX, z - CZ), a = Math.atan2(z - CZ, x - CX) + 2 * Math.PI; return r >= RI - 0.05 && r <= RO + 0.05 && a >= A0 - 0.01 && a <= A1 + 0.01; });
  const doorA = 1.5 * Math.PI, NI = 7;
  // the foundation wall (inner): seven straight runs, white, one red-orange feature wall; the door back up into Uris
  for (let i = 0; i < NI; i++) {
    const a = ang(i / NI), a2 = ang((i + 1) / NI), [ix, iz] = P(RI, a), [jx, jz] = P(RI, a2), len = Math.hypot(ix - jx, iz - jz), isDoor = i === 3;
    b.at(jx, 0, jz, Math.atan2(-(iz - jz) / len, (ix - jx) / len), () => {
      R.b.color(i === 5 ? feature : wallC); wallRunL(R, { mat: "concrete", color: i === 5 ? feature : wallC }, len, HL, isDoor ? [{ u: len / 2, w: 2.0, y1: 2.35 }] : []);
    });
    R.space.seg(jx, jz, ix, iz, 0.3);
  }
  for (let i = 0; i < N; i++) {
    const a = ang(i / N), a2 = ang((i + 1) / N), [ox, oz] = P(RO, a), [px, pz] = P(RO, a2), [mx, mz] = P(RM, a), [nx, nz] = P(RM, a2);
    // the cove: a fascia from the low ring up to the high ring, its lip lit
    b.color("#f2f1ee"); b.quad(R.flat, [mx, HL, mz], [nx, HL, nz], [nx, HH, nz], [mx, HH, mz]);
    b.occ = false; b.glow([1.9, 1.8, 1.6], [2.4, 2.2, 1.8]); b.quad(f, [nx, HL - 0.001, nz], [mx, HL - 0.001, mz], [mx + (mx - CX) * 0.012, HL - 0.001, mz + (mz - CZ) * 0.012], [nx + (nx - CX) * 0.012, HL - 0.001, nz + (nz - CZ) * 0.012]); b.glow(null); b.occ = true;
    // the window band (outer): a low concrete sill, glass to the cove, the view down Libe Slope to the lake
    b.color("#cfccc4"); b.quad(R.mat("concrete"), [ox, 0, oz], [px, 0, pz], [px, 0.45, pz], [ox, 0.45, oz]); b.quad(R.mat("concrete"), [ox, HH - 0.12, oz], [px, HH - 0.12, pz], [px, HH, pz], [ox, HH, oz]);
    const band = (y0: number, y1: number, day: RGB, night: RGB) => { b.glow(day, night); b.quad(f, [ox, y0, oz], [px, y0, pz], [px, y1, pz], [ox, y1, oz], undefined, 99); b.glow(null); };
    band(0.45, 1.15, [0.08, 0.15, 0.04], [0.01, 0.012, 0.015]); band(1.15, 1.34, [0.13, 0.17, 0.12], [0.012, 0.015, 0.02]); band(1.34, 1.5, [0.32, 0.45, 0.6], [0.02, 0.03, 0.06]); band(1.5, 1.72, [0.22, 0.3, 0.26], [0.015, 0.02, 0.03]); band(1.72, HH - 0.12, SKY_DAY, SKY_NIGHT);
    b.color("#3a3d40"); b.box(f, ox - 0.04, 0.45, oz - 0.04, ox + 0.04, HH - 0.12, oz + 0.04, "xXzZ");
    R.space.seg(ox + (ox - CX) * -0.004, oz + (oz - CZ) * -0.004, px + (px - CX) * -0.004, pz + (pz - CZ) * -0.004, 0.3);
    if (i % 4 === 1) { const [dx, dz] = [(ox + px) / 2, (oz + pz) / 2], l = Math.hypot(dx - CX, dz - CZ); R.daylight([dx, 1.9, dz], [-(dx - CX) / l, 0, -(dz - CZ) / l], Math.hypot(px - ox, pz - oz) * 4, 2.6, 0.9, true); }
  }
  // end walls (radial)
  for (const [a, s] of [[A0, 1], [A1, -1]] as [number, number][]) { const [ix, iz] = P(RI, a), [ox, oz] = P(RO, a), [mx, mz] = P(RM, a); b.color(wallC); const q = (p0: [number, number], p1: [number, number], y0: number, y1: number) => s > 0 ? b.quad(R.mat("concrete"), [p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]]) : b.quad(R.mat("concrete"), [p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]]); q([ix, iz], [mx, mz], 0, HL); q([mx, mz], [ox, oz], 0, HH); R.space.seg(ix, iz, ox, oz, 0.3); }
  // the door back up into the library: in the foundation wall, at the head of the lounge
  const [dx, dz] = P(RI, doorA);
  b.at(dx, 0, dz, Math.PI, () => { door(R, 2.0, 2.35, { color: "#3a3d40", frame: "#3a3d40", depth: 0.25 }); plaque(R, [["COCKTAIL LOUNGE", 1.2], "24-hour study · Uris Library"], 3.2, 2.0, 0.4, { font: "sans", bold: true, px: 40, ink: "#2b2d2f", bg: "#f2f1ee" }, null); });
  R.exit([dx, 0, dz - 0.9], o.back ? o.back.label : "Exit to Libe Slope", o.back ? o.back.to : "outside", 1.3);
  // furniture, set radially (local +z = outward, toward the view)
  const at = (r: number, a: number, fn: () => void) => { const [x, z] = P(r, a); b.at(x, 0, z, Math.atan2(Math.cos(a), Math.sin(a)), fn); };
  const pod = "#d9dcde", podDark = "#8a9096", wood = "#d9c9a8";
  // along the glass: pairs of high-backed pods facing the view, a low table between
  for (let k = 0; k < 12; k++) { const a = ang((k + 0.6) / 12.2); at(RO - 1.35, a, () => { for (const s of [-0.62, 0.62]) b.at(s, 0, 0, 0, () => { sofa(R, 0.95, k % 3 === 2 ? podDark : pod); b.color(k % 3 === 2 ? podDark : pod); b.box(f, -0.48, 0.9, -0.42, 0.48, 1.35, -0.2, "xXYzZ"); }); b.at(0, 0, 0.7, 0, () => lowTable(R, 0.5, 0.5, wood)); }); }
  // the middle of the band: group-study tables for four (reservable), each under a globe
  for (let k = 0; k < 9; k++) { const a = ang((k + 0.5) / 9); if (Math.abs(a - doorA) < 0.09) continue; at(RM + 0.7, a, () => { table(R, 1.8, 0.9, 0.74, wood); for (const s of [-1, 1]) for (const x of [-0.45, 0.45]) b.at(x, 0, s * 0.72, s > 0 ? Math.PI : 0, () => chair(R, "#3a3d40", "#5f6f80")); boxL(R, 0, 0, 1.9, 1.9, 0, 0.8); }); }
  // against the foundation wall: sofas facing out toward the window (clear of the door)
  for (let k = 0; k < 10; k++) { const a = ang((k + 0.5) / 10); if (Math.abs(a - doorA) < 0.2) continue; at(RI + 0.75, a, () => sofa(R, 1.9, k % 2 ? "#6e7f8f" : podDark)); }
  // light: white globe pendants in the high ring
  for (let k = 0; k < 10; k++) { const [x, z] = P(RM + 2.5, ang((k + 0.5) / 10)); pendant(R, x, HH, z, 0.7, "globe", 1.6, 7, "#fff6e8", "#e9e6df"); }
  for (const u of [0.02, 0.98]) { const [x, z] = P(RI + 1.0, ang(u)); b.at(x, 0, z, 0, () => plant(R, 1.3, Math.round(u * 9))); }
  R.fact("The Cocktail Lounge", "Gunnar Birkerts' 1982 addition to Uris Library: a 24-hour study lounge wrapped around the base of the 1891 building, dug into Libe Slope but facing out of it, with one continuous band of windows looking west toward Cayuga Lake. Students named it the 'Cocktail Lounge' almost as soon as it opened; it was refurnished in 2018 and renovated in 2018-19 with the view kept the priority.");
  return R.finish({ pos: [dx, 0, dz - 1.0], ry: 0 });
}

function wallRunL(R: Room, s: Surf, len: number, h: number, ops: Opening[]) { wallRun(R, s, len, 0, h, ops, { reveal: 0.25, collide: false }); }

// ───────────────────────── Willard Straight Hall: the Browsing Library ─────────────────────────
/**
 * The Browsing Library (404) (docs/INTERIORS.md §Browsing Library): the Straight's leisure-reading room, dark coffered
 * timber ceiling, quartersawn-oak panelling and shelving all round, a central reading table, deep lounge chairs; a scale
 * model of a sailing ship on top of each bookcase, and a set of Willard Straight's own illustrations for "Some Men of
 * East Asia" (shown as framed ink landscapes, never figures).
 */
export function browsingLibrary(c: Ctx, o: RealOpts): InteriorHandle {
  const R = new Room({ id: `2020:${o.id}`, title: "Browsing Library", crumbs: ["CENTRAL CAMPUS", "WILLARD STRAIGHT HALL"], quality: c.quality, bg: "#0c0907", ambDay: [0.32, 0.3, 0.27], ambNight: [0.045, 0.045, 0.055], tess: 0.8, aoDist: 1.4, bounce: 0.35 });
  const b = R.b, f = R.flat, W = 7.5, D = 10, H = 4.6, S = { x0: -W, z0: -D, x1: W, z1: 0 }, oak = "#4f3420", oakL = "#6e4a2c";
  const nW: Opening[] = [-4.2, 0, 4.2].map((u) => ({ u, w: 1.5, y0: 1.0, y1: 3.6 }));
  rect(R, { ...S, h: H, wall: { mat: "grain", color: oak }, floor: { mat: "planks", color: "#6a4a2e" }, ceil: { mat: "grain", color: "#3a2616" }, n: nW, s: [{ u: -5, w: 1.6, y1: 2.5 }], reveal: 0.5 });
  for (const op of nW) put(R, S, "n", op.u, () => win(R, 1.5, 2.6, 1.0, { leaded: true, arch: 0.55, wall: { mat: "grain", color: oak }, depth: 0.5, frame: "#6e6656", nx: 2, k: 0.75 }));
  coffers(R, -W, -D, W, 0, H, 1.25, 0.28, { mat: "grain", color: "#2e1e12" });
  put(R, S, "s", -5, () => door(R, 1.6, 2.5, { exit: true, color: oak, frame: "#3a2616", depth: 0.3 }));
  R.exit([-5, 0, -0.9], o.back ? o.back.label : "Exit to Ho Plaza", o.back ? o.back.to : "outside", 1.2);
  // bookcases all round (between the windows on the north wall), each with a ship model on top
  const ship = (seed: number) => { b.occ = false; b.color("#5a3a22"); b.box(f, -0.36, 2.66, -0.06, 0.36, 2.76, 0.06); b.color("#2a1d14"); b.box(f, -0.25, 2.62, -0.04, 0.25, 2.66, 0.04); b.color("#3a2616"); for (const x of [-0.18, 0.02, 0.2]) b.box(f, x - 0.008, 2.76, -0.008, x + 0.008, 3.2 - Math.abs(x) * 0.6, 0.008, "xXzZ"); b.color("#efe6d0"); for (const x of [-0.18, 0.02, 0.2]) for (const y of [2.84, 2.98]) b.quad(R.mat("flatDS"), [x - 0.09, y, 0.01], [x + 0.09, y, 0.01], [x + 0.08, y + 0.11, 0.01], [x - 0.08, y + 0.11, 0.01]); b.occ = true; void seed; };
  const cases: [string, number][] = [["n", -6.4], ["n", -2.1], ["n", 2.1], ["n", 6.4], ["e", -1.4], ["e", -3.8], ["e", -6.2], ["e", -8.6], ["w", -1.4], ["w", -3.8], ["w", -6.2], ["w", -8.6], ["s", 1.0], ["s", 3.4], ["s", 5.8]];
  cases.forEach(([sd, u], i) => put(R, S, sd, u, () => { bookcase(R, sd === "n" ? 1.6 : 2.2, 2.6, 0.34, oakL); b.at(0, 0, 0.17, 0, () => ship(i)); }));
  // Straight's illustrations, framed, on the panelling above the south bookcases
  for (const [x, k] of [[2.2, 1], [4.6, 2]] as [number, number][]) put(R, S, "s", x, () => painting(R, 0, 3.55, 0.55, 2020 + k, { kind: "landscape", aspect: 1.4, frame: "#2a1d14", mat: true }));
  // the central reading table with lamps, lounge chairs round the room, a rug
  rug(R, -4.6, -8.2, 4.6, -1.8, "#6a2a22", "#3a2616");
  b.at(0, 0, -5.0, 0, () => { table(R, 4.6, 1.3, 0.76, oakL); for (const x of [-1.6, 0, 1.6]) for (const s of [-1, 1]) b.at(x, 0, s * 0.95, s > 0 ? Math.PI : 0, () => chair(R, oak, "#6a2a22")); deskLamp(R, -1.1, 0.76, 0, 0.45, "#2f6a48"); deskLamp(R, 1.1, 0.76, 0, 0.45, "#2f6a48"); boxL(R, 0, 0, 4.7, 2.3, 0, 0.8); });
  for (const [x, z, ry] of [[-5.9, -3.2, Math.PI / 2], [-5.9, -6.8, Math.PI / 2], [5.9, -3.2, -Math.PI / 2], [5.9, -6.8, -Math.PI / 2], [-1.6, -8.6, 0], [1.6, -8.6, 0]] as [number, number, number][]) b.at(x, 0, z, ry, () => { sofa(R, 0.95, "#5a2a1c"); });
  for (const z of [-5.0]) for (const x of [-5.9, 5.9]) b.at(x, 0, z, 0, () => lowTable(R, 0.55, 0.55, oakL, 0.5));
  // light: iron lanterns hanging from the coffers, a reading lamp glow
  for (const [x, z] of [[-3.5, -3], [3.5, -3], [-3.5, -7], [3.5, -7]] as [number, number][]) pendant(R, x, H - 0.28, z, 1.0, "lantern", 1.3, 6, "#ffd9a0", "#231f1b");
  put(R, S, "w", -0.4, () => plaque(R, [["Browsing Library", 1.2], "Room 404 · Willard Straight Hall"], 0, 3.25, 0.4, { px: 40, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }));
  R.fact("The Browsing Library", "Room 404 of Willard Straight Hall (1925): a leisure-reading room — newspapers, magazines and books to browse rather than study. A scale model of a sailing ship stands on top of each bookcase, and the room keeps a set of the illustrations Willard Straight drew for 'Some Men of East Asia'.");
  return R.finish({ pos: [-5, 0, -1.4], ry: -0.5 });
}

// ───────────────────────── Bailey Hall: the auditorium ─────────────────────────
/**
 * Bailey Hall's auditorium (docs/INTERIORS.md §Bailey Hall): Green & Wicks, 1912, restored 2006 (Mitchell/Giurgola):
 * about 1,324 seats on a raked main floor and a U-shaped horseshoe balcony on slender columns, all under the
 * rotunda roof — a pale thistle-blue ceiling with a ring of light at its crown; the stage with its acoustic shell at the
 * far end. Entered at the back of the main floor.
 */
export function baileyAuditorium(c: Ctx, o: RealOpts): InteriorHandle {
  const R = new Room({ id: `1024:${o.id}`, title: "Bailey Hall Auditorium", crumbs: ["AG QUAD", "BAILEY HALL"], quality: c.quality, bg: "#0d0d0f", ambDay: [0.36, 0.36, 0.38], ambNight: [0.06, 0.06, 0.075], tess: 1.6, aoDist: 2.2, crowd: "seated" });
  const b = R.b, f = R.flat, W = 17, D = 33, PIT = -2.7, H = 14.5, S = { x0: -W, z0: -D, x1: W, z1: 0, y: PIT }, BY = 5.4;
  const plaster: Surf = { mat: "concrete", color: "#ebe5d8" }, seatC = "#1f2b26", silver = "#b9bcbe";
  rect(R, { ...S, h: H - PIT, wall: plaster, dado: { h: 1.6, mat: "grain", color: "#6e4a2c" }, floor: { mat: "planks", color: "#7a5634" }, ceil: null });
  // the dome: shallow, thistle-blue, ribbed, a ring of light at the crown (oculus)
  const DR = 16.5, DC = -D / 2, DH = 3.2;
  const dome = (x: number, z: number) => { const r = Math.hypot(x, z - DC); return r < DR ? H + DH * Math.cos((Math.PI / 2) * (r / DR)) : H; };
  b.color("#b4bcdc"); b.grid(R.mat("flat"), 34, 36, (u, v) => { const x = -W + 2 * W * u, z = -D * v; return [x, dome(x, z), z, 0, -1, 0]; }, true);
  b.color("#e6e2d6"); for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; for (let j = 0; j < 5; j++) { const v0 = j / 5, v1 = (j + 1) / 5, p = (v: number) => { const x = DR * (1 - v * 0.86) * Math.cos(a), z = DC + DR * (1 - v * 0.86) * Math.sin(a); return [x, dome(x, z) - 0.1, z] as [number, number, number]; }; b.beam(f, p(v0), p(v1), 0.22, 0.14, [0, 1, 0], "xXy"); } }
  b.occ = false; b.glow([2.6, 2.4, 2.0], [2.8, 2.5, 2.0]); b.grid(f, 32, 1, (u, v) => { const a = u * Math.PI * 2, r = DR * 0.14 + 0.55 * (1 - v); const x = r * Math.cos(a), z = DC + r * Math.sin(a); return [x, dome(x, z) - 0.06, z, 0, -1, 0]; }, true); b.glow(null); b.occ = true;
  R.lamp([0, H + DH - 1.5, DC], "#fff3dc", 5.5, 30, { day: 0.5, shadow: false });
  // stage + acoustic shell at the north end
  const ROWS = 15, RISE = 0.18, ZB = -3.5, ZF = ZB - ROWS * 1.15, SZ = ZF - 2.2;
  b.at(0, PIT, SZ, 0, () => stage(R, 21, SZ + D, 1.1, { mat: "planks", color: "#a87a4a" }));
  b.color("#c8a878"); for (let i = 0; i < 7; i++) { const x = -9 + i * 3, ry = (i - 3) * 0.1; b.at(x, PIT + 1.1, -D + 1.4 + Math.abs(i - 3) * 0.6, ry, () => { b.box(R.mat("grain"), -1.45, 0, -0.1, 1.45, 7.5, 0.05, "xXyYZ"); }); }
  b.color("#c8a878"); b.box(R.mat("grain"), -10.5, PIT + 8.6, -D, 10.5, PIT + 8.75, -D + 6, "yY");
  for (const x of [-6, -2, 2, 6]) R.lamp([x, PIT + 7.5, SZ - 3], "#fff0d8", 1.8, 12, { day: 0.4, shadow: false });
  // the raked main floor: three blocks of dark green-black seats, rising toward the back
  b.at(0, 0, ZF, 0, () => tiers(R, 25, ROWS, { depth: 1.15, rise: RISE, y0: PIT, seat: seatC, riser: { mat: "carpet", color: "#5a3a36" }, aisles: [[-6.6, -5.4], [5.4, 6.6]] }));
  // back of the main floor (entry level, y 0) under the balcony; side aisles ramp down to the pit
  b.color("#5a3a36"); b.box(R.mat("carpet"), -W, PIT, ZB, W, 0, 0, "Yz"); R.space.floor(-W, ZB, W, 0, 0); boxL(R, 0, (ZB + 0) / 2, 2 * W, -ZB, PIT - 1, -0.6);
  for (const s of [-1, 1]) { const xc = s * 14.8; R.space.ramp(xc, ZF, PIT, xc, ZB, 0, 2.2); b.color("#5a3a36"); b.quad(R.mat("carpet"), [xc - 2.2, PIT, ZF], [xc - 2.2, 0, ZB], [xc + 2.2, 0, ZB], [xc + 2.2, PIT, ZF]); }
  // the horseshoe balcony: across the back and down both sides, on slender silver columns, with its own tiers
  const bal = (x0: number, z0: number, x1: number, z1: number) => { b.color("#ebe5d8"); b.box(R.mat("concrete"), x0, BY - 0.5, z0, x1, BY, z1, "xXyzZ"); };
  bal(-W, -11, W, 0); bal(-W, SZ + 3, -W + 4.2, -11); bal(W - 4.2, SZ + 3, W, -11);
  const front = (xa: number, za: number, xb: number, zb: number) => { const len = Math.hypot(xb - xa, zb - za); b.at(xa, 0, za, -Math.atan2(zb - za, xb - xa), () => { b.color("#ddd6c6"); b.box(R.flat, 0, BY - 0.5, -0.06, len, BY + 0.8, 0.06, "yYzZ"); b.color("#b89a5a"); b.box(R.flat, 0, BY + 0.1, 0.06, len, BY + 0.18, 0.07, "Z"); }); };
  front(-W + 4.2, -11, W - 4.2, -11); front(-W + 4.2, SZ + 3, -W + 4.2, -11); front(W - 4.2, -11, W - 4.2, SZ + 3);
  for (const x of [-12.8, -6.4, 0, 6.4]) column(R, x + 3.2, -11, 0.14, BY - 0.5, { mat: "flat", color: silver }, 10);
  for (const z of [-14.2, -18.2]) for (const s of [-1, 1]) column(R, s * (W - 4.2), z, 0.14, BY - 0.5, { mat: "flat", color: silver }, 10);
  b.at(0, 0, -10.6, 0, () => tiers(R, 25, 5, { depth: 0.95, rise: 0.38, y0: BY, seat: seatC, riser: { mat: "carpet", color: "#5a3a36" }, aisles: [[-0.6, 0.6]] }));
  for (const s of [-1, 1]) b.at(s * (W - 4.2), 0, -15.4, s > 0 ? Math.PI / 2 : -Math.PI / 2, () => tiers(R, 8.4, 3, { depth: 1.0, rise: 0.38, y0: BY, seat: seatC, riser: { mat: "carpet", color: "#5a3a36" }, aisles: [[-0.6, 0.6]] }));
  // tall windows above the balcony on both sides (the rotunda drum)
  for (const s of [-1, 1]) for (const z of [-24, -18.5, -13]) b.at(s * (W - 0.02), 0, z, s > 0 ? -Math.PI / 2 : Math.PI / 2, () => { b.glow([1.2, 1.35, 1.6], [0.03, 0.04, 0.08]); b.box(f, -1.0, BY + 2.4, 0.0, 1.0, BY + 6.6, 0.02, "Z"); b.glow(null); b.color("#ddd6c6"); b.box(f, -1.12, BY + 2.3, 0.0, 1.12, BY + 2.4, 0.12, "yYZ"); });
  // entry: doors at the back of the hall (from the lobby)
  put(R, { ...S, y: 0 }, "s", 0, () => door(R, 2.4, 2.5, { exit: true, color: "#5a3a22", frame: "#3a2616", depth: 0.3, double: true }));
  R.exit([0, 0, -0.9], o.back ? o.back.label : "Exit to the Ag Quad", o.back ? o.back.to : "outside", 1.4);
  put(R, { ...S, y: 0 }, "s", -5, () => plaque(R, [["BAILEY HALL", 1.3], "1912 · about 1,300 seats"], 0, 2.0, 0.5, { px: 44, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }));
  for (const z of [-2.5, -7.5]) for (const x of [-10, 10]) pendant(R, x, BY - 0.5, z, 0.3, "disc", 1.4, 7, "#fff0d8", "#b9bcbe");
  void floorL; void segL; void (null as unknown as Col);
  R.fact("Bailey Hall", "Cornell's largest auditorium, built in 1912 to designs by Green & Wicks and restored in 2006: about 1,324 seats on a raked floor and a horseshoe balcony under the rotunda roof. Concerts, convocations and the biggest lectures on campus are held here.");
  return R.finish({ pos: [0, 0, -1.8], ry: 0 });
}
