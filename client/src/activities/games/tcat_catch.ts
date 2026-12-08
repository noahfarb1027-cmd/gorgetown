/**
 * TCAT CATCH — your bus leaves from Campus Road in 85 seconds and you're down in Collegetown. Run up the real
 * College Avenue (roads/sidewalks/crosswalks from roads.json, over the Cascadilla Gorge bridge), dodge pedestrians,
 * grab coffee for a boost, and cross at the crosswalks: jaywalking costs time (cars stop and honk — never injury).
 * The bus is a generic blue/white city bus labelled only with a route number.
 */
import * as THREE from "three";
import type { Activity, ActivityContext, ActivityInput, ActivityRun } from "../types";
import { Avatar } from "../../avatar";
import {
  makeStage, getRoads, isSnowy, Ped, hudRoot, el, pop, holdable, horn, clamp, damp, wrapAngle, segDist, paint, merge, roundedBox, ribbon, fmtTime, pushBox,
  type Stage, type Road, type SolidBox,
} from "./slope_sprint/common";
import { qa, toLeftThumb } from "../fx";

const START = { x: -105.2, z: 579.5 }; // "College @ Dryden"
const STOP = { x: -107.7, z: 202.1 }; // "Campus @ College (eastbound)"
const T_LEAVE = 85; // ~390 m at a 5.7 m/s jog is ~68 s: room for one wrong turn
const ROUTE = "10";
const BOX = { x0: -136, x1: -66, z0: 186, z1: 612 }; // the College Ave street network the game reads (crosswalks, jaywalking)
const STAGE = { x0: -320, z0: 120, x1: 100, z1: 720 }; // the drawn stand-in stage (its ground ends here)
// Campus Road eastbound, west → east (roads.json), offset to the right lane.
const BUS_PATH: [number, number][] = [[-206, 140], [-174, 162], [-148.3, 178.7], [-144.2, 181.6], [-134.7, 187.5], [-126.9, 191.1], [-118.0, 194.6], [-90.2, 202.0], [-82.3, 203.1], [-58.2, 204.4], [26.2, 206.1], [109.9, 205.3]];

type Bot = { __bot?: (input: ActivityInput, dt: number) => void };
interface Seg { ax: number; az: number; bx: number; bz: number; hw: number; foot: boolean; college: boolean }

/** Polyline helper: total length, point + direction at distance s. */
class Path {
  cum: number[] = [0];
  constructor(public pts: [number, number][]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  get length() { return this.cum[this.cum.length - 1]; }
  at(s: number, off = 0) {
    s = clamp(s, 0, this.length);
    let i = 1; while (i < this.cum.length - 1 && this.cum[i] < s) i++;
    const [ax, az] = this.pts[i - 1], [bx, bz] = this.pts[i];
    const l = this.cum[i] - this.cum[i - 1] || 1, t = (s - this.cum[i - 1]) / l;
    const dx = (bx - ax) / l, dz = (bz - az) / l;
    return { x: ax + (bx - ax) * t - dz * off, z: az + (bz - az) * t + dx * off, dx, dz };
  }
  project(x: number, z: number) {
    let best = { d: 1e9, s: 0 };
    for (let i = 1; i < this.pts.length; i++) {
      const r = segDist(x, z, this.pts[i - 1][0], this.pts[i - 1][1], this.pts[i][0], this.pts[i][1]);
      if (r.d < best.d) best = { d: r.d, s: this.cum[i - 1] + r.t * (this.cum[i] - this.cum[i - 1]) };
    }
    return best;
  }
}

function busMesh() {
  const L = 12, W = 2.55, H = 3.05;
  const white = "#f3f4f2", blue = "#1f5fae", glass = "#1d2733", black = "#1a1a1c";
  const parts: THREE.BufferGeometry[] = [];
  const body = roundedBox(W - 0.36, H - 0.45 - 0.36, L, 0.18); body.translate(0, 0.45 + (H - 0.45) / 2, 0); parts.push(paint(body, white));
  const skirt = new THREE.BoxGeometry(W + 0.02, 0.55, L - 0.3); skirt.translate(0, 0.72, 0); parts.push(paint(skirt, blue));
  const roof = new THREE.BoxGeometry(W - 0.5, 0.25, L * 0.55); roof.translate(0, H + 0.1, 0.6); parts.push(paint(roof, "#d9dcdf"));
  for (const sx of [-1, 1]) {
    const win = new THREE.BoxGeometry(0.04, 1.05, L - 2.6); win.translate(sx * (W / 2 + 0.005), 2.05, 0.55); parts.push(paint(win, glass));
    const stripe = new THREE.BoxGeometry(0.03, 0.16, L - 0.6); stripe.translate(sx * (W / 2 + 0.01), 1.38, 0); parts.push(paint(stripe, blue));
    for (const wz of [-L / 2 + 2.2, L / 2 - 2.4]) {
      const wh = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14); wh.rotateZ(Math.PI / 2); wh.translate(sx * (W / 2 - 0.12), 0.5, wz); parts.push(paint(wh, black));
      const hub = new THREE.CylinderGeometry(0.22, 0.22, 0.32, 10); hub.rotateZ(Math.PI / 2); hub.translate(sx * (W / 2 - 0.1), 0.5, wz); parts.push(paint(hub, "#9ea3a8"));
    }
  }
  // windshield + door (door on the right side, front: the curb side for an eastbound stop)
  const ws = new THREE.BoxGeometry(W - 0.3, 1.5, 0.05); ws.translate(0, 2.0, -L / 2 - 0.005); parts.push(paint(ws, glass));
  const rear = new THREE.BoxGeometry(W - 0.6, 0.8, 0.05); rear.translate(0, 2.2, L / 2 + 0.005); parts.push(paint(rear, glass));
  for (const sx of [-0.8, 0.8]) { const hl = new THREE.BoxGeometry(0.35, 0.18, 0.05); hl.translate(sx, 0.95, -L / 2 - 0.01); parts.push(paint(hl, "#fff6d0")); }
  for (const sx of [-0.9, 0.9]) { const tl = new THREE.BoxGeometry(0.25, 0.3, 0.05); tl.translate(sx, 1.0, L / 2 + 0.01); parts.push(paint(tl, "#c0221d")); }
  const mesh = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05 }));
  mesh.castShadow = true;
  const g = new THREE.Group(); g.add(mesh);
  // route sign (front + side) — route number only
  const c = document.createElement("canvas"); c.width = 512; c.height = 96;
  const x = c.getContext("2d")!; x.fillStyle = "#111"; x.fillRect(0, 0, 512, 96);
  x.fillStyle = "#ffb52e"; x.font = "700 64px DM Sans, system-ui, sans-serif"; x.textBaseline = "middle";
  x.fillText(ROUTE, 22, 50); x.font = "600 44px DM Sans, system-ui, sans-serif"; x.fillText("CAMPUS", 150, 50);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sm = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), sm); front.position.set(0, 2.88, -L / 2 - 0.03); front.rotation.y = Math.PI; g.add(front);
  const side = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.3), sm); side.position.set(W / 2 + 0.03, 2.75, -L / 2 + 2.2); side.rotation.y = Math.PI / 2; g.add(side);
  // door panels (slide open)
  const doorM = new THREE.MeshStandardMaterial({ color: "#26303a", roughness: 0.3 });
  const doors = [0, 1].map((i) => { const d = new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.1, 0.55), doorM); d.position.set(W / 2 + 0.02, 1.5, -L / 2 + 1.15 + i * 0.56); g.add(d); return d; });
  return { group: g, doors, length: L };
}

function carMesh(color: string) {
  const parts = [
    paint(roundedBox(1.8, 0.7, 4.3, 0.15).translate(0, 0.65, 0), color),
    paint(roundedBox(1.6, 0.6, 2.3, 0.15).translate(0, 1.2, 0.2), color),
    paint(new THREE.BoxGeometry(1.62, 0.42, 2.0).translate(0, 1.22, 0.2), "#1d2733"),
  ];
  for (const sx of [-0.85, 0.85]) for (const sz of [-1.35, 1.35]) parts.push(paint(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 10).rotateZ(Math.PI / 2).translate(sx, 0.33, sz), "#151517"));
  for (const sx of [-0.6, 0.6]) parts.push(paint(new THREE.BoxGeometry(0.3, 0.14, 0.05).translate(sx, 0.75, -2.16), "#fff6d0"), paint(new THREE.BoxGeometry(0.3, 0.14, 0.05).translate(sx, 0.78, 2.16), "#b51d18"));
  const m = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.15 }));
  m.castShadow = true;
  return m;
}

function coffeeMesh() {
  const cup = new THREE.CylinderGeometry(0.17, 0.12, 0.42, 16); cup.translate(0, 0.21, 0);
  const sleeve = new THREE.CylinderGeometry(0.165, 0.14, 0.16, 16); sleeve.translate(0, 0.2, 0);
  const lid = new THREE.CylinderGeometry(0.18, 0.18, 0.05, 16); lid.translate(0, 0.44, 0);
  const m = new THREE.Mesh(merge([paint(cup, "#f5f2ea"), paint(sleeve.scale(1.04, 1, 1.04), "#8a5a35"), paint(lid, "#2b2b2b")]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: "#3a2a10", emissiveIntensity: 0.25 }));
  m.scale.setScalar(1.6);
  return m;
}

const activity: Activity = {
  key: "tcat_catch",
  title: "TCAT Catch",
  kicker: "COLLEGETOWN · COLLEGE AVENUE",
  headline: "Can You Catch the Bus?",
  dek: "Your bus leaves the Campus Road stop in 85 seconds and you're still at College & Dryden. Run up College Avenue, use the crosswalks, and maybe grab a coffee on the way.",
  goal: "Get to the Campus Road stop before the bus leaves. Follow the arrow, cross at crosswalks, grab coffee for a boost.",
  controls: [
    { key: "A D / ← → / stick", does: "Steer (you run automatically)" },
    { key: "S / ↓", does: "Stop and wait" },
    { key: "Crosswalks", does: "Jaywalking costs 3 s — cars stop and honk" },
  ],
  venue: { marker: { x: -105, z: 580, label: "TCAT Catch" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 7500,
  maxScore: 1000,

  async start(ctx: ActivityContext): Promise<ActivityRun> {
    const winter = isSnowy(ctx.look);
    const stage: Stage = await makeStage(ctx, STAGE, { snow: winter, roads: true, solid: true });
    const roads: Road[] = await getRoads();
    const { root } = stage;
    const floor = (x: number, z: number, y = 99) => stage.floorAt(x, z, y);
    const R = ctx.rand;
    const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 20000);

    // ── the real street network around College Ave ──
    const segs: Seg[] = [];
    const collegePts: [number, number][][] = [];
    const crossPts: [number, number][][] = [];
    for (const r of roads) {
      if (r.kind === "steps" || r.kind.startsWith("service") || (r.name ?? "").includes("Cascadilla") || r.kind === "unknown") continue;
      if (!r.pts.some(([x, z]) => x > BOX.x0 - 5 && x < BOX.x1 + 5 && z > BOX.z0 - 5 && z < BOX.z1 + 5)) continue;
      const foot = r.kind.startsWith("footway") || r.kind === "pedestrian" || r.kind === "path";
      const college = r.name === "College Avenue" && !foot;
      for (let i = 1; i < r.pts.length; i++) segs.push({ ax: r.pts[i - 1][0], az: r.pts[i - 1][1], bx: r.pts[i][0], bz: r.pts[i][1], hw: r.width / 2, foot, college });
      if (college) collegePts.push(r.pts);
      if (r.kind === "footway:crosswalk" || (r.kind === "footway" && r.pts.length <= 4 && Math.abs(r.pts[0][0] - r.pts[r.pts.length - 1][0]) > 20 && r.pts.every(([, z]) => z > 290 && z < 320))) crossPts.push(r.pts);
    }
    const footSegs = segs.filter((s) => s.foot), collegeSegs = segs.filter((s) => s.college);
    const onCollege = (x: number, z: number) => collegeSegs.some((s) => segDist(x, z, s.ax, s.az, s.bx, s.bz).d < s.hw - 0.7);
    const onFoot = (x: number, z: number) => footSegs.some((s) => segDist(x, z, s.ax, s.az, s.bx, s.bz).d < s.hw + 0.5);
    const jaywalking = (x: number, z: number) => onCollege(x, z) && !onFoot(x, z);

    // crosswalk paint (zebra) + walk beacons
    {
      const parts: THREE.BufferGeometry[] = [];
      for (const pts of crossPts) {
        const [ax, az] = pts[0], [bx, bz] = pts[pts.length - 1];
        const l = Math.hypot(bx - ax, bz - az), n = Math.floor(l / 1.1);
        for (let i = 0; i < n; i++) {
          const t0 = (i + 0.2) / n, t1 = (i + 0.75) / n;
          const g = ribbon([[ax + (bx - ax) * t0, az + (bz - az) * t0], [ax + (bx - ax) * t1, az + (bz - az) * t1]], 3.0, (x, z) => floor(x, z) + 0.1, "#f4f1e8");
          if (g) parts.push(g);
        }
      }
      if (parts.length) root.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })));
    }

    // ── player ──
    const avatar = new Avatar({ hoodie: "#b31b1b", pants: "#3c4a63", skin: "#c68642", hat: winter ? 1 : 2, goose: winter, jersey: 0 } as ConstructorParameters<typeof Avatar>[0]);
    root.add(avatar.root);
    const pl = { x: START.x, z: START.z, y: floor(START.x, START.z), yaw: -Math.PI / 2, speed: 0, boost: 0, stun: 0, jay: false, done: false };

    // ── movement: lawns, sidewalks and streets alike (the same speed on all). Only what is drawn blocks: buildings,
    //    trunks, bridge parapets (stage.collide — the campus's own collision on the world stage), the bus and the cars;
    //    and the ground itself where it falls or rises away steeper than ~50° (the gorge, retaining walls). ──
    const RAD = 0.32, SUB = 0.15, LOOK = 0.8, CLIFF = 1.0, LEDGE = 0.45;
    let busBox: SolidBox | null = null;
    const probe = new THREE.Vector3();
    const look = new THREE.Vector3();
    const cliff = (x0: number, z0: number, x: number, z: number) => {
      const y = floor(x, z, pl.y);
      if (Math.abs(y - pl.y) > LEDGE) return true;
      // the ground just ahead — up to a wall or parapet (what lies beyond one is not "just ahead")
      const d = Math.hypot(x - x0, z - z0) || 1, ux = (x - x0) / d, uz = (z - z0) / d;
      let reach = LOOK;
      for (let k = 0.2; k <= LOOK + 1e-6; k += 0.2) { look.set(x + ux * k, y, z + uz * k); if (stage.collide(look, 0.02)) { reach = k - 0.2; break; } }
      return reach > 0.3 && Math.abs(floor(x + ux * reach, z + uz * reach, y) - y) > CLIFF * (reach / LOOK);
    };
    // ── the gorge: College Ave crosses Cascadilla Gorge on a deck. Its parapets stop you over the span, but past their
    //    ends the gorge walls fall away at < 50° (not a "cliff"), so you could run off the approaches down into the
    //    gorge. Around the crossing (the deck's run along the avenue ± GORGE_M) never step from route level to below it.
    //    Set up once the avenue is known (below); null = no deck found. ──
    const GORGE_M = 20, GORGE_DROP = 3;
    let gorge: { ax: number; az: number; ux: number; uz: number; len: number; min: number } | null = null;
    const intoGorge = (x: number, z: number) => {
      if (!gorge) return false;
      const rx = x - gorge.ax, rz = z - gorge.az, t = rx * gorge.ux + rz * gorge.uz;
      if (t < -GORGE_M || t > gorge.len + GORGE_M) return false;
      const y = floor(x, z, pl.y);
      if (y >= gorge.min || y >= pl.y - 1e-3) return false; // above the rim line, or not going down (climbing out is always fine)
      if (pl.y < gorge.min - 6) return false; // already deep in it (never trap anyone down there)
      // below the rim line, only where the gorge wall is steep (falls ≥ 1.5 m within 3 m in some direction): its gentle
      // upper banks stay runnable, but no step goes down the wall itself, whichever way you angle it
      for (let a = 0; a < 8; a++) { const c = Math.cos((a * Math.PI) / 4), sn = Math.sin((a * Math.PI) / 4); if (y - floor(x + c * 3, z + sn * 3, y) >= 1.5) return true; }
      return false;
    };
    /** Move the player by (dx,dz), in ≤ SUB steps, sliding along whatever blocks; returns what blocked (or null). */
    const move = (dx: number, dz: number): string | null => {
      let kind: string | null = null;
      const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SUB)), sx = dx / n, sz = dz / n;
      for (let i = 0; i < n; i++) {
        let tx = pl.x + sx, tz = pl.z + sz;
        if ((sx || sz) && cliff(pl.x, pl.z, tx, tz)) { // slide along the rim
          kind = "cliff";
          if (sx && !cliff(pl.x, pl.z, pl.x + sx, pl.z)) tz = pl.z;
          else if (sz && !cliff(pl.x, pl.z, pl.x, pl.z + sz)) tx = pl.x;
          else continue;
        }
        probe.set(tx, pl.y, tz);
        const k = stage.collide(probe, RAD); if (k) kind = k;
        if (busBox && pushBox(probe, RAD, busBox)) kind = "bus";
        if (stage.own) { probe.x = clamp(probe.x, STAGE.x0 + 2, STAGE.x1 - 2); probe.z = clamp(probe.z, STAGE.z0 + 2, STAGE.z1 - 2); }
        if ((probe.x !== pl.x || probe.z !== pl.z) && cliff(pl.x, pl.z, probe.x, probe.z)) { kind ??= "cliff"; continue; } // a push never shoves us off an edge
        if ((sx || sz) && intoGorge(probe.x, probe.z)) { kind = "gorge"; continue; } // stay on the route over the gorge
        pl.x = probe.x; pl.z = probe.z; pl.y = floor(pl.x, pl.z, pl.y);
      }
      return kind;
    };
    let blocked: { kind: string; x: number; z: number } | null = null;
    const knobs = { speed: null as number | null, freeze: false, noTraffic: false }; // QA only (scripts/qa/tcat_grass.cjs): never set in play

    // ── pedestrians on the sidewalks ──
    const walks = roads.filter((r) => r.kind === "footway:sidewalk" && r.name === "College Avenue" && r.pts.length > 2).map((r) => new Path(r.pts));
    walks.push(...roads.filter((r) => r.kind === "footway" && r.name === "College Avenue").map((r) => new Path(r.pts)));
    walks.push(...roads.filter((r) => r.kind === "footway:sidewalk" && r.name === null && r.pts.length > 10 && r.pts[0][1] < 400 && r.pts[0][1] > 390).map((r) => new Path(r.pts)));
    const peds: { p: Ped; path: Path; s: number; dir: number; v: number; off: number; cool: number; x: number; z: number }[] = [];
    for (let i = 0; i < 16 && walks.length; i++) {
      const path = walks[i % walks.length];
      const p = new Ped(R, { winter });
      const s = R() * path.length;
      peds.push({ p, path, s, dir: R() < 0.5 ? 1 : -1, v: 1.1 + R() * 0.5, off: (R() - 0.5) * 1.2, cool: 0, x: 0, z: 0 });
      root.add(p.root);
    }

    // ── cars on College Ave ──
    const collegeChain: [number, number][] = (() => {
      // stitch the College Ave centreline from Dryden (z≈596) north to Campus Rd (z≈202)
      const pts: [number, number][] = [];
      const segsSorted = collegePts.filter((p) => p.some(([, z]) => z <= 600)).map((p) => (p[0][1] > p[p.length - 1][1] ? p : [...p].reverse()));
      segsSorted.sort((a, b) => b[0][1] - a[0][1]);
      for (const s of segsSorted) for (const q of s) if (q[1] <= 600 && (!pts.length || Math.hypot(q[0] - pts[pts.length - 1][0], q[1] - pts[pts.length - 1][1]) > 0.5)) pts.push(q);
      return pts.length > 2 ? pts : [[-113, 596], [-115, 500], [-107, 450], [-117, 380], [-90, 202]];
    })();
    const avePath = new Path(collegeChain);
    gorge = (() => {
      // deck samples: where the avenue's floor stands well above the terrain (the bridge over the gorge)
      const on: [number, number][] = [];
      for (let i = 1; i < collegeChain.length; i++) {
        const [x0, z0] = collegeChain[i - 1], [x1, z1] = collegeChain[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1));
        for (let j = 0; j <= n; j++) { const x = x0 + ((x1 - x0) * j) / n, z = z0 + ((z1 - z0) * j) / n; if (floor(x, z) - stage.heightAt(x, z) > 3) on.push([x, z]); }
      }
      if (on.length < 2) return null;
      const [ax, az] = on[0], [bx, bz] = on[on.length - 1], len = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / len, uz = (bz - az) / len;
      // route level there: the lowest point of the avenue within the zone (the deck / its approaches), less a step
      let min = Infinity;
      for (let i = 1; i < collegeChain.length; i++) {
        const [x0, z0] = collegeChain[i - 1], [x1, z1] = collegeChain[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 1));
        for (let j = 0; j <= n; j++) {
          const x = x0 + ((x1 - x0) * j) / n, z = z0 + ((z1 - z0) * j) / n, t = (x - ax) * ux + (z - az) * uz;
          if (t >= -GORGE_M && t <= len + GORGE_M) min = Math.min(min, floor(x, z));
        }
      }
      return { ax, az, ux, uz, len, min: min - GORGE_DROP };
    })();
    const carColors = ["#8a1c1c", "#d7d9dc", "#2c3e57", "#3d3f44", "#9aa7b0", "#6b4a2b", "#ececec", "#24406b"];
    const cars = Array.from({ length: 6 }, (_, i) => {
      const m = carMesh(carColors[i % carColors.length]); root.add(m);
      return { m, s: (i / 6) * avePath.length + R() * 20, dir: i % 2 ? 1 : -1, v: 9, honk: 0 };
    });

    // ── coffee ──
    const coffeeSpots: [number, number][] = [[-107.6, 548], [-121.3, 528], [-104.6, 432], [-121.5, 367], [-102.4, 290]];
    const coffees = coffeeSpots.map(([x, z]) => { const m = coffeeMesh(); m.position.set(x, floor(x, z) + 0.6, z); root.add(m); return { m, x, z, taken: false }; });

    // ── bus + stop ──
    const busPath = new Path(BUS_PATH);
    const stopS = busPath.project(STOP.x, STOP.z).s;
    const bus = busMesh(); root.add(bus.group);
    const DOOR = bus.length / 2 - 1.4; // front door: this far ahead of the bus centre
    // stop sign + beacon
    {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 8), new THREE.MeshStandardMaterial({ color: "#3a3d42" }));
      post.position.set(STOP.x, floor(STOP.x, STOP.z) + 1.4, STOP.z); root.add(post);
      const c = document.createElement("canvas"); c.width = 128; c.height = 160;
      const g = c.getContext("2d")!; g.fillStyle = "#1f5fae"; g.fillRect(0, 0, 128, 160); g.fillStyle = "#fff"; g.font = "700 30px DM Sans, system-ui"; g.textAlign = "center";
      g.fillText("BUS", 64, 50); g.font = "800 64px DM Sans, system-ui"; g.fillText(ROUTE, 64, 124);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.75), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }));
      sign.position.set(STOP.x, floor(STOP.x, STOP.z) + 2.5, STOP.z + 0.05); sign.rotation.y = Math.PI / 2 - 0.4; root.add(sign);
    }
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 40, 20, 1, true), new THREE.MeshBasicMaterial({ color: "#4aa0ff", transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    beacon.position.set(STOP.x, floor(STOP.x, STOP.z) + 20, STOP.z); root.add(beacon);
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.9, 40), new THREE.MeshBasicMaterial({ color: "#4aa0ff", transparent: true, opacity: 0.7, toneMapped: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(STOP.x, floor(STOP.x, STOP.z) + 0.12, STOP.z); root.add(ring);

    // bus timeline (effective time te = t + penalties)
    const ARRIVE = T_LEAVE - 16, APPROACH = 11; // drives in over 11 s, waits, leaves at T_LEAVE
    const busState = (te: number) => {
      if (te < ARRIVE - APPROACH) return { s: -1, doors: 0, moving: false };
      if (te < ARRIVE) { const u = (te - (ARRIVE - APPROACH)) / APPROACH, e = 1 - (1 - u) * (1 - u); return { s: stopS - DOOR - 95 * (1 - e), doors: 0, moving: true }; }
      if (te < T_LEAVE) return { s: stopS - DOOR, doors: clamp((te - ARRIVE) / 0.8, 0, 1) * clamp((T_LEAVE - te) / 0.6, 0, 1), moving: false };
      const u = te - T_LEAVE; return { s: stopS - DOOR + 0.9 * u * u + 1.5 * u, doors: 0, moving: true };
    };

    // ── HUD ──
    const ui = hudRoot(ctx.hud);
    const clockCard = el("div", "og-card og-tl", ui, `<div class="og-kick">Route ${ROUTE} departs in</div><div class="og-big">1:15</div><div class="og-kick" style="margin-top:3px">Campus @ College</div>`);
    const clockBig = clockCard.querySelector(".og-big") as HTMLElement;
    const navCard = el("div", "og-card og-tr", ui, `<div class="og-kick">Bus stop</div><div class="og-mid"><span class="og-arrow" style="display:inline-block;transition:transform .1s">↑</span> <b style="font-weight:400">390 m</b></div><div class="og-kick og-state" style="margin-top:3px">&nbsp;</div>`);
    const arrow = navCard.querySelector(".og-arrow") as HTMLElement, distEl = navCard.querySelector("b") as HTMLElement, stateEl = navCard.querySelector(".og-state") as HTMLElement;
    const flash = el("div", "og-flash", ui);
    const hint = el("div", "og-hint", ui, "Cross College Ave at a crosswalk — jaywalking costs 3 s");
    setTimeout(() => (hint.style.opacity = "0"), 5000);
    const banner = el("div", "og-banner", ui, ""); banner.style.transition = "opacity .4s";
    const leftBtn = ctx.input.touch ? holdable((() => { const b = ctx.button("left", "◀"); toLeftThumb(b); return b; })()) : null;
    const waitBtn = ctx.input.touch ? holdable(ctx.button("wait", "WAIT")) : null;
    const rightBtn = ctx.input.touch ? holdable(ctx.button("right", "▶")) : null;

    let t = 0, penalty = 0, jayCount = 0, coffeeCount = 0, bumps = 0, endT = -1, lastTick = -1, arrivedSaid = false, doorsSaid = false;
    const camPos = new THREE.Vector3(pl.x, pl.y + 4, pl.z + 8), camLook = new THREE.Vector3(pl.x, pl.y + 1, pl.z - 8);
    camera.position.copy(camPos); camera.lookAt(camLook);
    let finished = false;
    const end = (caught: boolean) => {
      if (finished) return; finished = true;
      const te = t + penalty, margin = T_LEAVE - te;
      const score = caught ? Math.min(1000, Math.max(50, Math.round(250 + margin * 45))) : 0;
      setTimeout(() => ctx.finish({
        score, passed: caught,
        display: caught ? `Caught it with ${margin.toFixed(1)} s to spare` : "Missed the bus",
        stats: [["Run time", fmtTime(t)], ["Coffee", `${coffeeCount} cup${coffeeCount === 1 ? "" : "s"}`], ["Jaywalking", jayCount ? `${jayCount}× (+${jayCount * 3} s)` : "Never"]],
      }), caught ? 1800 : 1200);
    };

    const run: ActivityRun & Bot = {
      scene: stage.scene, camera,
      update(dt) {
        dt = Math.min(dt, 0.05);
        t += knobs.freeze ? 0 : dt;
        const te = t + penalty;
        const inp = ctx.input;
        const bs = busState(te);

        // ── player ──
        if (!pl.done) {
          const steer = clamp(inp.stick.x + (rightBtn?.held ? 1 : 0) - (leftBtn?.held ? 1 : 0), -1, 1);
          const stop = inp.stick.y < -0.4 || !!waitBtn?.held;
          pl.yaw += steer * 2.5 * dt;
          if (pl.stun > 0) pl.stun -= dt;
          if (pl.boost > 0) pl.boost -= dt;
          const target = knobs.speed ?? (pl.stun > 0 ? 1.2 : stop ? 0 : pl.boost > 0 ? 8.4 : 5.7);
          pl.speed = damp(pl.speed, target, pl.boost > 0 ? 3 : 5, dt);
          const px = pl.x, pz = pl.z, py = pl.y;
          const kind = move(Math.cos(pl.yaw) * pl.speed * dt, Math.sin(pl.yaw) * pl.speed * dt);
          blocked = kind ? { kind, x: pl.x, z: pl.z } : null;
          // never fall: if anything ever drops us off a deck or a rim, put us back where we stood
          if (pl.y < py - 1.2) { pl.x = px; pl.z = pz; pl.y = py; }
          // jaywalking
          const jay = jaywalking(pl.x, pl.z);
          if (jay && !pl.jay && !knobs.freeze) {
            jayCount++; penalty += 3;
            pop(ui, "Jaywalking!", "+3 s · use the crosswalk", "bad"); horn("car"); ctx.sfx("whistle");
            flash.style.opacity = "1"; setTimeout(() => (flash.style.opacity = "0"), 200);
          }
          pl.jay = jay;
          // coffee
          for (const c of coffees) if (!c.taken && Math.hypot(pl.x - c.x, pl.z - c.z) < 1.5) {
            c.taken = true; c.m.visible = false; coffeeCount++; pl.boost = 5;
            pop(ui, "Coffee!", "Speed boost · 5 s", "gold"); ctx.sfx("good");
          }
          // boarding
          if (bs.doors > 0.5) {
            if (Math.hypot(pl.x - STOP.x, pl.z - STOP.z) < 3.4) {
              pl.done = true; endT = t;
              const margin = T_LEAVE - te;
              banner.innerHTML = `Caught it!<small>${margin.toFixed(1)} s to spare</small>`; banner.style.opacity = "1";
              ctx.sfx("cheer"); ctx.sfx("chime:84"); end(true);
            }
          }
          if (te > T_LEAVE && !pl.done) {
            pl.done = true; endT = t;
            banner.innerHTML = `Missed it<small>The ${ROUTE} pulls away without you</small>`; banner.style.opacity = "1";
            ctx.sfx("bad"); end(false);
          }
        } else {
          pl.speed = damp(pl.speed, 0, 4, dt);
        }

        // ── pedestrians ──
        for (const q of peds) {
          if (knobs.noTraffic) { q.p.root.visible = false; q.x = q.z = 1e6; continue; }
          q.s += q.dir * q.v * dt;
          if (q.s < 0 || q.s > q.path.length) { q.dir = -q.dir; q.s = clamp(q.s, 0, q.path.length); }
          const a = q.path.at(q.s, q.off);
          q.x = a.x; q.z = a.z;
          q.p.root.position.set(a.x, floor(a.x, a.z), a.z);
          q.p.root.rotation.y = Math.atan2(-a.dx * q.dir, -a.dz * q.dir);
          q.p.tick(dt, q.v);
          q.cool -= dt;
          const d = Math.hypot(pl.x - a.x, pl.z - a.z);
          if (d < 0.85 && q.cool <= 0 && !pl.done) {
            q.cool = 2.5; q.p.bump = 0.6; pl.stun = 0.5; pl.speed = 0.5; bumps++;
            move((pl.x - a.x) / (d || 1) * 0.5, (pl.z - a.z) / (d || 1) * 0.5);
            pop(ui, ["Sorry!", "Oof!", "Watch it!", "My bad!"][Math.floor(R() * 4)], "Bumped a pedestrian", "bad"); ctx.sfx("bad");
          }
        }

        // ── cars (stop for anyone in front; never hit) ──
        for (const c of cars) {
          if (knobs.noTraffic) { c.m.visible = false; continue; }
          const a = avePath.at(c.s, c.dir > 0 ? -2.3 : 2.3);
          const fx = a.dx * c.dir, fz = a.dz * c.dir;
          const rx = pl.x - a.x, rz = pl.z - a.z, ahead = rx * fx + rz * fz, side = Math.abs(-rx * fz + rz * fx);
          const blocked = ahead > 0 && ahead < 11 && side < 1.8;
          c.v = damp(c.v, blocked ? 0 : 9, blocked ? 6 : 1.2, dt);
          if (blocked && c.honk <= 0 && pl.jay) { c.honk = 3; horn("car"); }
          c.honk -= dt;
          c.s += c.dir * c.v * dt;
          if (c.s > avePath.length + 30) c.s = -30; if (c.s < -30) c.s = avePath.length + 30;
          const p = avePath.at(c.s, c.dir > 0 ? -2.3 : 2.3);
          c.m.position.set(p.x, floor(p.x, p.z, 0), p.z);
          c.m.rotation.y = Math.atan2(-fx, -fz);
          c.m.visible = c.s > 0 && c.s < avePath.length;
          // solid
          const cx = pl.x - p.x, cz = pl.z - p.z, along = cx * fx + cz * fz, lat = -cx * fz + cz * fx;
          if (c.m.visible && Math.abs(along) < 2.5 && Math.abs(lat) < 1.3) { const push = 1.3 - Math.abs(lat); move(-fz * Math.sign(lat || 1) * push, fx * Math.sign(lat || 1) * push); }
        }

        // ── bus ──
        bus.group.visible = bs.s >= 0;
        if (bs.s < 0) busBox = null;
        if (bs.s >= 0) {
          const a = busPath.at(bs.s, 1.9);
          bus.group.position.set(a.x, floor(a.x, a.z, 0), a.z);
          bus.group.rotation.y = Math.atan2(-a.dx, -a.dz);
          busBox = { x: a.x, z: a.z, hx: bus.length / 2, hz: 1.3, rot: Math.atan2(a.dz, a.dx), y0: -1e9, y1: 1e9 };
          if (!pl.done) move(0, 0); // the bus is solid (it nudges you aside as it pulls in)
          bus.doors[0].position.z = -bus.length / 2 + 1.15 - bs.doors * 0.5;
          bus.doors[1].position.z = -bus.length / 2 + 1.71 + bs.doors * 0.5;
          if (bs.doors > 0.1 && !doorsSaid) { doorsSaid = true; horn("air"); if (!pl.done) pop(ui, "Doors open!", `Route ${ROUTE} is boarding`, "gold"); }
        }
        if (te > ARRIVE - APPROACH && !arrivedSaid) { arrivedSaid = true; horn("bus"); if (!pl.done) pop(ui, "Here it comes", `The ${ROUTE} is pulling in`, ""); }

        // ── avatar ──
        avatar.root.position.set(pl.x, pl.y, pl.z);
        avatar.root.rotation.y = -pl.yaw - Math.PI / 2;
        avatar.anim = pl.speed > 4 ? 2 : pl.speed > 0.4 ? 1 : 0;
        avatar.emote = pl.done && endT >= 0 && T_LEAVE - (endT + penalty) > 0 ? "cheer" : "";
        avatar.tick(dt, pl.speed);

        // coffee spin
        for (const c of coffees) if (!c.taken) { c.m.rotation.y += dt * 2; c.m.position.y = floor(c.x, c.z) + 0.55 + Math.sin(t * 3 + c.x) * 0.12; }
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.3 * Math.sin(t * 5);
        (beacon.material as THREE.MeshBasicMaterial).opacity = 0.18 * clamp((Math.hypot(pl.x - STOP.x, pl.z - STOP.z) - 8) / 25, 0, 1);

        // ── HUD ──
        const left = Math.max(0, T_LEAVE - te);
        clockBig.textContent = fmtTime(left).replace(/\.\d$/, "") + (left < 10 ? `.${Math.floor((left * 10) % 10)}` : "");
        clockBig.classList.toggle("og-red", left < 15);
        const s = Math.ceil(left);
        if (!pl.done && left < 10 && left > 0 && s !== lastTick) { lastTick = s; ctx.sfx("tick"); }
        const dx = STOP.x - pl.x, dz = STOP.z - pl.z;
        distEl.textContent = `${Math.round(Math.hypot(dx, dz))} m`;
        const rel = wrapAngle(Math.atan2(dz, dx) - pl.yaw);
        arrow.style.transform = `rotate(${(rel * 180) / Math.PI}deg)`;
        stateEl.innerHTML = pl.boost > 0 ? "☕ boosted" : pl.jay ? "<span class='og-red'>in the road!</span>" : bs.s < 0 ? "bus on its way" : bs.moving && te < T_LEAVE ? "bus arriving" : bs.doors > 0 ? "<b>boarding now</b>" : "departed";

        // ── camera ──
        const fx = Math.cos(pl.yaw), fz = Math.sin(pl.yaw);
        const k0 = pl.done && endT >= 0 ? clamp((t - endT) / 1.6, 0, 1) : 0, k = k0 * k0 * (3 - 2 * k0);
        const bc = busPath.at(Math.max(0, bs.s), 1.9);
        camPos.set(pl.x - fx * 6.5, pl.y + 3.2, pl.z - fz * 6.5).lerp(new THREE.Vector3(STOP.x - 3, pl.y + 4.2, STOP.z + 13), k);
        camPos.y = Math.max(camPos.y, floor(camPos.x, camPos.z, camPos.y) + 1.5);
        camera.position.x = damp(camera.position.x, camPos.x, 6, dt);
        camera.position.y = damp(camera.position.y, camPos.y, 5, dt);
        camera.position.z = damp(camera.position.z, camPos.z, 6, dt);
        camLook.set(pl.x + fx * 7, pl.y + 1.4, pl.z + fz * 7).lerp(new THREE.Vector3(bs.s >= 0 ? bc.x : STOP.x, pl.y + 1.6, bs.s >= 0 ? bc.z : STOP.z), k);
        camera.lookAt(camLook);
        stage.follow(pl.x, pl.y, pl.z);
        qa({ x: pl.x, z: pl.z, y: pl.y, yaw: pl.yaw, done: pl.done, blk: blocked?.kind ?? null, stop: [STOP.x, STOP.z], peds: peds.filter((q) => Math.hypot(q.x - pl.x, q.z - pl.z) < 6).map((q) => [q.x, q.z]) });
      },
      dispose() { for (const q of peds) q.p.dispose(); stage.dispose(); },
      __bot(input) {
        const st = (run as any).__bs ?? ((run as any).__bs = { i: 0 });
        const WP: [number, number][] = [[-106.6, 570], [-107.6, 530], [-108, 510], [-109.8, 499.8], [-108.8, 488.5], [-105.6, 477.1], [-102.6, 470.8], [-102.8, 467.3], [-102, 455.9], [-102.7, 447.5], [-106.7, 420.6], [-108.8, 410.9], [-110.5, 396.1], [-123, 391.3], [-125.2, 384], [-125, 373.8], [-124, 366.7], [-120, 347.1], [-109.4, 318.7], [-105.8, 304.9], [-102.8, 290.1], [-101.1, 273.1], [-100, 251.5], [-98.8, 209.3], [-101.2, 204.5], [STOP.x, STOP.z]];
        let [wx, wz] = WP[Math.min(st.i, WP.length - 1)];
        if (Math.hypot(wx - pl.x, wz - pl.z) < 2.5 && st.i < WP.length - 1) st.i++;
        for (const q of peds) { const ax = q.x - pl.x, az = q.z - pl.z, fwd = ax * Math.cos(pl.yaw) + az * Math.sin(pl.yaw), lat = -ax * Math.sin(pl.yaw) + az * Math.cos(pl.yaw); if (fwd > 0 && fwd < 4 && Math.abs(lat) < 1) { wx += -Math.sin(pl.yaw) * (lat > 0 ? -1.5 : 1.5); wz += Math.cos(pl.yaw) * (lat > 0 ? -1.5 : 1.5); } }
        input.stick.x = clamp(wrapAngle(Math.atan2(wz - pl.z, wx - pl.x) - pl.yaw) * 3, -1, 1);
        input.stick.y = 0;
      },
    };
    (run as any).__pl = pl;
    // QA probe (dev / QA builds): the movement + collision the game plays with, its stage and knobs
    if (import.meta.env.MODE !== "production") (window as unknown as { __tcatQA?: unknown }).__tcatQA = {
      stage, pl, move, cliff, RAD, knobs, floor, gorge,
      /** First VISIBLE mesh along a ray (the game's own markers, peds, coffee and the avatar excluded). */
      raycast(o: [number, number, number], d: [number, number, number], far: number, ignore: string[] = []) {
        const rc = new THREE.Raycaster(new THREE.Vector3(...o), new THREE.Vector3(...d).normalize(), 0, far);
        const skip = new Set<THREE.Object3D>([avatar.root, beacon, ring, ...peds.map((q) => q.p.root), ...coffees.map((c) => c.m)]);
        const h = rc.intersectObject(stage.scene, true).find((h) => {
          if (!(h.object as THREE.Mesh).isMesh || ignore.includes(h.object.name)) return false;
          for (let o: THREE.Object3D | null = h.object; o; o = o.parent) if (skip.has(o) || !o.visible) return false;
          return true;
        });
        return h ? { d: h.distance, y: h.point.y, name: h.object.name || h.object.type } : null;
      },
    };
    return run;
  },
};

export default activity;
