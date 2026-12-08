import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, flash, pop, qa } from "../fx";
import { drawPrelim, NO_ARCH, PRELIM_N as N, SEEN_KEY, type Q } from "./prelim_draw";

/**
 * THE PRELIM — rapid-fire campus questions in a packed Barton Hall exam. 12 questions, 12 s each,
 * streak multiplier, the proctor's clock ticking down. Questions come from /campus/trivia.json (scripts/build_trivia.py):
 * hand-written Cornell questions — traditions, the chimes, gorges, dining, athletics, colleges — each with a checked
 * source (data/trivia_curated.json), plus a few from Cornell's building records (what's inside, where, when built).
 * No architect / style questions. A run never repeats a question and rotates through the bank across runs.
 * Score ≤ 1000 (server: prelim, minDurationMs 30000, maxScore 1000).
 */
const PER = 12, MIN_REVEAL = 2.6;
function examHall(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera; clockHand: THREE.Object3D; pencil: THREE.Object3D } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#d9d3c6");
  scene.fog = new THREE.Fog("#d9d3c6", 30, 90);
  scene.add(new THREE.HemisphereLight("#fff8ec", "#6d6455", 1.6));
  const sun = new THREE.DirectionalLight("#fff1dc", 1.6); sun.position.set(-20, 30, 10); sun.castShadow = true; scene.add(sun);
  const wood = new THREE.MeshStandardMaterial({ color: "#a47b52", roughness: 0.7 }), metal = new THREE.MeshStandardMaterial({ color: "#3a3d42", roughness: 0.5, metalness: 0.6 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: "#8f7a5f", roughness: 0.85 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  // Barton's drill hall: arched steel trusses overhead, big end window
  for (let i = -6; i <= 6; i++) {
    const arch = new THREE.Mesh(new THREE.TorusGeometry(22, 0.35, 6, 40, Math.PI), metal);
    arch.position.set(0, 0, i * 6); scene.add(arch);
  }
  const win = new THREE.Mesh(new THREE.PlaneGeometry(26, 14), new THREE.MeshBasicMaterial({ color: "#f2f5f7" }));
  win.position.set(0, 9, -40); scene.add(win);
  // rows of exam desks with stylized students
  const desk = new THREE.BoxGeometry(0.9, 0.05, 0.6), leg = new THREE.BoxGeometry(0.05, 0.72, 0.05);
  const desks = new THREE.InstancedMesh(desk, wood, 160), legs = new THREE.InstancedMesh(leg, metal, 160);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 10, 8), new THREE.MeshStandardMaterial({ color: "#c99a72", roughness: 0.7 }), 160);
  const bodies = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 0.6, 0.32), new THREE.MeshStandardMaterial({ vertexColors: false, color: "#ffffff", roughness: 0.8 }), 160);
  const M = new THREE.Matrix4(), col = new THREE.Color(), hoodies = ["#b31b1b", "#2b2f3a", "#3e6b4f", "#d9d2c3", "#6b4fa0", "#2f7fb3"];
  let k = 0;
  for (let r = 0; r < 16; r++) for (let c = -5; c <= 4; c++) {
    if (r === 0 && (c === 0 || c === -1)) continue; // the player's seat
    const x = c * 1.6 + 0.8, z = -r * 1.5 - 2;
    M.makeTranslation(x, 0.75, z); desks.setMatrixAt(k, M); M.makeTranslation(x, 0.37, z); legs.setMatrixAt(k, M);
    M.makeTranslation(x, 1.22, z + 0.55); heads.setMatrixAt(k, M); M.makeTranslation(x, 0.82, z + 0.55); bodies.setMatrixAt(k, M);
    bodies.setColorAt(k, col.set(hoodies[(r * 7 + c * 3 + 50) % hoodies.length])); k++;
  }
  for (const m of [desks, legs, heads, bodies]) { m.count = k; m.castShadow = true; scene.add(m); }
  // the player's own desk + exam booklet + pencil, in the foreground
  const myDesk = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.8), wood); myDesk.position.set(0, 0.75, 1.0); scene.add(myDesk);
  const paper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.01, 0.56), new THREE.MeshStandardMaterial({ color: "#f8f5ee" })); paper.position.set(0, 0.79, 1.05); scene.add(paper);
  const pencil = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.19, 6), new THREE.MeshStandardMaterial({ color: "#e3b43a" }));
  pencil.rotation.z = Math.PI / 2; pencil.position.set(0.12, 0.8, 1.05); scene.add(pencil);
  // proctor's wall clock
  const clock = new THREE.Group(); clock.position.set(0, 7, -30);
  clock.add(new THREE.Mesh(new THREE.CircleGeometry(1.6, 40), new THREE.MeshBasicMaterial({ color: "#fbfaf6" })));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.12, 8, 40), metal); clock.add(rim);
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.3, 0.04), new THREE.MeshBasicMaterial({ color: "#b31b1b" })); hand.geometry.translate(0, 0.6, 0.02); clock.add(hand);
  scene.add(clock);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 200);
  camera.position.set(0, 1.55, 2.0); camera.lookAt(0, 2.2, -20);
  return { scene, camera, clockHand: hand, pencil };
}

const prelim: Activity = {
  key: "prelim",
  title: "The Prelim",
  kicker: "BARTON HALL · ROOM: THE WHOLE DRILL HALL",
  headline: "Prelim Moved to Barton. You Have 10 Minutes.",
  dek: "Twelve questions about Cornell — traditions, the chimes, the gorges, the Dairy Bar, the Big Red — and every answer comes with its source.",
  goal: "Get 8 of 12 right to pass. Faster answers and streaks score more.",
  controls: [{ key: "1–4 / tap an answer", does: "Answer the question" }, { key: "Answer fast", does: "More points (12 s per question)" }],
  venue: { fac: "1001", marker: { x: 200.8, z: 126.5, label: "The Prelim" } }, // Barton's Garden Ave front, between its main doors (was by a side door on the north wall)
  units: "points",
  higherIsBetter: true,
  minDurationMs: 15000,
  maxScore: 1000,

  async start(ctx: ActivityContext): Promise<ActivityRun> {
    const bank: Q[] = await fetch("/campus/trivia.json").then((r) => r.json()).then((j) => j.questions).catch(() => []);
    let seen = new Set<string>();
    try { seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]")); } catch { /* private mode: no rotation */ }
    const pick = drawPrelim(bank, ctx.rand, seen); // (a pool that was used up has been cleared from `seen`)
    try { const asked = new Set(pick.map((q) => q.q)); localStorage.setItem(SEEN_KEY, JSON.stringify([...[...seen].filter((q) => !asked.has(q)), ...asked].slice(-300))); } catch { /* ignore */ }
    const S = examHall();
    const hud = ctx.hud;
    hud.innerHTML = `<div class="pr-wrap"><div class="pr-top"><span class="pr-n"></span><span class="pr-streak"></span><span class="pr-score">0</span></div>
      <div class="pr-card"><div class="pr-k"></div><div class="pr-q"></div><div class="pr-opts"></div><div class="pr-timer"><i></i></div><div class="pr-src"></div></div></div>`;
    const style = document.createElement("style");
    style.textContent = `.pr-wrap{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;padding:16px;pointer-events:none;font-family:var(--sans,system-ui)}
      .pr-top{position:absolute;top:16px;left:16px;right:16px;display:flex;gap:10px;justify-content:space-between;color:#1e1f1b;font-weight:600}
      .pr-top span:empty{visibility:hidden}.pr-top span{background:#f3efe7;padding:8px 12px;border-radius:3px;box-shadow:0 4px 14px rgba(0,0,0,.15)}
      .pr-score{font-family:var(--serif,Georgia);font-size:calc(22px * var(--ts, 1));font-weight:400}
      .pr-card{pointer-events:auto;width:min(720px,100%);background:#f8f5ee;color:#1e1f1b;border-top:3px solid #b31b1b;border-radius:4px;padding:18px 20px 14px;box-shadow:0 20px 60px rgba(0,0,0,.3)}
      .pr-k{font-size:calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1));letter-spacing:.18em;color:#7a776c;font-weight:600}
      .pr-q{font-family:var(--serif,Georgia);font-size:clamp(22px,4.2vw,30px);line-height:1.15;margin:6px 0 14px}
      .pr-opts{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      .pr-opts button{min-height:56px;text-align:left;padding:10px 12px;border:1px solid #1e1f1b;border-radius:3px;background:#fffdf9;font:500 calc(15px * var(--ts, 1))/1.25 var(--sans,system-ui);color:#1e1f1b;cursor:pointer}
      .pr-opts button b{display:inline-block;width:22px;color:#7a776c}
      .pr-opts button.right{background:#2f6b45;color:#fff;border-color:#2f6b45}.pr-opts button.wrong{background:#b31b1b;color:#fff;border-color:#b31b1b}
      .pr-timer{height:5px;background:#e6dfd1;margin-top:12px;border-radius:3px;overflow:hidden}.pr-timer i{display:block;height:100%;background:#1e1f1b;transform-origin:left}
      .pr-src{font-size:calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1));color:#8a877c;margin-top:8px;min-height:14px}
      @media(max-width:560px){.pr-opts{grid-template-columns:1fr}.pr-wrap{padding-bottom:calc(70px + var(--sab,0px))}}`;
    hud.appendChild(style);
    const $ = <T extends HTMLElement>(s: string) => hud.querySelector(s) as T;
    let i = -1, t = 0, score = 0, streak = 0, best = 0, right = 0, locked = false, lockT = 0, elapsed = 0, ended = false;
    const show = () => {
      i++; t = 0; locked = false;
      if (i >= pick.length) return end();
      const q = pick[i];
      $(".pr-n").textContent = `Question ${i + 1} of ${pick.length}`;
      $(".pr-k").textContent = q.cat.toUpperCase();
      $(".pr-q").textContent = q.q;
      $(".pr-src").textContent = "";
      $(".pr-opts").innerHTML = q.options.map((o, k) => `<button data-k="${k}"><b>${k + 1}</b>${o.replace(/</g, "&lt;")}</button>`).join("");
      hud.querySelectorAll<HTMLButtonElement>(".pr-opts button").forEach((b) => (b.onclick = () => answer(+b.dataset.k!)));
    };
    const answer = (k: number) => {
      if (locked || i < 0 || i >= pick.length) return;
      locked = true; lockT = 0;
      const q = pick[i], ok = k === q.answer, btns = hud.querySelectorAll<HTMLButtonElement>(".pr-opts button");
      btns[q.answer]?.classList.add("right"); if (!ok && k >= 0) btns[k]?.classList.add("wrong");
      $(".pr-src").textContent = `Source: ${/^https?:/.test(q.source) ? new URL(q.source).hostname.replace(/^www\./, "") : q.source}`;
      if (ok) { right++; streak++; best = Math.max(best, streak); const pts = Math.round((50 + 30 * Math.max(0, 1 - t / PER)) * (1 + Math.min(streak - 1, 4) * 0.1)); score += pts; ctx.sfx("good"); flash(hud, "good"); pop(hud, `+${pts}${streak > 1 ? `  streak ×${streak}` : ""}`, "gold", 50, 22); }
      else { streak = 0; ctx.sfx("bad"); flash(hud, "bad"); pop(hud, k < 0 ? "Time!" : "Wrong", "bad", 50, 22); }
      if (i === 0) coach(hud, "");
      $(".pr-score").textContent = String(Math.min(1000, score));
      $(".pr-streak").textContent = streak > 1 ? `Streak ×${streak}` : "";
    };
    const unsub = ctx.input.onPress((code) => { const m = /^Digit([1-4])$/.exec(code); if (m) answer(+m[1] - 1); });
    const end = () => {
      if (ended) return; ended = true;
      const final = Math.min(1000, score);
      ctx.finish({ score: final, passed: right >= Math.ceil(pick.length * 0.6), display: `${right} of ${pick.length} correct`, stats: [["Score", String(final)], ["Best streak", String(best)], ["Grade", right >= 11 ? "A+" : right >= 10 ? "A" : right >= 8 ? "B" : right >= 7 ? "C" : "See you at office hours"]] });
    };
    if (pick.length) show(); // (an empty bank ends on the first frame instead, once the runner is in "play")
    coach(hud, ctx.input.touch ? "Tap the right answer. The bar under the options is your clock." : "Press <kbd>1</kbd>–<kbd>4</kbd> (or click). The bar under the options is your clock.");
    return {
      scene: S.scene, camera: S.camera,
      update(dt) {
        if (ended) return;
        if (i < 0) { show(); return; }
        elapsed += dt; t += dt;
        S.clockHand.rotation.z = -((elapsed / (N * PER)) * Math.PI * 2);
        S.pencil.rotation.y = Math.sin(elapsed * 9) * 0.2 * (locked ? 0 : 1);
        S.camera.position.x = Math.sin(elapsed * 0.3) * 0.05;
        const bar = hud.querySelector<HTMLElement>(".pr-timer i"); if (bar) bar.style.transform = `scaleX(${Math.max(0, 1 - t / PER)})`;
        if (!locked && t >= PER) { answer(-1); }
        if (locked) { lockT += dt; if (lockT > 1.1 && t > MIN_REVEAL) show(); }
        if (!locked && Math.floor(t) !== Math.floor(t - dt) && PER - t < 4) ctx.sfx("tick");
        qa({ i, locked, answer: pick[i]?.answer ?? -1, right, n: pick.length, qs: pick.map((q) => q.q), cats: pick.map((q) => q.cat) });
      },
      dispose() { unsub(); hud.innerHTML = ""; },
    };
  },
};
export default prelim;
