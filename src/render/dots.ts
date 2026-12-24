import * as THREE from 'three';

function disc(fill: string, ring: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 96;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(48, 48, 34, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 9;
  g.strokeStyle = ring;
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** "It can go here": round markers that stay the same size on screen however far away they are. */
export class Dots {
  at: THREE.Vector3[] = [];
  private pick = 0;
  private pool: THREE.Sprite[] = [];
  private plain = new THREE.SpriteMaterial({ map: disc('#fff6e3', '#2f2418'), depthTest: false, transparent: true, fog: false, toneMapped: false });
  private hot = new THREE.SpriteMaterial({ map: disc('#ff8a1a', '#2f2418'), depthTest: false, transparent: true, fog: false, toneMapped: false });
  private tied: THREE.Sprite;

  constructor(private parent: THREE.Object3D) {
    this.tied = this.sprite();
    this.tied.material = this.hot;
  }

  private sprite(): THREE.Sprite {
    const s = new THREE.Sprite(this.plain);
    s.renderOrder = 10;
    s.visible = false;
    this.parent.add(s);
    return s;
  }

  show(at: THREE.Vector3[], pick = 0, tied: THREE.Vector3 | null = null) {
    this.at = at;
    this.pick = pick;
    while (this.pool.length < at.length) this.pool.push(this.sprite());
    this.pool.forEach((s, i) => {
      s.visible = i < at.length;
      if (s.visible) s.position.copy(at[i]);
    });
    this.tied.visible = !!tied;
    if (tied) this.tied.position.copy(tied);
  }

  update(time: number, pixel: (at: THREE.Vector3) => number, still: boolean) {
    this.at.forEach((at, i) => {
      const s = this.pool[i];
      const on = i === this.pick;
      s.material = on ? this.hot : this.plain;
      s.renderOrder = on ? 11 : 10;
      const beat = still ? 0 : Math.sin(time * 5 - i * 0.5) * 2;
      s.scale.setScalar(pixel(at) * ((on ? 38 : 26) + beat));
    });
    if (this.tied.visible) this.tied.scale.setScalar(pixel(this.tied.position) * 24);
  }
}
