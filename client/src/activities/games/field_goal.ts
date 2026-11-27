import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";

/**
 * SCHOELLKOPF FIELD GOAL — 10 kicks from 20 to 50+ yards at Schoellkopf Field, with Ithaca's LIVE wind
 * (ctx.data.windMs / windDir from Open-Meteo) pushing the ball. Two taps per kick: aim (sweeping arrow), then
 * power (oscillating meter). Score = made kicks (≤ 10; server field_goal).
 */
const YD = 0.9144;

const fieldGoal: Activity = {
  key: "field_goal",
  title: "Schoellkopf Field Goal",
  kicker: "SCHOELLKOPF FIELD · LIVE ITHACA WIND",
  headline: "Ten Kicks. The Wind Is Real.",
  dek: "The wind you kick into is today's actual wind over Ithaca. Aim, time your power, and split the uprights from farther and farther out.",
  controls: [{ key: "Space / tap", does: "Lock aim, then power" }],
  venue: { fac: "2603B", marker: { x: 545, z: 332, label: "Field Goal" } },
  units: "kicks",
  higherIsBetter: true,
  minDurationMs: 15000,
  maxScore: 10,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene();
    const day = 1 - ctx.look.night;
    scene.background = new THREE.Color().setHSL(0.58, 0.45, 0.35 + 0.35 * day);
    scene.fog = new THREE.Fog(scene.background as THREE.Color, 120, 320);
    scene.add(new THREE.HemisphereLight("#eaf2ff", "#3d5a2f", 0.6 + 1.0 * day));
    const sun = new THREE.DirectionalLight("#fff3e0", 1.8 * day + 0.3); sun.position.set(-40, 80, 30); sun.castShadow = true; scene.add(sun);
    // turf with 5-yard bands + yard lines
    const turfC = document.createElement("canvas"); turfC.width = 64; turfC.height = 1024;
    const g = turfC.getContext("2d")!;
    for (let i = 0; i < 24; i++) { g.fillStyle = i % 2 ? "#2f7a3f" : "#348544"; g.fillRect(0, i * (1024 / 24), 64, 1024 / 24); }
    g.fillStyle = "#f2f2ee"; for (let i = 0; i <= 24; i++) g.fillRect(0, i * (1024 / 24) - 1, 64, 3);
    const turfT = new THREE.CanvasTexture(turfC); turfT.colorSpace = THREE.SRGBColorSpace; turfT.wrapS = THREE.RepeatWrapping; turfT.repeat.set(12, 1);
    const field = new THREE.Mesh(new THREE.PlaneGeometry(53.3 * YD * 1.6, 120 * YD), new THREE.MeshStandardMaterial({ map: turfT, roughness: 0.95 }));
    field.rotation.x = -Math.PI / 2; field.position.z = -50 * YD; field.receiveShadow = true; scene.add(field);
    // goalposts at z = -100 yd line-ish (end line), crossbar 10 ft, uprights 18'6" apart
    const post = new THREE.MeshStandardMaterial({ color: "#f2d23c", roughness: 0.4 });
    const GZ = -110 * YD, half = 5.64 / 2, bar = 3.05;
    const mk = (geo: THREE.BufferGeometry, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, post); m.position.set(x, y, z); m.castShadow = true; scene.add(m); return m; };
    mk(new THREE.CylinderGeometry(0.09, 0.09, bar, 10), 0, bar / 2, GZ + 1.8);
    mk(new THREE.BoxGeometry(0.12, 0.12, 1.8), 0, bar, GZ + 0.9);
    mk(new THREE.CylinderGeometry(0.07, 0.07, half * 2, 10).rotateZ(Math.PI / 2), 0, bar, GZ);
    for (const s of [-1, 1]) mk(new THREE.CylinderGeometry(0.06, 0.06, 9, 10), s * half, bar + 4.5, GZ);
    // Schoellkopf Crescent: curved stand behind the far end, cream with arched openings suggestion
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(95, 95, 16, 48, 1, true, Math.PI * 0.82, Math.PI * 0.36), new THREE.MeshStandardMaterial({ color: "#d8cdb5", roughness: 0.9, side: THREE.DoubleSide }));
    stand.position.set(0, 8, 0); scene.add(stand);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshStandardMaterial({ color: "#7a3b1d", roughness: 0.6 }));
    ball.scale.set(1, 1, 1.55); ball.castShadow = true; scene.add(ball);
    const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 600);

    // live wind: convert meteorological "from" bearing to a game vector (x east, z south). Kick direction is −z (north).
    const wMs = Math.min(14, ctx.data.windMs ?? 3), wFrom = THREE.MathUtils.degToRad(ctx.data.windDir ?? 250);
    const wind = new THREE.Vector3(-Math.sin(wFrom), 0, Math.cos(wFrom)).multiplyScalar(wMs);
    const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, -1), new THREE.Vector3(), 3, 0xffffff, 0.6, 0.35); scene.add(arrow);

    const hud = ctx.hud;
    const comp = Math.round(((Math.atan2(wind.x, -wind.z) * 180) / Math.PI + 360) % 360);
    const dirName = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(comp / 45) % 8];
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;background:#f3efe7;padding:10px 14px;border-radius:3px">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">KICK</div><div class="fg-k" style="font-family:var(--serif,Georgia);font-size:26px"></div>
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c;margin-top:6px">MADE</div><div class="fg-m" style="font-family:var(--serif,Georgia);font-size:26px">0</div></div>
      <div style="position:absolute;top:16px;right:16px;background:#f3efe7;padding:10px 14px;border-radius:3px;text-align:right">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">LIVE WIND · ITHACA</div>
        <div style="font-family:var(--serif,Georgia);font-size:24px">${(wMs * 2.237).toFixed(0)} mph → ${dirName}</div></div>
      <div style="position:absolute;bottom:110px;left:50%;transform:translateX(-50%);width:min(360px,80vw);height:14px;background:rgba(243,239,231,.9);border-radius:7px;overflow:hidden">
        <i class="fg-p" style="display:block;height:100%;width:0;background:linear-gradient(90deg,#2f6b45,#e3b43a 70%,#b31b1b)"></i></div>
      <div class="fg-msg" style="position:absolute;top:36%;width:100%;text-align:center;font-family:var(--serif,Georgia);font-size:46px;color:#fff;text-shadow:0 3px 20px rgba(0,0,0,.45)"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    ctx.button("kick", "Kick", "Space");
    const DIST = [20, 25, 28, 32, 35, 38, 42, 45, 48, 52];
    let kickN = 0, made = 0, phase: "aim" | "power" | "flight" | "wait" = "aim", t = 0, aim = 0, power = 0, done = false, waitT = 0;
    const vel = new THREE.Vector3(), start = new THREE.Vector3();
    const setup = () => {
      const d = DIST[kickN] * YD; start.set((ctx.rand() - 0.5) * 8, 0.11, GZ + d + 7 * YD);
      ball.position.copy(start); ball.rotation.set(0, 0, 0); phase = "aim"; t = 0;
      $(".fg-k").textContent = `${kickN + 1} of 10 · ${DIST[kickN] + 17} yd`;
      camera.position.set(start.x, 1.7, start.z + 6); camera.lookAt(0, 3, GZ);
    };
    const press = () => {
      if (done) return;
      if (phase === "aim") { phase = "power"; t = 0; }
      else if (phase === "power") {
        phase = "flight"; arrow.visible = false;
        const sp = 16 + 15 * power, dir = new THREE.Vector3(Math.sin(aim), 0, -Math.cos(aim));
        vel.copy(dir).multiplyScalar(sp * Math.cos(0.62)).setY(sp * Math.sin(0.62)); ctx.sfx("tick");
      }
    };
    const unsub = ctx.input.onPress((c) => { if (c === "Space" || c === "Tap" || c === "Btn:kick") press(); });
    setup();
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        t += dt;
        if (phase === "aim") {
          // arrow sweeps around the line to the posts
          const base = Math.atan2(-start.x, start.z - GZ); aim = base + Math.sin(t * 2.1) * 0.22;
          arrow.visible = true; arrow.position.copy(start).setY(0.05); arrow.setDirection(new THREE.Vector3(Math.sin(aim), 0, -Math.cos(aim)));
        } else if (phase === "power") {
          power = 0.5 - 0.5 * Math.cos(t * 3.4); ($(".fg-p")).style.width = `${power * 100}%`;
        } else if (phase === "flight") {
          vel.y -= 9.81 * dt; vel.x += (wind.x - vel.x) * 0.06 * dt; vel.z += (wind.z - vel.z) * 0.06 * dt; // air drag toward the live wind
          ball.position.addScaledVector(vel, dt); ball.rotation.x -= dt * 14;
          camera.position.lerp(new THREE.Vector3(ball.position.x * 0.5, ball.position.y + 2, ball.position.z + 9), Math.min(1, dt * 2.5)); camera.lookAt(ball.position);
          if (ball.position.z <= GZ) {
            const good = ball.position.y > bar && Math.abs(ball.position.x) < half;
            if (good) { made++; ctx.sfx("cheer"); $(".fg-msg").textContent = "It's good!"; } else { ctx.sfx("bad"); $(".fg-msg").textContent = ball.position.y <= bar ? "Short" : ball.position.x < 0 ? "Wide left" : "Wide right"; }
            $(".fg-m").textContent = String(made); phase = "wait"; waitT = 0;
          } else if (ball.position.y < 0.11) { ctx.sfx("bad"); $(".fg-msg").textContent = "Short"; phase = "wait"; waitT = 0; }
        } else if (phase === "wait") {
          waitT += dt;
          if (waitT > 1.6) {
            $(".fg-msg").textContent = ""; kickN++;
            if (kickN >= DIST.length) {
              done = true;
              ctx.finish({ score: made, passed: made >= 6, display: `${made} of 10`, stats: [["Longest try", `${DIST[9] + 17} yd`], ["Wind", `${(wMs * 2.237).toFixed(0)} mph ${dirName}`], ["Made", `${made}`]] });
            } else setup();
          }
        }
      },
      dispose() { unsub(); hud.innerHTML = ""; },
    };
  },
};
export default fieldGoal;
