/**
 * Discovery (A9, docs/GAME-IMPROVEMENT-PLAN.md): the first time you walk into an area a small "Discovered: <area>"
 * stamp drifts in under the top of the screen and fades (no pop-up, nothing to dismiss, never takes input). Places
 * you pass (the building the HUD names) count quietly toward each area's progress, shown on the campus map (chips,
 * count line, a tick on explored rows). A few secrets — the floors of Fall Creek and Cascadilla gorges, under a gorge
 * bridge, up on a rooftop — get their own stamp. Saved on this device (localStorage, gt_disc_v1). `?nodisc` turns it
 * all off. Cost: a Set lookup and a few arithmetic checks 4× a second from main.ts updateContext.
 */
import "./discovery.css";
import { placeZone, placeName } from "./dom";
import type { PlaceEntry } from "./index";

export const DISC_OFF = typeof location !== "undefined" && new URLSearchParams(location.search).has("nodisc");
const KEY = "gt_disc_v1";

export interface Secret { id: string; name: string }
/** Fixed secret spots: down on the gorge trails beside the creek (within r m, below `maxY`, within ~10 m of the water). */
const SPOTS: (Secret & { x: number; z: number; r: number; maxY: number })[] = [
  { id: "fallcreek-floor", name: "Fall Creek gorge floor", x: 96, z: -620, r: 28, maxY: -11 },
  { id: "cascadilla-floor", name: "Cascadilla gorge floor", x: -258, z: 428, r: 40, maxY: -48 },
];
export const SECRETS: Secret[] = [...SPOTS.map(({ id, name }) => ({ id, name })), { id: "under-bridge", name: "Under a gorge bridge" }, { id: "rooftop", name: "Up on a rooftop" }];

interface Saved { z: string[]; p: string[]; s: string[] }
function load(): Saved {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "null"); if (v && Array.isArray(v.z) && Array.isArray(v.p) && Array.isArray(v.s)) return v; } catch { /* private mode, bad JSON */ }
  return { z: [], p: [], s: [] };
}

const st = { zones: new Set<string>(), places: new Set<string>(), secrets: new Set<string>() };
{ const s = load(); s.z.forEach((z) => st.zones.add(z)); s.p.forEach((p) => st.places.add(p)); s.s.forEach((x) => st.secrets.add(x)); }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ z: [...st.zones], p: [...st.places], s: [...st.secrets] })); } catch { /* quota / private mode */ } };

/** Read side for the campus map (ui/panels.ts). */
export const discovery = {
  off: DISC_OFF,
  seen: (id: string) => st.places.has(id),
  /** Explored / total places, for one area (zone name) or all of campus. */
  progress(all: PlaceEntry[], zone = ""): { seen: number; total: number } {
    let seen = 0, total = 0;
    for (const p of all) if (!zone || placeZone(p) === zone) { total++; if (st.places.has(p.id)) seen++; }
    return { seen, total };
  },
  secrets: () => ({ seen: SECRETS.filter((s) => st.secrets.has(s.id)).length, total: SECRETS.length }),
};

/** What main.ts tells the tracker about the player, 4× a second (outdoors). */
export interface DiscSample {
  x: number; y: number; z: number; grounded: boolean;
  /** The place the HUD names here (nearest named building within 40 m), if any. */
  place: PlaceEntry | null;
  terrain: number;
  /** On a building footprint (roof) / under a gorge bridge deck, by more than a storey? */
  onRoof: boolean; underBridge: boolean;
  /** Within ~10 m of gorge water (edges.ts zone 2). */
  byWater: boolean;
}

export function setupDiscovery(o: { parent: HTMLElement; blocked(): boolean; sound?(): void }) {
  const el = document.createElement("div");
  el.className = "gt-stamp"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); el.hidden = true;
  el.innerHTML = `<small></small><b></b>`;
  o.parent.appendChild(el);
  const queue: [string, string][] = [];
  let showing = false, timer = 0;
  const stats = { stamps: 0, log: [] as string[] };
  const next = () => {
    const it = queue.shift();
    if (!it) { showing = false; return; }
    showing = true;
    el.querySelector("small")!.textContent = it[0]; el.querySelector("b")!.textContent = it[1];
    el.hidden = false; el.classList.remove("is-in"); void el.offsetWidth; el.classList.add("is-in");
    o.sound?.();
    clearTimeout(timer);
    timer = window.setTimeout(() => { el.classList.remove("is-in"); timer = window.setTimeout(() => { el.hidden = true; next(); }, 450); }, 2600);
  };
  const stamp = (kicker: string, text: string) => {
    stats.stamps++; stats.log.push(`${kicker}: ${text}`);
    if (queue.length < 3) queue.push([kicker, text]);
    if (!showing) next();
  };

  const check = (s: DiscSample) => {
    if (DISC_OFF || o.blocked()) return;
    let dirty = false;
    const p = s.place;
    if (p) {
      if (!st.places.has(p.id)) { st.places.add(p.id); dirty = true; }
      const z = placeZone(p);
      if (z && !st.zones.has(z)) { st.zones.add(z); dirty = true; stamp("Discovered", z); }
    }
    if (s.grounded) {
      let sec: Secret | undefined;
      for (const q of SPOTS) if (!st.secrets.has(q.id) && s.byWater && s.y < q.maxY && Math.hypot(s.x - q.x, s.z - q.z) < q.r) sec = q;
      if (!sec && s.underBridge && !st.secrets.has("under-bridge")) sec = SECRETS.find((q) => q.id === "under-bridge");
      if (!sec && s.onRoof && !st.secrets.has("rooftop")) sec = SECRETS.find((q) => q.id === "rooftop");
      if (sec) { st.secrets.add(sec.id); dirty = true; const n = discovery.secrets(); stamp(`Secret found · ${n.seen}/${n.total}`, sec.name); }
    }
    if (dirty) save();
  };

  const api = {
    check, stats,
    state: () => ({ zones: [...st.zones], places: st.places.size, secrets: [...st.secrets] }),
    /** QA: forget everything (this device). */
    reset() { st.zones.clear(); st.places.clear(); st.secrets.clear(); save(); stats.stamps = 0; stats.log.length = 0; },
    spots: () => SPOTS.map((q) => ({ ...q })),
    label: (p: PlaceEntry) => placeName(p),
  };
  (window as unknown as { __gtDisc?: typeof api }).__gtDisc = api; // QA: scripts/qa/discovery.cjs
  return api;
}
