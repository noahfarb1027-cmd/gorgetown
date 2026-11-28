/**
 * LIBE SLOPE SLEDDING — three runs down the real Libe Slope on a plastic sled: thread the slalom gates, hit the
 * snow kickers and spin (hold) in the air, land straight, and miss the real trees (positions from trees.bin).
 * Available Dec 1 – Mar 15 or whenever there's snow on the ground (or ?force=1 for demos); paints the slope white
 * when the real campus has no snow.
 */
import * as THREE from "three";
import type { Activity, ActivityContext, ActivityInput, ActivityRun } from "../types";
import type { WorldLook } from "../../world/types";
import { qa, toLeftThumb } from "../fx";
import { Avatar } from "../../avatar";
import {
  makeStage, treesIn, Ped, hudRoot, el, pop, holdable, clamp, damp, wrapAngle, paint, merge, roundedBox, makeSnowfall, softDot, ribbon, type Stage,
} from "./slope_sprint/common";

const XTOP = -140, XFIN = -288, ZC = -134;
const ZMIN = -178, ZMAX = -98;
const G = 9.8;
const RUNS = 3;

type Bot = { __bot?: (input: ActivityInput, dt: number) => void };

interface Gate { x: number; z: number; w: number; done: boolean; group: THREE.Group }
interface Ramp { x: number; z: number; len: number; w: number; h: number; mesh: THREE.Mesh }

function sledMesh() {
  const red = "#c8231f", dark = "#8e1512";
  const base = roundedBox(0.78, 0.1, 1.55, 0.05); base.translate(0, 0.1, 0.05);
  const curl = new THREE.TorusGeometry(0.2, 0.05, 6, 12, Math.PI); curl.rotateY(Math.PI / 2); curl.translate(0, 0.3, -0.72);
  const curlW = new THREE.BoxGeometry(0.78, 0.04, 0.12); curlW.translate(0, 0.49, -0.74);
  const rails: THREE.BufferGeometry[] = [];
  for (const sx of [-0.36, 0.36]) { const r = new THREE.BoxGeometry(0.05, 0.12, 1.4); r.translate(sx, 0.16, 0.08); rails.push(paint(r, dark)); }
  const rope = new THREE.TorusGeometry(0.22, 0.015, 4, 12, Math.PI); rope.rotateX(-Math.PI / 2); rope.translate(0, 0.42, -0.55);
  return new THREE.Mesh(merge([paint(base, red), paint(curl, red), paint(curlW, red), ...rails, paint(rope, "#e9d9a8")]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }));
}

/** Snow kicker: a wedge rising toward -x (downhill), draped on the slope. */
function rampMesh(r: { x: number; z: number; len: number; w: number; h: number }, floorAt: (x: number, z: number) => number, mat: THREE.Material) {
  const nu = 6, pos: number[] = [];
  const P = (u: number, s: number, top: boolean): number[] => {
    const x = r.x - u * r.len, z = r.z + s * r.w / 2;
    const y = floorAt(x, z) + (top ? (u * u * 0.4 + u * 0.6) * r.h : -0.2);
    return [x, y, z];
  };
  for (let i = 0; i < nu; i++) {
    const u0 = i / nu, u1 = (i + 1) / nu;
    const a = P(u0, -1, true), b = P(u0, 1, true), c = P(u1, -1, true), d = P(u1, 1, true);
    pos.push(...a, ...c, ...b, ...b, ...c, ...d);
    for (const s of [-1, 1]) { // sides
      const t0 = P(u0, s, true), t1 = P(u1, s, true), b0 = P(u0, s, false), b1 = P(u1, s, false);
      if (s < 0) pos.push(...b0, ...b1, ...t0, ...t0, ...b1, ...t1); else pos.push(...b0, ...t0, ...b1, ...b1, ...t0, ...t1);
    }
  }
  // lip face
  const a = P(1, -1, true), b = P(1, 1, true), c = P(1, -1, false), d = P(1, 1, false);
  pos.push(...a, ...b, ...c, ...c, ...b, ...d);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true;
  return m;
}

function sledAvailable(look: WorldLook, now: Date): string | null {
  try { if (new URLSearchParams(location.search).get("force") === "1") return null; } catch { /* no location */ }
  const m = now.getMonth(), d = now.getDate();
  if (m === 11 || m === 0 || m === 1 || (m === 2 && d <= 15) || look.snow > 0.2) return null;
  return "Libe Slope sledding opens December 1 — or as soon as real snow sticks. See you on the slope!";
}

const activity: Activity = {
  key: "slope_sled",
  title: "Libe Slope Sledding",
  kicker: "LIBE SLOPE · A WINTER TRADITION",
  headline: "Three Runs Down Libe Slope",
  dek: "The first real snow turns the steepest lawn on campus into a sled run. Thread the gates, catch some air off the kickers, and please don't hit a tree.",
  goal: "Thread at least 9 of the 18 gates over three runs. Spin off the kickers for big points, and land straight.",
  controls: [
    { key: "A D / ← → / stick", does: "Steer" },
    { key: "Hold Space / SPIN", does: "Tuck on the snow · spin in the air (land straight!)" },
    { key: "S / ↓", does: "Brake" },
  ],
  venue: { marker: { x: -146, z: -134, label: "Libe Slope Sledding" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 15000,
  maxScore: 5000,
  unavailable: sledAvailable,

  async start(ctx: ActivityContext): Promise<ActivityRun> {
    const realSnow = ctx.look.snow > 0.3;
    const stage: Stage = await makeStage(ctx, { x0: -440, z0: -300, x1: 20, z1: 60 }, { snow: true });
    const { root } = stage;
    const floor = (x: number, z: number) => stage.floorAt(x, z, 99);
    const R = ctx.rand;
    const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 20000);

    // ── paint the slope white when the real campus has no snow ──
    if (!stage.own && !realSnow) {
      const x0 = -330, x1 = -100, z0 = -210, z1 = -70, cs = 3;
      const nx = Math.ceil((x1 - x0) / cs), nz = Math.ceil((z1 - z0) / cs);
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz); g.rotateX(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const p = g.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 4);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), z = p.getZ(i);
        p.setY(i, floor(x, z) + 0.07);
        const e = Math.min(x - x0, x1 - x, z - z0, z1 - z) / 16 + 0.25 * Math.sin(x * 0.21 + z * 0.13);
        const n = 0.97 + 0.03 * Math.sin(x * 0.7) * Math.cos(z * 0.6);
        col.set([0.95 * n, 0.97 * n, 1.0 * n, clamp(e, 0, 1)], i * 4);
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 4));
      g.computeVertexNormals();
      const snow = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: true }));
      snow.receiveShadow = true; snow.renderOrder = 1;
      root.add(snow);
    }
    const flakes = makeSnowfall(ctx.quality === "low" ? 700 : 1400); root.add(flakes.points);

    // ── corridor fences (orange snow fence) ──
    {
      const parts: THREE.BufferGeometry[] = [];
      for (const z of [ZMIN - 1, ZMAX + 1]) {
        const pts: [number, number][] = []; for (let x = XTOP + 6; x >= XFIN - 12; x -= 4) pts.push([x, z]);
        // vertical ribbon: build as two ribbons? simpler: quads from ground to +1.0
        const pos: number[] = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const [ax, az] = pts[i], [bx, bz] = pts[i + 1], ay = floor(ax, az), by = floor(bx, bz);
          pos.push(ax, ay, az, bx, by, bz, ax, ay + 1.0, az, ax, ay + 1.0, az, bx, by, bz, bx, by + 1.0, bz);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
        parts.push(paint(g, "#e8661c"));
      }
      const fence = new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
      root.add(fence);
      // finish line
      const fl = ribbon([[XFIN, ZMIN], [XFIN, ZMAX]], 0.6, (x, z) => floor(x, z) + 0.1, "#b31b1b");
      if (fl) root.add(new THREE.Mesh(fl, new THREE.MeshBasicMaterial({ vertexColors: true })));
    }

    // ── obstacles: the real trees on and around the slope ──
    const trees = (await treesIn({ x0: XFIN - 10, z0: ZMIN - 2, x1: XTOP + 8, z1: ZMAX + 2 })).map((t) => ({ x: t.x, z: t.z, r: 0.45 + Math.min(0.4, t.h * 0.02) }));
    if (stage.own) { /* stand-in stage already draws them */ }

    // a few spectators at the bottom
    for (let i = 0; i < 6; i++) {
      const p = new Ped(R, { winter: true });
      const x = XFIN - 6 - R() * 6, z = ZMIN + 8 + R() * (ZMAX - ZMIN - 16);
      p.root.position.set(x, floor(x, z), z); p.root.rotation.y = -Math.PI / 2 + (R() - 0.5) * 0.6;
      root.add(p.root);
    }

    // ── player: avatar on a sled ──
    const rider = new THREE.Group(); root.add(rider);
    const sled = sledMesh(); sled.castShadow = true; rider.add(sled);
    const avatar = new Avatar({ hoodie: "#2d4a7a", pants: "#2b2f3a", skin: "#e0ac69", hat: 1, goose: true, jersey: 0 } as ConstructorParameters<typeof Avatar>[0]);
    avatar.root.position.set(0, -0.36, 0.18);
    rider.add(avatar.root);
    const av = avatar as any;
    const seat = () => {
      avatar.anim = 0; avatar.tick(0.016, 0);
      av.legL.rotation.x = av.legR.rotation.x = 1.45;
      av.armL.rotation.x = av.armR.rotation.x = 0.95;
      av.body.rotation.x = 0.12;
    };

    // ── per-run course ──
    const gateMat = [new THREE.MeshStandardMaterial({ color: "#c8231f", roughness: 0.6, side: THREE.DoubleSide }), new THREE.MeshStandardMaterial({ color: "#2459b3", roughness: 0.6, side: THREE.DoubleSide })];
    const poleMat = new THREE.MeshStandardMaterial({ color: "#f2f0ea", roughness: 0.5 });
    const rampMat = new THREE.MeshLambertMaterial({ color: "#d9e6f2" });
    let gates: Gate[] = [], ramps: Ramp[] = [];
    const course = new THREE.Group(); root.add(course);
    const buildCourse = (n: number) => {
      course.children.slice().forEach((c) => { course.remove(c); (c as THREE.Mesh).geometry?.dispose(); c.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); });
      gates = []; ramps = [];
      const nG = 6;
      let side = R() < 0.5 ? -1 : 1;
      for (let i = 0; i < nG; i++) {
        const x = XTOP - 22 - i * ((XTOP - XFIN - 40) / (nG - 1)) + (R() - 0.5) * 4;
        let z = ZC + side * (3 + R() * 3 + n * 0.8) + (R() - 0.5) * 4; side = -side;
        z = clamp(z, ZMIN + 6, ZMAX - 6);
        // keep gates clear of trees
        for (const tr of trees) if (Math.abs(tr.x - x) < 3 && Math.abs(tr.z - z) < 4.5) z += tr.z > z ? -5 : 5;
        const w = 6.4 - n * 0.4;
        const grp = new THREE.Group();
        const mat = gateMat[i % 2];
        for (const s of [-1, 1]) {
          const pz = z + (s * w) / 2, py = floor(x, pz);
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.8, 6), poleMat); pole.position.set(x, py + 0.9, pz); pole.castShadow = true;
          const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.55), mat); flag.position.set(x, py + 1.45, pz - s * 0.4); flag.rotation.y = Math.PI / 2;
          grp.add(pole, flag);
        }
        course.add(grp);
        gates.push({ x, z, w, done: false, group: grp });
      }
      const rx = [-176 - R() * 8, -228 - R() * 14];
      for (const x of rx) {
        // put the kicker between the neighbouring gates
        const up = [...gates].reverse().find((g) => g.x > x) ?? gates[0], dn = gates.find((g) => g.x < x) ?? gates[gates.length - 1];
        const f = up === dn ? 0 : (up.x - x) / (up.x - dn.x);
        let z = clamp(up.z + (dn.z - up.z) * f, ZMIN + 6, ZMAX - 6);
        for (const tr of trees) if (Math.abs(tr.x - x) < 6 && Math.abs(tr.z - z) < 4) z += tr.z > z ? -5 : 5;
        const r = { x, z, len: 3.6, w: 4.2, h: 1.05 };
        const mesh = rampMesh(r, floor, rampMat); course.add(mesh);
        ramps.push({ ...r, mesh });
      }
    };
    const rampH = (x: number, z: number) => {
      for (const r of ramps) {
        const u = (r.x - x) / r.len;
        if (u >= 0 && u <= 1 && Math.abs(z - r.z) <= r.w / 2) return (u * u * 0.4 + u * 0.6) * r.h;
      }
      return 0;
    };
    const ground = (x: number, z: number) => floor(x, z) + rampH(x, z);

    // ── HUD ──
    const ui = hudRoot(ctx.hud);
    const left = el("div", "og-card og-tl", ui, `<div class="og-kick">Run <b>1</b> of ${RUNS}</div><div class="og-big">0</div><div class="og-kick" style="margin-top:3px">points</div>`);
    const runEl = left.querySelector("b") as HTMLElement, scoreEl = left.querySelector(".og-big") as HTMLElement;
    const right = el("div", "og-card og-tr", ui, `<div class="og-kick">Speed</div><div class="og-big">0</div><div class="og-kick" style="margin-top:3px">km/h · gates <b>0/6</b></div>`);
    const speedEl = right.querySelector(".og-big") as HTMLElement, gatesEl = right.querySelector("b") as HTMLElement;
    const flash = el("div", "og-flash", ui);
    const hint = el("div", "og-hint", ui, ctx.input.touch ? "Hold SPIN in the air · let go to land straight" : "Hold Space in the air to spin · let go to land straight");
    setTimeout(() => (hint.style.opacity = "0"), 5000);
    const leftBtn = ctx.input.touch ? holdable((() => { const b = ctx.button("left", "◀"); toLeftThumb(b); return b; })()) : null;
    const spinBtn = holdable(ctx.button("spin", "SPIN", "Space"));
    const rightBtn = ctx.input.touch ? holdable(ctx.button("right", "▶")) : null;

    // ── state ──
    const s = { x: XTOP, z: ZC, y: 0, vx: 0, vz: 0, vy: 0, yaw: Math.PI, air: false, spin: 0, crash: 0, airT: 0 };
    let run = 0, phase: "intro" | "go" | "end" = "intro", phaseT = 0, total = 0, runPts = 0, runT = 0;
    let runGates = 0, gatesHit = 0, gatesAll = 0, bestTrick = "—", topSpeed = 0, crashes = 0, t = 0;
    const runScores: number[] = [];
    const camYaw = { v: Math.PI };
    const banner = el("div", "og-banner", ui, "");
    const showBanner = (html: string, ms = 1400) => { banner.innerHTML = html; banner.style.opacity = "1"; setTimeout(() => (banner.style.opacity = "0"), ms); };
    banner.style.transition = "opacity .4s";

    const startRun = () => {
      run++; phase = "intro"; phaseT = 0; runPts = 0; runT = 0; runGates = 0;
      buildCourse(run);
      s.x = XTOP; s.z = ZC + (R() - 0.5) * 6; s.vx = 0; s.vz = 0; s.vy = 0; s.yaw = Math.PI; s.air = false; s.spin = 0; s.crash = 0;
      s.y = ground(s.x, s.z); camYaw.v = Math.PI;
      runEl.textContent = String(run);
      gatesEl.textContent = "0/6";
      showBanner(`Run ${run}<small>${run === 1 ? "Ready…" : run === RUNS ? "Last run — send it" : "Back to the top"}</small>`, 1300);
    };
    const award = (pts: number, label: string, sub: string, kind: "" | "gold" = "") => {
      runPts += pts; total += pts; scoreEl.textContent = total.toLocaleString();
      pop(ui, label, sub, kind);
    };
    const crash = (why: string) => {
      if (s.crash > 0) return;
      s.crash = 1.3; crashes++;
      s.vx *= 0.15; s.vz *= 0.15; s.spin = 0;
      pop(ui, "Wipeout!", why, "bad"); ctx.sfx("bad");
      flash.style.opacity = "1"; setTimeout(() => (flash.style.opacity = "0"), 200);
    };
    const flashRun = () => {
      const bonus = Math.max(0, Math.round((26 - runT) * 20));
      runPts += bonus; total += bonus; scoreEl.textContent = total.toLocaleString();
      runScores.push(runPts);
      ctx.sfx("cheer");
      showBanner(`${runPts.toLocaleString()} pts<small>Run ${run} · ${runT.toFixed(1)} s · time bonus +${bonus}</small>`, 1900);
    };

    // snow spray (1 draw call)
    const NS = 160, sprayPos = new Float32Array(NS * 3), sprayVel = new Float32Array(NS * 3), sprayLife = new Float32Array(NS);
    const sprayG = new THREE.BufferGeometry(); sprayG.setAttribute("position", new THREE.BufferAttribute(sprayPos, 3));
    const spray = new THREE.Points(sprayG, new THREE.PointsMaterial({ color: "#ffffff", size: 0.14, map: softDot(), transparent: true, opacity: 0.9, depthWrite: false }));
    spray.frustumCulled = false; root.add(spray);
    let sprayI = 0;
    const emit = (n: number, x: number, y: number, z: number, vx: number, vz: number) => {
      for (let k = 0; k < n; k++) {
        const i = sprayI++ % NS;
        sprayPos.set([x + (R() - 0.5) * 0.6, y + 0.1, z + (R() - 0.5) * 0.6], i * 3);
        sprayVel.set([vx * 0.3 + (R() - 0.5) * 2, 1.5 + R() * 2, vz * 0.3 + (R() - 0.5) * 2], i * 3);
        sprayLife[i] = 0.5 + R() * 0.4;
      }
    };

    startRun();
    const camPos = new THREE.Vector3(s.x + 8, s.y + 3.5, s.z), camLook = new THREE.Vector3(s.x - 6, s.y, s.z);
    camera.position.copy(camPos); camera.lookAt(camLook);

    const runObj: ActivityRun & Bot = {
      scene: stage.scene, camera,
      update(dt) {
        dt = Math.min(dt, 0.05);
        t += dt; phaseT += dt;
        const inp = ctx.input;
        let steer = inp.stick.x + (rightBtn?.held ? 1 : 0) - (leftBtn?.held ? 1 : 0);
        steer = clamp(steer, -1, 1);
        const hold = spinBtn.held || inp.keys.has("Space");
        const brake = inp.stick.y < -0.4;

        if (phase === "intro") {
          if (phaseT > 1.2) { phase = "go"; phaseT = 0; s.vx = -3.5; ctx.sfx("whistle"); }
        } else if (phase === "go" || phase === "end") {
          if (phase === "go") runT += dt;
          const sp = Math.hypot(s.vx, s.vz);
          // ── steering / forces ──
          if (s.crash > 0) {
            s.crash -= dt;
            s.vx = damp(s.vx, 0, 2, dt); s.vz = damp(s.vz, 0, 2, dt);
            if (s.crash <= 0 && phase === "go") { const fx = Math.cos(s.yaw), fz = Math.sin(s.yaw); s.vx = fx * 3; s.vz = fz * 3; }
          } else if (!s.air) {
            s.yaw += steer * (2.2 - Math.min(0.8, sp * 0.035)) * dt;
            const e = 0.8;
            const gx = (floor(s.x + e, s.z) - floor(s.x - e, s.z)) / (2 * e), gz = (floor(s.x, s.z + e) - floor(s.x, s.z - e)) / (2 * e);
            const k = G * 0.68 / Math.sqrt(1 + gx * gx + gz * gz);
            s.vx -= gx * k * dt; s.vz -= gz * k * dt;
            const fx = Math.cos(s.yaw), fz = Math.sin(s.yaw);
            let along = s.vx * fx + s.vz * fz, lat = -s.vx * fz + s.vz * fx;
            const mu = phase === "end" || brake ? 0.55 : 0.045;
            along -= Math.sign(along) * Math.min(Math.abs(along), (mu * G + (hold ? 0.0075 : 0.013) * along * along) * dt);
            const latK = brake ? 7 : 4.5;
            const latLoss = lat * (1 - Math.exp(-latK * dt));
            lat -= latLoss;
            along += Math.abs(latLoss) * 0.55;
            if (Math.abs(latLoss) > 0.02 || brake) emit(Math.min(3, Math.ceil(Math.abs(latLoss) * 6 + (brake ? 1 : 0))), s.x, s.y, s.z, s.vx, s.vz);
            along = Math.max(along, phase === "go" ? 0.6 : 0);
            s.vx = along * fx - lat * fz; s.vz = along * fz + lat * fx;
          } else {
            s.airT += dt;
            if (hold) s.spin += dt * Math.PI * 3.4;
          }
          // ── integrate ──
          const px = s.x;
          s.x += s.vx * dt; s.z += s.vz * dt;
          if (s.z < ZMIN) { s.z = ZMIN; s.vz = Math.abs(s.vz) * 0.3; }
          if (s.z > ZMAX) { s.z = ZMAX; s.vz = -Math.abs(s.vz) * 0.3; }
          const gy = ground(s.x, s.z);
          if (!s.air) {
            const ballistic = s.y + s.vy * dt - 0.5 * G * dt * dt;
            if (gy < ballistic - 0.06 && s.vy > 0.8 && sp > 4) {
              s.air = true; s.airT = 0; s.spin = 0; s.y = ballistic; s.vy -= G * dt; ctx.sfx("tick");
            } else { s.vy = damp(s.vy, (gy - s.y) / Math.max(dt, 1e-3), 30, dt); s.y = gy; }
          } else {
            s.vy -= G * dt; s.y += s.vy * dt;
            if (s.y <= gy) {
              s.y = gy; s.air = false; s.vy = 0;
              const deg = (s.spin * 180) / Math.PI, rot = Math.round(deg / 360), dev = Math.abs(deg - rot * 360);
              emit(14, s.x, s.y, s.z, s.vx, s.vz);
              if (dev > 50) crash(`Landed sideways (${Math.round(deg)}°)`);
              else if (s.airT > 0.35) {
                const pts = 100 + rot * 250 + (dev < 15 ? 50 : 0);
                const name = rot === 0 ? "Big Air" : `${rot * 360}`;
                if (rot > 0 || bestTrick === "—") bestTrick = rot > 0 ? `${rot * 360} spin` : "Big air";
                award(pts, `+${pts}`, `${name}${dev < 15 ? " · Stomped it" : " · Clean"}`, "gold"); ctx.sfx("good");
              }
              s.spin = 0;
            }
          }
          // ── trees ──
          for (const tr of trees) {
            const dx = s.x - tr.x, dz = s.z - tr.z, d = Math.hypot(dx, dz), m = tr.r + 0.45;
            if (d < m && !s.air) { if (d > 1e-3) { s.x = tr.x + (dx / d) * m; s.z = tr.z + (dz / d) * m; } crash("Hit a tree"); }
          }
          // ── gates ──
          if (phase === "go") for (const g of gates) if (!g.done && px > g.x && s.x <= g.x) {
            g.done = true; gatesAll++;
            if (Math.abs(s.z - g.z) < g.w / 2) {
              gatesHit++; runGates++; award(100, "+100", "Gate", ""); ctx.sfx("chime:79");
              g.group.children.forEach((c) => { if ((c as THREE.Mesh).geometry.type === "PlaneGeometry") c.scale.setScalar(1.4); });
            } else { pop(ui, "Missed gate", "", "bad"); ctx.sfx("bad"); }
            gatesEl.textContent = `${runGates}/6`;
          }
          topSpeed = Math.max(topSpeed, sp);
          // ── run end ──
          if (phase === "go" && s.x <= XFIN) { phase = "end"; phaseT = 0; flashRun(); }
          // a run can't last forever (steering into the trees / across the slope): the lift attendant calls it at 75 s
          if (phase === "go" && runT > 75) { phase = "end"; phaseT = 0; pop(ui, "Run called", "75 s on the clock", "bad"); flashRun(); }
          if (phase === "go" && sp < 0.7 && s.crash <= 0 && phaseT > 3 && runT > 4) {
            // stalled: nudge downhill
            s.vx -= 2;
          }
          if (phase === "end" && phaseT > 2.4) {
            if (run < RUNS) startRun();
            else if (phaseT < 10) {
              phaseT = 100;
              const score = Math.min(5000, Math.round(total));
              ctx.finish({
                score, passed: gatesHit >= 9,
                display: `${score.toLocaleString()} pts over ${RUNS} runs`,
                stats: [["Gates", `${gatesHit} of ${gatesAll}`], ["Best trick", bestTrick], ["Top speed", `${Math.round(topSpeed * 3.6)} km/h`]],
              });
            }
          }
        }

        // ── pose ──
        rider.position.set(s.x, s.y, s.z);
        const vyaw = -s.yaw - Math.PI / 2; // heading → object yaw (object faces -z)
        rider.rotation.set(0, vyaw + s.spin, 0);
        if (!s.air && s.crash <= 0) {
          const fx = Math.cos(s.yaw), fz = Math.sin(s.yaw);
          const pitch = Math.atan((ground(s.x + fx, s.z + fz) - ground(s.x - fx, s.z - fz)) / 2);
          rider.rotateX(pitch);
          rider.rotateZ(-steer * 0.12);
        } else if (s.crash > 0) { rider.rotateZ(Math.sin(s.crash * 9) * 0.9); rider.rotateX(Math.sin(s.crash * 5) * 0.4); }
        else rider.rotateX(-0.15);
        seat();
        if (hold && !s.air) av.body.rotation.x = 0.4;
        const sp = Math.hypot(s.vx, s.vz);
        speedEl.textContent = String(Math.round(sp * 3.6));

        // ── spray ──
        for (let i = 0; i < NS; i++) {
          if (sprayLife[i] <= 0) { sprayPos[i * 3 + 1] = -1e4; continue; }
          sprayLife[i] -= dt; sprayVel[i * 3 + 1] -= 6 * dt;
          sprayPos[i * 3] += sprayVel[i * 3] * dt; sprayPos[i * 3 + 1] += sprayVel[i * 3 + 1] * dt; sprayPos[i * 3 + 2] += sprayVel[i * 3 + 2] * dt;
        }
        sprayG.attributes.position.needsUpdate = true;

        // ── camera: chase along the direction of travel ──
        const travel = sp > 1.5 ? Math.atan2(s.vz, s.vx) : s.yaw;
        camYaw.v += wrapAngle(travel - camYaw.v) * (1 - Math.exp(-2.5 * dt));
        const fx = Math.cos(camYaw.v), fz = Math.sin(camYaw.v);
        const dist = phase === "intro" ? 6 : 7.5 + Math.min(3, sp * 0.12);
        camPos.set(s.x - fx * dist, Math.max(s.y, ground(s.x, s.z)) + 3.4, s.z - fz * dist);
        const minY = floor(camPos.x, camPos.z) + 1.4; if (camPos.y < minY) camPos.y = minY;
        camera.position.x = damp(camera.position.x, camPos.x, 7, dt);
        camera.position.y = damp(camera.position.y, camPos.y, 5, dt);
        camera.position.z = damp(camera.position.z, camPos.z, 7, dt);
        camLook.set(s.x + fx * 7, s.y + 0.2 + (floor(s.x + fx * 7, s.z + fz * 7) - s.y) * 0.5, s.z + fz * 7);
        camera.lookAt(camLook);
        stage.follow(s.x, s.y, s.z);
        flakes.tick(dt, camera.position.x, camera.position.y, camera.position.z);
        { const ng = gates.find((g) => !g.done && g.x < s.x - 1); const tr = trees.filter((q) => s.x - q.x > 0 && s.x - q.x < 12 && Math.abs(q.z - s.z) < 2.2).map((q) => [q.x, q.z]);
          qa({ phase, run, x: s.x, z: s.z, yaw: s.yaw, air: s.air, crash: s.crash > 0, gate: ng ? [ng.x, ng.z, ng.w] : null, trees: tr, gatesHit, xfin: XFIN }); }
      },
      dispose() { stage.dispose(); },
      __bot(input, _dt) {
        const st = (runObj as any).__bs ?? ((runObj as any).__bs = {});
        // aim at the next gate (or a kicker if one is close ahead), dodge trees
        const next = gates.find((g) => !g.done && g.x < s.x - 1);
        let tz = next ? next.z : ZC, tx = next ? next.x : XFIN;
        const ramp = ramps.find((r) => r.x < s.x - 2 && r.x > s.x - 22);
        if (ramp && (!next || ramp.x > next.x) && Math.abs(ramp.z - s.z) < 5) { tz = ramp.z; tx = ramp.x; }
        else if (next) { const lead = clamp((s.x - next.x) / 25, 0, 1); tz = next.z + (next.z - s.z) * 0.15 * lead; }
        for (const tr of trees) { const ax = s.x - tr.x, az = tr.z - s.z; if (ax > 0 && ax < 10 && Math.abs(az) < 1.6) tz += az > 0 ? -3 : 3; }
        const want = Math.atan2(tz - s.z, tx - s.x);
        input.stick.x = clamp(wrapAngle(want - s.yaw) * 2.2, -1, 1);
        input.stick.y = 0;
        if (s.air) { if (s.spin < Math.PI * 2 && s.airT < 0.75) input.keys.add("Space"); else input.keys.delete("Space"); }
        else input.keys.delete("Space");
        void st;
      },
    };
    (runObj as any).__s = s;
    return runObj;
  },
};

export default activity;
