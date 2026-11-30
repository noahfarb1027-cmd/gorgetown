/** Procedural detail textures (drawn once per room into canvases; nothing is shipped). Calm, crisp, low-contrast. */
import * as THREE from "three";
import { rng } from "./builder";

type G = CanvasRenderingContext2D;
type Painter = (g: G, w: number, h: number, r: () => number) => void;

function shade(hexc: string, k: number, warm = 0): string {
  const c = new THREE.Color(hexc).convertLinearToSRGB(); const f = (v: number, s: number) => Math.max(0, Math.min(255, Math.round(v * 255 * k + s)));
  return `rgb(${f(c.r, warm)},${f(c.g, 0)},${f(c.b, -warm)})`;
}
/** Low-frequency mottling so big surfaces are not dead flat. */
function mottle(g: G, w: number, h: number, r: () => number, alpha: number, cells = 6) {
  const c = document.createElement("canvas"); c.width = c.height = cells;
  const t = c.getContext("2d")!; const im = t.createImageData(cells, cells);
  for (let i = 0; i < cells * cells; i++) { const v = r() > 0.5 ? 255 : 0; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255 * r(); }
  t.putImageData(im, 0, 0);
  g.save(); g.globalAlpha = alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
  for (let ox = -1; ox <= 0; ox++) for (let oz = -1; oz <= 0; oz++) g.drawImage(c, ox * w + w / 2, oz * h + h / 2, w, h);
  g.restore();
}

const P: Record<string, { size: number; paint: Painter; alpha?: boolean }> = {
  // Boards running along U. Tile = 2.4 m.
  planks: { size: 1024, paint: (g, w, h, r) => {
    const n = 16, ph = h / n;
    for (let j = 0; j < n; j++) {
      let x = -r() * w * 0.5;
      while (x < w) {
        const len = w * (0.45 + r() * 0.5), k = 0.9 + r() * 0.14;
        g.fillStyle = shade("#f1ebe2", k, (r() - 0.5) * 8); g.fillRect(x, j * ph, len, ph);
        g.strokeStyle = "rgba(60,40,20,0.05)"; g.lineWidth = 1;
        for (let s = 0; s < 3; s++) { const yy = j * ph + ph * (0.2 + r() * 0.6); g.beginPath(); g.moveTo(x, yy); g.bezierCurveTo(x + len * 0.3, yy + (r() - 0.5) * 6, x + len * 0.6, yy + (r() - 0.5) * 6, x + len, yy); g.stroke(); }
        g.fillStyle = "rgba(40,25,10,0.28)"; g.fillRect(x + len - 1, j * ph, 1.5, ph);
        x += len;
      }
      g.fillStyle = "rgba(40,25,10,0.30)"; g.fillRect(0, j * ph, w, 1.5);
    }
  } },
  // Point-de-Hongrie chevrons (the Louvre floor). Tile = 1.6 m, 4 columns.
  chevron: { size: 1024, paint: (g, w, h, r) => {
    const cols = 4, cw = w / cols, n = 16, sp = h / n;
    for (let c = 0; c < cols; c++) {
      g.save(); g.beginPath(); g.rect(c * cw, 0, cw, h); g.clip();
      const dir = c % 2 ? 1 : -1;
      for (let j = -6; j < n + 6; j++) {
        const y0 = j * sp, k = 0.9 + r() * 0.13;
        g.fillStyle = shade("#f0e9de", k, (r() - 0.5) * 8);
        g.beginPath(); g.moveTo(c * cw, y0); g.lineTo((c + 1) * cw, y0 + dir * cw); g.lineTo((c + 1) * cw, y0 + dir * cw + sp); g.lineTo(c * cw, y0 + sp); g.closePath(); g.fill();
        g.strokeStyle = "rgba(50,30,10,0.22)"; g.lineWidth = 1.2; g.beginPath(); g.moveTo(c * cw, y0); g.lineTo((c + 1) * cw, y0 + dir * cw); g.stroke();
      }
      g.restore();
      g.fillStyle = "rgba(50,30,10,0.25)"; g.fillRect(c * cw - 0.75, 0, 1.5, h);
    }
  } },
  // Quiet vertical wood grain for panelling and furniture. Tile = 1.2 m.
  grain: { size: 512, paint: (g, w, h, r) => {
    g.fillStyle = "#efe9e0"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { const x = r() * w; g.strokeStyle = `rgba(70,45,20,${0.03 + r() * 0.05})`; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (r() - 0.5) * 14, h * 0.33, x + (r() - 0.5) * 14, h * 0.66, x, h); g.stroke(); }
    mottle(g, w, h, r, 0.04, 5);
  } },
  // Random-coursed Ithaca bluestone ("Llenroc"): cool greys with warm ochre stones. Tile = 3.2 m.
  llenroc: { size: 1024, paint: (g, w, h, r) => ashlar(g, w, h, r, ["#8f9498", "#7f868c", "#9aa0a2", "#858a8a", "#a39d8e", "#b09c7c", "#77808a", "#93928c"], "#b9b6ad", [0.14, 0.2, 0.26, 0.2], 0.25, 0.75) },
  // Warm yellow sandstone ashlar (Uris Library). Tile = 3.2 m.
  sandstone: { size: 1024, paint: (g, w, h, r) => ashlar(g, w, h, r, ["#cdb98f", "#c6b086", "#d3c19a", "#bfa97f", "#c9b993"], "#ddd3ba", [0.3, 0.3, 0.36], 0.5, 1.0) },
  // Smooth cream limestone in large even courses. Tile = 3.2 m.
  limestone: { size: 1024, paint: (g, w, h, r) => ashlar(g, w, h, r, ["#ded6c2", "#d8cfb8", "#e2dac8", "#d5ccb6"], "#c2b9a2", [0.4], 0.9, 1.3) },
  // Running-bond brick, near-white so the tint sets the colour. Tile = 1.6 m.
  brick: { size: 1024, paint: (g, w, h, r) => {
    g.fillStyle = "#d9d2c6"; g.fillRect(0, 0, w, h);
    const rows = 24, bh = h / rows, bw = w / 8;
    for (let j = 0; j < rows; j++) for (let i = -1; i < 8; i++) {
      const x = i * bw + (j % 2 ? bw / 2 : 0); g.fillStyle = shade("#f2ece6", 0.86 + r() * 0.16, (r() - 0.5) * 10);
      g.fillRect(x + 1.5, j * bh + 1.5, bw - 3, bh - 3);
    }
  } },
  // Painted concrete block. Tile = 1.6 m (0.4 × 0.2 m blocks).
  cmu: { size: 512, paint: (g, w, h, r) => {
    g.fillStyle = "#f3f1ec"; g.fillRect(0, 0, w, h); mottle(g, w, h, r, 0.03, 7);
    g.fillStyle = "rgba(0,0,0,0.10)";
    for (let j = 0; j < 8; j++) { g.fillRect(0, (j * h) / 8, w, 1.5); for (let i = 0; i < 4; i++) g.fillRect((i * w) / 4 + (j % 2 ? w / 8 : 0), (j * h) / 8, 1.5, h / 8); }
  } },
  // Terrazzo: fine marble chips. Tile = 1.2 m.
  terrazzo: { size: 1024, paint: (g, w, h, r) => {
    g.fillStyle = "#ebe7df"; g.fillRect(0, 0, w, h);
    const cols = ["rgba(255,255,255,0.7)", "rgba(120,110,100,0.35)", "rgba(170,150,130,0.4)", "rgba(90,90,95,0.3)", "rgba(200,180,150,0.45)"];
    for (let i = 0; i < 5200; i++) {
      const x = r() * w, y = r() * h, s = 1 + r() * 2.6, a = r() * 6.28; g.fillStyle = cols[(r() * cols.length) | 0];
      g.beginPath(); g.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s); g.lineTo(x + Math.cos(a + 2.2) * s, y + Math.sin(a + 2.2) * s); g.lineTo(x + Math.cos(a + 4.1) * s * 0.9, y + Math.sin(a + 4.1) * s * 0.9); g.fill();
    }
  } },
  // Square tiles with thin grout. Tile = 8 × 8 tiles.
  tile: { size: 512, paint: (g, w, h, r) => {
    const n = 8, s = w / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { g.fillStyle = shade("#f4f2ee", 0.95 + r() * 0.05); g.fillRect(i * s, j * s, s, s); }
    g.fillStyle = "rgba(90,95,100,0.35)"; for (let i = 0; i < n; i++) { g.fillRect(i * s - 0.75, 0, 1.5, h); g.fillRect(0, i * s - 0.75, w, 1.5); }
  } },
  // Carpet / matting weave. Tile = 0.8 m.
  weave: { size: 256, paint: (g, w, h, r) => {
    const im = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = 232 + ((i % w) + ((i / w) | 0)) % 2 * 6 + r() * 12; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
    g.putImageData(im, 0, 0);
  } },
  // Polished marble: soft cloudy ground with thin veins, laid as 0.6 m slabs. Tile = 2.4 m.
  marble: { size: 1024, paint: (g, w, h, r) => {
    g.fillStyle = "#f1eee8"; g.fillRect(0, 0, w, h); mottle(g, w, h, r, 0.08, 7); mottle(g, w, h, r, 0.05, 19);
    for (let v = 0; v < 9; v++) {
      let x = r() * w, y = r() * h, a = r() * 6.28; g.strokeStyle = `rgba(110,100,95,${0.07 + r() * 0.1})`; g.lineWidth = 0.6 + r() * 1.4; g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 40; k++) { a += (r() - 0.5) * 0.7; x += Math.cos(a) * 18; y += Math.sin(a) * 18; g.lineTo(x, y); } g.stroke();
    }
    g.fillStyle = "rgba(80,70,60,0.18)"; for (let i = 0; i < 4; i++) { g.fillRect((i * w) / 4 - 0.6, 0, 1.2, h); g.fillRect(0, (i * h) / 4 - 0.6, w, 1.2); }
  } },
  // Suspended acoustic ceiling: 0.6 m tiles with fissured dots and a T-bar grid. Tile = 2.4 m.
  acoustic: { size: 512, paint: (g, w, h, r) => {
    g.fillStyle = "#f2f1ec"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(90,90,85,${0.08 + r() * 0.12})`; g.fillRect(r() * w, r() * h, 1 + r() * 1.5, 1 + r()); }
    g.fillStyle = "rgba(150,150,145,0.7)"; for (let i = 0; i < 4; i++) { g.fillRect((i * w) / 4 - 2, 0, 4, h); g.fillRect(0, (i * h) / 4 - 2, w, 4); }
  } },
  // Board-formed concrete: vertical board imprints. Tile = 2.4 m (≈ 0.15 m boards).
  boardform: { size: 1024, paint: (g, w, h, r) => {
    g.fillStyle = "#e8e5df"; g.fillRect(0, 0, w, h);
    const n = 16, bw = w / n;
    for (let i = 0; i < n; i++) { g.fillStyle = shade("#efebe4", 0.93 + r() * 0.1); g.fillRect(i * bw, 0, bw, h);
      g.strokeStyle = "rgba(90,80,70,0.05)"; for (let s = 0; s < 4; s++) { const x = i * bw + r() * bw; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (r() - 0.5) * 8, h * 0.3, x + (r() - 0.5) * 8, h * 0.7, x, h); g.stroke(); }
      g.fillStyle = "rgba(60,55,50,0.16)"; g.fillRect(i * bw - 0.7, 0, 1.4, h); }
    g.fillStyle = "rgba(60,55,50,0.25)"; for (const t of [0.25, 0.75]) for (const s of [0.25, 0.75]) { g.beginPath(); g.arc(w * s, h * t, 3, 0, 6.3); g.fill(); }
    mottle(g, w, h, r, 0.05, 9);
  } },
  // Cut-pile carpet tiles (0.5 m, alternating pile direction). Tile = 2 m.
  carpet: { size: 512, paint: (g, w, h, r) => {
    const n = 4, s = w / n, im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = ((x / s) | 0) + ((y / s) | 0), v = 226 + (q % 2 ? 8 : 0) + r() * 22; const i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    g.putImageData(im, 0, 0);
  } },
  // Synthetic turf: fine blade noise, tufted rows and two mowing stripes (light / dark) across U. Tile = 9 m.
  turf: { size: 1024, paint: (g, w, h, r) => {
    const im = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const stripe = x < w / 2 ? 14 : -10, row = (y % 6) < 1 ? -10 : 0, v = 206 + stripe + row + (r() - 0.5) * 46, i = (y * w + x) * 4;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = Math.max(0, Math.min(255, v)); im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    // blade tips catching light
    g.globalAlpha = 0.18; g.strokeStyle = "#ffffff"; g.lineWidth = 1;
    for (let k = 0; k < 9000; k++) { const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y - 2 - r() * 4); g.stroke(); }
    g.globalAlpha = 1; mottle(g, w, h, r, 0.05, 9);
  } },
  // Vertical timber slats with dark gaps. Tile = 1.2 m.
  slats: { size: 512, paint: (g, w, h, r) => {
    g.fillStyle = "#3a3026"; g.fillRect(0, 0, w, h);
    const n = 16, sw = w / n;
    for (let i = 0; i < n; i++) { g.fillStyle = shade("#f0e6d8", 0.9 + r() * 0.12, (r() - 0.5) * 8); g.fillRect(i * sw + 3, 0, sw - 6, h); g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(i * sw + 3, 0, 2, h); }
  } },
  // Glazed structural block (8 × 16 in. faces, glossy, thin joints). Tile = 1.6 m.
  glazed: { size: 512, paint: (g, w, h, r) => {
    const rows = 8, cols = 4, bh = h / rows, bw = w / cols;
    g.fillStyle = "#cfcbc2"; g.fillRect(0, 0, w, h);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { g.fillStyle = shade("#f5f3ee", 0.95 + r() * 0.05); g.fillRect(i * bw + 1.5, j * bh + 1.5, bw - 3, bh - 3); g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(i * bw + 4, j * bh + 4, bw - 8, 3); }
  } },
  // Square-edged stone flags (1.2 m) for halls and porches. Tile = 2.4 m.
  flags: { size: 1024, paint: (g, w, h, r) => {
    g.fillStyle = "#bdb6a8"; g.fillRect(0, 0, w, h); const n = 2, s = w / n;
    for (let j = 0; j < n * 2; j++) for (let i = 0; i < n; i++) { const x = i * s + (j % 2 ? s / 2 : 0); for (const ox of [0, -w]) { g.fillStyle = shade("#efeae0", 0.9 + r() * 0.12, (r() - 0.5) * 6); g.fillRect(x + ox + 2, (j * s) / 2 + 2, s - 4, s / 2 - 4); } }
    mottle(g, w, h, r, 0.06, 13);
  } },
  // Black-and-white marble checkerboard (0.6 m). Tile = 1.2 m.
  checker: { size: 512, paint: (g, w, h, r) => {
    const s = w / 2;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { g.fillStyle = (i + j) % 2 ? "#5a5650" : "#efece4"; g.fillRect(i * s, j * s, s, s); }
    mottle(g, w, h, r, 0.07, 11); g.fillStyle = "rgba(60,55,50,0.3)"; g.fillRect(0, 0, w, 1.2); g.fillRect(0, s - 0.6, w, 1.2); g.fillRect(0, 0, 1.2, h); g.fillRect(s - 0.6, 0, 1.2, h);
  } },
  // Smooth concrete / plaster mottling. Tile = 4 m.
  concrete: { size: 512, paint: (g, w, h, r) => { g.fillStyle = "#eeece8"; g.fillRect(0, 0, w, h); mottle(g, w, h, r, 0.025, 7); mottle(g, w, h, r, 0.02, 31); } },
  // One shelf of book spines (1.6 m × 0.32 m).
  books: { size: 1024, paint: (g, w, hh, r) => {
    const h = hh; g.fillStyle = "#1c1611"; g.fillRect(0, 0, w, h);
    const pal = ["#5b3a26", "#6e4a2f", "#3d2b1f", "#7a2e22", "#5a1f1c", "#2f4034", "#27344a", "#8a6a3f", "#9a8460", "#4a4038", "#6b5a45", "#3b2f3f", "#7d5536", "#a08f73"];
    let x = 2;
    while (x < w - 4) {
      const bw = 14 + r() * 26, bh = h * (0.72 + r() * 0.24), c = pal[(r() * pal.length) | 0];
      if (r() < 0.04) { x += bw * 0.8; continue; }
      const gr = g.createLinearGradient(x, 0, x + bw, 0); gr.addColorStop(0, shade(c, 0.75)); gr.addColorStop(0.35, shade(c, 1.12)); gr.addColorStop(1, shade(c, 0.7));
      g.fillStyle = gr; g.fillRect(x, h - bh, bw - 1, bh);
      if (r() < 0.7) { g.fillStyle = "rgba(214,180,110,0.75)"; const y = h - bh * (0.75 + r() * 0.12); g.fillRect(x + 2, y, bw - 5, 2); g.fillRect(x + 2, y + 9 + r() * 14, bw - 5, 2); }
      if (r() < 0.4) { g.fillStyle = "rgba(20,14,10,0.55)"; g.fillRect(x + 3, h - bh * 0.55, bw - 7, bh * 0.16); }
      x += bw;
    }
  } },
  // Leaded diamond quarries. Tile = 0.6 m.
  leaded: { size: 512, paint: (g, w, h, r) => {
    g.fillStyle = "#f4f1e6"; g.fillRect(0, 0, w, h);
    const n = 4, s = w / n;
    for (let j = -1; j <= n * 2; j++) for (let i = -1; i <= n; i++) {
      const cx = i * s + (j % 2 ? s / 2 : 0), cy = (j * s) / 2;
      g.fillStyle = ["#f6f3e8", "#efe9d2", "#f2efe4", "#e6ebdc", "#f3e7c9"][(r() * 5) | 0];
      g.beginPath(); g.moveTo(cx, cy - s / 2); g.lineTo(cx + s / 2, cy); g.lineTo(cx, cy + s / 2); g.lineTo(cx - s / 2, cy); g.closePath(); g.fill();
    }
    g.strokeStyle = "#3a3d3c"; g.lineWidth = 5;
    for (let i = -n; i <= n * 2; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s + w, h); g.stroke(); g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s - w, h); g.stroke(); }
  } },
  // Ornate iron scrollwork panel with alpha (1 m × 1 m).
  lace: { size: 512, alpha: true, paint: (g, w, h) => {
    g.clearRect(0, 0, w, h); g.strokeStyle = "#fff"; g.fillStyle = "#fff"; g.lineCap = "round";
    const sp = (cx: number, cy: number, r0: number, a0: number, turns: number, dir: number, lw: number) => {
      g.lineWidth = lw; g.beginPath();
      for (let i = 0; i <= 40; i++) { const t = i / 40, a = a0 + dir * t * turns * Math.PI * 2, rr = r0 * (1 - t * 0.82); const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke(); g.beginPath(); g.arc(cx, cy, lw * 0.9, 0, 6.3); g.fill();
    };
    g.fillRect(0, 0, w, 22); g.fillRect(0, h - 22, w, 22); g.fillRect(0, 60, w, 10); g.fillRect(0, h - 70, w, 10);
    for (let k = 0; k < 2; k++) {
      const x0 = k * w / 2, m = w / 4;
      g.fillRect(x0 - 6, 0, 12, h); g.fillRect(x0 + m - 4, 70, 8, h - 140);
      for (const sx of [-1, 1]) {
        sp(x0 + m + sx * m * 0.5, h * 0.34, m * 0.42, sx > 0 ? Math.PI : 0, 1.6, sx, 9);
        sp(x0 + m + sx * m * 0.5, h * 0.66, m * 0.42, sx > 0 ? Math.PI : 0, 1.6, -sx, 9);
        sp(x0 + m + sx * m * 0.52, h * 0.5, m * 0.2, Math.PI / 2, 1.2, sx, 7);
      }
      for (let i = 0; i < 4; i++) { g.lineWidth = 6; g.beginPath(); g.arc(x0 + m / 2 + (i * m) / 1.5 - m / 4, 41, 13, 0, 6.3); g.stroke(); g.beginPath(); g.arc(x0 + m / 2 + (i * m) / 1.5 - m / 4, h - 41, 13, 0, 6.3); g.stroke(); }
    }
    g.fillRect(w - 6, 0, 6, h);
  } },
  // Soft-edged sun patch with the shadow of a mullion cross and glazing bars (sun through a real window).
  soft: { size: 256, alpha: true, paint: (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const e = 22;
    for (let i = 0; i < e; i++) { g.fillStyle = `rgba(255,255,255,${0.065})`; g.fillRect(i, i, w - i * 2, h - i * 2); }
    g.globalCompositeOperation = "destination-out"; g.filter = "blur(3px)";
    g.fillStyle = "rgba(0,0,0,0.85)"; g.fillRect(w / 2 - 4, 0, 8, h); g.fillRect(0, h * 0.5 - 4, w, 8);
    g.fillStyle = "rgba(0,0,0,0.55)"; for (const t of [0.25, 0.75]) { g.fillRect(w * t - 2, 0, 4, h); g.fillRect(0, h * t - 2, w, 4); }
    g.filter = "none"; g.globalCompositeOperation = "source-over";
  } },
  // Glass block (8 in. units, 0.2 m): pale glowing squares with a wavy fluted face and grey mortar joints. Tile = 1.6 m.
  glassblock: { size: 512, paint: (g, w, h, r) => {
    const n = 8, s = w / n; g.fillStyle = "#9aa3a6"; g.fillRect(0, 0, w, h);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i * s + 4, y = j * s + 4, gr = g.createRadialGradient(x + s / 2, y + s / 2, 2, x + s / 2, y + s / 2, s * 0.7);
      gr.addColorStop(0, "#ffffff"); gr.addColorStop(1, shade("#dfe9ea", 0.92 + r() * 0.06)); g.fillStyle = gr; g.fillRect(x, y, s - 8, s - 8);
      g.strokeStyle = "rgba(120,140,145,0.22)"; g.lineWidth = 2; for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(x, y + (k * (s - 8)) / 6); g.bezierCurveTo(x + s * 0.3, y + (k * (s - 8)) / 6 - 5, x + s * 0.6, y + (k * (s - 8)) / 6 + 5, x + s - 8, y + (k * (s - 8)) / 6); g.stroke(); }
    }
  } },
  // Radial glow for fixture halos.
  halo: { size: 128, alpha: true, paint: (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(0.12, "rgba(255,255,255,0.45)"); gr.addColorStop(0.4, "rgba(255,255,255,0.1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.clearRect(0, 0, w, h); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  } },
  // Encaustic cement tile: a calm two-tone quatrefoil star on a 0.2 m square, border lines. Tile = 0.8 m (4 × 4).
  encaustic: { size: 512, paint: (g, w, h, r) => {
    const n = 4, s = w / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = i * s, y = j * s, k = 0.97 + r() * 0.04;
      g.fillStyle = shade("#efe8da", k); g.fillRect(x, y, s, s);
      g.fillStyle = shade("#9c8c76", k); g.beginPath();
      for (let q = 0; q < 8; q++) { const a = (q / 8) * Math.PI * 2, rr = q % 2 ? s * 0.18 : s * 0.42; g.lineTo(x + s / 2 + Math.cos(a) * rr, y + s / 2 + Math.sin(a) * rr); }
      g.closePath(); g.fill();
      g.fillStyle = shade("#efe8da", k); g.beginPath(); g.arc(x + s / 2, y + s / 2, s * 0.1, 0, 6.3); g.fill();
      g.fillStyle = shade("#6f6252", k); for (const [cx, cy] of [[x, y], [x + s, y], [x, y + s], [x + s, y + s]]) { g.beginPath(); g.arc(cx, cy, s * 0.14, 0, 6.3); g.fill(); }
      g.strokeStyle = "rgba(60,50,40,0.25)"; g.lineWidth = 1.5; g.strokeRect(x + 0.75, y + 0.75, s - 1.5, s - 1.5);
    }
    mottle(g, w, h, r, 0.05, 9);
  } },
  // White Hall style (kit/stonerow.ts). One bay of raised-panel oak wainscot: stiles either side, rails top and bottom,
  // a tall flat raised panel with a bevel (light from above). Used with explicit UVs: u = one bay, v = rail to rail.
  oakpanel: { size: 512, paint: (g, w, h, r) => {
    const grainV = (x0: number, y0: number, ww: number, hh: number, n: number) => { for (let i = 0; i < n; i++) { const x = x0 + r() * ww; g.strokeStyle = `rgba(90,50,15,${0.05 + r() * 0.09})`; g.lineWidth = 0.6 + r() * 2.2; g.beginPath(); g.moveTo(x, y0); g.bezierCurveTo(x + (r() - 0.5) * 18, y0 + hh * 0.33, x + (r() - 0.5) * 18, y0 + hh * 0.66, x + (r() - 0.5) * 6, y0 + hh); g.stroke(); } };
    const grainH = (x0: number, y0: number, ww: number, hh: number, n: number) => { for (let i = 0; i < n; i++) { const y = y0 + r() * hh; g.strokeStyle = `rgba(90,50,15,${0.05 + r() * 0.08})`; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); g.moveTo(x0, y); g.bezierCurveTo(x0 + ww * 0.33, y + (r() - 0.5) * 5, x0 + ww * 0.66, y + (r() - 0.5) * 5, x0 + ww, y); g.stroke(); } };
    const st = w * 0.13, rt = h * 0.1, rb = h * 0.13;
    g.fillStyle = shade("#f3ead8", 1.0); g.fillRect(0, 0, w, h);
    grainV(0, 0, st, h, 10); grainV(w - st, 0, st, h, 10); grainH(st, 0, w - 2 * st, rt, 8); grainH(st, h - rb, w - 2 * st, rb, 8);
    // the panel (slightly richer), its bevel and the shadow line round it
    const px0 = st, py0 = rt, px1 = w - st, py1 = h - rb, bv = w * 0.035;
    g.fillStyle = shade("#ecdcc0", 0.98); g.fillRect(px0, py0, px1 - px0, py1 - py0); grainV(px0, py0, px1 - px0, py1 - py0, 34);
    g.fillStyle = "rgba(255,245,225,0.32)"; g.beginPath(); g.moveTo(px0, py0); g.lineTo(px1, py0); g.lineTo(px1 - bv, py0 + bv); g.lineTo(px0 + bv, py0 + bv); g.closePath(); g.fill(); // top bevel lit
    g.fillStyle = "rgba(70,40,15,0.22)"; g.beginPath(); g.moveTo(px0, py1); g.lineTo(px1, py1); g.lineTo(px1 - bv, py1 - bv); g.lineTo(px0 + bv, py1 - bv); g.closePath(); g.fill(); // bottom bevel shade
    g.fillStyle = "rgba(70,40,15,0.12)"; g.beginPath(); g.moveTo(px0, py0); g.lineTo(px0 + bv, py0 + bv); g.lineTo(px0 + bv, py1 - bv); g.lineTo(px0, py1); g.closePath(); g.fill();
    g.fillStyle = "rgba(255,245,225,0.14)"; g.beginPath(); g.moveTo(px1, py0); g.lineTo(px1 - bv, py0 + bv); g.lineTo(px1 - bv, py1 - bv); g.lineTo(px1, py1); g.closePath(); g.fill();
    g.strokeStyle = "rgba(50,28,8,0.45)"; g.lineWidth = 2.5; g.strokeRect(px0, py0, px1 - px0, py1 - py0);
    g.fillStyle = "rgba(50,28,8,0.35)"; g.fillRect(0, 0, 2, h); g.fillRect(w - 2, 0, 2, h); // joints between bays
    mottle(g, w, h, r, 0.05, 5);
  } },
  // Vertical beaded / grooved oak boards (door jambs, arch reveals). Tile = 0.6 m (8 boards).
  beadboard: { size: 512, paint: (g, w, h, r) => {
    const n = 8, bw = w / n;
    for (let i = 0; i < n; i++) {
      g.fillStyle = shade("#f1e6d0", 0.94 + r() * 0.08); g.fillRect(i * bw, 0, bw, h);
      for (let k = 0; k < 6; k++) { const x = i * bw + r() * bw; g.strokeStyle = `rgba(90,50,15,${0.05 + r() * 0.07})`; g.lineWidth = 0.6 + r() * 1.4; g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (r() - 0.5) * 6, h * 0.4, x + (r() - 0.5) * 6, h * 0.7, x, h); g.stroke(); }
      g.fillStyle = "rgba(45,25,8,0.5)"; g.fillRect(i * bw, 0, 2.5, h); g.fillStyle = "rgba(255,240,210,0.25)"; g.fillRect(i * bw + 2.5, 0, 1.5, h);
      g.fillStyle = "rgba(45,25,8,0.18)"; g.fillRect(i * bw + bw * 0.5 - 1, 0, 2, h); // the bead
    }
  } },
  // Cleft slate tiles in staggered courses (0.6 × 0.3 m). Light grey: the tint sets the green-grey. Tile = 2.4 m.
  slate: { size: 1024, paint: (g, w, h, r) => {
    g.fillStyle = "#7c807e"; g.fillRect(0, 0, w, h);
    const cols = 4, rows = 8, tw = w / cols, th = h / rows;
    for (let j = 0; j < rows; j++) for (let i = -1; i < cols; i++) {
      const x = i * tw + (j % 2 ? tw / 2 : 0), y = j * th, k = 0.8 + r() * 0.24;
      g.fillStyle = shade("#e8ebe8", k, (r() - 0.5) * 6); g.fillRect(x + 2, y + 2, tw - 4, th - 4);
      for (let s = 0; s < 5; s++) { g.fillStyle = `rgba(${r() > 0.5 ? "255,255,255" : "30,34,32"},${0.03 + r() * 0.05})`; const sx = x + r() * tw, sy = y + r() * th; g.beginPath(); g.ellipse(sx, sy, tw * (0.1 + r() * 0.3), th * (0.05 + r() * 0.15), r() * 0.4, 0, 6.3); g.fill(); }
    }
    mottle(g, w, h, r, 0.06, 9);
  } },
  // Slate squares laid on the diagonal (0.42 m), as on the atrium floor and the landings. Tile = 2.4 m.
  slateDiag: { size: 1024, paint: (g, w, h, r) => {
    g.fillStyle = "#7c807e"; g.fillRect(0, 0, w, h);
    const n = 4, s = w / n;
    for (let j = -1; j <= 2 * n; j++) for (let i = -1; i <= n; i++) {
      const cx = i * s + (j % 2 ? s / 2 : 0), cy = (j * s) / 2, k = 0.8 + r() * 0.24, d = s / 2 - 2.5;
      g.fillStyle = shade("#e8ebe8", k, (r() - 0.5) * 6); g.beginPath(); g.moveTo(cx, cy - d); g.lineTo(cx + d, cy); g.lineTo(cx, cy + d); g.lineTo(cx - d, cy); g.closePath(); g.fill();
      for (let q = 0; q < 3; q++) { g.fillStyle = `rgba(${r() > 0.5 ? "255,255,255" : "30,34,32"},${0.03 + r() * 0.05})`; g.beginPath(); g.ellipse(cx + (r() - 0.5) * d, cy + (r() - 0.5) * d, d * (0.2 + r() * 0.3), d * (0.08 + r() * 0.15), r() * 3, 0, 6.3); g.fill(); }
    }
    mottle(g, w, h, r, 0.06, 9);
  } },
};

function ashlar(g: G, w: number, h: number, r: () => number, pal: string[], mortar: string, courses: number[], minL: number, maxL: number) {
  g.fillStyle = mortar; g.fillRect(0, 0, w, h);
  const ppm = w / 3.2; let y = 0;
  const rows: number[] = []; let tot = 0;
  while (tot < 3.2 - 0.1) { const c = courses[(r() * courses.length) | 0]; rows.push(c); tot += c; }
  const k = 3.2 / tot;
  for (const c of rows) {
    const ch = c * k * ppm; let x = -r() * maxL * ppm;
    while (x < w) {
      const len = (minL + r() * (maxL - minL)) * ppm;
      g.fillStyle = shade(pal[(r() * pal.length) | 0], 0.94 + r() * 0.12);
      g.fillRect(x + 1.5, y + 1.5, len - 3, ch - 3);
      g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(x + 1.5, y + 1.5, len - 3, 2);
      g.fillStyle = "rgba(0,0,0,0.07)"; g.fillRect(x + 1.5, y + ch - 3.5, len - 3, 2);
      x += len;
    }
    y += ch;
  }
  mottle(g, w, h, r, 0.05, 11);
}

export type TexName = keyof typeof P;

/**
 * CC0 photo textures (Poly Haven, normalised to a neutral near-white so the baked tint sets the colour; 512 px JPEG,
 * ~0.5 MB total in /campus/itex/). Fetched once, on the first building entry — never on the world's critical path —
 * and used in place of the procedural painter of the same name; `m` = metres per tile.
 */
const PHOTO: Record<string, { file: string; m: number }> = {
  planks: { file: "planks.jpg", m: 1.2 }, grain: { file: "grain.jpg", m: 1.6 }, marble: { file: "marble.jpg", m: 2.4 },
  terrazzo: { file: "terrazzo.jpg", m: 1.4 }, carpet: { file: "carpet.jpg", m: 1.0 }, concrete: { file: "plaster.jpg", m: 3.0 }, brick: { file: "brick.jpg", m: 2.0 },
};
const photos = new Map<string, HTMLImageElement>();
let photoLoad: Promise<void> | null = null;
/** Start (once) and await the photo textures; resolves after `timeout` ms regardless, rooms then use procedural ones. */
export function loadPhotoTextures(timeout = 3500): Promise<void> {
  if (typeof Image === "undefined" || new URLSearchParams(location.search).has("notex")) return Promise.resolve();
  photoLoad ??= Promise.all(Object.entries(PHOTO).map(([k, p]) => new Promise<void>((res) => {
    const im = new Image(); im.decoding = "async";
    im.onload = () => { photos.set(k, im); res(); }; im.onerror = () => res(); im.src = `/campus/itex/${p.file}`;
  }))).then(() => undefined);
  return Promise.race([photoLoad, new Promise<void>((r) => setTimeout(r, timeout))]);
}
/** Metres per tile of the photo texture `name`, when it is loaded. */
export function photoTile(name: string): number | undefined { return photos.has(name) ? PHOTO[name].m : undefined; }

export function makeTexture(name: string, aniso = 8): THREE.Texture {
  const im = photos.get(name);
  if (im) {
    const t = new THREE.Texture(im); t.needsUpdate = true;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  }
  const p = P[name]; if (!p) throw new Error("no texture " + name);
  const c = document.createElement("canvas");
  c.width = p.size; c.height = name === "books" ? p.size / 4 : p.size;
  const g = c.getContext("2d")!; p.paint(g, c.width, c.height, rng(name.length * 7919 + name.charCodeAt(0)));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
