/** Reusable architectural parts: classical columns, steps, pediments. All emit in the MeshBuilder's current frame. */
import type { MeshBuilder } from "../builder";
import type { RGB } from "../util";
import { nextFlight, realGround, surfBox } from "../surfaces";

export type Order = "doric" | "ionic" | "corinthian" | "tuscan";

/** Column standing at local (cu, cd), base at v0, total height h, lower shaft radius r. */
export function column(mb: MeshBuilder, bk: string, cu: number, cd: number, v0: number, h: number, r: number, order: Order = "tuscan", segs = 12) {
  const b = mb.bucket(bk);
  const baseH = order === "doric" ? 0 : r * 0.55, capH = order === "corinthian" ? r * 2.2 : order === "ionic" ? r * 0.9 : r * 0.75;
  const s0 = v0 + baseH, s1 = v0 + h - capH, sh = s1 - s0, rt = r * 0.84;
  if (baseH > 0) {
    mb.box(b, cu - r * 1.35, cu + r * 1.35, v0, v0 + baseH * 0.4, cd - r * 1.35, cd + r * 1.35, 31);
    mb.lathe(b, cu, cd, [r * 1.28, v0 + baseH * 0.4, r * 1.28, v0 + baseH * 0.7, r * 1.08, v0 + baseH * 0.82, r, s0], segs);
  }
  // shaft with entasis (slight swelling in the lower third)
  mb.lathe(b, cu, cd, [r, s0, r * 0.995, s0 + sh * 0.33, r * 0.945, s0 + sh * 0.66, rt, s1], segs);
  if (order === "corinthian") {
    mb.lathe(b, cu, cd, [rt * 1.05, s1, rt * 1.12, s1 + capH * 0.35, rt * 1.2, s1 + capH * 0.5, rt * 1.32, s1 + capH * 0.82, rt * 1.6, s1 + capH * 0.9], segs);
    mb.box(b, cu - rt * 1.55, cu + rt * 1.55, s1 + capH * 0.9, v0 + h, cd - rt * 1.55, cd + rt * 1.55, 63);
  } else if (order === "ionic") {
    mb.lathe(b, cu, cd, [rt, s1, rt * 1.12, s1 + capH * 0.3, rt * 1.18, s1 + capH * 0.55], segs);
    mb.box(b, cu - rt * 1.25, cu + rt * 1.25, s1 + capH * 0.55, v0 + h, cd - rt * 1.2, cd + rt * 1.2, 63);
    // volutes: scroll blocks to either side
    for (const sg of [-1, 1]) mb.box(b, cu + sg * rt * 1.5 - rt * 0.36, cu + sg * rt * 1.5 + rt * 0.36, s1 + capH * 0.05, s1 + capH * 0.8, cd - rt * 1.12, cd + rt * 1.12, 63);
  } else {
    mb.lathe(b, cu, cd, [rt, s1, rt * 1.04, s1 + capH * 0.2, rt * 1.3, s1 + capH * 0.55], segs);
    mb.box(b, cu - rt * 1.4, cu + rt * 1.4, s1 + capH * 0.55, v0 + h, cd - rt * 1.4, cd + rt * 1.4, 63);
  }
}

/**
 * Flight of steps descending outward (+d) from a landing at height `top`; ground is at `ground` (the door's grade).
 * Where the real terrain (surfaces.realGround) falls away below that grade in front of the flight, more treads carry
 * the flight on down until its last riser stands on the terrain, and every block reaches down below the lowest
 * terrain under the flight (a solid plinth, never a hanging slab). Returns total depth.
 */
export function steps(mb: MeshBuilder, bk: string, u0: number, u1: number, top: number, ground: number, d0: number, landing: number, maxSteps = 14): number {
  const b = mb.bucket(bk);
  const drop = top - ground;
  let n = Math.max(0, Math.min(maxSteps, Math.round(drop / 0.165)));
  const G = realGround(), um = (u0 + u1) / 2;
  // lowest real terrain (local v) across the flight's width at depth d
  const grade = (d: number) => G ? Math.min(G(mb.wx(u0, d), mb.wz(u0, d)), G(mb.wx(um, d), mb.wz(um, d)), G(mb.wx(u1, d), mb.wz(u1, d))) - mb.oy : ground;
  const run = 0.31;
  let rise = n > 0 ? drop / n : 0.165;
  // extend: while the step off the last tread onto the real terrain in front of it is more than a riser and a half
  let extra = 0;
  if (G) {
    const foot = (k: number) => d0 + landing + Math.max(0, k - 1) * run; // front edge of tread k-1 (k treads incl. landing)
    const lastTop = (k: number) => top - Math.max(0, k - 1) * rise;
    if (n <= 1 && lastTop(Math.max(1, n)) - grade(foot(Math.max(1, n)) + 0.15) > 0.3) { n = Math.max(n, 2); rise = Math.max(0.12, Math.min(0.19, (top - grade(foot(1) + 0.15)) / 2)); }
    rise = Math.min(Math.max(rise, 0.12), 0.2);
    while (extra < 40 && lastTop(n + extra) - grade(foot(n + extra) + 0.15) > rise * 1.5) extra++;
  }
  const nT = n + extra;
  let low = ground;
  if (G) { low = Math.min(low, grade(d0 + 0.05)); for (let k = 1; k <= Math.max(1, nT); k++) low = Math.min(low, grade(d0 + landing + (k - 1) * run - 0.05)); }
  const bottom = Math.min(ground, low) - 0.5;
  mb.box(b, u0, u1, bottom, top, d0, d0 + landing, 29);
  const fl = nextFlight(); // collision export (surfaces.ts): landing + treads are walkable
  surfBox(mb, u0, u1, d0, d0 + landing, top, bottom, fl);
  if (nT <= 1) return landing;
  for (let j = 1; j < nT; j++) { mb.box(b, u0, u1, bottom, top - j * rise, d0 + landing + (j - 1) * run, d0 + landing + j * run, 29); surfBox(mb, u0, u1, d0 + landing + (j - 1) * run, d0 + landing + j * run, top - j * rise, bottom, fl); }
  return landing + (nT - 1) * run;
}

/** Triangular pediment front between (u0,u1) at base v with given rise, at depth d; tympanum recessed. */
export function pediment(mb: MeshBuilder, bk: string, u0: number, u1: number, v: number, rise: number, dBack: number, dFront: number, roofBk?: string, roofC?: RGB) {
  const b = mb.bucket(bk), um = (u0 + u1) / 2, e = 0.16;
  // tympanum (recessed)
  mb.t3(b, u0, v, dFront - 0.12, u1, v, dFront - 0.12, um, v + rise, dFront - 0.12);
  // raking cornices: two sloped slabs
  const L = Math.hypot(um - u0, rise), nu = -rise / L, nv = (um - u0) / L;
  const th = 0.22;
  for (const sg of [-1, 1]) {
    const a = sg < 0 ? u0 - e : u1 + e, n = sg < 0 ? nu : -nu;
    // front face of the raking cornice
    const pA = [a, v], pB = [um, v + rise], pC = [um + 0 * n, v + rise + th / nv], pD = [a + n * th, v + nv * th];
    if (sg < 0) mb.q(b, pA[0], pA[1], dFront + e, pB[0], pB[1], dFront + e, pC[0], pC[1], dFront + e, pD[0], pD[1], dFront + e);
    else mb.q(b, pB[0], pB[1], dFront + e, pA[0], pA[1], dFront + e, pD[0], pD[1], dFront + e, pC[0], pC[1], dFront + e);
    // soffit under the raking cornice
    if (sg < 0) mb.q(b, pA[0], pA[1], dFront - 0.12, pB[0], pB[1], dFront - 0.12, pB[0], pB[1], dFront + e, pA[0], pA[1], dFront + e);
    else mb.q(b, pB[0], pB[1], dFront - 0.12, pA[0], pA[1], dFront - 0.12, pA[0], pA[1], dFront + e, pB[0], pB[1], dFront + e);
    // roof slope on top
    const rb = mb.bucket(roofBk ?? bk);
    const sr = mb.cr, sg2 = mb.cg, sb = mb.cb;
    if (roofC) mb.color(roofC);
    if (sg < 0) mb.q(rb, pD[0], pD[1], dFront + e, pC[0], pC[1], dFront + e, pC[0], pC[1], dBack, pD[0], pD[1], dBack);
    else mb.q(rb, pC[0], pC[1], dFront + e, pD[0], pD[1], dFront + e, pD[0], pD[1], dBack, pC[0], pC[1], dBack);
    mb.cr = sr; mb.cg = sg2; mb.cb = sb;
  }
}
