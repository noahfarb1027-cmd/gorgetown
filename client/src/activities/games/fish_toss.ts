import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";

/**
 * FISH TOSS — Lynah's student section tradition before the Harvard game: toss (cartoon, rubbery) fish onto the
 * ice. Rhythm + aim: the section chants a beat; throw ON the beat (timing ring) and land in the target zones on the
 * ice for points. Ice-safe, harmless, silly. Score ≤ 2000 (server: fish_toss).
 */
const fishToss: Activity = {
  key: "fish_toss",
  title: "Fish Toss",
  kicker: "LYNAH RINK · STUDENT SECTION TRADITION",
  headline: "The Harvard Game. You Brought a Fish.",
  dek: "Lynah's student section has a famous pre-game tradition against Harvard. Throw on the chant's beat and land your (rubber) fish in the circles.",
  controls: [{ key: "Space / tap", does: "Throw on the beat" }, { key: "← → / drag", does: "Aim" }],
  venue: { hotspot: "fishtoss", fac: "2613", marker: { x: 488, z: 148, label: "Fish Toss" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 25000,
  maxScore: 2000,
  unavailable: () => null,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#1d1f24");
    scene.add(new THREE.HemisphereLight("#f4f7ff", "#30343c", 1.4));
    const top = new THREE.DirectionalLight("#fff", 1.4); top.position.set(0, 30, 10); scene.add(top);
    const ice = new THREE.Mesh(new THREE.PlaneGeometry(26, 60), new THREE.MeshStandardMaterial({ color: "#eef4f8", roughness: 0.15, metalness: 0.05 }));
    ice.rotation.x = -Math.PI / 2; scene.add(ice);
    const lineMat = (c: string) => new THREE.MeshBasicMaterial({ color: c });
    const red = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.3), lineMat("#c23b3b")); red.rotation.x = -Math.PI / 2; red.position.y = 0.01; scene.add(red);
    for (const z of [-9, 9]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(26, 0.3), lineMat("#2f5fa8")); b.rotation.x = -Math.PI / 2; b.position.set(0, 0.01, z); scene.add(b); }
    // target circles (face-off circles) with point values
    const targets = [{ x: 0, z: 0, r: 2.2, pts: 150 }, { x: -6.7, z: -12, r: 2.6, pts: 100 }, { x: 6.7, z: -12, r: 2.6, pts: 100 }, { x: -6.7, z: 12, r: 2.6, pts: 60 }, { x: 6.7, z: 12, r: 2.6, pts: 60 }];
    for (const t of targets) { const ring = new THREE.Mesh(new THREE.RingGeometry(t.r - 0.08, t.r, 48), lineMat("#c23b3b")); ring.rotation.x = -Math.PI / 2; ring.position.set(t.x, 0.012, t.z); scene.add(ring); }
    // boards + glass, stands rising behind (the student section, stylized crowd cards)
    const boards = new THREE.Mesh(new THREE.BoxGeometry(26.6, 1.1, 0.2), new THREE.MeshStandardMaterial({ color: "#f5f5f2" })); boards.position.set(0, 0.55, 30); scene.add(boards);
    const crowd = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.8, 0.3), new THREE.MeshStandardMaterial({ color: "#fff" }), 600);
    const M = new THREE.Matrix4(), col = new THREE.Color(), cols = ["#b31b1b", "#b31b1b", "#f2f2f2", "#2b2f3a", "#b31b1b"];
    let n = 0; for (let r = 0; r < 12; r++) for (let c = -25; c < 25; c++) { M.makeTranslation(c * 0.55, 1.4 + r * 0.55, 31 + r * 0.7); crowd.setMatrixAt(n, M); crowd.setColorAt(n, col.set(cols[(r * 3 + c * 7 + 99) % cols.length])); n++; }
    crowd.count = n; scene.add(crowd);
    const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 200);
    camera.position.set(0, 6.5, 33); camera.lookAt(0, 0, 4);
    const fishGeo = (() => { const g = new THREE.SphereGeometry(0.25, 12, 8); g.scale(1, 0.45, 2.2); return g; })();
    const fishMat = new THREE.MeshStandardMaterial({ color: "#7d9aa8", roughness: 0.45, metalness: 0.2 });
    const fishes: { m: THREE.Mesh; v: THREE.Vector3; landed: boolean }[] = [];
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">SCORE</div><div class="ft-s" style="font-family:var(--serif,Georgia);font-size:28px">0</div><div class="ft-c" style="font:500 12px var(--sans)"></div></div>
      <div style="position:absolute;top:16px;right:16px;background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">FISH LEFT</div><div class="ft-n" style="font-family:var(--serif,Georgia);font-size:28px">16</div></div>
      <div style="position:absolute;left:50%;bottom:110px;transform:translateX(-50%);width:120px;height:120px"><div class="ft-ring" style="position:absolute;inset:0;border:4px solid #f3efe7;border-radius:50%"></div><div style="position:absolute;inset:38px;border:3px solid #ffd27a;border-radius:50%"></div></div>
      <div class="ft-msg" style="position:absolute;top:28%;width:100%;text-align:center;font-family:var(--serif,Georgia);font-size:40px;color:#fff;text-shadow:0 3px 18px rgba(0,0,0,.5)"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    ctx.button("throw", "Throw", "Space");
    const BPM = 108, beat = 60 / BPM;
    let t = 0, aim = 0, left = 16, score = 0, combo = 0, done = false, endT = 0, lastBeat = -1;
    const throwFish = () => {
      if (done || left <= 0) return;
      const phase = (t % beat) / beat, off = Math.min(phase, 1 - phase); // 0 = on the beat
      const timing = off < 0.08 ? "Perfect" : off < 0.16 ? "Good" : "Late";
      left--; $(".ft-n").textContent = String(left);
      const m = new THREE.Mesh(fishGeo, fishMat); m.position.set(aim * 0.6, 4.5, 29);
      const power = timing === "Perfect" ? 1 : timing === "Good" ? 0.92 : 0.8 + ctx.rand() * 0.25;
      const v = new THREE.Vector3(aim * 3.2 + (ctx.rand() - 0.5) * (timing === "Late" ? 3 : 0.8), 7.5, -14 * power);
      scene.add(m); fishes.push({ m, v, landed: false });
      combo = timing === "Late" ? 0 : combo + 1; $(".ft-c").textContent = combo > 1 ? `${timing} · ×${combo}` : timing;
      ctx.sfx(timing === "Late" ? "bad" : "good");
    };
    const unsub = ctx.input.onPress((c) => { if (c === "Space" || c === "Btn:throw" || c === "Tap") throwFish(); if (c === "ArrowLeft") aim = Math.max(-1, aim - 0.25); if (c === "ArrowRight") aim = Math.min(1, aim + 0.25); });
    return {
      scene, camera,
      update(dt) {
        t += dt;
        if (ctx.input.keys.has("ArrowLeft") || ctx.input.keys.has("KeyA")) aim = Math.max(-1, aim - dt * 1.2);
        if (ctx.input.keys.has("ArrowRight") || ctx.input.keys.has("KeyD")) aim = Math.min(1, aim + dt * 1.2);
        if (ctx.input.pointer.down) aim = Math.max(-1, Math.min(1, ctx.input.pointer.x * 1.3));
        const b = Math.floor(t / beat), ph = (t % beat) / beat;
        if (b !== lastBeat) { lastBeat = b; ctx.sfx(b % 4 === 0 ? "crowd" : "tick"); }
        $(".ft-ring").style.transform = `scale(${1 + (1 - ph) * 0.9})`;
        for (let i = 0; i < crowd.count; i += 7) { crowd.getMatrixAt(i, M); const p = new THREE.Vector3().setFromMatrixPosition(M); p.y += Math.sin(t * 9 + i) * 0.004 + (ph < 0.15 ? 0.01 : -0.005); M.setPosition(p); crowd.setMatrixAt(i, M); }
        crowd.instanceMatrix.needsUpdate = true;
        for (const f of fishes) {
          if (f.landed) { f.v.multiplyScalar(1 - dt * 0.8); f.m.position.addScaledVector(f.v, dt); f.m.rotation.y += f.v.length() * dt * 0.3; continue; }
          f.v.y -= 9.8 * dt; f.m.position.addScaledVector(f.v, dt); f.m.rotation.x += dt * 8;
          if (f.m.position.y <= 0.1) {
            f.landed = true; f.m.position.y = 0.1; f.m.rotation.x = 0; f.v.y = 0; f.v.multiplyScalar(0.35); // slide on the ice
            const hit = targets.find((tg) => Math.hypot(f.m.position.x - tg.x, f.m.position.z - tg.z) < tg.r);
            if (hit) { const pts = Math.round(hit.pts * (1 + Math.min(combo, 6) * 0.1)); score += pts; $(".ft-msg").textContent = `+${pts}`; setTimeout(() => ($(".ft-msg").textContent = ""), 600); ctx.sfx("cheer"); }
            $(".ft-s").textContent = String(Math.min(2000, score));
          }
        }
        if (left <= 0 && !done) { endT += dt; if (endT > 2.5 && t > 26) { done = true; ctx.finish({ score: Math.min(2000, score), passed: score >= 600, display: `${Math.min(2000, score)} points`, stats: [["Fish thrown", "16"], ["Best combo", String(combo)]] }); } }
      },
      dispose() { unsub(); hud.innerHTML = ""; },
    };
  },
};
export default fishToss;
