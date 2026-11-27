#!/usr/bin/env python3
"""Shared helpers for the Gorge Town tree layer (scripts/trees_*.py).

Grid convention used everywhere here: the 9 NYS LiDAR tiles mosaicked to one 1 m raster, row 0 = north.
  cell (r, c) covers  E ∈ [X0 + c, X0 + c + 1),  N ∈ (Y1 − r − 1, Y1 − r]
Game coords (docs/WORLD_FORMAT.md):  x = E − E0,  z = N0 − N,  y = NAVD88 − 230.
"""
import glob, json, os, re
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "trees")
CACHE = os.path.join(ROOT, "data", "cache", "trees")
TILES = os.path.join(ROOT, "data", "cache", "tiles")
OUT = os.path.join(ROOT, "client", "public", "campus")

LON0, LAT0, Y_OFFSET = -76.4840, 42.4470, 230.0
# playable extent, game coords (terrain grid)
GX0, GX1, GZ0, GZ1 = -1447.3, 2148.7, -2023.2, 1460.8


def log(*a):
    print(*a, flush=True)


_T = {}


def fwd():
    if "f" not in _T:
        from pyproj import Transformer
        _T["f"] = Transformer.from_crs("EPSG:4326", "EPSG:32618", always_xy=True)
    return _T["f"]


def origin():
    if "o" not in _T:
        _T["o"] = fwd().transform(LON0, LAT0)
    return _T["o"]


# ───────────────────────────────────────── rasters ─────────────────────────────────────────
class Grid:
    """1 m mosaic of the cached LiDAR rasters, cropped to the playable extent (+ margin)."""

    def __init__(self, margin=30):
        E0, N0 = origin()
        tiles = sorted(glob.glob(os.path.join(TILES, "*.npz")))
        metas = []
        for p in tiles:
            with np.load(p) as t:
                metas.append((p, float(t["x0"]), float(t["y1"]), t["dsm"].shape))
        mx0 = min(m[1] for m in metas); my1 = max(m[2] for m in metas)
        mx1 = max(m[1] + m[3][1] for m in metas); my0 = min(m[2] - m[3][0] for m in metas)
        # crop window (integer metres)
        self.X0 = max(mx0, np.floor(E0 + GX0) - margin)
        self.Y1 = min(my1, np.ceil(N0 - GZ0) + margin)
        X1 = min(mx1, np.ceil(E0 + GX1) + margin)
        Y0 = max(my0, np.floor(N0 - GZ1) - margin)
        self.W, self.H = int(X1 - self.X0), int(self.Y1 - Y0)
        self.E0, self.N0 = E0, N0
        a = {k: np.full((self.H, self.W), np.nan, np.float32) for k in ("dsm", "dtm", "water", "deck")}
        v = {k: np.zeros((self.H, self.W), np.float32) for k in ("nf", "nfm", "nsub", "isum")}
        for p, tx0, ty1, sh in metas:
            c = int(round(tx0 - self.X0)); r = int(round(self.Y1 - ty1))
            rs0, cs0 = max(0, -r), max(0, -c)
            rs1, cs1 = min(sh[0], self.H - r), min(sh[1], self.W - c)
            if rs1 <= rs0 or cs1 <= cs0:
                continue
            dst = (slice(r + rs0, r + rs1), slice(c + cs0, c + cs1)); src = (slice(rs0, rs1), slice(cs0, cs1))
            with np.load(p) as t:
                for k, fn in (("dsm", np.fmax), ("dtm", np.fmin), ("water", np.fmin), ("deck", np.fmax)):
                    a[k][dst] = fn(a[k][dst], t[k][src])
            vp = os.path.join(CACHE, "veg_" + os.path.basename(p))
            if not os.path.exists(vp):
                raise SystemExit(f"missing {vp}: run scripts/trees_lidar.py first")
            with np.load(vp) as t:
                for k in v:
                    v[k][dst] = t[k][src]
        self.__dict__.update(a); self.__dict__.update(v)

    # game <-> grid (float col/row of a point)
    def col(self, x): return x + self.E0 - self.X0
    def row(self, z): return self.Y1 - (self.N0 - z)
    def x_of(self, col): return self.X0 + col - self.E0
    def z_of(self, row): return self.N0 - (self.Y1 - row)

    def en_to_cr(self, e, n): return e - self.X0, self.Y1 - n


def fill_holes(a):
    """Pyramid inpainting (same scheme as scripts/build_campus.py, so the two bare-earth surfaces agree)."""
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
    from scipy.ndimage import map_coordinates
    rr = (np.arange(H) + 0.5) / 2 - 0.5
    cc = (np.arange(W) + 0.5) / 2 - 0.5
    R, C = np.meshgrid(rr, cc, indexing="ij")
    up = map_coordinates(coarse, [R, C], order=1, mode="nearest")
    return np.where(mask, a, up).astype(np.float32)


def smooth_filled(filled, holes, iters=30):
    f = filled.astype(np.float64)
    for _ in range(iters):
        p = np.pad(f, 1, mode="edge")
        avg = (p[:-2, 1:-1] + p[2:, 1:-1] + p[1:-1, :-2] + p[1:-1, 2:]) / 4
        f = np.where(holes, avg, f)
    return f.astype(np.float32)


def raster_polys(grid, polys_en, value=1, out=None):
    """Burn polygons into a uint8 mask. polys_en: iterable of (exterior [[e,n],…], [holes…]) in UTM metres."""
    from PIL import Image, ImageDraw
    if out is None:
        out = np.zeros((grid.H, grid.W), np.uint8)
    for ext, holes in polys_en:
        ext = np.asarray(ext, float)
        if len(ext) < 3:
            continue
        cs = ext[:, 0] - grid.X0 - 0.5; rs = grid.Y1 - ext[:, 1] - 0.5
        c0 = int(np.floor(cs.min())) - 1; c1 = int(np.ceil(cs.max())) + 2
        r0 = int(np.floor(rs.min())) - 1; r1 = int(np.ceil(rs.max())) + 2
        cc0, cc1, rr0, rr1 = max(c0, 0), min(c1, grid.W), max(r0, 0), min(r1, grid.H)
        if cc1 <= cc0 or rr1 <= rr0:
            continue
        im = Image.new("L", (cc1 - cc0, rr1 - rr0), 0)
        d = ImageDraw.Draw(im)
        d.polygon(list(zip((cs - cc0).tolist(), (rs - rr0).tolist())), fill=1)
        for h in holes or []:
            h = np.asarray(h, float)
            if len(h) >= 3:
                d.polygon(list(zip((h[:, 0] - grid.X0 - 0.5 - cc0).tolist(), (grid.Y1 - h[:, 1] - 0.5 - rr0).tolist())), fill=0)
        m = np.asarray(im, bool)
        out[rr0:rr1, cc0:cc1][m] = value
    return out


def raster_lines(grid, lines_en, width, out=None):
    """Burn polylines (UTM) with a pixel width (metres) into a uint8 mask."""
    from PIL import Image, ImageDraw
    im = Image.new("L", (grid.W, grid.H), 0) if out is None else Image.fromarray(out)
    d = ImageDraw.Draw(im)
    for ln, w in lines_en:
        ln = np.asarray(ln, float)
        if len(ln) < 2:
            continue
        pts = list(zip((ln[:, 0] - grid.X0 - 0.5).tolist(), (grid.Y1 - ln[:, 1] - 0.5).tolist()))
        d.line(pts, fill=1, width=max(1, int(round(w if w else width))))
    return np.asarray(im).copy()


def geojson_polys(path):
    """Yield (exterior, holes) in UTM for every Polygon/MultiPolygon part of a WGS84 GeoJSON file."""
    if not os.path.exists(path):
        return
    f = fwd()
    for ft in json.load(open(path))["features"]:
        g = ft.get("geometry") or {}
        parts = [g["coordinates"]] if g.get("type") == "Polygon" else g.get("coordinates", []) if g.get("type") == "MultiPolygon" else []
        for rings in parts:
            en = []
            for ring in rings:
                a = np.asarray(ring, float)
                if a.ndim != 2 or len(a) < 3:
                    en.append(np.zeros((0, 2))); continue
                e, n = f.transform(a[:, 0], a[:, 1])
                en.append(np.column_stack([e, n]))
            if en and len(en[0]) >= 3:
                yield en[0], en[1:], ft.get("properties") or {}


def geojson_lines(path):
    if not os.path.exists(path):
        return
    f = fwd()
    for ft in json.load(open(path))["features"]:
        g = ft.get("geometry") or {}
        parts = [g["coordinates"]] if g.get("type") == "LineString" else g.get("coordinates", []) if g.get("type") == "MultiLineString" else []
        for ln in parts:
            a = np.asarray(ln, float)
            if a.ndim != 2 or len(a) < 2:
                continue
            e, n = f.transform(a[:, 0], a[:, 1])
            yield np.column_stack([e, n]), ft.get("properties") or {}


def disk(radius):
    r = int(np.ceil(radius))
    y, x = np.mgrid[-r:r + 1, -r:r + 1]
    return (x * x + y * y) <= radius * radius + 1e-6


def disk_offsets(radius):
    m = disk(radius); r = m.shape[0] // 2
    dy, dx = np.nonzero(m)
    return dy - r, dx - r


# ───────────────────────────────────────── terrain ─────────────────────────────────────────
class Terrain:
    """client/public/campus/terrain.bin sampled exactly like client/src/world/terrain.ts heightAt()."""

    def __init__(self):
        self.m = json.load(open(os.path.join(OUT, "terrain.json")))
        self.d = np.fromfile(os.path.join(OUT, "terrain.bin"), "<f4").reshape(self.m["rows"], self.m["cols"])

    def height(self, x, z):
        m = self.m
        fx = np.clip((np.asarray(x, float) - m["minX"]) / m["cellSize"], 0, m["cols"] - 1.0001)
        fz = np.clip((np.asarray(z, float) - m["minZ"]) / m["cellSize"], 0, m["rows"] - 1.0001)
        c = np.floor(fx).astype(int); r = np.floor(fz).astype(int)
        tx = fx - c; tz = fz - r
        nw = self.d[r, c]; ne = self.d[r, c + 1]; sw = self.d[r + 1, c]; se = self.d[r + 1, c + 1]
        return np.where(tx + tz <= 1, nw + tx * (ne - nw) + tz * (sw - nw), se + (1 - tx) * (sw - se) + (1 - tz) * (ne - se))


# ───────────────────────────────────────── species → kind ─────────────────────────────────────────
KIND_DECIDUOUS, KIND_CONIFER, KIND_ORNAMENTAL, KIND_COLUMNAR, KIND_SHRUB = 0, 1, 2, 3, 4
KIND_NAMES = ["deciduous", "conifer", "ornamental", "columnar", "shrub"]

EVERGREEN_CONIFERS = {"Abies", "Picea", "Pinus", "Tsuga", "Thuja", "Juniperus", "Taxus", "Pseudotsuga", "Chamaecyparis",
                      "Cedrus", "Cryptomeria", "Sciadopitys", "Cupressus", "Calocedrus", "Thujopsis", "Sequoiadendron"}
DECIDUOUS_CONIFERS = {"Larix", "Metasequoia", "Taxodium"}          # conifer silhouette, bare in winter
ORNAMENTAL_GENERA = {"Malus", "Cornus", "Cercis", "Amelanchier", "Syringa", "Crataegus", "Chionanthus", "Halesia",
                     "Heptacodium", "Laburnum", "Stewartia", "Styrax", "Sorbus", "Pyrus", "Koelreuteria", "Oxydendrum",
                     "Franklinia", "Elaeagnus", "Albizia", "Maackia", "Parrotia", "Davidia", "Ilex", "Cotinus", "Magnolia",
                     "Prunus", "Hamamelis", "Tetradium"}
# species of otherwise-ornamental genera that are real canopy trees, and small species of big genera
BIG_EXCEPTIONS = {"Prunus serotina", "Prunus avium", "Magnolia acuminata"}
SMALL_SPECIES = {"Acer palmatum", "Acer japonicum", "Acer griseum", "Acer ginnala", "Acer tataricum", "Acer shirasawanum",
                 "Acer pseudosieboldianum", "Acer triflorum", "Acer pensylvanicum", "Acer mandshuricum", "Acer tschonoskii",
                 "Acer buergerianum", "Carpinus caroliniana", "Carpinus coreana", "Carpinus japonica", "Castanea pumila"}
SHRUB_GENERA = {"Viburnum", "Euonymus", "Aralia", "Rhus", "Rhamnus"}
SHRUB_SPECIES = {"Cornus racemosa", "Prunus × cistena"}
COLUMNAR_WORDS = ("fastigiat", "columnar", "colonnade", "sentry", "sentinel", "spire", "pinnacle", "regal prince",
                  "apollo", "armstrong", "slender silhouette")

GENUS_FIX = {"Abiec": "Abies", "Betual": "Betula", "Metasequioia": "Metasequoia", "Metasequoiq": "Metasequoia",
             "Metasequioa": "Metasequoia", "Zelcova": "Zelkova", "Elmus": "Ulmus", "Oxydendron": "Oxydendrum",
             "Ginko": "Ginkgo", "Keolreuteria": "Koelreuteria", "Gynmocladus": "Gymnocladus", "Maggnolia": "Magnolia",
             "Vibrunum": "Viburnum", "Thuja": "Thuja", "Quercus": "Quercus"}
EPITHET_FIX = {"nordmannianna": "nordmanniana", "sylvanica": "sylvatica", "miconiodes": "miconioides", "miiodes": "miconioides",
               "pseudocamelia": "pseudocamellia", "coggyria": "coggygria", "aucuparis": "aucuparia", "papyrifer": "papyrifera",
               "acerfolia": "acerifolia", "fremanii": "freemanii", "thunbergiana": "thunbergii", "yeodoensis": "yedoensis",
               "loebrieri": "loebneri", "glyptostroboides": "glyptostroboides", "octandra": "flava"}
WHOLE_FIX = [  # (regex on the cleaned lower-case botanic string, replacement species)
    (r"^picea flexilis", "Pinus flexilis"),
    (r"^prunus 0 yedoensis|^prunus x ye[o]?doensis", "Prunus × yedoensis"),
    (r"^acer x fre+e?manii?|^acer x freeman\b", "Acer × freemanii"),
    (r"^platanus( x)? acer[i]?folia", "Platanus × acerifolia"),
    (r"^magnolia loeb", "Magnolia × loebneri"),
    (r"^quercus rebranded", "Quercus rubra"),
    (r"^quercus robur x alba", "Quercus robur × alba"),
    (r"^acer tataricum ssp\.? ginnala", "Acer ginnala"),
    (r"^ulmus parviflora", "Ulmus parvifolia"),
    (r"^ulmus davidiana", "Ulmus davidiana"),
]
NOT_A_SPECIES = {"", "tbd", "unknown", "broadleaf deciduous other", "none"}
SP_WORDS = {"sp", "sp.", "spp", "spp.", "species", "hybrid"}


def norm_species(botanic, genus_field=""):
    """(species name or None, genus or None, cultivar text) from the inventory's free-text botanic name."""
    b = re.sub(r"\s+", " ", (botanic or "").replace("’", "'").replace('"', "'")).strip()
    if b.lower() in NOT_A_SPECIES:
        g = (genus_field or "").strip().capitalize()
        g = GENUS_FIX.get(g, g)
        if g and g.lower() not in NOT_A_SPECIES and g not in ("Other", "Genus"):
            return g + " sp.", g, ""
        return None, None, ""
    cult = ""
    m = re.search(r"'(.*)$", b)
    if m:
        cult = m.group(1).replace("'", "").strip()
        b = b[:m.start()].strip()
    low = b.lower()
    for rx, rep in WHOLE_FIX:
        if re.search(rx, low):
            return rep, rep.split()[0], cult
    tok = b.split()
    genus = tok[0].capitalize()
    genus = GENUS_FIX.get(genus, genus)
    rest = [t for t in tok[1:]]
    if not rest or rest[0].lower() in SP_WORDS:
        if cult and (not rest or rest[0].lower() in ("sp", "sp.", "hybrid")) or (rest[:1] and rest[0].lower() == "hybrid" and cult):
            return f"{genus} '{cult}'", genus, cult
        return genus + " sp.", genus, cult
    if rest[0].lower() == "x":
        if len(rest) > 1 and rest[1].lower() not in SP_WORDS:
            ep = EPITHET_FIX.get(rest[1].lower(), rest[1].lower())
            return f"{genus} × {ep}", genus, cult
        return (f"{genus} '{cult}'" if cult else genus + " sp."), genus, cult
    ep = rest[0].lower()
    ep = EPITHET_FIX.get(ep, ep)
    return f"{genus} {ep}", genus, cult


def kind_of(species, genus, cultivar="", common=""):
    """TreeKind for an inventoried tree, plus whether it is evergreen (for the imagery classifier's labels)."""
    if genus is None:
        return KIND_DECIDUOUS, False
    if genus in EVERGREEN_CONIFERS:
        return KIND_CONIFER, True
    if genus in DECIDUOUS_CONIFERS:
        return KIND_CONIFER, False
    text = f"{cultivar} {common}".lower()
    if any(w in text for w in COLUMNAR_WORDS):
        return KIND_COLUMNAR, False
    if genus in SHRUB_GENERA or species in SHRUB_SPECIES:
        return KIND_SHRUB, False
    if species in BIG_EXCEPTIONS:
        return KIND_DECIDUOUS, False
    if genus in ORNAMENTAL_GENERA or species in SMALL_SPECIES:
        return KIND_ORNAMENTAL, genus == "Ilex"
    return KIND_DECIDUOUS, False


def fnum(v):
    try:
        f = float(v)
        return f if np.isfinite(f) else 0.0
    except (TypeError, ValueError):
        return 0.0


def stable_seed(x, z):
    """0..1 hash of the position (decimetre grid) — stable across rebuilds."""
    a = np.round(np.asarray(x, np.float64) * 10).astype(np.int64).astype(np.uint64)
    b = np.round(np.asarray(z, np.float64) * 10).astype(np.int64).astype(np.uint64)
    h = (a * np.uint64(0x9E3779B97F4A7C15)) ^ (b * np.uint64(0xC2B2AE3D27D4EB4F))
    h ^= h >> np.uint64(33); h *= np.uint64(0xFF51AFD7ED558CCD); h ^= h >> np.uint64(33)
    h *= np.uint64(0xC4CEB9FE1A85EC53); h ^= h >> np.uint64(33)
    return ((h >> np.uint64(40)).astype(np.float64) / float(1 << 24)).astype(np.float32)
