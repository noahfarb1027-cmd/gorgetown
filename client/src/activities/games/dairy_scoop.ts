import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { coach, flash, pop, qa } from "../fx";

/**
 * DAIRY BAR SCOOP — work the counter: every customer's ticket says exactly what to build, top to bottom: the cup or
 * cone, each scoop (scoop 1 goes on first), the topping, then Serve. Scoops are loaded from a labelled tub and dropped
 * from the swinging scooper when it is over the cone (ring turns green). The ticket ticks items off as you build, a
 * live drawing shows what you are making against the ghosted order, a wrong item is called out at once ("That's
 * Strawberry / Order wants Vanilla") and can be tossed (X), and serving says "Order right! +tip" or "Wrong order:
 * needed Mint Chip". A guided practice order runs before the 75 s clock starts. Orders ramp gently (one scoop, then
 * two and toppings from order 3, three from order 6); the next tub glows for the first orders (all shift for newcomers).
 * Score ≤ 3000 (server: dairy_scoop). Flavour names are generic house-style names, not claims about the real menu.
 * Pass-rate model: scripts/qa/dairy_model.cjs mirrors DAIRY, makeOrder, orderTime, swingRate and the scoring below.
 */
type Flavor = { name: string; col: string; chip?: string };
const FLAVORS: Flavor[] = [
  { name: "Vanilla", col: "#f3e6c4" },
  { name: "Chocolate", col: "#5b3a26" },
  { name: "Strawberry", col: "#f29aa8" },
  { name: "Mint Chip", col: "#a9e2c4", chip: "#3a2a1f" },
  { name: "Big Red Bear Tracks", col: "#d9a766", chip: "#4a2a17" },
  { name: "Black Raspberry", col: "#6b2c55" },
];
const CONTAINERS = [{ name: "Cup", key: "Q", a: "a cup" }, { name: "Sugar cone", key: "W", a: "a sugar cone" }, { name: "Waffle cone", key: "E", a: "a waffle cone" }];
const TOPPINGS = [{ name: "Rainbow sprinkles", key: "A" }, { name: "Hot fudge", key: "S" }, { name: "Whipped cream", key: "D" }];
/** Tuning, mirrored by scripts/qa/dairy_model.cjs. PASS = orders served exactly right in the shift. */
const DAIRY = { SHIFT: 75, PASS: 6, TOL: 0.15, AMP: 0.5, GUIDE_T: 40, HINT_ORDERS: 3 };
const SC = 0.26; // scoop pitch (m)
type Order = { cont: number; scoops: number[]; top: number; who: string };
type Step = "cont" | "scoop" | "top" | "serve" | "fix";
const WHO = ["Sam", "Priya", "Theo", "Jordan", "Maya", "Alex", "Riley", "Noor", "Ben", "Kai", "Lena", "Omar", "Grace", "Dev"];

/** k = index of the scored order (0 = first after practice). One scoop for orders 1–2, up to two for 3–5, up to three after. */
function makeOrder(k: number, r: () => number, guided: boolean): Order {
  const who = WHO[Math.floor(r() * WHO.length)];
  if (guided) return { cont: 1, scoops: [Math.floor(r() * FLAVORS.length)], top: 0, who };
  const maxS = k < 2 ? 1 : k < 5 ? 2 : 3, n = 1 + Math.floor(r() * maxS);
  const pool = FLAVORS.map((_, i) => i), scoops: number[] = [];
  for (let i = 0; i < n; i++) scoops.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const cont = Math.floor(r() * CONTAINERS.length), top = k >= 1 && r() < 0.5 ? Math.floor(r() * TOPPINGS.length) : -1;
  return { cont, scoops, top, who };
}
const orderTime = (o: Order, k: number) => 11 + 3.5 * o.scoops.length + (o.top >= 0 ? 2 : 0) - Math.min(3, 0.3 * k);
const swingRate = (k: number, guided: boolean) => (guided ? 1.3 : Math.min(2.3, 1.7 + 0.08 * k)); // rad/s
/** "2 scoops · Chocolate + Mint Chip · waffle cone · hot fudge" */
const describe = (o: Order) =>
  `${o.scoops.length} scoop${o.scoops.length > 1 ? "s" : ""} · ${o.scoops.map((f) => FLAVORS[f].name).join(" + ")} · ${CONTAINERS[o.cont].name.toLowerCase()}${o.top >= 0 ? ` · ${TOPPINGS[o.top].name.toLowerCase()}` : ""}`;

const reducedMotion = () => {
  try { const s = JSON.parse(localStorage.getItem("gt_cam") ?? "null"); if (s?.reduce === "on") return true; if (s?.reduce === "off") return false; } catch { /* default */ }
  try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; }
};
const swatch = (f: number) => { const F = FLAVORS[f]; return F.chip ? `radial-gradient(${F.chip} 18%, transparent 22%) 0 0/9px 9px, ${F.col}` : F.col; };
const CONT_SW = ["#fbf7f0", "#b8793d", "#e2b36d"];
const TOP_SW = ["repeating-linear-gradient(45deg,#e0433a 0 3px,#2f7fd0 3px 6px,#f3c330 6px 9px,#fffdf9 9px 12px)", "#3b1f12", "#fffdf8"];

/** Little drawing of the order: what you've built is solid, what the ticket still needs is a dashed ghost, wrong is red. */
function drawing(o: Order, b: { cont: number; scoops: number[]; top: number }): string {
  const parts: string[] = [];
  const contShape = (c: number, ghost: boolean, wrong: boolean) => {
    const st = wrong ? `stroke="#c0352b" stroke-width="2.5"` : ghost ? `stroke="#8d8778" stroke-width="1.4" stroke-dasharray="4 3"` : `stroke="#5e4a2f" stroke-width="1"`;
    const op = ghost ? ` fill-opacity=".18"` : "";
    if (c === 0) return `<path d="M20 96 L68 96 L61 126 L27 126 Z" fill="#fbf7f0"${op} ${st}/><path d="M22 104 L66 104 L64 111 L24 111 Z" fill="#b31b1b"${ghost ? ' fill-opacity=".18"' : ""}/>`;
    if (c === 1) return `<path d="M26 94 L62 94 L44 130 Z" fill="#b8793d"${op} ${st}/>`;
    return `<path d="M18 92 L70 92 L44 130 Z" fill="#e2b36d"${op} ${st}/>${ghost ? "" : `<path d="M26 99 L58 99 M33 109 L55 109 M39 119 L50 119 M30 95 L48 128 M44 93 L56 113 M58 93 L40 128" stroke="#a87a3c" stroke-width="1"/>`}`;
  };
  const showCont = b.cont >= 0 ? b.cont : o.cont;
  parts.push(contShape(showCont, b.cont < 0, b.cont >= 0 && b.cont !== o.cont));
  const n = Math.max(o.scoops.length, b.scoops.length), y0 = showCont === 0 ? 88 : 84;
  for (let i = 0; i < n; i++) {
    const cy = y0 - i * 22, built = i < b.scoops.length, f = built ? b.scoops[i] : o.scoops[i], wrong = built && f !== o.scoops[i];
    const F = FLAVORS[f];
    if (built) {
      parts.push(`<circle cx="44" cy="${cy}" r="17" fill="${F.col}" stroke="${wrong ? "#c0352b" : "rgba(0,0,0,.25)"}" stroke-width="${wrong ? 3 : 1}"/>`);
      if (F.chip) parts.push(`<g fill="${F.chip}"><circle cx="38" cy="${cy - 5}" r="1.8"/><circle cx="49" cy="${cy - 2}" r="1.8"/><circle cx="42" cy="${cy + 6}" r="1.8"/><circle cx="52" cy="${cy + 7}" r="1.5"/><circle cx="34" cy="${cy + 3}" r="1.5"/></g>`);
      if (wrong) parts.push(`<path d="M36 ${cy - 8} l16 16 m0 -16 l-16 16" stroke="#c0352b" stroke-width="3.2" stroke-linecap="round"/>`);
    } else parts.push(`<circle cx="44" cy="${cy}" r="17" fill="${F.col}" fill-opacity=".28" stroke="#8d8778" stroke-width="1.4" stroke-dasharray="4 3"/>`);
  }
  const topI = b.top >= 0 ? b.top : o.top;
  if (topI >= 0) {
    const ty = y0 - (n - 1) * 22 - 12, ghost = b.top < 0, wrong = b.top >= 0 && b.top !== o.top, op = ghost ? ' opacity=".35"' : "";
    if (topI === 0) parts.push(`<g${op}>${([[-10, 0, "#e0433a"], [-4, -5, "#2f7fd0"], [3, -3, "#f3c330"], [9, 1, "#3faf5a"], [-1, 2, "#b04fc8"], [6, -7, "#e0433a"], [-8, -6, "#3faf5a"]] as [number, number, string][]).map(([dx, dy, c]) => `<rect x="${44 + dx}" y="${ty + dy}" width="5" height="2.2" rx="1" fill="${c}" transform="rotate(${(dx * 13) % 60} ${44 + dx} ${ty + dy})"/>`).join("")}</g>`);
    else if (topI === 1) parts.push(`<path d="M28 ${ty + 2} Q44 ${ty - 12} 60 ${ty + 2} L60 ${ty + 8} Q56 ${ty + 4} 54 ${ty + 11} Q50 ${ty + 5} 46 ${ty + 9} Q40 ${ty + 4} 36 ${ty + 10} Q32 ${ty + 4} 28 ${ty + 8} Z" fill="#3b1f12"${op}/>`);
    else parts.push(`<path d="M32 ${ty + 4} Q44 ${ty - 4} 56 ${ty + 4} Q52 ${ty - 6} 44 ${ty - 16} Q36 ${ty - 6} 32 ${ty + 4} Z" fill="#fffdf8" stroke="#bdb6a6"${op}/>`);
    if (wrong) parts.push(`<path d="M36 ${ty - 10} l16 14 m0 -14 l-16 14" stroke="#c0352b" stroke-width="3" stroke-linecap="round"/>`);
  }
  return `<svg viewBox="0 0 88 134" width="88" height="134" aria-hidden="true">${parts.join("")}</svg>`;
}

const dairy: Activity = {
  key: "dairy_scoop",
  title: "Dairy Bar Scoop",
  kicker: "STOCKING HALL · THE DAIRY BAR",
  headline: "The Line Is Out the Door.",
  dek: "Tickets read top to bottom: cup or cone, each scoop (scoop 1 goes on first), then any topping. Build it in that order; each item ticks off.",
  goal: `Serve ${DAIRY.PASS} orders exactly as the ticket says in ${DAIRY.SHIFT} seconds. A practice order comes first.`,
  controls: [
    { key: "Tap a button / its key", does: "Pick the cup or cone, flavour, topping" },
    { key: "Space / tap / Drop", does: "Drop when the ring turns green" },
    { key: "X / Enter", does: "Toss the last item / Serve" },
  ],
  venue: { fac: "1041A", marker: { x: 1092, z: -24, label: "Dairy Bar Scoop" } },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 15000,
  maxScore: 3000,

  start(ctx: ActivityContext): ActivityRun {
    const { SHIFT, PASS, TOL, AMP, GUIDE_T, HINT_ORDERS } = DAIRY;
    const still = reducedMotion(), touch = ctx.input.touch;
    let newbie = true; try { newbie = +(localStorage.getItem("gt_dairy_shifts") ?? "0") < 2; } catch { /* private mode */ }

    // ── stage ──
    const scene = new THREE.Scene(); scene.background = new THREE.Color("#f4efe6");
    scene.add(new THREE.HemisphereLight("#ffffff", "#9aa6ad", 1.6));
    const key = new THREE.DirectionalLight("#fff", 1.3); key.position.set(2, 5, 4); scene.add(key);
    // counter + back wall with the Dairy Bar's red stripe
    const counter = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 1.6), new THREE.MeshStandardMaterial({ color: "#d8dde0", roughness: 0.35, metalness: 0.25 }));
    counter.position.set(0, 0.5, 0); scene.add(counter);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 6), new THREE.MeshStandardMaterial({ color: "#efe7da", roughness: 1 })); wall.position.set(0, 3, -1.6); scene.add(wall);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.3), new THREE.MeshBasicMaterial({ color: "#b31b1b" })); stripe.position.set(0, 2.9, -1.59); scene.add(stripe);
    // flavour tubs in the case behind the cone, each with its key number (same order and colours as the tub buttons)
    const disposables: { dispose(): void }[] = [];
    // the tub the order needs next gets a thin gold ring (while hints are on); the tub's own colour never changes
    const tubRing = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.018, 8, 40), new THREE.MeshBasicMaterial({ color: "#f0b93a" }));
    tubRing.rotation.x = Math.PI / 2; tubRing.visible = false; scene.add(tubRing);
    FLAVORS.forEach((F, i) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.2, 20), new THREE.MeshStandardMaterial({ color: F.col, roughness: 0.7 })); m.position.set(-1.9 + i * 0.76, 1.08, -0.55); scene.add(m);
      const cv = document.createElement("canvas"); cv.width = cv.height = 64; const g = cv.getContext("2d");
      if (g) { g.fillStyle = "#1e1f1b"; g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill(); g.fillStyle = "#fff"; g.font = "600 38px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(i + 1), 32, 34); }
      const tex = new THREE.CanvasTexture(cv), sm = new THREE.SpriteMaterial({ map: tex, depthWrite: false }); disposables.push(tex, sm);
      const sp = new THREE.Sprite(sm); sp.scale.setScalar(0.2); sp.position.set(m.position.x, 1.32, -0.55); scene.add(sp);
    });
    // the order being built sits in a holder: the cup, sugar cone or waffle cone appears when you pick it
    const coneG = new THREE.Group(); coneG.position.set(0, 1.0, 0.25); scene.add(coneG);
    const holder = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.015, 8, 32), new THREE.MeshStandardMaterial({ color: "#9aa3aa", metalness: 0.8, roughness: 0.3 }));
    holder.rotation.x = Math.PI / 2; holder.position.y = 0.36; coneG.add(holder);
    const contMeshes: THREE.Object3D[] = [];
    { // 0 cup (white paper, red band)
      const g = new THREE.Group();
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.15, 0.32, 24, 1, true), new THREE.MeshStandardMaterial({ color: "#fbf7f0", roughness: 0.6, side: THREE.DoubleSide })); cup.position.y = 0.36; g.add(cup);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.185, 0.07, 24, 1, true), new THREE.MeshStandardMaterial({ color: "#b31b1b", roughness: 0.6, side: THREE.DoubleSide })); band.position.y = 0.4; g.add(band);
      contMeshes.push(g);
    }
    { // 1 sugar cone (narrow, dark)
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.58, 18), new THREE.MeshStandardMaterial({ color: "#b8793d", roughness: 0.8 })); c.rotation.x = Math.PI; c.position.y = 0.3; contMeshes.push(c);
    }
    { // 2 waffle cone (wide, light, faceted)
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.21, 0.6, 10), new THREE.MeshStandardMaterial({ color: "#e2b36d", roughness: 0.9, flatShading: true })); c.rotation.x = Math.PI; c.position.y = 0.31; contMeshes.push(c);
    }
    contMeshes.forEach((m) => { m.visible = false; coneG.add(m); });
    const BASE = [0.5, 0.62, 0.64]; // first scoop height per container
    // scooper: always swings; shows the ball when a flavour is loaded
    const scooper = new THREE.Group(); scene.add(scooper);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 8), new THREE.MeshStandardMaterial({ color: "#9aa3aa", metalness: 0.8, roughness: 0.3 }));
    handle.position.y = 0.42; scooper.add(handle);
    const held = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 14), new THREE.MeshStandardMaterial({ color: "#fff", roughness: 0.85 })); held.visible = false; scooper.add(held);
    // drop guide: thin column from the scooper to the stack, and a ring on the stack; green when aligned
    const guideMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.5, depthWrite: false });
    const guide = new THREE.Mesh(new THREE.BoxGeometry(0.012, 1, 0.012), guideMat); scene.add(guide);
    const zone = new THREE.Mesh(new THREE.RingGeometry(TOL * 0.86, TOL, 32), new THREE.MeshBasicMaterial({ color: "#3f8f5a", transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
    zone.rotation.x = -Math.PI / 2; scene.add(zone);
    // toppings (sit on the top scoop)
    const topG = new THREE.Group(); coneG.add(topG);
    const sprinkles = new THREE.Group(); topG.add(sprinkles);
    const sprGeo = new THREE.BoxGeometry(0.045, 0.012, 0.012); disposables.push(sprGeo);
    ["#e0433a", "#2f7fd0", "#f3c330", "#3faf5a", "#b04fc8"].forEach((c, ci) => {
      const mat = new THREE.MeshBasicMaterial({ color: c }); disposables.push(mat);
      for (let j = 0; j < 5; j++) { const a = (ci * 5 + j) * 2.39996, rr = 0.03 + ((ci * 5 + j) % 4) * 0.03; const s = new THREE.Mesh(sprGeo, mat); s.position.set(Math.cos(a) * rr, Math.sqrt(Math.max(0, 0.03 - rr * rr)) + 0.005, Math.sin(a) * rr); s.rotation.set(0, a * 1.7, 0.3); sprinkles.add(s); }
    });
    const fudge = new THREE.Mesh(new THREE.SphereGeometry(0.178, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.36), new THREE.MeshStandardMaterial({ color: "#3b1f12", roughness: 0.25 })); topG.add(fudge);
    const cream = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.2, 12), new THREE.MeshStandardMaterial({ color: "#fffdf8", roughness: 0.7, flatShading: true })); cream.position.y = 0.2; topG.add(cream);
    const topMeshes = [sprinkles, fudge, cream];
    const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.05, 50);

    // ── HUD: ticket (top), tray of the current step (bottom), verdict banner (middle) ──
    const hud = ctx.hud;
    hud.classList.add("ds-hud");
    hud.innerHTML = `<style>
      .ds { position:absolute; inset:0; font-family:var(--sans,system-ui); color:#1e1f1b; pointer-events:none }
      .ds-card { position:absolute; background:#fbf8f2; border-radius:4px; box-shadow:0 6px 22px rgba(0,0,0,.16) }
      .ds-k { font:600 calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans); letter-spacing:.14em; color:#7a776c; text-transform:uppercase }
      .ds-tk { top:14px; left:14px; width:min(440px, calc(100% - 28px)); border-top:4px solid #b31b1b; padding:10px 12px 10px 14px; display:grid; grid-template-columns:1fr 88px; gap:4px 10px }
      .ds-hd { grid-column:1 / -1; display:flex; justify-content:space-between; gap:8px }
      .ds-hd .ds-st { color:#1e1f1b; letter-spacing:.06em }
      .ds-what { grid-column:1 / -1; font:600 calc(17px * var(--ts, 1))/1.25 var(--sans); margin:2px 0 4px }
      .ds-list { list-style:none; margin:0; padding:0; font:calc(15px * var(--ts, 1))/1.25 var(--sans); align-self:start }
      .ds-list li { display:flex; align-items:center; gap:8px; padding:4px 6px; border-radius:3px; min-height:28px }
      .ds-list li .m { width:16px; text-align:center; font-weight:700; color:#b5ae9f; flex:none }
      .ds-list li .l { color:#7a776c; font-size:calc(12px * var(--ts, 1)); width:62px; flex:none }
      .ds-list li .sw { width:22px; height:16px; border-radius:8px; border:1px solid rgba(0,0,0,.25); flex:none }
      .ds-list li.is-done { color:#2f7a48 } .ds-list li.is-done .m { color:#2f7a48 } .ds-list li.is-done b { text-decoration:line-through; text-decoration-thickness:1px; font-weight:500 }
      .ds-list li.is-next { background:#fff1c9; box-shadow:inset 3px 0 0 #b31b1b } .ds-list li.is-next .m { color:#b31b1b }
      .ds-list li.is-bad { background:#fde3df; color:#9c2a20 } .ds-list li.is-bad .m { color:#c0352b }
      .ds-list li.is-none { color:#a29c8e; font-style:italic }
      .ds-list li em { font-style:normal; font-size:calc(12px * var(--ts, 1)); color:#c0352b; margin-left:auto; white-space:nowrap }
      .ds-pv { text-align:center; align-self:start } .ds-pv .ds-k { font-size:calc(max(9px, var(--fs-min, 0px)) * var(--ts, 1)); letter-spacing:.08em }
      .ds-bar { grid-column:1 / -1; height:6px; background:#e6dfd1; border-radius:3px; overflow:hidden } .ds-bar i { display:block; height:100%; background:#1e1f1b }
      .ds-bar i.is-low { background:#c0352b }
      .ds-tray { position:absolute; left:50%; bottom:16px; transform:translateX(-50%); width:max-content; max-width:calc(100% - 270px); padding:8px 10px 10px; pointer-events:auto; text-align:center }
      .ds-tray .ds-k { margin-bottom:6px; color:#1e1f1b }
      .ds-tray .ds-k .ld { letter-spacing:0; text-transform:none; font:500 calc(12px * var(--ts, 1)) var(--sans); margin-left:8px; color:#4b4a44 }
      .ds-tray .ds-k .ld .ok { color:#2f7a48; font-weight:600 } .ds-tray .ds-k .ld .no { color:#c0352b; font-weight:600 }
      .ds-row { display:flex; flex-wrap:wrap; justify-content:center; gap:6px }
      .ds-row button { position:relative; width:86px; min-height:58px; padding:6px 8px 5px; border:1px solid #1e1f1b; border-radius:5px; background:#fffdf9; font:500 calc(12.5px * var(--ts, 1))/1.15 var(--sans); color:#1e1f1b; cursor:pointer; touch-action:manipulation; display:flex; flex-direction:column; align-items:center; gap:4px }
      .ds-row button .sw { display:block; width:40px; height:18px; border-radius:50%/60%; border:1px solid rgba(0,0,0,.3) }
      .ds-row button kbd { position:absolute; top:3px; left:4px; font:700 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1)) var(--sans); color:#7a776c }
      .ds-row button.is-want { outline:3px solid #f0b93a; outline-offset:1px }
      .ds-row button.is-held { background:#1e1f1b; color:#fff } .ds-row button.is-held kbd { color:#d8d2c4 }
      .ds-row button.is-dim { opacity:.45 }
      .ds-row button.ds-act { width:auto; min-width:96px; font-weight:600; font-size:calc(14px * var(--ts, 1)); justify-content:center }
      .ds-row button.ds-serve { background:#2f7a48; border-color:#1f5a33; color:#fff } .ds-row button.ds-serve kbd { color:#cfe9d6 }
      .ds-row button.ds-toss { background:#fff; color:#9c2a20; border-color:#c0352b } .ds-row button.ds-toss.is-urgent { background:#c0352b; color:#fff } .ds-row button.ds-toss.is-urgent kbd { color:#ffd9d3 }
      .ds-v { position:absolute; right:16px; top:14px; padding:12px 20px; border-radius:6px; text-align:center; color:#fff; opacity:0; transition:opacity .18s; width:max-content; max-width:calc(100% - 500px); z-index:4 }
      .ds-v.is-on { opacity:1 } .ds-v.is-good { background:rgba(36,110,62,.95) } .ds-v.is-bad { background:rgba(170,40,30,.95) } .ds-v.is-info { background:rgba(30,31,27,.92) }
      .ds-v b { display:block; font:400 calc(32px * var(--ts, 1))/1.1 var(--serif, Georgia) } .ds-v span { display:block; font:500 calc(14px * var(--ts, 1))/1.3 var(--sans); margin-top:4px; opacity:.95 }
      .ds-hud > .fx-coach { top:auto; bottom:calc(var(--ds-trh, 140px) + 10px) }
      @media (max-width:940px) { .ds-v { right:10px; left:10px; top:calc(var(--ds-tkb, 280px) + 8px); width:auto; max-width:none } }
      @media (max-width:700px) {
        .ds-tk { left:10px; right:10px; width:auto; top:calc(10px + var(--sat, 0px)) }
        .ds-what { font-size:calc(15px * var(--ts, 1)) }
        .ds-list { font-size:calc(14px * var(--ts, 1)) } .ds-list li { min-height:24px; padding:2px 4px } .ds-list li .l { width:54px }
        .ds-tray { left:10px; right:106px; transform:none; width:auto; max-width:none; bottom:calc(78px + var(--sab, 0px)); padding:6px }
        .ds-row { display:grid; grid-template-columns:repeat(3, 1fr); gap:5px } .ds-row button { width:auto; min-width:0; min-height:56px; font-size:calc(12px * var(--ts, 1)) }
        .ds-row button.ds-act { min-width:0 } .ds-row button.ds-toss { grid-column:1 / -1; min-height:36px; flex-direction:row; justify-content:center }
        .ds-v b { font-size:calc(26px * var(--ts, 1)) }
      }
      @media (prefers-reduced-motion: reduce) { .ds-v { transition:none } }
    </style><div class="ds">
      <div class="ds-card ds-tk" role="status" aria-live="polite">
        <div class="ds-hd"><span class="ds-k ds-on"></span><span class="ds-k ds-st"></span></div>
        <div class="ds-what"></div>
        <ul class="ds-list"></ul>
        <div class="ds-pv"><div class="ds-k">You're making</div><div class="ds-svg"></div></div>
        <div class="ds-bar"><i></i></div>
      </div>
      <div class="ds-card ds-tray"></div>
      <div class="ds-v"><b></b><span></span></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    const dropBtn = ctx.button("drop", "Drop", "Space");
    const elBar = $(".ds-bar i"), elSt = $(".ds-st"), elV = $(".ds-v"), elTray = $(".ds-tray");

    // ── state ──
    let t = SHIFT, score = 0, served = 0, failed = 0, missed = 0, wrongs = 0, k = 0, guided = true, done = false;
    let order = makeOrder(0, ctx.rand, true), orderMax = GUIDE_T, orderT = GUIDE_T;
    const build = { cont: -1, scoops: [] as number[], top: -1 };
    let hold = -1, lean = 0, ph = 0, vT = 0, mT = 0, lastTray = "", lastTutor = "";
    const scoops: THREE.Mesh[] = [];
    const ballGeo = new THREE.SphereGeometry(0.17, 20, 14);
    const hint = () => guided || k < HINT_ORDERS || newbie;
    const fl = (f: number) => FLAVORS[f].name;
    const kb = (k2: string) => (touch ? "" : ` <kbd>${k2}</kbd>`);
    const say = (html: string, ms = 2600) => coach(hud, html, ms);

    const step = (): Step => {
      if (build.cont < 0 || (build.cont !== order.cont && !build.scoops.length && build.top < 0)) return "cont";
      if (build.cont !== order.cont) return "fix";
      for (let i = 0; i < build.scoops.length; i++) if (build.scoops[i] !== order.scoops[i]) return "fix";
      if (build.scoops.length < order.scoops.length) return "scoop";
      if (order.top >= 0 && build.top !== order.top) return "top";
      if (order.top < 0 && build.top >= 0) return "fix";
      return "serve";
    };
    const want = (s: Step) => (s === "cont" ? order.cont : s === "scoop" ? order.scoops[build.scoops.length] : s === "top" ? order.top : -1);
    /** The first thing the build gets wrong or is missing, in words ("Mint Chip (scoop 2)"). */
    const needed = () => {
      if (build.cont !== order.cont) return CONTAINERS[order.cont].a;
      for (let i = 0; i < order.scoops.length; i++) if (build.scoops[i] !== order.scoops[i]) return `${fl(order.scoops[i])}${order.scoops.length > 1 ? ` (scoop ${i + 1})` : ""}`;
      if (build.scoops.length > order.scoops.length) return `only ${order.scoops.length} scoop${order.scoops.length > 1 ? "s" : ""}`;
      if (build.top !== order.top) return order.top >= 0 ? TOPPINGS[order.top].name.toLowerCase() : "no topping";
      return "";
    };
    const verdict = (tone: "good" | "bad" | "info", big: string, small: string, ms = 1800) => {
      elV.className = `ds-v is-${tone} is-on`; $(".ds-v b").textContent = big; $(".ds-v span").textContent = small; vT = ms / 1000;
    };

    const row = (cls: string, mark: string, label: string, body: string, note = "") => `<li class="${cls}"><span class="m">${mark}</span><span class="l">${label}</span>${body}${note ? `<em>${note}</em>` : ""}</li>`;
    const renderTicket = () => {
      const s = step();
      $(".ds-on").textContent = guided ? `Practice order · for ${order.who}` : `Order ${k + 1} · for ${order.who}`;
      $(".ds-what").textContent = describe(order);
      const rows: string[] = [];
      const cDone = build.cont === order.cont, cBad = build.cont >= 0 && !cDone;
      rows.push(row(cDone ? "is-done" : cBad ? "is-bad" : s === "cont" ? "is-next" : "", cDone ? "✓" : cBad ? "✗" : s === "cont" ? "›" : "○", "Cup/cone", `<b>${CONTAINERS[order.cont].name}</b>`, cBad ? `got ${CONTAINERS[build.cont].name.toLowerCase()}` : ""));
      order.scoops.forEach((f, i) => {
        const got = build.scoops[i], ok = got === f, bad = got != null && got !== f, next = s === "scoop" && i === build.scoops.length;
        rows.push(row(ok ? "is-done" : bad ? "is-bad" : next ? "is-next" : "", ok ? "✓" : bad ? "✗" : next ? "›" : "○", `Scoop ${i + 1}`, `<i class="sw" style="background:${swatch(f)}"></i><b>${fl(f)}</b>`, bad ? `got ${fl(got)}` : ""));
      });
      for (let i = order.scoops.length; i < build.scoops.length; i++) rows.push(row("is-bad", "✗", "Extra", `<i class="sw" style="background:${swatch(build.scoops[i])}"></i><b>${fl(build.scoops[i])}</b>`, "not ordered"));
      if (order.top >= 0) {
        const ok = build.top === order.top, bad = build.top >= 0 && !ok;
        rows.push(row(ok ? "is-done" : bad ? "is-bad" : s === "top" ? "is-next" : "", ok ? "✓" : bad ? "✗" : s === "top" ? "›" : "○", "Topping", `<b>${TOPPINGS[order.top].name}</b>`, bad ? `got ${TOPPINGS[build.top].name.toLowerCase()}` : ""));
      } else rows.push(row("is-none", "–", "Topping", "none"));
      rows.push(row(s === "serve" ? "is-next" : "", s === "serve" ? "›" : "○", "Then", `<b>Serve</b>${touch ? "" : `&nbsp;<span style="color:#7a776c;font-size:calc(12px * var(--ts, 1))">(Enter)</span>`}`));
      $(".ds-list").innerHTML = rows.join("");
      $(".ds-svg").innerHTML = drawing(order, build);
      renderTray(); show3d(); measure();
    };
    /** the coach sits just above the tray, the verdict (narrow screens) just under the ticket: both vary in height */
    const win = { h: 1, top: 0, bot: 1 }; // the screen band (px) the 3D stack should sit in
    const measure = () => {
      const hb = hud.getBoundingClientRect(), tb = $(".ds-tk").getBoundingClientRect(), rb = elTray.getBoundingClientRect();
      hud.style.setProperty("--ds-tkb", `${Math.round(tb.bottom - hb.top)}px`); hud.style.setProperty("--ds-trh", `${Math.round(hb.bottom - rb.top)}px`);
      if (hb.height > 0) { win.h = hb.height; win.top = hb.width <= 700 ? tb.bottom - hb.top : 0; win.bot = rb.top - hb.top; }
    };
    addEventListener("resize", measure);
    const renderTray = () => {
      const s = step(), w = want(s), hi = hint();
      const toss = build.cont >= 0 ? `<button type="button" class="ds-act ds-toss${s === "fix" ? " is-urgent" : ""}" data-a="toss">${touch ? "" : "<kbd>X</kbd>"}Toss last</button>` : "";
      let label = "", btns = "";
      if (s === "cont") {
        label = `Step 1 · Cup or cone`;
        btns = CONTAINERS.map((c, i) => `<button type="button" data-c="${i}" class="${hi && i === w ? "is-want" : ""}${build.cont === i ? " is-held" : ""}">${touch ? "" : `<kbd>${c.key}</kbd>`}<span class="sw" style="background:${CONT_SW[i]};border-radius:${i === 0 ? "3px" : "50% 50% 4px 4px"}"></span>${c.name}</button>`).join("");
      } else if (s === "scoop" || s === "fix") {
        const ld = s === "scoop" && hold >= 0 ? `<span class="ld">In the scooper: <b>${fl(hold)}</b> ${hold === w ? `<span class="ok">✓ matches</span>` : `<span class="no">✗ order wants ${fl(w)}</span>`}</span>` : "";
        label = s === "fix" ? `Not on the ticket · toss it` : `Step 2 · Scoop ${build.scoops.length + 1} of ${order.scoops.length}${ld}`;
        btns = FLAVORS.map((F, i) => `<button type="button" data-f="${i}" class="${s === "scoop" && hi && i === w ? "is-want" : ""}${s === "scoop" && i === hold ? " is-held" : ""}${s === "fix" ? " is-dim" : ""}">${touch ? "" : `<kbd>${i + 1}</kbd>`}<span class="sw" style="background:${swatch(i)}"></span>${F.name}</button>`).join("");
      } else if (s === "top") {
        label = `Step 3 · Topping`;
        btns = TOPPINGS.map((T, i) => `<button type="button" data-t="${i}" class="${hi && i === w ? "is-want" : ""}${build.top === i ? " is-held" : ""}">${touch ? "" : `<kbd>${T.key}</kbd>`}<span class="sw" style="background:${TOP_SW[i]}"></span>${T.name}</button>`).join("");
      } else {
        label = `Matches the ticket · serve it`;
        btns = `<button type="button" class="ds-act ds-serve" data-a="serve">${touch ? "" : "<kbd>Enter</kbd>"}Serve ✓</button>`;
      }
      const html = `<div class="ds-k">${label}</div><div class="ds-row">${toss}${btns}</div>`;
      if (html !== lastTray) { elTray.innerHTML = html; lastTray = html; }
      dropBtn.style.opacity = s === "scoop" ? "1" : "0.4";
      if (guided) tutor(s);
    };
    /** Practice order: one plain instruction per step. */
    const tutor = (s: Step) => {
      const w = want(s);
      const g = s === "cont" ? `Practice order: the clock starts after it. Read the ticket top to bottom. First the <b>${CONTAINERS[w].name.toLowerCase()}</b>:${touch ? " tap it below." : ` press <kbd>${CONTAINERS[w].key}</kbd> or click it.`}`
        : s === "scoop" ? (hold === w ? `Now ${touch ? "tap <b>Drop</b>" : "press <kbd>Space</kbd>"} when the scoop is right over the cone (the ring turns <b>green</b>).` : `Scoop 1 is <b>${fl(w)}</b>:${touch ? " tap its tub below." : ` press <kbd>${w + 1}</kbd> or click its tub.`}`)
        : s === "top" ? `Last item: <b>${TOPPINGS[w].name.toLowerCase()}</b>${touch ? ". Tap it." : `. Press <kbd>${TOPPINGS[w].key}</kbd>.`}`
        : s === "serve" ? `Everything is ticked off. ${touch ? "Tap <b>Serve</b>." : "Press <kbd>Enter</kbd> to serve."}`
        : `That's not on the ticket. ${touch ? "Tap <b>Toss last</b>" : "Press <kbd>X</kbd>"} to toss it.`;
      if (g !== lastTutor) { lastTutor = g; coach(hud, g); }
    };

    // 3D follows the build: container, scoops (wrong ones glow red), topping, and the needed tub glows
    const show3d = () => {
      contMeshes.forEach((m, i) => { m.visible = i === build.cont; });
      while (scoops.length > build.scoops.length) { const s = scoops.pop()!; coneG.remove(s); (s.material as THREE.Material).dispose(); }
      const base = BASE[Math.max(0, build.cont)];
      build.scoops.forEach((f, i) => {
        let s = scoops[i];
        if (!s) { s = new THREE.Mesh(ballGeo, new THREE.MeshStandardMaterial({ color: FLAVORS[f].col, roughness: 0.85 })); s.position.x = lean; coneG.add(s); scoops.push(s); }
        s.position.y = base + i * SC;
        const bad = f !== order.scoops[i], m = s.material as THREE.MeshStandardMaterial; m.emissive.set(bad ? "#a01010" : "#000000"); m.emissiveIntensity = bad ? 0.5 : 0;
      });
      topMeshes.forEach((m, i) => { m.visible = i === build.top; });
      const topS = scoops[scoops.length - 1];
      topG.position.set(topS ? topS.position.x : 0, topS ? topS.position.y : base - 0.1, 0);
      const s = step(), w = s === "scoop" && hint() ? want(s) : -1;
      tubRing.visible = w >= 0; if (w >= 0) tubRing.position.set(-1.9 + w * 0.76, 1.19, -0.55);
    };

    const nextCustomer = () => {
      if (guided) { guided = false; lastTutor = ""; coach(hud, `Practice done. The ${SHIFT}-second shift starts now: ${PASS} right orders to pass.`, 3200); }
      else k++;
      build.cont = -1; build.scoops = []; build.top = -1; hold = -1; held.visible = false; lean = 0;
      order = makeOrder(k, ctx.rand, false); orderMax = orderTime(order, k); orderT = orderMax;
      renderTicket();
    };

    const pickCont = (c: number) => {
      if (done) return;
      if (build.scoops.length || build.top >= 0) { say(`Toss the scoops first to swap the ${CONTAINERS[build.cont].name.toLowerCase()}${touch ? " (Toss last)" : ": <kbd>X</kbd>"}.`); ctx.sfx("tick"); return; }
      build.cont = c;
      if (c !== order.cont) { ctx.sfx("bad"); say(`That's ${CONTAINERS[c].a}. Order wants <b>${CONTAINERS[order.cont].a}</b>.${kb(CONTAINERS[order.cont].key)}`); }
      else { ctx.sfx("good"); if (!guided) coach(hud, ""); }
      renderTicket();
    };
    const pickFlavour = (f: number) => {
      if (done) return;
      const s = step();
      if (s === "cont") { say(`Start with the holder: <b>${CONTAINERS[order.cont].name}</b>.${kb(CONTAINERS[order.cont].key)}`); ctx.sfx("tick"); return; }
      if (s === "fix") { say(`Toss the wrong item first${touch ? " (Toss last)" : ": <kbd>X</kbd>"}.`); ctx.sfx("tick"); return; }
      if (s !== "scoop") { say(`That's all ${order.scoops.length} scoop${order.scoops.length > 1 ? "s" : ""}. ${s === "top" ? `Now the topping: <b>${TOPPINGS[order.top].name.toLowerCase()}</b>.` : "Serve it!"}`); ctx.sfx("tick"); return; }
      hold = f; (held.material as THREE.MeshStandardMaterial).color.set(FLAVORS[f].col); held.visible = true; ctx.sfx("tick");
      const w = want(s);
      if (f !== w) say(`That's <b>${fl(f)}</b>. Order wants <b>${fl(w)}</b>.${kb(String(w + 1))}`);
      else if (!guided) coach(hud, "");
      renderTicket();
    };
    const pickTop = (tp: number) => {
      if (done) return;
      const s = step();
      if (s !== "top") { say(order.top < 0 && s === "serve" ? "No topping on this order. Serve it!" : s === "fix" ? "Toss the wrong item first." : order.top < 0 ? "No topping on this order." : "Topping goes on last: holder and scoops first."); ctx.sfx("tick"); return; }
      build.top = tp;
      if (tp !== order.top) { ctx.sfx("bad"); say(`That's ${TOPPINGS[tp].name.toLowerCase()}. Order wants <b>${TOPPINGS[order.top].name.toLowerCase()}</b>.${kb(TOPPINGS[order.top].key)}`); }
      else { ctx.sfx("good"); if (!guided) coach(hud, ""); }
      renderTicket();
    };
    const toss = () => {
      if (done) return;
      if (build.top >= 0) build.top = -1;
      else if (build.scoops.length) { build.scoops.pop(); if (!build.scoops.length) lean = 0; }
      else if (build.cont >= 0) build.cont = -1;
      else return;
      ctx.sfx("tick"); pop(hud, "Tossed", "info", 50, 56);
      if (!guided) coach(hud, "");
      renderTicket();
    };
    const drop = () => {
      if (done) return;
      const s = step();
      if (s !== "scoop") { if (s === "fix") say(`Toss the wrong item first${touch ? " (Toss last)" : ": <kbd>X</kbd>"}.`); return; }
      const w = want(s);
      if (hold < 0) { ctx.sfx("tick"); say(`Load a flavour first: <b>${fl(w)}</b>.${kb(String(w + 1))}`); return; }
      const x = scooper.position.x - coneG.position.x, err = Math.abs(x - lean);
      if (err > TOL) {
        missed++; orderT = Math.max(0.01, orderT - 1.5); ctx.sfx("bad"); if (!still) flash(hud, "bad");
        pop(hud, "Missed the cone! −1.5 s", "bad", 50, 42);
        hold = -1; held.visible = false; renderTicket(); return;
      }
      lean = build.scoops.length ? lean * 0.5 + x * 0.35 : x * 0.5;
      const got = hold; build.scoops.push(got); hold = -1; held.visible = false;
      if (got !== w) {
        wrongs++; ctx.sfx("bad"); if (!still) flash(hud, "bad");
        verdict("bad", `That's ${fl(got)}`, `Order wants ${fl(w)}. ${touch ? "Tap Toss last" : "Press X"} to toss it.`, 2400);
      } else {
        const pts = guided ? 0 : Math.round(30 + 50 * (1 - err / TOL)); score += pts; ctx.sfx("good");
        pop(hud, guided ? "Nice drop!" : err < TOL * 0.35 ? `Perfect +${pts}` : `+${pts}`, err < TOL * 0.35 ? "gold" : "good", 50, 42);
      }
      renderTicket();
    };
    const serve = () => {
      if (done) return;
      if (build.cont < 0) { say("Build the order first: start with the cup or cone."); ctx.sfx("tick"); return; }
      const miss = needed();
      if (!miss) {
        const items = 1 + order.scoops.length + (order.top >= 0 ? 1 : 0), tip = guided ? 0 : 30 * items + Math.round(70 * Math.max(0, orderT / orderMax));
        score += tip; if (!guided) served++;
        ctx.sfx("cheer"); if (!still) flash(hud, "good");
        verdict("good", guided ? "Order right!" : `Order right! +${tip} tip`, guided ? "That's the whole job. Here comes the line!" : `${order.who} got ${describe(order)}.`);
      } else {
        if (!guided) failed++;
        ctx.sfx("bad"); if (!still) flash(hud, "bad");
        verdict("bad", `Wrong order: needed ${miss}`, `${order.who} wanted ${describe(order)}.`, 2600);
      }
      nextCustomer();
    };
    elTray.addEventListener("pointerdown", (e) => {
      const b = (e.target as HTMLElement).closest("button"); if (!b) return;
      e.preventDefault(); e.stopPropagation();
      const d = b.dataset;
      if (d.c != null) pickCont(+d.c); else if (d.f != null) pickFlavour(+d.f); else if (d.t != null) pickTop(+d.t); else if (d.a === "toss") toss(); else if (d.a === "serve") serve();
    });
    const CK: Record<string, number> = { KeyQ: 0, KeyW: 1, KeyE: 2 }, TK: Record<string, number> = { KeyA: 0, KeyS: 1, KeyD: 2 };
    const unsub = ctx.input.onPress((c) => {
      const m = /^(?:Digit|Numpad)([1-6])$/.exec(c);
      if (m) pickFlavour(+m[1] - 1);
      else if (c in CK) pickCont(CK[c]);
      else if (c in TK) pickTop(TK[c]);
      else if (c === "KeyX" || c === "Backspace" || c === "Delete") toss();
      else if (c === "Enter" || c === "NumpadEnter") serve();
      else if (c === "Space" || c === "Btn:drop" || c === "Tap") drop();
    });
    renderTicket();

    let camDist = 3, snapCam = false;
    const finish = () => {
      done = true; coach(hud, ""); qa({ phase: "done", step: "done", served, failed });
      try { localStorage.setItem("gt_dairy_shifts", String(+(localStorage.getItem("gt_dairy_shifts") ?? "0") + 1)); } catch { /* ignore */ }
      const final = Math.min(3000, score);
      ctx.finish({ score: final, passed: served >= PASS, display: `${served} order${served === 1 ? "" : "s"} right`, stats: [["Orders right", `${served} of ${served + failed}`], ["Wrong scoops", String(wrongs)], ["Missed drops", String(missed)]] });
    };
    const run: ActivityRun = {
      scene, camera,
      update(dt) {
        if (done) return;
        if (!guided) t -= dt;
        orderT -= dt; ph += dt * swingRate(k, guided);
        if (vT > 0) { vT -= dt; if (vT <= 0) elV.classList.remove("is-on"); }
        if ((mT -= dt) <= 0) { mT = 0.5; measure(); } // layout settles after start / on rotation
        // frame the swing on any aspect, in the part of the screen the ticket and tray leave free (phones are tall)
        const topY = coneG.position.y + BASE[Math.max(0, build.cont)] + build.scoops.length * SC;
        const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), lo = 0.88, hi = topY + 0.95;
        const band = Math.max(0.3, (win.bot - win.top) / win.h), ndc = 1 - (win.top + win.bot) / win.h; // free band: height fraction, centre (NDC)
        const wantD = Math.max((AMP + 0.4) / (tanH * camera.aspect), ((hi - lo) / 2 + 0.12) / (tanH * band));
        camDist += (wantD - camDist) * (snapCam ? 1 : Math.min(1, dt * 3)); snapCam = false;
        const cy = (lo + hi) / 2 - ndc * tanH * camDist;
        camera.position.set(0, cy + camDist * 0.18, coneG.position.z + camDist); camera.lookAt(0, cy, coneG.position.z);
        scooper.position.set(coneG.position.x + Math.sin(ph) * AMP, topY + 0.55, coneG.position.z);
        const x = scooper.position.x - coneG.position.x, aligned = Math.abs(x - lean) <= TOL, s = step();
        guide.visible = zone.visible = s === "scoop";
        guide.position.set(scooper.position.x, (scooper.position.y + topY) / 2, coneG.position.z); guide.scale.y = scooper.position.y - topY;
        guideMat.color.set(aligned ? "#3fbf6a" : "#ffffff"); guideMat.opacity = hold >= 0 ? 0.85 : 0.25;
        zone.position.set(coneG.position.x + lean, topY - 0.14, coneG.position.z);
        (zone.material as THREE.MeshBasicMaterial).color.set(aligned ? "#3fbf6a" : "#b31b1b");
        coneG.rotation.z = still ? 0 : Math.sin(ph * 0.7) * 0.02 * build.scoops.length;
        const frac = Math.max(0, orderT / orderMax);
        elBar.style.width = `${frac * 100}%`; elBar.classList.toggle("is-low", frac < 0.3);
        elSt.textContent = guided ? "Practice · no clock yet" : `${Math.max(0, Math.ceil(t))} s · ${served}/${PASS} right · ${Math.min(3000, score)} pts`;
        if (orderT <= 0) {
          if (!guided) failed++;
          ctx.sfx("bad"); if (!still) flash(hud, "bad");
          verdict(guided ? "info" : "bad", guided ? "Let's get the line moving" : "Too slow: the customer left", guided ? "The shift starts now." : `${order.who} wanted ${describe(order)}.`, 2400);
          nextCustomer();
        }
        qa({ phase: guided ? "guided" : "play", step: s, want: want(s), hold, built: build.scoops.length, x, lean, tol: TOL, aligned, served, failed, k, t, order: describe(order) });
        if (t <= 0) finish();
      },
      dispose() { unsub(); removeEventListener("resize", measure); hud.innerHTML = ""; hud.classList.remove("ds-hud"); hud.style.removeProperty("--ds-tkb"); hud.style.removeProperty("--ds-trh"); ballGeo.dispose(); disposables.forEach((d) => d.dispose()); },
      entry: { settle: () => { snapCam = true; run.update(0); } }, // framed for this screen from the first frame
    };
    return run;
  },
};
export default dairy;
