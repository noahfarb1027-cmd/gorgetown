// Snowball fight (docs/SPECS.md §11): constants shared by the client (visual prediction) and the server (authority).

/** Arts Quad lawn, bounded by Stone Row (x≈−95), Goldwin Smith / Lincoln (x≈25), Sibley (z≈−422) and Olin / Uris (z≈−124). */
export const SNOW_ZONES = {
  arts_quad: { name: "Arts Quad", x0: -100, x1: 30, z0: -422, z1: -126 },
} as const;
export type SnowZone = keyof typeof SNOW_ZONES;

export function snowZoneAt(x: number, z: number): SnowZone | null {
  for (const k of Object.keys(SNOW_ZONES) as SnowZone[]) {
    const r = SNOW_ZONES[k];
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return k;
  }
  return null;
}

export const SNOW = {
  gravity: 9.8,
  speed: 14, // m/s at power 1
  minPower: 0.3,
  tickHz: 20,
  hitRadius: 0.6, // horizontal metres from the target's feet axis
  bodyLow: -0.1, // capsule extent relative to the target's feet (avatars scaled 0.76 → ~1.3 m tall)
  bodyHigh: 1.4,
  release: 1.4, // throw height above the thrower's feet
  maxLife: 3, // s
  groundGrace: 2, // s — before this, a ball below the thrower's feet height counts as a ground splat
  throwGapMs: 500,
  maxInFlight: 4,
  hitsToOut: 3,
  outMs: 10_000,
  payBux: 20,
  payPerHour: 3,
} as const;

/** Server → client wire messages on the "snow" channel. */
export type SnowMsg =
  | { k: "throw"; id: number; by: string; x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number }
  | { k: "hit"; id: number; by: string; target: string; hits: number; x: number; y: number; z: number; t: number }
  | { k: "miss"; id: number; x: number; y: number; z: number }
  | { k: "out"; target: string; by: string; until: number }
  | { k: "in"; target: string }
  | { k: "board"; zone: SnowZone; rows: { id: string; name: string; hits: number; kos: number; taken: number }[] }
  | { k: "reject"; reason: "zone" | "out" | "rate" | "busy" | "bad" }
  | { k: "pay"; bux: number; guest: boolean };

/** Client → server. dir is normalised server-side; power clamped to [minPower, 1]. */
export interface ThrowMsg { dir: { x: number; y: number; z: number }; power: number }
