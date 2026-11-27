// Dorm rooms (docs/SPECS.md §10): room templates, layout format + validation, and the invite / visit wire format
// shared by the client (client/src/dorm/*, client/src/interiors/rooms/dorm.ts) and the server (server/src/dorm.ts).
// A room is a room-local box: x ∈ [−w/2, w/2], z ∈ [−d, 0], floor y = 0, door in the z = 0 wall (player enters facing −z).
import { DECOR_BY_ID } from "./decor.js";

export const DORM = {
  maxVisitors: 6,
  inviteTtlMs: 120_000,
  maxItems: 48,
  /** JSON size cap of a layout (bytes) — mirrored by the check constraint in supabase/migrations/0007_dorm.sql. */
  maxLayoutBytes: 8192,
  grid: 0.25,
  /** Colyseus room type. Room id = "dorm_" + owner id (signed in) or "dorm_g_" + campus session id (guests). */
  roomName: "dorm",
  invitesPerMinute: 12,
} as const;

export type TemplateId = "gothic" | "midcentury" | "modern" | "westhouse";
export interface DormTemplate {
  id: TemplateId; name: string; style: string;
  /** Interior width (x), depth (z), ceiling height, metres. */
  w: number; d: number; h: number;
  beds: 1 | 2;
  /** Door centre on the z = 0 wall. */
  door: number;
  blurb: string;
}
export const TEMPLATES: Record<TemplateId, DormTemplate> = {
  gothic: { id: "gothic", name: "Gothic single", style: "Collegiate Gothic", w: 3.2, d: 3.6, h: 3.1, beds: 1, door: 0.9, blurb: "Plaster walls, oak floor, a tall leaded window under a high ceiling." },
  midcentury: { id: "midcentury", name: "Mid-century double", style: "Mid-century modern", w: 4.0, d: 4.6, h: 2.6, beds: 2, door: 1.2, blurb: "Painted block walls, tile floor, a wide window, two of everything." },
  modern: { id: "modern", name: "North Campus double", style: "Contemporary", w: 3.8, d: 4.8, h: 2.75, beds: 2, door: 1.1, blurb: "Light wood floor, big low window, lofted beds over the desks." },
  westhouse: { id: "westhouse", name: "West Campus house single", style: "Residential house", w: 3.3, d: 3.6, h: 2.7, beds: 1, door: 0.95, blurb: "Carpet, a corner window and a built-in shelf." },
};
export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[];

/** One placed decor item. Floor/rug: (x, z) centre, y = surface height, r = quarter turns. Wall: s = wall side, (x|z) along it, y = centre height. */
export interface PlacedDecor { d: string; x: number; y: number; z: number; r: number; s?: "n" | "e" | "w" }
export interface DormLayout { v: 1; t: TemplateId; items: PlacedDecor[] }

const num = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const r2 = (v: number) => Math.round(v * 1000) / 1000;

/**
 * Validate a layout from the network or storage: known template, ≤ maxItems known decor ids, coordinates inside the
 * template box, ≤ maxLayoutBytes. Returns a clean copy, or null. Does not check overlaps (the owner's client does).
 */
export function sanitizeLayout(raw: unknown): DormLayout | null {
  if (!raw || typeof raw !== "object") return null;
  const L = raw as { v?: unknown; t?: unknown; items?: unknown };
  if (L.v !== 1 || typeof L.t !== "string" || !(L.t in TEMPLATES) || !Array.isArray(L.items) || L.items.length > DORM.maxItems) return null;
  const T = TEMPLATES[L.t as TemplateId], items: PlacedDecor[] = [];
  for (const it of L.items as unknown[]) {
    if (!it || typeof it !== "object") return null;
    const p = it as Record<string, unknown>;
    if (typeof p.d !== "string" || !DECOR_BY_ID.has(p.d)) return null;
    if (!num(p.x, -T.w / 2 - 0.01, T.w / 2 + 0.01) || !num(p.z, -T.d - 0.01, 0.01) || !num(p.y, 0, T.h) || !num(p.r, 0, 3) || !Number.isInteger(p.r)) return null;
    const def = DECOR_BY_ID.get(p.d)!;
    if (def.kind === "wall") { if (p.s !== "n" && p.s !== "e" && p.s !== "w") return null; }
    else if (p.s !== undefined) return null;
    const q: PlacedDecor = { d: p.d, x: r2(p.x as number), y: r2(p.y as number), z: r2(p.z as number), r: p.r as number };
    if (def.kind === "wall") q.s = p.s as "n" | "e" | "w";
    items.push(q);
  }
  const out: DormLayout = { v: 1, t: L.t as TemplateId, items };
  return JSON.stringify(out).length <= DORM.maxLayoutBytes ? out : null;
}
export const emptyLayout = (t: TemplateId): DormLayout => ({ v: 1, t, items: [] });
/** Units of each decor id a layout uses. */
export function layoutCounts(L: DormLayout): Record<string, number> {
  const c: Record<string, number> = {}; for (const it of L.items) c[it.d] = (c[it.d] ?? 0) + 1; return c;
}
export const dormRoomId = (ownerKey: string) => "dorm_" + ownerKey.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60);

// ───────────────────────── wire format ─────────────────────────
/** Server → client on the campus room's "dorm" channel. */
export type DormCampusMsg =
  /** Reply to dorm_open: the secret that lets this session create/own its dorm room. */
  | { k: "ticket"; owner: string; roomId: string; ticket: string }
  /** Somebody invited you. token is single-use and only ever sent to you. */
  | { k: "invite"; from: string; roomId: string; token: string; exp: number; hall: string }
  | { k: "invited"; to: string; name: string; exp: number }
  | { k: "error"; reason: "no_ticket" | "offline" | "self" | "rate" | "full" | "bad" };
/** Client → server (campus room). */
export interface DormInviteMsg { to: string; /** debug servers only (QA): shorter expiry */ ttlMs?: number }

/** Server → client on the dorm room's "dorm" channel. */
export type DormRoomMsg =
  | { k: "welcome"; role: "owner" | "visitor"; ownerName: string; hall: string; layout: DormLayout }
  | { k: "layout"; layout: DormLayout }
  | { k: "denied"; what: "layout" | "bad" }
  | { k: "closed" };
/** Join options for the dorm room. Owner: ticket + layout + hall. Visitor: invite token + their campus session id. */
export interface DormJoinOpts { token?: string; guestName?: string; look?: unknown; ticket?: string; layout?: unknown; hall?: string; invite?: string; sid?: string }
