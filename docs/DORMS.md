# Cornell residence halls — fact sheets for the game's dorm interiors

What the player's own room (`client/src/interiors/rooms/dorm.ts`) and each hall's residential floor
(`client/src/interiors/rooms/hallfloor.ts`) are built from. The data lives in `client/src/dorm/rooms.ts` (`ROOMS`,
`FLOORS`, `HALL`) and `shared/dorm.ts` (`ROOM_DIMS`). Researched November 2026.

**How to read this.** Anything with a source tag is from that source. **(unverified)** marks a value we could not
source and chose to be plausible for the building's age and type — mostly room dimensions and ceiling heights, which
Cornell does not publish per hall. Corrections from people who live there are welcome: change `rooms.ts` and this file
together.

## Sources

| tag | source |
|---|---|
| [LIC] | Cornell SCL, *What's Included in Your Housing License* — scl.cornell.edu/residential-life/housing/housing-details/rates-amenities-licenses/whats-included-your-housing-license |
| [CFG] | Cornell SCL, *Residence Hall Configurations* — scl.cornell.edu/residential-life/housing/housing-details/residence-hall-configurations |
| [SCL:*hall*] | the hall's own page on scl.cornell.edu (Community Features list and photo captions), e.g. …/first-year-undergraduates/residence-halls/mary-donlon-hall |
| [WCHS] | Cornell SCL, *West Campus House System* — scl.cornell.edu/residential-life/housing/campus-housing/upper-level-undergraduates/west-campus-house-system |
| [WP-N] | Wikipedia, *Cornell North Campus* (Risley room sizes, Donlon 12' × 18', High/Low Rise suite make-up, Mews, Townhouses, Eco House, JAM) |
| [WP-W] | Wikipedia, *Cornell West Campus* (the Gothics: Day & Klauder, 1913–31, bluestone + Indiana limestone; per-building dates) |
| [SUN-B] | Cornell Daily Sun, 2021-10-29, *A Brand New Balch* (renovation; doors reused as lounge panelling) |
| [SUN-G] | Cornell Daily Sun, 2023-09, *Students Question Hygiene, Safety of West Campus Gothics* (South Baker suite showers) |
| [SUN-M] | Cornell Daily Sun, 2021-09-06, *Class of 2025 Becomes First to Experience Morrison, Ganędagǫ: Halls* |
| [SCL:109 McGraw Place] | scl.cornell.edu/residential-life/housing/campus-housing/new-transfer-undergraduates/residence-halls/109-mcgraw-place |
| [SCL:301 College Avenue] | scl.cornell.edu/residential-life/housing/campus-housing/upper-level-undergraduates/residence-halls/301-college-avenue |
| [PHOTO:*hall*] | photos taken by players in that hall (private reference: the photos are **not** in the repo; only the observations below) |
| [data] | the existing interior specs in `data/interiors/<fac>.json` (their own source lists) |

## What Cornell provides in every undergraduate room [LIC]

Per occupant: an **extra-long twin bed**, a **desk**, a **desk chair**, a **bureau or wardrobe** (or a wardrobe/bureau
combination), a wastebasket; drapes, shades or blinds. Standard stock sizes ("furniture may vary by building"):

| piece | imperial | metric (used in the game) |
|---|---|---|
| bed frame | 36" × 85" | 0.94 × 2.16 m |
| wardrobe | 36" × 24" × 78" (inside 34" × 60"; 44" below the bar) | 0.91 × 0.61 × 1.98 m |
| desk | 45" × 24" × 30" | 1.14 × 0.61 × 0.76 m |
| dresser | 36" × 20" × 30" | 0.91 × 0.51 × 0.76 m |
| Mews closet | about 38" × 25" × 88" [SCL:Mews & Loving House amenities] | 0.97 × 0.64 × 2.24 m |

Undergraduate rooms are generally **not air-conditioned**; "most rooms across campus are fully carpeted"; most
buildings have shared kitchens (fridge, stove, microwave); Townhouse apartments have their own kitchen (fridge and stove,
no microwave) and a furnished living/dining room; West Campus house suites have a sitting room with sofa, chair, end
tables and coffee table [LIC]. Beds can be bunked or raised (bed elevation/furniture configuration requests) [SCL:Low Rise 6].

## Bathroom types [CFG]

* **Traditional single-gender community bathroom** — shared by a floor or corridor: several sinks, toilet stalls and
  shower stalls (door or curtain).
* **Shared bathroom with private shower and toilet rooms** ("privacy option") — a shared sink/vanity area with separate
  lockable shower rooms and toilet rooms; the main door can be locked for exclusive use.
* **Suite bathroom** — private to a suite (Morrison, Ganędagǫ:, the West Campus house suites, Latino Living Center).
* **Cluster bathroom** — Low Rises / High Rises: one bathroom per group of four rooms.
* **Private bathroom** — Ecology House: every double has its own.

Corridor-style halls (bedrooms directly off a hallway, communal bathrooms): Akwe:kon, Balch, McClintock, Dickson,
Court-Kay-Bauer, High Rise 5, Hu Shih, Jameson, Loving House, Low Rises 6–10 (HILC, JAM, Ujamaa), Donlon, Mews, McLLU,
Risley, Ruth Bader Ginsburg; on West Campus the Gothics and the house main buildings (mixed suite/corridor); South
Campus Cascadilla and Sheldon Court. Suite-style: Ganędagǫ:, Toni Morrison, Language House, Latino Living Center, the
West Campus "Main" buildings. Apartment-style: the Townhouses, 301 College Avenue [CFG].

---

## North Campus — first-year residence halls

### Balch Hall (3009) — game room `balch_double`, floor `balch`
* 1929, English Renaissance / Collegiate Gothic, historically all-women; four units around courtyards, each originally
  decorated in a different period style (Early American, Georgian, English Jacobean, "Gramercy Park") [WP-N][data].
  Full gut renovation 2021–24; original bedroom doors reused as lounge panelling [SUN-B].
* 230+ residents, first-year women. **Single and double rooms along corridors, shared corridor bathrooms**; lounges,
  study areas, shared kitchens, laundry [SCL:Balch].
* Room: XL twin, closet **or** wardrobe + bureau, desk + chair, **carpet**; photos show "two beds, two desks and chairs,
  two sets of drawers, two armoires and a window" and "one bed and desk and chair in front of a window" [SCL:Balch].
  Rooms are **temperature controlled** after the renovation [SCL:Balch].
* Bathrooms: sinks with counters and mirrors, showers behind the sinks [SCL:Balch photos].
* Lounges: wood panelling, couches and lounge chairs, a fireplace with a large window [SCL:Balch photos]; marble mantels
  [data].
* Game: double 3.5 × 4.9 m, 2.9 m ceiling **(unverified)**, stone casements in pairs, fan-coil under each window
  **(unverified type)**, armoires, desks under the windows. Floor: corridor + communal bath + unit lounge + kitchen +
  study; laundry on the lower level (fact) **(location unverified)**.

### Clara Dickson Hall (3018) — `dickson_double`, floor `dickson`
* 1946, Georgian; once "the largest dormitory in the Ivy League" by area; home of the Multicultural Living Learning
  Unit [WP-N]. 460+ residents; half first-years, half sophomores [SCL:Dickson].
* **Single, double, triple, quad and quint rooms along corridors, shared bathrooms**; lounges and study areas, two
  pianos, **shared kitchens on each floor**, laundry [SCL:Dickson]. **No air conditioning.**
* Room: XL twin, closet or wardrobe + bureau, desk, **desk lamp**, carpet; photos show "two closets right next to each
  other" [SCL:Dickson].
* Lounges with red walls, couches and wall-mounted TVs; laundry has front-loading washers and dryers [SCL:Dickson photos].
* Game: double 3.5 × 4.9 × 2.75 m **(unverified)**, two double-hung windows with steam radiators **(radiators
  unverified)**, built-in closets, desks at the foot of the beds, a piano in the floor lounge.

### Mary Donlon Hall (3026; "Donlon" and "Mary Donlon" are the same building) — `donlon_double`, floor `donlon`
* 1961, Beardsley & Beardsley; a triangular plan "to maximise outside exposure"; 6 floors; first women's dorm without a
  dining hall [WP-N].
* 450+ first-years. **Single, double and quad rooms along corridors with shared bathrooms**; quads are three-room suites
  for four [SCL:Donlon][WP-N]. Doubles are **typically 12' × 18'** (3.66 × 5.49 m) [WP-N].
* Room: XL twin, closet + bureau (or wardrobe/bureau), desk + chair, carpet [SCL:Donlon]; photos show "two closets",
  "sets of drawers".
* Bathroom: "three sinks on blue countertops with three mirrors", "three showers and three stalls" [SCL:Donlon photos].
* Six lounges (a formal one on floor 1, one with a TV on each of floors 2–6), study areas, first-floor library, pool
  table, ping-pong room, theatre-style multipurpose room; **shared kitchens on floors 2–6**; laundry [SCL:Donlon].
  No air conditioning (the formal lounge and library are air-conditioned).
* Game: 3.65 × 5.45 m (sourced), 2.5 m ceiling **(unverified)**, painted block walls **(unverified)**, a wide window and
  a perimeter convector **(unverified)**, closets, desks under the window. Floor: corridor, gang bathroom with three sinks,
  stalls and showers, TV lounge, kitchen, study.

### Low Rises 6 and 7 (3206, 3207) — `lowrise_double`, floor `lowrise`
* 1970, brick and glass [SCL:Low Rise 6]. 160+ residents per building. Four units of six suites; each unit has a
  kitchen, an RA room (formerly a study lounge) and a unit lounge [WP-N].
* **Each group of rooms: one double, one triple, two singles and a shared bathroom**; groups single-gender, floors mixed
  [SCL:Low Rise 6]. Each unit has a study room, social lounge and kitchen.
* Singles/doubles: XL twin, **a closet and a dresser**, desk + chair. Triples/quads: lofted and bunked XL twins, a
  space-saving wardrobe/dresser combination, desk lamps, carpet [SCL:Low Rise 6].
* Photos: double "with two twin beds, two desks and chairs, and **three armoires**"; "drawers below a mirror next to a
  wardrobe on **blue carpet**"; lounge with green couches, a TV, a ping-pong table and a fireplace; kitchen up a
  half-flight from the stair; **laundry: four washers, four dryers, folding table, red tile floor** [SCL:Low Rise 6].
  Rooms not air-conditioned; the main lounge is.
* Game: double 3.4 × 4.1 × 2.45 m **(unverified)**, blue carpet, block walls, armoires + a dresser under a mirror,
  convector. Floor = a unit: unit hall, the cluster (four doors around a vestibule + its bathroom), unit lounge,
  kitchen, study, laundry.

### High Rise 5 (3205) and George Jameson Hall (3201) — `highrise_double`, floor `highrise`
* 1971–72 (Jameson opened as High Rise I, renamed 1996) [SCL:Jameson][WP-N]. ~225 first-years each; 5 main living
  floors; suites of 2 singles + 2 doubles, or 2 singles + a double + a triple; each floor has 6 suites, a kitchen and a
  lounge [WP-N]. **Skylounge on the top floor** with views over North Campus [SCL:Jameson].
* Units and floors single-gender; each unit has a study room, social lounge and kitchen; some units have a one-room quad
  in place of the lounge [SCL:Jameson]. No air conditioning.
* Photos reuse the Low Rise furniture (armoires, drawers below a mirror, blue carpet); the Skylounge has "multiple
  couches and lounge chairs, a TV, a ping-pong table, and large windows"; a lounge with blue chairs and a drink vending
  machine; laundry with three washers [SCL:Jameson].
* Game: double 3.5 × 4.3 × 2.45 m **(unverified)**; floor = unit like the Low Rises; **`floor:sig` = the Skylounge**.
  Jameson moved from the contemporary template to the mid-century one (see *Saved layouts* below).

### Court-Kay-Bauer (3202, 3202K, 3202A) — `ckb_double`, floor `ckb`
* 2001; joined by an enclosed bridge on floors 2–3 and an open walkway on 4; ~270 first-years [WP-N].
* **Single and double rooms along corridors, shared bathrooms**; lounges (red and yellow walls), study areas, shared
  kitchens, laundry (two rows of dryers, three washers); system-controlled air filtration [SCL:CKB].
* Room: built-in closet, drawers, desks [SCL:CKB photos].
* Game: double 3.4 × 4.4 × 2.6 m, door at x = +0.7 hinged on the left (corridor view) **(size unverified; arrangement
  and finishes from the photos below)**; floor = corridor + bridge to Kay.

#### From player photos — CKB room (seen through its open door) [PHOTO:CKB]
* **Door:** light oak-veneer leaf; a dark grey room-number plate with white numerals, braille dots and a clear
  paper-insert slot below, on the hinge half of the leaf at about 1.2–1.5 m; a chrome peephole above it; a satin lever
  with a round rose on the latch side at ~1.0 m. The **hollow-metal frame is painted mint / sea-foam green**; the strike
  plate is on the latch jamb. Door hinged on the left as seen from the corridor, swinging into the room.
* **Inside:** white walls; **navy-blue / grey-blue speckled loop carpet**; flat white ceiling with a **bulkhead across the
  window wall** (a white box with a panel joint, ~0.2 m deep); a **wooden picture rail** on the side wall at ~2 m.
* **Window:** one window on the far wall with its frame and lower rail **painted blue**, a beige roller shade about half
  down; a low horizontal transom near the sill.
* **Furniture:** an **oak bed with ladder ends** (two square posts, three rails) along the left wall, head to the window
  wall, frame raised (~0.55 m deck), **navy vinyl mattress**; a black mini-fridge unit under the window beside it; an
  **oak bureau/desk just inside the door on the latch side**, its front facing the doorway; a **grey wastebasket and a
  blue recycling bin** on the floor between the door and that piece.
* What the game takes from it: all of the above for `ckb_double` (navy speckle → carpet `#56627a`; door, plate,
  peephole, lever, mint frame; bulkhead; picture rail; blue window frame + transom + shade; ladder beds with navy
  mattresses; MicroFridge; bureau by the door with the two bins). **Assumed (not in the photo, carried over from the
  Mews photos, same 2001 North Campus Residential Initiative build):** the second bed on the right wall, desks with
  hutches and sled chairs at the foot of the beds, dome wall lights instead of a ceiling fixture, closets recessed into
  the door wall.

#### From player photos — Court and Kay corridors [PHOTO:Court, PHOTO:Kay]
* **Walls pale mint / sea-foam green**; **dark green-grey low-pile carpet**; **light-oak chair rail at ~0.9 m and oak
  baseboards** down both walls; flat white ceiling with a **row of recessed round downlights** (and smoke detectors).
* **Light-oak room doors in teal / mint painted frames**; a **dark grey "STAIRWELL" sign plate** with the floor number
  beside the stair door; a **red fire-alarm horn/strobe** high on the wall; a bulletin board.
* The Kay end of the corridor is a **glass-and-grid window wall** (dark mullions, glazing with a fine square grid) where
  it meets the link.
* Game (`ckb` floor `fit`): mint walls `#cfe6d6`, carpet `#4b564d`, oak rail + base, downlights every ~2.4 m, the oak
  doors with plates, stairwell plate, strobes, a glass-grid screen at the bridge end. People and bulletin-board text in
  the photos are not modelled.

### Mews Hall (3203) — `mews_double`, floor `mews`
* 2001 (North Campus Residential Initiative); two parallel wings around a courtyard joined by the Lund study lounge
  [WP-N]. 260+ first-years; home of Loving House [SCL:Mews].
* **Single and double rooms along corridors**; pod-style hallways of 3–5 rooms with **two all-gender bathrooms per pod**
  [WP-N, Loving House]. XL twin, a set of drawers, desk + chair; **mostly carpet, LVT in 303–332**; one kitchen per
  wing/floor; laundry east and west on floor 1; meditation room, bike room [SCL:Mews].
* Closets about 38" × 25" × 88" [SCL:Mews & Loving House amenities].
* Game: double **3.1 × 4.9 × 2.6 m** (proportions estimated from the photos below), door centred; floor = corridor + a
  pod with its own single-user bathrooms + wing lounge + kitchen + study.

#### From player photos — Mews double (two views from the door) [PHOTO:Mews]
* **Shape:** a long narrow room. From perspective: far wall ≈ 3.1 m wide, ceiling ≈ 2.6 m, the bed feet about half way
  from the far wall to the camera → ≈ 4.5–5 m deep (width : depth : height ≈ 1.2 : 1.9 : 1).
* **Window wall:** **two windows side by side** (each ≈ 0.72 m × 1.36 m, sill ≈ 0.76 m, ≈ 0.4 m apart) in dark grey
  aluminium frames with a low transom; **beige roller shades** pulled part way down; a **bulkhead/soffit across the full
  width of the window wall** at the ceiling (≈ 0.24 m deep, panel joints on its face). No heater under the windows.
* **Finishes:** warm-white walls; flat white ceiling with **no ceiling fixture**; **grey wood-look vinyl plank floor**
  (not carpet — consistent with "LVT in 303–332"); dark rubber base.
* **Lights:** a **round dome wall light on each long wall** (Ø ≈ 0.33 m, centre ≈ 1.7 m), roughly above the bed foot /
  hutch; a **wooden picture rail** along each long wall at ≈ 2 m, stopping short of the window wall.
* **Furniture (Cornell's oak set):** two **oak XL-twin beds with ladder ends** (square posts, three rails) in the window
  corners, heads to the window wall, raised (mattress top ≈ 0.8 m), metal side rails and deck, mattresses in white
  protectors; a **black MicroFridge (microwave on a mini-fridge) between the beds** under the windows; along each long
  wall after the bed an **oak desk with a hutch bookshelf** (two open compartments) and a drawer pedestal, an **oak
  sled-base chair** with a **dark navy/slate upholstered seat and back**, then a **3-drawer oak bureau**; a **thermostat**
  on the right wall above the bureau.
* Not visible (behind the camera): the closets (SCL: ~38" × 25" × 88"). **Assumed:** recessed flush into the door wall
  either side of a centred door, oak-veneer doors; the room door is the CKB-style oak door with a grey plate.
* Game: all of the above for `mews_double`.

### Ruth Bader Ginsburg (3224), Hu Shih (3223), Barbara McClintock (3225) — `ncre_double`, floor `ncre`
* 2022–23 (North Campus Residential Expansion). RBG: 504 residents [SCL:RBG].
* **Corridor-style, communal bathrooms with privacy-option bathrooms**, floors mixed [SCL:RBG][SCL:Hu Shih]. Singles,
  doubles and quads.
* Room: XL twin, **a wardrobe and a three-drawer bureau**, desk + chair, wastebasket and recycling bin
  [SCL:RBG][SCL:Hu Shih]; McClintock photo: "a bed with open drawers beneath it and an open armoire".
* Lounges, study areas, shared kitchens, laundry with folding table and lounge chairs, a community piano (RBG),
  access to Novick's Café [SCL:RBG][SCL:McClintock].
* Game: double 3.6 × 4.9 × 2.75 m **(size unverified)**; finishes and furniture from the McClintock photos below
  (grey vinyl planks, bulkhead, a 1.6 m window with pleated shade, ladder beds with drawers under, open wardrobes). Floor: corridor + privacy-option bathroom (shared vanity, lockable shower and
  toilet rooms) + lounge with piano + kitchen + study.

#### From player photos — McClintock double [PHOTO:McClintock]
* **Finishes:** bright white walls and flat white ceiling (drywall panel joints); **grey wood-look vinyl plank floor**;
  a **deep bulkhead across the window wall** (≈ 0.4 m tall, ≈ 0.5 m deep) and another bulkhead with a linear diffuser
  over the door end; a smoke detector high on the wall.
* **Window:** one wide window (≈ 1.6 m) in a dark aluminium frame with a low transom, a **white pleated cellular
  shade** mostly down.
* **Picture rail in aluminium** (a grey metal strip at ≈ 2 m), not oak.
* **Furniture in a walnut/medium-brown laminate, not oak:** raised beds with **ladder ends** and **two-drawer storage
  under the bed**; an **open-shelf wardrobe** (side panels, shelves on one side, hanging space and hooks, no doors).
* Game: `ncre_double` (RBG / Hu Shih / McClintock share the room type) gets the grey plank floor, bulkhead, aluminium
  rail, pleated shade, transom, walnut-tone ladder beds with drawers and open wardrobes. **Assumed:** the same for RBG
  and Hu Shih (same 2022–23 project); room size unchanged (unverified).

## North Campus — sophomore halls

### Toni Morrison (3221) and Ganędagǫ: (3222) — base room `modern` ("Suite double"), floor `suite`
* Opened 2021 for the Class of 2025; air-conditioned [SUN-M]. Morrison: 306 residents; Ganędagǫ: 520 [SCL].
* **Single and double rooms in suites with shared bathrooms**: a lockable door off the hallway to bedrooms, common
  space and a private bathroom [CFG]. Photos: toilet room with sink; "sinks with a mirror above with the entrance to the
  showers on the sides"; floor lounge with couch, lounge chair, whiteboard, large window [SCL:Morrison].
* Room: XL twin, wardrobe + three-drawer bureau, desk + chair, **desk lamp**; temperature-controlled [SCL:Morrison].
* Lounges, study areas, shared kitchens, **a music practice room**, laundry [SCL:Morrison].
* Game: the template box 3.8 × 4.8 × 2.75 m **(unverified)**; previously drawn with lofted beds — removed, Cornell's photos
  show beds at standard height. Floor: suite corridor + an open suite (common room + suite bathroom) + lounge + kitchen.

## North Campus — program houses

### Risley Residential College (3003) — `risley_double`, floor `risley`
* 1913, Tudor Gothic "red castle" by William Henry Miller; Cornell's first Program House (1970) [WP-N][data].
  194 residents [SCL:Risley].
* **Singles and doubles on corridors, all-gender bathrooms above the first floor; kitchens on every floor**; its own
  dining hall (Risley Dining, AllerCheck gluten/tree-nut/peanut free); community lounges incl. the Piano Room and a
  lounge with a fireplace [SCL:Risley].
* Rooms vary: **93 sq ft single (a former maid's room) to a 273 sq ft double, the largest on campus**; features include
  balconies, fireplaces, dumbwaiter shafts, secret stairwells, bay windows, embrasures and turrets [WP-N].
  Photos: "two beds, two desks and chairs, **two nightstands**, two sets of drawers" [SCL:Risley]. **Carpet on floors 2
  and 3** (to be removed) [SCL:Risley].
* Theatre, dance studio and creative shops [freshmovein.com summary of Cornell pages].
* Game: double 3.9 × 5.0 × 3.2 m **(unverified; within the sourced range)**, leaded windows, radiators **(unverified)**,
  nightstands, a closed-up mantel. Floor: corridor + bath + Piano Room lounge + kitchen; **`floor:sig` = Risley
  Theatre** (layout unverified). The bespoke Risley Dining Hall stays the entrance room.

### Akwe:kon (3091) — `akwekon_double`, floor `akwekon`
* 1991, the only Cornell building designed and built as a Program House; landscape designed with Native input; 35
  residents; singles and doubles [SCL:Akwe:kon][WP-N].
* Multipurpose room, TV room, library, two study lounges, a computer room, a kitchen with microwave, dishwasher, oven
  and fridge [SCL:Akwe:kon]. Bathroom type: corridor/communal [CFG].
* Game: double 3.4 × 4.3 × 2.5 m **(unverified)**.

### Low Rise 8 — Holland International Living Center (3208), Low Rise 9 — Just About Music (3209), Low Rise 10 — Ujamaa (3210)
* Same Low Rise plan: four units of six suites; each suite = a bathroom + a double, a triple and two singles; 144
  residents [WP-N][SCL:Ujamaa].
* JAM: the **Performance Space ("P-Space")** with sound system and stage lighting, doubling as a recording studio with a
  separate booth and a drum room [WP-N]; practice rooms, pianos, drum set [Cornell Sun 2017 program houses].
  Game: **`floor:sig` = the P-Space** (layout unverified).
* Ujamaa: TV/social lounges, a study lounge, a library, a piano; lounge with a pool table [SCL:Ujamaa].

### Latino Living Center (3007, Anna Comstock House) — `llc_double`, floor `llc`
* Founded 1994; ~56 residents; across the street from Risley [WP-N]. **Suite-style** [CFG].
* Game: double 3.4 × 4.3 × 2.6 m, windows on the side wall, radiators, closets **(all unverified)**.

### Ecology House (3127, Hurlburt House) — `eco_double`, floor `eco`
* ~96 residents; three floors of two wings; formerly a hotel, so **every room has its own bathroom shared only with
  your roommate**; a large kitchen, common rooms, laundry, bike room; Project Greenhouse's self-built greenhouse
  [WP-N]. "All double rooms, each with a private bathroom" (sink, toilet, mirror, shower) [SCL:Ecology House].
* Game: double 3.7 × 5.0 × 2.5 m **(unverified)** with the en-suite bathroom boxed into the corner by the door.

### Townhouses A–H (3030A–H) — `townhouse_double`, floor `townhouse`
* 1986; eight buildings in pairs around four quads; ~300 upper-level residents (first-years until 2024) [SCL][WP-N].
* **4- and 6-person apartments, each with 2–3 double bedrooms, a large living room and kitchen, and a bathroom**
  [SCL:Townhouses]. Bathroom: two sinks and a full-wall mirror. Living room: couch/loveseat, side tables, coffee table,
  lamps, dining table and chairs; kitchen with wood cabinets, stove, sink, fridge (no microwave) [SCL photos][LIC].
* Bedroom: two beds, two desks and chairs, two armoires, two sets of drawers; **manually controlled air conditioning**
  [SCL:Townhouses]. Community Center: TV lounge, study lounge, piano, kitchen, laundry, pool table.
* Game: bedroom 3.5 × 4.0 × 2.4 m **(unverified)**; floor = the apartment's ground floor (living/dining, kitchen,
  bathroom) with the stair up to the bedrooms.

## West Campus — the five Houses

Alice Cook (3031, 2004), Carl Becker (3032), Hans Bethe (3033), William Keeton (3034), Flora Rose (3035).
* Each House: a House Office (mail, keys), **its own dining room with a House Chef**, a large Common Room, lounges,
  study rooms, a library, laundry, seminar rooms; led by a **House Professor-Dean who lives in the House with their
  family**; about 30 House Fellows each [WCHS][SCL:Cook].
* **Most students in corridor singles and doubles with shared bathrooms; a limited number of suites, mostly
  five-person** (Becker: 45 five-person suites with their own bathroom and common space; Cook: 16 five- to seven-person
  suites) [WCHS][SCL:Becker][SCL:Cook]. Triples and quads only in the Gothics [SCL:Cook].
* Room: XL twin, closet + bureau (or wardrobe/bureau), desk + chair, **desk lamp**, carpet. **Becker House rooms have
  air conditioning; Cook House rooms do not** [SCL:Becker][SCL:Cook].
* Game: base room `westhouse` (single 3.3 × 3.6 × 2.7 m, window on the side wall; unverified dims). Floor `house`:
  corridor, gang bathroom, house lounge, kitchen, study, and the House Professor-Dean's door.

## West Campus — the Gothics

Baker Tower (3004T, 1913, Cook), North Baker (3004N, 1915, Cook), South Baker (3004S, 1915, Rose), Founders (3005,
1914, Rose), Boldt Hall (3006H, 1921, Cook; Language House), Boldt Tower (3006T, 1928, Cook), Lyon (3011, 1928, Rose),
McFaddin (3012, 1928, Bethe), Mennen (3014, 1931, Rose).
* Collegiate Gothic by Day & Klauder, local bluestone trimmed with Indiana limestone, built 1913–31 [WP-W].
* Singles, doubles, triples and quads **along hallways with shared bathrooms**; all have lounge spaces, some their own
  laundry [SCL:Cook]. Some Gothic suites have their own showers (South Baker) [SUN-G].
* Rooms differ in shape from one entry to the next (old building; residents' reports) **(unverified)**.
* Game: `gothic` single (3.2 × 3.6 × 3.1 m) for Baker Tower, North/South Baker and Founders; `gothic_double`
  (3.8 × 4.9 × 3.0 m) for Boldt, Lyon, McFaddin, Mennen — hardwood floors, plaster, steam radiators, leaded casements
  **(finishes and sizes unverified; Cornell's boilerplate lists carpet)**. Floor `gothic`: corridor, bath, entry lounge.

## South Campus / Collegetown

### Cascadilla Hall (3001) — `cascadilla_single`, floor `cascadilla`
* Built 1864–66; Cornell's first residence hall from June 1869 [SCL:Cascadilla]. 366 upper-level and transfer
  residents. **Single and double rooms along a corridor**, floors mixed; lounges, study areas, a kitchen, a piano room,
  laundry; the Service Center for all Collegetown residence halls; no air conditioning [SCL:Cascadilla].
* Room: XL twin, closet + bureau, desk + chair, carpet; photos show single rooms with "twin bed, desk, chair, lamp,
  dresser, and window" [SCL:Cascadilla].
* Game: single 3.0 × 4.2 m with a **3.5 m ceiling and tall double-hung window (unverified heights)**, radiators; floor
  corridor 3.5 m high.

### Sheldon Court (3090) — `sheldon_single`, floor `sheldon`
* Corridor-style [CFG]. Game: single 2.9 × 4.0 × 2.9 m **(unverified)**.

### Ithaca Hall, 109 Dryden — **not found**
* No Cornell residence by these names could be found on scl.cornell.edu or in the Sun (searched Nov 2026). Cornell's
  Collegetown halls are Cascadilla, Sheldon Court, 112 Edgemoor, 109 McGraw and **301 College Avenue** (apartment-style,
  kitchenette with fridge and microwave, no stove [LIC][CFG]; opened for 2026–27 [Cornell Sun 2026-09]). Not modelled.
* Re-checked 2026-11-29 (web search for "Ithaca Hall" and "109 Dryden" restricted to Cornell sources): still nothing.
  The near matches are **109 McGraw Place** (a 1965 former fraternity house used as an upper-level/transfer residence
  hall next to West Campus, home of the Cornell Food Pantry; **closed for 2026–27**) [SCL:109 McGraw Place] and
  **301 College Avenue** (26 apartments, studios to six-bedroom units) [SCL:301 College Avenue]. If the user meant one
  of these, it can be added as a hall with an apartment-style floor; the facts above are sourced, the layout is not.

### Hasbrouck Apartments (graduate)
* Furnished, apart from a few units [LIC]. Single-student bedrooms: extra-long single bed, nightstand, desk + chair,
  chest of drawers, bookshelf. Studios: fridge and stove, XL single, two-seat sofa, end tables, coffee table, TV table,
  lamp, three-drawer dresser, dining table + 2 chairs. Family units: queen bed, five-drawer dresser, a second bedroom
  with a single (bunkable) bed. Window air conditioners allowed for a fee [LIC]. Not a player hall (graduate housing).

---

## What the game does with this

* **Your room** (`dorm.ts`): the hall's own room type — box, ceiling, windows, heater, floor/wall finish, and
  Cornell's furniture placed by `dormfurn.ts`: beds along the side walls with their heads at the window wall, desks
  under the window (in front of the heater) or at the foot of the beds, armoires or built-in closets and bureaus on the
  remaining walls, never in the door swing or the lane down the middle. The door says your room number (also used by
  the move-in sweep caption) and leads out to the corridor.
* **The floor** (`hallfloor.ts`, room `floor`; reached from the hall's entrance "Floors" sign and from your door):
  corridor (double-loaded, with bedroom doors), Low/High Rise unit with its cluster and cluster bathroom, Morrison /
  Ganędagǫ: suite, Mews pod with all-gender bathrooms, Townhouse apartment, Ecology House en-suite corridor; the right
  bathroom type; lounge, kitchen, study, laundry where that hall has them on a floor; the Skylounge, P-Space and Risley
  Theatre as `floor:sig`; CKB's bridge, the House Professor-Dean's door.
* **Fixtures follow the sources.** Cluster (Low/High Rise), suite (Morrison, Ganędagǫ:, LLC) and Mews pod bathrooms
  are single-user rooms with a sink, a toilet stall and a **shower stall** — Cornell describes showers, not tubs; only
  the Townhouse apartment bathroom has a tub **(unverified)**. Mews pods get single-user all-gender bathrooms, not a
  gang bath [WP-N, Loving House]. A floor lounge only gets a **piano** where the hall's sources list one (Dickson,
  RBG/Hu Shih/McClintock, Ujamaa, Cascadilla's piano room, Risley's Piano Room); a **fireplace** only in Balch, Low
  Rise and Risley lounges [SCL photos]. Ecology House has no floor bathroom: each room's en-suite is the box by the door.
* **Player photos.** Where players photographed a hall (CKB, Mews, McClintock) its room spec carries a `photo` block
  (`rooms.ts PhotoFit`): bulkhead, picture rail, dome wall lights, ladder-end beds, bare mattresses, hutches, sled
  chairs, MicroFridge, bins, thermostat, window transom and shade, the oak door with its grey plate (pieces in
  `dormfurn.ts`); CKB's floor carries a `fit` block (oak rail/base, downlights, door style, stair plate, strobes, glass
  end). Screenshots from each photo's viewpoint: `node scripts/qa/dorm_screens.cjs <base> --photo` →
  `docs/screens/dorm-photo-*.png`. Halls without photos keep their previous furniture — the ladder-end bed and sled chair
  are **not** assumed campus-wide.
* **Saved layouts.** Layouts are still saved per template (`layout.t`, `public.dorm_rooms.template` — no DB change).
  `sanitizeLayout` checks coordinates against the template's *envelope* (the largest room of that template), so every
  existing save still validates. On entry, `DecorLayer.fit` keeps each piece where it is if it fits, otherwise clamps
  it inside the walls and nudges it on the 0.25 m grid (wall pieces along their wall; surface pieces onto a desk or
  bureau top), else puts it back in storage — and re-saves the fitted layout. Jameson's template changed from
  contemporary to mid-century; the player-photo refit changed the Mews box (3.4 × 4.6 → 3.1 × 4.9 m, door centred) and
  the CKB box (3.5 × 4.7 → 3.4 × 4.4 m) inside the unchanged contemporary envelope, so their saved layouts are fitted
  the same way (dorm_decorate.cjs seeds an old Mews layout); `halls.ts RETEMPLATED` carries a Jameson resident's old layout over to the new template.
  A DB migration is **not** needed; if one were wanted later, it would only add a nullable `room` column (room id) for
  analytics.
