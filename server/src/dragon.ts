import type { Client, Room } from "colyseus";
import { DRAGON_MAX_SHARED, parseDragonSeg, type DragonMsg, type DragonSeg } from "../../shared/dragon.js";

/**
 * Dragon Day segment relay (docs/SPECS.md §12). A client sends `dragon_seg {p, c}` (the segment it built at
 * Rand/Milstein); the server validates it, keeps one per player (by session) up to DRAGON_MAX_SHARED, and broadcasts
 * the list so every parade dragon in the room wears the same community segments. `dragon_list` asks for the list.
 * In-memory only: purely cosmetic, no payouts, nothing to farm.
 */
export class DragonBoard {
  private segs = new Map<string, DragonSeg>(); // session id → design (Map keeps insertion order)
  private last = new Map<string, number>();

  constructor(private room: Room) {
    room.onMessage("dragon_seg", (c: Client, m: unknown) => this.onSeg(c, m));
    room.onMessage("dragon_list", (c: Client) => c.send("dragon", this.msg()));
  }

  private msg(): DragonMsg { return { k: "segs", segs: [...this.segs.values()] }; }

  private onSeg(c: Client, m: unknown) {
    const now = Date.now();
    if (now - (this.last.get(c.sessionId) ?? 0) < 3000) return; // rate limit
    this.last.set(c.sessionId, now);
    const seg = parseDragonSeg(m);
    if (!seg) return;
    this.segs.delete(c.sessionId);
    this.segs.set(c.sessionId, seg);
    while (this.segs.size > DRAGON_MAX_SHARED) this.segs.delete(this.segs.keys().next().value as string);
    this.room.broadcast("dragon", this.msg());
  }

  /** Segments stay on the dragon after a player leaves (it's their contribution); only the rate-limit entry goes. */
  leave(id: string) { this.last.delete(id); }
}
