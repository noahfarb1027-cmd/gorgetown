# Tree layer sources (scripts/trees_fetch.py → trees_lidar.py → trees_build.py)

Date pulled: 2026-11-27. Rebuild: `python3 scripts/trees_fetch.py && python3 scripts/trees_lidar.py && python3 scripts/trees_build.py`.

## Cornell Facilities GIS — Tree Inventory 2024
- https://gis.fcs.cornell.edu/arcgis/rest/services/Production/Trees_2024/MapServer/0 (live trees, 8 932 points in the envelope)
  and `/1` "Trees Removed" (1 814 points; downloaded, not used by the build).
- Query: `where=1=1`, envelope −76.5030,42.4330,−76.4565,42.4660 (EPSG:4326), `outFields=*`, `f=geojson`, paged by OBJECTID.
- Files: `data/raw/trees/cu_trees_2024.geojson`, `cu_trees_removed.geojson`.
- Fields used: geometry, `Botanic` (free text, 378 spellings → normalised species), `Common`, `Genus`, newest non-zero of
  `DBH_2025 … DBH_2008`/`DBH` (inches), newest non-zero of `SPRD_2025 … Spread` (crown spread, feet), `YearPlanted`.
  Other fields present: TreeID, YearINV, Condition_*, Comment*, Labels2019, SurveyDate, X/Y (state plane), SpOrigin.
  No height field — heights come from LiDAR.

## Village of Cayuga Heights street-tree inventory (hosted by Cornell GIS)
- https://gis.fcs.cornell.edu/arcgis/rest/services/Production/Cayuga_Heights_Tree_Inventory/MapServer/0 → `cayuga_heights_trees.geojson`
  (1 371 points; BotanicNam, CommonName, Genus, DBH).

## Other Cornell BaseMap layers fetched by trees_fetch.py (pavement 14, sidewalks 15, water 16, athletics lines 13)
- On disk in `data/raw/trees/` but NOT used by trees_build.py (the ground workstream's class preview is used instead).
- The OSM Overpass request in trees_fetch.py did not complete; the build does not need it.

## NYS orthoimagery (leaf-off, Tompkins Co. 2023), natural colour + colour-infrared
- https://orthos.its.ny.gov/arcgis/rest/services/wms/Latest/MapServer and `…/Latest_cir/MapServer` (export, EPSG:32618, 1 m/px)
- `data/cache/trees/ortho_{rgb,cir}_<i>_<j>.jpg` + `.json` (tile bounds). Used for roof rejection (NDVI) and evergreen/deciduous.

## NYSGPO Central Finger Lakes 2020 LiDAR (see data/raw/SOURCES.md)
- `data/cache/tiles/*.npz` 1 m DSM/DTM (shared) and `data/cache/trees/veg_*.npz` per-cell return statistics
  (first returns, split-pulse first returns, sub-canopy returns, intensity) written by trees_lidar.py.

## In-repo inputs
- `client/public/campus/buildings.json` (footprints, buffered 2 m), `terrain.bin/json` (groundY),
  `ground/preview_full.png` (2 m class colours: asphalt #3d3f42, athletic #3f8f55, water #3b6e8f).

## Site rules and thinning (scripts/trees_site.py, called by trees_build.py)
- Every trunk ≥ 0.8 m from asphalt / concrete / pavers / unpaved paths / athletic surfaces (`ground/[ab]_*.png` SDF tiles),
  outside building footprints (`buildings2.json`, ≥ 0.5 m; bridges and underground excluded) and OSM sports pitches / tracks
  (`data/cache/gis/build/vectors.pkl` from ground_vectors.py). Off-site trunks slide ≤ 2.5 m (inventory) / 3 m (detected)
  to a legal spot, else are dropped. Detected crowns more than 3.9 m from asphalt are then thinned evenly per 40 m cell
  (DETECTED_KEEP; stable position hash, smaller crowns first); inventory trees and street rows are not thinned.
- 2026-11-29: 54 295 → 35 245 trees (inventory 9 697 → 9 362, detected 44 598 → 25 883).

## Outputs
- `client/public/campus/trees.bin` (Float32 × 8: x, z, groundY, height, crownRadius, kind, speciesIndex|−1, seed),
  `trees.json`, `trees_preview_artsquad.png` (0.5 m/px), `trees_preview.png` (2 m/px).
  Preview colours: green deciduous, blue conifer, magenta ornamental, yellow columnar, orange shrub; white dot = inventory.
