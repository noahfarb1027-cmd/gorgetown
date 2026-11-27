import type { Bespoke } from "../index";
import { adWhite } from "./adwhite";
import { memorialRoom } from "./straight";
import { barton, lynah, newmanPool, morrisonDining } from "./halls";
import { towerStair, playingCabin, belfry } from "./mcgraw";
export const BESPOKE: Record<string, Bespoke> = {
  "2010T": { kind: "tower", title: "McGraw Tower", first: "stair", rooms: { stair: towerStair, playing: playingCabin, belfry } },
  "2010": { kind: "library", title: "A.D. White Library", first: "adwhite", rooms: { adwhite: adWhite } },
  "2020": { kind: "union", title: "Willard Straight Hall", first: "lobby", rooms: { lobby: memorialRoom, memorial: (c) => memorialRoom({ ...c, variant: "hall" }) } },
  "1001": { kind: "drill hall", title: "Barton Hall", first: "hall", rooms: { hall: barton } },
  "2613": { kind: "rink", title: "Lynah Rink", first: "rink", rooms: { rink: lynah } },
  "2616": { kind: "pool", title: "Helen Newman Pool", first: "pool", rooms: { pool: newmanPool } },
  "3221": { kind: "dining", title: "Morrison Dining", first: "dining", rooms: { dining: morrisonDining } },
};
