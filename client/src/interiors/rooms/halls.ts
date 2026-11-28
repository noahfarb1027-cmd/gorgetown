/** Big rooms: Barton Hall (1001), Lynah Rink (2613), Helen Newman pool (2616), Morrison Dining (3221). */
import { LINKS, linkId } from "./links";
import { swipeStand, dishReturn, trayStand, queue } from "./eatery";
import { markEatery, stand } from "../kit/life";
import * as THREE from "three";
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import type { MatDef } from "../kit/builder";
import { rect, put, door, win, plaque, bench, table, chair, counter, pendant, rug, segL, boxL, railing, column, stair, type Opening, type Surf, type Col } from "../kit/parts";

/** Barrel-vault ceiling spanning x0..x1, running along z. */
function barrel(R: Room, x0: number, x1: number, z0: number, z1: number, y: number, rise: number, s: Surf, nu = 24) {
  R.b.color(s.color); const w = x1 - x0;
  R.b.grid(R.mat(s.mat), nu, Math.max(1, Math.round((z1 - z0) / 4)), (u, v) => { const g = Math.cos(Math.PI * u) * rise * Math.PI / w, l = Math.hypot(g, 1); return [x0 + w * u, y + Math.sin(Math.PI * u) * rise, z0 + (z1 - z0) * v, g / l, -1 / l, 0]; });
}
/** Arched rib (truss) across x at depth z following the barrel, with a lower chord offset. */
function rib(R: Room, x0: number, x1: number, z: number, y: number, rise: number, color: Col, depth = 1.2, n = 14) {
  const b = R.b, f = R.flat, w = x1 - x0; b.color(color);
  const P = (u: number, d: number): [number, number, number] => [x0 + w * (0.02 + 0.96 * u), y + Math.sin(Math.PI * u) * rise - 0.1 - d * (0.35 + 0.65 * Math.sin(Math.PI * u)), z];
  for (let i = 0; i < n; i++) { const a = i / n, c = (i + 1) / n; b.beam(f, P(a, 0), P(c, 0), 0.22, 0.22); b.beam(f, P(a, depth), P(c, depth), 0.2, 0.2); b.beam(f, P(a, depth), P(c, 0), 0.1, 0.1); b.beam(f, P(c, 0), P(c, depth), 0.1, 0.1); }
}
/** Stadium-shaped band (track / rink lines) on the floor. */
function oval(R: Room, mat: MatDef, zc: number, L: number, r0: number, r1: number, y: number, n = 96) {
  R.b.grid(mat, n, 1, (u, v) => { const r = r0 + (r1 - r0) * v; let x: number, z: number;
    if (u < 0.25) { x = r; z = zc + L / 2 - L * (u / 0.25); } else if (u < 0.5) { const a = ((u - 0.25) / 0.25) * Math.PI; x = r * Math.cos(a); z = zc - L / 2 - r * Math.sin(a); }
    else if (u < 0.75) { x = -r; z = zc - L / 2 + L * ((u - 0.5) / 0.25); } else { const a = Math.PI + ((u - 0.75) / 0.25) * Math.PI; x = r * Math.cos(a); z = zc + L / 2 - r * Math.sin(a); }
    return [x, y, z, 0, 1, 0]; }, true);
}
/** Stepped stands rising away from the room centre: local frame, front edge on z = 0 rising toward −z, x = 0..len. */
function stands(R: Room, len: number, rows: number, color: Col, seat: Col, y0 = 0.6) {
  const b = R.b;
  for (let i = 0; i < rows; i++) { const y = y0 + i * 0.42; b.color(color); b.box(R.mat("concrete"), 0, 0, -(i + 1) * 0.85, len, y, -i * 0.85, "YZxX"); b.color(seat); b.box(R.flat, 0.2, y, -(i + 1) * 0.85 + 0.08, len - 0.2, y + 0.42 * 0.55, -(i + 1) * 0.85 + 0.45, "YZxX");
    const p = b.world(0, y, -(i + 1) * 0.85), q = b.world(len, y, -i * 0.85); R.space.floor(Math.min(p[0], q[0]), Math.min(p[2], q[2]), Math.max(p[0], q[0]), Math.max(p[2], q[2]), p[1]);
    boxL(R, len / 2, -(i + 0.5) * 0.85, len, 0.85, -1, y - 0.42); // the stepped mass is solid for anyone more than a step below
    if (i === rows - 1) { b.color(color, 0.8); b.box(R.mat("concrete"), 0, 0, -(i + 1) * 0.85 - 0.01, len, y, -(i + 1) * 0.85, "z"); } }
  segL(R, 0, 0.05, len, 0.05, 0.1, 0, y0 + 0.2);
}
function scoreboard(R: Room, x: number, y: number, z: number, ry: number) {
  R.b.at(x, 0, z, ry, () => { R.b.color("#1c1f22"); R.b.box(R.flat, -2.4, y - 0.9, -0.2, 2.4, y + 0.9, 0, "xXyYZ"); plaque(R, [["HOME      PERIOD      GUEST", 0.55], ["0       20:00       0", 1.3]], 0, y, 1.5, { font: "sans", bold: true, px: 52, ink: "#ffb43a", bg: "#131517" }, null); });
}

export function barton(c: Ctx): InteriorHandle {
  const R = new Room({ id: "1001:hall", title: "Barton Hall", crumbs: ["CENTRAL CAMPUS", "BARTON HALL"], quality: c.quality, bg: "#11100e", fog: ["#b9b6ac", 60, 260], ambDay: [0.42, 0.42, 0.42], ambNight: [0.06, 0.06, 0.075], tess: 3, aoDist: 3, ao: 0.6, cell: 0.6 });
  const b = R.b, X = 34, Z = -112, EH = 9, RISE = 13, S = { x0: -X, z0: Z, x1: X, z1: 0 }, wall: Surf = { mat: "brick", color: "#cdbb9c" }, steel = "#59646b";
  const hi: Opening[] = []; for (let z = -8; z > Z + 4; z -= 12) hi.push({ u: z, w: 5, y0: 4.2, y1: 7.6 });
  const end: Opening[] = [-18, -9, 0, 9, 18].map((u) => ({ u, w: 5.5, y0: u ? 3.4 : 3.4, y1: 9 }));
  rect(R, { ...S, h: EH, wall, dado: { h: 2.6, mat: "brick", color: "#a8946f" }, floor: { mat: "flat", color: "#4f7a6c" }, ceil: null, w: hi, e: hi, n: end, s: [{ u: 0, w: 2.6, y1: 2.6 }, ...end.filter((o) => o.u)], reveal: 0.6 });
  put(R, S, "s", 0, () => door(R, 2.6, 2.6, { exit: true, color: "#4a3323", frame: "#cfc4aa", depth: 0.6 })); R.exit([0, 0, -0.9], "Exit to Garden Avenue");
  // the tunnel to Teagle Hall (connections.json: Teagle W ↔ Barton E, below grade)
  put(R, S, "s", -26, () => { door(R, 1.8, 2.4, { color: "#59646b", frame: "#3a3d40", label: "Tunnel · Teagle Hall" }); });
  { const l = LINKS["1001:hall"][0]; R.exit([-26, 0, -0.9], l.label, linkId(l, "1001"), 1.2); }
  for (const s of "we") for (const o of hi) put(R, S, s, o.u, () => win(R, 5, 3.4, 4.2, { depth: 0.6, frame: "#59646b", nx: 6, ny: 3, k: 0.9 }));
  for (const s of "ns") for (const o of end) { if (s === "s" && !o.u) continue; put(R, S, s, o.u, () => win(R, 5.5, 5.6, 3.4, { depth: 0.6, frame: "#59646b", nx: 6, ny: 5, k: 0.9 })); }
  // end gables + arched roof with steel trusses
  for (const s of "ns") put(R, S, s, 0, () => { b.color(wall.color); const m = R.mat(wall.mat), n = 20; for (let i = 0; i < n; i++) { const a = i / n, d = (i + 1) / n, xa = -X + 2 * X * a, xb = -X + 2 * X * d; b.quad(m, [xa, EH, 0], [xb, EH, 0], [xb, EH + Math.sin(Math.PI * d) * RISE, 0], [xa, EH + Math.sin(Math.PI * a) * RISE, 0]); }
    b.glow([1.5, 1.7, 2.0], [0.035, 0.05, 0.1]); for (const u of [-16, -8, 0, 8, 16]) b.box(R.flat, u - 2.6, EH + 1.2, 0.02, u + 2.6, EH + 4 + (Math.abs(u) < 10 ? 4 : 0), 0.03, "Z"); b.glow(null);
    b.color(steel); for (const u of [-16, -8, 0, 8, 16]) for (let k = -2; k <= 2; k++) b.box(R.flat, u + k * 0.9 - 0.04, EH + 1.2, 0.03, u + k * 0.9 + 0.04, EH + 4 + (Math.abs(u) < 10 ? 4 : 0), 0.06, "Z");
    for (const u of [-16, -8, 0, 8, 16]) R.daylight([u, EH + 4, 0.2], [0, 0, 1], 5.2, 5, 0.8, false); });
  barrel(R, -X, X, Z, 0, EH, RISE, { mat: "planks", color: "#c9c2b0" }, 28);
  for (let z = -8; z > Z; z -= 12) rib(R, -X, X, z, EH, RISE, steel, 1.6, 16);
  // 200 m track: 6 lanes around an infield of courts
  const zc = -58, L = 43.5, r0 = 18, lw = 1.07, dc = R.mat("decal");
  b.occ = false; b.color("#9c3d32"); oval(R, dc, zc, L, r0, r0 + lw * 6, 0.006);
  b.color("#f1ede2"); for (let i = 0; i <= 6; i++) oval(R, dc, zc, L, r0 + i * lw - 0.03, r0 + i * lw + 0.03, 0.012);
  b.box(dc, r0, 0.014, zc - 0.05, r0 + lw * 6, 0.015, zc + 0.05, "Y");
  for (const z of [zc - 14, zc + 14]) { b.color("#c79a5e"); b.box(R.mat("decal"), -8, 0.006, z - 12, 8, 0.007, z + 12, "Y"); b.color("#f1ede2"); for (const [x0, z0, x1, z1] of [[-7.5, -11.5, 7.5, -11.4], [-7.5, 11.4, 7.5, 11.5], [-7.5, -11.5, -7.4, 11.5], [7.4, -11.5, 7.5, 11.5], [-7.5, -0.05, 7.5, 0.05]]) b.box(dc, x0, 0.012, z + z0, x1, 0.013, z + z1, "Y"); }
  b.occ = true;
  b.at(X - 0.5, 0, -30, -Math.PI / 2, () => stands(R, 56, 6, "#8f8c84", "#7a2a24")); b.at(-X + 0.5, 0, -86, Math.PI / 2, () => stands(R, 56, 6, "#8f8c84", "#7a2a24"));
  put(R, S, "s", -8, () => plaque(R, [["BARTON HALL", 1.3], "Drill hall · built 1915", "200-metre indoor track"], 0, 2.0, 0.9, { px: 46, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }));
  put(R, S, "s", 8, () => bench(R, 4, "#6a4a30"));
  for (let z = -14; z > Z; z -= 24) for (const x of [-20, 0, 20]) pendant(R, x, EH + Math.sin(Math.PI * (x + X) / (2 * X)) * RISE - 1.8, z, 1.2, "shade", 60, 45, "#fff3dc", steel);
  R.hotspot("run400", [r0 + lw * 3, 0, zc + 1.5], "Run the 400", 3.2);
  R.fact("Barton Hall", "Built in 1915 for military training, Barton is one of Cornell's first Collegiate Gothic buildings: plain, thick-walled and deliberately militaristic. Its drill floor now holds a 200-metre indoor track.");
  return R.finish({ pos: [0, 0, -2.6], ry: 0 });
}

export function lynah(c: Ctx): InteriorHandle {
  const R = new Room({ id: "2613:rink", title: "Lynah Rink", crumbs: ["ATHLETICS", "LYNAH RINK"], quality: c.quality, bg: "#0f0f10", ambDay: [0.4, 0.41, 0.43], ambNight: [0.07, 0.07, 0.085], tess: 2.2, aoDist: 2.4, ao: 0.6, cell: 0.45 });
  const b = R.b, f = R.flat, X = 24, Z = -78, EH = 5.5, RISE = 8.5, S = { x0: -X, z0: Z, x1: X, z1: 0 }, wall: Surf = { mat: "cmu", color: "#dedbd0" };
  rect(R, { ...S, h: EH, wall, dado: { h: 1.4, mat: "cmu", color: "#9c2f2a" }, floor: { mat: "concrete", color: "#8d8e8a" }, ceil: null, s: [{ u: 0, w: 2.4, y1: 2.5 }] });
  put(R, S, "s", 0, () => door(R, 2.4, 2.5, { exit: true, color: "#7a2a24", frame: "#3a3d40" })); R.exit([0, 0, -0.9], "Exit to campus");
  // the corridor east to Bartels Hall
  put(R, S, "s", 17, () => { door(R, 1.8, 2.4, { color: "#7a2a24", frame: "#3a3d40", label: "Bartels Hall" }); });
  { const l = LINKS["2613:rink"][0]; R.exit([17, 0, -0.9], l.label, linkId(l, "2613"), 1.2); }
  for (const s of "ns") put(R, S, s, 0, () => { b.color(wall.color); const m = R.mat(wall.mat), n = 16; for (let i = 0; i < n; i++) { const a = i / n, d = (i + 1) / n; b.quad(m, [-X + 2 * X * a, EH, 0], [-X + 2 * X * d, EH, 0], [-X + 2 * X * d, EH + Math.sin(Math.PI * d) * RISE, 0], [-X + 2 * X * a, EH + Math.sin(Math.PI * a) * RISE, 0]); } });
  barrel(R, -X, X, Z, 0, EH, RISE, { mat: "planks", color: "#b08d62" }, 24);
  for (let z = -6; z > Z; z -= 8) rib(R, -X, X, z, EH, RISE, "#6a4a30", 0.7, 14);
  // ice sheet 61 × 26 m with chamfered corners
  const ix = 13, iz0 = -70, iz1 = -9, ch = 5, ice = R.mat("ice"), dc = R.mat("decal");
  b.color("#eef4f8"); b.box(ice, -ix, 0, iz0, ix, 0.02, iz1, "Y");
  b.occ = false; b.color("#c2332d"); b.box(dc, -ix, 0.026, -39.65, ix, 0.027, -39.35, "Y"); for (const z of [iz0 + 3.4, iz1 - 3.4]) b.box(dc, -ix, 0.026, z - 0.03, ix, 0.027, z + 0.03, "Y");
  b.color("#2c56a8"); for (const z of [-47.1, -31.9]) b.box(dc, -ix, 0.026, z - 0.15, ix, 0.027, z + 0.15, "Y");
  const ring = (x: number, z: number, r: number, col: Col) => { b.color(col); b.grid(dc, 28, 1, (u, v) => { const a = u * Math.PI * 2, rr = r - 0.05 + v * 0.1; return [x + Math.cos(a) * rr, 0.028, z - Math.sin(a) * rr, 0, 1, 0]; }, false); };
  ring(0, -39.5, 4.5, "#2c56a8"); for (const z of [iz0 + 9.4, iz1 - 9.4]) for (const x of [-6.7, 6.7]) ring(x, z, 4.5, "#c2332d");
  b.occ = true;
  // boards + glass (gate at the south end), goals
  const pts: [number, number][] = [[-0.9, iz1], [-ix + ch, iz1], [-ix, iz1 - ch], [-ix, iz0 + ch], [-ix + ch, iz0], [ix - ch, iz0], [ix, iz0 + ch], [ix, iz1 - ch], [ix - ch, iz1], [0.9, iz1]];
  for (let i = 0; i < pts.length - 1; i++) { const p = pts[i], q = pts[i + 1], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    b.at(p[0], 0, p[1], Math.atan2(-(q[1] - p[1]), q[0] - p[0]), () => { b.color("#f4f4f0"); b.box(f, 0, 0.2, -0.06, len, 1.07, 0.06, "zZ"); b.color("#e0b62a"); b.box(f, 0, 0, -0.07, len, 0.2, 0.07, "zZ"); b.color("#b5332e"); b.box(f, 0, 1.07, -0.08, len, 1.12, 0.08);
      b.color("#cfe3ea"); b.quad(R.mat("glass"), [0, 1.12, 0], [len, 1.12, 0], [len, 2.6, 0], [0, 2.6, 0], undefined, 99); b.occ = false; b.color("#9a9da0"); for (let x = 0; x <= len + 0.01; x += Math.max(1.5, len / Math.round(len / 2.4))) b.box(f, x - 0.02, 1.12, -0.02, x + 0.02, 2.6, 0.02, "xXzZ"); b.occ = true;
      segL(R, 0, 0, len, 0, 0.14, 0, 2.6); }); }
  for (const s of [1, -1]) b.at(0, 0, s > 0 ? iz1 - 3.4 : iz0 + 3.4, s > 0 ? Math.PI : 0, () => { b.occ = false; b.color("#c2332d"); for (const x of [-0.92, 0.92]) b.tube(f, [x, 0, 0], [x, 1.22, 0], 0.03, 6); b.tube(f, [-0.92, 1.22, 0], [0.92, 1.22, 0], 0.03, 6); b.color("#e9e9e4"); b.quad(R.mat("lace"), [-0.92, 0, -0.9], [0.92, 0, -0.9], [0.92, 1.22, -0.3], [-0.92, 1.22, -0.3], [0, 0, 2, 1], 9); b.occ = true; boxL(R, 0, -0.45, 1.95, 1.0, 0, 1.25); });
  // stands on both sides, team benches, scoreboard
  b.at(ix + 1.6, 0, iz0 + 4, -Math.PI / 2, () => stands(R, 53, 8, "#8f8c84", "#b5332e", 1.1)); b.at(-ix - 1.6, 0, iz1 - 4, Math.PI / 2, () => stands(R, 53, 8, "#8f8c84", "#b5332e", 1.1));
  scoreboard(R, 0, 7.4, Z + 0.3, 0);
  b.color("#1c1f22"); b.cbox(f, 0, 10.2, -39.5, 3, 1.6, 3); b.occ = false; b.tube(f, [0, 11, -39.5], [0, 13.6, -39.5], 0.05, 6); b.occ = true;
  put(R, S, "s", -7, () => plaque(R, [["LYNAH RINK", 1.3], "Home ice since 1957"], 0, 2.2, 0.75, { font: "sans", bold: true, px: 46, ink: "#ffffff", bg: "#9c2f2a" }, null));
  put(R, S, "s", 7, () => bench(R, 4, "#6a4a30"));
  for (let z = -10; z > Z; z -= 14.5) for (const x of [-11, 0, 11]) pendant(R, x, EH + Math.sin(Math.PI * (x + X) / (2 * X)) * RISE - 1.2, z, 0.8, "shade", 34, 30, "#f4f8ff", "#3a3d40");
  R.hotspot("shootout", [0, 0, -39.5], "Take a shootout", 3);
  R.fact("Lynah Rink", "Cornell's hockey rink opened in 1957 and is named for James Lynah, Class of 1905, a former director of athletics. The arched roof gives the building its Quonset-hut profile.");
  return R.finish({ pos: [0, 0, -2.6], ry: 0 });
}

export function newmanPool(c: Ctx): InteriorHandle {
  const R = new Room({ id: "2616:pool", title: "Helen Newman Pool", crumbs: ["NORTH CAMPUS", "HELEN NEWMAN HALL"], quality: c.quality, bg: "#0e1012", ambDay: [0.44, 0.46, 0.48], ambNight: [0.07, 0.075, 0.09], tess: 1.1, aoDist: 1.8, ao: 0.6 });
  const b = R.b, f = R.flat, S = { x0: -12, z0: -34, x1: 12, z1: 0 }, H = 7, px = 6.86, pz0 = -29, pz1 = pz0 + 22.86, tile = R.mat("tile");
  const wOps: Opening[] = [-28, -22, -16, -10].map((u) => ({ u, w: 4.4, y0: 1.2, y1: 5.6 }));
  rect(R, { ...S, h: H, wall: { mat: "tile", color: "#e3ebe8" }, dado: { h: 1.2, mat: "tile", color: "#5d9aa6" }, ceil: { mat: "planks", color: "#c9a878" }, w: wOps, s: [{ u: -8, w: 1.9, y1: 2.4 }] });
  put(R, S, "s", -8, () => door(R, 1.9, 2.4, { exit: true, color: "#56707a", frame: "#3a3d40" })); R.exit([-8, 0, -0.8], "Exit to campus");
  for (const o of wOps) put(R, S, "w", o.u, () => win(R, 4.4, 4.4, 1.2, { frame: "#8f9499", nx: 4, ny: 3, k: 0.9 }));
  // deck (around the basin), basin, water
  b.color("#d9d3c2"); for (const [x0, z0, x1, z1] of [[-12, -34, 12, pz0], [-12, pz1, 12, 0], [-12, pz0, -px, pz1], [px, pz0, 12, pz1]]) b.quad(tile, [x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]);
  R.space.floor(-12, -34, 12, 0, 0); R.space.box(-px, pz0, px, pz1, -1, 1);
  const dS = -1.1, dD = -3.4, bot = (z: number) => dD + (dS - dD) * Math.min(1, Math.max(0, (z - (pz0 + 6)) / 10));
  b.recvAO = false; b.color("#7fc4d2"); b.grid(tile, 6, 12, (u, v) => { const z = pz1 - (pz1 - pz0) * v; return [-px + 2 * px * u, bot(z), z, 0, 1, 0]; });
  b.color("#8fd0dc"); b.quad(tile, [-px, dD, pz0], [px, dD, pz0], [px, 0, pz0], [-px, 0, pz0]); b.quad(tile, [px, dS, pz1], [-px, dS, pz1], [-px, 0, pz1], [px, 0, pz1]);
  b.quad(tile, [-px, dD, pz1], [-px, dD, pz0], [-px, 0, pz0], [-px, 0, pz1]); b.quad(tile, [px, dD, pz0], [px, dD, pz1], [px, 0, pz1], [px, 0, pz0]);
  b.occ = false; b.color("#1f3f6a"); for (let i = 0; i < 6; i++) { const x = -px + (i + 0.5) * (2 * px / 6); b.grid(R.mat("decal"), 1, 12, (u, v) => { const z = pz1 - 2 - (pz1 - pz0 - 4) * v; return [x - 0.13 + 0.26 * u, bot(z) + 0.02, z, 0, 1, 0]; }); }
  b.color("#9fe0ea"); b.quad(R.mat("water"), [-px, -0.22, pz1], [px, -0.22, pz1], [px, -0.22, pz0], [-px, -0.22, pz0], undefined, 2);
  for (let i = 1; i < 6; i++) { const x = -px + i * (2 * px / 6); for (let k = 0; k < 38; k++) { b.color(k % 4 < 2 ? "#f1f1ee" : i % 2 ? "#2c56a8" : "#c2332d"); b.box(f, x - 0.06, -0.25, pz0 + 0.1 + k * 0.6, x + 0.06, -0.13, pz0 + 0.62 + k * 0.6, "xXY"); } }
  b.recvAO = true;
  // starting blocks at the deep end, lifeguard chair, bleachers, flags, markings
  for (let i = 0; i < 6; i++) { const x = -px + (i + 0.5) * (2 * px / 6); b.color("#d9dcdc"); b.box(f, x - 0.3, 0, pz0 - 0.75, x + 0.3, 0.55, pz0 - 0.1, "xXzZ"); b.color("#2c56a8"); b.box(f, x - 0.32, 0.55, pz0 - 0.78, x + 0.32, 0.62, pz0 - 0.05);
    b.at(x, 0, pz0 - 0.4, 0, () => plaque(R, `${i + 1}`, 0, 0.3, 0.3, { font: "sans", bold: true, px: 60, ink: "#ffffff", bg: "#2c56a8", pad: 20 }, null)); R.space.box(x - 0.3, pz0 - 0.75, x + 0.3, pz0 - 0.1, 0, 0.6); }
  b.at(px + 1.5, 0, -16, -Math.PI / 2, () => { b.occ = false; b.color("#e9e9e4"); for (const sx of [-0.4, 0.4]) { b.tube(f, [sx, 0, 0.5], [sx * 0.8, 1.9, 0.1], 0.03, 6); b.tube(f, [sx, 0, -0.4], [sx * 0.8, 2.6, -0.2], 0.03, 6); for (let k = 1; k < 5; k++) b.box(f, -0.36, k * 0.36, 0.5 - k * 0.08, 0.36, k * 0.36 + 0.03, 0.56 - k * 0.08); }
    b.occ = true; b.color("#c2332d"); b.box(f, -0.36, 1.9, -0.3, 0.36, 1.96, 0.2); b.box(f, -0.36, 1.96, -0.3, 0.36, 2.55, -0.24); boxL(R, 0, 0.05, 0.9, 1.0, 0, 2); });
  b.at(11.6, 0, -6, -Math.PI / 2, () => stands(R, 20, 4, "#b9b6ac", "#5d9aa6", 0.45));
  for (const z of [pz0 + 5, pz1 - 5]) { b.occ = false; b.color("#3a3d40"); b.box(f, -px - 1, 2.6, z - 0.01, px + 1, 2.62, z + 0.01); for (let k = 0; k < 28; k++) { b.color(["#c2332d", "#f1f1ee", "#2c56a8"][k % 3]); const x = -px + 0.25 + k * 0.5; b.tri(R.mat("flatDS"), [x - 0.18, 2.6, z], [x + 0.18, 2.6, z], [x, 2.25, z]); } b.occ = true;
    for (const sx of [-1, 1]) { b.color("#9a9da0"); b.cbox(f, sx * (px + 1), 1.3, z, 0.06, 2.6, 0.06, "xXzZ"); R.space.circle(sx * (px + 1), z, 0.06, -1, 2.7); } }
  const mk = (t: string, x: number, z: number) => { const lb = R.label(t, { font: "sans", bold: true, px: 44, ink: "#1d1f21", bg: "#f1ede2", pad: 12 }); b.at(x, 0.012, z, 0, () => { b.push(new THREE.Matrix4().makeRotationX(-Math.PI / 2)); R.sign(lb, 0, 0, 0, 0.26); b.pop(); }); };
  mk("DEEP END · NO DIVING FROM THE SIDE", 0, pz0 - 1.6); mk("SHALLOW END", 0, pz1 + 0.7);
  put(R, S, "n", 0, () => { b.color("#1c1f22"); b.box(f, -1.6, 3.6, 0, 1.6, 4.8, 0.12, "xXyYZ"); plaque(R, [["LANE  TIME", 0.6], ["—  0:00.00", 1.2]], 0, 4.2, 1.0, { font: "sans", bold: true, px: 50, ink: "#ffb43a", bg: "#131517" }, null); });
  put(R, S, "e", -2.6, () => plaque(R, [["SWIM TEST", 1.3], "Every Cornell undergraduate", "must pass a swim test to graduate"], 0, 2.0, 0.85, { font: "sans", px: 42, ink: "#ffffff", bg: "#2c56a8", gap: 0.45 }, null));
  put(R, S, "s", 2, () => plaque(R, [["Helen Newman Hall", 1.25], "Built 1963"], 0, 1.9, 0.5, { font: "sans", px: 42, ink: "#1d1f21", bg: "#e3ebe8", border: "#1d1f21" }, null));
  put(R, S, "s", 7, () => bench(R, 3, "#c9a878"));
  for (const z of [-28, -19, -10, -3]) for (const x of [-7.5, 0, 7.5]) pendant(R, x, H, z, 2.2, "bar", 7, 13, "#f4f8ff");
  R.hotspot("swimtest", [0, 0, pz1 + 1.4], "Take the Swim Test", 2.4);
  R.fact("The swim test", "Every Cornell undergraduate must pass a swim test to graduate.");
  R.fact("Helen Newman Hall", "Built in 1963 on the shore of Beebe Lake.");
  return R.finish({ pos: [-8, 0, -2.4], ry: -0.5 });
}

export function morrisonDining(c: Ctx): InteriorHandle {
  // Morrison Dining (data/interiors/3221.json): a two-level food hall laid out like a city street — the stations line
  // the double-height "street" on the east, a mezzanine wraps the west and north sides (seating, the glazed
  // semi-private dining room), long community tables, high-tops and banquettes below.
  const R = new Room({ id: "3221:dining", title: "Morrison Dining", crumbs: ["NORTH CAMPUS", "TONI MORRISON HALL"], quality: c.quality, bg: "#101010", ambDay: [0.42, 0.42, 0.41], ambNight: [0.06, 0.06, 0.07], tess: 1.15, aoDist: 1.6 });
  const b = R.b, f = R.flat, S = { x0: -16, z0: -32, x1: 16, z1: 0 }, H = 9.0, MY = 4.5, wood = "#c9a271", dark = "#2f3336";
  const MW = -9.5, MN = -27.5; // mezzanine inner edges: west strip x < MW, north strip z < MN
  const wU = [-27.5, -20.5, -13.5, -6.5], nU = [-10.5, -3.5];
  const lv = (u: number): Opening[] => [{ u, w: 6, y0: 0.35, y1: 3.9 }, { u, w: 6, y0: MY + 0.5, y1: H - 0.6 }];
  rect(R, { ...S, h: H, wall: { mat: "flat", color: "#f0efea" }, floor: { mat: "tileBig", color: "#b3b0a6" }, ceil: { mat: "planks", color: "#d2b183" }, w: wU.flatMap(lv), n: nU.flatMap(lv), s: [{ u: -6, w: 2.4, y1: 2.6 }] });
  put(R, S, "s", -6, () => door(R, 2.4, 2.6, { exit: true, color: dark, frame: dark })); R.exit([-6, 0, -0.9], "Exit to North Campus");
  for (const u of wU) put(R, S, "w", u, () => { win(R, 6, 3.55, 0.35, { frame: dark, nx: 4, ny: 2, k: 0.8 }); win(R, 6, H - 0.6 - MY - 0.5, MY + 0.5, { frame: dark, nx: 4, ny: 2, k: 0.6, sun: false }); });
  for (const u of nU) put(R, S, "n", u, () => { win(R, 6, 3.55, 0.35, { frame: dark, nx: 4, ny: 2, k: 0.8 }); win(R, 6, H - 0.6 - MY - 0.5, MY + 0.5, { frame: dark, nx: 4, ny: 2, k: 0.6, sun: false }); });
  // ── mezzanine: west strip + north strip, oak-faced slab edge, glass balustrade on steel posts ──
  const slab = (x0: number, z0: number, x1: number, z1: number) => { b.color("#e4e1d8"); b.box(R.mat("concrete"), x0, MY - 0.4, z0, x1, MY - 0.02, z1, "yxXzZ"); b.color("#8a6a48"); b.box(R.mat("planks"), x0, MY - 0.02, z0, x1, MY, z1, "Y"); R.space.floor(x0, z0, x1, z1, MY); };
  const glassRail = (xa: number, za: number, xb: number, zb: number) => { const len = Math.hypot(xb - xa, zb - za); b.at(xa, 0, za, -Math.atan2(zb - za, xb - xa), () => {
    b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), 0, MY + 0.05, -0.012, len, MY + 1.05, 0.012, "zZ"); b.color(wood); b.box(R.mat("grain"), 0, MY + 1.02, -0.04, len, MY + 1.08, 0.04);
    b.color(dark); for (let k = 0; k <= Math.max(1, Math.round(len / 1.5)); k++) { const x = Math.min(len - 0.02, (k * len) / Math.max(1, Math.round(len / 1.5))); b.box(f, x - 0.02, MY, -0.02, x + 0.02, MY + 1.02, 0.02, "xXzZ"); }
    b.color(wood); b.box(R.mat("grain"), 0, MY - 0.42, 0.0, len, MY + 0.02, 0.03, "Z"); b.occ = true; segL(R, 0, 0, len, 0, 0.1, MY - 0.3, MY + 1.08); }); };
  const SZ = -3.4, run = MY * 1.62, zT = SZ - run, sx = MW + 0.9; // stair up beside the west strip, landing at its head
  slab(S.x0, MN, MW, -1.6); slab(S.x0, S.z0, S.x1, MN); slab(MW, zT - 1.8, MW + 1.9, zT);
  glassRail(MW, -1.6, MW, zT); glassRail(MW, zT - 1.8, MW, MN); glassRail(S.x0, -1.6, MW, -1.6); glassRail(MW + 1.9, zT, MW + 1.9, zT - 1.8); glassRail(MW + 1.9, zT - 1.8, MW, zT - 1.8);
  glassRail(MW, MN, 8, MN);
  b.at(sx, 0, SZ, 0, () => stair(R, 1.6, MY, run, { color: "#8a6a48", mat: "grain", rail: dark, sides: "lr" }));
  // under the slab edges: slim steel columns
  for (const z of [-2.2, -14.5, -20.5, -25.5]) column(R, MW - 0.3, z, 0.16, MY - 0.4, { mat: "flat", color: dark }, 10);
  for (const x of [-3, 4, 11.5]) column(R, x, MN - 0.3, 0.16, MY - 0.4, { mat: "flat", color: dark }, 10);
  // the semi-private dining room: a glass-walled room on the north mezzanine, one door
  const pane = (xa: number, za: number, len: number, ry: number) => b.at(xa, 0, za, ry, () => { b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), 0, MY, -0.015, len, MY + 2.6, 0.015, "zZ"); b.color(dark); for (let k = 0; k <= Math.round(len / 2); k++) { const x = (k * len) / Math.round(len / 2); b.box(f, x - 0.03, MY, -0.03, x + 0.03, MY + 2.7, 0.03, "xXzZ"); } b.box(f, 0, MY + 2.6, -0.03, len, MY + 2.7, 0.03, "yYzZ"); b.occ = true; segL(R, 0, 0, len, 0, 0.1, MY - 0.3, MY + 2.7); });
  pane(8, MN, 8, 0); pane(8, S.z0, 1.6, -Math.PI / 2); // glass front over the street, glass side with a wide opening onto the mezzanine
  b.color(wood); b.box(R.mat("grain"), 8, MY - 0.42, MN, 16, MY + 0.02, MN + 0.03, "Z");
  b.at(12, MY, -29.8, 0, () => { table(R, 5.0, 1.1, 0.75, "#7a5232", { solid: true }); for (let k = 0; k < 5; k++) for (const sz of [-0.85, 0.85]) b.at(-2.0 + k, 0, sz, sz > 0 ? Math.PI : 0, () => chair(R, dark, "#b5332e")); });
  R.lamp([12, MY + 2.5, -29.8], "#ffe2b8", 2.2, 7, { day: 0.6, shadow: false });
  // servery: stations along the east side of the street, each with a hood and a sign
  const st: [string, string, number][] = [["WOK", "Stir-fry to order", -22.5], ["GRILL", "Burgers · chicken · veggie", -16.5], ["HEARTH", "Pizza · flatbreads", -10.5], ["GREENS", "Salad bar · soups", -4.5]];
  for (const [name, sub, z] of st) b.at(11.2, 0, z, -Math.PI / 2, () => {
    counter(R, 5, 1.0, 0.95, name === "WOK" ? "#b5332e" : "#e6e3da", "#3a3d40");
    b.color("#9a9da0"); b.box(f, -2.5, 0.84, 0.53, 2.5, 0.87, 0.85, "yYZ"); boxL(R, 0, 0.69, 5, 0.34, 0, 0.9); b.occ = false; b.color("#cfe3ea"); b.quad(R.mat("glass"), [-2.4, 0.95, 0.45], [2.4, 0.95, 0.45], [2.4, 1.5, 0.3], [-2.4, 1.5, 0.3], undefined, 99); b.occ = true;
    b.color(dark); b.box(f, -2.6, 2.7, -3.2, 2.6, 3.3, 0.2, "xXyZ"); b.at(0, 0, 0.2, 0, () => plaque(R, [[name, 1.4], [sub, 0.6]], 0, 3.0, 0.5, { font: "sans", bold: true, px: 48, ink: "#ffffff", bg: "#2f3336" }, null));
    b.color("#d9dcdc"); b.box(f, -2.5, 0, -3.3, 2.5, 0.9, -2.5, "xXYZ"); b.color("#b9bcc0"); b.box(f, -2.5, 0.9, -3.3, 2.5, 2.7, -3.25, "Z"); boxL(R, 0, -2.9, 5, 0.8, 0, 2);
    if (name === "WOK") for (const x of [-1.5, -0.5, 0.5, 1.5]) { b.color("#1c1f22"); b.at(x, 0.9, -2.9, 0, () => b.lathe(f, [[0.02, 0.02], [0.2, 0.06], [0.3, 0.16]], 12, true)); b.glow([2.2, 0.9, 0.2], [2.6, 1.0, 0.25]); b.cbox(f, x, 0.91, -2.9, 0.22, 0.02, 0.22, "Y"); b.glow(null); }
    else { const food = ["#c8782a", "#6a9a3a", "#d9c070", "#a8402a", "#e6dcc0"]; for (let i = 0; i < 5; i++) { b.color(food[(i + name.length) % 5]); b.box(f, -2.2 + i * 0.9, 0.95, -0.3, -1.5 + i * 0.9, 0.99, 0.25, "Y"); } }
    R.lamp([0, 2.5, -1.2], name === "WOK" ? "#ffb070" : "#fff0d8", 3, 7, { day: 0.8, shadow: false });
    // cooks on the line (facing the street), diners waiting at the rail
    for (const sx of name === "WOK" ? [-1.0, 1.0] : [0.6]) stand(R, sx, -1.6, "staff", "dining", name === "GREENS" ? "#2f4a3a" : "#f4f2ec");
    for (const sx of name === "GREENS" ? [-1.4] : [-1.2, 1.1]) b.at(sx, 0, 1.0, 0, () => queue(R, 1));
  });
  markEatery(R, "dining", true);
  put(R, S, "s", 3.5, () => dishReturn(R, 2.4));
  b.at(-2.6, 0, -2.0, 0, () => swipeStand(R, "dining"));
  put(R, S, "s", 13.4, () => b.at(0, 0, 0.32, 0, () => trayStand(R)));
  put(R, S, "s", 9.5, () => { b.at(0, 0, 0.5, 0, () => counter(R, 5, 0.9, 0.95, wood, "#3a3d40", "grain")); plaque(R, [["DRINKS", 1.3], ["Water · milk · juice · coffee · tea", 0.6]], 0, 2.6, 0.5, { font: "sans", bold: true, px: 48, ink: "#ffffff", bg: "#2f3336" }, null); });
  R.hotspot("stirfry", [9.6, 0, -22.5], "Work the stir-fry line", 2.2);
  // street floor: two long community tables, high-tops along the servery; under the mezzanine: four-tops and a banquette
  for (const x of [-5.2, 1.0]) b.at(x, 0, -15.5, Math.PI / 2, () => { table(R, 16.6, 1.0, 0.75, wood, { solid: true }); for (let k = 0; k < 18; k++) for (const sz of [-0.78, 0.78]) b.at(-7.65 + k * 0.9, 0, sz, sz > 0 ? Math.PI : 0, () => chair(R, dark, sz > 0 ? "#39566b" : "#b5332e")); for (const sz of [-0.78, 0.78]) boxL(R, 0, sz, 16.4, 0.5, 0, 0.9); });
  for (const z of [-25, -19.5, -13.5, -7.5]) b.at(6.3, 0, z, 0, () => { b.color(dark); b.cyl(f, 0, 0, 0, 0.04, 1.06, 6, { top: false }); b.cyl(f, 0, 0, 0, 0.24, 0.03, 10); b.color("#e8e2d6"); b.box(f, -0.45, 1.04, -0.45, 0.45, 1.08, 0.45); R.surface(-0.4, -0.4, 0.4, 0.4, 1.08); boxL(R, 0, 0, 1.0, 1.0, 0, 1.1); });
  for (const z of [-24, -18.5, -13, -7.5]) b.at(-12.4, 0, z, 0, () => { table(R, 1.0, 1.0, 0.75, wood); for (let k = 0; k < 4; k++) b.at(Math.sin(k * 1.5708) * 0.8, 0, -Math.cos(k * 1.5708) * 0.8, k * -1.5708, () => chair(R, dark, k % 2 ? "#b5332e" : "#39566b")); });
  b.at(-15.35, 0, -17, Math.PI / 2, () => { b.color("#39566b"); b.box(f, -11, 0.1, -0.3, 8.5, 0.47, 0.3, "xXYzZ"); b.box(f, -11, 0.47, -0.3, 8.5, 1.2, -0.14, "xXYzZ"); boxL(R, -1.25, 0, 19.5, 0.6, 0, 1.2); });
  // upstairs: four-tops along the west mezzanine
  for (const z of [-6, -10.5, -15, -19.5, -24]) if (z > zT + 0.5 || z < zT - 2.6) b.at(-12.8, MY, z, 0, () => { table(R, 1.0, 1.0, 0.75, wood); for (let k = 0; k < 4; k++) b.at(Math.sin(k * 1.5708) * 0.8, 0, -Math.cos(k * 1.5708) * 0.8, k * -1.5708, () => chair(R, dark, k % 2 ? "#b5332e" : "#39566b")); });
  put(R, S, "s", 0, () => plaque(R, [["Morrison Dining", 1.3], "Toni Morrison Hall"], 0, 2.1, 0.6, { font: "sans", px: 46, ink: "#ffffff", bg: "#2f3336" }, null));
  for (const z of [-25, -19.5, -14, -8.5]) for (const x of [-5.2, 1.0]) pendant(R, x, H, z, 4.6, "globe", 4.2, 11, "#ffe2b8", dark);
  for (const z of [-24, -15, -6]) pendant(R, -12.8, H, z, 2.4, "shade", 3.0, 8, "#ffe2b8", dark);
  for (const x of [-4, 3, 10]) pendant(R, x, H, -29.8, 2.0, "shade", 2.6, 8, "#ffe2b8", dark);
  for (const z of [-24, -13]) pendant(R, -12.6, MY - 0.4, z, 0.9, "disc", 1.6, 6, "#fff3dc", dark);
  void railing; void rug;
  R.fact("Toni Morrison Hall", "Named for the novelist Toni Morrison, who earned her master's degree at Cornell in 1955 and received the Nobel Prize in Literature in 1993.");
  return R.finish({ pos: [-6, 0, -2.6], ry: -0.3 });
}
