/**
 * A residence hall's residential floor (docs/DORMS.md; spec in client/src/dorm/rooms.ts FLOORS). Room ids:
 *   "floor"      the floor you live on: its corridor (or Low Rise unit, suite hall, Mews pod, Townhouse apartment)
 *                with the bedroom doors — yours leads into your room — the bathroom the hall really has (communal
 *                gang bath, privacy-option rooms, the cluster's or suite's own bathroom), the lounge, and the kitchen,
 *                study room and laundry where that hall has them on a floor
 *   "floor:sig"  the hall's signature space where it has one: the High Rises' Skylounge, JAM's P-Space, Risley's
 *                theatre
 * Built from Plan cells like every generated interior, so walls, doors, windows, lights and the light bake are the kit's.
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { Plan, type Cell, type Side } from "./plan";
import { furnish, frameFor } from "./furnish";
import { makeProfile, themeOf } from "./profile";
import { boxL, table, chair, sofa, board, fireplace, type Col } from "../kit/parts";
import { piano, stage, plant } from "../kit/furniture";
import { hall as hallOf } from "../../dorm/halls";
import { hallFloor, hallRoom, roomNumber, type FloorSpec } from "../../dorm/rooms";
import { dormState } from "../../dorm/state";
import { Placer, dormDoor, downlight, strobe, stairPlate, glassGrid } from "./dormfurn";
import { put } from "../kit/parts";

const TILE = { mat: "tile", color: "#d9d6cf" }, WALLTILE = { mat: "glazed", color: "#e8e6df" };

// ───────────────────────── fixtures (wall frame: back at v = 0, facing +v) ─────────────────────────
/** Vanity counter with n sinks and a mirror over each. */
function vanity(R: Room, n: number, top: Col = "#d8d4ca", body: Col = "#9a8f80") {
  const b = R.b, f = R.flat, L = n * 0.75;
  b.color(body); b.box(f, -L / 2, 0, 0, L / 2, 0.84, 0.56, "xXZ"); b.color(top); b.box(f, -L / 2, 0.84, 0, L / 2, 0.88, 0.58);
  for (let i = 0; i < n; i++) {
    const u = -L / 2 + 0.375 + i * 0.75;
    b.color("#f4f4f0"); b.box(f, u - 0.2, 0.87, 0.14, u + 0.2, 0.885, 0.44, "Y"); b.color("#b9bcc0"); b.cbox(f, u, 0.97, 0.07, 0.03, 0.18, 0.03); b.cbox(f, u, 1.05, 0.12, 0.03, 0.03, 0.12);
    b.occ = false; b.color("#8a8f94"); b.box(f, u - 0.3, 1.12, 0, u + 0.3, 1.92, 0.015, "xXyYZ"); b.color("#c9d3da"); b.box(R.mat("polish"), u - 0.28, 1.14, 0.015, u + 0.28, 1.9, 0.02, "Z"); b.occ = true;
  }
  boxL(R, 0, 0.29, L, 0.58, 0, 0.88);
}
/** A toilet or shower stall: partitions, a door (or curtain) on the front, the fixture inside. Footprint w × d. */
function stall(R: Room, kind: "wc" | "shower", w: number, d: number, part: Col, open = false) {
  const b = R.b, f = R.flat, h = kind === "shower" ? 2.05 : 1.85;
  b.color(part); for (const s of [-1, 1]) b.box(f, s * w / 2 - 0.015, 0.15, 0, s * w / 2 + 0.015, h, d, "xXYzZ");
  if (kind === "wc") {
    b.color("#f4f4f0"); b.cbox(f, 0, 0.2, 0.33, 0.36, 0.4, 0.5); b.cbox(f, 0, 0.6, 0.1, 0.4, 0.4, 0.18); b.color("#e0ddd5"); b.cbox(f, 0, 0.41, 0.36, 0.38, 0.03, 0.46, "Y");
    b.color(part, 0.92); if (!open) b.box(f, -w / 2 + 0.03, 0.15, d - 0.03, w / 2 - 0.03, h - 0.05, d, "xXyYzZ");
  } else {
    b.color("#cfd6d8"); b.box(f, -w / 2 + 0.02, 0, 0.02, w / 2 - 0.02, 0.06, d - 0.05, "Y"); b.color("#b9bcc0"); b.cbox(f, 0, 1.9, 0.08, 0.06, 0.06, 0.16); b.cbox(f, 0, 1.1, 0.04, 0.12, 0.12, 0.04);
    b.color("#9a9da0"); b.box(f, -w / 2, 2.0, d - 0.03, w / 2, 2.02, d - 0.01, "yY");
    b.color(open ? "#d9d9d4" : "#6f8a9a"); b.box(f, -w / 2 + 0.02, 0.25, d - 0.025, open ? -w / 2 + 0.2 : w / 2 - 0.02, 1.98, d - 0.015, "zZ");
  }
  boxL(R, 0, d / 2, w + 0.03, d, 0, h);
}
/** Single-user bathroom fixtures in a wall frame: toilet, sink, shower (Low Rise cluster, suite, Townhouse, pods). */
function bathSet(R: Room, w: number, tub = true) {
  const b = R.b, f = R.flat;
  if (!tub) {
    // residence-hall cluster / suite / en-suite bathroom: sink, a toilet stall and a shower stall with a curtain
    // (Cornell describes these as showers, never tubs — SCL Residence Hall Configurations, Toni Morrison photos)
    R.b.at(-w / 2 + 0.4, 0, 0, 0, () => vanity(R, 1, "#e3ded2", "#b9a88e"));
    const u1 = -w / 2 + 0.8 + 0.42, u2 = w / 2 - 0.44;
    R.b.at(u1, 0, 0, 0, () => stall(R, "wc", 0.84, 1.4, "#c9c4b8", true));
    R.b.at(u2, 0, 0, 0, () => stall(R, "shower", 0.86, 1.4, "#c9c4b8"));
    return;
  }
  // Townhouse apartment: sink + mirror on the left, toilet in the middle, tub across the right end
  R.b.at(-w / 2 + 0.45, 0, 0, 0, () => vanity(R, 1, "#e3ded2", "#b9a88e"));
  b.color("#f4f4f0"); b.cbox(f, 0.0, 0.2, 0.33, 0.36, 0.4, 0.5); b.cbox(f, 0.0, 0.6, 0.1, 0.4, 0.4, 0.18); boxL(R, 0, 0.3, 0.45, 0.6, 0, 0.8);
  b.color("#f1f1ec"); b.box(f, w / 2 - 0.82, 0, 0, w / 2, 0.55, 1.55, "xXYzZ"); b.color("#cfd6d8"); b.box(f, w / 2 - 0.75, 0.42, 0.07, w / 2 - 0.07, 0.551, 1.48, "Y");
  b.color("#7a9aa8"); b.box(f, w / 2 - 0.86, 0.6, 1.5, w / 2 - 0.84, 2.0, 1.55, "xX"); boxL(R, w / 2 - 0.41, 0.78, 0.82, 1.56, 0, 2.0);
}
function counterRun(R: Room, L: number, wood: Col, top: Col, o: { stove?: boolean; fridge?: boolean; micro?: boolean } = {}) {
  const b = R.b, f = R.flat, fr = o.fridge ? 0.75 : 0, cl = L - fr;
  b.color(wood); b.box(f, -L / 2, 0, 0, -L / 2 + cl, 0.88, 0.6, "xXZ"); b.color(top); b.box(f, -L / 2, 0.88, 0, -L / 2 + cl, 0.92, 0.62);
  b.color(wood, 0.95); b.box(f, -L / 2, 1.45, 0, -L / 2 + cl, 2.15, 0.34, "xXyZ");
  b.color("#c9ccce"); b.box(f, -L / 2 + 0.3, 0.9, 0.1, -L / 2 + 0.9, 0.925, 0.5, "Y");
  if (o.stove) { const u = -L / 2 + cl - 0.5; b.color("#e8e8e4"); b.box(f, u - 0.38, 0, 0.0, u + 0.38, 0.92, 0.63, "xXYZ"); b.color("#2b2d2f"); for (const [dx, dz] of [[-0.18, 0.18], [0.18, 0.18], [-0.18, 0.45], [0.18, 0.45]]) b.cbox(f, u + dx, 0.925, dz, 0.2, 0.01, 0.2, "Y"); b.box(f, u - 0.3, 0.2, 0.63, u + 0.3, 0.7, 0.64, "Z"); }
  if (o.micro) { const u = -L / 2 + 1.3; b.color("#2f3236"); b.box(f, u - 0.26, 0.92, 0.08, u + 0.26, 1.22, 0.46, "xXYZ"); b.color("#1b1d1f"); b.box(f, u - 0.22, 0.96, 0.461, u + 0.08, 1.18, 0.465, "Z"); }
  if (o.fridge) { const u = L / 2 - 0.37; b.color("#eceae4"); b.box(f, u - 0.36, 0, 0, u + 0.36, 1.78, 0.7, "xXYZ"); b.color("#9a9da0"); b.box(f, u + 0.26, 0.9, 0.7, u + 0.29, 1.5, 0.73, "Z"); b.color("#dcdad3"); b.box(f, u - 0.36, 1.18, 0.7, u + 0.36, 1.2, 0.705, "Z"); }
  boxL(R, 0, 0.33, L, 0.66, 0, 1.0);
}
function washers(R: Room, n: number) {
  const b = R.b, f = R.flat, L = n * 0.7;
  for (let i = 0; i < n; i++) { const u = -L / 2 + 0.35 + i * 0.7, top = i % 2 === 0; b.color("#eeede8"); b.box(f, u - 0.33, 0, 0, u + 0.33, 0.95, 0.68, "xXYZ");
    b.color("#5a5e62"); b.cyl(f, u, 0.48, 0.681, 0.2, 0.01, 18); b.color(top ? "#9ab4c0" : "#3a3d40"); b.cyl(f, u, 0.48, 0.69, 0.16, 0.01, 18); b.color("#3a3d40"); b.box(f, u - 0.3, 0.84, 0.681, u + 0.3, 0.92, 0.69, "Z"); }
  boxL(R, 0, 0.34, L, 0.68, 0, 0.95);
}
function tv(R: Room, w = 1.3) { const b = R.b, f = R.flat; b.occ = false; b.color("#1b1d1f"); b.box(f, -w / 2, 1.2, 0.02, w / 2, 1.2 + w * 0.56, 0.07, "xXyYZ"); b.occ = true; }
function pingpong(R: Room) {
  const b = R.b, f = R.flat; b.color("#2f5a3a"); b.box(f, -1.37, 0.72, -0.76, 1.37, 0.76, 0.76); b.color("#f4f4f0"); b.box(f, -1.37, 0.761, -0.01, 1.37, 0.762, 0.01, "Y"); b.box(f, -0.01, 0.761, -0.76, 0.01, 0.762, 0.76, "Y");
  b.color("#2b2d2f"); for (const [x, z] of [[-1.2, -0.6], [1.2, -0.6], [-1.2, 0.6], [1.2, 0.6]]) b.cbox(f, x, 0.36, z, 0.05, 0.72, 0.05); b.color("#e9e7e0"); b.box(f, -0.01, 0.76, -0.8, 0.01, 0.91, 0.8, "xX");
  boxL(R, 0, 0, 2.74, 1.52, 0, 0.92);
}

// ───────────────────────── plan ─────────────────────────
interface Built { R: Room; pl: Plan; spawn: [number, number, number]; cells: Cell[] }

/** Rooms off a corridor wall: closed doors every `pitch` metres between z0 and z1, skipping links and the given spots. */
function doors(pl: Plan, c: Cell, side: Side, z0: number, z1: number, pitch: number, fl: number, start: number, skip: number[] = []) {
  let k = start;
  for (let z = z0 - 1.3; z > z1 + 0.9; z -= 0.1) {
    if (skip.some((s) => Math.abs(s - z) < 1.0)) continue;
    if (c.doors.some((d) => d.side === side && Math.abs(d.u - z) < pitch - 0.05)) continue;
    if (c.ops[side].some((o) => Math.abs(o.u - z) < o.w / 2 + 0.9)) continue;
    pl.closed(c, side, Math.round(z * 10) / 10, `${fl}${String(k).padStart(2, "0")}`); k += 2;
  }
}
/** The Placer of a cell (its own frame; keep-clear = the cell's door / link zones). */
function placer(R: Room, c: Cell) {
  const w = c.x1 - c.x0, d = c.z1 - c.z0, ox = (c.x0 + c.x1) / 2, oz = c.z1;
  const P = new Placer(R, w, d, 0, c.wins.map((q) => ({ side: q.side, u: q.side === "n" || q.side === "s" ? q.u - ox : q.u - oz, w: q.w, sill: q.sill })), { x0: ox, z1: oz, noDoor: true });
  for (const z of c.clear) P.keep.push({ x0: z.x0 - ox, x1: z.x1 - ox, z0: z.z0 - oz, z1: z.z1 - oz });
  return P;
}

function bathroom(R: Room, c: Cell, kind: FloorSpec["bath"], sinks: number) {
  const Fs = frameFor(R, c), P = placer(R, c), part = kind === "privacy" ? "#c9c4b8" : "#7a8a96";
  if (kind === "communal" || kind === "privacy") {
    // the vanity across the back wall, toilet stalls down one side, showers down the other (Donlon: 3 + 3 + 3)
    P.put("vanity", "n", sinks * 0.75, 0.58, 0.88, 0, () => vanity(R, sinks));
    const depth = c.z1 - c.z0, n = Math.max(2, Math.min(4, Math.floor((depth - 2.4) / 1.0)));
    for (let i = 0; i < n; i++) P.put("wc", "w", 0.95, 1.5, 1.85, "hi", () => stall(R, "wc", 0.95, 1.5, part, i === 0));
    for (let i = 0; i < n; i++) P.put("shower", "e", 0.95, 1.4, 2.05, "hi", () => stall(R, "shower", 0.95, 1.4, part, i === 1));
  } else P.put("bath", "n", Math.min(c.x1 - c.x0 - 0.1, 2.4), 1.56, 2.0, 0, () => bathSet(R, Math.min(c.x1 - c.x0 - 0.1, 2.4), kind === "apartment"));
  Fs.seal();
}
function kitchen(R: Room, c: Cell, wood: Col) {
  const Fs = frameFor(R, c), P = placer(R, c), L = Math.min(c.x1 - c.x0 - 0.2, 3.6);
  P.put("counter", "n", L, 0.7, 2.15, 0, () => counterRun(R, L, wood, "#d8d4ca", { stove: true, fridge: true, micro: true }));
  if ((c.z1 - c.z0) > 3.4) P.put("table", "s", 1.6, 1.5, 0.76, "lo", () => R.b.at(0, 0, 0.75, 0, () => { table(R, 1.1, 0.75, 0.75, wood); for (const s of [-1, 1]) R.b.at(s * 0.35, 0, -0.55, 0, () => chair(R, wood, "#55606a")); }));
  Fs.seal();
}
function laundry(R: Room, c: Cell) {
  const Fs = frameFor(R, c), P = placer(R, c), n = Math.max(2, Math.min(6, Math.floor((c.x1 - c.x0 - 0.4) / 0.7)));
  P.put("washers", "n", n * 0.7, 0.7, 0.95, 0, () => washers(R, n));
  P.put("fold", "s", 1.6, 0.9, 0.9, "lo", () => R.b.at(0, 0, 0.45, 0, () => table(R, 1.5, 0.75, 0.9, "#d8d4ca")));
  Fs.seal();
}
function study(R: Room, c: Cell, wood: Col) {
  const F = frameFor(R, c); let k = 0;
  for (let z = -F.d + 1.4; z < -1.6 && k < 4; z += 2.2) for (const x of [-F.w / 4, F.w / 4]) if (F.put(x, z, 1.9, 1.9, 0, () => { table(R, 1.2, 0.8, 0.75, wood); for (const [cx, cz, ry] of [[-0.3, -0.65, 0], [0.3, -0.65, 0], [-0.3, 0.65, Math.PI], [0.3, 0.65, Math.PI]] as [number, number, number][]) R.b.at(cx, 0, cz, ry, () => chair(R, wood, "#55606a")); }, 0.25)) k++;
  if (F.wallFree("back", 0, 1.1)) F.wall("back", 0, () => board(R, 0, 1.45, 1.8, 1.0, "white", 3));
  F.seal();
}
function lounge(R: Room, P: ReturnType<typeof makeProfile>, c: Cell, spec: FloorSpec) {
  const F = frameFor(R, c);
  // Cascadilla's piano room, Risley's Piano Room, … : the piano is certain there, not left to the generic lounge's dice
  // (with a fireplace on the left wall, the piano goes on the right one)
  const pw = spec.fireplace ? "right" : "left";
  if ((spec.sig === "piano" || /piano/i.test(spec.lounge)) && F.wallFree(pw, -F.d * 0.6, 0.9)) F.wall(pw, -F.d * 0.6, () => piano(R));
  // only halls whose sources mention a piano get one (the generic lounge adds one at random otherwise)
  if (spec.sig !== "piano" && !/piano/i.test(spec.facts.join(" ") + spec.lounge)) (c as Cell & { noPiano?: boolean }).noPiano = true;
  if (spec.fireplace && F.wallFree("left", -F.d * 0.72, 1.2, 2)) F.wall("left", -F.d * 0.72, () => fireplace(R, 1.8, 1.3));
  if (F.wallFree("back", -F.w * 0.25, 0.8)) F.wall("back", -F.w * 0.25, () => tv(R));
  furnish(R, P, c, "lounge", F);
}

/**
 * Corridor details from player photos (CKB): an oak chair rail at 0.9 m and oak baseboard down both long walls (broken
 * at doors and openings), the dark grey stairwell plate beside the stair door, red fire-alarm strobes.
 */
function corridorFit(R: Room, C: Cell, doorsAt: { s: Side; u: number }[], fit: NonNullable<FloorSpec["fit"]>, h: number, fl: string, Lc: number) {
  const oak = fit.oak;
  if (oak) for (const s of ["w", "e"] as Side[]) {
    const cuts = [...doorsAt.filter((d) => d.s === s).map((d) => [d.u - 0.57, d.u + 0.57]), ...C.ops[s].filter((o) => (o.y0 ?? 0) < 0.9).map((o) => [o.u - o.w / 2 - 0.02, o.u + o.w / 2 + 0.02]), ...C.doors.filter((d) => d.side === s && (d.y ?? 0) > -1).map((d) => [d.u - 0.57, d.u + 0.57])].sort((a, b) => a[0] - b[0]);
    let a = C.z0; const runs: [number, number][] = [];
    for (const [c0, c1] of cuts) { if (c0 > a + 0.05) runs.push([a, c0]); a = Math.max(a, c1); }
    if (C.z1 > a + 0.05) runs.push([a, C.z1]);
    for (const [r0, r1] of runs) put(R, C, s, (r0 + r1) / 2, () => {
      const L = r1 - r0; R.b.color(oak); R.b.box(R.flat, -L / 2, 0, 0, L / 2, 0.11, 0.018, "xXYZ");
      R.b.color(oak); R.b.box(R.flat, -L / 2, 0.86, 0, L / 2, 0.93, 0.025, "xXyYZ"); R.b.color(oak, 0.85); R.b.box(R.flat, -L / 2, 0.86, 0.025, L / 2, 0.875, 0.03, "yZ");
    });
  }
  if (fit.stairSign) put(R, C, "s", 0.76, () => stairPlate(R, 1.5, fl)); // beside the stair door, latch side
  if (fit.strobe) for (const want of [-3.4, -Lc / 2 - 1, -Lc + 2.4]) {
    const busy = (u: number) => doorsAt.some((d) => d.s === "w" && Math.abs(d.u - u) < 0.8) || C.ops.w.some((o) => Math.abs(o.u - u) < o.w / 2 + 0.3) || C.doors.some((d) => d.side === "w" && Math.abs(d.u - u) < 0.8);
    let u = want; for (let k = 0; k < 20 && busy(u); k++) u = want + (k % 2 ? 1 : -1) * 0.25 * Math.ceil((k + 1) / 2);
    if (!busy(u) && u < C.z1 - 0.5 && u > C.z0 + 0.5) put(R, C, "w", u, () => strobe(R, Math.min(h - 0.3, 2.15)));
  }
}

/**
 * Lay out a floor by style. Corridor along −z from the stair door (z = 0, x = 0); the rooms the hall has open off it.
 * Your own room's door is an exit into your room (when this is your home hall) — or into "dorm:movein" when you have none.
 */
function plan(c: Ctx, spec: FloorSpec, fac: string, back: string): Built {
  const P = makeProfile(c, "residence"); P.era = spec.era; P.theme = themeOf(c, spec.era, P.r); P.theme.radiators = /gothic|tudor|victorian|georgian/.test(spec.era);
  P.storeyH = spec.h + 0.35; P.theme.storeyH = P.storeyH; P.win = { w: 1.2, h: 1.5, sill: 0.85, spacing: 3.6 };
  // photographed corridors: every door frame in the hall's paint, other doors (stairs, links) in the same oak
  if (spec.fit?.door) { P.theme.trim = spec.fit.door.frame; (P.theme as { doorCol?: string }).doorCol = spec.fit.door.wood as string; }
  const H = hallOf(fac), name = H?.name ?? c.name, campus = H?.campus ?? "North";
  const R = new Room({ people: true, id: `${fac || "dev"}:floor`, title: spec.style === "apartment" ? "Your apartment" : spec.style === "cluster" ? "Your unit" : "Your floor", crumbs: [`${campus.toUpperCase()} CAMPUS`, name.toUpperCase()], quality: c.quality, bg: "#14110d", ambDay: [0.38, 0.37, 0.35], ambNight: [0.06, 0.055, 0.065], tess: 0.7, aoDist: 1.4 });
  const pl = new Plan(R, P), h = spec.h, num = roomNumber(fac), fl = num[0];
  const corr = { floor: spec.floor, wall: spec.wall, ceil: spec.ceil, dado: null as null, ceilFeature: "plain" };
  const bathF = { floor: TILE, wall: WALLTILE, ceil: { mat: "flat", color: "#f2f1ed" }, dado: null as null, ceilFeature: "plain" };
  const cells: Cell[] = [];
  const add = (b: { x0: number; z0: number; x1: number; z1: number }, role: Cell["role"], use: Cell["use"], name: string, o: Partial<Cell> = {}) => { const k = pl.cell(b, role, use, h, { name, ...corr, ...o }); cells.push(k); return k; };
  const cw = spec.era === "victorian" || spec.era === "tudor" ? 2.2 : 1.9, X = cw / 2, Tw = 0.3;
  const home = dormState.home(), mine = home?.fac === fac, myDoor = mine ? "dorm" : !home && H ? "dorm:movein" : null;
  let myAt: [Cell, Side, number] | null = null;
  const wood = hallRoom(fac).wood;

  if (spec.style === "apartment") {
    // Townhouse: front door into the living / dining room, kitchen at the back, bathroom, the stair up to the bedrooms
    const L = add({ x0: -3.2, z0: -6.2, x1: 3.2, z1: 0 }, "room", "lounge", spec.lounge, { ext: "sw" });
    const K = add({ x0: -3.2, z0: -9.6, x1: 0.2, z1: -6.5 }, "room", "lounge", "Kitchen", { ext: "w", floor: { mat: "tile", color: "#c9c2b2" } });
    const B = add({ x0: 0.5, z0: -9.6, x1: 3.2, z1: -6.5 }, "room", "lounge", "Bathroom", bathF);
    pl.link(L, K, -1.5, 1.6, 2.1, "open"); pl.link(L, B, 1.85, 0.85, 2.05, "door");
    pl.closed(L, "s", 0, "Front door"); pl.closed(L, "e", -4.6, "Stairs up · bedrooms");
    myAt = [L, "e", -4.6];
    pl.render();
    kitchen(R, K, wood); bathroom(R, B, "apartment", 2);
    L.entry = { side: "s", u: 0, w: 1.0 };
    const F = frameFor(R, L);
    F.put(-1.2, -3.6, 2.2, 0.9, 0, () => sofa(R, 1.6, spec.seat), 0.1); F.put(-1.2, -2.6, 1.0, 0.5, 0, () => table(R, 1.0, 0.5, 0.42, wood), 0.2);
    for (const s of [-1, 1]) F.put(-1.2 + s * 1.35, -2.6, 0.9, 0.9, s * Math.PI / 2, () => sofa(R, 0.85, spec.seat), 0.05);
    F.put(1.6, -1.6, 1.6, 1.6, 0, () => { table(R, 0.95, 0.95, 0.75, wood); for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) R.b.at(Math.sin(a) * 0.62, 0, Math.cos(a) * 0.62, a + Math.PI, () => chair(R, wood, "#55606a")); }, 0.15);
    F.seal();
    for (const k of [L, K, B]) pl.lights(k, spec.lamp, 1.6, 3.4);
    R.exit([0, 0, -0.7], "Out the front door", back, 1.0);
    return { R, pl, spawn: [0, 0, -1.3], cells };
  }

  // the corridor (Low Rise / High Rise: the unit hall; suites: the suite corridor)
  const sigRoom = spec.sig === "skylounge" || spec.sig === "pspace" || spec.sig === "theatre";
  const Lc = spec.style === "cluster" ? 18 : 22;
  const C = add({ x0: -X, z0: -Lc, x1: X, z1: 0 }, "corridor", "lobby", spec.style === "cluster" ? "Unit hall" : "Corridor", { ext: sigRoom || spec.sig === "bridge" ? "" : "n" });
  C.entry = { side: "s", u: 0, w: 1.0 };
  pl.closed(C, "s", 0, spec.style === "cluster" ? "Stairs" : "Stairs · elevator");
  const W0 = -X - Tw, E0 = X + Tw;
  let bathC: Cell | null = null, clusterC: Cell | null = null;
  if (spec.style === "cluster" || spec.style === "pod" || spec.style === "suite") {
    // the cluster vestibule / pod / suite common room off the west side, its own bathroom behind it
    const V = add({ x0: W0 - 3.0, z0: -8.0, x1: W0, z1: -1.4 }, "room", "lounge", spec.style === "suite" ? "Suite common room" : spec.style === "pod" ? "Pod" : "Cluster", { ext: "" });
    pl.link(C, V, -4.7, 0.95, 2.1, "door");
    const B = add({ x0: W0 - 3.0, z0: -11.6, x1: W0, z1: -8.3 }, "room", "lounge", spec.style === "pod" ? "All-gender bathroom" : "Bathroom", bathF);
    pl.link(V, B, W0 - 1.5, 0.85, 2.05, "door");
    // bedroom doors around the cluster: a double, a triple, two singles (Low Rise) or the suite's bedrooms
    pl.closed(V, "w", -3.0, `${num}`); myAt = [V, "w", -3.0]; pl.closed(V, "w", -6.3, `${fl}${String(+num.slice(1) + 1).padStart(2, "0")}`);
    pl.closed(V, "s", W0 - 1.6, spec.style === "suite" ? "Bedroom" : `${fl}${String(+num.slice(1) + 2).padStart(2, "0")}`);
    clusterC = V; bathC = B;
  } else if (spec.bath === "communal" || spec.bath === "privacy") {
    bathC = add({ x0: W0 - 4.4, z0: -10.5, x1: W0, z1: -4.6 }, "room", "lounge", spec.bath === "privacy" ? "Bathroom (privacy option)" : "Bathroom", bathF);
    pl.link(C, bathC, -7.55, 0.95, 2.1, "door");
  }
  // lounge across the corridor
  const Lg = add({ x0: E0, z0: -10.6, x1: E0 + 6.2, z1: -3.6 }, "room", "lounge", spec.lounge, { ext: "e" });
  pl.link(C, Lg, -7.1, 1.6, 2.2, spec.era === "gothic" || spec.era === "tudor" ? "arch" : "open");
  // kitchen, study room, laundry where the hall has them: down whichever side of the corridor has more room left
  let K: Cell | null = null, St: Cell | null = null, La: Cell | null = null;
  const cur = { w: clusterC ? -11.9 : bathC ? -10.8 : -1.4, e: -10.9 };
  const side = (dep: number, wid: number, nm: string, o: Partial<Cell>): Cell | null => {
    const sd: "w" | "e" = cur.w >= cur.e ? "w" : "e";
    if (cur[sd] - dep < -Lc + 0.4) return null;
    const z1 = cur[sd], z0 = z1 - dep; cur[sd] = z0 - Tw;
    const k = add(sd === "w" ? { x0: W0 - wid, z0, x1: W0, z1 } : { x0: E0, z0, x1: E0 + wid, z1 }, "room", "lounge", nm, { ext: sd, ...o });
    pl.link(C, k, (z0 + z1) / 2, 0.95, 2.1, "door"); return k;
  };
  if (spec.kitchen) K = side(3.1, 3.4, "Kitchen", { floor: { mat: "tile", color: "#c9c2b2" } });
  if (spec.study) St = side(3.4, 3.8, "Study room", {});
  if (spec.laundry) La = side(3.4, 3.6, "Laundry", { floor: { mat: "tile", color: "#a8402a" }, ext: "" });
  // bedroom doors down both sides (yours on the east side near the stair, unless it is in the cluster)
  if (!myAt) { pl.closed(C, "e", -2.0, num); myAt = [C, "e", -2.0]; }
  // (never where another cell of the floor is on the other side of that wall)
  const busy = (sd: "w" | "e") => cells.filter((k) => k !== C && (sd === "w" ? Math.abs(k.x1 - W0) < 0.05 : Math.abs(k.x0 - E0) < 0.05)).flatMap((k) => { const out: number[] = []; for (let z = k.z1 + 0.6; z >= k.z0 - 0.6; z -= 0.5) out.push(z); return out; });
  doors(pl, C, "w", 0, -Lc, 3.3, +fl, +num.slice(1) + 1, [-2.0, ...busy("w")]);
  doors(pl, C, "e", 0, -Lc, 3.3, +fl, +num.slice(1) + 2, [-2.0, ...busy("e")]);
  if (spec.sig === "office") pl.closed(C, "w", -Lc + 1.6, "House Professor-Dean");
  if (spec.sig === "bridge") { const Bg = add({ x0: -X, z0: -Lc - 0.3 - 7, x1: X, z1: -Lc - 0.3 }, "corridor", "lobby", "Bridge to Kay Hall", { ext: "we", wall: { mat: "flat", color: "#e9e6de" } }); pl.link(C, Bg, 0, cw - 0.2, 2.3, "open"); pl.closed(Bg, "n", 0, "Kay Hall"); }
  if (sigRoom) pl.closed(C, "n", 0, spec.sig === "skylounge" ? "Skylounge" : spec.sig === "pspace" ? "P-Space" : "Theatre");
  // photographed bedroom doors (CKB): the kit door is parked out of sight and the oak one drawn in its place after render
  const fit = spec.fit, myDoors: { c: Cell; s: Side; u: number; label: string }[] = [];
  if (fit?.door) for (const k of cells) for (const d of k.doors) if (/^\d{3}$/.test(d.label)) { myDoors.push({ c: k, s: d.side, u: d.u, label: d.label }); d.label = ""; d.y = -50; }
  pl.render();
  if (fit?.door) for (const d of myDoors) put(R, d.c, d.s, d.u, () => dormDoor(R, fit.door!, { outside: true, plate: d.label }));
  if (fit) corridorFit(R, C, myDoors.filter((d) => d.c === C).map((d) => ({ s: d.s, u: d.u })), fit, h, fl, Lc);
  if (fit?.glassEnd && spec.sig === "bridge") { const Bg = cells.find((k) => k.name === "Bridge to Kay Hall"); if (Bg) put(R, Bg, "n", 0, () => { glassGrid(R, -X, -0.6, 0, 2.4); glassGrid(R, 0.6, X, 0, 2.4); glassGrid(R, -0.6, 0.6, 2.22, 2.4); }); }
  // ── furnish ──
  // a Mews pod's two all-gender bathrooms are single-user rooms (sink, toilet, shower), not a gang bath
  if (bathC) bathroom(R, bathC, spec.style === "pod" ? "cluster" : spec.bath, spec.bath === "privacy" ? 2 : 3);
  if (clusterC) {
    const F = frameFor(R, clusterC);
    if (spec.style === "suite") { F.put(0, -F.d + 1.3, 2.2, 0.9, 0, () => sofa(R, 1.8, spec.seat), 0.05); F.put(0, -F.d + 2.3, 1.0, 0.5, 0, () => table(R, 0.9, 0.5, 0.42, wood), 0.2); }
    else F.wall("back", 0, () => board(R, 0, 1.5, 0.9, 0.6, "cork", 5));
    F.seal();
  }
  lounge(R, P, Lg, spec);
  if (K) kitchen(R, K, wood);
  if (St) study(R, St, wood);
  if (La) laundry(R, La);
  // corridor: notice boards and a plant by the stair, a radiator / convector where an old corridor has windows
  const Fc = frameFor(R, C);
  if (Fc.wallFree("left", -1.0, 0.5)) Fc.wall("left", -1.0, () => board(R, 0, 1.45, 0.9, 0.7, "cork", 7));
  if (spec.era === "contemporary" || spec.era === "midcentury") Fc.put(X - 0.35, -Lc + 0.5, 0.5, 0.5, 0, () => plant(R, 1.1, 3), 0.05);
  Fc.seal();
  for (const k of cells) {
    // photographed corridors: a row of recessed round downlights down the middle of the ceiling
    if (fit?.downlights && k.role === "corridor") { const n = Math.max(1, Math.round((k.z1 - k.z0) / 2.4)); for (let i = 0; i < n; i++) downlight(R, (k.x0 + k.x1) / 2, k.y + k.h, k.z0 + ((i + 0.5) * (k.z1 - k.z0)) / n, 1.8); continue; }
    pl.lights(k, k.role === "corridor" ? spec.lamp : k === Lg ? (spec.era === "midcentury" ? "bar" : spec.lamp) : "disc", k.role === "corridor" ? 1.5 : 1.9, k.role === "corridor" ? 3.3 : 3.4);
  }
  R.exit([0, 0, -0.7], spec.style === "cluster" ? "Stairs down to the lobby" : "Stairs down to the lobby", back, 1.0);
  if (sigRoom) {
    const lab = spec.sig === "skylounge" ? "Up to the Skylounge" : spec.sig === "pspace" ? "Down to the P-Space" : "To the Risley Theatre";
    R.exit([0, 0, -Lc + 0.8], lab, "floor:sig", 1.0);
  }
  // your door
  if (myAt && myDoor) {
    const [k, s, u] = myAt, p: [number, number, number] = s === "e" ? [k.x1 - 0.6, 0, u] : s === "w" ? [k.x0 + 0.6, 0, u] : s === "s" ? [u, 0, k.z1 - 0.6] : [u, 0, k.z0 + 0.6];
    R.exit(p, mine ? `Your room · ${num}` : `Move in: room ${num}`, myDoor, 0.9);
  }
  return { R, pl, spawn: [0, 0, -1.4], cells };
}

/** The signature space (Skylounge, P-Space, Risley Theatre). */
function signature(c: Ctx, spec: FloorSpec, fac: string): Built {
  const P = makeProfile(c, "residence"); P.era = spec.era; P.theme = themeOf(c, spec.era, P.r); P.theme.radiators = false;
  const H = hallOf(fac), name = H?.name ?? c.name;
  const sky = spec.sig === "skylounge", jam = spec.sig === "pspace", ht = sky ? 3.0 : jam ? 3.6 : 6.0;
  P.storeyH = ht + 0.35; P.theme.storeyH = P.storeyH; P.win = sky ? { w: 2.6, h: 1.9, sill: 0.6, spacing: 3.0 } : { w: 1.3, h: 2.6, sill: 2.2, spacing: 3.2 };
  const title = sky ? "Skylounge" : jam ? "P-Space" : "Risley Theatre";
  const R = new Room({ people: true, id: `${fac || "dev"}:floor:sig`, title, crumbs: [`${(H?.campus ?? "North").toUpperCase()} CAMPUS`, name.toUpperCase()], quality: c.quality, bg: "#14110d", ambDay: [0.38, 0.37, 0.35], ambNight: [0.05, 0.05, 0.06], tess: 0.7, aoDist: 1.6 });
  const pl = new Plan(R, P), cells: Cell[] = [];
  const S = pl.cell({ x0: -7, z0: -11, x1: 7, z1: 0 }, "hall", "lounge", ht, { name: title, ext: sky ? "nwe" : jam ? "" : "we", floor: sky ? { mat: "carpet", color: "#3f4a5a" } : jam ? { mat: "planks", color: "#3a3430" } : { mat: "planks", color: "#6e4b2e" }, wall: sky ? { mat: "cmu", color: "#e6e3da" } : jam ? { mat: "flat", color: "#2a2a2c" } : { mat: "concrete", color: "#d9ccb2" }, ceil: jam ? { mat: "flat", color: "#1f1f21" } : { mat: "flat", color: "#efe9dc" }, ceilFeature: jam ? "exposed" : spec.sig === "theatre" ? "beams" : "plain", dado: spec.sig === "theatre" ? { h: 1.2, mat: "grain", color: "#4e3220" } : null });
  cells.push(S); pl.closed(S, "s", 0, "Stairs"); pl.render();
  const F = frameFor(R, S), t = P.theme;
  if (sky) {
    // couches and lounge chairs at the windows, a TV, a ping-pong table (SCL photos of the Jameson Skylounge)
    F.put(-3.5, -8.6, 2.4, 0.9, 0, () => sofa(R, 2.2, spec.seat), 0.05); F.put(3.5, -8.6, 2.4, 0.9, 0, () => sofa(R, 2.2, spec.seat), 0.05);
    for (const x of [-4.8, -2.2, 2.2, 4.8]) F.put(x, -6.8, 0.95, 0.9, Math.PI, () => sofa(R, 0.9, "#2f4a7a"), 0.05);
    F.put(0, -4.2, 3.0, 1.8, 0, () => pingpong(R), 0.6);
    F.wall("left", -3.0, () => tv(R, 1.4));
  } else if (jam) {
    // the stage, a lighting bar, the glass recording booth in the corner and the drum room door
    F.put(0, -F.d + 1.5, 6.0, 3.0, 0, () => R.b.at(0, 0, 1.5, 0, () => stage(R, 6, 3, 0.4, { mat: "planks", color: "#2a2420" })), 0.1);
    R.b.color("#2b2d2f"); R.b.box(R.flat, -4, ht - 0.5, -7.2, 4, ht - 0.42, -7.1);
    pl.closed(S, "e", -2.5, "Drum room"); pl.closed(S, "w", -2.5, "Recording booth");
    for (const x of [-2.4, -1.2, 0, 1.2, 2.4]) for (const z of [-4.8, -3.8]) F.put(x, z, 0.5, 0.5, Math.PI, () => chair(R, "#2b2d2f", "#7a2a5a"), 0.05);
    F.wall("left", -6.5, () => piano(R));
  } else {
    // a small proscenium stage at the north end, rows of chairs on the flat floor
    F.put(0, -F.d + 1.6, 8.0, 3.2, 0, () => R.b.at(0, 0, 1.6, 0, () => stage(R, 8, 3.2, 0.75, { mat: "planks", color: "#4a3323" }, { curtain: "#6b1f22", arch: 4.2 })), 0.1);
    for (let r = 0; r < 5; r++) for (let i = -4; i <= 4; i++) if (i !== 0) F.put(i * 0.62, -5.8 + r * 0.95, 0.5, 0.5, Math.PI, () => chair(R, t.wood, "#6b1f22"), 0.02);
  }
  F.seal();
  pl.lights(S, jam ? "disc" : sky ? "bar" : "lantern", jam ? 1.4 : 2.0, 3.6);
  R.exit([0, 0, -0.7], "Back to the corridor", "floor", 1.0);
  return { R, pl, spawn: [0, 0, -1.4], cells };
}

export function buildHallFloor(c: Ctx, room: string, back: string): InteriorHandle {
  const fac = c.rec.fac ?? "", spec = hallFloor(fac), sig = room === "floor:sig" && (spec.sig === "skylounge" || spec.sig === "pspace" || spec.sig === "theatre");
  const B = sig ? signature(c, spec, fac) : plan(c, spec, fac, back);
  const H = hallOf(fac);
  for (const f of spec.facts) B.R.fact(H?.name ?? c.name, f);
  if (!sig && spec.laundryNote && !spec.laundry) B.R.fact("Laundry", spec.laundryNote);
  const h = B.R.finish({ pos: B.spawn, ry: 0 }); h.title = B.R.o.title;
  return h;
}
