import * as THREE from 'three';
import type { Renderer } from '../render/renderer';

/** Where the camera wants to be: a point, how much around it must fit, and from where. */
export interface Shot {
  at: THREE.Vector3;
  radius: number;
  yaw: number;
  pitch: number;
}

const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The lab's camera: a tripod that always fits the thing that matters into the
 * part of the screen the buttons leave free, on any phone or window.
 */
export class Rig {
  shot: Shot = { at: new THREE.Vector3(), radius: 1, yaw: -0.75, pitch: 0.42 };
  /** The player's own turn and zoom, on top of the shot. */
  own = { yaw: 0, pitch: 0, zoom: 1 };
  /** How quickly it follows (per second). */
  speed = 5;
  private now: Shot | null = null;
  private free = { top: 0, bottom: 0, right: 0 };
  private shakeAmt = 0;
  private t = 0;

  constructor(private r: Renderer) {}

  /** Pixels covered by the interface. */
  cover(top: number, bottom: number, right = 0) {
    this.free = { top, bottom, right };
  }

  cut() {
    this.now = null;
  }

  shake(a: number) {
    this.shakeAmt = Math.max(this.shakeAmt, a);
  }

  resetOwn() {
    this.own = { yaw: 0, pitch: 0, zoom: 1 };
  }

  get look(): THREE.Vector3 {
    return (this.now ?? this.shot).at;
  }

  /** World size of one screen pixel at a point. */
  pixel(at: THREE.Vector3): number {
    const cam = this.r.camera;
    return (2 * Math.tan((cam.fov * Math.PI) / 360) * at.distanceTo(cam.position)) / window.innerHeight;
  }

  update(dt: number) {
    const cam = this.r.camera;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const s = this.shot;
    if (!this.now) this.now = { at: s.at.clone(), radius: s.radius, yaw: s.yaw, pitch: s.pitch };
    const n = this.now;
    const k = 1 - Math.exp(-dt * this.speed);
    n.at.lerp(s.at, k);
    n.radius += (s.radius - n.radius) * k;
    n.yaw += turn(s.yaw - n.yaw) * k;
    n.pitch += (s.pitch - n.pitch) * k;

    const half = Math.tan((cam.fov * Math.PI) / 360);
    const room = Math.max(0.3, (h - this.free.top - this.free.bottom) / h);
    const angle = Math.min(Math.atan(half * room), Math.atan((half * cam.aspect * (w - this.free.right)) / w));
    const dist = (n.radius / Math.sin(angle)) * this.own.zoom;
    const yaw = n.yaw + this.own.yaw;
    const pitch = THREE.MathUtils.clamp(n.pitch + this.own.pitch, 0.04, 1.4);
    cam.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(n.at);
    cam.position.y = Math.max(cam.position.y, 0.25);
    cam.lookAt(n.at);
    this.t += dt;
    if (this.shakeAmt > 0) {
      const a = this.shakeAmt * this.shakeAmt * 0.09;
      cam.position.x += Math.sin(this.t * 47) * a;
      cam.position.y += Math.sin(this.t * 83 + 1) * a;
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.8);
    }
    cam.setViewOffset(w, h, this.free.right / 2, (this.free.bottom - this.free.top) / 2, w, h);
  }

  leave() {
    this.r.camera.clearViewOffset();
    this.now = null;
  }
}
