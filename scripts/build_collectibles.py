#!/usr/bin/env python3
"""Generate client/public/campus/collectibles.json: 100 lost student IDs on real footpaths and 40 historical
plaques at the real main entrances of the most notable buildings (facts from places.json — researched, sourced)."""
import json, math, os, random
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = os.path.join(ROOT, "client/public/campus")
roads = json.load(open(f"{C}/ground/roads.json"))
props = json.load(open(f"{C}/props.json"))
places = json.load(open(f"{C}/places.json"))
B = json.load(open(f"{C}/buildings2.json"))["buildings"]
rng = random.Random(1865)  # Cornell's founding year: stable layout

# central campus weighting: IDs are lost where students walk
HOT = [(-110, 60, 250), (30, -300, 300), (-85, -67, 200), (500, -800, 400), (-400, -150, 300), (-110, 600, 300), (600, -200, 350), (300, 200, 300)]
def weight(x, z):
    return 0.15 + sum(math.exp(-((x - hx) ** 2 + (z - hz) ** 2) / (2 * r * r)) for hx, hz, r in HOT)
cands = []
for rd in roads:
    if not str(rd.get("kind", "")).startswith(("footway", "path", "steps")) or "crosswalk" in rd["kind"]: continue
    pts = rd["pts"]
    for i in range(len(pts) - 1):
        (x0, z0), (x1, z1) = pts[i], pts[i + 1]
        L = math.hypot(x1 - x0, z1 - z0)
        for k in range(int(L // 12) + 1):
            t = (k * 12 + 6) / max(L, 1e-6)
            if t > 1: break
            x, z = x0 + (x1 - x0) * t, z0 + (z1 - z0) * t
            if -1400 < x < 2100 and -2000 < z < 1400: cands.append((x, z, rd["kind"]))
ids = []
pool = cands[:]
rng.shuffle(pool)
pool.sort(key=lambda c: -weight(c[0], c[1]) * rng.random())
for x, z, kind in pool:
    if len(ids) >= 100: break
    if all(math.hypot(x - i["x"], z - i["z"]) > 60 for i in ids):
        ids.append({"id": f"id{len(ids)+1:03d}", "x": round(x + rng.uniform(-0.8, 0.8), 2), "z": round(z + rng.uniform(-0.8, 0.8), 2),
                    "hidden": kind in ("path", "steps")})

# plaques: notable buildings with a researched blurb and a real main entrance
main = {}
for e in props["entrances"]:
    if e.get("main") and e.get("fac") and not e.get("service"): main.setdefault(str(e["fac"]), e)
cent = {}
for b in B:
    if b.get("fac") and b["fac"] not in cent:
        r = b["ring"]; cent[b["fac"]] = (sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r), b["h"])
def _pip(px, pz, r):
    c = False; j = len(r) - 1
    for i in range(len(r)):
        xi, zi = r[i][0], r[i][1]; xj, zj = r[j][0], r[j][1]
        if (zi > pz) != (zj > pz) and px < (xj - xi) * (pz - zi) / (zj - zi) + xi: c = not c
        j = i
    return c
def _inside(px, pz):
    return any(b.get("kind") != "bridge" and _pip(px, pz, b["ring"]) for b in B)
PRIORITY = ["2010T","2010","2013","2003","2002","2001","2004","2007","2008","2020","2005","2009","3002","1001","2047","1027","2033A","2087",
            "3009","3004T","2000","2086","3003","1024","2019","2014","2016","3001","2613","2611","2603B","3018","1026","1014","1028B","2021","3011","3012","3013","2018"]
plaques = []
for fac in PRIORITY:
    pl = places.get(fac); e = main.get(fac)
    if not pl or not pl.get("blurb") or fac not in cent: continue
    if e: x, z = e["x"], e["z"]
    else: x, z = cent[fac][0], cent[fac][1]
    # step 2.5 m out from the building toward the entrance side
    cx, cz, _ = cent[fac]; dx, dz = x - cx, z - cz; d = math.hypot(dx, dz) or 1
    clear = lambda qx, qz: not any(_inside(qx + ox, qz + oz) for ox, oz in ((0, 0), (3.5, 0), (-3.5, 0), (0, 3.5), (0, -3.5), (2.5, 2.5), (-2.5, 2.5), (2.5, -2.5), (-2.5, -2.5)))
    # never inside a footprint (no main entrance → start is the centroid; attached wings; feature colliders like
    # columns/round towers): walk outward until 3.5 m clear — along the entrance direction, else the shortest compass walk
    dirs = ([(dx / d, dz / d)] if d > 0.5 else []) + [(math.cos(a * math.pi / 4), math.sin(a * math.pi / 4)) for a in range(8)]
    best = None
    for ux, uz in dirs:
        for k in range(0, 160):
            qx, qz = x + ux * (2.5 + k * 0.5), z + uz * (2.5 + k * 0.5)
            if clear(qx, qz):
                if best is None or k < best[0]: best = (k, qx, qz)
                break
        if best and d > 0.5 and (ux, uz) == dirs[0] and best[0] <= 6: break  # entrance direction works: keep it
    px, pz = (best[1], best[2]) if best else (x, z)
    plaques.append({"id": f"pl{len(plaques)+1:02d}", "fac": fac, "x": round(px, 2), "z": round(pz, 2),
                    "title": pl["name"], "built": pl.get("built"), "architect": pl.get("architect"), "text": pl["blurb"]})
    if len(plaques) >= 40: break
json.dump({"ids": ids, "plaques": plaques, "rewards": {"id": 10, "plaque": 5, "idSet": [25, 100], "plaqueSet": [len(plaques), 250]}},
          open(f"{C}/collectibles.json", "w"), separators=(",", ":"))
# server seed for collectible_defs (supabase/migrations/0002_world.sql)
rows = [f"('{i['id']}','id',{i['x']},{i['z']},10)" for i in ids] + [f"('{p['id']}','plaque',{p['x']},{p['z']},5)" for p in plaques]
open(os.path.join(ROOT, "supabase/seed/collectibles.sql"), "w").write(
    "insert into public.collectible_defs(id, kind, x, z, reward) values\n  " + ",\n  ".join(rows) +
    "\non conflict (id) do update set kind = excluded.kind, x = excluded.x, z = excluded.z, reward = excluded.reward;\n")
print("ids", len(ids), "hidden", sum(i["hidden"] for i in ids), "plaques", len(plaques))
