import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { buildSchoellkopf } from "../../world/venues/schoellkopf";
import { Frame, MAT } from "../../world/venues/kit";
import { flash, qa, toLeftThumb } from "../fx";
import { BAR, DIST_YD, FILL_S, HALF, PASS, STEP, YD, aimZone, fly, meter, windVec, type Flight, type Result, type Zone } from "./field_goal_sim";

/**
 * SCHOELLKOPF FIELD GOAL — 10 kicks from 20 to 52 yards at Schoellkopf Field, with Ithaca's LIVE wind
 * (ctx.data.windMs / windDir from Open-Meteo) pushing the ball. Two separate controls:
 *   AIM  — hold ← → (A D; touch: ◀ ▶ buttons or drag) to slide the aim ring along the crossbar into the green zone.
 *   KICK — hold Space / Enter (touch: the KICK button) to fill the power bar, let go in the green to kick.
 *          Holding too long runs into the red (over-swing: hooks left) and then the bar falls back.
 * Keys are fixed and stage-local (like every minigame's: listed on the intro card), not in the rebindable keymap,
 * which only has campus/overlay contexts. The kick physics and judge live in field_goal_sim.ts (shared with
 * scripts/qa/field_goal_model.cjs). Score = made kicks (≤ 10; server field_goal).
 */
const CALL: Record<Result, string> = { good: "GOOD!", short: "SHORT", wide_left: "WIDE LEFT", wide_right: "WIDE RIGHT", hook_left: "HOOKED LEFT" };
const CLOCK_S = 25; // play clock per kick (so an idle run still ends)
const KICK_KEYS = ["Space", "Enter", "Btn:kick"];

const fieldGoal: Activity = {
  key: "field_goal",
  title: "Schoellkopf Field Goal",
  kicker: "SCHOELLKOPF FIELD · LIVE ITHACA WIND",
  headline: "Ten Kicks. The Wind Is Real.",
  dek: "The wind you kick into is today's actual wind over Ithaca. Line up the kick, find your power, and split the uprights from farther and farther out.",
  goal: "Make 6 of 10 kicks (20 to 52 yd). Each kick: steer the aim ring into the green zone, then hold KICK and let go while the power needle is in the green.",
  controls: [
    { key: "← → / A D", does: "AIM: hold to slide the aim ring left or right. Park it in the green zone (it already allows for the wind)." },
    { key: "Space / Enter", does: "KICK: hold to fill the power bar, let go in the green. Hold too long and it hooks left, then falls back." },
    { key: "◀ ▶ / KICK", does: "On a phone: ◀ ▶ (or drag) to aim; hold the KICK button, let go in the green." },
  ],
  venue: { fac: "2603B", marker: { x: 440.3, z: 300.8, label: "Field Goal" } }, // on the turf at the north 25, kicking at the north posts (was up on the lot behind the Crescent)
  units: "kicks",
  higherIsBetter: true,
  minDurationMs: 7500,
  maxScore: 10,

  start(ctx: ActivityContext): ActivityRun {
    const reduced = (() => { try { const s = JSON.parse(localStorage.getItem("gt_cam") ?? "null"); if (s?.reduce === "on") return true; if (s?.reduce === "off") return false; } catch { /* default */ } try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } })();
    const touch = ctx.input.touch;
    const scene = new THREE.Scene();
    const day = 1 - ctx.look.night;
    scene.background = new THREE.Color().setHSL(0.58, 0.45, 0.35 + 0.35 * day);
    scene.fog = new THREE.Fog(scene.background as THREE.Color, 120, 320);
    scene.add(new THREE.HemisphereLight("#eaf2ff", "#3d5a2f", 0.6 + 1.0 * day));
    const sun = new THREE.DirectionalLight("#fff3e0", 1.8 * day + 0.3); sun.position.set(-40, 80, 30); sun.castShadow = true; scene.add(sun);
    // The real stadium (world/venues/schoellkopf.ts) in its own frame on flat ground. Its north crossbar sits on the
    // end line, 60 yd from midfield: with the stadium shifted by GZ + 60 yd, the crossbar plane is exactly z = GZ,
    // the plane the kick physics (field_goal_sim.ts, z = 0) judges. The turf is lifted 0.06 m.
    const GZ = -110 * YD, TURF = 0.06;
    const venue = buildSchoellkopf(() => 0, 0, new Frame(0, 0, 0), false, "low");
    const stadium = new THREE.Group(); stadium.add(venue.near, venue.field); stadium.position.z = GZ + 60 * YD; scene.add(stadium);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: "#56704a", roughness: 1 }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.02; apron.receiveShadow = true; scene.add(apron);
    MAT.lamp.emissiveIntensity = ctx.look.night > 0.3 ? 2.6 : 0;
    (venue.field.material as THREE.MeshStandardMaterial).emissiveIntensity = ctx.look.night > 0.3 ? 0.42 : 0;
    const owned: { dispose(): void }[] = [];
    const own = <T extends { dispose(): void }>(x: T) => { owned.push(x); return x; };
    const ball = new THREE.Mesh(own(new THREE.SphereGeometry(0.11, 14, 10)), own(new THREE.MeshStandardMaterial({ color: "#7a3b1d", roughness: 0.6 })));
    ball.scale.set(1, 1, 1.55); ball.castShadow = true; scene.add(ball);
    const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 600);

    // live wind: the real speed for the HUD, the capped vector for the physics (x east = right, z south = toward you)
    const wMs = Math.max(0, ctx.data.windMs ?? 3), wDir = ctx.data.windDir ?? 250, wind = windVec(wMs, wDir);
    const mph = Math.round(wMs * 2.237);
    const windWords = mph < 2 ? "calm" : Math.abs(wind.x) < 0.35 * Math.hypot(wind.x, wind.z) ? (wind.z < 0 ? "at your back" : "in your face") : wind.x > 0 ? "pushes right →" : "← pushes left";
    // arrow on screen: up = blowing toward the posts
    const windDeg = (Math.atan2(wind.x, -wind.z) * 180) / Math.PI;
    // winds are named for where they blow FROM (the meteorological bearing), e.g. 250° = "from the W"
    const dirName = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((wDir % 360) + 360) % 360) / 45) % 8];

    // ── aim visuals: ground line ball → target, a ring at the crossbar plane, the green zone between virtual posts ──
    const aimMat = own(new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.95, depthWrite: false }));
    const aimLine = new THREE.Mesh(own(new THREE.PlaneGeometry(0.26, 1).translate(0, 0.5, 0).rotateX(-Math.PI / 2)), aimMat);
    aimLine.renderOrder = 2; scene.add(aimLine);
    const ring = new THREE.Mesh(own(new THREE.TorusGeometry(0.85, 0.15, 8, 32)), aimMat); ring.renderOrder = 3; scene.add(ring);
    const dot = new THREE.Mesh(own(new THREE.SphereGeometry(0.12, 10, 8)), aimMat); scene.add(dot);
    const zoneMat = own(new THREE.MeshBasicMaterial({ color: "#3fbf6a", transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
    const zone = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)), zoneMat); zone.renderOrder = 1; scene.add(zone);
    const zoneEdgeMat = own(new THREE.MeshBasicMaterial({ color: "#3fbf6a", transparent: true, opacity: 0.9, depthWrite: false }));
    const zoneEdges = [0, 1].map(() => { const m = new THREE.Mesh(own(new THREE.BoxGeometry(0.1, 1, 0.1).translate(0, 0.5, 0)), zoneEdgeMat); scene.add(m); return m; });
    const zoneGround = new THREE.Mesh(own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), zoneMat); scene.add(zoneGround);
    const ZONE_H = 9; // the green window: crossbar to near the tops of the uprights
    // ball trail
    const TRAIL = 70, trailPos = new Float32Array(TRAIL * 3), trailGeo = own(new THREE.BufferGeometry());
    trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPos, 3)); trailGeo.setDrawRange(0, 0);
    const dotTex = own(new THREE.CanvasTexture((() => { const c = document.createElement("canvas"); c.width = c.height = 32; const g = c.getContext("2d")!; const r = g.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.55, "rgba(255,246,220,.8)"); r.addColorStop(1, "rgba(255,246,220,0)"); g.fillStyle = r; g.fillRect(0, 0, 32, 32); return c; })()));
    const trail = new THREE.Points(trailGeo, own(new THREE.PointsMaterial({ color: "#fff6dc", map: dotTex, size: 0.22, transparent: true, opacity: 0.9, depthWrite: false })));
    trail.frustumCulled = false; scene.add(trail);

    // ── HUD ──
    const hud = ctx.hud;
    const card = "background:#f3efe7;color:#1e1f1b;padding:10px 14px;border-radius:4px;box-shadow:0 2px 14px rgba(0,0,0,.18)";
    const lbl = "font:600 calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c";
    const kb = (t: string) => `<kbd style="display:inline-grid;place-items:center;min-width:30px;height:30px;padding:0 8px;margin:0 2px;border-radius:4px;background:#f3efe7;color:#1e1f1b;font:700 calc(15px * var(--ts, 1)) var(--sans);box-shadow:0 2px 0 #b9b3a5">${t}</kbd>`;
    const legendAim = touch ? `${kb("◀")}${kb("▶")} or drag` : `${kb("←")}${kb("→")}<span style="opacity:.7;margin:0 4px">or</span>${kb("A")}${kb("D")}`;
    const legendKick = touch ? `Hold ${kb("KICK")}` : `Hold ${kb("SPACE")}`;
    hud.innerHTML = `<div class="fg" style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui)">
      <div style="position:absolute;top:calc(14px + var(--sat,0px));left:calc(14px + var(--sal,0px));${card}">
        <div style="${lbl}">KICK</div><div class="fg-k" style="font:400 clamp(22px,6vw,30px)/1.05 var(--serif,Georgia)"></div>
        <div class="fg-d" style="font:700 clamp(18px,4.6vw,22px) var(--sans);margin-top:2px"></div>
        <div style="${lbl};margin-top:6px">MADE <span style="letter-spacing:0">(need ${PASS})</span></div><div class="fg-m" style="font:400 calc(26px * var(--ts, 1))/1.05 var(--serif,Georgia)">0</div></div>
      <div style="position:absolute;top:calc(14px + var(--sat,0px));right:calc(14px + var(--sar,0px));max-width:calc(50% - 22px);${card};text-align:right">
        <div style="${lbl}">LIVE WIND · ITHACA</div>
        <div style="display:flex;align-items:center;justify-content:flex-end;gap:10px;margin-top:2px">
          ${mph >= 2 ? `<svg viewBox="0 0 40 40" width="40" height="40" style="transform:rotate(${windDeg.toFixed(0)}deg);flex:none"><circle cx="20" cy="20" r="19" fill="#1e1f1b"/><path d="M20 7 L29 21 H23 V33 H17 V21 H11 Z" fill="#ffd27a"/></svg>` : ""}
          <div style="font:400 clamp(22px,6vw,30px)/1 var(--serif,Georgia)">${mph} mph</div></div>
        <div style="font:600 clamp(13px,3.6vw,15px) var(--sans);margin-top:4px">${windWords}</div></div>
      <div class="fg-hint" style="position:absolute;left:50%;top:calc(${touch ? 156 : 118}px + var(--sat,0px));transform:translateX(-50%);width:max-content;max-width:min(620px,calc(100% - 28px));padding:10px 16px;border-radius:5px;background:rgba(20,21,18,.88);color:#fff;font:600 clamp(16px,4.4vw,20px)/1.35 var(--sans);text-align:center"></div>
      <div class="fg-call" style="position:absolute;top:34%;width:100%;text-align:center;color:#fff;text-shadow:0 3px 22px rgba(0,0,0,.5);opacity:0;transition:opacity .2s">
        <div class="fg-call-h" style="font:400 clamp(52px,15vw,92px)/1 var(--serif,Georgia)"></div>
        <div class="fg-call-s" style="font:600 clamp(16px,4.4vw,20px) var(--sans);margin-top:10px"></div></div>
      <div style="position:absolute;left:50%;bottom:calc(${touch ? 132 : 96}px + var(--sab,0px));transform:translateX(-50%);width:min(460px,calc(100% - 32px))">
        <div style="display:flex;justify-content:space-between;font:700 calc(12px * var(--ts, 1)) var(--sans);letter-spacing:.12em;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.6);margin-bottom:5px"><span>POWER</span><span class="fg-pw-say"></span></div>
        <div class="fg-bar" style="position:relative;height:28px;border-radius:6px;overflow:hidden;background:#d9d2c3;box-shadow:0 2px 12px rgba(0,0,0,.3);border:2px solid #f3efe7">
          <i class="fg-fill" style="position:absolute;left:0;top:0;bottom:0;width:0;background:rgba(30,31,27,.35)"></i>
          <i class="fg-short" style="position:absolute;left:0;top:0;bottom:0;background:repeating-linear-gradient(135deg,#c9bfae 0 6px,#d9d2c3 6px 12px)"></i>
          <i class="fg-green" style="position:absolute;top:0;bottom:0;background:#2f9a55"></i>
          <i class="fg-red" style="position:absolute;top:0;bottom:0;right:0;background:#b31b1b"></i>
          <b class="fg-needle" style="position:absolute;top:-2px;bottom:-2px;width:6px;margin-left:-3px;left:0;background:#1e1f1b;border:1px solid #fff;border-radius:2px"></b></div>
        <div style="position:relative;height:16px;font:700 calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.1em;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,.7)">
          <span style="position:absolute;left:0;top:3px">SHORT</span><span class="fg-glbl" style="position:absolute;top:3px;transform:translateX(-50%)">GOOD</span><span style="position:absolute;right:0;top:3px">HOOK</span></div></div>
      <div class="fg-legend" style="position:absolute;left:calc(76px + var(--sal,0px));bottom:calc(22px + var(--sab,0px));max-width:calc(100% - 290px);display:${touch ? "none" : "flex"};flex-wrap:wrap;gap:10px 14px;align-items:center;white-space:nowrap;color:#fff;font:700 calc(17px * var(--ts, 1)) var(--sans);text-shadow:0 1px 6px rgba(0,0,0,.6)">
        <span class="fg-l-aim" style="padding:7px 12px;border-radius:6px;background:rgba(20,21,18,.72)">${legendAim}<span style="margin-left:8px">Aim</span></span>
        <span class="fg-l-kick" style="padding:7px 12px;border-radius:6px;background:rgba(20,21,18,.72)">${legendKick}<span style="margin-left:8px">Power, release to kick</span></span></div>
    </div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    const hint = (html: string) => { const h = $(".fg-hint"); h.innerHTML = html; h.style.display = html ? "" : "none"; };
    const kbH = (t: string) => `<kbd style="display:inline-block;padding:0 7px;margin:0 2px;border-radius:3px;background:#f3efe7;color:#1e1f1b;font:700 .85em var(--sans)">${t}</kbd>`;
    const AIM_KEYS = touch ? `${kbH("◀")}${kbH("▶")}` : `${kbH("←")}${kbH("→")}`, KICK_KEY = touch ? kbH("KICK") : kbH("SPACE");

    // ── on-screen buttons: ◀ ▶ under the left thumb (touch), KICK on the right ──
    const kickBtn = ctx.button("kick", touch ? "KICK" : "Hold to kick", "Space");
    if (touch) { kickBtn.style.minWidth = "108px"; kickBtn.style.height = "108px"; kickBtn.style.fontSize = "19px"; }
    let leftBtn: HTMLButtonElement | null = null, rightBtn: HTMLButtonElement | null = null;
    if (touch) {
      leftBtn = ctx.button("aimL", "◀"); rightBtn = ctx.button("aimR", "▶");
      toLeftThumb(leftBtn); toLeftThumb(rightBtn); rightBtn.style.left = "calc(168px + var(--sal, 0px))";
      for (const b of [leftBtn, rightBtn]) { b.style.minWidth = "84px"; b.style.height = "84px"; b.style.fontSize = "26px"; }
    }
    // exact release time (key-up / finger-up), so power doesn't depend on the frame rate
    let relAt = 0, lastUpd = performance.now();
    const onUp = (e: KeyboardEvent | PointerEvent) => { if (!("code" in e) || e.code === "Space" || e.code === "Enter") relAt = performance.now(); };
    addEventListener("keyup", onUp, true); kickBtn.addEventListener("pointerup", onUp); kickBtn.addEventListener("pointercancel", onUp);

    // ── state ──
    type Phase = "aim" | "charge" | "flight" | "result";
    let kickN = 0, made = 0, phase: Phase = "aim", done = false;
    let aimX = 0, aimHeld = 0, holdT = 0, power = 0, phaseT = 0, clock = CLOCK_S, longest = 0;
    let z: Zone = { c: 0, half: 1, need: 0.5, top: 0.6 }, dist = 20, sx = 0, fl: Flight | null = null, flT = 0, called = false, trailN = 0, trailAcc = 0;
    const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3(), tmpL = new THREE.Vector3();
    const posts = new THREE.Vector3(0, BAR + 2.5, GZ);
    const kickHeld = () => KICK_KEYS.some((k) => ctx.input.keys.has(k));

    const aimPose = () => {
      const z0 = GZ + dist * YD;
      camPos.set(sx * 0.55 + z.c * 0.1, 2.5, z0 + 6.5); camLook.set(z.c * 0.35, BAR + 1.2, GZ);
      camera.fov = Math.max(32, 50 - (dist - 20) * 0.5); camera.updateProjectionMatrix();
    };
    const setup = () => {
      dist = DIST_YD[kickN]; sx = Math.round((ctx.rand() - 0.5) * 8 * 10) / 10;
      z = aimZone(sx, dist, wind);
      // the first kick starts off target so you learn to aim; later kicks start dead centre (the wind is yours to fix)
      aimX = kickN === 0 ? (ctx.rand() < 0.5 ? -1 : 1) * 4.2 : 0;
      phase = "aim"; phaseT = 0; holdT = 0; power = 0; clock = CLOCK_S; fl = null; called = false; trailN = 0; trailGeo.setDrawRange(0, 0);
      ball.position.set(sx, 0.11 + TURF, GZ + dist * YD); ball.rotation.set(0, 0, 0); ball.visible = true;
      zone.position.set(z.c, BAR, GZ + 0.05); zone.scale.set(z.half * 2, ZONE_H, 1);
      zoneEdges[0].position.set(z.c - z.half, BAR, GZ + 0.05); zoneEdges[1].position.set(z.c + z.half, BAR, GZ + 0.05);
      for (const e of zoneEdges) e.scale.set(1, ZONE_H, 1);
      zoneGround.position.set(z.c, TURF + 0.02, GZ + 1.2); zoneGround.scale.set(z.half * 2, 1, 2.4);
      for (const o of [aimLine, ring, dot, zone, zoneGround, ...zoneEdges]) o.visible = true;
      $(".fg-k").textContent = `${kickN + 1} of 10`;
      $(".fg-d").textContent = `${dist} yd`;
      // power bar zones for this kick
      $(".fg-short").style.width = `${z.need * 100}%`;
      $(".fg-green").style.left = `${z.need * 100}%`; $(".fg-green").style.width = `${(z.top - z.need) * 100}%`;
      $(".fg-red").style.left = `${z.top * 100}%`;
      $(".fg-glbl").style.left = `${((z.need + z.top) / 2) * 100}%`;
      $(".fg-pw-say").textContent = "";
      setBar(0);
      aimPose(); camera.position.copy(camPos); camera.lookAt(camLook); tmpL.copy(camLook);
      $(".fg-call").style.opacity = "0";
      stepHint();
    };
    const setBar = (p: number) => { $(".fg-needle").style.left = `${p * 100}%`; $(".fg-fill").style.width = `${p * 100}%`; };
    const inZone = () => Math.abs(aimX - z.c) <= z.half;
    let lastHint = "";
    const stepHint = () => {
      let h = "";
      const windy = Math.abs(z.c) > 0.4 ? ` The wind moved the green zone ${z.c < 0 ? "left" : "right"}.` : "";
      if (phase === "aim") {
        if (kickN === 0) h = inZone() ? `Practice kick. <b style="color:#7fe0a0">Step 2:</b> now hold ${KICK_KEY} and watch the power bar. Let go in the <b style="color:#7fe0a0">green</b>.`
          : `Practice kick. <b style="color:#ffd27a">Step 1:</b> hold ${AIM_KEYS} to move the yellow ring into the <b style="color:#7fe0a0">green zone</b>.`;
        else h = inZone() ? `Aim set. Hold ${KICK_KEY}, let go in the green.${clock < 8 ? ` <b style="color:#ffd27a">${Math.ceil(clock)} s</b>` : ""}`
          : `${AIM_KEYS} Aim into the green zone.${windy}${clock < 8 ? ` <b style="color:#ffd27a">${Math.ceil(clock)} s</b>` : ""}`;
      } else if (phase === "charge") h = power > z.top ? `<b style="color:#ff8a7a">Too much!</b> Past the green it hooks left.` : power >= z.need ? `<b style="color:#7fe0a0">Let go now!</b>` : `Keep holding… let go in the <b style="color:#7fe0a0">green</b>.`;
      if (h !== lastHint) { lastHint = h; hint(h); }
    };
    const release = (extra: number) => {
      const p = meter(holdT + extra); power = p; setBar(p);
      fl = fly(sx, dist, aimX, p, wind, z.top); flT = 0; called = false; trailN = 0; trailAcc = 0;
      phase = "flight"; phaseT = 0; ctx.sfx("whistle");
      for (const o of [aimLine, ring, dot]) o.visible = false;
      zoneMat.opacity = 0.1;
      $(".fg-pw-say").textContent = p > z.top ? "OVER-SWUNG" : p >= z.need ? "GREEN" : "TOO SOFT";
      hint("");
    };
    const call = (res: Result) => {
      called = true;
      const good = res === "good";
      if (good) { made++; longest = Math.max(longest, dist); ctx.sfx("cheer"); } else ctx.sfx("bad");
      if (!reduced) flash(hud, good ? "good" : "bad");
      $(".fg-m").textContent = String(made);
      const sub = good ? (kickN === 0 ? "That's it: aim, then hold and let go in the green." : `${dist} yards. ${made} made.`)
        : res === "short" ? (power < z.need ? "Not enough power: hold a little longer." : "Into the wind: a bit more power.")
        : res === "hook_left" ? "Too much power: let go before the red."
        : "Aim inside the green zone.";
      $(".fg-call-h").textContent = CALL[res]; $(".fg-call-h").style.color = good ? "#7fe0a0" : "#fff";
      $(".fg-call-s").textContent = sub; $(".fg-call").style.opacity = "1";
    };
    const delay = () => { // play clock ran out
      phase = "result"; phaseT = 0; ctx.sfx("bad"); called = true;
      $(".fg-call-h").textContent = "DELAY OF GAME"; $(".fg-call-h").style.color = "#fff";
      $(".fg-call-s").textContent = `Aim with ${touch ? "◀ ▶" : "← →"}, then hold ${touch ? "KICK" : "SPACE"} and let go.`; $(".fg-call").style.opacity = "1";
      for (const o of [aimLine, ring, dot]) o.visible = false; hint("");
    };

    const unsub = ctx.input.onPress((c) => {
      if (done || !KICK_KEYS.includes(c)) return;
      if (phase === "aim" && phaseT > 0.25) { phase = "charge"; holdT = 0; relAt = 0; ctx.sfx("tick"); }
    });
    setup();

    return {
      scene, camera,
      // opening (transition.ts): flying in over the south end of Schoellkopf toward the posts, down to the kick
      entry: { establish: { pos: { x: 34, y: 36, z: camPos.z + 78 }, look: { x: 0, y: 4, z: GZ + 25 }, fov: 56 } },
      update(dt) {
        if (done) return;
        const now = performance.now();
        phaseT += dt;
        // ── AIM (held, independent of the kick) ──
        if (phase === "aim" || phase === "charge") {
          const k = ctx.input.keys;
          let dir = ctx.input.stick.x;
          if (k.has("Btn:aimL")) dir -= 1;
          if (k.has("Btn:aimR")) dir += 1;
          dir = Math.max(-1, Math.min(1, dir));
          aimHeld = Math.abs(dir) > 0.05 ? aimHeld + dt : 0;
          // starts slow (fine nudges), speeds up while held
          aimX = Math.max(-10, Math.min(10, aimX + dir * (1.6 + 4.4 * Math.min(1, aimHeld / 0.8)) * dt));
          const good = inZone();
          aimMat.color.set(good ? "#3fbf6a" : "#ffd27a");
          zoneMat.opacity = good ? 0.36 : 0.22 + (reduced ? 0 : 0.08 * Math.sin(phaseT * 5));
          const bx = ball.position.x, bz = ball.position.z, len = Math.hypot(aimX - bx, bz - GZ);
          aimLine.position.set(bx, TURF + 0.03, bz); aimLine.rotation.y = Math.atan2(-(aimX - bx), bz - GZ); aimLine.scale.set(1, 1, len);
          ring.position.set(aimX, BAR + 1.6, GZ); ring.lookAt(camera.position);
          dot.position.set(aimX, TURF + 0.1, GZ);
          if (phase === "aim") {
            clock -= dt;
            if (clock <= 0) delay();
          } else { // ── KICK: held power ──
            holdT += dt;
            power = meter(holdT); setBar(power);
            const held = kickHeld();
            if (!held || holdT > 6) release(!held && relAt ? Math.max(0, Math.min(dt, (relAt - lastUpd) / 1000)) - dt : 0);
          }
          if (phase === "aim" || phase === "charge") stepHint();
          aimPose();
          camera.position.lerp(camPos, 1 - Math.exp(-6 * dt)); tmpL.lerp(camLook, 1 - Math.exp(-6 * dt)); camera.lookAt(tmpL);
        } else if (phase === "flight" && fl) {
          flT += dt;
          const n = fl.pts.length / 3, f = Math.min(n - 1, flT / STEP), i = Math.floor(f), u = f - i, j = Math.min(n - 1, i + 1), P = fl.pts;
          ball.position.set(P[i * 3] + (P[j * 3] - P[i * 3]) * u, TURF + P[i * 3 + 1] + (P[j * 3 + 1] - P[i * 3 + 1]) * u, GZ + P[i * 3 + 2] + (P[j * 3 + 2] - P[i * 3 + 2]) * u);
          ball.rotation.x -= dt * 12;
          trailAcc += dt;
          if (trailAcc > 0.025) { trailAcc = 0; if (trailN < TRAIL) trailN++; trailPos.copyWithin(3, 0, (TRAIL - 1) * 3); trailPos[0] = ball.position.x; trailPos[1] = ball.position.y; trailPos[2] = ball.position.z; trailGeo.attributes.position.needsUpdate = true; trailGeo.setDrawRange(0, trailN); }
          if (!called && f >= fl.callAt) call(fl.result);
          if (!reduced) { // chase cam: behind and above the ball, looking between the ball and the posts
            tmp.set(ball.position.x * 0.6, Math.max(2.2, ball.position.y * 0.6 + 1.6), Math.max(GZ + 17, ball.position.z + 8));
            camera.position.lerp(tmp, 1 - Math.exp(-3.2 * dt));
            camLook.copy(ball.position).lerp(posts, 0.45); tmpL.lerp(camLook, 1 - Math.exp(-5 * dt)); camera.lookAt(tmpL);
            camera.fov += (50 - camera.fov) * (1 - Math.exp(-2 * dt)); camera.updateProjectionMatrix();
          }
          if (f >= n - 1) { if (!called) call(fl.result); phase = "result"; phaseT = 0; }
        } else if (phase === "result") {
          if (phaseT > 1.8) {
            kickN++;
            if (kickN >= DIST_YD.length) {
              done = true; qa({ phase: "done", kick: kickN, made });
              ctx.finish({ score: made, passed: made >= PASS, display: `${made} of 10`, stats: [["Longest made", longest ? `${longest} yd` : "—"], ["Wind", mph < 2 ? "Calm" : `${mph} mph from ${dirName}`], ["Made", `${made} of 10`]] });
              return;
            }
            setup();
          }
        }
        lastUpd = now;
        qa({ phase, kick: kickN, made, dist, aimX, zoneC: z.c, zoneHalf: z.half, inZone: inZone(), need: z.need, top: z.top, power, holdT, fill: FILL_S, clock, result: fl && called ? fl.result : null, half: HALF });
      },
      dispose() {
        unsub(); hud.innerHTML = "";
        removeEventListener("keyup", onUp, true);
        for (const g of venue.owned.geos) g.dispose(); for (const m of venue.owned.mats) m.dispose(); for (const t of venue.owned.texs) t.dispose();
        apron.geometry.dispose(); (apron.material as THREE.Material).dispose();
        for (const o of owned) o.dispose();
      },
    };
  },
};
export default fieldGoal;
