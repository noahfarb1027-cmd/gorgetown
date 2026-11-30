"""Display-name overrides (data/overrides/renames.json) for build steps that read names straight from raw downloads.

rename(fac, name) -> the name to ship: the override for the facility code, else the override for any record whose raw
name matches a retired name (e.g. an OSM polygon of the same house), else the raw name unchanged.
"""
import json
import os
import re

_P = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "overrides", "renames.json")
_D = json.load(open(_P)) if os.path.exists(_P) else {"names": {}, "retired": []}
_RE = re.compile("|".join(re.escape(r) for r in _D.get("retired", [])), re.I) if _D.get("retired") else None
_FALLBACK = next(iter(_D.get("names", {}).values()), None)


def rename(fac, name):
    if fac and fac in _D.get("names", {}):
        return _D["names"][fac]
    if name and _RE is not None and _RE.search(name):
        return _FALLBACK or "Campus building"
    return name
