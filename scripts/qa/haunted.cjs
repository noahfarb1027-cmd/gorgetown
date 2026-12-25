#!/usr/bin/env node
// The Haunted House, played the way a first-time player plays it (client/src/interiors/rooms/haunted.ts + haunted_fx.ts;
// data/overrides/renames.json). Open world (landing card → "No"), then:
//   1. the old name is gone: map search finds "The Haunted House", nothing answers to the retired name
//   2. map → "Go there", then walk (W, steering the view) round to the real door; the door prompt; walk in
//   3. the framing card ("Three candles. Light them all. Then get out.") → E starts; the HUD "Candles lit 0/3" + where
//   4. walk up the creaking stair to the landing: the "Light the candle" prompt → E → 1/3
//   5. the hallway scares (figure, whisper, eyes), the lost-player hint (after WANDER s without a candle: hint + arrow),
//      the parlour scares (slam, piano, rock, mirror), the mantel candle → 2/3, down to the cellar: blackout + jump
//      scare, the cellar candle → 3/3 (the way out glows)
//   6. walk to the front door: finish card, Bux through the wallet; walk on out of the house
//   Each scare fires exactly once, in order of progress, ≥ COOLDOWN s apart (game time); no page errors.
// Steering uses player.face() (what dragging the view does); every move is W held down, every action the E key.
// Screenshots: docs/screens/haunted-*.png and haunted-objective-*.png.
// Usage: node scripts/qa/haunted.cjs [baseUrl=http://localhost:4752]   (serve the QA build: see interior_walk.cjs)
const { chromium } = require("playwright");
const path = require("path");
const base = (process.argv[2] || "http://localhost:4752").replace(/\/$/, "");
const docs = require("./lib/docs.cjs").shotsDir("haunted");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 1100, height: 680 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  p.on("console", (m) => { if (m.type() === "error") console.log("[console.error]", m.text().slice(0, 200)); });
  const results = []; const ok = (k, v, info = "") => { results.push(!!v); console.log((v ? "✓ " : "✗ ") + k + (info ? `  (${info})` : "")); };
  const S = (f, a) => p.evaluate(f, a);
  const shot = (n) => p.screenshot({ path: `${docs}/haunted-${n}.png` });
  const hud = () => S(() => document.querySelector("#gt-haunt")?.innerText.replace(/\s+/g, " ").trim() ?? "");

  await p.goto(base + "/?hour=22&wx=clear&q=low&intro=0", { timeout: 120000 });
  await S(() => { localStorage.setItem("gt_look_set", "1"); localStorage.removeItem("gt_haunt_gentle"); });
  // the landing card: "Are you at Cornell?" → No = the open world, one tap (a reload / a returning player goes straight in)
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
  if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 300000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(3000);
  if (await p.locator(".gt-creator-card").waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
  await p.waitForFunction(() => window.__gt.world.buildings.byFac.get("4716"), null, { timeout: 60000 }).catch(() => {});

  // ── 1. names ──
  const rec = await S(() => { const b = window.__gt.world.buildings.byFac.get("4716")?.[0]; return b ? { name: b.rec.name, facts: b.facts?.name, enter: b.facts?.enterable } : null; });
  ok(`building record + place facts renamed (${JSON.stringify(rec)})`, rec && rec.name === "The Haunted House" && rec.facts === "The Haunted House" && rec.enter === true);
  await p.keyboard.press("KeyM");
  await p.waitForSelector(".gt-sheet input", { timeout: 30000 });
  let stale = [];
  for (const q of ["chi phi", "craiglea", "craigielea"]) { await p.fill(".gt-sheet input", q); await p.waitForTimeout(600); stale = stale.concat(await S(() => [...document.querySelectorAll(".gt-list .gt-row")].map((r) => r.textContent.trim()).filter((t) => /chi phi|craigi?e?lea/i.test(t)))); }
  ok("map search: nothing answers to the retired name", stale.length === 0, stale.join(" | "));
  await p.fill(".gt-sheet input", "haunted"); await p.waitForTimeout(800);
  const found = await S(() => [...document.querySelectorAll(".gt-list .gt-row")].map((r) => r.textContent.trim()));
  ok(`map search "haunted" finds The Haunted House`, found.some((t) => /The Haunted House/.test(t)));
  await shot("map-search");
  ok("no retired name anywhere in the page text", !(await S(() => /chi phi|craigi?e?lea/i.test(document.body.innerText))));

  // ── 2. go there, walk round to the door, walk in ──
  await S(() => document.querySelector(".gt-list .gt-row")?.click()); await p.waitForTimeout(800);
  const went = await S(() => { const g = document.querySelector(".gt-pick [data-go]"); g?.click(); return !!g; });
  ok("map: Go there", went);
  await p.waitForFunction(() => !document.querySelector(".gt-hud.has-sheet") && Math.hypot(window.__gt.player.pos.x + 400, window.__gt.player.pos.z - 355) < 60, null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(3000);
  await S(() => document.activeElement?.blur?.()); // the map's search box kept the keyboard focus
  // hold W, steer toward each waypoint (as dragging the view would: the view's yaw, not player.face, which stops you dead), stop on arrival or when stuck
  // Every stair is walked: a walk that ends on the wrong floor is a failure (✗). The player is then put where the walk
  // was headed so the rest of the run still checks the scares and candles.
  const level = async (x, z, y, label) => {
    const py = await S(() => window.__gt.player.pos.y);
    ok(`walked the stair to the ${label} (y=${py.toFixed(2)}, want ${y})`, Math.abs(py - y) < 1);
    if (Math.abs(py - y) < 1) return;
    console.log(`  (placed at ${x},${y},${z} to carry on)`);
    await S(([x, z, y]) => { const P = window.__gt.player; P.pos.set(x, P.space.floorAt(x, z, y + 0.3), z); P.vel.set(0, 0, 0); }, [x, z, y]);
    await p.waitForTimeout(600);
  };
  const walk = async (pts, stop = 0.45, label = "") => {
    for (const [x, z] of pts) {
      let best = 1e9, still = 0, t0 = Date.now(), d = 1e9;
      await p.keyboard.down("KeyW");
      while (Date.now() - t0 < 60000) {
        d = await S(([x, z]) => { const g = window.__gt, P = g.player.pos, dx = x - P.x, dz = z - P.z; g.player.input.yaw = Math.atan2(-dx, -dz); return Math.hypot(dx, dz); }, [x, z]);
        if (d < stop) break;
        if (d < best - 0.05) { best = d; still = 0; } else if (++still > 25) break;
        await p.waitForTimeout(110);
      }
      await p.keyboard.up("KeyW"); await p.waitForTimeout(150);
      if (d >= stop + 0.6) { console.log(`  (walk${label ? " " + label : ""}: stopped ${d.toFixed(2)} m short of ${x},${z})`); return false; }
    }
    return true;
  };
  const look = (x, z) => S(([x, z]) => { const g = window.__gt, P = g.player.pos; g.player.face(Math.atan2(-(x - P.x), -(z - P.z))); }, [x, z]);
  const door = await p.waitForFunction(() => { const g = window.__gt, B = g.world.buildings, b = B.byFac.get("4716")[0], ds = B.doorsOf(b), d = ds.find((q) => q.main) ?? ds[0]; return d ? { x: d.x, z: d.z, nx: d.nx, nz: d.nz } : null; }, null, { timeout: 90000, polling: 500 }).then((h) => h.jsonValue()).catch(() => null);
  ok("the house has a real door", !!door);
  if (!door) { await b.close(); process.exit(1); }
  await S((d) => window.__gt.player.face(Math.atan2(-(d.x - window.__gt.player.pos.x), -(d.z - window.__gt.player.pos.z))), door);
  await p.waitForTimeout(2500); await shot("exterior");
  // "Go there" lands in front of the main door, facing it: walk straight up to the doorstep
  const land = await S((d) => { const g = window.__gt, P = g.player.pos, rx = P.x - d.x, rz = P.z - d.z, f = Math.atan2(-(d.x - P.x), -(d.z - P.z)) - g.player.ry; return { out: rx * d.nx + rz * d.nz, lat: Math.abs(-rx * d.nz + rz * d.nx), turn: Math.abs(Math.atan2(Math.sin(f), Math.cos(f))) }; }, door);
  ok("Go there: in front of the door, facing it", land.out > 2 && land.out < 7 && land.lat < 1.5 && land.turn < 0.5, `${land.out.toFixed(1)} m out, ${land.lat.toFixed(1)} m aside, ${(land.turn * 180 / Math.PI).toFixed(0)}° off`);
  ok("walk up to the doorstep", await walk([[door.x + door.nx * 2.4, door.z + door.nz * 2.4], [door.x + door.nx * 1.4, door.z + door.nz * 1.4]], 0.45, "to the door"));
  await shot("objective-doorstep");
  await look(door.x, door.z);
  // the prompt as shown: a hidden .gt-prompt keeps its last text from before
  const shown = () => { const e = document.querySelector(".gt-prompt"); return e && !e.hidden ? e.textContent.trim() : ""; };
  await p.waitForFunction((src) => /Haunted House/.test(eval(src)()), shown.toString(), { timeout: 15000 }).catch(() => {});
  const prompt = await S((src) => eval(src)(), shown.toString());
  ok(`door prompt names the house ("${prompt.slice(0, 40)}")`, /Enter (The )?Haunted House/.test(prompt));
  await p.keyboard.down("KeyW");
  await p.waitForTimeout(1500); await p.keyboard.press("KeyE"); // main enters on the door prompt's key (walking in also works where supported)
  const inside = await p.waitForFunction(() => window.__gt.inside()?.fac === "4716", null, { timeout: 30000 }).then(() => true).catch(() => false);
  await p.keyboard.up("KeyW");
  ok("walked in through the door", inside);
  if (!inside) { // the outdoor walk failed (logged ✗ above): go in by the door anyway so the house itself is still checked
    await shot("objective-fail-door");
    await S(() => window.__gt.enterDoor("4716"));
    if (!(await p.waitForFunction(() => window.__gt.inside()?.fac === "4716", null, { timeout: 30000 }).then(() => true).catch(() => false))) { await b.close(); process.exit(1); }
    console.log("  (entered by the door directly to carry on)");
  }

  // ── 3. the framing card ──
  const card = await p.waitForSelector("#gt-haunt-intro.in", { timeout: 60000 }).then(() => true).catch(() => false);
  await p.waitForTimeout(800);
  const cardText = await S(() => document.querySelector("#gt-haunt-intro")?.innerText.replace(/\s+/g, " ") ?? "");
  ok(`framing card on entering ("${cardText.slice(0, 70)}")`, card && /Three candles\. Light them all\. Then get out\./.test(cardText));
  await shot("objective-intro");
  await p.keyboard.press("KeyE");
  ok("E starts the hunt (card gone)", await p.waitForFunction(() => window.__haunt.started() && !document.querySelector("#gt-haunt-intro.in"), null, { timeout: 10000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(800);
  const h0 = await hud();
  ok(`HUD: "${h0}"`, /Candles lit 0\/3/.test(h0) && /landing, the parlour, the cellar/.test(h0));
  await shot("objective-hud");
  const vis = await S(() => { const r = document.querySelector("#gt-haunt").getBoundingClientRect(), el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return r.width > 50 && r.top >= 0 && (el?.closest("#gt-haunt") || el?.id === "game" || el?.tagName === "CANVAS" || !el?.closest(".gt-hud, .gt-sheet, .gt-phone")); });
  ok("HUD on screen and not covered", vis);

  const light = async (i, label) => {
    const pr = await p.waitForFunction(() => window.__haunt.prompt(), null, { timeout: 10000 }).then((h) => h.jsonValue()).catch(() => null);
    ok(`${label}: prompt "${pr}"`, /Light the candle/.test(pr ?? ""));
    if (!pr) console.log("  (probe)", JSON.stringify(await S((i) => ({ P: window.__gt.player.pos, c: window.__haunt.candles()[i], o: window.__haunt.objective() }), i)));
    if (i === 0) await shot("objective-prompt");
    await p.keyboard.press("KeyE");
    const lit = await p.waitForFunction((i) => window.__haunt.candles()[i].lit, i, { timeout: 8000 }).then(() => true).catch(() => false);
    ok(`${label}: E lights it → HUD "${(await hud()).replace("THE HAUNTED HOUSE", "").trim().slice(0, 40)}"`, lit);
  };
  const waitFire = (id, ms = 150000) => p.waitForFunction((i) => (window.__haunt?.fired[i] ?? 0) > 0, id, { timeout: ms, polling: 250 }).then(() => true).catch(() => false);

  // ── 4. up the creaking stair: the landing candle ──
  await walk([[-1.0, 4.5], [-1.0, 6.1], [-2.4, 6.1], [-3.35, 6.0], [-3.35, 1.6], [-3.0, 0.95]], 0.45, "landing"); await level(-3.0, 0.95, 3.0, "landing");
  await look(-3.45, 0.45); await p.waitForTimeout(600);
  await light(0, "candle 1 (landing)");
  await p.waitForTimeout(700); await shot("objective-landing");
  ok("stair creaked underfoot", ((await S(() => window.__haunt.audio().creak)) ?? 0) > 0 || !(await S(() => !!window.AudioContext)));

  // ── 5. the hallway (level 0 scares) ──
  await walk([[-3.35, 1.6], [-3.35, 6.0], [-2.2, 6.1], [0.7, 1.5], [0.7, -0.6]], 0.45, "hall"); await level(0.7, -0.6, 0, "hall");
  await look(1.8, -9.0);
  ok("figure appears at the end of the hall", await waitFire("figure"));
  await p.waitForTimeout(600); await shot("hall-figure");
  ok("figure gone again (lights dipped)", await p.waitForFunction(() => !window.__haunt.state().figure, null, { timeout: 30000 }).then(() => true).catch(() => false));
  await walk([[1.2, -3.0]], 0.45); await look(1.2, -8);
  ok("whisper behind you in the hall", await waitFire("whisper"));
  await walk([[1.65, -2.5]], 0.3); await look(0.22, -2.5);
  ok("portrait eyes notice you", await waitFire("eyes"));
  await p.waitForTimeout(1200); await shot("portrait");
  // lost-player hint: wandered ≥ 40 s (game time) since the last candle → the hint line + an arrow
  const wand = await p.waitForFunction(() => window.__haunt.wander() > 41, null, { timeout: 240000, polling: 500 }).then(() => true).catch(() => false);
  await p.waitForTimeout(500);
  const hh = await hud(), arrow = await S(() => !!document.querySelector("#gt-haunt .hh-a"));
  ok(`lost-player hint after 40 s ("${hh.replace("THE HAUNTED HOUSE", "").trim().slice(0, 80)}", arrow ${arrow})`, wand && arrow && /parlour mantel|cellar/.test(hh));
  await shot("objective-hint");

  // ── parlour (level 1) ──
  await walk([[1.2, 1.0], [3.0, 3.45], [5.0, 3.45], [5.0, 2.7], [7.6, 2.7]], 0.45, "parlour");
  await look(9.9, 2.7);
  ok("parlour door slams behind you", await waitFire("slam"));
  await p.waitForTimeout(300); await shot("parlour-slam");
  ok("door creaks open again", await p.waitForFunction(() => window.__haunt.state().door > 1.2, null, { timeout: 60000 }).then(() => true).catch(() => false));
  await walk([[6.0, 2.4]], 0.4); await look(8.5, 1.6);
  ok("rocking chair starts rocking", await waitFire("rock"));
  await walk([[8.3, 2.7], [8.3, 4.6], [7.1, 4.75]], 0.4, "mirror"); await look(7.1, 6.9);
  ok("writing appears on the mirror", await waitFire("mirror"));
  ok("piano plays by itself (back turned)", await waitFire("piano"));
  await p.waitForTimeout(1000); await shot("mirror");
  await walk([[8.3, 4.6], [8.9, 4.05]], 0.35, "mantel"); await look(9.4, 4.05); await p.waitForTimeout(500);
  await light(1, "candle 2 (parlour mantel)");
  await shot("parlour");

  // ── cellar (level 2) ──
  await walk([[8.3, 4.6], [8.3, 2.7], [5.0, 2.7], [5.0, 3.45], [3.0, 3.45], [1.2, 1.0], [1.2, -9.4], [2.5, -9.4], [5.4, -9.4]], 0.45, "cellar stair"); await level(7.2, -9.4, -3.0, "cellar");
  await shot("cellar-stair");
  await walk([[7.2, -9.4], [9.2, -10.0]], 0.45, "cellar"); await look(12, -10.2);
  ok("cellar lights cut out", await waitFire("blackout"));
  await p.waitForFunction(() => window.__haunt.state().blackout < 0.05, null, { timeout: 30000 }).catch(() => {}); await shot("cellar-dark");
  const stung = await p.waitForFunction(() => (window.__haunt.audio().sting ?? 0) > 0 || window.__haunt.state().figure, null, { timeout: 60000, polling: 50 }).then(() => true).catch(() => false);
  await p.waitForTimeout(250); await shot("jumpscare");
  ok("lights come back with the jump-scare sting + figure", stung && (await S(() => window.__haunt.state().figure)));
  await p.waitForTimeout(2500);
  await walk([[11.0, -12.35]], 0.35, "cellar candle"); await look(11.6, -13.2); await p.waitForTimeout(500);
  await light(2, "candle 3 (cellar)");
  const hd = await hud();
  ok(`all lit: "${hd.replace("THE HAUNTED HOUSE", "").trim().slice(0, 60)}" + arrow to the door`, /GET OUT/.test(hd) && (await S(() => !!document.querySelector("#gt-haunt .hh-a"))));

  // fired once each, in order of progress, cooldown honoured
  const log = await S(() => window.__haunt.log.slice()), cd = await S(() => window.__haunt.cooldown);
  const ids = ["figure", "whisper", "eyes", "slam", "piano", "rock", "mirror", "blackout"];
  const counts = Object.fromEntries(ids.map((i) => [i, log.filter((l) => l.id === i).length]));
  ok(`every scare fired exactly once ${JSON.stringify(counts)}`, ids.every((i) => counts[i] === 1) && log.length === ids.length);
  const gaps = log.slice(1).map((l, i) => +(l.t - log[i].t).toFixed(2));
  ok(`cooldown honoured: gaps ${gaps.join(", ")} s ≥ ${cd} s`, gaps.every((g) => g >= cd - 0.05));
  const lv = await S(() => window.__haunt.level);
  ok("scares built with progress (parlour after candle 1, cellar after candle 2)", log.findIndex((l) => lv[l.id] >= 1) > log.findIndex((l) => l.id === "eyes") && log.at(-1).id === "blackout");

  // ── 6. out ──
  const bux0 = await S(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  await walk([[7.2, -9.4], [5.4, -9.4], [2.5, -9.4], [1.2, -9.0], [1.2, 1.0], [0.0, 3.6]], 0.45, "to the front door"); await level(0.0, 3.6, 0, "foyer");
  await look(0, 6.4); await p.waitForTimeout(800); await shot("objective-door");
  await p.keyboard.down("KeyW");
  const fin = await p.waitForSelector("#gt-haunt-end.in", { timeout: 30000 }).then(() => true).catch(() => false);
  // keep walking until you're out: the card shows at the threshold, and a quick box covers only a step or two of the
  // porch in the time it takes to see it (the doorway out is a little further on)
  const outside = await p.waitForFunction(() => window.__gt.player.space === window.__gt.world, null, { timeout: 30000, polling: 100 }).then(() => true).catch(() => false);
  await p.keyboard.up("KeyW");
  await p.waitForTimeout(2500); await shot("objective-escaped");
  const endText = await S(() => document.querySelector("#gt-haunt-end")?.innerText.replace(/\s+/g, " ") ?? "");
  ok(`finish card: "${endText.slice(0, 80)}"`, fin && /You escaped/.test(endText));
  const bux1 = await S(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  ok(`paid through the wallet (+${bux1 - bux0} Bux)`, bux1 - bux0 >= 30 && /\+30 Bux/.test(endText));
  const left = await S(() => ({ out: window.__gt.player.space === window.__gt.world, inside: window.__gt.inside(), transit: window.__gt.doors().transit, P: window.__gt.player.pos.toArray().map((v) => +v.toFixed(1)), ui: !!document.getElementById("gt-haunt"), prompt: !!document.getElementById("gt-haunt-prompt"), intro: !!document.getElementById("gt-haunt-intro") }));
  ok("walked on out of the house; overlay + prompt + audio cleaned up", outside && left.out && !left.ui && !left.prompt && !left.intro, JSON.stringify(left));

  ok(`no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await b.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})();
