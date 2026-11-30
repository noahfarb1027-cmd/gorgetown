/**
 * Real-life rebuilds of the most-visited non-dorm spaces (docs/INTERIORS.md: one fact sheet per space, with sources).
 * Each space here replaces the generic spec programme for one room of a spec'd building (data/interiors/<fac>.json),
 * keyed by facility + the spec room's name, so the building's entrance, doors and room ids stay what they were
 * (index.ts asks `realRoom` before it falls back to buildSpec). Geometry follows the fact sheet: plan size, ceiling,
 * glazing, the real station line-up, signature pieces. Never logos or likenesses: signs carry the places' own names,
 * figures are the generic instanced students and staff, crests and flags are plain colour fields.
 *
 * This file: the dining rooms (Okenshields, North Star, the five West Campus house dining rooms, 104West!).
 * reallib.ts: Uris Library's Cocktail Lounge, the Straight's Browsing Library, Bailey Hall's auditorium.
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { rect, put, door, win, plaque, pendant, wallRun, segL, boxL, poly, archHead, rug, column, type Opening, type Surf, type Col } from "../kit/parts";
import { sofa, table, chair, bench } from "../kit/parts";
import { painting, plant, lowTable, stage } from "../kit/furniture";
import { markEatery, stand } from "../kit/life";
import { servery, saladIsland, drinkIsland, trayStand, dishReturn, swipeStand, booth, highTop, fourTop, longTable, windowBar, soupBar, type StationKind } from "./eatery";
import { cocktailLounge, browsingLibrary, baileyAuditorium } from "./reallib";

export interface Back { to: string; label: string }
/** How a real room is entered: its id (e.g. "s5"), and the door back to where it is entered from (null: the room is the building's entrance, its door leads outside). */
export interface RealOpts { id: string; back: Back | null }
interface Real { fac: string; re: RegExp; build: (c: Ctx, o: RealOpts) => InteriorHandle }

export const REAL: Real[] = [
  { fac: "2020", re: /^okenshields/i, build: (c, o) => okenshields(c, o) },
  { fac: "3204", re: /north star/i, build: (c, o) => northStar(c, o) },
  { fac: "3032", re: /becker house dining/i, build: (c, o) => houseHall(c, o, BECKER) },
  { fac: "3031", re: /cook house dining/i, build: (c, o) => houseHall(c, o, COOK) },
  { fac: "3033", re: /jansen/i, build: (c, o) => houseHall(c, o, BETHE) },
  { fac: "3034", re: /keeton house dining/i, build: (c, o) => houseHall(c, o, KEETON) },
  { fac: "3035", re: /rose house dining/i, build: (c, o) => houseHall(c, o, ROSE) },
  { fac: "4759", re: /^dining room/i, build: (c, o) => west104(c, o) },
  { fac: "2010", re: /cocktail lounge/i, build: (c, o) => cocktailLounge(c, o) },
  { fac: "2020", re: /browsing library/i, build: (c, o) => browsingLibrary(c, o) },
  { fac: "1024", re: /bailey hall auditorium/i, build: (c, o) => baileyAuditorium(c, o) },
];
/** The rebuilt rooms by their room ids today (fac:room), for the walk test's default list (dev/interior.ts) and screenshots. */
export const REAL_QA = ["2020:s5", "3204:r0", "3032:r0", "3031:r0", "3033:r0", "3034:r0", "3035:r0", "4759:r0", "2010:s2", "2020:s1", "1024:r0"];
export function realFor(fac: string, name: string): Real | undefined { return REAL.find((r) => r.fac === fac && r.re.test(name)); }

const DARK: Col = "#2b2d2f";
/** The door the room is entered by: on the south wall at x, with its exit (back to the building, or outside). */
export function entryDoor(R: Room, S: { x0: number; z0: number; x1: number; z1: number }, x: number, o: RealOpts, w = 2.0, h = 2.5, color: Col = DARK, frame: Col = DARK, outside = "Exit to campus") {
  put(R, S, "s", x, () => door(R, w, h, { exit: true, color, frame, depth: 0.3 }));
  R.exit([x, 0, S.z1 - 0.9], o.back ? o.back.label : outside, o.back ? o.back.to : "outside", 1.3);
}
/** Row of servery stations along the north wall (z = z0), centred on x = cx, customers facing −z. */
function stationRow(R: Room, cx: number, z0: number, list: [string, StationKind][], o: { sw?: number; gap?: number; body?: Col; signY?: number; tile?: Col } = {}) {
  const sw = o.sw ?? 3.0, gap = o.gap ?? 0.2, span = list.length * sw + (list.length - 1) * gap;
  list.forEach(([nm, k], i) => R.b.at(cx - span / 2 + sw / 2 + i * (sw + gap), 0, z0 + 1.3, 0, () => servery(R, sw, nm, k, { seed: i + 3, body: o.body, signY: o.signY ?? 2.35, tile: o.tile ?? (i % 2 ? "#e9e6de" : "#dfe4e2") })));
  return span;
}
/** A diner or two waiting at the tray rail of the stations at x (world), z = row front. */
function waiting(R: Room, xs: number[], z: number) { for (const x of xs) R.b.at(x, 0, z, Math.PI, () => stand(R, 0, 0, "queue", "dining")); }
/** Big station lettering mounted on a wall / soffit (North Star's white serveries carry their names in large letters). */
function letters(R: Room, text: string, x: number, y: number, z: number, h: number, ink = "#2b2d2f", bg = "#f4f2ec") {
  R.b.at(x, 0, z, 0, () => plaque(R, text, 0, y, h, { font: "sans", bold: true, px: 64, ink, bg, pad: 10 }, null));
}

// ───────────────────────── Okenshields (Willard Straight Hall, lower level) ─────────────────────────
/**
 * Okenshields (docs/INTERIORS.md §Okenshields): the Straight's all-you-care-to-eat dining room on its southwest lower
 * level, which in 2021 absorbed the Ivy Room next door (the WWII mess hall, remembered for its big wooden tables and
 * benches and the crests along its walls) as overflow seating. Diners enter through the Ivy Room (or the Elmhirst Room
 * door); the old staircase into Okenshields became exit-only. The serving line keeps the wok station and a grill
 * serving the Ivy Room's burgers and grilled cheese. Stone and quartersawn oak, timber-beamed ceiling, leaded windows.
 */
export function okenshields(c: Ctx, o: RealOpts): InteriorHandle {
  const R = new Room({ id: `2020:${o.id}`, title: "Okenshields", crumbs: ["CENTRAL CAMPUS", "WILLARD STRAIGHT HALL"], quality: c.quality, bg: "#0f0c09", ambDay: [0.34, 0.32, 0.3], ambNight: [0.05, 0.05, 0.06], tess: 0.95, aoDist: 1.6, bounce: 0.4 });
  const b = R.b, f = R.flat, X0 = -14, X1 = 13, D = 24, H = 3.9, XS = 2.0, oak = "#5a3a22", oakL = "#8a6040", S = { x0: X0, z0: -D, x1: X1, z1: 0 };
  const stone: Surf = { mat: "limestone", color: "#d4c9b0" }, plaster: Surf = { mat: "concrete", color: "#e4dac4" };
  // west wall: deep-set leaded windows (the Straight's southwest side drops away down the slope)
  const wW = [-4, -10, -15.4, -22.2].map((u) => ({ u, w: 1.5, y0: 1.0, y1: 3.2 }));
  rect(R, { ...S, h: H, wall: plaster, dado: { h: 1.25, mat: "grain", color: oak }, floor: { mat: "tileBig", color: "#8f8676" }, ceil: { mat: "concrete", color: "#e2d8c2" }, w: [...wW, { u: -19.2, w: 1.3, y1: 2.3 }], s: [{ u: 7.5, w: 2.0, y1: 2.5 }, { u: 11.2, w: 1.2, y0: 1.0, y1: 3.0 }], reveal: 0.55 });
  for (const op of wW) put(R, S, "w", op.u, () => win(R, 1.5, 2.2, 1.0, { leaded: true, depth: 0.55, frame: "#6e6656", nx: 2, ny: 3, k: 0.85, wall: stone }));
  put(R, S, "s", 11.2, () => win(R, 1.2, 2.0, 1.0, { leaded: true, depth: 0.55, frame: "#6e6656", nx: 2, k: 0.7 }));
  // the door from the Straight into the Ivy Room (the way in), and the old staircase: exit only
  entryDoor(R, S, 7.5, o, 2.0, 2.5, oak, "#cfc4aa");
  put(R, S, "w", -19.2, () => { door(R, 1.3, 2.3, { exit: true, color: oak, frame: "#cfc4aa", depth: 0.4 }); plaque(R, [["EXIT ONLY", 1.2], "stairs up to the Straight"], 0, 2.7, 0.34, { font: "sans", bold: true, px: 40, ink: "#f4efe2", bg: "#7a2a24" }, null); });
  R.exit([X0 + 0.9, 0, -19.2], o.back ? "Exit only: stairs up to the Straight" : "Exit to campus", o.back ? o.back.to : "outside", 1.0);
  // the wall between Okenshields (west) and the old Ivy Room (east): two wide arched openings
  const arches: Opening[] = [{ u: 5, w: 3.2, y1: 2.9, walk: true }, { u: 15.5, w: 3.2, y1: 2.9, walk: true }];
  b.at(XS, 0, 0, Math.PI / 2, () => { wallRun(R, plaster, D, 1.25, H, arches, { reveal: 0.25, collide: false }); wallRun(R, { mat: "grain", color: oak }, D, 0, 1.25, arches, { reveal: 0.25 }); for (const a of arches) b.at(a.u, 0, 0, 0, () => archHead(R, a.w, 2.9 - 1.0, 1.0, plaster, 0.25)); });
  b.at(XS, 0, -D, -Math.PI / 2, () => { const ops = arches.map((a) => ({ ...a, u: D - a.u })); wallRun(R, plaster, D, 1.25, H, ops, { reveal: 0, collide: false }); wallRun(R, { mat: "grain", color: oak }, D, 0, 1.25, ops, { reveal: 0, collide: false }); for (const a of ops) b.at(a.u, 0, 0, 0, () => archHead(R, a.w, 1.9, 1.0, plaster, 0)); });
  // timber-beamed ceiling over both rooms
  b.color(oak); for (let z = -1.5; z > -D; z -= 3) b.box(R.mat("grain"), X0, H - 0.34, z - 0.14, X1, H, z + 0.14, "yzZ");
  b.color("#4a3020"); for (const x of [-8, -2, 7.5]) b.box(R.mat("grain"), x - 0.17, H - 0.42, -D, x + 0.17, H - 0.34, 0, "yxX");
  markEatery(R, "dining", true);
  // ── Okenshields: the serving line along the north wall, wok station first ──
  stationRow(R, -5.9, -D, [["Wok", "wok"], ["Grill", "grill"], ["Chef's Table", "hot"], ["Pizza", "pizza"]], { sw: 3.0, gap: 0.2, body: "#6b4a30", signY: 2.25 });
  waiting(R, [-10.2, -9.0, -6.8, -3.4, -0.4], -D + 2.95);
  R.b.at(-7.6, 0, -D + 6.6, 0, () => saladIsland(R, 3.4, 2));
  R.b.at(-2.0, 0, -D + 6.6, 0, () => drinkIsland(R, 2.3, 2));
  put(R, S, "w", -1.4, () => R.b.at(0, 0, 0.3, 0, () => soupBar(R, 1.8)));
  put(R, S, "w", -7.2, () => R.b.at(0, 0, 0.32, 0, () => trayStand(R)));
  put(R, S, "n", 4.1, () => R.b.at(0, 0, 0.0, 0, () => dishReturn(R, 2.0)));
  put(R, S, "s", -6.5, () => plaque(R, [["OKENSHIELDS", 1.25], "Willard Straight Hall"], 0, 2.4, 0.42, { px: 44, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }));
  // seating: four-tops and a long table under the beams
  for (const z of [-11.2, -14.0]) for (const x of [-11.6, -8.6, -5.6, -2.6]) b.at(x, 0, z, 0, () => fourTop(R, oakL, "#7a2a24"));
  for (const z of [-3.6, -7.0]) b.at(-6.5, 0, z, 0, () => longTable(R, 8.6, oakL, "#7a2a24", "#2f4a3a"));
  // ── the old Ivy Room: big wooden tables with benches, crests (plain painted shields) along the walls ──
  for (const z of [-4.6, -9.4, -14.2, -19.0]) b.at(7.6, 0, z, 0, () => { table(R, 6.0, 1.15, 0.76, "#6e4a2c", { solid: true }); for (const s of [-1, 1]) b.at(0, 0, s * 0.86, s > 0 ? Math.PI : 0, () => bench(R, 5.6, "#5a3a22", false)); for (let i = 0; i < 8; i++) for (const s of [-1, 1]) R.seat(-2.45 + i * 0.7, 0.46, s * 0.86, "bench", -s); boxL(R, 0, 0, 6.0, 2.4, 0, 0.8); });
  const crest = (col: Col, col2: Col) => { b.color("#3a2a1c"); poly(R, f, [[-0.34, 0.42], [0.34, 0.42], [0.34, 0.0], [0, -0.45], [-0.34, 0.0]], 0.02); b.color(col); poly(R, f, [[-0.29, 0.37], [0.29, 0.37], [0.29, 0.0], [0, -0.39], [-0.29, 0.0]], 0.03); b.color(col2); b.box(f, -0.29, 0.06, 0.03, 0.29, 0.16, 0.035, "Z"); };
  const crestCols: [Col, Col][] = [["#1f3f6a", "#e8c860"], ["#5a1f2a", "#f1ede2"], ["#2a5a3a", "#f1ede2"], ["#6a4a8a", "#e8c860"], ["#1c1c1c", "#e8a030"], ["#2c56a8", "#f1ede2"], ["#8a2a24", "#2b2d2f"], ["#3a6a8a", "#f1ede2"]];
  for (let i = 0; i < 8; i++) put(R, S, "e", -2.2 - i * 2.7, () => b.at(0, 2.35, 0, 0, () => crest(...crestCols[i])));
  put(R, S, "n", 9.4, () => plaque(R, [["THE IVY ROOM", 1.2], "Built as a mess hall in the Second World War", "Okenshields seating since 2021"], 0, 2.4, 0.62, { px: 40, ink: "#2a2118", bg: "#d9c9a0", border: "#2a2118" }));
  b.at(4.3, 0, -1.8, 0, () => swipeStand(R, "dining"));
  // lighting: iron lanterns under the beams, warm
  for (const z of [-3, -9, -15, -21]) { for (const x of [-11, -5]) pendant(R, x, H, z, 0.9, "lantern", 1.6, 7, "#ffd9a0", "#231f1b"); pendant(R, 7.6, H, z + 0.6, 0.9, "lantern", 1.6, 7, "#ffd9a0", "#231f1b"); }
  R.fact("Okenshields", "The Straight's all-you-care-to-eat dining room. In 2021 it absorbed the Ivy Room next door — built as a mess hall during the Second World War — whose big wooden tables became Okenshields' overflow seating. You come in through the old Ivy Room; the stairs at the far end are exit-only.");
  return R.finish({ pos: [7.5, 0, -2.4], ry: 0.35 });
}

// ───────────────────────── North Star (Appel Commons, second floor) ─────────────────────────
/**
 * North Star Dining Room (docs/INTERIORS.md §North Star): Appel Commons' second floor, renovated 2022 by Richard
 * McElhiney Architects — an open-kitchen food hall: white serveries lettered with their station names (GREENS,
 * AL FORNO, CHEF'S TABLE …) set out as separate counters with room to walk around them, a warm wood-slat ceiling with
 * long linear pendants, floor-to-ceiling glass on two sides, grey floor, black bistro chairs. Serves 3,000+ meals a day.
 */
export function northStar(c: Ctx, o: RealOpts): InteriorHandle {
  const R = new Room({ id: `3204:${o.id}`, title: "North Star Dining Room", crumbs: ["NORTH CAMPUS", "APPEL COMMONS"], quality: c.quality, bg: "#101010", ambDay: [0.42, 0.42, 0.41], ambNight: [0.06, 0.06, 0.07], tess: 1.15, aoDist: 1.6 });
  const b = R.b, f = R.flat, W = 19, D = 26, H = 4.5, S = { x0: -W, z0: -D, x1: W, z1: 0 }, slat = "#c48a4e", wh: Col = "#f1eee8";
  const gW: Opening[] = [-3.5, -9.5, -15.5, -21.5].map((u) => ({ u, w: 5.6, y0: 0.15, y1: H - 0.35 }));
  const gN: Opening[] = [-15, -9, -3].map((u) => ({ u, w: 5.6, y0: 0.15, y1: H - 0.35 }));
  rect(R, { ...S, h: H, wall: { mat: "flat", color: "#efede8" }, floor: { mat: "concrete", color: "#8d8e8a" }, ceil: { mat: "slats", color: slat }, w: gW, n: gN, s: [{ u: -12, w: 2.2, y1: 2.6 }] });
  for (const op of gW) put(R, S, "w", op.u, () => win(R, 5.6, H - 0.5, 0.15, { frame: DARK, nx: 3, ny: 1, k: 0.85 }));
  for (const op of gN) put(R, S, "n", op.u, () => win(R, 5.6, H - 0.5, 0.15, { frame: DARK, nx: 3, ny: 1, k: 0.85 }));
  // in from the stair hall (Appel's ground floor: Ezra's, the fitness centre)
  entryDoor(R, S, -12, o, 2.2, 2.6, DARK, DARK, "Exit to North Campus");
  // the wood-slat ceiling: slats across the room on dark battens, long linear pendants between them
  b.color("#6a4a30"); for (let z = -1.6; z > -D; z -= 3.2) b.box(R.mat("grain"), -W, H - 0.22, z - 0.08, W, H, z + 0.08, "yzZ");
  b.occ = false;
  for (const z of [-3.5, -8.5, -13.5, -18.5]) for (const [x0, x1] of [[-17, -9], [-7, 1]] as [number, number][]) { b.color(DARK); b.box(f, x0, H - 1.05, z - 0.05, x1, H - 0.97, z + 0.05, "xXyYzZ"); for (const x of [x0 + 0.3, x1 - 0.3]) b.box(f, x - 0.008, H - 0.97, z - 0.008, x + 0.008, H - 0.32, z + 0.008, "xXzZ"); b.glow([2.0, 1.75, 1.35], [2.6, 2.1, 1.5]); b.box(f, x0 + 0.05, H - 1.06, z - 0.03, x1 - 0.05, H - 1.05, z + 0.03, "y"); b.glow(null); R.lamp([(x0 + x1) / 2, H - 1.2, z], "#ffe2b8", 2.6, 8, { day: 0.5, shadow: false }); }
  b.occ = true;
  markEatery(R, "dining", true);
  // ── the open kitchen: separate white serveries along the east wall, lettered with their names ──
  const st: [string, string, StationKind, number][] = [["GREENS", "Salads · grain bowls", "salad", -4.2], ["AL FORNO", "Pizza from the hearth", "pizza", -8.4], ["CHEF'S TABLE", "Entrées · sides", "hot", -12.6], ["GRILL", "Burgers · fries", "grill", -16.8], ["WOK", "Stir-fry to order", "wok", -21.0]];
  for (const [nm, sub, k, z] of st) {
    b.at(W - 1.3, 0, z, -Math.PI / 2, () => { servery(R, 3.6, nm, k, { seed: Math.round(-z), body: wh, tile: "#f4f2ec" }); b.color(wh); b.box(f, -1.9, H - 1.35, -1.4, 1.9, H - 0.32, -1.3, "Z"); b.at(0, 0, -1.28, 0, () => plaque(R, [[nm, 1.3], [sub, 0.5]], 0, H - 0.84, 0.82, { font: "sans", bold: true, px: 60, ink: "#2b2d2f", bg: "#f4f2ec" }, null)); });
  }
  for (const z of [-4.8, -8.0, -12.2, -17.2, -20.6]) b.at(W - 3.0, 0, z, Math.PI / 2, () => stand(R, 0, 0, "queue", "dining"));
  // GREENS island and the beverage island, free-standing in front of the kitchen
  b.at(9.5, 0, -7.0, Math.PI / 2, () => saladIsland(R, 3.8, 4));
  b.at(9.5, 0, -15.5, Math.PI / 2, () => drinkIsland(R, 2.6, 4));
  put(R, S, "n", 6.5, () => R.b.at(0, 0, 0.0, 0, () => dishReturn(R, 2.6)));
  put(R, S, "s", -4.5, () => R.b.at(0, 0, 0.32, 0, () => trayStand(R)));
  b.at(-8.4, 0, -1.9, 0, () => swipeStand(R, "dining"));
  put(R, S, "s", 4, () => plaque(R, [["NORTH STAR", 1.3], "Appel Commons · Dining Room"], 0, 2.4, 0.6, { font: "sans", bold: true, px: 50, ink: "#f4f2ec", bg: "#2b2d2f" }, null));
  // seating: black bistro chairs; four-tops by the glass, long tables in the middle, high-tops along the kitchen aisle
  const bistro = "#1d1e20";
  for (const z of [-4.5, -8.5, -12.5, -16.5, -20.5]) b.at(-16.6, 0, z, 0, () => fourTop(R, "#c9a271", bistro));
  for (const x of [-14, -10.5, -7, -3.5]) b.at(x, 0, -23.4, 0, () => fourTop(R, "#c9a271", bistro));
  for (const z of [-6.5, -11.5, -16.5]) b.at(-7.2, 0, z, 0, () => longTable(R, 9.2, "#c9a271", bistro));
  for (const z of [-5.5, -9.5, -13.5, -17.5, -21.5]) b.at(3.6, 0, z, 0, () => highTop(R, 3, "#e8e2d6", bistro));
  R.fact("North Star Dining Room", "On the second floor of Appel Commons (2000). Its 2022 renovation relocated and re-created every food station as an open kitchen — lettered white serveries, a wood-slat ceiling, floor-to-ceiling glass — and added seats. Appel serves more than 3,000 meals a day.");
  return R.finish({ pos: [-12, 0, -2.4], ry: -0.55 });
}

// ───────────────────────── West Campus house dining rooms ─────────────────────────
interface House {
  fac: string; title: string; house: string; W: number; D: number; H: number;
  floor: Surf; wall: Surf; ceil: Surf; roof: "flat" | "gable" | "shed";
  /** glazing: east wall bays (full height), west wall bays, north wall bays */
  east: number; west: number; north: number; sill: number;
  stations: [string, StationKind][]; body: Col; wood: Col; seat: Col; pend: string;
  stage?: boolean; mobile?: boolean; flags?: boolean; partition?: boolean; rising?: boolean; lower?: boolean;
  facts: [string, string][];
}
const BECKER: House = { fac: "3032", title: "Becker House Dining Room", house: "CARL BECKER HOUSE", W: 26, D: 22, H: 6.4, floor: { mat: "planks", color: "#b08a5c" }, wall: { mat: "flat", color: "#efece4" }, ceil: { mat: "planks", color: "#c9a27a" }, roof: "gable", east: 4, west: 0, north: 2, sill: 0.45,
  stations: [["Chef's Table", "hot"], ["Grill", "grill"], ["Wok", "wok"], ["Deli", "deli"], ["Desserts", "dessert"]], body: "#7a5a3c", wood: "#c9a271", seat: "#7a2a24", pend: "shade", stage: true,
  facts: [["Becker House Dining Room", "The dining pavilion of Carl Becker House (2006), the second of the five West Campus houses — about 220 seats, with a small stage and A/V at one end for house events. The house's common room with its fireplace and a 1937 Steinway baby grand is next door."]] };
const COOK: House = { fac: "3031", title: "Cook House Dining Room", house: "ALICE COOK HOUSE", W: 26, D: 20, H: 5.0, floor: { mat: "planks", color: "#a98458" }, wall: { mat: "flat", color: "#f0ede6" }, ceil: { mat: "acoustic", color: "#efede8" }, roof: "flat", east: 4, west: 0, north: 0, sill: 0.6,
  stations: [["Hot Entrées", "hot"], ["Grill", "grill"], ["Pizza", "pizza"], ["Deli", "deli"], ["Desserts", "dessert"]], body: "#6b5440", wood: "#b9915e", seat: "#2f4a6e", pend: "globe", partition: true,
  facts: [["Cook House Dining Room", "Alice Cook House opened in August 2004, the first of the five West Campus houses. Its dining room seats about 270 and opens through a folding partition into the house's common room and lounge (about 145 more)."]] };
const BETHE: House = { fac: "3033", title: "Jansen's Dining Room", house: "HANS BETHE HOUSE", W: 26, D: 22, H: 6.0, floor: { mat: "planks", color: "#b6905e" }, wall: { mat: "flat", color: "#f1efe9" }, ceil: { mat: "flat", color: "#f3f1ec" }, roof: "flat", east: 4, west: 0, north: 3, sill: 0.5,
  stations: [["Hot Entrées", "hot"], ["Pizza", "pizza"], ["Grill", "grill"], ["Deli", "deli"], ["Soup", "soup"]], body: "#6b5440", wood: "#c9a271", seat: "#3d5a4c", pend: "disc", mobile: true,
  facts: [["Jansen's Dining Room", "On Bethe House's first level, past the lobby; open to all of campus. The mobile overhead, 'Stellasynthesis', won a student design competition. Outside the door hangs 'The Oracle', painted for the house by Frederick J. Brown in 2008."]] };
const KEETON: House = { fac: "3034", title: "Keeton House Dining Room", house: "WILLIAM KEETON HOUSE", W: 26, D: 20, H: 4.4, floor: { mat: "tileBig", color: "#b5afa2" }, wall: { mat: "flat", color: "#eeebe3" }, ceil: { mat: "acoustic", color: "#efede8" }, roof: "flat", east: 4, west: 0, north: 0, sill: 2.3,
  stations: [["Hot Entrées", "hot"], ["Grill", "grill"], ["Pasta", "pasta"], ["Deli", "deli"], ["Desserts", "dessert"]], body: "#6b5440", wood: "#b08a5c", seat: "#7a2a24", pend: "shade", lower: true,
  facts: [["Keeton House Dining Room", "On the ground (lower) level of William Keeton House (2005), open to the public in public hours; the house library, computer lab and seminar room are on the floor above."]] };
const ROSE: House = { fac: "3035", title: "Rose House Dining Room", house: "FLORA ROSE HOUSE", W: 30, D: 24, H: 5.6, floor: { mat: "planks", color: "#b38d60" }, wall: { mat: "flat", color: "#f3f2ee" }, ceil: { mat: "flat", color: "#f5f4f0" }, roof: "shed", east: 5, west: 5, north: 5, sill: 0.2,
  stations: [["Hot Entrées", "hot"], ["Asian", "wok"], ["Grill", "grill"], ["Deli", "deli"], ["Desserts", "dessert"]], body: "#f1efe9", wood: "#c9a271", seat: "#2f4a6e", pend: "globe", flags: true, rising: true,
  facts: [["Rose House Dining Room", "One of the largest West Campus dining rooms — about 350 seats. Floor-to-ceiling windows look out over the Ithaca valley; from the door the room seems to slope away, the windows growing as they go. Flags hang from the ceiling over a bright white servery: hot entrées, an Asian station, grill, deli and salad bar."]] };

function houseHall(c: Ctx, o: RealOpts, h: House): InteriorHandle {
  const R = new Room({ id: `${h.fac}:${o.id}`, title: h.title, crumbs: ["WEST CAMPUS", h.house], quality: c.quality, bg: "#111010", ambDay: [0.4, 0.4, 0.39], ambNight: [0.06, 0.06, 0.07], tess: 1.15, aoDist: 1.6 });
  const b = R.b, f = R.flat, W = h.W / 2, D = h.D, H = h.H, S = { x0: -W, z0: -D, x1: W, z1: 0 };
  // Rose: the servery is by the door and the room runs out toward the valley glass; the others: servery on the west wall
  const south = !!h.rising, ex = south ? W - 3.5 : -W + 3.5;
  // the roof profile: flat, a gable (ridge along z) or a shed rising toward the far (north) glass
  const top = (x: number, z: number) => h.roof === "gable" ? H + 2.2 * (1 - Math.abs(x) / W) : h.roof === "shed" ? H + 1.6 * (-z / D) : H;
  const bayW = 3.8;
  const bays = (n: number, len: number, from: number) => Array.from({ length: n }, (_, i) => from - (i + 0.5) * (len / n));
  // glazing: full-height bays (lower level: a band of high windows); Rose's side windows grow toward the far end
  const eU = bays(h.east, D - 3, -1.5), wU = bays(h.west, D - 3, -1.5), nU = bays(h.north, 2 * W - 3, W - 1.5);
  const side = (u: number): [number, number] => h.rising ? [Math.max(0.2, 1.5 - 1.3 * (-u / D)), Math.min(H - 0.3, 2.6 + 3.0 * (-u / D))] : h.lower ? [h.sill, H - 0.35] : [h.sill, H - 0.5];
  const ops = (us: number[], n: boolean): Opening[] => us.map((u) => { const [y0, y1] = n ? [h.sill, H - 0.4] : side(u); return { u, w: bayW, y0, y1 }; });
  const eOps = ops(eU, false), wOps = ops(wU, false), nOps = h.stage ? [] : ops(nU, true);
  rect(R, { ...S, h: H, wall: h.wall, floor: h.floor, ceil: h.roof === "flat" ? h.ceil : null, e: eOps, w: wOps, n: nOps, s: [{ u: ex, w: 2.2, y1: 2.6 }], dado: h.lower ? undefined : { h: 0.9, mat: "grain", color: h.wood } });
  for (const [sd, list] of [["e", eOps], ["w", wOps], ["n", nOps]] as [string, Opening[]][]) for (const op of list) put(R, S, sd, op.u, () => win(R, bayW, op.y1 - (op.y0 ?? 0), op.y0 ?? 0, { frame: "#3a3d40", nx: 2, ny: op.y1 - (op.y0 ?? 0) > 3 ? 2 : 1, k: 0.85 }));
  entryDoor(R, S, ex, o, 2.2, 2.6, "#3a3d40", "#3a3d40", "Exit to West Campus");
  // roofs above H: gable ends / shed side walls (Rose: glass clerestory over the far wall), sloping boards, glulam beams
  if (h.roof !== "flat") {
    const m = R.mat(h.wall.mat), n = 12; b.color(h.wall.color);
    if (h.roof === "gable") for (const z of [0, -D]) for (let i = 0; i < n; i++) { const x0 = -W + (2 * W * i) / n, x1 = -W + (2 * W * (i + 1)) / n, q = z === 0; b.quad(m, q ? [x1, H, z] : [x0, H, z], q ? [x0, H, z] : [x1, H, z], q ? [x0, top(x0, z), z] : [x1, top(x1, z), z], q ? [x1, top(x1, z), z] : [x0, top(x0, z), z]); }
    else for (const x of [-W, W]) for (let i = 0; i < n; i++) { const z0 = -(D * i) / n, z1 = -(D * (i + 1)) / n, e = x > 0; b.quad(m, e ? [x, H, z1] : [x, H, z0], e ? [x, H, z0] : [x, H, z1], e ? [x, top(x, z0), z0] : [x, top(x, z1), z1], e ? [x, top(x, z1), z1] : [x, top(x, z0), z0]); }
    if (h.roof === "shed") { b.glow([1.55, 1.75, 2.05], [0.035, 0.05, 0.1]); b.quad(f, [-W, H, -D + 0.01], [W, H, -D + 0.01], [W, top(W, -D), -D + 0.01], [-W, top(-W, -D), -D + 0.01]); b.glow(null); b.color("#3a3d40"); for (let x = -W + 1.5; x < W; x += 3) b.box(f, x - 0.04, H, -D + 0.01, x + 0.04, top(x, -D), -D + 0.06, "xXZ"); }
    b.color(h.ceil.color); b.grid(R.mat(h.ceil.mat), h.roof === "gable" ? 2 : 1, 6, (u, v) => { const x = -W + 2 * W * u, z = -D * v; const y = top(x, z), nx = h.roof === "gable" ? (x < 0 ? -2.2 / W : 2.2 / W) : 0, nz = h.roof === "shed" ? -1.6 / D : 0, l = Math.hypot(nx, 1, nz); return [x, y, z, nx / l, -1 / l, nz / l]; }, true);
    b.color("#7a5634"); for (let z = -2; z > -D; z -= 4) { if (h.roof === "gable") for (const s of [-1, 1]) b.beam(R.mat("grain"), [s * W, H - 0.1, z], [0, top(0, z) - 0.2, z], 0.24, 0.42, [0, 1, 0], "xXyY"); else b.beam(R.mat("grain"), [-W, top(-W, z) - 0.2, z], [W, top(W, z) - 0.2, z], 0.24, 0.42, [0, 1, 0], "xXyY"); }
  }
  markEatery(R, "dining", true);
  const n = h.stations.length, sw = 3.0, span = n * sw + (n - 1) * 0.2;
  let zA: number, zB: number, xa: number, xb: number; // the seating field
  if (!south) { // stations along the west wall (from the north corner toward the door), islands in front of them
    h.stations.forEach(([nm, k], i) => b.at(-W + 1.3, 0, -D + 1.6 + sw / 2 + i * (sw + 0.2), Math.PI / 2, () => servery(R, sw, nm, k, { seed: i + h.fac.length, body: h.body, signY: 2.4 })));
    for (let i = 0; i < n; i += 2) b.at(-W + 3.0, 0, -D + 1.6 + sw / 2 + i * (sw + 0.2) + 0.6, -Math.PI / 2, () => stand(R, 0, 0, "queue", "dining"));
    put(R, S, "w", -1.4, () => R.b.at(0, 0, 0.32, 0, () => trayStand(R)));
    b.at(-W + 6.6, 0, -D + 5.6, Math.PI / 2, () => saladIsland(R, 3.2, 3)); b.at(-W + 6.6, 0, -D + 11.2, Math.PI / 2, () => drinkIsland(R, 2.3, 3));
    b.at(-W + 6.6, 0, -2.4, 0, () => swipeStand(R, "dining"));
    put(R, S, "s", -W + 9.6, () => R.b.at(0, 0, 0, 0, () => dishReturn(R, 2.4)));
    zA = -3.8; zB = h.stage ? -D + 5.2 : -D + 1.6; xa = -W + 9.2; xb = W - 2.0;
  } else { // Rose: the bright white servery runs along the south wall by the door, glass everywhere else
    h.stations.forEach(([nm, k], i) => b.at(-W + 1.0 + sw / 2 + i * (sw + 0.2), 0, -1.3, Math.PI, () => servery(R, sw, nm, k, { seed: i + 7, body: h.body, signY: 2.4, tile: "#f7f6f2" })));
    for (const x of [-W + 2.6, -W + 8.8, -W + 12.1]) b.at(x, 0, -2.95, 0, () => stand(R, 0, 0, "queue", "dining"));
    b.glow([1.8, 1.8, 1.75], [2.0, 2.0, 1.95]); b.box(f, -W + 0.4, H - 0.02, -3.2, -W + 1 + span, H, -0.3, "y"); b.glow(null); R.lamp([-W + 1 + span / 2, H - 0.5, -1.8], "#f4f8ff", 3.0, 10, { day: 0.6, shadow: false });
    b.at(-W + 5.0, 0, -6.4, 0, () => saladIsland(R, 3.6, 5)); b.at(-W + 11.6, 0, -6.4, 0, () => drinkIsland(R, 2.4, 5));
    put(R, S, "s", -W + 3.2 + span, () => R.b.at(0, 0, 0, 0, () => dishReturn(R, 2.2)));
    put(R, S, "e", -1.0, () => R.b.at(0, 0, 0.32, 0, () => trayStand(R)));
    b.at(ex - 2.2, 0, -2.2, 0, () => swipeStand(R, "dining"));
    zA = -9.4; zB = -D + 1.6; xa = -W + 2.0; xb = W - 2.0;
  }
  put(R, S, "s", south ? ex - 3.2 : W - 3.2, () => plaque(R, [[h.title, 1.2], h.house.replace(/\b(\w)(\w*)/g, (_, a: string, z: string) => a + z.toLowerCase())], 0, 2.3, 0.55, { font: "sans", px: 44, ink: "#ffffff", bg: "#3a3d40" }, null));
  // stage at the north end (Becker): low platform, screen, two plain-coloured house banners
  if (h.stage) { b.at(3.5, 0, -D + 3.2, 0, () => stage(R, 9, 3.2, 0.6, { mat: "planks", color: "#7a5634" })); put(R, S, "n", 3.5, () => { b.color("#1c1f22"); b.box(f, -2.4, 2.0, 0.02, 2.4, 4.6, 0.06, "xXyYZ"); b.glow([0.4, 0.45, 0.55]); b.box(f, -2.3, 2.1, 0.06, 2.3, 4.5, 0.065, "Z"); b.glow(null); }); for (const x of [-2.0, 9.0]) put(R, S, "n", x, () => { b.occ = false; b.color(x < 0 ? "#7a2a24" : "#2f4a6e"); b.box(f, -0.6, 2.2, 0.08, 0.6, 5.0, 0.1, "Z"); b.color("#e8c860"); b.box(f, -0.6, 2.5, 0.1, 0.6, 2.62, 0.11, "Z"); b.occ = true; }); }
  // the folding partition into the common room (Cook), closed: accordion panels across the south wall
  if (h.partition) put(R, S, "s", W - 6.0, () => { for (let i = 0; i < 16; i++) { b.color(i % 2 ? "#d9d4c8" : "#cfc9bc"); b.quad(f, [-4 + i * 0.5, 0, 0.04 + (i % 2) * 0.12], [-3.5 + i * 0.5, 0, 0.04 + ((i + 1) % 2) * 0.12], [-3.5 + i * 0.5, 3.4, 0.04 + ((i + 1) % 2) * 0.12], [-4 + i * 0.5, 3.4, 0.04 + (i % 2) * 0.12]); } b.color("#8f9499"); b.box(f, -4.1, 3.4, 0, 4.1, 3.5, 0.3, "yYZ"); boxL(R, 0, 0.1, 8.2, 0.2, 0, 3.4); plaque(R, [["Common Room", 1.1], "opens through the partition for house events"], 0, 3.9, 0.36, { font: "sans", px: 36, ink: "#2b2d2f", bg: "#efece4" }, null); });
  // seating: rows alternating long tables and four-tops; a window bar along the east glass; booths by the door
  let row = 0;
  for (let z = zA; z > zB + 1.0; z -= 2.85, row++) {
    if (row % 2 === 0) { const len = Math.min(8.4, (xb - xa) / 2 - 1.0); for (const cx of [xa + len / 2 + 0.3, xb - len / 2 - 0.3]) b.at(cx, 0, z, 0, () => longTable(R, len, h.wood, h.seat)); }
    else for (let x = xa + 1.0; x < xb - 0.9; x += 2.7) b.at(x, 0, z, 0, () => fourTop(R, h.wood, h.seat));
  }
  if (!south && h.east >= 4) b.at(W - 0.55, 0, -D * 0.5, -Math.PI / 2, () => b.at(0, 0, -0.3, 0, () => windowBar(R, Math.min(8, D - 9), h.wood)));
  if (!south && !h.partition) for (const x of [W - 6.8, W - 9.6]) put(R, S, "s", x, () => R.b.at(0, 0, 1.2, 0, () => booth(R, 1.3, h.seat, h.wood)));
  // signature pieces
  if (h.mobile) mobile(R, 2.0, H, -D * 0.5);
  // the lower level (Keeton): the house above stands on a line of square columns down the room
  if (h.lower) for (const z of [-5, -11.3, -17.6]) column(R, xa - 0.9, z, 0.3, H, { mat: "concrete", color: "#dcd8cf" }, 4, true);
  if (h.flags) for (let i = 0; i < 8; i++) { const x = -W + 3.5 + i * 3.3, z = -11 - (i % 2) * 4; flag(R, x, top(x, z), z, i); }
  b.at(W - 1.0, 0, -1.0, 0, () => plant(R, 1.3, h.fac.length));
  // light: pendants over the floor on the house's own fixture
  for (let z = zA + 0.4; z > zB; z -= 4.6) for (const x of [xa + 2, (xa + xb) / 2, xb - 2]) pendant(R, x, top(x, z) - (h.roof === "flat" ? 0 : 0.25), z, h.roof === "flat" ? Math.min(1.8, H - 3.2) : 2.6, h.pend, 2.4, 9, "#ffe2b8", "#2b2622");
  for (const [k, v] of h.facts) R.fact(k, v);
  return R.finish({ pos: [ex, 0, -2.6], ry: south ? 0.5 : -0.7 });
}
/** Stellasynthesis (Bethe): a student-designed mobile of star forms on fine wires, rendered as abstract stars. */
function mobile(R: Room, x: number, y: number, z: number) {
  const b = R.b; b.occ = false;
  const star = (cx: number, cy: number, cz: number, r: number, a: number) => { const pts: [number, number][] = []; for (let k = 0; k < 10; k++) { const t = a + (k * Math.PI) / 5, rr = k % 2 ? r * 0.42 : r; pts.push([Math.cos(t) * rr, Math.sin(t) * rr]); } b.at(cx, cy, cz, a * 2, () => poly(R, R.mat("flatDS"), pts, 0)); };
  b.color("#3a3d40"); b.box(R.flat, x - 0.01, y - 1.0, z - 0.01, x + 0.01, y, z + 0.01, "xXzZ");
  for (let i = 0; i < 3; i++) { const yy = y - 0.8 - i * 0.75, L = 6.4 - i * 1.6; b.color("#3a3d40"); b.box(R.flat, x - L / 2, yy - 0.01, z - 0.01, x + L / 2, yy + 0.01, z + 0.01); for (const s of [-1, 1]) { b.box(R.flat, x + s * L / 2 - 0.006, yy - 0.5, z - 0.006, x + s * L / 2 + 0.006, yy, z + 0.006, "xXzZ"); b.color(["#e8c860", "#f4f2ec", "#d98a3a"][(i + (s > 0 ? 1 : 0)) % 3]); star(x + s * L / 2, yy - 0.8, z, 0.62 - i * 0.1, i * 0.7 + s); star(x + s * L / 4, yy - 0.45, z + 0.3, 0.4, i + s * 2); b.color("#3a3d40"); } }
  b.occ = true;
}
/** A banner hanging from the ceiling: plain two-colour field (no emblems). */
function flag(R: Room, x: number, y: number, z: number, i: number) {
  const b = R.b, cols: [Col, Col][] = [["#b5332e", "#f4f2ec"], ["#2c56a8", "#f4f2ec"], ["#3f7d3a", "#e8c860"], ["#e8a030", "#2b2d2f"], ["#6a3a8a", "#f4f2ec"], ["#1f6a6a", "#f4f2ec"]], [c0, c1] = cols[i % cols.length], w = 0.9, h = 1.6, fd = R.mat("flatDS");
  b.occ = false; b.color("#3a3d40"); b.box(R.flat, x - 0.006, y - 1.4, z - 0.006, x + 0.006, y, z + 0.006, "xXzZ"); b.box(R.flat, x - w / 2 - 0.05, y - 1.42, z - 0.015, x + w / 2 + 0.05, y - 1.38, z + 0.015);
  b.color(c0); b.quad(fd, [x - w / 2, y - 1.4 - h, z], [x + w / 2, y - 1.4 - h, z], [x + w / 2, y - 1.4, z], [x - w / 2, y - 1.4, z]); b.color(c1); b.quad(fd, [x - w / 2, y - 1.4 - h * 0.62, z + 0.004], [x + w / 2, y - 1.4 - h * 0.62, z + 0.004], [x + w / 2, y - 1.4 - h * 0.38, z + 0.004], [x - w / 2, y - 1.4 - h * 0.38, z + 0.004]); b.occ = true;
}

// ───────────────────────── 104West! (Center for Jewish Living) ─────────────────────────
/**
 * 104West! (docs/INTERIORS.md §104West!): Cornell's kosher (and multicultural) all-you-care-to-eat dining room, in a
 * converted c.1900 house beside the Center for Jewish Living. A low house room (new acoustic-tile ceiling and lighting,
 * summer 2025), a serving line in front of the kitchens (separate meat and dairy kitchens behind), a hand-washing
 * station by the door, and the Beit Midrash upstairs.
 */
export function west104(c: Ctx, o: RealOpts): InteriorHandle {
  const R = new Room({ id: `4759:${o.id}`, title: "104West!", crumbs: ["WEST CAMPUS", "104 WEST AVENUE"], quality: c.quality, bg: "#11100e", ambDay: [0.38, 0.37, 0.35], ambNight: [0.06, 0.06, 0.07], tess: 0.75, aoDist: 1.3 });
  const b = R.b, f = R.flat, W = 7.5, D = 11, H = 2.9, S = { x0: -W, z0: -D, x1: W, z1: 0 }, trim = "#f4f1ea";
  const wE: Opening[] = [-2.2, -5.4, -8.6].map((u) => ({ u, w: 1.0, y0: 0.8, y1: 2.45 })), wW: Opening[] = [-5.4, -8.6].map((u) => ({ u, w: 1.0, y0: 0.8, y1: 2.45 }));
  rect(R, { ...S, h: H, wall: { mat: "flat", color: "#efe6d6" }, dado: { h: 0.9, mat: "grain", color: "#e8e0cc" }, floor: { mat: "planks", color: "#9a7448" }, ceil: { mat: "acoustic", color: "#f2f1ec" }, e: wE, w: wW, s: [{ u: -4.5, w: 1.2, y1: 2.3 }, { u: 2.4, w: 1.0, y0: 0.8, y1: 2.45 }, { u: 5.0, w: 1.0, y0: 0.8, y1: 2.45 }] });
  for (const op of [...wE]) put(R, S, "e", op.u, () => win(R, 1.0, 1.65, 0.8, { frame: trim, nx: 1, ny: 2, depth: 0.35, k: 0.8 }));
  for (const op of [...wW]) put(R, S, "w", op.u, () => win(R, 1.0, 1.65, 0.8, { frame: trim, nx: 1, ny: 2, depth: 0.35, k: 0.8 }));
  for (const u of [2.4, 5.0]) put(R, S, "s", u, () => win(R, 1.0, 1.65, 0.8, { frame: trim, nx: 1, ny: 2, depth: 0.35, k: 0.8 }));
  entryDoor(R, S, -4.5, o, 1.2, 2.3, "#6e4a2c", trim, "Exit to West Avenue");
  // the 2025 ceiling: lay-in acoustic tile with flat LED panels
  b.occ = false; for (let z = -1.8; z > -D + 1; z -= 2.4) for (const x of [-4.2, 0, 4.2]) { b.glow([1.9, 1.85, 1.75], [2.2, 2.1, 1.95]); b.box(f, x - 0.58, H - 0.012, z - 0.58, x + 0.58, H - 0.004, z + 0.58, "y"); b.glow(null); R.lamp([x, H - 0.3, z], "#fff3e2", 1.1, 5, { day: 0.4, shadow: false }); } b.occ = true;
  markEatery(R, "dining", true);
  // the serving line in front of the kitchens (north wall): kosher grill, entrées, deli, soup, desserts
  stationRow(R, 0.4, -D, [["Kosher Grill", "grill"], ["Hot Entrées", "hot"], ["Deli", "deli"], ["Soup", "soup"]], { sw: 3.0, gap: 0.12, body: "#7a5a3c", signY: 2.05, tile: "#ece6da" });
  put(R, S, "n", -6.6, () => door(R, 0.9, 2.1, { color: "#b9bcc0", frame: "#8f9499", label: "Kitchen · Staff only" }));
  waiting(R, [-3.6, 2.2], -D + 2.95);
  // hand-washing station by the door: a sink with a two-handled cup
  put(R, S, "w", -1.4, () => { b.color("#e9e6de"); b.box(f, -0.55, 0, 0.0, 0.55, 0.86, 0.5, "xXYZ"); b.color("#b9bcc0"); b.box(f, -0.4, 0.86, 0.06, 0.4, 0.9, 0.44, "Y"); b.box(f, -0.03, 0.9, 0.08, 0.03, 1.2, 0.12, "xXzZ"); b.cyl(f, 0.22, 0.9, 0.3, 0.06, 0.13, 8, { top: true }); plaque(R, [["Hand washing", 1.1]], 0, 1.75, 0.2, { font: "sans", px: 36, ink: "#2b2d2f", bg: "#f4f1ea" }, null); boxL(R, 0, 0.25, 1.1, 0.5, 0, 1.2); });
  put(R, S, "e", -0.9, () => R.b.at(0, 0, 0.32, 0, () => trayStand(R, 1.2)));
  b.at(-1.6, 0, -1.7, 0, () => swipeStand(R, "dining"));
  put(R, S, "s", 0.0, () => plaque(R, [["104West!", 1.3], "Kosher · all-you-care-to-eat"], 0, 2.0, 0.42, { font: "sans", bold: true, px: 44, ink: "#ffffff", bg: "#2f4a6e" }, null));
  // seating: long family tables (Shabbat dinners) and four-tops by the windows
  for (const z of [-4.6, -7.0]) b.at(0.9, 0, z, 0, () => longTable(R, 5.6, "#8a6040", "#2f4a6e"));
  for (const z of [-4.2, -7.4]) b.at(-6.1, 0, z, 0, () => fourTop(R, "#8a6040", "#2f4a6e", 2));
  for (const z of [-3.6, -6.4]) b.at(6.1, 0, z, 0, () => fourTop(R, "#8a6040", "#2f4a6e", 2));
  put(R, S, "e", -9.8, () => plaque(R, [["Beit Midrash", 1.1], "upstairs"], 0, 1.8, 0.3, { px: 36, ink: "#2a2118", bg: "#e8dfcc", border: "#2a2118" }));
  R.fact("104West!", "Cornell's kosher and multicultural all-you-care-to-eat dining room, next to the Center for Jewish Living — Star-K certified, with separate meat and dairy kitchens and a pareve bakery behind the line. Its ceiling and lighting were renewed in summer 2025; the Beit Midrash is upstairs.");
  return R.finish({ pos: [-4.5, 0, -1.8], ry: -0.4 });
}
void column; void sofa; void lowTable; void chair; void rug; void segL;
