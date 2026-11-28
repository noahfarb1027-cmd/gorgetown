/**
 * Entrance compositions for buildings without a real-life interior spec. Instead of one shared lobby motif
 * (rug + two potted plants + name sign), each building picks — seeded by its id, filtered by what its real data say
 * (era, use programme, storeys, footprint) — one of several arrangements real Cornell entrances actually have:
 * a draft vestibule with inner doors, a staffed reception desk, a departmental display lobby, a student lounge,
 * a utilitarian notice-board hall, a stone-bench hall, a residence mail lobby, a trophy lobby, a house front hall.
 */
import type { Room } from "../kit/room";
import { table, chair, bench, sofa, counter, rug, board, bookcase, deskLamp, boxL, segL, type Col } from "../kit/parts";
import { plant, vitrine, wallCase, lowTable, monitor, painting, filing } from "../kit/furniture";
import type { Fx } from "./furnish";
import { overlaps } from "./plan";

export type Comp = "vestibule" | "reception" | "display" | "lounge" | "notices" | "benches" | "mail" | "trophy" | "front" | "bare";

/** Candidate compositions for this building, most typical first (repeats weight the seeded pick). */
export function entryChoices(x: Fx): Comp[] {
  const { P, F } = x, e = P.theme.era, u = P.uses, c: Comp[] = [];
  const old = /gothic|romanesque|tudor|victorian|beaux|georgian/.test(e), modern = /midcentury|brutalist|contemporary/.test(e);
  if (e === "house") return ["front", "front", "lounge"];
  if (e === "industrial" || u[0] === "plant" || u[0] === "greenhouse") return ["bare", "notices"];
  if (u.includes("dorm")) c.push("mail", "mail", "lounge");
  if (u[0] === "gym") c.push("trophy", "trophy", "reception");
  if (u.includes("gallery")) c.push("display", "reception");
  if (u.includes("clinic") || u.includes("office") && P.area > 1500) c.push("reception");
  if (u.includes("lab")) c.push("notices", "display");
  if (u.includes("library") || u.includes("reading")) c.push("reception", "vestibule");
  if (old) c.push("benches", "vestibule", "display");
  if (modern) c.push("lounge", "vestibule", e === "midcentury" ? "notices" : "reception");
  if (e === "deco") c.push("vestibule", "display");
  if (!c.length) c.push("notices", "benches", "lounge");
  // a draft vestibule needs depth in front of the spawn point and no side doors in its line
  // (closed doors to other rooms count too: the screen would run into their frames), and the hall just behind the
  // inner doors must be free of furniture already placed (a feature table across the axis would seal the screen's
  // only opening, cutting the entrance off from every door beyond it)
  const zs = F.wxz(0, -3.7)[1], sideDoor = (["w", "e"] as const).some((sd) => x.c.ops[sd].some((o) => o.walk && Math.abs(o.u - zs) < o.w / 2 + 0.8) || x.c.doors.some((d) => d.side === sd && Math.abs(d.u - zs) < 0.5 + 0.8));
  const behind = F.foot(0, -3.7 - 1.4, F.w, 2.6), blocked = F.placed.some((q) => overlaps(q, behind));
  const ok = F.side === "s" && F.d >= 6.5 && F.w >= 4.5 && !sideDoor && !blocked;
  const out = c.filter((k) => k !== "vestibule" || ok);
  return out.length ? out : ["notices"];
}

/** Furnish the entrance room with one composition; returns which one (for the dev page / walk test). */
export function entryComposition(x: Fx, force?: Comp): Comp {
  const ch = entryChoices(x), k = force ?? ch[(x.r() * ch.length) | 0];
  COMPS[k](x);
  return k;
}

const wallSpots = (x: Fx, n: number, hw: number): ["left" | "right" | "back", number][] => {
  const { F } = x, out: ["left" | "right" | "back", number][] = [];
  for (const t of [-F.d * 0.35, -F.d * 0.65, -F.d * 0.5]) for (const wh of ["left", "right"] as const) if (out.length < n && F.wallFree(wh, t, hw)) out.push([wh, t]);
  for (const t of [-F.w * 0.3, F.w * 0.3]) if (out.length < n && F.wallFree("back", t, hw)) out.push(["back", t]);
  return out;
};
/** Wall-mounted fire extinguisher cabinet + exit sign style details (local wall frame). */
function extinguisher(R: Room) { const b = R.b; b.color("#e8e6e0"); b.box(R.flat, -0.25, 1.0, 0, 0.25, 1.75, 0.16, "xXyYZ"); b.color("#b5332e"); b.box(R.flat, -0.12, 1.1, 0.16, 0.12, 1.6, 0.17, "Z"); boxL(R, 0, 0.1, 0.6, 0.2, 0.9, 1.85); }
function fountain(R: Room) { const b = R.b; b.color("#b9bcc0"); b.box(R.flat, -0.3, 0.75, 0, 0.3, 0.95, 0.45, "xXyYzZ"); b.box(R.flat, -0.12, 0.2, 0, 0.12, 0.75, 0.2, "xXZ"); boxL(R, 0, 0.22, 0.6, 0.45, 0.7, 0.95); }
function bins(R: Room) { const b = R.b; for (const [i, c] of (["#2f6aa0", "#3d7a4c", "#5a5a5a"] as const).entries()) { b.color(c); b.box(R.flat, -0.75 + i * 0.5, 0, 0.05, -0.33 + i * 0.5, 0.85, 0.5, "xXYzZ"); } boxL(R, 0, 0.28, 1.6, 0.5, 0, 0.85); }
function mailboxes(R: Room, w: number, metal: Col) {
  const b = R.b, n = Math.max(4, Math.round(w / 0.3)); b.color(metal); b.box(R.flat, -w / 2, 0.5, 0, w / 2, 2.0, 0.3, "xXyYZ");
  b.color("#2b2622", 0.9); for (let j = 0; j < 5; j++) for (let i = 0; i < n; i++) { const x0 = -w / 2 + 0.04 + (i * (w - 0.08)) / n; b.box(R.flat, x0, 0.58 + j * 0.28, 0.3, x0 + (w - 0.08) / n - 0.03, 0.8 + j * 0.28, 0.305, "Z"); }
  boxL(R, 0, 0.15, w, 0.3, 0, 2.0);
}
/** Inner draft lobby: a full-width screen with open double doors, glazed (modern) or timber-and-glass (older). */
function screenWall(x: Fx, z: number) {
  const { F, R, P } = x, t = P.theme, b = R.b, modern = /midcentury|brutalist|contemporary|deco/.test(t.era), h = Math.min(x.c.h - 0.2, modern ? 3.0 : 3.4), gap = 2.0;
  F.run(() => {
    for (const s of [-1, 1]) {
      const xa = s * gap / 2, xb = s * F.w / 2;
      const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
      if (modern) { b.color(t.trim); b.box(R.flat, lo, 0, z - 0.05, hi, 0.08, z + 0.05); b.box(R.flat, lo, h - 0.1, z - 0.05, hi, h, z + 0.05); b.occ = false; b.color("#dfe8ea"); b.box(R.mat("glass"), lo, 0.08, z - 0.01, hi, h - 0.1, z + 0.01, "zZ"); b.occ = true;
        b.color(t.trim); for (let u = lo; u <= hi + 0.01; u += Math.max(1, (hi - lo) / Math.max(1, Math.round((hi - lo) / 1.4)))) b.box(R.flat, u - 0.03, 0, z - 0.05, u + 0.03, h, z + 0.05, "xXzZ"); }
      else { b.color(t.wood); b.box(R.mat("grain"), lo, 0, z - 0.06, hi, 1.0, z + 0.06, "yzZ"); b.box(R.mat("grain"), lo, h - 0.25, z - 0.06, hi, h, z + 0.06, "yYzZ"); b.occ = false; b.color("#dfe6e8"); b.box(R.mat("leaded"), lo, 1.0, z - 0.01, hi, h - 0.25, z + 0.01, "zZ"); b.occ = true;
        b.color(t.wood); for (let u = lo; u <= hi + 0.01; u += Math.max(0.9, (hi - lo) / Math.max(1, Math.round((hi - lo) / 1.1)))) b.box(R.mat("grain"), u - 0.05, 0, z - 0.07, u + 0.05, h, z + 0.07, "xXzZ"); }
      // door leaves swung open, perpendicular to the screen at the opening's edges
      const lx = s * (gap / 2 - 0.03);
      b.color(modern ? t.trim : t.wood); b.box(R.flat, lx - 0.03, 0, z - 0.95, lx + 0.03, 2.2, z - 0.05, "xXyzZ");
      segL(R, xa, z, xb, z, 0.12, -1, h); boxL(R, lx, z - 0.5, 0.1, 0.95, 0, 2.2);
    }
    // transom over the opening
    b.color(modern ? t.trim : t.wood); b.box(R.flat, -gap / 2, 2.3, z - 0.06, gap / 2, h, z + 0.06, "yzZ");
  });
  x.c.clear.push(F.foot(0, z - 0.8, gap + 0.6, 2.2));
}

const COMPS: Record<Comp, (x: Fx) => void> = {
  vestibule(x) {
    const { F, R, P } = x, t = P.theme, z = -3.7;
    screenWall(x, z);
    // beyond the inner doors: a pair of benches facing each other, a notice board on one side
    for (const s of [-1, 1]) F.put(s * (F.w / 2 - 0.45), z - 2.6, 0.5, 2.0, -s * Math.PI / 2, () => bench(R, 1.8, t.wood, !/contemporary/.test(t.era)), 0.2);
    const sp = wallSpots(x, 1, 1.0); for (const [wh, tt] of sp) if (tt < z - 1) F.wall(wh, tt, () => board(R, 0, 1.55, 1.6, 0.9, "cork", x.seed));
  },
  reception(x) {
    const { F, R, P } = x, t = P.theme, side = x.r() < 0.5 ? -1 : 1, cx = side * Math.min(F.w * 0.25, 3.2), cz = -Math.min(F.d * 0.45, 4.2);
    F.put(cx, cz, 3.0, 1.6, 0, () => { counter(R, 2.8, 0.7, 1.05, t.wood, /contemporary|midcentury/.test(t.era) ? "#e4e2dc" : "#d8cdb6", /contemporary/.test(t.era) ? "flat" : "grain"); monitor(R, 0.6, 1.05, -0.1); R.b.at(-0.5, 0, -0.75, 0, () => chair(R, "#2f3336", "#3a3f44")); }, 0.5);
    const wz = cz - 2.6;
    for (let i = 0; i < 3; i++) F.put(-side * (F.w / 2 - 0.45), -1.8 - i * 0.7, 0.55, 0.55, side * Math.PI / 2, () => chair(R, t.wood, t.seat), 0.08);
    F.put(-side * (F.w / 2 - 0.5), -4.0, 0.6, 0.6, 0, () => lowTable(R, 0.55, 0.55, t.wood), 0.08);
    if (F.wallFree("back", side * F.w * 0.25, 1.0)) F.wall("back", side * F.w * 0.25, () => painting(R, 0, 1.7, 0.9, x.seed, { kind: x.r() < 0.5 ? "abstract" : "field", aspect: 1.4 }));
    void wz;
  },
  display(x) {
    const { F, R, P } = x, t = P.theme;
    // cases flank the line in from the door, never stand on it (the walk in from the entrance stays open)
    const n = F.w > 9 ? 3 : 2; for (let i = 0; i < n; i++) { const vx = -F.w * 0.28 + (i * F.w * 0.56) / Math.max(1, n - 1); if (!F.onAxis(vx, 0.65)) F.put(vx, -F.d * 0.55, 1.3, 0.8, 0, () => vitrine(R, 1.2, 0.7, x.seed + i), 0.6); }
    for (const [wh, tt] of wallSpots(x, 2, 1.3)) F.wall(wh, tt, () => wallCase(R, 2.2, 2.1, t.wood, x.seed + (tt | 0)));
    F.put(0, -F.d * 0.3, 2.2, 0.6, 0, () => bench(R, 2.0, t.wood, false), 0.4);
  },
  lounge(x) {
    const { F, R, P } = x, t = P.theme, cx = (x.r() < 0.5 ? -1 : 1) * Math.min(F.w * 0.22, 3), cz = -F.d * 0.58;
    F.put(cx, cz - 1.0, 2.3, 0.85, 0, () => sofa(R, 2.2, t.seat), 0.1);
    F.put(cx, cz + 0.1, 1.2, 0.6, 0, () => lowTable(R, 1.1, 0.55, t.wood), 0.3);
    for (const s of [-1, 1]) F.put(cx + s * 1.8, cz + 0.1, 0.95, 0.9, -s * Math.PI / 2, () => sofa(R, 0.9, t.seat), 0.1);
    F.put(-cx * 1.1, -F.d * 0.4, 1.8, 1.8, 0, () => { table(R, 0.9, 0.9, 0.75, t.wood); for (const a of [0, Math.PI]) R.b.at(Math.sin(a) * 0.65, 0, Math.cos(a) * 0.65, a + Math.PI, () => chair(R, t.wood, t.seat)); }, 0.3);
    F.put(F.w / 2 - 0.65, -F.d + 0.65, 1.1, 1.1, 0, () => plant(R, 1.5, x.seed), 0.1); // footprint = the pot + foliage solid (r 0.54)
  },
  notices(x) {
    const { F, R } = x; let k = 0;
    for (const [wh, tt] of wallSpots(x, 5, 1.0)) {
      const f = [() => board(R, 0, 1.55, 1.7, 1.0, "cork", x.seed + k), () => extinguisher(R), () => fountain(R), () => board(R, 0, 1.55, 1.2, 0.9, "white", x.seed + k), () => bins(R)][(k + x.seed) % 5];
      F.wall(wh, tt, f); k++;
    }
    F.put(0, -F.d + 0.5, 1.6, 0.5, 0, () => bench(R, 1.5, "#6f7478", false), 0.2);
  },
  benches(x) {
    const { F, R, P } = x, t = P.theme, stone = /gothic|romanesque|tudor|beaux/.test(t.era);
    for (const s of [-1, 1]) F.put(s * (F.w / 2 - 0.4), -F.d * 0.5, 0.55, 2.4, -s * Math.PI / 2, () => {
      if (stone) { R.b.color("#c9c1b0"); R.b.box(R.mat("limestone"), -1.2, 0, -0.25, 1.2, 0.46, 0.25, "xXYzZ"); boxL(R, 0, 0, 2.4, 0.5, 0, 0.46); }
      else bench(R, 2.3, t.wood, true);
    }, 0.2);
    if (F.wallFree("back", 0, 1.0)) F.wall("back", 0, () => painting(R, 0, 2.0, 1.0, x.seed, { kind: "landscape", aspect: 1.5 }));
    F.put(F.w * 0.3, -F.d + 0.5, 0.9, 0.5, 0, () => { R.b.color(t.wood); R.b.box(R.mat("grain"), -0.45, 0, -0.22, 0.45, 0.8, 0.22, "xXYzZ"); boxL(R, 0, 0, 0.9, 0.45, 0, 0.8); }, 0.2);
  },
  mail(x) {
    const { F, R, P } = x, t = P.theme, sp = wallSpots(x, 3, 1.6);
    if (sp[0]) F.wall(sp[0][0], sp[0][1], () => mailboxes(R, 2.8, /contemporary|midcentury/.test(t.era) ? "#a9acaf" : "#b8924e"));
    if (sp[1]) F.wall(sp[1][0], sp[1][1], () => board(R, 0, 1.55, 2.0, 1.1, "cork", x.seed));
    F.put(F.w * 0.2, -F.d * 0.62, 2.3, 0.85, 0, () => sofa(R, 2.2, t.seat), 0.3);
    F.put(-F.w * 0.25, -F.d * 0.5, 1.3, 0.8, 0, () => { table(R, 1.2, 0.6, 0.75, t.wood); }, 0.3);
  },
  trophy(x) {
    const { F, R, P } = x, t = P.theme;
    for (const [wh, tt] of wallSpots(x, 3, 1.5)) F.wall(wh, tt, () => wallCase(R, 2.8, 2.2, t.wood, x.seed + (tt | 0)));
    F.put(0, -F.d * 0.45, 2.2, 0.6, 0, () => bench(R, 2.0, "#56606a", false), 0.5);
  },
  front(x) {
    const { F, R, P } = x, t = P.theme;
    F.run(() => rug(R, -0.7, -F.d + 1.0, 0.7, -1.0, t.rug, "#d9c9a0"));
    const sp = wallSpots(x, 3, 0.7);
    if (sp[0]) F.wall(sp[0][0], sp[0][1], () => { R.b.color(t.wood); R.b.box(R.mat("grain"), -0.5, 0, 0, 0.5, 0.8, 0.38, "xXYZ"); deskLamp(R, 0.25, 0.8, 0.2, 0.5, "#c9b98c"); R.b.color("#b9bcc0"); R.b.box(R.flat, -0.35, 1.2, 0, 0.35, 2.0, 0.02, "Z"); boxL(R, 0, 0.19, 1.0, 0.38, 0, 0.8); });
    if (sp[1]) F.wall(sp[1][0], sp[1][1], () => { R.b.color(t.wood); R.b.box(R.flat, -0.6, 1.7, 0, 0.6, 1.78, 0.08, "xXyYZ"); for (let i = 0; i < 5; i++) R.b.box(R.flat, -0.5 + i * 0.25, 1.6, 0.05, -0.47 + i * 0.25, 1.7, 0.14, "xXyz"); });
    if (sp[2]) F.wall(sp[2][0], sp[2][1], () => bookcase(R, 1.4, 1.9, 0.32, t.wood));
  },
  bare(x) {
    const { F, R } = x; let k = 0;
    for (const [wh, tt] of wallSpots(x, 3, 0.8)) { F.wall(wh, tt, k === 0 ? () => extinguisher(R) : k === 1 ? () => filing(R, "#7d8a86", 3) : () => board(R, 0, 1.55, 1.2, 0.9, "white", x.seed)); k++; }
    F.run(() => rug(R, -F.w / 2 + 0.3, -1.4, F.w / 2 - 0.3, -1.3, "#d9b12a", undefined, 0, "decal"));
  },
};
