import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { Avatar } from "../../avatar";
import { coach, flash, pop, qa } from "../fx";

/**
 * CAMPUS TOUR GUIDE — on the real campus (ctx.world): walk BACKWARDS in front of a tour group along a real route,
 * reach each stop, and answer the group's question about it. Every run picks a new route: 4 stops from a pool of
 * real landmarks within ~260 m of the start marker, ordered as the shortest loop, never the previous run's route
 * (localStorage `gt_tour_last`). Questions are generated from client/public/campus/places.json (fact-checked:
 * docs/FACTCHECK.md): what is in it today, where on campus it is, the decade it opened ("who designed it" only for I. M. Pei / Richard Meier). The time limit scales with the
 * route's length. Walking too fast loses the group. Score ≤ 1000 (server: tour_guide).
 */
export interface Stop { fac: string; name: string; x: number; z: number }
/** The Tour Guide marker (east side of the Arts Quad, by Goldwin Smith). */
export const START = { x: 15, z: -205 };
/**
 * Route pool (game coords): every building here is in docs/FACTCHECK.md's checked table. Each stop point is ~5 m
 * outside the building's footprint (client/public/campus/buildings.json), on the side that keeps the most straight
 * walks to the other stops clear of other footprints. Generated offline (see CLEAR).
 */
export const POOL: Stop[] = [
  { fac: "2013", name: "Goldwin Smith Hall", x: 29.3, z: -205.2 },
  { fac: "2013A", name: "Klarman Hall", x: 94.5, z: -286.1 },
  { fac: "2047", name: "Olin Library", x: 27.7, z: -116.5 },
  { fac: "2001", name: "Morrill Hall", x: -91.6, z: -172.3 },
  { fac: "2011", name: "Stimson Hall", x: 69.9, z: -67.8 },
  { fac: "2003", name: "McGraw Hall", x: -93.6, z: -263.6 },
  { fac: "2008", name: "Lincoln Hall", x: 20.6, z: -373.6 },
  { fac: "2014", name: "Rockefeller Hall", x: 155.5, z: -208.6 },
  { fac: "2010T", name: "McGraw Tower", x: -76.1, z: -66.2 },
  { fac: "2010", name: "Uris Library", x: -127.4, z: -57.7 },
  { fac: "2006", name: "Andrew Dickson White House", x: 157.3, z: -133.3 },
  { fac: "2005", name: "Sage Chapel", x: -67.1, z: -23.3 },
  { fac: "2026", name: "Day Hall", x: 38.5, z: 10.8 },
  { fac: "2002", name: "White Hall", x: -95.6, z: -343.2 },
  { fac: "2076", name: "Physical Sciences Building", x: 156.1, z: -295.7 },
  { fac: "2087", name: "Uris Hall", x: 129.4, z: -52.7 },
  { fac: "2004", name: "Sibley Hall", x: -46, z: -421.8 },
  { fac: "2040", name: "Big Red Barn", x: 235.7, z: -150 },
  { fac: "2082", name: "Clark Hall", x: 210.3, z: -277.3 },
  { fac: "2019", name: "Baker Laboratory", x: 152.8, z: -391.8 },
  { fac: "3802", name: "Milstein Hall", x: 66.9, z: -426.7 },
  { fac: "2009", name: "Barnes Hall", x: -44.2, z: 53.3 },
  { fac: "2017", name: "Rand Hall", x: 119.8, z: -456.8 },
  { fac: "2020", name: "Willard Straight Hall", x: -118.8, z: 11.3 },
  { fac: "2086", name: "Herbert F. Johnson Museum of Art", x: -189.9, z: -408 },
  { fac: "2007", name: "Olive Tjaden Hall", x: -95.1, z: -423.4 },
];
/** Pairs of stops ("i-j", indices into POOL, i < j; "s-i" from START) whose straight walk crosses no other footprint. */
const CLEAR = new Set<string>([
  "s-0 0-1 0-2 0-3 0-4 0-5 0-6 0-9 0-10 0-13 0-15 0-16 0-25 1-4 1-6 1-7 1-10 1-13 1-14 1-15 1-18 1-19 1-20 1-22",
  "s-2 2-3 2-4 2-5 2-6 2-7 2-8 2-9 2-10 2-11 2-12 2-13 2-16 2-21 2-23 2-25 s-3 3-5 3-6 3-8 3-9 3-10 3-11 3-13",
  "3-16 3-24 3-25 s-4 4-5 4-7 4-8 4-9 4-10 4-11 4-12 4-13 4-14 4-15 4-19 s-5 5-6 5-8 5-11 5-13 5-16 5-20 5-24",
  "5-25 s-6 6-7 6-9 6-13 6-14 6-16 6-19 6-20 6-22 6-24 6-25 7-10 7-12 7-14 7-15 7-17 7-18 7-19 7-20 7-22 8-9",
  "8-11 8-13 8-15 8-16 8-21 8-23 8-25 s-9 9-11 9-15 9-21 9-23 9-24 10-12 10-14 10-15 10-17 10-19 10-20 10-22",
  "11-12 11-13 11-16 11-21 11-23 11-25 s-12 12-15 12-17 12-21 12-23 s-13 13-14 13-16 13-18 13-20 13-22 13-24",
  "13-25 14-15 14-18 14-19 14-20 14-22 15-17 15-19 15-20 15-22 15-24 s-16 16-19 16-20 16-24 16-25 19-20 19-22",
  "19-24 19-25 20-22 20-24 21-23 s-24 24-25 s-25",
].join(" ").split(" "));
const WALK = 4.6; // m/s, the guide's walking speed
const LAST_KEY = "gt_tour_last";
export interface Route { stops: Stop[]; walk: number }
let ROUTES: { s: number[]; walk: number }[] | null = null;
/** Every valid 4-stop route: the shortest loop START → a → b → c → d → START over the 24 orders, with every walked leg
 *  clear of buildings, 40–260 m long, and 350–900 m of walking in all. */
function allRoutes() {
  if (ROUTES) return ROUTES;
  const n = POOL.length, P = (i: number) => (i < 0 ? START : POOL[i]);
  const d = (a: number, b: number) => Math.hypot(P(a).x - P(b).x, P(a).z - P(b).z);
  const clear = (a: number, b: number) => CLEAR.has(a < 0 ? `s-${b}` : b < 0 ? `s-${a}` : a < b ? `${a}-${b}` : `${b}-${a}`);
  const perms: number[][] = []; const perm = (arr: number[], k = 0) => { if (k === arr.length) { perms.push(arr.slice()); return; } for (let i = k; i < arr.length; i++) { [arr[k], arr[i]] = [arr[i], arr[k]]; perm(arr, k + 1); [arr[k], arr[i]] = [arr[i], arr[k]]; } }; perm([0, 1, 2, 3]);
  const out: { s: number[]; walk: number }[] = [];
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let e = c + 1; e < n; e++) {
    const q = [a, b, c, e]; let best: number[] | null = null, bl = Infinity;
    for (const p of perms) { const s = p.map((i) => q[i]); const loop = d(-1, s[0]) + d(s[0], s[1]) + d(s[1], s[2]) + d(s[2], s[3]) + d(s[3], -1); if (loop < bl) { bl = loop; best = s; } }
    const s = best!, seq = [-1, ...s]; let walk = 0, ok = true;
    for (let i = 0; i < 4 && ok; i++) { const L = d(seq[i], seq[i + 1]); walk += L; ok = L >= 40 && L <= 260 && clear(seq[i], seq[i + 1]); }
    if (ok && walk >= 350 && walk <= 900) out.push({ s, walk });
  }
  return (ROUTES = out);
}
/** Pick this run's route: shares at most one stop with the previous route (else just differs from it). */
export function planRoute(rand: () => number, prev: string[] = []): Route {
  const all = allRoutes(), was = new Set(prev), key = (r: { s: number[] }) => r.s.map((i) => POOL[i].fac).sort().join(",");
  const prevKey = [...was].sort().join(",");
  let pool = all.filter((r) => r.s.filter((i) => was.has(POOL[i].fac)).length <= 1);
  if (!pool.length) pool = all.filter((r) => key(r) !== prevKey);
  if (!pool.length) pool = all;
  const r = pool[Math.floor(rand() * pool.length)];
  return { stops: r.s.map((i) => POOL[i]), walk: r.walk };
}
const lastRoute = (): string[] => { try { const v = JSON.parse(localStorage.getItem(LAST_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const saveRoute = (r: Route) => { try { localStorage.setItem(LAST_KEY, JSON.stringify(r.stops.map((s) => s.fac))); } catch { /* private mode */ } };
/** Time limit (s) for a route: a relaxed walk (1.6× the straight walking time) + time at the 4 stops + slack. */
export const timeLimit = (walk: number) => Math.round(60 + (walk / WALK) * 1.6 + 4 * 10);

// ───────────────────────── questions from places.json ─────────────────────────
interface Place { name: string; built?: number | null; architect?: string | null; use?: string | null; zone?: string | null; sources?: string[] }
/** "Who designed it?" only for the household-name architects; for everything else the visitors ask what's inside,
 *  where it is or when it opened (players: "nobody knows these"). */
const FAMOUS_ARCHITECT = /\bI\.? ?M\.? Pei\b|\bRichard Meier\b/i;
// the quads and the athletic fields are all part of Central Campus: never a wrong answer that overlaps the right one
const QUADS = new Set(["Arts Quad", "Ag Quad", "Engineering Quad"]);
const ZONES = new Set(["North Campus", "West Campus", "Central Campus", "Arts Quad", "Ag Quad", "Engineering Quad", "Collegetown", "Athletics"]); // the parts of campus a visitor would know
const overlaps = (a: string, b: string) => (a === "Central Campus" && (QUADS.has(b) || b === "Athletics")) || (b === "Central Campus" && (QUADS.has(a) || a === "Athletics"));
export interface Question { q: string; options: string[]; answer: number; source: string }
const STOPW = new Set(["and", "the", "of", "for", "with", "other", "new", "york", "state", "architect", "architects", "partners", "associates", "addition", "later", "additions"]);
const words = (t: string) => new Set(t.toLowerCase().replace(/&/g, " ").split(/[^a-zà-ÿ]+/).filter((w) => w.length > 2 && !STOPW.has(w)).map((w) => w.replace(/s$/, "")));
const shares = (a: string, b: string) => { const A = words(a); for (const w of words(b)) if (A.has(w)) return true; return false; };
function shuffle<T>(a: T[], rand: () => number) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function mc(q: string, right: string, wrong: string[], src: string, rand: () => number): Question | null {
  if (wrong.length < 3) return null;
  const opts = shuffle([right, ...shuffle(wrong.slice(), rand).slice(0, 3)], rand);
  return { q, options: opts, answer: opts.indexOf(right), source: src };
}
/**
 * One question about `fac`, of a kind not used yet on this tour where possible. Distractors come from the other
 * pool buildings and never share a meaningful word with the right answer (two "… Library" uses, two firms with
 * the same partner), so exactly one option is true for this building.
 */
export function questionFor(fac: string, places: Record<string, Place>, rand: () => number, used: Set<string>): Question | null {
  const p = places[fac]; if (!p) return null;
  const others = POOL.map((s) => places[s.fac]).filter((o): o is Place => !!o && o !== p);
  const src = `places.json ${fac}${p.sources?.[0] ? ` · ${p.sources[0]}` : ""}`;
  const make: Record<string, () => Question | null> = {
    architect: () => {
      const a = p.architect; if (!a || !FAMOUS_ARCHITECT.test(a)) return null;
      const wrong = [...new Set(others.map((o) => o.architect).filter((x): x is string => !!x && !/^cornell university$/i.test(x) && !shares(x, a)))];
      return mc(`Who designed ${p.name}?`, a, wrong, src, rand);
    },
    zone: () => {
      const z = p.zone; if (!z || !ZONES.has(z)) return null;
      const wrong = [...ZONES].filter((x) => x !== z && !overlaps(x, z));
      return mc(`Which part of campus is ${p.name} in?`, z, wrong, src, rand);
    },
    decade: () => {
      if (!p.built) return null;
      const dec = Math.floor(p.built / 10) * 10, wrong: string[] = [];
      for (let k = 2; k <= 15; k++) for (const sg of [-1, 1]) { const d = dec + sg * k * 10; if (d >= 1860 && d <= 2020) wrong.push(`${d}s`); }
      return mc(`In which decade did ${p.name} open?`, `${dec}s`, shuffle(wrong, rand).slice(0, 6), src, rand);
    },
    use: () => {
      const u = p.use; if (!u) return null;
      const wrong = [...new Set(others.map((o) => o.use).filter((x): x is string => !!x && !shares(x, u)))];
      return mc(`What will you find in ${p.name} today?`, u, wrong, src, rand);
    },
  };
  const kinds = shuffle(Object.keys(make), rand).sort((a, b) => Number(used.has(a)) - Number(used.has(b)));
  for (const k of kinds) { const q = make[k](); if (q) { used.add(k); return q; } }
  return null;
}

const tourGuide: Activity = {
  key: "tour_guide",
  title: "Campus Tour Guide",
  kicker: "ARTS QUAD · STUDENT JOB",
  headline: "Walk Backwards. Know Everything. Don't Trip.",
  dek: "Lead a group of visiting families on a real route across campus, a different one every time. Every question they ask has a sourced answer.",
  goal: "Lead the group to all 4 stops (follow the gold beacon) and answer at least 3 visitors' questions right.",
  controls: [{ key: "W / ↑ / stick up", does: "Walk (backwards!) toward the next stop" }, { key: "A D / ← → / stick", does: "Step sideways" }, { key: "1–4 / tap", does: "Answer a visitor's question" }],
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
    const places: Record<string, Place> = await fetch("/campus/places.json").then((r) => r.json()).catch(() => ({}));
    const route = planRoute(ctx.rand, lastRoute()); saveRoute(route);
    const STOPS = route.stops, LIMIT = timeLimit(route.walk), usedKinds = new Set<string>();
    const added: THREE.Object3D[] = [];
    const me = new Avatar({ hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#e0ac69", hat: 2, goose: false, jersey: 0 }, "Guide");
    scene.add(me.root); added.push(me.root);
    const group = Array.from({ length: 6 }, (_, i) => {
      const a = new Avatar({ hoodie: ["#2f6db3", "#d9d2c3", "#3e6b4f", "#c9772b", "#6b4fa0", "#3a3a3a"][i], pants: "#6d6a63", skin: ["#f1c9a5", "#c68c5e", "#e0ac69", "#7a4b2a", "#f1c9a5", "#a56b43"][i], hat: i % 3 === 0 ? 2 : 0, goose: i === 4, jersey: 0 });
      scene.add(a.root); added.push(a.root); return { a, off: new THREE.Vector2((i % 3) - 1, 1.6 + Math.floor(i / 3) * 1.2) };
    });
    // stop markers: soft rings + a tall light beacon on the NEXT stop
    const stopRings = STOPS.map((s) => { const r = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.8, 40), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.8, side: THREE.DoubleSide })); r.rotation.x = -Math.PI / 2; r.position.set(s.x, h(s.x, s.z) + 0.08, s.z); scene.add(r); added.push(r); return r; });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 60, 12, 1, true), new THREE.MeshBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    scene.add(beacon); added.push(beacon);
    const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.2, 4000);
    const pos = new THREE.Vector3(15, 0, -205); pos.y = h(pos.x, pos.z);
    let face = 0; // the guide FACES the group (so walks backwards toward the next stop)
    const hud = ctx.hud;
    hud.innerHTML = `<div style="position:absolute;inset:0;pointer-events:none;font-family:var(--sans,system-ui);color:#1e1f1b">
      <div style="position:absolute;top:16px;left:16px;max-width:calc(60% - 24px);background:#f3efe7;padding:10px 14px;border-radius:3px"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">NEXT STOP</div><div class="tg-n" style="font-family:var(--serif,Georgia);font-size:clamp(18px,5vw,22px);line-height:1.1"></div><div class="tg-d" style="font:500 12px var(--sans)"></div><div class="tg-p" style="font:600 10px var(--sans);letter-spacing:.12em;color:#7a776c;margin-top:4px"></div></div>
      <div style="position:absolute;top:16px;right:16px;max-width:calc(40% - 16px);background:#f3efe7;padding:10px 14px;border-radius:3px;text-align:right"><div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">SCORE · GROUP</div><div class="tg-s" style="font-family:var(--serif,Georgia);font-size:22px">0</div><div class="tg-g" style="font:500 12px var(--sans)"></div></div>
      <div class="tg-q" style="position:absolute;left:50%;bottom:${ctx.input.touch ? "calc(72px + var(--sab,0px))" : "16px"};transform:translateX(-50%);width:min(640px,94vw);pointer-events:auto"></div></div>`;
    const $ = (s: string) => hud.querySelector(s) as HTMLElement;
    let stop = 0, score = 0, t = 0, asking = false, atStop = false, lostT = 0, stumbles = 0, done = false, correct = 0, curAns = -1;
    const ask = () => {
      const s = STOPS[stop], q = questionFor(s.fac, places, ctx.rand, usedKinds);
      atStop = true; ctx.sfx("whistle"); coach(hud, "");
      if (!q) { score += 80; pop(hud, `${s.name} ✓  +80`, "gold"); setTimeout(next, 900); return; }
      asking = true; curAns = q.answer;
      $(".tg-q").innerHTML = `<div style="background:#f8f5ee;border-top:3px solid #b31b1b;border-radius:4px;padding:14px 16px;box-shadow:0 20px 50px rgba(0,0,0,.3)">
        <div style="font:600 10px var(--sans);letter-spacing:.16em;color:#7a776c">A VISITOR ASKS</div><div style="font-family:var(--serif,Georgia);font-size:22px;margin:4px 0 10px">${q.q}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${q.options.map((o, k) => `<button data-k="${k}" style="min-height:48px;text-align:left;padding:8px 10px;border:1px solid #1e1f1b;border-radius:3px;background:#fffdf9;font:500 14px var(--sans);cursor:pointer">${k + 1}. ${o}</button>`).join("")}</div></div>`;
      const answer = (k: number) => {
        if (!asking) return; asking = false;
        const ok = k === q.answer; if (ok) { correct++; score += 160; ctx.sfx("good"); flash(hud, "good"); pop(hud, "+160", "gold", 50, 40); } else { score += 20; ctx.sfx("bad"); flash(hud, "bad"); pop(hud, "+20", "bad", 50, 40); }
        $(".tg-q").innerHTML = `<div style="background:#f8f5ee;border-radius:4px;padding:12px 16px;font-family:var(--serif,Georgia);font-size:20px">${ok ? "“Oh, neat!”" : `“Hm, I read it was ${q.options[q.answer]}.”`} <span style="font:400 11px var(--sans);color:#8a877c">Source: ${q.source}</span></div>`;
        setTimeout(() => { $(".tg-q").innerHTML = ""; next(); }, 1600);
      };
      hud.querySelectorAll<HTMLButtonElement>("[data-k]").forEach((b) => (b.onclick = () => answer(+b.dataset.k!)));
      unsubQ = ctx.input.onPress((c) => { const m = /^Digit([1-4])$/.exec(c); if (m) answer(+m[1] - 1); });
    };
    let unsubQ: () => void = () => {};
    coach(hud, ctx.input.touch ? "Drag up on the left side to walk toward the <b>gold beacon</b>. You walk backwards, facing your group." : "Hold <kbd>W</kbd> / <kbd>↑</kbd> to walk toward the <b>gold beacon</b>. You walk backwards, facing your group.");
    const next = () => { unsubQ(); atStop = false; stop++; if (stop >= STOPS.length) finish(); else pop(hud, `Next: ${STOPS[stop].name}`, "info", 50, 30); };
    const finish = () => {
      if (done) return; done = true; coach(hud, "");
      // time bonus as on the original ~480 m route (200 − seconds), normalised to this route's length
      const final = Math.max(0, Math.min(1000, score + Math.max(0, 200 - Math.round(t * 480 / route.walk)) - stumbles * 25));
      ctx.finish({ score: final, passed: correct >= 3, display: `${correct} of ${STOPS.length} questions nailed`, stats: [["Route", STOPS.map((x) => x.name).join(" → ")], ["Stumbles", String(stumbles)], ["Time", `${Math.round(t)} of ${LIMIT} s`]] });
    };
    return {
      scene, camera,
      update(dt) {
        if (done) return;
        t += dt;
        const target = STOPS[Math.min(stop, STOPS.length - 1)];
        const st = ctx.input.stick, toStop = new THREE.Vector2(target.x - pos.x, target.z - pos.z);
        $(".tg-n").textContent = target.name; $(".tg-d").textContent = `${Math.round(toStop.length())} m · follow the gold beacon`; $(".tg-p").textContent = `STOP ${Math.min(stop + 1, STOPS.length)} OF ${STOPS.length} · ${Math.max(0, Math.ceil(LIMIT - t))} S LEFT`;
        beacon.position.set(target.x, h(target.x, target.z) + 30, target.z);
        stopRings.forEach((r, i) => (r.visible = i >= stop));
        const dir = toStop.clone().normalize(), side = new THREE.Vector2(-dir.y, dir.x);
        if (!atStop) {
          // movement: stick y = walk (backwards) toward the stop; the guide faces the group the whole time
          const speed = 4.6, mv = dir.clone().multiplyScalar(st.y * speed * dt).add(side.clone().multiplyScalar(st.x * speed * dt));
          pos.x += mv.x; pos.z += mv.y; pos.y = h(pos.x, pos.z);
          face = Math.atan2(dir.x, dir.y);
          if (toStop.length() < 3.6) ask();
        }
        me.root.position.copy(pos); me.root.rotation.y = face; me.anim = Math.hypot(st.x, st.y) > 0.1 && !atStop ? 1 : 0; me.tick(dt, 2);
        // the group follows at a polite distance, facing the guide
        let lost = 0;
        group.forEach(({ a, off }, i) => {
          const ang = face, gx = pos.x + Math.sin(ang) * (-off.y) + Math.cos(ang) * off.x, gz = pos.z + Math.cos(ang) * (-off.y) - Math.sin(ang) * off.x;
          const rp = a.root.position, d = Math.hypot(gx - rp.x, gz - rp.z), k = Math.min(1, dt * (1.5 + i * 0.1));
          rp.x += (gx - rp.x) * k; rp.z += (gz - rp.z) * k; rp.y = h(rp.x, rp.z);
          a.root.lookAt(pos.x, rp.y, pos.z); a.root.rotateY(Math.PI); a.anim = d > 0.3 ? 1 : 0; a.tick(dt, 1);
          if (Math.hypot(pos.x - rp.x, pos.z - rp.z) > 8) lost++;
        });
        if (lost > 2) { lostT += dt; if (lostT > 1.5) { stumbles++; score = Math.max(0, score - 15); lostT = 0; ctx.sfx("bad"); pop(hud, "Wait for them!  −15", "bad", 50, 55); } }
        $(".tg-s").textContent = String(Math.min(1000, score)); $(".tg-g").textContent = lost > 2 ? "Slow down! You're losing them" : "Group with you";
        // camera: behind the group, looking past the guide toward the next stop, so "up" on the stick is "toward the beacon"
        const back = -8.5 - (camera.aspect < 0.8 ? 4 : 0);
        const cam = new THREE.Vector3(pos.x + dir.x * back, pos.y + 5.6, pos.z + dir.y * back);
        camera.position.lerp(cam, Math.min(1, dt * 3)); camera.lookAt(pos.x + dir.x * 14, pos.y + 0.8, pos.z + dir.y * 14);
        qa({ stop, n: STOPS.length, dist: toStop.length(), asking, answer: curAns, correct, lost, route: STOPS.map((x) => x.fac), walk: Math.round(route.walk), limit: LIMIT, t });
        if (t > LIMIT) finish();
      },
      dispose() { unsubQ(); for (const o of added) scene.remove(o); hud.innerHTML = ""; },
    };
  },
};
export default tourGuide;
