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
    emote: t.string(),
  },
  "Player",
);
