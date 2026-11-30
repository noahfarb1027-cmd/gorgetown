/**
 * The real rooms and floors of Cornell's residence halls (docs/DORMS.md has the fact sheets and sources).
 *   ROOMS     a room type: box (shared/dorm.ts ROOM_DIMS), finishes, heating, Cornell's standard furniture and how it
 *             is arranged in that hall — the player's own room (interiors/rooms/dorm.ts) is built from it
 *   FLOORS    a residential floor: corridor style (double-loaded corridor, Low Rise cluster, suite, Mews pod, Townhouse
 *             apartment, en-suite corridor), bathroom type, lounge / kitchen / laundry / study, signature space —
 *             built by interiors/rooms/hallfloor.ts
 *   hallRoom(fac) / hallFloor(fac)  per hall (client/src/dorm/halls.ts facility codes); unknown halls get their
 *             template's base room and a plain corridor.
 * Cornell's furniture (scl.cornell.edu "What's Included in Your Housing License"): extra-long twin bed frame 36" × 85",
 * wardrobe 36" × 24" × 78", desk 45" × 24" × 30", dresser 36" × 20" × 30", 6"-deep drawers — the sizes below in metres.
 */
import type { TemplateId } from "../../../shared/dorm";
import { ROOM_DIMS, TEMPLATES, type DormRoomDims } from "../../../shared/dorm";
import type { Era } from "../interiors/rooms/profile";
import type { Surf, Col } from "../interiors/kit/parts";

/** Cornell's standard pieces (m). */
export const FURN = { bedW: 0.94, bedL: 2.16, deskW: 1.14, deskD: 0.61, dresserW: 0.91, dresserD: 0.51, wardW: 0.91, wardD: 0.61, wardH: 1.98, closetW: 0.97, closetD: 0.64, closetH: 2.24 } as const;

export type Heat = "radiator" | "convector" | "fancoil" | "unit" | "none";
/**
 * A bedroom door as photographed (docs/DORMS.md "From player photos"): light oak-veneer leaf in a painted hollow-metal
 * frame, dark grey room-number plate with braille and a paper-insert slot, peephole, satin lever. hinge = −1: hinged on
 * the left as seen from the corridor.
 */
export interface DoorStyle { wood: Col; frame: Col; plate: boolean; hinge: -1 | 1 }
/** What the player photos showed in a room (all optional; rooms without photos keep the plain kit). */
export interface PhotoFit {
  /** Bulkhead across the window wall (it carries the fan-coil / supply; no floor heater): height and depth (m). */
  valance?: { h: number; d: number };
  /** Picture rail along both long walls: colour (oak strip, or aluminium) and height of its top edge. */
  rail?: { color: Col; y: number };
  /** Round dome wall lights, one on each long wall (instead of a ceiling fixture), centre height. */
  wallLamp?: { y: number };
  /** Ladder-end bed frames (posts and three rails), the mattress top height, a bare mattress of this colour. */
  ladder?: boolean; bedTop?: number; mattress?: Col;
  /** Desk hutch (open bookshelf on the desk), sled-base chair with an upholstered seat/back of this colour. */
  hutch?: boolean; sled?: Col;
  /** MicroFridge (microwave on a mini-fridge) under the windows; wastebasket + blue recycling bin by the door; thermostat. */
  micro?: boolean; bins?: boolean; thermostat?: boolean;
  /** Bureau right after the desk (bed → desk → bureau along each long wall). */
  pack?: boolean;
  /** Window: frame colour, a low transom (height above the sill), the shade (roller or pleated cellular), how far down (0–1). */
  winFrame?: Col; transom?: number; shade?: { color: Col; down: number; pleated?: boolean };
  /** Baseboard colour; door style. */
  base?: Col; door?: DoorStyle;
  /** Open-shelf wardrobe (shelves + hanging rod, no doors) instead of an armoire. */
  openWard?: boolean;
}
export interface RoomSpec extends DormRoomDims {
  id: string;
  /** "Balch double" — shown on the in-room card and the Phone store. */
  name: string; kind: "single" | "double";
  era: Era;
  floor: Surf; wall: Surf; ceil: Surf;
  /** Window(s) on the outside wall: size, sill height, count, outside wall ("n" back wall, "e" right). */
  win: { w: number; h: number; sill: number; n: number; side: "n" | "e"; leaded?: boolean; sash?: boolean };
  lamp: "shade" | "bar" | "disc" | "globe";
  heat: Heat;
  /** Wardrobe (free-standing armoire), built-in closet, or a closet recessed flush into the door wall, per occupant. */
  store: "wardrobe" | "closet" | "recess";
  /** Bed height: low (frame at 0.45 m), raised (bunkable frame set high, drawers / storage under), and under-bed drawers. */
  bed: "low" | "raised"; drawers?: boolean;
  /** Where the desks go: under the window, or at the foot of the beds facing the side wall. */
  desk: "window" | "foot";
  nightstand?: boolean; shelf?: boolean; mirror?: boolean; ensuite?: boolean; fireplace?: boolean; deskLamp?: boolean;
  wood: Col; woodStore?: Col;
  /** Details from player photos (docs/DORMS.md "From player photos"). */
  photo?: PhotoFit;
  blurb: string;
  /** Short attribution shown with the facts (full sources in docs/DORMS.md). */
  src: string;
}

const carpet = (c: string): Surf => ({ mat: "carpet", color: c });
const R = (id: keyof typeof ROOM_DIMS, o: Omit<RoomSpec, keyof DormRoomDims | "id">): RoomSpec => ({ id, ...ROOM_DIMS[id], ...o });

export const ROOMS: Record<string, RoomSpec> = {
  // ── base rooms (the four templates; also what a hall without its own entry gets) ──
  gothic: R("gothic", { name: "Gothic single", kind: "single", era: "gothic", floor: { mat: "planks", color: "#8a6440" }, wall: { mat: "concrete", color: "#ece4d2" }, ceil: { mat: "flat", color: "#efe9db" },
    win: { w: 1.0, h: 1.8, sill: 0.8, n: 1, side: "n", leaded: true }, lamp: "shade", heat: "radiator", store: "wardrobe", bed: "low", desk: "window", shelf: true, wood: "#7a5232",
    blurb: "West Campus Gothic single: bluestone hall of 1913–31, plaster walls, a steam radiator under a tall casement, hardwood floor.", src: "Wikipedia: Cornell West Campus; SCL Alice Cook House" }),
  midcentury: R("midcentury", { name: "Mid-century double", kind: "double", era: "midcentury", floor: { mat: "tile", color: "#c4bfb2" }, wall: { mat: "cmu", color: "#e8e3d4" }, ceil: { mat: "acoustic", color: "#ecebe4" },
    win: { w: 2.0, h: 1.3, sill: 0.85, n: 1, side: "n" }, lamp: "bar", heat: "convector", store: "wardrobe", bed: "low", desk: "foot", wood: "#a07a50",
    blurb: "Painted block walls, a wide window, two of everything.", src: "SCL residence hall pages" }),
  modern: R("modern", { name: "Suite double", kind: "double", era: "contemporary", floor: { mat: "planks", color: "#c9a271" }, wall: { mat: "flat", color: "#f2f1ed" }, ceil: { mat: "flat", color: "#f6f5f1" },
    win: { w: 1.6, h: 1.75, sill: 0.5, n: 1, side: "n" }, lamp: "disc", heat: "fancoil", store: "wardrobe", bed: "raised", drawers: true, desk: "window", deskLamp: true, wood: "#c9a271",
    blurb: "Toni Morrison / Ganędagǫ: (2021–22) suite bedroom: wardrobe and three-drawer bureau each, a desk lamp, temperature-controlled, off a lockable suite with its own bathroom.", src: "SCL Toni Morrison Hall; SCL Residence Hall Configurations" }),
  westhouse: R("westhouse", { name: "West Campus house single", kind: "single", era: "contemporary", floor: carpet("#8d8a80"), wall: { mat: "flat", color: "#ece6da" }, ceil: { mat: "flat", color: "#f2efe8" },
    win: { w: 1.3, h: 1.4, sill: 0.9, n: 1, side: "e" }, lamp: "disc", heat: "convector", store: "closet", bed: "low", desk: "window", deskLamp: true, shelf: true, wood: "#b08a5e",
    blurb: "West Campus House System (2004–08) corridor single: closet and bureau, desk and desk lamp, carpet; house dining room downstairs.", src: "SCL Alice Cook House / Carl Becker House" }),

  // ── North Campus ──
  balch_double: R("balch_double", { name: "Balch double", kind: "double", era: "gothic", floor: carpet("#6e6a64"), wall: { mat: "flat", color: "#eee8dc" }, ceil: { mat: "flat", color: "#f2eee4" },
    win: { w: 1.05, h: 1.6, sill: 0.75, n: 2, side: "n", leaded: true }, lamp: "disc", heat: "fancoil", store: "wardrobe", bed: "low", desk: "window", wood: "#8a6a48",
    blurb: "Balch (1929) after the 2021–24 gut renovation: two beds, two desks and chairs, two sets of drawers, two armoires, carpet, temperature-controlled rooms behind the old stone casements.", src: "SCL Balch Hall; Cornell Sun 2021" }),
  dickson_double: R("dickson_double", { name: "Dickson double", kind: "double", era: "georgian", floor: carpet("#7d6a5e"), wall: { mat: "flat", color: "#efe8d8" }, ceil: { mat: "flat", color: "#f3efe5" },
    win: { w: 0.95, h: 1.55, sill: 0.8, n: 2, side: "n", sash: true }, lamp: "globe", heat: "radiator", store: "closet", bed: "low", desk: "foot", deskLamp: true, wood: "#9a7048",
    blurb: "Clara Dickson (1946, Georgian): two closets side by side, a bureau and desk with desk lamp each, carpet, double-hung windows, no air conditioning.", src: "SCL Clara Dickson Hall" }),
  donlon_double: R("donlon_double", { name: "Donlon double", kind: "double", era: "midcentury", floor: carpet("#5d6670"), wall: { mat: "cmu", color: "#ebe7dc" }, ceil: { mat: "flat", color: "#efeee8" },
    win: { w: 1.9, h: 1.25, sill: 0.85, n: 1, side: "n" }, lamp: "bar", heat: "convector", store: "closet", bed: "low", desk: "window", wood: "#a8845a",
    blurb: "Mary Donlon (1961): the 12' × 18' double — closet and bureau each, desks, carpet, a wide window in the triangular plan; lofting furniture.", src: "Wikipedia: Cornell North Campus; SCL Mary Donlon Hall" }),
  lowrise_double: R("lowrise_double", { name: "Low Rise double", kind: "double", era: "midcentury", floor: carpet("#3f5a86"), wall: { mat: "cmu", color: "#ece8de" }, ceil: { mat: "flat", color: "#efeee8" },
    win: { w: 1.3, h: 1.35, sill: 0.8, n: 1, side: "n" }, lamp: "bar", heat: "convector", store: "wardrobe", bed: "low", desk: "window", mirror: true, wood: "#b08a5e",
    blurb: "Low Rise (1970) double in a four-room cluster around its own bathroom: two beds, two desks, armoires and a set of drawers under a mirror, blue carpet.", src: "SCL Low Rise #6; Wikipedia: Cornell North Campus" }),
  highrise_double: R("highrise_double", { name: "High Rise double", kind: "double", era: "midcentury", floor: carpet("#34507c"), wall: { mat: "cmu", color: "#e9e6dd" }, ceil: { mat: "flat", color: "#eeede6" },
    win: { w: 1.5, h: 1.4, sill: 0.8, n: 1, side: "n" }, lamp: "bar", heat: "convector", store: "wardrobe", bed: "low", desk: "foot", mirror: true, wood: "#b5916a",
    blurb: "Jameson / High Rise 5 (1971–72) double in a suite of 2 singles and 2 doubles: armoires, drawers under a mirror, blue carpet, no air conditioning.", src: "SCL Jameson Hall; Wikipedia: Cornell North Campus" }),
  // CKB / Mews / McClintock: geometry, finishes and furniture from player photos (docs/DORMS.md "From player photos")
  ckb_double: R("ckb_double", { name: "Court-Kay-Bauer double", kind: "double", era: "contemporary", floor: carpet("#56627a"), wall: { mat: "flat", color: "#f0eee8" }, ceil: { mat: "flat", color: "#f5f4f0" },
    win: { w: 1.0, h: 1.5, sill: 0.8, n: 1, side: "n" }, lamp: "disc", heat: "none", store: "recess", bed: "raised", desk: "foot", wood: "#c48c50",
    photo: { valance: { h: 0.22, d: 0.3 }, rail: { color: "#a07a50", y: 2.0 }, wallLamp: { y: 1.72 }, ladder: true, bedTop: 0.78, mattress: "#27386c", hutch: true, sled: "#2c3849", micro: true, bins: true, pack: true,
      winFrame: "#2f6cb4", transom: 0.3, shade: { color: "#d9d0bd", down: 0.5 }, base: "#4a4540", door: { wood: "#dcb684", frame: "#8fcab2", plate: true, hinge: -1 } },
    blurb: "Court-Kay-Bauer (2001) double off a corridor with shared bathrooms: navy speckled carpet, Cornell's oak ladder-end beds, desks and bureaus, a MicroFridge under the window, a bulkhead over the window wall and an oak door in a mint frame.", src: "SCL Court-Kay-Bauer Hall; player photos" }),
  mews_double: R("mews_double", { name: "Mews double", kind: "double", era: "contemporary", floor: { mat: "planks", color: "#c2bdb4" }, wall: { mat: "flat", color: "#ede6d5" }, ceil: { mat: "flat", color: "#f3f0e8" },
    win: { w: 0.72, h: 1.36, sill: 0.76, n: 2, side: "n" }, lamp: "disc", heat: "none", store: "recess", bed: "raised", desk: "foot", wood: "#c48f55",
    photo: { valance: { h: 0.24, d: 0.32 }, rail: { color: "#7a5a3c", y: 2.0 }, wallLamp: { y: 1.72 }, ladder: true, bedTop: 0.8, mattress: "#ecebe6", hutch: true, sled: "#2c3849", micro: true, thermostat: true, pack: true,
      winFrame: "#5b5f63", transom: 0.36, shade: { color: "#a69d8a", down: 0.35 }, base: "#4a4540", door: { wood: "#dcb684", frame: "#8fcab2", plate: true, hinge: -1 } },
    blurb: "Mews Hall (2001) double in a pod sharing two all-gender bathrooms: a long room with two windows under a bulkhead, grey wood-look vinyl plank floor, oak ladder-end beds, desks with hutches, sled chairs, bureaus, a MicroFridge between the beds, dome wall lights and a picture rail.", src: "SCL Mews Hall; Mews & Loving House amenities; player photos" }),
  ncre_double: R("ncre_double", { name: "North Campus double", kind: "double", era: "contemporary", floor: { mat: "planks", color: "#bab5ad" }, wall: { mat: "flat", color: "#f2f2ef" }, ceil: { mat: "flat", color: "#f5f5f2" },
    win: { w: 1.6, h: 1.45, sill: 0.8, n: 1, side: "n" }, lamp: "disc", heat: "none", store: "wardrobe", bed: "raised", drawers: true, desk: "window", wood: "#8f6a47", woodStore: "#8a6545",
    photo: { valance: { h: 0.42, d: 0.55 }, rail: { color: "#a3a39e", y: 2.05 }, ladder: true, openWard: true, winFrame: "#474b4f", transom: 0.3, shade: { color: "#f3f1ea", down: 0.75, pleated: true }, base: "#3a3836" },
    blurb: "Ruth Bader Ginsburg / Hu Shih / Barbara McClintock (2022–23) corridor double: grey vinyl plank floor, walnut-tone ladder-end beds with drawers under, open-shelf wardrobe, a deep bulkhead over the window and a pleated shade; communal or privacy-option bathrooms down the hall.", src: "SCL Ruth Bader Ginsburg / Hu Shih / Barbara McClintock Hall; player photos (McClintock)" }),
  townhouse_double: R("townhouse_double", { name: "Townhouse double", kind: "double", era: "contemporary", floor: carpet("#7a7268"), wall: { mat: "flat", color: "#efe9de" }, ceil: { mat: "flat", color: "#f2efe8" },
    win: { w: 1.5, h: 1.3, sill: 0.85, n: 1, side: "n" }, lamp: "disc", heat: "unit", store: "wardrobe", bed: "low", desk: "foot", wood: "#8a6440",
    blurb: "Townhouse (1986) bedroom upstairs in a 4- or 6-person apartment: two beds, two desks, two armoires, two sets of drawers; its own manually controlled air conditioner.", src: "SCL Townhouse Apartments" }),
  akwekon_double: R("akwekon_double", { name: "Akwe:kon double", kind: "double", era: "contemporary", floor: carpet("#6b5e50"), wall: { mat: "flat", color: "#efe7da" }, ceil: { mat: "flat", color: "#f2eee6" },
    win: { w: 1.3, h: 1.5, sill: 0.8, n: 1, side: "n" }, lamp: "disc", heat: "convector", store: "closet", bed: "low", desk: "foot", wood: "#9a7048",
    blurb: "Akwe:kon (1991), the only Cornell building designed as a Program House: 35 residents in singles and doubles, closet and bureau each, carpet.", src: "SCL Akwe:kon" }),
  risley_double: R("risley_double", { name: "Risley double", kind: "double", era: "tudor", floor: carpet("#6b2a2a"), wall: { mat: "concrete", color: "#eadfc8" }, ceil: { mat: "flat", color: "#efe8d6" },
    win: { w: 1.1, h: 1.9, sill: 0.7, n: 2, side: "n", leaded: true }, lamp: "shade", heat: "radiator", store: "wardrobe", bed: "low", desk: "foot", nightstand: true, fireplace: true, wood: "#6e4b2e",
    blurb: "Risley (1913, Tudor Gothic): rooms range from a 93 sq ft single to a 273 sq ft double; this one has two nightstands, two sets of drawers, leaded windows and an old fireplace. Carpet on floors two and three.", src: "SCL Risley Residential College; Wikipedia" }),
  llc_double: R("llc_double", { name: "Latino Living Center double", kind: "double", era: "house", floor: carpet("#7a6a5e"), wall: { mat: "flat", color: "#ece2cf" }, ceil: { mat: "flat", color: "#f3eee4" },
    win: { w: 1.0, h: 1.5, sill: 0.8, n: 2, side: "e", sash: true }, lamp: "globe", heat: "radiator", store: "closet", bed: "low", desk: "foot", wood: "#8a6238",
    blurb: "Latino Living Center (Anna Comstock House): suite-style bedrooms around a shared bathroom; closet and bureau each.", src: "SCL Residence Hall Configurations; Wikipedia" }),
  eco_double: R("eco_double", { name: "Ecology House double", kind: "double", era: "midcentury", floor: carpet("#5a6a58"), wall: { mat: "flat", color: "#ebe6da" }, ceil: { mat: "flat", color: "#eeece5" },
    win: { w: 1.8, h: 1.3, sill: 0.85, n: 1, side: "n" }, lamp: "bar", heat: "unit", store: "closet", bed: "low", desk: "foot", ensuite: true, deskLamp: true, wood: "#a07a50",
    blurb: "Ecology House (Hurlburt House), a former hotel: every room is a double with its own bathroom — sink, toilet, shower — shared only with your roommate.", src: "SCL Ecology House; Wikipedia" }),

  // ── West Campus / Collegetown ──
  gothic_double: R("gothic_double", { name: "Gothic double", kind: "double", era: "gothic", floor: { mat: "planks", color: "#7a5232" }, wall: { mat: "concrete", color: "#e9e0cc" }, ceil: { mat: "flat", color: "#eee7d6" },
    win: { w: 0.9, h: 1.9, sill: 0.8, n: 2, side: "n", leaded: true }, lamp: "shade", heat: "radiator", store: "wardrobe", bed: "low", desk: "window", wood: "#6e4b2e",
    blurb: "Gothic double (Boldt, Lyon, McFaddin, Mennen; 1921–31): rooms differ in shape from entry to entry, plaster walls, tall casements in bluestone, steam radiators; triples and quads exist only in the Gothics.", src: "SCL Alice Cook House; Wikipedia: Cornell West Campus" }),
  cascadilla_single: R("cascadilla_single", { name: "Cascadilla single", kind: "single", era: "victorian", floor: carpet("#5d4a3e"), wall: { mat: "concrete", color: "#efe7d4" }, ceil: { mat: "flat", color: "#f3eee2" },
    win: { w: 0.95, h: 2.2, sill: 0.7, n: 1, side: "n", sash: true }, lamp: "globe", heat: "radiator", store: "closet", bed: "low", desk: "window", deskLamp: true, wood: "#8a6238",
    blurb: "Cascadilla Hall (1866), Cornell's first residence hall: tall rooms and tall double-hung windows over the gorge, radiators, carpet, closet and bureau; no air conditioning.", src: "SCL Cascadilla Hall" }),
  sheldon_single: R("sheldon_single", { name: "Sheldon Court single", kind: "single", era: "house", floor: carpet("#6a6460"), wall: { mat: "flat", color: "#ece5d6" }, ceil: { mat: "flat", color: "#f1ede4" },
    win: { w: 1.0, h: 1.6, sill: 0.8, n: 1, side: "n", sash: true }, lamp: "globe", heat: "radiator", store: "closet", bed: "low", desk: "window", wood: "#8a6440",
    blurb: "Sheldon Court (1903) at the edge of Collegetown: corridor singles and doubles, closet and bureau, carpet.", src: "SCL Residence Hall Configurations" }),
};

// ───────────────────────── floors ─────────────────────────
export type FloorStyle = "corridor" | "cluster" | "suite" | "pod" | "apartment" | "ensuite";
export type Bath = "communal" | "privacy" | "cluster" | "suite" | "apartment" | "private";
export interface FloorSpec {
  style: FloorStyle; bath: Bath;
  era: Era;
  /** Corridor finishes and height. */
  floor: Surf; wall: Surf; ceil: Surf; h: number; lamp: "bar" | "disc" | "globe" | "lantern" | "shade";
  /** On this floor: a lounge (its name), a kitchen, a study room, a laundry room. */
  lounge: string; kitchen: boolean; study: boolean; laundry: boolean;
  /** Where the laundry really is when it is not on the floor (shown as a fact). */
  laundryNote?: string;
  /** A hall's signature space on (or off) this floor. */
  sig?: "skylounge" | "pspace" | "theatre" | "piano" | "office" | "bridge";
  /** The lounge has a fireplace (sourced: SCL photos of Balch, Low Rise 6 and Risley lounges). */
  fireplace?: boolean;
  /** Lounge furniture accent. */
  seat: Col;
  facts: string[];
  /** Corridor details from player photos: bedroom door style, oak chair rail and baseboard, a row of recessed downlights,
   *  a glass-and-grid window wall at the corridor end, the stairwell sign plate, fire-alarm strobes. */
  fit?: { door?: DoorStyle; oak?: Col; downlights?: boolean; glassEnd?: boolean; stairSign?: boolean; strobe?: boolean };
}
const F = (o: FloorSpec) => o;
const plaster = (c: string): Surf => ({ mat: "concrete", color: c });

export const FLOORS: Record<string, FloorSpec> = {
  balch: F({ fireplace: true, style: "corridor", bath: "communal", era: "gothic", floor: carpet("#5a4a44"), wall: { mat: "flat", color: "#ede6d8" }, ceil: { mat: "flat", color: "#f0ebe0" }, h: 2.9, lamp: "lantern", lounge: "Unit lounge", kitchen: true, study: true, laundry: false, laundryNote: "Laundry rooms are on the lower level.", seat: "#8a2b2b",
    facts: ["Single and double rooms along corridors with shared corridor bathrooms; lounges, study areas, shared kitchens.", "Each of Balch's four units had its own period decor; the renovation turned original bedroom doors into lounge panelling."] }),
  dickson: F({ style: "corridor", bath: "communal", era: "georgian", floor: carpet("#6a3a34"), wall: { mat: "flat", color: "#ece4d2" }, ceil: { mat: "flat", color: "#f3efe5" }, h: 2.75, lamp: "globe", lounge: "Floor lounge", kitchen: true, study: false, laundry: false, laundryNote: "Front-loading washers and dryers in the laundry room downstairs.", sig: "piano", seat: "#8a2a2a",
    facts: ["Single, double, triple, quad and quint rooms along corridors with shared bathrooms; shared kitchens on each floor; two pianos.", "Lounges with red walls and wall-mounted TVs (SCL photos)."] }),
  donlon: F({ style: "corridor", bath: "communal", era: "midcentury", floor: { mat: "tile", color: "#b9b3a4" }, wall: { mat: "cmu", color: "#e6e2d6" }, ceil: { mat: "acoustic", color: "#efeee8" }, h: 2.5, lamp: "bar", lounge: "Floor lounge", kitchen: true, study: true, laundry: false, laundryNote: "Laundry is in the building, off the first floor.", seat: "#2f4a7a",
    facts: ["Singles, doubles and quads along corridors with shared bathrooms: three sinks on blue counters, three stalls, three showers (SCL photos).", "Lounges with TVs and shared kitchens on floors 2–6; the formal lounge, library, pool table and theatre-style room are on the first floor."] }),
  lowrise: F({ fireplace: true, style: "cluster", bath: "cluster", era: "midcentury", floor: carpet("#3f5a86"), wall: { mat: "cmu", color: "#e8e4da" }, ceil: { mat: "flat", color: "#eeede6" }, h: 2.45, lamp: "bar", lounge: "Unit lounge", kitchen: true, study: true, laundry: true, seat: "#3a6a4a",
    facts: ["Each group of rooms — one double, one triple, two singles — shares its own bathroom; groups are single gender, floors mixed.", "Each unit has a study room, a social lounge and a kitchen; the laundry (four washers, four dryers, red tile) is on the ground floor."] }),
  highrise: F({ style: "cluster", bath: "cluster", era: "midcentury", floor: carpet("#34507c"), wall: { mat: "cmu", color: "#e6e3da" }, ceil: { mat: "flat", color: "#eeede6" }, h: 2.45, lamp: "bar", lounge: "Unit lounge", kitchen: true, study: true, laundry: false, laundryNote: "Washers are on the ground floor.", sig: "skylounge", seat: "#2f4a7a",
    facts: ["Several rooms make a unit; units and floors are single gender; each unit has a study room, social lounge and kitchen.", "The Skylounge on the top floor looks out over all of North Campus: couches, a TV, a ping-pong table, big windows."] }),
  ckb: F({ style: "corridor", bath: "communal", era: "contemporary", floor: carpet("#5b675d"), wall: { mat: "flat", color: "#cfe6d6" }, ceil: { mat: "flat", color: "#f4f3ef" }, h: 2.6, lamp: "disc", lounge: "Lounge", kitchen: true, study: true, laundry: false, laundryNote: "Laundry: two rows of dryers and three washers, ground floor.", sig: "bridge", seat: "#9a3a2a",
    fit: { door: { wood: "#dcb684", frame: "#5fae98", plate: true, hinge: -1 }, oak: "#d2a76c", downlights: true, glassEnd: true, stairSign: true, strobe: true },
    facts: ["Single and double rooms along corridors with shared bathrooms; lounges (red and yellow walls), study areas and shared kitchens.", "Court, Kay and Bauer are joined by an enclosed bridge on floors 2 and 3 and an open walkway on the fourth.", "The corridors (player photos): mint-green walls, dark green-grey carpet, an oak chair rail and baseboard, round downlights, oak doors in teal frames."] }),
  mews: F({ style: "pod", bath: "privacy", era: "contemporary", floor: carpet("#706a63"), wall: { mat: "flat", color: "#efece5" }, ceil: { mat: "flat", color: "#f3f1eb" }, h: 2.6, lamp: "disc", lounge: "Wing lounge", kitchen: true, study: true, laundry: false, laundryNote: "Laundry rooms are on the east and west sides of the first floor.", seat: "#c9a23a",
    facts: ["Pod-style hallways of three to five single and double rooms with two all-gender bathrooms per pod.", "One kitchen per wing and floor; two wings either side of a courtyard joined by the Lund study lounge."] }),
  ncre: F({ style: "corridor", bath: "privacy", era: "contemporary", floor: { mat: "tileBig", color: "#c9c6be" }, wall: { mat: "flat", color: "#f2f1ed" }, ceil: { mat: "flat", color: "#f5f4f0" }, h: 2.75, lamp: "disc", lounge: "Floor lounge", kitchen: true, study: true, laundry: false, laundryNote: "Laundry room with folding table and lounge chairs on the ground floor.", sig: "piano", seat: "#2f5a5e",
    facts: ["Corridor-style: bedrooms off a hallway, communal bathrooms with privacy-option rooms — a shared sink area with separate lockable shower and toilet rooms.", "Shared kitchens, lounges and study areas; a community piano."] }),
  suite: F({ style: "suite", bath: "suite", era: "contemporary", floor: { mat: "tileBig", color: "#cdc9c0" }, wall: { mat: "flat", color: "#f3f2ee" }, ceil: { mat: "flat", color: "#f6f5f1" }, h: 2.75, lamp: "disc", lounge: "Floor lounge", kitchen: true, study: true, laundry: false, laundryNote: "Laundry is on the ground floor.", sig: "piano", seat: "#c96a2a",
    facts: ["Suite-style: a lockable door off the hallway leads to bedrooms, common space and a bathroom private to the suite (toilet room, sinks, showers).", "Lounges, study areas, shared kitchens and a music practice room."] }),
  townhouse: F({ style: "apartment", bath: "apartment", era: "contemporary", floor: carpet("#7a7268"), wall: { mat: "flat", color: "#efe9de" }, ceil: { mat: "flat", color: "#f2efe8" }, h: 2.4, lamp: "disc", lounge: "Living room", kitchen: true, study: false, laundry: false, laundryNote: "Laundry, a TV lounge and a study lounge are in the Townhouse Community Center.", seat: "#5a4a3a",
    facts: ["4- and 6-person apartments: two or three double bedrooms upstairs, a living room and kitchen, one bathroom with two sinks.", "Living room: loveseat, two cushioned chairs, coffee and end tables, lamps; dining table and chairs; a kitchen with fridge and stove (no microwave)."] }),
  risley: F({ fireplace: true, style: "corridor", bath: "communal", era: "tudor", floor: { mat: "planks", color: "#7a5232" }, wall: plaster("#e6dac2"), ceil: { mat: "flat", color: "#ece4d0" }, h: 3.1, lamp: "lantern", lounge: "Piano Room", kitchen: true, study: false, laundry: false, laundryNote: "Laundry is in the basement.", sig: "theatre", seat: "#5a2a22",
    facts: ["Single and double rooms on corridors, with all-gender bathrooms above the first floor and a kitchen on every floor.", "Room features: balconies, fireplaces, dumbwaiter shafts, secret stairwells, bay windows, turrets — plus its own theatre and the Risley Dining Room."] }),
  akwekon: F({ style: "corridor", bath: "communal", era: "contemporary", floor: carpet("#6b5e50"), wall: { mat: "flat", color: "#ede4d4" }, ceil: { mat: "flat", color: "#f2eee6" }, h: 2.5, lamp: "disc", lounge: "TV room", kitchen: true, study: true, laundry: true, seat: "#7a3a2a",
    facts: ["35 residents in singles and doubles; a community multipurpose room, TV room, library, two study lounges, a computer room.", "A kitchen with microwave, dishwasher, oven, refrigerator and food storage."] }),
  jam: F({ style: "cluster", bath: "cluster", era: "midcentury", floor: carpet("#3f5a86"), wall: { mat: "cmu", color: "#e8e4da" }, ceil: { mat: "flat", color: "#eeede6" }, h: 2.45, lamp: "bar", lounge: "Unit lounge", kitchen: true, study: true, laundry: true, sig: "pspace", seat: "#7a2a5a",
    facts: ["Four units of six suites; each suite has a bathroom and four rooms (a double, a triple and two singles).", "The Performance Space (P-Space) has a sound system and stage lighting, and doubles as a recording studio with a booth and a drum room.", "Practice rooms with pianos and a drum set (Cornell Daily Sun, 2017)."] }),
  ujamaa: F({ style: "cluster", bath: "cluster", era: "midcentury", floor: carpet("#4a3a5a"), wall: { mat: "cmu", color: "#e8e3d8" }, ceil: { mat: "flat", color: "#eeede6" }, h: 2.45, lamp: "bar", lounge: "Unit lounge", kitchen: true, study: true, laundry: true, sig: "piano", seat: "#9a6a1a",
    facts: ["All rooms are in clusters of one double, one triple, two singles and a shared bathroom; several clusters make a unit with a study room, lounge and kitchen.", "TV/social lounges, a study lounge, a library and a piano."] }),
  lowrise8: F({ style: "cluster", bath: "cluster", era: "midcentury", floor: carpet("#3f5a86"), wall: { mat: "cmu", color: "#e9e5db" }, ceil: { mat: "flat", color: "#eeede6" }, h: 2.45, lamp: "bar", lounge: "Unit lounge", kitchen: true, study: true, laundry: true, seat: "#3a5a8a",
    facts: ["Holland International Living Center: Low Rise 8, the same four units of six suites as the other Low Rises."] }),
  llc: F({ style: "suite", bath: "suite", era: "house", floor: { mat: "planks", color: "#8a6238" }, wall: { mat: "flat", color: "#ebe1cc" }, ceil: { mat: "flat", color: "#f2ede2" }, h: 2.6, lamp: "globe", lounge: "Common room", kitchen: true, study: true, laundry: true, seat: "#a83a2a",
    facts: ["Suite-style (SCL configurations page): bedrooms off a shared common space and bathroom.", "The Latino Living Center houses about 56 residents in Anna Comstock House, across the street from Risley."] }),
  eco: F({ style: "ensuite", bath: "private", era: "midcentury", floor: carpet("#4f5a4a"), wall: { mat: "flat", color: "#e9e4d8" }, ceil: { mat: "acoustic", color: "#efeee8" }, h: 2.5, lamp: "bar", lounge: "Common room", kitchen: true, study: true, laundry: true, seat: "#4a6a3a",
    facts: ["Corridor-style, but every room is a double with its own bathroom (it was a hotel).", "A large kitchen, common rooms for study and socialising, laundry, a bike room; Project Greenhouse's self-built greenhouse out back."] }),
  house: F({ style: "corridor", bath: "communal", era: "contemporary", floor: carpet("#6a6a66"), wall: { mat: "flat", color: "#ece6da" }, ceil: { mat: "acoustic", color: "#f0efea" }, h: 2.7, lamp: "disc", lounge: "House lounge", kitchen: true, study: true, laundry: false, laundryNote: "Laundry is in the house's main building, by the House Office.", sig: "office", seat: "#7a2a2a",
    facts: ["Most residents live in corridor singles and doubles with shared bathrooms; a limited number of five-person suites have their own bathroom and sitting room.", "Each house has a House Office, its own dining room with a House Chef, a library and a common room; the House Professor-Dean lives in the house with their family."] }),
  gothic: F({ style: "corridor", bath: "communal", era: "gothic", floor: { mat: "planks", color: "#6e4b2e" }, wall: plaster("#e2d8c2"), ceil: { mat: "flat", color: "#ebe3d0" }, h: 3.0, lamp: "globe", lounge: "Entry lounge", kitchen: false, study: false, laundry: false, laundryNote: "Some Gothics have their own laundry; otherwise it is in the house's main building.", seat: "#5a3a22",
    facts: ["Collegiate Gothic halls of bluestone trimmed with Indiana limestone, by Day & Klauder, 1913–31.", "Singles, doubles, triples and quads along hallways with shared bathrooms; every Gothic has lounge space."] }),
  cascadilla: F({ style: "corridor", bath: "communal", era: "victorian", floor: carpet("#5d3a34"), wall: plaster("#ebe2cc"), ceil: { mat: "flat", color: "#f1ebdc" }, h: 3.5, lamp: "globe", lounge: "Lounge", kitchen: true, study: true, laundry: true, sig: "piano", seat: "#3a4a6a",
    facts: ["Single and double rooms along a corridor, floors mixed gender; lounges, study areas, a kitchen, a piano room, laundry.", "Built 1866 and Cornell's first residence hall from 1869; it holds the Service Center for all Collegetown residence halls."] }),
  sheldon: F({ style: "corridor", bath: "communal", era: "house", floor: carpet("#5a5450"), wall: { mat: "flat", color: "#ebe4d4" }, ceil: { mat: "flat", color: "#f1ede4" }, h: 2.9, lamp: "globe", lounge: "Lounge", kitchen: true, study: false, laundry: false, seat: "#4a5a3a",
    facts: ["Corridor-style singles and doubles with shared bathrooms (SCL configurations)."] }),
  corridor: F({ style: "corridor", bath: "communal", era: "contemporary", floor: carpet("#6a6a66"), wall: { mat: "flat", color: "#ece8df" }, ceil: { mat: "flat", color: "#f2f0ea" }, h: 2.7, lamp: "disc", lounge: "Lounge", kitchen: true, study: false, laundry: false, seat: "#5a4a3a",
    facts: ["Rooms along a corridor with a shared bathroom (details not documented)."] }),
};

/** Per hall facility code: [room type, floor type]. */
export const HALL: Record<string, [string, string]> = {
  "3009": ["balch_double", "balch"], "3018": ["dickson_double", "dickson"], "3026": ["donlon_double", "donlon"],
  "3206": ["lowrise_double", "lowrise"], "3207": ["lowrise_double", "lowrise"], "3208": ["lowrise_double", "lowrise8"], "3209": ["lowrise_double", "jam"], "3210": ["lowrise_double", "ujamaa"],
  "3205": ["highrise_double", "highrise"], "3201": ["highrise_double", "highrise"],
  "3202": ["ckb_double", "ckb"], "3202K": ["ckb_double", "ckb"], "3202A": ["ckb_double", "ckb"], "3203": ["mews_double", "mews"],
  "3223": ["ncre_double", "ncre"], "3224": ["ncre_double", "ncre"], "3225": ["ncre_double", "ncre"],
  "3221": ["modern", "suite"], "3222": ["modern", "suite"],
  "3003": ["risley_double", "risley"], "3091": ["akwekon_double", "akwekon"], "3007": ["llc_double", "llc"], "3127": ["eco_double", "eco"],
  "3005": ["gothic", "gothic"], "3004T": ["gothic", "gothic"], "3004N": ["gothic", "gothic"], "3004S": ["gothic", "gothic"],
  "3012": ["gothic_double", "gothic"], "3014": ["gothic_double", "gothic"], "3006H": ["gothic_double", "gothic"], "3006T": ["gothic_double", "gothic"], "3011": ["gothic_double", "gothic"],
  "3031": ["westhouse", "house"], "3032": ["westhouse", "house"], "3033": ["westhouse", "house"], "3034": ["westhouse", "house"], "3035": ["westhouse", "house"],
  "3001": ["cascadilla_single", "cascadilla"], "3090": ["sheldon_single", "sheldon"],
};
for (const l of "ABCDEFGH") HALL[`3030${l}`] = ["townhouse_double", "townhouse"];

/**
 * The room for hall `fac` of template `t` (t defaults to the hall's own template). A room of another template than
 * asked for (a visitor's layout of a template the hall no longer uses) falls back to that template's base room.
 */
export function hallRoom(fac: string | null | undefined, t?: TemplateId): RoomSpec {
  const r = fac ? ROOMS[HALL[fac]?.[0] ?? ""] : undefined;
  if (r && (!t || r.t === t)) return r;
  return ROOMS[t ?? r?.t ?? "gothic"];
}
export function hallFloor(fac: string | null | undefined): FloorSpec { return FLOORS[(fac && HALL[fac]?.[1]) || "corridor"]; }
export const roomById = (id: string): RoomSpec | undefined => ROOMS[id];
/** A hall's room number for you (door plate, corridor, move-in caption): floor 2–4, room 10–46. */
export function roomNumber(fac: string): string {
  const seed = [...fac].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  return `${2 + (seed % 3)}${String(10 + (seed % 37)).padStart(2, "0")}`;
}
/** Templates whose base box is what TEMPLATES still describes (the Phone store's size line uses the hall's room). */
export const roomSize = (fac: string | null | undefined, t: TemplateId) => { const r = hallRoom(fac, t); return { w: r.w, d: r.d, h: r.h, name: r.name }; };
void TEMPLATES;
