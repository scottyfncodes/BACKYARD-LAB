import * as THREE from 'three';
import type { Challenge } from '../data/challenges';
import type { SolidDef } from '../data/world';
import { M, mat, woodTexture } from './materials';

/**
 * The course for one challenge: plywood and pallets, a paddling pool, chalk on
 * the grass, a finish line, and the sheet of blueprint paper you build on. Solids are
 * drawn exactly where the physics has them; everything else is only paint.
 */

const LANE = 1.35;

/** Height of the course surface straight under a point of the lane. */
export function surfaceY(solids: SolidDef[], x: number, z = 0): number {
  let top = 0;
  for (const s of solids) {
    if (s.kind !== 'box' || s.vis === 'c_bump' || s.vis === 'c_fence') continue;
    const h = s.half!;
    if (Math.abs(z - s.pos[2]) > h[2]) continue;
    const a = ((s.rot?.[2] ?? 0) * Math.PI) / 180;
    const u = (x - s.pos[0]) / Math.cos(a);
    if (Math.abs(u) > h[0] + 1e-3) continue;
    top = Math.max(top, s.pos[1] + u * Math.sin(a) + h[1] / Math.cos(a));
  }
  return top;
}

function sheet(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const FONT = '900 Npx ui-rounded, "Trebuchet MS", sans-serif';
const font = (px: number) => FONT.replace('N', String(px));

/** A big sheet of blueprint paper, taped down, with an arrow showing which way is GO. */
const blueprint = () =>
  mat('labMat', () => {
    const map = sheet(1024, 640, (g) => {
      g.fillStyle = '#2c6ea6';
      g.fillRect(0, 0, 1024, 640);
      // Ten-centimetre squares, a heavier line every half metre.
      for (let i = 0; i <= 16; i++) {
        g.fillStyle = i % 5 === 3 ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.14)';
        g.fillRect(i * 64 - 1.5, 0, 3, 640);
        if (i <= 10) {
          g.fillStyle = i === 5 ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.14)';
          g.fillRect(0, i * 64 - 1.5, 1024, 3);
        }
      }
      g.strokeStyle = '#f4f8ff';
      g.lineWidth = 6;
      g.strokeRect(22, 22, 980, 596);
      g.fillStyle = '#f4f8ff';
      g.lineCap = g.lineJoin = 'round';
      g.lineWidth = 14;
      g.beginPath();
      g.moveTo(770, 540);
      g.lineTo(940, 540);
      g.moveTo(896, 502);
      g.lineTo(940, 540);
      g.lineTo(896, 578);
      g.stroke();
      g.font = font(68);
      g.textBaseline = 'middle';
      g.textAlign = 'right';
      g.fillText('GO', 744, 544);
      g.fillStyle = 'rgba(242,210,122,0.95)';
      for (const [x, y, r] of [[36, 36, -0.7], [988, 36, 0.7], [36, 604, 0.7], [988, 604, -0.7]]) {
        g.save();
        g.translate(x, y);
        g.rotate(r);
        g.fillRect(-76, -20, 152, 40);
        g.restore();
      }
    });
    return new THREE.MeshStandardMaterial({ map, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 });
  });

const chalk = () => mat('chalk', () => new THREE.MeshBasicMaterial({ color: 0xfffaf0, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
const ply = () => mat('ply', () => new THREE.MeshStandardMaterial({ map: woodTexture('#e2bd84', '#b98a52'), roughness: 0.8 }));
const pallet = () => mat('pallet', () => new THREE.MeshStandardMaterial({ map: woodTexture('#b58c5c', '#7d5a34'), roughness: 0.9 }));
const checker = () =>
  mat('checker', () => {
    const map = sheet(64, 256, (g) => {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 2; x++) {
        g.fillStyle = (x + y) % 2 ? '#2f2418' : '#fff6e3';
        g.fillRect(x * 32, y * 32, 32, 32);
      }
    });
    return new THREE.MeshBasicMaterial({ map, polygonOffset: true, polygonOffsetFactor: -4 });
  });

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function flat(w: number, d: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  return mesh;
}

function label(text: string, bg: string, fg: string, height: number): THREE.Mesh {
  const px = 96;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font(px * 0.62);
  const w = Math.ceil(probe.measureText(text).width + px * 0.7);
  const map = sheet(w, px, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, px);
    g.strokeStyle = '#2f2418';
    g.lineWidth = 8;
    g.strokeRect(4, 4, w - 8, px - 8);
    g.fillStyle = fg;
    g.font = font(px * 0.62);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, px / 2 + 3);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry((height * w) / px, height), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
}

/** String of paper flags between two posts. The flags flutter. */
class Bunting {
  group = new THREE.Group();
  private flags: THREE.Mesh[] = [];
  constructor(a: THREE.Vector3, b: THREE.Vector3, sag: number, post: boolean) {
    const at = (t: number) => a.clone().lerp(b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0));
    const curve = new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map(at));
    this.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.006, 5), M.basic(0x2f2418)));
    const len = a.distanceTo(b);
    const n = Math.max(4, Math.round(len / 0.24));
    const shape = new THREE.Shape([new THREE.Vector2(-0.075, 0), new THREE.Vector2(0.075, 0), new THREE.Vector2(0, -0.17)]);
    const geo = new THREE.ShapeGeometry(shape);
    const colors = [0xe0452f, 0xfff6e3, 0xff8a1a];
    const turn = Math.atan2(-(b.z - a.z), b.x - a.x);
    for (let i = 0; i < n; i++) {
      const c = colors[i % 3];
      const f = new THREE.Mesh(geo, mat(`flag${c}`, () => new THREE.MeshStandardMaterial({ color: c, side: THREE.DoubleSide, roughness: 0.9 })));
      f.position.copy(at((i + 0.5) / n));
      f.rotation.order = 'YXZ';
      f.rotation.y = turn;
      f.castShadow = true;
      this.flags.push(f);
      this.group.add(f);
    }
    if (post) for (const p of [a, b]) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, p.y + 0.08, 8), pallet());
      stick.position.set(p.x, (p.y + 0.08) / 2, p.z);
      stick.castShadow = true;
      this.group.add(stick);
    }
  }
  update(t: number, wind: number) {
    this.flags.forEach((f, i) => (f.rotation.x = Math.sin(t * (2.4 + wind) + i * 0.9) * (0.16 + wind * 0.05) + wind * 0.09));
  }
}

export class Course {
  group = new THREE.Group();
  private bunting: Bunting[] = [];
  private wind: number;

  constructor(private ch: Challenge) {
    this.wind = ch.wind ? Math.hypot(...ch.wind) * 0.6 : 0;
    for (const s of ch.solids) this.dress(s);
    this.buildMat();
    this.lane();
    this.target();
  }

  private dress(s: SolidDef) {
    const [x, y, z] = s.pos;
    if (s.kind === 'cyl') return this.pool(x, z, s.r!, s.h!);
    const [hx, hy, hz] = s.half!;
    if (s.vis === 'c_deck') {
      // A plywood lid on a stack of pallet boards.
      const h = hy * 2;
      const lid = Math.min(0.03, h * 0.4);
      this.group.add(box(hx * 2, lid, hz * 2, ply(), x, h - lid / 2, z));
      const core = box(hx * 2 - 0.06, h - lid, hz * 2 - 0.06, M.matte(0x4a3420), x, (h - lid) / 2, z);
      this.group.add(core);
      const rows = Math.max(1, Math.round((h - lid) / 0.16));
      const step = (h - lid) / rows;
      for (let r = 0; r < rows; r++) {
        const yy = step * (r + 0.5);
        for (const k of [-1, 1]) {
          this.group.add(box(hx * 2, step * 0.72, 0.02, pallet(), x, yy, z + k * (hz - 0.02)));
          this.group.add(box(0.02, step * 0.72, hz * 2 - 0.05, pallet(), x + k * (hx - 0.01), yy, z));
        }
      }
      return;
    }
    if (s.vis === 'c_ramp') {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.z = ((s.rot?.[2] ?? 0) * Math.PI) / 180;
      g.add(box(hx * 2, hy * 2, hz * 2, ply()));
      for (const k of [-1, 1]) g.add(box(hx * 2, 0.07, 0.04, pallet(), 0, -hy - 0.03, k * (hz - 0.08)));
      this.group.add(g);
      // Something to hold the high end up.
      const a = g.rotation.z;
      for (const u of [-0.85, 0, 0.85]) {
        const px = x + u * hx * Math.cos(a);
        const top = y + u * hx * Math.sin(a) - hy - 0.04;
        if (top < 0.12) continue;
        for (const k of [-1, 1]) this.group.add(box(0.07, top, 0.07, pallet(), px, top / 2, z + k * (hz - 0.08)));
        if (top > 0.45) this.group.add(box(0.03, 0.08, hz * 2 - 0.16, pallet(), px, top * 0.55, z));
      }
      return;
    }
    if (s.vis === 'c_bump') {
      const b = box(hx * 2, hy * 2, hz * 2, mat('bumpPaint', () => new THREE.MeshStandardMaterial({ color: 0xf0b429, roughness: 0.7 })), x, y, z);
      b.rotation.z = Math.PI / 4;
      this.group.add(b);
      return;
    }
    // Low garden fence: pickets and a rail.
    const white = M.matte(0xf6f0e2);
    this.group.add(box(0.03, 0.05, hz * 2, white, x, y + hy * 0.35, z), box(0.03, 0.05, hz * 2, white, x, y - hy * 0.4, z));
    const n = Math.round((hz * 2) / 0.14);
    for (let i = 0; i < n; i++) {
      const pz = z - hz + ((i + 0.5) / n) * hz * 2;
      this.group.add(box(0.025, hy * 2, 0.08, white, x - 0.025, y, pz));
    }
  }

  private pool(x: number, z: number, r: number, h: number) {
    const wall = Math.max(0.2, h);
    const blue = mat('poolWall', () => new THREE.MeshStandardMaterial({ color: 0x3fa9e6, roughness: 0.4, side: THREE.DoubleSide }));
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r, r, wall, 40, 1, true), blue);
    ring.position.set(x, wall / 2, z);
    ring.castShadow = ring.receiveShadow = true;
    for (const [y, c] of [[wall, 0xffffff], [wall * 0.45, 0xffd24a]] as const) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 8, 48), M.plastic(c));
      t.rotation.x = Math.PI / 2;
      t.position.set(x, y, z);
      t.castShadow = true;
      this.group.add(t);
    }
    const w = new THREE.Mesh(new THREE.CircleGeometry(r - 0.03, 40), mat('poolWater', () => new THREE.MeshStandardMaterial({ color: 0x6fd0f2, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.88 })));
    w.rotation.x = -Math.PI / 2;
    w.position.set(x, wall * 0.7, z);
    this.group.add(ring, w);
    for (const [k, rr] of [[0.45, 0.012], [0.75, 0.009]]) {
      const ripple = new THREE.Mesh(new THREE.RingGeometry(r * k - rr, r * k + rr, 40), M.basic(0xffffff, 0.45));
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.set(x, wall * 0.7 + 0.004, z);
      this.group.add(ripple);
    }
  }

  private buildMat() {
    const [x, y, z] = this.ch.mat;
    this.group.add(flat(1.6, 1, blueprint(), x, y + 0.006, z));
  }

  /** Chalk: the edges of the lane and a tick every metre from the mat. */
  private lane() {
    const g = this.ch.goal;
    if (g.kind !== 'reach' || !Number.isFinite(g.x)) return;
    const from = Math.min(this.ch.rover?.pos[0] ?? Infinity, this.ch.mat[0]);
    const x0 = from - 1;
    const x1 = g.x + 1.4;
    for (const k of [-1, 1]) this.group.add(flat(x1 - x0, 0.05, chalk(), (x0 + x1) / 2, 0.012, k * LANE));
    for (let m = 1; from + m < g.x - 0.3; m++) {
      const x = from + m;
      this.group.add(flat(0.04, 0.22, chalk(), x, 0.012, LANE - 0.13));
      if (m % 2) continue;
      const map = sheet(96, 96, (c) => {
        c.fillStyle = '#fffaf0';
        c.font = font(72);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText(String(m), 48, 52);
      });
      const n = flat(0.36, 0.36, new THREE.MeshBasicMaterial({ map, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }), x, 0.012, LANE + 0.26);
      // Upright for someone standing behind the mat.
      n.rotation.z = -0.95;
      this.group.add(n);
    }
  }

  private target() {
    const g = this.ch.goal;
    const [mx, my, mz] = this.ch.mat;
    if (g.kind === 'reach' && Number.isFinite(g.x)) {
      const y = surfaceY(this.ch.solids, g.x);
      const z = y > 0.01 ? 1.1 : LANE;
      this.group.add(flat(0.36, z * 2, checker(), g.x + 0.18, y + 0.008, 0));
      const post = y + 1.55;
      this.add(new Bunting(new THREE.Vector3(g.x + 0.18, post, -LANE - 0.05), new THREE.Vector3(g.x + 0.18, post, LANE + 0.05), 0.18, true));
      const sign = label('FINISH', '#fff6e3', '#2f2418', 0.28);
      sign.position.set(g.x + 0.12, post + 0.08, 0);
      sign.rotation.y = -Math.PI / 2;
      this.group.add(sign);
    } else if (g.kind === 'lift' || g.kind === 'stand') {
      // A string of flags at the height to beat, and a painted measuring post.
      const zz = mz - 0.85;
      this.add(new Bunting(new THREE.Vector3(mx - 1.15, my + g.y, zz), new THREE.Vector3(mx + 1.15, my + g.y, zz), 0.02, true));
      const px = mx - 1.15;
      const h = Math.ceil(g.y + 1);
      for (let i = 0; i < h * 2; i++) this.group.add(box(0.1, 0.5, 0.035, i % 2 ? M.matte(0xfff6e3) : M.matte(0xe0452f), px, i * 0.5 + 0.25, zz - 0.03));
      for (let i = 1; i <= h; i++) {
        const t = label(`${i} m`, '#fff6e3', '#2f2418', 0.17);
        t.position.set(px - 0.26, i, zz - 0.01);
        this.group.add(t);
      }
      const sign = label(g.kind === 'lift' ? 'TREEHOUSE' : `${g.y} m`, '#f2d27a', '#2f2418', 0.22);
      sign.position.set(mx + 1.15, my + g.y + 0.22, zz);
      this.group.add(sign);
    } else if (g.kind === 'land' && g.subject === 'prize') {
      const ring = new THREE.Mesh(new THREE.RingGeometry(g.half[0], g.half[0] + 0.07, 48), chalk());
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(g.at[0], 0.013, g.at[2]);
      this.group.add(ring);
    }
  }

  private add(b: Bunting) {
    this.bunting.push(b);
    this.group.add(b.group);
  }

  update(t: number) {
    for (const b of this.bunting) b.update(t, this.wind);
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
  }
}
