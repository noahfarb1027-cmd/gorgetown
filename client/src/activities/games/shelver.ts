import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";

/**
 * LIBRARY SHELVER — shelve returned books by real Library of Congress call numbers (class letters → class
 * number → Cutter as a decimal). Tap the gap where the book belongs. 90 s, combo for streaks.
 * Score ≤ 2000 (server: shelver, minDurationMs 30000).
 */
interface Book { call: string; key: (string | number)[]; color: string; h: number }
// Real LC classes and plausible subject ranges (classes are real; titles are not shown, so nothing to invent).
const CLASSES: [string, number, number][] = [["BF", 1, 990], ["DA", 1, 995], ["E", 11, 909], ["F", 1, 975], ["HB", 1, 3840], ["HD", 28, 9999], ["NA", 1, 9428], ["PR", 1, 9680], ["PS", 1, 3626], ["Q", 1, 390], ["QA", 1, 939], ["QH", 1, 705], ["SB", 1, 1110], ["TK", 1, 9971]];
const COLS = ["#7b2d26", "#2c4a6b", "#3e5c3a", "#6b5232", "#4a3d63", "#8a6d2f", "#3b3b3b", "#6e2f4f"];

function makeBook(rand: () => number): Book {
  const [cls, lo, hi] = CLASSES[Math.floor(rand() * CLASSES.length)];
  const num = lo + Math.floor(rand() * (hi - lo));
  const dec = rand() < 0.25 ? Math.floor(rand() * 9) + 1 : 0;
  const cut = String.fromCharCode(65 + Math.floor(rand() * 26)) + String(10 + Math.floor(rand() * 89));
  const year = 1950 + Math.floor(rand() * 75);
  const call = `${cls} ${num}${dec ? "." + dec : ""} .${cut} ${year}`;
  // sort key: letters, then number (with decimal), then cutter letter, then cutter digits AS A DECIMAL, then year
  return { call, key: [cls, num + dec / 10, cut[0], Number("0." + cut.slice(1)), year], color: COLS[Math.floor(rand() * COLS.length)], h: 0.22 + rand() * 0.08 };
}
function cmp(a: Book, b: Book) {
  for (let i = 0; i < a.key.length; i++) { const x = a.key[i], y = b.key[i]; if (x < y) return -1; if (x > y) return 1; }
  return 0;
}

const shelver: Activity = {
  key: "shelver",
  title: "Library Shelver",
  kicker: "URIS & MANN LIBRARIES · STUDENT JOB",
  headline: "The Return Cart Is Overflowing.",
  dek: "Shelve each book by its Library of Congress call number: class letters, then the number, then the Cutter, read as a decimal.",
  controls: [{ key: "Tap a gap / ← → + Enter", does: "Place the book" }],
  venue: { fac: "1027", marker: { x: 632, z: -168, label: "Library Shelver" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 30000,
  maxScore: 2000,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#2a2219");
    scene.add(new THREE.HemisphereLight("#ffe7c4", "#2a2219", 1.3));
    const lamp = new THREE.PointLight("#ffd9a0", 30, 12); lamp.position.set(0, 2.6, 2); scene.add(lamp);
    const wood = new THREE.MeshStandardMaterial({ color: "#6b4a2f", roughness: 0.7 });
    const shelfBoard = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.04, 0.35), wood); shelfBoard.position.y = 0.98; scene.add(shelfBoard);
    const back = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.4, 0.04), wood); back.position.set(0, 1.2, -0.2); scene.add(back);
    for (const y of [0.4, 1.6, 2.2]) { const b = shelfBoard.clone(); b.position.y = y; scene.add(b); }
    const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 50);
    camera.position.set(0, 1.25, 3.4); camera.lookAt(0, 1.15, 0);

    const shelf: Book[] = []; for (let i = 0; i < 9; i++) shelf.push(makeBook(ctx.rand)); shelf.sort(cmp);
    const meshes: THREE.Mesh[] = [];
    const spine = (b: Book) => {
      const c = document.createElement("canvas"); c.width = 64; c.height = 256; const g = c.getContext("2d")!;
      g.fillStyle = b.color; g.fillRect(0, 0, 64, 256); g.fillStyle = "#f3ead8"; g.fillRect(6, 150, 52, 94);
      g.fillStyle = "#1e1f1b"; g.font = "600 13px monospace"; g.textAlign = "center";
      b.call.split(" ").forEach((p, i) => g.fillText(p, 32, 166 + i * 19));
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    };
    const layout = () => {
      for (const m of meshes) scene.remove(m); meshes.length = 0;
      const w = 0.33, x0 = -((shelf.length - 1) * w) / 2;
      shelf.forEach((b, i) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.28, b.h * 2.6, 0.3), [wood, wood, wood, wood, new THREE.MeshStandardMaterial({ map: spine(b), roughness: 0.6 }), wood]);
        m.position.set(x0 + i * w, 1.0 + (b.h * 2.6) / 2, 0); scene.add(m); meshes.push(m);
      });
    };
    layout();
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">SCORE</div><div class="sh-s" style="font-family:var(--serif,Georgia);font-size:28px">0</div><div class="sh-c" style="font:500 12px var(--sans)"></div></div>
      <div style="position:absolute;top:16px;right:16px;background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">TIME</div><div class="sh-t" style="font-family:var(--serif,Georgia);font-size:28px">90</div></div>
      <div style="position:absolute;left:50%;bottom:24px;transform:translateX(-50%);background:#f8f5ee;border-top:3px solid #b31b1b;padding:12px 18px;border-radius:3px;text-align:center;min-width:240px">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">ON THE CART</div><div class="sh-b" style="font:600 24px monospace;margin-top:4px"></div></div>
      <div class="sh-gaps" style="position:absolute;inset:0"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let cur = makeBook(ctx.rand), score = 0, combo = 0, placed = 0, right = 0, t = 90, sel = Math.floor(shelf.length / 2), done = false;
    const v = new THREE.Vector3();
    const gapX = (i: number) => { const w = 0.33, x0 = -((shelf.length - 1) * w) / 2; return x0 + (i - 0.5) * w; };
    const drawGaps = () => {
      const box = $(".sh-gaps"); box.innerHTML = "";
      for (let i = 0; i <= shelf.length; i++) {
        v.set(gapX(i), 1.35, 0.2).project(camera);
        const b = document.createElement("button");
        b.style.cssText = `position:absolute;left:${(v.x * 0.5 + 0.5) * 100}%;top:${(-v.y * 0.5 + 0.5) * 100}%;transform:translate(-50%,-50%);width:34px;height:120px;border-radius:4px;border:2px dashed ${i === sel ? "#ffd27a" : "rgba(255,255,255,.35)"};background:${i === sel ? "rgba(255,210,122,.18)" : "transparent"};cursor:pointer`;
        b.onclick = () => place(i); box.appendChild(b);
      }
      $(".sh-b").textContent = cur.call;
    };
    const place = (i: number) => {
      if (done) return;
      const ok = (i === 0 || cmp(shelf[i - 1], cur) <= 0) && (i === shelf.length || cmp(cur, shelf[i]) <= 0);
      placed++;
      if (ok) { right++; combo++; score += 60 + 15 * Math.min(combo, 6); ctx.sfx("good"); shelf.splice(i, 0, cur); if (shelf.length > 12) shelf.splice(Math.floor(ctx.rand() * shelf.length), 1); }
      else { combo = 0; score = Math.max(0, score - 20); ctx.sfx("bad"); }
      $(".sh-s").textContent = String(Math.min(2000, score)); $(".sh-c").textContent = combo > 1 ? `Combo ×${combo}` : "";
      cur = makeBook(ctx.rand); layout(); drawGaps();
    };
    const unsub = ctx.input.onPress((c) => {
      if (c === "ArrowLeft") sel = Math.max(0, sel - 1); else if (c === "ArrowRight") sel = Math.min(shelf.length, sel + 1);
      else if (c === "Enter" || c === "Space") return place(sel);
      else return; drawGaps();
    });
    drawGaps();
    const onResize = () => drawGaps(); addEventListener("resize", onResize);
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        t -= dt; $(".sh-t").textContent = String(Math.max(0, Math.ceil(t)));
        lamp.intensity = 30 + Math.sin(t * 2) * 1.5;
        if (t <= 0) { done = true; ctx.finish({ score: Math.min(2000, score), passed: right >= 10, display: `${right} of ${placed} shelved right`, stats: [["Accuracy", placed ? `${Math.round((100 * right) / placed)}%` : "—"], ["Score", String(Math.min(2000, score))]] }); }
      },
      dispose() { unsub(); removeEventListener("resize", onResize); hud.innerHTML = ""; },
    };
  },
};
export default shelver;
