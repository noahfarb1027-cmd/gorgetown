import * as THREE from "three";
import type { Space } from "./world/types";

/** What the player walks in: the outdoor world or an interior. */
export interface WalkSpace extends Space { clipCamera?(head: THREE.Vector3, cam: THREE.Vector3): void }
import { Avatar } from "./avatar";

const WALK = 3.6, RUN = 7.0, JUMP = 5.4, GRAV = 20; // real human scale (1.75 m)

export class Input {
  keys = new Set<string>();
  joy = new THREE.Vector2(); // -1..1, y forward
  joyRun = false;
  jumpPressed = false;
  yaw = 0;
  pitch = 0.32;
  dist = 5.2;
  private drag: { id: number; x: number; y: number } | null = null;

  constructor(private el: HTMLElement) {
    addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      this.keys.add(e.code);
      if (e.code === "Space") this.jumpPressed = true;
    });
    addEventListener("keyup", (e) => this.keys.delete(e.code));
    addEventListener("blur", () => this.keys.clear());
    el.addEventListener("pointerdown", (e) => {
      if (this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.drag || this.drag.id !== e.pointerId) return;
      this.yaw -= (e.clientX - this.drag.x) * 0.006;
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - this.drag.y) * 0.004, -0.15, 1.25);
      this.drag.x = e.clientX; this.drag.y = e.clientY;
    });
    const end = (e: PointerEvent) => { if (this.drag?.id === e.pointerId) this.drag = null; };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("wheel", (e) => { this.dist = THREE.MathUtils.clamp(this.dist + e.deltaY * 0.01, 3, 40); }, { passive: true });
    this.mountJoystick();
  }

  private mountJoystick() {
    if (!matchMedia("(pointer: coarse)").matches) return;
    const base = document.createElement("div");
    base.className = "joy";
    const knob = document.createElement("div");
    knob.className = "joy-knob";
    base.appendChild(knob);
    document.body.appendChild(base);
    const jump = document.createElement("button");
    jump.className = "jump-btn"; jump.textContent = "⤒";
    jump.addEventListener("pointerdown", (e) => { e.stopPropagation(); this.jumpPressed = true; });
    document.body.appendChild(jump);
    let id = -1;
    const R = 56;
    const set = (e: PointerEvent) => {
      const r = base.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const l = Math.min(R, Math.hypot(dx, dy)), a = Math.atan2(dy, dx);
      knob.style.transform = `translate(${Math.cos(a) * l}px, ${Math.sin(a) * l}px)`;
      this.joy.set((Math.cos(a) * l) / R, (-Math.sin(a) * l) / R);
      this.joyRun = l > R * 0.92;
    };
    base.addEventListener("pointerdown", (e) => { e.stopPropagation(); id = e.pointerId; base.setPointerCapture(id); set(e); });
    base.addEventListener("pointermove", (e) => { if (e.pointerId === id) set(e); });
    const up = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; this.joy.set(0, 0); this.joyRun = false; knob.style.transform = ""; };
    base.addEventListener("pointerup", up);
    base.addEventListener("pointercancel", up);
  }

  move(): { x: number; y: number; run: boolean } {
    let x = 0, y = 0;
    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) y += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) y -= 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) x -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) x += 1;
    if (x || y) {
      const l = Math.hypot(x, y);
      return { x: x / l, y: y / l, run: this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") };
    }
    return { x: this.joy.x, y: this.joy.y, run: this.joyRun };
  }
}

export class Player {
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  ry = 0;
  grounded = true;
  avatar: Avatar;
  frozen = false;
  private camPos = new THREE.Vector3();

  space: WalkSpace;
  constructor(space: WalkSpace, private input: Input, private camera: THREE.PerspectiveCamera, avatar: Avatar) {
    this.avatar = avatar;
    this.space = space;
  }

  spawn(x: number, z: number, y?: number) {
    this.pos.set(x, this.space.floorAt(x, z, y ?? 1e4), z);
    this.camPos.set(x, this.pos.y + 4, z + 8);
  }

  tick(dt: number) {
    const m = this.frozen ? { x: 0, y: 0, run: false } : this.input.move();
    const yaw = this.input.yaw;
    // Camera-relative: forward = -z rotated by yaw.
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = -fz, rz = fx;
    const dx = fx * m.y + rx * m.x, dz = fz * m.y + rz * m.x;
    const mag = Math.min(1, Math.hypot(m.x, m.y));
    const speed = (m.run ? RUN : WALK) * mag;
    const target = new THREE.Vector3(dx, 0, dz).normalize().multiplyScalar(speed);
    const accel = this.grounded ? 14 : 4;
    this.vel.x += (target.x - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (target.z - this.vel.z) * Math.min(1, accel * dt);

    if (this.input.jumpPressed && this.grounded && !this.frozen) { this.vel.y = JUMP; this.grounded = false; }
    this.input.jumpPressed = false;
    this.vel.y -= GRAV * dt;

    this.pos.addScaledVector(this.vel, dt);
    this.space.collide(this.pos, 0.32);
    const floor = this.space.floorAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y <= floor) { this.pos.y = floor; this.vel.y = 0; this.grounded = true; }
    else if (this.pos.y - floor > 0.25) this.grounded = false;
    if (this.grounded && this.pos.y - floor < 0.25) this.pos.y = floor; // stick to slopes

    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (hs > 0.3) {
      const want = Math.atan2(-this.vel.x, -this.vel.z);
      let d = want - this.ry;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.ry += d * Math.min(1, dt * 12);
    }
    this.avatar.anim = !this.grounded ? 3 : hs > 6 ? 2 : hs > 0.4 ? 1 : 0;
    this.avatar.root.position.copy(this.pos);
    this.avatar.root.rotation.y = this.ry;
    this.avatar.tick(dt, hs);

    // Third-person orbit camera with simple terrain clearance.
    // portrait phones: the horizontal view is narrow, so the same distance makes the avatar fill the screen — pull back
    const p = this.input.pitch, d = this.input.dist * (this.camera.aspect < 1 ? 1.4 : 1);
    const want = new THREE.Vector3(
      this.pos.x + Math.sin(yaw) * Math.cos(p) * d,
      this.pos.y + 1.35 + Math.sin(p) * d,
      this.pos.z + Math.cos(yaw) * Math.cos(p) * d,
    );
    const head = new THREE.Vector3(this.pos.x, this.pos.y + 1.35, this.pos.z);
    if (this.space.clipCamera) this.space.clipCamera(head, want);
    else { const g = this.space.floorAt(want.x, want.z, want.y) + 0.4; if (want.y < g) want.y = g; }
    // No room to pull back (wall behind): go first person rather than staring at the back of the head.
    this.avatar.root.visible = want.distanceTo(head) > 1.0;
    this.camPos.lerp(want, Math.min(1, dt * 10));
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.pos.x, this.pos.y + 1.3, this.pos.z);
  }
}
