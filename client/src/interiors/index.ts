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
import { buildHallFloor } from "./rooms/hallfloor";
import { hall as dormHall } from "../dorm/halls";
import { loadSpecs, specFor, type Spec, type SpecRoom } from "./rooms/specdata";
import { buildSpec, specTitle, specRoomList, isDirect } from "./rooms/specroom";
import { realFor } from "./rooms/real";
import { dormState } from "../dorm/state";
import { loadPhotoTextures } from "./kit/tex";
import { setTessK, ASYNC_BAKE } from "./kit/room";
import { setMood, completeMood, deriveMood, type Mood, type RawMood } from "./kit/mood";
import { makeProfile } from "./rooms/profile";
import { LINKS, MAIN, ENTRANCES, linkId, type Entrance } from "./rooms/links";

export interface Hotspot { id: string; pos: THREE.Vector3; radius: number; label: string }
/** `to`: "outside", a room id of this building, or "@<fac>:<room>|from=<fac>" (a room of a connected building).
 *  `out`: world (x, z) of the real door an "outside" exit leads to (else the door the player came in by). */
export interface Exit { pos: THREE.Vector3; radius: number; label: string; to: "outside" | string; out?: { x: number; z: number } }
export interface InteriorHandle {
  id: string; title: string; crumbs: string[];
  scene: THREE.Scene;
  space: Space;
  spawn: { pos: THREE.Vector3; ry: number };
  exits: Exit[]; hotspots: Hotspot[];
  /** Chairs, benches, pews and sofas the player can sit on (seat top y, sitter faces (sin ry, cos ry); taken = a student sits there). */
  seats?: { x: number; y: number; z: number; ry: number; kind: string; taken?: boolean }[];
  facts?: { heading: string; body: string }[];
  /** Resolves once the room's light bake (in the bake worker) has landed; enter() / prewarm() wait for it. */
  ready?: Promise<void>;
  update(dt: number, look: WorldLook): void;
  dispose(): void;
}
export interface Interiors {
  /** Every building is enterable: bespoke room if we have one, otherwise a generic interior chosen by building type. */
  describe(rec: BuildingRecord, style: BuildingStyle | null, facts: PlaceFacts | null): { kind: string; bespoke: boolean; title: string };
  /** `at` = world (x, z) of the door used: picks the matching real entrance (rooms/links.ts ENTRANCES). */
  enter(rec: BuildingRecord, style: BuildingStyle | null, facts: PlaceFacts | null, room?: string, at?: { x: number; z: number }): Promise<InteriorHandle>;
  /** Bake rec's entrance room now (host calls it in idle time near a door); the next enter() of it returns it at once. */
  prewarm(rec: BuildingRecord, style: BuildingStyle | null, facts: PlaceFacts | null, at?: { x: number; z: number }): Promise<InteriorHandle | null>;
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
  // prewarm cache: at most one baked entrance room, used once, dropped after 2 minutes (dorm state may have moved on)
  let warm: { id: string; at: number; h: Promise<InteriorHandle> } | null = null;
  const roomAt = (rec: BuildingRecord, at?: { x: number; z: number }) => { const e = entranceAt(fac(rec), at); return e?.room ? (e.variant ? `${e.room}:${e.variant}` : e.room) : undefined; };
  const dropWarm = () => { const w = warm; warm = null; w?.h.then((h) => h.dispose(), () => {}); };
  const api: Interiors = {
    describe(rec, style, facts) {
      const b = BESPOKE[fac(rec)], sp = specFor(fac(rec));
      if (b) return { kind: b.kind, bespoke: true, title: b.title };
      if (sp) return { kind: sp.rooms?.[0]?.kind ?? "building", bespoke: true, title: `${sp.name ?? rec.name ?? "Building"} · ${specTitle(sp)}` };
      const c = ctx(rec, style, facts), k = pickKind(c);
      return { kind: k, bespoke: false, title: `${c.name} · ${genericTitle(c)}` };
    },
    prewarm(rec, style, facts, at) {
      const room = roomAt(rec, at), id = rec.id + "|" + (room ?? "");
      if (warm?.id === id && performance.now() - warm.at < 120000) return warm.h;
      dropWarm();
      const h = bake(rec, style, facts, room);
      warm = { id, at: performance.now(), h };
      return h.catch(() => { if (warm?.h === h) warm = null; return null; });
    },
    async enter(rec, style, facts, room, at) {
      // walking in through a real door: the entrance it leads to (rooms/links.ts)
      const ent = entranceAt(fac(rec), at);
      if (!room && ent?.room) room = ent.variant ? `${ent.room}:${ent.variant}` : ent.room;
      if (warm?.id === rec.id + "|" + (room ?? "") && performance.now() - warm.at < 120000) { const h = warm.h; warm = null; performance.mark("gt:warm-hit"); return h; }
      dropWarm();
      return bake(rec, style, facts, room);
    },
  };
  return api;
  async function bake(rec: BuildingRecord, style: BuildingStyle | null, facts: PlaceFacts | null, room0?: string): Promise<InteriorHandle> {
    {
      await new Promise((r) => setTimeout(r, 0)); // let the host paint a transition before the bake
      await loadPhotoTextures(); // CC0 material photos: fetched on the first entry only (never on the world's critical path)
      const c = ctx(rec, style, facts), f = fac(rec), b = BESPOKE[f];
      // "<room>|from=<fac>": arriving through the door from a connected building
      let [room, from] = (room0 ?? "").split("|from=") as [string | undefined, string | undefined]; // eslint-disable-line prefer-const
      if (!room) room = undefined;
      // personal dorm room (SPECS §10): "dorm", "dorm:movein", "dorm:visit", "dorm:<template>[:demo]"
      if (room && /^dorm(:|$)/.test(room)) {
        ASYNC_BAKE.on = true;
        let h: InteriorHandle; try { h = buildDorm(c, room, b ? b.first : "lobby"); } finally { ASYNC_BAKE.on = false; }
        await h.ready; // light bake in the worker
        return h;
      }
      // a residence hall's residential floor (rooms/hallfloor.ts): "floor", "floor:sig"
      if (room && /^floor(:|$)/.test(room) && dormHall(f)) {
        ASYNC_BAKE.on = true; setMood(moodOf(c, null, undefined, room));
        let h: InteriorHandle; try { h = buildHallFloor(c, room, b ? b.first : "lobby"); } finally { ASYNC_BAKE.on = false; setMood(null); }
        await h.ready;
        orientSun(h, rec);
        return h;
      }
      // real-life interior specs: lazy-loaded on the first entry (cached afterwards)
      const sp = f ? specFor(f) ?? (await loadSpecs())[f] ?? null : null;
      let h!: InteriorHandle;
      const mood = typeof location !== "undefined" && new URLSearchParams(location.search).get("nomood") === "all" ? null : moodOf(c, sp, b, room);
      // per-room budget (≤ 40k triangles): a room that comes out over it is rebuilt once with coarser vertex lighting
      for (let pass = 0; pass < 2; pass++) {
      setMood(mood); setTessK(pass ? 1.7 : 1); ASYNC_BAKE.on = true;
      try {
      const rl = sp ? real(c, f, sp, b, room) : null;
      if (rl) h = rl;
      else if (b && sp && room && /^s\d+$/.test(room)) h = buildSpec(c, f, sp, room, { prefix: "s", skip: covered(f, b, sp), back: { to: b.first, label: `Back to ${b.title}` } });
      else if (b) { const [rid, variant] = (room ?? b.first).split(":"); c.variant = variant; h = (b.rooms[rid] ?? b.rooms[b.first])(c);
        if (sp && (!room || room === b.first)) specMarkers(h, specRoomList(sp).map((r, i) => ({ id: `s${i}`, name: r.name, i })).filter((r) => !covered(f, b, sp).has(r.i)).sort((p, q) => +!!realFor(f, p.name) * -1 + +!!realFor(f, q.name)).slice(0, 4)); }
      else if (sp && (!room || room === "lobby" || room === "entry" || /^r\d+$/.test(room))) h = buildSpec(c, f, sp, room === "lobby" ? undefined : room, { links: (LINKS[`${f}:entry`] ?? []).map((l) => ({ id: linkId(l, f), name: l.door })) });
      else h = buildGeneric(c, room);
      } finally { setMood(null); setTessK(1); ASYNC_BAKE.on = false; }
      if ((h.scene.userData.stats?.tris ?? 0) <= 40000 || pass) break;
      h.dispose();
      }
      // entrance room of a residence hall: the way to your room (or to move in)
      const hl = dormHall(fac(rec)), entrance = !room || room === b?.first || room === "lobby";
      if (hl && entrance && !(room ?? "").startsWith("dorm")) {
        const home = dormState.home();
        if (home?.fac === hl.fac) roomDoor(h, "Go to your room", "dorm");
        else if (!home) roomDoor(h, `Move in: make ${hl.name} your home dorm`, "dorm:movein");
        // the residential floors: corridor, bathroom, lounge, kitchen (on the other side of the spawn point)
        roomDoor(h, home?.fac === hl.fac ? "Up to your floor" : "Up to a residential floor", "floor", -1);
      }
      await h.ready; // the rest of the room (clutter, light bake in the worker, meshes, people) in later tasks
      linkUp(h, f, b, sp, room, from);
      orientSun(h, rec);
      return h;
    }
  }
}

/**
 * A spec room rebuilt from its real-life fact sheet (rooms/real.ts, docs/INTERIORS.md), or null: room ids keep the spec
 * programme's ("s<i>" in a bespoke building, else "r<i>", a direct-entry building's first room when no id is given).
 */
function real(c: Ctx, f: string, sp: Spec, b: Bespoke | undefined, room: string | undefined): InteriorHandle | null {
  const list = specRoomList(sp), direct = !b && isDirect(sp);
  const id = room ?? (direct ? "r0" : ""), m = /^([rs])(\d+)$/.exec(id);
  if (!m || (m[1] === "s") !== !!b) return null;
  const r = list[+m[2]], rl = r && realFor(f, r.name);
  if (!rl) return null;
  const back = b ? { to: b.first, label: `Back to ${b.title}` } : direct && m[2] === "0" ? null : { to: direct ? "r0" : "entry", label: `Back to the ${(direct ? list[0].name : specTitle(sp)).toLowerCase()}` };
  return rl.build(c, { id, back });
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

/**
 * Connected buildings: make sure every documented link has a door (spec rooms and bespoke builders place real ones;
 * otherwise a labelled door beside the arrival point), spawn at the door from the building you came from, and send
 * "outside" exits to the real door: the entrance you used, or this building's main door after arriving via a link.
 */
function linkUp(h: InteriorHandle, f: string, b: Bespoke | undefined, sp: Spec | null, room: string | undefined, from: string | undefined) {
  const rid = (room ?? (b ? b.first : sp && isDirectSpec(sp) ? "r0" : "entry")).split(":")[0];
  const missing = (LINKS[`${f}:${rid}`] ?? []).filter((l) => !h.exits.some((e) => e.to.startsWith(`@${l.to}:`)));
  if (missing.length) specMarkers(h, missing.map((l) => ({ id: linkId(l, f), name: l.door })));
  if (from) {
    const e = h.exits.find((x) => x.to.startsWith(`@${from}:`));
    if (e) {
      const d = new THREE.Vector3(h.spawn.pos.x - e.pos.x, 0, h.spawn.pos.z - e.pos.z);
      if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
      d.normalize();
      // step in from the door until the spot is open floor that walks back to the room's own arrival point
      for (const k of [1.7, 1.3, 2.2, 2.8, 1.0]) {
        const p = e.pos.clone().addScaledVector(d, k); p.y = h.space.floorAt(p.x, p.z, e.pos.y + 0.5);
        if (canWalk(h.space, p, e.pos) && (canWalk(h.space, p, h.spawn.pos) || k >= 1.7)) { h.spawn.pos.copy(p); h.spawn.ry = Math.atan2(-d.x, -d.z); break; }
      }
    }
    const m = MAIN[f];
    if (m) for (const x of h.exits) if (x.to === "outside" && !x.out) x.out = { x: m[0], z: m[1] };
  }
}
/** Can a walker (r 0.3 m) get from a to within 0.7 m of b in this room's space? (straight-line steering with sliding) */
export function canWalk(S: Space, a: THREE.Vector3, b: THREE.Vector3): boolean {
  const sp = S as unknown as { has?(x: number, z: number): boolean };
  if (sp.has && !sp.has(a.x, a.z)) return false;
  const p = a.clone(), q = new THREE.Vector3();
  for (let i = 0; i < 600; i++) {
    q.set(b.x - p.x, 0, b.z - p.z); const l = q.length(); if (l < 0.7) return true;
    const px = p.x, pz = p.z; p.addScaledVector(q, Math.min(0.1, l) / l); S.collide(p, 0.3); p.y = S.floorAt(p.x, p.z, p.y + 0.4);
    if (Math.hypot(p.x - px, p.z - pz) < 0.01) return false;
  }
  return false;
}
function entranceAt(f: string, at?: { x: number; z: number }): Entrance | null {
  let ent: Entrance | null = null, bd = 14;
  if (at && ENTRANCES[f]) for (const e of ENTRANCES[f]) { const d = Math.hypot(e.x - at.x, e.z - at.z); if (d < bd) { bd = d; ent = e; } }
  return ent;
}

/** The mood a room is built with: the spec room's photographed mood, else the building's, else one derived from era / use. */
function moodOf(c: Ctx, sp: Spec | null, b: Bespoke | undefined, room?: string): Mood {
  const bm = (sp as unknown as { mood?: RawMood } | null)?.mood, rooms = sp ? specRoomList(sp) as (SpecRoom & { mood?: RawMood })[] : [];
  let rm: RawMood | undefined;
  const id = (room ?? b?.first ?? "").split(":")[0];
  if (/^[rs]\d+$/.test(id)) rm = rooms[+id.slice(1)]?.mood;
  else if (sp && !b && !room && isDirectSpec(sp)) rm = rooms[0]?.mood;
  else if (b && COVERS[id]) rm = rooms.find((r) => COVERS[id].test(`${r.name} ${r.kind}`.toLowerCase()))?.mood;
  if (rm || bm) return completeMood(rm, bm, true);
  const k = pickKind(c), P = makeProfile(c, k);
  return deriveMood({ era: P.era, kind: b?.kind ?? k, use: c.facts?.use, name: c.name, year: c.year });
}
const isDirectSpec = (sp: Spec) => /direct|straight into|into the/.test((sp.entry?.type ?? "").toLowerCase()) && !!sp.rooms?.length;

/** Spec rooms a bespoke room already models (by room id ↔ spec room name/kind). */
const COVERS: Record<string, RegExp> = { nave: /nave|chapel/, adwhite: /a\.? ?d\.? white library/, memorial: /memorial room/, kaufmann: /kaufmann/, atrium: /atrium/, lobby: /first floor|lobby/, stacks: /stacks|kroch/, hall: /drill|great hall|main hall|^hall|west pediment room/, kaufmannA: /^$/, rink: /rink|arena/, pool: /pool|natator/, dining: /dining/, galleries: /galler/, view: /view/, reading: /reading room \(main|^reading room/, auditorium: /auditorium/, lounge: /lounge/, room: /student room|guest room/, stair: /stair/, playing: /playing|chime/, belfry: /belfry/ };
export function covered(f: string, b: Bespoke, sp: Spec): Set<number> {
  const out = new Set<number>(), keys = Object.keys(b.rooms);
  specRoomList(sp).forEach((r, i) => { const t = `${r.name} ${r.kind}`.toLowerCase(); if (keys.some((k) => COVERS[k]?.test(t))) out.add(i); });
  void f; return out;
}
/** Doors into the spec rooms a bespoke entrance does not model: labelled markers beside the spawn point. */
function specMarkers(h: InteriorHandle, list: { id: string; name: string }[]) {
  const k0 = h.exits.filter((e) => /^s\d+$|^@/.test(e.to) && e.pos.distanceTo(h.spawn.pos) < 4.5).length;
  list.forEach((r, k1) => { const k = k1 + k0;
    const ry = h.spawn.ry, side = k % 2 ? -1 : 1, d = 1.4 + Math.floor(k / 2) * 1.2;
    const p = h.spawn.pos.clone().add(new THREE.Vector3(Math.cos(ry) * d * side, 0, -Math.sin(ry) * d * side));
    h.exits.push({ pos: p, radius: 0.8, label: `Go to ${r.name.replace(/\s*\(.*\)\s*$/, "")}`, to: r.id });
    if (!p.y && h.spawn.pos.y) p.y = h.spawn.pos.y;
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
function roomDoor(h: InteriorHandle, label: string, to: string, side = 1) {
  const ry = h.spawn.ry, k = side > 0 ? 0.9 : -1.2, p = h.spawn.pos.clone().add(new THREE.Vector3(Math.cos(ry) * k, 0, -Math.sin(ry) * k));
  h.exits.push({ pos: p, radius: side > 0 ? 1.25 : 0.6, label, to });
  const c = document.createElement("canvas"); c.width = 256; c.height = 96; const g = c.getContext("2d")!;
  g.fillStyle = "rgba(30,31,27,.88)"; g.beginPath(); g.roundRect(4, 4, 248, 88, 14); g.fill();
  g.fillStyle = "#f3efe7"; g.font = "500 34px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  // the arrow is drawn, not typed: a "↑" glyph sends the first sign through a 100–180 ms font-fallback lookup
  const txt = to === "dorm" ? "Your room" : to === "floor" ? "Floors" : "Move in", w = g.measureText(txt).width, ax = 114 + w / 2 + 18;
  g.fillText(txt, 114, 50);
  g.beginPath(); g.moveTo(ax, 32); g.lineTo(ax + 11, 46); g.lineTo(ax + 4, 46); g.lineTo(ax + 4, 64); g.lineTo(ax - 4, 64); g.lineTo(ax - 4, 46); g.lineTo(ax - 11, 46); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true }));
  sp.scale.set(0.9, 0.34, 1); sp.position.copy(p).add(new THREE.Vector3(0, 2.05, 0)); sp.renderOrder = 9; sp.name = "decal:roomsign";
  h.scene.add(sp);
  const d = h.dispose.bind(h); h.dispose = () => { t.dispose(); sp.material.dispose(); d(); };
}
