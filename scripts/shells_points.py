#!/usr/bin/env python3
"""Gorge Town shells, stage 1: point-level LiDAR near buildings.

For every NYS LiDAR tile in data/cache/las_index.json (NYSGPO Central Finger Lakes 2020, EPSG:6347 UTM18N m + NAVD88):
  download the LAS (0.4 GB) -> keep the non-ground, non-noise points -> write a compact cache -> delete the LAS.

  python3 scripts/shells_points.py extract            # stage 1a: data/cache/shells/raw_<tile>.npz (all above-ground returns)
  python3 scripts/shells_points.py filter             # stage 1b: data/cache/shells/pts_<tile>.npz (only points within
                                                      #           BUF m of a Cornell or OSM footprint); removes raw_*.npz
  python3 scripts/shells_points.py all                # both

Cache format (pts_<tile>.npz / raw_<tile>.npz), one row per LiDAR return:
  x0, y0      tile origin (UTM E, N of the SW corner, metres)
  xy          uint32 [n,2]  centimetres east / north of (x0, y0)
  z           float32       NAVD88 metres
  rn, nr      uint8         return number / number of returns of the pulse
  cls         uint8         ASPRS class (1 unclassified, 17 bridge deck, 9 water, 20 ...); class 2 ground and noise dropped
  inten       uint16        intensity
  (pts_ only) sorted by 8 m cell; `cell_start` int64 [(ncell*ncell)+1] offsets so a bbox query is a few slices.

One tile at a time (≈ 2 GB RAM peak).
"""
import json
import os
import subprocess
import sys
import time

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "cache")
SH = os.path.join(CACHE, "shells")
LAS_DIR = os.path.join(SH, "las")
BUF = 4.0
NOISE = (7, 18)
GRID = 8.0  # spatial index cell (m)
TILE = 1500.0


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def index():
    return json.load(open(os.path.join(CACHE, "las_index.json")))["tiles"]


def download(url, dest):
    if os.path.exists(dest):
        return
    tmp = dest + ".part"
    for attempt in range(5):
        r = subprocess.run(["curl", "-sSfL", "--retry", "3", "-C", "-", "-o", tmp, url])
        if r.returncode == 0:
            os.replace(tmp, dest)
            return
        log(f"  download failed rc={r.returncode} (attempt {attempt + 1}), retrying")
        time.sleep(8)
    raise RuntimeError(f"download failed: {url}")


def extract_tile(t):
    import laspy
    name = os.path.splitext(t["FILENAME"])[0]
    out = os.path.join(SH, f"raw_{name}.npz")
    final = os.path.join(SH, f"pts_{name}.npz")
    if os.path.exists(out) or os.path.exists(final):
        return
    os.makedirs(LAS_DIR, exist_ok=True)
    las_path = os.path.join(LAS_DIR, t["FILENAME"])
    log(f"{name}: downloading")
    download(t["DIRECT_DL"], las_path)
    log(f"{name}: reading")
    las = laspy.read(las_path)
    h = las.header
    wkt = h.parse_crs().to_wkt() if h.parse_crs() is not None else ""
    if "UTM zone 18N" not in wkt:
        raise RuntimeError("unexpected CRS " + wkt[:120])
    cls = np.asarray(las.classification)
    keep = (cls != 2) & ~np.isin(cls, NOISE)
    x0 = float(np.floor(h.mins[0] / 10) * 10)
    y0 = float(np.floor(h.mins[1] / 10) * 10)
    X = np.asarray(las.x)[keep]
    Y = np.asarray(las.y)[keep]
    xy = np.column_stack([np.round((X - x0) * 100), np.round((Y - y0) * 100)]).astype(np.uint32)
    z = np.asarray(las.z)[keep].astype(np.float32)
    rn = np.asarray(las.return_number)[keep].astype(np.uint8)
    nr = np.asarray(las.number_of_returns)[keep].astype(np.uint8)
    inten = np.asarray(las.intensity)[keep].astype(np.uint16)
    c = cls[keep].astype(np.uint8)
    np.savez(out + ".tmp.npz", x0=x0, y0=y0, xy=xy, z=z, rn=rn, nr=nr, cls=c, inten=inten, npts_total=len(cls))
    os.replace(out + ".tmp.npz", out)
    del las
    os.remove(las_path)
    log(f"{name}: kept {len(z):,} of {len(cls):,} points")


def footprints_utm():
    """All footprint polygons (Cornell + OSM if present) in UTM, as shapely geometries."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import shells_lib as L
    polys = [g for _, g in L.load_cu_polys()]
    osm = L.load_osm_polys()
    polys += [g for _, g in osm]
    return polys, len(osm)


def filter_tile(t, tree, polys):
    import shapely
    name = os.path.splitext(t["FILENAME"])[0]
    raw = os.path.join(SH, f"raw_{name}.npz")
    out = os.path.join(SH, f"pts_{name}.npz")
    if not os.path.exists(raw):
        if os.path.exists(out):
            return
        raise RuntimeError(f"missing {raw}; run extract first")
    d = np.load(raw)
    x0, y0 = float(d["x0"]), float(d["y0"])
    xy = d["xy"]
    # 1 m mask of cells within BUF (+1 m slack) of any footprint
    n = int(TILE) + 2
    mask = np.zeros((n, n), bool)
    box = shapely.box(x0, y0, x0 + TILE, y0 + TILE)
    for i in tree.query(box):
        g = polys[i].buffer(BUF + 0.8)
        minx, miny, maxx, maxy = g.bounds
        c0, c1 = max(int(minx - x0), 0), min(int(maxx - x0) + 1, n)
        r0, r1 = max(int(miny - y0), 0), min(int(maxy - y0) + 1, n)
        if c1 <= c0 or r1 <= r0:
            continue
        cc, rr = np.meshgrid(np.arange(c0, c1), np.arange(r0, r1))
        m = shapely.contains_xy(g, x0 + cc + 0.5, y0 + rr + 0.5)
        mask[rr[m], cc[m]] = True
    ci = np.minimum(xy[:, 0] // 100, n - 1)
    ri = np.minimum(xy[:, 1] // 100, n - 1)
    keep = mask[ri, ci]
    xy = xy[keep]
    ng = int(np.ceil((TILE + 2) / GRID))
    cell = (xy[:, 1] // int(GRID * 100)).astype(np.int64) * ng + (xy[:, 0] // int(GRID * 100)).astype(np.int64)
    order = np.argsort(cell, kind="stable")
    cell_start = np.searchsorted(cell[order], np.arange(ng * ng + 1))
    np.savez_compressed(out + ".tmp.npz", x0=x0, y0=y0, grid=GRID, ng=ng, cell_start=cell_start,
                        xy=xy[order], z=d["z"][keep][order], rn=d["rn"][keep][order], nr=d["nr"][keep][order],
                        cls=d["cls"][keep][order], inten=d["inten"][keep][order])
    os.replace(out + ".tmp.npz", out)
    log(f"{name}: {int(keep.sum()):,} of {len(keep):,} points within {BUF} m of a footprint")


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else "all"
    os.makedirs(SH, exist_ok=True)
    tiles = index()
    if cmd in ("extract", "all"):
        for t in tiles:
            extract_tile(t)
    if cmd in ("filter", "all"):
        import shapely
        polys, n_osm = footprints_utm()
        log(f"{len(polys)} footprints ({n_osm} OSM)")
        tree = shapely.STRtree(polys)
        for t in tiles:
            filter_tile(t, tree, polys)
        if "--keep-raw" not in sys.argv:
            for t in tiles:
                p = os.path.join(SH, f"raw_{os.path.splitext(t['FILENAME'])[0]}.npz")
                if os.path.exists(p):
                    os.remove(p)


if __name__ == "__main__":
    main()
