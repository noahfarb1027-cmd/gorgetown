#!/usr/bin/env python3
"""Reference helpers for research/art agents. Reference only — never ship these images.

  python3 scripts/ref_tools.py list [--bbox minX,minZ,maxX,maxZ] [--min-area 300]     # buildings table (game coords)
  python3 scripts/ref_tools.py photo "<search words>" <out_prefix> [--n 4] [--w 1000] # Wikimedia Commons thumbnails
  python3 scripts/ref_tools.py ortho <fac_code | x,z> <out.jpg> [--pad 30] [--mpp 0.15]# NYS aerial crop (north up)
  python3 scripts/ref_tools.py fac <fac_code>                                         # Cornell facility facts/description
  Cornell's own photo of each facility (reference only): /tmp/claude-0/ref/fac/<fac_code>.jpg  (Read it)
  NOTE: Wikimedia rate-limits this sandbox hard. `photo` is serialized with a lock and may take 10-60 s; use it only
  when the facility photo is missing or you need another angle.
"""
import json, math, os, signal, ssl, sys, time, urllib.error, urllib.parse, urllib.request
signal.signal(signal.SIGPIPE, signal.SIG_DFL)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = "GorgeTownResearch/0.1 (student game project; reference lookup)"
E0, N0 = 377961.29, 4700474.84

def _open(url, timeout=90):
    ctx = ssl.create_default_context(cafile="/root/.ccr/ca-bundle.crt") if os.path.exists("/root/.ccr/ca-bundle.crt") else ssl.create_default_context()
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    handlers = [urllib.request.HTTPSHandler(context=ctx)]
    if proxy: handlers.append(urllib.request.ProxyHandler({"https": proxy, "http": proxy}))
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(5):
        try:
            return urllib.request.build_opener(*handlers).open(req, timeout=timeout).read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 502, 503) and attempt < 4:
                time.sleep(4 * (attempt + 1) ** 2); continue
            raise

def buildings():
    return json.load(open(os.path.join(ROOT, "client/public/campus/buildings.json")))["buildings"]

def area(ring):
    return abs(sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))) / 2

def cmd_list(argv):
    bbox = None; min_area = 300
    if "--bbox" in argv: bbox = [float(v) for v in argv[argv.index("--bbox") + 1].split(",")]
    if "--min-area" in argv: min_area = float(argv[argv.index("--min-area") + 1])
    rows = []
    for b in buildings():
        r = b["ring"]; cx = sum(p[0] for p in r) / len(r); cz = sum(p[1] for p in r) / len(r)
        if bbox and not (bbox[0] <= cx <= bbox[2] and bbox[1] <= cz <= bbox[3]): continue
        a = area(r)
        if a < min_area: continue
        rows.append((a, b.get("code") or b.get("fac"), b.get("name"), b.get("kind"), b.get("h"), cx, cz))
    rows.sort(key=lambda t: -t[0])
    print("fac\tarea_m2\th_m\tkind\tx\tz\tname")
    for a, code, name, kind, h, cx, cz in rows:
        print(f"{code}\t{a:.0f}\t{h}\t{kind}\t{cx:.0f}\t{cz:.0f}\t{name}")

def cmd_photo(argv):
    q, prefix = argv[0], argv[1]
    n = int(argv[argv.index("--n") + 1]) if "--n" in argv else 4
    w = int(argv[argv.index("--w") + 1]) if "--w" in argv else 1000
    api = "https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode({
        "action": "query", "format": "json", "generator": "search", "gsrsearch": q + " filetype:bitmap", "gsrnamespace": 6,
        "gsrlimit": n, "prop": "imageinfo", "iiprop": "url|size|extmetadata"})
    import fcntl
    lock = open("/tmp/claude-0/ref/.wm.lock", "w"); fcntl.flock(lock, fcntl.LOCK_EX)   # one Wikimedia call at a time, spaced
    stamp = "/tmp/claude-0/ref/.wm.stamp"
    def pace():
        try: dt = time.time() - os.path.getmtime(stamp)
        except OSError: dt = 99
        if dt < 8: time.sleep(8 - dt)
        open(stamp, "w").close()
    pace()
    d = json.loads(_open(api))
    pages = sorted((d.get("query", {}).get("pages", {}) or {}).values(), key=lambda p: p.get("index", 0))
    if not pages: print("no results"); return
    os.makedirs(os.path.dirname(os.path.abspath(prefix)), exist_ok=True)
    for i, p in enumerate(pages):
        ii = (p.get("imageinfo") or [{}])[0]
        url = ii.get("url")   # thumb host is blocked here; fetch the original (skip huge files) and downscale
        if not url or ii.get("size", 0) > 9_000_000: continue
        out = f"{prefix}_{i}.jpg"
        try:
            pace()
            import io
            from PIL import Image
            im = Image.open(io.BytesIO(_open(url))).convert("RGB"); im.thumbnail((w, w)); im.save(out, quality=86)
            lic = (ii.get("extmetadata", {}).get("LicenseShortName", {}) or {}).get("value", "?")
            print(f"{out}\t{p.get('title')}\t{lic}\t{ii.get('descriptionurl')}")
        except Exception as e:
            print("fail", p.get("title"), e)

def cmd_ortho(argv):
    target, out = argv[0], argv[1]
    pad = float(argv[argv.index("--pad") + 1]) if "--pad" in argv else 30
    mpp = float(argv[argv.index("--mpp") + 1]) if "--mpp" in argv else 0.15
    if "," in target:
        x, z = [float(v) for v in target.split(",")]; minx, maxx, minz, maxz = x - pad, x + pad, z - pad, z + pad
    else:
        rings = [b["ring"] for b in buildings() if str(b.get("code") or b.get("fac")) == target]
        if not rings: sys.exit("unknown fac " + target)
        xs = [p[0] for r in rings for p in r]; zs = [p[1] for r in rings for p in r]
        minx, maxx, minz, maxz = min(xs) - pad, max(xs) + pad, min(zs) - pad, max(zs) + pad
    w = min(2000, int((maxx - minx) / mpp)); h = min(2000, int((maxz - minz) / mpp))
    bbox = f"{E0 + minx},{N0 - maxz},{E0 + maxx},{N0 - minz}"
    url = "https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer/export?" + urllib.parse.urlencode({
        "bbox": bbox, "bboxSR": 32618, "imageSR": 32618, "size": f"{w},{h}", "format": "jpg", "f": "image"})
    open(out, "wb").write(_open(url))
    print(f"{out}  covers x[{minx:.0f},{maxx:.0f}] z[{minz:.0f},{maxz:.0f}] north-up, {w}x{h}px")

def cmd_fac(argv):
    p = os.path.join(ROOT, "data/raw/facilities", argv[0] + ".json")
    print(open(p).read() if os.path.exists(p) else "no facility record for " + argv[0])

if __name__ == "__main__":
    if len(sys.argv) < 2: sys.exit(__doc__)
    {"list": cmd_list, "photo": cmd_photo, "ortho": cmd_ortho, "fac": cmd_fac}[sys.argv[1]](sys.argv[2:])
