/**
 * Real-life interior specs (data/interiors/<fac>.json → scripts/build_interiors.mjs → /campus/interiors.json),
 * lazy-loaded on the first building entry, plus the text → material / lighting / ceiling classifiers that turn the
 * spec's prose ("Ohio stone to sill height, yellow brick above", "exposed concrete waffle slab") into kit surfaces.
 */
import type { Surf, Col } from "../kit/parts";

export interface SpecRoom { name: string; kind: string; size?: number[]; floor?: string; walls?: string; ceiling?: string; furn?: string[]; feat?: string[]; col?: string[]; cap?: number; mood?: { pal?: string[]; k?: number; bright?: number; temp?: string } }
export interface Spec {
  name?: string; src: number; conf?: string; era?: string; pal?: string[]; mood?: { pal?: string[]; k?: number; bright?: number; temp?: string };
  entry?: { type?: string; desc?: string; floor?: string; walls?: string; ceiling?: string; light?: string; feat?: string[] };
  rooms?: SpecRoom[];
}

let specs: Record<string, Spec> | null = null, loading: Promise<Record<string, Spec>> | null = null;
/** Fetch once (first entry); later calls return the cached table. Never throws: no file → no specs. */
export function loadSpecs(): Promise<Record<string, Spec>> {
  if (specs) return Promise.resolve(specs);
  loading ??= fetch("/campus/interiors.json").then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => (specs = (d ?? {}) as Record<string, Spec>));
  return loading;
}
export function specFor(fac: string): Spec | null { return (specs && specs[fac]) || null; }
/** For tests / dev: inject a table. */
export function setSpecs(d: Record<string, Spec>) { specs = d; }

// ───────────────────────── colour helpers ─────────────────────────
export function lum(c: string) { const n = parseInt(c.slice(1), 16); return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; }
/** Lightest / darkest / most saturated palette entries. */
export function pal(cols: string[] | undefined) {
  const c = (cols ?? []).filter((x) => /^#[0-9a-f]{6}$/i.test(x));
  const by = [...c].sort((a, b) => lum(b) - lum(a));
  const sat = (x: string) => { const n = parseInt(x.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return Math.max(r, g, b) - Math.min(r, g, b); };
  return { light: by[0], dark: by[by.length - 1], mid: by[Math.floor(by.length / 2)], accent: [...c].sort((a, b) => sat(b) - sat(a))[0], all: c };
}

// ───────────────────────── text classifiers ─────────────────────────
const has = (s: string | undefined, re: RegExp) => !!s && re.test(s.toLowerCase());
/** Named colours that appear in spec prose. */
const NAMED: [RegExp, string][] = [
  [/yellow brick/, "#c9a463"], [/red brick|brick red/, "#a5563e"], [/white marble/, "#ece8df"], [/red marble/, "#8e2f2a"], [/green marble/, "#4f6b55"],
  [/ohio stone|sandstone|buff/, "#cbb48a"], [/limestone|indiana/, "#ddd2b8"], [/llenroc|bluestone|grey stone|gray stone/, "#9c968a"],
  [/oak/, "#8a6238"], [/walnut|mahogany|dark wood/, "#5a3a24"], [/maple|birch|ash|light wood|blond/, "#c9a271"], [/cherry/, "#7a3f28"],
  [/sage|celadon|mint/, "#b9c7b0"], [/mauve|dusty rose|rose-/, "#8b6668"],
  [/white/, "#f1efe9"], [/cream|ivory/, "#ece2c8"], [/blue/, "#2f4f7f"], [/green/, "#4a6a4a"], [/red|crimson/, "#7a2a24"], [/gr[ae]y/, "#a8a7a2"], [/black/, "#2a2826"],
];
export function namedColour(s: string | undefined): string | undefined {
  if (!s) return; const t = s.toLowerCase();
  for (const [re, c] of NAMED) if (re.test(t)) { const k = /\bdark/.test(t) ? 0.5 : /\b(light|pale)\b/.test(t) ? 1.25 : 1; if (k === 1) return c; const n = parseInt(c.slice(1), 16), f = (v: number) => Math.min(255, Math.round(v * k)).toString(16).padStart(2, "0"); return `#${f((n >> 16) & 255)}${f((n >> 8) & 255)}${f(n & 255)}`; }
  if (/\bdark\b/.test(t)) return "#4a4540";
}

/** Floor surface from text, or null when the text says nothing usable. */
export function floorSurf(s: string | undefined, fallbackCol?: Col): Surf | null {
  if (!s) return null; const t = s.toLowerCase();
  if (/raked|tiered/.test(t) && !/(wood|carpet|tile|concrete|stone)/.test(t)) return null;
  if (/terrazzo/.test(t)) return { mat: "terrazzo", color: namedColour(t) ?? "#cdc5b3" };
  if (/marble/.test(t)) return { mat: "marble", color: namedColour(t) ?? "#e2dccf" };
  if (/checker|black and white|black-and-white/.test(t)) return { mat: "checker", color: "#ffffff" };
  if (/mosaic|encaustic|quarry|ceramic|\btile/.test(t)) return { mat: /large|porcelain/.test(t) ? "tileBig" : "tile", color: namedColour(t) ?? "#b9a88e" };
  if (/parquet|herringbone|chevron/.test(t)) return { mat: "chevron", color: namedColour(t) ?? "#9a6c40" };
  if (/turf|artificial grass|synthetic grass|astroturf/.test(t)) return { mat: "turf", color: "#3f7f3a" };
  if (/carpet/.test(t)) return { mat: "carpet", color: namedColour(t.replace(/carpet/, "")) ?? (fallbackCol as string) ?? "#7d6a5e" };
  if (/ice/.test(t) && !/office|service/.test(t)) return { mat: "ice", color: "#eef4f7" };
  if (/rubber|sport|resilient|linoleum|vinyl|vct/.test(t)) return { mat: "polish", color: namedColour(t) ?? "#8a8a84" };
  if (/wood|oak|maple|hardwood|plank|timber|board|dance floor|sprung/.test(t)) return { mat: "planks", color: namedColour(t) ?? "#a57c50" };
  if (/slate|flagstone|bluestone|stone|flag/.test(t)) return { mat: "flags", color: namedColour(t) ?? "#a8a090" };
  if (/concrete|cement|epoxy/.test(t)) return { mat: "concrete", color: namedColour(t) ?? "#a9a69e" };
  return null;
}
/** Wall surface (+ optional dado band) from text. */
export function wallSurf(s: string | undefined, fallbackCol?: Col): { wall: Surf; dado?: { h: number; mat: string; color: Col } | null } | null {
  if (!s) return null; const t = s.toLowerCase();
  // "Ohio stone up to the window sills, yellow brick above" → stone dado + brick field
  const below = t.match(/([a-z ]+?)\s+(?:up )?to (?:the )?(?:window )?sill[s]?(?: height)?,?\s+([a-z ]+?) above/);
  if (below) { const lo = wallSurf(below[1]), hi = wallSurf(below[2]); if (lo && hi) return { wall: hi.wall, dado: { h: 1.6, mat: lo.wall.mat, color: lo.wall.color } }; }
  const panel = /panel|wainscot|oak-lined|wood-lined|timber-lined/.test(t);
  let wall: Surf | null = null;
  if (/board-formed|board formed|béton|exposed concrete|poured concrete|concrete/.test(t)) wall = { mat: /board/.test(t) ? "boardform" : "concrete", color: "#cfcbc3" };
  else if (/brick/.test(t)) wall = { mat: "brick", color: namedColour(t) ?? "#a5563e" };
  else if (/cinder|cmu|concrete block|block wall|glazed block/.test(t)) wall = { mat: /glazed/.test(t) ? "glazed" : "cmu", color: namedColour(t) ?? "#dedbd2" };
  else if (/marble/.test(t)) wall = { mat: "marble", color: namedColour(t) ?? "#e8e2d6" };
  else if (/llenroc|bluestone|rubble|ashlar|ithaca stone|fieldstone|carved stone|stone/.test(t) && !/limestone|sandstone|ohio/.test(t)) wall = { mat: "llenroc", color: namedColour(t) ?? "#a49d90" };
  else if (/limestone|indiana/.test(t)) wall = { mat: "limestone", color: "#ddd2b8" };
  else if (/sandstone|ohio stone/.test(t)) wall = { mat: "sandstone", color: "#cbb48a" };
  else if (/glazed tile|ceramic tile|subway tile/.test(t)) wall = { mat: "glazed", color: namedColour(t) ?? "#e6e2d6" };
  else if (/book-lined|book lined|lined with books|bookshel/.test(t)) wall = { mat: "flat", color: (fallbackCol as string) ?? "#d9cfb8" };
  else if (/wood|oak|walnut|timber|paneled|panelled|cherry|mahogany/.test(t) && !panel) wall = { mat: "grain", color: namedColour(t) ?? "#7a5232" };
  else if (/plaster|painted|drywall|gypsum|white|cream/.test(t)) wall = { mat: "flat", color: namedColour(t) ?? (fallbackCol as string) ?? "#ece6d8" };
  if (panel) { const c = namedColour(t.replace(/.*?(oak|walnut|cherry|mahogany|maple|wood).*/, "$1")) ?? "#6e4b2e"; return { wall: wall ?? { mat: "flat", color: (fallbackCol as string) ?? "#e3dac6" }, dado: { h: /full|floor-to-ceiling|high/.test(t) ? 2.6 : 2.1, mat: "grain", color: c } }; }
  return wall ? { wall } : null;
}
export type CeilKind = "coffers" | "waffle" | "beams" | "trusses" | "hammer" | "vault" | "dome" | "skylight" | "acoustic" | "slats" | "stars" | "plain" | "exposed";
export function ceilKind(s: string | undefined): CeilKind | null {
  if (!s) return null; const t = s.toLowerCase();
  if (/star/.test(t) && /blue/.test(t)) return "stars";
  if (/hammer/.test(t)) return "hammer";
  if (/waffle/.test(t)) return "waffle";
  if (/coffer/.test(t)) return "coffers";
  if (/truss|open timber roof|scissor/.test(t)) return "trusses";
  if (/beam/.test(t)) return "beams";
  if (/dome|oculus|cupola/.test(t)) return "dome";
  if (/vault|groin|rib/.test(t)) return "vault";
  if (/skylight|glass roof|clerestor|translucent|glazed roof|lantern/.test(t)) return "skylight";
  if (/slat|baffle|wood ceiling|cloud/.test(t)) return "slats";
  if (/acoustic|drop|suspended|tile ceiling/.test(t)) return "acoustic";
  if (/exposed|ductwork|open ceiling/.test(t)) return "exposed";
  if (/plaster|flat|painted/.test(t)) return "plain";
  return null;
}
/** Lamp kind for Plan.lights from a lighting description. */
export function lampKind(s: string | undefined): string | null {
  if (!s) return null; const t = s.toLowerCase();
  if (/chandelier/.test(t)) return "chandelier";
  if (/lantern|iron/.test(t)) return "lantern";
  if (/globe|schoolhouse|pendant/.test(t)) return "globe";
  if (/fluorescent|linear|troffer|strip|led panel/.test(t)) return "bar";
  if (/recessed|downlight|can light|spot/.test(t)) return "disc";
  if (/sconce/.test(t)) return "sconce";
  if (/industrial|high-bay|high bay|metal halide/.test(t)) return "shade";
  return null;
}
export { has };
