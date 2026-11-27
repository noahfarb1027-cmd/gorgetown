#!/usr/bin/env python3
"""Gorge Town trees, stage 1: per-cell LiDAR *return statistics* (what separates foliage from roofs).

The shared 1 m rasters in data/cache/tiles/ only keep the first-return surface (dsm) and bare earth (dtm).
A canopy is recognisable in the point cloud because pulses split on twigs/needles (multiple returns per pulse)
while roofs, cars and pavement give single returns.  For every NYS LiDAR tile this writes

  data/cache/trees/veg_<tile>.npz     1 m grids aligned with data/cache/tiles/<tile>.npz (row 0 = north):
      nf    uint16  first returns above ground (non-ground, non-noise)
      nfm   uint16  ... of which the pulse had > 1 return   (nfm/nf high = vegetation, ~0 = roof)
      nsub  uint16  non-first, non-ground returns (hits inside / under the canopy)
      isum  float32 sum of first-return intensity (isum/nf = mean intensity)
      zmax  float32 highest non-ground return, NAVD88 m (NaN if none)

Input, first that exists:
  1. data/cache/trees/veg_<tile>.npz                      (done — skip)
  2. data/cache/shells/raw_<tile>.npz                     (the roof workstream's compact copy of the same LAS, if it
                                                           is still on disk — identical point selection)
  3. the LAS itself (URL in data/cache/las_index.json, ~0.4 GB per tile; deleted after rasterising)

  python3 scripts/trees_lidar.py            # one tile at a time, single thread, ~2 GB RAM peak
"""
import json, os, subprocess, sys, time
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "cache")
OUT = os.path.join(CACHE, "trees")
NOISE = (7, 18)
TILE = 1500


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def rasterise(col, row, z, rn, nr, inten):
    n = TILE * TILE
    idx = row.astype(np.int64) * TILE + col
    first = rn == 1
    nf = np.bincount(idx[first], minlength=n)
    nfm = np.bincount(idx[first & (nr > 1)], minlength=n)
    nsub = np.bincount(idx[~first], minlength=n)
    isum = np.bincount(idx[first], weights=inten[first].astype(np.float64), minlength=n)
    zmax = np.full(n, -np.inf, np.float32)
    np.maximum.at(zmax, idx, z)
    zmax[~np.isfinite(zmax)] = np.nan
    sh = (TILE, TILE)
    return dict(nf=np.minimum(nf, 65535).astype(np.uint16).reshape(sh), nfm=np.minimum(nfm, 65535).astype(np.uint16).reshape(sh),
                nsub=np.minimum(nsub, 65535).astype(np.uint16).reshape(sh), isum=isum.astype(np.float32).reshape(sh),
                zmax=zmax.reshape(sh))


def from_raw(raw_path, x0, y1):
    d = np.load(raw_path)
    rx0, ry0 = float(d["x0"]), float(d["y0"])
    xy = d["xy"]
    E = rx0 + xy[:, 0].astype(np.float64) / 100.0
    N = ry0 + xy[:, 1].astype(np.float64) / 100.0
    col = np.clip(np.floor(E - x0), 0, TILE - 1).astype(np.int32)
    row = np.clip(np.floor(y1 - N), 0, TILE - 1).astype(np.int32)
    return rasterise(col, row, d["z"], d["rn"], d["nr"], d["inten"])


def from_las(url, name, x0, y1):
    import laspy
    las_dir = os.path.join(OUT, "las")
    os.makedirs(las_dir, exist_ok=True)
    p = os.path.join(las_dir, name + ".las")
    if not os.path.exists(p):
        log(f"{name}: downloading LAS")
        r = subprocess.run(["curl", "-sSfL", "--retry", "5", "-C", "-", "-o", p + ".part", url])
        if r.returncode:
            raise RuntimeError(f"download failed: {url}")
        os.replace(p + ".part", p)
    las = laspy.read(p)
    cls = np.asarray(las.classification)
    keep = (cls != 2) & ~np.isin(cls, NOISE)
    E = np.asarray(las.x)[keep]; N = np.asarray(las.y)[keep]
    col = np.clip(np.floor(E - x0), 0, TILE - 1).astype(np.int32)
    row = np.clip(np.floor(y1 - N), 0, TILE - 1).astype(np.int32)
    out = rasterise(col, row, np.asarray(las.z)[keep].astype(np.float32), np.asarray(las.return_number)[keep],
                    np.asarray(las.number_of_returns)[keep], np.asarray(las.intensity)[keep])
    del las
    os.remove(p)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    for t in json.load(open(os.path.join(CACHE, "las_index.json")))["tiles"]:
        name = os.path.splitext(t["FILENAME"])[0]
        out = os.path.join(OUT, f"veg_{name}.npz")
        if os.path.exists(out):
            continue
        base = np.load(os.path.join(CACHE, "tiles", name + ".npz"))
        x0, y1 = float(base["x0"]), float(base["y1"])
        assert base["dsm"].shape == (TILE, TILE)
        raw = os.path.join(CACHE, "shells", f"raw_{name}.npz")
        if os.path.exists(raw):
            log(f"{name}: from {os.path.relpath(raw, ROOT)}")
            g = from_raw(raw, x0, y1)
        else:
            g = from_las(t["DIRECT_DL"], name, x0, y1)
        np.savez_compressed(out + ".tmp.npz", x0=x0, y1=y1, **g)
        os.replace(out + ".tmp.npz", out)
        log(f"{name}: nf {int(g['nf'].sum()):,} first returns, multi {int(g['nfm'].sum()):,}, sub {int(g['nsub'].sum()):,}")


if __name__ == "__main__":
    main()
