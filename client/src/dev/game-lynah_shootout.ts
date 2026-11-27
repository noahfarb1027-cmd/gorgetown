// Stub harness page for lynah_shootout: /dev/game-lynah_shootout.html (?auto=1 ?seed=N ?touch=1 ?speed=4 ?fps=1)
import lynah, { __bot } from "../activities/games/lynah_shootout";
import { harness } from "./game-stir_fry";
harness(lynah, (dt) => __bot(dt));
