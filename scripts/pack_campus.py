#!/usr/bin/env python3
"""Pack big runtime data for fast loading (lossless at game scale).
  terrain.bin (f32)          -> terrain.u16.bin   (uint16, 3 mm steps)          + pack.json.terrain {min, scale}
  shells.pos.bin (f32 xyz)   -> shells.pos16.bin  (int16 cm, per-building origin) + pack.json.origins[i] (aligned with buildings2.json order)
  shells.idx.bin (u32 local) -> shells.idx16.bin  (uint16; local indices < 65536)
The client prefers the packed files when pack.json exists. Re-run after any shells/terrain rebuild."""
import json, os, numpy as np
D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "client/public/campus")
t = np.fromfile(f"{D}/terrain.bin", np.float32)
bed_p = f"{D}/ground/water_bed.bin"
if os.path.exists(bed_p):   # carve creek/lake beds so water surfaces aren't buried in the DTM
    bed = np.fromfile(bed_p, np.float32)
    ok = np.isfinite(bed); t = t.copy(); t[ok] = np.minimum(t[ok], bed[ok]); print("carved water beds:", int(ok.sum()), "cells")
tmin, tmax = float(t.min()), float(t.max()); scale = (tmax - tmin) / 65535.0
np.round((t - tmin) / scale).astype("<u2").tofile(f"{D}/terrain.u16.bin")
err_t = float(np.abs((np.round((t - tmin) / scale) * scale + tmin) - t).max())
B = json.load(open(f"{D}/buildings2.json"))["buildings"]
pos = np.fromfile(f"{D}/shells.pos.bin", np.float32).reshape(-1, 3)
idx = np.fromfile(f"{D}/shells.idx.bin", np.uint32)
assert idx.max() < 65536
p16 = np.zeros(pos.shape, np.int16); origins = []; err_p = 0.0
for b in B:
    r = b.get("roof") or {}; v0, vn = r.get("v0", 0), r.get("vn", 0)
    if not vn: origins.append([0, 0, 0]); continue
    blk = pos[v0:v0 + vn].astype(np.float64)
    o = np.round(blk.mean(0)); origins.append([int(o[0]), int(o[1]), int(o[2])])
    q = np.round((blk - o) * 100.0)
    assert np.abs(q).max() < 32767, b["id"]
    p16[v0:v0 + vn] = q; err_p = max(err_p, float(np.abs(q / 100.0 + o - blk).max()))
p16.astype("<i2").tofile(f"{D}/shells.pos16.bin"); idx.astype("<u2").tofile(f"{D}/shells.idx16.bin")
json.dump({"terrain": {"min": tmin, "scale": scale}, "origins": origins, "count": len(B)}, open(f"{D}/pack.json", "w"), separators=(",", ":"))
for f in ["terrain.u16.bin", "shells.pos16.bin", "shells.idx16.bin", "pack.json"]:
    print(f"{f:18s} {os.path.getsize(f'{D}/{f}')/1024:8.0f} KB")
print(f"max error: terrain {err_t*1000:.1f} mm, shells {err_p*1000:.1f} mm")
