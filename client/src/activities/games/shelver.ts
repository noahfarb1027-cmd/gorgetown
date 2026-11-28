import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, flash, pop, qa } from "../fx";

/**
 * LIBRARY SHELVER — shelve returned books by real Library of Congress call numbers (class letters → class
 * number → Cutter as a decimal → year). The shelf shows a run of six spines with big, readable labels; tap the gap
 * where the cart's book belongs. Wrong answers show where it should have gone. The first two books are a tutorial
 * (the right gap glows after a miss, and the clock waits). 90 s, combo for streaks.
 * Score ≤ 2000 (server: shelver, minDurationMs 30000).
 */
interface Book { call: string; parts: string[]; key: (string | number)[]; color: string }
// Real LC classes and plausible subject ranges (classes are real; titles are not shown, so nothing to invent).
const CLASSES: [string, number, number][] = [["BF", 1, 990], ["DA", 1, 995], ["E", 11, 909], ["F", 1, 975], ["HB", 1, 3840], ["HD", 28, 9999], ["NA", 1, 9428], ["PR", 1, 9680], ["PS", 1, 3626], ["Q", 1, 390], ["QA", 1, 939], ["QH", 1, 705], ["SB", 1, 1110], ["TK", 1, 9971]];
const COLS = ["#7b2d26", "#2c4a6b", "#3e5c3a", "#6b5232", "#4a3d63", "#8a6d2f", "#3b3b3b", "#6e2f4f"];
const TIME = 90, TUTORIAL = 2;

function makeBook(rand: () => number, near?: Book): Book {
  // after the tutorial, half the books share a class with a shelf neighbour so the number / Cutter matters
  const [cls, lo, hi] = near && rand() < 0.5 ? (CLASSES.find((c) => c[0] === near.key[0]) ?? CLASSES[0]) : CLASSES[Math.floor(rand() * CLASSES.length)];
  const num = near && near.key[0] === cls && rand() < 0.4 ? Math.floor(near.key[1] as number) : lo + Math.floor(rand() * (hi - lo));
  const dec = rand() < 0.25 ? Math.floor(rand() * 9) + 1 : 0;
  const cut = String.fromCharCode(65 + Math.floor(rand() * 26)) + String(10 + Math.floor(rand() * 89));
  const year = 1950 + Math.floor(rand() * 75);
  const parts = [cls, `${num}${dec ? "." + dec : ""}`, `.${cut}`, String(year)];
  // sort key: letters, then number (with decimal), then cutter letter, then cutter digits AS A DECIMAL, then year
  return { call: parts.join(" "), parts, key: [cls, num + dec / 10, cut[0], Number("0." + cut.slice(1)), year], color: COLS[Math.floor(rand() * COLS.length)] };
}
function cmp(a: Book, b: Book) {
  for (let i = 0; i < a.key.length; i++) { const x = a.key[i], y = b.key[i]; if (x < y) return -1; if (x > y) return 1; }
  return 0;
}
const KEYNAME = ["class letters", "class number", "Cutter letter", "Cutter number (read as a decimal)", "year"];
/** Which part of the call number decides a vs b (for the explanation after a miss). */
const decider = (a: Book, b: Book) => { for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return i; return 4; };

const shelver: Activity = {
  key: "shelver",
  title: "Library Shelver",
  kicker: "URIS & MANN LIBRARIES · STUDENT JOB",
  headline: "The Return Cart Is Overflowing.",
  dek: "Shelve each book by its Library of Congress call number: class letters, then the number, then the Cutter, read as a decimal.",
  goal: "Shelve 10 books correctly in 90 seconds. Compare letters first, then the number, then the Cutter as a decimal (.B2 comes after .B18).",
  controls: [{ key: "Tap a gap", does: "Put the cart's book there" }, { key: "← → + Enter", does: "Choose a gap, shelve" }],
  venue: { fac: "1027", marker: { x: 603, z: -186, label: "Library Shelver" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 30000,
  maxScore: 2000,

  start(ctx: ActivityContext): ActivityRun {
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#2a2219");
    scene.add(new THREE.HemisphereLight("#ffe7c4", "#2a2219", 1.3));
    const lamp = new THREE.PointLight("#ffd9a0", 30, 12); lamp.position.set(0, 2.6, 2); scene.add(lamp);
    const wood = new THREE.MeshStandardMaterial({ color: "#6b4a2f", roughness: 0.7 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(8, 4, 0.04), wood); back.position.set(0, 1.2, -0.2); scene.add(back);
    for (const y of [-0.2, 0.4, 1.0, 1.6, 2.2, 2.8]) { const b = new THREE.Mesh(new THREE.BoxGeometry(8, 0.04, 0.35), wood); b.position.y = y; scene.add(b); }
    // decorative books on the other shelves
    const deco = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1, 0.26), new THREE.MeshStandardMaterial({ color: "#fff", roughness: 0.8 }), 240);
    { const M = new THREE.Matrix4(), c = new THREE.Color(); let k = 0; for (const y of [-0.2, 0.4, 1.6, 2.2]) for (let x = -3.9; x < 3.9 && k < 240; x += 0.115) { const h = 0.32 + ((k * 37) % 13) / 60; M.makeScale(1, h, 1).setPosition(x, y + 0.02 + h / 2, 0); deco.setMatrixAt(k, M); deco.setColorAt(k, c.set(COLS[(k * 7) % COLS.length]).multiplyScalar(0.7)); k++; } deco.count = k; }
    scene.add(deco);
    const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 50);
    camera.position.set(0, 1.25, 3.0); camera.lookAt(0, 1.2, 0);

    const R = ctx.rand;
    const RUN = innerWidth < 480 ? 5 : 6; // spines on the shelf: five fit a phone with readable labels
    let shelf: Book[] = [];
    const freshShelf = () => { shelf = Array.from({ length: RUN }, () => makeBook(R)).sort(cmp); };
    freshShelf();
    const hud = ctx.hud;
    hud.innerHTML = `<style>
      .sh { position:absolute; inset:0; font-family:var(--sans,system-ui); color:#1e1f1b; pointer-events:none }
      .sh-card { position:absolute; background:#f3efe7; padding:10px 14px; border-radius:3px }
      .sh-k { font:600 10px var(--sans); letter-spacing:.16em; color:#7a776c }
      .sh-n { font-family:var(--serif,Georgia); font-size:28px }
      .sh-row { position:absolute; left:50%; top:46%; transform:translate(-50%,-50%); display:flex; align-items:flex-end; pointer-events:auto; max-width:calc(100vw - 12px) }
      .sh-book { width:clamp(44px, 10vw, 84px); height:clamp(170px, 30vh, 250px); border-radius:3px 3px 1px 1px; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; padding-bottom:10px; box-shadow:inset -6px 0 0 rgba(0,0,0,.18), 0 6px 14px rgba(0,0,0,.35); transition:transform .2s }
      .sh-book.is-new { animation: sh-in .35s cubic-bezier(.3,1.5,.5,1) }
      @keyframes sh-in { from { transform:translateY(-40px) scale(1.1); opacity:0 } }
      .sh-lab { width:86%; background:#f3ead8; border-radius:2px; padding:4px 0; font:600 clamp(11px, 1.6vw, 15px)/1.35 ui-monospace,monospace; text-align:center; color:#1e1f1b }
      .sh-lab span { display:block; white-space:nowrap }
      .sh-gap { flex:none; width:clamp(18px, 3.2vw, 34px); height:clamp(170px, 30vh, 250px); margin:0 2px; border:2px dashed rgba(255,255,255,.35); border-radius:4px; background:transparent; cursor:pointer; padding:0; touch-action:manipulation }
      .sh-gap.is-sel { border-color:#ffd27a; background:rgba(255,210,122,.2) }
      .sh-gap.is-hint { border-color:#3fbf6a; background:rgba(63,191,106,.3); border-style:solid }
      .sh-gap.is-wrong { border-color:#e0563f; background:rgba(224,86,63,.3) }
      .sh-cart { position:absolute; left:50%; bottom:calc(20px + var(--sab,0px)); transform:translateX(-50%); background:#f8f5ee; border-top:3px solid #b31b1b; padding:10px 16px; border-radius:3px; text-align:center; min-width:220px }
      .sh-cart b { display:block; font:600 clamp(20px, 5vw, 26px) ui-monospace,monospace; margin-top:4px; white-space:nowrap }
      .sh-cart b u { text-decoration:none; background:#ffd27a; border-radius:2px; padding:0 2px }
    </style><div class="sh">
      <div class="sh-card" style="top:16px;left:16px"><div class="sh-k">SCORE</div><div class="sh-n sh-s">0</div><div class="sh-c" style="font:500 12px var(--sans);min-height:15px"></div></div>
      <div class="sh-card" style="top:16px;right:16px;text-align:right"><div class="sh-k">SHELVED · TIME</div><div class="sh-n sh-t">0 · ${TIME}</div></div>
      <div class="sh-row"></div>
      <div class="sh-cart"><div class="sh-k">ON THE CART</div><b class="sh-b"></b></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let el = 0, cur = makeBook(R), score = 0, combo = 0, placed = 0, right = 0, t = TIME, sel = Math.floor(RUN / 2), done = false, lock = 0, hint = -1, wrong = -1, fresh = -1;
    const correctGap = () => { let i = 0; while (i < shelf.length && cmp(shelf[i], cur) <= 0) i++; return i; };
    const draw = () => {
      const row = $(".sh-row"); row.innerHTML = "";
      for (let i = 0; i <= shelf.length; i++) {
        const g = document.createElement("button"); g.type = "button"; g.className = `sh-gap${i === sel && !ctx.input.touch ? " is-sel" : ""}${i === hint ? " is-hint" : ""}${i === wrong ? " is-wrong" : ""}`; g.dataset.gap = String(i);
        g.setAttribute("aria-label", `Gap ${i + 1}`);
        g.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); place(i); });
        row.appendChild(g);
        if (i < shelf.length) {
          const b = shelf[i], d = document.createElement("div"); d.className = `sh-book${i === fresh ? " is-new" : ""}`; d.style.background = b.color;
          d.innerHTML = `<div class="sh-lab">${b.parts.map((p) => `<span>${p}</span>`).join("")}</div>`; row.appendChild(d);
        }
      }
      $(".sh-b").textContent = cur.call;
    };
    const place = (i: number) => {
      if (done || lock > 0) return;
      const want = correctGap(), ok = i === want, tut = placed < TUTORIAL;
      placed++;
      if (ok) {
        right++; combo++; const pts = 60 + 15 * Math.min(combo, 6); score += pts; ctx.sfx("good"); flash(hud, "good");
        pop(hud, `+${pts}${combo > 1 ? ` ×${combo}` : ""}`, "gold", 50, 20);
        shelf.splice(i, 0, cur); fresh = i;
        if (shelf.length > RUN) { const drop = i < RUN / 2 ? shelf.length - 1 : 0; shelf.splice(drop, 1); if (drop === 0) fresh--; }
        if (tut) coach(hud, placed === TUTORIAL ? "Tutorial done: the clock is running. Go!" : "Right! Letters first, then the number, then the Cutter as a decimal.", 2400);
        hint = -1; wrong = -1; lock = 0.25;
      } else {
        combo = 0; score = Math.max(0, score - 20); ctx.sfx("bad"); flash(hud, "bad");
        const nb = shelf[Math.min(want, shelf.length - 1)], why = KEYNAME[decider(cur, nb)];
        pop(hud, "Not there", "bad", 50, 20);
        coach(hud, `It goes in the <b>green</b> gap: compare the <b>${why}</b>.`, 2600);
        hint = want; wrong = i; lock = 1.3; fresh = -1;
      }
      $(".sh-s").textContent = String(Math.min(2000, score)); $(".sh-c").textContent = combo > 1 ? `Combo ×${combo}` : "";
      if (ok) next(); else draw();
    };
    const next = () => {
      // keep the run interesting: sometimes a fresh shelf section, and the next book often lands near a neighbour
      if (placed > 0 && placed % 5 === 0) freshShelf();
      cur = makeBook(R, placed >= TUTORIAL ? shelf[Math.floor(R() * shelf.length)] : undefined); sel = Math.min(sel, shelf.length); draw();
    };
    const unsub = ctx.input.onPress((c) => {
      if (c === "ArrowLeft" || c === "KeyA") sel = Math.max(0, sel - 1); else if (c === "ArrowRight" || c === "KeyD") sel = Math.min(shelf.length, sel + 1);
      else if (c === "Enter" || c === "Space") return place(sel);
      else return; draw();
    });
    draw();
    coach(hud, ctx.input.touch ? "Tap the dashed gap where the cart's book belongs. Start with the <b>letters</b>." : "Click the dashed gap where the cart's book belongs (or <kbd>←</kbd><kbd>→</kbd> + <kbd>Enter</kbd>). Start with the <b>letters</b>.");
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        if (lock > 0 && (lock -= dt) <= 0) { if (hint >= 0) { hint = -1; wrong = -1; next(); } }
        el += dt; if (placed >= TUTORIAL || el > 20) t -= dt;
        $(".sh-t").textContent = `${right} · ${Math.max(0, Math.ceil(t))}`;
        lamp.intensity = 30 + Math.sin(t * 2) * 1.5;
        qa({ want: correctGap(), sel, n: shelf.length, lock: lock > 0, placed, right, t });
        if (t <= 0) { done = true; coach(hud, ""); ctx.finish({ score: Math.min(2000, score), passed: right >= 10, display: `${right} of ${placed} shelved right`, stats: [["Shelved", String(right)], ["Accuracy", placed ? `${Math.round((100 * right) / placed)}%` : "—"], ["Score", String(Math.min(2000, score))]] }); }
      },
      dispose() { unsub(); hud.innerHTML = ""; },
    };
  },
};
export default shelver;
