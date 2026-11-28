import * as THREE from "three";
import type { Terrain } from "../terrain";
import type { Venues } from "./index";
import { Frame, Phys, Soup, Paint, MAT, chainlinkMaterial, fenceFabric, fenceFrame, groundSheet, sheetMaterial, lightTower, bleacher, frameGround, type Ground } from "./kit";

/**
 * The lighter venues, each placed from the NYS 2023 orthophoto (0.4 m central / 1 m campus mosaics):
 * - Hoy Field is gone: Cornell baseball moved to Booth Field (Ellis Hollow & Game Farm roads, dedicated April 2023,
 *   beyond the map's east edge) and the Bowers CIS building (fac 2044A, already a LiDAR/arch building here) now
 *   stands on the old diamond, so nothing is drawn there.
 * - Berman Field inside the Kane Sports Complex track (848.4, 76.2): 400 m, 8-lane oval on the N–S axis around a
 *   107 × 67 m pitch; west-side grandstand; four light towers (pole shadows on the aerial).
 * - Cascadilla Gorge tennis courts (6 hard courts, beside fac 2614) and the Reis Tennis Center outdoor courts
 *   (2 blocks of 3) with Niemand-Robison softball field north of them (dugouts are the LiDAR shells 5032F/G).
 * Barton Hall's surroundings and the Lynah / Bartels plaza are paved areas the ground shader already draws;
 * Oxley Equestrian (Pine Tree Rd, ~1.7 km from Schoellkopf, beyond the aerial) is not modelled.
 */

type Q = "high" | "low";
const C = { turf: "#2f7a3c", turf2: "#37863f", grass: "#3e7a34", grass2: "#46853a", skin: "#8a5a3a", skinT: "#7a4a33", track: "#a4503f", white: "#f2f2ec", wall: "#24402d", pad: "#1f3b2a", steel: "#7c8287", alu: "#bfc4c7", conc: "#b4ada0", roof: "#8f2f2a", net: "#e8e8e8" };

/** Everything one venue draws, assembled into ≤ 4 draw calls (painted sheet, structure, steel, fence fabric). */
class Kit {
  S = new Soup(); M = new Soup(); FEN = new Soup(true); L = new Soup();
  phys: Phys; ground: Ground;
  constructor(public f: Frame, t: Terrain, public V: Venues) { this.phys = new Phys(f); this.ground = frameGround(f, t); }
  /** A sub-frame at local (u, v) turned by `ang`: its soup is appended, its phys merged. */
  sub(u: number, v: number, ang: number, build: (s: Soup, ph: Phys, g: Ground) => void, into: "S" | "M" = "S") {
    const sf = new Frame(this.f.wx(u, v), this.f.wz(u, v), this.f.rot + ang), s = new Soup(), ph = new Phys(sf);
    const co = Math.cos(ang), si = Math.sin(ang), G: Ground = (a, b) => this.ground(u + a * co - b * si, v + a * si + b * co);
    build(s, ph, G);
    this[into].append(s, u, v, ang);
    this.V.add(ph);
  }
  done(name: string, sheet: THREE.Mesh | null, t: Terrain, q: Q) {
    void t;
    const g = this.f.place(new THREE.Group()); g.name = name;
    if (sheet) { g.add(sheet); this.V.lit(sheet.material as THREE.MeshStandardMaterial); }
    if (this.S.tris) g.add(this.S.mesh(MAT.struct, true));
    if (this.M.tris) g.add(this.M.mesh(MAT.metal, q === "high"));
    if (this.FEN.tris) g.add(this.FEN.mesh(fenceMat, false));
    if (this.L.tris) g.add(this.L.mesh(MAT.lamp, false));
    this.V.group.add(g); this.V.add(this.phys);
    this.V.stats[name] = Math.round(this.S.tris + this.M.tris + this.FEN.tris + this.L.tris + (sheet ? (sheet.geometry.index?.count ?? 0) / 3 : 0));
  }
}
let fenceMat: THREE.MeshStandardMaterial;

export function buildOthers(t: Terrain, V: Venues, q: Q) { const it = buildOthersSteps(t, V, q); while (!it.next().done) { /* whole */ } }
/** buildOthers one venue per step (loading yields between them). */
export function* buildOthersSteps(t: Terrain, V: Venues, q: Q): Generator<void, void, void> {
  fenceMat ??= chainlinkMaterial();
  bermanField(t, V, q); yield;
  tennis(t, V, q, new Frame(342, 495.6, 0.056), 46.5, 18.5, [-40, -25.6, -11.4, 3.1, 18, 32.6], "#4d7457", "#5e8566", "cascadilla-tennis"); yield;
  tennis(t, V, q, new Frame(1441, 1336.5, 0.03), 27, 18.5, [-18, 0.2, 18.6], "#3b6fa8", "#3f6b4a", "reis-tennis-n"); yield;
  tennis(t, V, q, new Frame(1445, 1382, 0.03), 27, 18.5, [-18, -0.3, 18.2], "#3b6fa8", "#3f6b4a", "reis-tennis-s"); yield;
  softball(t, V, q);
}

// ─────────────────────────── diamonds ───────────────────────────
interface DiamondSpec { base: number; mound: number; arc: number; allDirt: boolean; turf: boolean; fence: [number, number][]; poleH: number; wallH: number }

/** Paint a diamond (local frame: home at origin, centre field toward +v; 1B toward +u). */
function diamondSheet(k: Kit, spec: DiamondSpec, q: Q): THREE.Mesh {
  const fu = spec.fence.map((p) => p[0]), fv = spec.fence.map((p) => p[1]);
  const u0 = Math.min(...fu, -8) - 1, u1 = Math.max(...fu, 8) + 1, v0 = Math.min(...fv, -8) - 1, v1 = Math.max(...fv) + 1;
  const W = 1024, H = Math.round((W * (v1 - v0)) / (u1 - u0));
  const P = new Paint(u0, u1, v0, v1, W, H), g = P.g;
  g.beginPath(); spec.fence.forEach(([u, v], i) => g[i ? "lineTo" : "moveTo"](P.X(u), P.Y(v))); g.closePath(); g.clip();
  const [ga, gb, dirt] = spec.turf ? [C.turf, C.turf2, C.skinT] : [C.grass, C.grass2, C.skin];
  P.rect(u0, v0, u1, v1, ga);
  // diagonal mowing / manufactured stripes (as on the aerial)
  g.save(); g.strokeStyle = gb; g.lineWidth = 4.6 * P.k;
  for (let d = -260; d < 260; d += 9.2) { g.beginPath(); g.moveTo(P.X(d), P.Y(-10)); g.lineTo(P.X(d + 200), P.Y(190)); g.stroke(); }
  g.restore();
  // warning track along the fence
  g.save(); g.strokeStyle = dirt; g.lineWidth = 9 * P.k; g.beginPath(); spec.fence.forEach(([u, v], i) => g[i ? "lineTo" : "moveTo"](P.X(u), P.Y(v))); g.closePath(); g.stroke(); g.restore();
  const b = spec.base / Math.SQRT2, mound: [number, number] = [0, spec.mound];
  // infield skin: arc about the mound, cut by the foul lines' far side
  g.fillStyle = dirt; g.beginPath(); g.moveTo(P.X(0), P.Y(-1.5));
  g.lineTo(P.X(b + 3), P.Y(b - 3)); g.arc(P.X(mound[0]), P.Y(mound[1]), spec.arc * P.k, Math.atan2(b - 3 - spec.mound, b + 3), Math.atan2(b - 3 - spec.mound, -b - 3), false);
  g.closePath(); g.fill();
  if (!spec.allDirt) { // grass infield inside the base paths
    const i = 1.0; g.fillStyle = ga; g.beginPath(); g.moveTo(P.X(0), P.Y(i * 2.2)); g.lineTo(P.X(b - i), P.Y(b)); g.lineTo(P.X(0), P.Y(2 * b - i * 2.2)); g.lineTo(P.X(-b + i), P.Y(b)); g.closePath(); g.fill();
    for (const [u, v] of [[b, b], [0, 2 * b], [-b, b]]) P.circle(u, v, 2.7, dirt);
    P.circle(mound[0], mound[1], 2.74, dirt);
  }
  P.circle(0, 0, spec.base * 0.144, dirt); // home plate circle (13 ft for baseball)
  // foul lines to the poles, batter's boxes, coach's boxes
  const fl = Math.max(...spec.fence.map(([u, v]) => Math.hypot(u, v))) + 5;
  for (const s of [-1, 1]) P.line([0, 0], [s * fl / Math.SQRT2, fl / Math.SQRT2], 0.1, C.white);
  for (const s of [-1, 1]) { g.strokeStyle = C.white; g.lineWidth = Math.max(1, 0.08 * P.k); g.strokeRect(P.X(s * 0.75 - 0.6), P.Y(-1.2), 1.2 * P.k, 1.83 * P.k); }
  P.grain(8, 3);
  const tex = P.texture(8), mat = sheetMaterial(tex, true);
  const m = new THREE.Mesh(groundSheet(k.ground, u0, u1, v0, v1, q === "high" ? 2 : 3, 0.05), mat);
  m.receiveShadow = true; m.name = "diamond";
  return m;
}

/** Bases, mound rubber, outfield wall, foul poles, backstop net. */
function diamondKit(k: Kit, spec: DiamondSpec, backR: number) {
  const G = k.ground, b = spec.base / Math.SQRT2;
  for (const [u, v] of [[b, b], [0, 2 * b], [-b, b]]) { const y = G(u, v); k.S.obox(u, y + 0.07, v, 0.38, 0.1, 0.38, Math.PI / 4, "#f4f4f0"); }
  k.S.obox(0, G(0, 0) + 0.06, 0, 0.43, 0.04, 0.43, Math.PI / 4, "#f4f4f0");
  k.S.box(-0.3, 0.3, G(0, spec.mound) + 0.05, G(0, spec.mound) + 0.25, spec.mound - 0.08, spec.mound + 0.08, "#f4f4f0");
  // outfield wall (padded, dark green, yellow home-run line) between the poles; chain link elsewhere
  const F = spec.fence;
  const isOut = (i: number) => { const [a, c] = [F[i], F[(i + 1) % F.length]]; return a[1] + c[1] > 0 && Math.abs(Math.atan2(a[0], a[1])) < Math.PI / 4 + 0.05 && Math.abs(Math.atan2(c[0], c[1])) < Math.PI / 4 + 0.05; };
  const closed = [...F, F[0]];
  for (let i = 0; i + 1 < closed.length; i++) {
    const [a, c] = [closed[i], closed[i + 1]];
    if (isOut(i)) {
      const ga = G(a[0], a[1]), gc = G(c[0], c[1]), h = spec.wallH;
      k.S.quad([a[0], ga - 0.2, a[1]], [c[0], gc - 0.2, c[1]], [c[0], gc + h, c[1]], [a[0], ga + h, a[1]], C.pad);
      k.S.quad([a[0], ga + h, a[1]], [c[0], gc + h, c[1]], [c[0], gc + h + 0.12, c[1]], [a[0], ga + h + 0.12, a[1]], "#e3c33a");
      k.phys.wall([[a[0], a[1]], [c[0], c[1]]], ga - 1, ga + h);
    }
  }
  const chain = closed.map((p) => p);
  const gap = (i: number) => isOut(i);
  fenceFabric(k.FEN, chain, G, 2.4, gap); fenceFrame(k.M, chain, G, 2.4, "#2b2d2c", gap, 3);
  k.phys.wall(chain, -1e3, 1e3, 0.1, gap);
  // foul poles where the foul lines meet the wall
  for (const s of [-1, 1]) {
    let best = F[0], bd = 1e9;
    for (const p of F) { const d = Math.abs(Math.atan2(p[0], p[1]) - s * Math.PI / 4); if (d < bd && p[1] > 10) { bd = d; best = p; } }
    const g0 = G(best[0], best[1]);
    k.M.cyl(best[0], best[1], 0.12, 0.1, g0 - 0.2, g0 + spec.poleH, "#f2d23c", 8);
    k.M.box(best[0] - 0.02, best[0] + 0.02, g0 + 3, g0 + spec.poleH - 0.5, best[1] - 0.6, best[1] + 0.6, "#f2d23c");
  }
  // backstop: tall net on posts, arc behind home
  const pts: [number, number][] = [];
  for (let a = -55; a <= 55; a += 11) { const r = THREE.MathUtils.degToRad(a); pts.push([Math.sin(r) * backR, -Math.cos(r) * backR]); }
  const NH = spec.base > 20 ? 9 : 6;
  fenceFabric(k.FEN, pts, G, NH); fenceFrame(k.M, pts, G, NH, "#3a3d3f", undefined, 4.5);
  k.S.quad([pts[0][0], G(...pts[0]) - 0.2, pts[0][1]], [pts[pts.length - 1][0], G(...pts[pts.length - 1]) - 0.2, pts[pts.length - 1][1]], [pts[pts.length - 1][0], G(...pts[pts.length - 1]) + 0.9, pts[pts.length - 1][1]], [pts[0][0], G(...pts[0]) + 0.9, pts[0][1]], C.pad);
  k.phys.wall(pts, -1e3, 1e3, 0.12);
}

function softball(t: Terrain, V: Venues, q: Q) {
  const f = new Frame(1440, 1301, Math.PI), k = new Kit(f, t, V);
  const fence: [number, number][] = [];
  for (let a = -47; a <= 47; a += 6) { const r = THREE.MathUtils.degToRad(a), R = 65; fence.push([Math.sin(r) * R, Math.cos(r) * R]); }
  fence.push([46, -4], [8, -9], [-8, -9], [-46, -4]);
  const spec: DiamondSpec = { base: 18.29, mound: 13.11, arc: 18.29, allDirt: true, turf: false, fence, poleH: 10, wallH: 1.8 };
  const sheet = diamondSheet(k, spec, q);
  diamondKit(k, spec, 7.6);
  // small stands either side behind home, outside the backstop fence, rising away from the plate
  for (const s of [-1, 1]) { const u = s * 16, v = -11, n = Math.hypot(u, v); k.sub(u, v, Math.atan2(-u / n, v / n), (so, ph, g) => bleacher(so, ph, -4, 4, 0, g(0, 0), 5, 1), "M"); }
  k.done("niemand-robison-softball", sheet, t, q);
}

// ─────────────────────────── Berman Field + Kane track ───────────────────────────
function bermanField(t: Terrain, V: Venues, q: Q) {
  const f = new Frame(848.4, 76.2, 0), k = new Kit(f, t, V), G = k.ground;
  const RI = 36.5, LANE = 1.22, NL = 8, ST = 84.39 / 2, RO = RI + NL * LANE;
  const PL = 107 / 2, PW = 67 / 2;
  const u0 = -RO - 3, u1 = RO + 3, v0 = -ST - RO - 3, v1 = ST + RO + 3;
  const P = new Paint(u0, u1, v0, v1, 768, Math.round((768 * (v1 - v0)) / (u1 - u0))), g = P.g;
  const oval = (r: number) => { g.beginPath(); g.arc(P.X(0), P.Y(-ST), r * P.k, Math.PI, 0); g.lineTo(P.X(r), P.Y(ST)); g.arc(P.X(0), P.Y(ST), r * P.k, 0, Math.PI); g.closePath(); };
  oval(RO + 1.5); g.fillStyle = "#8a8378"; g.fill(); // concrete kerb / apron
  oval(RO); g.fillStyle = C.track; g.fill();
  // straightaway extension on the west (sprint lanes run past the curve)
  P.rect(-RO, -ST - 18, -RI, ST + 12, C.track);
  g.strokeStyle = C.white; g.lineWidth = Math.max(1, 0.05 * P.k);
  for (let l = 1; l < NL; l++) { oval(RI + l * LANE); g.stroke(); }
  oval(RI); g.fillStyle = C.grass; g.fill();
  g.save(); oval(RI); g.clip();
  for (let s = -12; s < 12; s++) if (s % 2) P.rect(-RI, s * 6, RI, s * 6 + 6, C.grass2);
  g.restore();
  // finish line + stagger marks
  P.line([-RO, ST], [-RI, ST], 0.1, C.white);
  for (let l = 0; l < NL; l++) P.line([RI + l * LANE, -ST + l * 0.9], [RI + (l + 1) * LANE, -ST + l * 0.9], 0.08, C.white);
  // soccer pitch
  const L = (a: [number, number], b: [number, number]) => P.line(a, b, 0.12, C.white);
  g.strokeStyle = C.white; g.lineWidth = Math.max(1, 0.12 * P.k);
  g.strokeRect(P.X(-PW), P.Y(-PL), 2 * PW * P.k, 2 * PL * P.k);
  L([-PW, 0], [PW, 0]); P.circle(0, 0, 9.15, undefined, C.white, 0.12); P.circle(0, 0, 0.2, C.white);
  for (const s of [-1, 1]) {
    g.strokeRect(P.X(-20.16), P.Y(s < 0 ? -PL : PL - 16.5), 40.32 * P.k, 16.5 * P.k);
    g.strokeRect(P.X(-9.16), P.Y(s < 0 ? -PL : PL - 5.5), 18.32 * P.k, 5.5 * P.k);
    P.circle(0, s * (PL - 11), 0.2, C.white);
    g.beginPath(); const a = Math.acos(5.5 / 9.15); g.arc(P.X(0), P.Y(s * (PL - 11)), 9.15 * P.k, s < 0 ? Math.PI / 2 - a : -Math.PI / 2 - a, s < 0 ? Math.PI / 2 + a : -Math.PI / 2 + a); g.stroke();
  }
  P.grain(8, 5);
  const tex = P.texture(8), mat = sheetMaterial(tex, true);
  const sheet = new THREE.Mesh(groundSheet(G, u0, u1, v0, v1, q === "high" ? 2.5 : 3.5, 0.05), mat); sheet.receiveShadow = true;
  // goals (7.32 × 2.44) with nets, corner flags
  for (const s of [-1, 1]) {
    const v = s * PL, y = G(0, v);
    for (const x of [-3.66, 3.66]) { k.M.cyl(x, v, 0.06, 0.06, y, y + 2.44, C.white, 8); k.phys.post(x, v, 0.12, y - 1, y + 2.44); }
    k.M.tube([-3.66, y + 2.44, v], [3.66, y + 2.44, v], 0.06, C.white, 8);
    const back = v + s * 2;
    k.FEN.quad([-3.66, y + 2.44, v], [3.66, y + 2.44, v], [3.66, y, back], [-3.66, y, back], "#ffffff", [0, 0, 29, 0, 29, 12, 0, 12]);
    for (const x of [-3.66, 3.66]) k.FEN.tri([x, y, v], [x, y + 2.44, v], [x, y, back], "#ffffff", [0, 0, 0, 10, 8, 0]);
    for (const x of [-PW, PW]) { k.M.cyl(x, v, 0.02, 0.02, y, y + 1.5, "#dddddd", 4); k.M.quad([x, y + 1.5, v], [x, y + 1.15, v], [x + 0.4 * Math.sign(-x), y + 1.15, v], [x + 0.4 * Math.sign(-x), y + 1.5, v], "#d4b52a"); }
  }
  // low rail fence around the oval
  const ring: [number, number][] = [];
  for (let a = 0; a <= 32; a++) { const t2 = Math.PI + (a / 32) * Math.PI; ring.push([Math.cos(t2) * (RO + 2), -ST + Math.sin(t2) * (RO + 2)]); }
  for (let a = 0; a <= 32; a++) { const t2 = (a / 32) * Math.PI; ring.push([Math.cos(t2) * (RO + 2), ST + Math.sin(t2) * (RO + 2)]); }
  ring.push(ring[0]);
  const rgap = (i: number) => i === 16 || i === 49 || i === 33; // gates at the ends and the east straight
  fenceFabric(k.FEN, ring, G, 1.2, rgap); fenceFrame(k.M, ring, G, 1.2, "#2b2d2c", rgap, 3);
  k.phys.wall(ring, -1e3, 1e3, 0.1, rgap);
  // west grandstand (aluminium, x 790–800 on the aerial) rising west, with a small press box
  k.sub(-RO - 3.5, 8, Math.PI / 2, (s, ph, gr) => {
    bleacher(s, ph, -44, 44, 0, gr(0, 0), 10, 1);
    const y = gr(0, 0) + 0.4 + 9 * 0.32;
    s.box(-6, 6, y + 0.5, y + 3.3, 7.6, 10.2, "#d9d4c8"); s.box(-6.3, 6.3, y + 3.3, y + 3.55, 7.3, 10.5, "#5d6266");
    s.box(-5.5, 5.5, y + 1.4, y + 2.8, 7.55, 7.6, "#283038");
  }, "M");
  // floodlights
  for (const [u, v] of [[52, -42], [52, 42], [-63, -48], [-63, 52]] as const) { const y = G(u, v); lightTower(k.M, k.L, u, v, y, 24, 0, v * 0.3, 2, 4); k.phys.post(u, v, 0.6, y - 1, y + 24); }
  k.done("berman-field", sheet, t, q);
}

// ─────────────────────────── tennis ───────────────────────────
function tennis(t: Terrain, V: Venues, q: Q, f: Frame, hu: number, hv: number, courts: number[], court: string, surround: string, name: string) {
  const k = new Kit(f, t, V), G = k.ground;
  const P = new Paint(-hu, hu, -hv, hv, 1024, Math.round((1024 * hv) / hu)), g = P.g;
  P.rect(-hu, -hv, hu, hv, surround);
  const DW = 10.97 / 2, SW = 8.23 / 2, LL = 23.77 / 2, SV = 6.4;
  for (const cu of courts) {
    P.rect(cu - DW - 1.2, -LL - 2.5, cu + DW + 1.2, LL + 2.5, court);
    g.strokeStyle = C.white; g.lineWidth = Math.max(1, 0.05 * P.k);
    g.strokeRect(P.X(cu - DW), P.Y(-LL), 2 * DW * P.k, 2 * LL * P.k);
    P.line([cu - SW, -LL], [cu - SW, LL], 0.05, C.white); P.line([cu + SW, -LL], [cu + SW, LL], 0.05, C.white);
    P.line([cu - SW, -SV], [cu + SW, -SV], 0.05, C.white); P.line([cu - SW, SV], [cu + SW, SV], 0.05, C.white);
    P.line([cu, -SV], [cu, SV], 0.05, C.white);
    for (const s of [-1, 1]) P.line([cu, s * LL], [cu, s * (LL - 0.15)], 0.05, C.white);
    // net + posts
    const y = G(cu, 0);
    for (const s of [-1, 1]) { k.M.cyl(cu + s * (DW + 0.91), 0, 0.04, 0.04, y, y + 1.07, "#2b2d2c", 6); k.phys.post(cu + s * (DW + 0.91), 0, 0.08, y - 1, y + 1.07); }
    k.FEN.quad([cu - DW - 0.91, y + 0.05, 0], [cu + DW + 0.91, y + 0.05, 0], [cu + DW + 0.91, y + 1.07, 0], [cu - DW - 0.91, y + 0.914, 0], "#ffffff", [0, 0, 48, 0, 48, 4, 0, 4]);
    k.M.quad([cu - DW - 0.91, y + 0.92, 0], [cu + DW + 0.91, y + 0.92, 0], [cu + DW + 0.91, y + 1.0, 0], [cu - DW - 0.91, y + 1.0, 0], "#f4f4f0");
  }
  P.grain(6, 2);
  const tex = P.texture(8), mat = sheetMaterial(tex);
  const sheet = new THREE.Mesh(groundSheet(G, -hu, hu, -hv, hv, q === "high" ? 2 : 3, 0.05), mat); sheet.receiveShadow = true;
  // 3 m fence round the pad, gates mid-ends
  const r: [number, number][] = [[-hu, -hv], [-2, -hv], [2, -hv], [hu, -hv], [hu, hv], [2, hv], [-2, hv], [-hu, hv], [-hu, -hv]];
  const gate = (i: number) => i === 1 || i === 5;
  fenceFabric(k.FEN, r, G, 3, gate); fenceFrame(k.M, r, G, 3, "#2b2d2c", gate, 3);
  k.phys.wall(r, -1e3, 1e3, 0.1, gate);
  k.done(name, sheet, t, q);
}
