/**
 * Interiors: what happens when a player walks through a door.
 * Every building is enterable — a bespoke room where we have one, otherwise a generic interior chosen by building type.
 * Rooms are self-contained scenes in local coordinates (floor near y = 0, entrance on the +z side, player faces −z),
 * lit by a CPU bake into two vertex-colour sets (day / night) blended by `look.night`.
 * `scene.userData.exposure` = recommended ACES exposure; `scene.userData.stats` = { tris, meshes, bakeMs };
 * `scene.userData.openings` (belfry) = world-space arch openings the host may render the campus through.
 */
import * as THREE from "three";
import type { BuildingRecord, BuildingStyle, PlaceFacts, Space, WorldLook } from "../world/types";
import type { Ctx } from "./ctx";
import { buildGeneric, pickKind, genericTitle } from "./rooms/generic";
import { BESPOKE } from "./rooms/bespoke";

export interface Hotspot { id: string; pos: THREE.Vector3; radius: number; label: string }
export interface Exit { pos: THREE.Vector3; radius: number; label: string; to: "outside" | string }
export interface InteriorHandle {
  id: string; title: string; crumbs: string[];
  scene: THREE.Scene;
  space: Space;
  spawn: { pos: THREE.Vector3; ry: number };
  exits: Exit[]; hotspots: Hotspot[];
  facts?: { heading: string; body: string }[];
  update(dt: number, look: WorldLook): void;
  dispose(): void;
}
export interface Interiors {
  /** Every building is enterable: bespoke room if we have one, otherwise a generic interior chosen by building type. */
  describe(rec: BuildingRecord, style: BuildingStyle | null, facts: PlaceFacts | null): { kind: string; bespoke: boolean; title: string };
  enter(rec: BuildingRecord, style: BuildingStyle | null, facts: PlaceFacts | null, room?: string): Promise<InteriorHandle>;
}

/** Bespoke building: its rooms by id, the default room, and a display title. */
export interface Bespoke { kind: string; title: string; first: string; rooms: Record<string, (c: Ctx) => InteriorHandle> }

export function createInteriors(opts: { renderer: THREE.WebGLRenderer; quality: "high" | "low" }): Interiors {
  const ctx = (rec: BuildingRecord, style: BuildingStyle | null, facts: PlaceFacts | null): Ctx => {
    const built = facts?.built ?? Number((rec as any).built) ?? undefined;
    return { rec, style, facts, quality: opts.quality, name: (facts?.name ?? rec.name ?? "Campus Building").replace(/\s+/g, " ").trim(), year: built && built > 1700 ? built : undefined, zone: facts?.zone ?? "Cornell Campus" };
  };
  const fac = (rec: BuildingRecord) => rec.fac ?? (rec as any).code ?? "";
  return {
    describe(rec, style, facts) {
      const b = BESPOKE[fac(rec)];
      if (b) return { kind: b.kind, bespoke: true, title: b.title };
      const c = ctx(rec, style, facts), k = pickKind(c);
      return { kind: k, bespoke: false, title: `${c.name} · ${genericTitle(c)}` };
    },
    async enter(rec, style, facts, room) {
      await new Promise((r) => setTimeout(r, 0)); // let the host paint a transition before the bake
      const c = ctx(rec, style, facts), b = BESPOKE[fac(rec)];
      if (b) { const [rid, variant] = (room ?? b.first).split(":"); c.variant = variant; return (b.rooms[rid] ?? b.rooms[b.first])(c); }
      return buildGeneric(c, room);
    },
  };
}
