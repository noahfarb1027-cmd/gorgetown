/**
 * Phone → Story tab (docs/STORY.md §9): chapter hero, current objective, side quests (track one), requirements,
 * transcripts, the text inbox (threads with initials avatars), switching modes and Restart Story Mode.
 * Also the Settings → Play row for both modes (renderPlaySetting) and the Restart confirmation (confirmRestart).
 */
import { isOpenWorld, isStory, switchMode, wipeStoryLocal, openWorldName, setOpenWorldName } from "../mode";
import { restartStory } from "./account";
import { track } from "../analytics";
import type { Story } from "./engine";
import { cast } from "./cast";
import { avatar, esc, overlayGuard, transcriptCard, transcriptHtml } from "./ui";
import { CHAPTERS } from "./quests";
import * as S from "./state";
import { YEAR_NAME } from "./types";
import { decisionsHtml, photos, yearbookHtml } from "./yearbook";
import { decisions } from "./branches";

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };

export function renderStoryTab(el: HTMLElement, story: Story, close: () => void) {
  el.classList.add("sy-tab");
  let sub: "story" | "inbox" | "record" = "story";
  const draw = () => {
    const v = story.view(), s = v.s;
    if (s.mode !== "story") {
      el.innerHTML = `<div class="sy-hero"><div class="sy-k">STORY MODE</div><h3>Four Years on the Hill</h3><p>Quests on the real campus, a cast of characters, and choices that change your path. 3–6 hours, saved as you go${s.ch || Object.keys(s.done).length ? " — your story is where you left it" : ""}.</p></div>
        <div class="sy-row" style="display:flex;gap:8px;margin-top:12px">${s.intro ? `<button class="sy-btn go" data-a="resume">Resume story</button>` : `<button class="sy-btn go" data-a="new">Start move-in day</button>`}</div>`;
      return wire();
    }
    const tabs = `<nav class="ph-tabs" style="margin-top:12px">${(["story", "inbox", "record"] as const).map((t) => `<button class="${t === sub ? "on" : ""}" data-sub="${t}">${t === "story" ? "Quests" : t === "inbox" ? `Texts (${s.inbox.length})` : "Record"}</button>`).join("")}</nav>`;
    const c = v.chapter;
    const hero = `<div class="sy-hero"><div class="sy-k">${esc(v.kicker)}</div><h3>${esc(s.gradAt ? "Alum" : c.title)}</h3><p>${esc(v.college?.short ?? "College: undecided")}${v.club ? ` · ${esc(v.club.name)}` : ""}${v.home ? ` · ${esc(v.home.name)}` : ""}</p>
      <p>GPA <b>${v.gpa?.toFixed(2) ?? "—"}</b> · Credits <b>${v.credits.earned}</b>${v.credits.pending ? ` (+${v.credits.pending})` : ""}/120 · Points <b>${v.pts.toLocaleString()}</b></p></div>`;
    let body = "";
    if (sub === "story") {
      const q = v.current, o = q ? S.objOf(q, s) : null;
      body += `<div class="sy-sec">NOW</div>`;
      body += q ? `<div class="sy-q">${avatar(cast(q.from), true)}<div><b>${esc(q.title)}</b><small>${esc(o?.t ?? "")}${q.id === "tut_orient" ? ` · ${esc(v.kicker.toLowerCase())}` : ` · step ${(s.prog[q.id]?.o ?? 0) + 1} of ${q.objs.length}`}</small>${q.sms ? `<small>${esc(q.sms)}</small>` : ""}</div>${s.tracked ? `<button data-track="">Track</button>` : ""}</div>`
        : s.gradAt ? `<p class="ph-s">You graduated${s.gradScore ? ` with a graduation score of ${s.gradScore.toLocaleString()}` : ""}. 🎓</p>` : `<p class="ph-s">Semester wrapping up…</p>`;
      body += `<div class="sy-sec">SIDE QUESTS</div>` + (v.sides.length ? v.sides.map((x) => { const so = S.objOf(x, s); return `<div class="sy-q">${avatar(cast(x.from), true)}<div><b>${esc(x.title)}</b><small>${esc(so?.t ?? "")} · +${x.reward.pts} pts</small></div><button data-track="${esc(x.id)}">${s.tracked === x.id ? "Tracking" : "Track"}</button></div>`; }).join("") : `<p class="ph-s">None open right now.</p>`);
      body += `<div class="sy-sec">GRADUATION REQUIREMENTS</div>` + v.reqs.map((r) => `<div class="sy-req ${r.ok ? "ok" : ""}"><i>${r.ok ? "✓" : "○"}</i><div>${esc(r.label)}<small>${esc(r.detail)}</small></div></div>`).join("");
    } else if (sub === "inbox") {
      const msgs = s.inbox.slice().reverse().slice(0, 80);
      body += `<div class="sy-sec">TEXTS</div>` + (msgs.map((m) => { const p = cast(m.from); return `<div class="sy-thread">${avatar(p, true)}<div class="sy-bub"><b>${esc(p.name)}</b> <span class="ph-s" style="font-size:11px">${esc(p.role)}</span><time>${ago(m.at)}</time><p>${esc(m.text)}</p></div></div>`; }).join("") || `<p class="ph-s">No texts yet.</p>`);
    } else {
      body += `<div class="sy-sec">TRANSCRIPTS</div>` + (s.transcripts.length ? s.transcripts.map((t) => { const ch = CHAPTERS[t.ch]; return `<div class="sy-q"><div><b>${esc(YEAR_NAME[ch.year])} ${esc(ch.term)} — ${esc(ch.title)}</b><small>${t.credits} credits · term GPA ${t.gpa?.toFixed(2) ?? "—"}</small></div><button data-tr="${t.ch}">View</button></div>`; }).join("") : `<p class="ph-s">Your first grade report arrives at the end of Freshman Fall.</p>`);
      const live = S.makeTranscript(s, s.ch);
      if (!s.gradAt && CHAPTERS[s.ch].courses.length) body += `<div class="sy-sec">THIS SEMESTER (IN PROGRESS)</div><div style="margin-top:-4px">${transcriptHtml(live, CHAPTERS[s.ch], { gpa: v.gpa, credits: v.credits.earned }).replace(/<div class="sy-k">OFFICE.*?<\/h2>/, "")}</div>`;
      const yb = photos();
      body += `<div class="sy-sec">YEARBOOK (${yb.length})</div>` + (yb.length ? `<div class="sy-yb-mini">${yearbookHtml(yb, { name: "", classYear: S.classYear(s) }).replace(/<div class="sy-k">.*?<\/h2>/s, "")}</div>` : `<p class="ph-s">Big days leave a photo here: move-in, Convocation, Dragon Day, Homecoming, Slope Day — and whatever campus throws at you.</p>`);
      const dec = decisions(s);
      body += `<div class="sy-sec">YOUR CHOICES (${dec.length})</div>` + (dec.length ? `<div style="margin-top:-8px">${decisionsHtml(dec).replace(/<div class="sy-k".*?<\/div>/, "")}</div><p class="ph-s" style="margin-top:6px">◆ marks a choice the story remembers: it changes later quests.</p>` : `<p class="ph-s">Your big choices — college, Riley, your club, your summers — collect here as you make them.</p>`);
      body += `<div class="sy-sec">STORY</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="sy-btn" data-a="switch">Switch to open world</button><button class="sy-btn" data-a="restart">Restart Story Mode…</button></div>`;
    }
    el.innerHTML = hero + tabs + body;
    wire();
  };
  const wire = () => {
    el.querySelectorAll<HTMLButtonElement>("[data-sub]").forEach((b) => (b.onclick = () => { sub = b.dataset.sub as typeof sub; draw(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-track]").forEach((b) => (b.onclick = () => { story.trackQuest(b.dataset.track || null); draw(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-tr]").forEach((b) => (b.onclick = () => { const s = story.s; const t = s.transcripts.find((x) => x.ch === +b.dataset.tr!); if (t) { close(); void transcriptCard(t, CHAPTERS[t.ch], { gpa: S.cumulativeGpa(s), credits: S.credits(s).earned }, "Close"); } }));
    el.querySelector<HTMLButtonElement>("[data-a=resume]")?.addEventListener("click", () => { story.setMode("story"); close(); });
    el.querySelector<HTMLButtonElement>("[data-a=new]")?.addEventListener("click", () => { close(); void story.startNew(); });
    el.querySelector<HTMLButtonElement>("[data-a=switch]")?.addEventListener("click", () => switchMode("open_world"));
    el.querySelector<HTMLButtonElement>("[data-a=restart]")?.addEventListener("click", () => { close(); void confirmRestart(); });
  };
  draw();
}

/**
 * Settings → Play (both modes): which mode you're in and the way to the other one (back through the title card),
 * plus, in Story Mode, "Restart Story Mode" — the only way to make a new student (confirmRestart).
 */
export function renderPlaySetting(el: HTMLElement, story: Story, close: () => void) {
  if (isOpenWorld()) {
    el.innerHTML = `<div class="ph-stat"><span>Open world<small class="ph-s"> · no account, saved on this device</small></span><button class="ph-go" data-sw>Play Story Mode</button></div>
      <p class="ph-s">Story Mode is a separate game: its own student, Bux and progress, saved to a Cornell sign-in. You'll still see everyone live in both.</p>
      <div class="ph-stat"><span>Your name on the map</span><span class="ph-name"><input data-owname maxlength="22" autocomplete="off" spellcheck="false" value="${esc(openWorldName())}" aria-label="Your name on the map"><button class="ph-go" data-owsave>Save</button></span></div>`;
    const inp = el.querySelector<HTMLInputElement>("[data-owname]")!;
    el.querySelector<HTMLButtonElement>("[data-owsave]")!.onclick = () => { if (setOpenWorldName(inp.value)) location.reload(); }; // rejoin with the new name (same tab: straight back in)
  } else {
    const s = story.s, started = s.intro || Object.keys(s.done).length > 0;
    el.innerHTML = `<div class="ph-stat"><span>Story Mode<small class="ph-s"> · ${started ? `${esc(S.chapter(s).title)}` : "move-in day"}</small></span><button class="ph-go" data-sw>Switch to open world</button></div>
      <div class="ph-stat"><span>Restart Story Mode<small class="ph-s"> · a new student, from move-in day</small></span><button class="ph-go ph-danger" data-restart>Restart…</button></div>`;
    el.querySelector<HTMLButtonElement>("[data-restart]")!.onclick = () => { close(); void confirmRestart(); };
  }
  el.querySelector<HTMLButtonElement>("[data-sw]")!.onclick = () => { const ow = isOpenWorld(); track("mode_switch", { from: ow ? "open_world" : "story" }); switchMode(ow ? "story" : "open_world"); };
}

/**
 * Restart Story Mode, after a clear confirmation: the story save (here and on the account) and the student's look are
 * wiped; Bux, items you bought and dorm decor stay with the account. Reloads into Story Mode, where the creator shows.
 */
export function confirmRestart(): Promise<boolean> {
  if (!isStory()) return Promise.resolve(false);
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-scrim";
    el.innerHTML = `<div class="sy-card sy-restart" role="alertdialog" aria-modal="true" aria-labelledby="sy-rs-h" aria-describedby="sy-rs-p"><div class="sy-k">STORY MODE · RESTART</div><h2 class="sy-h" id="sy-rs-h">Start Story Mode over?</h2>
      <p class="sy-p" id="sy-rs-p">This <b>erases your story</b> — every chapter, choice, grade, text and yearbook photo — and <b>your student</b>, so you can make a new one and start again from move-in day. It can't be undone.</p>
      <p class="sy-p">Your Bux, the items you bought and your dorm decor stay with your account. Quest rewards you already got aren't paid twice. The open world is not affected.</p>
      <label class="sy-confirm"><input type="checkbox" data-ok> I understand my story and student will be erased</label>
      <p class="sy-p sy-err" role="alert"></p>
      <div class="sy-row"><button class="sy-btn" data-a="no">Keep my story</button><button class="sy-btn sy-danger" data-a="yes" disabled>Erase and restart</button></div></div>`;
    const done = (v: boolean) => { close(); res(v); };
    const close = overlayGuard(el, (e) => { if (e.code === "Escape") done(false); });
    const yes = el.querySelector<HTMLButtonElement>("[data-a=yes]")!, ok = el.querySelector<HTMLInputElement>("[data-ok]")!;
    ok.onchange = () => { yes.disabled = !ok.checked; };
    el.querySelector<HTMLButtonElement>("[data-a=no]")!.onclick = () => done(false);
    el.querySelector<HTMLButtonElement>("[data-a=no]")!.focus();
    yes.onclick = async () => {
      yes.disabled = true; yes.textContent = "Erasing…";
      const err = await restartStory();
      if (err) { el.querySelector<HTMLElement>(".sy-err")!.textContent = err; yes.textContent = "Erase and restart"; yes.disabled = false; return; }
      track("story_restart");
      wipeStoryLocal();
      res(true);
      location.reload(); // same tab: straight back into Story Mode (mode.ts), where the creator shows
    };
  });
}
