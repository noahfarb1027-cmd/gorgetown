// Stub activity harness (until the framework runner's /dev/activity.html exists). Also used by game-lynah_shootout.ts.
// URL: ?seed=123  ?auto=1 (scripted bot plays)  ?touch=1 (pretend touch device)  ?menu=0 (no menu data)  ?night=1
import * as THREE from "three";
import type { Activity, ActivityContext, ActivityResult } from "../activities/types";
import stirFry, { __bot as stirBot } from "../activities/games/stir_fry";

export type Bot = (dt: number, act: { press(code: string): void }) => void;

function mulberry32(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export async function harness(activity: Activity, bot?: Bot) {
  const qs = new URLSearchParams(location.search);
  document.body.style.cssText = "margin:0;overflow:hidden;background:#111;touch-action:none;";
  const canvas = document.createElement("canvas"); canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;display:block;"; document.body.appendChild(canvas);
  const hud = document.createElement("div"); hud.style.cssText = "position:fixed;inset:0;overflow:hidden;"; document.body.appendChild(hud);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.shadowMap.enabled = true;

  const keys = new Set<string>(), subs = new Set<(c: string) => void>();
  const fire = (c: string) => { for (const s of [...subs]) s(c); };
  const pointer = { x: 0, y: 0, down: false }, stick = { x: 0, y: 0 };
  const upd = () => { stick.x = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0); stick.y = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0); };
  addEventListener("keydown", (e) => { if (!e.repeat) fire(e.code); keys.add(e.code); upd(); if (e.code === "Space" || e.code === "Tab") e.preventDefault(); });
  addEventListener("keyup", (e) => { keys.delete(e.code); upd(); });
  addEventListener("pointermove", (e) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = -(e.clientY / innerHeight) * 2 + 1; });
  addEventListener("pointerdown", (e) => { pointer.down = true; pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = -(e.clientY / innerHeight) * 2 + 1; if (e.target === canvas) fire("Tap"); });
  addEventListener("pointerup", () => { pointer.down = false; });

  const btnBar = document.createElement("div"); btnBar.style.cssText = "position:fixed;right:12px;bottom:12px;display:flex;gap:8px;z-index:50;";
  let done = false;
  const sfxLog: string[] = [];
  const ctx: ActivityContext = {
    renderer, hud,
    input: { keys, onPress(cb) { subs.add(cb); return () => subs.delete(cb); }, pointer, stick, touch: qs.get("touch") === "1" || matchMedia("(pointer: coarse)").matches },
    button(id, label, keyHint) { const b = document.createElement("button"); b.textContent = keyHint ? `${label} (${keyHint})` : label; b.onpointerdown = (e) => { e.stopPropagation(); fire("Btn:" + id); }; btnBar.appendChild(b); if (!btnBar.parentElement) document.body.appendChild(btnBar); return b; },
    rand: mulberry32(+(qs.get("seed") ?? 12345)), seed: +(qs.get("seed") ?? 12345),
    look: { night: qs.get("night") === "1" ? 1 : 0, sunDir: new THREE.Vector3(0.3, 0.8, 0.2).normalize(), snow: 0, wet: 0, season: 4, time: 0 },
    quality: qs.get("low") === "1" ? "low" : "high",
    data: { menu: qs.get("menu") === "0" ? undefined : ["Teriyaki Chicken Stir Fry", "Vegetable Lo Mein", "Steamed Jasmine Rice", "Szechuan Green Beans", "Garlic Bok Choy", "Cheese Pizza", "Beef & Broccoli", "Roasted Carrots"], tempC: -2 },
    sfx(kind) { sfxLog.push(kind); },
    finish(r: ActivityResult) {
      if (done) { console.error("finish called twice"); return; } done = true; console.log("FINISH", JSON.stringify(r), "after", ((performance.now() - t0) / 1000).toFixed(1), "s");
      const o = document.createElement("pre"); o.id = "result"; o.style.cssText = "position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);background:#f4efe3;color:#1d1f21;padding:18px 22px;font:15px monospace;z-index:99;border-radius:8px;";
      o.textContent = JSON.stringify(r, null, 1); document.body.appendChild(o);
    },
  };
  const t0 = performance.now();
  const run = await activity.start(ctx);
  const fps = document.createElement("div"); fps.style.cssText = "position:fixed;left:4px;bottom:2px;color:#0f0;font:10px monospace;z-index:99;pointer-events:none;"; if (qs.get("fps") === "1") document.body.appendChild(fps);
  const ff = +(qs.get("ff") ?? 0); // fast-forward N seconds of game time before the first frame (for screenshots)
  for (let t = 0; t < ff && !done; t += 1 / 60) { if (qs.get("auto") === "1" && bot) bot(1 / 60, { press: fire }); run.update(1 / 60); }
  let last = performance.now(), fr = 0, acc = 0;
  const auto = qs.get("auto") === "1";
  const speed = Math.max(1, Math.round(+(qs.get("speed") ?? 1)));
  const loop = () => {
    const now = performance.now(); let dt = Math.min(0.05, (now - last) / 1000); last = now;
    fr++; acc += dt; if (acc > 1) { fps.textContent = `${(fr / acc).toFixed(0)} fps · ${renderer.info.render.calls} calls · ${(renderer.info.render.triangles / 1000).toFixed(0)}k tris`; fr = 0; acc = 0; }
    if (innerWidth !== canvas.clientWidth || renderer.domElement.width !== Math.round(innerWidth * renderer.getPixelRatio())) renderer.setSize(innerWidth, innerHeight, false);
    run.camera.aspect = innerWidth / innerHeight; run.camera.updateProjectionMatrix();
    for (let k = 0; k < speed && !done; k++) { if (auto && bot) bot(dt, { press: fire }); run.update(dt); }
    renderer.render(run.scene, run.camera);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  (window as unknown as { __run: unknown }).__run = run;
  // debug: advance game time with the bot from the console / screenshot --eval, e.g. __until(() => cond, 60)
  (window as unknown as { __until: unknown }).__until = (cond: () => boolean, maxS = 60) => { for (let t = 0; t < maxS && !done; t += 1 / 60) { if (bot) bot(1 / 60, { press: fire }); run.update(1 / 60); if (cond()) return t; } return -1; };
}

if (location.pathname.includes("game-stir_fry")) harness(stirFry, stirBot);
