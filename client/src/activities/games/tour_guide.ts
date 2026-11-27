import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { Avatar } from "../../avatar";

/**
 * CAMPUS TOUR GUIDE — on the real campus (ctx.world): walk BACKWARDS in front of a tour group along a real route,
 * reach each stop, and answer the group's question about it (facts from /campus/trivia.json, all sourced).
 * Walking too fast loses the group; bumping into lamp posts / trees costs a stumble. Score ≤ 1000 (server: tour_guide).
 */
const STOPS = [ // real positions (game coords) of the stops' buildings
  { fac: "2013", name: "Goldwin Smith Hall", x: 20, z: -232 },
  { fac: "2004", name: "Sibley Hall", x: -2, z: -400 },
  { fac: "2003", name: "McGraw Hall", x: -95, z: -290 },
  { fac: "2010T", name: "McGraw Tower", x: -80, z: -85 },
  { fac: "2020", name: "Willard Straight Hall", x: -110, z: 30 },
];

const tourGuide: Activity = {
  key: "tour_guide",
  title: "Campus Tour Guide",
  kicker: "ARTS QUAD → HO PLAZA · STUDENT JOB",
  headline: "Walk Backwards. Know Everything. Don't Trip.",
  dek: "Lead a group of visiting families on a real route across campus. Every question they ask has a sourced answer.",
  controls: [{ key: "WASD / stick", does: "Walk (backwards!)" }, { key: "1–4 / tap", does: "Answer a question" }],
  venue: { marker: { x: 15, z: -205, label: "Tour Guide" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 60000,
  maxScore: 1000,

  async start(ctx: ActivityContext): Promise<ActivityRun> {
    const W = ctx.world;
    const scene = W?.scene ?? new THREE.Scene();
    if (!W) { scene.background = new THREE.Color("#a9c3dd"); scene.add(new THREE.HemisphereLight("#fff", "#55684a", 1.6)); const g = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: "#6f8a4e" })); g.rotation.x = -Math.PI / 2; scene.add(g); }
    const h = (x: number, z: number) => (W ? W.floorAt(x, z, 999) : 0);
    const bank: { q: string; options: string[]; answer: number; source: string }[] = await fetch("/campus/trivia.json").then((r) => r.json()).then((j) => j.questions).catch(() => []);
    const qFor = (name: string) => bank.filter((q) => q.q.includes(name));
    const added: THREE.Object3D[] = [];
    const me = new Avatar({ hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 2, goose: false, jersey: 0 }, "Guide");
    scene.add(me.root); added.push(me.root);
    const group = Array.from({ length: 6 }, (_, i) => {
      const a = new Avatar({ hoodie: ["#2f6db3", "#d9d2c3", "#3e6b4f", "#c9772b", "#6b4fa0", "#3a3a3a"][i], pants: "#6d6a63", skin: ["#f1c9a5", "#c68c5e", "#e0ac69", "#7a4b2a", "#f1c9a5", "#a56b43"][i], hat: i % 3 === 0 ? 2 : 0, goose: i === 4, jersey: 0 });
      scene.add(a.root); added.push(a.root); return { a, off: new THREE.Vector2((i % 3) - 1, 1.6 + Math.floor(i / 3) * 1.2) };
    });
    // stop markers: soft rings
    for (const s of STOPS) { const r = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.8, 40), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.8, side: THREE.DoubleSide })); r.rotation.x = -Math.PI / 2; r.position.set(s.x, h(s.x, s.z) + 0.08, s.z); scene.add(r); added.push(r); }
    const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.2, 4000);
    const pos = new THREE.Vector3(15, 0, -205); pos.y = h(pos.x, pos.z);
    let face = 0; // the guide FACES the group (so walks backwards toward the next stop)
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">NEXT STOP</div><div class="tg-n" style="font-family:var(--serif,Georgia);font-size:22px"></div><div class="tg-d" style="font:500 12px var(--sans)"></div></div>
      <div style="position:absolute;top:16px;right:16px;background:#f3efe7;padding:10px 14px;border-radius:3px;text-align:right"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">SCORE · GROUP</div><div class="tg-s" style="font-family:var(--serif,Georgia);font-size:22px">0</div><div class="tg-g" style="font:500 12px var(--sans)"></div></div>
      <div class="tg-q" style="position:absolute;left:50%;bottom:16px;transform:translateX(-50%);width:min(640px,94vw);pointer-events:auto"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let stop = 0, score = 0, t = 0, asking = false, lostT = 0, stumbles = 0, done = false, correct = 0;
    const ask = () => {
      const s = STOPS[stop], qs = qFor(s.name);
      const q = qs[Math.floor(ctx.rand() * qs.length)];
      if (!q) { score += 80; next(); return; }
      asking = true;
      $(".tg-q").innerHTML = `<div style="background:#f8f5ee;border-top:3px solid #b31b1b;border-radius:4px;padding:14px 16px;box-shadow:0 20px 50px rgba(0,0,0,.3)">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">A VISITOR ASKS</div><div style="font-family:var(--serif,Georgia);font-size:22px;margin:4px 0 10px">${q.q}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${q.options.map((o, k) => `<button data-k="${k}" style="min-height:48px;text-align:left;padding:8px 10px;border:1px solid #1e1f1b;border-radius:3px;background:#fffdf9;font:500 14px var(--sans);cursor:pointer">${k + 1}. ${o}</button>`).join("")}</div></div>`;
      const answer = (k: number) => {
        if (!asking) return; asking = false;
        const ok = k === q.answer; if (ok) { correct++; score += 160; ctx.sfx("good"); } else { score += 20; ctx.sfx("bad"); }
        $(".tg-q").innerHTML = `<div style="background:#f8f5ee;border-radius:4px;padding:12px 16px;font-family:var(--serif,Georgia);font-size:20px">${ok ? "“Oh, neat!”" : `“Hm, I read it was ${q.options[q.answer]}.”`} <span style="font:400 11px var(--sans);color:#8a877c">Source: ${q.source}</span></div>`;
        setTimeout(() => { $(".tg-q").innerHTML = ""; next(); }, 1600);
      };
      hud.querySelectorAll<HTMLButtonElement>("[data-k]").forEach((b) => (b.onclick = () => answer(+b.dataset.k!)));
      unsubQ = ctx.input.onPress((c) => { const m = /^Digit([1-4])$/.exec(c); if (m) answer(+m[1] - 1); });
    };
    let unsubQ: () => void = () => {};
    const next = () => { unsubQ(); stop++; if (stop >= STOPS.length) finish(); };
    const finish = () => {
      if (done) return; done = true;
      const final = Math.max(0, Math.min(1000, score + Math.max(0, 200 - Math.round(t)) - stumbles * 25));
      ctx.finish({ score: final, passed: correct >= 3, display: `${correct} of ${STOPS.length} questions nailed`, stats: [["Stops", `${STOPS.length}`], ["Stumbles", String(stumbles)], ["Time", `${Math.round(t)} s`]] });
    };
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        t += dt;
        const target = STOPS[Math.min(stop, STOPS.length - 1)];
        const st = ctx.input.stick, toStop = new THREE.Vector2(target.x - pos.x, target.z - pos.z);
        $(".tg-n").textContent = target.name; $(".tg-d").textContent = `${Math.round(toStop.length())} m behind you`;
        if (!asking) {
          // movement: stick y = walk backwards toward the stop (the guide faces the group)
          const dir = toStop.clone().normalize(), side = new THREE.Vector2(-dir.y, dir.x);
          const speed = 2.6, mv = dir.clone().multiplyScalar(st.y * speed * dt).add(side.multiplyScalar(st.x * speed * dt));
          pos.x += mv.x; pos.z += mv.y; pos.y = h(pos.x, pos.z);
          face = Math.atan2(dir.x, dir.y); // look back at the group (opposite of travel)
          if (toStop.length() < 3.6) ask();
        }
        me.root.position.copy(pos); me.root.rotation.y = face; me.anim = Math.hypot(st.x, st.y) > 0.1 && !asking ? 1 : 0; me.tick(dt, 2);
        // the group follows at a polite distance, facing the guide
        let lost = 0;
        group.forEach(({ a, off }, i) => {
          const ang = face, gx = pos.x + Math.sin(ang) * (-off.y) + Math.cos(ang) * off.x, gz = pos.z + Math.cos(ang) * (-off.y) - Math.sin(ang) * off.x;
          const rp = a.root.position, d = Math.hypot(gx - rp.x, gz - rp.z), k = Math.min(1, dt * (1.2 + i * 0.1));
          rp.x += (gx - rp.x) * k; rp.z += (gz - rp.z) * k; rp.y = h(rp.x, rp.z);
          a.root.lookAt(pos.x, rp.y, pos.z); a.anim = d > 0.3 ? 1 : 0; a.tick(dt, 1);
          if (Math.hypot(pos.x - rp.x, pos.z - rp.z) > 8) lost++;
        });
        if (lost > 2) { lostT += dt; if (lostT > 1.5) { stumbles++; score = Math.max(0, score - 15); lostT = 0; ctx.sfx("bad"); } }
        $(".tg-s").textContent = String(Math.min(1000, score)); $(".tg-g").textContent = lost > 2 ? "Slow down! You're losing them" : "Group with you";
        // camera: over the guide's shoulder looking at the group, so you see them and the path behind is a felt risk
        // the group trails on the -face side; sit the camera on the +face side (behind the guide), high, looking back
        // across the guide's shoulder at the group — never inside the group
        const cam = new THREE.Vector3(pos.x + Math.sin(face) * 4.6 + Math.cos(face) * 1.2, pos.y + 3.4, pos.z + Math.cos(face) * 4.6 - Math.sin(face) * 1.2);
        camera.position.lerp(cam, Math.min(1, dt * 4)); camera.lookAt(pos.x - Math.sin(face) * 2.5, pos.y + 1.0, pos.z - Math.cos(face) * 2.5);
        if (t > 240) finish();
      },
      dispose() { unsubQ(); for (const o of added) scene.remove(o); hud.innerHTML = ""; },
    };
  },
};
export default tourGuide;
