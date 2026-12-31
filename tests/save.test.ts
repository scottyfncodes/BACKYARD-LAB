import { describe, expect, it, vi } from 'vitest';
import { Builder } from '../src/sim/blueprint';
import { CHALLENGES } from '../src/data/challenges';
import { PARTS } from '../src/data/parts';
import { chapterRevealed, completeProject, defaultSave, discover, findBook, isUnlocked, keepSnap, keepWagon, labFinish, labLock, labNext, labPhotos, labStars, loadSave, MAX_SNAPS, parseSave, revealChapter, revealHint, sandboxParts, SAVE_KEY, writeSave } from '../src/game/save';
import { wagonBlueprint } from './helpers';

class MemStore {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

describe('save / load', () => {
  it('round-trips progress, creations and the current session', () => {
    const store = new MemStore();
    const s = defaultSave();
    discover(s, 'motor');
    discover(s, 'box_fan');
    completeProject(s, 'build_wagon', 90, []);
    completeProject(s, 'ball_over_fence', 123, ['hands_off']);
    s.wagon = wagonBlueprint();
    s.book = { found: true, revealed: ['motion', 'forces', 'projectile'], read: ['motion', 'projectile'] };
    const b = new Builder('Zoomer');
    const c = b.free('crate');
    b.on('motor', 'base', c, [0, 0.2, 0], [0, 1, 0]);
    s.creations.push({ name: 'Zoomer', bp: b.bp, savedAt: 1 });
    revealHint(s, 'kite_in_tree');
    s.session = {
      mode: 'project',
      project: 'kite_in_tree',
      bench: b.bp,
      machines: [{ bp: b.bp, placement: { pos: [1, 0.2, 3], yaw: 0.5 } }],
      stash: { rope: 2, plank: 1 },
      wagon: ['brick', 'brick', 'rope'],
      hasWagon: true,
      spot: { placement: { pos: [9, 0.3, 8], yaw: 1 }, player: [10, 0, 9], yaw: 2 },
    };
    expect(writeSave(s, store)).toBe(true);
    const back = loadSave(store);
    expect(back).toEqual(s);
  });

  it('survives corrupted or hostile data', () => {
    expect(parseSave('{not json')).toEqual(defaultSave());
    expect(parseSave(JSON.stringify({ v: 99 }))).toEqual(defaultSave());
    const evil = parseSave(
      JSON.stringify({
        v: 1,
        discovered: ['motor', 'death_ray', 42],
        unlocked: ['nope'],
        completed: { ball_over_fence: { bestTime: 'fast', bonuses: [1, 'x'] }, fake: {} },
        settings: { sound: 'loud', sensitivity: 900 },
        session: { mode: 'project', project: 'moon', machines: [] },
        hintsSeen: { ball_over_fence: 99, moon: 2, kite_in_tree: 'lots' },
        creations: [{ name: 'x', bp: { parts: 'lol' } }],
      }),
    );
    expect(evil.discovered).toEqual(['motor']);
    // A finished project unlocks what it unlocks, and (for saves from before Mission 0) counts as having built the wagon.
    expect([...evil.unlocked].sort()).toEqual(['ball_over_fence', 'build_wagon', 'dog_ball', 'kite_in_tree']);
    expect(evil.completed.build_wagon).toEqual({ bestTime: 0, bonuses: [] });
    expect(evil.completed.ball_over_fence.bestTime).toBe(0);
    expect(evil.completed.fake).toBeUndefined();
    expect(evil.settings.sensitivity).toBe(1);
    expect(evil.session).toBeNull();
    expect(evil.creations).toHaveLength(0);
    expect(evil.hintsSeen).toEqual({ ball_over_fence: 4 });
    expect(evil.wagon).toBeNull();
    expect(evil.book).toEqual({ found: false, revealed: [], read: [] });
    const junkBook = parseSave(JSON.stringify({ v: 1, book: { found: 'yes', read: ['motion', 'astrology', 7], revealed: ['levers', 'nope'] }, wagon: { parts: [{ uid: 1, def: 'death_ray', p: [0, 0, 0], q: [0, 0, 0, 1] }] } }));
    expect(junkBook.book).toEqual({ found: true, revealed: ['levers', 'motion', 'forces'], read: ['motion'] });
    // A save from before pages could stick: a found book opens at its first chapters plus whatever was read.
    const older = parseSave(JSON.stringify({ v: 1, book: { found: true, read: ['energy'] } }));
    expect(older.book.revealed.sort()).toEqual(['energy', 'forces', 'motion']);
    expect(junkBook.wagon).toBeNull();
    const badSpot = parseSave(JSON.stringify({ v: 1, session: { mode: 'sandbox', machines: [], spot: { placement: { pos: [1, 'x', 2] }, player: [0, 0, 0] } } }));
    expect(badSpot.session?.spot).toBeNull();
  });

  it('keeps working when storage throws (private mode)', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadSave(broken)).toEqual(defaultSave());
    expect(writeSave(defaultSave(), broken)).toBe(false);
    void SAVE_KEY;
  });
});

describe('progression', () => {
  it('starts with the wagon; building it opens THE BALL; solving THE BALL opens the rest and the sandbox', () => {
    const s = defaultSave();
    expect(s.unlocked).toEqual(['build_wagon']);
    expect(isUnlocked(s, 'ball_over_fence')).toBe(false);
    expect(s.sandbox).toBe(false);
    const w = completeProject(s, 'build_wagon', 100, []);
    expect(w.projects).toEqual(['ball_over_fence']);
    // Guided competence first: the open sandbox waits for the first real engineering problem.
    expect(w.sandbox).toBe(false);
    expect(s.sandbox).toBe(false);
    expect(isUnlocked(s, 'kite_in_tree')).toBe(false);
    const u = completeProject(s, 'ball_over_fence', 200, []);
    expect(u.projects).toEqual(['dog_ball', 'kite_in_tree']);
    expect(u.sandbox).toBe(true);
    expect(isUnlocked(s, 'kite_in_tree')).toBe(true);
    // Replaying keeps the best time and accumulates bonuses.
    completeProject(s, 'ball_over_fence', 150, ['quick']);
    completeProject(s, 'ball_over_fence', 300, ['hands_off']);
    expect(s.completed.ball_over_fence.bestTime).toBe(150);
    expect(s.completed.ball_over_fence.bonuses.sort()).toEqual(['hands_off', 'quick']);
  });

  it('the sandbox offers the whole library; props are never building material', () => {
    const s = defaultSave();
    expect(discover(s, 'rope')).toBe(true);
    expect(discover(s, 'rope')).toBe(false);
    expect(discover(s, 'playground_ball')).toBe(false);
    expect(sandboxParts().sort()).toEqual(PARTS.filter((p) => p.buildable).map((p) => p.id).sort());
    expect(sandboxParts()).not.toContain('playground_ball');
  });

  it('PHYSICS 101 is found once, its first pages come unstuck with it, and the wagon the kid built is kept as its own copy', () => {
    const s = defaultSave();
    expect(s.book.found).toBe(false);
    expect(findBook(s)).toBe(true);
    expect(findBook(s)).toBe(false);
    expect(s.book.found).toBe(true);
    expect(s.book.revealed).toEqual(['motion', 'forces']);
    expect(revealChapter(s, 'levers')).toBe(true);
    expect(revealChapter(s, 'levers')).toBe(false);
    expect(chapterRevealed(s, 'levers')).toBe(true);
    expect(chapterRevealed(s, 'energy')).toBe(false);
    const bp = wagonBlueprint();
    keepWagon(s, bp);
    expect(s.wagon).toEqual(bp);
    expect(s.wagon).not.toBe(bp);
    bp.name = 'changed later';
    expect(s.wagon!.name).toBe('My Wagon');
  });

  it('hints are revealed one at a time, only when asked, and stop at four', () => {
    const s = defaultSave();
    expect(s.hintsSeen.ball_over_fence ?? 0).toBe(0);
    expect(revealHint(s, 'ball_over_fence')).toBe(1);
    expect(revealHint(s, 'ball_over_fence')).toBe(2);
    for (let i = 0; i < 5; i++) revealHint(s, 'ball_over_fence');
    expect(s.hintsSeen.ball_over_fence).toBe(4);
    expect(s.hintsSeen.kite_in_tree).toBeUndefined();
  });
});

describe('the opening', () => {
  it('plays for a brand new kid, and not again once seen or for anyone who has already played', () => {
    expect(defaultSave().seenOpening).toBe(false);
    const s = defaultSave();
    s.seenOpening = true;
    expect(parseSave(JSON.stringify(s)).seenOpening).toBe(true);
    const old = defaultSave() as Partial<ReturnType<typeof defaultSave>>;
    delete old.seenOpening;
    old.completed = { build_wagon: { bestTime: 60, bonuses: [] } };
    expect(parseSave(JSON.stringify(old)).seenOpening).toBe(true);
  });
});

describe('the list', () => {
  it('starts with the first three open, and opens one more for each one finished', () => {
    const s = defaultSave();
    expect(CHALLENGES.map((_, i) => labLock(s, i)).slice(0, 5)).toEqual([0, 0, 0, 1, 2]);
    labFinish(s, CHALLENGES[2].id, [false, false], 5);
    expect(labLock(s, 3)).toBe(0);
    expect(labLock(s, 4)).toBe(1);
  });

  it('goes on to the next open one, then back for anything skipped, then runs out', () => {
    const s = defaultSave();
    expect(labNext(s)).toBe(0);
    labFinish(s, CHALLENGES[1].id, [false, false], 5);
    expect(labNext(s, 1)).toBe(2);
    CHALLENGES.forEach((c, i) => i !== 1 && i !== 4 && labFinish(s, c.id, [false, false], 5));
    expect(labNext(s, 13)).toBe(4);
    labFinish(s, CHALLENGES[4].id, [false, false], 5);
    expect(labNext(s, 4)).toBeNull();
  });

  it('keeps a photo of the newest machine for each challenge, latest first, through a reload', () => {
    let now = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => ++now);
    const jpg = (s: string) => `data:image/jpeg;base64,${s}`;
    const store = new MemStore();
    const s = defaultSave();
    labFinish(s, 'downhill', [false, false], 5, jpg('AAAA'));
    labFinish(s, 'strike', [false, false], 5, jpg('BBBB'));
    labFinish(s, 'plug', [false, false], 5);
    expect(labPhotos(s)).toEqual([jpg('BBBB'), jpg('AAAA')]);
    labFinish(s, 'downhill', [true, false], 4, jpg('CCCC'));
    labFinish(s, 'strike', [true, false], 4); // the camera missed this one
    writeSave(s, store);
    expect(labPhotos(loadSave(store))).toEqual([jpg('CCCC'), jpg('BBBB')]);
    vi.restoreAllMocks();
  });

  it('keeps free build photos through a reload, hung in the order they were all taken', () => {
    const jpg = (s: string) => `data:image/jpeg;base64,${s}`;
    const store = new MemStore();
    const s = defaultSave();
    expect(keepSnap(s, { photo: jpg('AAAA'), name: 'My Cart', note: 'Went 4 metres on its own.', at: 100 })).toBe(true);
    s.lab.done.downhill = { extra: [false, false], best: 5, photo: jpg('BBBB'), at: 200 };
    s.lab.done.strike = { extra: [false, false], best: 5, photo: jpg('OLDD') }; // from before photos had dates
    keepSnap(s, { photo: jpg('CCCC'), name: 'My Rocket', note: 'Bits fell off. Best one yet.', at: 300 });
    writeSave(s, store);
    const back = loadSave(store);
    expect(back.lab.snaps).toEqual(s.lab.snaps);
    expect(labPhotos(back)).toEqual(['CCCC', 'BBBB', 'AAAA', 'OLDD'].map(jpg));
  });

  it('never throws a free build photo away to make room, and ignores ones that are not pictures', () => {
    const s = defaultSave();
    const snap = { photo: 'data:image/jpeg;base64,AAAA', name: 'My Cart', note: '', at: 1 };
    for (let i = 0; i < MAX_SNAPS; i++) expect(keepSnap(s, { ...snap, at: i })).toBe(true);
    expect(keepSnap(s, snap)).toBe(false);
    expect(s.lab.snaps[0].at).toBe(0);
    const raw = JSON.parse(JSON.stringify(s));
    raw.lab.snaps = [{ ...snap, photo: 'https://example.com/x.jpg' }, null, 7, { photo: snap.photo, name: 9, at: 'soon' }];
    expect(parseSave(JSON.stringify(raw)).lab.snaps).toEqual([{ photo: snap.photo, name: '', note: '', at: 0 }]);
    delete raw.lab.snaps;
    expect(parseSave(JSON.stringify(raw)).lab.snaps).toEqual([]);
  });

  it('opens saves from before photos, and drops anything that is not a small picture', () => {
    const src = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const s = defaultSave();
    labFinish(s, 'downhill', [true, false], 5);
    expect(parseSave(JSON.stringify(s)).lab.done.downhill).toEqual({ extra: [true, false], best: 5 });
    for (const bad of ['https://example.com/x.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', `${src}"><script>`, `data:image/jpeg;base64,${'A'.repeat(70000)}`, 7]) {
      const raw = JSON.parse(JSON.stringify(s));
      raw.lab.done.downhill.photo = bad;
      expect(parseSave(JSON.stringify(raw)).lab.done.downhill).toEqual({ extra: [true, false], best: 5 });
    }
  });

  it('when storage is full, lets the pictures go before the stars', () => {
    const s = defaultSave();
    labFinish(s, 'downhill', [true, true], 5, `data:image/jpeg;base64,${'A'.repeat(20000)}`);
    let kept = '';
    const tight = {
      getItem: () => kept,
      setItem: (_: string, v: string) => {
        if (v.length > 10000) throw new Error('QuotaExceededError');
        kept = v;
      },
    };
    expect(writeSave(s, tight)).toBe(true);
    expect(labStars(loadSave(tight), 'downhill')).toBe(3);
    expect(labPhotos(loadSave(tight))).toEqual([]);
  });

  it('gives up only as many pictures as it has to, and the ones the player took last of all', () => {
    const jpg = (c: string) => `data:image/jpeg;base64,${c.repeat(4000)}`;
    const s = defaultSave();
    keepSnap(s, { photo: jpg('S'), name: 'My Cart', note: '', at: 1 });
    for (const [id, c] of [['downhill', 'D'], ['strike', 'K'], ['plug', 'P']]) labFinish(s, id, [true, false], 5, jpg(c));
    let kept = '';
    const tight = {
      getItem: () => kept,
      setItem: (_: string, v: string) => {
        if (v.length > 13500) throw new Error('QuotaExceededError');
        kept = v;
      },
    };
    expect(writeSave(s, tight)).toBe(true);
    const back = loadSave(tight).lab;
    expect(back.snaps).toHaveLength(1);
    expect(back.done.downhill.photo).toBeUndefined();
    expect(back.done.plug.photo).toBe(jpg('P'));
    expect(back.done.downhill.extra).toEqual([true, false]);
    // Whoever is still playing has not lost anything yet.
    expect(labPhotos(s)).toHaveLength(4);
  });

  it('adds stars up over several tries and keeps the best time', () => {
    const s = defaultSave();
    expect(labFinish(s, 'downhill', [true, false], 6)).toEqual({ first: true, gained: [true, false] });
    expect(labFinish(s, 'downhill', [false, true], 4)).toEqual({ first: false, gained: [false, true] });
    expect(labFinish(s, 'downhill', [false, false], 9).gained).toEqual([false, false]);
    expect(labStars(s, 'downhill')).toBe(3);
    expect(s.lab.done.downhill.best).toBe(4);
    expect(parseSave(JSON.stringify(s)).lab).toEqual(s.lab);
  });

  it('throws out anything in storage that makes no sense', () => {
    const lab = { done: { nope: { extra: [true, true], best: 1 }, downhill: { extra: 'x', best: -3 } }, builds: { downhill: { parts: 'x' }, nope: {} }, last: 'nope', records: { speed: 'fast', far: 4, height: -1 } };
    expect(parseSave(JSON.stringify({ ...defaultSave(), lab })).lab).toEqual({ done: { downhill: { extra: [false, false], best: 0 } }, builds: {}, last: null, records: { speed: 0, far: 4, height: 0 }, snaps: [] });
    expect(parseSave(JSON.stringify({ ...defaultSave(), lab: undefined })).lab).toEqual(defaultSave().lab);
  });
});
