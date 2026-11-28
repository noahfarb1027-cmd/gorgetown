/**
 * Generic interiors, generated per building from its real record: footprint → plan size and room count, storeys →
 * ceiling heights / galleries / directory, archetype + built year → era materials and fittings, places.json use →
 * room programme, wall/trim colours from styles.json. Layout templates (corridor, central hall, L, grand stair hall,
 * atrium, open hall, gallery enfilade) are chosen deterministically per building.
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { put, plaque, board, rug, bench, stair, railing, sofa as _sofa, table as _t, type Surf } from "../kit/parts";
import { cafeCounter, cafeTable, plant, painting, lectern, screen, lowTable, vitrine } from "../kit/furniture";
import { chair as chairP } from "../kit/parts";
import { Plan, T, signage, stairUp, colm, type Cell, type Box, type Side } from "./plan";
import { furnish, rake, frameFor, type Fx } from "./furnish";
import { makeProfile, hash, type Profile, type Use, type Template } from "./profile";

export type GenericKind = "academic" | "library" | "lab" | "residence" | "dining" | "gym" | "chapel" | "house" | "utility";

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

export const KIND_TITLE: Record<GenericKind, string> = { academic: "Main Lobby", library: "Reading Room", lab: "Laboratory Wing", residence: "Lounge", dining: "Dining Room", gym: "Gymnasium", chapel: "Chapel", house: "Front Room", utility: "Plant Room" };
export const USE_NAME: Record<Use, string> = { lobby: "Lobby", classroom: "Classroom", lecture: "Lecture Hall", seminar: "Seminar Room", lab: "Teaching Lab", computer: "Computer Lab", studio: "Design Studio", artstudio: "Studio", library: "Library", reading: "Reading Room", stacks: "Stacks", office: "Office", lounge: "Lounge", dorm: "Student Room", dining: "Dining Hall", cafe: "Café", gallery: "Gallery", chapel: "Chapel", gym: "Gymnasium", theatre: "Theatre", music: "Practice Room", store: "Store", clinic: "Reception", plant: "Plant Room", greenhouse: "Greenhouse" };
const TEMPLATES: Template[] = ["corridor", "hall", "atrium", "ell", "stairhall", "open", "enfilade"];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const BIG = new Set<Use>(["dining", "gym", "chapel", "theatre", "plant", "greenhouse"]);

export interface Out { spawn: [number, number, number]; title: string; after: () => void }
type Tpl = (pl: Plan) => Out;

/** Ceiling height of an ordinary storey (floor-to-floor minus structure). */
const ceilH = (P: Profile) => clamp(P.storeyH - 0.35, P.era === "house" ? 2.6 : 2.8, 5.2);
const grand = (P: Profile) => /gothic|beaux|victorian|deco|georgian|romanesque|tudor/.test(P.era);
const lobbyName = (P: Profile) => (/contemporary|brutalist|midcentury/.test(P.era) ? "Lobby" : P.era === "house" ? "Front Hall" : "Entrance Hall");

export function buildGeneric(c: Ctx, forced?: string): InteriorHandle {
  const kind = (forced && forced in KIND_TITLE ? forced : pickKind(c)) as GenericKind, P = makeProfile(c, kind);
  if (forced && (TEMPLATES as string[]).includes(forced)) P.template = forced as Template;
  const R = new Room({ id: `${c.rec.id}:${P.template}`, title: "", crumbs: [c.zone.toUpperCase(), c.name.toUpperCase()], quality: c.quality, bg: "#14110d",
    ambDay: P.primary === "plant" ? [0.22, 0.23, 0.24] : [0.36, 0.35, 0.33], ambNight: [0.05, 0.05, 0.065], exposure: 1, tess: 0.75, aoDist: 1.6 });
  roomNo = 0;
  const pl = new Plan(R, P), o = TPL[P.template](pl);
  pl.exterior(P.W, P.D);
  pl.render();
  o.after();
  R.o.title = o.title;
  const yr = P.year ? `Built ${P.year}.` : "";
  if (yr || c.facts?.blurb || c.facts?.use) R.fact(c.name, [yr, c.facts?.architect ? `Architect: ${c.facts.architect}.` : "", c.facts?.use ? `Today: ${c.facts.use}.` : "", c.facts?.blurb ?? ""].filter(Boolean).join(" "));
  const h = R.finish({ pos: o.spawn, ry: (((P.seed >>> 7) % 1000) / 1000 - 0.5) * 1.1 }); // each building's first view turns a little differently
  h.title = o.title;
  return h;
}

/** Title of the first room a generated interior opens into (cheap: no geometry). */
export function genericTitle(c: Ctx): string {
  const P = makeProfile(c, pickKind(c)), t = P.template;
  return t === "atrium" ? "Atrium" : t === "stairhall" ? "Stair Hall" : t === "open" ? USE_NAME[P.primary] : t === "enfilade" ? "Lobby" : t === "hall" ? (P.era === "house" || P.area < 260 ? "Front Hall" : P.era === "gothic" || P.era === "tudor" ? "Great Hall" : "Central Hall") : lobbyName(P);
}

// ───────────────────────── helpers ─────────────────────────
/** Room-scale uses for enterable rooms, primary first. */
function programme(P: Profile): Use[] {
  const lib = P.uses.includes("library"), u = P.uses.filter((x) => !BIG.has(x) && x !== "library" && x !== "gallery" && x !== "lobby" && !(lib && (x === "reading" || x === "stacks")));
  // the building's own subject leads (a music department with a music library: studios first, then the library)
  if (P.uses.includes("library")) { if (P.primary !== "library" && P.primary !== "reading" && u[0] === P.primary) u.splice(1, 0, "reading", "stacks"); else u.unshift("reading", "stacks"); }
  if (P.uses.includes("gallery")) u.unshift("gallery");
  if (P.primary === "music") u.splice(u.indexOf("music") + (u.includes("reading") ? 3 : 1), 0, "music"); // practice + rehearsal rooms
  if (P.uses.includes("dorm")) { const i = u.indexOf("lounge"); if (i >= 0) u.splice(i, 1); u.unshift("dorm"); u.push("lounge"); }
  return u.length ? u : ["office", "classroom"];
}
/** Name for a second room of the same use. */
const SECOND: Partial<Record<Use, string>> = { music: "Rehearsal Room", classroom: "Classroom", seminar: "Seminar Room", office: "Offices" };
/** A named library in the use text (e.g. "Sidney Cox Library of Music and Dance") names the reading room. */
function libName(P: Profile, use: Use): string | null {
  if (use !== "reading") return null;
  const d = P.depts.find((s) => /library/i.test(s) && s.length <= 44);
  return d ?? null;
}
let roomNo = 0;
function rooms(pl: Plan, boxes: Box[], h: number, first = 0): Cell[] {
  const prog = programme(pl.P), out: Cell[] = [];
  boxes.forEach((b, i) => {
    const use = prog[(i + first) % prog.length], again = prog.slice(0, (i + first) % prog.length).includes(use);
    const name = pl.P.uses.includes("dorm") && use === "dorm" ? "Student Room" : again && SECOND[use] ? SECOND[use]! : libName(pl.P, use) ?? USE_NAME[use];
    out.push(pl.cell(b, "room", use, h, { name, num: `1${String(10 + 2 * roomNo++).padStart(2, "0")}` }));
  });
  return out;
}
/** Link a room from a hall/corridor; lecture/theatre rooms become sunken rakes entered at the top. */
function enter(pl: Plan, from: Cell, room: Cell, u: number, w = 1.2, h = 2.25) {
  if (room.use === "lecture") {
    const sideV = Math.abs(room.z1 + T - from.z0) < 0.1 || Math.abs(from.z1 + T - room.z0) < 0.1, depth = sideV ? room.z1 - room.z0 : room.x1 - room.x0, width = sideV ? room.x1 - room.x0 : room.z1 - room.z0;
    const rows = clamp(Math.floor((depth - 1.6 - 3.4) / 0.95), 0, 8);
    if (rows >= 3 && width >= 6) { room.y = -(rows + 0) * 0.3; room.h += -room.y; (room as any).rows = rows;
      // door near a corner so the screen wall stays clear
      const [a, b] = sideV ? [room.x0, room.x1] : [room.z0, room.z1]; u = Math.min(b - 1.2, Math.max(a + 1.2, u < (a + b) / 2 ? a + 1.3 : b - 1.3));
      void width;
    } else room.use = "classroom", room.name = USE_NAME.classroom;
  }
  return pl.link(from, room, u, w, h, "door");
}
function furnishRooms(pl: Plan, cells: Cell[]) {
  for (const c of cells) {
    if ((c as any).rows) lectureHall(pl, c);
    else furnish(pl.R, pl.P, c);
    pl.lights(c);
  }
}
function lectureHall(pl: Plan, c: Cell) {
  const { R, P } = pl, F = frameFor(R, c), x: Fx = furnish(R, P, c, "none", F);
  const rows = (c as any).rows as number, rk = rake(x, rows, 0.3, { tablet: true, seat: P.theme.seat });
  F.wall("back", 0, () => screen(R, Math.min(5, F.w * 0.5), Math.min(2.4, c.h - 2.4), 1.6, "screen"));
  F.wall("back", F.w * 0.36, () => screen(R, 2.2, 1.2, 0.95, "chalk")); F.wall("back", -F.w * 0.36, () => screen(R, 2.2, 1.2, 0.95, "chalk"));
  F.put(-F.w * 0.18, -F.d + 1.6, 0.8, 0.7, 0, () => lectern(R, P.theme.wood), 0.1);
  F.put(F.w * 0.12, -F.d + 1.8, 2.4, 0.9, 0, () => _t(R, 2.2, 0.75, 0.9, P.theme.wood, { solid: true }), 0.1);
  F.seal();
  void rk;
}
/** Bays along a run [a,b] of width ~bw: returns [start,end] pairs separated by T. */
function bays(a: number, b: number, bw: number): [number, number][] {
  const n = Math.max(1, Math.round((b - a + T) / (bw + T))), w = (b - a - (n - 1) * T) / n, out: [number, number][] = [];
  for (let i = 0; i < n; i++) out.push([a + i * (w + T), a + i * (w + T) + w]);
  return out;
}
const mid = (p: [number, number]) => (p[0] + p[1]) / 2;
function lobbyDress(pl: Plan, L: Cell, o: { nameSide?: Side; dirSide?: Side } = {}) {
  const res = pl.P.uses.includes("dorm");
  furnish(pl.R, pl.P, L, res ? "lounge" : "lobby");
  signage(pl, L, o);
  pl.lights(L);
}

// ───────────────────────── templates ─────────────────────────
export const TPL: Record<Template, Tpl> = {
  /** Double-loaded corridor behind a central lobby. */
  corridor(pl) {
    const P = pl.P, W = P.W, sh = ceilH(P), lw = clamp(W * 0.3, 6.5, 12), ld = clamp(P.D * 0.38, 5.5, 9), cw = /midcentury|contemporary|brutalist/.test(P.era) ? 2.6 : 3.0;
    const rd = clamp(P.D - ld - cw - 2 * T, 5.5, 10), D = ld + cw + 2 * T + rd; P.D = D;
    const L = pl.cell({ x0: -lw / 2, z0: -ld, x1: lw / 2, z1: 0 }, "lobby", "lobby", grand(P) ? Math.min(sh * 1.45, 7.5) : sh + 0.4, { name: lobbyName(P) });
    const C = pl.cell({ x0: -W / 2, z0: -ld - T - cw, x1: W / 2, z1: -ld - T }, "corridor", "lobby", sh, { name: "Corridor" });
    // where the front door and the way on sit varies per building (not always door → straight-ahead opening)
    const off = lw / 2 - 1.7, mode = (P.seed >>> 5) % 4, eu = [0, 0, -off, off][mode], lu = [-off, off, 0, -off][mode];
    pl.entry(L, eu);
    pl.link(L, C, lu, lu === 0 ? Math.min(lw - 2.4, 3.0) : 2.0, Math.min(sh - 0.3, 3.0), P.theme.arch !== "none" ? "arch" : "open");
    const back = bays(-W / 2, W / 2, clamp(rd * 1.05, 5.5, 9)), zb: [number, number] = [-D, C.z0 - T];
    const order = back.map((b, i) => i).sort((i, j) => Math.abs(mid(back[i])) - Math.abs(mid(back[j])));
    const nBuilt = clamp(Math.round(P.area / 900) + 1, 2, 3);
    const built = order.slice(0, nBuilt), boxes: Box[] = built.map((i) => ({ x0: back[i][0], x1: back[i][1], z0: zb[0], z1: zb[1] }));
    const fw = W / 2 - lw / 2 - T, front: Box[] = fw >= 3.6 ? [{ x0: -W / 2, x1: -lw / 2 - T, z0: -ld, z1: 0 }, { x0: lw / 2 + T, x1: W / 2, z0: -ld, z1: 0 }] : [];
    const R1 = rooms(pl, [...boxes, ...front], sh);
    R1.forEach((r) => enter(pl, C, r, (r.x0 + r.x1) / 2));
    back.forEach((b, i) => { if (!built.includes(i)) pl.closed(C, "n", mid(b), i === 0 || i === back.length - 1 ? (i === 0 ? "Stair A" : "Stair B") : `1${30 + i * 2}`); });
    return { spawn: [eu, 0, -2.6], title: lobbyName(P), after: () => { lobbyDress(pl, L); furnish(pl.R, P, C, "corridor"); pl.lights(C, undefined, 2.0, 4.5); furnishRooms(pl, R1); } };
  },

  /** Tall central hall with rooms off both sides, gallery + stair at the far end. */
  hall(pl) {
    const P = pl.P, sh = ceilH(P), small = P.era === "house" || P.area < 260;
    const hw = small ? 3.4 : clamp(P.W * 0.36, 8, 13), zw = clamp((P.W - hw) / 2 - T, small ? 3.6 : 4.5, 9), W = hw + 2 * (zw + T); P.W = W;
    const D = Math.max(P.D, small ? 8 : 12); P.D = D;
    const hh = small ? sh * 2 + 0.3 : Math.min(sh * 2 + 0.3, 11);
    const H = pl.cell({ x0: -hw / 2, z0: -D, x1: hw / 2, z1: 0 }, "hall", "lobby", hh, { name: small ? "Front Hall" : P.era === "gothic" || P.era === "tudor" ? "Great Hall" : "Central Hall" });
    pl.entry(H, 0, small ? 1.3 : 1.9, small ? 2.2 : 2.4);
    const zs: [number, number][] = [[-D, -D / 2 - T / 2], [-D / 2 + T / 2, 0]];
    const boxes: Box[] = [];
    for (const s of [-1, 1]) for (const z of zs) boxes.push(s < 0 ? { x0: -W / 2, x1: -hw / 2 - T, z0: z[0], z1: z[1] } : { x0: hw / 2 + T, x1: W / 2, z0: z[0], z1: z[1] });
    const R1 = rooms(pl, boxes, sh);
    // stair on the west side of the hall rising to a gallery across the back
    const gd = small ? 1.6 : 2.4, rise = sh + 0.3, run = rise * 1.62, sw = small ? 1.1 : 1.6, zStart = -D + gd + run;
    const stairOk = zStart < -1.2;
    R1.forEach((r) => { const zc = (r.z0 + r.z1) / 2, west = r.x1 < 0; let u = zc; if (west && stairOk) u = Math.max(zc, zStart + 1.8); if (west && u > r.z1 - 0.8) { pl.closed(H, "w", zc, `${r.num}`); r.built = false; return; } enter(pl, H, r, Math.min(r.z1 - 0.9, u), small ? 0.95 : 1.2); });
    const live = R1.filter((r) => r.built !== false);
    pl.cells = pl.cells.filter((c) => c.built !== false);
    return { spawn: [0, 0, -2.6], title: H.name, after: () => {
      if (stairOk) {
        const sx = -hw / 2 + sw / 2 + 0.05; stairUp(pl, H, sx, zStart, sw, rise);
        pl.gallery({ x0: -hw / 2, z0: -D, x1: hw / 2, z1: -D + gd }, rise, [[-hw / 2 + sw + 0.1, -D + gd, hw / 2, -D + gd]], small ? [] : [[hw / 2 - 0.4, -D + gd - 0.3], [0, -D + gd - 0.3]]);
        for (const u of small ? [hw / 4] : [-hw / 4, hw / 4]) pl.closed(H, "n", u, small ? "Private" : `2${10 + Math.round(u + 9)}`, rise);
      }
      if (!small && P.theme.columns !== "none") for (let z = -gd - 4; z > -D + gd + 1; z -= 4.2) for (const s of [-1, 1]) if (!(s < 0 && z > zStart - run - 1 && z < zStart + 1)) colm(pl.R, P, s * (hw / 2 - 1.3), z, hh - 0.3);
      lobbyDress(pl, H, { nameSide: "n", dirSide: "e" });
      furnishRooms(pl, live);
    } };
  },

  /** L-plan: lobby at the corner, corridor back along the west wing then east along the rear wing. */
  ell(pl) {
    const P = pl.P, sh = ceilH(P), cw = 2.8, lw = clamp(P.W * 0.32, 7, 11), ld = clamp(P.D * 0.35, 5.5, 8);
    const W = Math.max(P.W, lw + 14), D = Math.max(P.D, ld + 16); P.W = W; P.D = D;
    const L = pl.cell({ x0: -W / 2, z0: -ld, x1: -W / 2 + lw, z1: 0 }, "lobby", "lobby", grand(P) ? sh * 1.4 : sh + 0.4, { name: lobbyName(P) });
    const cx = -W / 2 + lw / 2, C1 = pl.cell({ x0: cx - cw / 2, z0: -D, x1: cx + cw / 2, z1: -ld - T }, "corridor", "lobby", sh, { name: "Corridor" });
    const C2 = pl.cell({ x0: cx + cw / 2 + T, z0: -D, x1: W / 2, z1: -D + cw }, "corridor", "lobby", sh, { name: "Corridor" });
    const eo = [0, -1, 1][(P.seed >>> 11) % 3] * (lw / 2 - 1.6), eu = cx + eo; // front door not always on the corridor axis
    pl.entry(L, eu);
    pl.link(L, C1, cx, cw - 0.4, sh - 0.4, P.theme.arch !== "none" ? "arch" : "open");
    pl.link(C1, C2, -D + cw / 2, cw - 0.4, sh - 0.4, "open");
    const rd = clamp(D * 0.3, 5.5, 8.5);
    const wing = bays(C2.x0, W / 2, 7);
    const boxes: Box[] = [];
    const r2 = wing.slice(0, 2).map((b) => ({ x0: b[0], x1: b[1], z0: C2.z1 + T, z1: C2.z1 + T + rd }));
    boxes.push(...r2);
    const westW = C1.x0 - T - (-W / 2), r1: Box[] = westW >= 3.6 ? [{ x0: -W / 2, x1: C1.x0 - T, z0: -D + cw + T, z1: -ld - T - 0.0 }] : [];
    boxes.push(...r1);
    const eastBox: Box = { x0: C1.x1 + T, x1: C1.x1 + T + clamp(rd, 5, 7), z0: C2.z1 + T + rd + T, z1: -ld - T };
    if (eastBox.z1 - eastBox.z0 > 4) boxes.push(eastBox);
    const R1 = rooms(pl, boxes, sh);
    R1.forEach((r) => { if (r.z0 > C2.z1) { if (Math.abs(r.z0 - (C2.z1 + T)) < 0.05) enter(pl, C2, r, (r.x0 + r.x1) / 2); else enter(pl, C1, r, (r.z0 + r.z1) / 2); } else enter(pl, C1, r, (r.z0 + r.z1) / 2); });
    wing.slice(2).forEach((b, i) => pl.closed(C2, "s", mid(b), i === wing.length - 3 ? "Stair B" : `1${50 + i * 2}`));
    return { spawn: [eu, 0, -2.6], title: lobbyName(P), after: () => { lobbyDress(pl, L, { nameSide: "n", dirSide: "e" }); for (const C of [C1, C2]) { furnish(pl.R, P, C, "corridor"); pl.lights(C, undefined, 2.0, 4.5); } furnishRooms(pl, R1); } };
  },

  /** Grand stair hall: central flight to a landing gallery, side galleries, rooms under them. */
  stairhall(pl) {
    const P = pl.P, sh = ceilH(P), rise = sh + 0.3, run = rise * 1.62, sw = clamp(P.W * 0.42, 10, 15), sd = Math.max(clamp(P.D * 0.62, 11, 16), run + 2.6 + 3.2);
    const zw = clamp((P.W - sw) / 2 - T, 4.5, 8), W = sw + 2 * (zw + T), D = Math.max(P.D, sd + 6.5); P.W = W; P.D = D;
    const S = pl.cell({ x0: -sw / 2, z0: -sd, x1: sw / 2, z1: 0 }, "hall", "lobby", rise + sh + 0.6, { name: "Stair Hall" });
    pl.entry(S, 0);
    const zs: [number, number][] = [[-sd, -sd / 2 - T / 2], [-sd / 2 + T / 2, 0]], boxes: Box[] = [];
    for (const s of [-1, 1]) for (const z of zs) boxes.push(s < 0 ? { x0: -W / 2, x1: -sw / 2 - T, z0: z[0], z1: z[1] } : { x0: sw / 2 + T, x1: W / 2, z0: z[0], z1: z[1] });
    const backBays = bays(-sw / 2, sw / 2, 7).map((b) => ({ x0: b[0], x1: b[1], z0: -D, z1: -sd - T }));
    const R1 = rooms(pl, [...boxes, backBays[0]], sh);
    R1.forEach((r) => { if (r.z1 <= -sd) enter(pl, S, r, Math.max(r.x0 + 1, -sw / 2 + 1.2), 1.3, 2.4); else enter(pl, S, r, (r.z0 + r.z1) / 2, 1.3, 2.4); });
    const gd = 2.4, gs = 2.0, fw = 3.0;
    return { spawn: [0, 0, -2.6], title: "Stair Hall", after: () => {
      stairUp(pl, S, 0, -sd + gd + run, fw, rise);
      pl.gallery({ x0: -sw / 2, z0: -sd, x1: sw / 2, z1: -sd + gd }, rise, [[-sw / 2 + gs, -sd + gd, -fw / 2 - 0.05, -sd + gd], [fw / 2 + 0.05, -sd + gd, sw / 2 - gs, -sd + gd]], [[-fw / 2 - 1.5, -sd + gd - 0.3], [fw / 2 + 1.5, -sd + gd - 0.3]]);
      for (const s of [-1, 1]) { const x0 = s < 0 ? -sw / 2 : sw / 2 - gs, x1 = x0 + gs, xe = s < 0 ? x1 : x0;
        pl.gallery({ x0, z0: -sd + gd, x1, z1: -2.0 }, rise, [[xe, -sd + gd, xe, -2.0], [x0, -2.0, x1, -2.0]], [[xe - s * 0.3, -sd / 2], [xe - s * 0.3, -2.3]]);
        pl.closed(S, s < 0 ? "w" : "e", -sd * 0.45, `2${s < 0 ? 12 : 14}`, rise); }
      pl.closed(S, "n", sw / 2 - 2.2, "220", rise); pl.closed(S, "n", -sw / 2 + 2.2, "218", rise);
      lobbyDress(pl, S, { nameSide: "s", dirSide: "s" });
      // skylight / lantern over the stair
      const R = pl.R, y = S.h; R.b.glow([1.5, 1.7, 2.0], [0.04, 0.05, 0.1]); R.b.box(R.flat, -2.2, y - 0.02, -sd / 2 - 2.2, 2.2, y - 0.01, -sd / 2 + 2.2, "y"); R.b.glow(null); R.daylight([0, y - 0.1, -sd / 2], [0, -1, 0], 4.4, 4.4, 0.9, false);
      R.b.color(P.theme.trim); for (let i = 0; i <= 4; i++) { R.b.box(R.flat, -2.2 + i * 1.1 - 0.04, y - 0.12, -sd / 2 - 2.2, -2.2 + i * 1.1 + 0.04, y - 0.02, -sd / 2 + 2.2, "yxX"); }
      furnishRooms(pl, R1);
    } };
  },

  /**
   * Atrium: a tall top-lit space with galleries, an open stair and a floor programme. What varies per building
   * (seeded by its name, driven by its data): proportions (footprint → width/depth factors), number of levels
   * (storeys), gallery layout (U on three sides / L / back only, with or without a bridge), stair position and
   * form (side flight left or right, or a central flight to the back gallery), roof (flat glass grid, pitched glass,
   * glass barrel vault, or a solid roof with clerestory bands), wall and floor materials, and what fills the floor.
   */
  atrium(pl) {
    const P = pl.P, h0 = hash(P.name), pick = <T,>(arr: T[], sh: number) => arr[(h0 >>> sh) % arr.length];
    const modern = /midcentury|brutalist|contemporary/.test(P.era);
    const sh = clamp(ceilH(P), 3.4, 4.6), levels = clamp(P.floors, 2, 4), run = sh * 1.62;
    const fw = pick([0.5, 0.58, 0.66, 0.72], 3), fd = pick([0.58, 0.7, 0.82], 7);
    const aw = clamp(P.W * fw, 12, 22), ad = Math.max(clamp(P.D * fd, 12, 22), run + 2.6 + 4);
    const layout = levels <= 2 ? pick(["U", "L", "back"] as const, 11) : pick(["U", "L", "back", "U"] as const, 11);
    const stairAt = pick(["right", "left", "centre"] as const, 15), m = stairAt === "left" ? -1 : 1;
    const roof = pick(modern ? ["grid", "gable", "clere", "barrel"] : ["gable", "barrel", "grid", "clere"], 19) as "grid" | "gable" | "clere" | "barrel";
    const wallK = pick(modern ? ["theme", "concrete", "white", "slats"] : ["theme", "brick", "white", "theme"], 23);
    const zw = clamp((P.W - aw) / 2 - T, 4.5, 9), W = aw + 2 * (zw + T), D = Math.max(P.D, ad + 6.5); P.W = W; P.D = D;
    pl.R.b.tess = Math.max(pl.R.b.tess, pl.R.o.quality === "low" ? 1.6 : 1.05); // big plain surfaces: coarser bake mesh
    const wall: Surf | undefined = wallK === "concrete" ? { mat: "boardform", color: "#cfcbc3" } : wallK === "white" ? { mat: "flat", color: "#f1efe9" } : wallK === "brick" ? { mat: "brick", color: "#a5563e" } : wallK === "slats" ? { mat: "slats", color: "#c9a271" } : undefined;
    const floor: Surf = pick([P.theme.floor, { mat: "terrazzo", color: "#cdc5b3" }, { mat: "tileBig", color: "#d6d2c8" }, { mat: "planks", color: "#b08a5a" }], 27);
    const A = pl.cell({ x0: -aw / 2, z0: -ad, x1: aw / 2, z1: 0 }, "atrium", "lobby", levels * sh + 0.6, { name: "Atrium", ceil: roof === "clere" ? { mat: "flat", color: "#f1efe9" } : null, ceilFeature: roof === "clere" ? "plain" : "glass", floor, ...(wall ? { wall, dado: null } : {}) });
    pl.entry(A, 0, 2.4, 2.6);
    const zs: [number, number][] = [[-ad, -ad / 2 - T / 2], [-ad / 2 + T / 2, 0]], boxes: Box[] = [];
    for (const z of zs) boxes.push({ x0: aw / 2 + T, x1: W / 2, z0: z[0], z1: z[1] });
    boxes.push({ x0: -W / 2, x1: -aw / 2 - T, z0: zs[0][0], z1: zs[0][1] });
    const R1 = rooms(pl, boxes.slice(0, levels >= 3 ? 2 : 3), sh);
    R1.forEach((r) => { if (r.z1 <= -ad) enter(pl, A, r, (r.x0 + r.x1) / 2, 1.8, 2.5); else enter(pl, A, r, (r.z0 + r.z1) / 2, 1.8, 2.5); });
    pl.links.forEach((L) => { if (L.a === A || L.b === A) L.kind = "glass"; });
    return { spawn: [stairAt === "centre" ? -aw * 0.18 : -m * aw * 0.12, 0, -2.8], title: "Atrium", after: () => {
      const R = pl.R, b = R.b, gd = pick([2.2, 2.6, 3.0], 31), gs = 2.4, zg = -ad + gd, top = levels - 1;
      const sw = 1.2, sideOf = (k: number) => (k % 2 ? -m : m), flightX = (s: number) => s * (aw / 2 - sw / 2);
      const strip = (s: number): [number, number] => (s < 0 ? [-aw / 2, -aw / 2 + gs] : [aw / 2 - gs, aw / 2]);
      // ground flight: a side flight hugging the gallery edge, or a broad central flight to the back gallery
      const cw = stairAt === "centre" ? 2.6 : 1.7, sx = stairAt === "centre" ? 0 : m * (aw / 2 - (layout === "back" ? cw / 2 : gs + 1.1)), zStart = zg + run;
      stairUp(pl, A, sx, zStart, cw, sh);
      const side1 = layout === "U" ? [-1, 1] : layout === "L" ? [m] : [];
      // the flight from level k to k+1 climbs along a side gallery at level k (U: alternating sides; L: its own side
      // first; back: the side away from the ground flight), so L / back layouts gain a side gallery where it starts
      const flightSide = (k: number) => (layout === "L" ? (k % 2 ? m : -m) : sideOf(k));
      const sides = (k: number): number[] => {
        const out = layout !== "U" ? (k === 1 ? side1.slice() : []) : k === 1 ? [-1, 1] : k < top ? [sideOf(k)] : [];
        if (layout !== "U" && k < top && !out.includes(flightSide(k))) out.push(flightSide(k));
        return out;
      };
      const backRails = (k: number): [number, number, number, number][] => {
        const gaps: [number, number][] = k === 1 ? [[sx - cw / 2 - 0.1, sx + cw / 2 + 0.1]] : [];
        for (const s of sides(k)) gaps.push(strip(s));
        if (k >= 2) { const fx = flightX(flightSide(k - 1)); gaps.push([fx - sw / 2 - 0.12, fx + sw / 2 + 0.12]); }
        gaps.sort((a, c) => a[0] - c[0]);
        const out: [number, number, number, number][] = []; let x = -aw / 2;
        for (const [a, c] of gaps) { if (a - x > 0.2) out.push([x, zg, a, zg]); x = Math.max(x, c); }
        if (aw / 2 - x > 0.2) out.push([x, zg, aw / 2, zg]);
        return out;
      };
      for (let k = 1; k < levels; k++) {
        const y = k * sh;
        pl.gallery({ x0: -aw / 2, z0: -ad, x1: aw / 2, z1: zg }, y, backRails(k), k === 1 ? [[-aw / 4, zg - 0.3], [aw / 4, zg - 0.3]].filter(([cx]) => Math.abs(cx - sx) > cw / 2 + 0.5) as [number, number][] : []);
        for (let u = -aw / 2 + 2; u < aw / 2 - 1.5; u += 4.6) pl.closed(A, "n", u, `${k + 1}${10 + Math.round(u + aw)}`, y);
      }
      // side galleries + (U) the upper flights climbing along them
      const y1 = sh, zb = Math.min(-2.8 - 1.2, zStart + 2.2), bridge = layout === "U" ? zb < -3 : false;
      for (let k = 1; k < levels; k++) for (const s of sides(k)) {
        const yk = k * sh, [x0, x1] = strip(s), xe = s < 0 ? x1 : x0;
        const rails: [number, number, number, number][] = k === 1 && bridge ? [[xe, zg, xe, zb - 1.1], [xe, zb + 1.1, xe, -2.4]] : [[xe, zg, xe, -2.4]]; rails.push([x0, -2.4, x1, -2.4]);
        const higher = sides(k + 1).includes(s);
        pl.gallery({ x0, z0: zg, x1, z1: -2.4 }, yk, rails, higher ? [] : [[xe - s * 0.3, (zg - 2.4) / 2]]);
        if (k < top && s === flightSide(k)) R.b.at(flightX(s), yk, zg + run, 0, () => stair(R, sw, sh, run, { color: P.theme.stair.color, mat: P.theme.stair.mat, rail: P.theme.metal, sides: "lr" }));
      }
      if (bridge) pl.gallery({ x0: -aw / 2 + gs, z0: zb - 1.1, x1: aw / 2 - gs, z1: zb + 1.1 }, y1, [[-aw / 2 + gs, zb - 1.1, aw / 2 - gs, zb - 1.1], [-aw / 2 + gs, zb + 1.1, aw / 2 - gs, zb + 1.1]]);
      // a decorative bridge across the void higher up (L / back layouts with ≥ 3 levels)
      if (layout !== "U" && levels >= 3 && Math.abs(-ad * 0.55 - (zg + run / 2)) > run / 2 + 1.6) { const yb = 2 * sh, zz = -ad * 0.55; b.color(P.theme.era === "contemporary" ? "#f1f0ec" : P.theme.wood); b.box(R.mat("concrete"), -aw / 2, yb - 0.4, zz - 1.0, aw / 2, yb, zz + 1.0, "yxXzZ"); for (const s of [-1, 1]) R.b.at(0, 0, zz + s * 1.0, 0, () => railing(R, -aw / 2, aw / 2, yb, { color: P.theme.metal, collide: false })); }
      // roof
      const yr = A.h, sky = (): void => { b.glow([1.45, 1.62, 1.9], [0.035, 0.05, 0.1]); };
      const frame = P.theme.era === "contemporary" ? "#e9e9e6" : "#8f8b83";
      if (roof === "grid") {
        sky(); b.box(R.flat, -aw / 2, yr - 0.01, -ad, aw / 2, yr, 0, "y"); b.glow(null);
        b.color(frame); for (let x = -aw / 2; x <= aw / 2 + 0.01; x += aw / 6) b.box(R.flat, x - 0.08, yr - 0.5, -ad, x + 0.08, yr, 0, "yxX"); for (let z = -ad; z <= 0.01; z += ad / 5) b.box(R.flat, -aw / 2, yr - 0.3, z - 0.06, aw / 2, yr, z + 0.06, "yzZ");
      } else if (roof === "gable") {
        const rise = aw * 0.22; b.color(A.wall?.color ?? P.theme.hallWall.color); b.tri(R.mat(A.wall?.mat ?? P.theme.hallWall.mat), [-aw / 2, yr, -ad], [aw / 2, yr, -ad], [0, yr + rise, -ad]); b.tri(R.mat(A.wall?.mat ?? P.theme.hallWall.mat), [aw / 2, yr, 0], [-aw / 2, yr, 0], [0, yr + rise, 0]);
        sky(); b.quad(R.flat, [-aw / 2, yr, 0], [-aw / 2, yr, -ad], [0, yr + rise, -ad], [0, yr + rise, 0], undefined, 99); b.quad(R.flat, [aw / 2, yr, -ad], [aw / 2, yr, 0], [0, yr + rise, 0], [0, yr + rise, -ad], undefined, 99); b.glow(null);
        b.color(frame); for (let z = -ad; z <= 0.01; z += ad / Math.round(ad / 2.4)) for (const s of [-1, 1]) b.beam(R.flat, [s * aw / 2, yr - 0.1, z], [0, yr + rise - 0.1, z], 0.1, 0.2);
      } else if (roof === "barrel") {
        const rise = aw * 0.28, n = 14; b.color(A.wall?.color ?? P.theme.hallWall.color);
        const arc = (i: number): [number, number] => { const a = Math.PI * (1 - i / n); return [Math.cos(a) * aw / 2, yr + Math.sin(a) * rise]; };
        for (const zz of [-ad, 0]) for (let i = 0; i < n; i++) { const [xa, ya] = arc(i), [xb, yb] = arc(i + 1); if (zz < 0) b.tri(R.mat(A.wall?.mat ?? "flat"), [xa, yr, zz], [xb, yr, zz], [xb, yb, zz]), b.tri(R.mat(A.wall?.mat ?? "flat"), [xa, yr, zz], [xb, yb, zz], [xa, ya, zz]); else b.tri(R.mat(A.wall?.mat ?? "flat"), [xb, yr, zz], [xa, yr, zz], [xb, yb, zz]), b.tri(R.mat(A.wall?.mat ?? "flat"), [xb, yb, zz], [xa, yr, zz], [xa, ya, zz]); }
        sky(); b.grid(R.flat, n, 1, (u, v) => { const a = Math.PI * (1 - u), x = Math.cos(a) * aw / 2, y = yr + Math.sin(a) * rise; return [x, y, -ad * v, -Math.cos(a), -Math.sin(a), 0]; }, true); b.glow(null);
        b.color(frame); for (let z = -ad; z <= 0.01; z += ad / Math.round(ad / 3)) for (let i = 0; i < n; i++) { const [xa, ya] = arc(i), [xb, yb] = arc(i + 1); b.beam(R.flat, [xa, ya - 0.1, z], [xb, yb - 0.1, z], 0.12, 0.18); }
      } else {
        // solid roof: a long skylight strip down the middle, clerestory bands high on the side walls
        sky(); b.box(R.flat, -aw * 0.18, yr - 0.02, -ad + 1, aw * 0.18, yr - 0.01, -1, "y"); b.glow(null);
        b.color(frame); for (let z = -ad + 1; z <= -1 + 0.01; z += (ad - 2) / 6) b.box(R.flat, -aw * 0.18, yr - 0.35, z - 0.05, aw * 0.18, yr - 0.02, z + 0.05, "yzZ");
        for (const s of [-1, 1]) for (let z = -ad + 1.2; z < -1.2; z += 2.4) put(R, A, s < 0 ? "w" : "e", z, () => { b.glow([1.45, 1.62, 1.9], [0.035, 0.05, 0.1]); b.box(R.flat, -0.9, yr - 1.9, 0.02, 0.9, yr - 0.5, 0.03, "Z"); b.glow(null); });
      }
      const lit = roof === "clere" ? 0.4 : 0.55, nx = 3, nz = 2;
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) R.daylight([-aw / 3 + (i * aw) / 3, yr - 0.2, -ad * 0.25 - (j * ad) / 2], [0, -1, 0], (roof === "clere" ? aw * 0.36 : aw) / 3, ad / 2, lit, false);
      signage(pl, A, { nameSide: "s", dirSide: stairAt === "left" ? "e" : "w" });
      // what fills the atrium floor varies per building: a café, rows of study tables, or lounge seating around displays
      const F = frameFor(R, A), x = furnish(R, P, A, "none", F), mode = P.uses.includes("cafe") ? 0 : (h0 >>> 4) % 3, cside = -m;
      if (mode === 0) {
        F.put(cside * (F.w / 2 - 3.4), -F.d + gd + 2.2, 4.4, 2.0, 0, () => cafeCounter(R, 4.2, P.cafe ?? "Café", ["Coffee  ·  Tea  ·  Pastries", "Soup  ·  Salads  ·  Sandwiches"], { body: P.theme.wood as string }), 0.6);
        for (let zz = -F.d + gd + 5; zz < -3.5; zz += 2.3) for (let k = 0; k < 3; k++) { const xx = cside * (F.w / 2 - 1.6 - k * 2.3); F.put(xx, zz, 1.75, 1.75, 0, () => cafeTable(R, "#e9e4d8", P.theme.seat, 2, xx * 3 + zz), 0); }
        F.put(-cside * F.w * 0.18, -F.d * 0.45, 2.4, 0.9, 0, () => _sofa(R, 2.2, P.theme.seat), 0.5);
      } else if (mode === 1) {
        for (let zz = -4; zz > -F.d + gd + 2.5; zz -= 3.0) for (const xx of [-F.w * 0.25, F.w * 0.12]) F.put(xx, zz, 3.4, 2.0, 0, () => { _t(R, 3.0, 1.0, 0.75, P.theme.wood); for (const q of [-1, 1]) { R.b.at(q, 0, -0.8, 0, () => chairP(R, P.theme.wood, P.theme.seat)); R.b.at(q, 0, 0.8, Math.PI, () => chairP(R, P.theme.wood, P.theme.seat)); } }, 0.4);
      } else {
        for (const [px, pz] of [[-F.w * 0.22, -F.d * 0.35], [F.w * 0.1, -F.d * 0.6]] as [number, number][]) { F.put(px, pz - 1.2, 2.4, 0.9, 0, () => _sofa(R, 2.2, P.theme.seat), 0.3); F.put(px, pz, 1.2, 0.6, 0, () => lowTable(R, 1.1, 0.55, P.theme.wood), 0.3); F.put(px, pz + 1.2, 2.4, 0.9, Math.PI, () => _sofa(R, 2.2, P.theme.seat), 0.3); }
        for (let i = 0; i < 3; i++) F.put(-F.w * 0.3 + i * F.w * 0.3, -F.d + gd + 1.4, 1.3, 0.8, 0, () => vitrine(R, 1.2, 0.7, P.seed + i), 0.6);
      }
      if (P.seed % 2) F.put(F.w / 2 - 0.7, -1.2, 0.8, 0.8, 0, () => plant(R, 1.6 + x.r() * 0.8, x.seed), 0.2);
      F.seal();
      pl.lights(A, roof === "clere" ? "globe" : "disc", 2.2, 6);
      furnishRooms(pl, R1);
    } };
  },

  /** One large hall (dining, gym, chapel, theatre, studio, library, plant…) behind a vestibule. */
  open(pl) {
    const P = pl.P, sh = ceilH(P), u = P.primary, W = P.W, vw = clamp(W * 0.32, 6, 10), vd = 4.2;
    const D = Math.max(P.D, u === "gym" ? 34 : u === "chapel" ? 22 : 16); P.D = D;
    const hh: Partial<Record<Use, number>> = { gym: 9, dining: clamp(sh * 1.7, 5, 8.5), chapel: clamp(W * 0.55, 8, 12), theatre: 8, studio: clamp(sh * 1.6, 5, 7), artstudio: clamp(sh * 1.5, 4.5, 6.5), library: clamp(sh * 1.7, 5.5, 9), reading: clamp(sh * 1.7, 5.5, 9), store: clamp(sh, 3.6, 5), plant: 6, greenhouse: 5 };
    const Vh = sh;
    const V = pl.cell({ x0: -vw / 2, z0: -vd, x1: vw / 2, z1: 0 }, "vestibule", "lobby", Vh, { name: "Vestibule" });
    const M = pl.cell({ x0: -W / 2, z0: -D, x1: W / 2, z1: -vd - T }, "hall", u, hh[u] ?? clamp(sh * 1.6, 5, 8), { name: USE_NAME[u], noWin: "s" });
    if (u === "chapel") { (M as any).stained = true; M.ceilFeature = /gothic|victorian|romanesque|tudor/.test(P.era) ? "trusses" : M.ceilFeature; }
    if (u === "plant" || u === "greenhouse") { M.wall = P.theme.hallWall; M.dado = null; }
    if (u === "gym") { M.floor = { mat: "planks", color: "#c99a5e" }; M.wall = { mat: /gothic|victorian/.test(P.era) ? "brick" : "cmu", color: /gothic|victorian/.test(P.era) ? "#b9694a" : "#e4e1d6" }; M.dado = null; M.ceilFeature = "plain"; }
    if (u === "studio" || u === "artstudio") { M.ceilFeature = "skylights"; M.floor = { mat: "concrete", color: "#a9a69e" }; }
    if (u === "dining" && grand(P)) M.ceilFeature = /gothic|tudor/.test(P.era) ? "trusses" : "coffers";
    pl.entry(V, 0);
    let rows = 0;
    if (u === "theatre") { rows = clamp(Math.floor((D - vd - 1.6 - 7.5) / 0.95), 4, 12); M.y = -rows * 0.32; M.h += -M.y; }
    pl.link(V, M, 0, Math.min(vw - 2, 3.2), Math.min(Vh - 0.3, 3.0), P.theme.arch !== "none" ? "arch" : "open");
    return { spawn: [0, 0, -2.6], title: USE_NAME[u], after: () => {
      const R = pl.R;
      furnish(R, P, V, "lobby"); signage(pl, V, { nameSide: "w", dirSide: "e" }); pl.lights(V);
      if (u === "theatre") { const F = frameFor(R, M), x = furnish(R, P, M, "theatre", F); rake(x, rows, 0.32, { seat: "#7a1f22" }); }
      else furnish(R, P, M, u === "library" ? "reading" : u);
      if (M.ceilFeature === "skylights") { const y = M.y + M.h; for (let z = M.z0 + 2; z < M.z1 - 1.5; z += 4) { R.b.glow([1.4, 1.55, 1.8], [0.04, 0.05, 0.1]); R.b.box(R.flat, -W / 2 + 1.5, y - 0.01, z, W / 2 - 1.5, y, z + 1.4, "y"); R.b.glow(null); R.b.color("#8f9499"); R.b.box(R.flat, -W / 2 + 1.5, y - 0.4, z - 0.1, W / 2 - 1.5, y, z, "yzZ"); R.daylight([0, y - 0.1, z + 0.7], [0, -1, 0], W - 3, 1.4, 0.6, false); } }
      const kd = u === "gym" || u === "plant" ? "shade" : u === "studio" || u === "artstudio" || u === "store" ? "bar" : undefined;
      pl.lights(M, kd, u === "gym" ? 6 : 2.8, u === "gym" ? 7 : 4.8);
    } };
  },

  /** Museum: lobby then a chain of top-lit galleries with side rooms. */
  enfilade(pl) {
    const P = pl.P, sh = ceilH(P), lw = clamp(P.W * 0.4, 8, 14), ld = 6.5, gw = clamp(P.W * 0.42, 8, 13), gh = clamp(sh * 1.3, 4.5, 6);
    const D = Math.max(P.D, ld + 2 * (9 + T) + T); P.D = D; const W = Math.max(P.W, gw + 2 * (7 + T)); P.W = W;
    const L = pl.cell({ x0: -lw / 2, z0: -ld, x1: lw / 2, z1: 0 }, "lobby", "lobby", gh + 1, { name: "Lobby" });
    pl.entry(L, 0);
    const g1 = pl.cell({ x0: -gw / 2, z0: -ld - T - 9, x1: gw / 2, z1: -ld - T }, "room", "gallery", gh, { name: "Gallery 1", num: "G1", ceilFeature: "skylights" });
    const g2 = pl.cell({ x0: -gw / 2 + 1, z0: -D, x1: gw / 2 - 1, z1: g1.z0 - T }, "room", "gallery", gh, { name: "Gallery 2", num: "G2", ceilFeature: "skylights" });
    const s1 = pl.cell({ x0: -W / 2, z0: g1.z0, x1: g1.x0 - T, z1: g1.z1 }, "room", "gallery", gh - 0.6, { name: "Gallery 3", num: "G3" });
    const s2 = pl.cell({ x0: g1.x1 + T, z0: g1.z0, x1: W / 2, z1: g1.z1 }, "room", "gallery", gh - 0.6, { name: "Gallery 4", num: "G4" });
    pl.link(L, g1, 0, 2.6, 3.2, "open"); pl.link(g1, g2, 0, 2.6, 3.2, "open"); pl.link(g1, s1, (g1.z0 + g1.z1) / 2, 2.2, 3.0, "open"); pl.link(g1, s2, (g1.z0 + g1.z1) / 2, 2.2, 3.0, "open");
    const G = [g1, g2, s1, s2];
    return { spawn: [0, 0, -2.6], title: "Lobby", after: () => {
      const R = pl.R;
      lobbyDress(pl, L, { nameSide: "n", dirSide: "w" });
      for (const g of G) { furnish(R, P, g, "gallery"); if (g.ceilFeature === "skylights") { const y = g.h; R.b.glow([1.35, 1.45, 1.6], [0.04, 0.05, 0.1]); R.b.box(R.flat, g.x0 + 1.4, y - 0.01, g.z0 + 1.4, g.x1 - 1.4, y, g.z1 - 1.4, "y"); R.b.glow(null); R.daylight([(g.x0 + g.x1) / 2, y - 0.1, (g.z0 + g.z1) / 2], [0, -1, 0], g.x1 - g.x0 - 2.8, g.z1 - g.z0 - 2.8, 0.6, false); } pl.lights(g, "disc", 1.4, 4.5); }
      for (const g of G) put(R, g, "s", g.x0 + 1.3 > (g.x0 + g.x1) / 2 - 2 ? g.x0 + 0.9 : (g.x0 + g.x1) / 2 - 2.4, () => plaque(R, [g.name, [P.short, 0.6]], 0, 1.5, 0.22, { font: "sans", px: 34, ink: "#2a2a28", bg: "#f2f0ea" }, null));
    } };
  },
};
void rug; void bench; void board; void painting;
