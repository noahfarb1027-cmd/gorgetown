/**
 * Uris Library (fac 2010): the A.D. White Library (data/interiors/2010.json) — a cruciform room: a tall reading-room nave
 * crossed midway by two shallow arms, three tiers of stacks on every arm of the cross, wrought-iron balconies whose
 * runs across the arm mouths are the crosswalks, iron scroll corbels, spiral stairs in the corners, ruby-red carpet,
 * and the Moscow-cast bell on display in one arm, the carved folding map cabinet in the other.
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { rect, put, door, win, plaque, segL, boxL, railing, bookcase, table, chair, sofa, deskLamp, pendant, stair, rug, beams, type Opening, type Surf } from "../kit/parts";

export function adWhite(c: Ctx): InteriorHandle {
  const R = new Room({ id: "2010:adwhite", title: "A.D. White Library", crumbs: ["CENTRAL CAMPUS", "URIS LIBRARY"], quality: c.quality, bg: "#0f0c09", ambDay: [0.3, 0.29, 0.27], ambNight: [0.045, 0.045, 0.055], tess: 1.0, aoDist: 1.6, bounce: 0.4 });
  const b = R.b, f = R.flat, X = 6, Z = -22, H = 10.2, TH = 3.3, BD = 2.1, XI = X - BD, ZN = Z + BD;
  const S = { x0: -X, z0: Z, x1: X, z1: 0 }, wall: Surf = { mat: "concrete", color: "#dccfb2" }, iron = "#2b302d", brass = "#b8924e", oak = "#5a3a24";
  const bays = [0, 1, 2, 3, 4, 5].map((i) => -1.833 - i * 3.667), tiers = [0, TH, TH * 2];
  // the cross arms open off the nave between bays 1 and 4 (z ZA0..ZA1), XA deep; their own balconies are BA deep
  const ZA0 = -14.67, ZA1 = -7.33, ZAM = (ZA0 + ZA1) / 2, XA = 10.4, BA = 1.6, inArm = (z: number) => z > ZA0 - 0.2 && z < ZA1 + 0.2;
  const sideOps: Opening[] = [{ u: ZAM, w: ZA1 - ZA0, y1: H, walk: true }], WW = 0.95, WH = 2.0, WS = 0.75;
  for (const t of tiers) for (const i of [1, 5]) sideOps.push({ u: bays[i], w: WW, y0: t + WS, y1: t + WS + WH });
  const nOps: Opening[] = [-1.6, 0, 1.6].map((u) => ({ u, w: 1.15, y0: 1.2, y1: 8.6 }));
  rect(R, { ...S, h: H, wall, floor: { mat: "chevron", color: "#9a6c40" }, ceil: { mat: "flat", color: "#e6dcc4" }, w: sideOps, e: sideOps, n: nOps,
    s: [{ u: 0, w: 1.9, y1: 2.5 }, { u: -3.6, w: 1.3, y0: 4.2, y1: 8.4 }, { u: 3.6, w: 1.3, y0: 4.2, y1: 8.4 }], reveal: 0.4 });
  put(R, S, "s", 0, () => door(R, 1.9, 2.5, { exit: true, color: oak, frame: "#3a2616", depth: 0.4 })); R.exit([0, 0, -0.8], "Back to Uris Library");
  for (const x of [-3.6, 3.6]) put(R, S, "s", x, () => win(R, 1.3, 4.2, 4.2, { arch: 0.65, wall, depth: 0.4, frame: "#4a3626", nx: 2, ny: 3, k: 0.8 }));
  for (const u of [-1.6, 0, 1.6]) put(R, S, "n", u, () => win(R, 1.15, 7.4, 1.2, { arch: 0.575, wall, depth: 0.4, frame: "#4a3626", nx: 2, ny: 6, k: 0.55 }));
  for (const s of "we") for (const t of tiers) for (const i of [1, 5]) put(R, S, s, bays[i], () => win(R, WW, WH, t + WS, { depth: 0.4, frame: "#4a3626", nx: 1, ny: 3, k: 0.9 }));
  // ── the cross arms: walls, ruby carpet, a tall window per tier in each end wall, their own balconies ──
  const armOps: Opening[] = tiers.map((t) => ({ u: ZAM, w: 1.1, y0: t + 0.6, y1: t + 2.9 }));
  for (const sx of [-1, 1]) {
    const A = sx > 0 ? { x0: X, z0: ZA0, x1: XA, z1: ZA1 } : { x0: -XA, z0: ZA0, x1: -X, z1: ZA1 }, end = sx > 0 ? "e" : "w";
    rect(R, { ...A, h: H, wall, floor: { mat: "carpet", color: "#8e1f2c" }, ceil: { mat: "flat", color: "#e6dcc4" }, [end]: armOps, skip: sx > 0 ? "w" : "e", reveal: 0.4 });
    for (const t of tiers) put(R, A, end, ZAM, () => win(R, 1.1, 2.3, t + 0.6, { arch: 0.55, depth: 0.4, frame: "#4a3626", nx: 2, ny: 3, k: 0.8 }));
    beams(R, A.x0, A.z0, A.x1, A.z1, H, 2, "z", 0.3, 0.26, "#cfc2a4");
    // stacks on all three tiers: flanking the end window, and along both side walls of the arm
    tiers.forEach((y) => {
      for (const d of [-2.35, 2.35]) put(R, { ...A, y }, end, ZAM + d, () => bookcase(R, 2.2, 2.55, 0.32, oak));
      for (const sd of "ns") put(R, { ...A, y }, sd, sx * (X + (XA - X) / 2 + (y ? 0 : 0.35)), () => bookcase(R, y ? 2.4 : 2.9, 2.55, 0.32, oak));
    });
    // arm balconies (end + both sides, around a light well), iron fascia, lace rails on the well edges
    const xe = sx * (XA - BA), xm = sx * X, xo = sx * XA, zn = ZA0 + BA, zs = ZA1 - BA;
    tiers.slice(1).forEach((y) => {
      const slab = (x0: number, z0: number, x1: number, z1: number) => { const a = Math.min(x0, x1), c = Math.max(x0, x1); b.color(iron); b.box(f, a, y - 0.16, z0, c, y, z1, "yxXzZ"); b.color("#7a5a3c"); b.box(R.mat("planks"), a, y, z0, c, y + 0.004, z1, "Y"); R.space.floor(a, z0, c, z1, y); };
      slab(xe, ZA0, xo, ZA1); slab(xm, ZA0, xe, zn); slab(xm, zs, xe, ZA1);
      b.at(Math.min(xm, xe), 0, zn, 0, () => railing(R, 0, Math.abs(xe - xm), y, { color: iron, lace: true, h: 1.05 }));
      b.at(Math.min(xm, xe), 0, zs, 0, () => railing(R, 0, Math.abs(xe - xm), y, { color: iron, lace: true, h: 1.05 }));
      b.at(xe, 0, zs, Math.PI / 2, () => railing(R, 0, zs - zn, y, { color: iron, lace: true, h: 1.05 }));
      // the nave's side balcony runs on across the arm mouth as a crosswalk: rail its outer edge too
      b.at(xm, 0, zs, Math.PI / 2, () => railing(R, 0, zs - zn, y, { color: iron, lace: true, h: 1.05 }));
      b.color(brass); b.box(f, Math.min(xm, xe), y - 0.2, zn - 0.02, Math.max(xm, xe), y - 0.16, zn + 0.02, "zZy"); b.box(f, Math.min(xm, xe), y - 0.2, zs - 0.02, Math.max(xm, xe), y - 0.16, zs + 0.02, "zZy");
      // wrought-iron scroll corbels under the slab edges
      for (const dz of [-0.85, 0.85]) corbel(R, xo, y, ZAM + dz, sx > 0 ? -Math.PI / 2 : Math.PI / 2, iron);
    });
    // the Russian bell on a low oak stand (east arm), the carved folding map cabinet (west arm)
    if (sx > 0) b.at(sx * (X + 2.2), 0, ZAM, 0, () => { b.color(oak); b.box(R.mat("grain"), -0.55, 0, -0.55, 0.55, 0.45, 0.55, "xXYzZ"); b.color("#5c4a2e"); b.box(f, -0.04, 0.45, -0.04, 0.04, 1.75, 0.04, "xXzZ"); b.box(f, -0.5, 1.7, -0.05, 0.5, 1.8, 0.05);
      b.color("#6f5428"); b.at(0, 0.62, 0, 0, () => b.lathe(R.mat("polish"), [[0.02, 1.0], [0.16, 0.98], [0.2, 0.85], [0.23, 0.5], [0.3, 0.2], [0.38, 0.05], [0.36, 0.0]], 16, true, false));
      b.color("#c9a66b"); b.cyl(f, 0, 0.82, 0, 0.27, 0.05, 16, { top: false, bot: false }); boxL(R, 0, 0, 1.15, 1.15, 0, 1.8); });
    if (sx > 0) b.at(sx * (X + 2.2), 0, ZAM + 0.62, 0, () => plaque(R, [["The Russian Bell", 1.1], "Cast in Moscow · rung at closing", "time until the early 1960s"], 0, 0.3, 0.22, { px: 34, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }, null));
    else b.at(sx * (X + 2.0), 0, ZAM, Math.PI / 2, () => { b.color("#4a2e1a"); b.box(R.mat("grain"), -1.1, 0, -0.45, 1.1, 0.95, 0.45, "xXYzZ"); b.color("#3a2414"); for (const u of [-0.55, 0.55]) b.box(f, u - 0.5, 0.15, 0.45, u + 0.5, 0.85, 0.47, "xXyYZ"); b.color("#c9a66b"); for (const u of [-0.55, 0.55]) b.box(f, u - 0.06, 0.48, 0.47, u + 0.06, 0.52, 0.5, "xXyYZ");
      b.color("#5a3a24"); b.box(R.mat("grain"), -1.05, 0.95, -0.4, 1.05, 1.0, 0.4); b.color("#e8dcc0"); b.at(0, 1.0, 0, 0.08, () => b.box(f, -0.6, 0, -0.32, 0.6, 0.008, 0.32, "Y")); boxL(R, 0, 0, 2.3, 1.0, 0, 1.1); });
    R.lamp([sx * (X + 2.2), 2.8, ZAM], "#ffd29a", 1.6, 6, { day: 0.5, size: 0.6, shadow: false });
    for (const y of tiers.slice(1)) R.lamp([sx * (XA - 0.8), y + 2.6, ZAM], "#ffd29a", 1.1, 5, { day: 0.5, size: 0.6, shadow: false });
  }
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
    b.color(iron); b.cyl(f, cx, 0, cz, ri, top + 1.1, 8, { top: true }); R.space.circle(cx, cz, 0.36, -1, top + 2); // keep walkers off the steep narrow inner ends of the treads
    for (let k = 0; k < turns; k++) {
      for (let i = 0; i < N; i++) { const a = g + dir * ((i + 0.5) / N) * Math.PI * 2, y = k * TH + ((i + 1) * TH) / N; b.at(cx, y, cz, -a, () => { b.color(i % 2 ? iron : "#3a3530"); b.box(f, ri, -0.05, -0.19, ro, 0, 0.19, "yYzZX"); if (i > 1 && i < N - 2) { b.color(brass); b.box(f, ro - 0.04, 0, -0.012, ro - 0.01, 0.95, 0.012, "xXzZ"); } }); } // no balusters across the open entry / landing sides
      const y0 = k * TH; R.space.patch(cx - ro - 0.1, cz - ro - 0.1, cx + ro + 0.1, cz + ro + 0.1, (px, pz) => y0 + (ang(px, pz) / (Math.PI * 2)) * TH, (px, pz) => { const r = Math.hypot(px - cx, pz - cz); return r > ri && r < ro + 0.05; });
      // brass handrail: a helix at the outer edge
      b.color(brass); for (let i = 2; i < N - 2; i++) { const a0 = g + dir * (i / N) * Math.PI * 2, a1 = g + dir * ((i + 1) / N) * Math.PI * 2; b.tube(f, [cx + Math.cos(a0) * ro, y0 + (i * TH) / N + 1.0, cz + Math.sin(a0) * ro], [cx + Math.cos(a1) * ro, y0 + ((i + 1) * TH) / N + 1.0, cz + Math.sin(a1) * ro], 0.025, 5); }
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
  // slender iron columns under the balcony edges, scroll corbels jutting from their heads along the slab edge
  for (let i = 0; i <= 5; i++) { const z = -3.667 * i - 0.05; for (const x of [-XI, XI]) { for (const y of tiers.slice(1)) for (const ry of i ? [0, Math.PI] : [Math.PI]) corbel(R, x, y, z, ry, iron); b.color(iron); b.cyl(f, x, 0, z, 0.07, TH * 2, 8, { top: false }); b.color(brass); for (const y of [0, TH - 0.36, TH * 2 - 0.36]) b.cyl(f, x, y, z, 0.11, 0.2, 8); R.space.circle(x, z, 0.1, 0, TH * 2); } }
  // bookcases on every tier along both side walls and the end wall
  for (const s of "we") tiers.forEach((y, ti) => bays.forEach((zb, i) => {
    const R1 = { ...S, y }; if (inArm(zb)) return; void ti;
    if (i % 2 === 0) put(R, R1, s, zb, () => bookcase(R, 3.5, 2.55, 0.32, oak));
    else for (const d of [-1.15, 1.15]) if (zb + d > ZN + 0.7 && !inArm(zb + d)) put(R, R1, s, zb + d, () => bookcase(R, 1.2, 2.55, 0.32, oak));
  }));
  tiers.forEach((y) => { for (const x of [-3.05, 3.05]) put(R, { ...S, y }, "n", x, () => bookcase(R, 1.4, 2.55, 0.32, oak)); });
  for (const x of [-3.6, 3.6]) put(R, S, "s", x, () => bookcase(R, 3.4, 2.9, 0.34, oak));
  // alcove stacks under the balconies
  for (let i = 1; i <= 5; i++) { const z = -3.667 * i - 0.05; if (i === 3) continue; for (const sx of [-1, 1]) { if (sx < 0 && i === 1) continue; for (const d of [1, -1]) b.at(sx * (X - 0.95), 0, z + d * 0.01, d > 0 ? 0 : Math.PI, () => bookcase(R, 1.5, 2.5, 0.3, oak)); } }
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
  for (const y of tiers) for (const z of [-18, -4]) for (const x of [-X + 1.05, X - 1.05]) R.lamp([x, y + 2.75, z], "#ffd29a", 1.3, 5.5, { day: 0.6, size: 0.6, shadow: false });
  R.fact("A.D. White Library", "Andrew Dickson White, Cornell's first president, gave the university his personal library of some 30,000 volumes. This room was built to hold it: three tiers of iron stacks and balconies wrapped around a reading room.");
  R.fact("The room", "The library is cross-shaped: on every arm of the cross three tiers of stacks rise behind balconies, crosswalks and jutting corbels covered in wrought-iron scrollwork, reached by spiral stairs in the corners. The bare wood floor was carpeted deep green, then ruby red in the 1980s.");
  R.fact("The building", "Uris Library was the university's first library building, designed by William Henry Miller and opened in 1891.");
  return R.finish({ pos: [0, 0, -1.9], ry: 0 });
}

/** Wrought-iron scroll corbel under a balcony edge at (x, y, z), projecting along local +z (lace-filled bracket). */
function corbel(R: Room, x: number, y: number, z: number, ry: number, iron: string) {
  const b = R.b; b.at(x, 0, z, ry, () => {
    b.occ = false; b.color(iron); b.beam(R.flat, [0, y - 1.15, -0.02], [0, y - 0.18, 0.7], 0.05, 0.05, [1, 0, 0]); b.box(R.flat, -0.025, y - 1.2, -0.03, 0.025, y - 0.16, 0.0, "xXzZ");
    const lc = R.mat("lace"); b.tri(lc, [0, y - 1.12, 0.01], [0, y - 0.2, 0.66], [0, y - 0.2, 0.01]); b.occ = true;
  });
}
