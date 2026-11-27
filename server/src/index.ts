import { defineServer, defineRoom } from "colyseus";
import { CampusRoom } from "./CampusRoom.js";
import { NET } from "../../shared/config.js";

const server = defineServer({
  rooms: {
    [NET.roomName]: defineRoom(CampusRoom),
  },
});

const port = Number(process.env.PORT ?? 2567);
server.listen(port).then(() => console.log(`Gorge Town server on :${port}`));
