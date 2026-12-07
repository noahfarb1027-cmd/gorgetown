/**
 * Exterior activity markers: a soft glowing ring on the ground at each activity's `venue.marker`, plus a floating
 * editorial label card (kicker + serif title). Visible from ~150 m, fades with distance, brightens at night.
 */
import * as THREE from "three";
import type { Activity } from "./types";

export interface Markers {
  update(dt: number, playerPos: THREE.Vector3, night?: number): void;
  nearest(playerPos: THREE.Vector3, radius: number): { activity: Activity; dist: number } | null;
  dispose(): void;
}

const VISIBLE = 150, FADE_START = 110, RING_R = 3.2;

function labelTexture(a: Activity): { tex: THREE.CanvasTexture; aspect: number } {
  const S = 2, w = 360 * S, h = 112 * S;
  const c = document.createElement("canvas"); c.width = w; c.height = h + 22 * S;
  const g = c.getContext("2d")!;
  // card
  g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(4 * S, 6 * S, w - 6 * S, h - 4 * S);
  g.fillStyle = "#f3efe7"; g.fillRect(0, 0, w - 4 * S, h - 6 * S);
  g.fillStyle = "#b31b1b"; g.fillRect(0, 0, w - 4 * S, 4 * S);
  // pointer notch
  g.fillStyle = "#f3efe7"; g.beginPath(); g.moveTo(w / 2 - 12 * S, h - 6 * S); g.lineTo(w / 2, h + 10 * S); g.lineTo(w / 2 + 12 * S, h - 6 * S); g.fill();
  g.fillStyle = "#b31b1b"; g.font = `600 ${13 * S}px "DM Sans", system-ui, sans-serif`; g.textBaseline = "alphabetic";
  const kick = "PLAY · " + (a.units ? a.units.toUpperCase() : "ACTIVITY");
  let x = 18 * S; for (const ch of kick) { g.fillText(ch, x, 32 * S); x += g.measureText(ch).width + 2.4 * S; }
  g.fillStyle = "#1e1f1b";
  let size = 40;
  const title = a.venue.marker?.label || a.title;
  do { g.font = `400 ${size * S}px "Instrument Serif", Georgia, serif`; size -= 2; } while (g.measureText(title).width > w - 40 * S && size > 20);
  g.fillText(title, 18 * S, 80 * S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return { tex, aspect: c.width / c.height };
}

function ringMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(1.0, 0.42, 0.3) } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime, uAlpha; uniform vec3 uColor; varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;                       // 0 centre .. 1 edge
        float ring = smoothstep(0.62, 0.8, r) * (1.0 - smoothstep(0.8, 0.98, r));
        // DECLUTTER: no expanding ripple — the ring idles with a slow, faint breath (uTime is 0 with reduced motion)
        float idle = 0.92 + 0.08 * sin(uTime * 0.8);
        float fill = (1.0 - smoothstep(0.0, 0.8, r)) * 0.12;
        float a = (ring * 0.85 * idle + fill) * uAlpha;
        gl_FragColor = vec4(uColor * a, a);
      }`,
  });
}

export function createMarkers(scene: THREE.Scene, activities: Activity[], terrainHeight: (x: number, z: number) => number): Markers {
  const group = new THREE.Group(); group.name = "activity-markers"; scene.add(group);
  const ringGeo = new THREE.PlaneGeometry(RING_R * 2, RING_R * 2).rotateX(-Math.PI / 2);
  const items = activities.filter((a) => a.venue.marker).map((a, i) => {
    const m = a.venue.marker!, y = terrainHeight(m.x, m.z);
    const mat = ringMaterial();
    const ring = new THREE.Mesh(ringGeo, mat); ring.position.set(m.x, y + 0.12, m.z); ring.renderOrder = 2; ring.frustumCulled = false;
    // lie on the slope (Libe Slope is steep): tilt the ring to the terrain normal
    const e = 1.5, nx = terrainHeight(m.x - e, m.z) - terrainHeight(m.x + e, m.z), nz = terrainHeight(m.x, m.z - e) - terrainHeight(m.x, m.z + e);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 2 * e, nz).normalize());
    const { tex, aspect } = labelTexture(a);
    const smat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
    const sprite = new THREE.Sprite(smat); sprite.center.set(0.5, 0); sprite.renderOrder = 3;
    sprite.position.set(m.x, y + 4.2, m.z);
    const H = 1.35; sprite.scale.set(H * aspect, H, 1);
    group.add(ring, sprite);
    return { a, pos: new THREE.Vector3(m.x, y, m.z), ring, mat, sprite, smat, tex, aspect, phase: i * 1.7 };
  });
  let t = 0;
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  return {
    update(dt, p, night = 0) {
      t += dt;
      for (const it of items) {
        const d = Math.hypot(it.pos.x - p.x, it.pos.z - p.z);
        const vis = d > VISIBLE ? 0 : d < FADE_START ? 1 : 1 - (d - FADE_START) / (VISIBLE - FADE_START);
        it.ring.visible = it.sprite.visible = vis > 0.01;
        if (!it.ring.visible) continue;
        it.mat.uniforms.uTime.value = still ? 0 : t + it.phase;
        it.mat.uniforms.uAlpha.value = vis * (0.75 + night * 0.6);
        // label: grows with distance so it stays legible, hides when you're standing in the ring
        const near = THREE.MathUtils.smoothstep(d, 2.5, 7);
        it.smat.opacity = vis * (0.35 + 0.65 * near);
        const H = 1.35 * THREE.MathUtils.clamp(d / 12, 1, 5.5);
        it.sprite.scale.set(H * it.aspect, H, 1);
        it.sprite.position.y = it.pos.y + 3.6 + (H - 1.35) * 0.4; // DECLUTTER: the label stays still (no bob)
        const k = 1 - night * 0.25; it.smat.color.setRGB(k, k, k);
      }
    },
    nearest(p, radius) {
      let best: { activity: Activity; dist: number } | null = null;
      for (const it of items) { const d = Math.hypot(it.pos.x - p.x, it.pos.z - p.z); if (d <= radius && (!best || d < best.dist)) best = { activity: it.a, dist: d }; }
      return best;
    },
    dispose() {
      scene.remove(group); ringGeo.dispose();
      for (const it of items) { it.mat.dispose(); it.smat.dispose(); it.tex.dispose(); }
    },
  };
}
