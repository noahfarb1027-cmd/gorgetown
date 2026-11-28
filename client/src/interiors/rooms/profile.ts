/**
 * Building profile: everything the generic interior generator derives from the real building record —
 * footprint size and shape, storeys, era/archetype, real wall + trim colours, and the use programme from places.json.
 */
import { curMood } from "../kit/mood";
import type { Ctx } from "../ctx";
import { rng } from "../kit/builder";
import type { Col, Surf } from "../kit/parts";
import { cafeName } from "./eatery";

export type Era = "gothic" | "romanesque" | "tudor" | "victorian" | "beaux" | "georgian" | "deco" | "midcentury" | "brutalist" | "contemporary" | "house" | "industrial";
export type Use = "lobby" | "classroom" | "lecture" | "seminar" | "lab" | "computer" | "studio" | "artstudio" | "library" | "reading" | "stacks" | "office" | "lounge" | "dorm" | "dining" | "cafe" | "gallery" | "chapel" | "gym" | "theatre" | "music" | "store" | "plant" | "clinic" | "greenhouse";
export type Template = "corridor" | "hall" | "atrium" | "ell" | "stairhall" | "open" | "enfilade";

export interface Theme {
  era: Era;
  wall: Surf; hallWall: Surf; dado?: { h: number; mat: string; color: Col }; floor: Surf; roomFloor: Surf; corrFloor: Surf; ceil: Surf; roomCeil: Surf;
  wood: Col; trim: Col; metal: Col; accent: Col; seat: Col; rug: Col;
  /** Fixture kinds: hall, rooms, corridor. */
  lamp: [string, string, string];
  storeyH: number; hallFactor: number;
  arch: "none" | "round" | "pointed" | "tudor"; leaded: boolean; winFrame: Col;
  radiators: boolean; crown: boolean; base: Col;
  ceilFeature: "beams" | "trusses" | "coffers" | "acoustic" | "waffle" | "slats" | "plain" | "exposed" | "tin";
  rail: "iron" | "wood" | "glass" | "steel"; columns: "none" | "round" | "square" | "pilaster" | "octagon";
  sign: { font: "serif" | "sans"; ink: string; bg: string; frame: Col | null };
  stair: Surf;
}

export interface Profile {
  seed: number; r: () => number;
  /** Footprint long / short side (m) and area (m²), fill ratio area / OBB area (L-shapes < 0.8). */
  long: number; shortSide: number; area: number; fill: number;
  floors: number; storeyH: number;
  /** Interior plan size actually built (x across the front, z front-to-back). */
  W: number; D: number;
  era: Era; theme: Theme; uses: Use[]; primary: Use; depts: string[];
  template: Template; year?: number; name: string; short: string; arch: string;
  win: { w: number; h: number; sill: number; spacing: number };
  /** Name of the in-house café when known (bespoke rooms). */
  cafe?: string;
  /** Facility code of the building (eateries look up their real names / stations by it). */
  fac?: string;
}

export function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Oriented bounding box (min-area over 0..90°) of a ring. */
function obb(ring: [number, number][]) {
  let best = { a: 1e18, l: 0, s: 0 };
  for (let d = 0; d < 90; d += 3) {
    const t = (d * Math.PI) / 180, c = Math.cos(t), sn = Math.sin(t);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of ring) { const u = x * c + z * sn, v = -x * sn + z * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); z0 = Math.min(z0, v); z1 = Math.max(z1, v); }
    const a = (x1 - x0) * (z1 - z0); if (a < best.a) best = { a, l: Math.max(x1 - x0, z1 - z0), s: Math.min(x1 - x0, z1 - z0) };
  }
  return best;
}
export function ringArea(r: [number, number][]) { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }

function eraOf(c: Ctx): Era {
  const a = c.style?.archetype ?? "", y = c.year ?? 0, n = c.name.toLowerCase();
  if (/house_/.test(a)) return "house";
  if (a === "tudor") return "tudor";
  if (a === "romanesque") return "romanesque";
  if (a === "collegiate_gothic") return "gothic";
  if (a === "victorian_gothic" || a === "second_empire") return "victorian";
  if (a === "neoclassical") return "beaux";
  if (a === "georgian") return "georgian";
  if (a === "art_deco") return "deco";
  if (a === "midcentury") return "midcentury";
  if (a === "brutalist") return "brutalist";
  if (/contemporary/.test(a)) return "contemporary";
  if (/industrial|utility|greenhouse|parking/.test(a)) return "industrial";
  if (a === "arena" || a === "stadium") return y && y < 1940 ? "gothic" : y && y < 1990 ? "midcentury" : "contemporary";
  if (y >= 2000) return "contemporary";
  if (y >= 1966) return "brutalist";
  if (y >= 1945) return "midcentury";
  if (y >= 1930) return "deco";
  if (y >= 1905) return /hall|house/.test(n) ? "gothic" : "beaux";
  if (y >= 1860) return "victorian";
  return ["victorian", "midcentury", "contemporary", "beaux"][hash(c.rec.id) % 4] as Era;
}

/** Use programme from places.json `use` + building name. First entry is the primary use. */
function usesOf(c: Ctx, kind: string): { uses: Use[]; depts: string[] } {
  const t = `${c.name} ${c.facts?.use ?? ""}`.toLowerCase(), u: Use[] = [];
  const add = (x: Use) => { if (!u.includes(x)) u.push(x); };
  if (/museum|gallery|galleries|exhibit/.test(t)) add("gallery");
  if (/chapel|church|worship|religious|meditation/.test(t)) add("chapel");
  if (/theat|performing arts|concert hall|auditorium and/.test(t)) add("theatre");
  if (/department of music|music department|recital/.test(t)) add("music");
  if (/librar/.test(t)) add("library");
  if (/dining|dining hall|eatery/.test(t)) add("dining");
  if (/gym|athlet|fitness|recreation|court|arena|squash|wrestling|basketball|volleyball|rink|pool|natator/.test(t)) add("gym");
  if (/residen|dorm|housing|apartment|living|student rooms|townhouse/.test(t) || kind === "residence") { add("lounge"); add("dorm"); }
  if (/architect|design|studio|fine art|\bart\b|\barts\b(?! &)/.test(t) && !/arts & sciences|arts and sciences/.test(t)) add(/architect|design/.test(t) ? "studio" : "artstudio");
  if (/\blab|laborator|research|nanoscale|physics|chemi|biolog|engineering|science|veterinar|genom|materials|plant|entomolog|nutrition|food sci|microbio|ecolog|neuro|astronom|geolog|accelerator|synchrotron/.test(t) && !/social science|political science|computer science/.test(t)) add("lab");
  if (/computer|computing|information|data|cis\b|cs\b/.test(t)) add("computer");
  if (/music|recital|concert|organ|choir|chorus|glee/.test(t)) add("music");
  if (/store|shop|retail|bookstore/.test(t) && !/shop\b.*(machine|repair)/.test(t)) add("store");
  if (/café|cafe|coffee|bakery|dairy bar|food court|deli|market/.test(t)) add("cafe");
  if (/auditorium|lecture/.test(t)) add("lecture");
  if (/clinic|health|counsel/.test(t)) add("clinic");
  if (/greenhouse|conservator/.test(t)) add("greenhouse");
  if (/heating|chilled|substation|utility|plant room|generator|steam|cogeneration|water/.test(t) && !/water polo/.test(t)) add("plant");
  // a performing-arts department (music, dance) teaches in studios and seminar rooms, not lecture halls
  const perf = /department of (music|dance|performing)|music department/.test(t);
  if (/college|school|department|program|classroom|teaching|faculty|humanities|law|business|management|economics|government|history|english|philosophy|classics|language|psychology|sociology|education|hotel|administration|arts & sciences/.test(t)) { if (!perf) add("classroom"); add("seminar"); add("office"); if (!perf) add("lecture"); }
  if (/office|admin|admissions|registrar|services|president|provost|career|alumni|bursar|dean/.test(t)) add("office");
  if (kind === "library") add("library");
  if (kind === "dining") add("dining");
  if (kind === "chapel") add("chapel");
  if (kind === "gym") add("gym");
  if (kind === "lab") add("lab");
  if (kind === "utility") add("plant");
  if (kind === "house") { add("lounge"); add("office"); }
  if (!u.length) { add("classroom"); add("office"); add("seminar"); }
  if (u.includes("library")) add("reading");
  if (u.includes("lab") && !u.includes("office")) add("office");
  if (u.includes("classroom") && !u.includes("lecture")) add("lecture");
  if (perf) add("music");
  // departments / named spaces from the use text, for the directory
  const depts = (c.facts?.use ?? "").split(/[;:]|, (?=[A-Z])/).map((s) => s.trim()).filter((s) => s.length > 2 && s.length < 60);
  return { uses: u, depts };
}

const PLASTER: Record<string, Col[]> = {
  gothic: ["#e3dac6", "#ddd3bd", "#e8e0cc"], romanesque: ["#e2d6c0", "#d9cbb2"], tudor: ["#e8dfca", "#efe6d2"],
  victorian: ["#c9cfae", "#d9c39a", "#b7c4bf", "#d4b5a0", "#e0d2b0"], beaux: ["#ece4d2", "#e8e2d6", "#efe8d9"],
  georgian: ["#f0ebe0", "#e6e1d2", "#dfe4dc"], deco: ["#e9dfc9", "#e4dccb"], midcentury: ["#ece9df", "#e6e2d6", "#e3e6e2"],
  brutalist: ["#d9d6cf"], contemporary: ["#f2f1ed", "#f4f3ef"], house: ["#e6dcc4", "#dfe1d2", "#ece2cf"], industrial: ["#cfd0c8"],
};
const ACCENT = ["#7a2e26", "#2f4a5e", "#3d5a4c", "#8a5a2c", "#4a3d5e", "#6b2a3a", "#2f5a5e"];

/**
 * Per-building variation over the era theme (seeded by the building id, so one building is always the same and two
 * buildings of an era are not): which ceiling the halls and rooms have (plaster, acoustic tile, exposed structure,
 * pressed tin, coffers, wood slats, beams), floor finishes, wall tints taken from the building's real colours
 * (styles.json wall / trim), window-frame and door colours.
 */
export function themeOf(c: Ctx, era: Era, r: () => number): Theme {
  const t = themeBase(c, era, r);
  const h = hash(`${c.rec.fac ?? c.rec.id}|theme`), q = rng(h), pick = <T,>(a: T[]) => a[(q() * a.length) | 0];
  const st = c.style, sw = st?.wall?.color, mixC = (a: string, b: string, k: number) => { const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16), m = (s: number) => Math.round(((A >> s) & 255) * (1 - k) + ((B >> s) & 255) * k); return `#${[16, 8, 0].map((s) => m(s).toString(16).padStart(2, "0")).join("")}`; };
  const okHex = (x: unknown): x is string => typeof x === "string" && /^#[0-9a-f]{6}$/i.test(x);
  const tint = (base: string, k: number) => (okHex(sw) ? mixC(base, sw, k) : base);
  const T2 = t as Theme & { roomCF?: string; exposedCol?: string };
  switch (era) {
    case "contemporary": {
      T2.ceilFeature = pick(["plain", "plain", "acoustic", "exposed", "exposed", "slats"]) as Theme["ceilFeature"];
      T2.roomCF = pick(["acoustic", "plain", "exposed", "plain"]);
      T2.exposedCol = pick(["#3a3d40", "#e9e8e4", "#5a5e62", "#d9d6cf"]);
      if (T2.ceilFeature === "acoustic") t.ceil = { mat: "acoustic", color: "#f0efea" };
      const wall = pick(["#f2f1ed", "#ece8df", "#e6e9e7", "#cfd8c4", "#c9d3da", "#e3d3b8", "#e6c9b5", "#d8d0e0", "#efe9df"]);
      t.wall = { mat: "flat", color: tint(wall, 0.08) }; t.hallWall = { mat: "flat", color: tint(q() < 0.45 ? wall : pick(["#f4f3ef", "#eeebe4", "#e8e6e0", "#d9dde0", "#e9dfcf"]), 0.06) };
      const fl = pick([0, 1, 2, 3, 4]);
      t.floor = [{ mat: "tileBig", color: pick(["#c9c6be", "#b9b8b2", "#d2cdc2", "#a9a59c"]) }, { mat: "concrete", color: pick(["#a9a69e", "#8f8d88", "#b8b2a6"]) }, { mat: "planks", color: pick(["#c9a271", "#b08a5e", "#d8bc90"]) }, { mat: "terrazzo", color: pick(["#d4ccbb", "#c4c6c2", "#d9cfc0"]) }, { mat: "polish", color: pick(["#5f6a70", "#7a6e62", "#4a5a52"]) }][fl] as Surf;
      t.roomFloor = pick([{ mat: "carpet", color: pick(["#8d8f8f", "#5d6670", "#6a7466", "#7a6a5e", "#3f4a5a", "#6b2a3a", "#2f5a5e"]) }, { mat: "planks", color: pick(["#b9946a", "#8a6238", "#d8bc90"]) }, { mat: "polish", color: pick(["#9a9a92", "#6f7a7e", "#a8402a", "#2f5a7a"]) }]) as Surf;
      t.winFrame = pick(["#3a3d40", "#e8e8e4", "#6f6a62", "#2f3a2e", "#8f9499"]); t.trim = t.winFrame;
      if (q() < 0.6) t.dado = { h: pick([1.1, 1.2, 2.2, 2.6]), mat: pick(["grain", "glazed", "slats", "flat"]), color: pick(["#c9a271", "#8a6a48", "#5e6a70", "#2f4a5e", "#7a2e26", "#3d5a4c", "#d9b12a"]) };
      t.wood = pick(["#c9a271", "#a87a4a", "#d8c09a", "#6e4b2e"]);
      t.lamp = [pick(["bar", "disc", "globe", "shade"]), pick(["bar", "disc"]), pick(["bar", "disc"])];
      break;
    }
    case "midcentury": {
      T2.ceilFeature = pick(["acoustic", "acoustic", "plain", "exposed"]) as Theme["ceilFeature"]; T2.roomCF = pick(["acoustic", "acoustic", "plain"]);
      T2.exposedCol = pick(["#d9d6cf", "#e6e2d6"]);
      const cm = pick(["#ece9df", "#e3e6e2", "#e8dfc9", "#dde3e8", "#e6ddd0"]); t.wall = { mat: pick(["cmu", "cmu", "flat"]), color: tint(cm, 0.1) }; t.hallWall = { mat: t.wall.mat, color: tint(cm, 0.06) };
      t.floor = { mat: pick(["terrazzo", "polish", "tile"]), color: pick(["#bfb9a8", "#a8a394", "#c9bfa8", "#9aa3a0"]) };
      t.roomFloor = { mat: pick(["tile", "polish", "carpet"]), color: pick(["#c4bfb2", "#b7a58a", "#8a8f86", "#7d6a5e"]) };
      t.winFrame = pick(["#8f9499", "#6f6a62", "#3a3d40", "#c9c5bb"]);
      t.lamp = [pick(["bar", "disc", "shade"]), pick(["bar", "bar", "disc"]), "bar"];
      break;
    }
    case "brutalist": T2.ceilFeature = pick(["waffle", "waffle", "plain", "exposed"]) as Theme["ceilFeature"]; T2.roomCF = pick(["acoustic", "plain"]); T2.exposedCol = "#bdb9b0"; t.lamp = [pick(["disc", "shade", "bar"]), pick(["bar", "disc"]), "disc"]; break;
    case "victorian": T2.ceilFeature = pick(["plain", "tin", "tin", "beams"]) as Theme["ceilFeature"]; T2.roomCF = pick(["plain", "tin", "plain"]); t.floor = { mat: pick(["planks", "tile", "planks"]), color: pick(["#8a5f3a", "#9a6c42", "#b7a58a"]) }; t.lamp = [pick(["globe", "lantern", "shade"]), pick(["globe", "shade"]), "globe"]; break;
    case "georgian": T2.ceilFeature = pick(["plain", "plain", "coffers"]) as Theme["ceilFeature"]; T2.roomCF = "plain"; t.floor = { mat: pick(["checker", "planks", "marble"]), color: "#ffffff" }; if (t.floor.mat === "planks") t.floor.color = "#9a7048"; if (t.floor.mat === "marble") t.floor.color = "#e2dccf"; break;
    case "beaux": T2.ceilFeature = pick(["coffers", "coffers", "plain"]) as Theme["ceilFeature"]; T2.roomCF = pick(["plain", "coffers"]); break;
    case "deco": T2.ceilFeature = pick(["plain", "coffers", "tin"]) as Theme["ceilFeature"]; T2.roomCF = pick(["acoustic", "plain"]); break;
    case "house": T2.ceilFeature = pick(["plain", "plain", "beams", "tin"]) as Theme["ceilFeature"]; T2.roomCF = pick(["plain", "plain", "beams"]); t.wall = { mat: "flat", color: pick(["#e6dcc4", "#dfe1d2", "#ece2cf", "#d9dccf", "#e8d8c4", "#d6dde2"]) }; t.hallWall = t.wall; t.floor = { mat: pick(["planks", "planks", "chevron"]), color: pick(["#9a6c42", "#8a5f3a", "#b08a5e"]) }; break;
    case "gothic": case "romanesque": case "tudor": T2.roomCF = pick(["plain", "beams", "plain"]);
      if (t.dado) t.dado = { h: pick([1.2, 1.5, 2.1, 2.4]), mat: pick(["grain", "grain", "limestone"]), color: pick(["#6e4b2e", "#4e3220", "#8a6238", "#a08a6a"]) }; if (t.dado?.mat === "limestone") t.dado.color = "#cfc4ae";
      t.floor = { mat: pick(["flags", "flags", "terrazzo", "planks", "tile"]), color: pick(["#b8ae9c", "#a89e8a", "#c4b8a2", "#8a6a4a"]) };
      if (era === "gothic" && q() < 0.3) t.arch = "tudor"; t.roomFloor = { mat: pick(["planks", "planks", "carpet"]), color: pick(["#9a7048", "#7a5232", "#6b3a2a"]) }; if (t.roomFloor.mat === "carpet") t.roomFloor.color = pick(["#6b2a2a", "#3d4a3a", "#4a3a2c"]); break;
    case "industrial": T2.ceilFeature = "exposed" as Theme["ceilFeature"]; T2.roomCF = pick(["exposed", "plain"]); T2.exposedCol = pick(["#5a5e62", "#8f908a", "#3a3d40"]); break;
  }
  if (okHex(st?.trim?.color) && /victorian|georgian|house|beaux|deco/.test(era) && q() < 0.5) t.trim = st!.trim!.color!;
  // doors: the entrance (aluminium storefront, glazed timber, solid panelled) and the room doors' finish
  const modern = /contemporary|midcentury|brutalist|industrial/.test(era);
  const D = modern ? pick([{ style: "storefront", color: pick(["#8f9499", "#2b2d2f", "#6f6a62"]) }, { style: "storefront", color: "#2b2d2f" }, { style: "glazed", color: pick(["#2f4a5e", "#7a2e26", "#3d5a4c", "#c9a271", "#4a4d50"]) }, { style: "solid", color: pick(["#c9a271", "#5e6a70", "#8a3a2c", "#d9b12a"]) }])
    : pick([{ style: "glazed", color: t.wood as string }, { style: "solid", color: pick(["#4e3220", "#2f4a3a", "#5a1f22", "#1f2226", "#6e4b2e"]) }, { style: "glazed", color: pick(["#2f4a3a", "#3a2a1e", "#f1ece0"]) }]);
  (t as Theme & { door?: { style: string; color: string; w: number } }).door = { ...D, w: pick([1.9, 1.9, 2.4, 2.8, 1.6]) } as { style: string; color: string; w: number };
  (t as Theme & { doorCol?: string }).doorCol = modern ? pick(["#c9a271", "#8a6a48", "#5e6a70", "#d9d4c8", "#2f4a5e", "#a8402a"]) : pick([t.wood as string, "#4e3220", "#2f4a3a", "#f1ece0", "#5a1f22"]);
  (t as Theme & { entryDress?: number }).entryDress = (q() * 6) | 0;
  return t;
}
function themeBase(c: Ctx, era: Era, r: () => number): Theme {
  const st = c.style, wallC = st?.wall?.color ?? "#b9b2a4", trimC = st?.trim?.color ?? "#d8cfb8", pick = <T,>(a: T[]) => a[(r() * a.length) | 0];
  const plaster = pick(PLASTER[era]), accent = pick(ACCENT), seat = pick(["#6b3027", "#3d5a4c", "#2f4a5e", "#7a5a2c", "#5a3a4a"]);
  const wm = st?.wall?.material ?? "", stoneWall: Surf = { mat: /brick/.test(wm) ? "brick" : /llenroc|bluestone|sandstone/.test(wm) ? "llenroc" : "limestone", color: wallC };
  const base = { wood: "#5e3f27", trim: trimC, metal: "#2b2622", accent, seat, rug: accent, base: "#4a3626", crown: false, radiators: false, leaded: false, arch: "none" as const, columns: "none" as const, rail: "wood" as const };
  const serif = (ink = "#2a2118", bg = "#d9c9a0", frame: Col | null = "#8a6a3a") => ({ font: "serif" as const, ink, bg, frame });
  const sans = (ink = "#f4f1ea", bg = "#2c2e30") => ({ font: "sans" as const, ink, bg, frame: null });
  switch (era) {
    case "gothic": case "romanesque": case "tudor":
      return { ...base, era, wall: { mat: "concrete", color: plaster }, hallWall: era === "tudor" ? { mat: "concrete", color: plaster } : { mat: stoneWall.mat === "brick" ? "brick" : "llenroc", color: stoneWall.mat === "brick" ? wallC : "#c9c5ba" },
        dado: { h: era === "tudor" ? 2.1 : 1.5, mat: "grain", color: "#6e4b2e" }, floor: { mat: "flags", color: "#b8ae9c" }, roomFloor: { mat: "planks", color: "#9a7048" }, corrFloor: { mat: "flags", color: "#b0a694" },
        ceil: { mat: "flat", color: "#e9e2d0" }, roomCeil: { mat: "flat", color: "#ece5d4" }, lamp: ["lantern", "lantern", "globe"], storeyH: 4.4, hallFactor: 2, arch: era === "romanesque" ? "round" : era === "tudor" ? "tudor" : "pointed",
        leaded: true, winFrame: "#efe9da", radiators: true, crown: false, ceilFeature: era === "tudor" ? "beams" : "trusses", rail: "wood", columns: era === "romanesque" ? "round" : "octagon", sign: serif(), stair: { mat: "limestone", color: "#b5ab98" }, wood: "#5e3f27", metal: "#2b2622" };
    case "victorian":
      return { ...base, era, wall: { mat: "concrete", color: plaster }, hallWall: { mat: "concrete", color: plaster }, dado: { h: 1.0, mat: "grain", color: "#5a3a26" }, floor: { mat: "planks", color: "#8a5f3a" }, roomFloor: { mat: "planks", color: "#9a6c42" }, corrFloor: { mat: "tile", color: "#b7a58a" },
        ceil: { mat: "flat", color: "#efe9da" }, roomCeil: { mat: "flat", color: "#f1ece0" }, lamp: ["globe", "globe", "globe"], storeyH: 4.6, hallFactor: 1.9, winFrame: "#f1ece0", radiators: true, crown: true, ceilFeature: "plain", rail: "iron", columns: "round",
        sign: serif("#2a2118", "#e6dcc0"), stair: { mat: "grain", color: "#7a5232" }, wood: "#5a3a26", metal: "#2b2622", trim: "#f1ece0" };
    case "beaux":
      return { ...base, era, wall: { mat: "concrete", color: plaster }, hallWall: { mat: "limestone", color: "#e6dcc6" }, dado: { h: 1.1, mat: "marble", color: "#b7ab92" }, floor: { mat: "marble", color: "#e2dccf" }, roomFloor: { mat: "planks", color: "#9a7048" }, corrFloor: { mat: "terrazzo", color: "#d4ccbb" },
        ceil: { mat: "flat", color: "#f3efe4" }, roomCeil: { mat: "flat", color: "#f1ede2" }, lamp: ["globe", "globe", "globe"], storeyH: 4.8, hallFactor: 2, winFrame: "#efe9da", radiators: true, crown: true, ceilFeature: "coffers", rail: "iron", columns: "round",
        sign: serif("#2a2118", "#e6dcc0"), stair: { mat: "marble", color: "#e8e2d6" }, wood: "#6f4d31", metal: "#8a6f3c", trim: "#efe9da" };
    case "georgian":
      return { ...base, era, wall: { mat: "flat", color: plaster }, hallWall: { mat: "flat", color: plaster }, dado: { h: 0.95, mat: "flat", color: "#f4f1e8" }, floor: { mat: "checker", color: "#ffffff" }, roomFloor: { mat: "planks", color: "#a57c50" }, corrFloor: { mat: "planks", color: "#9a7048" },
        ceil: { mat: "flat", color: "#f6f3ea" }, roomCeil: { mat: "flat", color: "#f6f3ea" }, lamp: ["globe", "shade", "globe"], storeyH: 3.8, hallFactor: 2, winFrame: "#f4f1e8", radiators: true, crown: true, ceilFeature: "plain", rail: "wood", columns: "pilaster",
        sign: serif("#2a2118", "#efe8d6"), stair: { mat: "grain", color: "#6a4a30" }, wood: "#6a4a30", metal: "#2b2622", trim: "#f4f1e8" };
    case "deco":
      return { ...base, era, wall: { mat: "concrete", color: plaster }, hallWall: { mat: "limestone", color: "#e2d6bc" }, dado: { h: 1.2, mat: "marble", color: "#a8957a" }, floor: { mat: "terrazzo", color: "#cdbfa6" }, roomFloor: { mat: "tile", color: "#b8a88e" }, corrFloor: { mat: "terrazzo", color: "#c9bda6" },
        ceil: { mat: "flat", color: "#efe8d8" }, roomCeil: { mat: "acoustic", color: "#ece7da" }, lamp: ["disc", "shade", "disc"], storeyH: 4.0, hallFactor: 1.8, winFrame: "#b9a98a", radiators: true, crown: true, ceilFeature: "plain", rail: "steel", columns: "pilaster",
        sign: serif("#efe6cf", "#3a3027", "#b8924e"), stair: { mat: "terrazzo", color: "#bfb39b" }, wood: "#7a5232", metal: "#b8924e", trim: "#b8924e" };
    case "midcentury":
      return { ...base, era, wall: { mat: "cmu", color: plaster }, hallWall: { mat: "cmu", color: plaster }, dado: { h: 1.4, mat: "glazed", color: pick(["#c9b98a", "#a8b8a8", "#d8c8a8", "#b0bcc4"]) }, floor: { mat: "terrazzo", color: "#bfb9a8" }, roomFloor: { mat: "tile", color: "#c4bfb2" }, corrFloor: { mat: "terrazzo", color: "#bab3a2" },
        ceil: { mat: "acoustic", color: "#ecebe4" }, roomCeil: { mat: "acoustic", color: "#ecebe4" }, lamp: ["bar", "bar", "bar"], storeyH: 3.2, hallFactor: 1.6, winFrame: "#8f9499", ceilFeature: "acoustic", rail: "steel", columns: "square",
        sign: sans("#f2efe6", "#33383c"), stair: { mat: "terrazzo", color: "#a9a394" }, wood: "#9a7046", metal: "#6f7478", trim: "#8f9499", seat: pick(["#c46a2c", "#3d6a8a", "#c9a23a", "#5a7a4a"]) };
    case "brutalist":
      return { ...base, era, wall: { mat: "boardform", color: "#d6d2ca" }, hallWall: { mat: "boardform", color: "#d0ccc3" }, floor: { mat: "carpet", color: pick(["#8a6a55", "#6a6a72", "#7a5a4a"]) }, roomFloor: { mat: "carpet", color: "#7d776e" }, corrFloor: { mat: "flags", color: "#a8a398" },
        ceil: { mat: "concrete", color: "#cfcbc3" }, roomCeil: { mat: "acoustic", color: "#e6e4dc" }, lamp: ["disc", "bar", "disc"], storeyH: 3.6, hallFactor: 2.4, winFrame: "#4a4d50", ceilFeature: "waffle", rail: "steel", columns: "square",
        sign: sans("#efece4", "#3a3836"), stair: { mat: "concrete", color: "#bdb9b0" }, wood: "#8a6a45", metal: "#4a4d50", trim: "#8f8b83", seat: pick(["#c46a2c", "#8a3a2c", "#3a5a6a"]) };
    case "contemporary":
      return { ...base, era, wall: { mat: "flat", color: plaster }, hallWall: { mat: "flat", color: "#f4f3ef" }, floor: { mat: "tileBig", color: pick(["#c9c6be", "#b9b8b2", "#d2cdc2"]) }, roomFloor: { mat: "carpet", color: "#8d8f8f" }, corrFloor: { mat: "tileBig", color: "#c4c1b9" },
        ceil: { mat: "flat", color: "#f6f5f1" }, roomCeil: { mat: "acoustic", color: "#f3f2ee" }, lamp: ["bar", "bar", "bar"], storeyH: 4.0, hallFactor: 3, winFrame: "#3a3d40", ceilFeature: "slats", rail: "glass", columns: "round",
        sign: sans("#ffffff", "#2b2e31"), stair: { mat: "grain", color: "#c9a271" }, wood: "#c9a271", metal: "#9a9da0", trim: "#3a3d40", seat: pick(["#b5332e", "#39566b", "#5a7a4a", "#c9a23a"]) };
    case "industrial":
      return { ...base, era, wall: { mat: "cmu", color: "#cfd0c8" }, hallWall: { mat: "brick", color: wallC }, dado: { h: 1.2, mat: "cmu", color: "#7d8a86" }, floor: { mat: "concrete", color: "#8f908a" }, roomFloor: { mat: "concrete", color: "#9a9b95" }, corrFloor: { mat: "concrete", color: "#8f908a" },
        ceil: { mat: "flat", color: "#b9bab4" }, roomCeil: { mat: "flat", color: "#c4c5bf" }, lamp: ["shade", "shade", "shade"], storeyH: 4.5, hallFactor: 1.5, winFrame: "#56606a", ceilFeature: "plain", rail: "steel", columns: "square",
        sign: { font: "sans", ink: "#1d1f21", bg: "#d9b12a", frame: null }, stair: { mat: "flat", color: "#6f7478" }, wood: "#8a6a45", metal: "#56606a", trim: "#56606a" };
    default: // house
      return { ...base, era: "house", wall: { mat: "flat", color: plaster }, hallWall: { mat: "flat", color: plaster }, dado: { h: 0.95, mat: "flat", color: "#f1ece0" }, floor: { mat: "planks", color: "#9a6c42" }, roomFloor: { mat: "planks", color: "#a57c50" }, corrFloor: { mat: "planks", color: "#9a6c42" },
        ceil: { mat: "flat", color: "#f2eee4" }, roomCeil: { mat: "flat", color: "#f2eee4" }, lamp: ["shade", "shade", "globe"], storeyH: 2.9, hallFactor: 1, winFrame: "#f1ece0", radiators: true, crown: true, ceilFeature: "plain", rail: "wood",
        sign: serif("#2a2118", "#e6dcc0"), stair: { mat: "grain", color: "#8a5f3a" }, wood: "#5e3f27", metal: "#8a6f3c", trim: "#f1ece0" };
  }
}

export function makeProfile(c: Ctx, kind: string): Profile {
  const id = c.rec.fac || c.rec.id, seed = hash(id + "|" + c.name), r = rng(seed);
  const ring = c.rec.ring?.length >= 3 ? c.rec.ring : ([[0, 0], [30, 0], [30, 20], [0, 20]] as [number, number][]);
  const ob = obb(ring), area = ringArea(ring), fill = area / Math.max(1, ob.l * ob.s);
  const era = eraOf(c), theme = themeOf(c, era, r);
  const fh = c.style?.floorHeight ?? theme.storeyH;
  const floors = Math.max(1, Math.min(14, c.style?.floors ?? Math.round((c.rec.h ?? 8) / Math.max(3, fh))));
  const storeyH = clamp(c.style?.groundFloorHeight ?? fh, era === "house" ? 2.7 : 3.0, 6);
  theme.storeyH = storeyH;
  const { uses, depts } = usesOf(c, kind);
  const small = era === "house" || area < 260;
  const W = small ? clamp(ob.l * 0.8, 9, 14) : clamp(ob.l * 0.82, 16, 42), D = small ? clamp(ob.s * 0.8, 8, 12) : clamp(ob.s * 0.82, 12, 30);
  const wspec = c.style?.windows as any;
  const win = { w: clamp(wspec?.w ?? 1.4, 0.8, 3.2), h: clamp(wspec?.h ?? 2.2, 1.2, 4.2), sill: clamp(wspec?.sill ?? 0.9, 0.3, 1.4), spacing: clamp(wspec?.spacing ?? 3.6, 2.2, 7) };
  // the room's real window-to-wall share (kit/mood.ts) widens / tightens windows within the facade rhythm
  const md = curMood();
  if (md?.real) { const k = md.win; win.spacing = clamp(win.spacing * (1.6 - 0.9 * k), 1.9, 8); win.w = clamp(win.w * (0.8 + 0.6 * k), 0.8, 3.4); win.h = clamp(win.h * (0.85 + 0.35 * k), 1.2, 4.4); if (k > 0.7) win.sill = Math.min(win.sill, 0.55); }
  const primary = uses[0];
  const tpl = pickTemplate(era, primary, uses, ob.l / Math.max(1, ob.s), fill, area, floors, small, r);
  const nm = c.name, short = c.facts?.short ?? nm.replace(/\s+(Hall|Building|Laboratory|Center|Library)$/i, "");
  return { seed, r, long: ob.l, shortSide: ob.s, area, fill, floors, storeyH, W, D, era, theme, uses, primary, depts, template: tpl, year: c.year, name: nm, short, arch: c.style?.archetype ?? "", win, fac: c.rec.fac ?? undefined, cafe: cafeName(c.rec.fac ?? "") };
}

function pickTemplate(era: Era, primary: Use, uses: Use[], aspect: number, fill: number, area: number, floors: number, small: boolean, r: () => number): Template {
  if (small) return primary === "dining" ? "open" : r() < 0.5 ? "hall" : "corridor"; // a small dining building (104West!) is its dining room
  const big = new Set<Use>(["dining", "gym", "chapel", "theatre", "studio", "artstudio", "plant", "greenhouse", "store"]);
  const cands: Template[] = [];
  if (primary === "gallery") cands.push("enfilade", "enfilade", "atrium");
  else if (big.has(primary)) cands.push("open", "open", "hall");
  else if (primary === "library") cands.push("open", "hall", "stairhall");
  else {
    cands.push("corridor");
    if (aspect > 2.2) cands.push("corridor");
    if (fill < 0.78) cands.push("ell", "ell");
    if (/gothic|romanesque|tudor|victorian/.test(era)) cands.push("hall");
    if (/beaux|georgian|deco|victorian/.test(era)) cands.push("stairhall");
    if (/contemporary|brutalist/.test(era) || (floors >= 4 && area > 2500)) cands.push("atrium", "atrium");
    if (uses.includes("lab") && era === "midcentury") cands.push("corridor");
    if (uses.includes("dorm")) cands.push("hall", "corridor");
  }
  return cands[(r() * cands.length) | 0];
}
