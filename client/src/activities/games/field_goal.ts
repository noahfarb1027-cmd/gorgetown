import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { buildSchoellkopf } from "../../world/venues/schoellkopf";
import { Frame, MAT } from "../../world/venues/kit";
import { coach, flash, pop, qa } from "../fx";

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
  goal: "Make 6 of 10 kicks. Lock the aim when the line turns green, then stop the power bar past the tick.",
  controls: [{ key: "Space / tap", does: "1st press locks the aim (line between the uprights)" }, { key: "Space / tap", does: "2nd press kicks: stop the power bar past the tick" }],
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
    // the real stadium (world/venues/schoellkopf.ts) in its own frame, flat ground; north end line at GZ
    const GZ = -110 * YD, half = 5.64 / 2, bar = 3.05;
    const venue = buildSchoellkopf(() => 0, 0, new Frame(0, 0, 0), false, "low");
    const stadium = new THREE.Group(); stadium.add(venue.near, venue.field); stadium.position.z = GZ + 60 * YD; scene.add(stadium);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: "#56704a", roughness: 1 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.02; apron.receiveShadow = true; scene.add(apron);
    MAT.lamp.emissiveIntensity = ctx.look.night > 0.3 ? 2.6 : 0;
    (venue.field.material as THREE.MeshStandardMaterial).emissiveIntensity = ctx.look.night > 0.3 ? 0.42 : 0;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshStandardMaterial({ color: "#7a3b1d", roughness: 0.6 }));
    ball.scale.set(1, 1, 1.55); ball.castShadow = true; scene.add(ball);
    const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 600);

    // live wind: convert meteorological "from" bearing to a game vector (x east, z south). Kick direction is −z (north).
    const wMs = Math.min(14, ctx.data.windMs ?? 3), wFrom = THREE.MathUtils.degToRad(ctx.data.windDir ?? 250);
    const wind = new THREE.Vector3(-Math.sin(wFrom), 0, Math.cos(wFrom)).multiplyScalar(wMs);
    // aim line along the ground toward the posts: yellow, green when it would split the uprights (no wind)
    const aimMat = new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.9, depthWrite: false });
    const aimLine = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 1).translate(0, 0.5, 0).rotateX(-Math.PI / 2), aimMat);
    const arrow = new THREE.Group(); arrow.add(aimLine); scene.add(arrow);

    const hud = ctx.hud;
    const comp = Math.round(((Math.atan2(wind.x, -wind.z) * 180) / Math.PI + 360) % 360);
    const dirName = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round(comp / 45) % 8];
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;background:#f3efe7;padding:10px 14px;border-radius:3px">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">KICK</div><div class="fg-k" style="font-family:var(--serif,Georgia);font-size:clamp(18px,5vw,26px)"></div>
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c;margin-top:6px">MADE</div><div class="fg-m" style="font-family:var(--serif,Georgia);font-size:26px">0</div></div>
      <div style="position:absolute;top:16px;right:16px;max-width:calc(50% - 24px);background:#f3efe7;padding:10px 14px;border-radius:3px;text-align:right">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">LIVE WIND · ITHACA</div>
        <div style="font-family:var(--serif,Georgia);font-size:clamp(17px,4.6vw,24px);line-height:1.15">${(wMs * 2.237).toFixed(0)} mph ${Math.abs(wind.x) < 0.6 ? (wind.z < 0 ? "at your back" : "in your face") : wind.x > 0 ? "→ pushes right" : "← pushes left"}</div></div>
      <div style="position:absolute;bottom:110px;left:50%;transform:translateX(-50%);width:min(360px,80vw);height:14px;background:rgba(243,239,231,.9);border-radius:7px;overflow:hidden">
        <i class="fg-p" style="display:block;height:100%;width:0;background:linear-gradient(90deg,#b31b1b,#e3b43a 50%,#2f6b45)"></i><b class="fg-need" style="position:absolute;top:-6px;bottom:-6px;width:4px;margin-left:-2px;background:#1e1f1b;border-radius:2px"></b></div>
      <div class="fg-msg" style="position:absolute;top:36%;width:100%;text-align:center;font-family:var(--serif,Georgia);font-size:46px;color:#fff;text-shadow:0 3px 20px rgba(0,0,0,.45)"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    ctx.button("kick", "Kick", "Space");
    const DIST = [3, 8, 13, 18, 21, 25, 28, 31, 35, 38]; // line of scrimmage yards (+17 = kick distance, 20–55 yd)
    let kickN = 0, made = 0, phase: "aim" | "power" | "flight" | "wait" = "aim", t = 0, aim = 0, power = 0, done = false, waitT = 0, need = 0.5;
    const ANG = 0.62;
    /** Minimum power that clears the crossbar at this distance (no wind), with a small margin. */
    const needPower = (from: THREE.Vector3) => {
      for (let p = 0; p <= 1; p += 0.01) {
        const sp = 16 + 15 * p, vh = sp * Math.cos(ANG), vy = sp * Math.sin(ANG), d = from.z - GZ, tt = d / vh;
        if (vy * tt - 4.905 * tt * tt > bar + 0.6) return Math.min(0.95, p);
      }
      return 0.95;
    };
    const vel = new THREE.Vector3(), start = new THREE.Vector3();
    const setup = () => {
      const d = DIST[kickN] * YD; start.set((ctx.rand() - 0.5) * 8, 0.11, GZ + d + 7 * YD);
      ball.position.copy(start); ball.rotation.set(0, 0, 0); phase = "aim"; t = 0;
      $(".fg-k").textContent = `${kickN + 1} of 10 · ${DIST[kickN] + 17} yd`;
      need = needPower(start); $(".fg-need").style.left = `${need * 100}%`; $(".fg-p").style.width = "0";
      camera.position.set(start.x * 0.6, 2.4, start.z + 7); camera.lookAt(0, 2.5, GZ);
      if (kickN === 0) coach(hud, "Press <b>Space</b> / tap when the line on the grass turns <b>green</b>.");
    };
    const press = () => {
      if (done) return;
      if (phase === "aim") { phase = "power"; t = 0; ctx.sfx("tick"); if (kickN === 0) coach(hud, "Now stop the power bar <b>past the black tick</b>."); }
      else if (phase === "power") {
        phase = "flight"; arrow.visible = false; coach(hud, "");
        const sp = 16 + 15 * power, dir = new THREE.Vector3(Math.sin(aim), 0, -Math.cos(aim));
        vel.copy(dir).multiplyScalar(sp * Math.cos(ANG)).setY(sp * Math.sin(ANG)); ctx.sfx("whistle");
        pop(hud, power >= need ? "Good leg" : "Not enough!", power >= need ? "good" : "bad", 50, 70);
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
          const base = Math.atan2(-start.x, start.z - GZ); aim = base + Math.sin(t * (1.2 + kickN * 0.14)) * 0.2;
          const len = start.z - GZ, xAt = start.x + Math.tan(aim) * len, good = Math.abs(xAt) < half - 0.35;
          arrow.visible = true; arrow.position.copy(start).setY(0.04); arrow.rotation.y = -aim; aimLine.scale.set(1, 1, len);
          aimMat.color.set(good ? "#3fbf6a" : "#ffd27a");
          qa({ phase, good, need, power, kick: kickN, made });
        } else if (phase === "power") {
          power = 0.5 - 0.5 * Math.cos(t * (2.6 + kickN * 0.12)); ($(".fg-p")).style.width = `${power * 100}%`;
          qa({ phase, good: false, need, power, kick: kickN, made });
        } else if (phase === "flight") {
          vel.y -= 9.81 * dt; vel.x += (wind.x - vel.x) * 0.06 * dt; vel.z += (wind.z - vel.z) * 0.06 * dt; // air drag toward the live wind
          ball.position.addScaledVector(vel, dt); ball.rotation.x -= dt * 14;
          camera.position.lerp(new THREE.Vector3(ball.position.x * 0.5, ball.position.y + 2, ball.position.z + 9), Math.min(1, dt * 2.5)); camera.lookAt(ball.position);
          if (ball.position.z <= GZ) {
            const good = ball.position.y > bar && Math.abs(ball.position.x) < half;
            if (good) { made++; ctx.sfx("cheer"); flash(hud, "good"); $(".fg-msg").textContent = "It's good!"; } else { ctx.sfx("bad"); flash(hud, "bad"); $(".fg-msg").textContent = ball.position.y <= bar ? "Short" : ball.position.x < 0 ? "Wide left" : "Wide right"; }
            $(".fg-m").textContent = String(made); phase = "wait"; waitT = 0;
          } else if (ball.position.y < 0.11) { ctx.sfx("bad"); flash(hud, "bad"); $(".fg-msg").textContent = "Short"; phase = "wait"; waitT = 0; }
          qa({ phase, good: false, need, power, kick: kickN, made });
        } else if (phase === "wait") {
          waitT += dt;
          if (waitT > 1.6) {
            $(".fg-msg").textContent = ""; kickN++;
            if (kickN >= DIST.length) {
              done = true;
              ctx.finish({ score: made, passed: made >= 6, display: `${made} of 10`, stats: [["Longest try", `${DIST[DIST.length - 1] + 17} yd`], ["Wind", `${(wMs * 2.237).toFixed(0)} mph ${dirName}`], ["Made", `${made}`]] });
            } else setup();
          }
        }
      },
      dispose() {
        unsub(); hud.innerHTML = "";
        for (const g of venue.owned.geos) g.dispose(); for (const m of venue.owned.mats) m.dispose(); for (const t of venue.owned.texs) t.dispose();
        apron.geometry.dispose(); (apron.material as THREE.Material).dispose();
      },
    };
  },
};
export default fieldGoal;
