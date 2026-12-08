/**
 * Move-in day orientation (docs/STORY.md §3a): Story Mode's locked opening, one thing at a time. It is a virtual quest
 * (never in CHAPTERS, never claimed on the server): its objectives are the orientation steps, its progress lives in
 * the save's prog[TUT_ID] like any quest's, and S.available() returns only it while `tut === "orient"`. After it,
 * the real first quests (Move-In Day → Unpack) run with the rest of the game still gated, then campus opens.
 * Maya, your RA, runs it in the fiction: you've just got out of the car on North Campus.
 */
import type { Obj, Quest, TutId } from "../types";
import { F } from "./kit";

export const TUT_ID = "tut_orient";
/** the lawn by the move-in carts, between Mary Donlon Hall and Robert Purcell Community Center */
export const TUT_SPOT = { x: 522, z: -936, r: 5, name: "the move-in carts" };
/** the soft boundary of the North Campus steps: a gentle nudge past R, a walk-back beyond R + 45 */
export const TUT_AREA = { x: 522, z: -936, r: 120 };
export const TUT_DOOR = F.rpcc;
export const TUT_ACT = "dairy_scoop";

const t = (id: TutId, title: string, via?: Obj): Obj => ({ k: "tut", id, t: title, ...(via ? { via } : {}) });
const play: Obj = { k: "play", key: TUT_ACT, t: "Serve cones at the Dairy Bar (any score counts)" };

export const TUT_QUEST: Quest = {
  id: TUT_ID, title: "Move-In Orientation", from: "maya", sms: "", reward: { pts: 0, track: "dorm", bux: 0 },
  objs: [
    t("move", "Walk a few steps"),
    t("look", "Look around"),
    t("run", "Hustle: run"),
    t("jump", "Jump"),
    { k: "go", at: TUT_SPOT, t: "Follow the pin to the move-in carts" },
    { k: "talk", npc: "maya", at: TUT_SPOT, t: "Say hi to Maya, your RA", lines: [
      "You made it! I'm Maya — junior, Biology, and your RA this year. Welcome to North Campus.",
      "Rule one of move-in day: keys first. The housing desk is inside Robert Purcell Community Center — everyone says RPCC.",
      "Walk in through the doors right there. I'll text you once you've got them.",
    ] },
    { k: "enter", fac: [TUT_DOOR], t: "Walk into RPCC for your keys" },
    t("travel", "Travel to the Dairy Bar", play),
    play,
  ],
};

/** After the orientation, Move-In Day's text picks up where Maya left off (she's already said hi). */
export const TUT_SMS: Record<string, string> = {
  y1f_movein: "Keys ✓ Dairy Bar shift ✓ 🍦 You're basically an RA now. Last thing: tell me where you're living — the cart drops your boxes at the door.",
};

/**
 * What each objective index belongs to, for "Orientation · 3 of 7". Groups 6–7 are the room and campus opening.
 * No Phone / Inbox / map chores (A10): Maya's keys text says where they are as they unlock (engine onObjStart).
 */
export const TUT_GROUPS = ["Controls", "Waypoint", "Interact", "Fast travel", "Activity", "Your room", "Campus opens"] as const;
/** the "Your room" group (stage "home") */
export const TUT_ROOM_GROUP = 5;
const GROUP_OF = [0, 0, 0, 0, 1, 2, 2, 3, 4];
export const tutGroup = (o: number) => GROUP_OF[Math.max(0, Math.min(GROUP_OF.length - 1, o))];
/** Saves from before A10 (13 steps: text, phone, inbox, map sat between "enter" and "travel"): old index → new. */
export const tutMigrate = (o: number) => (o <= 6 ? o : o <= 11 ? 7 : 8);
export const tutIndex = (id: TutId) => TUT_QUEST.objs.findIndex((o) => o.k === "tut" && o.id === id);
