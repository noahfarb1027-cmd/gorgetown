/**
 * Phone → Story tab (docs/STORY.md §9): chapter hero, current objective, side quests (track one), requirements,
 * transcripts, the text inbox (threads with initials avatars), and the Story / Free roam switch.
 */
import type { Story } from "./engine";
import { cast } from "./cast";
import { avatar, esc, transcriptCard, transcriptHtml } from "./ui";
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
      el.innerHTML = `<div class="sy-hero"><div class="sy-k">STORY MODE</div><h3>A guided campaign</h3><p>Story Mode is an optional guided campaign: quests on the real campus, a cast of characters, and choices that change your path. 3–6 hours, saved on this device${s.ch || Object.keys(s.done).length ? " — your story is where you left it" : ""}.</p></div>
        <div class="sy-row" style="display:flex;gap:8px;margin-top:12px">${Object.keys(s.done).length ? `<button class="sy-btn go" data-a="resume">Resume story</button><button class="sy-btn" data-a="new">Start over</button>` : `<button class="sy-btn go" data-a="new">Start Story Mode</button>`}</div>
        <p class="ph-s" style="margin-top:10px">You're in free roam. Everything else in the game works the same either way.</p>`;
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
      body += `<div class="sy-sec">STORY</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="sy-btn" data-a="free">Switch to free roam</button><button class="sy-btn" data-a="new">Start over</button></div>`;
    }
    el.innerHTML = hero + tabs + body;
    wire();
  };
  const wire = () => {
    el.querySelectorAll<HTMLButtonElement>("[data-sub]").forEach((b) => (b.onclick = () => { sub = b.dataset.sub as typeof sub; draw(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-track]").forEach((b) => (b.onclick = () => { story.trackQuest(b.dataset.track || null); draw(); }));
    el.querySelectorAll<HTMLButtonElement>("[data-tr]").forEach((b) => (b.onclick = () => { const s = story.s; const t = s.transcripts.find((x) => x.ch === +b.dataset.tr!); if (t) { close(); void transcriptCard(t, CHAPTERS[t.ch], { gpa: S.cumulativeGpa(s), credits: S.credits(s).earned }, "Close"); } }));
    el.querySelector<HTMLButtonElement>("[data-a=resume]")?.addEventListener("click", () => { story.setMode("story"); close(); });
    el.querySelector<HTMLButtonElement>("[data-a=new]")?.addEventListener("click", () => {
      if (Object.keys(story.s.done).length && !confirm("Start a new story from move-in day? Your current story progress on this device is erased (Bux and decor you earned stay).")) return;
      close(); void story.startNew();
    });
    el.querySelector<HTMLButtonElement>("[data-a=free]")?.addEventListener("click", () => { story.setMode("free"); draw(); });
  };
  draw();
}

/** Settings row: Story / Free roam switch. */
export function renderModeSetting(el: HTMLElement, story: Story, close: () => void) {
  const on = story.mode === "story";
  el.innerHTML = `<div class="ph-stat"><span>Game mode</span><span class="ph-seg"><button data-sm="story" class="${on ? "on" : ""}">Story</button><button data-sm="free" class="${!on ? "on" : ""}">Free roam</button></span></div>`;
  el.querySelectorAll<HTMLButtonElement>("[data-sm]").forEach((b) => (b.onclick = () => {
    const m = b.dataset.sm as "story" | "free"; if (m === story.mode) return;
    if (m === "story" && !story.s.intro) { close(); void story.startNew(); return; }
    story.setMode(m); renderModeSetting(el, story, close);
  }));
}
