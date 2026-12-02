/**
 * Where to stand to see the thing you were sent to (Story Travel, the objective waypoint, the phone / map "Go").
 * Every destination is an interactable on the ground — a minigame marker, a story NPC, a ring — and the player must land
 * a few metres from it on open, walkable ground, facing it, with the camera (which sits behind the player) able to see
 * it: never inside or on the far side of a building, never on top of a different prompt (another marker's "Play", a
 * door's "Enter").
 * Geometry over building footprints + the world's ground / collision probes (registered once by main.ts).
 */
import * as THREE from "three";
import type { Building } from "../world/buildings";

export interface SpotHost {
  /** Buildings whose footprint may be near (x, z). */
  around(x: number, z: number): Building[];
  /** Walkable ground height at (x, z). */
  floorAt(x: number, z: number): number;
  /** Is a player-sized body at (x, z) free of colliders (props, venue stands, fences)? */
  clear?(x: number, z: number): boolean;
}
export interface Spot { x: number; z: number; fx: number; fz: number }
export interface SpotOpts {
  /** Preferred side to stand on (a point you'd come from: away from the building, or the player). */
  from?: { x: number; z: number } | null;
  /** Ranges to try, nearest first. Default: inside a 3.4 m prompt radius, else a little further. */
  radii?: number[];
  /** Other prompts not to land on: points with the radius their prompt reaches. */
  avoid?: { x: number; z: number; r: number }[];
  /** Height of the thing above its ground (for the sight line). */
  h?: number;
  /** How far behind the player the camera sits. */
  cam?: number;
}

const inRing = (x: number, z: number, r: [number, number][]) => {
  let o = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) o = !o;
  }
  return o;
};
const solid = (b: Building) => b.solid && b.walkTop === null && b.rec.kind !== "bridge" && b.rec.kind !== "outline" && b.rec.kind !== "underground" && !!b.rec.ring;

/** A solid building footprint at (x, z) (with `pad` metres of margin), or null. */
export function footprintAt(h: SpotHost, x: number, z: number, pad = 0): Building | null {
  for (const b of h.around(x, z)) {
    if (!solid(b) || Math.hypot(b.cx - x, b.cz - z) > b.radius + pad + 1) continue;
    if (inRing(x, z, b.rec.ring)) return b;
    if (pad > 0) for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; if (inRing(x + Math.cos(a) * pad, z + Math.sin(a) * pad, b.rec.ring)) return b; }
  }
  return null;
}

/** The first solid building whose footprint (below its roof) cuts the segment a → b, or null. The last `skip` m are ignored. */
export function blockedBy(h: SpotHost, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, skip = 1.0): Building | null {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z), n = Math.max(6, Math.ceil(d * 2.5));
  for (let k = 1; k < n; k++) {
    const t = k / n; if (d * (1 - t) < skip) break;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
    for (const bb of h.around(x, z)) {
      if (!solid(bb) || bb.rec.top < y || Math.hypot(bb.cx - x, bb.cz - z) > bb.radius + 1) continue;
      if (inRing(x, z, bb.rec.ring)) return bb;
    }
  }
  return null;
}

/**
 * A spot `radii` metres from (tx, tz) where the player stands on open ground facing it and the camera behind them sees
 * it. Scored: clear sight (player and camera) first, then off other prompts, then the preferred side, then nearest.
 * Falls back to the best candidate found (never the target itself unless nothing at all is walkable).
 */
export function standSpot(h: SpotHost, tx: number, tz: number, o: SpotOpts = {}): Spot {
  const radii = o.radii ?? [3.0, 2.6, 3.8, 4.8, 5.8], cam = o.cam ?? 5.5, ty = h.floorAt(tx, tz), T = { x: tx, y: ty + (o.h ?? 1.0), z: tz };
  const pref = o.from && Math.hypot(o.from.x - tx, o.from.z - tz) > 0.1 ? Math.atan2(o.from.z - tz, o.from.x - tx) : null;
  let best: Spot | null = null, bs = -Infinity;
  const N = 32;
  for (const r of radii) {
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2, x = tx + Math.cos(a) * r, z = tz + Math.sin(a) * r;
      if (footprintAt(h, x, z, 0.7)) continue;
      const y = h.floorAt(x, z);
      if (Math.abs(y - ty) > 1.6) continue; // a terrace / stand / gorge edge between you and it
      if (h.clear && !h.clear(x, z)) continue;
      let s = 0;
      // the player's own sight line, then the camera's (it sits `cam` m behind, ~2.5 m up)
      if (blockedBy(h, { x, y: y + 1.6, z }, T)) s -= 100;
      const cx = x + Math.cos(a) * cam, cz = z + Math.sin(a) * cam;
      if (footprintAt(h, cx, cz, 0.3)) s -= 40;
      else if (blockedBy(h, { x: cx, y: y + 2.6, z: cz }, T)) s -= 40;
      for (const v of o.avoid ?? []) if (Math.hypot(v.x - x, v.z - z) < v.r) s -= 25;
      if (pref !== null) { const da = Math.atan2(Math.sin(a - pref), Math.cos(a - pref)); s -= Math.abs(da) * 4; }
      s -= Math.abs(r - radii[0]) * 3 + Math.abs(y - ty) * 2;
      if (s > bs) { bs = s; best = { x, z, fx: tx, fz: tz }; }
    }
    if (bs > -6) break; // clear sight, off other prompts, near the preferred side: good enough at this range
  }
  return best ?? { x: tx, z: tz, fx: tx + 1, fz: tz };
}

/** The world's probes, registered once by main.ts (the story engine and the map / phone travel share them). */
let host: SpotHost | null = null;
export function setSpotHost(h: SpotHost) { host = h; }
export function spotHost(): SpotHost | null { return host; }

/** Other prompts near (x, z) that a landing spot must keep off: every other minigame marker's "Play" reach. */
export function markerAvoid(marks: ({ x: number; z: number } | undefined)[], x: number, z: number): { x: number; z: number; r: number }[] {
  return marks.filter((m): m is { x: number; z: number } => !!m && Math.hypot(m.x - x, m.z - z) > 0.5 && Math.hypot(m.x - x, m.z - z) < 20).map((m) => ({ x: m.x, z: m.z, r: 3.8 }));
}

/** The SpotHost over the loaded world: footprints, the walkable floor and the player's collision (a 0.4 m body). */
export function worldSpots(world: { buildings: { around(x: number, z: number): Building[] }; floorAt(x: number, z: number, y: number): number; collide(p: THREE.Vector3, r: number): void }): SpotHost {
  const q = new THREE.Vector3();
  return {
    around: (x, z) => world.buildings.around(x, z),
    floorAt: (x, z) => world.floorAt(x, z, 999),
    clear: (x, z) => { q.set(x, world.floorAt(x, z, 999), z); world.collide(q, 0.4); return Math.hypot(q.x - x, q.z - z) < 0.01; },
  };
}

/**
 * (x, z) if a person can stand there (open ground, not in a footprint), else the nearest such point within 8 m.
 * `level`: the ground height the spot must be on (± 1.2 m) — a spot beside a bridge deck is down in the gorge.
 */
const openMemo = new Map<string, { x: number; z: number }>();
export function openSpot(h: SpotHost, x: number, z: number, away?: { x: number; z: number }, level?: number): { x: number; z: number } {
  // keyed on the point alone: the first answer sticks (the level / colliders seen later, once the near model is in, can
  // differ — an NPC must not shuffle a metre out of its prompt's reach as you arrive)
  const key = `${x.toFixed(1)},${z.toFixed(1)}`, m = openMemo.get(key); if (m) return { ...m };
  const r = openSpot0(h, x, z, away, level); if (openMemo.size > 500) openMemo.clear(); openMemo.set(key, r); return { ...r };
}
function openSpot0(h: SpotHost, x: number, z: number, away?: { x: number; z: number }, level?: number): { x: number; z: number } {
  const ok = (px: number, pz: number) => !footprintAt(h, px, pz, 0.6) && (level === undefined || Math.abs(h.floorAt(px, pz) - level) <= 1.2) && (!h.clear || h.clear(px, pz));
  if (ok(x, z)) return { x, z };
  const a0 = away ? Math.atan2(z - away.z, x - away.x) : 0;
  for (const r of [0.6, 1, 1.5, 2, 3, 4.5, 6, 8]) for (let k = 0; k < 16; k++) {
    const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 8), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    if (ok(px, pz)) return { x: px, z: pz };
  }
  return { x, z };
}

/**
 * While a minigame marker is the objective and you're within 8 m of it, a building door beside it doesn't offer
 * "Enter …" (the Prelim's ring sits 4 m from Barton's south door: E must start the prelim, not walk you into the hall).
 */
export function doorYields(o: { x: number; z: number; indoor?: boolean } | null, marks: ({ x: number; z: number } | undefined)[], x: number, z: number): boolean {
  if (!o || o.indoor) return false;
  const m = marks.find((k) => !!k && Math.hypot(k.x - o.x, k.z - o.z) < 0.6);
  return !!m && Math.hypot(m.x - x, m.z - z) < 8;
}

/**
 * A building's one main door, the same one whether its near model is built or not: the built door nearest its first
 * surveyed main entrance (built doors come in facade order, entrances in survey order — picking "the first main" of
 * each sent Travel to one side of Barton Hall and pinned a door on the other once the near model streamed in).
 */
export function mainDoorOf<D extends { x: number; z: number; main?: boolean }>(doors: D[], entrances: { x: number; z: number; main?: boolean }[]): D | undefined {
  const e = entrances.find((q) => q.main) ?? entrances[0];
  if (!e || !doors.length) return doors.find((q) => q.main) ?? doors[0];
  let best: D | undefined, bd = 8;
  for (const d of doors) { const k = Math.hypot(d.x - e.x, d.z - e.z); if (k < bd) { bd = k; best = d; } }
  return best ?? doors.find((q) => q.main) ?? doors[0];
}

/**
 * Places whose destination is not a door: a venue where the thing happens out in the open. Story steps at the place
 * (talks, Convocation, the band's run-through, Commencement), the map's "Go" and the finale's tour all land here.
 * Schoellkopf Field (2603B is the Crescent: its surveyed doors are the arcade's back, up on the Kite Hill lot, 11 m
 * above the field): the turf just inside the north gate (world/venues/schoellkopf.ts: gate at v −71.2, end line at
 * v ≈ −55), facing midfield.
 */
export const VENUE_SPOT: Record<string, { x: number; z: number; fx: number; fz: number; name: string }> = {
  "2603B": { x: 434, z: 268.4, fx: 439.7, fz: 330.8, name: "Schoellkopf Field" }, // u −7, v −62: beside the north goalpost, not in front of it
};
export function venueSpot(fac: string | null | undefined) { return fac ? VENUE_SPOT[fac] ?? null : null; }

/**
 * The door a destination uses: the main door (mainDoorOf), unless what is outside it is not open ground at the door's
 * level — another building's footprint against it (the Human Ecology Building's main door opens into MVR West,
 * Milstein's east door into Rand), a drop. Then the next surveyed entrance (main ones first) that opens onto open
 * ground. The choice is made on the survey alone (each entrance put on the footprint edge, facing out), never on the
 * built doors, so it is the same before and after the near model streams in (an NPC placed by it doesn't jump 70 m
 * when you arrive); then the built door at that entrance is used, else the entrance on the footprint edge.
 */
export interface DoorLike { x: number; z: number; nx: number; nz: number; main?: boolean }
const doorMemo = new Map<string, boolean>();
/** Is what's outside door d (1.5–3.5 m out) open ground at the door's level? */
function opensOut(h: SpotHost, d: DoorLike) {
  const key = `${d.x.toFixed(1)},${d.z.toFixed(1)},${d.nx.toFixed(2)},${d.nz.toFixed(2)}`, m = doorMemo.get(key); if (m !== undefined) return m;
  const y0 = h.floorAt(d.x + d.nx * 0.8, d.z + d.nz * 0.8);
  let ok = true;
  for (const k of [1.5, 2.5, 3.5]) { const px = d.x + d.nx * k, pz = d.z + d.nz * k; if (footprintAt(h, px, pz, k < 2 ? 0.2 : 0.5) || Math.abs(h.floorAt(px, pz) - y0) > 1.2) { ok = false; break; } }
  if (doorMemo.size > 500) doorMemo.clear(); doorMemo.set(key, ok); return ok;
}
/**
 * The entrance a destination uses, on the survey alone (never the built doors, which only exist once the near model
 * streams in — anything placed from them jumps when you arrive): the main surveyed entrance put on the footprint edge
 * facing out, unless what is outside it is not open ground; then the next entrance (main ones first) that is.
 * `at` is the surveyed point. Null when no entrance lies within 6 m of the footprint edge.
 */
export function entranceEdge(h: SpotHost | null, entrances: { x: number; z: number; main?: boolean }[], ring?: [number, number][]): (DoorLike & { at: { x: number; z: number }; first: boolean }) | null {
  if (!ring || !entrances.length) return null;
  const first = entrances.find((q) => q.main) ?? entrances[0];
  const order = [first, ...entrances.filter((e) => e !== first && e.main), ...entrances.filter((e) => e !== first && !e.main)];
  let fb: (DoorLike & { at: { x: number; z: number }; first: boolean }) | null = null;
  for (const e of order) {
    const c = onEdge(ring, e); if (!c) continue;
    const r = { ...c, at: { x: e.x, z: e.z }, first: e === first };
    fb ??= r;
    if (!h || opensOut(h, c)) return r;
  }
  return fb;
}
/**
 * The door a destination uses: the main door (mainDoorOf), unless what is outside it is not open ground at the door's
 * level — another building's footprint against it (the Human Ecology Building's main door opens into MVR West,
 * Milstein's east door into Rand), a drop. Then the built door at the entrance entranceEdge picks, else that entrance
 * on the footprint edge — so far and near pick the same side.
 */
export function usableDoor<D extends DoorLike>(h: SpotHost | null, doors: D[], entrances: { x: number; z: number; main?: boolean }[], ring?: [number, number][]): D | DoorLike | undefined {
  const d0 = mainDoorOf(doors, entrances);
  const E = h ? entranceEdge(h, entrances, ring) : null;
  if (!E || E.first) return d0; // the main door is fine (or nothing is better): as before
  let near: D | undefined, bd = 8;
  for (const d of doors) { const k = Math.hypot(d.x - E.at.x, d.z - E.at.z); if (k < bd) { bd = k; near = d; } }
  return near ?? E;
}
/** Entrance point e put on the nearest footprint edge (within 6 m), facing out (Buildings.entranceDoors). */
function onEdge(r: [number, number][], e: { x: number; z: number; main?: boolean }): DoorLike | null {
  let bd = 6, px = 0, pz = 0, nx = 0, nz = 0;
  for (let k = 0, j = r.length - 1; k < r.length; j = k++) {
    const ax = r[j][0], az = r[j][1], dx = r[k][0] - ax, dz = r[k][1] - az, l = Math.hypot(dx, dz);
    if (l < 1.5) continue;
    const t = Math.max(0, Math.min(1, ((e.x - ax) * dx + (e.z - az) * dz) / (l * l)));
    const qx = ax + t * dx, qz = az + t * dz, d = Math.hypot(qx - e.x, qz - e.z);
    if (d < bd) { bd = d; px = qx; pz = qz; nx = dz / l; nz = -dx / l; }
  }
  if (bd >= 6) return null;
  if (inRing(px + nx * 0.5, pz + nz * 0.5, r)) { nx = -nx; nz = -nz; }
  return { x: px + nx * 0.15, z: pz + nz * 0.15, nx, nz, main: !!e.main };
}
