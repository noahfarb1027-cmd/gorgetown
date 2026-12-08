/**
 * Glass houses and gablets: the 1998 additions to Sage Hall (Johnson School) — curved-roof glass conservatories
 * along East Avenue and a dark brick wing whose upper wall is broken by steep triangular gables, with a steep gabled
 * entrance pavilion between the conservatories. Runs in both LODs (before emitRoof: it hides the measured roof
 * under a conservatory).
 *
 * Conservatory (loose `features` entry):
 *   { type: "conservatory", box: [x0, z0, x1, z1], high?: "N" | "E" | "S" | "W", y?: m, rise?: m, color?: "#hex" }
 *     A curved glass roof over the world-space box (the measured roof inside it is not drawn): a quarter-ellipse
 *     vault, vertical at its low (outer) edge and level where it meets the taller wall on the `high` side (default W),
 *     with slim metal ribs every ~1.5 m, an eave beam and glazed end walls. `y`: eave height above the footprint base
 *     (default: the lowest measured roof in the box); `rise`: vault height above the eave (default 0.4 × span, ≤ 3 m).
 *     Its walls are ordinary facades: give them glass with a `zone` (wall glass_curtain + curtain_wall windows).
 *     Far LOD: the same vault in 3 segments, in the lit-glass bucket (glows at night), no ribs.
 *
 * Gables (loose): { type: "gables", side: FeatureSide, box?: [x0, z0, x1, z1], w?: m, h?: m, every?: n, depth?: m,
 *   roof?: "#hex", fit?: boolean, window?: boolean }
 *     Steep triangular gables standing on the wall top of every facade facing `side` (midpoint inside `box` when
 *     given): a wall-material triangle `w` wide and `h` tall with a triangular window, and two steep roof wings running
 *     `depth` m back. Placed over every `every`-th window bay (or evenly every ~6 m on a blank wall). `fit`: one gable
 *     as wide as the whole facade (a gabled pavilion front).
 */
import type { FeatureSide } from "../../types";
import type { Ctx, Facade } from "../near";
import { evalPoly } from "../near";
import { angDiff, lin, mulRGB, sideBearing } from "../util";
import { glassPoly } from "../windows";
import { colBox } from "../near";
import { realGround, surfBox } from "../surfaces";

type Box = [number, number, number, number];
type ConsSpec = { type: "conservatory"; box: Box; high?: "N" | "E" | "S" | "W"; y?: number; rise?: number; color?: string };
type BandSpec = { type: "glass_band"; at: [number, number]; r: number; from: number; to: number; h?: number; depth?: number; rim?: string; grass?: string; glass?: string };
type GableSpec = { type: "gables"; side: FeatureSide; box?: Box; w?: number; h?: number; every?: number; depth?: number; roof?: string; fit?: boolean; window?: boolean; roofBox?: Box };

const inBox = (b: Box, x: number, z: number) => x >= Math.min(b[0], b[2]) && x <= Math.max(b[0], b[2]) && z >= Math.min(b[1], b[3]) && z <= Math.max(b[1], b[3]);

export function glassHouseFeatures(c: Ctx) {
  for (const f of (c.style.features ?? []) as { type: string }[]) {
    try {
      if (f.type === "conservatory") conservatory(c, f as unknown as ConsSpec);
      else if (f.type === "gables") gables(c, f as unknown as GableSpec);
      else if (f.type === "glass_band") glassBand(c, f as unknown as BandSpec);
    } catch (e) { console.warn("arch glasshouse", c.rec.id, e); }
  }
  c.mb.noAO();
}

/** Measured roof triangles whose centroid lies inside the box are not drawn (runs before emitRoof). */
function skipRoof(c: Ctx, b: Box) {
  const roof = c.roof;
  if (!c.roofSkip || !roof) return;
  const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]), z0 = Math.min(b[1], b[3]), z1 = Math.max(b[1], b[3]);
  const P = roof.positions, I = roof.indices;
  for (let t = 0; t < I.length; t += 3) {
    let mx = 0, mz = 0;
    for (let j = 0; j < 3; j++) { const p = I[t + j] * 3; mx += P[p] / 3; mz += P[p + 2] / 3; }
    if (mx > x0 + 0.05 && mx < x1 - 0.05 && mz > z0 + 0.05 && mz < z1 - 0.05) c.roofSkip[t / 3] = 1;
  }
}

function conservatory(c: Ctx, S: ConsSpec) {
  const { mb } = c;
  const x0 = Math.min(S.box[0], S.box[2]), x1 = Math.max(S.box[0], S.box[2]), z0 = Math.min(S.box[1], S.box[3]), z1 = Math.max(S.box[1], S.box[3]);
  // eave: the lowest measured roof inside the box (sampled on a grid), unless given
  let ye = Infinity;
  if (c.roofField) for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) { const h = c.roofField.at(x0 + ((x1 - x0) * i) / 6, z0 + ((z1 - z0) * j) / 6); if (Number.isFinite(h) && h > c.rec.base + 1.5) ye = Math.min(ye, h); }
  ye = S.y !== undefined ? c.rec.base + S.y : Number.isFinite(ye) ? ye : c.rec.base + 4;
  // hide the measured roof under the glass
  skipRoof(c, S.box);
  // local frame: u along the vault, d across it from the low (outer) edge (d = 0) to the high side (d = span)
  const high = S.high ?? "W";
  let ox: number, oz: number, tx: number, tz: number, L: number, span: number;
  if (high === "W") { ox = x1; oz = z0; tx = 0; tz = 1; L = z1 - z0; span = x1 - x0; }
  else if (high === "E") { ox = x0; oz = z1; tx = 0; tz = -1; L = z1 - z0; span = x1 - x0; }
  else if (high === "N") { ox = x1; oz = z1; tx = -1; tz = 0; L = x1 - x0; span = z1 - z0; }
  else { ox = x0; oz = z0; tx = 1; tz = 0; L = x1 - x0; span = z1 - z0; }
  // (frame normal n = (-tz, tx) points to the high side: for high W, t = +z and n = -x)
  mb.frame(ox, 0, oz, tx, tz); mb.noAO();
  const rise = Math.min(3, S.rise ?? span * 0.4), segs = c.far ? 3 : 7;
  const prof: [number, number][] = [];
  for (let i = 0; i <= segs; i++) { const a = (i / segs) * Math.PI * 0.5; prof.push([span * (1 - Math.cos(a)), ye + rise * Math.sin(a)]); }
  const frameC = lin(S.color, "#7d8a92");
  const G = c.far ? mb.bucket("farglow") : mb.bucket("glass");
  if (c.far) mb.color(lin("#38434a")); else { mb.color(lin("#9fb4b9")); mb.extra(0.61, 0.85, 0, 0.5); }
  // the glass vault (faces outward-up: CCW seen from outside)
  for (let i = 0; i < segs; i++) {
    const [da, ya] = prof[i], [db, yb] = prof[i + 1];
    mb.q(G, L, ya, da, 0, ya, da, 0, yb, db, L, yb, db);
  }
  // glazed end walls (quarter-ellipse fans; the walls below the springing are the facades')
  const fanEnd = (u: number, flip: boolean) => {
    const pts = prof.map(([d, y]) => [d, y] as [number, number]);
    pts.push([span, ye]);
    for (let i = 0; i + 1 < pts.length - 1; i++) {
      const A = pts[i], B = pts[i + 1], C = pts[pts.length - 1];
      if (flip) mb.t3(G, u, A[1], A[0], u, C[1], C[0], u, B[1], B[0]);
      else mb.t3(G, u, A[1], A[0], u, B[1], B[0], u, C[1], C[0]);
    }
  };
  fanEnd(0, true); fanEnd(L, false);
  // the high side: glazed down to the eave line (hidden inside the taller wall where there is one; closes a free-
  // standing lean-to)
  mb.q(G, 0, ye, span, L, ye, span, L, ye + rise, span, 0, ye + rise, span);
  mb.noAO();
  if (c.far) {
    mb.color(frameC);
    mb.box(mb.bucket("plain"), 0, L, ye - 0.25, ye + 0.05, -0.15, 0.15, 1 | 16);
    return;
  }
  // ribs: slim metal arcs every ~1.5 m (outer face + top), the eave beam and the ridge rail at the wall
  const P = mb.bucket("plain"), nr = Math.max(2, Math.round(L / 1.5));
  mb.color(frameC);
  for (let k = 0; k <= nr; k++) {
    const u = Math.min(L - 0.04, Math.max(0.04, (L * k) / nr));
    for (let i = 0; i < segs; i++) {
      const [da, ya] = prof[i], [db, yb] = prof[i + 1];
      // offset 6 cm out along the surface normal of this segment
      const nl = Math.hypot(yb - ya, db - da) || 1, on = 0.06, ny = (db - da) / nl * on, nd = -(yb - ya) / nl * on;
      mb.q(P, u + 0.04, ya + ny, da + nd, u - 0.04, ya + ny, da + nd, u - 0.04, yb + ny, db + nd, u + 0.04, yb + ny, db + nd);
    }
  }
  for (let i = 1; i < segs; i += 2) { const [d, y] = prof[i]; mb.box(P, 0, L, y - 0.03, y + 0.05, d - 0.03, d + 0.05, 1 | 16); }
  mb.box(P, -0.05, L + 0.05, ye - 0.3, ye + 0.06, -0.12, 0.12, 1 | 16 | 32 | 4 | 8);
  mb.box(P, 0, L, ye + rise - 0.05, ye + rise + 0.2, span - 0.25, span, 1 | 16);
}

function gables(c: Ctx, S: GableSpec) {
  const { mb } = c;
  const want = sideBearing(S.side);
  const roofC = S.roof ? lin(S.roof) : c.roofC, Rb = mb.bucket(S.roof ? "plain" : c.roofB), T = mb.bucket("trim");
  if (S.roofBox) skipRoof(c, S.roofBox);
  for (const F of [...c.fac, ...c.ifac] as Facade[]) {
    if (F.hole || F.len < 2.4 || angDiff(F.bearing, want) > 40) continue;
    if (S.box && !inBox(S.box, F.ax + (F.tx * F.len) / 2, F.az + (F.tz * F.len) / 2)) continue;
    let w = S.w ?? 3, h = S.h ?? w * 1.1;
    let us: number[];
    if (S.fit) { w = F.len + 0.3; h = S.h ?? w * 1.3; us = [F.len / 2]; }
    else {
      const every = Math.max(1, S.every ?? 2);
      us = F.bays.length ? F.bays.filter((_, i) => (i - Math.floor(((F.bays.length - 1) % every) / 2)) % every === 0) : [];
      if (!us.length) { const k = Math.max(1, Math.floor((F.len - w) / 6)); for (let i = 0; i < k; i++) us.push(F.len * (i + 0.5) / k); }
    }
    const depth = S.depth ?? Math.max(1.5, w * 0.9);
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.uvU = F.u0; mb.uvV = 0; mb.noAO();
    for (const u of us) {
      const hw = w / 2;
      if (!S.fit && (u - hw < 0.2 || u + hw > F.len - 0.2)) continue;
      const yb = S.fit ? Math.max(evalPoly(F.top, 0.05), evalPoly(F.top, F.len - 0.05)) : evalPoly(F.top, u);
      if (!S.fit && (Math.abs(evalPoly(F.top, u - hw) - yb) > 0.3 || Math.abs(evalPoly(F.top, u + hw) - yb) > 0.3)) continue;
      const yt = yb + h, e = 0.25;
      // the gable wall (wall material) and its back (seen past the roof wings from an angle)
      mb.color(F.wallC);
      mb.t3(mb.bucket(F.wallB), u - hw, yb, 0, u + hw, yb, 0, u, yt, 0);
      // stone coping on the rakes
      mb.color(c.trimC);
      const ul = u - hw - 0.08, ur = u + hw + 0.08;
      mb.q(T, ul, yb - 0.02, 0.12, u, yt + 0.12, 0.12, u, yt + 0.34, 0.12, ul, yb + 0.2, 0.12);
      mb.q(T, u, yt + 0.12, 0.12, ur, yb - 0.02, 0.12, ur, yb + 0.2, 0.12, u, yt + 0.34, 0.12);
      // steep roof wings back to `depth`
      mb.color(roofC);
      mb.q(Rb, u - hw - e, yb - 0.08, 0.1, u, yt + 0.15, 0.1, u, yt + 0.15, -depth, u - hw - e, yb - 0.08, -depth);
      mb.q(Rb, u + hw + e, yb - 0.08, -depth, u, yt + 0.15, -depth, u, yt + 0.15, 0.1, u + hw + e, yb - 0.08, 0.1);
      if (!c.far) { mb.color(roofC, 0.7); mb.q(Rb, u - hw - e, yb - 0.08, -depth, u, yt + 0.15, -depth, u, yt + 0.15, 0.1, u - hw - e, yb - 0.08, 0.1); mb.q(Rb, u + hw + e, yb - 0.08, 0.1, u, yt + 0.15, 0.1, u, yt + 0.15, -depth, u + hw + e, yb - 0.08, -depth); }
      // triangular window in the gable (lit glass at night; plain dark in the far LOD)
      if (S.window !== false) {
        const gw = w * 0.42, gy0 = yb + h * 0.14, gh = h * 0.5;
        if (c.far) { mb.color(lin("#2c3238")); mb.t3(mb.bucket("farglow"), u - gw / 2, gy0, 0.05, u + gw / 2, gy0, 0.05, u, gy0 + gh, 0.05); }
        else {
          const sv = mb.saveFrame(); mb.shift(u, gy0, 0.04);
          mb.color(lin(c.style.windows.frame, "#3a3434"));
          mb.t3(T, -gw / 2 - 0.12, -0.1, -0.005, gw / 2 + 0.12, -0.1, -0.005, 0, gh + 0.16, -0.005);
          glassPoly({ ...c.kit, mb }, [-gw / 2, 0, gw / 2, 0, 0, gh], 0.01, c.style.windows.glass ?? "dark", gh, 0);
          mb.restoreFrame(sv);
        }
      }
    }
  }
  mb.color(mulRGB(c.roofC, 1));
}

function glassBand(c: Ctx, S: BandSpec) {
  const { mb } = c, P = mb.bucket("plain");
  const gnd = realGround() ?? (() => c.rec.base);
  const h = S.h ?? 3, dep = S.depth ?? 6, r = S.r, [cx, cz] = S.at;
  let a0 = S.from, a1 = S.to;
  if (a1 < a0) a1 += 360;
  const n = Math.max(3, Math.round(((a1 - a0) * Math.PI / 180) * r / (c.far ? 6 : 2.4)));
  const pt = (deg: number, rad: number): [number, number] => { const a = (deg * Math.PI) / 180; return [cx + Math.sin(a) * rad, cz - Math.cos(a) * rad]; };
  const rimC = lin(S.rim, "#b9b4aa"), grassC = lin(S.grass, "#6d8048");
  let perim = 0;
  for (let i = 0; i < n; i++) {
    const b0 = a0 + ((a1 - a0) * i) / n, b1 = a0 + ((a1 - a0) * (i + 1)) / n;
    let A = pt(b0, r), B = pt(b1, r);
    const mx = (A[0] + B[0]) / 2 - cx, mz = (A[1] + B[1]) / 2 - cz;
    let tx = B[0] - A[0], tz = B[1] - A[1];
    const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    // frame normal (-tz, tx) must point out of the arc
    if (-tz * mx + tx * mz < 0) { [A, B] = [B, A]; tx = -tx; tz = -tz; }
    // underground: the rim is flush with the hill behind where it can be (the grass roof continues it) and the glass
    // hangs below it, showing where the slope falls away in front; a steeper hill gets a berm up to it. (Built up from
    // the ground at the arc on flat ground, the band stood 3.4 m proud of the top of Libe Slope: a wall across the way
    // down from McGraw Tower.)
    const I0 = pt(b0, r - dep), I1 = pt(b1, r - dep);
    const yi = Math.min(gnd(I0[0], I0[1]), gnd(I1[0], I1[1])) + 0.05;
    const g = Math.min(Math.min(gnd(A[0], A[1]), gnd(B[0], B[1])) - 0.15, yi - 0.7 - h);
    mb.frame(A[0], 0, A[1], tx, tz); mb.noAO();
    // glass (cells), mullions, sill
    if (c.far) { mb.color(lin("#2e3a42")); mb.rect(mb.bucket("farglow"), 0, g, L, g + h, 0.02); }
    else {
      const sv = mb.saveFrame(); mb.shift(L / 2, g, 0);
      const nc = Math.max(1, Math.round(L / 1.2));
      glassPoly({ ...c.kit, mb }, [-L / 2, 0, L / 2, 0, L / 2, h, -L / 2, h], 0, S.glass ?? "reflective_blue", h, 0, false, undefined, { n: nc, storey: 9, col0: (Math.round(perim / 1.2) + 3) % 1024 });
      mb.color(lin("#3a3d40"));
      for (let k = 0; k <= nc; k++) { const u = -L / 2 + (L * k) / nc; mb.box(P, u - 0.04, u + 0.04, 0, h, 0, 0.07, 1 | 4 | 8); }
      mb.box(P, -L / 2, L / 2, h * 0.62 - 0.03, h * 0.62 + 0.03, 0, 0.05, 1 | 16);
      mb.restoreFrame(sv);
      colBox(c, 0, L, -0.3, 0.05, g, g + h);
    }
    perim += L;
    // concrete rim (a deep curved fascia), then the grass roof back into the hill
    mb.color(rimC);
    mb.box(P, -0.05, L + 0.05, g + h, g + h + 0.7, -0.4, 0.35, 1 | 16 | 32);
    mb.color(rimC, 0.85);
    mb.box(P, -0.05, L + 0.05, g - 0.4, g, -0.2, 0.3, 1 | 16);
    // inner edge in the local frame (the arc is short enough per segment for a planar quad)
    const iu = (q: [number, number]) => (q[0] - A[0]) * tx + (q[1] - A[1]) * tz, id = (q: [number, number]) => (q[0] - A[0]) * -tz + (q[1] - A[1]) * tx;
    const [Ia, Ib] = iu(I0) < iu(I1) ? [I0, I1] : [I1, I0];
    mb.color(grassC);
    mb.q(P, -0.05, g + h + 0.7, -0.4, L + 0.05, g + h + 0.7, -0.4, iu(Ib), yi, id(Ib), iu(Ia), yi, id(Ia));
    // the roof is ground: walk out over it and off the rim (it would otherwise hide the terrain under it)
    if (!c.far) surfBox(mb, 0, L, Math.min(id(Ia), id(Ib)), 0.35, yi, g, undefined, undefined, g + h + 0.7);
  }
}
