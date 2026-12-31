import * as THREE from 'three';
import type { Challenge } from '../data/challenges';
import { nameMachine } from '../game/build';
import { MAX_PHOTO } from '../game/save';
import type { Renderer } from '../render/renderer';
import type { WorldView } from '../render/views';
import type { Blueprint } from '../sim/blueprint';
import type { Trial } from '../sim/trial';

const SIDE = 320;

/** What the kid writes under the picture. */
export function captionFor(ch: Challenge, bp: Blueprint): string {
  if (ch.rover) return 'My Bridge';
  if (ch.goal.kind === 'stand') return 'My Tower';
  return `My ${nameMachine(bp)}`;
}

/** Everything the picture is about: the machine as it is right now, and whatever it was carrying, chasing or holding up. */
function framed(trial: Trial, view: WorldView): THREE.Sphere {
  const box = new THREE.Box3();
  for (const m of [trial.machine, trial.rover]) {
    const g = m && view.machines.get(m.id)?.group;
    if (g) box.expandByObject(g);
  }
  const at = trial.subject();
  if (trial.rover) return new THREE.Sphere(new THREE.Vector3(trial.ch.mat[0], 0.5, 0), 0.95);
  box.expandByPoint(at);
  if (trial.cargo) box.expandByPoint(at.clone().setY(at.y + 0.2));
  const s = box.getBoundingSphere(new THREE.Sphere());
  // Bits that flew across the lawn do not get to shrink the hero.
  if (s.radius > 2.3) s.center.lerp(at, 0.5);
  s.radius = THREE.MathUtils.clamp(s.radius, 0.7, 2.3);
  return s;
}

/**
 * One frame of the real scene, square, from low beside the lane. It is drawn on the
 * game's own canvas in the moment before the ordinary frame covers it again.
 */
export function takePhoto(r: Renderer, trial: Trial, view: WorldView): string | null {
  const s = framed(trial, view);
  const side = Math.min(r.canvas.width, r.canvas.height);
  if (!side) return null;
  const fov = 34;
  const cam = new THREE.PerspectiveCamera(fov, r.canvas.width / r.canvas.height, 0.05, 400);
  // The square in the middle of the canvas sees exactly `fov`, whichever way round the screen is.
  cam.fov = (2 * Math.atan((Math.tan((fov * Math.PI) / 360) * r.canvas.height) / side) * 180) / Math.PI;
  cam.updateProjectionMatrix();
  const yaw = -0.62;
  const pitch = 0.2;
  const dist = (s.radius * 0.94) / Math.sin((fov * Math.PI) / 360);
  cam.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(s.center);
  cam.position.y = Math.max(cam.position.y, 0.3);
  cam.lookAt(s.center);
  r.renderer.render(r.scene, cam);
  const c = document.createElement('canvas');
  c.width = c.height = SIDE;
  c.getContext('2d')!.drawImage(r.canvas, (r.canvas.width - side) / 2, (r.canvas.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  for (const q of [0.82, 0.6]) {
    const src = c.toDataURL('image/jpeg', q);
    if (src.length <= MAX_PHOTO) return src;
  }
  return null;
}
