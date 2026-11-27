#!/usr/bin/env python3
"""Gorge Town distant backdrop: far terrain, Cayuga Lake, and aerial mosaics.

Outputs (all under client/public/campus/):
  backdrop/terrain.bin + .json   24 km square centred on the origin, 30 m nodes (801 x 801), Float32 LE row-major,
                                 row 0 = north, col 0 = west, value = game y (NAVD88 m - 230). Lake nodes are lowered
                                 by LAKE_DROP so a water plane at `lakeLevel` sits cleanly above the bed.
  backdrop/lake.json             Cayuga Lake surface polygon(s) inside the square (water.json-style records).
  backdrop/ortho.jpg + .json     aerial mosaic of the same square, 4096 x 4096.
  backdrop/preview_hillshade.png sanity preview (shaded relief, lake tinted, playable extent drawn).
  ortho/campus.jpg + .json       aerial mosaic of the playable extent at 1 m/px.
  ortho/central.jpg + .json      aerial mosaic of central campus at 0.4 m/px (in-game map zoom).

Sources (see data/raw/SOURCES.backdrop.md):
  elevation  USGS 3DEP dynamic ImageServer (fallback: NYS ITS Latest_DEM ImageServer), metres NAVD88
  imagery    NYS ITS "Latest New York State Orthoimagery" MapServer (Tompkins County = 2023 layer)

Game coords: x = E - 377961.29, z = -(N - 4700474.84), y = elevation - 230, where E/N are NAD83 / UTM 18N
(EPSG:26918) as used by the campus LiDAR. Requests use bboxSR=26918: on the elevation servers bboxSR=32618 applies a
~1 m NAD83->WGS84 northing shift relative to the campus terrain; the ortho server returns identical pixels for both.

Usage
  python3 scripts/backdrop_build.py                 # everything (downloads are cached in data/cache/backdrop/)
  python3 scripts/backdrop_build.py terrain preview # only some steps: terrain | preview | ortho | campus | central
  python3 scripts/backdrop_build.py --force ...     # ignore the download cache
Dependencies: numpy, scipy, Pillow, shapely. Uses at most 2 download threads.
"""
import io
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "cache", "backdrop")
OUT = os.path.join(ROOT, "client", "public", "campus")
OUT_BD = os.path.join(OUT, "backdrop")
OUT_OR = os.path.join(OUT, "ortho")

UA = "GorgeTownBackdrop/0.1 (student game project; terrain/imagery build)"
E0, N0, Y0 = 377961.29, 4700474.84, 230.0
SR = 26918                      # NAD83 / UTM 18N — the frame the campus LiDAR (and so the game grid) lives in
THREADS = 2

HALF = 12000.0                  # backdrop square: x, z in [-HALF, HALF]
CELL = 30.0                     # backdrop node spacing (m)
SUB = 3                         # DEM is fetched at CELL/SUB (10 m) and block-averaged SUB x SUB onto the nodes
LAKE_DROP = 6.0                 # lake nodes are stored this far below lakeLevel
SHORE_MIN = 0.5                 # non-lake nodes are kept at least this far above lakeLevel
LAKE_TOL = 0.10                 # |elev - lake level| tolerance for the hydro-flattened lake surface (m)

DEM_SERVICES = [
    ("usgs3dep", "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer"),
    ("nysdem", "https://elevation.its.ny.gov/arcgis/rest/services/Latest_DEM/ImageServer"),
]
ORTHO_SERVICE = "https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer"

# Playable extent = existing campus terrain grid (900 x 872 nodes at 4 m).
CAMPUS = dict(minX=-1447.294, minZ=-2023.158, maxX=-1447.294 + 899 * 4, maxZ=-2023.158 + 871 * 4)
CENTRAL = dict(minX=-700.0, minZ=-1100.0, maxX=900.0, maxZ=700.0)

# name -> (bounds, out width, out height, supersample, jpeg quality, output path stem)
MOSAICS = {
    "ortho": (dict(minX=-HALF, minZ=-HALF, maxX=HALF, maxZ=HALF), 4096, 4096, 2, 82, os.path.join(OUT_BD, "ortho")),
    "campus": (CAMPUS, 3596, 3484, 2, 85, os.path.join(OUT_OR, "campus")),
    "central": (CENTRAL, 4000, 4500, 2, 85, os.path.join(OUT_OR, "central")),
}
TILE_MAX = 2048                 # core tile size requested from the ortho server (px)
TILE_OV = 32                    # overlap into the previous tile, used to measure and feather seams (px)
SEAM_FIX = 0.75                 # mean overlap difference (8-bit levels) above which per-tile offsets are applied

FORCE = False


def log(*a):
    print(*a, flush=True)


# ------------------------------------------------------------------ http
def _open(url, timeout=300):
    """urllib through the sandbox proxy (same recipe as scripts/ref_tools.py), with retries."""
    ca = "/root/.ccr/ca-bundle.crt"
    ctx = ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    handlers = [urllib.request.HTTPSHandler(context=ctx)]
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"https": proxy, "http": proxy}))
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    last = None
    for attempt in range(5):
        try:
            return urllib.request.build_opener(*handlers).open(req, timeout=timeout).read()
        except urllib.error.HTTPError as e:
            last = e
            if e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            last = e
        time.sleep(4 * (attempt + 1) ** 2)
    raise last


def _atomic_write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".part"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)


def _write_json(path, obj):
    _atomic_write(path, (json.dumps(obj, separators=(",", ":")) + "\n").encode())


# ------------------------------------------------------------------ elevation
def _dem_tile(svc_url, x0, z0, w, h, px):
    """Elevation raster whose pixel (r, c) centre is at game (x0 + c*px, z0 + r*px). Returns float32 metres."""
    bbox = f"{E0 + x0 - px / 2},{N0 - (z0 + (h - 1) * px) - px / 2},{E0 + x0 + (w - 1) * px + px / 2},{N0 - z0 + px / 2}"
    url = svc_url + "/exportImage?" + urllib.parse.urlencode({
        "bbox": bbox, "bboxSR": SR, "imageSR": SR, "size": f"{w},{h}", "format": "tiff", "pixelType": "F32",
        "interpolation": "RSP_BilinearInterpolation", "f": "image"})
    return _open(url)


def _read_dem(data, w, h):
    im = Image.open(io.BytesIO(data))
    a = np.asarray(im, dtype=np.float32)
    if a.shape != (h, w):
        raise ValueError(f"DEM tile shape {a.shape}, expected {(h, w)}")
    if not np.isfinite(a).all() or a.min() < -100 or a.max() > 2000:
        raise ValueError(f"DEM tile has nodata / implausible values ({a.min()}..{a.max()})")
    return a


def fetch_dem():
    """10 m bare-earth DEM of the backdrop square (+ half a node of margin). Row 0 = north.
    Pixel (r, c) centre = game (x, z) = (-HALF - px + c*px, -HALF - px + r*px), px = CELL/SUB."""
    px = CELL / SUB
    nodes = int(round(2 * HALF / CELL)) + 1          # 801
    n = nodes * SUB                                  # 2403
    start = -HALF - px * (SUB - 1) / 2               # centre of the first fine pixel (-12010)
    nt = 3
    edges = [round(i * n / nt) for i in range(nt + 1)]
    dem = np.zeros((n, n), np.float32)
    src_used = set()

    def one(job):
        j, i = job
        c0, c1, r0, r1 = edges[i], edges[i + 1], edges[j], edges[j + 1]
        w, h = c1 - c0, r1 - r0
        err = None
        for name, url in DEM_SERVICES:
            path = os.path.join(CACHE, "dem", f"{name}_{px:g}m_{j}_{i}.tif")
            try:
                if os.path.exists(path) and not FORCE:
                    return job, name, _read_dem(open(path, "rb").read(), w, h)
                t = time.time()
                data = _dem_tile(url, start + c0 * px, start + r0 * px, w, h, px)
                a = _read_dem(data, w, h)
                _atomic_write(path, data)
                log(f"  dem tile {j},{i} from {name}: {len(data) / 1e6:.1f} MB in {time.time() - t:.0f} s")
                return job, name, a
            except Exception as e:  # try the next service
                err = e
                log(f"  dem tile {j},{i} from {name} failed: {e}")
        raise err

    with ThreadPoolExecutor(THREADS) as ex:
        for (j, i), name, a in ex.map(one, [(j, i) for j in range(nt) for i in range(nt)]):
            dem[edges[j]:edges[j + 1], edges[i]:edges[i + 1]] = a
            src_used.add(name)
    return dem, start, px, sorted(src_used)


def find_lake(dem):
    """Cayuga Lake in a hydro-flattened DEM: the largest connected flat region at the modal low elevation."""
    from scipy import ndimage
    lo = dem[dem < dem.min() + 3.0]
    bins = np.arange(np.floor(dem.min() * 100) / 100 - 0.005, dem.min() + 3.0, 0.01)
    hist, edges = np.histogram(lo, bins=bins)
    mode = edges[hist.argmax()] + 0.005
    level = float(np.median(lo[np.abs(lo - mode) < 0.03]))
    flat = np.abs(dem - level) <= LAKE_TOL
    lab, _ = ndimage.label(flat)
    sizes = np.bincount(lab.ravel())
    sizes[0] = 0
    mask = lab == sizes.argmax()
    holes, _ = ndimage.label(~mask)                  # fill specks (< 0.5 ha) inside the lake
    hs = np.bincount(holes.ravel())
    mask |= np.isin(holes, np.nonzero(hs < 0.5e4 / (CELL / SUB) ** 2)[0])
    return level, mask


def lake_polygons(mask, start, px):
    """Simplified [x, z] rings of the lake mask, clipped to the backdrop square."""
    from scipy import ndimage
    from shapely.geometry import box
    from shapely.ops import unary_union
    # Soften the 10 m staircase: blur, upsample 2x, re-threshold, then Douglas-Peucker.
    f = ndimage.gaussian_filter(mask.astype(np.float32), 0.8)
    up = ndimage.zoom(f, 2, order=1, mode="nearest", grid_mode=True) > 0.5
    q = px / 2
    edge = start - px / 2                            # outer edge of the first fine pixel
    boxes = []
    for r in range(up.shape[0]):
        row = up[r]
        if not row.any():
            continue
        d = np.diff(np.concatenate(([0], row.view(np.int8), [0])))
        for a, b in zip(np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]):
            boxes.append(box(edge + a * q, edge + r * q, edge + b * q, edge + (r + 1) * q))
    geom = unary_union(boxes).simplify(6.0, preserve_topology=True).buffer(0)
    geom = geom.intersection(box(-HALF, -HALF, HALF, HALF))
    polys = [g for g in getattr(geom, "geoms", [geom]) if g.geom_type == "Polygon" and g.area >= 1e4]
    polys.sort(key=lambda g: -g.area)

    def ring(coords):
        pts = [[round(x, 1), round(z, 1)] for x, z in coords]
        return pts[:-1] if pts[0] == pts[-1] else pts

    out = []
    for g in polys:
        rec = {"ring": ring(g.exterior.coords), "area": round(g.area)}
        holes = [ring(h.coords) for h in g.interiors if abs(_ring_area(h.coords)) >= 0.5e4]
        if holes:
            rec["holes"] = holes
        out.append(rec)
    return out


def _ring_area(coords):
    c = np.asarray(coords, dtype=np.float64)
    return 0.5 * float(np.sum(c[:-1, 0] * c[1:, 1] - c[1:, 0] * c[:-1, 1]))


# ------------------------------------------------------------------ grid helpers
def load_grid(stem):
    m = json.load(open(stem + ".json"))
    a = np.fromfile(stem + ".bin", dtype="<f4").reshape(m["rows"], m["cols"])
    return m, a


def height_at(m, a, x, z):
    """Surface height per docs/WORLD_FORMAT.md: each cell split along its SW->NE diagonal. x, z are arrays."""
    cs = m["cellSize"]
    fx = np.clip((np.asarray(x, np.float64) - m["minX"]) / cs, 0, m["cols"] - 1 - 1e-9)
    fz = np.clip((np.asarray(z, np.float64) - m["minZ"]) / cs, 0, m["rows"] - 1 - 1e-9)
    c = np.floor(fx).astype(int)
    r = np.floor(fz).astype(int)
    u, v = fx - c, fz - r
    nw, ne, sw, se = a[r, c], a[r, c + 1], a[r + 1, c], a[r + 1, c + 1]
    upper = nw + u * (ne - nw) + v * (sw - nw)
    lower = se + (1 - u) * (sw - se) + (1 - v) * (ne - se)
    return np.where(u + v <= 1, upper, lower)


def _stats(d):
    d = np.asarray(d, np.float64)
    ad = np.abs(d)
    return {"n": int(d.size), "mean": round(float(d.mean()), 3), "median": round(float(np.median(d)), 3),
            "std": round(float(d.std()), 3), "rmse": round(float(np.sqrt((d ** 2).mean())), 3),
            "p50abs": round(float(np.percentile(ad, 50)), 3), "p90abs": round(float(np.percentile(ad, 90)), 3),
            "p95abs": round(float(np.percentile(ad, 95)), 3), "maxabs": round(float(ad.max()), 2)}


def agreement(bd_meta, bd_raw, bd_final, lake30):
    """Backdrop vs campus terrain where they overlap (campus minus backdrop would be the negative of these)."""
    cm, ca = load_grid(os.path.join(OUT, "terrain"))
    cx0, cz0 = cm["minX"], cm["minZ"]
    cx1, cz1 = cx0 + (cm["cols"] - 1) * cm["cellSize"], cz0 + (cm["rows"] - 1) * cm["cellSize"]
    xs = bd_meta["minX"] + np.arange(bd_meta["cols"]) * CELL
    zs = bd_meta["minZ"] + np.arange(bd_meta["rows"]) * CELL
    ci = np.nonzero((xs >= cx0 + CELL / 2) & (xs <= cx1 - CELL / 2))[0]
    ri = np.nonzero((zs >= cz0 + CELL / 2) & (zs <= cz1 - CELL / 2))[0]
    X, Z = np.meshgrid(xs[ci], zs[ri])
    sub = bd_raw[np.ix_(ri, ci)]
    lake = lake30[np.ix_(ri, ci)]
    # campus heights averaged over each node's 30 m footprint (same footprint the backdrop node averages)
    offs = (np.arange(6) - 2.5) * (CELL / 6)
    acc = np.zeros_like(X)
    for dz in offs:
        for dx in offs:
            acc += height_at(cm, ca, X + dx, Z + dz)
    camp_mean = acc / 36
    camp_pt = height_at(cm, ca, X, Z)
    res = {
        "note": "differences are backdrop minus campus terrain, metres",
        "nodes_in_extent": int(X.size), "lake_nodes_in_extent": int(lake.sum()),
        "node_vs_campus_30m_mean": _stats((sub - camp_mean)[~lake]),
        "node_vs_campus_point": _stats((sub - camp_pt)[~lake]),
    }
    # along the edge of the playable extent, where the two meshes meet: shipped backdrop surface vs campus surface
    t = np.arange(0, 1.0000001, 4.0 / (cx1 - cx0))
    ex = cx0 + t * (cx1 - cx0)
    t = np.arange(0, 1.0000001, 4.0 / (cz1 - cz0))
    ez = cz0 + t * (cz1 - cz0)
    px = np.concatenate([ex, ex, np.full_like(ez, cx0), np.full_like(ez, cx1)])
    pz = np.concatenate([np.full_like(ex, cz0), np.full_like(ex, cz1), ez, ez])
    d_edge = height_at(bd_meta, bd_final, px, pz) - height_at(cm, ca, px, pz)
    res["extent_perimeter_surface"] = _stats(d_edge)
    res["extent_perimeter_by_side"] = {
        "north": _stats(d_edge[:ex.size]), "south": _stats(d_edge[ex.size:2 * ex.size]),
        "west": _stats(d_edge[2 * ex.size:2 * ex.size + ez.size]), "east": _stats(d_edge[2 * ex.size + ez.size:])}
    return res


# ------------------------------------------------------------------ terrain step
def build_terrain():
    log("terrain: fetching 10 m DEM")
    dem, start, px, srcs = fetch_dem()
    n = dem.shape[0] // SUB
    level, mask = find_lake(dem)
    log(f"  lake level {level:.3f} m NAVD88 (game y {level - Y0:.3f}), {mask.sum() * px * px / 1e6:.2f} km2 in square")

    elev = dem.reshape(n, SUB, n, SUB).mean((1, 3), dtype=np.float64)
    frac = mask.reshape(n, SUB, n, SUB).mean((1, 3))
    lake30 = frac >= 7 / 9 - 1e-6
    y_raw = (elev - Y0).astype(np.float32)
    lake_y = level - Y0
    y = np.where(lake30, lake_y - LAKE_DROP, np.maximum(y_raw, lake_y + SHORE_MIN)).astype("<f4")
    raised = int(((y_raw < lake_y + SHORE_MIN) & ~lake30).sum())

    meta = {"cols": n, "rows": n, "cellSize": CELL, "minX": -HALF, "minZ": -HALF,
            "lakeLevel": round(lake_y, 3), "lakeDrop": LAKE_DROP, "shoreMin": SHORE_MIN,
            "minY": round(float(y.min()), 2), "maxY": round(float(y.max()), 2),
            "lakeNodes": int(lake30.sum()),
            "source": "USGS 3DEP bare-earth DEM (10 m samples block-averaged to 30 m), NAVD88 m - 230"
                      if srcs == ["usgs3dep"] else "DEM services: " + ", ".join(srcs)}
    os.makedirs(OUT_BD, exist_ok=True)
    _atomic_write(os.path.join(OUT_BD, "terrain.bin"), y.tobytes())
    _write_json(os.path.join(OUT_BD, "terrain.json"), meta)

    polys = lake_polygons(mask, start, px)
    lake = [{"name": "Cayuga Lake", "kind": "lake", "ring": p["ring"], **({"holes": p["holes"]} if "holes" in p else {}),
             "y": round(lake_y, 3)} for p in polys]
    _write_json(os.path.join(OUT_BD, "lake.json"), lake)
    log(f"  lake.json: {len(lake)} polygon(s), {[len(p['ring']) for p in polys]} vertices, "
        f"areas {[round(p['area'] / 1e6, 2) for p in polys]} km2, holes {[len(p.get('holes', [])) for p in polys]}")
    log(f"  terrain: {n}x{n} nodes, y {y.min():.1f}..{y.max():.1f}, {int(lake30.sum())} lake nodes lowered, "
        f"{raised} shore nodes lifted to lakeLevel+{SHORE_MIN}")

    agr = agreement(meta, y_raw, y, lake30)
    agr["lake_level_navd88_m"] = round(level, 3)
    agr["dem_sources"] = srcs
    _write_json(os.path.join(CACHE, "agreement.json"), agr)
    for k in ("node_vs_campus_30m_mean", "node_vs_campus_point", "extent_perimeter_surface"):
        log(f"  agreement {k}: {agr[k]}")
    np.save(os.path.join(CACHE, "lake30.npy"), lake30)
    return meta


# ------------------------------------------------------------------ preview
def build_preview():
    meta, y = load_grid(os.path.join(OUT_BD, "terrain"))
    lake_y = meta["lakeLevel"]
    lake = y < lake_y - 1.0
    surf = np.where(lake, lake_y, y).astype(np.float64)
    ex = 3.0                                          # vertical exaggeration for readability
    dzdx = np.gradient(surf, CELL, axis=1) * ex       # +east
    dzdn = -np.gradient(surf, CELL, axis=0) * ex      # +north (rows run south)
    norm = np.sqrt(dzdx ** 2 + dzdn ** 2 + 1)
    az, alt = np.radians(315), np.radians(45)
    lx, ly, lz = np.cos(alt) * np.sin(az), np.cos(alt) * np.cos(az), np.sin(alt)
    shade = np.clip((-dzdx * lx - dzdn * ly + lz) / norm, 0, 1)
    shade = 0.25 + 0.75 * shade / np.sin(alt) * 0.8
    t = np.clip((surf - lake_y) / (meta["maxY"] - lake_y), 0, 1)
    stops = np.array([[0.0, 126, 150, 104], [0.25, 168, 176, 122], [0.55, 196, 180, 140], [0.8, 214, 204, 180], [1.0, 240, 238, 232]])
    rgb = np.stack([np.interp(t, stops[:, 0], stops[:, k]) for k in (1, 2, 3)], -1) * shade[..., None]
    rgb[lake] = (58, 110, 168)
    im = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).resize((1000, 1000), Image.LANCZOS)
    d = ImageDraw.Draw(im)
    s = 1000 / (2 * HALF)

    def P(x, z):
        return ((x + HALF) * s, (z + HALF) * s)

    # elevation contours every 100 m of real elevation would be nice; keep it simple: extent, origin, labels
    d.rectangle([P(CAMPUS["minX"], CAMPUS["minZ"]), P(CAMPUS["maxX"], CAMPUS["maxZ"])], outline=(200, 30, 30), width=2)
    ox, oz = P(0, 0)
    d.line([ox - 6, oz, ox + 6, oz], fill=(200, 30, 30), width=1)
    d.line([ox, oz - 6, ox, oz + 6], fill=(200, 30, 30), width=1)
    d.text((P(CAMPUS["minX"], CAMPUS["minZ"])[0], P(0, CAMPUS["minZ"])[1] - 13), "playable extent", fill=(160, 20, 20))
    # Approximate landmark positions (from lon/lat, +-100 m), for orientation only.
    for label, x, z in (("Ithaca Commons", -1035, 820), ("West Hill", -4300, 300), ("South Hill", 600, 2600)):
        px_, pz_ = P(x, z)
        d.ellipse([px_ - 2, pz_ - 2, px_ + 2, pz_ + 2], fill=(20, 20, 20))
        d.text((px_ + 5, pz_ - 5), label, fill=(20, 20, 20))
    try:
        lk = json.load(open(os.path.join(OUT_BD, "lake.json")))
        for rec in lk:
            d.line([P(*p) for p in rec["ring"]] + [P(*rec["ring"][0])], fill=(20, 50, 110), width=1)
        r0 = np.array(lk[0]["ring"])
        d.text(P(float(np.median(r0[:, 0])) - 800, float(np.median(r0[:, 1]))), "Cayuga Lake", fill=(255, 255, 255))
    except (OSError, IndexError, KeyError):
        pass
    d.line([40, 960, 40 + 5000 * s, 960], fill=(20, 20, 20), width=3)
    d.text((40, 943), "5 km", fill=(20, 20, 20))
    d.line([960, 70, 960, 30], fill=(20, 20, 20), width=3)
    d.polygon([(960, 22), (954, 36), (966, 36)], fill=(20, 20, 20))
    d.text((956, 74), "N", fill=(20, 20, 20))
    title = (f"backdrop terrain 24 km, 30 m nodes; lake y={lake_y:.2f} (elev {lake_y + Y0:.2f} m); "
             f"y range {meta['minY']:.0f}..{meta['maxY']:.0f}")
    d.rectangle([300, 972, 300 + d.textlength(title) + 12, 992], fill=(244, 240, 228))
    d.text((306, 976), title, fill=(20, 20, 20))
    im.save(os.path.join(OUT_BD, "preview_hillshade.png"), optimize=True)
    log("preview: backdrop/preview_hillshade.png")


# ------------------------------------------------------------------ imagery
def _ortho_tile(x0, z0, x1, z1, w, h):
    bbox = f"{E0 + x0},{N0 - z1},{E0 + x1},{N0 - z0}"
    url = ORTHO_SERVICE + "/export?" + urllib.parse.urlencode({
        "bbox": bbox, "bboxSR": SR, "imageSR": SR, "size": f"{w},{h}", "format": "png24", "f": "image"})
    return _open(url)


def _splits(n):
    k = -(-n // TILE_MAX)
    return [round(i * n / k) for i in range(k + 1)]


def build_mosaic(name):
    b, W, H, ss, quality, stem = MOSAICS[name]
    FW, FH = W * ss, H * ss
    mx, mz = (b["maxX"] - b["minX"]) / FW, (b["maxZ"] - b["minZ"]) / FH
    xe, ye = _splits(FW), _splits(FH)
    jobs = []
    for j in range(len(ye) - 1):
        for i in range(len(xe) - 1):
            px0 = xe[i] - (TILE_OV if i else 0)       # tiles overlap the previous column / row by TILE_OV px
            py0 = ye[j] - (TILE_OV if j else 0)
            jobs.append((j, i, px0, py0, xe[i + 1], ye[j + 1]))
    log(f"{name}: {FW}x{FH} px at {mx:.3f} m/px in {len(jobs)} tiles -> {W}x{H}")
    tdir = os.path.join(CACHE, name)

    def path(j, i):
        return os.path.join(tdir, f"t_{j}_{i}.jpg")

    def fetch(job):
        j, i, px0, py0, px1, py1 = job
        p = path(j, i)
        w, h = px1 - px0, py1 - py0
        if os.path.exists(p) and not FORCE:
            with Image.open(p) as im:
                if im.size == (w, h):
                    return
        t = time.time()
        data = _ortho_tile(b["minX"] + px0 * mx, b["minZ"] + py0 * mz, b["minX"] + px1 * mx, b["minZ"] + py1 * mz, w, h)
        im = Image.open(io.BytesIO(data)).convert("RGB")
        if im.size != (w, h):
            raise ValueError(f"{name} tile {j},{i}: got {im.size}, expected {(w, h)}")
        a = np.asarray(im)
        blank = float(((a.min(-1) == 255) | (a.max(-1) == 0)).mean())
        if blank > 0.02:
            raise ValueError(f"{name} tile {j},{i}: {blank:.1%} blank pixels (no coverage / server error?)")
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=95, subsampling=0)   # near-lossless cache copy of the server PNG
        _atomic_write(p, buf.getvalue())
        log(f"  {name} tile {j},{i} {w}x{h}: {len(data) / 1e6:.1f} MB in {time.time() - t:.0f} s")

    with ThreadPoolExecutor(THREADS) as ex:
        list(ex.map(fetch, jobs))

    def load(j, i):
        return np.asarray(Image.open(path(j, i)).convert("RGB"))

    # Pass 1 — seam check: mean colour difference of each tile against its left / upper neighbour in the overlap.
    nx, ny = len(xe) - 1, len(ye) - 1
    strips = {}
    for j, i, px0, py0, px1, py1 in jobs:
        t = load(j, i).astype(np.float32)
        ox, oy = xe[i] - px0, ye[j] - py0             # overlap widths actually present (0 or TILE_OV)
        strips[(j, i)] = {"L": t[oy:, :ox].mean((0, 1)) if ox else None, "T": t[:oy, ox:].mean((0, 1)) if oy else None,
                          "R": t[oy:, -TILE_OV:].mean((0, 1)), "B": t[-TILE_OV:, ox:].mean((0, 1))}
    pairs = []
    for (j, i), s in strips.items():
        if s["L"] is not None:
            pairs.append(((j, i), (j, i - 1), s["L"] - strips[(j, i - 1)]["R"]))
        if s["T"] is not None:
            pairs.append(((j, i), (j - 1, i), s["T"] - strips[(j - 1, i)]["B"]))
    seam = max((float(np.abs(d).max()) for _, _, d in pairs), default=0.0)
    offsets = {k: np.zeros(3, np.float32) for k in strips}
    if seam > SEAM_FIX:                               # least-squares per-tile RGB offsets that cancel the differences
        idx = {k: n for n, k in enumerate(strips)}
        A = np.zeros((len(pairs) + 1, len(idx)))
        rhs = np.zeros((len(pairs) + 1, 3))
        for n, (a_, b_, d) in enumerate(pairs):
            A[n, idx[a_]], A[n, idx[b_]], rhs[n] = 1, -1, -d
        A[-1, :] = 1
        sol = np.linalg.lstsq(A, rhs, rcond=None)[0]
        offsets = {k: sol[n].astype(np.float32) for k, n in idx.items()}
        log(f"  seam max mean diff {seam:.2f} levels -> applying per-tile offsets (max |offset| {np.abs(sol).max():.2f})")
    else:
        log(f"  seam max mean diff {seam:.2f} levels over {len(pairs)} tile joins -> no colour correction needed")

    # Pass 2 — compose with a linear feather across each overlap.
    full = np.zeros((FH, FW, 3), np.uint8)
    ramp = (np.arange(TILE_OV, dtype=np.float32) + 0.5) / TILE_OV
    for j, i, px0, py0, px1, py1 in jobs:
        t = load(j, i)
        if np.abs(offsets[(j, i)]).max() > 0:
            t = np.clip(t.astype(np.float32) + offsets[(j, i)], 0, 255).astype(np.uint8)
        ox, oy = xe[i] - px0, ye[j] - py0
        full[ye[j]:py1, xe[i]:px1] = t[oy:, ox:]
        if ox:                                        # left overlap column band (including the corner)
            wgt = ramp[None, :, None] * (np.concatenate([ramp, np.ones(py1 - ye[j], np.float32)])[:, None, None] if oy else 1)
            reg = full[py0:py1, px0:xe[i]].astype(np.float32)
            full[py0:py1, px0:xe[i]] = (reg + (t[:, :ox] - reg) * wgt + 0.5).astype(np.uint8)
        if oy:                                        # top overlap row band (right of the corner)
            reg = full[py0:ye[j], xe[i]:px1].astype(np.float32)
            full[py0:ye[j], xe[i]:px1] = (reg + (t[:oy, ox:] - reg) * ramp[:, None, None] + 0.5).astype(np.uint8)
    im = Image.fromarray(full)
    del full
    if ss > 1:
        im = im.reduce(ss)                            # box filter = clean anti-aliased downsample
    assert im.size == (W, H)
    os.makedirs(os.path.dirname(stem), exist_ok=True)
    im.save(stem + ".jpg", "JPEG", quality=quality, optimize=True, progressive=True)
    _write_json(stem + ".json", {"minX": b["minX"], "minZ": b["minZ"], "maxX": round(b["maxX"], 3), "maxZ": round(b["maxZ"], 3),
                                 "width": W, "height": H, "metersPerPixel": round((b["maxX"] - b["minX"]) / W, 4),
                                 "source": "NYS ITS Geospatial Services orthoimagery (Latest MapServer; Tompkins Co. 2023)"})
    os.makedirs(os.path.join(CACHE, "previews"), exist_ok=True)
    pv = im.copy()
    pv.thumbnail((1024, 1024), Image.LANCZOS)
    pv.save(os.path.join(CACHE, "previews", name + ".jpg"), quality=88)
    log(f"  wrote {os.path.relpath(stem, ROOT)}.jpg ({os.path.getsize(stem + '.jpg') / 1e6:.2f} MB)")
    return seam


# ------------------------------------------------------------------ main
def main(argv):
    global FORCE
    FORCE = "--force" in argv
    steps = [a for a in argv if not a.startswith("--")] or ["terrain", "preview", "ortho", "campus", "central"]
    bad = [s for s in steps if s not in ("terrain", "preview", "ortho", "campus", "central")]
    if bad:
        sys.exit(__doc__)
    os.makedirs(CACHE, exist_ok=True)
    t0 = time.time()
    seams = {}
    for s in steps:
        if s == "terrain":
            build_terrain()
        elif s == "preview":
            build_preview()
        else:
            seams[s] = round(build_mosaic(s), 3)
    if seams:
        p = os.path.join(CACHE, "seams.json")
        old = json.load(open(p)) if os.path.exists(p) else {}
        old.update(seams)
        _write_json(p, old)
    log(f"done in {time.time() - t0:.0f} s")


if __name__ == "__main__":
    main(sys.argv[1:])
