import type { Bespoke } from "../index";
import { adWhite } from "./adwhite";
import { memorialRoom } from "./straight";
import { barton, lynah, newmanPool, morrisonDining } from "./halls";
import { towerStair, playingCabin, belfry } from "./mcgraw";
import { hauntedHouse } from "./haunted";
import { whiteAtrium, whiteLounge, morrillHall, mcgrawHall, mcgrawLecture } from "./stonerow";
import { goldwinHall, kaufmann, olinLobby, olinStacks, sageNave, duffieldAtrium, klarmanAtrium, statlerLobby, johnsonGalleries, johnsonView, mannReading, barnesHall, barnesAuditorium, balchLounge, balchRoom, risleyDining, risleyLounge } from "./landmarks";
export const BESPOKE: Record<string, Bespoke> = {
  "2010T": { kind: "tower", title: "McGraw Tower", first: "stair", rooms: { stair: towerStair, playing: playingCabin, belfry } },
  "2010": { kind: "library", title: "A.D. White Library", first: "adwhite", rooms: { adwhite: adWhite } },
  "2020": { kind: "union", title: "Willard Straight Hall", first: "lobby", rooms: { lobby: memorialRoom, memorial: (c) => memorialRoom({ ...c, variant: "hall" }) } },
  "1001": { kind: "drill hall", title: "Barton Hall", first: "hall", rooms: { hall: barton } },
  "2613": { kind: "rink", title: "Lynah Rink", first: "rink", rooms: { rink: lynah } },
  "2616": { kind: "pool", title: "Helen Newman Pool", first: "pool", rooms: { pool: newmanPool } },
  "3221": { kind: "dining", title: "Morrison Dining", first: "dining", rooms: { dining: morrisonDining } },
  "2013": { kind: "academic", title: "Goldwin Smith Hall", first: "hall", rooms: { hall: goldwinHall, kaufmann } },
  "2047": { kind: "library", title: "Olin Library", first: "lobby", rooms: { lobby: olinLobby, stacks: olinStacks } },
  "2005": { kind: "chapel", title: "Sage Chapel", first: "nave", rooms: { nave: sageNave } },
  "2000": { kind: "lab", title: "Duffield Hall", first: "atrium", rooms: { atrium: duffieldAtrium } },
  "2013A": { kind: "academic", title: "Klarman Hall", first: "atrium", rooms: { atrium: klarmanAtrium } },
  "2033": { kind: "hotel", title: "Statler Hall", first: "lobby", rooms: { lobby: statlerLobby } },
  "2086": { kind: "museum", title: "Johnson Museum of Art", first: "galleries", rooms: { galleries: johnsonGalleries, view: johnsonView } },
  "1027": { kind: "library", title: "Mann Library", first: "reading", rooms: { reading: mannReading } },
  "2009": { kind: "hall", title: "Barnes Hall", first: "hall", rooms: { hall: barnesHall, auditorium: barnesAuditorium } },
  "3009": { kind: "residence", title: "Balch Hall", first: "lounge", rooms: { lounge: balchLounge, room: balchRoom } },
  "3003": { kind: "residence", title: "Risley Hall", first: "dining", rooms: { dining: risleyDining, lounge: risleyLounge } },
  // Stone Row in the White Hall style (rooms/stonerow.ts, kit/stonerow.ts; docs/INTERIORS.md §Stone Row)
  "2002": { kind: "academic", title: "White Hall", first: "atrium", rooms: { atrium: whiteAtrium, lounge: whiteLounge } },
  "2001": { kind: "academic", title: "Morrill Hall", first: "hall", rooms: { hall: morrillHall } },
  "2003": { kind: "academic", title: "McGraw Hall", first: "hall", rooms: { hall: mcgrawHall, lecture: mcgrawLecture } },
  "4716": { kind: "haunted house", title: "The Haunted House", first: "house", rooms: { house: hauntedHouse } }, // in-world attraction (rooms/haunted.ts)
};

