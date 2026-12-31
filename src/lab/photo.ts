import * as THREE from 'three';
import type { Challenge } from '../data/challenges';
import { nameMachine } from '../game/build';
import { MAX_PHOTO } from '../game/save';
import type { Dog } from '../render/dog';
import type { Renderer } from '../render/renderer';
import type { WorldView } from '../render/views';
import type { Blueprint } from '../sim/blueprint';
import type { RunStats, Trial } from '../sim/trial';

/**
 * The kid takes these, on a cheap film camera, and it shows: low down, crooked, a bit
 * faded, and Biscuit is usually in the way. Nothing here changes the machine or the run.
 */

const SIDE = 360;

/** What the kid calls it. */
export function captionFor(ch: Challenge, bp: Blueprint): string {
  if (ch.rover) return 'My Bridge';
  if (ch.goal.kind === 'stand') return 'My Tower';
  return `My ${nameMachine(bp)}`;
}

/** What the kid writes underneath: what this machine really did, and nothing it did not. */
export function noteFor(ch: Challenge, s: RunStats | null): string {
  if (!s) return 'Just finished it.';
  if (s.snapped) return ch.brag ? 'Bits fell off. Still counts.' : 'Bits fell off. Best one yet.';
  if (ch.brag) return ch.brag;
  const kmh = Math.round(s.speed * 3.6);
  const far = s.far - s.from;
  if (s.height > 2.2) return `It went ${s.height.toFixed(0)} metres UP.`;
  if (s.downed > 5) return `Got ${s.downed} cans.`;
  if (kmh >= 25) return `${kmh} km/h. For real.`;
  if (far > 1.5) return `Went ${far.toFixed(0)} metres on its own.`;
  return s.time < 1 ? 'Here it goes.' : 'It did not go far. I like it anyway.';
}

/** Everything the picture is about: the machine as it is right now, and whatever it was carrying, chasing or holding up. */
export function framed(trial: Trial, view: WorldView): THREE.Sphere {
  const box = new THREE.Box3();
  for (const m of [trial.machine, trial.rover]) {
    const g = m && view.machines.get(m.id)?.group;
    if (g) box.expandByObject(g);
  }
  const at = trial.subject();
  if (trial.rover) return new THREE.Sphere(new THREE.Vector3(trial.ch.mat[0], 0.5, 0), 0.95);
  box.expandByPoint(at);
  if (trial.cargo) box.expandByPoint(at.clone().setY(at.y + 0.2));
  return snug(box, at);
}

export function snug(box: THREE.Box3, at: THREE.Vector3): THREE.Sphere {
  const s = box.getBoundingSphere(new THREE.Sphere());
  // Bits that flew across the lawn do not get to shrink the hero.
  if (s.radius > 2.3) s.center.lerp(at, 0.5);
  s.radius = THREE.MathUtils.clamp(s.radius, 0.6, 2.3);
  return s;
}

/** Is there lawn to sit on here, clear of everything the course is built from? */
function lawn(ch: Challenge, p: THREE.Vector3): boolean {
  const gap = 0.35;
  return ch.solids.every((s) => {
    const [hx, hz] = s.kind === 'box' && s.half ? [s.half[0], s.half[2]] : [s.r ?? 0, s.r ?? 0];
    return Math.abs(p.x - s.pos[0]) > hx + gap || Math.abs(p.z - s.pos[2]) > hz + gap;
  });
}

/** One frame of the real scene, drawn on the game's own canvas in the moment before the ordinary frame covers it again. */
export function takePhoto(r: Renderer, ch: Challenge, s: THREE.Sphere, dog: Dog, luck: () => number = Math.random): string | null {
  const side = Math.min(r.canvas.width, r.canvas.height);
  if (!side) return null;
  const wobble = (n: number) => (luck() * 2 - 1) * n;
  const fov = 42;
  const cam = new THREE.PerspectiveCamera(fov, r.canvas.width / r.canvas.height, 0.05, 400);
  // The square in the middle of the canvas sees exactly `fov`, whichever way round the screen is.
  cam.fov = (2 * Math.atan((Math.tan((fov * Math.PI) / 360) * r.canvas.height) / side) * 180) / Math.PI;
  cam.updateProjectionMatrix();

  // Crouched on the lawn, sometimes in front of it, sometimes chasing after it.
  // A bridge has a bank on either side to look over.
  const yaw = (luck() < 0.5 && !ch.rover ? 0.55 : -0.5) + wobble(0.22);
  const pitch = (ch.rover ? 0.3 : 0.14) + luck() * 0.16;
  const dist = (s.radius * 0.98) / Math.sin((fov * Math.PI) / 360);
  cam.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist).add(s.center);
  cam.position.y = Math.max(cam.position.y, 0.3);
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  cam.lookAt(s.center.clone().addScaledVector(right, wobble(s.radius * 0.12)).setY(s.center.y + Math.min(0.15, s.radius * 0.18) + wobble(s.radius * 0.06)));
  const crooked = (luck() < 0.5 ? -1 : 1) * (0.03 + luck() * 0.075);
  cam.rotateZ(crooked);

  const shoot = () => r.renderer.render(r.scene, cam);
  const away = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  const edge = luck() < 0.5 ? -1 : 1;
  const spot = [edge, -edge]
    .map((k) => s.center.clone().addScaledVector(away, s.radius * 0.5 + 0.55).addScaledVector(right, k * (s.radius * 0.55 + 0.1)).setY(0))
    .find((p) => lawn(ch, p));
  // He looks at the camera when he remembers to.
  if (spot && s.center.y < 1.6) dog.pose(spot, luck() < 0.5 ? cam.position : s.center, shoot);
  else shoot();

  const c = document.createElement('canvas');
  c.width = c.height = SIDE;
  const g = c.getContext('2d')!;
  g.drawImage(r.canvas, (r.canvas.width - side) / 2, (r.canvas.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  develop(g, luck);
  for (const q of [0.82, 0.6, 0.4]) {
    const src = c.toDataURL('image/jpeg', q);
    if (src.length <= MAX_PHOTO) return src;
  }
  return null;
}

/** From a clean render to a print that has been on somebody's wall for a while. */
function develop(g: CanvasRenderingContext2D, luck: () => number) {
  const wash = (mode: GlobalCompositeOperation, fill: string | CanvasGradient, alpha = 1) => {
    g.globalCompositeOperation = mode;
    g.globalAlpha = alpha;
    g.fillStyle = fill;
    g.fillRect(0, 0, SIDE, SIDE);
  };
  // Bright things glow a little: the same picture, tiny, blown up soft and laid back on top.
  const tiny = document.createElement('canvas');
  tiny.width = tiny.height = 24;
  tiny.getContext('2d')!.drawImage(g.canvas, 0, 0, 24, 24);
  g.imageSmoothingEnabled = true;
  g.globalCompositeOperation = 'soft-light';
  g.globalAlpha = 0.25;
  g.drawImage(tiny, 0, 0, SIDE, SIDE);
  // Old film: whites go cream, blacks go brown, greens calm down.
  wash('saturation', '#8a7a60', 0.24);
  wash('screen', '#6b5140', 0.62);
  wash('multiply', '#fff0d2');
  wash('soft-light', '#ffa45c', 0.3);
  const round = g.createRadialGradient(SIDE * 0.5, SIDE * 0.48, SIDE * 0.34, SIDE * 0.5, SIDE * 0.5, SIDE * 0.76);
  round.addColorStop(0, 'rgba(60, 30, 14, 0)');
  round.addColorStop(1, 'rgba(70, 38, 20, 0.34)');
  wash('multiply', round);
  // Now and then the back of the camera was not quite shut.
  if (luck() < 0.3) {
    const x = luck() < 0.5 ? 0 : SIDE;
    const leak = g.createRadialGradient(x, SIDE * luck(), 0, x, SIDE * 0.5, SIDE * 0.55);
    leak.addColorStop(0, 'rgba(255, 128, 48, 0.75)');
    leak.addColorStop(1, 'rgba(255, 90, 30, 0)');
    wash('screen', leak);
  }
  // And now and then there is a thumb.
  if (luck() < 0.08) {
    const left = luck() < 0.5;
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    // Long, close to the lens and hopelessly out of focus, coming in from the bottom corner.
    g.translate(left ? SIDE * 0.04 : SIDE * 0.96, SIDE * 1.04);
    g.rotate(left ? 0.62 : -0.62);
    g.scale(0.52, 1);
    const thumb = g.createRadialGradient(0, 0, SIDE * 0.05, 0, 0, SIDE * 0.36);
    thumb.addColorStop(0, 'rgba(158, 88, 62, 1)');
    thumb.addColorStop(0.6, 'rgba(206, 132, 98, 0.98)');
    thumb.addColorStop(0.8, 'rgba(226, 158, 122, 0.8)');
    thumb.addColorStop(1, 'rgba(226, 158, 122, 0)');
    g.fillStyle = thumb;
    g.fillRect(-SIDE, -SIDE, SIDE * 2, SIDE * 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  const px = g.getImageData(0, 0, SIDE, SIDE);
  for (let i = 0; i < px.data.length; i += 4) {
    const n = (luck() - 0.5) * 15;
    px.data[i] += n;
    px.data[i + 1] += n;
    px.data[i + 2] += n;
  }
  g.putImageData(px, 0, 0);
}
