/**
 * Shorthand for writing quests (docs/STORY.md §7) + the named campus spots they use. Facility codes are the real ones
 * in client/public/campus/places.json; x/z spots come from collectibles.json plaques and activity markers.
 */
import type { ChoiceDef, Club, College, Mate, Obj, Place, Quest, Track } from "../types";

export const F = {
  schoellkopf: "2603B", day: "2026", newman: "2616", barton: "1001", goldwin: "2013", klarman: "2013A", tower: "2010T",
  olin: "2047", uris: "2010", lynah: "2613", rand: "2017", fuertes: "2018", straight: "2020", mann: "1027", statler: "2033",
  statlerHotel: "2033A", duffield: "2000", carpenter: "2042", rhodes: "2051", upson: "2045", dairy: "1041A", botanic: "2598",
  morrison: "3221", beebe: "3126", sage: "2005", bailey: "1024", appel: "3204", rpcc: "3212", teagle: "2611", urisHall: "2087",
  cascadilla: "3001", sheldon: "3090", balch: "3009", stocking: "1063A", kennedy: "1080S",
  // college homes (places.json): ILR, Human Ecology + Brooks, Dyson, AAP, Bowers CIS
  ives: "1009", ivesEast: "1008", kingShaw: "1007A", mvr: "1015A", heb: "1011", savage: "2032", warren: "1026",
  sibley: "2004", milstein: "3802", tjaden: "2007", foundry: "2015", gates: "2044", cis: "2044A", sageHall: "3002",
  // other venues
  barnes: "2009", fischell: "2603C", bartels: "2631", meinig: "2631G", schwartz: "2016", weill: "1014", biotech: "1018",
  anabel: "2038", health: "2704", myronTaylor: "2021", atkinson: "1037", ehub: "3928", upsonLab: "2045A", johnson: "2086", phillips: "2039H",
} as const;

export const SPOT = {
  artsQuad: { x: -40, z: -265, r: 30, name: "the Arts Quad" },
  ezra: { x: -102, z: -227, r: 10, name: "Ezra Cornell's statue" },
  adwhite: { x: 12.6, z: -230.6, r: 10, name: "the A.D. White statue" },
  libeTop: { x: -146, z: -134, r: 20, name: "the top of Libe Slope" },
  libeSlope: { x: -215, z: -118, r: 40, name: "Libe Slope" },
  suspension: { x: -162, z: -564, r: 12, name: "the Fall Creek suspension bridge" },
  hoPlaza: { x: -75, z: 25, r: 24, name: "Ho Plaza" },
  collegetown: { x: -140, z: 560, r: 45, name: "Collegetown" },
  northLawn: { x: 492, z: -880, r: 30, name: "the North Campus lawn" },
  westTerrace: { x: -330, z: -70, r: 28, name: "the West Campus terrace" },
} as const;

export const go = (at: Place, t: string): Obj => ({ k: "go", at, t });
export const enter = (fac: string | string[], t: string): Obj => ({ k: "enter", fac: Array.isArray(fac) ? fac : [fac], t });
export const room = (t = "Go to your room"): Obj => ({ k: "room", t });
export const play = (key: string, t: string, o: { pass?: boolean; min?: number; aplus?: number } = {}): Obj => ({ k: "play", key, t, ...o });
export const collect = (n: number, t: string): Obj => ({ k: "collect", n, t });
export const decorate = (n: number, t = `Place ${n} things in your room`): Obj => ({ k: "decorate", n, t });
export const talk = (npc: string, at: Place, lines: string[], t: string, choice?: ChoiceDef): Obj => ({ k: "talk", npc, at, lines, t, ...(choice ? { choice } : {}) });
export const event = (id: Extract<Obj, { k: "event" }>["id"], t: string): Obj => ({ k: "event", id, t });
export const time = (from: number, to: number, t: string, at?: Place): Obj => ({ k: "time", from, to, t, ...(at ? { at } : {}) });
export const choose = (choice: ChoiceDef, t: string): Obj => ({ k: "choice", choice, t });
export const any = (of: Obj[], t: string): Obj => ({ k: "any", of, t });
export const move = (campus: "West" | "Collegetown" | "Any", t: string): Obj => ({ k: "move", campus, t });
export const fac = (f: string, r?: number): Place => (r ? { fac: f, r } : { fac: f });
/** Mark a step with no minigame / choice / reward as a deliberate story reveal (`why`: what the player gets from it). */
export const reveal = (o: Obj, why: string): Obj => ({ ...o, reveal: why });

export function q(id: string, title: string, from: string, sms: string, objs: Obj[], pts: number, track: Track, bux: number, extra: Partial<Quest> = {}): Quest {
  return { id, title, from, sms, objs, ...extra, reward: { ...(extra.reward ?? {}), pts, track, bux } };
}

/** Best points a quest's own choices can add (talk/choice objectives). */
const choicePts = (objs: Obj[]): number => objs.reduce((a, o) => a + (o.k === "any" ? choicePts(o.of) : (o.k === "talk" || o.k === "choice") && o.choice ? Math.max(0, ...o.choice.options.map((x) => x.pts ?? 0)) : 0), 0);
/** Variants of one slot are worth the same: a variant whose choices can add points gives that much less as its reward. */
const even = (v: Omit<Quest, "id" | "only">) => ({ ...v, reward: { ...v.reward, pts: Math.max(0, v.reward.pts - choicePts(v.objs)) } });

/** One required slot with a variant per college: ids "<base>.<college>" (they share a server ord). */
export function byCollege(base: string, v: Record<College, Omit<Quest, "id" | "only">>): Quest[] {
  return (Object.keys(v) as College[]).map((c) => ({ ...even(v[c]), id: `${base}.${c}`, only: { college: [c] } }));
}
/** One required slot with a variant per club. */
export function byClub(base: string, v: Record<Club, Omit<Quest, "id" | "only">>): Quest[] {
  return (Object.keys(v) as Club[]).map((c) => ({ ...even(v[c]), id: `${base}.${c}`, only: { club: [c] } }));
}
/** One side-quest slot with a variant per roommate personality (Riley, `choices.mate`). */
export function byMate(base: string, v: Record<Mate, Omit<Quest, "id" | "only">>): Quest[] {
  return (Object.keys(v) as Mate[]).map((m) => ({ ...even(v[m]), id: `${base}.${m}`, only: { mate: [m] } }));
}
