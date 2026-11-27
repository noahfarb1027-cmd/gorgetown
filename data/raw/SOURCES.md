# Data sources

## Cornell Facilities GIS — "CU Buildings" footprints
- File: `data/raw/cu_buildings.geojson` (580 features, WGS84; OBJECTID, fac_code, facil_name, Map_As_CU, Shape__Area)
- URL: https://gis.fcs.cornell.edu/arcgis/rest/services/Production/Buildings/FeatureServer/0/query
  (bbox -76.4995,42.4355,-76.4600,42.4600, outSR 4326, f=geojson)
- Date pulled: 2026-11-27
- License/terms: publicly accessible ArcGIS REST service run by Cornell Facilities; no license or
  terms of use are stated on the service. Treat as "public, terms unstated" — confirm with Cornell
  Facilities before redistributing beyond the game client.

## NYS LiDAR tile index — LAS_Indexes MapServer layer 6
- URL: https://elevation.its.ny.gov/arcgis/rest/services/LAS_Indexes/MapServer/6 ("NYS - Central Finger Lakes 2020")
  (fallback layer 42, Tompkins 2008, not needed)
- Date pulled: 2026-11-27 (cached at `data/cache/las_index.json`)
- License/terms: NYS GIS Program Office public data; free to use (NYS GIS Clearinghouse public data).

## NYSGPO Central Finger Lakes 2020 LiDAR point cloud (1 m QL2)
- URL pattern: https://gisdata.ny.gov/elevation/LIDAR/NYSGPO_CentralFingerLakes_2020/u_<tile>.las
  (9 tiles: u_37{65,80,95}0{69800,69950,70100}.las, 1.5 km x 1.5 km each)
- CRS: NAD83(2011) / UTM zone 18N (EPSG:6347) + NAVD88 height Geoid12B (EPSG:5703), meters, horizontal and vertical
- Date pulled: 2026-11-27. Raw LAS deleted after rasterizing; 1 m DSM/DTM rasters cached in `data/cache/tiles/`.
- Used for: building heights (`client/public/campus/buildings.json`) and the bare-earth terrain
  (`client/public/campus/terrain.bin`), built by `scripts/build_campus.py`.
- License/terms: New York State GIS Program Office public data; free to use, no restrictions
  stated beyond the NYS GIS Clearinghouse disclaimer (data provided as-is).
