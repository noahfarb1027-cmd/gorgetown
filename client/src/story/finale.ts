/**
 * Commencement finale (docs/STORY.md §6): name called → cap toss (mortarboards + confetti) → credits roll while the
 * real campus drifts past behind it (the host teleports the player between real spots) → diploma card.
 */
import "./story.css";
import { esc, overlayGuard } from "./ui";

export interface FinaleData {
  name: string; college: string; classYear: number; gpa: number | null; honors: string | null; score: number; points: number; credits: number;
  cast: { name: string; role: string }[]; tour: { name: string; x: number; z: number }[]; stats: [string, string][]; bux: number;
  /** yearbook page html (yearbook.ts), shown between the credits and the diploma */
  yearbook?: string;
  /** branches (branches.ts): who's in the stands for you, and where your choices led */
  riley?: string; epilogue?: string[]; decisions?: [string, string][];
}

const CAP = `<svg viewBox="0 0 48 48" width="46" height="46"><path d="M24 8 2 18l22 10 22-10z" fill="#1b1b1f"/><path d="M12 23v9c0 3 5.4 6 12 6s12-3 12-6v-9l-12 5z" fill="#2a2a30"/><path d="M42 20v11" stroke="#c9a23a" stroke-width="2"/><circle cx="42" cy="33" r="2.4" fill="#c9a23a"/></svg>`;

export function playFinale(d: FinaleData, travel: (x: number, z: number) => void): Promise<void> {
  return new Promise((res) => {
    const el = document.createElement("div"); el.className = "sy-grad";
    el.innerHTML = `<div class="sy-veil"></div><div class="sy-call"><div class="sy-k" style="color:rgba(255,255,255,.8)">COMMENCEMENT · SCHOELLKOPF FIELD</div><h1>${esc(d.name)}</h1><p>${esc(d.college)} · Class of ${d.classYear}${d.honors ? ` · <i>${esc(d.honors)}</i>` : ""}</p>${d.riley ? `<p class="sy-riley">${esc(d.riley)}</p>` : ""}</div><button class="sy-skip">Skip ›</button>`;
    const release = overlayGuard(el, (e) => { if (e.code === "Escape") skip(); });
    const call = el.querySelector<HTMLElement>(".sy-call")!;
    let raf = 0, phase = 0, over = false;
    const timers: number[] = [];
    const later = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));

    // ── cap toss: mortarboards and confetti with simple ballistic motion ──
    type P = { n: HTMLElement; x: number; y: number; vx: number; vy: number; r: number; vr: number };
    const parts: P[] = [];
    const W = () => el.clientWidth || innerWidth, H = () => el.clientHeight || innerHeight;
    function toss() {
      for (let i = 0; i < 26; i++) {
        const n = document.createElement("div"); n.className = "sy-cap"; n.innerHTML = CAP; el.appendChild(n);
        parts.push({ n, x: W() * (0.15 + Math.random() * 0.7), y: H() + 40, vx: (Math.random() - 0.5) * 220, vy: -(H() * 1.05 + Math.random() * H() * 0.5), r: Math.random() * 360, vr: (Math.random() - 0.5) * 540 });
      }
      for (let i = 0; i < 90; i++) {
        const n = document.createElement("div"); n.className = "sy-conf"; n.style.background = ["#b31b1b", "#f4f1ea", "#c9a23a", "#e0484a"][i % 4]; el.appendChild(n);
        parts.push({ n, x: W() * Math.random(), y: -20 - Math.random() * H() * 0.6, vx: (Math.random() - 0.5) * 60, vy: 60 + Math.random() * 120, r: Math.random() * 360, vr: (Math.random() - 0.5) * 720 });
      }
    }
    let lastT = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
      for (const p of parts) {
        const cap = p.n.classList.contains("sy-cap");
        p.vy += (cap ? H() * 1.1 : 40) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt;
        p.n.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.r}deg)`;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    // ── credits roll over the real campus ──
    function credits() {
      phase = 2;
      call.style.transition = "opacity .8s"; call.style.opacity = "0";
      const roll = document.createElement("div"); roll.className = "sy-roll";
      const tourHtml = d.tour.map((t) => `<p class="sy-place">${esc(t.name)}</p>`).join("");
      roll.innerHTML = `<div class="sy-roll-in">
        <h2>Four Years on the Hill</h2><p>A Gorge Town story</p>
        <h3>Starring</h3><p><b>${esc(d.name)}</b><br>${esc(d.college)}, Class of ${d.classYear}</p>
        <h3>With</h3>${d.cast.map((c) => `<p>${esc(c.name)} <span style="opacity:.7">— ${esc(c.role)}</span></p>`).join("")}
        <h3>Filmed on location</h3>${tourHtml}
        <h3>Your record</h3>${d.stats.map(([k, v]) => `<p>${esc(k)}: <b>${esc(v)}</b></p>`).join("")}
        ${d.decisions?.length ? `<h3>Your choices</h3>${d.decisions.map(([k, v]) => `<p>${esc(k)}<br><span style="opacity:.75">${esc(v)}</span></p>`).join("")}` : ""}
        <h3>Thanks</h3><p>Every real building, gorge and tradition in this game belongs to the place that inspired it.</p><p>All characters are invented. No geese were harmed.</p>
        <h2 style="margin-top:80px">Congratulations.</h2></div>`;
      el.appendChild(roll);
      const inner = roll.querySelector<HTMLElement>(".sy-roll-in")!;
      const dur = 46000, t0 = performance.now();
      let stop = 0;
      const step = () => {
        const f = Math.min(1, (performance.now() - t0) / dur);
        inner.style.transform = `translateY(${-f * (inner.offsetHeight + H())}px)`;
        const i = Math.min(d.tour.length - 1, Math.floor(f * d.tour.length));
        if (i !== stop && d.tour[i]) { stop = i; const t = d.tour[i]; travel(t.x, t.z); }
        if (f < 1 && !over) requestAnimationFrame(step); else if (!over) yearbook();
      };
      if (d.tour[0]) travel(d.tour[0].x, d.tour[0].z);
      requestAnimationFrame(step);
    }

    // ── the yearbook page: your memory photos (skip / Next → the diploma) ──
    function yearbook() {
      if (phase >= 3) return;
      if (!d.yearbook) return diploma();
      phase = 3;
      el.querySelector(".sy-roll")?.remove();
      const card = document.createElement("div"); card.className = "sy-scrim sy-yb-wrap"; card.style.background = "rgba(14,15,13,.55)";
      card.innerHTML = `<div class="sy-card sy-yb-card" role="dialog">${d.yearbook}<div class="sy-row" style="justify-content:flex-end"><button class="sy-btn go" data-a="yb-next">Next: your diploma ›</button></div></div>`;
      el.appendChild(card);
      card.querySelector<HTMLButtonElement>("[data-a=yb-next]")!.onclick = diploma;
    }
    function diploma() {
      if (phase === 4) return; phase = 4;
      el.querySelector(".sy-roll")?.remove(); el.querySelector(".sy-skip")?.remove(); el.querySelector(".sy-yb-wrap")?.remove();
      const card = document.createElement("div"); card.className = "sy-scrim"; card.style.background = "rgba(14,15,13,.55)";
      card.innerHTML = `<div class="sy-card sy-diploma" role="dialog"><div class="sy-k">THE TRUSTEES OF GORGE TOWN, UPON THE RECOMMENDATION OF THE FACULTY, CONFER UPON</div>
        <h2 class="sy-h">${esc(d.name)}</h2><p class="sy-p">the degree of <b>Bachelor</b>, ${esc(d.college)}${d.honors ? `, <i>${esc(d.honors)}</i>` : ""}, with all the rights and privileges thereto.</p>
        <div class="sy-seal"></div>
        <div class="sy-stats"><div><b>${d.gpa?.toFixed(2) ?? "—"}</b><span>GPA</span></div><div><b>${d.points.toLocaleString()}</b><span>Points</span></div><div><b>${d.score.toLocaleString()}</b><span>Grad score</span></div></div>
        ${d.epilogue?.length ? `<p class="sy-note sy-epi" style="text-align:left">${d.epilogue.map(esc).join("<br>")}</p>` : ""}
        <p class="sy-note">Class of ${d.classYear} · ${d.credits} credits · graduation gift +${d.bux.toLocaleString()} Bux. Your story stays in Phone → Story; campus is yours to roam.</p>
        <div class="sy-row" style="justify-content:center"><button class="sy-btn go">Back to campus</button></div></div>`;
      el.appendChild(card);
      card.querySelector<HTMLButtonElement>(".sy-btn")!.onclick = finish;
    }
    function finish() { if (over) return; over = true; cancelAnimationFrame(raf); timers.forEach(clearTimeout); release(); res(); }
    function skip() { if (phase < 3) yearbook(); else diploma(); }
    el.querySelector<HTMLButtonElement>(".sy-skip")!.onclick = skip;

    later(2600, () => { phase = 1; toss(); });
    later(8200, () => { if (phase < 2) credits(); });
  });
}
