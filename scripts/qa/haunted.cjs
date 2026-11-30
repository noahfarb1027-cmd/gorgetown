#!/usr/bin/env node
// The Haunted House bot (client/src/interiors/rooms/haunted.ts + haunted_fx.ts; data/overrides/renames.json):
//   1. the old name is gone: the map search finds "The Haunted House", nothing answers to the retired name, and the
//      building record / place facts carry the new name
//   2. walk in through the real door (door prompt "Enter Haunted House", then W into the doorway)
//   3. the full run: HUD candles 0/3; the parlour stays quiet with no candle lit; hallway scares (figure, whisper, eyes);
//      candle 1 on the landing; parlour scares (slam, piano, rock, mirror); candle 2 on the mantel; the cellar
//      blackout + jump scare; candle 3 in the cellar. Each scare fires exactly once, ≥ COOLDOWN s apart (game time)
//   4. escape through the front door: finish card, escape chord, Bux paid (preview wallet), nothing fires again
//   5. gentle mode: the brass-plate exit rebuilds the house with gentle = true (and back)
// Screenshots: docs/screens/haunted-*.png.
// Usage: node scripts/qa/haunted.cjs [baseUrl=http://localhost:4750]   (serve the QA build: see interior_walk.cjs)
const { chromium } = require("playwright");
const path = require("path");
const base = (process.argv[2] || "http://localhost:4750").replace(/\/$/, "");
const docs = path.join(__dirname, "../../docs/screens");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 960, height: 600 } });
  const errors = []; p.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message.slice(0, 200)); });
  p.on("console", (m) => { if (m.type() === "error") console.log("[console.error]", m.text().slice(0, 200)); });
  const results = []; const ok = (k, v, info = "") => { results.push(v); console.log((v ? "✓ " : "✗ ") + k + (info ? `  (${info})` : "")); };
  const S = (f, a) => p.evaluate(f, a);
  const shot = (n) => p.screenshot({ path: `${docs}/haunted-${n}.png` });

  await p.goto(base + "/?hour=22&wx=clear&q=low&intro=0", { timeout: 120000 });
  await S(() => { localStorage.setItem("gt_look_set", "1"); localStorage.removeItem("gt_haunt_gentle"); });
  // the landing card: "Are you at Cornell?" → No = the open world, one tap (a reload / a returning player goes straight in)
  await p.waitForFunction(() => document.querySelector("button#no, button#open") || window.__gt, null, { timeout: 120000 });
  if (await p.locator("button#no").count()) await p.click("button#no"); else if (await p.locator("button#open").count()) await p.click("button#open");
  ok("world loads", await p.waitForFunction(() => window.__gt && window.__gt.extras, null, { timeout: 200000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(3000);
  if (await p.locator(".gt-creator-card").waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) await p.locator('.gt-creator-card [data-a="done"]').click();
  await p.waitForFunction(() => window.__gt.world.buildings.byFac.get("4716"), null, { timeout: 60000 }).catch(() => {});

  // ── 1. names ──
  const rec = await S(() => { const b = window.__gt.world.buildings.byFac.get("4716")?.[0]; return b ? { name: b.rec.name, facts: b.facts?.name, short: b.facts?.short, enter: b.facts?.enterable } : null; });
  ok(`building record + place facts renamed (${JSON.stringify(rec)})`, rec && rec.name === "The Haunted House" && rec.facts === "The Haunted House" && rec.enter === true);
  await S(() => window.__gt.hud.openMap());
  await p.waitForSelector(".gt-sheet input", { timeout: 30000 });
  await p.fill(".gt-sheet input", "haunted"); await p.waitForTimeout(800);
  const found = await S(() => [...document.querySelectorAll(".gt-list .gt-row")].map((r) => r.textContent.trim()));
  ok(`map search "haunted" finds The Haunted House (${found.slice(0, 3).join(" | ").slice(0, 80)})`, found.some((t) => /The Haunted House/.test(t)));
  await shot("map-search");
  let stale = [];
  for (const q of ["chi phi", "craiglea", "craigielea"]) { await p.fill(".gt-sheet input", q); await p.waitForTimeout(600); stale = stale.concat(await S(() => [...document.querySelectorAll(".gt-list .gt-row")].map((r) => r.textContent.trim()).filter((t) => /chi phi|craigi?e?lea/i.test(t)))); }
  ok("map search: nothing answers to the retired name", stale.length === 0, stale.join(" | "));
  ok("no retired name anywhere in the page text", !(await S(() => /chi phi|craigi?e?lea/i.test(document.body.innerText))));
  await p.keyboard.press("Escape"); await p.waitForTimeout(500); await S(() => { if (document.querySelector(".gt-hud.has-sheet")) window.__gt.hud.closePanels?.(); });

  // ── 2. walk in through the door ──
  // go near first so the house's near model (and its real doors) is built
  await S(() => { const g = window.__gt, b = g.world.buildings.byFac.get("4716")[0], e = b.entrances.find((q) => q.main) ?? b.entrances[0]; g.tp((e?.x ?? b.cx) + 6, (e?.z ?? b.cz) + 6); });
  const door = await p.waitForFunction(() => { const g = window.__gt, B = g.world.buildings, b = B.byFac.get("4716")[0], ds = B.doorsOf(b), d = ds.find((q) => q.main) ?? ds[0]; return d ? { x: d.x, z: d.z, nx: d.nx, nz: d.nz } : null; }, null, { timeout: 90000, polling: 500 }).then((h) => h.jsonValue()).catch(() => null);
  ok("the house has a real door", !!door);
  if (!door) { await b.close(); process.exit(1); }
  // the exterior at night, from across Edgemoor Lane
  await S((d) => { const g = window.__gt; g.tp(d.x + d.nx * 9, d.z + d.nz * 9); g.player.face(Math.atan2(d.nx, d.nz)); }, door);
  await p.waitForTimeout(4000); await shot("exterior");
  await S((d) => { const g = window.__gt; g.tp(d.x + d.nx * 2.2, d.z + d.nz * 2.2); g.player.face(Math.atan2(d.nx, d.nz)); }, door);
  await p.waitForFunction(() => /Haunted House/.test(document.querySelector(".gt-prompt")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => {});
  const prompt = await S(() => document.querySelector(".gt-prompt")?.textContent?.trim() ?? "");
  ok(`door prompt names the house ("${prompt.slice(0, 40)}")`, /Enter (The )?Haunted House/.test(prompt) && !/chi phi/i.test(prompt));
  await p.keyboard.down("KeyW");
  const inside = await p.waitForFunction(() => window.__gt.inside()?.fac === "4716", null, { timeout: 30000 }).then(() => true).catch(() => false);
  await p.keyboard.up("KeyW");
  ok("walked in through the door", inside, JSON.stringify(await S(() => window.__gt.inside())));
  const title = await S(() => window.__gt.inside()?.title);
  ok(`interior title "${title}"`, title === "The Haunted House");
  ok("haunt director running", await p.waitForFunction(() => window.__haunt?.active(), null, { timeout: 60000 }).then(() => true).catch(() => false));
  await p.waitForTimeout(2500); await shot("foyer");

  // helpers: put the player somewhere in the house facing a heading (ry: forward = (−sin ry, −cos ry))
  const go = (x, z, ry, yHint = 0) => S(([x, z, ry, y]) => { const g = window.__gt, P = g.player; P.pos.set(x, P.space.floorAt(x, z, y + 0.3), z); P.vel.set(0, 0, 0); P.face(ry); }, [x, z, ry, yHint]);
  const face = (x, z, tx, tz) => Math.atan2(-(tx - x), -(tz - z));
  const waitFire = (id, ms = 120000) => p.waitForFunction((i) => (window.__haunt?.fired[i] ?? 0) > 0, id, { timeout: ms, polling: 250 }).then(() => true).catch(() => false);

  // ── 3 + 4. the full run: scares build up with the candle hunt ──
  const bux0 = await S(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  const cs = await S(() => window.__haunt.candles());
  ok(`three candles (${cs.map((c) => c.where).join(", ")})`, cs.length === 3 && cs.every((c) => !c.lit));
  const hud = () => S(() => document.querySelector("#gt-haunt")?.textContent ?? "");
  ok(`HUD shows progress ("${(await hud()).slice(0, 50)}")`, /Candles lit 0\/3/.test(await hud()));
  const light = async (i, x, z, y) => {
    const c = (await S(() => window.__haunt.candles()))[i];
    await go(x, z, face(x, z, c.x, c.z), y);
    const lit = await p.waitForFunction((i) => window.__haunt.candles()[i].lit, i, { timeout: 30000 }).then(() => true).catch(() => false);
    ok(`candle ${i + 1} lit (${c.where}) → HUD "${(await hud()).replace(/THE HAUNTED HOUSE/, "").trim().slice(0, 30)}"`, lit && new RegExp(`${i + 1}/3|GET OUT`).test(await hud()));
  };
  // 0 candles: the parlour stays quiet (its scares wait for the first candle)
  await go(7.6, 3.5, face(7.6, 3.5, 9.9, 3.5)); await p.waitForTimeout(6000);
  ok("0 candles: the parlour holds its scares back", !(await S(() => window.__haunt.log.length)));
  // hallway (level 0)
  await go(0.7, -0.7, face(0.7, -0.7, 1.8, -9.0)); // hall mouth, looking down the hall
  ok("figure appears at the end of the hall", await waitFire("figure"));
  await p.waitForTimeout(700); await shot("hall-figure");
  ok("figure gone again (lights dipped)", await p.waitForFunction(() => !window.__haunt.state().figure, null, { timeout: 30000 }).then(() => true).catch(() => false));
  await go(1.2, -3.0, 0);
  ok("whisper behind you in the hall", await waitFire("whisper"));
  await go(1.65, -2.5, face(1.65, -2.5, 0.22, -2.5));
  ok("portrait eyes notice you", await waitFire("eyes"));
  await p.waitForTimeout(1500); await shot("portrait");
  ok("eyes follow from then on", await S(() => window.__haunt.state().eyes));
  // candle 1 on the landing (up the creaking stair)
  await go(-3.35, 5.0, face(-3.35, 5.0, -3.35, 2.0), 0.6); await p.waitForTimeout(1200);
  await light(0, -3.0, 0.9, 3.0);
  await p.waitForTimeout(800); await shot("landing-candle");
  // parlour (level 1): back to the door → slam
  await go(7.6, 3.5, face(7.6, 3.5, 9.9, 3.5));
  ok("parlour door slams behind you", await waitFire("slam"));
  await p.waitForTimeout(400); await shot("parlour-slam");
  const closed = await S(() => window.__haunt.state().door);
  ok(`door shut (angle ${closed.toFixed(2)})`, closed < 0.05);
  ok("door creaks open again", await p.waitForFunction(() => window.__haunt.state().door > 1.2, null, { timeout: 60000 }).then(() => true).catch(() => false));
  // piano (back turned), rocking chair (look at it), mirror (look into it)
  const poses = [[6.2, 4.6, 8.5, 1.6], [7.1, 5.4, 7.1, 6.9], [8.0, 4.0, 9.9, 6.5]];
  const t0 = Date.now();
  while (Date.now() - t0 < 300000) {
    const f = await S(() => window.__haunt.fired);
    if (f.piano && f.rock && f.mirror) break;
    const want = !f.rock ? poses[0] : !f.mirror ? poses[1] : poses[2];
    await go(want[0], want[1], face(want[0], want[1], want[2], want[3])); await p.waitForTimeout(2500);
  }
  const pf = await S(() => window.__haunt.fired);
  ok("rocking chair starts rocking", !!pf.rock); ok("writing appears on the mirror", !!pf.mirror); ok("piano plays by itself", !!pf.piano);
  await go(7.1, 5.2, face(7.1, 5.2, 7.1, 6.9)); await p.waitForTimeout(1200); await shot("mirror");
  await go(6.0, 4.4, face(6.0, 4.4, 8.5, 1.6)); await p.waitForTimeout(1200); await shot("parlour");
  // candle 2 on the mantel
  await light(1, 9.0, 4.05, 0);
  // cellar (level 2): down the stair, deep inside → blackout + jump scare
  await go(3.2, -9.4, face(3.2, -9.4, 5.8, -9.4), -1.5); await p.waitForTimeout(1500); await shot("cellar-stair");
  await go(7.2, -9.6, face(7.2, -9.6, 11, -9.6), -3);
  await p.waitForTimeout(1500); await shot("cellar");
  await go(9.2, -10.2, face(9.2, -10.2, 12, -10.2), -3);
  ok("cellar lights cut out", await waitFire("blackout"));
  await p.waitForFunction(() => window.__haunt.state().blackout < 0.05, null, { timeout: 30000 }).catch(() => {}); await shot("cellar-dark");
  const stung = await p.waitForFunction(() => (window.__haunt.audio().sting ?? 0) > 0 || window.__haunt.state().figure, null, { timeout: 60000, polling: 50 }).then(() => true).catch(() => false);
  await p.waitForTimeout(250); await shot("jumpscare");
  ok("lights come back with the jump-scare sting + figure", stung && (await S(() => window.__haunt.state().figure)));
  await p.waitForTimeout(3000);
  // candle 3 in the cellar
  await light(2, 11.0, -12.6, -3);
  ok("objective: all lit, get out", (await S(() => window.__haunt.objective().state)) === "done");

  // fired once each, in order of progress, cooldown honoured
  const log = await S(() => window.__haunt.log.slice()), cd = await S(() => window.__haunt.cooldown);
  const ids = ["figure", "whisper", "eyes", "slam", "piano", "rock", "mirror", "blackout"];
  const counts = Object.fromEntries(ids.map((i) => [i, log.filter((l) => l.id === i).length]));
  ok(`every scare fired exactly once ${JSON.stringify(counts)}`, ids.every((i) => counts[i] === 1) && log.length === ids.length);
  const gaps = log.slice(1).map((l, i) => +(l.t - log[i].t).toFixed(2));
  ok(`cooldown honoured: gaps ${gaps.join(", ")} s ≥ ${cd} s`, gaps.every((g) => g >= cd - 0.05));

  // escape: the finish card + Bux through the wallet
  await go(0, 5.2, Math.PI);
  const card = await p.waitForSelector("#gt-haunt-end.in", { timeout: 20000 }).then(() => true).catch(() => false);
  await p.waitForFunction(() => window.__haunt?.objective().payout != null, null, { timeout: 30000 }).catch(() => {});
  await p.waitForTimeout(1500); await shot("escaped");
  const ob = await S(() => window.__haunt?.objective() ?? null);
  const bux1 = await S(() => JSON.parse(localStorage.getItem("gt.preview.v1") ?? '{"bux":0}').bux ?? 0);
  ok(`escaped: finish card "${(await S(() => document.querySelector("#gt-haunt-end")?.textContent ?? "")).slice(0, 70)}"`, card);
  ok(`paid through the wallet (+${bux1 - bux0} Bux, ${JSON.stringify(ob)})`, ob?.state === "paid" && bux1 - bux0 >= 30);
  ok("escape chord played", ((await S(() => window.__haunt.audio().escape)) ?? 0) === 1);
  // stay a while: nothing fires again
  await p.waitForTimeout(5000);
  ok("no repeats afterwards", (await S(() => window.__haunt.log.length)) === log.length);

  // ── 5. gentle mode ──
  if (!(await S(() => window.__gt.inside()))) { await S(() => window.__gt.room("4716", "house")); await p.waitForFunction(() => window.__haunt?.active(), null, { timeout: 60000 }).catch(() => {}); }
  await S(() => window.__gt.goRoom("house:gentle"));
  ok("gentle mode switch rebuilds the house gently", await p.waitForFunction(() => window.__haunt?.gentle === true && window.__haunt.active(), null, { timeout: 60000 }).then(() => true).catch(() => false));
  ok("gentle mode remembered", (await S(() => localStorage.getItem("gt_haunt_gentle"))) === "1");
  await S(() => window.__gt.goRoom("house:full"));
  ok("…and back to full scares", await p.waitForFunction(() => window.__haunt?.gentle === false && window.__haunt.active(), null, { timeout: 60000 }).then(() => true).catch(() => false));
  await S(() => window.__gt.exit()); await p.waitForTimeout(2500);
  ok("back outside, house audio + overlay cleaned up", await S(() => window.__gt.player.space === window.__gt.world && !document.getElementById("gt-haunt") && !window.__haunt));

  ok(`no page errors (${errors.length})`, errors.length === 0, errors.slice(0, 3).join(" | "));
  await b.close();
  process.exit(results.every(Boolean) ? 0 : 1);
})();
