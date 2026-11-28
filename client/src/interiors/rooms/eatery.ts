/**
 * Eateries: all-you-care-to-eat dining halls, food courts, cafés, ice-cream bars and markets. A room is an eatery when
 * its spec (kind, name, furniture, features) or its generic use says so (`eateryOf`); its programme then builds the
 * real thing instead of rows of tables: a servery line of stations (sneeze guards, hot wells, pizza oven, grill, wok,
 * deli case, dessert case, soup kettles) along the back with staff behind it and diners in line, a salad-bar island,
 * a drinks island, a tray-and-cutlery stand, a dish-return window, a swipe stand at the door, and mixed seating —
 * long tables, four-tops, booths along a wall, high-tops by the windows — with plates on the tables (kit/life.ts).
 * Cafés get an espresso bar (kit/furniture.ts cafeCounter) with a queue, a window bar with stools, café tables and a
 * couple of armchairs; markets get shelving aisles, glass-door coolers, a grab-and-go case and a checkout.
 * Per-place touches (real station names, a café's name, Dairy Bar's dipping cabinet) come from PLACES, keyed by facility.
 * Never logos or real people: names on signs are the places' own, figures are the generic instanced students/staff.
 */
import { Matrix4 as THREE_M } from "three";
import type { Room } from "../kit/room";
import { table, chair, sofa, boxL, counter, type Col } from "../kit/parts";
import { stool, lowTable, plant, circL, cafeCounter, cafeTable } from "../kit/furniture";
import { markEatery, stand } from "../kit/life";
import type { Fx } from "./furnish";
import type { SpecRoom } from "./specdata";

export type EatKind = "dining" | "foodcourt" | "cafe" | "icecream" | "market" | "seating";
export type StationKind = "hot" | "grill" | "pizza" | "wok" | "deli" | "salad" | "dessert" | "soup" | "pasta" | "drinks" | "bakery";

/** Real names / stations of campus eateries (Cornell Dining; data/interiors specs), by facility (+ room name test). */
interface Place { re?: RegExp; kind?: EatKind; name: string; menu?: string[]; stations?: [string, StationKind][]; warm?: boolean }
const ST = {
  grill: ["Grill", "grill"], chef: ["Chef's Table", "hot"], hot: ["Hot Entrées", "hot"], pizza: ["Pizza", "pizza"], wok: ["Wok", "wok"], deli: ["Deli", "deli"],
  salad: ["Salad Bar", "salad"], dessert: ["Desserts", "dessert"], soup: ["Soup", "soup"], pasta: ["Pasta", "pasta"], asian: ["Asian", "wok"], bakery: ["Bakery", "bakery"],
} as Record<string, [string, StationKind]>;
const PLACES: Record<string, Place[]> = {
  "2020": [{ re: /okenshields/, kind: "dining", name: "Okenshields", stations: [ST.grill, ST.chef, ST.pizza, ST.deli, ST.soup, ST.dessert], warm: true }],
  "3204": [{ re: /north star/, kind: "dining", name: "North Star", stations: [ST.grill, ST.pizza, ["Mongolian Grill", "wok"], ST.chef, ST.pasta, ST.deli, ST.dessert] }],
  "3031": [{ re: /dining/, kind: "dining", name: "Cook House Dining", stations: [ST.hot, ST.grill, ST.pizza, ST.deli, ST.dessert] }],
  "3032": [{ re: /dining/, kind: "dining", name: "Becker House Dining", stations: [ST.chef, ST.grill, ST.wok, ST.deli, ST.dessert] }],
  "3033": [{ re: /dining/, kind: "dining", name: "Jansen's Dining Room", stations: [ST.hot, ST.pizza, ST.grill, ST.deli, ST.soup] }],
  "3034": [{ re: /dining/, kind: "dining", name: "Keeton House Dining", stations: [ST.hot, ST.grill, ST.pasta, ST.deli, ST.dessert] }],
  "3035": [{ re: /dining/, kind: "dining", name: "Rose House Dining", stations: [ST.hot, ST.asian, ST.grill, ST.deli, ST.soup] }],
  "1080S": [{ re: /trillium/, kind: "foodcourt", name: "Trillium", stations: [ST.grill, ["Pasta & Pizza", "pizza"], ["Asian", "wok"], ST.deli, ST.bakery] }],
  "4759": [{ kind: "dining", name: "104West!", stations: [["Kosher Grill", "grill"], ST.hot, ST.deli, ST.soup, ST.dessert] }],
  "3212": [{ re: /former/, kind: "seating", name: "Marketplace" }, { re: /bear necessities/, kind: "market", name: "Bear Necessities" }],
  "3036": [{ re: /jansen/, kind: "market", name: "Jansen's Market" }],
  "1063A": [{ re: /dairy bar/, kind: "icecream", name: "Cornell Dairy Bar", menu: ["Ice cream  ·  Milkshakes  ·  Sundaes", "Sandwiches  ·  Soup  ·  Coffee"] }],
  "2040": [{ kind: "cafe", name: "Big Red Barn", menu: ["Coffee  ·  Espresso  ·  Tea", "Sandwiches  ·  Soup  ·  Beer & wine"] }],
  "2088": [{ re: /caf/, kind: "cafe", name: "Café Jennie", menu: ["Espresso  ·  Drip coffee  ·  Tea", "Pastries  ·  Bagels  ·  Salads"] }],
  "1027": [{ re: /manndible/, kind: "cafe", name: "Manndible Café", menu: ["Coffee  ·  Espresso  ·  Tea", "Soup  ·  Sandwiches  ·  Pastries"] }],
  "3224": [{ re: /novick/, kind: "cafe", name: "Novick's Café", menu: ["Coffee  ·  Smoothies  ·  Tea", "Grab-and-go  ·  Snacks"] }],
  "2047": [{ re: /caf/, kind: "cafe", name: "Libe Café", menu: ["Coffee  ·  Espresso  ·  Tea", "Pastries  ·  Bagels  ·  Sandwiches"] }],
  "2076": [{ kind: "cafe", name: "Goldie's Café", menu: ["Coffee  ·  Espresso  ·  Tea", "Bagels  ·  Salads  ·  Sandwiches"] }],
  "3002": [{ re: /atrium/, kind: "cafe", name: "Atrium Café", menu: ["Coffee  ·  Espresso  ·  Tea", "Soup  ·  Salads  ·  Sandwiches"] }],
  "2013A": [{ re: /zeus/, kind: "cafe", name: "Temple of Zeus", menu: ["Soup  ·  Sandwiches  ·  Pastries", "Espresso  ·  Coffee  ·  Tea"] }],
  "2000": [{ re: /mattin/, kind: "cafe", name: "Mattin's Café", menu: ["Coffee  ·  Espresso  ·  Tea", "Pizza  ·  Sandwiches  ·  Salads"] }],
  "1015A": [{ kind: "cafe", name: "Martha's Café", menu: ["Coffee  ·  Espresso  ·  Tea", "Soup  ·  Salads  ·  Sandwiches"] }],
  "2028": [{ kind: "cafe", name: "Green Dragon", menu: ["Coffee  ·  Espresso  ·  Tea", "Bagels  ·  Pastries  ·  Snacks"] }],
};
export function placeOf(fac: string, name = ""): Place | undefined { const n = name.toLowerCase(); return (PLACES[fac] ?? []).find((p) => !p.re || p.re.test(n)); }
/** The café / eatery name a building's generic café counter should carry (e.g. "Martha's Café" in MVR). */
export function cafeName(fac: string): string | undefined { const p = (PLACES[fac] ?? []).find((q) => q.kind === "cafe" || q.kind === "icecream"); return p?.name; }

/** What kind of food place a spec room is (or null). */
export function eateryOf(fac: string, r: SpecRoom): EatKind | null {
  const nm = `${r.name} ${r.kind}`.toLowerCase(), f = [...(r.furn ?? []), ...(r.feat ?? [])].join(" ").toLowerCase();
  const pl = placeOf(fac, r.name); if (pl?.kind && (!pl.re || pl.re.test(nm))) return pl.kind;
  if (/former|tatkon/.test(nm) && /din|eatery|market/.test(nm)) return "seating";
  if (/kitchen|lab|plant|winery|sensory|lounge and kitchen|mini-kitchen/.test(nm) && !/café|cafe/.test(nm)) return null;
  if (/market|convenience|grocer/.test(nm) || /convenience(-store)? shelving|grab-and-go fridge|coolers/.test(f) && /store|shop/.test(nm)) return "market";
  if (/dairy bar|ice cream|creamery/.test(nm)) return "icecream";
  if (/food court/.test(nm + f)) return "foodcourt";
  if (/café|cafe|coffee|espresso|bagel|bakery/.test(nm)) return "cafe";
  if (/dining|cafeteria|servery|eatery|mess hall|refectory/.test(nm)) return /former/.test(nm) ? "seating" : "dining";
  if (/café counter|cafe counter|coffee counter|espresso/.test(f) && !/reading|library|stack|study/.test(nm)) return "cafe";
  return null;
}
/** Station list from a spec's own words ("stations: hot entrees, Asian, grill, deli, salad bar"), else defaults. */
function stationsFrom(text: string, n: number, seed: number): [string, StationKind][] {
  const out: [string, StationKind][] = [], add = (s: [string, StationKind]) => { if (!out.some((o) => o[0] === s[0])) out.push(s); };
  if (/hot entr/.test(text)) add(ST.hot); if (/asian|wok|stir/.test(text)) add(ST.asian); if (/grill|burger/.test(text)) add(ST.grill); if (/pizza|hearth|oven/.test(text)) add(ST.pizza);
  if (/deli|sandwich/.test(text)) add(ST.deli); if (/pasta/.test(text)) add(ST.pasta); if (/soup/.test(text)) add(ST.soup); if (/dessert|bakery|pastr/.test(text)) add(ST.dessert);
  const def = [ST.hot, ST.grill, ST.pizza, ST.deli, ST.wok, ST.dessert, ST.soup, ST.pasta];
  for (let i = 0; out.length < n && i < def.length; i++) add(def[(i + seed) % def.length]);
  return out.slice(0, n);
}

// ───────────────────────── pieces (local frame: customers on +z) ─────────────────────────
const STEEL: Col = "#b9bcc0", STEEL2: Col = "#8f9499", DARK: Col = "#2b2d2f", GLASS: Col = "#d8e6ea";
const FOODS: Col[] = ["#c8782a", "#6a9a3a", "#d9c070", "#a8402a", "#e6dcc0", "#7a4a2a", "#c9a23a", "#5a8a4a", "#d96a3a", "#b5332e"];
function sneeze(R: Room, w: number, z: number) {
  const b = R.b, f = R.flat; b.occ = false;
  b.color(GLASS); b.quad(R.mat("glass"), [-w / 2 + 0.05, 1.02, z], [w / 2 - 0.05, 1.02, z], [w / 2 - 0.05, 1.48, z - 0.22], [-w / 2 + 0.05, 1.48, z - 0.22], undefined, 99);
  b.color(STEEL2); b.box(f, -w / 2 + 0.05, 1.47, z - 0.26, w / 2 - 0.05, 1.5, z - 0.16);
  for (const s of [-1, 1]) b.box(f, s * (w / 2 - 0.06) - 0.015, 0.95, z - 0.22, s * (w / 2 - 0.06) + 0.015, 1.5, z - 0.19, "xXzZ");
  b.glow([1.5, 1.4, 1.2], [1.8, 1.6, 1.3]); b.box(f, -w / 2 + 0.1, 1.465, z - 0.24, w / 2 - 0.1, 1.47, z - 0.18, "y"); b.glow(null); // heat-lamp strip
  b.occ = true;
}
/** Hot wells: a row of steam-table pans of food, set into a counter top at height y. */
function wells(R: Room, w: number, y: number, z0: number, z1: number, seed: number, cols = FOODS) {
  const b = R.b, f = R.flat, n = Math.max(2, Math.floor(w / 0.55)); let s = seed * 7;
  for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * (w / n), hw = (w / n) / 2 - 0.04; b.color("#d6d8da"); b.box(f, x - hw, y, z0, x + hw, y + 0.015, z1, "Y"); b.color(cols[(s++ * 3 + i) % cols.length]); b.box(f, x - hw + 0.03, y + 0.015, z0 + 0.03, x + hw - 0.03, y + 0.04, z1 - 0.03, "Y");
    b.color(STEEL); b.box(f, x - 0.01, y + 0.04, (z0 + z1) / 2 - 0.12, x + 0.01, y + 0.06, (z0 + z1) / 2 + 0.06); }
}
/** Hanging station sign (name) + a small menu card under it. */
function sign(R: Room, name: string, sub: string | null, y: number, z: number, bg = "#2c2a27") {
  const b = R.b, f = R.flat, lb = R.label(sub ? [[name, 1.25], [sub, 0.55]] : name, { font: "sans", bold: true, px: 42, ink: "#f4efe2", bg, pad: 14 });
  const h = sub ? 0.5 : 0.34, w = Math.min(2.4, h * lb.aspect);
  b.occ = false; b.color("#2b2622"); for (const sx of [-w * 0.35, w * 0.35]) b.box(f, sx - 0.01, y + h / 2, z - 0.01, sx + 0.01, y + h / 2 + 0.9, z + 0.01, "xXzZ"); b.occ = true;
  R.sign(lb, 0, y, z + 0.02, h);
}
const SUB: Record<StationKind, string> = { hot: "Entrées · sides · vegetables", grill: "Burgers · chicken · fries", pizza: "Pizza · calzones · flatbread", wok: "Stir-fry to order", deli: "Sandwiches · wraps · paninis", salad: "Greens · toppings · dressings", dessert: "Cakes · cookies · soft serve", soup: "Soups · chili · bread", pasta: "Pasta · sauces · garlic bread", drinks: "Water · juice · milk · coffee", bakery: "Breads · muffins · cookies" };

/**
 * Servery station, 2.6 m deep: back counter + equipment against the wall (z −1.3…−0.7), the cook's aisle with a cook
 * in it, the front counter with sneeze guard and hot wells (z 0.05…0.85), and a tray rail (to z 1.1). One solid.
 */
export function servery(R: Room, w: number, name: string, kind: StationKind, o: { seed?: number; body?: Col; tile?: Col; signY?: number; staff?: boolean } = {}) {
  const b = R.b, f = R.flat, sd = o.seed ?? 1, body = o.body ?? "#6b5440";
  // back wall: tiled splash; back counter
  b.color(o.tile ?? "#e9e6de"); b.box(R.mat("tile"), -w / 2, 0.9, -1.3, w / 2, 2.2, -1.27, "Z");
  b.color(STEEL); b.box(f, -w / 2, 0, -1.27, w / 2, 0.9, -0.7, "xXYZ");
  // equipment on the back counter
  b.at(0, 0.9, -1.0, 0, () => equip(R, kind, w, sd));
  // front counter
  b.color(body); b.box(R.mat("grain"), -w / 2, 0, 0.05, w / 2, 0.9, 0.85, "xXzZ");
  b.color("#c9c5bb"); b.box(f, -w / 2 - 0.03, 0.9, 0.02, w / 2 + 0.03, 0.95, 0.88);
  if (kind === "deli" || kind === "dessert" || kind === "bakery") { // refrigerated glass case
    b.occ = false; b.color(GLASS); b.box(R.mat("glass"), -w / 2 + 0.1, 0.95, 0.15, w / 2 - 0.1, 1.38, 0.8, "xXYzZ"); b.occ = true;
    b.glow([1.4, 1.35, 1.25], [1.7, 1.6, 1.4]); b.box(f, -w / 2 + 0.12, 1.36, 0.2, w / 2 - 0.12, 1.37, 0.75, "y"); b.glow(null);
    const cols: Col[] = kind === "deli" ? ["#c87a6a", "#e6c890", "#d9a080", "#efe3c0", "#9a5a3a"] : ["#7a3a2a", "#efe3c0", "#d98aa0", "#c8823a", "#f4f2ec"];
    for (let i = 0; i < Math.floor(w / 0.3); i++) { const x = -w / 2 + 0.25 + i * 0.3; b.color(cols[(i + sd) % cols.length]); if (kind === "deli") b.box(f, x - 0.1, 0.96, 0.3, x + 0.1, 1.04, 0.6, "xXYzZ"); else b.cyl(f, x, 0.96, 0.45, 0.1, 0.09, 10, { top: true }); }
  } else if (kind === "salad") wells(R, w - 0.2, 0.95, 0.15, 0.75, sd, ["#5a8a3a", "#6a9a3a", "#b5332e", "#e6dcc0", "#d9c070", "#7aa04a", "#c8452a", "#efe3c0"]);
  else if (kind === "soup") { for (let i = 0; i < 3; i++) { const x = -w / 2 + (i + 0.5) * (w / 3); b.color("#3a3d40"); b.cyl(f, x, 0.95, 0.45, 0.17, 0.3, 12, { top: true }); b.color(["#b5332e", "#d9c070", "#7a4a2a"][(i + sd) % 3]); b.cyl(f, x, 1.24, 0.45, 0.15, 0.012, 12); b.color(STEEL); b.box(f, x + 0.12, 1.25, 0.43, x + 0.14, 1.42, 0.45); } }
  else if (kind === "pizza") { for (let i = 0; i < Math.floor(w / 0.6); i++) { const x = -w / 2 + 0.35 + i * 0.6; b.color(STEEL2); b.cyl(f, x, 0.95, 0.45, 0.24, 0.012, 14); b.color("#e0b060"); b.cyl(f, x, 0.962, 0.45, 0.22, 0.012, 14); b.color(i % 2 ? "#b5332e" : "#e8c860"); b.cyl(f, x, 0.974, 0.45, 0.19, 0.006, 14); if (i % 2) { b.color("#7a2a1a"); for (let k = 0; k < 5; k++) b.cyl(f, x + Math.cos(k * 1.3) * 0.11, 0.98, 0.45 + Math.sin(k * 1.3) * 0.11, 0.025, 0.004, 6); } } }
  else if (kind !== "drinks") wells(R, w - 0.2, 0.95, 0.15, 0.75, sd);
  if (kind !== "drinks" && kind !== "deli" && kind !== "dessert" && kind !== "bakery") sneeze(R, w, 0.82);
  // tray rail
  b.color(STEEL); b.box(f, -w / 2, 0.84, 0.88, w / 2, 0.87, 1.12, "yYZ"); for (const z of [0.95, 1.05]) b.box(f, -w / 2, 0.87, z - 0.008, w / 2, 0.88, z + 0.008, "Y");
  if (o.signY !== undefined) sign(R, name, SUB[kind], o.signY, -0.4);
  boxL(R, 0, -0.1, w + 0.06, 2.42, 0, 1.5);
  if (o.staff !== false) stand(R, (sd % 2 ? -1 : 1) * Math.min(0.6, w * 0.2), -0.32, "staff", "dining", kind === "hot" || kind === "grill" || kind === "wok" ? "#f4f2ec" : "#2f4a3a");
}
function equip(R: Room, kind: StationKind, w: number, sd: number) {
  const b = R.b, f = R.flat;
  if (kind === "pizza") { // brick deck oven, mouth glowing
    b.color("#9a4a32"); b.box(R.mat("brick"), -0.8, 0, -0.28, 0.8, 0.85, 0.28, "xXYZ"); b.at(0, 0.85, 0, 0, () => b.lathe(R.mat("brick"), [[0.8, 0], [0.62, 0.32], [0.25, 0.5], [0.02, 0.55]], 12, false));
    b.color("#1a1412"); b.box(f, -0.35, 0.18, 0.281, 0.35, 0.55, 0.29, "Z"); b.glow([2.4, 1.0, 0.3], [2.8, 1.1, 0.35]); b.box(f, -0.3, 0.2, 0.292, 0.3, 0.32, 0.295, "Z"); b.glow(null);
    R.lamp([0, 0.4, 0.6], "#ff9a50", 0.6, 3, { shadow: false });
  } else if (kind === "grill" || kind === "wok") { // flat-top / burners under a hood
    b.color(DARK); b.box(f, -w / 2 + 0.2, 0, -0.25, w / 2 - 0.2, 0.06, 0.25, "xXYzZ");
    if (kind === "wok") for (let i = 0; i < Math.max(2, Math.floor((w - 0.4) / 0.7)); i++) { const x = -w / 2 + 0.55 + i * 0.7; b.glow([2.2, 0.9, 0.2], [2.6, 1.0, 0.25]); b.cbox(f, x, 0.061, 0, 0.2, 0.01, 0.2, "Y"); b.glow(null); b.color("#1c1f22"); b.at(x, 0.08, 0, 0, () => b.lathe(f, [[0.02, 0.0], [0.17, 0.05], [0.25, 0.14]], 10, true)); }
    else { b.color("#3a3d40"); b.box(f, -w / 2 + 0.3, 0.06, -0.2, w / 2 - 0.3, 0.08, 0.2, "Y"); b.color("#6a3a22"); for (let i = 0; i < 6; i++) b.cyl(f, -w / 2 + 0.5 + i * ((w - 1) / 5), 0.08, (i % 2 ? 0.08 : -0.06), 0.06, 0.02, 8); }
    b.occ = false; b.color(STEEL); b.box(f, -w / 2, 1.2, -0.32, w / 2, 1.6, 0.55, "xXyzZ"); b.occ = true; // hood
    b.glow([1.6, 1.4, 1.1], [1.9, 1.6, 1.2]); b.box(f, -w / 2 + 0.2, 1.19, 0.0, w / 2 - 0.2, 1.2, 0.3, "y"); b.glow(null);
  } else if (kind === "pasta" || kind === "soup" || kind === "hot") { // pots on a range + a combi oven
    b.color(DARK); b.box(f, -w / 2 + 0.2, 0, -0.25, 0.2, 0.06, 0.25, "xXYzZ");
    for (const x of [-w / 2 + 0.5, -0.2]) { b.color(STEEL2); b.cyl(f, x, 0.06, 0, 0.18, 0.3, 12, { top: true }); }
    b.color(STEEL); b.box(f, 0.4, 0, -0.28, Math.min(w / 2 - 0.1, 1.3), 0.75, 0.28, "xXYZ"); b.color("#1a1c1e"); b.box(f, 0.5, 0.12, 0.281, Math.min(w / 2 - 0.2, 1.2), 0.6, 0.29, "Z");
  } else if (kind === "deli" || kind === "bakery") { // bread racks, slicer
    b.color("#7a5a3c"); b.box(R.mat("grain"), -w / 2 + 0.2, 0, -0.28, 0, 1.1, 0.0, "xXYZ"); b.color("#c8823a"); for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) b.cyl(f, -w / 2 + 0.35 + i * 0.12, 0.1 + j * 0.35, -0.1, 0.05, 0.25, 7);
    b.color(STEEL); b.box(f, 0.3, 0, -0.2, 0.75, 0.3, 0.2, "xXYzZ"); b.at(0.55, 0.32, 0, Math.PI / 2, () => b.cyl(f, 0, 0, 0, 0.14, 0.02, 12));
  } else if (kind === "dessert") { // soft-serve machine
    b.color(STEEL); b.box(f, -0.4, 0, -0.28, 0.4, 0.9, 0.28, "xXYZ"); b.color("#efece4"); for (const x of [-0.2, 0.2]) b.cyl(f, x, 0.45, 0.3, 0.03, 0.1, 6);
    b.color("#f4f2ec"); b.at(0.9, 0, 0, 0, () => { for (let i = 0; i < 4; i++) b.cyl(f, i * 0.12 - 0.18, 0, 0, 0.04, 0.25, 6); });
  } else if (kind === "salad") { b.color("#5a8a3a"); for (let i = 0; i < 4; i++) b.cyl(f, -w / 2 + 0.5 + i * 0.5, 0, 0, 0.16, 0.14, 10, { top: true }); }
  void sd;
}
/** Salad bar island, served from both long sides: base, wells of greens and toppings, glass roof on posts. */
export function saladIsland(R: Room, len: number, seed = 1) {
  const b = R.b, f = R.flat;
  b.color("#6b5440"); b.box(R.mat("grain"), -len / 2, 0, -0.5, len / 2, 0.85, 0.5, "xXzZ"); b.color("#c9c5bb"); b.box(f, -len / 2 - 0.03, 0.85, -0.53, len / 2 + 0.03, 0.9, 0.53);
  wells(R, len - 0.2, 0.9, -0.45, 0.45, seed, ["#5a8a3a", "#6a9a3a", "#b5332e", "#e6dcc0", "#d9c070", "#7aa04a", "#c8452a", "#efe3c0", "#3a5a2a"]);
  b.occ = false; b.color(GLASS); b.box(R.mat("glass"), -len / 2 + 0.05, 1.42, -0.42, len / 2 - 0.05, 1.44, 0.42, "yY"); b.color(STEEL2);
  for (const x of [-len / 2 + 0.1, 0, len / 2 - 0.1]) b.box(f, x - 0.02, 0.9, -0.02, x + 0.02, 1.44, 0.02, "xXzZ");
  for (const s of [-1, 1]) b.box(f, -len / 2, 0.82, s * 0.6 - 0.12, len / 2, 0.85, s * 0.6 + 0.12, "yY"); b.occ = true;
  b.color("#f4f2ec"); for (let i = 0; i < 5; i++) b.cyl(f, len / 2 - 0.2, 0.9 + i * 0.015, 0, 0.12, 0.012, 12); // stack of plates
  const lb = R.label([["SALAD BAR", 1.2], ["greens · toppings · dressings", 0.55]], { font: "sans", bold: true, px: 42, ink: "#f4efe2", bg: "#3d5a3a", pad: 12 });
  R.sign(lb, 0, 1.75, 0, 0.36); R.b.at(0, 0, 0, Math.PI, () => R.sign(lb, 0, 1.75, 0, 0.36));
  boxL(R, 0, 0, len + 0.06, 1.46, 0, 1.45);
}
/** Drinks island: fountain/juice/milk dispensers with lit panels, glasses, cups, coffee urns. */
export function drinkIsland(R: Room, w: number, seed = 1) {
  const b = R.b, f = R.flat;
  b.color("#3a3d40"); b.box(f, -w / 2, 0, -0.45, w / 2, 0.9, 0.45, "xXzZ"); b.color("#c9c5bb"); b.box(f, -w / 2 - 0.03, 0.9, -0.48, w / 2 + 0.03, 0.94, 0.48);
  const panel: [number, number, number][] = [[2.0, 0.5, 0.3], [0.4, 0.9, 2.0], [2.0, 1.6, 0.4], [1.9, 1.9, 1.9], [0.6, 1.6, 0.6]];
  for (const s of [-1, 1]) for (let i = 0; i < Math.floor(w / 0.75); i++) { const x = -w / 2 + 0.4 + i * 0.75;
    b.color(STEEL); b.box(f, x - 0.3, 0.94, s * 0.06, x + 0.3, 1.62, s * 0.42, "xXYzZ"); b.color("#2b2d2f"); b.box(f, x - 0.26, 0.97, s * 0.4, x + 0.26, 1.05, s * 0.43, "xXYzZ");
    b.glow(panel[(i + seed + (s > 0 ? 0 : 2)) % panel.length]); b.box(f, x - 0.26, 1.25, s * 0.42, x + 0.26, 1.56, s * 0.425, s > 0 ? "Z" : "z"); b.glow(null);
    b.color("#dfe6e8"); for (let k = 0; k < 3; k++) b.cyl(f, x - 0.16 + k * 0.16, 1.05, s * 0.3, 0.035, 0.12, 7, { top: true }); }
  b.color("#3a2416"); for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) b.cyl(f, x, 0.94, 0, 0.14, 0.5, 10, { top: true });
  const lb = R.label([["BEVERAGES", 1.2], ["juice · milk · soda · coffee · tea", 0.55]], { font: "sans", bold: true, px: 42, ink: "#f4efe2", bg: "#2c2a27", pad: 12 });
  R.sign(lb, 0, 2.0, 0, 0.36); R.b.at(0, 0, 0, Math.PI, () => R.sign(lb, 0, 2.0, 0, 0.36));
  boxL(R, 0, 0, w + 0.06, 0.96, 0, 1.62);
}
/** Tray & cutlery stand: stacks of trays, cutlery bins, napkins (against a wall, facing +z). */
export function trayStand(R: Room, w = 1.4) {
  const b = R.b, f = R.flat;
  b.color("#6b5440"); b.box(R.mat("grain"), -w / 2, 0, -0.3, w / 2, 0.85, 0.3, "xXYzZ"); b.color("#c9c5bb"); b.box(f, -w / 2, 0.85, -0.32, w / 2, 0.88, 0.32);
  for (let i = 0; i < 12; i++) { b.color(i % 2 ? "#7a2a24" : "#6a2420"); b.box(f, -w / 2 + 0.05, 0.88 + i * 0.016, -0.2, -w / 2 + 0.5, 0.895 + i * 0.016, 0.2); }
  for (let i = 0; i < 3; i++) { const x = 0.0 + i * 0.16; b.color(STEEL); b.cyl(f, x, 0.88, 0.05, 0.06, 0.14, 8, { top: false }); b.color("#d9dcdc"); for (let k = 0; k < 4; k++) b.box(f, x - 0.03 + k * 0.02, 0.9, 0.04, x - 0.024 + k * 0.02, 1.1, 0.06); }
  b.color("#f4f2ec"); b.box(f, w / 2 - 0.3, 0.88, -0.1, w / 2 - 0.08, 1.0, 0.1, "xXYzZ");
  const lb = R.label("TRAYS · CUTLERY", { font: "sans", bold: true, px: 38, ink: "#f4efe2", bg: "#2c2a27", pad: 10 }); R.sign(lb, 0, 1.55, -0.28, 0.2);
  boxL(R, 0, 0, w, 0.64, 0, 1.1);
}
/** Dish-return window on a wall (local wall frame, facing +z): stainless surround, dark opening, belt with trays. */
export function dishReturn(R: Room, w = 2.6) {
  const b = R.b, f = R.flat;
  b.color(STEEL); b.box(f, -w / 2 - 0.15, 0, 0, w / 2 + 0.15, 0.85, 0.55, "xXYZ"); b.box(f, -w / 2 - 0.15, 0.85, 0, -w / 2, 1.85, 0.12, "xXYZ"); b.box(f, w / 2, 0.85, 0, w / 2 + 0.15, 1.85, 0.12, "xXYZ"); b.box(f, -w / 2 - 0.15, 1.85, 0, w / 2 + 0.15, 2.05, 0.12, "xXyYZ");
  b.color("#121314"); b.box(f, -w / 2, 0.85, 0.005, w / 2, 1.85, 0.01, "Z");
  b.color("#3a3d40"); b.box(f, -w / 2, 0.85, 0.05, w / 2, 0.9, 0.5, "Y");
  for (let i = 0; i < 4; i++) { const x = -w / 2 + 0.35 + i * (w - 0.5) / 4; b.color(i % 2 ? "#7a2a24" : "#3a3d40"); b.box(f, x - 0.2, 0.9, 0.12, x + 0.2, 0.915, 0.42); b.color("#f4f2ec"); b.cyl(f, x, 0.915, 0.27, 0.11, 0.015, 10); }
  const lb = R.label([["DISH RETURN", 1.2], ["trays · plates · cutlery — thank you!", 0.5]], { font: "sans", bold: true, px: 40, ink: "#f4efe2", bg: "#2c2a27", pad: 10 }); R.sign(lb, 0, 2.3, 0.02, 0.3);
  boxL(R, 0, 0.28, w + 0.3, 0.56, 0, 1.0);
}
/** Swipe / cashier stand at the entry (customers on +z), a cashier behind it. */
export function swipeStand(R: Room, kind: "dining" | "cafe" | "market" = "dining") {
  const b = R.b, f = R.flat;
  b.color("#6b5440"); b.box(R.mat("grain"), -0.45, 0, -0.25, 0.45, 1.0, 0.25, "xXYzZ"); b.color("#c9c5bb"); b.box(f, -0.48, 1.0, -0.28, 0.48, 1.04, 0.28);
  b.color(DARK); b.box(f, -0.05, 1.04, -0.12, 0.08, 1.14, 0.0, "xXYzZ"); b.glow([0.3, 1.4, 0.5]); b.box(f, -0.03, 1.1, 0.001, 0.06, 1.12, 0.005, "Z"); b.glow(null);
  b.color(DARK); b.at(0.25, 1.04, -0.05, 0, () => { b.box(f, -0.02, 0, -0.02, 0.02, 0.18, 0.02, "xXzZ"); b.push(new THREE_M().makeRotationX(-0.5)); b.box(f, -0.15, 0.15, -0.02, 0.15, 0.35, 0.0, "xXYzZ"); b.glow([0.5, 0.7, 1.0]); b.box(f, -0.13, 0.17, 0.001, 0.13, 0.33, 0.004, "Z"); b.glow(null); b.pop(); });
  boxL(R, 0, 0, 0.96, 0.56, 0, 1.1);
  stand(R, 0, -0.62, "staff", kind, "#2f4a3a");
}
/** Booth: two high-backed upholstered benches facing across a table (long axis z; diners face ±z). */
export function booth(R: Room, w: number, seat: Col, wood: Col) {
  const b = R.b, f = R.flat;
  for (const s of [-1, 1]) b.at(0, 0, s * 0.85, s > 0 ? Math.PI : 0, () => { // bench facing +z (toward the table)
    b.color(seat); b.box(f, -w / 2, 0.12, -0.25, w / 2, 0.46, 0.25, "xXYzZ"); b.box(f, -w / 2, 0.46, -0.3, w / 2, 1.25, -0.12, "xXYzZ"); b.color(wood); b.box(R.mat("grain"), -w / 2, 0, -0.32, w / 2, 0.12, 0.25, "xXzZ"); b.box(R.mat("grain"), -w / 2, 1.25, -0.32, w / 2, 1.3, -0.1, "xXYzZ");
    for (let i = 0, n = Math.max(1, Math.floor(w / 0.6)); i < n; i++) R.seat(-w / 2 + ((i + 0.5) * w) / n, 0.46, 0.02, "bench");
  });
  table(R, w, 0.75, 0.75, wood);
  boxL(R, 0, 0, w, 2.3, 0, 1.3);
}
/** High-top for 2–4 on stools (bar height). */
export function highTop(R: Room, n: number, top: Col, seat: Col) {
  const b = R.b, f = R.flat;
  b.color(DARK); b.cyl(f, 0, 0, 0, 0.045, 1.04, 6, { top: false }); b.cyl(f, 0, 0, 0, 0.26, 0.03, 10); b.color(top); b.box(f, -0.42, 1.04, -0.42, 0.42, 1.08, 0.42, "xXYzZ"); R.surface(-0.38, -0.38, 0.38, 0.38, 1.08);
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + (n === 2 ? Math.PI / 2 : Math.PI / 4); b.at(Math.sin(a) * 0.62, 0, Math.cos(a) * 0.62, a + Math.PI, () => { stool(R, 0.76, DARK, seat); R.seat(0, 0.76, 0, "chair"); }); }
  circL(R, 0, 0, 0.88, 0, 1.1);
}
/** Square four-top (or two-top) with chairs, one solid set. */
export function fourTop(R: Room, wood: Col, seat: Col, n = 4) {
  table(R, 0.9, 0.9, 0.75, wood);
  for (let k = 0; k < n; k++) { const a = n === 2 ? k * Math.PI : k * Math.PI / 2; R.b.at(Math.sin(a) * 0.68, 0, Math.cos(a) * 0.68, a + Math.PI, () => chair(R, wood, seat)); }
  boxL(R, 0, 0, n === 2 ? 0.95 : 1.75, 1.75, 0, 0.8);
}
/** Long communal table along x with chairs both sides. */
export function longTable(R: Room, len: number, wood: Col, seat: Col, seat2?: Col) {
  table(R, len, 0.95, 0.75, wood); const n = Math.max(1, Math.floor(len / 0.62));
  for (let i = 0; i < n; i++) { const x = -len / 2 + (i + 0.5) * (len / n); R.b.at(x, 0, -0.72, 0, () => chair(R, wood, seat)); R.b.at(x, 0, 0.72, Math.PI, () => chair(R, wood, seat2 ?? seat)); }
  boxL(R, 0, 0, len, 1.9, 0, 0.85);
}
/** Window counter with stools (against a wall, sitters face the wall: −z). */
export function windowBar(R: Room, len: number, wood: Col) {
  const b = R.b, f = R.flat;
  b.color(wood); b.box(R.mat("grain"), -len / 2, 1.02, -0.25, len / 2, 1.07, 0.2, "xXYzZ"); b.color(DARK); for (const x of [-len / 2 + 0.1, len / 2 - 0.1]) b.box(f, x - 0.03, 0, -0.2, x + 0.03, 1.02, -0.14, "xXzZ");
  R.surface(-len / 2 + 0.1, -0.22, len / 2 - 0.1, 0.18, 1.07);
  const n = Math.max(1, Math.floor(len / 0.65));
  for (let i = 0; i < n; i++) { const x = -len / 2 + (i + 0.5) * (len / n); b.at(x, 0, 0.5, 0, () => { stool(R, 0.76, DARK, "#7a2a24"); R.seat(0, 0.76, 0, "chair", -1); }); }
  boxL(R, 0, 0.15, len, 0.9, 0, 1.07);
}
/** Glass-door cooler along a wall (facing +z): lit shelves of bottles / cartons. */
export function cooler(R: Room, w: number, seed = 1, milk = false) {
  const b = R.b, f = R.flat, n = Math.max(1, Math.round(w / 0.75));
  b.color("#2b2d2f"); b.box(f, -w / 2, 0, 0, w / 2, 2.1, 0.75, "xXY"); b.box(f, -w / 2, 0, 0.7, w / 2, 0.15, 0.75, "Z"); b.box(f, -w / 2, 2.0, 0.7, w / 2, 2.1, 0.75, "Z");
  const cols = milk ? ["#f4f2ec", "#f4f2ec", "#b5332e", "#2f5fae", "#e8c860", "#f4f2ec"] : ["#b5332e", "#2f5fae", "#e8a030", "#3f7d3a", "#dfe6e8", "#7a2a6a", "#e8d030"];
  for (let i = 0; i < n; i++) { const x0 = -w / 2 + (i * w) / n + 0.04, x1 = -w / 2 + ((i + 1) * w) / n - 0.04;
    b.glow([1.35, 1.4, 1.45], [1.6, 1.65, 1.7]); b.box(f, x0, 0.2, 0.15, x1, 1.95, 0.16, "Z"); b.glow(null);
    for (let j = 0; j < 5; j++) { const y = 0.25 + j * 0.34; b.color("#9a9da0"); b.box(f, x0, y, 0.16, x1, y + 0.015, 0.7, "Y"); for (let k = 0; k < Math.floor((x1 - x0) / 0.09); k++) { b.color(cols[(k + j * 3 + i + seed) % cols.length]); if (milk && j < 2) b.box(f, x0 + 0.03 + k * 0.09, y + 0.015, 0.5, x0 + 0.1 + k * 0.09, y + 0.26, 0.6, "xXYZ"); else b.cyl(f, x0 + 0.06 + k * 0.09, y + 0.015, 0.55, 0.032, 0.22, 6, { top: true }); } }
    b.occ = false; b.color(GLASS); b.box(R.mat("glass"), x0, 0.15, 0.72, x1, 2.0, 0.74, "Z"); b.color(STEEL); b.box(f, x1 - 0.06, 0.8, 0.74, x1 - 0.04, 1.5, 0.78, "xXZ"); b.occ = true; }
  R.lamp([0, 1.2, 1.0], "#f2f6ff", 0.5, 3.5, { shadow: false });
  boxL(R, 0, 0.375, w, 0.78, 0, 2.1);
}
/** Open-front grab-and-go case: sandwiches, salads, fruit cups on lit shelves (facing +z). */
export function grabGo(R: Room, w: number, seed = 1) {
  const b = R.b, f = R.flat;
  b.color("#2b2d2f"); b.box(f, -w / 2, 0, -0.35, w / 2, 1.9, 0.35, "xXYZ"); b.color("#1a1c1e"); b.box(f, -w / 2 + 0.05, 0.4, 0.0, w / 2 - 0.05, 1.75, 0.351, "Z");
  b.glow([1.4, 1.38, 1.3], [1.7, 1.6, 1.5]); b.box(f, -w / 2 + 0.05, 1.74, -0.3, w / 2 - 0.05, 1.75, 0.3, "y"); b.glow(null);
  const cols = ["#e8d8b0", "#6a9a3a", "#e8a030", "#b5332e", "#f4f2ec", "#c8823a"];
  for (let j = 0; j < 4; j++) { const y = 0.42 + j * 0.33; b.color(STEEL2); b.box(f, -w / 2 + 0.05, y, -0.3, w / 2 - 0.05, y + 0.02, 0.35 - j * 0.04, "Y");
    for (let i = 0; i < Math.floor((w - 0.1) / 0.17); i++) { b.color(cols[(i + j + seed) % cols.length]); const x = -w / 2 + 0.1 + i * 0.17; if (j % 2) b.box(f, x, y + 0.02, 0.05, x + 0.13, y + 0.1, 0.25, "xXYZ"); else b.at(x + 0.065, y + 0.02, 0.15, 0, () => b.lathe(f, [[0.0, 0], [0.06, 0], [0.065, 0.1], [0.0, 0.1]], 6, false)); } }
  b.color("#3a3d40"); b.box(f, -w / 2, 0, 0.35, w / 2, 0.4, 0.4, "xXYZ");
  const lb = R.label("GRAB & GO", { font: "sans", bold: true, px: 40, ink: "#f4efe2", bg: "#3d5a3a", pad: 10 }); R.sign(lb, 0, 1.83, 0.36, 0.13);
  boxL(R, 0, 0.02, w, 0.78, 0, 1.9);
}
/** Grocery gondola with packaged food (chips, cereal, cans), long axis x. */
export function shelfAisle(R: Room, len: number, seed = 1) {
  const b = R.b, f = R.flat, cols = ["#b5332e", "#1f4e8c", "#e8c860", "#3f7d5a", "#e8a030", "#f4f2ec", "#7a2e26", "#6a3a8a", "#2a8a8a", "#d96a3a"]; let s = seed * 31;
  b.color("#d9d6cf"); b.box(f, -len / 2, 0, -0.05, len / 2, 1.55, 0.05, "xXYzZ"); b.color("#c4c1ba"); b.box(f, -len / 2, 0, -0.45, len / 2, 0.12, 0.45, "xXYzZ");
  for (const sd of [-1, 1]) for (let j = 0; j < 4; j++) {
    const y = 0.12 + j * 0.36; b.color("#d9d6cf"); b.box(f, -len / 2, y, sd < 0 ? -0.45 : 0.05, len / 2, y + 0.025, sd < 0 ? -0.05 : 0.45, "yYzZ");
    for (let i = 0; i < Math.floor(len / 0.2); i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; const c = cols[s % cols.length], x = -len / 2 + 0.03 + i * 0.2, tall = 0.12 + ((s >> 5) % 4) * 0.04;
      b.color(c); if (j === 3 || (s >> 8) % 3 === 0) b.box(f, x, y + 0.025, sd < 0 ? -0.36 : 0.12, x + 0.16, y + 0.025 + tall, sd < 0 ? -0.12 : 0.36, sd < 0 ? "xXYz" : "xXYZ"); else for (let k = 0; k < 2; k++) b.cyl(f, x + 0.05 + k * 0.08, y + 0.025, sd * 0.3, 0.035, 0.11, 6, { top: true }); }
    b.color("#f2f0ea"); b.box(f, -len / 2, y - 0.03, sd < 0 ? -0.46 : 0.45, len / 2, y + 0.025, sd < 0 ? -0.45 : 0.46, sd < 0 ? "z" : "Z");
  }
  b.color("#e8c860"); b.box(f, -len / 2 - 0.02, 0, -0.45, -len / 2, 1.55, 0.45, "x"); b.box(f, len / 2, 0, -0.45, len / 2 + 0.02, 1.55, 0.45, "X");
  boxL(R, 0, 0, len + 0.04, 0.92, 0, 1.55);
}
/** Checkout counter with register and a cashier behind (customers on +z). */
export function checkout(R: Room, w = 2.2) {
  const b = R.b, f = R.flat;
  counter(R, w, 0.7, 0.95, "#6b5440", "#c9c5bb", "grain");
  b.color("#2b2d2f"); b.box(f, -w / 2 + 0.1, 0.95, -0.2, 0.2, 0.97, 0.25, "Y");
  b.at(w / 2 - 0.45, 0.95, -0.1, 0, () => { b.color(DARK); b.box(f, -0.2, 0, -0.15, 0.2, 0.1, 0.15, "xXYzZ"); b.push(new THREE_M().makeRotationX(-0.4)); b.box(f, -0.16, 0.12, -0.02, 0.16, 0.34, 0.0, "xXYzZ"); b.glow([0.5, 0.7, 1.0]); b.box(f, -0.14, 0.14, 0.001, 0.14, 0.32, 0.004, "Z"); b.glow(null); b.pop(); });
  b.color("#e8a030"); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) b.box(f, -w / 2 + 0.05 + i * 0.12, 0.2 + j * 0.25, 0.36, -w / 2 + 0.15 + i * 0.12, 0.38 + j * 0.25, 0.45, "xXYZ"); // candy rack
  stand(R, 0, -0.75, "staff", "market", "#2f4a3a");
  boxL(R, 0, -0.1, w + 0.06, 1.6, 0, 1.05);
}
/** Ice-cream dipping cabinet: low freezer with a curved glass front over tubs of flavours (customers +z). */
export function dippingCabinet(R: Room, w: number) {
  const b = R.b, f = R.flat;
  b.color("#efece4"); b.box(f, -w / 2, 0, -0.4, w / 2, 0.95, 0.4, "xXYzZ");
  const cols = ["#f4ecd8", "#5a3a22", "#e8a0b0", "#a8d8a0", "#e8c860", "#7a3a5a", "#c8823a", "#f4f2ec", "#b5332e"];
  for (let i = 0; i < Math.floor((w - 0.2) / 0.3); i++) for (const z of [-0.2, 0.12]) { const x = -w / 2 + 0.25 + i * 0.3; b.color("#d6d8da"); b.box(f, x - 0.13, 0.9, z - 0.13, x + 0.13, 0.95, z + 0.13, "Y"); b.color(cols[(i * 2 + (z > 0 ? 1 : 0)) % cols.length]); b.box(f, x - 0.11, 0.95, z - 0.11, x + 0.11, 0.99, z + 0.11, "xXYzZ"); }
  b.occ = false; b.color(GLASS); b.quad(R.mat("glass"), [-w / 2, 0.95, 0.4], [w / 2, 0.95, 0.4], [w / 2, 1.35, 0.1], [-w / 2, 1.35, 0.1], undefined, 99); b.box(R.mat("glass"), -w / 2, 1.33, -0.35, w / 2, 1.35, 0.1, "Y"); b.occ = true;
  b.glow([1.4, 1.4, 1.35]); b.box(f, -w / 2 + 0.05, 1.32, -0.3, w / 2 - 0.05, 1.33, 0.05, "y"); b.glow(null);
  boxL(R, 0, 0, w, 0.8, 0, 1.35);
}
/** Queue stanchions (posts + belt) along a line of `n` people, line runs along local +z from the counter. */
function queueLine(R: Room, n: number, kind: "dining" | "cafe" | "market", stanchions = true) {
  const b = R.b, f = R.flat;
  for (let i = 0; i < n; i++) R.b.at(0, 0, 0.3 + i * 0.72, Math.PI, () => stand(R, 0, 0, "queue", kind));
  if (stanchions) { b.color("#b9a27a"); const zs = [0.0, 0.0 + n * 0.72];
    for (const z of zs) { b.cyl(f, 0.55, 0, z, 0.15, 0.03, 10); b.cyl(f, 0.55, 0, z, 0.03, 0.95, 6, { top: true }); }
    b.occ = false; b.color("#7a1f22"); b.box(f, 0.535, 0.85, zs[0], 0.565, 0.92, zs[1]); b.occ = true;
    boxL(R, 0.55, (zs[0] + zs[1]) / 2, 0.34, zs[1] - zs[0] + 0.34, 0, 1.0); } // posts + belt: one solid
}

// ───────────────────────── programmes ─────────────────────────
export interface EatOpts { kind: EatKind; fac: string; name?: string; text?: string; place?: Place }
/** Furnish an eatery room in its frame. */
export function furnishEatery(x: Fx, o: EatOpts) {
  const kind = o.kind;
  if (kind === "market") return market(x, o);
  if (kind === "cafe" || kind === "icecream") return cafe(x, o);
  return dining(x, o);
}

function dining(x: Fx, o: EatOpts) {
  const { F, R, P, r } = x, t = P.theme, text = (o.text ?? "").toLowerCase(), pl = o.place;
  markEatery(R, "dining", true);
  const wood: Col = t.era === "contemporary" || t.era === "midcentury" ? "#c9a271" : t.wood, seat: Col = (["#7a2a24", "#2f4a6e", "#3d5a4c", "#b5332e"] as Col[])[x.seed % 4];
  const H = x.c.h, signY = Math.min(2.4, H - 1.0);
  // servery along the back wall (food courts: separate counters, each with its own register)
  let back = 0;
  if (o.kind !== "seating") {
    const sw = 3.0, gap = o.kind === "foodcourt" ? 0.8 : 0.15, room = F.w - 1.2, ns = Math.max(2, Math.min(7, Math.floor((room + gap) / (sw + gap))));
    const list = pl?.stations ?? stationsFrom(text, ns, x.seed);
    const n = Math.min(ns, list.length), span = n * sw + (n - 1) * gap;
    for (let i = 0; i < n; i++) { const [nm, k] = list[i], cx = -span / 2 + sw / 2 + i * (sw + gap);
      F.put(cx, -F.d + 1.3, sw, 2.62, 0, () => servery(R, sw, nm, k, { seed: x.seed + i, body: t.era === "contemporary" ? "#e9e7e1" : "#6b5440", signY, tile: i % 2 ? "#e9e6de" : "#dfe4e2" }), 0.0); }
    back = 2.62;
    // diners in line along the tray rail, one or two per station
    let nq = 0; const qmax = Math.min(6, Math.ceil(n * 0.75));
    for (let i = 0; i < n && nq < qmax; i++) { if (i % 4 === 3) continue; const cx = -span / 2 + sw / 2 + i * (sw + gap), qx = cx + (i % 2 ? 0.7 : -0.6);
      if (F.put(qx, -F.d + back + 0.35, 0.6, 0.62, Math.PI, () => stand(R, 0, 0, "queue", "dining"), 0.0)) nq++;
      if (r() < 0.25 && nq < qmax && F.put(qx + 1.0 * (i % 2 ? -1 : 1), -F.d + back + 0.35, 0.6, 0.62, Math.PI, () => stand(R, 0, 0, "queue", "dining"), 0.0)) nq++; }
    // a station-name strip on the wall above the servery: reads as a food hall from the door
    if (H > 4.1) F.wall("back", 0, () => { const lb = R.label(pl?.name ?? (o.name && o.name.length < 26 ? o.name : "Dining Room"), { font: "sans", bold: true, px: 56, ink: "#f4efe2", bg: "#7a2a24", pad: 14 }); R.sign(lb, 0, Math.min(H - 0.45, signY + 1.25), 0.02, 0.4); });
  }
  // islands: salad bar + drinks in the zone in front of the servery (centred on the room's axis, clear of the queue)
  const iz = -F.d + back + 2.6;
  let islands = 0;
  if (o.kind !== "seating" && F.d > 13) {
    if (F.put(-Math.min(2.6, F.w * 0.16), iz, 3.6, 2.4, 0, () => saladIsland(R, 3.4, x.seed), 0.3)) islands++;
    if (F.put(Math.min(3.4, F.w * 0.2), iz, 2.4, 1.6, 0, () => drinkIsland(R, 2.3, x.seed), 0.3)) islands++;
  } else if (o.kind !== "seating") {
    for (const wh of ["right", "left"] as const) if (F.wallFree(wh, -F.d * 0.45, 1.4, 2)) { const s = wh === "left" ? -1 : 1; if (F.put(s * (F.w / 2 - 0.5), -F.d * 0.45, 2.4, 1.0, -s * Math.PI / 2, () => drinkIsland(R, 2.2, x.seed), 0.1)) break; }
  }
  // swipe stand / cashier by the entry, tray stand nearby, dish return on a side wall toward the entry
  if (o.kind !== "seating") {
    const sx = F.ex + (F.ex > 0 ? -1 : 1) * 2.35;
    if (Math.abs(sx) < F.w / 2 - 0.8) F.put(sx, -1.7, 1.1, 1.6, 0, () => swipeStand(R, "dining"), 0.15);
    for (const wh of ["left", "right"] as const) { const tz = -Math.min(F.d * 0.3, 6.5), s = wh === "left" ? -1 : 1; if (F.wallFree(wh, tz, 1.5, 2.3) && F.put(s * (F.w / 2 - 0.3), tz, 2.9, 0.62, -s * Math.PI / 2, () => R.b.at(0, 0, -0.31, 0, () => dishReturn(R, 2.4)), 0.25)) break; }
    for (const wh of ["right", "left"] as const) { const tz = -F.d + back + 1.0, s = wh === "left" ? -1 : 1; if (F.wallFree(wh, tz, 0.9, 1.8) && F.put(s * (F.w / 2 - 0.35), tz, 1.4, 0.66, -s * Math.PI / 2, () => trayStand(R), 0.2)) break; }
  }
  // seating: booths along the left wall, high-tops along the right wall, long tables + four-tops in the middle.
  // Big halls space out (and stop short of) the seating so the room keeps triangles for its diners (≤ 40k in all).
  const z0 = -F.d + back + (islands ? 4.2 : 1.6), z1 = -2.2, big = F.w * F.d > 330 ? 1.22 : 1, t0 = R.b.tris, fits = () => R.b.tris < Math.max(21500, t0 + 8500);
  for (let z = z1 - 1.25; z > z0 + 0.2; z -= 2.55 * big) if (fits() && F.wallFree("left", z, 1.3, 0.6)) F.put(-F.w / 2 + 0.7, z, 1.4, 2.35, 0, () => booth(R, 1.25, seat, wood), 0.08);
  for (let z = z1 - 0.9; z > z0 - 0.3; z -= 2.1 * big) if (fits()) F.put(F.w / 2 - 1.0, z, 1.8, 1.8, 0, () => highTop(R, r() < 0.5 ? 2 : 3, wood, seat), 0.1);
  const mx0 = -F.w / 2 + 2.6, mx1 = F.w / 2 - 2.3, mw = mx1 - mx0;
  let row = 0;
  for (let z = z1 - 1.0; z > z0 + 0.6 && fits(); row++) {
    if (row % 2 === 0 && mw > 6) { // a long communal table row (split by the entry axis)
      const segs: [number, number][] = [[mx0, Math.min(mx1, F.ex - 1.6)], [Math.max(mx0, F.ex + 1.6), mx1]];
      for (const [a, c] of segs) { const len = Math.min(8, c - a - 0.3); if (len >= 2.4 && fits()) F.put((a + c) / 2, z - 0.2, len + 0.1, 2.0, 0, () => longTable(R, len, wood, seat), 0.1); }
      z -= 2.6 * big;
    } else { for (let xx = mx0 + 1.0; xx < mx1 - 0.8; xx += 2.3 * big) if (fits()) F.put(xx, z - 0.15, 1.8, 1.8, 0, () => fourTop(R, wood, seat, r() < 0.25 ? 2 : 4), 0.12); z -= 2.4 * big; }
  }
  plantsAt(x, 2);
}

function cafe(x: Fx, o: EatOpts) {
  const { F, R, P, r } = x, t = P.theme, pl = o.place, ice = o.kind === "icecream";
  markEatery(R, "cafe", true);
  const name = pl?.name ?? P.cafe ?? (o.name && /caf|coffee/i.test(o.name) && o.name.length < 24 ? o.name.replace(/\s*\(.*$/, "") : "Café");
  const menu = pl?.menu ?? (ice ? ["Ice cream  ·  Milkshakes  ·  Sundaes", "Coffee  ·  Sandwiches"] : ["Espresso  ·  Latte  ·  Drip  ·  Tea", "Pastries  ·  Bagels  ·  Sandwiches"]);
  const wood: Col = t.wood, cw = Math.min(6, Math.max(3.2, F.w * 0.5));
  // espresso bar against the back wall, off to one side; the line forms at its register end
  const side = (x.seed & 1) ? 1 : -1, bz = -F.d + 1.61, c0 = side * Math.max(0, F.w / 2 - cw / 2 - 0.5);
  // the preferred spot first, then nudged in from the corner (vocabulary pieces may hold the corners), then central
  let cx = c0, ok = false;
  for (const c of [c0, c0 - side * 1.0, c0 - side * 2.0, 0, -c0]) { cx = c; if ((ok = F.put(c, bz - 0.6, cw + 0.1, 2.02, 0, () => R.b.at(0, 0, 0.6, 0, () => cafeCounter(R, cw, name, menu, { body: wood as string, ice })), 0.15))) break; }
  if (ok) {
    // the queue: out from the register end of the counter (register at the counter's −x end, case at +x)
    const qx = cx - cw / 2 + 0.75, qn = F.d > 9 ? 3 : 2, L = qn * 0.72 + 0.2;
    F.put(qx + 0.25, bz + 0.45 + L / 2, 1.2, L, 0, () => R.b.at(-0.25, 0, -L / 2, 0, () => queueLine(R, qn, "cafe")), 0.05);
    // pickup / condiment bar beside the counter
    F.put(cx + side * (cw / 2 + 0.9), -F.d + 0.45, 1.2, 0.7, 0, () => { counter(R, 1.1, 0.55, 0.95, wood, "#d9d4c8", "grain"); const b = R.b; b.color("#efece4"); for (let i = 0; i < 3; i++) b.cyl(R.flat, -0.35 + i * 0.3, 0.95, 0, 0.07, 0.24, 8, { top: true }); b.color("#c9a23a"); b.box(R.flat, 0.25, 0.95, -0.15, 0.45, 1.05, 0.15, "xXYzZ"); }, 0.15);
  }
  if (ice) { for (const wh of ["left", "right"] as const) if (F.wallFree(wh, -F.d * 0.45, 1.6, 2.2) && F.put((wh === "left" ? -1 : 1) * (F.w / 2 - 0.42), -F.d * 0.45, 3.0, 0.8, (wh === "left" ? 1 : -1) * Math.PI / 2, () => R.b.at(0, 0, -0.4, 0, () => cooler(R, 3.0, x.seed, true)), 0.1)) break; }
  // window bar with stools along a side wall (the window side when it has one)
  const wb = (["left", "right"] as const).find((wh) => F.wallFree(wh, -F.d * 0.62, 1.8, 0.9));
  if (wb) { const s = wb === "left" ? -1 : 1, len = Math.min(4.2, F.d * 0.4); F.put(s * (F.w / 2 - 0.55), -F.d * 0.62, len, 1.1, -s * Math.PI / 2, () => R.b.at(0, 0, -0.3, 0, () => windowBar(R, len, wood)), 0.1); }
  // soft corner: two armchairs + low table near the entry
  const ax = F.ex > 0 ? -F.w / 2 + 1.6 : F.w / 2 - 1.6;
  F.put(ax, -2.1, 2.6, 1.6, 0, () => { lowTable(R, 0.7, 0.55, wood); for (const s of [-1, 1]) R.b.at(s * 0.95, 0, 0, -s * Math.PI / 2, () => sofa(R, 0.85, t.seat)); }, 0.2);
  // café tables in the open floor
  const tz0 = -F.d + (ok ? 2.9 : 1.6);
  for (let z = -2.3; z > tz0 + 0.5; z -= 2.05) for (let xx = -F.w / 2 + 1.3; xx < F.w / 2 - 1.1; xx += 2.6) if (R.b.tris < 27000) F.put(xx, z, 1.75, 1.75, 0, () => cafeTable(R, "#e9e4d8", t.seat, 2 + ((r() * 2) | 0), x.seed + xx), 0.02);
  plantsAt(x, 1);
}

function market(x: Fx, o: EatOpts) {
  const { F, R } = x, pl = o.place;
  markEatery(R, "market", true);
  // coolers along the back wall, grab-and-go by one side, shelving aisles, checkout by the door, coffee station
  const cw = Math.min(F.w - 2.4, 7.5);
  F.put(0, -F.d + 0.42, cw, 0.84, 0, () => R.b.at(0, 0, -0.42, 0, () => cooler(R, cw, x.seed)), 0.05);
  if (F.w > 7) { const ok = F.put(-F.w / 2 + 0.42, -F.d * 0.55, 2.4, 0.8, Math.PI / 2, () => grabGo(R, 2.4, x.seed), 0.05); void ok; }
  const al = Math.min(3.6, F.w * 0.3);
  for (let z = -F.d + 2.4; z < -4.6; z += 2.3) for (const s of [-1, 1]) { const xx = s * (al / 2 + 0.9); F.put(xx, z, al + 0.1, 0.95, 0, () => shelfAisle(R, al, x.seed + Math.round(z * 3) + s), 0.35); }
  // a shopper or two in the aisles
  let shoppers = 0; for (let z = -F.d + 3.55; z < -4.6 && shoppers < 2; z += 2.3) if (F.put(-0.6 + (shoppers % 2) * 1.2, z, 0.6, 0.6, (shoppers % 2 ? 1 : -1) * Math.PI / 2, () => stand(R, 0, 0, "browse", "market"), 0.0)) shoppers++;
  const sx = F.ex + (F.ex > 0 ? -1 : 1) * 2.9;
  F.put(sx, -2.0, 2.4, 1.7, 0, () => checkout(R, 2.2), 0.2);
  F.put(sx + (sx > F.ex ? 0.4 : -0.4), -0.95, 0.6, 0.6, Math.PI, () => stand(R, 0, 0, "queue", "market"), 0.0);
  // coffee self-serve (Jansen's / Bear Necessities serve coffee) or a grill counter
  const grill = /grill/.test((o.text ?? "") + (o.name ?? "").toLowerCase());
  for (const wh of ["right", "left"] as const) { const s = wh === "left" ? -1 : 1; const dp = grill ? 2.62 : 0.7; if (F.wallFree(wh, -F.d * 0.35, 1.6, 2.2) && F.put(s * (F.w / 2 - dp / 2), -F.d * 0.35, 2.8, dp, -s * Math.PI / 2, () => grill ? servery(R, 2.6, "Grill", "grill", { seed: x.seed, signY: Math.min(2.5, x.c.h - 0.9) }) : coffeeStation(R, 2.6), 0.1)) break; }
  if (x.c.h > 3.2) F.wall("back", 0, () => { const lb = R.label(pl?.name ?? "Market", { font: "sans", bold: true, px: 56, ink: "#f4efe2", bg: "#3d5a3a", pad: 14 }); R.sign(lb, 0, Math.min(x.c.h - 0.5, 2.75), 0.8, 0.36); });
}
/** Self-serve coffee: urns, cups, lids, sugar (against a wall, facing +z). */
function coffeeStation(R: Room, w: number) {
  const b = R.b, f = R.flat;
  counter(R, w, 0.6, 0.92, "#6b5440", "#c9c5bb", "grain");
  b.color("#2b2622"); for (let i = 0; i < 3; i++) { const x = -w / 2 + 0.4 + i * 0.45; b.cyl(f, x, 0.92, -0.05, 0.13, 0.5, 10, { top: true }); b.color("#b9bcc0"); b.box(f, x - 0.03, 1.0, 0.08, x + 0.03, 1.05, 0.15); b.color("#2b2622"); }
  b.color("#efece4"); for (let i = 0; i < 3; i++) b.cyl(f, w / 2 - 0.6 + i * 0.18, 0.92, 0.0, 0.05, 0.3, 7, { top: true });
  const lb = R.label([["COFFEE", 1.2], ["dark · medium · decaf", 0.55]], { font: "sans", bold: true, px: 40, ink: "#f4efe2", bg: "#3a2416", pad: 10 }); R.sign(lb, 0, 1.75, -0.28, 0.3);
}
function plantsAt(x: Fx, n: number) {
  const { F, R, r } = x; let k = 0;
  for (const [px, pz] of [[-F.w / 2 + 0.55, -0.8], [F.w / 2 - 0.55, -0.8]] as [number, number][]) { if (k >= n) break; const s = 1.0 + r() * 0.6; if (F.put(px, pz, s * 0.72, s * 0.72, 0, () => plant(R, s, x.seed + k), 0.1)) k++; }
}
/** Soup bar: a short counter with three kettles and bowls (customers on +z). */
export function soupBar(R: Room, w = 1.8) {
  const b = R.b, f = R.flat;
  counter(R, w, 0.7, 0.92, "#5b3f2a", "#e8e2d6", "grain");
  for (let i = 0; i < 3; i++) { const x = -w / 2 + (i + 0.5) * (w / 3); b.color("#3a3d40"); b.cyl(f, x, 0.92, -0.05, 0.17, 0.32, 12, { top: true }); b.color(["#b5332e", "#d9c070", "#7a4a2a"][i]); b.cyl(f, x, 1.23, -0.05, 0.15, 0.012, 12); b.color(STEEL); b.box(f, x + 0.1, 1.24, -0.07, x + 0.12, 1.42, -0.05); }
  b.color("#efece4"); for (let i = 0; i < 4; i++) b.cyl(f, -w / 2 + 0.2, 0.92 + i * 0.05, 0.25, 0.08, 0.04, 9, { top: true });
  const lb = R.label([["SOUPS", 1.2], ["made here daily", 0.55]], { font: "sans", bold: true, px: 40, ink: "#f4efe2", bg: "#5b3f2a", pad: 10 }); R.sign(lb, 0, 1.85, -0.3, 0.3);
  boxL(R, 0, 0, w + 0.06, 0.76, 0, 1.5);
}
/** A short queue of `n` diners facing −z, starting `z0` in front of a counter (local frame). */
export function queue(R: Room, n: number, kind: "dining" | "cafe" | "market" = "dining", stanchions = false) { queueLine(R, n, kind, stanchions); }
