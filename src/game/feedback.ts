import * as THREE from 'three';
import type { Audio } from '../audio/audio';
import type { Effects } from '../render/effects';
import type { SimEvent } from '../sim/events';
import { toV } from '../sim/physics';
import type { Simulation } from '../sim/simulation';
import { buzz } from '../ui/dom';

/** What a physical event sounds, looks and feels like. Shared by every mode. */
export interface Feedback {
  audio: Audio;
  fx: Effects;
  camera: THREE.Camera;
  shake(amount: number): void;
}

export function eventFeedback(f: Feedback, e: SimEvent) {
  const A = f.audio;
  switch (e.type) {
    case 'impact': {
      if (e.impulse > 0.35) A.impact(e.mat, e.other, e.impulse, e.pos);
      const ground = e.mat === 'grass' || e.other === 'grass' || e.mat === 'dirt' || e.other === 'dirt';
      if (e.impulse > 2 && ground) f.fx.emit('dust', e.pos.clone().setY(0.05), Math.min(14, Math.floor(e.impulse)), { speed: Math.min(3, e.impulse / 4) });
      if (e.impulse > 3 && (e.mat === 'metal' || e.other === 'metal')) f.fx.emit('spark', e.pos, 8);
      // Hard knocks between anything else get a small puff where they met, so a collision reads even with the sound off.
      else if (e.impulse > 3 && !ground) f.fx.emit('dust', e.pos, Math.min(8, Math.floor(e.impulse / 2)), { speed: 0.8 });
      if (e.impulse > 14) {
        // Something BIG hit: you hear it, you feel it.
        A.play('crash', e.pos, Math.min(1, e.impulse / 40));
        const near = 1 / (1 + f.camera.position.distanceTo(e.pos) * 0.12);
        f.shake(Math.min(0.85, (e.impulse / 45) * near + 0.15));
        f.fx.emit('dust', e.pos.clone().setY(Math.max(0.05, e.pos.y)), 12, { speed: 2 });
        f.fx.emit('chip', e.pos, 8, { color: 0x8a6a44 });
        if (e.impulse > 25) buzz(30);
      }
      break;
    }
    case 'break':
      A.play('break', e.pos);
      f.fx.emit('chip', e.pos, 16);
      f.fx.emit('dust', e.pos, 8);
      f.shake(0.35);
      break;
    case 'snap':
      A.play('snap', e.pos);
      f.fx.emit('chip', e.pos, 6, { color: 0xc9a66b });
      break;
    case 'stick':
      A.play('stick', e.pos);
      break;
    case 'unstick':
      A.play('unstick', e.pos);
      break;
    case 'suck':
      A.play('suck', e.pos);
      break;
    case 'unsnag':
      A.play('snap', e.pos, 0.6);
      f.fx.emit('chip', e.pos, 10, { color: 0x4f8a36 });
      break;
    case 'ignite':
      A.play('ignite', e.pos);
      f.fx.emit('smoke', e.pos, 20, { dir: new THREE.Vector3(0, -1, 0), speed: 2 });
      break;
    case 'click':
      A.play('squeak', e.pos);
      break;
    case 'ding':
      A.play('ding', e.pos);
      break;
    case 'toggle':
      A.play('click', e.pos);
      break;
    case 'live':
      A.play('click', e.pos, 0.6);
      break;
    case 'brownout':
      A.play('brownout', e.pos);
      break;
    case 'batteryDead':
      A.play('brownout', e.pos, 0.5);
      break;
    case 'bounce':
      A.play('boing', e.pos);
      break;
    case 'jump':
      A.play('jump', e.pos, 0.6);
      break;
    case 'land':
      A.play('land', e.pos, Math.min(1, e.speed / 6));
      if (e.speed > 4) f.fx.emit('dust', e.pos, 8);
      break;
    case 'pickup':
      A.play('pickup', e.pos);
      break;
    case 'load':
      A.play('drop', e.pos);
      A.impact('metal', 'wood', 1.2, e.pos);
      break;
    case 'hitch':
      A.play('click', e.pos);
      break;
    case 'drop':
      A.play('drop', e.pos);
      break;
    case 'throw':
      A.play('throw', e.pos);
      break;
  }
}

/** Motors hum, fans whirr, rockets roar: one loop per working part. */
export function machineSounds(f: Feedback, sim: Simulation) {
  for (const m of sim.machines.values()) {
    if (m.state !== 'running') continue;
    for (const p of m.parts.values()) {
      if (!p.active) continue;
      const pos = m.partWorldPose(p.uid)!.p;
      for (const b of p.def.behaviors) {
        const key = `${m.id}:${p.uid}`;
        if (b.type === 'motor') f.audio.loop(key, 'motor', Math.min(1, Math.abs(p.cmd) + 0.2) * p.power, pos);
        if (b.type === 'thrust' && b.watts) f.audio.loop(key, 'fan', p.cmd * p.power, pos);
        if (b.type === 'thrust' && b.burn) f.audio.loop(key, 'rocket', 1, pos);
        if (b.type === 'suction') f.audio.loop(key, 'vacuum', p.power, pos);
        if (b.type === 'winch') f.audio.loop(key, 'winch', p.power, pos);
      }
    }
  }
}

/** Breeze, flames and tyre marks from whatever is running. */
export function machineEffects(f: Feedback, sim: Simulation, dt: number) {
  for (const m of sim.machines.values()) {
    if (m.state !== 'running') continue;
    for (const p of m.parts.values()) {
      if (!p.active) continue;
      const wp = m.partWorldPose(p.uid)!;
      for (const b of p.def.behaviors) {
        if (b.type === 'airflow' && Math.random() < 0.6) {
          const dir = new THREE.Vector3(...b.axis).applyQuaternion(wp.q);
          f.fx.emit('air', new THREE.Vector3(...b.at).applyQuaternion(wp.q).add(wp.p), 1, { dir, speed: p.cmd });
        }
        if (b.type === 'thrust' && b.burn) {
          const dir = new THREE.Vector3(...b.axis).applyQuaternion(wp.q).negate();
          const at = wp.p.clone().addScaledVector(dir, 0.2);
          f.fx.emit('flame', at, 2, { dir, speed: 1 });
          f.fx.emit('smoke', at, 1, { dir, speed: 1 });
        }
        if (b.type === 'suction' && Math.random() < 0.5) {
          const axis = new THREE.Vector3(...b.axis).applyQuaternion(wp.q);
          const nozzle = new THREE.Vector3(...b.at).applyQuaternion(wp.q).add(wp.p);
          const from = nozzle.clone().addScaledVector(axis, 0.6 + Math.random() * 0.8).add(new THREE.Vector3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5));
          f.fx.emit('air', from, 1, { dir: nozzle.clone().sub(from).normalize(), speed: 0.8 });
        }
      }
      // Tire marks from wheels rolling fast on the ground.
      if (p.def.sockets.some((s) => s.joint === 'axle')) {
        const r = p.def.shapes[0].r ?? 0.1;
        if (wp.p.y < r + 0.04) {
          const v = toV(p.body.rb.linvel()).setY(0);
          if (v.length() > 0.8 && Math.random() < dt * 25) f.fx.mark(wp.p, v.normalize());
        }
      }
    }
  }
}
