/**
 * The Haunted House (fac 4716, an in-world attraction on West Campus; data/overrides/renames.json).
 * One connected house, built in local coordinates (front door on the +z side, the player walks in facing −z):
 *   foyer    x −4..4,  z 0..7, double height, a chandelier, the creaking grand stair up the west wall to a landing
 *   hallway  x 0.2..2.2, z −11..0, portraits on both walls, a dead end at the far end
 *   parlour  x 4..10, z 0..7: sheeted furniture, a piano, a rocking chair, the fireplace, a tall mirror
 *   cellar   down a narrow stair off the end of the hallway: x 5.8..12.5, z −14..−5.5, 3 m below
 * Windows are boarded; the bake is a soft even light that rooms/haunted_fx.ts darkens and relights (the player's
 * light cone, flickering candles / embers / a bare bulb) and where every scare, sound and the candle objective live.
 * Variant ":gentle" (an exit by the front door toggles it, remembered in localStorage) = no jump scare, no shakes.
 */
import * as THREE from "three";
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { rect, put, door, plaque, boxL, segL, railing, bookcase, pendant, beams, fireplace, rug, stair, table, type Surf } from "../kit/parts";
import { piano, circL } from "../kit/furniture";
import { haunt, GENTLE_KEY, type Anchors } from "./haunted_fx";

const CR = ["WEST CAMPUS", "THE HAUNTED HOUSE"];
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function isGentle(variant?: string): boolean {
  if (variant === "gentle" || variant === "full") { try { localStorage.setItem(GENTLE_KEY, variant === "gentle" ? "1" : "0"); } catch { /* private mode */ } return variant === "gentle"; }
  try { return localStorage.getItem(GENTLE_KEY) === "1"; } catch { return false; }
}

/** Boarded-up window in a wall opening (local wall frame as kit/parts `door`): moonlit gap, planks nailed across. */
function boarded(R: Room, w: number, h: number, sill: number, seed: number) {
  const b = R.b, f = R.flat;
  b.glow([0.05, 0.07, 0.13], [0.05, 0.07, 0.13]); b.box(f, -w / 2, sill, -0.3, w / 2, sill + h, -0.29, "Z"); b.glow(null);
  b.color("#2a2622"); b.box(f, -w / 2 - 0.06, sill - 0.08, -0.02, w / 2 + 0.06, sill, 0.06, "yYZ");
  const n = Math.max(3, Math.round(h / 0.3));
  for (let i = 0; i < n; i++) {
    const y = sill + 0.12 + (i * (h - 0.2)) / (n - 1), t = ((seed * 7 + i * 13) % 9 - 4) * 0.03;
    b.color(i % 2 ? "#4a3a2c" : "#3d2f24"); b.beam(R.mat("planks"), [-w / 2 - 0.1, y - t, 0.02], [w / 2 + 0.1, y + t, 0.02], 0.15, 0.03, [0, 0, 1], "xXyYzZ");
  }
  segL(R, -w / 2 - 0.12, 0.04, w / 2 + 0.12, 0.04, 0.14, sill - 0.15, sill + h); // the sill and planks stand proud of the wall
}
/** Lace cobweb across an upper corner (world point c, the two wall directions a and b). */
function cobweb(R: Room, c: THREE.Vector3, a: THREE.Vector3, bdir: THREE.Vector3, s: number) {
  const m = R.mat("lace"), p0 = c.clone().addScaledVector(a, s).toArray() as [number, number, number], p1 = c.clone().addScaledVector(bdir, s).toArray() as [number, number, number], p2 = c.clone().add(new THREE.Vector3(0, -s * 0.8, 0)).toArray() as [number, number, number];
  R.b.occ = false; R.b.color("#9a9890"); R.b.tri(m, p0, p1, c.toArray() as [number, number, number]); R.b.tri(m, p1, p0, c.toArray() as [number, number, number]);
  R.b.tri(m, p0, p2, c.toArray() as [number, number, number]); R.b.tri(m, p2, p0, c.toArray() as [number, number, number]); R.b.occ = true;
}
/** A white dust sheet thrown over a piece of furniture (box with a skirt). */
function sheet(R: Room, x: number, z: number, w: number, d: number, h: number, ry = 0) {
  const b = R.b, f = R.flat;
  b.at(x, 0, z, ry, () => {
    b.color("#8e897e"); b.box(f, -w / 2, 0.02, -d / 2, w / 2, h, d / 2, "xXYzZ");
    b.color("#7f7a70"); b.box(f, -w / 2 - 0.05, 0, -d / 2 - 0.05, w / 2 + 0.05, h * 0.35, d / 2 + 0.05, "xXzZ");
    b.color("#958f84"); b.cbox(f, -w * 0.18, h + 0.12, -d * 0.1, w * 0.45, 0.24, d * 0.7, "xXYzZ"); // a lump under the sheet
    boxL(R, 0, 0, w + 0.1, d + 0.1, 0, h);
  });
}

export function hauntedHouse(c: Ctx): InteriorHandle {
  const gentle = isGentle(c.variant);
  const R = new Room({ people: false, id: "4716:house", title: "The Haunted House", crumbs: CR, quality: c.quality, bg: "#030303", fog: ["#050404", 2.5, 15], ambDay: [0.42, 0.4, 0.38], ambNight: [0.42, 0.4, 0.38], bounce: 0.25, tess: 0.7, aoDist: 1.6, ao: 0.7, vao: 1.8, exposure: 1 });
  R.mood = null; // keep the house's own (dark) light: no photographed-mood normalisation
  const b = R.b, f = R.flat;
  const plaster: Surf = { mat: "llenroc", color: "#6f675c" }, paper: Surf = { mat: "flat", color: "#4a3a3a" }, wain: Surf = { mat: "grain", color: "#3a281c" };
  const oak: Surf = { mat: "planks", color: "#4a3626" }, stone: Surf = { mat: "llenroc", color: "#57524a" };

  // ── foyer ──
  const FO = { x0: -4, z0: 0, x1: 4, z1: 7 }, FH = 5.4;
  rect(R, { ...FO, h: FH, wall: paper, dado: { h: 1.1, ...wain }, floor: oak, ceil: { mat: "flat", color: "#3d3833" },
    s: [{ u: 0, w: 1.4, y1: 2.5 }, { u: -2.6, w: 1.0, y0: 1.0, y1: 2.6 }, { u: 2.6, w: 1.0, y0: 1.0, y1: 2.6 }],
    n: [{ u: 1.2, w: 1.6, y1: 2.5, walk: true }], e: [{ u: 3.5, w: 1.2, y1: 2.4, walk: true }], reveal: 0.3 });
  put(R, FO, "s", 0, () => door(R, 1.4, 2.5, { color: "#2a1d16", frame: "#1a120d", style: "solid", depth: 0.3 }));
  for (const [u, k] of [[-2.6, 1], [2.6, 2]] as const) put(R, FO, "s", u, () => boarded(R, 1.0, 1.6, 1.0, k));
  R.exit([0, 0, 6.35], "Leave the Haunted House", "outside", 1.15);
  // gentle-mode switch: a small brass plate by the door
  R.exit([-1.55, 0, 6.45], gentle ? "Full scares: turn the jump scare back on" : "Too scary? Gentle mode (no jump scares, no shaking)", gentle ? "house:full" : "house:gentle", 0.55);
  put(R, FO, "s", -1.55, () => plaque(R, gentle ? ["Gentle mode", "is on"] : ["Too scary?", "Gentle mode"], 0, 1.35, 0.2, { px: 30, ink: "#d8c79a", bg: "#2a2017" }, "#6a5530"));
  // the grand stair up the west wall (it creaks: haunted_fx) to a landing
  b.at(-3.35, 0, 6.3, 0, () => stair(R, 1.1, 3.0, 4.5, { color: "#3a2a20", mat: "planks", rail: "#1c1410", n: 18, open: { side: "r", len: 0.4 } })); // its foot is near the front wall: step on from the hall side (east), between the wall and the low treads
  b.color("#33261c"); b.box(R.mat("planks"), -4, 2.82, 0, -1.6, 3.0, 1.8, "yYxXZ"); R.space.floor(-4, 0, -1.6, 1.85, 3.0);
  b.at(0, 0, 1.8, 0, () => railing(R, -2.8, -1.6, 3.0, { color: "#1c1410", h: 1.0 }));
  b.at(-1.6, 0, 0, -Math.PI / 2, () => railing(R, 0, 1.8, 3.0, { color: "#1c1410", h: 1.0 }));
  b.color("#2a1e16"); b.cbox(f, -1.68, 1.41, 1.72, 0.14, 2.82, 0.14, "xXzZ"); circL(R, -1.68, 1.72, 0.12, 0, 2.8);
  b.at(-3.45, 3.0, 0.45, 0, () => table(R, 0.55, 0.45, 0.7, "#2e2018"));
  put(R, FO, "n", -2.8, () => b.at(0, 3.0, 0, 0, () => plaque(R, ["The family", "never left"], 0, 1.7, 0.22, { px: 30, ink: "#b8ad98", bg: "#1f1915", font: "serif" }, "#3a2a1a")));
  // chandelier (cobwebbed, the candles long dead) + a tall clock that stopped
  pendant(R, 0.5, FH, 3.5, 1.4, "lantern", 0.9, 9, "#ffb070", "#1a1612");
  b.color("#2a2420"); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; b.tube(f, [0.5, FH - 1.55, 3.5], [0.5 + Math.cos(a) * 0.6, FH - 1.75, 3.5 + Math.sin(a) * 0.6], 0.02, 5); b.color("#cfc6b0"); b.cbox(f, 0.5 + Math.cos(a) * 0.6, FH - 1.68, 3.5 + Math.sin(a) * 0.6, 0.04, 0.1, 0.04); b.color("#2a2420"); }
  put(R, FO, "n", 2.85, () => { b.color("#2a1a12"); b.box(f, -0.3, 0, 0, 0.3, 2.2, 0.4, "xXYZ"); b.color("#6d6656"); b.cbox(f, 0, 1.8, 0.405, 0.36, 0.36, 0.01, "Z"); b.color("#140e0a"); b.box(f, -0.01, 1.8, 0.41, 0.01, 1.95, 0.415, "Z"); b.box(f, -0.01, 1.66, 0.41, 0.11, 1.68, 0.415, "Z"); boxL(R, 0, 0.2, 0.6, 0.4, 0, 2.2); });
  rug(R, -1.2, 1.4, 2.4, 5.8, "#3b1716", "#24100e");
  sheet(R, 2.7, 5.4, 1.0, 0.6, 0.9);
  // ── hallway ──
  const HA = { x0: 0.2, z0: -11, x1: 2.2, z1: 0 }, HH = 2.9;
  rect(R, { ...HA, h: HH, wall: paper, dado: { h: 1.0, ...wain }, floor: oak, ceil: { mat: "flat", color: "#36322d" }, skip: "s", e: [{ u: -9.4, w: 1.2, y1: 2.3, walk: true }], reveal: 0.25 });
  rug(R, 0.75, -10.4, 1.65, -0.4, "#2c1212", "#190a09");
  put(R, HA, "n", 1.2, () => { b.at(0, 0, 0.25, 0, () => table(R, 0.7, 0.35, 0.8, "#2a1c14")); b.color("#3a3a30"); b.lathe(f, [[0.05, 0.8], [0.09, 0.9], [0.05, 1.1], [0.07, 1.16]], 10); b.color("#2c2418"); for (let i = 0; i < 4; i++) b.tube(f, [0, 1.12, 0.25], [(i - 1.5) * 0.08, 1.38 + (i % 2) * 0.06, 0.25 + (i % 2 ? 0.05 : -0.04)], 0.006, 4); });
  b.color("#2b2622"); for (const z of [-3.5, -7.5]) { b.cbox(f, 0.26, 2.0, z, 0.1, 0.25, 0.14); }
  beams(R, HA.x0, HA.z0, HA.x1, HA.z1, HH, 6, "x", 0.12, 0.14, "#251a12");
  // ── cellar stair ──
  const SW = { x0: 2.2, z0: -10.1, x1: 5.8, z1: -8.7, y: -3 };
  rect(R, { ...SW, h: 5.9, wall: stone, floor: { mat: "concrete", color: "#3a3631" }, ceil: { mat: "planks", color: "#2a2018" }, skip: "we", reveal: 0.2 });
  b.color("#4f4a42"); b.quad(R.mat("llenroc"), [2.2, -3, -8.7], [2.2, -3, -10.1], [2.2, 0, -10.1], [2.2, 0, -8.7]);
  b.at(5.8, -3, -9.4, Math.PI / 2, () => stair(R, 1.2, 3.0, 3.6, { color: "#3c2e22", mat: "planks", rail: "#1a120c", n: 16 }));
  // ── cellar ──
  const CE = { x0: 5.8, z0: -14, x1: 12.5, z1: -5.5, y: -3 }, CH = 2.6;
  rect(R, { ...CE, h: CH, wall: stone, floor: { mat: "concrete", color: "#2f2c28" }, ceil: { mat: "planks", color: "#241a12" }, w: [{ u: -9.4, w: 1.2, y1: 2.3, walk: true }], reveal: 0.35 });
  b.at(0, -3, 0, 0, () => beams(R, CE.x0, CE.z0, CE.x1, CE.z1, CH, 5, "z", 0.22, 0.2, "#1e150e"));
  b.at(0, -3, 0, 0, () => {
    // barrels, crates, shelves of jars, an old boiler, a chair turned to the wall
    const barrel = (x: number, z: number) => { b.color("#3a2a1c"); b.at(x, 0, z, 0, () => b.lathe(f, [[0.0, 0], [0.3, 0], [0.36, 0.45], [0.3, 0.9], [0.0, 0.9]], 14)); b.color("#22201c"); for (const y of [0.15, 0.75]) b.at(x, y, z, 0, () => b.lathe(f, [[0.335, 0], [0.345, 0.04]], 14)); circL(R, x, z, 0.36, 0, 1.0); };
    barrel(6.6, -6.3); barrel(7.4, -6.2); barrel(6.7, -7.1); barrel(11.8, -6.4);
    boxL(R, 6.8, -6.45, 2.0, 1.9, 0, 1.0); boxL(R, 11.95, -6.15, 1.1, 1.3, 0, 1.0); // no squeezing between the barrels and the walls (the first box reaches the west wall: a 0.4 m slot there trapped a walker against the stone)
    for (const [x, z, s] of [[11.6, -13.2, 0.8], [10.8, -13.3, 0.6], [11.9, -12.3, 0.55]] as const) { b.color("#3b2c1e"); b.cbox(R.mat("planks"), x, s / 2, z, s, s, s); boxL(R, x, z, s, s, 0, s); }
    b.at(9.2, 0, -13.85, 0, () => { bookcase(R, 2.2, 1.9, 0.4, "#2a2018"); });
    b.color("#3a3f3a"); b.at(8.0, 0, -13.35, 0, () => b.lathe(f, [[0, 0], [0.45, 0], [0.45, 1.5], [0.25, 1.7], [0.08, 1.75], [0.08, 2.6]], 14)); circL(R, 8.0, -13.35, 0.47, 0, 2.6); boxL(R, 8.0, -13.7, 0.94, 0.6, 0, 2.6);
    b.at(12.1, 0, -9.8, -Math.PI / 2, () => { b.color("#2a1c14"); b.box(f, -0.21, 0.42, -0.2, 0.21, 0.46, 0.21); for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cbox(f, sx * 0.18, 0.21, sz * 0.18, 0.035, 0.42, 0.035, "xXzZ"); b.box(f, -0.21, 0.46, -0.22, 0.21, 0.95, -0.19, "xXYzZ"); boxL(R, 0, 0, 0.46, 0.46, 0, 0.95); });
  });
  pendant(R, 9.2, -3 + CH, -9.5, 0.6, "shade", 0.6, 7, "#ffd9a0", "#141210");
  // ── parlour ──
  const PA = { x0: 4, z0: 0, x1: 10, z1: 7 }, PH = 3.5;
  rect(R, { ...PA, h: PH, wall: { mat: "flat", color: "#3e3a2e" }, dado: { h: 0.95, ...wain }, floor: oak, ceil: { mat: "flat", color: "#38332c" }, skip: "w",
    s: [{ u: 5.2, w: 1.0, y0: 0.9, y1: 2.5 }, { u: 9.0, w: 1.0, y0: 0.9, y1: 2.5 }], reveal: 0.3 });
  for (const [u, k] of [[5.2, 3], [9.0, 4]] as const) put(R, PA, "s", u, () => boarded(R, 1.0, 1.6, 0.9, k));
  put(R, PA, "e", 3.5, () => fireplace(R, 2.0, 1.3, { mat: "limestone", color: "#4e4a43" }));
  put(R, PA, "n", 5.6, () => piano(R, "#120d0a"));
  put(R, PA, "n", 8.6, () => bookcase(R, 1.6, 2.4, 0.35, "#24180f"));
  // mirror frame (the glass and its writing are in haunted_fx)
  put(R, PA, "s", 7.1, () => { b.color("#5a4422"); b.box(f, -0.6, 0.75, 0, 0.6, 2.65, 0.06, "xXyYZ"); b.color("#2c3236"); b.glow([0.06, 0.07, 0.08], [0.06, 0.07, 0.08]); b.box(f, -0.5, 0.85, 0.06, 0.5, 2.55, 0.062, "Z"); b.glow(null); });
  sheet(R, 6.6, 3.9, 1.9, 0.85, 0.85, 0); sheet(R, 5.0, 5.6, 0.9, 0.85, 0.95, 0.4);
  b.at(8.2, 0, 5.4, 0, () => table(R, 0.9, 0.6, 0.72, "#2a1c13", { solid: true }));
  rug(R, 5.4, 1.6, 9.0, 5.4, "#2a1f17", "#1a130e");
  // cobwebs in the upper corners
  for (const [x, y, z, ax, az] of [[-4, FH, 0, 1, 1], [4, FH, 0, -1, 1], [-4, FH, 7, 1, -1], [4, FH, 7, -1, -1], [0.2, HH, -11, 1, 1], [2.2, HH, -11, -1, 1], [4, PH, 7, 1, -1], [10, PH, 0, -1, 1], [10, PH, 7, -1, -1], [5.8, CH - 3, -14, 1, 1], [12.5, CH - 3, -5.5, -1, -1], [12.5, CH - 3, -14, -1, 1]] as const)
    cobweb(R, V3(x, y, z), V3(ax, 0, 0), V3(0, 0, az), 0.55);
  // baked light: weak cold moonlight at the boarded windows, a warm dead-chandelier glow, the cellar bulb
  for (const [x, z] of [[-2.6, 6.6], [2.6, 6.6], [5.2, 6.6], [9.0, 6.6]] as const) R.lamp([x, 1.8, z], "#7d93c0", 0.35, 4, { day: 1, night: 1, size: 0.8 });
  R.lamp([0.5, 3.6, 3.5], "#ffb070", 0.6, 8, { day: 1, night: 1 }); R.lamp([1.2, 2.2, -5], "#c8a070", 0.25, 6, { day: 1, night: 1 }); R.lamp([9.2, -1.2, -9.5], "#ffd9a0", 0.5, 7, { day: 1, night: 1 });
  R.surfaces.length = 0; // no lived-in clutter on these tables

  R.fact("The Haunted House", "Nobody in Gorge Town admits to owning the crooked house above the gorge. The lights inside come on by themselves.");
  R.fact("Visitors say", "Light the three candles — on the landing, in the parlour, down in the cellar — and the house lets you go.");
  R.fact("Too scary?", "The brass plate by the front door switches gentle mode: the same house, no jump scare, no shaking.");
  const h = R.finish({ pos: [0, 0, 5.4], ry: 0 });

  const A: Anchors = {
    door: { hinge: V3(4.0, 0, 2.9), w: 1.2, h: 2.38 },
    figure: V3(1.8, 0, -9.0),
    portraits: [[0.22, -2.5], [0.22, -5.5], [0.22, -8.6]].map(([x, z]) => ({ p: V3(x, 1.68, z), n: V3(1, 0, 0) })).concat([[2.18, -4.0], [2.18, -7.0]].map(([x, z]) => ({ p: V3(x, 1.68, z), n: V3(-1, 0, 0) }))),
    piano: V3(5.6, 1.0, 0.55), chair: { p: V3(8.5, 0, 1.6), ry: -Math.PI * 0.62 },
    mirror: { p: V3(7.1, 1.7, 6.9), n: V3(0, 0, -1), w: 1.0, h: 1.7 },
    candles: [{ p: V3(-3.45, 3.7, 0.45), where: "landing" }, { p: V3(9.4, 1.44, 4.05), where: "parlour mantel" }, { p: V3(11.6, -2.2, -13.2), where: "cellar" }],
    exit: V3(0, 0, 6.35),
    lights: [
      { p: V3(0.5, 3.7, 3.5), color: "#ffb070", k: 0.55, range: 7.5, zone: "foyer" },
      { p: V3(0.35, 2.0, -3.5), color: "#ffb070", k: 0.45, range: 4.5, zone: "hall" },
      { p: V3(0.35, 2.0, -7.5), color: "#ff9a60", k: 0.35, range: 4.5, zone: "hall" },
      { p: V3(9.3, 0.45, 3.5), color: "#ff6a28", k: 0.7, range: 4.5, zone: "parlour" },
      { p: V3(9.2, -1.0, -9.5), color: "#ffd9a0", k: 0.6, range: 6.5, zone: "cellar" },
      { p: V3(4.0, -0.6, -9.4), color: "#ffa060", k: 0.25, range: 3.5, zone: "stairs" },
    ],
    zone: (p) => {
      if (p.y < -1.2) return p.x > 5.8 ? "cellar" : "stairs";
      if (p.x >= 2.2 && p.x < 5.9 && p.z < -8.6 && p.z > -10.2) return "stairs";
      if (p.z < 0 && p.x < 2.3) return "hall";
      if (p.x > 4.05 && p.z >= 0) return "parlour";
      return p.y > 2.4 ? "landing" : "foyer";
    },
    stairs: [(p) => p.x < -2.75 && p.z > 1.7 && p.z < 6.35 && p.y > 0.08 && p.y < 2.95, (p) => p.x > 2.2 && p.x < 5.8 && p.z < -8.7 && p.z > -10.1 && p.y < -0.05 && p.y > -2.95],
  };
  haunt(R, h, A, gentle);
  return h;
}
