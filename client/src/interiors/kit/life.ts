/**
 * Life in a room: generic students (instanced, faceless figures — never real people) seated in a share of the
 * room's seats and standing in pairs in open floor, plus lived-in clutter (books, laptops, cups, papers, backpacks)
 * on the room's tables. Seats and table tops are registered by the furniture kit (`Room.seat`, `Room.surface`).
 * Clutter is baked into the room's static batches (no extra draw calls); people are the campus pedestrians' instanced
 * avatar-rig figures (one draw call per LOD), dressed for the day's weather.
 */
import * as THREE from "three";
import type { Room } from "./room";
import { rng } from "./builder";
import { RIG } from "../../avatar_rig";
import { Avatar } from "../../avatar";
import { personNear, personFar } from "../../world/life/geo";
import { personMaterials, inst4, PERSON_ATTRS } from "../../world/life/shaders";
import { TOPS, PUFFERS, PANTS, ACC, pick } from "../../world/life/pedestrians";

export interface Seat { x: number; y: number; z: number; ry: number; kind: "chair" | "sofa" | "bench" | "pew" | "tier"; taken?: boolean }
export interface Surface { x0: number; z0: number; x1: number; z1: number; y: number; ry: number }

const SKIN_N = 6; // shaders.ts uSkin tones
/** Staff crews: dark crew tops with a cap; chef whites at the hot line. */
const STAFF = ["#1d1f22", "#22252b", "#ecebe6", "#2c3a2f"].map((h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b] as readonly number[]; });

// ───────────────────────── eateries: dining halls, cafés, markets ─────────────────────────
/** A standing figure the room's furniture asked for: staff behind a counter, a diner in line, a shopper in an aisle. */
export interface Stand { x: number; y: number; z: number; ry: number; role: "staff" | "queue" | "browse" }
/** Food places (rooms/eatery.ts): clutter becomes plates, trays and cups in front of the diners (seated first), the
 *  room's furniture places staff and queues, and nobody brings a laptop to the salad bar. */
export interface Eatery { kind: "dining" | "cafe" | "market"; stands: Stand[]; diners: Seat[]; /** the whole room is a food place (else: only counter staff / a queue in a mixed room) */ full: boolean }
const EAT = new WeakMap<Room, Eatery>();
export function eateryOf(R: Room): Eatery | undefined { return EAT.get(R); }
/** Mark a room as an eatery (idempotent; the first kind wins unless `force`). */
export function markEatery(R: Room, kind: Eatery["kind"], full = false): Eatery {
  let e = EAT.get(R); if (!e) { e = { kind, stands: [], diners: [], full }; EAT.set(R, e); } else if (full) { e.kind = kind; e.full = true; }
  return e;
}
/**
 * A standing figure at local (x, 0, z) of the builder's current frame, facing local +z. Registers a solid (so walkers
 * and the furniture sealer treat them like furniture); staff get a baked bib apron.
 */
export function stand(R: Room, x: number, z: number, role: Stand["role"], kind: Eatery["kind"] = "dining", apron = "#f4f2ec") {
  const b = R.b, p = b.world(x, 0, z), f = b.world(x, 0, z + 1), ry = Math.atan2(f[0] - p[0], f[2] - p[2]);
  markEatery(R, kind).stands.push({ x: p[0], y: p[1], z: p[2], ry, role });
  R.space.circle(p[0], p[2], 0.27, p[1] - 0.2, p[1] + 1.85);
  if (role === "staff") b.at(x, 0, z, 0, () => { // bib apron + cap brim (the figure itself wears a dark crew top and a cap)
    const fl = R.flat; b.color(apron); b.box(fl, -0.15, 0.5, 0.1, 0.15, 0.86, 0.135, "xXyZ"); b.box(fl, -0.11, 0.86, 0.12, 0.11, 1.16, 0.15, "xXYZ");
    b.color("#2b2622"); b.box(fl, -0.16, 0.84, 0.095, 0.16, 0.87, 0.125, "Z");
  });
}

/** Plates, bowls, cups, trays and cutlery at a diner's place (local frame of the place: the diner on +z). */
const FOOD = ["#c8782a", "#6a9a3a", "#d9c070", "#a8402a", "#e6dcc0", "#7a4a2a", "#c9a23a", "#5a8a4a", "#d96a3a", "#efe3c0"];
function place(R: Room, r: () => number, kind: Eatery["kind"]): number {
  const b = R.b, f = R.flat; let t = 0;
  if (kind === "cafe") { // cup + saucer, maybe a pastry plate, sometimes a laptop
    b.color("#f4f2ec"); b.cyl(f, 0.08, 0, 0.05, 0.075, 0.008, 10); b.cyl(f, 0.08, 0.008, 0.05, 0.045, 0.08, 9, { top: true }); b.color("#3a2416"); b.cyl(f, 0.08, 0.082, 0.05, 0.038, 0.004, 9); t += 70;
    if (r() < 0.6) { b.color("#f4f2ec"); b.cyl(f, -0.12, 0, 0, 0.1, 0.012, 10); b.color(["#c8823a", "#a86a2a", "#e0b060", "#7a3a2a"][(r() * 4) | 0]); b.cbox(f, -0.12, 0.012, 0, 0.11, 0.045, 0.07, "xXYzZ"); t += 50; }
    else if (r() < 0.25) { b.color("#3a3d40"); b.box(f, -0.3, 0, -0.18, 0.02, 0.018, 0.04, "xXYzZ"); b.color("#2b2d2f"); b.box(f, -0.3, 0.018, -0.19, 0.02, 0.21, -0.175, "xXYzZ"); b.occ = false; b.glow([0.42, 0.5, 0.62], [0.5, 0.62, 0.8]); b.box(f, -0.29, 0.03, -0.174, 0.01, 0.2, -0.172, "Z"); b.glow(null); b.occ = true; t += 30; }
    return t;
  }
  // dining: a tray (often), a plate of food, a glass, sometimes a bowl
  if (r() < 0.55) { b.color(["#7a2a24", "#3a3d40", "#5a4a3a", "#2f4a6e"][(r() * 4) | 0]); b.box(f, -0.22, 0, -0.16, 0.22, 0.015, 0.16, "xXYzZ"); t += 10; }
  const y = 0.015;
  b.color("#f4f2ec"); b.cyl(f, 0, y, 0, 0.13, 0.016, 10, { top: true }); t += 40;
  for (let i = 0; i < 2 + ((r() * 2) | 0); i++) { b.color(FOOD[(r() * FOOD.length) | 0]); const a = r() * 6.28, d = 0.05; b.at(Math.cos(a) * d, y + 0.016, Math.sin(a) * d, a, () => b.box(f, -0.045, 0, -0.035, 0.045, 0.02 + r() * 0.025, 0.035, "xXYzZ")); t += 10; }
  b.color(["#c8452a", "#e8a030", "#efe3c0", "#3a2416", "#dfe6e8"][(r() * 5) | 0]); b.cyl(f, 0.17, y, -0.09, 0.033, 0.11, 6, { top: true }); t += 24;
  b.color("#b9bcc0"); b.box(f, -0.17, y, -0.06, -0.155, y + 0.006, 0.1, "Y"); t += 2;
  if (r() < 0.35) { b.color("#efece4"); b.at(-0.03, y, -0.15, 0, () => b.lathe(f, [[0.02, 0], [0.07, 0.01], [0.085, 0.06]], 9, false)); b.color(FOOD[(r() * FOOD.length) | 0]); b.cyl(f, -0.03, y + 0.045, -0.15, 0.075, 0.005, 9); t += 40; }
  return t;
}
/** Eatery clutter: a place setting in front of the chosen diners; trays, condiments and napkins on other tables. */
function eateryClutter(R: Room, e: Eatery, budget: number, seed: number): number {
  const r = rng(seed ^ 0x2c1b), b = R.b, f = R.flat, exits = R.exits.map((x) => x.pos);
  const seats = R.seats.filter((s) => (s.kind === "chair" || s.kind === "bench" || s.kind === "sofa") && exits.every((p) => Math.hypot(p.x - s.x, p.z - s.z) > 1.7 || Math.abs(p.y - s.y) > 2)).sort(() => r() - 0.5);
  const share = e.kind === "cafe" ? 0.4 : 0.42;
  let tt = 0;
  const top = (x: number, z: number, y0: number) => R.surfaces.find((s) => x > s.x0 - 0.02 && x < s.x1 + 0.02 && z > s.z0 - 0.02 && z < s.z1 + 0.02 && s.y > y0 + 0.1 && s.y < y0 + 0.75);
  // only as many places set as there will be diners to sit at them (the people budget is what is left of 39.5k
  // triangles once the room and this clutter are in: addPeople)
  const { near: tN, far: tF } = tris(), stands = Math.min(e.stands.length, 32);
  let nd = Math.min(26, Math.round(seats.length * share));
  const fit = (n: number) => { const m = n + stands, left = 39500 - R.b.tris - n * 130 - 400; return m * tF + Math.min(m, 6) * (tN - tF) <= left; };
  while (nd > 0 && !fit(nd)) nd--;
  for (const s of seats.slice(0, nd)) {
    if (tt > budget) break;
    const fx = Math.sin(s.ry), fz = Math.cos(s.ry), sf = top(s.x + fx * 0.42, s.z + fz * 0.42, s.y); if (!sf) continue;
    // the setting's centre: in from the table edge, toward the table
    let px = s.x + fx * 0.45, pz = s.z + fz * 0.45; px = Math.min(sf.x1 - 0.16, Math.max(sf.x0 + 0.16, px)); pz = Math.min(sf.z1 - 0.16, Math.max(sf.z0 + 0.16, pz));
    e.diners.push(s);
    b.at(px, sf.y, pz, s.ry + Math.PI, () => { tt += place(R, r, e.kind); });
  }
  // napkin dispensers + salt/pepper on some tables, an empty tray left behind on others
  for (const s of R.surfaces) {
    if (tt > budget || r() < 0.55) continue;
    const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
    b.at(cx, s.y, cz, s.ry, () => {
      if (e.kind === "dining" && r() < 0.5) { b.color("#b9bcc0"); b.box(f, -0.05, 0, -0.04, 0.05, 0.13, 0.04, "xXYzZ"); b.color("#f4f2ec"); b.box(f, -0.04, 0.13, -0.03, 0.04, 0.15, 0.03, "xXYzZ"); b.color("#efece4"); b.cyl(f, 0.09, 0, 0, 0.018, 0.08, 6, { top: true }); b.color("#2b2622"); b.cyl(f, 0.13, 0, 0, 0.018, 0.08, 6, { top: true }); tt += 50; }
      else if (e.kind === "cafe") { b.color("#c9a23a"); b.cyl(f, 0, 0, 0, 0.03, 0.09, 7, { top: true }); b.color("#efece4"); b.box(f, 0.06, 0, -0.03, 0.12, 0.08, 0.03, "xXYzZ"); tt += 30; }
    });
  }
  return tt;
}

// ───────────────────────── figures: the shared avatar rig, instanced ─────────────────────────
// Same geometry and vertex-shader posing as campus pedestrians (world/life geo.ts + shaders.ts): one InstancedMesh per
// LOD, seated / standing pose and clothing variants per instance (aAnim.z = sit blend), lit like the player's Avatar
// by the room's hemisphere + key lights. LOD is by camera distance: the nearest `nearCap` figures (as many as the
// room's triangle budget allows) use the full rig, the rest the far LOD.
const SCALE = 0.76, ORIGIN = 0.95 * SCALE; // Avatar.SCALE; body pivot above the soles when standing

interface Fig { x: number; y: number; z: number; yaw: number; sc: number; sit: number; top: readonly number[]; pants: readonly number[]; acc: readonly number[]; hw: number; skin: number; st: number; flags: number }

/** Dress an indoor figure for today's weather, like the pedestrians' dress(): coats kept on in the cold (more by
 *  people standing — just in), tees and shorts when warm; no umbrellas or hats indoors, bags only on the standing. */
function dress(r: () => number, seated: boolean): Omit<Fig, "x" | "y" | "z" | "yaw" | "sc" | "sit"> {
  const C = Avatar.climate, t = C.tempC;
  const skin = Math.floor(r() * SKIN_N);
  const cold = Math.min(0.85, Math.max(0, (9 - t) / 11)) * (seated ? 0.3 : 0.55) + (C.raining || C.snowing ? 0.08 : 0);
  const puffer = r() < cold;
  const pack = !seated && r() < 0.45;
  const warm = Math.min(1, Math.max(0, (t - 15) / 9));
  const top = r() < warm * 0.75 ? 2 : pick([0, 0, 0, 1, 1, 3, 3], r());
  const shorts = !puffer && r() < warm * 0.6;
  const st = top | (shorts ? 4 : 0) | (r() < 0.35 ? 8 : 0);
  const hw = Math.floor(r() * 5) + 8 * (skin >= 3 ? (r() < 0.85 ? 0 : 1) : pick([0, 1, 1, 2, 2, 3, 4, 4, 5, 6], r()));
  return { skin, st, hw, flags: (pack ? 4 : 0) | (puffer ? 8 : 0), top: puffer ? pick(PUFFERS, r()) : pick(TOPS, r()), pants: pick(PANTS, r()), acc: pick(ACC, r()) };
}

/** Triangles a figure can show at most (one hair style, one top variant, pants or shorts, bag), for the budget. */
function shownTris(g: THREE.BufferGeometry): number {
  const lp = g.getAttribute("lp"), n: Record<number, number> = {};
  for (let i = 0; i < lp.count; i += 3) { const v = Math.floor((lp.getY(i) + 0.5) / 16); n[v] = (n[v] ?? 0) + 1; }
  const m = (...vs: number[]) => Math.max(0, ...vs.map((v) => n[v] ?? 0));
  return (n[0] ?? 0) + m(1) + m(2) + m(3) + m(4, 5, 6) + m(7) + m(8, 9) + m(10) + m(11, 12, 13, 14, 15);
}

class Crowd {
  readonly near: THREE.InstancedMesh; readonly far: THREE.InstancedMesh;
  private cam = new THREE.Vector3(1e9, 0, 0); private last = new THREE.Vector3(1e9, 0, 0);
  constructor(private figs: Fig[], private nearCap: number, start: THREE.Vector3, shadows: boolean) {
    const { mat, depth } = personMaterials(), n = Math.max(1, figs.length);
    const mk = (geo: THREE.BufferGeometry, name: string) => {
      for (const a of PERSON_ATTRS) geo.setAttribute(a, inst4(n));
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.count = 0; m.frustumCulled = false; m.castShadow = shadows; m.receiveShadow = shadows; m.customDepthMaterial = depth; m.name = name;
      return m;
    };
    this.near = mk(personNear(true), "people:near"); this.far = mk(personFar(true), "people:far");
    // the camera's position as last rendered (the room's update tick re-sorts the LODs when it has moved)
    this.near.onBeforeRender = this.far.onBeforeRender = (_r, _s, c) => { this.cam.setFromMatrixPosition(c.matrixWorld); };
    this.mats = [mat, depth];
    this.assign(start);
    this.near.computeBoundingSphere(); this.far.computeBoundingSphere();
  }
  mats: THREE.Material[];
  tick() { if (this.cam.x < 1e8 && this.cam.distanceToSquared(this.last) > 0.6 * 0.6) this.assign(this.cam); }
  /** Nearest nearCap figures → near LOD, the rest → far. */
  private assign(c: THREE.Vector3) {
    this.last.copy(c);
    const order = this.figs.map((f, i) => [(f.x - c.x) ** 2 + (f.y + 1 - c.y) ** 2 + (f.z - c.z) ** 2, i] as [number, number]).sort((a, b) => a[0] - b[0]);
    const N = this.near, F = this.far, nA = PERSON_ATTRS.map((a) => N.geometry.getAttribute(a) as THREE.InstancedBufferAttribute), fA = PERSON_ATTRS.map((a) => F.geometry.getAttribute(a) as THREE.InstancedBufferAttribute);
    let nn = 0, nf = 0;
    for (const [, i] of order) {
      const f = this.figs[i], near = nn < this.nearCap, k = near ? nn++ : nf++, m = near ? N : F, A = near ? nA : fA, s = SCALE * f.sc;
      _m.compose(_p.set(f.x, f.y, f.z), _q.setFromAxisAngle(_up, f.yaw), _s.set(s, s, s)); m.setMatrixAt(k, _m);
      A[0].setXYZW(k, f.top[0], f.top[1], f.top[2], f.hw); A[1].setXYZW(k, f.pants[0], f.pants[1], f.pants[2], f.skin);
      A[2].setXYZW(k, f.acc[0], f.acc[1], f.acc[2], f.st); A[3].setXYZW(k, 0, 0, f.sit, f.flags);
    }
    N.count = nn; F.count = nf; N.visible = nn > 0; F.visible = nf > 0; // an empty LOD costs no draw call
    for (const m of [N, F]) { m.instanceMatrix.needsUpdate = true; for (const a of PERSON_ATTRS) (m.geometry.getAttribute(a) as THREE.InstancedBufferAttribute).needsUpdate = true; }
  }
}
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

// ───────────────────────── clutter (baked into the room batches) ─────────────────────────
const COVERS = ["#7a2e22", "#27344a", "#2f4034", "#8a6a3f", "#d9d2c4", "#3b2f3f", "#b5332e", "#c9a23a", "#4a6a8a"];
function clutter(R: Room, s: Surface, r: () => number): number {
  const b = R.b, f = R.flat, w = s.x1 - s.x0, d = s.z1 - s.z0, area = w * d;
  if (area < 0.25 || w < 0.45 || d < 0.38) return 0;
  const n = Math.min(5, Math.floor(area / 0.45 * (0.35 + r() * 0.5))), used: [number, number, number][] = [];
  let tris = 0;
  for (let i = 0; i < n; i++) {
    let x = 0, z = 0, ok = false;
    for (let t = 0; t < 6 && !ok; t++) { x = s.x0 + 0.18 + r() * (w - 0.36); z = s.z0 + 0.16 + r() * (d - 0.32); ok = used.every(([ux, uz, ur]) => Math.hypot(ux - x, uz - z) > ur + 0.2); }
    if (!ok) continue;
    const ry = s.ry + (r() < 0.5 ? Math.PI : 0) + (r() - 0.5) * 0.5, k = r();
    b.at(x, s.y, z, ry, () => {
      if (k < 0.24) { // stack of books
        let y = 0; const m = 1 + ((r() * 3) | 0);
        for (let j = 0; j < m; j++) { const bw = 0.17 + r() * 0.08, bd = 0.23 + r() * 0.06, bh = 0.025 + r() * 0.025; b.color(COVERS[(r() * COVERS.length) | 0]); b.at(0, 0, 0, (r() - 0.5) * 0.4, () => b.box(f, -bw / 2, y, -bd / 2, bw / 2, y + bh, bd / 2, "xXYzZ")); y += bh; tris += 10; }
        used.push([x, z, 0.16]);
      } else if (k < 0.46) { // open laptop facing the sitter (+z of the table frame)
        b.color("#3a3d40"); b.box(f, -0.16, 0, -0.11, 0.16, 0.018, 0.11, "xXYzZ");
        b.color("#2b2d2f"); b.push(new THREE.Matrix4().makeTranslation(0, 0.018, -0.11).multiply(new THREE.Matrix4().makeRotationX(-0.28)));
        b.box(f, -0.16, 0, -0.008, 0.16, 0.21, 0.004, "xXYzZ");
        b.occ = false; b.glow([0.42, 0.5, 0.62], [0.5, 0.62, 0.8]); b.box(f, -0.145, 0.015, 0.0045, 0.145, 0.195, 0.0055, "Z"); b.glow(null); b.occ = true; b.pop();
        tris += 22; used.push([x, z, 0.2]);
      } else if (k < 0.66) { // mug
        b.color(["#efece4", "#b5332e", "#2f4a6e", "#d9c9a0"][(r() * 4) | 0]); b.cyl(f, 0, 0, 0, 0.042, 0.1, 9, { top: true }); b.color("#2a1d15"); b.cyl(f, 0, 0.095, 0, 0.036, 0.004, 9); tris += 36;
        used.push([x, z, 0.06]);
      } else if (k < 0.86) { // papers / open notebook
        b.color("#f4f2ec"); b.box(f, -0.11, 0, -0.15, 0.11, 0.004, 0.15, "Y"); b.color("#e9e4d6"); b.at(0.05, 0.004, 0.02, 0.3, () => b.box(f, -0.11, 0, -0.15, 0.11, 0.003, 0.15, "Y")); tris += 4;
        used.push([x, z, 0.16]);
      } else { // backpack lying on the table
        b.color(["#2f4a6e", "#3a3d40", "#7a2e22", "#3d5a4c", "#c9a23a", "#1f2226"][(r() * 6) | 0]);
        b.box(f, -0.15, 0, -0.1, 0.15, 0.17, 0.12, "xXYzZ"); b.color("#2b2d2f"); b.box(f, -0.12, 0.02, 0.12, 0.12, 0.13, 0.16, "xXYZ"); tris += 20;
        used.push([x, z, 0.2]);
      }
    });
  }
  return tris;
}

/** Bake clutter onto registered table tops (call before the bake). Returns triangles added. */
export function addClutter(R: Room, budget: number, seed: number): number {
  if (new URLSearchParams(location.search).has("noclutter")) return 0;
  const e = EAT.get(R);
  if (e?.full) return e.kind === "market" ? 0 : eateryClutter(R, e, Math.max(budget, Math.min(3800, 37000 - R.b.tris - 7000)), seed);
  const r = rng(seed ^ 0x51ab), list = R.surfaces.slice().sort(() => r() - 0.5);
  let tris = 0;
  for (const s of list) { if (tris > budget) break; if (r() < 0.3) continue; tris += clutter(R, s, r); }
  return tris;
}

/** Seat a share of the room's seats and stand a few pairs in open floor. Adds colliders; returns the meshes and a tick. */
export function addPeople(R: Room, spawn: { pos: [number, number, number]; ry: number }, seed: number, budgetTris: number, k = 1): { meshes: THREE.InstancedMesh[]; tris: number; people: number; mats: THREE.Material[]; tick: (() => void) | null } {
  const q = new URLSearchParams(location.search), none = { meshes: [], tris: 0, people: 0, mats: [], tick: null };
  if (q.has("nopeople") || R.o.people === false) return none;
  const r = rng(seed ^ 0x9e37), S = R.space, avoid = [spawn.pos, ...R.exits.map((e) => [e.pos.x, e.pos.y, e.pos.z]), ...R.hotspots.map((h) => [h.pos.x, h.pos.y, h.pos.z])];
  const far = (x: number, y: number, z: number, d: number) => avoid.every((a) => Math.hypot(a[0] - x, a[2] - z) > d || Math.abs(a[1] - y) > 2);
  // budget: every figure at far LOD, plus the full rig for at least the nearest few (≤ 6) of them
  const { near: tNear, far: tFar } = tris(), minNear = 6;
  const e = EAT.get(R);
  let maxN = Math.max(0, Math.round((e ? 24 + Math.min(8, e.stands.length) : 16) * Math.min(1.5, k)));
  while (maxN > 0 && maxN * tFar + Math.min(maxN, minNear) * (tNear - tFar) > budgetTris) maxN--;
  const figs: Fig[] = [];
  // eateries: staff behind the counters and people in line first (their solids are already in the room's space)
  if (e) for (const role of ["staff", "queue", "browse"] as const) for (const st of e.stands) {
    if (st.role !== role || figs.length >= maxN) continue;
    const sc = role === "staff" ? 0.98 + r() * 0.05 : 0.93 + r() * 0.12, fr = rng((seed + 77 + figs.length * 7919) >>> 0), d = dress(fr, false);
    if (role === "staff") { const crew = pick(STAFF, fr()); Object.assign(d, { top: crew, pants: PANTS[2], acc: crew === STAFF[2] ? STAFF[1] : STAFF[0], st: 3 | 8, flags: 2 }); }
    else d.flags &= ~8; // coats off at the counter
    figs.push({ x: st.x, y: st.y + ORIGIN * sc, z: st.z, yaw: st.ry + Math.PI + (role === "staff" ? 0 : (r() - 0.5) * 0.4), sc, sit: 0, ...d });
  }
  // seated: ~1 in 4 seats, spread through the room (eateries: the diners with a plate in front of them)
  const seats = (e?.full ? e.diners : R.seats).filter((s) => far(s.x, s.y, s.z, 1.6)).sort(() => r() - 0.5);
  const seatedOnly = R.o.crowd === "seated", nSit = e?.full ? Math.min(maxN - figs.length, Math.round(seats.length * Math.min(1, 0.8 * k))) : seatedOnly ? Math.min(maxN, seats.length) : Math.min(Math.ceil(maxN * 0.75), Math.round(seats.length * (0.18 + r() * 0.12) * k));
  for (const s of seats.slice(0, Math.max(0, nSit))) {
    s.taken = true; // the player can't sit on a student
    const sc = 0.94 + r() * 0.1, c = Math.cos(s.ry), sn = Math.sin(s.ry), fr = rng((seed + figs.length * 7919) >>> 0);
    // the seat faces (sin ry, cos ry); hips 7.5 cm above the seat (as the Avatar sits, avatar.ts), a touch back on
    // deep sofas and pews; the body faces −z, so it turns by ry + π
    const back = s.kind === "sofa" ? 0.06 : s.kind === "pew" ? 0.04 : 0;
    figs.push({ x: s.x - sn * back, y: s.y + 0.075 - RIG.hipY * SCALE * sc, z: s.z - c * back, yaw: s.ry + Math.PI, sc, sit: 1, ...dress(fr, true) });
    // knees and shins reach past the seat: a solid so walkers never pass through a sitter
    const kx = s.x + sn * 0.12, kz = s.z + c * 0.12;
    S.obox(kx, kz, 0.46, 0.66, s.ry, s.y - 0.5, s.y + 0.9);
  }
  // standing pairs in open floor, away from doors and the spawn point
  const E = S.extent(), y0 = spawn.pos[1], area = (E.x1 - E.x0) * (E.z1 - E.z0);
  const pairs = seatedOnly ? 0 : e?.full ? Math.min(1, Math.floor((maxN - figs.length) / 2)) : Math.min(Math.floor((maxN - figs.length) / 2), Math.round((R.o.pairs ?? (area > 400 ? 3 : area > 150 ? 2 : area > 90 ? 1 : 0)) * k));
  const p = new THREE.Vector3(), clear = (x: number, z: number, rad: number) => { if (!S.has(x, z)) return false; const y = S.floorAt(x, z, y0); if (Math.abs(y - y0) > 0.6) return false; p.set(x, y, z); S.collide(p, rad); return Math.hypot(p.x - x, p.z - z) < 1e-3; };
  for (let k = 0, tries = 0; k < pairs && tries < 80; tries++) {
    const x = E.x0 + 1 + r() * (E.x1 - E.x0 - 2), z = E.z0 + 1 + r() * (E.z1 - E.z0 - 2), a = r() * Math.PI, dx = Math.cos(a) * 0.45, dz = Math.sin(a) * 0.45;
    const cr = 1.6; if (!far(x, y0, z, R.o.pairs ? 2 : 3) || !clear(x, z, cr) || !clear(x + dx, z + dz, cr * 0.9) || !clear(x - dx, z - dz, cr * 0.9)) continue;
    const y = S.floorAt(x, z, y0), face = Math.atan2(dx, dz); // the pair face each other along the axis between them
    for (const [sx, ry] of [[1, face + Math.PI], [-1, face]] as [number, number][]) {
      const sc = 0.93 + r() * 0.12, fr = rng((seed + 31 + figs.length * 7919) >>> 0);
      figs.push({ x: x + sx * dx, y: y + ORIGIN * sc, z: z + sx * dz, yaw: ry + Math.PI + (r() - 0.5) * 0.5, sc, sit: 0, ...dress(fr, false) });
    }
    S.obox(x, z, 0.62, 1.42, -a + Math.PI / 2, y - 0.3, y + 1.9); // one solid for the pair (no slot between them)
    k++;
  }
  if (!figs.length) return none;
  const nearCap = Math.max(0, Math.min(figs.length, Math.floor((budgetTris - figs.length * tFar) / (tNear - tFar))));
  const crowd = new Crowd(figs, nearCap, new THREE.Vector3(spawn.pos[0], spawn.pos[1] + 1.6, spawn.pos[2]), false);
  return { meshes: [crowd.near, crowd.far], tris: nearCap * tNear + (figs.length - nearCap) * tFar, people: figs.length, mats: crowd.mats, tick: () => crowd.tick() };
}
/** Triangles per figure at each LOD (shown, not counting hidden clothing variants). */
let _tris: { near: number; far: number } | null = null;
function tris() { if (!_tris) { const n = personNear(true), f = personFar(true); _tris = { near: shownTris(n), far: shownTris(f) }; n.dispose(); f.dispose(); } return _tris; }
