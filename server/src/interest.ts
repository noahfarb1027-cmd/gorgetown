/**
 * Interest management (docs/GAME-IMPROVEMENT-PLAN.md B2): each campus client is sent only the players near it.
 *
 * `players` is a `.view()` map, so an entry reaches a client only once its StateView holds it (Colyseus 0.18 /
 * @colyseus/schema 5 StateView). Every INTEREST.everyMs the room buckets players into a grid of INTEREST.cell-metre
 * cells and, per client, adds the players within `enter` metres and removes those beyond `leave` (the gap is
 * hysteresis, so someone on the edge doesn't flicker). Removing an entry from a view sends the client a DELETE:
 * net.ts then drops that avatar and its name tag, and a fresh one is made when the player comes back in range.
 *
 * Everyone still knows who is online: the public `roster` map holds each player's name, mode and position rounded to
 * a metre, refreshed once a second (the live count, the phone's Friends list and the map dots read it).
 *
 * GT_INTEREST=0 turns it off: everyone is sent everyone, as before (and no roster: clients count the players map).
 */
export const INTEREST = {
  enabled: process.env.GT_INTEREST !== "0",
  /** Grid cell size (m). */
  cell: 80,
  /** A player is sent once within this distance (m)… */
  enter: 160,
  /** …and stops being sent beyond this one (m). */
  leave: 200,
  /** How often views are recomputed (ms). */
  everyMs: 200,
  /** How often roster positions are refreshed (ms). */
  rosterMs: 1000,
} as const;

export interface XZ { x: number; z: number }

const key = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);

/** A uniform grid over player positions, rebuilt each pass; reuses its bucket arrays. */
export class InterestGrid {
  private cells = new Map<number, string[]>();
  private pool: string[][] = [];
  constructor(private cell = INTEREST.cell) {}

  build(players: { forEach(cb: (p: XZ, id: string) => void): void }) {
    for (const arr of this.cells.values()) { arr.length = 0; this.pool.push(arr); }
    this.cells.clear();
    players.forEach((p, id) => {
      const k = key(Math.floor(p.x / this.cell), Math.floor(p.z / this.cell));
      let arr = this.cells.get(k);
      if (!arr) { arr = this.pool.pop() ?? []; this.cells.set(k, arr); }
      arr.push(id);
    });
  }

  /**
   * Bring `vis` (the ids viewer `self` at `p` is sent) up to date: add players within `enter`, drop those beyond
   * `leave` or gone. `get` looks a player up; `add` / `remove` are called for each change.
   */
  update(self: string, p: XZ, vis: Set<string>, get: (id: string) => XZ | undefined,
    add: (id: string) => void, remove: (id: string) => void, enter = INTEREST.enter, leave = INTEREST.leave) {
    const r = Math.ceil(enter / this.cell), cx = Math.floor(p.x / this.cell), cz = Math.floor(p.z / this.cell), e2 = enter * enter;
    for (let i = cx - r; i <= cx + r; i++) for (let j = cz - r; j <= cz + r; j++) {
      const arr = this.cells.get(key(i, j)); if (!arr) continue;
      for (const id of arr) {
        if (id === self || vis.has(id)) continue;
        const q = get(id)!, dx = q.x - p.x, dz = q.z - p.z;
        if (dx * dx + dz * dz <= e2) { vis.add(id); add(id); }
      }
    }
    const l2 = leave * leave;
    for (const id of vis) {
      const q = get(id);
      if (!q) { vis.delete(id); continue; } // left the room: its entry is gone for everyone already
      const dx = q.x - p.x, dz = q.z - p.z;
      if (dx * dx + dz * dz > l2) { vis.delete(id); remove(id); }
    }
  }
}
