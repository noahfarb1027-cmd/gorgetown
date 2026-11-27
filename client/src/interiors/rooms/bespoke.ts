import type { Bespoke } from "../index";
import { adWhite } from "./adwhite";
import { towerStair, playingCabin, belfry } from "./mcgraw";
export const BESPOKE: Record<string, Bespoke> = {
  "2010T": { kind: "tower", title: "McGraw Tower", first: "stair", rooms: { stair: towerStair, playing: playingCabin, belfry } },
  "2010": { kind: "library", title: "A.D. White Library", first: "adwhite", rooms: { adwhite: adWhite } },
};
