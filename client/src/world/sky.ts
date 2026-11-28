import * as THREE from "three";
import { SHADOW_LAYER } from "./layers";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import * as SunCalc from "suncalc";
import type { WorldLook } from "./types";

const ITHACA = { lat: 42.447, lon: -76.484 };

export interface Weather {
  tempC: number; code: number; windMs: number; windDir: number; cloud: number; snowDepth: number;
  snowing: boolean; raining: boolean; label: string;
}

const WMO: Record<number, string> = {
  0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Fog", 51: "Drizzle", 53: "Drizzle", 55: "Drizzle",
  61: "Rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain", 71: "Snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains",
  80: "Showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm",
};

export async function fetchWeather(): Promise<Weather | null> {
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${ITHACA.lat}&longitude=${ITHACA.lon}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m,cloud_cover,snow_depth&wind_speed_unit=ms`;
    const c = (await (await fetch(u)).json()).current;
    const code = c.weather_code as number;
    return {
      tempC: c.temperature_2m, code, windMs: c.wind_speed_10m, windDir: c.wind_direction_10m, cloud: (c.cloud_cover ?? 0) / 100, snowDepth: c.snow_depth ?? 0,
      snowing: [71, 73, 75, 77, 85, 86].includes(code), raining: [51, 53, 55, 61, 63, 65, 66, 67, 80, 81, 82, 95].includes(code), label: WMO[code] ?? "—",
    };
  } catch { return null; }
}

/** Season from the real Ithaca calendar. 0 winter, 1 spring, 2 summer, 3 fall colour, 4 late fall. */
export function seasonFor(d: Date): WorldLook["season"] {
  const doy = Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 864e5);
  if (doy < 95 || doy >= 340) return 0; // Dec 6 – Apr 4
  if (doy < 140) return 1; // to May 19
  if (doy < 272) return 2; // to Sep 28
  if (doy < 312) return 3; // to Nov 7
  return 4;
}

const q = () => new URLSearchParams(location.search);

// Story Mode clock override (client/src/story/clock.ts): while set, the game's "now" is the story's date and time
// instead of Ithaca's real clock — sun, season, lamps, campus life and calendar gates all follow it.
let clockOverride: (() => Date) | null = null;
/** Drive gameNow() from `fn` (null = back to the real clock / ?hour= / ?date=). */
export function setClockOverride(fn: (() => Date) | null) { clockOverride = fn; }
export const clockOverridden = () => clockOverride !== null;
let nudged = false;
/** The story clock is time-lapsing: refresh the sun every frame instead of every 0.5 s. */
export function nudgeSky() { nudged = true; }

/** Wall-clock "now", honouring ?hour=15.5 (Ithaca local) and ?date=2026-10-15 for testing. */
export function gameNow(): Date {
  if (clockOverride) return clockOverride();
  let d = new Date();
  const p = q();
  const ds = p.get("date");
  if (ds) { const t = new Date(ds + "T12:00:00-05:00"); if (!isNaN(+t)) d = new Date(t.getTime() + (d.getTime() % 864e5) - 432e5); }
  const ho = p.get("hour");
  if (ho !== null) {
    const ny = new Date(d.toLocaleString("en-US", { timeZone: "America/New_York" }));
    d = new Date(d.getTime() + (Number(ho) - ny.getHours() - ny.getMinutes() / 60) * 36e5);
  }
  return d;
}

export class Environment {
  look: WorldLook = { night: 0, sunDir: new THREE.Vector3(0.3, 0.8, 0.3), snow: 0, wet: 0, season: 4, time: 0 };
  weather: Weather | null = null;
  /** Live (Open-Meteo, ?wx=) weather; `weather` is this unless an override is set. */
  private live: Weather | null = null;
  private wxOverride: Weather | null = null;
  /** Cloud cover actually rendered: eases toward weather.cloud so overrides fade instead of popping. */
  private cloudNow = -1;
  private snowTarget = 0; private wetTarget = 0; private fading = false;
  /** True when the look changed outside the 20 s cadence (overrides, fades): the world re-applies sky + look. */
  dirty = false;
  private dirtyT = 0; private lastBake = 0; private lastTick = 0;
  sun = new THREE.DirectionalLight("#fff3e0", 3);
  moon = new THREE.DirectionalLight("#9db4ff", 0);
  hemi = new THREE.HemisphereLight("#cfe4ff", "#6b6a52", 0.6);
  private sky = new Sky();
  private stars: THREE.Points;
  private dome = new THREE.Group();
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envScene = new THREE.Scene();
  private envSky = new Sky();
  private lastEnvAlt = 99;
  private precip: THREE.Points | null = null;
  private shadowRange: number;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, quality: "high" | "low") {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sky.scale.setScalar(9000);
    this.sky.material.uniforms.uGain = { value: 0.3 };
    this.sky.material.uniforms.uNight = { value: 0 };
    this.sky.material.uniforms.uTwi = { value: 0 };
    this.sky.material.fragmentShader = this.sky.material.fragmentShader
      .replace("uniform float showSunDisc;", "uniform float showSunDisc;\nuniform float uGain;\nuniform float uNight;\nuniform float uTwi;")
      .replace("gl_FragColor = vec4( texColor, 1.0 );", `vec3 nd = normalize( vWorldPosition - cameraPosition );
        float hz = 1.0 - smoothstep( -0.02, 0.45, nd.y );
        vec3 night = mix( vec3( 0.006, 0.010, 0.026 ), vec3( 0.045, 0.055, 0.095 ), hz ) + vec3( 0.05, 0.032, 0.014 ) * pow( hz, 6.0 ); // deep blue + faint town glow at the horizon
        // twilight (sun near the horizon): the analytic sky goes murky olive under tone mapping, so blend toward a
        // painted gradient — deep blue zenith, peach/amber horizon, brightest toward the sun
        float sunSide = max( 0.0, dot( normalize( nd.xz + 1e-5 ), normalize( vSunDirection.xz + 1e-5 ) ) );
        vec3 tw = mix( vec3( 0.10, 0.16, 0.36 ), vec3( 0.62, 0.40, 0.30 ), pow( hz, 2.2 ) ) + vec3( 0.55, 0.26, 0.08 ) * pow( hz, 5.0 ) * pow( sunSide, 3.0 );
        vec3 base = min( texColor * uGain, vec3( 40.0 ) );
        gl_FragColor = vec4( mix( base, tw, uTwi ) + night * uNight * 3.0, 1.0 );`);
    this.sky.material.needsUpdate = true;
    this.dome.add(this.sky);
    // stars
    const n = 2500, sp = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random(), v = Math.random() * 0.98 + 0.02, th = 2 * Math.PI * u, y = v, r = Math.sqrt(1 - y * y);
      sp.set([Math.cos(th) * r * 8000, y * 8000, Math.sin(th) * r * 8000], i * 3);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: "#dfe8ff", size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.renderOrder = -6;
    this.dome.add(this.stars);
    scene.add(this.dome, this.hemi, this.sun, this.sun.target, this.moon, this.moon.target);

    this.shadowRange = quality === "high" ? 150 : 80;
    for (const l of [this.sun, this.moon]) {
      l.castShadow = true;
      l.shadow.mapSize.setScalar(quality === "high" ? 4096 : 2048);
      const c = l.shadow.camera; c.left = c.bottom = -this.shadowRange; c.right = c.top = this.shadowRange; c.near = 10; c.far = 900;
      c.updateProjectionMatrix();
      l.shadow.bias = -0.00025; l.shadow.normalBias = 0.06;
      c.layers.enable(SHADOW_LAYER); // shadow-only stand-ins (see layers.ts)
    }
    this.moon.castShadow = false;
    scene.fog = new THREE.FogExp2("#c9d6e3", 0.00014);
    this.envScene.add(this.envSky); this.envSky.scale.setScalar(1000);
    const groundBounce = new THREE.Mesh(new THREE.SphereGeometry(900, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#4a4d3a", side: THREE.BackSide }));
    groundBounce.name = "bounce"; this.envScene.add(groundBounce);
    this.update(gameNow(), true);
  }

  async loadWeather() {
    const p = q();
    const w = await fetchWeather();
    if (p.get("wx") === "snow" && w) { w.snowing = true; w.snowDepth = 0.1; w.cloud = 1; w.label = "Snow"; }
    if (p.get("wx") === "clear" && w) { w.snowing = w.raining = false; w.cloud = 0.15; w.snowDepth = 0; w.code = 0; w.label = "Clear"; }
    if (p.get("wx") === "rain" && w) { w.raining = true; w.cloud = 1; w.label = "Rain"; }
    this.live = w;
    this.applyWeather(true);
    this.update(gameNow(), true);
  }

  /** Story Mode weather (typical Ithaca climate for the story date); null = live weather again. Fades over a few seconds. */
  setWeatherOverride(w: Weather | null) {
    const was = this.weather;
    this.wxOverride = w;
    if (was === (w ?? this.live)) return;
    this.applyWeather(false);
  }
  get weatherOverridden() { return this.wxOverride !== null; }

  private applyWeather(instant: boolean) {
    const w = (this.weather = this.wxOverride ?? this.live);
    this.snowTarget = w ? Math.min(1, Math.max(w.snowDepth * 12, w.snowing ? 0.35 : 0)) : 0;
    this.wetTarget = w?.raining ? 1 : 0;
    if (instant) { this.look.snow = this.snowTarget; this.look.wet = this.wetTarget; this.cloudNow = w?.cloud ?? 0.25; }
    else this.fading = true;
    const want = w?.snowing ? "snow" : w?.raining ? "rain" : null, have = this.precip ? (this.precip.userData.snow ? "snow" : "rain") : null;
    if (want !== have) {
      if (this.precip) { this.dying.push(this.precip); this.precip = null; }
      if (want) this.makePrecip(want === "snow", !instant);
    }
    this.dirty = true;
  }

  /** Recompute sun/moon/sky for `date`. Game axes: x east, z south, y up. */
  update(date: Date, force = false) {
    const L = this.look;
    L.season = seasonFor(date);
    const sp = SunCalc.getPosition(date, ITHACA.lat, ITHACA.lon);
    // suncalc v2: degrees; azimuth clockwise from north
    const D2R = Math.PI / 180, alt = sp.altitude * D2R, az = sp.azimuth * D2R;
    L.sunDir.set(Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt));
    if (this.cloudNow < 0) this.cloudNow = this.weather?.cloud ?? 0.25;
    const cloud = this.cloudNow;
    const day = THREE.MathUtils.smoothstep(alt, -0.13, 0.09); // light holds until the sun is actually down
    L.night = 1 - THREE.MathUtils.smoothstep(alt, -0.12, 0.03);
    const golden = THREE.MathUtils.smoothstep(alt, -0.02, 0.06) * (1 - THREE.MathUtils.smoothstep(alt, 0.14, 0.36));

    for (const s of [this.sky, this.envSky]) {
      const u = s.material.uniforms;
      u.sunPosition.value.copy(L.sunDir);
      u.turbidity.value = 2.5 + cloud * 9;
      u.rayleigh.value = 1.0 + (1 - Math.min(1, Math.max(alt, 0) * 3)) * 1.8;
      u.mieCoefficient.value = 0.003 + cloud * 0.012;
      u.mieDirectionalG.value = 0.82;
      u.cloudCoverage.value = THREE.MathUtils.clamp(0.12 + cloud * 0.78, 0, 0.95);
      u.cloudDensity.value = 0.35 + cloud * 0.45;
      u.cloudScale.value = 0.00022;
    }
    this.envSky.material.uniforms.showSunDisc.value = 0;
    const direct = 1 - cloud * 0.78;
    this.sun.intensity = 4.6 * day * direct;
    this.sun.color.set("#fff1dc").lerp(new THREE.Color("#ffa45c"), golden);
    this.sun.castShadow = day > 0.05;
    // Moon: simple high moon opposite-ish the sun so nights are readable and shaped.
    const mp = SunCalc.getMoonPosition(date, ITHACA.lat, ITHACA.lon);
    const mAlt = Math.max(mp.altitude * D2R, 0.5), mAz = mp.azimuth * D2R;
    this.moonDir.set(Math.sin(mAz) * Math.cos(mAlt), Math.sin(mAlt), -Math.cos(mAz) * Math.cos(mAlt));
    this.moon.intensity = 1.1 * L.night * (1 - cloud * 0.5);
    this.hemi.intensity = 0.42 + 0.75 * day + cloud * 0.5 * day + 0.45 * golden; // low sun: the bright sky does most of the lighting
    this.hemi.color.set("#5b6ea8").lerp(new THREE.Color("#cfe2ff"), day).lerp(new THREE.Color("#d9dde2"), cloud * day * 0.7);
    this.hemi.color.lerp(new THREE.Color("#ffd6b0"), golden * 0.45 * (1 - cloud));
    this.hemi.groundColor.set("#23283a").lerp(new THREE.Color(L.snow > 0.3 ? "#c9d0d8" : "#6e6a50"), day);

    const fog = this.scene.fog as THREE.FogExp2;
    const fogDay = new THREE.Color("#c4d3e4").lerp(new THREE.Color("#c2c6cb"), cloud).lerp(new THREE.Color("#f0c9a0"), golden * (1 - cloud) * 0.6);
    fog.color.set("#0b1020").lerp(fogDay, day);
    fog.density = 0.00013 + cloud * 0.00010 + (this.weather?.snowing ? 0.0008 : 0) + (this.weather?.raining ? 0.00028 : 0) + ([45, 48].includes(this.weather?.code ?? -1) ? 0.0016 : 0);
    this.scene.background = null;

    this.sky.material.uniforms.uNight.value = L.night * (1 - cloud * 0.4);
    this.sky.material.uniforms.uTwi.value = 0.8 * (1 - cloud * 0.6) * THREE.MathUtils.smoothstep(alt, -0.16, -0.02) * (1 - THREE.MathUtils.smoothstep(alt, 0.06, 0.22));
    (this.stars.material as THREE.PointsMaterial).opacity = L.night * (1 - cloud) * 0.9;

    // re-bake the environment map when the sun moved; at most every 2.5 s while the story clock or a fade is running
    const now = performance.now();
    if (force || (Math.abs(alt - this.lastEnvAlt) > 0.02 && now - this.lastBake > 2500)) { this.lastEnvAlt = alt; this.lastBake = now; this.bakeEnv(day, cloud); }
  }

  private moonDir = new THREE.Vector3(0.3, 0.8, 0.2);

  private bakeEnv(day: number, cloud: number) {
    const bounce = this.envScene.getObjectByName("bounce") as THREE.Mesh;
    (bounce.material as THREE.MeshBasicMaterial).color.set("#0c0e16").lerp(new THREE.Color(this.look.snow > 0.3 ? "#9aa3ad" : "#4d5038"), day);
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.03 + 0.05 * day; // reflections only; diffuse ambient comes from the hemisphere light
    old?.dispose();
  }

  /** Keep sky dome and shadow frustum centred on the viewer. */
  follow(target: THREE.Vector3, camera: THREE.Camera) {
    this.dome.position.copy(camera.position);
    const L = this.look;
    const dir = L.sunDir.y > 0.03 ? L.sunDir : this.moonDir;
    // snap to shadow texels to stop shimmering
    const texel = (this.shadowRange * 2) / this.sun.shadow.mapSize.x * 4;
    const tx = Math.round(target.x / texel) * texel, tz = Math.round(target.z / texel) * texel;
    this.sun.position.set(tx, target.y, tz).addScaledVector(dir, 420);
    this.sun.target.position.set(tx, target.y, tz);
    this.moon.position.set(tx, target.y, tz).addScaledVector(this.moonDir, 420);
    this.moon.target.position.set(tx, target.y, tz);
  }

  private dying: THREE.Points[] = [];
  private makePrecip(snow: boolean, fadeIn = false) {
    if (this.precip) { this.dying.push(this.precip); this.precip = null; }
    const n = snow ? 7000 : 5000, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 110, Math.random() * 55, (Math.random() - 0.5) * 110], i * 3);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const full = snow ? 0.9 : 0.5;
    this.precip = new THREE.Points(g, new THREE.PointsMaterial({ color: snow ? "#ffffff" : "#aab6c4", size: snow ? 0.16 : 0.06, transparent: true, opacity: fadeIn ? 0 : full, depthWrite: false }));
    this.precip.frustumCulled = false; this.precip.userData.snow = snow; this.precip.userData.full = full;
    this.scene.add(this.precip);
  }

  tick(dt: number, center: THREE.Vector3) {
    this.look.time += dt; this.sky.material.uniforms.time.value = this.look.time % 100000; // seconds: the cloud shader's drift/evolve rates are per second — passing ms made the clouds boil ~1000× too fast (visible flashing)
    // weather overrides fade over ~4 s of wall time (snow cover, wet ground, cloud), precipitation fades in/out
    const nowMs = performance.now(), rdt = Math.min(0.5, Math.max(0, (nowMs - (this.lastTick || nowMs)) / 1000)); this.lastTick = nowMs;
    if (this.fading) {
      const k = Math.min(1, rdt * 0.6), L = this.look, tc = this.weather?.cloud ?? 0.25;
      const step = (a: number, b: number) => (Math.abs(b - a) < 0.01 ? b : a + (b - a) * k + Math.sign(b - a) * rdt * 0.08);
      L.snow = Math.min(1, Math.max(0, step(L.snow, this.snowTarget))); L.wet = Math.min(1, Math.max(0, step(L.wet, this.wetTarget))); this.cloudNow = step(this.cloudNow, tc);
      if (L.snow === this.snowTarget && L.wet === this.wetTarget && this.cloudNow === tc) this.fading = false;
    }
    for (let i = this.dying.length - 1; i >= 0; i--) { const d = this.dying[i], m = d.material as THREE.PointsMaterial; m.opacity -= rdt * 0.35; if (m.opacity <= 0) { this.scene.remove(d); d.geometry.dispose(); m.dispose(); this.dying.splice(i, 1); } }
    if (this.precip) { const m = this.precip.material as THREE.PointsMaterial; if (m.opacity < this.precip.userData.full) m.opacity = Math.min(this.precip.userData.full, m.opacity + rdt * 0.3); }
    // the story clock moves the sun continuously: ask the world for a sky + look refresh a few times a second
    if (nudged || ((this.fading || clockOverride) && (this.dirtyT += dt) > 0.5)) { this.dirtyT = 0; this.dirty = true; nudged = false; }
    for (const d of this.dying) this.movePrecip(d, dt, center);
    if (!this.precip) return;
    this.movePrecip(this.precip, dt, center);
  }

  private movePrecip(pts: THREE.Points, dt: number, center: THREE.Vector3) {
    const snow = pts.userData.snow as boolean;
    pts.position.set(center.x, center.y - 8, center.z);
    const a = pts.geometry.attributes.position as THREE.BufferAttribute, arr = a.array as Float32Array;
    const fall = snow ? 1.5 : 16, wind = (this.weather?.windMs ?? 1) * 0.25;
    for (let i = 0; i < a.count; i++) {
      let y = arr[i * 3 + 1] - dt * fall; if (y < 0) y += 55;
      arr[i * 3 + 1] = y; arr[i * 3] += (snow ? Math.sin(i + y * 0.3) * 0.3 : 0) * dt + wind * dt * 0.2;
      if (arr[i * 3] > 55) arr[i * 3] -= 110;
    }
    a.needsUpdate = true;
  }
}
