#!/usr/bin/env python3
"""Gorge Town ground pipeline — stage 2: classified vectors -> SDF tiles (ground/a_*.png, b_*.png) + previews.

Per tile: every class is rasterised at SS× supersampling (0.125 m), composed into one label map so the classes are
mutually exclusive with coincident boundaries, digitising slivers (< 0.5 m) between adjacent surfaces are closed,
then each class gets an exact Euclidean signed distance which is box-averaged down to the 0.5 m tile grid.
"""
import json, os
import numpy as np
import ground_lib as L
import ground_vectors as GV
from ground_vectors import ASPHALT, CONCRETE, SPECIAL, ATHLETIC, UNPAVED

SS = 4                       # supersampling of the masks before the distance transform
RES = L.RES / SS             # 0.125 m
MARGIN = 10.0                # metres of context around a tile (≥ SDF range + closing radius)
MPX = int(MARGIN / RES)
WPX = L.PX * SS + 2 * MPX
MAT_MAX = 20.0               # a walk pixel takes the material of the nearest inventory line within this distance

# preview colours (brief): grass, asphalt, concrete, pavers, athletic, lines, unpaved, water
COL = {"grass": (0x6f, 0x8a, 0x4e), ASPHALT: (0x3d, 0x3f, 0x42), CONCRETE: (0xb9, 0xb4, 0xa8), SPECIAL: (0xa8, 0x86, 0x6b),
       ATHLETIC: (0x3f, 0x8f, 0x55), "lines": (255, 255, 255), UNPAVED: (0x8a, 0x7a, 0x5c), "water": (0x3b, 0x6e, 0x8f),
       "building": (0x6a, 0x62, 0x5a)}

_G = {}   # worker globals (set before forking)


def tile_origin(ix, iz):
    return L.GRID_X0 + ix * L.TILE, L.GRID_Z0 + iz * L.TILE


def _prep(V, asphalt_walks_as=ASPHALT):
    """Spatial indexes over the classified geometry (built once, shared with forked workers)."""
    from shapely.strtree import STRtree
    groups = {
        "unpaved": V["unpaved"],
        "osm_asphalt": V["osm_asphalt"],
        "athletic": V["athletic"],
        "athletic_hard": V.get("athletic_hard", []),
        "cu_asphalt": V["cu_asphalt"],
        "cu_maint": V["cu_maint"],
        "walk_holes": V["walk_holes"],
        "cu_walk": V["cu_walk"],
        "lines": V["line_polys"],
        "cw": V["cw_bars"],
    }
    for c in (CONCRETE, SPECIAL, ASPHALT, UNPAVED):
        groups[f"osm_walk_{c}"] = [g for g, k in V["osm_walk"] if k == c]
        groups[f"inv_extra_{c}"] = [g for g, k in V["inv_extra"] if k == c]
    _G["geoms"] = {k: np.array(v, dtype=object) for k, v in groups.items()}
    _G["trees"] = {k: STRtree(list(v)) if len(v) else None for k, v in groups.items()}
    inv = [(ln, m) for ln, m, w, t in V["inv"] if m]
    _G["inv_lines"] = np.array([ln for ln, _ in inv], dtype=object)
    _G["inv_mat"] = np.array([m for _, m in inv], dtype=np.uint8)
    _G["inv_tree"] = STRtree(list(_G["inv_lines"]))
    _G["asphalt_walks_as"] = asphalt_walks_as


def _clip(name, bb):
    import shapely
    tree = _G["trees"][name]
    if tree is None:
        return []
    out = []
    for g in _G["geoms"][name][tree.query(bb)]:
        b = g.bounds
        if b[0] >= bb.bounds[0] and b[1] >= bb.bounds[1] and b[2] <= bb.bounds[2] and b[3] <= bb.bounds[3]:
            out.append(g)
            continue
        try:
            c = shapely.intersection(g, bb)
        except Exception:  # noqa
            c = shapely.intersection(shapely.make_valid(g), bb)
        c = L.polygons_only(c)
        if c is not None:
            out.append(c)
    return out


def _disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return (x * x + y * y) <= r * r + 0.5


def tile_labels(ix, iz):
    """Label map (uint8, WPX²: 0 grass … 5 unpaved) and painted-line mask for one tile incl. margin."""
    from shapely.geometry import box
    from scipy.ndimage import distance_transform_edt as edt, binary_dilation, binary_erosion, maximum_filter
    x0, z0 = tile_origin(ix, iz)
    minx, minz = x0 - MARGIN, z0 - MARGIN
    bb = box(minx, minz, minx + WPX * RES, minz + WPX * RES)
    R = lambda name: L.raster_polys(_clip(name, bb), minx, minz, RES, WPX, WPX)
    lab = np.zeros((WPX, WPX), np.uint8)

    def paint(name, code):
        gs = _clip(name, bb)
        if gs:
            lab[L.raster_polys(gs, minx, minz, RES, WPX, WPX)] = code

    paint("unpaved", UNPAVED)
    paint("osm_asphalt", ASPHALT)
    for c in (UNPAVED, ASPHALT, CONCRETE, SPECIAL):
        paint(f"osm_walk_{c}", c)
    paint("athletic", ATHLETIC)
    for c in (UNPAVED, ASPHALT, CONCRETE, SPECIAL):
        paint(f"inv_extra_{c}", c if c != ASPHALT else _G["asphalt_walks_as"])
    paint("cu_maint", ASPHALT)
    gs = _clip("walk_holes", bb)
    if gs:
        hm = L.raster_polys(gs, minx, minz, RES, WPX, WPX)
        lab[hm & (lab == ASPHALT)] = 0
    paint("cu_asphalt", ASPHALT)
    paint("athletic_hard", ATHLETIC)

    walk_g = _clip("cu_walk", bb)
    if walk_g:
        walk = L.raster_polys(walk_g, minx, minz, RES, WPX, WPX)
        # material of the nearest surveyed inventory line (half resolution is plenty for a Voronoi label)
        h = WPX // 2
        idx = _G["inv_tree"].query(bb)
        mat = np.full((WPX, WPX), CONCRETE, np.uint8)
        if len(idx):
            ml = L.raster_lines(list(_G["inv_lines"][idx]), None, minx, minz, RES * 2, h, h, values=_G["inv_mat"][idx])
            if ml.any():
                d, (ri, ci) = edt(ml == 0, return_indices=True)
                m2 = ml[ri, ci]
                m2[d * RES * 2 > MAT_MAX] = CONCRETE
                mat = np.repeat(np.repeat(m2, 2, axis=0), 2, axis=1)
                del d, ri, ci, m2
        if _G["asphalt_walks_as"] != ASPHALT:
            mat[mat == ASPHALT] = _G["asphalt_walks_as"]
        lab[walk] = mat[walk]
        del mat, walk

    # close digitising slivers (< 0.5 m) between neighbouring surfaces; the gap takes a neighbour's class
    any_s = lab > 0
    if any_s.any():
        k = _disk(2)
        closed = binary_erosion(binary_dilation(any_s, structure=k), structure=k, border_value=1)
        gaps = closed & ~any_s
        if gaps.any():
            nb = maximum_filter(lab, footprint=k)
            lab[gaps] = nb[gaps]
        del closed, gaps

    # painted lines: athletics markings everywhere, crosswalk bars only on asphalt
    lines = np.zeros((WPX, WPX), bool)
    gs = _clip("lines", bb)
    if gs:
        L.raster_polys(gs, minx, minz, RES, WPX, WPX, out=lines)
    gs = _clip("cw", bb)
    if gs:
        lines |= L.raster_polys(gs, minx, minz, RES, WPX, WPX) & (lab == ASPHALT)
    return lab, lines


def _pool(sd):
    c = sd[MPX:-MPX, MPX:-MPX]
    return c.reshape(L.PX, SS, L.PX, SS).mean((1, 3))


def build_tile(args):
    """Write a_<ix>_<iz>.png / b_<ix>_<iz>.png. Returns (ix, iz, per-class pixel counts at 0.5 m or None)."""
    ix, iz = args
    from PIL import Image
    lab, lines = tile_labels(ix, iz)
    chans = {}
    for code in (ASPHALT, CONCRETE, SPECIAL, ATHLETIC, UNPAVED):
        m = lab == code
        if m[MPX - 40:-MPX + 40, MPX - 40:-MPX + 40].any():
            chans[code] = L.encode(_pool(L.signed_distance(m, RES)))
    if lines[MPX - 40:-MPX + 40, MPX - 40:-MPX + 40].any():
        chans["lines"] = L.encode(_pool(L.signed_distance(lines, RES)))
    pa, pb = os.path.join(L.OUT, f"a_{ix}_{iz}.png"), os.path.join(L.OUT, f"b_{ix}_{iz}.png")
    if not chans:
        for p in (pa, pb):
            if os.path.exists(p):
                os.remove(p)
        return ix, iz, None
    z = np.zeros((L.PX, L.PX), np.uint8)
    a = np.dstack([chans.get(ASPHALT, z), chans.get(CONCRETE, z), chans.get(SPECIAL, z)])
    b = np.dstack([chans.get(ATHLETIC, z), chans.get("lines", z), chans.get(UNPAVED, z)])
    Image.fromarray(a, "RGB").save(pa, optimize=True)
    Image.fromarray(b, "RGB").save(pb, optimize=True)
    return ix, iz, {str(k): int((v > 127).sum()) for k, v in chans.items()}


def build_tiles(V, tiles=None, workers=2, asphalt_walks_as=ASPHALT):
    import multiprocessing as mp
    os.makedirs(L.OUT, exist_ok=True)
    _prep(V, asphalt_walks_as)
    todo = tiles or [(ix, iz) for iz in range(L.NZ) for ix in range(L.NX)]
    res = []
    if workers > 1 and len(todo) > 1:
        with mp.get_context("fork").Pool(workers, maxtasksperchild=4) as pool:
            for r in pool.imap_unordered(build_tile, todo):
                res.append(r)
                GV.log(f"  tile {r[0]},{r[1]}: {'empty' if r[2] is None else r[2]}")
    else:
        for t in todo:
            r = build_tile(t)
            res.append(r)
            GV.log(f"  tile {r[0]},{r[1]}: {'empty' if r[2] is None else r[2]}")
    return res


# ───────────────────────────── reading tiles back (previews, stats, QA) ─────────────────────────────
def present_tiles():
    out = []
    for iz in range(L.NZ):
        for ix in range(L.NX):
            if os.path.exists(os.path.join(L.OUT, f"a_{ix}_{iz}.png")):
                out.append((ix, iz))
    return out


def mosaic_distance(x0, z0, x1, z1):
    """Decode the written tiles over a game bbox -> dict channel -> signed distance (m) at 0.5 m/px, plus origin."""
    from PIL import Image
    c0 = int(np.floor((x0 - L.GRID_X0) / L.RES)); c1 = int(np.ceil((x1 - L.GRID_X0) / L.RES))
    r0 = int(np.floor((z0 - L.GRID_Z0) / L.RES)); r1 = int(np.ceil((z1 - L.GRID_Z0) / L.RES))
    W, H = c1 - c0, r1 - r0
    names = [ASPHALT, CONCRETE, SPECIAL, ATHLETIC, "lines", UNPAVED]
    out = {k: np.full((H, W), -L.RANGE, np.float32) for k in names}
    for iz in range(max(r0 // L.PX, 0), min((r1 - 1) // L.PX, L.NZ - 1) + 1):
        for ix in range(max(c0 // L.PX, 0), min((c1 - 1) // L.PX, L.NX - 1) + 1):
            pa = os.path.join(L.OUT, f"a_{ix}_{iz}.png")
            if not os.path.exists(pa):
                continue
            a = np.asarray(Image.open(pa).convert("RGB")); b = np.asarray(Image.open(os.path.join(L.OUT, f"b_{ix}_{iz}.png")).convert("RGB"))
            tc0, tr0 = ix * L.PX, iz * L.PX
            sc0, sr0 = max(c0, tc0), max(r0, tr0)
            sc1, sr1 = min(c1, tc0 + L.PX), min(r1, tr0 + L.PX)
            for k, arr in zip(names, [a[..., 0], a[..., 1], a[..., 2], b[..., 0], b[..., 1], b[..., 2]]):
                out[k][sr0 - r0:sr1 - r0, sc0 - c0:sc1 - c0] = L.decode(arr[sr0 - tr0:sr1 - tr0, sc0 - tc0:sc1 - tc0])
    return out, L.GRID_X0 + c0 * L.RES, L.GRID_Z0 + r0 * L.RES


def composite(D, aa=0.25):
    """Colour image from decoded distances, composited in the client's order (dirt, turf, asphalt, walk, pavers, lines)."""
    H, W = D[ASPHALT].shape
    img = np.empty((H, W, 3), np.float32)
    img[:] = COL["grass"]
    for k in (UNPAVED, ATHLETIC, ASPHALT, CONCRETE, SPECIAL, "lines"):
        cov = np.clip(0.5 + D[k] / (2 * aa), 0, 1)[..., None]
        img = img * (1 - cov) + np.array(COL[k], np.float32) * cov
    return img


def draw_polys(img, geoms, x0, z0, res, color, alpha=1.0):
    m = L.raster_polys(geoms, x0, z0, res, img.shape[1], img.shape[0])
    img[m] = img[m] * (1 - alpha) + np.array(color, np.float32) * alpha
    return img


def water_geoms():
    from shapely.geometry import Polygon
    p = os.path.join(L.CAMPUS, "water.json")
    out = []
    if os.path.exists(p):
        for w in json.load(open(p)):
            try:
                g = Polygon(w["ring"], w.get("holes") or [])
                out.append(g if g.is_valid else g.buffer(0))
            except Exception:  # noqa
                pass
    return out


def render_preview(x0, z0, x1, z1, mpp, path, buildings=None):
    """Preview rendered from the written tiles (+ water.json). mpp must be a multiple of 0.5."""
    from PIL import Image
    D, ox, oz = mosaic_distance(x0, z0, x1, z1)
    img = composite(D)
    wg = water_geoms()
    if wg:
        draw_polys(img, wg, ox, oz, L.RES, COL["water"])
    if buildings:
        draw_polys(img, buildings, ox, oz, L.RES, COL["building"])
    # crop to the exact frame, then box-filter down to mpp
    c0 = int(round((x0 - ox) / L.RES)); r0 = int(round((z0 - oz) / L.RES))
    w = int(round((x1 - x0) / L.RES)); h = int(round((z1 - z0) / L.RES))
    img = img[r0:r0 + h, c0:c0 + w]
    f = int(round(mpp / L.RES))
    im = Image.fromarray(np.clip(np.rint(img), 0, 255).astype(np.uint8), "RGB")
    if f > 1:
        im = im.resize((int(round(w / f)), int(round(h / f))), Image.BOX)
    im.save(path, optimize=True)
    return im.size


def coverage():
    """% of the playable extent per class, measured on the written tiles."""
    x0, z0, x1, z1 = L.extent()
    D, ox, oz = mosaic_distance(x0, z0, x1, z1)
    c0 = int(round((x0 - ox) / L.RES)); r0 = int(round((z0 - oz) / L.RES))
    w = int(round((x1 - x0) / L.RES)); h = int(round((z1 - z0) / L.RES))
    n = float(w * h)
    out = {}
    for k in (ASPHALT, CONCRETE, SPECIAL, ATHLETIC, UNPAVED, "lines"):
        out[GV.CLASS_NAMES.get(k, k)] = round(100 * float((D[k][r0:r0 + h, c0:c0 + w] > 0).sum()) / n, 3)
    return out
