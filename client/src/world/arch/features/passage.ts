/**
 * Through-passages: a walkable arched tunnel through the building (gate towers, Balch Arch).
 *
 * Spec (loose `features` entry):
 *   { type: "passage", side?: FeatureSide, at?: [x, z], w?: number, h?: number, arch?: "pointed" | "round" | "flat" }
 *     `at` (campus x,z) picks the entry facade nearest that point (restricted to `side` when given) and the spot along
 *     it; otherwise the middle of the facade `side` picks. The tunnel runs straight in along the facade normal to the
 *     first wall it meets on the far side (outer wall or courtyard).
 *
 * Both mouths are planned as door openings (so walls cut a real hole there); the tunnel lining (jambs + vault + paving)
 * is drawn from the entry mouth. Collision: Ctx.passages holds the walkable box (the building's footprint walls are
 * ignored inside it, see buildings.ts collide) and two side-wall colliders line the tunnel.
 */
import type { FeatureSide } from "../../types";
import type { Ctx, DoorPlan, Facade } from "../near";
import { colBox, evalPoly, minPoly, rowBot, strip } from "../near";
import { angDiff, lin, sideBearing } from "../util";
import { outline, spandrels } from "../windows";

type PassageSpec = { type: "passage"; side?: FeatureSide; at?: [number, number]; w?: number; h?: number; arch?: "pointed" | "round" | "flat" };

/** Where a ray from (x, z) along (dx, dz) first crosses a facade other than `skip`. */
export function cast(c: Ctx, x: number, z: number, dx: number, dz: number, skip: Facade): { F: Facade; u: number; t: number } | null {
  let best: { F: Facade; u: number; t: number } | null = null;
  for (const F of c.fac) {
    if (F === skip) continue;
    const den = dx * F.tz - dz * F.tx;
    if (Math.abs(den) < 1e-6) continue;
    const ex = F.ax - x, ez = F.az - z;
    const t = (ex * F.tz - ez * F.tx) / den, u = (ex * dz - ez * dx) / den;
    if (t > 0.3 && u >= -0.05 && u <= F.len + 0.05 && (!best || t < best.t)) best = { F, u, t };
  }
  return best;
}

export function planPassages(c: Ctx) {
  for (const f0 of c.style.features ?? []) {
    const f = f0 as unknown as PassageSpec;
    if (f.type !== "passage") continue;
    const want = f.side !== undefined ? sideBearing(f.side) : null;
    let A: Facade | null = null, uA = 0, bd = Infinity;
    for (const F of c.fac) {
      if (F.hole || F.len < (f.w ?? 3.2) + 1) continue;
      if (want !== null && angDiff(F.bearing, want) > 50) continue;
      if (f.at) {
        const u = Math.max(0, Math.min(F.len, (f.at[0] - F.ax) * F.tx + (f.at[1] - F.az) * F.tz));
        const d = Math.hypot(F.ax + F.tx * u - f.at[0], F.az + F.tz * u - f.at[1]);
        if (d < bd) { bd = d; A = F; uA = u; }
      } else if (-F.len < bd) { bd = -F.len; A = F; uA = F.len / 2; }
    }
    if (!A) continue;
    const w = f.w ?? 3.2;
    uA = Math.max(w / 2 + 0.4, Math.min(A.len - w / 2 - 0.4, uA));
    const x0 = A.ax + A.tx * uA, z0 = A.az + A.tz * uA;
    const hit = cast(c, x0, z0, -A.nx, -A.nz, A);
    if (!hit || hit.t > 60) continue;
    const B = hit.F, L = hit.t;
    // B must face roughly the other way, with room for the opening
    if (B.nx * A.nx + B.nz * A.nz > -0.6 || hit.u < w / 2 + 0.2 || hit.u > B.len - w / 2 - 0.2) continue;
    const gA = evalPoly(A.grd, uA), gB = evalPoly(B.grd, hit.u);
    let h = f.h ?? 5;
    const room = Math.min(minPoly(A.top, uA - w / 2, uA + w / 2) - gA, minPoly(B.top, hit.u - w / 2, hit.u + w / 2) - gB) - 0.8;
    h = Math.min(h, room);
    if (h < 2.4) continue;
    const kind: DoorPlan["type"] = f.arch === "round" ? "round_arch" : f.arch === "flat" ? "double_door" : "gothic_arch";
    const mk = (F: Facade, u: number, thr: number, first: boolean): DoorPlan => {
      let a = u - w / 2 - 0.35, b = u + w / 2 + 0.35;
      const bays = F.bays.filter((q) => q + F.s / 2 > a + 0.2 && q - F.s / 2 < b - 0.2);
      if (bays.length) { a = Math.min(a, bays[0] - F.s / 2); b = Math.max(b, bays[bays.length - 1] + F.s / 2); }
      a = Math.max(0, a); b = Math.min(F.len, b);
      F.doors = F.doors.filter((d) => !(a < d.b && b > d.a));
      F.keep.push([a - 0.2, b + 0.2]);
      return { u, main: false, type: kind, w, h, thr, a, b, bays, covered: false, pass: { len: L, first, thrB: first ? gB + 0.03 : gA + 0.03 } };
    };
    // (mk replaces F.doors, so build the plan before touching the array)
    const pa = mk(A, uA, gA + 0.03, true), pb = mk(B, hit.u, gB + 0.03, false);
    A.doors.push(pa); B.doors.push(pb);
    // collision: the walkable box (extends past both mouths) + the tunnel's side walls
    const mx = x0 - A.nx * L / 2, mz = z0 - A.nz * L / 2, y0 = Math.min(gA, gB) - 1, y1 = Math.max(gA, gB) + h;
    if (!c.far) {
      c.passages.push({ x: mx, z: mz, hx: w / 2, hz: L / 2 + 1.2, rot: Math.atan2(A.tz, A.tx), y0, y1 });
      c.mb.frame(A.ax, 0, A.az, A.tx, A.tz);
      colBox(c, uA - w / 2 - 0.6, uA - w / 2, -L, 0, y0, y1);
      colBox(c, uA + w / 2, uA + w / 2 + 0.6, -L, 0, y0, y1);
    }
  }
}

/** Opening (and, from the entry mouth, the lined tunnel) for a passage door plan. Frame: facade F, uv set. */
export function emitPassage(c: Ctx, F: Facade, D: DoorPlan) {
  const { mb } = c, P = D.pass!, W = mb.bucket(F.wallB), T = mb.bucket("trim");
  const colTop = minPoly(F.top, D.a, D.b);
  const arch = D.type === "gothic_arch" ? "pointed" : D.type === "round_arch" ? "round" : "rect";
  const o = outline(arch, D.w, D.h, c.lite ? 8 : 12);
  const l = D.u - D.w / 2, r = D.u + D.w / 2, yh = D.thr + D.h;
  const y1 = Math.min(colTop, yh + 0.3);
  mb.color(F.wallC);
  strip(mb, F.wallB, D.a, D.b, F.lo, D.thr);
  mb.rect(W, D.a, D.thr, l, yh, 0); mb.rect(W, r, D.thr, D.b, yh, 0); mb.rect(W, D.a, yh, D.b, y1, 0);
  // above the arch: the ordinary storeys resume
  let k = 0;
  while (k < c.n + 40 && rowBot(c, k) < y1 - 0.01) k++;
  const yk = rowBot(c, k);
  if (k <= c.n && yk + 1.9 < colTop && c.n >= 1) {
    strip(mb, F.wallB, D.a, D.b, y1, yk);
    emitPanelHook?.(c, F, D.a, D.b, D.bays, k, yk);
  } else strip(mb, F.wallB, D.a, D.b, y1, F.top);
  const sv = mb.saveFrame();
  mb.shift(D.u, D.thr, 0); mb.uvU += D.u; mb.uvV += D.thr;
  mb.noAO();
  mb.color(F.wallC);
  // spandrels between the arch and the rectangle cut above
  const hw = D.w / 2;
  spandrels(mb, F.wallB, o);
  // stone surround + hood mould
  mb.color(c.trimC);
  const path: number[] = [], outer: number[] = [];
  for (let i = 1; i < o.pts.length / 2; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1]);
  path.push(o.pts[0], o.pts[1]);
  const bw = 0.42;
  for (let i = 0; i < path.length; i += 2) { const pu = path[i], pv = path[i + 1]; outer.push(pu + Math.sign(pu || 1) * bw * (pv <= o.spring + 1e-3 ? 1 : Math.abs(pu) / hw), pv > o.spring ? o.spring + (pv - o.spring) * (1 + bw / Math.max(0.3, D.h - o.spring)) + bw * (1 - Math.abs(pu) / hw) : pv); }
  mb.band(T, path, outer, false, 0.08);
  mb.extrude(T, outer, false, 0, 0.08, false);
  if (P.first) {
    // tunnel lining: jambs + vault from this mouth to the far one, floors at each mouth's grade
    const L = P.len, dy = P.thrB - D.thr, n = o.pts.length / 2;
    mb.color(F.wallC, 0.62);
    for (let i = 1; i < n; i++) {
      const j = (i + 1) % n;
      if (j === 1) continue;
      const ua = o.pts[i * 2], va = o.pts[i * 2 + 1], ub = o.pts[j * 2], vb = o.pts[j * 2 + 1];
      // inward-facing: seen from the tunnel axis
      mb.q(W, ua, va, 0, ub, vb, 0, ub, vb + dy, -L, ua, va + dy, -L);
    }
    // paving
    mb.color(lin("#8a857a"), 0.8);
    mb.q(mb.bucket("plain"), -hw, 0.01, 0, hw, 0.01, 0, hw, dy + 0.01, -L, -hw, dy + 0.01, -L);
    // a lamp at the crown (warm at night)
    mb.color(lin("#2b2b2b"));
    mb.box(mb.bucket("plain"), -0.12, 0.12, D.h - 0.6 + dy / 2, D.h - 0.25 + dy / 2, -L / 2 - 0.12, -L / 2 + 0.12, 63);
  }
  mb.restoreFrame(sv);
}

/** Set by near.ts (avoids a value-level import cycle for emitPanel). */
export let emitPanelHook: ((c: Ctx, F: Facade, uA: number, uB: number, bays: number[], k0: number, yStart?: number) => void) | null = null;
export function setEmitPanelHook(fn: NonNullable<typeof emitPanelHook>) { emitPanelHook = fn; }
