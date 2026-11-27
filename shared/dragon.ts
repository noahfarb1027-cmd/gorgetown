/**
 * Dragon Day (docs/SPECS.md §12) — shared shapes for a built dragon segment. A design is a pattern id plus three
 * colours (body panels, pattern panels, ridge/accent). Players make one in the Rand/Milstein build mini-game
 * (client/src/activities/games/dragon_build.ts); the parade (client/src/events/dragon.ts) wears them.
 * When a game server is connected, designs are relayed to everyone in the room (server/src/dragon.ts).
 */
export const DRAGON_PATTERNS = ["scales", "stripes", "spikes", "fins"] as const;
export type DragonPattern = (typeof DRAGON_PATTERNS)[number];

export const DRAGON_PATTERN_LABEL: Record<DragonPattern, string> = {
  scales: "Scales", stripes: "Bands", spikes: "Spikes", fins: "Fins",
};

/** Palette offered in the build workshop (paper, paint and plywood colours; no team or brand colours implied). */
export const DRAGON_COLOURS = [
  "#1d1d1f", "#b8322a", "#e07a2e", "#e8c547", "#3f8f5a", "#2f6db3", "#6b4fa0", "#efe7d6", "#8a5a36", "#c94f86",
] as const;

export interface DragonSeg {
  /** Pattern id (one of DRAGON_PATTERNS). */
  p: DragonPattern;
  /** [body, pattern, accent] as "#rrggbb". */
  c: [string, string, string];
}

export const DRAGON_SEG_KEY = "gt_dragon_seg";
/** Max distinct community segments the server keeps / a dragon wears. */
export const DRAGON_MAX_SHARED = 24;

const HEX = /^#[0-9a-f]{6}$/i;

/** Validate untrusted input (localStorage, network) into a DragonSeg, or null. */
export function parseDragonSeg(v: unknown): DragonSeg | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { p?: unknown; c?: unknown };
  if (typeof o.p !== "string" || !(DRAGON_PATTERNS as readonly string[]).includes(o.p)) return null;
  if (!Array.isArray(o.c) || o.c.length !== 3 || !o.c.every((x) => typeof x === "string" && HEX.test(x))) return null;
  return { p: o.p as DragonPattern, c: [o.c[0].toLowerCase(), o.c[1].toLowerCase(), o.c[2].toLowerCase()] };
}

/** Server → client: the current shared segment list (newest last). */
export type DragonMsg = { k: "segs"; segs: DragonSeg[] };
