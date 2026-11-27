#!/usr/bin/env python3
"""Gorge Town ground pipeline — stage 1: source layers -> classified vector geometry in game coordinates.

Used by scripts/ground_build.py. Everything here is deterministic from data/raw/gis/*.geojson (+ the cached
NYS ortho tiles, used only to decide asphalt vs concrete where Cornell's walk inventory has no material yet).
"""
import json, os, pickle
import numpy as np
import ground_lib as L

# surface classes (label values in the working rasters)
GRASS, ASPHALT, CONCRETE, SPECIAL, ATHLETIC, UNPAVED = 0, 1, 2, 3, 4, 5
CLASS_NAMES = {ASPHALT: "asphalt", CONCRETE: "concrete", SPECIAL: "special", ATHLETIC: "athletic", UNPAVED: "unpaved"}

GRES = 0.5                                   # global helper rasters: 0.5 m/px over the whole tile grid
GW, GH = int(L.NX * L.TILE / GRES), int(L.NZ * L.TILE / GRES)
FT = 0.3048

# Cornell walk-inventory `material_1` -> class
INV_MATERIAL = {
    "Concrete": CONCRETE, "Concrete/Other": CONCRETE, "Other": CONCRETE, "Wood": CONCRETE, "Wood/Other": CONCRETE, "Metal": CONCRETE,
    "Asphalt": ASPHALT, "Asphalt/Other": ASPHALT,
    "Brick": SPECIAL, "Cast Stone": SPECIAL, "Concrete Tile": SPECIAL, "Stone": SPECIAL, "Stone/Other": SPECIAL, "Tile": SPECIAL,
    "Cobblestone": SPECIAL, "Granite": SPECIAL,
    "Gravel": UNPAVED, "Dirt": UNPAVED, "Mulch": UNPAVED,
}
# default carriageway / path widths (m) for OSM-derived centre-lines that Cornell's polygons do not cover
ROAD_W = {"motorway": 8.0, "trunk": 8.0, "primary": 8.0, "secondary": 7.5, "tertiary": 7.0, "residential": 6.5,
          "unclassified": 6.0, "living_street": 5.5, "service": 4.0, "unknown": 3.5}
SUB_W = {"driveway": 3.0, "parking_aisle": 6.0, "alley": 3.5, "link": 5.0}
FOOT_W = {"footway": 1.8, "path": 1.2, "cycleway": 2.5, "pedestrian": 4.0, "steps": 1.8, "track": 2.5}
VEHICLE = set(ROAD_W)
FOOT = set(FOOT_W)


def log(*a):
    print(*a, flush=True)


# ───────────────────────────── loading ─────────────────────────────
LAYER_NAMES = ["cu_pavement", "cu_sidewalks", "cu_water", "cu_underground", "cu_athletics_lines", "cu24_parking_lots",
               "cu24_construction", "cu_stairs", "cu_flatwork", "cu_walk_inventory", "cu_pavement_maint", "cu_crosswalks",
               "cu_parking_spaces", "cu_lighting", "cu_seating", "cu_bus_stops", "cu_bike_racks", "cu_signage", "cu_entrances",
               "cu_pot_signage", "cu_walk_inventory_2022", "cu_path_of_travel_2022", "cu_gorge_signs", "ov_segment", "ov_water", "ov_land_use", "ov_infrastructure", "ov_land"]


def load_layers(force=False):
    """name -> [(properties, shapely geometry in game coords)] ; pickled in data/cache/gis/build/."""
    cp = os.path.join(L.CACHE, "build", "layers.pkl")
    srcs = [os.path.join(L.RAW, n + ".geojson") for n in LAYER_NAMES]
    newest = max(os.path.getmtime(p) for p in srcs if os.path.exists(p))
    if os.path.exists(cp) and os.path.getmtime(cp) > newest and not force:
        return pickle.load(open(cp, "rb"))
    out = {}
    for n in LAYER_NAMES:
        rows = []
        for f in L.load_fc(n):
            g = L.geom_to_game(f.get("geometry"))
            if g is not None and not g.is_empty:
                rows.append((f["properties"], g))
        out[n] = rows
        log(f"  loaded {n}: {len(rows)}")
    os.makedirs(os.path.dirname(cp), exist_ok=True)
    pickle.dump(out, open(cp, "wb"), protocol=pickle.HIGHEST_PROTOCOL)
    return out


def load_buildings():
    """Building footprints (lead's buildings.json: v2 if present, else v1) as shapely polygons + records."""
    from shapely.geometry import Polygon
    for fn in ("buildings2.json", "buildings.json"):
        p = os.path.join(L.CAMPUS, fn)
        if os.path.exists(p):
            try:
                bl = json.load(open(p))["buildings"]
            except Exception:  # noqa  (file may be mid-write by the buildings workstream)
                continue
            out = []
            for b in bl:
                if len(b.get("ring") or []) < 3:
                    continue
                try:
                    g = Polygon(b["ring"], [h for h in (b.get("holes") or []) if len(h) >= 3])
                except Exception:  # noqa
                    continue
                if not g.is_valid:
                    g = g.buffer(0)
                if not g.is_empty:
                    out.append((b, g))
            return out
    return []


# ───────────────────────────── global helper rasters (0.5 m) ─────────────────────────────
def gmask(geoms):
    return L.raster_polys(geoms, L.GRID_X0, L.GRID_Z0, GRES, GW, GH)


def gidx(x, z):
    c = np.clip(((np.asarray(x) - L.GRID_X0) / GRES).astype(int), 0, GW - 1)
    r = np.clip(((np.asarray(z) - L.GRID_Z0) / GRES).astype(int), 0, GH - 1)
    return r, c


def sample_line(line, step=0.5):
    """Points every `step` metres along a LineString -> (xy [n,2], stations [n])."""
    n = max(int(np.ceil(line.length / step)), 1)
    s = np.linspace(0, line.length, n + 1)
    import shapely
    pts = shapely.line_interpolate_point(line, s)
    return np.column_stack([shapely.get_x(pts), shapely.get_y(pts)]), s


def runs(flag):
    """Index ranges [a, b) of consecutive True values."""
    f = np.concatenate([[False], flag, [False]])
    d = np.diff(f.astype(np.int8))
    return list(zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)))


def uncovered_parts(line, covered, touching, min_len, extend=5.0, step=0.5, drop=None):
    """Parts of `line` whose samples are not `covered` (bool raster lookup). Each part is extended at both ends
    (≤ `extend` m) until it reaches a `touching` pixel so it joins the existing network without a gap."""
    from shapely.geometry import LineString
    xy, s = sample_line(line, step)
    r, c = gidx(xy[:, 0], xy[:, 1])
    cov = covered[r, c]
    if drop is not None:
        cov = cov | drop[r, c]
    tch = touching[r, c]
    out = []
    ext = int(extend / step)
    for a, b in runs(~cov):
        if s[b - 1] - s[a] < min_len:
            continue
        a2 = a
        while a2 > 0 and a - a2 < ext and not tch[a2]:
            a2 -= 1
        b2 = b
        while b2 < len(s) and b2 - b < ext and not tch[b2 - 1]:
            b2 += 1
        if b2 - a2 >= 2:
            out.append(LineString(xy[a2:b2]))
    return out


def flag_intervals(rules, key="values", want=None):
    """Overture linear-referenced flags -> list of (from, to) fractions where the flag applies."""
    out = []
    for e in rules or []:
        vals = e.get(key)
        if want is not None and (vals is None or want not in (vals if isinstance(vals, list) else [vals])):
            continue
        bt = e.get("between") or [0.0, 1.0]
        out.append((float(bt[0]), float(bt[1])))
    return out


def cut_line(line, intervals):
    """Remove fractional intervals from a LineString -> list of remaining LineStrings."""
    from shapely.ops import substring
    if not intervals:
        return [line]
    iv = sorted(intervals)
    keep, t = [], 0.0
    for a, b in iv:
        if a - t > 1e-6:
            keep.append((t, a))
        t = max(t, b)
    if 1.0 - t > 1e-6:
        keep.append((t, 1.0))
    out = []
    for a, b in keep:
        g = substring(line, a, b, normalized=True)
        if g.geom_type == "LineString" and g.length > 0.2:
            out.append(g)
    return out


# ───────────────────────────── classification ─────────────────────────────
def _width_m(v, default):
    try:
        w = float(str(v).strip()) * FT
        return float(np.clip(w, 0.9, 9.0)) if w > 0 else default
    except (TypeError, ValueError):
        return default


def _yes(v):
    return str(v or "").strip().lower() in ("yes", "y")


def inventory_lines(lay):
    """Cornell walk inventory 2026 -> [(LineString, class, width_m, travel)], class 0 where no survey has a material.
    Missing materials are filled from the 2022 surveys (same lines, matched spatially within 2 m)."""
    import shapely
    from shapely.strtree import STRtree
    old_lines, old_mat = [], []
    for name in ("cu_path_of_travel_2022", "cu_walk_inventory_2022"):
        for p, g in lay[name]:
            m = INV_MATERIAL.get((p.get("material_1") or "").strip())
            if m:
                for ln in L.lines_only(g):
                    old_lines.append(ln); old_mat.append(m)
    tree = STRtree(old_lines) if old_lines else None
    old_mat = np.array(old_mat)
    out, n_fill, n_unknown = [], 0, 0
    for p, g in lay["cu_walk_inventory"]:
        m = INV_MATERIAL.get((p.get("material_1") or "").strip(), 0)
        w = _width_m(p.get("width"), 1.8)
        travel = (p.get("travel") or "").strip()
        for ln in L.lines_only(g):
            if ln.length < 0.3:
                continue
            mm = m
            if not mm and tree is not None:
                xy, _ = sample_line(ln, 1.0)
                pts = shapely.points(xy)
                idx, dist = tree.query_nearest(pts, max_distance=2.0, return_distance=True, all_matches=False)
                if len(idx[1]):
                    votes = np.bincount(old_mat[idx[1]], minlength=6)
                    if votes.sum() >= 0.5 * len(pts):
                        mm = int(votes.argmax()); n_fill += 1
            if not mm:
                n_unknown += 1
            out.append((ln, mm, w, travel))
    log(f"  walk inventory: {len(out)} lines, {n_fill} materials filled from 2022 surveys, {n_unknown} still unknown")
    return out


def classify(lay, buildings, verbose=True):
    """All sources -> surface geometry per class. Returns dict (see keys at the bottom)."""
    import shapely
    from shapely.geometry import LineString, Polygon, box
    from shapely.ops import unary_union
    from scipy.ndimage import distance_transform_edt as edt, binary_dilation

    stats = {}
    polys = lambda name: [g for _, g in lay[name] if g.geom_type in ("Polygon", "MultiPolygon")]

    # ── Cornell polygons (authoritative) ──
    cu_asphalt = polys("cu_pavement") + polys("cu24_parking_lots")
    # "Pavement Maint." zones are asphalt the paving crew looks after, but they also blanket plazas such as Ho Plaza:
    # they are painted below the walks and are cleared inside the walk polygons' small holes (tree pits, planters).
    cu_maint = polys("cu_pavement_maint")
    walk_holes = []
    for g in polys("cu_sidewalks"):
        for q in L.iter_polys(g):
            for h in q.interiors:
                hp = Polygon(h)
                if hp.area < 150.0:
                    walk_holes.append(hp)
    cu_walk = polys("cu_sidewalks") + polys("cu_flatwork") + polys("cu_stairs")
    stats["cu_pavement"] = len(polys("cu_pavement")); stats["cu_parking_lots"] = len(polys("cu24_parking_lots"))
    stats["cu_pavement_maint"] = len(polys("cu_pavement_maint")); stats["cu_sidewalks"] = len(polys("cu_sidewalks"))
    stats["cu_flatwork"] = len(polys("cu_flatwork")); stats["cu_stairs"] = len(polys("cu_stairs"))

    m_asph = gmask(cu_asphalt + cu_maint)
    m_walk = gmask(cu_walk)
    m_bld = gmask([g for _, g in buildings])
    m_water = gmask(polys("cu_water"))

    # ── Cornell walk inventory: materials for the sidewalk polygons + walks the polygons miss ──
    inv = inventory_lines(lay)
    near_surface = binary_dilation(m_walk | m_asph, iterations=2) | m_bld     # within 1 m of an existing surface / in a building
    inv_extra = []      # (polygon, class)
    n_inv_added = 0
    for ln, m, w, travel in inv:
        if travel == "Stair":
            continue
        for part in uncovered_parts(ln, near_surface, m_walk | m_asph, min_len=3.0, extend=2.0):
            inv_extra.append((part.buffer(w / 2, cap_style="flat", join_style="round"), m or CONCRETE))
            n_inv_added += 1
    stats["walk_inventory_lines"] = len(inv); stats["walk_inventory_uncovered_added"] = n_inv_added
    m_walk2 = m_walk | gmask([g for g, _ in inv_extra])

    # distance (m) to the nearest Cornell walk / asphalt surface
    d_walk = (edt(~m_walk2) * GRES).astype(np.float32)
    d_asph = (edt(~m_asph) * GRES).astype(np.float32)

    # ── OSM (Overture) centre-lines not covered by Cornell polygons ──
    osm_asphalt, osm_walk, osm_steps, osm_unpaved = [], [], [], []
    cov_road = d_asph < 2.0
    cov_foot = (d_walk < 3.0) | m_asph | m_bld
    touch_foot = m_walk2 | m_asph
    n_road = n_foot = 0
    crosswalk_segs = []
    for p, g in lay["ov_segment"]:
        if p.get("subtype") != "road":
            continue
        cls, sub = p.get("class"), p.get("subclass")
        flags = p.get("road_flags")
        tunnels = flag_intervals(flags, want="is_tunnel")
        bridges = [iv for iv in flag_intervals(flags, want="is_bridge")]
        surf = ((p.get("road_surface") or [{}])[0] or {}).get("value")
        wr = p.get("width_rules")
        for ln0 in L.lines_only(g):
            if sub in ("crosswalk", "cycle_crossing"):
                crosswalk_segs.append((ln0, p))
                continue
            # long bridge spans are structures (buildings workstream); short ones (culverts) stay on the ground
            long_bridges = [iv for iv in bridges if (iv[1] - iv[0]) * ln0.length > 12.0]
            for ln in cut_line(ln0, tunnels + long_bridges):
                if cls in VEHICLE:
                    w = SUB_W.get(sub, ROAD_W[cls])
                    if wr and wr[0].get("value"):
                        w = float(np.clip(wr[0]["value"], 2.5, 14))
                    for part in uncovered_parts(ln, cov_road, m_asph, min_len=5.0, extend=4.0, drop=m_bld):
                        poly = part.buffer(w / 2, cap_style="round", join_style="round")
                        (osm_unpaved if surf in ("gravel", "dirt", "unpaved") else osm_asphalt).append(poly)
                        n_road += 1
                elif cls in FOOT:
                    w = FOOT_W[cls] if sub != "sidewalk" else 1.6
                    if wr and wr[0].get("value"):
                        w = float(np.clip(wr[0]["value"], 0.9, 8))
                    if surf in ("gravel", "dirt", "unpaved"):
                        c = UNPAVED
                    elif surf == "paving_stones":
                        c = SPECIAL
                    elif cls in ("path", "track") and surf is None:
                        c = UNPAVED
                    elif cls == "cycleway":
                        c = ASPHALT
                    else:
                        c = CONCRETE
                    for part in uncovered_parts(ln, cov_foot, touch_foot, min_len=6.0, extend=4.0):
                        poly = part.buffer(w / 2, cap_style="flat", join_style="round")
                        if cls == "steps":
                            osm_steps.append((part, w, p))
                        osm_walk.append((poly, c))
                        n_foot += 1
    stats["osm_road_parts_added"] = n_road; stats["osm_foot_parts_added"] = n_foot; stats["osm_steps_added"] = len(osm_steps)

    # ── OSM parking lots / pedestrian plazas that Cornell does not have ──
    def frac_in(mask, g):
        mm = L.raster_polys([g], g.bounds[0], g.bounds[1], GRES, max(int((g.bounds[2] - g.bounds[0]) / GRES) + 1, 1),
                            max(int((g.bounds[3] - g.bounds[1]) / GRES) + 1, 1))
        n = int(mm.sum())
        if n == 0:
            return 1.0
        r0, c0 = gidx(g.bounds[0] + GRES / 2, g.bounds[1] + GRES / 2)
        sub = mask[r0:r0 + mm.shape[0], c0:c0 + mm.shape[1]]
        mm = mm[:sub.shape[0], :sub.shape[1]]
        return float((sub & mm).sum()) / n

    n_lot = 0
    for p, g in lay["ov_infrastructure"]:
        if p.get("class") != "parking" or g.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        t = p.get("tags") or {}
        if t.get("parking") in ("multi-storey", "underground", "rooftop") or (p.get("level") or 0) != 0:
            continue
        if frac_in(m_asph | m_bld, g) > 0.3:
            continue
        (osm_unpaved if (t.get("surface") or p.get("surface")) in ("gravel", "unpaved", "dirt", "ground", "grass") else osm_asphalt).append(g)
        n_lot += 1
    stats["osm_parking_added"] = n_lot
    n_plaza = 0
    for p, g in lay["ov_land_use"]:
        if p.get("class") != "pedestrian":
            continue
        if frac_in(m_walk2 | m_asph | m_bld, g) > 0.3:
            continue
        osm_walk.append((g, SPECIAL if (p.get("surface") == "paving_stones") else CONCRETE))
        n_plaza += 1
    stats["osm_plazas_added"] = n_plaza

    # ── athletic surfaces (OSM pitches / tracks; synthetic or hard surfaces only) ──
    athletic, sand, pitches_all = [], [], []
    for p, g in lay["ov_land_use"]:
        cls = p.get("class")
        t = p.get("tags") or {}
        if cls in ("pitch", "track"):
            pitches_all.append(g)
            surf = t.get("surface")
            sport = t.get("sport") or ""
            if surf in ("sand", "fine_gravel", "dirt", "clay") and "tennis" not in sport:
                sand.append(g)
            elif surf in ("artificial_turf", "tartan", "acrylic", "concrete", "asphalt", "rubber", "clay", "hard", "paved") \
                    or cls == "track" or any(k in sport for k in ("tennis", "basketball", "running", "skateboard")):
                athletic.append(g)
        elif cls == "bunker":
            sand.append(g)
    # courts that Cornell drew as plain pavement stay athletic; loosely drawn OSM pitches never eat into roads
    athletic_hard = [g for g in athletic if frac_in(m_asph, g) > 0.6]
    stats["osm_athletic"] = len(athletic); stats["osm_athletic_on_cu_pavement"] = len(athletic_hard); stats["osm_sand"] = len(sand)

    # ── unpaved: Cornell unpaved parking stalls ──
    unp_spaces = [g for p, g in lay["cu_parking_spaces"] if (p.get("paved_unpa") or "").strip().lower() in ("unpaved", "not paved")
                  and (p.get("level_") or "Surface").strip() in ("Surface", "Ground", "")]
    stats["cu_unpaved_stalls"] = len(unp_spaces)
    unp_lots = []
    if unp_spaces:
        u = unary_union([g.buffer(1.2) for g in unp_spaces]).buffer(-1.0)
        unp_lots = [q for q in L.iter_polys(u) if q.area > 20]

    # ── painted lines ──
    golf = [g for p, g in lay["ov_land_use"] if p.get("subtype") == "golf"]
    golf_u = unary_union(golf).buffer(6) if golf else None
    line_polys, vec_lines = [], []
    n_ath = 0
    for p, g in lay["cu_athletics_lines"]:
        for ln in L.lines_only(g):
            if ln.length < 0.5 or (golf_u is not None and golf_u.intersects(ln)):
                continue
            line_polys.append(("athletic", ln.buffer(LINE_HALF, cap_style="flat", join_style="mitre")))
            vec_lines.append({"kind": "athletic", "w": 0.1, "pts": [[round(x, 2), round(z, 2)] for x, z in ln.simplify(0.02).coords]})
            n_ath += 1
    stats["athletic_lines"] = n_ath

    # crosswalks: Cornell "Crosswalk" lines with striped = yes; OSM crossings with markings where Cornell has none
    cw = []
    for p, g in lay["cu_crosswalks"]:
        if _yes(p.get("striped")) or _yes(p.get("striped_1")):
            for ln in L.lines_only(g):
                if ln.length > 1.5:
                    cw.append((ln, "cornell"))
    n_cu_cw = len(cw)
    cu_cw_u = unary_union([ln for ln, _ in cw]).buffer(7.0) if cw else None
    marks = [(g, (p.get("tags") or {})) for p, g in lay["ov_infrastructure"] if p.get("class") == "crossing" and g.geom_type == "Point"]
    marked_pts = [g for g, t in marks if (t.get("crossing:markings") not in (None, "no", "surface")) or t.get("crossing") in ("zebra", "marked")]
    unmarked_pts = [g for g, t in marks if t.get("crossing:markings") == "no" or t.get("crossing") == "unmarked"]
    if marked_pts:
        from shapely.strtree import STRtree
        tm = STRtree(marked_pts)
        tu = STRtree(unmarked_pts) if unmarked_pts else None
        for ln, p in crosswalk_segs:
            if ln.length < 2.5 or ln.length > 40 or (cu_cw_u is not None and cu_cw_u.intersects(ln)):
                continue
            if len(tm.query(ln, predicate="dwithin", distance=0.75)) == 0:
                continue
            if tu is not None and len(tu.query(ln, predicate="dwithin", distance=0.75)):
                continue
            cw.append((ln, "osm"))
    stats["crosswalks_cornell"] = n_cu_cw; stats["crosswalks_osm"] = len(cw) - n_cu_cw
    cw_bars = []
    for ln, src in cw:
        vec_lines.append({"kind": "crosswalk", "src": src, "w": CW_LEN, "pts": [[round(x, 2), round(z, 2)] for x, z in ln.coords]})
        n = int(ln.length // CW_PERIOD)
        if n < 1:
            continue
        off = (ln.length - n * CW_PERIOD) / 2 + (CW_PERIOD - CW_BAR) / 2
        for k in range(n):
            a = ln.interpolate(off + k * CW_PERIOD); b = ln.interpolate(off + k * CW_PERIOD + CW_BAR)
            dx, dz = b.x - a.x, b.y - a.y
            ll = np.hypot(dx, dz)
            if ll < 1e-6:
                continue
            nx, nz = -dz / ll * CW_LEN / 2, dx / ll * CW_LEN / 2
            cw_bars.append(Polygon([(a.x + nx, a.y + nz), (b.x + nx, b.y + nz), (b.x - nx, b.y - nz), (a.x - nx, a.y - nz)]))

    if verbose:
        for k, v in stats.items():
            log(f"    {k}: {v}")
    return {
        "cu_asphalt": cu_asphalt, "cu_maint": cu_maint, "walk_holes": walk_holes, "cu_walk": cu_walk, "inv": inv, "inv_extra": inv_extra,
        "athletic_hard": athletic_hard,
        "osm_asphalt": osm_asphalt, "osm_walk": osm_walk, "osm_steps": osm_steps,
        "athletic": athletic, "unpaved": osm_unpaved + sand + unp_lots, "pitches_all": pitches_all,
        "line_polys": [g for _, g in line_polys], "cw_bars": cw_bars, "vec_lines": vec_lines,
        "stats": stats,
    }


# painted-line encoding: the SDF grid is 0.5 m, so anything thinner than ~0.6 m cannot be reconstructed by a
# threshold at d = 0. Thin real lines (0.1 m field markings) are therefore encoded LINE_W wide; true geometry is
# kept in ground/lines.json for crisp vector rendering.
LINE_W = 0.6
LINE_HALF = LINE_W / 2
CW_BAR, CW_PERIOD, CW_LEN = 0.75, 1.5, 2.6     # continental crosswalk bars (m): bar along the walking direction, period, bar length


def build(force=False):
    """Cached classified vectors (data/cache/gis/build/vectors.pkl)."""
    cp = os.path.join(L.CACHE, "build", "vectors.pkl")
    lp = os.path.join(L.CACHE, "build", "layers.pkl")
    me = os.path.abspath(__file__)
    lay = load_layers(force)
    if os.path.exists(cp) and not force and os.path.getmtime(cp) > max(os.path.getmtime(lp), os.path.getmtime(me)):
        return lay, pickle.load(open(cp, "rb"))
    log("  classifying sources …")
    V = classify(lay, load_buildings())
    pickle.dump(V, open(cp, "wb"), protocol=pickle.HIGHEST_PROTOCOL)
    return lay, V


if __name__ == "__main__":
    import sys
    build("--force" in sys.argv)
