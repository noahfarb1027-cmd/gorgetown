#!/usr/bin/env python3
"""Gorge Town shells: fetch non-Cornell building footprints from OpenStreetMap.

  python3 scripts/shells_osm.py [--force] [--overture-only]

Writes data/raw/osm_buildings.geojson (WGS84 FeatureCollection; one feature per OSM building way / relation in
lon -76.5020..-76.4575, lat 42.4335..42.4655; properties: osm = "w<wayId>" | "r<relationId>", name, tags...).
© OpenStreetMap contributors, ODbL 1.0.

Two routes to the same OSM data:
  1. Overpass API  https://overpass-api.de/api/interpreter  (`way["building"]` + `relation["building"]`, out geom).
     From the build sandbox every connection to Overpass was reset (2026-11-27, 30+ attempts over 35 min), so:
  2. Overture Maps release (OSM-derived GeoParquet on S3, theme=buildings/type=building); only rows whose `sources`
     name the OpenStreetMap dataset are kept, and their OSM record ids ("w123@7") give the way / relation id.
     Needs `pyarrow` for the first, uncached fetch only (not needed to rebuild from data/raw/osm_buildings.geojson):
        pip install --target <dir> pyarrow ; PYTHONPATH=<dir> python3 scripts/shells_osm.py
     The file footers (row-group bbox statistics) of the 512 parquet files are read with HTTP range requests and
     cached in data/cache/shells/overture/, then only the row groups overlapping the bbox are downloaded.

Deduplication against Cornell footprints (> 30 % overlap -> dropped) happens at load time in shells_lib.load_osm_polys().
"""
import json
import os
import re
import ssl
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "raw", "osm_buildings.geojson")
CACHE = os.path.join(ROOT, "data", "cache", "shells", "overture")
URL = "https://overpass-api.de/api/interpreter"
W, S, E, N = -76.5020, 42.4335, -76.4575, 42.4655
QUERY = f"""[out:json][timeout:180];
(
  way["building"]({S},{W},{N},{E});
  relation["building"]({S},{W},{N},{E});
);
out geom;
"""
OV_BASE = "https://overturemaps-us-west-2.s3.amazonaws.com/"
OV_RELEASE = "2026-11-18.0"
OV_PREFIX = f"release/{OV_RELEASE}/theme=buildings/type=building/"
UA = "campus-map-build/0.1"


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ───────────────────────── Overpass ─────────────────────────
def overpass(tries=2):
    tmp = OUT + ".overpass.part"
    for i in range(tries):
        r = subprocess.run(["curl", "-sS", "-m", "240", "-o", tmp, "-w", "%{http_code}", "-H", "User-Agent: " + UA,
                            "--data-urlencode", "data=" + QUERY, URL], capture_output=True, text=True)
        if r.returncode == 0 and r.stdout.strip() == "200":
            try:
                d = json.load(open(tmp))
                os.remove(tmp)
                if d.get("elements"):
                    return d
            except Exception as e:  # noqa
                log("overpass: bad json", e)
        log(f"overpass attempt {i + 1}: rc={r.returncode} http={r.stdout.strip()} {r.stderr.strip()[:100]}")
        time.sleep(5)
    if os.path.exists(tmp):
        os.remove(tmp)
    return None


def overpass_to_geojson(d):
    feats = []
    for el in d["elements"]:
        tags = el.get("tags", {})
        if el["type"] == "way":
            g = el.get("geometry") or []
            if len(g) < 4:
                continue
            ring = [[p["lon"], p["lat"]] for p in g]
            if ring[0] != ring[-1]:
                continue
            geom = {"type": "Polygon", "coordinates": [ring]}
            oid = f"w{el['id']}"
        elif el["type"] == "relation":
            from shapely.geometry import LineString, mapping
            from shapely.ops import polygonize, unary_union
            outer = [LineString([(p["lon"], p["lat"]) for p in m["geometry"]]) for m in el.get("members", [])
                     if m["type"] == "way" and m.get("geometry") and m.get("role") != "inner"]
            inner = [LineString([(p["lon"], p["lat"]) for p in m["geometry"]]) for m in el.get("members", [])
                     if m["type"] == "way" and m.get("geometry") and m.get("role") == "inner"]
            if not outer:
                continue
            op = unary_union(list(polygonize(unary_union(outer))))
            if inner:
                op = op.difference(unary_union(list(polygonize(unary_union(inner)))))
            if op.is_empty:
                continue
            geom = mapping(op)
            oid = f"r{el['id']}"
        else:
            continue
        p = {"osm": oid, "tags": tags}
        if tags.get("name"):
            p["name"] = tags["name"]
        feats.append({"type": "Feature", "properties": p, "geometry": geom})
    return feats


# ───────────────────────── Overture (OSM-derived) ─────────────────────────
def _opener():
    ca = "/root/.ccr/ca-bundle.crt"
    ctx = ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    hs = [urllib.request.HTTPSHandler(context=ctx)] + ([urllib.request.ProxyHandler({"https": proxy})] if proxy else [])
    return urllib.request.build_opener(*hs)


def http_get(url, rng=None, timeout=180):
    h = {"User-Agent": UA}
    if rng:
        h["Range"] = f"bytes={rng[0]}-{rng[1] - 1}"
    for attempt in range(6):
        try:
            return _opener().open(urllib.request.Request(url, headers=h), timeout=timeout).read()
        except Exception as e:  # noqa
            if attempt == 5:
                raise
            time.sleep(2 * (attempt + 1))


class RangeFile:
    """Seekable read-only file over HTTP range requests with preloaded spans."""

    def __init__(self, url, size):
        self.url, self.size, self.pos = url, size, 0
        self.spans = []  # (start, bytes)
        self.closed = False
        self.nbytes = 0

    def preload(self, a, b, data=None):
        if data is None:
            data = http_get(self.url, (a, b))
            self.nbytes += len(data)
        self.spans.append((a, data))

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
        for s0, buf in self.spans:
            if a >= s0 and a + n <= s0 + len(buf):
                d = buf[a - s0:a - s0 + n]
                break
        else:
            d = http_get(self.url, (a, a + n))
            self.nbytes += len(d)
        self.pos += len(d)
        return d


def ov_list():
    cp = os.path.join(CACHE, "list.json")
    if os.path.exists(cp):
        return json.load(open(cp))
    out, token = [], None
    while True:
        url = OV_BASE + "?list-type=2&prefix=" + urllib.parse.quote(OV_PREFIX, safe="")
        if token:
            url += "&continuation-token=" + urllib.parse.quote(token, safe="")
        s = http_get(url).decode()
        out += [[k, int(z)] for k, z in zip(re.findall(r"<Key>([^<]+)</Key>", s), re.findall(r"<Size>(\d+)</Size>", s))]
        m = re.search(r"<NextContinuationToken>([^<]+)</NextContinuationToken>", s)
        if not m:
            break
        token = m.group(1)
    out = [o for o in out if o[0].endswith(".parquet")]
    json.dump(out, open(cp, "w"))
    return out


def ov_footer(key, size):
    """Tail bytes holding the parquet footer -> (tail_start, bytes). Cached on disk."""
    cp = os.path.join(CACHE, "footer_" + re.sub(r"[^0-9A-Za-z]+", "_", key[len(OV_PREFIX):])[:40] + ".bin")
    if os.path.exists(cp):
        d = open(cp, "rb").read()
        return size - len(d), d
    tail = http_get(OV_BASE + key, (size - 65536, size))
    flen = int.from_bytes(tail[-8:-4], "little")
    need = flen + 8
    if need > len(tail):
        tail = http_get(OV_BASE + key, (size - need, size))
    else:
        tail = tail[-need:]
    open(cp, "wb").write(tail)
    return size - len(tail), tail


def ov_hits(key, size):
    """Row groups of one file whose bbox statistics overlap the query bbox."""
    import pyarrow.parquet as pq
    a, tail = ov_footer(key, size)
    rf = RangeFile(OV_BASE + key, size)
    rf.preload(a, size, tail)
    md = pq.ParquetFile(rf).metadata
    hits = []
    for r in range(md.num_row_groups):
        rg = md.row_group(r)
        st = {}
        for c in range(rg.num_columns):
            col = rg.column(c)
            if col.path_in_schema.startswith("bbox.") and col.statistics is not None and col.statistics.has_min_max:
                st[col.path_in_schema] = (col.statistics.min, col.statistics.max)
        if len(st) < 4 or (st["bbox.xmin"][0] <= E and st["bbox.xmax"][1] >= W and
                           st["bbox.ymin"][0] <= N and st["bbox.ymax"][1] >= S):
            hits.append(r)
    return hits


def overture():
    import pyarrow.parquet as pq
    import shapely
    from shapely.geometry import box, mapping
    os.makedirs(CACHE, exist_ok=True)
    files = ov_list()
    ipath = os.path.join(CACHE, "index.json")
    index = json.load(open(ipath)) if os.path.exists(ipath) else {}
    todo = [(k, z) for k, z in files if k not in index]
    log(f"overture: {len(files)} files, {len(todo)} footers to read")

    def one(kz):
        return kz[0], ov_hits(*kz)

    with ThreadPoolExecutor(3) as ex:
        for n, (k, hits) in enumerate(ex.map(one, todo)):
            index[k] = hits
            if n % 25 == 0 or hits:
                log(f"  footer {n + 1}/{len(todo)} hits={hits}")
                json.dump(index, open(ipath, "w"))
    json.dump(index, open(ipath, "w"))
    qbox = box(W, S, E, N)
    feats, n_all = [], 0
    cols = ["id", "geometry", "bbox", "sources", "names", "subtype", "class", "height", "num_floors", "roof_shape",
            "is_underground", "has_parts", "level"]
    for fi, (key, size) in enumerate(files):
        for r in index.get(key, []):
            cp = os.path.join(CACHE, f"rows_f{fi:03d}_rg{r:03d}.json")
            if not os.path.exists(cp):
                a, tail = ov_footer(key, size)
                rf = RangeFile(OV_BASE + key, size)
                rf.preload(a, size, tail)
                pf = pq.ParquetFile(rf)
                rg = pf.metadata.row_group(r)
                names = {rg.column(c).path_in_schema: c for c in range(rg.num_columns)}
                use = [c for c in cols if any(n == c or n.startswith(c + ".") for n in names)]
                # preload each needed column chunk (contiguous per column) with as few requests as possible
                spans = []
                for n, c in names.items():
                    if n.split(".")[0] in use:
                        col = rg.column(c)
                        st = min(x for x in (col.dictionary_page_offset, col.data_page_offset) if x)
                        spans.append((st, st + col.total_compressed_size))
                spans.sort()
                merged = []
                for s0, s1 in spans:
                    if merged and s0 - merged[-1][1] < 262144:
                        merged[-1][1] = max(merged[-1][1], s1)
                    else:
                        merged.append([s0, s1])
                for s0, s1 in merged:
                    rf.preload(s0, min(s1 + 1024, size))
                tb = pf.read_row_group(r, columns=use)
                bb = tb.column("bbox").to_pylist()
                keep = [i for i, q in enumerate(bb) if q and q["xmin"] <= E and q["xmax"] >= W and q["ymin"] <= N and q["ymax"] >= S]
                rows = tb.take(keep).to_pylist() if keep else []
                part = []
                for row in rows:
                    g = shapely.from_wkb(row["geometry"])
                    if g.is_empty or not g.intersects(qbox):
                        continue
                    src = row.get("sources") or []
                    p = {"overture_id": row.get("id"),
                         "dataset": sorted({s.get("dataset") for s in src if s.get("dataset")}),
                         "records": sorted({s.get("record_id") for s in src if s.get("record_id")})}
                    nm = row.get("names") or {}
                    if nm.get("primary"):
                        p["name"] = nm["primary"]
                    for k in ("subtype", "class", "height", "num_floors", "roof_shape", "is_underground", "has_parts", "level"):
                        if row.get(k) is not None:
                            p[k] = row[k]
                    part.append({"type": "Feature", "properties": p, "geometry": mapping(g)})
                json.dump(part, open(cp, "w"))
                log(f"  file {fi} rg {r}: {tb.num_rows} rows -> {len(part)} in bbox ({rf.nbytes / 1e6:.1f} MB)")
            feats.extend(json.load(open(cp)))
    n_all = len(feats)
    out = []
    for f in feats:
        p = f["properties"]
        if "OpenStreetMap" not in p.get("dataset", []):
            continue
        rec = [r for r in p.get("records", []) if re.match(r"^[wr]\d+", r or "")]
        if not rec:
            continue
        p["osm"] = rec[0].split("@")[0]
        out.append(f)
    log(f"overture: {n_all} buildings in bbox, {len(out)} from OpenStreetMap")
    return out, n_all


def main():
    if os.path.exists(OUT) and "--force" not in sys.argv:
        print("exists:", OUT)
        return 0
    feats, src, extra = None, None, {}
    if "--overture-only" not in sys.argv:
        d = overpass()
        if d:
            feats = overpass_to_geojson(d)
            src = f"Overpass API {URL} (osm_base {d.get('osm3s', {}).get('timestamp_osm_base')})"
    if feats is None:
        feats, n_all = overture()
        src = f"Overture Maps {OV_RELEASE} {OV_BASE}{OV_PREFIX} (rows sourced from OpenStreetMap only)"
        extra = {"overture_buildings_in_bbox": n_all}
    fc = {"type": "FeatureCollection", "name": "osm_buildings", "source": src, "fetched": time.strftime("%Y-%m-%d"),
          "attribution": "© OpenStreetMap contributors (ODbL 1.0)", "bbox_query": [W, S, E, N], **extra, "features": feats}
    json.dump(fc, open(OUT, "w"))
    log(f"wrote {OUT}: {len(feats)} features from {src}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
