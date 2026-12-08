import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, flash, pop, qa } from "../fx";

/**
 * FISH TOSS — Lynah's student section tradition before the Harvard game: toss (cartoon, rubbery) fish onto the
 * ice. Aim + rhythm: put the reticle on a face-off circle (tap/click the ice, or arrows), and throw ON the chant's
 * beat — on-beat throws land where you aimed, late ones scatter. The glowing circle is worth double.
 * 16 fish; the first 3 are a slow tutorial. Ice-safe, harmless, silly. Score ≤ 2000 (server: fish_toss).
 */
const FISH = 16, TUTORIAL = 3;

const fishToss: Activity = {
  key: "fish_toss",
  title: "Fish Toss",
  kicker: "LYNAH RINK · STUDENT SECTION TRADITION",
  headline: "The Harvard Game. You Brought a Fish.",
  dek: "Lynah's student section has a famous pre-game tradition against Harvard. Throw on the chant's beat and land your (rubber) fish in the circles.",
  goal: "Score 600+ with 16 fish: land them in the red circles, on the beat. The glowing circle pays double.",
  controls: [{ key: "Tap / click the ice", does: "Aim there and throw" }, { key: "← → ↑ ↓ + Space", does: "Move the aim, throw" }, { key: "On the beat", does: "Throw when the ring closes" }],
  venue: { hotspot: "fishtoss", fac: "2613", marker: { x: 488, z: 148, label: "Fish Toss" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 12500,
  maxScore: 2000,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#1d1f24");
    scene.add(new THREE.HemisphereLight("#f4f7ff", "#30343c", 1.4));
    const top = new THREE.DirectionalLight("#fff", 1.4); top.position.set(0, 30, 10); scene.add(top);
    const ice = new THREE.Mesh(new THREE.PlaneGeometry(26, 60), new THREE.MeshStandardMaterial({ color: "#eef4f8", roughness: 0.15, metalness: 0.05 }));
    ice.rotation.x = -Math.PI / 2; scene.add(ice);
    const lineMat = (c: string) => new THREE.MeshBasicMaterial({ color: c, transparent: true });
    const red = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.3), lineMat("#c23b3b")); red.rotation.x = -Math.PI / 2; red.position.y = 0.01; scene.add(red);
    for (const z of [-9, 9]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.3), lineMat("#2f5fa8")); b.rotation.x = -Math.PI / 2; b.position.set(0, 0.01, z); scene.add(b); }
    // target circles (face-off circles): nearer = easier = fewer points
    const targets = [{ x: 0, z: 0, r: 2.4, pts: 100 }, { x: -6.7, z: -12, r: 2.8, pts: 150 }, { x: 6.7, z: -12, r: 2.8, pts: 150 }, { x: -6.7, z: 12, r: 2.8, pts: 60 }, { x: 6.7, z: 12, r: 2.8, pts: 60 }];
    const rings = targets.map((t) => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(t.r - 0.14, t.r, 48), lineMat("#c23b3b")); ring.rotation.x = -Math.PI / 2; ring.position.set(t.x, 0.012, t.z); scene.add(ring);
      const fill = new THREE.Mesh(new THREE.CircleGeometry(t.r - 0.14, 48), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0, depthWrite: false })); fill.rotation.x = -Math.PI / 2; fill.position.set(t.x, 0.011, t.z); scene.add(fill);
      return { ring, fill };
    });
    // boards + glass, stands rising behind (the student section, stylized crowd cards)
    const boards = new THREE.Mesh(new THREE.BoxGeometry(26.6, 1.1, 0.2), new THREE.MeshStandardMaterial({ color: "#f5f5f2" })); boards.position.set(0, 0.55, 30); scene.add(boards);
    const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.8, 0.3), new THREE.MeshStandardMaterial({ color: "#fff" }), 600);
    const M = new THREE.Matrix4(), col = new THREE.Color(), cols = ["#b31b1b", "#b31b1b", "#f2f2f2", "#2b2f3a", "#b31b1b"];
    let n = 0; for (let r = 0; r < 12; r++) for (let c = -25; c < 25; c++) { M.makeTranslation(c * 0.55, 1.4 + r * 0.55, 31 + r * 0.7); crowd.setMatrixAt(n, M); crowd.setColorAt(n, col.set(cols[(r * 3 + c * 7 + 99) % cols.length])); n++; }
    crowd.count = n; scene.add(crowd);
    // the far end: boards, glass and the other stands, so the rink isn't floating in a void
    const farBoards = boards.clone(); farBoards.position.z = -30; scene.add(farBoards);
    const far = new THREE.InstancedMesh(crowd.geometry, crowd.material, 600); let fn = 0;
    for (let r = 0; r < 14; r++) for (let c = -25; c < 25; c++) { M.makeTranslation(c * 0.55, 1.4 + r * 0.6, -31 - r * 0.7); far.setMatrixAt(fn, M); far.setColorAt(fn, col.set(cols[(r * 5 + c * 3 + 77) % cols.length]).multiplyScalar(0.8)); fn++; }
    far.count = fn; scene.add(far);
    for (const sx of [-1, 1]) { const side = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1.1, 60), boards.material); side.position.set(sx * 13.3, 0.55, 0); scene.add(side); }
    scene.fog = new THREE.Fog("#1d1f24", 45, 90);
    const crowdBase = Array.from({ length: n }, (_, i) => { crowd.getMatrixAt(i, M); return new THREE.Vector3().setFromMatrixPosition(M); });
    const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 200);
    // aim reticle on the ice
    const aim = new THREE.Vector3(0, 0, 0);
    const reticle = new THREE.Group(); scene.add(reticle);
    const retMat = new THREE.MeshBasicMaterial({ color: "#1e1f1b", transparent: true, opacity: 0.85, depthWrite: false });
    const retRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 32), retMat); retRing.rotation.x = -Math.PI / 2; reticle.add(retRing);
    for (const a of [0, Math.PI / 2]) { const bar = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.12), retMat); bar.rotation.set(-Math.PI / 2, 0, a); reticle.add(bar); }
    reticle.position.y = 0.03;

    const fishGeo = (() => { const g = new THREE.SphereGeometry(0.25, 12, 8); g.scale(1, 0.45, 2.2); return g; })();
    const fishMat = new THREE.MeshStandardMaterial({ color: "#7d9aa8", roughness: 0.45, metalness: 0.2 });
    const fishes: { m: THREE.Mesh; v: THREE.Vector3; landed: boolean; scored: boolean }[] = [];
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c">SCORE</div><div class="ft-s" style="font-family:var(--serif,Georgia);font-size:calc(28px * var(--ts, 1))">0</div><div class="ft-c" style="font:500 calc(12px * var(--ts, 1)) var(--sans);min-height:15px"></div></div>
      <div style="position:absolute;top:16px;right:16px;background:#f3efe7;padding:10px 14px;border-radius:3px;text-align:right"><div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;color:#7a776c">FISH LEFT</div><div class="ft-n" style="font-family:var(--serif,Georgia);font-size:calc(28px * var(--ts, 1))">${FISH}</div></div>
      <div class="ft-beat" style="position:absolute;left:50%;bottom:calc(28px + var(--sab,0px));transform:translateX(-50%);width:96px;height:96px">
        <div class="ft-ring" style="position:absolute;inset:0;border:4px solid #f3efe7;border-radius:50%"></div>
        <div class="ft-core" style="position:absolute;inset:30px;border:4px solid #ffd27a;border-radius:50%;background:rgba(255,210,122,.15)"></div></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    if (!ctx.input.touch) ctx.button("throw", "Throw", "Space");
    coach(hud, ctx.input.touch ? "Tap a red circle on the ice <b>when the ring closes</b> on the gold dot." : "Click a red circle (or aim with the arrows) and throw <b>when the ring closes</b> on the gold dot.");

    let t = 0, left = FISH, score = 0, combo = 0, bestCombo = 0, done = false, endT = 0, lastBeat = -1, bonus = 0, onBeat = 0, hits = 0;
    const thrown = () => FISH - left;
    const beatLen = () => 60 / (thrown() < TUTORIAL ? 84 : 108 + Math.min(24, (thrown() - TUTORIAL) * 2));
    let beatT = 0, phase = 0; // phase 0..1 within the current beat
    const clampAim = () => { aim.x = THREE.MathUtils.clamp(aim.x, -12, 12); aim.z = THREE.MathUtils.clamp(aim.z, -26, 18); };
    const throwFish = () => {
      if (done || left <= 0) return;
      const off = Math.min(phase, 1 - phase); // 0 = exactly on the beat
      const timing = off < 0.1 ? "Perfect" : off < 0.2 ? "Good" : "Off-beat";
      left--; $(".ft-n").textContent = String(left);
      const dist = Math.hypot(aim.x, aim.z - 29);
      const spread = (timing === "Perfect" ? 0.25 : timing === "Good" ? 1.1 : 3.2) * (0.6 + dist / 40);
      const land = new THREE.Vector3(aim.x + (ctx.rand() - 0.5) * 2 * spread, 0.1, aim.z + (ctx.rand() - 0.5) * 2 * spread);
      // ballistic arc from the stands to the landing point (1.6 s flight)
      const T = 1.6, p0 = new THREE.Vector3(0, 4.5, 29.5);
      const v = new THREE.Vector3((land.x - p0.x) / T, (land.y - p0.y + 4.9 * T * T) / T, (land.z - p0.z) / T);
      const m = new THREE.Mesh(fishGeo, fishMat); m.position.copy(p0);
      scene.add(m); fishes.push({ m, v, landed: false, scored: false });
      if (timing === "Off-beat") { combo = 0; } else { combo++; onBeat++; bestCombo = Math.max(bestCombo, combo); }
      $(".ft-c").textContent = combo > 1 ? `${timing} · combo ×${combo}` : timing;
      pop(hud, timing, timing === "Perfect" ? "gold" : timing === "Good" ? "good" : "bad", 50, 72);
      ctx.sfx(timing === "Off-beat" ? "bad" : "whistle");
      if (thrown() === TUTORIAL) coach(hud, "Tutorial over: the chant speeds up. Go for the far circles (150) and the glowing one (×2).", 3500);
    };
    const pickIce = (nx: number, ny: number) => {
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(nx, ny), camera);
      const hit = new THREE.Vector3(); if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) { aim.x = hit.x; aim.z = hit.z; clampAim(); return true; }
      return false;
    };
    const unsub = ctx.input.onPress((c) => {
      if (c === "Tap") { if (pickIce(ctx.input.pointer.x, ctx.input.pointer.y)) throwFish(); }
      else if (c === "Space" || c === "Btn:throw" || c === "Enter") throwFish();
    });
    // frame the rink: pull back on tall screens so the far circles stay in view
    const placeCam = () => { const d = camera.aspect < 0.8 ? 1.25 : 1; camera.position.set(0, 6.5 * d + 0.5, 30 + 4 * d); camera.lookAt(0, 0, -3); };
    return {
      scene, camera,
      entry: { settle: placeCam },
      update(dt) {
        t += dt;
        placeCam();
        const sp = 14 * dt;
        if (ctx.input.keys.has("ArrowLeft") || ctx.input.keys.has("KeyA")) aim.x -= sp;
        if (ctx.input.keys.has("ArrowRight") || ctx.input.keys.has("KeyD")) aim.x += sp;
        if (ctx.input.keys.has("ArrowUp") || ctx.input.keys.has("KeyW")) aim.z -= sp;
        if (ctx.input.keys.has("ArrowDown") || ctx.input.keys.has("KeyS")) aim.z += sp;
        clampAim();
        reticle.position.x = aim.x; reticle.position.z = aim.z; reticle.rotation.y += dt;
        const inTarget = targets.findIndex((tg) => Math.hypot(aim.x - tg.x, aim.z - tg.z) < tg.r);
        retMat.color.set(inTarget >= 0 ? "#b31b1b" : "#1e1f1b");
        // beat clock
        beatT += dt; const bl = beatLen();
        if (beatT >= bl) {
          beatT -= bl; lastBeat++;
          ctx.sfx(lastBeat % 4 === 0 ? "crowd" : "tick");
          if (lastBeat % 8 === 0 && thrown() >= TUTORIAL) bonus = (bonus + 1 + Math.floor(ctx.rand() * 4)) % targets.length;
        }
        phase = beatT / bl;
        $(".ft-ring").style.transform = `scale(${1 + (1 - phase) * 1.4})`;
        $(".ft-ring").style.borderColor = Math.min(phase, 1 - phase) < 0.1 ? "#ffd27a" : "#f3efe7";
        rings.forEach((r, i) => { (r.fill.material as THREE.MeshBasicMaterial).opacity = i === bonus && thrown() >= TUTORIAL ? 0.28 + 0.12 * Math.sin(t * 6) : 0; });
        const jump = phase < 0.15 ? 0.12 : 0;
        for (let i = 0; i < crowd.count; i += 3) { M.makeTranslation(crowdBase[i].x, crowdBase[i].y + jump * ((i * 7) % 3 === 0 ? 1 : 0.4), crowdBase[i].z); crowd.setMatrixAt(i, M); }
        crowd.instanceMatrix.needsUpdate = true;
        for (const f of fishes) {
          if (f.landed) { f.v.multiplyScalar(Math.max(0, 1 - dt * 2.5)); f.m.position.addScaledVector(f.v, dt); f.m.rotation.y += f.v.length() * dt * 0.6; continue; }
          f.v.y -= 9.8 * dt; f.m.position.addScaledVector(f.v, dt); f.m.rotation.x += dt * 8;
          if (f.m.position.y <= 0.1) {
            f.landed = true; f.m.position.y = 0.1; f.m.rotation.x = 0; f.v.y = 0; f.v.multiplyScalar(0.12); // short slide on the ice
            const hi = targets.findIndex((tg) => Math.hypot(f.m.position.x - tg.x, f.m.position.z - tg.z) < tg.r);
            if (hi >= 0) {
              const dbl = hi === bonus && thrown() > TUTORIAL ? 2 : 1;
              const pts = Math.round(targets[hi].pts * dbl * (1 + Math.min(combo, 6) * 0.1)); score += pts; hits++;
              pop(hud, `+${pts}${dbl > 1 ? " ×2!" : ""}`, dbl > 1 ? "gold" : "good", 50, 34, dbl > 1); ctx.sfx("cheer"); flash(hud, dbl > 1 ? "gold" : "good");
            } else { pop(hud, "Missed", "bad", 50, 34); }
            $(".ft-s").textContent = String(Math.min(2000, score));
          }
        }
        qa({ phase, beatLen: bl, aimX: aim.x, aimZ: aim.z, targets: targets.map((tg, i) => { const v = new THREE.Vector3(tg.x, 0, tg.z).project(camera); return { sx: v.x * 0.5 + 0.5, sy: 0.5 - v.y * 0.5, pts: tg.pts * (i === bonus && thrown() >= TUTORIAL ? 2 : 1) }; }), left, score });
        if (left <= 0 && !done && fishes.every((f) => f.landed)) {
          endT += dt;
          if (endT > 1.2 && t > 26) {
            done = true; coach(hud, "");
            const final = Math.min(2000, score);
            ctx.finish({ score: final, passed: final >= 600, display: `${hits} of ${FISH} fish in the circles`, stats: [["In the circles", `${hits} of ${FISH}`], ["On the beat", `${onBeat} of ${FISH}`], ["Best combo", `×${bestCombo}`]] });
          }
        }
      },
      dispose() { unsub(); hud.innerHTML = ""; fishGeo.dispose(); },
    };
  },
};
export default fishToss;
