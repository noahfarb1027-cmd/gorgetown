#!/usr/bin/env python3
"""Fetch raw inputs for the Gorge Town tree layer (cached; re-running is a no-op unless --force).

  data/raw/trees/cu_trees_2024.geojson     Cornell "Tree Inventory 2024" points (layer 0), WGS84
  data/raw/trees/cu_trees_removed.geojson  Cornell "Trees Removed" points (layer 1) — used only to veto
  data/raw/trees/osm_landcover.json        OSM woods / pitches / water / roads (Overpass)
  data/cache/trees/ortho_{rgb,cir}_<i>_<j>.jpg   NYS orthoimagery tiles covering the playable extent (1 m/px)

See data/raw/SOURCES.trees.md for provenance.
"""
import json, os, ssl, sys, time, urllib.error, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "data", "raw", "trees")
CACHE = os.path.join(ROOT, "data", "cache", "trees")
UA = "GorgeTownData/0.2 (student game project; tree layer build)"
E0, N0 = 377961.29, 4700474.84

# Playable extent in game coords (docs/WORLD_FORMAT.md) → UTM 18N
GX0, GX1, GZ0, GZ1 = -1447.3, 2148.7, -2023.2, 1460.8
UE0, UE1 = E0 + GX0, E0 + GX1
UN0, UN1 = N0 - GZ1, N0 - GZ0
# lon/lat envelope that safely contains the extent
LL_BBOX = (-76.5030, 42.4330, -76.4565, 42.4660)

CU = "https://gis.fcs.cornell.edu/arcgis/rest/services/Production/"
# (service/layer, output file) — all Cornell Facilities GIS, WGS84 GeoJSON
CU_LAYERS = [
    ("Trees_2024/MapServer/0", "cu_trees_2024.geojson"),               # Tree Inventory 2024 (live trees)
    ("Trees_2024/MapServer/1", "cu_trees_removed.geojson"),            # Trees Removed (veto only)
    ("Cayuga_Heights_Tree_Inventory/MapServer/0", "cayuga_heights_trees.geojson"),  # village street trees (2016)
    ("BaseMap/MapServer/14", "cu_pavement.geojson"),                   # roads + parking polygons
    ("BaseMap/MapServer/15", "cu_sidewalks.geojson"),
    ("BaseMap/MapServer/16", "cu_water.geojson"),
    ("BaseMap/MapServer/13", "cu_athletics_lines.geojson"),            # field / court / track line work
]
ORTHO = "https://orthos.its.ny.gov/arcgis/rest/services/wms/{svc}/MapServer/export"
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]


def _open(url, timeout=120, data=None):
    ctx = ssl.create_default_context(cafile="/root/.ccr/ca-bundle.crt") if os.path.exists("/root/.ccr/ca-bundle.crt") else ssl.create_default_context()
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    handlers = [urllib.request.HTTPSHandler(context=ctx)]
    if proxy:
        handlers.append(urllib.request.ProxyHandler({"https": proxy, "http": proxy}))
    req = urllib.request.Request(url, headers={"User-Agent": UA}, data=data)
    for attempt in range(5):
        try:
            return urllib.request.build_opener(*handlers).open(req, timeout=timeout).read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 4:
                time.sleep(4 * (attempt + 1) ** 2); continue
            raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt < 4:
                time.sleep(4 * (attempt + 1)); continue
            raise


def log(*a):
    print(*a, flush=True)


def fetch_layer(layer, out, force=False, page=1000):
    """Paginated ArcGIS query of everything intersecting the extent envelope → GeoJSON (WGS84)."""
    if os.path.exists(out) and not force:
        return json.load(open(out))
    feats, off = [], 0
    while True:
        q = {"where": "1=1", "geometry": ",".join(str(v) for v in LL_BBOX), "geometryType": "esriGeometryEnvelope",
             "inSR": "4326", "spatialRel": "esriSpatialRelIntersects", "outFields": "*", "outSR": "4326",
             "orderByFields": "OBJECTID", "f": "geojson", "resultOffset": off, "resultRecordCount": page}
        d = json.loads(_open(CU + layer + "/query?" + urllib.parse.urlencode(q)))
        if "error" in d:
            raise RuntimeError(f"{layer}: {d['error']}")
        fs = d.get("features", [])
        feats += fs
        log(f"  {layer}: offset {off} -> {len(fs)} features")
        if len(fs) < page and not d.get("exceededTransferLimit") and not (d.get("properties") or {}).get("exceededTransferLimit"):
            break
        if not fs:
            break
        off += len(fs)
    ids = {f["properties"]["OBJECTID"] for f in feats}
    assert len(ids) == len(feats), "duplicate OBJECTIDs while paginating"
    gj = {"type": "FeatureCollection", "features": feats}
    os.makedirs(os.path.dirname(out), exist_ok=True)
    json.dump(gj, open(out, "w"), separators=(",", ":"))
    return gj


def ortho_tiles():
    """1 m/px tiles of ≤ 2000 px covering the playable extent (+20 m margin). Returns [(i, j, e0, n0, e1, n1)]."""
    e0, e1 = int(UE0) - 20, int(UE1) + 21
    n0, n1 = int(UN0) - 20, int(UN1) + 21
    out = []
    j, n = 0, n1
    while n > n0:
        nb = max(n - 1800, n0)
        i, e = 0, e0
        while e < e1:
            eb = min(e + 1800, e1)
            out.append((i, j, e, nb, eb, n))
            e = eb; i += 1
        n = nb; j += 1
    return out


def fetch_ortho(svc, tag, force=False, mpp=1.0):
    paths = []
    for i, j, e0, n0, e1, n1 in ortho_tiles():
        p = os.path.join(CACHE, f"ortho_{tag}_{i}_{j}.jpg")
        meta = p[:-4] + ".json"
        if not (os.path.exists(p) and os.path.exists(meta)) or force:
            w, h = int(round((e1 - e0) / mpp)), int(round((n1 - n0) / mpp))
            q = {"bbox": f"{e0},{n0},{e1},{n1}", "bboxSR": 32618, "imageSR": 32618, "size": f"{w},{h}",
                 "format": "jpg", "f": "image"}
            b = _open(ORTHO.format(svc=svc) + "?" + urllib.parse.urlencode(q), timeout=180)
            if b[:2] != b"\xff\xd8":
                raise RuntimeError(f"ortho {tag} {i},{j}: not a JPEG: {b[:200]!r}")
            os.makedirs(CACHE, exist_ok=True)
            open(p, "wb").write(b)
            json.dump({"e0": e0, "n0": n0, "e1": e1, "n1": n1, "w": w, "h": h, "svc": svc}, open(meta, "w"))
            log(f"  ortho {tag} tile {i},{j}: {len(b) // 1024} kB")
        paths.append(p)
    return paths


def fetch_osm(out, force=False):
    if os.path.exists(out) and not force:
        return json.load(open(out))
    s, w, n, e = LL_BBOX[1], LL_BBOX[0], LL_BBOX[3], LL_BBOX[2]
    q = f"""[out:json][timeout:120][bbox:{s},{w},{n},{e}];
(
  way["natural"~"^(wood|water|scrub|wetland)$"];
  relation["natural"~"^(wood|water)$"];
  way["landuse"~"^(forest|reservoir|basin)$"];
  relation["landuse"="forest"];
  way["waterway"];
  way["leisure"~"^(pitch|track|stadium|swimming_pool|golf_course)$"];
  relation["leisure"~"^(pitch|track|golf_course)$"];
  way["golf"];
  way["highway"];
  way["railway"];
  way["amenity"="parking"];
  way["power"="line"];
  way["man_made"~"^(bridge|tower|mast|chimney|water_tower|storage_tank)$"];
  node["man_made"~"^(tower|mast|chimney|water_tower|flagpole)$"];
  node["power"~"^(tower|pole)$"];
  way["building"];
  relation["building"];
);
out body geom;"""
    last = None
    for url in OVERPASS:
        try:
            b = _open(url, timeout=180, data=urllib.parse.urlencode({"data": q}).encode())
            d = json.loads(b)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            json.dump(d, open(out, "w"), separators=(",", ":"))
            log(f"  OSM: {len(d.get('elements', []))} elements from {url}")
            return d
        except Exception as ex:  # noqa
            last = ex; log(f"  overpass {url} failed: {ex}")
    raise RuntimeError(f"all Overpass endpoints failed: {last}")


def main():
    force = "--force" in sys.argv
    for layer, name in CU_LAYERS:
        gj = fetch_layer(layer, os.path.join(RAW, name), force)
        log(f"Cornell GIS {layer}: {len(gj['features'])} features -> data/raw/trees/{name}")
    log("OSM land cover (optional — the build works without it)")
    try:
        fetch_osm(os.path.join(RAW, "osm_landcover.json"), force)
    except Exception as ex:  # noqa
        log(f"  WARNING: OSM not fetched ({ex}); build falls back to LiDAR/imagery-only masks")
    log("NYS orthoimagery (natural colour)")
    fetch_ortho("Latest", "rgb", force)
    log("NYS orthoimagery (colour-infrared)")
    fetch_ortho("Latest_cir", "cir", force)


if __name__ == "__main__":
    main()
