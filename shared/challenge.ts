/**
 * Challenges (docs/REFERENCE_SSIM.md §e): one-to-one games between two nearby signed-in players in free roam.
 * Shared by the server hub (server/src/challenge.ts) and the client (client/src/challenge/*). Every number here is
 * our own; the server is the only thing that decides tags, arrivals, rounds, winners and payouts.
 *
 * Client → server messages: ch_ask, ch_reply, ch_cancel, ch_status, ch_blocks, ch_pick, ch_quit.
 * Server → client: one channel, "ch", carrying a ChMsg ({k: ...}).
 */

export type ChGame = "tag" | "race" | "rps";
export type RpsMove = "rock" | "paper" | "scissors";

export const CH = {
  /** Targeting (client) and the server's range check at ask time (a little slack for lag). */
  range: 10, askRange: 13, coneDeg: 25,
  /** An invite rings this long on the target's screen. */
  inviteMs: 15_000,
  /** After a "Not now" / timeout, the same sender can't ask the same target again for this long. */
  declineCooldownMs: 30_000,
  /** Any sender → same target, at most once per this (spam guard, also after a cancel). */
  askGapMs: 5_000,
  /** "Don't ask me for 10 min". */
  snoozeMs: 10 * 60_000,
  countdownMs: 3_000,
  tick: 10, // server simulation Hz
  stateHz: 5, // ch state broadcasts
  tag: { durationMs: 120_000, touch: 1.1, tolerance: 0.3, dy: 1.6, noTagBackMs: 3_000, ringR: 45, outsideMs: 8_000 },
  race: { minDist: 150, maxDist: 450, arriveR: 5, limitMs: 240_000, minPaidMs: 15_000 },
  rps: { rounds: 3, roundMs: 8_000, revealMs: 2_000, maxRounds: 7 },
  /** "CHALLENGE_FAST=1" on the server (QA only): short games so a bot can play them to the end. */
  fast: { tagMs: 20_000, raceLimitMs: 90_000, declineCooldownMs: 8_000, minPaidMs: 8_000 },
  /** Bux per finished game (winner / everyone else). Paid only between two distinct signed-in players, and only for a
   *  game played to its end (a forfeit or disconnect pays nobody). Caps: CH_CAPS, re-checked by challenge_award (0013). */
  pay: { tag: [15, 5], race: [15, 5], rps: [5, 0] } as Record<ChGame, [number, number]>,
  /** A tap / click on a name tag selects that player (touch). */
  tapPx: 46,
} as const;

/** Daily payout caps (America/New_York day). Mirrored in supabase/migrations/0013_challenges.sql. */
export const CH_CAPS = { perUserDay: 10, perPairDay: 3 } as const;

export const CH_GAMES: Record<ChGame, { title: string; verb: string; rules: string; icon: string }> = {
  tag: { title: "Tag", verb: "a game of tag", rules: "2 minutes · whoever is \"it\" the least wins · no tag-backs", icon: "◎" },
  race: { title: "Race to the Pin", verb: "a race", rules: "First to the pin wins · 4 minute limit", icon: "⚑" },
  rps: { title: "Rock Paper Scissors", verb: "rock paper scissors", rules: "Best of three · no running needed", icon: "✊" },
};

/** Race destinations: outdoor spots right by the plaque at each landmark (client/public/campus/collectibles.json). */
export const CH_PINS: { name: string; x: number; z: number }[] = [
  { name: "McGraw Tower", x: -77, z: -67 },
  { name: "Sage Chapel", x: -22, z: -8 },
  { name: "Willard Straight Hall", x: -159, z: 41 },
  { name: "Goldwin Smith Hall", x: 25, z: -225 },
  { name: "McGraw Hall", x: -91, z: -275 },
  { name: "White Hall", x: -121, z: -347 },
  { name: "Morrill Hall", x: -117, z: -185 },
  { name: "Sibley Hall", x: 46, z: -425 },
  { name: "Lincoln Hall", x: 53, z: -333 },
  { name: "Barnes Hall", x: -11, z: 52 },
  { name: "Sage Hall", x: 24, z: 128 },
  { name: "Barton Hall", x: 202, z: 135 },
  { name: "Olin Library", x: -63, z: -101 },
  { name: "Uris Hall", x: 179, z: -36 },
  { name: "Statler Hotel", x: 172, z: 47 },
  { name: "Duffield Hall", x: 128, z: 219 },
  { name: "Johnson Museum", x: -162, z: -412 },
  { name: "Bailey Hall", x: 309, z: -218 },
  { name: "Baker Laboratory", x: 155, z: -380 },
  { name: "Rockefeller Hall", x: 177, z: -279 },
  { name: "Myron Taylor Hall", x: -121, z: 331 },
  { name: "War Memorial", x: -329, z: -64 },
];

export type BusyReason = "" | "scene" | "activity" | "inside";

/** "mode": the two players are in different modes (open world vs Story) — mode.ts. ("guest" is what servers before the
 *  two modes sent; clients still read it.) */
export type RefuseReason =
  | "offline" | "self" | "far" | "mode" | "guest" | "busy" | "ingame" | "pending" | "cooldown" | "snoozed" | "blocked" | "bad" | "you_busy";

export interface ChAsk { to: string; game: ChGame; wheels?: boolean }
export interface ChReply { id: number; yes: boolean; snooze?: boolean; block?: boolean }
export interface ChStatus { busy: BusyReason }

export interface ChPlayer { id: string; name: string }
export interface ChRow { id: string; name: string; place: number; score: number; label: string }
/** "free": an open-world game (anonymous players are never paid). "guest" = the same, from servers before the two modes. */
export type PayStatus = "paid" | "capped" | "free" | "guest" | "none" | "short" | "off" | "pending";

export type ChMsg =
  | { k: "sent"; id: number; to: string; toName: string; game: ChGame; expires: number }
  | { k: "invite"; id: number; from: string; fromName: string; fromKey: string; game: ChGame; wheels: boolean; expires: number }
  | { k: "refused"; to: string; reason: RefuseReason; waitMs?: number; busy?: BusyReason }
  | { k: "declined"; id: number; by: string; name: string; why: "no" | "timeout" | "busy" | "gone" }
  | { k: "closed"; id: number; why: "cancelled" | "timeout" | "answered" }
  | { k: "start"; gid: number; game: ChGame; players: ChPlayer[]; now: number; goAt: number; endsAt: number;
      it?: string; ring?: { x: number; z: number; r: number }; pin?: { name: string; x: number; z: number }; wheels: boolean }
  | { k: "state"; gid: number; now: number; it?: string; itMs?: Record<string, number>; immune?: string; immuneUntil?: number;
      outside?: Record<string, number>; dist?: Record<string, number>; round?: number; wins?: Record<string, number>; roundEnds?: number }
  | { k: "event"; gid: number; kind: "tag"; by: string; target: string; at: number }
  | { k: "event"; gid: number; kind: "round"; round: number; picks: Record<string, RpsMove | "">; winner: string | null; wins: Record<string, number> }
  | { k: "event"; gid: number; kind: "finish"; id: string; ms: number }
  | { k: "end"; gid: number; game: ChGame; reason: "time" | "finish" | "forfeit" | "left" | "travel" | "outside" | "limit" | "rounds";
      rows: ChRow[]; winner: string | null; by?: string; pay: { bux: number; status: PayStatus; balance?: number } }
  /** The wallet's answer for a payout that was "pending" in its end message. */
  | { k: "pay"; gid: number; bux: number; status: PayStatus; balance?: number };

/** Stable, non-reversible key for a signed-in player (block lists); never the raw user id. */
export function blockKeyOf(hex: string) { return hex.slice(0, 16); }

export function rpsBeats(a: RpsMove, b: RpsMove) {
  return (a === "rock" && b === "scissors") || (a === "paper" && b === "rock") || (a === "scissors" && b === "paper");
}

/** America/New_York calendar day, "YYYY-MM-DD" (payout caps). */
export function nyDay(t = Date.now()) {
  return new Date(t).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}
