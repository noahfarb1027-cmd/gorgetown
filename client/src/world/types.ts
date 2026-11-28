/**
 * WORLD CONTRACT — shared types for every world workstream.
 * Owned by the lead. Do not edit; if you need a change, say so in your report.
 * See docs/WORLD_FORMAT.md for file formats and docs/ART_DIRECTION.md for the look.
 *
 * Coordinates everywhere ("game coords"):
 *   origin lon0=-76.4840, lat0=42.4470  (UTM 18N: E 377961.29, N 4700474.84)
 *   x = metres east, z = metres SOUTH (north is -z), y = NAVD88 elevation(m) − 230.
 *   1 unit = 1 metre. Bearings: 0° = north (-z), 90° = east (+x).
 */
import type * as THREE from "three";

// ───────────────────────── Buildings (client/public/campus/buildings.json v2) ─────────────────────────

export type RoofForm = "flat" | "gable" | "hip" | "mansard" | "shed" | "complex" | "dome" | "spire" | "none";

export interface RoofInfo {
  form: RoofForm;
  /** Dominant pitch in degrees (0 for flat). */
  pitch: number;
  /** Median real roof colour sampled from NYS orthoimagery, "#rrggbb". */
  color: string;
  /** Material guess from colour/form; a style spec may override. */
  mat?: RoofMaterial;
  /** Slice of shells.pos.bin in VERTICES (xyz float32 triples, absolute game coords). */
  v0: number;
  vn: number;
  /** Slice of shells.idx.bin in INDICES (uint32, local to this building's vertex block; CCW seen from above). */
  i0: number;
  in: number;
}

export interface BuildingRecord {
  /** Stable id: "cu<OBJECTID>" (+ ".<part>" for multipolygon parts) or "osm<wayId>". */
  id: string;
  /** Cornell facility code (links styles.json and the facility page), when known. */
  fac?: string;
  name: string | null;
  kind: "cu" | "outline" | "bridge" | "osm" | "underground";
  /** Outer footprint ring [x,z], counter-clockwise seen from above with north up; no closing duplicate. */
  ring: [number, number][];
  holes?: [number, number][][];
  /** Terrain y at each ring vertex (walls meet sloping ground). */
  grade: number[];
  /** min(grade). */
  base: number;
  /** Representative roof height above base (LiDAR p90), metres. */
  h: number;
  /** Absolute y of the highest roof point (p99). */
  top: number;
  /** Absolute y of the typical wall top / eave line (robust low rim). Windows go below this. */
  eave: number;
  /**
   * Wall-top polyline along the outer ring: [x, z, y]. Same winding as `ring`, closed implicitly.
   * Contains every ring vertex in order and may add intermediate points (gable peaks etc).
   * Roof-mesh boundary vertices coincide exactly with these points (watertight).
   */
  rim: [number, number, number][];
  holeRims?: [number, number, number][][];
  roof: RoofInfo;
  /** Bridges only: deck surface y. */
  deck?: number;
  /** From Cornell facility data when available. */
  year?: number;
  gsf?: number;
  floors?: number;
  flags?: string[];
}

export interface BuildingsFile {
  version: 2;
  origin: { lon: number; lat: number; yOffset: number; utmE: number; utmN: number };
  buildings: BuildingRecord[];
}

/** Decoded roof mesh for one building (views into the shared buffers). */
export interface RoofMesh {
  positions: Float32Array; // xyz, absolute game coords
  indices: Uint32Array; // local
}

// ───────────────────────── Building style specs (client/public/campus/styles.json) ─────────────────────────
// Authored from reference photos + Cornell facility descriptions, keyed by facility code.
// Everything is optional except `archetype`, `wall`, `roof`, `windows`; the generator fills gaps from archetype defaults.

export type Archetype =
  | "collegiate_gothic" // Llenroc stone, pointed arches, slate roofs (Willard Straight, Balch, Baker dorms, Myron Taylor)
  | "victorian_gothic" // polychrome brick/stone High Victorian (Sage Hall, Sage Chapel, Barnes)
  | "second_empire" // 1860s-70s stone blocks with mansard roofs (Morrill, McGraw, White)
  | "romanesque" // round arches, heavy masonry (Uris Library, Lincoln, Boardman-era)
  | "neoclassical" // columns, porticos, symmetric stone (Goldwin Smith, Bailey, Baker Lab, Stimson)
  | "georgian" // red brick, white trim, regular sashes (Dickson, Statler-era brick)
  | "tudor" // half-timber / brick Tudor revival (Risley, many fraternities)
  | "art_deco" // 1930s-50s stripped classical / deco (Olin Hall, Mann Library, Day Hall, Warren)
  | "midcentury" // 1950s-60s modern boxes, strip windows (Olin Library, Clark, Malott, Hollister, Phillips)
  | "brutalist" // exposed concrete / monolithic (Johnson Museum, Uris Hall Cor-Ten, Bradfield)
  | "contemporary_glass" // curtain wall (Duffield atrium, PSB, Klarman, Gates)
  | "contemporary_panel" // metal/terracotta/brick rainscreen, punched windows (new North Campus dorms, Weill, Upson)
  | "industrial" // heating plant, shops, large steel-sash windows (Rand)
  | "house_wood" // clapboard/shingle houses, porches
  | "house_masonry" // brick/stucco/stone houses, fraternities
  | "arena" // Barton, Lynah, Bartels, Teagle
  | "stadium" // Schoellkopf Crescent
  | "greenhouse"
  | "parking"
  | "utility";

export type WallMaterial =
  | "llenroc" // local grey-blue Ithaca bluestone, rough random ashlar (THE Cornell gothic stone)
  | "bluestone_ashlar" // dressed grey stone, coursed (Arts Quad "Stone Row")
  | "limestone" // smooth buff/cream Indiana limestone
  | "sandstone_red" // red Medina sandstone (Lincoln Hall)
  | "brick_red"
  | "brick_buff" // yellow/buff brick (Ag Quad, Rand)
  | "brick_brown"
  | "brick_painted"
  | "concrete" // smooth/poured
  | "concrete_board" // board-formed (Johnson Museum)
  | "stucco"
  | "clapboard"
  | "shingle"
  | "metal_panel"
  | "corten" // weathering steel (Uris Hall)
  | "terracotta"
  | "marble"
  | "glass_curtain"; // whole wall is glazing with mullions

export type RoofMaterial =
  | "slate" | "slate_green" | "copper_green" | "tile_red" | "asphalt_shingle" | "metal_standing_seam"
  | "membrane_light" | "membrane_dark" | "gravel" | "glass" | "concrete";

export type WindowType =
  | "pointed_arch" // gothic lancet / two-centred arch
  | "round_arch"
  | "segmental_arch"
  | "rect_sash" // double-hung with muntins
  | "rect_casement"
  | "mullioned_group" // stone-mullioned banks (gothic/Tudor), `group` lights per bay
  | "ribbon" // continuous horizontal strip
  | "curtain_wall" // floor-to-floor glazing grid
  | "punched_modern" // frameless square/vertical punched openings
  | "industrial_grid" // big multi-pane steel sash
  | "slit"
  | "none";

export interface WindowSpec {
  type: WindowType;
  /** Single opening width / height in metres. */
  w: number;
  h: number;
  /** Bay spacing centre-to-centre along the wall, metres. */
  spacing: number;
  /** Openings per bay (1 = single, 2 = paired…). */
  group?: number;
  /** Sill height above the floor line, metres. */
  sill?: number;
  frame?: string; // "#hex" frame/mullion colour
  glass?: "clear" | "dark" | "reflective_blue" | "reflective_green" | "bronze" | "leaded";
  surround?: "none" | "stone" | "brick_arch" | "quoined" | "hood_mold" | "lintel_sill" | "flat_band";
  tracery?: boolean;
  shutters?: string | null; // "#hex" or null
  /** Coloured strip on one jamb of some "box" surrounds (Upson): 1 in `every` windows, side L / R / random. */
  jamb?: { color: string; every?: number; side?: "L" | "R"; w?: number };
}

export type FeatureSide = "N" | "S" | "E" | "W" | number; // number = bearing in degrees the feature FACES

export type Feature =
  | { type: "portico"; side: FeatureSide; columns: number; order?: "doric" | "ionic" | "corinthian" | "tuscan"; pediment?: boolean; width?: number; depth?: number; height?: number; steps?: number }
  | { type: "tower"; where: FeatureSide | "center" | [number, number]; w: number; h: number; top: "pyramid" | "crenellated" | "spire" | "flat" | "cupola" | "dome"; clock?: boolean; belfry?: boolean }
  | { type: "dome"; where?: "center" | [number, number]; radius: number; color?: string; lantern?: boolean }
  | { type: "buttresses"; spacing?: number }
  | { type: "crenellation" }
  | { type: "arcade"; side: FeatureSide; arch?: "round" | "pointed"; bays?: number }
  | { type: "colonnade"; side: FeatureSide; columns?: number; order?: "doric" | "ionic" | "corinthian" | "tuscan" }
  | { type: "pilasters"; spacing?: number }
  | { type: "quoins" }
  | { type: "belt_courses"; every?: number }
  | { type: "bay_windows"; side?: FeatureSide; count?: number }
  | { type: "dormers"; kind?: "gabled" | "shed" | "gothic"; count?: number }
  | { type: "chimneys"; count?: number }
  | { type: "fins"; spacing?: number; color?: string } // vertical sunshade fins / brise-soleil
  | { type: "canopy"; side: FeatureSide; width?: number }
  | { type: "cantilever"; side: FeatureSide; depth?: number }
  | { type: "stair_tower"; where: FeatureSide }
  | { type: "sign"; text: string; side?: FeatureSide };

export interface BuildingStyle {
  archetype: Archetype;
  wall: {
    material: WallMaterial;
    color: string; // "#hex" dominant wall colour as it really looks
    accent?: string; // bands / second colour (polychrome brick etc)
    coursing?: "random_ashlar" | "coursed" | "rubble" | "running_bond" | "panel";
  };
  /** Window surrounds, belt courses, quoins, cornice. */
  trim?: { material?: "limestone" | "sandstone" | "wood" | "metal" | "concrete" | "brick"; color: string };
  /** Visible plinth / water table. */
  plinth?: { height: number; color?: string };
  roof: {
    material: RoofMaterial;
    color?: string; // override ortho colour if photos show different
    /** Roof-edge treatment. */
    edge?: "eave" | "parapet" | "cornice" | "bracketed_cornice" | "crenellated" | "balustrade";
  };
  /** Above-grade storeys at the main eave, and their heights (m). */
  floors?: number;
  floorHeight?: number;
  groundFloorHeight?: number;
  windows: WindowSpec;
  /** Overrides for the ground and top storeys (merged over `windows`). */
  groundWindows?: Partial<WindowSpec>;
  topWindows?: Partial<WindowSpec>;
  entrance?: {
    type: "gothic_arch" | "round_arch" | "portico" | "porch" | "modern_canopy" | "recessed_glass" | "double_door" | "storefront";
    side?: FeatureSide;
    color?: string; // door colour
    steps?: number;
  };
  features?: Feature[];
  /** Per-side overrides when one facade differs (e.g. glass atrium on the south side). */
  sides?: Partial<Record<"N" | "S" | "E" | "W", { wall?: BuildingStyle["wall"]; windows?: Partial<WindowSpec>; blank?: boolean }>>;
  /** Free text for anything the vocabulary can't express (used when hand-detailing landmarks). */
  notes?: string;
  /** How this spec was derived. */
  confidence?: "photo" | "description" | "memory" | "inferred";
  sources?: string[];
}

/** Facts for the "This place" card (client/public/campus/places.json), keyed by facility code. */
export interface PlaceFacts {
  name: string; // display name, e.g. "Goldwin Smith Hall"
  short?: string; // "Goldwin Smith"
  zone?: string; // "Arts Quad"
  built?: number;
  architect?: string;
  styleLabel?: string; // "Beaux-Arts"
  use?: string; // "College of Arts & Sciences; Temple of Zeus café"
  blurb?: string; // 1-3 original sentences, factual, no copied text
  enterable?: boolean;
  sources?: string[];
}

// ───────────────────────── Trees (client/public/campus/trees.bin) ─────────────────────────
/** Float32 records, TREE_STRIDE floats each: x, z, groundY, height, crownRadius, kind, species, seed */
export const TREE_STRIDE = 8;
export const TreeKind = { Deciduous: 0, Conifer: 1, Ornamental: 2, Columnar: 3, Shrub: 4 } as const;

// ───────────────────────── Spaces (exterior world and interiors share this) ─────────────────────────
export interface Space {
  /** Walkable surface y at (x,z) given the walker's current y. */
  floorAt(x: number, z: number, currentY: number): number;
  /** Push a circle of `radius` out of solids. Mutates pos. */
  collide(pos: THREE.Vector3, radius: number): void;
}

/** Global look state pushed to every system each frame/tick. */
export interface WorldLook {
  /** 0 = full day … 1 = full night. */
  night: number;
  /** Sun direction (unit, pointing from ground toward the sun). */
  sunDir: THREE.Vector3;
  /** 0..1 snow cover on ground/roofs. */
  snow: number;
  /** 0..1 wetness. */
  wet: number;
  /** Season from the real date: 0 winter (bare), 1 spring, 2 summer, 3 fall colour, 4 late fall (bare, brown leaves). */
  season: 0 | 1 | 2 | 3 | 4;
  /** Seconds, monotonically increasing (for wind etc). */
  time: number;
}
