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
import { buildDorm, setDormCanvas } from "./rooms/dorm";
import { hall as dormHall } from "../dorm/halls";
import { dormState } from "../dorm/state";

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
  setDormCanvas(opts.renderer.domElement);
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
      // personal dorm room (SPECS §10): "dorm", "dorm:movein", "dorm:visit", "dorm:<template>[:demo]"
      if (room && /^dorm(:|$)/.test(room)) return buildDorm(c, room, b ? b.first : "lobby");
      let h: InteriorHandle;
      if (b) { const [rid, variant] = (room ?? b.first).split(":"); c.variant = variant; h = (b.rooms[rid] ?? b.rooms[b.first])(c); }
      else h = buildGeneric(c, room);
      // entrance room of a residence hall: the way to your room (or to move in)
      const hl = dormHall(fac(rec)), entrance = !room || room === b?.first || room === "lobby";
      if (hl && entrance && !(room ?? "").startsWith("dorm")) {
        const home = dormState.home();
        if (home?.fac === hl.fac) roomDoor(h, "Go to your room", "dorm");
        else if (!home) roomDoor(h, `Move in: make ${hl.name} your home dorm`, "dorm:movein");
      }
      return h;
    },
  };
}

/** A glowing "Your room" marker + exit next to the spawn point of a residence hall's entrance room. */
function roomDoor(h: InteriorHandle, label: string, to: string) {
  const ry = h.spawn.ry, p = h.spawn.pos.clone().add(new THREE.Vector3(Math.cos(ry) * 0.9, 0, -Math.sin(ry) * 0.9));
  h.exits.push({ pos: p, radius: 1.25, label, to });
  const c = document.createElement("canvas"); c.width = 256; c.height = 96; const g = c.getContext("2d")!;
  g.fillStyle = "rgba(30,31,27,.88)"; g.beginPath(); g.roundRect(4, 4, 248, 88, 14); g.fill();
  g.fillStyle = "#f3efe7"; g.font = "500 34px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(to === "dorm" ? "Your room ↑" : "Move in ↑", 128, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(0.9, 0.34, 1); sp.position.copy(p).add(new THREE.Vector3(0, 2.05, 0)); sp.renderOrder = 9; sp.name = "decal:roomsign";
  h.scene.add(sp);
  const d = h.dispose.bind(h); h.dispose = () => { t.dispose(); sp.material.dispose(); d(); };
}
