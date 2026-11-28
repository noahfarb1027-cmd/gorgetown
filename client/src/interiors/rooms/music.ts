/**
 * Lincoln Hall (2008), Cornell's music building (data/interiors/2008.json), as signatures (signature.ts `Sig`):
 *   neylan  — Neylan Rehearsal Hall (B20): a double-height 2,850 sq ft rehearsal room for up to 100 — orchestra chairs
 *             and stands in arcs round a conductor's podium, percussion on a riser behind, a grand piano, timber
 *             diffusers and an acoustic curtain bank on the walls, acoustic clouds overhead, a staff-lined chalkboard
 *   gamelan — the two-storey gamelan room: a Javanese gamelan on a carpet (gong frame, kempul rack, bonang kettle-gong
 *             rows, saron and gender metallophones in red-and-gold frames, kendang drums), floor cushions, a shoe rack
 *   lincoln — the atrium entrance: a solid east wall of practice rooms (numbered doors with vision panels) and
 *             instrument lockers, the department's concert board, a grand piano on the floor (study tables stay)
 */
import type { Room } from "../kit/room";
import { put, door, plaque, rug, chair, board, boxL, segL, pendant, type Col } from "../kit/parts";
import { circL, stool } from "../kit/furniture";
import type { VX } from "./vocab";
import type { Sig } from "./signature";

const RED = "#7a1f1f", GOLD = "#b8862b", BRONZE = "#a8823c", OAK = "#b08a5a";

/** Grand piano, keyboard toward +z, lid propped open (local frame; footprint 1.5 × 2.1). */
export function grandPiano(R: Room, color: Col = "#161412") {
  const b = R.b, f = R.flat;
  b.color(color);
  b.box(f, -0.75, 0.62, -1.0, 0.75, 0.98, 0.55, "xXyYzZ");
  b.box(f, -0.75, 0.62, -1.55, 0.2, 0.98, -1.0, "xXyYz"); b.box(f, -0.75, 0.62, -1.95, -0.25, 0.98, -1.55, "xXyYz");
  for (const [px, pz] of [[-0.62, 0.45], [0.62, 0.45], [-0.45, -1.7]] as [number, number][]) b.box(f, px - 0.05, 0, pz - 0.05, px + 0.05, 0.62, pz + 0.05, "xXzZ");
  b.beam(f, [0.72, 0.98, 0.5], [-0.3, 1.75, -1.2], 0.03, 0.03); // lid stick
  b.quad(f, [0.75, 0.98, 0.55], [0.75, 0.98, -1.0], [-0.3, 1.9, -1.4], [-0.35, 1.6, 0.4]);
  b.quad(f, [-0.35, 1.6, 0.4], [-0.3, 1.9, -1.4], [0.75, 0.98, -1.0], [0.75, 0.98, 0.55]);
  b.color("#f3f0e6"); b.box(f, -0.68, 0.72, 0.55, 0.68, 0.74, 0.72, "Y"); b.color("#1e1b19"); for (let i = 0; i < 38; i++) if (i % 7 !== 2 && i % 7 !== 6) b.box(f, -0.66 + i * 0.035, 0.74, 0.55, -0.645 + i * 0.035, 0.755, 0.64, "Y");
  b.color(color); b.box(f, -0.4, 0, 1.0, 0.4, 0.48, 1.3, "xXYzZ");
  boxL(R, 0, -0.3, 1.6, 2.4, 0, 1.0); boxL(R, 0, 1.15, 0.85, 0.35, 0, 0.5);
}

/** Chair with a music stand in front of it, facing +z. */
function player(R: Room, wood: Col, seat: Col) {
  chair(R, wood, seat); const b = R.b;
  b.color("#1d1d1f"); b.box(R.flat, -0.012, 0, 0.6, 0.012, 1.1, 0.624, "xXzZ"); b.box(R.flat, -0.24, 0.98, 0.56, 0.24, 1.3, 0.585, "zZ"); b.cyl(R.flat, 0, 0, 0.61, 0.18, 0.02, 8);
  boxL(R, 0, 0.32, 0.5, 1.05, 0, 1.3);
}

// ───────────────────────── Neylan Rehearsal Hall ─────────────────────────
export const NEYLAN: Sig = {
  id: "neylan", size: [18, 15, 7], noProg: true, lights: true,
  skip: /orchestra|music stand|100 seats|rehearsal|double-height/,
  prep(c) { c.floor = { mat: "planks", color: "#b9874f" }; c.wall = { mat: "flat", color: "#e9e1d2" }; c.dado = { h: 2.4, mat: "slats", color: "#a8794a" }; c.ceil = { mat: "acoustic", color: "#e9e7e0" }; c.ceilFeature = "plain"; c.ext = "we"; },
  build(x) {
    const { R, F, c } = x, b = R.b, f = R.flat, W = F.w, D = F.d, H = x.h;
    const zp = -D + 2.6;
    // conductor's podium + stand, the arcs of chairs facing it, percussion on a riser at the back of the arcs
    F.put(0, zp, 1.0, 1.0, 0, () => { b.color("#3a2a1c"); b.box(f, -0.5, 0, -0.5, 0.5, 0.22, 0.5, "xXYzZ"); b.color("#1d1d1f"); b.box(f, -0.015, 0.22, 0.32, 0.015, 1.3, 0.35, "xXzZ"); b.box(f, -0.35, 1.18, 0.28, 0.35, 1.45, 0.3, "zZ"); boxL(R, 0, 0, 1.0, 1.0, 0, 1.4); }, 0.3);
    for (const [r, a0] of [[2.6, 1.05], [3.9, 1.12], [5.2, 1.18], [6.5, 1.22]] as [number, number][]) {
      const n = Math.max(3, Math.floor((2 * a0 * r) / 1.0)) ;
      for (let i = 0; i <= n; i++) { const a = -a0 + (2 * a0 * i) / n; if (Math.abs(Math.abs(a) - 0.55) < 0.1) continue; // two aisles
        F.put(Math.sin(a) * r, zp + Math.cos(a) * r, 0.62, 0.62, a + Math.PI, () => player(R, "#2b2622", i % 4 ? "#3d3a36" : RED), 0.04); }
    }
    // percussion riser behind the arcs: timpani, a bass drum, a marimba
    const zr = Math.min(-1.0 - 3.2, zp + 8.2);
    for (const s of [-1, 1]) F.put(s * (W / 2 - 3.2), zr, 4.2, 2.2, 0, () => {
      b.color("#4a3a2c"); b.box(R.mat("planks"), -2.1, 0, -1.1, 2.1, 0.3, 1.1, "xXYzZ"); boxL(R, 0, 0, 4.2, 2.2, 0, 1.15);
      if (s < 0) for (const [tx, tr] of [[-1.2, 0.36], [-0.35, 0.33], [0.45, 0.3]] as [number, number][]) { b.color("#b07a3a"); b.cyl(R.mat("polish"), tx, 0.3, -0.2, tr, 0.55, 16, { r1: tr * 0.7 }); b.color("#efe9da"); b.cyl(f, tx, 0.85, -0.2, tr, 0.01, 16, { top: true, bot: false }); }
      else { b.color("#5a3a24"); b.box(f, -1.3, 0.3, -0.5, 1.3, 0.95, 0.0, "xXYzZ"); b.color("#8a4f2a"); for (let i = 0; i < 26; i++) b.box(f, -1.25 + i * 0.1, 0.95, -0.48 + (i % 7 === 2 || i % 7 === 6 ? 0.2 : 0), -1.17 + i * 0.1, 0.99, -0.02, "xXYzZ"); b.color("#efe9da"); b.cyl(f, 1.5, 0.3, 0.5, 0.42, 0.42, 16, { top: true }); }
    }, 0.2);
    F.put(-W / 2 + 2.4, zp + 1.0, 1.8, 2.6, Math.PI / 2, () => grandPiano(R), 0.3);
    // the back wall: a chalkboard ruled with staves behind the podium; diffusers + curtain bank on the side walls
    F.wall("back", 0, () => {
      board(R, 0, 1.7, 5.0, 1.3, "chalk", 21); b.occ = false; b.color("#e8e6df");
      for (let st = 0; st < 2; st++) for (let l = 0; l < 5; l++) { const y = 2.12 - st * 0.62 - l * 0.075; b.box(R.mat("decal"), -2.35, y - 0.004, 0.037, 2.35, y + 0.004, 0.039, "Z"); }
      b.occ = true;
      plaque(R, [["NEYLAN REHEARSAL HALL", 1]], 0, 3.0, 0.32, { font: "serif", px: 40, ink: "#2a241c", bg: "#e8dcc0" }, OAK);
    });
    const dif = (wh: "left" | "right", t: number, w: number) => F.wall(wh, t, () => { const n = Math.round(w / 0.16); for (let i = 0; i < n; i++) { const d = 0.06 + 0.18 * Math.abs(Math.sin(i * 2.7 + t)); b.color(i % 2 ? "#b8895a" : "#a77a4c"); b.box(R.mat("grain"), -w / 2 + i * 0.16, 2.6, 0, -w / 2 + i * 0.16 + 0.15, H - 0.8, d, "xXyYZ"); } });
    const cur = (wh: "left" | "right", t: number, w: number) => F.wall(wh, t, () => { b.color("#5e1d22"); const n = Math.round(w / 0.3); for (let i = 0; i < n; i++) b.box(f, -w / 2 + i * 0.3, 2.6, 0.04 + (i % 2) * 0.08, -w / 2 + i * 0.3 + 0.3, H - 0.5, 0.12 + (i % 2) * 0.08, "xXyYZ"); b.color("#2b2622"); b.box(f, -w / 2, H - 0.5, 0.0, w / 2, H - 0.4, 0.25, "yYZ"); });
    for (const t of [-D * 0.25, -D * 0.72]) { dif("left", t, 4.0); cur("right", t, 4.0); }
    // acoustic clouds + downlights between them
    F.run(() => {
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const cx = -W * 0.28 + i * W * 0.28, cz = -D * 0.3 - j * D * 0.4; b.color("#f1efe9"); b.box(f, cx - 2.2, H - 1.25, cz - 1.6, cx + 2.2, H - 1.1, cz + 1.6, "xXyYzZ"); b.color("#2b2622"); for (const [ox, oz] of [[-2, -1.4], [2, -1.4], [-2, 1.4], [2, 1.4]] as [number, number][]) b.box(f, cx + ox - 0.008, H - 1.1, cz + oz - 0.008, cx + ox + 0.008, H, cz + oz + 0.008, "xXzZ"); }
    });
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const lx = c.x0 + (i + 0.5) * (W / 4), lz = c.z1 - (j + 0.5) * (D / 3); pendant(R, lx, c.y + H, lz, 1.3, "disc", 0, 1, "#fff1dc", "#2b2622"); R.lamp([lx, c.y + H - 1.5, lz], "#fff1dc", 2.4, 9, { size: 0.8, down: 0.5 }); }
    F.seal();
    R.fact("Neylan Rehearsal Hall", "Lincoln Hall B20: a double-height 2,850 sq ft rehearsal room seating up to 100, part of the 2000 renovation and addition.");
  },
  spawn: () => [-1.2, 0, -2.0],
};

// ───────────────────────── the gamelan room ─────────────────────────
/** Carved red-and-gold frame, local x span ±w/2, depth d, height h (a box with a gilt top band). */
function frame(R: Room, w: number, d: number, h: number) {
  const b = R.b, f = R.flat;
  b.color(RED); b.box(f, -w / 2, 0, -d / 2, w / 2, h, d / 2, "xXYzZ");
  b.color(GOLD); b.box(f, -w / 2 - 0.02, h - 0.05, -d / 2 - 0.02, w / 2 + 0.02, h, d / 2 + 0.02, "xXzZ"); for (const s of [-1, 1]) b.box(f, s * w / 2 - 0.06, 0.08, -d / 2 - 0.01, s * w / 2 + 0.06, h - 0.08, d / 2 + 0.01, "xXzZ");
}
function saron(R: Room, keys = 7) {
  const b = R.b, w = keys * 0.14 + 0.2; frame(R, w, 0.42, 0.24);
  b.color(BRONZE); for (let i = 0; i < keys; i++) b.box(R.mat("polish"), -w / 2 + 0.12 + i * 0.14, 0.24, -0.15 + i * 0.01, -w / 2 + 0.24 + i * 0.14, 0.27, 0.15 - i * 0.01, "xXYzZ");
  boxL(R, 0, 0, w, 0.45, 0, 0.3);
}
function bonang(R: Room) {
  const b = R.b, w = 2.0; frame(R, w, 0.75, 0.36);
  b.color("#3a2a1c"); for (const z of [-0.18, 0.18]) b.box(R.flat, -w / 2 + 0.1, 0.36, z - 0.03, w / 2 - 0.1, 0.4, z + 0.03, "xXyYzZ");
  b.color(BRONZE); for (const z of [-0.18, 0.18]) for (let i = 0; i < 7; i++) { const px = -w / 2 + 0.2 + i * 0.265; b.cyl(R.mat("polish"), px, 0.4, z, 0.11, 0.09, 12, { r1: 0.1 }); b.cyl(R.mat("polish"), px, 0.49, z, 0.04, 0.04, 8); }
  boxL(R, 0, 0, w, 0.78, 0, 0.55);
}
function gender(R: Room) {
  const b = R.b, w = 1.5; frame(R, w, 0.5, 0.5);
  b.color("#c9c3b5"); for (let i = 0; i < 12; i++) b.cyl(R.flat, -w / 2 + 0.12 + i * 0.115, 0.08, 0.05, 0.035, 0.42, 6, { top: false });
  b.color(BRONZE); for (let i = 0; i < 12; i++) b.box(R.mat("polish"), -w / 2 + 0.08 + i * 0.115, 0.52, -0.16, -w / 2 + 0.17 + i * 0.115, 0.535, 0.14, "xXYzZ");
  boxL(R, 0, 0, w, 0.52, 0, 0.6);
}
function kendang(R: Room) {
  const b = R.b; b.color("#6b3a22"); b.box(R.flat, -0.4, 0, -0.18, 0.4, 0.32, 0.18, "xXYzZ");
  b.color("#8a5a34"); b.at(0, 0.5, 0, 0, () => b.beam(R.mat("grain"), [-0.38, 0, 0], [0.38, 0, 0], 0.32, 0.32)); b.color("#e8dcc0"); for (const s of [-1, 1]) b.box(R.flat, s * 0.38 - 0.01, 0.36, -0.14, s * 0.38 + 0.01, 0.64, 0.14, "xX");
  boxL(R, 0, 0, 0.85, 0.42, 0, 0.7);
}
const cushion = (R: Room, col: Col) => { R.b.color(col); R.b.box(R.flat, -0.24, 0, -0.24, 0.24, 0.1, 0.24, "xXYzZ"); };

export const GAMELAN: Sig = {
  id: "gamelan", size: [11, 9, 6.5], noProg: true,
  skip: /gamelan|gong|metallophone/,
  prep(c) { c.floor = { mat: "planks", color: "#8a5a34" }; c.wall = { mat: "flat", color: "#efe6d4" }; c.dado = { h: 1.0, mat: "grain", color: "#5a3a22" }; c.ceil = { mat: "flat", color: "#f1ece2" }; c.ceilFeature = "beams"; },
  build(x) {
    const { R, F } = x, b = R.b, W = F.w, D = F.d;
    F.run(() => rug(R, -W / 2 + 0.9, -D + 0.6, W / 2 - 0.9, -2.4, "#7a2a22", GOLD));
    // the big gongs (ageng + suwukan) at the back, the kempul row along the left wall
    F.put(0, -D + 0.75, 3.4, 0.9, 0, () => R.b.at(0, 0, 0, 0, () => uprightGongs(R, [0.5, 0.38])), 0.1);
    F.put(-W / 2 + 0.75, -D * 0.55, 3.6, 0.9, Math.PI / 2, () => uprightGongs(R, [0.25, 0.24, 0.23, 0.22, 0.21]), 0.1);
    // rows of instruments facing the entrance, a cushion behind each
    for (const [px, pz, k] of [[-2.0, -D + 2.6, 0], [0.4, -D + 2.6, 0], [2.6, -D + 2.6, 0], [-1.3, -D + 4.3, 1], [1.7, -D + 4.3, 1]] as [number, number, number][])
      F.put(px, pz, k ? 2.1 : 1.3, 1.2, 0, () => { if (k) bonang(R); else saron(R); R.b.at(0, 0, -0.65, 0, () => cushion(R, k ? "#c9a24a" : "#7a1f1f")); }, 0.12);
    for (const pz of [-D * 0.62, -D * 0.38]) F.put(W / 2 - 0.85, pz, 1.2, 1.6, -Math.PI / 2, () => { gender(R); R.b.at(0, 0, -0.6, 0, () => cushion(R, "#c9a24a")); }, 0.12);
    F.put(0, -D + 5.9, 0.9, 1.1, 0, () => { kendang(R); R.b.at(0, 0, -0.55, 0, () => cushion(R, "#7a1f1f")); }, 0.12);
    // shoes off at the door: a low rack, a batik hanging and the ensemble's name
    F.put(-W / 2 + 1.0, -1.0, 1.2, 0.4, 0, () => { b.color("#5a3a22"); b.box(R.flat, -0.6, 0, -0.18, 0.6, 0.4, 0.18, "xXYzZ"); for (let i = 0; i < 5; i++) { b.color(["#2b2622", "#b31b1b", "#e8e2d6", "#3b5f8a", "#2b2622"][i]); b.box(R.flat, -0.52 + i * 0.22, 0.4, -0.12, -0.36 + i * 0.22, 0.48, 0.12, "xXYzZ"); } boxL(R, 0, 0, 1.2, 0.4, 0, 0.5); }, 0.1);
    if (F.wallFree("right", -1.6, 1.0)) F.wall("right", -1.6, () => { b.color("#2a3a5a"); b.box(R.flat, -0.8, 1.2, 0, 0.8, 3.0, 0.02, "xXyYZ"); b.color(GOLD); for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) b.box(R.mat("decal"), -0.65 + i * 0.26, 1.35 + j * 0.42, 0.021, -0.5 + i * 0.26, 1.5 + j * 0.42, 0.023, "Z"); });
    F.wall("back", -W * 0.3, () => plaque(R, [["GAMELAN", 1], ["Cornell Gamelan Ensemble", 0.6]], 0, 3.2, 0.5, { font: "serif", px: 40, ink: "#f1e4c4", bg: RED }, GOLD));
    F.seal();
    R.fact("The gamelan room", "Lincoln Hall's two-storey gamelan room holds an Indonesian gamelan — tuned gongs, kettle-gong rows and bronze metallophones played together as one ensemble.");
    void circL; void stool; void segL;
  },
  spawn: () => [0, 0, -1.4],
};
/** An upright bronze gong in the local xy plane at z = 0: a flat face each side, a raised boss, a rim. */
function gongDisc(R: Room, cx: number, cy: number, r: number) {
  const b = R.b, m = R.mat("polish"), disc = (rr: number, z: number, nz: number) => b.grid(m, 20, 1, (u, v) => { const a = u * Math.PI * 2, q = rr * v; return [cx + Math.cos(a) * q, cy + Math.sin(a) * q, z, 0, 0, nz]; }, nz < 0);
  disc(r, 0.04, 1); disc(r, -0.04, -1); disc(r * 0.3, 0.1, 1);
  b.grid(m, 20, 1, (u, v) => { const a = u * Math.PI * 2; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, -0.04 + v * 0.08, Math.cos(a), Math.sin(a), 0]; }, true);
}
/** Gongs hanging upright in a carved frame along local x (they face ±z). */
function uprightGongs(R: Room, radii: number[]) {
  const b = R.b, f = R.flat, w = radii.reduce((a, r) => a + r * 2 + 0.2, 0.3), h = Math.max(...radii) * 2 + 0.7;
  b.color(RED); for (const s of [-1, 1]) b.box(f, s * w / 2 - 0.09, 0, -0.12, s * w / 2 + 0.09, h, 0.12, "xXYzZ");
  b.box(f, -w / 2 - 0.2, 0, -0.3, w / 2 + 0.2, 0.1, 0.3, "xXYzZ");
  b.color(GOLD); b.box(f, -w / 2 - 0.18, h, -0.1, w / 2 + 0.18, h + 0.16, 0.1, "xXyYzZ"); for (const s of [-1, 1]) b.cyl(f, s * (w / 2 + 0.1), h + 0.16, 0, 0.08, 0.2, 8, { r1: 0.02 });
  let x = -w / 2 + 0.15;
  for (const r of radii) {
    const cx = x + r + 0.1, cy = h - 0.15 - r; x += r * 2 + 0.2;
    b.color("#2b2622"); for (const s of [-1, 1]) b.beam(f, [cx + s * r * 0.45, h, 0], [cx + s * r * 0.35, cy + r * 0.9, 0], 0.012, 0.012);
    b.color(BRONZE); gongDisc(R, cx, cy, r);
  }
  boxL(R, 0, 0, w + 0.4, 0.6, 0, h);
}

// ───────────────────────── Lincoln Hall atrium ─────────────────────────
export const LINCOLN: Sig = {
  id: "lincoln",
  prep(c) { c.ext = c.ext.replace("e", ""); }, // the practice-room wall (east) is solid
  build(x) {
    const { R, F, c } = x, b = R.b;
    // the practice-room wall: whichever side wall has the most free ground-floor span takes numbered doors with
    // vision panels and instrument lockers between them
    const free = (wh: "left" | "right", t: number, hw: number) => F.wallFree(wh, t, hw, 2.4);
    for (const wh of ["right"] as const) {
      const spots: number[] = []; for (let t = -1.6; t > -F.d + 1.2; t -= 1.7) if (free(wh, t, 0.75)) spots.push(t);
      if (spots.length < 3) continue;
      spots.slice(0, 5).forEach((t, i) => {
        if (i % 2 === 0) F.wall(wh, t, () => { door(R, 0.95, 2.13, { color: "#8a5e38", frame: "#5a3a22", label: `Practice ${121 + i}` }); b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), 0.12, 1.2, 0.05, 0.3, 1.9, 0.06, "Z"); b.occ = true; segL(R, -0.6, 0.1, 0.6, 0.1, 0.2, 0, 2.2); });
        else F.wall(wh, t, () => { for (let k = 0; k < 4; k++) { b.color(k % 2 ? "#6d7478" : "#7a8286"); b.box(R.flat, -0.62 + k * 0.31, 0, 0, -0.33 + k * 0.31, 2.0, 0.5, "xXYZ"); b.color("#2b2622"); b.box(R.flat, -0.5 + k * 0.31, 1.0, 0.5, -0.45 + k * 0.31, 1.1, 0.52, "Z"); for (let v = 0; v < 6; v++) b.box(R.flat, -0.58 + k * 0.31, 1.5 + v * 0.04, 0.5, -0.38 + k * 0.31, 1.51 + v * 0.04, 0.505, "Z"); } boxL(R, 0, 0.26, 1.26, 0.52, 0, 2.0); });
      });
      break;
    }
    // the concert board
    for (const wh of ["back", "left", "right"] as const) {
      const t = wh === "back" ? F.w * 0.3 : -F.d * 0.5; if (!F.wallFree(wh, t, 1.0, 2.6)) continue;
      F.wall(wh, t, () => { board(R, 0, 1.6, 1.8, 1.1, "cork", 2008); plaque(R, [["DEPARTMENT OF MUSIC", 0.9], ["This week: Cornell Wind Symphony · Chamber", 0.55], ["Music Recital · Gamelan Encounter · Chorus", 0.55], ["Barnes Hall · Bailey Hall · Lincoln B20", 0.55]], 0, 2.42, 0.42, { font: "serif", px: 32, ink: "#2a241c", bg: "#efe6d0", gap: 0.4 }, null); });
      break;
    }
    // a grand piano on the atrium floor
    for (const [px, pz] of [[F.w * 0.2, -F.d * 0.55], [-F.w * 0.2, -F.d * 0.55], [F.w * 0.22, -F.d * 0.3], [0, -F.d * 0.42], [0, -F.d * 0.7]] as [number, number][])
      if (F.put(px, pz, 1.8, 2.6, Math.PI, () => grandPiano(R), 0.35)) break;
    void c;
  },
};
