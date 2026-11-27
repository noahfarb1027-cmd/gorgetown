/**
 * The recurring cast (docs/STORY.md §4). Invented people only — never real students, staff or faculty. Avatars are
 * coloured initials; story NPCs in the world reuse the Avatar class with these looks.
 */
import type { Look } from "../../../shared/config";

export interface CastMember { id: string; name: string; role: string; color: string; initials: string; look?: Partial<Look> }

export const CAST: Record<string, CastMember> = {
  maya: { id: "maya", name: "Maya", role: "your RA", color: "#b31b1b", initials: "M", look: { hoodie: "#2f5d3a", pants: "#2b2f3a", skin: "#a56b43", hat: 0 } },
  riley: { id: "riley", name: "Riley", role: "your roommate", color: "#2f5d3a", initials: "R", look: { hoodie: "#c9772b", pants: "#4a3c2c", skin: "#f1c9a5", hat: 1 } },
  jordan: { id: "jordan", name: "Jordan", role: "pre-med, 3 alarms set", color: "#6b4fa0", initials: "J", look: { hoodie: "#6b4fa0", pants: "#1d2733", skin: "#c68c5e", hat: 0 } },
  sam: { id: "sam", name: "Sam", role: "Engineering, hasn't slept", color: "#2f7fb3", initials: "S", look: { hoodie: "#3a3a3a", pants: "#2b2f3a", skin: "#e0ac69", hat: 2 } },
  priya: { id: "priya", name: "Priya", role: "Hotelie", color: "#c9772b", initials: "P", look: { hoodie: "#d9d2c3", pants: "#1d2733", skin: "#a56b43", hat: 0 } },
  dev: { id: "dev", name: "Dev", role: "hockey superfan", color: "#1f2a44", initials: "D", look: { hoodie: "#b31b1b", pants: "#2b2f3a", skin: "#7a4b2a", hat: 1, jersey: 19 } },
  alvarez: { id: "alvarez", name: "Prof. Alvarez", role: "your faculty advisor", color: "#4a3c2c", initials: "A", look: { hoodie: "#4a3c2c", pants: "#6d6a63", skin: "#c68c5e", hat: 0 } },
  nia: { id: "nia", name: "Nia", role: "club president", color: "#a3262a", initials: "N", look: { hoodie: "#1f2a44", pants: "#8c7a5b", skin: "#4f301b", hat: 2 } },
  rosa: { id: "rosa", name: "Rosa", role: "ILR, future labor lawyer", color: "#7a3b2e", initials: "Ro", look: { hoodie: "#7a3b2e", pants: "#1d2733", skin: "#c68c5e", hat: 0 } },
  hana: { id: "hana", name: "Hana", role: "Human Ecology, design + nutrition", color: "#3f7d6e", initials: "H", look: { hoodie: "#3f7d6e", pants: "#4a3c2c", skin: "#e0ac69", hat: 2 } },
  eli: { id: "eli", name: "Eli", role: "Brooks School, policy wonk", color: "#41507a", initials: "E", look: { hoodie: "#41507a", pants: "#2b2f3a", skin: "#7a4b2a", hat: 0 } },
  ben: { id: "ben", name: "Ben", role: "Dyson, has a startup idea", color: "#8a6d1f", initials: "B", look: { hoodie: "#1f2a44", pants: "#8c7a5b", skin: "#f1c9a5", hat: 1 } },
  lena: { id: "lena", name: "Lena", role: "AAP, lives in Milstein", color: "#2b2c27", initials: "L", look: { hoodie: "#2b2c27", pants: "#2b2c27", skin: "#a56b43", hat: 2 } },
  omar: { id: "omar", name: "Omar", role: "Bowers CIS, runs on cold brew", color: "#2f7fb3", initials: "O", look: { hoodie: "#2f7fb3", pants: "#1d2733", skin: "#c68c5e", hat: 1 } },
  panel: { id: "panel", name: "The panel", role: "faculty and visiting judges", color: "#4a3c2c", initials: "JP", look: { hoodie: "#4a3c2c", pants: "#1d2733", skin: "#e0ac69", hat: 0 } },
  cadre: { id: "cadre", name: "Cadre officer", role: "ROTC, Barton Hall", color: "#3b4a2e", initials: "CO", look: { hoodie: "#3b4a2e", pants: "#3b4a2e", skin: "#7a4b2a", hat: 0 } },
  fam: { id: "fam", name: "Family chat", role: "home", color: "#8c7a5b", initials: "♥" },
  theo: { id: "theo", name: "Theo", role: "a very lost first-year", color: "#2f6a48", initials: "T", look: { hoodie: "#2f7fb3", pants: "#2b2f3a", skin: "#f1c9a5", hat: 1 } },
  crew: { id: "crew", name: "Dragon build crew", role: "first-year architects", color: "#2b2c27", initials: "DC", look: { hoodie: "#2b2c27", pants: "#6d6a63", skin: "#e0ac69", hat: 2 } },
  recruiter: { id: "recruiter", name: "Recruiter", role: "career fair, Barton Hall", color: "#3d6f8e", initials: "CF", look: { hoodie: "#1f2a44", pants: "#1d2733", skin: "#e0ac69", hat: 0 } },
  goose: { id: "goose", name: "campus goose (unverified)", role: "a goose with a phone", color: "#6c675c", initials: "G" },
  registrar: { id: "registrar", name: "Office of the Registrar", role: "Day Hall", color: "#2b2c27", initials: "OR" },
};

export const cast = (id: string): CastMember => CAST[id] ?? { id, name: id, role: "", color: "#6c675c", initials: id.slice(0, 2).toUpperCase() };
export const fromLabel = (id: string) => { const c = cast(id); return c.role ? `${c.name} (${c.role})` : c.name; };
