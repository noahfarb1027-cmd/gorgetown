#!/usr/bin/env node
// Story Mode bot (docs/STORY.md): plays the opening of Chapter 1 through the real UI on a fresh profile —
// creator → "Story" → move-in cinematic → chapter title card → type a dorm → Go to room → decorate 2 (dev hook,
// real save path) → floor meeting with Maya + Riley (NPC prompt + dialogue, each ending in a pick) → Convocation choice
// → the Swim Test as an activity objective (dev hook = the runner's onActivity path) → Phone → Story tab.
// v2: the move-in camera sweep (hall → doorway → room, < 8 s, skippable) and the guided unpack coach, a campus
// encounter (the Johnson Museum's fifth floor), the yearbook photos (Convocation) in Phone → Story → Record.
// v3 (docs/STORY.md §3, §5b): the creator once (no "Later"; the landing card chooses the mode), the story intro card (premise, Riley, choices
// that are remembered, how to leave / switch modes) before chapter 1, and the "This will be remembered" marker.
// GT_QA_DOCS=1 also writes docs/screens/story-sweep*.png, story-unpack-coach.png, story-yearbook-phone.png and
// story2-intro.png, story2-remember.png, story2-encounter-museum.png.
// Usage: node scripts/qa/story.cjs [baseUrl=http://localhost:4173]   (a frozen build; never the HMR dev server)
const { chromium } = require("playwright");
const base = process.argv[2] || "http://localhost:4173";
const { docsOn, DOCS_DIR } = require("./lib/docs.cjs"), DOCS = docsOn();
const out = process.env.GT_QA_OUT || "/tmp/claude-0/qa/story"; require("fs").mkdirSync(out, { recursive: true });
let shots = 0;
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1100, height: 700 } });
  p.setDefaultTimeout(120000); // a loaded shared box: clicks can wait a long time for the renderer
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|WebSocket|ERR_CONNECTION|net::/i.test(m.text())) console.log("[console.error]", m.text().slice(0, 200)); });
  const results = {}; const ok = (k, v) => { results[k] = !!v; console.log((v ? "✓ " : "✗ ") + k); };
  const maxShots = +(process.env.GT_QA_SHOTS ?? 10);
  const shot = async (name) => { if (shots >= maxShots) return; shots++; await p.screenshot({ path: `${out}/${String(shots).padStart(2, "0")}_${name}.png` }); };
  const S = (expr, arg) => p.evaluate(expr, arg);
  const cur = () => S(() => window.__gt.extras.story.dev.current());
  const waitCur = (pred, ms = 20000) => p.waitForFunction(pred, null, { timeout: ms, polling: 250 }).then(() => true).catch(() => false);
  const clickPrompt = async (re, ms = 15000) => {
    // a SHOWN prompt: a hidden one keeps its last text (hud.setPrompt(null) only hides it), so matching the text alone
    // passed on a hidden button and the click then waited for it to become visible
    const okp = await p.waitForFunction((r) => new RegExp(r, "i").test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), re, { timeout: ms }).then(() => true).catch(() => false);
    if (okp) await p.click(".gt-prompt", { timeout: 20000 }); return okp;
  };
  const finishDialogue = async (choose) => {
    await p.waitForSelector(".sy-dlg", { timeout: 60000 });
    for (let i = 0; i < 40; i++) { // a loaded box draws each line slowly
      if (!(await p.$(".sy-dlg"))) return true;
      // DOM clicks (no element handle to go stale while the card redraws between lines on a slow GPU)
      if (choose && (await p.evaluate((c) => { const o = document.querySelector(`.sy-dlg [data-o="${c}"]`); o?.click(); return !!o; }, choose))) { await p.waitForTimeout(400); continue; }
      await p.evaluate(() => document.querySelector(".sy-dlg .sy-more button")?.click());
      await p.waitForTimeout(350);
    }
    return !(await p.$(".sy-dlg"));
  };
  const docs = async (name) => { if (DOCS) await p.screenshot({ path: `${DOCS_DIR}/${name}.png` }); };
  const tpTo = async (t) => { await S((q) => window.__gt.tp(q.x, q.z), t); await p.waitForTimeout(1200); };
  // the orientation (scripts/qa/story_tutorial.cjs plays it): skip it here, then answer story text pop-ups as they come
  const skipTutorial = async () => {
    const sk = await p.waitForSelector(".sy-tut [data-skiptut]", { timeout: 60000 }).catch(() => null);
    if (sk) { await sk.click(); await p.waitForSelector(".sy-scrim [data-a=yes]", { timeout: 8000 }).then((e) => e.click()).catch(() => {}); }
    await p.evaluate(() => { window.__qaPop ||= setInterval(() => document.querySelector(".sy-popwrap [data-a=ok]")?.click(), 400); });
    return !!sk;
  };


  // fresh profile
  await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0", { timeout: 120000 });
  await S(() => { localStorage.clear(); });
  await p.reload({ timeout: 120000 });
  // the landing card: Story Mode (a QA build has no Supabase, so Story Mode runs without sign-in, saved on the device)
  await p.waitForSelector("button#yes", { timeout: 90000 }); await p.click("button#yes"); await p.click("button#story"); // "Are you at Cornell?" Yes → Story Mode
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras && window.__gt.extras.story, null, { timeout: 240000 }).then(() => true).catch(() => false));

  // 1. the creator, once (Story Mode: no "Later"; the landing card was the mode chooser)
  const creator = await p.waitForSelector(".gt-creator [data-a=done]", { timeout: 60000 }).catch(() => null);
  ok("avatar creator opens on a fresh profile, once (no 'Later')", creator && !(await p.locator('.gt-creator [data-a="skip"]').count()));
  await shot("creator_once");
  if (creator) await S(() => document.querySelector(".gt-creator [data-a=done]")?.click()); // a DOM click: no wait for "navigations" on a loaded box

  // 1b. the story intro card: premise, Riley, choices that matter, how to leave / switch modes
  const intro = await p.waitForSelector(".sy-intro", { timeout: 60000 }).catch(() => null);
  const introText = intro ? await intro.innerText() : "";
  ok("story intro card before chapter 1", intro);
  ok(`intro sets the premise (first-year, Riley, choices remembered)`, /first-year/.test(introText) && /Riley — your roommate/.test(introText) && /This will be remembered/.test(introText));
  ok(`intro explains how to take a break, leave and switch modes`, /Settings → Play → Switch to open world/.test(introText) && /Continue Story/.test(introText) && /Not now — back to the title/.test(introText));
  await shot("story_intro"); await docs("story2-intro");
  if (intro) await S(() => document.querySelector(".sy-intro [data-a=go]")?.click());

  // 2. move-in cinematic (letterbox captions over the live world) → chapter title card
  const cine = await p.waitForSelector(".sy-cine", { timeout: 60000 }).catch(() => null);
  ok("move-in cinematic plays", cine);
  await p.waitForTimeout(2500); await shot("cinematic");
  const atNorth = await S(() => { const P = window.__gt.player.pos; return Math.hypot(P.x - 500, P.z + 905) < 30; });
  ok("player placed on North Campus for move-in", atNorth);
  if (cine) await p.click(".sy-cine-skip", { timeout: 3000 }).catch(() => {}); // it may have finished on its own
  const title = await p.waitForSelector(".sy-title", { timeout: 60000 }).catch(() => null);
  ok(`chapter title card (${title ? (await title.innerText()).split("\n").slice(0, 2).join(" / ") : "—"})`, title && /Welcome to the Hill/.test(await title.innerText()));
  await shot("title_card");
  if (title) await title.click({ timeout: 3000 }).catch(() => {}); // auto-dismisses after 9 s
  ok("orientation starts with a visible Skip tutorial (skipped here)", await skipTutorial());

  // 3. dorm picker: type a hall (fuzzy) → Enter
  const inp = await p.waitForSelector(".sy-card input", { timeout: 60000 }).catch(() => null);
  ok("dorm picker opens (type / pick / random)", inp);
  if (inp) { await inp.fill("mcfaddin"); await p.waitForTimeout(300); }
  const wrongHint = await S(() => document.querySelector(".sy-card [data-hint]")?.textContent ?? "");
  ok(`typing a West hall explains first-years live on North ("${wrongHint.slice(0, 60)}…")`, /later years|North/.test(wrongHint));
  if (inp) { await inp.fill("dickson"); await p.waitForTimeout(300); }
  await shot("dorm_picker");
  if (DOCS) await S(() => window.__gt.extras.story.dev.cinePause(true)); // docs: hold the first pose
  if (inp) await inp.press("Enter");
  // move-in sweep: letterboxed camera over the actual hall → its doorway → into your room
  const sweep = await p.waitForSelector(".sy-sweep", { timeout: 60000 }).catch(() => null);
  const sweepT0 = Date.now();
  ok("move-in camera sweep starts after picking the hall", sweep);
  // docs screenshots: hold the pose while the (slow, SwiftShader) screenshot is taken, then let the shot continue
  if (DOCS) { await p.waitForTimeout(4000); await docs("story-sweep-hall"); await S(() => window.__gt.extras.story.dev.cineNext()); } // still paused: the swoop starts held
  await p.waitForFunction(() => /Room \d/.test(document.querySelector(".sy-sweep .sy-cine-t")?.textContent ?? ""), null, { timeout: 60000, polling: 50 }).catch(() => {});
  if (DOCS) { await S(() => { window.__gt.extras.story.dev.cinePause(true); window.__gt.extras.story.dev.cineSeek(0.92); }); await p.waitForTimeout(4000); await docs("story-sweep-door"); await S(() => window.__gt.extras.story.dev.cinePause(false)); }
  const swept = await p.waitForFunction(() => !document.querySelector(".sy-sweep"), null, { timeout: 60000, polling: 200 }).then(() => true).catch(() => false);
  const sweepS = (Date.now() - sweepT0) / 1000;
  const inRoom = await waitCur(() => window.__gt.inside()?.fac === "3018" && window.__gt.extras.story.dev.current()?.obj?.k === "decorate", 20000);
  const sm = await S(() => window.__gt.extras.story.dev.sweepMs());
  // designed length ≤ 8 s (shots run on wall-clock time; SwiftShader's ~1 fps frames are capped at 1 s each, so allow slack here)
  ok(`sweep ends in your own room (${(sm?.planned / 1000).toFixed(1)} s of shots; measured ${(sm?.shots / 1000).toFixed(1)} s + room load ${(sm?.roomLoad / 1000).toFixed(1)} s on this GPU)`, swept && inRoom && sm && sm.planned <= 8000 && (DOCS ? true : sm.shots < 20000) /* docs mode holds poses for screenshots */);
  ok(`sweep shots: ${JSON.stringify(sm?.captions)}`, sm && /Clara Dickson/.test(sm.captions[0] ?? "") && sm.captions.some((c) => /Room \d/.test(c)) && sm.captions.some((c) => /YOUR ROOM/.test(c)));
  ok(`establishing shot is high and wide (${sm?.establish} m from the door)`, sm && sm.establish > 40);
  await p.waitForTimeout(1500);
  const home = await S(() => localStorage.getItem("gt_dorm"));
  ok(`moved into Clara Dickson Hall (gt_dorm=${home})`, home === "3018");
  const box = await S(() => JSON.parse(localStorage.getItem("gt_decor_v1") ?? "{}").items ?? {});
  ok(`move-in box in storage (${Object.keys(box).join(", ")})`, Object.keys(box).length >= 4);

  // 4. Unpack: Go to room (tracker button) → decorate 2
  ok("quest 2 is Unpack → go to your room", await waitCur(() => window.__gt.extras.story.dev.current()?.id === "y1f_unpack"));
  if (!(await S(() => window.__gt.extras.story.dev.current()?.obj?.k === "decorate"))) await p.waitForSelector('.sy-tracker [data-b="room"]', { timeout: 60000 }).then((e) => e.click()).catch(() => {});
  ok("in your own dorm room, Unpack asks to place things", await waitCur(() => window.__gt.extras.story.dev.current()?.obj?.k === "decorate", 60000));
  // guided unpack: the coach points at Decorate, then the move-in box, then the floor
  const coach1 = await p.waitForSelector(".sy-coach", { timeout: 60000 }).then((e) => e.innerText()).catch(() => "");
  ok(`unpack coach: step 1 (${coach1.replace(/\s+/g, " ").slice(0, 70)})`, /Step 1/.test(coach1) && (await S(() => !!document.querySelector(".dm-ui [data-a=toggle].sy-hl"))));
  await p.click(".dm-ui [data-a=toggle]").catch(() => {}); await p.waitForTimeout(800);
  const coach2 = await S(() => document.querySelector(".sy-coach")?.innerText ?? "");
  ok(`unpack coach: step 2 after Decorate (${coach2.replace(/\s+/g, " ").slice(0, 70)})`, /Step 2/.test(coach2));
  await p.click(".dm-ui .dm-item:not([disabled])").catch(() => {}); await p.waitForTimeout(800);
  const coach3 = await S(() => document.querySelector(".sy-coach")?.innerText ?? "");
  ok(`unpack coach: step 3 while holding an item (${coach3.replace(/\s+/g, " ").slice(0, 50)})`, /Step 3/.test(coach3));
  await docs("story-unpack-coach");
  await p.click(".dm-ui .dm-tool [data-a=cancel]").catch(() => {}); await p.waitForTimeout(300);
  await S(() => window.__gt.extras.story.dev.place(2));
  ok("decorate 2 items completes Unpack", await waitCur(() => !!window.__gt.extras.story.dev.state().done.y1f_unpack, 20000));
  await p.waitForTimeout(1500);
  const layoutN = await S(() => JSON.parse(localStorage.getItem("gt_dorm_layout_v1") ?? "{}").items?.length ?? 0);
  ok(`layout saved with ${layoutN} items`, layoutN >= 2);
  ok("coach goes away once unpacked", await p.waitForFunction(() => !document.querySelector(".sy-coach"), null, { timeout: 8000 }).then(() => true).catch(() => false));
  ok(`move-in photo in the yearbook (${JSON.stringify(await S(() => window.__gt.extras.story.dev.photos().map((x) => x.id + ":" + x.img)))})`, await S(() => window.__gt.extras.story.dev.photos().some((x) => x.id === "movein")));
  ok(`roommate personality rolled (${await S(() => window.__gt.extras.story.dev.state().choices.mate)})`, await S(() => !!window.__gt.extras.story.dev.state().choices.mate));

  // 5. Floor meeting (first RA quest): NPCs outside the hall, prompt → dialogue
  await S(() => window.__gt.exit()); await p.waitForTimeout(1500);
  ok("RA text from Maya: Floor Meeting", await waitCur(() => window.__gt.extras.story.dev.current()?.id === "y1f_floor"));
  const inbox = await S(() => window.__gt.extras.story.dev.state().inbox.map((m) => m.from));
  ok(`inbox has texts from ${[...new Set(inbox)].join(", ")}`, inbox.includes("maya") && inbox.includes("fam"));
  await p.waitForTimeout(800);
  let npcs = await S(() => window.__gt.extras.story.dev.npcs());
  ok(`Maya stands outside the hall (${JSON.stringify(npcs.map((n) => n.id))})`, npcs.some((n) => n.id === "maya"));
  const maya = npcs.find((n) => n.id === "maya");
  if (maya) await tpTo({ x: maya.x + 2.2, z: maya.z + 1 });
  await p.waitForTimeout(2500); await shot("npc_maya");
  // a text popping up while you stand beside her (a side quest's text arriving) hides the prompt; once it's dismissed
  // the prompt must come back (it used to stay hidden until you walked off and back — the old "click times out")
  const shown = () => p.waitForFunction(() => /Talk to Maya/.test(document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? ""), null, { timeout: 15000 }).then(() => true).catch(() => false);
  if (await shown()) {
    await S(() => window.__gt.extras.story.queueText({ from: "fam", text: "QA: a text while you're talking to Maya", major: true }));
    // (texts pop one at a time with a gap between them, in real time: on a loaded box it can take a while)
    const popped = await p.waitForFunction(() => window.__gt.extras.story.dev.texts().log.some((t) => /QA: a text while/.test(t.text)), null, { timeout: 90000, polling: 250 }).then(() => true).catch(() => false);
    await p.waitForFunction(() => !document.querySelector(".sy-popwrap"), null, { timeout: 30000 }).catch(() => {});
    const back = popped && await shown();
    if (!back) console.log("   diag:", JSON.stringify(await S(() => ({ texts: window.__gt.extras.story.dev.texts(), prompt: document.querySelector(".gt-prompt")?.outerHTML.slice(0, 160) }))).slice(0, 500));
    ok(`Talk to Maya prompt comes back after a text pop-up beside her (popped ${popped})`, back);
  }
  ok("Talk to Maya prompt", await clickPrompt("Talk to Maya"));
  await p.waitForTimeout(500); await shot("dialogue");
  ok("Maya's dialogue ends in the icebreaker pick", await finishDialogue("talent") && await waitCur(() => window.__gt.extras.story.dev.state().choices.icebreaker, 20000));
  ok("next objective: meet Riley", await waitCur(() => window.__gt.extras.story.dev.current()?.obj?.npc === "riley"));
  await p.waitForTimeout(600);
  // Riley was already standing about (the npcs list above): the new objective places her where you meet her, a frame
  // or more later, so a spot read too early is her old one. Go to where she is now, again if she moved meanwhile
  let rileyOk = false;
  for (let i = 0; i < 3 && !rileyOk; i++) {
    npcs = await S(() => window.__gt.extras.story.dev.npcs());
    const riley = npcs.find((n) => n.id === "riley");
    if (riley) await tpTo({ x: riley.x + 1.6, z: riley.z });
    rileyOk = await clickPrompt("Talk to Riley");
    if (!rileyOk) console.log(`   · no Riley prompt yet at ${riley ? `${riley.x.toFixed(1)}, ${riley.z.toFixed(1)}` : "(no Riley)"}: looking again`);
  }
  ok("Talk to Riley prompt", rileyOk);
  ok("Riley's dialogue ends in the window-bed pick", await finishDialogue("keep") && await waitCur(() => window.__gt.extras.story.dev.state().choices.bed, 20000));
  ok("Floor Meeting complete", await waitCur(() => !!window.__gt.extras.story.dev.state().done.y1f_floor));

  // 6. Convocation at Schoellkopf → choose a college in Prof. Alvarez's dialogue
  ok("Convocation quest starts", await waitCur(() => window.__gt.extras.story.dev.current()?.id === "y1f_convo"));
  let tgt = await S(() => window.__gt.extras.story.dev.target());
  if (tgt) await tpTo(tgt);
  ok("reach Schoellkopf", await waitCur(() => window.__gt.extras.story.dev.current()?.obj?.k === "talk", 15000));
  await p.waitForTimeout(600);
  const alv = (await S(() => window.__gt.extras.story.dev.npcs())).find((n) => n.id === "alvarez");
  if (alv) await tpTo({ x: alv.x + 1.6, z: alv.z });
  const alvOk = await clickPrompt("Talk to Prof");
  if (!alvOk) console.log("debug", JSON.stringify(await S(() => ({ P: window.__gt.player.pos, npcs: window.__gt.extras.story.dev.npcs(), prompt: document.querySelector(".gt-prompt")?.textContent, cur: window.__gt.extras.story.dev.current() }))));
  ok("Talk to Prof. Alvarez prompt", alvOk);
  await finishDialogue();
  // the college card lists every undergraduate college and school; typed nicknames filter it
  const cinp = await p.waitForSelector(".sy-card input[data-filter]", { timeout: 60000 }).catch(() => null);
  if (!cinp) console.log("   diag:", JSON.stringify(await S(() => ({ cur: window.__gt.extras.story.dev.current(), choices: window.__gt.extras.story.dev.state().choices,
    dlg: document.querySelector(".sy-dlg")?.textContent?.slice(0, 160) ?? null, cards: [...document.querySelectorAll(".sy-card, .sy-scrim, .sy-cine, .sy-popwrap, .sy-tut")].map((e) => `${e.className}${e.hidden ? "[hidden]" : ""}: ${e.textContent.trim().slice(0, 100)}`),
    texts: window.__gt.extras.story.dev.texts().log.slice(-4), queued: window.__gt.extras.story.dev.texts().queued, frozen: window.__gt.player.frozen, prompt: document.querySelector(".gt-prompt:not([hidden])")?.textContent ?? null }))));
  if (!cinp) await shot("college_card_missing");
  const nOpts = await S(() => document.querySelectorAll(".sy-scrim .sy-opt").length);
  ok(`college card lists ${nOpts} colleges and schools`, cinp && nOpts === 10);
  const aliasHits = {};
  for (const [typed, want] of [["ilr", "Industrial and Labor"], ["humec", "Human Ecology"], ["dyson", "Dyson"], ["nolan", "Hotel"], ["a&s", "Arts and Sciences"], ["aap", "Architecture"], ["brooks", "Brooks"], ["cis", "Bowers"], ["cals", "Agriculture"], ["eng", "Engineering"]]) {
    if (!cinp) break; await cinp.fill(typed); await p.waitForTimeout(120);
    aliasHits[typed] = new RegExp(want).test(await S(() => document.querySelector(".sy-card [data-hint]")?.textContent ?? ""));
  }
  ok(`typed nicknames match (${JSON.stringify(aliasHits)})`, Object.values(aliasHits).length === 10 && Object.values(aliasHits).every(Boolean));
  await shot("college_card");
  if (cinp) await cinp.press("Enter"); // "eng" is still typed
  ok("college chosen: Engineering", await waitCur(() => window.__gt.extras.story.dev.state().choices.college === "eng"));

  // (the Day Hall ID pickup was removed: a walk with nothing to do there)

  // 8. activity objective: the Swim Test (fail once, then pass → grade A-; requirement met)
  ok("Swim Test quest (Jordan)", await waitCur(() => window.__gt.extras.story.dev.current()?.id === "y1f_swim"));
  tgt = await S(() => window.__gt.extras.story.dev.target());
  ok(`objective points at Helen Newman (${tgt?.name})`, tgt && /Newman/.test(tgt.name));
  if (tgt) await tpTo({ x: tgt.x + 28, z: tgt.z + 28 });
  await p.waitForTimeout(1500);
  const bux0 = await S(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? "{}").bux ?? 0);
  await S(() => window.__gt.extras.story.dev.activity("swim_test", false, 200));
  ok("a failed attempt doesn't complete it", await S(() => window.__gt.extras.story.dev.current()?.id === "y1f_swim"));
  await S(() => window.__gt.extras.story.dev.activity("swim_test", true, 800));
  ok("passing completes the Swim Test", await waitCur(() => !!window.__gt.extras.story.dev.state().done.y1f_swim));
  const st = await S(() => window.__gt.extras.story.dev.state());
  ok(`grade recorded (tries ${st.grades.y1f_swim?.tries})`, st.grades.y1f_swim?.tries === 2);
  const bux1 = await S(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? "{}").bux ?? 0);
  ok(`quest Bux paid to the preview wallet (+${bux1 - bux0})`, bux1 - bux0 >= 80);
  ok(`points by track ${JSON.stringify(st.pts)}`, st.pts.ath >= 120 && st.pts.dorm >= 100);
  ok("next: First Prelim (Engineering variant)", await waitCur(() => window.__gt.extras.story.dev.current()?.id === "y1f_prelim.eng"));

  // 8b. a random campus encounter (forced here): the view from the Johnson Museum's fifth floor, tracked in the HUD
  await S(() => window.__gt.extras.story.dev.encounter("enc_museum")); await p.waitForTimeout(800);
  ok("encounter opens and is tracked", await waitCur(() => window.__gt.extras.story.dev.current()?.id === "enc_museum", 8000));
  // one step, no enter-then-exit: Priya waits out front of the museum (docs/STORY.md §2b)
  ok("the only step: meet Priya out front of the Johnson Museum", /Johnson Museum/.test((await cur())?.obj?.t ?? "") && (await cur())?.obj?.npc === "priya");
  const gt = await S(() => window.__gt.extras.story.dev.target());
  if (gt) await tpTo({ x: gt.x + 1.8, z: gt.z + 1.2 });
  await p.waitForTimeout(2500);
  const pri = await S(() => window.__gt.extras.story.dev.npcs().find((n) => n.id === "priya"));
  ok("Priya stands outside the Johnson Museum", !!pri);
  if (pri) await tpTo({ x: pri.x + 1.6, z: pri.z });
  await p.waitForTimeout(1200); await shot("encounter_museum"); await docs("story2-encounter-museum");
  ok("Talk to Priya prompt", await clickPrompt("Talk to Priya"));
  await finishDialogue("lake");
  ok("encounter done, tracker back on the required quest", await waitCur(() => !!window.__gt.extras.story.dev.state().done.enc_museum && window.__gt.extras.story.dev.current()?.id === "y1f_prelim.eng"));
  ok(`no goose left in the story's cast or encounters`, await S(() => !window.__gt.extras.story.dev.quests().some((q) => /goose/i.test(q.title + q.objs.map((o) => o.t).join(" "))) && !window.__gt.extras.story.dev.npcs().some((n) => n.id === "goose")));

  // 8c. a branch point shows "This will be remembered" (the cereal talk with Riley, freshman spring), and the pick moves the branch
  await S(() => window.__gt.extras.story.dev.jump("y1s_roomie", 0)); await p.waitForTimeout(800);
  await S(() => { void window.__gt.extras.story.dev.talk(); });
  const dlgOk = await p.waitForSelector(".sy-dlg", { timeout: 10000 }).catch(() => null);
  for (let i = 0; i < 4 && dlgOk && !(await p.$(".sy-dlg .sy-remember")); i++) { await p.click(".sy-dlg .sy-more button").catch(() => {}); await p.waitForTimeout(350); }
  const rem = await S(() => document.querySelector(".sy-dlg .sy-remember")?.textContent ?? "");
  ok(`branch choice shows the marker ("${rem.slice(0, 70)}")`, /This will be remembered/.test(rem) && /Riley/.test(rem));
  await shot("remember"); await docs("story2-remember");
  await finishDialogue("avoid");
  ok(`blowing Riley off puts you on the "drift" branch (${JSON.stringify(await S(() => window.__gt.extras.story.dev.branches()))})`, await waitCur(() => window.__gt.extras.story.dev.branches().riley === "drift", 8000));
  const route = await S(() => window.__gt.extras.story.dev.route({ college: "eng", riley: "drift" }));
  ok(`…and sophomore fall now has "Riley Went Quiet" (${route[2].req.join(", ")})`, route[2].req.includes("y2f_house.rift") && !route[2].req.includes("y2f_house"));
  // back to where chapter one was (the rest of this bot reads freshman-fall state)
  await S(() => { const D = window.__gt.extras.story.dev; D.branch("riley", "close"); D.jump("y1f_prelim.eng", 0); }); await p.waitForTimeout(800);

  // 9. Phone → Story tab: requirements show the Swim Test done
  // PHONE (ui/phone/): the story record (requirements, transcripts, yearbook, choices) is Collection → Your story record, no sub-tabs
  await S(() => window.__gt.extras.phone.open("Record")); await p.waitForTimeout(800);
  const tab = await S(() => document.querySelector(".gt-phone .sy-tab")?.innerText ?? "");
  ok("Phone → Collection shows the story record (requirements)", /GRADUATION REQUIREMENTS/i.test(tab) && /Swim Test/.test(tab));
  ok("Swim Test requirement checked", await S(() => !!document.querySelector(".gt-phone .sy-req.ok")));
  await shot("phone_story");
  // the yearbook (same page): move-in day + Convocation photos
  const yb = await S(() => [...document.querySelectorAll(".gt-phone .sy-yb-p")].map((f) => f.textContent));
  ok(`Phone → Collection shows the yearbook (${yb.length}: ${yb.join(" | ").slice(0, 90)})`, yb.length >= 2 && yb.some((t) => /Convocation/.test(t)));
  await S(() => document.querySelector(".gt-phone .sy-yb-mini")?.scrollIntoView()); await p.waitForTimeout(300);
  await docs("story-yearbook-phone");
  await S(() => window.__gt.extras.phone.close());
  // the senior "last walk" montage (dev hook; normally a senior-spring side quest): circles the places you went, then home
  const pos0 = await S(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  await S(() => { void window.__gt.extras.story.dev.walk(); });
  const walk = await p.waitForSelector(".sy-sweep", { timeout: 60000 }).catch(() => null);
  await p.waitForTimeout(2500);
  const walkCap = await S(() => document.querySelector(".sy-sweep .sy-cine-t")?.textContent ?? "");
  ok(`last walk montage plays ("${walkCap.replace(/\s+/g, " ").slice(0, 80)}")`, walk && /THE LAST WALK/.test(walkCap));
  await shot("last_walk");
  await p.click(".sy-cine-skip").catch(() => {});
  await p.waitForFunction(() => !document.querySelector(".sy-sweep"), null, { timeout: 60000 }).catch(() => {});
  const pos1 = await S(() => ({ x: window.__gt.player.pos.x, z: window.__gt.player.pos.z }));
  ok(`skipping returns you where you stood (${Math.round(Math.hypot(pos1.x - pos0.x, pos1.z - pos0.z))} m)`, Math.hypot(pos1.x - pos0.x, pos1.z - pos0.z) < 3);
  // persisted
  const saved = await S(() => JSON.parse(localStorage.getItem("gt_story_v1") ?? "{}"));
  ok(`saved to gt_story_v1 (mode ${saved.mode}, ${Object.keys(saved.done ?? {}).length} quests done)`, saved.mode === "story" && Object.keys(saved.done).length >= 5); // move-in, unpack, floor, Convocation, Swim Test (the Day Hall ID quest is gone)

  ok(`no page errors (${errors.length})`, errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 5).join("\n"));
  console.log(`screenshots: ${out} (${shots})`);
  await b.close();
  const pass = Object.values(results).every(Boolean);
  console.log(pass ? "STORY QA: PASS" : "STORY QA: FAIL");
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
