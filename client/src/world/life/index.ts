/**
 * CampusLife — cheap ambient life for the open world: pedestrians on the real footways, cars and campus buses on the
 * real roads, a few geese by Beebe Lake and the creeks and squirrels in the real trees. Density follows real Ithaca time (class changes on
 * the hour / half hour), day/night and the live weather.
 *
 *   const life = new CampusLife({ scene, world, player }); … life.update(dt) per frame outdoors; life.setVisible(false) inside.
 *   ?life=0 disables it. Debug: window.__gt.extras.life.stats().
 *
 * Budget: 6 draw calls (+4 shadow passes at q=high), instanced; CPU update measured in stats().ms.
 */
import * as THREE from "three";
import type { World } from "../world";
import { buildGraphAsync, carSpeed, clearOfBuildings, field, footTraffic, hotspots, ithacaClock, loadLifeData, spotWeights, weatherFactor, weatherNow, FOOT_KINDS, Grid, type Clock, type Entrance, type Graph, type Spot } from "./data";
import { Pedestrians } from "./pedestrians";
import { Traffic } from "./traffic";
import { Wildlife } from "./wildlife";

export interface CampusLifeHost { scene: THREE.Scene; world: World; player: { pos: THREE.Vector3 } }

export function lifeEnabled() { return new URLSearchParams(location.search).get("life") !== "0"; }

export class CampusLife {
  readonly group = new THREE.Group();
  private peds: Pedestrians | null = null;
  private traffic: Traffic | null = null;
  private wild: Wildlife | null = null;
  private spots: Spot[] = [];
  private spotW: Float32Array = new Float32Array(0);
  private clock: Clock = { h: 12, dow: 3 };
  private clockT = 0;
  private visible = true;
  private cam: THREE.Camera | null = null;
  private camT = 0;
  private frustum = new THREE.Frustum();
  private pm = new THREE.Matrix4();
  private ms = 0; private msMax = 0; private msN = 0; private msAcc = 0;
  private foot: Graph | null = null;
  private footClipMs = 0;
  ready: Promise<void>;

  constructor(private h: CampusLifeHost) {
    this.group.name = "campus-life";
    h.scene.add(this.group);
    this.ready = this.load().catch((e) => console.warn("campus life unavailable", e));
  }

  private async load() {
    const { world } = this.h;
    const low = world.quality === "low", shadows = !low;
    const data = await loadLifeData();
    // footways off through-building stretches (indoor corridors, ground the game builds solid): walkers have no collision
    const clip = { ms: 0 };
    const footWays = await clearOfBuildings(data.roads.filter((w) => FOOT_KINDS.has(w.kind) && !w.tunnel), world, clip);
    this.footClipMs = clip.ms; // main-thread time, in ≤ 8 ms slices
    const foot = await buildGraphAsync(footWays, world, 10, () => 1);
    const roadWays = data.roads.filter((w) => carSpeed(w.kind) > 0 && !w.tunnel);
    const road = await buildGraphAsync(roadWays, world, 8, (w) => carSpeed(w.kind));
    this.foot = foot;
    this.spots = hotspots(world);
    this.tickClock();
    const ents: Entrance[] = (data.props.entrances ?? []).filter((e) => !e.service);
    const entGrid = new Grid(40); ents.forEach((e, i) => entGrid.add(e.x, e.z, i));
    this.peds = new Pedestrians({ world, foot, spots: this.spots, spotW: () => this.spotW, entrances: ents, entGrid, benches: data.props.benches ?? [] }, low ? 190 : 380, shadows);
    // crosswalks: midpoints of the real crosswalk ways
    const cross: [number, number][] = [];
    for (const w of data.roads) if (w.kind === "footway:crosswalk" || w.kind === "cycleway:cycle_crossing") { const p = w.pts, m = p[Math.floor(p.length / 2)], q = p[Math.max(0, Math.floor(p.length / 2) - 1)]; cross.push([(m[0] + q[0]) / 2, (m[1] + q[1]) / 2]); }
    this.traffic = new Traffic(world, road, low ? 12 : 24, cross, data.props.busStops ?? [], low ? 1 : 2, shadows);
    this.peds.cars = this.traffic;
    this.wild = new Wildlife(world, this.spots, data.water, data.trees, foot, low ? 10 : 22, shadows);
    // the main camera (perspective) is caught as it renders us: used next frame for frustum culling and LOD distance
    const grab = (_r: unknown, _s: unknown, camera: THREE.Camera) => { if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) { this.cam = camera; this.camT = 0; } };
    const meshes = [this.peds.near, this.peds.far, this.traffic.cars, this.traffic.buses, this.wild.geese, this.wild.squirrels];
    // their programs before their first frame (a 150–200 ms first-use compile otherwise)
    await Promise.all(meshes.map((m) => world.precompile?.(m)));
    for (const m of meshes) { m.onBeforeRender = grab; this.group.add(m); }
    this.group.visible = this.visible;
  }

  private tickClock() {
    this.clock = ithacaClock();
    this.spotW = spotWeights(this.spots, this.clock.h);
  }

  setVisible(v: boolean) { this.visible = v; this.group.visible = v; }

  update(dt: number) {
    if (!this.peds || !this.traffic || !this.wild || !this.visible) return;
    const t0 = performance.now();
    const { world, player } = this.h;
    if ((this.clockT -= dt) <= 0) { this.clockT = 1; this.tickClock(); }
    const px = player.pos.x, pz = player.pos.z;
    const wx = weatherNow(world);
    const foot = footTraffic(this.clock);
    this.peds.update(dt, px, pz, foot.level * weatherFactor(wx), foot.change, wx);
    this.traffic.update(dt, px, pz, carLevel(this.clock.h, this.clock.dow), this.peds);
    this.wild.update(dt, px, pz, world.look, wx.raining);
    // render lists: frustum + distance from the last seen main camera
    let fr: THREE.Frustum | null = null, cx = px, cz = pz;
    if (this.cam && (this.camT += dt) < 0.5) {
      this.cam.updateMatrixWorld();
      this.pm.multiplyMatrices((this.cam as THREE.PerspectiveCamera).projectionMatrix, this.cam.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.pm); fr = this.frustum;
      cx = this.cam.position.x; cz = this.cam.position.z;
    }
    const r1 = this.peds.render(cx, cz, fr), r2 = this.traffic.render(cx, cz, fr), r3 = this.wild.render(cx, cz, fr);
    this.last = { ...r1, ...r2, ...r3 };
    const ms = performance.now() - t0;
    this.ms = ms; this.msAcc += ms; this.msN++; this.msMax = Math.max(this.msMax, ms);
  }
  private last: Record<string, number> = {};

  /** Debug / budget numbers. */
  /** Solid life: push the player out of students, cars/buses and geese. Call after the player moves. */
  pushOut(pos: { x: number; z: number }, r = 0.32): boolean {
    let m = false;
    if (this.traffic?.pushOut(pos, r)) m = true;
    if (this.peds?.pushOut(pos, r)) m = true;
    if (this.wild?.pushOut(pos, r)) m = true;
    return m;
  }

  /** A student is sitting (or about to sit) within r of (x, z): the player shouldn't take that seat. */
  seatTaken(x: number, z: number, r = 0.38): boolean { return this.peds?.sittingNear(x, z, r) ?? false; }

  stats() {
    const p = this.peds, avg = this.msN ? this.msAcc / this.msN : 0;
    const tri = (m: THREE.InstancedMesh) => ((m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3) * m.count;
    const meshes = this.group.children as THREE.InstancedMesh[];
    const out = {
      clock: { h: +this.clock.h.toFixed(2), dow: this.clock.dow, ...footTraffic(this.clock) },
      peds: { target: p?.target ?? 0, active: p?.active ?? 0, max: p?.max ?? 0, modes: p?.modes() },
      cars: { target: this.traffic?.target ?? 0, active: this.traffic?.active ?? 0 },
      drawn: this.last,
      triangles: Math.round(meshes.reduce((a, m) => a + tri(m), 0)),
      drawCalls: meshes.filter((m) => m.count > 0).length,
      shadowCalls: meshes.filter((m) => m.count > 0 && m.castShadow).length,
      ms: { last: +this.ms.toFixed(3), avg: +avg.toFixed(3), max: +this.msMax.toFixed(3) },
      spots: this.spots.map((s, i) => ({ name: s.name, x: Math.round(s.x), z: Math.round(s.z), w: +this.spotW[i].toFixed(2) })),
      fieldHere: +field(this.spots, this.spotW, this.h.player.pos.x, this.h.player.pos.z).toFixed(2),
      footNodes: this.foot?.n ?? 0, footClipMs: Math.round(this.footClipMs),
      buses: this.traffic?.stats(), geese: this.wild?.stats(),
    };
    this.msAcc = 0; this.msN = 0; this.msMax = 0;
    return out;
  }
}

/** Car traffic 0..1: rush hours, quieter mid-day, sparse late at night. */
function carLevel(h: number, dow: number): number {
  const wk = dow === 0 || dow === 6;
  const T: [number, number][] = [[0, 0.15], [5, 0.08], [7, 0.45], [8, wk ? 0.35 : 1], [9.5, 0.6], [12, 0.7], [16.5, wk ? 0.6 : 1], [18, 0.75], [21, 0.4], [24, 0.15]];
  for (let i = 1; i < T.length; i++) if (h <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i]; return va + (vb - va) * ((h - a) / (b - a)); }
  return 0.15;
}
