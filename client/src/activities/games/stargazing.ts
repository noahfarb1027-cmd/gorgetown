import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";

/**
 * FUERTES STARGAZING — the REAL sky over Ithaca right now (RA/Dec → alt/az via local sidereal time).
 * Trace the constellations that are actually above the horizon by tapping their stars in order.
 * Score ≤ 1000 (server: stargazing, minDurationMs 30000).
 * Star coordinates: J2000 RA (hours) / Dec (degrees) of bright, well-known stars.
 */
const LAT = 42.4487, LON = -76.4866; // Fuertes Observatory, approximately
type Star = [string, number, number, number]; // name, RA h, Dec °, magnitude
const C: { name: string; stars: Star[] }[] = [
  { name: "Big Dipper", stars: [["Dubhe", 11.062, 61.75, 1.8], ["Merak", 11.031, 56.38, 2.4], ["Phecda", 11.897, 53.69, 2.4], ["Megrez", 12.257, 57.03, 3.3], ["Alioth", 12.9, 55.96, 1.8], ["Mizar", 13.399, 54.93, 2.2], ["Alkaid", 13.792, 49.31, 1.9]] },
  { name: "Cassiopeia", stars: [["Caph", 0.153, 59.15, 2.3], ["Schedar", 0.675, 56.54, 2.2], ["Navi", 0.945, 60.72, 2.2], ["Ruchbah", 1.43, 60.24, 2.7], ["Segin", 1.907, 63.67, 3.4]] },
  { name: "Orion's Belt & Shoulders", stars: [["Betelgeuse", 5.919, 7.41, 0.5], ["Bellatrix", 5.419, 6.35, 1.6], ["Mintaka", 5.533, -0.3, 2.2], ["Alnilam", 5.604, -1.2, 1.7], ["Alnitak", 5.679, -1.94, 1.8], ["Saiph", 5.796, -9.67, 2.1], ["Rigel", 5.242, -8.2, 0.1]] },
  { name: "Summer Triangle", stars: [["Vega", 18.616, 38.78, 0.0], ["Deneb", 20.69, 45.28, 1.3], ["Altair", 19.846, 8.87, 0.8]] },
  { name: "Little Dipper tip & Polaris", stars: [["Polaris", 2.53, 89.26, 2.0], ["Kochab", 14.845, 74.16, 2.1], ["Pherkad", 15.345, 71.83, 3.0]] },
  { name: "Winter Triangle", stars: [["Betelgeuse", 5.919, 7.41, 0.5], ["Sirius", 6.752, -16.72, -1.5], ["Procyon", 7.655, 5.22, 0.4]] },
];

function lst(date: Date): number { // local sidereal time in hours
  const jd = date.getTime() / 86400000 + 2440587.5, d = jd - 2451545.0;
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  return (((gmst + LON / 15) % 24) + 24) % 24;
}
function altAz(raH: number, decD: number, lstH: number): [number, number] {
  const H = ((lstH - raH) * 15 * Math.PI) / 180, dec = (decD * Math.PI) / 180, lat = (LAT * Math.PI) / 180;
  const alt = Math.asin(Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(H));
  const az = Math.atan2(-Math.sin(H) * Math.cos(dec), Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(H));
  return [alt, (az + 2 * Math.PI) % (2 * Math.PI)];
}

const stargazing: Activity = {
  key: "stargazing",
  title: "Fuertes Stargazing",
  kicker: "FUERTES OBSERVATORY · TONIGHT'S REAL SKY",
  headline: "Find the Constellations Over Ithaca Right Now.",
  dek: "These are the stars actually above campus at this moment. Trace each constellation by tapping its stars in order.",
  controls: [{ key: "Tap / click", does: "Select the next star" }, { key: "Drag", does: "Look around" }],
  venue: { fac: "2018", marker: { x: 792, z: -618, label: "Stargazing" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 30000,
  maxScore: 1000,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#060a16");
    const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 2000);
    const now = new Date(), L = lst(now), Rr = 500;
    const toVec = (alt: number, az: number) => new THREE.Vector3(Math.sin(az) * Math.cos(alt) * Rr, Math.sin(alt) * Rr, -Math.cos(az) * Math.cos(alt) * Rr);
    // background field: dim random stars (decor only), seeded
    const bg = new Float32Array(1800 * 3);
    for (let i = 0; i < 1800; i++) { const u = ctx.rand(), v = ctx.rand(); const az = u * 6.283, alt = Math.asin(v * 0.98); bg.set(toVec(alt, az).toArray(), i * 3); }
    const bgG = new THREE.BufferGeometry(); bgG.setAttribute("position", new THREE.BufferAttribute(bg, 3));
    scene.add(new THREE.Points(bgG, new THREE.PointsMaterial({ color: "#9fb0d6", size: 1.4, sizeAttenuation: false })));
    // horizon: dark hill silhouette + the observatory dome
    const ground = new THREE.Mesh(new THREE.CylinderGeometry(Rr * 0.9, Rr * 0.9, 40, 64, 1, true), new THREE.MeshBasicMaterial({ color: "#04060c", side: THREE.BackSide }));
    ground.position.y = -10; scene.add(ground);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(6, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#20242c" })); dome.position.set(18, -6, -30); scene.add(dome);
    // the constellations that are up
    const up = C.map((c) => ({ ...c, pos: c.stars.map(([, ra, dec]) => altAz(ra, dec, L)) })).filter((c) => c.pos.every(([alt]) => alt > (8 * Math.PI) / 180));
    const targets = up.slice(0, 4);
    const starMeshes: { mesh: THREE.Mesh; ci: number; si: number }[] = [];
    targets.forEach((c, ci) => c.pos.forEach(([alt, az], si) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(2.4 + Math.max(0, 2 - c.stars[si][3]) * 1.1, 12, 8), new THREE.MeshBasicMaterial({ color: "#fff7e8" }));
      m.position.copy(toVec(alt, az)); scene.add(m); starMeshes.push({ mesh: m, ci, si });
    }));
    // aim camera at the first target's centroid
    let yaw = 0, pitch = 0.5;
    if (targets[0]) { const [alt, az] = targets[0].pos[0]; yaw = az; pitch = Math.min(1.2, Math.max(0.15, alt)); }
    const lines = new THREE.Group(); scene.add(lines);
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#f3efe7">
      <div style="position:absolute;top:16px;left:16px;background:rgba(10,14,28,.75);padding:10px 14px;border-radius:3px;border:1px solid rgba(255,255,255,.15)">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;opacity:.7">TRACE</div><div class="sg-c" style="font-family:var(--serif,Georgia);font-size:24px"></div><div class="sg-n" style="font:500 13px var(--sans);opacity:.85"></div></div>
      <div style="position:absolute;top:16px;right:16px;background:rgba(10,14,28,.75);padding:10px 14px;border-radius:3px;text-align:right;border:1px solid rgba(255,255,255,.15)">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;opacity:.7">ITHACA · ${now.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}</div><div class="sg-s" style="font-family:var(--serif,Georgia);font-size:24px">0</div></div>
      <div class="sg-msg" style="position:absolute;bottom:30px;width:100%;text-align:center;font-family:var(--serif,Georgia);font-size:26px"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let ci = 0, si = 0, score = 0, mistakes = 0, t = 0, done = false, prev: THREE.Vector3 | null = null;
    const show = () => {
      if (ci >= targets.length) return finish();
      const c = targets[ci]; $(".sg-c").textContent = c.name; $(".sg-n").textContent = `Next: ${c.stars[si][0]} (${si + 1} of ${c.stars.length})`;
      const [alt, az] = c.pos[si]; // nudge the view toward the next star
      yaw += (((az - yaw + Math.PI) % (2 * Math.PI)) - Math.PI) * 0.0;
      void alt;
    };
    const finish = () => {
      if (done) return; done = true;
      const final = Math.max(0, Math.min(1000, score - mistakes * 15 + Math.max(0, 300 - Math.round(t * 2))));
      ctx.finish({ score: final, passed: ci >= targets.length, display: `${ci} constellation${ci === 1 ? "" : "s"} traced`, stats: [["Sky", now.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })], ["Misses", String(mistakes)]] });
    };
    if (!targets.length) { $(".sg-msg").textContent = "Clouds over Ithaca. Try again later."; setTimeout(finish, 31000); }
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let dragging = false, lx = 0, ly = 0, moved = 0;
    const el = ctx.renderer.domElement;
    const down = (e: PointerEvent) => { dragging = true; lx = e.clientX; ly = e.clientY; moved = 0; };
    const move = (e: PointerEvent) => { if (!dragging) return; yaw -= (e.clientX - lx) * 0.004; pitch = Math.max(0.05, Math.min(1.45, pitch + (e.clientY - ly) * 0.004)); moved += Math.abs(e.clientX - lx) + Math.abs(e.clientY - ly); lx = e.clientX; ly = e.clientY; };
    const up_ = (e: PointerEvent) => {
      dragging = false; if (moved > 8 || done || !targets[ci]) return;
      const r = el.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera); ray.params.Points = { threshold: 6 };
      let best: (typeof starMeshes)[number] | null = null, bd = 0.04;
      for (const s of starMeshes) { const d = ray.ray.direction.angleTo(s.mesh.position.clone().normalize()); if (d < bd) { bd = d; best = s; } }
      if (!best) return;
      if (best.ci === ci && best.si === si) {
        ctx.sfx("chime:" + (72 + si * 2));
        (best.mesh.material as THREE.MeshBasicMaterial).color.set("#ffd27a");
        if (prev) { const g = new THREE.BufferGeometry().setFromPoints([prev, best.mesh.position.clone()]); lines.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#ffd27a" }))); }
        prev = best.mesh.position.clone(); si++; score += 40;
        if (si >= targets[ci].stars.length) { score += 120; ctx.sfx("good"); $(".sg-msg").textContent = `${targets[ci].name} ✓`; setTimeout(() => ($(".sg-msg").textContent = ""), 1200); ci++; si = 0; prev = null; }
        show();
      } else { mistakes++; ctx.sfx("bad"); }
    };
    el.addEventListener("pointerdown", down); addEventListener("pointermove", move); addEventListener("pointerup", up_);
    show();
    return {
      scene, camera,
      update(dt) {
        t += dt;
        camera.position.set(0, 0, 0);
        camera.lookAt(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
        for (const s of starMeshes) s.mesh.scale.setScalar(1 + 0.08 * Math.sin(t * 3 + s.si));
        if (t > 170) finish();
      },
      dispose() { el.removeEventListener("pointerdown", down); removeEventListener("pointermove", move); removeEventListener("pointerup", up_); hud.innerHTML = ""; },
    };
  },
};
export default stargazing;
