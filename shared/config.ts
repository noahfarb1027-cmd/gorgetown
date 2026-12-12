// Single source of truth for names/constants shared by client and server.
export const GAME = {
  displayName: "Gorge Town",
  domain: "gorgetown.io",
  currency: "Big Red Bux",
  currencyShort: "Bux",
  disclaimer:
    "An unofficial student project. Not affiliated with or endorsed by Cornell University.",
  allowedEmailDomain: "cornell.edu",
} as const;

export const NET = {
  roomName: "campus",
  patchRateMs: 50, // 20 Hz
  maxClientsPerZone: 150,
  maxSpeed: 26, // m/s: client top speed is the 20 m/s scooter (walk 1.7, run 5.2, sprint 7.8; client/src/player.ts SPEED) + margin
} as const;

/** Wire format of a movement update (client -> server). */
export interface MoveMsg {
  x: number;
  y: number;
  z: number;
  ry: number;
  a: number; // anim state: 0 idle, 1 walk, 2 run, 3 jump, 4 scooter, 5 sit (seat), 6 sit (ground), 7 sit (step) — server keeps a & 7
  /** Avatar v3 state (client/src/avatar.ts NET_STATE: low nibble 1 ground, 2 air, 3 scooter, 4–6 sit kinds; 0x10 sprint).
   *  0x20 with the scooter: a station e-scooter (Story Mode). Clients from before bikes were removed may still send
   *  low nibble 7 / 8 / 9 (riding / getting on / off a bike): shown as the scooter or standing (avatar.ts legacyNetState).
   *  Optional: older clients don't send it (0 = use `a`), and older clients ignore it. */
  s?: number;
  /** Vertical speed × 4 (m/s, int8) while in the air (v3), so remote jumps and falls pose the same. */
  v?: number;
  /** The sender's ms clock & 0xffff when it sent this (B1): remotes space its samples by it, not by arrival. Optional. */
  t?: number;
}

export interface Look {
  hoodie: string;
  pants: string;
  skin: string;
  hat: number; // 0 none, 1 beanie, 2 cap
  goose: boolean; // Canada Goose-style puffer
  jersey: number; // 0 = none, else number on back
  /** Cosmetic shop items (shared/cosmetics.ts ids; SPECS §15). Absent = none / the default grey backpack.
   *  hatItem overrides `hat` when set. Shop hoodies are plain colours in `hoodie`. */
  hatItem?: string;
  scarf?: string;
  pack?: string;
  charm?: string;
  glasses?: string;
  /** Avatar v2 fields (all optional: older saved looks pick defaults from their other fields; keep the JSON < 400 chars,
   *  the server's limit). hair: style index (client/src/avatar_rig.ts HAIR_STYLES); hairColor: hex; top: 0 hoodie,
   *  1 jacket, 2 tee, 3 crewneck (goose = puffer overrides); bottom: 0 auto (shorts in warm weather), 1 pants, 2 shorts;
   *  shoes: hex. */
  hair?: number;
  hairColor?: string;
  top?: number;
  bottom?: number;
  shoes?: string;
  /** Avatar v3 (client/src/avatar_rig.ts): build 0 narrow, 1 broad (absent: picked from the hair style); h = height
   *  offset in cm (−4..+4, absent = 0). */
  build?: number;
  h?: number;
}

export const DEFAULT_LOOK: Look = {
  hoodie: "#b31b1b",
  pants: "#2b2f3a",
  skin: "#e0ac69",
  hat: 1,
  goose: false,
  jersey: 0,
};

/** "nf123" -> "F": last letter of the leading letter prefix of a NetID. */
export function lastInitialFromNetId(netid: string): string {
  const m = netid.toLowerCase().match(/^[a-z]+/);
  if (!m) return "";
  return m[0].slice(-1).toUpperCase();
}

export function displayName(first: string, lastInitial: string): string {
  const f = first.trim().replace(/\s+/g, " ").slice(0, 20);
  const li = lastInitial.trim().slice(0, 1).toUpperCase();
  return li ? `${f} ${li}` : f;
}

export function isCornellEmail(email: string): boolean {
  return /^[a-z0-9._%+-]+@cornell\.edu$/i.test(email.trim());
}
