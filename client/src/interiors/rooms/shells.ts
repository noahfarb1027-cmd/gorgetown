/**
 * Distinct entrance shells for spec'd buildings whose real entrance is not a generic lobby/atrium: the massing
 * (proportions, ceiling form, window type, galleries or none, stair type and position) comes from the spec's
 * entry type + description + era. Each shell is one real building type:
 *   court    — a glass-roofed former courtyard walled by the old polychrome brick facades (Sage Hall's Dyson Atrium)
 *   domehub  — a long double-height hall under a dome with a suspended rounded lecture hall overhead (Sibley)
 *   house    — a Victorian house front hall: domestic scale, panelling, side stair to a landing, fireplace (A.D. White House)
 *   cloister — a Collegiate Gothic rib-vaulted lobby, steps up through a pointed arch to a vaulted corridor (Myron Taylor)
 *   loft     — an industrial loft: brick, steel-sash windows, I-beam grid, a steel stair to a landing (Rand Hall)
 *   foyer    — a wide shallow classical foyer with three pairs of doors into the auditorium (Bailey Hall)
 * Shared helper `ribVault` (pointed quadripartite rib vaults springing from wall shafts) is also used by the
 * Gould Reading Room (signature.ts).
 */
import type { Room } from "../kit/room";
import { put, door, win, rect, sill, rug, table, chair, bench, sofa, counter, board, bookcase, fireplace, deskLamp, column, poly, archPts, boxL, segL, pendant, plaque, beams, type Col, type Surf } from "../kit/parts";
import { stool, cafeTable, lowTable, plant, painting, vitrine, draftingTable, circL, piano } from "../kit/furniture";
import { rng } from "../kit/builder";
import { stairUp, colm, type Cell } from "./plan";
import { frameFor, furnish } from "./furnish";
import { prepare, build, type VX } from "./vocab";
import { pal } from "./specdata";
import { dress, roomDoors, type Setup } from "./specroom";

export type Shell = "court" | "domehub" | "house" | "cloister" | "loft" | "foyer";
type List = { id: string; name: string }[];
type Out = { spawn: [number, number, number]; title: string };

/** Which shell the spec's entrance is (null → the generic entry builders). */
export function shellOf(s: Setup): Shell | null {
  const e = s.spec.entry ?? {}, type = (e.type ?? "").toLowerCase(), d = (e.desc ?? "").toLowerCase(), era = (s.spec.era ?? "").toLowerCase(), name = (s.spec.name ?? "").toLowerCase();
  const all = `${type} ${d} ${e.walls ?? ""} ${e.ceiling ?? ""} ${(e.feat ?? []).join(" ")}`.toLowerCase();
  if (/atrium/.test(type) && /courtyard/.test(all) && /glass/.test(all) && /brick/.test(all)) return "court";
  if (/dome/.test(all) && /suspended|hub|looming/.test(all)) return "domehub";
  // a period house's front hall — not a 1970s "program house" low-rise or a modern residence hall
  if (/stair/.test(type) && (s.P.era === "house" || /residence|president's house|\bhouse\b/.test(`${name} ${era} ${d}`)) && !/program house|low-?rise|tower|19[4-9]\d|20[0-3]\d/.test(`${era} ${name}`) && !/midcentury|brutalist|contemporary/.test(s.P.era)) return "house";
  if (/stair/.test(type) && /gothic/.test(era) && /stone|hall/.test(all)) return "cloister";
  if (/industrial|loft/.test(era) || /i-beam|steel-sash|loft/.test(all)) return "loft";
  if (/lobby/.test(type) && /auditorium|rectilinear entry hall/.test(d)) return "foyer";
  return null;
}

export function entryShell(s: Setup, list: List): Out | null {
  const k = shellOf(s); if (!k) return null;
  return SHELLS[k](s, list);
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const vx = (s: Setup, c: Cell, text: string, flags: Set<string>): VX => {
  const F = frameFor(s.R, c), p = pal(s.spec.pal);
  return { R: s.R, P: s.P, c, F, r: rng(s.P.seed + c.id * 31), seed: s.P.seed % 100000, h: c.h, pal: p, text, flags, fac: s.fac, room: "entry" };
};
const entryText = (s: Setup) => { const e = s.spec.entry ?? {}; return [e.floor, e.walls, e.ceiling, e.light, e.desc, ...(e.feat ?? [])].join(" ").toLowerCase(); };

// ───────────────────────── geometry helpers ─────────────────────────
/** Height of an arch profile at distance d from the crown line: pointed when rise ≥ half-span a, segmental below. */
export function archH(d: number, a: number, rise: number) {
  d = Math.min(Math.abs(d), a);
  if (rise >= a) { const cx = (rise * rise - a * a) / (2 * a), r = cx + a; return Math.sqrt(Math.max(0, r * r - (d + cx) * (d + cx))); }
  const r = (a * a + rise * rise) / (2 * rise); return Math.sqrt(Math.max(0, r * r - d * d)) - (r - rise);
}
/**
 * Quadripartite rib vaults over the world rectangle [x0,x1]×[z0,z1] springing at `ys`, `nx`×`nz` bays: each bay is
 * the union of two crossing (pointed) barrels — ceiling = max(transverse, longitudinal) — with diagonal ribs on the
 * groins, transverse/wall ribs on the bay lines, a ridge rib, and wall shafts down to the floor (with colliders).
 */
export function ribVault(R: Room, x0: number, x1: number, z0: number, z1: number, ys: number, rise: number, nx: number, nz: number, o: { web?: Col; rib?: Col; floorY?: number; shafts?: boolean; nu?: number; ribN?: number } = {}) {
  const b = R.b, web = R.mat("limestone"), ribM = R.mat("flat"), bw = (x1 - x0) / nx, bd = (z1 - z0) / nz, nu = o.nu ?? 10, fy = o.floorY ?? 0, shafts: [number, number][] = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const cx = x0 + (i + 0.5) * bw, cz = z0 + (j + 0.5) * bd, a = bw / 2, c = bd / 2;
    const h = (x: number, z: number) => Math.max(archH(x - cx, a, rise), archH(z - cz, c, rise));
    b.color(o.web ?? "#ded5c2");
    const gu = Math.max(4, Math.round(nu * Math.min(1.4, bw / 5))), gv = Math.max(4, Math.round(nu * Math.min(1.4, bd / 5)));
    b.grid(web, gu, gv, (u, v) => {
      const x = cx - a + u * bw, z = cz - c + v * bd, e = 0.02, hx = (h(x + e, z) - h(x - e, z)) / (2 * e), hz = (h(x, z + e) - h(x, z - e)) / (2 * e), l = Math.hypot(hx, 1, hz);
      return [x, ys + h(x, z), z, hx / l, -1 / l, hz / l];
    });
    // diagonal ribs along the groins (where the two barrels meet: archH(x) = archH(z))
    b.color(o.rib ?? "#b9ad96");
    const N = o.ribN ?? 12, groin = (t: number, sx: number, sz: number): [number, number, number] => {
      // walk outward from the crown along the plan diagonal; at each step solve for the crease
      const x = cx + sx * t * a, z = cz + sz * t * c; return [x, ys + h(x, z) - 0.06, z];
    };
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) for (let k = 0; k < N; k++) b.beam(ribM, groin(k / N, sx, sz), groin((k + 1) / N, sx, sz), 0.2, 0.2);
  }
  // transverse ribs on bay lines (across x) and longitudinal (across z), ridge ribs
  b.color(o.rib ?? "#b9ad96");
  const N = o.ribN ?? 14;
  for (let j = 0; j <= nz; j++) { const z = z0 + j * bd; for (let i = 0; i < nx; i++) { const cx = x0 + (i + 0.5) * bw; for (let k = 0; k < N; k++) { const xa = cx - bw / 2 + (k * bw) / N, xb = cx - bw / 2 + ((k + 1) * bw) / N; b.beam(ribM, [xa, ys + archH(xa - cx, bw / 2, rise) - 0.08, z], [xb, ys + archH(xb - cx, bw / 2, rise) - 0.08, z], 0.26, 0.24, [0, 1, 0], "xXy"); } } }
  for (let i = 0; i <= nx; i++) { const x = x0 + i * bw; if (i > 0 && i < nx) for (let j = 0; j < nz; j++) { const cz = z0 + (j + 0.5) * bd; for (let k = 0; k < N; k++) { const za = cz - bd / 2 + (k * bd) / N, zb = cz - bd / 2 + ((k + 1) * bd) / N; b.beam(ribM, [x, ys + archH(za - cz, bd / 2, rise) - 0.08, za], [x, ys + archH(zb - cz, bd / 2, rise) - 0.08, zb], 0.26, 0.24, [0, 1, 0], "xXy"); } } }
  for (let i = 0; i < nx; i++) { const cx = x0 + (i + 0.5) * bw; b.box(ribM, cx - 0.09, ys + rise - 0.14, z0, cx + 0.09, ys + rise, z1, "yxX"); }
  // wall shafts: clustered half-columns from the floor to the springing at every bay line on the long walls
  if (o.shafts !== false) for (let j = 0; j <= nz; j++) { const z = z0 + j * bd; for (const [x, s] of [[x0, 1], [x1, -1]] as [number, number][]) {
    const zz = Math.min(z1 - 0.3, Math.max(z0 + 0.3, z));
    b.color(o.web ?? "#ded5c2"); b.cyl(R.mat("limestone"), x + s * 0.12, fy, zz, 0.26, ys - fy, 6, { top: false, smooth: false });
    b.color(o.rib ?? "#b9ad96"); b.cyl(ribM, x + s * 0.12, ys - 0.3, zz, 0.36, 0.3, 8, { r1: 0.3 }); b.cyl(ribM, x + s * 0.12, fy, zz, 0.36, 0.35, 8);
    R.space.circle(x + s * 0.12, zz, 0.36, fy - 0.5, ys); shafts.push([x + s * 0.12, zz]);
  } }
  return shafts;
}
/** Arched window/panel outline (local wall frame, facing +z): w wide, straight sides to hs, arch rise r. */
function archPoly(w: number, y0: number, hs: number, r: number): [number, number][] { return [[-w / 2, y0], [w / 2, y0], ...archPts(w, r, 8).map(([x, y]) => [x, y0 + hs + y] as [number, number])]; }
/** Office window looking into an atrium (local wall frame): stone surround, dark glazing with a warm glow at night. */
function innerWin(R: Room, w: number, y0: number, h: number, round: boolean, stone: Col = "#d8ccb4") {
  const b = R.b, r = round ? w / 2 : 0, hs = h - r;
  b.color(stone); poly(R, R.mat("limestone"), archPoly(w + 0.36, y0 - 0.16, hs + 0.16, round ? r + 0.18 : 0.001), 0.02);
  b.glow([0.32, 0.36, 0.4], [1.1, 0.85, 0.55]); poly(R, R.flat, archPoly(w, y0, hs, round ? r : 0.001), 0.04); b.glow(null);
  b.color("#2f2a26"); b.box(R.flat, -0.03, y0, 0.04, 0.03, y0 + h - 0.02, 0.06, "xXZ"); b.box(R.flat, -w / 2, y0 + hs * 0.55, 0.04, w / 2, y0 + hs * 0.55 + 0.05, 0.06, "yYZ");
}
/** Wall-frame shorthand: draw on side `sd` of cell c at coordinate u. */
const onSide = (R: Room, c: Cell, sd: "n" | "s" | "w" | "e", u: number, fn: () => void) => put(R, c, sd, u, fn);

// ───────────────────────── shells ─────────────────────────
const SHELLS: Record<Shell, (s: Setup, list: List) => Out> = {
  /** Glass-roofed courtyard: the old polychrome brick facades with their arched office windows face inward on all four sides. */
  court(s, list) {
    const { P, pl, R } = s, b = R.b, e = s.spec.entry ?? {}, text = entryText(s), W = clamp(P.W * 0.7, 18, 24), D = clamp(P.D * 0.6, 14, 19), st = 3.7, levels = 4, H = st * levels;
    const red = "#9a3b2a", yel = "#d9b65a", blk = "#2a2a2a";
    const A = pl.cell({ x0: -W / 2, z0: -D, x1: W / 2, z1: 0 }, "atrium", "lobby", H, { name: "Dyson Atrium", ext: "", ceil: null, ceilFeature: "plain", wall: { mat: "brick", color: red }, floor: { mat: "tileBig", color: "#cfc5b4" }, dado: null });
    pl.entry(A, 0, 2.2, 2.8);
    roomDoors(s, A, list, false, ["w", "e"], [0.3, 0.72]);
    pl.render();
    // storey bands: yellow brick between black courses, a stone string course at each floor line
    for (let k = 1; k < levels; k++) { const y = k * st; for (const [yy, hh, col, m] of [[y - 0.42, 0.1, blk, "brick"], [y - 0.32, 0.34, yel, "brick"], [y + 0.02, 0.1, blk, "brick"], [y - 0.06, 0.08, "#d8ccb4", "limestone"]] as [number, number, string, string][]) {
      b.color(col); const m2 = R.mat(m), d = m === "limestone" ? 0.08 : 0.02;
      b.box(m2, -W / 2, yy, -D, W / 2, yy + hh, -D + d, "Zy"); b.box(m2, -W / 2, yy, -d, W / 2, yy + hh, 0, "zy"); b.box(m2, -W / 2, yy, -D, -W / 2 + d, yy + hh, 0, "Xy"); b.box(m2, W / 2 - d, yy, -D, W / 2, yy + hh, 0, "xy");
    } }
    // arched office windows looking into the atrium (upper floors on all sides; the ground floor between doors)
    const bayN = (L: number) => Math.max(2, Math.round(L / 3.4));
    for (const sd of ["n", "s", "w", "e"] as const) {
      const L = sd === "n" || sd === "s" ? W : D, n = bayN(L), a0 = sd === "n" || sd === "s" ? -W / 2 : -D;
      for (let i = 0; i < n; i++) { const u = a0 + ((i + 0.5) * L) / n;
        for (let k = 0; k < levels; k++) {
          if (k === 0 && (A.ops[sd].some((o) => Math.abs(o.u - u) < o.w / 2 + 1.0) || A.doors.some((d) => d.side === sd && Math.abs(d.u - u) < 1.3) || (sd === "s" && Math.abs(u) < 2.4))) continue;
          if (k === 1 && sd === "s" && Math.abs(u) < 2.6) continue; // the wooden bay window over the entrance
          onSide(R, A, sd, u, () => innerWin(R, 1.15, k * st + 0.9, 2.1, true));
        } }
    }
    // the wooden bay window above the entrance (the 1875 building's front)
    b.color("#6b4a30"); b.box(R.mat("grain"), -2.2, st + 0.4, -0.9, 2.2, st + 2.9, 0, "xXyYz"); b.glow([0.32, 0.36, 0.4], [1.1, 0.85, 0.55]); b.box(R.flat, -1.9, st + 0.8, -0.92, 1.9, st + 2.6, -0.9, "z"); b.glow(null);
    b.color("#4a3323"); for (let i = 0; i <= 4; i++) b.box(R.flat, -1.9 + i * 0.95 - 0.04, st + 0.8, -0.95, -1.9 + i * 0.95 + 0.04, st + 2.6, -0.92, "xXz");
    // pitched glass roof on steel rafters (gable walls in brick)
    const ridge = 2.6, yr = H;
    b.color(red); b.tri(R.mat("brick"), [-W / 2, yr, -D], [W / 2, yr, -D], [0, yr + ridge, -D]); b.tri(R.mat("brick"), [W / 2, yr, 0], [-W / 2, yr, 0], [0, yr + ridge, 0]);
    b.glow([1.5, 1.68, 1.95], [0.035, 0.05, 0.1]); b.quad(R.flat, [-W / 2, yr, 0], [-W / 2, yr, -D], [0, yr + ridge, -D], [0, yr + ridge, 0], undefined, 99); b.quad(R.flat, [W / 2, yr, -D], [W / 2, yr, 0], [0, yr + ridge, 0], [0, yr + ridge, -D], undefined, 99); b.glow(null);
    b.color("#e9e9e6"); for (let z = -D; z <= 0.01; z += D / Math.round(D / 2.2)) for (const sx of [-1, 1]) b.beam(R.flat, [sx * W / 2, yr - 0.1, z], [0, yr + ridge - 0.1, z], 0.12, 0.22);
    b.box(R.flat, -0.12, yr + ridge - 0.35, -D, 0.12, yr + ridge - 0.05, 0, "yxX");
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) R.daylight([(i - 0.5) * W / 2, yr, -D * (0.25 + j * 0.5)], [0, -1, 0], W / 2, D / 2, 0.6, false);
    // floor: glass-brick inserts (vocab) + contemporary furniture: perimeter high-tops, café tables, soft seating, desks
    const flags = new Set<string>(); prepare(A, e.feat ?? [], flags);
    const x = vx(s, A, text, flags), { F } = x; build(x, e.feat ?? []);
    for (const wh of [-1, 1]) for (let z = -2.6; z > -D + 1.5; z -= 3.0) F.put(wh * (W / 2 - 0.45), z, 0.7, 2.4, 0, () => { counter(R, 0.6, 2.2, 1.05, "#2f3336", "#f2f0ea"); for (const q of [-0.7, 0, 0.7]) R.b.at(-wh * 0.55, 0, q, 0, () => stool(R, 0.75, "#2f3336", "#b23a2e")); }, 0.2);
    for (let z = -3.5; z > -D * 0.55; z -= 2.2) for (const xx of [-W * 0.22, -W * 0.08, W * 0.08, W * 0.22]) F.put(xx, z, 1.7, 1.7, 0, () => cafeTable(R, "#f2f0ea", "#2f3336", (Math.round(z * 3 + xx) & 1) ? 2 : 4, xx + z), 0.05);
    const sz = -D * 0.72;
    for (const xx of [-W * 0.18, W * 0.18]) { F.put(xx, sz - 1.2, 2.4, 0.9, 0, () => sofa(R, 2.2, "#3d4a55"), 0.2); F.put(xx, sz, 1.2, 0.6, 0, () => lowTable(R, 1.1, 0.55, "#c9a271"), 0.2); F.put(xx, sz + 1.2, 2.4, 0.9, Math.PI, () => sofa(R, 2.2, "#3d4a55"), 0.2); }
    F.put(0, -D + 1.6, 4.2, 2.0, 0, () => { table(R, 3.8, 1.1, 0.75, "#c9a271"); for (const q of [-1.3, 0, 1.3]) { R.b.at(q, 0, -0.85, 0, () => chair(R, "#2f3336", "#2f3336")); R.b.at(q, 0, 0.85, Math.PI, () => chair(R, "#2f3336", "#2f3336")); } }, 0.3);
    for (const sx of [-1, 1]) F.put(sx * (W / 2 - 1.0), -D + 0.9, 0.9, 0.9, 0, () => plant(R, 2.2, x.seed + sx), 0.1);
    F.seal();
    for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) pendant(R, (i - 1) * W * 0.3, H, -D * (0.3 + j * 0.42), H - 4.2, "globe", 3.2, 14, "#fff2dc", "#3a3d40");
    return { spawn: [0, 0, -2.6], title: "Dyson Atrium" };
  },

  /** Sibley: a long transverse hall — a double-height domed hub with the rounded lecture hall hanging overhead, studio wings either side. */
  domehub(s, list) {
    const { P, pl, R } = s, b = R.b, e = s.spec.entry ?? {}, text = entryText(s), hw = 14, D = 13, H = 8.6, ww = clamp(P.W * 0.3, 9, 13), wh = 4.4;
    P.theme.arch = "round";
    const Hb = pl.cell({ x0: -hw / 2, z0: -D, x1: hw / 2, z1: 0 }, "hall", "lobby", H, { name: "Eisenberg Family Dome", ext: "", wall: { mat: "brick", color: "#a8634a" }, floor: { mat: "concrete", color: "#bdbab2" }, ceil: { mat: "flat", color: "#f4f2ee" }, ceilFeature: "plain", dado: null });
    const Wg = pl.cell({ x0: -hw / 2 - 0.3 - ww, z0: -D, x1: -hw / 2 - 0.3, z1: 0 }, "hall", "studio", wh, { name: "West Sibley", ext: "nw", wall: { mat: "flat", color: "#f4f2ee" }, floor: { mat: "planks", color: "#b8946a" }, dado: null, ceilFeature: "plain" });
    const Eg = pl.cell({ x0: hw / 2 + 0.3, z0: -D, x1: hw / 2 + 0.3 + ww, z1: 0 }, "hall", "studio", wh, { name: "East Sibley", ext: "ne", wall: { mat: "flat", color: "#f4f2ee" }, floor: { mat: "planks", color: "#b8946a" }, dado: null, ceilFeature: "plain" });
    pl.entry(Hb, 0, 2.2, 2.8);
    pl.link(Hb, Wg, -D / 2, D - 3.0, 3.6, "open"); pl.link(Hb, Eg, -D / 2, D - 3.0, 3.6, "open");
    // north: floor-to-ceiling printed glass; south: round-headed windows high over the door (lunettes)
    for (const u of [-5.1, -1.7, 1.7, 5.1]) { Hb.ops.n.push({ u, w: 3.1, y0: 0.15, y1: H - 0.5, r: 0.3 }); }
    for (const u of [-4.2, 4.2]) { Hb.ops.s.push({ u, w: 2.4, y0: 4.6, y1: 7.6, r: 0.4 }); Hb.wins.push({ side: "s", u, w: 2.4, h: 3.0, sill: 4.6 }); }
    const half = Math.ceil(list.length / 2);
    roomDoors(s, Wg, list.slice(0, half), false, ["w"], [0.3, 0.7]); roomDoors(s, Eg, list.slice(half), false, ["e"], [0.3, 0.7]);
    pl.render();
    for (const u of [-5.1, -1.7, 1.7, 5.1]) onSide(R, Hb, "n", u, () => { win(R, 3.1, H - 0.65, 0.15, { nx: 3, ny: 4, frame: "#8a8f94", depth: 0.3, k: 0.8 });
      b.occ = false; b.color("#f2f2ee"); for (let y = 0.5; y < H - 0.7; y += 0.32) b.box(R.flat, -1.55, y, -0.22, 1.55, y + 0.07, -0.21, "Z"); b.occ = true; });
    // the suspended lecture hall: a rounded white plaster belly hanging low under the dome (its soffit at 3.2 m, well
    // clear of heads), an aluminium rim band where the belly meets the drum, downlights in its soffit
    const pz = -D * 0.52, pr = Math.min(5.6, D * 0.43), yb = 3.2;
    b.color("#f1efe9"); b.at(0, 0, pz, 0, () => b.lathe(R.flat, [[0.02, yb], [pr * 0.45, yb + 0.12], [pr * 0.75, yb + 0.42], [pr * 0.93, yb + 0.95], [pr, yb + 1.7], [pr, H]], 28));
    b.color("#7d8388"); b.at(0, 0, pz, 0, () => b.cyl(R.flat, 0, yb + 1.5, 0, pr + 0.06, 0.34, 28, { top: true, bot: true }));
    b.occ = false; b.glow([2.2, 2.1, 1.9], [2.6, 2.3, 1.8]); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, rr = pr * 0.55; b.at(Math.cos(a) * rr, 0, pz + Math.sin(a) * rr, 0, () => b.cyl(R.flat, 0, yb + 0.21, 0, 0.09, 0.01, 8, { top: false, bot: true })); } b.glow(null); b.occ = true;
    R.lamp([0, yb - 0.4, pz], "#fff4e6", 2.6, 10, { size: 2 });
    // hub floor: long studio model tables; wings: rows of studio desks, aluminium-clad steel columns
    const flags = new Set<string>(); prepare(Hb, e.feat ?? [], flags);
    const x = vx(s, Hb, text, flags), { F } = x; build(x, (e.feat ?? []).filter((f) => !/suspended|lunette/.test(f.toLowerCase())));
    for (const xx of [-3.2, 3.2]) F.put(xx, -D * 0.55, 1.4, 5.2, 0, () => { table(R, 1.2, 5.0, 0.9, "#d9d6cf", { top: "#f2f0ea" }); for (let i = 0; i < 4; i++) { R.b.color(["#c9a271", "#f2f0ea", "#8a8f94", "#a35a3c"][i]); R.b.box(R.flat, -0.3, 0.9, -1.9 + i * 1.2, 0.25, 0.9 + 0.2 + (i % 2) * 0.25, -1.5 + i * 1.2); } for (const q of [-1.6, 0, 1.6]) for (const sd of [-1, 1]) R.b.at(sd * 0.85, 0, q, 0, () => stool(R, 0.75)); }, 0.3);
    F.seal();
    for (const Wc of [Wg, Eg]) {
      const Fw = frameFor(R, Wc), xs = Wc === Wg ? -1 : 1;
      column(R, xs * (hw / 2 + 0.3 + ww / 2), -D / 2, 0.22, wh, { mat: "flat", color: "#c9ccd0" }, 4, true);
      Wc.clear.push({ x0: xs * (hw / 2 + 0.3 + ww / 2) - 0.6, x1: xs * (hw / 2 + 0.3 + ww / 2) + 0.6, z0: -D / 2 - 0.6, z1: -D / 2 + 0.6 });
      for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) { const lx = -Fw.w * 0.22 + i * Fw.w * 0.44, lz = -1.6 - j * 3.4; Fw.put(lx, lz, 2.0, 1.6, 0, () => { draftingTable(R, "#c9a271", x.seed + i * 3 + j); R.b.at(0, 0, 0.75, Math.PI, () => stool(R, 0.7)); }, 0.3); }
      for (const t of [-Fw.d * 0.3, -Fw.d * 0.7]) if (Fw.wallFree("back", t, 1.0)) Fw.wall("back", t, () => board(R, 0, 1.6, 2.0, 1.2, "white", x.seed));
      Fw.seal(); pl.lights(Wc, "bar", 2.2, 3.6);
    }
    for (const xx of [-4.6, 4.6]) for (const z of [-2.2, -D + 2.2]) pendant(R, xx, H, z, 0, "disc", 2.4, 10);
    return { spawn: [0, 0, -2.2], title: "Eisenberg Family Dome" };
  },

  /** Victorian house: a panelled front hall, the stair climbing the left wall to a landing in a two-storey well, parlour doors, a fireplace. */
  house(s, list) {
    const { P, pl, R } = s, b = R.b, e = s.spec.entry ?? {}, text = entryText(s), W = 5.8, D = clamp(P.D * 0.5, 9, 11), ch = 3.7, H = 7.6, sw = 1.15, rise = ch + 0.25;
    const t = P.theme; t.stair = { mat: "grain", color: "#6b4428" }; t.metal = "#4a3020";
    const sx0 = -W / 2, sx1 = -W / 2 + sw + 0.35; // stair well strip
    const Hc = pl.cell({ x0: -W / 2, z0: -D, x1: W / 2, z1: 0 }, "hall", "lobby", H, { name: "Front Hall", ext: "", ceil: null, ceilFeature: "plain", wall: { mat: "flat", color: "#7c805e" }, floor: { mat: "chevron", color: "#8a5e38" }, dado: { h: 1.35, mat: "grain", color: "#6a4428" } });
    pl.entry(Hc, 0.9, 1.3, 2.5);
    roomDoors(s, Hc, list, true, ["e"], [0.22, 0.78]);
    // stained landing window on the back wall of the well
    Hc.ops.n.push({ u: (sx0 + sx1) / 2 + 0.1, w: 1.0, y0: rise + 1.0, y1: rise + 3.2, r: 0.35 }); Hc.wins.push({ side: "n", u: (sx0 + sx1) / 2 + 0.1, w: 1.0, h: 2.2, sill: rise + 1.0 }); (Hc as any).stained = true;
    P.theme.arch = "pointed";
    // the south-east salon opens off the back of the hall: pocket doors drawn back, a lit room beyond (depth)
    const su = 1.55, sww = 1.8; Hc.ops.n.push({ u: su, w: sww, y1: 2.6, r: 0.35, walk: true }); Hc.clear.push({ x0: su - 1.3, x1: su + 1.3, z0: -D, z1: -D + 1.6 });
    R.o.pairs = 1;
    pl.render();
    { // the salon: deep red walls above a dado, its own window and fire, a piano, a sofa group under a lamp
      const S = { x0: -W / 2, z0: -D - 0.35 - 6.2, x1: W / 2 + 1.2, z1: -D - 0.35 }, sf = { mat: "chevron", color: "#7a5232" };
      sill(R, su - sww / 2, -D - 0.35, su + sww / 2, -D, sf);
      rect(R, { ...S, h: ch, wall: { mat: "flat", color: "#7a3a30" }, floor: sf, ceil: { mat: "flat", color: "#efe8d8" }, dado: { h: 0.9, mat: "grain", color: "#5a3a22" }, s: [{ u: su, w: sww, y1: 2.6, walk: true }], n: [{ u: 0.6, w: 1.3, y0: 0.7, y1: 3.0 }, { u: 2.6, w: 1.3, y0: 0.7, y1: 3.0 }], reveal: 0.35 });
      for (const u of [0.6, 2.6]) put(R, S, "n", u, () => win(R, 1.3, 2.3, 0.7, { depth: 0.35, frame: "#4a3020", nx: 2, ny: 3, k: 0.8, arch: 0.45, wall: { mat: "flat", color: "#7a3a30" } }));
      put(R, S, "w", S.z1 - 3.1, () => { fireplace(R, 1.5, 1.2, { mat: "marble", color: "#2e2a28" }, 0); boxL(R, 0, 0.1, 1.9, 0.9, 0, 1.4); R.lamp([0, 0.5, 0.5], "#ff9a50", 1.0, 3.5, { size: 0.4, day: 0.2 }); });
      put(R, S, "e", S.z1 - 3.1, () => painting(R, 0, 1.9, 0.9, 2006, { kind: "portrait", aspect: 0.8, frame: "#b8924e" }));
      b.at(1.6, 0, S.z0 + 1.6, 0, () => sofa(R, 2.0, "#3d4f3a")); b.at(1.6, 0, S.z0 + 2.6, 0, () => lowTable(R, 1.0, 0.55, "#4a2e1c"));
      b.at(S.x1 - 0.02, 0, S.z1 - 1.6, -Math.PI / 2, () => { piano(R); boxL(R, 0, -0.2, 1.5, 0.4, 0, 1.3); }); // solid into the wall: no slot behind
      b.at(S.x0 + 0.4, 0, S.z1 - 0.4, 0, () => plant(R, 1.3, 9)); R.space.box(S.x0, S.z1 - 0.85, S.x0 + 0.85, S.z1, 0, 1.6);
      pendant(R, 1.6, ch, S.z0 + 3.0, 0.7, "shade", 2.0, 7, "#ffd9a0", "#3a2a1c");
      R.space.box(S.x0, S.z0, S.x0 + 1.05, S.z0 + 1.05, 0, 1.2); b.at(S.x0 + 0.7, 0, S.z0 + 0.7, 0, () => { table(R, 0.6, 0.6, 0.72, "#4a2e1c"); deskLamp(R, 0, 0.72, 0, 0.7, "#e8d2a8"); });
    }
    put(R, Hc, "n", su, () => { door(R, sww, 2.6, { open: true, frame: "#4a2e1c" }); R.b.color("#4a2e1c"); R.b.box(R.mat("grain"), -sww / 2 - 0.12, 2.6, 0, sww / 2 + 0.12, 2.85, 0.06, "xXyYZ"); });
    // picture rail and a moulded cornice round the hall
    for (const sd of ["w", "e", "s"] as const) put(R, Hc, sd, sd === "s" ? 0 : -D / 2, () => { const L2 = sd === "s" ? W : D; b.color("#5a3a22"); b.box(R.mat("grain"), -L2 / 2, 2.55, 0, L2 / 2, 2.6, 0.03, "yYZ"); b.color("#e6dcc4"); b.box(R.flat, -L2 / 2, ch - 0.16, 0, L2 / 2, ch, 0.1, "yZ"); });
    // lowered ceiling (the floor above) over the hall, the well open to the roof over the stair
    b.color("#efe8d8"); b.box(R.flat, sx1, ch, -D, W / 2, ch + 0.2, 0, "y"); b.color("#5a3a22"); b.box(R.mat("grain"), sx1, ch, -D, sx1 + 0.12, H, 0, "xy");
    beams(R, sx1, -D, W / 2, 0, ch, Math.round(D / 1.4), "x", 0.22, 0.16, "#5a3a22");
    b.color("#efe8d8"); b.box(R.flat, sx0, H - 0.01, -D, sx1, H, 0, "y");
    R.space.box(sx1, -D, sx1 + 0.12, 0, ch + 0.1, H); // the well's inner wall above the ceiling line
    // the stair: rises along the left wall toward the back, landing at the back of the well
    const run = rise * 1.62, zs = -D + 1.4 + run;
    stairUp(pl, Hc, sx0 + sw / 2 + 0.02, zs, sw, rise);
    pl.gallery({ x0: sx0, z0: -D, x1: sx1, z1: -D + 1.4 }, rise, [[sx1, -D, sx1, -D + 1.4], [sx0 + sw + 0.05, -D + 1.4, sx1, -D + 1.4]]);
    pl.closed(Hc, "n", sx0 + 0.6, "Private", rise);
    // newel post + turned balusters at the stair foot
    b.color("#4a2e1c"); b.box(R.mat("grain"), sx0 + sw - 0.05, 0, zs - 0.05, sx0 + sw + 0.15, 1.25, zs + 0.15); boxL(R, sx0 + sw + 0.05, zs + 0.05, 0.2, 0.2, 0, 1.25);
    // furnishings: hall table + lamp, bench, coat stand, framed landscapes, fireplace on the right wall, runner, lantern
    const flags = new Set<string>(); prepare(Hc, e.feat ?? [], flags);
    const x = vx(s, Hc, text, flags), { F } = x; build(x, e.feat ?? []);
    F.run(() => rug(R, -0.1, -D + 0.6, 1.7, -0.8, "#7a2e26", "#c9a35a"));
    const fz = -D * 0.5;
    if (F.wallFree("right", fz, 1.1, 2.4)) { F.wall("right", fz, () => { fireplace(R, 1.6, 1.25, { mat: "marble", color: "#d9cfc0" }, 0); R.b.color("#8a6a3a"); R.b.box(R.flat, -0.55, 1.9, 0, 0.55, 2.7, 0.05, "xXyYZ"); R.b.color("#2a2620"); R.b.box(R.flat, -0.48, 1.97, 0.05, 0.48, 2.63, 0.055, "Z"); }); F.placed.push(F.foot(W / 2 - 0.35, fz, 0.7, 1.9)); F.run(() => boxL(R, W / 2 - 0.3, fz, 0.6, 2.3, 0, 1.3)); }
    F.put(1.9, -1.6, 0.5, 1.2, -Math.PI / 2, () => { table(R, 1.1, 0.42, 0.82, "#4a2e1c", { solid: true }); deskLamp(R, 0.3, 0.82, 0, 0.6, "#c9b98c"); }, 0.1);
    F.put(-0.4, -D + 0.5, 1.5, 0.5, 0, () => bench(R, 1.4, "#4a2e1c", true), 0.1);
    for (const tt of [-2.6, -D + 2.2]) if (F.wallFree("left", tt, 0.5, 3)) F.wall("left", tt, () => painting(R, 0, 2.1, 0.7, x.seed + Math.round(tt), { kind: "landscape", aspect: 1.3, frame: "#8a6a3a" }));
    F.seal();
    pendant(R, 1.0, ch, -D * 0.5, 0.8, "shade", 2.4, 8, "#ffd9a0", "#8a6a3a");
    for (const z of [-2.2, -D + 2.6]) put(R, Hc, "e", z, () => { R.b.color("#8a6a3a"); R.b.box(R.flat, -0.04, 1.85, 0, 0.04, 2.0, 0.16, "xXyYZ"); R.b.occ = false; R.b.glow([2.3, 1.8, 1.1], [2.8, 2.1, 1.3]); R.b.cyl(R.flat, 0, 2.0, 0.17, 0.06, 0.18, 8, { r1: 0.08 }); R.b.glow(null); R.b.occ = true; const p = R.b.world(0, 2.1, 0.25); R.lamp(p, "#ffd9a8", 0.8, 4, { size: 0.3, day: 0.3 }); R.halo(p[0], p[1], p[2], [1, 0.78, 0.5], 0.5); }); pendant(R, 0.9, ch, -D * 0.82, 0.8, "shade", 1.8, 8, "#ffd9a0", "#8a6a3a"); pendant(R, (sx0 + sx1) / 2, H, -D * 0.55, 1.8, "lantern", 1.6, 8, "#ffd9a0", "#3a2a1c");
    return { spawn: [0.9, 0, -2.0], title: "Front Hall" };
  },

  /** Collegiate Gothic: a rib-vaulted stone lobby; a broad flight up through a pointed arch into the vaulted corridor beyond. */
  cloister(s, list) {
    const { P, pl, R } = s, e = s.spec.entry ?? {}, text = entryText(s), lw = 10, ld = 10, lh = 7.0, up = 0.85, cw = 3.9, cl = clamp(P.W * 0.8, 22, 30), ch = 5.2;
    const t = P.theme; t.arch = "pointed"; t.floor = { mat: "flags", color: "#9a907e" }; t.stair = { mat: "limestone", color: "#c9bfa9" };
    const stone: Surf = { mat: "limestone", color: "#cbbd9f" }, oak = { h: 2.4, mat: "grain", color: "#6b4a2e" };
    const L = pl.cell({ x0: -lw / 2, z0: -ld, x1: lw / 2, z1: 0 }, "hall", "lobby", lh, { name: "Entrance Hall", ext: "s", ceil: null, ceilFeature: "plain", wall: stone, floor: t.floor, dado: oak });
    const C = pl.cell({ x0: -cl / 2, z0: -ld - 0.3 - cw, x1: cl / 2, z1: -ld - 0.3 }, "corridor", "lobby", ch, { name: "Corridor", ext: "", ceil: null, ceilFeature: "plain", wall: stone, floor: t.floor, dado: oak });
    C.y = up; C.h = ch;
    pl.entry(L, 0, 2.0, 2.9);
    pl.link(L, C, 0, 3.4, 3.4, "arch");
    roomDoors(s, C, list, false, ["w", "e"], [0.5], [-cl / 2 + 3.2, cl / 2 - 3.2, -cl / 4 - 1, cl / 4 + 1], true);
    pl.render();
    // vaults: lobby 1×2 pointed bays from wall shafts; corridor a run of narrow bays across its width
    for (const [px, pz] of ribVault(R, -lw / 2, lw / 2, -ld, 0, lh - 3.0, 3.0, 1, 2, { web: "#ddd3bf", rib: "#a89b82" })) L.clear.push({ x0: px - 0.7, x1: px + 0.7, z0: pz - 0.7, z1: pz + 0.7 });
    const nb = Math.max(4, Math.round(cl / 3.6));
    ribVault(R, -cl / 2, cl / 2, C.z0, C.z1, up + ch - 1.9, 1.9, nb, 1, { web: "#ddd3bf", rib: "#a89b82", floorY: up, shafts: false });
    // broad flight up to the corridor level
    stairUp(pl, L, 0, -ld + up * 1.62, 3.8, up);
    for (const sx of [-1, 1]) { R.b.color("#b9ad96"); R.b.box(R.mat("limestone"), sx * 2.05 - 0.18, 0, -ld, sx * 2.05 + 0.18, up + 0.95, -ld + up * 1.62 + 0.2); boxL(R, sx * 2.05, -ld + up * 0.81 + 0.1, 0.36, up * 1.62 + 0.2, 0, up + 0.95); }
    // furnishings: long oak benches under the panelling, a case of law books, a notice board, iron lanterns
    const flags = new Set<string>(); prepare(L, e.feat ?? [], flags);
    const x = vx(s, L, text, flags), { F } = x; build(x, (e.feat ?? []).filter((f) => !/exterior|tower/.test(f.toLowerCase())));
    for (const sd of [-1, 1]) F.put(sd * (lw / 2 - 0.45), -ld * 0.45, 0.55, 2.6, sd * -Math.PI / 2, () => bench(R, 2.4, "#4a3323", true), 0.1);
    if (F.wallFree("left", -ld * 0.82, 0.7)) F.wall("left", -ld * 0.82, () => board(R, 0, 1.6, 1.2, 0.9, "cork", x.seed));
    F.put(lw / 2 - 0.5, -ld * 0.82, 0.7, 1.4, 0, () => vitrine(R, 1.2, 0.6, x.seed), 0.1);
    F.seal();
    const Fc = frameFor(R, C); for (const xx of [-cl / 2 + 6.5, cl / 2 - 6.5]) Fc.put(xx, -cw + 0.45, 2.4, 0.5, 0, () => bench(R, 2.2, "#4a3323", true), 0.1); Fc.seal();
    for (const z of [-ld * 0.25, -ld * 0.75]) pendant(R, 0, lh, z, 2.6, "lantern", 2.6, 10, "#ffd29a", "#2b2622");
    for (let i = 0; i < nb; i++) if (i % 2 === 0) pendant(R, -cl / 2 + (i + 0.5) * cl / nb, up + ch, (C.z0 + C.z1) / 2, 1.6, "lantern", 1.6, 7, "#ffd29a", "#2b2622");
    return { spawn: [0, 0, -2.2], title: "Entrance Hall" };
  },

  /** Industrial loft: painted brick, multi-pane steel sash, a riveted I-beam grid, columns, a steel stair up the east wall. */
  loft(s, list) {
    const { P, pl, R } = s, b = R.b, e = s.spec.entry ?? {}, text = entryText(s), W = 18, D = 15, H = 7.2, rise = 4.3, sw = 1.25;
    const L = pl.cell({ x0: -W / 2, z0: -D, x1: W / 2, z1: 0 }, "hall", "artstudio", H, { name: "Ground Floor", ext: "", ceil: { mat: "concrete", color: "#c9c5bb" }, ceilFeature: "plain", wall: { mat: "brick", color: "#a0522d" }, floor: { mat: "concrete", color: "#a9a59c" }, dado: null });
    pl.entry(L, -3, 2.2, 2.8);
    const sashes: ["n" | "w", number][] = [];
    for (const u of [-6.6, -2.2, 2.2]) { L.ops.n.push({ u, w: 3.2, y0: 1.0, y1: 5.2, r: 0.45 }); sashes.push(["n", u]); }
    for (const u of [-3.2, -8.2, -12.6]) { L.ops.w.push({ u, w: 3.0, y0: 1.0, y1: 5.2, r: 0.45 }); sashes.push(["w", u]); }
    const upper = list[0], rest = list.slice(1);
    roomDoors(s, L, rest, true, ["e"], [0.18], [5.0]);
    pl.render();
    for (const [sd, u] of sashes) onSide(R, L, sd, u, () => win(R, sd === "n" ? 3.2 : 3.0, 4.2, 1.0, { nx: 6, ny: 7, frame: "#2b2d2f", depth: 0.45, k: 0.95 }));
    // riveted I-beam grid under the slab: girders across x, beams along z
    b.color("#3a3d40");
    const ib = (p: [number, number, number], q: [number, number, number], d: number) => { b.beam(R.flat, [p[0], p[1] - d / 2, p[2]], [q[0], q[1] - d / 2, q[2]], 0.07, d); b.beam(R.flat, [p[0], p[1] - d + 0.03, p[2]], [q[0], q[1] - d + 0.03, q[2]], 0.26, 0.06, [0, 1, 0], "xXyY"); };
    for (const z of [-D / 3, -2 * D / 3]) ib([-W / 2, H, z], [W / 2, H, z], 0.55);
    for (let x0 = -W / 2 + 1.5; x0 < W / 2; x0 += 3.0) ib([x0, H - 0.55, -D], [x0, H - 0.55, 0], 0.3);
    // round steel columns on the grid
    for (const cx of [-W / 6, W / 6]) for (const z of [-D / 3, -2 * D / 3]) { b.color("#3a3d40"); b.cyl(R.flat, cx, 0, z, 0.15, H - 0.55, 10, { top: false }); b.cyl(R.flat, cx, 0, z, 0.28, 0.06, 10); circL(R, cx, z, 0.18, 0, H); L.clear.push({ x0: cx - 0.5, x1: cx + 0.5, z0: z - 0.5, z1: z + 0.5 }); }
    // steel stair up the east wall to a landing (the way up to the library)
    const sx = W / 2 - sw / 2 - 0.05, zs = -D + 2.0 + rise * 1.62;
    pl.P.theme.stair = { mat: "flat", color: "#3a3d40" }; pl.P.theme.metal = "#2b2d2f";
    stairUp(pl, L, sx, zs, sw, rise);
    const lx0 = W / 2 - 3.6;
    pl.gallery({ x0: lx0, z0: -D, x1: W / 2, z1: -D + 2.0 }, rise, [[lx0, -D, lx0, -D + 2.0], [lx0, -D + 2.0, W / 2 - sw - 0.05, -D + 2.0]]);
    if (upper) { pl.closed(L, "n", W / 2 - 1.8, upper.name.length > 26 ? upper.name.slice(0, 25) + "…" : upper.name, rise); R.exit([W / 2 - 1.8, rise, -D + 0.8], `Up to ${upper.name}`, upper.id, 1.2); }
    // the shop floor: heavy benches, a pegboard, machines inside yellow safety lines
    const flags = new Set<string>(); prepare(L, e.feat ?? [], flags);
    const x = vx(s, L, text, flags), { F } = x; build(x, (e.feat ?? []).filter((f) => !/i-beam|sash/.test(f.toLowerCase())));
    for (const [px, pz] of [[-4.2, -4.2], [-4.2, -9.0], [1.0, -6.6]] as [number, number][]) F.put(px, pz, 3.0, 1.4, 0, () => { table(R, 2.8, 1.0, 0.92, "#8a6a45", { solid: true, top: "#c9a271" }); R.b.color("#5a5f63"); R.b.box(R.flat, -1.2, 0.92, -0.3, -0.7, 1.12, 0.2); for (const q of [-0.9, 0.9]) R.b.at(q, 0, 0.8, Math.PI, () => stool(R, 0.7)); }, 0.4);
    F.put(-W / 2 + 1.0, -D + 1.2, 1.6, 1.2, 0, () => { R.b.color("#d9d6cf"); R.b.box(R.flat, -0.75, 0, -0.55, 0.75, 1.0, 0.55, "xXYzZ"); R.b.color("#2b2d2f"); R.b.box(R.flat, -0.7, 1.0, -0.5, 0.7, 1.15, 0.5, "xXYzZ"); boxL(R, 0, 0, 1.5, 1.1, 0, 1.15); }, 0.2);
    F.run(() => { for (const [x0, z0, x1, z1] of [[-W / 2 + 0.1, -D + 0.1, -W / 2 + 2.0, -D + 2.3]] as [number, number, number, number][]) { rug(R, x0, z0, x1, z0 + 0.08, "#d9b12a", undefined, 0, "decal"); rug(R, x0, z1 - 0.08, x1, z1, "#d9b12a", undefined, 0, "decal"); rug(R, x1 - 0.08, z0, x1, z1, "#d9b12a", undefined, 0, "decal"); } });
    if (F.wallFree("left", -D * 0.5, 1.2, 2.4)) F.wall("left", -D * 0.5, () => board(R, 0, 1.6, 2.2, 1.1, "white", x.seed));
    F.seal();
    for (const cx of [-W / 3, 0, W / 3]) for (const z of [-D / 6, -D / 2, -5 * D / 6]) pendant(R, cx, H - 0.55, z, 1.4, "shade", 2.2, 9, "#fff0d8", "#2f4a3a");
    return { spawn: [-3, 0, -2.2], title: "Ground Floor" };
  },

  /** Classical foyer: wide and shallow, marble and coffers, columns, three pairs of tall doors into the hall. */
  foyer(s, list) {
    const { P, pl, R } = s, e = s.spec.entry ?? {}, text = entryText(s), W = 20, D = 9.5, H = 5.8;
    const t = P.theme; t.columns = "round"; t.crown = true;
    const c = pl.cell({ x0: -W / 2, z0: -D, x1: W / 2, z1: 0 }, "lobby", "lobby", H, { name: "Foyer", ext: "s", ceilFeature: "coffers", wall: { mat: "flat", color: "#e8e2d6" }, floor: { mat: "marble", color: "#ddd6c8" }, dado: { h: 1.1, mat: "marble", color: "#b9b2a6" } });
    pl.entry(c, 0, 2.4, 3.35); // the restored 11-foot doors
    const target = list[0];
    for (const u of [-6.5, 0, 6.5]) { c.ops.n.push({ u, w: 2.0, y0: 0, y1: 2.9, r: 0.3 }); c.clear.push({ x0: u - 1.4, x1: u + 1.4, z0: -D, z1: -D + 1.6 }); }
    pl.render();
    for (const u of [-6.5, 0, 6.5]) { onSide(R, c, "n", u, () => { door(R, 2.0, 2.9, { color: "#5a3a24", frame: "#3a2616", double: true }); const lb = R.label(target ? "AUDITORIUM" : "HALL", { font: "serif", px: 34, ink: "#3a2c18", bg: "#e8e2d6" }); R.sign(lb, 0, 3.25, 0.04, 0.2); }); if (target) R.exit([u, 0, -D + 0.75], `Enter ${target.name.replace(/\s*\(.*\)\s*$/, "")}`, target.id, 1.25); }
    const cols: [number, number][] = [[-2.7, -3.2], [2.7, -3.2], [-2.7, -6.4], [2.7, -6.4], [-7.6, -4.8], [7.6, -4.8]];
    for (const [cx, cz] of cols) { colm(R, P, cx, cz, H); c.clear.push({ x0: cx - 0.7, x1: cx + 0.7, z0: cz - 0.7, z1: cz + 0.7 }); }
    const flags = new Set<string>(); prepare(c, e.feat ?? [], flags);
    const x = vx(s, c, text, flags), { F } = x; build(x, e.feat ?? []);
    F.put(-W / 2 + 1.0, -D / 2, 0.9, 2.8, 0, () => { counter(R, 0.8, 2.6, 1.1, "#5a3a24", "#d9cfbf", "grain"); }, 0.1);
    F.put(W / 2 - 0.5, -D / 2, 0.55, 2.6, -Math.PI / 2, () => bench(R, 2.4, "#5a3a24", true), 0.1);
    for (const u of [-3.2, 3.2]) if (F.wallFree("entry", u, 0.7, 2.4)) F.wall("entry", u, () => board(R, 0, 1.6, 1.0, 1.4, "cork", x.seed + (u | 0)));
    F.wall("back", 3.25, () => plaque(R, [[(s.spec.name ?? "Hall").toUpperCase(), 1.1], P.year ? `${P.year}` : ""].filter(Boolean) as any, 0, 1.7, 0.5, { font: "serif", px: 40, ink: "#3a2c18", bg: "#d9cfbf" }, "#8a6a3a"));
    F.seal();
    for (const u of [-8, 0, 8]) pendant(R, u, H, -D / 2, 1.4, "globe", 2.6, 10, "#ffe2b8", "#b8924e");
    return { spawn: [0, 0, -1.4], title: "Foyer" };
  },
};
void segL; void lowTable; void bookcase; void painting;
