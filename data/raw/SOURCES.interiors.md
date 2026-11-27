# Interiors — sources and fidelity notes

No textures or photographs are shipped: every interior surface is drawn procedurally at load (client/src/interiors/kit/tex.ts).
The Wikimedia photo tool was not usable in this environment (timeouts), so no interior reference photos were downloaded.

| Room | Sources used | Fact-card claims |
|---|---|---|
| McGraw Tower (2010T): stair, playing cabin, belfry | data/raw/facilities/2010T.json, 2010.json (chimes history, bells moved from McGraw Hall); general knowledge of the tower (161 steps, 173 ft, 21 bells, lever-and-pedal playing stand, stationary bells struck by clappers) | 161 steps; 173 ft; library/tower opened 1891; nine bells given by Jennie McGraw, rung Oct 1868; 21 bells; student chimesmasters; daily concerts |
| A.D. White Library (2010) | data/raw/facilities/2010.json (White's 30,000 volumes, W. H. Miller, first library building); general knowledge of the room (three tiers of iron stacks, balconies, reading tables) | White's gift of ~30,000 volumes; W. H. Miller; opened 1891 |
| Willard Straight Hall (2020): lobby + Memorial Room | data/raw/facilities/2020.json (Delano & Aldrich, Collegiate Gothic, stone + limestone, slate) | opened 1925; gift of Dorothy Whitney Straight in memory of Willard Straight '01; April 1969 occupation |
| Barton Hall (1001) | data/raw/facilities/1001.json (built 1915, military training, Collegiate Gothic) | built 1915 for military training; 200 m indoor track |
| Lynah Rink (2613) | data/raw/facilities/2613.json (Quonset-shaped) | opened 1957; named for James Lynah '05 |
| Helen Newman Hall (2616) | data/raw/facilities/2616.json (built 1963) | undergraduates must pass a swim test (no distance stated — not verifiable offline); built 1963 |
| Toni Morrison Hall (3221) | data/raw/facilities/3221.json (built 2021) | Toni Morrison, M.A. 1955, Nobel Prize 1993 |
| Goldwin Smith Hall (2013): entrance hall, Temple of Zeus, Kaufmann Auditorium | data/raw/facilities/2013.json (Carrère & Hastings, Osborne's 1893 Dairy Building, rough-cut ashlar, four-column portico, "spatial sequence to the rear-rounded auditorium"); places.json use (English, Philosophy, Classics; Temple of Zeus café) | facility-record architecture text; café named for the plaster casts around it |
| Olin Library (2047): first floor + stacks | facilities/2047.json (Warner, Burns, Toan & Lunde; site of Boardman Hall; Boardman limestone and sculpture in the first floor; stacks in the setback block); places.json (Libe Café) | same |
| Sage Chapel (2005) | facilities/2005.json (Babcock; English parish-church model; hammer-beam roof; Memorial Chapel 1882 from Jennie McGraw Fiske's estate; apse + transepts 1898; decoration 1903) | same. Pews, organ case, altar and tomb chests are generic fittings, not surveyed; tomb chests carry no names |
| Duffield Hall (2000) | places.json (CNF, atrium study space, Mattin's Café, built 2004) | same |
| Klarman Hall (2013A) | places.json (humanities offices; Groos Family Atrium; Rhodes-Rawlings Auditorium; 2016). The stone west wall of the atrium is drawn as an older ashlar facade (visual only, no claim in text) | same |
| Statler Hall (2033) | facilities/2033.json (1948–49 limestone + brick, aluminium windows, Alice Statler Auditorium 1956, hotel rebuilt 1987); places.json (Mac's café) | same; lobby furniture is generic hotel-lobby dressing |
| Johnson Museum (2086): galleries + fifth-floor view gallery | facilities/2086.json (I. M. Pei; board-formed concrete; windows framing views) | same. The "view" is an original procedural painting of a lake between hills, not a photograph |
| Mann Library (1027) | facilities/1027.json (Cornelius White, 1953; Art Deco interior; tall centre windows lighting the reading rooms) | same |
| Barnes Hall (2009): ground floor + auditorium | facilities/2009.json (W. H. Miller 1887 Romanesque; hammer-beamed upper room; stained glass; first student union; Christian Association) | same |
| Balch Hall (3009) | places.json (1929; historically all-women; four units around courtyards) | same |
| Risley (3003): dining hall + lounge | places.json (1913; creative and performing arts; theatre, studios, dining hall) | same |
| Generic interiors (all other buildings) | Generated from the building's own record: footprint (rec.ring) → plan size, bays and template; styles.json archetype/floors/floorHeight/windows/wall/trim → era materials, ceiling heights, window rhythm and colours; places.json `use` → room programme and directory lines; built year → dedication plaque ("Erected <year>") | Fact card repeats places.json (built, architect, use, blurb) only |

Number policy: no unsourced figures (seat counts, distances, dates) appear in plaques or fact cards; the swim-test distance was removed from Helen Newman.
Artworks on walls are original procedural pictures (landscape / colour field / abstract / portrait silhouettes), never reproductions.

Layout dimensions of all rooms are plausible reconstructions, not surveyed. Station names, menus, room numbers, directory entries and scoreboard text are original placeholder text. No logos, seals or wordmarks.
