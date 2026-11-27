import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import * as SunCalc from "suncalc";
import { setNightFactor } from "./materials";

const ITHACA = { lat: 42.447, lon: -76.484 };

export interface Weather {
  tempC: number;
  code: number; // WMO weather code
  windMs: number;
  windDir: number;
  snowing: boolean;
  raining: boolean;
  label: string;
}

const WMO: Record<number, string> = {
  0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Overcast", 45: "Fog", 48: "Fog",
  51: "Drizzle", 53: "Drizzle", 55: "Drizzle", 61: "Rain", 63: "Rain", 65: "Heavy rain",
  71: "Snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Showers", 81: "Showers",
  82: "Heavy showers", 85: "Snow showers", 86: "Snow showers", 95: "Thunderstorm",
};

export async function fetchWeather(): Promise<Weather | null> {
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${ITHACA.lat}&longitude=${ITHACA.lon}&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`;
    const j = await (await fetch(u)).json();
    const c = j.current;
    const code = c.weather_code as number;
    return {
      tempC: c.temperature_2m, code, windMs: c.wind_speed_10m, windDir: c.wind_direction_10m,
      snowing: [71, 73, 75, 77, 85, 86].includes(code),
      raining: [51, 53, 55, 61, 63, 65, 80, 81, 82, 95].includes(code),
      label: WMO[code] ?? "—",
    };
  } catch {
    return null;
  }
}

export class Environment {
  sky = new Sky();
  sun = new THREE.DirectionalLight("#fff4e0", 3);
  hemi = new THREE.HemisphereLight("#cfe4ff", "#5b6b45", 1.1);
  moon = new THREE.DirectionalLight("#9fb4ff", 0);
  sunDir = new THREE.Vector3();
  private snow: THREE.Points | null = null;
  weather: Weather | null = null;
  overcast = 0;

  constructor(private scene: THREE.Scene) {
    this.sky.scale.setScalar(10000);
    this.moon.position.set(-200, 300, 150);
    scene.add(this.sky, this.hemi, this.sun, this.sun.target, this.moon);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -70; s.right = s.top = 70; s.near = 1; s.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.04;
    scene.fog = new THREE.Fog("#c9d6e3", 250, 1400);
    this.update(new Date());
  }

  async loadWeather() {
    this.weather = await fetchWeather();
    if (!this.weather) return;
    this.overcast = [3, 45, 48].includes(this.weather.code) || this.weather.snowing || this.weather.raining ? 1 : this.weather.code === 2 ? 0.4 : 0;
    if (this.weather.snowing) this.makeSnow();
    this.update(new Date());
  }

  /** Real sun position for Ithaca at `date`. Game axes: x east, z south, y up. `?hour=14` overrides for testing. */
  update(date: Date) {
    const ho = new URLSearchParams(location.search).get("hour");
    if (ho !== null) { date = new Date(date); const ny = new Date(date.toLocaleString("en-US", { timeZone: "America/New_York" })); date.setTime(date.getTime() + (Number(ho) - ny.getHours() - ny.getMinutes() / 60) * 3.6e6); }
    const p = SunCalc.getPosition(date, ITHACA.lat, ITHACA.lon);
    // suncalc azimuth: 0 = south, positive toward west.
    const alt = p.altitude, az = p.azimuth;
    this.sunDir.set(-Math.sin(az) * Math.cos(alt), Math.sin(alt), Math.cos(az) * Math.cos(alt));
    const u = this.sky.material.uniforms;
    const vis = Math.max(alt, -0.05);
    u.sunPosition.value.copy(this.sunDir);
    u.turbidity.value = 4 + this.overcast * 10;
    u.rayleigh.value = 1.2 + (1 - Math.min(1, vis * 4)) * 1.5;
    u.mieCoefficient.value = 0.004 + this.overcast * 0.02;
    u.mieDirectionalG.value = 0.85;

    const day = THREE.MathUtils.smoothstep(alt, -0.12, 0.25);
    const golden = THREE.MathUtils.smoothstep(alt, 0.0, 0.06) * (1 - THREE.MathUtils.smoothstep(alt, 0.12, 0.35));
    this.sun.intensity = 3.2 * day * (1 - this.overcast * 0.65);
    this.sun.color.set("#fff4e0").lerp(new THREE.Color("#ffb067"), golden);
    // Night stays playable: cool moonlight + sky fill, warm lit windows do the rest.
    this.hemi.intensity = 1.1 + 0.15 * day;
    this.hemi.color.set("#7d8fc4").lerp(new THREE.Color("#cfe4ff"), day);
    this.hemi.groundColor.set("#3a4560").lerp(new THREE.Color("#5b6b45"), day);
    this.moon.intensity = 1.0 * (1 - day);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.set("#1b2540").lerp(new THREE.Color(this.overcast > 0.5 ? "#b7bec7" : "#c9d6e3"), day);
    if (this.overcast > 0.5) { fog.near = 120; fog.far = 900; }
    setNightFactor(1 - THREE.MathUtils.smoothstep(alt, -0.1, 0.05));
    if (this.weather?.snowing) this.hemi.groundColor.set("#e8eef3");
  }

  /** Keep shadow frustum centered on the player. */
  follow(target: THREE.Vector3) {
    this.sun.position.copy(target).addScaledVector(this.sunDir.y > 0.05 ? this.sunDir : new THREE.Vector3(0, 1, 0), 250);
    this.sun.target.position.copy(target);
  }

  private makeSnow() {
    const n = 6000;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 120, Math.random() * 60, (Math.random() - 0.5) * 120], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.snow = new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 0.18, transparent: true, opacity: 0.9, depthWrite: false }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  tick(dt: number, center: THREE.Vector3) {
    if (!this.snow) return;
    this.snow.position.set(center.x, center.y - 10, center.z);
    const a = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    const wind = (this.weather?.windMs ?? 1) * 0.3;
    for (let i = 0; i < a.count; i++) {
      let y = a.getY(i) - dt * 1.6;
      if (y < 0) y += 60;
      a.setY(i, y);
      a.setX(i, a.getX(i) + Math.sin(i + y * 0.3) * dt * 0.3 + wind * dt * 0.2);
    }
    a.needsUpdate = true;
  }
}
