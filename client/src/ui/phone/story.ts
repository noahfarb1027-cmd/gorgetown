/**
 * Story Mode inside the Phone (ui/phone/index.ts) — no Story tab of its own and no sub-tabs:
 *  - Home leads with the current objective (storyLead),
 *  - Activities lists the current quest and the side quests (storyQuests, with Track),
 *  - Inbox already holds every story text (story/engine.ts pushes them to ui/inbox.ts),
 *  - Collection carries the record: graduation requirements, transcripts, yearbook, choices (storyRecord).
 * Mode switching and Restart Story Mode stay in Settings (story/phone_tab.ts renderPlaySetting, via settings.extra).
 * Reuses the story's own card styles (story/story.css `.sy-tab …`).
 */
import type { Story } from "../../story/engine";
import { cast } from "../../story/cast";
import { avatar, esc, transcriptCard } from "../../story/ui";
import { CHAPTERS } from "../../story/quests";
import * as S from "../../story/state";
import { YEAR_NAME } from "../../story/types";
import { decisionsHtml, photos, yearbookHtml } from "../../story/yearbook";
import { decisions } from "../../story/branches";

export interface StoryLead { kicker: string; title: string; text: string; who: string; sms?: string }

/** The one line Home leads with in Story Mode (null when there is no current objective). */
export function storyLead(story: Story): StoryLead | null {
  const v = story.view(), s = v.s, q = v.current;
  if (!q) return s.gradAt ? { kicker: "STORY · ALUM", title: "You graduated", text: s.gradScore ? `Graduation score ${s.gradScore.toLocaleString()}.` : "Congratulations.", who: "" } : null;
  const o = S.objOf(q, s);
  const step = q.id === "tut_orient" ? v.kicker.toLowerCase() : `step ${(s.prog[q.id]?.o ?? 0) + 1} of ${q.objs.length}`;
  return { kicker: `STORY · ${v.kicker}`.toUpperCase(), title: q.title, text: `${o?.t ?? ""}${o?.t ? " · " : ""}${step}`, who: avatar(cast(q.from), true) };
}

/** Activities: the current quest and the side quests, each with a clear status. */
export function storyQuests(story: Story): string {
  const v = story.view(), s = v.s, q = v.current;
  const rows: string[] = [];
  if (q) {
    const o = S.objOf(q, s);
    rows.push(`<div class="pn-item">${avatar(cast(q.from), true)}<div class="pn-main"><span class="pn-tag now">Now</span><div class="pn-t">${esc(q.title)}</div><div class="pn-s">${esc(o?.t ?? "")}</div></div>${s.tracked ? `<button class="pn-btn ghost" data-track="">Track</button>` : `<span class="pn-state">Tracking</span>`}</div>`);
  }
  for (const x of v.sides) {
    const so = S.objOf(x, s), on = s.tracked === x.id;
    rows.push(`<div class="pn-item">${avatar(cast(x.from), true)}<div class="pn-main"><span class="pn-tag">Side quest · +${x.reward.pts} pts</span><div class="pn-t">${esc(x.title)}</div><div class="pn-s">${esc(so?.t ?? "")}</div></div>${on ? `<span class="pn-state">Tracking</span>` : `<button class="pn-btn ghost" data-track="${esc(x.id)}">Track</button>`}</div>`);
  }
  return rows.join("");
}

/** Collection: the story record, in sections (no sub-tabs). */
export function storyRecord(story: Story): string {
  const v = story.view(), s = v.s;
  let h = `<div class="sy-tab pn-record">`;
  h += `<p class="pn-s">${esc(v.college?.short ?? "College: undecided")}${v.club ? ` · ${esc(v.club.name)}` : ""}${v.home ? ` · ${esc(v.home.name)}` : ""}<br>GPA <b>${v.gpa?.toFixed(2) ?? "—"}</b> · Credits <b>${v.credits.earned}</b>/120 · Points <b>${v.pts.toLocaleString()}</b></p>`;
  h += `<h4 class="pn-h">Graduation requirements</h4>` + v.reqs.map((r) => `<div class="sy-req ${r.ok ? "ok" : ""}"><i>${r.ok ? "✓" : "○"}</i><div>${esc(r.label)}<small>${esc(r.detail)}</small></div></div>`).join("");
  h += `<h4 class="pn-h">Transcripts</h4>` + (s.transcripts.length ? s.transcripts.map((t) => { const ch = CHAPTERS[t.ch]; return `<div class="sy-q"><div><b>${esc(YEAR_NAME[ch.year])} ${esc(ch.term)}: ${esc(ch.title)}</b><small>${t.credits} credits · term GPA ${t.gpa?.toFixed(2) ?? "—"}</small></div><button data-tr="${t.ch}">View</button></div>`; }).join("") : `<p class="pn-s">Your first grade report arrives at the end of Freshman Fall.</p>`);
  const yb = photos();
  h += `<h4 class="pn-h">Yearbook</h4>` + (yb.length ? `<div class="sy-yb-mini">${yearbookHtml(yb, { name: "", classYear: S.classYear(s) }).replace(/<div class="sy-k">.*?<\/h2>/s, "")}</div>` : `<p class="pn-s">Big days leave a photo here.</p>`);
  const dec = decisions(s);
  h += `<h4 class="pn-h">Your choices</h4>` + (dec.length ? `<div>${decisionsHtml(dec).replace(/<div class="sy-k".*?<\/div>/, "")}</div>` : `<p class="pn-s">Your big choices collect here as you make them.</p>`);
  return h + `</div>`;
}

/** Wire the story buttons inside `el` (Track, transcript View). */
export function wireStory(el: HTMLElement, story: Story, redraw: () => void, close: () => void) {
  el.querySelectorAll<HTMLButtonElement>("[data-track]").forEach((b) => (b.onclick = () => { story.trackQuest(b.dataset.track || null); redraw(); }));
  el.querySelectorAll<HTMLButtonElement>("[data-tr]").forEach((b) => (b.onclick = () => {
    const s = story.s, t = s.transcripts.find((x) => x.ch === +b.dataset.tr!);
    if (t) { close(); void transcriptCard(t, CHAPTERS[t.ch], { gpa: S.cumulativeGpa(s), credits: S.credits(s).earned }, "Close"); }
  }));
}
