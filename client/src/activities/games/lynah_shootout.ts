/** LYNAH RINK SHOOTOUT — ten shootout attempts against a goalie who gets sharper with every goal (fac 2613).
 *  Skate in automatically; aim with the mouse / a drag; hold SHOOT and release in the green, or DEKE to make him bite.
 *  The outcome of each shot is resolved at release by ./lynah_shootout/model (seeded by ctx.rand) and then animated. */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Activity, ActivityContext, ActivityRun } from "../types";
import { qa } from "../fx";
import { Avatar } from "../../avatar";
import { Batch, canvasTex, softTex as softTexture, Particles, h, css, SERIF, SANS, INK, RED, clamp, lerp, damp, chromeRect } from "./stir_fry/kit";
import { difficulty, planGoalie, poseAt, judge, gauss, powerSigma, puckSpeed, SWEET0, SWEET1, POST_X, BAR_Y, type Plan, type Pose, type Outcome } from "./lynah_shootout/model";

const SHOTS = 10, IX = 13, ZEND = -3.4, ZFAR = 57.6, CR = 6, EH = 5.5, RISE = 8.5, WX = 24, WZ0 = -11.4, WZ1 = 65.6;
const START_Z = 21, POKE_Z = 2.4, DEKE0 = 5.2, DEKE1 = 10.5;

// ───────────────────────── arena ─────────────────────────
/** Perimeter of the ice (rounded rectangle), counter-clockwise, as [x, z]. */
function rinkPath(inset = 0, seg = 8): [number, number][] {
  const x0 = -IX + inset, x1 = IX - inset, z0 = ZEND + inset, z1 = ZFAR - inset, r = CR - inset, pts: [number, number][] = [];
  const arc = (cx: number, cz: number, a0: number) => { for (let i = 0; i <= seg; i++) { const a = a0 + (i / seg) * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } };
  arc(x1 - r, z1 - r, 0); arc(x0 + r, z1 - r, Math.PI / 2); arc(x0 + r, z0 + r, Math.PI); arc(x1 - r, z0 + r, Math.PI * 1.5);
  return pts;
}

function iceTexture(): THREE.CanvasTexture {
  const Z1 = 32.1, W = 1024, k = W / (2 * IX), Hh = Math.round((Z1 - ZEND) * k);
  return canvasTex(W, Hh, (g) => {
    const X = (x: number) => (x + IX) * k, Z = (z: number) => (z - ZEND) * k;
    g.fillStyle = "#f3f7f9"; g.fillRect(0, 0, W, Hh);
    // skate scratches
    let s = 11; const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    g.lineWidth = 1; for (let i = 0; i < 520; i++) { g.strokeStyle = `rgba(150,170,185,${0.05 + R() * 0.08})`; const x = R() * W, y = R() * Hh, a = R() * Math.PI, l = 20 + R() * 120; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 10, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    const red = "#c2332d", blue = "#2c56a8";
    const line = (z: number, w: number, c: string) => { g.fillStyle = c; g.fillRect(0, Z(z) - (w * k) / 2, W, w * k); };
    const circ = (x: number, z: number, r: number, c: string, w = 0.05) => { g.strokeStyle = c; g.lineWidth = w * k; g.beginPath(); g.arc(X(x), Z(z), r * k, 0, Math.PI * 2); g.stroke(); };
    const dot = (x: number, z: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.arc(X(x), Z(z), r * k, 0, Math.PI * 2); g.fill(); };
    // crease (half circle in front of the goal)
    g.fillStyle = "rgba(120,175,225,0.75)"; g.beginPath(); g.moveTo(X(-1.83), Z(0)); g.arc(X(0), Z(0), 1.83 * k, Math.PI, 0, true); g.closePath(); g.fill();
    g.strokeStyle = red; g.lineWidth = 0.05 * k; g.beginPath(); g.arc(X(0), Z(0), 1.83 * k, 0, Math.PI); g.stroke();
    line(0, 0.06, red);
    for (const x of [-6.7, 6.7]) { circ(x, 6, 4.5, red); dot(x, 6, 0.3, red); g.fillStyle = red; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { g.fillRect(X(x + sx * 0.45) - 1.5, Z(6 + sz * 0.3), 3, sz * 1.2 * k); g.fillRect(X(x + sx * 0.45), Z(6 + sz * 0.3) - 1.5, sx * 1.0 * k, 3); } for (const sz of [-1, 1]) for (const sx of [-1, 1]) g.fillRect(X(x + sx * 4.5) + (sx > 0 ? 0 : -0.6 * k), Z(6 + sz * 0.9) - 1.5, 0.6 * k, 3); }
    line(19.5, 0.3, blue);
    for (const x of [-6.7, 6.7]) dot(x, 21.0, 0.3, red);
    line(27.1, 0.3, red); g.fillStyle = "#f3f7f9"; for (let x = -IX; x < IX; x += 0.9) g.fillRect(X(x), Z(27.1) - 1, 0.3 * k, 2);
    circ(0, 27.1, 4.5, blue); dot(0, 27.1, 0.15, blue);
    // fade to plain ice at the far edge of the texture
    const gr = g.createLinearGradient(0, Hh - 30, 0, Hh); gr.addColorStop(0, "rgba(243,247,249,0)"); gr.addColorStop(1, "rgba(243,247,249,1)"); g.fillStyle = gr; g.fillRect(0, Hh - 30, W, 30);
  });
}

function netTexture(): THREE.CanvasTexture {
  const t = canvasTex(128, 128, (g) => { g.clearRect(0, 0, 128, 128); g.strokeStyle = "rgba(245,245,242,0.95)"; g.lineWidth = 3; for (let i = 0; i <= 128; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 128); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(128, i); g.stroke(); } });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

function scoreboardTex() {
  const c = document.createElement("canvas"); c.width = 512; c.height = 256; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const draw = (goals: number, shot: number) => {
    const g = c.getContext("2d")!; g.fillStyle = "#131517"; g.fillRect(0, 0, 512, 256);
    g.fillStyle = "#9c2f2a"; g.fillRect(0, 0, 512, 46); g.fillStyle = "#fff"; g.font = "700 30px sans-serif"; g.textAlign = "center"; g.fillText("LYNAH RINK", 256, 34);
    g.font = "700 22px sans-serif"; g.fillStyle = "#e9e4d8"; g.fillText("GOALS", 140, 92); g.fillText("SHOT", 372, 92);
    g.font = "700 104px monospace"; g.fillStyle = "#ffb43a"; g.fillText(String(goals), 140, 200); g.fillText(`${Math.min(shot, SHOTS)}`, 372, 200);
    g.font = "700 22px sans-serif"; g.fillStyle = "#e9e4d8"; g.fillText(`OF ${SHOTS}`, 372, 236); g.fillText("SHOOTOUT", 140, 236);
    t.needsUpdate = true;
  };
  draw(0, 1); return { tex: t, draw };
}

/** Animated crowd: one draw call of chunky fan "cards" on the side stands, bouncing harder when the building gets loud. */
function crowd(rand: () => number, low: boolean) {
  const CW = 64, CH = 96, NV = 8;
  const atlas = canvasTex(CW * NV, CH * 2, (g) => {
    const shirts = ["#b31b1b", "#c62828", "#f4f1ea", "#b31b1b", "#1d1f21", "#8d8f93", "#a51f1f", "#f4f1ea"], skins = ["#f1c9a5", "#e0ac69", "#c68642", "#8d5524", "#f5d6c0", "#a86b3c", "#e8b88a", "#6b4226"];
    for (let row = 0; row < 2; row++) for (let i = 0; i < NV; i++) {
      const ox = i * CW, oy = row === 1 ? 0 : CH, up = row === 1, sh = shirts[i], sk = skins[(i * 3) % 8];
      const rr = (x: number, y: number, w: number, hh: number, r: number, c: string) => { g.fillStyle = c; g.beginPath(); g.roundRect(ox + x, oy + y, w, hh, r); g.fill(); };
      if (up) { rr(6, 18, 13, 44, 6, sh); rr(45, 18, 13, 44, 6, sh); rr(6, 10, 13, 13, 6, sk); rr(45, 10, 13, 13, 6, sk); }
      rr(10, 56, 44, 40, 12, sh); // torso
      if (i === 3 || i === 6) { g.fillStyle = "#f4f1ea"; g.fillRect(ox + 10, oy + 70, 44, 5); }
      if (!up) { rr(4, 60, 12, 30, 6, sh); rr(48, 60, 12, 30, 6, sh); }
      rr(17, 26, 30, 30, 10, sk); // head
      g.fillStyle = "#1b1b1f"; g.beginPath(); g.arc(ox + 26, oy + 41, 2.4, 0, 7); g.arc(ox + 38, oy + 41, 2.4, 0, 7); g.fill();
      if (up) { g.beginPath(); g.ellipse(ox + 32, oy + 49, 4, 3, 0, 0, 7); g.fill(); }
      if (i % 3 === 0) { rr(16, 22, 32, 13, 7, i % 2 ? "#f4f1ea" : "#b31b1b"); } // beanie
      else if (i % 3 === 1) { g.fillStyle = ["#2a1c14", "#5a3a22", "#1b1b1f", "#c9a06a"][i % 4]; g.beginPath(); g.roundRect(ox + 17, oy + 24, 30, 9, 6); g.fill(); }
      if (i === 5 && up) { rr(14, 0, 36, 20, 2, "#f4f1ea"); g.fillStyle = "#b31b1b"; g.font = "700 11px sans-serif"; g.textAlign = "center"; g.fillText("GOAL!", ox + 32, oy + 14); }
    }
  });
  const offs: number[] = [], info: number[] = [], pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let n = 0;
  const step = low ? 0.95 : 0.66;
  for (const side of [-1, 1]) for (let row = 0; row < 8; row++) for (let z = 1.0 + rand() * 0.3; z < 44; z += step + rand() * 0.12) {
    if (rand() < 0.06) continue; // the odd empty seat
    const x = side * (IX + 1.6 + row * 0.85 + 0.5), y = 1.1 + row * 0.42 - 0.08, w = 0.62, hh = 0.93;
    const vi = Math.floor(rand() * NV), ph = rand() * 6.28, sd = rand();
    for (const [px, py, u, v] of [[-w / 2, 0, 0, 0], [w / 2, 0, 1, 0], [w / 2, hh, 1, 1], [-w / 2, hh, 0, 1]]) { pos.push(px, py, 0); uv.push(u, v); offs.push(x, y, z); info.push(vi, ph, sd, side); }
    idx.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("offs", new THREE.Float32BufferAttribute(offs, 3)); g.setAttribute("info", new THREE.Float32BufferAttribute(info, 4)); g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: atlas }, time: { value: 0 }, excite: { value: 0.1 }, light: { value: 0.85 } }, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 offs; attribute vec4 info; uniform float time, excite; varying vec2 vUv; varying float vShade;
      void main(){
        float up = step(info.z, excite * 0.92 - 0.04);
        float sp = 5.0 + info.z * 5.0;
        float bounce = max(0.0, sin(time * sp + info.y)) * (0.015 + excite * 0.2 * (0.4 + info.z));
        float sway = sin(time * 1.3 + info.y) * 0.03 * (1.0 - excite);
        vec3 p = offs + vec3(0.0, position.y + bounce, position.x * info.w + sway);
        vUv = vec2((info.x + uv.x) / 8.0, (up + uv.y) / 2.0);
        vShade = 0.72 + 0.28 * fract(info.y * 3.7);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform sampler2D map; uniform float light; varying vec2 vUv; varying float vShade;
      void main(){ vec4 t = texture2D(map, vUv); if (t.a < 0.5) discard; gl_FragColor = vec4(t.rgb * vShade * light, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false;
  return { mesh, mat, dispose: () => { g.dispose(); mat.dispose(); atlas.dispose(); } };
}

function buildArena(low: boolean) {
  const grp = new THREE.Group(), B = new Batch(), E = new Batch();
  // ice
  const shape = new THREE.Shape(); rinkPath(0, 10).forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
  const ig = new THREE.ShapeGeometry(shape, 12); ig.rotateX(-Math.PI / 2);
  const ip = ig.attributes.position, iuv = ig.attributes.uv;
  for (let i = 0; i < ip.count; i++) iuv.setXY(i, (ip.getX(i) + IX) / (2 * IX), 1 - (ip.getZ(i) - ZEND) / (32.1 - ZEND));
  const itex = iceTexture(); itex.wrapS = itex.wrapT = THREE.ClampToEdgeWrapping; itex.anisotropy = 8;
  const iceMat = new THREE.MeshStandardMaterial({ map: itex, roughness: 0.14, metalness: 0.0, envMapIntensity: 0.55 });
  const ice = new THREE.Mesh(ig, iceMat); grp.add(ice);
  // concrete deck outside the boards
  B.box(-WX, -0.06, WZ0, WX, -0.01, WZ1, "#8d8e8a");
  // boards: white, yellow kick plate, red cap; glass + stanchions
  const P = rinkPath(0, 8), gpos: number[] = [], gidx: number[] = [];
  for (let i = 0; i < P.length; i++) {
    const [ax, az] = P[i], [bx, bz] = P[(i + 1) % P.length], len = Math.hypot(bx - ax, bz - az); if (len < 0.01) continue;
    const ang = Math.atan2(-(bz - az), bx - ax), mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = Math.sin(ang) * 0.06, nz = Math.cos(ang) * 0.06;
    B.add(new THREE.BoxGeometry(len + 0.02, 0.87, 0.12), "#f4f4f0", [mx + nx, 0.2 + 0.435, mz + nz], [0, ang, 0]);
    B.add(new THREE.BoxGeometry(len + 0.02, 0.2, 0.14), "#e0b62a", [mx + nx, 0.1, mz + nz], [0, ang, 0]);
    B.add(new THREE.BoxGeometry(len + 0.02, 0.06, 0.18), "#b5332e", [mx + nx, 1.1, mz + nz], [0, ang, 0]);
    if (i % 2 === 0) B.add(new THREE.BoxGeometry(0.05, 1.5, 0.05), "#9a9da0", [ax + nx, 1.85, az + nz]);
    const b = gpos.length / 3; gpos.push(ax + nx, 1.13, az + nz, bx + nx, 1.13, bz + nz, bx + nx, 2.6, bz + nz, ax + nx, 2.6, az + nz); gidx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const gg = new THREE.BufferGeometry(); gg.setAttribute("position", new THREE.Float32BufferAttribute(gpos, 3)); gg.setIndex(gidx); gg.computeVertexNormals();
  const glassMat = new THREE.MeshStandardMaterial({ color: "#d8ecf2", transparent: true, opacity: 0.13, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.2 });
  const glass = new THREE.Mesh(gg, glassMat); glass.renderOrder = 2; grp.add(glass);
  // stands (8 rows) along both sides, from the goal line toward centre ice and beyond
  for (const side of [-1, 1]) for (let r = 0; r < 8; r++) {
    const x0 = side * (IX + 1.6 + r * 0.85), x1 = side * (IX + 1.6 + (r + 1) * 0.85), y = 1.1 + r * 0.42;
    B.box(Math.min(x0, x1), 0, 0.6, Math.max(x0, x1), y, 53.6, "#8f8c84");
    const sx0 = x0 + side * 0.08, sx1 = x0 + side * 0.45; B.box(Math.min(sx0, sx1), y, 0.6, Math.max(sx0, sx1), y + 0.23, 53.6, "#b5332e");
  }
  for (const side of [-1, 1]) { B.box(side * (IX + 1.4) - 0.1, 0, 0.6, side * (IX + 1.4) + 0.1, 1.15, 53.6, "#3a3d40"); B.box(side * (IX + 1.6 + 6.8), 0, 0.6, side * (IX + 1.6 + 6.8) + side * 0.3, 5.0, 53.6, "#dedbd0"); }
  // walls (CMU with a red dado) and the end gable under the barrel roof
  for (const side of [-1, 1]) { B.box(side * WX - 0.2, 0, WZ0, side * WX + 0.2, EH, WZ1, "#dedbd0"); B.box(side * (WX - 0.22), 0, WZ0, side * (WX - 0.21), 1.4, WZ1, "#9c2f2a"); }
  const gable = new THREE.Shape(); gable.moveTo(-WX, 0); gable.lineTo(WX, 0); for (let i = 24; i >= 0; i--) { const u = i / 24; gable.lineTo(-WX + 2 * WX * u, EH + Math.sin(Math.PI * u) * RISE); }
  B.add(new THREE.ShapeGeometry(gable, 4), "#dedbd0", [0, 0, WZ0]); B.box(-WX, 0, WZ0, WX, 1.4, WZ0 + 0.02, "#9c2f2a");
  B.add(new THREE.ShapeGeometry(gable, 4), "#dedbd0", [0, 0, WZ1], [0, Math.PI, 0]);
  // ribs of the barrel roof
  for (let z = WZ0 + 4; z < WZ1; z += 8) for (let i = 0; i < 14; i++) {
    const P0 = (u: number, d: number): [number, number] => [-WX + 2 * WX * (0.02 + 0.96 * u), EH + Math.sin(Math.PI * u) * RISE - 0.1 - d * (0.35 + 0.65 * Math.sin(Math.PI * u))];
    for (const d of [0, 0.7]) { const [ax, ay] = P0(i / 14, d), [bx, by] = P0((i + 1) / 14, d), len = Math.hypot(bx - ax, by - ay); B.add(new THREE.BoxGeometry(len + 0.05, 0.22, 0.22), "#6a4a30", [(ax + bx) / 2, (ay + by) / 2, z], [0, 0, Math.atan2(by - ay, bx - ax)]); }
  }
  // scoreboard housing + pendants + goal light housing
  B.box(-3.4, 5.9, WZ0 + 0.05, 3.4, 9.3, WZ0 + 0.6, "#1c1f22");
  for (let z = WZ0 + 2; z < 50; z += 9.5) for (const x of [-11, 0, 11]) { const y = EH + Math.sin(Math.PI * (x + WX) / (2 * WX)) * RISE - 1.3; E.add(new THREE.CylinderGeometry(0.55, 0.3, 0.12, 14), "#fbfdff", [x, y, z]); B.add(new THREE.CylinderGeometry(0.62, 0.36, 0.4, 14, 1, true), "#3a3d40", [x, y + 0.22, z]); B.box(x - 0.01, y + 0.4, z - 0.01, x + 0.01, y + 1.3, z + 0.01, "#3a3d40"); }
  // "home ice since 1957" plaque on the end wall
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, envMapIntensity: 0.4 });
  const arena = B.build(mat); grp.add(arena);
  const em = E.build(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })); grp.add(em);
  // roof: barrel of wood planks
  const plank = canvasTex(64, 256, (g) => { g.fillStyle = "#b08d62"; g.fillRect(0, 0, 64, 256); for (let y = 0; y < 256; y += 16) { g.fillStyle = `rgba(80,50,20,${0.08 + ((y * 7) % 5) * 0.025})`; g.fillRect(0, y, 64, 15); g.fillStyle = "rgba(60,35,15,0.35)"; g.fillRect(0, y + 15, 64, 1); } });
  plank.wrapS = plank.wrapT = THREE.RepeatWrapping; plank.repeat.set(8, 24);
  const rg = new THREE.PlaneGeometry(1, 1, 24, 6), rp = rg.attributes.position;
  for (let i = 0; i < rp.count; i++) { const u = rp.getX(i) + 0.5, v = rp.getY(i) + 0.5; rp.setXYZ(i, -WX + 2 * WX * u, EH + Math.sin(Math.PI * u) * RISE, WZ0 + (WZ1 - WZ0) * v); }
  rg.computeVertexNormals();
  const roofMat = new THREE.MeshStandardMaterial({ map: plank, roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.3 });
  const roof = new THREE.Mesh(rg, roofMat); grp.add(roof);
  // scoreboard face
  const sb = scoreboardTex(); const sbm = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.2), new THREE.MeshBasicMaterial({ map: sb.tex, toneMapped: false })); sbm.position.set(0, 7.6, WZ0 + 0.62); grp.add(sbm);
  void low;
  return { grp, iceMat, sb, dispose: () => { for (const m of [ice, glass, arena, em, roof, sbm]) { m.geometry.dispose(); const mm = m.material as THREE.MeshStandardMaterial; mm.map?.dispose(); mm.dispose(); } } };
}

// ───────────────────────── goal + net ─────────────────────────
function buildGoal() {
  const grp = new THREE.Group(), red = new THREE.MeshStandardMaterial({ color: "#d0322b", roughness: 0.35, metalness: 0.3 }), white = new THREE.MeshStandardMaterial({ color: "#f0f0ec", roughness: 0.5 });
  const tube = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => { const len = a.distanceTo(b), g = new THREE.CylinderGeometry(r, r, len, 10); const mesh = new THREE.Mesh(g, m); mesh.position.copy(a).add(b).multiplyScalar(0.5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); grp.add(mesh); };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  tube(V(-POST_X, 0, 0), V(-POST_X, BAR_Y, 0), 0.03, red); tube(V(POST_X, 0, 0), V(POST_X, BAR_Y, 0), 0.03, red); tube(V(-POST_X - 0.03, BAR_Y, 0), V(POST_X + 0.03, BAR_Y, 0), 0.03, red);
  for (const sx of [-1, 1]) { tube(V(sx * POST_X, BAR_Y, 0), V(sx * POST_X * 0.9, BAR_Y, -0.45), 0.018, white); tube(V(sx * POST_X * 0.9, BAR_Y, -0.45), V(sx * 0.55, 0.02, -1.05), 0.018, white); }
  const base: THREE.Vector3[] = []; for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI; base.push(V(Math.cos(a) * POST_X, 0.02, -Math.sin(a) * 1.05)); } for (let i = 0; i < 10; i++) tube(base[i], base[i + 1], 0.025, white);
  tube(V(-POST_X * 0.9, BAR_Y, -0.45), V(POST_X * 0.9, BAR_Y, -0.45), 0.018, white);
  // net: back (deformable), top, sides
  const nt = netTexture(), netMat = new THREE.MeshStandardMaterial({ map: nt, transparent: true, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.9, depthWrite: true });
  const NU = 18, NV = 10, back = new THREE.PlaneGeometry(1, 1, NU, NV);
  const rest = new Float32Array(back.attributes.position.count * 3);
  const bp = back.attributes.position, buv = back.attributes.uv;
  for (let i = 0; i < bp.count; i++) {
    const u = bp.getX(i) + 0.5, v = bp.getY(i) + 0.5, a = u * Math.PI, y = v * BAR_Y;
    const depth = lerp(1.05, 0.45, v), wx = lerp(0.55 + (POST_X - 0.55) * 0, POST_X * 0.9, v); void wx;
    const x = -Math.cos(a) * lerp(POST_X, POST_X * 0.9, v), z = -Math.sin(a) * depth;
    rest.set([x, y, z], i * 3); bp.setXYZ(i, x, y, z); buv.setXY(i, u * 11, v * 7);
  }
  back.computeVertexNormals();
  const backM = new THREE.Mesh(back, netMat); grp.add(backM);
  const topG = new THREE.PlaneGeometry(2 * POST_X, 0.45); topG.rotateX(-Math.PI / 2); topG.translate(0, BAR_Y, -0.225); const tuv = topG.attributes.uv; for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tuv.getX(i) * 11, tuv.getY(i) * 3);
  grp.add(new THREE.Mesh(topG, netMat));
  return { grp, back, rest, NU, NV, dispose: () => { grp.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); red.dispose(); white.dispose(); netMat.dispose(); nt.dispose(); } };
}

// ───────────────────────── goalie ─────────────────────────
function buildGoalie() {
  const M = (c: string, r = 0.6) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const navy = M("#22324f"), white = M("#f1f0ea", 0.5), stripe = M("#b5332e"), cage = M("#2a2c30", 0.4), skate = M("#151617"), stickM = M("#3b2a1c");
  const box = (w: number, hh: number, d: number, m: THREE.Material, p: [number, number, number], parent: THREE.Object3D) => { const ms = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d, 1, 1, 1), m); ms.position.set(...p); parent.add(ms); return ms; };
  const root = new THREE.Group(), hips = new THREE.Group(); root.add(hips);
  const torso = new THREE.Group(); hips.add(torso);
  box(0.7, 0.62, 0.44, navy, [0, 0.34, 0], torso); box(0.72, 0.08, 0.46, white, [0, 0.18, 0], torso); box(0.72, 0.05, 0.46, stripe, [0, 0.24, 0], torso);
  box(0.5, 0.18, 0.4, navy, [0, 0.0, 0], torso);
  const head = new THREE.Group(); head.position.set(0, 0.78, 0.03); torso.add(head);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), white); helm.scale.set(1, 1.1, 1.05); head.add(helm);
  for (let i = 0; i < 4; i++) box(0.2, 0.012, 0.012, cage, [0, -0.06 + i * 0.045, 0.165], head); for (const x of [-0.06, 0, 0.06]) box(0.012, 0.15, 0.012, cage, [x, -0.0, 0.168], head);
  const mkArm = (sx: number) => { const sh = new THREE.Group(); sh.position.set(sx * 0.4, 0.55, 0); torso.add(sh); box(0.2, 0.5, 0.22, navy, [0, -0.22, 0.04], sh); const hand = new THREE.Group(); hand.position.set(sx * 0.05, -0.48, 0.18); sh.add(hand); return { sh, hand }; };
  const gArm = mkArm(1), bArm = mkArm(-1);
  // glove (catcher, goalie's left = +x as he faces the shooter) and blocker + stick
  box(0.27, 0.32, 0.12, white, [0.04, 0.02, 0.06], gArm.hand); box(0.27, 0.06, 0.13, stripe, [0.04, -0.1, 0.06], gArm.hand); box(0.1, 0.18, 0.14, navy, [-0.05, -0.08, 0], gArm.hand);
  box(0.06, 0.38, 0.24, white, [-0.03, 0.02, 0.06], bArm.hand); box(0.065, 0.06, 0.25, stripe, [-0.03, 0.14, 0.06], bArm.hand);
  const stick = new THREE.Group(); stick.position.set(0, -0.05, 0.1); bArm.hand.add(stick);
  box(0.035, 0.75, 0.035, stickM, [0, -0.37, 0.04], stick); box(0.07, 0.38, 0.03, stickM, [0, -0.85, 0.04], stick); box(0.42, 0.07, 0.025, white, [0.2, -1.02, 0.06], stick);
  // pads
  const mkPad = (sx: number) => { const p = new THREE.Group(); root.add(p); box(0.3, 0.88, 0.22, white, [0, 0, 0], p); for (const y of [-0.2, 0.08, 0.32]) box(0.31, 0.04, 0.23, stripe, [0, y, 0.002], p); box(0.31, 0.05, 0.23, navy, [0, -0.38, 0.002], p); box(0.16, 0.1, 0.34, skate, [0, -0.46, -0.02], p); return p; };
  const padL = mkPad(1), padR = mkPad(-1);
  root.traverse((o) => { o.castShadow = false; });
  /** Pose from the model (+ an extra lunge when he dives to a side). */
  const apply = (p: Pose, gz: number, t: number, dive: number) => {
    const c = p.crouch, sway = Math.sin(t * 2.2) * 0.01 * (1 - c);
    root.position.set(p.gx + dive * 0.15, 0, gz);
    hips.position.y = lerp(0.66, 0.4, c) + sway; hips.rotation.x = lerp(0.18, 0.05, c); hips.rotation.z = -dive * 0.25;
    for (const [pad, sx] of [[padL, 1], [padR, -1]] as const) {
      pad.position.set(sx * lerp(0.17, 0.48, c), lerp(0.44, 0.13, c), lerp(0.02, 0.06, c));
      pad.rotation.set(lerp(0.06, Math.PI / 2 - 0.25, c) * 0 + lerp(0, 0.15, c), 0, sx * lerp(0.05, Math.PI / 2 - 0.12, c));
    }
    gArm.sh.rotation.set(lerp(-0.5, -0.4, c) - p.glove * 1.1, 0, lerp(0.55, 0.75, c) + p.glove * 0.5);
    bArm.sh.rotation.set(lerp(-0.45, -0.35, c) - p.blocker * 1.0, 0, -lerp(0.45, 0.6, c) - p.blocker * 0.5);
  };
  const mats = [navy, white, stripe, cage, skate, stickM];
  return { root, apply, dispose: () => { root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); mats.forEach((m) => m.dispose()); } };
}

// ───────────────────────── fish (Lynah tradition) ─────────────────────────
function fishGeo(body: string, belly: string) {
  const B = new Batch();
  B.add(new THREE.SphereGeometry(0.16, 10, 7), body, [0, 0, 0], [0, 0, 0], [1.6, 0.75, 0.45]);
  B.add(new THREE.SphereGeometry(0.12, 8, 6), belly, [0.02, -0.05, 0], [0, 0, 0], [1.5, 0.45, 0.4]);
  B.add(new THREE.ConeGeometry(0.13, 0.2, 4), body, [-0.3, 0, 0], [0, 0, Math.PI / 2], [1, 1, 0.3]);
  B.add(new THREE.SphereGeometry(0.025, 6, 4), "#111111", [0.17, 0.04, 0.065]); B.add(new THREE.SphereGeometry(0.025, 6, 4), "#111111", [0.17, 0.04, -0.065]);
  return B;
}

// ───────────────────────── HUD ─────────────────────────
const STYLE = `
.ls{position:absolute;inset:0;font-family:${SANS};color:${INK};user-select:none;-webkit-user-select:none;touch-action:none;-webkit-touch-callout:none}
.ls button{touch-action:none;-webkit-tap-highlight-color:transparent;font-family:inherit;border:0;cursor:pointer}
.ls-band{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;gap:12px;padding:calc(6px + env(safe-area-inset-top)) 68px 6px 12px;min-height:44px;box-sizing:border-box;background:#f4efe3;border-bottom:1px solid rgba(29,31,33,.18)}
.ls-kick{font:600 calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1))/1 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:#6b6a66;white-space:nowrap}
.ls-kick b{color:${RED};font-weight:700}
.ls-pips{display:flex;gap:4px;flex:1;justify-content:center}
.ls-pips i{width:12px;height:12px;border-radius:50%;border:1.5px solid rgba(29,31,33,.35);box-sizing:border-box;position:relative;transition:transform .2s}
.ls-pips i.now{border-color:${INK};transform:scale(1.25)}
.ls-pips i.g{background:${RED};border-color:${RED}}
.ls-pips i.m{border-color:rgba(29,31,33,.35);background:linear-gradient(45deg,transparent 44%,rgba(29,31,33,.5) 44% 56%,transparent 56%)}
.ls-goals{font:calc(26px * var(--ts, 1))/1 ${SERIF};white-space:nowrap}
.ls-goals small{font:600 calc(max(10.5px, var(--fs-min, 0px)) * var(--ts, 1)) ${SANS};letter-spacing:.12em;text-transform:uppercase;color:#6b6a66;margin-left:4px}
@media (max-width:480px){.ls-kick i{display:none}.ls-pips i{width:10px;height:10px}.ls-band{gap:8px}.ls-goals{font-size:calc(23px * var(--ts, 1))}}
.ls-flash{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 45%,rgba(255,40,20,0) 55%,rgba(255,40,20,.42) 100%);opacity:0;transition:opacity .12s}
.ls-banner{position:absolute;left:50%;top:27%;transform:translate(-50%,-50%);text-align:center;pointer-events:none;transition:opacity .35s,transform .35s;white-space:nowrap}
.ls-banner b{display:block;font:400 clamp(44px,12vw,104px)/0.95 ${SERIF};color:#fff;text-shadow:0 4px 26px rgba(0,0,0,.5),0 1px 2px rgba(0,0,0,.4)}
.ls-banner b.red{color:#ff5446}
.ls-banner small{display:block;margin-top:8px;font:700 calc(12.5px * var(--ts, 1))/1.3 ${SANS};letter-spacing:.16em;text-transform:uppercase;color:#fff;text-shadow:0 1px 8px rgba(0,0,0,.6)}
.ls-bot{position:absolute;left:0;right:0;bottom:0;padding:0 12px calc(12px + env(safe-area-inset-bottom));display:grid;gap:10px;align-items:end;pointer-events:none;grid-template-columns:auto 1fr auto;grid-template-areas:"mid mid mid" "deke . shoot"}
.ls-deke{grid-area:deke}.ls-shoot{grid-area:shoot}
.ls-mid{grid-area:mid;display:flex;flex-direction:column;gap:6px;align-items:stretch;min-width:0}
@media (min-width:640px){.ls-bot{grid-template-areas:"deke mid shoot"}}
.ls-tip{align-self:center;max-width:100%;box-sizing:border-box;text-align:center;font:600 calc(12.5px * var(--ts, 1))/1.3 ${SANS};color:#fff;background:rgba(29,31,33,.66);padding:6px 11px;border-radius:14px;transition:opacity .4s}
.ls-meter{position:relative;height:30px;border-radius:7px;overflow:hidden;background:rgba(244,239,227,.92);box-shadow:0 0 0 1px rgba(0,0,0,.2),0 4px 14px rgba(0,0,0,.25);transition:opacity .2s}
.ls-meter .z{position:absolute;top:0;bottom:0}
.ls-meter .fill{position:absolute;left:0;top:0;bottom:0;background:rgba(29,31,33,.22);transform-origin:0 50%}
.ls-meter .nd{position:absolute;top:-2px;bottom:-2px;width:4px;margin-left:-2px;background:${INK};border-radius:2px;box-shadow:0 0 0 2px #fff}
.ls-meter .lbl{position:absolute;left:8px;top:50%;transform:translateY(-50%);font:700 calc(max(10px, var(--fs-min, 0px)) * var(--ts, 1))/1 ${SANS};letter-spacing:.14em;text-transform:uppercase;color:rgba(29,31,33,.6)}
.ls-btn{pointer-events:auto;position:relative;border-radius:50%;width:88px;height:88px;font:700 calc(15px * var(--ts, 1))/1 ${SANS};letter-spacing:.06em;text-transform:uppercase;box-shadow:0 4px 0 rgba(0,0,0,.3),0 8px 22px rgba(0,0,0,.3);transition:transform .08s,box-shadow .08s,opacity .2s;display:grid;place-items:center}
.ls-btn.down{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.3)}
.ls-btn kbd{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);font:700 calc(max(9.5px, var(--fs-min, 0px)) * var(--ts, 1)) ${SANS};opacity:.75;letter-spacing:.06em}
.ls-touch .ls-btn kbd{display:none}
.ls-shoot{background:${RED};color:#fff;width:104px;height:104px;font-size:calc(17px * var(--ts, 1))}
.ls-deke{background:${INK};color:#f4efe3}
.ls-deke.hot{box-shadow:0 0 0 4px #ffd36a,0 4px 0 rgba(0,0,0,.3)}
.ls-btn.off{opacity:.35}
@media (min-width:720px){.ls-bot{padding-left:22px;padding-right:22px}.ls-mid{max-width:520px;margin:0 auto}}
`;

// ───────────────────────── game ─────────────────────────
type Phase = "ready" | "skate" | "deke" | "flight" | "result" | "done";
interface BotHook { phase: () => Phase; z: () => number; power: () => number; charging: () => boolean; aim: (x: number, y: number) => void; charge: () => void; release: () => void; deke: () => void; shot: () => number }
let bot: BotHook | null = null;

let envCache: { r: THREE.WebGLRenderer; rt: THREE.WebGLRenderTarget } | null = null;
function start(ctx: ActivityContext): ActivityRun {
  const rand = ctx.rand, low = ctx.quality === "low";
  const scene = new THREE.Scene(); scene.background = new THREE.Color("#1a1b1d");
  const camera = new THREE.PerspectiveCamera(55, 1, 0.05, 200);
  // environment for ice/glass sheen
  // the room environment map is the same every run: made once (a multi-second GPU job on software GL) and kept
  if (!envCache || envCache.r !== ctx.renderer) { const pmrem = new THREE.PMREMGenerator(ctx.renderer); envCache = { r: ctx.renderer, rt: pmrem.fromScene(new RoomEnvironment(), 0.04) }; pmrem.dispose(); }
  const envRT = envCache.rt; scene.environment = envRT.texture; scene.environmentIntensity = 0.32;
  scene.add(new THREE.HemisphereLight("#eef2ff", "#4a4640", 0.75));
  const key = new THREE.DirectionalLight("#fff6ea", 1.1); key.position.set(-6, 14, 10); scene.add(key);
  const arena = buildArena(low); scene.add(arena.grp);
  const fans = crowd(rand, low); scene.add(fans.mesh);
  const goal = buildGoal(); scene.add(goal.grp);
  const gk = buildGoalie(); scene.add(gk.root);
  // goal light (behind the net, on top of the glass) — red lens + light that flashes on a goal
  const lensMat = new THREE.MeshBasicMaterial({ color: "#5a1410", toneMapped: false });
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.34, 14), lensMat); lens.position.set(0, 2.82, ZEND - 0.05); scene.add(lens);
  const lensCap = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.4), new THREE.MeshStandardMaterial({ color: "#1c1f22" })); lensCap.position.set(0, 3.02, ZEND - 0.05); scene.add(lensCap);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture(), color: "#ff3a20", blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false })); glow.position.set(0, 2.82, ZEND + 0.1); glow.visible = false; scene.add(glow);
  const goalLight = new THREE.PointLight("#ff2a1a", 0, 18, 1.4); goalLight.position.set(0, 2.6, ZEND + 0.6); scene.add(goalLight);
  // skater
  const skater = new Avatar({ hoodie: "#b31b1b", pants: "#1d1f21", skin: ["#f1c9a5", "#e0ac69", "#c68642", "#8d5524"][Math.floor(rand() * 4)], hat: 0, goose: false, jersey: 2 + Math.floor(rand() * 96) });
  skater.root.traverse((o) => { o.castShadow = false; }); scene.add(skater.root);
  const skH = (skater as unknown as { head: THREE.Group }).head;
  const helmMat = new THREE.MeshStandardMaterial({ color: "#b31b1b", roughness: 0.35 }), visorMat = new THREE.MeshStandardMaterial({ color: "#cfe3ea", roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55 });
  const helm = new THREE.Group(); skH?.add(helm);
  // (the avatar's rounded head is ~0.92 × 0.9 × 0.52 once bevelled)
  const hb = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.5, 0.6), helmMat); hb.position.y = 0.22; helm.add(hb);
  const ht = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), helmMat); ht.position.y = 0.46; ht.scale.set(0.98, 0.32, 0.6); helm.add(ht);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.16, 0.03), visorMat); visor.position.set(0, 0.0, -0.3); helm.add(visor);
  const stickMat = new THREE.MeshStandardMaterial({ color: "#2b2b2e", roughness: 0.5 }), tapeMat = new THREE.MeshStandardMaterial({ color: "#f1f0ea", roughness: 0.8 });
  const stick = new THREE.Group(); skater.root.add(stick);
  const shaftLen = 1.35, shaft = new THREE.Mesh(new THREE.BoxGeometry(0.035, shaftLen, 0.03), stickMat); stick.add(shaft);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.02), tapeMat); stick.add(blade);
  const puckMat = new THREE.MeshStandardMaterial({ color: "#121214", roughness: 0.35 });
  const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.032, 18), puckMat); scene.add(puck);
  // reticle
  const retMat = new THREE.MeshBasicMaterial({ color: "#ff3b2f", transparent: true, opacity: 0.95, depthTest: false, toneMapped: false });
  const ret = new THREE.Group(); ret.renderOrder = 20;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.075, 0.1, 28), retMat); ring.renderOrder = 20; ret.add(ring);
  for (const [w, hh] of [[0.05, 0.012], [0.012, 0.05]]) for (const s of [-1, 1]) { const tick = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), retMat); tick.position.set(w > hh ? s * 0.13 : 0, w > hh ? 0 : s * 0.13, 0); tick.renderOrder = 20; ret.add(tick); }
  const dotM = new THREE.Mesh(new THREE.CircleGeometry(0.018, 10), retMat); dotM.renderOrder = 20; ret.add(dotM);
  ret.position.z = 0.05; scene.add(ret);
  // particles: puck trail (additive), ice spray, confetti-ish sparks for goals
  const trail = new Particles(220, true, 0, 2.5), spray = new Particles(160, false, -6, 1.2);
  scene.add(trail.points, spray.points);
  // fish
  const fishMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
  const fishGeos = [fishGeo("#e8762a", "#f6c08a"), fishGeo("#b9c3cc", "#eef1f3"), fishGeo("#e9c43a", "#f7e7a6")].map((b) => b.build(fishMat).geometry);
  const fish: { m: THREE.Mesh; v: THREE.Vector3; spin: number; t: number; live: boolean }[] = [];
  for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(fishGeos[i % 3], fishMat); m.scale.setScalar(1.5); m.visible = false; scene.add(m); fish.push({ m, v: new THREE.Vector3(), spin: 0, t: 0, live: false }); }

  // ── HUD ──
  const unstyle = css("ls-style", STYLE);
  const root = h("div", "ls" + (ctx.input.touch ? " ls-touch" : ""), ctx.hud); root.style.pointerEvents = "auto";
  const band = h("div", "ls-band", root);
  h("div", "ls-kick", band).innerHTML = `<b>Lynah</b><i> · Shootout</i>`;
  const pipsEl = h("div", "ls-pips", band); const pips = Array.from({ length: SHOTS }, () => h("i", "", pipsEl));
  const goalsEl = h("div", "ls-goals", band); goalsEl.innerHTML = `0<small>goals</small>`;
  const flashEl = h("div", "ls-flash", root);
  const banner = h("div", "ls-banner", root); banner.style.opacity = "0";
  const botEl = h("div", "ls-bot", root);
  const dekeB = h("button", "ls-btn ls-deke", botEl); dekeB.innerHTML = `Deke<kbd>F</kbd>`;
  const mid = h("div", "ls-mid", botEl);
  const tip = h("div", "ls-tip", mid, ctx.input.touch ? "Drag anywhere to aim · hold SHOOT, release in the green" : "Mouse to aim · hold click or Space, release in the green");
  const meter = h("div", "ls-meter", mid);
  const PMAX = 1.25, pct = (p: number) => `${(p / PMAX) * 100}%`;
  const zw = h("div", "z", meter); Object.assign(zw.style, { left: "0", width: pct(SWEET0), background: "linear-gradient(90deg,rgba(0,0,0,0),rgba(224,182,42,.55))" });
  const zs = h("div", "z", meter); Object.assign(zs.style, { left: pct(SWEET0), width: `${((SWEET1 - SWEET0) / PMAX) * 100}%`, background: "#5fb36b" });
  const zo = h("div", "z", meter); Object.assign(zo.style, { left: pct(SWEET1), right: "0", background: "linear-gradient(90deg,#d9473a,#7a1d14)" });
  const fill = h("div", "fill", meter); h("div", "lbl", meter, "Power");
  const needle = h("div", "nd", meter);
  const shootB = h("button", "ls-btn ls-shoot", botEl); shootB.innerHTML = `Shoot<kbd>Space</kbd>`;
  const showBanner = (big: string, small = "", cls = "", ms = 1300) => { banner.innerHTML = `<b class="${cls}">${big}</b>${small ? `<small>${small}</small>` : ""}`; banner.style.opacity = "1"; banner.style.transform = "translate(-50%,-50%) scale(1)"; clearTimeout(bannerT); bannerT = window.setTimeout(() => { banner.style.opacity = "0"; banner.style.transform = "translate(-50%,-56%) scale(.97)"; }, ms); };
  let bannerT = 0;

  // ── state ──
  let phase: Phase = "ready", phaseT = 0, shotIdx = 0, goals = 0, streak = 0, bestStreak = 0, dekesTried = 0, dekesScored = 0, finished = false, timeScale = 1, clock = 0, hatTrickDone = false;
  const aim = new THREE.Vector2(0, 0.6), wob = new THREE.Vector2();
  let skx = 0, skz = START_Z, skx0 = 0, skx1 = 0, skVel = 0, charging = false, power = 0, chargeSrc: "key" | "ptr" | "btn" | "" = "", preNoise = 0, gz = 0.35;
  let dekeT = 0, dekeDir = 1, dekeBite = false, dekeZone = 0, dekeUsed = false;
  let plan: Plan | null = null, flightT = 0, flightDur = 0.2, outcome: Outcome = "save", relPos = new THREE.Vector3(), tgt = new THREE.Vector3(), challenge = 0, wasDeke = false;
  let gPose: Pose = { gx: 0, crouch: 0, glove: 0, blocker: 0 }, dive = 0;
  let excite = 0.15, ripple = 0, rippleAt = new THREE.Vector2(), lightT = 0, shake = 0;
  const after = new THREE.Vector3(), afterV = new THREE.Vector3();
  const camPos = new THREE.Vector3(0, 2.2, START_Z + 4), camLook = new THREE.Vector3(0, 0.8, 0), wantPos = new THREE.Vector3(), wantLook = new THREE.Vector3();
  let camCut = true, lastCam = "", fishShot = -1;

  const setPips = () => pips.forEach((p, i) => { p.className = i < shotIdx ? (results[i] ? "g" : "m") : i === shotIdx && phase !== "done" ? "now" : ""; });
  const results: boolean[] = [];

  function newShot() {
    phase = "ready"; phaseT = 0; charging = false; power = 0; chargeSrc = ""; dekeT = 0; dekeUsed = false; dekeBite = false; plan = null; timeScale = 1; dive = 0; wasDeke = false; challenge = 0;
    skx0 = (rand() * 2 - 1) * 3.2; skx1 = (rand() * 2 - 1) * 0.8; skx = skx0; skz = START_Z; skVel = 0; gz = 0.3;
    preNoise = gauss(rand) * 0.12; aim.set(0, 0.6); gPose = { gx: 0, crouch: 0, glove: 0, blocker: 0 };
    for (const f of fish) if (f.live && f.t > 2) { f.live = false; f.m.visible = false; }
    camCut = true; setPips(); arena.sb.draw(goals, shotIdx + 1);
    showBanner(`Shot ${shotIdx + 1}`, shotIdx === SHOTS - 1 ? "Last one" : goals >= 3 ? "Goalie's locked in" : `${SHOTS - shotIdx} to go`, "", 900);
    ctx.sfx("whistle");
  }

  // ── input ──
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3(), ndc = new THREE.Vector2();
  const canAim = () => phase === "skate" || phase === "deke";
  const clampAim = () => { aim.x = clamp(aim.x, -1.35, 1.35); aim.y = clamp(aim.y, 0.03, 1.6); };
  let drag: { id: number; x: number; y: number } | null = null;
  const aimFromMouse = (e: PointerEvent) => {
    const r = root.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); if (ray.ray.intersectPlane(plane, hit)) { aim.set(hit.x, hit.y); clampAim(); }
  };
  const beginCharge = (src: typeof chargeSrc) => { if (phase !== "skate" || charging) return; charging = true; power = 0; chargeSrc = src; ctx.sfx("tick"); };
  const releaseCharge = () => { if (!charging) return; charging = false; fire(power, false); };
  root.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    if (e.pointerType === "mouse") { aimFromMouse(e); if (e.button === 0) beginCharge("ptr"); }
    else { drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { root.setPointerCapture(e.pointerId); } catch { /* */ } }
  });
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") { if (canAim()) aimFromMouse(e); return; }
    if (drag && e.pointerId === drag.id) { const k = 2.4 / Math.max(320, root.clientWidth); if (canAim()) { aim.x += (e.clientX - drag.x) * k; aim.y -= (e.clientY - drag.y) * k; clampAim(); } drag.x = e.clientX; drag.y = e.clientY; }
  });
  const ptrUp = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) drag = null; if (e.pointerType === "mouse" && chargeSrc === "ptr") releaseCharge(); };
  root.addEventListener("pointerup", ptrUp); root.addEventListener("pointercancel", ptrUp); root.addEventListener("contextmenu", (e) => e.preventDefault());
  shootB.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); shootB.classList.add("down"); try { shootB.setPointerCapture(e.pointerId); } catch { /* */ } beginCharge("btn"); });
  const sUp = () => { shootB.classList.remove("down"); if (chargeSrc === "btn") releaseCharge(); };
  shootB.addEventListener("pointerup", sUp); shootB.addEventListener("pointercancel", sUp); shootB.addEventListener("lostpointercapture", sUp);
  dekeB.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); dekeB.classList.add("down"); setTimeout(() => dekeB.classList.remove("down"), 120); startDeke(); });
  const off = ctx.input.onPress((c) => {
    if (c === "Space" || c === "KeyJ" || c === "Btn:shoot") beginCharge("key");
    else if (c === "KeyF" || c === "ShiftLeft" || c === "ShiftRight" || c === "KeyE" || c === "KeyK") startDeke();
  });

  function startDeke() {
    if (phase !== "skate" || charging || dekeUsed) return;
    dekeUsed = true; dekesTried++; wasDeke = true; phase = "deke"; dekeT = 0;
    dekeDir = aim.x > 0.12 ? -1 : aim.x < -0.12 ? 1 : rand() < 0.5 ? -1 : 1;
    const z = skz; dekeZone = z >= DEKE0 && z <= DEKE1 ? 1 : z > DEKE1 ? clamp(1 - (z - DEKE1) / 5, 0.15, 1) : 0.45;
    const d = difficulty(goals, shotIdx); dekeBite = rand() < d.bite * dekeZone;
    ctx.sfx("tick");
  }

  function fire(p: number, fromDeke: boolean) {
    const d = difficulty(goals, shotIdx);
    const s = powerSigma(p);
    const ax = aim.x + wob.x, ay = aim.y + wob.y;
    const tx = ax + gauss(rand) * s, ty = Math.max(0.035, ay + gauss(rand) * s);
    relPos.copy(puck.position); tgt.set(tx, ty, 0);
    const dist = Math.max(1.5, relPos.z);
    challenge = clamp((8 - dist) / 5, 0, 1); // he comes out to cut the angle on close-in shots
    plan = fromDeke ? planGoalie(tx, ty, gPose.gx, gPose.crouch, d, rand, dekeBite ? 0.18 : 0, dekeBite ? 1 : 0.5) : planGoalie(tx, ty, gPose.gx, gPose.crouch, d, rand);
    flightDur = Math.hypot(dist, tx - relPos.x, ty - relPos.y) / puckSpeed(p);
    const endPose = poseAt(plan, flightDur);
    outcome = skz < POKE_Z ? "save" : judge(endPose, tx, ty, challenge);
    flightT = 0; phase = "flight"; phaseT = 0; timeScale = 0.24; camCut = true; charging = false;
    dive = !plan.low && Math.abs(plan.gxT - plan.gx0) > 0.3 ? Math.sign(plan.gxT - plan.gx0) : 0;
    ctx.sfx("splash");
    for (let i = 0; i < 18; i++) spray.emit(relPos.x + (rand() - 0.5) * 0.3, 0.05, relPos.z + 0.2, (rand() - 0.5) * 2.5, 0.8 + rand() * 1.5, 1 + rand() * 2, 0.08 + rand() * 0.06, 0.6, new THREE.Color("#eef6fb"), 0.8, 1.2);
    const pw = p > SWEET1 ? "Overcooked it" : p < SWEET0 ? "A bit soft" : "Perfect release";
    if (!fromDeke) showBanner("", pw, "", 700);
  }

  function resolveShot() {
    phase = "result"; phaseT = 0; timeScale = 1;
    const goal = outcome === "goal"; results.push(goal);
    after.copy(tgt); afterV.set(0, 0, 0);
    if (goal) {
      goals++; streak++; bestStreak = Math.max(bestStreak, streak); if (wasDeke) dekesScored++;
      ripple = 1; rippleAt.set(tgt.x, tgt.y); lightT = 3.2; shake = 0.35; excite = 1;
      afterV.set((rand() - 0.5) * 1.5, 0.4, -9);
      ctx.sfx("good"); ctx.sfx("cheer"); setTimeout(() => ctx.sfx("crowd"), 300);
      const hat = goals === 3 && !hatTrickDone;
      showBanner(hat ? "Hat trick!" : streak >= 2 ? "Goal!" : "Goal!", hat ? "Here come the fish" : wasDeke ? (dekeBite ? "He bit on the deke" : "Beat him clean") : ["Top shelf", "Picked the corner", "Snipe", "Lit the lamp"][Math.floor(rand() * 4)], "red", 1700);
      if (hat) { hatTrickDone = true; fishShot = shotIdx + 1; setTimeout(() => { if (!finished) ctx.sfx("cheer"); }, 900); }
    } else {
      streak = 0;
      if (outcome === "save") {
        excite = 0.55; ctx.sfx("crowd"); ctx.sfx("bad");
        const p = poseAt(plan!, flightDur), dx = tgt.x - p.gx, caught = tgt.y > 0.75 && dx > 0 && p.glove > 0.4;
        if (caught) afterV.set(0, 0, 0); else afterV.set(Math.sign(dx || 1) * (1.5 + rand() * 2), 1.6 + rand(), 3 + rand() * 4);
        showBanner(skz < POKE_Z ? "Poke check!" : caught ? "Glove save" : ["Save!", "Denied", "Robbed"][Math.floor(rand() * 3)], skz < POKE_Z ? "Shoot before you're on top of him" : "", "", 1400);
      } else {
        excite = 0.45; ctx.sfx(outcome === "post" || outcome === "bar" ? "chime:96" : "bad"); ctx.sfx("crowd");
        afterV.set(outcome === "post" ? -Math.sign(tgt.x) * 3 : (rand() - 0.5) * 2, outcome === "bar" ? 3 : 0.5, outcome === "post" || outcome === "bar" ? 5 : -10);
        showBanner(outcome === "post" ? "Post!" : outcome === "bar" ? "Crossbar!" : outcome === "high" ? "Over the net" : "Wide", outcome === "post" || outcome === "bar" ? "So close" : "Hit the net", "", 1400);
      }
    }
    shotIdx++; setPips(); arena.sb.draw(goals, shotIdx);
    goalsEl.innerHTML = `${goals}<small>${goals === 1 ? "goal" : "goals"}</small>`;
  }

  function throwFish() {
    let k = 0;
    for (const f of fish) {
      const side = k % 2 ? 1 : -1; k++;
      f.live = true; f.t = -k * 0.1; f.m.visible = false;
      f.m.position.set(side * (IX + 3 + rand() * 3), 3 + rand() * 1.5, 1 + rand() * 12);
      f.v.set(-side * (4 + rand() * 4), 4 + rand() * 2.5, (rand() - 0.5) * 3); f.spin = (rand() - 0.5) * 14;
    }
  }

  // ── camera ──
  let chromeT = 0;
  /** Keep the DEKE button / band clear of the framework's pause button wherever it sits. */
  function avoidChrome() {
    const c = chromeRect(root); let padL = "", padB = "", bandR = "", bandL = "";
    if (c) {
      if (c.top > c.h / 2) { if (c.left < c.w / 2) padL = `${c.right + 10}px`; else padB = `${c.h - c.top + 8}px`; }
      else if (c.left > c.w / 2) bandR = `${Math.max(68, c.w - c.left + 8)}px`; else bandL = `${c.right + 8}px`;
    }
    if (botEl.style.paddingLeft !== padL) botEl.style.paddingLeft = padL;
    if (botEl.style.paddingBottom !== padB) botEl.style.paddingBottom = padB;
    if (band.style.paddingRight !== bandR) band.style.paddingRight = bandR;
    if (band.style.paddingLeft !== bandL) band.style.paddingLeft = bandL;
  }
  function updateCamera(dt: number) {
    if ((chromeT -= 1) <= 0) { chromeT = 30; avoidChrome(); }
    const w = ctx.renderer.domElement.clientWidth || innerWidth, hh = ctx.renderer.domElement.clientHeight || innerHeight, asp = w / hh;
    camera.aspect = asp;
    let fov = 50;
    const crowdCam = phase === "ready" || (phase === "result" && outcome === "goal" && phaseT > 1.35) || phase === "done";
    const fishCam = phase === "result" && outcome === "goal" && fishShot === shotIdx && phaseT > 1.1;
    if (fishCam) {
      wantPos.set(0, 5.5 - Math.min(1, phaseT - 1.1) * 0.8, 17); wantLook.set(0, 0.2, 5); fov = 50;
      if (lastCam !== "fish") camCut = true; lastCam = "fish";
    } else if (crowdCam) {
      // the student section: from centre ice, panning slowly along one side's stands
      const side = phase === "ready" ? (shotIdx % 2 ? 1 : -1) : (shotIdx % 2 ? -1 : 1), t = phaseT;
      wantPos.set(side * 6.5, 2.5, 13 - t * 0.6); wantLook.set(side * 17, 2.9, 8 - t * 1.6); fov = 44;
      if (lastCam !== "crowd") camCut = true;
      lastCam = "crowd";
    } else if (phase === "flight" || (phase === "result" && outcome !== "goal")) {
      // broadcast-style low angle from beside the net, looking out across the rink at the far stands
      const sgn = relPos.x > 0 ? -1 : 1;
      wantPos.set(sgn * 3.1, 1.05, 2.6); wantLook.set(-sgn * 0.6, 0.6, 1.2); fov = 46;
      if (phase === "result") { wantPos.lerp(new THREE.Vector3(sgn * 3.6, 1.3, 3.4), clamp(phaseT / 2, 0, 1)); }
      if (lastCam !== "side") camCut = true; lastCam = "side";
    } else if (phase === "result" && outcome === "goal") {
      const sg = tgt.x >= 0 ? 1 : -1; wantPos.set(sg * (2.5 - Math.min(0.5, phaseT * 0.4)), 2.2, 0.9); wantLook.set(-sg * 0.05, 0.75, -0.9); fov = 56;
      if (lastCam !== "net") camCut = true; lastCam = "net";
    } else {
      if (lastCam !== "skate") camCut = true; lastCam = "skate";
      // behind the skater, the net framed ahead
      const z = skz;
      const port = asp < 0.8 ? 1 : 0;
      wantPos.set(skx + 2.0 + port * 0.7, 2.4 + port * 0.5 + Math.max(0, 7 - z) * 0.12, z + 4.2 + z * 0.04); wantLook.set(skx * 0.1 - 0.2, 0.55, Math.min(z - 4, -1) * 0.4);
      fov = 54;
    }
    if (camCut) { camPos.copy(wantPos); camLook.copy(wantLook); camCut = false; }
    else { camPos.x = damp(camPos.x, wantPos.x, 6, dt); camPos.y = damp(camPos.y, wantPos.y, 6, dt); camPos.z = damp(camPos.z, wantPos.z, 6, dt); camLook.x = damp(camLook.x, wantLook.x, 8, dt); camLook.y = damp(camLook.y, wantLook.y, 8, dt); camLook.z = damp(camLook.z, wantLook.z, 8, dt); }
    camera.position.copy(camPos);
    if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake * 0.25; camera.position.y += (Math.random() - 0.5) * shake * 0.2; }
    camera.lookAt(camLook);
    // portrait phones: widen so the posts and some boards stay in frame
    const minH = (lastCam === "crowd" ? 20 : 30) * Math.PI / 180, vfov = Math.max(fov, Math.min(80, (2 * Math.atan(Math.tan(minH) / asp) * 180) / Math.PI));
    camera.fov = vfov; camera.updateProjectionMatrix();
    trail.viewScale = spray.viewScale = hh / (2 * Math.tan((vfov * Math.PI) / 360)); trail.maxSize = spray.maxSize = hh * 0.05;
  }

  // ── per-frame ──
  const fireUp = new THREE.Color("#ffffff"), trailC = new THREE.Color("#bfe3ff");
  newShot();
  function update(dtRaw: number) {
    const real = Math.min(0.05, dtRaw), dt = real * timeScale;
    clock += real; phaseT += real;
    const d = difficulty(goals, shotIdx);
    // aim (keys / stick) + wobble
    if (canAim()) { aim.x += ctx.input.stick.x * 1.3 * real; aim.y += ctx.input.stick.y * 1.0 * real; clampAim(); }
    const wa = d.wob * (charging ? 1 + power * 0.6 : 1); wob.set((Math.sin(clock * 2.3) * 0.6 + Math.sin(clock * 3.7 + 1) * 0.4) * wa, (Math.sin(clock * 2.9 + 2) * 0.6 + Math.sin(clock * 4.3) * 0.4) * wa * 0.8);
    if (chargeSrc === "key" && charging && !ctx.input.keys.has("Space") && !ctx.input.keys.has("KeyJ") && !ctx.input.keys.has("Btn:shoot")) releaseCharge();
    if (charging) power = Math.min(PMAX, power + real / 0.85);

    if (phase === "ready") {
      if (phaseT > 1.3) { phase = "skate"; phaseT = 0; }
    } else if (phase === "skate" || phase === "deke") {
      // skate toward the slot; slows as he gets close
      skVel = damp(skVel, phase === "deke" ? 4.2 : 6.8, 2.5, dt);
      skz -= skVel * dt * clamp((skz - 1.2) / 6, 0.35, 1);
      const prog = clamp((START_Z - skz) / (START_Z - 4), 0, 1);
      skx = lerp(skx0, skx1, prog * prog * (3 - 2 * prog)) + Math.sin(prog * 7) * 0.25 * (1 - prog);
      if (phase === "deke") {
        dekeT += dt; const u = clamp(dekeT / 0.5, 0, 1);
        if (dekeBite) { gPose.gx = damp(gPose.gx, dekeDir * 0.5, 9, dt); gPose.crouch = damp(gPose.crouch, 1, 9, dt); }
        else gPose.gx = damp(gPose.gx, dekeDir * 0.1, 6, dt);
        if (u >= 1) fire(0.6, true);
      } else {
        // goalie tracks the puck and cheats toward where you're aiming
        const want = clamp(d.read * aim.x + skx * 0.06 + preNoise, -0.5, 0.5);
        gPose.gx = damp(gPose.gx, want, 4, dt); gPose.crouch = damp(gPose.crouch, 0, 6, dt);
        gz = damp(gz, skz < 7 ? 0.6 : 0.35, 2, dt);
        if (skz < POKE_Z) { if (charging) { charging = false; } fire(Math.max(0.4, power), false); }
      }
    } else if (phase === "flight") {
      flightT += dt; const u = clamp(flightT / flightDur, 0, 1);
      gPose = poseAt(plan!, flightT);
      if (u >= 1) resolveShot();
    } else if (phase === "result") {
      if (fishShot === shotIdx && phaseT > 1.0 && !fish[0].live) throwFish();
      if (phaseT > (outcome === "goal" ? (fishShot === shotIdx ? 3.8 : 2.6) : 2.1)) {
        if (shotIdx >= SHOTS) { phase = "done"; phaseT = 0; showBanner(`${goals} of ${SHOTS}`, goals >= 7 ? "Lynah is shaking" : goals >= 4 ? "The faithful approve" : "Tough night in net", goals >= 4 ? "red" : "", 2400); if (goals >= 4) ctx.sfx("cheer"); }
        else newShot();
      }
    } else if (phase === "done") {
      if (phaseT > 2.4 && !finished) {
        finished = true;
        ctx.finish({ score: goals, passed: goals >= 3, display: `${goals} of ${SHOTS} goals`, stats: [["Shooting", `${Math.round((goals / SHOTS) * 100)}%`], ["Best streak", `${bestStreak} in a row`], ["Dekes", `${dekesScored} of ${dekesTried} scored`]] });
      }
    }

    // ── skater + puck pose ──
    const deking = phase === "deke" ? Math.sin(clamp(dekeT / 0.5, 0, 1) * Math.PI) : 0;
    skater.root.position.set(skx, 0, skz);
    skater.root.rotation.y = phase === "deke" ? dekeDir * deking * 0.3 : Math.sin(clock * 3) * 0.05;
    skater.emote = phase === "result" && outcome === "goal" ? "cheer" : "";
    skater.anim = phase === "skate" || phase === "deke" || phase === "ready" ? 1 : 0; skater.tick(real * (phase === "ready" ? 0.3 : 0.75), 1);
    const wind = charging ? Math.min(1, power) : 0, follow = phase === "flight" || phase === "result" ? clamp(phaseT * 6, 0, 1) : 0;
    const bladeX = 0.42 + dekeDir * deking * 0.55 - wind * 0.2, bladeZ = -0.75 + wind * 0.35 - follow * 0.3;
    const handP = new THREE.Vector3(0.28, 0.78, -0.08), bladeP = new THREE.Vector3(bladeX, 0.04 + wind * 0.35 + follow * 0.5, bladeZ);
    stick.position.copy(handP).add(bladeP).multiplyScalar(0.5);
    const dir = bladeP.clone().sub(handP); stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()); shaft.scale.y = dir.length() / shaftLen;
    blade.position.set(0.12, -dir.length() / 2, -0.02); blade.rotation.set(0, 0, 0);
    if (phase === "ready" || phase === "skate" || phase === "deke") puck.position.set(skx + bladeX + 0.12, 0.016, skz + bladeZ - 0.12);
    else if (phase === "flight") { const u = clamp(flightT / flightDur, 0, 1); puck.position.lerpVectors(relPos, tgt, u); puck.position.y += Math.sin(u * Math.PI) * 0.06; puck.rotation.x += real * 30; for (let k = 0; k < 6; k++) { const q = clamp(u - (k / 6) * (dt / flightDur), 0, 1); trail.emit(lerp(relPos.x, tgt.x, q), lerp(relPos.y, tgt.y, q) + Math.sin(q * Math.PI) * 0.06, lerp(relPos.z, tgt.z, q), 0, 0, 0, 0.07, 0.3, trailC, 0.55, 0.5); } }
    else if (phase === "result") {
      if (outcome === "goal") { const u = clamp(phaseT / 0.3, 0, 1); after.set(lerp(tgt.x, tgt.x * 0.8, u), lerp(tgt.y, Math.max(0.05, tgt.y * 0.5), u), lerp(0, -0.85, u)); puck.position.copy(after); }
      else { afterV.y -= 9.8 * real; after.addScaledVector(afterV, real); if (after.y < 0.016) { after.y = 0.016; afterV.y *= -0.3; afterV.x *= 0.9; afterV.z *= 0.9; } puck.position.copy(after); if (afterV.lengthSq() === 0) puck.visible = false; }
    }
    if (phase !== "result") puck.visible = true;
    // goalie
    if (phase !== "flight" && phase !== "result") dive = 0;
    gk.apply(gPose, gz, clock, phase === "flight" || phase === "result" ? dive * clamp((flightT - (plan?.rd ?? 0)) * 4, 0, 1) : 0);
    // reticle
    ret.visible = phase === "skate" || phase === "deke";
    ret.position.set(aim.x + wob.x, aim.y + wob.y, 0.05); ret.scale.setScalar(Math.max(1, camera.position.distanceTo(ret.position) / 7) * (1 + (charging ? power * 0.25 : 0)));
    retMat.color.set(charging && power >= SWEET0 && power <= SWEET1 ? "#4fd16a" : "#ff3b2f");
    // HUD meter + buttons
    meter.style.opacity = phase === "skate" || phase === "deke" ? "1" : "0.35";
    needle.style.left = pct(power); fill.style.transform = `scaleX(${power / PMAX})`;
    const inZone = phase === "skate" && !dekeUsed && !charging && skz >= DEKE0 && skz <= DEKE1;
    dekeB.classList.toggle("hot", inZone); dekeB.classList.toggle("off", phase !== "skate" || dekeUsed || charging); shootB.classList.toggle("off", phase !== "skate");
    if (shotIdx >= 1) tip.style.opacity = "0";
    // net ripple
    if (ripple > 0) {
      ripple = Math.max(0, ripple - real * 0.8);
      const bp = goal.back.attributes.position as THREE.BufferAttribute, rest = goal.rest;
      for (let i = 0; i < bp.count; i++) { const x = rest[i * 3], y = rest[i * 3 + 1], z = rest[i * 3 + 2], dd = Math.hypot(x - rippleAt.x, y - rippleAt.y); const k = Math.exp(-dd * 2.2) * Math.sin(dd * 9 - (1 - ripple) * 22) * ripple * 0.35 + Math.exp(-dd * 3) * ripple * 0.3; bp.setXYZ(i, x, y, z - k); }
      bp.needsUpdate = true;
    }
    // goal light + shake + crowd
    if (lightT > 0) { lightT -= real; const on = Math.sin(lightT * 14) > -0.2 ? 1 : 0.35; goalLight.intensity = 28 * on; lensMat.color.set(on > 0.5 ? "#ff3020" : "#a01a10"); glow.visible = on > 0.5; glow.scale.setScalar(1.6 + Math.sin(clock * 20) * 0.2); flashEl.style.opacity = String(on > 0.5 ? Math.min(1, lightT / 2) * 0.8 : 0.1); } else { goalLight.intensity = 0; lensMat.color.set("#5a1410"); glow.visible = false; flashEl.style.opacity = "0"; }
    shake = Math.max(0, shake - real * 0.6);
    const base = phase === "skate" || phase === "deke" ? 0.22 + clamp((START_Z - skz) / START_Z, 0, 1) * 0.25 : phase === "flight" ? 0.5 : 0.15;
    excite = damp(excite, base, excite > base ? 0.55 : 3, real);
    fans.mat.uniforms.time.value = clock; fans.mat.uniforms.excite.value = excite;
    // fish
    for (const f of fish) if (f.live) {
      f.t += real; if (f.t < 0) continue; f.m.visible = true;
      if (f.m.position.y > 0.08 || f.v.y > 0) { f.v.y -= 9.8 * real; f.m.rotation.z += f.spin * real; f.m.rotation.y += f.spin * 0.4 * real; }
      else { f.m.position.y = 0.08; f.v.y = 0; f.v.x *= Math.exp(-1.2 * real); f.v.z *= Math.exp(-1.2 * real); f.m.rotation.z = damp(f.m.rotation.z, 0, 8, real); f.m.rotation.x = Math.PI / 2 * 0 + Math.sin(clock * 18 + f.spin) * 0.25 * Math.max(0, 1 - f.t / 5); }
      f.m.position.addScaledVector(f.v, real);
      const ax = Math.abs(f.m.position.x); if (ax > IX - 0.3 && f.m.position.y < 1.2) { f.m.position.x = Math.sign(f.m.position.x) * (IX - 0.3); f.v.x *= -0.4; }
    }
    trail.update(real); spray.update(real);
    if ((phase === "skate" || phase === "deke") && rand() < 0.5) spray.emit(skx + (rand() - 0.5) * 0.4, 0.03, skz + 0.3, (rand() - 0.5) * 0.6, 0.4 + rand() * 0.4, 0.8, 0.05, 0.4, fireUp, 0.5, 1.2);
    updateCamera(real);
    const pj = (x: number, y: number) => { const v = new THREE.Vector3(x, y, 0).project(camera); return [v.x * 0.5 + 0.5, 0.5 - v.y * 0.5]; };
    qa({ phase, z: skz, power, charging, sweet: [SWEET0, SWEET1], aimX: aim.x, aimY: aim.y, corners: [pj(-0.62, 0.95), pj(0.62, 0.95), pj(-0.62, 0.2), pj(0.62, 0.2)], goals, shot: shotIdx });
  }

  bot = { phase: () => phase, z: () => skz, power: () => power, charging: () => charging, aim: (x, y) => aim.set(x, y), charge: () => beginCharge("ptr"), release: () => releaseCharge(), deke: () => startDeke(), shot: () => shotIdx };

  return {
    scene, camera, update,
    // the first gameplay shot (the student section) is cut to by updateCamera; the opening starts high over the rink
    entry: { settle: () => updateCamera(0), establish: { pos: { x: 0, y: 10, z: 50 }, look: { x: 0, y: 1, z: 6 }, fov: 60 } },
    dispose() {
      off(); bot = null; clearTimeout(bannerT); root.remove(); unstyle(); glow.material.dispose();
      arena.dispose(); fans.dispose(); goal.dispose(); gk.dispose(); // envRT: cached for the next run
      lens.geometry.dispose(); lensMat.dispose(); lensCap.geometry.dispose(); (lensCap.material as THREE.Material).dispose();
      skater.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh || (o as THREE.Sprite).isSprite) { m.geometry?.dispose(); (m.material as THREE.Material)?.dispose(); } });
      helmMat.dispose(); visorMat.dispose(); stickMat.dispose(); tapeMat.dispose(); puck.geometry.dispose(); puckMat.dispose();
      ret.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); retMat.dispose();
      trail.dispose(); spray.dispose(); fishGeos.forEach((g) => g.dispose()); fishMat.dispose();
    },
  };
}

/** Scripted shooter for the dev harness (?auto=1): aims at a corner, dekes now and then, releases in the green. */
let botPlan: { shot: number; x: number; y: number; deke: boolean; at: number; rel: number } | null = null;
export function __bot(_dt: number) {
  if (!bot) return;
  const ph = bot.phase(); if (ph !== "skate") return;
  if (!botPlan || botPlan.shot !== bot.shot()) botPlan = { shot: bot.shot(), x: (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.15), y: Math.random() < 0.5 ? 0.18 : 0.95, deke: Math.random() < 0.3, at: 7 + Math.random() * 4, rel: 0.78 + Math.random() * 0.15 };
  bot.aim(botPlan.x, botPlan.y);
  if (bot.z() < botPlan.at) { if (botPlan.deke) bot.deke(); else if (!bot.charging()) bot.charge(); }
  if (bot.charging() && bot.power() >= botPlan.rel) bot.release();
}

const lynahShootout: Activity = {
  key: "lynah_shootout",
  title: "Lynah Rink Shootout",
  kicker: "LYNAH RINK · HOME ICE SINCE 1957",
  headline: "Ten Shots. One Goalie. Can You Make Lynah Roar?",
  dek: "The student section is on its feet. Skate in, pick a corner, and beat a goalie who gets sharper every time you light the lamp.",
  goal: "Score 3 of 10 shots. Aim at a corner, hold SHOOT and let go while the meter is in the green.",
  controls: [
    { key: "Mouse / drag", does: "Aim at the net" },
    { key: "Hold Space / click / SHOOT", does: "Wind up — release in the green" },
    { key: "F / DEKE", does: "Fake him out (best from the circles in)" },
  ],
  venue: { hotspot: "shootout", fac: "2613" },
  units: "goals",
  higherIsBetter: true,
  minDurationMs: 10000,
  maxScore: 10,
  start,
};
export default lynahShootout;
