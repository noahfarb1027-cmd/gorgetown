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
  // balconies: iron slabs on W, E and N at two levels; the two north corners are open wells for the spiral stairs
  const C = BD, corners: [number, number][] = [[-1, 0], [1, Math.PI]]; // [side, gap direction (toward the north balcony)]
  tiers.slice(1).forEach((y) => {
    const slab = (x0: number, z0: number, x1: number, z1: number) => { b.color(iron); b.box(f, x0, y - 0.16, z0, x1, y, z1, "yxXzZ"); b.color("#7a5a3c"); b.box(R.mat("planks"), x0, y, z0, x1, y + 0.004, z1, "Y"); R.space.floor(x0, z0, x1, z1, y); };
    slab(XI, ZN, X, 0); slab(-X, ZN, -XI, 0); slab(-XI, Z, XI, ZN);
    // fascia + ornate railing along the inner edge
    b.color(brass); b.box(f, -XI - 0.02, y - 0.2, ZN, -XI + 0.02, y - 0.16, 0, "xXy"); b.box(f, XI - 0.02, y - 0.2, ZN, XI + 0.02, y - 0.16, 0, "xXy"); b.box(f, -XI, y - 0.2, ZN - 0.02, XI, y - 0.16, ZN + 0.02, "zZy");
    b.at(-XI, 0, 0, Math.PI / 2, () => railing(R, 0, -ZN, y, { color: iron, lace: true, h: 1.05 }));
    b.at(XI, 0, 0, Math.PI / 2, () => railing(R, 0, -ZN, y, { color: iron, lace: true, h: 1.05 }));
    b.at(0, 0, ZN, 0, () => railing(R, -XI, XI, y, { color: iron, lace: true, h: 1.05 }));
    b.at(0, 0, 0, 0, () => { segL(R, -X, -0.02, -XI, -0.02, 0.1, y - 0.3, y + 1.1); segL(R, XI, -0.02, X, -0.02, 0.1, y - 0.3, y + 1.1); });
    // around each corner well: a rail on the side-balcony edge, the north-balcony edge open only where the stair is
    const cz = Z + C / 2;
    for (const [sx] of corners) {
      b.at(sx < 0 ? -X : XI, 0, ZN, 0, () => railing(R, 0, X - XI, y, { color: iron, h: 1.05 }));
      const ex = sx * XI; b.at(ex, 0, ZN, Math.PI / 2, () => railing(R, 0, ZN - (cz + 0.55), y, { color: iron, h: 1.05 }));
      b.at(ex, 0, cz - 0.55, Math.PI / 2, () => railing(R, 0, cz - 0.55 - Z, y, { color: iron, h: 1.05 }));
    }
  });
  // spiral stairs in the two north corners: ground → tier 1 → tier 2, one turn per tier, entered from the room / the north balcony
  for (const [sx, g] of corners) {
    const cx = sx * (X - C / 2), cz = Z + C / 2, ro = 0.95, ri = 0.12, N = 18, dir = sx < 0 ? 1 : -1, turns = 2, top = TH * turns;
    const ang = (px: number, pz: number) => { let t = dir * (Math.atan2(pz - cz, px - cx) - g); t %= Math.PI * 2; if (t < 0) t += Math.PI * 2; return t; };
    b.color(iron); b.cyl(f, cx, 0, cz, ri, top + 1.1, 8, { top: true }); R.space.circle(cx, cz, ri + 0.03, -1, top + 2);
    for (let k = 0; k < turns; k++) {
      for (let i = 0; i < N; i++) { const a = g + dir * ((i + 0.5) / N) * Math.PI * 2, y = k * TH + ((i + 1) * TH) / N; b.at(cx, y, cz, -a, () => { b.color(i % 2 ? iron : "#3a3530"); b.box(f, ri, -0.05, -0.19, ro, 0, 0.19, "yYzZX"); b.color(brass); b.box(f, ro - 0.04, 0, -0.012, ro - 0.01, 0.95, 0.012, "xXzZ"); }); }
      const y0 = k * TH; R.space.patch(cx - ro - 0.1, cz - ro - 0.1, cx + ro + 0.1, cz + ro + 0.1, (px, pz) => y0 + (ang(px, pz) / (Math.PI * 2)) * TH, (px, pz) => { const r = Math.hypot(px - cx, pz - cz); return r > ri && r < ro + 0.05; });
      // brass handrail: a helix at the outer edge
      b.color(brass); for (let i = 0; i < N; i++) { const a0 = g + dir * (i / N) * Math.PI * 2, a1 = g + dir * ((i + 1) / N) * Math.PI * 2; b.tube(f, [cx + Math.cos(a0) * ro, y0 + (i * TH) / N + 1.0, cz + Math.sin(a0) * ro], [cx + Math.cos(a1) * ro, y0 + ((i + 1) * TH) / N + 1.0, cz + Math.sin(a1) * ro], 0.025, 5); }
    }
    // keep walkers on the treads: a ring collider with an opening toward the room/north balcony, closed per level so
    // nobody steps off a landing into the drop (ground: only the rising side open; tier 2: only the arriving side)
    const rr = ro + 0.07, seg = 24, gap = 0.55, pt = (t: number): [number, number] => [cx + Math.cos(g + dir * t) * rr, cz + Math.sin(g + dir * t) * rr];
    for (let i = 0; i < seg; i++) { const t0 = (i / seg) * Math.PI * 2, t1 = ((i + 1) / seg) * Math.PI * 2; if (t1 <= gap || t0 >= Math.PI * 2 - gap) continue; const [ax, az] = pt(t0), [bx, bz] = pt(t1); R.space.seg(ax, az, bx, bz, 0.08, -1, top + 1.2); }
    const [p0x, p0z] = pt(0), [p1x, p1z] = pt(gap), [p2x, p2z] = pt(-gap);
    R.space.seg(p0x, p0z, p1x, p1z, 0.08, top - 0.4, top + 1.2); // + side: open at ground and tier 1
    R.space.seg(p0x, p0z, p2x, p2z, 0.08, -1, 1.5); // − side: open at tiers 1 and 2
    R.space.seg(cx, cz, p0x, p0z, 0.08, -1, 1.5); R.space.seg(cx, cz, p0x, p0z, 0.08, top - 0.4, top + 1.2); // radial barrier at the seam
    // fill the pockets between the round stair and the square well's corners (no wedging between ring and walls)
    for (const ux of [-1, 1]) for (const uz of [-1, 1]) R.space.box(cx + ux * 0.72, cz + uz * 0.72, cx + ux * (C / 2 + 0.05), cz + uz * (C / 2 + 0.05), -1, top + 1.2);
  }
  // slender iron columns under the balcony edges
  for (let i = 0; i <= 5; i++) { const z = -3.667 * i - 0.05; for (const x of [-XI, XI]) { b.color(iron); b.cyl(f, x, 0, z, 0.07, TH * 2, 8, { top: false }); b.color(brass); for (const y of [0, TH - 0.36, TH * 2 - 0.36]) b.cyl(f, x, y, z, 0.11, 0.2, 8); R.space.circle(x, z, 0.1, 0, TH * 2); } }
  // bookcases on every tier along both side walls and the end wall
  for (const s of "we") tiers.forEach((y, ti) => bays.forEach((zb, i) => {
    const R1 = { ...S, y };
    if (i % 2 === 0) put(R, R1, s, zb, () => bookcase(R, 3.5, 2.55, 0.32, oak));
    else for (const d of [-1.15, 1.15]) if (zb + d > ZN + 0.7) put(R, R1, s, zb + d, () => bookcase(R, 1.2, 2.55, 0.32, oak));
  }));
  tiers.forEach((y) => { for (const x of [-3.05, 3.05]) put(R, { ...S, y }, "n", x, () => bookcase(R, 1.4, 2.55, 0.32, oak)); });
  for (const x of [-3.6, 3.6]) put(R, S, "s", x, () => bookcase(R, 3.4, 2.9, 0.34, oak));
  // alcove stacks under the balconies
  for (let i = 1; i <= 5; i++) { const z = -3.667 * i - 0.05; for (const sx of [-1, 1]) { if (sx < 0 && i === 1) continue; for (const d of [1, -1]) b.at(sx * (X - 0.95), 0, z + d * 0.01, d > 0 ? 0 : Math.PI, () => bookcase(R, 1.5, 2.5, 0.3, oak)); } }
  // reading room floor
  rug(R, -2.3, -19, 2.3, -2.6, "#7d221c", "#c9a35a");
  for (const z of [-16.5, -12.3, -8.1]) {
    b.at(0, 0, z, 0, () => { table(R, 1.3, 3.0, 0.76, "#6b4426"); deskLamp(R, 0, 0.76, -0.8, 0.7); deskLamp(R, 0, 0.76, 0.8, 0.7); });
    for (const dz of [-0.9, 0, 0.9]) { b.at(-1.0, 0, z + dz, Math.PI / 2, () => chair(R, "#5a3a24", "#6b2620")); b.at(1.0, 0, z + dz, -Math.PI / 2, () => chair(R, "#5a3a24", "#6b2620")); }
    for (const sx of [-1, 1]) R.space.box(sx * 0.78, z - 1.15, sx * 1.22, z + 1.15, 0, 0.9); // the chair rows are one solid (no squeezing between chairs)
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
