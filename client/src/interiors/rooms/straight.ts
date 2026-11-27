/** Willard Straight Hall (fac 2020): entrance lobby and the Memorial Room. */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { painting } from "../kit/furniture";
import { rect, put, door, win, plaque, poly, archHead, archPts, segL, bench, sofa, table, chair, counter, board, fireplace, rug, sill, sconce, boxL, type Opening, type Surf, WARM } from "../kit/parts";

export function memorialRoom(c: Ctx): InteriorHandle {
  const R = new Room({ id: "2020:memorial", title: c.variant === "hall" ? "Memorial Room" : "Willard Straight Lobby", crumbs: ["CENTRAL CAMPUS", "WILLARD STRAIGHT HALL"], quality: c.quality, bg: "#0e0b08", ambDay: [0.27, 0.26, 0.24], ambNight: [0.04, 0.04, 0.05], tess: 0.9, aoDist: 1.8, bounce: 0.4 });
  const b = R.b, f = R.flat, oak = "#4f3420", stone: Surf = { mat: "limestone", color: "#d6cbb2" }, plaster: Surf = { mat: "concrete", color: "#ddd0b4" }, flag: Surf = { mat: "tileBig", color: "#9c9484" };
  // ── lobby ──
  const L = { x0: -5.5, z0: -8, x1: 5.5, z1: 0 }, LH = 4.4, AO: Opening = { u: 0, w: 2.8, y1: 3.8, r: 0.15 };
  rect(R, { ...L, h: LH, wall: stone, floor: flag, ceil: { mat: "flat", color: "#e3d9c2" }, s: [{ u: 0, w: 2.2, y1: 2.7 }, { u: -3.6, w: 1.2, y0: 1.1, y1: 3.3 }, { u: 3.6, w: 1.2, y0: 1.1, y1: 3.3 }], n: [AO], reveal: 0.45 });
  put(R, L, "s", 0, () => door(R, 2.2, 2.7, { exit: true, color: oak, frame: "#cfc4aa", depth: 0.45 })); R.exit([0, 0, -0.8], "Exit to Ho Plaza");
  for (const x of [-3.6, 3.6]) put(R, L, "s", x, () => win(R, 1.2, 2.2, 1.1, { arch: 0.7, wall: stone, leaded: true, depth: 0.45, frame: "#8a8272", nx: 2, k: 0.9 }));
  put(R, L, "n", 0, () => archHead(R, 2.8, 2.6, 1.2, stone, 0.15));
  for (let i = 0; i < 4; i++) { const z = -1 - i * 2; b.color(oak); b.box(R.mat("grain"), -5.5, LH - 0.3, z - 0.13, 5.5, LH, z + 0.13, "yzZ"); }
  b.at(3.6, 0, -4.2, -Math.PI / 2, () => counter(R, 3.2, 0.8, 1.08, oak, "#d9cdb4", "grain"));
  put(R, L, "e", -4.2, () => plaque(R, [["Welcome Desk", 1.1], "Tickets · Rooms · Lost and found"], 0, 2.3, 0.4, { px: 40, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }));
  put(R, L, "w", -5.4, () => board(R, 0, 1.7, 2.6, 1.3, "cork", 8)); b.at(-5.1, 0, -2.4, Math.PI / 2, () => bench(R, 2.4, oak));
  put(R, L, "n", -3.6, () => plaque(R, [["Willard Straight Hall", 1.25], "Opened 1925", ["Memorial Room →", 0.8]], 0, 1.9, 0.62, { px: 44, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }));
  put(R, L, "n", 3.4, () => sconce(R, 0, 2.3, 1.4, 6)); put(R, L, "w", -1.2, () => sconce(R, 0, 2.3, 1.4, 6)); put(R, L, "e", -7, () => sconce(R, 0, 2.3, 1.4, 6));
  // per the spec (data/interiors/2020.json): Ezra Winter's lobby murals (rendered as landscape panels, no figures),
  // college banners hanging from the beamed ceiling, iron chandeliers
  put(R, L, "w", -4, () => painting(R, 0, 3.45, 0.95, 2020, { kind: "landscape", aspect: 6.6, frame: "#8a6f3c" }));
  put(R, L, "e", -2.2, () => painting(R, 0, 3.5, 0.85, 2021, { kind: "lake", aspect: 3.6, frame: "#8a6f3c" }));
  { const bc = ["#b31b1b", "#2f4a5e", "#3d5a4c", "#c9a23a", "#5a3a4a", "#2f5a5e"]; b.occ = false;
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) { const x = sx * 2.4, z = -1.9 - i * 2, c = bc[(i * 2 + (sx > 0 ? 1 : 0)) % 6], fd = R.mat("flatDS");
      b.color("#231f1b"); b.box(f, x - 0.4, LH - 0.32, z - 0.012, x + 0.4, LH - 0.28, z + 0.012);
      b.color(c); b.quad(fd, [x - 0.36, 3.15, z], [x + 0.36, 3.15, z], [x + 0.36, LH - 0.32, z], [x - 0.36, LH - 0.32, z]); b.tri(fd, [x - 0.36, 3.15, z], [x, 2.92, z], [x + 0.36, 3.15, z]);
      b.color("#efe6cf"); b.quad(fd, [x - 0.14, 3.45, z + 0.003], [x + 0.14, 3.45, z + 0.003], [x + 0.14, 3.75, z + 0.003], [x - 0.14, 3.75, z + 0.003]); }
    b.occ = true; }
  lantern(R, 0, LH - 0.3, -4, 0.75, 3.4, 9, true);
  for (const z of [-1.6, -6.5]) lantern(R, 0, LH - 0.3, z, 0.6, 1.2, 6);
  // wrought iron (spec: "carved stone and wrought iron"): a scrollwork fanlight in the arch to the Memorial Room with a
  // pair of iron gates folded back against the wall, grilles inside the front windows, strap hinges on the front doors
  { const lace = R.mat("lace"), IR = "#1d1a17";
    put(R, L, "n", 0, () => {
      b.occ = false; b.color(IR);
      const ap = archPts(2.8, 1.2).map((p) => [p[0], p[1] + 2.6] as [number, number]);
      poly(R, lace, ap, -0.22, false); poly(R, lace, ap, -0.22, true);
      b.box(f, -1.4, 2.56, -0.26, 1.4, 2.64, -0.18); for (let i = 0; i < ap.length - 1; i++) b.beam(f, [ap[i][0], ap[i][1], -0.22], [ap[i + 1][0], ap[i + 1][1], -0.22], 0.05, 0.06, [0, 0, 1], "xXyY");
      for (const sx of [-1, 1]) { // gate leaf, opened flat against the lobby wall beside the arch
        const x0 = sx * 1.5, x1 = sx * 2.85, lo = Math.min(x0, x1), hi = Math.max(x0, x1), z = 0.06;
        for (const x of [x0, x1]) b.box(f, x - 0.03, 0, z - 0.03, x + 0.03, 2.55, z + 0.03, "xXzZY");
        for (const y of [0.12, 1.3, 2.45]) b.box(f, lo, y - 0.03, z - 0.025, hi, y + 0.03, z + 0.025, "yYzZ");
        for (let k = 1; k < 6; k++) { const x = lo + ((hi - lo) * k) / 6; b.box(f, x - 0.012, 0.12, z - 0.012, x + 0.012, 2.62, z + 0.012, "xXzZ"); b.box(f, x - 0.035, 2.62, z - 0.02, x + 0.035, 2.72, z + 0.02, "xXzZY"); }
        b.quad(lace, [lo, 1.33, z], [hi, 1.33, z], [hi, 2.42, z], [lo, 2.42, z], [0, 0, (hi - lo) / 1.0, 1.1], 9);
        b.quad(lace, [hi, 1.33, z], [lo, 1.33, z], [lo, 2.42, z], [hi, 2.42, z], [0, 0, (hi - lo) / 1.0, 1.1], 9);
        segL(R, lo, z, hi, z, 0.1, 0, 2.7);
      }
      b.occ = true;
    });
    for (const x of [-3.6, 3.6]) put(R, L, "s", x, () => {
      b.occ = false; b.color(IR); const ys = 1.1 + 2.2 - 0.7, ap = archPts(1.2, 0.7).map((p) => [p[0], p[1] + ys] as [number, number]), pts: [number, number][] = [[-0.6, 1.1], [0.6, 1.1], ...ap];
      poly(R, lace, pts, -0.2, false); poly(R, lace, pts, -0.2, true);
      for (const u of [-0.3, 0, 0.3]) b.box(f, u - 0.012, 1.1, -0.21, u + 0.012, ys + Math.sqrt(Math.max(0, 0.36 - u * u)) * 1.1, -0.19, "xXzZ");
      b.occ = true;
    });
    put(R, L, "s", 0, () => { b.color(IR); for (const sx of [-1, 1]) for (const y of [0.45, 2.15]) { b.box(f, sx * 1.08, y - 0.05, -0.34, sx * 0.28, y + 0.05, -0.31, "yYzZ"); b.cbox(f, sx * 0.28, y, -0.325, 0.09, 0.14, 0.03, "xXyYZ"); }
      for (const sx of [-1, 1]) b.cbox(f, sx * 0.16, 1.1, -0.31, 0.03, 0.22, 0.04, "xXyYZ"); });
  }
  // ── Memorial Room ──
  const M = { x0: -7, z0: -40.3, x1: 7, z1: -8.3 }, EH = 7.4, RH = 11.6, WZ = [0, 1, 2, 3, 4, 5, 6].map((i) => -12.3 - i * 4), TZ = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => -10.3 - i * 4);
  sill(R, -1.4, -8.3, 1.4, -8, flag);
  const wops: Opening[] = WZ.map((z) => ({ u: z, w: 1.9, y0: 1.9, y1: 6.5 }));
  rect(R, { ...M, h: EH, wall: plaster, dado: { h: 2.7, mat: "grain", color: "#5b3c25" }, floor: { mat: "tileBig", color: "#8f8676" }, ceil: null, w: wops, s: [AO], n: [-2.3, 0, 2.3].map((u) => ({ u, w: 1.7, y0: 2.9, y1: u ? 7.2 : 7.4 })), reveal: 0.5 });
  put(R, M, "s", 0, () => archHead(R, 2.8, 2.6, 1.2, { mat: "grain", color: "#5b3c25" }, 0.15));
  for (const z of WZ) put(R, M, "w", z, () => win(R, 1.9, 4.6, 1.9, { arch: 1.5, wall: plaster, leaded: true, depth: 0.5, frame: "#8a8272", nx: 2, ny: 3, k: 0.75 }));
  for (const u of [-2.3, 0, 2.3]) put(R, M, "n", u, () => win(R, 1.7, u ? 4.3 : 4.5, 2.9, { arch: 1.3, wall: plaster, leaded: true, depth: 0.5, frame: "#8a8272", nx: 2, ny: 3, k: 0.6, tint: u ? [1, 0.95, 0.85] : [1.05, 0.9, 0.7] }));
  // open timber roof: slopes, gables, arch-braced trusses, purlins
  const z0 = M.z0, z1 = M.z1, pl = R.mat("planks");
  b.color("#6a4a30"); b.quad(pl, [-7, EH, z0], [0, RH, z0], [0, RH, z1], [-7, EH, z1], undefined, 1.4); b.quad(pl, [7, EH, z1], [0, RH, z1], [0, RH, z0], [7, EH, z0], undefined, 1.4);
  for (const s of "ns") put(R, { ...M }, s, 0, () => { b.color(plaster.color); poly(R, R.mat(plaster.mat), [[-7, EH], [7, EH], [0, RH]], 0); });
  const gr = R.mat("grain");
  for (const z of TZ) {
    b.color("#3f2a1a");
    for (const sx of [-1, 1]) {
      b.beam(gr, [sx * 6.95, EH - 0.1, z], [0, RH - 0.15, z], 0.24, 0.34);
      b.beam(gr, [sx * 6.9, 5.2, z], [sx * 4.2, 8.0, z], 0.2, 0.26); b.beam(gr, [sx * 4.2, 8.0, z], [sx * 1.5, 9.55, z], 0.2, 0.26);
      b.box(gr, sx * 6.98, 4.6, z - 0.13, sx * 6.62, EH, z + 0.13, sx > 0 ? "xzZy" : "XzZy"); b.box(R.mat("limestone"), sx * 6.98, 4.3, z - 0.18, sx * 6.55, 4.6, z + 0.18, "xXyzZ");
    }
    b.box(gr, -3.6, 9.5, z - 0.11, 3.6, 9.78, z + 0.11, "yYzZ"); b.box(gr, -0.1, 9.78, z - 0.1, 0.1, RH - 0.2, z + 0.1, "xXzZ");
  }
  b.color("#4a3220"); b.box(gr, -0.13, RH - 0.36, z0, 0.13, RH - 0.1, z1, "xXy");
  for (const sx of [-1, 1]) for (const t of [0.33, 0.66]) b.beam(gr, [sx * 7 * (1 - t), EH + (RH - EH) * t - 0.12, z0], [sx * 7 * (1 - t), EH + (RH - EH) * t - 0.12, z1], 0.16, 0.2);
  // stone frieze below the eaves (carved names rendered as a plain incised band)
  for (const s2 of ["w", "e"]) put(R, M, s2, -24.3, () => { b.color("#cfc6b2"); b.box(R.mat("limestone"), -15.9, EH - 0.62, 0, 15.9, EH - 0.18, 0.06, "yYZ"); b.color("#8f8574"); for (let u = -15.6; u < 15.6; u += 0.34) b.box(f, u, EH - 0.48, 0.061, u + 0.22, EH - 0.32, 0.062, "Z"); });
  // great fireplace on the east wall, plain doors either side
  put(R, M, "e", -24.3, () => { fireplace(R, 4.2, 2.9, { mat: "limestone", color: "#e2d8c2" }, 2.6); R.lamp([0, 3.4, 1.6], "#ffd9a8", 1.2, 6, { shadow: false }); });
  for (const z of [-13.6, -35]) put(R, M, "e", z, () => door(R, 1.6, 2.4, { color: oak, frame: "#3a2616", depth: 0, double: true }));
  put(R, M, "e", -18.6, () => plaque(R, [["THE MEMORIAL ROOM", 1.1], "Given in memory of Willard Straight, Class of 1901"], 0, 1.75, 0.34, { px: 38, ink: "#2a2118", bg: "#c9a35a", border: "#2a2118" }, "#5a3a24"));
  // banners (plain heraldic colours, no devices)
  const cols = ["#8a1f1c", "#1f3a66", "#c9a23a", "#2f5a3c", "#6a2a5a", "#d9d2c0"];
  const banner = (x: number, z: number, i: number, ry: number) => b.at(x, 0, z, ry, () => {
    b.occ = false; b.color("#3a2a1e"); b.box(f, -0.05, 6.95, 0, 0.05, 7.0, 0.75); const fd = R.mat("flatDS"), c1 = cols[i % 6], c2 = cols[(i + 2) % 6];
    b.color(c1); b.quad(fd, [0, 4.9, 0.08], [0, 4.9, 0.72], [0, 6.95, 0.72], [0, 6.95, 0.08]); b.color(c2);
    if (i % 3 === 0) b.quad(fd, [0.004, 4.9, 0.08], [0.004, 4.9, 0.4], [0.004, 6.95, 0.4], [0.004, 6.95, 0.08]); else if (i % 3 === 1) b.quad(fd, [0.004, 5.7, 0.08], [0.004, 5.7, 0.72], [0.004, 6.15, 0.72], [0.004, 6.15, 0.08]); else b.tri(fd, [0.004, 4.9, 0.08], [0.004, 4.9, 0.72], [0.004, 5.6, 0.4]);
    b.quad(fd, [-0.004, 4.9, 0.08], [-0.004, 4.9, 0.4], [-0.004, 6.95, 0.4], [-0.004, 6.95, 0.08]); b.occ = true; });
  TZ.forEach((z, i) => { if (i === 0 || i === 7) return; banner(6.95, z, i, Math.PI / 2 + Math.PI); banner(-6.95, z, i + 3, Math.PI / 2); });
  // furniture
  for (const [za, zb, col] of [[-21, -11.5, "#6f1f1c"], [-30, -22.5, "#1f3350"], [-38.8, -31.5, "#6f1f1c"]] as [number, number, string][]) rug(R, -4.2, za, 4.2, zb, col, "#c9a35a");
  for (const z of [-14, -34.5]) { b.at(-2.6, 0, z, Math.PI / 2, () => sofa(R, 2.4, "#5a2a22")); b.at(2.6, 0, z, -Math.PI / 2, () => sofa(R, 2.4, "#5a2a22")); b.at(0, 0, z, 0, () => table(R, 1.3, 0.8, 0.45, oak)); b.at(0, 0, z - 2.3, 0, () => sofa(R, 1.1, "#3d4a3a")); b.at(0, 0, z + 2.3, Math.PI, () => sofa(R, 1.1, "#3d4a3a")); }
  b.at(2.2, 0, -24.3, -Math.PI / 2, () => sofa(R, 2.6, "#5a2a22")); b.at(3.2, 0, -21.4, Math.PI, () => sofa(R, 1.1, "#3d4a3a")); b.at(3.2, 0, -27.2, 0, () => sofa(R, 1.1, "#3d4a3a"));
  b.at(-4.6, 0, -26.3, 0, () => { table(R, 1.4, 4.2, 0.76, oak); for (const dz of [-1.4, 0, 1.4]) { b.at(-1.05, 0, dz, Math.PI / 2, () => chair(R, oak, "#5a2a22")); b.at(1.05, 0, dz, -Math.PI / 2, () => chair(R, oak, "#5a2a22")); } });
  // grand piano near the north window
  b.at(-3.4, 0, -37.6, 0.5, () => { b.color("#17140f"); b.box(f, -0.75, 0.72, -1.1, 0.75, 1.0, 0.5); b.box(f, -0.75, 0.72, -1.9, 0.15, 1.0, -1.1); b.color("#ece7da"); b.box(f, -0.62, 0.86, 0.5, 0.62, 0.9, 0.66, "YZ"); b.color("#17140f"); for (const [x, z] of [[-0.6, 0.3], [0.6, 0.3], [-0.3, -1.7]]) b.cbox(f, x, 0.36, z, 0.09, 0.72, 0.09, "xXzZ"); boxL(R, 0, -0.7, 1.5, 2.5, 0, 1); b.at(0, 0, 1.15, Math.PI, () => bench(R, 0.9, "#17140f", false)); });
  for (const z of [-14.3, -22.3, -30.3, -38.3]) lantern(R, 0, 9.5, z + 2, 4.4, 6.5, 15, true);
  for (const z of TZ.slice(1, 7)) put(R, M, "e", z, () => { if (Math.abs(z + 24.3) > 3) sconce(R, 0, 3.2, 1.3, 6.5); });
  R.fact("Willard Straight Hall", "Opened in 1925 as the university's student union — among the first buildings of its kind in the country. It was the gift of Dorothy Whitney Straight in memory of her husband Willard Straight, Class of 1901.");
  R.fact("Architecture", "Designed by Delano & Aldrich in the Collegiate Gothic style: local stone trimmed in limestone, under a slate roof.");
  R.fact("April 1969", "Students of the Afro-American Society occupied the building in April 1969, an event that reshaped the university and led to lasting changes in its governance.");
  return R.finish(c.variant === "hall" ? { pos: [0, 0, -10.5], ry: 0 } : { pos: [0, 0, -1.9], ry: 0 });
}

/** Wrought-iron lantern or ring chandelier hung from (x,y,z). */
function lantern(R: Room, x: number, y: number, z: number, drop: number, k: number, range: number, ring = false) {
  const b = R.b, f = R.flat, yb = y - drop; b.occ = false; b.color("#231f1b");
  b.box(f, x - 0.02, yb, z - 0.02, x + 0.02, y, z + 0.02, "xXzZ");
  if (ring) {
    b.at(x, yb - 0.1, z, 0, () => { b.lathe(f, [[0.95, 0], [1.0, 0.05], [0.95, 0.1], [0.9, 0.05], [0.95, 0]], 16); for (let i = 0; i < 4; i++) b.beam(f, [0, 0.9, 0], [Math.cos(i * 1.5708 + 0.4) * 0.95, 0.08, Math.sin(i * 1.5708 + 0.4) * 0.95], 0.02, 0.02);
      for (let i = 0; i < 8; i++) { const a = i * 0.7854, cx = Math.cos(a) * 0.95, cz = Math.sin(a) * 0.95; b.glow([WARM[0] * 0.8, WARM[1] * 0.8, WARM[2] * 0.8], WARM); b.cbox(f, cx, 0.24, cz, 0.07, 0.24, 0.07, "xXzZY"); b.glow(null); b.color("#231f1b"); } });
  } else { b.box(f, x - 0.2, yb - 0.04, z - 0.2, x + 0.2, yb, z + 0.2); b.box(f, x - 0.18, yb - 0.62, z - 0.18, x + 0.18, yb - 0.58, z + 0.18); b.glow([WARM[0] * 0.8, WARM[1] * 0.8, WARM[2] * 0.8], WARM); b.box(f, x - 0.15, yb - 0.58, z - 0.15, x + 0.15, yb - 0.04, z + 0.15, "xXzZ"); b.glow(null); }
  b.occ = true; R.lamp([x, yb - 0.5, z], "#ffd29a", k, range, { size: 0.7 });
}
