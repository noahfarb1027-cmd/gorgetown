#!/usr/bin/env python3
"""Gorge Town measured-data pipeline.

Builds, from public LiDAR + Cornell Facilities footprints:
  client/public/campus/buildings.json   footprints in game meters + LiDAR heights
  client/public/campus/terrain.bin      bare-earth heightmap, Float32 LE, 4 m cells
  client/public/campus/terrain.json     grid metadata

Sources
  footprints : data/raw/cu_buildings.geojson (Cornell Facilities "CU Buildings")
  LiDAR      : NYSGPO Central Finger Lakes 2020 (1 m QL2), LAS index MapServer layer 6
               fallback: Tompkins 2008 (layer 42)

Game coordinates (fixed):
  origin lon0=-76.4840 lat0=42.4470, projected to UTM 18N (meters)
  x = easting - E0, z = -(northing - N0)  (north is -z), y = elevation_m - 230

Usage
  python3 scripts/build_campus.py                # download missing tiles, process, build
  python3 scripts/build_campus.py --skip-download # only use cached per-tile rasters

Per-tile 1 m rasters are cached in data/cache/tiles/*.npz; raw LAS tiles are deleted
right after rasterizing (data/cache/las/). Re-running is idempotent.
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.parse
import urllib.request

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from overrides import rename  # noqa: E402  display-name overrides (data/overrides/renames.json)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
CACHE = os.path.join(ROOT, "data", "cache")
LAS_DIR = os.path.join(CACHE, "las")
TILE_DIR = os.path.join(CACHE, "tiles")
OUT = os.path.join(ROOT, "client", "public", "campus")

BBOX = (-76.4995, 42.4355, -76.4600, 42.4600)  # lon/lat
LON0, LAT0, Y_OFFSET = -76.4840, 42.4470, 230.0
INDEX_URL = "https://elevation.its.ny.gov/arcgis/rest/services/LAS_Indexes/MapServer/{layer}/query"
LAYERS = [(6, "NYSGPO Central Finger Lakes 2020"), (42, "Tompkins County 2008")]
CELL = 1.0          # LiDAR raster resolution (m)
TERRAIN_CELL = 4    # terrain output resolution (m)
NOISE = (7, 18)     # ASPRS low / high noise
H_MIN, H_MAX = 2.0, 100.0


def log(*a):
    print(*a, flush=True)


# ---------------------------------------------------------------- projection
def transformers():
    from pyproj import Transformer
    # Footprints are EPSG:4326 as served by ArcGIS; LiDAR is NAD83(2011)/UTM18N (EPSG:6347).
    # Both are projected with the same UTM 18N math (no datum shift), which is how ArcGIS
    # itself relates the two; the footprint/LiDAR registration is verified below.
    fwd = Transformer.from_crs("EPSG:4326", "EPSG:32618", always_xy=True)
    inv = Transformer.from_crs("EPSG:32618", "EPSG:4326", always_xy=True)
    return fwd, inv


# ---------------------------------------------------------------- tile index
def query_index(layer):
    params = {
        "where": "1=1",
        "geometry": ",".join(str(v) for v in BBOX),
        "geometryType": "esriGeometryEnvelope",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "FILENAME,DIRECT_DL",
        "returnGeometry": "false",
        "f": "json",
    }
    url = INDEX_URL.format(layer=layer) + "?" + urllib.parse.urlencode(params)
    with urllib.request.urlopen(url, timeout=60) as r:
        d = json.load(r)
    return [f["attributes"] for f in d.get("features", [])]


def get_index(skip_download):
    path = os.path.join(CACHE, "las_index.json")
    if os.path.exists(path):
        return json.load(open(path))
    if skip_download:
        sys.exit("no cached tile index; run without --skip-download first")
    for layer, name in LAYERS:
        try:
            tiles = query_index(layer)
        except Exception as e:  # noqa
            log(f"index layer {layer} failed: {e}")
            continue
        if tiles:
            d = {"layer": layer, "collection": name, "tiles": tiles}
            os.makedirs(CACHE, exist_ok=True)
            json.dump(d, open(path, "w"), indent=1)
            return d
    sys.exit("no LiDAR tiles found")


# ---------------------------------------------------------------- per-tile raster
def download(url, dest):
    if os.path.exists(dest):
        return
    tmp = dest + ".part"
    for attempt in range(4):
        r = subprocess.run(["curl", "-sSfL", "--retry", "3", "-o", tmp, url])
        if r.returncode == 0:
            os.replace(tmp, dest)
            return
        log(f"  download failed (attempt {attempt + 1}), retrying")
        time.sleep(5)
    raise RuntimeError(f"download failed: {url}")


def rasterize_tile(las_path, out_npz):
    import laspy
    las = laspy.read(las_path)
    h = las.header
    crs = h.parse_crs()
    wkt = crs.to_wkt() if crs is not None else ""
    if "UTM zone 18N" not in wkt or "metre" not in wkt:
        raise RuntimeError(f"unexpected CRS in {las_path}: {wkt[:200]}")
    x0 = np.floor(h.mins[0] / 10) * 10
    y1 = np.ceil(h.maxs[1] / 10) * 10
    w = int(np.ceil((h.maxs[0] - x0) / CELL))
    hgt = int(np.ceil((y1 - h.mins[1]) / CELL))
    X = np.asarray(las.x)
    Y = np.asarray(las.y)
    Z = np.asarray(las.z).astype(np.float32)
    cls = np.asarray(las.classification)
    rn = np.asarray(las.return_number)
    col = np.clip(((X - x0) / CELL).astype(np.int64), 0, w - 1)
    row = np.clip(((y1 - Y) / CELL).astype(np.int64), 0, hgt - 1)  # row 0 = north
    idx = row * w + col
    n = w * hgt

    def agg(mask, fn, init):
        a = np.full(n, init, np.float32)
        fn.at(a, idx[mask], Z[mask])
        a[a == init] = np.nan
        return a.reshape(hgt, w)

    first = (rn == 1) & ~np.isin(cls, NOISE)
    dsm = agg(first, np.maximum, -np.inf)
    dtm = agg(cls == 2, np.minimum, np.inf)
    water = agg(cls == 9, np.minimum, np.inf)
    deck = agg(cls == 17, np.maximum, -np.inf)  # bridge decks
    classes, counts = np.unique(cls, return_counts=True)
    np.savez_compressed(out_npz, x0=x0, y1=y1, cell=CELL, dsm=dsm, dtm=dtm, water=water,
                        deck=deck, crs=wkt, classes=classes, counts=counts,
                        npts=len(Z))
    del las, X, Y, Z


def build_tiles(index, skip_download):
    os.makedirs(TILE_DIR, exist_ok=True)
    os.makedirs(LAS_DIR, exist_ok=True)
    paths = []
    for t in index["tiles"]:
        name = os.path.splitext(t["FILENAME"])[0]
        npz = os.path.join(TILE_DIR, name + ".npz")
        if not os.path.exists(npz):
            if skip_download:
                sys.exit(f"missing cached raster {npz}; run without --skip-download")
            las_path = os.path.join(LAS_DIR, t["FILENAME"])
            log(f"tile {name}: downloading")
            download(t["DIRECT_DL"], las_path)
            log(f"tile {name}: rasterizing")
            rasterize_tile(las_path, npz)
            os.remove(las_path)  # keep disk usage low
        paths.append(npz)
    return paths


# ---------------------------------------------------------------- mosaic
def mosaic(paths):
    tiles = [dict(np.load(p, allow_pickle=False)) for p in paths]
    x0 = min(float(t["x0"]) for t in tiles)
    y1 = max(float(t["y1"]) for t in tiles)
    x1 = max(float(t["x0"]) + t["dsm"].shape[1] * CELL for t in tiles)
    y0 = min(float(t["y1"]) - t["dsm"].shape[0] * CELL for t in tiles)
    W, H = int(round((x1 - x0) / CELL)), int(round((y1 - y0) / CELL))
    M = {k: np.full((H, W), np.nan, np.float32) for k in ("dsm", "dtm", "water", "deck")}
    for t in tiles:
        c = int(round((float(t["x0"]) - x0) / CELL))
        r = int(round((y1 - float(t["y1"])) / CELL))
        h, w = t["dsm"].shape
        for k, fn in (("dsm", np.fmax), ("dtm", np.fmin), ("water", np.fmin), ("deck", np.fmax)):
            sub = M[k][r:r + h, c:c + w]
            sub[...] = fn(sub, t[k])
    info = {"crs": str(tiles[0]["crs"]), "npts": int(sum(int(t["npts"]) for t in tiles))}
    return M, x0, y1, info


def fill_holes(a):
    """Pyramid inpainting: NaN cells get values interpolated from coarser levels."""
    a = a.astype(np.float64)
    mask = np.isfinite(a)
    if mask.all():
        return a.astype(np.float32)
    H, W = a.shape
    Hp, Wp = H + (H % 2), W + (W % 2)
    s = np.zeros((Hp, Wp)); c = np.zeros((Hp, Wp))
    s[:H, :W] = np.where(mask, a, 0); c[:H, :W] = mask
    s2 = s.reshape(Hp // 2, 2, Wp // 2, 2).sum((1, 3))
    c2 = c.reshape(Hp // 2, 2, Wp // 2, 2).sum((1, 3))
    with np.errstate(invalid="ignore", divide="ignore"):
        coarse = s2 / c2
    coarse = fill_holes(coarse).astype(np.float64)
    # bilinear upsample of coarse to fine grid
    from scipy.ndimage import map_coordinates
    rr = (np.arange(H) + 0.5) / 2 - 0.5
    cc = (np.arange(W) + 0.5) / 2 - 0.5
    R, C = np.meshgrid(rr, cc, indexing="ij")
    up = map_coordinates(coarse, [R, C], order=1, mode="nearest")
    return np.where(mask, a, up).astype(np.float32)


def smooth_filled(filled, holes, iters=30):
    """Relax filled cells toward a harmonic surface (Laplace) keeping measured cells fixed."""
    f = filled.astype(np.float64)
    for _ in range(iters):
        p = np.pad(f, 1, mode="edge")
        avg = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4
        f = np.where(holes, avg, f)
    return f.astype(np.float32)


# ---------------------------------------------------------------- buildings
def ring_coords(ring, fwd, E0, N0):
    lon = np.array([p[0] for p in ring]); lat = np.array([p[1] for p in ring])
    e, n = fwd.transform(lon, lat)
    return np.column_stack([e, n])


def to_game_ring(en, E0, N0, ccw):
    pts = []
    for e, n in en:
        p = [round(float(e - E0), 1), round(float(-(n - N0)), 1) + 0.0]
        if not pts or p != pts[-1]:
            pts.append(p)
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts.pop()
    # orientation in (x, north) = (x, -z) plane
    xs = np.array([p[0] for p in pts]); ns = -np.array([p[1] for p in pts])
    area = 0.5 * np.sum(xs * np.roll(ns, -1) - np.roll(xs, -1) * ns)
    if (area > 0) != ccw:
        pts.reverse()
    return pts


def cells_in(geom, x0, y1, shape):
    """Row/col indices of 1 m cells whose centers fall inside geom (UTM)."""
    import shapely
    if geom.is_empty:
        return np.empty(0, int), np.empty(0, int)
    minx, miny, maxx, maxy = geom.bounds
    c0 = max(int(np.floor((minx - x0) / CELL)), 0)
    c1 = min(int(np.ceil((maxx - x0) / CELL)), shape[1])
    r0 = max(int(np.floor((y1 - maxy) / CELL)), 0)
    r1 = min(int(np.ceil((y1 - miny) / CELL)), shape[0])
    if c1 <= c0 or r1 <= r0:
        return np.empty(0, int), np.empty(0, int)
    cc, rr = np.meshgrid(np.arange(c0, c1), np.arange(r0, r1))
    xs = x0 + (cc + 0.5) * CELL
    ys = y1 - (rr + 0.5) * CELL
    m = shapely.contains_xy(geom, xs, ys)
    return rr[m], cc[m]


def vals(a, rc):
    v = a[rc[0], rc[1]]
    return v[np.isfinite(v)]


def registration_check(polys, M, dtm_f, x0, y1):
    """Find integer shift (m) of footprints vs LiDAR that best matches elevated cells."""
    elev = (M["dsm"] - dtm_f) > 2.5
    best = None
    rcs = []
    for g in polys:
        if g.area < 300:
            continue
        rcs.append(cells_in(g, x0, y1, elev.shape))
    rr = np.concatenate([r for r, _ in rcs]); cc = np.concatenate([c for _, c in rcs])
    scores = {}
    for dy in range(-3, 4):
        for dx in range(-3, 4):
            r = np.clip(rr - dy, 0, elev.shape[0] - 1); c = np.clip(cc + dx, 0, elev.shape[1] - 1)
            scores[(dx, dy)] = float(elev[r, c].mean())
    best = max(scores, key=scores.get)
    return best, scores[best], scores[(0, 0)]


def process_buildings(M, dtm_f, x0, y1, fwd, E0, N0):
    import shapely
    from shapely.geometry import shape, Polygon
    gj = json.load(open(os.path.join(RAW, "cu_buildings.geojson")))
    out, flagged, allpolys, dropped = [], [], [], []
    for f in gj["features"]:
        p = f["properties"]
        g = f["geometry"]
        parts = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        for pi, rings in enumerate(parts):
            en_rings = [ring_coords(r, fwd, E0, N0) for r in rings]
            poly = Polygon(en_rings[0], en_rings[1:])
            if not poly.is_valid:
                poly = shapely.make_valid(poly).buffer(0)
            if poly.area < 2.0 or len(en_rings[0]) < 4:
                dropped.append((p["OBJECTID"], p["facil_name"], pi, round(poly.area, 2)))
                continue  # degenerate sliver part of a multipolygon
            allpolys.append(poly)
            kind = p["Map_As_CU"]
            rec = {"id": p["OBJECTID"], "code": p["fac_code"], "name": rename(p["fac_code"], p["facil_name"]), "kind": kind}  # data/overrides/renames.json
            if len(parts) > 1:
                rec["part"] = pi
            inside = cells_in(poly, x0, y1, M["dsm"].shape)
            inner_g = poly.buffer(-0.75)
            inner = cells_in(inner_g, x0, y1, M["dsm"].shape)
            if len(inner[0]) < max(4, 0.3 * len(inside[0])):
                inner = inside
            band = cells_in(poly.buffer(2.5).difference(poly.buffer(-1.0)), x0, y1, M["dsm"].shape)
            flags = []
            if kind == "Bridge":
                d = vals(M["deck"], inside)
                if len(d) < 3:
                    d = vals(M["dsm"], inside); flags.append("deck_from_dsm")
                deck = float(np.median(d)) if len(d) else np.nan
                under = vals(M["dtm"], inside)
                ground = float(np.min(under)) if len(under) else float(np.median(vals(dtm_f, inside)))
                rec["deck"] = round(deck - Y_OFFSET, 1)
                rec["base"] = round(ground - Y_OFFSET, 1)
                rec["h"] = round(deck - ground, 1)
                rec["roofMax"] = round(float(np.percentile(vals(M["dsm"], inside), 99)) - ground, 1) if len(vals(M["dsm"], inside)) else None
            else:
                ds = vals(M["dsm"], inner)
                gr = vals(M["dtm"], band)
                if len(gr) < 3:
                    gr = vals(dtm_f, band); flags.append("ground_interp")
                ground = float(np.median(gr))
                if len(ds) == 0:
                    h = rmax = np.nan; flags.append("no_dsm")
                else:
                    h = float(np.percentile(ds, 90)) - ground
                    rmax = float(np.percentile(ds, 99)) - ground
                if not np.isfinite(h) or h < H_MIN or h > H_MAX:
                    flags.append(f"clamped_from_{h:.1f}" if np.isfinite(h) else "no_height")
                    if np.isfinite(h) and h < H_MIN and poly.area > 200:
                        # big footprint but nothing above ground in 2020 LiDAR: built after the
                        # flight, demolished/underground, or a mis-registered outline
                        flags.append("not_in_2020_lidar")
                    h = float(np.clip(h if np.isfinite(h) else H_MIN, H_MIN, H_MAX))
                rmax = max(float(rmax) if np.isfinite(rmax) else h, h)
                rec["h"] = round(h, 1)
                rec["roofMax"] = round(min(rmax, 150.0), 1)
                rec["base"] = round(ground - Y_OFFSET, 1)
            rec["ring"] = to_game_ring(en_rings[0], E0, N0, ccw=True)
            if len(en_rings) > 1:
                rec["holes"] = [to_game_ring(r, E0, N0, ccw=False) for r in en_rings[1:]]
            if flags:
                rec["flags"] = flags
                flagged.append((rec["id"], rec["name"], flags))
            out.append(rec)
    return out, flagged, allpolys, dropped


# ---------------------------------------------------------------- terrain
def build_terrain(dtm_f, x0, y1, fwd, E0, N0):
    # campus bbox in UTM + margin, extended north/west to reach the Cayuga lake shore
    lons = [BBOX[0], BBOX[2], BBOX[0], BBOX[2]]; lats = [BBOX[1], BBOX[1], BBOX[3], BBOX[3]]
    e, n = fwd.transform(lons, lats)
    c = TERRAIN_CELL
    emin = np.floor((min(e) - 150) / c) * c
    emax = np.ceil((max(e) + 150) / c) * c
    nmin = np.floor((min(n) - 150) / c) * c
    nmax = np.ceil((max(n) + 600) / c) * c  # north to the lake shore at the inlet
    H, W = dtm_f.shape
    emin = max(emin, x0); emax = min(emax, x0 + W * CELL)
    nmax = min(nmax, y1); nmin = max(nmin, y1 - H * CELL)
    c0 = int(round((emin - x0) / CELL)); c1 = int(round((emax - x0) / CELL))
    r0 = int(round((y1 - nmax) / CELL)); r1 = int(round((y1 - nmin) / CELL))
    k = int(c / CELL)
    sub = dtm_f[r0:r1, c0:c1]
    rows, cols = sub.shape[0] // k, sub.shape[1] // k
    sub = sub[:rows * k, :cols * k]
    grid = sub.reshape(rows, k, cols, k).mean((1, 3)) - Y_OFFSET
    meta = {
        "cols": cols, "rows": rows, "cellSize": c,
        "minX": round(float(emin + c / 2 - E0), 3),
        "minZ": round(float(-((nmax - c / 2) - N0)), 3),
    }
    return grid.astype("<f4"), meta


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--skip-download", action="store_true",
                    help="use only cached tile index + per-tile rasters (no network)")
    args = ap.parse_args()

    fwd, _ = transformers()
    E0, N0 = fwd.transform(LON0, LAT0)
    log(f"origin UTM18N E={E0:.3f} N={N0:.3f}")

    index = get_index(args.skip_download)
    log(f"LiDAR: {index['collection']} (layer {index['layer']}), {len(index['tiles'])} tiles")
    paths = build_tiles(index, args.skip_download)
    M, x0, y1, info = mosaic(paths)
    log(f"mosaic {M['dsm'].shape[1]}x{M['dsm'].shape[0]} m at E{x0} N{y1}, {info['npts']:,} pts")
    log(f"CRS: {info['crs'][:90]}...")

    # bare earth: ground class 2, plus water surface where no ground, then hole filling
    dtm = np.where(np.isfinite(M["dtm"]), M["dtm"], M["water"])
    holes = ~np.isfinite(dtm)
    log(f"DTM holes {holes.mean() * 100:.1f}% -> filling")
    dtm_f = smooth_filled(fill_holes(dtm), holes)

    bldgs, flagged, polys, dropped = process_buildings(M, dtm_f, x0, y1, fwd, E0, N0)
    shift, s_best, s0 = registration_check(polys, M, dtm_f, x0, y1)
    log(f"registration: best shift dx,dy={shift} m (elevated frac {s_best:.3f} vs {s0:.3f} at 0,0)")

    os.makedirs(OUT, exist_ok=True)
    doc = {
        "origin": {"lon": LON0, "lat": LAT0, "yOffset": Y_OFFSET},
        "source": ("Footprints: Cornell Facilities GIS 'CU Buildings' FeatureServer; heights: "
                   f"{index['collection']} LiDAR (NYS GIS, 1 m DSM first returns / DTM class 2), "
                   "h = p90(DSM in footprint) - median(DTM around edge); projected via UTM 18N"),
        "buildings": bldgs,
    }
    with open(os.path.join(OUT, "buildings.json"), "w") as fh:
        json.dump(doc, fh, separators=(",", ":"), ensure_ascii=False)

    grid, meta = build_terrain(dtm_f, x0, y1, fwd, E0, N0)
    grid.tofile(os.path.join(OUT, "terrain.bin"))
    with open(os.path.join(OUT, "terrain.json"), "w") as fh:
        json.dump(meta, fh)
    log(f"terrain {meta} y range {grid.min():.1f}..{grid.max():.1f}")

    log(f"{len(bldgs)} building parts, {len(flagged)} flagged")
    for fl in flagged:
        log("  flag", fl)
    log(f"dropped {len(dropped)} degenerate multipolygon parts (<2 m2): {dropped}")


if __name__ == "__main__":
    main()
