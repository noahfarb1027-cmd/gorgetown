import { defineServer, defineRoom } from "colyseus";
import { CampusRoom } from "./CampusRoom.js";
import { NET } from "../../shared/config.js";
import { DORM } from "../../shared/dorm.js";
import { DormRoom } from "./dorm.js";

const server = defineServer({
  rooms: {
    [NET.roomName]: defineRoom(CampusRoom),
    [DORM.roomName]: defineRoom(DormRoom), // private, invitation-only; room id = owner id (SPECS §10)
  },
});

const port = Number(process.env.PORT ?? 2567);
server.listen(port).then(() => console.log(`Gorge Town server on :${port}`));
