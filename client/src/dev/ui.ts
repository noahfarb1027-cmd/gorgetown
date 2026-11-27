// Standalone preview of the editorial UI against a mock HudHost. See client/dev/ui.html for URL params.
import { createHud, runLanding, type HudHost, type PlaceEntry } from "../ui/index";
import { codeFlow, emailFlow, profileFlow, _setProgress } from "../ui/landing";
import type { PlaceFacts } from "../world/types";

const qs = new URLSearchParams(location.search);
const state = qs.get("state") ?? "hud", mobile = qs.get("mobile") === "1", scene = qs.get("scene") ?? "day";

// ── a photo-like stand-in for the 3D view (also what the mock "photograph" returns) ──
const canvas = document.getElementById("game") as HTMLCanvasElement;
function paintScene() {
  const w = (canvas.width = innerWidth * Math.min(2, devicePixelRatio)), h = (canvas.height = innerHeight * Math.min(2, devicePixelRatio));
  const g = canvas.getContext("2d")!, hz = h * 0.56;
  const sky = { day: ["#5f8fc4", "#b9d2e6", "#e9e6da"], night: ["#070b18", "#141d33", "#2a3147"], bright: ["#dfeaf2", "#f4f4ee", "#fbf8ee"] }[scene] ?? ["#5f8fc4", "#b9d2e6", "#e9e6da"];
  const sg = g.createLinearGradient(0, 0, 0, hz); sky.forEach((c, i) => sg.addColorStop(i / 2, c)); g.fillStyle = sg; g.fillRect(0, 0, w, hz);
  g.fillStyle = scene === "night" ? "#1a2233" : "#8fa3ad"; g.beginPath(); g.moveTo(0, hz); for (let x = 0; x <= w; x += w / 40) g.lineTo(x, hz - h * 0.05 - Math.sin(x / w * 7) * h * 0.02 - Math.sin(x / w * 23) * h * 0.006); g.lineTo(w, hz); g.fill();
  const lawn = g.createLinearGradient(0, hz, 0, h); (scene === "night" ? ["#1c2a22", "#0e1611"] : scene === "bright" ? ["#dcdcc4", "#c9cbb0"] : ["#7f8f5c", "#5f7146"]).forEach((c, i) => lawn.addColorStop(i, c)); g.fillStyle = lawn; g.fillRect(0, hz, w, h - hz);
  const stone = scene === "night" ? "#2c2f3a" : "#b9ad98", shade = scene === "night" ? "#1d2029" : "#8f8676", u = h / 100;
  const block = (x: number, bw: number, bh: number, c: string) => { g.fillStyle = c; g.fillRect(w / 2 + x * u, hz - bh * u + 2 * u, bw * u, bh * u); };
  block(-46, 62, 20, stone); block(-52, 8, 24, shade); block(16, 9, 24, shade); block(-22, 14, 26, stone);
  g.fillStyle = scene === "night" ? "#3a3f52" : "#5d6670"; g.beginPath(); g.moveTo(w / 2 - 48 * u, hz - 18 * u); g.lineTo(w / 2 - 15 * u, hz - 31 * u); g.lineTo(w / 2 + 18 * u, hz - 18 * u); g.fill();
  block(34, 7, 46, stone); g.beginPath(); g.moveTo(w / 2 + 33 * u, hz - 44 * u); g.lineTo(w / 2 + 37.5 * u, hz - 56 * u); g.lineTo(w / 2 + 42 * u, hz - 44 * u); g.fill();
  g.fillStyle = scene === "night" ? "#f1d58a" : "#4a4f58"; for (let i = 0; i < 9; i++) for (let j = 0; j < 2; j++) g.fillRect(w / 2 + (-42 + i * 6.4) * u, hz - (13 - j * 7) * u, 2.2 * u, 4 * u);
  g.fillStyle = scene === "night" ? "#2b3340" : "#d8d2c2"; g.beginPath(); g.moveTo(w * 0.42, h); g.lineTo(w / 2 - 17 * u, hz + 2 * u); g.lineTo(w / 2 - 13 * u, hz + 2 * u); g.lineTo(w * 0.62, h); g.fill();
}
paintScene(); addEventListener("resize", paintScene);

// ── mock world: real places, coords from buildings.json, facts from data/styles/*.places.json ──
const factFiles = import.meta.glob("../../../data/styles/*.places.json", { eager: true, import: "default" }) as Record<string, Record<string, PlaceFacts>>;
const FACTS: Record<string, PlaceFacts> = Object.assign({}, ...Object.values(factFiles));
// [fac, zone, kind, enterable] for well-known places that may not have research facts yet
const EXTRA: [string, string, string, boolean][] = [
  ["2013", "Arts Quad", "academic", true], ["2013A", "Arts Quad", "academic", true], ["2010", "Arts Quad", "library", true], ["2047", "Arts Quad", "library", true],
  ["2004", "Arts Quad", "academic", false], ["2008", "Arts Quad", "academic", false], ["2003", "Arts Quad", "academic", false], ["2001", "Arts Quad", "academic", false], ["2086", "Arts Quad", "landmark", true],
  ["2020", "Central Campus", "dining", true], ["2005", "Central Campus", "landmark", true], ["2009", "Central Campus", "landmark", false], ["3002", "Central Campus", "academic", false], ["2033A", "Central Campus", "dining", true],
  ["1024", "Central Campus", "landmark", false], ["2082", "Central Campus", "academic", false], ["2044A", "Engineering Quad", "academic", false],
  ["2000", "Engineering Quad", "academic", true], ["2045", "Engineering Quad", "academic", false], ["2051", "Engineering Quad", "academic", false], ["2044", "Engineering Quad", "academic", false],
  ["1027", "Ag Quad", "library", true], ["1026", "Ag Quad", "academic", false], ["1080S", "Ag Quad", "dining", false], ["1041A", "Ag Quad", "dining", false],
  ["3009", "North Campus", "residence", false], ["3018", "North Campus", "residence", false], ["3026", "North Campus", "residence", false], ["3212", "North Campus", "dining", true], ["3204", "North Campus", "dining", true], ["3221", "North Campus", "dining", false], ["3003", "North Campus", "residence", false], ["2616", "North Campus", "athletics", false],
  ["3034", "West Campus", "residence", false], ["3033", "West Campus", "residence", false], ["3032", "West Campus", "residence", false], ["3031", "West Campus", "residence", false], ["3035", "West Campus", "residence", false],
  ["2016", "Collegetown", "landmark", false], ["3001", "Collegetown", "residence", false],
  ["1001", "Athletics", "athletics", true], ["2613", "Athletics", "athletics", true], ["2611", "Athletics", "athletics", false], ["2631", "Athletics", "athletics", false], ["2603B", "Athletics", "athletics", false],
];
const kindOf = (f: PlaceFacts) => { const u = `${f.use ?? ""}`.toLowerCase(); return /dining|caf[eé]|eatery/.test(u) && !/residen/.test(u) ? "dining" : /residen|dorm/.test(u) ? "residence" : /athlet|gym|rink|arena|fitness|recreation/.test(u) ? "athletics" : /librar/.test(u) ? "library" : "academic"; };

async function loadPlaces(): Promise<PlaceEntry[]> {
  const d = await (await fetch("/campus/buildings.json")).json() as { buildings: { code?: string; fac?: string; name: string; ring: [number, number][] }[] };
  const best = new Map<string, { name: string; x: number; z: number; n: number }>();
  for (const b of d.buildings) {
    const c = String(b.code ?? b.fac ?? ""); if (!c) continue;
    const n = b.ring.length, x = b.ring.reduce((s, p) => s + p[0], 0) / n, z = b.ring.reduce((s, p) => s + p[1], 0) / n;
    if (!best.has(c) || best.get(c)!.n < n) best.set(c, { name: b.name, x, z, n });
  }
  const out = new Map<string, PlaceEntry>();
  for (const [fac, zone, kind, enterable] of EXTRA) { const b = best.get(fac); if (b) out.set(fac, { id: fac, fac, name: b.name, zone, x: b.x, z: b.z, kind, enterable, facts: FACTS[fac] ?? null }); }
  for (const [fac, f] of Object.entries(FACTS)) { const b = best.get(fac); if (b && !out.has(fac)) out.set(fac, { id: fac, fac, name: b.name, zone: f.zone ?? "Central Campus", x: b.x, z: b.z, kind: kindOf(f), enterable: f.enterable, facts: f }); }
  if (qs.get("long")) out.set("long", { id: "long", name: "Computing & Information Science Building and Tisch University Professors' Reading Room", zone: "Engineering Quad", x: 288, z: 287, kind: "academic", facts: null });
  return [...out.values()];
}

async function main() {
  if (mobile) {   // the game mounts these itself on touch devices (player.ts)
    const joy = document.createElement("div"); joy.className = "joy"; joy.innerHTML = `<div class="joy-knob"></div>`;
    const jump = document.createElement("button"); jump.className = "jump-btn"; jump.textContent = "⤒";
    document.body.append(joy, jump);
  }
  if (state === "landing") {
    const t0 = performance.now(), prog = () => { const p = qs.has("pct") ? +qs.get("pct")! : Math.min(100, (performance.now() - t0) / 60); return { pct: p, label: p < 40 ? "Laying out campus" : "Raising buildings" }; };
    const auth = qs.get("auth");
    if (auth) { _setProgress(prog); const r = () => {}; auth === "code" ? codeFlow(r, "nef36@cornell.edu") : auth === "profile" ? profileFlow(r, "nef36@cornell.edu") : emailFlow(r); return; }
    const s = await runLanding({ progress: prog });
    console.log("entered", s);
  }
  const places = await loadPlaces();
  const start = places.find((p) => p.id === (qs.get("at") ?? "2013")) ?? places[0];
  const me = { x: start.x - 62, z: start.z + 8, ry: -Math.PI / 2 };
  let map: HudHost["map"] = null;
  if (qs.get("map") !== "0") try { const b = await (await fetch("/campus/ortho/central.json")).json(); map = { url: "/campus/ortho/central.jpg", ...b }; } catch { /* placeholder */ }
  const others = Array.from({ length: 14 }, (_, i) => ({ name: `Player ${i + 1}`, x: me.x + Math.cos(i * 2.4) * (60 + i * 38), z: me.z + Math.sin(i * 2.4) * (60 + i * 38) }));
  const host: HudHost = {
    places: () => places, player: () => me, map,
    goTo: (id) => { const p = places.find((x) => x.id === id)!; me.x = p.x - 40; me.z = p.z + 10; arrive(p); hud.toast(`Walking to ${p.facts?.name ?? p.name}`); },
    photograph: () => new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.92)),
    emote: (e) => hud.toast(`You ${e}`), say: (t) => hud.toast(`You: ${t}`),
    online: () => others,
  };
  const hud = createHud({ name: "Noah F", guestName: qs.get("guest") ? "Noah" : undefined }, host, { touch: mobile || undefined });
  const arrive = (p: PlaceEntry) => { hud.setPlace(["Central Campus", p.zone], p.facts?.name ?? p.name); hud.setFocus(p); hud.setPrompt(p.enterable ? `Enter ${p.facts?.short ?? p.facts?.name ?? p.name}` : null, () => hud.toast("Going inside…")); };
  arrive(qs.get("long") ? places.find((p) => p.id === "long")! : start);
  hud.setOnline(23); hud.setBux(1250); hud.setWeather("34°F · Light snow"); hud.setClock("4:12 PM");
  if (qs.get("toast")) hud.toast("Maya R: Go Big Red!", 60000);
  const click = (a: string) => document.querySelector<HTMLElement>(`.gt-hud [data-a="${a}"]`)?.click();
  if (state === "map") { hud.openMap(); const sel = qs.get("sel"); if (sel) setTimeout(() => document.querySelector<HTMLElement>(`.gt-row[data-id="${sel}"]`)?.click(), 300); }
  else if (state === "place" || state === "connections" || state === "help" || state === "photo") click(state);
  else if (state === "say") click("say");
  if (qs.get("nofocus")) hud.setFocus(null);
  Object.assign(window, { hud, host });
}
main();
