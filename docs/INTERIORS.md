# Real-life interiors — fact sheets for the most-visited non-dorm spaces

What the rebuilt rooms in `client/src/interiors/rooms/real.ts` (dining) and `client/src/interiors/rooms/reallib.ts`
(library lounge, Browsing Library, Bailey Hall) are built from. Same method as `docs/DORMS.md`: a fact sheet per space
with sources, then geometry that follows it. Researched November 2026.

**How it plugs in.** Every building here already had a spec (`data/interiors/<fac>.json`) and its rooms were built by
the generic spec programme (`specroom.ts` + `eatery.ts`: one servery along the back wall, the same seating field
everywhere). `index.ts` now asks `realRoom()` first: when a spec room's name matches an entry in `REAL` (real.ts), that
room is built by its own builder. Room ids, doors and the building's entrance are unchanged ("s<i>" inside a bespoke
building, "r<i>" otherwise), so the story, links and saved positions keep working. In Willard Straight Hall's lobby the
"Go to …" markers now list the rebuilt rooms first, so Okenshields (which the four-marker cap used to hide) is reachable
from the lobby.

**How to read this.** A source tag means the fact is from that source. **(unverified)** marks what we chose to be
plausible because no source said: mostly plan dimensions, ceiling heights, finishes and which wall the servery is on.
Corrections from people who eat / study there are welcome: change the builder and this file together.
No logos, no likenesses: signs carry the places' own names; the Ivy Room "crests" and Rose House "flags" are plain
colour fields; Willard Straight's illustrations are shown as framed landscapes.

## Sources

| tag | source |
|---|---|
| [SUN-IVY] | Cornell Daily Sun, 2021-04-22, *The Ivy Room will merge into Okenshields, expanding food options but disappointing devotees* — cornellsun.com/2021/04/22/… |
| [SUN-OKE] | Cornell Daily Sun, 2021-10-27, *Okenshields renovations meet mixed reviews from students* |
| [SUN-OKE17] | Cornell Daily Sun, 2017-11-08, *Okenshields, Ivy Room kitchens reopen after renovation project* |
| [CUL-OKE] | Cornell University Library Digital Collections, ss:31877046 (Okenshields "on the southwest level" of the Straight; 1954 swap of Ivy Room and cafeteria) |
| [WP-WSH] | Wikipedia, *Willard Straight Hall* (1925, Delano & Aldrich, Collegiate Gothic; Ivy Room built as a WWII mess hall, merged into Okenshields 2021) |
| [SCL-WSH] | scl.cornell.edu, *Willard Straight Hall Student Union* (room list by floor: Browsing Library 404, Memorial Room 407 …) |
| [REWIND] | Cornell Chronicle, *Cornell Rewind: The Straight creates 'a more human place'* — news.cornell.edu/node/284168 (Browsing Library: ship models on the bookcases, Straight's illustrations for *Some Men of East Asia*) |
| [BISHOP] | Morris Bishop, *A History of Cornell*, as quoted in Cornell alumni coverage: the Straight's interiors "largely finished in quartersawn oak", five types of flooring |
| [SCL-NS] | scl.cornell.edu, *North Star Dining Room* — "open kitchen concept with numerous food stations" |
| [SCL-NS-RENO] | scl.cornell.edu news, *North Star Dining Room closing … for renovations* (Dec 2021: first major renovation since opening, every station relocated and re-created) |
| [RMA] | Richard McElhiney Architects, *Appel Commons Dining Renovation* — rmcelhiney.com/project/appel-commons-dining-renovation (flow around stations, cleaner look, more seats) |
| [SCL-APPEL] | scl.cornell.edu, *Appel Commons* (built 2000; 3,000+ meals a day; North Star on the second floor per the Sun) |
| [IMG-NS] | image-search grid of North Star photos (recorded in `data/interiors/3204.json` mood: wood-slat ceiling, long linear pendants, floor-to-ceiling glass, grey floor, white serveries lettered GREENS / AL FORNO / Chef's Table, black bistro chairs) |
| [CONF] | Cornell Conference Services, West Campus dining and common rooms — conferenceservices.cornell.edu/node/701 (capacities: Becker ~220 + stage/A/V, Cook 270 + common room 145, Rose ~350 + common room 180) |
| [CHRON-BECKER] | Cornell Chronicle, *Becker House offers students intellectual and social balance* — news.cornell.edu/node/286257 (~147,000 sq ft incl. the dining pavilion) |
| [WCHS-BECKER] | wchs.undergrad.cornell.edu, Becker amenities (ground floor: dining room, common room with a 1937 Steinway baby grand …) |
| [SCL-COOK] | scl.cornell.edu, *Alice Cook House* (opened Aug 2004, first of five houses; House Office, dining room, library …) |
| [BETHE-HIST] | hansbethehouse.cornell.edu, *House History* (mobile *Stellasynthesis* from a student competition hangs in Jansen's; *The Oracle* by Frederick J. Brown outside the dining room) |
| [SCL-JANSEN] | scl.cornell.edu, *Jansen's Dining Room at Bethe House* (first level, past the lobby) |
| [KEETON-FAC] | williamkeetonhouse.cornell.edu, *Facilities* (dining hall on the ground floor, open to the public in public hours; library, computer lab, seminar room above) |
| [SUN-ROSE] | Cornell Daily Sun, 2016-10-26, *Best of West* (Rose: floor-to-ceiling windows over the Ithaca valley; walls seem to slope, windows grow toward the far side; flags hanging from the ceiling; bright, mostly white buffet) |
| [SCL-ROSE] | scl.cornell.edu, *Rose House Dining Room* (hot entrées, Asian station, grill, deli, salad bar) |
| [SCL-104] | scl.cornell.edu, *104West!* (kosher and multicultural all-you-care-to-eat) and *Kosher dining fall 2025* (summer renovation: lighting and ceiling tiles) |
| [KOSHER] | scl.cornell.edu, kosher resources (separate meat and dairy kitchens, separate coolers, pareve baking room; Beit Midrash upstairs) |
| [STARK] | star-k.org, *Star-K kosher certification goes Ivy League* (~250 meals) |
| [CUL-COCKTAIL] | Cornell University Library exhibit *Uris Library Cocktail Lounge* — exhibits.library.cornell.edu/uris-library-cocktail-lounge (Harold D. Uris '25 gift; Gunnar Birkerts; brief: 24-hour study space for up to ~200 seats wrapping the base of the 1892 building; "wraparound lounge set into the hillside but oriented outward over Libe Slope"; dedicated 1982-09-21; nickname) |
| [OLINURIS] | Olin & Uris blog, *Uris Cocktail Lounge renovation* (2018-19; views kept a design priority) and olinuris.library.cornell.edu/use/spaces ("24/7 group study with panoramic views of Libe Slope") |
| [SUN-COCKTAIL] | Cornell Daily Sun, 2018-02, students react to new Cocktail Lounge furniture |
| [MOOD-2010] | `data/interiors/2010.json` mood (photo-observed: curved white ceiling coves with cove light, white globe pendants, grey-blue patterned carpet, white/grey upholstered pods, one red-orange feature wall) |
| [MG-BAILEY] | Mitchell/Giurgola, *Cornell University Bailey Hall* renovation project page |
| [FAC-1024] | `data/raw/facilities/1024.json` (two-storey rotunda roof, U-shaped auditorium) |
| [MOOD-1024] | `data/interiors/1024.json` (~1,324 seats, U-shaped horseshoe balcony, muted silver balcony columns, thistle-blue ceiling, dark green-black seats in curved tiers, central oculus ring light) |

---

## Dining

### Okenshields — Willard Straight Hall (2020), room `s5`
**Before:** a generic spec dining room: rectangle with a white plaster upper wall, one servery line along the back,
four-tops; no Ivy Room; and not reachable from the Straight's lobby (the lobby showed only the first four spec rooms).
**Now:**
* On the Straight's **southwest lower level** [CUL-OKE]; 1925 Collegiate Gothic, interiors largely quartersawn oak
  [WP-WSH][BISHOP]. Room: plaster above an oak wainscot, timber-beamed ceiling 3.9 m **(unverified height)**, deep-set
  leaded windows on the west (downhill) wall **(window layout unverified)**.
* **Two rooms in one** since 2021: Okenshields proper (west) and the **former Ivy Room** (east), opened to each other
  through two wide arches **(arches unverified)**. The Ivy Room is kept as overflow seating with its **large wooden
  tables and benches** and the crests along its walls [SUN-IVY] — drawn as plain painted shields (no real arms).
* **Way in through the Ivy Room** (or the Elmhirst Room door); **the old staircase is exit-only** [SUN-IVY]: the game's
  entrance door is on the Ivy Room side; a separate "EXIT ONLY · stairs up to the Straight" door at the far end.
* Serving line: **wok station** kept as a highlight, a **grill** serving the Ivy Room's burgers and grilled cheese
  [SUN-IVY]; Chef's Table and pizza **(unverified)**; salad bar, drinks island, soup bar, tray stand, dish return.
* Built as a WWII mess hall [WP-WSH]; 1954 the Ivy Room and the cafeteria (then named Okenshields) swapped places
  [CUL-OKE]; kitchens renovated 2017 [SUN-OKE17]; crowding remained after 2021 [SUN-OKE].

### North Star — Appel Commons (3204), room `r0`
**Before:** generic white box, servery line on the back wall, one huge long table.
**Now:**
* **Second floor** of Appel Commons (2000), **3,000+ meals a day** [SCL-APPEL].
* **Open kitchen** of separate stations [SCL-NS], all re-created in the 2022 renovation with better flow around them
  and more seats [SCL-NS-RENO][RMA]: here five free-standing white serveries along the east wall, each **lettered**
  with its name on a white fascia (GREENS, AL FORNO, CHEF'S TABLE from photos [IMG-NS]; GRILL and WOK
  **(unverified names)**), a free-standing salad island and beverage island.
* **Warm wood-slat ceiling** on dark battens with **long linear pendants**, **floor-to-ceiling glass** on the west and
  north, **grey floor**, **black bistro chairs** [IMG-NS]. 38 × 26 m, 4.5 m ceiling **(unverified)**.

### West Campus house dining rooms (Becker 3032, Cook 3031, Bethe 3033, Keeton 3034, Rose 3035), rooms `r0`
**Before:** all five were the same generic programme in rooms of slightly different size.
**Now:** one shared builder (`houseHall`) driven by each house's sheet; only what a source says differs per house.

| house | sourced | built as (unverified unless tagged) |
|---|---|---|
| **Becker** | a **dining pavilion** [CHRON-BECKER]; ~220 seats **with a stage and A/V** [CONF]; next to the common room with fireplace and 1937 Steinway [WCHS-BECKER] | gabled timber ceiling on glulam beams, glass along the east side, stage + screen at the north end |
| **Cook** | ~270 seats, **opens to the adjoining common room / lounge** (~145) [CONF]; first house, Aug 2004 [SCL-COOK] | flat acoustic ceiling, accordion partition (closed) on the south wall marked "Common Room" |
| **Bethe (Jansen's)** | first level past the lobby [SCL-JANSEN]; **mobile *Stellasynthesis*** (student competition) hangs in the room [BETHE-HIST] | tall room, glass east and north; the mobile drawn as abstract star forms on wires (its real form is unverified) |
| **Keeton** | **ground / lower level**, open to the public in public hours [KEETON-FAC] | lower ceiling, tile floor, a high band of windows, a line of square columns |
| **Rose** | ~350 seats, one of the largest [CONF]; **floor-to-ceiling windows over the Ithaca valley; the room seems to slope away, windows growing toward the far side; flags from the ceiling; bright mostly-white buffet** [SUN-ROSE]; stations: hot entrées, Asian, grill, deli, salad bar [SCL-ROSE] | servery by the door, side windows that grow from the door end to full height at the far glass wall, a shed ceiling rising toward the valley, plain two-colour banners |

All five: servery stations, salad and drinks islands, tray stand, dish return, swipe stand, long tables + four-tops,
a window bar on the glass. Station names other than Rose's are the game's earlier guesses **(unverified)**.

### 104West! — Center for Jewish Living (4759), room `r0`
**Before:** a single counter line filling a white box with a modern grid ceiling.
**Now:** Cornell's **kosher and multicultural** all-you-care-to-eat dining room [SCL-104], Star-K certified, ~250 meals
[STARK]. A low house room (14 × 9 × 2.9 m from the spec, **unverified**) with the **new acoustic-tile ceiling and flat
lighting** of the summer 2025 renovation [SCL-104]; wood floor and double-hung house windows **(unverified)**; serving
line (kosher grill, entrées, deli, soup) in front of the kitchens — **separate meat and dairy kitchens** behind it
[KOSHER]; a kitchen door marked staff-only; a **hand-washing station** by the door **(customary, unverified here)**;
long family tables and two-tops; a sign to the **Beit Midrash upstairs** [KOSHER].

### Not rebuilt this pass
Morrison (already bespoke and photo-grounded), Risley (bespoke), RPCC (the Marketplace Eatery is closed; its spec room
is "former" seating), Trillium, Mattin's (inside the bespoke Duffield atrium), Terrace (no spec room yet).

## Libraries

### Uris Library — the Cocktail Lounge (2010), room `s2`
**Before:** a rectangle with tall Gothic arched windows, wood floor and red sofas — read as a 19th-century reading room.
**Now:**
* **Gunnar Birkerts, 1982** (Harold D. Uris '25 gift): a 24-hour study lounge for **about 200** that **wraps around the
  base of the 1891 building, set into Libe Slope but facing out of it** [CUL-COCKTAIL] — modelled as a 140° curved
  band (inner radius 10.5 m, outer 19 m **(unverified dimensions)**) around the library's foundation wall.
* **One continuous band of windows** facing west over the slope toward Cayuga Lake [CUL-COCKTAIL][OLINURIS]; the glass
  shows the slope, the lake and the far hills.
* **Curved white ceiling coves with cove light, white globe pendants, grey-blue patterned carpet, white/grey
  upholstered pods, one red-orange feature wall** [MOOD-2010]; refurnished 2018 [SUN-COCKTAIL], renovated 2018-19 with
  seating arranged for the view [OLINURIS]. Group-study tables in the middle of the band; sofas along the wall.
* The name is the students' 1982 nickname [CUL-COCKTAIL]; nothing in the room refers to drinks.

### Already bespoke, left as is
The **A.D. White Library** (cast-iron stacks, crosswalks, spiral stairs, ruby carpet — `adwhite.ts`), **Mann** reading
room, **Olin** lobby/stacks, and the Law Library's **Gould Reading Room** (spec room built at its real 180 × 48 × 50 ft
with timber vault, brass chandeliers and tall windows) already read like the real rooms. The **Fine Arts Library**
(Rand, 2019, suspended steel stacks) spec room already shows the hung mezzanines.

## Willard Straight Hall, Bailey Hall

### Browsing Library — Willard Straight Hall (2020), room `s1`
**Before:** bookcases and a café counter in a plain plaster box (the spec's "adjacent to Cascadeli" read as "contains").
**Now:** room **404** [SCL-WSH], leisure reading [REWIND]; dark **coffered timber ceiling, full panelling and shelving,
central reading table** [data/interiors/2020.json mood]; quartersawn oak [BISHOP]; **a scale model of a sailing ship on
top of each bookcase** and **a set of Willard Straight's illustrations for *Some Men of East Asia*** [REWIND] (framed,
shown as landscapes); leaded windows on one wall, leather lounge chairs, rug **(unverified)**.

### Bailey Hall auditorium (1024), room `r0`
**Before:** a rectangular hall with red seats, a proscenium curtain and a flat ceiling.
**Now:** Green & Wicks 1912, restored 2006 [MG-BAILEY]; **~1,324 seats** on a **raked main floor** and a **U-shaped
horseshoe balcony** on **muted silver columns**, **dark green-black seats**, a pale **thistle-blue ceiling** rising into
the rotunda with a **ring of light at the crown** [MOOD-1024][FAC-1024]; open stage with a timber **acoustic shell**
[MOOD-1024]. Plan 34 × 33 m, 14.5 m to the ceiling, 18 main-floor rows **(unverified)**; side aisles ramp down to the
stage; entered at the back of the main floor under the balcony.

### Memorial Room, Statler, Klarman, Duffield, Barton, Sage
Already bespoke and photo-grounded (`straight.ts`, `landmarks.ts`, `halls.ts`); the screenshots taken for this pass
(before-*) showed them reading as the real spaces, so they were left alone.

## Where real photos would help most
1. **Okenshields** after the 2021 merger: which walls have windows, the ceiling, how the line is laid out.
2. **The five West Campus dining rooms** — especially Cook, Keeton and Bethe: servery position, ceiling, glazing.
3. **North Star**: the station order and which stations are free-standing.
4. **104West!**: the room after the 2025 renovation (serving line, tables).
5. **Bailey Hall** from the balcony: the dome / ceiling and the balcony front.
6. **The Browsing Library**: windows, fireplace (if any), furniture.

## Screens
`docs/screens/int-*.png` (taken with `scripts/qa/int_screens.cjs` on the QA build).
