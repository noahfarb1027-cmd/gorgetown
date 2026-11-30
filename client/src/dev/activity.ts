// Standalone activity harness: runs any registered activity through the real runner (intro → game → results → share)
// against a fake world look/data. See client/dev/activity.html for URL params.
import * as THREE from "three";
import "../styles.css";
import { makeRenderer, Pipeline, pickQuality } from "../post";
import { createRunner } from "../activities/runner";
import { activityKeys, loadActivity, registerActivity } from "../activities/registry";
import type { WorldLook } from "../world/types";
import { mulberry32 } from "../activities/runner";

registerActivity("demo", () => import("../activities/demo"));

const qs = new URLSearchParams(location.search);
const key = qs.get("key");
const auto = qs.get("auto") === "1";
const quality = pickQuality();
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = makeRenderer(canvas, quality);

// ── fake "world": a quiet campus-ish backdrop (also offered as ctx.world for outdoor activities) ──
const night = qs.get("night") === "1" ? 1 : 0, snow = qs.get("snow") === "1" ? 1 : 0;
const scene = new THREE.Scene();
scene.background = new THREE.Color(night ? 0x0c1222 : 0x9fc0dc);
scene.fog = new THREE.Fog(scene.background as THREE.Color, 120, 600);
scene.add(new THREE.HemisphereLight(night ? 0x34405e : 0xe8f0ff, night ? 0x10131a : 0x6d7a52, night ? 0.6 : 1.4));
const sun = new THREE.DirectionalLight(0xfff1dc, night ? 0.15 : 2.2); sun.position.set(80, 120, 40); scene.add(sun);
const hill = (x: number, z: number) => Math.sin(x * 0.012) * 6 + Math.cos(z * 0.017) * 4 + z * -0.06;
const ground = new THREE.PlaneGeometry(1200, 1200, 80, 80); ground.rotateX(-Math.PI / 2);
const gp = ground.attributes.position as THREE.BufferAttribute;
for (let i = 0; i < gp.count; i++) gp.setY(i, hill(gp.getX(i), gp.getZ(i)));
ground.computeVertexNormals();
scene.add(new THREE.Mesh(ground, new THREE.MeshStandardMaterial({ color: snow ? 0xf2f4f6 : 0x6f8a4e, roughness: 1 })));
const rnd = mulberry32(7), boxMat = new THREE.MeshStandardMaterial({ color: 0xa89277, roughness: 0.9 });
for (let i = 0; i < 26; i++) {
  const w = 18 + rnd() * 30, h = 10 + rnd() * 22, b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 14 + rnd() * 20), boxMat);
  const a = rnd() * Math.PI * 2, r = 90 + rnd() * 220; b.position.set(Math.cos(a) * r, hill(Math.cos(a) * r, Math.sin(a) * r) + h / 2 - 1, Math.sin(a) * r); b.rotation.y = rnd() * 3; scene.add(b);
}
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 3000);
const pipe = new Pipeline(renderer, quality, scene, camera);
addEventListener("resize", () => { pipe.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const look: WorldLook = { night, sunDir: sun.position.clone().normalize(), snow, wet: 0, season: snow ? 0 : 3, time: 0 };
const menu = qs.get("menu")?.split(",").map((s) => s.trim()).filter(Boolean) ?? ["General Tso's Tofu", "Lo Mein", "Teriyaki Chicken", "Jasmine Rice", "Stir-Fried Bok Choy", "Vegetable Spring Roll"];

const runner = createRunner({
  renderer, quality, look,
  data: { menu, windMs: +(qs.get("wind") ?? 4.5), windDir: +(qs.get("winddir") ?? 250), tempC: snow ? -3 : 9, snowing: !!snow },
  worldStage: { scene, terrainHeight: hill, floorAt: (x, z) => hill(x, z) },
  render: (s, c, dt) => pipe.render(s, c, dt),
  name: qs.get("name") ?? "Noah F",
  referral: "a1b2c3d",
  touch: qs.get("touch") === "1" ? true : undefined,
  auto: { skipIntro: auto, afterResults: (qs.get("then") as "share" | "again" | "back" | null) ?? undefined },
  onOutcome: (a, r, o) => console.log("[harness] outcome", a.key, r, o),
});
(window as unknown as { __harness: unknown }).__harness = { runner, look, pipe }; // pipe: QA (stage_shadow.cjs toggles AO)

let last = performance.now();
function loop() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  look.time += dt;
  if (runner.active) runner.frame(dt);
  else {
    const t = now / 1000 * 0.05;
    camera.position.set(Math.cos(t) * 60, 22, Math.sin(t) * 60); camera.lookAt(0, 8, 0);
    pipe.render(scene, camera, dt);
  }
  requestAnimationFrame(loop);
}
loop();

const panel = (html: string) => {
  const d = document.createElement("div");
  d.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(420px,calc(100% - 32px));background:var(--paper);color:var(--ink);border-top:3px solid var(--red);border-radius:4px;padding:18px 22px;box-shadow:0 30px 80px rgba(0,0,0,.4);font:15px var(--sans)";
  d.innerHTML = html;
  document.getElementById("ui")!.appendChild(d);
  return d;
};

async function main() {
  const keys = activityKeys();
  if (!key) {
    panel(`<p class="kicker" style="color:var(--red);margin:0">Dev harness</p><h1 style="font:400 40px/1 var(--serif);margin:6px 0 12px">Activities</h1>
      <ul style="margin:0;padding-left:18px;line-height:1.9">${keys.map((k) => `<li><a href="?key=${k}" style="color:var(--ink)">${k}</a> · <a href="?key=${k}&auto=1" style="color:var(--muted)">auto</a></li>`).join("")}</ul>`);
    return;
  }
  const a = await loadActivity(key);
  if (!a) { panel(`<h1 style="font:400 34px var(--serif);margin:0 0 8px">No activity “${key}”</h1><p>Registered: ${keys.join(", ") || "none"}.</p><p><a href="?">All activities</a></p>`); return; }
  for (;;) {
    const r = await runner.run(a);
    console.log("[harness] run resolved", r);
    const p = panel(`<p class="kicker" style="margin:0;color:var(--muted)">Harness · ${a.key}</p><h1 style="font:400 34px/1.05 var(--serif);margin:6px 0 10px">${r ? "Back on campus." : "Run cancelled."}</h1>
      <pre style="font:12px ui-monospace,monospace;white-space:pre-wrap;margin:0 0 14px;max-height:30vh;overflow:auto">${r ? JSON.stringify(r, null, 1) : "null"}</pre>
      <button type="button" style="height:46px;padding:0 18px;background:var(--ink);color:var(--paper);border:0;border-radius:3px;font:600 15px var(--sans)">Open ${a.title} again</button>`);
    await new Promise<void>((res) => p.querySelector("button")!.addEventListener("click", () => res(), { once: true }));
    p.remove();
  }
}
main();
