/**
 * Meshes for dorm decor (shared/decor.ts). Primitive geometry + small canvas textures painted here (original art: no
 * real people, logos or brands). Floor items: origin at the bottom centre, front facing +z. Wall items: origin at
 * the centre of the back face, flat on the local z = 0 plane, facing +z. Lit by the room's hemisphere/key lights
 * (dynamic: decor is not part of the vertex bake); bulbs and neon are unlit emissive colour.
 */
import * as THREE from "three";
import type { Decor } from "../../../shared/decor";

const mats = new Map<string, THREE.Material>();
const lam = (c: string, o: THREE.MeshLambertMaterialParameters = {}) => {
  const k = "l" + c + JSON.stringify(o); let m = mats.get(k);
  if (!m) { m = new THREE.MeshLambertMaterial({ color: c, ...o }); mats.set(k, m); }
  return m;
};
const glow = (c: string, opacity = 1) => {
  const k = "g" + c + opacity; let m = mats.get(k);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.6), transparent: opacity < 1, opacity, toneMapped: false }); mats.set(k, m); }
  return m;
};
const texs = new Map<string, THREE.Texture>();
function paint(key: string, w: number, h: number, fn: (g: CanvasRenderingContext2D, w: number, h: number) => void) {
  let t = texs.get(key); if (t) return t;
  const c = document.createElement("canvas"); c.width = w; c.height = h; fn(c.getContext("2d")!, w, h);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; texs.set(key, t); return t;
}
const texMat = (t: THREE.Texture, side: THREE.Side = THREE.FrontSide) => {
  const k = "t" + t.uuid + side; let m = mats.get(k); if (!m) { m = new THREE.MeshLambertMaterial({ map: t, side }); mats.set(k, m); } return m;
};

function rnd(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

// ───────────────────────── art (canvas) ─────────────────────────
const ART: Record<string, (g: CanvasRenderingContext2D, w: number, h: number) => void> = {
  gorge(g, w, h) {
    g.fillStyle = "#e9e2cf"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#9fc3c9"; g.fillRect(w * 0.08, h * 0.06, w * 0.84, h * 0.3);
    g.fillStyle = "#3f6b5a"; g.beginPath(); g.moveTo(w * 0.08, h * 0.25); g.lineTo(w * 0.38, h * 0.32); g.lineTo(w * 0.4, h * 0.94); g.lineTo(w * 0.08, h * 0.94); g.fill();
    g.beginPath(); g.moveTo(w * 0.92, h * 0.22); g.lineTo(w * 0.6, h * 0.3); g.lineTo(w * 0.58, h * 0.94); g.lineTo(w * 0.92, h * 0.94); g.fill();
    g.fillStyle = "#5b4a3a"; for (let i = 0; i < 6; i++) g.fillRect(w * 0.38, h * (0.36 + i * 0.1), w * 0.24, h * 0.02);
    g.fillStyle = "#f4f6f4"; g.fillRect(w * 0.42, h * 0.3, w * 0.16, h * 0.58);
    g.fillStyle = "#cfe3e6"; for (let i = 0; i < 5; i++) g.fillRect(w * (0.44 + i * 0.025), h * 0.3, w * 0.008, h * 0.58);
    g.fillStyle = "#6fa3b0"; g.fillRect(w * 0.2, h * 0.86, w * 0.6, h * 0.08);
  },
  lake(g, w, h) {
    const s = g.createLinearGradient(0, 0, 0, h * 0.6); s.addColorStop(0, "#f4b06a"); s.addColorStop(1, "#e0784a"); g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = "#f7d79a"; g.beginPath(); g.arc(w * 0.7, h * 0.42, h * 0.1, 0, 7); g.fill();
    g.fillStyle = "#8a4a6a"; g.beginPath(); g.moveTo(0, h * 0.5); g.quadraticCurveTo(w * 0.3, h * 0.36, w * 0.55, h * 0.52); g.lineTo(0, h * 0.6); g.fill();
    g.fillStyle = "#5b3354"; g.beginPath(); g.moveTo(w * 0.4, h * 0.56); g.quadraticCurveTo(w * 0.8, h * 0.38, w, h * 0.5); g.lineTo(w, h * 0.6); g.fill();
    g.fillStyle = "#3d5a78"; g.fillRect(0, h * 0.58, w, h * 0.42);
    g.fillStyle = "#f7c58a"; for (let i = 0; i < 7; i++) g.fillRect(w * (0.62 + Math.sin(i) * 0.04), h * (0.62 + i * 0.045), w * (0.16 - i * 0.015), h * 0.012);
  },
  tower(g, w, h) {
    g.fillStyle = "#1f2a44"; g.fillRect(0, 0, w, h);
    const r = rnd(7); g.fillStyle = "#f4f1ea"; for (let i = 0; i < 70; i++) g.fillRect(r() * w, r() * h * 0.7, 1.5, 1.5);
    g.fillStyle = "#f2e2a8"; g.beginPath(); g.arc(w * 0.25, h * 0.18, h * 0.06, 0, 7); g.fill();
    g.fillStyle = "#0f1424"; g.fillRect(w * 0.42, h * 0.3, w * 0.16, h * 0.62); g.beginPath(); g.moveTo(w * 0.4, h * 0.3); g.lineTo(w * 0.5, h * 0.16); g.lineTo(w * 0.6, h * 0.3); g.fill();
    g.fillStyle = "#e8c35a"; g.beginPath(); g.arc(w * 0.5, h * 0.38, w * 0.05, 0, 7); g.fill();
    g.fillStyle = "#0f1424"; g.fillRect(0, h * 0.86, w, h * 0.14); for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(w * (i / 7), h * 0.87, w * 0.09, Math.PI, 0); g.fill(); }
    g.fillStyle = "#e8c35a"; g.font = `${Math.round(h * 0.05)}px Georgia`; g.textAlign = "center"; g.fillText("ON THE HILL", w / 2, h * 0.96);
  },
  topo(g, w, h) {
    g.fillStyle = "#efe6d2"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#8a6a45"; g.lineWidth = 1.4;
    for (let k = 0; k < 14; k++) { g.beginPath(); for (let x = 0; x <= w; x += 6) { const y = h * (0.05 + k * 0.07) + Math.sin(x * 0.02 + k) * 10 + Math.sin(x * 0.05 + k * 2) * 4; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
    g.fillStyle = "#5b8fb9"; for (const [x, a] of [[0.25, 0.1], [0.42, -0.08], [0.6, 0.12], [0.76, -0.05]]) { g.save(); g.translate(w * x, h * 0.5); g.rotate(a); g.beginPath(); g.ellipse(0, 0, w * 0.018, h * 0.36, 0, 0, 7); g.fill(); g.restore(); }
    g.fillStyle = "#2b2c27"; g.font = `${Math.round(h * 0.06)}px Georgia`; g.fillText("Finger Lakes", w * 0.05, h * 0.95);
  },
  gig(g, w, h) {
    g.fillStyle = "#c9a23a"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#2b2c27"; for (let i = 0; i < 9; i++) { g.beginPath(); g.arc(w / 2, h * 0.42, h * (0.36 - i * 0.04), 0, 7); g.fillStyle = i % 2 ? "#c9a23a" : "#2b2c27"; g.fill(); }
    g.fillStyle = "#b31b1b"; g.beginPath(); g.arc(w / 2, h * 0.42, h * 0.05, 0, 7); g.fill();
    g.fillStyle = "#2b2c27"; g.textAlign = "center"; g.font = `bold ${Math.round(h * 0.07)}px Helvetica, Arial`; g.fillText("THE PRELIM", w / 2, h * 0.86); g.fillText("PANIC", w / 2, h * 0.94);
  },
  space(g, w, h) {
    g.fillStyle = "#2f4a5e"; g.fillRect(0, 0, w, h);
    const r = rnd(3); g.fillStyle = "#f4f1ea"; for (let i = 0; i < 50; i++) g.fillRect(r() * w, r() * h, 1.5, 1.5);
    g.fillStyle = "#e0784a"; g.beginPath(); g.arc(w * 0.72, h * 0.22, w * 0.14, 0, 7); g.fill();
    g.strokeStyle = "#f2e2a8"; g.lineWidth = 3; g.beginPath(); g.ellipse(w * 0.72, h * 0.22, w * 0.24, w * 0.05, -0.3, 0, 7); g.stroke();
    g.save(); g.translate(w * 0.4, h * 0.6); g.rotate(-0.5);
    g.fillStyle = "#e9e4d8"; g.beginPath(); g.ellipse(0, 0, w * 0.09, h * 0.22, 0, 0, 7); g.fill();
    g.fillStyle = "#b31b1b"; g.beginPath(); g.moveTo(-w * 0.09, h * 0.1); g.lineTo(-w * 0.18, h * 0.24); g.lineTo(-w * 0.05, h * 0.18); g.fill(); g.beginPath(); g.moveTo(w * 0.09, h * 0.1); g.lineTo(w * 0.18, h * 0.24); g.lineTo(w * 0.05, h * 0.18); g.fill();
    g.fillStyle = "#5b8fb9"; g.beginPath(); g.arc(0, -h * 0.05, w * 0.035, 0, 7); g.fill();
    g.fillStyle = "#f4b06a"; g.beginPath(); g.moveTo(-w * 0.04, h * 0.21); g.lineTo(0, h * 0.34); g.lineTo(w * 0.04, h * 0.21); g.fill(); g.restore();
  },
  sunset(g, w, h) {
    const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, "#4b2b4f"); s.addColorStop(0.5, "#b84a5a"); s.addColorStop(1, "#f4b06a"); g.fillStyle = s; g.fillRect(0, 0, w, h);
    g.fillStyle = "#f7d79a"; g.beginPath(); g.arc(w / 2, h * 0.62, h * 0.2, Math.PI, 0); g.fill();
    for (let i = 0; i < 6; i++) { g.fillStyle = i % 2 ? "#f7d79a" : "#e0784a"; g.fillRect(0, h * (0.66 + i * 0.05), w, h * 0.025); }
    g.strokeStyle = "rgba(255,255,255,.25)"; g.lineWidth = 2; for (let i = 0; i < 14; i++) { g.beginPath(); g.moveTo(w * 0.04 + i * w * 0.07, 0); g.lineTo(w * 0.04 + i * w * 0.07, h * 0.04); g.stroke(); }
  },
  geo(g, w, h) {
    g.fillStyle = "#e9dfc8"; g.fillRect(0, 0, w, h);
    const n = 6, cw = w / n, ch = h / 5;
    for (let j = 0; j < 5; j++) for (let i = 0; i < n; i++) {
      g.fillStyle = (i + j) % 3 === 0 ? "#2f5d3a" : (i + j) % 3 === 1 ? "#c9a23a" : "#8a3b34";
      g.beginPath(); if ((i + j) % 2) { g.moveTo(i * cw, j * ch + ch); g.lineTo(i * cw + cw / 2, j * ch); g.lineTo(i * cw + cw, j * ch + ch); } else { g.moveTo(i * cw, j * ch); g.lineTo(i * cw + cw / 2, j * ch + ch); g.lineTo(i * cw + cw, j * ch); } g.fill();
    }
  },
};

function canvasPlane(key: string, w: number, h: number, px = 256) {
  const t = paint(key, Math.round(px * Math.min(2, w / h)), Math.round(px * Math.min(2, h / w)), ART[key] ?? ART.geo);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), texMat(t)); return m;
}

// ───────────────────────── models ─────────────────────────
type Build = (d: Decor, G: THREE.Group, seed: number) => void;
const box = (G: THREE.Object3D, m: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); o.position.set(x, y, z); G.add(o); return o; };
const cyl = (G: THREE.Object3D, m: THREE.Material, r0: number, r1: number, h: number, x = 0, y = 0, z = 0, seg = 16) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, h, seg), m); o.position.set(x, y + h / 2, z); G.add(o); return o; };
const ball = (G: THREE.Object3D, m: THREE.Material, r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, seg = 12) => { const o = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1)), m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); G.add(o); return o; };

function rugTex(d: Decor) {
  return paint("rug:" + d.id, 256, 256, (g, w, h) => {
    const a = d.color, b = d.color2 ?? "#ffffff";
    g.fillStyle = a; g.fillRect(0, 0, w, h);
    if (d.model === "rug_round") for (let i = 0; i < 5; i++) { g.strokeStyle = i % 2 ? a : b; g.lineWidth = 7; g.beginPath(); g.arc(w / 2, h / 2, w * (0.46 - i * 0.08), 0, 7); g.stroke(); }
    else if (d.model === "rug_stripe") { g.fillStyle = b; for (let i = 0; i < 6; i++) g.fillRect(0, h * (0.06 + i * 0.16), w, h * 0.05); g.fillRect(w * 0.06, 0, w * 0.04, h); g.fillRect(w * 0.9, 0, w * 0.04, h); }
    else if (d.model === "rug_checker") { g.fillStyle = b; for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) if ((i + j) % 2) g.fillRect((i * w) / 6, (j * h) / 6, w / 6, h / 6); }
    else { const r = rnd(11); for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,255,255,.08)" : "rgba(0,0,0,.12)"; g.fillRect(r() * w, r() * h, 2, 5); } }
  });
}

const MODELS: Record<string, Build> = {
  rug_round(d, G) { const m = new THREE.Mesh(new THREE.CircleGeometry(d.w / 2, 40), texMat(rugTex(d))); m.rotation.x = -Math.PI / 2; m.position.y = d.h; G.add(m); },
  rug_stripe(d, G) { MODELS.rug_rect(d, G, 0); },
  rug_checker(d, G) { MODELS.rug_rect(d, G, 0); },
  rug_shag(d, G) { MODELS.rug_rect(d, G, 0); },
  rug_rect(d, G) { box(G, lam(d.color), d.w, d.h * 0.6, d.d, 0, d.h * 0.3, 0); const m = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.d), texMat(rugTex(d))); m.rotation.x = -Math.PI / 2; m.position.y = d.h; G.add(m); },
  poster(d, G) {
    const key = d.model.split(":")[1] ?? "geo";
    box(G, lam("#f4f1ea"), d.w + 0.04, d.h + 0.04, 0.012, 0, 0, 0.006);
    const p = canvasPlane(key, d.w, d.h); p.position.z = 0.0125; G.add(p);
  },
  tapestry(d, G) {
    const key = d.model.split(":")[1] ?? "geo";
    const p = canvasPlane(key, d.w, d.h, 320); p.position.z = 0.012; G.add(p);
    cyl(G, lam("#6f4d31"), 0.012, 0.012, d.w + 0.1, 0, 0, 0, 8).rotation.z = Math.PI / 2; G.children[G.children.length - 1].position.set(0, d.h / 2 + 0.01, 0.02);
  },
  scarf(d, G) {
    const t = paint("scarf:" + d.id, 256, 64, (g, w, h) => { const n = 12; for (let i = 0; i < n; i++) { g.fillStyle = i % 2 ? d.color2 ?? "#fff" : d.color; g.fillRect((i * w) / n, 0, w / n + 1, h); } g.fillStyle = "rgba(0,0,0,.08)"; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1); });
    const body = new THREE.Mesh(new THREE.PlaneGeometry(d.w - 0.16, d.h * 0.7), texMat(t)); body.position.set(0, d.h * 0.1, 0.02); G.add(body);
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) box(G, lam(s < 0 ? d.color : d.color2 ?? "#fff"), 0.012, d.h * 0.62, 0.006, s * (d.w / 2 - 0.08 + 0.012 * (i - 2.5) * 1.8) + s * 0.04, d.h * 0.1, 0.022);
    for (const s of [-1, 1]) box(G, lam("#8a8f86"), 0.02, 0.02, 0.03, s * (d.w / 2 - 0.1), d.h * 0.45 - 0.02, 0.012);
  },
  pennant(d, G) {
    const sh = new THREE.Shape(); sh.moveTo(-d.w / 2, d.h / 2); sh.lineTo(d.w / 2, 0); sh.lineTo(-d.w / 2, -d.h / 2); sh.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), lam(d.color)); m.position.z = 0.01; G.add(m);
    box(G, lam(d.color2 ?? "#fff"), 0.08, d.h, 0.012, -d.w / 2 + 0.04, 0, 0.012);
  },
  cork(d, G) {
    box(G, lam("#6f4d31"), d.w, d.h, 0.02, 0, 0, 0.01); box(G, lam(d.color), d.w - 0.05, d.h - 0.05, 0.022, 0, 0, 0.012);
    const r = rnd(5); for (let i = 0; i < 6; i++) { const n = box(G, lam(["#f2e27a", "#9fd1c9", "#f4b0b0", "#ffffff"][i % 4]), 0.1, 0.1, 0.003, (r() - 0.5) * (d.w - 0.2), (r() - 0.5) * (d.h - 0.2), 0.025); n.rotation.z = (r() - 0.5) * 0.4; }
  },
  clock(d, G) {
    const f = cyl(G, lam(d.color), d.w / 2, d.w / 2, 0.04, 0, 0, 0, 28); f.rotation.x = Math.PI / 2; f.position.set(0, 0, 0.02);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(d.w / 2, 0.012, 6, 28), lam(d.color2 ?? "#222")); rim.position.z = 0.04; G.add(rim);
    const hrs = box(G, lam(d.color2 ?? "#222"), 0.012, d.w * 0.26, 0.006, 0, d.w * 0.12, 0.045); hrs.rotation.z = -0.8; hrs.position.set(Math.sin(0.8) * d.w * 0.12, Math.cos(0.8) * d.w * 0.12, 0.045);
    box(G, lam(d.color2 ?? "#222"), 0.008, d.w * 0.38, 0.006, 0, d.w * 0.17, 0.048);
  },
  lights(d, G) {
    const warm = d.model.endsWith("warm"), cols = warm ? ["#ffd38a"] : ["#ff6a5a", "#ffd34a", "#6adf7a", "#6ab4ff"];
    const pts: THREE.Vector3[] = []; const n = 30, sag = d.h * 0.8;
    for (let i = 0; i <= n; i++) { const u = i / n, x = (u - 0.5) * d.w, ph = (u * 2) % 1; pts.push(new THREE.Vector3(x, d.h / 2 - Math.sin(ph * Math.PI) * sag, 0.03)); }
    const wire = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.004, 4), lam("#2b2c27")); G.add(wire);
    for (let i = 1; i < n; i++) ball(G, glow(cols[i % cols.length]), 0.018, pts[i].x, pts[i].y - 0.018, 0.035, 1, 1.3, 1, 8);
  },
  neon_goose(d, G) {
    box(G, lam("#cfe3e6", { transparent: true, opacity: 0.25 }), d.w, d.h, 0.01, 0, 0, 0.005);
    const P = [[-0.32, -0.18], [0.0, -0.22], [0.22, -0.12], [0.26, 0.0], [0.12, 0.02], [0.06, 0.16], [0.08, 0.22], [0.16, 0.24], [0.2, 0.2], [0.1, 0.2]];
    const pts = P.map(([x, y]) => new THREE.Vector3(x * d.w * 1.2, y * d.h * 1.6, 0.03));
    G.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.008, 6), glow(d.color)));
    const back = [[-0.32, -0.18], [-0.2, -0.02], [0.0, 0.02], [0.12, 0.02]].map(([x, y]) => new THREE.Vector3(x * d.w * 1.2, y * d.h * 1.6, 0.03));
    G.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(back), 40, 0.008, 6), glow(d.color)));
    G.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.2 * d.w * 1.2, 0.22 * d.h * 1.6, 0.03), new THREE.Vector3(0.3 * d.w * 1.2, 0.2 * d.h * 1.6, 0.03)]), 4, 0.008, 6), glow("#ffb04a")));
  },
  lamp_desk(d, G) {
    cyl(G, lam("#b8924e"), 0.08, 0.08, 0.02); const arm = cyl(G, lam("#b8924e"), 0.01, 0.01, 0.34, 0, 0.02, 0, 6); arm.rotation.z = 0.25; arm.position.x = -0.04;
    const sh = cyl(G, lam(d.color, { side: THREE.DoubleSide }), 0.1, 0.05, 0.1, 0.03, 0.32, 0, 16); sh.rotation.z = -0.3;
    ball(G, glow("#ffe2a8"), 0.03, 0.05, 0.33, 0);
  },
  lamp_floor(d, G) {
    cyl(G, lam("#2b2c27"), 0.15, 0.15, 0.03, -0.18);
    const pts = [new THREE.Vector3(-0.18, 0.03, 0), new THREE.Vector3(-0.18, 1.2, 0), new THREE.Vector3(-0.05, 1.64, 0), new THREE.Vector3(0.17, 1.62, 0)];
    G.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.012, 6), lam(d.color)));
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), lam(d.color, { side: THREE.DoubleSide })); sh.position.set(0.18, 1.56, 0); G.add(sh);
    ball(G, glow("#ffe2a8"), 0.045, 0.18, 1.53, 0);
  },
  lava(d, G) {
    cyl(G, lam("#9a9da0"), 0.08, 0.05, 0.12); cyl(G, glow(d.color2 ?? "#3d2b6f", 0.85), 0.05, 0.035, 0.24, 0, 0.12, 0, 14); cyl(G, lam("#9a9da0"), 0.035, 0.02, 0.06, 0, 0.36, 0, 12);
    ball(G, glow(d.color), 0.025, 0, 0.18, 0, 1, 1.4, 1); ball(G, glow(d.color), 0.018, 0.01, 0.29, 0, 1, 1.2, 1);
  },
  plant(d, G, seed) {
    const kind = d.model.split(":")[1], r = rnd(seed * 31 + 7);
    if (kind === "succulent") {
      for (const x of [-0.11, 0, 0.11]) { cyl(G, lam("#c96f4a"), 0.045, 0.05, 0.07, x); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const c = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.06, 5), lam(d.color)); c.position.set(x + Math.cos(a) * 0.018, 0.1, Math.sin(a) * 0.018); c.rotation.set(Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6); G.add(c); } }
      return;
    }
    const potH = kind === "monstera" || kind === "cactus" ? 0.3 : 0.14, potR = Math.min(d.w, d.d) * (kind === "pothos" ? 0.4 : 0.36);
    cyl(G, lam(kind === "cactus" ? "#d9d6cf" : "#c96f4a"), potR * 0.8, potR, potH); cyl(G, lam("#3b2c20"), potR * 0.95, potR * 0.95, 0.01, 0, potH - 0.01);
    if (kind === "cactus") { const body = cyl(G, lam(d.color), 0.08, 0.09, d.h - potH - 0.05, 0, potH, 0, 10); void body; ball(G, lam(d.color), 0.085, 0, d.h - 0.06, 0, 1, 0.7, 1, 10); for (const s of [-1, 1]) { const arm = cyl(G, lam(d.color), 0.04, 0.045, 0.22, s * 0.12, potH + 0.3 + (s > 0 ? 0.15 : 0), 0, 8); void arm; box(G, lam(d.color), 0.08, 0.06, 0.06, s * 0.08, potH + 0.32 + (s > 0 ? 0.15 : 0), 0); } return; }
    const n = kind === "monstera" ? 7 : 9;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, h = potH + (d.h - potH) * (kind === "monstera" ? 0.45 + r() * 0.5 : 0.3 + r() * 0.6), out = (kind === "monstera" ? 0.13 : 0.08) * (0.4 + r());
      if (kind === "monstera") { const st = cyl(G, lam("#4a6a3a"), 0.008, 0.008, h - potH, Math.cos(a) * out * 0.5, potH, Math.sin(a) * out * 0.5, 5); st.rotation.set(Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3); }
      const lf = ball(G, lam(i % 2 ? d.color : "#3f7d3a"), kind === "monstera" ? 0.14 : 0.06, Math.cos(a) * out, h, Math.sin(a) * out, 1, 0.18, 0.8, 10);
      lf.rotation.set((r() - 0.5) * 0.8, a, (r() - 0.5) * 0.6);
    }
    if (kind === "pothos") for (let i = 0; i < 4; i++) ball(G, lam(d.color), 0.04, (i - 1.5) * 0.06, potH - 0.06 - i * 0.05, potR + 0.01, 1, 0.3, 1, 8);
  },
  beanbag(d, G) { ball(G, lam(d.color), d.w / 2, 0, d.h * 0.48, 0, 1, (d.h / d.w) * 1.05, 1, 20); ball(G, lam(d.color), d.w * 0.3, 0, d.h * 0.78, -d.d * 0.18, 1, 0.55, 0.8, 14); },
  papasan(d, G) {
    cyl(G, lam("#8a6a45"), 0.3, 0.22, 0.3, 0, 0, 0, 14);
    const bowl = new THREE.Mesh(new THREE.SphereGeometry(d.w / 2, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2.6), lam(d.color, { side: THREE.DoubleSide })); bowl.position.y = d.h; bowl.rotation.x = 0.35; G.add(bowl);
    const cu = ball(G, lam(d.color2 ?? "#eee"), d.w * 0.44, 0, d.h - 0.14, 0.03, 1, 0.22, 1, 18); cu.rotation.x = 0.35;
  },
  fridge(d, G) {
    box(G, lam(d.color), d.w, d.h, d.d, 0, d.h / 2, 0); box(G, lam("#c9c9c4"), d.w - 0.02, 0.006, 0.006, 0, d.h * 0.72, d.d / 2 + 0.002);
    box(G, lam("#8f9499"), 0.02, 0.22, 0.03, d.w / 2 - 0.06, d.h * 0.55, d.d / 2 + 0.015); box(G, lam("#2b2c27"), d.w, 0.04, d.d - 0.04, 0, 0.02, 0);
  },
  bookshelf(d, G, seed) {
    const wood = lam(d.color), r = rnd(seed + 3), n = 4, sh = (d.h - 0.06) / n;
    box(G, wood, 0.03, d.h, d.d, -d.w / 2 + 0.015, d.h / 2, 0); box(G, wood, 0.03, d.h, d.d, d.w / 2 - 0.015, d.h / 2, 0); box(G, wood, d.w, 0.02, d.d, 0, d.h - 0.01, 0); box(G, lam("#6f5a44"), d.w, d.h, 0.01, 0, d.h / 2, -d.d / 2 + 0.005);
    for (let j = 0; j < n; j++) {
      const y = 0.03 + j * sh; box(G, wood, d.w - 0.06, 0.02, d.d, 0, y, 0);
      let x = -d.w / 2 + 0.04; while (x < d.w / 2 - 0.08) { const bw = 0.025 + r() * 0.03, bh = sh * (0.6 + r() * 0.3); box(G, lam(["#8a3b34", "#2f4a5e", "#3d5a4c", "#c9a23a", "#e9e4d8", "#4a3d5e"][(r() * 6) | 0]), bw, bh, d.d * 0.8, x + bw / 2, y + 0.01 + bh / 2, 0.01); x += bw + 0.004; if (r() < 0.06) x += 0.08; }
    }
  },
  mirror(d, G) {
    const g = new THREE.Group(); g.rotation.x = -0.08; g.position.z = 0.06; G.add(g);
    box(g, lam(d.color), d.w, d.h, 0.04, 0, d.h / 2, 0); box(g, glow("#9fb0b8"), d.w - 0.08, d.h - 0.08, 0.005, 0, d.h / 2, 0.022);
    box(G, lam(d.color), d.w, 0.03, 0.2, 0, 0.015, 0.02);
  },
  record(d, G) {
    box(G, lam(d.color), d.w, d.h * 0.6, d.d, 0, d.h * 0.3, 0); box(G, lam("#2b2c27"), d.w - 0.02, 0.006, d.d - 0.02, 0, d.h * 0.6 + 0.003, 0);
    cyl(G, lam("#141414"), 0.15, 0.15, 0.01, -0.05, d.h * 0.6, 0, 28); cyl(G, lam("#c9a23a"), 0.04, 0.04, 0.012, -0.05, d.h * 0.6, 0, 14);
    const arm = box(G, lam("#c9c9c4"), 0.01, 0.01, 0.2, 0.15, d.h * 0.6 + 0.03, 0.0); arm.rotation.y = 0.4;
  },
  goose(d, G) {
    const body = lam(d.color), black = lam("#1b1b1f"), white = lam("#f3efe7");
    ball(G, body, 0.13, 0, 0.13, 0.02, 1, 0.8, 1.35, 16); ball(G, lam("#6e6252"), 0.1, 0, 0.16, -0.08, 1.05, 0.6, 1.1, 12);
    const neck = cyl(G, black, 0.035, 0.03, 0.2, 0, 0.18, 0.12, 10); neck.rotation.x = 0.25;
    ball(G, black, 0.05, 0, 0.38, 0.17, 1, 0.9, 1.25, 12); ball(G, white, 0.03, 0, 0.36, 0.175, 1.4, 0.6, 1.1, 10);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 8), black); beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.38, 0.24); G.add(beak);
    for (const s of [-1, 1]) ball(G, white, 0.008, s * 0.03, 0.395, 0.205, 1, 1, 1, 6);
  },
  kettle(d, G) {
    cyl(G, lam("#2b2c27"), 0.09, 0.09, 0.02); cyl(G, lam(d.color), 0.075, 0.065, 0.18, 0, 0.02, 0, 16); cyl(G, lam("#2b2c27"), 0.03, 0.03, 0.02, 0, 0.2, 0, 10);
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12, Math.PI), lam("#2b2c27")); h.rotation.z = -Math.PI / 2; h.position.set(-0.08, 0.12, 0); G.add(h);
    const sp = cyl(G, lam(d.color), 0.015, 0.01, 0.06, 0.08, 0.13, 0, 8); sp.rotation.z = -0.9;
  },
};

/** Build the mesh group for a decor item (origin + facing as described above). */
export function decorMesh(d: Decor, seed = 1): THREE.Group {
  const G = new THREE.Group();
  const key = d.model.split(":")[0];
  (MODELS[key] ?? MODELS.fridge)(d, G, seed);
  G.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.name = "decor:" + d.id; });
  G.userData.decor = d.id;
  return G;
}
/** Free per-instance geometry (materials and textures are shared and cached). */
export function disposeDecor(G: THREE.Object3D) { G.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); G.removeFromParent(); }
/** Swap every material for a translucent ghost material (placement preview). */
export function ghostify(G: THREE.Object3D, m: THREE.Material) { G.traverse((o) => { const q = o as THREE.Mesh; if (q.isMesh) { q.material = m; q.name = "ghost"; q.renderOrder = 5; } }); }
