import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { Avatar } from "../../avatar";
import { coach, flash, pop, qa } from "../fx";

/**
 * BARTON 400 — one lap of the indoor track under Barton Hall's arched trusses against three pacers.
 * Alternate ←/→ (or the two big buttons) for stride rhythm; holding a steady cadence builds speed, mashing
 * drains energy; energy left at the last 100 m becomes your kick. Score ≤ 1000 (server: run_400, 40 s min).
 */
const LAP = 400, STRAIGHT = 70; // 70 m straights; curve radius from the remainder
const R = (LAP - 2 * STRAIGHT) / (2 * Math.PI);

function trackPoint(s: number, lane: number, out: THREE.Vector3) {
  // s in metres along lane 1; centred at origin, straights along x
  const r = R + lane * 1.22;
  const len = 2 * STRAIGHT + 2 * Math.PI * r, u = ((s % LAP) / LAP) * len;
  if (u < STRAIGHT) out.set(-STRAIGHT / 2 + u, 0, r);
  else if (u < STRAIGHT + Math.PI * r) { const a = (u - STRAIGHT) / r; out.set(STRAIGHT / 2 + Math.sin(a) * r, 0, Math.cos(a) * r); }
  else if (u < 2 * STRAIGHT + Math.PI * r) out.set(STRAIGHT / 2 - (u - STRAIGHT - Math.PI * r), 0, -r);
  else { const a = (u - 2 * STRAIGHT - Math.PI * r) / r; out.set(-STRAIGHT / 2 - Math.sin(a) * r, 0, -Math.cos(a) * r); }
  return out;
}

const run400: Activity = {
  key: "run_400",
  title: "Barton 400",
  kicker: "BARTON HALL · INDOOR TRACK",
  headline: "One Lap. Three Pacers. Don't Go Out Too Fast.",
  dek: "Barton's indoor track runs under the steel arches of the old drill hall. Pace yourself against three runners over one full 400.",
  goal: "Run the lap in under 75 s. Alternate left/right in time with the pacing light; kick in the last 100 m.",
  controls: [{ key: "← → / tap left & right side", does: "Alternate strides with the pacing light" }, { key: "Space / Kick (last 100 m)", does: "Sprint finish" }],
  venue: { hotspot: "run400", fac: "1001" },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 20000,
  maxScore: 1000,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#cfc8b8"); scene.fog = new THREE.Fog("#cfc8b8", 60, 160);
    scene.add(new THREE.HemisphereLight("#fff6e8", "#5a5045", 1.5));
    const sun = new THREE.DirectionalLight("#fff", 1.3); sun.position.set(30, 60, 20); scene.add(sun);
    const metal = new THREE.MeshStandardMaterial({ color: "#3a3d42", roughness: 0.5, metalness: 0.6 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(220, 140), new THREE.MeshStandardMaterial({ color: "#8a7b66", roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);
    // track surface: lanes as a ribbon
    const pts: THREE.Vector3[] = [], v = new THREE.Vector3();
    const trackGeo = new THREE.BufferGeometry(), P: number[] = [], C: number[] = [], seg = 240;
    for (let i = 0; i <= seg; i++) for (const lane of [-0.6, 4.6]) { trackPoint((i / seg) * LAP, lane, v); P.push(v.x, 0.01, v.z); }
    const idx: number[] = []; for (let i = 0; i < seg; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    trackGeo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); trackGeo.setIndex(idx); trackGeo.computeVertexNormals();
    scene.add(new THREE.Mesh(trackGeo, new THREE.MeshStandardMaterial({ color: "#a8432e", roughness: 0.85, side: THREE.DoubleSide })));
    for (let lane = 0; lane <= 4; lane++) { // white lane lines
      const lp: THREE.Vector3[] = []; for (let i = 0; i <= seg; i++) lp.push(trackPoint((i / seg) * LAP, lane - 0.6 + 0.0, new THREE.Vector3()).setY(0.02));
      scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(lp), new THREE.LineBasicMaterial({ color: "#f4efe6" })));
    }
    void pts; void C;
    for (let i = -7; i <= 7; i++) { const arch = new THREE.Mesh(new THREE.TorusGeometry(36, 0.5, 6, 48, Math.PI), metal); arch.position.set(i * 9, 0, 0); arch.rotation.y = Math.PI / 2; scene.add(arch); }
    const finish = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 5), new THREE.MeshBasicMaterial({ color: "#ffffff" }));
    finish.rotation.x = -Math.PI / 2; trackPoint(0, 1.7, v); finish.position.set(v.x, 0.03, v.z + 0); scene.add(finish);

    const me = new Avatar({ hoodie: "#b31b1b", pants: "#1e1f1b", skin: "#e0ac69", hat: 0, goose: false, jersey: 0 }, "You");
    scene.add(me.root);
    const pacers = [0, 1, 2].map((k) => {
      const a = new Avatar({ hoodie: ["#2f6db3", "#3e6b4f", "#6b4fa0"][k], pants: "#2b2f3a", skin: ["#c68c5e", "#f1c9a5", "#7a4b2a"][k], hat: 0, goose: false, jersey: 0 });
      scene.add(a.root);
      // target splits: 62 s, 66 s, 71 s laps with personality (fast start / even / negative split)
      const T = [62, 66, 71][k], shape = [1.08, 1.0, 0.94][k];
      return { a, lane: k + 2, s: 0, speed: (LAP / T) * shape, T, shape };
    });
    const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);

    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui)">
      <div style="position:absolute;top:16px;left:16px;background:#f3efe7;color:#1e1f1b;padding:10px 14px;border-radius:3px">
        <div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c">TIME</div><div class="r4-t" style="font-family:var(--serif,Georgia);font-size:calc(30px * var(--ts, 1))">0.0</div>
        <div class="r4-d" style="font:500 calc(13px * var(--ts, 1)) var(--sans)">400 m to go</div></div>
      <div style="position:absolute;top:16px;right:16px;width:200px;background:#f3efe7;padding:10px 12px;border-radius:3px;color:#1e1f1b">
        <div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c">ENERGY</div><div style="height:8px;background:#e1d9c8;border-radius:4px;overflow:hidden;margin-top:6px"><i class="r4-e" style="display:block;height:100%;background:#2f6b45"></i></div>
        <div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c;margin-top:10px">RHYTHM</div><div style="height:8px;background:#e1d9c8;border-radius:4px;overflow:hidden;margin-top:6px"><i class="r4-r" style="display:block;height:100%;background:#1e1f1b"></i></div>
      </div>
      <div class="r4-pace" style="position:absolute;left:50%;bottom:calc(120px + var(--sab,0px));transform:translateX(-50%);width:min(300px,64vw);height:44px;background:rgba(20,21,18,.75);border-radius:22px">
        <b class="r4-pl" style="position:absolute;left:8px;top:8px;width:28px;height:28px;border-radius:50%;border:2px solid #f3efe7;color:#f3efe7;font:600 calc(12px * var(--ts, 1))/24px var(--sans);text-align:center">L</b>
        <b class="r4-pr" style="position:absolute;right:8px;top:8px;width:28px;height:28px;border-radius:50%;border:2px solid #f3efe7;color:#f3efe7;font:600 calc(12px * var(--ts, 1))/24px var(--sans);text-align:center">R</b>
        <i class="r4-dot" style="position:absolute;top:13px;left:0;width:18px;height:18px;margin-left:-9px;border-radius:50%;background:#ffd27a;box-shadow:0 0 12px #ffd27a"></i></div>
      <div class="r4-msg" style="position:absolute;top:40%;width:100%;text-align:center;font-family:var(--serif,Georgia);font-size:calc(44px * var(--ts, 1));color:#fff;text-shadow:0 3px 20px rgba(0,0,0,.4)"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    const K = ctx.button("kick", "Kick", "Space");
    K.style.opacity = "0.35";
    if (!ctx.input.touch) { ctx.button("right", "Right", "→"); ctx.button("left", "Left", "←"); }

    let s = 0, speed = 0, energy = 1, rhythm = 0, lastFoot = "", lastStep = 0, t = 0, kick = false, done = false, beat = 0.34;
    const step = (foot: "L" | "R") => {
      if (done) return;
      if (foot === lastFoot) { rhythm = Math.max(0, rhythm - 0.25); ctx.sfx("bad"); flash(hud, "bad"); pop(hud, "Same foot! Alternate", "bad", 50, 62); return; } // same foot twice: stumble
      const dt = t - lastStep; lastStep = t; lastFoot = foot;
      const err = Math.abs(dt - beat) / beat; // ideal cadence ≈ 0.34 s per step
      rhythm = Math.min(1, Math.max(0, rhythm + (err < 0.25 ? 0.18 : err < 0.5 ? 0.06 : -0.12)));
      energy = Math.max(0, energy - (dt < beat * 0.6 ? 0.018 : 0.004)); // mashing burns energy
      if (dt < beat * 0.6) { if (++mash % 4 === 0) pop(hud, "Too fast: you're burning energy", "bad", 50, 62); }
      else if (err < 0.25 && ++good % 8 === 0) pop(hud, "Smooth stride", "good", 50, 62);
      if (good === 3 && !coached) { coached = true; coach(hud, "That's the rhythm. Keep it steady; save energy for the last 100 m.", 2600); }
      ctx.sfx("tick");
    };
    let mash = 0, good = 0, coached = false;
    const unsub = ctx.input.onPress((c) => {
      if (c === "Tap") step(ctx.input.pointer.x < 0 ? "L" : "R");
      else if (c === "ArrowLeft" || c === "KeyA" || c === "Btn:left") step("L");
      else if (c === "ArrowRight" || c === "KeyD" || c === "Btn:right") step("R");
      else if ((c === "Space" || c === "Btn:kick") && s > 300 && !kick) { kick = true; ctx.sfx("cheer"); flash(hud, "gold"); $(".r4-msg").textContent = "KICK!"; setTimeout(() => ($(".r4-msg").textContent = ""), 900); }
      else if ((c === "Space" || c === "Btn:kick") && s <= 300) pop(hud, `Kick unlocks in ${Math.ceil(300 - s)} m`, "info", 50, 62);
    });
    coach(hud, ctx.input.touch ? "Tap the <b>left</b> and <b>right</b> side of the screen in turn, each time the light reaches that side." : "Press <kbd>←</kbd> and <kbd>→</kbd> in turn, each time the light reaches that side.");
    const pos = new THREE.Vector3(), ahead = new THREE.Vector3();
    let kickHint = false, snapCam = false;

    const run: ActivityRun = {
      scene, camera,
      update(dt) {
        if (done) return;
        t += dt;
        rhythm = Math.max(0, rhythm - dt * 0.35); // rhythm fades unless you keep stepping
        const top = 6.2 + 2.6 * rhythm * (0.4 + 0.6 * energy) + (kick ? 2.2 * energy : 0);
        speed += (top * (t - lastStep < 0.8 ? 1 : 0.2) - speed) * Math.min(1, dt * 1.6);
        if (kick) energy = Math.max(0, energy - dt * 0.09);
        s += speed * dt;
        for (const p of pacers) {
          const frac = p.s / LAP, sp = (LAP / p.T) * (frac < 0.5 ? p.shape : 2 - p.shape);
          p.s += sp * dt; trackPoint(p.s, p.lane, pos); p.a.root.position.copy(pos);
          trackPoint(p.s + 1, p.lane, ahead); p.a.root.lookAt(ahead); p.a.root.rotateY(Math.PI); p.a.anim = 2; p.a.tick(dt, sp);
        }
        trackPoint(s, 1, pos); me.root.position.copy(pos); trackPoint(s + 1, 1, ahead); me.root.lookAt(ahead); me.root.rotateY(Math.PI);
        me.anim = speed > 5 ? 2 : speed > 0.5 ? 1 : 0; me.tick(dt, speed);
        // chase camera
        const back = trackPoint(s >= 6 ? s - 6 : s - 6 + LAP, 0.2, new THREE.Vector3()); // 6 m behind (wraps at the start line)
        camera.position.lerp(back.setY(2.6), snapCam ? 1 : Math.min(1, dt * 4)); camera.lookAt(ahead.x, 1.2, ahead.z); snapCam = false;
        $(".r4-t").textContent = t.toFixed(1);
        // pacing light: one side per ideal step
        const cyc = (t % (2 * beat)) / (2 * beat), side = cyc < 0.5 ? cyc * 2 : 2 - cyc * 2; // 0 = left … 1 = right
        ($(".r4-dot")).style.left = `${8 + 14 + side * (($(".r4-pace")).clientWidth - 44)}px`;
        ($(".r4-pl")).style.background = side < 0.12 ? "#ffd27a" : "transparent"; ($(".r4-pr")).style.background = side > 0.88 ? "#ffd27a" : "transparent";
        const kickable = s > 300 && !kick; K.style.opacity = kickable || kick ? "1" : "0.35";
        if (kickable && !kickHint) { kickHint = true; coach(hud, "Last 100 m: <b>KICK</b> now!", 2500); ctx.sfx("whistle"); }
        qa({ t, s, side, lastFoot, kickable, beat, rhythm, energy });
        $(".r4-d").textContent = s < LAP ? `${Math.max(0, Math.ceil(LAP - s))} m to go` : "Finished";
        ($(".r4-e")).style.width = `${energy * 100}%`; ($(".r4-r")).style.width = `${rhythm * 100}%`;
        if (s >= LAP) {
          done = true; ctx.sfx("whistle"); coach(hud, "");
          const place = 1 + pacers.filter((p) => p.s >= LAP).length;
          const score = Math.max(0, Math.min(1000, Math.round(1000 - (t - 52) * 28)));
          ctx.finish({ score, passed: t < 75, display: `${t.toFixed(1)} s · ${["1st", "2nd", "3rd", "4th"][place - 1]} place`, stats: [["Time", `${t.toFixed(2)} s`], ["Place", `${place} of 4`], ["Kick used", kick ? "Yes" : "No"]] });
        }
      },
      dispose() { unsub(); hud.innerHTML = ""; },
      // runners on the start line and the chase camera behind you before the first frame (update() eases it there)
      // the opening: Barton's floor from high over the infield, down to the start line
      entry: { settle: () => { snapCam = true; run.update(0); }, establish: { pos: { x: -8, y: 15, z: 12 }, look: { x: -STRAIGHT / 2, y: 0.8, z: R }, fov: 58 } },
    };
    return run;
  },
};
export default run400;
