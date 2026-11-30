/**
 * Guest mode: for visitors without a cornell.edu email. A guest explores the whole campus solo — walking, every
 * building and interior, the map and fast travel, place cards, photo mode and the single-player minigames — but never
 * interacts with other characters: no game-server connection (no other players, chat, emotes, trades, friends,
 * snowball fights or Trivia Night), no Story Mode or story cast, no NPCs that talk to or text you.
 * Progress stays in this browser (localStorage); nothing is written to Supabase.
 *
 * The choice is remembered (GUEST_KEY) so a reload goes straight back in as a guest; signing in (Phone → Settings,
 * or the sign-in card) clears it. The flag holds no personal information.
 */
const GUEST_KEY = "gt_guest_v1";

let on: boolean | null = null;

/** This session is a guest (chosen on the sign-in card, remembered across reloads). */
export function isGuest(): boolean {
  if (on === null) { try { on = localStorage.getItem(GUEST_KEY) === "1"; } catch { on = false; } }
  return on;
}
export function setGuest(v: boolean) {
  on = v;
  try { if (v) localStorage.setItem(GUEST_KEY, "1"); else localStorage.removeItem(GUEST_KEY); } catch { /* private mode: this tab only */ }
}

/** What a guest sees wherever playing with other people would start. */
export const GUEST_MP_MSG = "Sign in with a Cornell email to play with others.";
/** One line for the sign-in card and Settings: what guests can and can't do. */
export const GUEST_BLURB = "Explore the whole campus and play the solo minigames. No other players, chat or Story Mode; progress stays on this device.";
/** Every mission text a guest gets comes from the neutral campus tips sender (no characters text a guest). */
export const GUEST_SENDER = "Campus Guide";

/** Leave guest mode and show the Cornell sign-in card (local progress stays on this device). */
export function signInFromGuest() {
  setGuest(false);
  const u = new URL(location.href); u.searchParams.delete("guest");
  location.href = u.toString();
}
