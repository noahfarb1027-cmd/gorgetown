/**
 * 9:16 share card (1080×1920) drawn on a canvas: cream paper, serif headline, the result, a small game mark and
 * the referral link. No university marks. Offered through the Web Share API (files) with a download fallback.
 */
import { GAME } from "../../../shared/config";
import type { Activity, ActivityResult } from "./types";
import type { Outcome } from "./wallet";

export interface ShareInput {
  activity: Activity;
  result: ActivityResult;
  outcome: Outcome | null;
  name: string;
  referral?: string | null;
}

const W = 1080, H = 1920, M = 96;
const SERIF = `"Instrument Serif", "Playfair Display", Georgia, serif`, SANS = `"DM Sans", Inter, system-ui, sans-serif`;
const INK = "#1e1f1b", PAPER = "#f3efe7", RED = "#b31b1b", MUTED = "#6c675c", RULE = "#d0c9b9";

export const isTimeLike = (s: string) => /^\d{1,2}:\d{2}(\.\d+)?$/.test(s.trim());
const lowerThe = (t: string) => t.replace(/^The /, "the ");

/** "Noah F passed the Swim Test in 1:42.3" / "Noah F played Lynah Rink Shootout". */
export function shareSentence(a: Activity, r: ActivityResult, name: string): { line: string; usesDisplay: boolean } {
  const t = lowerThe(a.title);
  if (a.key === "swim_test") return r.passed ? { line: `${name} passed ${t}${isTimeLike(r.display) ? ` in ${r.display}` : ""}`, usesDisplay: isTimeLike(r.display) } : { line: `${name} took ${t}`, usesDisplay: false };
  if (r.passed && isTimeLike(r.display)) return { line: `${name} finished ${t} in ${r.display}`, usesDisplay: true };
  return { line: `${name} ${r.passed ? "conquered" : "took on"} ${t}`, usesDisplay: false };
}

export function referralUrl(code?: string | null) { return `https://${GAME.domain}/${code ? `?ref=${encodeURIComponent(code)}` : ""}`; }

function wrap(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/), lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? cur + " " + w : w;
    if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}
function fitFont(g: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number, start: number, min: number, family: string, style = "") {
  for (let s = start; s >= min; s -= 4) {
    g.font = `${style} 400 ${s}px ${family}`;
    const lines = wrap(g, text, maxW);
    if (lines.length <= maxLines && lines.every((l) => g.measureText(l).width <= maxW)) return { size: s, lines };
  }
  g.font = `${style} 400 ${min}px ${family}`;
  return { size: min, lines: wrap(g, text, maxW) };
}
function spaced(g: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number, align: "left" | "right" | "center" = "left") {
  const chars = [...text], widths = chars.map((c) => g.measureText(c).width), total = widths.reduce((s, w) => s + w, 0) + spacing * (chars.length - 1);
  let cx = align === "left" ? x : align === "right" ? x - total : x - total / 2;
  const prev = g.textAlign; g.textAlign = "left";
  chars.forEach((c, i) => { g.fillText(c, cx, y); cx += widths[i] + spacing; });
  g.textAlign = prev;
  return total;
}

export async function drawShareCard(inp: ShareInput): Promise<Blob | null> {
  try { await Promise.all([document.fonts.load(`400 120px "Instrument Serif"`), document.fonts.load(`600 30px "DM Sans"`), document.fonts.load(`500 30px "DM Sans"`)]); } catch { /* fallback fonts */ }
  const { activity: a, result: r, outcome: o, name } = inp;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  // paper + soft vignette + grain
  g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
  const vg = g.createRadialGradient(W / 2, H * 0.45, H * 0.2, W / 2, H * 0.5, H * 0.75);
  vg.addColorStop(0, "rgba(255,253,246,0.55)"); vg.addColorStop(1, "rgba(120,100,70,0.12)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  const img = g.getImageData(0, 0, W, H), d = img.data;
  let seed = 1234567;
  for (let i = 0; i < d.length; i += 4) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; const n = ((seed >> 8) & 15) - 7; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  g.fillStyle = RED; g.fillRect(0, 0, W, 14);

  // masthead
  g.fillStyle = INK; g.textBaseline = "alphabetic";
  g.font = `600 30px ${SANS}`;
  spaced(g, GAME.displayName.toUpperCase(), M, 120, 6);
  g.fillStyle = MUTED; g.font = `500 28px ${SANS}`;
  const date = new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" }).toUpperCase();
  spaced(g, date, W - M, 120, 5, "right");
  g.fillStyle = INK; g.fillRect(M, 148, W - 2 * M, 4); g.fillRect(M, 160, W - 2 * M, 1.5);

  // kicker + headline
  let y = 268;
  g.fillStyle = RED; g.font = `600 28px ${SANS}`;
  const kick = a.kicker.toUpperCase();
  const kw = g.measureText(kick).width + kick.length * 5;
  if (kw > W - 2 * M) g.font = `600 ${Math.floor(28 * (W - 2 * M) / kw)}px ${SANS}`;
  spaced(g, kick, M, y, 5);
  const { line, usesDisplay } = shareSentence(a, r, name);
  g.fillStyle = INK;
  const hd = fitFont(g, line + ".", W - 2 * M, 4, 128, 72, SERIF);
  y += 40;
  for (const l of hd.lines) { y += hd.size * 0.98; g.fillText(l, M - 4, y); }

  // result block
  y += 76;
  g.fillStyle = INK; g.fillRect(M, y, W - 2 * M, 2);
  y += 70;
  g.fillStyle = MUTED; g.font = `600 26px ${SANS}`;
  spaced(g, (r.passed ? "RESULT" : "RESULT · NOT PASSED"), M, y, 6);
  const big = usesDisplay ? r.score.toLocaleString("en-US") : r.display;
  const displayIsNumber = r.display.replace(/[\d,.\s]/g, "") === "";
  const bigUnits = usesDisplay || displayIsNumber ? a.units : `${r.score.toLocaleString("en-US")} ${a.units}`;
  g.fillStyle = INK;
  const bf = fitFont(g, big, W - 2 * M, 2, 300, 120, SERIF);
  for (const l of bf.lines) { y += bf.size * 0.92; g.fillText(l, M - 8, y); }
  if (bigUnits) { y += 84; g.fillStyle = MUTED; g.font = `600 30px ${SANS}`; spaced(g, bigUnits.toUpperCase(), M, y, 7); }

  // stats
  const stats = (r.stats ?? []).slice(0, 3);
  if (stats.length) {
    y += 64;
    g.fillStyle = INK; g.fillRect(M, y, W - 2 * M, 2);
    const cw = (W - 2 * M) / stats.length;
    stats.forEach(([k, v], i) => {
      const x = M + i * cw + (i ? 28 : 0);
      if (i) { g.fillStyle = RULE; g.fillRect(M + i * cw, y + 22, 2, 132); }
      g.fillStyle = MUTED; g.font = `600 23px ${SANS}`; spaced(g, k.toUpperCase().slice(0, 18), x, y + 62, 4);
      g.fillStyle = INK; const vf = fitFont(g, v, cw - 40, 1, 64, 34, SERIF); g.fillText(vf.lines[0] ?? v, x, y + 136);
    });
    y += 170;
    g.fillStyle = RULE; g.fillRect(M, y, W - 2 * M, 2);
  }

  // percentile
  if (o?.rankPct != null && !o.rejected) {
    y += 104;
    const verb = /sec|time/i.test(a.units) || isTimeLike(r.display) ? "Faster" : "Better";
    g.font = `400 66px ${SERIF}`;
    const pre = `${verb} than `, pct = `${Math.round(o.rankPct)}%`, post = ` of Cornell`;
    let x = M; g.fillStyle = INK; g.fillText(pre, x, y); x += g.measureText(pre).width;
    g.fillStyle = RED; g.fillText(pct, x, y); x += g.measureText(pct).width;
    g.fillStyle = INK; g.fillText(post, x, y);
  }
  if (o?.newBest) {
    y += 90;
    g.font = `600 26px ${SANS}`;
    const t = "PERSONAL BEST", tw = g.measureText(t).width + t.length * 5 + 40;
    g.fillStyle = RED; g.fillRect(M, y - 40, tw, 58);
    g.fillStyle = "#fff"; spaced(g, t, M + 20, y - 2, 5);
  }

  // footer: game mark + referral
  const fy = H - 250;
  g.fillStyle = INK; g.fillRect(M, fy, W - 2 * M, 2);
  g.font = `400 64px ${SERIF}`; g.fillText(GAME.displayName, M, fy + 96);
  const markW = g.measureText(GAME.displayName).width;
  g.fillStyle = RED; g.save(); g.translate(M + markW + 30, fy + 74); g.rotate(Math.PI / 4); g.fillRect(-9, -9, 18, 18); g.restore();
  g.fillStyle = MUTED; g.font = `500 30px ${SANS}`; g.fillText(GAME.domain, M + markW + 60, fy + 92);
  g.fillStyle = INK; g.font = `400 40px ${SERIF}`;
  g.fillText("Your turn — play free on campus:", M, fy + 158);
  g.fillStyle = RED; g.font = `600 34px ${SANS}`;
  g.fillText(referralUrl(inp.referral).replace(/^https:\/\//, ""), M, fy + 206);

  return await new Promise((res) => c.toBlob((b) => res(b), "image/png"));
}

/** Full-screen share sheet over `layer`: preview + Share (Web Share with files) / Save image / Copy link. */
export function shareSheet(layer: HTMLElement, blob: Blob, inp: ShareInput, onClose: () => void) {
  const url = URL.createObjectURL(blob), link = referralUrl(inp.referral);
  const file = new File([blob], `gorgetown-${inp.activity.key}.png`, { type: "image/png" });
  const text = `${shareSentence(inp.activity, inp.result, inp.name).line}. ${link}`;
  const canFiles = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  const wrapEl = document.createElement("div");
  wrapEl.className = "ga-share";
  wrapEl.innerHTML = `<img alt="Share card" src="${url}"><p>Post it to your story — your link gives friends a head start.</p>
    <div class="ga-actions">${canFiles ? `<button type="button" class="ga-primary" data-s="share">Share</button>` : ""}
      <button type="button" class="${canFiles ? "" : "ga-primary"}" data-s="save">Save image</button>
      <button type="button" data-s="copy">Copy link</button>
      <button type="button" class="ga-ghost" data-s="close">Done</button></div>`;
  layer.innerHTML = ""; layer.appendChild(wrapEl);
  const close = () => { URL.revokeObjectURL(url); onClose(); };
  wrapEl.addEventListener("click", async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-s]"); if (!b) return;
    const s = b.dataset.s;
    if (s === "share") { try { await navigator.share({ files: [file], text, title: GAME.displayName }); } catch { /* cancelled */ } }
    else if (s === "save") { const a = document.createElement("a"); a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove(); }
    else if (s === "copy") { try { await navigator.clipboard.writeText(link); b.textContent = "Copied"; } catch { b.textContent = link; } }
    else if (s === "close") close();
  });
  return { close };
}
