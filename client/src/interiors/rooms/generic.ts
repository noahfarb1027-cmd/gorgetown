/** Generic interiors: every building without a bespoke room gets one of these, themed by its architecture. */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { rect, put, door, win, table, chair, bench, sofa, bookcase, pendant, sconce, deskLamp, stair, railing, column, plaque, rug, beams, fireplace, board, counter, sill, boxL, type Surf, type Col, type Opening } from "../kit/parts";

export type GenericKind = "academic" | "library" | "lab" | "residence" | "dining" | "gym" | "chapel" | "house" | "utility";

interface Theme {
  key: "gothic" | "classic" | "midcentury" | "modern" | "house";
  wall: Surf; dado?: { h: number; mat: string; color: Col }; floor: Surf; ceil: Surf;
  wood: Col; trim: Col; metal: Col; lamp: string; h: number; beams: boolean; arch: number; leaded: boolean; accent: Col; seat: Col;
  sign: { font: "serif" | "sans"; ink: string; bg: string };
}
const THEMES: Record<Theme["key"], Theme> = {
  gothic: { key: "gothic", wall: { mat: "concrete", color: "#e3dac6" }, dado: { h: 1.5, mat: "grain", color: "#6e4b2e" }, floor: { mat: "chevron", color: "#a98052" }, ceil: { mat: "flat", color: "#e9e2d0" },
    wood: "#5e3f27", trim: "#d8cfb8", metal: "#2b2622", lamp: "lantern", h: 4.4, beams: true, arch: 0.75, leaded: true, accent: "#7a2e26", seat: "#6b3027", sign: { font: "serif", ink: "#2a2118", bg: "#d9c9a0" } },
  classic: { key: "classic", wall: { mat: "concrete", color: "#e9e3d2" }, dado: { h: 1.1, mat: "flat", color: "#b7ab92" }, floor: { mat: "terrazzo", color: "#cfc6b4" }, ceil: { mat: "flat", color: "#f1ede2" },
    wood: "#6f4d31", trim: "#efe9da", metal: "#8a6f3c", lamp: "globe", h: 4.4, beams: false, arch: 0, leaded: false, accent: "#2f4a5e", seat: "#3d5a4c", sign: { font: "serif", ink: "#2a2118", bg: "#e6dcc0" } },
  midcentury: { key: "midcentury", wall: { mat: "cmu", color: "#e6e2d6" }, floor: { mat: "terrazzo", color: "#bfb9a8" }, ceil: { mat: "flat", color: "#ecebe4" },
    wood: "#9a7046", trim: "#8f9499", metal: "#6f7478", lamp: "disc", h: 3.5, beams: false, arch: 0, leaded: false, accent: "#c46a2c", seat: "#c46a2c", sign: { font: "sans", ink: "#f2efe6", bg: "#33383c" } },
  modern: { key: "modern", wall: { mat: "flat", color: "#f1f0ec" }, floor: { mat: "tileBig", color: "#b9b8b2" }, ceil: { mat: "flat", color: "#f6f5f1" },
    wood: "#c9a271", trim: "#3a3d40", metal: "#9a9da0", lamp: "bar", h: 3.8, beams: false, arch: 0, leaded: false, accent: "#b5332e", seat: "#39566b", sign: { font: "sans", ink: "#ffffff", bg: "#2b2e31" } },
  house: { key: "house", wall: { mat: "flat", color: "#e6dcc4" }, dado: { h: 0.95, mat: "flat", color: "#f1ece0" }, floor: { mat: "planks", color: "#9a6c42" }, ceil: { mat: "flat", color: "#f2eee4" },
    wood: "#5e3f27", trim: "#f1ece0", metal: "#8a6f3c", lamp: "shade", h: 2.9, beams: false, arch: 0, leaded: false, accent: "#7a3b2c", seat: "#55624a", sign: { font: "serif", ink: "#2a2118", bg: "#e6dcc0" } },
};

export function pickKind(c: Ctx): GenericKind {
  const n = (c.name + " " + (c.facts?.use ?? "")).toLowerCase(), a = c.style?.archetype ?? "";
  if (/plant science|plant pathology/.test(n)) return "lab";
  if (/heating|chilled|substation|garage|storage|shed|service bldg|pump|utilit|barn|greenhouse|parking|maintenance|warehouse|shop\b|filter|water treat|generator|cogeneration|transformer/.test(n) || /utility|industrial|parking|greenhouse/.test(a)) return "utility";
  if (/librar/.test(n)) return "library";
  if (/dining|cafe|café|eatery|commons|bakery|dairy bar/.test(n)) return "dining";
  if (/chapel|church|religious|meeting house/.test(n)) return "chapel";
  if (/gym|field house|arena|rink|athletic|fitness|recreation|boathouse|stadium|courts|squash|tennis|natatorium|bartels|teagle|friedman|schoellkopf/.test(n) || /arena|stadium/.test(a)) return "gym";
  if (/residen|dorm|balch|risley|donlon|dickson|mcfaddin|founders|boldt|lyon|sheldon court|keeton|becker|bethe|rose house|cook house|townhouse|high rise|low rise|jameson|sperry|ganedago|mcclintock|hu shih|ginsburg|apartment|mews|cascadilla hall|baker tower|north baker|south baker|mennen|kay hall|bauer|clara dickson|court hall|ujamaa|akwe:kon|akwekon/.test(n)) return "residence";
  if (/\b(pl|ave|rd|st|ln|dr|place|road|avenue)\b|fraternity|sorority|\bhouse\b|lodge|cottage|sigma|delta|alpha|\bphi\b|kappa|zeta|\bchi\b|\bpsi\b|theta|\bbeta\b|gamma|lambda|omega|residence of/.test(n) || /^house_/.test(a)) return "house";
  if (/\blab|science|physic|chem|bio|engineering|research|veterinar|accelerator|synchrotron|observatory|weill|duffield|comstock|wing hall|morrison hall|riley|stocking|bradfield|emerson|clark|rockefeller|baker lab|snee|kimball|thurston|upson|phillips|rhodes|gates|ward/.test(n)) return "lab";
  if (!c.rec.name && area(c.rec.ring) < 160) return "utility";
  if (!c.rec.fac && area(c.rec.ring) < 380) return "house";
  return "academic";
}
function area(r: [number, number][]) { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }

function pickTheme(c: Ctx, kind: GenericKind): Theme {
  const a = c.style?.archetype ?? "", y = c.year ?? 0;
  if (kind === "house") return THEMES.house;
  if (/gothic|tudor|romanesque/.test(a)) return THEMES.gothic;
  if (/contemporary/.test(a)) return THEMES.modern;
  if (/brutalist|modern|international|industrial|utility|arena|stadium|parking/.test(a)) return THEMES.midcentury;
  if (/house/.test(a)) return THEMES.house;
  if (a) return THEMES.classic;
  if (y >= 1990) return THEMES.modern;
  if (y >= 1945) return THEMES.midcentury;
  if (y && y < 1935) return /chapel|sage|barnes|risley|balch|baker|lyon|boldt|founders|mcfaddin|myron|anabel|straight/.test(c.name.toLowerCase()) ? THEMES.gothic : THEMES.classic;
  let h = 0; for (const ch of c.rec.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return [THEMES.classic, THEMES.midcentury, THEMES.modern, THEMES.gothic][h % 4];
}

export const KIND_TITLE: Record<GenericKind, string> = { academic: "Main Lobby", library: "Reading Room", lab: "Laboratory Wing", residence: "Lounge", dining: "Dining Room", gym: "Gymnasium", chapel: "Chapel", house: "Front Room", utility: "Plant Room" };

interface G { R: Room; t: Theme; c: Ctx; lit: (x: number, y: number, z: number, k?: number, range?: number) => void; nameLines: (string | [string, number])[] }

export function buildGeneric(c: Ctx, forced?: string): InteriorHandle {
  const kind = (forced && forced in KIND_TITLE ? forced : pickKind(c)) as GenericKind, t = pickTheme(c, kind);
  const R = new Room({ id: `${c.rec.id}:${kind}`, title: KIND_TITLE[kind], crumbs: [c.zone.toUpperCase(), c.name.toUpperCase()], quality: c.quality, bg: "#14110d",
    ambDay: kind === "utility" ? [0.2, 0.21, 0.22] : [0.36, 0.35, 0.33], ambNight: [0.05, 0.05, 0.065], exposure: 1, tess: kind === "gym" ? 1.2 : 0.7 });
  const g: G = { R, t, c, nameLines: [[c.name, 1.25], c.year ? `Built ${c.year}` : "Cornell University campus"],
    lit: (x, y, z, k = 2.4, range = 10) => pendant(R, x, y, z, t.lamp === "bar" ? 1.6 : t.lamp === "disc" ? 0 : Math.min(1.4, y - 3), t.lamp, k, range, "#ffdcae", t.metal) };
  const spawn = BUILD[kind](g);
  if (c.year || c.facts?.blurb) R.fact(c.name, [c.year ? `Built ${c.year}.` : "", c.facts?.architect ? `Architect: ${c.facts.architect}.` : "", c.facts?.blurb ?? ""].filter(Boolean).join(" "));
  return R.finish(spawn ?? { pos: [0, 0, -2.4], ry: 0 });
}

/** Entrance door on the south wall at x, plus the exit trigger. */
function entrance(g: G, r: { x0: number; z0: number; x1: number; z1: number }, x = 0) {
  put(g.R, r, "s", x, () => door(g.R, 1.9, 2.4, { exit: true, color: g.t.wood, frame: g.t.trim }));
  g.R.exit([x, 0, r.z1 - 0.8], "Exit to campus");
}
const DOOR: Opening = { u: 0, w: 1.9, y1: 2.4 };
function wn(g: G, r: any, side: string, v: number, w: number, h: number, sillY: number, k = 1) {
  put(g.R, r, side, v, () => win(g.R, w, h, sillY, { arch: g.t.arch ? Math.min(g.t.arch * w, h * 0.4) : 0, leaded: g.t.leaded, frame: g.t.key === "modern" || g.t.key === "midcentury" ? g.t.trim : "#efe9da", wall: g.t.wall, k }));
}
const wo = (u: number, w: number, h: number, sillY: number): Opening => ({ u, w, y0: sillY, y1: sillY + h });
function nameplate(g: G, r: any, side: string, v: number, y = 1.9, h = 0.5) {
  put(g.R, r, side, v, () => plaque(g.R, g.nameLines, 0, y, h, { ...g.t.sign, px: 46, border: g.t.sign.ink }, g.t.key === "modern" ? null : "#8a6a3a"));
}
function seats(g: G, x: number, z: number, w: number, d: number, n = 2) {
  const { R, t } = g;
  R.b.at(x, 0, z, 0, () => table(R, w, d, 0.74, t.wood));
  for (let i = 0; i < n; i++) { const cx = x - w / 2 + ((i + 0.5) * w) / n; R.b.at(cx, 0, z - d / 2 - 0.3, 0, () => chair(R, t.wood, t.seat)); R.b.at(cx, 0, z + d / 2 + 0.3, Math.PI, () => chair(R, t.wood, t.seat)); }
}

const BUILD: Record<GenericKind, (g: G) => { pos: [number, number, number]; ry: number } | void> = {
  // ── academic hall: double-height lobby with gallery + stair, corridor of classrooms, one open lecture room ──
  academic(g) {
    const { R, t, c } = g, H = 7.2, GY = 3.6, L = { x0: -7, z0: -10, x1: 7, z1: 0 };
    rect(R, { ...L, h: H, wall: t.wall, dado: t.dado, floor: t.floor, ceil: t.ceil,
      s: [DOOR, wo(-4, 1.6, 3, 3.4), wo(4, 1.6, 3, 3.4), wo(0, 1.6, 3, 3.4)], w: [wo(-5, 1.8, 4.6, 1.3)], n: [{ u: 0, w: 2.6, y1: 2.7, r: 0.15 }] });
    entrance(g, L);
    for (const x of [-4, 0, 4]) wn(g, L, "s", x, 1.6, 3, 3.4, 0.8);
    wn(g, L, "w", -5, 1.8, 4.6, 1.3);
    if (t.beams) beams(R, -7, -10, 7, 0, H, 5, "x", 0.3, 0.24, t.wood);
    // gallery along the north wall + stair on the east wall
    R.b.color(t.wood); R.b.box(R.mat("grain"), -7, GY - 0.25, -10, 7, GY, -7.8, "yYZ"); R.space.floor(-7, -10, 7, -7.8, GY);
    R.b.color(t.floor.color); R.b.box(R.mat(t.floor.mat), -7, GY, -10, 7, GY + 0.004, -7.8, "Y");
    R.b.at(0, 0, -7.85, 0, () => railing(R, -7, 5.3, GY, { color: t.metal }));
    R.b.at(6.15, 0, -1.3, 0, () => stair(R, 1.6, GY, 6.5, { color: t.key === "gothic" ? "#8d6a45" : "#b9b3a6", rail: t.metal, sides: "l" }));
    for (const x of [-4.5, -1, 2.5]) put(R, { ...L, y: GY }, "n", x, () => door(R, 1.0, 2.1, { color: t.wood, frame: t.trim, label: `${200 + Math.round(x + 5) * 2}` }));
    nameplate(g, L, "n", -4.2, 1.85, 0.55);
    put(R, L, "n", 3.9, () => plaque(R, [["DIRECTORY", 0.8], "101  Lecture Room", "103 – 108  Classrooms", "200  Department Office", "210  Seminar Room", "Lower level  ·  Study Lounge"], 0, 1.75, 1.25, { ...t.sign, px: 34, align: "left", gap: 0.5 }));
    put(R, L, "w", -1.5, () => board(R, 0, 1.6, 2.2, 1.1, "cork", 3)); R.b.at(-6.6, 0, -8.2, Math.PI / 2, () => bench(R, 2, t.wood));
    put(R, L, "e", -8.9, () => sconce(R, 0, GY + 1.9)); put(R, L, "w", -8.9, () => sconce(R, 0, GY + 1.9));
    g.lit(-3, H, -4.2, 3.2, 12); g.lit(3, H, -4.2, 3.2, 12); if (t.lamp !== "bar") { R.lamp([0, 2.4, -9], "#ffd9a8", 1.2, 6); }
    // corridor
    const C = { x0: -1.7, z0: -24, x1: 1.7, z1: -10.3 };
    sill(R, -1.3, -10.3, 1.3, -10, t.floor);
    rect(R, { ...C, h: 3.2, wall: t.wall, dado: t.dado, floor: t.floor, ceil: t.ceil, s: [{ u: 0, w: 2.6, y1: 2.7, r: 0.15 }], w: [{ u: -20.5, w: 1.3, y1: 2.2, r: 0.15 }], n: [wo(0, 1.4, 1.6, 1.0)] });
    wn(g, C, "n", 0, 1.4, 1.6, 1.0, 0.7);
    let rn = 103;
    for (const z of [-13, -16.5]) { put(R, C, "w", z, () => door(R, 1.0, 2.1, { color: t.wood, frame: t.trim, label: `${rn++}` })); }
    for (const z of [-13, -16.5, -20.5]) put(R, C, "e", z, () => door(R, 1.0, 2.1, { color: t.wood, frame: t.trim, label: `${rn++}` }));
    put(R, C, "w", -20.5, () => plaque(R, "101  Lecture Room", 1.25, 1.6, 0.16, { ...t.sign, px: 30 }, null));
    for (const z of [-13.5, -17.5, -21.5]) pendant(R, 0, 3.2, z, t.lamp === "bar" ? 1.4 : 0.3, t.lamp === "bar" ? "bar" : "disc", 1.5, 7);
    // lecture room
    const Q = { x0: -13, z0: -24, x1: -2, z1: -14 };
    sill(R, -2, -21.15, -1.7, -19.85, t.floor);
    rect(R, { ...Q, h: 3.6, wall: t.wall, dado: t.dado, floor: { mat: "planks", color: "#a57c50" }, ceil: t.ceil, e: [{ u: -20.5, w: 1.3, y1: 2.2, r: 0.15 }], n: [wo(-10, 1.7, 2, 1), wo(-6.5, 1.7, 2, 1)] });
    wn(g, Q, "n", -10, 1.7, 2, 1); wn(g, Q, "n", -6.5, 1.7, 2, 1);
    put(R, Q, "w", -19, () => { board(R, 0, 1.7, 5, 1.4, "chalk"); });
    R.b.at(-11.4, 0, -21.6, Math.PI / 2, () => table(R, 0.7, 0.55, 1.1, t.wood, { solid: true }));
    for (let i = 0; i < 4; i++) for (const z of [-22.3, -19.6, -16.9]) { const x = -9.3 + i * 1.75; R.b.at(x, 0, z, Math.PI / 2, () => { table(R, 1.9, 0.5, 0.74, t.wood); for (const s of [-0.5, 0.5]) R.b.at(s, 0, -0.55, 0, () => chair(R, t.wood, t.seat)); }); }
    for (const x of [-10.5, -5]) for (const z of [-21.5, -16.5]) pendant(R, x, 3.6, z, t.lamp === "bar" ? 1.6 : 0.5, t.lamp === "bar" ? "bar" : t.lamp === "disc" ? "disc" : "globe", 1.8, 8);
    void c;
  },

  library(g) {
    const { R, t } = g, H = 6.4, L = { x0: -9, z0: -22, x1: 9, z1: 0 };
    const side = [-18.5, -14, -9.5, -5].map((z) => wo(z, 1.7, 2.6, 3));
    rect(R, { ...L, h: H, wall: t.wall, dado: t.dado, floor: t.floor, ceil: t.ceil, s: [DOOR], w: side, e: side, n: [wo(0, 3.4, 4.2, 1.4)] });
    entrance(g, L);
    for (const z of [-18.5, -14, -9.5, -5]) { wn(g, L, "w", z, 1.7, 2.6, 3); wn(g, L, "e", z, 1.7, 2.6, 3); put(R, L, "w", z, () => bookcase(R, 3.9, 2.5, 0.34, t.wood)); put(R, L, "e", z, () => bookcase(R, 3.9, 2.5, 0.34, t.wood)); }
    wn(g, L, "n", 0, 3.4, 4.2, 1.4, 0.8);
    for (const x of [-6, 6]) put(R, L, "n", x, () => bookcase(R, 4.4, 3.2, 0.34, t.wood));
    if (t.beams) beams(R, -9, -22, 9, 0, H, 7, "x", 0.32, 0.24, t.wood);
    rug(R, -1.3, -19, 1.3, -3.4, t.accent, "#d9c9a0");
    for (const z of [-17, -12.5, -8]) for (const x of [-4.4, 4.4]) { seats(g, x, z, 3.2, 1.1, 3); R.b.at(x, 0, z, 0, () => { deskLamp(R, -0.8, 0.74, 0); deskLamp(R, 0.8, 0.74, 0); }); }
    R.b.at(5.6, 0, -3, 0, () => counter(R, 4, 0.8, 1.05, t.wood, "#d8cdb6", "grain"));
    put(R, L, "s", 5.6, () => plaque(R, ["Circulation", ["Borrow · Return · Ask", 0.6]], 0, 2.2, 0.42, { ...t.sign, px: 44 }));
    nameplate(g, L, "s", -5.2, 2.0, 0.55);
    put(R, L, "s", -5.2, () => bench(R, 2.4, t.wood));
    for (const z of [-17, -10.5, -4]) for (const x of [-4.4, 4.4]) g.lit(x, H, z, 3, 12);
  },

  lab(g) {
    const { R, t } = g, L = { x0: -5, z0: -7, x1: 5, z1: 0 }, Q = { x0: -9, z0: -20.3, x1: 9, z1: -7.3 }, fl: Surf = { mat: "tile", color: "#c9cdc9" };
    rect(R, { ...L, h: 3.6, wall: t.wall, dado: t.dado, floor: t.floor, ceil: t.ceil, s: [DOOR, wo(-3.3, 1.4, 1.7, 1), wo(3.3, 1.4, 1.7, 1)], n: [{ u: 0, w: 2.2, y1: 2.5, r: 0.15 }] });
    entrance(g, L); wn(g, L, "s", -3.3, 1.4, 1.7, 1); wn(g, L, "s", 3.3, 1.4, 1.7, 1);
    nameplate(g, L, "n", -3, 1.85, 0.5);
    put(R, L, "n", 3, () => plaque(R, [["LABORATORIES", 0.8], "Safety glasses beyond this point", "Teaching Lab 110"], 0, 1.8, 0.7, { ...t.sign, px: 34, gap: 0.5 }));
    put(R, L, "w", -3.5, () => board(R, 0, 1.6, 2.4, 1.1, "cork", 5)); R.b.at(4.6, 0, -3.5, -Math.PI / 2, () => bench(R, 2.2, t.wood));
    g.lit(0, 3.6, -3.5, 2.6, 9);
    sill(R, -1.1, -7.3, 1.1, -7, t.floor);
    rect(R, { ...Q, h: 3.6, wall: { mat: "flat", color: "#ecece6" }, floor: fl, ceil: { mat: "flat", color: "#f4f4f0" }, s: [{ u: 0, w: 2.2, y1: 2.5, r: 0.15 }], w: [wo(-11, 2.2, 1.8, 1.1), wo(-16.5, 2.2, 1.8, 1.1)], e: [wo(-11, 2.2, 1.8, 1.1), wo(-16.5, 2.2, 1.8, 1.1)] });
    for (const s of "we") for (const z of [-11, -16.5]) put(R, Q, s, z, () => win(R, 2.2, 1.8, 1.1, { frame: "#8f9499" }));
    for (const x of [-5.4, 0, 5.4]) {
      R.b.at(x, 0, -13.2, 0, () => { counter(R, 1.5, 6.6, 0.92, "#5f6b70", "#2b2d2f");
        R.b.color("#d9dcd8"); R.b.box(R.flat, -0.08, 0.92, -3, 0.08, 1.45, 3, "xXY"); R.b.box(R.flat, -0.3, 1.45, -3, 0.3, 1.48, 3);
        const cols = ["#3b7fb0", "#b8862c", "#4a9a68", "#a04a3c", "#d8dbd8"];
        for (let i = 0; i < 12; i++) { R.b.color(cols[i % 5]); R.b.cyl(R.flat, (i % 2 ? 0.22 : -0.2), 1.48, -2.8 + i * 0.5, 0.045, 0.14 + (i % 3) * 0.05, 8); }
        R.b.color("#2f3336"); for (let i = 0; i < 4; i++) for (const sx of [-1.05, 1.05]) { R.b.cyl(R.flat, sx, 0, -2.4 + i * 1.6, 0.17, 0.62, 10, { r1: 0.17 }); } });
    }
    // fume hoods + whiteboard on the north wall
    for (const x of [-6.5, -4.3, 4.3, 6.5]) put(R, Q, "n", x, () => { R.b.color("#e3e5e2"); R.b.box(R.flat, -1, 0, 0, 1, 0.9, 0.8, "xXYZ"); R.b.box(R.flat, -1, 0.9, 0, -0.9, 2.4, 0.8, "xXZ"); R.b.box(R.flat, 0.9, 0.9, 0, 1, 2.4, 0.8, "xXZ"); R.b.box(R.flat, -1, 2.1, 0, 1, 2.6, 0.8, "xXyYZ");
      R.b.glow([0.9, 0.95, 0.9], [1.3, 1.35, 1.2]); R.b.box(R.flat, -0.9, 0.9, 0.05, 0.9, 2.1, 0.06, "Z"); R.b.glow(null); boxL(R, 0, 0.4, 2, 0.8, 0, 2.4); });
    put(R, Q, "n", 0, () => board(R, 0, 1.6, 4.2, 1.3, "white"));
    for (const x of [-5.4, 0, 5.4]) for (const z of [-16, -10.5]) pendant(R, x, 3.6, z, 2.2, "bar", 2.0, 8);
  },

  residence(g) {
    const { R, t } = g, L = { x0: -7, z0: -9, x1: 7, z1: 0 }, H = t.key === "gothic" || t.key === "classic" ? 3.8 : 3.2;
    rect(R, { ...L, h: H, wall: t.wall, dado: t.dado, floor: t.floor, ceil: t.ceil, s: [DOOR, wo(-4.4, 1.6, 1.8, 0.9), wo(4.4, 1.6, 1.8, 0.9)], w: [wo(-6, 1.6, 1.8, 0.9)], n: [{ u: 4.5, w: 1.6, y1: 2.3, r: 0.15 }] });
    entrance(g, L); wn(g, L, "s", -4.4, 1.6, 1.8, 0.9); wn(g, L, "s", 4.4, 1.6, 1.8, 0.9); wn(g, L, "w", -6, 1.6, 1.8, 0.9);
    if (t.beams) beams(R, -7, -9, 7, 0, H, 4, "x", 0.22, 0.2, t.wood);
    rug(R, -5.6, -6.3, -0.8, -2.3, t.accent, "#d9c9a0");
    if (t.key === "gothic" || t.key === "classic" || t.key === "house") put(R, L, "w", -3, () => fireplace(R, 2.2, 1.5));
    R.b.at(-3.2, 0, -6, 0, () => sofa(R, 2.2, t.seat)); R.b.at(-1.3, 0, -4.2, -Math.PI / 2, () => sofa(R, 1.0, t.seat)); R.b.at(-3.2, 0, -4.2, 0, () => table(R, 1.2, 0.6, 0.42, t.wood));
    // desk + mailboxes on the east side
    R.b.at(4.6, 0, -2.6, 0, () => counter(R, 3, 0.7, 1.05, t.wood, "#d8cdb6", "grain"));
    put(R, L, "e", -5.5, () => { R.b.color("#3a342c"); R.b.box(R.flat, -1.5, 0.9, 0, 1.5, 2.0, 0.06, "xXyYZ"); for (let i = 0; i < 12; i++) for (let j = 0; j < 5; j++) { R.b.color((i + j) % 2 ? "#b89655" : "#a98848"); R.b.box(R.flat, -1.44 + i * 0.24, 0.95 + j * 0.2, 0.06, -1.44 + i * 0.24 + 0.22, 0.95 + j * 0.2 + 0.18, 0.07, "Z"); } plaque(R, "Mail", 0, 2.25, 0.2, { ...t.sign, px: 34 }, null); });
    nameplate(g, L, "n", -2, 1.9, 0.5); put(R, L, "n", 1.6, () => board(R, 0, 1.6, 1.8, 1.1, "cork", 9));
    g.lit(-3, H, -4.5, 2.6, 9); g.lit(3.5, H, -4.5, 2.6, 9);
    // corridor + one open room
    const C = { x0: 3.4, z0: -19, x1: 5.6, z1: -9.3 }, D = { x0: -1.2, z0: -18.6, x1: 3.1, z1: -13.4 };
    sill(R, 3.7, -9.3, 5.3, -9, t.floor);
    rect(R, { ...C, h: 2.8, wall: t.wall, floor: { mat: "weave", color: "#7d7466" }, ceil: t.ceil, s: [{ u: 4.5, w: 1.6, y1: 2.3, r: 0.15 }], w: [{ u: -16, w: 1.0, y1: 2.1, r: 0.15 }] });
    let n = 112; for (const z of [-11.5, -16]) put(R, C, "e", z, () => door(R, 0.95, 2.05, { color: t.wood, frame: t.trim, label: `${n++}` }));
    put(R, C, "w", -11.5, () => door(R, 0.95, 2.05, { color: t.wood, frame: t.trim, label: "115" })); put(R, C, "n", 4.5, () => door(R, 0.95, 2.05, { color: t.wood, frame: t.trim, label: "Stair" }));
    put(R, C, "w", -16, () => plaque(R, "117", 0.9, 1.6, 0.14, { ...t.sign, px: 30 }, null));
    for (const z of [-11, -14.5, -17.5]) pendant(R, 4.5, 2.8, z, 0, "disc", 1.2, 6);
    sill(R, 3.1, -16.5, 3.4, -15.5, { mat: "weave", color: "#7d7466" });
    rect(R, { ...D, h: 2.7, wall: { mat: "flat", color: "#ebe6d8" }, floor: { mat: "planks", color: "#a57c50" }, ceil: t.ceil, e: [{ u: -16, w: 1.0, y1: 2.1, r: 0.15 }], w: [wo(-16, 1.5, 1.5, 0.95)] });
    put(R, D, "w", -16, () => win(R, 1.5, 1.5, 0.95, { frame: "#efe9da" }));
    for (const s of [0, 1]) {
      const z = s ? -14.0 : -18.0;
      R.b.color(t.wood); R.b.box(R.flat, -1.1, 0, z - 0.5, 0.95, 0.45, z + 0.5, "xXzZ"); R.b.color(s ? "#3d5a78" : "#8a3b34"); R.b.box(R.flat, -1.1, 0.45, z - 0.5, 0.95, 0.62, z + 0.5); R.b.color("#f1eee6"); R.b.box(R.flat, -1.05, 0.62, z - 0.38, -0.5, 0.72, z + 0.38);
      R.space.box(-1.1, z - 0.5, 0.95, z + 0.5, 0, 0.6);
      put(R, D, s ? "s" : "n", 2.1, () => { R.b.at(0, 0, 0.32, 0, () => table(R, 1.2, 0.6, 0.74, t.wood)); R.b.at(0, 0, 0.95, Math.PI, () => chair(R, t.wood, t.seat)); deskLamp(R, 0.3, 0.74, 0.25, 0.4); bookcase(R, 1.2, 0.75, 0.22, t.wood, { y: 1.25, collide: false }); });
    }
    rug(R, 0.2, -17.2, 2.4, -14.8, t.accent);
    pendant(R, 1, 2.7, -16, 0, "disc", 1.6, 6);
  },

  dining(g) {
    const { R, t } = g, H = 5.4, L = { x0: -11, z0: -22, x1: 11, z1: 0 };
    const side = [-18, -13.5, -9, -4.5].map((z) => wo(z, 3, 3.4, 0.8));
    rect(R, { ...L, h: H, wall: t.wall, dado: t.dado, floor: t.floor, ceil: t.ceil, s: [DOOR], w: side, e: side.slice(2) });
    entrance(g, L);
    for (const z of [-18, -13.5, -9, -4.5]) wn(g, L, "w", z, 3, 3.4, 0.8); for (const z of [-9, -4.5]) wn(g, L, "e", z, 3, 3.4, 0.8);
    if (t.beams) beams(R, -11, -22, 11, 0, H, 7, "x", 0.3, 0.24, t.wood);
    // servery along the north wall
    R.b.at(0, 0, -19.6, 0, () => { counter(R, 16, 0.9, 0.95, t.key === "modern" ? "#e9e7e1" : t.wood, "#c9c5bb", t.key === "modern" ? "flat" : "grain");
      R.b.color("#b9bcc0"); R.b.box(R.flat, -8, 0.82, 0.48, 8, 0.85, 0.8, "yYZ"); R.b.occ = false;
      R.b.color("#9a9da0"); for (let i = 0; i <= 8; i++) R.b.box(R.flat, -8 + i * 2 - 0.02, 0.95, -0.02, -8 + i * 2 + 0.02, 1.45, 0.02, "xXzZ"); R.b.box(R.flat, -8, 1.43, -0.2, 8, 1.46, 0.3);
      const food = ["#c8782a", "#6a9a3a", "#d9c070", "#a8402a", "#e6dcc0", "#7a4a2a", "#c9a23a", "#5a8a4a"];
      for (let i = 0; i < 8; i++) { R.b.color("#d6d8da"); R.b.box(R.flat, -7.7 + i * 2, 0.95, -0.3, -6.3 + i * 2, 0.97, 0.3, "Y"); R.b.color(food[i]); R.b.box(R.flat, -7.6 + i * 2, 0.97, -0.24, -6.4 + i * 2, 1.0, 0.24, "Y"); }
      R.b.occ = true; });
    put(R, L, "n", -4, () => plaque(R, [["TODAY", 0.75], "Soup of the day  ·  Fresh pasta", "Stir-fry made to order", "Salad bar  ·  Grill  ·  Bakery"], 0, 2.9, 1.0, { font: "sans", px: 36, ink: "#f4efe2", bg: "#2c2a27", gap: 0.5 }, null));
    put(R, L, "n", 4.5, () => plaque(R, [["DRINKS", 0.75], "Water  ·  Milk  ·  Juice", "Coffee  ·  Tea  ·  Cocoa"], 0, 2.9, 0.8, { font: "sans", px: 36, ink: "#f4efe2", bg: "#2c2a27", gap: 0.5 }, null));
    for (const x of [-6, -2, 2, 6]) pendant(R, x, H, -19.4, H - 2.6, "shade", 1.6, 7, "#ffd9a8", t.metal);
    for (const z of [-15.5, -12, -8.5, -5]) for (const x of [-7.5, -2.5, 2.5, 7.5]) { if (z > -6 && Math.abs(x) < 3) continue; seats(g, x, z, 1.8, 0.9, 2); }
    nameplate(g, L, "s", -5, 2.0, 0.55); put(R, L, "e", -16.5, () => board(R, 0, 1.7, 2.4, 1.2, "cork", 4));
    for (const z of [-15, -10, -5]) for (const x of [-5.5, 5.5]) g.lit(x, H, z, 3, 12);
  },

  gym(g) {
    const { R, t } = g, H = 9.5, L = { x0: -13, z0: -34, x1: 13, z1: 0 };
    const hi = [-29, -23, -17, -11, -5].map((z) => wo(z, 3.2, 2.4, 5.6));
    rect(R, { ...L, h: H, wall: { mat: t.key === "gothic" ? "brick" : "cmu", color: t.key === "gothic" ? "#b9694a" : "#e4e1d6" }, floor: { mat: "planks", color: "#c99a5e" }, ceil: { mat: "flat", color: "#d9d6cc" }, s: [DOOR], w: hi, e: hi });
    entrance(g, L);
    for (const s of "we") for (const z of [-29, -23, -17, -11, -5]) put(R, L, s, z, () => win(R, 3.2, 2.4, 5.6, { frame: "#8f9499", nx: 4, ny: 2 }));
    beams(R, -13, -34, 13, 0, H, 6, "z", 0.5, 0.25, "#6f7478"); beams(R, -13, -34, 13, 0, H - 0.5, 9, "x", 0.5, 0.18, "#6f7478");
    // court markings (15 × 28 m)
    const ln = (x0: number, z0: number, x1: number, z1: number, c: Col = "#f4f1e8") => rug(R, x0, z0, x1, z1, c, undefined, 0, "decal");
    const cx0 = -7.5, cx1 = 7.5, cz0 = -31.5, cz1 = -3.5;
    ln(cx0, cz0, cx1, cz0 + 0.08); ln(cx0, cz1 - 0.08, cx1, cz1); ln(cx0, cz0, cx0 + 0.08, cz1); ln(cx1 - 0.08, cz0, cx1, cz1); ln(cx0, -17.54, cx1, -17.46);
    for (const s of [0, 1]) { const z = s ? cz1 : cz0, d = s ? -1 : 1; rug(R, -2.45, Math.min(z, z + d * 5.8), 2.45, Math.max(z, z + d * 5.8), t.accent, "#f4f1e8", 0, "decal");
      R.b.at(0, 0, z - d * 1.2, s ? Math.PI : 0, () => { R.b.occ = false; R.b.color("#6f7478"); R.b.box(R.flat, -0.08, 3.4, -1.4, 0.08, 3.56, 1.2); R.b.box(R.flat, -0.08, 3.5, -1.4, 0.08, H, -1.24, "xXzZ");
        R.b.color("#f4f4f0"); R.b.box(R.flat, -0.9, 2.9, 1.2, 0.9, 3.95, 1.24); R.b.color("#d9541e"); R.b.at(0, 3.05, 1.47, 0, () => R.b.cyl(R.flat, 0, 0, 0, 0.23, 0.02, 12, { top: false, inside: false })); R.b.box(R.flat, -0.3, 3.05, 1.24, 0.3, 3.5, 1.245, "Z"); R.b.occ = true; }); }
    // bleachers on the east side
    for (let i = 0; i < 5; i++) { R.b.color(i % 2 ? "#8a6a45" : "#9a7650"); R.b.box(R.mat("grain"), 8.6 + i * 0.85, 0, -30, 9.45 + i * 0.85, 0.45 + i * 0.42, -4, "xYzZ"); R.space.floor(8.6 + i * 0.85, -30, 9.45 + i * 0.85, -4, 0.45 + i * 0.42); }
    put(R, L, "n", 0, () => { R.b.color("#22262a"); R.b.box(R.flat, -2.2, 5.2, 0, 2.2, 7, 0.2, "xXyYZ"); plaque(R, [["HOME        GUEST", 0.6], ["00    12:00    00", 1.3]], 0, 6.1, 1.3, { font: "sans", bold: true, px: 50, ink: "#ffb43a", bg: "#15181b" }, null); });
    nameplate(g, L, "s", -5.5, 2.1, 0.6); put(R, L, "s", 5.5, () => bench(R, 3, t.wood));
    for (const z of [-28, -17.5, -7]) for (const x of [-6.5, 6.5]) pendant(R, x, H - 0.6, z, 0.6, "shade", 9, 20, "#fff1dc", "#6f7478");
  },

  chapel(g) {
    const { R } = g, t = { ...g.t, arch: 0.8, leaded: true }, H = 9, L = { x0: -6.5, z0: -26, x1: 6.5, z1: 0 }, gg = { ...g, t };
    const zs = [-21.5, -17, -12.5, -8, -3.5], side = zs.map((z) => wo(z, 1.5, 4.4, 2.2));
    rect(R, { ...L, h: H, wall: { mat: "concrete", color: "#e6dcc8" }, dado: { h: 1.6, mat: "grain", color: "#5e3f27" }, floor: { mat: "tile", color: "#a8695a" }, ceil: { mat: "grain", color: "#6b4a30" }, s: [DOOR], w: side, e: side, n: [wo(0, 3.2, 5.4, 2.4)] });
    entrance(gg, L);
    const tints: [number, number, number][] = [[1, 0.75, 0.5], [0.6, 0.8, 1.1], [1, 0.9, 0.55], [0.75, 1, 0.7], [1.05, 0.65, 0.6]];
    zs.forEach((z, i) => { for (const s of "we") put(R, L, s, z, () => win(R, 1.5, 4.4, 2.2, { arch: 1.1, leaded: true, wall: { mat: "concrete", color: "#e6dcc8" }, tint: tints[(i + (s === "w" ? 0 : 2)) % 5], frame: "#8a8272", k: 0.8 })); });
    put(R, L, "n", 0, () => win(R, 3.2, 5.4, 2.4, { arch: 2.2, leaded: true, wall: { mat: "concrete", color: "#e6dcc8" }, tint: [1, 0.85, 0.7], frame: "#8a8272", nx: 3, k: 0.8 }));
    beams(R, -6.5, -26, 6.5, 0, H, 6, "x", 0.5, 0.3, "#3f2b1c");
    rug(R, -0.9, -21, 0.9, -1.5, "#7a2e26", "#c9a35a");
    for (let i = 0; i < 9; i++) for (const sx of [-1, 1]) R.b.at(sx * 3.5, 0, -4.5 - i * 1.7, 0, () => bench(R, 4.6, "#5e3f27"));
    // chancel dais
    R.b.color("#8a7a66"); R.b.box(R.mat("limestone"), -6.5, 0, -26, 6.5, 0.3, -22, "YZ"); R.b.box(R.flat, -3, 0, -22, 3, 0.15, -21.6, "YZxX"); R.space.floor(-6.5, -26, 6.5, -22, 0.3); R.space.floor(-3, -22, 3, -21.6, 0.15);
    R.b.at(0, 0.3, -24.2, 0, () => table(R, 2.4, 0.9, 0.95, "#5e3f27", { solid: true, top: "#efe9da" })); R.b.at(-3.6, 0.3, -22.8, 0, () => table(R, 0.6, 0.5, 1.15, "#5e3f27", { solid: true }));
    nameplate(gg, L, "s", -4, 2.0, 0.5);
    for (const z of [-19, -12, -5]) for (const x of [-3.4, 3.4]) pendant(R, x, H, z, 3.6, "lantern", 3.2, 12);
  },

  house(g) {
    const { R, t } = g, H = 2.9, L = { x0: -5, z0: -9, x1: 5, z1: 0 }, S = { x0: 5.3, z0: -9, x1: 6.7, z1: 0 };
    rect(R, { ...L, h: H, wall: t.wall, dado: t.dado, floor: t.floor, ceil: t.ceil, s: [{ u: 0, w: 1.3, y1: 2.2 }, wo(-3, 1.4, 1.5, 0.9), wo(3, 1.4, 1.5, 0.9)], n: [wo(-2.5, 1.4, 1.5, 0.9), wo(2.5, 1.4, 1.5, 0.9)], e: [{ u: -1.4, w: 1.3, y1: 2.2, r: 0.15 }] });
    put(R, L, "s", 0, () => door(R, 1.3, 2.2, { exit: true, color: "#3d5a4c", frame: t.trim })); R.exit([0, 0, -0.8], "Exit to campus");
    for (const x of [-3, 3]) put(R, L, "s", x, () => win(R, 1.4, 1.5, 0.9, { ny: 2 })); for (const x of [-2.5, 2.5]) put(R, L, "n", x, () => win(R, 1.4, 1.5, 0.9, { ny: 2 }));
    put(R, L, "w", -3.2, () => fireplace(R, 1.9, 1.3, { mat: "brick", color: "#a85a40" }));
    rug(R, -4, -5.2, -0.6, -1.3, t.accent, "#d9c9a0");
    R.b.at(-0.9, 0, -3.2, -Math.PI / 2, () => sofa(R, 2.1, t.seat)); R.b.at(-3, 0, -5.4, 0, () => sofa(R, 1, t.seat)); R.b.at(-2.6, 0, -3.2, 0, () => table(R, 0.7, 1.1, 0.42, t.wood));
    put(R, L, "w", -7.3, () => bookcase(R, 2.2, 2.1, 0.3, t.wood));
    seats(g, 1.8, -6.8, 2, 1, 2);
    put(R, L, "n", 0, () => plaque(R, g.nameLines, 0, 1.75, 0.42, { ...t.sign, px: 44, border: t.sign.ink }));
    put(R, L, "e", -5.5, () => board(R, 0, 1.6, 1.6, 1.0, "cork", 2));
    pendant(R, -2.4, H, -3.3, 0.5, "shade", 1.9, 7); pendant(R, 1.8, H, -6.8, 0.6, "shade", 1.9, 7);
    R.b.at(-4.4, 0, -0.8, 0, () => { table(R, 0.5, 0.5, 0.6, t.wood); deskLamp(R, 0, 0.6, 0, 0.6, "#d9c9a0"); });
    // stair hall
    sill(R, 5, -2.05, 5.3, -0.75, t.floor);
    rect(R, { ...S, h: 5.7, wall: t.wall, floor: t.floor, ceil: t.ceil, w: [{ u: -1.4, w: 1.3, y1: 2.2, r: 0.15 }], s: [wo(6, 0.8, 1.4, 3.2)] });
    put(R, S, "s", 6, () => win(R, 0.8, 1.4, 3.2, {}));
    R.b.at(6, 0, -2.3, 0, () => stair(R, 1.4, 2.9, 4.6, { color: "#8a5f3a", mat: "grain", rail: "#f1ece0", sides: "" }));
    R.b.color("#8a5f3a"); R.b.box(R.mat("grain"), 5.3, 2.7, -9, 6.7, 2.9, -6.9, "yYZ"); R.space.floor(5.3, -9, 6.7, -6.9, 2.9);
    put(R, { ...S, y: 2.9 }, "n", 6, () => door(R, 0.9, 2.05, { color: "#f1ece0", frame: t.trim, label: "Private" }));
    pendant(R, 6, 5.7, -4.5, 1.2, "globe", 1.6, 7);
  },

  utility(g) {
    const { R } = g, H = 5.2, L = { x0: -8, z0: -14, x1: 8, z1: 0 };
    rect(R, { ...L, h: H, wall: { mat: "cmu", color: "#cfd0c8" }, dado: { h: 1.2, mat: "cmu", color: "#7d8a86" }, floor: { mat: "concrete", color: "#8f908a" }, ceil: { mat: "flat", color: "#b9bab4" }, s: [{ u: 0, w: 1.9, y1: 2.4 }], w: [wo(-7, 2.4, 1.2, 3.4)], e: [wo(-7, 2.4, 1.2, 3.4)] });
    put(R, L, "s", 0, () => door(R, 1.9, 2.4, { exit: true, color: "#56606a", frame: "#3a3f44" })); R.exit([0, 0, -0.8], "Exit to campus");
    for (const s of "we") put(R, L, s, -7, () => win(R, 2.4, 1.2, 3.4, { frame: "#56606a", nx: 4, ny: 2 }));
    rug(R, -1.2, -12, -1.05, -1, "#d9b12a", undefined, 0, "decal"); rug(R, 1.05, -12, 1.2, -1, "#d9b12a", undefined, 0, "decal");
    // tanks, pipes, switchgear
    for (const [x, z, c] of [[-5, -10.5, "#3f7d6a"], [-5, -6.5, "#3f7d6a"], [-5, -2.8, "#b8862c"]] as [number, number, string][]) { R.b.color(c); R.b.cyl(R.flat, x, 0.3, z, 1.3, 2.6, 18); R.b.at(x, 2.9, z, 0, () => R.b.lathe(R.flat, [[1.3, 0], [1.1, 0.3], [0.6, 0.5], [0.02, 0.56]], 18)); R.b.color("#3a3f44"); R.b.cyl(R.flat, x, 0, z, 1.1, 0.3, 12, { top: false }); R.space.circle(x, z, 1.3, 0, 3.4);
      R.b.color("#9aa0a4"); R.b.tube(R.flat, [x, 3.4, z], [x, 4.3, z], 0.12, 8); }
    R.b.color("#9aa0a4"); R.b.tube(R.flat, [-5, 4.3, -13.9], [-5, 4.3, -0.1], 0.14, 8); R.b.color("#b5332e"); R.b.tube(R.flat, [-7.6, 4.6, -13.9], [-7.6, 4.6, -0.1], 0.09, 8); R.b.color("#2f6aa0"); R.b.tube(R.flat, [-7.9, 4.0, -7], [7.9, 4.0, -7], 0.11, 8); R.b.color("#d9b12a"); R.b.tube(R.flat, [-7.9, 4.5, -11], [7.9, 4.5, -11], 0.08, 8);
    for (let i = 0; i < 5; i++) put(R, L, "e", -3 - i * 1.3, () => { R.b.color("#7d8a86"); R.b.box(R.flat, -0.6, 0, 0, 0.6, 2.2, 0.7, "xXYZ"); R.b.color("#56606a"); R.b.box(R.flat, -0.5, 0.2, 0.7, 0.5, 2.0, 0.71, "Z");
      for (let k = 0; k < 3; k++) { R.b.glow(k === i % 3 ? [0.2, 1.6, 0.4] : [1.6, 0.9, 0.1]); R.b.box(R.flat, -0.3 + k * 0.25, 1.7, 0.71, -0.2 + k * 0.25, 1.8, 0.72, "Z"); R.b.glow(null); } });
    R.space.box(7.3, -8.9, 8, -2.3, 0, 2.2);
    R.b.at(4, 0, -12.6, 0, () => { counter(R, 2.4, 0.8, 0.9, "#56606a", "#8a6a45"); });
    put(R, L, "n", 0, () => plaque(R, [...g.nameLines, ["Plant room  ·  Authorized staff", 0.7]], 0, 2.1, 0.75, { font: "sans", px: 44, ink: "#1d1f21", bg: "#d9b12a", border: "#1d1f21" }, null));
    for (const z of [-11, -7, -3]) for (const x of [-2.5, 3.5]) pendant(R, x, H, z, 1.2, "shade", 2.6, 10, "#fff1dc", "#3a3f44");
  },
};
