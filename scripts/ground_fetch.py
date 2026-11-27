#!/usr/bin/env python3
"""Gorge Town ground data — downloads (with on-disk caching) for scripts/ground_build.py.

  python3 scripts/ground_fetch.py            # fetch everything that is not cached yet
  python3 scripts/ground_fetch.py --list     # show layers + cached feature counts

Every HTTP response is cached verbatim in data/cache/gis/ (one file per page / per parquet row group) and the
merged result of each layer is written to data/raw/gis/<name>.geojson (WGS84). Nothing is re-downloaded while
the cache file exists, so re-running the build never hits the servers again.

Sources
  Cornell Facilities GIS  https://gis.fcs.cornell.edu/arcgis/rest/services/Production/   (terms unstated)
  OpenStreetMap           (ODbL, © OpenStreetMap contributors) through the Overture Maps distribution:
                          https://overturemaps-us-west-2.s3.amazonaws.com/release/<ver>/  themes transportation + base
                          (GeoParquet built from OSM; the `osm` property of each feature keeps the OSM way/node id).
                          The brief asked for Overpass (https://overpass-api.de/api/interpreter); on 2026-11-27 that host
                          reset every connection from the build sandbox, so the same OSM data is read from Overture.
                          Needs `pyarrow` for the first download only (pip install pyarrow); only the parquet row groups
                          overlapping the bbox are fetched, with HTTP range requests.
  NYS orthoimagery        https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer  (public; used only to
                          classify surface materials / QA, never shipped)
"""
import json, os, ssl, sys, time, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "data", "cache", "gis")
RAW = os.path.join(ROOT, "data", "raw", "gis")
UA = "GorgeTownGround/0.1 (student game project; cached one-off fetch)"
CU = "https://gis.fcs.cornell.edu/arcgis/rest/services/Production/"
# lon/lat query box (covers the playable extent with margin)
BBOX = (-76.5020, 42.4335, -76.4575, 42.4655)
PAGE = 2000

# name -> ArcGIS layer path (relative to CU). Names are the file stems in data/raw/gis/.
CU_LAYERS = {
    # base map polygons / lines. (BasemapBlue_4_2024 layers 30/31/32/34 and Landscape_Features/3 were fetched once and
    # found byte-identical in geometry to BaseMap 13/14/15/16 and Campus_Lighting/17, so they are not kept.)
    "cu_pavement":          "BaseMap/MapServer/14",
    "cu_sidewalks":         "BaseMap/MapServer/15",
    "cu_water":             "BaseMap/MapServer/16",
    "cu_underground":       "BaseMap/MapServer/12",
    "cu_athletics_lines":   "BaseMap/MapServer/13",
    "cu24_parking_lots":    "BasemapBlue_4_2024/MapServer/36",
    "cu24_construction":    "BasemapBlue_4_2024/MapServer/27",
    # inventories with attributes
    "cu_stairs":            "Stairs_Polygon/MapServer/0",
    "cu_flatwork":          "Concrete_Flatwork/MapServer/0",
    "cu_walk_inventory":    "WalkInventory_2026/MapServer/0",
    "cu_pavement_maint":    "PavementMaint_2026/MapServer/1",
    "cu_crosswalks":        "Path_of_Travel_2022/MapServer/1",
    "cu_walk_inventory_2022": "Walk_Inventory_2022_Weighted/MapServer/0",   # older surveys: fill missing materials
    "cu_path_of_travel_2022": "Path_of_Travel_2022/MapServer/2",
    "cu_gorge_signs":       "Gorge_Saftey_2026/MapServer/3",
    "cu_parking_spaces":    "Transportation/MapServer/9",
    # props
    "cu_lighting":          "Campus_Lighting/MapServer/17",
    "cu_seating":           "Landscape_Features/MapServer/0",
    "cu_bus_stops":         "Landscape_Features/MapServer/1",
    "cu_bike_racks":        "Landscape_Features/MapServer/2",
    "cu_signage":           "Landscape_Features/MapServer/4",
    "cu_entrances":         "EntranceInventory_2025/MapServer/0",
    "cu_pot_signage":       "EntranceInventory_2025/MapServer/1",
}


def log(*a):
    print(*a, flush=True)


def _open(url, data=None, timeout=180, tries=5):
    ca = "/root/.ccr/ca-bundle.crt"
    ctx = ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    handlers = [urllib.request.HTTPSHandler(context=ctx)]
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"https": proxy, "http": proxy}))
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    last = None
    for attempt in range(tries):
        try:
            return urllib.request.build_opener(*handlers).open(req, timeout=timeout).read()
        except urllib.error.HTTPError as e:
            last = e
            if e.code in (429, 502, 503, 504) and attempt < tries - 1:
                time.sleep(6 * (attempt + 1) ** 2)
                continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last = e
            time.sleep(4 * (attempt + 1))
    raise last


def layer_url(path):
    return CU + path


def fetch_cu_layer(name, path, force=False):
    """Paginated bbox query of one ArcGIS layer -> merged GeoJSON FeatureCollection (cached)."""
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(RAW, exist_ok=True)
    out = os.path.join(RAW, name + ".geojson")
    if os.path.exists(out) and not force:
        return json.load(open(out))
    feats, off, page = [], 0, 0
    while True:
        cp = os.path.join(CACHE, f"{name}.p{page}.json")
        if os.path.exists(cp) and not force:
            raw = open(cp, "rb").read()
        else:
            q = {"where": "1=1", "geometry": ",".join(str(v) for v in BBOX), "geometryType": "esriGeometryEnvelope",
                 "inSR": "4326", "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "outSR": "4326",
                 "orderByFields": "OBJECTID", "resultOffset": off, "resultRecordCount": PAGE, "f": "geojson"}
            url = layer_url(path) + "/query?" + urllib.parse.urlencode(q)
            raw = _open(url)
            d = json.loads(raw)
            if "error" in d:
                raise RuntimeError(f"{name}: {d['error']}")
            open(cp, "wb").write(raw)
            time.sleep(0.6)   # be polite
        d = json.loads(raw)
        fs = d.get("features", [])
        feats.extend(fs)
        log(f"  {name} page {page}: {len(fs)} features")
        if len(fs) < PAGE:
            break
        off += PAGE
        page += 1
    fc = {"type": "FeatureCollection", "name": name, "source": layer_url(path), "bbox_query": list(BBOX), "features": feats}
    json.dump(fc, open(out, "w"))
    return fc


def fetch_cu_meta(name, path):
    """Layer metadata (fields, domains) — cached; handy for documenting attributes."""
    cp = os.path.join(CACHE, f"{name}.meta.json")
    if os.path.exists(cp):
        return json.load(open(cp))
    raw = _open(layer_url(path) + "?f=json")
    open(cp, "wb").write(raw)
    time.sleep(0.4)
    return json.loads(raw)


# ───────────────────────────── Overture Maps (OSM-derived) ─────────────────────────────
OV_BASE = "https://overturemaps-us-west-2.s3.amazonaws.com/"
OV_RELEASE = "2026-11-18.0"
OV_TYPES = {  # name -> (theme, type)
    "ov_segment":        ("transportation", "segment"),
    "ov_water":          ("base", "water"),
    "ov_land_use":       ("base", "land_use"),
    "ov_infrastructure": ("base", "infrastructure"),
    "ov_land":           ("base", "land"),
}


class _RangeFile:
    """Minimal seekable file over HTTP range requests (one request per preloaded span)."""

    def __init__(self, url, size):
        self.url, self.size, self.pos = url, size, 0
        self.buf0, self.buf = 0, b""
        self.closed = False
        self.nreq = self.nbytes = 0

    def _get(self, a, b):
        req = urllib.request.Request(self.url, headers={"User-Agent": UA, "Range": f"bytes={a}-{b - 1}"})
        ca = "/root/.ccr/ca-bundle.crt"
        ctx = ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()
        proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
        hs = [urllib.request.HTTPSHandler(context=ctx)] + ([urllib.request.ProxyHandler({"https": proxy})] if proxy else [])
        for attempt in range(5):
            try:
                d = urllib.request.build_opener(*hs).open(req, timeout=180).read()
                self.nreq += 1
                self.nbytes += len(d)
                return d
            except Exception as e:  # noqa
                if attempt == 4:
                    raise
                time.sleep(3 * (attempt + 1))

    def preload(self, a, b):
        self.buf0, self.buf = a, self._get(a, b)

    def seekable(self): return True
    def readable(self): return True
    def writable(self): return False
    def tell(self): return self.pos
    def close(self): self.closed = True
    def flush(self): pass

    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else (self.pos + off if whence == 1 else self.size + off)
        return self.pos

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        n = min(n, self.size - self.pos)
        if n <= 0:
            return b""
        a = self.pos
        if a >= self.buf0 and a + n <= self.buf0 + len(self.buf):
            d = self.buf[a - self.buf0:a - self.buf0 + n]
        else:
            d = self._get(a, a + n)
        self.pos += len(d)
        return d


def _ov_list(theme, typ):
    import re
    cp = os.path.join(CACHE, f"ov_list_{theme}_{typ}.json")
    if os.path.exists(cp):
        return json.load(open(cp))
    out, token = [], None
    while True:
        url = OV_BASE + "?list-type=2&prefix=" + urllib.parse.quote(f"release/{OV_RELEASE}/theme={theme}/type={typ}/", safe="")
        if token:
            url += "&continuation-token=" + urllib.parse.quote(token, safe="")
        s = _open(url).decode()
        out += [[k, int(z)] for k, z in zip(re.findall(r"<Key>([^<]+)</Key>", s), re.findall(r"<Size>(\d+)</Size>", s))]
        m = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", s)
        if not m:
            break
        token = m.group(1)
    out = [o for o in out if o[0].endswith(".parquet")]
    json.dump(out, open(cp, "w"))
    return out


def _ov_props(row, name):
    """Flatten one Overture row (python dict) to simple JSON properties."""
    p = {"id": row.get("id"), "subtype": row.get("subtype"), "class": row.get("class")}
    nm = row.get("names") or {}
    if nm.get("primary"):
        p["name"] = nm["primary"]
    for k in ("subclass", "surface", "level", "height", "is_intermittent"):
        if row.get(k) is not None:
            p[k] = row[k]
    st = row.get("source_tags")
    if st:
        p["tags"] = dict(st)
    for k, short in (("road_surface", "road_surface"), ("width_rules", "width_rules"), ("level_rules", "level_rules"),
                     ("subclass_rules", "subclass_rules")):
        v = row.get(k)
        if v:
            p[short] = [{"value": e.get("value"), "between": e.get("between")} for e in v]
    v = row.get("road_flags")
    if v:
        p["road_flags"] = [{"values": e.get("values"), "between": e.get("between")} for e in v]
    v = row.get("routes")
    if v:
        p["routes"] = [e.get("ref") or e.get("name") for e in v]
    src = row.get("sources") or []
    recs = sorted({s.get("record_id") for s in src if s.get("record_id")})
    if recs:
        p["osm"] = recs
    ds = sorted({s.get("dataset") for s in src if s.get("dataset")})
    if ds:
        p["dataset"] = ds
    return p


def fetch_overture(name, force=False):
    """Overture features intersecting BBOX -> data/raw/gis/<name>.geojson (cached per row group)."""
    os.makedirs(CACHE, exist_ok=True)
    os.makedirs(RAW, exist_ok=True)
    out = os.path.join(RAW, name + ".geojson")
    if os.path.exists(out) and not force:
        return json.load(open(out))
    try:
        import pyarrow.parquet as pq
    except ImportError:
        sys.exit("Overture download needs pyarrow (pip install pyarrow) — only for the first, uncached fetch")
    import shapely
    from shapely.geometry import box, mapping
    theme, typ = OV_TYPES[name]
    files = _ov_list(theme, typ)
    ipath = os.path.join(CACHE, f"{name}.index.json")
    index = json.load(open(ipath)) if os.path.exists(ipath) else {}
    X0, Y0, X1, Y1 = BBOX
    qbox = box(*BBOX)
    feats = []
    for fi, (key, size) in enumerate(files):
        rf = pf = None
        if key not in index:           # read the footer once, remember which row groups overlap the bbox
            rf = _RangeFile(OV_BASE + key, size)
            tail = min(size, 4 << 20)
            rf.preload(size - tail, size)
            pf = pq.ParquetFile(rf)
            md = pf.metadata
            hits = []
            for r in range(md.num_row_groups):
                rg = md.row_group(r)
                st = {}
                for c in range(rg.num_columns):
                    col = rg.column(c)
                    if col.path_in_schema.startswith("bbox.") and col.statistics is not None and col.statistics.has_min_max:
                        st[col.path_in_schema] = (col.statistics.min, col.statistics.max)
                if len(st) < 4 or (st["bbox.xmin"][0] <= X1 and st["bbox.xmax"][1] >= X0 and
                                   st["bbox.ymin"][0] <= Y1 and st["bbox.ymax"][1] >= Y0):
                    hits.append(r)
            index[key] = hits
            json.dump(index, open(ipath, "w"))
            log(f"  {name} footer {fi + 1}/{len(files)}: {len(hits)} row groups overlap")
            time.sleep(0.15)
        for r in index[key]:
            cp = os.path.join(CACHE, f"{name}.f{fi:03d}.rg{r:03d}.json")
            if not os.path.exists(cp):
                if pf is None:
                    rf = _RangeFile(OV_BASE + key, size)
                    tail = min(size, 4 << 20)
                    rf.preload(size - tail, size)
                    pf = pq.ParquetFile(rf)
                rg = pf.metadata.row_group(r)
                a = min(min(x for x in (rg.column(c).dictionary_page_offset, rg.column(c).data_page_offset) if x) for c in range(rg.num_columns))
                b = max(rg.column(c).data_page_offset + rg.column(c).total_compressed_size for c in range(rg.num_columns))
                b = max(b, a + sum(rg.column(c).total_compressed_size for c in range(rg.num_columns)))
                rf.preload(a, min(b + 65536, size))
                tb = pf.read_row_group(r)
                bb = tb.column("bbox").to_pylist()
                keep = [i for i, q in enumerate(bb) if q and q["xmin"] <= X1 and q["xmax"] >= X0 and q["ymin"] <= Y1 and q["ymax"] >= Y0]
                rows = tb.take(keep).to_pylist() if keep else []
                part = []
                for row in rows:
                    g = shapely.from_wkb(row["geometry"])
                    if g.is_empty or not g.intersects(qbox):
                        continue
                    part.append({"type": "Feature", "properties": _ov_props(row, name), "geometry": mapping(g)})
                json.dump(part, open(cp, "w"))
                log(f"  {name} file {fi} rg {r}: {tb.num_rows} rows -> {len(part)} features ({rf.nbytes / 1e6:.1f} MB)")
                time.sleep(0.3)
            feats.extend(json.load(open(cp)))
    fc = {"type": "FeatureCollection", "name": name,
          "source": f"{OV_BASE}release/{OV_RELEASE}/theme={theme}/type={typ}/",
          "attribution": "© OpenStreetMap contributors, Overture Maps Foundation (ODbL 1.0)",
          "bbox_query": list(BBOX), "features": feats}
    json.dump(fc, open(out, "w"))
    log(f"  {name}: {len(feats)} features")
    return fc


# ───────────────────────────── NYS orthoimagery (reference raster, never shipped) ─────────────────────────────
ORTHO_URL = "https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer/export"


def fetch_ortho_block(e0, n0, e1, n1, px_w, px_h, name):
    """One JPEG export in UTM 18N (EPSG:32618); cached as data/cache/gis/ortho/<name>.jpg."""
    d = os.path.join(CACHE, "ortho")
    os.makedirs(d, exist_ok=True)
    cp = os.path.join(d, name + ".jpg")
    if not os.path.exists(cp):
        q = {"bbox": f"{e0},{n0},{e1},{n1}", "bboxSR": 32618, "imageSR": 32618, "size": f"{px_w},{px_h}", "format": "jpg", "f": "image"}
        raw = _open(ORTHO_URL + "?" + urllib.parse.urlencode(q))
        if raw[:2] != b"\xff\xd8":
            raise RuntimeError("ortho export did not return a JPEG: " + raw[:200].decode("latin1"))
        open(cp, "wb").write(raw)
        time.sleep(0.5)
    return cp


def fetch_ortho_tiles(grid_x0=-1536.0, grid_z0=-2048.0, nx=8, nz=7, tile=512, px=1024):
    """NYS orthoimagery for every ground tile at 0.5 m/px (reference only: material classification + QA)."""
    E0, N0 = 377961.29, 4700474.84
    out = {}
    for iz in range(nz):
        for ix in range(nx):
            x0, z0 = grid_x0 + ix * tile, grid_z0 + iz * tile
            out[(ix, iz)] = fetch_ortho_block(E0 + x0, N0 - (z0 + tile), E0 + x0 + tile, N0 - z0, px, px, f"o_{ix}_{iz}")
    return out


def fetch_all(force=False):
    cu = {}
    for name, path in CU_LAYERS.items():
        cu[name] = fetch_cu_layer(name, path, force)
        fetch_cu_meta(name, path)
    osm = {n: fetch_overture(n, force) for n in OV_TYPES}
    fetch_ortho_tiles()
    return cu, "overture", osm


if __name__ == "__main__":
    if "--list" in sys.argv:
        for name, path in CU_LAYERS.items():
            p = os.path.join(RAW, name + ".geojson")
            n = len(json.load(open(p))["features"]) if os.path.exists(p) else "-"
            print(f"{name:24s} {n:>6}  {path}")
        for name, (theme, typ) in OV_TYPES.items():
            p = os.path.join(RAW, name + ".geojson")
            n = len(json.load(open(p))["features"]) if os.path.exists(p) else "-"
            print(f"{name:24s} {n:>6}  overture {OV_RELEASE} {theme}/{typ}")
    else:
        fetch_all("--force" in sys.argv)
