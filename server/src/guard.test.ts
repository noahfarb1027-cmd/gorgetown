/**
 * Unit checks for the movement / teleport guard (guard.ts, used by CampusRoom). Run: cd server && npx tsx src/guard.test.ts
 */
import { readFileSync } from "node:fs";
import { moveOk, tpOk, destinations, footprints, tpTargets, TpQuiet, positionRows, TP_QUIET, CAMPUS, WalkIn, WALK_AWAY, collectibles, collectibleSpots, nearItem } from "./guard.js";
import { NET } from "../../shared/config.js";
let fails = 0;
const ok = (k: string, v: boolean) => { console.log(`${v ? "✓" : "✗"} ${k}`); if (!v) fails++; };

const D = destinations();
ok("building footprints load from client/public/campus", !!D && D.length > 500);
const dest = D ?? [];
const b = dest.reduce((a, d) => (d.r > a.r ? d : a), dest[0] ?? { x: 0, z: 0, r: 0 }); // some real building
const here = { x: b.x + 2000, z: b.z + 2000 };

// tp
ok("far arbitrary tp is rejected (off campus)", !tpOk({ x: 0, z: 0 }, { x: 50_000, z: -40_000 }, dest));
ok("far tp to empty terrain is rejected", !tpOk({ x: 0, z: 0 }, { x: 4000, z: 4000 }, dest));
ok("signed-in tp anywhere on campus is accepted (map pin, -807,-623)", tpOk({ x: 500, z: -905 }, { x: -807, z: -623 }, dest));
ok("short hop (≤ 60 m) is accepted anywhere", tpOk({ x: 4000, z: 4000 }, { x: 4040, z: 4040 }, dest));
ok("legit tp to a building door / centroid is accepted", tpOk(here, { x: b.x, z: b.z }, dest) && tpOk(here, { x: b.x + b.r + 4, z: b.z }, dest));
// story / travel spots that aren't building doors (client/src/story/engine.ts NORTH_SPAWN, TUT_SPOT, the 50-yard line,
// the Fall Creek gorge stop) — all must pass
for (const [n, x, z] of [["north spawn", 500, -905], ["move-in carts", 522, -936], ["Schoellkopf field", 520, 300], ["gorge stop", -215, -118], ["waterfall run", -620, -622]] as const)
  ok(`legit story / travel spot: ${n}`, tpOk({ x: 2000, z: 2000 }, { x, z }, dest));
// every client tp target we can enumerate, from the farthest campus corner, as a signed-in player:
// map places / search ("Go there" → 4 m out from a door on the footprint edge: every ring vertex pushed 4 m outward),
// interior exits (same doorsteps), shared/tp_targets.json (story spots, markers, waterfall, collectibles, bus stops, each
// also +2.5 m like the bus drop), the finale's Last Walk (+30 m, +30 m off each story spot), NORTH_SPAWN / the field.
{
  const campus = (f: string) => JSON.parse(readFileSync(new URL(`../../client/public/campus/${f}`, import.meta.url), "utf8"));
  const blds = campus("buildings2.json").buildings as { fac: string; ring: [number, number][] }[], places = campus("places.json") as Record<string, unknown>;
  const all: { x: number; z: number; what: string }[] = [];
  for (const bd of blds) {
    const ring = Array.isArray(bd.ring[0]?.[0]) ? (bd.ring as unknown as [number, number][][])[0] : bd.ring;
    const cx = ring.reduce((a, p) => a + p[0], 0) / ring.length, cz = ring.reduce((a, p) => a + p[1], 0) / ring.length;
    const what = places[bd.fac] ? "place door" : "door / exit";
    for (let i = 0; i < ring.length; i++) {
      const [x, z] = ring[i], [x2, z2] = ring[(i + 1) % ring.length], d = Math.hypot(x - cx, z - cz) || 1;
      all.push({ x: x + ((x - cx) / d) * 4, z: z + ((z - cz) / d) * 4, what }, { x: (x + x2) / 2, z: (z + z2) / 2, what });
    }
  }
  const tgt = JSON.parse(readFileSync(new URL("../../shared/tp_targets.json", import.meta.url), "utf8")).targets as [number, number, string][];
  for (const [x, z, src] of tgt) {
    all.push({ x, z, what: src }, { x: x + 2.5, z: z + 2.5, what: src });
    if (src.startsWith("story")) all.push({ x: x + 30, z: z + 30, what: "last walk" });
  }
  for (const [x, z] of [[500, -905], [520, 300], [434, 268.4]]) all.push({ x, z, what: "story literal" });
  const corner = { x: CAMPUS.minX, z: CAMPUS.maxZ };
  const bad = all.filter((t) => !tpOk(corner, t, dest));
  const kinds = [...new Set(all.map((t) => t.what.split(":")[0]))].join(", ");
  ok(`all ${all.length} enumerated client tp targets accepted from the far corner (${kinds})${bad.length ? `; refused: ${JSON.stringify(bad.slice(0, 5))}` : ""}`, bad.length === 0);
  ok("tp_targets.json loads (story, markers, waterfall, collectibles, bus stops)", tpTargets().length === tgt.length && tgt.length > 200);
}
ok("friend 'Go to': lands 2 m off another player", tpOk({ x: CAMPUS.minX, z: CAMPUS.minZ }, { x: 4002, z: 4000 }, dest, [{ x: 4000, z: 4000 }]));
ok("open-world map-pin Travel anywhere on campus", tpOk({ x: 0, z: 0 }, { x: CAMPUS.maxX - 10, z: CAMPUS.minZ + 10 }, dest, [], true));
ok("…but not off campus, even open world", !tpOk({ x: 0, z: 0 }, { x: 50_000, z: 0 }, dest, [], true));
ok("no destination data: tp passes (quiet window still applies)", tpOk({ x: 0, z: 0 }, { x: 50_000, z: 0 }, null));
ok("footprints parse string + nested rings", footprints(["[[0,0],[10,0],[10,10],[0,10]]", [[[0, 0], [2, 0], [2, 2]]]]).length === 2);

// move
const p = { x: 100, z: 100 };
ok("normal step accepted", moveOk(p, { x: 101, z: 100 }, 50, NET.maxSpeed, false));
ok("idle 60 s then a 300 m jump is corrected (dt clamps to 2 s)", !moveOk(p, { x: 400, z: 100 }, 60_000, NET.maxSpeed, false));
ok("idle 60 s then a 2 s-worth step is fine", moveOk(p, { x: 100 + NET.maxSpeed * 2, z: 100 }, 60_000, NET.maxSpeed, false));
ok("origin no longer exempt once placed", !moveOk({ x: 0, z: 0 }, { x: 500, z: 500 }, 50, NET.maxSpeed, false));
ok("first move after join-at-origin / reconnect is free", moveOk({ x: 0, z: 0 }, { x: 500, z: 500 }, 50, NET.maxSpeed, true));

// position recording after a tp
const q = new TpQuiet(), t0 = 1_000_000;
const seats = [{ sessionId: "a", userId: "u1", x: 1, z: 2 }, { sessionId: "b", userId: "u2", x: 3, z: 4 }, { sessionId: "c", x: 5, z: 6 }];
q.mark("a", t0);
ok("position isn't recorded within 5 s of a tp", !positionRows(seats, q, t0 + TP_QUIET - 1).some((r) => r.user_id === "u1"));
ok("others still recorded; anonymous never", JSON.stringify(positionRows(seats, q, t0 + 1000)) === JSON.stringify([{ user_id: "u2", x: 3, z: 4 }]));
ok("recorded again after 5 s", positionRows(seats, q, t0 + TP_QUIET).some((r) => r.user_id === "u1"));
q.drop("a");
ok("drop forgets the session", !q.quiet("a", t0));

// collectibles: "walked in, not teleported in"
{
  const Q = new TpQuiet(), W = new WalkIn(Q), T = 2_000_000, item = { x: 100, z: 100 };
  ok("never relocated (no join mark): no pickup", !W.ok("s", item, T));
  Q.mark("s", T); W.see("s", { x: 0, z: 0 }); // joined at 0,0
  ok("just joined, standing still: no pickup", !W.ok("s", { x: 0, z: 0 }, T + 10_000));
  W.see("s", { x: WALK_AWAY + 1, z: 0 }); // walked 61 m
  ok("walked ≥ 60 m from the landing spot, quiet over: pickup", W.ok("s", item, T + 10_000));
  Q.mark("s", T + 20_000); // tp right next to the item
  ok("tp next to the item: no pickup (even after the quiet window)", !W.ok("s", { x: 101, z: 100 }, T + 60_000));
  W.see("s", { x: 101, z: 140 }); // only 40 m from the landing
  ok("walked 40 m after the tp: still no", !W.ok("s", { x: 101, z: 100 }, T + 60_000));
  W.see("s", { x: 101, z: 100 + WALK_AWAY + 1 });
  ok("walked away 61 m and back: pickup", W.ok("s", { x: 101, z: 100 }, T + 60_000));
  Q.mark("s", T + 70_000); W.see("s", { x: 0, z: 0 }); W.see("s", { x: 0, z: WALK_AWAY });
  ok("walked out but still inside the 5 s quiet window: no", !W.ok("s", { x: 0, z: WALK_AWAY }, T + 70_000 + TP_QUIET - 1));
  ok("…and yes once it has passed", W.ok("s", { x: 0, z: WALK_AWAY }, T + 70_000 + TP_QUIET));
  Q.mark("s", T + 90_000); // relocation with no sample in between: the claim-time sample is the new landing spot
  ok("claim right after a relocation (no sample since): no", !W.ok("s", { x: 0, z: 0 }, T + 200_000));
  W.drop("s"); Q.drop("s");
  ok("dropped session: no pickup", !W.ok("s", item, T + 300_000));
}
{
  const S = collectibles();
  ok("collectibles.json loads (100 IDs + 40 plaques)", S.size === 140 && S.get("id001")?.r === 4 && S.get("pl01")?.r === 6);
  const id1 = S.get("id001")!;
  ok("within 4 m of an ID: near", nearItem({ x: id1.x + 3.9, z: id1.z }, id1) && !nearItem({ x: id1.x + 4.1, z: id1.z }, id1));
  ok("malformed entries skipped", collectibleSpots({ ids: [{ id: 1, x: 0, z: 0 }, { id: "a", x: "1", z: 0 }, { id: "b", x: 1, z: 2 }], plaques: null }).size === 1);
}

console.log(fails ? `${fails} FAILED` : "all guard checks passed");
process.exit(fails ? 1 : 0);
