#!/usr/bin/env python3
"""Shared helpers for the Gorge Town ground pipeline (scripts/ground_build.py).

Coordinates: game x = UTM18N easting − E0, game z = −(northing − N0) (south positive), y = NAVD88 − 230.
"""
import json, os
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "gis")
CACHE = os.path.join(ROOT, "data", "cache", "gis")
CAMPUS = os.path.join(ROOT, "client", "public", "campus")
OUT = os.path.join(CAMPUS, "ground")
TILE_DIR = os.path.join(ROOT, "data", "cache", "tiles")

E0, N0, Y_OFFSET = 377961.29, 4700474.84, 230.0
TILE, PX, RANGE = 512, 1024, 4.0          # contract: 512 m tiles, 1024 px, ±4 m
RES = TILE / PX                            # 0.5 m per output pixel
GRID_X0, GRID_Z0, NX, NZ = -1536.0, -2048.0, 8, 7   # tile (ix, iz) covers x ∈ [GRID_X0 + ix·512, +512), z likewise

_fwd = None


def fwd():
    global _fwd
    if _fwd is None:
        from pyproj import Transformer
        _fwd = Transformer.from_crs("EPSG:4326", "EPSG:32618", always_xy=True)
    return _fwd


def terrain_meta():
    return json.load(open(os.path.join(CAMPUS, "terrain.json")))


def extent():
    """Playable extent = terrain grid: (minX, minZ, maxX, maxZ)."""
    m = terrain_meta()
    return (m["minX"], m["minZ"], m["minX"] + (m["cols"] - 1) * m["cellSize"], m["minZ"] + (m["rows"] - 1) * m["cellSize"])


def ll_to_game(lon, lat):
    e, n = fwd().transform(np.asarray(lon, float), np.asarray(lat, float))
    return e - E0, -(n - N0)


def _xf(c):
    c = np.asarray(c, float)
    x, z = ll_to_game(c[:, 0], c[:, 1])
    return np.column_stack([x, z])


def geom_to_game(geojson_geom):
    """GeoJSON (WGS84) geometry dict -> shapely geometry in game (x, z) metres; invalid polygons repaired."""
    import shapely
    from shapely.geometry import shape
    if not geojson_geom or not geojson_geom.get("coordinates"):
        return None
    try:
        g = shape(geojson_geom)
    except Exception:  # noqa
        return None
    if g.is_empty:
        return None
    g = shapely.transform(shapely.force_2d(g), _xf)
    if g.geom_type in ("Polygon", "MultiPolygon") and not g.is_valid:
        g = shapely.make_valid(g)
        g = polygons_only(g)
    return g


def polygons_only(g):
    """Strip non-areal parts of a geometry (after make_valid / intersection)."""
    import shapely
    from shapely.geometry import MultiPolygon
    if g is None or g.is_empty:
        return None
    if g.geom_type in ("Polygon", "MultiPolygon"):
        return g
    if g.geom_type == "GeometryCollection":
        ps = []
        for p in g.geoms:
            q = polygons_only(p)
            if q is not None:
                ps.extend(list(q.geoms) if q.geom_type == "MultiPolygon" else [q])
        return MultiPolygon(ps) if ps else None
    return None


def lines_only(g):
    from shapely.geometry import MultiLineString
    if g is None or g.is_empty:
        return []
    if g.geom_type == "LineString":
        return [g]
    if g.geom_type in ("MultiLineString", "GeometryCollection"):
        out = []
        for p in g.geoms:
            out.extend(lines_only(p))
        return out
    return []


def iter_polys(g):
    if g is None or g.is_empty:
        return
    if g.geom_type == "Polygon":
        yield g
    elif g.geom_type in ("MultiPolygon", "GeometryCollection"):
        for p in g.geoms:
            yield from iter_polys(p)


def load_fc(name):
    p = os.path.join(RAW, name + ".geojson")
    return json.load(open(p))["features"] if os.path.exists(p) else []


# ───────────────────────────── LiDAR rasters (1 m) ─────────────────────────────
class Lidar:
    """Mosaic of the cached 1 m LiDAR rasters, indexed in game coordinates."""

    def __init__(self, keys=("dtm", "dsm", "water", "deck")):
        import glob
        paths = sorted(glob.glob(os.path.join(TILE_DIR, "*.npz")))
        tiles = [np.load(p, allow_pickle=False) for p in paths]
        self.cell = 1.0
        self.e0 = min(float(t["x0"]) for t in tiles)
        self.n1 = max(float(t["y1"]) for t in tiles)
        e1 = max(float(t["x0"]) + t["dtm"].shape[1] for t in tiles)
        n0 = min(float(t["y1"]) - t["dtm"].shape[0] for t in tiles)
        self.W, self.H = int(round(e1 - self.e0)), int(round(self.n1 - n0))
        self.a = {k: np.full((self.H, self.W), np.nan, np.float32) for k in keys}
        for t in tiles:
            c = int(round(float(t["x0"]) - self.e0))
            r = int(round(self.n1 - float(t["y1"])))
            h, w = t["dtm"].shape
            for k in keys:
                self.a[k][r:r + h, c:c + w] = t[k]
        # game x of column 0's west edge / game z of row 0's north edge
        self.gx0 = self.e0 - E0
        self.gz0 = -(self.n1 - N0)
        self._filled = None

    def rc(self, x, z):
        """Row/col (float arrays) of game points; cell centres are at +0.5."""
        return np.asarray(z, float) - self.gz0, np.asarray(x, float) - self.gx0

    def sample(self, key, x, z):
        r, c = self.rc(x, z)
        ri = np.clip(np.floor(r).astype(int), 0, self.H - 1)
        ci = np.clip(np.floor(c).astype(int), 0, self.W - 1)
        return self.a[key][ri, ci] - Y_OFFSET

    def window(self, key, minx, minz, maxx, maxz):
        """(array view in game y, x of west edge, z of north edge) for a bbox."""
        c0 = max(int(np.floor(minx - self.gx0)), 0)
        c1 = min(int(np.ceil(maxx - self.gx0)), self.W)
        r0 = max(int(np.floor(minz - self.gz0)), 0)
        r1 = min(int(np.ceil(maxz - self.gz0)), self.H)
        a = self.filled_dtm() if key == "dtm_filled" else self.a[key]
        return a[r0:r1, c0:c1] - Y_OFFSET, self.gx0 + c0, self.gz0 + r0

    def filled_dtm(self):
        """Bare-earth DTM with holes (buildings, water) inpainted — same method as scripts/build_campus.py."""
        if self._filled is None:
            cp = os.path.join(CACHE, "build", "dtm_filled.npy")
            if os.path.exists(cp):
                self._filled = np.load(cp)
            else:
                self._filled = _fill_holes(self.a["dtm"])
                os.makedirs(os.path.dirname(cp), exist_ok=True)
                np.save(cp, self._filled)
        return self._filled


def _fill_holes(a):
    a = a.astype(np.float64)
    mask = np.isfinite(a)
    if mask.all():
        return a.astype(np.float32)
    if not mask.any():
        return np.zeros(a.shape, np.float32)
    H, W = a.shape
    Hp, Wp = H + (H % 2), W + (W % 2)
    s = np.zeros((Hp, Wp)); c = np.zeros((Hp, Wp))
    s[:H, :W] = np.where(mask, a, 0); c[:H, :W] = mask
    s2 = s.reshape(Hp // 2, 2, Wp // 2, 2).sum((1, 3))
    c2 = c.reshape(Hp // 2, 2, Wp // 2, 2).sum((1, 3))
    with np.errstate(invalid="ignore", divide="ignore"):
        coarse = s2 / c2
    coarse = _fill_holes(coarse).astype(np.float64)
    from scipy.ndimage import map_coordinates
    rr = (np.arange(H) + 0.5) / 2 - 0.5
    cc = (np.arange(W) + 0.5) / 2 - 0.5
    R, C = np.meshgrid(rr, cc, indexing="ij")
    up = map_coordinates(coarse, [R, C], order=1, mode="nearest")
    return np.where(mask, a, up).astype(np.float32)


class Terrain:
    """The game terrain exactly as the client evaluates it (terrain.bin, SW–NE diagonal split)."""

    def __init__(self):
        self.m = terrain_meta()
        self.d = np.fromfile(os.path.join(CAMPUS, "terrain.bin"), dtype="<f4").reshape(self.m["rows"], self.m["cols"])

    def height(self, x, z):
        m = self.m
        fx = np.clip((np.asarray(x, float) - m["minX"]) / m["cellSize"], 0, m["cols"] - 1.0001)
        fz = np.clip((np.asarray(z, float) - m["minZ"]) / m["cellSize"], 0, m["rows"] - 1.0001)
        c = np.floor(fx).astype(int); r = np.floor(fz).astype(int)
        tx = fx - c; tz = fz - r
        nw = self.d[r, c]; ne = self.d[r, c + 1]; sw = self.d[r + 1, c]; se = self.d[r + 1, c + 1]
        return np.where(tx + tz <= 1, nw + tx * (ne - nw) + tz * (sw - nw), se + (1 - tx) * (sw - se) + (1 - tz) * (ne - se))


# ───────────────────────────── rasterising ─────────────────────────────
def raster_polys(geoms, minx, minz, res, w, h, out=None):
    """Rasterise (multi)polygons with holes -> bool array [h, w] (OR-ed into `out` when given).
    Pixel (c, r) is sampled at its centre (minx + (c+0.5)·res, minz + (r+0.5)·res)."""
    from PIL import Image, ImageDraw
    if out is None:
        out = np.zeros((h, w), bool)

    def pix_box(b):
        c0 = max(int(np.floor((b[0] - minx) / res)) - 1, 0); c1 = min(int(np.ceil((b[2] - minx) / res)) + 1, w)
        r0 = max(int(np.floor((b[1] - minz) / res)) - 1, 0); r1 = min(int(np.ceil((b[3] - minz) / res)) + 1, h)
        return c0, r0, c1, r1

    def fill(ring, c0, r0, c1, r1):
        a = np.asarray(ring.coords)
        im = Image.new("1", (c1 - c0, r1 - r0), 0)
        # PIL samples at integer coords = pixel centres -> shift by half a pixel
        ImageDraw.Draw(im).polygon(list(map(tuple, np.column_stack([(a[:, 0] - minx) / res - c0 - 0.5, (a[:, 1] - minz) / res - r0 - 0.5]))), fill=1)
        return np.asarray(im, bool)

    for g in geoms:
        for p in iter_polys(g):
            if len(p.exterior.coords) < 4:
                continue
            c0, r0, c1, r1 = pix_box(p.bounds)
            if c1 <= c0 or r1 <= r0:
                continue
            m = fill(p.exterior, c0, r0, c1, r1).copy()
            for hole in p.interiors:
                if len(hole.coords) < 4:
                    continue
                hc0, hr0, hc1, hr1 = pix_box(hole.bounds)
                hc0, hr0, hc1, hr1 = max(hc0, c0), max(hr0, r0), min(hc1, c1), min(hr1, r1)
                if hc1 <= hc0 or hr1 <= hr0:
                    continue
                m[hr0 - r0:hr1 - r0, hc0 - c0:hc1 - c0] &= ~fill(hole, hc0, hr0, hc1, hr1)
            out[r0:r1, c0:c1] |= m
    return out


def raster_lines(lines, widths, minx, minz, res, w, h, values=None, dtype=np.uint8):
    """Draw polylines with a pixel width (≥1) into a label image; `values` per line (default 1)."""
    from PIL import Image, ImageDraw
    im = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(im)
    for i, ln in enumerate(lines):
        a = np.asarray(ln.coords)
        if len(a) < 2:
            continue
        pts = list(map(tuple, np.column_stack([(a[:, 0] - minx) / res - 0.5, (a[:, 1] - minz) / res - 0.5])))
        wpx = max(1, int(round(widths[i] / res))) if widths is not None else 1
        d.line(pts, fill=int(values[i]) if values is not None else 1, width=wpx, joint="curve" if wpx > 2 else None)
    return np.asarray(im, dtype)


def signed_distance(mask, res):
    """Signed distance in metres (+ inside) from a boolean raster, with half-pixel edge correction."""
    from scipy.ndimage import distance_transform_edt as edt
    if not mask.any():
        return None
    if mask.all():
        return np.full(mask.shape, 1e3, np.float32)
    din = edt(mask).astype(np.float32)
    dout = edt(~mask).astype(np.float32)
    return (np.where(mask, din - 0.5, -(dout - 0.5)) * res).astype(np.float32)


def encode(d):
    """Contract encoding: v = clamp(0.5 + d / (2·range), 0, 1) · 255."""
    return np.clip(np.rint((0.5 + d / (2 * RANGE)) * 255), 0, 255).astype(np.uint8)


def decode(v):
    return (v.astype(np.float32) / 255 - 0.5) * 2 * RANGE
