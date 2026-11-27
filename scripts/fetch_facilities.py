#!/usr/bin/env python3
"""Scrape Cornell 'Find Facilities' pages (public) for every facility code in the buildings layer → data/raw/facilities/<code>.json"""
import concurrent.futures as cf, html, json, os, re, ssl, sys, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data/raw/facilities"); os.makedirs(OUT, exist_ok=True)
ctx = ssl.create_default_context(cafile="/root/.ccr/ca-bundle.crt") if os.path.exists("/root/.ccr/ca-bundle.crt") else ssl.create_default_context()
proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
hs = [urllib.request.HTTPSHandler(context=ctx)] + ([urllib.request.ProxyHandler({"https": proxy})] if proxy else [])
op = urllib.request.build_opener(*hs)
def text(s):
    s = re.sub(r"<script.*?</script>|<style.*?</style>", "", s, flags=re.S); s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()
def grab(t, a, b_list):
    i = t.find(a)
    if i < 0: return None
    i += len(a); j = min([t.find(b, i) for b in b_list if t.find(b, i) >= 0] or [i + 400])
    return t[i:j].strip(" :") or None
def one(code):
    out = os.path.join(OUT, f"{code}.json")
    if os.path.exists(out): return
    try:
        raw = op.open(f"https://findfacilities-prod.fcs.cornell.edu/facilitypage/{code}", timeout=40).read().decode("utf8", "ignore")
    except Exception as e:
        print(code, "ERR", e); return
    t = text(raw)
    i = t.find(f"{code} - ")
    if i < 0: print(code, "no record"); return
    t = t[i:]
    keys = ["911 Address", "Link to Map", "Construction Date:", "Gross Area:", "Net Area:", "Campus Zone:", "Jurisdiction:", "State Owned:", "Historic Building:", "Historic District:", "Building Coordinator", "Architect:", "Facility Description", "Building Hours", "Departments", "Footer", "©"]
    rec = {"fac": code, "name": grab(t, f"{code} - ", keys), "address": grab(t, "911 Address", keys), "built": grab(t, "Construction Date:", keys),
           "gsf": grab(t, "Gross Area:", keys), "zone": grab(t, "Campus Zone:", keys), "historic": grab(t, "Historic Building:", keys),
           "district": grab(t, "Historic District:", keys), "architect": grab(t, "Architect:", keys)}
    d = t.find("Facility Description")
    if d >= 0:
        desc = t[d + len("Facility Description"):]
        for stop in ["Building Hours", "Departments in", "Related Links", "Cornell University ©", "Contact FCS", "Footer"]:
            k = desc.find(stop)
            if k >= 0: desc = desc[:k]
        rec["description"] = desc.strip()[:4000]
    json.dump(rec, open(out, "w"), indent=1)
codes = sorted({str(b.get("code")) for b in json.load(open(os.path.join(ROOT, "client/public/campus/buildings.json")))["buildings"] if b.get("code")})
with cf.ThreadPoolExecutor(8) as ex: list(ex.map(one, codes))
print("done", len(os.listdir(OUT)), "of", len(codes))
