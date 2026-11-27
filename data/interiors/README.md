# Real-world interior specs (data/interiors)

One JSON per building (`<fac>.json`, fac codes from `client/public/campus/places.json`). Each spec describes the real interior as found in published sources, for modelling bespoke interiors instead of the generic procedural template (rug + two plants + sign + door).

## Schema

`fac, name, sources[{url, what}], entry{description, type, floor, walls, ceiling, lighting, signature_features[]}, rooms[{name, kind, size_m[w,d,h], floor, walls, ceiling, furniture[], signature_features[], colors[], capacity?, notes}], palette[], era_style, confidence, photo_seen`

## Conventions

- Only features stated in a source are included. Where a source said nothing, the field reads `not documented`; designers may fill these with era-appropriate defaults, but they are not facts.
- `size_m` is an estimate unless the room `notes` say it comes from a source (e.g. Gould Reading Room 180x48x50 ft, Sage Chapel antechapel 20x32 ft, Gates atrium 54 ft, Klarman atrium 7,700 sq ft, Milstein crit room 5,000 sq ft, Neylan 2,850 sq ft).
- `capacity` is only given where a source states a seat/person count.
- `colors`/`palette` hexes are approximations of colours named in sources (e.g. Bailey's 'thistle blue' ceiling and 'muted silver' columns, A.D. White's ruby red carpet, Gates' orange fritted glass, Takoda's Run's vivid green carpet) or of named materials (ribbed wood, board-formed concrete, limestone). Empty when nothing was named.
- `photo_seen` is `false` everywhere: research was done through text, captions and photo-page descriptions (Firecrawl query extraction + web search summaries); no image was actually viewed. Direct Wikipedia/Wikimedia and news.cornell.edu fetches were blocked in this environment.
- `data/raw/facilities/<fac>.json` (Cornell Find Facilities descriptions) is cited where its description text contained interior facts (e.g. Riley-Robb's marble entrance hall, Johnson Museum's board-formed concrete, Day Hall's metal entry ceiling).
- McGraw Hall (2003) is under gut renovation (2025-): spec describes the construction-state interior plus the planned finished state.
- McGraw Tower (2010T) is skipped: it already has a bespoke interior.

## Index (64 buildings: 14 high, 31 medium, 19 low)

| fac | name | confidence | #rooms | key sources |
|---|---|---|---|---|
| 1014 | Weill Hall | high | 2 | [news.cornell.edu](https://news.cornell.edu/node/274379), [facilities.research.cornell.edu](https://facilities.research.cornell.edu/weill-hall-facilities-services/about-weill-hall) |
| 1024 | Bailey Hall | high | 1 | [news.cornell.edu](https://news.cornell.edu/node/276253), [news.cornell.edu](https://news.cornell.edu/node/276889) |
| 1150C | Schurman Hall (CVM atrium: Takoda's Run) | high | 2 | [www.architectmagazine.com](https://www.architectmagazine.com/?p=215035), [news.cornell.edu](https://news.cornell.edu/node/301166) |
| 2004 | Sibley Hall | high | 3 | [www.architecturalrecord.com](https://www.architecturalrecord.com/articles/18448-workac-suspends-a-lecture-hall-from-a-landmarked-dome-at-cornell), [aap.cornell.edu](https://aap.cornell.edu/eisenberg-family-dome/) |
| 2005 | Sage Chapel | high | 2 | [en.wikipedia.org](https://en.wikipedia.org/wiki/Sage_Chapel), [alumni.cornell.edu](https://alumni.cornell.edu/cornellians/sage-chapel-windows/) |
| 2010 | Uris Library | high | 4 | [en.wikipedia.org](https://en.wikipedia.org/wiki/Uris_Library), [exhibits.library.cornell.edu](https://exhibits.library.cornell.edu/a-d-white-library-tour/feature/architecture) |
| 2013A | Klarman Hall | high | 3 | [ithacavoice.org](https://ithacavoice.org/2016/01/get-an-inside-look-at-cornells-newly-finished-klarman-hall/), [news.cornell.edu](https://news.cornell.edu/stories/2015/06/building-humanities-inside-look-klarman-hall) |
| 2017 | Rand Hall | high | 2 | [www.architecturalrecord.com](https://www.architecturalrecord.com/articles/14331-mui-ho-fine-arts-library-at-cornell-university-by-stv-and-wolfgang-tschapeller), [metropolismag.com](https://metropolismag.com/projects/cornell-fine-arts-library/) |
| 2018 | Fuertes Observatory | high | 2 | [www.cornellastrosociety.org](https://www.cornellastrosociety.org/about/telescope/), [en.wikipedia.org](https://en.wikipedia.org/wiki/Fuertes_Observatory) |
| 2020 | Willard Straight Hall | high | 8 | [scl.cornell.edu](https://scl.cornell.edu/residential-life/housing/community-centers/willard-straight-hall-student-union), [scl.cornell.edu](https://scl.cornell.edu/WSH100) |
| 2021 | Myron Taylor Hall | high | 2 | [law.library.cornell.edu](https://law.library.cornell.edu/the-gould-reading-room), [kssarchitects.com](https://kssarchitects.com/node/274) |
| 2044 | Bill & Melinda Gates Hall | high | 2 | [architecturalrecord.com](https://architecturalrecord.com/articles/7589-bill-melinda-gates-hall-cornell-university), [www.iconeye.com](https://www.iconeye.com/?p=11617) |
| 3002 | Sage Hall | high | 3 | [news.cornell.edu](https://news.cornell.edu/stories/1998/08/sage-hall-model-adaptive-reuse-architecturally-distinctive-buildings), [www.cornellsun.com](https://www.cornellsun.com/article/2016/02/dyson-atrium-in-sage-hall-gets-makeover) |
| 3802 | Milstein Hall | high | 3 | [www.architecturalrecord.com](https://www.architecturalrecord.com/articles/7397-milstein-hall-cornell-university), [www.dezeen.com](https://www.dezeen.com/?p=170603) |
| 1001 | Barton Hall | medium | 2 | [en.wikipedia.org](https://en.wikipedia.org/wiki/Barton_Hall), [cornellbigred.com](https://cornellbigred.com/facilities/barton-hall/2) |
| 1015A | Martha Van Rensselaer Hall | medium | 2 | [news.cornell.edu](https://news.cornell.edu/node/271848), [www.human.cornell.edu](https://www.human.cornell.edu/node/14154) |
| 1026 | Warren Hall | medium | 2 | [dyson.cornell.edu](https://dyson.cornell.edu/about/campus-tour), [news.cornell.edu](https://news.cornell.edu/node/270531) |
| 1027 | Albert R. Mann Library | medium | 4 | [news.cornell.edu](https://news.cornell.edu/stories/2007/08/mann-library-reopens-modern-amenities-amid-vintage-details), [mann.library.cornell.edu](https://mann.library.cornell.edu/about/floor-plans) |
| 1062 | Riley-Robb Hall | medium | 0 |  |
| 1063A | Stocking Hall (Cornell Dairy & Dairy Bar) | medium | 2 | [www.dairyfoods.com](https://www.dairyfoods.com/articles/90305-inside-cornells-new-creamery), [mitchellgiurgola.com](https://mitchellgiurgola.com/portfolio/projects/stocking-hall-cornell-university) |
| 1080S | Kennedy Hall | medium | 2 | [www.gwathmey-siegel.com](https://www.gwathmey-siegel.com/pdf/198401.pdf), [foodservicedirector.com](https://foodservicedirector.com/food-beverage-trends/the-world-on-a-plate) |
| 1163 | Veterinary Education Center | medium | 3 | [www.vet.cornell.edu](https://www.vet.cornell.edu/education/doctor-veterinary-medicine/why-cornell/learning-facilities), [www.architectmagazine.com](https://www.architectmagazine.com/?p=215035) |
| 2000 | Duffield Hall | medium | 2 | [cornellsun.com](https://cornellsun.com/2004/08/26/duffield-hall-beck-center-expansion-open-doors/), [cornellsun.com](https://cornellsun.com/2021/03/14/a-letter-to-duffield-atrium/) |
| 2003 | McGraw Hall | medium | 1 | [news.cornell.edu](https://news.cornell.edu/stories/2026/05/mcgraw-construction-melds-modern-historical), [cornellsun.com](https://cornellsun.com/2022/11/03/mcgraw-hall-slated-for-interior-renovation/) |
| 2006 | Andrew Dickson White House | medium | 2 | [societyhumanities.as.cornell.edu](https://societyhumanities.as.cornell.edu/ad-white-house-history), [dcp-production-container.library.cornell.edu](https://dcp-production-container.library.cornell.edu/catalog/ss:31877054) |
| 2008 | Lincoln Hall | medium | 3 | [music.cornell.edu](https://music.cornell.edu/lincoln-hall), [news.cornell.edu](https://news.cornell.edu/node/279557) |
| 2009 | Barnes Hall | medium | 1 | [en.wikipedia.org](https://en.wikipedia.org/wiki/Barnes_Hall), [music.cornell.edu](https://music.cornell.edu/performance-spaces) |
| 2013 | Goldwin Smith Hall | medium | 3 | [arthistory.cornell.edu](https://arthistory.cornell.edu/news/miniature-casts-temple-zeus-take-their-place-namesake-cafe), [www.cornellsun.com](https://www.cornellsun.com/article/2009/01/under-eyes-gods) |
| 2016 | Schwartz Center for the Performing Arts | medium | 1 | [pma.cornell.edu](https://pma.cornell.edu/schwartz-center-video-tour-transcript), [pma.cornell.edu](https://pma.cornell.edu/theatres-studios) |
| 2033 | Statler Hall | medium | 3 | [business.cornell.edu](https://business.cornell.edu/nolan/facilities/auditorium/), [sha.cornell.edu](https://sha.cornell.edu/admissions-programs/undergraduate/student-experience/spaces-places) |
| 2033A | The Statler Hotel | medium | 3 | [business.cornell.edu](https://business.cornell.edu/nolan/?p=969), [business.cornell.edu](https://business.cornell.edu/news/2020/02/05/arthur-keith-new-statler-gm/) |
| 2038 | Anabel Taylor Hall | medium | 3 | [scl.cornell.edu](https://scl.cornell.edu/belonging-support-services/centers-student-equity-empowerment-and-belonging/office-spirituality-and-meaning-making/support-resources/reserving-space), [localwiki.org](https://localwiki.org/ithaca/Anabel_Taylor_Chapel) |
| 2040 | Big Red Barn | medium | 1 | [gradschool.cornell.edu](https://gradschool.cornell.edu/student-experience/big-red-barn/history-of-the-big-red-barn/), [cornellsun.com](https://cornellsun.com/2008/04/01/big-red-barn-reopens) |
| 2047 | Olin Library | medium | 4 | [www.goodyclancy.com](https://www.goodyclancy.com/project/olin-library-renewal/), [www.library.cornell.edu](https://www.library.cornell.edu/about/news/new-era-new-olin-library-unveils-sweeping-interior-renovations/) |
| 2047A | Carl A. Kroch Library | medium | 3 | [rare.library.cornell.edu](https://rare.library.cornell.edu/the-carl-a-kroch-library/), [cornell.substack.com](https://cornell.substack.com/p/a-glimpse-down-into-kroch-library) |
| 2049 | Snee Hall | medium | 1 | [www.engineering.cornell.edu](https://www.engineering.cornell.edu/eas/heasley-museum/), [news.cornell.edu](https://news.cornell.edu/node/272604) |
| 2076 | Physical Sciences Building | medium | 1 | [issuu.com](https://issuu.com/mattc50/docs/workplace_strategy_report_compressed), [facilities.research.cornell.edu](https://facilities.research.cornell.edu/physical-sciences-complex-facilities-services/about-physical-sciences-building) |
| 2086 | Herbert F. Johnson Museum of Art | medium | 4 | [alumni.cornell.edu](https://alumni.cornell.edu/cornellians/johnson-museum-50th/), [en.wikipedia.com](https://en.wikipedia.com/wiki/Johnson_Art_Museum) |
| 2611 | Teagle Hall | medium | 2 | [scl.cornell.edu](https://scl.cornell.edu/recreation/facility/teagle-pool-amenities-info), [cornellbigred.com](https://cornellbigred.com/facilities/teagle-hall/75) |
| 2613 | Lynah Rink | medium | 1 | [alumni.cornell.edu](https://alumni.cornell.edu/cornellians/lynah-rink-facts), [en.wikipedia.org](https://en.wikipedia.org/wiki/Lynah_Rink) |
| 2616 | Helen Newman Hall | medium | 4 | [scl.cornell.edu](https://scl.cornell.edu/recreation/facility/helen-newman-hall), [theuniversityfaculty.cornell.edu](https://theuniversityfaculty.cornell.edu/files/2022/03/Revised_Natatorium_Resolution_Mar22.pdf) |
| 3003 | Prudence Risley Residential College | medium | 2 | [en.wikipedia.org](https://en.wikipedia.org/wiki/Risley_Residential_College), [alumni.cornell.edu](https://alumni.cornell.edu/cornellians/fascinating-facts-risley) |
| 3009 | Balch Hall | medium | 2 | [www.cs.cornell.edu](https://www.cs.cornell.edu/~edward/architecture.html), [scl.cornell.edu](https://scl.cornell.edu/news-events/news/peek-inside-balch-hall-renovations-near-completion) |
| 3032 | Carl Becker House | medium | 3 | [conferenceservices.cornell.edu](https://conferenceservices.cornell.edu/node/701), [wchs.undergrad.cornell.edu](https://wchs.undergrad.cornell.edu/houses/carl-becker-house/living-becker/amenities) |
| 3221 | Toni Morrison Hall | medium | 1 | [foodservicedirector.com](https://foodservicedirector.com/design/cornell-universitys-newest-dining-hall-embraces-present-future), [fesmag.com](https://fesmag.com/awards/facility-design-project-of-the-year/21122-fe-s-facility-design-project-of-the-year-honorable-mention-morrison-dining-cornell-university) |
| 1009 | Ives Hall | low | 1 | [www.ilr.cornell.edu](https://www.ilr.cornell.edu/faculty-staff-resources/facilities), [cornellsun.com](https://cornellsun.com/2001/03/08/ilr-continues-catherwood-library-construction-project) |
| 1041 | Stocking Hall | low | 2 | [news.cornell.edu](https://news.cornell.edu/node/284929), [cals.cornell.edu](https://cals.cornell.edu/food-science/about/facilities) |
| 1064 | Morrison Hall | low | 1 | [cals.cornell.edu](https://cals.cornell.edu/animal-science/about/facilities) |
| 2001 | Morrill Hall | low | 0 | [www.facebook.com](https://www.facebook.com/cornelluniversitylibrary/posts/154-years-ago-today-cornell-opened-its-classroomsthe-earliest-building-on-the-ar/10158974537124212/), [en.wikipedia.org](https://en.wikipedia.org/wiki/Morrill_Hall_(Cornell_University)) |
| 2002 | White Hall | low | 2 | [news.cornell.edu](https://news.cornell.edu/stories/2003/09/white-halls-12-million-restoration-dedication-ceremony-sept-12) |
| 2014 | Rockefeller Hall | low | 1 | [schooldesigns.com](https://schooldesigns.com/Projects/cornell-university-rockefeller-hall) |
| 2019 | Baker Laboratory | low | 1 | [dcp-production-container.library.cornell.edu](https://dcp-production-container.library.cornell.edu/catalog/ss:31877620), [news.cornell.edu](https://news.cornell.edu/node/327468) |
| 2026 | Day Hall | low | 1 | [news.cornell.edu](https://news.cornell.edu/node/277471) |
| 2039H | Phillips Hall | low | 1 | [schooldesigns.com](https://schooldesigns.com/Projects/cornell-university-phillips-hall), [digital.library.cornell.edu](https://digital.library.cornell.edu/catalog/ss:551061) |
| 2042 | Carpenter Hall | low | 1 | [engineering.library.cornell.edu](https://engineering.library.cornell.edu/overview-and-history/), [schooldesigns.com](https://schooldesigns.com/Projects/cornell-university-college-of-engineering-carpenter-library) |
| 2045 | Upson Hall | low | 1 | [www.bdcnetwork.com](https://www.bdcnetwork.com/reconstructed-building-sets-standard-future-rehabs-cornell), [ltlarchitects.com](https://ltlarchitects.com/cornell-engineering-facade-masterplan) |
| 2051 | Frank H. T. Rhodes Hall | low | 2 | [www.graphics.cornell.edu](https://www.graphics.cornell.edu/resources/images-animation/computer-graphics-images/rhodes-hall-stair-tower-gallery), [www.aiany.org](https://www.aiany.org/architecture/featured-projects/view/cornell-university-rhodes-hall/) |
| 2081 | Malott Hall | low | 2 | [mathematics.library.cornell.edu](https://mathematics.library.cornell.edu/facilities), [mathematics.library.cornell.edu](https://mathematics.library.cornell.edu/history/) |
| 2082 | Clark Hall | low | 1 | [news.cornell.edu](https://news.cornell.edu/node/282403), [socialsciences.cornell.edu](https://socialsciences.cornell.edu/sites/default/files/2023-08/CCSS%20%40%20Clark%20Hall%20Directions%20from%20Feeney%20Way.pdf) |
| 2087 | Uris Hall | low | 1 | [ithacating.com](https://ithacating.com/2014/09/16/a-building-cornell-regrets/) |
| 2602B | Schoellkopf Memorial Hall | low | 1 | [www.athleticbusiness.com](https://www.athleticbusiness.com/project-galleries/architectural-showcase/lqDWJuZW2p/schoellkopf-memorial-hall-renovation-and-addition-cornell-university-ithaca-ny), [cornellsun.com](https://cornellsun.com/2004/12/01/cornell-capital-campaign-takes-shape-at-schoellkopf) |
| 3026 | Mary Donlon Hall | low | 1 | [schooldesigns.com](https://schooldesigns.com/Projects/cornell-university-mary-donlon-hall) |
| 3204 | Robert J. & Helen Appel Commons | low | 1 | [scl.cornell.edu](https://scl.cornell.edu/residential-life/dining/eateries-menus/all-you-care-eat-dining-rooms/north-star-dining-room), [cornellsun.com](https://cornellsun.com/2023/02/05/north-star-dining-introduces-extended-evening-hours/) |
| 3212 | Robert Purcell Community Center | low | 3 | [scl.cornell.edu](https://scl.cornell.edu/residential-life/housing/community-centers/robert-purcell-community-center), [news.cornell.edu](https://news.cornell.edu/node/279000) |

## Not yet covered (no spec file)

Okenshields is inside Willard Straight Hall (2020.json); the Dairy Bar is 1063A.json; Morrison Dining is inside Toni Morrison Hall (3221.json); Takoda's Run atrium is 1150C.json. Not researched yet: Cornell Store (2088), Bartels/Newman Arena (2631), Schoellkopf Crescent (2603B), Tang Welcome Center (3126), Noyes Center (3036), Clara Dickson (3018), Hollister (2046), Kimball/Thurston/Tang (2037K/2037T), Corson-Mudd (1019A), Plant Science (1022), Comstock (1081), Human Ecology Building (1011), Cornell Health (2704), West Campus houses other than Becker, North Campus new halls other than Toni Morrison.
