// Cosmetics catalogue (docs/SPECS.md §15) — single source of truth for the shop (client), avatar rendering (client),
// the Eco-Market (server, §14) and the `items` seed in supabase/migrations/0006_cosmetics.sql (keep that seed in sync).
// Original designs only: no university logos or wordmarks, no real brands.

export type Slot = "hoodie" | "hat" | "scarf" | "pack" | "charm" | "glasses";

export interface Cosmetic {
  id: string;
  name: string;
  slot: Slot;
  /** Shop price in Bux (40–600). */
  price: number;
  /** Main colour (hoodie colour for hoodies). */
  color: string;
  /** Secondary colour (stripes, pom, lenses, roll…). */
  color2?: string;
  /** Mesh variant within the slot. */
  style?: "bucket" | "earmuffs" | "pom" | "rolltop" | "stripe" | "long" | "round" | "shades" | "goose" | "goose_gold" | "plain";
  /** Limited, numbered edition: total units the shop will ever sell. */
  supply?: number;
  /** No longer sold (items.enabled = false, migration 0011): hidden from the shop, creator and market list unless the
   *  player already owns one; kept here so copies already owned still render and can still be traded. */
  retired?: boolean;
  blurb: string;
}

export const SLOTS: { slot: Slot; label: string }[] = [
  { slot: "hoodie", label: "Hoodies" },
  { slot: "hat", label: "Hats" },
  { slot: "scarf", label: "Scarves" },
  { slot: "pack", label: "Backpacks" },
  { slot: "charm", label: "Charms" },
  { slot: "glasses", label: "Glasses" },
];

export const COSMETICS: Cosmetic[] = [
  // hoodies (extend the creator's swatches)
  { id: "hoodie_lake", name: "Lake Effect hoodie", slot: "hoodie", price: 60, color: "#3d6f8e", blurb: "The grey-blue of the lake in February." },
  { id: "hoodie_moss", name: "Gorge Moss hoodie", slot: "hoodie", price: 60, color: "#56713f", blurb: "Damp-rock green, as seen from a footbridge." },
  { id: "hoodie_sunset", name: "Slope Sunset hoodie", slot: "hoodie", price: 80, color: "#e0784a", blurb: "Orange like the sky over the hill at 5 pm." },
  { id: "hoodie_oat", name: "Oatmilk hoodie", slot: "hoodie", price: 80, color: "#efe6d2", blurb: "Cream. Brave choice near a dining hall." },
  { id: "hoodie_plum", name: "Plum Night hoodie", slot: "hoodie", price: 120, color: "#4b2b4f", blurb: "For prelim season." },
  { id: "hoodie_gold", name: "Tower Gold hoodie", slot: "hoodie", price: 400, color: "#c9a227", supply: 100, blurb: "Numbered run of 100." },
  // hats
  { id: "hat_bucket_olive", name: "Olive bucket hat", slot: "hat", price: 120, color: "#6b6b3a", style: "bucket", blurb: "Keeps the drizzle off." },
  { id: "hat_bucket_cream", name: "Cream bucket hat", slot: "hat", price: 150, color: "#e9dfc8", style: "bucket", blurb: "Summer-session energy." },
  { id: "hat_muffs_red", name: "Red earmuffs", slot: "hat", price: 90, color: "#b31b1b", color2: "#f4f1ea", style: "earmuffs", blurb: "Fluffy. Wind-rated for the Arts Quad." },
  { id: "hat_muffs_snow", name: "Snow earmuffs", slot: "hat", price: 90, color: "#f4f1ea", color2: "#3a3a3a", style: "earmuffs", blurb: "White, with a charcoal band." },
  { id: "hat_pom_winter", name: "Winter pom beanie", slot: "hat", price: 140, color: "#1f2a44", color2: "#f4f1ea", style: "pom", blurb: "Navy with a cream stripe and pom." },
  { id: "hat_pom_ember", name: "Ember pom beanie", slot: "hat", price: 450, color: "#8d2a25", color2: "#e8c35a", style: "pom", supply: 50, blurb: "Numbered run of 50." },
  // scarves
  { id: "scarf_red", name: "Red knit scarf", slot: "scarf", price: 50, color: "#b31b1b", style: "plain", blurb: "A classic." },
  { id: "scarf_navy", name: "Navy knit scarf", slot: "scarf", price: 50, color: "#1f2a44", style: "plain", blurb: "Goes with everything." },
  { id: "scarf_stripe", name: "Stripe scarf", slot: "scarf", price: 110, color: "#2f5d3a", color2: "#e9dfc8", style: "stripe", blurb: "Green and cream, two tails." },
  { id: "scarf_long_gold", name: "Extra-long gold scarf", slot: "scarf", price: 300, color: "#c9a227", color2: "#8d2a25", style: "long", supply: 120, blurb: "Numbered run of 120. Trips hazard." },
  // backpacks
  { id: "pack_forest", name: "Forest daypack", slot: "pack", price: 70, color: "#2f5d3a", style: "plain", blurb: "Fits a laptop and two bagels." },
  { id: "pack_sky", name: "Sky daypack", slot: "pack", price: 70, color: "#5b8fb9", style: "plain", blurb: "Light blue, easy to spot on the bus." },
  { id: "pack_canvas", name: "Canvas daypack", slot: "pack", price: 100, color: "#b49a6c", style: "plain", blurb: "Waxed-look canvas." },
  { id: "pack_rolltop", name: "Roll-top pack", slot: "pack", price: 180, color: "#30343c", color2: "#c9772b", style: "rolltop", blurb: "Waterproof-ish. Orange roll." },
  // charms
  { id: "charm_goose", name: "Goose plush charm", slot: "charm", price: 240, color: "#8a7a66", style: "goose", blurb: "A small, judgemental goose for your backpack." },
  { id: "charm_goose_gold", name: "Golden goose charm", slot: "charm", price: 600, color: "#d4af37", style: "goose_gold", supply: 25, retired: true, blurb: "Numbered run of 25. Still judgemental." },
  // glasses
  { id: "glasses_round", name: "Round frames", slot: "glasses", price: 60, color: "#2a2420", style: "round", blurb: "Library-approved." },
  { id: "glasses_shades", name: "Slope shades", slot: "glasses", price: 90, color: "#141414", color2: "#2a3d55", style: "shades", blurb: "For the three sunny days a year." },
];

export const COSMETIC_BY_ID: ReadonlyMap<string, Cosmetic> = new Map(COSMETICS.map((c) => [c.id, c]));
export const cosmetic = (id: string | undefined | null) => (id ? COSMETIC_BY_ID.get(id) : undefined);
export const isNumbered = (c: Cosmetic) => typeof c.supply === "number";
/** Listed in the shop / creator / market for a player owning `own` copies (retired items only to their owners). */
export const listed = (c: Cosmetic, own: number) => !c.retired || own > 0;
