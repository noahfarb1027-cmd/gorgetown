/**
 * Roof-top and facade shading details of glass buildings (near LOD only).
 *
 * Skylight (loose): { type: "skylight", box: [x0, z0, x1, z1], every?: m, dir?: "x" | "z", color?: "#hex", h?: m, curb?: "#hex" }
 *   a glazed atrium roof over the world-space box: a sheet of glass a little above the measured roof with slim white
 *   shading ribs across it every `every` m (running along `dir`) and a curb round the edge — the light, gridded
 *   roof of Klarman Hall's atrium seen from the slope and the tower.
 *   `hip: m` instead makes it a hipped glass roof rising `hip` m from its curb to a ridge along the box's longer side,
 *   with white hip and ridge rafters and glazing bars (Sage Hall's atrium roof).
 * Louvres (loose): { type: "louvres", side?: FeatureSide, box?: [x0, z0, x1, z1], from?: m, to?: m, every?: m, depth?: m,
 *   color?: "#hex", minLen?: m }
 *   horizontal sunshade blades standing off the walls facing `side` (and/or whose midpoint lies in `box`) from `from`
 *   to `to` metres above grade (default: whole wall above the ground storey) every `every` m — Klarman's bowed
 *   east glass, Toni Morrison's glass lounge stack.
 */
import type { FeatureSide } from "../../types";
import type { Ctx, Facade } from "../near";
import { evalPoly, minPoly, rowBot } from "../near";
import { angDiff, lin, sideBearing } from "../util";

type Box = [number, number, number, number];
type SkySpec = { type: "skylight"; box: Box; every?: number; dir?: "x" | "z"; color?: string; h?: number; curb?: string; hip?: number };
type LouvSpec = { type: "louvres"; side?: FeatureSide; box?: Box; from?: number; to?: number; every?: number; depth?: number; color?: string; minLen?: number };

const inBox = (b: Box, x: number, z: number) => x >= Math.min(b[0], b[2]) && x <= Math.max(b[0], b[2]) && z >= Math.min(b[1], b[3]) && z <= Math.max(b[1], b[3]);

export function shadingFeatures(c: Ctx) {
  if (c.far) return;
  for (const f of (c.style.features ?? []) as { type: string }[]) {
    try {
      if (f.type === "skylight") skylight(c, f as unknown as SkySpec);
      else if (f.type === "louvres") louvres(c, f as unknown as LouvSpec);
    } catch (e) { console.warn("arch shading", c.rec.id, e); }
  }
  c.mb.noAO();
}

function skylight(c: Ctx, S: SkySpec) {
  const { mb } = c, P = mb.bucket("plain");
  const x0 = Math.min(S.box[0], S.box[2]), x1 = Math.max(S.box[0], S.box[2]), z0 = Math.min(S.box[1], S.box[3]), z1 = Math.max(S.box[1], S.box[3]);
  // roof height: highest measured roof inside the box (corners + centre), else the eave
  let y = -Infinity;
  if (c.roofField) for (const [x, z] of [[(x0 + x1) / 2, (z0 + z1) / 2], [x0 + 1, z0 + 1], [x1 - 1, z0 + 1], [x0 + 1, z1 - 1], [x1 - 1, z1 - 1]]) y = Math.max(y, c.roofField.at(x, z));
  if (!isFinite(y)) y = c.eave;
  y += 0.12;
  if (S.hip && S.hip > 0) { hipSkylight(c, S, x0, x1, z0, z1); return; }
  const h = S.h ?? 0.55, along = S.dir ?? "x";
  mb.identity(); mb.noAO();
  // the glass: one up-facing sheet in the shared glass material (sky reflections)
  const W = x1 - x0, D = z1 - z0;
  const gb = mb.bucket("glass");
  mb.color(lin("#9fb4b9"));
  mb.extra(0.37, 0.9, 0, 0.5);
  const i0 = mb.wv(gb, x0, y, z0, 0, 1, 0, x0, z0), i1 = mb.wv(gb, x0, y, z1, 0, 1, 0, x0, z1), i2 = mb.wv(gb, x1, y, z1, 0, 1, 0, x1, z1), i3 = mb.wv(gb, x1, y, z0, 0, 1, 0, x1, z0);
  mb.tri(gb, i0, i1, i2); mb.tri(gb, i0, i2, i3);
  mb.noAO();
  // ribs: slim white fins on edge every `every` m, plus purlins across every 4 m (the gridded look)
  const col = lin(S.color, "#eceeec"), ev = Math.max(0.6, S.every ?? 1.2);
  mb.color(col);
  if (along === "x") {
    mb.frame(x0, y, z0, 1, 0); // u = +x, d = +z
    for (let z = z0 + ev / 2; z < z1; z += ev) mb.box(P, 0, W, 0, h, z - z0 - 0.04, z - z0 + 0.04, 1 | 2 | 16);
    for (let u = 0; u <= W + 1e-3; u += 4) mb.box(P, Math.min(u, W - 0.1), Math.min(u, W - 0.1) + 0.1, 0, h * 0.5, 0, D, 4 | 8 | 16);
  } else {
    mb.frame(x0, y, z0, 0, 1); // u = +z, d = -x
    for (let x = x0 + ev / 2; x < x1; x += ev) mb.box(P, 0, D, 0, h, -(x - x0) - 0.04, -(x - x0) + 0.04, 1 | 2 | 16);
    for (let u = 0; u <= D + 1e-3; u += 4) mb.box(P, Math.min(u, D - 0.1), Math.min(u, D - 0.1) + 0.1, 0, h * 0.5, -W, 0, 4 | 8 | 16);
  }
  // curb round the glazing
  mb.color(lin(S.curb, "#d9dbd8"));
  mb.frame(x0, y - 0.1, z0, 1, 0); mb.box(P, -0.3, W + 0.3, 0, 0.55, -0.3, 0, 61);
  mb.frame(x0, y - 0.1, z1, 1, 0); mb.box(P, -0.3, W + 0.3, 0, 0.55, 0, 0.3, 61);
  mb.frame(x0, y - 0.1, z0, 0, 1); mb.box(P, 0, D, 0, 0.55, 0, 0.3, 61);
  mb.frame(x1, y - 0.1, z0, 0, 1); mb.box(P, 0, D, 0, 0.55, -0.3, 0, 61);
}

/** Hipped glass roof over the box: curb at the lowest measured roof at its corners, ridge `hip` m above. */
function hipSkylight(c: Ctx, S: SkySpec, x0: number, x1: number, z0: number, z1: number) {
  const { mb } = c, P = mb.bucket("plain");
  let yb = Infinity;
  if (c.roofField) for (const [x, z] of [[x0 - 0.6, z0 - 0.6], [x1 + 0.6, z0 - 0.6], [x0 - 0.6, z1 + 0.6], [x1 + 0.6, z1 + 0.6]]) { const h = c.roofField.at(x, z); if (Number.isFinite(h)) yb = Math.min(yb, h); }
  if (!Number.isFinite(yb)) yb = c.eave;
  yb += 0.15;
  const yt = yb + (S.hip ?? 2), W = x1 - x0, D = z1 - z0, alongX = W >= D;
  const hr = (alongX ? D : W) / 2;
  // ridge end points (world)
  const r0: [number, number] = alongX ? [x0 + hr, (z0 + z1) / 2] : [(x0 + x1) / 2, z0 + hr];
  const r1: [number, number] = alongX ? [x1 - hr, (z0 + z1) / 2] : [(x0 + x1) / 2, z1 - hr];
  const C: [number, number][] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  // each face: [corner a, corner b, ridge points…] (CCW seen from above / outside)
  const faces: [number, number][][] = alongX
    ? [[C[1], C[0], r0, r1], [C[3], C[2], r1, r0], [C[0], C[3], r0], [C[2], C[1], r1]]
    : [[C[0], C[3], r1, r0], [C[2], C[1], r0, r1], [C[1], C[0], r0], [C[3], C[2], r1]];
  mb.identity(); mb.noAO();
  const gb = mb.bucket("glass");
  mb.color(lin("#9fb4b9"));
  mb.extra(0.43, 0.9, 0, 0.5);
  const yOf = (p: [number, number], k: number) => (k < 2 ? yb : yt);
  for (const f of faces) {
    const pts = f.map((p, k) => [p[0], yOf(p, k), p[1]] as [number, number, number]);
    const ax = pts[1][0] - pts[0][0], ay = pts[1][1] - pts[0][1], az = pts[1][2] - pts[0][2];
    const bx = pts[2][0] - pts[0][0], by = pts[2][1] - pts[0][1], bz = pts[2][2] - pts[0][2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    const ids = pts.map((p) => mb.wv(gb, p[0], p[1], p[2], nx / l, ny / l, nz / l, p[0], p[2]));
    // wind so the face is front-facing from above
    const cross = (pts[1][0] - pts[0][0]) * (pts[2][2] - pts[0][2]) - (pts[1][2] - pts[0][2]) * (pts[2][0] - pts[0][0]);
    for (let i = 1; i + 1 < ids.length; i++) cross < 0 ? mb.tri(gb, ids[0], ids[i], ids[i + 1]) : mb.tri(gb, ids[0], ids[i + 1], ids[i]);
  }
  mb.noAO();
  // rafters: hips, ridge and glazing bars every ~1.4 m down each long face (thin raised strips)
  const col = lin(S.color, "#eceeec");
  mb.color(col);
  const strip = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, t = 0.07) => {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, px = (-dz / l) * t, pz = (dx / l) * t;
    const a = mb.wv(P, ax - px, ay + 0.05, az - pz, 0, 1, 0, 0, 0), b = mb.wv(P, bx - px, by + 0.05, bz - pz, 0, 1, 0, 0, 0);
    const cc = mb.wv(P, bx + px, by + 0.05, bz + pz, 0, 1, 0, 0, 0), d = mb.wv(P, ax + px, ay + 0.05, az + pz, 0, 1, 0, 0, 0);
    mb.tri(P, a, cc, b); mb.tri(P, a, d, cc); mb.tri(P, a, b, cc); mb.tri(P, a, cc, d);
  };
  strip(r0[0], yt, r0[1], r1[0], yt, r1[1], 0.1);
  for (const [k, r] of [[0, r0], [1, r0], [2, r1], [3, r1]] as [number, [number, number]][]) {
    const cn = alongX ? C[[0, 3, 1, 2][k]] : C[[0, 1, 3, 2][k]];
    strip(cn[0], yb, cn[1], r[0], yt, r[1], 0.09);
  }
  const ev = Math.max(0.8, S.every ?? 1.4), len = alongX ? W : D;
  for (let s2 = ev; s2 < len - 0.3; s2 += ev) {
    const t = alongX ? x0 + s2 : z0 + s2;
    const rt = Math.max(alongX ? r0[0] : r0[1], Math.min(alongX ? r1[0] : r1[1], t));
    // up each long face from its eave to the ridge (or the hip near the ends)
    const inHipA = (alongX ? t - x0 : t - z0) < hr, inHipB = (alongX ? x1 - t : z1 - t) < hr;
    const reach = inHipA ? (alongX ? t - x0 : t - z0) / hr : inHipB ? (alongX ? x1 - t : z1 - t) / hr : 1;
    for (const sg of [-1, 1]) {
      const e = alongX ? [t, sg < 0 ? z0 : z1] : [sg < 0 ? x0 : x1, t];
      const mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
      const tip = alongX ? [rt === t ? t : t, mid + (e[1] - mid) * (1 - reach)] : [mid + (e[0] - mid) * (1 - reach), t];
      strip(e[0], yb, e[1], tip[0], yb + (yt - yb) * reach, tip[1], 0.04);
    }
  }
  // curb
  mb.color(lin(S.curb, "#d9dbd8"));
  mb.frame(x0, yb - 0.25, z0, 1, 0); mb.box(P, -0.3, W + 0.3, 0, 0.4, -0.3, 0, 61);
  mb.frame(x0, yb - 0.25, z1, 1, 0); mb.box(P, -0.3, W + 0.3, 0, 0.4, 0, 0.3, 61);
  mb.frame(x0, yb - 0.25, z0, 0, 1); mb.box(P, 0, D, 0, 0.4, 0, 0.3, 61);
  mb.frame(x1, yb - 0.25, z0, 0, 1); mb.box(P, 0, D, 0, 0.4, -0.3, 0, 61);
}

function louvres(c: Ctx, S: LouvSpec) {
  const { mb } = c, P = mb.bucket("plain");
  const want = S.side === undefined ? null : sideBearing(S.side);
  const col = lin(S.color, "#eceeec"), ev = Math.max(0.3, S.every ?? 0.9), dep = S.depth ?? 0.55, minLen = S.minLen ?? 3;
  for (const F of [...c.fac, ...c.ifac] as Facade[]) {
    if (F.len < minLen || F.hole) continue;
    if (want !== null && angDiff(F.bearing, want) > 45) continue;
    if (S.box && !inBox(S.box, F.ax + (F.tx * F.len) / 2, F.az + (F.tz * F.len) / 2)) continue;
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.noAO();
    const g = minPoly(F.grd, 0, F.len), top = minPoly(F.top, 0, F.len) - 0.5;
    const y0 = g + (S.from ?? Math.max(3, (c.n > 1 ? rowBot(c, 1) : c.f0) - g)), y1 = Math.min(top, S.to !== undefined ? g + S.to : top);
    if (y1 - y0 < 0.5) continue;
    mb.color(col);
    for (let y = y0; y <= y1 + 1e-3; y += ev) mb.box(P, 0.15, F.len - 0.15, y - 0.05, y + 0.05, 0.15, 0.15 + dep, 1 | 16 | 32);
    // a slim bracket every ~3 m carries the blades
    mb.color(col, 0.8);
    for (let u = 0.4; u < F.len - 0.2; u += 3) mb.box(P, u - 0.04, u + 0.04, y0 - 0.05, Math.min(y1, y0 + Math.floor((y1 - y0) / ev) * ev) + 0.05, 0.05, 0.15 + dep, 1 | 4 | 8);
    void evalPoly;
  }
}
