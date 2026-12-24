import { Quaternion, Vector3 } from 'three';
import type { Challenge } from '../data/challenges';
import { getPart, type V3 } from '../data/parts';
import { blueprintBounds, clone, components, findPart, partPose, type Blueprint } from './blueprint';
import type { SimEvent } from './events';
import { partOBBs, v3 } from './geom';
import type { MachineInstance } from './machine';
import { DT, toV, type RigidBody } from './physics';
import { emptyInput, Simulation, type Item, type SimInput } from './simulation';

/**
 * One attempt at a challenge: the course, the machine, the cargo and the
 * scoring, all headless. The game renders `trial.sim`; the tests just run it.
 */

/** What a run measured. Everything on the result card comes from here. */
export interface RunStats {
  time: number;
  parts: number;
  /** Best of the run. */
  speed: number;
  height: number;
  /** Furthest forward (+x) the subject got, and where it started. */
  far: number;
  from: number;
  /** Furthest backwards. */
  back: number;
  /** Where the subject is now. */
  x: number;
  y: number;
  /** Cans (or whatever the course set up) knocked off their spot. */
  downed: number;
  props: number;
  cargoAboard: boolean;
  snapped: number;
  /** How long the goal condition has held, for goals that must be held. */
  held: number;
  brownout: boolean;
  flat: boolean;
  tipped: boolean;
}

export type TrialState = 'ready' | 'running' | 'won' | 'over';

/** Which way (+1 / -1) each motor must turn to drive its wheel along +x, keyed by motor uid. */
export function forwardSigns(bp: Blueprint): Map<number, 1 | -1> {
  const out = new Map<number, 1 | -1>();
  for (const c of bp.connections) {
    if (c.kind !== 'driven' || !c.axis) continue;
    // Rolling without slipping: v = -(axis × up) per radian. Rapier's motor turns the other way round.
    const f = new Vector3().crossVectors(v3(c.axis), new Vector3(0, 1, 0)).x;
    if (Math.abs(f) > 0.3) out.set(c.a, f > 0 ? 1 : -1);
  }
  return out;
}

/**
 * The machine as it will really run. In the lab, "Reverse" means "drive
 * backwards", so motors on opposite sides both push the same way by default.
 * (With a remote aboard the machine sorts this out by itself.)
 */
export function readyToRun(bp: Blueprint): Blueprint {
  const out = clone(bp);
  const signs = forwardSigns(out);
  for (const g of components(out)) {
    if (g.some((u) => findPart(out, u)!.def === 'rc_receiver')) continue;
    for (const u of g) {
      const s = signs.get(u);
      if (s === undefined) continue;
      const p = findPart(out, u)!;
      p.settings = { ...p.settings, reverse: (s < 0) !== !!p.settings?.reverse };
    }
  }
  return out;
}

/** Where the cargo rides (machine space): in an upright bucket if there is one, else on top in the middle. */
export function cargoSpot(bp: Blueprint, cargo: string): V3 {
  const shape = getPart(cargo).shapes[0];
  const r = shape.r!;
  const half = shape.kind === 'ball' ? r : shape.halfH!;
  for (const p of bp.parts) {
    if (p.def !== 'bucket') continue;
    const pose = partPose(p);
    const up = new Vector3(0, 1, 0).applyQuaternion(pose.q);
    if (up.y > 0.9) return [pose.p.x, pose.p.y - 0.126 + half + 0.004, pose.p.z];
  }
  const solid = bp.parts.filter((p) => !getPart(p.def).link);
  if (!solid.length) return [0, half + 0.004, 0];
  const bb = blueprintBounds({ ...bp, parts: solid, links: [] });
  const cx = (bb.min.x + bb.max.x) / 2;
  const cz = (bb.min.z + bb.max.z) / 2;
  const boxes = solid.flatMap((p) => partOBBs(getPart(p.def), partPose(p)));
  /** Highest surface under a point, looking straight down. */
  const topAt = (x: number, z: number): number => {
    let top = -Infinity;
    for (const o of boxes) {
      const from = new Vector3(x, 50, z).sub(o.c);
      let t0 = -Infinity;
      let t1 = Infinity;
      for (let i = 0; i < 3; i++) {
        const e = from.dot(o.axes[i]);
        const d = -o.axes[i].y;
        if (Math.abs(d) < 1e-6) {
          if (Math.abs(e) > o.h[i]) t0 = Infinity;
          continue;
        }
        const a = (-o.h[i] - e) / d;
        const b = (o.h[i] - e) / d;
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      }
      if (t0 <= t1 && Number.isFinite(t0)) top = Math.max(top, 50 - t0);
    }
    return top;
  };
  let best: { x: number; y: number; z: number; score: number } | null = null;
  for (let x = bb.min.x; x <= bb.max.x + 1e-6; x += 0.05) {
    for (const z of [cz, cz - 0.1, cz + 0.1]) {
      const rim = [0, 1, 2, 3].map((i) => topAt(x + Math.cos((i * Math.PI) / 2) * r * 0.6, z + Math.sin((i * Math.PI) / 2) * r * 0.6));
      const mid = topAt(x, z);
      const y = Math.max(mid, ...rim);
      if (!Number.isFinite(y)) continue;
      // Flat underneath, near the middle, and not perched on the highest gadget.
      const uneven = rim.reduce((s, h) => s + Math.min(0.3, y - h), 0);
      const score = uneven * 8 + Math.abs(x - cx) + Math.abs(z - cz) * 2 + y * 0.6;
      if (!best || score < best.score) best = { x, y, z, score };
    }
  }
  return best ? [best.x, best.y + half + 0.004, best.z] : [cx, bb.max.y + half + 0.004, cz];
}

/** Machine-space origin in the world: the middle of the build mat, on whatever the mat sits on. */
export function matOrigin(ch: Challenge): V3 {
  return [ch.mat[0], ch.mat[1] + 0.005, ch.mat[2]];
}

export class Trial {
  sim: Simulation;
  machine: MachineInstance | null = null;
  rover: MachineInstance | null = null;
  cargo: Item | null = null;
  props: { item: Item; home: Vector3; down: boolean }[] = [];
  state: TrialState = 'ready';
  stats: RunStats;
  private still = 0;
  private lastPos: Vector3;
  private main: RigidBody | null = null;

  constructor(
    public ch: Challenge,
    bp: Blueprint,
  ) {
    this.sim = new Simulation({ player: false, junk: false, wagon: false, solids: ch.solids });
    for (const s of ch.props ?? []) {
      const item = this.sim.spawnItem(s);
      this.props.push({ item, home: v3(s.pos), down: false });
    }
    const o = matOrigin(ch);
    if (bp.parts.length) {
      const run = readyToRun(bp);
      this.machine = this.sim.addMachine(run, { pos: o, yaw: 0 });
      this.main = this.heaviest(this.machine);
    }
    if (ch.cargo) {
      const c = cargoSpot(bp, ch.cargo);
      this.cargo = this.sim.spawnItem({ part: ch.cargo, pos: [o[0] + c[0], o[1] + c[1], o[2] + c[2]], tag: 'cargo' });
    }
    if (ch.rover) this.rover = this.sim.addMachine(readyToRun(ch.rover.bp()), { pos: ch.rover.pos, yaw: 0 });
    const p = this.subject();
    this.lastPos = p.clone();
    this.stats = {
      time: 0, parts: bp.parts.length, speed: 0, height: p.y, far: p.x, from: p.x, back: p.x, x: p.x, y: p.y,
      downed: 0, props: this.props.length, cargoAboard: !!this.cargo, snapped: 0, held: 0, brownout: false, flat: false, tipped: false,
    };
  }

  private heaviest(m: MachineInstance): RigidBody {
    return m.bodies.reduce((a, b) => (b.rb.mass() > a.rb.mass() ? b : a)).rb;
  }

  /** The thing the goal is about. */
  subject(): Vector3 {
    const s = this.ch.goal.subject;
    if (s === 'prize') return toV(this.sim.itemByTag('prize')!.rb.translation());
    if (s === 'cargo' && this.cargo) return toV(this.cargo.rb.translation());
    if (s === 'rover' && this.rover) return this.rover.center();
    if (this.machine) {
      // A snapped machine is rebuilt with new bodies: pick the main one again.
      if (!this.main || !this.machine.ownsBody(this.main)) this.main = this.heaviest(this.machine);
      return toV(this.main.worldCom());
    }
    return v3(matOrigin(this.ch));
  }

  machineTop(): number {
    let top = -Infinity;
    if (!this.machine) return 0;
    for (const p of this.machine.parts.values()) {
      const pose = this.machine.partWorldPose(p.uid)!;
      for (const o of partOBBs(p.def, pose)) {
        const ext = Math.abs(o.axes[0].y) * o.h[0] + Math.abs(o.axes[1].y) * o.h[1] + Math.abs(o.axes[2].y) * o.h[2];
        top = Math.max(top, o.c.y + ext);
      }
    }
    return top;
  }

  go() {
    if (this.state !== 'ready') return;
    this.state = 'running';
    this.sim.goAll();
    const push = this.ch.shove ?? 0;
    if (push && this.machine && !this.rover) for (const b of this.machine.bodies) b.rb.setLinvel({ x: push, y: 0, z: 0 }, true);
    if (push && this.rover) for (const b of this.rover.bodies) b.rb.setLinvel({ x: push, y: 0, z: 0 }, true);
    if (push && this.cargo) this.cargo.rb.setLinvel({ x: push, y: 0, z: 0 }, true);
    if (this.ch.wind) this.sim.wind.set(...this.ch.wind);
  }

  step(input: SimInput = emptyInput()): SimEvent[] {
    this.soak();
    this.park();
    this.sim.step(input);
    const events = this.sim.drainEvents();
    const s = this.stats;
    const live = this.state === 'running';
    if (live) {
      s.time += DT;
      for (const e of events) {
        if (e.type === 'break' && e.machine === this.machine?.id) s.snapped++;
        if (e.type === 'brownout' && e.machine === this.machine?.id) s.brownout = true;
        if (e.type === 'batteryDead' && e.machine === this.machine?.id) s.flat = true;
      }
    }
    // The last few cans are still falling when the goal is met: keep counting them.
    this.measure(live || (this.state === 'won' && this.ch.goal.kind === 'knock'));
    if (live) this.judge();
    return events;
  }

  /** Over the line, or up at the treehouse: ease everything to a stop there, so the win stays in the picture. */
  private park() {
    const kind = this.ch.goal.kind;
    if (this.state !== 'won' || (kind !== 'reach' && kind !== 'lift')) return;
    const k = 1 - 4 * DT;
    const up = kind === 'lift' ? k : 1;
    const bodies = [...(this.machine?.bodies ?? []), ...(this.rover?.bodies ?? [])].map((b) => b.rb);
    if (this.cargo) bodies.push(this.cargo.rb);
    for (const rb of bodies) {
      const v = rb.linvel();
      rb.setLinvel({ x: v.x * k, y: v.y * up, z: v.z * k }, true);
    }
  }

  /** A pool you aim for is full of water: what lands in it slows right down and stays. */
  private soak() {
    const pool = this.ch.goal.kind === 'land' ? this.ch.solids.find((x) => x.vis === 'c_pool') : undefined;
    const rb = this.cargo?.rb;
    if (!pool || !rb) return;
    const p = rb.translation();
    if (Math.hypot(p.x - pool.pos[0], p.z - pool.pos[2]) > pool.r! || p.y > pool.pos[1] + 0.32) return;
    const v = rb.linvel();
    const k = 1 - 9 * DT;
    rb.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
  }

  private measure(live: boolean) {
    const s = this.stats;
    const p = this.subject();
    const v = p.distanceTo(this.lastPos) / DT;
    this.lastPos.copy(p);
    s.x = p.x;
    s.y = p.y;
    if (!live) return;
    if (v < 60) s.speed += (Math.max(s.speed, v) - s.speed) * 0.15;
    s.height = Math.max(s.height, this.ch.goal.kind === 'stand' ? 0 : p.y);
    s.far = Math.max(s.far, p.x);
    s.back = Math.min(s.back, p.x);
    for (const pr of this.props) {
      const q = pr.item.rb.rotation();
      const up = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w)).y;
      const t = pr.item.rb.translation();
      pr.down = Math.hypot(t.x - pr.home.x, t.y - pr.home.y, t.z - pr.home.z) > 0.12 || up < 0.7;
    }
    s.downed = this.props.filter((x) => x.down).length;
    if (this.machine && (!this.main || !this.machine.ownsBody(this.main))) this.main = this.heaviest(this.machine);
    if (this.cargo && this.main) {
      // Aboard means still riding: near the biggest piece, and not on the ground below it.
      const d = toV(this.cargo.rb.translation()).sub(toV(this.main.worldCom()));
      s.cargoAboard = Math.hypot(d.x, d.z) < 1 && d.y > -0.35;
    }
    if (this.main) {
      const q = this.main.rotation();
      s.tipped = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w)).y < 0.2;
    }
  }

  private judge() {
    const g = this.ch.goal;
    const s = this.stats;
    let ok = false;
    switch (g.kind) {
      case 'reach':
        ok = s.x >= g.x && (g.minY === undefined || s.y >= g.minY) && (!g.withCargo || s.cargoAboard);
        break;
      case 'knock':
        ok = s.downed >= g.count;
        break;
      case 'lift':
        ok = s.y >= g.y && (!g.withCargo || s.cargoAboard);
        break;
      case 'land': {
        const p = this.subject();
        ok = Math.abs(p.x - g.at[0]) < g.half[0] && Math.abs(p.z - g.at[2]) < g.half[2] && p.y < g.at[1] + g.half[1];
        break;
      }
      case 'stand': {
        const top = this.machineTop();
        s.height = s.time < 0.1 ? top : Math.min(s.height, top);
        ok = top >= g.y;
        break;
      }
    }
    s.held = ok ? s.held + DT : g.kind === 'stand' ? s.held : 0;
    if (ok && s.held >= (g.hold ?? 0)) {
      this.state = 'won';
      return;
    }
    if (g.kind === 'stand' && !ok && s.time > 0.3) {
      this.state = 'over';
      return;
    }
    const p = this.subject();
    const moving = this.motion() > 0.06;
    this.still = moving ? 0 : this.still + DT;
    if (s.time >= this.ch.time || p.y < -2 || (this.still > 1.6 && s.time > 2 && !this.ch.remote && !this.waiting())) this.state = 'over';
  }

  /** An egg timer still ticking (or a tower still standing) is not a machine that has stopped. */
  private waiting(): boolean {
    if (this.ch.goal.kind === 'stand') return true;
    const m = this.machine;
    if (!m) return false;
    return m.bp.parts.some((p) => p.def === 'timer' && (p.settings?.delay ?? 3) + 0.5 > this.stats.time);
  }

  /** Fastest thing the goal cares about. */
  private motion(): number {
    let v = 0;
    const m = this.ch.goal.subject === 'rover' ? this.rover : this.machine;
    for (const b of m?.bodies ?? []) v = Math.max(v, toV(b.rb.linvel()).length());
    if (this.cargo) v = Math.max(v, toV(this.cargo.rb.linvel()).length());
    for (const p of this.props) v = Math.max(v, toV(p.item.rb.linvel()).length() * 0.5);
    return v;
  }

  free() {
    this.sim.free();
  }
}

const m1 = (n: number) => `${Math.max(0.1, n).toFixed(1)} m`;

/**
 * One plain sentence about what the run did, for the strip after a miss. It
 * reports, it does not judge, and it points at the first thing worth changing.
 */
export function explain(ch: Challenge, bp: Blueprint, s: RunStats): string {
  const g = ch.goal;
  const has = (t: string) => bp.parts.some((p) => getPart(p.def).behaviors.some((b) => b.type === t));
  const electric = has('motor') || bp.parts.some((p) => getPart(p.def).behaviors.some((b) => b.type === 'thrust' && b.watts));
  const cargo = ch.cargo ? getPart(ch.cargo).name.toLowerCase().replace(/^your |^birthday /, '') : '';
  if (!bp.parts.length) return 'Nothing on the mat yet. Tap a part to start.';
  if (g.kind === 'stand') {
    if (s.time < 0.5) return `${s.height.toFixed(1)} m tall so far. It needs ${g.y} m.`;
    return `The wind had it over after ${s.time.toFixed(1)} seconds.`;
  }
  if (g.kind === 'knock') {
    if (s.downed) return `${s.downed} down, ${g.count - s.downed} more to go.`;
    return `It stopped ${m1((ch.props?.[0]?.pos[0] ?? 0) - s.far)} before the cans.`;
  }
  if (g.subject === 'rover') return s.y < 0.3 ? 'The wagon dropped into the gap.' : s.far < goalX(g) - 1 ? 'The wagon got stuck at the bridge.' : `The wagon stopped ${m1(goalX(g) - s.x)} short.`;
  if (electric && !has('battery')) return 'No battery on board, so nothing woke up.';
  if (has('motor') && !bp.connections.some((c) => c.kind === 'driven')) return 'The motors were spinning with nothing on them.';
  if (g.kind === 'lift') {
    if (!s.cargoAboard) return `The ${cargo} fell off on the way up.`;
    if (!has('buoyancy')) return 'It stayed put. Something has to pull it up.';
    return s.height - 0.1 < 0.4 ? 'Still too heavy to leave the ground.' : `It got to ${m1(s.height)} and stopped.`;
  }
  if (g.kind === 'land') {
    if (g.subject === 'prize') return 'The ball is still out there.';
    if (s.x - s.from < 0.5) return `The ${cargo} barely moved. The arm needs more pull.`;
    return s.x < g.at[0] - g.half[0] ? `The ${cargo} came down ${m1(g.at[0] - g.half[0] - s.x)} short of the pool.` : `The ${cargo} went ${m1(s.x - g.at[0] - g.half[0])} past the pool.`;
  }
  if (g.withCargo && !s.cargoAboard) return `The ${cargo} fell off ${m1(s.far - s.from)} in.`;
  if (s.snapped) return 'Something snapped off along the way.';
  if (s.tipped) return `It flipped over ${m1(s.far - s.from)} in.`;
  if (s.back < s.from - 0.6 && s.far - s.from < 1) return 'It took off backwards. Turn something around.';
  if (s.brownout) return 'The battery could not keep up with all that.';
  if (s.far - s.from < 0.6) {
    const wheels = bp.connections.filter((c) => c.kind === 'axle' || (c.kind === 'driven' && getPart(findPart(bp, c.b)!.def).sockets[0]?.joint === 'axle')).length;
    if (wheels < 3 && !bp.parts.some((p) => p.def === 'skateboard')) return ch.shove ? 'Part of it is dragging on the ground.' : 'Nothing is making it go yet, and part of it is on the ground.';
    return 'It did not get going. Nothing is pushing it.';
  }
  if (g.minY !== undefined && s.far >= g.x) return 'It got there, but down on the ground.';
  return s.time >= ch.time - 0.05 && ch.time < 8 ? `Time ran out with ${m1(g.x - s.far)} to go.` : `It stopped ${m1(g.x - s.far)} short.`;
}
const goalX = (g: Challenge['goal']) => (g.kind === 'reach' ? g.x : 0);
