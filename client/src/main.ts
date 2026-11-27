import * as THREE from "three";
import "./styles.css";
import { Campus } from "./world/campus";
import { Environment } from "./world/sky";
import { Avatar } from "./avatar";
import { Input, Player } from "./player";
import { Net } from "./net";
import { runLanding, Hud } from "./ui";
import { initAnalytics, track } from "./analytics";
import { DEFAULT_LOOK, type Look } from "../../shared/config";

initAnalytics();

const canvas = document.getElementById("game") as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.55;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 6000);
addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

const env = new Environment(scene);
const campus = new Campus();
scene.add(campus.group);

// Named zones for the HUD, centered on real building centroids.
const ZONES: [string, string[]][] = [
  ["Arts Quad", ["Goldwin Smith Hall", "Lincoln Hall", "Sibley Hall", "Morrill Hall", "White Hall", "McGraw Hall", "Tjaden Hall"]],
  ["Ho Plaza", ["Willard Straight Hall", "Barnes Hall", "Sage Hall"]],
  ["Libe Slope", ["Jennie McGraw Tower", "Uris Library"]],
  ["Engineering Quad", ["Duffield Hall", "Upson Hall", "Kimball Hall", "Carpenter Hall"]],
  ["Ag Quad", ["Mann Library", "Warren Hall", "Roberts Hall", "Kennedy Hall"]],
  ["North Campus", ["Robert Purcell", "Appel Commons", "Toni Morrison Hall", "Balch Hall"]],
  ["West Campus", ["Keeton House", "Becker House", "Cook House", "Rose House", "Bethe House"]],
  ["Collegetown", ["Eddygate", "Collegetown Dwellings", "Schwartz Center"]],
  ["Athletics", ["Barton Hall", "Lynah Rink", "Teagle Hall", "Bartels Hall", "Schoellkopf"]],
];

async function boot() {
  const loadP = campus.load();
  const sessionP = runLanding();
  env.loadWeather();
  await loadP;

  const zones = ZONES.map(([name, bs]) => {
    const pts = bs.map((b) => campus.find(b)).filter(Boolean).map((b) => campus.centroid(b!));
    if (!pts.length) return null;
    return { name, x: pts.reduce((s, p) => s + p[0], 0) / pts.length, z: pts.reduce((s, p) => s + p[1], 0) / pts.length };
  }).filter(Boolean) as { name: string; x: number; z: number }[];
  const arts = zones.find((z) => z.name === "Arts Quad") ?? { x: 0, z: 0 };

  // Attract-mode camera orbiting McGraw Tower while the player signs in.
  const tower = campus.find("McGraw Tower");
  const [tx, tz] = tower ? campus.centroid(tower) : [arts.x, arts.z];
  const ty = campus.terrain.heightAt(tx, tz);
  let attract = true, t0 = performance.now();
  const attractLoop = () => {
    if (!attract) return;
    const t = (performance.now() - t0) / 1000;
    camera.position.set(tx + Math.cos(t * 0.06) * 260, ty + 120, tz + Math.sin(t * 0.06) * 260);
    camera.lookAt(tx, ty + 20, tz);
    env.follow(new THREE.Vector3(tx, ty, tz));
    renderer.render(scene, camera);
    requestAnimationFrame(attractLoop);
  };
  attractLoop();

  const session = await sessionP;
  attract = false;

  const look: Look = { ...DEFAULT_LOOK, ...((session.profile?.look as Partial<Look>) ?? {}) };
  const avatar = new Avatar(look, session.name, !!session.guestName);
  scene.add(avatar.root);
  const input = new Input(canvas);
  const player = new Player(campus, input, camera, avatar);
  player.spawn(arts.x + (Math.random() - 0.5) * 10, arts.z + (Math.random() - 0.5) * 10);
  input.yaw = Math.PI; // face north up the Quad

  const net = new Net(scene, player);
  const hud = new Hud(session, (e) => { net.send("emote", e); avatar.emote = e; setTimeout(() => (avatar.emote = ""), 3000); }, (t) => net.send("say", t));
  net.onCount = (n) => hud.online(n);
  net.onSay = (name, text) => hud.toast(`${name}: ${text}`);
  if (env.weather) hud.weather(`${Math.round(env.weather.tempC * 9 / 5 + 32)}°F · ${env.weather.label}`);
  net.connect({ token: session.token, guestName: session.guestName, look })
    .then(() => { track("world_joined"); hud.toast("You're on campus. Everyone you see is a real player."); })
    .catch((e) => { console.warn(e); hud.toast("Multiplayer is offline right now; exploring solo."); });

  let last = performance.now(), envT = 0, whereT = 0;
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    player.tick(dt);
    net.tick(dt);
    env.follow(player.pos);
    env.tick(dt, player.pos);
    if ((envT += dt) > 30) { envT = 0; env.update(new Date()); }
    if ((whereT += dt) > 0.5) {
      whereT = 0;
      let zone = "", zd = 220;
      for (const z of zones) { const d = Math.hypot(z.x - player.pos.x, z.z - player.pos.z); if (d < zd) { zd = d; zone = z.name; } }
      const b = campus.nearest(player.pos.x, player.pos.z, 40);
      hud.where([zone, b?.name].filter(Boolean).join(" · ") || "Ithaca");
    }
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  };
  loop();
  (window as any).__gt = { player, campus, net, scene }; // debug handle
}

boot().catch((e) => {
  console.error(e);
  document.getElementById("ui")!.innerHTML = `<div class="landing"><div class="landing-card"><h1>Gorge Town</h1><p>Something broke loading campus. Refresh to try again.</p></div></div>`;
});
