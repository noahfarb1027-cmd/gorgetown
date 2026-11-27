// World preview: /dev/world.html?x=30&z=-330&az=200&el=12&dist=60&hour=15&q=high  (or ?fac=2013 / ?at=Goldwin)
import * as THREE from "three";
import { World } from "../world/world";
import { makeRenderer, Pipeline, pickQuality } from "../post";
import { installPerfStats } from "./perfstats";

const p = new URLSearchParams(location.search);
const num = (k: string, d: number) => (p.has(k) ? Number(p.get(k)) : d);
const quality = pickQuality();
const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = makeRenderer(canvas, quality);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(num("fov", 55), innerWidth / innerHeight, 0.3, 30000);
const world = new World(scene, renderer, quality);
const pipe = new Pipeline(renderer, quality, scene, camera);
const perf = installPerfStats(renderer);
const info = document.getElementById("info")!;

(async () => {
  await world.load("/campus", (pct, l) => (info.textContent = `${Math.round(pct * 100)}% ${l}`));
  let x = num("x", 30), z = num("z", -330);
  const at = p.get("fac") ?? p.get("at");
  if (at) {
    const b = world.buildings.byFac.get(at)?.[0] ?? world.buildings.find(at);
    if (b) { x = b.cx; z = b.cz; }
  }
  const dist = num("dist", 80), az = THREE.MathUtils.degToRad(num("az", 200)), el = THREE.MathUtils.degToRad(num("el", 14));
  const gy = world.terrain.heightAt(x, z);
  const target = new THREE.Vector3(x, gy + num("ty", 6), z);
  // az = compass bearing FROM which we look (camera sits at that bearing from the target)
  camera.position.set(x + Math.sin(az) * Math.cos(el) * dist, target.y + Math.sin(el) * dist, z - Math.cos(az) * Math.cos(el) * dist);
  const minY = world.terrain.heightAt(camera.position.x, camera.position.z) + 1.6;
  if (camera.position.y < minY) camera.position.y = minY;
  camera.lookAt(target);
  const focus = new THREE.Vector3(x, gy, z);
  let frames = 0, last = performance.now();
  const loop = () => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    world.update(dt, focus, camera);
    pipe.setNight(world.look.night);
    pipe.render(scene, camera, dt);
    perf.frame();
    if (++frames === 40) (window as any).__ready = true;
    if (frames % 30 === 0) {
      const r = perf.last;
      info.textContent = `tris ${(r.tris / 1000).toFixed(0)}k (shadow ${(r.shadowTris / 1000).toFixed(0)}k)  calls ${r.calls} (shadow ${r.shadowCalls})  near ${world.buildings.nearCount}  night ${world.look.night.toFixed(2)}  season ${world.look.season}  q ${quality}`;
    }
    requestAnimationFrame(loop);
  };
  loop();
  (window as any).__world = world;
})().catch((e) => { info.textContent = "ERROR " + e.message; console.error(e); });
addEventListener("resize", () => { pipe.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
