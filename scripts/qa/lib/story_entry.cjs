// Into Story Mode on a fresh device save, through whatever the landing / intro offers (as scripts/qa/destinations.cjs):
// "Are you at Cornell?" Yes → Story Mode, the creator, the intro, the title cards, the dorm picker, the orientation
// (skipped through the dev hook after a few tries). Resolves true once the orientation is done and interiors are ready.
//   const enterStory = require("./lib/story_entry.cjs"); await enterStory(page, { log: true })
module.exports = async function enterStory(p, { log = false, tries = 160 } = {}) {
  const S = (f, a) => p.evaluate(f, a);
  const wait = (ms) => p.waitForTimeout(ms);
  const click = (q) => S((q) => { const e = [...document.querySelectorAll(q)].find((e) => e.getClientRects().length); if (e) e.click(); return !!e; }, q).catch(() => false);
  let lastSt = null, tutTries = 0;
  for (let i = 0; i < tries; i++) {
    const st = await S(() => {
      const D = window.__gt?.extras?.story?.dev;
      const vis = (q) => [...document.querySelectorAll(q)].some((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
      if (D && D.state().tut === "done" && !vis(".sy-scrim, .sy-cine, .sy-sweep, .sy-title, .sy-intro, .gt-creator, .sy-card input")) return "in";
      if (vis(".sy-card input")) return "dorm";
      for (const q of ["button#yes", "button#story", ".gt-creator [data-a=done]", ".sy-intro [data-a=go]", ".sy-cine-skip", ".sy-scrim [data-a=yes]", ".sy-title", ".sy-tut [data-skiptut]", ".sy-popwrap [data-a=ok]", ".sy-dlg .sy-more button", ".sy-dlg [data-o]"])
        if (vis(q)) return q;
      return D ? `(tut ${D.state().tut})` : "";
    }).catch(() => "");
    if (st === "in") break;
    const real = st && !st.startsWith("(");
    if (log && st !== lastSt) { console.log(`  entry: ${st || "(waiting)"}`); lastSt = st; }
    if (st === ".sy-tut [data-skiptut]" && ++tutTries > 3) { await S(async () => { const D = window.__gt.extras.story.dev; if (D.state().tut !== "done") await D.skipTut(); }).catch(() => {}); await wait(1500); continue; }
    if (st === "dorm") { await p.fill(".sy-card input", "dickson").catch(() => {}); await wait(300); await p.press(".sy-card input", "Enter").catch(() => {}); }
    else if (real) await click(st);
    await wait(real ? 700 : 1500);
  }
  return p.waitForFunction(() => window.__gt?.extras?.story?.dev?.state().tut === "done" && window.__gt.hasInteriors(), null, { timeout: 120000 }).then(() => true).catch(() => false);
};
