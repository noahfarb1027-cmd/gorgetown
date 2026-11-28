/**
 * Photo-grounded interior mood (data/interiors/*.json → interiors.json `mood`, see data/interiors/README.md):
 * how bright, how daylit, what colour of light, which fixtures, which palette and what feel a real room has.
 * The current mood is set by interiors/index.ts around each room build (rooms build synchronously), read by
 * Room (lighting + bake normalisation + palette), Profile (window rhythm), Plan.lights (fixture type) and life.ts.
 * Buildings without photo data get a mood derived from era / use / archetype (`deriveMood`).
 */
import * as THREE from "three";
import type { RGB } from "./builder";

export type Feel = "grim" | "utilitarian" | "cosy" | "cheerful" | "grand" | "austere" | "lively" | "serene";
export type CeilLight = "pendants" | "troffers" | "downlights" | "chandeliers" | "skylight" | "track" | "mixed";
export interface Mood {
  bright: number; day: number; win: number; k: number;
  temp: "warm" | "neutral" | "cool"; contrast: "low" | "medium" | "high";
  feel: Feel; ceil: CeilLight; pal: string[];
  /** true when it came from the photo data (vs derived from era / use). */
  real: boolean;
}
export type RawMood = Partial<Omit<Mood, "real">>;

let cur: Mood | null = null;
export function setMood(m: Mood | null) { cur = m; }
export function curMood(): Mood | null { return cur; }

const TEMP_K = { warm: 3000, neutral: 4000, cool: 5000 } as const;
/** Fill the gaps of a (room) mood from its building's mood, then defaults. */
export function completeMood(m: RawMood | undefined, base: RawMood | undefined, real: boolean): Mood {
  const g = <K extends keyof RawMood>(k: K, d: NonNullable<RawMood[K]>) => (m?.[k] ?? base?.[k] ?? d) as NonNullable<RawMood[K]>;
  const temp = g("temp", "neutral");
  return {
    bright: g("bright", 0.65), day: g("day", 0.4), win: g("win", 0.35),
    k: m?.k ?? (m?.temp && base?.temp && m.temp !== base.temp ? TEMP_K[temp] : base?.k) ?? TEMP_K[temp],
    temp, contrast: g("contrast", "medium"), feel: g("feel", "serene"), ceil: g("ceil", "mixed"), pal: (m?.pal?.length ? m.pal : base?.pal) ?? [], real,
  };
}

/** A sensible mood for a building with no photo data, from its era, use and archetype. */
export function deriveMood(o: { era: string; kind: string; use?: string; name?: string; year?: number }): Mood {
  const t = `${o.kind} ${o.use ?? ""} ${o.name ?? ""}`.toLowerCase();
  let bright = 0.65, day = 0.4, win = 0.35, k = 3800, feel: Feel = "serene", ceil: CeilLight = "mixed", contrast: Mood["contrast"] = "medium";
  if (/chapel|church|sanctuar/.test(t)) { bright = 0.4; day = 0.3; k = 2800; feel = "grand"; ceil = "chandeliers"; contrast = "high"; }
  else if (/residen|dorm|house|hall of residence|apartment/.test(t)) { bright = 0.62; k = 3100; feel = "cosy"; ceil = "pendants"; }
  else if (/library|reading/.test(t)) { bright = 0.6; k = 3300; feel = "serene"; ceil = "pendants"; }
  else if (/dining|cafe|food|eatery/.test(t)) { bright = 0.75; day = 0.5; k = 3500; feel = "lively"; ceil = "pendants"; }
  else if (/gym|athlet|rink|pool|field|sport|recreat/.test(t)) { bright = 0.72; day = 0.25; k = 5000; feel = "utilitarian"; ceil = "pendants"; contrast = "medium"; }
  else if (/lab|research|science|engineer|biotech|tech/.test(t)) { bright = 0.72; day = 0.35; k = 4500; feel = "utilitarian"; ceil = "troffers"; contrast = "low"; }
  else if (/barn|farm|utility|plant|garage|storage|greenhouse|service/.test(t)) { bright = 0.5; day = 0.3; k = 4200; feel = "utilitarian"; ceil = "pendants"; }
  else if (/museum|gallery|art/.test(t)) { bright = 0.6; day = 0.25; k = 3600; feel = "serene"; ceil = "track"; }
  else if (/theat|auditor|perform|concert/.test(t)) { bright = 0.45; day = 0.1; k = 3000; feel = "grand"; ceil = "downlights"; contrast = "high"; }
  else if (/office|admin/.test(t)) { bright = 0.62; k = 4000; feel = "utilitarian"; ceil = "troffers"; contrast = "low"; }
  else { bright = 0.65; k = 3800; feel = "utilitarian"; ceil = "mixed"; }
  const e = o.era;
  if (/gothic|romanesque|tudor|victorian/.test(e)) { bright -= 0.08; day -= 0.05; win -= 0.08; k -= 400; contrast = "high"; if (feel === "utilitarian") feel = "grand"; if (ceil === "troffers") ceil = "pendants"; }
  else if (/beaux|georgian/.test(e)) { bright -= 0.03; k -= 200; if (feel === "utilitarian") feel = "grand"; if (ceil === "troffers") ceil = "pendants"; }
  else if (/brutalist/.test(e)) { bright -= 0.07; day -= 0.1; win -= 0.1; contrast = "low"; if (ceil === "mixed") ceil = "troffers"; if (feel === "utilitarian") feel = "austere"; }
  else if (/midcentury|deco/.test(e)) { bright -= 0.02; contrast = "low"; if (ceil === "mixed") ceil = "troffers"; }
  else if (/contemporary/.test(e)) { bright += 0.12; day += 0.25; win += 0.3; k += 600; if (feel === "utilitarian") feel = "cheerful"; if (ceil === "mixed") ceil = "downlights"; }
  else if (/industrial/.test(e)) { k += 300; contrast = "high"; }
  else if (/house/.test(e)) { k = Math.min(k, 3000); feel = feel === "utilitarian" ? "cosy" : feel; }
  // per building: no two derived buildings of a kind light alike (a warmer or cooler lamp, more or less daylight)
  let hh = 2166136261; for (const ch of `${o.name ?? ""}|${o.kind}|${o.year ?? ""}`) { hh ^= ch.charCodeAt(0); hh = Math.imul(hh, 16777619); }
  const j = (n: number) => (((hh >>> (n * 5)) & 31) / 31 - 0.5);
  bright += j(0) * 0.26; day += j(1) * 0.3; win += j(2) * 0.2; k += Math.round(j(3) * 1800);
  if (contrast === "medium" && j(4) > 0.3) contrast = "high"; else if (contrast === "medium" && j(4) < -0.3) contrast = "low";
  const cl = (v: number) => Math.max(0.05, Math.min(0.95, v));
  return { bright: cl(bright), day: cl(day), win: cl(win), k, temp: k < 3400 ? "warm" : k > 4400 ? "cool" : "neutral", contrast, feel, ceil, pal: [], real: false };
}

/** Linear RGB of a blackbody at `kelvin`, normalised to unit luminance (Tanner Helland fit, sRGB → linear). */
export function kelvinRGB(kelvin: number): RGB {
  const t = Math.max(1500, Math.min(12000, kelvin)) / 100;
  let r: number, g: number, b: number;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); b = 255; }
  const c = new THREE.Color().setRGB(clamp255(r) / 255, clamp255(g) / 255, clamp255(b) / 255, THREE.SRGBColorSpace);
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b || 1;
  return [c.r / l, c.g / l, c.b / l];
}
const clamp255 = (v: number) => Math.max(0, Math.min(255, v));

/**
 * Target mean irradiance (linear, before albedo) for a room's baked light, by day and by night. Calibrated so a 0.65
 * room matches the pass-4 look of a pleasant room, 0.35 reads grim / dim on purpose and 0.95 is clearly brighter.
 */
export function targetIrr(m: Mood): { day: number; night: number } {
  const b = m.bright, day = (0.06 + 0.5 * b + 0.45 * b * b) * (m.contrast === "high" ? 0.88 : m.contrast === "low" ? 1.04 : 1);
  // at night only the fixtures are left: daylit rooms dim more than artificially lit ones
  const night = day * (0.62 - 0.3 * m.day);
  return { day, night };
}

/** Lamp kind for Plan.lights from the mood's ceiling-light type (null = keep the room's own choice). */
export function moodLamp(m: Mood | null, raked = false): string | null {
  if (!m || !m.real) return null;
  switch (m.ceil) {
    case "troffers": return "bar";
    case "downlights": case "track": return "disc";
    case "pendants": return raked ? "disc" : "globe";
    case "chandeliers": return raked ? "disc" : "lantern";
    default: return null;
  }
}

/** People / clutter multipliers by feel. */
export function feelLife(m: Mood | null): { people: number; clutter: number } {
  switch (m?.feel) {
    case "lively": return { people: 1.7, clutter: 1.2 };
    case "cheerful": return { people: 1.25, clutter: 1 };
    case "cosy": return { people: 1.0, clutter: 1.3 };
    case "austere": return { people: 0.5, clutter: 0.25 };
    case "grim": return { people: 0.45, clutter: 0.6 };
    case "grand": return { people: 0.8, clutter: 0.5 };
    case "serene": return { people: 0.75, clutter: 0.8 };
    default: return { people: 1, clutter: 1 };
  }
}
