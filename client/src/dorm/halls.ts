/**
 * Residence halls you can call home (docs/SPECS.md §10), with the room template each one uses. Facility codes and
 * names are the real ones in client/public/campus/places.json (zone North / West Campus, use = residence).
 * The choice is saved in localStorage "gt_dorm".
 */
import type { TemplateId } from "../../../shared/dorm";

export interface Hall { fac: string; name: string; campus: "North" | "West" | "Collegetown"; t: TemplateId }
export const HALLS: Hall[] = [
  // North Campus
  { fac: "3009", name: "Balch Hall", campus: "North", t: "gothic" },
  { fac: "3003", name: "Risley Hall (Prudence Risley Residential College)", campus: "North", t: "gothic" },
  { fac: "3018", name: "Clara Dickson Hall", campus: "North", t: "midcentury" },
  { fac: "3026", name: "Mary Donlon Hall", campus: "North", t: "midcentury" },
  { fac: "3206", name: "Low Rise 6", campus: "North", t: "midcentury" },
  { fac: "3207", name: "Low Rise 7", campus: "North", t: "midcentury" },
  { fac: "3205", name: "High Rise 5", campus: "North", t: "midcentury" },
  { fac: "3202", name: "Court Hall (Court-Kay-Bauer)", campus: "North", t: "modern" },
  { fac: "3202K", name: "Kay Hall (Court-Kay-Bauer)", campus: "North", t: "modern" },
  { fac: "3202A", name: "Bauer Hall (Court-Kay-Bauer)", campus: "North", t: "modern" },
  { fac: "3221", name: "Toni Morrison Hall", campus: "North", t: "modern" },
  { fac: "3222", name: "Ganędagǫ: Hall", campus: "North", t: "modern" },
  { fac: "3223", name: "Hu Shih Hall", campus: "North", t: "modern" },
  { fac: "3224", name: "Ruth Bader Ginsburg Hall", campus: "North", t: "modern" },
  { fac: "3225", name: "Barbara McClintock Hall", campus: "North", t: "modern" },
  { fac: "3201", name: "George Jameson Hall", campus: "North", t: "modern" },
  { fac: "3203", name: "Mews Hall", campus: "North", t: "modern" },
  { fac: "3208", name: "Holland International Living Center (Low Rise 8)", campus: "North", t: "midcentury" },
  { fac: "3209", name: "Just About Music (Low Rise 9)", campus: "North", t: "midcentury" },
  { fac: "3210", name: "Ujamaa Residential College (Low Rise 10)", campus: "North", t: "midcentury" },
  { fac: "3091", name: "Akwe:kon", campus: "North", t: "modern" },
  { fac: "3007", name: "Anna Comstock House (Latino Living Center)", campus: "North", t: "westhouse" },
  // West Campus — the Gothics + the five houses
  { fac: "3005", name: "Founders Hall", campus: "West", t: "gothic" },
  { fac: "3012", name: "McFaddin Hall", campus: "West", t: "gothic" },
  { fac: "3014", name: "Mennen Hall", campus: "West", t: "gothic" },
  { fac: "3004T", name: "Baker Tower", campus: "West", t: "gothic" },
  { fac: "3006H", name: "Boldt Hall", campus: "West", t: "gothic" },
  { fac: "3011", name: "Lyon Hall", campus: "West", t: "gothic" },
  { fac: "3031", name: "Alice Cook House", campus: "West", t: "westhouse" },
  { fac: "3032", name: "Carl Becker House", campus: "West", t: "westhouse" },
  { fac: "3033", name: "Hans Bethe House", campus: "West", t: "westhouse" },
  { fac: "3034", name: "William Keeton House", campus: "West", t: "westhouse" },
  { fac: "3035", name: "Flora Rose House", campus: "West", t: "westhouse" },
  // Collegetown — Cornell-owned upperclass halls by the Cascadilla gorge (Story Mode junior year, docs/STORY.md §5)
  { fac: "3001", name: "Cascadilla Hall", campus: "Collegetown", t: "gothic" },
  { fac: "3090", name: "Sheldon Court", campus: "Collegetown", t: "westhouse" },
];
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
