# Building fact-check: places.json

Date: 2026-11-27. Scope: the 71 most prominent buildings in `client/public/campus/places.json` (Arts, Ag and Engineering Quads, Ho Plaza/Central, libraries, North and West Campus halls, athletics), plus 6 North Campus 1970s halls that had the same unverified architect.

## Method
- I checked built year, architect and every sentence of each `blurb` against Cornell Facilities building records (findfacilities-prod.fcs.cornell.edu, cached in `data/raw/facilities/`), Wikipedia (building articles plus *Cornell Central / North / West Campus*), Cornell department, library and athletics pages, the Cornell Chronicle and the Cornell Daily Sun. I fetched them with Firecrawl.
- Verified claims were kept, and their sources were added to `sources`. Wrong claims were rewritten to match the source. Claims with no source were deleted. Notes like "general knowledge", "campus lore" and "researcher memory" were removed from `sources` for the entries I checked.
- No new claims about living people. Sentences naming living donors (Duffield, Weill, Klarman, Tang) were removed.
- `built` years were left alone unless a source contradicted them. Cornell records often give the year construction started, and places.json gives the year the building opened, so a gap of 1 to 3 years is expected and was not changed.

## Summary
- 71 buildings checked: 23 verified unchanged or with only light rewording, and 48 corrected or trimmed.
- 6 more entries (High Rise 5, Low Rises 6–10) had "Gyo Obata (HOK)" as architect, which no source supports. Set to `null`.
- Field changes:
  - `built`: Bailey 1913→1912. Tang Hall 1951→null, because 1951 is the year the demolished Thurston Hall was built.
  - `architect`: Mary Donlon null→Beardsley & Beardsley; Von Storch & Barkavage. Jameson, RPCC, HR5 and LR6–10 Obata→null.
  - `use`: RPCC (its dining hall closed in 2022). Lyon Hall (the Quill and Dagger rooms are in the War Memorial, not Lyon).
- Dozens of unsupported or wrong sentences were removed or corrected; the table shows which entries changed.

### Notable errors fixed
- **Barton Hall**: "two-acre unobstructed floor… among the largest column-free rooms in the world". Removed. Replaced with the sourced fact: a 362×228 ft drill shed for 1,000 men, Architectural Record via Wikipedia. Also fixed: built 1914–15 rather than "during WWI", renamed in 1940 for Col. Frank A. Barton '91, and used as an airplane hangar in WWI.
- **Founders Hall** said it was "the second Gothic hall". It was the first, completed 1913. **Baker Tower** said it was "the oldest Gothic". Removed.
- **Lyon Hall** said the Quill and Dagger rooms were in Lyon. They are in the War Memorial's upper floors. Lyon has the Scabbard and Blade shrine.
- **Bartels Hall** said it opened as "Alberding Field House". Its former name was "the Field House". Namesake detail removed.
- **Rhodes Hall** "bends along Cascadilla Gorge". It curves along Hoy Road. The Theory Center claim was unsourced and removed.
- **Caldwell** "matches Fernow". The record lists Rice, old Comstock and the two Roberts halls. The "built for soil science" claim was removed.
- **Mary Donlon** "three curving wings, first NY woman federal judge". Corrected to its triangular plan and the first women's dorm without a dining hall. Architect added.
- **Rockefeller Hall**: the story that Rockefeller was unimpressed with the building was removed. Replaced with Feynman's office there, from Gleick's *Genius*.
- **Johnson Museum**: "Ezra Cornell chose the site" lore removed.
- **Uris Hall**: "Old Rusty" nickname and the Lever House line removed.
- **Bailey Hall**: Rachmaninoff and Psych 101 removed. Also "round hall": it is amphitheatre-shaped.
- **Klarman Hall**: "first humanities building in a century" removed.
- **Myron Taylor**: "most photographed" removed.
- **A.D. White House**: "narrowly escaped demolition" removed.
- **Big Red Barn**: TGIF line removed. Sourced: carriage house from the 1870s, stalls removed in 1956, graduate centre since 1993.
- **Toni Morrison Hall**: the "busiest eatery" claim was replaced with the sourced 2023 national dining gold medal.
- **Tang Hall**: it is a new building on Thurston Hall's site, announced in 2024. It is not a renovation.

### Not resolved (left as is, flagged)
- North Campus 1970s halls: places.json and the Cornell records say 1975. Wikipedia says 1970 for the opening, 1972 for Jameson/HR5 and 1971 for RPCC. Left at 1975.
- Uris Hall: 1973 in the Cornell record, 1972 in Wikipedia. Left.
- Olive Tjaden Hall: 1880 in the record, 1882 in Wikipedia, 1883 in places.json. Left.
- Entries outside the top 60 that still cite "researcher memory" or "general knowledge": 2015, 2029, 2032, 2075, 2076, 2084, 4717. Not checked.
- `client/src/interiors/rooms/landmarks.ts` has its own fact strings for Sage Chapel, Statler and Barnes. These match the Cornell records but were not edited, as instructed.

## Regenerated outputs
- `scripts/build_trivia.py` read places.json and was re-run. 210 questions, all answer indexes valid. The only change is the Lyon Hall "use" question.
- `scripts/build_collectibles.py` read places.json and was re-run. 100 ids and 40 plaques, the same counts as before. Plaque text now carries the corrected blurbs. The script also rewrites `supabase/seed/collectibles.sql`, which came out unchanged.

## Buildings checked
| Code | Building | Result | Field changes | Sources added |
|---|---|---|---|---|
| 1001 | Barton Hall | corrected | blurb rewritten | wiki:Barton_Hall |
| 1024 | Bailey Hall | corrected | built 1913→1912; blurb rewritten | wiki:Bailey_Hall_(Ithaca,_New_York)<br>wiki:Cornell_Central_Campus |
| 1025 | Caldwell Hall | corrected | blurb rewritten | CU-Facilities 1025<br>wiki:Cornell_Central_Campus<br>deanoffaculty.cornell.edu/dean-of-faculty-office/past-leadership/ |
| 1027 | Albert R. Mann Library | corrected | blurb rewritten | CU-Facilities 1027<br>wiki:Cornell_Central_Campus |
| 1080S | Kennedy Hall | corrected | blurb rewritten | wiki:Cornell_Central_Campus<br>wiki:Roberts_Hall_(Ithaca,_New_York) |
| 1080N | Roberts Hall | corrected | blurb rewritten | wiki:Cornell_Central_Campus<br>wiki:Roberts_Hall_(Ithaca,_New_York)<br>cals.cornell.edu/cals-alumni/history-of-hat |
| 1015A | Martha Van Rensselaer Hall | verified | blurb rewritten | wiki:Martha_Van_Rensselaer<br>human.cornell.edu/100<br>wiki:Cornell_Central_Campus |
| 1028B | Bradfield Hall | corrected | blurb rewritten | CU-Facilities 1028B<br>sah-archipedia.org/buildings/NY-01-109-0300 |
| 2000 | Duffield Hall | corrected | blurb rewritten | wiki:Cornell_Central_Campus<br>www.cdc-usa.com/projects/cornell-university-duffield-hall<br>www.cnf.cornell.edu/sites/default/files/nanometer-issues/cnfNMv14n3.pd |
| 2001 | Morrill Hall | corrected | blurb rewritten | wiki:Morrill_Hall_(Cornell_University)<br>CU-Facilities 2001 |
| 2002 | White Hall | verified | none | CU-Facilities 2002<br>wiki:Cornell_Central_Campus |
| 2003 | McGraw Hall | corrected | blurb rewritten | CU-Facilities 2003<br>CU-Facilities 2010<br>wiki:McGraw_Tower |
| 2004 | Sibley Hall | corrected | blurb rewritten | CU-Facilities 2004<br>wiki:Hiram_Sibley<br>wiki:Cornell_Central_Campus |
| 2005 | Sage Chapel | corrected | blurb rewritten | wiki:Sage_Chapel<br>CU-Facilities 2005 |
| 2006 | Andrew Dickson White House | corrected | blurb rewritten | CU-Facilities 2006<br>wiki:Cornell_Central_Campus |
| 2007 | Olive Tjaden Hall | corrected | blurb rewritten | CU-Facilities 2007<br>commons.wikimedia.org/wiki/Category:Olive_Tjaden_Hall_(Cornell_Univers<br>wiki:Olive_Frances_Tjaden |
| 2008 | Lincoln Hall | corrected | blurb rewritten | CU-Facilities 2008<br>cornellsun.com/2000/08/29/lincoln-hall-reopens/<br>music.cornell.edu/lincoln-hall |
| 2009 | Barnes Hall | corrected | blurb rewritten | CU-Facilities 2009 |
| 2010 | Uris Library | corrected | blurb rewritten | wiki:Uris_Library<br>CU-Facilities 2010<br>wiki:Cornell_Central_Campus |
| 2010T | McGraw Tower | verified | blurb rewritten | wiki:Cornell_Chimes<br>wiki:McGraw_Tower |
| 2011 | Stimson Hall | verified | blurb rewritten | CU-Facilities 2011 |
| 2013 | Goldwin Smith Hall | corrected | blurb rewritten | CU-Facilities 2013<br>wiki:Cornell_Central_Campus<br>societyhumanities.as.cornell.edu/news/above-all-nations-fraught-legacy |
| 2013A | Klarman Hall | corrected | blurb rewritten | wiki:Cornell_Central_Campus<br>classics.cornell.edu/news/klarman-hall-feted-place-community-intersect<br>ithacavoice.org/2015/09/home-stretch-for-construction-on-61-million-co |
| 2014 | Rockefeller Hall | corrected | blurb rewritten | CU-Facilities 2014<br>wiki:Cornell_Central_Campus<br>faculty.washington.edu/seattle/physics541/2012-feynman-diagrams/gleick |
| 2016 | Schwartz Center for the Performing Arts | corrected | blurb rewritten | CU-Facilities 2016<br>wiki:Cornell_Central_Campus<br>pma.cornell.edu/history |
| 2017 | Rand Hall | corrected | blurb rewritten | CU-Facilities 2017<br>wiki:Cornell_Central_Campus<br>www.architecturalrecord.com/articles/14331-mui-ho-fine-arts-library-at<br>www.library.cornell.edu/about/news/new-mui-ho-fine-arts-library-inspir |
| 2018 | Fuertes Observatory | verified | blurb rewritten | wiki:Fuertes_Observatory<br>www.cornellastrosociety.org/about/fuertes/ |
| 2019 | Baker Laboratory | corrected | blurb rewritten | CU-Facilities 2019<br>chemistry.cornell.edu/department-history<br>digital.library.cornell.edu/catalog/ss:31877620 |
| 2020 | Willard Straight Hall | verified | blurb rewritten | wiki:Willard_Straight_Hall<br>CU-Facilities 2020 |
| 2021 | Myron Taylor Hall | corrected | blurb rewritten | CU-Facilities 2021<br>www.lawschool.cornell.edu/about-cornell-law-school/history/<br>wiki:Myron_Charles_Taylor |
| 2024 | Olin Hall | verified | blurb rewritten | CU-Facilities 2024<br>www.aosarchitects.com/case-study/olin-hall<br>wiki:Cornell_Central_Campus |
| 2026 | Day Hall | verified | none | CU-Facilities 2026<br>wiki:Edmund_Ezra_Day |
| 2033 | Statler Hall | verified | blurb rewritten | CU-Facilities 2033<br>business.cornell.edu/nolan/history/ |
| 2033A | The Statler Hotel | verified | none | CU-Facilities 2033A |
| 2038 | Anabel Taylor Hall | verified | none | CU-Facilities 2038<br>wiki:Cornell_Central_Campus |
| 2040 | Big Red Barn | corrected | blurb rewritten | CU-Facilities 2040<br>gradschool.cornell.edu/student-experience/big-red-barn/ |
| 2044 | Bill & Melinda Gates Hall | verified | none | wiki:Cornell_Central_Campus<br>www.morphosis.com/architecture/212/<br>www.ykkap.com/commercial/project/gates_hall/ |
| 2047 | Olin Library | corrected | blurb rewritten | CU-Facilities 2047<br>wiki:Cornell_Central_Campus |
| 2047A | Carl A. Kroch Library | verified | blurb rewritten | asia.library.cornell.edu/history-of-kroch-library/<br>wiki:Cornell_Central_Campus |
| 2051 | Frank H. T. Rhodes Hall | corrected | blurb rewritten | CU-Facilities 2051<br>wiki:Cornell_Central_Campus |
| 2081 | Malott Hall | verified | blurb rewritten | wiki:Cornell_Central_Campus<br>mathematics.library.cornell.edu/history/<br>ithacating.com/2008/12/15/one-stormy-day-on-campus/ |
| 2082 | Clark Hall | corrected | blurb rewritten | CU-Facilities 2082<br>CU-Facilities 2019 |
| 2086 | Herbert F. Johnson Museum of Art | corrected | blurb rewritten | wiki:Herbert_F._Johnson_Museum_of_Art<br>museum.cornell.edu/<br>wiki:Cornell_Central_Campus |
| 2087 | Uris Hall | corrected | blurb rewritten | CU-Facilities 2087<br>wiki:Cornell_Central_Campus<br>wiki:Harold_Uris |
| 2611 | Teagle Hall | verified | blurb rewritten | CU-Facilities 2611<br>scl.cornell.edu/recreation/facility/teagle-hall<br>www.teaglefoundation.org/About/History |
| 2613 | Lynah Rink | verified | blurb rewritten | cornellbigred.com/facilities/lynah-rink/9<br>CU-Facilities 2613 |
| 2631 | Bartels Hall | corrected | blurb rewritten | cornellbigred.com/facilities/bartels-hall/69<br>wiki:Cornell_Central_Campus |
| 2603B | Schoellkopf Field — The Crescent | verified | none | CU-Facilities 2603B<br>wiki:Schoellkopf_Field<br>alumni.cornell.edu/cornellians/commencement-trivia/ |
| 2602B | Schoellkopf Memorial Hall | verified | blurb rewritten | CU-Facilities 2602B<br>CU-Facilities 2603B |
| 3001 | Cascadilla Hall | corrected | blurb rewritten | CU-Facilities 3001<br>wiki:Cornell_West_Campus |
| 3002 | Sage Hall | verified | blurb rewritten | CU-Facilities 3002<br>news.cornell.edu/stories/1998/08/sage-hall-model-adaptive-reuse-archit |
| 3003 | Prudence Risley Residential College | verified | blurb rewritten | wiki:Risley_Residential_College<br>scl.cornell.edu/residential-life/housing/campus-housing/upper-level-un |
| 3004T | Baker Tower | corrected | blurb rewritten | CU-Facilities 3004T<br>wiki:Cornell_West_Campus |
| 3005 | Founders Hall | corrected | blurb rewritten | CU-Facilities 3005<br>wiki:Cornell_West_Campus |
| 3009 | Balch Hall | corrected | blurb rewritten | cornellsun.com/2021/10/29/a-brand-new-balch-university-to-renovate-his<br>wiki:Cornell_North_Campus<br>wiki:Balch_Hall |
| 3011 | Lyon Hall | corrected | blurb rewritten | CU-Facilities 3011<br>wiki:Cornell_West_Campus |
| 3012 | McFaddin Hall | corrected | blurb rewritten | CU-Facilities 3012<br>wiki:Cornell_West_Campus |
| 3013 | War Memorial | verified | blurb rewritten | CU-Facilities 3013<br>wiki:Cornell_West_Campus |
| 3018 | Clara Dickson Hall | verified | none | scl.cornell.edu/residential-life/housing/campus-housing/first-year-und<br>wiki:Cornell_North_Campus |
| 3026 | Mary Donlon Hall | corrected | architect 'None'→Beardsley & Beardsley; Von Storch & Barkavage; blurb rewritten | wiki:Cornell_North_Campus |
| 3201 | George Jameson Hall | corrected | architect 'Gyo Obata (HOK)'→None; blurb rewritten | wiki:Cornell_North_Campus |
| 3212 | Robert Purcell Community Center | corrected | architect 'Gyo Obata (HOK)'→None; use edited; blurb rewritten | wiki:Cornell_North_Campus |
| 3221 | Toni Morrison Hall | corrected | blurb rewritten | wiki:Cornell_North_Campus<br>www.bdcnetwork.com/building-sector-reports/multifamily-housing/student |
| 3802 | Milstein Hall | verified | blurb rewritten | wiki:Cornell_Central_Campus<br>divisare.com/projects/327909-oma-iwan-baan-milstein-hall<br>www.architecturalrecord.com/articles/2342-oma-building-plays-nice-with |
| 1014 | Weill Hall | corrected | blurb rewritten | wiki:Cornell_Central_Campus<br>facilities.research.cornell.edu/weill-hall-facilities-services/about-w |
| 2042 | Carpenter Hall | corrected | blurb rewritten | engineering.library.cornell.edu/overview-and-history/<br>wiki:Walter_S._Carpenter_Jr.<br>wiki:Cornell_Central_Campus |
| 2045 | Upson Hall | corrected | blurb rewritten | ltlarchitects.com/upson-hall<br>wiki:Cornell_Central_Campus |
| 2039H | Phillips Hall | corrected | blurb rewritten | CU-Facilities 2039H<br>wiki:Cornell_Central_Campus |
| 2037K | Kimball Hall | corrected | blurb rewritten | CU-Facilities 2037K<br>wiki:Cornell_Central_Campus |
| 2037T | Martin Y. and Margaret Lee Tang Hall | corrected | built 1951→None; blurb rewritten | news.cornell.edu/stories/2024/09/martin-y-and-margaret-lee-tang-hall-n<br>CU-Facilities 2037T |
| 3036 | Noyes Community Recreation Center | corrected | blurb rewritten | wiki:Cornell_West_Campus<br>CU-Facilities 3036 |
| 3205 | High Rise 5 | architect removed | architect 'Gyo Obata (HOK)'→None |  |
| 3206 | Low Rise 6 | architect removed | architect 'Gyo Obata (HOK)'→None |  |
| 3207 | Low Rise 7 | architect removed | architect 'Gyo Obata (HOK)'→None |  |
| 3208 | Holland International Living Center (Low Rise 8) | architect removed | architect 'Gyo Obata (HOK)'→None |  |
| 3209 | Just About Music (Low Rise 9) | architect removed | architect 'Gyo Obata (HOK)'→None |  |
| 3210 | Ujamaa Residential College (Low Rise 10) | architect removed | architect 'Gyo Obata (HOK)'→None |  |