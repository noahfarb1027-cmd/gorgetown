/** Far LOD: one merged, vertex-coloured geometry per building; windows are drawn by the far shader from aW/aW2. */
import * as THREE from "three";
import type { RoofMesh } from "../types";
import type { Ctx } from "./near";
import { evalPoly } from "./near";
import { emitRoof } from "./roof";
import { lowBlockSlabs } from "./features/lowblock";
import { massFeatures } from "./features/mass";
import { hash01 } from "./util";
import { emitVoidLining } from "./features/void";
import { farGableFeatures } from "./features/gable";
import { offset, outline } from "./windows";
import { lin, mulRGB } from "./util";

/**
 * Far LOD passages (features/passage.ts plans them in both LODs): the arch is a dark decal with a stone surround on
 * both mouths, not a real hole; a warm lamp glow at night deep in the arch.
 */
function farPassages(c: Ctx) {
  const { mb } = c;
  for (const F of c.fac) for (const D of F.doors) {
    if (!D.pass) continue;
    const arch = D.type === "gothic_arch" ? "pointed" : D.type === "round_arch" ? "round" : "rect";
    const o = outline(arch, D.w, D.h, 6);
    mb.frame(F.ax, 0, F.az, F.tx, F.tz); mb.shift(D.u, D.thr, 0); mb.noAO();
    mb.color(mulRGB(F.wallC, 0.16));
    mb.fan(mb.bucket("plain"), o.pts, 0.06);
    mb.color(lin("#3a2a18"));
    mb.fan(mb.bucket("farglow"), [-D.w * 0.18, 0.05, D.w * 0.18, 0.05, D.w * 0.18, D.h * 0.55, -D.w * 0.18, D.h * 0.55], 0.07);
    mb.color(c.trimC);
    const path: number[] = [];
    for (let i = 1; i < o.pts.length / 2; i++) path.push(o.pts[i * 2], o.pts[i * 2 + 1]);
    path.push(o.pts[0], o.pts[1]);
    mb.band(mb.bucket("trim"), path, offset(path, 0.42, false), false, 0.09);
  }
}

export function buildFarGeometry(c: Ctx, roof: RoofMesh | null, own: boolean): THREE.BufferGeometry {
  const { mb } = c;
  const aw2: number[] = [];
  const FW = mb.bucket("farwall");
  const seed = hash01(c.seed, 7);
  const n = c.n, fh = n > 0 ? (c.rowY[n] - c.f0) / n : 1;
  const G = c.gs;
  if (!own && c.rec.kind !== "bridge") for (const F of [...c.fac, ...c.ifac]) {
    mb.frame(F.ax, 0, F.az, F.tx, F.tz);
    mb.noAO();
    mb.color(F.wallC, 0.95);
    const w = F.win;
    const has = F.bays.length > 0 && n > 0 && !F.blank && w.type !== "none";
    const uL = has ? F.bays[0] - F.s / 2 : 0, uR = has ? F.bays[F.bays.length - 1] + F.s / 2 : 0;
    const g = Math.max(1, w.group ?? 1);
    let wf = w.type === "ribbon" ? 1 : w.type === "curtain_wall" ? 0.94 : Math.min(0.9, (g * w.w + (g - 1) * 0.15) / (F.s || 1));
    let hf = w.type === "curtain_wall" ? 0.8 : Math.min(0.85, w.h / fh);
    const sill = w.type === "curtain_wall" ? 0.1 : Math.min(0.9 - hf, (w.sill ?? 0.9) / fh);
    if (w.type === "ribbon") wf = 1.001;
    // curtain walls / ribbons: one far cell per mullion bay (as near), flagged (+2 on the seed) so the shader lights
    // cells on their own with some storeys dark
    const big = w.type === "curtain_wall" || w.type === "ribbon";
    let cellW = F.s;
    if (big && has) {
      const me = w.type === "ribbon" ? Math.max(1.1, Math.min(w.w, 1.8)) : Math.max(0.7, Math.min(w.spacing, w.w, 2.4));
      cellW = (uR - uL) / Math.max(1, Math.round((uR - uL) / me));
      if (w.type === "curtain_wall") wf = Math.max(0.8, 1 - 0.07 / cellW);
    }
    const fseed = big ? seed + 2 : seed;
    const us = [0];
    for (const p of [F.top, F.grd]) for (let i = 0; i < p.length; i += 2) if (p[i] > 1e-3 && p[i] < F.len - 1e-3) us.push(p[i]);
    if (has) { if (uL > 0.05) us.push(uL); if (uR < F.len - 0.05) us.push(uR); }
    const holes = F.doors.filter((D) => D.hole);
    for (const D of holes) us.push(D.a, D.b);
    us.push(F.len);
    us.sort((a, b) => a - b);
    for (let i = 0; i < us.length - 1; i++) {
      const a = us[i], b = us[i + 1];
      if (b - a < 1e-3) continue;
      const mid = (a + b) / 2, on = has && mid > uL && mid < uR;
      const dn = F.interior ? 0.02 : 1.2;
      const ya0 = evalPoly(F.grd, a + 1e-4) - dn, yb0 = evalPoly(F.grd, b - 1e-4) - dn, ya1 = evalPoly(F.top, a + 1e-4), yb1 = evalPoly(F.top, b - 1e-4);
      const vtx = (u: number, y: number) => {
        mb.extra(u - uL, y - c.f0, on ? cellW : 0, fh);
        aw2.push(wf, hf, fseed, Math.min(n, Math.floor((Math.min(ya1, yb1) - c.f0) / fh + 0.3)) + sill);
        return mb.v(FW, u, y, 0, 0, 0, 1, 0, 0);
      };
      // tall plinth: the ground storey in its own material colour (split the quad at the plinth top)
      const gt = G && !F.interior ? G.top : -1e9;
      if (gt > Math.max(ya0, yb0) + 0.1 && gt < Math.min(ya1, yb1) - 0.1) {
        mb.color(G!.col, 0.95);
        const j0 = vtx(a, ya0), j1 = vtx(b, yb0), j2 = vtx(b, gt), j3 = vtx(a, gt);
        mb.quadI(FW, j0, j1, j2, j3);
        mb.color(F.wallC, 0.95);
        const k0 = vtx(a, gt), k1 = vtx(b, gt), k2 = vtx(b, yb1), k3 = vtx(a, ya1);
        mb.quadI(FW, k0, k1, k2, k3);
        continue;
      }
      if (gt >= Math.min(ya1, yb1) - 0.1) mb.color(G!.col, 0.95);
      const hole = holes.find((D) => mid > D.a && mid < D.b)?.hole;
      if (hole) {
        // void mouth: wall below the floor and above the soffit only
        if (hole.y0 > Math.max(ya0, yb0) + 0.05) { const j0 = vtx(a, ya0), j1 = vtx(b, yb0), j2 = vtx(b, hole.y0), j3 = vtx(a, hole.y0); mb.quadI(FW, j0, j1, j2, j3); }
        if (Math.min(ya1, yb1) > hole.y1 + 0.05) { const k0 = vtx(a, hole.y1), k1 = vtx(b, hole.y1), k2 = vtx(b, yb1), k3 = vtx(a, ya1); mb.quadI(FW, k0, k1, k2, k3); }
        mb.color(F.wallC, 0.95);
        continue;
      }
      const i0 = vtx(a, ya0), i1 = vtx(b, yb0), i2 = vtx(b, yb1), i3 = vtx(a, ya1);
      mb.quadI(FW, i0, i1, i2, i3);
      mb.color(F.wallC, 0.95);
    }
    for (const D of holes) if (D.hole!.first) { emitVoidLining(c, F, D); mb.frame(F.ax, 0, F.az, F.tx, F.tz); }
  }
  mb.noAO();
  if (!own && c.rec.kind !== "bridge") { farPassages(c); farGableFeatures(c); }
  if (!own) { emitRoof(c, roof); lowBlockSlabs(c); }
  massFeatures(c, roof, own);
  // merge all buckets
  let nv = 0, ni = 0;
  for (const b of mb.buckets.values()) { nv += b.nv; ni += b.ni; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3), aW = new Float32Array(nv * 4), aW2 = new Float32Array(nv * 4);
  const idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const b of mb.buckets.values()) {
    pos.set(b.pos.subarray(0, b.nv * 3), vo * 3); nor.set(b.nor.subarray(0, b.nv * 3), vo * 3); col.set(b.col.subarray(0, b.nv * 3), vo * 3);
    if (b === FW) { aW.set(b.ax.subarray(0, b.nv * 4), vo * 4); aW2.set(aw2, vo * 4); }
    // lit glass (stained glass, monitors): aW.z = -1 makes the far shader glow it by its vertex colour at night
    else if (b.name === "farglow") for (let i = 0; i < b.nv; i++) aW[(vo + i) * 4 + 2] = -1;
    for (let i = 0; i < b.ni; i++) idx[io + i] = b.idx[i] + vo;
    vo += b.nv; io += b.ni;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setAttribute("aW", new THREE.BufferAttribute(aW, 4));
  g.setAttribute("aW2", new THREE.BufferAttribute(aW2, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
