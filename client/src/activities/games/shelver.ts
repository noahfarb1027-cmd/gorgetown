import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, flash, pop, qa } from "../fx";

/**
 * LIBRARY SHELVER — shelve returned books by real Library of Congress call numbers. LC order is three steps:
 *   ① class letters A→Z like a dictionary (Q < QA < QH)  ② the class number as a WHOLE number (QA 9 < QA 76 < QA 100)
 *   ③ the Cutter (".B18") read as a DECIMAL (.B18 = B 0.18 < .B2 = B 0.2).
 * The game teaches them one at a time: a free practice book (answer shown, no clock), then books 1–3 where only the
 * letters differ, then shelves where the letters match and the number decides, then Cutters. A persistent rule strip
 * shows the steps in play, the cart's call number rides above the selected gap so it can be read against both
 * neighbours, and a miss says exactly why ("QA 76 goes after QA 9: same letters, 9 is less than 76") before the
 * book slides into its right place. Scoring: 60 + 15 × combo (max ×6) per book, −20 per miss; pass = 10 right in 90 s.
 * Score ≤ 2000 (server: shelver, minDurationMs 30000). The difficulty ramp is modelled in scripts/qa/shelver_model.cjs.
 *
 * Rendering note: the shelf row is rebuilt (build) only when the shelf or the cart's book changes; selection / hint
 * changes only toggle classes (paint). A just-shelved book gets the one-shot drop-in class exactly once — rebuilding
 * the row on every arrow key used to replay that animation, so the last book "popped in" again on every move.
 */
interface Book { id: number; parts: string[]; call: string; key: [string, number, string, number]; color: string }
// Real LC classes and plausible subject ranges (classes are real; titles are not shown, so nothing to invent).
const CLASSES: [string, number, number][] = [["BF", 1, 990], ["DA", 1, 995], ["E", 11, 909], ["F", 1, 975], ["HB", 1, 3840], ["HD", 28, 9999], ["NA", 1, 9428], ["PR", 1, 9680], ["PS", 1, 3626], ["Q", 1, 390], ["QA", 1, 939], ["QH", 1, 705], ["SB", 1, 1110], ["TK", 1, 9971]];
const COLS = ["#7b2d26", "#2c4a6b", "#3e5c3a", "#6b5232", "#4a3d63", "#8a6d2f", "#3b3b3b", "#6e2f4f"];
const CUTL = "ABCDEFGHJKLMNPRSTW"; // Cutter letters, minus I and O (they read as 1 and 0 on a spine)
const TIME = 90, PASS = 10;
/** Difficulty ramp: level by books shelved right. 0 = only the letters differ, 1 = same letters, the number decides, 2 = Cutters. */
const LEVEL_AT = [0, 3, 6];
const levelFor = (right: number) => (right >= LEVEL_AT[2] ? 2 : right >= LEVEL_AT[1] ? 1 : 0);

let uid = 0;
const pickOf = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)];
const classOf = (cls: string) => CLASSES.find((c) => c[0] === cls) ?? CLASSES[0];
/** A class number of a random digit count (1, 2, 3 or 4 digits) so "whole number, not digit by digit" matters. */
function pickNum(r: () => number, lo: number, hi: number) {
  const mags = ([[1, 9], [10, 99], [100, 999], [1000, 9999]] as const).filter(([a, b]) => a <= hi && b >= lo);
  const [a, b] = pickOf(r, [...mags]); const L = Math.max(a, lo), H = Math.min(b, hi);
  return L + Math.floor(r() * (H - L + 1));
}
/** Cutter digits: 1 or 2 digits, never ending in 0 (.B20 would equal .B2 as a decimal). */
const cutDigits = (r: () => number) => (r() < 0.45 ? String(1 + Math.floor(r() * 9)) : String(1 + Math.floor(r() * 9)) + String(1 + Math.floor(r() * 9)));
function mk(r: () => number, cls: string, num: number, cut: string | null): Book {
  const parts = [cls, String(num)]; if (cut) parts.push("." + cut);
  return { id: ++uid, parts, call: parts.join(" "), key: [cls, num, cut ? cut[0] : "", cut ? Number("0." + cut.slice(1)) : 0], color: pickOf(r, COLS) };
}
function cmp(a: Book, b: Book) {
  for (let i = 0; i < 4; i++) { const x = a.key[i], y = b.key[i]; if (x < y) return -1; if (x > y) return 1; }
  return 0;
}
/** Which step decides a vs b: 0 letters, 1 number, 2 Cutter letter, 3 Cutter decimal. */
const decider = (a: Book, b: Book) => { for (let i = 0; i < 4; i++) if (a.key[i] !== b.key[i]) return i; return 3; };

function shelfFor(r: () => number, lvl: number, n: number): Book[] {
  const out: Book[] = [], dup = (b: Book) => out.some((o) => cmp(o, b) === 0);
  if (lvl === 0) {
    const cs = [...CLASSES].sort(() => r() - 0.5).slice(0, n);
    for (const c of cs) out.push(mk(r, c[0], pickNum(r, c[1], c[2]), null));
  } else if (lvl === 1) {
    const cs = [...CLASSES].sort(() => r() - 0.5).slice(0, 2);
    for (let k = 0; out.length < n && k < 200; k++) { const c = pickOf(r, cs), b = mk(r, c[0], pickNum(r, c[1], c[2]), null); if (!dup(b)) out.push(b); }
  } else {
    const c = pickOf(r, CLASSES), nums = [pickNum(r, c[1], c[2]), pickNum(r, c[1], c[2])];
    for (let k = 0; out.length < n && k < 200; k++) { const b = mk(r, c[0], pickOf(r, nums), pickOf(r, [...CUTL]) + cutDigits(r)); if (!dup(b)) out.push(b); }
  }
  return out.sort(cmp);
}
function cartFor(r: () => number, lvl: number, shelf: Book[]): Book {
  for (let k = 0; k < 80; k++) {
    let b: Book;
    if (lvl === 0) { // a class not on the shelf: only the letters decide
      const free = CLASSES.filter((c) => !shelf.some((s) => s.key[0] === c[0])), c = pickOf(r, free.length ? free : CLASSES);
      b = mk(r, c[0], pickNum(r, c[1], c[2]), null);
    } else if (lvl === 1) { // same letters as a shelf book: the number decides
      const c = classOf(pickOf(r, shelf).key[0]); b = mk(r, c[0], pickNum(r, c[1], c[2]), null);
    } else { // same letters (often the same number, sometimes the same Cutter letter): the Cutter decides
      const nb = pickOf(r, shelf), c = classOf(nb.key[0]);
      b = mk(r, c[0], r() < 0.7 ? nb.key[1] : pickNum(r, c[1], c[2]), (nb.key[2] && r() < 0.5 ? nb.key[2] : pickOf(r, [...CUTL])) + cutDigits(r));
    }
    if (!shelf.some((s) => cmp(s, b) === 0)) return b;
  }
  const c = CLASSES[0]; return mk(r, c[0], 1 + Math.floor(r() * 990), null);
}
const cutOf = (b: Book) => b.parts[2] ?? "";
/** Why `lo` sorts before `hi`, in plain words. */
function reason(lo: Book, hi: Book) {
  const d = decider(lo, hi);
  if (d === 0) return hi.key[0].startsWith(lo.key[0]) ? `letters first, like a dictionary: <b>${lo.key[0]}</b> before <b>${hi.key[0]}</b>` : `letters first, A to Z: <b>${lo.key[0]}</b> before <b>${hi.key[0]}</b>`;
  if (d === 1) return `same letters, so compare the numbers: <b>${lo.key[1]}</b> is less than <b>${hi.key[1]}</b>`;
  if (d === 2) return `same letters and number, so compare the Cutter letter: <b>${cutOf(lo)}</b> before <b>${cutOf(hi)}</b>`;
  return `the Cutter is a decimal: <b>${cutOf(lo)}</b> (${lo.key[2]} ${lo.key[3]}) is less than <b>${cutOf(hi)}</b> (${hi.key[2]} ${hi.key[3]})`;
}
const reducedMotion = () => {
  try { const s = JSON.parse(localStorage.getItem("gt_cam") ?? "null"); if (s?.reduce === "on") return true; if (s?.reduce === "off") return false; } catch { /* default */ }
  try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};
const RULES = [
  ["Letters A→Z", "Q · QA · QH"],
  ["Then the number", "QA 9 · QA 76 · QA 100"],
  ["Then the Cutter, as a decimal", ".B18 · .B2 · .C1"],
];
const LEVEL_MSG = [
  "",
  "New shelf! The <b>letters match</b> now, so compare the <b>numbers</b> as whole numbers: QA 9 → QA 76 → QA 100.",
  "New shelf: <b>Cutters</b>! Same letters and number? Read the Cutter as a decimal: <b>.B18</b> (B 0.18) comes before <b>.B2</b> (B 0.2).",
];

const shelver: Activity = {
  key: "shelver",
  title: "Library Shelver",
  kicker: "URIS & MANN LIBRARIES · STUDENT JOB",
  headline: "The Return Cart Is Overflowing.",
  dek: "Put each book in the gap where its call number fits. Compare letters A to Z first (Q → QA → QH), then the number as a whole number (QA 9 → QA 76 → QA 100), then the Cutter as a decimal (.B18 → .B2).",
  goal: "Shelve 10 books right in 90 seconds. A free practice book comes first; then the shelf adds one rule at a time.",
  controls: [{ key: "Tap a gap", does: "Shelve the cart's book there (mouse or touch)" }, { key: "← / →", does: "Move the yellow marker between gaps" }, { key: "Enter / Space", does: "Shelve the book at the marker" }],
  venue: { fac: "1027", marker: { x: 603, z: -186, label: "Library Shelver" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 15000,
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

    const R = ctx.rand, touch = ctx.input.touch, still = reducedMotion();
    const RUN = innerWidth < 480 ? 5 : 6; // spines on the shelf: five fit a phone with readable labels
    let lvl = 0, shelf = shelfFor(R, 0, RUN);
    const hud = ctx.hud;
    hud.innerHTML = `<style>
      .sh { position:absolute; inset:0; font-family:var(--sans,system-ui); color:#1e1f1b; pointer-events:none }
      .sh-card { position:absolute; background:#f3efe7; padding:10px 14px; border-radius:3px }
      .sh-k { font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans); letter-spacing:.16em; color:#7a776c }
      .sh-n { font-family:var(--serif,Georgia); font-size:calc(28px * var(--ts, 1)) }
      .sh-row { position:absolute; left:50%; top:47%; transform:translate(-50%,-50%); display:flex; align-items:flex-end; pointer-events:auto; max-width:calc(100vw - 12px) }
      .sh-book { width:clamp(46px, 10vw, 84px); height:clamp(170px, 30vh, 250px); border-radius:3px 3px 1px 1px; display:flex; flex-direction:column; justify-content:flex-end; align-items:center; padding-bottom:10px; box-shadow:inset -6px 0 0 rgba(0,0,0,.18), 0 6px 14px rgba(0,0,0,.35); pointer-events:none }
      .sh-book.is-new { animation: sh-in .35s cubic-bezier(.3,1.5,.5,1) both }
      .sh-book.is-new .sh-lab { box-shadow:0 0 0 3px #3fbf6a }
      @keyframes sh-in { from { transform:translateY(-40px) scale(1.1); opacity:0 } }
      .sh-lab { width:90%; background:#f3ead8; border-radius:2px; padding:4px 0; font:700 clamp(13px, 1.9vw, 18px)/1.35 ui-monospace,monospace; text-align:center; color:#1e1f1b; transition:box-shadow 1.2s }
      .sh-lab span { display:block; white-space:nowrap }
      .sh-gap { position:relative; flex:none; width:clamp(18px, 3.2vw, 34px); height:clamp(170px, 30vh, 250px); margin:0 2px; border:2px dashed rgba(255,255,255,.45); border-radius:4px; background:transparent; cursor:pointer; padding:0; touch-action:manipulation }
      .sh-gap::after { content:""; position:absolute; inset:-24px -12px } /* a fat tap target that reaches over the spines */
      .sh-gap.is-sel { border-color:#ffd27a; border-style:solid; background:rgba(255,210,122,.28) }
      .sh-gap.is-hint { border-color:#3fbf6a; background:rgba(63,191,106,.35); border-style:solid }
      .sh-gap.is-wrong { border-color:#e0563f; background:rgba(224,86,63,.35) }
      .sh-tag { position:absolute; left:50%; bottom:calc(100% + 6px); transform:translateX(-50%); padding:3px 7px; border-radius:3px; background:#ffd27a; color:#1e1f1b; font:700 calc(14px * var(--ts, 1)) ui-monospace,monospace; white-space:nowrap; box-shadow:0 2px 8px rgba(0,0,0,.4) }
      .sh-tag::after { content:""; position:absolute; left:50%; top:100%; margin-left:-6px; border:6px solid transparent; border-top-color:#ffd27a }
      .is-hint > .sh-tag { background:#3fbf6a; color:#fff } .is-hint > .sh-tag::after { border-top-color:#3fbf6a }
      .sh-foot { position:absolute; left:50%; bottom:calc(14px + var(--sab,0px)); transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:8px; width:min(640px, calc(100vw - 32px)) }
      .sh-rules { display:flex; flex-wrap:wrap; justify-content:center; gap:6px }
      .sh-rule { background:rgba(20,21,18,.82); color:#cfcabd; border-radius:3px; padding:4px 8px; font:500 calc(12px * var(--ts, 1))/1.3 var(--sans); white-space:nowrap }
      .sh-rule i { font-style:normal; font-family:ui-monospace,monospace; color:#fff; margin-left:6px }
      .sh-rule.is-on { background:#f8f5ee; color:#1e1f1b; box-shadow:inset 3px 0 0 #b31b1b } .sh-rule.is-on i { color:#1e1f1b }
      .sh-rule.is-off { opacity:.45 }
      .sh-cart { background:#f8f5ee; border-top:3px solid #b31b1b; padding:8px 16px 8px; border-radius:3px; text-align:center; min-width:240px }
      .sh-cart b { display:block; font:700 clamp(24px, 6vw, 30px) ui-monospace,monospace; margin-top:2px; white-space:nowrap }
      .sh-keys { margin-top:4px; font:500 calc(12px * var(--ts, 1)) var(--sans); color:#55534b }
      .sh-keys kbd { display:inline-block; min-width:18px; padding:0 5px; margin:0 1px; border:1px solid #c9c2b2; border-bottom-width:2px; border-radius:3px; background:#ece6da; font:600 calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans); text-align:center }
      .sh.is-still .sh-book, .sh.is-still .sh-lab { animation:none !important; transition:none !important }
      @media (prefers-reduced-motion: reduce) { .sh-book.is-new { animation:none } .sh-lab { transition:none } }
      @media (max-height: 520px) { .sh-rules { display:none } }
    </style><div class="sh${still ? " is-still" : ""}">
      <div class="sh-card" style="top:16px;left:16px"><div class="sh-k">SCORE</div><div class="sh-n sh-s">0</div><div class="sh-c" style="font:500 calc(12px * var(--ts, 1)) var(--sans);min-height:15px"></div></div>
      <div class="sh-card" style="top:16px;right:16px;text-align:right"><div class="sh-k sh-tk">SHELVED · TIME</div><div class="sh-n sh-t">0/${PASS} · ${TIME}</div></div>
      <div class="sh-row"></div>
      <div class="sh-foot"><div class="sh-rules"></div>
        <div class="sh-cart"><div class="sh-k">ON THE CART · FIND WHERE IT FITS</div><b class="sh-b"></b>
          <div class="sh-keys">${touch ? "Tap the gap where it belongs" : "<kbd>←</kbd><kbd>→</kbd> move marker · <kbd>Enter</kbd> shelve · or click a gap"}</div></div></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let el = 0, cur = cartFor(R, 0, shelf), score = 0, combo = 0, placed = 0, right = 0, t = TIME, sel = Math.floor(RUN / 2), done = false;
    let lock = 0, hint = -1, wrong = -1, fresh = -1, practice = true, grace = 0;
    /** The one gap where the cart's book fits (shelf books and the cart's book are all distinct). */
    const correctGap = () => { let i = 0; while (i < shelf.length && cmp(shelf[i], cur) < 0) i++; return i; };
    const rules = () => {
      $(".sh-rules").innerHTML = RULES.map(([h, ex], i) => `<span class="sh-rule${i === lvl ? " is-on" : i > lvl ? " is-off" : ""}">${i + 1}. ${h}<i>${i > lvl ? "soon" : ex}</i></span>`).join("");
    };
    /** Rebuild the shelf row: only when the shelf or the cart's book changed. */
    const build = () => {
      const row = $(".sh-row"); row.innerHTML = "";
      for (let i = 0; i <= shelf.length; i++) {
        const g = document.createElement("button"); g.type = "button"; g.className = "sh-gap"; g.dataset.gap = String(i);
        g.setAttribute("aria-label", i === 0 ? `Before ${shelf[0]?.call}` : i === shelf.length ? `After ${shelf[i - 1].call}` : `Between ${shelf[i - 1].call} and ${shelf[i].call}`);
        g.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); place(i); });
        row.appendChild(g);
        if (i < shelf.length) {
          const b = shelf[i], d = document.createElement("div"); d.className = `sh-book${i === fresh ? " is-new" : ""}`; d.style.background = b.color; d.dataset.id = String(b.id);
          d.innerHTML = `<div class="sh-lab">${b.parts.map((p) => `<span>${p}</span>`).join("")}</div>`; row.appendChild(d);
        }
      }
      fresh = -1; // the drop-in plays once; later rebuilds must not replay it
      $(".sh-b").textContent = cur.call;
      paint();
    };
    /** Selection / hint / miss marks: classes only, no rebuild (so nothing re-animates on a key press). */
    const paint = () => {
      hud.querySelectorAll<HTMLElement>(".sh-gap").forEach((g, i) => {
        const marked = i === sel && !touch;
        g.classList.toggle("is-sel", marked);
        g.classList.toggle("is-hint", i === hint);
        g.classList.toggle("is-wrong", i === wrong);
        // the cart's call number rides above the marker, so it reads right next to both neighbours
        const want = marked ? cur.call : i === hint ? "here" : "";
        const tag = g.querySelector(".sh-tag");
        if (!want) tag?.remove();
        else if (tag) tag.textContent = want;
        else { const s = document.createElement("span"); s.className = "sh-tag"; s.textContent = want; g.appendChild(s); }
      });
    };
    const shelve = (i: number) => {
      shelf.splice(i, 0, cur); fresh = i;
      if (shelf.length > RUN) { const drop = i < RUN / 2 ? shelf.length - 1 : 0; shelf.splice(drop, 1); if (drop === 0) fresh--; }
    };
    /** "QA 76 goes after QA 9 and before QH 20: …" for the correct gap. */
    const explainGap = (w: number) => {
      const L = shelf[w - 1], Rr = shelf[w];
      if (L && Rr) return `<b>${cur.call}</b> goes after <b>${L.call}</b> (${reason(L, cur)}) and before <b>${Rr.call}</b>.`;
      if (L) return `<b>${cur.call}</b> goes at the end, after <b>${L.call}</b>: ${reason(L, cur)}.`;
      return `<b>${cur.call}</b> goes first, before <b>${Rr.call}</b>: ${reason(cur, Rr)}.`;
    };
    const say = (text: string, tone: "gold" | "bad") => {
      if (!still) pop(hud, text, tone, 50, 20);
      $(".sh-c").textContent = text;
    };
    const place = (i: number) => {
      if (done || lock > 0) return;
      const want = correctGap(), ok = i === want;
      if (practice) {
        if (ok) {
          ctx.sfx("good"); if (!still) flash(hud, "good");
          shelve(i); practice = false; hint = -1; wrong = -1; lock = 0.25;
          coach(hud, `Practice done. <b>The clock starts now</b>: ${PASS} right to pass. Only the <b>letters</b> differ on this shelf.`, 3400);
          next();
        } else {
          ctx.sfx("bad"); wrong = i; hint = want; lock = 1.6;
          coach(hud, `Not quite: ${explainGap(want)} Watch it slide into the <b>green</b> gap.`, 3600);
          paint();
        }
        return;
      }
      placed++;
      if (ok) {
        right++; combo++; const pts = 60 + 15 * Math.min(combo, 6); score += pts; ctx.sfx("good"); if (!still) flash(hud, "good");
        say(`+${pts}${combo > 1 ? ` ×${combo}` : ""}`, "gold");
        shelve(i); hint = -1; wrong = -1; lock = 0.25;
        next();
      } else {
        combo = 0; score = Math.max(0, score - 20); ctx.sfx("bad"); if (!still) flash(hud, "bad");
        // name the neighbour the player got wrong: the book just left of their gap (if the cart's book belongs before it) or right of it
        const v = i > want ? shelf[i - 1] : shelf[i], msg = i > want ? `<b>${cur.call}</b> goes <b>before</b> <b>${v.call}</b>: ${reason(cur, v)}.` : `<b>${cur.call}</b> goes <b>after</b> <b>${v.call}</b>: ${reason(v, cur)}.`;
        say("−20", "bad");
        coach(hud, `${msg} It belongs in the <b>green</b> gap.`, 3200);
        hint = want; wrong = i; lock = 1.6;
        paint();
      }
      $(".sh-s").textContent = String(Math.min(2000, score));
    };
    const next = () => {
      const lv = practice ? 0 : levelFor(right);
      if (lv !== lvl) { lvl = lv; shelf = shelfFor(R, lvl, RUN); fresh = -1; grace = 2.5; lock = Math.max(lock, 0.6); coach(hud, LEVEL_MSG[lvl], 4200); rules(); }
      cur = cartFor(R, lvl, shelf); sel = Math.min(sel, shelf.length); build();
    };
    const unsub = ctx.input.onPress((c) => {
      if (done) return;
      if (c === "ArrowLeft" || c === "KeyA") sel = Math.max(0, sel - 1); else if (c === "ArrowRight" || c === "KeyD") sel = Math.min(shelf.length, sel + 1);
      else if (c === "Enter" || c === "Space" || c === "NumpadEnter") return place(sel);
      else return;
      paint();
    });
    rules();
    hint = correctGap(); build();
    coach(hud, `<b>Practice book, no clock.</b> ${explainGap(hint)} ${touch ? "Tap the <b>green</b> gap." : "Click the <b>green</b> gap, or <kbd>←</kbd><kbd>→</kbd> to it and <kbd>Enter</kbd>."}`);
    $(".sh-tk").textContent = "PRACTICE";
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        if (lock > 0 && (lock -= dt) <= 0 && hint >= 0 && wrong >= 0) {
          // after a miss, the book slides into its right place so the shelf shows the answer, then the next book
          const w = hint; hint = -1; wrong = -1;
          if (practice) { practice = false; shelve(w); coach(hud, `That's where it goes. <b>The clock starts now</b>: ${PASS} right to pass.`, 3400); }
          else shelve(w);
          next();
        }
        el += dt;
        if (!practice) { if (grace > 0) grace -= dt; else t -= dt; }
        $(".sh-tk").textContent = practice ? "PRACTICE" : "SHELVED · TIME";
        $(".sh-t").textContent = practice ? "no clock" : `${right}/${PASS} · ${Math.max(0, Math.ceil(t))}`;
        if (!still) lamp.intensity = 30 + Math.sin(el * 2) * 1.5;
        qa({ want: correctGap(), sel, n: shelf.length, lock: lock > 0, placed, right, t, practice, lvl, call: cur.call });
        if (t <= 0) { done = true; coach(hud, ""); ctx.finish({ score: Math.min(2000, score), passed: right >= PASS, display: `${right} of ${placed} shelved right`, stats: [["Shelved", String(right)], ["Accuracy", placed ? `${Math.round((100 * right) / placed)}%` : "—"], ["Score", String(Math.min(2000, score))]] }); }
      },
      dispose() { unsub(); hud.innerHTML = ""; },
    };
  },
};
export default shelver;
