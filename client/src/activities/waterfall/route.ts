/**
 * WATERFALL RUN — route data and the rules that don't need three.js (docs/REFERENCE_SSIM.md "Other notable features":
 * our Cornell take on a campus speedrun). Pure functions only, so the QA bot and a future server check can share them.
 *
 * The course: from the College Ave Stone Arch Bridge overlook (Cascadilla Gorge) west to the Stewart Ave bridge, down
 * to the Ithaca Falls rim, back up Fall Creek gorge over the Stewart Ave and suspension bridges, to the Triphammer
 * Footbridge, the Beebe Lake dam and Horseshoe Falls at Sackett Bridge. Every checkpoint is a bridge deck or a rim
 * spot on land (never in or at the water): positions from client/public/campus/buildings.json (bridge footprints,
 * Cornell Facilities GIS) and a standable-ground search against terrain.bin + water.json (≥ 8 m from any creek or
 * lake polygon, gentle slope, no footprint). Game coords: x east, z south, metres.
 *
 * ORDERED, not any-order: a fixed sequence makes splits comparable run to run (each split has a personal-best delta),
 * gives every checkpoint one clear "next" for the beacon and minimap, keeps the course on the bridges and rims we
 * picked (any-order routing invites short cuts down the gorge walls), and lets the plausibility floor be computed from
 * one known chain of straight lines.
 */

/** "bike" = on wheels (the scooter): the name is kept because it is the wallet / server key (waterfall_run_bike). */
export type RunMode = "foot" | "bike" | "gorge";
export const MODES: readonly RunMode[] = ["foot", "bike", "gorge"];
export const MODE_LABEL: Record<RunMode, string> = { foot: "On foot", bike: "On wheels", gorge: "Gorge mode" };
/** Mode precedence: a run is tagged with the "fastest" way you moved at any moment (foot < wheels < gorge moves). */
export const MODE_RANK: Record<RunMode, number> = { foot: 0, bike: 1, gorge: 2 };

/**
 * Horizontal speed ceilings (m/s) used for the plausibility floor, with margin: on foot the sprint (player.ts
 * SPEED.SPRINT 7.8) +10 %; on wheels the scooter (SPEED.SCOOT 20) +10 %; Gorge mode
 * the server's NET.maxSpeed (26, shared/config.ts), which already bounds the slide (18) and the glider (11).
 */
export const VMAX: Record<RunMode, number> = { foot: 8.6, bike: 22, gorge: 26 };

export interface Checkpoint {
  id: string;
  name: string;
  /** Short label for the beacon / minimap pin. */
  short: string;
  x: number; z: number;
  /** "deck" = a bridge deck (floor above the terrain), "rim" = ground on the gorge rim or lake shore. */
  on: "deck" | "rim";
  /** One line for the results card / checkpoint toast (our own words). */
  note: string;
}

/** The start marker: the campus end of the College Ave Stone Arch Bridge, over upper Cascadilla Gorge. */
export const START = { x: -112, z: 399, label: "Waterfall Run" } as const;

export const CHECKPOINTS: readonly Checkpoint[] = [
  { id: "stewart_casc", name: "Stewart Ave Bridge · Cascadilla Gorge", short: "Stewart Ave Bridge", x: -468, z: 399, on: "deck", note: "High over the lower Cascadilla gorge." },
  { id: "ithaca_falls", name: "Ithaca Falls Overlook", short: "Ithaca Falls", x: -620, z: -622, on: "rim", note: "The biggest drop on Fall Creek, seen from the south rim." },
  { id: "stewart_fall", name: "Stewart Ave Bridge · Fall Creek", short: "Stewart Ave (Fall Creek)", x: -467, z: -604, on: "deck", note: "The road bridge over the mouth of Fall Creek gorge." },
  { id: "suspension", name: "Fall Creek Suspension Bridge", short: "Suspension Bridge", x: -162, z: -564, on: "deck", note: "The footbridge that sways a little, forty-odd metres up." },
  { id: "triphammer", name: "Triphammer Footbridge", short: "Triphammer Footbridge", x: 339, z: -520, on: "deck", note: "Right over Triphammer Falls, just below the dam." },
  { id: "beebe_dam", name: "Beebe Lake Dam", short: "Beebe Lake Dam", x: 379, z: -492, on: "rim", note: "The path at the north end of the dam." },
  { id: "horseshoe", name: "Horseshoe Falls · Sackett Bridge", short: "Horseshoe Falls", x: 903, z: -513, on: "deck", note: "The stone bridge at the head of Beebe Lake. Finish!" },
];

/** Horizontal radius (m) of a checkpoint: bridge decks are 3–20 m wide, so the whole deck width counts. */
export const CP_RADIUS = 9;
/** You must be up on the deck / rim: within this many metres of the checkpoint's floor height (not down in the gorge). */
export const CP_DY = 4;

/** Straight-line legs: start → cp1, cp1 → cp2, … (metres). */
export function legs(): number[] {
  const out: number[] = []; let px: number = START.x, pz: number = START.z;
  for (const c of CHECKPOINTS) { out.push(Math.hypot(c.x - px, c.z - pz)); px = c.x; pz = c.z; }
  return out;
}
export const COURSE_M = legs().reduce((a, b) => a + b, 0);

/**
 * Fastest physically possible time (ms) for each leg in `mode`: the straight line at the mode's speed ceiling, less
 * the two checkpoint radii (a checkpoint counts from CP_RADIUS out, so a leg can be cut short at both ends).
 */
export function legFloorsMs(mode: RunMode): number[] { return legs().map((d) => (Math.max(0, d - 2 * CP_RADIUS) / VMAX[mode]) * 1000); }
/** Fastest possible whole run (ms): the server's min_duration_ms for the mode (docs/WATERFALL_RUN.md). */
export function minRunMs(mode: RunMode): number { return Math.floor(legFloorsMs(mode).reduce((a, b) => a + b, 0)); }

/**
 * Plausibility check on a finished run: every split (cumulative ms at each checkpoint) at least the straight-line floor
 * of the legs so far, and every single leg at least its own floor. Returns null when plausible, else the reason.
 */
export function implausible(mode: RunMode, splits: number[]): string | null {
  const f = legFloorsMs(mode);
  if (splits.length !== f.length) return "incomplete";
  let prev = 0, acc = 0;
  for (let i = 0; i < f.length; i++) {
    const leg = splits[i] - prev; acc += f[i];
    // (300 ms of slack per check: a split is taken on the frame the checkpoint is seen, so one hitch can move it)
    if (!(leg >= f[i] * 0.98 - 300) || !(splits[i] >= acc * 0.98 - 300)) return `leg ${i + 1} too fast`;
    prev = splits[i];
  }
  return null;
}

/** "1:42.3" (tenths), "12:05.0", "-0:03.4" with sign when signed. */
export function fmtTime(ms: number, signed = false): string {
  const neg = ms < 0, t = Math.round(Math.abs(ms) / 100), m = Math.floor(t / 600), s = Math.floor((t % 600) / 10), d = t % 10;
  return `${signed ? (neg ? "−" : "+") : neg ? "−" : ""}${m}:${String(s).padStart(2, "0")}.${d}`;
}
/** Score units for the wallet / leaderboard: tenths of a second (lower is better). */
export const toScore = (ms: number) => Math.round(ms / 100);
/** Score ceiling: an hour (36 000 tenths). Slower runs still finish but don't post. */
export const MAX_SCORE = 36000;

/** Is (x, z) inside any of these polygons (water.json creek / lake rings)? Even-odd rule. */
export function inRings(x: number, z: number, rings: readonly (readonly [number, number])[][]): boolean {
  for (const r of rings) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, zi] = r[i], [xj, zj] = r[j];
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    if (c) return true;
  }
  return false;
}

/** Personal bests, per mode, on this device (localStorage gt_wfr_v1). */
export interface Best { ms: number; splits: number[]; at: number }
export interface Bests { v: 1; best: Partial<Record<RunMode, Best>>; runs: number }
export const PB_KEY = "gt_wfr_v1";
export function loadBests(): Bests {
  try {
    const v = JSON.parse(localStorage.getItem(PB_KEY) ?? "null");
    if (v && v.v === 1 && v.best && typeof v.best === "object") {
      const best: Bests["best"] = {};
      for (const m of MODES) { const b = v.best[m]; if (b && Number.isFinite(b.ms) && Array.isArray(b.splits) && b.splits.length === CHECKPOINTS.length) best[m] = { ms: b.ms, splits: b.splits.map(Number), at: +b.at || 0 }; }
      return { v: 1, best, runs: +v.runs || 0 };
    }
  } catch { /* private mode / bad JSON */ }
  return { v: 1, best: {}, runs: 0 };
}
export function saveBests(b: Bests) { try { localStorage.setItem(PB_KEY, JSON.stringify(b)); } catch { /* private mode */ } }
/** Record a finished, plausible run; returns true when it is a new personal best for its mode. */
export function recordRun(mode: RunMode, ms: number, splits: number[], now = Date.now()): boolean {
  const b = loadBests(); b.runs++;
  const cur = b.best[mode], pb = !cur || ms < cur.ms;
  if (pb) b.best[mode] = { ms, splits: splits.slice(), at: now };
  saveBests(b);
  return pb;
}
