/**
 * Movement / relocation sanity checks for the campus room (docs/GAME-IMPROVEMENT-PLAN.md P0.1). Pure functions + small
 * state holders so server/src/guard.test.ts can drive them without a network.
 *
 * - move: a step may cover at most NET.maxSpeed × dt (+2 m), with dt clamped to 2 s so idling doesn't bank a huge jump.
 * - tp: accepted when short (≤ TP_NEAR m) or landing within TP_DEST_R m of a legitimate destination:
 *   - any building footprint (buildings2.json, else buildings.json): doors, map places / search ("Go there" lands at the
 *     main door), interior exits (the doorstep), story enter / fac steps, activity venues by building;
 *   - shared/tp_targets.json (scripts/tp_targets.ts): story spots, VENUE_SPOT, tutorial, activity markers, Waterfall Run
 *     start + checkpoints, collectibles, TCAT bus stops;
 *   - another player in the room (phone "Go to" a friend lands 2 m off them).
 *   Anonymous open-world players may also drop a map pin anywhere on the terrain and Travel there (ui/nav.ts), so for
 *   them any point inside the campus terrain passes (they have no positions row and can't collect()).
 * - after any relocation (tp, join, reconnect) the player's position isn't written to public.positions for TP_QUIET ms,
 *   so the row collect() trusts stays at the old spot (or goes stale) — a jump can't be turned into a pickup at once.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_DT = 2; // s
export const TP_NEAR = 60; // m
export const TP_DEST_R = 60; // m beyond a destination (a point, or a building footprint's bounding circle)
/** Campus terrain extent (client/public/campus/terrain.json: minX/minZ + cols/rows × 4 m), with a 50 m margin. */
export const CAMPUS = { minX: -1497, maxX: 2203, minZ: -2073, maxZ: 1515 };
export const TP_QUIET = 5000; // ms

export interface Dest { x: number; z: number; r: number }
type XZ = { x: number; z: number };

/** Accept a move from `p` to `m` after `elapsedMs` since the last accepted one? `free`: the first position after a
 *  join at the origin or a reconnect (the client may have moved while we weren't listening). */
export function moveOk(p: XZ, m: XZ, elapsedMs: number, maxSpeed: number, free: boolean): boolean {
  if (free) return true;
  const dt = Math.min(MAX_DT, Math.max(0.05, elapsedMs / 1000));
  return Math.hypot(m.x - p.x, m.z - p.z) <= maxSpeed * dt + 2;
}

export const onCampus = (p: XZ) => p.x >= CAMPUS.minX && p.x <= CAMPUS.maxX && p.z >= CAMPUS.minZ && p.z <= CAMPUS.maxZ;

/** Accept a relocation? `others`: the other players' positions. `anon`: an open-world player (map-pin Travel is free).
 *  With no destination data loaded (file missing) everything passes: the quiet window still applies. */
export function tpOk(from: XZ, to: XZ, dests: Dest[] | null, others: XZ[] = [], anon = false): boolean {
  if (Math.hypot(to.x - from.x, to.z - from.z) <= TP_NEAR) return true;
  if (onCampus(to)) return true; // any on-campus spot (map pins, friends, runtime spots); the 5 s quiet window guards collect()
  if (!dests) return true;
  for (const d of dests) if (Math.hypot(to.x - d.x, to.z - d.z) <= d.r + TP_DEST_R) return true;
  for (const o of others) if (Math.hypot(to.x - o.x, to.z - o.z) <= TP_DEST_R) return true;
  return false;
}

/** When each session last relocated; recent ones are left out of position recording. */
export class TpQuiet {
  private at = new Map<string, number>();
  mark(id: string, now = Date.now()) { this.at.set(id, now); }
  quiet(id: string, now = Date.now()) { const t = this.at.get(id); return t !== undefined && now - t < TP_QUIET; }
  drop(id: string) { this.at.delete(id); }
}

/** Rows for recordPositions: signed-in players not inside their post-relocation quiet window. */
export function positionRows(seats: { sessionId: string; userId?: string; x: number; z: number }[], q: TpQuiet, now = Date.now()) {
  return seats.filter((s) => s.userId && !q.quiet(s.sessionId, now)).map((s) => ({ user_id: s.userId!, x: s.x, z: s.z }));
}

/** Footprint circles from client/public/campus/buildings2.json (or buildings.json); null when neither is found. */
export function footprints(rings: unknown[]): Dest[] {
  const out: Dest[] = [];
  for (let r of rings) {
    if (typeof r === "string") { try { r = JSON.parse(r); } catch { continue; } }
    if (!Array.isArray(r) || !r.length) continue;
    if (Array.isArray(r[0]?.[0])) r = r[0];
    const pts = (r as unknown[]).filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (!pts.length) continue;
    const x = pts.reduce((s, p) => s + p[0], 0) / pts.length, z = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    out.push({ x, z, r: Math.max(...pts.map((p) => Math.hypot(p[0] - x, p[1] - z))) });
  }
  return out;
}

let DESTS: Dest[] | null | undefined;
export function destinations(): Dest[] | null {
  if (DESTS !== undefined) return DESTS;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dirs = [path.resolve(here, "../../client/public/campus"), path.resolve(here, "../../../client/public/campus"),
    path.resolve(process.cwd(), "../client/public/campus"), path.resolve(process.cwd(), "client/public/campus")];
  let fp: Dest[] | null = null;
  for (const name of ["buildings2.json", "buildings.json"]) for (const d of dirs) {
    const f = path.join(d, name);
    if (fp || !existsSync(f)) continue;
    try {
      const raw = JSON.parse(readFileSync(f, "utf8")) as { buildings: { ring: unknown }[] };
      fp = footprints(raw.buildings.map((b) => b.ring));
      console.log(`[guard] ${fp.length} building footprints from ${f}`);
    } catch (e) { console.error(`[guard] bad ${f}`, e); }
  }
  if (!fp) { console.error("[guard] no buildings file found; tp destinations unchecked (quiet window still applies)"); return (DESTS = null); }
  const pts = tpTargets();
  console.log(`[guard] ${pts.length} tp targets from shared/tp_targets.json`);
  return (DESTS = fp.concat(pts));
}

/** shared/tp_targets.json (generated by scripts/tp_targets.ts) as zero-radius destinations; [] when missing. */
export function tpTargets(): Dest[] {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const f of [path.resolve(here, "../../shared/tp_targets.json"), path.resolve(here, "../../../shared/tp_targets.json"),
    path.resolve(process.cwd(), "../shared/tp_targets.json"), path.resolve(process.cwd(), "shared/tp_targets.json")]) {
    if (!existsSync(f)) continue;
    try { return (JSON.parse(readFileSync(f, "utf8")).targets as [number, number, string][]).map(([x, z]) => ({ x, z, r: 0 })); }
    catch (e) { console.error(`[guard] bad ${f}`, e); }
  }
  console.error("[guard] shared/tp_targets.json not found; only building footprints allow far tps");
  return [];
}
