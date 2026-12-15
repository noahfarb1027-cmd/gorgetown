/**
 * Challenges in free roam (docs/REFERENCE_SSIM.md §e): look at a nearby player (or tap their name tag) and press T
 * to challenge them to Tag, Race to the Pin or Rock Paper Scissors. The server hub (server/src/challenge.ts) owns
 * everything that matters — invites, cooldowns, tags, arrivals, rounds, winners, forfeits and Bux; this module only
 * targets, asks, answers, renders and reports whether we're busy (a Story Mode cutscene, an activity, indoors).
 *
 * Both modes play (mode.ts), but only within their own mode: open world vs open world for fun (the server never pays
 * anonymous players), Story vs Story for Bux. A player from the other mode is never a target; the server refuses
 * cross-mode invites too ("mode").
 */
import * as THREE from "three";
import type { Net } from "../net";
import type { Player } from "../player";
import { keymap } from "../input/keymap";
import { CH, CH_GAMES, type BusyReason, type ChGame, type ChMsg, type ChRow, type PayStatus, type RpsMove } from "../../../shared/challenge";
import { GAME } from "../../../shared/config";
import { CROSS_MODE_MSG } from "../mode";
import { ChallengeUI, RPS_LABEL, fmt } from "./ui";

export interface ChallengeHost {
  net: Net; player: Player; camera: THREE.PerspectiveCamera; scene: THREE.Scene; canvas: HTMLElement;
  floorAt(x: number, z: number): number;
  toast(text: string, ms?: number): void;
  setBux(n: number): void;
  /** We're an open-world (anonymous) player: only other open-world players are challengeable. */
  anon: boolean;
  /** Why we can't take a challenge right now ("" = free): Story Mode cutscene, an activity, inside a building. */
  busy(): BusyReason;
}

type Start = Extract<ChMsg, { k: "start" }>;
type End = Extract<ChMsg, { k: "end" }>;
interface Live {
  s: Start; off: number; it?: string; itMs: Record<string, number>; immune?: string; immuneUntil: number; outside: Record<string, number>;
  dist: Record<string, number>; round: number; wins: Record<string, number>; roundEnds: number; mine: RpsMove | null; reveal: string; revealUntil: number;
  ring?: THREE.Mesh; beam?: THREE.Group;
}

const BLOCK_KEY = "gt_ch_blocks_v1";
const REFUSE: Record<string, (n: string, w?: number) => string> = {
  offline: (n) => `${n} just went offline.`,
  self: () => "That's you.",
  far: (n) => `Get closer to ${n} (within ${CH.range} m) to challenge them.`,
  guest: (n) => `${n} is in the other mode. ${CROSS_MODE_MSG}`,
  mode: (n) => `${n} is in the other mode. ${CROSS_MODE_MSG}`,
  busy: (n) => `${n} is busy right now. Try again in a moment.`,
  ingame: (n) => `${n} is already in a challenge.`,
  pending: () => "You already have a challenge waiting for an answer.",
  cooldown: (n, w) => `Give ${n} a moment — you can ask again in ${Math.ceil((w ?? 0) / 1000)} s.`,
  snoozed: (n) => `${n} isn't taking challenges right now.`,
  blocked: (n) => `${n} isn't taking challenges right now.`,
  you_busy: () => "Finish what you're doing first.",
  bad: () => "That challenge didn't go through.",
};
const END_WHY: Record<End["reason"], string> = {
  time: "Time's up", finish: "Reached the pin", forfeit: "Forfeit", left: "Opponent left", travel: "Travelled away mid-game",
  outside: "Left the play area", limit: "Time limit", rounds: "Best of three",
};

export function setupChallenges(h: ChallengeHost) {
  const touch = matchMedia("(pointer: coarse)").matches;
  const ui = new ChallengeUI(touch);
  let target: { id: string; name: string } | null = null;
  let tapSel: { id: string; until: number } | null = null;
  let picker: { id: string; name: string } | null = null;
  let outgoing: { id: number; to: string; name: string; game: ChGame } | null = null;
  let incoming: { id: number; from: string; name: string; key: string; game: ChGame; wheels: boolean; expires: number } | null = null;
  let live: Live | null = null;
  let lastEnd: { msg: End; opp: string; oppName: string } | null = null;
  let resT = 0, escDown = 0, sentBusy: BusyReason | null = null, busyT = 0;
  const log: ChMsg[] = [];
  const me = () => h.net.sessionId;
  const nameOf = (id: string) => h.net.remotes.get(id)?.name ?? live?.s.players.find((p) => p.id === id)?.name ?? "them";
  const sNow = () => Date.now() + (live?.off ?? 0);

  // ── blocks (localStorage, by opaque key; sent to the server on every join) ──
  const blocks = (): { key: string; name: string }[] => { try { return JSON.parse(localStorage.getItem(BLOCK_KEY) ?? "[]"); } catch { return []; } };
  const saveBlocks = (b: { key: string; name: string }[]) => { try { localStorage.setItem(BLOCK_KEY, JSON.stringify(b.slice(-200))); } catch { /* private mode */ } h.net.send("ch_blocks", { keys: b.map((x) => x.key) }); };

  h.net.onRoom(() => {
    const room = h.net.room!;
    room.onMessage("ch", (m: ChMsg) => onMsg(m));
    sentBusy = null;
    h.net.send("ch_blocks", { keys: blocks().map((b) => b.key) });
  });

  // ── server messages ──
  function onMsg(m: ChMsg) {
    log.push(m); if (log.length > 200) log.shift();
    switch (m.k) {
      case "sent": outgoing = { id: m.id, to: m.to, name: m.toName, game: m.game }; h.toast(`Challenge sent · waiting for ${m.toName}`, 3500); break;
      case "refused": h.toast(REFUSE[m.reason]?.(nameOf(m.to), m.waitMs) ?? "That challenge didn't go through.", 4000); break;
      case "declined":
        if (outgoing?.id === m.id) outgoing = null;
        h.toast({ no: `${m.name} passed — not now.`, timeout: `${m.name} didn't answer.`, busy: `${m.name} got busy.`, gone: `${m.name} left.` }[m.why], 4000);
        break;
      case "invite":
        if (live) return; // the server never sends one mid-game; belt and braces
        incoming = { id: m.id, from: m.from, name: m.fromName, key: m.fromKey, game: m.game, wheels: m.wheels, expires: Date.now() + CH.inviteMs };
        closePicker();
        ui.showInvite({ from: m.fromName, game: m.game, wheels: m.wheels, ms: CH.inviteMs }, { yes: () => reply(true), no: () => reply(false), snooze: () => reply(false, { snooze: true }), block: () => reply(false, { block: true }) });
        break;
      case "closed":
        if (incoming?.id === m.id) { if (m.why !== "answered") h.toast(m.why === "timeout" ? "Challenge expired." : `${incoming.name} withdrew the challenge.`, 3000); incoming = null; ui.hideInvite(); }
        break;
      case "start": begin(m); break;
      case "state": if (live && live.s.gid === m.gid) {
        live.off = m.now - Date.now();
        if (m.it) live.it = m.it; if (m.itMs) live.itMs = m.itMs; live.immune = m.immune; live.immuneUntil = m.immuneUntil ?? 0;
        live.outside = m.outside ?? {}; if (m.dist) live.dist = m.dist; if (m.round) live.round = m.round; if (m.wins) live.wins = m.wins; if (m.roundEnds) live.roundEnds = m.roundEnds;
      } break;
      case "event": if (live && live.s.gid === m.gid) {
        if (m.kind === "tag") {
          live.it = m.target; live.immune = m.by; live.immuneUntil = m.at + CH.tag.noTagBackMs;
          ui.flash(m.target === me() ? "You're it!" : `Tagged ${nameOf(m.target)}!`);
        } else if (m.kind === "round") {
          const mine = m.picks[me()] || "", theirs = m.picks[opp()] || "";
          live.wins = m.wins; live.mine = null;
          const res = m.winner === null ? "Tie" : m.winner === me() ? "You take the round" : `${nameOf(opp())} takes it`;
          live.reveal = `${mine ? RPS_LABEL[mine] : "—"} vs ${theirs ? RPS_LABEL[theirs] : "—"} · ${res}`; live.revealUntil = Date.now() + CH.rps.revealMs;
        } else if (m.kind === "finish") ui.flash(m.id === me() ? "You made it!" : `${nameOf(m.id)} got there first`);
      } break;
      case "end": finish(m); break;
      case "pay": if (lastEnd?.msg.gid === m.gid) { lastEnd.msg.pay = { bux: m.bux, status: m.status, balance: m.balance }; ui.setPayLine(payLine(m.bux, m.status)); if (m.balance != null) h.setBux(m.balance); } break;
    }
  }
  const opp = () => live?.s.players.find((p) => p.id !== me())?.id ?? "";

  // ── actions ──
  function ask(to: string, game: ChGame, wheels = false) { closePicker(); h.net.send("ch_ask", { to, game, wheels }); }
  function reply(yes: boolean, o: { snooze?: boolean; block?: boolean } = {}) {
    if (!incoming) return;
    const inv = incoming; incoming = null; ui.hideInvite();
    h.net.send("ch_reply", { id: inv.id, yes, ...o });
    if (o.block && inv.key) { saveBlocks([...blocks().filter((b) => b.key !== inv.key), { key: inv.key, name: inv.name }]); h.toast(`Blocked ${inv.name}. You won't get their challenges.`, 4000); }
    else if (o.snooze) h.toast("Challenges paused for 10 minutes.", 3500);
  }
  function openPicker(t: { id: string; name: string }) {
    if (outgoing) { h.toast(`Still waiting for ${outgoing.name}. Esc cancels.`, 3000); return; }
    picker = t;
    ui.showPicker(t.name, blocks().length, (g, w) => { if (picker) ask(picker.id, g, w); }, closePicker, () => { saveBlocks([]); h.toast("Unblocked everyone.", 2500); });
  }
  function closePicker() { picker = null; ui.hidePicker(); }
  function quit() { if (live) h.net.send("ch_quit", {}); }
  function pick(mv: RpsMove) { if (!live || live.s.game !== "rps" || live.mine) return; live.mine = mv; h.net.send("ch_pick", { move: mv }); }

  // ── game lifecycle ──
  function begin(s: Start) {
    closePicker(); ui.hideInvite(); ui.hideResults(); incoming = null; outgoing = null; clearTimeout(resT);
    live = { s, off: s.now - Date.now(), it: s.it, itMs: {}, immuneUntil: 0, outside: {}, dist: {}, round: 1, wins: {}, roundEnds: s.goAt + CH.rps.roundMs, mine: null, reveal: "", revealUntil: 0 };
    if (s.ring) live.ring = ribbon(s.ring.x, s.ring.z, s.ring.r, 0.35, "#b31b1b");
    if (s.pin) {
      const g = new THREE.Group(), y = h.floorAt(s.pin.x, s.pin.z);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 70, 18, 1, true), new THREE.MeshBasicMaterial({ color: "#f0c060", transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.set(s.pin.x, y + 35, s.pin.z); g.add(beam);
      g.add(ribbon(s.pin.x, s.pin.z, CH.race.arriveR, 0.4, "#e8b34a", false));
      h.scene.add(g); live.beam = g;
    }
    const o = nameOf(s.players.find((p) => p.id !== me())?.id ?? "");
    ui.flash(s.game === "tag" ? (s.it === me() ? "You're it" : "Run!") : s.game === "race" ? `To ${s.pin?.name}!` : `Rock · Paper · Scissors`, 2200);
    h.toast(`${CH_GAMES[s.game].title} with ${o} — ${CH_GAMES[s.game].rules}.`, 4000);
  }

  function cleanupLive() {
    if (!live) return;
    for (const obj of [live.ring, live.beam]) if (obj) { h.scene.remove(obj); obj.traverse((c) => { const q = c as THREE.Mesh; q.geometry?.dispose(); (q.material as THREE.Material | undefined)?.dispose?.(); }); }
    live = null; ui.setStrip(null); ui.hideRps(); ui.marker(ui.mkOpp, null); ui.marker(ui.mkPin, null);
  }

  function finish(m: End) {
    const s = live?.s;
    const o = s?.players.find((p) => p.id !== me()) ?? { id: "", name: "them" };
    cleanupLive();
    lastEnd = { msg: m, opp: o.id, oppName: o.name };
    const title = m.winner === null ? "Draw" : m.winner === me() ? "You win" : (m.reason === "forfeit" || m.reason === "travel" || m.reason === "outside") && m.by === me() ? "You forfeited" : `${o.name} wins`;
    const why = m.by && m.by !== me() ? `${o.name}: ${m.rows.find((r: ChRow) => r.id === m.by)?.label ?? END_WHY[m.reason]}` : END_WHY[m.reason];
    ui.showResults({ title, sub: `${CH_GAMES[m.game].title} · ${why}`, rows: m.rows, me: me(), pay: payLine(m.pay.bux, m.pay.status) }, {
      rematch: h.net.remotes.has(o.id) ? () => { done(); ask(o.id, m.game, s?.wheels); } : undefined,
      done,
    });
    resT = window.setTimeout(done, 12_000);
  }
  function done() { clearTimeout(resT); ui.hideResults(); }

  function payLine(bux: number, st: PayStatus) {
    const c = GAME.currencyShort;
    return ({
      paid: `<b>+${bux} ${c}</b> added to your wallet.`,
      pending: `<b>+${bux} ${c}</b> · paying…`,
      off: `Earned ${bux} ${c} — not credited (this server has no wallet).`,
      capped: "Daily challenge payouts reached — no Bux this time. Play on for fun!",
      short: "No Bux: payouts are for games played to the end.",
      none: "No Bux for this one — good game.",
      guest: "Played for fun — open-world challenges don't pay Bux.",
      free: "Played for fun — open-world challenges don't pay Bux.",
    } as Record<PayStatus, string>)[st];
  }

  /** A flat band that follows the ground (play ring, pin circle). */
  function ribbon(cx: number, cz: number, r: number, w: number, color: string, add = true) {
    const N = Math.max(48, Math.round(r * 3)), pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      for (const rr of [r - w, r]) { const x = cx + c * rr, z = cz + s * rr; pos.push(x, h.floorAt(x, z) + 0.12, z); }
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
    mesh.renderOrder = 2; if (add) h.scene.add(mesh);
    return mesh;
  }

  // ── input ──
  const typing = (e: KeyboardEvent) => { const t = (e.target as HTMLElement)?.tagName; return t === "INPUT" || t === "TEXTAREA" || t === "SELECT"; };
  addEventListener("keydown", (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
    const eat = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (keymap.matches("challenge", e) && !e.repeat) { // keymap.ts (default T)
      if (incoming) { eat(); reply(true); return; }
      if (live) return;
      if (picker) { eat(); closePicker(); return; }
      if (target && !h.player.frozen && !document.body.classList.contains("gt-trivia-q")) { eat(); openPicker(target); }
      return;
    }
    const dg = /^(Digit|Numpad)([1-3])$/.exec(e.code);
    if (dg && document.body.classList.contains("gt-trivia-q")) return; // a trivia question owns 1–4 while it's up (events/trivia.ts)
    if (dg) {
      const i = +dg[2] - 1;
      if (picker) { eat(); const w = !!document.querySelector<HTMLInputElement>(".gt-ch-pick [data-w]")?.checked; ask(picker.id, (["tag", "race", "rps"] as ChGame[])[i], w); return; }
      if (live?.s.game === "rps") { eat(); pick((["rock", "paper", "scissors"] as RpsMove[])[i]); }
      return;
    }
    if (e.code === "Escape") {
      if (picker) { eat(); closePicker(); return; }
      if (incoming) { eat(); reply(false); return; }
      if (!ui.res.hidden) { eat(); done(); return; }
      if (live) { eat(); if (!escDown) escDown = performance.now(); return; }
      if (outgoing) { eat(); h.net.send("ch_cancel", { id: outgoing.id }); h.toast(`Cancelled your challenge to ${outgoing.name}.`, 2500); outgoing = null; }
    }
  }, true);
  addEventListener("keyup", (e) => { if (e.code === "Escape") escDown = 0; });
  addEventListener("blur", () => { escDown = 0; });
  ui.pill.onclick = () => { if (target) openPicker(target); };

  // tap / click a name tag to pick that player (touch has no "look at")
  let down: { x: number; y: number; t: number } | null = null;
  h.canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  h.canvas.addEventListener("pointerup", (e) => {
    const d = down; down = null;
    if (!d || performance.now() - d.t > 350 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || live) return;
    const rect = h.canvas.getBoundingClientRect();
    let best: string | null = null, bd: number = CH.tapPx;
    for (const [id, r] of h.net.remotes) {
      const p = screenAt(r.avatar.root.position, 1.9, rect); if (!p || p.edge) continue;
      const dd = Math.hypot(p.x - e.clientX, p.y - e.clientY); if (dd < bd) { bd = dd; best = id; }
    }
    if (best && h.net.remotes.get(best)?.anon !== h.anon) { h.toast(`${h.net.remotes.get(best)!.name} is in the other mode. ${CROSS_MODE_MSG}`, 3500); return; }
    if (best) tapSel = { id: best, until: performance.now() + 10_000 };
  });

  // ── per frame ──
  const v3 = new THREE.Vector3(), fwd = new THREE.Vector3(), pinV = new THREE.Vector3();
  function screenAt(p: THREE.Vector3, up: number, rect?: DOMRect) {
    const R = rect ?? h.canvas.getBoundingClientRect();
    v3.set(p.x, p.y + up, p.z).project(h.camera);
    const behind = v3.z > 1;
    let x = v3.x, y = v3.y; if (behind) { x = -x; y = -y; }
    const W = R.width, H = R.height, sx = R.left + ((x + 1) / 2) * W, sy = R.top + ((1 - y) / 2) * H, M = 44;
    if (!behind && sx >= R.left + M && sx <= R.right - M && sy >= R.top + M && sy <= R.bottom - M) return { x: sx, y: sy - 18, edge: false, angle: 0 };
    const cx = R.left + W / 2, cy = R.top + H / 2;
    let dx = sx - cx, dy = sy - cy; if (behind && Math.abs(dy) < 1) dy = H; // straight behind: bottom edge
    const k = Math.min((W / 2 - M) / Math.max(1e-3, Math.abs(dx)), (H / 2 - M) / Math.max(1e-3, Math.abs(dy)));
    return { x: cx + dx * k, y: cy + dy * k, edge: true, angle: (Math.atan2(dy, dx) * 180) / Math.PI - 90 };
  }

  function pickTarget(): { id: string; name: string } | null {
    const P = h.player.pos;
    if (tapSel && performance.now() < tapSel.until) {
      const r = h.net.remotes.get(tapSel.id);
      if (r && r.avatar.root.position.distanceTo(P) < CH.range * 1.4) return { id: tapSel.id, name: r.name };
      tapSel = null;
    }
    h.camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
    const cos = Math.cos((CH.coneDeg * Math.PI) / 180);
    let best: { id: string; name: string } | null = null, bs = Infinity;
    for (const [id, r] of h.net.remotes) {
      if (r.anon !== h.anon) continue; // the other mode: seen, never challenged
      const q = r.avatar.root.position, dx = q.x - P.x, dz = q.z - P.z, d = Math.hypot(dx, dz);
      if (d > CH.range || d < 0.3 || Math.abs(q.y - P.y) > 4) continue;
      const c = (dx * fwd.x + dz * fwd.z) / d; if (c < cos) continue;
      const sc = d * (2 - c); if (sc < bs) { bs = sc; best = { id, name: r.name }; }
    }
    return best;
  }

  function update(_dt: number) {
    if (!h.net.room) { ui.showPill(null); return; }
    // tell the server when we can't take a challenge (twice a second, on change)
    const nowMs = performance.now(); // wall clock, not dt: a slow frame rate must not delay the status
    if (nowMs >= busyT) { busyT = nowMs + 500; const b = h.busy(); if (b !== sentBusy) { sentBusy = b; h.net.send("ch_status", { busy: b }); } }
    if (incoming && Date.now() > incoming.expires + 1500) { incoming = null; ui.hideInvite(); }
    if (live) { frameLive(); ui.showPill(null); return; }
    const free = !h.busy() && !incoming && !picker && ui.res.hidden;
    const t = free ? pickTarget() : null;
    target = t ? { id: t.id, name: t.name } : null;
    if (picker && !h.net.remotes.has(picker.id)) closePicker();
    ui.showPill(outgoing ? null : target ? target.name : null);
  }

  /** Markers never sit under the HUD strip (top centre): nudge them just below it. */
  function clearOfStrip<T extends { x: number; y: number } | null>(at: T): T {
    if (!at || ui.strip.hidden) return at;
    const r = ui.strip.getBoundingClientRect();
    if (at.x > r.left - 50 && at.x < r.right + 50 && at.y < r.bottom + 16) at.y = r.bottom + 16;
    return at;
  }

  function frameLive() {
    const L = live!, s = L.s, now = sNow(), o = opp(), oname = nameOf(o), r = h.net.remotes.get(o);
    const pre = now < s.goAt;
    const hold = escDown ? Math.min(1, (performance.now() - escDown) / 1000) : 0;
    if (hold >= 1) { escDown = 0; quit(); }
    // opponent marker (always: you need to find them)
    if (r) {
      const at = clearOfStrip(screenAt(r.avatar.root.position, 2.25)), d = Math.round(r.avatar.root.position.distanceTo(h.player.pos));
      const isIt = s.game === "tag" && L.it === o;
      ui.marker(ui.mkOpp, at, `${isIt ? "IT · " : ""}${oname} · ${d} m`, isIt ? "it" : "");
    } else ui.marker(ui.mkOpp, null);
    if (s.game === "tag") {
      const mine = L.it === me(), left = s.endsAt - now, itT = L.itMs[me()] ?? 0;
      const out = L.outside[me()], immune = L.immune && now < L.immuneUntil;
      const line = pre ? (mine ? `Count to three, then chase ${oname}` : `${oname} is it — get away!`)
        : out ? `Back inside the ring! ${Math.max(0, Math.ceil((out - now) / 1000))} s`
        : `${fmt(left)} left · you've been it ${fmt(itT)}${immune ? (L.immune === me() ? " · safe: no tag-backs" : " · no tag-backs yet") : ""}`;
      ui.setStrip({ title: pre ? `${Math.ceil((s.goAt - now) / 1000)}…` : mine ? "You're it" : "Run", line, it: mine, quit, hold });
    } else if (s.game === "race") {
      const pin = s.pin!, my = Math.round(Math.hypot(h.player.pos.x - pin.x, h.player.pos.z - pin.z)), th = L.dist[o];
      ui.setStrip({ title: pre ? `${Math.ceil((s.goAt - now) / 1000)}…` : `To ${pin.name}`, line: `${my} m${th != null ? ` · ${oname} ${th} m` : ""} · ${fmt(s.endsAt - now)}${!s.wheels ? " · on foot" : ""}`, quit, hold });
      ui.marker(ui.mkPin, clearOfStrip(screenAt(pinV.set(pin.x, h.floorAt(pin.x, pin.z), pin.z), 3)), `${pin.name} · ${my} m`, "pin");
    } else {
      const W = `You ${L.wins[me()] ?? 0} – ${L.wins[o] ?? 0} ${oname}`;
      const reveal = Date.now() < L.revealUntil ? L.reveal : "";
      const canPick = !pre && !reveal && now < L.roundEnds;
      ui.setStrip({ title: pre ? `${Math.ceil((s.goAt - now) / 1000)}…` : "Rock Paper Scissors", line: W, quit, hold });
      ui.showRps({ round: L.round, wins: W, left: L.roundEnds - now, mine: L.mine, reveal, canPick }, pick);
    }
  }

  const api = {
    update,
    /** A race with wheels allowed is running (Story Mode lends the free kick scooter for it: scooter/index.ts). */
    wheelsRace: () => !!live && live.s.game === "race" && !!live.s.wheels,
    /** QA (scripts/qa/challenge.cjs): read-only state plus the same actions the keys/buttons take. */
    debug: {
      state: () => ({ target, picker: picker?.id ?? null, outgoing, incoming: incoming && { id: incoming.id, from: incoming.from, game: incoming.game }, live: live && { gid: live.s.gid, game: live.s.game, it: live.it, itMs: live.itMs, pin: live.s.pin, goAt: live.s.goAt, endsAt: live.s.endsAt, wins: live.wins, round: live.round }, lastEnd: lastEnd?.msg ?? null, pill: ui.pill.hidden ? null : ui.pill.textContent, invite: ui.inv.hidden ? null : ui.inv.textContent, results: ui.res.hidden ? null : ui.res.textContent, strip: ui.strip.hidden ? null : ui.strip.textContent }),
      log: () => log.slice(), ask, reply, quit, pick, openPicker: () => target && openPicker(target),
      /** Where a remote player's name tag is on screen (null when off screen). */
      screenOf: (id: string) => { const r = h.net.remotes.get(id); const p = r && screenAt(r.avatar.root.position, 1.9); return p && !p.edge ? { x: p.x, y: p.y } : null; },
    },
  };
  (window as unknown as { __gtChallenge?: typeof api.debug }).__gtChallenge = api.debug;
  return api;
}
