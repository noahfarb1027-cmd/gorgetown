#!/usr/bin/env node
// A9 discovery (ui/discovery.ts): visiting an area stamps exactly once (also after a reload: saved on the device),
// places count toward per-area progress on the campus map, each secret stamps once, the stamp never takes input,
// and ?nodisc turns it all off. Travel uses the game's own path (__gt.travelTo = main.ts approach() + arrive()).
// Usage: node scripts/qa/discovery.cjs [base=http://localhost:4840]   (a `vite build -c vite.qa.config.ts --mode qa` build)
const { chromium } = require("playwright");
const base = (process.argv[2] || "http://localhost:4840").replace(/\/$/, "");
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const p = await b.newPage({ viewport: { width: 800, height: 500 } });
  const res = {}; const ok = (k, v, info = "") => { res[k] = !!v; console.log(`${v ? "✓" : "✗"} ${k}${info ? `  (${info})` : ""}`); };
  const S = (f, a) => p.evaluate(f, a);
  const open = async (q, clear) => {
    await p.goto(base + "/?hour=14&wx=clear&q=low&intro=0&life=0&enc=0&story=0" + q, { timeout: 120000 });
    if (clear) { await S(() => localStorage.clear()); await p.reload({ timeout: 120000 }); }
    // the landing asks once per device; after a reload with progress kept it may go straight in
    if (await p.waitForSelector("button#no", { timeout: 60000 }).then(() => true).catch(() => false)) await p.click("button#no").catch(() => {});
    return p.waitForFunction(() => window.__gt && window.__gt.hasInteriors() && window.__gtDisc, null, { timeout: 240000 }).then(() => true).catch(() => false);
  };
  // stand somewhere and give updateContext (4×/s of game time; ~2 fps here) time to run
  const settle = (ms = 5000) => p.waitForTimeout(ms);
  const travel = async (name) => { await S((n) => { const P = window.__gt.host.places().find((q) => q.name === n); window.__gt.travelTo(P.x, P.z); }, name); await settle(); };
  const log = () => S(() => window.__gtDisc.stats.log.slice());

  ok("world loads", await open("", true));
  await settle(3000);
  await S(() => window.__gtDisc.reset());
  const pick = await S(() => {
    const ps = window.__gt.host.places();
    const by = (z) => ps.find((q) => q.zone === z && q.name);
    return { a: by("Athletics"), b: by("Arts Quad") };
  });
  await travel(pick.a.name);
  let L = await log();
  ok("entering an area stamps it", L.includes("Discovered: Athletics"), L.join(" | "));
  await travel(pick.b.name);
  await travel(pick.a.name);
  await travel(pick.b.name);
  L = await log();
  const count = (s) => L.filter((x) => x === s).length;
  ok("each area stamps exactly once", count("Discovered: Athletics") === 1 && count("Discovered: Arts Quad") === 1, `Athletics ×${count("Discovered: Athletics")}, Arts Quad ×${count("Discovered: Arts Quad")} after A→B→A→B`);
  const st = await S(() => window.__gtDisc.state());
  ok("places count toward progress", st.places >= 2, `${st.places} places, areas ${st.zones.join(", ")}`);
  const ui = await S(() => { const e = document.querySelector(".gt-stamp"); const cs = getComputedStyle(e); return { pe: cs.pointerEvents, top: e.getBoundingClientRect().top }; });
  ok("stamp never takes input", ui.pe === "none", `pointer-events ${ui.pe}`);
  // the campus map shows per-area progress
  const map = await S(async () => { window.__gt.hud.openMap(); await new Promise((f) => setTimeout(f, 1500)); const c = document.querySelector(".gt-count")?.textContent ?? ""; const chips = [...document.querySelectorAll(".gt-chipbtn")].map((e) => e.textContent).filter((t) => /\d+\/\d+/.test(t)); const ticks = document.querySelectorAll(".gt-row .gt-seen").length; window.__gt.hud.closePanels(); return { c, chips: chips.slice(0, 4), ticks }; });
  ok("map shows per-area progress", /explored/.test(map.c) && map.chips.length > 0 && map.ticks >= 1, `"${map.c}" chips ${JSON.stringify(map.chips)} ticks ${map.ticks}`);

  // secrets: each fixed spot is standable ground below its height gate, nothing up on the rim within reach triggers it
  const spots = await S(() => {
    const W = window.__gt.world;
    return window.__gtDisc.spots().map((q) => {
      let rimHits = 0, floor = 0;
      for (let dx = -q.r; dx <= q.r; dx += 3) for (let dz = -q.r; dz <= q.r; dz += 3) {
        if (Math.hypot(dx, dz) > q.r) continue;
        const x = q.x + dx, z = q.z + dz, t = W.terrain.heightAt(x, z), k = W.groundAt(x, z, t + 0.5);
        if (k !== 0 || W.edges.zone(x, z) !== 2) continue;
        if (t < q.maxY) floor++; else rimHits++;
      }
      return { id: q.id, floor, rimHits, ground: W.groundAt(q.x, q.z, W.terrain.heightAt(q.x, q.z) + 0.5), y: +W.terrain.heightAt(q.x, q.z).toFixed(1), maxY: q.maxY };
    });
  });
  console.log(JSON.stringify(spots));
  for (const s of spots) ok(`secret spot ${s.id} sits on the gorge floor`, s.floor > 0 && s.rimHits === 0 && s.y < s.maxY, `${s.floor} floor samples by the water, ${s.rimHits} standable by-water samples above the height gate, ground y ${s.y} < ${s.maxY}`);
  const under = await S(() => {
    const W = window.__gt.world;
    for (const D of W.bridges.decks) {
      if (!W.nearGorge(D.x, D.z)) continue;
      const co = Math.cos(D.rot), si = Math.sin(D.rot), long = D.hx >= D.hz, hl = long ? D.hx : D.hz, ux = long ? co : -si, uz = long ? si : co;
      for (let u = -hl; u <= hl; u += 2) {
        const x = D.x + ux * u, z = D.z + uz * u, t = W.terrain.heightAt(x, z);
        if (W.groundAt(x, z, t + 0.3) === 0 && W.bridges.deckAt(x, z, t, 300) > t + 6) return { x, z, t, name: D.name };
      }
    }
    return null;
  });
  const visit = (x, z, y) => S(([x, z, y]) => { const P = window.__gt.player; P.pos.set(x, y ?? window.__gt.world.floorAt(x, z, 999), z); P.vel.set(0, 0, 0); }, [x, z, y]);
  for (const s of await S(() => window.__gtDisc.spots())) { const y = await S(([x, z]) => window.__gt.world.terrain.heightAt(x, z), [s.x, s.z]); await visit(s.x, s.z, y + 0.05); await settle(4000); }
  if (under) { await visit(under.x, under.z, under.t + 0.05); await settle(4000); }
  const roof = await S(() => { const ps = window.__gt.host.places(); const W = window.__gt.world; for (const q of ps) { const y = W.floorAt(q.x, q.z, 999); if (y - W.terrain.heightAt(q.x, q.z) > 8) return { x: q.x, z: q.z, name: q.name }; } return null; });
  if (roof) { await visit(roof.x, roof.z); await settle(4000); await visit(roof.x + 0.5, roof.z); await settle(3000); }
  L = await log();
  const sec = L.filter((x) => x.startsWith("Secret"));
  const S2 = await S(() => window.__gtDisc.state().secrets);
  ok("each secret stamps once", S2.length === 4 && sec.length === 4, `${sec.join(" | ")}; under ${under?.name ?? "none"}, roof ${roof?.name ?? "none"}`);

  // reload: saved on the device, the same area does not stamp again
  ok("reload keeps progress", await open("", false));
  await travel(pick.a.name);
  L = await log();
  const st2 = await S(() => window.__gtDisc.state());
  ok("no second stamp after a reload", !L.some((x) => x.startsWith("Discovered: Athletics")) && st2.zones.includes("Athletics") && st2.secrets.length === 4, `log ${JSON.stringify(L)}; ${st2.places} places saved`);

  // ?nodisc
  ok("?nodisc loads", await open("&nodisc", true));
  await settle(2000);
  await travel(pick.a.name);
  L = await log();
  const off = await S(async () => { window.__gt.hud.openMap(); await new Promise((f) => setTimeout(f, 1500)); const r = { prog: document.querySelectorAll(".gt-prog").length, c: document.querySelector(".gt-count")?.textContent }; window.__gt.hud.closePanels(); return r; });
  ok("?nodisc: no stamps, no map progress", L.length === 0 && off.prog === 0 && !/explored/.test(off.c), `${L.length} stamps, ${off.prog} chip counts, "${off.c}"`);
  await b.close();
  const fail = Object.entries(res).filter(([, v]) => !v).map(([k]) => k);
  console.log(fail.length ? `FAIL: ${fail.join(", ")}` : "ALL PASS");
  process.exit(fail.length ? 1 : 0);
})();
