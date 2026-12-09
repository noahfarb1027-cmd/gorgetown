import { schema, t } from "@colyseus/schema";

/** A player avatar as broadcast to everyone in a room (campus or dorm). */
export const Player = schema(
  {
    name: t.string(),
    guest: t.boolean(),
    look: t.string(), // JSON-encoded Look
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    ry: t.float32(),
    a: t.uint8(),
    s: t.uint8(), // Avatar v3 animation state (MoveMsg.s); 0 from older clients
    vy: t.int8(), // vertical speed × 4 while in the air (MoveMsg.v)
    emote: t.string(),
    t: t.uint16(), // the sender's ms clock & 0xffff at this position (MoveMsg.t): remotes interpolate on it (B1)
  },
  "Player",
);
