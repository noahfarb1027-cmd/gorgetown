/**
 * Dragon Day calendar gate (docs/SPECS.md §12). Dates come from /campus/calendar.json (explicit dates win; the
 * rule "Friday before spring break" and then "last Friday of March" are fallbacks). Built-in copies of the
 * researched dates make the gate work synchronously before the JSON arrives.
 *
 * URL overrides: `?dragon=1` forces today to be Dragon Day (build open, parades on schedule);
 * `?dragon=parade` also starts a parade within 10 s of load.
 */
export const DRAGON_TZ = "America/New_York";

interface Cfg { start: [number, number]; repeatMin: number; until: [number, number]; buildWeekDays: number }
const cfg: Cfg = { start: [13, 0], repeatMin: 30, until: [17, 0], buildWeekDays: 7 };
const dates = new Map<number, string>([[2025, "2025-03-28"], [2026, "2026-03-27"], [2027, "2027-03-26"], [2028, "2028-03-24"]]);
const breaks = new Map<number, string>();

let loading: Promise<void> | null = null;
/** Fetch /campus/calendar.json once (safe to call repeatedly). */
export function loadDragonCalendar(): Promise<void> {
  if (!loading) loading = fetch("/campus/calendar.json").then((r) => (r.ok ? r.json() : null)).then((j) => {
    const e = j?.events?.dragon_day; if (!e) return;
    for (const d of e.dates ?? []) {
      if (typeof d?.date === "string" && /^\d{4}-\d\d-\d\d$/.test(d.date)) dates.set(+d.date.slice(0, 4), d.date);
      if (typeof d?.springBreakStart === "string") breaks.set(+d.springBreakStart.slice(0, 4), d.springBreakStart);
    }
    const hm = (s: unknown): [number, number] | null => (typeof s === "string" && /^\d\d?:\d\d$/.test(s) ? (s.split(":").map(Number) as [number, number]) : null);
    cfg.start = hm(e.paradeStart) ?? cfg.start; cfg.until = hm(e.repeatUntil) ?? cfg.until;
    if (Number.isFinite(e.repeatMin) && e.repeatMin >= 10) cfg.repeatMin = e.repeatMin;
    if (Number.isFinite(e.buildWeekDays) && e.buildWeekDays >= 1) cfg.buildWeekDays = e.buildWeekDays;
  }).catch(() => {});
  return loading;
}

export function dragonForce(): "day" | "parade" | null {
  try {
    const v = new URLSearchParams(location.search).get("dragon");
    if (v === "parade") return "parade";
    if (v === "1" || v === "day" || v === "now") return "day";
  } catch { /* ignore */ }
  return null;
}

export function nyParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: DRAGON_TZ, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23" });
  const o: Record<string, number> = {};
  for (const x of f.formatToParts(d)) if (x.type !== "literal") o[x.type] = Number(x.value);
  return { y: o.year, m: o.month, d: o.day, h: o.hour % 24, mi: o.minute, s: o.second };
}
const ymd = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

/** "YYYY-MM-DD" of Dragon Day in `year` (explicit date, else Friday before spring break, else last Friday of March). */
export function dragonDate(year: number): string {
  const ex = dates.get(year); if (ex) return ex;
  const br = breaks.get(year);
  if (br) { const t = new Date(Date.UTC(+br.slice(0, 4), +br.slice(5, 7) - 1, +br.slice(8, 10))); do t.setUTCDate(t.getUTCDate() - 1); while (t.getUTCDay() !== 5); return t.toISOString().slice(0, 10); }
  const t = new Date(Date.UTC(year, 2, 31)); while (t.getUTCDay() !== 5) t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

/** Today's NY date string. */
export function nyToday(now = new Date()) { const p = nyParts(now); return ymd(p.y, p.m, p.d); }

export function isDragonDay(now = new Date()): boolean {
  if (dragonForce()) return true;
  const p = nyParts(now); return dragonDate(p.y) === ymd(p.y, p.m, p.d);
}

/** Build week: the `buildWeekDays` days ending on Dragon Day (the dragon is built in the week before the parade). */
export function isDragonWeek(now = new Date()): boolean {
  if (dragonForce()) return true;
  const p = nyParts(now), today = dayNum(ymd(p.y, p.m, p.d)), dd = dayNum(dragonDate(p.y));
  return today <= dd && today > dd - cfg.buildWeekDays;
}

/** Next Dragon Day on or after `now`, as a human string ("Friday, March 26, 2027"). */
export function nextDragonDayLabel(now = new Date()): string {
  const p = nyParts(now); let iso = dragonDate(p.y);
  if (dayNum(iso) < dayNum(ymd(p.y, p.m, p.d))) iso = dragonDate(p.y + 1);
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Epoch ms of hh:mm NY wall time on the NY date containing `d` (DST-safe). */
function nyWall(d: Date, hh: number, mm: number) {
  const p = nyParts(d), guess = Date.UTC(p.y, p.m - 1, p.d, hh, mm);
  let t = guess;
  for (let k = 0; k < 2; k++) { const q = nyParts(new Date(t)); t = guess - (Date.UTC(q.y, q.m - 1, q.d, q.h, q.mi, q.s) - t); }
  return t;
}

/** Parade start times (epoch ms) for the NY day containing `now`: the main parade, then a repeat every repeatMin until `until`. */
export function paradeStarts(now = new Date()): number[] {
  const t0 = nyWall(now, cfg.start[0], cfg.start[1]), end = nyWall(now, cfg.until[0], cfg.until[1]);
  const out: number[] = [];
  for (let t = t0; t < end; t += cfg.repeatMin * 60_000) out.push(t);
  return out;
}
