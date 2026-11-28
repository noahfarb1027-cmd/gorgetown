# Connected buildings, entrances and interior routes

Research notes for Gorge Town. The machine-readable version is `data/connections.json`, and this page summarises it. Date: 2026-11-27.

**Coordinates.** Game frame: origin lon -76.4840, lat 42.4470. x points east and z points south (north is -z), in metres. `y` is NAVD88 elevation minus 230 m, taken from bare-earth terrain at the door or wall.

**Method.** Each claim comes from a Cornell Facilities building description, a Cornell, Wikipedia or architect page, or a Cornell Sun article; the source keys are listed at the bottom. Every claim was then checked against three Cornell Facilities GIS layers:
- the **building footprints**: which footprints share a wall, and where;
- the **Underground Building** layer, which shows tunnels and buried wings;
- the **Entrance Inventory**, which also feeds `props.json`.

A link location is the midpoint of the shared wall in the GIS footprints unless the link says otherwise. Entrance floor estimates come from the terrain height at each door, assuming 3.8 m per floor and counting up from the lowest public door. They are approximate.

**Confidence.**
- **high:** an official Cornell page or two independent sources, and the GIS geometry agrees.
- **medium:** one source, or GIS geometry plus an indirect hint in the text.
- **low:** GIS geometry or inference only. Use these for set dressing, not for paths the gameplay depends on.

**Limits.** This session could not open cornellsun.com, news.cornell.edu, sds.cornell.edu (including the accessibility map) or the library sites directly, so text from those sites comes from search-engine extracts and is paraphrased. The status of the 2025–27 projects (Duffield absorbing Phillips, the Bowers CIS building, King-Shaw) is not confirmed.

## Summary

- **30 connected-building groups** with **74 links**: 41 high, 23 medium and 10 low confidence.
- 16 suspected connections were checked and rejected, or remain unverified.
- Entrance records for 82 buildings, and 15 disagreements with the GIS entrance data.
- `gis_shared_walls_all` lists every pair of GIS footprints that share a wall: 175 pairs. Treat it as raw evidence, because touching footprints do not prove there is a door between them.

## The 15 most important connections for gameplay

| # | Link | Type | Conf. | Where (x, z) | Facades | Why |
|---|---|---|---|---|---|---|
| 1 | Goldwin Smith Hall (2013) ↔ Klarman Hall (2013A) | atrium | high | 58.1, -236.2 | E (rear wall, now inside the atrium) / W | Arts Quad to East Ave walk-through; the user's headline example |
| 2 | Olin Library (2047) ↔ Carl A. Kroch Library (2047A) | shared interior (underground wing) | high | 53.0, -133.0 | E (east end of the first floor / lower levels) / W | Olin -> Kroch underground (only way into Kroch) |
| 3 | Sibley Hall (2004) ↔ Milstein Hall (3802) | shared corridor at floor 2 (plus dome/lower level) | high | 36.7, -443.4 | E / S | Sibley <-> Milstein on floor 2 |
| 4 | Milstein Hall (3802) ↔ Rand Hall (2017) | shared corridor at floor 2 | high | 63.5, -467.5 | E / W | Milstein <-> Rand on floor 2 |
| 5 | Duffield Hall (2000) ↔ Upson Hall (2045) | atrium | high | 135.7, 325.2 | S / N | Duffield atrium <-> Upson, 24/7 indoor street |
| 6 | Duffield Hall (2000) ↔ Phillips Hall (2039H) | atrium | high | 138.1, 265.7 | E / W | Duffield atrium <-> Phillips |
| 7 | Physical Sciences Building (2076) ↔ Clark Hall (2082) | atrium | high | 216.3, -310.0 | E / W | PSB Clark Atrium <-> Clark |
| 8 | Physical Sciences Building (2076) ↔ Baker Laboratory (2019) | atrium | high | 186.5, -344.1 | N / S | PSB Baker Atrium <-> Baker |
| 9 | Clark Hall (2082) ↔ Rockefeller Hall (2014) | shared interior | high | 200.9, -265.2 | SW / NE | Clark <-> Rockefeller |
| 10 | Teagle Hall (2611) ↔ Barton Hall (1001) | tunnel | high | 347.7, 107.4 | W / E | Barton <-> Teagle tunnel under Garden Ave (student-accessible tunnel) |
| 11 | Statler Hall (2033) ↔ The Statler Hotel (2033A) | shared interior | high | 153.6, 92.4 | N / S | Statler Hall <-> Statler Hotel |
| 12 | Kennedy Hall (1080S) ↔ Roberts Hall (1080N) | shared corridor at ground floor and floor 4 | high | 374.4, -154.3 | NW / S | Kennedy <-> Roberts (ground and floor 4) |
| 13 | Albert R. Mann Library (1027) ↔ Plant Science Building (1022) | enclosed bridge/skyway | medium | 615.5, -172.7 | SW / NE | Mann lobby <-> Plant Science breezeway |
| 14 | Martin Y. and Margaret Lee Tang Hall (2037T) ↔ Bard Hall (2070) | shared interior | high | 4.7, 336.8 | W / NE | Tang (Thurston) <-> Bard |
| 15 | Lynah Rink (2613) ↔ Bartels Hall (2631) | shared corridor | high | 581.1, 131.4 | E / W | Lynah <-> Bartels connector |

## Groups

### Goldwin Smith Hall + Klarman Hall

Members: Goldwin Smith Hall `2013`, Klarman Hall `2013A`

- **Goldwin Smith Hall ↔ Klarman Hall**: atrium, *high*, public. Klarman's 7,700 sq ft glass atrium encloses Goldwin Smith's old rear (east) wall and its rounded rear auditorium (the "rotunda"); passageways were cut through Goldwin Smith's foundation into Klarman. Link is Goldwin Smith east facade = Klarman west side. Floors: every floor: Klarman's two three-storey office towers meet Goldwin Smith's corridors on each floor; atrium also has a lower level (Temple of Zeus cafe opens onto it). Location (GIS shared wall midpoint): x 58.1, z -236.2; facade of Goldwin Smith Hall: E (rear wall, now inside the atrium), of Klarman Hall: W; shared wall about 183.3 m. Sources: KLARMAN_NEWS, KLARMAN_SUST, WP_CENTRAL, GIS_BLD.

*Interior circulation:* Enter Goldwin Smith from the Arts Quad (west portico, gabled porch with arch). The entry hall leads straight east toward the rear rounded auditorium; corridors on each floor end at doors into the Klarman atrium, where the old rear wall and rotunda now stand indoors. Klarman's atrium is its own main entry and opens toward East Avenue (east side), so the pair is a walk-through from Arts Quad to East Ave.

### Olin Library + Kroch Library (+ Uris Library by staff tunnel)

Members: Olin Library `2047`, Carl A. Kroch Library `2047A`, Uris Library `2010`, McGraw Tower `2010T`

- **Olin Library ↔ Carl A. Kroch Library**: shared interior (underground wing), *high*, public. Kroch has no outside entrance of its own; it lies under the Arts Quad between Stimson and Goldwin Smith and is reached only through Olin. GIS Underground polygon #2 (~60 x 73 m) touches Olin, Stimson and Goldwin Smith footprints; the small 2047A footprint above ground is only its surface element. Floors: Olin lower levels / east end of the first floor ("Tiger Alley", the long striped passage) into Kroch, which is three storeys underground. Location (GIS Underground polygon #2 centroid (Kroch, under the Arts Quad SE corner)): x 53.0, z -133.0; facade of Olin Library: E (east end of the first floor / lower levels), of Carl A. Kroch Library: W. Sources: LIB_FAQ, WP_CENTRAL, WP_LIST, GIS_UG.
- **Uris Library ↔ Olin Library**: tunnel, *medium*, not a public route. Cornell Sun (2003, 2008, 2013) describes a tunnel under Central Avenue between Uris Library and Olin/Kroch reached by steep stairwells, used by library staff to shuttle books (Olin has no loading dock; deliveries arrive at the Uris dock). Not a public route; public access is unconfirmed (sources are 13-23 years old). Floors: basement level, under Central Avenue (Feeney Way) between Uris Library and Olin/Kroch. Location (between nearest facades (approximate)): x -70.2, z -79.1; facade of Uris Library: E, of Olin Library: W; gap about 21.2 m. Sources: SUN_TUNNELS.
- **Uris Library ↔ McGraw Tower**: shared interior, *high*, not a public route. McGraw Tower is part of the Uris Library building; tower stair access is via the library (chimes tours). Location (GIS shared wall midpoint): x -87.6, z -68.0; facade of Uris Library: SE, of McGraw Tower: N; shared wall about 8.2 m. Sources: FCS, GIS_BLD.

*Interior circulation:* Olin: main entrance on the west (plaza facing Uris Library, ~y15); an east entrance facing Stimson Hall (~y19, opened Nov 2017 during renovation, exit-only after 6 pm, not wheelchair accessible at that time). From Olin walk east along "Tiger Alley" to reach Kroch (rare books, Asia collections) on the levels below. Uris Library main entrance is on its east side facing the Olin plaza; its 1982 underground reading rooms are built into Libe Slope on the west.

### Sibley Hall + Milstein Hall + Rand Hall

Members: Sibley Hall `2004`, Milstein Hall `3802`, Rand Hall `2017`

- **Sibley Hall ↔ Milstein Hall**: shared corridor at floor 2 (plus dome/lower level), *high*, public. Milstein's elevated studio plate (25,000 sq ft) links the second levels of Sibley and Rand and cantilevers north over University Avenue toward the Foundry. Shared wall is Sibley's north/east side. Floors: 2nd floor plate meets Sibley's 2nd floor; Milstein's lower level and dome auditorium sit under it. Location (GIS shared wall midpoint): x 36.7, z -443.4; facade of Sibley Hall: E, of Milstein Hall: S; shared wall about 61.4 m. Sources: MILSTEIN_AAP, MILSTEIN_AR, WP_LIST, GIS_BLD.
- **Milstein Hall ↔ Rand Hall**: shared corridor at floor 2, *high*, public. Rand Hall's west side abuts Milstein; second levels connect. Floors: 2nd floor. Location (GIS shared wall midpoint): x 63.5, z -467.5; facade of Milstein Hall: E, of Rand Hall: W; shared wall about 17.6 m. Sources: MILSTEIN_AAP, MILSTEIN_AR, GIS_BLD.
- **Sibley Hall (internal)**: shared interior, *high*, public. Sibley East (1894) and Sibley West (1871) were joined in 1902 by the Sibley Dome block; one building today. Sources: FCS, WP_LIST.

*Interior circulation:* Enter Sibley from the Arts Quad (south side) or Milstein from its east doors near Rand/University Ave. On floor 2, walk Sibley -> Milstein studio plate -> Rand without going outside. The Milstein dome/stair links upper and lower floors; a concrete bridge inside Milstein crosses the dome space.

### Baker Lab + S.T. Olin Lab + Physical Sciences Building + Clark Hall + Rockefeller Hall (+ Micro-Kelvin)

Members: Baker Laboratory `2019`, S.T. Olin Chemistry Research Laboratory `2083`, Physical Sciences Building `2076`, Clark Hall `2082`, Rockefeller Hall `2014`, Micro-Kelvin Laboratory `2075`

- **Baker Laboratory ↔ S.T. Olin Chemistry Research Laboratory**: shared interior, *high*, public. S.T. Olin Lab is attached directly to the east end of Baker and has no entrance of its own; you enter through Baker. Location (GIS shared wall midpoint): x 212.1, z -411.0; facade of Baker Laboratory: NE, of S.T. Olin Chemistry Research Laboratory: W; shared wall about 16.7 m. Sources: FCS, GIS_BLD.
- **Physical Sciences Building ↔ Baker Laboratory**: atrium, *high*, public. PSB (2010) is physically connected to the south side of Baker Lab. Floors: ground floor public spaces: "Baker Portico" and "Baker Atrium". Location (GIS shared wall midpoint): x 186.5, z -344.1; facade of Physical Sciences Building: N, of Baker Laboratory: S; shared wall about 80.2 m. Sources: PSB_NEWS, PSB_REPORT, GIS_BLD.
- **Physical Sciences Building ↔ Clark Hall**: atrium, *high*, public. PSB connects to the west side of Clark Hall; the Clark Atrium hosts events. Floors: ground floor "Clark Atrium". Location (GIS shared wall midpoint): x 216.3, z -310.0; facade of Physical Sciences Building: E, of Clark Hall: W; shared wall about 89.9 m. Sources: PSB_NEWS, PSB_REPORT, GIS_BLD.
- **Clark Hall ↔ Baker Laboratory**: shared interior, *high*, public. Clark (1965) was built attached to the rear east wings of Baker. Location (GIS shared wall midpoint): x 214.6, z -362.1; facade of Clark Hall: N, of Baker Laboratory: SE; shared wall about 21.0 m. Sources: FCS, GIS_BLD.
- **Clark Hall ↔ Rockefeller Hall**: shared interior, *high*, public. Clark spans the space between Baker and Rockefeller; Clark connects Baker with Rockefeller. FCS also notes a passageway underneath Clark to buildings further east. Location (GIS shared wall midpoint): x 200.9, z -265.2; facade of Clark Hall: SW, of Rockefeller Hall: NE; shared wall about 22.3 m. Sources: FCS, ENG_TOUR, GIS_BLD.
- **Clark Hall ↔ Micro-Kelvin Laboratory**: shared interior, *low*, not a public route. Micro-Kelvin Lab footprint shares ~27 m of wall with Clark; low-vibration research space, not a public route. Location (GIS shared wall midpoint): x 226.2, z -238.9; facade of Clark Hall: S, of Micro-Kelvin Laboratory: NE; shared wall about 27.0 m. Sources: GIS_BLD.
- **Space Sciences Building ↔ Rockefeller Hall**: unverified, *low*, public access unknown. Space Sciences footprint is ~1.1 m from Rockefeller; no source describes an interior link. Treat as separate. Location (GIS shared wall midpoint): x 212.3, z -208.5; facade of Space Sciences Building: W, of Rockefeller Hall: SE; shared wall about 8.1 m. Sources: GIS_BLD.

*Interior circulation:* The Clark Atrium / Baker Atrium on the PSB ground floor is the hub: enter PSB from the south (East Ave/Feeney Way side) or Baker's west portico (columned centre entrance), then walk through to Clark and on to Rockefeller without going outside. PSB public ground floor: Baker Portico, Baker Atrium, Clark Atrium, South Passageway, Rockefeller Terrace.

### Duffield + Phillips + Upson + Grumman + Rhodes (+ Upson Automotive Lab)

Members: Duffield Hall `2000`, Phillips Hall `2039H`, Upson Hall `2045`, Grumman Hall `2043`, Frank H. T. Rhodes Hall `2051`, Upson Automotive Lab `2045A`

- **Duffield Hall ↔ Phillips Hall**: atrium, *high*, public. Duffield's atrium (built as phase 2 after the old lab was demolished) connects Duffield, Phillips and Upson; original plan had upper-level walkway bridges through the atrium. 2025-2027 NBBJ project adds a new connector between the Duffield Atrium and Phillips and folds Phillips into Duffield. Location (GIS shared wall midpoint): x 138.1, z 265.7; facade of Duffield Hall: E, of Phillips Hall: W; shared wall about 100.1 m. Sources: DUFF_SUN, WP_CENTRAL, DUFF_EXP, GIS_BLD.
- **Duffield Hall ↔ Upson Hall**: atrium, *high*, public. Doors between Duffield (atrium) and Upson exist; event rules require keeping them closed for amplified events. Atrium open 24/7 with Mattin's Cafe. Location (GIS shared wall midpoint): x 135.7, z 325.2; facade of Duffield Hall: S, of Upson Hall: N; shared wall about 36.1 m. Sources: DUFF_SUN, DUFF_RES, WP_CENTRAL, GIS_BLD.
- **Upson Hall ↔ Grumman Hall**: shared interior, *high*, public. Grumman is connected to Upson on the side away from the quad (south/east). Location (GIS shared wall midpoint): x 155.0, z 393.5; facade of Upson Hall: S, of Grumman Hall: N; shared wall about 20.1 m. Sources: WP_CENTRAL, GIS_BLD.
- **Frank H. T. Rhodes Hall ↔ Grumman Hall**: shared interior, *medium*, public. Rhodes' west facade has a glass cutaway that connects to Grumman and Upson (FCS). Location (GIS shared wall midpoint): x 170.0, z 398.1; facade of Frank H. T. Rhodes Hall: W, of Grumman Hall: E; shared wall about 27.3 m. Sources: FCS, GIS_BLD.
- **Frank H. T. Rhodes Hall ↔ Upson Hall**: shared interior, *medium*, public. Same glass cutaway; GIS footprints share only ~4.6 m, so the Rhodes-Upson link is probably through the Grumman junction. Location (GIS shared wall midpoint): x 163.7, z 391.9; facade of Frank H. T. Rhodes Hall: W, of Upson Hall: SE; shared wall about 4.6 m. Sources: FCS, GIS_BLD.
- **Upson Hall ↔ Upson Automotive Lab**: shared interior, *low*, not a public route. Upson Automotive Lab abuts Upson's south side; lab space. Location (GIS shared wall midpoint): x 145.3, z 377.5; facade of Upson Hall: S, of Upson Automotive Lab: E; shared wall about 17.2 m. Sources: GIS_BLD.

*Interior circulation:* Duffield atrium (open 24/7) is the Engineering Quad's indoor street: enter from the quad (north side of Duffield, ~y17) or from the lower west/south doors (~y14). From the atrium go east into Phillips or south into Upson; through Upson continue to Grumman and the Rhodes glass link. Note the 2025-2027 construction folding Phillips into Duffield.

### Kimball Hall + Tang Hall (formerly Thurston Hall) + Bard Hall

Members: Kimball Hall `2037K`, Martin Y. and Margaret Lee Tang Hall `2037T`, Bard Hall `2070`

- **Kimball Hall ↔ Martin Y. and Margaret Lee Tang Hall**: shared interior, *high*, public. Kimball was built as the eastern pavilion of Thurston (now Tang) Hall; single brick-and-concrete structure. Location (GIS shared wall midpoint): x 52.8, z 327.5; facade of Kimball Hall: NW, of Martin Y. and Margaret Lee Tang Hall: E; shared wall about 29.7 m. Sources: FCS, ENG_TOUR, GIS_BLD.
- **Martin Y. and Margaret Lee Tang Hall ↔ Bard Hall**: shared interior, *high*, public. Bard Hall is attached to the end of Thurston/Tang (FCS says east end; GIS shows Bard on the west side of the complex, matching the Engineering tour "west wing"). A four-storey addition (2022+) extends the Tang-Kimball-Bard complex. Location (GIS shared wall midpoint): x 4.7, z 336.8; facade of Martin Y. and Margaret Lee Tang Hall: W, of Bard Hall: NE; shared wall about 44.2 m. Sources: FCS, WP_LIST, KTB_NEWS, GIS_BLD.

*Interior circulation:* Enter Bard from the Engineering Quad (narrow limestone/glass entry facade) or Kimball from the quad side (north, ~y8); walk the length of the complex indoors. Lower doors on the south/gorge side are 4-6 m lower (~y2), i.e. about one floor down.

### Hollister Hall + Snee Hall

Members: Hollister Hall `2046`, Snee Hall `2049`

- **Hollister Hall ↔ Snee Hall**: shared interior, *medium*, public access unknown. GIS footprints share ~20 m of wall (Hollister west/south-west side, Snee east). No text source describes an interior door; treat as physically attached, interior link unverified. Hollister also has an underground footprint (GIS Underground #4, ~16 x 45 m, likely the DeFrees Hydraulics Lab). Location (GIS shared wall midpoint): x -63.4, z 340.8; facade of Hollister Hall: S, of Snee Hall: N; shared wall about 19.9 m. Sources: GIS_BLD.

*Interior circulation:* Snee entrances are off Central Avenue and east of the Ward lot (FCS). A walkway with stairs runs between Bard and Hollister toward Snee.

### Gates Hall + Bowers CIS Building

Members: Bill & Melinda Gates Hall `2044`, Computing and Information Science Building `2044A`

- **Bill & Melinda Gates Hall ↔ Computing and Information Science Building**: enclosed bridge/skyway, *medium*, public. New L-shaped Bowers CIS building south of Gates is linked to the eastern end of Gates at floors 2-4 by a pedestrian bridge, supported by caissons from Campus Road. Opening was planned for 2025; completion is not confirmed by sources found. GIS footprints do not touch (bridge not in footprint layer). Floors: floors 2, 3 and 4. Location (between nearest facades (approximate)): x 294.6, z 240.2; facade of Bill & Melinda Gates Hall: E, of Computing and Information Science Building: N; gap about 9.1 m. Sources: BOWERS.

*Interior circulation:* Gates: per FCS enter by door 2 on the north side from Campus Road, exit by door 5 on the east side to Hoy Road; the centre stair in the atrium goes up. Architectural Record: because of the grade change the entrance is at the lower level with the 151-seat lecture hall.

### Statler Hall (incl. Beck Center) + Statler Hotel

Members: Statler Hall `2033`, The Statler Hotel `2033A`

- **Statler Hall ↔ The Statler Hotel**: shared interior, *high*, public. Statler Hall (1948) is connected to the Statler Hotel at its north end (hotel replaced in 1987-89). Beck Center (2004) is an addition on the east side of Statler Hall with a three-storey glass atrium; it has no separate facility code. Location (GIS shared wall midpoint): x 153.6, z 92.4; facade of Statler Hall: N, of The Statler Hotel: S; shared wall about 46.3 m. Sources: STATLER, FCS, GIS_BLD.

*Interior circulation:* Statler Hall main entrance: multi-storey limestone/glass arched entrance on East Ave (west side, opposite Sage Hall lot); a second entrance with an aluminium/glass porch faces Barton Hall (east). Park Atrium is a three-storey entrance space; Beck Center atrium is on the east. Walk north inside to the hotel; hotel porte-cochere faces Ives Hall, Statler Club entrance off Peter Plaza.

### Mann Library + Mann Addition + Warren Hall + Plant Science + Emerson + Bradfield (+ Fernow)

Members: Albert R. Mann Library `1027`, Mann Library Addition `1027A`, Warren Hall `1026`, Plant Science Building `1022`, Emerson Hall `1028E`, Bradfield Hall `1028B`, Fernow Hall `1029`

- **Albert R. Mann Library ↔ Mann Library Addition**: atrium, *high*, public. Renovated Mann joined to the Mann Library Addition (2000); atrium reading room connects old library and addition. Addition also has an underground part (GIS Underground #410). Location (GIS shared wall midpoint): x 649.1, z -209.6; facade of Albert R. Mann Library: NE, of Mann Library Addition: W; shared wall about 59.8 m. Sources: MANN_NEWS, GIS_BLD, GIS_UG.
- **Warren Hall ↔ Albert R. Mann Library**: shared interior, *high*, public access unknown. 1958 addition connecting Warren and Mann closed the NE corner of the Ag Quad. Public door between them unverified. Location (GIS shared wall midpoint): x 618.8, z -225.3; facade of Warren Hall: SE, of Albert R. Mann Library: N; shared wall about 17.2 m. Sources: FCS, WP_CENTRAL, GIS_BLD.
- **Albert R. Mann Library ↔ Plant Science Building**: enclosed bridge/skyway, *medium*, public. A breezeway between the Mann lobby and Plant Science (library notice; book drop is in it). "Breezeway" may be roofed but open-sided. Location (GIS shared wall midpoint): x 615.5, z -172.7; facade of Albert R. Mann Library: SW, of Plant Science Building: NE; shared wall about 24.5 m. Sources: MANN_NEWS, WP_CENTRAL, GIS_BLD.
- **Plant Science Building ↔ Emerson Hall**: unverified, *low*, public access unknown. Footprints share ~9 m (Plant Science east side). No text source. Location (GIS shared wall midpoint): x 643.3, z -143.8; facade of Plant Science Building: E, of Emerson Hall: W; shared wall about 8.8 m. Sources: GIS_BLD.
- **Emerson Hall ↔ Bradfield Hall**: unverified, *low*, public access unknown. Emerson and Bradfield (both Ulrich Franzen, 1968-69) footprints share ~7 m. No text source. Location (GIS shared wall midpoint): x 679.1, z -123.1; facade of Emerson Hall: S, of Bradfield Hall: N; shared wall about 7.2 m. Sources: GIS_BLD.
- **Emerson Hall ↔ Fernow Hall**: unverified, *low*, public access unknown. Footprints 0.15 m apart. No text source. Location (GIS shared wall midpoint): x 701.7, z -157.9; facade of Emerson Hall: NE, of Fernow Hall: W; shared wall about 6.2 m. Sources: GIS_BLD.

*Interior circulation:* Mann main entrance faces the Ag Quad (west). Inside, the lobby leads to the atrium joining the 1952 building and the addition toward Beebe Lake; the breezeway to Plant Science leaves from the lobby.

### Kennedy Hall + Roberts Hall

Members: Kennedy Hall `1080S`, Roberts Hall `1080N`

- **Kennedy Hall ↔ Roberts Hall**: shared corridor at ground floor and floor 4, *high*, public. One complex (Gwathmey Siegel, 1990) with an archway between the two halls; access between them on the ground floor and the fourth floor. Call Alumni Auditorium (116 Kennedy) projects east from Kennedy. Floors: ground floor and 4th floor (common fourth floor over an archway). Location (GIS shared wall midpoint): x 374.4, z -154.3; facade of Kennedy Hall: NW, of Roberts Hall: S; shared wall about 21.5 m. Sources: WP_ROBERTS, WP_CENTRAL, GIS_BLD.

*Interior circulation:* Walk through the ground-floor link or go up to floor 4; the archway at grade lets you pass through outdoors between the Ag Quad and Tower Road side.

### Corson Hall + Mudd Hall + Corson-Mudd atrium

Members: Dale R. Corson Hall `1019E`, Seeley G. Mudd Hall `1019W`, Corson-Mudd Atrium `1019A`

- **Corson-Mudd Atrium ↔ Dale R. Corson Hall**: atrium, *high*, public. Four-storey atrium (GIS 1019A "Biological Sciences") between Corson (east) and Mudd (west). Location (GIS shared wall midpoint): x 451.7, z -29.9; facade of Corson-Mudd Atrium: NE, of Dale R. Corson Hall: W; shared wall about 30.7 m. Sources: WP_LIST, GIS_BLD.
- **Corson-Mudd Atrium ↔ Seeley G. Mudd Hall**: atrium, *high*, public. Same atrium. Location (GIS shared wall midpoint): x 432.0, z -25.0; facade of Corson-Mudd Atrium: W, of Seeley G. Mudd Hall: E; shared wall about 32.3 m. Sources: WP_LIST, GIS_BLD.

*Interior circulation:* Enter the atrium from Tower Road (north, ~y32-34) or the SE door; Corson and Mudd open off it on every level.

### Weill Hall + Biotechnology Building (+ Corson-Mudd, Plant Science) basement tunnels

Members: Weill Hall `1014`, Biotechnology Building `1018`, Corson-Mudd Atrium `1019A`

- **Weill Hall ↔ Biotechnology Building**: tunnel, *medium*, not a public route. Ezra (2009): Weill basement level connects to Plant Science, Biotech, Corson-Mudd and the loading dock by tunnels. GIS Underground polygon #6 (~98 x 95 m) touches both Weill and Biotech; #5 sits under Weill. Likely service/research corridors, not a public route. Floors: basement. Location (GIS Underground polygon #6 centroid): x 522.6, z 60.7. Sources: WEILL_EZRA, GIS_UG.
- **Weill Hall ↔ Corson-Mudd Atrium**: tunnel, *low*, not a public route. Same Ezra description; no GIS polygon shows this branch. Floors: basement. Location (between nearest facades (approximate)): x 478.7, z -4.5; facade of Weill Hall: NW, of Corson-Mudd Atrium: SE; gap about 58.8 m. Sources: WEILL_EZRA.

*Interior circulation:* Treat as service tunnels; above ground the buildings are separate.

### Martha Van Rensselaer Hall (+ East and West) + Human Ecology Building (+ garage, bridge)

Members: Martha Van Rensselaer Hall `1015A`, Martha Van Rensselaer Hall East `1015E`, Martha Van Rensselaer Hall West `1015W`, Human Ecology Building `1011`, Forest Home Drive Garage `1011P`, Bridge HEB Pedestrian `4400A`

- **Martha Van Rensselaer Hall ↔ Martha Van Rensselaer Hall East**: shared interior, *high*, public. Spiral stair tower connects all five floors of MVR with MVR East. Floors: all five floors via the spiral stair tower at MVR's NE corner. Location (GIS shared wall midpoint): x 482.8, z -338.0; facade of Martha Van Rensselaer Hall: E, of Martha Van Rensselaer Hall East: SW; shared wall about 16.5 m. Sources: MVR_NEWS, GIS_BLD.
- **Martha Van Rensselaer Hall ↔ Martha Van Rensselaer Hall West**: shared interior, *medium*, public. Central block with flanking wings; footprints share walls. Location (GIS shared wall midpoint): x 400.4, z -339.1; facade of Martha Van Rensselaer Hall: NW, of Martha Van Rensselaer Hall West: S; shared wall about 17.3 m. Sources: GIS_BLD, FCS.
- **Martha Van Rensselaer Hall ↔ Human Ecology Building**: atrium, *medium*, public. Courtyard and interior commons connect MVR with the Human Ecology Building to the north (Forest Home Drive). Location (GIS shared wall midpoint): x 415.0, z -337.4; facade of Martha Van Rensselaer Hall: NW, of Human Ecology Building: SW; shared wall about 20.9 m. Sources: MVR_NEWS, GIS_BLD.
- **Human Ecology Building ↔ Forest Home Drive Garage**: shared interior, *high*, not a public route. HEB sits on top of the Forest Home Drive garage (shared ~138 m, GIS Underground #1210). Location (GIS shared wall midpoint): x 444.8, z -390.3; facade of Human Ecology Building: NE, of Forest Home Drive Garage: NW; shared wall about 138.0 m. Sources: GIS_BLD, GIS_UG.
- **Human Ecology Building ↔ Bridge HEB Pedestrian**: enclosed bridge/skyway, *low*, public access unknown. GIS "Bridge HEB Pedestrian" touches HEB and the garage; whether it is enclosed is unverified. Location (GIS shared wall midpoint): x 411.3, z -390.6; facade of Human Ecology Building: W, of Bridge HEB Pedestrian: E; shared wall about 7.0 m. Sources: GIS_BLD.

*Interior circulation:* MVR main entrances face the Ag/Human Ecology side (SW doors ~y37); go through the commons north into HEB; the spiral stair in MVR's NE corner reaches every floor of MVR East.

### Ives Hall + Ives East + Ives West + Ives Faculty Wing (Catherwood Library)

Members: Ives Hall `1009`, Ives Hall East `1008`, Ives Hall West `1008A`, Ives Hall Faculty Wing `1003`

- **Ives Hall ↔ Ives Hall East**: shared interior, *medium*, public. Footprints share ~28 m. Catherwood Library east wing (1962) adjoins the 1998 Ives Hall teaching building (Phase I/II). Location (GIS shared wall midpoint): x 268.0, z -23.5; facade of Ives Hall: E, of Ives Hall East: N; shared wall about 27.7 m. Sources: GIS_BLD, ILR.
- **Ives Hall ↔ Ives Hall West**: shared interior, *medium*, public. Footprints share ~17 m. Location (GIS shared wall midpoint): x 212.3, z -13.3; facade of Ives Hall: SW, of Ives Hall West: N; shared wall about 17.4 m. Sources: GIS_BLD.
- **Ives Hall West ↔ Ives Hall Faculty Wing**: shared interior, *medium*, public. Footprints share ~11 m. Location (GIS shared wall midpoint): x 215.8, z 10.4; facade of Ives Hall West: S, of Ives Hall Faculty Wing: N; shared wall about 10.9 m. Sources: GIS_BLD.

*Interior circulation:* Ives Hall (1998) is the hub; Catherwood Library adjoins it. ILR facilities page mentions an upper courtyard and lower Katz courtyard as access points.

### King-Shaw Hall + Dolgen Hall + ILR Research Building

Members: King-Shaw Hall `1007A`, Dolgen Hall `1007E`, ILR Research Building `1007R`

- **King-Shaw Hall ↔ Dolgen Hall**: shared corridor at floor 2, *medium*, public. Garden Avenue complex of three brick buildings linked by a common second floor; King-Shaw becomes ILR Student Commons with Jerry's Cafe (reopening 2027). Floors: common 2nd floor; 2025-27 renovation reconfigures floors 2-5 of King-Shaw as the connection. Location (GIS shared wall midpoint): x 321.9, z -26.4; facade of King-Shaw Hall: N, of Dolgen Hall: S; shared wall about 20.4 m. Sources: ILR, GIS_BLD.
- **King-Shaw Hall ↔ ILR Research Building**: shared corridor at floor 2, *medium*, public. Same. Location (GIS shared wall midpoint): x 322.3, z 37.7; facade of King-Shaw Hall: S, of ILR Research Building: N; shared wall about 20.3 m. Sources: ILR, GIS_BLD.

*Interior circulation:* Under renovation 2025-2027; King-Shaw (centre) links Dolgen (north) and the ILR Research Building (south).

### Myron Taylor Hall + Hughes Hall + Jane Foster Addition (+ Anabel Taylor Hall)

Members: Myron Taylor Hall `2021`, Hughes Hall `3028`, Jane Foster Library Addition `2021A`, Anabel Taylor Hall `2038`

- **Myron Taylor Hall ↔ Hughes Hall**: shared interior, *high*, public. Hughes Hall (1963) addition; connecting segment three storeys with a loggia on the first floor; ground-floor collaborative spaces at the juncture of Myron Taylor and Hughes. Location (GIS shared wall midpoint): x -168.2, z 343.0; facade of Myron Taylor Hall: S, of Hughes Hall: NE; shared wall about 14.9 m. Sources: FCS, WP_LAW, GIS_BLD.
- **Myron Taylor Hall ↔ Jane Foster Library Addition**: shared interior, *high*, public. Jane M. Foster Library Addition (1987-88) on the south facade: second tower, atrium, library, new entrance on Central Ave. Location (GIS shared wall midpoint): x -143.0, z 341.1; facade of Myron Taylor Hall: SE, of Jane Foster Library Addition: N; shared wall about 41.0 m. Sources: FCS, GIS_BLD.
- **Myron Taylor Hall ↔ Anabel Taylor Hall**: unverified, *low*, public access unknown. Anabel Taylor (1953) is the "adjoining building"; footprints share ~6 m, and GIS Underground #7 (the Law School underground classroom addition, ~2014, 40,000 sq ft) touches both. No source confirms a public interior door. Location (GIS shared wall midpoint): x -166.5, z 259.2; facade of Myron Taylor Hall: N, of Anabel Taylor Hall: SW; shared wall about 6.2 m. Sources: FCS, GIS_BLD, GIS_UG, LAW_SUST.

*Interior circulation:* Main entrance: tower at the SW corner of Myron Taylor's L-plan; more prominent entrance via the Jane Foster addition on Central Ave. The site slopes down away from Central Ave; the western block is fronted by a sunken courtyard. Underground classrooms are under the courtyard/lawn beside Myron Taylor.

### Barton Hall + Teagle Hall

Members: Barton Hall `1001`, Teagle Hall `2611`

- **Teagle Hall ↔ Barton Hall**: tunnel, *high*, public. Tunnel under Garden Ave linking Teagle to Barton; Sun (2003) calls it the only tunnel easily accessible to students; probably built with Teagle (1953). Teagle is east of Garden Ave, Barton west. Floors: Teagle lower level to Barton, under Garden Avenue. Location (between nearest facades (approximate)): x 347.7, z 107.4; facade of Teagle Hall: W, of Barton Hall: E; gap about 28.0 m. Sources: FCS, TEAGLE_ATH, SUN_TUNNELS.

*Interior circulation:* From Barton's Garden Ave (rear/east) side go down to the tunnel and come up in Teagle's lower level (pool/locker floors).

### Bartels Hall (Newman Arena, Friedman Strength Center) + Lynah Rink

Members: Bartels Hall `2631`, Friedman Strength and Conditioning Center `2631A`, Lynah Rink `2613`

- **Lynah Rink ↔ Bartels Hall**: shared corridor, *high*, public. A white concrete block structure with wall buttresses connects Lynah Rink (west) to Bartels Hall (east). Location (GIS shared wall midpoint): x 581.1, z 131.4; facade of Lynah Rink: E, of Bartels Hall: W; shared wall about 49.9 m. Sources: FCS, WP_LYNAH, GIS_BLD.
- **Bartels Hall ↔ Friedman Strength and Conditioning Center**: shared interior, *high*, public. Friedman Strength & Conditioning Center is on the first floor of Bartels / attached to it (GIS shares ~65 m). Newman Arena is inside Bartels. Location (GIS shared wall midpoint): x 668.6, z 158.4; facade of Bartels Hall: SE, of Friedman Strength and Conditioning Center: NW; shared wall about 64.9 m. Sources: BARTELS_ATH, GIS_BLD.

*Interior circulation:* Bartels: main entrances via the north and south loggias (FCS), the north one with two intersecting stairs. The Lynah connector joins on Bartels' west side.

### Court Hall + Kay Hall + Bauer Hall

Members: Court Hall `3202`, Kay Hall `3202K`, Bauer Hall `3202A`

- **Kay Hall ↔ Bauer Hall**: enclosed bridge/skyway, *high*, not a public route. Bauer is south of the sky-bridge, Kay north of it, Court perpendicular to Kay. Residents only. Floors: enclosed on floors 2 and 3; open-air walkway on floor 4. Location (GIS shared wall midpoint): x 473.7, z -768.7; facade of Kay Hall: SW, of Bauer Hall: NE; shared wall about 5.3 m. Sources: WP_CKB, WP_NORTH, GIS_BLD.
- **Kay Hall ↔ Court Hall**: shared interior, *high*, not a public route. Court is perpendicular to Kay; footprints share ~11 m. Location (GIS shared wall midpoint): x 502.9, z -810.6; facade of Kay Hall: NE, of Court Hall: SE; shared wall about 10.8 m. Sources: WP_CKB, GIS_BLD.

*Interior circulation:* Card-access residence hall; the sky-bridge crosses over a walkway between Kay and Bauer.

### Toni Morrison Hall + Morrison Dining

Members: Toni Morrison Hall `3221`

- **Toni Morrison Hall (internal)**: shared interior, *high*, public. Morrison Dining (opened Jan 2022, 58,230 sq ft) is attached to/inside Toni Morrison Hall (same facility code). Ganedago Hall (3222) shares the NCRE "Site 1" but no source shows an interior link and GIS footprints do not touch: treat Ganedago as separate. Sources: WP_NORTH, NCRE.

*Interior circulation:* Dining hall is open to all; residence floors card-access.

### Vet College complex: Schurman Hall, Vet Education Center, Vet Research Tower, CVM Center, Moore Lab, Basic Science, hospital and clinical wings

Members: Schurman Hall `1150C`, Veterinary Education Center `1163`, Veterinary Research Tower `1140`, CVM Center `1170`, Moore Laboratory `1150E`, Basic Science Building `1150D`, Necropsy Wing `1150F`, Clinical Programs Center (Surgery Wing) `1151`, Clinical Programs Center (Multipurpose Wing) `1152`, Veterinary Medical Center `1164`, East Campus Research Facility `1165`, Animal Health Diagnostic Center `1166`

- **Veterinary Education Center ↔ Veterinary Research Tower**: atrium, *high*, public. 2019 Weiss/Manfredi project created a new Tower Road entrance and public atrium uniting the entrances of Schurman Hall, the Vet Education Center and the Vet Research Tower. Location (GIS shared wall midpoint): x 1482.3, z -47.9; facade of Veterinary Education Center: W, of Veterinary Research Tower: NE; shared wall about 28.9 m. Sources: VET_FAQ, GIS_BLD.
- **Schurman Hall ↔ CVM Center**: atrium, *high*, public. Same unified entrance/atrium; 1170 "CVM Center" is the GIS code touching Schurman, VRT, VEC, Moore Lab. Location (GIS shared wall midpoint): x 1456.6, z -108.4; facade of Schurman Hall: S, of CVM Center: NW; shared wall about 5.2 m. Sources: VET_FAQ, GIS_BLD.
- **Veterinary Education Center ↔ CVM Center**: atrium, *high*, public. Same. Location (GIS shared wall midpoint): x 1495.2, z -65.6; facade of Veterinary Education Center: N, of CVM Center: SE; shared wall about 41.1 m. Sources: VET_FAQ, GIS_BLD.
- **Clinical Programs Center (Multipurpose Wing) ↔ Veterinary Medical Center**: shared interior, *medium*, not a public route. 67,000 sq ft addition connects the hospital (Vet Medical Center) to the college; clinical wings share walls. Location (GIS shared wall midpoint): x 1553.2, z -59.0; facade of Clinical Programs Center (Multipurpose Wing): S, of Veterinary Medical Center: NW; shared wall about 85.5 m. Sources: VET_FAQ, GIS_BLD.
- **Basic Science Building ↔ Schurman Hall**: shared interior, *high*, not a public route. Basic Science Building attached to the north end of Schurman. Location (GIS shared wall midpoint): x 1456.1, z -141.5; facade of Basic Science Building: SW, of Schurman Hall: N; shared wall about 22.7 m. Sources: FCS, GIS_BLD.
- **Moore Laboratory ↔ Schurman Hall**: shared interior, *high*, not a public route. Moore Lab attached to the east side of Schurman. Location (GIS shared wall midpoint): x 1466.8, z -110.5; facade of Moore Laboratory: W, of Schurman Hall: S; shared wall about 23.0 m. Sources: FCS, GIS_BLD.

*Interior circulation:* Enter from Tower Road into the atrium (north); the Flower-Sprecher Vet Library is in the Vet Education Center (first floor per library site; timeline also mentions a 2017 move to the new building - conflicting).

### Stocking Hall (West tower + new East building + Dairy plant/Dairy Bar)

Members: Stocking Hall `1041`, Stocking Hall (Food Science Laboratories) `1041A`, Stocking Hall (Dairy Building) `1063`, Stocking Hall (Cornell Dairy & Dairy Bar) `1063A`

- **Stocking Hall ↔ Stocking Hall (Food Science Laboratories)**: shared interior, *high*, public. 2011-2016 renovation replaced the middle "runway" with a new four-storey building and refurbished the historic Wing Drive tower (Stocking West). Location (GIS shared wall midpoint): x 1028.5, z -20.3; facade of Stocking Hall: E, of Stocking Hall (Food Science Laboratories): W; shared wall about 34.5 m. Sources: STOCKING, GIS_BLD.
- **Stocking Hall (Food Science Laboratories) ↔ Stocking Hall (Dairy Building)**: shared interior, *medium*, public. Dairy plant and glass-fronted Dairy Bar along Tower Road are part of the rebuilt complex (GIS shares ~40 m). Location (GIS shared wall midpoint): x 1090.2, z -10.9; facade of Stocking Hall (Food Science Laboratories): E, of Stocking Hall (Dairy Building): W; shared wall about 39.8 m. Sources: STOCKING, GIS_BLD.
- **Stocking Hall (Dairy Building) ↔ Stocking Hall (Cornell Dairy & Dairy Bar)**: shared interior, *medium*, public. Dairy Bar addition. Location (GIS shared wall midpoint): x 1117.9, z -24.2; facade of Stocking Hall (Dairy Building): N, of Stocking Hall (Cornell Dairy & Dairy Bar): SW; shared wall about 95.9 m. Sources: GIS_BLD.

*Interior circulation:* Dairy Bar faces Tower Road; the complex is continuous inside. Wing Hall (1042A) is a separate neighbour to the south.

### Lyon Hall + War Memorial + McFaddin Hall (+ Mennen)

Members: Lyon Hall `3011`, War Memorial `3013`, McFaddin Hall `3012`, Mennen Hall `3014`

- **Lyon Hall ↔ War Memorial**: shared corridor, *medium*, not a public route. WWI Memorial group: twin towers with a connecting cloister and court, flanked by Lyon (north) and McFaddin (south). Cloister may be open-sided. Location (GIS shared wall midpoint): x -323.3, z -77.1; facade of Lyon Hall: SE, of War Memorial: N; shared wall about 8.0 m. Sources: FCS, GIS_BLD.
- **War Memorial ↔ McFaddin Hall**: shared corridor, *medium*, not a public route. Same. Location (GIS shared wall midpoint): x -322.5, z -41.3; facade of War Memorial: S, of McFaddin Hall: NE; shared wall about 7.6 m. Sources: FCS, GIS_BLD.
- **Mennen Hall ↔ Lyon Hall**: shared interior, *low*, not a public route. Footprints share ~9 m. Location (GIS shared wall midpoint): x -331.3, z -94.7; facade of Mennen Hall: S, of Lyon Hall: N; shared wall about 8.8 m. Sources: GIS_BLD.

*Interior circulation:* Residence halls (card access). Boldt Hall-Boldt Tower are separated by an open arcaded passage (not interior).

### Sage Hall (Dyson Atrium)

Members: Sage Hall `3002`

- **Sage Hall (internal)**: atrium, *high*, public. 1998 reconstruction roofed the inner courtyard with glass to create the Dyson Atrium (social hub; Atrium Cafe and coffee bar in the atrium tower). Single building; no link to other buildings (Sage Substation 5326 abuts, utility only). Sources: WP_SAGE, SAGE_NEWS.

*Interior circulation:* Enter on East Ave side or the south; the atrium is the centre of the building with classrooms and offices around it.

### Willard Straight Hall (incl. Okenshields)

Members: Willard Straight Hall `2020`

- **Willard Straight Hall (internal)**: shared interior, *high*, public. Okenshields dining is inside WSH (no separate building). Ivy Room merged into Okenshields in 2021. Sources: WP_WSH, WSH_SCL, FCS.

*Interior circulation:* Ho Plaza (east) entrance enters the 4th floor of 6 (main lobby); the west/parking-lot doors on Libe Slope enter at ground level (floor 1). Okenshields: "southwest level" (1975 record). Main Ho Plaza entrance was historically the men's entrance; the smaller south entrance was the women's.

### Bailey Hall + rear addition

Members: Bailey Hall `1024`, Bailey Hall Addition `1024A`

- **Bailey Hall ↔ Bailey Hall Addition**: shared interior, *high*, not a public route. Three-storey addition built into the back (north) of Bailey for mechanical systems, guests and performers (2006). Location (GIS shared wall midpoint): x 318.3, z -269.0; facade of Bailey Hall: N, of Bailey Hall Addition: S; shared wall about 34.0 m. Sources: BAILEY, GIS_BLD.

*Interior circulation:* Audience enters from Bailey Plaza (south); addition is backstage.

### Savage Hall + Kinzelberg Hall

Members: Savage Hall `2032`, Kinzelberg Hall `2032A`

- **Savage Hall ↔ Kinzelberg Hall**: shared interior, *medium*, public. Kinzelberg is an addition to Savage (footprints share ~14 m). Location (GIS shared wall midpoint): x 334.9, z -307.6; facade of Savage Hall: NE, of Kinzelberg Hall: S; shared wall about 14.4 m. Sources: FCS, GIS_BLD.

### Sage House + Schuyler House

Members: Sage House `2701`, Schuyler House (original section) `2702`, Schuyler House (infirmary wing) `2703`

- **Schuyler House (infirmary wing) ↔ Sage House**: shared interior, *medium*, not a public route. 1911 infirmary wing attached to both Sage House and Schuyler House (downtown, Seneca St). Location (GIS shared wall midpoint): x -625.4, z 794.6; facade of Schuyler House (infirmary wing): SE, of Sage House: NW; shared wall about 7.6 m. Sources: FCS, GIS_BLD.

*Interior circulation:* Off main campus.

### Schoellkopf Memorial Hall + Paul Schoellkopf House; Grumman Squash Courts

Members: Schoellkopf Memorial Hall `2602B`, Paul Schoellkopf House `2602A`, Grumman Squash Courts `2610`

- **Schoellkopf Memorial Hall ↔ Paul Schoellkopf House**: unverified, *medium*, not a public route. Schoellkopf House is attached on the east by a raised concrete platform with metal stairs (outdoor link). Location (GIS shared wall midpoint): x 408.1, z 214.7; facade of Schoellkopf Memorial Hall: W, of Paul Schoellkopf House: E; shared wall about 17.6 m. Sources: FCS, GIS_BLD.
- **Grumman Squash Courts (internal)**: enclosed bridge/skyway, *medium*, not a public route. Grumman Squash Courts: a brick structure on the west side is attached by an enclosed concrete-and-glass walkway. Sources: FCS.

## Walkable links in the game

`client/src/interiors/rooms/links.ts` turns a subset of these links into doors between interiors (`LINKS`), with the main door each building sends you out of after arriving through a link (`MAIN`). Added 2026-11-28:

- **Mann Library (1027) ↔ Plant Science (1022)**, link 13 above (medium): a "Breezeway" door on the west wall of Mann's reading room leads to Plant Science, and back. The source calls it a breezeway between the Mann lobby and Plant Science, which may be roofed but open-sided. The game treats it as an indoor door. Exits after a link: Mann's Ag Quad door 1027-1 and Plant Science's east door 1022-5, the GIS primary door nearest Mann.
- **Tang Hall (2037T, formerly Thurston) ↔ Bard Hall (2070)**, link 14 above (high). "Tang" here is Tang Hall, not a "Tang Welcome Center"; no building of that name stands next to Bard. Bard's only physically joined neighbour with a sourced interior link is Tang. The GIS footprints share 44 m of wall, and FCS and the Engineering tour both describe Bard as the end wing of the Thurston/Tang complex. Hollister and Snee are not connected to Bard; Hollister ↔ Snee shares a wall, but no interior door is sourced for it.
- **Kimball Hall (2037K) ↔ Tang Hall**, also high confidence: Kimball was built as Thurston's eastern pavilion, so the complex can be walked Bard → Tang → Kimball. In the game the Kimball door is in Tang's original Thurston hall (spec room r2), not in the lobby.

## Checked and rejected, or unverified

- **Carpenter Hall - Hollister Hall**: not connected (no source; GIS footprints ~40 m apart) (medium).
- **Snee - Kimball/Thurston(Tang)/Bard**: Snee attaches to Hollister, not to KTB (GIS) (medium).
- **Olin Hall - Thurston(Tang) - Snee**: not connected; Olin Hall is free-standing (GIS); the "Olin Hall Foot" bridge 4406 is an outdoor footbridge (medium).
- **Sibley - Tjaden**: not connected (GIS gap; Milstein links Sibley to Rand only) (medium).
- **Toni Morrison - Ganedago**: separate buildings on one site; no interior link found (medium).
- **Mews - Appel**: near each other; no link found (Mews east and west wings are linked internally by a hallway and the Lund lounge) (medium).
- **Mews - Court-Kay-Bauer**: not connected (medium).
- **Kennedy/Roberts - Warren**: no source for a link; footprints do not touch (medium).
- **Day Hall**: free-standing (five masses around a court, all one building) (high).
- **Lincoln Hall**: free-standing (medium).
- **Malott - Bailey**: not connected; Malott's 1970s addition (Tower Rd/Garden Ave corner) is part of Malott (same fac) (medium).
- **Weill - Corson-Mudd above ground**: separate above ground; basement tunnels only (see bio-weill-biotech-tunnels) (medium).
- **Uris Hall - Ives**: Uris Hall blocks the Ives facade but is not connected (medium).
- **Statler Hotel - Ives**: adjacent across Peter Plaza; not connected (medium).
- **Willard Straight - Cornell Store**: separate; the Store is an underground mall under Ho Plaza with its own entrances facing WSH and Wee Stinky Glen (medium).
- **Bartels - Friedman Wrestling Center**: not adjacent in GIS; unverified (low).

## Entrances

Each building lists the sourced main entrance, any floor or slope notes, and a GIS door summary in the form side:count, compass side measured from the footprint centroid. Full per-door data (x, z, grade_y, estimated floor, primary, ada, auto_opener, service_flag) is in `entrances[].gis_public_doors`. Doors whose GIS type is utility, garage, exit-only or Bilco are left out, and so are service doors that are not primary.

| Building | fac | Main entrance (sourced) | Floors / slope | GIS doors (side:count) | ADA doors (sides) |
|---|---|---|---|---|---|
| Goldwin Smith Hall | 2013 | W: Arts Quad portico (gabled porch, arch on columns) | Arts Quad doors at ~y17.4 enter the ground/1st floor; N and S doors at ~y18-20 are the GIS accessible doors. | N:3 NE:1 NW:1 S:2 SE:1 W:2 | N,NE,S |
| Klarman Hall | 2013A | E: atrium, Klarman's main entry point, toward East Avenue | East-side main door ~y23.8 vs Arts Quad ~y17.4 (about 1.5 floors higher, derived from terrain); atrium has a lower level (Temple of Zeus cafe). | E:1 N:5 S:4 | E,N,S |
| Uris Library | 2010 | E: facing Olin plaza / McGraw Tower | East main ~y13.9; W/NW doors ~y10.4-11.2 lead to the 1982 underground reading rooms in Libe Slope (one floor lower). | E:1 N:1 NE:1 S:1 W:1 | E,S |
| Olin Library | 2047 | W: plaza facing Uris Library / Libe Slope | West ~y14.9; east entrance (facing Stimson, door 2047A-1) ~y18.8, about one floor higher by terrain. | E:1 NW:1 W:1 | E,W |
| Willard Straight Hall | 2020 | E: Ho Plaza (main lobby, 4th floor of 6) | Ho Plaza entrance = floor 4 (FCS, Student Affairs, Alumni Magazine). West/parking-lot doors on Libe Slope (~y-3.3) = ground level (floor 1). Terrain difference ~11 m = 3 floors, consistent. | N:2 NE:1 NW:1 S:2 SW:2 W:3 | N,NE,S,SW,W |
| The Cornell Store | 2088 | W (facing Willard Straight) and E (facing Wee Stinky Glen/Day Hall); underground mall below Ho Plaza | Enters at Ho Plaza underside; store is underground. | E:1 SE:1 W:3 | SE,W |
| Day Hall | 2026 | E: East Avenue (main entry, ornamented) | Second entry on the low two-storey mass facing the creek (west); NE main ~y22 vs W doors ~y18-19 (one floor lower). | NE:1 NW:1 SE:1 SW:1 | NE,NW,SE |
| Stimson Hall | 2011 | (GIS only) |  | E:2 N:1 SW:1 W:1 | E |
| Barnes Hall | 2009 | (GIS only) |  | E:1 NE:2 NW:2 W:1 | E,NE,W |
| Sage Chapel | 2005 | (GIS only) |  | E:1 N:1 NW:1 S:1 SE:2 SW:1 W:2 | S,SE |
| Uris Hall | 2087 | N: Tower Road (top of platform) and S: opposite the Statler (bottom of platform) | Top (Tower Rd, ~y24) and bottom (~y20) entrances differ by about one floor. | E:1 N:1 S:1 SE:1 SW:1 | E,N,S,SE,SW |
| Morrill Hall | 2001 | E: three primary entrances on the Arts Quad face | All doors ~y12; one original west entrance still used. | E:2 N:1 NE:2 NW:1 S:1 SE:2 | E,NE |
| McGraw Hall | 2003 | (GIS only) |  | E:1 N:1 NE:3 S:1 SE:2 SW:1 W:1 | SE |
| White Hall | 2002 | (GIS only) |  | E:2 N:3 NE:2 S:1 SE:2 | N,SE |
| Sibley Hall | 2004 | S: Arts Quad; also N/E toward University Ave and Milstein | Doors y14-17; Sibley links to Milstein on floor 2. | E:1 N:1 NE:3 NW:2 S:1 SE:2 SW:1 W:4 | N,NE,NW,S,SE,SW,W |
| Milstein Hall | 3802 | E: doors near Rand / under the cantilever | Ground ~y17-18; studio plate is floor 2. | E:2 W:1 | E |
| Rand Hall | 2017 | (GIS only) |  | S:1 | S |
| Olive Tjaden Hall | 2007 | (GIS only) |  | E:1 NE:1 SE:1 SW:1 | NE,SW |
| Lincoln Hall | 2008 | (GIS only) |  | E:1 N:1 NE:1 NW:2 SE:2 SW:1 | E,N,NE,SE |
| Herbert F. Johnson Museum of Art | 2086 | Entrance under the cantilevered fifth floor / bridge, facing University Ave | NE/SE ~y13; N doors ~y8-9 (lower level). | N:2 NE:1 S:1 SE:1 | NE,SE |
| Baker Laboratory | 2019 | W: centred entrance screened by two-storey limestone columns ("Baker Portico") | Doors y29-33. | E:1 N:1 NE:3 S:1 SE:2 W:1 | E,NE,S,SE |
| Physical Sciences Building | 2076 | S/SE: Feeney Way / East Ave side into the Baker and Clark atria | Doors y29-31 (ground floor public spaces). | NW:1 S:4 SE:8 SW:2 | NW,S,SE,SW |
| Clark Hall | 2082 | (GIS only) |  | NE:1 S:8 SE:2 SW:1 | S,SE,SW |
| Rockefeller Hall | 2014 | (GIS only) |  | N:2 NE:1 S:3 SE:3 | N,SE |
| Malott Hall | 2081 | NW: opposite Bailey Hall, reached by a wide staircase/walkway | Math admin offices are down the stairs from the main entrance, so the main door enters an upper floor. | NE:2 NW:1 S:1 SE:1 | NW |
| Savage Hall | 2032 | (GIS only) |  | SE:2 SW:2 W:1 | SE,SW |
| Duffield Hall | 2000 | N: Engineering Quad (atrium); NW and S doors at the lower west level | Quad doors ~y17 vs west/south ~y14 (about one floor). | N:2 NW:2 S:3 SW:1 | N,NW,S,SW |
| Phillips Hall | 2039H | (GIS only) |  | N:1 S:4 SE:3 | N,SE |
| Upson Hall | 2045 | NE and NW from the quad/Duffield; W main toward Hollister/Central Ave | Quad side ~y14; W and S ~y10 (one floor lower). Renovation added East and Northeast entries. | NE:1 NW:1 S:3 W:2 | NE,NW,S,W |
| Frank H. T. Rhodes Hall | 2051 | Brick entrance block set off-centre (FCS) | NW/SE doors ~y17; W/SW doors ~y12 (about one floor lower, gorge side). | N:1 NW:1 SE:2 SW:1 W:1 | N,NW,SE |
| Carpenter Hall | 2042 | (GIS only) |  | N:2 NE:2 SW:2 | N |
| Hollister Hall | 2046 | Stair leads to the Hollister entrance; stair tower SE corner faces Myron Taylor | Doors ~y6. | N:2 SE:2 W:2 | N,SE,W |
| Snee Hall | 2049 | W: off Central Ave; also east of the Ward lot | Central Ave side ~y1-2; SE ~y-1. | NW:2 SE:1 SW:1 W:3 | NW,SE,W |
| Kimball Hall | 2037K | N: Engineering Quad | N ~y8; SW ~y2 (one to two floors lower). | N:1 SE:1 SW:1 | N,SE,SW |
| Martin Y. and Margaret Lee Tang Hall | 2037T | (GIS only) |  | NW:1 SE:1 | NW,SE |
| Bard Hall | 2070 | N: narrow limestone/glass entry facade facing the Engineering Quad | Quad side ~y6; S/SW doors ~y1-2 (one floor lower). | N:1 NW:2 S:1 SW:1 | NW,SW |
| Bill & Melinda Gates Hall | 2044 | Door 2 on the north side from Campus Road (FCS); exit door 5 east to Hoy Road | Architectural Record: entrance at the lower level (151-seat lecture hall) because of the grade change. | E:2 SW:2 W:1 | E,SW,W |
| Olin Hall | 2024 | W: twin main doors under limestone reliefs (GIS 2024-1/2, FCS + Commons photo); SE accessible door 2024-7 | GIS doors y8-9. | E:1 N:2 NW:2 S:1 SE:1 | W (twin), SE |
| Statler Hall | 2033 | W: arched limestone/glass entrance on East Ave (opposite Sage lot); E: aluminium porch opposite Barton | W ~y18, E ~y22 (one floor apart). Park Atrium = 3-storey entrance space. | E:2 N:2 S:2 SE:1 W:2 | E,N,S,W |
| The Statler Hotel | 2033A | Porte-cochere facing Ives Hall; Statler Club entrance off Peter Plaza | N ~y19, NE ~y21. | N:1 NE:1 NW:2 SE:1 SW:1 | N,NE |
| Sage Hall | 3002 | Entrance with large wood bay window (FCS); E door marked main/ADA in GIS | Doors ~y16-17. | E:1 NW:1 S:1 SW:2 W:1 | E,SW |
| Myron Taylor Hall | 2021 | Seven-storey tower at the SW corner of the L; Jane Foster addition gives a more prominent entrance on Central Ave | Site slopes down away from Central Ave; west block fronts a sunken courtyard. Doors y-4 to y2. | E:2 NE:1 NW:5 SE:2 SW:1 W:3 | SE |
| Jane Foster Library Addition | 2021A | (GIS only) |  | E:1 W:1 | E |
| Hughes Hall | 3028 | (GIS only) |  | NW:1 S:1 SW:2 W:1 | NW,S,W |
| Anabel Taylor Hall | 2038 | E: Central Ave, under the WWII memorial tower | E ~y4; W ~y-4 (about two floors lower on the slope). | E:1 N:1 NW:1 W:2 | E |
| Barton Hall | 1001 | Twin-towered main facade originally facing East Ave (now blocked by Statler); secondary entrance at rear on Garden Ave | W ~y24, E ~y28 (one floor). | E:2 NW:1 S:1 SW:2 W:4 | E,NW,S,SW,W |
| Teagle Hall | 2611 | In the tower | Doors ~y30-31; tunnel to Barton from the lower level. | E:1 N:1 NE:2 NW:1 SW:1 W:1 | E,N,NE,SW |
| Bartels Hall | 2631 | N and S loggias (north one with two intersecting stairs) | Doors ~y38. | NE:2 NW:1 S:1 SW:2 | NE,NW,S,SW |
| Lynah Rink | 2613 | Projecting one-storey wing on the facade; stair on the west side | Doors y32-37. | NW:3 S:1 SE:2 SW:5 W:2 | NW,S,SE,SW,W |
| Schoellkopf Memorial Hall | 2602B | (GIS only) |  | E:2 NE:1 NW:1 S:2 SE:4 SW:1 W:3 | E,NE,NW,S,SE,W |
| Cornell Health | 2704 | (GIS only) |  | E:1 N:3 NE:1 S:1 SE:2 SW:1 W:2 | E,S,SE,SW,W |
| Ives Hall | 1009 | (GIS only) |  | E:1 NE:1 SE:1 SW:1 W:2 | E,NE,SE,SW,W |
| Weill Hall | 1014 | N: Tower Road | N doors ~y37; SW ~y32 (one floor lower, toward the Biotech courtyard). | N:3 NE:1 SW:2 W:2 | N,NE,SW |
| Corson-Mudd Atrium | 1019A | (GIS only) |  | N:3 NE:1 SE:1 | N,SE |
| Biotechnology Building | 1018 | Off Alumni Fields (FCS): loggia raised above the field by a grassy bank | Doors ~y32-35. | N:1 NE:1 S:1 SW:1 W:2 | N,NE,SW,W |
| Comstock Hall | 1081 | (GIS only) |  | NE:1 SE:1 SW:1 | NE,SE,SW |
| Albert R. Mann Library | 1027 | W: Ag Quad | Doors y39-40. | NW:1 SW:1 |  |
| Plant Science Building | 1022 | N: central entrance with engaged columns (FCS); GIS primaries on the E | Doors y37-41. | E:4 SE:5 SW:3 W:3 | E,SE,SW,W |
| Warren Hall | 1026 | (GIS only) |  | E:2 N:1 NW:1 SE:2 SW:1 W:4 | E,N,SE,W |
| Roberts Hall | 1080N | (GIS only) |  | E:1 S:3 W:1 | E,S,W |
| Kennedy Hall | 1080S | (GIS only) |  | E:1 N:2 NE:2 S:2 SE:2 | E,N,NE,S,SE |
| Bailey Hall | 1024 | S: Bailey Plaza (six primary doors) | Doors ~y35-36; lobby elevator accessible. | NE:2 S:6 SW:1 | NE,S |
| Martha Van Rensselaer Hall | 1015A | (GIS only) |  | E:4 SE:2 SW:4 W:2 | E,SE,SW |
| Human Ecology Building | 1011 | (GIS only) |  | E:3 N:1 NE:2 NW:1 S:3 SE:1 SW:4 W:3 | N,NE,NW,S,SE,SW,W |
| Stocking Hall | 1041 | (GIS only) |  | E:1 SW:1 | E |
| Schurman Hall | 1150C | (GIS only) |  | SE:1 SW:1 | SW |
| Veterinary Research Tower | 1140 | N: curved black-glass facade; unified Tower Road atrium entrance since 2019 | ~y49. | S:2 SW:1 | S |
| Schwartz Center for the Performing Arts | 2016 | (GIS only) |  | N:2 NE:1 S:2 SW:1 W:4 | NE |
| Prudence Risley Residential College | 3003 | (GIS only) |  | E:2 N:1 NE:1 SE:3 | N,SE |
| Balch Hall | 3009 | (GIS only) |  | E:4 N:2 NE:2 NW:2 S:4 SE:1 SW:1 W:1 | E,N,NE,NW,S,SW |
| Robert J. & Helen Appel Commons | 3204 | (GIS only) |  | E:1 N:1 NE:3 S:1 SE:2 SW:2 | N,NE,S,SW |
| Robert Purcell Community Center | 3212 | (GIS only) |  | E:6 N:2 NE:1 NW:2 S:1 SE:1 SW:3 W:2 | E,N,NE,NW,S,SW,W |
| Toni Morrison Hall | 3221 | E/NE doors (GIS primaries) | E/NE ~y28-29; S ~y25. | E:2 NE:5 S:1 SE:1 | E,NE,S,SE |
| Ganędagǫ: Hall | 3222 | (GIS only) |  | E:3 NW:3 SE:1 W:1 | E,NW,SE,W |
| Mews Hall | 3203 | (GIS only) |  | E:1 N:1 NE:4 NW:1 SE:1 SW:4 W:1 | E,N,NE,NW,SE,SW,W |
| Clara Dickson Hall | 3018 | (GIS only) |  | E:1 N:1 NE:2 S:3 SW:2 W:1 | N,NE,SW,W |
| Mary Donlon Hall | 3026 | (GIS only) |  | N:1 NE:2 S:1 SW:1 | N,NE,S |
| Helen Newman Hall | 2616 | (GIS only) |  | NE:2 S:2 SW:2 | NE |
| Noyes Community Recreation Center | 3036 | (GIS only) |  | NE:1 NW:2 W:1 | NE,NW |
| Carl Becker House | 3032 | (GIS only) |  | E:2 N:2 NE:2 NW:2 SW:2 | E,N,NE |
| Hans Bethe House | 3033 | (GIS only) |  | N:3 NW:6 SE:4 SW:2 | N,NW,SE,SW |
| William Keeton House | 3034 | (GIS only) |  | E:6 N:3 NE:11 NW:2 S:2 SE:3 SW:4 | E,N,NE,NW,S,SE |

## Disagreements with the GIS entrance data (`props.json` entrances)

- **2088** (high): Cornell Store doors 2088-1..6 have no fac in props.json (fac missing), so the Store has 0 entrances. FCS: entrances opposite Willard Straight (W, doors 2088-1/2/3 at x~-56.6) and Wee Stinky Glen (E, door 2088-4 at x~22, z~26.5). The GIS footprint is a tiny surface pavilion because the store is underground (GIS Underground #1).
- **1011** (high): 22 Human Ecology Building doors (ids 1011-*) are assigned to the Forest Home Drive Garage (1011P) in props.json, leaving HEB with only 4 doors. HEB sits on the garage, so the nearest-footprint snap picked the garage.
- **3034** (high): 17 William Keeton House doors (ids 3034-*) are assigned to Hans Bethe House (3033).
- **2043** (medium): Grumman Hall's only door (2043-1) is assigned to Rhodes (2051); Grumman has 0 entrances. Consistent with Grumman being reached through Upson/Rhodes, but the assignment is still wrong.
- **2020** (high): The Ho Plaza entrance (main lobby, floor 4, per FCS/Student Affairs) is only one GIS door, 2020-11 at (-108,28), and it is flagged service=true ("Double (main) (service)"). If the client hides service doors, WSH loses its principal entrance. The famous east-side North Lobby door is not separately present.
- **2010** (medium): Door 2010-11 (south side, Double main, ADA, auto opener, at (-105,-31)) has no fac; it is the accessible Uris Library door near McGraw Tower.
- **2076** (low): Door 2076-16 (ADA double, auto opener, at (168,-282)) has no fac.
- **2013/2013A** (low): Two door ids prefixed 2013 are assigned to Klarman and two prefixed 2013A to Goldwin Smith (doors at the north and south ends of the atrium). Harmless if the pair is treated as one building.
- **2047** (low): Door 2047A-1 (Kroch prefix) is assigned to Olin. Correct in practice: Kroch has no outside entrance; this is Olin's east entrance facing Stimson. Library blog said it was not wheelchair accessible at opening (2017); GIS says ada=true.
- **1018** (medium): FCS says the Biotech main entrance is off Alumni Fields (south loggia); GIS marks no primary door on that side.
- **2044** (low): FCS directions use door 2 on the north side from Campus Road; GIS has no Gates door bearing north of the centroid (W/E/SW only).
- **2024** (resolved): FCS's two west-facade entrances are GIS 2024-1/2024-2 (classed NW, flagged service); `data/entrance_fixes.json` makes them the main pair and demotes the Campus Road garage/service doors.
- **2021** (low): FCS: entrance tower at the SW corner of Myron Taylor; GIS SW door is non-primary (primaries are NW and W).
- **1163** (low): Vet Education Center has 0 public doors in GIS; the 2019 unified Tower Road atrium entrance is coded to 1170 (CVM Center) / VRT. Door 1170-4 has no fac.
- **(global)** (info): props.json "main" = GIS primary_ flag, which marks many doors per building (1,287 of 2,976). It is not the single "front door"; use sourced_main in this file for that.

Some door ids carry a building-code prefix that differs from the building the door is assigned to in `props.json`. Those mismatches are listed in `gis_door_fac_mismatches`. The Hasbrouck `3031-NN` and `3130-N` prefixes are left out, because that is Hasbrouck's numbering scheme and not an error.

## Sources

- `FCS`: Cornell Facilities building descriptions, findfacilities-prod.fcs.cornell.edu/facilitypage/<fac> (local copies: data/raw/facilities/<fac>.json)
- `GIS_BLD`: Cornell Facilities GIS "CU Buildings" footprints (data/raw/cu_buildings.geojson); shared-wall analysis for this file
- `GIS_UG`: Cornell Facilities GIS "Underground Building" layer (data/cache/gis/cu_underground.p0.json)
- `GIS_ENT`: Cornell Facilities GIS Entrance Inventory (data/cache/gis/cu_entrances.*; client/public/campus/props.json entrances)
- `WP_LIST`: https://en.wikipedia.org/wiki/List_of_Cornell_University_buildings
- `WP_CENTRAL`: https://en.wikipedia.org/wiki/Cornell_Central_Campus
- `WP_NORTH`: https://en.wikipedia.org/wiki/Cornell_North_Campus
- `WP_CKB`: https://en.wikipedia.org/wiki/Court%E2%80%93Kay%E2%80%93Bauer_Community
- `WP_ROBERTS`: https://en.wikipedia.org/wiki/Roberts_Hall_(Ithaca,_New_York)
- `WP_WSH`: https://en.wikipedia.org/wiki/Willard_Straight_Hall
- `WP_LYNAH`: https://en.wikipedia.org/wiki/Lynah_Rink
- `WP_NEWMAN`: https://en.wikipedia.org/wiki/Newman_Arena
- `WP_LAW`: https://en.wikipedia.org/wiki/Cornell_Law_School
- `WP_SAGE`: https://en.wikipedia.org/wiki/Sage_Hall
- `WP_MORRILL`: https://en.wikipedia.org/wiki/Morrill_Hall_(Cornell_University)
- `WP_JOHNSON`: https://en.wikipedia.org/wiki/Herbert_F._Johnson_Museum_of_Art
- `KLARMAN_NEWS`: https://news.cornell.edu/node/285417 (Klarman Hall a new light-filled space for the humanities); https://news.cornell.edu/node/281972
- `KLARMAN_SUST`: https://sustainable.cornell.edu/buildings-energy/green-buildings/klarman-hall
- `MILSTEIN_AAP`: https://www.aap.cornell.edu/about/our-locations/ithaca/milstein-hall
- `MILSTEIN_AR`: https://www.architecturalrecord.com/articles/7397-milstein-hall-cornell-university ; https://www.enr.com/articles/11700-new-structure-stitches-school-together
- `DUFF_SUN`: https://cornellsun.com/2000/09/05/duffield-hall-to-provide-new-image ; https://cornellsun.com/2002/08/27/progress-evident-on-duffield-hall
- `DUFF_RES`: https://www.duffield.cornell.edu/classroom-and-space-reservations/duffield-hall-space-and-reservation-system
- `DUFF_EXP`: https://news.cornell.edu/node/330441 ; https://fcs.cornell.edu/node/13598 (Duffield Hall Expansion into Phillips, NBBJ, 2025-2027)
- `ENG_TOUR`: https://www.duffield.cornell.edu/cornell-engineering-audio-walking-tours
- `PSB_NEWS`: https://news.cornell.edu/node/275741 ; https://facilities.research.cornell.edu/physical-sciences-complex-facilities-services/about-physical-sciences-building
- `PSB_REPORT`: https://issuu.com/mattc50/docs/workplace_strategy_report_compressed (student workplace-strategy report: Baker Portico, Baker Atrium, Clark Atrium, South Passageway, Rockefeller Terrace)
- `WEILL_EZRA`: https://ezramagazine.cornell.edu/Winter09/images/WeillSpread.pdf
- `BOWERS`: https://cis.cornell.edu/new-building-create-unified-complex-bowers-cis
- `GATES_FCS`: https://fcs.cornell.edu/node/3045 ; https://architecturalrecord.com/articles/7589-bill-melinda-gates-hall-cornell-university
- `LIB_FAQ`: https://olinuris.library.cornell.edu/frequently-asked-questions (Kroch is physically part of Olin; no outside entrance; walk "Tiger Alley")
- `LIB_EAST`: https://blogs.cornell.edu/libraryspaceprojects/olin-library-basement-and-first-floor-renewal/11-17-olin-east-entrance-opening
- `SUN_TUNNELS`: https://cornellsun.com/2003/04/02/tunnels-connect-campus-buildings ; https://cornellsun.com/2008/02/14/underneath-the-surface-c-u-s-tunnels-join-campus-buildings/ ; https://cornellsun.com/2013/09/05/ezras-oracle-sept-6-2013
- `TEAGLE_ATH`: https://cornellbigred.com/facilities/teagle-hall/75
- `BARTELS_ATH`: https://cornellbigred.com/facilities/bartels-hall/69 ; https://cornellbigred.com/facilities/friedman-strength-conditioning-center/68
- `STATLER`: https://business.cornell.edu/nolan/facilities/hotel/ ; https://news.cornell.edu/node/286536 (Beck Center)
- `MANN_NEWS`: https://news.cornell.edu/node/275649 ; https://mann.library.cornell.edu/welcome-back-students-3 (breezeway to Plant Science)
- `MVR_NEWS`: https://news.cornell.edu/node/271848 (Human Ecology spiral stair tower; commons linking MVR and HEB)
- `VET_FAQ`: https://vet.cornell.edu/about-us/construction-project/faqs ; https://www.archdaily.com/930324/cornell-university-college-of-veterinary-medicine-weiss-manfredi
- `VET_LIB`: https://guides.library.cornell.edu/vet-library-history/timeline ; https://vet.library.cornell.edu/how-to-find-us/
- `ILR`: https://www.ilr.cornell.edu/ilr-80-years-decade ; https://fcs.cornell.edu/node/14408 ; https://www.ilr.cornell.edu/faculty-staff-resources/facilities
- `LAW_SUST`: https://sustainable.cornell.edu/buildings-energy/green-buildings/law-school-learning-center-addition
- `KTB_NEWS`: https://www.news.cornell.edu/stories/2022/07/thurston-hall-addition-modernize-engineering-quad
- `NCRE`: https://www.buildwelliver.com/projects/integrated-acquisition-and-development-cornell-university-north-campus-residential-expansion ; https://foodservicedirector.com/colleges-universities/morrison-dining-adds-a-stunning-food-hall-to-cornell-s-campus-dining-mix
- `WSH_SCL`: https://scl.cornell.edu/sub/residential-life/housing/community-centers/willard-straight-hall-student-union ; https://cornellalumnimagazine.com/straight-ahead/2/
- `MATH`: https://math.cornell.edu/visitor-information
- `STOCKING`: https://news.cornell.edu/node/273317 ; https://news.cornell.edu/node/270373
- `BAILEY`: https://news.cornell.edu/node/276889 ; https://scl.cornell.edu/get-involved/event-planning/bailey-hall/history-bailey-hall
- `UPSON_AIA`: https://www.aiany.org/architecture/featured-projects/view/cornell-university-upson-hall-renovation/
- `SAGE_NEWS`: https://news.cornell.edu/node/278415 ; https://www.cornellsun.com/article/2016/02/dyson-atrium-in-sage-hall-gets-makeover
