import { Builder, type Blueprint } from '../sim/blueprint';
import type { RunStats } from '../sim/trial';
import type { V3 } from './parts';
import type { SolidDef, SpawnDef } from './world';

/**
 * The List: the kid's summer to-do list, as short engineering challenges.
 * Each one is a course, a box of parts and a goal you can read in one glance.
 * The lane runs along +x; the machine starts on the build mat.
 */
export type Goal = {
  subject: 'machine' | 'cargo' | 'rover' | 'prize';
  /** Seconds the condition must hold. */
  hold?: number;
} & (
  | { kind: 'reach'; x: number; minY?: number; withCargo?: boolean }
  | { kind: 'knock'; count: number }
  | { kind: 'lift'; y: number; withCargo?: boolean }
  | { kind: 'land'; at: V3; half: V3 }
  | { kind: 'stand'; y: number }
);

export interface Star {
  label: string;
  test: (s: RunStats) => boolean;
}

export interface Challenge {
  id: string;
  name: string;
  /** The whole brief. One sentence. */
  ask: string;
  /** First nudge, before "Show me". */
  hint: string;
  /** What you just used, in plain words. Shown once you have done it. */
  learn: { term: string; line: string };
  /** What the kid writes under the photo of the machine that did it. */
  brag?: string;
  /** Middle of the build mat. */
  mat: V3;
  solids: SolidDef[];
  props?: SpawnDef[];
  cargo?: string;
  rover?: { bp: () => Blueprint; pos: V3 };
  wind?: V3;
  /** A push at GO (m/s), for things with no engine. */
  shove?: number;
  /** Building upwards: planks stand on end. */
  up?: boolean;
  /** You drive it. */
  remote?: boolean;
  goal: Goal;
  /** Two extra stars on top of doing it at all. */
  stars: [Star, Star];
  /** Seconds before the run is called. */
  time: number;
  bin: Record<string, number>;
  /** What is already on the mat. */
  start?: (b: Builder) => void;
  /** One good answer: the "Show me" build, and the proof that the challenge works. */
  solve: () => Blueprint;
}

const under = (n: number): Star => ({ label: `${n} parts or fewer`, test: (s) => s.parts <= n });
const within = (t: number): Star => ({ label: `Under ${t} seconds`, test: (s) => s.time < t });
const whole: Star = { label: 'Nothing snaps off', test: (s) => s.snapped === 0 };
const allDown: Star = { label: 'Knock over every can', test: (s) => s.downed === s.props };
const topped = (h: number): Star => ({ label: `${h} m or taller`, test: (s) => s.height >= h });

// ------------------------------------------------------------------ course pieces

const W = 1.1; // half width of the lane

/** A plywood board from one height to another. */
export function ramp(x0: number, y0: number, x1: number, y1: number, half = W, z = 0): SolidDef {
  const t = 0.03;
  const len = Math.hypot(x1 - x0, y1 - y0);
  const a = Math.atan2(y1 - y0, x1 - x0);
  // The top face runs exactly through both points.
  return {
    kind: 'box',
    pos: [(x0 + x1) / 2 + Math.sin(a) * t, (y0 + y1) / 2 - Math.cos(a) * t, z],
    half: [len / 2, t, half],
    rot: [0, 0, (a * 180) / Math.PI],
    mat: 'wood',
    vis: 'c_ramp',
  };
}
export function deck(x0: number, x1: number, y: number, half = W, z = 0): SolidDef {
  return { kind: 'box', pos: [(x0 + x1) / 2, y / 2, z], half: [(x1 - x0) / 2, y / 2, half], mat: 'wood', vis: 'c_deck' };
}
function bump(x: number, h = 0.05): SolidDef {
  return { kind: 'box', pos: [x, 0, 0], half: [h * 0.9, h * 0.9, W], rot: [0, 0, 45], mat: 'wood', vis: 'c_bump' };
}
/** Cans stacked in a wall: rows of n, n-1, ... */
function pyramid(x: number, n: number): SpawnDef[] {
  const out: SpawnDef[] = [];
  for (let row = 0; row < n; row++) {
    for (let i = 0; i < n - row; i++) out.push({ part: 'paint_can', pos: [x, 0.1 + row * 0.201, (i - (n - row - 1) / 2) * 0.185], rotY: (row * 7 + i * 3) * 40, tag: `can${row}${i}` });
  }
  return out;
}

// ------------------------------------------------------------------ machines used more than once

/** A plank with four wheels, long side down the lane. */
export function cart(b: Builder, wheel = 'lawn_wheel', x = 0): number {
  const pl = b.free('plank', x, 0, 90);
  for (const s of [-0.45, 0.45]) {
    b.on(wheel, 'hub', pl, [s, 0, 0.075], [0, 0, 1]);
    b.on(wheel, 'hub', pl, [s, 0, -0.075], [0, 0, -1]);
  }
  return pl;
}
const make = (name: string, f: (b: Builder) => void): Blueprint => {
  const b = new Builder(name);
  f(b);
  return b.bp;
};

/** Two motors on the back wheels, free wheels on the front. */
export function motorCart(b: Builder, wheel = 'lawn_wheel', batteryX = -0.2): number {
  const pl = b.free('plank', 0, 0, 90);
  for (const z of [1, -1]) {
    const m = b.on('motor', 'back', pl, [-0.45, 0, 0.075 * z], [0, 0, z]);
    b.into(wheel, 'hub', m, 'shaft');
    b.on(wheel, 'hub', pl, [0.45, 0, 0.075 * z], [0, 0, z]);
  }
  b.on('battery_small', 'bottom', pl, [batteryX, 0.015, 0], [0, 1, 0]);
  return pl;
}

const BRIDGE = { from: -1, to: 0.25, high: 0.45, low: 0.42 };

export const CHALLENGES: Challenge[] = [
  {
    id: 'downhill',
    name: 'Downhill',
    ask: 'Roll your cart past the finish line.',
    hint: 'It is dragging its nose. Two wheels on the front should do it.',
    learn: { term: 'Rolling', line: 'Wheels swap sliding for rolling, and rolling wastes far less push.' },
    brag: 'No engine. It just went.',
    mat: [-5, 0.9, 0],
    solids: [deck(-6.2, -4, 0.9), ramp(-4, 0.9, -0.8, 0)],
    shove: 1.2,
    goal: { kind: 'reach', subject: 'machine', x: 4.5 },
    stars: [whole, within(3.8)],
    time: 12,
    bin: { lawn_wheel: 2, brick: 2 },
    start: (b) => {
      const pl = b.free('plank', 0, 0, 90);
      b.on('lawn_wheel', 'hub', pl, [-0.45, 0, 0.075], [0, 0, 1]);
      b.on('lawn_wheel', 'hub', pl, [-0.45, 0, -0.075], [0, 0, -1]);
    },
    solve: () => make('Downhill', (b) => void cart(b)),
  },
  {
    id: 'precious',
    name: 'Precious Cargo',
    ask: 'Get the ball over the bumps and past the line. It has to stay on.',
    hint: 'A ball on a flat plank rolls right off. Give it something to sit in.',
    learn: { term: 'Containment', line: 'The cart stops, the ball keeps going. That is inertia, and walls beat it.' },
    brag: 'Did not drop it once.',
    mat: [-5, 1.1, 0],
    solids: [deck(-6.2, -4, 1.1), ramp(-4, 1.1, -0.8, 0), bump(1, 0.04), bump(2.4, 0.04)],
    cargo: 'playground_ball',
    shove: 1.2,
    goal: { kind: 'reach', subject: 'machine', x: 4.5, withCargo: true },
    stars: [under(6), within(4.5)],
    time: 14,
    bin: { bucket: 1, crate: 1, brick: 2, bike_wheel: 4, lawn_wheel: 4 },
    start: (b) => void cart(b),
    solve: () => make('Precious Cargo', (b) => void b.on('bucket', 'bottom', cart(b), [0, 0.015, 0], [0, 1, 0])),
  },
  {
    id: 'strike',
    name: 'Strike',
    ask: 'Knock over at least 12 paint cans.',
    hint: 'A narrow cart makes a narrow hole. Try something wide across the front.',
    learn: { term: 'Momentum', line: 'Heavier and faster both hit harder. Wider hits more of them.' },
    brag: 'Down they all go.',
    mat: [-5, 1.1, 0],
    solids: [deck(-6.2, -4, 1.1), ramp(-4, 1.1, -0.8, 0)],
    props: pyramid(3, 5),
    shove: 1.2,
    goal: { kind: 'knock', subject: 'machine', count: 12 },
    stars: [under(6), allDown],
    time: 12,
    bin: { plank: 2, crate: 1, brick: 3, bucket: 1 },
    start: (b) => void cart(b),
    solve: () =>
      make('Strike', (b) => {
        const k = b.on('crate', 'bottom', cart(b), [0, 0.015, 0], [0, 1, 0]);
        b.on('plank', 'flat', k, [0.25, 0, 0], [1, 0, 0], 90);
      }),
  },
  {
    id: 'plug',
    name: 'Plug It In',
    ask: 'No hill this time. Drive to the finish line.',
    hint: 'Motor on the side of the plank, wheel on the motor, battery anywhere on board.',
    learn: { term: 'Power', line: 'The battery feeds the motor, the motor turns the wheel, the grass does the rest.' },
    brag: 'It drives itself.',
    mat: [-5, 0, 0],
    solids: [],
    goal: { kind: 'reach', subject: 'machine', x: 3 },
    stars: [under(7), within(4)],
    time: 16,
    bin: { motor: 2, lawn_wheel: 2, battery_small: 1 },
    start: (b) => {
      const pl = b.free('plank', 0, 0, 90);
      b.on('lawn_wheel', 'hub', pl, [0.45, 0, 0.075], [0, 0, 1]);
      b.on('lawn_wheel', 'hub', pl, [0.45, 0, -0.075], [0, 0, -1]);
    },
    solve: () => make('Plug It In', (b) => void motorCart(b)),
  },
  {
    id: 'bridge',
    name: 'Mind the Gap',
    ask: 'Build a bridge so the battery wagon can cross.',
    hint: 'Stand a crate in the gap, then lay planks across the top.',
    learn: { term: 'Support', line: 'A plank is strong where something stands under it. Shorter spans, stronger bridge.' },
    brag: 'The wagon made it.',
    mat: [(BRIDGE.from + BRIDGE.to) / 2, 0, 0],
    solids: [deck(-8, -5.6, 1.4), ramp(-5.6, 1.4, -3.2, BRIDGE.high), deck(-3.2, BRIDGE.from, BRIDGE.high), deck(BRIDGE.to, 5.5, BRIDGE.low)],
    rover: {
      pos: [-6.5, 1.405, 0],
      bp: () => make('Battery wagon', (b) => void b.on('battery_car', 'bottom', cart(b), [0, 0.015, 0], [0, 1, 0])),
    },
    shove: 1.2,
    goal: { kind: 'reach', subject: 'rover', x: 2.2 },
    stars: [under(4), within(3.5)],
    time: 14,
    bin: { crate: 2, plank: 3, brick: 3 },
    solve: () =>
      make('Mind the Gap', (b) => {
        const k = b.free('crate');
        for (const z of [0, -0.175, 0.175]) b.on('plank', 'flat', k, [0, 0.2, z], [0, 1, 0], 90);
      }),
  },
  {
    id: 'steps',
    name: 'Up the Steps',
    ask: 'Drive up both steps and past the line.',
    hint: 'Little wheels bump into a step. A big wheel can roll up it.',
    learn: { term: 'Wheel size', line: 'A wheel can only climb a step that is lower than its axle.' },
    brag: 'It climbs stairs. Stairs!',
    mat: [-4, 0, 0],
    solids: [deck(0, 0.8, 0.1), deck(0.8, 6, 0.2)],
    goal: { kind: 'reach', subject: 'machine', x: 3.5, minY: 0.2 },
    stars: [within(4), under(8)],
    time: 16,
    bin: { motor: 4, lawn_wheel: 4, bike_wheel: 4, battery_small: 1, battery_car: 1, brick: 1 },
    start: (b) => void b.free('plank', 0, 0, 90),
    solve: () => make('Up the Steps', (b) => void motorCart(b, 'bike_wheel')),
  },
  {
    id: 'tall',
    name: 'Stand Tall',
    ask: 'Build 2.5 m high and stay standing in the wind for 5 seconds.',
    hint: 'Skinny at the top, heavy at the bottom.',
    learn: { term: 'Centre of gravity', line: 'Weight down low is hard to tip. Big flat sides up high catch the wind.' },
    brag: 'Taller than Dad.',
    mat: [-1, 0, 0],
    solids: [],
    wind: [10, 0, 0],
    up: true,
    goal: { kind: 'stand', subject: 'machine', y: 2.5, hold: 5 },
    stars: [under(5), topped(3.5)],
    time: 12,
    bin: { crate: 3, plank: 3, brick: 4, battery_car: 1 },
    solve: () =>
      make('Stand Tall', (b) => {
        let k = b.free('crate');
        for (const z of [-0.15, 0.15]) b.on('brick', 'flat', k, [-0.15, 0.2, z], [0, 1, 0]);
        k = b.on('plank', 'end', k, [0, 0.2, 0], [0, 1, 0]);
        b.on('plank', 'end', k, [0.6, 0, 0], [1, 0, 0]);
      }),
  },
  {
    id: 'leap',
    name: 'The Leap',
    ask: 'Jump the paddling pool and land on the far side.',
    hint: 'Lay a bottle rocket flat on top, nose pointing at the pool.',
    learn: { term: 'Thrust', line: 'The rocket throws water backwards, and the water throws the cart forwards.' },
    brag: 'It flew. For real.',
    mat: [-5, 0, 0],
    solids: [ramp(-1, 0, 1, 0.55), deck(1, 1.06, 0.55), { kind: 'cyl', pos: [2.15, 0, 0], r: 0.95, h: 0.22, mat: 'plastic', vis: 'c_pool' }, deck(3.2, 7.5, 0.4)],
    goal: { kind: 'reach', subject: 'machine', x: 4, minY: 0.4 },
    stars: [within(1.6), whole],
    time: 14,
    bin: { bottle_rocket: 4, brick: 2, bike_wheel: 2, motor: 2, battery_small: 1 },
    start: (b) => void cart(b),
    solve: () => make('The Leap', (b) => void rocket(b, cart(b), -0.1)),
  },
  {
    id: 'wind',
    name: 'Fan Mail',
    ask: 'The motors are all busy. Get to the finish with a fan.',
    hint: 'The fan blows one way and pushes the other. Point the breeze behind you.',
    learn: { term: 'Reaction', line: 'Push the air back and it pushes you forward. Every push has a partner.' },
    brag: 'It runs on its own wind.',
    mat: [-5, 0, 0],
    solids: [],
    goal: { kind: 'reach', subject: 'machine', x: 5 },
    stars: [within(3.4), under(7)],
    time: 16,
    bin: { plank: 2, lawn_wheel: 4, skateboard: 1, box_fan: 2, battery_small: 1, brick: 1 },
    solve: () =>
      make('Fan Mail', (b) => {
        const pl = cart(b);
        b.on('box_fan', 'bottom', pl, [-0.1, 0.015, 0], [0, 1, 0], 270);
        b.on('battery_small', 'bottom', pl, [0.3, 0.015, 0], [0, 1, 0]);
      }),
  },
  {
    id: 'balloons',
    name: 'Cake Delivery',
    ask: 'Float the cake up to the treehouse, 2.5 m high.',
    hint: 'Each bunch lifts about a third of a kilo. Put the cake in something light.',
    learn: { term: 'Buoyancy', line: 'Balloons go up when they lift more than everything hanging off them weighs.' },
    brag: 'The cake flew. The cake!',
    mat: [-1, 0, 0],
    solids: [],
    cargo: 'cake',
    goal: { kind: 'lift', subject: 'cargo', y: 2.5, withCargo: true },
    stars: [under(8), within(2.4)],
    time: 16,
    bin: { bucket: 1, crate: 1, plank: 1, balloons: 9 },
    solve: () =>
      make('Cake Delivery', (b) => {
        const k = b.free('bucket');
        for (let i = 0; i < 8; i++) {
          const a = i * 2.4;
          const lean = 0.35 * Math.sqrt(i / 8);
          b.on('balloons', 'string', k, [Math.sin(a) * 0.14, 0.15, Math.cos(a) * 0.14], [Math.sin(a) * lean, 1, Math.cos(a) * lean]);
        }
      }),
  },
  {
    id: 'fetch',
    name: 'Fetch',
    ask: 'Drive out, grab the ball and bring it back to the mat.',
    hint: 'The remote brain lets you steer. A wad of tape on the nose does the grabbing.',
    learn: { term: 'Steering', line: 'Spin one side faster than the other and you turn. Tanks do it too.' },
    brag: 'Beats Biscuit at fetch.',
    mat: [-4, 0, 0],
    solids: [],
    props: [{ part: 'playground_ball', pos: [3, 0.12, 1.2], tag: 'prize' }],
    remote: true,
    goal: { kind: 'land', subject: 'prize', at: [-4, 0, 0], half: [1.1, 1, 1.1] },
    stars: [within(25), under(10)],
    time: 90,
    bin: { rc_receiver: 1, duct_tape: 2, motor: 2, lawn_wheel: 4, battery_small: 1, bucket: 1, plank: 2 },
    start: (b) => void b.free('plank', 0, 0, 90),
    solve: () =>
      make('Fetch', (b) => {
        const pl = motorCart(b);
        b.on('rc_receiver', 'bottom', pl, [0.2, 0.015, 0], [0, 1, 0], 90);
        b.on('duct_tape', 'back', pl, [0.6, 0, 0], [1, 0, 0]);
      }),
  },
  {
    id: 'splash',
    name: 'Splash',
    ask: 'Fling the ball over the fence and into the pool.',
    hint: 'Bungees pull one end of the arm down, so the other end flies up. More bungees, more fling.',
    learn: { term: 'Stored energy', line: 'Stretching a bungee saves up your effort. Letting go spends it all at once.' },
    brag: 'Straight in the pool.',
    mat: [-4, 0, 0],
    solids: [
      { kind: 'box', pos: [-3.05, 0.25, 0], half: [0.04, 0.25, 1.4], mat: 'wood', vis: 'c_fence' },
      { kind: 'cyl', pos: [-1.6, 0, 0], r: 1.15, h: 0.06, mat: 'dirt', vis: 'c_pool' },
    ],
    cargo: 'playground_ball',
    goal: { kind: 'land', subject: 'cargo', at: [-1.6, 0, 0], half: [1.05, 0.25, 1.05] },
    stars: [under(6), { label: 'Right in the middle', test: (s) => Math.abs(s.x + 1.6) < 0.45 }],
    time: 8,
    bin: { bungee: 4, spring: 1, brick: 2 },
    start: (b) => {
      const k1 = b.free('crate');
      const k2 = b.on('crate', 'bottom', k1, [0, 0.2, 0], [0, 1, 0]);
      const h = b.on('hinge', 'base', k2, [0, 0.2, 0], [0, 1, 0]);
      const arm = b.into('plank', 'flat', h, 'swing', 90);
      b.on('bucket', 'bottom', arm, [-0.45, 0.015, 0], [0, 1, 0]);
    },
    solve: () => {
      const b = new Builder('Splash');
      CHALLENGES.find((c) => c.id === 'splash')!.start!(b);
      const [k1, , , arm] = b.bp.parts.map((p) => p.uid);
      for (const z of [-0.05, 0, 0.05]) b.link('bungee', arm, [0.5, 0.015, z], k1, [0.25, -0.15, z * 2]);
      return b.bp;
    },
  },
  {
    id: 'dash',
    name: 'Five Second Dash',
    ask: 'Cross the whole yard in under 5 seconds.',
    hint: 'Same motor, bigger wheel: every turn covers more ground.',
    learn: { term: 'Gearing', line: 'Big wheels trade pushing power for speed. So do the high gears on a bike.' },
    brag: 'Nobody could keep up.',
    mat: [-5, 0, 0],
    solids: [],
    goal: { kind: 'reach', subject: 'machine', x: 10 },
    stars: [within(4), within(2.5)],
    time: 5,
    bin: { motor: 4, lawn_wheel: 4, bike_wheel: 4, battery_small: 2, battery_car: 1, bottle_rocket: 2, plank: 1, brick: 1 },
    solve: () => make('Five Second Dash', (b) => void motorCart(b, 'bike_wheel')),
  },
  {
    id: 'express',
    name: 'Cake Express',
    ask: 'Over the bumps, up the step, up the ramp. Do not lose the cake.',
    hint: 'Everything you know: big wheels, two motors, and a bucket for the cake.',
    learn: { term: 'Engineering', line: 'Build it, break it, change one thing, go again. That is the whole job.' },
    brag: 'The cake is fine.',
    mat: [-5, 0, 0],
    solids: [bump(-2.8, 0.045), bump(-1.9, 0.045), deck(-0.6, 0.8, 0.1), ramp(0.8, 0.1, 3.2, 0.9), deck(3.2, 8, 0.9)],
    cargo: 'cake',
    goal: { kind: 'reach', subject: 'machine', x: 5, minY: 0.8, withCargo: true },
    stars: [whole, within(5)],
    time: 25,
    bin: {
      plank: 2, crate: 1, bucket: 1, brick: 2, motor: 4, lawn_wheel: 4, bike_wheel: 4, battery_small: 2, battery_car: 1,
      box_fan: 1, bottle_rocket: 2, duct_tape: 1, balloons: 3,
    },
    solve: () => make('Cake Express', (b) => void b.on('bucket', 'bottom', motorCart(b, 'bike_wheel', -0.35), [0, 0.015, 0], [0, 1, 0])),
  },
];

/** A bottle rocket lying on a cart's plank, nose down the lane. */
function rocket(b: Builder, plank: number, x: number, z = 0): number {
  return b.on('bottle_rocket', 'side', plank, [x, 0.015, z], [0, 1, 0], 90);
}
