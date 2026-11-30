#!/usr/bin/env python3
"""Shared helpers for the shells pipeline (scripts/shells_*.py): coordinates, footprints, terrain, LiDAR point store."""
import json
import os

import numpy as np

from overrides import rename  # display-name overrides (data/overrides/renames.json); scripts/ is on sys.path

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw")
CACHE = os.path.join(ROOT, "data", "cache")
SH = os.path.join(CACHE, "shells")
OUT = os.path.join(ROOT, "client", "public", "campus")

LON0, LAT0, Y_OFFSET = -76.4840, 42.4470, 230.0
E0, N0 = 377961.29, 4700474.84  # docs/WORLD_FORMAT.md (UTM 18N of the origin)
# OSM query bbox (lon/lat) and the playable extent (game x/z) from WORLD_FORMAT.md
OSM_BBOX = (-76.5020, 42.4335, -76.4575, 42.4655)
EXTENT = (-1447.3, -2023.2, 2148.7, 1460.8)  # minX, minZ, maxX, maxZ

_fwd = None


def fwd():
    global _fwd
    if _fwd is None:
        from pyproj import Transformer
        _fwd = Transformer.from_crs("EPSG:4326", "EPSG:32618", always_xy=True)
    return _fwd


def lonlat_to_utm(lon, lat):
    e, n = fwd().transform(np.asarray(lon, float), np.asarray(lat, float))
    return np.column_stack([e, n])


def utm_to_game(en):
    en = np.asarray(en, float)
    return np.column_stack([en[:, 0] - E0, -(en[:, 1] - N0)])


# ───────────────────────── footprints ─────────────────────────
def _clean_poly(rings_en):
    import shapely
    from shapely.geometry import Polygon
    if len(rings_en[0]) < 4:
        return None
    poly = Polygon(rings_en[0], [r for r in rings_en[1:] if len(r) >= 4])
    if not poly.is_valid:
        poly = shapely.make_valid(poly).buffer(0)
        if poly.geom_type == "MultiPolygon":
            poly = max(poly.geoms, key=lambda g: g.area)
    if poly.is_empty or poly.geom_type != "Polygon":
        return None
    return shapely.geometry.polygon.orient(poly, 1.0)  # exterior CCW in (E, N) = CCW seen from above, north up


def load_cu_polys():
    """[(meta, shapely Polygon in UTM)] for every Cornell footprint part (>= 2 m2). meta: id, fac, name, kind."""
    gj = json.load(open(os.path.join(RAW, "cu_buildings.geojson")))
    out = []
    kindmap = {"Yes": "cu", "Outline": "outline", "Bridge": "bridge"}
    for f in gj["features"]:
        p = f["properties"]
        g = f["geometry"]
        parts = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        good = []
        for pi, rings in enumerate(parts):
            en = [lonlat_to_utm([c[0] for c in r], [c[1] for c in r]) for r in rings]
            poly = _clean_poly(en)
            if poly is None or poly.area < 2.0:
                continue
            good.append((pi, poly))
        for pi, poly in good:
            bid = f"cu{p['OBJECTID']}" + (f".{pi}" if len(parts) > 1 else "")
            fac = (p.get("fac_code") or "").strip() or None
            out.append(({"id": bid, "fac": fac, "name": rename(fac, p.get("facil_name")), "kind": kindmap.get(p["Map_As_CU"], "cu")},
                        poly))
    return out


def load_osm_polys(dedupe=True):
    """[(meta, Polygon UTM)] from data/raw/osm_buildings.geojson (see shells_osm.py). Empty list if not fetched.

    Drops anything not fully inside the playable extent, underground parts, tiny sheds (< 12 m2) and (dedupe)
    anything overlapping a Cornell footprint by > 30 % of its own area; of two overlapping OSM polygons the larger wins.
    """
    import shapely
    path = os.path.join(RAW, "osm_buildings.geojson")
    if not os.path.exists(path):
        return []
    d = json.load(open(path))
    out = []
    ext = shapely.box(EXTENT[0] + E0, N0 - EXTENT[3], EXTENT[2] + E0, N0 - EXTENT[1])
    for f in d["features"]:
        p = f["properties"]
        if p.get("is_underground") or (p.get("tags") or {}).get("location") == "underground":
            continue
        g = f["geometry"]
        parts = [g["coordinates"]] if g["type"] == "Polygon" else (g["coordinates"] if g["type"] == "MultiPolygon" else [])
        osm = p["osm"]
        bid0 = "osm" + (osm[1:] if osm[0] == "w" else osm)  # way 123 -> osm123, relation 45 -> osmr45
        k = 0
        for rings in parts:
            en = [lonlat_to_utm([c[0] for c in r], [c[1] for c in r]) for r in rings]
            poly = _clean_poly(en)
            if poly is None or poly.area < 12.0 or not ext.contains(poly):
                continue
            meta = {"id": bid0 + (f".{k}" if len(parts) > 1 else ""), "fac": None, "name": rename(None, p.get("name")), "kind": "osm"}
            for key in ("height", "num_floors", "roof_shape", "class", "subtype"):
                if p.get(key) is not None:
                    meta["osm_" + key] = p[key]
            out.append((meta, poly))
            k += 1
    if dedupe and out:
        cu = [g for _, g in load_cu_polys()]
        tree = shapely.STRtree(cu)
        keep = []
        for meta, p in out:
            ov = sum(p.intersection(cu[j]).area for j in tree.query(p))
            if ov <= 0.30 * p.area:
                keep.append((meta, p))
        out = sorted(keep, key=lambda t: -t[1].area)
        tree = shapely.STRtree([g for _, g in out])
        drop = set()
        for i, (meta, p) in enumerate(out):
            if i in drop:
                continue
            for j in tree.query(p):
                if j > i and j not in drop and out[j][1].intersection(p).area > 0.5 * out[j][1].area:
                    drop.add(j)
        out = [t for i, t in enumerate(out) if i not in drop]
    return out


# ───────────────────────── terrain ─────────────────────────
class Terrain:
    """client/public/campus/terrain.bin — surface = two triangles per 4 m cell split along the SW–NE diagonal."""

    def __init__(self):
        self.meta = json.load(open(os.path.join(OUT, "terrain.json")))
        m = self.meta
        self.data = np.fromfile(os.path.join(OUT, "terrain.bin"), "<f4").reshape(m["rows"], m["cols"])

    def height(self, x, z):
        m, d = self.meta, self.data
        x = np.asarray(x, float)
        z = np.asarray(z, float)
        fx = np.clip((x - m["minX"]) / m["cellSize"], 0, m["cols"] - 1.001)
        fz = np.clip((z - m["minZ"]) / m["cellSize"], 0, m["rows"] - 1.001)
        c = np.floor(fx).astype(int)
        r = np.floor(fz).astype(int)
        tx, tz = fx - c, fz - r
        nw, ne, sw, se = d[r, c], d[r, c + 1], d[r + 1, c], d[r + 1, c + 1]
        upper = tx + tz <= 1.0  # NW triangle (NW, SW, NE)
        h1 = nw + (ne - nw) * tx + (sw - nw) * tz
        h2 = se + (sw - se) * (1 - tx) + (ne - se) * (1 - tz)
        return np.where(upper, h1, h2)


# ───────────────────────── LiDAR points ─────────────────────────
class PointStore:
    """Bbox queries over data/cache/shells/pts_<tile>.npz (see shells_points.py)."""

    def __init__(self):
        self.tiles = {}
        for fn in sorted(os.listdir(SH)):
            if fn.startswith("pts_") and fn.endswith(".npz"):
                self.tiles[fn] = None
        self.bounds = {}
        for fn in self.tiles:
            name = fn[4:-4]  # u_3780069800 -> E 378000, N 4698000? parse from file instead (cheap header read)
            with np.load(os.path.join(SH, fn)) as d:
                self.bounds[fn] = (float(d["x0"]), float(d["y0"]))

    def _load(self, fn):
        if self.tiles[fn] is None:
            with np.load(os.path.join(SH, fn)) as d:
                self.tiles[fn] = {k: d[k] for k in d.files}
        return self.tiles[fn]

    def query(self, minx, miny, maxx, maxy):
        """Points in the UTM bbox -> dict(x, y float64; z float32; rn, nr, cls uint8; inten uint16)."""
        parts = []
        for fn, (x0, y0) in self.bounds.items():
            if maxx < x0 or minx > x0 + 1500.0 or maxy < y0 or miny > y0 + 1500.0:
                continue
            t = self._load(fn)
            g, ng = float(t["grid"]), int(t["ng"])
            c0 = max(int((minx - x0) // g), 0)
            c1 = min(int((maxx - x0) // g), ng - 1)
            r0 = max(int((miny - y0) // g), 0)
            r1 = min(int((maxy - y0) // g), ng - 1)
            if c1 < c0 or r1 < r0:
                continue
            cs = t["cell_start"]
            idx = [np.arange(cs[r * ng + c0], cs[r * ng + c1 + 1]) for r in range(r0, r1 + 1)]
            idx = np.concatenate(idx) if idx else np.empty(0, int)
            if not len(idx):
                continue
            x = x0 + t["xy"][idx, 0] * 0.01
            y = y0 + t["xy"][idx, 1] * 0.01
            m = (x >= minx) & (x <= maxx) & (y >= miny) & (y <= maxy)
            idx = idx[m]
            parts.append({"x": x[m], "y": y[m], "z": t["z"][idx], "rn": t["rn"][idx], "nr": t["nr"][idx],
                          "cls": t["cls"][idx], "inten": t["inten"][idx]})
        if not parts:
            return {"x": np.empty(0), "y": np.empty(0), "z": np.empty(0, np.float32), "rn": np.empty(0, np.uint8),
                    "nr": np.empty(0, np.uint8), "cls": np.empty(0, np.uint8), "inten": np.empty(0, np.uint16)}
        return {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}


class DemStore:
    """v1 1 m rasters (data/cache/tiles/*.npz: dsm first-return max, dtm ground min) mosaicked lazily."""

    def __init__(self):
        d = os.path.join(CACHE, "tiles")
        self.t = []
        for fn in sorted(os.listdir(d)):
            if fn.endswith(".npz"):
                z = np.load(os.path.join(d, fn))
                self.t.append((float(z["x0"]), float(z["y1"]), z))
        self._cache = {}

    def sample(self, key, e, n):
        """Nearest-cell sample of raster `key` ('dsm'|'dtm'|'deck') at UTM points; NaN where empty."""
        e = np.asarray(e, float)
        n = np.asarray(n, float)
        out = np.full(e.shape, np.nan, np.float32)
        for i, (x0, y1, z) in enumerate(self.t):
            m = (e >= x0) & (e < x0 + 1500) & (n > y1 - 1500) & (n <= y1)
            if not m.any():
                continue
            if (i, key) not in self._cache:
                self._cache[(i, key)] = z[key]
            a = self._cache[(i, key)]
            c = np.clip((e[m] - x0).astype(int), 0, a.shape[1] - 1)
            r = np.clip((y1 - n[m]).astype(int), 0, a.shape[0] - 1)
            out[m] = a[r, c]
        return out
