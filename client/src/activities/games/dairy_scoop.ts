import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, flash, pop, qa } from "../fx";

/**
 * DAIRY BAR SCOOP — fill cone orders: pick the flavour the ticket asks for, then drop the scoop when the swinging
 * scooper is right over the cone. A wrong flavour or a missed drop costs time on that order (the scoop is lost);
 * an order only fails when its ticket timer runs out. Orders get longer and the scooper swings faster.
 * The first order is a single-scoop tutorial with coaching. 75 s shift.
 * Score ≤ 3000 (server: dairy_scoop). Flavours are generic (no claims about the real menu).
 */
const FLAVORS: [string, string][] = [["Vanilla", "#f3e6c4"], ["Chocolate", "#5b3a26"], ["Strawberry", "#f0a3a8"], ["Mint chip", "#bfe6cf"], ["Coffee", "#a37b57"], ["Black raspberry", "#6d2f52"]];
const SHIFT = 75, TOL = 0.13, AMP = 0.5, SC = 0.26; // seconds, drop tolerance (m), swing amplitude (m), scoop pitch (m)

const dairy: Activity = {
  key: "dairy_scoop",
  title: "Dairy Bar Scoop",
  kicker: "STOCKING HALL · THE DAIRY BAR",
  headline: "The Line Is Out the Door.",
  dek: "Cornell's own dairy makes the ice cream; you make the cones. Right flavours, right order, perfectly stacked.",
  goal: "Serve 6 cones in 75 seconds. Pick the flavour on the ticket, then drop when the scoop is over the cone.",
  controls: [{ key: "1–6 / tap a tub", does: "Pick the flavour on the ticket" }, { key: "Space / tap / Drop", does: "Drop the scoop onto the cone" }],
  venue: { fac: "1041A", marker: { x: 1092, z: -24, label: "Dairy Bar Scoop" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 30000,
  maxScore: 3000,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#f4efe6");
    scene.add(new THREE.HemisphereLight("#ffffff", "#9aa6ad", 1.6));
    const key = new THREE.DirectionalLight("#fff", 1.3); key.position.set(2, 5, 4); scene.add(key);
    // counter + back wall with the Dairy Bar's red stripe
    const counter = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 1.6), new THREE.MeshStandardMaterial({ color: "#d8dde0", roughness: 0.35, metalness: 0.25 }));
    counter.position.set(0, 0.5, 0); scene.add(counter);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), new THREE.MeshStandardMaterial({ color: "#efe7da", roughness: 1 })); wall.position.set(0, 3, -1.6); scene.add(wall);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.3), new THREE.MeshBasicMaterial({ color: "#b31b1b" })); stripe.position.set(0, 2.9, -1.59); scene.add(stripe);
    // tubs in the freezer case behind the cone (decor; flavour colours match the buttons)
    FLAVORS.forEach(([, c], i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.2, 20), new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })); m.position.set(-1.9 + i * 0.76, 1.08, -0.55); scene.add(m); });
    // cone in a holder
    const coneG = new THREE.Group(); coneG.position.set(0, 1.0, 0.25); scene.add(coneG);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.55, 18), new THREE.MeshStandardMaterial({ color: "#c99a55", roughness: 0.8 }));
    cone.rotation.x = Math.PI; cone.position.y = 0.28; coneG.add(cone);
    // scooper: always swings; shows the ball when a flavour is loaded
    const scooper = new THREE.Group(); scene.add(scooper);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 8), new THREE.MeshStandardMaterial({ color: "#9aa3aa", metalness: 0.8, roughness: 0.3 }));
    handle.position.y = 0.42; scooper.add(handle);
    const held = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14), new THREE.MeshStandardMaterial({ color: "#fff", roughness: 0.85 })); held.visible = false; scooper.add(held);
    // drop guide: dashed-looking thin column from the scooper to the stack; green when aligned
    const guideMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, depthWrite: false });
    const guide = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.012), guideMat); scene.add(guide);
    const zone = new THREE.Mesh(new THREE.RingGeometry(TOL * 0.9, TOL, 32), new THREE.MeshBasicMaterial({ color: "#3f8f5a", transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    zone.rotation.x = -Math.PI / 2; scene.add(zone);
    const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 50);

    const hud = ctx.hud;
    hud.innerHTML = `<style>
      .ds { position:absolute; inset:0; font-family:var(--sans,system-ui); color:#1e1f1b; pointer-events:none }
      .ds-card { position:absolute; background:#f8f5ee; border-radius:3px; box-shadow:0 6px 20px rgba(0,0,0,.12); padding:10px 14px }
      .ds-k { font:600 10px var(--sans); letter-spacing:.16em; color:#7a776c }
      .ds-o { font-family:var(--serif,Georgia); font-size:20px; line-height:1.3 }
      .ds-o .is-done { color:#3f8f5a; text-decoration:line-through } .ds-o .is-next { font-weight:600 } .ds-o .is-next::before { content:"› "; color:#b31b1b }
      .ds-ot { height:6px; background:#e6dfd1; margin-top:8px; border-radius:3px; overflow:hidden } .ds-ot i { display:block; height:100%; background:#1e1f1b }
      .ds-tubs { position:absolute; left:50%; bottom:16px; transform:translateX(-50%); display:grid; grid-template-columns:repeat(6, auto); gap:6px; pointer-events:auto }
      .ds-tubs button { min-width:84px; min-height:54px; border:1px solid #1e1f1b; border-radius:4px; background:#fffdf9; font:500 12px var(--sans); color:#1e1f1b; cursor:pointer; touch-action:manipulation }
      .ds-tubs button span { display:block; width:26px; height:12px; margin:0 auto 4px; border-radius:6px }
      .ds-tubs button.is-want { box-shadow:0 0 0 3px #ffd27a }
      .ds-tubs button.is-held { background:#1e1f1b; color:#fff }
      @media (max-width:700px) { .ds-tubs { grid-template-columns:repeat(3, 1fr); left:16px; right:118px; bottom:78px; transform:none } .ds-tubs button { min-width:0 } }
    </style><div class="ds">
      <div class="ds-card" style="top:16px;left:16px;border-top:3px solid #b31b1b;min-width:170px"><div class="ds-k">TICKET <span class="ds-on"></span></div><div class="ds-o"></div><div class="ds-ot"><i></i></div></div>
      <div class="ds-card" style="top:16px;right:16px;text-align:right"><div class="ds-k">SCORE · SERVED · TIME</div><div class="ds-s" style="font-family:var(--serif,Georgia);font-size:24px">0</div></div>
      <div class="ds-tubs"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    $(".ds-tubs").innerHTML = FLAVORS.map(([n, c], i) => `<button type="button" data-f="${i}"><span style="background:${c}"></span>${ctx.input.touch ? "" : `${i + 1} · `}${n}</button>`).join("");
    ctx.button("drop", "Drop", "Space");

    let t = SHIFT, score = 0, served = 0, failed = 0, lost = 0, order: number[] = [], placed: number[] = [], hold = -1, orderT = 0, orderMax = 14, done = false, tutorial = true;
    let lean = 0; // the stack leans toward off-centre drops
    const scoops: THREE.Mesh[] = [];
    const ballGeo = new THREE.SphereGeometry(0.17, 20, 14);
    const renderTicket = () => {
      $(".ds-o").innerHTML = order.map((f, i) => `<div class="${i < placed.length ? "is-done" : i === placed.length ? "is-next" : ""}">${FLAVORS[f][0]}</div>`).join("");
      $(".ds-on").textContent = `· ORDER ${served + failed + 1}`;
      const want = order[placed.length];
      hud.querySelectorAll<HTMLElement>("[data-f]").forEach((b) => { b.classList.toggle("is-want", tutorial && +b.dataset.f! === want); b.classList.toggle("is-held", +b.dataset.f! === hold); });
    };
    const newOrder = () => {
      for (const s of scoops) { coneG.remove(s); (s.material as THREE.Material).dispose(); } scoops.length = 0; placed = []; lean = 0;
      const n = tutorial ? 1 : 1 + Math.floor(ctx.rand() * Math.min(3, 1 + served / 2));
      order = Array.from({ length: n }, () => Math.floor(ctx.rand() * FLAVORS.length));
      orderMax = tutorial ? 30 : Math.max(8, 9 + n * 3 - served * 0.4); orderT = orderMax;
      renderTicket();
    };
    const pick = (f: number) => {
      if (done) return; hold = f; (held.material as THREE.MeshStandardMaterial).color.set(FLAVORS[f][1]); held.visible = true; ctx.sfx("tick");
      if (tutorial) coach(hud, f === order[0] ? "Now <b>drop</b> when the scoop is right over the cone (the ring turns green)." : `That's ${FLAVORS[f][0]}. The ticket wants <b>${FLAVORS[order[0]][0]}</b>.`);
      renderTicket();
    };
    const drop = () => {
      if (done) return;
      if (hold < 0) { ctx.sfx("tick"); pop(hud, "Pick a flavour first", "info", 50, 42); return; }
      const x = scooper.position.x - coneG.position.x, err = Math.abs(x - lean), want = order[placed.length];
      if (hold !== want || err > TOL) {
        lost++; orderT = Math.max(0, orderT - 2); ctx.sfx("bad"); flash(hud, "bad");
        pop(hud, hold !== want ? "Wrong flavour  −2 s" : "Splat!  −2 s", "bad");
        hold = -1; held.visible = false; renderTicket(); return;
      }
      const s = new THREE.Mesh(ballGeo, (held.material as THREE.Material).clone()); s.position.set(x, 0.62 + placed.length * SC, 0); coneG.add(s); scoops.push(s);
      lean = x * 0.7; placed.push(hold); hold = -1; held.visible = false;
      const pts = Math.round(40 + 60 * (1 - err / TOL)); score += pts; ctx.sfx("good");
      pop(hud, err < TOL * 0.35 ? `Perfect +${pts}` : `+${pts}`, err < TOL * 0.35 ? "gold" : "good");
      if (placed.length === order.length) {
        served++; const bonus = Math.round(80 * (orderT / orderMax)) + 40 * order.length; score += bonus; ctx.sfx("cheer"); flash(hud, "good");
        pop(hud, `Order up! +${bonus}`, "gold", 50, 30, true);
        if (tutorial) { tutorial = false; coach(hud, "Nice. Tickets get longer from here: watch the order.", 2500); }
        newOrder();
      } else renderTicket();
    };
    hud.querySelectorAll<HTMLButtonElement>("[data-f]").forEach((b) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); pick(+b.dataset.f!); }));
    const unsub = ctx.input.onPress((c) => { const m = /^(?:Digit|Numpad)([1-6])$/.exec(c); if (m) pick(+m[1] - 1); else if (c === "Space" || c === "Btn:drop" || c === "Tap" || c === "Enter") drop(); });
    newOrder();
    coach(hud, ctx.input.touch ? `Tap the <b>${FLAVORS[order[0]][0]}</b> tub below.` : `Press <kbd>${order[0] + 1}</kbd> for <b>${FLAVORS[order[0]][0]}</b> (or click its tub).`);
    let ph = 0, camDist = 3;
    const finish = () => {
      done = true; coach(hud, "");
      const final = Math.min(3000, score);
      ctx.finish({ score: final, passed: served >= 6, display: `${served} cones served`, stats: [["Served", String(served)], ["Missed scoops", String(lost)], ["Tickets expired", String(failed)]] });
    };
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        if (!tutorial) t -= dt; orderT -= dt; ph += dt * (tutorial ? 1.6 : 2.1 + served * 0.12);
        // frame the swing on any aspect (phones are tall)
        const topY = coneG.position.y + 0.62 + placed.length * SC;
        const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), lo = 0.85, hi = topY + 1.0, cy = (lo + hi) / 2 + 0.12;
        const want = Math.max((AMP + 0.4) / (tanH * camera.aspect), ((hi - lo) / 2 + 0.35) / tanH);
        camDist += (want - camDist) * Math.min(1, dt * 3);
        camera.position.set(0, cy + camDist * 0.18, coneG.position.z + camDist); camera.lookAt(0, cy, coneG.position.z);
        scooper.position.set(coneG.position.x + Math.sin(ph) * AMP, topY + 0.55, coneG.position.z);
        const x = scooper.position.x - coneG.position.x, aligned = Math.abs(x - lean) <= TOL;
        guide.position.set(scooper.position.x, (scooper.position.y + topY) / 2, coneG.position.z); guide.scale.y = scooper.position.y - topY;
        guideMat.color.set(aligned ? "#3fbf6a" : "#ffffff"); guideMat.opacity = hold >= 0 ? 0.85 : 0.25;
        zone.position.set(coneG.position.x + lean, topY - 0.14, coneG.position.z);
        (zone.material as THREE.MeshBasicMaterial).color.set(aligned ? "#3fbf6a" : "#b31b1b");
        coneG.rotation.z = Math.sin(ph * 0.7) * 0.02 * placed.length;
        ($(".ds-ot i") as HTMLElement).style.width = `${Math.max(0, orderT / orderMax) * 100}%`;
        $(".ds-s").textContent = `${Math.min(3000, score)} · ${served} · ${Math.max(0, Math.ceil(t))}s`;
        if (orderT <= 0) { failed++; ctx.sfx("bad"); flash(hud, "bad"); pop(hud, "Ticket expired", "bad"); hold = -1; held.visible = false; if (tutorial) { tutorial = false; coach(hud, "", 0); } newOrder(); }
        qa({ phase: tutorial ? "tutorial" : "play", want: order[placed.length], hold, x, lean, tol: TOL, aligned, served, t });
        if (t <= 0) finish();
      },
      dispose() { unsub(); hud.innerHTML = ""; ballGeo.dispose(); },
    };
  },
};
export default dairy;
