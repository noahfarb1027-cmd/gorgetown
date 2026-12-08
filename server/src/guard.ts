/**
 * Movement / relocation sanity checks for the campus room (docs/GAME-IMPROVEMENT-PLAN.md P0.1). Pure functions + small
 * state holders so server/src/guard.test.ts can drive them without a network.
 *
 * - move: a step may cover at most NET.maxSpeed × dt (+2 m), with dt clamped to 2 s so idling doesn't bank a huge jump.
 * - tp: accepted when short (≤ TP_NEAR m) or landing near a building (map "Go there", door exits, story Travel all land
 *   on or beside a building footprint). The client's destinations aren't all knowable server-side (story spots, quest
 *   approaches, cinematics), so the destination test is deliberately generous: within TP_DEST_R m of any footprint in
 *   buildings2.json (else buildings.json). What it rejects is off-campus / empty-terrain jumps.
 * - after any relocation (tp, join, reconnect) the player's position isn't written to public.positions for TP_QUIET ms,
 *   so the row collect() trusts stays at the old spot (or goes stale) — a jump can't be turned into a pickup at once.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_DT = 2; // s
export const TP_NEAR = 60; // m
export const TP_DEST_R = 100; // m beyond a building footprint's bounding circle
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

/** Accept a relocation? With no destination data loaded (file missing) everything passes: the quiet window still applies. */
export function tpOk(from: XZ, to: XZ, dests: Dest[] | null): boolean {
  if (Math.hypot(to.x - from.x, to.z - from.z) <= TP_NEAR) return true;
  if (!dests) return true;
  for (const d of dests) if (Math.hypot(to.x - d.x, to.z - d.z) <= d.r + TP_DEST_R) return true;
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
  for (const name of ["buildings2.json", "buildings.json"]) for (const d of dirs) {
    const f = path.join(d, name);
    if (!existsSync(f)) continue;
    try {
      const raw = JSON.parse(readFileSync(f, "utf8")) as { buildings: { ring: unknown }[] };
      DESTS = footprints(raw.buildings.map((b) => b.ring));
      console.log(`[guard] ${DESTS.length} tp destinations from ${f}`);
      return DESTS;
    } catch (e) { console.error(`[guard] bad ${f}`, e); }
  }
  console.error("[guard] no buildings file found; tp destinations unchecked (quiet window still applies)");
  return (DESTS = null);
}
