#!/usr/bin/env python3
"""Generate client/public/campus/trivia.json — multiple-choice campus questions, every answer traceable to
Cornell's facility records (data/raw/facilities) or the researched places.json. No invented facts."""
import json, os, random, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
places = json.load(open(f"{ROOT}/client/public/campus/places.json"))
fac_dir = f"{ROOT}/data/raw/facilities"
rng = random.Random(1868)  # year Cornell opened
FAMOUS = ["2010T","2010","2013","2003","2002","2001","2004","2007","2008","2020","2005","2009","3002","1001","2047","1027","2033A","2087",
          "3009","3004T","2000","2086","3003","1024","2019","2014","2016","3001","2613","2611","2603B","3018","1026","1014","1028B","2021","3011","3012","2018","2616","3221","2026"]
Q = []
def add(q, right, wrong, src, cat):
    wrong = [w for w in dict.fromkeys(wrong) if w != right][:3]
    if len(wrong) < 3: return
    opts = wrong + [right]; rng.shuffle(opts)
    Q.append({"q": q, "options": opts, "answer": opts.index(right), "source": src, "cat": cat})

recs = {}
for f in FAMOUS:
    p = os.path.join(fac_dir, f + ".json")
    if os.path.exists(p): recs[f] = json.load(open(p))
names = {f: places[f]["name"] for f in FAMOUS if f in places}
# built-year questions (Cornell record years, only plausible ones)
years = {f: int(r["built"]) for f, r in recs.items() if r.get("built") and str(r["built"]).isdigit() and 1865 < int(r["built"]) < 2026 and r["built"] != "1900"}
for f, y in years.items():
    if f not in names: continue
    near = sorted({y + d for d in (-30, -18, -9, 11, 22, 35)} - {y})
    add(f"According to Cornell's records, when was {names[f]} built?", str(y), [str(v) for v in rng.sample(near, 3)], f"Cornell facility record {f}", "history")
# architect questions
archs = {f: r["architect"].split(";")[0].strip() for f, r in recs.items() if r.get("architect") and len(r["architect"]) > 3}
pool = list(dict.fromkeys(archs.values()))
for f, a in archs.items():
    if f in names and len(pool) >= 4:
        add(f"Who was the architect of {names[f]}?", a, rng.sample([x for x in pool if x != a], 3), f"Cornell facility record {f}", "architecture")
# zone questions
zones = {f: places[f].get("zone") for f in names if places[f].get("zone")}
zpool = sorted(set(zones.values()))
for f, z in zones.items():
    if len(zpool) >= 4: add(f"Where on campus is {names[f]}?", z, rng.sample([x for x in zpool if x != z], 3), f"places.json {f}", "geography")
# style questions
styles = {f: places[f].get("styleLabel") for f in names if places[f].get("styleLabel")}
spool = sorted(set(styles.values()))
for f, s in styles.items():
    if len(spool) >= 4: add(f"Which architectural style best describes {names[f]}?", s, rng.sample([x for x in spool if x != s], 3), f"places.json {f}", "architecture")
# use questions (what's inside)
uses = {f: places[f].get("use") for f in names if places[f].get("use")}
for f, u in uses.items():
    others = [uses[g] for g in uses if g != f]
    if len(others) >= 3: add(f"What will you find in {names[f]}?", u, rng.sample(others, 3), f"places.json {f}", "campus life")
rng.shuffle(Q)
json.dump({"questions": Q, "note": "Every answer is traceable to a Cornell facility record or the researched places.json entry named in `source`."},
          open(f"{ROOT}/client/public/campus/trivia.json", "w"), separators=(",", ":"))
from collections import Counter
print(len(Q), Counter(q["cat"] for q in Q))
print(json.dumps(Q[0])[:300])
