// 5 · The Chimes minigame in McGraw Tower's playing cabin, played by the game's own bot (chimes.ts run.autoplay: every
// lever pulled on its note) on Normal: Westminster Quarters with the score, combo and judgements on screen.
const until = async (K, test, max = 900) => { for (let i = 0; i < max; i++) { if (await K.ev(test)) return true; await K.L.frame(K.page, 1 / 30, { render: i % 6 === 5 }); } return false; };
module.exports = {
  date: "2026-10-15", hour: 16,
  ls: { gt_chimes_played: "1" },
  indoor: true, // a stage scene: the world camera is not drawn
  seconds: 14,
  poster: 8,
  caps: (fmt) => [],
  async setup(K) {
    await K.ev(() => window.__gtClip.game.bot("chimes"));
    await K.ev(() => { window.__gt.play("chimes"); });
    if (!(await until(K, () => !!document.querySelector(".ga-intro")))) throw new Error("no intro card");
    await K.press("Enter");
    if (!(await until(K, () => !!document.querySelector(".ch-pick") && window.__clipRun))) throw new Error("no chimes stage");
    await K.sim(0.5);
    await K.press("Digit2"); // Normal: every note, full tempo
    // through the unscored warm-up to the first scored tune
    if (!(await until(K, () => /Westminster/.test(document.querySelector(".ch-t")?.textContent ?? ""), 2400))) throw new Error("no Westminster");
    await K.sim(0.6, { every: 2 });
    await K.keep(".ga");
    await K.ev((V) => { const s = document.createElement("style"); s.textContent = `.ga-bar, .ga-btns, .fx-coach { visibility: hidden !important; } .ch-tl { zoom: 2; } .ch-card { zoom: 2.2; } .ch-next { zoom: 1.6; } ${V ? ".ch-tl { top: 210px !important; } .ch-card { top: 200px !important; }" : ""}`; document.head.appendChild(s); }, K.V);
  },
  async record(K, total) { while (K.t * 30 < total) await K.rec(); },
};
