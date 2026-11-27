#!/usr/bin/env python3
"""Round-trip check: buildings.json game coords -> WGS84 vs data/raw/cu_buildings.geojson.

For every footprint part, converts game (x, z) back to lon/lat (inverse of
x = E - E0, z = -(N - N0) in UTM 18N), then measures geodesic error per vertex
(matched by nearest source vertex) and of the area-weighted ring centroid. Exits 1 if the median
vertex error exceeds 1 m.
"""
import json
import os
import sys

import numpy as np
from pyproj import Geod, Transformer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BJ = os.path.join(ROOT, "client", "public", "campus", "buildings.json")
SRC = os.path.join(ROOT, "data", "raw", "cu_buildings.geojson")


def poly_centroid(lon, lat):
    """Area-weighted centroid of a ring in lon/lat (planar approx., fine at building scale)."""
    x = (lon - lon[0]) * np.cos(np.radians(lat[0])); y = lat - lat[0]
    cr = x * np.roll(y, -1) - np.roll(x, -1) * y
    a = cr.sum() / 2
    if abs(a) < 1e-14:
        return lon.mean(), lat.mean()
    cx = ((x + np.roll(x, -1)) * cr).sum() / (6 * a); cy = ((y + np.roll(y, -1)) * cr).sum() / (6 * a)
    return lon[0] + cx / np.cos(np.radians(lat[0])), lat[0] + cy


def main():
    doc = json.load(open(BJ))
    o = doc["origin"]
    fwd = Transformer.from_crs("EPSG:4326", "EPSG:32618", always_xy=True)
    inv = Transformer.from_crs("EPSG:32618", "EPSG:4326", always_xy=True)
    geod = Geod(ellps="WGS84")
    E0, N0 = fwd.transform(o["lon"], o["lat"])

    src = {}
    for f in json.load(open(SRC))["features"]:
        g = f["geometry"]
        parts = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        src[f["properties"]["OBJECTID"]] = [np.array(p[0])[:-1] if p[0][0] == p[0][-1] else np.array(p[0]) for p in parts]

    vert_err, cent_err, missing = [], [], 0
    for b in doc["buildings"]:
        parts = src.get(b["id"])
        if parts is None:
            missing += 1
            continue
        ref = parts[b.get("part", 0)][:, :2]
        ring = np.array(b["ring"], float)
        lon, lat = inv.transform(ring[:, 0] + E0, N0 - ring[:, 1])
        # nearest source vertex for each output vertex (order/orientation may differ)
        for la, ph in zip(lon, lat):
            _, _, d = geod.inv(np.full(len(ref), la), np.full(len(ref), ph), ref[:, 0], ref[:, 1])
            vert_err.append(float(np.min(d)))
        c1 = poly_centroid(np.asarray(lon), np.asarray(lat))
        c2 = poly_centroid(ref[:, 0], ref[:, 1])
        _, _, dc = geod.inv(c1[0], c1[1], c2[0], c2[1])
        cent_err.append(abs(float(dc)))
    ve, ce = np.array(vert_err), np.array(cent_err)
    print(f"footprint parts checked: {len(ce)} (missing ids: {missing}), vertices: {len(ve)}")
    print(f"vertex error  median {np.median(ve):.3f} m  p99 {np.percentile(ve, 99):.3f} m  max {ve.max():.3f} m")
    print(f"centroid err  median {np.median(ce):.3f} m  max {ce.max():.3f} m")
    if missing or np.median(ve) > 1.0:
        print("FAIL")
        sys.exit(1)
    print("OK")


if __name__ == "__main__":
    main()
