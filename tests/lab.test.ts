import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { cart, CHALLENGES, type Challenge } from '../src/data/challenges';
import { getPart } from '../src/data/parts';
import { fitsAt, place, seatOf, spots, tiePoints, turn, turnable, twinOf } from '../src/lab/fit';
import { planSvg } from '../src/lab/plan';
import { matchBuild, nextStep, startBuild } from '../src/lab/steps';
import { addLink, Builder, blueprintBounds, clone, detach, findPart, liftOntoBench, newBlueprint, partPose, restOnBench, type Blueprint } from '../src/sim/blueprint';
import { initPhysics } from '../src/sim/physics';
import { emptyInput } from '../src/sim/simulation';
import { cargoSpot, explain, readyToRun, Trial, type RunStats } from '../src/sim/trial';
import { steerTo } from './helpers';

beforeAll(() => initPhysics());

const MAT = { mat: { x: 0.6, z: 0.3 } };
const startOf = (ch: Challenge): Blueprint => {
  const b = new Builder();
  ch.start?.(b);
  liftOntoBench(b.bp);
  return b.bp;
};
function attempt(ch: Challenge, bp: Blueprint): { state: string; stats: RunStats } {
  liftOntoBench(bp);
  const t = new Trial(ch, bp);
  t.go();
  while (t.state === 'running') {
    if (ch.remote) {
      // A steady hand on the stick: out to the ball, then home.
      const rx = bp.parts.find((p) => p.def === 'rc_receiver');
      const ball = t.props[0].item.rb.translation();
      const target = t.machine!.grabs.length ? new Vector3(ch.mat[0] - 0.6, 0, 0) : new Vector3(ball.x, 0, ball.z);
      t.step(rx ? steerTo(t.machine!, rx.uid, target, 0.8) : undefined);
    } else t.step();
  }
  // Let the last cans finish falling.
  for (let i = 0; i < 120; i++) t.step();
  const out = { state: t.state, stats: { ...t.stats } };
  t.free();
  return out;
}
/** Tap parts in the tray, always taking the first spot offered. `*` = both sides. */
function tap(ch: Challenge, taps: string[]): Blueprint {
  const bp = startOf(ch);
  const o = { ...MAT, up: ch.up };
  for (const t of taps) {
    const def = t.replace('*', '');
    const s = spots(bp, def, o)[0];
    expect(s, `a spot for ${def}`).toBeTruthy();
    place(bp, s, o, t.endsWith('*'));
  }
  return bp;
}

describe('the list', () => {
  it('has unique ids, and copy without em dashes', () => {
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(CHALLENGES.length);
    for (const c of CHALLENGES) expect([c.name, c.ask, c.hint, c.learn.term, c.learn.line, ...c.stars.map((s) => s.label)].join(' ')).not.toMatch(/[—–]/);
  });

  for (const ch of CHALLENGES) {
    describe(ch.id, () => {
      it('is not already solved by what is on the mat', () => {
        const r = attempt(ch, startOf(ch));
        expect(r.state).toBe('over');
        expect(explain(ch, startOf(ch), r.stats)).toMatch(/\.$/);
      });
      it('is solved by its own answer, built from its own parts', () => {
        const bp = ch.solve();
        const spare: Record<string, number> = { ...ch.bin };
        for (const p of startOf(ch).parts) spare[p.def] = (spare[p.def] ?? 0) + 1;
        for (const p of bp.parts) spare[p.def] = (spare[p.def] ?? 0) - 1;
        expect(Object.entries(spare).filter(([, n]) => n < 0)).toEqual([]);
        expect(attempt(ch, bp).state).toBe('won');
      });
    });
  }

  // The first spot offered should be a good one: these are the taps a kid would try first.
  const TAPS: Record<string, string[]> = {
    downhill: ['lawn_wheel*'],
    precious: ['bucket'],
    strike: ['plank'],
    plug: ['motor*', 'lawn_wheel*', 'battery_small'],
    bridge: ['crate', 'plank', 'plank', 'plank'],
    steps: ['motor*', 'bike_wheel*', 'bike_wheel*', 'battery_small'],
    tall: ['crate', 'brick', 'brick', 'plank', 'plank'],
    leap: ['bottle_rocket'],
    wind: ['plank', 'lawn_wheel*', 'lawn_wheel*', 'box_fan', 'battery_small'],
    balloons: ['bucket', ...Array<string>(8).fill('balloons')],
    fetch: ['motor*', 'lawn_wheel*', 'lawn_wheel*', 'battery_small', 'rc_receiver', 'duct_tape'],
    dash: ['plank', 'motor*', 'bike_wheel*', 'bike_wheel*', 'battery_small'],
    express: ['plank', 'motor*', 'bike_wheel*', 'bike_wheel*', 'battery_small', 'bucket'],
  };
  for (const [id, taps] of Object.entries(TAPS)) {
    it(`${id}: taking the suggested spots works`, () => {
      const ch = CHALLENGES.find((c) => c.id === id)!;
      expect(attempt(ch, tap(ch, taps)).state).toBe('won');
    });
  }

  it('every extra star can be earned', () => {
    const of = (id: string, taps: string[]) => {
      const ch = CHALLENGES.find((c) => c.id === id)!;
      const r = attempt(ch, tap(ch, taps));
      return r.state === 'won' ? ch.stars.map((s) => s.test(r.stats)) : [false, false];
    };
    const both = (...runs: boolean[][]) => [runs.some((r) => r[0]), runs.some((r) => r[1])];
    const all = [true, true];
    expect(both(of('downhill', ['lawn_wheel*', 'brick', 'brick']))).toEqual(all);
    expect(both(of('strike', ['plank']))).toEqual(all);
    expect(both(of('plug', ['motor*', 'lawn_wheel*', 'battery_small']), of('plug', ['motor', 'lawn_wheel', 'lawn_wheel', 'battery_small']))).toEqual(all);
    expect(both(of('bridge', ['crate', 'plank', 'plank', 'plank']))).toEqual(all);
    expect(both(of('steps', ['motor*', 'bike_wheel*', 'bike_wheel*', 'battery_small']))).toEqual(all);
    expect(both(of('tall', ['crate', 'brick', 'brick', 'plank', 'plank']), of('tall', ['crate', 'brick', 'brick', 'plank', 'plank', 'plank']))).toEqual(all);
    expect(both(of('leap', ['bottle_rocket']))).toEqual(all);
    expect(both(of('wind', ['skateboard', 'box_fan', 'battery_small']))).toEqual(all);
    expect(both(of('balloons', ['bucket', ...Array<string>(7).fill('balloons')]), of('balloons', ['bucket', ...Array<string>(9).fill('balloons')]))).toEqual(all);
    expect(both(of('dash', ['plank', 'motor*', 'bike_wheel*', 'bike_wheel*', 'battery_small', 'bottle_rocket', 'bottle_rocket']))).toEqual(all);
    expect(both(of('express', ['plank', 'motor*', 'bike_wheel*', 'bike_wheel*', 'battery_small', 'bucket']))).toEqual(all);
  });

  it('tying one bungee, then more, both make the pool', () => {
    const ch = CHALLENGES.find((c) => c.id === 'splash')!;
    for (const n of [1, 3]) {
      const bp = startOf(ch);
      const arm = bp.parts.find((p) => p.def === 'plank')!.uid;
      for (let i = 0; i < n; i++) {
        const from = tiePoints(bp, 'bungee', null).find((t) => t.part === arm && t.point.x > 0.3)!;
        const to = tiePoints(bp, 'bungee', from).find((t) => t.part === bp.parts[0].uid)!;
        expect(addLink(bp, 'bungee', from, to).ok).toBe(true);
      }
      expect(attempt(ch, bp).state).toBe('won');
    }
  });
});

describe('the plans on the wall', () => {
  it('every challenge has its own, drawn inside the paper, with the size of the job on it', () => {
    const plans = CHALLENGES.map(planSvg);
    expect(new Set(plans).size).toBe(CHALLENGES.length);
    for (const svg of plans) {
      expect(svg).not.toMatch(/NaN|Infinity|undefined/);
      expect(svg).toMatch(/class="size"[^>]*>[^<]+</);
      // Absolute starting points stay on the 100 x 100 sheet.
      for (const [, x, y] of svg.matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)) {
        expect(Number(x)).toBeGreaterThanOrEqual(0);
        expect(Number(x)).toBeLessThanOrEqual(100);
        expect(Number(y)).toBeGreaterThanOrEqual(0);
        expect(Number(y)).toBeLessThanOrEqual(100);
      }
    }
  });
});

describe('finding where parts go', () => {
  const plank = () => {
    const b = new Builder();
    b.free('plank', 0, 0, 90);
    return b.bp;
  };

  it('puts wheels upright in matching pairs', () => {
    const bp = plank();
    const s = spots(bp, 'lawn_wheel', MAT)[0];
    const r = place(bp, s, MAT, true);
    expect(r.uids).toHaveLength(2);
    const [a, b] = r.uids.map((u) => partPose(findPart(bp, u)!).p);
    expect(a.x).toBeCloseTo(b.x, 3);
    expect(a.z).toBeCloseTo(-b.z, 3);
    for (const c of bp.connections) expect(Math.abs(c.axis![2])).toBeCloseTo(1, 3);
    // Wheels hang below the plank, so the whole thing was lifted to stand on them.
    expect(blueprintBounds(bp).min.y).toBeGreaterThan(-1e-3);
  });

  it('has no twin once the other side is taken', () => {
    const bp = plank();
    const s = spots(bp, 'lawn_wheel', MAT)[0];
    place(bp, s, MAT, true);
    expect(twinOf(bp, 'lawn_wheel', seatOf(bp, 2)!, MAT)).toBeNull();
  });

  it('points rockets, fans and the remote down the lane', () => {
    for (const [def, dir] of [['bottle_rocket', [0, 1, 0]], ['box_fan', [0, 0, -1]], ['rc_receiver', [0, 0, 1]]] as const) {
      const bp = plank();
      const pl = spots(bp, def, MAT)[0].pl;
      expect(new Vector3(...dir).applyQuaternion(pl.pose.q).x, def).toBeCloseTo(1, 3);
    }
  });

  it('turning goes through every way round and back to the start', () => {
    const bp = plank();
    const { uids } = place(bp, spots(bp, 'box_fan', MAT)[0], MAT, false);
    expect(turnable(bp, uids[0], MAT)).toBe(true);
    const q0 = partPose(findPart(bp, uids[0])!).q.clone();
    const n = fitsAt(plank(), 'box_fan', seatOf(bp, uids[0])!, MAT).length;
    for (let i = 0; i < n; i++) {
      expect(turn(bp, uids[0], MAT)).toBe(true);
      expect(bp.connections).toHaveLength(1);
      if (i < n - 1) expect(partPose(findPart(bp, uids[0])!).q.angleTo(q0)).toBeGreaterThan(0.1);
    }
    expect(partPose(findPart(bp, uids[0])!).q.angleTo(q0)).toBeLessThan(0.01);
  });

  it('a wheel has only one way round, and asking to turn it changes nothing', () => {
    const bp = plank();
    const { uids } = place(bp, spots(bp, 'lawn_wheel', MAT)[0], MAT, false);
    const before = JSON.stringify(bp);
    expect(turnable(bp, uids[0], MAT)).toBe(false);
    expect(turn(bp, uids[0], MAT)).toBe(false);
    expect(JSON.stringify(bp)).toBe(before);
  });

  it('only offers ties that reach', () => {
    const b = new Builder();
    const k = b.free('crate');
    b.on('crate', 'bottom', k, [0, 0.2, 0], [0, 1, 0]);
    const from = tiePoints(b.bp, 'bungee', null)[0];
    const max = getPart('bungee').link!.maxSpan;
    for (const t of tiePoints(b.bp, 'bungee', from)) {
      expect(t.part).not.toBe(from.part);
      expect(t.point.distanceTo(from.point)).toBeLessThanOrEqual(max);
    }
  });
});

describe('running a build', () => {
  it('drives both motors forward, and backwards when asked', () => {
    const ch = CHALLENGES.find((c) => c.id === 'plug')!;
    const bp = tap(ch, ['motor*', 'lawn_wheel*', 'battery_small']);
    const rev = readyToRun(bp).parts.filter((p) => p.def === 'motor').map((p) => !!p.settings?.reverse);
    expect(rev[0]).not.toBe(rev[1]);
    const back = clone(bp);
    for (const p of back.parts) if (p.def === 'motor') p.settings = { reverse: true };
    const r = attempt(ch, back);
    expect(r.stats.back).toBeLessThan(r.stats.from - 1);
    expect(explain(ch, back, r.stats)).toContain('backwards');
  });

  it('seats cargo in an upright bucket, or on top without one', () => {
    const ch = CHALLENGES.find((c) => c.id === 'precious')!;
    const bare = startOf(ch);
    const onTop = cargoSpot(bare, 'playground_ball');
    expect(onTop[1]).toBeCloseTo(blueprintBounds({ ...bare, parts: [bare.parts[0]] }).max.y + 0.114, 2);
    const bp = tap(ch, ['bucket']);
    const bucket = partPose(bp.parts.find((p) => p.def === 'bucket')!).p;
    expect(cargoSpot(bp, 'playground_ball')[1]).toBeLessThan(bucket.y + 0.05);
    expect(cargoSpot(newBlueprint(), 'cake')[1]).toBeGreaterThan(0.05);
  });

  it('says what happened in plain words', () => {
    const plug = CHALLENGES.find((c) => c.id === 'plug')!;
    const noBattery = tap(plug, ['motor*', 'lawn_wheel*']);
    expect(explain(plug, noBattery, attempt(plug, noBattery).stats)).toContain('battery');
    const tall = CHALLENGES.find((c) => c.id === 'tall')!;
    const short = tap(tall, ['crate', 'plank']);
    expect(explain(tall, short, attempt(tall, short).stats)).toContain('It needs 2.5 m');
    const cake = CHALLENGES.find((c) => c.id === 'balloons')!;
    const heavy = tap(cake, ['bucket', 'balloons', 'balloons']);
    expect(explain(cake, heavy, attempt(cake, heavy).stats)).toContain('too heavy');
  });
});

describe('show me', () => {
  for (const ch of CHALLENGES) {
    it(`${ch.id}: following every step builds a machine that does it`, () => {
      let bp = startBuild(ch);
      let n = 0;
      for (let s = nextStep(ch, bp); s; s = nextStep(ch, bp)) {
        expect(s.added.length).toBeGreaterThan(0);
        // Each step only uses parts that are really in the box.
        for (const [def, have] of Object.entries(ch.bin)) {
          const start = startBuild(ch).parts.filter((p) => p.def === def).length;
          expect(s.after.parts.filter((p) => p.def === def).length).toBeLessThanOrEqual(have + start);
        }
        bp = s.after;
        expect(++n).toBeLessThan(12);
      }
      expect(bp.parts.length).toBe(ch.solve().parts.length);
      expect(bp.connections.length).toBe(ch.solve().connections.length);
    });
  }

  it('picks up from where the kid already is', () => {
    const ch = CHALLENGES.find((c) => c.id === 'plug')!;
    const one = nextStep(ch, startBuild(ch))!;
    expect(matchBuild(ch.solve(), one.after)?.size).toBe(one.after.parts.length);
    expect(nextStep(ch, one.after)!.def).not.toBe(one.def);
  });

  it('starts clean when the build has gone its own way', () => {
    const ch = CHALLENGES.find((c) => c.id === 'plug')!;
    const b = new Builder();
    b.free('crate');
    expect(nextStep(ch, b.bp)!.before.parts.length).toBe(startBuild(ch).parts.length);
  });
});

describe('losing the wheels', () => {
  it('brings the machine back down onto the mat', () => {
    const b = new Builder();
    const w = cart(b);
    liftOntoBench(b.bp);
    expect(blueprintBounds(b.bp).min.y).toBeCloseTo(0, 3);
    for (const p of b.bp.parts.filter((x) => x.uid !== w).map((x) => x.uid)) detach(b.bp, p);
    expect(blueprintBounds(b.bp).min.y).toBeGreaterThan(0.05);
    restOnBench(b.bp);
    expect(blueprintBounds(b.bp).min.y).toBeCloseTo(0, 3);
  });
});

describe('the pool', () => {
  it('keeps the ball that landed in it', () => {
    const ch = CHALLENGES.find((c) => c.id === 'splash')!;
    const bp = ch.solve();
    liftOntoBench(bp);
    const t = new Trial(ch, bp);
    t.go();
    for (let i = 0; i < 120 * 6; i++) t.step();
    expect(t.state).toBe('won');
    const p = t.cargo!.rb.translation();
    expect(Math.hypot(p.x + 1.6, p.z)).toBeLessThan(1.1);
    t.free();
  });
});

describe('driving by remote', () => {
  const fetch = CHALLENGES.find((c) => c.id === 'fetch')!;
  const cartOut = () => {
    const bp = fetch.solve();
    liftOntoBench(bp);
    const t = new Trial(fetch, bp);
    t.go();
    return { t, rx: bp.parts.find((p) => p.def === 'rc_receiver')!.uid };
  };

  it('turns wherever the stick is, hardest when it is hard over, even flat out', () => {
    const turned = (throttle: number, steer: number) => {
      const { t, rx } = cartOut();
      const inp = emptyInput();
      inp.rc.throttle = throttle;
      inp.rc.steer = steer;
      for (let i = 0; i < 240; i++) t.step(inp);
      const f = new Vector3(0, 0, 1).applyQuaternion(t.machine!.partWorldPose(rx)!.q);
      t.free();
      return Math.atan2(f.z, f.x) * Math.sign(steer) * 57.3;
    };
    expect(turned(1, 1)).toBeGreaterThan(60);
    expect(turned(1, -1)).toBeGreaterThan(60);
    // No dead spot on the way over, where the inside wheels would just drag.
    for (const steer of [0.2, 0.3, 0.36, 0.42, 0.5, 0.7]) expect(turned(1, steer), `stick at ${steer}`).toBeGreaterThan(12);
  });

  it('keeps hold of the ball all the way home, for someone who steers a little late', () => {
    for (const [speed, lag] of [[0.8, 1], [1, 12], [1, 24]]) {
      const { t, rx } = cartOut();
      let inp = emptyInput();
      let had = false;
      for (let i = 0; t.state === 'running'; i++) {
        const ball = t.props[0].item.rb;
        const held = t.machine!.grabs.length > 0;
        if (i % lag === 0) {
          const b = ball.translation();
          inp = steerTo(t.machine!, rx, held ? new Vector3(fetch.mat[0] - 0.6, 0, 0) : new Vector3(b.x, 0, b.z), speed);
        }
        expect(had && !held).toBe(false);
        // Taped on, so it slides along with the cart. It does not wind itself up.
        if (held) expect(new Vector3().copy(ball.angvel() as Vector3).length()).toBeLessThan(15);
        had = held;
        t.step(inp);
      }
      expect(t.state).toBe('won');
      expect(t.stats.time).toBeLessThan(30);
      t.free();
    }
  });
});
