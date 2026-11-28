/**
 * LIBE SLOPE SPRINT — you're late for class. Sprint up the real Libe Slope (≈ 37 m of climb from West Campus to
 * Uris Library / McGraw Tower) before the 8:00 bell. Stamina pacing, other students and Canada geese to dodge,
 * ice patches in winter. Third-person camera behind the player's avatar.
 */
import * as THREE from "three";
import type { Activity, ActivityContext, ActivityInput, ActivityRun } from "../types";
import { Avatar } from "../../avatar";
import {
  makeStage, treesIn, isSnowy, Ped, Goose, hudRoot, el, pop, holdable, horn, clamp, damp, fmtTime, type Stage,
} from "./slope_sprint/common";
import { qa, toLeftThumb } from "../fx";

// Real layout (game coords): bottom of Libe Slope by West Campus → top between Uris Library and Morrill Hall.
const X0 = -292, XF = -128, ZC = -132;
const BELL_S = 40; // the run starts at 7:59:20 (jogging the whole way is ~45 s: you have to sprint)
const zMin = (_x: number) => -163;
const zMax = (x: number) => (x > -150 ? -117 : -101);

type Bot = { __bot?: (input: ActivityInput, dt: number) => void };

function canvasLabel(lines: [string, string][], w = 512, h = 128, bg = "#b31b1b") {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  lines.forEach(([font, text], i) => { g.font = font; g.fillText(text, w / 2, (h / (lines.length + 1)) * (i + 1)); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** A thin mesh draped on the terrain (ice patch). */
function drapedPatch(cx: number, cz: number, rx: number, rz: number, rot: number, heightAt: (x: number, z: number) => number, mat: THREE.Material) {
  const g = new THREE.CircleGeometry(1, 20, 0, Math.PI * 2);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position as THREE.BufferAttribute;
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < p.count; i++) {
    const lx = p.getX(i) * rx, lz = p.getZ(i) * rz;
    const wobble = 1 + 0.12 * Math.sin(Math.atan2(lz, lx) * 3 + cx);
    const x = cx + (lx * c - lz * s) * wobble, z = cz + (lx * s + lz * c) * wobble;
    p.setXYZ(i, x, heightAt(x, z) + 0.05, z);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true;
  return m;
}

const activity: Activity = {
  key: "slope_sprint",
  title: "Libe Slope Sprint",
  kicker: "LIBE SLOPE · WEST CAMPUS TO THE ARTS QUAD",
  headline: "Can You Beat the 8:00 Bell?",
  dek: "Your alarm didn't go off. Class starts when McGraw Tower strikes eight, and between you and the Arts Quad is the steepest lawn on campus.",
  goal: "Reach the Arts Quad before McGraw Tower strikes eight. Sprint in bursts and dodge students and geese.",
  controls: [
    { key: "Hold Space / SPRINT", does: "Sprint (drains stamina; let go to recover)" },
    { key: "A D / ← → / stick", does: "Dodge students and geese" },
  ],
  venue: { marker: { x: -286, z: -128, label: "Libe Slope Sprint" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 12000,
  maxScore: 1000,

  async start(ctx: ActivityContext): Promise<ActivityRun> {
    const winter = isSnowy(ctx.look);
    const icy = winter;
    const stage: Stage = await makeStage(ctx, { x0: -440, z0: -300, x1: 20, z1: 60 }, { snow: winter });
    const { root, heightAt, floorAt } = stage;
    const R = ctx.rand;

    const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.3, 20000);

    // ── player ──
    const look = { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: winter ? 1 : 0, goose: winter, jersey: 0 };
    const avatar = new Avatar(look as ConstructorParameters<typeof Avatar>[0]);
    root.add(avatar.root);
    const pl = { x: X0, z: ZC, y: heightAt(X0, ZC), vx: 0, vz: 0, stam: 100, tired: 0, stun: 0, onIce: false, done: false, late: false };

    // ── obstacles ──
    const trees = (await treesIn({ x0: X0 - 5, z0: -170, x1: XF + 5, z1: -95 })).map((t) => ({ x: t.x, z: t.z, r: 0.55 }));
    const peds: { p: Ped; x: number; z: number; vx: number; vz: number; cool: number }[] = [];
    for (let i = 0; i < 9; i++) {
      const p = new Ped(R, { winter });
      const x = -265 + i * 13 + R() * 8, z = zMin(x) + 6 + R() * (zMax(x) - zMin(x) - 12);
      const across = R() < 0.25;
      peds.push({ p, x, z, vx: across ? 0 : -(1.1 + R() * 0.6), vz: across ? (R() < 0.5 ? -1 : 1) * 1.1 : (R() - 0.5) * 0.2, cool: 0 });
      root.add(p.root);
    }
    const geese: { g: Goose; x: number; z: number; hx: number; hz: number; tx: number; tz: number; yaw: number; cool: number; flee: number }[] = [];
    const flocks = [[-238 + R() * 10, ZC - 8 + R() * 16, 4], [-186 + R() * 10, ZC - 10 + R() * 20, 3], [-158 + R() * 4, ZC - 6 + R() * 12, 2]] as const;
    for (const [fx, fz, n] of flocks) for (let i = 0; i < n; i++) {
      const g = new Goose();
      const x = fx + (R() - 0.5) * 6, z = fz + (R() - 0.5) * 6;
      geese.push({ g, x, z, hx: fx, hz: fz, tx: x, tz: z, yaw: R() * 6.28, cool: 0, flee: 0 });
      root.add(g.root);
    }
    const ice: { x: number; z: number; rx: number; rz: number; rot: number }[] = [];
    if (icy) {
      const mat = new THREE.MeshStandardMaterial({ color: "#d6e8f4", roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.82, polygonOffset: true, polygonOffsetFactor: -4 });
      for (let i = 0; i < 7; i++) {
        const x = -270 + i * 18 + R() * 8, z = ZC + (R() - 0.5) * 34;
        const e = { x, z, rx: 3 + R() * 3, rz: 2 + R() * 1.6, rot: R() * Math.PI };
        ice.push(e);
        root.add(drapedPatch(e.x, e.z, e.rx, e.rz, e.rot, floorAt as any, mat));
      }
    }
    const onIce = (x: number, z: number) => ice.some((e) => {
      const c = Math.cos(-e.rot), s = Math.sin(-e.rot), dx = x - e.x, dz = z - e.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      return (lx / e.rx) ** 2 + (lz / e.rz) ** 2 < 1;
    });

    // ── finish arch (between Uris Library and Morrill Hall, looking at McGraw Tower) ──
    {
      const zA = -150, zB = -120, yA = floorAt(XF, zA, 99), yB = floorAt(XF, zB, 99);
      const postM = new THREE.MeshStandardMaterial({ color: "#2b2c27", roughness: 0.6 });
      for (const [z, y] of [[zA, yA], [zB, yB]]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.2, 8), postM);
        post.position.set(XF, y + 2.1, z); post.castShadow = true; root.add(post);
      }
      const tex = canvasLabel([["600 40px DM Sans, system-ui", "CLASS STARTS HERE"], ["400 54px Instrument Serif, Georgia, serif", "8:00 a.m. · Arts Quad"]], 1024, 160);
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(zB - zA, 2.2), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }));
      banner.position.set(XF, Math.max(yA, yB) + 3.2, (zA + zB) / 2); banner.rotation.y = -Math.PI / 2;
      root.add(banner);
      // start chalk line
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 50), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.7 }));
      line.rotation.x = -Math.PI / 2; line.position.set(X0 + 3, floorAt(X0 + 3, ZC, 99) + 0.06, ZC); root.add(line);
    }

    // ── HUD ──
    const ui = hudRoot(ctx.hud);
    const clockCard = el("div", "og-card og-tl", ui, `<div class="og-kick">Late for class</div><div class="og-big">7:59:${60 - BELL_S}</div><div class="og-kick" style="margin-top:3px">Bell in <b>0:${BELL_S}</b></div>`);
    const clockBig = clockCard.querySelector(".og-big") as HTMLElement, bellIn = clockCard.querySelector("b") as HTMLElement;
    const stamCard = el("div", "og-card og-tr", ui, `<div class="og-kick">Stamina</div><div class="og-bar" style="width:150px"><i></i></div><div class="og-kick" style="margin-top:5px">${ctx.input.touch ? "Hold Sprint" : "Hold Space to sprint"}</div>`);
    const stamBar = stamCard.querySelector("i") as HTMLElement;
    const prog = el("div", "og-prog", ui, `<div class="og-track"><div class="og-dot"></div><div class="og-end">McGraw Tower</div></div>`);
    const dot = prog.querySelector(".og-dot") as HTMLElement;
    const flash = el("div", "og-flash", ui);
    const hint = el("div", "og-hint", ui, winter ? "Ice patches are slippery — steer early" : "Pace yourself: sprint, recover, sprint");
    setTimeout(() => (hint.style.opacity = "0"), 4500);

    const leftBtn = ctx.input.touch ? holdable((() => { const b = ctx.button("left", "◀"); toLeftThumb(b); return b; })()) : null;
    const sprintBtn = holdable(ctx.button("sprint", "SPRINT", "Space"));
    const rightBtn = ctx.input.touch ? holdable(ctx.button("right", "▶")) : null;

    let t = 0, finishT = 0, lastTick = -1, outT = 0, bellRung = false;
    const camPos = new THREE.Vector3(X0 - 8, pl.y + 4, ZC), camLook = new THREE.Vector3(X0 + 6, pl.y + 1, ZC);
    camera.position.copy(camPos); camera.lookAt(camLook);

    const chimes = (seq: number[], gap: number) => seq.forEach((m, i) => setTimeout(() => ctx.sfx(`chime:${m}`), i * gap));
    const ringBell = (late: boolean) => {
      // Westminster quarter phrase, then the hour strike from the tower
      chimes([76, 72, 74, 67], 420);
      setTimeout(() => chimes(late ? [55, 55, 55] : [55], 900), 1900);
    };
    const phrase = (a: string[]) => a[Math.floor(R() * a.length)];
    const flashBad = () => { flash.style.opacity = "1"; setTimeout(() => (flash.style.opacity = "0"), 180); };

    const run: ActivityRun & Bot = {
      scene: stage.scene, camera,
      update(dt) {
        dt = Math.min(dt, 0.05);
        t += dt;
        const inp = ctx.input;
        // ── input ──
        let steer = inp.stick.x;
        if (leftBtn?.held) steer -= 1;
        if (rightBtn?.held) steer += 1;
        steer = clamp(steer, -1, 1);
        const wantSprint = !pl.done && (sprintBtn.held || inp.keys.has("Space") || inp.keys.has("ShiftLeft") || inp.keys.has("ShiftRight"));

        // ── stamina / gait ──
        let gait: 0 | 1 | 2 = 1; // walk, jog, sprint
        if (pl.tired > 0) { pl.tired -= dt; gait = 0; pl.stam = Math.min(100, pl.stam + 22 * dt); }
        else if (wantSprint && pl.stam > 0) {
          gait = 2; pl.stam -= 14 * dt;
          if (pl.stam <= 0) { pl.stam = 0; pl.tired = 1.6; gait = 0; pop(ui, "Out of breath!", "Let go to recover", "bad"); ctx.sfx("bad"); }
        } else pl.stam = Math.min(100, pl.stam + 16 * dt);
        if (pl.done) gait = 1;
        const base = gait === 2 ? 7.0 : gait === 1 ? 3.7 : 1.9;
        const grade = (heightAt(pl.x + 1.5, pl.z) - heightAt(pl.x - 1.5, pl.z)) / 3;
        const speed = base * clamp(1 - Math.max(0, grade) * 1.1, 0.45, 1.1);

        // ── movement ──
        pl.onIce = icy && onIce(pl.x, pl.z);
        const tx = pl.done ? Math.max(0, 4.2 - (t - finishT) * 1.7) : pl.stun > 0 ? 0.4 : speed, tz = pl.stun > 0 ? 0 : steer * (gait === 2 ? 4.2 : 3.4);
        const k = pl.onIce ? 1.1 : pl.stun > 0 ? 3 : 9;
        pl.vx = damp(pl.vx, tx, k, dt); pl.vz = damp(pl.vz, tz, k, dt);
        if (pl.onIce) { pl.vx -= grade * 9.8 * 0.55 * dt; pl.vz += Math.sin(t * 2.3) * 1.5 * dt; }
        if (pl.stun > 0) pl.stun -= dt;
        pl.x += pl.vx * dt; pl.z += pl.vz * dt;
        if (pl.done) { pl.vz = damp(pl.vz, 0, 4, dt); }
        pl.z = clamp(pl.z, zMin(pl.x), zMax(pl.x));
        pl.x = Math.max(pl.x, X0 - 4);
        for (const tr of trees) {
          const dx = pl.x - tr.x, dz = pl.z - tr.z, d = Math.hypot(dx, dz), m = tr.r + 0.4;
          if (d < m && d > 1e-3) { pl.x = tr.x + (dx / d) * m; pl.z = tr.z + (dz / d) * m; }
        }
        pl.y = floorAt(pl.x, pl.z, pl.y + 1);

        // ── students ──
        for (const s of peds) {
          s.x += s.vx * dt; s.z += s.vz * dt;
          if (s.z < zMin(s.x) + 1 || s.z > zMax(s.x) - 1) s.vz = -s.vz;
          if (s.x < pl.x - 18 || s.x < X0 - 6) { s.x = Math.min(XF - 6, pl.x + 45 + R() * 30); s.z = zMin(s.x) + 4 + R() * (zMax(s.x) - zMin(s.x) - 8); }
          const sp = Math.hypot(s.vx, s.vz);
          s.p.root.position.set(s.x, floorAt(s.x, s.z, 99), s.z);
          s.p.root.rotation.y = Math.atan2(-s.vx, -s.vz);
          s.p.tick(dt, sp);
          s.cool -= dt;
          const dx = pl.x - s.x, dz = pl.z - s.z, d = Math.hypot(dx, dz);
          if (d < 0.85 && s.cool <= 0 && !pl.done) {
            s.cool = 2; s.p.bump = 0.6; pl.stun = 0.45; pl.vx = -1.5; pl.vz = (dz >= 0 ? 1 : -1) * 2.5;
            pop(ui, phrase(["Sorry!", "Oof!", "My bad!", "Excuse me!"]), "Bumped a student", "bad"); ctx.sfx("bad"); flashBad();
          }
        }
        // ── geese ──
        for (const g of geese) {
          g.cool -= dt;
          const dx = pl.x - g.x, dz = pl.z - g.z, d = Math.hypot(dx, dz);
          g.g.hiss = damp(g.g.hiss, d < 4.5 && !pl.done ? 1 : 0, 6, dt);
          let walking = 0;
          if (g.g.hiss > 0.5) { g.yaw = Math.atan2(dx, dz) + Math.PI; }
          else {
            const ex = g.tx - g.x, ez = g.tz - g.z, ed = Math.hypot(ex, ez);
            if (ed < 0.2) { if (R() < dt * 0.3) { g.tx = g.hx + (R() - 0.5) * 8; g.tz = g.hz + (R() - 0.5) * 8; } }
            else { const v = Math.min(0.45, ed); g.x += (ex / ed) * v * dt; g.z += (ez / ed) * v * dt; walking = v; g.yaw = damp(g.yaw, Math.atan2(-ex, -ez), 4, dt); }
          }
          g.g.root.position.set(g.x, floorAt(g.x, g.z, 99), g.z);
          g.g.root.rotation.y = g.yaw;
          g.g.tick(dt, walking);
          if (d < 0.95 && g.cool <= 0 && !pl.done) {
            g.cool = 3; pl.stun = 0.9; pl.vx = -3.2; pl.vz = (dz >= 0 ? 1 : -1) * 2; pl.stam = Math.max(0, pl.stam - 15);
            pop(ui, "HONK!", "Goose: 1, You: 0", "bad"); horn("goose"); ctx.sfx("bad"); flashBad();
          }
        }

        // ── avatar ──
        avatar.root.position.set(pl.x, pl.y, pl.z);
        const yaw = Math.atan2(-pl.vx, -pl.vz);
        if (Math.hypot(pl.vx, pl.vz) > 0.3 && !pl.done) avatar.root.rotation.y = damp(avatar.root.rotation.y, avatar.root.rotation.y + Math.atan2(Math.sin(yaw - avatar.root.rotation.y), Math.cos(yaw - avatar.root.rotation.y)), 10, dt);
        avatar.anim = pl.done && t - finishT > 0.8 ? 0 : pl.stun > 0 ? 3 : gait === 2 ? 2 : 1;
        avatar.emote = pl.done && t - finishT > 0.8 ? (pl.late ? "" : "cheer") : "";
        if (pl.onIce && !pl.done) avatar.root.rotation.z = Math.sin(t * 9) * 0.12; else avatar.root.rotation.z = 0;
        avatar.tick(dt, Math.hypot(pl.vx, pl.vz));

        // ── clock / bell ──
        const left = BELL_S - t;
        if (!pl.done) {
          const secs = Math.floor(60 - BELL_S + t);
          clockBig.textContent = secs < 60 ? `7:59:${String(secs).padStart(2, "0")}` : `8:00:${String(secs - 60).padStart(2, "0")}`;
          bellIn.textContent = left > 0 ? `0:${String(Math.ceil(left)).padStart(2, "0")}` : "NOW";
          clockBig.classList.toggle("og-red", left < 10);
          const s = Math.ceil(left);
          if (left > 0 && left < 10 && s !== lastTick) { lastTick = s; ctx.sfx("tick"); }
          if (left <= 0 && !bellRung) { bellRung = true; pl.late = true; ringBell(true); pop(ui, "8:00!", "You're late — keep going", "bad"); }
        }
        stamBar.style.width = `${pl.stam}%`;
        stamBar.style.background = pl.tired > 0 ? "#b31b1b" : pl.stam < 25 ? "#c7782a" : "#1e1f1b";
        dot.style.left = `${clamp((pl.x - X0) / (XF - X0), 0, 1) * 100}%`;

        // ── finish ──
        if (!pl.done && pl.x >= XF) {
          pl.done = true; finishT = t;
          const time = t;
          if (!pl.late) { ringBell(false); ctx.sfx("cheer"); }
          const score = pl.late ? Math.max(0, Math.round(100 - (time - BELL_S) * 10)) : Math.round(clamp(1000 - (time - 30) * 30, 150, 1000));
          const spare = BELL_S - time;
          const ban = el("div", "og-banner", ui, pl.late ? `Late by ${(-spare).toFixed(1)} s<small>The professor noticed</small>` : `Made it!<small>${spare.toFixed(1)} s before the bell</small>`);
          void ban;
          outT = 2.4;
          setTimeout(() => ctx.finish({
            score, passed: !pl.late,
            display: pl.late ? `Late by ${(-spare).toFixed(1)} s` : `${fmtTime(time)} — ${spare.toFixed(1)} s to spare`,
            stats: [["Time up the slope", fmtTime(time)], ["Climb", `${Math.round(heightAt(XF, ZC) - heightAt(X0, ZC))} m`], ["Bell", pl.late ? "Missed" : "Beat it"]],
          }), 2200);
        }
        if (outT > 0) outT -= dt;

        // ── camera ──
        const fin = pl.done ? clamp((t - finishT) / 1.6, 0, 1) : 0;
        const e = fin * fin * (3 - 2 * fin);
        // finish: swing round so the player is framed against McGraw Tower
        const TX = -85, TZ = -67;
        const ax = pl.x - TX, az = pl.z - TZ, al = Math.hypot(ax, az);
        const behind = new THREE.Vector3(pl.x - 7.2, pl.y + 3.3, pl.z - pl.vz * 0.25);
        const front = new THREE.Vector3(pl.x + (ax / al) * 6.5 - (az / al) * 1.5, pl.y + 1.9, pl.z + (az / al) * 6.5 + (ax / al) * 1.5);
        front.x = Math.max(front.x, XF + 1.5);
        camPos.lerpVectors(behind, front, e);
        const minY = heightAt(camPos.x, camPos.z) + 1.2;
        if (camPos.y < minY) camPos.y = minY;
        camera.position.x = damp(camera.position.x, camPos.x, 8, dt);
        camera.position.y = damp(camera.position.y, camPos.y, 6, dt);
        camera.position.z = damp(camera.position.z, camPos.z, 5, dt);
        const lookRun = new THREE.Vector3(pl.x + 8, pl.y + 1.3 + (heightAt(pl.x + 8, pl.z) - pl.y) * 0.6, pl.z);
        const lookFin = new THREE.Vector3(pl.x - (ax / al) * 4, pl.y + 3.2, pl.z - (az / al) * 4);
        camLook.lerpVectors(lookRun, lookFin, e);
        if (pl.done && t - finishT > 0.6) { const r = avatar.root.rotation, w = Math.atan2(pl.x - camera.position.x, pl.z - camera.position.z); r.y = damp(r.y, r.y + Math.atan2(Math.sin(w - r.y), Math.cos(w - r.y)), 6, dt); }
        camera.lookAt(camLook);
        stage.follow(pl.x, pl.y, pl.z);
        { const obs = [...peds.map((q) => [q.x, q.z]), ...geese.map((g) => [g.x, g.z]), ...trees.map((q) => [q.x, q.z]), ...ice.map((e) => [e.x, e.z])].filter(([x, z]) => x - pl.x > -0.5 && x - pl.x < 9 && Math.abs(z - pl.z) < 2.6);
          qa({ x: pl.x, z: pl.z, zc: ZC, stam: pl.stam, tired: pl.tired > 0, done: pl.done, late: pl.late, obs }); }
      },
      dispose() {
        for (const s of peds) s.p.dispose();
        stage.dispose();
      },
      __bot(input, _dt) {
        // sprint with hysteresis; dodge anything just ahead
        const st = (run as any).__bs ?? ((run as any).__bs = { sprint: true });
        if (pl.stam < 12) st.sprint = false; else if (pl.stam > 85) st.sprint = true;
        if (st.sprint && pl.tired <= 0) input.keys.add("Space"); else input.keys.delete("Space");
        let sx = (ZC - pl.z) * 0.08;
        const obs = [...peds.map((s) => ({ x: s.x, z: s.z })), ...geese.map((g) => ({ x: g.x, z: g.z })), ...trees, ...ice.map((e) => ({ x: e.x, z: e.z }))];
        for (const o of obs) {
          const ax = o.x - pl.x, az = o.z - pl.z;
          if (ax > -0.5 && ax < 9 && Math.abs(az) < 2.6) sx += (az > 0 ? -1 : 1) * (1.4 - Math.abs(az) / 2.6);
        }
        input.stick.x = clamp(sx, -1, 1);
      },
    };
    (run as any).__pl = pl;
    return run;
  },
};

export default activity;
