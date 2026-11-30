#!/usr/bin/env python3
"""Gorge Town: surveyed height profiles for every road, footway and step centre-line (ground/roads.json).

Why: the game terrain (terrain.bin) is the 1 m LiDAR bare earth averaged into 4 m cells. Along a road that average
mixes in the kerb, the verge and — at a gorge rim or a road bridge — metres of drop, and the 4 m triangles turn every
change of grade into a kink: the "weird dips" players hit on roads and the banks that cut paths off from bridge ends.
This writes each way's own profile from the 1 m LiDAR, smoothed the way a road is built, so the client can grade the
terrain under its corridors (client/src/world/paths.ts) and lay decks on road / path bridges the Cornell bridge list
lacks.

Per way (same order as ground/roads.json), samples every STEP m of arc length (s = 0, STEP, …, and the far end):
  height   the 1 m DTM along the centre line (holes — parked cars, under bridges — bridged linearly), median-filtered
           over 3 samples then fitted by local lines over ±6 m: real grades and vertical curves stay, sub-metre noise and
           4 m-cell kinks don't.
  flags    bit 0  span: on a bridge (an OSM bridge way where the LiDAR has deck returns, or no ground under it, or
                  ground ≥ 1.5 m below the line between the span's ends). Its height there is the deck: LiDAR deck
                  returns where there are some, else the line between the span's ends.
           bit 1  tunnel way (left alone by the client).

Output: ground/paths_h.bin = Int16 heights (cm, little-endian) for all samples, then Uint8 flags for all samples;
ground/paths_h.json = {"step", "count": [samples per way], "yScale": 0.01}.

Usage: python3 scripts/path_profiles.py      (needs the cached LiDAR tiles in data/cache/tiles)
"""
import json, os
import numpy as np
from scipy.ndimage import median_filter

import ground_lib as L

STEP = 2.0


def resample(pts, step):
    P = np.asarray(pts, float)
    seg = np.hypot(*np.diff(P, axis=0).T)
    cum = np.concatenate([[0.0], np.cumsum(seg)])
    Ltot = cum[-1]
    s = np.arange(0.0, Ltot, step)
    if len(s) == 0 or Ltot - s[-1] > 0.05:
        s = np.append(s, Ltot)
    return s, np.interp(s, cum, P[:, 0]), np.interp(s, cum, P[:, 1])


def fill(s, y):
    ok = np.isfinite(y)
    if not ok.any():
        return None
    return np.interp(s, s[ok], y[ok])


def local_lines(s, y, half):
    """Each sample replaced by a least-squares line through the samples within ±half m (ends: one-sided)."""
    out = np.empty_like(y)
    for i in range(len(y)):
        m = np.abs(s - s[i]) <= half
        xs, ys = s[m], y[m]
        if len(xs) < 3:
            out[i] = y[i]; continue
        A = np.vstack([xs - s[i], np.ones_like(xs)]).T
        out[i] = np.linalg.lstsq(A, ys, rcond=None)[0][1]
    return out


def main():
    roads = json.load(open(os.path.join(L.OUT, "roads.json")))
    # Cornell bridge footprints (1 m buffer): the client builds those decks itself (world/bridges.ts)
    from shapely.geometry import Polygon, Point
    from shapely.prepared import prep
    bl = json.load(open(os.path.join(L.CAMPUS, "buildings2.json")))["buildings"]
    import shapely
    bridge_fp = prep(shapely.union_all([Polygon(b["ring"]).buffer(1.0) for b in bl if b.get("kind") == "bridge" and len(b["ring"]) >= 3]))
    # building footprints (+6 m, a full grading radius): their doors and landings sit at the levels the buildings were built at
    bld_fp = prep(shapely.union_all([Polygon(b["ring"]).buffer(0).buffer(6.0) for b in bl if b.get("kind") in ("cu", "osm") and len(b["ring"]) >= 3]))
    lid = L.Lidar(keys=("dtm", "deck"))
    heights, flags, count = [], [], []
    n_span = 0
    for r in roads:
        s, x, z = resample(r["pts"], STEP)
        dtm = lid.sample("dtm", x, z)
        # deck returns within 1 m of the centre line (a narrow deck between 1 m cells)
        deck = np.nanmax(np.stack([lid.sample("deck", x + dx, z + dz) for dx, dz in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))]), 0)
        f = np.zeros(len(s), np.uint8)
        if r.get("tunnel"):
            f |= 2
        g = fill(s, dtm)
        if g is None:
            g = np.zeros(len(s)); f |= 2  # no LiDAR here at all: leave to the terrain (client treats as tunnel)
        y = g.copy()
        if r.get("bridge"):
            # the span: LiDAR bridge-deck returns along the way (runs of at least 4 m)
            span = np.isfinite(deck)
            idx = np.flatnonzero(np.diff(np.concatenate([[0], span.astype(int), [0]])))
            for a, b in zip(idx[::2], idx[1::2]):
                if (b - a) * STEP < 4.0:
                    span[a:b] = False; continue
                # deck returns far off the line between the run's ends: a bridge overhead (a trail under a road
                # bridge), not this way's deck
                ya, yb = g[max(a - 1, 0)], g[min(b, len(s) - 1)]
                line = ya + (yb - ya) * (s[a:b] - s[max(a - 1, 0)]) / max(s[min(b, len(s) - 1)] - s[max(a - 1, 0)], 1e-6)
                if np.nanmax(np.abs(deck[a:b] - line)) > 2.5:
                    span[a:b] = False
            if span.any():
                n_span += 1
                d = np.where(span, deck, np.nan)
                d = median_filter(fill(s, d), size=5, mode="nearest")
                y = np.where(span, d, y)
                f[span] |= 1
            # no ground under the way (a bridge without deck returns, or its shadow): not ground to grade
            f[~np.isfinite(dtm) & ~span] |= 4
        # on a Cornell bridge footprint
        for i in range(len(s)):
            pt = Point(x[i], z[i])
            if bridge_fp.contains(pt):
                f[i] |= 16
            if bld_fp.contains(pt):
                f[i] |= 32
        # long stretches with no ground returns (through a building, a tunnel, under a long deck): the filled
        # line is a guess, not ground to grade
        nan = ~np.isfinite(dtm)
        idx = np.flatnonzero(np.diff(np.concatenate([[0], nan.astype(int), [0]])))
        for a, b in zip(idx[::2], idx[1::2]):
            if (b - a) * STEP > 12.0:
                f[a:b] |= 8
        if len(y) >= 3:
            y = median_filter(y, size=3, mode="nearest")
            y = local_lines(s, y, 6.0)
        heights.append(np.round(y * 100).astype(np.int16)); flags.append(f); count.append(len(s))
    H = np.concatenate(heights).astype("<i2"); F = np.concatenate(flags).astype(np.uint8)
    with open(os.path.join(L.OUT, "paths_h.bin"), "wb") as fo:
        fo.write(H.tobytes()); fo.write(F.tobytes())
    json.dump({"step": STEP, "yScale": 0.01, "count": count}, open(os.path.join(L.OUT, "paths_h.json"), "w"), separators=(",", ":"))
    print(f"{len(roads)} ways, {len(H)} samples ({H.nbytes + F.nbytes} bytes), {n_span} with bridge spans")


if __name__ == "__main__":
    main()
