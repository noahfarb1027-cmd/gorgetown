/**
 * Signature rooms: the one defining feature a real room is known for, which the generic spec path (cell + vocabulary)
 * cannot express. Each signature can fix the room's real size (bypassing the footprint/area clamps), reconfigure the
 * cell before it renders (ceilings, windows), drop vocabulary phrases it models itself, replace the furnishing
 * programme and add its own geometry + colliders.
 *   gates   — Gates Hall atrium: 16.5 m skylit void, orange fritted glass on N + E, open steel stairs criss-crossing it
 *   crit    — Milstein crit room, UNDER "the bump": a two-storey concrete review space whose ceiling is the dome's
 *             underside (a concrete cap rising out of a flat plate, punched with a grid of round lights), pin-up walls
 *   bump    — Milstein auditorium, ON "the bump": the dome's top surface rising into the plaza level, fixed seats
 *             terraced on its slope, movable rows on the flat floor in front of the screen
 *   gould   — Gould Reading Room: 55 × 14.6 × 15.2 m, pointed rib vaults springing from wall shafts, tall lancet windows
 *   muiho   — Mui Ho Fine Arts Library: steel book mezzanines hung from the roof on rods, the lowest 1.2 m off the slab
 *   bailey  — Bailey Hall: U-shaped (horseshoe) balcony on silver columns, thistle-blue ceiling under a rotunda saucer
 *   neylan, gamelan, lincoln — Lincoln Hall's rehearsal hall, gamelan room and atrium (music.ts)
 *   field   — Meinig Fieldhouse: a column-free synthetic-turf field (mown stripes, white markings, goals at both ends)
 *             under long-span steel trusses, low side stands, a scoreboard, the glazed team-room mezzanine overlooking it
 */
import type { Room } from "../kit/room";
import { table, chair, sofa, railing, stair, bookcase, board, rug, boxL, segL, deskLamp, plaque, type Col } from "../kit/parts";
import { lowTable, plant, circL, stacks, stool, floorL, screen } from "../kit/furniture";
import * as THREE from "three";
import type { Cell } from "./plan";
import type { VX } from "./vocab";
import type { SpecRoom } from "./specdata";
import { ribVault, archH } from "./shells";
import { RILEY, DICKSON, SAVAGE, OLIN } from "./entrysig";
import { NEYLAN, GAMELAN, LINCOLN } from "./music";

export interface Sig {
  id: string;
  size?: [number, number, number];
  /** Vocabulary phrases this signature models itself (not built by the vocabulary, not logged as misses). */
  skip?: RegExp;
  /** Replace the furnishing programme. */
  noProg?: boolean;
  /** Before render: configure the cell (ceiling, windows, keep-clear zones). */
  prep?: (c: Cell, flags: Set<string>, R: Room) => void;
  /** After furnishing: the signature geometry. */
  build: (x: VX) => void;
  spawn?: (c: Cell) => [number, number, number];
  /** True: the signature lights the room itself. */
  lights?: boolean;
}

export function signatureOf(fac: string, r: SpecRoom): Sig | null {
  const n = `${r.name} ${r.kind}`.toLowerCase();
  if (fac === "2044" && /atrium/.test(n)) return GATES;
  if (fac === "3802" && /crit/.test(n)) return CRIT;
  if (fac === "3802" && /auditorium|bump/.test(n)) return BUMP;
  if (fac === "2021" && /gould|reading/.test(n)) return GOULD;
  if (fac === "2017" && /mui ho|fine arts library/.test(n)) return MUIHO;
  if (fac === "1024" && /auditorium/.test(n)) return BAILEY;
  if (fac === "1062" && /^lobby/.test(n)) return RILEY;
  if (fac === "3018" && /^corridor/.test(n)) return DICKSON;
  if (fac === "2032" && /^corridor/.test(n)) return SAVAGE;
  if (fac === "2024" && /^lobby/.test(n)) return OLIN;
  if (fac === "2008" && /neylan|rehearsal hall/.test(n)) return NEYLAN;
  if (fac === "2008" && /gamelan/.test(n)) return GAMELAN;
  if (fac === "2008" && /^atrium/.test(n)) return LINCOLN;
  if (fac === "2631G" && /turf/.test(n)) return FIELD;
  return null;
}

const GLASS_DAY: [number, number, number] = [1.5, 1.68, 1.95], GLASS_NIGHT: [number, number, number] = [0.035, 0.05, 0.1];
const ORANGE = "#d8561a"; // deeper than the brand orange so the frit still reads orange after ACES tone mapping

/** Open steel stair (decor: no colliders, no floors), from local (0,0,0) rising `rise` over `run` toward −z. */
function openStair(R: Room, w: number, rise: number, run: number, steel: Col, tread: Col) {
  const b = R.b, n = Math.max(6, Math.round(rise / 0.18)), sh = rise / n, sd = run / n;
  b.color(tread); for (let i = 0; i < n; i++) b.box(R.flat, -w / 2, (i + 1) * sh - 0.05, -(i + 1) * sd, w / 2, (i + 1) * sh, -i * sd, "yYzZ");
  b.color(steel); for (const s of [-1, 1]) { b.beam(R.flat, [s * w / 2, -0.15, 0.05], [s * w / 2, rise - 0.15, -run], 0.05, 0.3); b.beam(R.flat, [s * w / 2, 0.9, 0], [s * w / 2, rise + 0.9, -run], 0.04, 0.04); }
  b.occ = false; b.color("#dfe8ea"); for (const s of [-1, 1]) b.quad(R.mat("glass"), [s * w / 2, 0.05, 0], [s * w / 2, rise + 0.05, -run], [s * w / 2, rise + 0.88, -run], [s * w / 2, 0.88, 0]); b.occ = true;
}

// ───────────────────────── Gates Hall atrium ─────────────────────────
const GATES: Sig = {
  id: "gates", size: [20, 13, 16.5], noProg: true, lights: true,
  skip: /tier|galler|balcon|criss|open stair|fritted|frit|skylight|lounges overlooking|cross-atrium/,
  prep(c) { c.ceil = null; c.ceilFeature = "plain"; c.ext = ""; c.wall = { mat: "flat", color: "#f2f2f2" }; c.floor = { mat: "tileBig", color: "#d6d4cf" }; c.dado = null; },
  build(x) {
    const { R, F, c } = x, b = R.b, W = F.w, D = F.d, H = x.h, st = 4.1, gw = 2.6, steel = "#8a8f93";
    F.run(() => {
      // N (back) wall: full-height glass with orange frit; E (right) wall: frit above the ground floor
      const frit = (x0: number, x1: number, y0: number, y1: number, place: (u: number, v: number) => [number, number, number]) => {
        b.glow([1.1, 0.38, 0.08], [0.12, 0.06, 0.03], true); b.color(ORANGE); // coloured glass: keep its hue (no lamp colour-temperature shift)
        b.quad(R.flat, place(x0, y0), place(x1, y0), place(x1, y1), place(x0, y1), undefined, 99); b.glow(null);
        b.occ = false; b.glow([1.5, 0.85, 0.4], [0.09, 0.05, 0.03]); for (let y = y0 + 0.6; y < y1 - 0.1; y += 1.2) { const p = place(x0, y), q = place(x1, y), r2 = place(x1, y + 0.05), s2 = place(x0, y + 0.05); b.quad(R.mat("decal"), p, q, r2, s2, undefined, 99); } b.glow(null); b.occ = true;
        b.color("#5a5f63"); for (let u = x0; u <= x1 + 0.01; u += (x1 - x0) / Math.max(1, Math.round((x1 - x0) / 1.6))) { const p = place(u, y0), q = place(u, y1); b.box(R.flat, Math.min(p[0], q[0]) - 0.04, y0, Math.min(p[2], q[2]) - 0.04, Math.max(p[0], q[0]) + 0.04, y1, Math.max(p[2], q[2]) + 0.04, "xXzZ"); }
      };
      frit(-W / 2, W / 2, 0.3, H - 0.3, (u, v) => [u, v, -D + 0.03]);
      frit(-D + 0.2, -0.4, st + 0.3, H - 0.3, (u, v) => [W / 2 - 0.03, v, u]);
      R.daylight([0, H * 0.5, -D + 0.1], [0, 0, 1], W, H * 0.8, 0.5, false); R.daylight([W / 2 - 0.1, H * 0.6, -D / 2], [-1, 0, 0], D, H * 0.6, 0.4, false);
      const z1 = -D * 0.42;
      // W (left) side: stacked lounge balconies with glass rails and glass-walled conference rooms behind
      for (let k = 1; k < 4; k++) { const y = k * st;
        b.color("#f2f2f2"); b.box(R.mat("concrete"), -W / 2, y - 0.35, -D, -W / 2 + gw, y, -0.2, "yXzZ"); b.color("#9a8a78"); b.box(R.mat("planks"), -W / 2, y, -D, -W / 2 + gw, y + 0.01, -0.2, "Y");
        for (const [za, zb] of (k === 1 ? [[-D, z1 - 0.85], [z1 + 0.85, -0.2]] : [[-D, -0.2]])) { b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), -W / 2 + gw - 0.02, y, za, -W / 2 + gw + 0.02, y + 1.05, zb, "xX"); b.occ = true; b.color(steel); b.box(R.flat, -W / 2 + gw - 0.03, y + 1.03, za, -W / 2 + gw + 0.03, y + 1.08, zb); }
        b.glow([1.0, 1.0, 0.95], [1.4, 1.3, 1.1]); b.box(R.flat, -W / 2 + 0.02, y + 0.2, -D + 0.6, -W / 2 + 0.03, y + 2.9, -D * 0.45, "X"); b.glow(null);
        b.color("#3a3d40"); for (let z = -D + 0.6; z <= -D * 0.45 + 0.01; z += 1.5) b.box(R.flat, -W / 2 + 0.03, y + 0.2, z - 0.03, -W / 2 + 0.06, y + 2.9, z + 0.03, "X");
        for (let z = -2.0; z > -D + 1.5; z -= 3.4) b.at(-W / 2 + 1.1, y, z, Math.PI / 2, () => { b.color(k % 2 ? "#3a3d40" : ORANGE); b.box(R.flat, -0.8, 0.1, -0.35, 0.8, 0.45, 0.35, "xXYzZ"); b.box(R.flat, -0.8, 0.45, -0.35, 0.8, 0.85, -0.2, "xXYzZ"); if (k === 1) boxL(R, 0, 0, 1.6, 0.7, 0, 0.85); });
      }
      // E side landings the flights arrive on (decor: above head height)
      for (let k = 1; k < 4; k++) { const y = k * st; b.color("#f2f2f2"); b.box(R.mat("concrete"), W / 2 - 2.2, y - 0.3, -D * 0.62, W / 2, y, -D * 0.28, "yYxzZ"); b.color(steel); b.at(W / 2 - 2.2, 0, -D * 0.28, Math.PI / 2, () => railing(R, 0, D * 0.34, y, { color: steel, collide: false })); }
      // criss-crossing open steel stairs: ground → W balcony (walkable), then alternating across the void
      const run1 = st * 1.62;
      for (let k = 1; k < 4; k++) {
        const y = k * st, fromW = k % 2 === 1, xa = fromW ? -W / 2 + gw + 0.5 : W / 2 - 2.2, xb = fromW ? W / 2 - 2.2 : -W / 2 + gw, za = fromW ? -D * 0.75 : -D * 0.35, zb = fromW ? -D * 0.4 : -D * 0.7;
        if (y + st > H - 0.6) break;
        const dx = xb - xa, dz = zb - za, len = Math.hypot(dx, dz), ry = Math.atan2(-dx, -dz);
        b.at(xa, y, za, ry, () => openStair(R, 1.4, st, len, steel, "#f2f2f2"));
      }
      // ground flight (walkable): rises toward −x onto the first W balcony
      const sx0 = -W / 2 + gw + run1;
      b.at(sx0, 0, z1, Math.PI / 2, () => stair(R, 1.6, st, run1, { color: "#e9e9e6", rail: steel, sides: "lr", closed: false }));
      F.placed.push(F.foot(sx0 - run1 / 2, z1, run1 + 1.2, 2.2));
      // the first balcony is walkable: floor + glass rail collider (open where the flight lands)
      R.space.floor(...(() => { const a = F.wxz(-W / 2, -D), q = F.wxz(-W / 2 + gw, -0.2); return [a[0], a[1], q[0], q[1]] as [number, number, number, number]; })(), c.y + st);
      segL(R, -W / 2 + gw, -D, -W / 2 + gw, z1 - 0.85, 0.1, st - 0.3, st + 1.1); segL(R, -W / 2 + gw, z1 + 0.85, -W / 2 + gw, -0.2, 0.1, st - 0.3, st + 1.1);
      segL(R, -W / 2, -0.25, -W / 2 + gw, -0.25, 0.1, st - 0.3, st + 2.5);
      // skylight
      b.glow(GLASS_DAY, GLASS_NIGHT); b.box(R.flat, -W / 2, H - 0.01, -D, W / 2, H, 0, "y"); b.glow(null);
      b.color("#e9e9e6"); for (let i = 0; i <= 6; i++) b.box(R.flat, -W / 2 + (i * W) / 6 - 0.06, H - 0.7, -D, -W / 2 + (i * W) / 6 + 0.06, H, 0, "yxX"); for (let j = 0; j <= 3; j++) b.box(R.flat, -W / 2, H - 0.5, -D + (j * D) / 3 - 0.05, W / 2, H, -D + (j * D) / 3 + 0.05, "yzZ");
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) R.daylight([-W / 4 + (i * W) / 2, H - 0.2, -D / 4 - (j * D) / 2], [0, -1, 0], W / 2, D / 2, 0.55, false);
    });
    // ground floor: lounge groups + work tables under the balconies
    for (const [px, pz] of [[W * 0.3, -D * 0.3], [W * 0.18, -D * 0.74]] as [number, number][]) { F.put(px, pz - 1.1, 2.4, 0.9, 0, () => sofa(R, 2.2, "#3a3d40"), 0.3); F.put(px, pz, 1.2, 0.6, 0, () => lowTable(R, 1.1, 0.55, "#f2f2f2"), 0.3); F.put(px, pz + 1.1, 2.4, 0.9, Math.PI, () => sofa(R, 2.2, ORANGE), 0.3); }
    for (const z of [-D * 0.2, -D * 0.75]) F.put(-W / 2 + 1.2, z, 1.6, 2.6, 0, () => { table(R, 1.0, 2.4, 0.75, "#f2f2f2"); for (const q of [-0.8, 0, 0.8]) R.b.at(0.75, 0, q, -Math.PI / 2, () => chair(R, "#3a3d40", "#3a3d40")); }, 0.3);
    F.put(W / 2 - 0.8, -D + 0.8, 0.9, 0.9, 0, () => plant(R, 2.4, x.seed), 0.1);
    F.seal();
    for (let i = 0; i < 3; i++) R.lamp([(i - 1) * W * 0.3, x.c.y + st - 0.5, -D * 0.5], "#fff4e6", 2.2, 12, { size: 1 });
  },
  spawn: () => [-0.5, 0, -1.2],
};

// ───────────────────────── Milstein: the bump (auditorium, plaza level) + the crit room beneath it ─────────────────────────
// The bump is one poured-concrete dome: its top surface rises out of the plaza-level floor and carries the auditorium's
// tiered seats; its underside is the ceiling of the two-storey crit room below (Architectural Record; Domus).
const BUMP: Sig = {
  id: "bump", size: [20, 20, 7], noProg: true,
  skip: /dome|bump|tiered seats|movable seats|bridge|circular two-storey|\bstage\b/,
  // the generic theatre path sinks the floor for a rake; the bump *is* the rake, so the floor stays at plaza level (glass sides)
  prep(c, flags) { c.h += c.y; c.y = 0; c.ext = "we"; flags.delete("dome"); c.ceil = { mat: "concrete", color: "#c9c6bf" }; c.ceilFeature = "plain"; c.floor = { mat: "concrete", color: "#b5b1a8" }; c.wall = { mat: "concrete", color: "#cfccc4" }; c.dado = null; },
  build(x) {
    const { R, F } = x, b = R.b, rb = Math.min(F.w, F.d) * 0.28, cz = -F.d * 0.36, rings = 6, rise = 0.42, top = 1.6, tread = (rb - top) / rings;
    // terraced concrete dome: each ring a 0.42 m step (a seat), flat crown
    const prof: [number, number][] = [], chf = 0.16;
    for (let k = 0; k < rings; k++) { const r0 = rb - k * tread; prof.push([r0, k * rise], [r0 - chf, (k + 1) * rise]); }
    prof.push([top, rings * rise], [0.02, rings * rise]);
    F.run(() => {
      b.color("#b7b3aa"); b.at(0, 0, cz, 0, () => b.lathe(R.mat("concrete"), prof, 56, false));
      // fixed seat cushions on the slope facing the screen (−z half)
      for (let k = 1; k < rings; k++) { const r0 = rb - k * tread + 0.1, r1 = rb - (k - 1) * tread - 0.25; b.color(k % 2 ? "#1c1c1c" : "#2f3336"); b.grid(R.flat, 12, 1, (u, v) => { const a = Math.PI * (1.15 + 0.7 * u), r = r0 + (r1 - r0) * v; return [Math.cos(a) * r, k * rise + 0.04, cz + Math.sin(a) * r, 0, 1, 0]; }); }
    });
    const [wx, wz] = F.wxz(0, cz), base = x.c.y;
    R.space.patch(wx - rb, wz - rb, wx + rb, wz + rb, (px, pz) => { const r = Math.hypot(px - wx, pz - wz); if (r <= top) return base + rings * rise; const q = Math.max(0, rb - r), k = Math.min(rings - 1, Math.floor(q / tread)), dr = q - k * tread; return base + k * rise + Math.min(1, dr / chf) * rise; }, (px, pz) => Math.hypot(px - wx, pz - wz) < rb);
    x.F.placed.push(F.foot(0, cz, rb * 2 + 0.6, rb * 2 + 0.6));
    // projection screen on the back wall; movable black chairs in arcs on the flat floor between it and the bump
    if (F.wallFree("back", 0, 3.2, 4.5)) F.wall("back", 0, () => screen(R, 6, 3.2, 1.2));
    // (rows on circles centred at the screen, each chair turned to face it)
    const zc = -F.d + 0.3, zf = cz - rb - 0.8;
    for (let rr = 2.6; zc + rr <= zf; rr += 0.95) { const n = Math.floor((rr * 1.7) / 0.62) + 1; for (let i = 0; i < n; i++) { const a = (i / (n - 1) - 0.5) * 1.7, px = Math.sin(a) * rr, pz = zc + Math.cos(a) * rr; if (Math.abs(px) < F.w / 2 - 0.7) F.put(px, pz, 0.5, 0.5, a + Math.PI, () => chair(R, "#1c1c1c", "#1c1c1c"), 0.04); } }
    F.seal();
    F.run(() => { b.occ = false; b.glow([2.0, 2.0, 1.9], [2.3, 2.2, 2.0]); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) b.at(-F.w * 0.36 + i * F.w * 0.24, x.h - 0.02, -F.d * 0.14 - j * F.d * 0.24, 0, () => b.cyl(R.flat, 0, 0, 0, 0.5, 0.01, 16, { top: false, bot: true })); b.glow(null); b.occ = true; });
  },
  spawn: (c) => [(c.x1 - c.x0) * 0.36, 0, -1.4], // beside the bump, not on its terraces
};

/** The crit room: flat review floor, ceiling = the bump's underside (a concrete cap rising from a flat plate). */
const CRIT_PLATE = 4.4;
const CRIT: Sig = {
  id: "crit", size: [24, 24, 7], noProg: true,
  skip: /dome|bridge|circular two-storey|circular light|grid of circular|pin-up|movable seating/,
  // below the plaza: daylight only from one side, so the back and left walls are free for pin-ups
  prep(c, flags) { c.ext = c.ext.replace(/[nw]/g, ""); flags.delete("dome"); c.ceil = null; c.ceilFeature = "plain"; c.floor = { mat: "concrete", color: "#b5b1a8" }; c.wall = { mat: "concrete", color: "#cfccc4" }; c.dado = null; },
  build(x) {
    const { R, F } = x, b = R.b, H = x.h, hw = F.w / 2, hd = F.d / 2, cz = -hd, rd = Math.min(hw, hd) - 1.2, crown = H - 0.25, yp = CRIT_PLATE;
    // ceiling height over (dx, dz) from the room centre: the flat plate outside rd, the dome cap inside
    const ceilY = (dx: number, dz: number) => { const s = Math.min(1, Math.hypot(dx, dz) / rd); return yp + (crown - yp) * Math.pow(1 - s * s, 0.55); };
    const prof: [number, number][] = []; for (let i = 0; i <= 14; i++) { const s = 1 - i / 14, r = Math.max(0.02, s * rd); prof.push([r, ceilY(r, 0)]); }
    const edge = (a: number) => Math.min(hw / Math.max(1e-4, Math.abs(Math.cos(a))), hd / Math.max(1e-4, Math.abs(Math.sin(a))));
    F.run(() => {
      b.color("#b9b5ac");
      // the dome's underside (seen from below) and the flat concrete plate around it out to the walls
      b.at(0, 0, cz, 0, () => b.lathe(R.mat("concrete"), prof, 64, true, true));
      b.grid(R.mat("concrete"), 64, 2, (u, v) => { const a = u * Math.PI * 2, r = rd + (edge(a) - rd) * v; return [Math.cos(a) * r, yp, cz + Math.sin(a) * r, 0, -1, 0]; }, true);
      // a thin downstand ring where the cap springs from the plate
      b.color("#a9a59c"); b.at(0, 0, cz, 0, () => b.cyl(R.flat, 0, yp - 0.12, 0, rd + 0.06, 0.12, 64, { top: false, bot: false }));
      // the grid of round light openings, conforming to the ceiling
      b.occ = false; b.glow([2.0, 2.0, 1.92], [2.3, 2.2, 2.0]);
      for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
        const px = i * 2.5, pz = j * 2.5, rr = Math.hypot(px, pz);
        if (Math.abs(px) > hw - 1 || Math.abs(pz) > hd - 1 || Math.abs(rr - rd) < 0.9) continue;
        b.grid(R.flat, 14, 1, (u, v) => { const a = u * Math.PI * 2, q = v * 0.32, qx = px + Math.cos(a) * q, qz = pz + Math.sin(a) * q; return [qx, ceilY(qx, qz) - 0.03, cz + qz, 0, -1, 0]; }, true);
      }
      b.glow(null); b.occ = true;
    });
    // pin-up walls all round; review chairs in an arc facing the back wall; a few model plinths on the review floor
    for (const t of [-F.w * 0.3, 0, F.w * 0.3]) if (F.wallFree("back", t, 1.6)) F.wall("back", t, () => board(R, 0, 1.6, 3.0, 1.6, "white", x.seed + (t | 0)));
    for (const wh of ["left", "right"] as const) for (const t of [-F.d * 0.3, -F.d * 0.7]) if (F.wallFree(wh, t, 1.6)) F.wall(wh, t, () => board(R, 0, 1.6, 3.0, 1.6, "cork", x.seed + (t | 0)));
    for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 1.8; F.put(Math.sin(a) * 5.5, -F.d + 0.3 + Math.cos(a) * 5.5, 0.6, 0.6, a + Math.PI, () => chair(R, "#2f3336", "#2f3336"), 0.05); }
    for (const [px, pz] of [[-3.2, cz + 2.6], [3.4, cz + 3.4]] as [number, number][]) F.put(px, pz, 1.2, 1.2, 0.3, () => { b.color("#ecebe6"); b.box(R.flat, -0.5, 0, -0.5, 0.5, 0.9, 0.5, "xXYzZ"); b.color("#d8cfbf"); b.box(R.mat("planks"), -0.3, 0.9, -0.25, 0.25, 1.15, 0.3, "xXYzZ"); boxL(R, 0, 0, 1, 1, 0, 0.9); }, 0.3);
    F.seal();
  },
  spawn: () => [0, 0, -1.6],
};

// ───────────────────────── Gould Reading Room ─────────────────────────
const GOULD_RISE = 7.3;
const GOULD: Sig = {
  id: "gould", size: [14.6, 54.9, 15.2], noProg: true,
  skip: /vault|ribbed|tall arched|cathedral|180 x 48|north window/,
  prep(c, flags, R) {
    flags.delete("dome"); c.ceil = null; c.ceilFeature = "plain"; c.ext = ""; R.b.tess = Math.max(R.b.tess, R.o.quality === "low" ? 2.0 : 1.45);
    c.wall = { mat: "limestone", color: "#cbbd9f" }; c.floor = { mat: "flags", color: "#8a8070" }; c.dado = { h: 2.7, mat: "grain", color: "#5a3e26" };
    const W = c.x1 - c.x0, D = c.z1 - c.z0, nz = Math.round(D / 4.6), bd = D / nz, ys = c.h - GOULD_RISE;
    (c as any).vault = { nz, ys };
    for (let j = 0; j <= nz; j++) for (const xx of [c.x0, c.x1]) { const z = Math.min(c.z1 - 0.3, Math.max(c.z0 + 0.3, c.z0 + j * bd)); c.clear.push({ x0: xx - 0.75, x1: xx + 0.75, z0: z - 0.75, z1: z + 0.75 }); }
    // tall lancets between the shafts on both long walls (above the bookcases), the great north window
    for (let j = 0; j < nz; j++) { const u = c.z0 + (j + 0.5) * bd; if (u > c.z1 - 3) continue; for (const sd of ["w", "e"] as const) { c.ops[sd].push({ u, w: 2.2, y0: 3.2, y1: ys + 5.0, r: 0.5 }); c.wins.push({ side: sd, u, w: 2.2, h: ys + 1.8, sill: 3.2 }); } }
    c.ops.n.push({ u: 0, w: Math.min(6, W * 0.42), y0: 3.4, y1: ys + 6.0, r: 0.5 }); c.wins.push({ side: "n", u: 0, w: Math.min(6, W * 0.42), h: ys + 2.6, sill: 3.4 });
    void R;
  },
  build(x) {
    const { R, c } = x, v = (c as any).vault as { nz: number; ys: number };
    ribVault(R, c.x0, c.x1, c.z0, c.z1, c.y + v.ys, GOULD_RISE, 1, v.nz, { web: "#d9cfb9", rib: "#9a8c72", floorY: c.y, nu: 6, ribN: 6 });
    // a band of carved tracery panels at the springing line
    const b = R.b; b.color("#b9ad96"); for (const xx of [c.x0 + 0.02, c.x1 - 0.02]) b.box(R.mat("limestone"), xx - 0.08, c.y + v.ys - 0.5, c.z0, xx + 0.08, c.y + v.ys - 0.1, c.z1, xx < 0 ? "XyY" : "xyY");
    for (let j = 0; j < v.nz; j += 2) { const z = c.z0 + (j + 0.5) * ((c.z1 - c.z0) / v.nz); R.lamp([0, c.y + v.ys + 2, z], "#ffd9a0", 1.6, 14, { size: 2 }); }
    // long oak reading tables in each bay either side of the centre aisle, green-shaded lamps
    const { F } = x, bd = (c.z1 - c.z0) / v.nz, tw = Math.min(4.2, F.w / 2 - 2.0);
    for (let j = 0; j < v.nz - 1; j++) { const z = -(j + 0.5) * bd - 0.4; if (z > -3.2) continue; for (const sd of [-1, 1]) F.put(sd * (1.0 + tw / 2), z, tw + 0.2, 2.0, 0, () => { table(R, tw, 1.2, 0.76, "#5a3e26"); const n = Math.max(2, Math.floor(tw / 1.0)); for (let i = 0; i < n; i++) { const cx = -tw / 2 + (i + 0.5) * (tw / n); R.b.at(cx, 0, -0.88, 0, () => chair(R, "#4a3323", "#6b2a24")); R.b.at(cx, 0, 0.88, Math.PI, () => chair(R, "#4a3323", "#6b2a24")); } for (const lx of [-tw / 4, tw / 4]) deskLamp(R, lx, 0.76, 0, 0.45, "#2f6a48"); }, 0.05); }
    F.seal();
    void archH;
  },
  spawn: (c) => [0, 0, -2.4],
};

// ───────────────────────── Mui Ho Fine Arts Library ─────────────────────────
const MUIHO: Sig = {
  id: "muiho", size: [34, 18, 9.5], noProg: true,
  skip: /tier|mezzanine|catwalk|cable|hover|float|honeycomb|stair/,
  prep(c) { c.ext = "wen"; c.ceil = { mat: "concrete", color: "#d9d6cf" }; c.ceilFeature = "plain"; c.wall = { mat: "brick", color: "#a0522d" }; c.floor = { mat: "concrete", color: "#a9a59c" }; c.dado = null; },
  build(x) {
    const { R, F, c } = x, b = R.b, W = F.w, D = F.d, H = x.h, steel = "#2b2d2f", oak = "#6b5640";
    // decks in the room frame [x0,x1]×[z0,z1] at height y: lowest walkable (1.22 m: "4 ft above the slab")
    const decks: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [
      { x0: -W / 2 + 1.0, x1: -2.0, z0: -D + 1.2, z1: -D * 0.4, y: 1.22 },
      { x0: -W * 0.06, x1: W * 0.3, z0: -D + 1.0, z1: -D * 0.5, y: 3.9 },
      { x0: -W * 0.32, x1: W * 0.02, z0: -D + 0.8, z1: -D * 0.62, y: 6.5 },
    ];
    F.run(() => {
      decks.forEach((d, i) => {
        // honeycomb-edged steel deck (chamfered corners): a thin plate with a light soffit, a slim steel edge beam
        const ch = 0.9, pt = 0.12, eb = 0.2, poly: [number, number][] = [[d.x0 + ch, d.z0], [d.x1 - ch, d.z0], [d.x1, d.z0 + ch], [d.x1, d.z1 - ch], [d.x1 - ch, d.z1], [d.x0 + ch, d.z1], [d.x0, d.z1 - ch], [d.x0, d.z0 + ch]];
        const tr = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
        b.color("#dedbd4"); for (const t of tr) { const [p, q, r2] = t.map((k) => poly[k]); b.tri(R.flat, [p[0], d.y - pt, p[1]], [q[0], d.y - pt, q[1]], [r2[0], d.y - pt, r2[1]]); b.tri(R.flat, [p[0], d.y - pt, p[1]], [r2[0], d.y - pt, r2[1]], [q[0], d.y - pt, q[1]]); }
        b.color("#8a8378"); for (const t of tr) { const [p, q, r2] = t.map((k) => poly[k]); b.tri(R.mat("concrete"), [p[0], d.y, p[1]], [r2[0], d.y, r2[1]], [q[0], d.y, q[1]]); b.tri(R.mat("concrete"), [p[0], d.y, p[1]], [q[0], d.y, q[1]], [r2[0], d.y, r2[1]]); }
        b.color(steel); for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length]; b.quad(R.flat, [p[0], d.y - eb, p[1]], [q[0], d.y - eb, q[1]], [q[0], d.y, q[1]], [p[0], d.y, p[1]]); b.quad(R.flat, [q[0], d.y - eb, q[1]], [p[0], d.y - eb, p[1]], [p[0], d.y, p[1]], [q[0], d.y, q[1]]); }
        // hanger rods up to the roof at the corners and along the edges
        b.occ = false; b.color("#3a3d40"); for (const [hx, hz] of [[d.x0 - 0.04, d.z0 + ch], [d.x1 + 0.04, d.z0 + ch], [d.x0 - 0.04, d.z1 - ch], [d.x1 + 0.04, d.z1 - ch], [(d.x0 + d.x1) / 2, d.z0 - 0.04], [(d.x0 + d.x1) / 2, d.z1 + 0.04]] as [number, number][]) b.box(R.flat, hx - 0.02, d.y, hz - 0.02, hx + 0.02, H, hz + 0.02, "xXzZ"); b.occ = true;
        // book stacks on the deck (rows across x)
        for (let sz = d.z0 + 1.6; sz < d.z1 - 1.0; sz += 1.7) b.at((d.x0 + d.x1) / 2, d.y, sz, 0, () => i === 0 ? stacks(R, Math.max(2, d.x1 - d.x0 - 3.2), 2.1, oak, steel) : bookRun(R, Math.max(2, d.x1 - d.x0 - 3.2), 2.1, oak, steel));
        // edge railings (the lowest deck's have colliders)
        const zm = (d.z0 + d.z1) / 2;
        for (let k = 0; k < poly.length; k++) { const p = poly[k], q = poly[(k + 1) % poly.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), ry = -Math.atan2(q[1] - p[1], q[0] - p[0]);
          if (i === 0 && k === 2) { const g0 = Math.abs(zm - p[1]) - 0.85, g1 = Math.abs(zm - p[1]) + 0.85; b.at(p[0], 0, p[1], ry, () => { railing(R, 0, g0, d.y, { color: steel, h: 1.0 }); railing(R, g1, L, d.y, { color: steel, h: 1.0 }); }); continue; }
          b.at(p[0], 0, p[1], ry, () => railing(R, 0, L, d.y, { color: steel, h: 1.0, collide: i === 0 })); }
      });
      for (const d of decks.slice(1)) R.lamp([(d.x0 + d.x1) / 2, d.y - 0.6, (d.z0 + d.z1) / 2], "#ffe8c8", 1.8, 9, { size: 1.5 });
      // the lowest deck: solid below (1.22 m: nobody walks under it), its floor, a short steel stair from the slab
      const d0 = decks[0];
      boxL(R, (d0.x0 + d0.x1) / 2, (d0.z0 + d0.z1) / 2, d0.x1 - d0.x0, d0.z1 - d0.z0, -1, 1.0);
      floorL(R, d0.x0, d0.z0, d0.x1, d0.z1, d0.y);
      const run = 1.22 * 1.62, zm0 = (d0.z0 + d0.z1) / 2;
      b.at(d0.x1 + run, 0, zm0, Math.PI / 2, () => stair(R, 1.4, 1.22, run, { color: steel, rail: steel, sides: "lr", closed: false }));
      // roof girders the decks hang from
      b.color("#2b2d2f"); for (let z = -2; z > -D + 1; z -= 3.2) b.box(R.flat, -W / 2, H - 0.6, z - 0.12, W / 2, H, z + 0.12, "yzZ");
    });
    F.placed.push(F.foot(decks[0].x1 + 1.22 * 0.81, (decks[0].z0 + decks[0].z1) / 2, 1.22 * 1.62 + 1.6, 2.4));
    // reading tables on the slab, in front of the decks
    for (const xx of [-W * 0.3, 0, W * 0.3]) F.put(xx, -2.6, 3.4, 2.0, 0, () => { table(R, 3.0, 1.0, 0.75, "#c9a271"); deskLamp(R, -0.8, 0.75, 0, 0.6, "#2b2d2f"); deskLamp(R, 0.8, 0.75, 0, 0.6, "#2b2d2f"); for (const q of [-1, 0, 1]) { R.b.at(q, 0, -0.8, 0, () => chair(R, "#2b2d2f", "#2b2d2f")); R.b.at(q, 0, 0.8, Math.PI, () => chair(R, "#2b2d2f", "#2b2d2f")); } }, 0.4);
    F.put(W / 2 - 0.6, -0.9, 0.8, 0.8, 0, () => plant(R, 1.6, x.seed), 0.1);
    F.seal();
    void c; void rug; void stool; void bookcase;
  },
};
/** Shelving run without colliders (unreachable decks). */
function bookRun(R: Room, len: number, h: number, wood: Col, end: Col) {
  R.b.at(0, 0, 0, 0, () => bookcase(R, len, h, 0.3, wood, { collide: false })); R.b.at(0, 0, 0, Math.PI, () => bookcase(R, len, h, 0.3, wood, { collide: false }));
  R.b.color(end); for (const s of [-1, 1]) R.b.box(R.flat, s * len / 2 - 0.03, 0, -0.33, s * len / 2 + 0.03, h, 0.33, s < 0 ? "xzZY" : "XzZY");
}

// ───────────────────────── Bailey Hall: the U balcony ─────────────────────────
const BAILEY: Sig = {
  id: "bailey", size: [26, 28, 14],
  skip: /horseshoe|u-shaped|balcon|tier|silver|rotunda|thistle/,
  prep(c, flags) { flags.delete("dome"); c.ceil = { mat: "flat", color: "#9fb0d6" }; c.ceilFeature = "plain"; c.wall = { mat: "flat", color: "#e8e2d6" }; c.dado = { h: 1.1, mat: "grain", color: "#6b4a30" }; },
  build(x) {
    const { R, F, c } = x, b = R.b, W = F.w, D = F.d, top = c.y + c.h, yb = 6.0 - c.y, gd = 3.0, ri = W / 2 - gd, zc = -gd - ri, zf = -D * 0.8, silver = "#a9a9ad";
    // the U: arms along both side walls from zf back to zc, a semicircle around the rear (over the entry)
    const path = (o: number): [number, number][] => { const out: [number, number][] = [], r = ri + o; for (let i = 0; i <= 3; i++) out.push([r, zf + ((zc - zf) * i) / 3]); for (let i = 1; i < 28; i++) { const a = (i / 28) * Math.PI; out.push([Math.cos(a) * r, zc + Math.sin(a) * r]); } for (let i = 0; i <= 3; i++) out.push([-r, zc + ((zf - zc) * i) / 3]); return out; };
    const inner = path(0), outer: [number, number][] = [[-W / 2, zf], [-W / 2, 0], [W / 2, 0], [W / 2, zf]], poly = [...outer, ...inner];
    const band = (pa: [number, number][], pb: [number, number][], ya: number, yb2: number, col: string, m = R.flat) => { b.color(col); for (let k = 0; k < pa.length - 1; k++) { const p = pa[k], q = pa[k + 1], p2 = pb[k], q2 = pb[k + 1]; b.quad(m, [p[0], ya, p[1]], [q[0], ya, q[1]], [q2[0], yb2, q2[1]], [p2[0], yb2, p2[1]], undefined, 99); } };
    F.run(() => {
      const tr = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
      b.color("#e8e2d6"); for (const t of tr) { const [p, q, r2] = t.map((k) => poly[k]); const cw = (q[0] - p[0]) * (r2[1] - p[1]) - (q[1] - p[1]) * (r2[0] - p[0]) > 0;
        const A: [number, number, number] = [p[0], yb - 0.35, p[1]], B: [number, number, number] = [q[0], yb - 0.35, q[1]], C: [number, number, number] = [r2[0], yb - 0.35, r2[1]];
        if (cw) b.tri(R.flat, A, B, C); else b.tri(R.flat, A, C, B); }
      // parapet with a gilt band, then three stepped rows of red seats following the U
      band(inner, inner, yb - 0.35, yb + 1.0, "#ece6d8");
      { const g = path(-0.03); band(g, g, yb + 0.55, yb + 0.68, "#c9a24a"); }
      const tiers = [[0.25, 1.2, 0], [1.2, 2.1, 0.42], [2.1, 3.0, 0.84]];
      for (const [o0, o1, h] of tiers) { const pa = path(o0), pb = path(o1); band(pa, pb, yb + h, yb + h, "#6f5a4a", R.mat("carpet")); band(pb, pb, yb + h, yb + h + 0.42, "#6f5a4a"); const ps = path(o1 - 0.15); band(ps, ps, yb + h + 0.05, yb + h + 0.95, "#7a1e24"); }
      // silver columns: engaged at the side walls under the arms
      for (const sx of [-1, 1]) for (let z = zf + 2.0; z < -1; z += 4.2) { const xx = sx * (W / 2 - 0.25), [wx, wz] = F.wxz(xx, z), fy = R.space.floorAt(wx, wz, 50) - c.y; b.color(silver); b.cyl(R.mat("polish"), xx, fy, z, 0.2, yb - 0.35 - fy, 12, { top: false }); b.cyl(R.flat, xx, yb - 0.65, z, 0.3, 0.3, 12, { r1: 0.22 }); circL(R, xx, z, 0.22, fy - 0.2, yb); }
      // rotunda: a shallow thistle-blue saucer in the ceiling, ribbed in a paler tone, a glowing eye at its crown
      const rr = Math.min(W, D) * 0.34, cz = -D * 0.5, yt = top - c.y;
      b.color("#aebbdc"); b.at(0, 0, cz, 0, () => b.lathe(R.flat, [[rr + 0.6, yt - 0.02], [rr + 0.6, yt - 0.3], [rr, yt - 0.3], [rr * 0.7, yt + 0.6], [rr * 0.35, yt + 1.05], [0.02, yt + 1.15]], 36, true, true));
      b.color("#e8e2d6"); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; b.beam(R.flat, [Math.cos(a) * rr, yt - 0.28, cz + Math.sin(a) * rr], [Math.cos(a) * rr * 0.36, yt + 1.0, cz + Math.sin(a) * rr * 0.36], 0.14, 0.08); }
      b.glow([1.6, 1.6, 1.7], [0.8, 0.8, 1.0]); b.at(0, 0, cz, 0, () => b.cyl(R.flat, 0, yt + 1.12, 0, rr * 0.2, 0.01, 20, { top: false, bot: true })); b.glow(null);
      R.lamp([0, yt - 1.0, cz], "#f2f0ff", 3.0, 18, { size: 3 });
      for (const sx of [-1, 1]) R.lamp([sx * (W / 2 - gd / 2), yb - 0.8, -D * 0.3], "#ffe2b8", 1.6, 9, { size: 1 });
    });
    void segL; void table; void stool;
  },
  spawn: () => [0, 0, -3.0],
};

// ───────────────────────── Meinig Fieldhouse: the turf field ─────────────────────────
const FIELD: Sig = {
  id: "field", size: [40, 60, 13], noProg: true, lights: true,
  skip: /turf|goal|scoreboard|spectator/,
  prep(c, flags, R) {
    flags.delete("dome"); c.floor = { mat: "turf", color: "#3f7f3a" }; c.wall = { mat: "flat", color: "#e6e8e9" }; c.dado = { h: 2.4, mat: "flat", color: "#26313b" };
    c.ceil = { mat: "flat", color: "#dfe2e4" }; c.ceilFeature = "plain"; R.b.tess = Math.max(R.b.tess, R.o.quality === "low" ? 2.2 : 1.7);
  },
  build(x) {
    const { R, F } = x, b = R.b, f = R.flat, W = F.w, D = F.d, H = x.h, white = "#f4f4ef", steel = "#7d8489";
    // the pitch: touchlines 3 m in from the side walls, goal lines 6 m from the ends
    const px = W / 2 - 3.2, z0 = -D + 8, z1 = -8, zc = (z0 + z1) / 2, L = z1 - z0;
    const ln = (xa: number, za: number, xb: number, zb: number) => rug(R, Math.min(xa, xb), Math.min(za, zb), Math.max(xa, xb), Math.max(za, zb), white, undefined, 0.004, "decal");
    const ring = (cx: number, cz: number, r: number, a0: number, a1: number) => { b.color(white); const n = 40; for (let i = 0; i < n; i++) { const p = a0 + ((a1 - a0) * i) / n, q = a0 + ((a1 - a0) * (i + 1)) / n, r0 = r - 0.06, r1 = r + 0.06; b.quad(R.mat("decal"), [cx + Math.cos(p) * r1, 0.006, cz + Math.sin(p) * r1], [cx + Math.cos(q) * r1, 0.006, cz + Math.sin(q) * r1], [cx + Math.cos(q) * r0, 0.006, cz + Math.sin(q) * r0], [cx + Math.cos(p) * r0, 0.006, cz + Math.sin(p) * r0], undefined, 99); } };
    F.run(() => {
      ln(-px, z0, px, z0 + 0.12); ln(-px, z1 - 0.12, px, z1); ln(-px, z0, -px + 0.12, z1); ln(px - 0.12, z0, px, z1); ln(-px, zc - 0.06, px, zc + 0.06);
      ring(0, zc, Math.min(6.5, px * 0.4), 0, Math.PI * 2);
      for (const s of [-1, 1]) {
        const g = s < 0 ? z0 : z1, pa = Math.min(16, L * 0.27), pw = Math.min(20, px * 1.2), ga = 5.5 * pa / 16, gw = 9.2 * pw / 20;
        ln(-pw, g - s * pa - 0.06, pw, g - s * pa + 0.06); ln(-pw - 0.06, Math.min(g, g - s * pa), -pw + 0.06, Math.max(g, g - s * pa)); ln(pw - 0.06, Math.min(g, g - s * pa), pw + 0.06, Math.max(g, g - s * pa));
        ln(-gw, g - s * ga - 0.06, gw, g - s * ga + 0.06); ln(-gw - 0.06, Math.min(g, g - s * ga), -gw + 0.06, Math.max(g, g - s * ga)); ln(gw - 0.06, Math.min(g, g - s * ga), gw + 0.06, Math.max(g, g - s * ga));
        ring(0, g - s * pa, 4.0, s < 0 ? 0.35 : Math.PI + 0.35, s < 0 ? Math.PI - 0.35 : Math.PI * 2 - 0.35);
        // goal: white posts + crossbar, back frame, net
        b.at(0, 0, g, s < 0 ? 0 : Math.PI, () => {
          const gh = 2.44, gww = 7.32 / 2, dd = 1.8; b.occ = false; b.color(white);
          for (const sx of [-1, 1]) { b.box(f, sx * gww - 0.06, 0, -0.06, sx * gww + 0.06, gh, 0.06, "xXzZ"); b.box(f, sx * gww - 0.03, 0, -dd, sx * gww + 0.03, 0.06, 0, "xXyzZ"); b.beam(f, [sx * gww, gh, 0], [sx * gww, 0.06, -dd], 0.05, 0.05); }
          b.box(f, -gww - 0.06, gh - 0.12, -0.06, gww + 0.06, gh, 0.06, "yYzZ"); b.box(f, -gww, 0, -dd - 0.03, gww, 0.06, -dd + 0.03, "yzZ");
          // the net: a sparse mesh of white cords down the sloping back and the two side triangles
          b.color("#eef0ec"); const nk = 0.3, cord = 0.007;
          for (let u = -gww + nk; u < gww - 0.05; u += nk) b.beam(f, [u, gh, 0], [u, 0.06, -dd], cord, cord);
          for (let v = nk; v < 1; v += nk / Math.hypot(gh, dd)) b.box(f, -gww, gh * (1 - v) + 0.06 * v - cord, -dd * v - cord, gww, gh * (1 - v) + 0.06 * v + cord, -dd * v + cord, "yYzZ");
          for (const sx of [-1, 1]) { for (let y = nk; y < gh; y += nk) b.box(f, sx * gww - cord, y - cord, -dd * (1 - y / gh), sx * gww + cord, y + cord, 0, "xXyY"); for (let z = -nk; z > -dd; z += -nk) b.box(f, sx * gww - cord, 0, z - cord, sx * gww + cord, gh * (1 + z / dd), z + cord, "xXzZ"); }
          b.occ = true; boxL(R, 0, -dd / 2, 2 * gww + 0.4, dd + 0.3, 0, gh + 0.1);
        });
        F.placed.push(F.foot(0, g + s * 0.9, 8.2, 2.6));
      }
      // low spectator stands along the left wall (the right one when a door opens behind them): four tiers, a rail
      const sz0 = zc - L * 0.3, sz1 = zc + L * 0.3, wz0 = F.wxz(0, sz0)[1], wz1 = F.wxz(0, sz1)[1];
      const sideOf = (sx: number): string => { const [px] = F.wxz(sx * W / 2, zc), [cx] = F.wxz(0, zc); return px < cx ? "w" : "e"; };
      const ss = x.c.doors.some((q) => q.side === sideOf(-1) && q.u > Math.min(wz0, wz1) - 2 && q.u < Math.max(wz0, wz1) + 2) ? -1 : 1;
      for (let i = 0; i < 4; i++) { const xa = ss * (-W / 2 + i * 0.75), xb = ss * (-W / 2 + (i + 1) * 0.75); b.color(i % 2 ? "#5d6670" : "#6b747d"); b.box(R.mat("concrete"), Math.min(xa, xb), 0, sz0, Math.max(xa, xb), 0.4 + i * 0.4, sz1, ss > 0 ? "XYzZ" : "xYzZ"); b.color("#b31b1b"); for (let z = sz0 + 0.4; z < sz1 - 0.3; z += 0.55) b.box(f, Math.min(xa, xb) + 0.15, 0.4 + i * 0.4, z, Math.max(xa, xb) - 0.25, 0.48 + i * 0.4, z + 0.42, "xXYzZ"); boxL(R, (xa + xb) / 2, (sz0 + sz1) / 2, 0.75, sz1 - sz0, -1, 0.42 + i * 0.4); }
      b.color(steel); b.at(ss * (-W / 2 + 3.0), 0, sz1, Math.PI / 2, () => railing(R, 0, sz1 - sz0, 1.6, { color: steel, collide: false }));
      // the team-room mezzanine along the right wall: a glazed band at 5 m, lit rooms behind the glass
      const my = 5.0, md = 3.2, mz0 = -D + 10, mz1 = -10;
      b.color("#d9dcde"); b.box(R.mat("concrete"), W / 2 - md, my - 0.45, mz0, W / 2, my, mz1, "yxzZ");
      b.occ = false; b.glow([1.25, 1.22, 1.15], [1.6, 1.45, 1.2]); b.box(f, W / 2 - 0.02, my, mz0, W / 2, my + 2.9, mz1, "x"); b.glow(null);
      b.color("#dfe8ea"); b.quad(R.mat("glass"), [W / 2 - md, my, mz1], [W / 2 - md, my, mz0], [W / 2 - md, my + 3.0, mz0], [W / 2 - md, my + 3.0, mz1]);
      b.color("#3a3f44"); for (let z = mz0; z <= mz1 + 0.01; z += (mz1 - mz0) / 10) b.box(f, W / 2 - md - 0.04, my, z - 0.04, W / 2 - md + 0.04, my + 3.0, z + 0.04, "xXzZ");
      b.box(f, W / 2 - md - 0.05, my + 2.95, mz0, W / 2, my + 3.1, mz1, "xyY"); b.occ = true;
      for (let z = mz0 + 3; z < mz1 - 1; z += 7) { b.color("#b31b1b"); b.box(f, W / 2 - 0.1, my + 0.4, z - 1.2, W / 2 - 0.05, my + 1.4, z + 1.2, "x"); }
      // scoreboard high on the back wall
      b.color("#16191c"); b.box(f, -4.2, H - 4.6, -D, 4.2, H - 1.6, -D + 0.3, "xXyYZ");
      b.at(0, 0, -D + 0.31, 0, () => plaque(R, [["CORNELL  0", 1.1], ["VISITORS  0", 1.1], ["1ST   45:00", 0.8]], 0, H - 3.1, 2.4, { font: "sans", bold: true, px: 40, ink: "#ffcf3a", bg: "#101214", gap: 0.4 }, null));
      // long-span roof: steel trusses across the width every 6 m, purlins, high-bay lamps between them
      for (let z = -4; z > -D + 2; z -= 6) {
        b.color(steel); b.box(f, -W / 2, H - 0.25, z - 0.1, W / 2, H - 0.05, z + 0.1, "yxXzZ"); b.box(f, -W / 2, H - 2.25, z - 0.12, W / 2, H - 2.05, z + 0.12, "yYxXzZ");
        const n = 12; for (let i = 0; i < n; i++) { const xa = -W / 2 + (i * W) / n, xb = -W / 2 + ((i + 1) * W) / n; b.beam(f, [xa, H - 2.1, z], [xb, H - 0.2, z], 0.07, 0.07, [0, 0, 1]); b.box(f, xa - 0.04, H - 2.1, z - 0.04, xa + 0.04, H - 0.2, z + 0.04, "xXzZ"); }
      }
      b.color("#b8bdc1"); for (let i = 1; i < 8; i++) { const xx = -W / 2 + (i * W) / 8; b.box(f, xx - 0.06, H - 0.4, -D, xx + 0.06, H - 0.1, 0, "yxX"); }
      for (let z = -7; z > -D + 2; z -= 12) for (const xx of [-W * 0.3, 0, W * 0.3]) {
        b.color("#3a3f44"); b.box(f, xx - 0.01, H - 2.3, z - 0.01, xx + 0.01, H, z + 0.01, "xXzZ"); b.cyl(f, xx, H - 2.8, z, 0.42, 0.5, 14, { r1: 0.2, top: true, bot: false });
        b.occ = false; b.glow([2.2, 2.2, 2.1], [2.6, 2.6, 2.4]); b.cyl(f, xx, H - 2.81, z, 0.38, 0.01, 14, { top: false, bot: true }); b.glow(null); b.occ = true;
        R.lamp([xx, H - 3.0, z], "#f4f6ff", 5.5, 22, { size: 1.2, down: 0.6 });
      }
      // clerestory daylight along both long walls
      for (const s of [-1, 1]) R.daylight([s * (W / 2 - 0.2), H - 2.0, -D / 2], [-s, 0, 0], D * 0.8, 2.6, 0.45, false);
    });
    F.seal();
  },
  spawn: (c) => [-(c.x1 - c.x0) * 0.18, 0, -2.6],
};
