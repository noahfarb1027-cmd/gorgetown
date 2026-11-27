import * as THREE from "three";

export type FacadeKind = "stone" | "brick" | "glass" | "limestone" | "concrete";

// Hand-curated facade picks for recognizable buildings (by facil_name substring).
// Everything else gets a deterministic pick weighted toward brick.
const RULES: [RegExp, FacadeKind][] = [
  [/mcgraw tower|uris lib|willard straight|sage chapel|anabel taylor|balch|risley|war memorial|lyon|mcfaddin|boldt|baker|founders|north baker|south baker|myron taylor|sage hall|cornell store/i, "stone"],
  [/goldwin smith|morrill|white hall|mcgraw hall|lincoln|sibley|tjaden|stimson|rand|franklin|olin library|uris hall|olive tjaden|kroch|carpenter|statler|barnes/i, "limestone"],
  [/duffield|gates|physical sciences|weill|milstein|upson|klarman|herbert f|computing|biotech|vet research|human ecology|east hill/i, "glass"],
  [/barton|teagle|lynah|schoellkopf|bartels|helen newman|appel|robert purcell|ganedago|toni morrison|mews|court|kay|bauer|parking|garage|substation|plant|chiller/i, "concrete"],
];

export function pickFacade(name?: string | null, code?: string | null, height = 10): FacadeKind {
  const n = name ?? "";
  for (const [re, k] of RULES) if (re.test(n)) return k;
  let h = 0;
  for (const c of n + (code ?? "")) h = (h * 31 + c.charCodeAt(0)) | 0;
  const r = Math.abs(h) % 10;
  if (height > 30) return r < 5 ? "glass" : "concrete";
  return r < 6 ? "brick" : r < 8 ? "concrete" : "stone";
}

type Painter = (g: CanvasRenderingContext2D, w: number, h: number) => void;

function canvasTex(paint: Painter, w = 256, h = 256, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  paint(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function noise(g: CanvasRenderingContext2D, w: number, h: number, a: number) {
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * a;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

/** One texture tile = 4 m wide × 3.6 m tall (one bay, one floor). */
function facade(base: string, mortar: string | null, windowColor: string, opts: { winW: number; winH: number; arch?: boolean; courses?: number }): Painter {
  return (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    if (mortar && opts.courses) {
      g.strokeStyle = mortar; g.lineWidth = 1;
      const ch = h / opts.courses;
      for (let r = 0; r < opts.courses; r++) {
        g.beginPath(); g.moveTo(0, r * ch); g.lineTo(w, r * ch); g.stroke();
        const off = r % 2 ? w / 8 : 0;
        for (let x = off; x < w; x += w / 4) { g.beginPath(); g.moveTo(x, r * ch); g.lineTo(x, (r + 1) * ch); g.stroke(); }
      }
    }
    noise(g, w, h, 18);
    const ww = w * opts.winW, wh = h * opts.winH, x = (w - ww) / 2, y = h * 0.22;
    g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x - 3, y - 3, ww + 6, wh + 8);
    g.fillStyle = windowColor;
    if (opts.arch) {
      g.beginPath(); g.moveTo(x, y + wh); g.lineTo(x, y + ww / 2);
      g.arc(x + ww / 2, y + ww / 2, ww / 2, Math.PI, 0); g.lineTo(x + ww, y + wh); g.closePath(); g.fill();
    } else g.fillRect(x, y, ww, wh);
    g.strokeStyle = "rgba(255,255,255,0.18)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(x + ww / 2, y); g.lineTo(x + ww / 2, y + wh); g.moveTo(x, y + wh / 2); g.lineTo(x + ww, y + wh / 2); g.stroke();
  };
}

/** Emissive map: lit windows at night (random per bay via a 4×4-bay tile). */
function windowGlow(opts: { winW: number; winH: number }): Painter {
  return (g, w, h) => {
    g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
    const bw = w / 4, bh = h / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      if (Math.random() < 0.45) continue;
      const ww = bw * opts.winW, wh = bh * opts.winH;
      g.fillStyle = Math.random() < 0.7 ? "#ffd59a" : "#cfe3ff";
      g.fillRect(i * bw + (bw - ww) / 2, j * bh + bh * 0.22, ww, wh);
    }
  };
}

export interface FacadeMats extends Record<FacadeKind, THREE.MeshStandardMaterial> {
  roof: THREE.MeshStandardMaterial;
  bridge: THREE.MeshStandardMaterial;
}

let cached: FacadeMats | null = null;

export function facadeMaterials(): FacadeMats {
  if (cached) return cached;
  const mk = (kind: FacadeKind, base: string, mortar: string | null, win: string, o: { winW: number; winH: number; arch?: boolean; courses?: number }, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
    const map = canvasTex(facade(base, mortar, win, o));
    const glow = canvasTex(windowGlow(o), 256, 256);
    glow.repeat.set(0.25, 0.25);
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.85, emissiveMap: glow, emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0, ...extra });
    m.name = kind;
    return m;
  };
  cached = {
    stone: mk("stone", "#7d776c", "#5e594f", "#2a3140", { winW: 0.34, winH: 0.55, arch: true, courses: 7 }),
    limestone: mk("limestone", "#b9ad94", "#9b9079", "#2b3340", { winW: 0.4, winH: 0.55, courses: 5 }),
    brick: mk("brick", "#8e4a36", "#a88b7a", "#27303c", { winW: 0.38, winH: 0.5, courses: 18 }),
    concrete: mk("concrete", "#a6a39c", null, "#2d3846", { winW: 0.6, winH: 0.42 }),
    glass: mk("glass", "#5d7489", null, "#86a6bf", { winW: 0.92, winH: 0.78 }, { roughness: 0.25, metalness: 0.5 }),
    roof: new THREE.MeshStandardMaterial({ color: "#55575b", roughness: 0.9 }),
    bridge: new THREE.MeshStandardMaterial({ color: "#8a8478", roughness: 0.8 }),
  };
  return cached;
}

/** 0 (day) → 1 (night): lights windows up. */
export function setNightFactor(f: number) {
  const m = facadeMaterials();
  for (const k of ["stone", "limestone", "brick", "concrete", "glass"] as FacadeKind[]) m[k].emissiveIntensity = f * 1.1;
}
