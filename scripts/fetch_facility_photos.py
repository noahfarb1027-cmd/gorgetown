#!/usr/bin/env python3
"""Download Cornell facility photos as REFERENCE ONLY into /tmp (never into the repo / never shipped)."""
import concurrent.futures as cf, io, json, os, ssl, sys, urllib.request
from PIL import Image
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = "/tmp/claude-0/ref/fac"; os.makedirs(OUT, exist_ok=True)
ctx = ssl.create_default_context(cafile="/root/.ccr/ca-bundle.crt")
proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
op = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx), *( [urllib.request.ProxyHandler({"https": proxy})] if proxy else []))
def one(code):
    out = os.path.join(OUT, f"{code}.jpg")
    if os.path.exists(out) or os.path.exists(out + ".none"): return
    try:
        raw = op.open(f"https://findfacilities-prod.fcs.cornell.edu/facilityimage/{code}", timeout=120).read()
        im = Image.open(io.BytesIO(raw)).convert("RGB"); im.thumbnail((1200, 1200)); im.save(out, quality=86)
    except Exception as e:
        open(out + ".none", "w").write(str(e)[:200])
codes = sorted(f[:-5] for f in os.listdir(os.path.join(ROOT, "data/raw/facilities")))
with cf.ThreadPoolExecutor(6) as ex: list(ex.map(one, codes))
print("photos:", len([f for f in os.listdir(OUT) if f.endswith(".jpg")]), "missing:", len([f for f in os.listdir(OUT) if f.endswith(".none")]))
