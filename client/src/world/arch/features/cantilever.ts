/**
 * Cantilevers: the upper storeys oversail a recessed (or open) ground storey on one side — Gates Hall's lifted west
 * end, Uris Hall's slab over its glass base, the projecting upper floors of Collegetown glass blocks.
 *
 * Spec (`features` entry): { type: "cantilever", side: FeatureSide, depth: number, soffit?: "#hex", storeys?: number }
 *   The measured footprint is the roof outline (LiDAR), so the overhang is already in the shell: the facade facing
 *   `side` keeps its upper storeys and its ground storey (or `storeys` storeys) is set back `depth` m (capped by the
 *   building's size) under a soffit, behind a glazed back wall. The two neighbouring walls stop `depth` short of the
 *   corner below the soffit, so the overhang reads as floating. Near LOD only.
 *   `deep: true` lifts the safety caps (6 m on roof-mesh walls, 40 % of the building across) to the spec's depth
 *   (≤ 14 m, ≤ 60 % across) for a genuinely deep overhang (Gates Hall). `warp: m` slopes the soffit down by that much
 *   from the outer edge to the glazed back wall, the swept timber soffit of Gates Hall's west end.
 *
 * Built on the void machinery: every cut is a hole DoorPlan (near.ts emitHole) so the storeys above are laid out as
 * usual; the lining (soffit, back wall, glazing) is drawn here.
 */
import type { FeatureSide } from "../../types";
import type { Ctx, DoorPlan, Facade } from "../near";
import { evalPoly, minPoly, rowBot } from "../near";
import { angDiff, lin, mulRGB, sideBearing } from "../util";
import { glassPoly } from "../windows";
import { obb, pickFacade } from "./mass";

type CantSpec = { type: "cantilever"; side: FeatureSide; depth?: number; soffit?: string; storeys?: number; deep?: boolean; warp?: number };
interface Cant { F: Facade; d: number; y1: number; deep?: boolean; soffit: string | undefined; warp: number; prev: Facade | null; next: Facade | null; cutPrev: boolean; cutNext: boolean }

const neighbours = (c: Ctx, F: Facade): [Facade | null, Facade | null] => {
  const ring = c.fac.filter((G) => G.hole === F.hole);
  const k = ring.indexOf(F);
  if (k < 0 || ring.length < 3) return [null, null];
  // facades of one ring are contiguous in c.fac; neighbours share F's end points
  const ex = F.ax + F.tx * F.len, ez = F.az + F.tz * F.len;
  let prev: Facade | null = null, next: Facade | null = null;
  for (const G of ring) {
    if (G === F) continue;
    if (Math.hypot(G.ax + G.tx * G.len - F.ax, G.az + G.tz * G.len - F.az) < 0.1) prev = G;
    if (Math.hypot(G.ax - ex, G.az - ez) < 0.1) next = G;
  }
  return [prev, next];
};

/** Plan the cuts (hole DoorPlans) for every cantilever feature. Runs after planDoors / planVoids. */
export function planCantilevers(c: Ctx) {
  if (c.far || c.n < 2) return;
  const cants: Cant[] = [];
  const bb = obb(c);
  for (const f0 of c.style.features ?? []) {
    const f = f0 as unknown as CantSpec;
    if (f.type !== "cantilever" || f.side === undefined) continue;
    const ns = Math.max(1, Math.min(c.n - 1, Math.round(f.storeys ?? 1)));
    const want = sideBearing(f.side);
    // the wall facing `side`: the footprint's own, or (when that is only a low podium) the roof-mesh walls of the
    // block standing on it
    const outer = pickFacade(c, f.side, 6);
    const cand: Facade[] = [];
    const fits = (F: Facade, y1: number) => y1 - minPoly(F.grd, 0, F.len) >= 2.6 && minPoly(F.top, 0, F.len) >= y1 + 2.5;
    if (outer && !outer.hole && fits(outer, rowBot(c, ns))) cand.push(outer);
    else for (const F of c.ifac) if (F.len >= 5 && angDiff(F.bearing, want) <= 40 && fits(F, Math.max(rowBot(c, ns), F.minG + 3.4))) cand.push(F);
    for (const F of cand) {
      if (cants.some((k) => k.F === F) || F.doors.some((d) => d.hole || d.pass)) continue;
      const y1 = Math.max(rowBot(c, ns), F.minG + (F.interior ? 3.4 : 0));
      // never deeper than ~40 % of the building across this side, nor than the neighbouring walls allow
      const across = Math.abs(F.tx * bb.ax + F.tz * bb.az) > 0.7 ? bb.wv : bb.wu;
      let d = Math.min(f.depth ?? 3, f.deep ? 14 : 12, across * (f.deep ? 0.6 : 0.4));
      const [prev, next] = F.interior ? [null, null] : neighbours(c, F);
      const ok = (G: Facade | null) => !!G && G.tx * F.nx + G.tz * F.nz < -0.85 && minPoly(G.top, 0, G.len) > y1 + 1;
      const cutPrev = ok(prev) && F.cvx0, cutNext = ok(next) && F.cvx1;
      if (cutPrev) d = Math.min(d, prev!.len - 1.5);
      if (cutNext) d = Math.min(d, next!.len - 1.5);
      if (F.interior && !f.deep) d = Math.min(d, 6);
      if (d < 1) continue;
      // warp: the soffit sweeps down from the outer edge toward the glazed back wall (Gates Hall's timber soffit)
      const warp = Math.max(0, Math.min(f.warp ?? 0, y1 - minPoly(F.grd, 0, F.len) - 3.2));
      cants.push({ F, d, y1, deep: f.deep, soffit: f.soffit, warp, prev, next, cutPrev, cutNext });
    }
  }
  if (!cants.length) return;
  // cut ranges per facade (a facade may be cut by its own cantilever and by its neighbours')
  const cuts = new Map<Facade, [number, number, number][]>();
  const add = (G: Facade, a: number, b: number, y1: number) => { const l = cuts.get(G) ?? []; l.push([a, b, y1]); cuts.set(G, l); };
  for (const K of cants) {
    add(K.F, 0, K.F.len, K.y1);
    if (K.cutPrev) add(K.prev!, K.prev!.len - K.d, K.prev!.len, K.y1);
    if (K.cutNext) add(K.next!, 0, K.d, K.y1);
  }
  // deep overhangs: every wall running back under the overhang (the flanks of the lifted block, often roof-mesh walls
  // that are not ring neighbours) is cut below the soffit too, so the corners float
  for (const K of cants) {
    if (!K.deep) continue;
    const F = K.F;
    for (const G of [...c.fac, ...c.ifac]) {
      if (G === F || G.hole || G === K.prev || G === K.next || Math.abs(G.tx * F.nx + G.tz * F.nz) < 0.85) continue;
      // depth behind F's plane and lateral position along F of a point on G
      const dep = (u: number) => -((G.ax + G.tx * u - F.ax) * F.nx + (G.az + G.tz * u - F.az) * F.nz);
      const lat = (G.ax + G.tx * G.len / 2 - F.ax) * F.tx + (G.az + G.tz * G.len / 2 - F.az) * F.tz;
      if (lat < -2.5 || lat > F.len + 2.5) continue;
      const d0 = dep(0), d1 = dep(G.len), k = (d1 - d0) / G.len;
      if (Math.abs(k) < 1e-6) continue;
      let ua = (-0.6 - d0) / k, ub = (K.d - d0) / k;
      if (ua > ub) [ua, ub] = [ub, ua];
      ua = Math.max(0, ua); ub = Math.min(G.len, ub);
      if (ub - ua < 1 || minPoly(G.top, ua, ub) < K.y1 + 1) continue;
      add(G, ua, ub, K.y1);
    }
  }
  for (const [G, l] of cuts) {
    l.sort((p, q) => p[0] - q[0]);
    const merged: [number, number, number][] = [];
    for (const r of l) { const m = merged[merged.length - 1]; if (m && r[0] <= m[1] + 0.05) { m[1] = Math.max(m[1], r[1]); m[2] = Math.max(m[2], r[2]); } else merged.push([...r]); }
    for (const [a, b, y1] of merged) {
      const keep: DoorPlan[] = [];
      for (const d of G.doors) if (d.b <= a || d.a >= b) keep.push(d);
      G.doors = keep;
      G.keep.push([a - 0.2, b + 0.2]);
      const y0 = Math.min(...G.lo.filter((_, k) => k & 1)) - 0.1;
      const D: DoorPlan = { u: (a + b) / 2, main: false, type: "double_door", w: b - a, h: y1 - y0, thr: y0, a, b, bays: G.bays.filter((q) => q > a && q < b), covered: false, hole: { y0, y1, len: 0, first: false, inner: [] } };
      G.doors.push(D);
    }
  }
  (c as Ctx & { cants?: Cant[] }).cants = cants;
}

/** Soffits, glazed back walls and the floor under each cantilever. */
export function emitCantilevers(c: Ctx) {
  const cants = (c as Ctx & { cants?: Cant[] }).cants;
  if (!cants) return;
  const { mb } = c, P = mb.bucket("plain");
  cants.forEach((K, i) => {
    const F = K.F, W = mb.bucket(F.wallB), d = K.d, y1 = K.y1;
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.uvU = F.u0; mb.noAO();
    const g = minPoly(F.grd, 0, F.len) - 0.4;
    // collision: the footprint (the upper storeys' line) is open below the soffit; the glazed back wall drawn at -d
    // (mesh solid map) is what stops the player, so they can walk in under the overhang to the doors
    if (!F.interior) {
      // (past a cut neighbouring wall the corner is open too: reach 0.6 m beyond that end)
      const dIn = -d + 0.15, dOut = 0.6, ua = K.cutPrev ? -0.6 : 0, ub = F.len + (K.cutNext ? 0.6 : 0), um = (ua + ub) / 2, dm = (dIn + dOut) / 2;
      c.passages.push({ x: F.ax + F.tx * um + F.nx * dm, z: F.az + F.tz * um + F.nz * dm, hx: (ub - ua) / 2, hz: (dOut - dIn) / 2, rot: Math.atan2(F.tz, F.tx), y0: g - 1, y1: y1 - K.warp - 0.05 });
    }
    // back wall ends: a neighbouring cantilever's recess owns the corner square
    const isC = (G: Facade | null) => !!G && cants.some((k) => k.F === G);
    const u0 = isC(K.prev) ? cants.find((k) => k.F === K.prev)!.d : 0, u1 = F.len - (isC(K.next) ? cants.find((k) => k.F === K.next)!.d : 0);
    // soffit: a thick slab under the upper storeys (box bottoms are toned darker)
    mb.color(K.soffit ? lin(K.soffit) : mulRGB(F.wallC, 0.92));
    const yS = y1 - 0.02 - i * 0.003, w = K.warp;
    if (w > 0.05) {
      // warped soffit: outer edge at y1, sloping down to y1 - warp at the back wall; the outer face is a deep fascia
      const S = mb.bucket("plain");
      mb.q(S, 0, yS, 0.02, 0, yS - w, -d, F.len, yS - w, -d, F.len, yS, 0.02);
      mb.box(W, 0, F.len, yS, y1 + 0.35, -0.3, 0.02, 1 | 32);
      mb.color(K.soffit ? lin(K.soffit) : mulRGB(F.wallC, 0.92), 0.8);
      mb.t3(S, 0, yS, 0.02, 0, yS, -d, 0, yS - w, -d);
      mb.t3(S, F.len, yS, 0.02, F.len, yS - w, -d, F.len, yS, -d);
    } else mb.box(W, 0, F.len, yS, y1 + 0.35, -d, 0.02, 32 | 1);
    // the glazed ground storey set back under it: a short base, then a curtain of glass on slim mullions
    if (u1 - u0 < 1) return;
    const gb = Math.max(g, minPoly(F.grd, u0, u1) - 0.4), hb = Math.min(0.7, (y1 - gb) * 0.2);
    mb.color(mulRGB(F.wallC, 0.9));
    mb.rect(W, u0, gb, u1, gb + hb, -d);
    const yt = y1 - K.warp;
    mb.rect(W, u0, yt - 0.45, u1, yt, -d);
    const gh = yt - 0.45 - (gb + hb), n = Math.max(1, Math.round((u1 - u0) / 1.6));
    const sv = mb.saveFrame();
    mb.shift((u0 + u1) / 2, gb + hb, -d - 0.05);
    const hw = (u1 - u0) / 2;
    glassPoly({ ...c.kit, mb }, [-hw, 0, hw, 0, hw, gh, -hw, gh], 0, c.style.windows.glass ?? "dark", gh, 0, false, undefined, { n, storey: 3, col0: Math.round(F.u0 / 1.6) % 1024 });
    mb.color(lin(c.style.windows.frame, "#3a3d40"));
    for (let k = 0; k <= n; k++) { const u = -hw + ((2 * hw) * k) / n; mb.box(P, u - 0.05, u + 0.05, 0, gh, 0, 0.08, 1 | 4 | 8); }
    mb.restoreFrame(sv);
    // paving under the overhang
    mb.color(lin("#9d998f"));
    const gp = evalPoly(F.grd, F.len / 2);
    mb.box(P, u0, u1, gp - 0.3, gp + 0.03, -d, 0, 16);
  });
}
