/** McGraw Tower (fac 2010T): the stair shaft, the chimes playing cabin, and the belfry. */
import * as THREE from "three";
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { rect, put, door, win, plaque, segL, boxL, railing, bookcase, bench, board, pendant, archHead, beams, table, type Opening, type Surf } from "../kit/parts";

const CR = ["CENTRAL CAMPUS", "MCGRAW TOWER"];
const STEPS = 161, RISE = 0.19, RUN = 0.25, PER = 12, FH = PER * RISE, TOPY = STEPS * RISE;

export function towerStair(c: Ctx): InteriorHandle {
  const R = new Room({ people: false, id: "2010T:stair", title: "The 161 Steps", crumbs: CR, quality: c.quality, bg: "#0a0908", fog: ["#0a0908", 9, 44], ambDay: [0.3, 0.3, 0.3], ambNight: [0.06, 0.06, 0.08], tess: 0.7, aoDist: 1.4 });
  const b = R.b, HW = 2.6, C = 2.05, H = TOPY + 3.3, stone: Surf = { mat: "llenroc", color: "#c9c5ba" }, tread = R.mat("limestone");
  const S = { x0: -HW, z0: -HW, x1: HW, z1: HW };
  const nFl = Math.ceil(STEPS / PER), ops: Record<string, Opening[]> = { e: [], n: [], w: [], s: [{ u: 0, w: 1.3, y1: 2.3 }] };
  const sideOf = "enws";
  for (let k = 0; k < nFl; k++) ops[sideOf[k % 4]].push({ u: k % 4 === 3 ? 1.3 : 0, w: 0.45, y0: k * FH + 2.2, y1: k * FH + 4.0 });
  rect(R, { ...S, h: H, wall: stone, floor: { mat: "limestone", color: "#8f8a7c" }, ceil: { mat: "grain", color: "#4a3626" }, ...ops, reveal: 0.7 });
  put(R, S, "s", 0, () => door(R, 1.3, 2.3, { exit: true, color: "#4a3323", frame: "#3a2a1e", depth: 0.7 }));
  R.exit([0, 0, HW - 0.8], "Exit to Ho Plaza");
  for (let k = 0; k < nFl; k++) put(R, S, sideOf[k % 4], k % 4 === 3 ? 1.3 : 0, () => win(R, 0.45, 1.8, k * FH + 2.2, { depth: 0.7, nx: 1, ny: 1, frame: "#3a3d3c", k: 7, sun: false }));
  const corner: [number, number][] = [[C, C], [C, -C], [-C, -C], [-C, C]];
  let step = 0;
  for (let k = 0; k < nFl; k++) {
    const s = k % 4, a = corner[s], e = corner[(s + 1) % 4], dx = Math.sign(e[0] - a[0]), dz = Math.sign(e[1] - a[1]), n = Math.min(PER, STEPS - step), y0 = k * FH;
    const ax = a[0] + dx * 0.55, az = a[1] + dz * 0.55, run = n * RUN;
    b.at(ax, y0, az, Math.atan2(-dx, -dz), () => {
      for (let i = 0; i < n; i++) { b.color(i % 2 ? "#a39d8e" : "#aaa496"); b.box(tread, -0.55, (i + 1) * RISE - (k === 0 ? (i + 1) * RISE : 0.2), -(i + 1) * RUN, 0.55, (i + 1) * RISE, -i * RUN, k === 0 ? "xYZ" : "xyYZz"); }
      b.occ = false; b.color("#26221e");
      b.tube(R.flat, [-0.52, 1.0, 0], [-0.52, n * RISE + 1.0, -run], 0.028, 6);
      for (let i = 0; i <= n; i += 3) b.box(R.flat, -0.535, i * RISE, -i * RUN - 0.015, -0.505, i * RISE + 1.0, -i * RUN + 0.015, "xXzZ");
      b.occ = true;
      segL(R, -0.6, 0.02, -0.6, -run - 0.02, 0.1, -0.5, n * RISE + 1.15);
      // the first flight is a solid stone mass: close its back (reached by walking under the second flight), with a face
      if (k === 0) { b.color("#8f8a7c"); b.box(tread, -0.55, 0, -run - 0.001, 0.55, n * RISE, -run, "z"); boxL(R, 0, -run - 0.1, 1.1, 0.2, -0.5, n * RISE - 0.45); }
    });
    R.space.ramp(ax, az, y0, ax + dx * run, az + dz * run, y0 + n * RISE, 0.55);
    step += n;
    if (n === PER) { // corner landing
      const y = y0 + FH;
      b.color("#a8a294"); b.box(tread, e[0] - 0.55, y - 0.2, e[1] - 0.55, e[0] + 0.55, y, e[1] + 0.55, "yYxXzZ"); R.space.floor(e[0] - 0.55, e[1] - 0.55, e[0] + 0.55, e[1] + 0.55, y);
      b.occ = false; b.color("#26221e"); b.cbox(R.flat, e[0] - Math.sign(e[0]) * 0.53, y + 0.5, e[1] - Math.sign(e[1]) * 0.53, 0.04, 1.0, 0.04, "xXzZ");
      // lantern in the corner
      const lx = e[0] + Math.sign(e[0]) * 0.42, lz = e[1] + Math.sign(e[1]) * 0.42;
      b.color("#26221e"); b.cbox(R.flat, lx, y + 2.32, lz, 0.2, 0.04, 0.2); b.glow([1.9, 1.45, 0.9], [2.6, 2.0, 1.25]); b.cbox(R.flat, lx, y + 2.16, lz, 0.14, 0.28, 0.14, "xXzZy"); b.glow(null); b.occ = true;
      R.lamp([e[0] * 0.8, y + 2.0, e[1] * 0.8], "#ffcf96", 3.4, 8, { day: 0.7, size: 0.6 });
      if ((k + 1) % 4 === 0 || k === 0) put(R, { ...S, y }, s === 3 ? "s" : s === 0 ? "n" : s === 1 ? "w" : "s", s === 0 ? C : s === 3 ? C : -C, () => plaque(R, `${step} of ${STEPS}`, 0, 1.55, 0.2, { px: 40, ink: "#e9dfc6", bg: "#3a2a1e" }, "#8a6a3a"));
    }
  }
  // top platform along the north wall, door to the playing cabin
  const px1 = corner[1][0] - 0.55 - (STEPS - (nFl - 1) * PER) * RUN;
  b.color("#6b4c32"); b.box(R.mat("planks"), -HW, TOPY - 0.2, -HW, px1, TOPY, -1.5, "yYZX"); R.space.floor(-HW, -HW, px1, -1.5, TOPY);
  b.at(0, 0, -1.5, 0, () => railing(R, -HW, px1, TOPY, { color: "#26221e" }));
  put(R, { ...S, y: TOPY }, "w", -2.05, () => door(R, 0.95, 2.05, { color: "#5a3d28", frame: "#3a2a1e", label: "Chimes · Playing Cabin" }));
  R.exit([-2.0, TOPY, -2.05], "Enter the playing cabin", "playing");
  R.lamp([-1.2, TOPY + 2.3, -2.05], "#ffcf96", 1.6, 6, { day: 0.8 });
  beams(R, -HW, -HW, HW, HW, H, 4, "x", 0.3, 0.25, "#3a2a1e");
  // ground floor
  put(R, S, "n", -0.3, () => plaque(R, [["McGraw Tower", 1.3], `${STEPS} steps to the bells`], 0, 1.7, 0.5, { px: 46, ink: "#e9dfc6", bg: "#3a2a1e", border: "#c9a35a" }, "#8a6a3a"));
  R.b.at(-2.25, 0, 0.6, Math.PI / 2, () => bench(R, 1.6, "#5a3d28"));
  R.lamp([0, 2.6, 1.2], "#ffcf96", 1.8, 7, { day: 0.8 });
  R.fact("The climb", `${STEPS} steps wind up the inside of the tower to the chimes. The tower stands 173 feet tall and has been part of the university library since it opened in 1891.`);
  R.fact("Jennie McGraw's bells", "The first nine bells were a gift from Jennie McGraw and rang at the university's opening in October 1868. They hung in McGraw Hall before moving to this tower.");
  return R.finish(c.variant === "top" ? { pos: [-1.2, TOPY, -2.05], ry: -Math.PI / 2 } : { pos: [0, 0, 1.2], ry: 0 });
}

export function playingCabin(c: Ctx): InteriorHandle {
  const R = new Room({ people: false, id: "2010T:playing", title: "Chimes Playing Cabin", crumbs: CR, quality: c.quality, bg: "#0d0b09", ambDay: [0.34, 0.33, 0.31], ambNight: [0.05, 0.05, 0.06], tess: 0.5, aoDist: 1.2 });
  const b = R.b, f = R.flat, S = { x0: -2.7, z0: -2.7, x1: 2.7, z1: 2.7 }, H = 3.5, wood: Surf = { mat: "grain", color: "#9a7650" };
  rect(R, { ...S, h: H, wall: wood, dado: { h: 1.0, mat: "grain", color: "#6e4b2e" }, floor: { mat: "planks", color: "#8a643e" }, ceil: { mat: "grain", color: "#7a5a3c" }, e: [{ u: 0, w: 1.1, y0: 1.2, y1: 2.6 }], w: [{ u: 0.2, w: 1.1, y0: 1.2, y1: 2.6 }], reveal: 0.25 });
  put(R, S, "e", 0, () => win(R, 1.1, 1.4, 1.2, { depth: 0.25, frame: "#4a3626" })); put(R, S, "w", 0.2, () => win(R, 1.1, 1.4, 1.2, { depth: 0.25, frame: "#4a3626" }));
  beams(R, -2.7, -2.7, 2.7, 2.7, H, 3, "x", 0.2, 0.16, "#4a3626");
  // the playing stand: hand levers above, foot pedals below, wires rising to the bells
  put(R, S, "n", 0, () => {
    const W = 2.5, z0 = 0.5;
    b.color("#5a3d28"); for (const sx of [-1, 1]) { b.box(f, sx * W / 2 - 0.07, 0, z0 - 0.07, sx * W / 2 + 0.07, 2.25, z0 + 0.07, "xXzZY"); b.box(f, sx * W / 2 - 0.06, 0, z0 - 0.07, sx * W / 2 + 0.06, 0.1, z0 + 0.75, "xXYZ"); }
    b.box(f, -W / 2, 2.15, z0 - 0.07, W / 2, 2.28, z0 + 0.07); b.box(f, -W / 2, 1.0, z0 - 0.06, W / 2, 1.12, z0 + 0.06); b.box(f, -W / 2, 0.22, z0 - 0.05, W / 2, 0.3, z0 + 0.05);
    b.color("#6e4b2e"); b.box(f, -W / 2, 0, z0 - 0.3, W / 2, 0.06, z0 + 0.75, "YZxX");
    const NH = 14, NF = 7;
    for (let i = 0; i < NH; i++) { const x = -W / 2 + 0.2 + (i * (W - 0.4)) / (NH - 1);
      b.color("#c9a878"); b.box(f, x - 0.022, 1.045, z0 - 0.1, x + 0.022, 1.085, z0 + 0.5, "xXyYZ"); b.color("#8a5a34"); b.box(f, x - 0.032, 1.03, z0 + 0.5, x + 0.032, 1.1, z0 + 0.66);
      b.occ = false; b.color("#8f9092"); b.box(f, x - 0.006, 1.09, z0 + 0.12, x + 0.006, H, z0 + 0.132, "xXZ"); b.occ = true; }
    for (let i = 0; i < NF; i++) { const x = -W / 2 + 0.3 + (i * (W - 0.6)) / (NF - 1);
      b.color("#b8946a"); b.box(f, x - 0.05, 0.24, z0 - 0.05, x + 0.05, 0.29, z0 + 0.62, "xXyYZ"); b.color("#3a2a1e"); b.box(f, x - 0.07, 0.29, z0 + 0.42, x + 0.07, 0.31, z0 + 0.62, "xXYZ");
      b.occ = false; b.color("#8f9092"); b.box(f, x - 0.006, 0.29, z0 + 0.02, x + 0.006, 1.0, z0 + 0.032, "xXZ"); b.occ = true; }
    // music rack
    b.color("#5a3d28"); b.box(f, -0.75, 1.45, z0 - 0.02, 0.75, 1.5, z0 + 0.14); b.box(f, -0.75, 1.5, z0 - 0.02, 0.75, 2.05, z0 + 0.0, "Z");
    b.at(0, 0, z0, 0, () => { for (const sx of [-0.36, 0.36]) plaque(R, [["Evening Concert", 1.1], "♪ ♩ ♪ ♪ ♩  ♪ ♩ ♩ ♪", "♩ ♪ ♪ ♩ ♪  ♩ ♪ ♪ ♩", "♪ ♩ ♩ ♪ ♪  ♪ ♩ ♪ ♩", "♩ ♪ ♩ ♪ ♩  ♪ ♪ ♩ ♪"], sx, 1.78, 0.5, { px: 30, ink: "#2a241c", bg: "#f4efe0", gap: 0.5 }, null); });
    boxL(R, 0, (z0 + 0.7) / 2, W + 0.2, z0 + 0.7, 0, 2); // the stand and the gap behind it to the wall: one solid (no wedging behind it)
    R.lamp([0, 2.5, 1.2], "#ffd9a8", 1.6, 5, { day: 0.7 });
  });
  R.hotspot("chimes", [0, 0, -1.25], "Play the chimes", 1.3);
  // furnishings
  put(R, S, "e", -1.8, () => bookcase(R, 1.3, 2.0, 0.3, "#5a3d28")); put(R, S, "e", 1.9, () => board(R, 0, 1.65, 1.1, 0.9, "cork", 6));
  put(R, S, "w", -1.6, () => plaque(R, [["CHIMES", 1.2], "21 bells", "Played by hand and foot", "Three concerts a day in term"], 0, 1.75, 0.8, { px: 38, ink: "#2a241c", bg: "#e6dcc0", border: "#2a241c", gap: 0.45 }));
  R.b.at(1.2, 0, 2.3, Math.PI, () => bench(R, 1.6, "#5a3d28"));
  // steep stair up to the bells (north-west corner) and the door back to the stair shaft (south wall)
  b.at(-2.2, 0, 1.6, 0, () => { b.color("#6e4b2e"); for (let i = 0; i < 12; i++) b.box(R.mat("grain"), -0.4, (i + 1) * 0.29 - 0.05, -(i + 1) * 0.2, 0.4, (i + 1) * 0.29, -i * 0.2 + 0.04, "xXyYZ");
    b.box(f, 0.4, 0, -2.4, 0.46, 0.2, 0, "xXYZ"); b.occ = false; b.color("#3a2a1e"); b.tube(f, [0.45, 1.0, 0], [0.45, 4.4, -2.35], 0.03, 6); b.occ = true; segL(R, -0.4, -0.15, 0.5, -0.15, 0.3, 0, 3); segL(R, 0.5, 0, 0.5, -2.4, 0.2, 0, 3); boxL(R, -0.05, -1.25, 1.1, 2.5, 0, 3); });
  b.color("#15110d"); b.box(f, -2.7, H - 0.02, -1.0, -1.7, H - 0.01, 0.4, "y");
  put(R, S, "w", 2.0, () => plaque(R, "To the bells ↑", 0, 2.0, 0.17, { px: 34, ink: "#e9dfc6", bg: "#3a2a1e" }, null));
  R.exit([-1.9, 0, 1.9], "Climb to the bells", "belfry", 1.0);
  put(R, S, "s", 1.2, () => door(R, 0.95, 2.05, { color: "#5a3d28", frame: "#3a2a1e", label: "Stairs ↓" }));
  R.exit([1.2, 0, 2.0], "Down the 161 steps", "stair:top", 0.9);
  pendant(R, 0, H, 0.3, 0.7, "shade", 2.2, 7, "#ffd9a8", "#3a2a1e");
  R.fact("The Cornell Chimes", "The tower's 21 bells are played by student chimesmasters who work a wooden stand of hand levers and foot pedals — no keyboard and no automation.");
  R.fact("A daily habit", "The chimes have rung since the university's opening day in 1868, and concerts are still played every day of the term.");
  return R.finish(c.variant === "top" ? { pos: [-1.4, 0, 1.5], ry: Math.PI * 0.75 } : { pos: [1.2, 0, 1.3], ry: 0.5 });
}

export function belfry(c: Ctx): InteriorHandle {
  const R = new Room({ people: false, id: "2010T:belfry", title: "The Belfry", crumbs: CR, quality: c.quality, bg: "#a9c7e6", ambDay: [0.5, 0.52, 0.56], ambNight: [0.05, 0.06, 0.09], tess: 0.5, aoDist: 1.6 });
  const b = R.b, f = R.flat, HW = 2.9, H = 6.4, S = { x0: -HW, z0: -HW, x1: HW, z1: HW }, stone: Surf = { mat: "sandstone", color: "#d9cfb8" };
  const AW = 1.7, AY0 = 1.05, AYS = 4.2, ARISE = AW / 2, ops: Opening[] = [-1.3, 1.3].map((u) => ({ u, w: AW, y0: AY0, y1: AYS + ARISE }));
  rect(R, { ...S, h: H, wall: stone, floor: { mat: "planks", color: "#7d6248" }, ceil: null, n: ops, s: ops, w: ops, e: ops, reveal: 0.6 });
  const openings: { center: THREE.Vector3; normal: THREE.Vector3; width: number; height: number }[] = [];
  for (const s of "nswe") for (const u of [-1.3, 1.3]) put(R, S, s, u, () => {
    archHead(R, AW, AYS, ARISE, stone, 0.6);
    b.occ = false; b.color("#2b2622"); b.box(f, -AW / 2, AY0 + 0.25, -0.33, AW / 2, AY0 + 0.3, -0.27); b.box(f, -AW / 2, AY0 + 0.02, -0.33, AW / 2, AY0 + 0.05, -0.27); b.occ = true;
    b.color("#cfc4aa"); b.box(R.mat("limestone"), -AW / 2 - 0.05, AY0 - 0.08, -0.6, AW / 2 + 0.05, AY0, 0.08, "YZxX");
    R.daylight([0, (AY0 + AYS + ARISE) / 2, -0.3], [0, 0, 1], AW, AYS + ARISE - AY0, 1.3, true);
    const p = b.world(0, (AY0 + AYS + ARISE) / 2, -0.6), o = b.world(0, 0, 0), n = b.world(0, 0, 1);
    openings.push({ center: new THREE.Vector3(...p), normal: new THREE.Vector3(n[0] - o[0], 0, n[2] - o[2]), width: AW, height: AYS + ARISE - AY0 });
  });
  // pyramid roof underside
  const AP: [number, number, number] = [0, H + 3.6, 0], cs: [number, number, number][] = [[-HW, H, -HW], [HW, H, -HW], [HW, H, HW], [-HW, H, HW]];
  b.color("#5a4432"); for (let i = 0; i < 4; i++) b.quad(R.mat("planks"), cs[i], cs[(i + 1) % 4], AP, AP);
  b.color("#3a2a1e"); for (let i = 0; i < 4; i++) b.beam(R.mat("grain"), cs[i], AP, 0.16, 0.2);
  // bell frame: two tiers of beams on four posts
  const T1 = 4.15, T2 = 5.75, steel = "#3d4a44";
  b.color(steel); for (const x of [-2.5, 2.5]) for (const z of [-2.5, 2.5]) { b.cbox(f, x, T2 / 2, z, 0.18, T2, 0.18, "xXzZ"); R.space.box(x - 0.12, z - 0.12, x + 0.12, z + 0.12, 0, 3); }
  for (const y of [T1, T2]) { for (const z of [-2.5, 2.5]) b.box(f, -2.5, y, z - 0.09, 2.5, y + 0.2, z + 0.09); }
  const bell = (x: number, z: number, top: number, r: number, k: number) => {
    const h = r * 1.55;
    b.color(steel); b.box(f, x - 0.07, top, -2.5, x + 0.07, top + 0.16, 2.5, "xXyY");
    b.at(x, top - 0.12 - h, z, 0, () => {
      b.color(k % 3 === 0 ? "#6f6a4a" : "#7a5c34"); b.lathe(f, ([[1, 0], [0.97, 0.04], [0.84, 0.16], [0.68, 0.38], [0.58, 0.62], [0.52, 0.84], [0.4, 0.95], [0.1, 1.0]] as [number, number][]).map((p) => [p[0] * r, p[1] * h]), 16);
      b.color("#2a2520"); b.lathe(f, ([[0.95, 0.02], [0.8, 0.16], [0.64, 0.38], [0.5, 0.8], [0.05, 0.96]] as [number, number][]).map((p) => [p[0] * r, p[1] * h]), 12, true, true);
      b.color("#2b2622"); b.cbox(f, 0, h + 0.06, 0, 0.16, 0.12, 0.16, "xXzZ"); b.cbox(f, r * 0.55, h * 0.12, 0, 0.09, 0.14, 0.09); b.occ = false; b.tube(f, [r * 0.55, h * 0.12, 0], [0, h * 0.9, 0], 0.012, 5); b.occ = true;
    });
  };
  let k = 0;
  const r1 = [0.66, 0.6, 0.55, 0.52, 0.48, 0.45, 0.42, 0.4, 0.38];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) bell(-1.5 + i * 1.5, -1.5 + j * 1.5, T1, r1[k], k++);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { bell(-1.8 + i * 1.2, -1.2 + j * 1.2, T2, 0.34 - (k - 9) * 0.014, k); k++; }
  // hatch down to the playing cabin
  b.color("#15110d"); b.box(f, -2.75, 0.004, 1.5, -1.7, 0.008, 2.75, "Y");
  b.at(-1.65, 0, 0, Math.PI / 2, () => railing(R, -2.75, -1.5, 0, { color: "#2b2622", h: 0.95 }));
  R.exit([-2.1, 0, 1.6], "Down to the playing cabin", "playing:top", 0.9);
  R.exit([1.3, 0, HW - 0.75], "Step out to the view", "outside", 0.9);
  put(R, S, "n", 0, () => plaque(R, [["The Cornell Chimes", 1.2], "21 bells"], 0, 1.5, 0.3, { px: 38, ink: "#2a241c", bg: "#d9c9a0", border: "#2a241c" }));
  R.lamp([0, 3.4, 0], "#ffcf96", 2.6, 9, { day: 0.15 }); R.lamp([0, 6.6, 0], "#ffcf96", 2.2, 8, { day: 0.1 });
  const day = new THREE.Color("#a9c7e6"), night = new THREE.Color("#0a0f1c");
  R.tick.push((_dt, _l, n) => (R.scene.background as THREE.Color).copy(day).lerp(night, n));
  R.scene.userData.openings = openings;
  R.fact("The bells", "Twenty-one bells hang here. They do not swing: each is struck by a clapper pulled from the playing stand on the level below.");
  R.fact("From nine to twenty-one", "The chime began as nine bells in 1868 and has been added to several times since.");
  return R.finish({ pos: [-1.2, 0, 1.3], ry: -Math.PI * 0.75 });
}
