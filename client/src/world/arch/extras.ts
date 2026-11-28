/**
 * Vocabulary the style schema (types.ts) can't express yet, recovered from the researchers' free-text `notes` and from
 * loose extra keys a spec may carry. Everything here is optional and conservative: a phrase must clearly name the thing.
 *
 *   stacks     rooftop exhaust / fume stacks (lab buildings) — also `chimneys` on a flat-roofed modern building
 *   barrel     barrel-vault / Quonset / hoop roof over the main block (Barton, Lynah, hoop houses, Kennedy)
 *   round      which `tower` features are round / octagonal (turrets, drums, stair turrets)
 *   banding    polychrome bands in the accent colour at sill and arch-spring lines (Sage Hall, Sage Chapel)
 *
 * Loose keys honoured when present on the spec: features {type:"stacks"|"barrel_roof"|"banding"|"turret"|"monitors" (rows)},
 * tower.shape = "round" | "octagonal".
 */
import type { BuildingStyle } from "../types";

export interface Extras {
  /** Optional placement from a loose entry: `rows`, `span` (m), `at` (campus [x, z] centre of the row), `dir` ("x" | "z":
   * the row's direction; default the building's long axis). */
  stacks: { count: number; color: string; r: number; h: number; rows?: number; span?: number; at?: [number, number]; dir?: "x" | "z" } | null;
  /** monitors = rows of raised glazed skylight monitors along the crown (0 = none). */
  barrel: { glazedEnds: boolean; monitors: number } | null;
  /** Tower feature index → shape. */
  round: Map<number, "round" | "octagonal">;
  banding: { color: string } | null;
}

const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, a: 1, pair: 2 };
const num = (s: string | undefined): number | null => {
  if (!s) return null;
  const k = s.toLowerCase().replace(/^~/, "");
  return Number.isFinite(+k) ? +k : NUM[k] ?? null;
};

const cache = new WeakMap<BuildingStyle, Extras>();

export function extrasOf(style: BuildingStyle): Extras {
  let x = cache.get(style);
  if (x) return x;
  const notes = (style.notes ?? "").replace(/\s+/g, " ");
  const feats = (style.features ?? []) as { type: string; [k: string]: unknown }[];
  x = { stacks: null, barrel: null, round: new Map(), banding: null };

  // ── stacks ──
  const loose = feats.find((f) => f.type === "stacks");
  const m = notes.match(/(?:(\d+|~\d+|two|three|four|five|six|seven|eight|nine|ten|twelve|a pair of|a row of|row of|cluster(?:s)? of|set of)\s+)?(?:(?:big|fat|tall|large|small|slim|white|silver|pale|grey|gray|ribbed|stainless|metal|round)\s+)*(?:cylindrical\s+)?(?:lab\s+)?(?:exhaust|fume[- ]exhaust|fume)\s+(?:stacks|towers|pipes|flues)/i);
  const flatRoof = /membrane|gravel|concrete/.test(style.roof.material);
  const modern = /contemporary|midcentury|brutalist|industrial|utility/.test(style.archetype);
  const chim = feats.find((f) => f.type === "chimneys") as { count?: number } | undefined;
  if (loose || m || (chim && flatRoof && modern)) {
    const word = m?.[1]?.replace(/^(a pair of)$/i, "two").replace(/^(a row of|row of|cluster(?:s)? of|set of)$/i, "");
    const cnt = (loose?.count as number | undefined) ?? num(word) ?? chim?.count ?? (/row of|cluster/i.test(m?.[0] ?? "") ? 8 : 4);
    const ctx = m?.[0] ?? "";
    const color = (loose?.color as string | undefined) ?? (/silver|stainless|metal/i.test(ctx) ? "#c3c7ca" : /white/i.test(ctx) ? "#e4e4e0" : /grey|gray|pale/i.test(ctx) ? "#bfc1c0" : "#c9cbcb");
    const big = /big|fat|large|tall|towers/i.test(ctx);
    x.stacks = { count: Math.max(1, Math.min(16, cnt)), color, r: (loose?.r as number | undefined) ?? (big ? 0.85 : 0.45), h: (loose?.h as number | undefined) ?? (big ? 4.2 : 2.8),
      rows: loose?.rows as number | undefined, span: loose?.span as number | undefined, at: loose?.at as [number, number] | undefined, dir: loose?.dir as "x" | "z" | undefined };
  }

  // ── barrel vault ── (the sentence must be about the roof, not a canopy or one end / wing of the building)
  const bm = notes.match(/[^.]*(?:barrel|quonset|hoop[- ]?houses?|half-cylinder)[^.]*/i)?.[0] ?? "";
  if (feats.some((f) => f.type === "barrel_roof") || (bm && /roof|hoop|quonset/i.test(bm) && !/canop|one end|at one end|wing|porch/i.test(bm)))
    x.barrel = { glazedEnds: /glazed (?:arched )?gable|glass(?:ed)? (?:end|gable)|glazed end|translucent/i.test(notes), monitors: 0 };
  if (x.barrel) {
    const mon = feats.find((f) => f.type === "monitors");
    x.barrel.monitors = mon ? Math.max(1, Math.min(4, (mon.rows as number) ?? 2)) : /(?:ridge|roof) (?:skylights?|monitors?)|skylights?\/monitors|monitor roof/i.test(notes) ? 2 : 0;
  }

  // ── round / octagonal towers ──
  const towers: number[] = [];
  feats.forEach((f, i) => { if (f.type === "tower" || f.type === "turret") towers.push(i); });
  const roundWord = /round tower|circular tower|cylindrical (?:stair )?(?:tower|turret)s?|\bturrets?\b|\bdrum\b/i.test(notes);
  const octWord = /octagonal (?:tower|turret|lantern|drum)/i.test(notes);
  const named = notes.match(/round tower in (?:the )?features,? ['"‘’]?([NSEW])\b/i)?.[1];
  for (const i of towers) {
    const f = feats[i];
    if (named && f.where === named) { x.round.set(i, "round"); continue; }
    const shape = f.shape as string | undefined;
    if (shape === "round" || shape === "octagonal") { x.round.set(i, shape); continue; }
    if (f.type === "turret") { x.round.set(i, "round"); continue; }
    const w = (f.w as number) ?? 99;
    // turrets / drums are the slim ones; a big square campanile stays square
    if ((roundWord || octWord) && (w <= 4.5 || (w <= 12 && /drum|round tower|circular tower/i.test(notes) && towers.length === 1 && !/square/i.test(notes.match(/[^.]*tower[^.]*/i)?.[0] ?? "")))) x.round.set(i, octWord ? "octagonal" : "round");
  }

  // ── banded / polychrome masonry ──
  const bandLoose = feats.find((f) => f.type === "banding");
  if (bandLoose) x.banding = { color: (bandLoose.color as string) ?? style.wall.accent ?? style.trim?.color ?? "#d8c8a0" };
  else if (style.wall.accent && /brick|sandstone|llenroc|bluestone/.test(style.wall.material)
    && /polychrom|(?:cream|black|buff|white|dark|light|stone|yellow|blue)(?:[- ]and[- ](?:cream|black|buff|white|dark|light|stone|yellow|blue))? (?:brick )?bands|banded brick|bands of (?:cream|black|buff|white|dark|light|stone|yellow)|striped/i.test(notes)
    && !/banded \(rusticated\)|is banded \(rusticated\)|rusticated\) ground/i.test(notes)) x.banding = { color: style.wall.accent };

  cache.set(style, x);
  return x;
}
