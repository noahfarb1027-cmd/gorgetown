#!/usr/bin/env python3
"""Gorge Town ground pipeline — stage 3: water.json, ground/stairs.json, ground/roads.json, props.json."""
import json, math, os
import numpy as np
import ground_lib as L
import ground_vectors as GV

log = GV.log
R2 = lambda v: round(float(v), 2)


def _ring(coords, nd=2):
    pts = [[round(float(x), nd), round(float(z), nd)] for x, z in coords]
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts.pop()
    out = []
    for p in pts:
        if not out or out[-1] != p:
            out.append(p)
    return out


def _bearing(dx, dz):
    """Bearing of a direction vector in game coords: 0° = north (−z), 90° = east (+x)."""
    return round(math.degrees(math.atan2(dx, -dz)) % 360, 1)


def _extent_box(pad=0.0):
    from shapely.geometry import box
    x0, z0, x1, z1 = L.extent()
    return box(x0 - pad, z0 - pad, x1 + pad, z1 + pad)


# ───────────────────────────── water ─────────────────────────────
def _pava(y, w):
    """Weighted isotonic (non-decreasing) regression — pool adjacent violators."""
    y = list(map(float, y)); w = list(map(float, w))
    vals, wts, cnt = [], [], []
    for yi, wi in zip(y, w):
        vals.append(yi); wts.append(wi); cnt.append(1)
        while len(vals) > 1 and vals[-2] > vals[-1]:
            v = (vals[-2] * wts[-2] + vals[-1] * wts[-1]) / (wts[-2] + wts[-1])
            wts[-2] += wts[-1]; cnt[-2] += cnt[-1]; vals[-2] = v
            vals.pop(); wts.pop(); cnt.pop()
    out = []
    for v, c in zip(vals, cnt):
        out += [v] * c
    return np.array(out)


def _levels(lidar, g):
    """LiDAR elevations (game y) of 1 m cells inside polygon g: (xs, zs, water_class_y, ground_y)."""
    import shapely
    b = g.bounds
    dtm, wx0, wz0 = lidar.window("dtm", b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1)
    wat, _, _ = lidar.window("water", b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1)
    if dtm.size == 0:
        return np.empty(0), np.empty(0), np.empty(0), np.empty(0)
    rr, cc = np.mgrid[0:dtm.shape[0], 0:dtm.shape[1]]
    xs = wx0 + cc + 0.5; zs = wz0 + rr + 0.5
    m = shapely.contains_xy(g, xs, zs)
    return xs[m], zs[m], wat[m], dtm[m]


def _flat_level(lidar, g, terrain=None):
    xs, zs, wat, dtm = _levels(lidar, g)
    w = wat[np.isfinite(wat)]
    if len(w) >= 10:
        return float(np.median(w)), "lidar water class"
    d = dtm[np.isfinite(dtm)]
    if len(d) >= 5:
        return float(np.percentile(d, 10)), "lidar ground p10"
    # no returns at all inside: lowest ground around the shore
    ring = g.buffer(2.0).difference(g)
    xs, zs, wat, dtm = _levels(lidar, ring)
    d = dtm[np.isfinite(dtm)]
    if len(d):
        return float(np.percentile(d, 10)), "shore ground p10"
    c = np.asarray(g.exterior.coords)
    return float(np.min(terrain.height(c[:, 0], c[:, 1]))) if terrain is not None else 0.0, "game terrain"


def _creek_profile(lidar, g, bin_m=6.0):
    """Station (distance along the channel) and monotone water level for a creek polygon.
    Returns (cKDTree over cell centres, station per cell, f(station) -> level) or None."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    from scipy.spatial import cKDTree
    xs, zs, wat, dtm = _levels(lidar, g.buffer(0.75))
    if len(xs) < 4:
        return None
    e = np.fmin(wat, dtm)                       # water-class return if there is one, else lowest ground return
    n = len(xs)
    key = {(int(x), int(z)): i for i, (x, z) in enumerate(zip(np.floor(xs), np.floor(zs)))}
    ii, jj, ww = [], [], []
    for (x, z), i in key.items():
        for dx, dz, w in ((1, 0, 1.0), (0, 1, 1.0), (1, 1, 1.4142), (1, -1, 1.4142)):
            j = key.get((x + dx, z + dz))
            if j is not None:
                ii.append(i); jj.append(j); ww.append(w)
    G = coo_matrix((ww, (ii, jj)), shape=(n, n)).tocsr()
    G = G + G.T
    d0 = dijkstra(G, indices=0)
    d0[~np.isfinite(d0)] = -1
    a = int(np.argmax(d0))
    s = dijkstra(G, indices=a)
    fin = np.isfinite(s)
    if not fin.all():                           # disconnected slivers: station from nearest connected cell
        t = cKDTree(np.column_stack([xs[fin], zs[fin]]))
        _, k = t.query(np.column_stack([xs[~fin], zs[~fin]]))
        s[~fin] = s[fin][k]
    nb = max(int(np.ceil(s.max() / bin_m)), 1)
    bi = np.minimum((s / bin_m).astype(int), nb - 1)
    zb = np.full(nb, np.nan); wb = np.zeros(nb)
    for b in range(nb):
        v = e[(bi == b) & np.isfinite(e)]
        if len(v):
            zb[b] = np.percentile(v, 25); wb[b] = len(v)
    ok = np.isfinite(zb)
    if ok.sum() == 0:
        return None
    zb = np.interp(np.arange(nb), np.flatnonzero(ok), zb[ok]); wb[~ok] = 0.1
    # orient: station must increase upstream
    third = max(nb // 3, 1)
    if np.average(zb[:third], weights=wb[:third]) > np.average(zb[-third:], weights=wb[-third:]):
        s = s.max() - s
        zb = zb[::-1]; wb = wb[::-1]
    iso = _pava(zb, wb)
    centres = (np.arange(nb) + 0.5) * bin_m
    tree = cKDTree(np.column_stack([xs, zs]))
    return tree, s, (lambda st: np.interp(st, centres, iso)), float(iso.min()), float(iso.max())


def _densify(coords, step):
    a = np.asarray(coords, float)
    out = [a[0]]
    for p, q in zip(a[:-1], a[1:]):
        d = float(np.hypot(*(q - p)))
        n = max(int(np.ceil(d / step)), 1)
        for k in range(1, n + 1):
            out.append(p + (q - p) * k / n)
    return np.array(out)


def build_water(lay, lidar, terrain):
    import shapely
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    ext = _extent_box(1.5)            # LiDAR (levels) ends ~2 m beyond the terrain grid
    named_lines = [(p.get("name"), p.get("class"), g) for p, g in lay["ov_water"] if g.geom_type in ("LineString", "MultiLineString")]
    osm_polys = [(p, g) for p, g in lay["ov_water"] if g.geom_type in ("Polygon", "MultiPolygon")]

    items = []      # (name, kind, polygon, source)
    cu_union = []
    for p, g in lay["cu_water"]:
        g = L.polygons_only(shapely.intersection(g, ext))
        if g is None:
            continue
        nm = (p.get("COMMENTS") or "").strip().title() or None
        if nm == "Cayuga Lake":
            nm = "Cayuga Lake"
        for q in L.iter_polys(g):
            if q.area < 4:
                continue
            cu_union.append(q)
            name, kind = nm, None
            if name is None:
                # name from the OSM waterway that runs through it / the OSM water body it overlaps
                best = (0.0, None, None)
                for n2, c2, ln in named_lines:
                    if n2 and ln.intersects(q):
                        ll = ln.intersection(q).length
                        if ll > best[0]:
                            best = (ll, n2, c2)
                if best[1] and best[0] > 5:
                    name, kind = best[1], "creek"
                else:
                    for p2, g2 in osm_polys:
                        if p2.get("name") and g2.intersects(q) and g2.intersection(q).area > 0.3 * min(q.area, g2.area):
                            name = p2["name"]
            if kind is None:
                low = (name or "").lower()
                if "lake" in low:
                    kind = "lake"
                elif any(k in low for k in ("creek", "brook", "inlet", "river")):
                    kind = "creek"
                else:
                    # unnamed: long thin shapes are channels
                    mrr = q.minimum_rotated_rectangle
                    xs, zs = mrr.exterior.coords.xy
                    e1 = math.hypot(xs[1] - xs[0], zs[1] - zs[0]); e2 = math.hypot(xs[2] - xs[1], zs[2] - zs[1])
                    kind = "creek" if max(e1, e2) > 6 * max(min(e1, e2), 1e-3) and q.area > 150 else "pond"
            items.append((name, kind, q, "Cornell Water Features"))
    cu_u = unary_union(cu_union) if cu_union else Polygon()

    # OSM water bodies Cornell does not have (ponds, pools)
    for p, g in osm_polys:
        g2 = L.polygons_only(shapely.intersection(g, ext))
        if g2 is None:
            continue
        for q in L.iter_polys(g2):
            if q.area < 6 or q.intersection(cu_u).area > 0.2 * q.area:
                continue
            cls = p.get("class")
            kind = "pool" if cls == "swimming_pool" else "lake" if cls == "lake" else "creek" if cls in ("river", "stream") else "pond"
            items.append((p.get("name"), kind, q, "OpenStreetMap"))
    osm_u = unary_union([q for _, _, q, s in items if s == "OpenStreetMap"]) if items else Polygon()

    # OSM streams that exist only as centre-lines (Wee Stinky Creek, Pleasant Grove Brook, upper Cascadilla …)
    by_name = {}
    for p, g in lay["ov_water"]:
        if g.geom_type not in ("LineString", "MultiLineString") or p.get("class") not in ("stream", "river"):
            continue
        t = p.get("tags") or {}
        if t.get("tunnel") or p.get("is_intermittent") is True:
            continue
        try:
            w = float(str(t.get("width", "")).split()[0])
        except (ValueError, IndexError):
            w = 1.6 if p.get("class") == "stream" else 4.0
        part = shapely.intersection(g, ext).difference(cu_u.buffer(4.0)).difference(osm_u.buffer(2.0))
        for ln in L.lines_only(part):
            if ln.length > 20:
                by_name.setdefault(p.get("name"), []).append(ln.buffer(max(w, 1.2) / 2, cap_style="round"))
    for nm, bufs in by_name.items():
        for q in L.iter_polys(unary_union(bufs)):
            if q.area > 8:
                items.append((nm, "creek", q.simplify(0.15), "OpenStreetMap waterway line"))

    out, rep = [], []
    for name, kind, q, src in items:
        q = q.simplify(0.4, preserve_topology=True)
        if q.is_empty or q.area < 4:
            continue
        rec = {"name": name or {"creek": "Creek", "pond": "Pond", "pool": "Pool", "lake": "Lake"}[kind], "kind": kind}
        holes = [_ring(h.coords) for h in q.interiors if Polygon(h).area > 6]
        if kind == "creek":
            prof = _creek_profile(lidar, q)
            if prof is None:
                lvl, how = _flat_level(lidar, q, terrain)
                rec["ring"] = _ring(q.exterior.coords); rec["y"] = R2(lvl)
            else:
                tree, st, f, lo, hi = prof
                ext_pts = _densify(q.exterior.coords, 8.0)
                ring = _ring(ext_pts)
                a = np.array(ring)
                _, k = tree.query(a)
                rec["ring"] = ring
                rec["ys"] = [R2(v) for v in f(st[k])]
                if holes:
                    rec["holes"] = holes
                    rec["holeYs"] = []
                    for h in holes:
                        _, k = tree.query(np.array(h))
                        rec["holeYs"].append([R2(v) for v in f(st[k])])
                how = f"lidar profile {lo:.1f}…{hi:.1f}"
        else:
            lvl, how = _flat_level(lidar, q, terrain)
            rec["ring"] = _ring(q.exterior.coords); rec["y"] = R2(lvl)
            if holes:
                rec["holes"] = holes
        if len(rec["ring"]) < 3:
            continue
        rec["src"] = src
        out.append(rec)
        rep.append((rec["name"], kind, round(q.area), how))
    out.sort(key=lambda r: (r["kind"], r["name"]))
    json.dump(out, open(os.path.join(L.CAMPUS, "water.json"), "w"), separators=(",", ":"))
    for r in sorted(rep, key=lambda r: -r[2])[:14]:
        log(f"    water {r[0]} ({r[1]}): {r[2]} m², {r[3]}")
    return out


def build_water_bed(water, terrain, reach=3.0):
    """Optional helper for the client: ground/water_bed.bin — Float32 grid congruent with terrain.bin holding a
    suggested bed elevation under/next to water (NaN elsewhere). terrain.bin was interpolated across water from the
    banks, so it sits slightly ABOVE the real water level; `terrain = min(terrain, bed)` makes the water visible."""
    from shapely.geometry import Polygon
    from scipy.spatial import cKDTree
    m = terrain.m
    cs = m["cellSize"]
    bed = np.full((m["rows"], m["cols"]), np.nan, np.float32)
    n = 0
    for w in water:
        try:
            g = Polygon(w["ring"], w.get("holes") or [])
            g = g if g.is_valid else g.buffer(0)
        except Exception:  # noqa
            continue
        depth = 0.4 if w["kind"] == "creek" else 0.9
        mask = L.raster_polys([g.buffer(reach)], m["minX"] - cs / 2, m["minZ"] - cs / 2, cs, m["cols"], m["rows"])
        if not mask.any():
            continue
        rr, cc = np.nonzero(mask)
        if "ys" in w:
            _, k = cKDTree(np.array(w["ring"])).query(np.column_stack([m["minX"] + cc * cs, m["minZ"] + rr * cs]))
            lvl = np.array(w["ys"])[k]
        else:
            lvl = np.full(len(rr), w["y"])
        v = np.minimum(lvl - depth, terrain.d[rr, cc])
        bed[rr, cc] = np.fmin(bed[rr, cc], v)
        n += len(rr)
    bed.astype("<f4").tofile(os.path.join(L.OUT, "water_bed.bin"))
    json.dump({"cols": m["cols"], "rows": m["rows"], "cellSize": cs, "minX": m["minX"], "minZ": m["minZ"],
               "note": "Float32 LE, same layout as terrain.bin; NaN = leave terrain alone, else suggested terrain y (min with terrain) so water surfaces are not buried"},
              open(os.path.join(L.OUT, "water_bed.json"), "w"))
    lowered = np.isfinite(bed) & (bed < terrain.d - 0.01)
    log(f"    water_bed: {int(np.isfinite(bed).sum())} terrain vertices under/near water, {int(lowered.sum())} would be lowered "
        f"(median {float(np.median((terrain.d - bed)[lowered])) if lowered.any() else 0:.2f} m)")
    return bed


# ───────────────────────────── stairs ─────────────────────────────
RISER = 0.16


def _plane(xs, zs, ys):
    """Least-squares plane y = a·x + b·z + c -> (a, b)."""
    if len(xs) < 4:
        return 0.0, 0.0
    A = np.column_stack([xs - xs.mean(), zs - zs.mean(), np.ones(len(xs))])
    try:
        sol, *_ = np.linalg.lstsq(A, ys, rcond=None)
    except np.linalg.LinAlgError:
        return 0.0, 0.0
    return float(sol[0]), float(sol[1])


def build_stairs(lay, V, lidar, terrain):
    import shapely
    from shapely.strtree import STRtree
    ext = _extent_box(0.0)
    stair_lines = [ln for ln, m, w, t in V["inv"] if t == "Stair"]
    tree = STRtree(stair_lines) if stair_lines else None
    out = []
    n_src = {}
    for p, g in lay["cu_stairs"]:
        for q in L.iter_polys(g):
            if q.area < 0.4 or not ext.contains(q.centroid):
                continue
            b = q.bounds
            dtm, wx0, wz0 = lidar.window("dtm_filled", b[0] - 3, b[1] - 3, b[2] + 3, b[3] + 3)
            dsm, _, _ = lidar.window("dsm", b[0] - 3, b[1] - 3, b[2] + 3, b[3] + 3)
            rr, cc = np.mgrid[0:dtm.shape[0], 0:dtm.shape[1]]
            xs = wx0 + cc + 0.5; zs = wz0 + rr + 0.5
            near = shapely.contains_xy(q.buffer(2.0), xs, zs)
            inside = shapely.contains_xy(q.buffer(0.3), xs, zs)
            ga, gb = _plane(xs[near], zs[near], dtm[near])
            open_ = inside & np.isfinite(dsm) & (dsm - dtm < 2.5) & (dsm - dtm > -1.0)
            da, db = _plane(xs[open_], zs[open_], dsm[open_]) if open_.sum() >= 5 else (0.0, 0.0)
            slope_t, slope_s = math.hypot(ga, gb), math.hypot(da, db)
            # run axis: Cornell's "Stair" walk-inventory line through the polygon if there is one
            axis = None
            if tree is not None:
                best = 0.0
                for i in tree.query(q.buffer(0.5)):
                    seg = stair_lines[i].intersection(q.buffer(0.5))
                    for ln in L.lines_only(seg):
                        if ln.length > best:
                            c = np.asarray(ln.coords)
                            v = c[-1] - c[0]
                            if np.hypot(*v) > 0.3:
                                best = ln.length; axis = v / np.hypot(*v)
            grad = np.array([da, db]) if slope_s >= 0.06 and slope_s < 1.2 else np.array([ga, gb])
            if axis is not None:
                u = axis if float(np.dot(axis, grad)) >= 0 else -axis
            elif np.hypot(*grad) > 0.02:
                u = grad / np.hypot(*grad)
            else:
                # flat terrain and no survey line: run across the short side of the footprint
                mrr = np.asarray(q.minimum_rotated_rectangle.exterior.coords)
                e1, e2 = mrr[1] - mrr[0], mrr[2] - mrr[1]
                e = e1 if np.hypot(*e1) < np.hypot(*e2) else e2
                u = e / max(np.hypot(*e), 1e-6)
            pts = np.asarray(q.exterior.coords)
            c = np.array([q.centroid.x, q.centroid.y])
            proj = (pts - c) @ u
            run = float(proj.max() - proj.min())
            pb = c + u * (proj.min() + 0.15); pt = c + u * (proj.max() - 0.15)
            hb = float(terrain.height(pb[0], pb[1])); ht = float(terrain.height(pt[0], pt[1]))
            if ht < hb:
                u = -u; hb, ht = ht, hb
            n_tr = p.get("Num_Tread")
            rise_tread = n_tr * RISER if isinstance(n_tr, (int, float)) and n_tr and n_tr > 0 else None
            rise_dsm = slope_s * run if 0.06 <= slope_s < 1.2 else None
            src = "terrain"
            bottom, top = hb, ht
            if rise_tread is not None and (ht - hb) < 0.5 * rise_tread:
                # the 4 m terrain is flatter than the flight (entrance steps, terraces): trust LiDAR surface or the tread count
                rise = rise_dsm if (rise_dsm is not None and 0.5 * rise_tread <= rise_dsm <= 1.6 * rise_tread) else rise_tread
                src = "lidar" if rise is rise_dsm else "treads"
                top = bottom + rise
            elif rise_tread is None and (ht - hb) < 0.15 and rise_dsm is not None and rise_dsm > 0.3:
                top = bottom + rise_dsm; src = "lidar"
            n_src[src] = n_src.get(src, 0) + 1
            rec = {"ring": _ring(q.exterior.simplify(0.05).coords), "top": R2(top), "bottom": R2(bottom), "dir": _bearing(u[0], u[1]), "src": src}
            if isinstance(n_tr, (int, float)) and n_tr:
                rec["treads"] = int(n_tr)
            if isinstance(p.get("Num_Land"), (int, float)) and p.get("Num_Land"):
                rec["landings"] = int(p["Num_Land"])
            if p.get("Stair_Mtrl"):
                rec["mat"] = p["Stair_Mtrl"]
            if p.get("Rail_Side_1") and p["Rail_Side_1"] != "None":
                rec["rail"] = p["Rail_Side_1"]
            if len(rec["ring"]) >= 3:
                out.append(rec)
    # OSM steps where Cornell has no stair polygon (gorge trails, Collegetown)
    for ln, w, p in V["osm_steps"]:
        if not ext.contains(ln.centroid):
            continue
        c = np.asarray(ln.coords)
        h0 = float(terrain.height(c[0][0], c[0][1])); h1 = float(terrain.height(c[-1][0], c[-1][1]))
        v = c[-1] - c[0]
        if h1 < h0:
            v = -v; h0, h1 = h1, h0
        ring = _ring(ln.buffer(w / 2, cap_style="flat", join_style="mitre").exterior.coords)
        if len(ring) >= 3 and np.hypot(*v) > 0.5:
            out.append({"ring": ring, "top": R2(h1), "bottom": R2(h0), "dir": _bearing(v[0], v[1]), "src": "osm"})
            n_src["osm"] = n_src.get("osm", 0) + 1
    json.dump(out, open(os.path.join(L.OUT, "stairs.json"), "w"), separators=(",", ":"))
    log(f"    stairs: {len(out)} ({n_src})")
    return out, n_src


# ───────────────────────────── roads ─────────────────────────────
def build_roads(lay, V):
    import shapely
    from scipy.ndimage import distance_transform_edt as edt
    ext = _extent_box(10.0)
    polys = lambda name: [g for _, g in lay[name] if g.geom_type in ("Polygon", "MultiPolygon")]
    m_asph = GV.gmask(V["cu_asphalt"])
    m_walk = GV.gmask(V["cu_walk"])
    d_asph = edt(m_asph).astype(np.float32) * GV.GRES
    d_walk = edt(m_walk).astype(np.float32) * GV.GRES
    out = []
    n_meas = 0
    for p, g in lay["ov_segment"]:
        if p.get("subtype") != "road":
            continue
        cls, sub = p.get("class"), p.get("subclass")
        g = shapely.intersection(g, ext)
        for ln in L.lines_only(g):
            if ln.length < 1.0:
                continue
            xy, s = GV.sample_line(ln, 1.0)
            r, c = GV.gidx(xy[:, 0], xy[:, 1])
            veh = cls in GV.VEHICLE
            d = (d_asph if veh else d_walk)[r, c]
            ins = d > 0
            default = GV.SUB_W.get(sub, GV.ROAD_W.get(cls, 3.5)) if veh else (1.6 if sub == "sidewalk" else GV.FOOT_W.get(cls, 1.8))
            width = default
            if ins.mean() >= 0.5:
                wm = 2 * float(np.median(d[ins]))
                lo, hi = (2.5, 24.0) if veh else (0.9, 12.0)
                if lo <= wm <= hi:
                    width = round(wm, 1); n_meas += 1
            rec = {"name": p.get("name"), "kind": cls if not sub else f"{cls}:{sub}",
                   "pts": [[round(x, 1), round(z, 1)] for x, z in ln.simplify(0.25).coords], "width": width}
            fl = {v for e in (p.get("road_flags") or []) for v in (e.get("values") or [])}
            if "is_bridge" in fl:
                rec["bridge"] = True
            if "is_tunnel" in fl:
                rec["tunnel"] = True
            out.append(rec)
    json.dump(out, open(os.path.join(L.OUT, "roads.json"), "w"), separators=(",", ":"))
    log(f"    roads: {len(out)} centre-lines, {n_meas} widths measured from Cornell polygons, {sum(1 for r in out if r['name'])} named")
    return out, n_meas


def write_lines(V):
    json.dump(V["vec_lines"], open(os.path.join(L.OUT, "lines.json"), "w"), separators=(",", ":"))
    return len(V["vec_lines"])


# ───────────────────────────── props ─────────────────────────────
LAMP_POST = {"gothic", "walkway", "frying pan", "decorative", "trail", "west campus", "se'lux"}
LAMP_ROAD = {"cobra", "shoebox"}


def build_props(lay):
    import shapely
    from shapely.geometry import shape, Point
    from shapely.strtree import STRtree
    ext = _extent_box(0.0)
    inside = lambda g: ext.contains(g)
    pt = lambda g: (round(g.x, 2), round(g.y, 2))
    stats = {}

    # lamps
    lamps, kinds, kind_ix, heights, seen = [], [], [], [], set()
    for p, g in lay["cu_lighting"]:
        if g.geom_type != "Point" or not inside(g):
            continue
        x, z = pt(g)
        ft = (p.get("f_type") or "").strip()
        k = ft.lower()
        typ = 0 if k in LAMP_POST else 1 if k in LAMP_ROAD else 2
        if (x, z, typ) in seen:
            continue
        seen.add((x, z, typ))
        ft = {"ShoeBox": "Shoebox", "": "Unknown"}.get(ft, ft)
        if ft not in kinds:
            kinds.append(ft)
        lamps.append([x, z, typ]); kind_ix.append(kinds.index(ft))
        h = p.get("height")
        heights.append(round(float(h) * GV.FT, 1) if isinstance(h, (int, float)) and 1 < h < 80 else 0)
    stats["lamps"] = len(lamps)
    stats["lamps_by_type"] = {t: sum(1 for l in lamps if l[2] == t) for t in (0, 1, 2)}

    # walk network for bench orientation
    walk_lines = [g for _, g in lay["cu_walk_inventory"]] + [g for p, g in lay["ov_segment"] if p.get("class") in GV.FOOT]
    wtree = STRtree(walk_lines)

    def facing(g, tags=None):
        d = (tags or {}).get("direction")
        if d:
            try:
                return round(float(d) % 360, 1)
            except ValueError:
                comp = {"N": 0, "NE": 45, "E": 90, "SE": 135, "S": 180, "SW": 225, "W": 270, "NW": 315}.get(str(d).upper())
                if comp is not None:
                    return float(comp)
        i = wtree.nearest(g)
        q = shapely.ops.nearest_points(g, walk_lines[i])[1]
        if g.distance(q) < 0.05 or g.distance(q) > 25:
            return 0.0
        return _bearing(q.x - g.x, q.y - g.y)

    benches, bench_kinds = [], []
    for p, g in lay["cu_seating"]:
        if g.geom_type == "Point" and inside(g):
            benches.append([*pt(g), facing(g)]); bench_kinds.append((p.get("Type") or "Bench").strip())
    n_cu_b = len(benches)
    for p, g in lay["ov_infrastructure"]:
        if p.get("class") == "bench" and g.geom_type == "Point" and inside(g):
            if all(math.hypot(g.x - b[0], g.y - b[1]) > 2.0 for b in benches):
                benches.append([*pt(g), facing(g, p.get("tags"))]); bench_kinds.append("Bench")
    stats["benches"] = {"cornell": n_cu_b, "osm": len(benches) - n_cu_b}

    # bus stops
    stops = []
    for p, g in lay["cu_bus_stops"]:
        if g.geom_type == "Point" and inside(g):
            nm = (p.get("STOP") or "").strip()
            rec = {"x": pt(g)[0], "z": pt(g)[1], "name": nm or "Bus stop"}
            if _is_yes(p.get("Shelter")):
                rec["shelter"] = True
            stops.append(rec)
    n_cu_s = len(stops)
    for p, g in lay["ov_infrastructure"]:
        if p.get("class") == "bus_stop" and g.geom_type == "Point" and inside(g):
            near = [s for s in stops if math.hypot(g.x - s["x"], g.y - s["z"]) < 30.0]
            t = p.get("tags") or {}
            if near:
                for s in near:      # borrow a real name / shelter flag for Cornell stops that lack them
                    if s["name"] == "Bus stop" and p.get("name"):
                        s["name"] = p["name"]
                    if t.get("shelter") == "yes":
                        s["shelter"] = True
                continue
            rec = {"x": pt(g)[0], "z": pt(g)[1], "name": p.get("name") or "Bus stop"}
            if t.get("shelter") == "yes":
                rec["shelter"] = True
            stops.append(rec)
    stats["busStops"] = {"cornell": n_cu_s, "osm": len(stops) - n_cu_s}

    # bike racks
    racks = []
    for p, g in lay["cu_bike_racks"]:
        if g.geom_type == "Point" and inside(g):
            racks.append(list(pt(g)))
    n_cu_r = len(racks)
    for p, g in lay["ov_infrastructure"]:
        if p.get("class") == "bicycle_parking":
            c = g if g.geom_type == "Point" else g.centroid
            if inside(c) and all(math.hypot(c.x - r[0], c.y - r[1]) > 10.0 for r in racks):
                racks.append(list(pt(c)))
    stats["bikeRacks"] = {"cornell": n_cu_r, "osm": len(racks) - n_cu_r}

    # signs
    signs = []
    for p, g in lay["cu_signage"]:
        if g.geom_type == "Point" and inside(g):
            signs.append({"x": pt(g)[0], "z": pt(g)[1], "text": (p.get("Comment") or p.get("Type") or "Sign").strip(), "kind": (p.get("Type") or "Other").strip()})
    for p, g in lay["cu_pot_signage"]:
        if g.geom_type == "Point" and inside(g):
            signs.append({"x": pt(g)[0], "z": pt(g)[1], "text": (p.get("SignText") or p.get("Location") or "Accessible route").strip(), "kind": "Path of travel"})
    for p, g in lay["cu_gorge_signs"]:
        if g.geom_type == "Point" and inside(g):
            signs.append({"x": pt(g)[0], "z": pt(g)[1], "text": (p.get("Sign_Type") or "Gorge safety").strip(), "kind": "Gorge safety"})
    n_cu_sg = len(signs)
    for p, g in lay["ov_infrastructure"]:
        if p.get("class") == "information" and g.geom_type == "Point" and inside(g):
            t = p.get("tags") or {}
            signs.append({"x": pt(g)[0], "z": pt(g)[1], "text": p.get("name") or (t.get("information") or "Information").replace("_", " ").title(), "kind": "Information"})
    stats["signs"] = {"cornell": n_cu_sg, "osm": len(signs) - n_cu_sg}

    # entrances -> facility code of the Cornell footprint they sit on
    fps, facs, names = [], [], []
    gj = json.load(open(os.path.join(L.ROOT, "data", "raw", "cu_buildings.geojson")))
    for f in gj["features"]:
        g = L.geom_to_game(f["geometry"])
        if g is not None:
            fps.append(g); facs.append(f["properties"].get("fac_code")); names.append(f["properties"].get("facil_name"))
    ftree = STRtree(fps)
    ents, n_fac = [], 0
    for p, g in lay["cu_entrances"]:
        if g.geom_type != "Point" or not inside(g):
            continue
        typ = (p.get("type") or "Door").strip()
        rec = {"x": pt(g)[0], "z": pt(g)[1]}
        i = ftree.nearest(g)
        if fps[i].distance(g) <= 4.0 and facs[i]:
            rec["fac"] = str(facs[i]); n_fac += 1
        rec["main"] = _is_yes(p.get("primary_"))
        rec["ada"] = _is_yes(p.get("auto_opener")) or _is_yes(p.get("path_of_travel"))
        svc = (p.get("loading_service") or "").strip()
        label = typ + (" (main)" if rec["main"] else "") + (f" ({svc.lower()})" if svc in ("Loading", "Service") else " (loading/service)" if svc == "Both" else "")
        rec["label"] = label
        rec["kind"] = typ
        if _is_yes(p.get("auto_opener")):
            rec["auto"] = True
        if svc in ("Loading", "Service", "Both"):
            rec["service"] = True
        if p.get("door_id"):
            rec["id"] = str(p["door_id"])
        ents.append(rec)
    # sourced corrections to the GIS flags (data/entrance_fixes.json, e.g. Olin Hall's twin west main doors)
    from apply_entrance_fixes import apply_fixes, load_fixes
    stats["entrance_fixes"] = apply_fixes(ents, load_fixes())
    stats["entrances"] = {"n": len(ents), "with_fac": n_fac, "main": sum(1 for e in ents if e["main"]), "ada": sum(1 for e in ents if e["ada"])}

    props = {"lamps": lamps, "benches": benches, "busStops": stops, "bikeRacks": racks, "signs": signs, "entrances": ents,
             # extras (parallel to `lamps` / `benches`): Cornell fixture type and mounting height in metres (0 = unknown)
             "lampKinds": kinds, "lampInfo": {"kind": kind_ix, "h": heights}, "benchKinds": bench_kinds}
    json.dump(props, open(os.path.join(L.CAMPUS, "props.json"), "w"), separators=(",", ":"))
    for k, v in stats.items():
        log(f"    props {k}: {v}")
    return stats


def _is_yes(v):
    return str(v or "").strip().lower() in ("yes", "y")
