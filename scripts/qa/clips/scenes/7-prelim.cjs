// 7 · The Prelim in Barton Hall (prelim.ts): one well-known Cornell question from the real bank (the McGraw Tower
// steps), answered right, and the reveal (right answer, points, source) held to the end card. The bank is served as
// shipped except that the picked questions sort first (their `level`), so the draw puts them up front.
const fs = require("fs"), path = require("path");
const PICK = ["How many steps do you climb to reach the chimes at the top of McGraw Tower?", "What is the title of Cornell's alma mater?", "Where on campus is Slope Day held?"];
const until = async (K, test, max = 900) => { for (let i = 0; i < max; i++) { if (await K.ev(test)) return true; await K.L.frame(K.page, 1 / 30, { render: i % 6 === 5 }); } return false; };
module.exports = {
  date: "2026-10-15", hour: 15,
  indoor: true, // a stage scene: the world camera is not drawn
  seconds: 11,
  poster: 5.6,
  caps: () => [],
  async setup(K) {
    const bank = JSON.parse(fs.readFileSync(path.join(__dirname, "../../../../client/public/campus/trivia.json"), "utf8"));
    for (const q of bank.questions) { const i = PICK.indexOf(q.q); if (i >= 0) q.level = -30 + 10 * i; }
    if (bank.questions.filter((q) => PICK.includes(q.q)).length !== 3) throw new Error("questions not in the bank");
    // the hand-written pool narrowed to these three (the draw takes 9 hand-written, then the building-record ones)
    bank.questions = bank.questions.filter((q) => PICK.includes(q.q) || !q.curated);
    await K.page.route("**/campus/trivia.json", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(bank) }));
    await K.ev(() => window.__gtClip.game.bot("prelim")); // (no bot to play it: only to get hold of the run, __clipRun)
    await K.ev(() => { localStorage.removeItem("gt_prelim_seen"); window.__gt.play("prelim"); });
    if (!(await until(K, () => !!document.querySelector(".ga-intro")))) throw new Error("no intro card");
    await K.press("Enter");
    if (!(await until(K, () => window.__act && window.__act.i === 0 && document.querySelector(".pr-q")?.textContent))) throw new Error("no question");
    const q = await K.ev(() => document.querySelector(".pr-q").textContent);
    if (q !== PICK[0]) throw new Error(`first question is "${q}"`);
    await K.keep(".ga");
    await K.ev((V) => { const s = document.createElement("style"); s.textContent = `.ga-bar, .ga-btns, .fx-coach { visibility: hidden !important; } .pr-opts button { font-size: 1.3em !important; } .ga .pr-wrap { padding-bottom: 7vh; } .pr-card { zoom: ${V ? 1.5 : 1.7}; width: ${V ? 640 : 720}px; } .pr-top { zoom: ${V ? 1.6 : 1.5}; ${V ? "top: 210px !important;" : ""} } .ga .pr-wrap { padding-bottom: ${V ? 26 : 7}vh; }`; document.head.appendChild(s); }, K.V);
    await K.sim(0.3, { every: 1 });
    // after the answer the run's own clock stops 1 s in: the reveal stays up instead of moving to the next question
    await K.ev(() => { const r = window.__clipRun, up = r.update.bind(r); r.update = (dt) => up(window.__prHold != null && window.__gtClip.game.t > window.__prHold ? 0 : dt); });
  },
  async record(K, total) {
    // answer each question after a beat of "thinking": the right option (the game's own answer key, __act.answer)
    const at = [3.6];
    while (K.t * 30 < total) {
      const t = K.t;
      const k = at.findIndex((a) => t >= a && t < a + 1 / 30);
      if (k >= 0) {
        const ans = await K.ev(() => window.__act.answer);
        await K.page.keyboard.press(`Digit${ans + 1}`);
        await K.ev(() => { window.__prHold = window.__gtClip.game.t + 1.0; });
      }
      await K.rec();
    }
  },
};
