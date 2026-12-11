import * as THREE from "three";
import { loadTrees } from "./bindecode";
import { startCampusLoad } from "./prefetch";
import { Terrain, Ground } from "./terrain";
import { Environment, gameNow } from "./sky";
import { Buildings, COLLIDE, pushOutBox } from "./buildings";
import { Props } from "./props";
import { Water } from "./water";
import { Backdrop } from "./backdrop";
import { Bridges } from "./bridges";
import { Paths } from "./paths";
import { Edges, EDGE, GROUND_OK, GROUND_STEEP, GROUND_WATER, type GroundKind } from "./edges";
import { campusJSON } from "./prefetch";
import { Obstacles } from "./obstacles";
import { Collectibles } from "./collectibles";
import { buildLandmarks, LANDMARK_BOXES, LANDMARK_SOLIDS } from "./landmarks";
import { installWalkQA } from "./walkqa";
import { buildVenuesAsync, type Venues } from "./venues"; // venues/: bespoke athletic venues
import type { Space, WorldLook } from "./types";
import { warmGpu } from "../gpuwarm";

interface Vegetation {
  group: THREE.Group;
  setTrees(data: Float32Array, species?: string[]): void;
  update(camera: THREE.PerspectiveCamera, look: WorldLook, dt: number): void;
  stats(): Record<string, number>;
}
const vegMods = import.meta.glob("./veg/index.ts");

export type Quality = "high" | "low";

/** The exterior world: everything outdoors, and the Space the player walks on. */
export class World implements Space {
  terrain!: Terrain;
  ground!: Ground;
  env!: Environment;
  buildings!: Buildings;
  props!: Props;
  water = new Water();
  backdrop = new Backdrop();
  veg: Vegetation | null = null;
  obstacles = new Obstacles();
  bridges!: Bridges;
  /** The road / path network and its surveyed profiles (paths.ts); graded: what grading moved. */
  paths: Paths | null = null;
  graded: { moved: number; most: number; mostAt: [number, number] } | null = null;
  /** Gorge rims and water (edges.ts): what every mover is held back from. */
  edges: Edges | null = null;
  venues: Venues | null = null; // venues/
  /** Where the last collide() left the player (swept collision; see collide). */
  private lastPos = new THREE.Vector3(NaN, 0, 0);
  private sub = new THREE.Vector3();
  collectibles!: Collectibles;
  private envT = 0;
  private lookKey = "";

  constructor(public scene: THREE.Scene, private renderer: THREE.WebGLRenderer, public quality: Quality) {}

  async load(base = "/campus", onProgress?: (pct: number, label: string) => void) {
    const P = (p: number, l: string) => onProgress?.(p, l);
    P(0.05, "Reading the land");
    // Every critical download is in flight at once (main.ts started them at bundle start: earlyload.ts / prefetch.ts),
    // instead of terrain → ground → buildings one after another; each stage below awaits only its own files.
    startCampusLoad(base);
    this.terrain = await Terrain.load(base);
    // roads and paths graded into the terrain before anything is built on it (paths.ts); ?grade=0 for QA comparisons
    this.paths = await Paths.load(base);
    if (this.paths && new URLSearchParams(location.search).get("grade") !== "0") {
      const water = (await campusJSON<{ ring: [number, number][] }[]>(`${base}/water.json`)) ?? [];
      this.graded = this.paths.grade(this.terrain, water, () => false);
    }
    // gorge rims and water, on the graded terrain (edges.ts; ?edges=0 turns the rule off for QA comparisons)
    if (new URLSearchParams(location.search).get("edges") !== "0") {
      try { this.edges = new Edges(this.terrain, (await campusJSON<{ kind?: string; ring?: [number, number][] }[]>(`${base}/water.json`)) ?? [], this.paths?.profiles.map((p) => p.way) ?? []); }
      catch (e) { console.warn("edges", e); }
    }
    this.env = new Environment(this.scene, this.renderer, this.quality);
    this.env.loadWeather().then(() => this.pushLook(true));
    this.ground = new Ground(this.terrain, base, this.quality);
    this.scene.add(this.ground.mesh);
    P(0.15, "Laying paths and roads");
    // the ground's far map decodes off the main thread while the buildings are surveyed (nothing draws before load ends)
    const groundP = this.ground.init(base);
    this.buildings = new Buildings(this.terrain, this.renderer, this.quality);
    this.scene.add(this.buildings.group);
    await this.buildings.load(base, (l, f) => P(0.25 + 0.43 * (f ?? 0), l));
    await groundP;
    const bridges = new Bridges(this.terrain); bridges.build(this.buildings.list.map((b) => b.rec), this.paths?.spans() ?? [], this.paths?.profiles ?? []); this.scene.add(bridges.group); this.bridges = bridges;
    this.scene.add(buildLandmarks(this.terrain));
    await new Promise<void>((r) => setTimeout(r, 0));
    try { this.venues = await buildVenuesAsync(this.terrain, () => this.env.look.night, this.quality); this.scene.add(this.venues.group); } catch (e) { console.warn("venues", e); } // venues/ (one venue per task)
    P(0.7, "Planting trees");
    this.props = new Props(this.terrain, this.quality);
    this.scene.add(this.props.group, this.water.group, this.backdrop.group);
    // The far horizon (terrain + 4 MB aerial) streams in after the player can already see campus.
    this.backdrop.load(base, this.terrain, this.renderer, (o) => this.precompile(o)).then(() => this.water.load(base, this.backdrop.lake)).catch((e) => console.warn("backdrop", e));
    // Trees stream in right after the first frame (−1 MB on the critical path); props are small and needed for collisions.
    // With deferVeg the trunks (collision) still arrive now; the trees' textures, GPU upload and shaders wait for
    // startDeferred() (main.ts: after "Campus ready").
    this.vegP = this.loadVeg(base).catch((e) => { console.warn("vegetation", e); });
    await this.props.load(base);
    this.props.addObstacles(this.obstacles);
    this.collectibles = new Collectibles(this.terrain); this.scene.add(this.collectibles.group); await this.collectibles.load(base);
    for (const o of LANDMARK_BOXES) this.obstacles.addBox(o.x, o.z, o.hx, o.hz, o.rot, o.kind);
    installWalkQA(this);
    await this.buildings.texReady;
    P(1, "Ready");
    this.pushLook(true);
  }

  /** Where draws into the visible canvas may go (main.ts: after a frame is rendered, before it is presented). */
  frameSlot: (() => Promise<void>) | null = null;
  /** Hold the trees' build (textures, upload, shader compile) until startDeferred(). */
  deferVeg = false;
  private vegP: Promise<void> | null = null;
  private vegGo: ((camera: THREE.Camera | null) => void) | null = null;
  private vegGate = new Promise<THREE.Camera | null>((r) => (this.vegGo = r));
  /** Start the deferred loads (trees). Resolves once they are in the scene. */
  startDeferred(camera: THREE.Camera | null = null): Promise<void> {
    this.vegGo?.(camera); this.vegGo = null;
    return this.vegP ?? Promise.resolve();
  }

  private async loadVeg(base: string) {
    const mod = Object.values(vegMods)[0];
    if (!mod) return;
    try {
      const m = (await mod()) as { createVegetation: (o: { renderer: THREE.WebGLRenderer; quality: Quality }) => Promise<Vegetation> };
      // pre-compressed (the CDN does not compress .bin), unpacked in a worker, shared with life/ and the games; raw fallback
      const data = await loadTrees(base);
      if (!data) return;
      // tree trunks are solid (shrubs aren't): radius grows with tree height
      for (let i = 0; i + 7 < data.length; i += 8) {
        if (data[i + 5] === 4) continue;
        this.obstacles.add(data[i], data[i + 1], Math.min(0.55, Math.max(0.16, data[i + 3] * 0.016)), "tree");
      }
      let species: string[] | undefined;
      try { const j = await fetch(`${base}/trees.json`); if (j.ok) species = (await j.json()).species; } catch { /* optional */ }
      const camera = this.deferVeg ? await this.vegGate : null;
      const veg = await m.createVegetation({ renderer: this.renderer, quality: this.quality });
      veg.setTrees(data, species);
      if (camera) {
        // programs, pipelines and buffer uploads off the visible frame: in the scene but hidden, warmed a few pools per
        // frame (gpuwarm.ts; draws land in frameSlot, between a frame's render and its present)
        await new Promise<void>((r) => setTimeout(r, 0));
        veg.group.visible = false;
        this.scene.add(veg.group);
        try { await warmGpu(this.renderer, this.scene, camera, undefined, { root: veg.group, slot: this.frameSlot ?? undefined, budget: 8 }); }
        catch (e) { console.warn("warm trees", e); }
        veg.group.visible = true;
      }
      this.scene.add(veg.group);
      this.veg = veg;
    } catch (e) { console.warn("vegetation unavailable", e); }
  }

  /**
   * Compile obj's programs (with this scene's lights) before it is first drawn — parallel where
   * KHR_parallel_shader_compile exists. Hidden parts count too (pools that start invisible), so their first frame
   * doesn't compile them.
   */
  async precompile(obj: THREE.Object3D, camera: THREE.Camera = (this.pcam ??= new THREE.PerspectiveCamera())): Promise<void> {
    const hid: THREE.Object3D[] = [];
    obj.traverse((o) => { if (!o.visible) { hid.push(o); o.visible = true; } });
    let p: Promise<unknown> | null = null;
    try { p = this.renderer.compileAsync(obj, camera, this.scene); } catch { /* compiled on first draw instead */ }
    for (const o of hid) o.visible = false; // compile() walked the objects already; only the GPU-side wait remains
    try { await p; } catch { /* compiled on first draw instead */ }
  }
  private pcam: THREE.PerspectiveCamera | null = null;

  get look(): WorldLook { return this.env.look; }

  private pushLook(force = false) {
    if (!this.ground || !this.buildings || !this.props) return;
    const L = this.env.look;
    const key = `${L.night.toFixed(2)}|${L.snow.toFixed(2)}|${L.wet}|${L.season}`;
    if (!force && key === this.lookKey) return;
    this.lookKey = key;
    this.ground.setLook(L); this.buildings.setLook(L); this.props.setLook(L); this.water.setLook(L);
  }

  update(dt: number, focus: THREE.Vector3, camera: THREE.PerspectiveCamera) {
    if ((this.envT += dt) > 20 || this.env.dirty) { this.envT = 0; this.env.dirty = false; this.env.update(gameNow()); this.pushLook(); } // dirty: story clock / weather override
    this.env.follow(focus, camera);
    this.env.tick(dt, focus);
    this.ground.update(focus.x, focus.z);
    this.buildings.update(focus.x, focus.z, dt);
    this.buildings.cullShadows(camera);
    this.props.update(focus.x, focus.y, focus.z, dt);
    this.water.tick(dt);
    this.veg?.update(camera, this.env.look, dt);
  }

  // ── Space ──
  /**
   * Ground under the feet: terrain, bridge decks and underground roofs, and the near buildings' stair treads,
   * landings and platform tops (any whose top is within a step of currentY — see buildings.surfaceAt).
   */
  /**
   * Is door d at the level of a mover at height y (walking in, riding into it)? Door y is the terrain height at the
   * sill, which beside some buildings sits well below the paving outside (Goldwin Smith's quad door: sill 18.2,
   * paving 20.1): then the floor just outside the door decides. A door above you (a terrace, a deck) never counts.
   */
  doorAtLevel(d: { x: number; y: number; z: number; nx: number; nz: number }, y: number): boolean {
    if (d.y - y > 1.3) return false;
    if (y - d.y < 1.3) return true;
    return Math.abs(this.floorAt(d.x + d.nx * 0.6, d.z + d.nz * 0.6, y + 0.6) - y) < 0.5;
  }
  floorAt(x: number, z: number, currentY: number): number {
    let y = Math.max(this.terrain.heightAt(x, z), this.buildings.deckAt(x, z, currentY), this.buildings.surfaceAt(x, z, currentY));
    if (COLLIDE.bridges && this.bridges) y = Math.max(y, this.bridges.deckAt(x, z, currentY));
    if (this.venues) y = Math.max(y, this.venues.surfaceAt(x, z, currentY)); // venues/: stand treads, aisles, decks
    return y;
  }

  /**
   * A real step at (x,z) at height y: a stair tread / landing of a building's flight (arch surfaces) or a venue's
   * stand tread / aisle step — not bare terrain or a plinth / platform top (sit.ts uses it for "Sit on the step").
   */
  stepAt(x: number, z: number, y: number): boolean {
    if (this.buildings.stairAt(x, z, y)) return true;
    // a flight of outdoor steps on the path network, on the ground (not on a deck over it)
    if (this.paths && Math.abs(this.terrain.heightAt(x, z) - y) < 0.06 && this.paths.stepAt(x, z)) return true;
    return !!this.venues && Math.abs(this.venues.surfaceAt(x, z, y + 0.05) - y) < 0.06 && this.terrain.heightAt(x, z) < y - 0.05;
  }

  /**
   * Resolve the player circle against everything solid. Swept: a move longer than SWEEP since the last call is
   * replayed in SWEEP-long sub-moves, each resolved, so 16 m/s sprints at a low frame rate can't tunnel through
   * columns, posts, railings or thin walls whatever the caller's own substepping. Jumps over TELEPORT are teleports.
   */
  collide(pos: THREE.Vector3, radius: number): void {
    const SWEEP = 0.12, TELEPORT = 6, L = this.lastPos;
    const d = Number.isNaN(L.x) ? Infinity : Math.hypot(pos.x - L.x, pos.z - L.z);
    if (COLLIDE.sweep && d > SWEEP && d < TELEPORT) {
      const n = Math.ceil(d / SWEEP), s = this.sub.copy(L), dx = (pos.x - L.x) / n, dy = (pos.y - L.y) / n, dz = (pos.z - L.z) / n;
      for (let i = 0; i < n; i++) { s.x += dx; s.y += dy; s.z += dz; this.collideOnce(s, radius); }
      pos.x = s.x; pos.z = s.z;
    } else this.collideOnce(pos, radius);
    L.copy(pos);
  }

  /**
   * The ground a mover at (x, z, height y) stands on, for the gorge rule (edges.ts): GROUND_OK, a gorge wall
   * (GROUND_STEEP) or gorge water (GROUND_WATER). A deck, stair or building surface above the bare ground is always OK.
   */
  groundAt(x: number, z: number, y: number): GroundKind {
    const E = this.edges;
    if (!E || !E.zone(x, z)) return GROUND_OK;
    const t = this.terrain.heightAt(x, z);
    if (this.floorAt(x, z, y) > t + EDGE.DECK) return GROUND_OK;
    const g = E.ground(x, z);
    // a bridge's approach at deck level (the banks either end of a deck are often a short steep step down to it)
    if (g === GROUND_STEEP && this.bridges) for (const D of this.bridges.decks) {
      if (t < D.y - 1.5 || Math.abs(x - D.x) > D.r + EDGE.APPROACH || Math.abs(z - D.z) > D.r + EDGE.APPROACH) continue;
      const co = Math.cos(D.rot), si = Math.sin(D.rot), rx = x - D.x, rz = z - D.z, lx = Math.abs(rx * co + rz * si), lz = Math.abs(-rx * si + rz * co);
      const [along, across, hl, hw] = D.hx >= D.hz ? [lx, lz, D.hx, D.hz] : [lz, lx, D.hz, D.hx];
      if (along <= hl + EDGE.APPROACH && across <= hw + EDGE.APPROACH_SIDE) return GROUND_OK;
    }
    return g;
  }

  /** Within reach of gorge water (edges.ts NEAR): the glider holds its height over the gorge here. */
  nearGorge(x: number, z: number): boolean { return !!this.edges && this.edges.zone(x, z) > 0; }

  /**
   * Keep a mover out of the gorges: one rule for walking, running, sprinting, the scooter, Gorge mode (player.ts) and
   * the bike (bike/index.ts). Undo the part of the move from (px, pz) (at height py) to pos that steps onto a gorge
   * wall or into gorge water, sliding along the rim on the axis that stays on good ground — the rim acts as a railing.
   * Moving up a gorge wall is always allowed (climbing out); only going down onto one, or into the water, is held. Returns what held the mover back (GROUND_OK = nothing).
   */
  edgeGuard(px: number, pz: number, py: number, pos: THREE.Vector3): GroundKind {
    if (!this.edges) return GROUND_OK;
    const to = this.groundAt(pos.x, pos.z, pos.y);
    if (to === GROUND_OK) return GROUND_OK;
    // up a gorge wall (out of a gorge, off a trail or a bridge at the bottom) is allowed: only the way down is held
    if (to !== GROUND_WATER && this.terrain.heightAt(pos.x, pos.z) > this.terrain.heightAt(px, pz) + 0.002) return GROUND_OK; // (strictly up: a tolerance would let a mover creep down a wall step by step)
    if (this.groundAt(px, pz, py) === GROUND_WATER) return GROUND_OK; // in the water already: every way is a way out
    const L = this.lastPos, anchored = L.x === pos.x && L.z === pos.z;
    if (this.groundAt(pos.x, pz, pos.y) === GROUND_OK) pos.z = pz;
    else if (this.groundAt(px, pos.z, pos.y) === GROUND_OK) pos.x = px;
    else { pos.x = px; pos.z = pz; }
    if (anchored) { L.x = pos.x; L.z = pos.z; } // the swept-collision anchor follows (collide() just set it here)
    return to;
  }

  /** Resolve a probe circle on its own (no sweep from the player's last position, anchor untouched): "would a body
   *  fit here?" checks (moves/gorge.ts ledge mantle). */
  collideAt(pos: THREE.Vector3, radius: number): void { this.collideOnce(pos, radius); }

  /** A bridge railing or parapet stands between (x0, z0) and (x1, z1) for a body whose feet are at y: Gorge mode's
   *  climbs and vaults never go over one (they are what keeps you on the deck; scripts/qa/bridges.cjs rails). */
  railBetween(x0: number, z0: number, x1: number, z1: number, y: number): boolean {
    if (!COLLIDE.bridges || !this.bridges) return false;
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 0.04));
    for (const D of this.bridges.decks) {
      if (Math.hypot(x0 - D.x, z0 - D.z) > D.r + L) continue;
      for (const r of D.rails) {
        if (y > r.y1 || y + 1.7 < r.y0) continue;
        const co = Math.cos(r.rot), si = Math.sin(r.rot);
        for (let i = 0; i <= n; i++) {
          const t = i / n, rx = x0 + (x1 - x0) * t - r.x, rz = z0 + (z1 - z0) * t - r.z;
          if (Math.abs(rx * co + rz * si) <= r.hx && Math.abs(-rx * si + rz * co) <= r.hz + 0.02) return true;
        }
      }
    }
    return false;
  }

  /** Forget the swept-collision anchor (after a teleport the caller knows about; QA bots). */
  resetSweep() { this.lastPos.x = NaN; }

  private collideOnce(pos: THREE.Vector3, radius: number): void {
    this.buildings.collide(pos, radius);
    this.obstacles.collide(pos, radius);
    this.venues?.collide(pos, radius); // venues/
    if (!COLLIDE.props) for (const o of LANDMARK_SOLIDS) { const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz), R = o.r + radius; if (d < R && d > 1e-4) { pos.x = o.x + dx / d * R; pos.z = o.z + dz / d * R; } }
    if (COLLIDE.bridges && this.bridges) for (const D of this.bridges.decks) {
      if (Math.hypot(pos.x - D.x, pos.z - D.z) > D.r) continue; // span + approaches
      for (const r of D.rails) if (pos.y < r.y1 - 0.2 && pos.y + 1.7 > r.y0) pushOutBox(pos, radius, r);
    }
    const m = this.terrain.meta, pad = 12;
    pos.x = Math.min(Math.max(pos.x, m.minX + pad), this.terrain.maxX - pad);
    pos.z = Math.min(Math.max(pos.z, m.minZ + pad), this.terrain.maxZ - pad);
  }

  /** Pull the camera in front of walls and above ground. */
  clipCamera(head: THREE.Vector3, cam: THREE.Vector3) {
    const t = this.buildings.segmentHit(head.x, head.z, cam.x, cam.z, Math.min(head.y, cam.y));
    if (t < 1) { const k = Math.max(0.08, t - 0.06); cam.x = head.x + (cam.x - head.x) * k; cam.z = head.z + (cam.z - head.z) * k; cam.y = head.y + (cam.y - head.y) * k; }
    const g = this.terrain.heightAt(cam.x, cam.z) + 0.5;
    if (cam.y < g) cam.y = g;
  }
}
