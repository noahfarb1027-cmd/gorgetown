/**
 * Where you've been in this Story save (P0.4, owner decision 1: "limit Travel so walking matters"). The tracker's
 * Travel only goes to places you've reached yourself — walking, hustling, the scooter, a bus: anything but a
 * teleport. Kept as 20 m ground cells in the story save (`walked`), so it follows the save (this device for a guest,
 * the account's story save when signed in: story/account.ts). A target counts as reached once you've stood within
 * ~45 m of it. Saves from before this rule start from the quest places they already visited (`seen`).
 */
export const CELL = 20;
/** How close (m) you must have been to a target for Travel to go there. */
export const REACH_R = 45;
const MAX = 6000; // ≈ 240 ha of campus walked; the oldest cells drop off past that (keeps the save small)
const key = (cx: number, cz: number) => (cx + 2000) * 4000 + (cz + 2000);

export class Reach {
  private set = new Set<number>();
  constructor(public arr: number[]) { for (const k of arr) this.set.add(k); }
  /** Mark the cell under x/z; true when it's new. */
  add(x: number, z: number): boolean {
    const k = key(Math.round(x / CELL), Math.round(z / CELL));
    if (this.set.has(k)) return false;
    this.set.add(k); this.arr.push(k);
    if (this.arr.length > MAX) this.set.delete(this.arr.shift()!);
    return true;
  }
  /** Been within ~r m of x/z (cell centres within r + half a cell). */
  near(x: number, z: number, r = REACH_R): boolean {
    const cx = Math.round(x / CELL), cz = Math.round(z / CELL), n = Math.ceil(r / CELL), lim = r + CELL / 2;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      if (!this.set.has(key(cx + i, cz + j))) continue;
      if (Math.hypot((cx + i) * CELL - x, (cz + j) * CELL - z) <= lim) return true;
    }
    return false;
  }
  get size() { return this.set.size; }
}

/** Cells for an older save's visited quest places (state.ts load). */
export function seedFrom(seen: { x: number; z: number }[]): number[] {
  const r = new Reach([]); for (const p of seen) r.add(p.x, p.z); return r.arr;
}
