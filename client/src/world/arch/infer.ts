/** Archetype defaults + style inference for buildings without an authored spec. */
import type { Archetype, BuildingRecord, BuildingStyle, Feature, RoofMaterial, WindowSpec } from "../types";
import { hashStr, hash01, hslOf, ringArea, shiftHex } from "./util";

type Def = Omit<BuildingStyle, "archetype">;
const W = (type: WindowSpec["type"], w: number, h: number, spacing: number, o: Partial<WindowSpec> = {}): WindowSpec => ({ type, w, h, spacing, ...o });

export const ARCHETYPES: Record<Archetype, Def> = {
  collegiate_gothic: {
    wall: { material: "llenroc", color: "#8a8478", coursing: "random_ashlar" }, trim: { material: "limestone", color: "#d2c8ae" },
    roof: { material: "slate", edge: "eave" }, floorHeight: 3.5, plinth: { height: 0.6 },
    windows: W("mullioned_group", 0.55, 1.6, 4.4, { group: 3, sill: 0.9, frame: "#3a3d3e", glass: "leaded", surround: "stone" }),
    entrance: { type: "gothic_arch", color: "#5a3d24" },
  },
  victorian_gothic: {
    wall: { material: "brick_red", color: "#8e3f30", accent: "#d4c8ac", coursing: "running_bond" }, trim: { material: "limestone", color: "#d1c6ad" },
    roof: { material: "slate", edge: "bracketed_cornice" }, floorHeight: 4.2, plinth: { height: 0.8, color: "#8f8a80" },
    windows: W("pointed_arch", 1.0, 2.5, 3.4, { sill: 0.9, frame: "#3b2c25", glass: "dark", surround: "brick_arch" }),
    entrance: { type: "gothic_arch", color: "#4a2c1e" }, features: [{ type: "belt_courses", every: 1 }],
  },
  second_empire: {
    wall: { material: "bluestone_ashlar", color: "#8d8f8d", coursing: "coursed" }, trim: { material: "limestone", color: "#c9c2ae" },
    roof: { material: "slate", edge: "bracketed_cornice" }, floorHeight: 4.2, plinth: { height: 0.9 },
    windows: W("segmental_arch", 1.1, 2.5, 3.2, { sill: 0.9, frame: "#e8e4d8", glass: "dark", surround: "stone" }),
    entrance: { type: "round_arch", color: "#3c3a35" }, features: [{ type: "quoins" }, { type: "dormers", kind: "gabled" }],
  },
  romanesque: {
    wall: { material: "bluestone_ashlar", color: "#958f80", coursing: "coursed" }, trim: { material: "limestone", color: "#cdc3a8" },
    roof: { material: "slate", edge: "cornice" }, floorHeight: 4.4, plinth: { height: 0.9 },
    windows: W("round_arch", 1.1, 2.6, 3.6, { sill: 1.0, frame: "#3d3a36", glass: "dark", surround: "stone" }),
    entrance: { type: "round_arch", color: "#4a3223" },
  },
  neoclassical: {
    wall: { material: "limestone", color: "#cfc6ae", coursing: "coursed" }, trim: { material: "limestone", color: "#ddd5bf" },
    roof: { material: "slate", edge: "cornice" }, floorHeight: 4.6, plinth: { height: 1.0 },
    windows: W("rect_sash", 1.3, 2.6, 3.8, { sill: 0.9, frame: "#e9e6da", glass: "dark", surround: "stone" }),
    entrance: { type: "double_door", color: "#4b3526" }, features: [{ type: "belt_courses", every: 1 }],
  },
  georgian: {
    wall: { material: "brick_red", color: "#94503d", coursing: "running_bond" }, trim: { material: "wood", color: "#ece8dc" },
    roof: { material: "slate", edge: "cornice" }, floorHeight: 3.5, plinth: { height: 0.5, color: "#bdb5a2" },
    windows: W("rect_sash", 1.1, 1.9, 3.2, { sill: 0.85, frame: "#f0ede4", glass: "dark", surround: "lintel_sill" }),
    entrance: { type: "portico", color: "#f0ede4" }, features: [{ type: "chimneys", count: 2 }],
  },
  tudor: {
    wall: { material: "brick_red", color: "#8a4a3a", coursing: "running_bond" }, trim: { material: "limestone", color: "#cfc4a8" },
    roof: { material: "slate", edge: "eave" }, floorHeight: 3.3, plinth: { height: 0.5 },
    windows: W("mullioned_group", 0.5, 1.5, 3.8, { group: 3, sill: 0.9, frame: "#35312d", glass: "leaded", surround: "stone" }),
    entrance: { type: "gothic_arch", color: "#4c3020" }, features: [{ type: "chimneys", count: 3 }],
  },
  art_deco: {
    wall: { material: "limestone", color: "#d2ccba", coursing: "coursed" }, trim: { material: "limestone", color: "#ddd8c8" },
    roof: { material: "membrane_light", edge: "parapet" }, floorHeight: 4.2, plinth: { height: 0.9 },
    windows: W("rect_casement", 1.6, 2.6, 4.2, { sill: 0.9, frame: "#5f6b66", glass: "dark", surround: "flat_band" }),
    entrance: { type: "double_door", color: "#6a5a40" }, features: [{ type: "pilasters" }],
  },
  midcentury: {
    wall: { material: "brick_buff", color: "#c2a983", coursing: "running_bond" }, trim: { material: "concrete", color: "#cfcabd" },
    roof: { material: "membrane_dark", edge: "parapet" }, floorHeight: 3.8,
    windows: W("ribbon", 2.6, 1.8, 3.2, { sill: 0.95, frame: "#70757a", glass: "dark", surround: "none" }),
    entrance: { type: "modern_canopy", color: "#5a5f66" },
  },
  brutalist: {
    wall: { material: "concrete", color: "#b3aea3" }, trim: { material: "concrete", color: "#bdb8ad" },
    roof: { material: "membrane_dark", edge: "parapet" }, floorHeight: 4.0,
    windows: W("punched_modern", 1.4, 2.0, 3.6, { sill: 0.9, frame: "#2c2e30", glass: "dark", surround: "none" }),
    entrance: { type: "recessed_glass", color: "#2c2e30" },
  },
  contemporary_glass: {
    wall: { material: "glass_curtain", color: "#7f97a6" }, trim: { material: "metal", color: "#c3c7ca" },
    roof: { material: "membrane_light", edge: "parapet" }, floorHeight: 4.2,
    windows: W("curtain_wall", 1.5, 3.6, 1.5, { frame: "#b9bec2", glass: "reflective_blue", surround: "none" }),
    entrance: { type: "recessed_glass", color: "#8a8f94" },
  },
  contemporary_panel: {
    wall: { material: "metal_panel", color: "#b4b6b4", coursing: "panel" }, trim: { material: "metal", color: "#8d9194" },
    roof: { material: "membrane_light", edge: "parapet" }, floorHeight: 4.0,
    windows: W("punched_modern", 1.5, 2.2, 3.4, { sill: 0.8, frame: "#33373a", glass: "dark", surround: "none" }),
    entrance: { type: "modern_canopy", color: "#44484c" },
  },
  industrial: {
    wall: { material: "brick_buff", color: "#b49a74", coursing: "running_bond" }, trim: { material: "concrete", color: "#c8c2b2" },
    roof: { material: "membrane_dark", edge: "parapet" }, floorHeight: 4.8,
    windows: W("industrial_grid", 2.6, 3.0, 4.2, { sill: 1.1, frame: "#3f4a4a", glass: "dark", surround: "lintel_sill" }),
    entrance: { type: "double_door", color: "#48504f" },
  },
  house_wood: {
    wall: { material: "clapboard", color: "#d9d5c6" }, trim: { material: "wood", color: "#f1efe6" },
    roof: { material: "asphalt_shingle", edge: "eave" }, floorHeight: 2.9, plinth: { height: 0.5, color: "#8d8a84" },
    windows: W("rect_sash", 0.9, 1.55, 2.8, { sill: 0.8, frame: "#f3f1e9", glass: "dark", surround: "flat_band" }),
    entrance: { type: "porch", color: "#5c3a2a", steps: 3 }, features: [{ type: "chimneys", count: 1 }],
  },
  house_masonry: {
    wall: { material: "brick_red", color: "#8f4f3e", coursing: "running_bond" }, trim: { material: "wood", color: "#ebe7da" },
    roof: { material: "slate", edge: "eave" }, floorHeight: 3.1, plinth: { height: 0.5, color: "#9a958a" },
    windows: W("rect_sash", 1.0, 1.7, 3.0, { sill: 0.85, frame: "#efece2", glass: "dark", surround: "lintel_sill" }),
    entrance: { type: "portico", color: "#3d2a22", steps: 3 }, features: [{ type: "chimneys", count: 2 }],
  },
  arena: {
    wall: { material: "brick_buff", color: "#b7a17c", coursing: "running_bond" }, trim: { material: "concrete", color: "#cbc5b6" },
    roof: { material: "metal_standing_seam", edge: "eave" }, floorHeight: 5.5,
    windows: W("industrial_grid", 2.4, 3.2, 6.0, { sill: 1.6, frame: "#4a4f50", glass: "dark", surround: "lintel_sill" }),
    entrance: { type: "double_door", color: "#5b2620" },
  },
  stadium: {
    wall: { material: "concrete", color: "#b9b4a8" }, trim: { material: "concrete", color: "#c6c1b5" },
    roof: { material: "concrete", edge: "parapet" }, floorHeight: 5,
    windows: W("none", 1, 1, 6), entrance: { type: "double_door", color: "#5b2620" },
  },
  greenhouse: {
    wall: { material: "glass_curtain", color: "#a9bdb6" }, trim: { material: "metal", color: "#e4e6e2" },
    roof: { material: "glass", edge: "eave" }, floorHeight: 3.2, plinth: { height: 0.6, color: "#a7a39a" },
    windows: W("curtain_wall", 0.8, 2.4, 0.8, { frame: "#e4e6e2", glass: "clear", surround: "none" }),
    entrance: { type: "double_door", color: "#d8dad6" },
  },
  parking: {
    wall: { material: "concrete", color: "#b8b4aa" }, trim: { material: "concrete", color: "#c4c0b6" },
    roof: { material: "concrete", edge: "parapet" }, floorHeight: 3.1,
    windows: W("ribbon", 6, 1.5, 6, { sill: 1.1, frame: "#77777a", glass: "dark", surround: "none" }),
    entrance: { type: "double_door", color: "#555" as string },
  },
  utility: {
    wall: { material: "brick_brown", color: "#8c6d55", coursing: "running_bond" }, trim: { material: "concrete", color: "#bdb8ac" },
    roof: { material: "membrane_dark", edge: "parapet" }, floorHeight: 4.2,
    windows: W("rect_casement", 1.2, 1.4, 5.5, { sill: 1.5, frame: "#55595b", glass: "dark", surround: "lintel_sill" }),
    entrance: { type: "double_door", color: "#4c5354" },
  },
};
(ARCHETYPES.parking.entrance as { color: string }).color = "#555555";

const HOUSE_COLORS = ["#e4e0d2", "#d7d2bf", "#c9c4ae", "#b8c0b4", "#9fa9a2", "#d8c9a0", "#c7b089", "#a8b3bd", "#8b9aa6", "#b9a48c", "#f0ede3", "#8d7b66", "#7b8a74", "#c6a59a", "#a4563f", "#6f7f8a", "#d4d8d2", "#bfb59e"];
const HOUSE_TRIM = ["#f2f0e8", "#f2f0e8", "#e8e4d6", "#3d423f", "#5a4636"];
const DOOR_COLORS = ["#5c3a2a", "#3c4f45", "#7a2e26", "#2f3d52", "#3a332e", "#e8e4d8"];
const pick = <T>(a: T[], r: number) => a[Math.min(a.length - 1, Math.floor(r * a.length))];

function roofMatOf(rec: BuildingRecord, pitched: boolean): RoofMaterial {
  if (rec.roof?.mat) return rec.roof.mat;
  const c = hslOf(rec.roof?.color ?? "#6b6e73");
  if (pitched) {
    if (c.h > 0.25 && c.h < 0.5 && c.s > 0.12 && c.l > 0.4) return "copper_green";
    if ((c.h < 0.06 || c.h > 0.95) && c.s > 0.3) return "tile_red";
    return c.l > 0.55 ? "metal_standing_seam" : "asphalt_shingle";
  }
  return c.l > 0.6 ? "membrane_light" : c.l > 0.35 ? "gravel" : "membrane_dark";
}

/** Infer a full style from the record alone. Deterministic per building id. */
export function inferStyle(rec: BuildingRecord): BuildingStyle {
  const seed = hashStr(rec.id);
  const r = (k: number) => hash01(seed, k);
  const name = (rec.name ?? "").toLowerCase();
  const area = Math.abs(ringArea(rec.ring));
  const h = Math.max(2.5, rec.eave - rec.base);
  const form = rec.roof?.form ?? "flat";
  const pitched = form === "gable" || form === "hip" || form === "mansard" || form === "shed" || ((form === "complex") && (rec.roof?.pitch ?? 0) > 18);
  const year = rec.year ?? 0;
  const has = (...k: string[]) => k.some((s) => name.includes(s));
  let a: Archetype;
  const feats: Feature[] = [];
  if (has("greenhouse", "conservatory", "glasshouse")) a = "greenhouse";
  else if (has("parking", "garage") && area > 900) a = "parking";
  else if (has("substation", "chilled", "heating plant", "pump", "generator", "utility", "water", "filter", "boiler", "transformer", "storage", "shed", "garage", "barn", "shop", "service", "warehouse", "maintenance")) a = has("barn") ? "house_wood" : has("plant", "shop", "warehouse", "service") ? "industrial" : "utility";
  else if (has("rink", "arena", "field house", "gym", "fieldhouse", "boathouse", "pool", "courts")) a = "arena";
  else if (has("stadium", "crescent", "grandstand", "bleacher")) a = "stadium";
  else if (has("chapel", "church")) a = "victorian_gothic";
  else if (area < 520 && h < 13 && (pitched || rec.kind === "osm" || rec.kind === "outline" || has("house", "cottage", "lodge", "pl ", "ave", "rd ", " st", "residence"))) a = r(1) < (year && year < 1930 ? 0.25 : 0.32) ? "house_masonry" : "house_wood";
  else if (pitched && area < 1500 && h < 15) a = has("lab", "research") ? "georgian" : r(1) < 0.45 ? "house_masonry" : r(1) < 0.75 ? "tudor" : "georgian";
  else if (year && year < 1885) a = pitched ? "second_empire" : "romanesque";
  else if (year && year < 1915) a = pitched ? (r(2) < 0.5 ? "victorian_gothic" : "romanesque") : "neoclassical";
  else if (year && year < 1940) a = pitched ? (has("hall", "house", "dorm") ? "collegiate_gothic" : "georgian") : r(2) < 0.5 ? "neoclassical" : "art_deco";
  else if (year && year < 1975) a = year > 1962 && r(2) < 0.4 ? "brutalist" : "midcentury";
  else if (year && year >= 1975) a = r(2) < 0.35 || has("atrium", "center for", "sciences") ? "contemporary_glass" : "contemporary_panel";
  else if (pitched) a = area > 1200 ? (r(2) < 0.5 ? "collegiate_gothic" : "georgian") : "house_masonry";
  else if (has("lab", "research", "science", "engineering", "center")) a = r(2) < 0.5 ? "midcentury" : "contemporary_panel";
  else if (has("library")) a = "midcentury";
  else if (has("hall")) a = h > 14 ? "midcentury" : r(2) < 0.5 ? "georgian" : "midcentury";
  else a = area > 2500 ? (r(2) < 0.5 ? "midcentury" : "contemporary_panel") : h < 6 ? "utility" : r(2) < 0.4 ? "midcentury" : r(2) < 0.7 ? "contemporary_panel" : "georgian";

  const d = ARCHETYPES[a];
  const st: BuildingStyle = JSON.parse(JSON.stringify({ archetype: a, ...d }));
  st.confidence = "inferred";
  st.roof.material = a === "greenhouse" ? "glass" : roofMatOf(rec, pitched);
  if (!pitched && (st.roof.edge === "eave")) st.roof.edge = "parapet";
  if (pitched && st.roof.edge === "parapet") st.roof.edge = "eave";
  // variety
  const j = (hex: string, k: number, hs = 0.012, ss = 0.05, ls = 0.06) => shiftHex(hex, (r(k) - 0.5) * 2 * hs, (r(k + 1) - 0.5) * 2 * ss, (r(k + 2) - 0.5) * 2 * ls);
  if (a === "house_wood") {
    const q = r(5);
    st.wall.material = has("barn") ? "clapboard" : q < 0.62 ? "clapboard" : q < 0.82 ? "shingle" : "stucco";
    st.wall.color = has("barn") ? j("#7d2f27", 6) : st.wall.material === "shingle" ? j(pick(["#7b6a55", "#8d8271", "#6d7468", "#9a8d78", "#5f5348"], r(7)), 6) : j(pick(HOUSE_COLORS, r(7)), 6);
    st.trim = { material: "wood", color: pick(HOUSE_TRIM, r(8)) };
    st.windows.frame = st.trim.color;
    st.windows.shutters = !has("barn") && r(9) < 0.3 ? pick(["#2f3d36", "#27303c", "#3b2a26", "#1f2224"], r(10)) : null;
    st.entrance = { type: has("barn") ? "double_door" : r(11) < 0.75 ? "porch" : "portico", color: pick(DOOR_COLORS, r(12)), steps: 2 + Math.floor(r(13) * 3) };
    st.windows.spacing = 2.5 + r(14) * 0.9;
    if (has("barn")) { st.windows.spacing = 5; st.features = []; }
    else if (r(15) < 0.35) feats.push({ type: "dormers", kind: "gabled", count: 1 + Math.floor(r(16) * 2) });
  } else if (a === "house_masonry") {
    const q = r(5);
    st.wall.material = q < 0.5 ? "brick_red" : q < 0.68 ? "brick_brown" : q < 0.85 ? "stucco" : q < 0.93 ? "brick_painted" : "llenroc";
    st.wall.color = st.wall.material === "stucco" ? j(pick(["#d9d0b8", "#cfc3a4", "#e2dccb", "#bfb49a"], r(7)), 6)
      : st.wall.material === "brick_painted" ? j(pick(["#e6e2d6", "#cfd2cc", "#b9b2a0"], r(7)), 6)
      : st.wall.material === "llenroc" ? j("#8a8478", 6) : st.wall.material === "brick_brown" ? j("#7a5a48", 6) : j(pick(["#8f4f3e", "#9b5a44", "#7f4336", "#a2614a"], r(7)), 6);
    st.entrance = { type: r(11) < 0.5 ? "portico" : r(11) < 0.8 ? "porch" : "round_arch", color: pick(DOOR_COLORS, r(12)), steps: 2 + Math.floor(r(13) * 3) };
    st.windows.shutters = r(9) < 0.28 ? pick(["#2f3d36", "#27303c", "#1f2224"], r(10)) : null;
    if (r(15) < 0.4) feats.push({ type: "dormers", kind: "gabled", count: 2 });
    if (r(17) < 0.25) st.archetype = "tudor";
  } else {
    st.wall.color = j(st.wall.color, 6, 0.01, 0.04, 0.05);
    if (a === "midcentury" || a === "contemporary_panel" || a === "utility" || a === "industrial") {
      const q = r(5);
      if (a === "midcentury") { st.wall.material = q < 0.45 ? "brick_buff" : q < 0.7 ? "brick_red" : q < 0.85 ? "limestone" : "concrete"; st.windows.type = r(18) < 0.55 ? "ribbon" : "rect_casement"; }
      if (a === "contemporary_panel") { st.wall.material = q < 0.4 ? "metal_panel" : q < 0.7 ? "brick_red" : q < 0.85 ? "terracotta" : "brick_buff"; }
      if (a === "utility") st.wall.material = q < 0.4 ? "brick_brown" : q < 0.7 ? "concrete" : q < 0.85 ? "metal_panel" : "brick_red";
      const base: Record<string, string> = { brick_buff: "#c0a67f", brick_red: "#95513f", limestone: "#cfc8b4", concrete: "#b5b0a5", metal_panel: "#aeb2b3", terracotta: "#b06a4a", brick_brown: "#84644f" };
      st.wall.color = j(base[st.wall.material] ?? st.wall.color, 6);
    }
    if (a === "georgian" && r(19) < 0.4) feats.push({ type: "dormers", kind: "gabled" });
  }
  if (has("chapel", "church") && area > 150) feats.push({ type: "buttresses", spacing: 4 });
  if (feats.length) st.features = [...(st.features ?? []), ...feats];
  // small footprints get smaller bays
  const minSide = Math.sqrt(area);
  if (st.windows.spacing > minSide / 2 && st.windows.type !== "none") st.windows.spacing = Math.max(2.2, minSide / 2.5);
  if (h < 4.2) { st.floors = 1; }
  return st;
}

/** Merge an authored (possibly partial) spec over archetype defaults; infer when absent. */
export function resolveStyle(rec: BuildingRecord, authored?: Partial<BuildingStyle> | null): BuildingStyle {
  const inf = inferStyle(rec);
  if (!authored || !authored.archetype && !authored.wall) return finish(rec, inf);
  const a = authored.archetype ?? inf.archetype;
  const d = ARCHETYPES[a] ?? ARCHETYPES.midcentury;
  const st: BuildingStyle = {
    ...JSON.parse(JSON.stringify(d)), ...authored, archetype: a,
    wall: { ...d.wall, ...(authored.wall ?? {}) },
    roof: { ...d.roof, material: authored.roof?.material ?? rec.roof?.mat ?? d.roof.material, ...(authored.roof ?? {}) },
    windows: { ...d.windows, ...(authored.windows ?? {}) },
    trim: authored.trim ? { ...d.trim, ...authored.trim } : d.trim,
    entrance: authored.entrance ? { ...d.entrance, ...authored.entrance } : d.entrance,
    features: authored.features ?? d.features ?? [],
  };
  return finish(rec, st);
}

function finish(rec: BuildingRecord, st: BuildingStyle): BuildingStyle {
  const h = Math.max(2.4, rec.eave - rec.base);
  const fh = st.floorHeight ?? 3.6;
  if (!st.floors) st.floors = Math.max(1, Math.round(rec.floors && rec.floors < 30 && Math.abs(rec.floors * fh - h) < fh * 1.5 ? rec.floors : h / fh));
  if (!st.floorHeight) st.floorHeight = fh;
  if (!st.roof.color) st.roof.color = roofColor(st.roof.material, rec.roof?.color);
  if (!st.trim) st.trim = { color: "#cfc8b6" };
  if (!st.features) st.features = [];
  return st;
}

const ROOF_DEFAULT: Record<RoofMaterial, string> = {
  slate: "#5d6670", slate_green: "#66756a", copper_green: "#6fa08c", tile_red: "#a2553c", asphalt_shingle: "#55524e", metal_standing_seam: "#8c9194",
  membrane_light: "#c9c9c4", membrane_dark: "#56575a", gravel: "#8d8a82", glass: "#9db4b8", concrete: "#aaa69c",
};
function roofColor(m: RoofMaterial, ortho?: string): string {
  const d = ROOF_DEFAULT[m] ?? "#6b6e73";
  if (!ortho || !/^#[0-9a-fA-F]{6}$/.test(ortho)) return d;
  // trust the aerial colour when it is plausible for the material; pull it toward the material default otherwise
  const a = hslOf(ortho), b = hslOf(d);
  if (Math.abs(a.l - b.l) < 0.22) return ortho;
  return d;
}
