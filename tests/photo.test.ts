import { describe, expect, it } from 'vitest';
import { CHALLENGES } from '../src/data/challenges';
import { noteFor } from '../src/lab/photo';
import type { RunStats } from '../src/sim/trial';

const run = (s: Partial<RunStats>): RunStats => ({
  time: 6, parts: 5, speed: 2, height: 0.3, far: -4, from: -5, back: -5, x: -4, y: 0.3, downed: 0, props: 15, cargoAboard: false, snapped: 0, held: 0, brownout: false, flat: false, tipped: false, ...s,
});

describe('what the kid writes under a photo', () => {
  const free = { ...CHALLENGES[0], brag: undefined };

  it('has a line of its own for every challenge, short enough to fit under the picture', () => {
    const lines = CHALLENGES.map((c) => noteFor(c, run({})));
    expect(new Set(lines).size).toBe(CHALLENGES.length);
    for (const l of lines) expect(l.length, l).toBeLessThanOrEqual(26);
  });

  it('says what a free build machine really did', () => {
    expect(noteFor(free, null)).toBe('Just finished it.');
    expect(noteFor(free, run({ far: 3 }))).toBe('Went 8 metres on its own.');
    expect(noteFor(free, run({ far: 3, speed: 8 }))).toBe('29 km/h. For real.');
    expect(noteFor(free, run({ height: 6.2 }))).toBe('It went 6 metres UP.');
    expect(noteFor(free, run({ downed: 9 }))).toBe('Got 9 cans.');
    expect(noteFor(free, run({ far: -5 }))).toBe('It did not go far. I like it anyway.');
  });

  it('owns up when something came off, win or not', () => {
    expect(noteFor(CHALLENGES[0], run({ snapped: 1 }))).toBe('Bits fell off. Still counts.');
    expect(noteFor(free, run({ snapped: 2, height: 9 }))).toBe('Bits fell off. Best one yet.');
  });
});
