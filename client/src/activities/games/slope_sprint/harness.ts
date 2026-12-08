/**
 * Stub harness for the outdoor games (until the framework runner exists).
 *   /dev/game-<key>.html            your own stand-in stage built from the real campus data
 *   ?world=1                         the real campus World as ctx.world (slow in software GL; &hour=14 &wx=snow &date=…)
 *   ?auto=1                          a scripted bot plays (run.__bot)
 *   ?ff=12                           fast-forward 12 s of simulated play before rendering (for screenshots)
 *   ?season=0&snow=0.6 ?touch=1 ?seed=7 ?force=1
 */
import * as THREE from "three";
import type { Activity, ActivityContext, ActivityInput, ActivityResult, ActivityRun } from "../../types";
import type { WorldLook } from "../../../world/types";
import { makeRenderer, Pipeline, pickQuality } from "../../../post";

type BotRun = ActivityRun & { __bot?: (input: ActivityInput, dt: number) => void };

function mulberry32(a: number) {
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export async function runHarness(act: Activity) {
  const p = new URLSearchParams(location.search);
  const num = (k: string, d: number) => (p.has(k) ? Number(p.get(k)) : d);
  document.body.style.cssText = "margin:0;height:100vh;overflow:hidden;background:#111";
  document.title = act.title;
  const canvas = document.createElement("canvas"); canvas.style.cssText = "display:block;width:100vw;height:100vh;touch-action:none";
  document.body.appendChild(canvas);
  const hud = document.createElement("div"); hud.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2";
  document.body.appendChild(hud);
  const bar = document.createElement("div");
  bar.style.cssText = "position:fixed;left:0;right:0;bottom:calc(64px + env(safe-area-inset-bottom,0px));display:flex;justify-content:center;gap:12px;z-index:3;pointer-events:none";
  document.body.appendChild(bar);
  const info = document.createElement("div");
  info.style.cssText = "position:fixed;left:6px;bottom:4px;font:calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1)) monospace;color:#fff;background:#0007;padding:2px 5px;border-radius:3px;z-index:4";
  document.body.appendChild(info);

  const quality = pickQuality();
  const renderer = makeRenderer(canvas, quality);
  let world: any = null;
  let look: WorldLook = { night: 0, sunDir: new THREE.Vector3(-0.4, 0.7, 0.5).normalize(), snow: num("snow", 0), wet: 0, season: num("season", 4) as WorldLook["season"], time: 0 };
  if (p.get("world") === "1") {
    const { World } = await import("../../../world/world");
    world = new World(new THREE.Scene(), renderer, quality);
    await world.load("/campus", (pct: number, l: string) => (info.textContent = `${Math.round(pct * 100)}% ${l}`));
    look = world.look;
  }
  const why = act.unavailable?.(look, new Date());
  if (why) { info.textContent = "UNAVAILABLE: " + why; return; }

  const presses = new Set<(c: string) => void>();
  const fire = (c: string) => presses.forEach((cb) => cb(c));
  const input: ActivityInput = {
    keys: new Set(), onPress(cb) { presses.add(cb); return () => presses.delete(cb); },
    pointer: { x: 0, y: 0, down: false }, stick: { x: 0, y: 0 },
    touch: p.get("touch") === "1" || matchMedia("(pointer: coarse)").matches,
  };
  const syncStick = () => {
    const k = input.keys;
    input.stick.x = (k.has("KeyD") || k.has("ArrowRight") ? 1 : 0) - (k.has("KeyA") || k.has("ArrowLeft") ? 1 : 0);
    input.stick.y = (k.has("KeyW") || k.has("ArrowUp") ? 1 : 0) - (k.has("KeyS") || k.has("ArrowDown") ? 1 : 0);
  };
  addEventListener("keydown", (e) => { if (e.repeat) return; input.keys.add(e.code); syncStick(); fire(e.code); if (e.code === "Space") e.preventDefault(); });
  addEventListener("keyup", (e) => { input.keys.delete(e.code); syncStick(); });
  canvas.addEventListener("pointermove", (e) => { input.pointer.x = (e.clientX / innerWidth) * 2 - 1; input.pointer.y = -(e.clientY / innerHeight) * 2 + 1; });
  canvas.addEventListener("pointerdown", (e) => { input.pointer.down = true; input.pointer.x = (e.clientX / innerWidth) * 2 - 1; input.pointer.y = -(e.clientY / innerHeight) * 2 + 1; fire("Tap"); });
  addEventListener("pointerup", () => (input.pointer.down = false));

  const seed = num("seed", (Math.random() * 1e9) | 0);
  let finished: ActivityResult | null = null;
  const t0 = performance.now();
  const ctx: ActivityContext = {
    renderer, hud, input, seed, rand: mulberry32(seed), look, quality,
    data: { tempC: -2, snowing: look.snow > 0.2 },
    world: world ? { scene: world.scene, terrainHeight: (x, z) => world.terrain.heightAt(x, z), floorAt: (x, z, y) => world.floorAt(x, z, y) } : undefined,
    button(id, label, keyHint) {
      const b = document.createElement("button");
      b.innerHTML = `${label}${keyHint && !input.touch ? `<small style="display:block;font:500 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) system-ui;opacity:.7;margin-top:2px">${keyHint}</small>` : ""}`;
      b.style.cssText = "pointer-events:auto;min-width:84px;height:64px;padding:0 16px;border:0;border-radius:16px;background:rgba(30,31,27,.82);color:#fff;font:600 calc(15px * var(--ts, 1)) system-ui;touch-action:none;user-select:none";
      b.addEventListener("pointerdown", () => fire("Btn:" + id));
      bar.appendChild(b);
      return b;
    },
    sfx(kind) { console.debug("sfx", kind); },
    finish(r) {
      if (finished) { console.error("finish called twice"); return; }
      finished = r;
      console.log("FINISH", JSON.stringify(r), "after", ((performance.now() - t0) / 1000).toFixed(1), "s");
      const o = document.createElement("div");
      o.id = "result";
      o.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);background:#f3efe7;color:#1e1f1b;padding:18px 26px;border-radius:14px;font:calc(15px * var(--ts, 1)) system-ui;z-index:9;min-width:240px;box-shadow:0 10px 40px #0006";
      o.innerHTML = `<div style="font:600 calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1)) system-ui;letter-spacing:.14em;text-transform:uppercase;color:#6c675c">${act.title} · ${r.passed ? "passed" : "not passed"}</div>
        <div style="font:400 calc(44px * var(--ts, 1)) 'Instrument Serif',Georgia,serif;margin:6px 0">${r.score} <span style="font-size:calc(18px * var(--ts, 1))">${act.units}</span></div><div>${r.display}</div>
        ${(r.stats ?? []).map(([k, v]) => `<div style="display:flex;justify-content:space-between;gap:20px;margin-top:4px"><span style="color:#6c675c">${k}</span><b>${v}</b></div>`).join("")}`;
      document.body.appendChild(o);
    },
  };

  const run = (await act.start(ctx)) as BotRun;
  const auto = p.get("auto") === "1";
  const pipe = new Pipeline(renderer, quality, run.scene, run.camera);
  const onResize = () => { pipe.setSize(innerWidth, innerHeight); run.camera.aspect = innerWidth / innerHeight; run.camera.updateProjectionMatrix(); };
  addEventListener("resize", onResize); onResize();
  const focus = new THREE.Vector3();
  const step = (dt: number) => {
    if (auto && run.__bot && !finished) run.__bot(input, dt);
    if (!finished || p.get("keep") === "1") run.update(dt);
    else run.update(dt); // keep animating after finish (the framework would switch to its results card)
  };
  // fast-forward (no rendering)
  const ff = num("ff", 0);
  for (let t = 0; t < ff && !finished; t += 1 / 30) step(1 / 30);

  let last = performance.now(), frames = 0, acc = 0;
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!p.has("sim")) step(p.has("fixed") ? 1 / 30 : dt);
    if (world) {
      focus.copy(run.camera.position);
      world.update(dt, focus, run.camera);
      pipe.setNight(world.look.night);
    }
    pipe.render(run.scene, run.camera, dt);
    frames++; acc += dt;
    if (frames === 2) { (window as any).__ready = true; const r = document.createElement("div"); r.id = "ready"; r.style.cssText = "position:fixed;right:0;top:0;width:1px;height:1px"; document.body.appendChild(r); }
    if (frames % 20 === 0) {
      const r = renderer.info.render;
      info.textContent = `${act.key} seed ${seed} · ${(frames / acc).toFixed(0)} fps · tris ${(r.triangles / 1000).toFixed(0)}k · calls ${r.calls}${world ? " · world" : ""}`;
    }
    requestAnimationFrame(loop);
  };
  loop();
  (window as any).__run = run; (window as any).__ctx = ctx;
  (window as any).__dispose = () => { run.dispose(); hud.innerHTML = ""; };
}
