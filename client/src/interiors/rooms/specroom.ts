/**
 * Spec-driven interiors: a building with a real-life spec (data/interiors/<fac>.json) gets its entrance from
 * `entry` (type, floor / wall / ceiling materials, lighting, signature features) and one room per spec room — the
 * real name, kind, size (clamped to the footprint), materials, colours, furniture and signature features — built with
 * the plan kit and the feature vocabulary (vocab.ts). Room ids: "entry", "r0".."rN" (bespoke buildings: "s<i>").
 * Fields the spec leaves out ("not documented", stripped at build time) fall back to the profile's derived defaults.
 */
import type { InteriorHandle } from "../index";
import type { Ctx } from "../ctx";
import { Room } from "../kit/room";
import { put, door, segL, rug, type Surf } from "../kit/parts";
import { pew, lectern, screen } from "../kit/furniture";
import { table as _t } from "../kit/parts";
import { rng } from "../kit/builder";
import { Plan, T, stairUp, zone, type Cell, type Side } from "./plan";
import { furnish, frameFor, rake, FURNISH, type Fx, type Frame } from "./furnish";
import { makeProfile, themeOf, type Era, type Profile } from "./profile";
import { pickKind, USE_NAME } from "./generic";
import { type Spec, type SpecRoom, floorSurf, wallSurf, ceilKind, lampKind, pal, lum, namedColour } from "./specdata";
import { prepare, build, specLights, type VX } from "./vocab";
import { entryComposition } from "./entries";
import { entryShell } from "./shells";
import { signatureOf } from "./signature";
import { eateryOf, furnishEatery, placeOf } from "./eatery";

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const short = (s: string, n = 30) => { const t = s.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim(); if (t.length <= n) return t; const c = t.slice(0, n); return c.slice(0, Math.max(12, c.lastIndexOf(" "))).replace(/[\s,/–-]+$/, "") + "…"; };

type Prog = "chapel" | "theatre" | "lecture" | "reading" | "stacks" | "lounge" | "dining" | "cafe" | "gallery" | "dance" | "studio" | "artstudio" | "lab" | "computer" | "classroom" | "seminar" | "office" | "atrium" | "lobby" | "gym" | "pool" | "rink" | "ballroom" | "music" | "store" | "corridor" | "construction" | "hall" | "dorm";
export function progOf(r: SpecRoom): Prog {
  const k = `${r.kind} ${r.name}`.toLowerCase(), f = [...(r.furn ?? []), ...(r.feat ?? [])].join(" ").toLowerCase();
  if (/construct/.test(k + f) && /scaffold|shoring|reconstruct/.test(k + f)) return "construction";
  if (/chapel|church|sanctuary|nave/.test(k)) return "chapel";
  if (/rink/.test(k)) return "rink";
  if (/pool|natator|swim/.test(k)) return "pool";
  if (/ballroom/.test(k)) return "ballroom";
  if (/lecture|classroom.*raked|moot court/.test(k)) return /moot/.test(k) ? "lecture" : "lecture";
  if (/auditorium|theat|cinema|concert|recital/.test(k)) return /ballroom/.test(f) ? "ballroom" : "theatre";
  if (/stack/.test(k)) return "stacks";
  if (/reading|library|browsing|study/.test(k)) return "reading";
  if (/dining|cafeteria|servery|food|mess|eatery|marketplace/.test(k)) return "dining";
  if (/caf|coffee|snack|dairy bar/.test(k)) return "cafe";
  if (/gallery|exhibit|museum|hall of fame|tradition/.test(k)) return "gallery";
  if (/seminar|conference|board ?room|meeting/.test(k)) return "seminar";
  if (/studio/.test(k)) return /dance|mirror|barre/.test(k + f) ? "dance" : /rehears|gamelan|music/.test(k) ? "music" : /art|paint|sculpt|fabricat/.test(k) ? "artstudio" : "studio";
  if (/lab/.test(k)) return "lab";
  if (/computer/.test(k)) return "computer";
  if (/seminar|conference|board|meeting/.test(k)) return "seminar";
  if (/classroom/.test(k)) return "classroom";
  if (/corridor/.test(k)) return "corridor";
  if (/atrium|galleria|court/.test(k) && !/basket|squash|tennis/.test(k)) return "atrium";
  if (/lobby|foyer|entrance/.test(k)) return "lobby";
  if (/gym|court|fieldhouse|field house|track|training|fitness|weight|lanes/.test(k)) return "gym";
  if (/lounge|common|living|salon|parlor|parlour/.test(k)) return "lounge";
  if (/guest room|bedroom|student room|dorm/.test(k)) return "dorm";
  if (/music|practice/.test(k)) return "music";
  if (/store|shop/.test(k)) return "store";
  if (/office/.test(k)) return "office";
  if (/seminar table|conference table/.test(f)) return "seminar";
  if (/sofa|lounge/.test(f)) return "lounge";
  return "hall";
}
const RAKED = new Set<Prog>(["theatre", "lecture"]);

function eraOf(s: Spec, d: Era): Era {
  const t = (s.era ?? "").toLowerCase();
  if (!t) return d;
  if (/brutalis/.test(t)) return "brutalist";
  if (/collegiate gothic|tudor gothic|jacobean/.test(t)) return /tudor|jacobean/.test(t) ? "tudor" : "gothic";
  if (/victorian|second empire|high victorian|ruskin/.test(t)) return "victorian";
  if (/romanesque/.test(t)) return "romanesque";
  if (/gothic/.test(t)) return "gothic";
  if (/beaux|neoclassic|classical|renaissance/.test(t)) return /stripped/.test(t) ? "deco" : "beaux";
  if (/georgian|colonial|federal/.test(t)) return "georgian";
  if (/deco|moderne|stripped/.test(t)) return "deco";
  if (/mid-?century|international|modernis|1950|1960/.test(t)) return "midcentury";
  if (/contemporary|20[012]\d|glass|sustainab/.test(t)) return "contemporary";
  if (/barn|industrial|loft|factory/.test(t)) return d === "contemporary" ? d : "industrial";
  // no style word: the build year decides (a "1969-75 brick low-rise" is a midcentury building, not a Gothic one)
  const y = +(/\b(1[89]\d\d|20[0-3]\d)\b/.exec(t)?.[1] ?? 0);
  if (y) return y >= 1995 ? "contemporary" : y >= 1945 ? (/concrete|brutal/.test(t) ? "brutalist" : "midcentury") : y >= 1928 ? "deco" : y >= 1890 ? (/house|cottage|residence of|villa/.test(t) ? "house" : "beaux") : /house|cottage/.test(t) ? "house" : "victorian";
  if (/house|cottage|farmhouse/.test(t)) return "house";
  return d;
}

export interface Setup { c: Ctx; spec: Spec; P: Profile; R: Room; pl: Plan; fac: string }
function setup(c: Ctx, spec: Spec, fac: string, id: string, title: string): Setup {
  const kind = pickKind(c), P = makeProfile(c, kind);
  P.era = eraOf(spec, P.era); P.theme = themeOf(c, P.era, P.r); P.theme.storeyH = P.storeyH;
  paletteTheme(P, [...(spec.mood?.pal ?? []), ...(spec.pal ?? [])]);
  const R = new Room({ id, title, crumbs: [c.zone.toUpperCase(), (spec.name ?? c.name).toUpperCase()], quality: c.quality, bg: "#14110d", ambDay: [0.36, 0.35, 0.33], ambNight: [0.05, 0.05, 0.065], exposure: 1, tess: 0.75, aoDist: 1.6 });
  return { c, spec, P, R, pl: new Plan(R, P), fac };
}

const sat = (x: string) => { const n = parseInt(x.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return (Math.max(r, g, b) - Math.min(r, g, b)) / 255; };
const mix = (a: string, b: string, k: number) => { const A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16), m = (s: number) => Math.round(((A >> s) & 255) * (1 - k) + ((B >> s) & 255) * k); return `#${[16, 8, 0].map((s) => m(s).toString(16).padStart(2, "0")).join("")}`; };
/**
 * The spec's photographed palette (building + mood palettes) over the era theme: the lightest real colour tints the
 * walls, a saturated one becomes the accent (seats, upholstery, carpets, painted dado bands), a dark neutral the
 * window frames and trim of modern buildings.
 */
export function paletteTheme(P: Profile, cols: string[]) {
  const c = cols.filter((x) => /^#[0-9a-f]{6}$/i.test(x)); if (!c.length) return;
  const t = P.theme, modern = /contemporary|midcentury|brutalist|industrial/.test(t.era);
  const light = c.filter((x) => lum(x) > 0.7).sort((a, b) => lum(b) - lum(a))[0];
  const acc = c.filter((x) => sat(x) > 0.25 && lum(x) > 0.12 && lum(x) < 0.75).sort((a, b) => sat(b) - sat(a))[0];
  const dark = c.filter((x) => lum(x) < 0.3 && sat(x) < 0.2)[0];
  if (light) { const w = mix(t.wall.color as string, light, 0.65); if (t.wall.mat === "flat" || t.wall.mat === "concrete" || t.wall.mat === "cmu") t.wall = { ...t.wall, color: w }; if (t.hallWall.mat === "flat" || t.hallWall.mat === "concrete" || t.hallWall.mat === "cmu") t.hallWall = { ...t.hallWall, color: mix(t.hallWall.color as string, light, 0.55) }; }
  if (acc) { t.accent = acc; t.seat = acc; t.rug = acc; if (t.roomFloor.mat === "carpet") t.roomFloor = { mat: "carpet", color: mix(acc, "#3a3836", 0.45) }; if (modern && t.dado && /glazed|flat|slats/.test(t.dado.mat)) t.dado = { ...t.dado, h: Math.min(t.dado.h, 1.2), mat: "glazed", color: mix(acc, "#ffffff", 0.45) }; }
  if (dark && modern) { t.winFrame = dark; t.trim = dark; }
}
/** Materials of a cell from spec text + palette, over the era theme. */
export function dress(s: Setup, cell: Cell, d: { floor?: string; walls?: string; ceiling?: string }, cols: string[] | undefined, hall: boolean) {
  const t = s.P.theme, p = pal([...(cols ?? []), ...(s.spec.pal ?? []), ...(s.spec.mood?.pal ?? [])]);
  const plaster = p.light && lum(p.light) > 0.62 ? p.light : undefined;
  const fl = floorSurf(d.floor, p.accent && lum(p.accent) < 0.6 ? mix(p.accent, "#3a3836", 0.35) : undefined), wl = wallSurf(d.walls, plaster);
  if (fl) cell.floor = fl;
  if (wl) { cell.wall = wl.wall; if (wl.dado !== undefined) cell.dado = wl.dado; else if (/brick|llenroc|limestone|sandstone|boardform|concrete|marble|grain/.test(wl.wall.mat)) cell.dado = null; }
  else if (plaster) cell.wall = { mat: (hall ? t.hallWall : t.wall).mat === "flat" || (hall ? t.hallWall : t.wall).mat === "concrete" ? (hall ? t.hallWall : t.wall).mat : "flat", color: plaster };
  if (/white|bright/.test((d.walls ?? "").toLowerCase()) && !wl) cell.wall = { mat: "flat", color: "#f3f2ee" };
  const ck = ceilKind(d.ceiling);
  if (ck === "coffers" || ck === "waffle") cell.ceilFeature = ck;
  else if (ck === "trusses" || ck === "hammer") { cell.ceilFeature = "trusses"; cell.ceil = null; }
  else if (ck === "beams") cell.ceilFeature = "beams";
  else if (ck === "acoustic") { cell.ceil = { mat: "acoustic", color: "#ecebe4" }; cell.ceilFeature = "plain"; }
  else if (ck === "slats") cell.ceilFeature = "slats";
  else if (ck === "plain" || ck === "exposed") { cell.ceilFeature = "plain"; if (ck === "exposed") cell.ceil = { mat: "concrete", color: "#bdb9b0" }; }
  const named = namedColour(d.ceiling); if (named && cell.ceil !== null && ck !== "stars") cell.ceil = { mat: (cell.ceil?.mat as string) ?? "flat", color: named };
  return p;
}
/** Height in metres mentioned in the text ("~5 m", "at 16 m", "50 ft high"). */
export function heightIn(s: string | undefined): number | undefined {
  if (!s) return; const m = /(\d+(?:\.\d+)?)\s*m\b/.exec(s) ?? null, f = /(\d+(?:\.\d+)?)\s*(?:ft|feet|foot)\b/.exec(s);
  if (m) return +m[1]; if (f) return +f[1] * 0.3048;
}

/** Doorway on a cell wall at floor level `y` (relative to cell floor), with an exit. */
export function doorway(s: Setup, c: Cell, side: Side, u: number, w: number, h: number, to: string, label: string, ext = false) {
  const y = -c.y; c.ops[side].push({ u, w, y0: y, y1: y + h, r: 0.35, walk: !ext }); c.clear.push(zone(c, side, u, w + 0.8, 2.0));
  if (ext) c.entry = { side, u, w };
  return () => {
    const t = s.P.theme;
    put(s.R, c, side, u, () => s.R.b.at(0, y, 0, 0, () => door(s.R, w, h, { exit: ext, color: t.wood, frame: t.trim, glass: true, double: w > 1.5 })));
    const p: [number, number, number] = side === "s" ? [u, 0, c.z1 - 0.8] : side === "n" ? [u, 0, c.z0 + 0.8] : side === "w" ? [c.x0 + 0.8, 0, u] : [c.x1 - 0.8, 0, u];
    s.R.exit(p, label, to, 1.25);
  };
}
/** Closed, labelled doors to other rooms + exits in front of them. */
export function roomDoors(s: Setup, c: Cell, list: { id: string; name: string }[], back: boolean, sides: Side[] = ["w", "e", "n"], fr = [0.32, 0.68], nU?: number[], atFloor = false) {
  const W = c.x1 - c.x0, D = c.z1 - c.z0, slots: [Side, number][] = [];
  if (nU) for (const u of nU) slots.push(["n", u]);
  for (const f of fr) for (const sd of sides) {
    if (sd === "n") { if (back) continue; slots.push(["n", c.x0 + W * (f < 0.5 ? 0.25 : 0.75)]); }
    else slots.push([sd, c.z1 - D * f]);
  }
  const used: [Side, number][] = [];
  for (const r of list) {
    const sl = slots.find(([sd, u]) => !used.some(([a, b]) => a === sd && Math.abs(b - u) < 2) && !c.ops[sd].some((o) => o.walk && Math.abs(o.u - u) < o.w / 2 + 1.4));
    if (!sl) break; used.push(sl);
    const [sd, u] = sl, y = atFloor ? 0 : -c.y;
    s.pl.closed(c, sd, u, short(r.name, 26), y);
    // keep walkers off the door hardware (handles stand ~0.1 m proud of the wall)
    const S = s.R.space, hw = 0.75, dp = 0.2, yy = c.y + y;
    if (sd === "n") S.box(u - hw, c.z0, u + hw, c.z0 + dp, yy - 0.2, yy + 2.2); else if (sd === "w") S.box(c.x0, u - hw, c.x0 + dp, u + hw, yy - 0.2, yy + 2.2); else if (sd === "e") S.box(c.x1 - dp, u - hw, c.x1, u + hw, yy - 0.2, yy + 2.2); else S.box(u - hw, c.z1 - dp, u + hw, c.z1, yy - 0.2, yy + 2.2);
    const p: [number, number, number] = sd === "n" ? [u, yy, c.z0 + 0.75] : sd === "w" ? [c.x0 + 0.75, yy, u] : [c.x1 - 0.75, yy, u];
    s.R.exit(p, `Enter ${short(r.name, 40)}`, r.id, 1.15);
  }
}

/** Main space of a room spec: cell, prepare, render, features, programme, lights. */
function roomCell(s: Setup, r: SpecRoom, o: { entry: boolean; others: { id: string; name: string }[]; back?: { to: string; label: string }; entryFeat?: string[]; light?: string }): { spawn: [number, number, number]; ry: number } {
  const { P, pl, R } = s, prog = progOf(r), sz = r.size ?? [];
  const def: Record<string, [number, number, number]> = { chapel: [12, 24, 10], theatre: [18, 22, 9], lecture: [14, 13, 6], reading: [16, 12, 5], stacks: [16, 14, 3.2], dining: [20, 14, 4.5], gym: [26, 32, 8], pool: [20, 30, 7], rink: [30, 60, 11], atrium: [16, 14, 12], corridor: [3, 24, 3.4], lobby: [10, 8, 4.2] };
  const d0 = def[prog] ?? [10, 8, 3.6];
  const L = Math.max(P.long, 12) * 1.05, Sh = Math.max(P.shortSide, 8) * 1.05;
  let w = clamp(sz[0] ?? d0[0], 3, 40), d = clamp(sz[1] ?? d0[1], 3, 48), h = clamp(sz[2] ?? heightIn(r.ceiling) ?? d0[2], 2.6, 16);
  // clamp to the footprint (either orientation), then to the triangle budget
  if (Math.max(w, d) > L) { const k = L / Math.max(w, d); w *= k; d *= k; }
  if (Math.min(w, d) > Sh && Math.min(w, d) > 8) { if (w < d) w = Math.max(8, Sh); else d = Math.max(8, Sh); }
  const raked0 = RAKED.has(prog), cap = prog === "gym" || prog === "rink" || prog === "pool" ? 1200 : raked0 ? 380 : prog === "atrium" ? 400 : 700;
  if (w * d > cap) { const k = Math.sqrt(cap / (w * d)); w *= k; d *= k; }
  w = Math.max(w, prog === "corridor" ? 3 : 5.5); d = Math.max(d, o.entry ? 6.5 : 5.5);
  if (prog === "corridor") { w = clamp(w, 3, 4.2); d = clamp(d, 14, 34); }
  const sig = signatureOf(s.fac, r), eat = sig ? null : eateryOf(s.fac, r);
  if (sig?.size) [w, d, h] = sig.size;
  const raked = RAKED.has(prog) || /raked|tiered|rake/.test(`${r.floor ?? ""} ${(r.furn ?? []).join(" ")}`);
  const sd = prog === "theatre" ? Math.min(6, d * 0.26) : 2.6, rise = prog === "theatre" ? 0.32 : 0.3, rows = raked ? clamp(Math.floor((d - 1.6 - sd - 1.4) / 0.95), 3, 14) : 0;
  const cell = pl.cell({ x0: -w / 2, z0: -d, x1: w / 2, z1: 0 }, prog === "corridor" ? "corridor" : o.entry || /atrium|lobby|hall|chapel|reading|dining/.test(prog) ? "hall" : "room", prog === "chapel" ? "chapel" : "lobby", h, { name: r.name });
  if (rows) { cell.y = -rows * rise; cell.h += rows * rise; }
  if (h > 10) R.b.tess = Math.max(R.b.tess, c0q(s) ? 1.8 : 1.15);
  if (w * d > 420) R.b.tess = Math.min(1.6, 0.75 * Math.sqrt(w * d / 420)) * (c0q(s) ? 1.6 : 1);
  const flags = new Set<string>(), feats = [...(r.feat ?? []), ...(o.entryFeat ?? [])], text = [r.name, r.kind, r.floor, r.walls, r.ceiling, ...(r.furn ?? []), ...feats].join(" ").toLowerCase();
  const p = dress(s, cell, r, [...(r.col ?? []), ...(r.mood?.pal ?? [])], cell.role === "hall");
  prepare(cell, [...feats, r.ceiling ?? "", r.walls ?? ""].filter(Boolean), flags);
  if (prog === "chapel" || /chapel|church/.test(text)) (cell as any).stained = (cell as any).stained ?? /stained|glass/.test(text);
  if (flags.has("roundArch")) P.theme.arch = "round"; if (flags.has("pointArch")) P.theme.arch = "pointed";
  if (prog === "gym" && !r.floor) { cell.floor = { mat: "planks", color: "#c99a5e" }; cell.dado = null; }
  if (prog === "atrium" && cell.ceilFeature !== "trusses" && !flags.has("dome")) { cell.ceil = { mat: "flat", color: "#f3f2ee" }; }
  // walls that will carry an apse / stage / organ / screen / mirror keep no windows
  const backBusy = /apse|mosaic|\bstage\b|proscenium|organ|cinema|screen|mirror|stone wall|exterior wall/.test(text) || rows > 0 || prog === "pool" || prog === "rink";
  cell.ext = (o.entry ? "s" : "") + (prog === "stacks" || prog === "corridor" && w < 4 ? "" : "we") + (backBusy || flags.has("pano") ? "" : "n");
  if (prog === "theatre" || prog === "rink" || /below ground|underground|basement/.test(text)) cell.ext = o.entry ? "s" : "";
  if (flags.has("pano")) { const n = Math.max(2, Math.round(w / 3.4)), ww = w / n - 0.5, top = Math.min(h - 0.4, 3.6); for (let i = 0; i < n; i++) { const u = -w / 2 + (i + 0.5) * (w / n); cell.ops.n.push({ u, w: ww, y0: 0.5, y1: top, r: 0.4 }); cell.wins.push({ side: "n", u, w: ww, h: top - 0.5, sill: 0.5 }); } }
  if (sig?.prep) sig.prep(cell, flags, R);
  // arrival spot: off the room's axis by a per-room amount (not every room seen dead-centre from its door)
  const hv = (P.seed ^ Math.imul(cell.id + 1, 0x9e3779b1) ^ Math.imul(r.name.length + 7, 131)) >>> 0;
  const sx = sig || prog === "corridor" || RAKED.has(prog) || rows > 0 || w < 5 ? 0 : clamp(((hv % 1000) / 1000 - 0.5) * w * 0.55, -(w / 2 - 1.7), w / 2 - 1.7);
  const spz = -Math.min(2.6 + (sx ? 2.0 * (((hv >>> 20) % 1000) / 1000) : 0), d * 0.42); // and a step or two further in
  cell.clear.push({ x0: sx - 0.75, x1: sx + 0.75, z0: spz - 0.75, z1: 0 }); // keep the arrival spot clear
  // doors
  const after: (() => void)[] = [];
  if (o.entry) {
    if (rows) after.push(doorway(s, cell, "s", 0, 2.0, 2.5, "outside", "Exit to campus", true));
    else pl.entry(cell, 0, 2.0, 2.5);
  } else after.push(doorway(s, cell, "s", 0, 1.8, 2.4, o.back!.to, o.back!.label, true));
  if (o.others.length) roomDoors(s, cell, o.others, backBusy, rows ? ["s"] : ["w", "e", "n"]);
  if (!sig) pl.exterior(w, d);
  if (flags.has("pano")) cell.ext = cell.ext.replace("n", "");
  pl.render();
  for (const f of after) f();
  // ─ features + programme in the room frame ─
  const F = frameFor(R, cell), seed = (P.seed + cell.id * 7919 + (r.name.length * 131)) >>> 0;
  const x: VX = { R, P, c: cell, F, r: rng(seed), seed: seed % 100000, h: cell.h, pal: p, text, flags, fac: s.fac, room: r.name };
  if (prog === "atrium") (x as any).galSides = /ring|surround|all sides|all floors|each level|on every floor/.test(text) ? "lrb" : ["b", "lb", "rb", "lr", "lrb"][(P.seed >>> 9) % 5];
  if (prog === "rink") feats.push("rink"); if (prog === "pool") feats.push("pool"); if (prog === "dance") feats.push("mirror walls with barre");
  if (prog === "construction") feats.push("scaffolding");
  if (prog === "theatre" && !/cinema|screen/.test(text)) feats.push("stage");
  if (prog === "theatre" && /cinema|screen/.test(text)) feats.push("cinema screen");
  if (prog === "atrium" && h >= 8 && !/stair tower|drum/.test(text)) feats.push("atrium galleries");
  if (prog === "atrium" && !/dome/.test(text) && cell.ceil !== null && /glass|sky|daylit|roof|clerest/.test(text + (r.ceiling ?? ""))) feats.push("skylight");
  if (prog === "dining") flags.add("dining");
  if (eat) flags.add("eatery");
  const keep = (f: string) => !sig?.skip?.test(f.toLowerCase());
  build(x, feats.filter(keep), (r.furn ?? []).filter(keep));
  if (eat && !rows) { furnishEatery(x, { kind: eat, fac: s.fac, name: r.name, text, place: placeOf(s.fac, r.name) }); F.seal(); }
  else if (!sig?.noProg) programme(x, prog, rows, rise, text);
  if (sig) sig.build(x);
  // lights
  const lk = lampKind(o.light) ?? (/chandelier/.test(text) ? "chandelier" : /sconce/.test(text) ? "sconce" : null) ?? (eat === "market" ? "bar" : eat === "cafe" || eat === "icecream" ? "globe" : eat ? "shade" : null);
  if (sig?.lights) { /* the signature lit the room */ }
  else if (!(lk && specLights(R, cell, lk, P.theme.metal, /low/.test(o.light ?? text))))
    pl.lights(cell, lk && !(rows && /globe|lantern|shade/.test(lk)) ? lk : rows ? "disc" : (prog === "gym" || prog === "pool" || prog === "rink" ? "shade" : prog === "stacks" || prog === "lab" || prog === "computer" || prog === "office" || prog === "corridor" ? "bar" : undefined), prog === "gym" || prog === "rink" ? 6 : 2.6, prog === "gym" || prog === "rink" ? 7 : 4.6);
  return { spawn: sig?.spawn?.(cell) ?? [sx, 0, sx ? spz : -Math.min(2.6, d * 0.4)], ry: sig?.spawn ? 0 : sx / Math.max(4, w) * 1.2 + (((hv >>> 12) % 1000) / 1000 - 0.5) * 0.5 };
}

const c0q = (s: Setup) => s.c.quality === "low";
function programme(x: VX, prog: Prog, rows: number, rise: number, text: string) {
  const { R, P, c, F } = x, t = P.theme, fx: Fx = x;
  // a tiered room of another kind (a teaching lab "with tiered seating"): the rake is the programme
  if (rows && prog !== "theatre" && prog !== "lecture") { rake(fx, rows, rise, { seat: t.seat, tablet: true }); F.seal(); return; }
  switch (prog) {
    case "theatre": case "lecture": {
      if (rows) rake(fx, rows, rise, { seat: /red|crimson/.test(text) ? "#7a1f22" : prog === "theatre" ? "#7a1f22" : t.seat, tablet: prog === "lecture" });
      if (prog === "lecture") { if (F.wallFree("back", 0, 2.5, 2.4)) F.wall("back", 0, () => screen(R, Math.min(5, F.w * 0.5), Math.min(2.4, c.h - 2.6), 1.6, "screen")); F.put(-F.w * 0.18, -F.d + 1.6, 0.8, 0.7, 0, () => lectern(R, t.wood), 0.1); }
      F.seal(); return;
    }
    case "chapel": {
      const back = x.flags.has("apse") ? -F.d + Math.min(5.5, Math.max(2.4, F.w * 0.3)) + 2.6 : -F.d + 4.2, pw = Math.min(4.4, F.w / 2 - 1.4);
      if (!x.flags.has("apse")) { F.run(() => { R.b.color("#8a7a66"); R.b.box(R.mat("limestone"), -F.w / 2, 0, -F.d, F.w / 2, 0.4, -F.d + 3.2, "YZ"); R.b.at(0, 0.4, -F.d + 1.4, 0, () => _t(R, 2.2, 0.85, 1.0, "#5e3f27", { solid: true, top: "#efe9da" })); }); F.run(() => { const S = R.space; const a = R.b.world(-F.w / 2, 0, -F.d), b2 = R.b.world(F.w / 2, 0, -F.d + 3.2); S.floor(Math.min(a[0], b2[0]), Math.min(a[2], b2[2]), Math.max(a[0], b2[0]), Math.max(a[2], b2[2]), c.y + 0.4); }); }
      F.run(() => rug(R, -0.75, back + 0.6, 0.75, -1.4, x.pal.accent && lum(x.pal.accent) < 0.45 ? x.pal.accent : "#7a2e26", "#c9a35a"));
      if (pw > 1.2) for (let z = -2.4; z > back + 1.0; z -= 1.15) for (const sx of [-1, 1]) F.put(sx * (0.95 + pw / 2), z, pw + 0.1, 0.72, Math.PI, () => pew(R, pw, t.wood), -0.3); // facing the altar
      F.seal(); return;
    }
    case "pool": case "rink": case "dance": case "construction": F.seal(); return;
    case "ballroom": { for (const s of [-1, 1]) for (let z = -2; z > -F.d + 1.5; z -= 2.6) F.put(s * (F.w / 2 - 0.6), z, 0.95, 0.9, -s * Math.PI / 2, () => FURNISH_SOFA(R, t.seat), 0.2); F.seal(); return; }
    case "atrium": {
      if (/caf|coffee|food/.test(text)) { furnish(R, P, c, "cafe", F); return; }
      // study tables in clusters, a couple of sofas, planters — not every atrium is a café
      const cw = Math.min(F.w - 4, 9);
      for (let z = -3.2; z > -F.d + 2.6; z -= 3.0) for (let xx = -cw / 2; xx <= cw / 2 + 0.01; xx += cw / 2) if ((Math.round(z) + Math.round(xx)) % 2 === 0) F.put(xx, z, 2.2, 2.0, 0, () => { _t(R, 1.8, 0.9, 0.75, t.wood); for (const sx of [-0.45, 0.45]) for (const sz of [-1, 1]) R.b.at(sx, 0, sz * 0.7, sz > 0 ? Math.PI : 0, () => CHAIR(R, t.wood, t.seat)); }, 0.3);
      for (const sx of [-1, 1]) F.put(sx * (F.w / 2 - 2.2), -F.d * 0.5, 2.3, 0.9, 0, () => FURNISH_SOFA0(R, 2.2, t.seat), 0.4);
      F.seal(); return;
    }
    case "hall": { furnish(R, P, c, /table|seat|chair/.test(text) ? "seminar" : "lobby", F, text); return; }
    case "corridor": { furnish(R, P, c, "corridor", F); return; }
    case "reading": if (F.w * F.d < 75) { furnish(R, P, c, "seminar", F, text); return; } furnish(R, P, c, "reading", F, text); return;
    default: furnish(R, P, c, prog in FURNISH ? prog : "office", F, text, x.flags);
  }
}
import { sofa as FURNISH_SOFA0, chair as CHAIR } from "../kit/parts";
const FURNISH_SOFA = (R: Room, col: Surf["color"]) => FURNISH_SOFA0(R, 0.9, col);

/** Entrance: the spec's entry (type, materials, lighting, features) + doors to the real rooms. */
function entryRoom(s: Setup, list: { id: string; name: string }[]): { spawn: [number, number, number]; title: string; ry?: number } {
  const { spec, P, pl, R } = s, e = spec.entry ?? {}, type = (e.type ?? "lobby").toLowerCase(), feats = e.feat ?? [];
  const text = [e.floor, e.walls, e.ceiling, e.light, ...feats].join(" ").toLowerCase();
  const sh = clamp(P.storeyH - 0.35, 3, 5);
  const H = heightIn(e.ceiling);
  const sh0 = entryShell(s, list); if (sh0) return sh0;
  if (/atrium|galleria|court/.test(type)) {
    const room: SpecRoom = { name: "Atrium", kind: "atrium", size: [clamp(P.W * 0.6, 10, 22), clamp(P.D * 0.55, 10, 18), clamp(H ?? P.floors * 4, 8, 16)], floor: e.floor, walls: e.walls, ceiling: e.ceiling, feat: feats };
    const o = roomCell(s, room, { entry: true, others: list, light: e.light });
    return { spawn: o.spawn, title: "Atrium", ry: o.ry };
  }
  if (/stair/.test(type)) {
    // a residence's stair hall is a plain side stair; a split-level one climbs half a storey to the next landing
    const resi = /residen|dorm|low-?rise|house|suite|unit|student|apartment|tower/.test(`${type} ${spec.era ?? ""} ${spec.name ?? ""} ${e.desc ?? ""}`.toLowerCase());
    const split = /split|half-level|half level|unit stair/.test(`${type} ${e.desc ?? ""}`.toLowerCase());
    const rise = split ? (sh + 0.3) / 2 : sh + 0.3, run = rise * 1.62, sw = resi ? clamp(P.W * 0.3, 7, 10) : clamp(P.W * 0.42, 10, 14), sd = Math.max(resi ? clamp(P.D * 0.4, 8, 11) : clamp(P.D * 0.55, 11, 15), run + 6), hh = rise + sh + 0.6;
    const S = pl.cell({ x0: -sw / 2, z0: -sd, x1: sw / 2, z1: 0 }, "hall", "lobby", hh, { name: "Stair Hall", ext: "swe", ...(resi ? { ceilFeature: "plain" } : {}) });
    const p = dress(s, S, e, undefined, true), flags = new Set<string>(); prepare(S, feats, flags);
    pl.entry(S, 0, 2.2, 2.7);
    const skind = resi || P.era === "house" || /house|residence|mansion|villa/.test(`${spec.name} ${spec.era}`.toLowerCase()) ? "side" : /gothic|tudor|romanesque/.test(P.era) ? "twin" : "centre";
    if (skind === "centre") roomDoors(s, S, list, true, ["w", "e"]);
    else if (skind === "twin") roomDoors(s, S, list, true, ["w", "e"], [0.25], [0]);
    else if (split) roomDoors(s, S, list, true, ["e"], [0.2, 0.42, 0.62]); // the half-landing is too low to pass under: no door beneath it
    else roomDoors(s, S, list, true, ["e"], [0.3, 0.6], [sw / 4]);
    pl.exterior(sw, sd); pl.render();
    // stair form from the real building: a house stair climbs along a side wall, Gothic/Tudor halls rise in twin
    // flights to the landing, classical halls in one central flight
    const gd = 2.4, kind = skind;
    const fw = kind === "centre" ? 3.0 : kind === "twin" ? 1.7 : 1.4, xs = kind === "centre" ? [0] : kind === "twin" ? [-sw / 2 + fw / 2 + 0.15, sw / 2 - fw / 2 - 0.15] : [-sw / 2 + fw / 2 + 0.1];
    for (const sx of xs) { stairUp(pl, S, sx, -sd + gd + run, fw, rise); S.clear.push({ x0: sx - fw / 2 - 0.6, x1: sx + fw / 2 + 0.6, z0: -sd, z1: -sd + gd + run + 1.8 }); }
    const gaps = xs.map((sx) => [sx - fw / 2 - 0.05, sx + fw / 2 + 0.05]).sort((a, b) => a[0] - b[0]); const rails: [number, number, number, number][] = []; let gx = -sw / 2;
    for (const [a, b2] of gaps) { if (a - gx > 0.2) rails.push([gx, -sd + gd, a, -sd + gd]); gx = b2; } if (sw / 2 - gx > 0.2) rails.push([gx, -sd + gd, sw / 2, -sd + gd]);
    if (kind === "side") rails.push([-sw / 2 + fw + 0.15, -sd + gd, -sw / 2 + fw + 0.15, -sd + gd + 0.01]);
    pl.gallery({ x0: -sw / 2, z0: -sd, x1: sw / 2, z1: -sd + gd }, rise, rails, kind === "twin" ? [] : [[sw / 4, -sd + gd - 0.3], [kind === "centre" ? -sw / 4 : 0, -sd + gd - 0.3]]);
    const F = frameFor(R, S), seed = P.seed % 100000, x: VX = { R, P, c: S, F, r: rng(P.seed), seed, h: S.h, pal: p, text, flags, fac: s.fac, room: "entry" };
    build(x, feats);
    entryComposition(x, kind === "side" ? "front" : kind === "twin" ? "benches" : "display");
    F.seal();
    const lk = lampKind(e.light) ?? (/chandelier/.test(text) && !resi ? "chandelier" : null);
    if (!(lk === "chandelier" && specLights(R, S, lk, P.theme.metal))) pl.lights(S, "disc", 2.6, 5); // flush: the landing is a walkable level
    return { spawn: [kind === "side" ? 0.6 : 0, 0, -2.4], title: split ? "Stair Hall (split level)" : "Stair Hall", ry: kind === "side" ? 0.25 : 0 };
  }
  if (/vestibule|arcade|porch/.test(type)) {
    // a real vestibule: a small draft lobby, then inner doors into the hall beyond
    const vw = clamp(P.W * 0.22, 4, 6), vd = 3.8, hw = clamp(P.W * 0.45, 8, 16), hd = clamp(P.D * 0.45, 7, 12), hh = clamp(H ?? (/gothic|beaux|victorian|tudor|romanesque/.test(P.era) ? sh * 1.35 : sh + 0.3), 3, 7);
    const V = pl.cell({ x0: -vw / 2, z0: -vd, x1: vw / 2, z1: 0 }, "vestibule", "lobby", Math.min(hh, 3.6), { name: "Vestibule", ext: "swe" });
    const C = pl.cell({ x0: -hw / 2, z0: -vd - T - hd, x1: hw / 2, z1: -vd - T }, "hall", "lobby", hh, { name: "Entrance Hall" });
    dress(s, V, e, undefined, true); const p = dress(s, C, e, undefined, true), flags = new Set<string>(); prepare(C, feats, flags);
    pl.entry(V, 0, 1.9, 2.5);
    pl.link(V, C, 0, 1.8, 2.4, "door");
    roomDoors(s, C, list, false);
    pl.exterior(Math.max(vw, hw), vd + T + hd); pl.render();
    const F = frameFor(R, C), x: VX = { R, P, c: C, F, r: rng(P.seed), seed: P.seed % 100000, h: C.h, pal: p, text, flags, fac: s.fac, room: "entry" };
    build(x, feats);
    // inner hall: benches + a board, not the old rug-and-plants
    furnish(R, P, C, "lobby", F);
    const lk = lampKind(e.light) ?? (/chandelier/.test(text) ? "chandelier" : null);
    if (!(lk && specLights(R, C, lk, P.theme.metal))) pl.lights(C, lk ?? undefined, 2.4, 4.6);
    pl.lights(V, P.theme.lamp[2], 1.6, 4);
    return { spawn: [0, 0, -2.5], title: "Vestibule" };
  }
  if (/corridor/.test(type)) {
    const room: SpecRoom = { name: "Corridor", kind: "office corridor", size: [3.2, clamp(P.long * 0.7, 16, 34), sh], floor: e.floor, walls: e.walls, ceiling: e.ceiling, feat: feats };
    const o = roomCell(s, room, { entry: true, others: list, light: e.light });
    return { spawn: o.spawn, title: "Corridor", ry: o.ry };
  }
  // lobby (default)
  const grandE = /gothic|beaux|victorian|tudor|romanesque|deco|georgian/.test(P.era);
  const room: SpecRoom = { name: "Lobby", kind: "lobby", size: [clamp(P.W * 0.45, 8, 18), clamp(P.D * 0.45, 7, 13), clamp(H ?? (grandE ? sh * 1.4 : sh + 0.5), 3, 9)], floor: e.floor, walls: e.walls, ceiling: e.ceiling, feat: feats };
  const o = roomCell(s, room, { entry: true, others: list, light: e.light });
  return { spawn: o.spawn, title: /below street/.test(text) ? "Lower Lobby" : P.era === "house" ? "Front Hall" : "Lobby", ry: o.ry };
}

// ───────────────────────── public ─────────────────────────
export function isDirect(spec: Spec) { return /direct|straight into|into the/.test((spec.entry?.type ?? "").toLowerCase()) && !!spec.rooms?.length; }
/** Rooms of a spec building (synthesised from the profile's uses when the spec lists none). */
export function specRoomList(spec: Spec): SpecRoom[] { return spec.rooms ?? []; }
export function specFirst(spec: Spec) { return isDirect(spec) ? "r0" : "entry"; }
export function specTitle(spec: Spec) { const e = (spec.entry?.type ?? "lobby").toLowerCase(); return isDirect(spec) ? spec.rooms![0].name : /atrium/.test(e) ? "Atrium" : /stair/.test(e) ? "Stair Hall" : /vestibule/.test(e) ? "Vestibule" : /corridor/.test(e) ? "Corridor" : "Lobby"; }

/**
 * Build a room of a spec'd building. `room` = "entry" | "r<i>" (default: the entry). `skip` = spec room indices a
 * bespoke room already covers; `back` = where non-entry rooms lead back to (bespoke: its first room).
 */
/** A spec with no rooms (low confidence): the rooms beyond the real entrance come from the building's use programme. */
const USE_KIND: Partial<Record<string, string>> = { lecture: "lecture hall", lab: "lab", office: "office corridor", classroom: "classroom", seminar: "seminar room", reading: "reading room", library: "reading room", computer: "computer lab", studio: "studio", artstudio: "art studio", dining: "dining", lounge: "lounge", gallery: "gallery", music: "music practice", gym: "gym", theatre: "auditorium", cafe: "cafe", clinic: "office", store: "store", chapel: "chapel" };
export function roomsOf(c: Ctx, spec: Spec): SpecRoom[] {
  if (spec.rooms?.length) return spec.rooms;
  const P = makeProfile(c, pickKind(c)), out: SpecRoom[] = [];
  for (const u of P.uses) { const k = USE_KIND[u]; if (k && !out.some((r) => r.kind === k)) out.push({ name: USE_NAME[u as keyof typeof USE_NAME] ?? k, kind: k }); if (out.length >= 3) break; }
  return out;
}
export function buildSpec(c: Ctx, fac: string, spec: Spec, room?: string, o: { skip?: Set<number>; back?: { to: string; label: string }; prefix?: string; links?: { id: string; name: string }[] } = {}): InteriorHandle {
  const rooms = roomsOf(c, spec), pre = o.prefix ?? "r", direct = isDirect(spec) && !o.back;
  // doors to connected buildings come first (they must get a wall slot), then the building's own rooms
  const list = [...(o.links ?? []).map((l) => ({ ...l, i: -1 })), ...rooms.map((r, i) => ({ id: `${pre}${i}`, name: r.name, i })).filter((r) => !o.skip?.has(r.i))].slice(0, 7);
  let id = room && (room === "entry" || new RegExp(`^${pre}\\d+$`).test(room)) ? room : direct ? `${pre}0` : "entry";
  const name = spec.name ?? c.name;
  if (id === "entry" && direct) id = `${pre}0`;
  const s = setup({ ...c, name }, spec, fac, `${fac}:${id}`, "");
  let spawn: [number, number, number], title: string, ry = (((s.P.seed >>> 7) % 1000) / 1000 - 0.5) * 0.7;
  if (id === "entry") {
    const t = entryRoom(s, list); spawn = t.spawn; title = t.title; if (t.ry !== undefined) ry = t.ry;
  } else {
    const i = +id.slice(pre.length), r = rooms[i] ?? rooms[0];
    const first = direct && i === 0;
    const back = o.back ?? { to: direct ? `${pre}0` : "entry", label: `Back to the ${(direct ? rooms[0].name : specTitle(spec)).toLowerCase()}` };
    const t = roomCell(s, r, { entry: first, others: first ? list.filter((q) => q.id !== id) : [], back, light: first ? spec.entry?.light : undefined, entryFeat: first ? spec.entry?.feat : undefined });
    spawn = t.spawn; ry = t.ry; title = r.name.replace(/\s*\(([^)]*)\)\s*$/, "");
  }
  s.R.o.title = title;
  if (spec.era || spec.name) s.R.fact(name, [spec.era ? `${spec.era}.` : "", s.c.facts?.use ? `Today: ${s.c.facts.use}.` : "", `Interior modelled on ${spec.src} real-life source${spec.src === 1 ? "" : "s"}${spec.conf ? ` (${spec.conf} confidence)` : ""}.`].filter(Boolean).join(" "));
  const h = s.R.finish({ pos: spawn, ry });
  h.title = title;
  return h;
}
void segL; void (null as unknown as Frame);
