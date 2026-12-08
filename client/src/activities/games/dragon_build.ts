import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, pop, qa } from "../fx";
import { DRAGON_COLOURS, DRAGON_PATTERNS, DRAGON_PATTERN_LABEL, DRAGON_SEG_KEY, type DragonPattern, type DragonSeg } from "../../../../shared/dragon";
import { isDragonWeek, loadDragonCalendar, nextDragonDayLabel } from "../../events/dragon_calendar";

/**
 * DRAGON DAY BUILD — the week before Dragon Day (docs/SPECS.md §12), first-year architecture students build a
 * huge dragon at Rand Hall. Here you build ONE segment of the parade dragon in a generic workshop: pick a pattern
 * and three colours, then fit four wood ribs, three paper panels and a crest onto the frame. Each piece swings over
 * its slot; drop it when it lines up with the ghost. Score = fit precision (≤ 800) + build speed (≤ 200), ≤ 1000.
 * The design is saved to localStorage "gt_dragon_seg" and rides on the parade dragon (client/src/events/dragon.ts).
 * No real people are depicted: it's just you, the frame and the shop.
 */
loadDragonCalendar();

const R = 1, LEN = 2.4, Y0 = 0.95; // segment radius / length / frame height
const RIB_X = [-1.05, -0.35, 0.35, 1.05];
const PANEL_X = [-0.7, 0, 0.7];
type Piece = { kind: "rib" | "panel" | "crest"; x: number; idx: number };
const PIECES: Piece[] = [
  ...RIB_X.map((x, i) => ({ kind: "rib" as const, x, idx: i })),
  ...PANEL_X.map((x, i) => ({ kind: "panel" as const, x, idx: i })),
  { kind: "crest", x: 0, idx: 0 },
];
const SWING = 1.1; // m, swing amplitude over the slot

const WOOD = "#c79a62";

function ribGeo() { const g = new THREE.TorusGeometry(R, 0.05, 6, 28, Math.PI); g.rotateY(Math.PI / 2); return g; }
function panelGeo(w: number) {
  const g = new THREE.CylinderGeometry(R * 0.985, R * 0.985, w, 28, 1, true, 0, Math.PI); // half shell (x ≥ 0), turned so the axis runs along x and the shell is on top
  g.rotateZ(Math.PI / 2); return g;
}

/** Decoration for a pattern (pattern colour + accent), centred on the segment, length LEN. */
function crest(p: DragonPattern, c2: string, c3: string): THREE.Group {
  const g = new THREE.Group();
  const m2 = new THREE.MeshStandardMaterial({ color: c2, roughness: 0.8, side: THREE.DoubleSide });
  const m3 = new THREE.MeshStandardMaterial({ color: c3, roughness: 0.6 });
  // ridge strip along the top (always accent)
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(LEN, 0.08, 0.14), m3); ridge.position.y = R + 0.02; g.add(ridge);
  if (p === "spikes") {
    const cone = new THREE.ConeGeometry(0.13, 0.5, 6);
    for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(cone, i % 2 ? m2 : m3); s.position.set(-0.96 + i * 0.48, R + 0.27, 0); g.add(s); }
  } else if (p === "fins") {
    const fin = new THREE.Shape(); fin.moveTo(0, 0); fin.lineTo(0.9, 0); fin.lineTo(0.15, 0.55); fin.lineTo(0, 0);
    const fg = new THREE.ShapeGeometry(fin);
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
      const f = new THREE.Mesh(fg, m2); f.position.set(-0.95 + i * 1.0, 0.55, side * 0.86); f.rotation.x = side * -0.9; g.add(f);
    }
    const top = new THREE.Mesh(fg, m3); top.position.set(-0.8, R + 0.05, 0); top.scale.setScalar(1.3); g.add(top);
  } else if (p === "scales") {
    const sg = new THREE.CircleGeometry(0.16, 10, 0, Math.PI); sg.rotateZ(Math.PI);
    for (let row = 0; row < 4; row++) for (let i = 0; i < 6; i++) for (const side of [-1, 1]) {
      const a = 0.35 + row * 0.3, s = new THREE.Mesh(sg, m2);
      s.position.set(-1.0 + i * 0.4 + (row % 2) * 0.2, Math.sin(a) * (R + 0.012), side * Math.cos(a) * (R + 0.012));
      s.lookAt(s.position.x, s.position.y * 2, s.position.z * 2); g.add(s);
    }
  } else { // stripes / bands
    const bg = new THREE.TorusGeometry(R + 0.01, 0.07, 4, 28, Math.PI); bg.rotateY(Math.PI / 2);
    for (const x of [-0.7, 0, 0.7]) { const b = new THREE.Mesh(bg, m2); b.position.x = x; g.add(b); }
  }
  return g;
}

/** A complete segment (for the preview). */
function wholeSegment(d: DragonSeg): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: WOOD, roughness: 0.75 });
  const paper = new THREE.MeshStandardMaterial({ color: d.c[0], roughness: 0.9, side: THREE.DoubleSide });
  for (const x of RIB_X) { const r = new THREE.Mesh(ribGeo(), wood); r.position.x = x; g.add(r); }
  for (const x of PANEL_X) { const p = new THREE.Mesh(panelGeo(0.66), paper); p.position.x = x; g.add(p); }
  g.add(crest(d.p, d.c[1], d.c[2]));
  return g;
}

function loadSaved(): DragonSeg | null {
  try { const j = JSON.parse(localStorage.getItem(DRAGON_SEG_KEY) || "null"); if (j && DRAGON_PATTERNS.includes(j.p) && Array.isArray(j.c)) return { p: j.p, c: j.c }; } catch { /* ignore */ }
  return null;
}

const dragonBuild: Activity = {
  key: "dragon_build",
  title: "Dragon Day Build",
  kicker: "RAND HALL · DRAGON DAY WEEK",
  headline: "Build a Segment of the Dragon",
  dek: "Every spring, first-year architecture students build a giant dragon and parade it across the Arts Quad. Design your segment, fit the ribs and paper panels, and it marches in the parade.",
  goal: "Design your segment, then drop all 8 pieces onto the glowing ghosts. 400+ points (good fits, quick build) passes.",
  controls: [{ key: "1–4 · Q W E / tap swatches", does: "Pattern · colours" }, { key: "Enter / Build it", does: "Start building" }, { key: "Space / tap / Drop", does: "Drop the piece when the red marker is in the green" }],
  venue: { fac: "2017", marker: { x: 88.6, z: -447.5, label: "Dragon Build" } }, // Rand Hall main entrance (props.json 2017-4), 4 m out
  units: "points",
  higherIsBetter: true,
  minDurationMs: 7500,
  maxScore: 1000,
  unavailable: (_look, now) => (isDragonWeek(now) ? null : `The dragon is built in the week before Dragon Day. Next Dragon Day: ${nextDragonDayLabel(now)}.`),

  start(ctx: ActivityContext): ActivityRun {
    // ── workshop ──
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#2a2622");
    scene.add(new THREE.HemisphereLight("#fff3e0", "#3a3129", 1.25));
    const key = new THREE.DirectionalLight("#fff1dc", 1.6); key.position.set(4, 8, 5); scene.add(key);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: "#9b8b74", roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; scene.add(floor);
    const wallMat = new THREE.MeshStandardMaterial({ color: "#d9d3c7", roughness: 1 });
    const back = new THREE.Mesh(new THREE.PlaneGeometry(30, 9), wallMat); back.position.set(0, 4.5, -5); scene.add(back);
    const side = new THREE.Mesh(new THREE.PlaneGeometry(30, 9), wallMat); side.position.set(-6, 4.5, 0); side.rotation.y = Math.PI / 2; scene.add(side);
    // tall factory windows (Rand is an old industrial building) as bright panes
    const pane = new THREE.MeshBasicMaterial({ color: "#e9f1f7" });
    for (let i = 0; i < 4; i++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 3.6), pane); w.position.set(-4.5 + i * 3, 4.6, -4.98); scene.add(w); }
    const plyMat = new THREE.MeshStandardMaterial({ color: "#d8b98a", roughness: 0.8 });
    const bench = new THREE.Mesh(new THREE.BoxGeometry(5, 0.08, 1.1), plyMat); bench.position.set(1.2, 0.9, -3.6); scene.add(bench);
    for (const x of [-1.1, 3.5]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 1), plyMat); leg.position.set(x, 0.45, -3.6); scene.add(leg); }
    // spare strips + paper rolls on the bench
    const woodMat = new THREE.MeshStandardMaterial({ color: WOOD, roughness: 0.75 });
    for (let i = 0; i < 6; i++) { const s = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.03, 0.08), woodMat); s.position.set(0.4 + i * 0.06, 0.96 + i * 0.03, -3.5 + i * 0.05); s.rotation.y = 0.05 * i; scene.add(s); }
    // sawhorses holding the frame
    for (const x of [-1.3, 1.3]) for (const z of [-0.55, 0.55]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.07, Y0, 0.07), plyMat); l.position.set(x, Y0 / 2, z); scene.add(l); }
    for (const x of [-1.3, 1.3]) { const top = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 1.4), plyMat); top.position.set(x, Y0, 0); scene.add(top); }
    // base rails of the frame (fixed)
    for (const z of [-R, R]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(LEN + 0.2, 0.07, 0.07), woodMat); rail.position.set(0, Y0, z); scene.add(rail); }

    const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100);
    camera.position.set(3.4, 2.9, 4.6); camera.lookAt(0, 1.35, 0);

    const seg = new THREE.Group(); seg.position.y = Y0; scene.add(seg);

    // ── state ──
    const saved = loadSaved();
    const design: DragonSeg = saved ?? { p: DRAGON_PATTERNS[Math.floor(ctx.rand() * 4)], c: [DRAGON_COLOURS[1], DRAGON_COLOURS[3], DRAGON_COLOURS[0]] };
    let phase: "design" | "build" | "done" = "design";
    let t = 0, phaseT = 0, buildT = 0, piece = 0, pieceT = 0, dropping = -1, dropT = 0, finished = false;
    let precision = 0, perfect = 0, endT = 0;
    let preview: THREE.Group | null = null;
    let ghost: THREE.Object3D | null = null, active: THREE.Object3D | null = null, activeOff = 0;
    const fits: number[] = [];

    const hud = ctx.hud;
    const css = `
      .db { position:absolute; inset:0; pointer-events:none; font-family:var(--sans,system-ui); color:#1e1f1b }
      .db-card { position:absolute; background:#f3efe7; padding:10px 14px; border-radius:3px; box-shadow:0 10px 30px rgba(0,0,0,.25) }
      .db-k { font:600 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans); letter-spacing:.16em; color:#7a776c; text-transform:uppercase }
      .db-n { font-family:var(--serif,Georgia); font-size:calc(28px * var(--ts, 1)); line-height:1.1 }
      .db-design { left:50%; bottom:16px; transform:translateX(-50%); width:min(560px,calc(100% - 32px)); pointer-events:auto }
      .db-row { display:flex; gap:6px; align-items:center; margin:6px 0; flex-wrap:wrap }
      .db-row > span { width:64px; font:600 calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans); color:#5d594f }
      .db-pat { min-height:40px; padding:0 12px; border:1px solid #1e1f1b; border-radius:3px; background:#fffdf9; font:500 calc(14px * var(--ts, 1)) var(--sans); cursor:pointer }
      .db-pat.on { background:#1e1f1b; color:#f3efe7 }
      .db-sw { width:30px; height:30px; border-radius:50%; border:2px solid rgba(0,0,0,.2); cursor:pointer; padding:0 }
      .db-sw.on { border-color:#1e1f1b; box-shadow:0 0 0 2px #f3efe7, 0 0 0 4px #1e1f1b }
      .db-msg { position:absolute; top:26%; width:100%; text-align:center; font-family:var(--serif,Georgia); font-size:calc(40px * var(--ts, 1)); color:#fff; text-shadow:0 3px 18px rgba(0,0,0,.6) }
      .db-bar { position:absolute; left:50%; bottom:112px; transform:translateX(-50%); width:min(360px,80vw); height:14px; background:rgba(243,239,231,.85); border-radius:7px }
      .db-bar i { position:absolute; top:-5px; width:6px; height:24px; margin-left:-3px; background:#b31b1b; border-radius:3px }
      .db-bar b { position:absolute; left:50%; top:0; bottom:0; width:12%; margin-left:-6%; background:rgba(63,143,90,.55); border-radius:7px }
      @media (max-width:560px) { .db-sw { width:26px; height:26px } .db-row > span { width:100% } }`;
    hud.innerHTML = `<style>${css}</style><div class="db">
      <div class="db-card" style="top:16px;left:16px"><div class="db-k">Score</div><div class="db-n" data-s>0</div><div style="font:500 calc(12px * var(--ts, 1)) var(--sans)" data-c>Design your segment</div></div>
      <div class="db-card" style="top:16px;right:16px;text-align:right"><div class="db-k">Pieces</div><div class="db-n" data-p>0 / ${PIECES.length}</div><div style="font:500 calc(12px * var(--ts, 1)) var(--sans)" data-t></div></div>
      <div class="db-card db-design" data-d>
        <div class="db-k">Your segment of the dragon</div>
        <div class="db-row" data-pats><span>Pattern</span>${DRAGON_PATTERNS.map((p, i) => `<button class="db-pat" data-pat="${p}">${i + 1} · ${DRAGON_PATTERN_LABEL[p]}</button>`).join("")}</div>
        ${["Body (Q)", "Pattern (W)", "Accent (E)"].map((lbl, ci) => `<div class="db-row"><span>${lbl}</span>${DRAGON_COLOURS.map((c) => `<button class="db-sw" aria-label="${c}" data-ci="${ci}" data-col="${c}" style="background:${c}"></button>`).join("")}</div>`).join("")}
      </div>
      <div class="db-bar" data-bar hidden><b></b><i></i></div>
      <div class="db-msg" data-m></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    const goBtn = ctx.button("go", "Build it", "Enter");
    const dropBtn = ctx.button("drop", "Drop", "Space"); dropBtn.style.display = "none";
    let msgTimer = 0;
    const flash = (s: string) => { $("[data-m]").textContent = s; msgTimer = 0.8; };

    const refreshDesign = () => {
      hud.querySelectorAll<HTMLElement>("[data-pat]").forEach((b) => b.classList.toggle("on", b.dataset.pat === design.p));
      hud.querySelectorAll<HTMLElement>("[data-col]").forEach((b) => b.classList.toggle("on", design.c[+b.dataset.ci!] === b.dataset.col));
      if (preview) seg.remove(preview);
      preview = wholeSegment(design); seg.add(preview);
    };
    hud.querySelectorAll<HTMLButtonElement>("[data-pat]").forEach((b) => (b.onclick = () => { if (phase !== "design") return; design.p = b.dataset.pat as DragonPattern; ctx.sfx("tick"); refreshDesign(); }));
    hud.querySelectorAll<HTMLButtonElement>("[data-col]").forEach((b) => (b.onclick = () => { if (phase !== "design") return; design.c[+b.dataset.ci!] = b.dataset.col!; ctx.sfx("tick"); refreshDesign(); }));
    refreshDesign();
    coach(hud, ctx.input.touch ? "Pick a pattern and three colours, then tap <b>Build it</b>." : "Pick a pattern (<kbd>1</kbd>–<kbd>4</kbd>) and colours (<kbd>Q</kbd> <kbd>W</kbd> <kbd>E</kbd>), then press <kbd>Enter</kbd> to build.");
    const cycle = (ci: number) => { const i = DRAGON_COLOURS.indexOf(design.c[ci] as (typeof DRAGON_COLOURS)[number]); design.c[ci] = DRAGON_COLOURS[(i + 1) % DRAGON_COLOURS.length]; ctx.sfx("tick"); refreshDesign(); };

    // ── build ──
    const wood = new THREE.MeshStandardMaterial({ color: WOOD, roughness: 0.75 });
    const ghostMat = new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
    const paperMat = () => new THREE.MeshStandardMaterial({ color: design.c[0], roughness: 0.9, side: THREE.DoubleSide });
    const makePiece = (p: Piece): THREE.Object3D => {
      if (p.kind === "rib") return new THREE.Mesh(ribGeo(), wood);
      if (p.kind === "panel") return new THREE.Mesh(panelGeo(0.66), paperMat());
      return crest(design.p, design.c[1], design.c[2]);
    };
    const asGhost = (o: THREE.Object3D) => { const g = o.clone(true); g.traverse((m) => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).material = ghostMat; }); return g; };
    const nextPiece = () => {
      if (piece >= PIECES.length) { complete(); return; }
      const p = PIECES[piece];
      const obj = makePiece(p);
      ghost = asGhost(obj); ghost.position.x = p.x; seg.add(ghost);
      active = obj; active.position.set(p.x + SWING, 1.45, 0); seg.add(active);
      pieceT = 0;
      $("[data-c]").textContent = p.kind === "rib" ? "Wood rib: line it up" : p.kind === "panel" ? "Paper panel: line it up" : "Crest: line it up";
    };
    const startBuild = () => {
      if (phase !== "design") return;
      phase = "build"; phaseT = 0;
      $("[data-d]").style.display = "none"; goBtn.style.display = "none"; dropBtn.style.display = "";
      $("[data-bar]").hidden = false;
      if (preview) { seg.remove(preview); preview = null; }
      try { localStorage.setItem(DRAGON_SEG_KEY, JSON.stringify({ p: design.p, c: design.c, t: Date.now() })); } catch { /* ignore */ }
      ctx.sfx("whistle");
      coach(hud, ctx.input.touch ? "Tap <b>Drop</b> when the piece lines up with the gold ghost." : "Press <kbd>Space</kbd> when the piece lines up with the gold ghost.", 3500);
      nextPiece();
    };
    const drop = () => {
      if (phase !== "build" || !active || dropping >= 0 || pieceT < 1.0) return;
      const p = PIECES[piece], off = active.position.x - p.x;
      const fit = Math.max(0, 1 - Math.abs(off) / SWING);
      const pts = Math.round(100 * Math.pow(fit, 1.6));
      fits.push(fit); precision += pts;
      if (Math.abs(off) < 0.06) { perfect++; flash("Perfect fit"); ctx.sfx("good"); }
      else if (Math.abs(off) < 0.22) { flash("Good"); ctx.sfx("good"); }
      else { flash("Crooked"); ctx.sfx("bad"); }
      pop(hud, `+${pts}`, pts >= 80 ? "gold" : pts >= 40 ? "good" : "bad", 50, 40);
      if (piece === 0) coach(hud, "Each piece swings faster. Watch the bar: drop when the red marker is in the green.", 3000);
      activeOff = Math.max(-0.35, Math.min(0.35, off)); // it stays a little crooked where you dropped it
      dropping = piece; dropT = 0;
    };
    const complete = () => {
      phase = "done"; endT = 0;
      $("[data-bar]").hidden = true; dropBtn.style.display = "none";
      ctx.sfx("cheer");
    };
    const total = () => {
      const speed = Math.round(200 * Math.max(0, Math.min(1, (40 - buildT) / 25)));
      return { speed, score: Math.max(0, Math.min(1000, precision + (phase === "done" ? speed : 0))) };
    };
    const finish = () => {
      if (finished) return; finished = true;
      const { score, speed } = total();
      try { localStorage.setItem(DRAGON_SEG_KEY, JSON.stringify({ p: design.p, c: design.c, score, t: Date.now() })); } catch { /* ignore */ }
      const avg = fits.length ? Math.round((fits.reduce((a, b) => a + b, 0) / fits.length) * 100) : 0;
      ctx.finish({ score, passed: score >= 400, display: `${score} points · ${avg}% fit`, stats: [["Pattern", DRAGON_PATTERN_LABEL[design.p]], ["Perfect fits", `${perfect} of ${PIECES.length}`], ["Speed bonus", `${speed}`]] });
    };

    const unsub = ctx.input.onPress((c) => {
      if (phase === "design") {
        const m = /^Digit([1-4])$/.exec(c);
        if (m) { design.p = DRAGON_PATTERNS[+m[1] - 1]; ctx.sfx("tick"); refreshDesign(); }
        else if (c === "KeyQ") cycle(0); else if (c === "KeyW") cycle(1); else if (c === "KeyE") cycle(2);
        else if (c === "Enter" || c === "Space" || c === "Btn:go") startBuild();
        return;
      }
      if (c === "Space" || c === "Tap" || c === "Btn:drop") drop();
    });

    return {
      scene, camera,
      update(dt) {
        t += dt; phaseT += dt;
        if (msgTimer > 0 && (msgTimer -= dt) <= 0) $("[data-m]").textContent = "";
        if (phase === "design") {
          if (preview) preview.rotation.y = Math.sin(t * 0.6) * 0.5;
          $("[data-t]").textContent = `Build starts in ${Math.max(0, Math.ceil(25 - phaseT))} s`;
          if (phaseT > 25) startBuild();
        } else if (phase === "build") {
          buildT += dt; pieceT += dt;
          $("[data-t]").textContent = `${buildT.toFixed(1)} s`;
          const p = PIECES[piece];
          if (active && dropping < 0) {
            const w = 1.6 + piece * 0.15; // swings a little faster as the segment fills up (≤ 2.7 rad/s: still catchable by eye)
            const enter = Math.min(1, pieceT / 1.0); // slides in from the side first
            active.position.x = p.x + SWING * (enter < 1 ? 2 - enter : Math.cos((pieceT - 1) * w));
            active.position.y = 1.45 + Math.sin(t * 3) * 0.03;
            const bar = $("[data-bar] i"); bar.style.left = `${Math.max(0, Math.min(100, 50 + ((active.position.x - p.x) / SWING) * 50))}%`; bar.style.opacity = pieceT < 1 ? "0.35" : "1";
          } else if (active && dropping >= 0) {
            dropT += dt; const k = Math.min(1, dropT / 0.45);
            active.position.x += (p.x + activeOff - active.position.x) * Math.min(1, dt * 14);
            active.position.y = 1.45 * (1 - k * k);
            if (k >= 1) {
              active.position.set(p.x + activeOff, 0, 0);
              if (ghost) { seg.remove(ghost); ghost = null; }
              active = null; dropping = -1; piece++;
              $("[data-p]").textContent = `${piece} / ${PIECES.length}`;
              nextPiece();
            }
          }
          $("[data-s]").textContent = String(total().score);
          if (buildT > 120) complete();
        } else {
          endT += dt;
          seg.rotation.y = Math.sin(endT * 1.2) * 0.25;
          $("[data-s]").textContent = String(total().score);
          $("[data-c]").textContent = "Segment done. It joins the parade!";
          if (endT > 1.8) finish();
        }
        camera.lookAt(0, 1.35, 0);
        qa({ phase, off: active && dropping < 0 && phase === "build" ? active.position.x - PIECES[piece].x : null, ready: pieceT >= 1.0, piece, n: PIECES.length });
      },
      dispose() { unsub(); hud.innerHTML = ""; },
    };
  },
};
export default dragonBuild;
