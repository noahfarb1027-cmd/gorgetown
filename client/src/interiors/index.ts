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
import { loadSpecs, specFor, type Spec } from "./rooms/specdata";
import { buildSpec, specTitle, specRoomList } from "./rooms/specroom";
import { dormState } from "../dorm/state";
import { loadPhotoTextures } from "./kit/tex";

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
      const b = BESPOKE[fac(rec)], sp = specFor(fac(rec));
      if (b) return { kind: b.kind, bespoke: true, title: b.title };
      if (sp) return { kind: sp.rooms?.[0]?.kind ?? "building", bespoke: true, title: `${sp.name ?? rec.name ?? "Building"} · ${specTitle(sp)}` };
      const c = ctx(rec, style, facts), k = pickKind(c);
      return { kind: k, bespoke: false, title: `${c.name} · ${genericTitle(c)}` };
    },
    async enter(rec, style, facts, room) {
      await new Promise((r) => setTimeout(r, 0)); // let the host paint a transition before the bake
      await loadPhotoTextures(); // CC0 material photos: fetched on the first entry only (never on the world's critical path)
      const c = ctx(rec, style, facts), f = fac(rec), b = BESPOKE[f];
      // personal dorm room (SPECS §10): "dorm", "dorm:movein", "dorm:visit", "dorm:<template>[:demo]"
      if (room && /^dorm(:|$)/.test(room)) return buildDorm(c, room, b ? b.first : "lobby");
      // real-life interior specs: lazy-loaded on the first entry (cached afterwards)
      const sp = f ? specFor(f) ?? (await loadSpecs())[f] ?? null : null;
      let h: InteriorHandle;
      if (b && sp && room && /^s\d+$/.test(room)) h = buildSpec(c, f, sp, room, { prefix: "s", skip: covered(f, b, sp), back: { to: b.first, label: `Back to ${b.title}` } });
      else if (b) { const [rid, variant] = (room ?? b.first).split(":"); c.variant = variant; h = (b.rooms[rid] ?? b.rooms[b.first])(c);
        if (sp && (!room || room === b.first)) specMarkers(h, specRoomList(sp).map((r, i) => ({ id: `s${i}`, name: r.name, i })).filter((r) => !covered(f, b, sp).has(r.i)).slice(0, 4)); }
      else if (sp && (!room || room === "lobby" || room === "entry" || /^r\d+$/.test(room))) h = buildSpec(c, f, sp, room === "lobby" ? undefined : room);
      else h = buildGeneric(c, room);
      // entrance room of a residence hall: the way to your room (or to move in)
      const hl = dormHall(fac(rec)), entrance = !room || room === b?.first || room === "lobby";
      if (hl && entrance && !(room ?? "").startsWith("dorm")) {
        const home = dormState.home();
        if (home?.fac === hl.fac) roomDoor(h, "Go to your room", "dorm");
        else if (!home) roomDoor(h, `Move in: make ${hl.name} your home dorm`, "dorm:movein");
      }
      orientSun(h, rec);
      return h;
    },
  };
}

/**
 * Rooms are built in a local frame (entrance on +z, the building's long axis along x). Rotate the real sun direction
 * (world.look.sunDir, from sky.ts at the real time of day) into that frame so window sun patches fall where they would.
 */
function orientSun(h: InteriorHandle, rec: BuildingRecord) {
  const ring = rec.ring ?? []; if (ring.length < 3) return;
  let best = 1e18, ang = 0;
  for (let d = 0; d < 180; d += 2) {
    const a = (d * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, z] of ring) { const u = x * c + z * s, v = -x * s + z * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const area = (u1 - u0) * (v1 - v0); if (area < best - 1e-6) { best = area; ang = u1 - u0 >= v1 - v0 ? a : a + Math.PI / 2; }
  }
  const c = Math.cos(ang), s = Math.sin(ang), local = new THREE.Vector3(), upd = h.update.bind(h);
  h.update = (dt, look) => {
    const w = look.sunDir; local.set(w.x * c + w.z * s, w.y, -w.x * s + w.z * c);
    upd(dt, { ...look, sunDir: local });
  };
}

/** Spec rooms a bespoke room already models (by room id ↔ spec room name/kind). */
const COVERS: Record<string, RegExp> = { nave: /nave|chapel/, adwhite: /a\.? ?d\.? white library/, memorial: /memorial room/, kaufmann: /kaufmann/, atrium: /atrium/, lobby: /first floor|lobby/, stacks: /stacks|kroch/, hall: /drill|great hall|main hall|^hall/, kaufmannA: /^$/, rink: /rink|arena/, pool: /pool|natator/, dining: /dining/, galleries: /galler/, view: /view/, reading: /reading room \(main|^reading room/, auditorium: /auditorium/, lounge: /lounge/, room: /student room|guest room/, stair: /stair/, playing: /playing|chime/, belfry: /belfry/ };
export function covered(f: string, b: Bespoke, sp: Spec): Set<number> {
  const out = new Set<number>(), keys = Object.keys(b.rooms);
  specRoomList(sp).forEach((r, i) => { const t = `${r.name} ${r.kind}`.toLowerCase(); if (keys.some((k) => COVERS[k]?.test(t))) out.add(i); });
  void f; return out;
}
/** Doors into the spec rooms a bespoke entrance does not model: labelled markers beside the spawn point. */
function specMarkers(h: InteriorHandle, list: { id: string; name: string }[]) {
  list.forEach((r, k) => {
    const ry = h.spawn.ry, side = k % 2 ? -1 : 1, d = 1.4 + Math.floor(k / 2) * 1.2;
    const p = h.spawn.pos.clone().add(new THREE.Vector3(Math.cos(ry) * d * side, 0, -Math.sin(ry) * d * side));
    h.exits.push({ pos: p, radius: 0.8, label: `Go to ${r.name.replace(/\s*\(.*\)\s*$/, "")}`, to: r.id });
    const c = document.createElement("canvas"); c.width = 320; c.height = 80; const g = c.getContext("2d")!;
    g.fillStyle = "rgba(30,31,27,.82)"; g.beginPath(); g.roundRect(4, 4, 312, 72, 12); g.fill();
    g.fillStyle = "#f3efe7"; g.font = "500 26px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    const n = r.name.replace(/\s*\(.*\)\s*$/, ""); g.fillText(n.length > 22 ? n.slice(0, 21) + "…" : n, 160, 42);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
    sp.scale.set(1.1, 0.28, 1); sp.position.copy(p).add(new THREE.Vector3(0, 2.1, 0)); sp.renderOrder = 9; sp.name = "decal:specdoor";
    h.scene.add(sp);
    const dsp = h.dispose.bind(h); h.dispose = () => { t.dispose(); sp.material.dispose(); dsp(); };
  });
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
