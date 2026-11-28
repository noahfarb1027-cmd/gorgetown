/**
 * Entrance signatures (signature.ts `Sig`) for spec'd entrances that read as plain boxes in the contact sheets:
 *   riley   — Riley-Robb Hall (1062): 1956 stripped-classical hall in grey veined marble with fluted pilasters, dark
 *             terrazzo edged in dark marble, white coffered ceiling, original brass light boxes; the corridor beyond
 *   dickson — Clara Dickson Hall (3018): Colonial Revival residence corridor — painted panelled wainscot, chair rail,
 *             cornice, six-panel doors with transoms, a runner, brass sconces, the mid-corridor floor lounge opening off it
 *   savage  — Savage Hall (2032): 1948 SOM teaching-lab corridor lobby — glazed tile, terrazzo with metal strips,
 *             school-globe pendants, recessed display case, wall clock, a lab seen through its open glazed doors
 *   olin    — Olin Hall (2024): 1942 Art Moderne (Shreve, Lamb & Harmon) — the first-floor "heart area" student lounge
 *             the twin west doors open into: terrazzo racetrack border, dark stone wainscot with aluminium speed lines,
 *             a lit ceiling cove, glass-block panels flanking the opening to the L-plan corridor, a benzene-ring frieze
 *             for the chemical engineers, and the 2020s lounge (sofa groups, study tables, a counter with stools)
 * Each one models what its spec text says (data/interiors/<fac>.json) and adds a view into the next space.
 */
import type { Room } from "../kit/room";
import { put, door, rect, sill, plaque, bench, sofa, table, chair, rug, fireplace, deskLamp, pendant, sconce, boxL, segL, counter, type Surf, type Col } from "../kit/parts";
import { lowTable, plant, painting, labBench, circL, stool } from "../kit/furniture";
import type { Cell } from "./plan";
import type { VX } from "./vocab";
import type { Sig } from "./signature";

/** A walk-through opening in a cell wall (call from `prep`, before render). */
function opening(c: Cell, side: "n" | "w" | "e", u: number, w: number, h: number) {
  c.ops[side].push({ u, w, y1: h, r: 0.3, walk: true });
  c.clear.push(side === "n" ? { x0: u - w / 2 - 0.5, x1: u + w / 2 + 0.5, z0: c.z0, z1: c.z0 + 2.4 } : side === "w" ? { x0: c.x0, x1: c.x0 + 2.2, z0: u - w / 2 - 0.5, z1: u + w / 2 + 0.5 } : { x0: c.x1 - 2.2, x1: c.x1, z0: u - w / 2 - 0.5, z1: u + w / 2 + 0.5 });
}

/** Spans of a side wall (local x about the wall point `mid`, ±L/2) left free by walk-through openings. */
function spans(c: Cell, side: "w" | "e", mid: number, L: number): [number, number][] {
  const cuts = c.ops[side].filter((o) => o.walk).map((o) => { const a = side === "w" ? mid - o.u : o.u - mid; return [a - o.w / 2 - 0.12, a + o.w / 2 + 0.12] as [number, number]; }).sort((p, q) => p[0] - q[0]);
  const out: [number, number][] = []; let x = -L / 2;
  for (const [a, b] of cuts) { if (a > x) out.push([x, a]); x = Math.max(x, b); }
  if (x < L / 2) out.push([x, L / 2]); return out;
}

/** Light that pools: the bake lamp + a soft halo at the fixture. */
function pool(R: Room, x: number, y: number, z: number, k: number, range: number, col: Col = "#ffd9a8", halo = 0.7) {
  R.lamp([x, y, z], col, k, range, { size: 0.5, day: 0.45 }); R.halo(x, y, z, [1, 0.8, 0.55], halo);
}

// ───────────────────────── Riley-Robb Hall (1062) ─────────────────────────
const MARBLE = "#a6a5a0", DARKM = "#3a3938", BRASS = "#b08d57";
export const RILEY: Sig = {
  id: "riley", size: [12, 9.5, 4.2], lights: true,
  prep(c) {
    c.wall = { mat: "marble", color: MARBLE }; c.dado = null; c.floor = { mat: "terrazzo", color: "#5a5856" };
    c.ceil = { mat: "flat", color: "#f2f0ea" }; c.ceilFeature = "coffers"; c.ext = "s";
    opening(c, "n", 0, 2.6, 2.9);
  },
  build(x) {
    const { R, c } = x, b = R.b, f = R.flat, w = c.x1 - c.x0, d = c.z1 - c.z0, h = c.h;
    // dark marble border round the terrazzo, metal divider strips in a grid
    b.color(DARKM); for (const [x0, z0, x1, z1] of [[c.x0, c.z0, c.x1, c.z0 + 0.45], [c.x0, c.z1 - 0.45, c.x1, c.z1], [c.x0, c.z0, c.x0 + 0.45, c.z1], [c.x1 - 0.45, c.z0, c.x1, c.z1]]) b.box(R.mat("decal"), x0, 0, z0, x1, 0.004, z1, "Y");
    b.color("#9a8a6a"); for (let u = c.x0 + 0.45 + 1.85; u < c.x1 - 0.5; u += 1.85) b.box(R.mat("decal"), u - 0.008, 0, c.z0 + 0.45, u + 0.008, 0.005, c.z1 - 0.45, "Y");
    for (let v = c.z0 + 0.45 + 1.85; v < c.z1 - 0.5; v += 1.85) b.box(R.mat("decal"), c.x0 + 0.45, 0, v - 0.008, c.x1 - 0.45, 0.005, v + 0.008, "Y");
    // fluted pilasters (no base, no capital) on the side walls and flanking the north opening, dark marble base course
    const pil = (px: number, pz: number, ry: number) => b.at(px, 0, pz, ry, () => {
      b.color("#b7b6b1"); b.box(R.mat("marble"), -0.32, 0, 0, 0.32, h, 0.12, "xXZ");
      b.color("#8d8c87"); for (let k = 0; k < 5; k++) { const u = -0.24 + k * 0.12; b.box(f, u - 0.018, 0.25, 0.12, u + 0.018, h - 0.25, 0.126, "xXZ"); }
      boxL(R, 0, 0.06, 0.64, 0.12, 0, h);
    });
    for (let z = c.z1 - 2.2; z > c.z0 + 1; z -= 2.4) { pil(c.x0, z, Math.PI / 2); pil(c.x1, z, -Math.PI / 2); }
    for (const u of [-2.0, 2.0]) pil(u, c.z0, 0);
    b.color(DARKM); for (const s of ["w", "e"] as const) put(R, c, s, c.z1 - d / 2, () => b.box(R.mat("marble"), -d / 2, 0, 0, d / 2, 0.14, 0.02, "yYZ"));
    for (const u of [-w / 2 + (w / 2 - 1.3) / 2, w / 2 - (w / 2 - 1.3) / 2]) put(R, c, "n", u, () => b.box(R.mat("marble"), -(w / 2 - 1.3) / 2, 0, 0, (w / 2 - 1.3) / 2, 0.14, 0.02, "yYZ"));
    // the opening north: dark-veined marble surround, aluminium-framed glazed doors folded back
    put(R, c, "n", 0, () => { b.color("#4a4846"); b.box(R.mat("marble"), -1.6, 0, 0, -1.3, 3.2, 0.06, "xXZ"); b.box(R.mat("marble"), 1.3, 0, 0, 1.6, 3.2, 0.06, "xXZ"); b.box(R.mat("marble"), -1.6, 2.9, 0, 1.6, 3.2, 0.06, "yYZ"); door(R, 2.6, 2.9, { open: true, frame: "#c9ccce" }); });
    // brass light boxes set in the coffers (two rows), and a brass directory board
    const lights: [number, number][] = [];
    for (const lx of [-w / 4, w / 4]) for (const lz of [c.z1 - d * 0.25, c.z1 - d * 0.6]) lights.push([lx, lz]);
    lights.push([0, c.z1 - d * 0.42]);
    for (const [lx, lz] of lights) { const yb = h - 0.5; b.color(BRASS); for (const sx of [-0.3, 0.3]) b.box(f, lx + sx - 0.01, yb, lz - 0.01, lx + sx + 0.01, h, lz + 0.01, "xXzZ"); b.box(R.mat("polish"), lx - 0.45, yb, lz - 0.3, lx + 0.45, yb + 0.12, lz + 0.3, "xXzZyY"); b.occ = false; b.glow([2.2, 1.8, 1.2], [2.8, 2.2, 1.45]); b.box(f, lx - 0.39, yb - 0.005, lz - 0.24, lx + 0.39, yb, lz + 0.24, "y"); b.glow(null); b.occ = true; pool(R, lx, yb - 0.25, lz, 3.4, 9, "#ffe0b0", 0.9); }
    put(R, c, "w", c.z1 - d * 0.42, () => { b.color(BRASS); b.box(R.mat("polish"), -0.95, 1.05, 0, 0.95, 2.35, 0.05, "xXyYZ"); plaque(R, [["RILEY-ROBB HALL", 1.1], ["Biological & Environmental Engineering", 0.62], ["Offices 100–140  →", 0.62], ["Laboratories 200–260  ↑", 0.62], ["Lecture Room 125  ←", 0.62]], 0, 1.7, 1.1, { font: "sans", px: 34, ink: "#f2efe6", bg: "#26282a", gap: 0.5 }, null); });
    put(R, c, "e", c.z1 - d * 0.42, () => { painting(R, 0, 1.75, 1.0, 1956, { kind: "landscape", aspect: 1.6, frame: BRASS }); });
    // two mid-century benches facing across the hall
    for (const s of [-1, 1]) b.at(s * (w / 2 - 0.55), 0, c.z1 - d * 0.62, s > 0 ? -Math.PI / 2 : Math.PI / 2, () => bench(R, 1.8, "#7a5a3c", false));
    vista(R, c, { len: 13, wid: 3.0, h: 3.1, floor: { mat: "terrazzo", color: "#6a6866" }, wall: { mat: "flat", color: "#e4e2dc" }, dado: { mat: "marble", color: "#8f8e89", h: 1.1 }, lamp: "bar", doors: ["101", "103 Seminar", "105", "107", "109", "111"], end: true });
  },
};

// ───────────────────────── Clara Dickson Hall (3018) ─────────────────────────
const CREAM = "#efe5cf", TRIM = "#f6f3ea";
export const DICKSON: Sig = {
  id: "dickson", lights: true,
  prep(c) {
    c.wall = { mat: "flat", color: CREAM }; c.dado = { h: 0.95, mat: "flat", color: TRIM }; c.floor = { mat: "planks", color: "#8a5e38" };
    c.ceil = { mat: "flat", color: "#f7f4ec" }; c.ceilFeature = "plain"; c.ext = "sn";
    opening(c, "w", -(c.z1 - c.z0) * 0.5, 2.6, 2.75);
  },
  build(x) {
    const { R, c, F } = x, b = R.b, f = R.flat, d = c.z1 - c.z0, mz = c.z1 - d * 0.5;
    // Colonial Revival trim: raised panels in the painted wainscot, chair rail, cornice, door casings with transoms
    for (const s of ["w", "e"] as const) put(R, c, s, mz, () => {
      const busy = (u: number) => (s === "w" ? c.ops.w : c.ops.e).some((o) => o.walk && Math.abs(o.u - (s === "w" ? mz - u : mz + u)) < o.w / 2 + 0.45);
      b.color("#e6e0d0"); for (let u = -d / 2 + 0.6; u < d / 2 - 0.6; u += 1.0) if (!busy(u)) b.box(f, u - 0.36, 0.2, 0, u + 0.36, 0.78, 0.012, "xXyYZ");
      for (const [a, e] of spans(c, s, mz, d)) { b.color(TRIM); b.box(f, a, 0.93, 0, e, 1.0, 0.04, "xXyYZ"); b.color("#5a3e28"); b.box(f, a, 0, 0, e, 0.12, 0.018, "xXyYZ"); }
      b.color(TRIM); b.box(f, -d / 2, c.h - 0.18, 0, d / 2, c.h, 0.12, "yZ");
    });
    F.run(() => rug(R, -0.65, -d + 0.4, 0.65, -0.6, "#7a2e2a", "#c9a35a"));
    const doors: [string, number][] = [];
    for (let z = c.z1 - 3.2, k = 0; z > c.z0 + 1.2; z -= 3.6, k++) for (const s of ["w", "e"] as const) { if (s === "w" && Math.abs(z - mz) < 2.6) continue; doors.push([s, z]); void k; }
    doors.forEach(([s, z], i) => put(R, c, s, z, () => {
      if ((s === "w" ? c.ops.w : c.ops.e).some((o) => Math.abs(o.u - z) < o.w / 2 + 0.9) || c.doors.some((q) => q.side === s && Math.abs(q.u - z) < 1.5)) return;
      b.color(TRIM); b.box(f, -0.62, 0, 0, -0.5, 2.62, 0.05, "xXZ"); b.box(f, 0.5, 0, 0, 0.62, 2.62, 0.05, "xXZ"); b.box(f, -0.66, 2.62, 0, 0.66, 2.76, 0.07, "yYZ");
      b.color("#f1ede2"); b.box(f, -0.5, 0, 0.01, 0.5, 2.15, 0.035, "Z");
      b.color("#ddd6c4"); for (const py of [0.25, 0.95, 1.55]) for (const px of [-0.22, 0.22]) b.box(f, px - 0.17, py, 0.035, px + 0.17, py + (py > 1 ? 0.48 : 0.58), 0.04, "xXyYZ");
      b.color("#b08d57"); b.box(f, 0.36, 1.0, 0.035, 0.42, 1.1, 0.08, "xXyYZ"); b.occ = false; b.glow([1.1, 1.15, 1.1], [0.5, 0.45, 0.35]); b.box(f, -0.48, 2.2, 0.01, 0.48, 2.58, 0.02, "Z"); b.glow(null); b.occ = true;
      b.at(0, 0, 0.012, 0, () => plaque(R, String(101 + i * 2), 0, 1.75, 0.09, { font: "serif", px: 30, ink: "#2a241c", bg: "#e8dcc0" }, null));
    }));
    // brass sconces between the doors: pools of warm light along the walls
    for (let z = c.z1 - 1.6; z > c.z0 + 1; z -= 3.6) for (const s of ["w", "e"] as const) if (!(s === "w" && Math.abs(z - mz) < 2)) put(R, c, s, z, () => { b.color("#b08d57"); b.box(f, -0.04, 1.85, 0, 0.04, 2.05, 0.14, "xXyYZ"); b.occ = false; b.glow([2.2, 1.8, 1.2], [2.8, 2.2, 1.4]); b.cyl(f, 0, 2.05, 0.16, 0.07, 0.16, 8, { r1: 0.09 }); b.glow(null); b.occ = true; const p = b.world(0, 2.12, 0.22); R.lamp(p, "#ffd9a8", 0.9, 4.2, { size: 0.35, day: 0.35 }); R.halo(p[0], p[1], p[2], [1, 0.8, 0.55], 0.55); });
    for (let z = c.z1 - 3.4; z > c.z0 + 1; z -= 7.2) { b.color(TRIM); b.cyl(f, 0, c.h - 0.04, z, 0.2, 0.04, 12); b.occ = false; b.glow([1.9, 1.75, 1.45], [2.4, 2.1, 1.6]); b.lathe(f, [[0.01, c.h - 0.04], [0.17, c.h - 0.06], [0.16, c.h - 0.22], [0.01, c.h - 0.26]], 10); b.glow(null); b.occ = true; pool(R, 0, c.h - 0.4, z, 1.6, 6, "#fff0d8", 0.6); }
    // the floor lounge: a cased opening with a fanlight transom off the corridor's west side
    put(R, c, "w", mz, () => { b.color(TRIM); b.box(f, -1.5, 0, 0, -1.3, 2.75, 0.06, "xXZ"); b.box(f, 1.3, 0, 0, 1.5, 2.75, 0.06, "xXZ"); b.box(f, -1.55, 2.75, 0, 1.55, 2.95, 0.09, "yYZ"); b.color("#d8cdb4"); b.box(f, -0.12, 2.78, 0.09, 0.12, 2.98, 0.11, "xXZ"); });
    const L = { x0: c.x0 - 0.3 - 6.0, z0: mz - 3.2, x1: c.x0 - 0.3, z1: mz + 3.2 };
    sill(R, c.x0 - 0.3, mz - 1.3, c.x0, mz + 1.3, { mat: "planks", color: "#8a5e38" });
    rect(R, { ...L, h: c.h, wall: { mat: "flat", color: "#dfe6dc" }, floor: { mat: "carpet", color: "#3d4f5c" }, ceil: { mat: "flat", color: "#f7f4ec" }, dado: { h: 0.95, mat: "flat", color: TRIM }, e: [{ u: mz, w: 2.6, y1: 2.75, walk: true }], w: [{ u: mz - 1.6, w: 1.3, y0: 0.8, y1: 2.5 }, { u: mz + 1.6, w: 1.3, y0: 0.8, y1: 2.5 }], reveal: 0.3 });
    for (const u of [mz - 1.6, mz + 1.6]) put(R, L, "w", u, () => winD(R, 1.3, 1.7, 0.8));
    put(R, L, "n", L.x0 + 2.2, () => { fireplace(R, 1.5, 1.15, { mat: "marble", color: "#e6ddd0" }, 0); });
    put(R, L, "s", L.x0 + 2.2, () => { painting(R, 0, 1.7, 0.8, 3018, { kind: "landscape", aspect: 1.4, frame: "#8a6a3a" }); });
    b.at(L.x0 + 2.6, 0, mz, Math.PI / 2, () => sofa(R, 2.2, "#7a2e2a")); b.at(L.x0 + 3.8, 0, mz, 0, () => lowTable(R, 0.6, 1.1, "#5a3a22"));
    for (const dz of [-1.6, 1.6]) b.at(L.x0 + 4.4, 0, mz + dz * 0.9, -Math.PI / 2 + Math.sign(dz) * 0.4, () => { sofa(R, 0.95, "#c9a35a"); circL(R, 0, 0, 0.62, 0, 1.0); }); // turned armchairs: a round solid covers the turned box
    b.at(L.x0 + 1.0, 0, mz - 2.5, 0, () => { table(R, 0.9, 0.9, 0.75, "#5a3a22"); deskLamp(R, 0.2, 0.75, 0.1, 0.6, "#e8dcc0"); b.at(0, 0, 0.65, Math.PI, () => chair(R, "#5a3a22", "#7a2e2a")); });
    b.at(L.x1 - 0.7, 0, L.z0 + 0.6, 0, () => plant(R, 1.4, 18)); R.space.box(L.x1 - 2.15, L.z0, L.x1, mz - 1.35, 0, 1.0); // armchair + plant corner: one solid (no slot between them)
    pool(R, L.x0 + 3, c.h - 0.5, mz, 1.8, 7, "#ffe2b8", 0.7); b.color("#b08d57"); b.cyl(f, L.x0 + 3, c.h - 0.4, mz, 0.02, 0.4, 6); b.occ = false; b.glow([2.2, 1.8, 1.2], [2.8, 2.2, 1.4]); b.lathe(f, [[0.01, 0], [0.22, 0.06], [0.2, 0.2], [0.01, 0.22]].map(([r, y]) => [r, c.h - 0.62 + y] as [number, number]), 10); b.glow(null); b.occ = true;
    const lb = R.label([["Floor Lounge", 1]], { font: "serif", px: 32, ink: "#2a241c", bg: "#e8dcc0" }); put(R, c, "w", mz + 1.9, () => R.sign(lb, 0, 2.3, 0.02, 0.16));
    put(R, c, "e", mz, () => { b.color("#5d4532"); b.box(f, -0.8, 1.0, 0, 0.8, 1.9, 0.03, "xXyYZ"); b.color("#b48a5a"); b.box(f, -0.74, 1.06, 0.03, 0.74, 1.84, 0.034, "Z"); for (let i = 0; i < 6; i++) { b.color(["#f3efe2", "#e9d98a", "#a8c8de", "#e8b0a0", "#bcd9a8", "#f6f3ea"][i]); b.box(f, -0.6 + (i % 3) * 0.45, 1.15 + ((i / 3) | 0) * 0.35, 0.034, -0.4 + (i % 3) * 0.45, 1.43 + ((i / 3) | 0) * 0.35, 0.04, "Z"); } plaque(R, "From your RAs", 0, 1.94, 0.08, { font: "sans", px: 26, ink: "#2a241c", bg: "#e9d98a" }, null); });
  },
};

// ───────────────────────── Savage Hall (2032) ─────────────────────────
export const SAVAGE: Sig = {
  id: "savage", lights: true,
  prep(c) {
    c.floor = { mat: "terrazzo", color: "#b9b2a4" }; c.ceil = { mat: "flat", color: "#f1efe9" }; c.ceilFeature = "plain"; c.ext = "sn";
    opening(c, "e", c.z1 - Math.min(7, (c.z1 - c.z0) * 0.3), 1.9, 2.4);
  },
  build(x) {
    const { R, c } = x, b = R.b, f = R.flat, d = c.z1 - c.z0, lz = c.z1 - Math.min(7, d * 0.3);
    R.o.pairs = 2;
    // brass divider strips across the terrazzo, aluminium handrail-height chair rail on the glazed tile
    b.color("#9a8a6a"); for (let z = c.z1 - 1.5; z > c.z0 + 0.5; z -= 1.5) b.box(R.mat("decal"), c.x0, 0, z - 0.008, c.x1, 0.005, z + 0.008, "Y");
    for (const s of ["w", "e"] as const) put(R, c, s, c.z1 - d / 2, () => { b.color("#c9ccce"); for (const [a, e] of spans(c, s, c.z1 - d / 2, d)) b.box(R.mat("polish"), a, 1.22, 0, e, 1.27, 0.03, "xXyYZ"); });
    // school-globe pendants down the corridor: real pools of light
    for (let z = c.z1 - 2.4; z > c.z0 + 1; z -= 4.2) { b.color("#3a3d40"); b.box(f, -0.012, c.h - 0.7, z - 0.012, 0.012, c.h, z + 0.012, "xXzZ"); b.occ = false; b.glow([2.0, 1.9, 1.7], [2.6, 2.3, 1.8]); b.at(0, c.h - 0.95, z, 0, () => b.lathe(f, [[0.01, 0], [0.13, 0.03], [0.18, 0.12], [0.15, 0.24], [0.06, 0.28], [0.01, 0.28]], 12)); b.glow(null); b.occ = true; pool(R, 0, c.h - 0.85, z, 2.0, 6.5, "#fff1dc", 0.7); }
    // recessed display case of instruments, a wall clock, a directory
    put(R, c, "w", c.z1 - d * 0.45, () => { b.color("#c9ccce"); b.box(f, -1.2, 0.9, 0, 1.2, 2.2, 0.06, "xXyYZ"); b.color("#2f3336"); b.box(f, -1.12, 0.98, 0.06, 1.12, 2.12, 0.07, "Z"); b.occ = false; b.glow([1.2, 1.2, 1.15], [0.9, 0.85, 0.7]); b.box(f, -1.1, 2.06, 0.07, 1.1, 2.1, 0.12, "y"); b.glow(null); b.occ = true;
      const cols = ["#b08d57", "#d9dcdc", "#3b7fb0", "#8a5a34", "#e8e2d6"]; for (let i = 0; i < 6; i++) { b.color(cols[i % 5]); b.box(f, -0.95 + i * 0.36, 1.0, 0.075, -0.75 + i * 0.36, 1.18 + (i % 3) * 0.12, 0.2, "xXyYZ"); }
      b.color("#c9ccce"); b.box(f, -1.1, 1.5, 0.07, 1.1, 1.52, 0.22, "yY"); for (let i = 0; i < 5; i++) { b.color(cols[(i + 2) % 5]); b.box(f, -0.9 + i * 0.42, 1.52, 0.1, -0.7 + i * 0.42, 1.72, 0.18, "xXyYZ"); }
      boxL(R, 0, 0.11, 2.4, 0.22, 0.85, 2.2); plaque(R, ["Nutrition through the years · Savage Hall 1948"], 0, 2.34, 0.12, { font: "sans", px: 26, ink: "#f2efe6", bg: "#2f3336" }, null); });
    put(R, c, "e", c.z1 - d * 0.5, () => { b.color("#1d1f21"); b.cyl(f, 0, 2.55, 0, 0.2, 0.05, 16, { top: true }); b.color("#f4f2ec"); b.cyl(f, 0, 2.55, 0.05, 0.18, 0.006, 16, { top: true, bot: false }); b.color("#1d1f21"); b.box(f, -0.008, 2.55, 0.058, 0.008, 2.68, 0.062, "Z"); b.box(f, -0.008, 2.55, 0.058, 0.09, 2.565, 0.062, "Z"); });
    put(R, c, "w", c.z1 - d * 0.62, () => plaque(R, [["SAVAGE HALL", 1.1], ["Division of Nutritional Sciences", 0.62], ["Classrooms 100 · 200", 0.62], ["Laboratories →", 0.62]], 0, 1.65, 0.85, { font: "sans", px: 32, ink: "#f2efe6", bg: "#26282a", gap: 0.5 }, "#c9ccce"));
    b.at(c.x0 + 0.5, 0, c.z1 - d * 0.75, Math.PI / 2, () => bench(R, 1.8, "#7a5a3c", false));
    // the open lab: glazed double doors folded back, benches and fume-hood light beyond
    put(R, c, "e", lz, () => door(R, 1.9, 2.4, { open: true, frame: "#c9ccce" }));
    const L = { x0: c.x1 + 0.3, z0: lz - 4.5, x1: c.x1 + 0.3 + 8, z1: lz + 4.5 };
    sill(R, c.x1, lz - 0.95, c.x1 + 0.3, lz + 0.95, { mat: "terrazzo", color: "#b9b2a4" });
    rect(R, { ...L, h: c.h, wall: { mat: "flat", color: "#e9ebe6" }, floor: { mat: "tile", color: "#cfd3cf" }, ceil: { mat: "acoustic", color: "#ecebe4" }, w: [{ u: lz, w: 1.9, y1: 2.4, walk: true }], e: [{ u: lz - 2.2, w: 2.4, y0: 0.9, y1: 2.6 }, { u: lz + 2.2, w: 2.4, y0: 0.9, y1: 2.6 }], reveal: 0.3 });
    for (const u of [lz - 2.2, lz + 2.2]) put(R, L, "e", u, () => winD(R, 2.4, 1.7, 0.9));
    for (const zz of [lz - 2.4, lz + 2.4]) b.at(L.x0 + 4.4, 0, zz, Math.PI / 2, () => labBench(R, 4.0, (zz * 7) | 0));
    for (const zz of [lz - 2.4, lz + 2.4]) for (let i = -1; i <= 1; i += 2) pool(R, L.x0 + 4.4, c.h - 0.4, zz + i * 1.2, 1.4, 5, "#f4f6ff", 0.35);
    for (const zz of [lz - 2.4, lz + 2.4]) b.at(L.x0 + 4.4, c.h, zz, 0, () => { b.color("#c9ccce"); b.box(f, -2.0, -0.08, -0.18, 2.0, 0, 0.18, "xXzZy"); b.occ = false; b.glow([2.0, 2.05, 2.1], [2.4, 2.45, 2.5]); b.box(f, -1.9, -0.085, -0.12, 1.9, -0.08, 0.12, "y"); b.glow(null); b.occ = true; });
  },
};

// ───────────────────────── Olin Hall (2024) ─────────────────────────
const ALU = "#c9ccce", STONE = "#4d4440", RED = "#b31b1b";
export const OLIN: Sig = {
  id: "olin", size: [14, 11, 3.9], lights: true, noProg: true,
  skip: /lounge|heart area|sofa|study table/,
  prep(c) {
    c.wall = { mat: "flat", color: "#ebe5d8" }; c.dado = { h: 1.15, mat: "marble", color: STONE }; c.floor = { mat: "terrazzo", color: "#cbc2b2" };
    c.ceil = { mat: "flat", color: "#f4f2ec" }; c.ceilFeature = "plain"; c.ext = "s";
    opening(c, "n", 0, 2.6, 2.8);
  },
  build(x) {
    const { R, c, F } = x, b = R.b, f = R.flat, w = c.x1 - c.x0, d = c.z1 - c.z0, h = c.h;
    R.o.pairs = 2;
    // terrazzo: a dark racetrack border with rounded ends inside an aluminium strip, the Moderne floor of the 1942 lobby
    b.color("#5a514b"); for (const [x0, z0, x1, z1] of [[c.x0 + 0.5, c.z0 + 0.5, c.x1 - 0.5, c.z0 + 0.9], [c.x0 + 0.5, c.z1 - 0.9, c.x1 - 0.5, c.z1 - 0.5], [c.x0 + 0.5, c.z0 + 0.9, c.x0 + 0.9, c.z1 - 0.9], [c.x1 - 0.9, c.z0 + 0.9, c.x1 - 0.5, c.z1 - 0.9]]) b.box(R.mat("decal"), x0, 0, z0, x1, 0.004, z1, "Y");
    b.color("#a9a39a"); for (const [x0, z0, x1, z1] of [[c.x0 + 1.05, c.z0 + 1.05, c.x1 - 1.05, c.z0 + 1.07], [c.x0 + 1.05, c.z1 - 1.07, c.x1 - 1.05, c.z1 - 1.05], [c.x0 + 1.05, c.z0 + 1.05, c.x0 + 1.07, c.z1 - 1.05], [c.x1 - 1.07, c.z0 + 1.05, c.x1 - 1.05, c.z1 - 1.05]]) b.box(R.mat("decal"), x0, 0, z0, x1, 0.005, z1, "Y");
    // aluminium speed lines above the stone wainscot, a polished cap on it
    for (const sd of ["w", "e", "n", "s"] as const) {
      const L = sd === "w" || sd === "e" ? d : w, mid = sd === "w" || sd === "e" ? c.z1 - d / 2 : 0;
      put(R, c, sd, mid, () => { const sp: [number, number][] = sd === "w" || sd === "e" ? spans(c, sd, mid, L) : sd === "n" ? [[-L / 2, -1.5], [1.5, L / 2]] : [[-L / 2, -1.2], [1.2, L / 2]]; // clear of the corridor opening / entry door
        for (const [a, e] of sp) { b.color(ALU); b.box(R.mat("polish"), a, 1.15, 0, e, 1.19, 0.035, "xXyYZ"); for (const y of [2.45, 2.56, 2.67]) b.box(R.mat("polish"), a, y, 0, e, y + 0.035, 0.02, "xXyYZ"); } });
    }
    // lit ceiling cove: a dropped soffit round the room with a glowing reveal toward the centre
    const cv = 0.55; b.color("#f4f2ec");
    b.box(f, c.x0, h - 0.32, c.z0, c.x1, h, c.z0 + cv, "yzZ"); b.box(f, c.x0, h - 0.32, c.z1 - cv, c.x1, h, c.z1, "yzZ");
    b.box(f, c.x0, h - 0.32, c.z0 + cv, c.x0 + cv, h, c.z1 - cv, "yxX"); b.box(f, c.x1 - cv, h - 0.32, c.z0 + cv, c.x1, h, c.z1 - cv, "yxX");
    b.occ = false; b.glow([2.1, 1.9, 1.6], [2.6, 2.3, 1.8]);
    b.box(f, c.x0 + cv, h - 0.06, c.z0 + cv, c.x1 - cv, h - 0.04, c.z0 + cv + 0.12, "y"); b.box(f, c.x0 + cv, h - 0.06, c.z1 - cv - 0.12, c.x1 - cv, h - 0.04, c.z1 - cv, "y");
    b.box(f, c.x0 + cv, h - 0.06, c.z0 + cv, c.x0 + cv + 0.12, h - 0.04, c.z1 - cv, "y"); b.box(f, c.x1 - cv - 0.12, h - 0.06, c.z0 + cv, c.x1 - cv, h - 0.04, c.z1 - cv, "y");
    b.glow(null); b.occ = true;
    for (const [px, pz] of [[c.x0 + 1, c.z0 + 1], [c.x1 - 1, c.z0 + 1], [c.x0 + 1, c.z1 - 1.5], [c.x1 - 1, c.z1 - 1.5]] as [number, number][]) R.lamp([px, h - 0.4, pz], "#ffe2b8", 1.2, 6, { size: 0.6, day: 0.4 });
    // the opening to the corridor: polished aluminium surround, glass-block panels either side, the name over it
    put(R, c, "n", 0, () => {
      b.color(ALU); b.box(R.mat("polish"), -1.45, 0, 0, -1.3, 2.95, 0.07, "xXZ"); b.box(R.mat("polish"), 1.3, 0, 0, 1.45, 2.95, 0.07, "xXZ"); b.box(R.mat("polish"), -1.45, 2.8, 0, 1.45, 2.95, 0.07, "yYZ");
      for (const sx of [-1, 1]) { b.occ = false; b.glow([1.5, 1.6, 1.7], [0.6, 0.6, 0.55]); b.color("#e6eef0"); b.box(R.mat("glassblock"), sx * 1.6, 0.2, 0, sx * 2.6, 2.6, 0.04, "Z"); b.glow(null); b.occ = true; b.color(ALU); b.box(f, sx * 1.55 - 0.03, 0.15, 0, sx * 1.55 + 0.03, 2.65, 0.06, "xXZ"); b.box(f, sx * 2.65 - 0.03, 0.15, 0, sx * 2.65 + 0.03, 2.65, 0.06, "xXZ"); }
      plaque(R, [["OLIN HALL", 1]], 0, 3.25, 0.42, { font: "sans", bold: true, px: 44, ink: "#e7e9ea", bg: "#3a3634", pad: 12 }, ALU);
    });
    // a frieze of benzene rings above the doors on both side walls (the Smith School of Chemical and Biomolecular Engineering)
    for (const sd of ["w", "e"] as const) put(R, c, sd, c.z1 - d / 2, () => {
      const r0 = 0.24, y0 = 3.15, n = Math.floor((d - 1.4) / (r0 * 1.8));
      for (let i = 0; i < n; i++) {
        const cx = -d / 2 + 0.7 + (i + 0.5) * ((d - 1.4) / n), cy = y0 + (i % 2 ? 0.12 : -0.12);
        b.color(i % 3 ? "#8c8f91" : RED);
        for (let k = 0; k < 6; k++) { const a0 = (k / 6) * Math.PI * 2 + Math.PI / 6, a1 = ((k + 1) / 6) * Math.PI * 2 + Math.PI / 6; b.beam(f, [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0, 0.02], [cx + Math.cos(a1) * r0, cy + Math.sin(a1) * r0, 0.02], 0.035, 0.02, [0, 0, 1]); }
        if (i % 3 === 0) { b.color("#8c8f91"); b.cyl(f, cx, cy, 0.0, r0 * 0.5, 0.02, 12, { top: true, bot: false }); }
      }
    });
    // the 2020s lounge: sofa groups on rugs, study tables with task lights, a counter with stools under a display
    const cols = [RED, "#3a3d40", "#2f6a7a"];
    for (const [px, pz, k] of [[-F.w * 0.24, -F.d * 0.38, 0], [F.w * 0.24, -F.d * 0.38, 1]] as [number, number, number][]) {
      F.run(() => rug(R, px - 1.7, pz - 1.5, px + 1.7, pz + 1.5, k ? "#4a5560" : "#6b3a34", "#c9ccce"));
      F.put(px, pz - 1.0, 2.3, 0.85, 0, () => sofa(R, 2.2, cols[k]), 0.05);
      F.put(px, pz + 0.15, 1.1, 0.6, 0, () => lowTable(R, 1.1, 0.55, "#e9e5dc"), 0.25);
      for (const q of [-1, 1]) F.put(px + q * 1.45, pz + 0.3, 0.95, 0.85, -q * Math.PI / 2, () => sofa(R, 0.9, cols[(k + 1 + (q > 0 ? 1 : 0)) % 3]), 0.05);
    }
    for (const px of [-F.w * 0.22, F.w * 0.22]) F.put(px, -F.d * 0.78, 2.0, 2.0, 0, () => { table(R, 1.8, 0.9, 0.75, "#d8d2c4"); for (const q of [-0.45, 0.45]) { R.b.at(q, 0, -0.75, 0, () => chair(R, "#3a3d40", "#3a3d40")); R.b.at(q, 0, 0.75, Math.PI, () => chair(R, "#3a3d40", RED)); } deskLamp(R, 0, 0.75, 0, 0.45, "#c9ccce"); }, 0.3);
    if (F.wallFree("right", -F.d * 0.5, 2.4)) {
      F.put(F.w / 2 - 0.45, -F.d * 0.5, 0.6, 3.2, 0, () => counter(R, 0.55, 3.0, 1.05, "#3a3634", "#e9e5dc"), 0.15);
      for (const q of [-1.0, 0, 1.0]) F.put(F.w / 2 - 1.05, -F.d * 0.5 + q, 0.45, 0.45, 0, () => stool(R, 0.72, "#2f3336", RED), 0.1);
    }
    F.put(-F.w / 2 + 0.6, -0.9, 0.9, 0.9, 0, () => plant(R, 1.5, 24), 0.1);
    F.seal();
    // linear pendants over the lounge groups
    for (const sx of [-1, 1]) for (const pz of [c.z1 - d * 0.38, c.z1 - d * 0.78]) { const px = sx * w * 0.24; pendant(R, px, h, pz, 1.1, "bar", 0, 1, "#fff1dc", "#3a3d40"); pool(R, px, h - 1.25, pz, 1.6, 6, "#fff1dc", 0.5); }
    vista(R, c, { len: 12, wid: 3.0, h: 3.2, floor: { mat: "terrazzo", color: "#c3baa9" }, wall: { mat: "flat", color: "#e6e1d6" }, dado: { mat: "marble", color: STONE, h: 1.15 }, lamp: "bar", doors: ["155", "165", "145 Offices", "Unit Ops Lab", "120", "Stairs"], end: true });
    R.fact("Olin Hall", "Built in 1942 for chemical engineering to designs by Shreve, Lamb & Harmon, the architects of the Empire State Building; its first floor was renovated as a student \"heart area\" lounge.");
  },
};

/** Glazed window in a wall opening (local wall frame), with daylight. */
function winD(R: Room, w: number, h: number, sillY: number) {
  const b = R.b, f = R.flat; b.glow([1.55, 1.75, 2.05], [0.035, 0.05, 0.1]); b.quad(f, [-w / 2, sillY, -0.25], [w / 2, sillY, -0.25], [w / 2, sillY + h, -0.25], [-w / 2, sillY + h, -0.25], undefined, 99); b.glow(null);
  b.color("#f3f0e8"); b.box(f, -0.03, sillY, -0.25, 0.03, sillY + h, -0.2, "xXZ"); b.box(f, -w / 2, sillY + h * 0.6 - 0.03, -0.25, w / 2, sillY + h * 0.6 + 0.03, -0.2, "yYZ"); b.box(f, -w / 2 - 0.04, sillY - 0.05, -0.25, w / 2 + 0.04, sillY, 0.05, "xXYZy");
  R.daylight([0, sillY + h / 2, -0.2], [0, 0, 1], w, h, 0.8, false);
}

/** The corridor seen through an opening in the cell's north wall: a real, walkable space with doors and lights. */
function vista(R: Room, c: Cell, o: { len: number; wid: number; h: number; floor: Surf; wall: Surf; dado?: { mat: string; color: Col; h: number }; lamp: string; doors: string[]; end: boolean }) {
  const b = R.b, z1 = c.z0 - 0.3, V = { x0: -o.wid / 2, z0: z1 - o.len, x1: o.wid / 2, z1 };
  sill(R, -1.3, z1, 1.3, c.z0, o.floor);
  rect(R, { ...V, h: o.h, wall: o.wall, floor: o.floor, ceil: { mat: "flat", color: "#f2f0ea" }, dado: o.dado, s: [{ u: 0, w: 2.6, y1: 2.9, walk: true }], n: o.end ? [{ u: 0, w: 1.6, y0: 0.9, y1: 2.6 }] : [], reveal: 0.3 });
  if (o.end) put(R, V, "n", 0, () => winD(R, 1.6, 1.7, 0.9));
  o.doors.forEach((lb, i) => { const s = i % 2 ? "e" : "w", z = z1 - 2.2 - Math.floor(i / 2) * 3.4; if (z < V.z0 + 1.2) return; put(R, V, s, z, () => door(R, 0.95, 2.13, { color: "#7a5a3c", frame: "#c9ccce", label: lb, glass: true })); });
  for (let z = z1 - 1.8; z > V.z0 + 0.8; z -= 3.6) pendant(R, 0, o.h, z, o.lamp === "bar" ? 1.2 : 0.5, o.lamp, 1.8, 6, "#fff1dc", "#c9ccce");
  void segL;
}
