import * as THREE from "three";
import { Frame, Phys, Soup, Paint, MAT, chainlinkMaterial, fenceFabric, fenceFrame, groundSheet, sheetMaterial, lightTower, type Ground } from "./kit";

/**
 * SCHOELLKOPF FIELD (Cornell football, sprint football, lacrosse; Commencement), modelled from the NYS 2023
 * orthophoto (0.4 m), the CU Facilities footprint of the Crescent (2603B) and its LiDAR shell, and photos.
 *
 * Facts this model follows (docs/VENUES.md is not needed — everything is here):
 * - The field runs N–S, rotated 1.19° (north end a little east): end lines (416.4, 275.5)–(465.2, 276.5) and
 *   (414.1, 385.2)–(463.1, 386.1), read off the painted-line survey (ground/lines.json). FieldTurf (since 2008;
 *   replaced 2016). No running track (none on the aerial).
 * - The Crescent (1924) is on the EAST side, built into Kite Hill: a straight lower bowl (31 rows) along the whole
 *   east sideline, a level cross-aisle at the height of the Kite Hill lot, then the upper "crescent" whose rows stay
 *   straight but are cut off by a 92 m-radius arc centred near midfield; behind it a cream concrete arcade (arched
 *   openings at lot level, square windows above) under a narrow red Spanish-tile roof, flagpoles on the rim.
 *   Vomitories (seen on the aerial at the aisle feet) run from the cross-aisle under the upper rows to the lot.
 * - The 1947 west steel stands were demolished in March 2016; the west side is a grass bank below the Hoy Road
 *   garage, on whose deck the 1986 press-box tower stands (fac 2629, left to the LiDAR shell).
 * - Schoellkopf Memorial Hall (2602B) closes the NORTH end (LiDAR shell, kept); the entry plaza lies between it and
 *   the north end zone.
 * End zones carry generic "BIG RED" lettering only (no logos, no wordmarks).
 */

const YD = 0.9144;
/** Field frame: centre and rotation (rad) in game coords. */
export const SCHOELLKOPF = { cx: 439.7, cz: 330.79, rot: 0.020711 };

// Crescent section (local u across, from field centre; v along, + south)
const U0 = 38.8;            // front wall of the lower bowl
const D = 0.8, R = 0.35;    // tread depth, riser
const FRONT = 1.25;         // first tread above the field
const NLOW = 31;            // lower rows
const UA0 = U0 + NLOW * D, UA1 = UA0 + 2.2; // cross-aisle
const VN = -93, VS = 94;    // lower bowl ends
const CU = -5.65, CV = -0.66; // arc centre (fit to the 2603B footprint)
const RW = 92, RB = 90.8, RO = 102; // arcade inner wall, bench end, arcade outer face
const TE = UA1 + 11 * D;    // vomitory trench end (11 upper rows)
const VOM_HW = 1.2, AISLE_HW = 0.65, TUN_H = 2.7;
const AISLES = Array.from({ length: 14 }, (_, k) => -78.9 + 12.3 * k);
const BAY = 6.4;            // arcade bay (m along the outer arc)

const C = {
  tread: "#bab3a3", riser: "#a39c8d", wall: "#d2c9b4", aisle: "#b0a998", dark: "#2b2926", roof: "#9c4b33",
  roofDk: "#7f3a28", rail: "#55595c", steel: "#8a8f93", alu: "#c4c8cb", yellow: "#f0cf35", brick: "#8a4b3b", stone: "#b9b3a6",
};

export interface SchoellkopfModel {
  near: THREE.Group; far: THREE.Group; field: THREE.Mesh; phys: Phys | null;
  /** Materials and textures owned by this model (dispose when done; shared MAT/kit materials are not included). */
  owned: { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; texs: THREE.Texture[] };
  tris: number;
}

/**
 * Build the venue in its local frame (u → x, v → z). `ground` gives world heights at local points (terrain, or flat
 * 0 for the activity scene); `fy` is the field level. With `collide` the walkable surfaces / solids are recorded.
 */
export function buildSchoellkopf(ground: Ground, fy: number, f: Frame, collide = true, quality: "high" | "low" = "low"): SchoellkopfModel {
  const phys = collide ? new Phys(f) : null;
  const S = new Soup(), M = new Soup(), L = new Soup(), FAC = new Soup(true), FEN = new Soup(true);
  const owned: SchoellkopfModel["owned"] = { geos: [], mats: [], texs: [] };
  const top = (i: number) => fy + FRONT + i * R;          // lower row i tread
  const AY = top(NLOW - 1) + R;                            // cross-aisle level (≈ the Kite Hill lot)
  const utop = (j: number) => AY + (j + 1) * R;           // upper row j tread
  const TT = AY + TUN_H;                                   // tunnel soffit
  const EV = fy + 25.0;                                    // arcade eave
  const halfAt = (r: number, u: number) => { const d = u - CU; return d < r ? Math.sqrt(r * r - d * d) : 0; };
  const vomV = AISLES.filter((a) => Math.abs(a - CV) + VOM_HW + 0.5 < halfAt(RW, TE));
  const inVom = (v0: number, v1: number) => vomV.find((a) => v1 > a - VOM_HW && v0 < a + VOM_HW);

  // ── lower bowl ──
  for (let i = 0; i < NLOW; i++) {
    const ua = U0 + i * D, ub = ua + D, y = top(i);
    S.quad([ua, y, VN], [ua, y, VS], [ub, y, VS], [ub, y, VN], C.tread);
    S.quad([ua, i ? top(i - 1) : fy - 0.2, VS], [ua, y, VS], [ua, y, VN], [ua, i ? top(i - 1) : fy - 0.2, VN], i ? C.riser : C.wall);
    // end walls (stepped), facing out along ∓v
    S.quad([ua, fy - 0.5, VN], [ua, y, VN], [ub, y, VN], [ub, fy - 0.5, VN], C.wall);
    S.quad([ub, fy - 0.5, VS], [ub, y, VS], [ua, y, VS], [ua, fy - 0.5, VS], C.wall);
    phys?.step(ua, ub, VN, VS, y, fy - 1);
  }
  // cross-aisle (level walk at lot height), its end ramps down to grade, and the parapet where nothing stands behind
  S.quad([UA0, AY, VN], [UA0, AY, VS], [UA1, AY, VS], [UA1, AY, VN], C.aisle);
  S.quad([UA0, top(NLOW - 1), VS], [UA0, AY, VS], [UA0, AY, VN], [UA0, top(NLOW - 1), VN], C.riser);
  phys?.step(UA0, UA1, VN, VS, AY, fy - 1, 0);
  for (const [vEnd, dir] of [[VN, -1], [VS, 1]] as const) {
    S.quad([UA0, fy - 0.5, vEnd], [UA0, AY, vEnd], [UA1, AY, vEnd], [UA1, fy - 0.5, vEnd], C.wall);
    const g = ground((UA0 + UA1) / 2, vEnd + dir * 6);
    if (AY - g > 0.3) {
      const len = Math.min(16, Math.max(3, (AY - g) * 3.2)), v2 = vEnd + dir * len, g2 = ground((UA0 + UA1) / 2, v2);
      S.quad([UA0, AY, vEnd], [UA1, AY, vEnd], [UA1, g2 + 0.05, v2], [UA0, g2 + 0.05, v2], C.aisle);
      S.quad([UA1, g2 - 1, v2], [UA1, g2 + 0.05, v2], [UA1, AY, vEnd], [UA1, fy - 0.5, vEnd], C.wall);
      S.quad([UA0, fy - 0.5, vEnd], [UA0, AY, vEnd], [UA0, g2 + 0.05, v2], [UA0, g2 - 1, v2], C.wall);
      if (phys) phys.ramp(UA0, UA1, Math.min(vEnd, v2), Math.max(vEnd, v2), dir > 0 ? AY : g2 + 0.05, dir > 0 ? g2 + 0.05 : AY, fy - 1);
    }
  }
  const PAR = 71.5; // beyond |v| > PAR nothing stands behind the aisle: parapet
  for (const [a, b] of [[VN, -PAR], [PAR, VS]]) {
    S.box(UA1, UA1 + 0.35, fy - 0.5, AY + 1.05, a, b, C.wall);
    phys?.box(UA1, UA1 + 0.35, a, b, fy - 1, AY + 1.05);
  }

  // ── upper crescent ──
  const upperRows: { ua: number; ub: number; y: number; hl: number }[] = [];
  for (let j = 0; ; j++) {
    const ua = UA1 + j * D, ub = ua + D, hl = halfAt(RW, ua); // reaches the arcade wall at its front edge (the back corner tucks into the wall)
    if (hl < 2) break;
    upperRows.push({ ua, ub, y: utop(j), hl });
  }
  upperRows.forEach(({ ua, ub, y, hl }, j) => {
    const v0 = CV - hl, v1 = CV + hl, prev = j ? upperRows[j - 1].y : AY;
    const trench = ub <= TE + 1e-6;
    // split along v at vomitory bands
    const cuts: [number, number, "row" | "trench" | "tunnel"][] = [];
    let cur = v0;
    for (const a of vomV) {
      const b0 = a - VOM_HW, b1 = a + VOM_HW; if (b1 < v0 || b0 > v1) continue;
      cuts.push([cur, b0, "row"]); cuts.push([b0, b1, trench ? "trench" : "tunnel"]); cur = b1;
    }
    cuts.push([cur, v1, "row"]);
    for (const [a, b, kind] of cuts) {
      if (b - a < 0.05) continue;
      if (kind === "trench") {
        // trench floor at aisle level; side walls stepping with the rows; rail on top
        S.quad([ua, AY, a], [ua, AY, b], [ub, AY, b], [ub, AY, a], C.aisle);
        S.quad([ua, AY, a], [ub, AY, a], [ub, y, a], [ua, y, a], C.wall);
        S.quad([ub, AY, b], [ua, AY, b], [ua, y, b], [ub, y, b], C.wall);
        phys?.step(ua, ub, a, b, AY, fy - 1, 0);
        continue;
      }
      S.quad([ua, y, a], [ua, y, b], [ub, y, b], [ub, y, a], C.tread);
      const lo = kind === "tunnel" && ua <= TE + 1e-6 ? TT : prev;
      S.quad([ua, lo, b], [ua, y, b], [ua, y, a], [ua, lo, a], C.riser);
      phys?.step(ua, ub, a, b, y, kind === "tunnel" ? TT + 0.15 : fy - 1);
    }
  });
  // vomitories: trench rails, tunnel (walls, soffit) to the lot, exit ramp
  for (const a of vomV) {
    for (const s of [-1, 1]) {
      const v = a + s * VOM_HW;
      const pts: number[][] = [[UA1, AY + 1.0, v], [TE, utop(10) + 1.0, v]];
      M.tube(pts[0], pts[1], 0.03, C.rail, 4);
      M.cyl(UA1 + 0.1, v, 0.025, 0.025, AY, AY + 1.0, C.rail, 4); M.cyl(TE - 0.1, v, 0.025, 0.025, utop(10), utop(10) + 1, C.rail, 4);
    }
    const uOut = CU + Math.sqrt(RO * RO - (Math.abs(a - CV) + VOM_HW) ** 2);
    const b0 = a - VOM_HW, b1 = a + VOM_HW;
    S.quad([TE, AY, b0], [uOut, AY, b0], [uOut, TT, b0], [TE, TT, b0], C.dark); // −v wall (faces +v)
    S.quad([uOut, AY, b1], [TE, AY, b1], [TE, TT, b1], [uOut, TT, b1], C.dark);
    S.quad([TE, TT, b0], [uOut, TT, b0], [uOut, TT, b1], [TE, TT, b1], "#232120"); // soffit (seen from below)
    S.quad([TE, AY + 0.01, b0], [TE, AY + 0.01, b1], [uOut, AY + 0.01, b1], [uOut, AY + 0.01, b0], "#5a5650");
    if (phys) {
      phys.step(TE - 0.05, uOut + 0.6, b0, b1, AY, fy - 1, 0);
      const g = ground(uOut + 3, a);
      if (Math.abs(g - AY) > 0.25) phys.ramp(uOut + 0.5, uOut + 3.5, b0, b1, AY, g + 0.02, fy - 1, true);
    }
  }

  // ── the arcade: concrete band around the arc under a red tile roof ──
  const phiMax = Math.acos((UA1 - CU) / RO) - 0.004, phiIn = Math.acos((UA1 - CU) / RW);
  const breaks = new Set<number>();
  const nSeg = Math.ceil((2 * phiMax * RO) / BAY);
  for (let k = 0; k <= nSeg; k++) breaks.add(-phiMax + (2 * phiMax * k) / nSeg);
  const tunPhi = vomV.map((a) => [Math.asin((a - CV - VOM_HW) / RO), Math.asin((a - CV + VOM_HW) / RO)] as [number, number]);
  for (const [p0, p1] of tunPhi) { breaks.add(p0); breaks.add(p1); }
  const phis = [...breaks].sort((p, q) => p - q);
  const outer = (p: number, r = RO) => [CU + r * Math.cos(p), CV + r * Math.sin(p)];
  const inner = (p: number) => (Math.abs(p) <= phiIn ? outer(p, RW) : [UA1, CV + RO * Math.sin(p)]);
  const arcLen = (p: number) => (p + phiMax) * RO;
  const ridge = EV + 2.4;
  for (let k = 0; k + 1 < phis.length; k++) {
    const pa = phis[k], pb = phis[k + 1], pm = (pa + pb) / 2;
    const isTun = tunPhi.some(([p0, p1]) => pm > p0 && pm < p1);
    const Oa = outer(pa), Ob = outer(pb), Ia = inner(pa), Ib = inner(pb);
    const ga = ground(Oa[0] + 0.5 * Math.cos(pa), Oa[1] + 0.5 * Math.sin(pa)) - 0.6, gb = ground(Ob[0] + 0.5 * Math.cos(pb), Ob[1] + 0.5 * Math.sin(pb)) - 0.6;
    const FH = 14, ua = arcLen(pa) / BAY, ub = arcLen(pb) / BAY;
    // outer face (photo: arches at lot level, square windows above, cornice) — textured
    const yb0 = isTun ? TT : ga, yb1 = isTun ? TT : gb;
    FAC.quad([Oa[0], yb0, Oa[1]], [Ob[0], yb1, Ob[1]], [Ob[0], EV, Ob[1]], [Oa[0], EV, Oa[1]], "#ffffff", [ua, 1 - (EV - yb0) / FH, ub, 1 - (EV - yb1) / FH, ub, 1, ua, 1]);
    // inner face toward the field (open loggia above the top rows)
    const tunIn = vomV.some((a) => Math.max(Ia[1], Ib[1]) > a - VOM_HW && Math.min(Ia[1], Ib[1]) < a + VOM_HW), yi = tunIn ? TT : AY - 1;
    FAC.quad([Ib[0], yi, Ib[1]], [Ia[0], yi, Ia[1]], [Ia[0], EV, Ia[1]], [Ib[0], EV, Ib[1]], "#ffffff", [ub, 1 - (EV - yi) / FH, ua, 1 - (EV - yi) / FH, ua, 1, ub, 1]);
    // cornice + roof: eaves overhang 0.7 m, ridge midway
    const oA = outer(pa, RO + 0.7), oB = outer(pb, RO + 0.7), rA = outer(pa, (RO + Math.max(RW, Math.hypot(Ia[0] - CU, Ia[1] - CV))) / 2), rB = outer(pb, (RO + Math.max(RW, Math.hypot(Ib[0] - CU, Ib[1] - CV))) / 2);
    const iA = [Ia[0] - 0.6 * Math.cos(pa), Ia[1] - 0.6 * Math.sin(pa)], iB = [Ib[0] - 0.6 * Math.cos(pb), Ib[1] - 0.6 * Math.sin(pb)];
    S.quad([oA[0], EV, oA[1]], [rA[0], ridge, rA[1]], [rB[0], ridge, rB[1]], [oB[0], EV, oB[1]], C.roof);
    S.quad([iB[0], EV, iB[1]], [rB[0], ridge, rB[1]], [rA[0], ridge, rA[1]], [iA[0], EV, iA[1]], C.roof);
    S.quad([Oa[0], EV - 0.6, Oa[1]], [Ob[0], EV - 0.6, Ob[1]], [oB[0], EV, oB[1]], [oA[0], EV, oA[1]], C.roofDk); // soffit / cornice
    if (isTun) { // lintel over the vomitory mouth
      S.quad([Oa[0], TT, Oa[1]], [Ia[0], TT, Ia[1]], [Ib[0], TT, Ib[1]], [Ob[0], TT, Ob[1]], "#232120");
    }
  }
  // arcade solids: short radial boxes every 0.5 m of arc, clipped 0.3 m clear of each vomitory's straight walls
  if (phys) {
    const n = Math.ceil((2 * phiMax * 97) / 0.5);
    for (let k = 0; k < n; k++) {
      const p = -phiMax + (2 * phiMax * (k + 0.5)) / n, sp = Math.sin(p);
      const r0 = Math.abs(p) <= phiIn ? RW : (UA1 - CU) / Math.cos(p);
      let spans: [number, number][] = [[r0, RO]];
      for (const a of vomV) {
        if (Math.abs(sp) < 1e-4) { if (Math.abs(CV - a) < VOM_HW + 0.3) spans = []; continue; }
        const ra = (a - VOM_HW - 0.3 - CV) / sp, rb = (a + VOM_HW + 0.3 - CV) / sp, lo = Math.min(ra, rb), hi = Math.max(ra, rb);
        spans = spans.flatMap(([x, y]) => [[x, Math.min(y, lo)], [Math.max(x, hi), y]] as [number, number][]).filter(([x, y]) => y - x > 0.15);
      }
      for (const [x, y] of spans) {
        const rm = (x + y) / 2;
        phys.obox(CU + rm * Math.cos(p), CV + rm * sp, (y - x) / 2, 0.32, p, fy - 2, EV + 3);
      }
      // over the vomitories the arcade is solid from just above the tunnel soffit (no pit beside the top rows)
      let at = r0;
      for (const [x, y] of [...spans, [RO, RO] as [number, number]]) {
        if (x - at > 0.15) { const rm = (at + x) / 2; phys.obox(CU + rm * Math.cos(p), CV + rm * sp, (x - at) / 2, 0.32, p, TT + 0.15, EV + 3); }
        at = Math.max(at, y);
      }
    }
  }
  // flagpoles on the rim (the photo shows a row of them along the parapet)
  for (let k = -3; k <= 3; k++) {
    const p = (k / 3.6) * phiIn, [u, v] = outer(p, RO - 0.3);
    M.cyl(u, v, 0.06, 0.035, EV, EV + 7.5, C.steel, 6);
    if (k % 2 === 0) M.quad([u, EV + 7.4, v], [u, EV + 6.0, v], [u - 1.9 * Math.sin(p), EV + 6.0, v + 1.9 * Math.cos(p)], [u - 1.9 * Math.sin(p), EV + 7.4, v + 1.9 * Math.cos(p)], k === 0 ? "#b31b1b" : "#e9e6df");
  }

  // ── aisle steps, front stairs, railings, benches ──
  const halfStep = (ua: number, ub: number, y: number, a: number) => S.box((ua + ub) / 2, ub, y, y + R / 2, a - AISLE_HW, a + AISLE_HW, C.aisle);
  for (const a of AISLES) {
    for (let i = 0; i < NLOW; i++) halfStep(U0 + i * D, U0 + (i + 1) * D, top(i), a);
    for (const r of upperRows) if (Math.abs(a - CV) + AISLE_HW < r.hl && !(vomV.includes(a) && r.ub <= TE + 1e-6)) halfStep(r.ua, r.ub, r.y, a);
    // stair from the field up the front wall
    for (let s = 0; s < 3; s++) {
      const u1 = U0 - s * 0.42, y = fy + FRONT - (s + 1) * (FRONT / 3);
      if (s < 2) S.box(u1 - 0.42, u1, fy - 0.2, y, a - AISLE_HW, a + AISLE_HW, C.aisle);
      if (s < 2) phys?.step(u1 - 0.42, u1, a - AISLE_HW, a + AISLE_HW, y, fy - 1);
    }
    // centre handrail up the lower bowl
    M.tube([U0 + 0.2, top(0) + 0.9, a], [UA0 - 0.2, top(NLOW - 1) + 0.9, a], 0.025, C.rail, 4);
  }
  // front-wall railing (gaps at the stairs)
  {
    let v = VN + 0.3; const segs: [number, number][] = [];
    for (const a of AISLES) { segs.push([v, a - AISLE_HW - 0.1]); v = a + AISLE_HW + 0.1; }
    segs.push([v, VS - 0.3]);
    for (const [a, b] of segs) {
      M.tube([U0 + 0.1, top(0) + 1.0, a], [U0 + 0.1, top(0) + 1.0, b], 0.03, C.rail, 4);
      for (let k = 0, n = Math.max(1, Math.round((b - a) / 2.4)); k <= n; k++) M.cyl(U0 + 0.1, a + ((b - a) * k) / n, 0.022, 0.022, top(0), top(0) + 1.0, C.rail, 4);
    }
  }
  // benches: aluminium planks on every row between aisles (instanced: one draw)
  const benches: [number, number, number, number][] = []; // u, y, v0, v1
  const addBench = (u: number, y: number, v0: number, v1: number) => { if (v1 - v0 > 0.6) benches.push([u, y, v0, v1]); };
  const sectionsBetween = (v0: number, v1: number, gaps: number[], hw: (a: number) => number) => {
    const out: [number, number][] = []; let cur = v0;
    for (const a of gaps) { if (a < v0 || a > v1) continue; out.push([cur, a - hw(a)]); cur = a + hw(a); }
    out.push([cur, v1]); return out;
  };
  for (let i = 0; i < NLOW; i++) for (const [a, b] of sectionsBetween(VN + 0.4, VS - 0.4, AISLES, () => AISLE_HW + 0.05)) addBench(U0 + i * D + 0.42, top(i) + 0.42, a, b);
  for (const r of upperRows) {
    const hb = halfAt(RB, r.ub); if (hb < 1) continue;
    const hw = (a: number) => (vomV.includes(a) ? VOM_HW + 0.1 : AISLE_HW + 0.05);
    for (const [a, b] of sectionsBetween(CV - hb, CV + hb, AISLES, hw)) addBench(r.ua + 0.42, r.y + 0.42, a, b);
  }
  const benchGeo = new THREE.BoxGeometry(0.32, 0.05, 1).toNonIndexed();
  const skirt = new THREE.BoxGeometry(0.03, 0.14, 1).translate(-0.15, -0.09, 0).toNonIndexed();
  const bg = mergeTwo(benchGeo, skirt);
  const benchMat = new THREE.MeshStandardMaterial({ color: C.alu, roughness: 0.38, metalness: 0.7 });
  const bench = new THREE.InstancedMesh(bg, benchMat, benches.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  benches.forEach(([u, y, a, b], k) => { ps.set(u, y, (a + b) / 2); sc.set(1, 1, b - a); bench.setMatrixAt(k, m4.compose(ps, q, sc)); });
  bench.castShadow = quality === "high"; bench.receiveShadow = true; bench.name = "crescent-benches";
  bench.computeBoundingSphere();
  owned.geos.push(bg); owned.mats.push(benchMat);

  // walk from the stand front to the turf edge (concrete apron at field level)
  S.box(37.0, U0, fy - 0.3, fy + 0.04, VN, VS, "#9d988d");

  // ── field furniture ──
  // goalposts (NCAA: crossbar 10 ft, uprights 18′6″ apart, 30 ft above the bar; gooseneck 6 ft behind the end line)
  const EL = 60 * YD;
  for (const s of [-1, 1]) {
    const vb = s * (EL + 1.83), ve = s * EL, h = 3.05, hw = 5.64 / 2;
    M.cyl(0, vb, 0.11, 0.11, fy, fy + h, C.yellow, 10);
    M.cyl(0, vb, 0.3, 0.3, fy, fy + 1.9, "#7a1f1f", 10); // base pad
    M.tube([0, fy + h, vb], [0, fy + h, ve], 0.1, C.yellow, 8);
    M.tube([-hw, fy + h, ve], [hw, fy + h, ve], 0.08, C.yellow, 8);
    for (const x of [-hw, hw]) { M.cyl(x, ve, 0.06, 0.06, fy + h, fy + h + 9.14, C.yellow, 8); M.obox(x, fy + h + 9.4, ve, 0.05, 0.9, 0.12, 0, "#c0392b"); }
    phys?.post(0, vb, 0.35, fy - 0.5, fy + h);
  }
  // team benches: both sidelines between the 35s
  for (const s of [-1, 1]) {
    const u = s * 30.2;
    for (const v0 of [-15, -4.5, 6]) {
      M.box(u - 0.2, u + 0.2, fy + 0.42, fy + 0.47, v0, v0 + 9, C.alu);
      M.box(u + s * 0.25 - 0.04, u + s * 0.25 + 0.04, fy + 0.47, fy + 0.95, v0, v0 + 9, C.alu);
      for (let k = 0; k <= 3; k++) M.box(u - 0.15, u + 0.15, fy, fy + 0.42, v0 + k * 3 - 0.04, v0 + k * 3 + 0.04, "#7b8085");
      phys?.box(u - 0.25, u + 0.3, v0, v0 + 9, fy - 0.3, fy + 0.95);
    }
  }
  // light towers: two on the Kite Hill lot behind the arcade, two on the west bank (aimed at midfield)
  for (const [u, v, h] of [[108, -48, 30], [108, 46, 30], [-38.5, -42, 36], [-38.5, 40, 36]] as const) {
    const g = ground(u, v);
    lightTower(M, L, u, v, g, h, 0, v * 0.25, 3, 5);
    phys?.post(u, v, 0.7, g - 1, g + h);
  }
  // scoreboard / video board beyond the south end zone, facing the field
  const SB = { v: 74, w: 15, g: ground(0, 74) };
  for (const x of [-5.5, 5.5]) { M.box(x - 0.35, x + 0.35, SB.g - 0.3, SB.g + 8.2, SB.v - 0.35, SB.v + 0.35, "#5a5f63"); phys?.post(x, SB.v, 0.5, SB.g - 1, SB.g + 8); }
  M.box(-SB.w / 2 - 0.3, SB.w / 2 + 0.3, SB.g + 5.0, SB.g + 15.6, SB.v - 0.1, SB.v + 0.8, "#26292c");
  const sbTex = scoreboardTexture(); owned.texs.push(sbTex);
  const sbMat = new THREE.MeshStandardMaterial({ map: sbTex, emissiveMap: sbTex, emissive: "#ffffff", emissiveIntensity: 0.85, roughness: 0.5 });
  owned.mats.push(sbMat);
  const sbGeo = new THREE.PlaneGeometry(SB.w, 10.2).rotateY(Math.PI).translate(0, SB.g + 10.3, SB.v - 0.12);
  const scoreboard = new THREE.Mesh(sbGeo, sbMat); scoreboard.name = "scoreboard";
  // fence: west bank (chain link) and the two ends, gates at the north plaza and the south apron
  const fen: [number, number][] = [[UA0 - 25.6, -69.5], [10, -71.2], [-10, -71.2], [-28, -69.5], [-32.6, -62], [-32.6, 62], [-28, 69.5], [-4.5, 71.2], [4.5, 71.2], [26, 69.5], [36.6, 69.5]];
  const gate = (i: number) => i === 1 || i === 7;
  fenceFabric(FEN, fen, ground, 1.5, gate); fenceFrame(M, fen, ground, 1.5, "#2b2d2c", gate);
  phys?.wall(fen, fy - 1, fy + 1.5, 0.1, gate);
  // north gate piers (brick with stone caps) and open iron leaves
  for (const u of [-10, 10]) {
    const g = ground(u, -71.2);
    S.box(u - 0.45, u + 0.45, g - 0.2, g + 2.6, -71.65, -70.75, C.brick); S.box(u - 0.55, u + 0.55, g + 2.6, g + 2.85, -71.75, -70.65, C.stone);
    phys?.box(u - 0.45, u + 0.45, -71.65, -70.75, g - 1, g + 2.85);
    M.box(u - Math.sign(u) * 0.5 - 0.02, u - Math.sign(u) * 0.5 + 0.02, g + 0.1, g + 2.2, -71.2 - 4.2, -71.2, "#1d1f20");
  }

  // ── field: FieldTurf with 5-yd manufactured stripes, lines, numbers, hashes, "BIG RED" end zones ──
  const F = { u0: -31.8, u1: 37.0, v0: -70.4, v1: 70.4 };
  const tex = fieldTexture(F); owned.texs.push(tex);
  const fieldMat = sheetMaterial(tex, true); owned.mats.push(fieldMat);
  const fg = groundSheet(ground, F.u0, F.u1, F.v0, F.v1, quality === "high" ? 1.5 : 2.2, 0.06);
  const field = new THREE.Mesh(fg, fieldMat); field.receiveShadow = true; field.name = "schoellkopf-turf";

  // ── assemble ──
  const fenMat = chainlinkMaterial(); owned.mats.push(fenMat);
  const facTex = arcadeTexture(); owned.texs.push(facTex);
  const facMat = new THREE.MeshStandardMaterial({ map: facTex, roughness: 0.88, side: THREE.DoubleSide }); owned.mats.push(facMat);
  const near = new THREE.Group(); near.name = "schoellkopf-near";
  const meshes = [S.mesh(MAT.struct), M.mesh(MAT.metal), FAC.mesh(facMat), FEN.mesh(fenMat, false), L.mesh(MAT.lamp, false), bench, scoreboard];
  meshes[0].name = "crescent"; meshes[1].name = "steel"; meshes[2].name = "arcade"; meshes[3].name = "fences"; meshes[4].name = "floodlights";
  for (const m of meshes) { near.add(m); if (m.geometry !== bg && m.geometry !== sbGeo) owned.geos.push(m.geometry); }
  owned.geos.push(sbGeo, fg);
  const far = buildFar(ground, fy, AY, EV, top, upperRows); owned.geos.push(...far.children.map((c) => (c as THREE.Mesh).geometry));
  const tris = S.tris + M.tris + FAC.tris + FEN.tris + L.tris + benches.length * 16 + fg.index!.count / 3 + 2;
  return { near, far, field, phys, owned, tris };
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const pa = a.attributes.position.array as Float32Array, pb = b.attributes.position.array as Float32Array;
  const na = a.attributes.normal.array as Float32Array, nb = b.attributes.normal.array as Float32Array;
  const g = new THREE.BufferGeometry();
  const P = new Float32Array(pa.length + pb.length); P.set(pa); P.set(pb, pa.length);
  const N = new Float32Array(na.length + nb.length); N.set(na); N.set(nb, na.length);
  g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  a.dispose(); b.dispose();
  return g;
}

/** Far LOD: the bowl as sloped planes, the crescent as a fan, the arcade band and roof — a few hundred triangles. */
function buildFar(ground: Ground, fy: number, AY: number, EV: number, top: (i: number) => number, upper: { ua: number; ub: number; y: number; hl: number }[]): THREE.Group {
  const S = new Soup(), FAC = new Soup();
  const yTop = top(NLOW - 1);
  S.quad([U0, fy + FRONT, VN], [U0, fy + FRONT, VS], [UA0, yTop, VS], [UA0, yTop, VN], C.tread);
  S.quad([U0, fy, VS], [U0, fy + FRONT, VS], [U0, fy + FRONT, VN], [U0, fy, VN], C.wall);
  S.quad([U0, fy, VN], [U0, fy + FRONT, VN], [UA0, yTop, VN], [UA0, fy, VN], C.wall);
  S.quad([UA0, fy, VS], [UA0, yTop, VS], [U0, fy + FRONT, VS], [U0, fy, VS], C.wall);
  S.quad([UA0, AY, VN], [UA0, AY, VS], [UA1, AY, VS], [UA1, AY, VN], C.aisle);
  // crescent fan: rows' outer ends sampled every few rows
  const pts = upper.filter((_, j) => j % 3 === 0 || j === upper.length - 1);
  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k], b = pts[k + 1];
    for (const s of [-1, 1]) S.quad([a.ua, a.y, CV + s * a.hl], [a.ua, a.y, CV], [b.ua, b.y, CV], [b.ua, b.y, CV + s * b.hl], C.tread);
  }
  const n = 16, phiMax = Math.acos((UA1 - CU) / RO);
  for (let k = 0; k < n; k++) {
    const pa = -phiMax + (2 * phiMax * k) / n, pb = -phiMax + (2 * phiMax * (k + 1)) / n;
    const O = (p: number, r: number) => [CU + r * Math.cos(p), CV + r * Math.sin(p)];
    const Oa = O(pa, RO), Ob = O(pb, RO), Ia = O(pa, RW), Ib = O(pb, RW), Ra = O(pa, 97), Rb = O(pb, 97);
    const ga = ground(Oa[0], Oa[1]) - 0.5, gb = ground(Ob[0], Ob[1]) - 0.5;
    FAC.quad([Oa[0], ga, Oa[1]], [Ob[0], gb, Ob[1]], [Ob[0], EV, Ob[1]], [Oa[0], EV, Oa[1]], C.wall);
    FAC.quad([Ib[0], AY, Ib[1]], [Ia[0], AY, Ia[1]], [Ia[0], EV, Ia[1]], [Ib[0], EV, Ib[1]], "#8f887a");
    FAC.quad([Oa[0], EV, Oa[1]], [Ra[0], EV + 2.4, Ra[1]], [Rb[0], EV + 2.4, Rb[1]], [Ob[0], EV, Ob[1]], C.roof);
    FAC.quad([Ib[0], EV, Ib[1]], [Rb[0], EV + 2.4, Rb[1]], [Ra[0], EV + 2.4, Ra[1]], [Ia[0], EV, Ia[1]], C.roof);
  }
  const g = new THREE.Group(); g.name = "schoellkopf-far";
  g.add(S.mesh(MAT.struct, false), FAC.mesh(MAT.struct, false));
  return g;
}

/** The turf, painted to NCAA dimensions in a canvas over the turf rectangle (alpha outside the curved ends). */
function fieldTexture(F: { u0: number; u1: number; v0: number; v1: number }): THREE.CanvasTexture {
  const W = 1004, H = Math.round((W * (F.v1 - F.v0)) / (F.u1 - F.u0));
  const P = new Paint(F.u0, F.u1, F.v0, F.v1, W, H), g = P.g;
  const SL = 80 * 0.3048, EL = 60 * YD, GL = 50 * YD, WHITE = "#f3f3ee";
  // turf shape: straight sides, ends bowed (as on the aerial)
  g.beginPath();
  const vEnd = (u: number) => F.v1 - 0.4 - 3.6 * ((u - (F.u0 + F.u1) / 2) / ((F.u1 - F.u0) / 2)) ** 2;
  for (let k = 0; k <= 40; k++) { const u = F.u0 + ((F.u1 - F.u0) * k) / 40; g[k ? "lineTo" : "moveTo"](P.X(u), P.Y(-vEnd(u))); }
  for (let k = 40; k >= 0; k--) { const u = F.u0 + ((F.u1 - F.u0) * k) / 40; g.lineTo(P.X(u), P.Y(vEnd(u))); }
  g.closePath(); g.clip();
  P.rect(F.u0, F.v0, F.u1, F.v1, "#2f7a3c");
  // manufactured 5-yd stripes from end line to end line
  for (let k = 0; k < 24; k++) if (k % 2) P.rect(-SL - 1.83, -EL + k * 5 * YD, SL + 1.83, -EL + (k + 1) * 5 * YD, "#36863f");
  // end zones: red, white "BIG RED" (team nickname as plain lettering), border
  for (const s of [-1, 1]) {
    const a = s * GL, b = s * EL;
    P.rect(-SL, Math.min(a, b), SL, Math.max(a, b), "#a3201f");
    P.text("BIG RED", 0, (a + b) / 2, 5.4, s < 0 ? 0 : Math.PI, WHITE, undefined, 2 * SL - 6);
  }
  // 6 ft border in a darker green, sidelines + end lines, goal lines
  const bw = 1.83;
  for (const s of [-1, 1]) { P.rect(-SL - bw, s < 0 ? -EL - bw : EL, SL + bw, s < 0 ? -EL : EL + bw, "#2a6c35"); P.rect(s < 0 ? -SL - bw : SL, -EL, s < 0 ? -SL : SL + bw, EL, "#2a6c35"); }
  for (const s of [-1, 1]) { P.line([s * SL, -EL], [s * SL, EL], 0.25, WHITE); P.line([-SL, s * EL], [SL, s * EL], 0.25, WHITE); }
  for (const s of [-1, 1]) P.line([-SL, s * GL], [SL, s * GL], 0.2, WHITE);
  // yard lines every 5 yd, 1-yd ticks at the sidelines and hash marks (NCAA hashes 60 ft in from each sideline)
  const HASH = SL - 60 * 0.3048;
  for (let y = 1; y < 100; y++) {
    const v = -GL + y * YD;
    if (y % 5 === 0) { P.line([-SL, v], [SL, v], 0.11, WHITE); continue; }
    for (const s of [-1, 1]) { P.line([s * SL, v], [s * (SL - 0.61), v], 0.1, WHITE); P.line([s * (HASH + 0.3), v], [s * (HASH - 0.3), v], 0.1, WHITE); P.line([s * (SL - 4.0), v], [s * (SL - 4.3), v], 0.1, WHITE); }
  }
  // numbers: 6 ft tall, tops 9 yd from the sideline, reading from that sideline; arrows toward the nearer goal
  for (let m = 1; m <= 9; m++) {
    const v = -GL + m * 10 * YD, n = m <= 5 ? m * 10 : (10 - m) * 10;
    for (const s of [-1, 1]) {
      const u = s * (SL - 9 * YD - 0.92);
      P.text(String(n), u, v, 1.83, s < 0 ? Math.PI / 2 : -Math.PI / 2, WHITE, "700 {px}px 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif");
      if (n !== 50) {
        const dir = m < 5 ? -1 : 1, av = v + dir * 1.75, au = u + s * 0.55;
        g.fillStyle = WHITE; g.beginPath();
        g.moveTo(P.X(au), P.Y(av + dir * 0.45)); g.lineTo(P.X(au - 0.22), P.Y(av)); g.lineTo(P.X(au + 0.22), P.Y(av)); g.closePath(); g.fill();
      }
    }
  }
  // team areas between the 25s (dashed limit line, coaching box)
  for (const s of [-1, 1]) {
    const a = -GL + 25 * YD, b = GL - 25 * YD;
    for (let v = a; v < b; v += 1.2) P.line([s * (SL + bw + 1.83), v], [s * (SL + bw + 1.83), Math.min(b, v + 0.6)], 0.1, "#e9d84a");
    P.line([s * (SL + bw), a], [s * (SL + bw + 1.83), a], 0.1, WHITE); P.line([s * (SL + bw), b], [s * (SL + bw + 1.83), b], 0.1, WHITE);
  }
  // 3-yd try line marks, a little wear
  for (const s of [-1, 1]) P.line([-0.3, s * (GL - 3 * YD)], [0.3, s * (GL - 3 * YD)], 0.1, WHITE);
  P.grain(9, 7);
  return P.texture(8);
}

/** One arcade bay of the Crescent's rear wall (photo 2603B): cream concrete, arched opening, square window, cornice. */
function arcadeTexture(): THREE.CanvasTexture {
  const W = 128, H = 280, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!, k = H / 14; // 14 m tall, 6.4 m wide
  const wall = "#d6ccb6";
  g.fillStyle = wall; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(${90 + Math.random() * 40},${85 + Math.random() * 30},70,${Math.random() * 0.06})`; g.fillRect(Math.random() * W, Math.random() * H, 2, 3 + Math.random() * 14); }
  g.fillStyle = "#bdb39d"; g.fillRect(0, 0, W, 0.5 * k); // cornice band
  g.fillStyle = "#c7bea8"; g.fillRect(0, 3.6 * k, W, 0.35 * k); // string course
  g.fillStyle = "#2a2724"; g.fillRect(W / 2 - 0.45 * k, 1.5 * k, 0.9 * k, 0.9 * k); // square opening
  // arch: 4.0 m wide, springing 9.6 m below the eave, crown at 7.6 m below
  const aw = 4.0 * k / 2, cx = W / 2, spring = 9.6 * k;
  g.fillStyle = "#24211e"; g.beginPath(); g.moveTo(cx - aw, H); g.lineTo(cx - aw, spring); g.arc(cx, spring, aw, Math.PI, 0); g.lineTo(cx + aw, H); g.closePath(); g.fill();
  g.strokeStyle = "#bfb59f"; g.lineWidth = 3; g.beginPath(); g.arc(cx, spring, aw + 2, Math.PI, 0); g.stroke();
  // iron grille inside
  g.strokeStyle = "rgba(70,66,60,0.9)"; g.lineWidth = 1.2;
  for (let x = cx - aw + 6; x < cx + aw; x += 7) { g.beginPath(); g.moveTo(x, spring - Math.sqrt(Math.max(0, aw * aw - (x - cx) ** 2)) + 2); g.lineTo(x, H); g.stroke(); }
  g.beginPath(); g.moveTo(cx - aw, spring + 1.6 * k); g.lineTo(cx + aw, spring + 1.6 * k); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4;
  return t;
}

/** Video board over a classic scoreboard strip (generic text only). */
function scoreboardTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = 512; c.height = 348;
  const g = c.getContext("2d")!;
  g.fillStyle = "#121314"; g.fillRect(0, 0, 512, 348);
  // video board (upper 7 m of 10.2)
  const grd = g.createLinearGradient(0, 0, 0, 230); grd.addColorStop(0, "#1c3d6b"); grd.addColorStop(1, "#0d1a2c");
  g.fillStyle = grd; g.fillRect(8, 8, 496, 222);
  g.fillStyle = "#b31b1b"; g.fillRect(8, 160, 496, 70);
  g.font = "900 70px 'Arial Black', Impact, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#ffffff";
  g.fillText("BIG RED", 256, 92);
  g.font = "700 30px Arial, sans-serif"; g.fillText("SCHOELLKOPF FIELD", 256, 196);
  // scoreboard strip: amber digits
  g.fillStyle = "#1b1b1b"; g.fillRect(8, 240, 496, 100);
  g.font = "700 22px Arial, sans-serif"; g.fillStyle = "#e8e6df";
  const lab = [["HOME", 60], ["QTR", 190], ["TIME", 322], ["GUEST", 452]] as const;
  for (const [s, x] of lab) g.fillText(s, x, 258);
  g.font = "700 46px 'Courier New', monospace"; g.fillStyle = "#ffb020";
  for (const [s, x] of [["00", 60], ["1", 190], ["15:00", 322], ["00", 452]] as const) g.fillText(s, x, 300);
  g.font = "700 16px Arial, sans-serif"; g.fillStyle = "#e8e6df";
  g.fillText("DOWN 1   TO GO 10   BALL ON 25", 256, 332);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
