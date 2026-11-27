/** Uris Library (fac 2010): the A.D. White Library — three tiers of iron stacks around a tall reading room. */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { rect, put, door, win, plaque, segL, railing, bookcase, table, chair, sofa, deskLamp, pendant, stair, rug, beams, type Opening, type Surf } from "../kit/parts";

export function adWhite(c: Ctx): InteriorHandle {
  const R = new Room({ id: "2010:adwhite", title: "A.D. White Library", crumbs: ["CENTRAL CAMPUS", "URIS LIBRARY"], quality: c.quality, bg: "#0f0c09", ambDay: [0.3, 0.29, 0.27], ambNight: [0.045, 0.045, 0.055], tess: 0.8, aoDist: 1.6, bounce: 0.4 });
  const b = R.b, f = R.flat, X = 6, Z = -22, H = 10.2, TH = 3.3, BD = 2.1, XI = X - BD, ZN = Z + BD;
  const S = { x0: -X, z0: Z, x1: X, z1: 0 }, wall: Surf = { mat: "concrete", color: "#dccfb2" }, iron = "#2b302d", brass = "#b8924e", oak = "#5a3a24";
  const bays = [0, 1, 2, 3, 4, 5].map((i) => -1.833 - i * 3.667), tiers = [0, TH, TH * 2];
  const sideOps: Opening[] = [], WW = 0.95, WH = 2.0, WS = 0.75;
  for (const t of tiers) for (const i of [1, 3, 5]) sideOps.push({ u: bays[i], w: WW, y0: t + WS, y1: t + WS + WH });
  const nOps: Opening[] = [-1.6, 0, 1.6].map((u) => ({ u, w: 1.15, y0: 1.2, y1: 8.6 }));
  rect(R, { ...S, h: H, wall, floor: { mat: "chevron", color: "#9a6c40" }, ceil: { mat: "flat", color: "#e6dcc4" }, w: sideOps, e: sideOps, n: nOps,
    s: [{ u: 0, w: 1.9, y1: 2.5 }, { u: -3.6, w: 1.3, y0: 4.2, y1: 8.4 }, { u: 3.6, w: 1.3, y0: 4.2, y1: 8.4 }], reveal: 0.4 });
  put(R, S, "s", 0, () => door(R, 1.9, 2.5, { exit: true, color: oak, frame: "#3a2616", depth: 0.4 })); R.exit([0, 0, -0.8], "Back to Uris Library");
  for (const x of [-3.6, 3.6]) put(R, S, "s", x, () => win(R, 1.3, 4.2, 4.2, { arch: 0.65, wall, depth: 0.4, frame: "#4a3626", nx: 2, ny: 3, k: 0.8 }));
  for (const u of [-1.6, 0, 1.6]) put(R, S, "n", u, () => win(R, 1.15, 7.4, 1.2, { arch: 0.575, wall, depth: 0.4, frame: "#4a3626", nx: 2, ny: 6, k: 0.55 }));
  for (const s of "we") for (const t of tiers) for (const i of [1, 3, 5]) put(R, S, s, bays[i], () => win(R, WW, WH, t + WS, { depth: 0.4, frame: "#4a3626", nx: 1, ny: 3, k: 0.9 }));
  // coffered ceiling
  beams(R, -X, Z, X, 0, H, 6, "x", 0.35, 0.3, "#cfc2a4"); beams(R, -X, Z, X, 0, H - 0.1, 3, "z", 0.25, 0.26, "#cfc2a4");
  // balconies: iron slabs on W, E and N at two levels, with a stair hole in the south-west
  const SX = -X + 0.52, SW = 0.95, sx1 = -X + 1.0, st1 = { z0: -1.6, run: 4.4 }, st2 = { z0: -6.6, run: 4.4 };
  tiers.slice(1).forEach((y, ti) => {
    const hole = ti === 0 ? [st1.z0 - st1.run, st1.z0 + 0.2] : [st2.z0 - st2.run, st2.z0 + 0.2];
    const slab = (x0: number, z0: number, x1: number, z1: number) => { b.color(iron); b.box(f, x0, y - 0.16, z0, x1, y, z1, "yxXzZ"); b.color("#7a5a3c"); b.box(R.mat("planks"), x0, y, z0, x1, y + 0.004, z1, "Y"); };
    slab(XI, Z, X, 0); slab(-XI, Z, XI, ZN); slab(-X, Z, -XI, hole[0]); slab(-X, hole[1], -XI, 0); slab(sx1, hole[0], -XI, hole[1]);
    R.space.floor(XI, Z, X, 0, y); R.space.floor(-XI, Z, XI, ZN, y);
    R.space.patch(-X, Z, -XI, 0, () => y, (x, z) => !(x < sx1 && z > hole[0] && z < hole[1]));
    // fascia + ornate railing along the inner edge
    b.color(brass); b.box(f, -XI - 0.02, y - 0.2, ZN, -XI + 0.02, y - 0.16, 0, "xXy"); b.box(f, XI - 0.02, y - 0.2, ZN, XI + 0.02, y - 0.16, 0, "xXy"); b.box(f, -XI, y - 0.2, ZN - 0.02, XI, y - 0.16, ZN + 0.02, "zZy");
    b.at(-XI, 0, 0, Math.PI / 2, () => railing(R, 0, -ZN, y, { color: iron, lace: true, h: 1.05 }));
    b.at(XI, 0, 0, Math.PI / 2, () => railing(R, 0, -ZN, y, { color: iron, lace: true, h: 1.05 }));
    b.at(0, 0, ZN, 0, () => railing(R, -XI, XI, y, { color: iron, lace: true, h: 1.05 }));
    b.at(0, 0, 0, 0, () => { segL(R, -X, -0.02, -XI, -0.02, 0.1, y - 0.3, y + 1.1); segL(R, XI, -0.02, X, -0.02, 0.1, y - 0.3, y + 1.1); });
    // rail at the open end of the stair hole
    b.at(0, 0, hole[1], 0, () => railing(R, -X, sx1, y, { color: iron, h: 1.0 }));
    if (ti === 1) b.at(sx1, 0, 0, Math.PI / 2, () => railing(R, -hole[1], -hole[0], y, { color: iron, h: 1.0 }));
  });
  // slender iron columns under the balcony edges
  for (let i = 0; i <= 5; i++) { const z = -3.667 * i - 0.05; for (const x of [-XI, XI]) { b.color(iron); b.cyl(f, x, 0, z, 0.07, TH * 2, 8, { top: false }); b.color(brass); for (const y of [0, TH - 0.36, TH * 2 - 0.36]) b.cyl(f, x, y, z, 0.11, 0.2, 8); R.space.circle(x, z, 0.1, 0, TH * 2); } }
  // iron stairs (south-west): ground → tier 1 → tier 2
  b.at(SX, 0, st1.z0, 0, () => stair(R, SW, TH, st1.run, { color: iron, rail: brass, sides: "r", closed: false }));
  b.at(SX, TH, st2.z0, 0, () => stair(R, SW, TH, st2.run, { color: iron, rail: brass, sides: "r", closed: false }));
  // bookcases on every tier along both side walls and the end wall
  for (const s of "we") tiers.forEach((y, ti) => bays.forEach((zb, i) => {
    if (s === "w" && ((ti === 0 && i <= 1) || (ti === 1 && i <= 2) || (ti === 2 && i >= 1 && i <= 3))) return;
    const R1 = { ...S, y };
    if (i % 2 === 0) put(R, R1, s, zb, () => bookcase(R, 3.5, 2.55, 0.32, oak));
    else for (const d of [-1.15, 1.15]) put(R, R1, s, zb + d, () => bookcase(R, 1.2, 2.55, 0.32, oak));
  }));
  tiers.forEach((y) => { for (const x of [-4.2, 4.2]) put(R, { ...S, y }, "n", x, () => bookcase(R, 3.2, 2.55, 0.32, oak)); });
  for (const x of [-3.6, 3.6]) put(R, S, "s", x, () => bookcase(R, 3.4, 2.9, 0.34, oak));
  // alcove stacks under the balconies
  for (let i = 1; i <= 5; i++) { const z = -3.667 * i - 0.05; for (const sx of [-1, 1]) { if (sx < 0 && i === 1) continue; for (const d of [1, -1]) b.at(sx * (X - 0.95), 0, z + d * 0.01, d > 0 ? 0 : Math.PI, () => bookcase(R, 1.5, 2.5, 0.3, oak)); } }
  // reading room floor
  rug(R, -2.3, -19, 2.3, -2.6, "#7d221c", "#c9a35a");
  for (const z of [-16.5, -12.3, -8.1]) {
    b.at(0, 0, z, 0, () => { table(R, 1.3, 3.0, 0.76, "#6b4426"); deskLamp(R, 0, 0.76, -0.8, 0.7); deskLamp(R, 0, 0.76, 0.8, 0.7); });
    for (const dz of [-0.9, 0, 0.9]) { b.at(-1.0, 0, z + dz, Math.PI / 2, () => chair(R, "#5a3a24", "#6b2620")); b.at(1.0, 0, z + dz, -Math.PI / 2, () => chair(R, "#5a3a24", "#6b2620")); }
  }
  b.at(-2.2, 0, -4.1, Math.PI / 2, () => sofa(R, 1.9, "#6b2620")); b.at(2.2, 0, -4.1, -Math.PI / 2, () => sofa(R, 1.9, "#6b2620")); b.at(0, 0, -4.1, 0, () => table(R, 1.0, 1.0, 0.45, "#6b4426"));
  put(R, S, "s", 0, () => { b.color("#b8924e"); b.box(f, -0.75, 3.0, 0, 0.75, 4.9, 0.05, "xXyYZ"); b.color("#3a3028"); b.box(f, -0.65, 3.1, 0.05, 0.65, 4.8, 0.06, "Z"); b.color("#8a7a66"); b.box(f, -0.3, 3.5, 0.06, 0.3, 4.4, 0.065, "Z"); });
  put(R, S, "s", 1.9, () => plaque(R, [["A. D. WHITE LIBRARY", 1.15], "The collection of the university's first president"], 0, 1.7, 0.36, { px: 40, ink: "#2a2118", bg: "#c9a35a", border: "#2a2118" }, "#5a3a24"));
  for (const z of [-17.5, -11, -4.5]) pendant(R, 0, H - 0.35, z, 2.4, "globe", 5, 14, "#ffd9a0", brass);
  for (const y of tiers) for (const z of [-18, -11, -4]) for (const x of [-X + 1.05, X - 1.05]) R.lamp([x, y + 2.75, z], "#ffd29a", 1.3, 5.5, { day: 0.6, size: 0.6, shadow: false });
  R.fact("A.D. White Library", "Andrew Dickson White, Cornell's first president, gave the university his personal library of some 30,000 volumes. This room was built to hold it: three tiers of iron stacks and balconies wrapped around a reading room.");
  R.fact("The building", "Uris Library was the university's first library building, designed by William Henry Miller and opened in 1891.");
  return R.finish({ pos: [0, 0, -1.9], ry: 0 });
}
