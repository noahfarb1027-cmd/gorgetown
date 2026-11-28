/**
 * Connected buildings (data/connections.json, docs/CONNECTIONS.md) and real entrances.
 *
 * - LINKS: doors between the interiors of physically joined buildings. A link exit's `to` is "@<fac>:<room>|from=<fac>";
 *   the host (main.ts goRoom) switches building and enters that room; interiors/index.ts spawns the player at the
 *   door that leads back to where they came from.
 * - MAIN: the building's sourced main door (world x, z): where you come out after arriving through a link.
 * - ENTRANCES: which interior room / spawn a given real door leads to (entering from the Arts Quad vs the rear).
 * Coordinates are game metres (x east, z south), copied from connections.json (GIS door / shared-wall points).
 */
export interface Link { to: string; room: string; label: string; door: string }
/** Key: "<fac>:<room id>" of the room carrying the door ("entry" = a spec building's entrance room). */
export const LINKS: Record<string, Link[]> = {
  // 1 Goldwin Smith ↔ Klarman: Goldwin Smith's old rear (east) wall now stands inside Klarman's atrium
  "2013:hall": [{ to: "2013A", room: "atrium", label: "Through to Klarman Hall atrium", door: "Klarman Hall" }],
  "2013A:atrium": [{ to: "2013", room: "hall", label: "Through to Goldwin Smith Hall", door: "Goldwin Smith Hall" }],
  // 2 Olin ↔ Kroch (underground; Kroch's only way in)
  "2047:lobby": [{ to: "2047A", room: "entry", label: "Down to Kroch Library", door: "Kroch Library ↓" }],
  "2047A:entry": [{ to: "2047", room: "lobby", label: "Up to Olin Library", door: "Olin Library ↑" }],
  // 3 Sibley ↔ Milstein ↔ Rand on floor 2
  "2004:entry": [{ to: "3802", room: "entry", label: "Floor 2 · through to Milstein Hall", door: "Milstein Hall" }],
  "3802:entry": [{ to: "2004", room: "entry", label: "Floor 2 · through to Sibley Hall", door: "Sibley Hall" }, { to: "2017", room: "entry", label: "Floor 2 · through to Rand Hall", door: "Rand Hall" }],
  "2017:entry": [{ to: "3802", room: "entry", label: "Floor 2 · through to Milstein Hall", door: "Milstein Hall" }],
  // 4/5 Duffield atrium ↔ Upson, Phillips (the engineering indoor street)
  "2000:atrium": [{ to: "2045", room: "entry", label: "Through to Upson Hall", door: "Upson Hall" }, { to: "2039H", room: "entry", label: "Through to Phillips Hall", door: "Phillips Hall" }],
  "2045:entry": [{ to: "2000", room: "atrium", label: "Through to Duffield atrium", door: "Duffield Hall" }],
  "2039H:entry": [{ to: "2000", room: "atrium", label: "Through to Duffield atrium", door: "Duffield Hall" }],
  // 6/7 Physical Sciences ↔ Clark ↔ Baker (atria), Clark ↔ Rockefeller
  "2076:entry": [{ to: "2082", room: "entry", label: "Clark Atrium · through to Clark Hall", door: "Clark Hall" }, { to: "2019", room: "entry", label: "Baker Atrium · through to Baker Lab", door: "Baker Laboratory" }],
  "2082:entry": [{ to: "2076", room: "entry", label: "Through to the Physical Sciences atria", door: "Physical Sciences" }, { to: "2014", room: "entry", label: "Through to Rockefeller Hall", door: "Rockefeller Hall" }],
  "2019:entry": [{ to: "2076", room: "entry", label: "Through to the Physical Sciences atria", door: "Physical Sciences" }],
  "2014:entry": [{ to: "2082", room: "entry", label: "Through to Clark Hall", door: "Clark Hall" }],
  // 8 Teagle ↔ Barton (tunnel)
  "2611:entry": [{ to: "1001", room: "hall", label: "Tunnel to Barton Hall", door: "Tunnel · Barton Hall" }],
  "1001:hall": [{ to: "2611", room: "entry", label: "Tunnel to Teagle Hall", door: "Tunnel · Teagle Hall" }],
  // 9 Statler Hall ↔ Statler Hotel
  "2033:lobby": [{ to: "2033A", room: "entry", label: "Through to The Statler Hotel", door: "The Statler Hotel" }],
  "2033A:entry": [{ to: "2033", room: "lobby", label: "Through to Statler Hall", door: "Statler Hall" }],
  // 10 Kennedy ↔ Roberts
  "1080S:entry": [{ to: "1080N", room: "entry", label: "Through to Roberts Hall", door: "Roberts Hall" }],
  "1080N:entry": [{ to: "1080S", room: "entry", label: "Through to Kennedy Hall", door: "Kennedy Hall" }],
  // 13 Lynah ↔ Bartels
  "2613:rink": [{ to: "2631", room: "entry", label: "Corridor to Bartels Hall", door: "Bartels Hall" }],
  "2631:entry": [{ to: "2613", room: "rink", label: "Corridor to Lynah Rink", door: "Lynah Rink" }],
  // 13b Mann Library ↔ Plant Science: the breezeway off the Mann lobby (book drop in it); connections.json, medium
  "1027:reading": [{ to: "1022", room: "entry", label: "Breezeway to Plant Science", door: "Plant Science Building" }],
  "1022:entry": [{ to: "1027", room: "reading", label: "Breezeway to Mann Library", door: "Mann Library" }],
  // 14 Kimball ↔ Tang (formerly Thurston) ↔ Bard: one connected complex on the Engineering Quad's south side (high)
  // Kimball was built as the eastern pavilion of the 1951 Thurston block, so its door is in Tang's spec room r2, the
  // "Original Thurston tall-window hall" (also the lobby's second door slot is boxed in by the lobby layout)
  "2037T:entry": [{ to: "2070", room: "entry", label: "Through to Bard Hall", door: "Bard Hall" }],
  "2037T:r2": [{ to: "2037K", room: "entry", label: "Through to Kimball Hall", door: "Kimball Hall" }],
  "2070:entry": [{ to: "2037T", room: "entry", label: "Through to Tang Hall", door: "Tang Hall" }],
  "2037K:entry": [{ to: "2037T", room: "r2", label: "Through to Tang Hall", door: "Tang Hall" }],
};
export const linkId = (l: Link, from: string) => `@${l.to}:${l.room}|from=${from}`;

/** Sourced main door of each linked building (where "Exit to campus" leads after arriving through a link). */
export const MAIN: Record<string, [number, number]> = {
  "2013": [29.07, -225.7], "2013A": [90.68, -232.8], "2047": [-58.77, -101.23], "2047A": [22.98, -103.24],
  "2004": [-10.47, -424.72], "3802": [71, -464.23], "2017": [88.55, -451.48], "2000": [127.63, 223.53], "2045": [79.41, 334.12],
  "2039H": [141.43, 218.72], "2076": [210.53, -284.92], "2082": [208.33, -272.28], "2019": [158.03, -379.83], "2014": [171.69, -213.34], "2033": [127.32, 150.34],
  "2020": [-108.45, 28.05],
  // GIS primary public doors (connections.json entrances): Mann's Ag Quad door, Plant Science's east door by Mann,
  // Tang's NW quad door, Bard's narrow N quad end, Kimball's N quad door
  "1027": [608.13, -187.71], "1022": [618.71, -154.6], "2037T": [8.57, 309.59], "2070": [-7.35, 320.75], "2037K": [54.85, 319.06],
};

/**
 * Real entrances that lead somewhere other than the default room / spawn. `room` (optional) = the room entered,
 * `variant` = a spawn variant the room builder understands. The nearest entry within 14 m of the door used wins.
 */
export interface Entrance { x: number; z: number; room?: string; variant?: string; label: string }
export const ENTRANCES: Record<string, Entrance[]> = {
  // Goldwin Smith: Arts Quad portico (W) → entrance hall; N (towards Lincoln) and S (towards Day Hall) accessible doors → corridor ends
  "2013": [
    { x: 29, z: -231, label: "Arts Quad portico" },
    { x: 45, z: -171, room: "hall", variant: "s", label: "south doors (towards Day Hall)" },
    { x: 47, z: -288.7, room: "hall", variant: "n", label: "north doors (towards Lincoln Hall)" },
  ],
  // Willard Straight: the Ho Plaza main door (GIS flags it service; it is the principal entrance, 4th floor lobby)
  // and the west doors (lower floors, towards the slope) both open into the main lobby / Memorial Room route
  "2020": [
    { x: -108.45, z: 28.05, label: "Ho Plaza main entrance" },
    { x: -154.8, z: 39.5, room: "memorial", label: "west doors (Libe Slope side)" },
  ],
  // Olin: west plaza door → first floor; the east (Stimson-side, 2047A-1) door → the same floor by the Kroch stair
  "2047": [
    { x: -58.77, z: -101.23, label: "west plaza door" },
    { x: 22.98, z: -103.24, room: "lobby", variant: "e", label: "east door" },
  ],
};
