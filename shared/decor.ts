// Dorm decor catalogue (docs/SPECS.md §10) — single source of truth for the Phone Store "Decor" section (client),
// the room's placement + rendering (client/src/interiors/rooms/dorm.ts, client/src/dorm/decor_mesh.ts), layout
// validation (shared/dorm.ts, server) and the `decor_items` seed in supabase/migrations/0007_dorm.sql (keep in sync).
// Original designs only: no real people, no university logos or wordmarks, no real brands or bands.

/** floor: stands on the floor (or, with `surface`, on a desk/shelf top) · rug: flat on the floor · wall: hangs on a wall. */
export type DecorKind = "floor" | "rug" | "wall";
export type DecorCat = "rugs" | "posters" | "lights" | "plants" | "furniture" | "things";

export interface Decor {
  id: string;
  name: string;
  cat: DecorCat;
  kind: DecorKind;
  /** Can also sit on top of furniture (desk, dresser, shelf). */
  surface?: boolean;
  /** Bux (20–400). */
  price: number;
  /** Footprint width (local x), depth (local z) and height, metres. Wall items: w × h on the wall, d = thickness. */
  w: number; d: number; h: number;
  /** No longer sold (decor_items.enabled = false, migration 0011): hidden from the Store unless owned; kept so owned
   *  copies, saved rooms and story gifts still resolve. */
  retired?: boolean;
  /** Mesh recipe (client/src/dorm/decor_mesh.ts). */
  model: string;
  color: string;
  color2?: string;
  blurb: string;
}

export const DECOR_CATS: { cat: DecorCat; label: string }[] = [
  { cat: "rugs", label: "Rugs" },
  { cat: "posters", label: "Wall art" },
  { cat: "lights", label: "Lights" },
  { cat: "plants", label: "Plants" },
  { cat: "furniture", label: "Furniture" },
  { cat: "things", label: "Things" },
];

export const DECOR: Decor[] = [
  // rugs
  { id: "rug_round_cream", name: "Round cream rug", cat: "rugs", kind: "rug", price: 60, w: 1.4, d: 1.4, h: 0.02, model: "rug_round", color: "#e8dcc2", color2: "#c9b48a", blurb: "Soft, round, survives a spilled tea." },
  { id: "rug_runner_lake", name: "Lake stripe runner", cat: "rugs", kind: "rug", price: 80, w: 0.8, d: 1.8, h: 0.02, model: "rug_stripe", color: "#3d6f8e", color2: "#e9e4d8", blurb: "Blue and cream stripes, bed-to-desk length." },
  { id: "rug_shag_red", name: "Carnelian shag rug", cat: "rugs", kind: "rug", price: 140, w: 1.6, d: 1.2, h: 0.03, model: "rug_shag", color: "#a3262a", blurb: "Deep red and deeply fluffy." },
  { id: "rug_checker", name: "Checkerboard rug", cat: "rugs", kind: "rug", price: 110, w: 1.5, d: 1.5, h: 0.02, model: "rug_checker", color: "#2b2c27", color2: "#efe6d2", blurb: "Black-and-cream squares. Very decisive." },
  // wall art (procedural original prints)
  { id: "poster_gorge", name: "Waterfall print", cat: "posters", kind: "wall", price: 30, w: 0.6, d: 0.02, h: 0.9, model: "poster:gorge", color: "#3f6b5a", blurb: "A tall waterfall in five flat colours." },
  { id: "poster_lake", name: "Lake at dusk print", cat: "posters", kind: "wall", price: 30, w: 0.9, d: 0.02, h: 0.6, model: "poster:lake", color: "#e0784a", blurb: "Long lake, orange sky, hills going purple." },
  { id: "poster_tower", name: "Bell tower silhouette", cat: "posters", kind: "wall", price: 40, w: 0.6, d: 0.02, h: 0.9, model: "poster:tower", color: "#1f2a44", blurb: "A clock tower against a starry sky." },
  { id: "poster_topo", name: "Finger Lakes topo print", cat: "posters", kind: "wall", price: 45, w: 0.8, d: 0.02, h: 0.6, model: "poster:topo", color: "#efe6d2", blurb: "Contour lines of long, skinny lakes." },
  { id: "poster_gig", name: "Gig poster: The Prelim Panic", cat: "posters", kind: "wall", price: 35, w: 0.6, d: 0.02, h: 0.85, model: "poster:gig", color: "#c9a23a", blurb: "A band that doesn't exist, playing a night that never happened." },
  { id: "poster_space", name: "Retro rocket poster", cat: "posters", kind: "wall", price: 35, w: 0.6, d: 0.02, h: 0.85, model: "poster:space", color: "#2f4a5e", blurb: "Fins, portholes, a ringed planet." },
  { id: "tapestry_sunset", name: "Sunset tapestry", cat: "posters", kind: "wall", price: 120, w: 1.6, d: 0.02, h: 1.2, model: "tapestry:sunset", color: "#e0784a", color2: "#4b2b4f", blurb: "Big, soft, covers a whole cinderblock wall." },
  { id: "tapestry_geo", name: "Geometric tapestry", cat: "posters", kind: "wall", price: 120, w: 1.4, d: 0.02, h: 1.2, model: "tapestry:geo", color: "#2f5d3a", color2: "#e9dfc8", blurb: "Woven triangles in green and cream." },
  { id: "scarf_hockey", name: "Hockey-fan scarf", cat: "posters", kind: "wall", price: 70, w: 1.4, d: 0.04, h: 0.35, model: "scarf", color: "#b31b1b", color2: "#f4f1ea", blurb: "Red and white bars, hung like a banner. Wear it to the rink." },
  { id: "pennant_red", name: "Red pennant", cat: "posters", kind: "wall", price: 25, w: 0.9, d: 0.02, h: 0.35, model: "pennant", color: "#b31b1b", color2: "#f4f1ea", blurb: "A plain red felt pennant with a cream stripe." },
  { id: "corkboard", name: "Cork board", cat: "posters", kind: "wall", price: 40, w: 0.8, d: 0.03, h: 0.6, model: "cork", color: "#b48a5a", blurb: "Covered in notes to self." },
  { id: "clock_wall", name: "Wall clock", cat: "posters", kind: "wall", price: 55, w: 0.32, d: 0.05, h: 0.32, model: "clock", color: "#f4f1ea", color2: "#2b2c27", blurb: "Tells you you're late for the bus." },
  // lights
  { id: "lights_warm", name: "Warm string lights", cat: "lights", kind: "wall", price: 50, w: 2.0, d: 0.04, h: 0.3, model: "lights:warm", color: "#ffd38a", blurb: "Thirty warm bulbs, swagged." },
  { id: "lights_color", name: "Colour string lights", cat: "lights", kind: "wall", price: 60, w: 2.0, d: 0.04, h: 0.3, model: "lights:color", color: "#ff6a5a", blurb: "Red, gold, green, blue, repeat." },
  { id: "neon_goose", name: "Goose neon sign", cat: "lights", kind: "wall", price: 400, retired: true, w: 0.8, d: 0.05, h: 0.55, model: "neon_goose", color: "#ff5ea8", blurb: "A glowing pink goose outline. The flex of the floor." },
  { id: "lamp_desk", name: "Desk lamp", cat: "lights", kind: "floor", surface: true, price: 45, w: 0.25, d: 0.25, h: 0.45, model: "lamp_desk", color: "#2f6a48", blurb: "Green shade, warm bulb, prelim season essential." },
  { id: "lamp_floor", name: "Arc floor lamp", cat: "lights", kind: "floor", price: 130, w: 0.7, d: 0.5, h: 1.7, model: "lamp_floor", color: "#c9a23a", blurb: "Brass arc over the beanbag." },
  { id: "lava_lamp", name: "Lava lamp", cat: "lights", kind: "floor", surface: true, price: 65, w: 0.18, d: 0.18, h: 0.42, model: "lava", color: "#e0484a", color2: "#3d2b6f", blurb: "Hypnotic red blobs." },
  // plants
  { id: "plant_pothos", name: "Pothos", cat: "plants", kind: "floor", surface: true, price: 40, w: 0.3, d: 0.3, h: 0.4, model: "plant:pothos", color: "#3f7d3a", blurb: "Unkillable. Trails off the desk." },
  { id: "plant_monstera", name: "Monstera", cat: "plants", kind: "floor", price: 120, w: 0.6, d: 0.6, h: 1.1, model: "plant:monstera", color: "#2f6a3a", blurb: "Big split leaves, big personality." },
  { id: "plant_succulents", name: "Succulent trio", cat: "plants", kind: "floor", surface: true, price: 25, w: 0.35, d: 0.15, h: 0.15, model: "plant:succulent", color: "#7aa07a", blurb: "Three tiny pots on the windowsill energy." },
  { id: "plant_cactus", name: "Tall cactus", cat: "plants", kind: "floor", price: 70, w: 0.35, d: 0.35, h: 1.0, model: "plant:cactus", color: "#4a7a4a", blurb: "Don't hug it." },
  // furniture
  { id: "beanbag_red", name: "Red beanbag", cat: "furniture", kind: "floor", price: 150, w: 0.85, d: 0.85, h: 0.6, model: "beanbag", color: "#b31b1b", blurb: "The best seat in the room." },
  { id: "beanbag_navy", name: "Navy beanbag", cat: "furniture", kind: "floor", price: 150, w: 0.85, d: 0.85, h: 0.6, model: "beanbag", color: "#1f2a44", blurb: "For your roommate." },
  { id: "chair_papasan", name: "Papasan chair", cat: "furniture", kind: "floor", price: 280, w: 1.0, d: 1.0, h: 0.8, model: "papasan", color: "#c9a271", color2: "#e9dfc8", blurb: "Round rattan bowl, enormous cushion." },
  { id: "fridge_mini", name: "Mini fridge", cat: "furniture", kind: "floor", price: 220, w: 0.48, d: 0.5, h: 0.85, model: "fridge", color: "#e9e9e6", blurb: "Holds exactly one week of yoghurt." },
  { id: "bookshelf", name: "Bookshelf", cat: "furniture", kind: "floor", price: 180, w: 0.8, d: 0.3, h: 1.5, model: "bookshelf", color: "#8a6a45", blurb: "Three shelves of textbooks you'll sell back." },
  { id: "mirror_floor", name: "Leaning mirror", cat: "furniture", kind: "floor", price: 160, w: 0.55, d: 0.3, h: 1.6, model: "mirror", color: "#c9a23a", blurb: "Full length, gold frame, fit checks." },
  // things
  { id: "record_player", name: "Record player", cat: "things", kind: "floor", surface: true, price: 260, w: 0.45, d: 0.35, h: 0.15, model: "record", color: "#6f4d31", blurb: "Spins a record that isn't by anyone famous." },
  { id: "goose_plush", name: "Goose plush", cat: "things", kind: "floor", surface: true, price: 90, retired: true, w: 0.3, d: 0.45, h: 0.4, model: "goose", color: "#8a7a66", blurb: "Soft, grey, still judging you." },
  { id: "kettle", name: "Electric kettle", cat: "things", kind: "floor", surface: true, price: 30, w: 0.2, d: 0.2, h: 0.25, model: "kettle", color: "#d9d6cf", blurb: "Ramen at 2 am. (Check your hall's rules.)" },
];

export const DECOR_BY_ID: ReadonlyMap<string, Decor> = new Map(DECOR.map((d) => [d.id, d]));
export const decor = (id: string | null | undefined) => (id ? DECOR_BY_ID.get(id) : undefined);
