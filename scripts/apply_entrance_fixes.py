#!/usr/bin/env python3
"""Patch client/public/campus/props.json entrances with data/entrance_fixes.json (GIS flag corrections by door_id).
ground_extras.py applies the same table when it regenerates props.json; this script patches the shipped file in place
without re-running the GIS pipeline.   python3 scripts/apply_entrance_fixes.py"""
import json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")


def apply_fixes(ents, fixes):
    n = 0
    for e in ents:
        f = fixes.get(str(e.get("id", "")))
        if not f:
            continue
        for k in ("main", "service", "w"):
            if k in f:
                if k == "service" and not f[k]:
                    e.pop("service", None)
                else:
                    e[k] = f[k]
        base = e.get("kind", "Door")
        e["label"] = base + (" (main)" if e.get("main") else "") + (" (service)" if e.get("service") else "")
        n += 1
    return n


def load_fixes():
    p = os.path.join(ROOT, "data", "entrance_fixes.json")
    return json.load(open(p))["fixes"] if os.path.exists(p) else {}


if __name__ == "__main__":
    pp = os.path.join(ROOT, "client", "public", "campus", "props.json")
    props = json.load(open(pp))
    n = apply_fixes(props["entrances"], load_fixes())
    json.dump(props, open(pp, "w"), separators=(",", ":"))
    print(f"props.json: {n} entrances corrected")
