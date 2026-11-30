/**
 * Residence halls you can call home (docs/SPECS.md §10), with the room template each one uses. Facility codes and
 * names are the real ones in client/public/campus/places.json (zone North / West Campus, use = residence).
 * The choice is saved in localStorage "gt_dorm".
 */
import type { TemplateId } from "../../../shared/dorm";

/** Who can live there (Story Mode housing): first-years only, upper-years only, or both (program houses). */
export type HallYears = "first" | "upper" | "both";
/** Kind of residence, for the picker label. */
export type HallKind = "hall" | "program" | "gothic" | "house" | "sophomore" | "townhouse" | "coop" | "collegetown" | "chapter";
export const HALL_KIND_LABEL: Record<HallKind, string> = {
  hall: "residence hall", program: "program house", gothic: "the Gothics", house: "West Campus house", sophomore: "sophomore hall",
  townhouse: "North Campus Townhouses", coop: "co-op", collegetown: "Collegetown", chapter: "fraternity/sorority house",
};
/** `campus` is the coarse area (Phone store groups by it); `area` the neighbourhood when it differs (University Hill, Cornell Heights). */
export interface Hall { fac: string; name: string; campus: "North" | "West" | "Collegetown"; t: TemplateId; kind?: HallKind; yr?: HallYears; area?: string }
const P = { kind: "program", yr: "both" } as const;
const CO = { kind: "coop", yr: "upper" } as const;
export const HALLS: Hall[] = [
  // North Campus — first-year halls
  { fac: "3009", name: "Balch Hall", campus: "North", t: "gothic" },
  { fac: "3018", name: "Clara Dickson Hall (home of the Multicultural Living Learning Unit)", campus: "North", t: "midcentury", yr: "both" },
  { fac: "3026", name: "Mary Donlon Hall", campus: "North", t: "midcentury" },
  { fac: "3206", name: "Low Rise 6", campus: "North", t: "midcentury" },
  { fac: "3207", name: "Low Rise 7", campus: "North", t: "midcentury" },
  { fac: "3205", name: "High Rise 5", campus: "North", t: "midcentury" },
  { fac: "3202", name: "Court Hall (Court-Kay-Bauer)", campus: "North", t: "modern" },
  { fac: "3202K", name: "Kay Hall (Court-Kay-Bauer)", campus: "North", t: "modern" },
  { fac: "3202A", name: "Bauer Hall (Court-Kay-Bauer)", campus: "North", t: "modern" },
  { fac: "3223", name: "Hu Shih Hall", campus: "North", t: "modern" },
  { fac: "3224", name: "Ruth Bader Ginsburg Hall", campus: "North", t: "modern" },
  { fac: "3225", name: "Barbara McClintock Hall", campus: "North", t: "modern" },
  { fac: "3201", name: "George Jameson Hall", campus: "North", t: "midcentury" },
  { fac: "3203", name: "Mews Hall (home of Loving House)", campus: "North", t: "modern", yr: "both" },
  // North Campus — sophomore halls (places.json: "Sophomore residence hall")
  { fac: "3221", name: "Toni Morrison Hall", campus: "North", t: "modern", kind: "sophomore", yr: "upper" },
  { fac: "3222", name: "Ganędagǫ: Hall", campus: "North", t: "modern", kind: "sophomore", yr: "upper" },
  // North Campus — program houses (first-years and upper-years)
  { fac: "3003", name: "Risley Hall (Prudence Risley Residential College)", campus: "North", t: "gothic", ...P },
  { fac: "3208", name: "Holland International Living Center (Low Rise 8)", campus: "North", t: "midcentury", ...P },
  { fac: "3209", name: "Just About Music (Low Rise 9)", campus: "North", t: "midcentury", ...P },
  { fac: "3210", name: "Ujamaa Residential College (Low Rise 10)", campus: "North", t: "midcentury", ...P },
  { fac: "3091", name: "Akwe:kon", campus: "North", t: "modern", ...P },
  { fac: "3007", name: "Anna Comstock House (Latino Living Center)", campus: "North", t: "westhouse", ...P },
  { fac: "3127", name: "Ecology House (Hurlburt House)", campus: "North", t: "westhouse", ...P },
  // North Campus — Townhouses (upper-years)
  ...(["A", "B", "C", "D", "E", "F", "G", "H"] as const).map((l): Hall => ({ fac: `3030${l}`, name: `Townhouse ${l} (North Campus Townhouses)`, campus: "North", t: "modern", kind: "townhouse", yr: "upper" })),
  // West Campus — the Gothics + the five houses
  { fac: "3005", name: "Founders Hall", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3012", name: "McFaddin Hall", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3014", name: "Mennen Hall", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3004T", name: "Baker Tower", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3004N", name: "North Baker Hall", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3004S", name: "South Baker Hall", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3006H", name: "Boldt Hall", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3006T", name: "Boldt Tower", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3011", name: "Lyon Hall", campus: "West", t: "gothic", kind: "gothic" },
  { fac: "3031", name: "Alice Cook House", campus: "West", t: "westhouse", kind: "house" },
  { fac: "3032", name: "Carl Becker House", campus: "West", t: "westhouse", kind: "house" },
  { fac: "3033", name: "Hans Bethe House", campus: "West", t: "westhouse", kind: "house" },
  { fac: "3034", name: "William Keeton House", campus: "West", t: "westhouse", kind: "house" },
  { fac: "3035", name: "Flora Rose House", campus: "West", t: "westhouse", kind: "house" },
  { fac: "4759", name: "104 West (Center for Jewish Living)", campus: "West", t: "westhouse", kind: "program", yr: "upper" },
  // Cooperative houses (Cornell's eight co-ops; upper-level)
  { fac: "2564", name: "Wari Cooperative (208 Dearborn Place)", campus: "North", t: "westhouse", ...CO, area: "Cornell Heights" },
  { fac: "3122", name: "Triphammer Cooperative (150 Triphammer Road)", campus: "North", t: "westhouse", ...CO, area: "Cornell Heights" },
  { fac: "4764", name: "Prospect of Whitby (228 Wait Avenue)", campus: "North", t: "westhouse", ...CO, area: "Cornell Heights" },
  { fac: "2525", name: "Wait Avenue Cooperative (302 Wait Avenue)", campus: "North", t: "westhouse", ...CO, area: "Cornell Heights" },
  { fac: "2501", name: "Wait Terrace Cooperative (308 Wait Avenue)", campus: "North", t: "westhouse", ...CO, area: "Cornell Heights" },
  { fac: "3121", name: "Redbud Cooperative (Von Cramm Hall)", campus: "West", t: "westhouse", ...CO, area: "University Hill" },
  { fac: "4761", name: "660 Stewart Avenue Cooperative", campus: "West", t: "westhouse", ...CO, area: "University Hill" },
  { fac: "4758", name: "Watermargin (103 McGraw Place)", campus: "West", t: "westhouse", ...CO, area: "University Hill" },
  // Collegetown — Cornell's upperclass halls by the Cascadilla gorge, and an apartment over College Avenue
  { fac: "3001", name: "Cascadilla Hall", campus: "Collegetown", t: "gothic", kind: "collegetown" },
  { fac: "3090", name: "Sheldon Court", campus: "Collegetown", t: "westhouse", kind: "collegetown" },
  { fac: "3928", name: "A Collegetown apartment (409 College Avenue)", campus: "Collegetown", t: "modern", kind: "collegetown" },
  // Fraternity/sorority housing (sophomore year on) — generic, by street; no chapter names
  { fac: "4724", name: "A fraternity/sorority house on South Avenue", campus: "West", t: "westhouse", kind: "chapter", yr: "upper", area: "University Hill" },
  { fac: "4737", name: "A fraternity/sorority house on University Avenue", campus: "West", t: "westhouse", kind: "chapter", yr: "upper", area: "University Hill" },
];
/**
 * Halls whose template changed after layouts were saved with the old one (fac → old template). Their saved layout is
 * carried over to the new template (dorm/state.ts layout) and fitted into the room (interiors/rooms/dorm.ts fit).
 * Jameson (1971) was the contemporary template; it is the same High Rise double as High Rise 5 (docs/DORMS.md).
 */
export const RETEMPLATED: Readonly<Record<string, TemplateId>> = { "3201": "modern" };
/** First-years: North Campus first-year halls and program houses. */
export const firstYearOk = (h: Hall) => (h.yr ?? (h.campus === "North" ? "first" : "upper")) !== "upper";
/** Sophomores and up: everything except first-year-only halls. */
export const upperYearOk = (h: Hall) => (h.yr ?? (h.campus === "North" ? "first" : "upper")) !== "first";
export const hallKind = (h: Hall): HallKind => h.kind ?? (h.campus === "Collegetown" ? "collegetown" : h.campus === "West" ? "house" : "hall");
export const HALL_BY_FAC: ReadonlyMap<string, Hall> = new Map(HALLS.map((h) => [h.fac, h]));
export const hall = (fac: string | null | undefined) => (fac ? HALL_BY_FAC.get(fac) : undefined);

const KEY = "gt_dorm";
const listeners = new Set<(h: Hall | undefined) => void>();
export function homeDorm(): Hall | undefined { try { return hall(localStorage.getItem(KEY)); } catch { return undefined; } }
export function setHomeDorm(fac: string): Hall | undefined {
  const h = hall(fac); if (!h) return undefined;
  try { localStorage.setItem(KEY, fac); } catch { /* private mode */ }
  for (const cb of listeners) cb(h);
  return h;
}
export function onHomeDorm(cb: (h: Hall | undefined) => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
