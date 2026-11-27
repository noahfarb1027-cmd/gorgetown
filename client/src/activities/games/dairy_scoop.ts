import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";

/**
 * DAIRY BAR SCOOP — fill cone orders: pick the right flavour, then drop each scoop onto the swaying stack in
 * time. Orders speed up. Off-centre drops wobble; too far off and the scoop falls (order fails).
 * Score ≤ 3000 (server: dairy_scoop). Flavours are generic (no claims about the real menu).
 */
const FLAVORS: [string, string][] = [["Vanilla", "#f3e6c4"], ["Chocolate", "#5b3a26"], ["Strawberry", "#f0a3a8"], ["Mint chip", "#bfe6cf"], ["Coffee", "#a37b57"], ["Black raspberry", "#6d2f52"]];

const dairy: Activity = {
  key: "dairy_scoop",
  title: "Dairy Bar Scoop",
  kicker: "STOCKING HALL · THE DAIRY BAR",
  headline: "The Line Is Out the Door.",
  dek: "Cornell's own dairy makes the ice cream; you make the cones. Right flavours, right order, perfectly stacked.",
  controls: [{ key: "1–6 / tap a tub", does: "Pick flavour" }, { key: "Space / tap", does: "Drop the scoop" }],
  venue: { fac: "1041A", marker: { x: 1092, z: -24, label: "Dairy Bar Scoop" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 30000,
  maxScore: 3000,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#eef3f5");
    scene.add(new THREE.HemisphereLight("#ffffff", "#9aa6ad", 1.7));
    const key = new THREE.DirectionalLight("#fff", 1.2); key.position.set(2, 5, 4); scene.add(key);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(6, 1, 1.4), new THREE.MeshStandardMaterial({ color: "#d8dde0", roughness: 0.4, metalness: 0.2 }));
    counter.position.set(0, 0.5, 0); scene.add(counter);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 18), new THREE.MeshStandardMaterial({ color: "#c99a55", roughness: 0.8 }));
    cone.rotation.x = Math.PI; const coneG = new THREE.Group(); coneG.add(cone); cone.position.y = 0.25; coneG.position.set(0, 1.0, 0.2); scene.add(coneG);
    const tubs: THREE.Mesh[] = FLAVORS.map(([, c], i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.18, 20), new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 })); m.position.set(-1.9 + i * 0.76, 1.05, -0.35); scene.add(m); return m; });
    const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 50); camera.position.set(0, 2.3, 3.2); camera.lookAt(0, 1.3, 0);
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;font-family:var(--sans,system-ui);color:#1e1f1b;pointer-events:none">
      <div style="position:absolute;top:16px;left:16px;background:#f8f5ee;border-top:3px solid #b31b1b;padding:10px 14px;border-radius:3px;min-width:190px">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">ORDER</div><div class="ds-o" style="font-family:var(--serif,Georgia);font-size:20px;line-height:1.25"></div><div class="ds-ot" style="height:5px;background:#e6dfd1;margin-top:8px;border-radius:3px;overflow:hidden"><i style="display:block;height:100%;background:#1e1f1b"></i></div></div>
      <div style="position:absolute;top:16px;right:16px;background:#f3efe7;padding:10px 14px;border-radius:3px;text-align:right"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">SCORE · TIME</div><div class="ds-s" style="font-family:var(--serif,Georgia);font-size:24px">0</div></div>
      <div class="ds-tubs" style="position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:6px;pointer-events:auto"></div>
      <div class="ds-msg" style="position:absolute;top:30%;width:100%;text-align:center;font-family:var(--serif,Georgia);font-size:40px;color:#1e1f1b"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    $(".ds-tubs").innerHTML = FLAVORS.map(([n, c], i) => `<button data-f="${i}" style="min-width:84px;min-height:52px;border:1px solid #1e1f1b;border-radius:3px;background:#fffdf9;font:500 12px var(--sans);cursor:pointer"><span style="display:block;width:22px;height:10px;margin:0 auto 4px;background:${c};border-radius:5px"></span>${i + 1} · ${n}</button>`).join("");
    ctx.button("drop", "Drop", "Space");

    let t = 75, score = 0, served = 0, failed = 0, order: number[] = [], placed: number[] = [], hold = -1, orderT = 0, orderMax = 14, done = false;
    let offset = 0; // horizontal wobble offset of the stack top
    const scoops: THREE.Mesh[] = [];
    const held = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 14), new THREE.MeshStandardMaterial({ color: "#fff", roughness: 0.85 })); held.visible = false; scene.add(held);
    const newOrder = () => {
      for (const s of scoops) coneG.remove(s); scoops.length = 0; placed = []; offset = 0;
      const n = 1 + Math.floor(ctx.rand() * Math.min(3, 1 + served / 3));
      order = Array.from({ length: n }, () => Math.floor(ctx.rand() * FLAVORS.length));
      orderMax = Math.max(7, 14 - served * 0.6); orderT = orderMax;
      $(".ds-o").innerHTML = order.map((f, i) => `${i + 1}. ${FLAVORS[f][0]}`).join("<br>");
    };
    const pick = (f: number) => { if (done) return; hold = f; (held.material as THREE.MeshStandardMaterial).color.set(FLAVORS[f][1]); held.visible = true; ctx.sfx("tick"); };
    const drop = () => {
      if (done || hold < 0) return;
      const x = held.position.x - coneG.position.x; // horizontal error
      const err = Math.abs(x - offset);
      const want = order[placed.length];
      if (err > 0.16 || hold !== want) { failed++; ctx.sfx("bad"); $(".ds-msg").textContent = hold !== want ? "Wrong flavour!" : "Splat."; setTimeout(() => ($(".ds-msg").textContent = ""), 800); hold = -1; held.visible = false; newOrder(); return; }
      const s = new THREE.Mesh(held.geometry, (held.material as THREE.Material).clone()); s.position.set(x, 0.5 + placed.length * 0.26, 0); coneG.add(s); scoops.push(s);
      offset = x * 0.8; placed.push(hold); hold = -1; held.visible = false; score += Math.round(40 + 60 * (1 - err / 0.16)); ctx.sfx("good");
      if (placed.length === order.length) { served++; score += Math.round(80 * (orderT / orderMax)) + 40 * order.length; ctx.sfx("cheer"); $(".ds-msg").textContent = "Order up!"; setTimeout(() => ($(".ds-msg").textContent = ""), 700); newOrder(); }
    };
    hud.querySelectorAll<HTMLButtonElement>("[data-f]").forEach((b) => (b.onclick = () => pick(+b.dataset.f!)));
    const unsub = ctx.input.onPress((c) => { const m = /^Digit([1-6])$/.exec(c); if (m) pick(+m[1] - 1); else if (c === "Space" || c === "Btn:drop" || c === "Tap") drop(); });
    newOrder();
    let ph = 0;
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        t -= dt; orderT -= dt; ph += dt * (2 + served * 0.15);
        held.position.set(coneG.position.x + Math.sin(ph) * 0.45, coneG.position.y + 0.55 + placed.length * 0.26 + 0.45, 0.2);
        coneG.rotation.z = Math.sin(ph * 0.7) * 0.03 * placed.length;
        tubs.forEach((m, i) => (m.position.y = 1.05 + (i === hold ? 0.06 : 0)));
        ($(".ds-ot i") as HTMLElement).style.width = `${Math.max(0, orderT / orderMax) * 100}%`;
        $(".ds-s").textContent = `${Math.min(3000, score)} · ${Math.max(0, Math.ceil(t))}s`;
        if (orderT <= 0) { failed++; ctx.sfx("bad"); newOrder(); }
        if (t <= 0) { done = true; ctx.finish({ score: Math.min(3000, score), passed: served >= 6, display: `${served} cones served`, stats: [["Served", String(served)], ["Dropped / missed", String(failed)], ["Score", String(Math.min(3000, score))]] }); }
      },
      dispose() { unsub(); hud.innerHTML = ""; },
    };
  },
};
export default dairy;
