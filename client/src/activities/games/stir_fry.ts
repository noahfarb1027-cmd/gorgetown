/** MORRISON STIR-FRY — an Overcooked-style rush at the wok station in Toni Morrison Hall's dining room (fac 3221).
 *  Tickets arrive with 2–4 ingredients + a sauce (built from today's real menu when the framework passes it);
 *  pick from the bins, toss in the green of the sizzle meter (twice), sauce it, serve before the customer gives up. */
import * as THREE from "three";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { qa } from "../fx";
import { Avatar } from "../../avatar";
import { Batch, canvasTex, Particles, h, css, SERIF, SANS, INK, RED, popText, toScreen, clamp, lerp, damp, chromeRect } from "./stir_fry/kit";

// ───────────────────────── ingredients & sauces ─────────────────────────
type Shape = "floret" | "strip" | "pod" | "cube" | "chunk" | "curl" | "cap" | "leaf" | "coin" | "noodle" | "grain";
interface Ing { id: string; name: string; color: string; color2?: string; shape: Shape; kw: RegExp; protein?: boolean; base?: boolean }
const CORE: Ing[] = [
  { id: "broccoli", name: "Broccoli", color: "#4f8a32", color2: "#6fa543", shape: "floret", kw: /broccoli/i },
  { id: "chicken", name: "Chicken", color: "#e3b67c", shape: "chunk", kw: /chicken/i, protein: true },
  { id: "peppers", name: "Peppers", color: "#d8412b", color2: "#e8b322", shape: "strip", kw: /bell pepper|peppers\b|red pepper|green pepper/i },
  { id: "tofu", name: "Tofu", color: "#efe1bd", shape: "cube", kw: /tofu/i, protein: true },
  { id: "beef", name: "Beef", color: "#7a3f2a", shape: "strip", kw: /beef|steak/i, protein: true },
  { id: "snappeas", name: "Snap Peas", color: "#7cb342", shape: "pod", kw: /snap pea|snow pea|sugar snap/i },
  { id: "mushrooms", name: "Mushrooms", color: "#9b7b5c", color2: "#d9c6a8", shape: "cap", kw: /mushroom|shiitake/i },
  { id: "carrots", name: "Carrots", color: "#ee7d23", shape: "coin", kw: /carrot/i },
  { id: "shrimp", name: "Shrimp", color: "#f08a63", color2: "#f6c3a6", shape: "curl", kw: /shrimp|prawn/i, protein: true },
  { id: "bokchoy", name: "Bok Choy", color: "#6fae4b", color2: "#eef0dc", shape: "leaf", kw: /bok choy|pak choi|baby choy/i },
  { id: "noodles", name: "Noodles", color: "#e9c96a", shape: "noodle", kw: /noodle|lo mein|chow mein|udon|ramen|pad thai|yakisoba|soba/i, base: true },
  { id: "rice", name: "Rice", color: "#f3efe4", shape: "grain", kw: /\brice\b/i, base: true },
];
const EXTRA: Ing[] = [
  { id: "greenbeans", name: "Green Beans", color: "#3f8a3a", shape: "pod", kw: /green bean|string bean/i },
  { id: "onions", name: "Onions", color: "#ece0c6", color2: "#b98ab0", shape: "strip", kw: /onion(?!.*ring)/i },
  { id: "cabbage", name: "Cabbage", color: "#c3d99a", shape: "leaf", kw: /cabbage/i },
  { id: "edamame", name: "Edamame", color: "#86b84a", shape: "pod", kw: /edamame/i },
  { id: "pork", name: "Pork", color: "#d9a07a", shape: "chunk", kw: /\bpork\b/i, protein: true },
  { id: "zucchini", name: "Zucchini", color: "#5f9a3a", color2: "#e8e6b0", shape: "coin", kw: /zucchini|summer squash/i },
  { id: "babycorn", name: "Baby Corn", color: "#f2cf4a", shape: "pod", kw: /\b(baby )?corn\b/i },
  { id: "pineapple", name: "Pineapple", color: "#f5d04a", shape: "chunk", kw: /pineapple/i },
  { id: "spinach", name: "Spinach", color: "#2f6f2a", shape: "leaf", kw: /spinach|kale/i },
  { id: "eggplant", name: "Eggplant", color: "#5a2d5c", color2: "#e9dcb0", shape: "cube", kw: /eggplant/i },
  { id: "cauliflower", name: "Cauliflower", color: "#f1ecd8", shape: "floret", kw: /cauliflower/i },
  { id: "scallions", name: "Scallions", color: "#7bbf4f", shape: "coin", kw: /scallion|green onion/i },
];
interface Sauce { id: string; name: string; color: string; kw: RegExp }
const SAUCES: Sauce[] = [
  { id: "teriyaki", name: "Teriyaki", color: "#5a2a14", kw: /teriyaki/i },
  { id: "sweetchili", name: "Sweet Chili", color: "#e0482a", kw: /sweet chil/i },
  { id: "garlic", name: "Garlic", color: "#e6d39c", kw: /garlic/i },
  { id: "peanut", name: "Peanut", color: "#b8763a", kw: /peanut|satay/i },
  { id: "szechuan", name: "Szechuan", color: "#a51f17", kw: /szechuan|sichuan|schezwan/i },
  { id: "orange", name: "Orange", color: "#ec8a1c", kw: /orange (chicken|sauce|glaze)/i },
  { id: "tso", name: "General Tso", color: "#932a12", kw: /general tso/i },
  { id: "hoisin", name: "Hoisin", color: "#3d1e14", kw: /hoisin/i },
  { id: "gingersoy", name: "Ginger Soy", color: "#4a2a18", kw: /ginger|soy/i },
  { id: "curry", name: "Curry", color: "#e0a52a", kw: /curry/i },
];
const NOT_WOK = /pizza|burger|salad|soup|cake|cookie|brownie|muffin|bagel|sandwich|wrap|pasta|lasagna|ice cream|pie\b|yogurt|cereal|waffle|pancake|omelet|toast|fries|dessert|pudding/i;

interface Dish { title: string; items: string[]; sauce: string | null }
/** Choose today's bins + sauces from the real menu (stir-fry-able items first), padded with the station's staples. */
function stockStation(menu: string[] | undefined, rand: () => number) {
  const all = [...CORE, ...EXTRA], bins: Ing[] = [], sauces: Sauce[] = [], dishes: Dish[] = [];
  const add = (i: Ing) => { if (!bins.includes(i) && bins.length < 8) bins.push(i); };
  const addS = (s: Sauce) => { if (!sauces.includes(s) && sauces.length < 5) sauces.push(s); };
  for (const raw of menu ?? []) {
    const item = String(raw).trim(); if (!item || NOT_WOK.test(item)) continue;
    const ings = all.filter((i) => i.kw.test(item)), sc = SAUCES.find((s) => s.kw.test(item)) ?? null;
    if (!ings.length) continue;
    if (bins.length + ings.filter((i) => !bins.includes(i)).length > 6) continue; // leave room for staples
    ings.forEach(add); if (sc) addS(sc);
    dishes.push({ title: item.length > 30 ? item.slice(0, 29) + "…" : item, items: ings.map((i) => i.id), sauce: sc?.id ?? null });
  }
  const staples = [...CORE]; for (let i = staples.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [staples[i], staples[j]] = [staples[j], staples[i]]; }
  // the station always stocks at least two proteins and one base (rice/noodles)
  while (bins.filter((i) => i.protein).length < 2) { const s = staples.find((i) => i.protein && !bins.includes(i)); if (!s) break; add(s); }
  if (!bins.some((i) => i.base)) { const s = staples.find((i) => i.base); if (s) add(s); }
  for (const s of staples) add(s);
  for (const s of SAUCES.slice(0, 5)) addS(s);
  return { bins, sauces, dishes };
}

// ───────────────────────── tuning ─────────────────────────
const SHIFT = 90, MAX_TICKETS = 4, G0 = 0.6, G1 = 0.84, GP = 0.72, PERFECT = 0.05, MAX_SCORE = 5000;
const SLOT_X = [-1.38, -0.46, 0.46, 1.38], CUST_Z = -1.95, PASS_Z = -1.12, PASS_Y = 1.02;

// ───────────────────────── swatch art (bins + sauce bottles) ─────────────────────────
function swatch(ing: Ing): string {
  const c = document.createElement("canvas"); c.width = 120; c.height = 72; const g = c.getContext("2d")!;
  let s = 7; for (const ch of ing.id) s = (s * 31 + ch.charCodeAt(0)) >>> 0; const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const pan = g.createLinearGradient(0, 0, 0, 72); pan.addColorStop(0, "#d9dcdf"); pan.addColorStop(1, "#a9adb2"); g.fillStyle = pan; g.beginPath(); g.roundRect(2, 4, 116, 64, 9); g.fill();
  g.fillStyle = "#6f7378"; g.beginPath(); g.roundRect(8, 10, 104, 52, 6); g.fill();
  g.save(); g.beginPath(); g.roundRect(8, 10, 104, 52, 6); g.clip();
  const n = ing.shape === "grain" ? 260 : ing.shape === "noodle" ? 34 : 30;
  for (let i = 0; i < n; i++) {
    const x = 8 + R() * 104, y = 10 + R() * 52, a = R() * Math.PI, col = ing.color2 && R() < 0.35 ? ing.color2 : ing.color;
    g.fillStyle = col; g.strokeStyle = col; g.save(); g.translate(x, y); g.rotate(a);
    const sh = (k: number) => { g.fillStyle = `rgba(0,0,0,${k})`; };
    switch (ing.shape) {
      case "floret": for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(Math.cos(k * 1.6) * 4, Math.sin(k * 1.6) * 4, 5, 0, 7); g.fill(); } sh(0.15); g.beginPath(); g.arc(2, 2, 3, 0, 7); g.fill(); break;
      case "strip": g.fillRect(-11, -2.5, 22, 5); sh(0.15); g.fillRect(-11, 1, 22, 1.5); break;
      case "pod": g.beginPath(); g.ellipse(0, 0, 11, 3.6, 0, 0, 7); g.fill(); sh(0.15); g.fillRect(-8, 0, 16, 1); break;
      case "cube": g.fillRect(-6, -6, 12, 12); sh(0.12); g.fillRect(-6, 2, 12, 4); break;
      case "chunk": g.beginPath(); g.moveTo(-7, -3); g.lineTo(-2, -7); g.lineTo(7, -4); g.lineTo(6, 5); g.lineTo(-5, 6); g.closePath(); g.fill(); sh(0.12); g.fillRect(-4, 2, 9, 3); break;
      case "curl": g.lineWidth = 5; g.lineCap = "round"; g.beginPath(); g.arc(0, 0, 6, 0.3, 4.6); g.stroke(); break;
      case "cap": g.beginPath(); g.arc(0, 0, 7, Math.PI, 0); g.fill(); g.fillStyle = ing.color2 ?? "#ddd"; g.fillRect(-2, 0, 4, 5); break;
      case "leaf": g.beginPath(); g.ellipse(0, 0, 12, 6, 0, 0, 7); g.fill(); g.fillStyle = ing.color2 ?? "#eee"; g.fillRect(-12, -1, 18, 2); break;
      case "coin": g.beginPath(); g.arc(0, 0, 6, 0, 7); g.fill(); sh(0.15); g.beginPath(); g.arc(0, 0, 3, 0, 7); g.fill(); break;
      case "noodle": g.lineWidth = 2.6; g.beginPath(); g.moveTo(-26, 0); g.bezierCurveTo(-10, -12, 10, 12, 26, 0); g.stroke(); break;
      case "grain": g.beginPath(); g.ellipse(0, 0, 3, 1.6, 0, 0, 7); g.fill(); break;
    }
    g.restore();
  }
  g.restore();
  return c.toDataURL();
}
function bottle(sc: Sauce): string {
  const c = document.createElement("canvas"); c.width = 40; c.height = 72; const g = c.getContext("2d")!;
  g.fillStyle = "#e9e6dc"; g.fillRect(16, 2, 8, 10); g.fillStyle = sc.color; g.beginPath(); g.moveTo(14, 12); g.lineTo(26, 12); g.lineTo(32, 26); g.lineTo(32, 66); g.quadraticCurveTo(32, 70, 28, 70); g.lineTo(12, 70); g.quadraticCurveTo(8, 70, 8, 66); g.lineTo(8, 26); g.closePath(); g.fill();
  g.fillStyle = "rgba(255,255,255,0.85)"; g.fillRect(10, 36, 20, 16); g.fillStyle = sc.color; g.fillRect(13, 41, 14, 2); g.fillRect(13, 45, 10, 2);
  g.fillStyle = "rgba(255,255,255,0.25)"; g.fillRect(11, 28, 3, 36);
  return c.toDataURL();
}

const STYLE = `
.sf{position:absolute;inset:0;pointer-events:none;font-family:${SANS};color:${INK};user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.sf button{pointer-events:auto;touch-action:manipulation;-webkit-tap-highlight-color:transparent;font-family:inherit;color:inherit;border:0;cursor:pointer}
.sf-top{position:absolute;left:0;right:0;top:0;pointer-events:none}
.sf-band{display:flex;align-items:center;gap:12px;padding:calc(6px + env(safe-area-inset-top)) 68px 6px 12px;min-height:44px;box-sizing:border-box;background:#f4efe3;border-bottom:1px solid rgba(29,31,33,.18)}
.sf-kick{font:600 calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1))/1 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:#6b6a66;white-space:nowrap}
.sf-kick b{color:${RED};font-weight:700}
@media (max-width:480px){.sf-kick i{display:none}.sf-band{gap:8px}.sf-score,.sf-clock{font-size:calc(23px * var(--ts, 1));min-width:0}}
.sf-sp{flex:1}
.sf-clock{font:calc(26px * var(--ts, 1))/1 ${SERIF};font-variant-numeric:tabular-nums;min-width:52px;text-align:right}
.sf-clock.low{color:${RED}}
.sf-score{font:calc(26px * var(--ts, 1))/1 ${SERIF};font-variant-numeric:tabular-nums;min-width:70px;text-align:right;transition:transform .15s}
.sf-score.bump{transform:scale(1.18)}
.sf-combo{font:700 calc(12px * var(--ts, 1))/1 ${SANS};white-space:nowrap;padding:5px 8px;border-radius:99px;background:${INK};color:#f4efe3;letter-spacing:.04em;opacity:.25;transition:opacity .2s,transform .2s,background .2s}
.sf-combo.on{opacity:1;background:${RED}}
.sf-combo.pop{transform:scale(1.25)}
.sf-rail{position:relative;display:flex;gap:6px;padding:0 8px 0;min-height:10px}
.sf-rail:before{content:"";position:absolute;left:0;right:0;top:0;height:6px;background:linear-gradient(#8d9196,#5d6166);box-shadow:0 2px 4px rgba(0,0,0,.25)}
.sf-tk{position:relative;flex:0 0 calc((100% - 18px)/4);max-width:200px;margin-top:3px;background:#fbf8ef;border-radius:0 0 6px 6px;box-shadow:0 6px 14px rgba(0,0,0,.28);padding:8px 8px 9px;transform-origin:50% 0;transition:transform .35s cubic-bezier(.2,1.4,.4,1),opacity .35s,box-shadow .2s;overflow:hidden}
.sf-tk.in{transform:translateY(-120%) rotate(-3deg);opacity:0}
.sf-tk.out{transform:translateY(-130%);opacity:0}
.sf-tk.focus{box-shadow:0 0 0 2.5px ${RED},0 8px 18px rgba(0,0,0,.35);transform:translateY(3px)}
.sf-tk.late{animation:sfshake .5s infinite}
@keyframes sfshake{0%,100%{rotate:0deg}25%{rotate:-1.6deg}75%{rotate:1.6deg}}
.sf-tk-no{font:700 calc(max(9.5px, var(--fs-min, 0px)) * var(--ts, 1))/1 ${SANS};letter-spacing:.12em;color:#8a8780;text-transform:uppercase;display:flex;justify-content:space-between;gap:4px}
.sf-tk-menu{color:${RED}}
.sf-tk-t{font:calc(16px * var(--ts, 1))/1.02 ${SERIF};margin:4px 0 5px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sf-tk-i{font:600 calc(max(11.5px, var(--fs-min, 0px)) * var(--ts, 1))/1.32 ${SANS};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-tk-i:before{content:"";display:inline-block;width:8px;height:8px;border:1.5px solid #8a8780;border-radius:2px;margin-right:5px;vertical-align:-1px}
.sf-tk-i.ok{color:#2f7a3a}.sf-tk-i.ok:before{background:#2f7a3a;border-color:#2f7a3a}
.sf-tk-s{font:italic 500 calc(max(11.5px, var(--fs-min, 0px)) * var(--ts, 1))/1.3 ${SANS};color:#6b4a2e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sf-tk-s.ok{color:#2f7a3a}
.sf-tk-bar{position:absolute;left:0;right:0;bottom:0;height:5px;background:#e6e1d2}
.sf-tk-bar i{display:block;height:100%;background:#3d8b4a;transform-origin:0 50%}
.sf-bot{position:absolute;left:0;right:0;bottom:0;background:#f4efe3;border-top:1px solid rgba(29,31,33,.18);padding:8px 8px calc(8px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:7px;pointer-events:auto}
.sf-row{display:flex;gap:7px;align-items:stretch}
.sf-ctl{display:grid;gap:7px;grid-template-columns:auto 1fr 1fr;grid-template-areas:"m m m" "d t s"}
.sf-ctl .sf-meter{grid-area:m;height:38px}.sf-ctl .sf-trash{grid-area:d}.sf-ctl .sf-toss{grid-area:t}.sf-ctl .sf-serve{grid-area:s}
@media (min-width:720px){.sf-ctl{grid-template-columns:auto 1fr auto auto;grid-template-areas:"d m t s"}.sf-ctl .sf-meter{height:46px}}
.sf-sauces{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.sf-wok{font:600 calc(12px * var(--ts, 1))/1.2 ${SANS};color:#55524c;min-height:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 2px}
.sf-wok b{color:${INK}}
.sf-meter{position:relative;flex:1;min-width:120px;height:46px;border-radius:8px;background:#e6e1d2;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(0,0,0,.12)}
.sf-meter .z{position:absolute;top:0;bottom:0}
.sf-meter .lbl{position:absolute;top:4px;font:700 calc(max(9px, var(--fs-min, 0px)) * var(--ts, 1))/1 ${SANS};letter-spacing:.14em;color:rgba(29,31,33,.55);text-transform:uppercase}
.sf-meter .nd{position:absolute;top:-2px;bottom:-2px;width:4px;margin-left:-2px;background:${INK};border-radius:2px;box-shadow:0 0 0 2px #fff}
.sf-meter .pips{position:absolute;right:8px;bottom:6px;display:flex;gap:4px}
.sf-meter .pips i{width:10px;height:10px;border-radius:50%;border:2px solid ${INK};background:#fff}
.sf-meter .pips i.on{background:${INK}}
.sf-meter.off{opacity:.55}
.sf-meter.shake{animation:sfshake .25s 2}
.sf-btn{border-radius:10px;font:700 calc(15px * var(--ts, 1))/1 ${SANS};letter-spacing:.04em;text-transform:uppercase;padding:0 14px;min-height:46px;position:relative;box-shadow:0 2px 0 rgba(0,0,0,.25);transition:transform .08s,filter .15s}
.sf-btn:active,.sf-btn.down{transform:translateY(2px);box-shadow:none}
.sf-toss{background:${RED};color:#fff !important;min-width:84px}
.sf-serve{background:${INK};color:#f4efe3 !important;min-width:84px}
.sf-serve.dim{filter:saturate(0) opacity(.45)}
.sf-serve.ready{animation:sfpulse 0.9s infinite}
@keyframes sfpulse{50%{box-shadow:0 0 0 5px rgba(179,27,27,.35)}}
.sf-trash{background:#d9d3c3;min-width:46px;padding:0 10px;font-size:calc(max(11px, var(--fs-min, 0px)) * var(--ts, 1))}
.sf-sauce{position:relative;min-width:0;display:flex;align-items:center;gap:4px;background:#fbf8ef;border-radius:9px;padding:3px 5px;min-height:44px;box-shadow:0 0 0 1px rgba(0,0,0,.12),0 2px 0 rgba(0,0,0,.12);font:700 calc(12px * var(--ts, 1))/1.05 ${SANS};text-align:left}
.sf-sauce img{height:36px;width:20px;flex:0 0 auto}
.sf-sauce span:not(.sf-k){overflow:hidden;text-overflow:ellipsis}
@media (max-width:480px){.sf-sauce{flex-direction:column;gap:1px;padding:3px 2px;font-size:calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1));text-align:center;min-height:50px}.sf-sauce img{height:24px;width:14px}}
.sf-sauce.on{box-shadow:0 0 0 2.5px ${INK}}
.sf-bins{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}
@media (min-width:720px){.sf-bins{grid-template-columns:repeat(8,1fr)}}
@media (max-height:560px){.sf-bin{min-height:44px;padding:3px}.sf-bin img{height:20px}.sf-sauce{min-height:34px}.sf-sauce img{height:24px}.sf-wok{display:none}.sf-ctl .sf-meter{height:36px}.sf-btn{min-height:38px}.sf-bot{gap:5px;padding-top:5px}.sf-tk-i,.sf-tk-s{font-size:calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1));line-height:1.2}.sf-tk-t{font-size:calc(14px * var(--ts, 1))}}
.sf-bin{position:relative;background:#fbf8ef;border-radius:10px;padding:4px 4px 5px;box-shadow:0 0 0 1px rgba(0,0,0,.12),0 2px 0 rgba(0,0,0,.15);display:flex;flex-direction:column;align-items:center;gap:2px;min-height:64px}
.sf-bin img{width:100%;max-width:96px;height:38px;object-fit:cover;border-radius:6px}
.sf-bin span{font:700 calc(12.5px * var(--ts, 1))/1.1 ${SANS};white-space:nowrap}
.sf-bin.in{box-shadow:0 0 0 2.5px #2f7a3a,0 2px 0 rgba(0,0,0,.15)}
.sf-bin.want:after{content:"";position:absolute;top:5px;left:6px;width:8px;height:8px;border-radius:50%;background:${RED};box-shadow:0 0 0 2px #fbf8ef}
.sf-k{position:absolute;top:3px;right:5px;font:700 calc(max(9.5px, var(--fs-min, 0px)) * var(--ts, 1))/1 ${SANS};color:#8a8780}
.sf-touch .sf-k{display:none}
.sf-msg{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);font:clamp(34px,8vw,64px)/1 ${SERIF};color:#fff;text-shadow:0 3px 18px rgba(0,0,0,.55);white-space:nowrap;pointer-events:none;transition:opacity .4s,transform .4s}
.sf-msg small{display:block;font:600 calc(13px * var(--ts, 1))/1.4 ${SANS};letter-spacing:.14em;text-transform:uppercase;text-align:center;margin-top:6px}
.sf-hint{position:absolute;left:50%;transform:translateX(-50%);font:600 calc(12.5px * var(--ts, 1))/1.3 ${SANS};color:#fff;background:rgba(29,31,33,.72);padding:6px 11px;border-radius:99px;white-space:nowrap;pointer-events:none;transition:opacity .5s}
`;

// ───────────────────────── food pieces (instanced per shape) ─────────────────────────
function shapeGeo(s: Shape): THREE.BufferGeometry {
  switch (s) {
    case "floret": { const g = new THREE.IcosahedronGeometry(0.034, 0); g.scale(1, 0.8, 1); return g; }
    case "strip": return new THREE.BoxGeometry(0.1, 0.018, 0.026);
    case "pod": { const g = new THREE.CapsuleGeometry(0.013, 0.06, 2, 6); g.rotateZ(Math.PI / 2); return g; }
    case "cube": return new THREE.BoxGeometry(0.042, 0.042, 0.042);
    case "chunk": return new THREE.DodecahedronGeometry(0.03, 0);
    case "curl": return new THREE.TorusGeometry(0.026, 0.012, 5, 8, Math.PI * 1.35);
    case "cap": return new THREE.SphereGeometry(0.032, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    case "leaf": return new THREE.BoxGeometry(0.09, 0.007, 0.055);
    case "coin": return new THREE.CylinderGeometry(0.026, 0.026, 0.013, 10);
    case "noodle": { const g = new THREE.TorusGeometry(0.045, 0.006, 4, 12, Math.PI); g.rotateX(Math.PI / 2); return g; }
    case "grain": return new THREE.SphereGeometry(0.016, 5, 3);
  }
}
interface Piece { ing: Ing; mesh: THREE.InstancedMesh; idx: number; r: number; a: number; y: number; vy: number; rot: THREE.Euler; spin: THREE.Vector3; base: THREE.Color; mode: "fly" | "wok" | "plate" | "gone"; t: number; from: THREE.Vector3; to: THREE.Vector3; plate?: number }

// ───────────────────────── stage ─────────────────────────
function buildRoom(night: boolean) {
  const g = new THREE.Group(), B = new Batch(), E = new Batch();
  // dining hall shell: floor, walls, plank ceiling (Morrison: white walls, big dark-framed windows, warm plank ceiling, globe pendants)
  B.box(-9, -0.05, -13, 9, 0, 2.5, "#b3b0a6");
  for (let x = -9; x <= 9; x += 1.2) B.box(x - 0.006, 0, -13, x + 0.006, 0.002, 2.5, "#9d9a90");
  for (let z = -13; z <= 2.5; z += 1.2) B.box(-9, 0, z - 0.006, 9, 0.002, z + 0.006, "#9d9a90");
  B.box(-9, 5.6, -13, 9, 5.7, 2.5, "#d2b183");
  for (let x = -9; x <= 9; x += 0.3) B.box(x - 0.01, 5.58, -13, x + 0.01, 5.6, 2.5, "#b8955f");
  const wall = "#f0efea", frame = "#2f3336";
  // back wall with three tall windows
  const wins = [-5.2, 0, 5.2], ww = 3.6;
  let x0 = -9; for (const wx of wins) { B.box(x0, 0, -13, wx - ww / 2, 5.6, -12.8, wall); x0 = wx + ww / 2; } B.box(x0, 0, -13, 9, 5.6, -12.8, wall);
  for (const wx of wins) {
    B.box(wx - ww / 2, 0, -13, wx + ww / 2, 0.35, -12.8, wall); B.box(wx - ww / 2, 5.0, -13, wx + ww / 2, 5.6, -12.8, wall);
    E.add(new THREE.PlaneGeometry(ww, 4.65), night ? "#1b2740" : "#dfeaf0", [wx, 2.675, -12.95]);
    for (let k = 0; k <= 4; k++) B.box(wx - ww / 2 + k * ww / 4 - 0.04, 0.35, -12.85, wx - ww / 2 + k * ww / 4 + 0.04, 5.0, -12.75, frame);
    for (const y of [0.35, 2.7, 5.0]) B.box(wx - ww / 2, y - 0.04, -12.85, wx + ww / 2, y + 0.04, -12.75, frame);
  }
  if (!night) { B.add(new THREE.PlaneGeometry(17, 2.2), "#a8b59a", [0, 1.1, -13.3]); } // hint of lawn beyond the glass
  B.box(-9, 0, -13, -8.8, 5.6, 2.5, wall); B.box(8.8, 0, -13, 9, 5.6, 2.5, wall);
  for (const sx of [-1, 1]) for (const wz of [-9.5, -5.5]) { E.add(new THREE.PlaneGeometry(2.6, 4.2), night ? "#1b2740" : "#e6eef2", [sx * 8.78, 2.6, wz], [0, -sx * Math.PI / 2, 0]); for (let k = 0; k <= 2; k++) B.box(sx * 8.76 - 0.04, 0.5, wz - 1.3 + k * 1.3 - 0.04, sx * 8.76 + 0.04, 4.7, wz - 1.3 + k * 1.3 + 0.04, frame); }
  // columns, banquette, tables + chairs
  for (const [cx, cz] of [[-4.2, -5.2], [4.2, -5.2], [-4.2, -10], [4.2, -10]]) B.add(new THREE.CylinderGeometry(0.22, 0.22, 5.6, 14), "#d9d6cc", [cx, 2.8, cz]);
  B.box(-8.8, 0.1, -12, -8.2, 0.47, -3, "#39566b"); B.box(-8.8, 0.47, -12, -8.6, 1.2, -3, "#39566b");
  const wood = "#c9a271", dark = "#2f3336";
  const table = (tx: number, tz: number, w: number, d: number) => { B.box(tx - w / 2, 0.72, tz - d / 2, tx + w / 2, 0.76, tz + d / 2, wood); B.box(tx - 0.05, 0, tz - 0.05, tx + 0.05, 0.72, tz + 0.05, dark); B.box(tx - 0.3, 0, tz - 0.3, tx + 0.3, 0.03, tz + 0.3, dark); };
  const chair = (cx: number, cz: number, facing: number, col: string) => { B.box(cx - 0.21, 0.44, cz - 0.21, cx + 0.21, 0.48, cz + 0.21, col); const bz = cz - facing * 0.2; B.box(cx - 0.21, 0.48, bz - 0.02, cx + 0.21, 0.9, bz + 0.02, col); for (const lx of [-0.17, 0.17]) for (const lz of [-0.17, 0.17]) B.box(cx + lx - 0.015, 0, cz + lz - 0.015, cx + lx + 0.015, 0.44, cz + lz + 0.015, dark); };
  for (const tz of [-6.6, -9.6]) { table(-0.6, tz, 4.6, 0.9); for (let k = 0; k < 5; k++) { chair(-2.4 + k * 0.92, tz - 0.75, -1, "#39566b"); chair(-2.4 + k * 0.92, tz + 0.75, 1, "#b5332e"); } }
  for (const [tx, tz] of [[-6.4, -4.6], [-6.4, -8.2], [6.2, -4.6], [6.2, -8.2], [-6.4, -11.4], [6.2, -11.4]]) { table(tx, tz, 1, 1); chair(tx, tz - 0.8, -1, "#b5332e"); chair(tx, tz + 0.8, 1, "#39566b"); chair(tx - 0.8, tz, 0, dark); chair(tx + 0.8, tz, 0, dark); }
  // globe pendants
  for (const pz of [-4.4, -8.1, -11.2]) for (const px of [-6.3, -2.2, 2.2, 6.2]) { E.add(new THREE.SphereGeometry(0.24, 14, 10), night ? "#ffd29a" : "#ffe9c8", [px, 3.2, pz]); B.box(px - 0.006, 3.4, pz - 0.006, px + 0.006, 5.6, pz + 0.006, dark); }
  // ── the WOK station: range, three woks' burners, pass counter, cold well, red side returns, hood lip ──
  const steel = "#b9bcc0", steelD = "#8d9196";
  B.box(-2.25, 0, -0.5, 2.25, 0.88, 0.55, steel); B.box(-2.25, 0.88, -0.5, 2.25, 0.9, 0.55, "#cfd2d5");
  for (const bx of [-1.5, 0, 1.5]) { B.add(new THREE.CylinderGeometry(0.3, 0.32, 0.04, 20), "#2a2b2d", [bx, 0.91, 0]); B.add(new THREE.TorusGeometry(0.2, 0.025, 6, 20), "#3a3c3f", [bx, 0.93, 0], [Math.PI / 2, 0, 0]); }
  // pass counter (customer side), cold well of pans, glass guard
  B.box(-2.25, 0, -1.4, 2.25, 0.94, -0.62, "#d9dcdc"); B.box(-2.25, 0.94, -1.4, 2.25, 0.98, -0.62, "#cfd2d5");
  B.box(-2.27, 0.92, -1.42, 2.27, 0.985, -1.36, "#b5332e"); // red front edge (Morrison's wok counter is red)
  B.box(-2.25, 0, -1.48, 2.25, 0.94, -1.4, "#b5332e");
  B.box(-2.25, 0.985, -1.32, 2.25, 1.02, -1.02, steelD); // pass shelf
  for (const sx of [-2.1, 2.1]) B.box(sx - 0.02, 1.02, -1.3, sx + 0.02, 1.62, -1.26, "#3a3d40");
  B.box(-2.12, 1.6, -1.31, 2.12, 1.64, -1.25, "#3a3d40");
  // side returns of the station (red tile), floor mat for the cook
  for (const sx of [-1, 1]) { B.box(sx * 2.25, 0, -1.48, sx * 2.45, 1.9, 0.9, "#a83a32"); B.box(sx * 2.25, 1.9, -1.48, sx * 2.47, 1.95, 0.9, "#3a3d40"); }
  B.box(-1.5, 0, 0.6, 1.5, 0.015, 1.6, "#2a2b2d");
  // hood (seen at the top edge)
  B.box(-2.5, 2.5, -0.9, 2.5, 3.1, 0.9, "#2f3336"); B.box(-2.4, 2.48, -0.8, 2.4, 2.5, 0.8, "#6a6d70");
  E.box(-2.2, 2.47, -0.6, 2.2, 2.48, -0.5, "#fff1d6");
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.0 });
  const room = B.build(mat); g.add(room);
  const em = E.build(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); g.add(em);
  // glass sneeze-guard
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 0.58), new THREE.MeshStandardMaterial({ color: "#d6ecf2", transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, depthWrite: false }));
  glass.position.set(0, 1.32, -1.28); glass.renderOrder = 3; g.add(glass);
  return { group: g, dispose: () => { room.geometry.dispose(); mat.dispose(); em.geometry.dispose(); (em.material as THREE.Material).dispose(); glass.geometry.dispose(); (glass.material as THREE.Material).dispose(); } };
}

function wokGeo() {
  const pts = [[0.0, 0.0], [0.12, 0.008], [0.22, 0.035], [0.3, 0.08], [0.355, 0.14], [0.372, 0.165], [0.378, 0.17]].map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(pts, 32);
}
/** Bowl surface height inside the wok at radius r (local, wok bottom at 0). */
const bowlY = (r: number) => 0.012 + 0.82 * r * r;

// ───────────────────────── customers ─────────────────────────
const HOODIES = ["#b31b1b", "#2f4f7a", "#3d6b45", "#e3dccb", "#6b4a8a", "#d98a2b", "#30343c", "#8a2f4f", "#4a7f8c", "#c9c2b4"];
const SKINS = ["#f1c9a5", "#e0ac69", "#c68642", "#8d5524", "#f5d6c0", "#a86b3c"];
class Customer {
  av: Avatar; ring: THREE.Sprite; cv: HTMLCanvasElement; tex: THREE.CanvasTexture; bowl: THREE.Group;
  pos = new THREE.Vector3(); target = new THREE.Vector3(); state: "in" | "wait" | "happy" | "mad" | "out" | "gone" = "in"; t = 0; frac = 1; drawn = "";
  constructor(scene: THREE.Scene, rand: () => number, bowlMat: THREE.Material, foodMat: THREE.MeshStandardMaterial) {
    const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
    this.av = new Avatar({ hoodie: pick(HOODIES), pants: pick(["#2b2f3a", "#3a4a63", "#5a5148", "#1d1f21", "#6d6a62"]), skin: pick(SKINS), hat: rand() < 0.35 ? 1 : rand() < 0.3 ? 2 : 0, goose: rand() < 0.12, jersey: 0 });
    this.av.root.traverse((o) => { o.castShadow = false; });
    scene.add(this.av.root);
    this.cv = document.createElement("canvas"); this.cv.width = this.cv.height = 128;
    this.tex = new THREE.CanvasTexture(this.cv); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.ring = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthTest: false, toneMapped: false }));
    this.ring.scale.setScalar(0.36); this.ring.renderOrder = 9; this.ring.position.y = 2.05; this.av.root.add(this.ring);
    this.bowl = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.09, 0.09, 16), bowlMat); this.bowl.add(b);
    const top = new THREE.Mesh(new THREE.CircleGeometry(0.13, 14), foodMat.clone()); top.rotation.x = -Math.PI / 2; top.position.y = 0.046; this.bowl.add(top);
    this.bowl.position.set(0, 1.0, -0.3); this.bowl.visible = false; this.av.root.add(this.bowl);
  }
  draw(frac: number, mood: "ok" | "meh" | "mad" | "happy") {
    const key = `${mood}${Math.round(frac * 40)}`; if (key === this.drawn) return; this.drawn = key;
    const g = this.cv.getContext("2d")!; g.clearRect(0, 0, 128, 128);
    const col = mood === "happy" ? "#2f7a3a" : frac > 0.5 ? "#3d8b4a" : frac > 0.25 ? "#e0a020" : RED;
    g.fillStyle = "rgba(251,248,239,0.96)"; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill();
    g.lineWidth = 11; g.strokeStyle = "rgba(29,31,33,0.15)"; g.beginPath(); g.arc(64, 64, 50, 0, 7); g.stroke();
    g.strokeStyle = col; g.lineCap = "round"; g.beginPath(); g.arc(64, 64, 50, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(frac, 0, 1)); g.stroke();
    g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = 6;
    if (mood === "happy") { g.lineWidth = 5; for (const sx of [-15, 15]) { g.beginPath(); g.arc(64 + sx, 58, 7, Math.PI, 0); g.stroke(); } g.lineWidth = 6; g.beginPath(); g.arc(64, 66, 20, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
    else {
      for (const sx of [-15, 15]) { g.beginPath(); g.arc(64 + sx, 54, 6, 0, 7); g.fill(); }
      if (mood === "mad") { g.lineWidth = 5; g.beginPath(); g.moveTo(42, 40); g.lineTo(56, 47); g.moveTo(86, 40); g.lineTo(72, 47); g.stroke(); g.lineWidth = 6; g.beginPath(); g.arc(64, 92, 16, 1.15 * Math.PI, 1.85 * Math.PI); g.stroke(); }
      else if (mood === "meh") { g.beginPath(); g.moveTo(50, 82); g.lineTo(78, 82); g.stroke(); }
      else { g.beginPath(); g.arc(64, 68, 16, 0.2 * Math.PI, 0.8 * Math.PI); g.stroke(); }
    }
    this.tex.needsUpdate = true;
  }
  dispose(scene: THREE.Scene) {
    scene.remove(this.av.root);
    this.av.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh || (o as THREE.Sprite).isSprite) { m.geometry?.dispose(); const mm = m.material as THREE.Material | THREE.Material[]; (Array.isArray(mm) ? mm : [mm]).forEach((x) => { (x as THREE.SpriteMaterial).map?.dispose(); x.dispose(); }); } });
    this.tex.dispose();
  }
}

// ───────────────────────── game ─────────────────────────
interface Ticket { id: number; no: number; title: string; fromMenu: boolean; items: string[]; sauce: string; t: number; T: number; slot: number; el: HTMLElement; bar: HTMLElement; lines: Map<string, HTMLElement>; sline: HTMLElement; cust: Customer; done: boolean }
interface BotView { tickets: { items: string[]; sauce: string; left: number }[]; wok: string[]; sauce: string | null; heat: number; pips: number; bins: string[]; sauces: string[]; over: boolean }
let botView: (() => BotView) | null = null;

function start(ctx: ActivityContext): ActivityRun {
  const rand = ctx.rand, night = ctx.look.night > 0.5;
  const { bins, sauces, dishes } = stockStation(ctx.data.menu, rand);
  const ingById = new Map([...CORE, ...EXTRA].map((i) => [i.id, i] as const)), sauceById = new Map(SAUCES.map((s) => [s.id, s] as const));

  // ── scene ──
  const scene = new THREE.Scene(); scene.background = new THREE.Color(night ? "#1a1c22" : "#e9e4d8");
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 60);
  const room = buildRoom(night); scene.add(room.group);
  scene.add(new THREE.HemisphereLight(night ? "#ffe6c8" : "#fff6ea", "#6b5a48", night ? 1.4 : 1.7));
  const sun = new THREE.DirectionalLight("#ffe9cf", night ? 0.6 : 1.5); sun.position.set(-3, 6, -5); scene.add(sun);
  const lamp = new THREE.PointLight("#ffb070", 5, 5, 1.6); lamp.position.set(0, 2.35, 0.1); scene.add(lamp);
  const fire = new THREE.PointLight("#ff7a2a", 0, 2.6, 1.8); fire.position.set(0, 1.05, 0.05); scene.add(fire);
  // the wok (+ two idle neighbours)
  const wokMat = new THREE.MeshStandardMaterial({ color: "#45464a", roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
  const handleMat = new THREE.MeshStandardMaterial({ color: "#5a3a22", roughness: 0.6 });
  const wg = wokGeo(), hg = new THREE.CylinderGeometry(0.022, 0.026, 0.42, 8); hg.rotateX(Math.PI / 2);
  const mkWok = (x: number) => { const w = new THREE.Group(); w.add(new THREE.Mesh(wg, wokMat)); const hd = new THREE.Mesh(hg, handleMat); hd.position.set(0.1, 0.17, 0.55); hd.rotation.y = -0.25; w.add(hd); w.position.set(x, 0.95, 0); scene.add(w); return w; };
  const wok = mkWok(0); mkWok(-1.5).rotation.y = 0.6; mkWok(1.5).rotation.y = -0.4;
  // food pieces
  const shapes = new Map<Shape, THREE.InstancedMesh>(), pieceMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 });
  for (const s of ["floret", "strip", "pod", "cube", "chunk", "curl", "cap", "leaf", "coin", "noodle", "grain"] as Shape[]) {
    const m = new THREE.InstancedMesh(shapeGeo(s), pieceMat, s === "grain" ? 140 : 72); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color()); scene.add(m); shapes.set(s, m);
  }
  const pieces: Piece[] = [];
  // decorative cold-well pans on the pass counter, one per bin, with a few pieces each
  const panMat = new THREE.MeshStandardMaterial({ color: "#c9ccd0", roughness: 0.35, metalness: 0.6 });
  const panGeo = new THREE.BoxGeometry(0.4, 0.05, 0.3);
  const panPos: THREE.Vector3[] = [];
  bins.forEach((ing, i) => {
    const x = -1.86 + i * 0.53, p = new THREE.Vector3(x, 1.0, -0.8); panPos.push(p);
    const pan = new THREE.Mesh(panGeo, panMat); pan.position.set(x, 0.965, -0.8); scene.add(pan);
    const mesh = shapes.get(ing.shape)!;
    for (let k = 0; k < (ing.shape === "grain" ? 14 : 7); k++) addPiece(ing, mesh, "plate", new THREE.Vector3(x + (rand() - 0.5) * 0.3, 1.0, -0.8 + (rand() - 0.5) * 0.2), -1);
  });
  function addPiece(ing: Ing, mesh: THREE.InstancedMesh, mode: Piece["mode"], at: THREE.Vector3, plate: number): Piece | null {
    if (mesh.count >= mesh.instanceMatrix.count) return null;
    const p: Piece = { ing, mesh, idx: mesh.count++, r: 0, a: 0, y: 0, vy: 0, rot: new THREE.Euler(rand() * 6, rand() * 6, rand() * 6), spin: new THREE.Vector3((rand() - 0.5) * 9, (rand() - 0.5) * 9, (rand() - 0.5) * 9), base: new THREE.Color(ing.color2 && rand() < 0.35 ? ing.color2 : ing.color), mode, t: 0, from: at.clone(), to: at.clone(), plate };
    pieces.push(p); return p;
  }
  // particles: steam (normal), fire (additive), smoke (normal)
  const steam = new Particles(160, false, 0.25, 0.8), flame = new Particles(220, true, 1.2, 1.6), smoke = new Particles(60, false, 0.3, 0.6);
  for (const P of [steam, flame, smoke]) scene.add(P.points);
  const bowlMat = new THREE.MeshStandardMaterial({ color: "#f4f1ea", roughness: 0.4 }), foodMat = new THREE.MeshStandardMaterial({ color: "#b07a3a", roughness: 0.6 });
  // plate at the pass for the serve animation
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.08, 18), bowlMat); plate.visible = false; scene.add(plate);

  // ── HUD ──
  const unstyle = css("sf-style", STYLE);
  const root = h("div", "sf" + (ctx.input.touch ? " sf-touch" : ""), ctx.hud); root.style.pointerEvents = "none";
  const top = h("div", "sf-top", root), band = h("div", "sf-band", top);
  h("div", "sf-kick", band).innerHTML = `<b>Morrison</b><i> · Wok station</i>`;
  h("div", "sf-sp", band);
  const comboEl = h("div", "sf-combo", band, "×1 combo");
  const scoreEl = h("div", "sf-score", band, "0");
  const clockEl = h("div", "sf-clock", band, "1:30");
  const rail = h("div", "sf-rail", top);
  const bot = h("div", "sf-bot", root);
  const wokLine = h("div", "sf-wok", bot);
  const rowA = h("div", "sf-ctl", bot);
  const trashB = h("button", "sf-btn sf-trash", rowA, "Dump");
  const meter = h("div", "sf-meter off", rowA);
  const zRaw = h("div", "z", meter); Object.assign(zRaw.style, { left: "0", width: `${G0 * 100}%`, background: "linear-gradient(90deg,#d5d9d6,#f1c27a)" });
  const zOk = h("div", "z", meter); Object.assign(zOk.style, { left: `${G0 * 100}%`, width: `${(G1 - G0) * 100}%`, background: "#5fb36b" });
  const zP = h("div", "z", meter); Object.assign(zP.style, { left: `${(GP - PERFECT) * 100}%`, width: `${PERFECT * 200}%`, background: "#3d8b4a" });
  const zBurn = h("div", "z", meter); Object.assign(zBurn.style, { left: `${G1 * 100}%`, right: "0", background: "linear-gradient(90deg,#c0392b,#3b1a12)" });
  for (const [t, l] of [["raw", 0.02], ["toss!", G0 + 0.02], ["burnt", G1 + 0.015]] as const) { const e = h("div", "lbl", meter, t); e.style.left = `${l * 100}%`; if (t !== "raw") e.style.color = "rgba(255,255,255,.9)"; }
  const needle = h("div", "nd", meter);
  const pipsEl = h("div", "pips", meter); const pipI = [h("i", "", pipsEl), h("i", "", pipsEl)];
  const tossB = h("button", "sf-btn sf-toss", rowA, "Toss"); h("span", "sf-k", tossB, "Space");
  const serveB = h("button", "sf-btn sf-serve dim", rowA, "Serve"); h("span", "sf-k", serveB, "Enter");
  const rowB = h("div", "sf-sauces", bot);
  const sauceBtns = sauces.map((sc, i) => { const b = h("button", "sf-sauce", rowB); const im = h("img", "", b); im.src = bottle(sc); im.alt = ""; h("span", "", b, sc.name); h("span", "sf-k", b, "QWERT"[i]); return b; });
  const binsEl = h("div", "sf-bins", bot);
  const binBtns = bins.map((ing, i) => { const b = h("button", "sf-bin", binsEl); const im = h("img", "", b); im.src = swatch(ing); im.alt = ""; h("span", "", b, ing.name); h("span", "sf-k", b, String(i + 1)); return b; });
  const msg = h("div", "sf-msg", root); msg.style.opacity = "0";
  const hint = h("div", "sf-hint", root, "Match the ticket · toss in the green twice · sauce · serve"); hint.style.top = "40%";


  // ── state ──
  let time = 0, score = 0, streak = 0, bestStreak = 0, served = 0, walked = 0, perfects = 0, accurateN = 0, nextArrive = 0.4, ticketNo = 40 + Math.floor(rand() * 50), ended = false, endT = 0, finished = false;
  const tickets: Ticket[] = [], custs: Customer[] = [];
  const wokSet = new Set<string>(); let heat = 0, pips = 0, quals: number[] = [], burnt = false, sauce: string | null = null, glaze = 0, toss = 0, tilt = 0, focusId = -1;
  const slots: (Ticket | null)[] = [null, null, null, null];

  const flash = (text: string, sub = "", ms = 1100) => { msg.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ""}`; msg.style.opacity = "1"; msg.style.transform = "translate(-50%,-50%) scale(1)"; setTimeout(() => { msg.style.opacity = "0"; msg.style.transform = "translate(-50%,-60%) scale(.96)"; }, ms); };
  const W = () => ctx.hud.clientWidth || innerWidth, H = () => ctx.hud.clientHeight || innerHeight;
  const popAt = (p: THREE.Vector3, text: string, color: string, size = 30) => { const [x, y] = toScreen(p, camera, W(), H()); popText(root, text, x, y, color, size); };
  const wokPos = new THREE.Vector3(0, 1.25, 0);

  function makeTicket(): Ticket | null {
    const slot = slots.findIndex((s) => !s); if (slot < 0) return null;
    const r = clamp(time / SHIFT, 0, 1), n = clamp(2 + Math.floor(rand() * (1.2 + r * 2.4)), 2, 4);
    let title = "", fromMenu = false, items: string[] = [], sc: string | null = null;
    const binIds = bins.map((b) => b.id);
    if (dishes.length && rand() < 0.55) { const d = dishes[Math.floor(rand() * dishes.length)]; items = d.items.filter((i) => binIds.includes(i)).slice(0, n); sc = d.sauce && sauces.some((s) => s.id === d.sauce) ? d.sauce : null; title = d.title; fromMenu = true; }
    const pool = binIds.filter((i) => !items.includes(i));
    // build a sensible bowl: one protein, then veg/base
    if (!items.some((i) => ingById.get(i)!.protein)) { const pr = pool.filter((i) => ingById.get(i)!.protein); if (pr.length && items.length < n) { const p = pr[Math.floor(rand() * pr.length)]; items.push(p); pool.splice(pool.indexOf(p), 1); } }
    while (items.length < n && pool.length) { const k = Math.floor(rand() * pool.length); const c = pool[k]; pool.splice(k, 1); if (ingById.get(c)!.base && items.some((i) => ingById.get(i)!.base)) continue; items.push(c); }
    sc ??= sauces[Math.floor(rand() * sauces.length)].id;
    if (!fromMenu) {
      const pr = items.map((i) => ingById.get(i)!).find((i) => i.protein) ?? ingById.get(items[0])!;
      const base = items.map((i) => ingById.get(i)!).find((i) => i.base);
      title = `${sauceById.get(sc)!.name} ${pr.name} ${base ? (base.id === "noodles" ? "Lo Mein" : "Rice Bowl") : "Stir-Fry"}`;
    }
    const T = 31 - 10 * r + 2.5 * (n - 2);
    const el = h("div", "sf-tk in"), no = ++ticketNo;
    const head = h("div", "sf-tk-no", el); h("span", "", head, `Order #${no}`); if (fromMenu) h("span", "sf-tk-menu", head, "Today");
    h("div", "sf-tk-t", el, title);
    const lines = new Map<string, HTMLElement>(); for (const i of items) lines.set(i, h("div", "sf-tk-i", el, ingById.get(i)!.name));
    const sline = h("div", "sf-tk-s", el, `${sauceById.get(sc)!.name} sauce`);
    const barW = h("div", "sf-tk-bar", el), bar = h("i", "", barW);
    // keep rail order = slot order (matches customers left→right)
    const after = tickets.filter((t) => !t.done && t.slot > slot).sort((a, b) => a.slot - b.slot)[0];
    rail.insertBefore(el, after ? after.el : null);
    el.style.order = String(slot);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("in")));
    const cust = new Customer(scene, rand, bowlMat, foodMat); custs.push(cust);
    cust.pos.set(-4.6 + (rand() - 0.5), 0, -3.6 - rand()); cust.target.set(SLOT_X[slot], 0, CUST_Z); cust.av.root.position.copy(cust.pos);
    const t: Ticket = { id: no, no, title, fromMenu, items, sauce: sc, t: T, T, slot, el, bar, lines, sline, cust, done: false };
    slots[slot] = t; tickets.push(t); ctx.sfx("chime:84");
    return t;
  }

  function evalFor(t: Ticket) {
    const set = new Set(t.items); let correct = 0, extra = 0; for (const i of wokSet) set.has(i) ? correct++ : extra++;
    const missing = t.items.length - correct, sauceOk = sauce === t.sauce;
    const accurate = missing === 0 && extra === 0 && sauceOk && !burnt;
    const q = quals.length ? quals.reduce((a, b) => a + b, 0) / quals.length : 0.5;
    const base = Math.max(10, 45 * correct - 30 * extra - 35 * missing + (sauceOk ? 45 : sauce ? 0 : -20));
    const tip = accurate ? Math.round(45 * clamp(t.t / t.T, 0, 1)) : 0;
    const mult = accurate ? 1 + 0.25 * Math.min(streak, 4) : 1;
    return { pts: Math.round((base * (0.4 + 0.6 * q) + tip) * mult), accurate, correct, missing, extra, sauceOk, tip, mult };
  }
  const live = () => tickets.filter((t) => !t.done);
  function focusTicket(): Ticket | null {
    const L = live(); if (!L.length) return null;
    if (!wokSet.size && !sauce) return L.reduce((a, b) => (a.t < b.t ? a : b));
    let best: Ticket | null = null, bs = -1e9;
    for (const t of L) { let c = 0, x = 0; for (const i of wokSet) t.items.includes(i) ? c++ : x++; const s = c * 2 - x * 1.5 - (t.items.length - c) * 0.3 + (sauce === t.sauce ? 1.2 : 0) - t.t * 0.01; if (s > bs) { bs = s; best = t; } }
    return best;
  }
  function refreshTickets() {
    const f = focusTicket(); focusId = f ? f.id : -1;
    for (const t of tickets) if (!t.done) {
      t.el.classList.toggle("focus", t.id === focusId);
      for (const [i, e] of t.lines) e.classList.toggle("ok", wokSet.has(i));
      t.sline.classList.toggle("ok", sauce === t.sauce);
    }
    binBtns.forEach((b, i) => { b.classList.toggle("in", wokSet.has(bins[i].id)); b.classList.toggle("want", !!f && f.items.includes(bins[i].id) && !wokSet.has(bins[i].id)); });
    sauceBtns.forEach((b, i) => b.classList.toggle("on", sauce === sauces[i].id));
    const names = [...wokSet].map((i) => ingById.get(i)!.name);
    wokLine.innerHTML = names.length ? `In the wok: <b>${names.join(" · ")}</b>${sauce ? ` · <i>${sauceById.get(sauce)!.name}</i>` : ""}${burnt ? " · <b style='color:#b31b1b'>burnt</b>" : ""}` : f ? `Next up: <b>${f.title}</b> — tap its ingredients` : "Waiting for orders…";
    meter.classList.toggle("off", !wokSet.size);
    pipI.forEach((p, k) => p.classList.toggle("on", pips > k));
    serveB.classList.toggle("dim", pips < 2 || !wokSet.size);
    serveB.classList.toggle("ready", pips >= 2 && !!wokSet.size && !!f && evalFor(f).accurate);
  }

  function addIng(i: number) {
    if (ended || i < 0 || i >= bins.length) return;
    const ing = bins[i]; const first = !wokSet.size; wokSet.add(ing.id); if (first) heat = 0.05;
    const mesh = shapes.get(ing.shape)!, n = ing.shape === "grain" ? 22 : ing.shape === "noodle" ? 9 : 6;
    for (let k = 0; k < n; k++) { const p = addPiece(ing, mesh, "fly", panPos[i], -1); if (!p) break; p.t = -k * 0.025; p.r = Math.sqrt(rand()) * 0.22; p.a = rand() * Math.PI * 2; p.to.set(Math.cos(p.a) * p.r, 0.95 + bowlY(p.r) + 0.02, Math.sin(p.a) * p.r); }
    ctx.sfx("tick"); binBtns[i].classList.add("down"); setTimeout(() => binBtns[i].classList.remove("down"), 90);
    refreshTickets();
  }
  function addSauce(i: number) {
    if (ended || i < 0 || i >= sauces.length) return;
    if (!wokSet.size) { popAt(wokPos, "Food first!", "#fff", 24); ctx.sfx("bad"); return; }
    sauce = sauces[i].id; glaze = 0.01; ctx.sfx("splash");
    for (let k = 0; k < 14; k++) steam.emit((rand() - 0.5) * 0.3, 1.1, (rand() - 0.5) * 0.3, 0, 0.6 + rand() * 0.5, 0, 0.16, 1.0, new THREE.Color("#ffffff"), 0.5, 1.8);
    refreshTickets();
  }
  function doToss() {
    if (ended) return;
    tossB.classList.add("down"); setTimeout(() => tossB.classList.remove("down"), 90);
    if (!wokSet.size) { tilt = 0.25; return; }
    toss = 1; tilt = 1;
    for (const p of pieces) if (p.mode === "wok") { p.vy = 1.6 + rand() * 1.1; p.spin.set((rand() - 0.5) * 14, (rand() - 0.5) * 14, (rand() - 0.5) * 14); }
    const hgt = heat;
    if (hgt < G0) { popAt(wokPos, "Too early — still raw", "#fff", 22); ctx.sfx("bad"); heat = Math.max(0.05, hgt - 0.15); refreshTickets(); return; }
    const perfect = Math.abs(hgt - GP) <= PERFECT;
    if (pips < 2) { pips++; quals.push(perfect ? 1 : 0.8); }
    if (perfect) perfects++;
    heat = 0.12;
    burst(perfect ? 1.4 : 1);
    popAt(wokPos, perfect ? "Perfect toss!" : "Nice toss", perfect ? "#ffd36a" : "#fff", perfect ? 30 : 24);
    ctx.sfx("good"); refreshTickets();
  }
  function burst(k: number) {
    fireBoost = 1.4 * k;
    const c1 = new THREE.Color("#ffb347"), c2 = new THREE.Color("#ff5a1f"), c3 = new THREE.Color("#ffe08a");
    for (let n = 0; n < 30 * k; n++) { const a = rand() * Math.PI * 2, r = 0.12 + rand() * 0.26; flame.emit(Math.cos(a) * r, 1.02 + rand() * 0.08, Math.sin(a) * r, Math.cos(a) * 0.5, 1.1 + rand() * 1.5 * k, Math.sin(a) * 0.5, 0.12 + rand() * 0.16, 0.3 + rand() * 0.3, [c1, c2, c3][n % 3], 0.55, 0.6); }
    for (let n = 0; n < 16; n++) steam.emit((rand() - 0.5) * 0.4, 1.2, (rand() - 0.5) * 0.4, (rand() - 0.5) * 0.3, 0.7 + rand() * 0.6, (rand() - 0.5) * 0.3, 0.2, 1.4, new THREE.Color("#ffffff"), 0.45, 1.6);
  }
  let fireBoost = 0;
  function clearWok() { for (const p of pieces) if (p.mode === "wok" || p.mode === "fly") p.mode = "gone"; wokSet.clear(); heat = 0; pips = 0; quals = []; burnt = false; sauce = null; glaze = 0; }
  function dump() { if (ended || !wokSet.size) return; clearWok(); ctx.sfx("bad"); streak = 0; popAt(wokPos, "Dumped", "#fff", 22); updScore(); refreshTickets(); }
  function serve() {
    if (ended) return;
    serveB.classList.add("down"); setTimeout(() => serveB.classList.remove("down"), 90);
    if (!wokSet.size) return;
    if (pips < 2) { meter.classList.remove("shake"); void meter.offsetWidth; meter.classList.add("shake"); popAt(wokPos, `Toss it ${2 - pips} more`, "#fff", 24); ctx.sfx("bad"); return; }
    const L = live(); if (!L.length) { popAt(wokPos, "No one's waiting!", "#fff", 22); return; }
    let best = L[0], be = evalFor(best); for (const t of L.slice(1)) { const e = evalFor(t); if (e.pts > be.pts || (e.pts === be.pts && t.t < best.t)) { best = t; be = e; } }
    // food flies to the plate at the pass in front of that customer
    const px = SLOT_X[best.slot]; plate.position.set(px, PASS_Y + 0.04, PASS_Z); plate.visible = true; plateT = 0.9;
    let k = 0; for (const p of pieces) if (p.mode === "wok") { p.mode = "fly"; p.t = -(k++ % 8) * 0.02; p.plate = 1; p.from.set(Math.cos(p.a) * p.r, p.y, Math.sin(p.a) * p.r); const rr = Math.sqrt(rand()) * 0.11, aa = rand() * 6.28; p.to.set(px + Math.cos(aa) * rr, PASS_Y + 0.09 + rand() * 0.03, PASS_Z + Math.sin(aa) * rr); }
    const dom = new THREE.Color(), cnt = new Map<string, number>(); for (const i of wokSet) cnt.set(i, 1); const first = [...wokSet][0]; dom.set(ingById.get(first)!.color); if (sauce) dom.lerp(new THREE.Color(sauceById.get(sauce)!.color), 0.45);
    ((best.cust.bowl.children[1] as THREE.Mesh).material as THREE.MeshStandardMaterial).color.copy(dom);
    for (const p of pieces) if (p.mode === "fly" && p.plate !== 1) p.mode = "gone";
    wokSet.clear(); heat = 0; pips = 0; quals = []; const wasBurnt = burnt; burnt = false; sauce = null; glaze = 0;
    void wasBurnt;
    score = Math.min(MAX_SCORE, score + be.pts); served++;
    if (be.accurate) { streak++; accurateN++; bestStreak = Math.max(bestStreak, streak); ctx.sfx(`chime:${Math.min(91, 72 + streak * 2)}`); ctx.sfx("good"); }
    else { streak = 0; ctx.sfx("tick"); }
    best.done = true; best.cust.state = "happy"; best.cust.t = 0; best.cust.av.emote = be.accurate ? "cheer" : "";
    best.el.classList.add("out"); setTimeout(() => best.el.remove(), 400); slots[best.slot] = null;
    const head = best.cust.av.root.position.clone().add(new THREE.Vector3(0, 2.3, 0));
    popAt(head, `+${be.pts}`, be.accurate ? "#ffd36a" : "#fff", 34);
    if (be.accurate && be.tip > 20) setTimeout(() => popAt(head.clone().add(new THREE.Vector3(0, 0.3, 0)), be.tip > 32 ? "Speedy! tip" : "tip", "#bdf0c4", 20), 250);
    if (!be.accurate) setTimeout(() => popAt(head.clone().add(new THREE.Vector3(0, 0.3, 0)), be.missing ? "Missing stuff…" : be.extra ? "That's not mine…" : !be.sauceOk ? "Wrong sauce" : "Kinda burnt", "#fff", 18), 200);
    if (streak >= 2) { comboEl.classList.remove("pop"); void comboEl.offsetWidth; comboEl.classList.add("pop"); }
    updScore(); refreshTickets();
  }
  let plateT = 0;
  function updScore() {
    scoreEl.textContent = score.toLocaleString("en-US"); scoreEl.classList.add("bump"); setTimeout(() => scoreEl.classList.remove("bump"), 150);
    const m = 1 + 0.25 * Math.min(streak, 4); comboEl.textContent = `×${m.toFixed(2).replace(/\.?0+$/, "")} combo`; comboEl.classList.toggle("on", streak > 0);
  }

  // ── input ──
  const tap = (b: HTMLElement, f: () => void) => b.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); f(); });
  binBtns.forEach((b, i) => tap(b, () => addIng(i))); sauceBtns.forEach((b, i) => tap(b, () => addSauce(i)));
  tap(tossB, doToss); tap(serveB, serve); tap(trashB, dump);
  const off = ctx.input.onPress((c) => {
    const d = /^Digit([1-8])$/.exec(c) ?? /^Numpad([1-8])$/.exec(c); if (d) return addIng(+d[1] - 1);
    const s = ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT"].indexOf(c); if (s >= 0) return addSauce(s);
    if (c === "Space" || c === "KeyF") return doToss();
    if (c === "Enter" || c === "NumpadEnter" || c === "KeyS") return serve();
    if (c === "Backspace" || c === "KeyX" || c === "Delete") return dump();
  });

  // ── camera framing: fit the station into the free band between the ticket rail and the controls ──
  const camPos = new THREE.Vector3(0, 1.98, 1.32), PITCH = -0.375, HALF_V = 0.47, HALF_H = 0.6;
  camera.position.copy(camPos); camera.rotation.set(PITCH, 0, 0, "YXZ");
  let layoutT = 0, freeTop = 150, freeBot = 400;
  /** Keep clear of the framework's pause button wherever it sits (bottom-left today). */
  function avoidChrome() {
    const c = chromeRect(root); let binL = "", binR = "", padR = "", padL = "";
    if (c) { if (c.top > c.h / 2) { if (c.left < c.w / 2) binL = `${c.right - 4}px`; else binR = `${c.w - c.left - 4}px`; } else if (c.left > c.w / 2) padR = `${Math.max(68, c.w - c.left + 8)}px`; else padL = `${c.right + 8}px`; }
    if (binsEl.style.marginLeft !== binL) binsEl.style.marginLeft = binL;
    if (binsEl.style.marginRight !== binR) binsEl.style.marginRight = binR;
    if (band.style.paddingRight !== padR) band.style.paddingRight = padR;
    if (band.style.paddingLeft !== padL) band.style.paddingLeft = padL;
  }
  function frame() {
    const w = ctx.renderer.domElement.clientWidth || W(), hh = ctx.renderer.domElement.clientHeight || H();
    if ((layoutT -= 1) <= 0) { layoutT = 20; avoidChrome(); const rr = root.getBoundingClientRect(); const tb = top.getBoundingClientRect(), bb = band.getBoundingClientRect(); freeTop = bb.bottom - rr.top + (tb.bottom - bb.bottom) * 0.55; freeBot = bot.getBoundingClientRect().top - rr.top; }
    const bandH = Math.max(80, freeBot - freeTop + 30), cy = (freeTop - 10 + freeBot + 20) / 2;
    const f = Math.min(bandH / (2 * Math.tan(HALF_V)), w / (2 * Math.tan(HALF_H)));
    camera.aspect = w / hh; camera.fov = (2 * Math.atan(hh / 2 / f) * 180) / Math.PI;
    camera.setViewOffset(w, hh, 0, hh / 2 - cy, w, hh); camera.updateProjectionMatrix();
    steam.viewScale = flame.viewScale = smoke.viewScale = f;
  }

  // ── per-frame ──
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color(), burntC = new THREE.Color("#2a1a10");
  let lastClock = "";
  updScore(); refreshTickets();
  function update(dtRaw: number) {
    if (botView) qa({ ...botView() });
    const dt = Math.min(dtRaw, 0.05);
    frame();
    if (!ended) {
      time += dt;
      if (time > 7 && hint.style.opacity !== "0") hint.style.opacity = "0";
      const r = clamp(time / SHIFT, 0, 1);
      // arrivals
      if (time >= nextArrive && time < SHIFT - 6) { if (makeTicket()) nextArrive = time + (8.6 - 4.8 * r) * (0.8 + rand() * 0.4); else nextArrive = time + 0.5; refreshTickets(); }
      // ticket timers / walkouts
      for (const t of tickets) if (!t.done) {
        t.t -= dt; const fr = clamp(t.t / t.T, 0, 1);
        t.bar.style.transform = `scaleX(${fr})`; t.bar.style.background = fr > 0.5 ? "#3d8b4a" : fr > 0.25 ? "#e0a020" : RED;
        t.el.classList.toggle("late", fr < 0.18);
        if (t.cust.state === "wait") t.cust.draw(fr, fr > 0.5 ? "ok" : fr > 0.25 ? "meh" : "mad");
        if (t.t <= 0) { t.done = true; walked++; streak = 0; updScore(); t.cust.state = "mad"; t.cust.t = 0; t.el.classList.add("out"); setTimeout(() => t.el.remove(), 400); slots[t.slot] = null; ctx.sfx("bad"); popAt(t.cust.av.root.position.clone().add(new THREE.Vector3(0, 2.3, 0)), "Walked out!", "#ff9a8a", 22); refreshTickets(); }
      }
      // heat
      if (wokSet.size) {
        heat += (0.36 + 0.26 * r) * dt;
        if (heat >= 1) { burnt = true; if (pips < 2) { pips++; quals.push(0.2); } heat = 0.3; popAt(wokPos, "Burnt!", "#ff9a8a", 30); ctx.sfx("bad"); for (let n = 0; n < 24; n++) smoke.emit((rand() - 0.5) * 0.3, 1.15, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.2, 0.5 + rand() * 0.4, (rand() - 0.5) * 0.2, 0.3, 2.2, new THREE.Color("#3d3a38"), 0.6, 1.5); refreshTickets(); }
      } else heat = Math.max(0, heat - dt);
      needle.style.left = `${clamp(heat, 0, 1) * 100}%`;
      // clock
      const left = Math.max(0, SHIFT - time), cs = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
      if (cs !== lastClock) { lastClock = cs; clockEl.textContent = cs; clockEl.classList.toggle("low", left <= 10); if (Math.ceil(left) === 10) { flash("Last call!", "10 seconds", 900); ctx.sfx("whistle"); } }
      if (time >= SHIFT) { ended = true; endT = 0; flash("Shift's over", `${served} served · ${score.toLocaleString("en-US")} pts`, 1700); ctx.sfx(score > 1500 ? "cheer" : "whistle"); for (const t of tickets) if (!t.done) { t.done = true; t.cust.state = "out"; t.cust.t = 0; t.el.classList.add("out"); } }
    } else {
      endT += dt;
      if (endT > 2.0 && !finished) {
        finished = true;
        ctx.finish({ score: Math.round(clamp(score, 0, MAX_SCORE)), passed: served >= 4, display: `${score.toLocaleString("en-US")} pts · ${served} served`,
          stats: [["Served", `${served} of ${served + walked}`], ["Best combo", `${bestStreak} in a row`], ["Perfect tosses", String(perfects)]] });
      }
    }
    // fire under the wok
    const r2 = clamp(time / SHIFT, 0, 1), heatVis = wokSet.size ? 0.55 + 0.45 * heat : 0.35;
    fireBoost = Math.max(0, fireBoost - dt * 3);
    fire.intensity = (2.2 + Math.sin(time * 31) * 0.3 + Math.sin(time * 17) * 0.3) * heatVis + fireBoost * 6;
    const fc = new THREE.Color("#ff8a2a"), fb = new THREE.Color("#4aa0ff");
    for (let n = 0; n < (ctx.quality === "low" ? 2 : 4); n++) { const a = rand() * Math.PI * 2, rr = 0.22 + rand() * 0.05; flame.emit(Math.cos(a) * rr, 0.94, Math.sin(a) * rr, Math.cos(a) * 0.25, 0.35 + rand() * 0.5 * heatVis, Math.sin(a) * 0.25, 0.07 + rand() * 0.06, 0.25, rand() < 0.3 ? fb : fc, 0.75, 0.4); }
    for (const bx of [-1.5, 1.5]) if (rand() < 0.5) { const a = rand() * Math.PI * 2; flame.emit(bx + Math.cos(a) * 0.2, 0.94, Math.sin(a) * 0.2, 0, 0.2, 0, 0.05, 0.2, fb, 0.5, 0.5); }
    if (wokSet.size && heat > 0.25 && rand() < 0.25 + heat * 0.5) steam.emit((rand() - 0.5) * 0.35, 1.12, (rand() - 0.5) * 0.35, (rand() - 0.5) * 0.08, 0.35 + rand() * 0.35, (rand() - 0.5) * 0.08, 0.12 + rand() * 0.08, 1.6, col.set("#ffffff"), 0.22 + heat * 0.25, 2.2);
    if (burnt && rand() < 0.3) smoke.emit((rand() - 0.5) * 0.3, 1.12, (rand() - 0.5) * 0.3, 0, 0.4, 0, 0.18, 1.6, col.set("#4a4643"), 0.35, 1.6);
    steam.update(dt); flame.update(dt); smoke.update(dt);
    void r2;
    // wok tilt / toss
    tilt = damp(tilt, 0, 7, dt); toss = Math.max(0, toss - dt * 2);
    wok.rotation.x = -Math.sin(Math.min(1, tilt) * Math.PI) * 0.22; wok.position.z = -Math.sin(Math.min(1, tilt) * Math.PI) * 0.06; wok.position.y = 0.95 + Math.sin(Math.min(1, tilt) * Math.PI) * 0.03;
    glaze = sauce ? Math.min(0.5, glaze + dt * 0.8) : 0;
    const sc = sauce ? new THREE.Color(sauceById.get(sauce)!.color) : null;
    // pieces
    for (const s of shapes.values()) s.userData.n = 0;
    let anyDead = false;
    for (const p of pieces) {
      if (p.mode === "gone") { anyDead = true; continue; }
      if (p.mode === "fly") {
        p.t += dt * 2.6; const u = clamp(p.t, 0, 1);
        if (p.plate === 1) v.lerpVectors(p.from, p.to, u).setY(lerp(p.from.y, p.to.y, u) + Math.sin(u * Math.PI) * 0.35);
        else v.lerpVectors(p.from, p.to, u).setY(lerp(p.from.y, p.to.y, u) + Math.sin(u * Math.PI) * 0.45);
        if (p.t >= 1) { if (p.plate === 1) { p.mode = "plate"; p.plate = 2; } else { p.mode = "wok"; p.y = p.to.y; } }
        p.rot.x += p.spin.x * dt; p.rot.y += p.spin.y * dt;
      } else if (p.mode === "wok") {
        // bounce in the bowl
        const floor = wok.position.y + bowlY(p.r) + 0.015 - Math.sin(Math.min(1, tilt) * Math.PI) * 0.12 * (Math.sin(p.a) * p.r);
        p.vy -= 9.8 * dt; p.y += p.vy * dt;
        if (p.y < floor) { p.y = floor; p.vy = p.vy < -0.6 ? -p.vy * 0.25 : 0; p.spin.multiplyScalar(0.8); }
        if (p.y > floor + 0.01) { p.rot.x += p.spin.x * dt; p.rot.y += p.spin.y * dt; p.rot.z += p.spin.z * dt; if (toss > 0.6) { p.a += dt * 0.8; } }
        v.set(Math.cos(p.a) * p.r, p.y, Math.sin(p.a) * p.r + wok.position.z);
      } else { // plate (decor pans, or served bowl at the pass)
        if (p.plate === 2) { if (plateT <= 0) { p.mode = "gone"; anyDead = true; continue; } v.copy(p.to); v.y = p.to.y + (plate.position.y - (PASS_Y + 0.04)); }
        else v.copy(p.to);
      }
      q.setFromEuler(p.rot); mtx.compose(v, q, one); p.mesh.setMatrixAt(p.idx, mtx);
      col.copy(p.base);
      if (p.mode === "wok" || (p.mode === "fly" && p.plate === 1) || p.plate === 2) { col.lerp(burntC, burnt ? 0.45 : pips * 0.06); if (sc && p.mode === "wok") col.lerp(sc, glaze); }
      p.mesh.setColorAt(p.idx, col);
    }
    if (anyDead) compact();
    for (const s of shapes.values()) { s.instanceMatrix.needsUpdate = true; if (s.instanceColor) s.instanceColor.needsUpdate = true; }
    // plate at the pass
    if (plateT > 0) { plateT -= dt; plate.position.y = PASS_Y + 0.04 + (plateT < 0.25 ? (0.25 - plateT) * 1.5 : 0); plate.scale.setScalar(plateT < 0.25 ? Math.max(0.01, plateT / 0.25) : 1); if (plateT <= 0) plate.visible = false; }
    // customers
    for (const c of custs) {
      if (c.state === "gone") continue;
      c.t += dt; const root3 = c.av.root;
      if (c.state === "in") {
        v.subVectors(c.target, c.pos); const d = v.length();
        if (d < 0.05) { c.state = "wait"; c.av.anim = 0; root3.rotation.y = damp(root3.rotation.y, Math.PI, 8, dt); }
        else { v.normalize(); c.pos.addScaledVector(v, Math.min(d, 2.2 * dt)); c.av.anim = 1; root3.rotation.y = Math.atan2(-v.x, -v.z); }
        c.draw(1, "ok");
      } else if (c.state === "wait") {
        root3.rotation.y = damp(root3.rotation.y, Math.PI, 8, dt);
        const t = tickets.find((tt) => tt.cust === c); const fr = t ? t.t / t.T : 1;
        c.av.anim = 0; if (fr < 0.25) root3.rotation.y = Math.PI + Math.sin(c.t * 14) * 0.08;
      } else if (c.state === "happy" || c.state === "mad" || c.state === "out") {
        if (c.state === "happy") { c.draw(1, "happy"); if (c.t > 0.45) c.bowl.visible = true; }
        else if (c.state === "mad") c.draw(0, "mad");
        if (c.t > (c.state === "happy" ? 1.1 : 0.6)) { c.av.emote = ""; v.set(4.8 - c.pos.x, 0, -3.8 - c.pos.z); const d = v.length(); if (d < 0.1) { c.state = "gone"; c.dispose(scene); continue; } v.normalize(); c.pos.addScaledVector(v, Math.min(d, 2.4 * dt)); c.av.anim = 1; root3.rotation.y = Math.atan2(-v.x, -v.z); }
        c.ring.visible = c.t < 1.2;
      }
      root3.position.copy(c.pos); c.av.tick(dt, 1);
    }
    for (let i = custs.length - 1; i >= 0; i--) if (custs[i].state === "gone") custs.splice(i, 1);
    // lamp flicker
    lamp.intensity = 5 + fireBoost * 2;
  }
  function compact() {
    for (let i = pieces.length - 1; i >= 0; i--) if (pieces[i].mode === "gone") pieces.splice(i, 1);
    const cnt = new Map<THREE.InstancedMesh, number>(); for (const s of shapes.values()) cnt.set(s, 0);
    for (const p of pieces) { const n = cnt.get(p.mesh)!; p.idx = n; cnt.set(p.mesh, n + 1); }
    for (const [s, n] of cnt) s.count = n;
  }

  botView = () => ({ tickets: live().map((t) => ({ items: t.items, sauce: t.sauce, left: t.t })), wok: [...wokSet], sauce, heat, pips, bins: bins.map((b) => b.id), sauces: sauces.map((s) => s.id), over: ended });

  return {
    scene, camera, update,
    // fit the station to the screen before the first frame (update() does it every frame); the opening looks down
    // over Morrison's dining hall from the high front corner first
    entry: { settle: frame, establish: { pos: { x: 3.6, y: 4.7, z: 2.2 }, look: { x: -0.5, y: 0.6, z: -4 }, fov: 72 } },
    dispose() {
      off(); botView = null; root.remove(); unstyle();
      for (const c of custs) c.dispose(scene);
      room.dispose(); wg.dispose(); hg.dispose(); wokMat.dispose(); handleMat.dispose(); panGeo.dispose(); panMat.dispose(); pieceMat.dispose(); bowlMat.dispose(); foodMat.dispose(); plate.geometry.dispose();
      for (const s of shapes.values()) { s.geometry.dispose(); s.dispose(); }
      steam.dispose(); flame.dispose(); smoke.dispose();
    },
  };
}

/** Scripted player for the dev harness (?auto=1). Not used by the framework. */
let botT = 0;
export function __bot(dt: number, act: { press(code: string): void }) {
  const s = botView?.(); if (!s || s.over) return;
  botT -= dt; if (botT > 0) return;
  const t = [...s.tickets].sort((a, b) => a.left - b.left)[0]; if (!t) return;
  const miss = t.items.find((i) => !s.wok.includes(i));
  if (miss) { act.press(`Digit${s.bins.indexOf(miss) + 1}`); botT = 0.32; return; }
  if (s.sauce !== t.sauce) { act.press(`Key${"QWERT"[Math.max(0, s.sauces.indexOf(t.sauce))]}`); botT = 0.3; return; }
  if (s.pips < 2) { if (s.heat > 0.66 + Math.random() * 0.1) { act.press("Space"); botT = 0.2; } return; }
  act.press("Enter"); botT = 0.6;
}

const stirFry: Activity = {
  key: "stir_fry",
  title: "Morrison Stir-Fry",
  kicker: "TONI MORRISON HALL · NORTH CAMPUS DINING",
  headline: "Can You Survive the Dinner Rush at the Wok?",
  dek: "The line at Morrison's stir-fry station is out the door. Read the tickets, work the wok, and get every bowl out before the next wave of hungry students.",
  goal: "Serve at least 4 bowls: add each ticket's ingredients and sauce, toss twice in the green, then serve.",
  controls: [
    { key: "Tap bins / 1–8", does: "Add an ingredient" },
    { key: "Sauce / Q–T", does: "Add the sauce" },
    { key: "Toss / Space", does: "Toss when the sizzle is green (2×)" },
    { key: "Serve / Enter", does: "Plate it for the right ticket" },
  ],
  venue: { hotspot: "stirfry", fac: "3221" },
  units: "points",
  higherIsBetter: true,
  minDurationMs: 22500,
  maxScore: 5000,
  start,
};
export default stirFry;
