import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, flash, pop, qa } from "../fx";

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
  goal: "Trace every constellation listed, star by star, before the 2-minute clock runs out. The next star pulses.",
  controls: [{ key: "Tap / click", does: "Select the next star (it pulses, with its name)" }, { key: "Drag / arrows", does: "Look around (the view follows on its own)" }],
  venue: { fac: "2018", marker: { x: 792, z: -618, label: "Stargazing" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 8000,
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
    // the constellations that are up (the dippers and Cassiopeia are circumpolar from Ithaca: always at least three)
    const up = C.map((c) => ({ ...c, pos: c.stars.map(([, ra, dec]) => altAz(ra, dec, L)) })).filter((c) => c.pos.every(([alt]) => alt > (3 * Math.PI) / 180));
    const targets = up.slice(0, 4);
    const TIME = 120;
    const starMeshes: { mesh: THREE.Mesh; ci: number; si: number }[] = [];
    const starGeo = new THREE.SphereGeometry(1, 12, 8);
    targets.forEach((c, ci) => c.pos.forEach(([alt, az], si) => {
      const m = new THREE.Mesh(starGeo, new THREE.MeshBasicMaterial({ color: "#fff7e8" }));
      m.scale.setScalar(2.4 + Math.max(0, 2 - c.stars[si][3]) * 1.1);
      m.position.copy(toVec(alt, az)); scene.add(m); starMeshes.push({ mesh: m, ci, si });
    }));
    // faint dotted guide of the current constellation's shape + a pulsing ring on the next star
    const guide = new THREE.Group(); scene.add(guide);
    const ring = new THREE.Mesh(new THREE.RingGeometry(7, 8.5, 32), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, side: THREE.DoubleSide, depthTest: false }));
    scene.add(ring);
    const lines = new THREE.Group(); scene.add(lines);
    let yaw = 0, pitch = 0.5, tYaw = 0, tPitch = 0.5, userT = 0;
    const centroid = (ci: number) => {
      const v = new THREE.Vector3(); for (const [alt, az] of targets[ci].pos) v.add(toVec(alt, az).normalize()); v.normalize();
      return { yaw: Math.atan2(v.x, -v.z), pitch: THREE.MathUtils.clamp(Math.asin(v.y), 0.12, 1.3) };
    };
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#f3efe7">
      <div style="position:absolute;top:16px;left:16px;background:rgba(10,14,28,.8);padding:10px 14px;border-radius:3px;border:1px solid rgba(255,255,255,.15);max-width:48%">
        <div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;opacity:.7">TRACE <span class="sg-p"></span></div><div class="sg-c" style="font-family:var(--serif,Georgia);font-size:calc(24px * var(--ts, 1))"></div><div class="sg-n" style="font:500 calc(13px * var(--ts, 1)) var(--sans);opacity:.9"></div></div>
      <div style="position:absolute;top:16px;right:16px;background:rgba(10,14,28,.8);padding:10px 14px;border-radius:3px;text-align:right;border:1px solid rgba(255,255,255,.15)">
        <div style="font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans);letter-spacing:.16em;opacity:.7">ITHACA · ${now.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })}</div><div class="sg-s" style="font-family:var(--serif,Georgia);font-size:calc(24px * var(--ts, 1))">0</div><div class="sg-t" style="font:500 calc(12px * var(--ts, 1)) var(--sans);opacity:.85"></div></div>
      <div class="sg-lab" style="position:absolute;transform:translate(-50%,-190%);font:600 calc(13px * var(--ts, 1)) var(--sans);color:#ffd27a;text-shadow:0 1px 6px #000;white-space:nowrap"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let ci = 0, si = 0, score = 0, mistakes = 0, t = 0, done = false, prev: THREE.Vector3 | null = null;
    const show = () => {
      if (ci >= targets.length) return finish();
      const c = targets[ci]; $(".sg-c").textContent = c.name; $(".sg-p").textContent = `· ${ci + 1} OF ${targets.length}`;
      $(".sg-n").textContent = `Next: ${c.stars[si][0]} (${si + 1} of ${c.stars.length})`; $(".sg-lab").textContent = c.stars[si][0];
      if (si === 0) {
        guide.clear();
        const pts = c.pos.map(([alt, az]) => toVec(alt, az));
        const g = new THREE.BufferGeometry().setFromPoints(pts);
        guide.add(new THREE.Line(g, new THREE.LineDashedMaterial({ color: "#8ea3d8", dashSize: 6, gapSize: 6, transparent: true, opacity: 0.6 })));
        (guide.children[0] as THREE.Line).computeLineDistances();
        const cc = centroid(ci); tYaw = cc.yaw; tPitch = cc.pitch; userT = 0;
      }
    };
    const finish = () => {
      if (done) return; done = true; coach(hud, "");
      const final = Math.max(0, Math.min(1000, score - mistakes * 15 + (ci >= targets.length ? Math.max(0, 240 - Math.round(t * 2)) : 0)));
      ctx.finish({ score: final, passed: ci >= targets.length, display: `${ci} of ${targets.length} constellation${targets.length === 1 ? "" : "s"} traced`, stats: [["Sky", now.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })], ["Misses", String(mistakes)], ["Time", `${Math.round(t)} s`]] });
    };
    const ndc = new THREE.Vector2(), dir = new THREE.Vector3();
    const select = (nx: number, ny: number) => {
      if (done || !targets[ci]) return;
      ndc.set(nx, ny); dir.set(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
      let best: (typeof starMeshes)[number] | null = null, bd = 0.07;
      for (const s of starMeshes) { const d = dir.angleTo(s.mesh.position.clone().normalize()); if (d < bd) { bd = d; best = s; } }
      if (!best) return; // empty sky: no penalty
      if (best.ci === ci && best.si === si) {
        ctx.sfx("chime:" + (72 + si * 2));
        (best.mesh.material as THREE.MeshBasicMaterial).color.set("#ffd27a");
        if (prev) { const g = new THREE.BufferGeometry().setFromPoints([prev, best.mesh.position.clone()]); lines.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: "#ffd27a" }))); }
        prev = best.mesh.position.clone(); si++; score += 25;
        const v = best.mesh.position.clone().project(camera); pop(hud, "+25", "gold", (v.x * 0.5 + 0.5) * 100, (0.5 - v.y * 0.5) * 100 - 4);
        if (ci === 0 && si === 1) coach(hud, "That's it. Follow the dotted shape to the next star.", 2600);
        if (si >= targets[ci].stars.length) { score += 80; ctx.sfx("good"); flash(hud, "gold"); pop(hud, `${targets[ci].name} ✓  +80`, "gold", 50, 30, true); ci++; si = 0; prev = null; }
        show();
      } else if (best.ci === ci) { mistakes++; ctx.sfx("bad"); flash(hud, "bad"); pop(hud, `That's ${targets[ci].stars[best.si][0]}. Find ${targets[ci].stars[si][0]}`, "bad", 50, 60); }
      else { mistakes++; ctx.sfx("bad"); pop(hud, "Not in this constellation", "bad", 50, 60); }
    };
    // drag to look around (from the runner's pointer), release without dragging = select
    let pending = false, lx = 0, ly = 0, tx = 0, ty = 0, moved = 0;
    const P = ctx.input.pointer;
    const unsub = ctx.input.onPress((c) => { if (c === "Tap") { pending = true; lx = tx = P.x; ly = ty = P.y; moved = 0; } });
    if (!targets.length) { $(".sg-c").textContent = "Clouds"; coach(hud, "Clouds over Ithaca. Try again later."); setTimeout(finish, 31000); }
    else { show(); coach(hud, ctx.input.touch ? "Tap the <b>pulsing star</b>. Drag to look around." : "Click the <b>pulsing star</b>. Drag or use the arrows to look around."); }
    const hudLab = $(".sg-lab");
    const run: ActivityRun = {
      scene, camera,
      update(dt) {
        if (done) return;
        t += dt;
        // pointer drag / tap
        if (P.down && pending) {
          const dx = P.x - lx, dy = P.y - ly; moved += Math.abs(dx) + Math.abs(dy);
          if (moved > 0.03) { yaw -= dx * 1.4; pitch = THREE.MathUtils.clamp(pitch - dy * 1.0, 0.05, 1.45); userT = 2.5; }
          lx = P.x; ly = P.y;
        }
        if (!P.down && pending) { pending = false; if (moved <= 0.03) select(tx, ty); }
        const k = ctx.input.keys;
        if (k.has("ArrowLeft") || k.has("KeyA")) { yaw -= dt * 1.2; userT = 2.5; } if (k.has("ArrowRight") || k.has("KeyD")) { yaw += dt * 1.2; userT = 2.5; }
        if (k.has("ArrowUp") || k.has("KeyW")) { pitch = Math.min(1.45, pitch + dt); userT = 2.5; } if (k.has("ArrowDown") || k.has("KeyS")) { pitch = Math.max(0.05, pitch - dt); userT = 2.5; }
        // the view eases toward the current constellation unless you've just looked around yourself
        if ((userT -= dt) <= 0 && targets[ci]) {
          const dy = Math.atan2(Math.sin(tYaw - yaw), Math.cos(tYaw - yaw)); yaw += dy * Math.min(1, dt * 2); pitch += (tPitch - pitch) * Math.min(1, dt * 2);
        }
        // wide enough on phones (tall screens) to hold a whole constellation
        camera.fov = camera.aspect < 0.8 ? 84 : 56; camera.updateProjectionMatrix();
        camera.position.set(0, 0, 0);
        camera.lookAt(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
        for (const s of starMeshes) { const b = 3.4 + Math.max(0, 2 - targets[s.ci].stars[s.si][3]) * 1.2; s.mesh.scale.setScalar(b * (1 + 0.08 * Math.sin(t * 3 + s.si))); }
        const next = targets[ci] ? starMeshes.find((s) => s.ci === ci && s.si === si) : null;
        let sx = -1, sy = -1, vis = false;
        if (next) {
          ring.visible = true; ring.position.copy(next.mesh.position); ring.lookAt(0, 0, 0); ring.scale.setScalar(1 + 0.25 * Math.sin(t * 6));
          const v = next.mesh.position.clone().project(camera); vis = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
          sx = v.x * 0.5 + 0.5; sy = 0.5 - v.y * 0.5;
          hudLab.style.display = vis ? "" : "none"; hudLab.style.left = `${sx * 100}%`; hudLab.style.top = `${sy * 100}%`;
        } else { ring.visible = false; hudLab.style.display = "none"; }
        $(".sg-s").textContent = String(Math.max(0, score - mistakes * 15)); $(".sg-t").textContent = `${Math.max(0, Math.ceil(TIME - t))} s left`;
        qa({ ci, si, n: targets.length, sx, sy, vis, mistakes });
        if (t > TIME) finish();
      },
      dispose() { unsub(); hud.innerHTML = ""; starGeo.dispose(); },
    };
    // opening: low on the horizon, wide, tilting up onto the first constellation (where play starts, already framed)
    run.entry = {
      settle() {
        if (targets[ci]) { yaw = tYaw; pitch = tPitch; }
        run.update(0);
        this.establish = { pos: { x: 0, y: 0, z: 0 }, look: { x: Math.sin(yaw) * 40, y: 3, z: -Math.cos(yaw) * 40 }, fov: Math.min(90, camera.fov + 16) };
      },
    };
    return run;
  },
};
export default stargazing;
