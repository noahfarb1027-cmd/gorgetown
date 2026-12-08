/**
 * Trivial demo activity for the dev harness (/dev/activity.html?key=demo). Not a real game and not registered
 * in the live world: catch falling bagels on a tray for 20 seconds. Exercises stick, pointer, buttons, sfx, finish.
 */
import * as THREE from "three";
import type { Activity, ActivityRun } from "./types";

const DURATION = 20;

const demo: Activity = {
  key: "demo",
  title: "The Bagel Drop",
  kicker: "HARNESS · DEMO ACTIVITY",
  headline: "Catch Every Bagel Before It Hits the Floor",
  dek: "A twenty-second warm-up that exercises the whole activity framework: input, sound, scoring and the results card.",
  controls: [
    { key: "← → / A D", does: "Slide the tray" },
    { key: "Drag / mouse", does: "Tray follows your finger" },
    { key: "Space / Dash", does: "Quick dash in the direction you're moving" },
  ],
  venue: {},
  units: "points",
  higherIsBetter: true,
  minDurationMs: 15000,
  maxScore: 1000,
  start(ctx): ActivityRun {
    const auto = new URLSearchParams(location.search).get("auto") === "1";
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(ctx.look.night > 0.5 ? 0x1b2033 : 0xe9e1d0);
    const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 100);
    camera.position.set(0, 4.2, 13); camera.lookAt(0, 3.4, 0);
    scene.add(new THREE.HemisphereLight(0xfff6e8, 0x8a7b66, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(3, 8, 6); scene.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 20), new THREE.MeshStandardMaterial({ color: 0xc9b48f, roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(40, 16), new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 1 }));
    wall.position.set(0, 8, -6); scene.add(wall);
    const tray = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 1.2), new THREE.MeshStandardMaterial({ color: 0x2b2c27, roughness: 0.5 }));
    tray.position.y = 0.6; scene.add(tray);
    const bagelGeo = new THREE.TorusGeometry(0.34, 0.16, 10, 20), bagelMat = new THREE.MeshStandardMaterial({ color: 0xc98a3f, roughness: 0.75 });
    const bagels: { m: THREE.Mesh; v: number; spin: number }[] = [];

    ctx.hud.innerHTML = `<div style="position:absolute;top:calc(16px + env(safe-area-inset-top,0px));left:16px;display:flex;gap:8px;font:600 calc(13px * var(--ts, 1)) 'DM Sans',sans-serif;letter-spacing:.06em">
      <span data-t style="background:rgba(30,31,27,.88);color:#fff;padding:8px 12px;border-radius:3px">0:20</span>
      <span style="background:#f3efe7;color:#1e1f1b;padding:8px 12px;border-radius:3px"><b data-s style="font:400 calc(20px * var(--ts, 1)) 'Instrument Serif',serif">0</b> pts</span></div>`;
    const tEl = ctx.hud.querySelector<HTMLElement>("[data-t]")!, sEl = ctx.hud.querySelector<HTMLElement>("[data-s]")!;
    ctx.button("dash", "Dash", "Space");

    let t = 0, score = 0, caught = 0, missed = 0, spawnT = 0, dashT = 0, dir = 1, over = false, vx = 0;
    const off = ctx.input.onPress((c) => { if (c === "Space" || c === "Btn:dash") { dashT = 0.18; ctx.sfx("tick"); } });

    return {
      scene, camera,
      update(dt) {
        camera.position.z = 13 / Math.min(1, camera.aspect * 1.25); camera.position.y = 4.2 + (camera.position.z - 13) * 0.08;
        if (over) return;
        t += dt;
        const left = Math.max(0, DURATION - t);
        tEl.textContent = `0:${String(Math.ceil(left)).padStart(2, "0")}`;
        // move
        let target = ctx.input.stick.x;
        if (auto) {
          const next = bagels.reduce<THREE.Mesh | null>((b, x) => (!b || x.m.position.y < b.position.y ? x.m : b), null);
          target = next ? Math.max(-1, Math.min(1, (next.position.x - tray.position.x) * 1.5)) : 0;
        } else if (ctx.input.pointer.down && !ctx.input.touch) target = Math.max(-1, Math.min(1, (ctx.input.pointer.x * 6 - tray.position.x) * 1.2));
        if (Math.abs(target) > 0.1) dir = Math.sign(target);
        vx = THREE.MathUtils.damp(vx, target * 9 + (dashT > 0 ? dir * 22 : 0), 14, dt);
        dashT -= dt;
        tray.position.x = THREE.MathUtils.clamp(tray.position.x + vx * dt, -5.5, 5.5);
        tray.rotation.z = -vx * 0.012;
        // spawn
        if ((spawnT -= dt) <= 0 && left > 1.2) {
          spawnT = 0.55 + ctx.rand() * 0.5 - t * 0.012;
          const m = new THREE.Mesh(bagelGeo, bagelMat);
          m.position.set((ctx.rand() * 2 - 1) * 5, 9, 0); scene.add(m);
          bagels.push({ m, v: 2.5 + ctx.rand() * 1.5 + t * 0.08, spin: (ctx.rand() - 0.5) * 6 });
        }
        for (let i = bagels.length - 1; i >= 0; i--) {
          const b = bagels[i];
          b.v += 6 * dt; b.m.position.y -= b.v * dt; b.m.rotation.x += b.spin * dt; b.m.rotation.y += dt;
          if (b.m.position.y < 0.95 && b.m.position.y > 0.4 && Math.abs(b.m.position.x - tray.position.x) < 1.35) {
            scene.remove(b.m); bagels.splice(i, 1); caught++; score += 40; ctx.sfx("good"); sEl.textContent = String(score);
          } else if (b.m.position.y < 0.2) { scene.remove(b.m); bagels.splice(i, 1); missed++; ctx.sfx("bad"); }
        }
        if (t >= DURATION) {
          over = true;
          const final = Math.min(1000, score);
          ctx.sfx("whistle");
          ctx.finish({ score: final, passed: caught >= 10, display: `${caught} bagels caught`, stats: [["Caught", String(caught)], ["Dropped", String(missed)], ["Accuracy", `${Math.round((100 * caught) / Math.max(1, caught + missed))}%`]] });
        }
      },
      dispose() { off(); bagelGeo.dispose(); bagelMat.dispose(); scene.traverse((o) => { if (o instanceof THREE.Mesh && o.geometry !== bagelGeo) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); },
    };
  },
};
export default demo;
