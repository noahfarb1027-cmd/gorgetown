import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../world/world";
import type { Player } from "../player";
import type { Net } from "../net";
import { Avatar } from "../avatar";
import { DRAGON_COLOURS, DRAGON_MAX_SHARED, DRAGON_PATTERNS, DRAGON_SEG_KEY, parseDragonSeg, type DragonMsg, type DragonPattern, type DragonSeg } from "../../../shared/dragon";
import { dragonForce, isDragonDay, loadDragonCalendar, nyToday, paradeStarts } from "./dragon_calendar";
import { inbox } from "../ui/inbox";

/**
 * Dragon Day parade (docs/SPECS.md §12). On Dragon Day (data: /campus/calendar.json; `?dragon=1` forces it) a
 * long segmented NPC dragon leaves Rand Hall at 13:00 America/New_York and walks the traditional route across the
 * Arts Quad (between McGraw Hall and Goldwin Smith), past Olin/Uris and the tower, onto Ho Plaza by Willard Straight.
 * It repeats every 30 min that afternoon. `?dragon=parade` starts one ~8 s after load (`&dragonAt=<s>` joins it s seconds in).
 *
 * Position along the route is a pure function of the wall clock, so every client sees the dragon in the same place.
 * One body segment wears the player's own design from the Rand build mini-game (localStorage "gt_dragon_seg");
 * when a game server is connected, other players' designs arrive over the `dragon` message and fill more segments;
 * the rest are procedural. Generic crowd avatars line the route (no real people, no logos). A generic "phoenix"
 * figure (the engineers' rival, a real tradition) waits mid-quad and flaps when the dragon passes.
 *
 * Draw calls: body shells, ridge, poles and each pattern are one InstancedMesh each; the head is ~9 meshes.
 */
export interface DragonHost {
  scene: THREE.Scene;
  world: World;
  player: Player;
  toast(text: string, ms?: number): void;
  /** Optional: share segment designs through the game server when connected. */
  net?: Net;
}

/** Route (game coords: +x east, +z south). Verified against buildings2.json footprints:
 *  Rand 2017 x 71–123 z −477…−451 (main door 88.6,−451.5) · Sibley 2004 z −449…−422 · Lincoln 2008 x 25–74 z −384…−321 ·
 *  McGraw 2003 east face x −95 · Goldwin Smith 2013 west face x 27 · Morrill 2001 east face x −96 ·
 *  Olin 2047 west face x −60 / Uris Library 2010 east face x −79 (z −124…−62) · Sage Chapel 2005 west face x −62 ·
 *  Willard Straight 2020 east face x −108. */
const ROUTE: [number, number][] = [
  [88.6, -446], [86, -428], [72, -406], [45, -402], [10, -392], [-22, -362], [-34, -320], [-35, -275], [-36, -230],
  [-42, -185], [-58, -146], [-69, -122], [-70, -92], [-71, -66], [-74, -40], [-82, -12], [-92, 12],
];
const N = 26, SPACING = 1.32, SPEED = 1.25, BODY_Y = 1.85, REST_S = 75;
const BODY_LEN = (N + 1) * SPACING;
const CROWD = 14;
const LOOKS = ["#2f6db3", "#d9d2c3", "#3e6b4f", "#c9772b", "#6b4fa0", "#3a3a3a", "#8a8f96", "#a33b3b", "#e3c35a", "#4c7d8c"];
const SKIN = ["#f1c9a5", "#c68c5e", "#e0ac69", "#7a4b2a", "#a56b43", "#ffdbac"];

function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

function readSaved(): DragonSeg | null {
  try { return parseDragonSeg(JSON.parse(localStorage.getItem(DRAGON_SEG_KEY) || "null")); } catch { return null; }
}

// ── segment geometry (local: forward +z, shell on top, centre at y 0) ──
function shellGeo() {
  const g = new THREE.CylinderGeometry(1, 1, SPACING * 0.96, 16, 1, true, -0.14 * Math.PI, 1.28 * Math.PI);
  g.rotateZ(Math.PI / 2); g.rotateY(Math.PI / 2); return g;
}
function patternGeo(p: DragonPattern): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (p === "scales") {
    for (const side of [-1, 1]) for (let row = 0; row < 3; row++) for (let i = 0; i < 3; i++) {
      const a = 0.35 + row * 0.38, g = new THREE.CircleGeometry(0.2, 8, Math.PI, Math.PI);
      const m = new THREE.Object3D(); m.position.set(side * Math.cos(a) * 1.015, Math.sin(a) * 1.015, -0.42 + i * 0.42 + (row % 2) * 0.2 - 0.1);
      m.lookAt(m.position.x * 2, m.position.y * 2, m.position.z); m.updateMatrix(); g.applyMatrix4(m.matrix); parts.push(g);
    }
  } else if (p === "stripes") {
    const g = new THREE.TorusGeometry(1.02, 0.12, 4, 18, 1.2 * Math.PI); g.rotateZ(-0.1 * Math.PI); parts.push(g);
  } else if (p === "spikes") {
    for (const z of [-0.32, 0.32]) { const g = new THREE.ConeGeometry(0.16, 0.62, 5); g.rotateX(-0.35); g.translate(0, 1.28, z); parts.push(g); }
  } else {
    const s = new THREE.Shape(); s.moveTo(0, 0.55); s.lineTo(0, -0.55); s.lineTo(0.75, -0.75); s.lineTo(0, 0.55);
    for (const side of [-1, 1]) { const g = new THREE.ShapeGeometry(s); g.rotateY(Math.PI / 2); g.rotateZ(side * -2.2); g.translate(side * 0.95, 0.1, 0); parts.push(g); }
  }
  return mergeGeometries(parts, false) ?? parts[0];
}

function procedural(rand: () => number, theme: [string, string, string]): DragonSeg {
  const p = DRAGON_PATTERNS[Math.floor(rand() * DRAGON_PATTERNS.length)];
  // mostly the day's theme, with every few segments a different paper colour so it reads as "many hands"
  const c0 = rand() < 0.7 ? theme[0] : DRAGON_COLOURS[Math.floor(rand() * DRAGON_COLOURS.length)];
  const c1 = rand() < 0.6 ? theme[1] : DRAGON_COLOURS[Math.floor(rand() * DRAGON_COLOURS.length)];
  return { p, c: [c0, c1 === c0 ? theme[2] : c1, theme[2]] };
}

type Phase = "idle" | "soon" | "live";

export class DragonParade {
  private root = new THREE.Group();
  private curve: THREE.CatmullRomCurve3;
  private L: number;
  private hs: Float32Array = new Float32Array(0);
  private shells: THREE.InstancedMesh;
  private ridge: THREE.InstancedMesh;
  private poles: THREE.InstancedMesh;
  private pats = new Map<DragonPattern, THREE.InstancedMesh>();
  private slot = new Map<DragonPattern, number[]>();
  private designs: DragonSeg[] = [];
  private head = new THREE.Group();
  private jaw = new THREE.Group();
  private headMat = new THREE.MeshStandardMaterial({ color: "#b8322a", roughness: 0.7, side: THREE.DoubleSide });
  private tag: THREE.Sprite;
  private crowd: { a: Avatar; s: number }[] = [];
  private phoenix: THREE.Group;
  private wings: THREE.Object3D[] = [];
  private phoenixS = 300;
  private phase: Phase = "idle";
  private starts: number[] = [];
  private day = "";
  private dayOn = false;
  private forcedAt: number | null = null;
  private told = new Set<string>();
  private checkT = 99;
  private savedStr = "";
  private mine: DragonSeg | null = null;
  private shared: DragonSeg[] = [];
  private netRoom: unknown = null;
  private mineIdx = 2;
  private M = new THREE.Matrix4();
  private Q = new THREE.Quaternion();
  private E = new THREE.Euler(0, 0, 0, "YXZ");
  private P = new THREE.Vector3();
  private S = new THREE.Vector3();
  private col = new THREE.Color();
  private t = 0;

  constructor(private h: DragonHost) {
    loadDragonCalendar().then(() => (this.checkT = 99));
    if (dragonForce() === "parade") {
      // dev aid: `&dragonAt=<s>` joins the forced parade <s> seconds in (screenshots / QA)
      const at = Number(new URLSearchParams(location.search).get("dragonAt"));
      this.forcedAt = Number.isFinite(at) && at > 0 ? Date.now() - at * 1000 : Date.now() + 8000;
    }
    this.curve = new THREE.CatmullRomCurve3(ROUTE.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, "centripetal");
    this.curve.arcLengthDivisions = 600; this.curve.updateArcLengths();
    this.L = this.curve.getLength();
    this.root.name = "dragon-day"; this.root.visible = false;

    const white = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.85, side: THREE.DoubleSide, ...o });
    this.shells = new THREE.InstancedMesh(shellGeo(), white(), N);
    this.ridge = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.12, SPACING * 0.96).translate(0, 1.04, 0), white({ roughness: 0.6 }), N);
    const poleGeo = mergeGeometries([new THREE.CylinderGeometry(0.05, 0.05, 1, 6).translate(0, 0.5, 0), new THREE.CylinderGeometry(0.12, 0.12, 0.06, 8).translate(0, 0.03, 0)], false)!;
    this.poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: "#5a4632", roughness: 0.8 }), 2 * N + 2);
    for (const m of [this.shells, this.ridge, this.poles]) { m.frustumCulled = false; this.root.add(m); }
    for (const p of DRAGON_PATTERNS) { const m = new THREE.InstancedMesh(patternGeo(p), white(), N); m.frustumCulled = false; m.count = 0; this.pats.set(p, m); this.root.add(m); }
    this.buildHead();
    this.root.add(this.head);
    this.tag = this.makeTag("Your segment");
    this.root.add(this.tag);
    this.phoenix = this.buildPhoenix();
    this.root.add(this.phoenix);
    h.scene.add(this.root);
    this.refreshDesigns();
  }

  // ── construction ──
  private buildHead() {
    const H = this.head, mat = this.headMat;
    const box = (w: number, hh: number, d: number, x: number, y: number, z: number, m: THREE.Material = mat, parent: THREE.Object3D = H) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), m); o.position.set(x, y, z); parent.add(o); return o; };
    box(1.7, 1.15, 1.7, 0, 0.35, 0.2); // skull
    box(1.4, 0.5, 1.6, 0, 0.12, 1.65); // upper jaw / snout
    // lower jaw on a hinge (the big jaw)
    this.jaw.position.set(0, -0.15, 0.85); H.add(this.jaw);
    box(1.3, 0.3, 1.9, 0, -0.12, 0.85, mat, this.jaw);
    const toothMat = new THREE.MeshStandardMaterial({ color: "#f6f1e4", roughness: 0.5 });
    const teeth: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) for (let i = 0; i < 4; i++) { teeth.push(new THREE.ConeGeometry(0.07, 0.22, 4).rotateX(Math.PI).translate(side * 0.55, -0.12, 1.05 + i * 0.32)); teeth.push(new THREE.ConeGeometry(0.06, 0.18, 4).translate(side * 0.5, 0.06, 0.55 + i * 0.36)); }
    const upper = teeth.filter((_, i) => i % 2 === 0), lower = teeth.filter((_, i) => i % 2 === 1);
    H.add(new THREE.Mesh(mergeGeometries(upper, false)!, toothMat));
    this.jaw.add(new THREE.Mesh(mergeGeometries(lower, false)!, toothMat));
    // big eyes (white + pupil merged per colour)
    const eyeW = new THREE.MeshStandardMaterial({ color: "#fffdf4", roughness: 0.3 }), eyeB = new THREE.MeshStandardMaterial({ color: "#111111", roughness: 0.2 });
    H.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.SphereGeometry(0.34, 14, 10).translate(s * 0.62, 0.78, 0.85)), false)!, eyeW));
    H.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.SphereGeometry(0.16, 10, 8).translate(s * 0.7, 0.8, 1.13)), false)!, eyeB));
    // horns + a paper frill behind the head
    const hornMat = new THREE.MeshStandardMaterial({ color: "#e8c547", roughness: 0.5 });
    H.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.ConeGeometry(0.16, 0.9, 6).rotateX(-0.9).translate(s * 0.5, 1.15, -0.35)), false)!, hornMat));
    const frill = new THREE.Shape(); frill.moveTo(-1.3, 0); for (let i = 0; i <= 8; i++) { const a = Math.PI * (i / 8); frill.lineTo(-Math.cos(a) * (i % 2 ? 1.9 : 1.4), Math.sin(a) * (i % 2 ? 1.9 : 1.4)); } frill.lineTo(1.3, 0);
    const fr = new THREE.Mesh(new THREE.ShapeGeometry(frill), hornMat.clone()); (fr.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    fr.position.set(0, 0.1, -0.7); H.add(fr);
    const nos = new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.CylinderGeometry(0.08, 0.08, 0.05, 8).rotateX(Math.PI / 2).translate(s * 0.35, 0.3, 2.46)), false)!, eyeB); H.add(nos);
  }

  private buildPhoenix(): THREE.Group {
    const g = new THREE.Group();
    const gold = new THREE.MeshStandardMaterial({ color: "#e8a93a", roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide });
    const flame = new THREE.MeshStandardMaterial({ color: "#d2512a", roughness: 0.6, side: THREE.DoubleSide });
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 10).scale(0.8, 1, 1.4), gold); body.position.y = 3.2; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), gold); head.position.set(0, 4.05, 0.75); g.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.4, 5).rotateX(Math.PI / 2), flame); beak.position.set(0, 4.0, 1.2); g.add(beak);
    const wingShape = new THREE.Shape(); wingShape.moveTo(0, 0); wingShape.lineTo(2.6, 0.9); wingShape.lineTo(2.2, 0.1); wingShape.lineTo(2.8, -0.2); wingShape.lineTo(1.9, -0.5); wingShape.lineTo(2.2, -0.9); wingShape.lineTo(0, -0.5);
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.position.set(side * 0.45, 3.4, 0); pivot.scale.x = side;
      const w = new THREE.Mesh(new THREE.ShapeGeometry(wingShape).rotateX(-Math.PI / 2), flame); pivot.add(w); g.add(pivot); this.wings.push(pivot);
    }
    const tail = new THREE.Shape(); tail.moveTo(0, 0); tail.lineTo(-0.6, -2.2); tail.lineTo(0, -1.6); tail.lineTo(0.6, -2.2); tail.lineTo(0, 0);
    const tm = new THREE.Mesh(new THREE.ShapeGeometry(tail), flame); tm.position.set(0, 3.0, -0.9); tm.rotation.x = -1.0; g.add(tm);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 6), new THREE.MeshStandardMaterial({ color: "#5a4632" })); pole.position.y = 1.3; g.add(pole);
    return g;
  }

  private makeTag(text: string) {
    const c = document.createElement("canvas"), g = c.getContext("2d")!;
    g.font = "700 40px Inter, system-ui, sans-serif"; const w = Math.ceil(g.measureText(text).width) + 44; c.width = w; c.height = 66;
    g.font = "700 40px Inter, system-ui, sans-serif"; g.fillStyle = "rgba(179,27,27,0.9)"; g.beginPath(); g.roundRect(0, 2, w, 62, 31); g.fill();
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, 35);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })); s.scale.set((w / 66) * 0.8, 0.8, 1); s.renderOrder = 10; s.visible = false;
    return s;
  }

  // ── designs ──
  private refreshDesigns() {
    const rand = mulberry(hash(nyToday()));
    const themes: [string, string, string][] = [["#3f8f5a", "#e8c547", "#b8322a"], ["#b8322a", "#e8c547", "#1d1d1f"], ["#1d1d1f", "#b8322a", "#efe7d6"], ["#2f6db3", "#efe7d6", "#e07a2e"]];
    const theme = themes[Math.floor(rand() * themes.length)];
    this.headMat.color.set(theme[0]);
    const d: DragonSeg[] = Array.from({ length: N }, () => procedural(rand, theme));
    const mine = this.mine;
    if (mine) d[this.mineIdx] = mine;
    // community segments (server): spread them down the body, skipping the player's slot
    let k = 0;
    for (const s of this.shared.slice(-DRAGON_MAX_SHARED)) {
      if (mine && s.p === mine.p && s.c.join() === mine.c.join()) continue; // our own echo
      const i = 4 + k * 1; if (i >= N - 3) break; d[i] = s; k++;
    }
    this.designs = d;
    for (const p of DRAGON_PATTERNS) this.slot.set(p, []);
    d.forEach((s, i) => {
      this.shells.setColorAt(i, this.col.set(s.c[0]));
      this.ridge.setColorAt(i, this.col.set(s.c[2]));
      this.slot.get(s.p)!.push(i);
    });
    for (const p of DRAGON_PATTERNS) {
      const m = this.pats.get(p)!, list = this.slot.get(p)!;
      m.count = list.length;
      list.forEach((i, j) => m.setColorAt(j, this.col.set(d[i].c[1])));
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    for (const m of [this.shells, this.ridge]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  private syncSaved() {
    let s = ""; try { s = localStorage.getItem(DRAGON_SEG_KEY) || ""; } catch { /* ignore */ }
    if (s === this.savedStr) return false;
    this.savedStr = s; this.mine = readSaved(); this.sent = false;
    return true;
  }
  private sent = false;

  private syncNet() {
    const room = this.h.net?.room;
    if (!room) { this.netRoom = null; return; }
    if (room !== this.netRoom) {
      this.netRoom = room; this.sent = false;
      room.onMessage("dragon", (m: DragonMsg) => {
        if (m?.k !== "segs" || !Array.isArray(m.segs)) return;
        this.shared = m.segs.map(parseDragonSeg).filter((x): x is DragonSeg => !!x);
        this.refreshDesigns();
      });
      room.send("dragon_list", {});
    }
    if (!this.sent && this.mine) { this.sent = true; room.send("dragon_seg", this.mine); }
  }

  // ── schedule ──
  private schedule(now: number) {
    const today = nyToday(new Date(now));
    if (today !== this.day) { this.day = today; this.told.clear(); this.refreshDesigns(); }
    this.dayOn = isDragonDay(new Date(now));
    this.starts = this.dayOn ? paradeStarts(new Date(now)) : [];
    if (this.forcedAt) this.starts = [this.forcedAt, ...this.starts.filter((s) => Math.abs(s - this.forcedAt!) > 10 * 60_000)].sort((a, b) => a - b);
  }

  private duration() { return (this.L - BODY_LEN) / SPEED + REST_S; }

  private sampleHeights() {
    const n = Math.ceil(this.L) + 1; this.hs = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = this.curve.getPointAt(Math.min(1, i / this.L)); this.hs[i] = this.h.world.floorAt(p.x, p.z, 999); }
  }
  private heightAt(s: number) {
    const n = this.hs.length; if (!n) return 0;
    const f = Math.max(0, Math.min(n - 1.001, s)), i = Math.floor(f), k = f - i;
    return this.hs[i] * (1 - k) + this.hs[i + 1] * k;
  }

  private spawnCrowd() {
    if (this.crowd.length) return;
    const rand = mulberry(hash(this.day + "crowd"));
    const tmp = new THREE.Vector3(), tan = new THREE.Vector3();
    for (let i = 0; i < CROWD; i++) {
      const s = 30 + (i / (CROWD - 1)) * (this.L - 50) + (rand() - 0.5) * 12, u = Math.max(0, Math.min(1, s / this.L));
      const p = this.curve.getPointAt(u), side = i % 2 ? 1 : -1; this.curve.getTangentAt(u, tan);
      tmp.set(p.x + -tan.z * side * (5.5 + rand() * 1.5), 0, p.z + tan.x * side * (5.5 + rand() * 1.5));
      this.h.world.collide(tmp, 0.5); // keep out of walls
      const look = { hoodie: LOOKS[Math.floor(rand() * LOOKS.length)], pants: rand() < 0.5 ? "#2b2f3a" : "#6d6a63", skin: SKIN[Math.floor(rand() * SKIN.length)], hat: Math.floor(rand() * 3), goose: rand() < 0.15, jersey: 0 };
      const a = new Avatar(look);
      a.root.position.set(tmp.x, this.h.world.floorAt(tmp.x, tmp.z, 999), tmp.z);
      a.root.lookAt(p.x, a.root.position.y, p.z);
      this.root.add(a.root); this.crowd.push({ a, s });
    }
    // the phoenix waits beside the route mid-quad, facing it
    const u = this.phoenixS / this.L, p = this.curve.getPointAt(u); this.curve.getTangentAt(u, tan);
    const px = p.x + tan.z * 11, pz = p.z - tan.x * 11; // west side of the route
    this.phoenix.position.set(px, this.h.world.floorAt(px, pz, 999), pz); this.phoenix.lookAt(p.x, this.phoenix.position.y, p.z);
  }
  private clearCrowd() { for (const c of this.crowd) this.root.remove(c.a.root); this.crowd = []; }

  // ── per frame ──
  update(dt: number) {
    this.t += dt;
    const now = Date.now();
    if ((this.checkT += dt) > 5) {
      this.checkT = 0;
      this.schedule(now);
      if (this.syncSaved()) this.refreshDesigns();
      this.syncNet();
    }
    if (!this.starts.length) { if (this.phase !== "idle") this.stop(); return; }
    // the parade in progress (or the next one within 5 min)
    const D = this.duration() * 1000;
    let cur: number | null = null, next: number | null = null;
    for (const s of this.starts) { if (now >= s && now < s + D) cur = s; else if (s > now && next === null) next = s; }
    for (const s of this.starts) {
      const k5 = `${s}:5`, k0 = `${s}:0`;
      if (now >= s - 5 * 60_000 && now < s - 30_000 && !this.told.has(k5)) { this.told.add(k5); this.h.toast("🐉 Dragon Day: the parade leaves Rand Hall in 5 minutes. Line the Arts Quad!", 7000); inbox.push({ kind: "event", from: "Dragon Day", text: "The parade leaves Rand Hall in 5 minutes. Line the Arts Quad!" }); }
      if (now >= s && now < s + 60_000 && !this.told.has(k0)) { this.told.add(k0); this.told.add(k5); this.h.toast("🐉 The dragon is on the move! It's crossing the Arts Quad toward Ho Plaza.", 7000); }
    }
    if (cur === null) {
      if (next !== null && next - now < 5 * 60_000) { if (this.phase !== "soon") { this.phase = "soon"; this.ensureWorld(); this.spawnCrowd(); } this.root.visible = true; this.hideDragon(); this.tickCrowd(dt, -1e9); }
      else if (this.phase !== "idle") this.stop();
      return;
    }
    if (this.phase !== "live") { this.phase = "live"; this.ensureWorld(); this.spawnCrowd(); }
    this.root.visible = true;
    const e = (now - cur) / 1000;
    const sHead = Math.min(this.L, BODY_LEN + e * SPEED);
    const walking = sHead < this.L;
    const P = this.h.player.pos;
    const far = Math.hypot(P.x - this.curve.getPointAt(sHead / this.L).x, P.z - this.curve.getPointAt(sHead / this.L).z) > 700;
    if (far) { this.hideDragon(); return; }
    this.pose(sHead, walking);
    this.tickCrowd(dt, sHead);
  }

  private ensureWorld() { if (!this.hs.length) this.sampleHeights(); }

  private hideDragon() { this.shells.visible = this.ridge.visible = this.poles.visible = this.head.visible = false; this.tag.visible = false; for (const m of this.pats.values()) m.visible = false; }

  private stop() {
    this.phase = "idle"; this.root.visible = false; this.clearCrowd();
  }

  private poseAt(s: number, out: THREE.Vector3, tan: THREE.Vector3) {
    const u = Math.max(0, Math.min(1, s / this.L));
    this.curve.getPointAt(u, out); this.curve.getTangentAt(u, tan);
    out.y = this.heightAt(s);
  }

  private tan = new THREE.Vector3();
  private pose(sHead: number, walking: boolean) {
    this.shells.visible = this.ridge.visible = this.poles.visible = this.head.visible = true;
    for (const m of this.pats.values()) m.visible = true;
    const t = this.t, P = this.P, T = this.tan, S = this.S;
    const gait = walking ? 1 : 0.25;
    const patIdx = new Map<DragonPattern, number>(); for (const p of DRAGON_PATTERNS) patIdx.set(p, 0);
    let pi = 0;
    let neckY = 0;
    for (let i = 0; i < N; i++) {
      const s = sHead - (i + 1.2) * SPACING;
      this.poseAt(s, P, T);
      const g = P.y;
      const yaw = Math.atan2(T.x, T.z);
      const pitch = Math.atan2(this.heightAt(s - 0.7) - this.heightAt(s + 0.7), 1.4);
      const bob = Math.sin(t * 2.6 * gait - i * 0.55) * 0.28 * gait + (walking ? 0 : 0.05);
      const sway = Math.sin(t * 1.3 - i * 0.35) * 0.12 * gait;
      const taper = i > N - 7 ? 1 - (i - (N - 7)) * 0.11 : 1;
      const by = g + BODY_Y * (0.75 + 0.25 * taper) + bob;
      this.E.set(pitch, yaw, sway); this.Q.setFromEuler(this.E);
      S.set(taper, taper, 1);
      this.M.compose(this.P.set(P.x, by, P.z), this.Q, S);
      this.shells.setMatrixAt(i, this.M); this.ridge.setMatrixAt(i, this.M);
      const p = this.designs[i].p, j = patIdx.get(p)!; patIdx.set(p, j + 1); this.pats.get(p)!.setMatrixAt(j, this.M);
      if (i === this.mineIdx && this.mine) { this.tag.visible = Math.hypot(this.h.player.pos.x - P.x, this.h.player.pos.z - P.z) < 90; this.tag.position.set(P.x, by + 2.0, P.z); }
      // two carrying poles, swinging like a walking gait
      const legs = by - g - 0.05;
      for (const side of [-1, 1]) {
        const swing = walking ? Math.sin(t * 5.2 - i * 0.9 + (side > 0 ? Math.PI : 0)) * 0.22 : 0;
        const ox = Math.cos(yaw) * side * 0.55, oz = -Math.sin(yaw) * side * 0.55;
        this.E.set(swing, yaw, 0); this.Q.setFromEuler(this.E);
        this.M.compose(this.P.set(P.x + ox, g, P.z + oz), this.Q, S.set(1, legs, 1));
        this.poles.setMatrixAt(pi++, this.M);
      }
      if (i === 0) neckY = by;
    }
    // head leads
    this.poseAt(sHead, P, T);
    const g = P.y, yaw = Math.atan2(T.x, T.z), hy = Math.max(neckY, g + BODY_Y) + 0.35 + Math.sin(t * 2.6 * gait + 0.55) * 0.3 * gait;
    this.head.position.set(P.x, hy, P.z);
    this.head.rotation.set(Math.sin(t * 1.1) * 0.12, yaw + Math.sin(t * 0.7) * 0.25 * gait, 0, "YXZ");
    this.jaw.rotation.x = 0.15 + Math.max(0, Math.sin(t * 2.2)) * 0.45;
    for (const side of [-1, 1]) {
      const swing = walking ? Math.sin(t * 5.2 + (side > 0 ? Math.PI : 0)) * 0.22 : 0;
      const ox = Math.cos(yaw) * side * 0.6, oz = -Math.sin(yaw) * side * 0.6;
      this.E.set(swing, yaw, 0); this.Q.setFromEuler(this.E);
      this.M.compose(this.P.set(P.x + ox, g, P.z + oz), this.Q, S.set(1, hy - g - 0.3, 1));
      this.poles.setMatrixAt(pi++, this.M);
    }
    this.poles.count = pi;
    for (const m of [this.shells, this.ridge, this.poles, ...this.pats.values()]) m.instanceMatrix.needsUpdate = true;
    // phoenix: flaps (a friendly standoff) while the head is near, otherwise rests its wings
    const near = Math.abs(sHead - this.phoenixS) < 30;
    const flap = near ? Math.sin(t * 7) * 0.7 + 0.2 : -0.25 + Math.sin(t * 1.2) * 0.05;
    this.wings.forEach((w) => (w.rotation.z = flap));
  }

  private tickCrowd(dt: number, sHead: number) {
    const P = this.h.player.pos;
    for (const c of this.crowd) {
      const vis = Math.hypot(P.x - c.a.root.position.x, P.z - c.a.root.position.z) < 160;
      c.a.root.visible = vis; if (!vis) continue;
      c.a.emote = Math.abs(sHead - c.s) < 22 ? "cheer" : sHead > c.s ? "wave" : "";
      c.a.anim = 0; c.a.tick(dt, 0);
    }
  }
}
