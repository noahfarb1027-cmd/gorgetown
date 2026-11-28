/**
 * Story Mode weather (docs/STORY.md §13): typical Ithaca weather for a story date, seeded per day so the same day is
 * always the same. Built on the NOAA 1991–2020 normals for Ithaca (Cornell station USC00304174, published by the
 * Northeast Regional Climate Center): monthly mean max/min temperature, precipitation and snowfall. Wet-day counts
 * and cloudiness are typical central-New-York values (lake-effect clouds Nov–Feb). Flavour on top: lake-effect snow
 * showers in winter, grey November drizzle, February cold snaps, and a sunny May. Pure logic, no DOM / three.js.
 */
import type { Weather } from "../world/sky";

//                Jan   Feb   Mar   Apr   May   Jun   Jul   Aug   Sep   Oct   Nov   Dec
const HI_F = [31.0, 33.1, 40.8, 54.5, 67.3, 75.7, 79.9, 78.5, 71.6, 59.0, 46.8, 36.2];
const LO_F = [14.6, 15.1, 21.8, 32.9, 44.0, 53.4, 57.9, 56.3, 48.8, 38.9, 30.4, 22.0];
const PRCP_IN = [2.24, 1.98, 2.78, 3.4, 3.2, 3.98, 3.9, 3.77, 3.83, 3.7, 2.94, 2.57];
const SNOW_IN = [16.6, 14.5, 12.0, 2.8, 0, 0, 0, 0, 0, 0.2, 4.6, 12.2];
/** days with ≥ 0.01" (typical for the Finger Lakes); May is trimmed for the story's sunny May */
const WET_DAYS = [17, 14, 15, 14, 10, 12, 11, 11, 11, 13, 16, 17];
/** chance a dry day is overcast (lake-effect cloud deck Nov–Feb) */
const GREY = [0.75, 0.68, 0.58, 0.5, 0.3, 0.35, 0.3, 0.32, 0.38, 0.5, 0.78, 0.8];
/** NOAA 1991–2020 Ithaca normals (°F, inches) as used here. */
export const ITHACA_NORMALS = { HI_F, LO_F, PRCP_IN, SNOW_IN, WET_DAYS };
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Small deterministic hash → [0, 1). */
function rnd(...k: number[]) {
  let h = 2166136261 >>> 0;
  for (const v of k) { h ^= Math.floor(v) + 0x9e3779b9 + (h << 6) + (h >>> 2); h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0; }
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const dayKey = (y: number, m: number, d: number) => y * 10000 + (m + 1) * 100 + d;
/** Smoothly interpolated monthly normal at day-of-month (normals sit mid-month). */
function normal(tab: number[], m: number, d: number) {
  const t = (d - 15.5) / DIM[m];
  const m2 = (m + (t >= 0 ? 1 : 11)) % 12;
  return tab[m] + (tab[m2] - tab[m]) * Math.abs(t);
}

export interface DayWx {
  /** Ithaca calendar day */
  y: number; m: number; d: number;
  hiF: number; loF: number;
  kind: "clear" | "mostly" | "partly" | "overcast" | "fog" | "drizzle" | "rain" | "showers" | "lake" | "snow" | "heavy";
  /** fresh snowfall that day (inches) */
  snowIn: number;
  coldSnap: boolean;
}

/** Persistent day-to-day temperature anomaly (°F): weather systems last a few days. */
function anomaly(y: number, m: number, d: number) {
  const n = Date.UTC(y, m, d) / 864e5, a = Math.floor(n / 3), f = n / 3 - a, s = f * f * (3 - 2 * f);
  const v = (k: number) => (rnd(k, 17) + rnd(k, 31) - 1) * 9; // ≈ ±9 °F
  return v(a) + (v(a + 1) - v(a)) * s;
}
/** February (and late January) cold snaps: an arctic outbreak about one week in four, 3 days long, −15 °F. */
function coldSnap(y: number, m: number, d: number) {
  if (m !== 1 && !(m === 0 && d > 15)) return false;
  const n = Math.floor(Date.UTC(y, m, d) / 864e5);
  return rnd(Math.floor(n / 7), 5) < 0.3 && n % 7 < 3;
}

export function dayWeather(y: number, m: number, d: number): DayWx {
  const snap = coldSnap(y, m, d);
  const an = anomaly(y, m, d) + (snap ? -15 : 0);
  const hiF = normal(HI_F, m, d) + an, loF = normal(LO_F, m, d) + an * 0.9;
  const mean = (hiF + loF) / 2;
  const r = rnd(dayKey(y, m, d), 1), r2 = rnd(dayKey(y, m, d), 2);
  const wetP = WET_DAYS[m] / DIM[m] * (snap ? 0.6 : 1);
  let kind: DayWx["kind"], snowIn = 0;
  if (r < wetP) {
    if (mean < 33.5) {
      // lake-effect bands off the Great Lakes: frequent, light-to-moderate showers; occasional synoptic storms
      const perDay = SNOW_IN[m] / Math.max(1, WET_DAYS[m] * 0.8);
      if (r2 < 0.1) { kind = "heavy"; snowIn = perDay * 3.5; }
      else if (r2 < 0.65 && (m === 11 || m <= 2)) { kind = "lake"; snowIn = perDay * 0.7; }
      else { kind = "snow"; snowIn = perDay * 1.2; }
    } else if (m === 10 || (m === 9 && d > 20) || (m === 2 && r2 < 0.4)) kind = r2 < 0.7 ? "drizzle" : "rain"; // grey November drizzle
    else if (m >= 5 && m <= 8 && r2 < 0.5) kind = "showers";
    else kind = r2 < 0.25 ? "drizzle" : "rain";
  } else {
    const g = GREY[m] * (snap ? 0.5 : 1); // arctic air is clear and bitter
    kind = r2 < g ? "overcast" : r2 < g + (1 - g) * 0.4 ? "partly" : r2 < g + (1 - g) * 0.7 ? "mostly" : "clear";
    if ((m >= 8 && m <= 10) && rnd(dayKey(y, m, d), 3) < 0.15) kind = "fog"; // autumn valley fog (mornings)
  }
  return { y, m, d, hiF, loF, kind, snowIn, coldSnap: snap };
}

/** Snow on the ground (inches) at the start of a day: 60 days of seeded snowfall minus degree-day melt. */
export function snowDepthIn(y: number, m: number, d: number) {
  let depth = 0;
  const t0 = Date.UTC(y, m, d);
  for (let i = 60; i >= 1; i--) {
    const t = new Date(t0 - i * 864e5), w = dayWeather(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
    const mean = (w.hiF + w.loF) / 2;
    depth += w.snowIn;
    depth -= depth * 0.07 + Math.max(0, mean - 32) * 0.35 + (w.kind === "rain" || w.kind === "showers" ? 1 : 0); // compaction + melt
    depth = Math.max(0, Math.min(30, depth));
  }
  return depth;
}

const LABEL: Record<DayWx["kind"], [string, number]> = {
  clear: ["Clear", 0], mostly: ["Mostly sunny", 1], partly: ["Partly cloudy", 2], overcast: ["Overcast", 3], fog: ["Fog", 45],
  drizzle: ["Drizzle", 53], rain: ["Rain", 63], showers: ["Showers", 80], lake: ["Lake-effect snow showers", 85], snow: ["Snow", 73], heavy: ["Heavy snow", 75],
};
const CLOUD: Record<DayWx["kind"], number> = { clear: 0.05, mostly: 0.2, partly: 0.45, overcast: 0.9, fog: 0.85, drizzle: 1, rain: 1, showers: 0.85, lake: 0.95, snow: 1, heavy: 1 };

/** Temperature (°F) at Ithaca hour h: low near 6 AM, high near 3 PM. */
export function tempAt(w: DayWx, h: number) {
  const x = h < 6 ? (h + 24 - 15) / 15 : h < 15 ? 1 - (h - 6) / 9 : (h - 15) / 15; // 0 at 3 PM, 1 at 6 AM
  const k = 0.5 + 0.5 * Math.cos(Math.PI * (1 - x));
  return w.loF + (w.hiF - w.loF) * (1 - k);
}

/** The engine's Weather for that day and hour (what Environment.setWeatherOverride takes). */
export function storyWeather(y: number, m: number, d: number, h: number): Weather {
  const w = dayWeather(y, m, d);
  let kind = w.kind;
  if (kind === "fog" && (h < 6 || h > 10)) kind = "mostly"; // fog burns off by late morning
  const [label, code] = LABEL[kind], tf = tempAt(w, h);
  const winter = m === 11 || m <= 2;
  const precip = ["drizzle", "rain", "showers", "lake", "snow", "heavy"].includes(kind);
  const snowy = kind === "lake" || kind === "snow" || kind === "heavy";
  const depthIn = snowDepthIn(y, m, d) + (snowy ? w.snowIn * Math.min(1, Math.max(0, (h - 6) / 12)) : 0);
  return {
    tempC: Math.round(((tf - 32) * 5) / 9 * 10) / 10, code, label, cloud: CLOUD[kind],
    windMs: (winter ? 5 : 3) + rnd(dayKey(y, m, d), 4) * 3, windDir: 250 + rnd(dayKey(y, m, d), 5) * 60, // prevailing west-northwest (off the lakes)
    snowDepth: depthIn * 0.0254, snowing: snowy, raining: precip && !snowy,
  };
}

/** One line for the family chat's forecast text. */
export function forecastText(y: number, m: number, d: number): { text: string; notable: boolean } {
  const w = dayWeather(y, m, d), hi = Math.round(w.hiF), lo = Math.round(w.loF), depth = snowDepthIn(y, m, d);
  const k = w.kind;
  if (w.coldSnap) return { text: `cold snap in Ithaca!! high of ${hi}°F, low ${lo}°F. puffer, hat, the good gloves. we mean it ❄️`, notable: true };
  if (k === "heavy") return { text: `weather app says HEAVY SNOW in Ithaca today (${hi}°F). walk, don't run, on Libe Slope. maybe sled it.`, notable: true };
  if (k === "lake") return { text: `lake-effect snow showers again, ${hi}°F. that's the Great Lakes saying hi. boots!`, notable: true };
  if (k === "snow") return { text: `snow in the forecast for Ithaca, high ${hi}°F. are you wearing the boots we sent`, notable: true };
  if (k === "drizzle" && m === 10) return { text: `grey and drizzly in Ithaca, ${hi}°F. classic November. umbrella + vitamin D pls`, notable: true };
  if (k === "rain" || k === "showers" || k === "drizzle") return { text: `rain today in Ithaca, ${hi}°F. umbrella!`, notable: false };
  if (k === "fog") return { text: `foggy morning by the lake, burning off to ${hi}°F.`, notable: false };
  if (m === 4 && (k === "clear" || k === "mostly")) return { text: `sunny and ${hi}°F in Ithaca!! go sit on the Arts Quad. sunscreen.`, notable: true };
  if (hi >= 80) return { text: `${hi}°F in Ithaca?! drink water. lots.`, notable: true };
  if (depth >= 6) return { text: `still ${Math.round(depth)}" of snow on the ground up there. ${hi}°F and ${LABEL[k][0].toLowerCase()}.`, notable: false };
  return { text: `Ithaca today: ${hi}°F, ${LABEL[k][0].toLowerCase()}.`, notable: false };
}
