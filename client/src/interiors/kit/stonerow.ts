/**
 * "White Hall style": the architectural vocabulary of the renovated Stone Row interiors (White Hall's 2003 restoration,
 * matched to photos of its atrium and corridor), as reusable kit pieces. Everything is emitted in the builder's current
 * local frame (use `R.b.at`), merged into the room's per-material buckets like the rest of the kit (one draw call per
 * material, lit by the bake) — sconces, balusters and pendants cost triangles, not draw calls.
 *
 *  - srWall:      butter-yellow plaster over golden-oak raised-panel wainscot (~1.42 m) with a moulded cap rail and a
 *                 grey slate base; openings as `wallRun` (doors and arches cut the collider).
 *  - srArch:      big segmental oak arch through a wall: beadboard jambs, panelled soffit, oak architrave both faces.
 *  - srDoor:      oak door with a glazed transom in a beadboard-lined, oak-cased opening.
 *  - srSconce:    double frosted-glass globe sconce on a dark bronze arm (mounted at the wainscot cap).
 *  - srPendant:   opal "schoolhouse" pendant.
 *  - srBalustrade (+ srCurve): taupe Arts-and-Crafts balustrade — rectangular frames, vertical bars, arched inner loops,
 *                 oak or taupe top rail; level or raking (stairs).
 *  - srWallRail:  oak wall handrail on bronze brackets.
 *  - srStair:     straight flight of slate treads with taupe stringers and a white soffit; walkable ramp + colliders.
 *  - srCeiling:   white ceiling with a shallow recessed panel framed by mouldings, cove trim at the walls.
 *  - srShell:     a rectangular room in the style (slate floor, srWalls, srCeiling).
 *  - srRecess:    a round-arched blind recess in plaster.
 */
import type { Room } from "./room";
import type { RGB, V3 } from "./builder";
import { wallRun, onWall, segL, boxL, archPts, poly, win, type Opening, type Col, type Surf } from "./parts";

/** The palette (sRGB), from the photos: golden oak, butter-yellow plaster, white ceilings, grey-green slate, taupe paint. */
export const SR = {
  oak: "#94612f", oakDark: "#6c4421", oakTrim: "#7f5228",
  plaster: "#f0cc7c", ceil: "#f4f2ec", slate: "#465150", slateBase: "#3a413e",
  taupe: "#76665d", taupeDark: "#5c4f48", bronze: "#33291f",
};
export const CAP = 1.42;
const GLOBE_DAY: RGB = [1.75, 1.8, 1.85], GLOBE_NIGHT: RGB = [2.5, 2.35, 2.05];
export const PLASTER: Surf = { mat: "concrete", color: SR.plaster };
export const CEIL: Surf = { mat: "concrete", color: SR.ceil };

/** Wall opening in the style: `arch` = segmental oak arch (rise), `door` = oak door + transom drawn by the caller. */
export interface SROp extends Opening { arch?: number }

/**
 * Wall in the local plane z = 0 from x = 0..len facing +z, floor y = 0 to `h`: plaster over the oak wainscot.
 * Openings reaching below the cap interrupt the panels. `collide` as wallRun (default: yes).
 */
export function srWall(R: Room, len: number, h: number, ops: SROp[] = [], o: { reveal?: number; collide?: boolean; cap?: number; plain?: boolean; thick?: number } = {}) {
  const b = R.b, cap = o.plain ? 0 : o.cap ?? CAP, rv = o.reveal ?? 0.3;
  const wops = ops.map((p) => (p.arch ? { ...p, r: 0 } : p));
  if (cap > 0) {
    wallRun(R, { mat: "beadboard", color: SR.oak }, len, 0, cap, wops, { reveal: rv, collide: o.collide, thick: o.thick });
    wallRun(R, PLASTER, len, cap, h, wops, { reveal: rv, collide: false });
    wainscot(R, len, cap, wops.filter((p) => (p.y0 ?? 0) < cap).map((p) => [p.u - p.w / 2 - (p.arch ? 0.2 : 0.1), p.u + p.w / 2 + (p.arch ? 0.2 : 0.1)] as [number, number]));
  } else wallRun(R, PLASTER, len, 0, h, wops, { reveal: rv, collide: o.collide, thick: o.thick });
  void b;
}

/** Raised-panel wainscot face along x = 0..len, skipping the given [a, b] ranges: panels, cap rail, slate base. */
export function wainscot(R: Room, len: number, cap = CAP, gaps: [number, number][] = []) {
  const b = R.b, pm = R.mat("oakpanel"), f = R.flat, runs: [number, number][] = [];
  let x = 0;
  for (const [a, c] of gaps.slice().sort((p, q) => p[0] - q[0])) { if (a > x + 0.05) runs.push([x, Math.min(a, len)]); x = Math.max(x, c); }
  if (len > x + 0.05) runs.push([x, len]);
  for (const [a, c] of runs) {
    const n = Math.max(1, Math.round((c - a) / 0.5)), y0 = 0.15, y1 = cap - 0.08;
    b.color(SR.oak); b.quad(pm, [a, y0, 0.022], [c, y0, 0.022], [c, y1, 0.022], [a, y1, 0.022], [0, 0, n, 1]);
    b.color(SR.oakTrim); b.box(f, a, y1 - 0.01, 0, c, cap - 0.025, 0.05, "yYZ"); b.box(f, a, cap - 0.025, 0, c, cap + 0.02, 0.075, "yYZ"); b.box(f, a, cap + 0.02, 0, c, cap + 0.045, 0.04, "YZ");
    b.color(SR.slateBase); b.box(R.mat("slate"), a, 0, 0, c, y0, 0.035, "YZ");
  }
}

/**
 * Segmental oak arch through a wall of thickness `t` (local frame of face A: plane z = 0, facing +z; face B at z = −t),
 * centred on x = 0: opening w wide, springing at `ys`, rising `rise`. The wall faces must leave a rectangular hole up to
 * ys + rise (srWall does, for an SROp with `arch`). Draws beadboard jambs, a panelled soffit, plaster spandrels and an
 * oak architrave on both faces. Floor across the thickness is the caller's.
 */
export function srArch(R: Room, w: number, ys: number, rise: number, t: number, o: { spandrel?: boolean; trim?: number } = {}) {
  const b = R.b, f = R.flat, bb = R.mat("beadboard"), pm = R.mat("concrete"), n = 12, tr = o.trim ?? 0.17;
  const ap = archPts(w, rise, n).map((p) => [p[0], p[1] + ys] as [number, number]), top = ys + rise + 0.001;
  // jambs (beadboard, facing into the opening)
  b.color(SR.oak);
  b.quad(bb, [-w / 2, 0, 0], [-w / 2, 0, -t], [-w / 2, ys, -t], [-w / 2, ys, 0]);
  b.quad(bb, [w / 2, 0, -t], [w / 2, 0, 0], [w / 2, ys, 0], [w / 2, ys, -t]);
  // soffit: beadboard boards across the thickness, with two panel ribs
  for (let i = 0; i < ap.length - 1; i++) { const p = ap[i], q = ap[i + 1]; b.color(SR.oak, 0.92); b.quad(bb, [p[0], p[1], 0], [q[0], q[1], 0], [q[0], q[1], -t], [p[0], p[1], -t], undefined, 9); }
  b.color(SR.oakTrim);
  for (const k of [Math.floor(n * 0.5), Math.floor(n * 1.5)]) { const p = ap[k]; b.at(p[0], p[1], -t / 2, 0, () => b.box(f, -0.04, -0.035, -t / 2, 0.04, 0.0, t / 2, "xXy")); }
  // both faces: plaster spandrels (above the curve, below ys + rise) and the oak architrave following the arch
  for (const face of [0, 1]) b.at(0, 0, face ? -t : 0, face ? Math.PI : 0, () => {
    if (o.spandrel ?? true) {
      const half = ap.slice(0, n + 1); b.color(SR.plaster);
      poly(R, pm, [[w / 2, ys], [w / 2, top], [0, top], ...half.slice(1, -1).reverse()], 0);
      poly(R, pm, [[-w / 2, ys], [-w / 2, top], [0, top], ...half.slice(1, -1).reverse().map((p) => [-p[0], p[1]] as [number, number])], 0);
    }
    const outer = archPts(w + 2 * tr, rise + tr, n).map((p) => [p[0], p[1] + ys] as [number, number]);
    b.color(SR.oakTrim);
    for (let i = 0; i < ap.length - 1; i++) {
      const p = ap[i], q = ap[i + 1], P = outer[i], Q = outer[i + 1];
      b.quad(f, [q[0], q[1], 0.05], [p[0], p[1], 0.05], [P[0], P[1], 0.05], [Q[0], Q[1], 0.05], undefined, 9);
      b.quad(f, [Q[0], Q[1], 0.05], [P[0], P[1], 0.05], [P[0], P[1], 0], [Q[0], Q[1], 0], undefined, 9);
    }
    for (const s of [-1, 1]) b.box(f, s > 0 ? w / 2 : -w / 2 - tr, 0, 0, s > 0 ? w / 2 + tr : -w / 2, ys, 0.05, "xXZ");
  });
}

/** Oak door with a glazed transom (local wall frame, centred x = 0): opening w × (h + transom). Leaf at `depth`. */
export function srDoor(R: Room, w: number, h: number, o: { transom?: number; depth?: number; glass?: boolean; label?: string; open?: boolean } = {}) {
  const b = R.b, f = R.flat, tm = o.transom ?? 0.45, d = o.depth ?? 0.25, H = h + tm, cs = 0.11;
  b.color(SR.oakTrim);
  b.box(f, -w / 2 - cs, 0, 0, -w / 2, H + cs, 0.04, "xXZ"); b.box(f, w / 2, 0, 0, w / 2 + cs, H + cs, 0.04, "xXZ");
  b.box(f, -w / 2 - cs - 0.03, H, 0, w / 2 + cs + 0.03, H + cs + 0.04, 0.06, "xXyYZ");
  b.color(SR.oak); const bb = R.mat("beadboard");
  b.quad(bb, [-w / 2, 0, 0], [-w / 2, 0, -d], [-w / 2, H, -d], [-w / 2, H, 0]); b.quad(bb, [w / 2, 0, -d], [w / 2, 0, 0], [w / 2, H, 0], [w / 2, H, -d]);
  b.quad(bb, [-w / 2, H, -d], [w / 2, H, -d], [w / 2, H, 0], [-w / 2, H, 0]);
  if (!o.open) {
    // the leaf: two tall raised panels (oakpanel texture), a lock rail, a brass knob
    b.color(SR.oak); b.quad(R.mat("oakpanel"), [-w / 2, 0, -d + 0.04], [w / 2, 0, -d + 0.04], [w / 2, h * 0.5, -d + 0.04], [-w / 2, h * 0.5, -d + 0.04], [0, 0, 1, 1]);
    b.quad(R.mat("oakpanel"), [-w / 2, h * 0.5, -d + 0.04], [w / 2, h * 0.5, -d + 0.04], [w / 2, h, -d + 0.04], [-w / 2, h, -d + 0.04], [0, 0, 1, 1]);
    b.color("#c9a35a"); b.cbox(f, w / 2 - 0.09, 1.0, -d + 0.07, 0.05, 0.05, 0.05);
    segL(R, -w / 2, -d + 0.02, w / 2, -d + 0.02, 0.12, 0, h);
  }
  // transom: glass lit from the room beyond, a mullion, the transom bar
  b.color(SR.oakTrim); b.box(f, -w / 2, h, -d, w / 2, h + 0.07, -d + 0.08, "yYZ");
  b.glow([0.95, 0.85, 0.62], [1.1, 0.9, 0.6]); b.quad(f, [-w / 2, h + 0.07, -d + 0.03], [w / 2, h + 0.07, -d + 0.03], [w / 2, H, -d + 0.03], [-w / 2, H, -d + 0.03]); b.glow(null);
  b.color(SR.oakTrim); for (const x of [-w / 6, w / 6]) b.box(f, x - 0.02, h + 0.07, -d + 0.03, x + 0.02, H, -d + 0.06, "xXZ");
  if (o.label) { const lb = R.label(o.label, { font: "sans", px: 30, ink: "#f4efe2", bg: "#3a2e24", pad: 12 }); R.sign(lb, w / 2 + 0.38, 1.55, 0.03, 0.12); }
}

/** Double frosted-globe sconce on a bronze arm (local wall frame, plane z = 0 facing +z); `y` = backplate centre. */
export function srSconce(R: Room, x: number, y: number, o: { light?: boolean; k?: number } = {}) {
  const b = R.b, f = R.flat; b.occ = false;
  b.color(SR.bronze);
  b.box(f, x - 0.045, y - 0.1, 0, x + 0.045, y + 0.06, 0.03, "xXyYZ");
  b.beam(f, [x, y - 0.02, 0.02], [x, y + 0.06, 0.17], 0.025, 0.025, [0, 1, 0]);
  b.box(f, x - 0.155, y + 0.05, 0.155, x + 0.155, y + 0.075, 0.18, "xXyYzZ");
  for (const s of [-1, 1]) {
    const gx = x + s * 0.145;
    b.color(SR.bronze); b.at(gx, y + 0.075, 0.168, 0, () => b.cyl(f, 0, 0, 0, 0.032, 0.05, 6, { top: false }));
    b.glow(GLOBE_DAY, GLOBE_NIGHT); b.at(gx, y + 0.23, 0.168, 0, () => b.lathe(f, [[0.04, -0.1], [0.1, -0.07], [0.125, 0], [0.105, 0.07], [0.065, 0.1]], 8)); b.glow(null);
  }
  b.occ = true;
  R.halo(x, y + 0.23, 0.17, [1, 0.9, 0.75], 0.85);
  boxL(R, x, 0.17, 0.5, 0.34, y - 0.15, y + 0.4); // keep walkers off the globes
  if (o.light ?? true) R.lamp([x, y + 0.22, 0.45], "#ffe2b8", o.k ?? 0.75, 4.6, { size: 0.45, shadow: false });
}

/** Opal schoolhouse pendant hanging from the ceiling point (x, y, z), `drop` to the shade's fitter. */
export function srPendant(R: Room, x: number, y: number, z: number, drop: number, o: { k?: number; range?: number; light?: boolean } = {}) {
  const b = R.b, f = R.flat, yb = y - drop; b.occ = false;
  b.color(SR.bronze); b.box(f, x - 0.012, yb, z - 0.012, x + 0.012, y, z + 0.012, "xXzZ"); b.at(x, y - 0.03, z, 0, () => b.cyl(f, 0, 0, 0, 0.07, 0.03, 8, { top: false, bot: true }));
  b.at(x, yb - 0.06, z, 0, () => b.cyl(f, 0, 0, 0, 0.06, 0.06, 8, { top: false }));
  b.glow([2.0, 1.95, 1.8], [2.7, 2.45, 2.0]); b.at(x, yb - 0.06, z, 0, () => b.lathe(f, [[0.04, -0.34], [0.12, -0.31], [0.19, -0.2], [0.18, -0.08], [0.1, -0.01], [0.06, 0]], 10)); b.glow(null);
  b.occ = true; R.halo(x, yb - 0.25, z, [1, 0.88, 0.7], 1.4);
  if (o.light ?? true) R.lamp([x, yb - 0.5, z], "#ffe6c2", o.k ?? 1.5, o.range ?? 7.5, { size: 0.5, down: 0.45 });
}

/**
 * Arts-and-Crafts balustrade along local x from 0..len (plane z = 0); its base rises linearly from y0 to y1 (a stair).
 * Rectangular frames between posts, vertical bars, arched inner loops on level runs; taupe paint, oak or taupe rail.
 */
export function srBalustrade(R: Room, len: number, y0: number, y1: number, o: { h?: number; rail?: Col; posts?: "both" | "start" | "end" | "none"; loops?: boolean; collide?: boolean; phase?: number } = {}) {
  const b = R.b, f = R.flat, h = o.h ?? 0.98, sl = (y1 - y0) / Math.max(1e-6, len), Y = (x: number) => y0 + sl * x;
  if (len < 0.05) return;
  b.occ = false;
  const rail = (yo: number, w: number, hh: number, col: Col) => { b.color(col); b.beam(f, [0, y0 + yo, 0], [len, y1 + yo, 0], w, hh, [0, 1, 0], "xXyY"); };
  rail(h, 0.085, 0.06, o.rail ?? SR.taupe);
  rail(0.06, 0.06, 0.06, SR.taupe); rail(0.17, 0.035, 0.03, SR.taupe); rail(h - 0.2, 0.035, 0.03, SR.taupe);
  b.color(SR.taupe);
  const n = Math.max(1, Math.round(len / 0.12)), level = Math.abs(sl) < 0.01;
  for (let i = 1; i < n; i++) { const x = (len * i) / n, y = Y(x); b.box(f, x - 0.013, y + 0.17, -0.013, x + 0.013, y + h - 0.2, 0.013, "xXzZ"); }
  for (let i = 1, m = Math.max(1, Math.round(len / 0.24)); i < m; i++) { const x = (len * i) / m, y = Y(x); b.box(f, x - 0.011, y + h - 0.2, -0.011, x + 0.011, y + h - 0.03, 0.011, "xXzZ"); }
  // arched loops: an inverted U spanning two bar spaces, every ~0.75 m (level runs)
  if (o.loops ?? level) {
    const step = 0.75, k = Math.max(1, Math.round(len / step)), ph = o.phase ?? 0.5;
    for (let i = 0; i < k; i++) {
      const cx = (len * (i + ph)) / k; if (cx < 0.2 || cx > len - 0.2) continue;
      const pts = archPts(0.24, 0.16, 4), ys = Y(cx) + h - 0.56;
      for (let j = 0; j < pts.length - 1; j++) b.beam(f, [cx + pts[j][0], ys + pts[j][1], 0], [cx + pts[j + 1][0], ys + pts[j + 1][1], 0], 0.024, 0.024, [0, 0, 1], "xXyY");
      for (const s of [-1, 1]) b.box(f, cx + s * 0.12 - 0.012, Y(cx) + 0.17, -0.012, cx + s * 0.12 + 0.012, ys, 0.012, "xXzZ");
    }
  }
  const posts = o.posts ?? "both";
  const post = (x: number) => { const y = Y(x); b.color(SR.taupeDark); b.box(f, x - 0.06, y, -0.06, x + 0.06, y + h + 0.1, 0.06, "xXYzZ"); b.box(f, x - 0.075, y + h + 0.1, -0.075, x + 0.075, y + h + 0.14, 0.075, "xXYzZ"); };
  if (posts === "both" || posts === "start") post(0);
  if (posts === "both" || posts === "end") post(len);
  b.occ = true;
  if (o.collide ?? true) segL(R, 0, 0, len, 0, 0.12, Math.min(y0, y1) - 0.3, Math.max(y0, y1) + h);
}
/** srBalustrade along a polyline of (x, z) points (local frame), level at y; posts at the ends. */
export function srCurve(R: Room, pts: [number, number][], y: number, o: { rail?: Col; h?: number } = {}) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [xa, za] = pts[i], [xb, zb] = pts[i + 1], len = Math.hypot(xb - xa, zb - za);
    R.b.at(xa, 0, za, Math.atan2(-(zb - za), xb - xa), () => srBalustrade(R, len, y, y, { rail: o.rail, h: o.h, posts: i === 0 ? (pts.length === 2 ? "both" : "start") : i === pts.length - 2 ? "end" : "none", loops: (i % 2 === 1 && len > 0.4) || pts.length === 2 }));
    acc += len;
  }
  void acc;
}

/** Oak wall handrail on bronze brackets (local wall frame z = 0), from (x0, y0) to (x1, y1) (rail height already included). */
export function srWallRail(R: Room, x0: number, y0: number, x1: number, y1: number) {
  const b = R.b, f = R.flat, len = Math.hypot(x1 - x0, y1 - y0); b.occ = false;
  b.color(SR.oak); b.tube(f, [x0, y0, 0.08], [x1, y1, 0.08], 0.024, 6);
  b.color(SR.bronze); for (let i = 0, n = Math.max(1, Math.round(len / 1.3)); i <= n; i++) { const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; b.box(f, x - 0.012, y - 0.09, 0, x + 0.012, y - 0.02, 0.08, "xXyYZ"); }
  b.occ = true;
}

/**
 * Straight flight from the local origin rising toward −z: slate treads, taupe stringers, white soffit underneath.
 * Walkable ramp + floor patch past the top, colliders on the given sides (as kit `stair`). `fill` closes the open
 * underside on that side down to the base (a flight standing on the floor).
 */
export function srStair(R: Room, w: number, rise: number, run: number, o: { sides?: string; fill?: "l" | "r" | "lr"; soffit?: boolean } = {}) {
  const b = R.b, f = R.flat, sm = R.mat("slate"), n = Math.round(rise / 0.172), sh = rise / n, sd = run / n, slope = rise / run;
  for (let i = 0; i < n; i++) {
    b.color(SR.slate, 1.3); b.box(sm, -w / 2, (i + 1) * sh - 0.05, -(i + 1) * sd, w / 2, (i + 1) * sh, -i * sd + 0.025, "YZy"); // tread with nosing
    b.color(SR.slate, 1.05); b.box(sm, -w / 2, i * sh, -i * sd - 0.002, w / 2, (i + 1) * sh - 0.05, -i * sd, "Z"); // riser
  }
  // stringers (taupe) along both sides, and the soffit
  const st = 0.32;
  for (const s of [-1, 1]) { b.color(SR.taupe); const x = s * (w / 2 + 0.03); b.at(x, 0, 0, 0, () => { b.grid(f, 1, 1, (u, v) => { const z = -run * u - 0.02, y = slope * run * u - st * (1 - v) + 0.08 * v; return [s * 0.03, Math.max(0, y), z, s, 0, 0]; }, s < 0); b.box(f, -0.035, 0, -0.02, 0.035, 0.08, 0.02, "Y"); }); }
  if (o.soffit ?? true) { b.color(SR.ceil); b.grid(R.mat("concrete"), 1, Math.max(1, Math.round(run / 0.6)), (u, v) => [-w / 2 - 0.06 + (w + 0.12) * u, Math.max(0, slope * run * v - st), -run * v - 0.02, 0, -run / Math.hypot(run, rise), -rise / Math.hypot(run, rise)], true); }
  if (o.fill) for (const s of o.fill) { const x = s === "l" ? -w / 2 - 0.06 : w / 2 + 0.06, sg = s === "l" ? -1 : 1; b.color(SR.taupe, 0.9); b.grid(R.mat("beadboard"), 1, Math.max(1, Math.round(run / 0.6)), (u, v) => [x, (slope * run * v - st) * u, -run * v, sg, 0, 0], sg > 0); }
  const a = b.world(0, 0, sd * 0.5), c = b.world(0, rise, -run + sd * 0.5);
  R.space.ramp(a[0], a[2], a[1], c[0], c[2], c[1], w / 2);
  { const p = b.world(-w / 2, rise, -run - 0.35), q = b.world(w / 2, rise, -run + sd); R.space.floor(p[0], p[2], q[0], q[2], p[1]); }
  segL(R, -w / 2, -run - 0.05, w / 2, -run - 0.05, 0.1, -1, rise - 0.45);
  for (const s of o.sides ?? "lr") { const x = s === "l" ? -w / 2 : w / 2; segL(R, x, 0.2, x, -run, 0.22, -1, rise + 1.1); }
}

/** White ceiling at height y over a rectangle (world-axis frame), with a recessed panel inset `m` and cove trim. */
export function srCeiling(R: Room, x0: number, z0: number, x1: number, z1: number, y: number, o: { m?: number; recess?: number; cove?: boolean } = {}) {
  const b = R.b, cm = R.mat("concrete"), f = R.flat, m = o.m ?? 0.55, d = o.recess ?? 0.1;
  const ix0 = x0 + m, ix1 = x1 - m, iz0 = z0 + m, iz1 = z1 - m;
  b.color(SR.ceil);
  const dq = (xa: number, za: number, xb: number, zb: number, yy: number) => b.quad(cm, [xa, yy, za], [xb, yy, za], [xb, yy, zb], [xa, yy, zb]); // facing down
  const ring = (ax0: number, az0: number, ax1: number, az1: number, yy: number) => { dq(x0, z0, x1, az0, yy); dq(x0, az1, x1, z1, yy); dq(x0, az0, ax0, az1, yy); dq(ax1, az0, x1, az1, yy); };
  if (ix1 - ix0 > 0.6 && iz1 - iz0 > 0.6) {
    ring(ix0, iz0, ix1, iz1, y);
    b.quad(cm, [ix0, y + d, iz0], [ix1, y + d, iz0], [ix1, y + d, iz1], [ix0, y + d, iz1]);
    b.quad(cm, [ix0, y, iz0], [ix1, y, iz0], [ix1, y + d, iz0], [ix0, y + d, iz0]); b.quad(cm, [ix1, y, iz1], [ix0, y, iz1], [ix0, y + d, iz1], [ix1, y + d, iz1]);
    b.quad(cm, [ix0, y, iz1], [ix0, y, iz0], [ix0, y + d, iz0], [ix0, y + d, iz1]); b.quad(cm, [ix1, y, iz0], [ix1, y, iz1], [ix1, y + d, iz1], [ix1, y + d, iz0]);
    // moulding round the recess
    b.color("#ffffff"); const mw = 0.06, my = y - 0.035;
    b.box(f, ix0 - mw, my, iz0 - mw, ix1 + mw, y, iz0, "yzZ"); b.box(f, ix0 - mw, my, iz1, ix1 + mw, y, iz1 + mw, "yzZ");
    b.box(f, ix0 - mw, my, iz0, ix0, y, iz1, "yxX"); b.box(f, ix1, my, iz0, ix1 + mw, y, iz1, "yxX");
  } else b.quad(cm, [x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]);
  if (o.cove ?? true) {
    b.color("#fbfaf6"); const c = 0.12;
    b.quad(f, [x0, y - c, z0], [x1, y - c, z0], [x1, y, z0 + c], [x0, y, z0 + c]); b.quad(f, [x1, y - c, z1], [x0, y - c, z1], [x0, y, z1 - c], [x1, y, z1 - c]);
    b.quad(f, [x0, y - c, z1], [x0, y - c, z0], [x0 + c, y, z0], [x0 + c, y, z1]); b.quad(f, [x1, y - c, z0], [x1, y - c, z1], [x1 - c, y, z1], [x1 - c, y, z0]);
  }
}

export interface SRShell { x0: number; z0: number; x1: number; z1: number; h: number; y?: number; n?: SROp[]; s?: SROp[]; w?: SROp[]; e?: SROp[]; floor?: "slate" | "slateDiag" | null; ceil?: boolean; skip?: string; reveal?: number; plain?: string; collide?: string }
/** Rectangular room in the style: slate floor, srWalls with openings (world x on n/s, world z on w/e, like `rect`), srCeiling. */
export function srShell(R: Room, o: SRShell) {
  const b = R.b, y = o.y ?? 0;
  if (o.floor !== null) { b.color(SR.slate); b.quad(R.mat(o.floor ?? "slate"), [o.x0, y, o.z1], [o.x1, y, o.z1], [o.x1, y, o.z0], [o.x0, y, o.z0]); R.space.floor(o.x0, o.z0, o.x1, o.z1, y); }
  if (o.ceil ?? true) srCeiling(R, o.x0, o.z0, o.x1, o.z1, y + o.h);
  for (const side of "nswe") {
    if (o.skip?.includes(side)) continue;
    onWall(R, o, side, (len, u) => {
      const ops = (((o as unknown as Record<string, SROp[] | undefined>)[side]) ?? []).map((p) => ({ ...p, u: u(p.u) }));
      srWall(R, len, o.h, ops, { reveal: o.reveal, plain: o.plain?.includes(side), collide: o.collide ? o.collide.includes(side) : undefined });
    });
  }
}

/** Round-arched blind recess in a plaster wall (local wall frame, centred x = 0): w wide, from y0 to y1 (including the arch). */
export function srRecess(R: Room, w: number, y0: number, y1: number) {
  const b = R.b, fd = R.mat("flatDS"), rise = w / 2, ys = y1 - rise, ap = archPts(w, rise, 10).map((p) => [p[0], p[1] + ys] as [number, number]);
  b.color(SR.plaster, 0.9); poly(R, R.mat("concrete"), [[-w / 2, y0], [w / 2, y0], ...ap], 0.012);
  b.color(SR.plaster, 0.72); for (let i = 0; i < ap.length - 1; i++) { const p = ap[i], q = ap[i + 1]; b.quad(fd, [q[0], q[1], 0.012], [p[0], p[1], 0.012], [p[0], p[1], 0.05], [q[0], q[1], 0.05], undefined, 9); }
  b.color(SR.plaster, 0.8); b.quad(fd, [-w / 2, y0, 0.05], [-w / 2, y0, 0.012], [-w / 2, ys, 0.012], [-w / 2, ys, 0.05]); b.quad(fd, [w / 2, y0, 0.012], [w / 2, y0, 0.05], [w / 2, ys, 0.05], [w / 2, ys, 0.012]);
  b.color(SR.plaster, 1.04); b.quad(fd, [-w / 2, y0, 0.012], [w / 2, y0, 0.012], [w / 2, y0, 0.05], [-w / 2, y0, 0.05]);
}

/** Round-headed window in an srWall opening (local wall frame): deep plaster reveal, white sash. */
export function srWindow(R: Room, w: number, h: number, sill: number, o: { arch?: number; depth?: number; k?: number; sun?: boolean } = {}) {
  win(R, w, h, sill, { arch: o.arch ?? w / 2, wall: PLASTER, depth: o.depth ?? 0.45, frame: "#f2f0ea", nx: 2, k: o.k ?? 1, sun: o.sun });
  if (sill < 1.9) boxL(R, 0, 0.06, w + 0.1, 0.12, sill - 0.4, sill + 0.1); // the sill
}

/** Plain (square-headed) sash window in an srWall opening, deep plaster reveal. */
export function srSash(R: Room, w: number, h: number, sill: number, o: { depth?: number; k?: number } = {}) {
  win(R, w, h, sill, { depth: o.depth ?? 0.5, frame: "#f2f0ea", nx: 2, ny: 2, k: o.k ?? 1.1 });
  if (sill < 1.9) boxL(R, 0, 0.06, w + 0.1, 0.12, sill - 0.4, sill + 0.1);
}

/** Horizontal slab (landing / mezzanine) outline: a world-space floor patch at y with an `inside` test. */
export function walkPoly(R: Room, pts: [number, number][], y: number) {
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const inside = (x: number, z: number) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
  R.space.patch(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), () => y, inside);
}
/** A potted ficus: tall pot, a slender trunk, a loose crown of leaf clusters (collider: the pot only). */
export function ficus(R: Room, h: number, seed = 3) {
  const b = R.b, f = R.flat; let s = seed * 977 + 13; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  b.color("#8a3a2a"); b.cyl(f, 0, 0, 0, 0.24, 0.42, 10, { r1: 0.3 }); b.color("#3b2c20"); b.cyl(f, 0, 0.4, 0, 0.28, 0.02, 10);
  b.occ = false; b.color("#6a5440");
  for (const [dx, dz] of [[0.04, 0], [-0.05, 0.03], [0.01, -0.05]]) b.tube(f, [0, 0.42, 0], [dx * 6, h * 0.62, dz * 6], 0.025, 5);
  const greens = ["#3f6a2e", "#4d7a36", "#355e28", "#5a8840"];
  for (let i = 0; i < 34; i++) {
    const a = r() * Math.PI * 2, y = 1.1 + r() * (h - 1.3), sp = 0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, (y - 0.9) / (h - 0.9))), rr = (0.1 + r() * 0.45) * sp, sz = 0.16 + r() * 0.16;
    b.color(greens[(r() * 4) | 0]); b.at(Math.cos(a) * rr, y, Math.sin(a) * rr, r() * 3, () => b.lathe(f, [[0.01, -sz * 0.8], [sz * 0.75, -sz * 0.55], [sz, 0], [sz * 0.75, sz * 0.55], [0.01, sz * 0.8]], 6, false));
  }
  b.occ = true;
  const p = b.world(0, 0, 0); R.space.circle(p[0], p[2], 0.82, p[1] - 0.5, p[1] + h);
}
export type { V3 };
