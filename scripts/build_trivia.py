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
# (no architect / architectural-style questions: players found them unknowable — "nobody knows these". The Prelim and
#  Trivia Night ask what's inside, where it is, when it was built, plus the hand-written, sourced Cornell questions below.)
# zone questions
zones = {f: places[f].get("zone") for f in names if places[f].get("zone")}
zpool = sorted(set(zones.values()))
# the quads and the athletic fields are all part of Central Campus, so never offer an overlapping zone as a wrong answer
QUADS = {"Arts Quad", "Ag Quad", "Engineering Quad"}
def overlaps(a, b): return (a == "Central Campus" and b in QUADS) or (b == "Central Campus" and (a in QUADS or a == "Athletics"))
for f, z in zones.items():
    others = [x for x in zpool if x != z and not overlaps(z, x)]
    if len(others) >= 3: add(f"Where on campus is {names[f]}?", z, rng.sample(others, 3), f"places.json {f}", "geography")
# use questions (what's inside)
uses = {f: places[f].get("use") for f in names if places[f].get("use")}
for f, u in uses.items():
    # no distractor of the same kind (another residence hall, library, gym or concert space) — it might also be true
    kind = lambda x: {k for k in ("residen", "librar", "pool", "fitness", "concert", "recital", "music", "theatre") if k in x.lower()}
    others = [uses[g] for g in uses if g != f and uses[g] != u and not (kind(uses[g]) & kind(u))]
    if len(others) >= 3: add(f"What will you find in {names[f]}?", u, rng.sample(others, 3), f"places.json {f}", "campus life")
for q in Q: q["level"] = 3 if q["cat"] == "history" else 2  # record-derived: build years are hard, what's-inside / where medium
# hand-written Cornell questions (traditions, chimes, dining, athletics, colleges, nature), each with a checked source URL
cur = json.load(open(f"{ROOT}/data/trivia_curated.json"))["questions"]
for c in cur:
    n0 = len(Q); add(c["q"], c["a"], c["wrong"], c["source"], c["cat"])
    assert len(Q) == n0 + 1, f"curated question needs 3 distinct wrong answers: {c['q']}"
    Q[-1]["level"] = c["level"]; Q[-1]["curated"] = True
BAN = re.compile(r"architect|designed|architectural style", re.I)
assert not any(BAN.search(q["q"]) for q in Q), "no architect / style questions"
rng.shuffle(Q)
json.dump({"questions": Q, "note": "Every answer is traceable to a Cornell facility record, the researched places.json entry, or the web page named in `source` (data/trivia_curated.json)."},
          open(f"{ROOT}/client/public/campus/trivia.json", "w"), separators=(",", ":"))
from collections import Counter
print(len(Q), Counter(q["cat"] for q in Q))
print(json.dumps(Q[0])[:300])
