/**
 * Stone Row interiors in the White Hall style (kit/stonerow.ts; docs/INTERIORS.md §Stone Row).
 *
 * White Hall (2002): rebuilt from photos of the renovated building (2003 restoration): the double-height stair atrium
 * entered from the Arts Quad, the big oak arches into the long arched corridor, the straight slate stairs up to the
 * landing over the entry and on to the bowed mezzanine study nook, the stair down to the lower level, and a seminar
 * room / lounge below. Morrill (2001) and McGraw (2003), Stone Row's other two buildings, get their own entrance hall,
 * corridor and room programme in the same vocabulary.
 *
 * Local frame as every room: entrance on +z, the building's long axis along x. White Hall's interior plan (≈ 50 × 16 m
 * inside its 51.8 × 16.9 m footprint) puts the atrium in the middle of the long Arts Quad front, running back to the
 * rear wall, with the corridor along the rear wall to either end.
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { completeMood } from "../kit/mood";
import { onWall, door, win, plaque, table, chair, sofa, bookcase, boxL, segL, rug, column, type Col } from "../kit/parts";
import { cafeTable, plant, lowTable, lectern, screen, painting } from "../kit/furniture";
import { SR, CAP, ficus, srSash, PLASTER, srWall, srArch, srDoor, srSconce, srPendant, srBalustrade, srCurve, srWallRail, srStair, srCeiling, srShell, srRecess, srWindow, walkPoly, type SROp, type SRShell } from "../kit/stonerow";

/** The photographed light of the style: warm, soft, moderately daylit (applies to every Stone Row room). */
const MOOD = () => completeMood({ bright: 0.72, day: 0.38, win: 0.3, k: 3300, temp: "warm", contrast: "low", feel: "serene", ceil: "pendants", pal: [SR.plaster, SR.oak, SR.ceil, SR.slate, SR.taupe] }, undefined, true);
function room(c: Ctx, id: string, title: string, building: string): Room {
  const R = new Room({ id, title, crumbs: ["ARTS QUAD", building.toUpperCase()], quality: c.quality, bg: "#14110d", ambDay: [0.36, 0.34, 0.31], ambNight: [0.05, 0.05, 0.06], tess: 0.85, aoDist: 1.5, bounce: 0.42 });
  R.mood = MOOD();
  return R;
}
type Rect = { x0: number; z0: number; x1: number; z1: number; y?: number };
const at = (R: Room, r: Rect, side: string, u: number, fn: () => void) => onWall(R, r, side, (_l, uf) => R.b.at(uf(u), 0, 0, 0, fn));
/** A straight slate floor (world rectangle) at y, walkable. */
function slab(R: Room, x0: number, z0: number, x1: number, z1: number, y: number, mat = "slateDiag") {
  R.b.color(SR.slate); R.b.quad(R.mat(mat), [x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]); R.space.floor(x0, z0, x1, z1, y);
}
/** A transverse oak arch wall across a corridor (local frame: wall along x 0..len, face A at z = 0, thickness t). */
function archWall(R: Room, len: number, h: number, u: number, w: number, ys: number, rise: number, t = 0.3) {
  const op: SROp = { u, w, y1: ys + rise, arch: rise, walk: true };
  srWall(R, len, h, [op], { thick: t });
  R.b.at(len, 0, -t, Math.PI, () => srWall(R, len, h, [{ ...op, u: len - u }], { collide: false }));
  R.b.at(u, 0, 0, 0, () => srArch(R, w, ys, rise, t, { trim: 0.12 }));
  R.b.color(SR.slate); R.b.quad(R.mat("slate"), [u - w / 2, 0, 0], [u + w / 2, 0, 0], [u + w / 2, 0, -t], [u - w / 2, 0, -t]);
}

/**
 * A corridor in the style along x (x0..x1) at z0..z1: windows on the rear (n) wall, oak doors with transoms on the
 * front (s) wall, a run of oak arches across it, schoolhouse pendants. `doors` = [x, label?, exit?]; ends as SROps.
 */
interface Corr { x0: number; x1: number; z0: number; z1: number; h: number; wins: number[]; doors: [number, string?, string?, string?][]; arches: number[]; w?: SROp[]; e?: SROp[]; pend: number[] }
function corridor(R: Room, o: Corr) {
  const S: SRShell = { x0: o.x0, z0: o.z0, x1: o.x1, z1: o.z1, h: o.h, w: o.w, e: o.e,
    n: o.wins.map((x) => ({ u: x, w: 1.1, y0: 0.85, y1: 2.85 })), s: o.doors.map(([x]) => ({ u: x, w: 0.95, y1: 2.65, walk: true })) };
  srShell(R, S);
  for (const x of o.wins) at(R, S, "n", x, () => srSash(R, 1.1, 2.0, 0.85));
  for (const [x, label, to, exitLabel] of o.doors) {
    at(R, S, "s", x, () => srDoor(R, 0.95, 2.2, { label }));
    if (to) R.exit([x, 0, o.z1 - 0.6], exitLabel ?? `Go to ${label}`, to, 0.9);
  }
  for (const x of o.arches) R.b.at(x + 0.225, 0, o.z1, Math.PI / 2, () => archWall(R, o.z1 - o.z0, o.h, (o.z1 - o.z0) / 2, Math.min(2.4, o.z1 - o.z0 - 0.4), o.h - 1.0, 0.75, 0.45));
  for (const x of o.pend) srPendant(R, x, o.h, (o.z0 + o.z1) / 2, 0.55, { k: 1.25, range: 6.5 });
}

// ───────────────────────── White Hall: the atrium ─────────────────────────
/**
 * White Hall's stair atrium (docs/INTERIORS.md §White Hall). Ground hall 6.4 m wide running 15.7 m back from the Arts
 * Quad doors, 9.8 m to the ceiling; the corridor along the rear wall through an oak arch at either side; a straight
 * flight up the west wall to the landing over the doors (3.2 m), a second flight back up the east wall to the bowed
 * mezzanine (6.0 m) that hangs over the middle of the hall; the stair down to the lower level beneath it.
 */
export function whiteAtrium(c: Ctx): InteriorHandle {
  const R = room(c, "2002:atrium", "White Hall", "White Hall");
  const b = R.b, f = R.flat, X = 2.7, D = 15.7, HH = 9.0, L1 = 3.0, MZ = 5.1, SW = 1.35, XI = X - SW, CZ = -14.15, AW = 2.6, AYS = 2.6, AR = 0.7, T = 0.6, ZC = -12.6;
  const H: SRShell = { x0: -X, z0: -D, x1: X, z1: 0, h: HH, floor: null,
    s: [{ u: 0, w: 1.7, y1: 2.85 }, { u: 0, w: 1.7, y0: 4.4, y1: 6.4 }],
    n: [{ u: -1.3, w: 1.0, y1: 2.65 }, { u: 0.4, w: 1.4, y0: 6.1, y1: 8.3 }],
    e: [{ u: CZ, w: AW, y1: AYS + AR, arch: AR, walk: true }, { u: -9.4, w: 1.1, y0: MZ, y1: MZ + 2.45 }],
    w: [{ u: CZ, w: AW, y1: AYS + AR, arch: AR, walk: true }] };
  srShell(R, H);
  // ── the ground floor (slate on the diagonal) around the stair openings ──
  slab(R, -X, -D, X, -8.3, 0); slab(R, -XI, -8.3, XI, 0, 0); slab(R, -X, -2.6, -XI, 0, 0);
  // the two oak arches into the corridor (west and east)
  for (const s of [-1, 1]) {
    onWall(R, H, s > 0 ? "e" : "w", (_l, u) => b.at(u(CZ), 0, 0, 0, () => srArch(R, AW, AYS, AR, T, { trim: 0.27 })));
    slab(R, s > 0 ? X : -X - T, CZ - AW / 2, s > 0 ? X + T : -X, CZ + AW / 2, 0, "slate");
  }
  // ── entry: double oak doors under a round-headed fanlight; the window over the landing above ──
  at(R, H, "s", 0, () => { door(R, 1.7, 2.3, { exit: true, double: true, color: SR.oak, frame: SR.oakTrim, depth: 0.4 }); win(R, 1.7, 0.55, 2.3, { arch: 0.5, wall: PLASTER, depth: 0.4, frame: "#f2f0ea", nx: 3, k: 0.8 }); win(R, 1.7, 2.0, 4.4, { depth: 0.45, frame: "#f2f0ea", nx: 3, ny: 3, k: 1.2 }); });
  R.exit([0, 0, -0.9], "Exit to the Arts Quad", "outside", 1.3);
  b.color("#3a2f2a"); b.quad(R.mat("weave"), [-0.9, 0.012, -0.3], [0.9, 0.012, -0.3], [0.9, 0.012, -2.0], [-0.9, 0.012, -2.0]);
  // rear wall: an office door, and the round-headed window lighting the mezzanine
  at(R, H, "n", -1.3, () => srDoor(R, 1.0, 2.2, { label: "Department of Government" }));
  at(R, H, "n", 0.4, () => srWindow(R, 1.4, 2.2, 6.1, { k: 1.3 }));
  // ── flight 1: up the west wall, rising toward the doors, to the landing over the entry ──
  const R1 = 5.0, R2 = 3.4, Z1 = -2.6 - R1, zS = -2.6 - R2;
  b.at(-X + SW / 2, 0, Z1, Math.PI, () => {
    srStair(R, SW, L1, R1, { fill: "l", soffit: false });
    b.at(-SW / 2 - 0.05, 0, 0, Math.PI / 2, () => srBalustrade(R, R1, 0.2, L1 + 0.05, { rail: SR.oak, collide: false, loops: false }));
  });
  slab(R, -X, -8.3, -XI, Z1, 0); // floor in front of the first step
  // the landing over the doors
  slab(R, -X, -2.6, X, 0, L1);
  b.color(SR.ceil); b.quad(R.mat("concrete"), [-X, L1 - 0.26, -2.6], [X, L1 - 0.26, -2.6], [X, L1 - 0.26, 0], [-X, L1 - 0.26, 0]);
  b.color(SR.taupe); b.box(f, -XI, L1 - 0.3, -2.64, XI, L1 + 0.02, -2.6, "yYz");
  b.at(-XI, 0, -2.6, 0, () => srBalustrade(R, 2 * XI, L1, L1, { rail: SR.oak }));
  // ── flight 2: from the landing back up the east wall to the mezzanine ──
  b.at(X - SW / 2, L1, -2.6, 0, () => {
    srStair(R, SW, MZ - L1, R2, { soffit: true });
    b.at(-SW / 2 - 0.05, 0, 0, Math.PI / 2, () => srBalustrade(R, R2, 0.2, MZ - L1 + 0.05, { rail: SR.oak, collide: false, loops: false }));
  });
  // ── the stair down to the lower level (under flight 2), its well guarded by the balustrade along the walkway ──
  b.at(X - SW / 2, -2.6, -3.0, 0, () => srStair(R, SW, 2.6, 5.3, { soffit: false }));
  slab(R, XI, -3.0, X, 0, -2.6, "slate");
  b.at(XI, 0, -8.3, -Math.PI / 2, () => srBalustrade(R, 8.3, 0, 0, { rail: SR.oak, posts: "both" }));
  R.space.seg(XI - 0.1, -3.0, XI - 0.1, 0, 0.2, -3.2, -0.3);
  b.at(X, -2.6, -8.3, -Math.PI / 2, () => srWall(R, 8.3, 2.6, [{ u: 6.8, w: 1.0, y1: 2.45, walk: true }], { collide: false }));
  b.at(XI, -2.6, 0, Math.PI / 2, () => srWall(R, 8.3, 2.6, [], { collide: false }));
  b.at(X, -2.6, 0, Math.PI, () => srWall(R, SW, 2.6, [], { collide: false }));
  b.at(X, -2.6, -1.5, -Math.PI / 2, () => srDoor(R, 1.0, 2.05, { transom: 0.4 }));
  R.exit([X - 0.6, -2.6, -1.5], "Down to the seminar room and lounge", "lounge", 1.0);
  // ── the bowed mezzanine over the middle of the hall: study nook ──
  const zN = -10.6, bx = 2.0, sag = 1.0, Rc = (bx * bx + sag * sag) / (2 * sag), zc = zN - sag + Rc;
  const north = (x: number) => (Math.abs(x) >= bx ? zN : zc - Math.sqrt(Rc * Rc - x * x));
  const bow: [number, number][] = []; for (let i = 0; i <= 10; i++) { const x = bx - (2 * bx * i) / 10; bow.push([x, north(x)]); }
  const outline: [number, number][] = [[X, zN], ...bow, [-X, zN]];
  b.color(SR.slate); b.grid(R.mat("slateDiag"), 16, 8, (u, v) => { const x = -X + 2 * X * u, z = zS + (north(x) - zS) * v; return [x, MZ, z, 0, 1, 0]; });
  b.color(SR.ceil); b.grid(R.mat("concrete"), 16, 6, (u, v) => { const x = -X + 2 * X * u, z = zS + (north(x) - zS) * v; return [x, MZ - 0.45, z, 0, -1, 0]; }, true);
  b.color("#ffffff"); for (const [x0, z0, x1, z1] of [[-X + 0.6, zS - 0.6, X - 0.6, zS - 0.54], [-X + 0.6, -10.06, X - 0.6, -10.0], [-X + 0.6, -10.0, -X + 0.66, zS - 0.6], [X - 0.66, -10.0, X - 0.6, zS - 0.6]]) b.box(f, x0, MZ - 0.48, z0, x1, MZ - 0.45, z1, "yxXzZ");
  walkPoly(R, [[-X, zS], [X, zS], ...outline], MZ);
  // fascia: deep taupe band round the open edges, a bottom moulding
  b.color(SR.taupe); b.grid(f, outline.length - 1, 1, (u, v) => { const i = Math.min(outline.length - 2, Math.floor(u * (outline.length - 1))), t = u * (outline.length - 1) - i, p = outline[i], q = outline[i + 1], x = p[0] + (q[0] - p[0]) * t, z = p[1] + (q[1] - p[1]) * t, dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1; return [x, MZ - 0.55 + 0.62 * v, z, -dz / l, 0, dx / l]; });
  b.color(SR.taupe); b.box(f, -X, MZ - 0.55, zS, XI, MZ + 0.07, zS + 0.04, "yYZ");
  b.color(SR.taupeDark); b.box(f, -X, MZ - 0.6, zS - 0.02, XI, MZ - 0.55, zS + 0.08, "yYZ");
  srCurve(R, outline.map(([x, z]) => [x, z + 0.04] as [number, number]), MZ, { rail: SR.taupe });
  b.at(-X, 0, zS, 0, () => srBalustrade(R, X + XI, MZ, MZ, { rail: SR.taupe }));
  // the nook: two café tables, the ficus in the bow, a glass display cabinet against the west wall
  for (const [x, z, s] of [[-1.05, -8.45, 1], [0.7, -7.7, 2]] as [number, number, number][]) b.at(x, MZ, z, 0, () => cafeTable(R, "#c99a5e", "#a8743c", 2, s));
  b.at(0, MZ, -10.9, 0, () => ficus(R, 3.1));
  b.at(-X + 0.25, MZ, -6.7, Math.PI / 2, () => { b.color(SR.oak); b.box(f, -0.45, 0, -0.22, 0.45, 1.9, 0.22, "xXYz"); b.color("#dfe6e8"); b.box(R.mat("glass"), -0.4, 0.15, 0.17, 0.4, 1.82, 0.22, "Z"); b.color(SR.oakTrim); for (const y of [0.15, 0.7, 1.25, 1.82]) b.box(f, -0.4, y - 0.02, -0.18, 0.4, y + 0.02, 0.17, "Y"); b.color("#b9a98c"); for (const y of [0.17, 0.72, 1.27]) for (let i = 0; i < 4; i++) b.box(f, -0.34 + i * 0.18, y, -0.1, -0.24 + i * 0.18, y + 0.24 + (i % 2) * 0.06, 0.05); boxL(R, 0, 0, 0.9, 0.44, 0, 1.9); });
  // the arched doorway off the mezzanine (east wall), round-arched blind recesses in the plaster
  at(R, H, "e", -9.4, () => b.at(0, MZ, 0, 0, () => srDoor(R, 1.1, 1.95, { transom: 0.45 })));
  at(R, H, "e", -4.2, () => srRecess(R, 1.3, 5.0, 7.3));
  at(R, H, "w", -12.6, () => srRecess(R, 1.2, 5.8, 8.0));
  at(R, H, "w", -4.4, () => srRecess(R, 1.2, 5.4, 7.6));
  // wall handrails on brackets beside the flights
  onWall(R, H, "w", (_l, u) => srWallRail(R, u(Z1), 0.95, u(-2.6), L1 + 0.95));
  onWall(R, H, "e", (_l, u) => { srWallRail(R, u(-2.6), L1 + 0.95, u(zS), MZ + 0.95); srWallRail(R, u(-8.3), 0.95, u(-3.0), -2.6 + 0.95); });
  // ── sconces at the wainscot cap down every wall, more at the upper levels; schoolhouse pendants ──
  const sc = (side: string, u: number, y = CAP + 0.05, light = true) => at(R, H, side, u, () => srSconce(R, 0, y, { light }));
  sc("e", -12.0); sc("e", -9.0, CAP + 0.05, false); sc("e", -6.0); sc("e", -3.2, CAP + 0.05, false);
  sc("w", -12.0); sc("w", -8.7, CAP + 0.05, false);
  sc("n", 1.8); sc("n", 0.3, CAP + 0.05, false);
  sc("s", -1.45, CAP + 0.05, false); sc("s", 1.45);
  sc("s", -1.6, L1 + 1.6); sc("s", 1.6, L1 + 1.6, false);
  sc("e", -11.3, MZ + 1.6); sc("w", -10.3, MZ + 1.6); sc("w", -8.2, MZ + 1.6, false); sc("n", -1.6, MZ + 1.7, false); sc("n", 2.0, MZ + 1.7);
  srPendant(R, 0, HH, -13.4, 2.6, { k: 1.8, range: 8 }); R.lamp([0, 6.0, -4.3], "#ffe6c2", 1.2, 7, { shadow: false });
  srPendant(R, -1.4, HH, -8.6, 1.5, { light: false }); srPendant(R, 1.4, HH, -8.6, 1.5, { k: 1.6 });
  srPendant(R, 0, MZ - 0.45, -8.4, 0.5, { k: 1.2, range: 6 });
  // ── the corridor along the rear wall, both ways ──
  corridor(R, { x0: X + T, x1: 21.5, z0: -D, z1: ZC, h: 3.5, wins: [6.6, 12.6, 18.6], arches: [9.6, 15.6], pend: [5.2, 7.9, 11.4, 13.8, 17.4, 19.9],
    doors: [[5.6, "Government"], [8.1], [11.3, "Seminar room", "lounge", "Go to the seminar room and lounge"], [13.9], [17.3, "Near Eastern Studies"], [19.9]],
    w: [{ u: CZ, w: AW, y1: AYS + AR, arch: AR, walk: true }], e: [{ u: CZ, w: 1.0, y1: 2.65, walk: true }] });
  onWall(R, { x0: X + T, z0: -D, x1: 21.5, z1: ZC }, "e", (_l, u) => b.at(u(CZ), 0, 0, 0, () => srDoor(R, 1.0, 2.2, { open: false })));
  R.exit([20.9, 0, CZ], "Exit at the end of the corridor", "outside", 1.0);
  corridor(R, { x0: -9.6, x1: -X - T, z0: -D, z1: ZC, h: 3.5, wins: [-6.9], arches: [], pend: [-5.4, -8.2],
    doors: [[-5.6, "Near Eastern Studies"], [-8.2]], e: [{ u: CZ, w: AW, y1: AYS + AR, arch: AR, walk: true }], w: [{ u: CZ, w: 1.0, y1: 2.65 }] });
  onWall(R, { x0: -9.6, z0: -D, x1: -X - T, z1: ZC }, "w", (_l, u) => b.at(u(CZ), 0, 0, 0, () => srDoor(R, 1.0, 2.2)));
  R.fact("White Hall", "One of Stone Row's original buildings on the Arts Quad, built in 1868 and named for Andrew Dickson White, Cornell's first president. A $12 million restoration completed in January 2003 gutted the interior and built this central atrium as its centrepiece; Government and Near Eastern Studies moved in.");
  R.fact("The atrium", "Golden oak wainscot and arches, butter-yellow plaster, slate floors and stairs: the 2003 interior. Flights rise to the landing over the doors and on to the bowed mezzanine, a study nook with café tables above the hall.");
  return R.finish({ pos: [0, 0, -1.9], ry: 0 });
}

// ───────────────────────── White Hall: seminar room / lounge (lower level) ─────────────────────────
/** The lower-level seminar room and lounge ("handsomely appointed lounges", 2003; layout and size unverified). */
export function whiteLounge(c: Ctx): InteriorHandle {
  const R = room(c, "2002:lounge", "Seminar Room & Lounge", "White Hall");
  const b = R.b, S: SRShell = { x0: -5, z0: -7, x1: 5, z1: 0, h: 3.4, n: [-2.6, 2.6].map((u) => ({ u, w: 1.1, y0: 1.0, y1: 3.0 })), s: [{ u: 3.6, w: 1.0, y1: 2.6, walk: true }] };
  srShell(R, S);
  for (const u of [-2.6, 2.6]) at(R, S, "n", u, () => srWindow(R, 1.1, 2.0, 1.0, { k: 1.0 }));
  at(R, S, "s", 3.6, () => srDoor(R, 1.0, 2.15));
  R.exit([3.6, 0, -0.6], "Back to the White Hall atrium", "atrium", 1.0);
  // seminar table
  rug(R, -4.2, -6.2, 0.6, -1.6, "#6a3a2a", "#3a2a1c");
  b.at(-1.8, 0, -3.9, 0, () => { table(R, 3.2, 1.2, 0.76, SR.oakDark); for (const x of [-1.05, 0, 1.05]) for (const s of [-1, 1]) b.at(x, 0, s * 0.9, s > 0 ? Math.PI : 0, () => chair(R, SR.oakDark, "#6a3a2a")); boxL(R, 0, 0, 3.3, 2.5, 0, 0.8); });
  // lounge corner
  b.at(3.4, 0, -4.6, -Math.PI / 2, () => sofa(R, 2.0, "#5a3a2c"));
  b.at(2.0, 0, -6.55, 0, () => sofa(R, 0.95, "#6e4a34")); b.at(2.3, 0, -4.4, 0, () => lowTable(R, 0.9, 0.6, SR.oakDark));
  at(R, S, "e", -1.6, () => bookcase(R, 1.8, 2.2, 0.34, SR.oakDark));
  at(R, S, "w", -2.2, () => painting(R, 0, 2.15, 0.7, 2002, { kind: "landscape", aspect: 1.4, frame: "#3a2a1c" }));
  b.at(-4.4, 0, -1.2, 0, () => plant(R, 1.4, 3));
  for (const [s, u] of [["w", -5.2], ["e", -5.6], ["s", -1.0]] as [string, number][]) at(R, S, s, u, () => srSconce(R, 0, CAP + 0.05, { k: 0.6 }));
  for (const [x, z] of [[-1.8, -3.9], [2.4, -4.6]]) srPendant(R, x, 3.4, z, 0.5, { k: 1.2, range: 6 });
  R.fact("White Hall", "The 2003 restoration gave White Hall more than 65 offices, classrooms and seminar rooms and what the university called 'handsomely appointed lounges', all in the style of the atrium upstairs.");
  return R.finish({ pos: [3.6, 0, -1.2], ry: 0.3 });
}

// ───────────────────────── Morrill and McGraw: entrance hall + corridor in the same style ─────────────────────────
interface Prog {
  id: string; title: string; building: string; corr: [number, number]; arches: number[];
  /** [x, label?, exit room?, exit label?] along the corridor's rear (n) and front (s) walls. */
  front: [number, string?, string?, string?][]; rear: [number, string?, string?, string?][];
  wins: number[]; columns?: boolean; facts: [string, string][];
  /** hall half-width, depth, height; `stair`: a flight up the east wall to a landing door (upper floors). */
  X: number; D: number; HH: number; stair?: string;
  endE?: [string, string]; endW?: [string, string];
}
/**
 * A Stone Row entrance hall (7.2 × 6.3 m, 4.4 m high) entered from the Arts Quad, opening through a big oak arch into
 * the long corridor behind it (2.6 m wide, 3.5 m high) running toward both ends of the building.
 */
function stoneRowHall(c: Ctx, P: Prog): InteriorHandle {
  const R = room(c, P.id, P.title, P.building);
  const b = R.b, f = R.flat, { X, D, HH } = P, T = 0.6, C0 = -D - T, C1 = C0 - 2.9, AY = 2.55, AR = 0.8;
  const H: SRShell = { x0: -X, z0: -D, x1: X, z1: 0, h: HH, s: [{ u: 0, w: 1.7, y1: 2.85 }, { u: -2.3, w: 1.0, y0: 1.0, y1: 3.4 }, { u: 2.3, w: 1.0, y0: 1.0, y1: 3.4 }], n: [{ u: 0, w: 2.8, y1: AY + AR, arch: AR, walk: true }], floor: "slateDiag" };
  srShell(R, H);
  at(R, H, "s", 0, () => { door(R, 1.7, 2.3, { exit: true, double: true, color: SR.oak, frame: SR.oakTrim, depth: 0.55 }); win(R, 1.7, 0.55, 2.3, { arch: 0.5, wall: PLASTER, depth: 0.55, frame: "#f2f0ea", nx: 3, k: 0.8 }); });
  for (const u of [-2.3, 2.3]) at(R, H, "s", u, () => srWindow(R, 1.0, 2.4, 1.0, { depth: 0.6 }));
  R.exit([0, 0, -0.9], "Exit to the Arts Quad", "outside", 1.3);
  at(R, H, "n", 0, () => srArch(R, 2.8, AY, AR, T, { trim: 0.24 }));
  slab(R, -1.4, C0, 1.4, -D, 0, "slate");
  for (const [s, u] of [["e", -1.6], ["e", -D + 1.7], ["w", -1.6], ["w", -D + 1.7], ["n", -X + 1.2], ["n", X - 1.2]] as [string, number][]) if (!(P.stair && (s === "e" || u === X - 1.2))) at(R, H, s, u, () => srSconce(R, 0, CAP + 0.05, { light: u === -1.6 || u === -X + 1.2 }));
  srPendant(R, 0, HH, -3.2, 0.9, { k: 1.6, range: 7 });
  // the salvaged cast-iron columns (McGraw: planned for the renovated entrance)
  if (P.columns) for (const x of [-2.2, 2.2]) { const z = -D / 2 - 0.4; column(R, x, z, 0.12, HH - 0.12, { mat: "flat", color: "#3b3a38" }, 10); b.color("#3b3a38"); b.box(f, x - 0.24, HH - 0.34, z - 0.24, x + 0.24, HH - 0.12, z + 0.24); b.box(f, x - 0.5, HH - 0.12, z - 0.12, x + 0.5, HH, z + 0.12, "xXyzZ"); }
  // a flight up the east wall to a landing and the door to the upper floors
  if (P.stair) {
    const SW = 1.3, rise = 2.2, run = 3.6, z0 = -D + 1.3 + run;
    b.at(X - SW / 2, 0, z0, 0, () => { srStair(R, SW, rise, run, { fill: "l", soffit: false }); b.at(-SW / 2 - 0.05, 0, 0, Math.PI / 2, () => srBalustrade(R, run, 0.2, rise + 0.05, { rail: SR.oak, collide: false, loops: false })); });
    slab(R, X - SW, -D, X, -D + 1.3, rise); R.space.box(X - SW, -D, X, -D + 1.3, -1, rise - 0.3); b.color(SR.taupe); b.box(f, X - SW - 0.04, 0, -D, X - SW, rise, -D + 1.3, "xz");
    b.at(X - SW, 0, -D + 1.3, Math.PI / 2, () => srBalustrade(R, 1.3, rise, rise, { rail: SR.oak }));
    onWall(R, H, "e", (_l, u) => { srWallRail(R, u(z0), 0.95, u(z0 - run), rise + 0.95); b.at(u(-D + 0.65), rise, 0, 0, () => srDoor(R, 0.95, 1.6, { transom: 0.35, label: P.stair })); });
  }
  // benches along the side walls
  for (const s of P.stair ? [-1] : [-1, 1]) b.at(s * (X - 0.3), 0, -3.2, s > 0 ? -Math.PI / 2 : Math.PI / 2, () => { b.color(SR.oak); b.box(f, -0.9, 0.42, -0.2, 0.9, 0.47, 0.2); b.color(SR.oakDark); for (const x of [-0.8, 0.8]) b.box(f, x - 0.04, 0, -0.18, x + 0.04, 0.42, 0.18, "xXzZ"); boxL(R, 0, 0, 1.8, 0.4, 0, 0.47); for (const x of [-0.5, 0.5]) R.seat(x, 0.47, 0, "bench"); });
  at(R, H, "w", -D / 2, () => plaque(R, [[P.building.toUpperCase(), 1.2], "Arts Quad · Stone Row"], 0, 2.4, 0.42, { px: 40, ink: "#2a2118", bg: "#efe2c0", border: "#2a2118" }, SR.oakTrim));
  // the corridor behind the hall
  const [cx0, cx1] = P.corr;
  const S: SRShell = { x0: cx0, z0: C1, x1: cx1, z1: C0, h: 3.5, floor: "slate",
    n: [...P.wins.map((x) => ({ u: x, w: 1.1, y0: 0.85, y1: 2.85 })), ...P.rear.map(([x]) => ({ u: x, w: 0.95, y1: 2.65, walk: true }))],
    s: [{ u: 0, w: 2.8, y1: AY + AR, arch: AR, walk: true }, ...P.front.map(([x]) => ({ u: x, w: 0.95, y1: 2.65, walk: true }))],
    e: [{ u: (C0 + C1) / 2, w: 1.0, y1: 2.65, walk: true }], w: [{ u: (C0 + C1) / 2, w: 1.0, y1: 2.65, walk: true }] };
  srShell(R, S);
  for (const x of P.wins) at(R, S, "n", x, () => srSash(R, 1.1, 2.0, 0.85));
  for (const [side, list] of [["n", P.rear], ["s", P.front]] as const) for (const [x, label, to, el] of list) {
    at(R, S, side, x, () => srDoor(R, 0.95, 2.2, { label }));
    if (to) R.exit([x, 0, side === "n" ? C1 + 0.6 : C0 - 0.6], el ?? `Go to ${label}`, to, 0.9);
  }
  for (const [side, end] of [["e", P.endE], ["w", P.endW]] as const) {
    at(R, S, side, (C0 + C1) / 2, () => srDoor(R, 1.0, 2.2, { label: end?.[0] }));
    if (end) R.exit([side === "e" ? cx1 - 0.6 : cx0 + 0.6, 0, (C0 + C1) / 2], end[0], end[1], 0.9);
  }
  for (const x of P.arches) b.at(x + 0.225, 0, C0, Math.PI / 2, () => archWall(R, 2.9, 3.5, 1.45, 2.4, 2.5, 0.75, 0.45));
  for (let x = cx0 + 2.4; x < cx1 - 1.5; x += 3.0) if (P.arches.every((a) => Math.abs(a - x) > 0.8)) srPendant(R, x, 3.5, (C0 + C1) / 2, 0.55, { k: 1.25, range: 6.5, light: Math.round((x - cx0) / 3) % 2 === 0 });
  for (const [h, t] of P.facts) R.fact(h, t);
  void segL; void (null as unknown as Col);
  return R.finish({ pos: [0, 0, -1.9], ry: 0 });
}

/** Morrill Hall (2001): offices and classrooms of the language departments, in the shared style. */
export function morrillHall(c: Ctx): InteriorHandle {
  return stoneRowHall(c, {
    id: "2001:hall", title: "Morrill Hall", building: "Morrill Hall", X: 3.6, D: 6.3, HH: 4.4, stair: "Upper floors", corr: [-16, 16], arches: [-7.5, 7.5], wins: [-12, -4.5, 4.5, 12],
    front: [[-12.5, "Classroom 106"], [-9.5], [5.0, "Linguistics"], [9.5], [12.5, "Classroom 110"]],
    rear: [[-14.2, "Romance Studies"], [-9.0], [-2.2, "Linguistics"], [2.2], [9.0, "Romance Studies"], [14.2]],
    endE: ["Side exit", "outside"],
    facts: [["Morrill Hall", "Stone Row's southern building, built in 1868 and named for Justin Morrill, the sponsor of the 1862 land-grant act. Its interior was gutted and remodelled in 1973; today it houses Linguistics, Romance Studies and other language departments."]],
  });
}
/** McGraw Hall (2003): History and Anthropology, with a lecture hall, in the shared style. */
export function mcgrawHall(c: Ctx): InteriorHandle {
  return stoneRowHall(c, {
    id: "2003:hall", title: "McGraw Hall", building: "McGraw Hall", X: 4.4, D: 7.6, HH: 4.9, corr: [-13, 13], arches: [-6.5, 6.5], wins: [-9.4, -3.8, 3.8, 9.4],
    front: [[-10.5, "History"], [-8.0], [5.0, "Anthropology"], [8.2], [10.6, "Anthropology"]],
    rear: [[-11.0, "History"], [-2.2, "History"], [2.2, "Anthropology"], [11.0]],
    endE: ["Lecture hall", "lecture"], columns: true,
    facts: [["McGraw Hall", "The middle of Stone Row, built in 1872 and given by John McGraw; its tower was the first of Cornell's towers. History and Anthropology are its departments. A full interior renovation is under way, with reopening planned for 2028; salvaged cast-iron columns from the 1872 building are to be shown at the entrance."]],
  });
}
/** McGraw Hall's lecture hall (size, rake and fittings unverified): rows of seats facing a lectern and boards. */
export function mcgrawLecture(c: Ctx): InteriorHandle {
  const R = room(c, "2003:lecture", "McGraw Lecture Hall", "McGraw Hall");
  const b = R.b, W = 7, D = 12, S: SRShell = { x0: -W, z0: -D, x1: W, z1: 0, h: 5.0, floor: "slate", w: [-3, -7, -11].map((u) => ({ u, w: 1.2, y0: 1.2, y1: 4.2 })), s: [{ u: 5.6, w: 1.6, y1: 2.65, walk: true }] };
  srShell(R, S);
  for (const u of [-3, -7, -11]) at(R, S, "w", u, () => srWindow(R, 1.2, 3.0, 1.2, { k: 1.2 }));
  at(R, S, "s", 5.6, () => door(R, 1.6, 2.4, { double: true, color: SR.oak, frame: SR.oakTrim, depth: 0.3, style: "solid" }));
  R.exit([5.6, 0, -0.8], "Back to McGraw Hall", "hall", 1.1);
  // front: a low platform, lectern, boards and a screen
  b.color(SR.oakDark); b.box(R.mat("planks"), -5, 0, -D, 5, 0.2, -D + 2.4, "YZ"); R.space.floor(-5, -D, 5, -D + 2.4, 0.2);
  b.at(1.6, 0.2, -D + 1.4, 0, () => lectern(R, SR.oak));
  at(R, S, "n", -3.0, () => screen(R, 3.6, 1.2, 1.0, "chalk")); at(R, S, "n", 3.0, () => screen(R, 3.6, 1.2, 1.0, "chalk"));
  at(R, S, "n", 0, () => screen(R, 3.4, 2.0, 2.4, "screen"));
  // rows of oak chairs with a centre aisle
  for (let r = 0; r < 5; r++) for (const s of [-1, 1]) { const z = -D + 4.0 + r * 1.3; for (let k = 0; k < 5; k++) b.at(s * (1.1 + k * 0.62), 0, z, Math.PI, () => chair(R, SR.oakDark, "#6a3a2a")); boxL(R, s * (1.1 + 2 * 0.62), z, 4 * 0.62 + 0.5, 0.5, 0, 0.92); }
  for (const [s, u] of [["e", -3], ["e", -7], ["e", -11], ["s", -3], ["s", 1.5]] as [string, number][]) at(R, S, s, u, () => srSconce(R, 0, CAP + 0.05, { k: 0.65, light: u !== -7 }));
  for (const z of [-3.5, -8.5]) for (const x of [-3.5, 3.5]) srPendant(R, x, 5.0, z, 1.0, { k: 1.5, range: 7.5 });
  R.fact("McGraw Hall", "History and Anthropology classes meet in McGraw. The room shown here is the game's lecture hall in the Stone Row style; its size and layout are not documented.");
  return R.finish({ pos: [5.6, 0, -1.6], ry: 0.4 });
}
